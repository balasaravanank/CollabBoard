#!/usr/bin/env node
/**
 * Fails if anything other than styles/tokens.css defines a design token.
 *
 * Two files defining --ink or --accent is how a token layer quietly stops being one: the later file
 * wins, the app drifts from the /design page, and nobody notices until a colour looks wrong. This is
 * the check that keeps a single source of truth.
 *
 *   node scripts/validate-tokens.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const STYLES = path.join(ROOT, "apps/app/src");
const OWNER = path.join(STYLES, "styles/tokens.css");

// Every name tokens.css defines is owned by it. Deriving the list instead of writing it down means a
// token added there is protected the moment it exists.
const OWNED = [
  ...new Set(
    [...readFileSync(OWNER, "utf8").matchAll(/^\s*(--[a-zA-Z0-9-]+)\s*:/gm)].map((match) => match[1]),
  ),
].sort();
function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules") continue;
      files.push(...walk(full));
    } else if (name.endsWith(".css")) {
      files.push(full);
    }
  }
  return files;
}

const problems = [];
const files = walk(STYLES);
for (const file of files) {
  if (file === OWNER) continue;
  const text = readFileSync(file, "utf8");
  for (const token of OWNED) {
    const pattern = new RegExp(`^\\s*--${token}\\s*:`, "m");
    if (pattern.test(text)) problems.push(`${path.relative(ROOT, file)} defines --${token}`);
  }
}

if (problems.length === 0) {
  console.log(`ok: ${files.length} stylesheets checked, only styles/tokens.css defines a token.`);
  process.exit(0);
}
console.log("Design tokens are defined outside styles/tokens.css:\n");
for (const problem of problems) console.log(`  - ${problem}`);
console.log("\nMove the value into styles/tokens.css, or point the other file at the token.");
process.exit(1);
