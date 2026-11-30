import type { UiLocale } from "@rehearsal/shared";

export const instructorPageDictionary = {
	en: {
		instructorDashboardPageTitle: "Overview",
		instructorDashboardPageDescription:
			"Track your training rooms and open student rehearsal evidence.",
		instructorDashboardCreateRoomActionLabel: "Create room",
		instructorDashboardRoomsSummaryLabel: "Room summary",
		instructorDashboardPublishedRoomsSummaryLabel: "Published rooms",
		instructorDashboardDraftRoomsSummaryLabel: "Drafts",
		instructorDashboardArchivedRoomsSummaryLabel: "Archived",
	},
	"pt-BR": {
		instructorDashboardPageTitle: "Visão geral",
		instructorDashboardPageDescription:
			"Acompanhe suas salas de treinamento e abra as evidências das rehearsals dos estudantes.",
		instructorDashboardCreateRoomActionLabel: "Criar sala",
		instructorDashboardRoomsSummaryLabel: "Resumo das salas",
		instructorDashboardPublishedRoomsSummaryLabel: "Salas publicadas",
		instructorDashboardDraftRoomsSummaryLabel: "Rascunhos",
		instructorDashboardArchivedRoomsSummaryLabel: "Arquivadas",
	},
} satisfies Record<UiLocale, Record<string, string>>;
