import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addNote, frontmatter, inboxDir, logDecision, noteOf, readMemory, withLoad } from "./memory.ts";

function project() {
  const home = mkdtempSync(join(tmpdir(), "rigora-home-"));
  process.env.HOME = process.env.USERPROFILE = home;
  const root = mkdtempSync(join(tmpdir(), "rigora-mem-"));
  mkdirSync(join(root, ".rigora", "memory"), { recursive: true });
  mkdirSync(join(root, ".rigora", "plans"), { recursive: true });
  writeFileSync(join(root, "AGENTS.md"), "# Shop\n\n## Stack\n\n- Next.js\n");
  writeFileSync(join(root, ".rigora", "memory", "0001-never-main.md"), "---\nstatus: accepted\nload: always\n---\n\n# 0001: Never push to main\n");
  writeFileSync(join(root, ".rigora", "plans", "0001-blog.md"), "---\nstatus: approved\nstep: build\nbranch: feat/blog\n---\n\n# Plan 0001: Blog\n");
  mkdirSync(inboxDir(root), { recursive: true });
  writeFileSync(join(inboxDir(root), "MEMORY.md"), "- index");
  writeFileSync(join(inboxDir(root), "pnpm.md"), '---\nname: pnpm\ndescription: "Use pnpm, not npm"\n---\n\nThe repo has a pnpm lockfile.\n');
  return root;
}

describe("memory", () => {
  it("lists AGENTS.md, decisions, plans and the inbox, with the budget", async () => {
    const root = project();
    const m = await readMemory(root);
    expect(m.items.map((i) => [i.kind, i.title, i.load])).toEqual([
      ["agents", "AGENTS.md", "always"],
      ["decision", "0001: Never push to main", "always"],
      ["plan", "Plan 0001: Blog", "request"],
      ["inbox", "Use pnpm, not npm", "request"],
    ]);
    expect(m.items[2]).toMatchObject({ step: "build", branch: "feat/blog" });
    expect(m.budget).toBe(m.items[0].size + m.items[1].size);
    expect((await readMemory(root, ["inbox:pnpm.md"])).items.map((i) => i.kind)).not.toContain("inbox");
  });

  it("switches load in the frontmatter only", () => {
    expect(withLoad("# A\n", "always")).toBe("---\nload: always\n---\n\n# A\n");
    expect(withLoad("---\nstatus: x\nload: always\n---\n\n# A\n", "request")).toBe("---\nstatus: x\n---\n\n# A\n");
    expect(frontmatter(withLoad("---\nstatus: x\n---\n# A", "always"))).toEqual({ status: "x", load: "always" });
  });

  it("adds a note under Notities in AGENTS.md", () => {
    expect(addNote("# Shop\n", "Use pnpm")).toBe("# Shop\n\n## Notities\n\n- Use pnpm\n");
    expect(addNote("# Shop\n\n## Notities\n\n- One\n\n## Stack\n", "Two")).toBe("# Shop\n\n## Notities\n\n- One\n- Two\n\n## Stack\n");
    expect(noteOf('---\nname: x\ndescription: "Use pnpm"\n---\nbody')).toBe("Use pnpm");
    expect(noteOf("# Title\n\nFirst line\n")).toBe("First line");
  });

  it("logs a decision with the next number", async () => {
    const root = project();
    const path = await logDecision(root, { title: "Payload for invoices", context: "Invoices in the CMS.", decision: "A collection." }, new Date(2026, 11, 12));
    expect(path).toBe(".rigora/memory/0002-payload-for-invoices.md");
    expect(readFileSync(join(root, path), "utf8")).toBe("---\nstatus: accepted\ndate: 2026-12-12\n---\n\n# 0002: Payload for invoices\n\n**Context.** Invoices in the CMS.\n\n**Decision.** A collection.\n");
  });
});
