import type { Route } from "@rigora/protocol";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkRecipe, formatPackages, installRecipe, readPackages, RECIPES, type Install } from "./packages.ts";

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
    { kind: "manual", text: expect.stringContaining("playwright install") },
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
  expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done", "manual"]);
  expect(ran).toEqual([["pnpm", "add", "--save-dev", "@playwright/test"]]);
  expect(read(root, "playwright.config.ts")).toContain('testDir: "./e2e"');
  expect(read(root, join("e2e", "home.spec.ts"))).toContain("home page loads");
  expect(read(root, ".gitignore")).toBe("node_modules\n/test-results/\n/playwright-report/\n/playwright/.cache/\n");
  const pkg = read(root, "package.json");
  expect(JSON.parse(pkg).scripts).toEqual({ dev: "next dev", "test:e2e": "playwright test" });
  expect(pkg).toContain('\n    "scripts"'); // the file's own indent

  // The project's package manager failing shows its reason; the files stay.
  const rybbit = (await readPackages(root, routes)).recipes.find((r) => r.id === "rybbit")!;
  const out = await installRecipe(root, "rybbit", rybbit.key, routes, run);
  expect(out.find((s) => s.label === ".env.example")?.state).toBe("done");
  expect(read(root, ".env.example")).toBe("DATABASE_URI=\nNEXT_PUBLIC_RYBBIT_HOST=https://stats.example\nNEXT_PUBLIC_RYBBIT_SITE_ID=\n");
  await expect(installRecipe(root, "rybbit", rybbit.key, routes, run)).rejects.toThrow("al geïnstalleerd");

  const root2 = project();
  writeFileSync(join(root2, "package.json"), "{}");
  const p2 = (await readPackages(root2)).recipes.find((r) => r.id === "playwright")!;
  const failed = await installRecipe(root2, "playwright", p2.key, [], async () => ({ code: 1, output: "spawn pnpm ENOENT" }));
  expect(failed.find((s) => s.label.startsWith("pnpm"))).toEqual({ label: "pnpm add --save-dev @playwright/test", state: "error", detail: "pnpm niet gevonden" });
});

it("checks recipes and their paths", async () => {
  expect(RECIPES.map((r) => r.id)).toEqual(["sitemap-robots", "llms-txt", "playwright", "rybbit"]);
  expect(() => checkRecipe({ id: "x", name: "X", category: "Y", devPackages: ["a; rm -rf /"] })).toThrow("ongeldig");
  expect(() => checkRecipe({ id: "x", name: "X", category: "Y", env: ["lower"] })).toThrow("ongeldig");
  const root = project();
  for (const path of ["../outside.ts", ".env", ".env.local", ".git/hooks/pre-commit", "/etc/x"]) {
    await expect(readPackages(root, [], [checkRecipe({ id: "x", name: "X", category: "Y", files: [{ path, lines: [] }] })])).rejects.toThrow("niet toegestaan");
  }
  await expect(readPackages(mkdtempSync(join(tmpdir(), "rigora-pkg-")))).rejects.toThrow("Geen package.json");
});
