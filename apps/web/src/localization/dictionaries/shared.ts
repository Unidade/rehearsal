import type { UiLocale } from "@rehearsal/shared";

export const sharedPageDictionary = {
	en: {
		sharedWorkspaceStudentRoleLabel: "Student",
		sharedWorkspaceInstructorRoleLabel: "Instructor",
		sharedWorkspaceStudentNavigationLabel: "Student navigation",
		sharedWorkspaceInstructorNavigationLabel: "Instructor navigation",
		sharedWorkspaceOverviewNavigationLabel: "Overview",
		sharedWorkspaceRoomsNavigationLabel: "Rooms",
		sharedWorkspaceStudentsNavigationLabel: "Students",
		sharedWorkspaceStudentRehearsalsNavigationLabel: "My rehearsals",
		sharedWorkspaceStudentJoinNavigationLabel: "Join with code",
		sharedWorkspaceSettingsNavigationLabel: "Settings",
		sharedWorkspaceAccountOptionsDescription:
			"Main navigation and account options",
		sharedWorkspaceOpenMenuLabel: "Open menu",
		sharedWorkspaceSignOutActionLabel: "Sign out",
		sharedWorkspaceSigningOutStatusLabel: "Signing out…",
	},
	"pt-BR": {
		sharedWorkspaceStudentRoleLabel: "Estudante",
		sharedWorkspaceInstructorRoleLabel: "Instrutor",
		sharedWorkspaceStudentNavigationLabel: "Navegação do estudante",
		sharedWorkspaceInstructorNavigationLabel: "Navegação do instrutor",
		sharedWorkspaceOverviewNavigationLabel: "Visão geral",
		sharedWorkspaceRoomsNavigationLabel: "Salas",
		sharedWorkspaceStudentsNavigationLabel: "Estudantes",
		sharedWorkspaceStudentRehearsalsNavigationLabel: "Minhas rehearsals",
		sharedWorkspaceStudentJoinNavigationLabel: "Entrar com código",
		sharedWorkspaceSettingsNavigationLabel: "Configurações",
		sharedWorkspaceAccountOptionsDescription:
			"Navegação principal e opções da conta",
		sharedWorkspaceOpenMenuLabel: "Abrir menu",
		sharedWorkspaceSignOutActionLabel: "Sair",
		sharedWorkspaceSigningOutStatusLabel: "Saindo…",
	},
} satisfies Record<UiLocale, Record<string, string>>;

export type SharedPageToken = keyof (typeof sharedPageDictionary)["en"];
