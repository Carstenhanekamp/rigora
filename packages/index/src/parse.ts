import type { BlockType, Collection, Component, ExportData, Field, IndexedFile, PreviewProps, Route } from "@rigora/protocol";
import { Node, Project, SyntaxKind, type ExportDeclaration, type ImportDeclaration, type JsxOpeningElement, type ObjectLiteralExpression, type ParameterDeclaration, type SourceFile, type TypeNode } from "ts-morph";

// Syntax only: no type checker, no other files. One in-memory project is reused per process.
const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { allowJs: true, jsx: 4 /* preserve */ } });

export function parseFile(path: string, text: string): IndexedFile {
  const sf = project.createSourceFile(path, text, { overwrite: true });
  try {
    const exports = exportsOf(sf);
    const calls = fetchCallsOf(sf);
    const actions = actionsOf(sf, exports);
    const reexports = reexportsOf(sf);
    const where = whereOf(sf, calls);
    return {
      path,
      imports: modules(sf).map((d) => d.getModuleSpecifierValue()!),
      exports,
      components: componentsOf(sf, path, exports),
      collections: collectionsOf(sf, path),
      fetches: fetchesOf(calls),
      collectionRefs: collectionRefsOf(sf),
      client: directive(sf.getStatements()[0], "use client"),
      named: namedImportsOf(sf),
      byExport: byExportOf(sf, exports, where),
      uses: usesOf(sf),
      ...blockTypesOf(sf),
      where,
      requests: calls.flatMap(({ url, method, line }) => (url ? [{ url, method, line }] : [])),
      gaps: calls.flatMap(({ url, line, text }) => (url ? [] : [{ kind: "fetch-url" as const, line, detail: text }])),
      ...(directive(sf.getStatements()[0], "use server") ? { server: true } : {}),
      ...(actions.length ? { actions } : {}),
      ...(reexports.length ? { reexports } : {}),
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
  return found.map(({ name, fn, isDefault, param }) => {
    const props = param ? propsOf(sf, param) : [];
    const tags = fn
      .getDescendants()
      .filter((d) => Node.isJsxOpeningElement(d) || Node.isJsxSelfClosingElement(d))
      .map((d) => (d as JsxOpeningElement).getTagNameNode().getText())
      .filter((tag) => /^[a-z]/.test(tag));
    const text = fn
      .getDescendantsOfKind(SyntaxKind.JsxText)
      .map((t) => t.getText().replace(/\s+/g, " ").trim())
      .find(Boolean);
    return {
      name,
      file,
      exported: isDefault || exports.includes(name),
      props: props.map((p) => p.name),
      propTypes: props.map((p) => (p.type ? `${p.name}${p.optional ? "?" : ""}: ${p.type}` : p.name)),
      variants: variantsOf(props.find((p) => p.name === "variant")?.node),
      shape: tags.slice(0, 40).join(">"),
      ...(tags[0] ? { root: tags[0] } : {}),
      ...(text ? { text: text.slice(0, 40) } : {}),
      ...((fn as Node & { isAsync?: () => boolean }).isAsync?.() ? { async: true } : {}),
      ...rootClassOf(fn),
    };
  });
}

// The literal className of the first intrinsic element: a page's `<main className="pg-features">`.
function rootClassOf(fn: Node): { rootClass?: string } {
  const el = fn.getFirstDescendant((d) => (Node.isJsxOpeningElement(d) || Node.isJsxSelfClosingElement(d)) && /^[a-z]/.test(d.getTagNameNode().getText()));
  const attr = el && (Node.isJsxOpeningElement(el) || Node.isJsxSelfClosingElement(el)) ? el.getAttribute("className") : undefined;
  const value = Node.isJsxAttribute(attr) ? literalProp(attr.getInitializer()) : undefined;
  return typeof value === "string" && value.trim() ? { rootClass: value.trim() } : {};
}

// Per PascalCase tag, the first use whose props are all literals and whose children are only text.
function usesOf(sf: SourceFile): Record<string, PreviewProps> {
  const out: Record<string, PreviewProps> = {};
  for (const el of sf.getDescendants()) {
    if (!Node.isJsxOpeningElement(el) && !Node.isJsxSelfClosingElement(el)) continue;
    const tag = el.getTagNameNode().getText();
    if (!pascal.test(tag) || out[tag]) continue;
    const props: PreviewProps = {};
    let literalOnly = true;
    for (const attr of el.getAttributes()) {
      const value = Node.isJsxAttribute(attr) ? literalProp(attr.getInitializer()) : undefined;
      if (value === undefined || !Node.isJsxAttribute(attr)) literalOnly = false;
      else props[attr.getNameNode().getText()] = value;
    }
    const parent = el.getParent();
    if (Node.isJsxOpeningElement(el) && Node.isJsxElement(parent)) {
      const children = parent.getJsxChildren();
      if (!children.every((c) => Node.isJsxText(c))) literalOnly = false;
      const text = children.map((c) => c.getText()).join("").replace(/\s+/g, " ").trim();
      if (text) props.children = text;
    }
    if (literalOnly) out[tag] = props;
  }
  return out;
}

// `x`, `x="a"`, `x={"a"}`, `x={1}`, `x={false}`; anything else is not a literal.
function literalProp(init: Node | undefined): string | number | boolean | undefined {
  if (init === undefined) return true;
  if (Node.isStringLiteral(init)) return init.getLiteralValue();
  if (!Node.isJsxExpression(init)) return undefined;
  const e = init.getExpression();
  if (Node.isNumericLiteral(e)) return e.getLiteralValue();
  if (Node.isTrueLiteral(e) || Node.isFalseLiteral(e)) return e.getLiteralValue();
  return literal(e);
}

type Prop = { name: string; optional: boolean; type?: string; node?: TypeNode };

// Props from an inline type, an interface or type alias in the same file, or the destructuring.
function propsOf(sf: SourceFile, param: ParameterDeclaration): Prop[] {
  let type = param.getTypeNode();
  if (Node.isTypeReference(type)) {
    const name = type.getTypeName().getText();
    const decl = sf.getInterface(name) ?? sf.getTypeAlias(name)?.getTypeNode();
    if (decl) type = decl as typeof type;
  }
  if (Node.isTypeLiteral(type) || Node.isInterfaceDeclaration(type))
    return type.getProperties().map((p) => {
      const node = p.getTypeNode();
      return { name: p.getName(), optional: p.hasQuestionToken(), type: node?.getText().replace(/\s+/g, " "), node };
    });
  const binding = param.getNameNode();
  if (Node.isObjectBindingPattern(binding))
    return binding
      .getElements()
      .filter((e) => !e.getDotDotDotToken())
      .map((e) => ({ name: (e.getPropertyNameNode() ?? e.getNameNode()).getText(), optional: false }));
  return [];
}

// 'primary' | 'secondary' → ["primary", "secondary"]
function variantsOf(type?: TypeNode): string[] {
  const parts = Node.isUnionTypeNode(type) ? type.getTypeNodes() : type ? [type] : [];
  return parts.flatMap((t) => {
    const lit = Node.isLiteralTypeNode(t) ? t.getLiteral() : undefined;
    return Node.isStringLiteral(lit) ? [lit.getLiteralValue()] : [];
  });
}

// Objects typed as, or checked with `satisfies`, Payload's CollectionConfig or GlobalConfig, also with a generic
// (`CollectionConfig<'pages'>`, as Payload's website template writes it); true for a global.
const kindOf = (type: string) => /^(CollectionConfig|GlobalConfig)\s*(<[\s\S]*>)?$/.exec(type.trim())?.[1];
export function configObjects(sf: SourceFile): [ObjectLiteralExpression, boolean][] {
  const objects: [ObjectLiteralExpression, boolean][] = [];
  for (const d of sf.getVariableDeclarations()) {
    const init = d.getInitializer();
    const kind = kindOf(d.getTypeNode()?.getText() ?? "");
    if (kind && Node.isObjectLiteralExpression(init)) objects.push([init, kind === "GlobalConfig"]);
  }
  for (const s of sf.getDescendantsOfKind(SyntaxKind.SatisfiesExpression)) {
    const expr = s.getExpression();
    const kind = kindOf(s.getTypeNode()?.getText() ?? "");
    if (kind && Node.isObjectLiteralExpression(expr)) objects.push([expr, kind === "GlobalConfig"]);
  }
  return objects;
}

function collectionsOf(sf: SourceFile, file: string): Collection[] {
  const out: Collection[] = [];
  for (const [obj, global] of configObjects(sf)) {
    const slug = stringProp(obj, "slug");
    if (!slug) continue;
    const fields = obj.getProperty("fields");
    const items = Node.isPropertyAssignment(fields) ? fields.getInitializerIfKind(SyntaxKind.ArrayLiteralExpression)?.getElements() ?? [] : [];
    const auth = obj.getProperty("auth");
    out.push({
      slug,
      file,
      fields: fieldsOf(items),
      ...(global ? { global } : {}),
      ...(Node.isPropertyAssignment(auth) && auth.getInitializer()?.getText() !== "false" ? { auth: true } : {}),
      ...(draftsOn(obj) ? { drafts: true } : {}),
    });
  }
  return out;
}

// Payload fields. Fields in a row, collapsible or unnamed tab belong to the level around them; a group, array or
// named tab is one field with its own fields.
export function fieldsOf(items: Node[]): Field[] {
  return items.filter(Node.isObjectLiteralExpression).flatMap((f): Field[] => {
    const type = stringProp(f, "type") ?? "unknown";
    const inner = (obj: ObjectLiteralExpression) => arrayProp(obj, "fields");
    if (type === "row" || type === "collapsible") return fieldsOf(inner(f));
    if (type === "tabs") return arrayProp(f, "tabs").filter(Node.isObjectLiteralExpression).flatMap((t): Field[] => {
        const name = stringProp(t, "name");
        const fields = fieldsOf(inner(t));
        const label = labelOf(t);
        return name ? [{ name, type: "group", ...(label ? { label } : {}), ...(fields.length ? { fields } : {}) }] : fields;
      });
    const name = stringProp(f, "name");
    if (!name) return [];
    const strings = (key: string) => {
      const p = f.getProperty(key);
      const init = Node.isPropertyAssignment(p) ? p.getInitializer() : undefined;
      if (literal(init)) return [literal(init)!];
      if (!Node.isArrayLiteralExpression(init)) return undefined;
      return init.getElements().flatMap((e) => (literal(e) ? [literal(e)!] : Node.isObjectLiteralExpression(e) && stringProp(e, "value") ? [stringProp(e, "value")!] : []));
    };
    const flag = (key: string, obj = f) => obj.getProperty(key)?.getLastChild()?.getText() === "true" || undefined;
    const admin = f.getProperty("admin");
    const adminObj = Node.isPropertyAssignment(admin) ? admin.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression) : undefined;
    const field: Field = {
      name,
      type,
      label: labelOf(f),
      relationTo: strings("relationTo"),
      options: optionsOf(f.getProperty("options")),
      required: flag("required"),
      unique: flag("unique"),
      list: flag("hasMany"),
      readOnly: (adminObj && flag("readOnly", adminObj)) || undefined,
      hidden: (flag("hidden") ?? (adminObj && flag("hidden", adminObj))) || undefined,
      // A value Payload fills itself (a default or a hook): the form does not ask for it.
      filled: (!!f.getProperty("defaultValue") || !!f.getProperty("hooks") || !!adminObj?.getProperty("condition")) || undefined,
      ...numbers(f),
    };
    const own = type === "group" || type === "array" ? fieldsOf(inner(f)) : [];
    if (own.length) field.fields = own;
    if (type === "blocks") {
      const blocks: BlockType[] = [];
      const refs: string[] = [];
      for (const b of arrayProp(f, "blocks")) {
        const obj = Node.isObjectLiteralExpression(b) ? b : Node.isIdentifier(b) ? objectOf(b.getSourceFile().getVariableDeclaration(b.getText())?.getInitializer()) : undefined;
        const one = obj && blockOf(obj);
        if (one) blocks.push(one);
        else if (Node.isIdentifier(b)) refs.push(b.getText());
      }
      if (blocks.length) field.blocks = blocks;
      if (refs.length) field.blockRefs = refs;
    }
    return [Object.fromEntries(Object.entries(field).filter(([, v]) => v !== undefined)) as Field];
  });
}

// A select's values: strings or { value }, also from a constant in the same file (`[...CATEGORIES]`, `as const`).
// All or nothing: a value that cannot be read makes the list unknown, so a valid choice is never refused.
// shortcut: a constant imported from another file is not followed; the select then knows only the record's own value.
function optionsOf(prop: Node | undefined): string[] | undefined {
  const read = (node: Node | undefined, depth: number): string[] | undefined => {
    if (depth > 5) return undefined;
    if (Node.isAsExpression(node) || Node.isSatisfiesExpression(node) || Node.isParenthesizedExpression(node)) return read(node.getExpression(), depth + 1);
    if (Node.isIdentifier(node)) return read(node.getSourceFile().getVariableDeclaration(node.getText())?.getInitializer(), depth + 1);
    if (!Node.isArrayLiteralExpression(node)) return undefined;
    const out: string[] = [];
    for (const e of node.getElements()) {
      const one = literal(e) ?? (Node.isObjectLiteralExpression(e) ? stringProp(e, "value") : undefined);
      const more = one !== undefined ? [one] : Node.isSpreadElement(e) ? read(e.getExpression(), depth + 1) : undefined;
      if (!more) return undefined;
      out.push(...more);
    }
    return out;
  };
  const list = read(Node.isPropertyAssignment(prop) ? prop.getInitializer() : undefined, 0);
  return list?.length ? list : undefined;
}

// versions: { drafts: true } or { drafts: { … } }; drafts: false or no versions is none.
function draftsOn(obj: ObjectLiteralExpression): boolean {
  const v = obj.getProperty("versions");
  const versions = Node.isPropertyAssignment(v) ? v.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression) : undefined;
  const d = versions?.getProperty("drafts");
  const init = Node.isPropertyAssignment(d) ? d.getInitializer() : undefined;
  return !!init && init.getText() !== "false";
}

// Limits Payload checks on a save (plan 0059), as number literals only.
function numbers(obj: ObjectLiteralExpression): Pick<Field, "min" | "max" | "minLength" | "maxLength" | "minRows" | "maxRows"> {
  const out: Record<string, number> = {};
  for (const key of ["min", "max", "minLength", "maxLength", "minRows", "maxRows"]) {
    const p = obj.getProperty(key);
    const init = Node.isPropertyAssignment(p) ? p.getInitializer() : undefined;
    if (Node.isNumericLiteral(init)) out[key] = init.getLiteralValue();
  }
  return out;
}

// A field's label as the admin shows it: a string, or of a translated label the English one, else Dutch, else the first.
// shortcut: a label from a function or a constant is not read; the field's name shows then.
function labelOf(obj: ObjectLiteralExpression): string | undefined {
  const p = obj.getProperty("label");
  const init = Node.isPropertyAssignment(p) ? p.getInitializer() : undefined;
  if (literal(init)) return literal(init)!.trim() || undefined;
  if (!Node.isObjectLiteralExpression(init)) return undefined;
  return (stringProp(init, "en") ?? stringProp(init, "nl") ?? init.getProperties().map((x) => (Node.isPropertyAssignment(x) ? literal(x.getInitializer()) : undefined)).find(Boolean))?.trim() || undefined;
}

// A block type: slug, labels.singular (else label) and its fields.
function blockOf(obj: ObjectLiteralExpression): BlockType | undefined {
  const slug = stringProp(obj, "slug");
  if (!slug) return undefined;
  const labels = obj.getProperty("labels");
  const labelsObj = Node.isPropertyAssignment(labels) ? labels.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression) : undefined;
  const singular = labelsObj?.getProperty("singular");
  const label = (Node.isPropertyAssignment(singular) ? literal(singular.getInitializer())?.trim() : undefined) || labelOf(obj);
  const fields = fieldsOf(arrayProp(obj, "fields"));
  return { slug, ...(label ? { label } : {}), ...(fields.length ? { fields } : {}) };
}

const objectOf = (n: Node | undefined): ObjectLiteralExpression | undefined =>
  Node.isObjectLiteralExpression(n) ? n : Node.isSatisfiesExpression(n) || Node.isAsExpression(n) ? objectOf(n.getExpression()) : undefined;

// `export const Hero: Block = { … }` (or `satisfies Block`), for blocks fields in other files.
function blockTypesOf(sf: SourceFile): { blockTypes?: Record<string, BlockType> } {
  const out: Record<string, BlockType> = {};
  for (const d of sf.getVariableDeclarations()) {
    const init = d.getInitializer();
    const typed = d.getTypeNode()?.getText() === "Block" || (Node.isSatisfiesExpression(init) && init.getTypeNode()?.getText() === "Block");
    const obj = typed ? objectOf(init) : undefined;
    const one = obj && blockOf(obj);
    if (one) out[d.getName()] = one;
  }
  return Object.keys(out).length ? { blockTypes: out } : {};
}

export function arrayProp(obj: ObjectLiteralExpression, key: string): Node[] {
  const p = obj.getProperty(key);
  return Node.isPropertyAssignment(p) ? (p.getInitializerIfKind(SyntaxKind.ArrayLiteralExpression)?.getElements() ?? []) : [];
}

const literal = (node: Node | undefined) =>
  Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node) ? node.getLiteralValue() : undefined;

const directive = (s: Node | undefined, text: string) => Node.isExpressionStatement(s) && literal(s.getExpression()) === text;

// Imports and re-exports with a module specifier, in source order: a barrel's `export * from` is an import too.
const modules = (sf: SourceFile) => sf.getStatements().filter((s) => Node.isImportDeclaration(s) || (Node.isExportDeclaration(s) && s.getModuleSpecifier())) as (ImportDeclaration | ExportDeclaration)[];

type Call = { url?: string; method: string; line: number; text: string };

// fetch calls with their method (default GET). A template keeps its static parts and turns each `${…}` into the
// segment `*`; a URL with no static part, or not a string at all, has no url.
function fetchCallsOf(node: Node): Call[] {
  return node
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((c) => c.getExpression().getText() === "fetch")
    .map((c) => {
      const [arg, init] = c.getArguments();
      const m = Node.isObjectLiteralExpression(init) ? init.getProperty("method") : undefined;
      const method = Node.isPropertyAssignment(m) ? literal(m.getInitializer())?.toUpperCase() : undefined;
      return { url: urlOf(arg), method: method ?? "GET", line: c.getStartLineNumber(), text: (arg?.getText() ?? "").replace(/\s+/g, " ").slice(0, 60) };
    });
}

function urlOf(node: Node | undefined): string | undefined {
  const raw = urlText(node, 0);
  if (raw === undefined) return undefined;
  const cut = raw.search(/[?#]/);
  const [path, rest] = cut < 0 ? [raw, ""] : [raw.slice(0, cut), raw.slice(cut)];
  if (!/[^*/]/.test(path)) return undefined; // fully variable
  // `${origin}/api/x`: the origin is this app's own.
  return path.split("/").map((s) => (s.includes("*") ? "*" : s)).join("/").replace(/^\*(?=\/api(\/|$))/, "") + rest;
}

// "a", `a${b}c`, "a" + b; an unreadable part is `*`, all unreadable is undefined.
function urlText(node: Node | undefined, depth: number): string | undefined {
  if (!node || depth > 5) return undefined;
  if (literal(node) !== undefined) return literal(node);
  if (Node.isParenthesizedExpression(node)) return urlText(node.getExpression(), depth + 1);
  if (Node.isTemplateExpression(node)) return node.getHead().getLiteralText() + node.getTemplateSpans().map((s) => "*" + s.getLiteral().getLiteralText()).join("");
  if (Node.isBinaryExpression(node) && node.getOperatorToken().getKind() === SyntaxKind.PlusToken) {
    const [a, b] = [urlText(node.getLeft(), depth + 1), urlText(node.getRight(), depth + 1)];
    return a === undefined && b === undefined ? undefined : (a ?? "*") + (b ?? "*");
  }
  return undefined;
}

// The URLs under /api, for readers from before plan 0067.
const fetchesOf = (calls: Call[]) => [...new Set(calls.flatMap((c) => (c.url?.startsWith("/api/") ? [c.url] : [])))];

// The first line of each import, fetch and collection reference, so a hop can open its file at the right line.
function whereOf(sf: SourceFile, calls: Call[]): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (key: string, line: number) => (out[key] ??= line);
  for (const d of modules(sf)) add(`import:${d.getModuleSpecifierValue()}`, d.getStartLineNumber());
  for (const c of calls) if (c.url) add(`fetch:${c.method} ${c.url}`, c.line);
  for (const [slug, line] of collectionRefLines(sf)) add(`collection:${slug}`, line);
  return out;
}

// `export { X as Y } from "./X"`, `export * from "./X"` and `export * as ns from "./X"`.
function reexportsOf(sf: SourceFile): NonNullable<IndexedFile["reexports"]> {
  return sf.getExportDeclarations().flatMap((d) => {
    const from = d.getModuleSpecifierValue();
    if (!from) return [];
    const named = d.getNamedExports();
    if (!named.length) return [{ from, name: "*", as: d.getNamespaceExport()?.getName() ?? "*" }];
    return named.map((e) => ({ from, name: e.getNameNode().getText(), as: (e.getAliasNode() ?? e.getNameNode()).getText() }));
  });
}

// Exported functions whose body starts with "use server" (server actions inside a file that is not one as a whole).
function actionsOf(sf: SourceFile, exports: string[]): string[] {
  const body = (n: Node | undefined): Node | undefined =>
    Node.isFunctionDeclaration(n) || Node.isArrowFunction(n) || Node.isFunctionExpression(n) ? n.getBody() : Node.isVariableDeclaration(n) ? body(n.getInitializer()) : undefined;
  return exports.filter((name) => {
    const decl = name === "default" ? sf.getFunctions().find((f) => f.hasDefaultKeyword()) : (sf.getFunction(name) ?? sf.getVariableDeclaration(name));
    const b = body(decl);
    return Node.isBlock(b) && directive(b.getStatements()[0], "use server");
  });
}

// `collection: "posts"` anywhere, and `slug: "pricing"` in the options of findGlobal / updateGlobal.
const collectionRefsOf = (node: Node): string[] => [...new Set(collectionRefLines(node).map(([slug]) => slug))];

function collectionRefLines(node: Node): [string, number][] {
  const globalCall = (p: Node) => {
    const call = p.getParent()?.getParent();
    return Node.isCallExpression(call) && /(^|\.)(findGlobal|updateGlobal)$/.test(call.getExpression().getText());
  };
  return node
    .getDescendantsOfKind(SyntaxKind.PropertyAssignment)
    .filter((p) => p.getName() === "collection" || (p.getName() === "slug" && globalCall(p)))
    .flatMap((p): [string, number][] => {
      const slug = literal(p.getInitializer());
      return slug === undefined ? [] : [[slug, p.getStartLineNumber()]];
    });
}

// Per specifier the names taken; a re-export takes the names it passes on (`*` for `export *`).
function namedImportsOf(sf: SourceFile): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const d of modules(sf)) {
    const names = Node.isImportDeclaration(d)
      ? [...(d.getDefaultImport() ? ["default"] : []), ...(d.getNamespaceImport() ? ["*"] : []), ...d.getNamedImports().map((n) => n.getName())]
      : d.getNamedExports().length
        ? d.getNamedExports().map((e) => e.getNameNode().getText())
        : ["*"];
    out[d.getModuleSpecifierValue()!] = [...(out[d.getModuleSpecifierValue()!] ?? []), ...names];
  }
  return out;
}

// Which data each export reaches, so a page that imports getFaq from a shared content file gets faq only.
function byExportOf(sf: SourceFile, exports: string[], where: Record<string, number>): IndexedFile["byExport"] {
  const local = new Map<string, Node>();
  for (const f of sf.getFunctions()) {
    const name = f.getName();
    if (name) local.set(name, f);
    if (f.hasDefaultKeyword()) local.set("default", f);
  }
  for (const d of sf.getVariableDeclarations()) local.set(d.getName(), d);
  const alias = new Map<string, string>();
  for (const s of sf.getStatements()) {
    if (Node.isExportAssignment(s)) local.set("default", s);
    else if (Node.isExportDeclaration(s) && !s.getModuleSpecifier())
      for (const e of s.getNamedExports()) alias.set((e.getAliasNode() ?? e.getNameNode()).getText(), e.getNameNode().getText());
  }
  // A declaration plus the top-level declarations of this file it uses, followed through.
  const reach = (start: Node) => {
    const seen = new Set<Node>([start]);
    const queue = [start];
    for (const node of queue)
      for (const id of node.getDescendantsOfKind(SyntaxKind.Identifier)) {
        const target = local.get(id.getText());
        if (target && !seen.has(target)) seen.add(target), queue.push(target);
      }
    return queue;
  };
  // Imported names by their local name, so a route handler that calls an imported getProduct can be followed.
  const imported = new Map<string, [string, string]>();
  for (const d of sf.getImportDeclarations()) {
    const spec = d.getModuleSpecifierValue();
    const def = d.getDefaultImport();
    if (def) imported.set(def.getText(), [spec, "default"]);
    const ns = d.getNamespaceImport();
    if (ns) imported.set(ns.getText(), [spec, "*"]);
    for (const n of d.getNamedImports()) imported.set((n.getAliasNode() ?? n.getNameNode()).getText(), [spec, n.getName()]);
  }
  const out: IndexedFile["byExport"] = {};
  for (const name of exports) {
    const node = local.get(alias.get(name) ?? name);
    if (!node) continue;
    const nodes = reach(node);
    const calls = nodes.flatMap(fetchCallsOf);
    const imports: Record<string, string[]> = {};
    for (const id of nodes.flatMap((n) => n.getDescendantsOfKind(SyntaxKind.Identifier))) {
      const hit = imported.get(id.getText());
      if (hit && !imports[hit[0]]?.includes(hit[1])) imports[hit[0]] = [...(imports[hit[0]] ?? []), hit[1]];
    }
    const requests = [...new Set(calls.flatMap((c) => (c.url ? [`${c.method} ${c.url}`] : [])))];
    const gaps = calls.flatMap((c) => (c.url ? [] : [c.line]));
    const data: ExportData = { fetches: fetchesOf(calls), collectionRefs: [...new Set(nodes.flatMap(collectionRefsOf))] };
    if (requests.length) data.requests = requests;
    if (gaps.length) data.gaps = gaps;

    if (Object.keys(imports).length) data.imports = imports;
    if (data.collectionRefs.length || requests.length || gaps.length || data.imports) out[name] = data;
    // Lines inside this export (`<name> fetch:…`, `<name> collection:…`), so a hop through getPost opens getPost.
    for (const c of calls) if (c.url) where[`${name} fetch:${c.method} ${c.url}`] ??= c.line;
    for (const [slug, line] of nodes.flatMap(collectionRefLines)) where[`${name} collection:${slug}`] = Math.min(where[`${name} collection:${slug}`] ?? line, line);
  }
  return out;
}

export function stringProp(obj: ObjectLiteralExpression, key: string): string | undefined {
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
