// Plan 0002 targets: first index of a 500-file project under 10 s, update after a change under 1 s.
// Usage: node scripts/index-timing.mjs [files]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectIndex } from "../packages/index/src/index.ts";

const count = Number(process.argv[2] ?? 500);
const root = mkdtempSync(join(tmpdir(), "rigora-timing-"));
const cache = join(root, ".cache");
const write = (rel, text) => {
  mkdirSync(join(root, rel, ".."), { recursive: true });
  writeFileSync(join(root, rel), text);
};

writeFileSync(join(root, ".gitignore"), ".cache/\n");
for (let i = 0; i < count; i++) {
  const kind = i % 3;
  if (kind === 0) write(join("components", `Card${i}.tsx`), `import { useState } from "react";\ninterface Card${i}Props { title: string; count?: number }\nexport function Card${i}({ title, count = 0 }: Card${i}Props) {\n  const [open, setOpen] = useState(false);\n  return <section onClick={() => setOpen(!open)}><h2>{title}</h2><p>{count}</p></section>;\n}\n`);
  if (kind === 1) write(join("app", `section${i}`, "[id]", "page.tsx"), `import { Card${i - 1} } from "../../../components/Card${i - 1}";\nexport default async function Page${i}({ params }: { params: Promise<{ id: string }> }) {\n  const { id } = await params;\n  return <Card${i - 1} title={id} />;\n}\n`);
  if (kind === 2) write(join("lib", `util${i}.ts`), `export const value${i} = ${i};\nexport function double${i}(n: number) {\n  return n * 2 + value${i};\n}\n`);
}

const time = async (fn) => {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
};

const cold = new ProjectIndex(root, cache);
const coldMs = await time(() => cold.update());
cold.close();

const warm = new ProjectIndex(root, cache);
const warmMs = await time(() => warm.update());
const warmParsed = warm.parsed;

const changed = new Promise((resolve) => warm.watch(resolve));
const changeMs = await time(async () => {
  write(join("components", "Card0.tsx"), `export function Card0({ title }: { title: string }) {\n  return <h2>{title}</h2>;\n}\n`);
  await changed;
});
warm.close();
rmSync(root, { recursive: true, force: true });

console.log(`${count} files: first index ${coldMs} ms (parsed ${cold.parsed}), reopen ${warmMs} ms (parsed ${warmParsed}), change ${changeMs} ms`);
if (coldMs > 10_000 || changeMs > 1_000) process.exitCode = 1;
