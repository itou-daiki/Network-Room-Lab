/// <reference lib="dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearSession, readSession, readSessionHistory, saveSession } from "../src/client/session";

describe("classroom session restoration", () => {
  let values: Map<string, string>;
  const storage = (data: Map<string, string>) => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  const useTab = (tab: Map<string, string>, search = "") => vi.stubGlobal("window", {
    localStorage: storage(values),
    sessionStorage: storage(tab),
    location: { href: `https://example.com/${search}`, search },
    history: { replaceState: vi.fn() },
  });
  beforeEach(() => {
    values = new Map();
    useTab(new Map());
  });
  it("keeps the previous activity with the seat, without including it in the address", () => {
    saveSession({ code: "ABC234", token: "seat", mode: "participant" });
    clearSession("L2 · 障害診断");
    expect(readSessionHistory()[0]?.lastActivity).toBe("L2 · 障害診断");
    saveSession({ code: "ABC234", token: "faculty", mode: "teacher" });
    clearSession("先生 · 通信実験");
    expect(readSessionHistory().map(s => s.lastActivity)).toEqual(["先生 · 通信実験", "L2 · 障害診断"]);
    expect(window.location.href).not.toContain("L2");
  });

  afterEach(() => vi.unstubAllGlobals());
  it("keeps teacher and participant access available after leaving", () => {
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    clearSession();
    expect(readSession()).toBeNull();
    expect(readSessionHistory()).toEqual([{ code: "ABC234", token: "teacher-private", mode: "teacher" }]);
    saveSession(readSessionHistory()[0]!);
    expect(readSession()?.token).toBe("teacher-private");
  });
  it("deduplicates a room and role while keeping the other role", () => {
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    saveSession({ code: "ABC234", token: "participant-private", mode: "participant" });
    saveSession({ code: "ABC234", token: "participant-private", mode: "participant" });
    expect(readSessionHistory()).toHaveLength(2);
  });
  it("a new shared room link does not silently open the previous room", () => {
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    window.location.search = "?room=XYZ789";
    expect(readSession()).toBeNull();
    expect(readSessionHistory()).toHaveLength(1);
  });
  it("ignores malformed browser history", () => {
    values.set("network-room-lab.session-history.v1", '{"bad":true}');
    expect(readSessionHistory()).toEqual([]);
  });
  it("keeps teacher and participant sessions isolated when two windows reload", () => {
    const teacherTab = new Map<string, string>();
    const participantTab = new Map<string, string>();
    useTab(teacherTab);
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    useTab(participantTab);
    saveSession({ code: "ABC234", token: "participant-private", mode: "participant" });
    useTab(teacherTab);
    expect(readSession()?.token).toBe("teacher-private");
    useTab(participantTab);
    expect(readSession()?.token).toBe("participant-private");
  });
  it("leaving one window does not remove the other window's session", () => {
    const teacherTab = new Map<string, string>();
    const participantTab = new Map<string, string>();
    useTab(teacherTab);
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    useTab(participantTab);
    saveSession({ code: "ABC234", token: "participant-private", mode: "participant" });
    clearSession();
    useTab(teacherTab);
    expect(readSession()?.mode).toBe("teacher");
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    useTab(participantTab);
    expect(readSession()).toBeNull();
  });
  it("migrates a legacy localStorage session into this tab", () => {
    const legacy = { code: "ABC234", token: "legacy-token", mode: "participant" };
    values.set("network-room-lab.session.v1", JSON.stringify(legacy));
    expect(readSession()).toEqual(legacy);
    values.set("network-room-lab.session.v1", JSON.stringify({ code: "ABC234", token: "other-window", mode: "teacher" }));
    expect(readSession()).toEqual(legacy);
  });
  it("uses the matching saved role when a pre-migration teacher URL reloads", () => {
    saveSession({ code: "ABC234", token: "teacher-private", mode: "teacher" });
    saveSession({ code: "ABC234", token: "participant-private", mode: "participant" });
    useTab(new Map(), "?room=ABC234&mode=teacher");
    expect(readSession()?.token).toBe("teacher-private");
  });
});
