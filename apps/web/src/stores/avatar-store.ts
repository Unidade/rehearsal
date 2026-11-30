import { create } from "zustand";

export type AvatarEmotion = "neutral" | "speaking" | "listening" | "thinking";

/**
 * The Student practice scene's state: its visuals, readiness, failure, and
 * greeting gate. Only the practice scene and the Rehearsal runtime use it; an
 * authoring preview keeps its own state.
 */
interface AvatarStore {
	emotion: AvatarEmotion;
	isAnimating: boolean;
	isAvatarReady: boolean;
	/** Same-origin path of a Fastify-owned Ready Player Me GLB. */
	modelPath: string;
	/** Same-origin path of a Fastify-owned background image. */
	backgroundImage: string;
	/** GLB / texture / animation download failure; drives the AssetError phase. */
	assetError: string | null;
	/**
	 * The greeting animation may only play once the Student can answer it.
	 * Gated by the boot machine so the avatar never waves at a black screen.
	 */
	isGreetingUnlocked: boolean;
	setEmotion: (emotion: AvatarEmotion) => void;
	setAvatarReady: (ready: boolean) => void;
	setAvatarVisual: (modelPath: string, backgroundImage: string) => void;
	setAssetError: (message: string | null) => void;
	setGreetingUnlocked: (unlocked: boolean) => void;
	reset: () => void;
}

const DEFAULT_MODEL_PATH = "/assets/rehearsal/avatars/avatar1.glb";
const DEFAULT_BACKGROUND = "/assets/rehearsal/backgrounds/office-executive.png";

const initialState = {
	emotion: "neutral" as AvatarEmotion,
	isAnimating: false,
	isAvatarReady: false,
	modelPath: DEFAULT_MODEL_PATH,
	backgroundImage: DEFAULT_BACKGROUND,
	assetError: null as string | null,
	isGreetingUnlocked: false,
};

export const useAvatarStore = create<AvatarStore>((set) => ({
	...initialState,

	setEmotion: (emotion) => {
		set({ emotion, isAnimating: true });
		setTimeout(() => {
			set((state) =>
				state.emotion === emotion ? { isAnimating: false } : state,
			);
		}, 300);
	},

	setAvatarReady: (ready) => set({ isAvatarReady: ready }),

	setAvatarVisual: (modelPath, backgroundImage) =>
		set((state) => {
			const nextModelPath = modelPath.trim() || DEFAULT_MODEL_PATH;
			const nextBackgroundImage = backgroundImage.trim() || DEFAULT_BACKGROUND;

			// Loader invalidations may provide a new object with the same asset
			// URLs. Do not turn a ready scene back into loading in that case.
			if (
				state.modelPath === nextModelPath &&
				state.backgroundImage === nextBackgroundImage
			) {
				if (state.assetError === null) return state;
				return { assetError: null, isAvatarReady: false };
			}

			return {
				modelPath: nextModelPath,
				backgroundImage: nextBackgroundImage,
				// New visuals mean a new download; any previous failure is stale.
				assetError: null,
				isAvatarReady: false,
			};
		}),

	setAssetError: (message) => set({ assetError: message }),

	setGreetingUnlocked: (unlocked) => set({ isGreetingUnlocked: unlocked }),

	reset: () => set(initialState),
}));
