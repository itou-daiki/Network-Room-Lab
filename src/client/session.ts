import { localRooms, tabRooms } from "./roomStorage";
export interface AppSession {
  code: string;
  token: string;
  lastActivity?: string;
  mode: "teacher" | "participant";
}

const STORAGE_KEY = "network-room-lab.session.v1";
const HISTORY_KEY = "network-room-lab.session-history.v1";
const TAB_STORAGE_KEY = "network-room-lab.tab-session.v1";

function isSession(value: unknown): value is AppSession {
  return Boolean(value && typeof value === "object" && (!("lastActivity" in value) || typeof value.lastActivity === "string") && "code" in value && typeof value.code === "string" && "token" in value && typeof value.token === "string" && "mode" in value && (value.mode === "teacher" || value.mode === "participant"));
}

export function readSessionHistory(): AppSession[] {
  try {
    const value: unknown = JSON.parse(localRooms.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter(isSession).slice(0, 10) : [];
  } catch { return []; }
}

function rememberSession(session: AppSession): void {
  const history = [session, ...readSessionHistory().filter((item) => item.code !== session.code || item.mode !== session.mode)].slice(0, 10);
  localRooms.setItem(HISTORY_KEY, JSON.stringify(history));
}

function rememberTab(session: AppSession | null): void {
  // A null marker is intentional: a tab that left a room must not fall back
  // to another window's most recently saved account on its next reload.
  try { tabRooms.setItem(TAB_STORAGE_KEY, JSON.stringify(session)); } catch { /* Storage may be blocked by browser policy. */ }
}

export function readSession(): AppSession | null {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("room")?.toUpperCase();
  const token = params.get("token");
  const mode = params.get("mode");
  const requestedMode = mode === "teacher" || mode === "participant" ? mode : undefined;
  const matchesLocation = (session: AppSession) => (!code || session.code === code) && (!requestedMode || session.mode === requestedMode);
  if (code && token && (mode === "teacher" || mode === "participant")) {
    const session = { code, token, mode } satisfies AppSession;
    saveSession(session);
    return session;
  }

  try {
    const tabValue = tabRooms.getItem(TAB_STORAGE_KEY);
    if (tabValue !== null) {
      const tab: unknown = JSON.parse(tabValue);
      if (tab === null) return null;
      if (isSession(tab)) return matchesLocation(tab) ? tab : null;
    }
  } catch { /* A missing or damaged tab record can use the legacy fallback. */ }

  let legacy: AppSession | null = null;
  try {
    const parsed: unknown = JSON.parse(localRooms.getItem(STORAGE_KEY) ?? "null");
    if (isSession(parsed) && matchesLocation(parsed)) legacy = parsed;
  } catch { /* Invalid stored data does not provide a session. */ }
  // Preserve old sessions, and recover the correct role for an already-open
  // teacher URL when another window has since saved a participant session.
  const restored = legacy ?? (code && requestedMode ? readSessionHistory().find((session) => matchesLocation(session)) : undefined);
  if (restored) {
    rememberTab(restored);
    return restored;
  }
  return null;
}

export function saveSession(session: AppSession, updateUrl = true): void {
  rememberTab(session);
  rememberSession(session);
  localRooms.setItem(STORAGE_KEY, JSON.stringify(session));
  if (updateUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set("room", session.code);
    url.searchParams.set("mode", session.mode);
    url.searchParams.delete("token");
    window.history.replaceState(null, "", url);
  }
}

export function clearSession(lastActivity?: string): void {
  const current = readSession();
  if (current) rememberSession(lastActivity ? { ...current, lastActivity } : current);
  rememberTab(null);
  try {
    const latest: unknown = JSON.parse(localRooms.getItem(STORAGE_KEY) ?? "null");
    if (current && isSession(latest) && latest.token === current.token) localRooms.removeItem(STORAGE_KEY);
  } catch { /* Do not remove another tab's storage as a side effect of leaving. */ }
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  window.history.replaceState(null, "", url);
}
