import type { Field, Issue } from "@rigora/protocol";
import { Node, Project, SyntaxKind, type ObjectLiteralExpression, type SourceFile } from "ts-morph";
import { arrayProp, configObjects, fieldsOf, stringProp } from "./parse.ts";

// Payload's own rules (plan 0063): read from the code, no network, no login. Syntax only, like parse.ts.
const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { allowJs: true, jsx: 4 /* preserve */ } });

const WRITE = { create: "create", update: "update", delete: "delete" } as const;
type Op = keyof typeof WRITE;
// A schema change on a table with rows: Payload's dev push may offer to empty it (decision 0095).
const DATA = "Try it on a local database with data first, and never accept a push or migration prompt that empties a table or throws data away.";
const andList = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);

export function payloadIssues(path: string, text: string): Issue[] {
  if (!/CollectionConfig|GlobalConfig|buildConfig/.test(text)) return [];
  const sf = project.createSourceFile(path, text, { overwrite: true });
  try {
    const out: Issue[] = [];
    const add = (rule: string, slug: string | undefined, severity: Issue["severity"], title: string, fix: string, at: Node) =>
      out.push({ key: `payload:${rule}:${path}${slug ? `#${slug}` : ""}`, source: "payload", severity, title, place: { file: path, line: at.getStartLineNumber() }, area: "database", fix });
    for (const [obj, global] of configObjects(sf)) {
      const slug = stringProp(obj, "slug");
      if (!slug) continue;
      const access = objectProp(obj, "access");
      const read = access && alwaysTrue(valueOf(access, "read"));
      const items = arrayProp(obj, "fields");
      const fields = fieldsOf(items);

      // 1. Write access for everyone. A global has only read and update.
      const ops = (global ? (["update"] as Op[]) : (["create", "update", "delete"] as Op[])).filter((op) => access && alwaysTrue(valueOf(access, op)));
      // The key says which kind: an ignored "create is open" (a form) never hides a later open update or delete.
      const write = ops.some((op) => op !== "create");
      if (ops.length)
        add(
          write ? "open-write" : "open-create",
          slug,
          write ? "error" : "warning",
          `Anyone can ${andList(ops.map((op) => WRITE[op]))} ${slug}`,
          `Anyone on the internet can do this through the API without signing in. Give ${ops.join(", ")} in access a function that requires a signed-in user, such as ({ req }) => Boolean(req.user); read may stay open for public content.${ops.includes("create") ? " If visitors must send something here (a form), leave create open." : ""}`,
          obj.getProperty("access")!,
        );

      // 3. An image upload without a required alt text. Only when every field can be read: a spread may hold one.
      const upload = obj.getProperty("upload");
      if (!global && Node.isPropertyAssignment(upload) && upload.getInitializer()?.getText() !== "false" && images(upload.getInitializer())) {
        const alt = fields.find((f) => f.name === "alt");
        const list = obj.getProperty("fields");
        const readable = !list || (Node.isPropertyAssignment(list) && Node.isArrayLiteralExpression(unwrap(list.getInitializer())) && items.every(Node.isObjectLiteralExpression));
        if (alt ? !alt.required : readable)
          add(
            "upload-alt",
            slug,
            "warning",
            alt ? `${slug}: alt text is not required` : `${slug}: uploads without alt text`,
            `Without alt text, search engines and screen readers do not know what an image shows. ${alt ? "Make the alt field required" : "Add the field { name: 'alt', type: 'text', required: true }"} and use it as the alt of every image on the site. ${DATA} First write a migration that gives existing uploads an alt text (the file name, for example), because required becomes NOT NULL in a SQL database.`,
            upload,
          );
      }

      // 4. Public content that goes live on every save. Default read is logged in only, so only an open read counts.
      const versions = objectProp(obj, "versions");
      const drafts = versions?.getProperty("drafts");
      const slugField = fields.some((f) => f.name === "slug") || items.some((i) => /\bslugField\(/.test(i.getText()));
      if (!global && read && slugField && hasRichText(fields) && (!drafts || drafts.getLastChild()?.getText() === "false"))
        add(
          "no-drafts",
          slug,
          "warning",
          `${slug}: changes go live at once`,
          `Every save in Payload is on the site at once; there is no draft. Set versions: { drafts: true } in this collection. Then make read ({ req }) => (req.user ? true : { _status: { equals: 'published' } }), or drafts can be read through the API, and let the site fetch published versions only. ${DATA} First write a migration that sets every existing document to _status 'published', or they disappear from the site: _status starts as 'draft'.`,
          obj.getProperty("slug")!,
        );
    }

    // 2. A secret in the code, or a fixed fallback: whoever reads the repo can sign login tokens.
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const config = call.getExpression().getText() === "buildConfig" ? call.getArguments()[0] : undefined;
      const secret = Node.isObjectLiteralExpression(config) ? config.getProperty("secret") : undefined;
      const value = Node.isPropertyAssignment(secret) ? unwrap(secret.getInitializer()) : undefined;
      const fallback = Node.isBinaryExpression(value) && ["||", "??"].includes(value.getOperatorToken().getText()) ? unwrap(value.getRight()) : undefined;
      const fixed = (node: Node | undefined) => (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) && node.getLiteralValue() !== "";
      if (fixed(value) || fixed(fallback))
        add(
          "secret",
          undefined,
          "error",
          fixed(value) ? "Payload secret is in the code" : "Payload secret falls back to a fixed text",
          "With the secret, anyone who reads the code can make sign-in tokens. Read secret only from process.env.PAYLOAD_SECRET, with no fixed text as fallback, and put a new long random value in .env and at the host: the old one is in Git. Check that .env is in .gitignore. Say in deploy that a new secret signs everyone out and makes users' saved API keys invalid.",
          secret!,
        );
    }
    return out;
  } finally {
    project.removeSourceFile(sf);
  }
}

const unwrap = (node: Node | undefined): Node | undefined =>
  Node.isParenthesizedExpression(node) || Node.isAsExpression(node) || Node.isSatisfiesExpression(node) ? unwrap(node.getExpression()) : node;

function objectProp(obj: ObjectLiteralExpression, key: string): ObjectLiteralExpression | undefined {
  const p = obj.getProperty(key);
  const init = Node.isPropertyAssignment(p) ? unwrap(p.getInitializer()) : undefined;
  return Node.isObjectLiteralExpression(init) ? init : undefined;
}

// The value of `key: value`, `key` (shorthand) or `key() {}`.
function valueOf(obj: ObjectLiteralExpression, key: string): Node | undefined {
  const p = obj.getProperty(key);
  if (Node.isPropertyAssignment(p)) return p.getInitializer();
  if (Node.isShorthandPropertyAssignment(p)) return p.getNameNode();
  return Node.isMethodDeclaration(p) ? p : undefined;
}

// A function that returns true whatever it gets: `() => true`, `function () { return true }`, or a name for one in this file.
// shortcut: a function imported from another file (`anyone` of the Payload templates) is not followed; follow imports when users ask.
function alwaysTrue(node: Node | undefined, depth = 0): boolean {
  node = unwrap(node);
  if (!node || depth > 3) return false;
  if (Node.isIdentifier(node)) {
    const sf: SourceFile = node.getSourceFile();
    const name = node.getText();
    return alwaysTrue(sf.getVariableDeclaration(name)?.getInitializer() ?? sf.getFunction(name), depth + 1);
  }
  if (!(Node.isArrowFunction(node) || Node.isFunctionExpression(node) || Node.isFunctionDeclaration(node) || Node.isMethodDeclaration(node))) return false;
  const body = node.getBody();
  if (Node.isBlock(body)) {
    const [only, ...rest] = body.getStatements();
    return !rest.length && Node.isReturnStatement(only) && unwrap(only.getExpression())?.getKind() === SyntaxKind.TrueKeyword;
  }
  return unwrap(body)?.getKind() === SyntaxKind.TrueKeyword;
}

// `upload: true`, or an upload config whose mimeTypes, when listed as literals, allow images.
function images(init: Node | undefined): boolean {
  const config = unwrap(init);
  if (!Node.isObjectLiteralExpression(config)) return true;
  const mime = arrayProp(config, "mimeTypes");
  return !mime.length || mime.some((m) => !(Node.isStringLiteral(m) || Node.isNoSubstitutionTemplateLiteral(m)) || m.getLiteralValue().startsWith("image/"));
}

const hasRichText = (fields: Field[]): boolean => fields.some((f) => f.type === "richText" || hasRichText(f.fields ?? []));
