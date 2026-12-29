import type { CreateRoomRequest, ParticipantPublic, RoleId, ViewerContext } from "./types";

export const MIN_CLASSROOM_GROUP_SIZE = 2;
export const MAX_CLASSROOM_GROUP_SIZE = 6;
export const MAX_CLASSROOM_BATCH_SIZE = 10;

export function classroomRoomTitle(baseTitle: string, index: number, roomCount: number): string {
  const normalized = baseTitle.trim();
  return roomCount === 1 ? normalized : `${normalized} ${index + 1}班`;
}

export function buildClassroomRoomRequests(
  baseTitle: string,
  roomCount: number,
  capacity: number,
  targetUrl: string,
): CreateRoomRequest[] {
  if (!baseTitle.trim()) throw new Error("授業名を入力してください。");
  if (!Number.isInteger(roomCount) || roomCount < 1 || roomCount > MAX_CLASSROOM_BATCH_SIZE) {
    throw new Error(`作る部屋数は1〜${MAX_CLASSROOM_BATCH_SIZE}部屋で指定してください。`);
  }
  if (!Number.isInteger(capacity) || capacity < MIN_CLASSROOM_GROUP_SIZE || capacity > MAX_CLASSROOM_GROUP_SIZE) {
    throw new Error(`1部屋の定員は${MIN_CLASSROOM_GROUP_SIZE}〜${MAX_CLASSROOM_GROUP_SIZE}人で指定してください。`);
  }
  const suffixLength = roomCount === 1 ? 0 : ` ${roomCount}班`.length;
  const limit = 80 - suffixLength;
  if (baseTitle.trim().length > limit) throw new Error(`授業名は${limit}文字以内で入力してください。`);
  if (!targetUrl.trim()) throw new Error("学習対象URLを入力してください。");

  return Array.from({ length: roomCount }, (_, index) => ({
    title: classroomRoomTitle(baseTitle, index, roomCount),
    capacity,
    scenario: "STANDARD_WEB_ACCESS",
    learningMode: "CLASSROOM",
    targetUrl: targetUrl.trim(),
  }));
}

export const LINK_ROLES: RoleId[] = ["ACCESS_POINT", "L2_SWITCH", "ROUTER"];

// An absent role is shared. A disconnected learner keeps their seat, and only
// classmates who are actually connected may stand in until they return.
export function canOperate(
  participants: ParticipantPublic[],
  viewer: ViewerContext,
  roles: RoleId[],
): boolean {
  if (viewer.kind === "teacher" || (viewer.role && roles.includes(viewer.role))) return true;
  const assigned = participants.filter((p) => roles.includes(p.role));
  if (!assigned.length) return true;
  return !assigned.some((p) => p.connectionState === "online")
    && participants.some((p) => p.id === viewer.participantId && p.connectionState === "online");
}
