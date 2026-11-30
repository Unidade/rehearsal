import { KeyRound, LayoutGrid } from "lucide-react";
import type { ReactNode } from "react";
import {
	type WorkspaceNavItem,
	WorkspaceShell,
} from "@/components/workspace/workspace-shell";
import { sharedPageDictionary, usePageTranslations } from "@/localization";

export function StudentShell({
	email,
	children,
}: {
	email: string;
	children: ReactNode;
}) {
	const t = usePageTranslations(sharedPageDictionary);
	const navItems: WorkspaceNavItem[] = [
		{
			label: t.sharedWorkspaceStudentRehearsalsNavigationLabel,
			icon: LayoutGrid,
			to: "/student",
			exact: true,
		},
		{
			label: t.sharedWorkspaceStudentJoinNavigationLabel,
			icon: KeyRound,
			to: "/student/join",
		},
	];

	return (
		<WorkspaceShell
			subtitle={t.sharedWorkspaceStudentRoleLabel}
			homeTo="/student"
			settingsTo="/student/settings"
			navItems={navItems}
			navLabel={t.sharedWorkspaceStudentNavigationLabel}
			email={email}
		>
			{children}
		</WorkspaceShell>
	);
}
