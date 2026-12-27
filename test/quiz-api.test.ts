import { SELF, abortAllDurableObjects } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { QUIZ_AREAS, QUIZ_QUESTIONS } from "../src/shared/quiz";
import type { CreateRoomResponse, JoinRoomResponse, RoomSnapshot, SocketServerMessage } from "../src/shared/types";

const jsonHeaders = { "Content-Type": "application/json" };
async function createQuiz(capacity = 34) {
  const response = await SELF.fetch("http://example.com/api/rooms", {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ title: "知識確認テスト", capacity, scenario: "STANDARD_WEB_ACCESS", learningMode: "QUIZ" }),
  });
  expect(response.status).toBe(201);
  return response.json<CreateRoomResponse>();
}
async function join(code: string, name: string, group: number) {
  const response = await SELF.fetch(`http://example.com/api/rooms/${code}/join`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ displayName: name, group }),
  });
  expect(response.status).toBe(201);
  return response.json<JoinRoomResponse>();
}
async function snapshot(code: string, token: string) {
  const response = await SELF.fetch(`http://example.com/api/rooms/${code}/snapshot`, { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status).toBe(200);
  return response.json<RoomSnapshot>();
}
async function action(code: string, token: string, payload: object, version?: number) {
  const currentVersion = version ?? (await snapshot(code, token)).room.version;
  return SELF.fetch(`http://example.com/api/rooms/${code}/actions`, {
    method: "POST", headers: { ...jsonHeaders, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ roomVersion: currentVersion, action: payload }),
  });
}
async function connect(code: string, token: string) {
  const response = await SELF.fetch(`http://example.com/api/rooms/${code}/socket?token=${token}`, { headers: { Upgrade: "websocket" } });
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  const firstSnapshot = new Promise<RoomSnapshot>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("snapshot timeout")), 2000);
    socket.addEventListener("message", function listener(event) {
      const message: SocketServerMessage = JSON.parse(String(event.data));
      if (message.type === "SNAPSHOT") { clearTimeout(timeout); socket.removeEventListener("message", listener); resolve(message.snapshot); }
    });
  });
  socket.accept();
  return { socket, state: await firstSnapshot };
}
async function socketAction(socket: WebSocket, roomVersion: number, action: object) {
  const result = new Promise<SocketServerMessage>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("action response timeout")), 2000);
    socket.addEventListener("message", function listener(event) {
      const message: SocketServerMessage = JSON.parse(String(event.data));
      if (message.type === "ACK" || message.type === "ERROR") {
        clearTimeout(timeout); socket.removeEventListener("message", listener); resolve(message);
      }
    });
  });
  socket.send(JSON.stringify({ type: "ACTION", requestId: crypto.randomUUID(), roomVersion, action }));
  return result;
}

describe("知識確認の公開API", () => {
  it("全員用の部屋を作り、入室時の班を再取得しても保持する", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 7);
    expect(learner.group).toBe(7);
    const restored = await snapshot(room.code, learner.participantToken);
    expect(restored.room.learningMode).toBe("QUIZ");
    expect(restored.room.capacity).toBe(34);
    expect(restored.viewer.group).toBe(7);
    expect(restored.room.quiz.status).toBe("idle");
    expect(restored.room.quiz.questionIds).toEqual(QUIZ_QUESTIONS.map((q) => q.id));
    expect(restored.myQuizAnswers).toEqual([]);
    expect(restored.myQuizScore?.byArea.map((score) => score.area)).toEqual(QUIZ_AREAS.map((area) => area.id));
  });
  it("11班以降の番号でも入室・回答・再接続・班別集計ができる", async () => {
    const room = await createQuiz();
    const a = await join(room.code, "受講者A", 11);
    const b = await join(room.code, "受講者B", 12);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    await action(room.code, a.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 });
    await action(room.code, b.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 1 });
    await abortAllDurableObjects();
    const restored = await connect(room.code, a.participantToken);
    expect(restored.state.viewer.group).toBe(11);
    expect(restored.state.myGroupQuizScore).toMatchObject({ group: 11, participants: 1, answered: 1, correct: 1 });
    expect(restored.state.groupQuizScores.map((score) => [score.group, score.answered, score.correct])).toEqual([[11, 1, 1], [12, 1, 0]]);
    await action(room.code, a.participantToken, { type: "SET_GROUP", group: 12 });
    expect((await snapshot(room.code, a.participantToken)).viewer.group).toBe(12);
    restored.socket.close(1000, "test done");
  });
  it("知識確認は班なしや不正な数値を拒み、安全整数の班番号は丸めず保持する", async () => {
    const room = await createQuiz();
    for (const group of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
      const response = await SELF.fetch(`http://example.com/api/rooms/${room.code}/join`, {
        method: "POST", headers: jsonHeaders, body: JSON.stringify({ displayName: "テスト受講者", group }),
      });
      expect(response.status).toBe(400);
    }
    const learner = await join(room.code, "受講者A", Number.MAX_SAFE_INTEGER);
    expect((await snapshot(room.code, learner.participantToken)).viewer.group).toBe(Number.MAX_SAFE_INTEGER);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 });
    const result = await snapshot(room.code, learner.participantToken);
    expect(result.myQuizAnswers[0]?.group).toBe(Number.MAX_SAFE_INTEGER);
    expect(result.myGroupQuizScore?.group).toBe(Number.MAX_SAFE_INTEGER);
  });
  it("講師が開始し、初回回答と個人集計を再取得でき、再回答では書き換わらない", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 1);
    expect((await action(room.code, room.teacherToken, { type: "START_QUIZ" })).status).toBe(200);
    expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 })).status).toBe(200);
    const first = await snapshot(room.code, learner.participantToken);
    expect(first.myQuizAnswers).toEqual([expect.objectContaining({ questionId: "routing-1", choiceIndex: 0, correct: true, group: 1 })]);
    expect(first.myQuizScore).toMatchObject({ answered: 1, correct: 1 });
    expect(first.myGroupQuizScore).toMatchObject({ participants: 1, answered: 1, correct: 1 });
    expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 1 })).status).toBe(200);
    expect((await snapshot(room.code, learner.participantToken)).myQuizAnswers).toEqual(first.myQuizAnswers);
  });
  it("追加した領域も含め、全領域の回答を個人・班・設問別に集計する", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 1);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const selected = QUIZ_AREAS.map((area) => QUIZ_QUESTIONS.find((question) => question.area === area.id)!);
    expect(selected.every(Boolean)).toBe(true);
    for (const question of selected) {
      expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: question.id, choiceIndex: question.answerIndex })).status).toBe(200);
    }
    const own = await snapshot(room.code, learner.participantToken);
    expect(own.myQuizScore).toMatchObject({ answered: QUIZ_AREAS.length, correct: QUIZ_AREAS.length });
    expect(own.myQuizScore?.byArea).toEqual(QUIZ_AREAS.map((area) => ({ area: area.id, answered: 1, correct: 1 })));
    expect(own.myGroupQuizScore).toMatchObject({ participants: 1, answered: QUIZ_AREAS.length, correct: QUIZ_AREAS.length });
    const teacher = await snapshot(room.code, room.teacherToken);
    expect(teacher.quizQuestionStats?.filter((question) => question.answered > 0)).toHaveLength(QUIZ_AREAS.length);
  });
  it("講師以外は開始・終了・初期化できず、開始前と終了後の回答は残らない", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 1);
    for (const type of ["START_QUIZ", "END_QUIZ", "RESET_QUIZ"]) {
      expect((await action(room.code, learner.participantToken, { type })).status).toBe(403);
    }
    expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 })).status).toBe(409);
    expect((await action(room.code, room.teacherToken, { type: "START_QUIZ" })).status).toBe(200);
    expect((await action(room.code, room.teacherToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 })).status).toBe(403);
    expect((await action(room.code, room.teacherToken, { type: "END_QUIZ" })).status).toBe(200);
    expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 })).status).toBe(409);
    expect((await snapshot(room.code, learner.participantToken)).myQuizAnswers).toEqual([]);
  });
  it("回答時の班で集計し、参加者には他人の個人成績を渡さず、班変更で過去の点数を動かさない", async () => {
    const room = await createQuiz();
    const a = await join(room.code, "受講者A", 1);
    const b = await join(room.code, "受講者B", 1);
    const c = await join(room.code, "受講者C", 2);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const version = (await snapshot(room.code, room.teacherToken)).room.version;
    const responses = await Promise.all([
      action(room.code, a.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 }, version),
      action(room.code, b.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 1 }, version),
      action(room.code, c.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-2", choiceIndex: 1 }, version),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    await action(room.code, a.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-2", choiceIndex: 1 });
    const beforeMove = await snapshot(room.code, a.participantToken);
    expect(beforeMove.myGroupQuizScore).toMatchObject({ group: 1, participants: 2, answered: 3, correct: 2, splitQuestionIds: ["routing-1"] });
    expect(beforeMove.myQuizAnswers).toHaveLength(2);
    expect(beforeMove.quizScoreboard).toBeUndefined();
    expect(beforeMove.quizQuestionStats).toBeUndefined();
    expect(beforeMove.room.latestEvents.filter((e) => e.type === "ANSWER_QUIZ").every((e) => e.actor === "participant" && Object.keys(e.payload).length === 0)).toBe(true);
    await action(room.code, a.participantToken, { type: "SET_GROUP", group: 2 });
    const restored = await snapshot(room.code, a.participantToken);
    expect(restored.viewer.group).toBe(2);
    expect(restored.myQuizAnswers.map((answer) => answer.group)).toEqual([1, 1]);
    expect(restored.groupQuizScores.find((s) => s.group === 1)).toMatchObject({ participants: 2, answered: 3, correct: 2 });
    const teacher = await snapshot(room.code, room.teacherToken);
    expect(teacher.quizScoreboard).toHaveLength(3);
    expect(teacher.quizQuestionStats?.find((s) => s.questionId === "routing-1")).toMatchObject({ answered: 2, correct: 1, choiceCounts: [1, 1, 0, 0] });
  });
  it("WebSocketを再接続し、オブジェクトが再起動しても初回回答と班の得点を復元する", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 3);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const initial = await connect(room.code, learner.participantToken);
    expect(initial.state.myQuizAnswers).toEqual([]);
    await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 });
    initial.socket.close(1000, "test reconnect");
    await abortAllDurableObjects();
    const restored = await connect(room.code, learner.participantToken);
    expect(restored.state.viewer.group).toBe(3);
    expect(restored.state.myQuizAnswers).toHaveLength(1);
    expect(restored.state.myQuizScore).toMatchObject({ answered: 1, correct: 1 });
    expect(restored.state.myGroupQuizScore).toMatchObject({ participants: 1, answered: 1, correct: 1 });
    restored.socket.close(1000, "test done");
  });
  it("WebSocketでも講師専用操作を拒み、不正な回答を保存しない", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 1);
    const connected = await connect(room.code, learner.participantToken);
    for (const type of ["START_QUIZ", "END_QUIZ", "RESET_QUIZ"]) {
      expect(await socketAction(connected.socket, connected.state.room.version, { type })).toMatchObject({ type: "ERROR", message: expect.stringContaining("講師だけ") });
    }
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const version = (await snapshot(room.code, learner.participantToken)).room.version;
    for (const invalid of [
      { questionId: "unknown", choiceIndex: 0 },
      { questionId: "routing-1", choiceIndex: -1 },
      { questionId: "routing-1", choiceIndex: 99 },
      { questionId: "routing-1", choiceIndex: 0.5 },
    ]) {
      expect(await socketAction(connected.socket, version, { type: "ANSWER_QUIZ", ...invalid })).toMatchObject({ type: "ERROR" });
    }
    expect((await snapshot(room.code, learner.participantToken)).myQuizAnswers).toEqual([]);
    expect(await socketAction(connected.socket, version, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 })).toMatchObject({ type: "ACK" });
    expect((await snapshot(room.code, learner.participantToken)).myQuizAnswers).toHaveLength(1);
    connected.socket.close(1000, "test done");
  });
  it("講師が初期化すると回答を消し、前の実施回から遅れて届いた回答を拒む", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 1);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const oldVersion = (await snapshot(room.code, learner.participantToken)).room.version;
    await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 });
    expect((await action(room.code, room.teacherToken, { type: "RESET_QUIZ" })).status).toBe(200);
    expect((await snapshot(room.code, learner.participantToken)).myQuizAnswers).toEqual([]);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    expect((await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 }, oldVersion)).status).toBe(409);
    expect((await snapshot(room.code, learner.participantToken)).myQuizScore).toMatchObject({ answered: 0, correct: 0 });
  });
  it("別の部屋のトークンでは回答・閲覧・書き出しができない", async () => {
    const first = await createQuiz();
    const second = await createQuiz();
    const learner = await join(first.code, "受講者A", 1);
    for (const route of ["snapshot", "events", "export?format=json"]) {
      const response = await SELF.fetch(`http://example.com/api/rooms/${second.code}/${route}`, { headers: { Authorization: `Bearer ${learner.participantToken}` } });
      expect(response.status).toBe(401);
    }
    expect((await action(second.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 }, 1)).status).toBe(401);
    const exportResponse = await SELF.fetch(`http://example.com/api/rooms/${first.code}/export`, { headers: { Authorization: `Bearer ${learner.participantToken}` } });
    expect(exportResponse.status).toBe(403);
  });
  it("講師のCSV書き出しに確定回答と回答時の班を残す", async () => {
    const room = await createQuiz();
    const learner = await join(room.code, "受講者A", 4);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    await action(room.code, learner.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 });
    const response = await SELF.fetch(`http://example.com/api/rooms/${room.code}/export`, { headers: { Authorization: `Bearer ${room.teacherToken}` } });
    expect(response.status).toBe(200);
    const csv = await response.text();
    expect(csv).toContain('"participantId","groupAtAnswer","questionId","choiceIndex","correct","answeredAt"');
    expect(csv).toContain(`"${learner.participantId}","4","routing-1","0","1"`);
  });
  it("34人が同じ部屋へ同時入室して7班を保ち、同時回答で人数と延べ回答数を取り違えない", async () => {
    const room = await createQuiz();
    const learners = await Promise.all(Array.from({ length: 34 }, (_, i) => join(room.code, `テスト受講者${i + 1}`, Math.floor(i / 5) + 1)));
    const before = await snapshot(room.code, room.teacherToken);
    expect(before.room.participants).toHaveLength(34);
    expect(before.room.teacherMessage).toContain("知識確認");
    expect(before.room.participants.filter((p) => p.group === 7)).toHaveLength(4);
    const overflow = await SELF.fetch(`http://example.com/api/rooms/${room.code}/join`, { method: "POST", headers: jsonHeaders, body: JSON.stringify({ displayName: "定員を超えた人", group: 7 }) });
    expect(overflow.status).toBe(409);
    await action(room.code, room.teacherToken, { type: "START_QUIZ" });
    const version = (await snapshot(room.code, room.teacherToken)).room.version;
    const answers = await Promise.all(learners.map((p) => action(room.code, p.participantToken, { type: "ANSWER_QUIZ", questionId: "routing-1", choiceIndex: 0 }, version)));
    expect(answers.every((r) => r.status === 200)).toBe(true);
    const after = await snapshot(room.code, room.teacherToken);
    expect(after.quizScoreboard).toHaveLength(34);
    expect(after.groupQuizScores.map((s) => [s.group, s.participants, s.answered, s.correct])).toEqual([
      [1, 5, 5, 5], [2, 5, 5, 5], [3, 5, 5, 5], [4, 5, 5, 5], [5, 5, 5, 5], [6, 5, 5, 5], [7, 4, 4, 4],
    ]);
  });
});
