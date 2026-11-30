import { Bone, Group, Quaternion, SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createAvatarPresenceAnimator } from "./avatar-presence";

function createPresenceRig() {
	const root = new Group();
	const head = new Bone();
	head.name = "Head";
	const left = new Bone();
	left.name = "LeftEye";
	const right = new Bone();
	right.name = "RightEye";
	root.add(head);
	head.add(left, right);
	return { root, head, left, right };
}

describe("Ready Player Me secondary animation", () => {
	it("reports actual rig controls and adds paired gaze and subtle head movement", () => {
		const { root, head, left, right } = createPresenceRig();
		const animator = createAvatarPresenceAnimator(root, () => 0.75);
		expect(animator.capabilities).toEqual({
			headMotion: true,
			eyeGaze: true,
			blink: false,
			eyebrows: false,
		});
		for (let i = 0; i < 190; i++) {
			animator.restore();
			animator.advance(1 / 60, 0.3);
		}
		expect(head.quaternion.angleTo(new Quaternion())).toBeGreaterThan(0.001);
		expect(left.quaternion.angleTo(new Quaternion())).toBeGreaterThan(0.001);
		expect(left.quaternion.angleTo(right.quaternion)).toBeLessThan(1e-7);
	});
	it("does not accumulate offsets or overwrite the next body animation pose", () => {
		const { root, head } = createPresenceRig();
		const animator = createAvatarPresenceAnimator(root, () => 0.5);
		for (let i = 0; i < 10000; i++) {
			animator.restore();
			animator.advance(1 / 60, 0);
			expect(head.quaternion.angleTo(new Quaternion())).toBeLessThan(0.03);
		}
		animator.restore();
		expect(head.quaternion.equals(new Quaternion())).toBe(true);
		const animatedPose = new Quaternion().setFromAxisAngle(
			head.position.set(0, 1, 0),
			0.3,
		);
		head.quaternion.copy(animatedPose);
		animator.advance(1 / 60, 0.3);
		animator.restore();
		expect(head.quaternion.equals(animatedPose)).toBe(true);
	});
	it("blinks and adds restrained eyebrow emphasis only when those morph targets exist", () => {
		const { root } = createPresenceRig();
		const mesh = new SkinnedMesh();
		mesh.morphTargetDictionary = {
			eyeBlinkLeft: 0,
			eyeBlinkRight: 1,
			browInnerUp: 2,
		};
		mesh.morphTargetInfluences = [0, 0, 0];
		root.add(mesh);
		const animator = createAvatarPresenceAnimator(root, () => 0);
		expect(animator.capabilities.blink).toBe(true);
		expect(animator.capabilities.eyebrows).toBe(true);
		let maximumBlink = 0;
		let maximumBrow = 0;
		for (let i = 0; i < 180; i++) {
			animator.restore();
			animator.advance(1 / 60, 0.3);
			expect(mesh.morphTargetInfluences[0]).toBe(mesh.morphTargetInfluences[1]);
			maximumBlink = Math.max(maximumBlink, mesh.morphTargetInfluences[0]);
			maximumBrow = Math.max(maximumBrow, mesh.morphTargetInfluences[2]);
		}
		expect(maximumBlink).toBeGreaterThan(0.9);
		expect(maximumBrow).toBeGreaterThan(0.1);
		expect(maximumBrow).toBeLessThanOrEqual(0.12);
		animator.restore();
		expect(mesh.morphTargetInfluences).toEqual([0, 0, 0]);
	});
});
