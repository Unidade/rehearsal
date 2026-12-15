/** Sample visible practice frames. A single compile or tab resume cannot lower quality. */
export function createAvatarFrameBudget() {
	let count = 0,
		slow = 0,
		fast = 0,
		reduced = false;
	return (seconds: number, visible: boolean): boolean | undefined => {
		if (!visible || seconds <= 0 || seconds > 1) {
			count = slow = fast = 0;
			return;
		}
		if (reduced) {
			fast = seconds < 0.022 ? fast + 1 : 0;
			if (fast < 240) return;
			fast = 0;
			reduced = false;
			return false;
		}
		if (seconds > 0.04) slow++;
		if (++count < 16) return;
		reduced = slow >= 12;
		count = slow = 0;
		if (reduced) return true;
	};
}
