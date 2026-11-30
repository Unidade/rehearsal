import type { UiLocale } from "@rehearsal/shared";

export const studentPageDictionary = {
	en: {
		studentDashboardPageTitle: "My rehearsals",
		studentDashboardPageDescription:
			"Resume an ongoing practice or review what you have completed.",
		studentDashboardJoinRoomActionLabel: "Join with code",
		studentDashboardInProgressSummaryLabel: "In progress",
		studentDashboardCompletedSummaryLabel: "Completed",
		studentDashboardTotalRoomsSummaryLabel: "Total rooms",
		studentDashboardContinueSectionLabel: "Continue",
		studentDashboardHistorySectionLabel: "History",
		studentDashboardNoOpenRehearsalsMessage: "No open rehearsals right now.",
		studentDashboardNothingCompletedMessage: "Nothing completed yet.",
	},
	"pt-BR": {
		studentDashboardPageTitle: "Minhas rehearsals",
		studentDashboardPageDescription:
			"Retome uma prática em andamento ou revise o que você já concluiu.",
		studentDashboardJoinRoomActionLabel: "Entrar com código",
		studentDashboardInProgressSummaryLabel: "Em andamento",
		studentDashboardCompletedSummaryLabel: "Concluídas",
		studentDashboardTotalRoomsSummaryLabel: "Total de salas",
		studentDashboardContinueSectionLabel: "Continuar",
		studentDashboardHistorySectionLabel: "Histórico",
		studentDashboardNoOpenRehearsalsMessage:
			"Nenhuma rehearsal aberta no momento.",
		studentDashboardNothingCompletedMessage: "Nada concluído ainda.",
	},
} satisfies Record<UiLocale, Record<string, string>>;

export type StudentPageToken = keyof (typeof studentPageDictionary)["en"];
