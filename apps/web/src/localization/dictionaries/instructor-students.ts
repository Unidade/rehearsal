import type { UiLocale } from "@rehearsal/shared";

export const instructorStudentsPageDictionary = {
	en: {
		instructorStudentsPageTitle: "Students",
		instructorStudentsPageDescription:
			"Track who started a rehearsal and open evidence by room.",
		instructorStudentsFilterGroupLabel: "Student filters",
		instructorStudentsSearchFieldLabel: "Search students",
		instructorStudentsSearchFieldPlaceholder: "Search by name or email",
		instructorStudentsRoomFilterLabel: "Filter by room",
		instructorStudentsAllRoomsOptionLabel: "All rooms",
		instructorStudentsListHeading: "Student list",
		instructorStudentsResultsCountSuffix: "result(s)",
		instructorStudentsRoomCountSuffix: "room(s)",
		instructorStudentsCompletedStatusLabel: "Completed",
		instructorStudentsInProgressStatusLabel: "In progress",
		instructorStudentsEmptyStateTitle: "No students found",
		instructorStudentsEmptyStateDescription:
			"Students appear here after starting a rehearsal.",
		instructorStudentsSelectedDetailLabel: "Selected detail",
		instructorStudentsDetailPanelLabelPrefix: "Details for",
		instructorStudentsParticipationsHeading: "Participations",
		instructorStudentsCompletedDatePrefix: "Completed on",
		instructorStudentsStartedDatePrefix: "Started on",
		instructorStudentsNotStartedLabel: "Not started yet",
		instructorStudentsOpenEvidenceActionLabel: "Open evidence",
	},
	"pt-BR": {
		instructorStudentsPageTitle: "Estudantes",
		instructorStudentsPageDescription:
			"Acompanhe quem iniciou uma rehearsal e abra as evidências por sala.",
		instructorStudentsFilterGroupLabel: "Filtros dos estudantes",
		instructorStudentsSearchFieldLabel: "Buscar estudantes",
		instructorStudentsSearchFieldPlaceholder: "Buscar por nome ou e-mail",
		instructorStudentsRoomFilterLabel: "Filtrar por sala",
		instructorStudentsAllRoomsOptionLabel: "Todas as salas",
		instructorStudentsListHeading: "Lista de estudantes",
		instructorStudentsResultsCountSuffix: "resultado(s)",
		instructorStudentsRoomCountSuffix: "sala(s)",
		instructorStudentsCompletedStatusLabel: "Concluiu",
		instructorStudentsInProgressStatusLabel: "Em curso",
		instructorStudentsEmptyStateTitle: "Nenhum estudante encontrado",
		instructorStudentsEmptyStateDescription:
			"Estudantes aparecem aqui depois de iniciar uma rehearsal.",
		instructorStudentsSelectedDetailLabel: "Detalhe selecionado",
		instructorStudentsDetailPanelLabelPrefix: "Detalhes de",
		instructorStudentsParticipationsHeading: "Participações",
		instructorStudentsCompletedDatePrefix: "Concluída em",
		instructorStudentsStartedDatePrefix: "Iniciada em",
		instructorStudentsNotStartedLabel: "Ainda não iniciada",
		instructorStudentsOpenEvidenceActionLabel: "Abrir evidências",
	},
} satisfies Record<UiLocale, Record<string, string>>;
