import { LiveAgentDiagnostics } from "./live-agent-diagnostics";
import {
	ConnectionState,
	DisconnectReason,
	type LocalParticipant,
	type LocalTrack,
	TrackEvent,
	ParticipantKind,
	type RemoteAudioTrack,
	type RemoteParticipant,
	Room,
	RoomEvent,
	type RoomEventCallbacks,
	Track,
} from "livekit-client";
import {
	LIVE_AGENT_FAILURE_ATTRIBUTE,
	LIVE_AGENT_SPEECH_ATTRIBUTE,
	LIVE_AGENT_STUDENT_PLAYBACK_TOPIC,
	LIVE_AGENT_FAILURE_CODE,
	parseLiveAgentFailure,
	REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE,
	REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC,
	RehearsalTypedMessageClientIdSchema,
	type LiveAgentFailure,
} from "@rehearsal/shared";
import { LiveAgentHttpErrorResponseSchema } from "@rehearsal/shared/contracts/live-agent";
import { getSharedAudioContext } from "@/lib/browser-audio";
import {
	connectFrequencySourceToLipsync,
	disconnectLipsyncInput,
	frequencySourceFromAnalyser,
} from "@/lib/lipsync";
import { acquireRehearsalLiveAttachment } from "@/api/rehearsals";
import {
	narrowRehearsalApiDomainFailure,
	type RehearsalApiFailure,
} from "@/lib/api-client";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";
import {
	REHEARSAL_TYPED_MESSAGE_LIVE_SEND_FAILURE_MESSAGE,
	type RehearsalLiveTypedMessageSendResult,
} from "@/lib/rehearsal-typed-message";
import { openLiveAgentAudioPlayback } from "./live-agent-audio-playback";
import { hasConnectedLiveAgentParticipant } from "./live-agent-participant-readiness";
import {
	streamLiveAgentTranscript,
	type LiveAgentTranscriptTurn,
} from "./live-agent-transcript";

/** Backoff for automatic reconnection after an interrupted Live conversation. */
export const LIVE_AGENT_RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000];
export const LIVE_AGENT_READY_TIMEOUT_MS = 20_000;
/**
 * How long the conversation may report "reconnecting" before a Room is joined
 * again, whether LiveKit is recovering the transport itself or this runtime is
 * rebuilding the Room. Past it the Student gets the explicit retry instead.
 */
export const LIVE_AGENT_RECONNECT_DEADLINE_MS = 30_000;

/**
 * LiveKit Agents protocol topics. The Agent publishes both sides of the
 * conversation on `lk.transcription` and reads typed input from `lk.chat`;
 * `lk.agent.state` is the participant attribute it reports its turn state on.
 */
const TOPIC_TRANSCRIPTION = "lk.transcription";
const TOPIC_CHAT = "lk.chat";
const ATTRIBUTE_AGENT_STATE = "lk.agent.state";

/** Only an unconfigured LiveKit project is reported as such; every other refusal is a failed connection. */
function mapSessionFailure(failure: RehearsalApiFailure): LiveAgentFailure {
	const liveAgentFailure = narrowRehearsalApiDomainFailure(
		failure,
		LiveAgentHttpErrorResponseSchema,
	);
	return {
		code:
			liveAgentFailure?.code === LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE
				? LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE
				: LIVE_AGENT_FAILURE_CODE.CONNECTION_FAILED,
	};
}

/** The failure an Agent in the participant snapshot has already published, if any. */
function findLiveAgentParticipantFailure(
	participants: Iterable<Pick<RemoteParticipant, "kind" | "attributes">>,
): LiveAgentFailure | null {
	for (const participant of participants) {
		if (participant.kind !== ParticipantKind.AGENT) continue;
		const failure = parseLiveAgentFailure(
			participant.attributes[LIVE_AGENT_FAILURE_ATTRIBUTE],
		);
		if (failure) return failure;
	}
	return null;
}

function mapLiveKitDisconnectFailure(
	reason?: DisconnectReason,
): LiveAgentFailure {
	return {
		code:
			reason === DisconnectReason.JOIN_FAILURE
				? LIVE_AGENT_FAILURE_CODE.CONNECTION_FAILED
				: LIVE_AGENT_FAILURE_CODE.CONNECTION_LOST,
	};
}

/** The Agent playback this runtime holds open; the default also feeds lipsync. */
interface LiveAgentConversationPlayback {
	readonly trackSid: string | undefined;
	setVolume(volume: number): void;
	close(): void;
}

/** The part of a LiveKit Room this runtime uses. */
export type LiveAgentConversationRoom = Pick<
	Room,
	| "state"
	| "canPlaybackAudio"
	| "connect"
	| "disconnect"
	| "startAudio"
	| "registerTextStreamHandler"
> & {
	on<Event extends keyof RoomEventCallbacks>(
		event: Event,
		listener: RoomEventCallbacks[Event],
	): LiveAgentConversationRoom;
	readonly remoteParticipants: ReadonlyMap<
		string,
		Pick<RemoteParticipant, "kind" | "attributes">
	>;
	readonly localParticipant: Pick<LocalParticipant, "identity"> & {
		readonly audioTrackPublications: ReadonlyMap<
			string,
			{ readonly track?: { stop(): void } }
		>;
		setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
		sendText(
			text: string,
			options: Parameters<LocalParticipant["sendText"]>[1],
		): Promise<unknown>;
	};
};

/** Browser boundaries, injected so the runtime can be driven by fakes in tests. */
export interface LiveAgentConversationRuntimeDependencies {
	acquireAttachment: typeof acquireRehearsalLiveAttachment;
	createRoom(preferredMicDeviceId: string | null): LiveAgentConversationRoom;
	openPlayback(
		track: RemoteAudioTrack,
		volume: number,
		diagnostics: LiveAgentDiagnostics,
	): LiveAgentConversationPlayback;
	/** Where a pointer or key press can unblock autoplay. */
	gestureTarget: Pick<EventTarget, "addEventListener" | "removeEventListener">;
}

const BROWSER_LIVE_AGENT_CONVERSATION_DEPENDENCIES: LiveAgentConversationRuntimeDependencies =
	{
		acquireAttachment: acquireRehearsalLiveAttachment,
		createRoom: (preferredMicDeviceId) =>
			// The Agent's audio is rendered through this context rather than by the
			// audio element directly, which is what lets the lipsync analyser sit in
			// the playback chain instead of diverting it. It is the shared context,
			// so the first user gesture resumes it, and passing it in (rather than
			// `true`) keeps ownership here: LiveKit only closes one it created.
			new Room({
				adaptiveStream: false,
				dynacast: false,
				webAudioMix: { audioContext: getSharedAudioContext() },
				// Stated as a preference rather than `exact`: a Student returning to a
				// Rehearsal on a machine that no longer has that device still gets a
				// working microphone instead of a failed publication.
				audioCaptureDefaults: preferredMicDeviceId
					? { deviceId: preferredMicDeviceId }
					: undefined,
			}),
		// The playback module owns one LiveKit-managed graph and exposes the
		// analyser inside it. Playback and lipsync therefore share one context, one
		// autoplay lifecycle, and the spectrum of the rendered path.
		openPlayback: (track, volume, diagnostics) => {
			const playback = openLiveAgentAudioPlayback(
				track,
				volume,
				getSharedAudioContext(),
			);
			const source = frequencySourceFromAnalyser(playback.analyser);
			const read = source.readRms;
			if (read)
				source.readRms = () => {
					const rms = read();
					diagnostics.playbackFrame(rms, track);
					return rms;
				};
			connectFrequencySourceToLipsync(source);
			return {
				trackSid: track.sid,
				setVolume: (nextVolume) => playback.setVolume(nextVolume),
				close: () => {
					playback.close();
					disconnectLipsyncInput();
				},
			};
		},
		gestureTarget: globalThis,
	};

interface LiveAgentConversationRuntimeOptions {
	getRehearsalId(): string;
	/**
	 * Whether the Instructor allowed voice in this Room. Text-only Rooms join
	 * the session as listeners: nothing here ever publishes a microphone track,
	 * so the browser never has a reason to prompt for a device the Student
	 * cannot use.
	 */
	isVoiceEnabled(): boolean;
	dependencies?: LiveAgentConversationRuntimeDependencies;
}

/**
 * The Rehearsal's voice channel, on LiveKit: the one owner of its Room,
 * listeners, timers, playback, and autoplay recovery.
 *
 * The Agent worker owns speech recognition, turn-taking, barge-in, the language
 * model and text-to-speech, and it is the Agent — not this browser — that
 * persists every turn to the Rehearsal API. The browser's whole job is to ask
 * the server for a join token, publish the microphone, play what comes back,
 * and mirror the Agent's transcription stream into the local transcript so the
 * Student sees the conversation as it happens.
 *
 * Nothing here is authoritative: the transcript rendered from these events is a
 * live view, and the stored `messages` rows the Agent writes are the record.
 * The runtime publishes its state to the audio and chat stores; React binds
 * its commands. It has no terminal state, so a StrictMode remount reuses it.
 */
export class LiveAgentConversationRuntime {
	readonly #options: LiveAgentConversationRuntimeOptions;
	readonly #dependencies: LiveAgentConversationRuntimeDependencies;
	#room: LiveAgentConversationRoom | null = null;
	#isConnecting = false;
	/** The live-session attempt this browser last attached to. */
	#attachedLiveSessionId: string | null = null;
	/**
	 * The attached attempt's Agent left, or never arrived before its deadline.
	 * The server can still report such an attempt as active for a while, so the
	 * next join replaces it rather than reattaching to a Room no Agent serves.
	 */
	#isAttachedLiveSessionAbandoned = false;
	/**
	 * Which attempt owns the shared state.
	 *
	 * `disconnect()` is asynchronous, so a torn-down room keeps emitting events
	 * for a while — sometimes after its replacement has already connected. Every
	 * attempt captures the generation it was created under and ignores its own
	 * callbacks once superseded.
	 */
	#generation = 0;
	#shouldStayConnected = false;
	/** Rebuilds since the Agent was last ready; a join alone does not reset it. */
	#reconnectAttempts = 0;
	#reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	/** Bounds the current stretch of "reconnecting"; survives each rebuild's teardown. */
	#reconnectDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
	/**
	 * The deadline for the Agent's current absence from the current Room. One
	 * absence keeps one deadline however often the Room reconnects meanwhile.
	 */
	#agentReadyTimer: ReturnType<typeof setTimeout> | null = null;
	/** The current absence has already outlasted its deadline. */
	#agentReadyDeadlineExpired = false;
	#playback: LiveAgentConversationPlayback | null = null;
	/** The Agent whose attached audio has not yet been reported as playing. */
	#unreportedPlaybackAgentIdentity: string | null = null;
	#playbackGestureCleanup: (() => void) | null = null;
	#greetingSeen = false;
	#releaseMicrophone: (() => void) | null = null;
	/** A `setMicrophoneEnabled` call is in flight; later toggles wait for it. */
	#mutePending = false;
	#diagnostics?: LiveAgentDiagnostics;

	#observePublication(track: LocalTrack) {
		this.#releaseMicrophone?.();
		const update = () => {
			this.#diagnostics?.record("microphone_track");
			useAudioStore.setState({ microphoneTrack: track.mediaStreamTrack });
		};
		const ended = () => {
			if (
				track.mediaStreamTrack.readyState === "ended" &&
				!useAudioStore.getState().isMuted
			) {
				this.#microphoneFailed();
			}
		};
		track.on(TrackEvent.Restarted, update);
		track.on(TrackEvent.Muted, ended);
		this.#releaseMicrophone = () => {
			track.off(TrackEvent.Restarted, update);
			track.off(TrackEvent.Muted, ended);
			useAudioStore.setState({ microphoneTrack: null });
		};
		update();
	}

	/**
	 * Brings the room's microphone to the Student's mute intent.
	 *
	 * Overlapping `setMicrophoneEnabled` calls race each other, so the join's
	 * publication and every toggle come through here one call at a time. A
	 * toggle made meanwhile only records its intent in the store; each settled
	 * call is followed by another while that intent differs from what was
	 * applied. A room that is no longer current is left alone, and a rejection
	 * propagates to the caller.
	 */
	async #applyMicrophoneMuteIntent(
		room: LiveAgentConversationRoom,
		muted: boolean,
	) {
		this.#mutePending = true;
		try {
			let applied = muted;
			await room.localParticipant.setMicrophoneEnabled(!applied);
			while (
				this.#room === room &&
				useAudioStore.getState().isMuted !== applied
			) {
				applied = useAudioStore.getState().isMuted;
				await room.localParticipant.setMicrophoneEnabled(!applied);
			}
		} finally {
			if (this.#room === room) this.#mutePending = false;
		}
	}

	#microphoneFailed() {
		this.#shouldStayConnected = false;
		this.#diagnostics?.record("microphone_failed");
		this.#teardown();
		this.#setConnectionFailure({
			code: LIVE_AGENT_FAILURE_CODE.MICROPHONE_UNAVAILABLE,
		});
	}

	constructor(options: LiveAgentConversationRuntimeOptions) {
		this.#options = options;
		this.#dependencies =
			options.dependencies ?? BROWSER_LIVE_AGENT_CONVERSATION_DEPENDENCIES;
	}

	#setConnectionFailure(failure: LiveAgentFailure) {
		this.#clearReconnectDeadline();
		useAudioStore
			.getState()
			.setLiveAgentConnection({ status: "failed", failure });
	}

	/** The Agent reported a terminal failure: stop, and wait for an explicit retry. */
	#failLiveAgentPipeline(
		failure: LiveAgentFailure,
		diagnostics: LiveAgentDiagnostics,
	) {
		diagnostics.record("pipeline_failure", {
			code: failure.code,
			correlationId: failure.correlationId,
		});
		this.#shouldStayConnected = false;
		this.#isAttachedLiveSessionAbandoned = true;
		this.#teardown();
		this.#setConnectionFailure(failure);
	}

	/**
	 * Reports "reconnecting" and starts its deadline unless one already runs:
	 * one stretch keeps one deadline across every rebuild inside it.
	 */
	#reportLiveAgentReconnecting() {
		useAudioStore.getState().setLiveAgentConnection({ status: "reconnecting" });
		if (this.#reconnectDeadlineTimer) return;
		const deadline = setTimeout(() => {
			if (this.#reconnectDeadlineTimer !== deadline) return;
			this.#reconnectDeadlineTimer = null;
			if (!this.#shouldStayConnected) return;
			this.#diagnostics?.record("reconnect_timeout");
			console.error(
				"[Audio] Reconnection gave up after",
				LIVE_AGENT_RECONNECT_DEADLINE_MS,
				"ms",
			);
			this.#abandonLiveAgentReconnection();
		}, LIVE_AGENT_RECONNECT_DEADLINE_MS);
		this.#reconnectDeadlineTimer = deadline;
	}

	#clearReconnectDeadline() {
		if (!this.#reconnectDeadlineTimer) return;
		clearTimeout(this.#reconnectDeadlineTimer);
		this.#reconnectDeadlineTimer = null;
	}

	/**
	 * Stops recovering on its own and reports the lost connection. Whatever
	 * attempt was attached is treated as dead, so the Student's retry replaces it.
	 */
	#abandonLiveAgentReconnection() {
		this.#shouldStayConnected = false;
		this.#isAttachedLiveSessionAbandoned = true;
		this.#reconnectAttempts = 0;
		this.#clearReconnectTimer();
		this.#teardown();
		this.#setConnectionFailure(mapLiveKitDisconnectFailure());
	}

	/** Ends the Agent's current absence: its deadline and whether it passed. */
	#clearAgentReadyDeadline() {
		this.#agentReadyDeadlineExpired = false;
		if (!this.#agentReadyTimer) return;
		clearTimeout(this.#agentReadyTimer);
		this.#agentReadyTimer = null;
	}

	/** The Agent was observed in the current Room, possibly after its deadline. */
	#markLiveAgentReady(diagnostics: LiveAgentDiagnostics) {
		this.#clearAgentReadyDeadline();
		this.#clearReconnectDeadline();
		// Only a present Agent ends a recovery; a join alone can be the next
		// flap, so the backoff keeps counting until here.
		this.#reconnectAttempts = 0;
		this.#isAttachedLiveSessionAbandoned = false;
		const audio = useAudioStore.getState();
		if (audio.liveAgentConnection.status === "connected") return;
		diagnostics.record("agent_ready");
		audio.setLiveAgentConnection({ status: "connected" });
	}

	/**
	 * Settles readiness from the Room's participant snapshot, once the join has
	 * published and again after each LiveKit reconnection, since neither
	 * guarantees a participant event for an Agent that is already there or has
	 * gone.
	 *
	 * An absent Agent gets one deadline. A reconnection while it runs keeps it
	 * rather than restarting it, and once it has passed a reconnection that
	 * still finds no Agent reports the failure again without a new wait. Agent
	 * events still recover the Room after the deadline; if the Room is rebuilt
	 * first, the rebuild replaces the attempt.
	 */
	#settleLiveAgentReadiness(
		room: LiveAgentConversationRoom,
		isCurrent: () => boolean,
		diagnostics: LiveAgentDiagnostics,
	) {
		if (hasConnectedLiveAgentParticipant(room.remoteParticipants.values())) {
			this.#markLiveAgentReady(diagnostics);
			return;
		}
		if (this.#agentReadyDeadlineExpired) {
			this.#setConnectionFailure({
				code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
			});
			return;
		}
		useAudioStore.getState().setLiveAgentConnection({ status: "connecting" });
		if (this.#agentReadyTimer) return;
		const deadline = setTimeout(() => {
			if (this.#agentReadyTimer !== deadline) return;
			this.#agentReadyTimer = null;
			if (!isCurrent()) return;
			this.#agentReadyDeadlineExpired = true;
			this.#isAttachedLiveSessionAbandoned = true;
			diagnostics.record("agent_ready_timeout");
			// Readiness is observational. Never turn a delayed participant update
			// into CLIENT_REQUEST_LEAVE by disconnecting a healthy room: the server
			// still owns the session, and a late Agent recovers it.
			this.#setConnectionFailure({
				code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
			});
		}, LIVE_AGENT_READY_TIMEOUT_MS);
		this.#agentReadyTimer = deadline;
	}

	#clearReconnectTimer() {
		if (!this.#reconnectTimer) return;
		clearTimeout(this.#reconnectTimer);
		this.#reconnectTimer = null;
	}

	#detachAgentAudioPlayback() {
		this.#playback?.close();
		this.#playback = null;
		this.#unreportedPlaybackAgentIdentity = null;
	}

	/**
	 * Tells the Agent, once per subscribed track, that its audio plays here.
	 * The Agent holds its opening line for this report: audio it sends before
	 * the browser attaches the track never reaches the Student.
	 */
	#reportAgentAudioPlayback(room: LiveAgentConversationRoom) {
		const agentIdentity = this.#unreportedPlaybackAgentIdentity;
		if (!agentIdentity || !room.canPlaybackAudio) return;
		this.#unreportedPlaybackAgentIdentity = null;
		void room.localParticipant
			.sendText("playing", {
				topic: LIVE_AGENT_STUDENT_PLAYBACK_TOPIC,
				destinationIdentities: [agentIdentity],
			})
			.catch(() => {});
	}

	#clearAudioPlaybackGesture() {
		this.#playbackGestureCleanup?.();
		this.#playbackGestureCleanup = null;
	}

	#recoverBlockedRoomAudioPlayback(room: LiveAgentConversationRoom) {
		if (room.canPlaybackAudio) {
			this.#clearAudioPlaybackGesture();
			return;
		}
		if (this.#playbackGestureCleanup) return;

		const { gestureTarget } = this.#dependencies;
		const resumePlayback = () => {
			this.#clearAudioPlaybackGesture();
			void room.startAudio().catch(() => {
				if (this.#room === room) this.#recoverBlockedRoomAudioPlayback(room);
			});
		};
		gestureTarget.addEventListener("pointerdown", resumePlayback, {
			once: true,
		});
		gestureTarget.addEventListener("keydown", resumePlayback, { once: true });
		this.#playbackGestureCleanup = () => {
			gestureTarget.removeEventListener("pointerdown", resumePlayback);
			gestureTarget.removeEventListener("keydown", resumePlayback);
		};
	}

	/** Invalidates the current attempt, then releases what it held. Idempotent. */
	#teardown() {
		this.#generation += 1;
		this.#diagnostics?.close();
		this.#diagnostics = undefined;
		this.#releaseMicrophone?.();
		this.#releaseMicrophone = null;
		this.#mutePending = false;
		this.#isConnecting = false;
		this.#clearAgentReadyDeadline();
		const room = this.#room;
		this.#room = null;
		if (room) {
			// MediaStreamTrack.stop() is synchronous. Do it before the asynchronous
			// LiveKit disconnect so a tab handoff cannot overlap microphone capture.
			for (const publication of room.localParticipant.audioTrackPublications.values()) {
				publication.track?.stop();
			}
			void room.disconnect().catch(() => {});
		}
		this.#clearAudioPlaybackGesture();
		this.#detachAgentAudioPlayback();
		const audio = useAudioStore.getState();
		audio.resetReadiness();
		audio.setLeiaGenerating(false);
		audio.setLeiaSpeaking(false);
		if (!this.#shouldStayConnected) audio.setMuted(false);
	}

	/**
	 * Stops the conversation without reporting it as a Student Stop: used for an
	 * active-tab handoff and when the Rehearsal view unmounts. No reconnect or
	 * timer survives it.
	 */
	release = () => {
		this.#shouldStayConnected = false;
		this.#reconnectAttempts = 0;
		this.#clearReconnectTimer();
		this.#clearReconnectDeadline();
		this.#teardown();
	};

	/**
	 * Stop, as the Student issues it.
	 *
	 * The server is asked to end the session, and it is the server that ends it
	 * at LiveKit. Dropping this browser's own connection first would only hide
	 * an Agent that is still running.
	 */
	disconnect = () => {
		this.#shouldStayConnected = false;
		this.#reconnectAttempts = 0;
		this.#clearReconnectTimer();
		this.#clearReconnectDeadline();
		useAudioStore.getState().setLiveAgentConnection({ status: "idle" });
		this.#teardown();
	};

	/**
	 * `replaceAttempt` is the Student's deliberate retry: the API ends the
	 * attempt this browser was attached to and records a new one, rather than
	 * reattaching to a room whose Agent has failed or left. An automatic rebuild
	 * does the same once that attempt is known to be abandoned.
	 */
	connect = async (options: { replaceAttempt?: boolean } = {}) => {
		if (this.#room || this.#isConnecting) return;
		this.#shouldStayConnected = true;
		this.#isConnecting = true;
		useAudioStore.getState().setLiveAgentConnection({ status: "connecting" });

		const generation = ++this.#generation;
		const started = performance.now();
		const isCurrent = () => this.#generation === generation;

		try {
			const replaceLiveSessionId =
				options.replaceAttempt || this.#isAttachedLiveSessionAbandoned
					? this.#attachedLiveSessionId
					: null;
			const session = await this.#dependencies.acquireAttachment(
				this.#options.getRehearsalId(),
				replaceLiveSessionId ? { replaceLiveSessionId } : {},
			);
			if (!isCurrent()) return;
			if (!session.ok) {
				// A refused session is a settled answer, not a blip. Retrying a
				// read-only Rehearsal just leaves the Student watching
				// "Reconectando" forever, so stop and say why.
				this.#shouldStayConnected = false;
				this.#isConnecting = false;
				this.#setConnectionFailure(mapSessionFailure(session.failure));
				return;
			}

			// The capture device is the one the Student confirmed on the preparation
			// screen; without it the SDK would silently reopen the browser default.
			const room = this.#dependencies.createRoom(
				useAudioStore.getState().preferredMicDeviceId,
			);
			// The attempt owns the room before any fallible join/publication step so
			// every failure and route cleanup can dispose the exact local attachment.
			this.#room = room;
			const diagnostics = new LiveAgentDiagnostics(
				session.data.liveSessionId,
				started,
			);
			this.#diagnostics = diagnostics;
			diagnostics.record("attached", {
				rehearsalId: this.#options.getRehearsalId(),
			});
			this.#listenToRoom(room, isCurrent, diagnostics);

			this.#attachedLiveSessionId = session.data.liveSessionId;
			this.#isAttachedLiveSessionAbandoned = false;
			const connecting = performance.now();
			await room.connect(session.data.url, session.data.token);
			diagnostics.record("joined", {
				durationMs: performance.now() - connecting,
			});
			if (!isCurrent()) {
				void room.disconnect().catch(() => {});
				return;
			}
			// The Agent may have failed before this browser finished joining. That
			// does not produce a local attribute-change event, so the initial
			// participant snapshot is part of the handshake too.
			const failure = findLiveAgentParticipantFailure(
				room.remoteParticipants.values(),
			);
			if (failure) {
				this.#failLiveAgentPipeline(failure, diagnostics);
				return;
			}
			// The microphone permission gesture is also what unlocks playback, so
			// both are settled by this one call — but only where voice is allowed.
			// In a text-only Room publishing is skipped entirely, which is what
			// keeps `getUserMedia` (and its permission prompt) out of the boot.
			// Mute toggles made before this settles only record their intent;
			// this publication applies the latest one.
			const isVoiceEnabled = this.#options.isVoiceEnabled();
			if (isVoiceEnabled) {
				const publishing = performance.now();
				try {
					await this.#applyMicrophoneMuteIntent(
						room,
						useAudioStore.getState().isMuted,
					);
					diagnostics.record("microphone_ready", {
						durationMs: performance.now() - publishing,
					});
				} catch {
					if (isCurrent()) this.#microphoneFailed();
					return;
				}
			}
			if (!isCurrent()) {
				for (const publication of room.localParticipant.audioTrackPublications.values())
					publication.track?.stop();
				void room.disconnect().catch(() => {});
				return;
			}

			this.#isConnecting = false;
			// The Room is joined: any wait left is the Agent's, which its own
			// readiness deadline bounds.
			this.#clearReconnectDeadline();
			this.#settleLiveAgentReadiness(room, isCurrent, diagnostics);
			useAudioStore.getState().setMicReady(isVoiceEnabled);
			diagnostics.record("ready_for_input");
		} catch {
			if (!isCurrent()) return;
			this.#diagnostics?.record("connect_failed");
			this.#teardown();
			this.#setConnectionFailure({
				code: LIVE_AGENT_FAILURE_CODE.CONNECTION_FAILED,
			});
		}
	};

	/** The Student's explicit retry, which replaces the attached attempt. */
	retryWithReplacementAttempt = () => {
		this.disconnect();
		void this.connect({ replaceAttempt: true });
	};

	#listenToRoom(
		room: LiveAgentConversationRoom,
		isCurrent: () => boolean,
		diagnostics: LiveAgentDiagnostics,
	) {
		// While joining, the join settles readiness itself once it has published.
		const markLiveAgentParticipantConnected = () => {
			if (!isCurrent() || this.#isConnecting) return;
			this.#markLiveAgentReady(diagnostics);
		};

		// The Agent publishes both sides on this topic, but in two shapes:
		// Student STT uses final snapshots while Stakeholder speech uses a delta
		// stream paced to the reply being spoken. The transcript module owns that
		// protocol distinction; this runtime renders each revision as it arrives, so
		// a long reply appears in the transcript while it is still being said
		// rather than all at once when the Stakeholder stops talking.
		room.registerTextStreamHandler(TOPIC_TRANSCRIPTION, (reader, info) => {
			if (!isCurrent()) return;
			const startedAt = new Date().toISOString();
			const projectLiveAgentTranscriptTurn = (
				turn: LiveAgentTranscriptTurn,
			) => {
				if (!isCurrent()) return;
				useChatStore.getState().upsertLiveAgentTranscriptMessage({
					...turn,
					createdAt: startedAt,
				});
				if (turn.role === "assistant" && !this.#greetingSeen) {
					this.#greetingSeen = true;
					useAvatarStore.getState().setGreetingUnlocked(true);
				}
			};
			void streamLiveAgentTranscript({
				reader,
				senderIdentity: info.identity,
				studentIdentity: room.localParticipant.identity,
				onTurnProgress: projectLiveAgentTranscriptTurn,
			})
				.then((turn) => {
					if (!turn) return;
					projectLiveAgentTranscriptTurn(turn);
				})
				.catch(() => {
					diagnostics.record("transcript_read_failed");
				});
		});

		// The Agent acknowledges each typed message the API stored, by client id.
		room.registerTextStreamHandler(
			REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC,
			(reader, info) => {
				if (!isCurrent()) return;
				const sender = room.remoteParticipants.get(info.identity);
				if (sender?.kind !== ParticipantKind.AGENT) return;
				void reader.readAll().then(
					(text) => {
						const clientMessageId =
							RehearsalTypedMessageClientIdSchema.safeParse(text);
						if (!isCurrent() || !clientMessageId.success) return;
						diagnostics.acknowledged(clientMessageId.data);
						useChatStore
							.getState()
							.confirmRehearsalTypedMessages([clientMessageId.data]);
					},
					() => {
						diagnostics.record("ack_read_failed");
					},
				);
			},
		);

		room
			.on(RoomEvent.LocalTrackPublished, (publication) => {
				if (
					!isCurrent() ||
					!this.#options.isVoiceEnabled() ||
					publication.source !== Track.Source.Microphone ||
					!publication.track
				)
					return;
				this.#observePublication(publication.track);
			})
			.on(RoomEvent.LocalTrackUnpublished, (publication) => {
				if (!isCurrent() || publication.source !== Track.Source.Microphone)
					return;
				this.#releaseMicrophone?.();
				this.#releaseMicrophone = null;
			})
			.on(RoomEvent.ParticipantConnected, (participant) => {
				if (participant.kind !== ParticipantKind.AGENT) return;
				// An Agent can arrive with its failure already published; that is
				// not readiness.
				const failure = findLiveAgentParticipantFailure([participant]);
				if (failure) {
					if (isCurrent() && !this.#isConnecting)
						this.#failLiveAgentPipeline(failure, diagnostics);
					return;
				}
				markLiveAgentParticipantConnected();
			})
			.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
				if (!isCurrent()) return;
				if (participant.kind !== ParticipantKind.AGENT) return;
				if (track.kind !== Track.Kind.Audio) return;
				// Receiving the dispatched Agent's only remote audio track is stronger
				// readiness evidence than participant-kind metadata, which can arrive
				// one update later in some browsers.
				markLiveAgentParticipantConnected();
				this.#detachAgentAudioPlayback();
				this.#playback = this.#dependencies.openPlayback(
					track as RemoteAudioTrack,
					useAudioStore.getState().outputVolume,
					diagnostics,
				);
				this.#unreportedPlaybackAgentIdentity = participant.identity;
				void room.startAudio().then(
					() => {
						if (isCurrent()) this.#reportAgentAudioPlayback(room);
					},
					() => {
						if (isCurrent()) this.#recoverBlockedRoomAudioPlayback(room);
					},
				);
			})
			.on(RoomEvent.TrackUnsubscribed, (track) => {
				if (!isCurrent()) return;
				if (track.sid !== this.#playback?.trackSid) return;
				this.#detachAgentAudioPlayback();
			})
			// `lk.agent.state` is the Agent's own turn state, derived from the
			// audio it is actually playing — which is exactly what the avatar's
			// mouth should follow.
			.on(
				RoomEvent.ParticipantAttributesChanged,
				(changed: Record<string, string>, participant) => {
					if (!isCurrent()) return;
					if (participant === room.localParticipant) return;
					if (participant.kind !== ParticipantKind.AGENT) return;
					const speech = changed[LIVE_AGENT_SPEECH_ATTRIBUTE];
					if (speech) diagnostics.speechCreated(speech);
					const pipelineFailure = parseLiveAgentFailure(
						changed[LIVE_AGENT_FAILURE_ATTRIBUTE],
					);
					if (pipelineFailure) {
						this.#failLiveAgentPipeline(pipelineFailure, diagnostics);
						return;
					}
					const agentState = changed[ATTRIBUTE_AGENT_STATE];
					if (!agentState) return;
					markLiveAgentParticipantConnected();
					const audio = useAudioStore.getState();
					audio.setLeiaSpeaking(agentState === "speaking");
					audio.setLeiaGenerating(agentState === "thinking");
				},
			)
			.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
				if (!isCurrent()) return;
				const audio = useAudioStore.getState();
				const speaking = speakers.some(
					(speaker) => speaker.identity === room.localParticipant.identity,
				);
				if (audio.isUserSpeaking && !speaking) diagnostics.inputStopped();
				if (speaking !== audio.isUserSpeaking) audio.setUserSpeaking(speaking);
			})
			.on(RoomEvent.ConnectionStateChanged, (state) => {
				if (!isCurrent()) return;
				// A transport blip is a reconnection, not a dead rehearsal: report
				// it so the dock says "Reconectando" rather than implying the
				// Rehearsal restarted. LiveKit's own recovery gets the same deadline
				// as a rebuild, so it cannot hold that status indefinitely.
				if (
					state === ConnectionState.Reconnecting &&
					this.#shouldStayConnected
				) {
					this.#reportLiveAgentReconnecting();
				}
			})
			.on(RoomEvent.AudioPlaybackStatusChanged, () => {
				if (!isCurrent()) return;
				this.#recoverBlockedRoomAudioPlayback(room);
				this.#reportAgentAudioPlayback(room);
			})
			// The same Room is back. The Agent may have left, or published a
			// failure, while it was away without an event reaching this browser.
			.on(RoomEvent.Reconnected, () => {
				if (!isCurrent()) return;
				diagnostics.record("reconnected");
				this.#clearReconnectDeadline();
				if (this.#isConnecting) return;
				const failure = findLiveAgentParticipantFailure(
					room.remoteParticipants.values(),
				);
				if (failure) {
					this.#failLiveAgentPipeline(failure, diagnostics);
					return;
				}
				this.#settleLiveAgentReadiness(room, isCurrent, diagnostics);
			})
			// The Agent leaving is the end of the conversation: the API deletes
			// the room on Stop, and the Rehearsal's own lifecycle does the same
			// when its conversation window closes.
			.on(
				RoomEvent.ParticipantDisconnected,
				(participant: RemoteParticipant) => {
					if (!isCurrent()) return;
					if (participant.kind !== ParticipantKind.AGENT) return;
					diagnostics.record("agent_left");
					if (this.#shouldStayConnected) {
						// The room itself can remain connected after the Agent leaves.
						// Drop that stale room before the reconnect policy evaluates it,
						// and replace its attempt: the API may still report it active
						// for a while, and reattaching would only find the empty Room.
						this.#isAttachedLiveSessionAbandoned = true;
						this.#teardown();
						this.scheduleReconnect("agente desconectado");
					}
				},
			)
			.on(RoomEvent.Disconnected, (reason) => {
				if (!isCurrent()) return;
				diagnostics.record("disconnected", { reason });
				if (
					reason === DisconnectReason.CLIENT_INITIATED ||
					!this.#shouldStayConnected
				) {
					this.#shouldStayConnected = false;
					this.#teardown();
					return;
				}
				this.scheduleReconnect("conexão encerrada");
			});
	}

	scheduleReconnect = (reason: string) => {
		if (!this.#shouldStayConnected) return;
		if (this.#reconnectTimer) return;
		// LiveKit recovers from ICE failures by itself. Rebuilding on top of
		// that is what turns one blip into a reconnect loop.
		const state = this.#room?.state;
		if (state && state !== ConnectionState.Disconnected) {
			console.log(`[Audio] Ignoring reconnect (${reason}): room is ${state}`);
			return;
		}

		const attempt = this.#reconnectAttempts;
		if (attempt >= LIVE_AGENT_RECONNECT_DELAYS_MS.length) {
			console.error("[Audio] Reconnection gave up after", attempt, "tries");
			this.#abandonLiveAgentReconnection();
			return;
		}
		const delay = LIVE_AGENT_RECONNECT_DELAYS_MS[attempt];
		this.#reconnectAttempts = attempt + 1;
		console.warn(`[Audio] Reconnecting in ${delay}ms (${reason})`);

		this.#reportLiveAgentReconnecting();
		this.#teardown();

		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = null;
			if (!this.#shouldStayConnected) return;
			void this.connect();
		}, delay);
	};

	/** Mute is a client-side gate on capture; the session stays open. */
	setMicMuted = (muted: boolean) => {
		// Unmuting a text-only Room would publish the track the join step
		// deliberately never published.
		if (!this.#options.isVoiceEnabled()) return;
		const room = this.#room;
		// While the join or an earlier toggle owns the microphone, the store
		// already holds this intent and that call applies it once it settles.
		if (!room || this.#isConnecting || this.#mutePending) return;
		void this.#applyMicrophoneMuteIntent(room, muted).catch(() => {
			if (this.#room === room) this.#microphoneFailed();
		});
	};

	setOutputVolume = (volume: number) => {
		this.#playback?.setVolume(volume);
	};

	/**
	 * Typed input. It reaches the Agent on the same session as speech, so the
	 * Agent answers it in the conversation it is already holding and persists
	 * both sides of the turn exactly as it does for a spoken one. The client id
	 * rides along as a stream attribute so the stored turn carries it.
	 *
	 * Resolving means LiveKit accepted the stream, never that the turn is
	 * stored; a Room that is not connected refuses the send outright.
	 */
	sendTextMessage = async (
		text: string,
		clientMessageId: string,
	): Promise<RehearsalLiveTypedMessageSendResult> => {
		const room = this.#room;
		if (!room || room.state !== ConnectionState.Connected) {
			return {
				ok: false,
				message:
					"A conversa ao vivo está desconectada. Tente novamente quando ela voltar.",
			};
		}
		try {
			this.#diagnostics?.sent(clientMessageId);
			await room.localParticipant.sendText(text, {
				topic: TOPIC_CHAT,
				attributes: {
					[REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE]: clientMessageId,
				},
			});
			return { ok: true };
		} catch {
			if (this.#room === room) this.#diagnostics?.record("typed_send_failed");
			return {
				ok: false,
				message: REHEARSAL_TYPED_MESSAGE_LIVE_SEND_FAILURE_MESSAGE,
			};
		}
	};

	/**
	 * Whether the rehearsal is up *or on its way back*. The visibility handler
	 * uses this to decide whether to intervene, and must not count an in-flight
	 * LiveKit reconnect as a dead rehearsal.
	 */
	isConnected = () =>
		this.#room !== null && this.#room.state !== ConnectionState.Disconnected;
}
