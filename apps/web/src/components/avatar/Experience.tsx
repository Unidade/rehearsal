import {
	CameraControls,
	ContactShadows,
	Environment,
	Lightformer,
	useTexture,
} from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { AvatarLipsyncDriver } from "@/lib/lipsync";
import { Avatar } from "./Avatar";
import {
	AVATAR_SCENE_AVATAR_POSITION,
	AVATAR_SCENE_FEET_Y,
	AVATAR_SCENE_FRAMING,
	AVATAR_SCENE_FRAMING_CAMERA,
	AVATAR_SCENE_ORBIT_LIMITS,
	type AvatarSceneFraming,
	avatarSceneFramingShowsFloor,
} from "./avatar-scene-framing";

/**
 * How far in front of the camera the backdrop sits. It is drawn first and
 * without depth, so the distance never hides the avatar; it only has to stay
 * beyond the stage so the contact shadow never captures it.
 */
const AVATAR_SCENE_BACKDROP_DISTANCE = 30;

export function Experience({
	modelPath,
	backgroundImage,
	lipsync,
	greetingUnlocked,
	framing,
	onReadinessChange,
}: {
	modelPath: string;
	backgroundImage: string;
	lipsync: AvatarLipsyncDriver | null;
	greetingUnlocked: boolean;
	/** Absent in practice, whose camera is fixed at the Student view. */
	framing: AvatarSceneFraming | undefined;
	onReadinessChange: (ready: boolean) => void;
}) {
	return (
		<>
			<Avatar
				key={modelPath}
				modelPath={modelPath}
				lipsync={lipsync}
				greetingUnlocked={greetingUnlocked}
				onReadinessChange={onReadinessChange}
				position={[...AVATAR_SCENE_AVATAR_POSITION]}
				scale={3}
			/>
			{/*
			 * Lighting only — the visible backdrop is the unlit plane below. A local
			 * Lightformer rig baked once into the env map (frames={1}) replaces the
			 * "dawn" preset HDR, which was fetched from a third-party CDN at runtime.
			 */}
			<Environment resolution={64} frames={1}>
				{/* warm key: low morning sun, front-right */}
				<Lightformer
					intensity={5}
					color="#ffeedd"
					position={[3, 2, 4]}
					scale={[5, 5, 1]}
					target={[0, 0, 0]}
				/>
				{/* cool sky fill from above */}
				<Lightformer
					intensity={2.5}
					color="#dde8ff"
					position={[0, 5, 0]}
					rotation={[Math.PI / 2, 0, 0]}
					scale={[10, 10, 1]}
				/>
				{/* soft neutral bounce, front-left */}
				<Lightformer
					intensity={2}
					color="#ffffff"
					position={[-4, 0, 3]}
					scale={[5, 5, 1]}
					target={[0, 0, 0]}
				/>
				{/* faint rim from behind to lift the silhouette */}
				<Lightformer
					intensity={0.8}
					color="#ffd9b3"
					position={[0, 2, -4]}
					scale={[6, 6, 1]}
					target={[0, 0, 0]}
				/>
			</Environment>
			<AvatarSceneBackdrop backgroundImage={backgroundImage} />
			{framing ? <AvatarSceneCameraRig framing={framing} /> : null}
			{framing && avatarSceneFramingShowsFloor(framing) ? (
				<AvatarSceneFloor
					showStage={framing === AVATAR_SCENE_FRAMING.ORBIT_STAGE}
				/>
			) : null}
		</>
	);
}

/**
 * The background photograph, held in front of the camera and sized like CSS
 * `background-size: cover` every frame. At the Student view it is exactly the
 * practice backdrop; as the preview camera moves, the photo stays a backdrop
 * instead of a flat card in the world.
 */
function AvatarSceneBackdrop({ backgroundImage }: { backgroundImage: string }) {
	const texture = useTexture(backgroundImage);
	const meshRef = useRef<THREE.Mesh>(null);
	const cameraForward = useMemo(() => new THREE.Vector3(), []);

	// Default priority: after CameraControls moves the camera (-1), before render.
	useFrame(({ camera }) => {
		const mesh = meshRef.current;
		if (!mesh || !(camera instanceof THREE.PerspectiveCamera)) return;
		camera.getWorldDirection(cameraForward);
		mesh.position
			.copy(camera.position)
			.addScaledVector(cameraForward, AVATAR_SCENE_BACKDROP_DISTANCE);
		mesh.quaternion.copy(camera.quaternion);

		const viewHeight =
			2 *
			AVATAR_SCENE_BACKDROP_DISTANCE *
			Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
		const viewWidth = viewHeight * camera.aspect;
		const image = texture.image as { width: number; height: number } | null;
		const imageAspect = image ? image.width / image.height : camera.aspect;
		if (imageAspect > camera.aspect) {
			mesh.scale.set(viewHeight * imageAspect, viewHeight, 1);
		} else {
			mesh.scale.set(viewWidth, viewWidth / imageAspect, 1);
		}
	});

	return (
		<mesh ref={meshRef} renderOrder={-1000} frustumCulled={false}>
			<planeGeometry args={[1, 1]} />
			<meshBasicMaterial
				map={texture}
				toneMapped={false}
				depthWrite={false}
				depthTest={false}
			/>
		</mesh>
	);
}

/**
 * Moves the preview camera between framings with a short glide, and lets the
 * Instructor drag, zoom, and orbit only on the orbit stage.
 */
function AvatarSceneCameraRig({ framing }: { framing: AvatarSceneFraming }) {
	const controlsRef = useRef<CameraControls>(null);
	const placedRef = useRef(false);

	useEffect(() => {
		const controls = controlsRef.current;
		if (!controls) return;
		const {
			position: [positionX, positionY, positionZ],
			target: [targetX, targetY, targetZ],
		} = AVATAR_SCENE_FRAMING_CAMERA[framing];
		// The first placement is immediate, so the scene never opens mid-glide.
		void controls.setLookAt(
			positionX,
			positionY,
			positionZ,
			targetX,
			targetY,
			targetZ,
			placedRef.current,
		);
		placedRef.current = true;
	}, [framing]);

	return (
		<CameraControls
			ref={controlsRef}
			enabled={framing === AVATAR_SCENE_FRAMING.ORBIT_STAGE}
			smoothTime={0.35}
			{...AVATAR_SCENE_ORBIT_LIMITS}
		/>
	);
}

/** A contact shadow so the feet stand on something, and a disc on the orbit stage. */
function AvatarSceneFloor({ showStage }: { showStage: boolean }) {
	const [x, , z] = AVATAR_SCENE_AVATAR_POSITION;
	return (
		<group position={[x, AVATAR_SCENE_FEET_Y, z]}>
			<ContactShadows
				position={[0, 0.01, 0]}
				scale={7}
				resolution={512}
				far={6}
				blur={2.4}
				opacity={0.55}
			/>
			{showStage ? (
				<mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
					<circleGeometry args={[3.2, 64]} />
					<meshStandardMaterial
						color="#cfc8bd"
						roughness={0.95}
						transparent
						opacity={0.85}
					/>
				</mesh>
			) : null}
		</group>
	);
}
