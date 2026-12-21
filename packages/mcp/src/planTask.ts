import type { ClaudeTask, TaskPlan } from "@rigora/protocol";
import { lines, reviewArgs } from "./reviewTask.ts";
import { promptData, type RunOptions } from "./taskPrompt.ts";

// Show me the plan first (plan 0068, decision 0103): the same read-only run as the second review, with a plan as its answer. Without
// Bash: this one runs in the task's own folder, and allow rules in the project's settings could let a command write there.
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });
const SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    change: list("What will change for the user of the app, one short sentence each, without code words."),
    same: list("What stays the same, one short sentence each."),
    files: list("Paths of the files you will change or add; put (new) after a new one."),
    you: list("What the user must do, one short sentence each. Empty when nothing."),
    choices: {
      type: "array",
      maxItems: 3,
      items: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 3 } }, required: ["question", "options"], additionalProperties: false },
      description: "Only choices that change what you build and that the code does not answer. The first option is your advice and says why in a few words. Empty when there is nothing to choose.",
    },
  },
  required: ["change", "same", "files", "you", "choices"],
  additionalProperties: false,
});

export const planArgs = (options: RunOptions, denied: string[]) => reviewArgs(options, denied, SCHEMA, "Read,Grep,Glob");

export const planPrompt = (t: Pick<ClaudeTask, "prompt" | "plan" | "ask">) => `Make a plan for the task below. You only read: change nothing, run nothing that writes, and do not start the work. Someone who does not read code decides about your plan, so write plain, short English sentences.

Read the code that the task is about and what uses it, so the plan is about this project and not in general.
${t.plan && t.ask ? `\nYour last plan was:\n${JSON.stringify(t.plan)}\nThe user wants this different: ${promptData(t.ask, 2000)}\n` : ""}
The task:
${t.prompt}`;

// undefined: no usable plan.
export function parsePlan(result: unknown): TaskPlan | undefined {
  const r = result as Record<string, unknown> | null | undefined;
  const [change, same, files, you] = [lines(r?.change), lines(r?.same), lines(r?.files), lines(r?.you)];
  if (!change?.length || !same || !files || !you) return undefined;
  const choices = (Array.isArray(r?.choices) ? r.choices : []).flatMap((c: { question?: unknown; options?: unknown }) => {
    const [question] = lines([c?.question ?? ""]) ?? [];
    const options = lines(c?.options)?.slice(0, 3) ?? [];
    return question && options.length > 1 ? [{ question, options }] : [];
  });
  return { change, same, files, you, choices: choices.slice(0, 3) };
}
