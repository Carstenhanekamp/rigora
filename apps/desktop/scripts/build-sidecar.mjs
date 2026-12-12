// Builds the sidecar as a Node single executable (decision 0004) at
// src-tauri/binaries/rigora-<target-triple>, where Tauri's externalBin expects it.
// shortcut: copies the node binary that runs this script; a Homebrew node links to
// Homebrew libraries, so that build only runs on this Mac. CI uses the official node build.

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { inject } from "postject";

const root = join(import.meta.dirname, "..");
const dist = join(root, "sidecar", "dist");
const triple = execFileSync("rustc", ["--print", "host-tuple"], { encoding: "utf8" }).trim();
const bin = join(root, "src-tauri", "binaries", `rigora-${triple}${process.platform === "win32" ? ".exe" : ""}`);
const mac = process.platform === "darwin";

mkdirSync(dist, { recursive: true });
mkdirSync(join(root, "src-tauri", "binaries"), { recursive: true });

// Node 22 SEA needs one CommonJS file.
const bundle = join(dist, "rigora.cjs");
await build({ entryPoints: [join(root, "sidecar", "main.ts")], outfile: bundle, bundle: true, platform: "node", format: "cjs", target: "node22", logLevel: "warning" });

const blob = join(dist, "sea-prep.blob");
const config = join(dist, "sea-config.json");
writeFileSync(config, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ["--experimental-sea-config", config], { stdio: "inherit" });

copyFileSync(process.execPath, bin);
if (mac) execFileSync("codesign", ["--remove-signature", bin]);
await inject(bin, "NODE_SEA_BLOB", readFileSync(blob), {
  sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  ...(mac ? { machoSegmentName: "NODE_SEA" } : {}),
});
if (mac) execFileSync("codesign", ["--sign", "-", bin]);
console.log(`sidecar: ${bin}`);
