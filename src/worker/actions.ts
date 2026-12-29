import { MAX_GROUP_NUMBER } from "../shared/quiz";
import { z } from "zod";

const phaseSchema = z.enum(["LOBBY", "ROLES", "TOPOLOGY", "ADDRESSING", "PROTOCOL", "DIAGNOSIS", "REFLECTION"]);
const roleSchema = z.enum(["CLIENT_PC", "ACCESS_POINT", "L2_SWITCH", "ROUTER", "DNS_SERVER", "WEB_SERVER", "OBSERVER"]);
const faultSchema = z.enum(["AP_DOWN", "CABLE_CUT", "BAD_GATEWAY", "DNS_DOWN", "ROUTE_MISSING", "CERT_ERROR", "WEB_DOWN"]);
const diagnosticSchema = z.enum(["PING", "NSLOOKUP", "TRACEROUTE", "HTTPS"]);

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CHANGE_PHASE"), phase: phaseSchema }).strict(),
  z.object({ type: z.literal("ASSIGN_ROLE"), participantId: z.string().min(1).max(80), role: roleSchema }).strict(),
  z.object({ type: z.literal("TOGGLE_LINK"), linkId: z.string().min(1).max(80) }).strict(),
  z
    .object({
      type: z.literal("CONFIGURE_INTERFACE"),
      address: z.string().min(7).max(15),
      prefix: z.number().int().min(1).max(30),
      gateway: z.string().min(7).max(15),
      dns: z.string().min(7).max(15),
    })
    .strict(),
  z.object({ type: z.literal("ADVANCE_PROTOCOL"), decision: z.string().trim().min(1).max(500) }).strict(),
  z.object({ type: z.literal("RESET_PROTOCOL") }).strict(),
  z.object({ type: z.literal("INJECT_FAULT"), faultType: faultSchema }).strict(),
  z.object({ type: z.literal("CLEAR_FAULT"), faultType: faultSchema.optional() }).strict(),
  z
    .object({
      type: z.literal("RUN_DIAGNOSTIC"),
      tool: diagnosticSchema,
      target: z.string().trim().min(1).max(120),
    })
    .strict(),
  z
    .object({
      type: z.literal("SUBMIT_EXPLANATION"),
      diagnosticId: z.string().min(1).max(80).optional(),
      role: roleSchema.optional(),
      phase: phaseSchema,
      text: z.string().trim().min(10).max(1000),
    })
    .strict(),
  z
    .object({
      type: z.literal("SUBMIT_REFLECTION"),
      promptId: z.string().trim().min(1).max(80),
      text: z.string().trim().min(10).max(3000),
    })
    .strict(),
  z.object({ type: z.literal("TEACHER_MESSAGE"), text: z.string().trim().min(1).max(240) }).strict(),
  z.object({ type: z.literal("START_QUIZ") }).strict(),
  z.object({ type: z.literal("END_QUIZ") }).strict(),
  z.object({ type: z.literal("RESET_QUIZ") }).strict(),
  z.object({ type: z.literal("ANSWER_QUIZ"), questionId: z.string().min(1).max(80), choiceIndex: z.number().int().nonnegative().max(20) }).strict(),
  z.object({ type: z.literal("SET_GROUP"), group: z.number().int().min(1).max(MAX_GROUP_NUMBER) }).strict(),
]);

export const actionEnvelopeSchema = z
  .object({
    roomVersion: z.number().int().nonnegative(),
    action: actionSchema,
  })
  .strict();
