import { DoorOpen, LayoutGrid, Users } from "lucide-react";
import type { ReactNode } from "react";
import {
	type WorkspaceNavItem,
	WorkspaceShell,
} from "@/components/workspace/workspace-shell";
import { sharedPageDictionary, usePageTranslations } from "@/localization";

export function InstructorShell({
	email,
	children,
}: {
	email: string;
	children: ReactNode;
}) {
	const t = usePageTranslations(sharedPageDictionary);
	const navItems: WorkspaceNavItem[] = [
		{
			label: t.sharedWorkspaceOverviewNavigationLabel,
			icon: LayoutGrid,
			to: "/instructor",
			exact: true,
		},
		{
			label: t.sharedWorkspaceRoomsNavigationLabel,
			icon: DoorOpen,
			to: "/instructor/rooms",
		},
		{
			label: t.sharedWorkspaceStudentsNavigationLabel,
			icon: Users,
			to: "/instructor/students",
		},
	];

	return (
		<WorkspaceShell
			subtitle={t.sharedWorkspaceInstructorRoleLabel}
			homeTo="/instructor"
			settingsTo="/instructor/settings"
			navItems={navItems}
			navLabel={t.sharedWorkspaceInstructorNavigationLabel}
			email={email}
		>
			{children}
		</WorkspaceShell>
	);
}
