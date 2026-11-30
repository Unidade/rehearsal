import type { UiLocale } from "@rehearsal/shared";

export const instructorRoomAuthoringPageDictionary = {
	en: {
		instructorRoomAuthoringCreatePageTitle: "Create room",
		instructorRoomAuthoringCreatePageDescription:
			"Define the room, prepare the stakeholder, and add an activity if needed.",
		instructorRoomAuthoringCreateSubmitActionLabel: "Create room",
		instructorRoomAuthoringCreateSubmittingStatusLabel: "Creating room…",
		instructorRoomAuthoringEditPageTitle: "Edit draft",
		instructorRoomAuthoringEditPageDescription:
			"Review all room settings before publishing it.",
		instructorRoomAuthoringEditSubmitActionLabel: "Save draft",
		instructorRoomAuthoringEditSubmittingStatusLabel: "Saving…",
	},
	"pt-BR": {
		instructorRoomAuthoringCreatePageTitle: "Criar sala",
		instructorRoomAuthoringCreatePageDescription:
			"Defina a sala, prepare o stakeholder e adicione uma atividade se precisar.",
		instructorRoomAuthoringCreateSubmitActionLabel: "Criar sala",
		instructorRoomAuthoringCreateSubmittingStatusLabel: "Criando sala…",
		instructorRoomAuthoringEditPageTitle: "Editar rascunho",
		instructorRoomAuthoringEditPageDescription:
			"Revise todas as configurações da sala antes de publicá-la.",
		instructorRoomAuthoringEditSubmitActionLabel: "Salvar rascunho",
		instructorRoomAuthoringEditSubmittingStatusLabel: "Salvando…",
	},
} satisfies Record<UiLocale, Record<string, string>>;
