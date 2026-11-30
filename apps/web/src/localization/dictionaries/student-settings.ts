import type { UiLocale } from "@rehearsal/shared";

export const studentSettingsPageDictionary = {
	en: {
		studentSettingsPageTitle: "Settings",
		studentSettingsPageDescription:
			"Manage your Rehearsal account preferences.",
		studentSettingsLanguageFieldLabel: "Language",
		studentSettingsLanguageFieldDescription:
			"Choose the language used across Rehearsal.",
		studentSettingsEnglishOptionLabel: "English",
		studentSettingsBrazilianPortugueseOptionLabel: "Português (Brasil)",
		studentSettingsSavingStatusLabel: "Saving…",
		studentSettingsLanguageSavedMessage: "Language updated.",
		studentSettingsLanguageSaveFailureMessage:
			"Could not update your language. Try again.",
	},
	"pt-BR": {
		studentSettingsPageTitle: "Configurações",
		studentSettingsPageDescription:
			"Gerencie as preferências da sua conta Rehearsal.",
		studentSettingsLanguageFieldLabel: "Idioma",
		studentSettingsLanguageFieldDescription:
			"Escolha o idioma usado no Rehearsal.",
		studentSettingsEnglishOptionLabel: "English",
		studentSettingsBrazilianPortugueseOptionLabel: "Português (Brasil)",
		studentSettingsSavingStatusLabel: "Salvando…",
		studentSettingsLanguageSavedMessage: "Idioma atualizado.",
		studentSettingsLanguageSaveFailureMessage:
			"Não foi possível atualizar o idioma. Tente novamente.",
	},
} satisfies Record<UiLocale, Record<string, string>>;
