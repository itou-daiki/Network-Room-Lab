import { MAX_CLASSROOM_BATCH_SIZE } from "../shared/classroom";
import type { LearningTarget } from "../shared/types";
import { localRooms } from "./roomStorage";

export interface CreatedTeacherRoom {
  code: string;
  teacherToken: string;
  title: string;
  capacity: number;
  learningTarget: LearningTarget;
  expiresAt: string;
}

const CREATED_ROOMS_STORAGE_KEY = "network-room-lab.teacher-rooms.v1";

function readBatch(data: unknown): CreatedTeacherRoom[] {
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is CreatedTeacherRoom => Boolean(
      item && typeof item === "object" &&
      typeof item.code === "string" && typeof item.teacherToken === "string" &&
      typeof item.title === "string" && typeof item.capacity === "number" &&
      typeof item.learningTarget?.url === "string" && typeof item.learningTarget.hostname === "string" &&
      Array.isArray(item.learningTarget.ipv4Addresses) && typeof item.learningTarget.primaryIpv4 === "string" &&
      typeof item.expiresAt === "string" && Date.parse(item.expiresAt) > Date.now(),
  )).slice(0, MAX_CLASSROOM_BATCH_SIZE);
}

export function readTeacherBatches(): CreatedTeacherRoom[][] {
  try {
    const stored: unknown = JSON.parse(localRooms.getItem(CREATED_ROOMS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    // Older clients saved only a single list of rooms.
    const batches = Array.isArray(stored[0]) ? stored : [stored];
    return batches.map(readBatch).filter(batch => batch.length > 0);
  } catch {
    return [];
  }
}

export function rememberBatch(rooms: CreatedTeacherRoom[]) {
  // Save after every response, even if the next creation fails or the tab closes.
  // Read the current list so that creating rooms in another tab is safe too.
  const batches = [rooms, ...readTeacherBatches().filter(batch => batch[0]?.code !== rooms[0]?.code)];
  localRooms.setItem(CREATED_ROOMS_STORAGE_KEY, JSON.stringify(batches));
  return batches;
}
