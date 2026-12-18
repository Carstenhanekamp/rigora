import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fromMarkdown, toMarkdown, type Lexical } from "./lexical.ts";

const post = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "payload", "post.json"), "utf8"));
const content = post.content as Lexical;
const blocks = content.root.children!;

it("shows rich text as Markdown and keeps what Markdown cannot hold", () => {
  const { markdown, kept } = toMarkdown(content);
  expect(markdown).toBe(
    [
      "Een factuur die **vanzelf** gaat, wordt _sneller_ betaald.",
      "## Hoe werkt het?",
      "1. De factuur krijgt de status `open`.\n2. Het portaal stuurt een mail.",
      "<!-- upload 1 -->",
      "Lees ook [wat het kost](/blog/wat-kost-het).",
      "<!-- paragraph 2 -->", // underline
      "> Tip: stuur na 7 dagen een herinnering.",
    ].join("\n\n"),
  );
  expect(kept.map((n) => n.type)).toEqual(["upload", "paragraph"]);
  expect(toMarkdown(null).markdown).toBe("");
});

it("gives an untouched body back exactly, empty paragraphs included", () => {
  expect(fromMarkdown(toMarkdown(content).markdown, content)).toEqual(content);
});

it("rebuilds only what changed and keeps ids, fields, alignment and list numbers", () => {
  const { markdown } = toMarkdown(content);
  const edited =
    markdown
      .replace("Een factuur die", "Elke factuur die")
      .replace("Lees ook", "Lees ook eens")
      .replace("> Tip:", "> Let op:") + "\n\n- Mollie\n- **Stripe** of [Adyen](https://adyen.example)\n\n3. derde\n4. vierde\n\n# Kop\n\n#### Diep\n\n\\# geen kop";
  const out = fromMarkdown(edited, content, ["h2", "h3"]).root.children!;
  expect(out[0]).not.toBe(blocks[0]);
  expect(out[0].children!.map((c) => [c.text, c.format])).toEqual([["Elke factuur die ", 0], ["vanzelf", 1], [" gaat, wordt ", 0], ["sneller", 2], [" betaald.", 0]]);
  expect(out[3]).toEqual(blocks[3]); // the upload, untouched
  expect(out.map((n) => n.type)).toEqual(["paragraph", "heading", "list", "upload", "paragraph", "paragraph", "paragraph", "quote", "list", "list", "heading", "heading", "paragraph"]);
  expect(out[4].children![1]).toMatchObject({ type: "link", id: "6750b1c2a9", fields: { url: "/blog/wat-kost-het", doc: null } });
  expect([out[5], out[6]]).toEqual([blocks[5], blocks[6]]); // the kept block, and the empty paragraph after it
  expect(out[7]).toMatchObject({ format: "center" });
  expect(out[8].children![1].children![2]).toMatchObject({ fields: { url: "https://adyen.example", linkType: "custom", newTab: false } });
  expect(out[9]).toMatchObject({ listType: "number", start: 3, children: [{ value: 3 }, { value: 4 }] });
  expect(toMarkdown({ root: { type: "root", children: [out[9]] } }).markdown).toBe("3. derde\n4. vierde");
  expect([out[10].tag, out[11].tag]).toEqual(["h2", "h3"]); // levels the editor allows
  expect(fromMarkdown("# Kop").root.children![0]).toMatchObject({ tag: "h2" }); // the title is the H1
  expect(out[12].children![0]).toMatchObject({ text: "# geen kop" });
});

it("refuses placeholders that are moved into text, unknown or doubled", () => {
  const { markdown } = toMarkdown(content);
  expect(() => fromMarkdown(markdown.replace("\n\n<!-- upload 1 -->", " <!-- upload 1 -->"), content)).toThrow("on a line of its own");
  expect(() => fromMarkdown(markdown + "\n\n<!-- upload 7 -->", content)).toThrow("not a block from this post");
  expect(() => fromMarkdown(markdown.replace("<!-- upload 1 -->", "<!-- table 1 -->"), content)).toThrow("not a block from this post");
  expect(() => fromMarkdown(markdown + "\n\n<!-- upload 1 -->", content)).toThrow("appears twice");
  expect(fromMarkdown("tekst \\<!-- upload 1 --> als tekst").root.children![0].children![0]).toMatchObject({ text: "tekst <!-- upload 1 --> als tekst" });
});

it("round-trips escaped characters, nested marks and line breaks; keeps strikethrough as a block", () => {
  const md = "snake\\_case en 2 \\* 3 met **_vet en schuin_** en ~~niet doorgestreept~~\nnieuwe regel\n\n\\- geen lijst";
  const lex = fromMarkdown(md);
  expect(lex.root.children![0].children!.map((c) => c.type)).toContain("linebreak");
  expect(toMarkdown(lex).markdown).toBe(md);
  expect(lex.root.children![0].children!.find((c) => c.text === "vet en schuin")).toMatchObject({ format: 3 });
  const struck = { root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: "weg", format: 4 }] }] } };
  expect(toMarkdown(struck).markdown).toBe("<!-- paragraph 1 -->");
});
