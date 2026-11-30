import type { UiLocale } from "@rehearsal/shared";

export const studentJoinPageDictionary = {
	en: {
		studentJoinPageTitle: "Join with code",
		studentJoinBackNavigationLabel: "My rehearsals",
		studentJoinPageDescription:
			"Use the invitation code shared by your instructor. It is required only the first time you enter a room.",
		studentJoinInvitationCodeFieldLabel: "Invitation code",
		studentJoinInvitationCodePlaceholder: "e.g. interview-2026",
		studentJoinInvitationCodeRequiredError: "Enter the invitation code.",
		studentJoinRoomFailureMessage: "Could not join right now. Try again.",
		studentJoinSubmittingStatusLabel: "Joining…",
		studentJoinSubmitActionLabel: "Join room",
		studentJoinCancelActionLabel: "Cancel",
	},
	"pt-BR": {
		studentJoinPageTitle: "Entrar com código",
		studentJoinBackNavigationLabel: "Minhas rehearsals",
		studentJoinPageDescription:
			"Use o código de convite que o instrutor compartilhou. Ele é necessário apenas na primeira entrada de cada sala.",
		studentJoinInvitationCodeFieldLabel: "Código de convite",
		studentJoinInvitationCodePlaceholder: "ex.: entrevista-2026",
		studentJoinInvitationCodeRequiredError: "Informe o código de convite.",
		studentJoinRoomFailureMessage:
			"Não foi possível entrar agora. Tente novamente.",
		studentJoinSubmittingStatusLabel: "Entrando…",
		studentJoinSubmitActionLabel: "Entrar na sala",
		studentJoinCancelActionLabel: "Cancelar",
	},
} satisfies Record<UiLocale, Record<string, string>>;
