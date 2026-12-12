// Recently opened projects, kept in the webview's storage in the app data folder (never in a repo).
export interface Recent {
  path: string;
  name: string;
}

const key = "rigora.recent";

export function loadRecent(): Recent[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list) ? list.filter((r) => typeof r?.path === "string" && typeof r?.name === "string") : [];
  } catch {
    return [];
  }
}

export function addRecent(list: Recent[], item: Recent): Recent[] {
  const next = [item, ...list.filter((r) => r.path !== item.path)].slice(0, 8);
  localStorage.setItem(key, JSON.stringify(next));
  return next;
}
