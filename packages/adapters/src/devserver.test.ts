import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { busyPort, candidatePorts, devScript, frameBlocked, pagePath, pathsIn, projectProbe, routePattern, stopMessage, urlInOutput } from "./devserver.ts";

const project = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "rigora-dev-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
};

describe("dev script and port", () => {
  it("finds the dev script and the ports it may use", async () => {
    expect(await devScript(project({ "package.json": '{"scripts":{"build":"next build","dev":"next dev -p 4000"}}' }))).toEqual({ name: "dev", command: "next dev -p 4000" });
    expect(await devScript(project({ "package.json": '{"scripts":{"develop":"next dev"}}' }))).toMatchObject({ name: "develop" });
    expect(await devScript(project({ "package.json": '{"scripts":{"build":"next build"}}' }))).toBeUndefined();
    expect(await devScript(project({}))).toBeUndefined();
    expect(candidatePorts("next dev -p 4000")).toEqual([4000, 3000, 3001, 3002, 3003]);
    expect(candidatePorts("cross-env PORT=3001 next dev")).toEqual([3001, 3000, 3002, 3003]);
    expect(candidatePorts("next dev --turbopack")).toEqual([3000, 3001, 3002, 3003]);
  });

  it("reads the address and the reason it stopped from the output", () => {
    expect(urlInOutput("   ▲ Next.js 16.0.1\n   - Local:        http://localhost:3001\n   - Network:      http://192.168.1.4:3001")).toBe("http://localhost:3001");
    expect(urlInOutput("  \u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://127.0.0.1:\u001b[1m5173\u001b[22m/\u001b[39m")).toBe("http://localhost:5173");
    expect(urlInOutput("compiling...")).toBeUndefined();
    // The Local line wins over an earlier address (an env check, a proxy, the network line).
    expect(urlInOutput("Payload at http://localhost:3000/admin\n   - Local:        http://localhost:3001\n")).toBe("http://localhost:3001");
    expect(busyPort("Error: listen EADDRINUSE: address already in use :::3000")).toBe(3000);
    expect(busyPort("error: Port 5173 is already in use")).toBe(5173);
    expect(stopMessage("Error: listen EADDRINUSE: address already in use :::3000\n")).toBe("Port 3000 is already in use.");
    expect(stopMessage("> next dev\n\nError: Cannot find module 'next'\n")).toMatch(/^The project's packages are not installed/);
    expect(stopMessage("sh: next: command not found\n")).toMatch(/^The project's packages/);
    expect(stopMessage("'next' is not recognized as an internal or external command,\r\noperable program or batch file.")).toMatch(/^The project's packages/);
    expect(stopMessage("Error: Cannot find module './x'\n")).toBe("The dev server stopped: Error: Cannot find module './x'");
    expect(stopMessage("sh: git: command not found\n" + "ok\n".repeat(20) + "Error: boom\n")).toBe("The dev server stopped: Error: boom"); // an early error from another tool
    expect(stopMessage("Error: Cannot find module 'next/dist/bin/next'\n")).toMatch(/^The project's packages/);
    expect(stopMessage("")).toBe("The dev server stopped.");
    // Next.js moved to another port and then failed for another reason: not a busy port.
    const moved = " ⚠ Port 3000 is in use by process 812, using available port 3001 instead.\n - Local: http://localhost:3001\nError: Cannot find module 'payload'\n";
    expect(busyPort(moved)).toBeUndefined();
    expect(stopMessage(moved)).toMatch(/^The project's packages/);
    expect(busyPort("Error: listen EADDRINUSE: address already in use\nready in 12 ms")).toBeUndefined();
  });
});

describe("a real value for a dynamic route", () => {
  it("turns a route into a pattern", () => {
    expect(routePattern("/blog/[slug]").test("/blog/hello")).toBe(true);
    expect(routePattern("/blog/[slug]").test("/blog/hello/more")).toBe(false);
    expect(routePattern("/blog/[slug]").test("/blog")).toBe(false);
    expect(routePattern("/docs/[...path]").test("/docs/a/b")).toBe(true);
    expect(routePattern("/docs/[...path]").test("/docs")).toBe(false);
    expect(routePattern("/shop/[[...rest]]").test("/shop")).toBe(true);
    expect(routePattern("/[lang]/about").test("/nl/about")).toBe(true);
    expect(routePattern("/a.b/[x]").test("/aXb/1")).toBe(false);
  });

  it("reads same-site page links and sitemap paths", () => {
    const html = '<link href="/_next/static/a.css"><a href="/blog/one">1</a><a href="https://x.com/blog/two">x</a><a href="/logo.png">i</a><a href="/q?a=1&amp;b=2">q</a>';
    expect(pathsIn(html, "http://localhost:3000")).toEqual(["/blog/one", "/q"]);
    expect(pathsIn("<urlset><url><loc>https://example.com/blog/three</loc></url></urlset>", "http://localhost:3000")).toEqual(["/blog/three"]);
  });

  it("picks the first matching link from /, the parent and the sitemap", async () => {
    const site: Record<string, string> = {
      "http://localhost:3000/": '<a href="/about">a</a><a href="/blog">b</a>',
      "http://localhost:3000/blog": '<a href="/blog/first-post">p</a>',
      "http://localhost:3000/sitemap.xml": "<loc>https://example.com/products/shoe</loc>",
    };
    const asked: string[] = [];
    const get = async (url: string) => {
      asked.push(url);
      if (!(url in site)) throw new Error("404");
      return site[url];
    };
    expect(await pagePath("http://localhost:3000", "/about", get)).toBe("/about");
    expect(asked).toEqual([]); // a static route needs no request
    expect(await pagePath("http://localhost:3000", "/blog/[slug]", get)).toBe("/blog/first-post");
    expect(await pagePath("http://localhost:3000", "/products/[id]", get)).toBe("/products/shoe");
    expect(await pagePath("http://localhost:3000", "/shop/[[...rest]]", get)).toBe("/shop");
    expect(await pagePath("http://localhost:3000", "/team/[name]", get)).toBeUndefined();
  });
});

it("recognises the project by files only it serves, never by template files", async () => {
  const own = project({ "public/next.svg": "<svg/>", "public/.DS_Store": "x", "public/logo-acme.svg": "<svg>acme</svg>", "public/hero.jpg": "jpg", "public/og.png": "png", "public/z.txt": "z" });
  expect((await projectProbe(own)).map((p) => p.path)).toEqual(["/hero.jpg", "/logo-acme.svg", "/og.png"]);
  expect((await projectProbe(own))[0].body).toEqual(Buffer.from("jpg"));
  // create-next-app as generated: nothing unique, so a server on :3000 is never taken for this project.
  expect(await projectProbe(project({ "public/next.svg": "a", "public/vercel.svg": "b", "public/file.svg": "c", "public/globe.svg": "d", "public/window.svg": "e", "src/app/favicon.ico": "ico" }))).toEqual([]);
  expect(await projectProbe(project({ "package.json": "{}" }))).toEqual([]);
});

it("sees when a page forbids frames", () => {
  expect(frameBlocked(new Headers({ "x-frame-options": "DENY" }))).toBe(true);
  expect(frameBlocked(new Headers({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }))).toBe(true);
  expect(frameBlocked(new Headers({ "content-type": "text/html" }))).toBe(false);
});
