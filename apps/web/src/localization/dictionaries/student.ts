import type { UiLocale } from "@rehearsal/shared";

export const studentPageDictionary = {
	en: {
		studentDashboardPageTitle: "My rooms",
		studentDashboardPageDescription:
			"Choose a room or enter the code from your instructor.",
		studentDashboardJoinRoomActionLabel: "Join with code",
		studentDashboardInProgressSummaryLabel: "Open",
		studentDashboardCompletedSummaryLabel: "Completed",
		studentDashboardTotalRoomsSummaryLabel: "Total rooms",
		studentDashboardContinueSectionLabel: "Open rooms",
		studentDashboardHistorySectionLabel: "History",
		studentDashboardNoOpenRehearsalsMessage: "No open rooms right now.",
		studentDashboardNothingCompletedMessage: "No rooms in your history yet.",
		studentDashboardEmptyStateTitle: "You have not joined any room yet",
		studentDashboardEmptyStateDescription:
			"Ask your instructor for the invitation code. Once you join, the room appears here and you can return without the code.",
		studentDashboardStudentMessageCountLabel: "Your messages",
		studentDashboardActivityCountLabel: "Activities",
		studentDashboardActivityResponseCountLabel: "Answers submitted",
		studentDashboardRoomDueDateLabel: "Deadline",
		studentDashboardRehearsalStartedAtPrefix: "Started",
		studentDashboardRehearsalNotStartedLabel: "Not started yet",
		studentDashboardFeedbackAvailableActionLabel: "Feedback available",
		studentDashboardDateUnavailableLabel: "date unavailable",
		studentRehearsalStatusAwaitingFirstStudentMessageLabel: "No messages",
		studentRehearsalStatusAwaitingFirstStudentMessageHint:
			"Start by asking a question.",
		studentRehearsalStatusAwaitingFirstStudentMessageActionLabel:
			"Start interview",
		studentRehearsalStatusConversationInProgressLabel: "Interview in progress",
		studentRehearsalStatusConversationInProgressHint:
			"Resume the interview where you left off.",
		studentRehearsalStatusConversationInProgressActionLabel: "Resume interview",
		studentRehearsalStatusConversationEndedActivityResponsesPendingLabel:
			"Submission pending",
		studentRehearsalStatusConversationEndedActivityResponsesPendingHint:
			"Interview time is up. Open Activities to review and submit your answers.",
		studentRehearsalStatusConversationEndedActivityResponsesPendingActionLabel:
			"Open activities",
		studentRehearsalStatusConversationEndedReadyToFinalizeLabel:
			"Ready to finalize",
		studentRehearsalStatusConversationEndedReadyToFinalizeHint:
			"Conversation time is over and the required activities are answered. Review and finalize.",
		studentRehearsalStatusConversationEndedReadyToFinalizeActionLabel:
			"Review and finalize",
		studentRehearsalStatusCompletedLabel: "Completed",
		studentRehearsalStatusCompletedHint:
			"Read-only. Review the conversation and the feedback.",
		studentRehearsalStatusExpiredLabel: "Deadline passed",
		studentRehearsalStatusExpiredHint:
			"The room deadline has passed. The rehearsal is now read-only.",
		studentRehearsalStatusArchivedLabel: "Room archived",
		studentRehearsalStatusArchivedHint:
			"Your instructor archived the room. You can still review it.",
		studentRehearsalStatusReadOnlyActionLabel: "Review",
	},
	"pt-BR": {
		studentDashboardPageTitle: "Minhas salas",
		studentDashboardPageDescription:
			"Escolha uma sala ou entre com o código do instrutor.",
		studentDashboardJoinRoomActionLabel: "Entrar com código",
		studentDashboardInProgressSummaryLabel: "Abertas",
		studentDashboardCompletedSummaryLabel: "Concluídas",
		studentDashboardTotalRoomsSummaryLabel: "Total de salas",
		studentDashboardContinueSectionLabel: "Salas abertas",
		studentDashboardHistorySectionLabel: "Histórico",
		studentDashboardNoOpenRehearsalsMessage: "Nenhuma sala aberta no momento.",
		studentDashboardNothingCompletedMessage: "Nenhuma sala no histórico.",
		studentDashboardEmptyStateTitle: "Você ainda não entrou em nenhuma sala",
		studentDashboardEmptyStateDescription:
			"Use o código do instrutor para adicionar sua primeira sala.",
		studentDashboardStudentMessageCountLabel: "Suas mensagens",
		studentDashboardActivityCountLabel: "Atividades",
		studentDashboardActivityResponseCountLabel: "Respostas enviadas",
		studentDashboardRoomDueDateLabel: "Prazo",
		studentDashboardRehearsalStartedAtPrefix: "Início em",
		studentDashboardRehearsalNotStartedLabel: "Ainda não iniciada",
		studentDashboardFeedbackAvailableActionLabel: "Feedback disponível",
		studentDashboardDateUnavailableLabel: "data indisponível",
		studentRehearsalStatusAwaitingFirstStudentMessageLabel: "Sem mensagens",
		studentRehearsalStatusAwaitingFirstStudentMessageHint:
			"Comece fazendo uma pergunta.",
		studentRehearsalStatusAwaitingFirstStudentMessageActionLabel:
			"Iniciar entrevista",
		studentRehearsalStatusConversationInProgressLabel: "Entrevista aberta",
		studentRehearsalStatusConversationInProgressHint:
			"Retome a entrevista de onde parou.",
		studentRehearsalStatusConversationInProgressActionLabel:
			"Retomar entrevista",
		studentRehearsalStatusConversationEndedActivityResponsesPendingLabel:
			"Entrega pendente",
		studentRehearsalStatusConversationEndedActivityResponsesPendingHint:
			"O tempo da entrevista acabou. Abra Atividades para revisar e enviar as respostas.",
		studentRehearsalStatusConversationEndedActivityResponsesPendingActionLabel:
			"Abrir atividades",
		studentRehearsalStatusConversationEndedReadyToFinalizeLabel:
			"Pronta para finalizar",
		studentRehearsalStatusConversationEndedReadyToFinalizeHint:
			"O tempo da entrevista acabou. Revise suas respostas antes de finalizar.",
		studentRehearsalStatusConversationEndedReadyToFinalizeActionLabel:
			"Revisar e finalizar",
		studentRehearsalStatusCompletedLabel: "Concluída",
		studentRehearsalStatusCompletedHint:
			"Revise a entrevista e suas respostas.",
		studentRehearsalStatusExpiredLabel: "Prazo encerrado",
		studentRehearsalStatusExpiredHint:
			"O prazo da sala acabou. Você ainda pode consultar suas respostas.",
		studentRehearsalStatusArchivedLabel: "Sala arquivada",
		studentRehearsalStatusArchivedHint:
			"O instrutor arquivou a sala. Você ainda pode revisar.",
		studentRehearsalStatusReadOnlyActionLabel: "Revisar",
	},
} satisfies Record<UiLocale, Record<string, string>>;

export type StudentPageToken = keyof (typeof studentPageDictionary)["en"];
