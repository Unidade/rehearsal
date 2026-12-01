import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
	parseStoredRehearsalWorkspaceView,
	REHEARSAL_WORKSPACE_VIEW,
	type RehearsalWorkspaceView,
	buildRehearsalWorkspaceViewStorageKey,
} from "@/lib/rehearsal-workspace-view";

function readStoredRehearsalWorkspaceView(rehearsalId: string) {
	try {
		return parseStoredRehearsalWorkspaceView(
			window.sessionStorage.getItem(
				buildRehearsalWorkspaceViewStorageKey(rehearsalId),
			),
		);
	} catch {
		return null;
	}
}

function storeRehearsalWorkspaceView(
	rehearsalId: string,
	view: RehearsalWorkspaceView,
) {
	try {
		window.sessionStorage.setItem(
			buildRehearsalWorkspaceViewStorageKey(rehearsalId),
			view,
		);
	} catch {
		// Not remembering the view across a reload is harmless.
	}
}

/**
 * The workspace view as page state.
 *
 * A switch is deliberately not a navigation, nor a URL rewrite: TanStack's
 * browser history wraps `history.replaceState`, so either would run the
 * router's load, and with it the root `beforeLoad` session fetch and a head
 * update, on each of the tens of switches in a session. The view is kept in
 * `sessionStorage` per Rehearsal instead, so a reload in this tab reopens it.
 *
 * A link may still ask for a view with `?view=atividades` (the dashboard's
 * feedback link does): it wins once, on entry, and is then removed from the
 * URL so it cannot contradict the Student's later switches.
 */
export function useRehearsalWorkspaceView(
	rehearsalId: string,
	requestedView: RehearsalWorkspaceView | null,
) {
	const navigate = useNavigate();
	const [view, setView] = useState<RehearsalWorkspaceView>(
		() =>
			requestedView ??
			readStoredRehearsalWorkspaceView(rehearsalId) ??
			REHEARSAL_WORKSPACE_VIEW.CONVERSATION,
	);

	useEffect(() => {
		if (requestedView === null) return;
		storeRehearsalWorkspaceView(rehearsalId, requestedView);
		void navigate({
			to: ".",
			search: {},
			hash: (hash) => hash ?? "",
			replace: true,
			resetScroll: false,
		});
	}, [navigate, rehearsalId, requestedView]);

	const changeRehearsalWorkspaceView = useCallback(
		(nextView: RehearsalWorkspaceView) => {
			setView(nextView);
			storeRehearsalWorkspaceView(rehearsalId, nextView);
		},
		[rehearsalId],
	);
	return [view, changeRehearsalWorkspaceView] as const;
}
