import { z } from "zod";
import {
  RoomCommandSchema,
  RoomLifecycleStateSchema,
  RoomPublicationRequirementSchema,
} from "../types/lifecycle.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";

/** A Room as its owner or one of its Students sees it. */
export const RoomSchema = z.object({
  id: z.string(),
  name: z.string(),
  instructorId: z.string(),
  /** Only the owning Instructor receives it; Students get null. */
  invitationCode: z.string().nullable(),
  lifecycleState: RoomLifecycleStateSchema,
  dueAt: z.iso.datetime().nullable(),
  authoringTimezone: z.string().nullable(),
  conversationDurationSeconds: z.number().int().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  archivedAt: z.iso.datetime().nullable(),
  lifecycleVersion: z.number().int(),
  /**
   * The commands the API would accept from the owning Instructor in the Room's
   * current state. The browser renders actions from this list; Students get [].
   */
  allowedCommands: z.array(RoomCommandSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Room = z.infer<typeof RoomSchema>;

export const RoomListSchema = z.array(RoomSchema);

export const ArchivedRoomSchema = RoomSchema.extend({
  archivedRehearsalCount: z.number().int().nonnegative(),
});
export type ArchivedRoom = z.infer<typeof ArchivedRoomSchema>;

export const RoomPathParametersSchema = z.object({ id: z.string().min(1) });

export const RoomDraftUpdateCommandSchema = z.strictObject({
  name: z.string().trim().min(1).optional(),
  invitationCode: z.string().trim().min(1).optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  authoringTimezone: z.string().trim().min(1).nullable().optional(),
  conversationDurationSeconds: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional(),
});
export type RoomDraftUpdateCommand = z.infer<
  typeof RoomDraftUpdateCommandSchema
>;

export const RoomPublicationCommandSchema = z.strictObject({
  dueAt: z.iso.datetime({ offset: true }),
  authoringTimezone: z.string().trim().min(1),
  conversationDurationSeconds: z.number().int().positive(),
});
export type RoomPublicationCommand = z.infer<
  typeof RoomPublicationCommandSchema
>;

export const RoomDueDateExtensionCommandSchema = z.strictObject({
  dueAt: z.iso.datetime({ offset: true }),
});
export type RoomDueDateExtensionCommand = z.infer<
  typeof RoomDueDateExtensionCommandSchema
>;

/**
 * Either answer is accepted so the owner-confirmation rule stays a domain
 * decision: an unconfirmed deletion is answered with the coded
 * `ROOM_DELETION_CONFIRMATION_REQUIRED`, not a validation failure. The body is
 * optional so a bodyless DELETE is refused the same way.
 */
export const RoomDeletionCommandSchema = z
  .strictObject({ confirmPermanentDataLoss: z.boolean().default(false) })
  .default({ confirmPermanentDataLoss: false });
export type RoomDeletionCommand = z.infer<typeof RoomDeletionCommandSchema>;

export const ROOM_LIFECYCLE_HTTP_ERROR_CODE = {
  ROOM_DUE_DATE_HAS_ELAPSED: "REHEARSAL_ROOM_DUE_DATE_HAS_ELAPSED",
  ROOM_DUE_DATE_MUST_BE_EXTENDED: "REHEARSAL_ROOM_DUE_DATE_MUST_BE_EXTENDED",
  ROOM_PUBLICATION_REQUIREMENTS_MISSING:
    "REHEARSAL_ROOM_PUBLICATION_REQUIREMENTS_MISSING",
  ROOM_CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE:
    "REHEARSAL_ROOM_CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE",
  ROOM_DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE:
    "REHEARSAL_ROOM_DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE",
  ROOM_CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE:
    "REHEARSAL_ROOM_CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE",
  ROOM_CANNOT_BE_EDITED_FROM_CURRENT_STATE:
    "REHEARSAL_ROOM_CANNOT_BE_EDITED_FROM_CURRENT_STATE",
  ROOM_CANNOT_BE_DELETED_FROM_CURRENT_STATE:
    "REHEARSAL_ROOM_CANNOT_BE_DELETED_FROM_CURRENT_STATE",
  ROOM_WITH_EVIDENCE_CANNOT_BE_DELETED:
    "REHEARSAL_ROOM_WITH_EVIDENCE_CANNOT_BE_DELETED",
  ROOM_DELETION_CONFIRMATION_REQUIRED:
    "REHEARSAL_ROOM_DELETION_CONFIRMATION_REQUIRED",
} as const;

const roomCurrentStateDetailFields = { currentState: RoomLifecycleStateSchema };
const roomIdentityDetailFields = { roomId: z.string() };

export const RoomLifecycleHttpErrorResponseSchema = z.discriminatedUnion(
  "code",
  [
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_HAS_ELAPSED,
      {
        dueAt: z.iso.datetime(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_MUST_BE_EXTENDED,
      {
        currentDueAt: z.iso.datetime(),
        requestedDueAt: z.iso.datetime(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_PUBLICATION_REQUIREMENTS_MISSING,
      {
        missingRequirements: z.array(RoomPublicationRequirementSchema),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE,
      roomCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE,
      roomCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE,
      roomCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_EDITED_FROM_CURRENT_STATE,
      roomCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_DELETED_FROM_CURRENT_STATE,
      roomCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_WITH_EVIDENCE_CANNOT_BE_DELETED,
      roomIdentityDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DELETION_CONFIRMATION_REQUIRED,
      roomIdentityDetailFields,
    ),
  ],
);
export type RoomLifecycleHttpErrorResponse = z.infer<
  typeof RoomLifecycleHttpErrorResponseSchema
>;
