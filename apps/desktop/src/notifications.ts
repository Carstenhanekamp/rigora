import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import type { Notice, NoticeKind } from "../sidecar/notices.ts";
import { call, on } from "./sidecar.ts";

// Meldingen (plan 0036): the switches, per computer. The sidecar finds the events; this shows them through the OS.
export type NoticeSettings = Record<"os" | NoticeKind, boolean>;

const STORE = "rigora.notifications";
const SEEN = "rigora.notified";
// Computer notifications start off, so the OS asks for permission on the user's click and not at the first start.
const DEFAULTS: NoticeSettings = { os: false, build: true, claude: true, security: true, domain: true };

const read = <T>(key: string, fallback: T): T => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? "null") };
  } catch {
    return fallback;
  }
};
export const readNotices = () => read(STORE, DEFAULTS);

// The seen list after showing the notice, or undefined when it is not shown. A notice with a key is shown once, ever.
export function decide(s: NoticeSettings, seen: string[], n: Notice): string[] | undefined {
  if (!s.os || !s[n.kind] || (n.key && seen.includes(n.key))) return undefined;
  return n.key ? [...seen, n.key].slice(-200) : seen;
}

// The sidecar runs the GitHub and domain checks only while they can lead to a notification.
const tell = (s: NoticeSettings) => call("notices.set", { build: s.os && s.build, domain: s.os && s.domain }).catch(() => {});

// Switching computer notifications on asks the OS first; when it refuses, nothing is saved and the error says why.
export async function saveNotices(change: Partial<NoticeSettings>): Promise<NoticeSettings> {
  const next = { ...readNotices(), ...change };
  if (change.os && !(await isPermissionGranted()) && (await requestPermission()) !== "granted") throw new Error("Your computer does not allow notifications from Rigora. Turn them on in the system settings.");
  localStorage.setItem(STORE, JSON.stringify(next));
  void tell(next);
  return next;
}

// The question after the first task (plan 0068): once, and not to someone who already set this up.
const ASKED = "rigora.notifications.asked";
export const mayAsk = () => !readNotices().os && !localStorage.getItem(ASKED) && !localStorage.getItem(STORE);
export async function askForNotices(on: boolean): Promise<void> {
  if (on) await saveNotices({ os: true });
  localStorage.setItem(ASKED, "1");
}

// Once, when the app starts. Returns the unsubscribe function.
export function startNotices(): () => void {
  void tell(readNotices());
  return on<Notice>("notice", (n) => {
    const seen = decide(readNotices(), read<{ keys: string[] }>(SEEN, { keys: [] }).keys, n);
    if (!seen) return;
    if (n.key) localStorage.setItem(SEEN, JSON.stringify({ keys: seen }));
    sendNotification({ title: n.title, body: n.body });
  });
}
