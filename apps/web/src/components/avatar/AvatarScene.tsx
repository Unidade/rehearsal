import {
	AVATAR_FRAME_QUALITY,
	AVATAR_PACED_DRAW_INTERVAL_MS,
	type AvatarFrameQuality,
	createAvatarFrameBudget,
} from "@/lib/avatar-frame-budget";
import { Canvas, type Size, useFrame } from "@react-three/fiber";
import { memo, Suspense, useMemo, useRef, useState } from "react";
import { ScenePerf } from "@/devtools/ScenePerf";
import type { AvatarLipsyncDriver } from "@/lib/lipsync";
import {
	type AvatarSceneReports,
	bindAvatarSceneReports,
	createAvatarSceneKey,
} from "@/lib/avatar-scene-reports";
import { AvatarErrorBoundary } from "./AvatarErrorBoundary";
import {
	AVATAR_SCENE_STUDENT_CAMERA,
	type AvatarSceneFraming,
} from "./avatar-scene-framing";
import { Experience } from "./Experience";

/** See the Canvas below: resize after a layout settles, not during it. */
const AVATAR_SCENE_CANVAS_RESIZE = {
	debounce: { resize: 120, scroll: 50 },
} as const;

/**
 * Draws the practice scene within its frame budget. The positive priority takes
 * drawing over from the Canvas, so a skipped draw leaves animation, speech and
 * the frame samples running on every display frame.
 */
function PracticeFrameRenderer({
	sampleFrame,
	quality,
	onQualityChange,
}: {
	sampleFrame: ReturnType<typeof createAvatarFrameBudget>;
	quality: AvatarFrameQuality;
	onQualityChange: (quality: AvatarFrameQuality) => void;
}) {
	const lastDrawRef = useRef<{ at: number; size: Size } | null>(null);
	useFrame(({ gl, scene, camera, size }, delta) => {
		const next = sampleFrame(delta, document.visibilityState === "visible");
		if (next !== quality) onQualityChange(next);

		const now = performance.now();
		const lastDraw = lastDrawRef.current;
		// A resize clears the canvas, so it always draws.
		if (
			next === AVATAR_FRAME_QUALITY.PACED &&
			lastDraw?.size === size &&
			now - lastDraw.at < AVATAR_PACED_DRAW_INTERVAL_MS
		) {
			return;
		}
		lastDrawRef.current = { at: now, size };
		gl.render(scene, camera);
	}, 1);
	return null;
}

/**
 * One avatar scene. Its visuals, speech input, framing, and greeting come in as
 * props, and its readiness and load failures go out only through its own
 * callbacks, so two scenes on screen — an authoring preview and a practice —
 * never read or change each other's state. The GLB, animation, and texture
 * caches are shared and immutable; each scene clones its own model.
 */
export const AvatarScene = memo(function AvatarScene({
	modelPath,
	backgroundImage,
	lipsync,
	greetingUnlocked,
	framing,
	assetError,
	onReadinessChange,
	onAssetError,
}: {
	modelPath: string;
	backgroundImage: string;
	/** The speech that moves the mouth; each scene is given its own or none. */
	lipsync: AvatarLipsyncDriver | null;
	greetingUnlocked: boolean;
	/** A movable preview camera; omitted, the camera is fixed at the Student view. */
	framing?: AvatarSceneFraming;
	/** The owner's current failure; clearing it retries with a fresh subtree. */
	assetError: string | null;
} & AvatarSceneReports) {
	const [samplePracticeFrame] = useState(createAvatarFrameBudget);
	const [practiceQuality, setPracticeQuality] = useState<AvatarFrameQuality>(
		AVATAR_FRAME_QUALITY.FULL,
	);
	const sceneKey = createAvatarSceneKey(modelPath, backgroundImage);
	const sceneKeyRef = useRef(sceneKey);
	sceneKeyRef.current = sceneKey;
	const reportsRef = useRef({ onReadinessChange, onAssetError });
	reportsRef.current = { onReadinessChange, onAssetError };
	const sceneReports = useMemo(
		() =>
			bindAvatarSceneReports(sceneKey, () => sceneKeyRef.current, {
				onReadinessChange: (ready) =>
					reportsRef.current.onReadinessChange(ready),
				onAssetError: (message) => reportsRef.current.onAssetError(message),
			}),
		[sceneKey],
	);

	// Remount the error boundary when a previous asset error is cleared, so a
	// retry gets a fresh subtree. Adjusted during render (per react.dev's
	// "adjusting state when a prop changes") instead of in an Effect.
	const [retryToken, setRetryToken] = useState(0);
	const [prevAssetError, setPrevAssetError] = useState(assetError);
	if (assetError !== prevAssetError) {
		setPrevAssetError(assetError);
		if (!assetError) setRetryToken((token) => token + 1);
	}

	return (
		<AvatarErrorBoundary
			key={retryToken}
			onError={sceneReports.onAssetError}
			fallback={<div className="h-full w-full bg-[#2d2d2d]" />}
		>
			<div className="relative h-full w-full bg-[#2d2d2d]">
				{/* No light in the scene casts shadows (Environment-only lighting),
				    so shadow maps stay disabled. */}
				{/*
				 * Resizing reallocates the drawing buffer synchronously (about
				 * 27 ms on an integrated GPU at stage size). Debounced, a view
				 * switch or a splitter drag paints first and resizes once it
				 * settles; meanwhile `object-fit: cover` crops the old buffer
				 * instead of stretching it.
				 */}
				<Canvas
					dpr={
						!framing && practiceQuality !== AVATAR_FRAME_QUALITY.FULL
							? 0.65
							: [1, 1.5]
					}
					resize={AVATAR_SCENE_CANVAS_RESIZE}
					className="[&_canvas]:object-cover"
					camera={{
						position: [...AVATAR_SCENE_STUDENT_CAMERA.position],
						fov: AVATAR_SCENE_STUDENT_CAMERA.fov,
					}}
					style={{ height: "100%", width: "100%" }}
				>
					<Suspense fallback={null} key={sceneKey}>
						{!framing ? (
							<PracticeFrameRenderer
								sampleFrame={samplePracticeFrame}
								quality={practiceQuality}
								onQualityChange={setPracticeQuality}
							/>
						) : null}
						<Experience
							modelPath={modelPath}
							backgroundImage={backgroundImage}
							lipsync={lipsync}
							greetingUnlocked={greetingUnlocked}
							framing={framing}
							onReadinessChange={sceneReports.onReadinessChange}
						/>
					</Suspense>
					{import.meta.env.DEV ? <ScenePerf /> : null}
				</Canvas>
			</div>
		</AvatarErrorBoundary>
	);
});
