import { writeJson } from "@rigora/core";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type Profile = "design" | "build" | "ship";
export const PROFILES: Profile[] = ["design", "build", "ship"];
export const ADVISED_MAX = 15; // project document 7.4: 10 to 15 broad tools

export interface ToolMeta {
  name: string;
  module: string; // the screen it belongs to
  answer: string; // what the answer looks like, for the tools table
  profiles: Profile[]; // on by default in these profiles
}

// Every tool the server knows, with its defaults. A new tool is added here and registered in index.ts.
export const TOOLS: ToolMeta[] = [
  { name: "rigora_project_info", module: "Project", answer: "samenvatting · 5 regels", profiles: ["design", "build", "ship"] },
  { name: "rigora_get_structure", module: "Structuur", answer: "samenvatting · 50 per keer", profiles: ["design", "build"] },
  { name: "rigora_list_components", module: "Componenten", answer: "gepagineerd · 50 per keer", profiles: ["design", "build"] },
  { name: "rigora_list_issues", module: "Issues", answer: "samenvatting · 50 per keer", profiles: ["design", "build", "ship"] },
  { name: "rigora_git", module: "Git", answer: "samenvatting · 10 branches", profiles: ["build", "ship"] },
  { name: "rigora_read_memory", module: "Geheugen", answer: "titels, details op verzoek", profiles: ["design", "build", "ship"] },
  { name: "rigora_log_decision", module: "Geheugen", answer: "bevestiging", profiles: ["design", "build"] },
  { name: "rigora_get_db_schema", module: "Database", answer: "één regel per tabel", profiles: ["design", "build"] },
];

export interface McpConfig {
  profile: Profile;
  overrides: Partial<Record<Profile, Record<string, boolean>>>; // switches that differ from the profile's defaults
}

const file = (root: string) => join(root, ".rigora", "config.json");

// Missing: empty. Broken (a merge conflict, a trailing comma): an error, so it is never written over.
async function readConfigFile(root: string): Promise<Record<string, unknown>> {
  const text = await readFile(file(root), "utf8").catch((e) => (e.code === "ENOENT" ? "{}" : Promise.reject(e)));
  try {
    const json = JSON.parse(text);
    if (json && typeof json === "object" && !Array.isArray(json)) return json;
  } catch {}
  throw new Error(`${file(root)} kan niet worden gelezen; los het eerst op`);
}

export async function readMcpConfig(root: string): Promise<McpConfig> {
  const all: Record<string, unknown> = await readConfigFile(root).catch(() => ({}));
  const mcp = (all.mcp ?? {}) as Partial<McpConfig>; // for reading, defaults will do
  const profile = PROFILES.includes(mcp.profile as Profile) ? (mcp.profile as Profile) : "build";
  const overrides = mcp.overrides && typeof mcp.overrides === "object" ? mcp.overrides : {};
  return { profile, overrides };
}

// Only the mcp key changes; other settings in config.json stay as they are. Changes run one after another,
// so two quick clicks both land.
let queue: Promise<unknown> = Promise.resolve();
export function updateMcpConfig(root: string, change: (config: McpConfig) => McpConfig): Promise<McpConfig> {
  const run = queue.then(async () => {
    const all = await readConfigFile(root);
    const next = change(await readMcpConfig(root));
    await writeJson(file(root), { ...all, mcp: next });
    return next;
  });
  queue = run.catch(() => {});
  return run;
}
export const writeMcpConfig = (root: string, config: McpConfig) => updateMcpConfig(root, () => config);

export function isActive(config: McpConfig, tool: ToolMeta, profile = config.profile): boolean {
  return config.overrides[profile]?.[tool.name] ?? tool.profiles.includes(profile);
}

// RIGORA_PROFILE wins over the project's choice, so one client can run another phase.
export function activeTools(config: McpConfig, env = process.env.RIGORA_PROFILE): Set<string> {
  const profile = PROFILES.includes(env as Profile) ? (env as Profile) : config.profile;
  return new Set(TOOLS.filter((t) => isActive(config, t, profile)).map((t) => t.name));
}

// A switch that matches the profile's default is removed, so the file only holds real choices.
export function setTool(config: McpConfig, name: string, on: boolean): McpConfig {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  const mine = { ...config.overrides[config.profile] };
  if (tool.profiles.includes(config.profile) === on) delete mine[name];
  else mine[name] = on;
  return { ...config, overrides: { ...config.overrides, [config.profile]: mine } };
}
