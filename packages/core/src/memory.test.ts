import { lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addNote, frontmatter, inboxDir, inboxKey, logDecision, newMemoryFile, noteOf, readMemory, withLoad } from "./memory.ts";
import { slugOf } from "./slug.ts";
import { writeText } from "./write.ts";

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
    expect((await readMemory(root, [inboxKey(m.items[3])])).items.map((i) => i.kind)).not.toContain("inbox");
    expect((await readMemory(root, ["inbox:pnpm.md@1"])).items.map((i) => i.kind)).toContain("inbox"); // changed since: back
    mkdirSync(join(root, ".rigora", "memory", "folder.md"));
    expect((await readMemory(root)).items).toHaveLength(4); // a folder named .md is left out
  });

  it("switches load in the frontmatter only", () => {
    expect(withLoad("# A\n", "always")).toBe("---\nload: always\n---\n\n# A\n");
    expect(withLoad("---\nstatus: x\nload: always\n---\n\n# A\n", "request")).toBe("---\nstatus: x\n---\n\n# A\n");
    expect(frontmatter(withLoad("---\nstatus: x\n---\n# A", "always"))).toEqual({ status: "x", load: "always" });
    expect(withLoad("---\r\nstatus: x\r\n---\r\n# A\r\n", "always")).toBe("---\r\nstatus: x\r\nload: always\r\n---\r\n# A\r\n");
    expect(addNote("# Shop\r\n", "Use pnpm")).toBe("# Shop\r\n\r\n## Notes\r\n\r\n- Use pnpm\r\n");
  });

  it("adds a note under Notes (or the older Notities) in AGENTS.md", () => {
    expect(addNote("# Shop\n", "Use pnpm")).toBe("# Shop\n\n## Notes\n\n- Use pnpm\n");
    expect(addNote("# Shop\n\n## Notities\n\n- One\n\n## Stack\n", "Two")).toBe("# Shop\n\n## Notities\n\n- One\n- Two\n\n## Stack\n");
    expect(noteOf('---\nname: x\ndescription: "Use pnpm"\n---\nbody')).toBe("Use pnpm");
    expect(noteOf("# Title\n\nFirst line\n")).toBe("First line");
  });

  it("logs a decision with the next number", async () => {
    const root = project();
    const path = await logDecision(root, { title: "Payload for invoices", context: "Invoices in the CMS.", decision: "A collection." }, new Date(2026, 11, 12));
    expect(path).toBe(".rigora/memory/0002-payload-for-invoices.md");
    const both = await Promise.all(["One", "Two"].map((title) => logDecision(root, { title, context: "c", decision: "d" })));
    expect(both.map((p) => p.slice(15, 19)).sort()).toEqual(["0003", "0004"]);
    expect(readFileSync(join(root, path), "utf8")).toBe("---\nstatus: accepted\ndate: 2026-12-12\n---\n\n# 0002: Payload for invoices\n\n**Context.** Invoices in the CMS.\n\n**Decision.** A collection.\n");
  });

  it("makes a new decision or plan to fill in", async () => {
    const root = project();
    writeFileSync(join(root, ".rigora", "memory", "0021a-split.md"), "# 0021a\n"); // a letter after the number still counts
    const today = new Date(2026, 11, 15);
    expect(await newMemoryFile(root, "decision", "  Rybbit voor   bezoekers ", undefined, today)).toBe(".rigora/memory/0022-rybbit-voor-bezoekers.md");
    expect(readFileSync(join(root, ".rigora", "memory", "0022-rybbit-voor-bezoekers.md"), "utf8")).toBe("---\ndate: 2026-12-15\n---\n\n# 0022 Rybbit voor bezoekers\n\n## Choice\n\n[TO FILL IN]\n\n## Options\n\n- [TO FILL IN]\n");
    const plan = await newMemoryFile(root, "plan", "Blog-overzicht", "feature/blog-overzicht", today);
    expect(plan).toBe(".rigora/plans/0002-blog-overzicht.md");
    const m = await readMemory(root);
    expect(m.items.find((i) => i.id === plan)).toMatchObject({ kind: "plan", title: "Plan 0002: Blog-overzicht", status: "draft", step: "design", branch: "feature/blog-overzicht" });
    expect(readFileSync(join(root, plan), "utf8")).not.toContain("branch:\n");
    expect(await newMemoryFile(root, "plan", "Zonder branch")).toBe(".rigora/plans/0003-zonder-branch.md");
    expect(readFileSync(join(root, ".rigora", "plans", "0003-zonder-branch.md"), "utf8")).not.toContain("branch:");
    expect(() => newMemoryFile(root, "decision", "  ")).toThrow("Give a title");
  });

  it("makes file and branch names from a title", () => {
    expect(slugOf("Blog: overzicht & filters!")).toBe("blog-overzicht-filters");
    expect(slugOf("Café crème")).toBe("cafe-creme");
    expect(slugOf("a".repeat(49) + " b")).toBe("a".repeat(49)); // never ends on a dash after the cut
    expect(slugOf("!!!")).toBe("");
  });

  it("writes through a symlink", async () => {
    const outside = mkdtempSync(join(tmpdir(), "rigora-out-"));
    writeFileSync(join(outside, "rc"), "keep\n");
    const repo = mkdtempSync(join(tmpdir(), "rigora-repo-"));
    symlinkSync(join(outside, "rc"), join(repo, "plan.md"));
    await writeText(join(repo, "plan.md"), "# Plan\n");
    expect(readFileSync(join(outside, "rc"), "utf8")).toBe("keep\n"); // a link out of the folder is not followed

    const root = mkdtempSync(join(tmpdir(), "rigora-link-"));
    writeFileSync(join(root, "CLAUDE.md"), "# Old\n");
    symlinkSync("CLAUDE.md", join(root, "AGENTS.md"));
    await writeText(join(root, "AGENTS.md"), "# New\n");
    expect(lstatSync(join(root, "AGENTS.md")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe("# New\n");
  });
});
