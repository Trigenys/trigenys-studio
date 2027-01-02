import type { NavDomain } from "./nav-config";

// « Récemment consultés » lives in this browser only, per member. Only menu
// paths are kept: no title or content of a record is ever written.
const MAX_STORED = 8;
const recentKey = (userId: string) => `studio:recent:${userId}`;

export function readRecent(userId: string): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey(userId)) ?? "[]");
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function pushRecent(userId: string, path: string): string[] {
  const next = [path, ...readRecent(userId).filter((p) => p !== path)].slice(0, MAX_STORED);
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

export function clearRecent(userId: string) {
  try {
    localStorage.removeItem(recentKey(userId));
  } catch {
    /* storage unavailable */
  }
}

export const menuItems = (domains: readonly NavDomain[]) => domains.flatMap((d) => d.items);

/** « G » then a letter. A shortcut only exists when its page is in the member's own menus. */
export const GO_SHORTCUTS: readonly { key: string; to: string; label: string }[] = [
  { key: "a", to: "/briefing", label: "Synthèse exécutive" },
  { key: "r", to: "/roadmaps", label: "Roadmaps" },
  { key: "e", to: "/today", label: "Ma journée" },
];

export const allowedShortcuts = (domains: readonly NavDomain[]) => {
  const allowed = new Set(menuItems(domains).map((i) => i.to));
  return GO_SHORTCUTS.filter((s) => allowed.has(s.to));
};
