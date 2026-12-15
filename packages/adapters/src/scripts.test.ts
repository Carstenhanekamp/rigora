import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runPackage, runScript } from "./scripts.ts";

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
  if (process.platform !== "win32") expect(output).toBe("geen-pakketbeheer niet gevonden");
});
