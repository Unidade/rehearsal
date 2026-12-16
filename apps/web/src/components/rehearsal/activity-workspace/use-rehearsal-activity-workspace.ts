import { useBlocker } from "@tanstack/react-router";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
	finalizeRehearsal,
	listRehearsalActivityResponses,
	saveRehearsalActivityResponse,
} from "@/api/rehearsals";
import {
	createRehearsalActivityWorkspace,
	type RehearsalActivityWorkspace,
	type RehearsalActivityWorkspaceEntry,
	type RehearsalActivityWorkspaceInputs,
	type RehearsalActivityWorkspaceSnapshot,
} from "@/lib/rehearsal-activity-workspace";

/**
 * Binds one Activity workspace to the Rehearsal page. Responses are editable
 * drafts through Conversing and Completing; only the explicit Finalize locks
 * them as Evidence. The drafts, autosaves, and finalization guard live in
 * `createRehearsalActivityWorkspace`.
 *
 * This hook returns the workspace itself and never subscribes the caller:
 * the route that owns it must not re-render on each keystroke. Components
 * read what they show through the selection hooks below.
 */
export function useRehearsalActivityWorkspace({
	rehearsalId,
	activities,
	activityResponseEditingAllowed,
	finalizationRequiresConversationEndConfirmation,
	snapshotActivityResponses,
	reloadRehearsalWorkspace,
}: RehearsalActivityWorkspaceInputs & {
	rehearsalId: string;
	/** The Responses in the latest workspace snapshot, which carry new feedback. */
	snapshotActivityResponses: readonly ActivityResponse[];
	reloadRehearsalWorkspace: () => void;
}): RehearsalActivityWorkspace {
	const reloadRehearsalWorkspaceRef = useRef(reloadRehearsalWorkspace);
	useEffect(() => {
		reloadRehearsalWorkspaceRef.current = reloadRehearsalWorkspace;
	}, [reloadRehearsalWorkspace]);

	const inputs = useMemo(
		() => ({
			activities,
			activityResponseEditingAllowed,
			finalizationRequiresConversationEndConfirmation,
		}),
		[
			activities,
			activityResponseEditingAllowed,
			finalizationRequiresConversationEndConfirmation,
		],
	);
	const inputsRef = useRef(inputs);
	inputsRef.current = inputs;

	const activityWorkspace = useMemo(() => {
		const workspace = createRehearsalActivityWorkspace({
			listActivityResponses: (signal) =>
				listRehearsalActivityResponses(rehearsalId, signal),
			saveActivityResponse: (command) =>
				saveRehearsalActivityResponse(rehearsalId, command),
			finalizeRehearsal: (command) => finalizeRehearsal(rehearsalId, command),
			reloadRehearsalWorkspace: () => reloadRehearsalWorkspaceRef.current(),
		});
		workspace.updateInputs(inputsRef.current);
		return workspace;
	}, [rehearsalId]);

	useEffect(() => {
		activityWorkspace.connect();
		return () => activityWorkspace.disconnect();
	}, [activityWorkspace]);
	useEffect(() => {
		activityWorkspace.updateInputs(inputs);
	}, [activityWorkspace, inputs]);
	useEffect(() => {
		activityWorkspace.mergeRehearsalSnapshotActivityResponses(
			snapshotActivityResponses,
		);
	}, [activityWorkspace, snapshotActivityResponses]);

	// Wait for the last write before the dashboard fetches its counts. Switching
	// between Conversa and Atividades keeps the same owner and needs no guard.
	useBlocker({
		enableBeforeUnload: false,
		shouldBlockFn: async ({ current, next }) => {
			if (
				current.pathname === next.pathname ||
				!activityWorkspace.hasUnsettledActivityDrafts()
			)
				return false;
			await activityWorkspace.settleActivityDraftSaves();
			return (
				activityWorkspace.hasUnsettledActivityDrafts() &&
				!window.confirm("Há respostas que não foram salvas. Sair mesmo assim?")
			);
		},
	});

	// A hidden tab may never come back: send what is due while it still can,
	// and ask before a close or reload would drop an answer the API lacks.
	useEffect(() => {
		const settleWhenHidden = () => {
			if (document.visibilityState === "hidden") {
				void activityWorkspace.settleActivityDraftSaves();
			}
		};
		const warnBeforeUnload = (event: BeforeUnloadEvent) => {
			if (!activityWorkspace.hasUnsettledActivityDrafts()) return;
			void activityWorkspace.settleActivityDraftSaves();
			event.preventDefault();
		};
		document.addEventListener("visibilitychange", settleWhenHidden);
		window.addEventListener("beforeunload", warnBeforeUnload);
		return () => {
			document.removeEventListener("visibilitychange", settleWhenHidden);
			window.removeEventListener("beforeunload", warnBeforeUnload);
		};
	}, [activityWorkspace]);

	return activityWorkspace;
}

/**
 * Subscribes to one value derived from the snapshot. The selection must be a
 * primitive or a value the workspace keeps stable (an entry, an id list), so
 * the component re-renders only when that value changes.
 */
export function useRehearsalActivityWorkspaceSelection<Selection>(
	activityWorkspace: RehearsalActivityWorkspace,
	selectRehearsalActivityWorkspaceValue: (
		snapshot: RehearsalActivityWorkspaceSnapshot,
	) => Selection,
): Selection {
	const getSelection = () =>
		selectRehearsalActivityWorkspaceValue(activityWorkspace.getSnapshot());
	return useSyncExternalStore(
		activityWorkspace.subscribe,
		getSelection,
		getSelection,
	);
}

/** One Activity's entry; unchanged entries keep their identity. */
export function useRehearsalActivityWorkspaceEntry(
	activityWorkspace: RehearsalActivityWorkspace,
	activityId: string,
): RehearsalActivityWorkspaceEntry | undefined {
	return useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) => snapshot.entries[activityId],
	);
}
