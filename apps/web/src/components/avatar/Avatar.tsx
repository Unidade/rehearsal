import { useAnimations, useFBX, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import {
	type AvatarLipsyncDriver,
	VISEMES,
	type VisemeValue,
} from "@/lib/lipsync";
import { createAvatarPresenceAnimator } from "@/lib/avatar-presence";

interface AvatarProps {
	modelPath: string;
	/** The speech that moves this avatar's mouth; null keeps it at rest. */
	lipsync: AvatarLipsyncDriver | null;
	/** The greeting plays only once the Student can answer it. */
	greetingUnlocked: boolean;
	onReadinessChange: (ready: boolean) => void;
	position?: [number, number, number];
	scale?: number;
}

const VISEME_VALUES: VisemeValue[] = Object.values(VISEMES);

/** One morph target across every skinned mesh that carries it. */
interface MorphBinding {
	influences: number[];
	index: number;
}

export function Avatar({
	modelPath,
	lipsync,
	greetingUnlocked,
	onReadinessChange,
	position = [0, -3.5, 5],
	scale = 3,
}: AvatarProps) {
	const { scene } = useGLTF(modelPath);
	const { animations: idleRaw } = useFBX("/animations/Idle.fbx");
	const { animations: standingGreetingRaw } = useFBX(
		"/animations/StandingGreeting.fbx",
	);
	const model = useMemo(() => cloneSkeleton(scene), [scene]);
	const animationRootRef = useRef<THREE.Group>(null);
	const presenceAnimator = useMemo(
		() => createAvatarPresenceAnimator(model),
		[model],
	);
	useFrame(() => presenceAnimator.restore(), -1);
	useEffect(() => () => presenceAnimator.restore(), [presenceAnimator]);
	const clips = useMemo(() => {
		const greetingClip = standingGreetingRaw[0]?.clone();
		const idleClip = idleRaw[0]?.clone();

		if (greetingClip) greetingClip.name = "StandingGreeting";
		if (idleClip) idleClip.name = "Idle";

		return [greetingClip, idleClip].filter(Boolean) as THREE.AnimationClip[];
	}, [standingGreetingRaw, idleRaw]);
	const { actions, mixer } = useAnimations(clips, animationRootRef);

	// Resolved once per model instead of a dictionary lookup per mesh per morph
	// per frame.
	const morphBindings = useMemo(() => {
		const bindings = new Map<string, MorphBinding[]>();
		model.traverse((child) => {
			if (
				!(child instanceof THREE.SkinnedMesh) ||
				!child.morphTargetDictionary ||
				!child.morphTargetInfluences
			) {
				return;
			}
			for (const [target, index] of Object.entries(
				child.morphTargetDictionary,
			)) {
				const list = bindings.get(target) ?? [];
				list.push({ influences: child.morphTargetInfluences, index });
				bindings.set(target, list);
			}
		});
		return bindings;
	}, [model]);

	const onReadinessChangeRef = useRef(onReadinessChange);
	onReadinessChangeRef.current = onReadinessChange;
	useEffect(() => {
		return () => {
			onReadinessChangeRef.current(false);
		};
	}, []);

	// The greeting is an invitation to speak: it only plays once the boot
	// machine says the Student is present and able to answer. Until then the
	// avatar idles, so nobody is greeted by a scene that is still loading.
	useEffect(() => {
		const greetingAction = greetingUnlocked
			? actions.StandingGreeting
			: undefined;
		const idleAction = actions.Idle;
		if (!actions.StandingGreeting && !idleAction) return;

		onReadinessChangeRef.current(true);

		const handleFinished = (event: { action: THREE.AnimationAction }) => {
			if (event.action !== greetingAction || !idleAction) return;
			idleAction.reset().fadeIn(0.3).play();
			greetingAction.fadeOut(0.2);
		};

		if (greetingAction) {
			greetingAction.reset();
			greetingAction.setLoop(THREE.LoopOnce, 1);
			greetingAction.clampWhenFinished = true;
			greetingAction.fadeIn(0.2).play();
			mixer.addEventListener("finished", handleFinished);
		} else if (idleAction) {
			idleAction.reset().fadeIn(0.3).play();
		}

		return () => {
			mixer.removeEventListener("finished", handleFinished);
			greetingAction?.fadeOut(0.2);
			idleAction?.fadeOut(0.2);
		};
	}, [actions, mixer, greetingUnlocked]);

	const lerpMorphTarget = (target: string, value: number, speed: number) => {
		const bindings = morphBindings.get(target);
		if (!bindings) return;
		for (const binding of bindings) {
			binding.influences[binding.index] = THREE.MathUtils.lerp(
				binding.influences[binding.index],
				value,
				speed,
			);
		}
	};

	useFrame((_state, delta) => {
		// Each driver belongs to exactly one scene, which alone advances it.
		if (!lipsync) {
			presenceAnimator.advance(delta, 0);
			return;
		}
		lipsync.advanceAvatarLipsyncFrame();

		// Apply the already eased weights directly; a second lerp adds frame-rate-dependent lag.
		const weights = lipsync.weights;
		let speechWeight = 0;
		for (const viseme of VISEME_VALUES) {
			speechWeight += weights[viseme];
			lerpMorphTarget(viseme, weights[viseme], 1);
		}
		lerpMorphTarget("jawOpen", lipsync.getJawOpen(), 1);
		presenceAnimator.advance(delta, speechWeight);
	});

	return (
		<group
			position={position}
			scale={scale}
			dispose={null}
			ref={animationRootRef}
		>
			<primitive object={model} />
		</group>
	);
}
