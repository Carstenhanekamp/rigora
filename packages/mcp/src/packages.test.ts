import type { Route } from "@rigora/protocol";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkRecipe, formatPackages, installRecipe, readPackages, RECIPES, retryExec, type Install } from "./packages.ts";

const project = () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-pkg-"));
  mkdirSync(join(root, "src", "app"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "shop", scripts: { dev: "next dev" }, dependencies: { next: "15.0.0" } }, null, 4));
  writeFileSync(join(root, "pnpm-lock.yaml"), "");
  writeFileSync(join(root, ".gitignore"), "node_modules\n/test-results/");
  writeFileSync(join(root, ".env.example"), "DATABASE_URI=\nNEXT_PUBLIC_RYBBIT_HOST=https://stats.example\n");
  return root;
};
const routes: Route[] = [
  { path: "/", kind: "page", file: "src/app/(site)/page.tsx" },
  { path: "/about", kind: "page", file: "src/app/(site)/about/page.tsx" },
  { path: "/blog/[slug]", kind: "page", file: "src/app/(site)/blog/[slug]/page.tsx" },
  { path: "/api/orders", kind: "api", file: "src/app/api/orders/route.ts" },
];
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

it("detects what the project has and plans only what is missing", async () => {
  const root = project();
  writeFileSync(join(root, "src", "app", "robots.ts"), "keep me");
  const o = await readPackages(root, [...routes, { path: "/llms.txt", kind: "api", file: "src/app/llms.txt/route.ts" }]);
  expect(o.packageManager).toBe("pnpm");
  const by = Object.fromEntries(o.recipes.map((r) => [r.id, r]));
  expect(by["llms-txt"]).toMatchObject({ installed: true, found: "/llms.txt", changes: [] });
  expect(by["sitemap-robots"].changes).toEqual([
    { kind: "create", path: "src/app/sitemap.ts", text: expect.stringContaining('const paths: string[] = ["/","/about"];') },
    { kind: "keep", path: "src/app/robots.ts" },
    { kind: "append", path: ".env.example", lines: ["NEXT_PUBLIC_SITE_URL="] },
  ]);
  expect(by.playwright.changes.filter((c) => c.kind !== "create")).toEqual([
    { kind: "append", path: ".gitignore", lines: ["/playwright-report/", "/playwright/.cache/"] },
    { kind: "script", name: "test:e2e", command: "playwright test" },
    { kind: "install", command: ["pnpm", "add", "--save-dev", "@playwright/test"] },
    { kind: "exec", command: ["pnpm", "exec", "playwright", "install", "chromium"] },
  ]);
  // A name with a value already counts; values are never written.
  expect(by.rybbit.changes.find((c) => c.kind === "append")).toEqual({ kind: "append", path: ".env.example", lines: ["NEXT_PUBLIC_RYBBIT_SITE_ID="] });
  expect(formatPackages(o).split("\n")[0]).toBe("4 recipes · 1 installed · pnpm");
  expect(formatPackages(o, "playwright")).toContain("- run pnpm add --save-dev @playwright/test");

  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "@playwright/test": "1" } }));
  expect((await readPackages(root)).recipes.find((r) => r.id === "playwright")).toMatchObject({ installed: true, found: "@playwright/test" });
});

it("installs exactly the planned changes after the click, and refuses a stale plan", async () => {
  const root = project();
  const ran: string[][] = [];
  const run: Install = async (command) => (ran.push(command), { code: 0, output: "" });
  const plan = (await readPackages(root, routes)).recipes.find((r) => r.id === "playwright")!;
  await expect(installRecipe(root, "playwright", "stale", routes, run)).rejects.toThrow("intussen gewijzigd");

  const steps = await installRecipe(root, "playwright", plan.key, routes, run);
  expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done", "done"]);
  expect(ran).toEqual([
    ["pnpm", "add", "--save-dev", "@playwright/test"],
    ["pnpm", "exec", "playwright", "install", "chromium"],
  ]);
  expect(read(root, "playwright.config.ts")).toContain('command: "pnpm dev"'); // the project's package manager
  expect(read(root, join("e2e", "home.e2e.ts"))).toContain("home page loads"); // not *.spec.ts: Vitest's default include
  expect(read(root, ".gitignore")).toBe("node_modules\n/test-results/\n/playwright-report/\n/playwright/.cache/\n");
  const pkg = read(root, "package.json");
  expect(JSON.parse(pkg).scripts).toEqual({ dev: "next dev", "test:e2e": "playwright test" });
  expect(pkg).toContain('\n    "scripts"'); // the file's own indent

  // Env names: only the missing one is added, without a value.
  const rybbit = (await readPackages(root, routes)).recipes.find((r) => r.id === "rybbit")!;
  const out = await installRecipe(root, "rybbit", rybbit.key, routes, run);
  expect(out.find((s) => s.label === ".env.example")?.state).toBe("done");
  expect(read(root, ".env.example")).toBe("DATABASE_URI=\nNEXT_PUBLIC_RYBBIT_HOST=https://stats.example\nNEXT_PUBLIC_RYBBIT_SITE_ID=\n");
  await expect(installRecipe(root, "rybbit", rybbit.key, routes, run)).rejects.toThrow("al geïnstalleerd");
});

it("keeps a recipe installable after the package manager fails, and finishes it on a retry", async () => {
  const root = project();
  writeFileSync(join(root, "package.json"), "{}");
  const first = (await readPackages(root)).recipes.find((r) => r.id === "playwright")!;
  const failed = await installRecipe(root, "playwright", first.key, [], async () => ({ code: 1, output: "spawn pnpm ENOENT" }));
  expect(failed.find((s) => s.label.startsWith("pnpm add"))).toEqual({ label: "pnpm add --save-dev @playwright/test", state: "error", detail: "pnpm niet gevonden" });
  expect(failed.at(-1)).toMatchObject({ label: "pnpm exec playwright install chromium", state: "skipped" }); // nothing to run yet
  expect(existsSync(join(root, "playwright.config.ts"))).toBe(true); // the files stay

  const again = (await readPackages(root)).recipes.find((r) => r.id === "playwright")!;
  expect(again.installed).toBe(false); // playwright.config.ts exists, but @playwright/test is missing
  expect(again.changes.map((c) => c.kind)).toEqual(["keep", "keep", "install", "exec"]);
  const ran: string[][] = [];
  const add: Install = async (command) => {
    ran.push(command);
    if (command[1] === "exec") return { code: 1, output: "Download failed: network" };
    writeFileSync(join(root, "package.json"), JSON.stringify({ ...JSON.parse(read(root, "package.json")), devDependencies: { "@playwright/test": "1" } }));
    return { code: 0, output: "" };
  };
  const second = await installRecipe(root, "playwright", again.key, [], add);
  expect(second.map((s) => s.state)).toEqual(["skipped", "skipped", "done", "error"]);
  expect(second[3]).toMatchObject({ detail: "Download failed: network", retry: true });
  expect((await readPackages(root)).recipes.find((r) => r.id === "playwright")?.installed).toBe(true);
  // Opnieuw runs only the browser download.
  expect(await retryExec(root, "playwright", async (command) => (ran.push(command), { code: 0, output: "" }))).toEqual([{ label: "pnpm exec playwright install chromium", state: "done", detail: "klaar" }]);
  expect(ran.map((c) => c.join(" "))).toEqual(["pnpm add --save-dev @playwright/test", "pnpm exec playwright install chromium", "pnpm exec playwright install chromium"]);
  await expect(retryExec(project(), "playwright")).rejects.toThrow("eerst");
});

it("keeps CRLF line endings and fails on a file it cannot read", async () => {
  const root = project();
  writeFileSync(join(root, "package.json"), '{\r\n  "scripts": {}\r\n}\r\n');
  writeFileSync(join(root, ".gitignore"), "node_modules\r\n");
  const p = (await readPackages(root)).recipes.find((r) => r.id === "playwright")!;
  await installRecipe(root, "playwright", p.key, [], async () => ({ code: 0, output: "" }));
  for (const file of ["package.json", ".gitignore"]) expect(read(root, file).replace(/\r\n/g, "")).not.toContain("\n");
  expect(read(root, ".gitignore")).toBe("node_modules\r\n/test-results/\r\n/playwright-report/\r\n/playwright/.cache/\r\n");

  const broken = project();
  mkdirSync(join(broken, "ignore.d"));
  const recipe = checkRecipe({ id: "x", name: "X", category: "Y", append: [{ path: "ignore.d", lines: ["A"] }] });
  await expect(readPackages(broken, [], [recipe])).rejects.toThrow("EISDIR");
});

// Windows needs extra rights for symlinks.
it.skipIf(process.platform === "win32")("never reads or writes through a linked folder outside the project", async () => {
  const root = project();
  const outside = mkdtempSync(join(tmpdir(), "rigora-out-"));
  symlinkSync(outside, join(root, "src", "components"));
  writeFileSync(join(outside, "RybbitScript.tsx"), "elsewhere");
  const rybbit = (await readPackages(root)).recipes.find((r) => r.id === "rybbit")!;
  expect(rybbit.installed).toBe(false); // a file through the link does not count
  const other = mkdtempSync(join(tmpdir(), "rigora-out-"));
  const root2 = project();
  symlinkSync(other, join(root2, "src", "components"));
  const plan = (await readPackages(root2)).recipes.find((r) => r.id === "rybbit")!;
  const steps = await installRecipe(root2, "rybbit", plan.key, [], async () => ({ code: 0, output: "" }));
  expect(steps[0]).toMatchObject({ label: "src/components/RybbitScript.tsx", state: "error", detail: expect.stringContaining("buiten het project") });
  expect(readdirSync(other)).toEqual([]);
});

it("checks recipes and their paths", async () => {
  expect(RECIPES.map((r) => r.id)).toEqual(["sitemap-robots", "llms-txt", "playwright", "rybbit"]);
  expect(() => checkRecipe({ id: "x", name: "X", category: "Y", devPackages: ["a; rm -rf /"] })).toThrow("ongeldig");
  expect(() => checkRecipe({ id: "x", name: "X", category: "Y", env: ["lower"] })).toThrow("ongeldig");
  expect(() => checkRecipe({ id: "x", name: "X", category: "Y", exec: [["tool", "a&&b"]] })).toThrow("ongeldig");
  const root = project();
  for (const path of ["../outside.ts", ".env", ".env.local", ".git/hooks/pre-commit", "/etc/x"]) {
    await expect(readPackages(root, [], [checkRecipe({ id: "x", name: "X", category: "Y", files: [{ path, lines: [] }] })])).rejects.toThrow("niet toegestaan");
  }
  await expect(readPackages(mkdtempSync(join(tmpdir(), "rigora-pkg-")))).rejects.toThrow("Geen package.json");
});
