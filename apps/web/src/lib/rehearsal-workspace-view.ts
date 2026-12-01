import { z } from "zod";

/**
 * The two views of one Rehearsal workspace. Both render the same mounted
 * transcript, stage, and Activities; a view only decides which grid area each
 * fills, so switching never touches the live session. A link may request a
 * view through `?view=`; the Student's own switches stay page state.
 */
export const REHEARSAL_WORKSPACE_VIEW = {
	CONVERSATION: "conversa",
	ACTIVITIES: "atividades",
} as const;
export type RehearsalWorkspaceView =
	(typeof REHEARSAL_WORKSPACE_VIEW)[keyof typeof REHEARSAL_WORKSPACE_VIEW];

/** The Rehearsal route's search params; the conversation is the default view. */
export type RehearsalWorkspaceSearch = {
	view?: typeof REHEARSAL_WORKSPACE_VIEW.ACTIVITIES;
};

/**
 * The route's search contract: anything but an explicit Activities view
 * opens the conversation.
 */
export const RehearsalWorkspaceSearchSchema = z.object({
	view: z
		.literal(REHEARSAL_WORKSPACE_VIEW.ACTIVITIES)
		.optional()
		.catch(undefined),
});

/** The view a link asked for, if any. */
export function readRequestedRehearsalWorkspaceView(
	search: RehearsalWorkspaceSearch,
): RehearsalWorkspaceView | null {
	return search.view ?? null;
}

export function buildRehearsalWorkspaceViewStorageKey(rehearsalId: string) {
	return `rehearsal.workspace.view.${rehearsalId}`;
}

const StoredRehearsalWorkspaceViewSchema = z
	.enum([
		REHEARSAL_WORKSPACE_VIEW.CONVERSATION,
		REHEARSAL_WORKSPACE_VIEW.ACTIVITIES,
	])
	.nullable()
	.catch(null);

export function parseStoredRehearsalWorkspaceView(
	stored: string | null,
): RehearsalWorkspaceView | null {
	return StoredRehearsalWorkspaceViewSchema.parse(stored);
}

/** Alt+1 opens the conversation and Alt+2 the Activities, from any field. */
export function readRehearsalWorkspaceViewShortcut(event: {
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
	code: string;
}): RehearsalWorkspaceView | null {
	if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
		return null;
	}
	if (event.code === "Digit1") return REHEARSAL_WORKSPACE_VIEW.CONVERSATION;
	if (event.code === "Digit2") return REHEARSAL_WORKSPACE_VIEW.ACTIVITIES;
	return null;
}

/** The side column's width per view, as the Student last dragged it. */
export const REHEARSAL_WORKSPACE_SIDE_COLUMN = {
	STORAGE_KEY: "rehearsal.workspace.side-column-width",
	MIN_PX: 280,
	MAX_FRACTION: 0.5,
	KEYBOARD_STEP_PX: 24,
	DEFAULT_PX: {
		[REHEARSAL_WORKSPACE_VIEW.CONVERSATION]: 420,
		[REHEARSAL_WORKSPACE_VIEW.ACTIVITIES]: 360,
	},
} as const;

/** What the splitter stored; a missing or corrupt width falls back to its default. */
const RehearsalWorkspaceSideColumnWidthsSchema = z
	.object({
		[REHEARSAL_WORKSPACE_VIEW.CONVERSATION]: z
			.number()
			.finite()
			.catch(
				REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX[
					REHEARSAL_WORKSPACE_VIEW.CONVERSATION
				],
			),
		[REHEARSAL_WORKSPACE_VIEW.ACTIVITIES]: z
			.number()
			.finite()
			.catch(
				REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX[
					REHEARSAL_WORKSPACE_VIEW.ACTIVITIES
				],
			),
	})
	.catch({ ...REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX });

export type RehearsalWorkspaceSideColumnWidths = z.infer<
	typeof RehearsalWorkspaceSideColumnWidthsSchema
>;

const StoredRehearsalWorkspaceSideColumnWidthsSchema = z
	.string()
	.transform((stored) => {
		try {
			return JSON.parse(stored);
		} catch {
			return {};
		}
	})
	.pipe(RehearsalWorkspaceSideColumnWidthsSchema)
	.catch({ ...REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX });

export function parseRehearsalWorkspaceSideColumnWidths(
	stored: string | null,
): RehearsalWorkspaceSideColumnWidths {
	return StoredRehearsalWorkspaceSideColumnWidthsSchema.parse(stored ?? "{}");
}

export function clampRehearsalWorkspaceSideColumnWidth(
	widthPx: number,
	containerWidthPx: number,
) {
	const max = Math.max(
		REHEARSAL_WORKSPACE_SIDE_COLUMN.MIN_PX,
		containerWidthPx * REHEARSAL_WORKSPACE_SIDE_COLUMN.MAX_FRACTION,
	);
	return Math.round(
		Math.min(max, Math.max(REHEARSAL_WORKSPACE_SIDE_COLUMN.MIN_PX, widthPx)),
	);
}
