import type { GroupNumber, QuizState, QuizAnswer, QuizParticipantScore, QuizGroupScore } from "./quiz";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive;

export type LearningMode = "CLASSROOM" | "SOLO" | "QUIZ";

export type RoomPhase =
  | "LOBBY"
  | "ROLES"
  | "TOPOLOGY"
  | "ADDRESSING"
  | "PROTOCOL"
  | "DIAGNOSIS"
  | "REFLECTION";

export type RoleId =
  | "CLIENT_PC"
  | "ACCESS_POINT"
  | "L2_SWITCH"
  | "ROUTER"
  | "DNS_SERVER"
  | "WEB_SERVER"
  | "OBSERVER";

export type DeviceType =
  | "pc"
  | "access-point"
  | "switch"
  | "router"
  | "internet"
  | "dns"
  | "web";

export type FaultType =
  | "AP_DOWN"
  | "CABLE_CUT"
  | "BAD_GATEWAY"
  | "DNS_DOWN"
  | "ROUTE_MISSING"
  | "CERT_ERROR"
  | "WEB_DOWN";

export type DiagnosticTool = "PING" | "NSLOOKUP" | "TRACEROUTE" | "HTTPS";

export interface RoleDefinition {
  id: RoleId;
  label: string;
  shortLabel: string;
  description: string;
  observes: string[];
  accent: string;
}

export interface PhaseDefinition {
  id: RoomPhase;
  index: number;
  label: string;
  shortLabel: string;
  instruction: string;
}

export interface DeviceDefinition {
  id: string;
  type: DeviceType;
  label: string;
  role: RoleId | null;
  address?: string;
}

export interface TopologyLink {
  id: string;
  from: string;
  to: string;
  medium: "Wi-Fi" | "Ethernet" | "仮想WAN";
  up: boolean;
}

export interface InterfaceConfig {
  address: string;
  prefix: number;
  gateway: string;
  dns: string;
}

export interface LearningTarget {
  /** 教員が指定し、正規化された学習対象のHTTPS URL */
  url: string;
  /** DNSへ問い合わせたホスト名 */
  hostname: string;
  /** WebサーバへGETで要求するパスとクエリ */
  requestTarget: string;
  /** 部屋作成時の実DNS問い合わせで返ったすべてのIPv4アドレス */
  ipv4Addresses: string[];
  /** 学習モデルで経路表示に使う、回答の先頭のIPv4アドレス */
  primaryIpv4: string;
  /** Aレコードをキャッシュできる秒数 */
  dnsTtl: number;
  /** DNS問い合わせを実行した日時 */
  resolvedAt: string;
  /** 問い合わせに使った公開DNSリゾルバ */
  resolver: string;
}

export interface ProtocolLayer {
  id: "application" | "security" | "transport" | "network" | "link";
  label: string;
  value: string;
  visibleTo: RoleId[];
}

export interface ProtocolStep {
  id: string;
  index: number;
  protocol: "ARP" | "DNS" | "TCP" | "TLS" | "HTTPS";
  title: string;
  description: string;
  actorRole: RoleId;
  nodeId: string;
  eventType: "CREATE_PACKET" | "FORWARD_PACKET" | "CHANGE_PROTOCOL";
  layers: ProtocolLayer[];
  ttl: number;
}

export interface ActiveFault {
  type: FaultType;
  target: string;
  symptom: string;
  injectedAt: string;
}

export interface DiagnosticResult {
  id: string;
  tool: DiagnosticTool;
  target: string;
  success: boolean;
  output: string[];
  inference: string;
  observations?: Partial<Record<RoleId, string>>;
  investigation?: number;
  attempt?: number;
  createdAt: string;
  actorId: string;
}

export interface ParticipantPublic {
  id: string;
  displayName: string;
  /** 入室時に本人が選ぶ班。0 は班なし */
  group: GroupNumber;
  role: RoleId;
  connectionState: "online" | "offline";
  joinedAt: string;
  lastSeenAt: string;
}

export interface RoomEvent {
  id: number;
  roomVersion: number;
  type: string;
  actor: string;
  summary: string;
  payload: Record<string, JsonValue>;
  createdAt: string;
}

export interface ReflectionResponse {
  participantId: string;
  promptId: string;
  response: string;
  submittedAt: string;
}

export type DiagnosticEvidence = Pick<DiagnosticResult, "id" | "investigation" | "attempt" | "tool" | "target">;

export interface SharedExplanation {
  evidence?: DiagnosticEvidence;
  role?: RoleId;
  protocolRun?: number;
  participantId: string;
  displayName: string;
  phase: RoomPhase;
  text: string;
  submittedAt: string;
}

export interface RoomPublicState {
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
  teacherMessage: string;
  learningTarget: LearningTarget;
  participants: ParticipantPublic[];
  devices: DeviceDefinition[];
  links: TopologyLink[];
  interfaceConfig: InterfaceConfig;
  protocolIndex: number;
  protocolRun?: number;
  diagnosisRound?: number;
  configured?: boolean;
  activeFaults: ActiveFault[];
  observedSymptoms: string[];
  diagnostics: DiagnosticResult[];
  latestEvents: RoomEvent[];
  /** これまでの授業で扱った内容を確認するクイズの進行状態 */
  quiz: QuizState;
}

export interface ViewerContext {
  kind: "teacher" | "participant";
  participantId?: string;
  displayName: string;
  role?: RoleId;
  group?: GroupNumber;
}

export interface RoomSnapshot {
  room: RoomPublicState;
  viewer: ViewerContext;
  reflections: ReflectionResponse[];
  explanations: SharedExplanation[];
  /** 閲覧者本人の確定済み初回回答。教員には空配列 */
  myQuizAnswers: QuizAnswer[];
  /** 閲覧者自身のスコア。教員として見ているときは undefined */
  myQuizScore?: QuizParticipantScore;
  /** 閲覧者が属する班のスコア。班なし・教員のときは undefined */
  myGroupQuizScore?: QuizGroupScore;
  /** 回答のある全班のスコア。班どうしの比較に使う */
  groupQuizScores: QuizGroupScore[];
  /** 参加者ごとのスコア一覧。教員のみ */
  quizScoreboard?: QuizParticipantScore[];
  /** 教員だけが見られる設問別の匿名集計 */
  quizQuestionStats?: Array<{ questionId: string; answered: number; correct: number; choiceCounts: number[] }>;
}

export interface CreateRoomRequest {
  title: string;
  capacity: number;
  scenario: "STANDARD_WEB_ACCESS";
  learningMode: LearningMode;
  targetUrl?: string;
  displayName?: string;
}

export interface CreateRoomResponse {
  code: string;
  teacherToken: string;
  expiresAt: string;
  learningTarget: LearningTarget;
  participantId?: string;
  participantToken?: string;
}

export interface JoinRoomRequest {
  displayName: string;
  /** 入室応答が届くまで同じタブで保持する秘密の再試行キー */
  joinKey?: string;
  /** 1以上の安全整数。知識確認では必須。それ以外で省略・0 は班なし */
  group?: GroupNumber;
}

export interface JoinRoomResponse {
  code: string;
  participantId: string;
  participantToken: string;
  role: RoleId;
  group: GroupNumber;
}

export type ClientAction =
  | { type: "CHANGE_PHASE"; phase: RoomPhase }
  | { type: "ASSIGN_ROLE"; participantId: string; role: RoleId }
  | { type: "TOGGLE_LINK"; linkId: string }
  | {
      type: "CONFIGURE_INTERFACE";
      address: string;
      prefix: number;
      gateway: string;
      dns: string;
    }
  | { type: "ADVANCE_PROTOCOL"; decision: string }
  | { type: "RESET_PROTOCOL" }
  | { type: "INJECT_FAULT"; faultType: FaultType }
  | { type: "CLEAR_FAULT"; faultType?: FaultType }
  | { type: "RUN_DIAGNOSTIC"; tool: DiagnosticTool; target: string }
  | { type: "SUBMIT_EXPLANATION"; phase: RoomPhase; text: string; diagnosticId?: string; role?: RoleId }
  | { type: "SUBMIT_REFLECTION"; promptId: string; text: string }
  | { type: "TEACHER_MESSAGE"; text: string }
  | { type: "START_QUIZ" }
  | { type: "ANSWER_QUIZ"; questionId: string; choiceIndex: number }
  | { type: "END_QUIZ" }
  | { type: "RESET_QUIZ" }
  | { type: "SET_GROUP"; group: GroupNumber };

export interface ActionEnvelope {
  roomVersion: number;
  action: ClientAction;
}

export type SocketClientMessage =
  | {
      type: "ACTION";
      requestId: string;
      roomVersion: number;
      action: ClientAction;
    }
  | { type: "PING"; lastEventId: number };

export type SocketServerMessage =
  | { type: "SNAPSHOT"; snapshot: RoomSnapshot }
  | { type: "ROOM_UPDATED"; event: RoomEvent; roomVersion: number }
  | {
      type: "PRESENCE";
      participantId: string;
      connectionState: "online" | "offline";
    }
  | { type: "ACK"; requestId: string; roomVersion: number }
  | { type: "PONG"; roomVersion: number }
  | { type: "ERROR"; requestId?: string; message: string; roomVersion?: number };

export interface ApiErrorBody {
  error: string;
  requestId?: string;
  details?: string[];
}

export interface RoomExportData {
  room: Omit<RoomPublicState, "latestEvents">;
  events: RoomEvent[];
  reflections: ReflectionResponse[];
  explanations: SharedExplanation[];
  quizAnswers: import("./quiz").QuizAnswer[];
}
