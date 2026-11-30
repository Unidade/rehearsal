import { Bone, Euler, Quaternion, type Object3D, SkinnedMesh } from "three";

/** Additive secondary animation for RPM rigs; bind once and reuse every object per frame. */
export function createAvatarPresenceAnimator(
	root: Object3D,
	random: () => number = Math.random,
) {
	const headBones: Bone[] = [];
	const eyeBones: Bone[] = [];
	const morphs = new Map<string, { influences: number[]; index: number }[]>();
	root.traverse((node) => {
		if (node instanceof Bone) {
			if (node.name === "Head") headBones.push(node);
			if (node.name === "LeftEye" || node.name === "RightEye")
				eyeBones.push(node);
		}
		if (
			node instanceof SkinnedMesh &&
			node.morphTargetDictionary &&
			node.morphTargetInfluences
		) {
			for (const name of [
				"eyeBlinkLeft",
				"eyeBlinkRight",
				"eyesClosed",
				"browInnerUp",
				"browOuterUpLeft",
				"browOuterUpRight",
			]) {
				const index = node.morphTargetDictionary[name];
				if (index === undefined) continue;
				const bindings = morphs.get(name) ?? [];
				bindings.push({ influences: node.morphTargetInfluences, index });
				morphs.set(name, bindings);
			}
		}
	});
	const bones = [...headBones, ...eyeBones];
	const bases = bones.map((bone) => bone.quaternion.clone());
	const offset = new Quaternion();
	const rotation = new Euler(0, 0, 0, "YXZ");
	let applied = false;
	let time = 0;
	let nextBlink = 2 + random() * 3;
	let blinkStarted = -10;
	let nextGaze = 1.5 + random() * 2;
	let gazeReturn = 0;
	let targetGazeX = 0;
	let targetGazeY = 0;
	let gazeX = 0;
	let gazeY = 0;
	let speechEnvelope = 0;
	let lastSpeech = -10;
	let emphasisStarted = -10;

	function setPresenceMorph(name: string, value: number) {
		const bindings = morphs.get(name);
		if (!bindings) return;
		for (const binding of bindings) binding.influences[binding.index] = value;
	}
	function restoreAvatarPresence() {
		if (!applied) return;
		for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(bases[i]);
		for (const name of morphs.keys()) setPresenceMorph(name, 0);
		applied = false;
	}

	return {
		capabilities: {
			headMotion: headBones.length > 0,
			eyeGaze: eyeBones.length > 0,
			blink:
				morphs.has("eyesClosed") ||
				(morphs.has("eyeBlinkLeft") && morphs.has("eyeBlinkRight")),
			eyebrows:
				morphs.has("browInnerUp") ||
				morphs.has("browOuterUpLeft") ||
				morphs.has("browOuterUpRight"),
		},
		/** Run before AnimationMixer each frame, so offsets never accumulate or erase its current pose. */
		restore: restoreAvatarPresence,
		advance(elapsedSeconds: number, speechWeight: number) {
			const dt = Number.isFinite(elapsedSeconds)
				? Math.max(0, Math.min(0.1, elapsedSeconds))
				: 0;
			time += dt;
			const speaking = speechWeight > 0.035;
			if (speaking) {
				if (time - lastSpeech > 0.8) emphasisStarted = time;
				lastSpeech = time;
			}
			speechEnvelope +=
				((speaking ? 1 : 0) - speechEnvelope) * (1 - Math.exp(-dt / 0.18));
			if (time >= nextBlink) {
				blinkStarted = time;
				nextBlink = time + 3 + random() * 3;
			}
			const blinkAge = time - blinkStarted;
			const blink =
				blinkAge < 0.06
					? Math.sin(((blinkAge / 0.06) * Math.PI) / 2)
					: blinkAge < 0.18
						? Math.cos((((blinkAge - 0.06) / 0.12) * Math.PI) / 2)
						: 0;
			if (time >= nextGaze) {
				targetGazeX = (random() - 0.5) * 0.055;
				targetGazeY = (random() - 0.5) * 0.025;
				gazeReturn = time + 0.35 + random() * 0.35;
				nextGaze = time + 2.5 + random() * 2.5;
			}
			if (time >= gazeReturn) targetGazeX = targetGazeY = 0;
			const gazeBlend = 1 - Math.exp(-dt / 0.09);
			gazeX += (targetGazeX - gazeX) * gazeBlend;
			gazeY += (targetGazeY - gazeY) * gazeBlend;
			const emphasisAge = time - emphasisStarted;
			const emphasis =
				emphasisAge < 0.8 ? Math.sin((emphasisAge / 0.8) * Math.PI) ** 2 : 0;
			const presence = 0.65 + speechEnvelope * 0.35;
			for (let i = 0; i < bones.length; i++) bases[i].copy(bones[i].quaternion);
			rotation.set(
				(Math.sin(time * 0.83) * 0.006 + emphasis * 0.012) * presence,
				Math.sin(time * 0.47) * 0.014 * presence,
				Math.sin(time * 0.61) * 0.004 * presence,
			);
			offset.setFromEuler(rotation);
			for (const bone of headBones) bone.quaternion.multiply(offset);
			rotation.set(gazeY, gazeX, 0);
			offset.setFromEuler(rotation);
			for (const bone of eyeBones) bone.quaternion.multiply(offset);
			if (morphs.has("eyeBlinkLeft") && morphs.has("eyeBlinkRight")) {
				setPresenceMorph("eyeBlinkLeft", blink);
				setPresenceMorph("eyeBlinkRight", blink);
			} else setPresenceMorph("eyesClosed", blink);
			setPresenceMorph("browInnerUp", emphasis * 0.12);
			setPresenceMorph("browOuterUpLeft", emphasis * 0.06);
			setPresenceMorph("browOuterUpRight", emphasis * 0.06);
			applied = true;
		},
	};
}
