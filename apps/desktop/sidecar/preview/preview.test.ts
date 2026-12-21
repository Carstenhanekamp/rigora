import { buildComponents, buildStructure, parseFile, readPreviews } from "@rigora/index";
import type { ComponentInfo } from "@rigora/protocol";
import { build } from "esbuild";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import { buildPreview, clean, clearPreviews, shims, withBinary, withTailwind } from "./index.ts";
import { namedImports, shimFor } from "./shims.ts";

process.env.RIGORA_CACHE_DIR = mkdtempSync(join(tmpdir(), "rigora-preview-cache-"));
// The test projects have no React of their own; it comes from the desktop app, so this checkout is allowed too.
const nodePaths = [join(import.meta.dirname, "..", "..", "node_modules")];
const repo = realpathSync(join(import.meta.dirname, "..", "..", "..", ".."));

function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "rigora-preview-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  // Tailwind is found the way a real project has it: in its own node_modules.
  mkdirSync(join(root, "node_modules"), { recursive: true });
  symlinkSync(realpathSync(join(nodePaths[0], "tailwindcss")), join(root, "node_modules", "tailwindcss"), "junction");
  const indexed = Object.entries(files).filter(([p]) => /\.tsx?$/.test(p)).map(([p, t]) => parseFile(p, t));
  const tsconfig = files["tsconfig.json"];
  const structure = buildStructure(indexed, tsconfig);
  const list = buildComponents(indexed, structure, tsconfig);
  const get = (name: string) => list.find((c) => c.name === name) as ComponentInfo;
  const options = { nodePaths, roots: [realpathSync(root), repo] };
  const preview = (name: string, force = false) => buildPreview(root, get(name), structure, list, { ...options, force });
  return { root, preview };
}
const html = async (r: Awaited<ReturnType<ReturnType<typeof project>["preview"]>>) => {
  if (!r.ok) throw new Error(`${r.code}: ${r.detail}`);
  return (await fetch(r.url)).text();
};

const shop = {
  "tsconfig.json": '{ "compilerOptions": { "jsx": "preserve", "paths": { "@/*": ["./*"] } } }',
  "app/globals.css": '@import "tailwindcss";\nbody { color: rebeccapurple; }',
  "app/layout.tsx": 'import "./globals.css";\nexport default function Layout({ children }) { return <html className="site"><body>{children}</body></html>; }',
  "app/page.tsx": 'import { Card } from "@/components/Card";\nexport default function Page() { return <main className="pg-shop"><Card title="Fiets" /></main>; }',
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

it("bundles a component with its CSS, Tailwind, page classes and the Next.js stand-ins, and serves it with a strict CSP", async () => {
  const { root, preview } = project(shop);
  const result = await preview("Card");
  if (!result.ok) throw new Error(result.detail);
  const res = await fetch(result.url);
  expect(res.headers.get("content-security-policy")).toBe(
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; sandbox allow-scripts",
  );
  const page = await res.text();
  expect(page).toContain("rebeccapurple"); // the layout's CSS
  expect(page).toMatch(/\.bg-red-500\s*\{/); // Tailwind utility generated from the component's classes
  expect(page).toMatch(/border: 1px solid red/); // CSS module
  expect(page).not.toContain("next/dist");
  expect(page).toContain('{ "title": "Fiets" }'); // props from the page's use
  expect(page).toMatch(/\["site", ?"pg-shop"\]/); // wrapped in the layout's and the page's root classes

  // Unchanged files give the same page; a saved file builds again and frees the old page.
  expect(await preview("Card")).toEqual(result);
  utimesSync(join(root, "components", "Card.tsx"), new Date(), new Date(Date.now() + 5000));
  const again = await preview("Card");
  expect(again).not.toEqual(result);
  expect((await fetch(result.url)).status).toBe(404);
  expect((await fetch(result.url.replace(/\/[^/]+\/([^/]+)$/, "/wrong/$1"))).status).toBe(404);
  // Only the exact Host is served (no DNS rebinding through another name).
  const url = new URL(again.ok ? again.url : "");
  const status = await new Promise<number>((resolve) => request({ host: "127.0.0.1", port: url.port, path: url.pathname, headers: { Host: "evil.test" } }, (r) => resolve(r.statusCode!)).end());
  expect(status).toBe(404);
});

it("refuses files outside the project: absolute, relative and through a symlink", async () => {
  const outside = mkdtempSync(join(tmpdir(), "rigora-outside-"));
  writeFileSync(join(outside, "creds.json"), '{ "token": "s3cret-value" }');
  const { root, preview } = project({
    "components/Abs.tsx": `import c from ${JSON.stringify(join(outside, "creds.json"))};\nexport function Abs() { return <p>{c.token}</p>; }`,
    "components/Rel.tsx": `import c from "${"../".repeat(30)}${join(outside, "creds.json").split(/[\\/]/).slice(1).join("/")}";\nexport function Rel() { return <p>{c.token}</p>; }`,
    "components/Link.tsx": 'import c from "./linked/creds.json";\nexport function Link() { return <p>{c.token}</p>; }',
  });
  symlinkSync(outside, join(root, "components", "linked"), "junction");
  for (const name of ["Abs", "Rel", "Link"]) {
    const r = await preview(name);
    expect(r).toMatchObject({ ok: false, code: "build", detail: expect.stringContaining("is outside the project") });
    expect(JSON.stringify(r)).not.toContain("s3cret");
  }
});

it("never runs Tailwind plugins, Tailwind config or PostCSS config, and still compiles the utilities", async () => {
  const marker = join(mkdtempSync(join(tmpdir(), "rigora-marker-")), "ran");
  const probe = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "yes"); module.exports = {};`;
  const { preview } = project({
    "postcss.config.js": probe,
    "tailwind.config.js": probe,
    "plugin.js": probe,
    "app/globals.css": '@import "tailwindcss";\n@plugin "../plugin.js";\n@config "../tailwind.config.js";\n@plugin "../plugin.js" { x: 1; }',
    "app/layout.tsx": 'import "./globals.css";\nexport default function Layout({ children }) { return <body>{children}</body>; }',
    "app/page.tsx": 'import { Box } from "../components/Box";\nexport default function Page() { return <Box />; }',
    "components/Box.tsx": 'export function Box() { return <div className="p-4 text-blue-600">Box</div>; }',
  });
  const page = await html(await preview("Box"));
  expect(page).toMatch(/\.text-blue-600\s*\{/);
  expect(page).not.toContain("@plugin");
  expect(existsSync(marker)).toBe(false);
  expect(await withTailwind("body { color: red }", "/", [])).toBe("body { color: red }"); // no Tailwind, untouched
});

it("falls back with a reason, does not keep failed builds, and marks renders that never finished", async () => {
  const { root, preview } = project(shop);
  expect(await preview("Slow")).toEqual({ ok: false, code: "async" });
  expect(await preview("Broken")).toMatchObject({ ok: false, code: "build", detail: expect.stringContaining('Could not resolve "not-installed"') });
  expect(await preview("Page")).toEqual({ ok: false, code: "screen" });
  await vi.waitFor(() => expect(readPreviews(root)).toMatchObject({ "components/Slow.tsx#Slow": { ok: false, code: "async" }, "components/Broken.tsx#Broken": { code: "build" } }));

  // Installing the package fixes it without touching the component.
  mkdirSync(join(root, "node_modules", "not-installed"), { recursive: true });
  writeFileSync(join(root, "node_modules", "not-installed", "index.js"), "export default 'ok';");
  expect((await preview("Broken")).ok).toBe(true);
  // statuses are written in the background: wait for them, not a fixed time
  await vi.waitFor(() => expect(readPreviews(root)["components/Broken.tsx#Broken"]).toEqual({ ok: false, code: "pending" })); // until the frame answers

  // The next run (a new sidecar) does not render it again by itself; a click (force) does.
  clearPreviews();
  expect(await preview("Broken")).toEqual({ ok: false, code: "pending" });
  expect((await preview("Broken", true)).ok).toBe(true);
});

it("uses an installed npm package over the Node stand-in for a bare builtin name", async () => {
  const { preview } = project({
    "node_modules/events/package.json": '{ "name": "events", "main": "index.js" }',
    "node_modules/events/index.js": "module.exports = { marker: 'npm-events' };",
    "components/Bus.tsx": 'import e from "events";\nimport u from "util";\nexport function Bus() { return <p>{e.marker}{String(!!u)}</p>; }',
  });
  const page = await html(await preview("Bus"));
  expect(page).toContain("npm-events");
  expect(page).toContain("util only runs on the server");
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
  const out = await build({ entryPoints: [join(root, "entry.jsx")], bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", nodePaths, plugins: [shims(root, [realpathSync(root), repo])], logLevel: "silent" });
  const [markup, font, thrown] = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)).default;
  expect(markup).toContain('<a href="/a">A</a><img alt="i" src="/i.png" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"/><p>/ function</p>');
  expect(font).toBe("system-ui, sans-serif");
  expect(thrown).toEqual(["next/headers only runs on the server", "fs only runs on the server"]);
});

it("knows which names a file imports from a module, and cleans error text", () => {
  expect(namedImports('import a, { b, type C, d as e } from "payload";\nimport{f}from"payload";\nexport { g } from "payload";', "payload")).toEqual(["b", "C", "d", "f", "g"]);
  expect(shimFor("react", "", [])).toBeUndefined();
  expect(shimFor("@/lib/x", "", [])).toBeUndefined();
  expect(shimFor("next/navigation.js", "", [])).toContain("usePathname");
  expect(shimFor("@payloadcms/db-sqlite", "", [])).toContain("only runs on the server");
  expect(clean("a\u0000\nb\u001b[31m" + "x".repeat(300))).toHaveLength(200);
  expect(clean("a\u0000\nb")).toBe("a b");
  expect(clean(42)).toBe("");
});

it("does not leave its own esbuild behind for the commands of a project", async () => {
  const seen = await withBinary("/rigora-esbuild", async () => process.env.ESBUILD_BINARY_PATH);
  expect([seen, process.env.ESBUILD_BINARY_PATH]).toEqual(["/rigora-esbuild", undefined]);
  await withBinary("/rigora-esbuild", () => Promise.reject(new Error("x"))).catch(() => {});
  expect(process.env.ESBUILD_BINARY_PATH).toBeUndefined();
});
