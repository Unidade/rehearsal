import type { StudentRehearsalStatus } from "@rehearsal/shared";
import { presentStudentRehearsalStatus } from "@/lib/student-rehearsal-status-presentation";
import { cn } from "@/lib/utils";
import { studentPageDictionary, usePageTranslations } from "@/localization";

export function StudentRehearsalStatusBadge({
	status,
}: {
	status: StudentRehearsalStatus;
}) {
	const t = usePageTranslations(studentPageDictionary);
	const presentation = presentStudentRehearsalStatus(status);
	return (
		<span
			className={cn(
				"inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
				presentation.badgeClassName,
			)}
		>
			{t[presentation.labelToken]}
		</span>
	);
}
