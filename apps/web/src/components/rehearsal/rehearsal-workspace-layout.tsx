import { Tabs } from "@base-ui/react/tabs";
import {
	Activity,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useLayoutEffect,
	useRef,
} from "react";
import {
	clampRehearsalWorkspaceSideColumnWidth,
	parseRehearsalWorkspaceSideColumnWidths,
	REHEARSAL_WORKSPACE_SIDE_COLUMN,
	REHEARSAL_WORKSPACE_VIEW,
	type RehearsalWorkspaceSideColumnWidths,
	type RehearsalWorkspaceView,
} from "@/lib/rehearsal-workspace-view";

function readStoredRehearsalWorkspaceSideColumnWidths(): RehearsalWorkspaceSideColumnWidths {
	try {
		return parseRehearsalWorkspaceSideColumnWidths(
			window.localStorage.getItem(REHEARSAL_WORKSPACE_SIDE_COLUMN.STORAGE_KEY),
		);
	} catch {
		// Storage may be blocked; the defaults apply.
		return parseRehearsalWorkspaceSideColumnWidths(null);
	}
}

function buildRehearsalWorkspaceSideColumnProperty(
	view: RehearsalWorkspaceView,
) {
	return `--rehearsal-${view}-side`;
}

/**
 * One grid for both views. The transcript, the stage, and the Activities are
 * fixed children that never move in the React tree; `data-view` only assigns
 * their grid areas (see `.rehearsal-workspace` in styles.css). The stage's
 * canvas therefore never remounts and the live session never notices a
 * switch.
 *
 * The Activities pane sits in React's `<Activity>`: hidden in the
 * conversation, it keeps drafts, scroll, and focus, and React pre-renders it
 * at idle priority, so the first switch shows an already built pane. The
 * stage is never inside `<Activity>`: hiding would tear down its effects, and
 * with them the WebGL context.
 *
 * The splitter writes a CSS variable straight to the grid inside an animation
 * frame, so dragging renders nothing in React. Each view keeps its own width.
 */
export function RehearsalWorkspaceLayout({
	view,
	transcript,
	stage,
	activities,
}: {
	view: RehearsalWorkspaceView;
	transcript: ReactNode;
	stage: ReactNode;
	activities: ReactNode;
}) {
	const gridRef = useRef<HTMLDivElement | null>(null);
	const widthsRef = useRef<RehearsalWorkspaceSideColumnWidths>({
		...REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX,
	});
	const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
	const frameRef = useRef<number | null>(null);
	const separatorRef = useRef<HTMLDivElement | null>(null);

	const applySideColumnWidth = (
		targetView: RehearsalWorkspaceView,
		widthPx: number,
	) => {
		const grid = gridRef.current;
		if (!grid) return;
		const width = clampRehearsalWorkspaceSideColumnWidth(
			widthPx,
			grid.clientWidth,
		);
		widthsRef.current[targetView] = width;
		grid.style.setProperty(
			buildRehearsalWorkspaceSideColumnProperty(targetView),
			`${width}px`,
		);
		separatorRef.current?.setAttribute("aria-valuenow", String(width));
	};

	const persistSideColumnWidths = () => {
		try {
			window.localStorage.setItem(
				REHEARSAL_WORKSPACE_SIDE_COLUMN.STORAGE_KEY,
				JSON.stringify(widthsRef.current),
			);
		} catch {
			// Not persisting a width is harmless.
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: reads the store once; later widths only come from the splitter
	useLayoutEffect(() => {
		const stored = readStoredRehearsalWorkspaceSideColumnWidths();
		for (const storedView of Object.values(REHEARSAL_WORKSPACE_VIEW)) {
			applySideColumnWidth(storedView, stored[storedView]);
		}
	}, []);

	useLayoutEffect(() => {
		separatorRef.current?.setAttribute(
			"aria-valuenow",
			String(widthsRef.current[view]),
		);
	}, [view]);

	const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		dragRef.current = {
			startX: event.clientX,
			startWidth: widthsRef.current[view],
		};
	};
	const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag) return;
		const nextWidth = drag.startWidth + event.clientX - drag.startX;
		if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
		frameRef.current = requestAnimationFrame(() => {
			frameRef.current = null;
			applySideColumnWidth(view, nextWidth);
		});
	};
	const handlePointerEnd = () => {
		if (!dragRef.current) return;
		dragRef.current = null;
		persistSideColumnWidths();
	};
	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const step = REHEARSAL_WORKSPACE_SIDE_COLUMN.KEYBOARD_STEP_PX;
		const delta =
			event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
		if (delta === 0) return;
		event.preventDefault();
		applySideColumnWidth(view, widthsRef.current[view] + delta);
		persistSideColumnWidths();
	};

	return (
		<div ref={gridRef} data-view={view} className="rehearsal-workspace">
			{/* On desktop the transcript remains usable beside Activities as a named region. */}
			<Tabs.Panel
				keepMounted
				value={REHEARSAL_WORKSPACE_VIEW.CONVERSATION}
				render={({ role, ...props }) =>
					view === REHEARSAL_WORKSPACE_VIEW.CONVERSATION ? (
						<section {...props} role={role} />
					) : (
						<section
							{...props}
							aria-labelledby={undefined}
							aria-label="Transcrição"
							hidden={false}
							inert={false}
						/>
					)
				}
				data-area="transcript"
				className="min-h-0 min-w-0"
			>
				{transcript}
			</Tabs.Panel>
			{/* biome-ignore lint/a11y/useSemanticElements: a focusable, draggable separator has no native element */}
			<div
				ref={separatorRef}
				data-area="splitter"
				role="separator"
				aria-orientation="vertical"
				aria-label="Redimensionar coluna lateral"
				aria-valuemin={REHEARSAL_WORKSPACE_SIDE_COLUMN.MIN_PX}
				aria-valuenow={REHEARSAL_WORKSPACE_SIDE_COLUMN.DEFAULT_PX[view]}
				tabIndex={0}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerEnd}
				onPointerCancel={handlePointerEnd}
				onKeyDown={handleKeyDown}
				className="group relative hidden cursor-col-resize touch-none outline-none lg:block"
			>
				<span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-primary/50 group-focus-visible:bg-primary" />
			</div>
			<div data-area="stage" className="min-h-0 min-w-0">
				{stage}
			</div>
			<Tabs.Panel
				keepMounted
				value={REHEARSAL_WORKSPACE_VIEW.ACTIVITIES}
				data-area="activities"
				className="min-h-0 min-w-0"
			>
				<Activity
					mode={
						view === REHEARSAL_WORKSPACE_VIEW.ACTIVITIES ? "visible" : "hidden"
					}
				>
					{activities}
				</Activity>
			</Tabs.Panel>
		</div>
	);
}
