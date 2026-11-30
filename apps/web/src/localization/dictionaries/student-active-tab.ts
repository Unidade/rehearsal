import type { UiLocale } from "@rehearsal/shared";

export const studentActiveTabDictionary = {
	en: {
		studentActiveTabBlockedTitle: "Rehearsal is open in another tab",
		studentActiveTabBlockedDescription:
			"Use this tab to continue. The workspace in the other tab will close.",
		studentActiveTabClaimActionLabel: "Use here",
		studentActiveTabClaimingStatusLabel: "Opening here…",
		studentActiveTabLoadingTitle: "Opening Rehearsal…",
		studentActiveTabLoadingDescription:
			"Checking this browser tab before starting the Student workspace.",
		studentActiveTabUnsupportedTitle: "This browser cannot open Rehearsal",
		studentActiveTabUnsupportedDescription:
			"Rehearsal requires a browser with Web Locks and BroadcastChannel support.",
		studentActiveTabErrorTitle: "Could not open Rehearsal",
		studentActiveTabErrorDescription:
			"The active-tab check failed. Reload the page and try again.",
		studentActiveTabReloadActionLabel: "Reload",
	},
	"pt-BR": {
		studentActiveTabBlockedTitle: "A Rehearsal está aberta em outra aba",
		studentActiveTabBlockedDescription:
			"Use esta aba para continuar. O espaço de trabalho na outra aba será fechado.",
		studentActiveTabClaimActionLabel: "Usar aqui",
		studentActiveTabClaimingStatusLabel: "Abrindo aqui…",
		studentActiveTabLoadingTitle: "Abrindo a Rehearsal…",
		studentActiveTabLoadingDescription:
			"Verificando esta aba do navegador antes de abrir o espaço do estudante.",
		studentActiveTabUnsupportedTitle: "Este navegador não consegue abrir a Rehearsal",
		studentActiveTabUnsupportedDescription:
			"A Rehearsal precisa de um navegador com suporte a Web Locks e BroadcastChannel.",
		studentActiveTabErrorTitle: "Não foi possível abrir a Rehearsal",
		studentActiveTabErrorDescription:
			"A verificação da aba ativa falhou. Recarregue a página e tente novamente.",
		studentActiveTabReloadActionLabel: "Recarregar",
	},
} satisfies Record<UiLocale, Record<string, string>>;
