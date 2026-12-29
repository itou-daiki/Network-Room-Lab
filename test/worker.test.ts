import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import type {
  CreateRoomResponse,
  JoinRoomResponse,
  RoomSnapshot,
} from "../src/shared/types";
import { DEFAULT_TARGET_URL } from "../src/shared/learningTarget";

async function createTestRoom(capacity = 6, targetUrl = DEFAULT_TARGET_URL) {
  const response = await SELF.fetch("http://example.com/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "統合テスト授業",
      capacity,
      scenario: "STANDARD_WEB_ACCESS",
      learningMode: "CLASSROOM",
      targetUrl,
    }),
  });
  expect(response.status).toBe(201);
  return response.json<CreateRoomResponse>();
}

async function createSoloRoom() {
  const response = await SELF.fetch("http://example.com/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "ひとり学習テスト",
      capacity: 1,
      scenario: "STANDARD_WEB_ACCESS",
      learningMode: "SOLO",
      targetUrl: DEFAULT_TARGET_URL,
      displayName: "ひとり学習者",
    }),
  });
  expect(response.status).toBe(201);
  return response.json<CreateRoomResponse>();
}

async function join(code: string, displayName: string) {
  const response = await SELF.fetch(`http://example.com/api/rooms/${code}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName }),
  });
  expect(response.status).toBe(201);
  return response.json<JoinRoomResponse>();
}

async function snapshot(code: string, token: string) {
  const response = await SELF.fetch(`http://example.com/api/rooms/${code}/snapshot`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return response.json<RoomSnapshot>();
}

async function action(code: string, token: string, roomVersion: number, payload: object) {
  return SELF.fetch(`http://example.com/api/rooms/${code}/actions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ roomVersion, action: payload }),
  });
}

describe("Network Room API", () => {
  it("does not advance a broken path or unlock the diagnosis before a probe", async () => {
    const { code, teacherToken } = await createTestRoom(2);
    const pc = await join(code, "確認係");
    await action(code, teacherToken, 2, { type: "CHANGE_PHASE", phase: "TOPOLOGY" });
    await action(code, teacherToken, 3, { type: "TOGGLE_LINK", linkId: "pc-ap" });
    await action(code, teacherToken, 4, { type: "CHANGE_PHASE", phase: "PROTOCOL" });
    expect((await action(code, pc.participantToken, 5, { type: "ADVANCE_PROTOCOL", decision: "送信" })).status).toBe(409);
    expect((await snapshot(code, pc.participantToken)).room.protocolIndex).toBe(0);
    await action(code, teacherToken, 5, { type: "TOGGLE_LINK", linkId: "pc-ap" });
    expect((await action(code, pc.participantToken, 6, { type: "ADVANCE_PROTOCOL", decision: "再送" })).status).toBe(200);
    await action(code, teacherToken, 7, { type: "CHANGE_PHASE", phase: "DIAGNOSIS" });
    expect((await action(code, pc.participantToken, 8, {
      type: "SUBMIT_EXPLANATION", phase: "DIAGNOSIS", text: "確認結果がまだありません。",
    })).status).toBe(409);
  });

  it("keeps the current turn when four roles arrive late and resets only once on a replay", async () => {
    const { code, teacherToken } = await createTestRoom();
    const members = [await join(code, "端末"), await join(code, "無線")];
    const phase = await action(code, teacherToken, 3, { type: "CHANGE_PHASE", phase: "PROTOCOL" });
    expect(phase.status).toBe(200);
    const step = (member: JoinRoomResponse, version: number) => action(code, member.participantToken, version, {
      type: "ADVANCE_PROTOCOL", decision: "次の通信の操作を選んだ。",
    });
    expect((await step(members[0]!, 4)).status).toBe(200);
    expect((await step(members[1]!, 5)).status).toBe(200);
    for (const name of ["スイッチ", "出口", "名前", "ページ"]) members.push(await join(code, name));
    const late = await snapshot(code, members[2]!.participantToken);
    expect(late.room.protocolIndex).toBe(2);
    expect(late.viewer.role).toBe("L2_SWITCH");
    expect((await step(members[1]!, 6)).status).toBe(409);
    expect((await step(members[1]!, 10)).status).toBe(403);
    let version = 10;
    for (const index of [2, 3, 4, 3, 2, 0, 3, 5, 5, 0, 0, 5, 3, 2, 0]) {
      expect((await step(members[index]!, version++)).status).toBe(200);
    }
    expect((await snapshot(code, teacherToken)).room.protocolIndex).toBe(17);
    const replay = () => action(code, teacherToken, version, { type: "RESET_PROTOCOL" });
    expect((await Promise.all([replay(), replay()])).map(r => r.status).sort()).toEqual([200, 409]);
    const after = await snapshot(code, teacherToken);
    expect(after.room.protocolIndex).toBe(0);
    expect(after.room.participants.map(p => p.role).sort()).toEqual(members.map(p => p.role).sort());
  }, 90000);

  it("shows observations for the same attempt, saves independent diagnoses, and starts clean after repair", async () => {
    const { code, teacherToken } = await createTestRoom();
    const pc = await join(code, "端末");
    const ap = await join(code, "中継");
    const teacher = async (payload: object) =>
      action(code, teacherToken, (await snapshot(code, teacherToken)).room.version, payload);
    const run = (member: JoinRoomResponse, version: number, tool: string, target: string) =>
      action(code, member.participantToken, version, { type: "RUN_DIAGNOSTIC", tool, target });
    await teacher({ type: "CHANGE_PHASE", phase: "PROTOCOL" });
    await run(pc, 4, "PING", "192.168.10.1");
    await teacher({ type: "CHANGE_PHASE", phase: "DIAGNOSIS" });
    await teacher({ type: "INJECT_FAULT", faultType: "DNS_DOWN" });
    const initial = await snapshot(code, pc.participantToken);
    expect(initial.room.diagnostics).toEqual([]);
    const [lookup, ping] = await Promise.all([
      run(pc, initial.room.version, "NSLOOKUP", initial.room.learningTarget.hostname),
      run(ap, initial.room.version, "PING", initial.room.learningTarget.primaryIpv4),
    ]);
    expect([lookup.status, ping.status]).toEqual([200, 200]);
    const result = (await lookup.json<{ diagnostic: import("../src/shared/types").DiagnosticResult }>()).diagnostic;
    expect(result.success).toBe(false);
    expect(result.inference).toBe("");
    expect(result.observations?.CLIENT_PC).toContain("時間切れ");
    expect(result.observations?.ACCESS_POINT).toBeUndefined();
    const apState = await snapshot(code, ap.participantToken);
    const seen = apState.room.diagnostics.find(d => d.id === result.id)!;
    expect(seen.observations?.ACCESS_POINT).toContain("有線");
    expect(seen.observations?.CLIENT_PC).toBeUndefined();
    expect(seen.observations?.DNS_SERVER).toContain("応答");
    expect(seen.inference).toBe("");
    const write = (member: JoinRoomResponse) => action(code, member.participantToken, apState.room.version, {
      type: "SUBMIT_EXPLANATION", phase: "DIAGNOSIS", diagnosticId: result.id, text: "IP宛ての返事と名前宛ての時間切れを比べた。",
    });
    expect((await write(pc)).status).toBe(200);
    expect((await snapshot(code, ap.participantToken)).explanations).toHaveLength(0);
    expect((await write(ap)).status).toBe(200);
    expect((await snapshot(code, ap.participantToken)).explanations).toHaveLength(2);
    await teacher({ type: "CLEAR_FAULT" });
    const repaired = await snapshot(code, pc.participantToken);
    expect(repaired.room.diagnostics).toHaveLength(0);
    expect(repaired.explanations).toHaveLength(0);
    expect((await run(pc, apState.room.version, "NSLOOKUP", initial.room.learningTarget.hostname)).status).toBe(409);
    const retry = await run(pc, repaired.room.version, "NSLOOKUP", initial.room.learningTarget.hostname);
    expect((await retry.json<{ diagnostic: {success: boolean} }>()).diagnostic.success).toBe(true);
  });

  it("keeps the selected probe with the report, including late reports during reflection", async () => {
    const { code, teacherToken } = await createTestRoom();
    const pc = await join(code, "調査係");
    const ap = await join(code, "中継係");
    const submit = (participantToken: string, version: number, diagnosticId?: string) =>
      action(code, participantToken, version, {
        type: "SUBMIT_EXPLANATION", phase: "DIAGNOSIS", diagnosticId, text: "転送先まで届いたか記録だけでは決められない。",
      });
    await action(code, teacherToken, 3, { type: "CHANGE_PHASE", phase: "DIAGNOSIS" });
    const probe = (v: number) => action(code, pc.participantToken, v, { type: "RUN_DIAGNOSTIC", tool: "PING", target: "192.168.10.1" });
    await probe(4);
    const first = (await snapshot(code, ap.participantToken)).room.diagnostics[0]!;
    await probe(5);
    expect((await submit(pc.participantToken, 5, first.id)).status).toBe(200);
    const evidence = { id: first.id, investigation: 1, attempt: 1, tool: "PING", target: "192.168.10.1" };
    expect((await snapshot(code, teacherToken)).explanations[0]?.evidence).toEqual(evidence);
    expect((await submit(ap.participantToken, 7)).status).toBe(409);
    await action(code, teacherToken, 7, { type: "INJECT_FAULT", faultType: "BAD_GATEWAY" });
    await probe(8);
    const next = await snapshot(code, pc.participantToken);
    expect(next.room.diagnostics[0]).toMatchObject({ investigation: 2, attempt: 1, inference: "" });
    expect(next.explanations).toHaveLength(0);
    expect((await submit(pc.participantToken, 9, first.id)).status).toBe(409);
    const id = next.room.diagnostics[0]!.id;
    expect((await submit(ap.participantToken, 9, id)).status).toBe(200);
    await action(code, teacherToken, 10, { type: "CHANGE_PHASE", phase: "REFLECTION" });
    const late = await snapshot(code, pc.participantToken);
    expect(late.explanations).toEqual([]);
    expect(late.room.diagnostics[0]!.inference).toBe("");
    expect(late.room.diagnostics[0]!.observations?.ACCESS_POINT).toBeUndefined();
    expect((await submit(pc.participantToken, 11, id)).status).toBe(200);
    const after = await snapshot(code, pc.participantToken);
    expect(after.explanations).toHaveLength(2);
    expect(after.room.diagnostics[0]!.observations?.ACCESS_POINT).toContain("有線");
    expect(after.room.diagnostics[0]!.inference).not.toBe("");
    const exported = await SELF.fetch(`http://example.com/api/rooms/${code}/export`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    expect(await exported.text()).toContain(`"2","1","PING","${id}"`);
  });

  it("does not explain the cause in the unsubmitted caller's terminal or accept evicted evidence", async () => {
    const { code, teacherToken } = await createTestRoom();
    const { participantToken } = await join(code, "記録担当");
    await action(code, teacherToken, 2, { type: "CHANGE_PHASE", phase: "DIAGNOSIS" });
    await action(code, teacherToken, 3, { type: "INJECT_FAULT", faultType: "ROUTE_MISSING" });
    const run = (version: number) => action(code, participantToken, version, {
      type: "RUN_DIAGNOSTIC", tool: "TRACEROUTE", target: "93.184.216.34",
    });
    const first = (await (await run(4)).json<{ diagnostic: { id: string; output: string[] } }>()).diagnostic;
    expect(first.output.join(" ")).not.toContain("no matching route");
    expect(first.output.join(" ")).toContain("192.168.10.1");
    for (let version = 5; version <= 16; version++) expect((await run(version)).status).toBe(200);
    const stale = await action(code, participantToken, 17, {
      type: "SUBMIT_EXPLANATION", phase: "DIAGNOSIS", diagnosticId: first.id, text: "同じ宛先をもう一度確認した。",
    });
    expect(stale.status).toBe(409);
    const state = await snapshot(code, participantToken);
    expect(state.explanations).toEqual([]);
    expect(state.room.diagnostics.at(-1)?.inference).toBe("");
  }, 90000);

  it("allows a connected classmate to cover a disconnected role until it reconnects, without skipping steps", async () => {
    const { code, teacherToken } = await createTestRoom();
    const pc = await join(code, "端末");
    const ap = await join(code, "中継");
    await action(code, teacherToken, 3, { type: "CHANGE_PHASE", phase: "PROTOCOL" });
    const connect = async (member: JoinRoomResponse) => {
      const response = await SELF.fetch(`http://example.com/api/rooms/${code}/socket?token=${member.participantToken}`, { headers: { Upgrade: "websocket" } });
      const socket = response.webSocket!;
      socket.accept();
      return socket;
    };
    const first = await connect(pc);
    const advance = (version: number) => action(code, pc.participantToken, version, { type: "ADVANCE_PROTOCOL", decision: "次の機器へ渡す" });
    expect((await advance(4)).status).toBe(200);
    const second = await connect(ap);
    expect((await advance(5)).status).toBe(403);
    second.close(1000);
    await expect.poll(async () => (await snapshot(code, teacherToken)).room.participants.find(p => p.id === ap.participantId)?.connectionState).toBe("offline");
    const race = await Promise.all([advance(5), advance(5)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    const resumed = await connect(ap);
    const current = await snapshot(code, ap.participantToken);
    expect(current.viewer.role).toBe("ACCESS_POINT");
    expect(current.room.protocolIndex).toBe(2);
    first.close(1000);
    resumed.close(1000);
  });

  it("replays a lost join response even at capacity, and swaps occupied roles without duplicates", async () => {
    const { code, teacherToken } = await createTestRoom(2);
    const retry = () => SELF.fetch(`http://example.com/api/rooms/${code}/join`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "同じ表示名", joinKey: "a".repeat(64) }),
    });
    const both = await Promise.all([retry(), retry()]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    const pc = await both[0]!.json<JoinRoomResponse>();
    expect(await both[1]!.json()).toEqual(pc);
    const ap = await join(code, "同じ表示名");
    expect(ap.role).toBe("ACCESS_POINT");
    expect((await action(code, teacherToken, 3, { type: "ASSIGN_ROLE", participantId: ap.participantId, role: "CLIENT_PC" })).status).toBe(200);
    expect(await (await retry()).json()).toEqual({ ...pc, role: "ACCESS_POINT" });
    const state = await snapshot(code, teacherToken);
    expect(state.room.participants).toHaveLength(2);
    expect(state.room.participants.find(p => p.id === ap.participantId)?.role).toBe("CLIENT_PC");
    expect(state.room.version).toBe(4);
    expect(JSON.stringify(state)).not.toContain("a".repeat(64));
  });

  it("keeps each role's explanation through a swap and edits only that role", async () => {
    const {code, teacherToken} = await createTestRoom();
    const pc = await join(code, "星");
    await join(code, "月");
    const submit = (version: number, role: string, text: string) => action(code, pc.participantToken, version, {
      type: "SUBMIT_EXPLANATION", phase: "ROLES", role, text,
    });
    await action(code, teacherToken, 3, { type: "CHANGE_PHASE", phase: "ROLES" });
    expect((await submit(4, "CLIENT_PC", "出口に渡すための宛先を調べた。")).status).toBe(200);
    await action(code, teacherToken, 5, { type: "ASSIGN_ROLE", participantId: pc.participantId, role: "ACCESS_POINT" });
    expect((await submit(6, "CLIENT_PC", "交代前の担当から遅れて提出した。")).status).toBe(409);
    expect((await submit(6, "ACCESS_POINT", "無線から有線に載せ替えた。")).status).toBe(200);
    expect((await submit(7, "ACCESS_POINT", "無線から有線へ宛先を変えずに転送した。")).status).toBe(200);
    const {explanations} = await snapshot(code, teacherToken);
    expect(explanations).toHaveLength(2);
    expect(explanations).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "CLIENT_PC", text: expect.stringContaining("出口") }),
      expect.objectContaining({ role: "ACCESS_POINT", text: expect.stringContaining("変えずに") }),
    ]));
  });

  it("starts a clean protocol run without losing earlier explanations from the export", async () => {
    const {code, teacherToken} = await createTestRoom();
    const pc = await join(code, "星");
    await action(code, teacherToken, 2, { type: "CHANGE_PHASE", phase: "PROTOCOL" });
    await action(code, pc.participantToken, 3, { type: "ADVANCE_PROTOCOL", decision: "ARP" });
    const share = { type: "SUBMIT_EXPLANATION", phase: "PROTOCOL", text: "前の実験では名前から住所を調べた。" };
    expect((await action(code, pc.participantToken, 4, share)).status).toBe(200);
    await action(code, teacherToken, 5, { type: "RESET_PROTOCOL" });
    const after = await snapshot(code, pc.participantToken);
    expect(after.room).toMatchObject({ protocolIndex: 0, protocolRun: 2 });
    expect(after.explanations).toHaveLength(0);
    expect((await action(code, pc.participantToken, 5, share)).status).toBe(409);
    expect((await action(code, pc.participantToken, 6, {...share, text: "今の実験では相手の住所を直接指定した。"})).status).toBe(200);
    const exported = await SELF.fetch(`http://example.com/api/rooms/${code}/export?format=json`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    expect((await exported.json<RoomSnapshot>()).explanations.map(e => e.protocolRun)).toEqual([1, 2]);
  });

  it("accepts concurrent role explanations but rejects a stale overwrite and an old phase", async () => {
    const { code, teacherToken } = await createTestRoom();
    const classmates = await Promise.all(["端末", "中継"].map((name) => join(code, name)));
    const change = (phase: string, version: number) => action(code, teacherToken, version, { type: "CHANGE_PHASE", phase });
    await change("ROLES", 3);
    const submit = (participant: JoinRoomResponse, version: number) =>
      action(code, participant.participantToken, version, {
        type: "SUBMIT_EXPLANATION", phase: "ROLES", text: "受け取った情報を確認して次へ渡した。",
      });
    const responses = await Promise.all(classmates.map((member) => submit(member, 4)));
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect((await snapshot(code, teacherToken)).explanations).toHaveLength(2);
    expect((await submit(classmates[0]!, 4)).status).toBe(409);
    await change("TOPOLOGY", 6);
    expect((await submit(classmates[0]!, 7)).status).toBe(403);
  });

  it("stores the teacher-selected URL and the public DNS A-record response", async () => {
    const room = await createTestRoom(4, "https://example.com/network/lesson?unit=1#start");
    const state = await snapshot(room.code, room.teacherToken);

    expect(room.learningTarget.hostname).toBe("example.com");
    expect(room.learningTarget.ipv4Addresses.length).toBeGreaterThan(0);
    expect(state.room.learningTarget.url).toBe("https://example.com/network/lesson?unit=1#start");
    expect(state.room.learningTarget.hostname).toBe("example.com");
    expect(state.room.learningTarget.requestTarget).toBe("/network/lesson?unit=1");
    expect(state.room.learningTarget.resolver).toContain("Cloudflare 1.1.1.1");
    expect(state.room.learningTarget.ipv4Addresses.length).toBeGreaterThan(0);
    expect(state.room.learningTarget.primaryIpv4).toMatch(/^\d{1,3}(?:\.\d{1,3}){3}$/);
    expect(state.room.learningTarget.primaryIpv4).not.toBe("203.0.113.80");
    expect(state.room.devices.find((device) => device.id === "web")?.address).toBe(state.room.learningTarget.primaryIpv4);
  });

  it("rejects malformed JSON and solo rooms with extra places", async () => {
    for (const body of ["{", JSON.stringify({
      title: "個人演習", capacity: 2, scenario: "STANDARD_WEB_ACCESS",
      learningMode: "SOLO", displayName: "A班", targetUrl: DEFAULT_TARGET_URL,
    })]) {
      const result = await SELF.fetch("http://example.com/api/rooms", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
      });
      expect(result.status).toBe(400);
    }
  });

  it("accepts 2 to 6 learners per classroom room and rejects larger groups", async () => {
    const room = await createTestRoom(2);
    await join(room.code, "1人目");
    await join(room.code, "2人目");

    const fullResponse = await SELF.fetch(`http://example.com/api/rooms/${room.code}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "3人目" }),
    });
    expect(fullResponse.status).toBe(409);

    const tooLargeResponse = await SELF.fetch("http://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "定員超過テスト",
        capacity: 7,
        scenario: "STANDARD_WEB_ACCESS",
        learningMode: "CLASSROOM",
      }),
    });
    expect(tooLargeResponse.status).toBe(400);
  });

  it("lets a small group share an unassigned device role without bypassing assigned roles", async () => {
    const room = await createTestRoom(2);
    const pc = await join(room.code, "PC担当");
    const accessPoint = await join(room.code, "AP担当");
    let state = await snapshot(room.code, room.teacherToken);

    let response = await action(room.code, room.teacherToken, state.room.version, {
      type: "CHANGE_PHASE",
      phase: "PROTOCOL",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, accessPoint.participantToken);
    response = await action(room.code, accessPoint.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "PC担当がいる段階を代わりに進めようとしました。",
    });
    expect(response.status).toBe(403);

    state = await snapshot(room.code, pc.participantToken);
    response = await action(room.code, pc.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "PC担当としてARPの操作を進めます。",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, pc.participantToken);
    response = await action(room.code, pc.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "AP担当がいる段階を代わりに進めようとしました。",
    });
    expect(response.status).toBe(403);

    state = await snapshot(room.code, accessPoint.participantToken);
    response = await action(room.code, accessPoint.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "AP担当として有線LANへ渡します。",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, pc.participantToken);
    response = await action(room.code, pc.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "担当者がいないL2スイッチ役を班で進めます。",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, pc.participantToken);
    expect(state.room.protocolIndex).toBe(3);
  });

  it("shares a learner explanation with the other room participants", async () => {
    const room = await createTestRoom();
    const first = await join(room.code, "説明した人");
    const second = await join(room.code, "読んだ人");
    let state = await snapshot(room.code, room.teacherToken);

    let response = await action(room.code, room.teacherToken, state.room.version, {
      type: "CHANGE_PHASE",
      phase: "ADDRESSING",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, first.participantToken);
    response = await action(room.code, first.participantToken, state.room.version, {
      type: "SUBMIT_EXPLANATION",
      phase: "ADDRESSING",
      text: "IP設定を確認すると、通信前の間違いを切り分けられると分かりました。",
    });
    expect(response.status).toBe(200);

    const sharedState = await snapshot(room.code, second.participantToken);
    expect(sharedState.explanations).toEqual([
      expect.objectContaining({
        displayName: "説明した人",
        phase: "ADDRESSING",
        text: "IP設定を確認すると、通信前の間違いを切り分けられると分かりました。",
      }),
    ]);
  });

  it("lets a solo learner disconnect a link and verify the result with ping", async () => {
    const room = await createSoloRoom();
    const token = room.participantToken!;
    let state = await snapshot(room.code, token);

    let response = await action(room.code, token, state.room.version, { type: "CHANGE_PHASE", phase: "TOPOLOGY" });
    expect(response.status).toBe(200);
    state = await snapshot(room.code, token);

    response = await action(room.code, token, state.room.version, { type: "TOGGLE_LINK", linkId: "ap-switch" });
    expect(response.status).toBe(200);
    state = await snapshot(room.code, token);

    response = await action(room.code, token, state.room.version, { type: "RUN_DIAGNOSTIC", tool: "PING", target: "192.168.10.1" });
    expect(response.status).toBe(200);
    state = await snapshot(room.code, token);
    expect(state.room.diagnostics.at(-1)?.success).toBe(false);
    expect(state.room.diagnostics.at(-1)?.output.join(" ")).toContain("ap-switch");
  });

  it("lets one learner operate every role and progress at their own pace", async () => {
    const room = await createSoloRoom();
    expect(room.participantToken).toBeTruthy();
    const token = room.participantToken!;

    let state = await snapshot(room.code, token);
    expect(state.room.learningMode).toBe("SOLO");
    expect(state.room.phase).toBe("ROLES");
    expect(state.room.capacity).toBe(1);
    expect(state.room.participants).toHaveLength(1);

    let response = await action(room.code, token, state.room.version, {
      type: "CHANGE_PHASE",
      phase: "PROTOCOL",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, token);
    response = await action(room.code, token, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "PCとしてゲートウェイのMACアドレスを確認します。",
    });
    expect(response.status).toBe(200);

    state = await snapshot(room.code, token);
    response = await action(room.code, token, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "次は無線APとして有線LANへ橋渡しします。",
    });
    expect(response.status).toBe(200);
    state = await snapshot(room.code, token);
    expect(state.room.protocolIndex).toBe(2);

    response = await action(room.code, token, state.room.version, {
      type: "CHANGE_PHASE",
      phase: "DIAGNOSIS",
    });
    expect(response.status).toBe(200);
    state = await snapshot(room.code, token);
    expect(state.room.activeFaults).toEqual([]);
    expect(state.room.observedSymptoms).toHaveLength(1);
  });

  it("creates a room and assigns the six network roles in order", async () => {
    const room = await createTestRoom();
    const names = ["PC担当", "AP担当", "L2担当", "Router担当", "DNS担当", "Web担当"];
    const joins = [];
    for (const name of names) joins.push(await join(room.code, name));

    expect(joins.map((item) => item.role)).toEqual([
      "CLIENT_PC",
      "ACCESS_POINT",
      "L2_SWITCH",
      "ROUTER",
      "DNS_SERVER",
      "WEB_SERVER",
    ]);

    const state = await snapshot(room.code, room.teacherToken);
    expect(state.viewer.kind).toBe("teacher");
    expect(state.room.participants).toHaveLength(6);
    expect(state.room.latestEvents.at(-1)?.type).toBe("JOIN_ROOM");
  });

  it("enforces phase and role permissions for protocol progression", async () => {
    const room = await createTestRoom();
    const participant = await join(room.code, "PC担当");
    let state = await snapshot(room.code, room.teacherToken);

    const phaseResponse = await action(room.code, room.teacherToken, state.room.version, {
      type: "CHANGE_PHASE",
      phase: "PROTOCOL",
    });
    expect(phaseResponse.status).toBe(200);

    state = await snapshot(room.code, participant.participantToken);
    const advanceResponse = await action(room.code, participant.participantToken, state.room.version, {
      type: "ADVANCE_PROTOCOL",
      decision: "外部宛てなので、まずゲートウェイのMACアドレスをARPで問い合わせます。",
    });
    expect(advanceResponse.status).toBe(200);

    const after = await snapshot(room.code, participant.participantToken);
    expect(after.room.protocolIndex).toBe(1);
    expect(after.room.latestEvents.at(-1)?.type).toBe("CREATE_PACKET");
  });

  it("hides fault identities from learners while preserving observable symptoms", async () => {
    const room = await createTestRoom();
    const participant = await join(room.code, "診断担当");
    let teacherState = await snapshot(room.code, room.teacherToken);

    let response = await action(room.code, room.teacherToken, teacherState.room.version, {
      type: "CHANGE_PHASE",
      phase: "DIAGNOSIS",
    });
    expect(response.status).toBe(200);
    teacherState = await snapshot(room.code, room.teacherToken);

    response = await action(room.code, room.teacherToken, teacherState.room.version, {
      type: "INJECT_FAULT",
      faultType: "DNS_DOWN",
    });
    expect(response.status).toBe(200);

    const learnerState = await snapshot(room.code, participant.participantToken);
    expect(learnerState.room.activeFaults).toEqual([]);
    expect(JSON.stringify(learnerState.room.latestEvents)).not.toContain("DNS_DOWN");
    const getHistory = async (token: string) => {
      const result = await SELF.fetch(`http://example.com/api/rooms/${room.code}/events`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(result.status).toBe(200);
      return result.text();
    };
    expect(await getHistory(participant.participantToken)).not.toContain("DNS_DOWN");
    expect(await getHistory(room.teacherToken)).toContain("DNS_DOWN");
    expect(learnerState.room.observedSymptoms).toEqual(["ページが開きません。"]);
    expect(learnerState.room.observedSymptoms).not.toEqual((await snapshot(room.code, room.teacherToken)).room.observedSymptoms);
  });

  it("rejects invalid bearer tokens", async () => {
    const room = await createTestRoom();
    const response = await SELF.fetch(`http://example.com/api/rooms/${room.code}/snapshot`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    expect(response.status).toBe(401);
  });
});
