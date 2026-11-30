import { z } from "zod";

/** Who spoke a persisted Rehearsal message. */
export const REHEARSAL_MESSAGE_ROLE = {
  STUDENT: "student",
  STAKEHOLDER: "stakeholder",
  SYSTEM: "system",
} as const;

/** Whether the API produced a message itself or recorded what a client reported. */
export const REHEARSAL_MESSAGE_PROVENANCE = {
  SERVER_ATTESTED: "server_attested",
  CLIENT_REPORTED: "client_reported",
} as const;

export const REHEARSAL_MESSAGE_MODALITY = {
  TEXT: "text",
  VOICE: "voice",
  NONE: "none",
} as const;
export const REHEARSAL_MESSAGE_PURPOSE = {
  OPENING: "opening",
  TURN: "turn",
  SYSTEM: "system",
} as const;
export const REHEARSAL_MESSAGE_RECORDING_SOURCE = {
  API: "api",
  LIVE_AGENT: "live_agent",
} as const;
export const RehearsalMessageModalitySchema = z.enum(
  REHEARSAL_MESSAGE_MODALITY,
);
export const RehearsalMessageRecordingSourceSchema = z.enum(
  REHEARSAL_MESSAGE_RECORDING_SOURCE,
);

export const RehearsalMessageRoleSchema = z.enum(REHEARSAL_MESSAGE_ROLE);
export const RehearsalMessageProvenanceSchema = z.enum(
  REHEARSAL_MESSAGE_PROVENANCE,
);
/** The turns a live conversation appends; system messages never come from a speaker. */
export const RehearsalSpokenMessageRoleSchema = z.enum([
  REHEARSAL_MESSAGE_ROLE.STUDENT,
  REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
]);

/**
 * The browser's identity for one typed submission. It travels with every send
 * of that submission, so the API stores it once and the browser reconciles the
 * stored message by identity, never by text.
 */
export const RehearsalTypedMessageClientIdSchema = z.uuid();

/** The LiveKit text-stream attribute that carries the client id on `lk.chat`. */
export const REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE =
  "rehearsal.typed_message_client_id";
/** The Agent acknowledges a stored typed message to the Student on this topic, with its client id. */
export const REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC =
  "rehearsal.typed_message_persisted";

export type RehearsalTypedMessageClientId = z.infer<
  typeof RehearsalTypedMessageClientIdSchema
>;
export type RehearsalMessageRole = z.infer<typeof RehearsalMessageRoleSchema>;
export type RehearsalMessageProvenance = z.infer<
  typeof RehearsalMessageProvenanceSchema
>;
export type RehearsalSpokenMessageRole = z.infer<
  typeof RehearsalSpokenMessageRoleSchema
>;
