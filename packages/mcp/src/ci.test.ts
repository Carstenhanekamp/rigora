import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ciYaml, readCi, writeCi, type CiInput } from "./ci.ts";

const input = (over: Partial<CiInput> = {}): CiInput => ({ pm: "pnpm", files: [], pkg: { scripts: { lint: "eslint", typecheck: "tsc", test: "vitest", build: "next build", "a b": "x", "-x": "x", "x;rm": "x" } }, scripts: ["typecheck", "lint", "test"], branch: "main", folder: "", ...over });

it("writes a workflow for pnpm, npm and yarn with the project's scripts", () => {
  const pnpm = ciYaml(input());
  expect(pnpm.split("\n")[0]).toBe("# Made by Rigora");
  expect(pnpm).toContain('  push:\n    branches: ["main"]');
  expect(pnpm).toContain("      - uses: actions/checkout@v4\n      - uses: pnpm/action-setup@v4\n        with:\n          version: 10\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n      - run: pnpm install --frozen-lockfile\n");
  expect(pnpm).toContain('- run: "pnpm run typecheck"\n      - run: "pnpm run lint"\n      - run: "pnpm run test"\n');
  expect(ciYaml(input({ pkg: { ...input().pkg, packageManager: "pnpm@10.4.0" } }))).not.toContain("version: 10");

  const npm = ciYaml(input({ pm: "npm", files: ["package-lock.json", ".nvmrc"], branch: "develop" }));
  expect(npm).toContain("node-version-file: .nvmrc");
  expect(npm).toContain("- run: npm ci\n");
  expect(npm).toContain('branches: ["develop"]');
  expect(npm).not.toContain("pnpm");
  expect(ciYaml(input({ pm: "npm", pkg: { ...input().pkg, engines: { node: ">=20" } } }))).toContain('node-version: ">=20"');

  expect(ciYaml(input({ pm: "yarn" }))).toContain("- run: yarn install --frozen-lockfile\n");
  const berry = ciYaml(input({ pm: "yarn", files: [".yarnrc.yml"] }));
  expect(berry).toContain("- run: npm i -g corepack && corepack enable\n      - run: yarn install --immutable\n");
  expect(ciYaml(input({ pm: "yarn", pkg: { ...input().pkg, packageManager: "yarn@4.5.0" } }))).toContain("yarn install --immutable");
  expect(ciYaml(input({ pm: "yarn", pkg: { ...input().pkg, packageManager: "yarn@10.0.0" } }))).toContain("yarn install --immutable");
  expect(ciYaml(input({ pm: "yarn", pkg: { ...input().pkg, packageManager: "yarn@1.22.22" } }))).toContain("yarn install --frozen-lockfile");
  expect(ciYaml(input({ pm: "bun" }))).toContain("- uses: oven-sh/setup-bun@v2\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n      - run: bun install --frozen-lockfile\n");
  expect(berry).toContain('- run: "yarn run lint"');
});

it("only runs safe scripts that package.json has, build only when selected, and never secrets", () => {
  const yaml = ciYaml(input({ scripts: ["lint", "e2e", "a b", "-x", "x;rm", "lint"] }));
  expect(yaml.match(/run: "pnpm run/g)).toHaveLength(1); // e2e is not in package.json, the rest is unsafe, lint once
  expect(yaml).not.toContain("build");
  expect(ciYaml(input({ scripts: ["build"] }))).toContain('- run: "pnpm run build"');
  const injected = ciYaml(input({ pkg: { ...input().pkg, engines: { node: "${{ secrets.X }}" } } }));
  expect(injected).toContain("node-version: 22");
  for (const y of [yaml, injected, ciYaml(input({ pm: "bun" }))]) expect(y).not.toMatch(/secrets|env:|deploy|merge|\$\{\{/);
});

it("runs the commands in the project's folder and gives the actions paths from the top of the repository", () => {
  const npm = ciYaml(input({ folder: "site", pm: "npm", files: ["package-lock.json", ".nvmrc"] }));
  expect(npm).toContain('name: "rigora site"\n');
  expect(npm).toContain('    runs-on: ubuntu-latest\n    defaults:\n      run:\n        working-directory: "site"\n    steps:\n');
  expect(npm).toContain('node-version-file: "site/.nvmrc"');
  expect(ciYaml(input({ folder: "site", pkg: { ...input().pkg, packageManager: "pnpm@10.4.0" } }))).toContain('- uses: pnpm/action-setup@v4\n        with:\n          package_json_file: "site/package.json"\n');
  expect(ciYaml(input({ folder: "site", pm: "bun", pkg: { ...input().pkg, packageManager: "bun@1.3.0" } }))).toContain('bun-version-file: "site/package.json"');
  expect(ciYaml(input())).not.toContain("working-directory");
});

it("reads the state from the skills and never overwrites a file Rigora did not make", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-ci-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { lint: "eslint", test: "vitest", typecheck: "tsc" } }));
  writeFileSync(join(root, "pnpm-lock.yaml"), "");
  const skill = (folder: string, checks: string[], on = true) => {
    mkdirSync(join(root, ".claude", "skills", folder), { recursive: true });
    writeFileSync(join(root, ".claude", "skills", folder, "SKILL.md"), `---\nname: ${folder}\ndescription: x\n${on ? "" : "disable-model-invocation: true\n"}---\n\n# ${folder}\n\n## Checks\n${checks.map((c) => `- ${c}: \`pnpm run ${c}\``).join("\n")}\n`);
  };
  skill("bouwen", ["typecheck"]); // not Checken or Testen
  skill("checken", ["lint"]);
  skill("testen", ["test"]);
  let ci = await readCi(root);
  expect(ci.state).toBe("missing");
  expect(ci.yaml?.match(/run: "pnpm run (\w+)"/g)).toEqual(['run: "pnpm run lint"', 'run: "pnpm run test"']);

  await expect(writeCi(root, "main", "other text")).rejects.toThrow("intussen gewijzigd");
  // A project in a subfolder of its repository: GitHub only reads the top folder, and a file of the repository itself stays.
  const repo = mkdtempSync(join(tmpdir(), "rigora-ci-repo-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const sub = join(repo, "apps", "my web");
  cpSync(root, sub, { recursive: true });
  mkdirSync(join(repo, ".github", "workflows"), { recursive: true });
  writeFileSync(join(repo, ".github", "workflows", "rigora.yml"), "name: mine\n");
  const nested = await readCi(sub);
  expect(nested).toMatchObject({ state: "missing", path: ".github/workflows/rigora-apps-my-web.yml" });
  await writeCi(sub, "main", nested.yaml!);
  expect(readFileSync(join(repo, ".github", "workflows", "rigora-apps-my-web.yml"), "utf8")).toContain('        working-directory: "apps/my web"\n');
  expect((await readCi(sub)).state).toBe("synced");
  expect(existsSync(join(sub, ".github"))).toBe(false);
  expect(readFileSync(join(repo, ".github", "workflows", "rigora.yml"), "utf8")).toBe("name: mine\n");

  await writeCi(root, "main", ci.yaml!);
  expect(readFileSync(join(root, ".github", "workflows", "rigora.yml"), "utf8")).toBe(ci.yaml);
  expect((await readCi(root)).state).toBe("synced");

  skill("testen", ["test"], false); // a step that is off is left out
  ci = await readCi(root);
  expect(ci.state).toBe("differs");
  expect(ci.yaml).not.toContain("pnpm run test");

  writeFileSync(join(root, ".github", "workflows", "rigora.yml"), "name: mine\n");
  ci = await readCi(root);
  expect(ci.state).toBe("foreign");
  await expect(writeCi(root, "main", ci.yaml!)).rejects.toThrow("niet door Rigora gemaakt");
  expect(readFileSync(join(root, ".github", "workflows", "rigora.yml"), "utf8")).toBe("name: mine\n");
  writeFileSync(join(root, ".github", "workflows", "rigora.yml"), "# Made by Rigora, not really\nname: mine\n");
  expect((await readCi(root)).state).toBe("foreign");

  // A linked .github or .github/workflows would make Rigora write outside the project.
  const outside = mkdtempSync(join(tmpdir(), "rigora-ci-out-"));
  for (const link of [".github", join(".github", "workflows")]) {
    rmSync(join(root, ".github"), { recursive: true, force: true });
    if (link !== ".github") mkdirSync(join(root, ".github"));
    symlinkSync(outside, join(root, link), "dir");
    ci = await readCi(root);
    await expect(writeCi(root, "main", ci.yaml!)).rejects.toThrow("is een link");
    expect(existsSync(join(outside, "rigora.yml"))).toBe(false);
  }
});
