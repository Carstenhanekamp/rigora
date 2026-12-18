import type { Field } from "@rigora/protocol";
import { expect, it } from "vitest";
import { cleanValue, targets } from "./content.ts";
import { editable, pathLabel, problems } from "./contentFields.ts";

// Plan 0061: rows of a blocks field are edited per known block type; other types go back as Payload has them.
const layout: Field = {
  name: "layout",
  type: "blocks",
  label: "Opbouw",
  maxRows: 3,
  blocks: [
    { slug: "hero", label: "Kop", fields: [{ name: "heading", type: "text", required: true, label: "Titel" }] },
    { slug: "quote", fields: [{ name: "text", type: "textarea" }] },
  ],
};
const before = [
  { id: "a", blockType: "hero", blockName: "Bovenaan", heading: "Oud", extra: 1 },
  { id: "b", blockType: "video", url: "https://example.com/v" },
];

it("saves known block rows over what Payload has, and other types untouched", () => {
  expect(editable(layout)).toBe(true);
  expect(editable({ ...layout, blocks: undefined })).toBe(false);
  const next = cleanValue(layout, [{ id: "b", blockType: "video", url: "veranderd" }, { id: "a", blockType: "hero", heading: "Nieuw" }, { _key: "k", blockType: "quote", text: "Hoi" }], before);
  expect(next).toEqual([
    { id: "b", blockType: "video", url: "https://example.com/v" },
    { id: "a", blockType: "hero", blockName: "Bovenaan", heading: "Nieuw", extra: 1 },
    { blockType: "quote", text: "Hoi" },
  ]);
  expect(() => cleanValue(layout, [{ blockType: "video", url: "x" }], before)).toThrow("edit block type video in Payload");
  expect(() => cleanValue(layout, [{ heading: "zonder type" }], before)).toThrow("not a valid value");
});

it("checks block rows by their own type before a save", () => {
  const rows = [{ blockType: "hero", heading: "" }, { blockType: "video" }, { blockType: "quote" }, { blockType: "quote" }];
  expect(problems([layout], { layout: rows })).toEqual([
    { path: "layout", message: "at most 3 blocks" },
    { path: "layout.0.heading", message: "required" },
  ]);
  expect(problems([{ ...layout, required: true }], { layout: [] })).toEqual([{ path: "layout", message: "at least 1 block" }]);
  expect(pathLabel([layout], "layout.0.heading")).toBe("Opbouw 1 › Titel");
});

it("finds photo collections of upload fields inside blocks", () => {
  const layout: Field = { name: "layout", type: "blocks", blocks: [{ slug: "hero", fields: [{ name: "image", type: "upload", relationTo: ["media"] }] }] };
  expect(targets([layout])).toEqual(["media"]);
});
