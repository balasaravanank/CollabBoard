#!/usr/bin/env node
/**
 * Measure the machine and say what the model should be given.
 *
 * It reads what the box actually has, then prints the .env lines that fit it. Nothing is changed
 * unless you pass --write, and even then it only writes the inference values.
 *
 *   node scripts/inference/probe.mjs
 *   node scripts/inference/probe.mjs --write
 */
import { cpus, totalmem, freemem } from "node:os";
import { statfsSync, existsSync, readFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const write = process.argv.includes("--write");

const run = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

const cores = cpus().length;
const model = cpus()[0]?.model?.trim() ?? "unknown CPU";
const ramGb = totalmem() / 1024 ** 3;
const freeRamGb = freemem() / 1024 ** 3;

let vramGb = 0;
let gpu = null;
const smi = run("nvidia-smi", ["--query-gpu=name,memory.total,memory.used", "--format=csv,noheader,nounits"]);
if (smi) {
  const [name, total, used] = smi.split("\n")[0].split(",").map((part) => part.trim());
  gpu = name;
  vramGb = Number(total) / 1024;
  var vramUsedGb = Number(used) / 1024;
}

let diskGb = null;
try {
  const stats = statfsSync(ROOT);
  diskGb = (stats.bavail * stats.bsize) / 1e9;
} catch {}

const docker = run("docker", ["version", "--format", "{{.Server.Version}}"]);
const nvidiaRuntime = (run("docker", ["info", "--format", "{{json .Runtimes}}"]) ?? "").includes("nvidia");

// The model this stack expects: Qwen3 4B at 4-bit, about 2.5 GB of weights.
const weightsGb = 2.6;
const headroomGb = 0.6;
const canGpu = vramGb >= weightsGb + headroomGb;
const gpuLayers = canGpu ? 99 : 0;

// Threads: leave the first two cores alone so the friend's containers and the OS keep theirs.
const threads = Math.max(2, Math.min(cores - 2, 8));
const memoryGb = Math.max(4, Math.min(Math.floor(ramGb * 0.35), 12));

const settings = {
  INFERENCE_THREADS: String(threads),
  INFERENCE_MEMORY: `${memoryGb}g`,
  INFERENCE_CPUS: String(Math.min(cores, threads + 2)),
  INFERENCE_GPU_LAYERS: String(gpuLayers),
  LOCAL_MODEL: "Qwen3 4B",
};

const rows = [
  ["CPU", `${model}, ${cores} cores`],
  ["Memory", `${ramGb.toFixed(1)} GB total, ${freeRamGb.toFixed(1)} GB free now`],
  ["GPU", gpu ? `${gpu}, ${vramGb.toFixed(1)} GB VRAM${vramUsedGb ? `, ${vramUsedGb.toFixed(1)} GB in use` : ""}` : "none visible to this user"],
  ["Disk free", diskGb === null ? "unknown" : `${diskGb.toFixed(1)} GB`],
  ["Docker", docker ? `server ${docker}` : "not reachable"],
  ["NVIDIA runtime in Docker", nvidiaRuntime ? "yes" : "no"],
  ["Model file", existsSync(path.join(ROOT, "models")) ? "models directory present" : "models directory missing"],
];

console.log("\nCollabBoard workstation probe\n");
for (const [label, value] of rows) console.log(`  ${label.padEnd(24)} ${value}`);

console.log("\nWhat this machine can do with Qwen3 4B at 4-bit (about 2.6 GB of weights):\n");
if (canGpu) {
  console.log(`  The card fits it whole. ${gpuLayers} layers on the GPU, the rest on the CPU.`);
} else if (gpu) {
  console.log(`  The card does not fit it whole (${vramGb.toFixed(1)} GB). It runs on the CPU, or partly on the card with fewer layers.`);
  console.log("  Try INFERENCE_GPU_LAYERS=12 and watch the tokens per second before raising it.");
} else {
  console.log("  No GPU this user can see, so it runs on the CPU. Expect a few tokens a second on a 4B at 4-bit.");
  console.log("  That is enough for a diagram line every few seconds, and it is honest about why it is slow.");
}

console.log("\nSuggested settings:\n");
for (const [key, value] of Object.entries(settings)) console.log(`  ${key}=${value}`);

if (write) {
  const envPath = path.join(ROOT, ".env");
  if (!existsSync(envPath)) {
    console.log("\nNo .env yet, so nothing was written. Copy .env.example to .env first.");
  } else {
    let text = readFileSync(envPath, "utf8");
    for (const [key, value] of Object.entries(settings)) {
      text = new RegExp(`^${key}=.*$`, "m").test(text) ? text.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${value}`) : `${text}\n${key}=${value}`;
    }
    appendFileSync(envPath, "");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(envPath, text);
    console.log("\nWrote those five values into .env. Nothing else was touched.");
  }
} else {
  console.log("\nRun again with --write to put these into .env.");
}
