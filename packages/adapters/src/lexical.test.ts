import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fromMarkdown, toMarkdown, type Lexical } from "./lexical.ts";

const post = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "payload", "post.json"), "utf8"));
const content = post.content as Lexical;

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

it("gives unchanged blocks back as they were and builds only what changed", () => {
  const { markdown } = toMarkdown(content);
  const same = fromMarkdown(markdown, content);
  expect(same.root.children).toEqual(content.root.children!.filter((n) => !(n.type === "paragraph" && !n.children?.length))); // the empty paragraph goes

  const edited = markdown.replace("Een factuur die", "Elke factuur die").replace("<!-- paragraph 2 -->\n\n", "") + "\n\n- Mollie\n- **Stripe** of [Adyen](https://adyen.example)\n\n# Kop\n\n\\# geen kop";
  const out = fromMarkdown(edited, content).root.children!;
  expect(out[0]).not.toBe(content.root.children![0]);
  expect(out[0].children!.map((c) => [c.text, c.format])).toEqual([["Elke factuur die ", 0], ["vanzelf", 1], [" gaat, wordt ", 0], ["sneller", 2], [" betaald.", 0]]);
  expect(out[3]).toEqual(content.root.children![3]); // the upload, untouched
  expect(out.map((n) => n.type)).toEqual(["paragraph", "heading", "list", "upload", "paragraph", "quote", "list", "heading", "paragraph"]);
  const list = out[6];
  expect(list).toMatchObject({ listType: "bullet", tag: "ul" });
  expect(list.children![1].children!.map((c) => c.type)).toEqual(["text", "text", "link"]);
  expect(list.children![1].children![2]).toMatchObject({ fields: { url: "https://adyen.example", linkType: "custom", newTab: false } });
  expect(out[7]).toMatchObject({ tag: "h1" });
  expect(out[8].children![0]).toMatchObject({ text: "# geen kop" });
});

it("round-trips escaped characters, nested marks and line breaks", () => {
  const md = "snake\\_case en 2 \\* 3 met **_vet en schuin_** en ~~weg~~\nnieuwe regel\n\n\\- geen lijst";
  const lex = fromMarkdown(md);
  expect(lex.root.children![0].children!.map((c) => c.type)).toContain("linebreak");
  expect(toMarkdown(lex).markdown).toBe(md);
  expect(lex.root.children![0].children!.find((c) => c.text === "vet en schuin")).toMatchObject({ format: 3 });
});
