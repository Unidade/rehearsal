import { useBlocker } from "@tanstack/react-router";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { finalizeRehearsal } from "@/api/rehearsals";
import {
	createRehearsalActivityWorkspace,
	type RehearsalActivityWorkspace,
	type RehearsalActivityWorkspaceEntry,
	type RehearsalActivityWorkspaceInputs,
	type RehearsalActivityWorkspaceSnapshot,
} from "@/lib/rehearsal-activity-workspace";

/** Reading `sessionStorage` itself throws where the browser blocks storage. */
function readRehearsalActivityDraftSessionStorage() {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

/**
 * Binds one Activity workspace to the Rehearsal page. Answers stay drafts in
 * this tab until the confirmed Finalize sends them; the drafts, their storage,
 * and the finalization guard live in `createRehearsalActivityWorkspace`.
 *
 * This hook returns the workspace itself and never subscribes the caller:
 * the route that owns it must not re-render on each keystroke. Components
 * read what they show through the selection hooks below.
 */
export function useRehearsalActivityWorkspace({
	rehearsalId,
	activities,
	rehearsalReadOnly,
	activityResponseEditingAllowed,

	snapshotActivityResponses,
	reloadRehearsalWorkspace,
}: RehearsalActivityWorkspaceInputs & {
	rehearsalId: string;
	/** The Responses the API holds, from the latest workspace snapshot. */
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
			rehearsalReadOnly,
			activityResponseEditingAllowed,
		}),
		[activities, rehearsalReadOnly, activityResponseEditingAllowed],
	);
	const inputsRef = useRef(inputs);
	inputsRef.current = inputs;
	const snapshotActivityResponsesRef = useRef(snapshotActivityResponses);
	snapshotActivityResponsesRef.current = snapshotActivityResponses;

	const activityWorkspace = useMemo(() => {
		const workspace = createRehearsalActivityWorkspace({
			rehearsalId,
			draftStorage: readRehearsalActivityDraftSessionStorage(),
			finalizeRehearsal: (command) => finalizeRehearsal(rehearsalId, command),
			reloadRehearsalWorkspace: () => reloadRehearsalWorkspaceRef.current(),
		});
		workspace.mergeRehearsalSnapshotActivityResponses(
			snapshotActivityResponsesRef.current,
		);
		workspace.updateInputs(inputsRef.current);
		return workspace;
	}, [rehearsalId]);

	useEffect(() => {
		activityWorkspace.updateInputs(inputs);
	}, [activityWorkspace, inputs]);
	useEffect(() => {
		activityWorkspace.mergeRehearsalSnapshotActivityResponses(
			snapshotActivityResponses,
		);
	}, [activityWorkspace, snapshotActivityResponses]);

	// Only a draft that could not be kept in this tab needs a warning.
	useBlocker({
		enableBeforeUnload: activityWorkspace.hasActivityDraftsOnlyInPage,
		shouldBlockFn: ({ current, next }) =>
			current.pathname !== next.pathname &&
			activityWorkspace.hasActivityDraftsOnlyInPage() &&
			!window.confirm(
				"Suas respostas serão perdidas se você sair. Sair mesmo assim?",
			),
	});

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
