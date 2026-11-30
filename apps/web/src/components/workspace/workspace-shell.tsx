import { Link, type LinkProps, useRouter } from "@tanstack/react-router";
import { LogOut, type LucideIcon, Menu, Settings } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BrandLockup, BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { clearRehearsalSessionState } from "@/lib/rehearsal-session-transition";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { sharedPageDictionary, usePageTranslations } from "@/localization";

export type WorkspaceNavItem = {
	label: string;
	icon: LucideIcon;
	to: LinkProps["to"];
	/** Match only the exact path, for section index routes. */
	exact?: boolean;
};

export type WorkspaceShellProps = {
	/** Role name under the brand lockup, e.g. "Instrutor". */
	subtitle: string;
	/** Where the brand lockup and the mobile header link back to. */
	homeTo: LinkProps["to"];
	settingsTo: LinkProps["to"];
	navItems: WorkspaceNavItem[];
	navLabel: string;
	email: string;
	children: ReactNode;
};

/**
 * One workspace chrome for every authenticated role: a persistent sidebar that
 * collapses to icons on tablets, a bottom Sheet on phones, and a centered main
 * column. Roles differ only by their navigation, never by their layout.
 */
export function WorkspaceShell({ children, ...config }: WorkspaceShellProps) {
	const t = usePageTranslations(sharedPageDictionary);
	const [isDrawerOpen, setDrawerOpen] = useState(false);

	return (
		<div className="min-h-dvh bg-secondary/40">
			<aside className="fixed inset-y-0 left-0 z-30 hidden w-20 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex lg:w-64">
				<SidebarContent {...config} compact />
			</aside>

			<header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-sidebar-border bg-background/90 px-4 backdrop-blur-md md:hidden">
				<Link to={config.homeTo} aria-label={`Rehearsal, ${config.navLabel}`}>
					<BrandLockup subtitle={config.subtitle} />
				</Link>
				<Sheet
					placement="bottom"
					detents={["content", "full"]}
					open={isDrawerOpen}
					onOpenChange={setDrawerOpen}
				>
					<SheetTrigger
						render={
							<Button
								variant="outline"
								size="icon"
								aria-label={t.sharedWorkspaceOpenMenuLabel}
							/>
						}
					>
						<Menu />
					</SheetTrigger>
					<SheetContent>
						<SheetTitle className="sr-only">{config.navLabel}</SheetTitle>
						<SheetDescription className="sr-only">
							{t.sharedWorkspaceAccountOptionsDescription}
						</SheetDescription>
						<SidebarContent
							{...config}
							compact={false}
							onNavigate={() => setDrawerOpen(false)}
						/>
					</SheetContent>
				</Sheet>
			</header>

			<main id="main-content" className="md:pl-20 lg:pl-64">
				<div className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-6 sm:py-9 lg:px-8 lg:py-12">
					{children}
				</div>
			</main>
		</div>
	);
}

function SidebarContent({
	subtitle,
	homeTo,
	navItems,
	settingsTo,
	navLabel,
	email,
	compact,
	onNavigate,
}: Omit<WorkspaceShellProps, "children"> & {
	compact: boolean;
	onNavigate?: () => void;
}) {
	const t = usePageTranslations(sharedPageDictionary);
	return (
		<TooltipProvider>
			<div className="flex h-20 items-center px-5 md:justify-center md:px-0 lg:justify-start lg:px-5">
				<Link
					to={homeTo}
					onClick={onNavigate}
					aria-label={`Rehearsal, ${navLabel}`}
					className="inline-flex rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50"
				>
					<BrandMark className="hidden md:block lg:hidden" />
					<BrandLockup
						subtitle={subtitle}
						className={cn(compact && "md:hidden lg:flex")}
					/>
				</Link>
			</div>

			<nav aria-label={navLabel} className="flex-1 space-y-1 px-3">
				{navItems.map((item) => (
					<SidebarNavItem
						key={item.label}
						item={item}
						onNavigate={onNavigate}
					/>
				))}
			</nav>
			<Link
				to={settingsTo}
				onClick={onNavigate}
				activeProps={{
					className: "bg-sidebar-accent text-sidebar-accent-foreground",
					"aria-current": "page",
				}}
				className="mx-3 flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground md:justify-center md:px-0 lg:justify-start lg:px-3"
			>
				<Settings className="size-4.5" strokeWidth={1.75} />
				<span className="md:hidden lg:inline">
					{t.sharedWorkspaceSettingsNavigationLabel}
				</span>
			</Link>

			<AccountFooter email={email} />
		</TooltipProvider>
	);
}

function SidebarNavItem({
	item,
	onNavigate,
}: {
	item: WorkspaceNavItem;
	onNavigate?: () => void;
}) {
	const content = (
		<Link
			to={item.to}
			onClick={onNavigate}
			activeOptions={{ exact: item.exact ?? false }}
			activeProps={{
				className: "bg-sidebar-accent text-sidebar-accent-foreground",
				"aria-current": "page",
			}}
			inactiveProps={{
				className:
					"text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
			}}
			className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors duration-200 focus-visible:ring-3 focus-visible:ring-sidebar-ring/50 md:justify-center md:px-0 lg:justify-start lg:px-3"
		>
			<item.icon className="size-4.5" strokeWidth={1.75} />
			<span className="md:hidden lg:inline">{item.label}</span>
		</Link>
	);

	return (
		<Tooltip>
			<TooltipTrigger render={content} />
			<TooltipContent side="right" className="hidden md:flex lg:hidden">
				{item.label}
			</TooltipContent>
		</Tooltip>
	);
}

function AccountFooter({ email }: { email: string }) {
	const t = usePageTranslations(sharedPageDictionary);
	const router = useRouter();
	const [isSigningOut, setSigningOut] = useState(false);

	async function signOut() {
		setSigningOut(true);
		try {
			await authClient.signOut();
			clearRehearsalSessionState(router);
			await router.navigate({ to: "/login", search: { redirect: "/" } });
		} finally {
			setSigningOut(false);
		}
	}

	return (
		<div className="border-t border-sidebar-border p-3">
			<p
				className="truncate px-2 pb-2 pt-1 text-xs text-muted-foreground md:hidden lg:block"
				title={email}
			>
				{email}
			</p>
			<Tooltip>
				<TooltipTrigger
					render={
						<Button
							variant="ghost"
							className={cn(
								"w-full justify-start gap-3 px-3 text-sm font-medium text-muted-foreground hover:text-foreground",
								"md:justify-center md:px-0 lg:justify-start lg:px-3",
							)}
							onClick={signOut}
							disabled={isSigningOut}
						/>
					}
				>
					<LogOut className="size-4" strokeWidth={1.75} />
					<span className="md:hidden lg:inline">
						{isSigningOut
							? t.sharedWorkspaceSigningOutStatusLabel
							: t.sharedWorkspaceSignOutActionLabel}
					</span>
				</TooltipTrigger>
				<TooltipContent side="right" className="hidden md:flex lg:hidden">
					{isSigningOut
						? t.sharedWorkspaceSigningOutStatusLabel
						: t.sharedWorkspaceSignOutActionLabel}
				</TooltipContent>
			</Tooltip>
		</div>
	);
}
