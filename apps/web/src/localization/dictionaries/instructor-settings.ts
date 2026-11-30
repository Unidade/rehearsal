import type { UiLocale } from "@rehearsal/shared";

export const instructorSettingsPageDictionary = {
	en: {
		instructorSettingsPageTitle: "Settings",
		instructorSettingsPageDescription:
			"Manage your Rehearsal account preferences.",
		instructorSettingsLanguageFieldLabel: "Language",
		instructorSettingsLanguageFieldDescription:
			"Choose the language used across Rehearsal.",
		instructorSettingsEnglishOptionLabel: "English",
		instructorSettingsBrazilianPortugueseOptionLabel: "Português (Brasil)",
		instructorSettingsSavingStatusLabel: "Saving…",
		instructorSettingsLanguageSavedMessage: "Language updated.",
		instructorSettingsLanguageSaveFailureMessage:
			"Could not update your language. Try again.",
	},
	"pt-BR": {
		instructorSettingsPageTitle: "Configurações",
		instructorSettingsPageDescription:
			"Gerencie as preferências da sua conta Rehearsal.",
		instructorSettingsLanguageFieldLabel: "Idioma",
		instructorSettingsLanguageFieldDescription:
			"Escolha o idioma usado no Rehearsal.",
		instructorSettingsEnglishOptionLabel: "English",
		instructorSettingsBrazilianPortugueseOptionLabel: "Português (Brasil)",
		instructorSettingsSavingStatusLabel: "Salvando…",
		instructorSettingsLanguageSavedMessage: "Idioma atualizado.",
		instructorSettingsLanguageSaveFailureMessage:
			"Não foi possível atualizar o idioma. Tente novamente.",
	},
} satisfies Record<UiLocale, Record<string, string>>;
