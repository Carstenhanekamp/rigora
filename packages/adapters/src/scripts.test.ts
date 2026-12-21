import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { failReason, runPackage, runScript } from "./scripts.ts";

it("runs a real script, and a signal ends the script's children too", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-script-"));
  writeFileSync(join(root, "late.mjs"), `import { writeFileSync } from "node:fs"; console.log("bezig"); setTimeout(() => writeFileSync("late.txt", "x"), 4000);`);
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { ok: "node -e \"console.log('hoi')\"", late: "node late.mjs" } }));
  expect(await runScript(root, "ok")).toMatchObject({ ok: true, tail: expect.stringContaining("hoi") });

  const stop = new AbortController();
  setTimeout(() => stop.abort(), 1500);
  expect((await runPackage("npm", ["run", "late"], root, stop.signal)).code).not.toBe(0);
  await new Promise((r) => setTimeout(r, 4000));
  expect(existsSync(join(root, "late.txt"))).toBe(false);
}, 30_000);

it("says so when the package manager is missing", async () => {
  const { code, output } = await runPackage("geen-pakketbeheer", ["install"], tmpdir());
  expect(code).not.toBe(0);
  if (process.platform !== "win32") expect(output).toBe("geen-pakketbeheer not found");
});

// A process group is a Unix idea; on Windows taskkill /F ends the tree at once.
it.skipIf(process.platform === "win32")("never hangs on a script that ignores the signal or leaves a process behind", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-hang-"));
  writeFileSync(join(root, "deaf.mjs"), `process.on("SIGTERM", () => {}); setTimeout(() => {}, 60_000);`);
  writeFileSync(join(root, "left.mjs"), `import { spawn } from "node:child_process"; spawn(process.execPath, ["-e", "setTimeout(() => {}, 12_000)"], { detached: true, stdio: "inherit" }).unref(); console.log("klaar");`);
  // A server left in the background goes when the script is done, so it holds no port for the next one.
  writeFileSync(join(root, "server.mjs"), `import { writeFileSync } from "node:fs"; setTimeout(() => writeFileSync("server.txt", "x"), 5000);`);
  await runPackage("sh", ["-c", `"${process.execPath}" server.mjs & echo klaar`], root);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 800);
  const start = Date.now();
  expect((await runPackage(process.execPath, ["deaf.mjs"], root, stop.signal)).code).not.toBe(0);
  expect(await runPackage(process.execPath, ["left.mjs"], root)).toMatchObject({ code: 0, output: "klaar\n" });
  expect(Date.now() - start).toBeLessThan(10_000);
  await new Promise((r) => setTimeout(r, 2500));
  expect(existsSync(join(root, "server.txt"))).toBe(false);
}, 30_000);

it("says why an install failed instead of where the log is", () => {
  const log = "npm error A complete log of this run can be found in: /x/debug-0.log";
  const script = ["npm warn deprecated x", "npm error code 1", "npm error path /p/node_modules/esbuild", "npm error command failed", "npm error command sh -c node install.js", "npm error     throw new Error(`Expected ${a}`);", "npm error           ^", "npm error", 'npm error Error: Expected "0.25.12" but got "0.28.2"', "npm error", "npm error Node.js v22.0.0", log];
  expect(failReason(script.join("\n"))).toBe('Error: Expected "0.25.12" but got "0.28.2"');
  expect(failReason(["npm error code EUSAGE", "npm error", "npm error `npm ci` can only install packages when they are in sync.", "npm error", 'npm error Run "npm help ci" for more info', log].join("\n"))).toBe("`npm ci` can only install packages when they are in sync.");
  expect(failReason("Lockfile is there\n ERR_PNPM_OUTDATED_LOCKFILE  Cannot install\n\nNote: more")).toBe("ERR_PNPM_OUTDATED_LOCKFILE  Cannot install");
  expect(failReason("pnpm not found")).toBe("pnpm not found");
  expect(failReason("")).toBe("");
});
