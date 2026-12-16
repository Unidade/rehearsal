import { STUDENT_REHEARSAL_STATUS } from "@rehearsal/shared";
import { describe, expect, it } from "vitest";
import { REHEARSAL_WORKSPACE_VIEW } from "@/lib/rehearsal-workspace-view";
import {
	presentStudentRehearsalStatus,
	STUDENT_DASHBOARD_SECTION,
} from "@/lib/student-rehearsal-status-presentation";
import { studentPageDictionary } from "@/localization/dictionaries/student";

const everyStudentRehearsalStatus = Object.values(STUDENT_REHEARSAL_STATUS);

describe("Student Rehearsal status presentation", () => {
	it("translates every status label, hint, and action in every locale", () => {
		for (const status of everyStudentRehearsalStatus) {
			const presentation = presentStudentRehearsalStatus(status);
			for (const dictionary of Object.values(studentPageDictionary)) {
				for (const token of [
					presentation.labelToken,
					presentation.hintToken,
					presentation.actionLabelToken,
				])
					expect(dictionary[token].trim(), `${status} ${token}`).not.toBe("");
			}
		}
	});

	it("keeps unfinished Rehearsals open and read-only ones in the history", () => {
		const sectionByStatus = Object.fromEntries(
			everyStudentRehearsalStatus.map((status) => [
				status,
				presentStudentRehearsalStatus(status).dashboardSection,
			]),
		);
		expect(sectionByStatus).toEqual({
			[STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE]:
				STUDENT_DASHBOARD_SECTION.CONTINUE,
			[STUDENT_REHEARSAL_STATUS.CONVERSATION_IN_PROGRESS]:
				STUDENT_DASHBOARD_SECTION.CONTINUE,
			[STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING]:
				STUDENT_DASHBOARD_SECTION.CONTINUE,
			[STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE]:
				STUDENT_DASHBOARD_SECTION.CONTINUE,
			[STUDENT_REHEARSAL_STATUS.COMPLETED]: STUDENT_DASHBOARD_SECTION.HISTORY,
			[STUDENT_REHEARSAL_STATUS.EXPIRED]: STUDENT_DASHBOARD_SECTION.HISTORY,
			[STUDENT_REHEARSAL_STATUS.ARCHIVED]: STUDENT_DASHBOARD_SECTION.HISTORY,
		});
	});

	it("opens the Activities view once the conversation time has ended", () => {
		const statusesOpeningActivities = everyStudentRehearsalStatus.filter(
			(status) =>
				presentStudentRehearsalStatus(status).workspaceView ===
				REHEARSAL_WORKSPACE_VIEW.ACTIVITIES,
		);
		expect(statusesOpeningActivities).toEqual([
			STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING,
			STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE,
		]);
	});
});
