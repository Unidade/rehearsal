import { StudentRehearsalDashboardSchema } from "@rehearsal/shared/contracts/student";
import { requestRehearsalApi } from "@/lib/api-client";

export function listStudentRehearsals(signal?: AbortSignal) {
	return requestRehearsalApi({
		path: "/api/student/rehearsals",
		responseSchema: StudentRehearsalDashboardSchema,
		signal,
	});
}
