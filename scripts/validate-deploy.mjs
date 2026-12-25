#!/usr/bin/env node
/**
 * Structural check of the deployment files.
 *
 * There is no Docker on the machine this was written on, so this is what can actually be proven here:
 * that the compose file keeps the promises the README makes. It parses the real files and fails if a
 * service is missing a health check, a memory cap, log rotation, the project prefix, or a
 * localhost-only port binding, or if anything in the scripts touches Docker's global state.
 *
 *   node scripts/validate-deploy.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import yaml from "yaml";

const ROOT = path.resolve(import.meta.dirname, "..");
const problems = [];
const checks = [];
function check(ok, text, detail) {
  checks.push({ ok, text, detail });
  if (!ok) problems.push(`${text}${detail ? `: ${detail}` : ""}`);
}

// merge: true applies the `<<: *defaults` anchors the way docker compose does.
const compose = yaml.parse(readFileSync(path.join(ROOT, "docker-compose.yml"), "utf8"), { merge: true });
const services = compose.services ?? {};

check(Boolean(compose.name), "the compose project has a name", compose.name);
check(/COLLABBOARD_PROJECT/.test(String(compose.name)), "the project name comes from .env", String(compose.name));

const expected = ["web", "room", "board", "signaling", "gateway", "inference", "cloudflared"];
for (const name of expected) check(Boolean(services[name]), `service ${name} exists`);

for (const [name, service] of Object.entries(services)) {
  const label = `service ${name}`;
  check(String(service.container_name ?? "").includes("COLLABBOARD_PROJECT"), `${label} container name is prefixed`);
  check(service.logging?.driver === "json-file", `${label} rotates logs`, JSON.stringify(service.logging ?? null));
  check(service.logging?.options?.["max-size"], `${label} caps each log file`);
  check(Boolean(service.healthcheck?.test), `${label} has a health check`);
  check(Boolean(service.deploy?.resources?.limits?.memory), `${label} has a memory cap`);
  const networks = service.networks ?? [];
  check((Array.isArray(networks) ? networks : Object.keys(networks)).includes("collabboard"), `${label} is on our own network`);
  check(service.restart === "unless-stopped", `${label} restarts unless stopped`);
  check(service.network_mode !== "host", `${label} does not use host networking`);
  check(service.privileged !== true, `${label} is not privileged`);
  for (const port of service.ports ?? []) {
    check(String(port).startsWith("127.0.0.1:"), `${label} publishes only on localhost`, String(port));
  }
  for (const [dependency, condition] of Object.entries(service.depends_on ?? {})) {
    check(condition?.condition === "service_healthy", `${label} waits for ${dependency} to be healthy`, JSON.stringify(condition));
  }
}

check(Boolean(compose.networks?.collabboard?.name), "the network is named from the project");
check(Object.hasOwn(compose.volumes ?? {}, "room-data"), "the room data volume is declared");

// Nothing in the scripts may touch Docker's global state.
const scriptDir = path.join(ROOT, "scripts");
const forbidden = [/docker\s+system\s+prune/, /docker\s+network\s+prune/, /docker\s+volume\s+prune/, /docker\s+image\s+prune/, /docker\s+rm\s+-f\s+\$\(docker\s+ps\s+-aq\)/, /docker\s+container\s+prune/];
for (const file of readdirSync(scriptDir).filter((name) => statSync(path.join(scriptDir, name)).isFile())) {
  const text = readFileSync(path.join(scriptDir, file), "utf8");
  for (const pattern of forbidden) {
    check(!pattern.test(text), `${file} never touches global Docker state`, String(pattern));
  }
  check(!/down\s+--volumes/.test(text) || file === "down.sh", `${file} only removes volumes behind an explicit wipe`);
}

// The Kubernetes manifests.
const k8sDir = path.join(ROOT, "deploy", "k8s");
for (const file of readdirSync(k8sDir).filter((name) => name.endsWith(".yaml"))) {
  const docs = [...yaml.parseAllDocuments(readFileSync(path.join(k8sDir, file), "utf8"))].map((doc) => doc.toJSON()).filter(Boolean);
  for (const doc of docs) {
    if (!doc?.kind) continue;
    const label = `${file} ${doc.kind}/${doc.metadata?.name ?? "?"}`;
    if (doc.kind === "Namespace") {
      check(doc.metadata?.name === "collabboard", "the namespace is its own");
      continue;
    }
    check(doc.metadata?.namespace === "collabboard", `${label} lives in the collabboard namespace`);
    check(String(doc.metadata?.name ?? "").startsWith("collabboard-"), `${label} is prefixed`);
    if (doc.kind === "Deployment") {
      const containers = doc.spec?.template?.spec?.containers ?? [];
      for (const container of containers) {
        check(Boolean(container.resources?.limits?.memory), `${label} ${container.name} has limits`);
        check(Boolean(container.resources?.requests?.cpu), `${label} ${container.name} has requests`);
      }
    }
    if (doc.kind === "Service") {
      check(doc.spec?.type !== "NodePort" || Number(doc.spec?.ports?.[0]?.nodePort) > 30000, `${label} publishes no low port`);
    }
  }
}

for (const entry of checks) {
  console.log(`${entry.ok ? "ok  " : "FAIL"}  ${entry.text}${entry.detail && !entry.ok ? ` (${entry.detail})` : ""}`);
}
console.log(`\n${checks.length - problems.length} of ${checks.length} checks pass.`);
process.exit(problems.length === 0 ? 0 : 1);
