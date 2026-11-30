import { z } from "zod";

export type JsonValue = string | number | boolean | null | { [key: string]: JsonValue } | JsonValue[];

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
	z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValueSchema), z.record(z.string(), JsonValueSchema)]),
);

export const JsonObjectSchema = z.record(z.string(), JsonValueSchema);

export const CHAT_ROLE = { USER: "user", ASSISTANT: "assistant", SYSTEM: "system" } as const;
export const USER_ROLE = { STUDENT: "student", INSTRUCTOR: "instructor" } as const;

export const ChatRoleSchema = z.enum(CHAT_ROLE);

export const ChatPapelSchema = z.enum(["usuario", "assistente", "sistema"]);

export const UserRoleSchema = z.enum(USER_ROLE);

export type JsonObject = z.infer<typeof JsonObjectSchema>;
export type ChatRole = z.infer<typeof ChatRoleSchema>;
export type ChatPapel = z.infer<typeof ChatPapelSchema>;
export type UserRole = z.infer<typeof UserRoleSchema>;
