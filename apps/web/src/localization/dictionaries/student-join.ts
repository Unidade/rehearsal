import type { UiLocale } from "@rehearsal/shared";

export const studentJoinPageDictionary = {
	en: {
		studentJoinPageTitle: "Join with code",
		studentJoinBackNavigationLabel: "My rooms",
		studentJoinPageDescription:
			"Enter the code from your instructor. You only need it the first time.",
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
		studentJoinBackNavigationLabel: "Minhas salas",
		studentJoinPageDescription:
			"Digite o código do instrutor. Você só precisa dele na primeira vez.",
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
