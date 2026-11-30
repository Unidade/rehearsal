import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import { createContext, type ReactNode, useContext, useRef } from "react";
import { useStore } from "zustand";
import { generateStakeholderPromptAuthoringDraft } from "@/api/scenarios";
import { INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY } from "@/lib/instructor-room-draft-storage";
import {
	createInstructorRoomAuthoringStore,
	type InstructorRoomAuthoringStore,
} from "@/stores/instructor-room-authoring-store";

type InstructorRoomAuthoringStoreApi = ReturnType<
	typeof createInstructorRoomAuthoringStore
>;

type InstructorRoomAuthoringContextValue = {
	store: InstructorRoomAuthoringStoreApi;
	assets: RehearsalAssetCatalog;
};

const InstructorRoomAuthoringContext =
	createContext<InstructorRoomAuthoringContextValue | null>(null);

function resolveBrowserLocalStorage() {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

/**
 * Owns the authoring store of one open Room. Mount it with a `key` per Room so
 * a different Room never inherits this draft or a generation started for it.
 * A new Room (`localDraft`) keeps an unsaved copy in this browser.
 */
export function InstructorRoomAuthoringProvider({
	assets,
	initialDraft,
	localDraft,
	onSave,
	children,
}: {
	assets: RehearsalAssetCatalog;
	initialDraft: ScenarioDraft;
	localDraft: boolean;
	onSave: (draft: ScenarioDraft) => Promise<void>;
	children: ReactNode;
}) {
	// The store outlives renders; it always calls the latest save handler.
	const onSaveRef = useRef(onSave);
	onSaveRef.current = onSave;
	const valueRef = useRef<InstructorRoomAuthoringContextValue | null>(null);
	if (valueRef.current === null) {
		valueRef.current = {
			assets,
			store: createInstructorRoomAuthoringStore({
				initialDraft,
				localCopy: localDraft
					? {
							storage: resolveBrowserLocalStorage(),
							key: INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY,
							assets,
						}
					: null,
				dependencies: {
					generateStakeholderDraft: generateStakeholderPromptAuthoringDraft,
					saveScenarioDraft: (draft) => onSaveRef.current(draft),
				},
			}),
		};
	}
	return (
		<InstructorRoomAuthoringContext.Provider value={valueRef.current}>
			{children}
		</InstructorRoomAuthoringContext.Provider>
	);
}

function useInstructorRoomAuthoringContext() {
	const value = useContext(InstructorRoomAuthoringContext);
	if (!value)
		throw new Error(
			"Room authoring components must render inside InstructorRoomAuthoringProvider.",
		);
	return value;
}

export function useInstructorRoomAuthoring<T>(
	selector: (state: InstructorRoomAuthoringStore) => T,
): T {
	return useStore(useInstructorRoomAuthoringContext().store, selector);
}

/** For event handlers that must read the latest state without subscribing. */
export function useInstructorRoomAuthoringStoreApi() {
	return useInstructorRoomAuthoringContext().store;
}

export function useInstructorRoomAssets() {
	return useInstructorRoomAuthoringContext().assets;
}
