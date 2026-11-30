import { createFileRoute, redirect } from "@tanstack/react-router";
import { StudentShell } from "@/components/student/student-shell";
import {
	SettingsPage,
	type SettingsPageContent,
} from "@/components/settings/settings-page";
import {
	studentSettingsPageDictionary,
	usePageTranslations,
} from "@/localization";

export const Route = createFileRoute("/_authenticated/student/settings")({
	beforeLoad: ({ context }) => {
		if (context.actor.role !== "student")
			throw redirect({ to: "/forbidden", replace: true });
	},
	head: ({ match }) => ({
		meta: [
			{
				title: `${studentSettingsPageDictionary[match.context.locale].studentSettingsPageTitle} | Rehearsal`,
			},
		],
	}),
	component: StudentSettingsPage,
});

function StudentSettingsPage() {
	const { actor } = Route.useRouteContext();
	const translations = usePageTranslations(studentSettingsPageDictionary);
	const content: SettingsPageContent = {
		settingsPageTitle: translations.studentSettingsPageTitle,
		settingsPageDescription: translations.studentSettingsPageDescription,
		settingsPageLanguageFieldLabel:
			translations.studentSettingsLanguageFieldLabel,
		settingsPageLanguageFieldDescription:
			translations.studentSettingsLanguageFieldDescription,
		settingsPageEnglishOptionLabel:
			translations.studentSettingsEnglishOptionLabel,
		settingsPageBrazilianPortugueseOptionLabel:
			translations.studentSettingsBrazilianPortugueseOptionLabel,
		settingsPageSavingStatusLabel:
			translations.studentSettingsSavingStatusLabel,
		settingsPageLanguageSavedMessage:
			translations.studentSettingsLanguageSavedMessage,
		settingsPageLanguageSaveFailureMessage:
			translations.studentSettingsLanguageSaveFailureMessage,
	};
	return (
		<StudentShell email={actor.email}>
			<SettingsPage content={content} />
		</StudentShell>
	);
}
