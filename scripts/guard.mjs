#!/usr/bin/env node
// Repo guard: keeps things out of this public AGPL repository that belong in the
// private rigora-cloud repository. Runs locally (`pnpm guard`) and in CI.
// No dependencies, works on macOS, Windows and Linux.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const inCI = Boolean(process.env.GITHUB_ACTIONS);
const problems = [];

function report(file, message) {
  problems.push({ file, message });
}

// ---------------------------------------------------------------------------
// Files to check: tracked and staged files from git, or a folder walk outside git.

function listFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split("\0").filter(Boolean);
  } catch {
    const skip = new Set(["node_modules", ".git", "target", "dist"]);
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (skip.has(name)) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else files.push(relative(root, full).split(sep).join("/"));
      }
    };
    walk(root);
    return files;
  }
}

const files = listFiles().map((f) => f.split(sep).join("/"));

// ---------------------------------------------------------------------------
// 1. Paths that belong in rigora-cloud.

const forbiddenPaths = [
  [/^apps\/(web|website|site|marketing|account|accounts|billing|ops|admin)\//, "website, accounts, billing and cloud operations belong in rigora-cloud"],
  [/^(infra|terraform|k8s|kubernetes|deploy\/cloud)\//, "cloud infrastructure belongs in rigora-cloud"],
  [/(^|\/)\.env(\.[^/]*)?$/, "never commit .env files; commit .env.example with placeholder values instead"],
  [/(^|\/)(id_rsa|id_ecdsa|id_ed25519)$/, "never commit private SSH keys"],
  [/\.(pem|p12|pfx|key|keystore|jks|mobileprovision)$/, "never commit keys or certificates"],
];
const allowedEnvFiles = /(^|\/)\.env\.(example|sample|template)$/;

for (const file of files) {
  for (const [pattern, why] of forbiddenPaths) {
    if (pattern.test(file) && !allowedEnvFiles.test(file)) report(file, why);
  }
}

// 2. A proprietary/ folder may only exist with its own license (see project plan 10.1).
if (files.some((f) => f.startsWith("proprietary/")) && !files.includes("proprietary/LICENSE")) {
  report("proprietary/", "proprietary/ needs its own LICENSE file before any code goes in");
}

// ---------------------------------------------------------------------------
// 3. Payment and billing packages.

const forbiddenNpm = [/^stripe$/, /^@stripe\//, /^@paddle\//, /^paddle-/, /^@lemonsqueezy\//, /^mollie-api/, /^@mollie\//, /^braintree/, /^@paypal\//];
const forbiddenCrates = [/^async-stripe$/, /^stripe-rust$/, /^stripe$/];

for (const file of files.filter((f) => f.endsWith("package.json"))) {
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(root, file), "utf8"));
  } catch {
    report(file, "package.json is not valid JSON");
    continue;
  }
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (forbiddenNpm.some((p) => p.test(name))) report(file, `payment package "${name}" belongs in rigora-cloud`);
    }
  }
}

for (const file of files.filter((f) => f.endsWith("Cargo.toml"))) {
  const text = readFileSync(join(root, file), "utf8");
  for (const line of text.split(/\r?\n/)) {
    const name = line.match(/^\s*([A-Za-z0-9_-]+)\s*=/)?.[1];
    if (name && forbiddenCrates.some((p) => p.test(name))) report(file, `payment crate "${name}" belongs in rigora-cloud`);
  }
}

// ---------------------------------------------------------------------------
// 4. Code must not reference the private repo, and must not hold live payment keys.

const codeExt = /\.(ts|tsx|js|jsx|mjs|cjs|rs|json|toml|ya?ml|css|html|sh|ps1)$/;
const codeDirs = /^(apps|packages|recipes|fixtures|scripts|\.github)\//;
const selfFile = "scripts/guard.mjs";
const contentRules = [
  [/rigora-cloud|@rigora-cloud\//, "this repo never references rigora-cloud (one direction only)"],
  [/\b(sk|rk)_live_[0-9A-Za-z]{10,}/, "live payment secret key"],
  [/\bwhsec_[0-9A-Za-z]{10,}/, "payment webhook secret"],
  [/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, "private key"],
];

for (const file of files) {
  if (file === selfFile || !codeExt.test(file) || !codeDirs.test(file)) continue;
  const full = join(root, file);
  if (!existsSync(full) || statSync(full).size > 2_000_000) continue;
  const lines = readFileSync(full, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const [pattern, why] of contentRules) {
      if (pattern.test(line)) report(`${file}:${i + 1}`, why);
    }
  });
}

// ---------------------------------------------------------------------------
// 5. Licenses stay what they are.

const licenseChecks = [
  ["LICENSE", /GNU AFFERO GENERAL PUBLIC LICENSE/, "root LICENSE must be AGPL-3.0"],
  ["packages/protocol/LICENSE", /^MIT License/, "packages/protocol/LICENSE must be MIT"],
];
for (const [file, pattern, why] of licenseChecks) {
  const full = join(root, file);
  if (!existsSync(full) || !pattern.test(readFileSync(full, "utf8"))) report(file, why);
}

// ---------------------------------------------------------------------------

if (problems.length === 0) {
  console.log(`guard: ok (${files.length} files checked)`);
  process.exit(0);
}

for (const { file, message } of problems) {
  if (inCI) {
    const [path, line] = file.split(":");
    console.log(`::error file=${path}${line ? `,line=${line}` : ""}::${message}`);
  } else {
    console.error(`✗ ${file}  ${message}`);
  }
}
console.error(`\nguard: ${problems.length} problem(s). See section 1 of AGENTS.md.`);
process.exit(1);
