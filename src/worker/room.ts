import { actionEnvelopeSchema } from "./actions";
import { timingSafeEqual } from "node:crypto";

import { DurableObject } from "cloudflare:workers";

import { canOperate, LINK_ROLES, MAX_CLASSROOM_GROUP_SIZE, MIN_CLASSROOM_GROUP_SIZE } from "../shared/classroom";
import { unavailableLegacyTarget } from "../shared/learningTarget";
import { faultDetails, protocolReady, simulateDiagnostic, validateInterfaceConfig } from "../shared/network";
import { defaultQuizState, isValidGroupNumber, findQuestion, participantScore, groupScore, allGroupScores, QUIZ_QUESTIONS, type QuizState, type QuizAnswer } from "../shared/quiz";
import {
  DEFAULT_LINKS,
  DEVICES,
  PHASE_INDEX,
  ROLE_DEFINITIONS,
  devicesForTarget,
  phaseDefinition,
  protocolStepsForTarget,
  roleDefinition,
} from "../shared/scenario";
import type {
  ActionEnvelope,
  ActiveFault,
  ClientAction,
  DiagnosticEvidence,
  DiagnosticResult,
  FaultType,
  JsonValue,
  LearningTarget,
  LearningMode,
  ParticipantPublic,
  ReflectionResponse,
  RoleId,
  RoomEvent,
  RoomExportData,
  RoomPhase,
  RoomPublicState,
  RoomSnapshot,
  SharedExplanation,
  SocketClientMessage,
  SocketServerMessage,
  TopologyLink,
  ViewerContext,
} from "../shared/types";

interface StoredRoom {
  code: string;
  title: string;
  learningMode: LearningMode;
  phase: RoomPhase;
  scenario: "STANDARD_WEB_ACCESS";
  status: "waiting" | "active" | "completed";
  version: number;
  capacity: number;
  createdAt: string;
  expiresAt: string;
  teacherTokenHash: string;
  teacherMessage: string;
  learningTarget: LearningTarget;
  links: TopologyLink[];
  interfaceConfig: {
    address: string;
    prefix: number;
    gateway: string;
    dns: string;
  };
  protocolIndex: number;
  protocolRun?: number;
  diagnosisRound?: number;
  investigation?: number;
  diagnosisEvidence?: Record<string, DiagnosticEvidence>;
  reportedBy?: string[]; // Legacy rooms predate evidence references.
  configured?: boolean;
  activeFaults: ActiveFault[];
  diagnostics: DiagnosticResult[];
  quiz: QuizState;
}

interface ParticipantRow {
  [key: string]: SqlStorageValue;
  id: string;
  display_name: string;
  role: RoleId;
  group_number: number;
  token_hash: string;
  connection_state: "online" | "offline";
  joined_at: string;
  last_seen_at: string;
}

interface EventRow {
  [key: string]: SqlStorageValue;
  id: number;
  room_version: number;
  type: string;
  actor: string;
  summary: string;
  payload_json: string;
  created_at: string;
}

interface ReflectionRow {
  [key: string]: SqlStorageValue;
  participant_id: string;
  prompt_id: string;
  response: string;
  submitted_at: string;
}

interface ExplanationRow {
  [key: string]: SqlStorageValue;
  participant_id: string;
  display_name: string;
  phase: string;
  text: string;
  submitted_at: string;
}

interface SocketAttachment {
  viewer: ViewerContext;
  connectedAt: string;
}

interface JoinResult {
  code: string;
  participantId: string;
  participantToken: string;
  role: RoleId;
  group: number;
}

interface InitInput {
  code: string;
  title: string;
  capacity: number;
  scenario: "STANDARD_WEB_ACCESS";
  learningMode: LearningMode;
  displayName?: string;
  learningTarget: LearningTarget;
  teacherToken: string;
  expiresAt: string;
}

interface ActionResult {
  diagnostic?: DiagnosticResult;
  event?: RoomEvent;
  roomVersion: number;
}

const ROLE_ORDER: RoleId[] = [
  "CLIENT_PC",
  "ACCESS_POINT",
  "L2_SWITCH",
  "ROUTER",
  "DNS_SERVER",
  "WEB_SERVER",
];

const SOLO_FAULT_TYPES: FaultType[] = ["BAD_GATEWAY", "DNS_DOWN", "ROUTE_MISSING", "CERT_ERROR", "WEB_DOWN"];

function nowIso(): string {
  return new Date().toISOString();
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexBytes(value: string): Uint8Array {
  const result = new Uint8Array(value.length / 2);
  for (let index = 0; index < value.length; index += 2) {
    result[index / 2] = Number.parseInt(value.slice(index, index + 2), 16);
  }
  return result;
}

function safeEqualHash(left: string, right: string): boolean {
  if (left.length !== 64 || right.length !== 64) return false;
  return timingSafeEqual(hexBytes(left), hexBytes(right));
}

function parsePayload(value: string): Record<string, JsonValue> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, JsonValue>)
      : {};
  } catch {
    return {};
  }
}

function participantFromRow(row: ParticipantRow): ParticipantPublic {
  return {
    id: row.id,
    displayName: row.display_name,
    group: row.group_number,
    role: row.role,
    connectionState: row.connection_state,
    joinedAt: row.joined_at,
    lastSeenAt: row.last_seen_at,
  };
}

function learnerEvent(event: RoomEvent): RoomEvent {
  if (event.type !== "INJECT_FAULT" && event.type !== "CLEAR_FAULT") return event;
  const summary = event.type === "INJECT_FAULT" ? "通信に障害が発生しました" : "障害を修復しました";
  return { ...event, summary, payload: {} };
}

function hasReport(room: StoredRoom, id: string) {
  return Boolean(room.diagnosisEvidence?.[id] || room.reportedBy?.includes(id));
}

// Keep each role's observations private until the learner shares an explanation.
// A missing role can be read by the same classmates who can operate it.
function diagnosticView(
  result: DiagnosticResult,
  room: StoredRoom,
  viewer: ViewerContext,
  participants: ParticipantPublic[],
): DiagnosticResult {
  if (viewer.kind === "teacher") return result;
  const diagnosis = room.phase === "DIAGNOSIS" || room.phase === "REFLECTION";
  const investigating = diagnosis || room.activeFaults.length > 0;
  const reported = diagnosis && hasReport(room, viewer.participantId!);
  const observations = { ...result.observations };
  if (room.learningMode === "CLASSROOM" && !reported) {
    for (const role of ROLE_ORDER) {
      if (!canOperate(participants, viewer, [role])) delete observations[role];
    }
  }
  return {
    ...result,
    observations,
    inference: investigating && !reported ? "" : result.inference,
    output: investigating && result.actorId !== viewer.participantId && !reported ? [] : result.output,
  };
}

function eventFromRow(row: EventRow): RoomEvent {
  return {
    id: row.id,
    roomVersion: row.room_version,
    type: row.type,
    actor: row.actor,
    summary: row.summary,
    payload: parsePayload(row.payload_json),
    createdAt: row.created_at,
  };
}

export class RoomDurableObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
    });
  }

  private migrate(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS _sql_schema_migrations (
        id INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS room_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS participants (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        connection_state TEXT NOT NULL,
        joined_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_version INTEGER NOT NULL,
        type TEXT NOT NULL,
        actor TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_room_version ON events(room_version);
      CREATE TABLE IF NOT EXISTS reflections (
        participant_id TEXT NOT NULL,
        prompt_id TEXT NOT NULL,
        response TEXT NOT NULL,
        submitted_at TEXT NOT NULL,
        PRIMARY KEY (participant_id, prompt_id)
      );
      CREATE TABLE IF NOT EXISTS explanations (
        participant_id TEXT NOT NULL,
        phase TEXT NOT NULL,
        text TEXT NOT NULL,
        submitted_at TEXT NOT NULL,
        PRIMARY KEY (participant_id, phase)
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        room_version INTEGER PRIMARY KEY,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS quiz_answers (
        participant_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        choice_index INTEGER NOT NULL,
        correct INTEGER NOT NULL,
        answered_at TEXT NOT NULL,
        PRIMARY KEY (participant_id, question_id)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_answers_question ON quiz_answers(question_id);
      INSERT OR IGNORE INTO _sql_schema_migrations (id) VALUES (1);
      INSERT OR IGNORE INTO _sql_schema_migrations (id) VALUES (2);
    `);
    const version = this.ctx.storage.sql.exec<{ version: number }>("SELECT MAX(id) AS version FROM _sql_schema_migrations").one().version;
    if (version < 3) {
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec("ALTER TABLE participants ADD COLUMN group_number INTEGER NOT NULL DEFAULT 0");
        this.ctx.storage.sql.exec("ALTER TABLE quiz_answers ADD COLUMN group_number INTEGER NOT NULL DEFAULT 0");
        this.ctx.storage.sql.exec("INSERT INTO _sql_schema_migrations (id) VALUES (3)");
      });
    }
  }

  async initialize(input: InitInput): Promise<{
    created: boolean;
    participantId?: string;
    participantToken?: string;
  }> {
    if (this.loadRoomOrNull()) return { created: false };

    const createdAt = nowIso();
    const teacherTokenHash = await sha256Hex(input.teacherToken);
    const soloParticipantId = input.learningMode === "SOLO" ? `p_${crypto.randomUUID()}` : undefined;
    const soloParticipantToken = input.learningMode === "SOLO" ? randomToken() : undefined;
    const soloParticipantTokenHash = soloParticipantToken ? await sha256Hex(soloParticipantToken) : undefined;
    const soloDisplayName = input.displayName?.trim().replace(/\s+/g, " ").slice(0, 32);
    const room: StoredRoom = {
      code: input.code,
      title: input.title.trim().slice(0, 80),
      learningMode: input.learningMode,
      phase: input.learningMode === "SOLO" ? "ROLES" : "LOBBY",
      scenario: input.scenario,
      status: input.learningMode === "SOLO" ? "active" : "waiting",
      version: 1,
      capacity:
        input.learningMode === "SOLO"
          ? 1
          : input.learningMode === "QUIZ" ? Math.min(100, Math.max(1, input.capacity))
          : Math.min(MAX_CLASSROOM_GROUP_SIZE, Math.max(MIN_CLASSROOM_GROUP_SIZE, input.capacity)),
      createdAt,
      expiresAt: input.expiresAt,
      teacherTokenHash,
      teacherMessage:
        input.learningMode === "SOLO"
          ? "青い案内を上から順に進めます。今は表示されている1つだけを見れば大丈夫です。"
          : input.learningMode === "QUIZ" ? "班を選んで入室し、知識確認の開始を待ってください。一人で考えて最初の回答を確かめます。"
          : "まずは自分の担当機器が見られる情報を確認しましょう。",
      learningTarget: structuredClone(input.learningTarget),
      links: structuredClone(DEFAULT_LINKS),
      interfaceConfig: {
        address: "192.168.10.23",
        prefix: 24,
        gateway: "192.168.10.1",
        dns: "1.1.1.1",
      },
      protocolIndex: 0,
      activeFaults: [],
      diagnostics: [],
      quiz: defaultQuizState(),
    };

    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "INSERT INTO room_config (id, state_json) VALUES (1, ?)",
        JSON.stringify(room),
      );
      this.ctx.storage.sql.exec(
        `INSERT INTO events (room_version, type, actor, summary, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        room.version,
        "ROOM_CREATED",
        "teacher",
        input.learningMode === "SOLO" ? "ひとり学習を開始しました" : input.learningMode === "QUIZ" ? "知識確認の部屋を作成しました" : "実験ルームを作成しました",
        JSON.stringify({ title: room.title, capacity: room.capacity, learningMode: room.learningMode, targetUrl: room.learningTarget.url, targetHostname: room.learningTarget.hostname, targetIpv4: room.learningTarget.primaryIpv4 }),
        createdAt,
      );
      if (soloParticipantId && soloParticipantTokenHash && soloDisplayName) {
        this.ctx.storage.sql.exec(
          `INSERT INTO participants
           (id, display_name, role, token_hash, connection_state, joined_at, last_seen_at)
           VALUES (?, ?, 'CLIENT_PC', ?, 'offline', ?, ?)`,
          soloParticipantId,
          soloDisplayName,
          soloParticipantTokenHash,
          createdAt,
          createdAt,
        );
      }
      this.ctx.storage.sql.exec(
        "INSERT INTO snapshots (room_version, state_json, created_at) VALUES (?, ?, ?)",
        room.version,
        JSON.stringify(room),
        createdAt,
      );
    });

    return {
      created: true,
      participantId: soloParticipantId,
      participantToken: soloParticipantToken,
    };
  }

  async join(displayNameInput: string, group = 0, joinKey?: string): Promise<JoinResult> {
    // A retry must identify the original seat even when the first response was lost.
    // Scope the secret to this room. Never store or broadcast the key or raw token.
    const participantToken = joinKey
      ? await sha256Hex(`join:${this.loadRoom().teacherTokenHash}:${joinKey}`)
      : randomToken();
    const tokenHash = await sha256Hex(participantToken);
    // Check availability and commit without yielding to a concurrent join.
    const room = this.loadRoom();
    if (Date.parse(room.expiresAt) <= Date.now()) throw new Error("GONE: この部屋の有効期限は終了しました。");

    const displayName = displayNameInput.trim().replace(/\s+/g, " ").slice(0, 32);
    if (displayName.length < 1) throw new Error("BAD_REQUEST: 表示名を入力してください。");
    if (!isValidGroupNumber(group) || (room.learningMode === "QUIZ" && group === 0)) throw new Error("BAD_REQUEST: 班番号は1以上の安全な整数で入力してください。");
    const participants = this.loadParticipants();
    const previous = participants.find((p) => p.token_hash === tokenHash);
    if (previous) {
      if (previous.display_name !== displayName) throw new Error("CONFLICT: 前回と同じ表示名で再試行してください。");
      return { code: room.code, participantId: previous.id, participantToken, role: previous.role, group: previous.group_number };
    }
    if (participants.length >= room.capacity) throw new Error("CONFLICT: この部屋は定員に達しています。参加済みなら、入室した端末で「前回の部屋を再開する」を選んでください。");

    const participantId = `p_${crypto.randomUUID()}`;
    const joinedAt = nowIso();
    const usedRoles = new Set(participants.map((participant) => participant.role));
    const role = room.learningMode === "QUIZ" ? "OBSERVER" : ROLE_ORDER.find((candidate) => !usedRoles.has(candidate)) ?? "OBSERVER";
    const nextRoom = { ...room, version: room.version + 1 };

    const event = this.commitEvent(
      nextRoom,
      "JOIN_ROOM",
      participantId,
      room.learningMode === "QUIZ" ? `${displayName}さんが${group}班で参加しました` : `${displayName}さんが${roleDefinition(role).shortLabel}担当として参加しました`,
      { participantId, displayName, role, group },
      () => {
        this.ctx.storage.sql.exec(
          `INSERT INTO participants
           (id, display_name, role, token_hash, connection_state, joined_at, last_seen_at, group_number)
           VALUES (?, ?, ?, ?, 'offline', ?, ?, ?)`,
          participantId,
          displayName,
          role,
          tokenHash,
          joinedAt,
          joinedAt,
          group,
        );
      },
    );
    this.broadcastUpdate(event);

    return { code: room.code, participantId, participantToken, role, group };
  }

  async getSnapshot(token: string): Promise<RoomSnapshot> {
    const viewer = await this.authorizeToken(token);
    return this.snapshotFor(viewer);
  }

  async getEvents(token: string, afterEventId: number): Promise<RoomEvent[]> {
    const viewer = await this.authorizeToken(token);
    return this.ctx.storage.sql
      .exec<EventRow>(
        `SELECT id, room_version, type, actor, summary, payload_json, created_at
         FROM events WHERE id > ? ORDER BY id ASC LIMIT 250`,
        Math.max(0, afterEventId),
      )
      .toArray()
      .map(eventFromRow)
      .map((event) => viewer.kind === "teacher" ? event : learnerEvent(event));
  }

  async exportRoom(token: string): Promise<RoomExportData> {
    const viewer = await this.authorizeToken(token);
    if (viewer.kind !== "teacher") throw new Error("FORBIDDEN: 履歴の出力は教員のみ実行できます。");
    const room = this.loadRoom();
    const participants = this.loadParticipants().map(participantFromRow);
    const events = this.loadAllEvents();
    const reflections = this.loadReflections();
    const explanations = this.loadExplanations(room, true);
    const { latestEvents: _latestEvents, ...roomWithoutEvents } = this.publicRoom(room, participants, [], viewer);
    return { room: roomWithoutEvents, events, reflections, explanations, quizAnswers: this.loadQuizAnswers() };
  }

  async applyAction(token: string, envelope: ActionEnvelope): Promise<ActionResult> {
    const viewer = await this.authorizeToken(token);
    const result = this.applyActionAsViewer(viewer, envelope);
    if (result.event) this.broadcastUpdate(result.event);
    return result;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "WebSocket upgrade required" }, { status: 426 });
    }

    const token = new URL(request.url).searchParams.get("token") ?? "";
    let viewer: ViewerContext;
    try {
      viewer = await this.authorizeToken(token);
    } catch {
      return Response.json({ error: "認証に失敗しました。" }, { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment: SocketAttachment = { viewer, connectedAt: nowIso() };
    server.serializeAttachment(attachment);
    this.ctx.acceptWebSocket(server, [viewer.kind, viewer.participantId ?? "teacher"]);

    if (viewer.participantId) this.updatePresence(viewer.participantId, "online");
    server.send(JSON.stringify({ type: "SNAPSHOT", snapshot: this.snapshotFor(viewer) } satisfies SocketServerMessage));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    if (!attachment) {
      socket.send(JSON.stringify({ type: "ERROR", message: "接続情報を復元できませんでした。" } satisfies SocketServerMessage));
      socket.close(1011, "missing attachment");
      return;
    }

    try {
      const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !("type" in parsed)) throw new Error("メッセージ形式が正しくありません。");
      const input = parsed as SocketClientMessage;

      if (input.type === "PING") {
        const room = this.loadRoom();
        socket.send(JSON.stringify({ type: "PONG", roomVersion: room.version } satisfies SocketServerMessage));
        return;
      }

      if (input.type !== "ACTION") throw new Error("未対応のメッセージです。");
      const envelope = actionEnvelopeSchema.safeParse({
        roomVersion: input.roomVersion,
        action: input.action,
      });
      if (!envelope.success) throw new Error("操作の形式が正しくありません。");
      const result = this.applyActionAsViewer(attachment.viewer, envelope.data);
      socket.send(
        JSON.stringify({
          type: "ACK",
          requestId: input.requestId,
          roomVersion: result.roomVersion,
        } satisfies SocketServerMessage),
      );
      if (result.event) this.broadcastUpdate(result.event);
    } catch (error) {
      const room = this.loadRoomOrNull();
      socket.send(
        JSON.stringify({
          type: "ERROR",
          message: error instanceof Error ? error.message.replace(/^[A-Z_]+:\s*/, "") : "操作に失敗しました。",
          roomVersion: room?.version,
        } satisfies SocketServerMessage),
      );
    }
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    const id = attachment?.viewer.participantId;
    if (id && !this.ctx.getWebSockets(id).some((other) => other !== socket && other.readyState === WebSocket.OPEN)) {
      this.updatePresence(id, "offline");
    }
    socket.close(code, reason);
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    const id = attachment?.viewer.participantId;
    if (id && !this.ctx.getWebSockets(id).some((other) => other !== socket && other.readyState === WebSocket.OPEN)) {
      this.updatePresence(id, "offline");
    }
  }

  private applyActionAsViewer(viewerInput: ViewerContext, envelope: ActionEnvelope): ActionResult {
    const room = this.loadRoom();
    const independentAnswer = envelope.action?.type === "ANSWER_QUIZ" && room.learningMode === "QUIZ"
      && room.quiz.status === "running" && Number.isInteger(envelope.roomVersion)
      && envelope.roomVersion >= (room.quiz.startedVersion ?? room.version) && envelope.roomVersion <= room.version;
    if (envelope.roomVersion !== room.version && !independentAnswer && !this.canMerge(room, viewerInput, envelope)) {
      throw new Error("CONFLICT: 班の操作で画面が変わりました。現在の担当と内容を確認し、必要ならもう一度操作してください。");
    }

    const viewer = viewerInput.participantId ? this.refreshParticipantViewer(viewerInput.participantId) : viewerInput;
    const action = envelope.action;
    this.assertActionAllowed(viewer, room, action);

    const nextRoom: StoredRoom = structuredClone(room);
    nextRoom.version += 1;
    const actor = room.learningMode === "QUIZ" && viewer.kind !== "teacher" ? "participant" : viewer.participantId ?? "teacher";
    let eventType: string = action.type;
    let summary: string = action.type;
    let payload: Record<string, JsonValue> = {};
    let extraWrite: (() => void) | undefined;
    let diagnostic: DiagnosticResult | undefined;

    switch (action.type) {
      case "START_QUIZ": {
        if (room.quiz.status !== "idle") throw new Error("CONFLICT: 既に開始しています。やり直す場合は回答を初期化してください。");
        nextRoom.quiz = { ...room.quiz, status: "running", startedAt: nowIso(), finishedAt: null, startedVersion: nextRoom.version };
        nextRoom.status = "active";
        summary = "知識確認を開始しました";
        break;
      }
      case "END_QUIZ": {
        if (room.quiz.status !== "running") throw new Error("CONFLICT: 知識確認は実施中ではありません。");
        nextRoom.quiz = { ...room.quiz, status: "finished", finishedAt: nowIso() };
        nextRoom.status = "completed";
        summary = "知識確認を終了しました";
        break;
      }
      case "RESET_QUIZ": {
        nextRoom.quiz = defaultQuizState();
        nextRoom.status = "waiting";
        summary = "知識確認の回答を初期化しました";
        extraWrite = () => { this.ctx.storage.sql.exec("DELETE FROM quiz_answers"); };
        break;
      }
      case "SET_GROUP": {
        if (!viewer.participantId) throw new Error("FORBIDDEN: 班は参加者本人が選んでください。");
        if (!isValidGroupNumber(action.group) || action.group === 0) throw new Error("BAD_REQUEST: 班番号は1以上の安全な整数で入力してください。");
        summary = "参加者が班を変更しました";
        extraWrite = () => { this.ctx.storage.sql.exec("UPDATE participants SET group_number = ? WHERE id = ?", action.group, viewer.participantId!); };
        break;
      }
      case "ANSWER_QUIZ": {
        if (!viewer.participantId) throw new Error("FORBIDDEN: 回答は参加者本人が行ってください。");
        if (room.quiz.status !== "running") throw new Error("CONFLICT: 知識確認の開始を待つか、終了後は記録を確認してください。");
        if (envelope.roomVersion < (room.quiz.startedVersion ?? room.version)) throw new Error("CONFLICT: 知識確認がやり直されました。最新版を取得してください。");
        const question = findQuestion(action.questionId);
        if (!question || !room.quiz.questionIds.includes(question.id)) throw new Error("BAD_REQUEST: この知識確認の設問ではありません。");
        if (!Number.isInteger(action.choiceIndex) || action.choiceIndex < 0 || action.choiceIndex >= question.choices.length) throw new Error("BAD_REQUEST: 選択肢を選び直してください。");
        if (this.loadQuizAnswers(viewer.participantId).some((answer) => answer.questionId === question.id)) return { roomVersion: room.version };
        const group = viewer.group ?? 0;
        if (!isValidGroupNumber(group) || group === 0) throw new Error("BAD_REQUEST: 先に班を選んでください。");
        const answeredAt = nowIso();
        summary = "回答を受け付けました";
        extraWrite = () => {
          this.ctx.storage.sql.exec(
            "INSERT INTO quiz_answers (participant_id, question_id, choice_index, correct, answered_at, group_number) VALUES (?, ?, ?, ?, ?, ?)",
            viewer.participantId!, question.id, action.choiceIndex, Number(action.choiceIndex === question.answerIndex), answeredAt, group,
          );
        };
        break;
      }
      case "CHANGE_PHASE": {
        nextRoom.phase = action.phase;
        nextRoom.status = action.phase === "LOBBY" ? "waiting" : action.phase === "REFLECTION" ? "completed" : "active";
        if (nextRoom.learningMode === "SOLO" && !["DIAGNOSIS", "REFLECTION"].includes(action.phase)) nextRoom.activeFaults = [];
        if (nextRoom.learningMode === "SOLO" && action.phase === "DIAGNOSIS" && nextRoom.activeFaults.length === 0) {
          const faultType = SOLO_FAULT_TYPES[nextRoom.code.charCodeAt(0) % SOLO_FAULT_TYPES.length]!;
          const definition = faultDetails(faultType);
          nextRoom.activeFaults = [{
            type: faultType,
            target: definition.target,
            symptom: definition.symptom,
            injectedAt: nowIso(),
          }];
        }
        eventType = "CHANGE_PHASE";
        summary = `学習段階を「${phaseDefinition(action.phase).label}」へ進めました`;
        payload = { phase: action.phase };
        break;
      }
      case "ASSIGN_ROLE": {
        const participant = this.loadParticipant(action.participantId);
        if (!participant) throw new Error("NOT_FOUND: 参加者が見つかりません。");
        if (!ROLE_DEFINITIONS.some((definition) => definition.id === action.role)) throw new Error("BAD_REQUEST: 未知の役割です。");
        eventType = "ASSIGN_ROLE";
        const other = action.role === "OBSERVER" ? undefined
          : this.loadParticipants().find((p) => p.id !== participant.id && p.role === action.role);
        summary = other
          ? `${participant.display_name}さんと${other.display_name}さんの担当を入れ替えました`
          : `${participant.display_name}さんを${roleDefinition(action.role).shortLabel}担当に変更しました`;
        payload = { participantId: participant.id, role: action.role };
        if (other) Object.assign(payload, { swappedId: other.id, swappedRole: participant.role });
        extraWrite = () => {
          if (other) this.ctx.storage.sql.exec("UPDATE participants SET role = ? WHERE id = ?", participant.role, other.id);
          this.ctx.storage.sql.exec("UPDATE participants SET role = ? WHERE id = ?", action.role, participant.id);
        };
        break;
      }
      case "TOGGLE_LINK": {
        const link = nextRoom.links.find((candidate) => candidate.id === action.linkId);
        if (!link) throw new Error("NOT_FOUND: 接続が見つかりません。");
        link.up = !link.up;
        eventType = "CONNECT_PORT";
        summary = `${DEVICES.find((device) => device.id === link.from)?.label ?? link.from}と${DEVICES.find((device) => device.id === link.to)?.label ?? link.to}の接続を${link.up ? "元に戻しました" : "学習のため切断しました"}`;
        payload = { linkId: link.id, fromPort: link.from, toPort: link.to, medium: link.medium, up: link.up };
        break;
      }
      case "CONFIGURE_INTERFACE": {
        const errors = validateInterfaceConfig(action);
        if (errors.length > 0) throw new Error(`BAD_REQUEST: ${errors.join(" ")}`);
        nextRoom.configured = true;
        nextRoom.interfaceConfig = {
          address: action.address,
          prefix: action.prefix,
          gateway: action.gateway,
          dns: action.dns,
        };
        eventType = "CONFIGURE_INTERFACE";
        summary = `PCを ${action.address}/${action.prefix} に設定しました`;
        payload = { deviceId: "pc", address: action.address, prefix: action.prefix, gateway: action.gateway, dns: action.dns };
        break;
      }
      case "ADVANCE_PROTOCOL": {
        const current = protocolStepsForTarget(nextRoom.learningTarget)[nextRoom.protocolIndex];
        if (!current) throw new Error("CONFLICT: 教材ページが表示されるまでの17段階は完了しています。");
        if (!protocolReady(room)) throw new Error("CONFLICT: 通信を進められません。接続線とIP設定を確認し、障害があれば診断してください。");
        nextRoom.protocolIndex += 1;
        eventType = current.eventType;
        summary = `${current.protocol}: ${current.title}`;
        payload = { protocol: current.protocol, stepId: current.id, nodeId: current.nodeId, actorRole: current.actorRole, decision: action.decision, ttl: current.ttl };
        break;
      }
      case "RESET_PROTOCOL": {
        nextRoom.protocolIndex = 0;
        nextRoom.protocolRun = (room.protocolRun ?? 1) + 1;
        nextRoom.diagnostics = [];
        eventType = "CREATE_PACKET";
        summary = "教材ページが表示されるまでの17段階を、最初からやり直しました";
        payload = { protocol: "ARP", reset: true, protocolRun: nextRoom.protocolRun };
        break;
      }
      case "INJECT_FAULT": {
        const definition = faultDetails(action.faultType);
        nextRoom.activeFaults = nextRoom.activeFaults.filter((fault) => fault.type !== action.faultType);
        nextRoom.activeFaults.push({
          type: action.faultType,
          target: definition.target,
          symptom: definition.symptom,
          injectedAt: nowIso(),
        });
        eventType = "INJECT_FAULT";
        summary = `原因調査のため「${definition.label}」の状態にしました`;
        payload = { faultType: action.faultType, target: definition.target, visibility: "teacher" };
        break;
      }
      case "CLEAR_FAULT": {
        const cleared = action.faultType ?? "ALL";
        nextRoom.activeFaults = action.faultType
          ? nextRoom.activeFaults.filter((fault) => fault.type !== action.faultType)
          : [];
        eventType = "CLEAR_FAULT";
        summary = action.faultType ? `${faultDetails(action.faultType).label}を修復しました` : "すべての障害を修復しました";
        payload = { faultType: cleared };
        break;
      }
      case "RUN_DIAGNOSTIC": {
        const result = simulateDiagnostic(
          action.tool,
          action.target.slice(0, 120),
          nextRoom.activeFaults,
          actor,
          nowIso(),
          `diag_${crypto.randomUUID()}`,
          { links: nextRoom.links, interfaceConfig: nextRoom.interfaceConfig, learningTarget: nextRoom.learningTarget },
        );
        if (room.phase === "DIAGNOSIS") {
          // Count conditions that were actually tested, not each toggle while setting up a fault.
          if (!room.diagnostics.length) nextRoom.investigation = (room.investigation ?? 0) + 1;
          result.investigation = nextRoom.investigation ?? 1;
        }
        result.attempt = (nextRoom.diagnostics.at(-1)?.attempt ?? 0) + 1;
        diagnostic = diagnosticView(result, nextRoom, viewer, this.loadParticipants().map(participantFromRow));
        nextRoom.diagnostics = [...nextRoom.diagnostics.slice(-11), result];
        eventType = "RUN_DIAGNOSTIC";
        summary = `${action.tool} を実行: ${result.success ? "成功" : "失敗"}`;
        payload = { tool: action.tool, target: action.target, success: result.success, diagnosticId: result.id, attempt: result.attempt };
        if (result.investigation) payload.investigation = result.investigation;
        break;
      }
      case "SUBMIT_EXPLANATION": {
        if (!viewer.participantId) throw new Error("FORBIDDEN: 教員は受講者の説明を代理提出できません。");
        const text = action.text.trim().slice(0, 1000);
        if (text.length < 10) throw new Error("BAD_REQUEST: 説明は10文字以上で入力してください。");
        const submittedAt = nowIso();
        eventType = "SUBMIT_EXPLANATION";
        summary = `${viewer.displayName}さんが「${phaseDefinition(action.phase).label}」の説明を共有しました`;
        payload = { participantId: viewer.participantId, phase: action.phase };
        // Scope the existing (participant_id, phase) key. A seat swap must
        // not overwrite a different role, nor a replay the previous run.
        let storageKey: string = action.phase;
        if (action.phase === "ROLES") {
          const role = action.role ?? viewer.role;
          if (!role || (room.learningMode === "CLASSROOM" && viewer.role !== "OBSERVER" && role !== viewer.role)) {
            throw new Error("CONFLICT: 担当が変わりました。今の担当を確認してください。");
          }
          storageKey = `ROLES:${role}`;
          payload.role = role;
          summary = `${viewer.displayName}さんが「${roleDefinition(role).shortLabel}」の説明を共有しました`;
        }
        if (action.phase === "PROTOCOL") {
          payload.protocolRun = room.protocolRun ?? 1;
          if (payload.protocolRun > 1) storageKey = `PROTOCOL:${payload.protocolRun}`;
        }
        if (action.phase === "DIAGNOSIS") {
          const probe = room.diagnostics.find(d => d.id === action.diagnosticId);
          if (!probe) throw new Error("CONFLICT: 根拠にする通信を現在の記録から選び直してください。");
          const { id, tool, target, attempt, investigation } = probe;
          nextRoom.diagnosisEvidence ??= {};
          nextRoom.diagnosisEvidence[viewer.participantId] = { id, tool, target, attempt, investigation };
          payload.diagnosticId = id;
        }
        extraWrite = () => {
          this.ctx.storage.sql.exec(
            `INSERT INTO explanations (participant_id, phase, text, submitted_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(participant_id, phase)
             DO UPDATE SET text = excluded.text, submitted_at = excluded.submitted_at`,
            viewer.participantId!,
            storageKey,
            text,
            submittedAt,
          );
        };
        break;
      }
      case "SUBMIT_REFLECTION": {
        if (!viewer.participantId) throw new Error("FORBIDDEN: 教員は受講者の振り返りを代理提出できません。");
        const text = action.text.trim().slice(0, 3000);
        if (text.length < 10) throw new Error("BAD_REQUEST: 振り返りは10文字以上で入力してください。");
        const submittedAt = nowIso();
        eventType = "SUBMIT_REFLECTION";
        summary = `${viewer.displayName}さんが振り返りを保存しました`;
        payload = { participantId: viewer.participantId, promptId: action.promptId };
        extraWrite = () => {
          this.ctx.storage.sql.exec(
            `INSERT INTO reflections (participant_id, prompt_id, response, submitted_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(participant_id, prompt_id)
             DO UPDATE SET response = excluded.response, submitted_at = excluded.submitted_at`,
            viewer.participantId!,
            action.promptId.slice(0, 80),
            text,
            submittedAt,
          );
        };
        break;
      }
      case "TEACHER_MESSAGE": {
        nextRoom.teacherMessage = action.text.trim().slice(0, 240);
        eventType = "TEACHER_MESSAGE";
        summary = "教員からチームへ指示が届きました";
        payload = { text: nextRoom.teacherMessage };
        break;
      }
    }

    const networkChanged = ["TOGGLE_LINK", "CONFIGURE_INTERFACE", "INJECT_FAULT", "CLEAR_FAULT"].includes(action.type);
    const reviewing = room.phase === "DIAGNOSIS" && nextRoom.phase === "REFLECTION";
    if (networkChanged || (!reviewing && nextRoom.phase !== room.phase)) nextRoom.diagnostics = [];
    if (networkChanged || (nextRoom.phase === "DIAGNOSIS" && room.phase !== "DIAGNOSIS")) {
      nextRoom.diagnosisRound = nextRoom.version;
      nextRoom.diagnosisEvidence = {};
      delete nextRoom.reportedBy;
    }
    const event = this.commitEvent(nextRoom, eventType, actor, summary, payload, extraWrite);
    return { event, roomVersion: nextRoom.version, diagnostic };
  }

  private canMerge(room: StoredRoom, viewer: ViewerContext, { roomVersion, action }: ActionEnvelope): boolean {
    // Only accept independent work from the same exercise and network conditions.
    if (room.learningMode === "QUIZ" || roomVersion < 1 || roomVersion >= room.version ||
        !["SUBMIT_EXPLANATION", "SUBMIT_REFLECTION", "RUN_DIAGNOSTIC"].includes(action.type)) return false;
    return this.ctx.storage.sql.exec(
      `SELECT 1 FROM events WHERE room_version > ? AND
         (type NOT IN ('RUN_DIAGNOSTIC', 'SUBMIT_EXPLANATION', 'SUBMIT_REFLECTION', 'TEACHER_MESSAGE')
          OR (actor = ? AND type = ?)) LIMIT 1`,
      roomVersion, viewer.participantId ?? "teacher", action.type,
    ).toArray().length === 0;
  }

  private assertActionAllowed(viewer: ViewerContext, room: StoredRoom, action: ClientAction): void {
    const quizAction = ["START_QUIZ", "END_QUIZ", "RESET_QUIZ", "ANSWER_QUIZ", "SET_GROUP"].includes(action?.type);
    if (quizAction) {
      if (room.learningMode !== "QUIZ") throw new Error("FORBIDDEN: この操作は知識確認の部屋で行ってください。");
      const controls = ["START_QUIZ", "END_QUIZ", "RESET_QUIZ"].includes(action.type);
      if (controls ? viewer.kind === "teacher" : viewer.kind === "participant") return;
      throw new Error("FORBIDDEN: 開始・終了・初期化は講師だけが操作できます。回答と班選択は参加者が行います。");
    }
    if (room.learningMode === "QUIZ" && !(viewer.kind === "teacher" && action.type === "TEACHER_MESSAGE")) {
      throw new Error("FORBIDDEN: 知識確認の部屋では回答と講師の開始・終了を行います。");
    }
    if (viewer.kind === "teacher") return;

    const role = viewer.role;
    if (!role) throw new Error("FORBIDDEN: 役割が設定されていません。");
    // A learner who missed the deadline can still compare the preserved records.
    if (room.phase === "REFLECTION" && action.type === "SUBMIT_EXPLANATION" && action.phase === "DIAGNOSIS") return;
    if (room.learningMode === "SOLO") {
      switch (action.type) {
        case "CHANGE_PHASE":
          if (action.phase !== "LOBBY") return;
          break;
        case "TOGGLE_LINK":
          if (room.phase === "TOPOLOGY") return;
          break;
        case "CONFIGURE_INTERFACE":
          if (room.phase === "ADDRESSING") return;
          break;
        case "ADVANCE_PROTOCOL":
        case "RESET_PROTOCOL":
          if (room.phase === "PROTOCOL") return;
          break;
        case "RUN_DIAGNOSTIC":
          if (["TOPOLOGY", "ADDRESSING", "PROTOCOL", "DIAGNOSIS"].includes(room.phase)) return;
          break;
        case "SUBMIT_EXPLANATION":
          if (action.phase === room.phase && ["TOPOLOGY", "ADDRESSING", "PROTOCOL", "DIAGNOSIS"].includes(room.phase)) return;
          break;
        case "SUBMIT_REFLECTION":
          if (room.phase === "REFLECTION") return;
          break;
        default:
          break;
      }
      throw new Error("FORBIDDEN: ひとり学習では、現在のステップで案内されている操作を行ってください。");
    }
    const allowed = (roles: RoleId[]) => canOperate(this.loadParticipants().map(participantFromRow), viewer, roles);
    switch (action.type) {
      case "TOGGLE_LINK":
        if (room.phase === "TOPOLOGY" && allowed(LINK_ROLES)) return;
        break;
      case "CONFIGURE_INTERFACE":
        if (room.phase === "ADDRESSING" && allowed(["CLIENT_PC"])) return;
        break;
      case "ADVANCE_PROTOCOL": {
        const current = protocolStepsForTarget(room.learningTarget)[room.protocolIndex];
        if (room.phase === "PROTOCOL" && current && allowed([current.actorRole])) return;
        break;
      }
      case "RUN_DIAGNOSTIC":
        if (["TOPOLOGY", "ADDRESSING", "PROTOCOL", "DIAGNOSIS"].includes(room.phase)) return;
        break;
      case "SUBMIT_EXPLANATION":
        if (action.phase === room.phase && ["ROLES", "TOPOLOGY", "ADDRESSING", "PROTOCOL", "DIAGNOSIS"].includes(room.phase)) return;
        break;
      case "SUBMIT_REFLECTION":
        if (room.phase === "REFLECTION") return;
        break;
      default:
        break;
    }
    throw new Error("FORBIDDEN: 現在の学習段階または担当役割では、この操作を実行できません。");
  }

  private commitEvent(
    room: StoredRoom,
    type: string,
    actor: string,
    summary: string,
    payload: Record<string, JsonValue>,
    extraWrite?: () => void,
  ): RoomEvent {
    const createdAt = nowIso();
    let eventId = 0;
    this.ctx.storage.transactionSync(() => {
      extraWrite?.();
      this.ctx.storage.sql.exec("UPDATE room_config SET state_json = ? WHERE id = 1", JSON.stringify(room));
      eventId = this.ctx.storage.sql
        .exec<{ id: number }>(
          `INSERT INTO events (room_version, type, actor, summary, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
          room.version,
          type,
          actor,
          summary,
          JSON.stringify(payload),
          createdAt,
        )
        .one().id;
      if (room.version % 10 === 0 || type === "CHANGE_PHASE") {
        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO snapshots (room_version, state_json, created_at) VALUES (?, ?, ?)",
          room.version,
          JSON.stringify(room),
          createdAt,
        );
      }
    });
    return { id: eventId, roomVersion: room.version, type, actor, summary, payload, createdAt };
  }

  private loadRoomOrNull(): StoredRoom | null {
    const row = this.ctx.storage.sql
      .exec<{ state_json: string }>("SELECT state_json FROM room_config WHERE id = 1")
      .toArray()[0];
    if (!row) return null;
    const parsed = JSON.parse(row.state_json) as StoredRoom;
    return {
      ...parsed,
      learningMode: parsed.learningMode ?? "CLASSROOM",
      learningTarget: parsed.learningTarget ?? unavailableLegacyTarget(),
      quiz: parsed.quiz ?? defaultQuizState(),
    };
  }

  private loadRoom(): StoredRoom {
    const room = this.loadRoomOrNull();
    if (!room) throw new Error("NOT_FOUND: 部屋が見つかりません。");
    return room;
  }

  private loadParticipants(): ParticipantRow[] {
    return this.ctx.storage.sql
      .exec<ParticipantRow>(
        `SELECT id, display_name, role, token_hash, connection_state, joined_at, last_seen_at, group_number
         FROM participants ORDER BY joined_at ASC`,
      )
      .toArray();
  }

  private loadParticipant(participantId: string): ParticipantRow | null {
    return (
      this.ctx.storage.sql
        .exec<ParticipantRow>(
          `SELECT id, display_name, role, token_hash, connection_state, joined_at, last_seen_at, group_number
           FROM participants WHERE id = ?`,
          participantId,
        )
        .toArray()[0] ?? null
    );
  }

  private loadLatestEvents(): RoomEvent[] {
    return this.ctx.storage.sql
      .exec<EventRow>(
        `SELECT id, room_version, type, actor, summary, payload_json, created_at
         FROM events ORDER BY id DESC LIMIT 60`,
      )
      .toArray()
      .reverse()
      .map(eventFromRow);
  }

  private loadAllEvents(): RoomEvent[] {
    return this.ctx.storage.sql
      .exec<EventRow>(
        `SELECT id, room_version, type, actor, summary, payload_json, created_at
         FROM events ORDER BY id ASC`,
      )
      .toArray()
      .map(eventFromRow);
  }

  private loadReflections(): ReflectionResponse[] {
    return this.ctx.storage.sql
      .exec<ReflectionRow>(
        "SELECT participant_id, prompt_id, response, submitted_at FROM reflections ORDER BY submitted_at ASC",
      )
      .toArray()
      .map((row) => ({
        participantId: row.participant_id,
        promptId: row.prompt_id,
        response: row.response,
        submittedAt: row.submitted_at,
      }));
  }

  private loadExplanations(room: StoredRoom, includePastRuns = false): SharedExplanation[] {
    const runKey = (room.protocolRun ?? 1) > 1 ? `PROTOCOL:${room.protocolRun}` : "PROTOCOL";
    const rows = this.ctx.storage.sql
      .exec<ExplanationRow>(
        `SELECT e.participant_id, p.display_name, e.phase, e.text, e.submitted_at
         FROM explanations e JOIN participants p ON p.id = e.participant_id
         WHERE ? OR e.phase NOT LIKE 'PROTOCOL%' OR e.phase = ?
         ORDER BY e.submitted_at ASC, e.rowid ASC`,
        Number(includePastRuns), runKey,
      )
      .toArray();
    const reports: SharedExplanation[] = [];
    for (const row of rows) {
      const [phase, scope] = row.phase.split(":") as [RoomPhase, string?];
      if (phase === "DIAGNOSIS" && !hasReport(room, row.participant_id)) continue;
      // Legacy notes stored the device label in the text, before swaps
      // were supported. Never infer their authoring role from today's seat.
      const role = phase === "ROLES" ? ROLE_DEFINITIONS.find(r =>
        scope ? r.id === scope : row.text.startsWith(`【${r.label}】`))?.id : undefined;
      if (role && !scope && rows.some(r => r.participant_id === row.participant_id && r.phase === `ROLES:${role}`)) continue;
      reports.push({
        participantId: row.participant_id,
        displayName: row.display_name,
        phase, role,
        protocolRun: phase === "PROTOCOL" ? Number(scope ?? 1) : undefined,
        evidence: phase === "DIAGNOSIS" ? room.diagnosisEvidence?.[row.participant_id] : undefined,
        text: row.text,
        submittedAt: row.submitted_at,
      });
    }
    return reports;
  }

  private publicRoom(
    room: StoredRoom,
    participants: ParticipantPublic[],
    latestEvents: RoomEvent[],
    viewer: ViewerContext,
  ): RoomPublicState {
    const includeFaultDetails = viewer.kind === "teacher";
    return {
      code: room.code,
      title: room.title,
      learningMode: room.learningMode,
      phase: room.phase,
      scenario: room.scenario,
      status: room.status,
      version: room.version,
      capacity: room.capacity,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      teacherMessage: room.teacherMessage,
      learningTarget: structuredClone(room.learningTarget),
      participants,
      devices: devicesForTarget(room.learningTarget, room.interfaceConfig.address),
      links: structuredClone(room.links),
      interfaceConfig: !includeFaultDetails && room.phase === "DIAGNOSIS" && room.activeFaults.some(f => f.type === "BAD_GATEWAY")
        ? { ...room.interfaceConfig, gateway: "192.168.10.254" } : structuredClone(room.interfaceConfig),
      configured: room.configured,
      diagnosisRound: room.diagnosisRound,
      protocolIndex: room.protocolIndex,
      protocolRun: room.protocolRun ?? 1,
      activeFaults: includeFaultDetails ? structuredClone(room.activeFaults) : [],
      observedSymptoms: !includeFaultDetails && room.activeFaults.length &&
        (room.phase === "DIAGNOSIS" || room.phase === "REFLECTION") && !hasReport(room, viewer.participantId!)
        ? ["ページが開きません。"] : room.activeFaults.map(fault => fault.symptom),
      diagnostics: room.diagnostics.map(result => diagnosticView(result, room, viewer, participants)),
      latestEvents: includeFaultDetails ? latestEvents : latestEvents.map(learnerEvent),
      quiz: structuredClone(room.quiz),
    };
  }

  private snapshotFor(viewer: ViewerContext): RoomSnapshot {
    const room = this.loadRoom();
    const participants = this.loadParticipants().map(participantFromRow);
    const allReflections = this.loadReflections();
    const answers = this.loadQuizAnswers();
    const currentViewer = viewer.participantId ? this.refreshParticipantViewer(viewer.participantId) : viewer;
    const quizScoreboard = viewer.kind === "teacher" ? participants.map((p) => participantScore(p.id, p.displayName, p.group, answers)) : undefined;
    return {
      room: this.publicRoom(room, participants, this.loadLatestEvents(), currentViewer),
      viewer: currentViewer,
      myQuizAnswers: answers.filter((a) => a.participantId === viewer.participantId),
      myQuizScore: viewer.participantId ? participantScore(viewer.participantId, currentViewer.displayName, currentViewer.group ?? 0, answers) : undefined,
      myGroupQuizScore: currentViewer.group ? groupScore(currentViewer.group, answers) : undefined,
      groupQuizScores: allGroupScores(answers),
      quizScoreboard,
      quizQuestionStats: viewer.kind === "teacher" ? QUIZ_QUESTIONS.map((q) => {
        const selected = answers.filter((a) => a.questionId === q.id);
        return { questionId: q.id, answered: selected.length, correct: selected.filter((a) => a.correct).length, choiceCounts: q.choices.map((_, i) => selected.filter((a) => a.choiceIndex === i).length) };
      }) : undefined,
      explanations: this.loadExplanations(room).filter(item => {
        if (item.phase !== "DIAGNOSIS") return true;
        if (room.phase !== "DIAGNOSIS" && room.phase !== "REFLECTION") return viewer.kind === "teacher";
        return viewer.kind === "teacher" || hasReport(room, viewer.participantId!);
      }),
      reflections:
        viewer.kind === "teacher"
          ? allReflections
          : allReflections.filter((reflection) => reflection.participantId === viewer.participantId),
    };
  }

  private loadQuizAnswers(participantId?: string): QuizAnswer[] {
    const query = "SELECT participant_id, question_id, choice_index, correct, answered_at, group_number FROM quiz_answers";
    const rows = participantId
      ? this.ctx.storage.sql.exec(query + " WHERE participant_id = ? ORDER BY answered_at, question_id", participantId).toArray()
      : this.ctx.storage.sql.exec(query + " ORDER BY answered_at, question_id").toArray();
    return rows.map((row) => ({ participantId: String(row.participant_id), questionId: String(row.question_id), choiceIndex: Number(row.choice_index), correct: Boolean(row.correct), answeredAt: String(row.answered_at), group: Number(row.group_number) }));
  }

  private async authorizeToken(token: string): Promise<ViewerContext> {
    if (token.length < 32 || token.length > 256) throw new Error("UNAUTHORIZED: 認証に失敗しました。");
    const room = this.loadRoom();
    const providedHash = await sha256Hex(token);
    if (safeEqualHash(providedHash, room.teacherTokenHash)) {
      return { kind: "teacher", displayName: "担当教員" };
    }

    const participant = this.loadParticipants().find((row) => safeEqualHash(providedHash, row.token_hash));
    if (!participant) throw new Error("UNAUTHORIZED: 認証に失敗しました。");
    return {
      kind: "participant",
      participantId: participant.id,
      displayName: participant.display_name,
      role: participant.role,
      group: participant.group_number,
    };
  }

  private refreshParticipantViewer(participantId: string): ViewerContext {
    const participant = this.loadParticipant(participantId);
    if (!participant) throw new Error("UNAUTHORIZED: 参加者が見つかりません。");
    return {
      kind: "participant",
      participantId: participant.id,
      displayName: participant.display_name,
      role: participant.role,
      group: participant.group_number,
    };
  }

  private updatePresence(participantId: string, state: "online" | "offline"): void {
    this.ctx.storage.sql.exec(
      "UPDATE participants SET connection_state = ?, last_seen_at = ? WHERE id = ?",
      state,
      nowIso(),
      participantId,
    );
    const message: SocketServerMessage = {
      type: "PRESENCE",
      participantId,
      connectionState: state,
    };
    this.broadcast(message);
  }

  private broadcastUpdate(event: RoomEvent): void {
    this.broadcast({ type: "ROOM_UPDATED", event: learnerEvent(event), roomVersion: event.roomVersion });
  }

  private broadcast(message: SocketServerMessage): void {
    const encoded = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(encoded);
      } catch (error) {
        console.error(
          JSON.stringify({ message: "websocket send failed", error: error instanceof Error ? error.message : String(error) }),
        );
      }
    }
  }
}
