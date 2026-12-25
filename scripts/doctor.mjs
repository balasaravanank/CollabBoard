#!/usr/bin/env node
/**
 * Doctor: look at this box and say what is wrong in sentences you can act on.
 *
 * It reads; it changes nothing. Every check prints ok, warn or fail with the next step, so a 1 AM
 * problem reads like "port 7401 is held by container redis-cache, run up with --move-ports" rather
 * than a stack trace.
 *
 *   node scripts/doctor.mjs          human output
 *   node scripts/doctor.mjs --json   machine output
 */
import { existsSync } from "node:fs";
import path from "node:path";
import tls from "node:tls";
import {
  ROOT, readEnv, basePort, plan, listeningPorts, portOwner, dockerPortOwners,
  dockerAvailable, diskFreeGb, writable, tryRun, ok, warn, bad,
} from "./lib.mjs";

const json = process.argv.includes("--json");
const env = readEnv();
const base = basePort(env);
const results = [];
function record(level, title, detail, fix) {
  results.push({ level, title, detail: detail ?? "", fix: fix ?? "" });
}

const docker = dockerAvailable();

if (!docker) {
  record("fail", "Docker is not answering.", "Either Docker is not installed, or this user cannot reach it.",
    "Try: docker version. If it says permission denied, ask the box's owner to add you to the docker group.");
} else {
  record("ok", "Docker answers.", `server ${tryRun("docker", ["version", "--format", "{{.Server.Version}}"])?.trim() ?? "unknown"}`);
  const compose = tryRun("docker", ["compose", "version", "--short"]);
  if (!compose) record("fail", "docker compose v2 is missing.", "The scripts call docker compose, not docker-compose.", "Install the compose plugin.");
  else record("ok", "docker compose present.", compose.trim());
}

if (docker) {
  const ps = tryRun("docker", ["compose", "-f", path.join(ROOT, "docker-compose.yml"), "ps", "--format", "json"]);
  if (ps === null) {
    record("warn", "Could not read our container list.", "The compose file may be unreadable from here.", "Run ./scripts/up.sh from the project directory.");
  } else {
    const containers = [];
    for (const line of ps.split("\n").map((l) => l.trim()).filter(Boolean)) {
      try { containers.push(JSON.parse(line)); } catch {}
    }
    if (containers.length === 0) {
      record("warn", "Nothing from this stack is running.", "That is expected before the first up.", "Run ./scripts/up.sh");
    } else {
      const unhealthy = containers.filter((c) => /unhealthy|exited|dead/i.test(`${c.State ?? ""} ${c.Health ?? ""}`));
      if (unhealthy.length === 0) record("ok", `${containers.length} containers running and healthy.`, containers.map((c) => c.Service ?? c.Name).join(", "));
      else record("fail", `${unhealthy.length} containers are not healthy.`, unhealthy.map((c) => `${c.Service ?? c.Name}: ${c.State ?? "?"} ${c.Health ?? ""}`).join("; "),
        "Run ./scripts/logs.sh <service>; each service logs one JSON line per event.");
    }
  }
}

const listening = listeningPorts();
const owners = dockerPortOwners();
for (const service of plan(base)) {
  if (!listening.has(service.port)) {
    record("warn", `Port ${service.port} (${service.name}) is not listening.`, "", docker ? `If the stack should be up, run ./scripts/logs.sh ${service.name}` : "");
    continue;
  }
  const container = owners.get(service.port);
  if (container && container.startsWith(env.COLLABBOARD_PROJECT ?? "collabboard")) {
    record("ok", `Port ${service.port} (${service.name}) is ours.`, `container ${container}`);
  } else if (container) {
    record("fail", `Port ${service.port} (${service.name}) is held by another container: ${container}.`,
      "This is someone else's container. Do not stop it.",
      "Run ./scripts/up.sh --move-ports to move our whole block, then up again.");
  } else {
    const owner = portOwner(service.port);
    record("warn", `Port ${service.port} (${service.name}) is held by ${owner ? `${owner.name} (pid ${owner.pid})` : "a process this user cannot see"}.`,
      "", "If it is not ours, run ./scripts/up.sh --move-ports.");
  }
}

const runtimes = tryRun("docker", ["info", "--format", "{{json .Runtimes}}"]) ?? "";
if (runtimes.includes("nvidia")) {
  record("ok", "The NVIDIA container runtime is available.", "");
  const smi = tryRun("nvidia-smi", ["--query-gpu=name,memory.used,memory.total", "--format=csv,noheader"]);
  if (smi) record("ok", "The GPU answers.", smi.trim());
  else record("warn", "The NVIDIA runtime is there but nvidia-smi does not answer.", "", "The card may be busy; the stack runs without it.");
} else {
  record("warn", "No NVIDIA container runtime.", "The model would run on CPU, slowly, or not at all.",
    "Start without the model: ./scripts/up.sh --no-ai. Claude, ChatGPT and Gemini still work.");
}

const modelFile = env.MODEL_FILE ?? "";
if (!modelFile) record("warn", "No MODEL_FILE set.", "", "Set it in .env, or run with --no-ai.");
else {
  const resolved = modelFile.startsWith(".") ? path.join(ROOT, modelFile) : modelFile;
  if (existsSync(resolved)) record("ok", "The model file is there.", resolved);
  else record("fail", "The model file is missing.", resolved, "Download the GGUF into ./models, or run with --no-ai.");
}

const free = diskFreeGb(ROOT);
if (free !== null && free < 5) record("fail", `Only ${free.toFixed(1)} GB free.`, "Docker images plus a model will not fit.", "Free some space before starting.");
else if (free !== null) record("ok", `${free.toFixed(1)} GB free.`, "");
if (!writable(ROOT)) record("fail", "This directory is not writable by you.", ROOT, "Move the project somewhere you own, or fix permissions with the owner's help.");
else record("ok", "The project directory is writable.", "");

const token = env.CLOUDFLARE_TUNNEL_TOKEN ?? "";
const site = (env.WEB_PUBLIC_URL ?? "").replace(/\/+$/, "");
for (const name of ["WEB_PUBLIC_URL", "SERVICE_TOKEN", "GATEWAY_TOKEN"]) {
  if (!env[name]) record("fail", `${name} is empty in .env.`, "The stack does not start without it.", "See .env.example.");
}
if (!token) {
  record("warn", "No tunnel token.", "Nothing is reachable from outside this box.",
    "Paste the token from Cloudflare Zero Trust, Networks, Tunnels into .env as CLOUDFLARE_TUNNEL_TOKEN, then run up with --tunnel.");
} else {
  record("ok", "Tunnel token is set.", "");
}
if (site.startsWith("https:")) {
  for (const [label, url, route] of [
    ["web", site, "/config.js"],
    ["room", site, "/room/health"],
    ["the API", site, "/api/v1"],
  ]) {
    try {
      const response = await fetch(`${url}${route}`, { signal: AbortSignal.timeout(6000) });
      if (response.ok) record("ok", `${label} answers on the public address.`, `${url}${route} ${response.status}`);
      else record("fail", `${label} answered ${response.status} on the public address.`, `${url}${route}`,
        "Check that the tunnel or reverse proxy points at the web container, and nothing else.");
    } catch (error) {
      record("fail", `${label} is not reachable on the public address.`, error instanceof Error ? error.message : String(error),
        "If the local port answers but the hostname does not, the tunnel, proxy or DNS is wrong, not the service.");
    }
  }

  const wsResult = await websocketProbe(site);
  if (wsResult.ok) record("ok", "Websockets upgrade on the public address.", wsResult.detail);
  else record("fail", "Websockets do not upgrade on the public address.", wsResult.detail,
    "The proxy in front must pass the Upgrade and Connection headers through.");
}

record("info", "Provider keys are stored inside the room service volume.",
  `${env.COLLABBOARD_PROJECT ?? "collabboard"}_room-data, files provider-keys.json and provider-keys.secret, mode 0600.`,
  "To wipe them: ./scripts/down.sh --wipe, or delete those two files inside the volume.");

async function websocketProbe(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, detail: `not a URL: ${url}` };
  }
  if (parsed.protocol !== "https:") return { ok: false, detail: "the public address must be https" };
  return new Promise((resolve) => {
    const socket = tls.connect({ host: parsed.hostname, port: 443, servername: parsed.hostname }, () => {
      socket.write(
        `GET /signal HTTP/1.1\r\nHost: ${parsed.hostname}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let buffer = "";
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(6000, () => done({ ok: false, detail: "timed out waiting for the upgrade" }));
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(buffer);
      if (status) done({ ok: status[1] === "101", detail: `upgrade answered ${status[1]}` });
    });
    socket.on("error", (error) => done({ ok: false, detail: error.message }));
  });
}

if (json) {
  console.log(JSON.stringify({ base, results }, null, 2));
} else {
  console.log(`\nCollabBoard doctor: base port ${base}\n`);
  for (const result of results) {
    const line = result.level === "ok" ? ok(result.title) : result.level === "warn" ? warn(result.title) : result.level === "fail" ? bad(result.title) : `info ${result.title}`;
    console.log(`  ${line}`);
    if (result.detail) console.log(`       ${result.detail}`);
    if (result.fix) console.log(`       -> ${result.fix}`);
  }
  const failures = results.filter((r) => r.level === "fail").length;
  const warnings = results.filter((r) => r.level === "warn").length;
  console.log(`\n${failures} problems, ${warnings} warnings.\n`);
}
