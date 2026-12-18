/**
 * How much the practice scene draws, from best to cheapest. Lower resolution
 * alone does not help a renderer that still cannot keep up: it draws more
 * frames, its queue stays full, and the main thread blocks on it, delaying
 * speech and every control. `PACED` also draws less often, so the queue drains.
 */
export const AVATAR_FRAME_QUALITY = {
	FULL: "full",
	REDUCED: "reduced",
	PACED: "paced",
} as const;
export type AvatarFrameQuality =
	(typeof AVATAR_FRAME_QUALITY)[keyof typeof AVATAR_FRAME_QUALITY];

/** Just under six 60 Hz frames, so display jitter cannot defer a draw to the seventh. */
export const AVATAR_PACED_DRAW_INTERVAL_MS = 96;

const AVATAR_FRAME_QUALITY_STEPS = [
	AVATAR_FRAME_QUALITY.FULL,
	AVATAR_FRAME_QUALITY.REDUCED,
	AVATAR_FRAME_QUALITY.PACED,
] as const;
const AVATAR_FRAME_RECOVERY = { first: 240, longest: 3840 } as const;

/**
 * Samples visible practice frames and answers the quality to draw at, one step
 * at a time. A single compile or tab resume cannot lower quality. Each recovery
 * doubles the wait for the next, so a renderer that is fast only at the cheaper
 * step settles there instead of alternating.
 */
export function createAvatarFrameBudget() {
	let step = 0,
		count = 0,
		slow = 0,
		fast = 0,
		recoveryFrames: number = AVATAR_FRAME_RECOVERY.first;
	const move = (by: 1 | -1) => {
		step += by;
		count = slow = fast = 0;
	};
	return (seconds: number, visible: boolean): AvatarFrameQuality => {
		if (!visible || seconds <= 0 || seconds > 1) {
			count = slow = fast = 0;
			return AVATAR_FRAME_QUALITY_STEPS[step];
		}
		fast = seconds < 0.022 ? fast + 1 : 0;
		if (seconds > 0.04) slow++;
		if (++count === 16) {
			if (slow >= 12 && step < AVATAR_FRAME_QUALITY_STEPS.length - 1) move(1);
			count = slow = 0;
		}
		if (step > 0 && fast >= recoveryFrames) {
			move(-1);
			recoveryFrames = Math.min(
				recoveryFrames * 2,
				AVATAR_FRAME_RECOVERY.longest,
			);
		}
		return AVATAR_FRAME_QUALITY_STEPS[step];
	};
}
