// Plan 0018: stand-ins for modules that only work inside Next.js or on a server, bundled into a component preview.
// They are source text, not files, because the sidecar ships as one executable (decision 0004).

const link = `import * as React from "react";
const Link = React.forwardRef(function Link({ href, as, replace, scroll, shallow, passHref, prefetch, locale, legacyBehavior, onClick, ...rest }, ref) {
  const url = typeof href === "string" ? href : (href && href.pathname) || "#";
  return React.createElement("a", { ...rest, href: url, ref, onClick: (e) => { onClick && onClick(e); e.preventDefault(); } });
});
export default Link;`;

const image = `import * as React from "react";
const srcOf = (src) => (src && typeof src === "object" ? src.src : src);
const Image = React.forwardRef(function Image({ src, fill, priority, quality, placeholder, blurDataURL, loader, unoptimized, overrideSrc, onLoadingComplete, style, ...rest }, ref) {
  return React.createElement("img", { ...rest, ref, src: srcOf(src), style: fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style } : style });
});
export default Image;
export const getImageProps = (props) => ({ props: { ...props, src: srcOf(props.src) } });`;

const navigation = `const router = { push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} };
export const useRouter = () => router;
export const usePathname = () => "/";
export const useSearchParams = () => new URLSearchParams();
export const useParams = () => ({});
export const useSelectedLayoutSegment = () => null;
export const useSelectedLayoutSegments = () => [];
export const redirect = (url) => { throw new Error("redirect(" + url + ")"); };
export const permanentRedirect = redirect;
export const notFound = () => { throw new Error("notFound()"); };
export const RedirectType = { push: "push", replace: "replace" };`;

const router = `const router = { push() {}, replace() {}, back() {}, reload() {}, prefetch: async () => {}, pathname: "/", route: "/", asPath: "/", query: {}, isReady: true, events: { on() {}, off() {}, emit() {} } };
export const useRouter = () => router;
export const withRouter = (C) => C;
export default router;`;

const dynamic = `import * as React from "react";
export default function dynamic(load, options) {
  const Lazy = React.lazy(() => load().then((m) => ({ default: m && m.default ? m.default : m })));
  return (props) => React.createElement(React.Suspense, { fallback: null }, React.createElement(Lazy, props));
}`;

const nothing = `export default function Nothing() { return null; }`;

const files: Record<string, string> = {
  "next/link": link,
  "next/image": image,
  "next/legacy/image": image,
  "next/navigation": navigation,
  "next/router": router,
  "next/dynamic": dynamic,
  "next/head": nothing,
  "next/script": nothing,
  "client-only": "",
};

// Server code: importing works, using it throws, so the preview fails only when the component really needs it.
const server = /^(server-only|payload|@payload-config|@payloadcms\/(db-[\w-]+|next|email-[\w-]+|storage-[\w-]+|payload-cloud|plugin-[\w-]+)|sharp|pg|mysql2|sqlite3|better-sqlite3|@libsql\/client|mongodb|mongoose|nodemailer|@prisma\/client|drizzle-orm|next\/(headers|cache|server|og))(\/|$)/;

// The names a file imports from a module, so a stand-in can export exactly those.
export function namedImports(source: string, id: string): string[] {
  const spec = id.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const lists = [...source.matchAll(new RegExp(`(?:import|export)\\s*(?:type\\s+)?(?:[\\w$]+\\s*,\\s*)?\\{([^}]*)\\}\\s*from\\s*["']${spec}["']`, "g"))];
  const names = lists.flatMap((m) => m[1].split(",").map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim()));
  return [...new Set(names.filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && n !== "default"))];
}

// The source for a module id, or undefined when the module is bundled as usual.
// `importer` is the importing file's text, for stand-ins that export whatever is asked of them.
export function shimFor(id: string, importer: string, builtins: readonly string[]): string | undefined {
  id = id.replace(/^(next\/.+)\.js$/, "$1"); // packages import "next/navigation.js"
  if (id in files) return files[id];
  if (id.startsWith("next/font/")) {
    const font = `(() => ({ className: "", variable: "", style: { fontFamily: "system-ui, sans-serif" } }))`;
    return [`const font = ${font};`, "export default font;", ...namedImports(importer, id).map((n) => `export const ${n} = font;`)].join("\n");
  }
  if (server.test(id) || builtins.includes(id) || id.startsWith("node:") || id.startsWith("next/")) {
    const fail = `(() => { throw new Error(${JSON.stringify(`${id} only runs on the server`)}); })`;
    // `fs.readFileSync(...)` on the default import throws the same message.
    const stub = "new Proxy(fail, { get: (_, key) => (key === \"then\" ? undefined : fail) })";
    return [`const fail = ${fail};`, `export default ${stub};`, ...namedImports(importer, id).map((n) => `export const ${n} = fail;`)].join("\n");
  }
  return undefined;
}
