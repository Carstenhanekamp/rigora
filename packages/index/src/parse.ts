import type { Collection, Component, IndexedFile, Route } from "@rigora/protocol";
import { Node, Project, SyntaxKind, type ObjectLiteralExpression, type ParameterDeclaration, type SourceFile } from "ts-morph";

// Syntax only: no type checker, no other files. One in-memory project is reused per process.
const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { allowJs: true, jsx: 4 /* preserve */ } });

export function parseFile(path: string, text: string): IndexedFile {
  const sf = project.createSourceFile(path, text, { overwrite: true });
  try {
    const exports = exportsOf(sf);
    return {
      path,
      imports: sf.getImportDeclarations().map((d) => d.getModuleSpecifierValue()),
      exports,
      components: componentsOf(sf, path, exports),
      collections: collectionsOf(sf, path),
      fetches: fetchesOf(sf),
      collectionRefs: collectionRefsOf(sf),
      client: /^["']use client["']/.test(sf.getStatements()[0]?.getText() ?? ""),
    };
  } finally {
    project.removeSourceFile(sf);
  }
}

function exportsOf(sf: SourceFile): string[] {
  const out: string[] = [];
  for (const s of sf.getStatements()) {
    if (Node.isExportAssignment(s)) out.push("default");
    else if (Node.isExportDeclaration(s)) for (const e of s.getNamedExports()) out.push((e.getAliasNode() ?? e.getNameNode()).getText());
    else if (Node.isExportable(s) && s.hasExportKeyword()) {
      if (s.hasDefaultKeyword()) out.push("default");
      else if (Node.isVariableStatement(s)) out.push(...s.getDeclarations().map((d) => d.getName()));
      else if (Node.hasName(s)) out.push(s.getName());
    }
  }
  return out;
}

const pascal = /^[A-Z][A-Za-z0-9]*$/;
const hasJsx = (node: Node) =>
  node.getFirstDescendant((d) => d.isKind(SyntaxKind.JsxElement) || d.isKind(SyntaxKind.JsxSelfClosingElement) || d.isKind(SyntaxKind.JsxFragment)) !== undefined;

// PascalCase functions and arrow functions that contain JSX.
function componentsOf(sf: SourceFile, file: string, exports: string[]): Component[] {
  const found: { name: string; fn: Node; isDefault: boolean; param?: ParameterDeclaration }[] = [];
  for (const fn of sf.getFunctions()) {
    const name = fn.getName();
    if (name && pascal.test(name) && hasJsx(fn)) found.push({ name, fn, isDefault: fn.hasDefaultKeyword(), param: fn.getParameters()[0] });
  }
  for (const d of sf.getVariableDeclarations()) {
    const init = d.getInitializer();
    if (pascal.test(d.getName()) && (Node.isArrowFunction(init) || Node.isFunctionExpression(init)) && hasJsx(init))
      found.push({ name: d.getName(), fn: init, isDefault: false, param: init.getParameters()[0] });
  }
  return found.map(({ name, isDefault, param }) => ({
    name,
    file,
    exported: isDefault || exports.includes(name),
    props: param ? propsOf(sf, param) : [],
  }));
}

// Prop names from an inline type, an interface or type alias in the same file, or the destructuring.
function propsOf(sf: SourceFile, param: ParameterDeclaration): string[] {
  let type = param.getTypeNode();
  if (Node.isTypeReference(type)) {
    const name = type.getTypeName().getText();
    const decl = sf.getInterface(name) ?? sf.getTypeAlias(name)?.getTypeNode();
    if (decl) type = decl as typeof type;
  }
  if (Node.isTypeLiteral(type) || Node.isInterfaceDeclaration(type)) return type.getProperties().map((p) => p.getName());
  const binding = param.getNameNode();
  if (Node.isObjectBindingPattern(binding)) return binding.getElements().map((e) => (e.getPropertyNameNode() ?? e.getNameNode()).getText());
  return [];
}

// Objects typed as, or checked with `satisfies`, Payload's CollectionConfig.
function collectionsOf(sf: SourceFile, file: string): Collection[] {
  const objects: ObjectLiteralExpression[] = [];
  for (const d of sf.getVariableDeclarations()) {
    const init = d.getInitializer();
    if (d.getTypeNode()?.getText() === "CollectionConfig" && Node.isObjectLiteralExpression(init)) objects.push(init);
  }
  for (const s of sf.getDescendantsOfKind(SyntaxKind.SatisfiesExpression)) {
    const expr = s.getExpression();
    if (s.getTypeNode()?.getText() === "CollectionConfig" && Node.isObjectLiteralExpression(expr)) objects.push(expr);
  }
  const out: Collection[] = [];
  for (const obj of objects) {
    const slug = stringProp(obj, "slug");
    if (!slug) continue;
    const fields = obj.getProperty("fields");
    const items = Node.isPropertyAssignment(fields) ? fields.getInitializerIfKind(SyntaxKind.ArrayLiteralExpression)?.getElements() ?? [] : [];
    out.push({
      slug,
      file,
      fields: items.filter(Node.isObjectLiteralExpression).flatMap((f) => {
        const name = stringProp(f, "name");
        return name ? [{ name, type: stringProp(f, "type") ?? "unknown" }] : [];
      }),
    });
  }
  return out;
}

const literal = (node: Node | undefined) =>
  Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node) ? node.getLiteralValue() : undefined;

// shortcut: literal URLs only; fetch(`/api/x/${id}`) and URLs in variables are not followed yet.
function fetchesOf(sf: SourceFile): string[] {
  const urls = sf
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((c) => c.getExpression().getText() === "fetch")
    .map((c) => literal(c.getArguments()[0]))
    .filter((url): url is string => url?.startsWith("/api/") ?? false);
  return [...new Set(urls)];
}

function collectionRefsOf(sf: SourceFile): string[] {
  const slugs = sf
    .getDescendantsOfKind(SyntaxKind.PropertyAssignment)
    .filter((p) => p.getName() === "collection")
    .map((p) => literal(p.getInitializer()))
    .filter((slug): slug is string => slug !== undefined);
  return [...new Set(slugs)];
}

function stringProp(obj: ObjectLiteralExpression, key: string): string | undefined {
  const p = obj.getProperty(key);
  return literal(Node.isPropertyAssignment(p) ? p.getInitializer() : undefined);
}

const httpMethods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const routeFile = /^(page|layout|route)\.(tsx|ts|jsx|js)$/;

// Next.js app router: app/ or src/app/. Route groups `(x)` leave the URL; private folders `_x` are not routes.
export function routeOf(file: IndexedFile): Route | undefined {
  const parts = file.path.split("/");
  const start = parts[0] === "app" ? 1 : parts[0] === "src" && parts[1] === "app" ? 2 : -1;
  const match = routeFile.exec(parts.at(-1) ?? "");
  if (start < 0 || !match) return undefined;
  const segments = parts.slice(start, -1);
  if (segments.some((s) => s.startsWith("_"))) return undefined;
  const path = "/" + segments.filter((s) => !(s.startsWith("(") && s.endsWith(")"))).join("/");
  if (match[1] === "route") return { path, kind: "api", file: file.path, methods: file.exports.filter((e) => httpMethods.includes(e)) };
  return { path, kind: match[1] as "page" | "layout", file: file.path };
}
