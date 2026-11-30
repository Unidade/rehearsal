import { createFileRoute, redirect } from "@tanstack/react-router";
import { InstructorShell } from "@/components/instructor/instructor-shell";
import {
	SettingsPage,
	type SettingsPageContent,
} from "@/components/settings/settings-page";
import {
	instructorSettingsPageDictionary,
	usePageTranslations,
} from "@/localization";

export const Route = createFileRoute("/_authenticated/instructor/settings")({
	beforeLoad: ({ context }) => {
		if (context.actor.role !== "instructor")
			throw redirect({ to: "/forbidden", replace: true });
	},
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorSettingsPageDictionary[match.context.locale].instructorSettingsPageTitle} | Rehearsal`,
			},
		],
	}),
	component: InstructorSettingsPage,
});

function InstructorSettingsPage() {
	const { actor } = Route.useRouteContext();
	const translations = usePageTranslations(instructorSettingsPageDictionary);
	const content: SettingsPageContent = {
		settingsPageTitle: translations.instructorSettingsPageTitle,
		settingsPageDescription: translations.instructorSettingsPageDescription,
		settingsPageLanguageFieldLabel:
			translations.instructorSettingsLanguageFieldLabel,
		settingsPageLanguageFieldDescription:
			translations.instructorSettingsLanguageFieldDescription,
		settingsPageEnglishOptionLabel:
			translations.instructorSettingsEnglishOptionLabel,
		settingsPageBrazilianPortugueseOptionLabel:
			translations.instructorSettingsBrazilianPortugueseOptionLabel,
		settingsPageSavingStatusLabel:
			translations.instructorSettingsSavingStatusLabel,
		settingsPageLanguageSavedMessage:
			translations.instructorSettingsLanguageSavedMessage,
		settingsPageLanguageSaveFailureMessage:
			translations.instructorSettingsLanguageSaveFailureMessage,
	};
	return (
		<InstructorShell email={actor.email}>
			<SettingsPage content={content} />
		</InstructorShell>
	);
}
