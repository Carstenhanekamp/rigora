import { findBin, ghRun, GhMissing } from "@rigora/adapters";
import { writeJson } from "@rigora/core";
import type { EnvironmentConfig, McpClient, McpClientId, McpOverview, McpService } from "@rigora/protocol";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isSea } from "node:sea";
import { promisify } from "node:util";
import { readHosts, targetLabel } from "./hosting.ts";
import { readCalls } from "./index.ts";
import { ADVISED_MAX, isActive, readMcpConfig, TOOLS, type McpConfig } from "./tools.ts";

// How a client starts `rigora mcp`: the app's own binary (on Linux the AppImage, not its temporary mount),
// or node with this script while developing.
export const rigoraCommand = (): string[] => (isSea() ? [process.env.APPIMAGE || process.execPath] : [process.execPath, process.argv[1]]);

// macOS runs an app opened from Downloads or a disk image from a temporary copy; a client could not start that later.
const temporary = (path: string) => process.platform === "darwin" && (path.includes("/AppTranslocation/") || path.startsWith("/Volumes/"));

// stdin is closed, so a CLI that would ask a question fails at once instead of waiting.
const run = (bin: string, args: string[], cwd: string) => {
  const p = promisify(execFile)(bin, args, { cwd, timeout: 10_000 });
  p.child.stdin?.end();
  return p;
};
const cursorFile = () => join(homedir(), ".cursor", "mcp.json");
const NAMES: Record<McpClientId, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };

async function cursorServers(): Promise<Record<string, unknown> | undefined> {
  const text = await readFile(cursorFile(), "utf8").catch((e) => (e.code === "ENOENT" ? "{}" : Promise.reject(e)));
  const json = JSON.parse(text);
  return json && typeof json === "object" ? json : undefined;
}

async function stateOf(id: McpClientId, root: string): Promise<McpClient["state"]> {
  if (id === "cursor") {
    if (!existsSync(join(homedir(), ".cursor"))) return "missing";
    const json = await cursorServers().catch(() => undefined);
    return (json?.mcpServers as Record<string, unknown> | undefined)?.rigora ? "connected" : "off";
  }
  const bin = findBin(id);
  if (!bin) return "missing";
  // `mcp get` looks in the project's local scope too, so it runs in the project folder. An entry that starts
  // another Rigora (moved or reinstalled) counts as off, so Verbinden can fix it.
  return run(bin, ["mcp", "get", "rigora"], root).then(
    ({ stdout }) => (stdout.includes(rigoraCommand()[0]) ? ("connected" as const) : ("off" as const)),
    () => "off" as const,
  );
}

// Claude Code's own login, which Naar Claude needs to start it (plan 0033). `auth status` prints JSON and exits 1 when signed out.
export const parseAuthStatus = (stdout: string): boolean | undefined => {
  try {
    const loggedIn = JSON.parse(stdout).loggedIn;
    return typeof loggedIn === "boolean" ? loggedIn : undefined;
  } catch {
    return undefined;
  }
};
const claudeSignedIn = async (root: string): Promise<boolean | undefined> => {
  const bin = findBin("claude");
  if (!bin) return undefined;
  return run(bin, ["auth", "status"], root).then(
    ({ stdout }) => parseAuthStatus(stdout),
    (e: { stdout?: string }) => parseAuthStatus(String(e.stdout ?? "")),
  );
};

// Opens the browser sign-in of Claude Code and waits until it is done; only on the user's click.
export async function loginClaude(root: string): Promise<void> {
  const bin = findBin("claude");
  if (!bin) throw new Error("Claude Code is niet gevonden");
  const p = promisify(execFile)(bin, ["auth", "login"], { cwd: root, timeout: 5 * 60_000 });
  p.child.stdin?.end(); // no code can be pasted here: the browser sign-in finishes it
  await p.catch(() => {
    throw new Error("Inloggen bij Claude Code lukte niet of duurde langer dan 5 minuten. Probeer het opnieuw.");
  });
}

// The client names its own MCP connection; match on the product.
const clientOf = (name: string): McpClientId | undefined => (["claude", "codex", "cursor"] as const).find((id) => name.toLowerCase().includes(id));

// The tools part of the overview, quick to answer after a switch.
export const mcpTools = (config: McpConfig): Pick<McpOverview, "profile" | "tools"> => ({
  profile: config.profile,
  tools: TOOLS.map((t) => ({ name: t.name, module: t.module, answer: t.answer, active: isActive(config, t) })),
});

// Overzicht's chip: only Claude Code, kept a minute per project, since its CLI takes a second or more.
const claudeStates = new Map<string, { at: number; state: Promise<McpClient["state"]> }>();
export function claudeState(root: string, now = Date.now()): Promise<McpClient["state"]> {
  const hit = claudeStates.get(root);
  if (hit && now - hit.at < 60_000) return hit.state;
  const state = stateOf("claude", root);
  claudeStates.set(root, { at: now, state });
  return state;
}

// Overzicht's MCP card: the profile and tools without asking the clients' CLIs, which takes seconds.
export const readMcpTools = async (root: string): Promise<Pick<McpOverview, "profile" | "tools" | "advisedMax">> => ({ ...mcpTools(await readMcpConfig(root)), advisedMax: ADVISED_MAX });

export async function readMcpOverview(root: string): Promise<McpOverview> {
  const [config, calls] = await Promise.all([readMcpConfig(root), readCalls()]);
  const last = new Map<McpClientId, number>();
  for (const [name, call] of Object.entries(calls)) {
    const id = clientOf(name);
    if (id && call.at > (last.get(id) ?? 0)) last.set(id, call.at);
  }
  const ids: McpClientId[] = ["claude", "codex", "cursor"];
  const [states, github, signedIn, hosts] = await Promise.all([
    Promise.all(ids.map((id) => stateOf(id, root))),
    ghRun(["auth", "status"], root).then(() => "ok" as const, (e) => (e instanceof GhMissing ? ("missing" as const) : ("login" as const))),
    claudeSignedIn(root),
    readHosts(root).catch((e: Error) => e),
  ]);
  const [command, ...args] = rigoraCommand();
  return {
    ...mcpTools(config),
    advisedMax: ADVISED_MAX,
    clients: ids.map((id, i) => ({ id, name: NAMES[id], state: states[i], lastCall: last.get(id), ...(id === "claude" && signedIn !== undefined ? { signedIn } : {}) })),
    services: serviceStates(github, hosts),
    config: JSON.stringify({ mcpServers: { rigora: { command, args: [...args, "mcp", root] } } }, null, 2),
  };
}

// Diensten (plan 0046): GitHub by its CLI; then each host an environment of the project uses (Hosting, by config or
// files). Rigora keeps no host token (decision 0070): deploys come through GitHub Deployments.
export function serviceStates(github: "ok" | "missing" | "login", hosts: EnvironmentConfig[] | Error): McpService[] {
  const gh: McpService = github === "ok" ? { id: "github", name: "GitHub", state: "ok" } : { id: "github", name: "GitHub", state: "error", reason: github === "missing" ? "gh niet gevonden" : "niet ingelogd bij gh" };
  if (hosts instanceof Error) return [gh, { id: "none", name: "Hosting", state: "error", reason: ".rigora/config.json onleesbaar" }];
  const used = [...new Set(hosts.map((e) => e.target))];
  if (!used.length) return [gh, { id: "none", name: "Geen host", state: "off" }];
  return [
    gh,
    // A homeserver is reached through its address (health route, tunnel check); without one rigora_hosting cannot check it.
    ...used.map((id): McpService => (id === "homeserver" && !hosts.some((e) => e.target === id && e.url) ? { id, name: targetLabel[id], state: "error", reason: "geen adres ingesteld" } : { id, name: targetLabel[id], state: "ok" })),
  ];
}

// Each client writes its own config through its CLI (decision 0012); Cursor has none, so one entry is merged into its file.
export async function connectClient(id: McpClientId, root: string): Promise<void> {
  claudeStates.delete(root);
  const [command, ...args] = rigoraCommand();
  if (temporary(command)) throw new Error("Zet Rigora eerst in de map Programma's en open het daar; van hier kan een AI-tool het later niet starten");
  if (id === "cursor") {
    const json = await cursorServers().catch(() => {
      throw new Error(`${cursorFile()} kan niet worden gelezen; los het eerst op`);
    });
    if (!json) throw new Error(`${cursorFile()} kan niet worden gelezen; los het eerst op`);
    const servers = (json.mcpServers ?? {}) as Record<string, unknown>;
    // ${workspaceFolder}: Cursor fills in the open project, so one entry serves every project.
    await writeJson(cursorFile(), { ...json, mcpServers: { ...servers, rigora: { command, args: [...args, "mcp", "${workspaceFolder}"] } } });
    return;
  }
  const bin = findBin(id);
  if (!bin) throw new Error(`${NAMES[id]} is niet gevonden`);
  // Claude Code: local scope, per user and per project, never in Git. Codex keeps one global list and starts in the project folder.
  const add = id === "claude" ? ["mcp", "add", "--scope", "local", "rigora", "--", command, ...args, "mcp", root] : ["mcp", "add", "rigora", "--", command, ...args, "mcp"];
  await run(bin, ["mcp", "remove", ...(id === "claude" ? ["--scope", "local"] : []), "rigora"], root).catch(() => {}); // an old entry, for example after a move
  await run(bin, add, root);
}
