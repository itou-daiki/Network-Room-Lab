// Only retain an in-memory copy when the browser refuses the write.
// A null entry hides a stale persistent value after a failed removal.
export function roomStorage(area: "localStorage" | "sessionStorage") {
  const fallback = new Map<string, string | null>();
  let temporary = false;
  return {
    get temporary() { return temporary; },
    getItem(key: string) {
      if (fallback.has(key)) return fallback.get(key) ?? null;
      try { return window[area].getItem(key); }
      catch { temporary = true; return null; }
    },
    setItem(key: string, value: string) {
      try { window[area].setItem(key, value); fallback.delete(key); }
      catch { temporary = true; fallback.set(key, value); }
    },
    removeItem(key: string) {
      try { window[area].removeItem(key); fallback.delete(key); }
      catch { temporary = true; fallback.set(key, null); }
    },
  };
}

export const localRooms = roomStorage("localStorage");
export const tabRooms = roomStorage("sessionStorage");
