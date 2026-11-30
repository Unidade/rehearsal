import { z } from "zod";
import { StudentRehearsalStatusSchema } from "../types/lifecycle.js";

/** A Rehearsal on the Student's own dashboard. */
export const StudentRehearsalSummarySchema = z.object({
	rehearsalId: z.string(),
	roomId: z.string(),
	roomName: z.string(),
	status: StudentRehearsalStatusSchema,
	startedAt: z.iso.datetime().nullable(),
	completedAt: z.iso.datetime().nullable(),
	dueAt: z.iso.datetime().nullable(),
	/** When the Instructor last recorded the overall review. */
	reviewedAt: z.iso.datetime().nullable(),
	/** When the Instructor last rated one of the Student's free-text answers. */
	activityResponsesReviewedAt: z.iso.datetime().nullable(),
	messageCount: z.number().int().nonnegative(),
	activityCount: z.number().int().nonnegative(),
	activityResponseCount: z.number().int().nonnegative(),
});
export type StudentRehearsalSummary = z.infer<typeof StudentRehearsalSummarySchema>;

export const StudentRehearsalDashboardSchema = z.object({
	rehearsals: z.array(StudentRehearsalSummarySchema),
});
export type StudentRehearsalDashboard = z.infer<typeof StudentRehearsalDashboardSchema>;

/** Instructor-driven account creation. Students never self-register. */
export const StudentProvisioningCommandSchema = z.strictObject({
	name: z.string().trim().min(1),
	email: z.string().trim().pipe(z.email()),
	password: z.string().min(8),
});
export type StudentProvisioningCommand = z.infer<typeof StudentProvisioningCommandSchema>;

/** The provisioned account, without its credential. */
export const ProvisionedStudentSchema = z.object({
	id: z.string(),
	name: z.string(),
	email: z.string(),
});
export type ProvisionedStudent = z.infer<typeof ProvisionedStudentSchema>;
