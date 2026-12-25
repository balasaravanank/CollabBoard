/**
 * Shared plumbing for the deployment scripts: read .env, derive the ports, and inspect the box.
 *
 * Nothing here talks to Docker's global state. It reads, it never prunes, removes or reconfigures
 * anything that is not ours.
 */
import { readFileSync, existsSync, statfsSync, accessSync, constants } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

/** Service names and their container ports. Host ports are derived from the base. */
export const SERVICES = [
  { name: "web", offset: 0, container: 80, path: "/" },
  { name: "room", offset: 1, container: 8091, path: "/health" },
  { name: "board", offset: 2, container: 8092, path: "/health" },
  { name: "signaling", offset: 3, container: 4444, path: null },
  { name: "gateway", offset: 4, container: 8093, path: "/health" },
  { name: "inference", offset: 5, container: 8080, path: "/health" },
  { name: "auth", offset: 6, container: 8094, path: "/health" },
  { name: "speech", offset: 7, container: 8000, path: "/health" },
];

export function readEnv(file = path.join(ROOT, ".env")) {
  const values = {};
  if (!existsSync(file)) return values;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}

export function basePort(env) {
  const value = Number(env.COLLABBOARD_BASE_PORT ?? 7400);
  return Number.isFinite(value) && value > 0 ? value : 7400;
}

/** Every host port we intend to bind, worked out from the one number. */
export function plan(base) {
  return SERVICES.map((service) => ({ ...service, port: base + service.offset }));
}

/** Run a command, return its stdout, never throw. */
export function tryRun(command, args) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/** Which ports are listening, from /proc, so this works with no ss, no lsof and no root. */
export function listeningPorts() {
  const ports = new Map();
  for (const file of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10) continue;
      if (fields[3] !== "0A") continue; // 0A is LISTEN
      const [address, portHex] = fields[1].split(":");
      ports.set(Number.parseInt(portHex, 16), address);
    }
  }
  return ports;
}

/** Name of the process holding a listening port, when this user is allowed to see it. */
export function portOwner(port) {
  const inodes = new Set();
  for (const file of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10) continue;
      const [address, portHex] = fields[1].split(":");
      if (Number.parseInt(portHex, 16) !== port) continue;
      if (fields[3] !== "0A") continue;
      if (fields[9]) inodes.add(fields[9]);
    }
  }
  if (inodes.size === 0) return null;
  const proc = tryRun("sh", ["-c", "ls /proc | grep -E '^[0-9]+$' || true"]);
  if (!proc) return null;
  for (const pid of proc.split("\n").filter(Boolean)) {
    const fdDir = `/proc/${pid}/fd`;
    let fds;
    try {
      fds = execFileSync("ls", [fdDir], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      continue;
    }
    for (const fd of fds.split("\n")) {
      const target = (() => {
        try {
          return execFileSync("readlink", [path.join(fdDir, fd)], { encoding: "utf8" }).trim();
        } catch {
          return "";
        }
      })();
      const match = /^socket:\[(\d+)\]$/.exec(target);
      if (!match || !inodes.has(match[1])) continue;
      try {
        const name = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
        const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").trim();
        return { pid, name, cmdline };
      } catch {
        return { pid, name: "unknown", cmdline: "" };
      }
    }
  }
  return null;
}

/** Which of our ports a running container is already publishing, if Docker is here. */
export function dockerPortOwners() {
  const ps = tryRun("docker", ["ps", "--format", "{{.Names}}\t{{.Ports}}"]);
  if (!ps) return new Map();
  const map = new Map();
  for (const line of ps.split("\n").filter(Boolean)) {
    const [name, ports] = line.split("\t");
    for (const match of (ports ?? "").matchAll(/:(\d+)->/g)) {
      map.set(Number(match[1]), name);
    }
  }
  return map;
}

export function dockerAvailable() {
  return tryRun("docker", ["version", "--format", "{{.Server.Version}}"]) !== null;
}

export function diskFreeGb(target = ROOT) {
  try {
    const stats = statfsSync(target);
    return (stats.bavail * stats.bsize) / 1e9;
  } catch {
    return null;
  }
}

export function writable(target) {
  try {
    accessSync(target, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export const ok = (text) => `\x1b[32mok\x1b[0m   ${text}`;
export const warn = (text) => `\x1b[33mwarn\x1b[0m ${text}`;
export const bad = (text) => `\x1b[31mfail\x1b[0m ${text}`;
