import { useCallback, type ReactNode } from "react";
import { AlertTriangle, LoaderCircle, MonitorCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStudentActiveTab } from "@/hooks/use-single-active-tab";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";
import { releaseStudentActiveTabRuntime } from "@/lib/student-active-tab-runtime";
import { studentActiveTabDictionary, usePageTranslations } from "@/localization";

export function StudentActiveTabGate({ children }: { children: ReactNode }) {
	const releaseStudentRuntime = useCallback(() => {
		try {
			releaseStudentActiveTabRuntime();
		} finally {
			useChatStore.getState().reset();
			useAvatarStore.getState().reset();
			useAudioStore.getState().reset();
		}
	}, []);

	const { gateView, claimStudentActiveTab } = useStudentActiveTab(
		releaseStudentRuntime,
	);

	switch (gateView.type) {
		case "content":
			return children;
		case "blocked":
			return (
				<StudentActiveTabScreen
					busy={gateView.claimInProgress}
					onUseHere={() => void claimStudentActiveTab()}
				/>
			);
		case "unsupported":
			return <UnsupportedStudentBrowserScreen />;
		case "error":
			return (
				<StudentActiveTabErrorScreen
					error={gateView.error}
					onRetry={() => window.location.reload()}
				/>
			);
		case "loading":
			return <StudentActiveTabLoadingScreen />;
	}
}

function StudentActiveTabScreen({
	busy,
	onUseHere,
}: {
	busy: boolean;
	onUseHere: () => void;
}) {
	const t = usePageTranslations(studentActiveTabDictionary);
	return (
		<StudentActiveTabLayout
			icon={<MonitorCheck className="size-6 text-primary" />}
			title={t.studentActiveTabBlockedTitle}
			description={t.studentActiveTabBlockedDescription}
		>
			<Button type="button" onClick={onUseHere} disabled={busy}>
				{busy
					? t.studentActiveTabClaimingStatusLabel
					: t.studentActiveTabClaimActionLabel}
			</Button>
		</StudentActiveTabLayout>
	);
}

function StudentActiveTabLoadingScreen() {
	const t = usePageTranslations(studentActiveTabDictionary);
	return (
		<StudentActiveTabLayout
			icon={<LoaderCircle className="size-6 animate-spin text-primary" />}
			title={t.studentActiveTabLoadingTitle}
			description={t.studentActiveTabLoadingDescription}
		/>
	);
}

function UnsupportedStudentBrowserScreen() {
	const t = usePageTranslations(studentActiveTabDictionary);
	return (
		<StudentActiveTabLayout
			icon={<AlertTriangle className="size-6 text-destructive" />}
			title={t.studentActiveTabUnsupportedTitle}
			description={t.studentActiveTabUnsupportedDescription}
		/>
	);
}

function StudentActiveTabErrorScreen({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) {
	const t = usePageTranslations(studentActiveTabDictionary);
	return (
		<StudentActiveTabLayout
			icon={<AlertTriangle className="size-6 text-destructive" />}
			title={t.studentActiveTabErrorTitle}
			description={t.studentActiveTabErrorDescription}
		>
			<Button type="button" variant="outline" onClick={onRetry}>
				{t.studentActiveTabReloadActionLabel}
			</Button>
			{error instanceof Error ? (
				<p className="max-w-md text-xs text-muted-foreground">
					{error.message}
				</p>
			) : null}
		</StudentActiveTabLayout>
	);
}

function StudentActiveTabLayout({
	icon,
	title,
	description,
	children,
}: {
	icon: ReactNode;
	title: string;
	description: string;
	children?: ReactNode;
}) {
	return (
		<div className="flex min-h-dvh items-center justify-center bg-background px-6 py-10">
			<div className="flex w-full max-w-lg flex-col items-center gap-5 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
				<div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
					{icon}
				</div>
				<div className="space-y-2">
					<h1 className="font-slab text-2xl font-bold tracking-tight text-foreground">
						{title}
					</h1>
					<p className="text-sm leading-6 text-muted-foreground">
						{description}
					</p>
				</div>
				{children ? (
					<div className="flex flex-wrap justify-center gap-3">{children}</div>
				) : null}
			</div>
		</div>
	);
}
