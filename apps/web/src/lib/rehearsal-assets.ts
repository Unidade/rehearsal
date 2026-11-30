import { useFBX, useGLTF, useTexture } from "@react-three/drei";

/** Room-independent animations that can be warmed at module load. */
export const AVATAR_ANIMATION_PATHS = [
	"/animations/Idle.fbx",
	"/animations/StandingGreeting.fbx",
] as const;

for (const path of AVATAR_ANIMATION_PATHS) {
	useFBX.preload(path);
}

/**
 * Warm every asset the stage needs, as soon as the loader resolves their URLs
 * and before the Canvas mounts: the Ready Player Me GLB, the background
 * texture, and the FBX animations.
 *
 * Warming only — it never reports readiness or failure. drei's `preload`
 * helpers populate the loader cache without surfacing errors, so the real
 * signals stay where they can be observed: the practice scene reports
 * `isAvatarReady` once its animations resolve, and download failures reach the
 * boot machine through its AvatarErrorBoundary. A cold asset costs latency, never
 * correctness, so nothing here is allowed to throw.
 */
export function preloadRehearsalAssets(
	modelPath: string,
	backgroundImage: string,
): void {
	try {
		useGLTF.preload(modelPath);
		useTexture.preload(backgroundImage);
		for (const path of AVATAR_ANIMATION_PATHS) {
			useFBX.preload(path);
		}
	} catch (error) {
		console.warn("[Rehearsal] Asset preload failed:", error);
	}
}
