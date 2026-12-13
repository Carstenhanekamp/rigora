import { buildComponents, buildStructure, parseFile } from "@rigora/index";
import type { ComponentInfo } from "@rigora/protocol";
import { build } from "esbuild";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { buildPreview, shims } from "./index.ts";
import { namedImports, shimFor } from "./shims.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-preview-cache-"));
// The test project has no node_modules of its own; React and Tailwind come from the desktop app's.
const nodePaths = [join(import.meta.dirname, "..", "..", "node_modules")];

function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "rigora-preview-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  // Tailwind is found the way a real project has it: in its own node_modules.
  mkdirSync(join(root, "node_modules"));
  symlinkSync(realpathSync(join(nodePaths[0], "tailwindcss")), join(root, "node_modules", "tailwindcss"), "junction");
  const indexed = Object.entries(files).filter(([p]) => /\.tsx?$/.test(p)).map(([p, t]) => parseFile(p, t));
  const tsconfig = files["tsconfig.json"];
  const structure = buildStructure(indexed, tsconfig);
  const components = buildComponents(indexed, structure, tsconfig);
  const get = (name: string) => components.find((c) => c.name === name) as ComponentInfo;
  return { root, structure, get };
}

const shop = {
  "tsconfig.json": '{ "compilerOptions": { "jsx": "preserve", "paths": { "@/*": ["./*"] } } }',
  "app/globals.css": '@import "tailwindcss";\nbody { color: rebeccapurple; }',
  "app/layout.tsx": 'import "./globals.css";\nexport default function Layout({ children }) { return <html><body>{children}</body></html>; }',
  "app/page.tsx": 'import { Card } from "@/components/Card";\nexport default function Page() { return <Card title="Fiets" />; }',
  "components/card.module.css": ".frame { border: 1px solid red; }",
  "components/Card.tsx": `"use client";
import Link from "next/link";
import Image from "next/image";
import { Inter } from "next/font/google";
import { usePathname } from "next/navigation";
import { getPayload } from "payload";
import styles from "./card.module.css";
const inter = Inter({ subsets: ["latin"] });
export function Card({ title }: { title: string }) {
  return <div className={styles.frame + " bg-red-500 " + inter.className}><Link href="/x">{title}</Link><Image src="/a.png" alt="" width={1} height={1} />{usePathname()}</div>;
}`,
  "components/Broken.tsx": 'import x from "not-installed";\nexport function Broken() { return <p>{x}</p>; }',
  "components/Slow.tsx": "export async function Slow() { return <p />; }",
};

it("bundles a component with its CSS, Tailwind and the Next.js stand-ins, and serves it with a strict CSP", async () => {
  const { root, structure, get } = project(shop);
  const card = get("Card");
  expect(card.example).toEqual({ props: { title: "Fiets" }, from: "usage" });
  const result = await buildPreview(root, card, structure, { nodePaths });
  if (!result.ok) throw new Error(result.detail);
  const res = await fetch(result.url);
  expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(res.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
  const html = await res.text();
  expect(html).toContain("rebeccapurple"); // the layout's CSS
  expect(html).toMatch(/\.bg-red-500\s*\{/); // Tailwind utility generated from the component's classes
  expect(html).toMatch(/border: 1px solid red/); // CSS module
  expect(html).not.toContain("next/dist");
  expect(html).toContain('{ "title": "Fiets" }');

  // Unchanged files give the same page; a saved file builds again.
  expect(await buildPreview(root, card, structure, { nodePaths })).toEqual(result);
  utimesSync(join(root, "components", "Card.tsx"), new Date(), new Date(Date.now() + 5000));
  expect(await buildPreview(root, card, structure, { nodePaths })).not.toEqual(result);
  expect((await fetch(result.url.replace(/\/[^/]+\/([^/]+)$/, "/wrong/$1"))).status).toBe(404);
});

it("falls back with a reason for async components and failed builds, and records it", async () => {
  const { root, structure, get } = project(shop);
  expect(await buildPreview(root, get("Slow"), structure, { nodePaths })).toEqual({ ok: false, code: "async" });
  const broken = await buildPreview(root, get("Broken"), structure, { nodePaths });
  expect(broken).toMatchObject({ ok: false, code: "build", detail: expect.stringContaining('Could not resolve "not-installed"') });
  expect(await buildPreview(root, get("Page"), structure, { nodePaths })).toEqual({ ok: false, code: "screen" });
  await new Promise((r) => setTimeout(r, 50)); // the status file is written in the background
  const { readPreviews } = await import("@rigora/index");
  expect(readPreviews(root)).toMatchObject({ "components/Slow.tsx#Slow": { ok: false, code: "async" }, "components/Broken.tsx#Broken": { code: "build" } });
});

it("renders the stand-ins for next/link, next/image, next/font and next/navigation", async () => {
  const root = mkdtempSync(join(tmpdir(), "rigora-shims-"));
  writeFileSync(
    join(root, "entry.jsx"),
    `import { renderToStaticMarkup } from "react-dom/server.browser";
import Link from "next/link";
import Image from "next/image";
import { Inter as Font } from "next/font/google";
import { useRouter, usePathname } from "next/navigation";
import { cookies } from "next/headers";
import fs from "fs";
const T = () => <p>{usePathname()} {typeof useRouter().push}</p>;
let thrown = [];
for (const f of [() => cookies(), () => fs.readFileSync("x")]) try { f(); } catch (e) { thrown.push(e.message); }
export default [renderToStaticMarkup(<><Link href={{ pathname: "/a" }} prefetch>A</Link><Image src={{ src: "/i.png" }} alt="i" fill priority /><T /></>), Font().style.fontFamily, thrown];`,
  );
  const out = await build({ entryPoints: [join(root, "entry.jsx")], bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", nodePaths, plugins: [shims(root)], logLevel: "silent" });
  const [markup, font, thrown] = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)).default;
  expect(markup).toContain('<a href="/a">A</a><img alt="i" src="/i.png" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"/><p>/ function</p>');
  expect(font).toBe("system-ui, sans-serif");
  expect(thrown).toEqual(["next/headers only runs on the server", "fs only runs on the server"]);
});

it("knows which names a file imports from a module", () => {
  expect(namedImports('import a, { b, type C, d as e } from "payload";\nimport{f}from"payload";\nexport { g } from "payload";', "payload")).toEqual(["b", "C", "d", "f", "g"]);
  expect(shimFor("react", "", [])).toBeUndefined();
  expect(shimFor("@/lib/x", "", [])).toBeUndefined();
  expect(shimFor("next/navigation.js", "", [])).toContain("usePathname");
  expect(shimFor("@payloadcms/db-sqlite", "", [])).toContain("only runs on the server");
});
