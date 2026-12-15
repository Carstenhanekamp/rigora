import { payloadKeyName } from "@rigora/mcp/blog-key";
import type { ContentTarget, Project } from "@rigora/protocol";
import { invoke } from "@tauri-apps/api/core";
import type { Secret } from "./Blog.tsx";

// Where the Content and Database screens reach the project's Payload (decision 0036): the dev server, or production
// and staging at their https address from Hosting. One login per place, kept in the OS keychain.

export type Target = { id: ContentTarget; url: string };
export const targetLabel: Record<ContentTarget, string> = { local: "Lokaal", production: "Productie", staging: "Staging" };
// The place last chosen on either screen, per project, so Inloggen on Database opens Content on the same place.
const places = new Map<string, ContentTarget>();
export const placeOf = (project: Project): ContentTarget => places.get(project.path) ?? "local";
export const remember = (project: Project, t: ContentTarget) => (places.set(project.path, t), t);

// The dev server shares the Blog screen's login. A hosted Payload has its own per address, so a changed address never gets an old login.
export const keyName = (project: Project, t: Target) => payloadKeyName(t.id === "local" ? project.path : `${project.path}\n${t.url}`);
// A hosted address comes from a file in the repo, so the user confirms it once on this computer before a login is asked or sent.
const TRUST = "rigora.payloadHosts";
export const trusted = (url: string) => {
  try {
    return (JSON.parse(localStorage.getItem(TRUST) ?? "[]") as string[]).includes(url);
  } catch {
    return false;
  }
};
export const trust = (url: string) => localStorage.setItem(TRUST, JSON.stringify([...(JSON.parse(localStorage.getItem(TRUST) ?? "[]") as string[]).filter((u) => u !== url), url]));

// The stored login for a place; none for a hosted address that is not trusted yet. keychain: why it could not be read.
export async function storedLogin(project: Project, t: Target): Promise<{ secret?: Secret; keychain?: string }> {
  if (t.id !== "local" && !trusted(t.url)) return {};
  try {
    const stored = await invoke<string | null>("secret_get", { name: await keyName(project, t) });
    try {
      return { secret: stored ? (JSON.parse(stored) as Secret) : undefined };
    } catch {
      return {}; // not ours: sign in again
    }
  } catch (e) {
    return { keychain: `Sleutelhanger niet bereikbaar: ${String(e)}` };
  }
}
