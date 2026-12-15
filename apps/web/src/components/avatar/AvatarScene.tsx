import { createAvatarFrameBudget } from "@/lib/avatar-frame-budget";
import { Canvas, useFrame } from "@react-three/fiber";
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

function PracticeFrameMonitor({
	onChange,
}: {
	onChange: (reduced: boolean) => void;
}) {
	const sample = useMemo(createAvatarFrameBudget, []);
	useFrame((_, delta) => {
		const next = sample(delta, document.visibilityState === "visible");
		if (next !== undefined) onChange(next);
	});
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
	const [reducedResolution, setReducedResolution] = useState(false);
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
					dpr={!framing && reducedResolution ? 0.65 : [1, 1.5]}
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
							<PracticeFrameMonitor onChange={setReducedResolution} />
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
