import type { UiLocale } from "@rehearsal/shared";

export const instructorRoomsPageDictionary = {
	en: {
		instructorRoomsPageTitle: "Rooms",
		instructorRoomsPageDescription:
			"Organize scenarios, control publishing, and review evidence.",
		instructorRoomsCreateRoomActionLabel: "Create room",
		instructorRoomsFilterGroupLabel: "Room filters",
		instructorRoomsSearchFieldLabel: "Search rooms",
		instructorRoomsSearchFieldPlaceholder: "Search by name or code",
		instructorRoomsListHeading: "Room list",
		instructorRoomsEmptyStateTitle: "No rooms found",
		instructorRoomsEmptyStateDescription:
			"Adjust the filters or create a new room.",
	},
	"pt-BR": {
		instructorRoomsPageTitle: "Salas",
		instructorRoomsPageDescription:
			"Organize cenários, controle a publicação e acompanhe as evidências.",
		instructorRoomsCreateRoomActionLabel: "Criar sala",
		instructorRoomsFilterGroupLabel: "Filtros das salas",
		instructorRoomsSearchFieldLabel: "Buscar salas",
		instructorRoomsSearchFieldPlaceholder: "Buscar por nome ou código",
		instructorRoomsListHeading: "Lista de salas",
		instructorRoomsEmptyStateTitle: "Nenhuma sala encontrada",
		instructorRoomsEmptyStateDescription:
			"Ajuste os filtros ou crie uma nova sala.",
	},
} satisfies Record<UiLocale, Record<string, string>>;
