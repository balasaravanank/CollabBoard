#!/usr/bin/env node
/**
 * Fails if a screen draws a control itself instead of using the component layer.
 *
 * The rule is what keeps the app even: a button is <Button>, a field is <Field>, and a variant is added in
 * one place rather than restyled in each screen. This check counts the exceptions, so the number is a
 * measurement rather than an opinion.
 *
 *   node scripts/validate-controls.mjs            # report and fail if any remain
 *   node scripts/validate-controls.mjs --list     # print every remaining control
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "apps/app/src");
const UI = path.join(SRC, "components/ui");

const CONTROL_CLASSES = [
  "doan-button",
  "doan-icon-button",
  "doan-input",
  "doan-textarea",
  "doan-checkbox",
  "doan-switch",
  "doan-kbd",
  "doan-chip",
  "icon-button",
  "ghost-button",
  "chrome-button",
  "pill-action",
  "send-button",
  "empty-chip",
  "composer-chip",
  "composer-plus",
  "tree-row",
  "filter-check",
  "account-trigger",
];

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules") continue;
      files.push(...walk(full));
    } else if (name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

const findings = [];
for (const file of walk(SRC)) {
  if (file.startsWith(UI)) continue;
  const text = readFileSync(file, "utf8");
  text.split("\n").forEach((line, index) => {
    for (const name of CONTROL_CLASSES) {
      if (line.includes(`"${name}`) || line.includes(` ${name}`)) findings.push(`${path.relative(ROOT, file)}:${index + 1} ${name}`);
    }
  });
}

if (findings.length === 0) {
  console.log("ok: no screen draws a control itself; every control comes from components/ui.");
  process.exit(0);
}

const byFile = new Map();
for (const finding of findings) {
  const file = finding.split(":")[0];
  byFile.set(file, (byFile.get(file) ?? 0) + 1);
}
console.log(`${findings.length} controls are still drawn by a screen, in ${byFile.size} files:`);
for (const [file, count] of [...byFile].sort((a, b) => b[1] - a[1])) console.log(`  ${count}  ${file}`);
if (process.argv.includes("--list")) for (const finding of findings) console.log(`     ${finding}`);
process.exit(1);
