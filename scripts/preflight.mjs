#!/usr/bin/env node
/**
 * Preflight: can this stack start here, right now, without touching anything that is not ours?
 *
 * This is the part that matters on a shared box. It reads the one base port, works out every port the
 * stack would bind, and checks each against what is actually listening. If one is taken it names the
 * port and who holds it, and it either moves the whole block (--auto-move) or stops. It never starts
 * half a stack, because it never starts anything: up.sh runs it first and refuses to continue if it
 * exits non-zero.
 *
 *   node scripts/preflight.mjs              check the configured block
 *   node scripts/preflight.mjs --auto-move  find the next free block of six and print the .env line
 *   node scripts/preflight.mjs --apply      write that line into .env
 *   node scripts/preflight.mjs --json       machine output for up.sh
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import {
  ROOT, readEnv, basePort, plan, listeningPorts, portOwner, dockerPortOwners,
  dockerAvailable, diskFreeGb, writable, ok, warn, bad,
} from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const autoMove = args.has("--auto-move") || args.has("--apply");
const apply = args.has("--apply");
const json = args.has("--json");

const env = readEnv();
const base = basePort(env);
const findings = [];
const problems = [];

function note(level, text, detail) {
  findings.push({ level, text, detail });
}

function blockIsFree(candidate) {
  const listening = listeningPorts();
  return plan(candidate).every((service) => !listening.has(service.port));
}

function describePort(port, owners) {
  const container = owners.get(port);
  if (container) return `held by container ${container}`;
  const owner = portOwner(port);
  if (!owner) return "held by a process this user cannot see, which is not ours";
  return `held by ${owner.name} (pid ${owner.pid})`;
}

if (!existsSync(path.join(ROOT, ".env"))) {
  note("warn", "No .env yet.", "Copy .env.example to .env and fill the tunnel token and hostnames.");
}

if (base < 1024) problems.push(`Base port ${base} is below 1024, which needs root to bind. Pick 7400 or another port above 1024.`);
if (base + 10 > 65535) problems.push(`Base port ${base} leaves no room above it for the services. Use something under 65525.`);

const owners = dockerPortOwners();
const listening = listeningPorts();
const wanted = plan(base);
// A port our own stack already holds is an update in place, not a conflict.
const ours = `${env.COLLABBOARD_PROJECT || "collabboard"}-`;
const busy = wanted.filter((service) => listening.has(service.port) && !owners.get(service.port)?.startsWith(ours));

if (busy.length === 0) {
  note("ok", `All ${wanted.length} ports from ${base} to ${base + wanted.length - 1} are free or already ours.`, wanted.map((s) => `${s.name} ${s.port}`).join(", "));
} else if (autoMove) {
  let candidate = base + 10;
  while (candidate + 10 < 65535 && !blockIsFree(candidate)) candidate += 10;
  if (!blockIsFree(candidate)) {
    problems.push(`No free block of ports found above ${base}. Free some ports, then run this again.`);
  } else {
    note("warn", `${busy.length} of our ports are taken; the next free block starts at ${candidate}.`,
      busy.map((service) => `${service.port} ${describePort(service.port, owners)}`).join("; "));
    if (apply) {
      const envPath = path.join(ROOT, ".env");
      const text = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
      const next = /^COLLABBOARD_BASE_PORT=.*$/m.test(text)
        ? text.replace(/^COLLABBOARD_BASE_PORT=.*$/m, `COLLABBOARD_BASE_PORT=${candidate}`)
        : `${text}\nCOLLABBOARD_BASE_PORT=${candidate}\n`;
      writeFileSync(envPath, next);
      note("ok", `Wrote COLLABBOARD_BASE_PORT=${candidate} into .env.`, "Run up again; nothing else needs to change.");
    } else {
      note("ok", `Set COLLABBOARD_BASE_PORT=${candidate} in .env to move the whole stack.`, "Or run this with --apply.");
    }
  }
} else {
  for (const service of busy) {
    problems.push(
      `Port ${service.port} (${service.name}) is ${describePort(service.port, owners)}. ` +
        `Either free it, or run "node scripts/preflight.mjs --apply" to move the whole stack to the next free block.`,
    );
  }
}

if (env.MODEL_FILE) {
  const modelPath = env.MODEL_FILE.startsWith(".") ? path.join(ROOT, env.MODEL_FILE) : env.MODEL_FILE;
  if (!existsSync(modelPath)) {
    note("warn", "The model file is not there yet.", `${modelPath} is missing, so the ai profile will not start. Everything else runs without it.`);
  } else {
    note("ok", "Model file present.", modelPath);
  }
}

if (!env.CLOUDFLARE_TUNNEL_TOKEN) {
  note("warn", "No Cloudflare tunnel token in .env.", "The stack still runs on 127.0.0.1; nothing outside this box can reach it until the token is set.");
} else {
  note("ok", "Tunnel token present.", "cloudflared connects out; nothing is published on a public interface.");
}

const free = diskFreeGb(ROOT);
if (free === null) note("warn", "Could not read free disk space.", "Check it yourself with df -h.");
else if (free < 5) problems.push(`Only ${free.toFixed(1)} GB free where the stack lives. Docker images and the model need more; free some space first.`);
else note("ok", `${free.toFixed(1)} GB free.`, "");

if (!writable(ROOT)) problems.push(`This directory is not writable by you: ${ROOT}. Run the stack from a directory you own.`);
else note("ok", "This directory is writable.", ROOT);

if (!dockerAvailable()) note("warn", "Docker is not reachable from here.", "The preflight can still check ports, but nothing can start until Docker answers.");
else note("ok", "Docker answers.", "");

const report = { ok: problems.length === 0, base, ports: plan(base).map((s) => ({ name: s.name, port: s.port })), findings, problems };

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`\nCollabBoard preflight: base port ${base}\n`);
  for (const finding of findings) {
    const line = finding.level === "ok" ? ok(finding.text) : finding.level === "warn" ? warn(finding.text) : bad(finding.text);
    console.log(`  ${line}`);
    if (finding.detail) console.log(`       ${finding.detail}`);
  }
  if (problems.length > 0) {
    console.log("\nNot starting. Fix these first:\n");
    for (const problem of problems) console.log(`  - ${problem}`);
    console.log("");
  } else {
    console.log("\nClear to start: every port we need is free and nothing here touches containers that are not ours.\n");
  }
}

process.exit(problems.length === 0 ? 0 : 1);
