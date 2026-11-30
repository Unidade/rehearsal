export function createAudioContext(): AudioContext {
	const AudioContextConstructor =
		window.AudioContext ?? window.webkitAudioContext;
	if (!AudioContextConstructor) {
		throw new Error("Web Audio API is not supported by this browser");
	}
	return new AudioContextConstructor();
}

// ── Shared context ────────────────────────────────────────────────────
// The Rehearsal pipeline must not spawn one AudioContext per consumer: every
// extra context is another object the autoplay policy can leave suspended.
// Analysis consumers (RMS watchdog, mocks, lipsync analysers) share this one;
// contexts owned by someone else can be handed to `registerAudioContext` so
// the first user gesture resumes them all together.

let sharedContext: AudioContext | null = null;
const trackedContexts = new Set<AudioContext>();

export function getSharedAudioContext(): AudioContext {
	if (!sharedContext || sharedContext.state === "closed") {
		sharedContext = createAudioContext();
		trackedContexts.add(sharedContext);
	}
	return sharedContext;
}

/** Track a context owned by someone else so gesture unlock reaches it too. */
export function registerAudioContext(context: AudioContext | null) {
	if (context) trackedContexts.add(context);
}

/**
 * Resume every known AudioContext. Called from the first user gesture, which
 * is the only moment browsers accept as an autoplay unlock.
 */
export async function resumeAudioContexts(): Promise<void> {
	await Promise.all(
		[...trackedContexts].map(async (context) => {
			if (context.state === "closed") {
				trackedContexts.delete(context);
				return;
			}
			if (context.state !== "suspended") return;
			try {
				await context.resume();
			} catch (error) {
				console.warn("[Audio] AudioContext resume failed:", error);
			}
		}),
	);
}

/**
 * Create and resume the Rehearsal playback context in one user gesture.
 *
 * Creating the context later, while opening the LiveKit Room, misses the
 * browser's autoplay grant and can make the opening Stakeholder line silent.
 */
export async function unlockRehearsalAudioContextsFromUserGesture(): Promise<void> {
	getSharedAudioContext();
	await resumeAudioContexts();
}

declare global {
	interface Window {
		webkitAudioContext?: typeof AudioContext;
	}
}
