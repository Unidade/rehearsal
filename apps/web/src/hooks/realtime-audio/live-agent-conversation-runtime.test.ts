import { EventEmitter } from "node:events";
import {
	ConnectionState,
	DisconnectReason,
	ParticipantKind,
	RoomEvent,
	TrackEvent,
	Track,
} from "livekit-client";
import {
	LIVE_AGENT_FAILURE_ATTRIBUTE,
	LIVE_AGENT_FAILURE_CODE,
	LIVE_AGENT_STUDENT_PLAYBACK_TOPIC,
} from "@rehearsal/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAudioStore } from "@/stores/audio-store";
import {
	LIVE_AGENT_READY_TIMEOUT_MS,
	LIVE_AGENT_RECONNECT_DEADLINE_MS,
	LIVE_AGENT_RECONNECT_DELAYS_MS,
	type LiveAgentConversationRoom,
	LiveAgentConversationRuntime,
	type LiveAgentConversationRuntimeDependencies,
} from "./live-agent-conversation-runtime";

const AGENT = {
	kind: ParticipantKind.AGENT,
	identity: "agent",
	attributes: {},
};

class FakeLiveKitRoom extends EventEmitter {
	state = ConnectionState.Disconnected;
	canPlaybackAudio = true;
	readonly remoteParticipants = new Map<
		string,
		{
			kind: ParticipantKind;
			identity: string;
			attributes: Record<string, string>;
		}
	>();
	readonly microphoneTrack = { stop: vi.fn() };
	readonly localParticipant = {
		identity: "student",
		audioTrackPublications: new Map([
			["microphone", { track: this.microphoneTrack }],
		]),
		setMicrophoneEnabled: vi.fn(async () => undefined),
		sendText: vi.fn(
			async (_text: string, _options?: { topic?: string }) => undefined,
		),
	};
	readonly connect = vi.fn(async () => {
		this.state = ConnectionState.Connected;
	});
	readonly disconnect = vi.fn(async () => {
		this.state = ConnectionState.Disconnected;
	});
	readonly startAudio = vi.fn(async () => undefined);
	registerTextStreamHandler() {}

	joinAgent(attributes: Record<string, string> = {}) {
		const agent = { ...AGENT, attributes };
		this.remoteParticipants.set(agent.identity, agent);
		return agent;
	}
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

const ATTACHMENT = {
	ok: true as const,
	data: {
		liveSessionId: "live-session-1",
		url: "wss://livekit.test",
		token: "token",
		roomName: "room",
		participantIdentity: "student",
	},
};

const LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE = {
	status: "failed",
	failure: { code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE },
};

function createLiveAgentConversationHarness(
	options: { isVoiceEnabled?: boolean; isAgentPresent?: boolean } = {},
) {
	const rooms: FakeLiveKitRoom[] = [];
	const gestureTarget = new EventTarget();
	const dependencies = {
		acquireAttachment: vi.fn(async () => ATTACHMENT),
		createRoom: vi.fn((): LiveAgentConversationRoom => {
			const room = new FakeLiveKitRoom();
			if (options.isAgentPresent) room.joinAgent();
			rooms.push(room);
			return room;
		}),
		openPlayback: vi.fn((track: { sid?: string }) => ({
			trackSid: track.sid,
			setVolume: vi.fn(),
			close: vi.fn(),
		})),
		gestureTarget,
	} satisfies LiveAgentConversationRuntimeDependencies;
	const runtime = new LiveAgentConversationRuntime({
		getRehearsalId: () => "rehearsal-1",
		isVoiceEnabled: () => options.isVoiceEnabled ?? true,
		dependencies,
	});
	return { runtime, dependencies, rooms, gestureTarget };
}

function connectionStatus() {
	return useAudioStore.getState().liveAgentConnection;
}

/** LiveKit's own transport recovery: the same Room comes back, with no new join. */
function recoverLiveKitRoomTransport(room: FakeLiveKitRoom) {
	room.state = ConnectionState.Reconnecting;
	room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Reconnecting);
	room.state = ConnectionState.Connected;
	room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Connected);
	room.emit(RoomEvent.Reconnected);
}

/** What the voice dock's toggle does: record the intent, then ask the runtime. */
function toggleStudentMute(
	runtime: LiveAgentConversationRuntime,
	muted: boolean,
) {
	useAudioStore.getState().setMuted(muted);
	runtime.setMicMuted(muted);
}

describe("LiveAgentConversationRuntime", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, "info").mockImplementation(() => {});
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		useAudioStore.getState().setLiveAgentConnection({ status: "idle" });
		useAudioStore.getState().setMuted(false);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("joins, publishes the microphone, and reports a present Agent as connected", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		dependencies.createRoom.mockImplementationOnce(() => {
			const room = new FakeLiveKitRoom();
			room.joinAgent();
			rooms.push(room);
			return room;
		});

		await runtime.connect();

		expect(rooms[0].localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(
			true,
		);
		expect(connectionStatus()).toEqual({ status: "connected" });
		expect(runtime.isConnected()).toBe(true);
	});

	it("never publishes a microphone in a text-only Room", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness({
			isVoiceEnabled: false,
		});

		await runtime.connect();
		runtime.setMicMuted(false);

		expect(
			rooms[0].localParticipant.setMicrophoneEnabled,
		).not.toHaveBeenCalled();
		expect(useAudioStore.getState().isMicReady).toBe(false);
	});

	it("creates no Room when released while the attachment is being acquired", async () => {
		const { runtime, dependencies } = createLiveAgentConversationHarness();
		const attachment = deferred<typeof ATTACHMENT>();
		dependencies.acquireAttachment.mockReturnValueOnce(attachment.promise);

		const connecting = runtime.connect();
		runtime.release();
		attachment.resolve(ATTACHMENT);
		await connecting;

		expect(dependencies.createRoom).not.toHaveBeenCalled();
		expect(runtime.isConnected()).toBe(false);
	});

	it("stops microphone capture synchronously on release, and release is idempotent", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		const room = rooms[0];
		room.disconnect.mockReturnValueOnce(new Promise(() => {}));

		runtime.release();
		runtime.release();

		expect(room.microphoneTrack.stop).toHaveBeenCalledTimes(1);
		expect(room.disconnect).toHaveBeenCalledTimes(1);
		expect(runtime.isConnected()).toBe(false);
	});

	it("ignores events from a Room it has already replaced", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		await runtime.connect();
		runtime.retryWithReplacementAttempt();
		await vi.waitFor(() => expect(rooms).toHaveLength(2));
		await vi.waitFor(() => expect(runtime.isConnected()).toBe(true));

		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SERVER_SHUTDOWN);
		rooms[0].emit(
			RoomEvent.ParticipantAttributesChanged,
			{ "lk.agent.state": "speaking" },
			AGENT,
		);
		await vi.runAllTimersAsync();

		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(2);
		expect(useAudioStore.getState().isLeiaSpeaking).toBe(false);
	});

	it("asks the API to replace the attached attempt on an explicit retry", async () => {
		const { runtime, dependencies } = createLiveAgentConversationHarness();
		await runtime.connect();

		runtime.retryWithReplacementAttempt();

		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-1" },
		);
	});

	it("cancels a scheduled reconnect when the Student stops", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		await runtime.connect();
		rooms[0].state = ConnectionState.Disconnected;
		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		expect(connectionStatus()).toEqual({ status: "reconnecting" });

		runtime.disconnect();
		await vi.runAllTimersAsync();

		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(1);
		expect(connectionStatus()).toEqual({ status: "idle" });
	});

	it("backs off and reports a lost connection once retries are exhausted", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		await runtime.connect();
		rooms[0].state = ConnectionState.Disconnected;
		dependencies.acquireAttachment.mockImplementation(async () => {
			throw new Error("network down");
		});

		// A failed connect does not retry by itself; the visibility handler and
		// Room events ask again.
		for (const delay of LIVE_AGENT_RECONNECT_DELAYS_MS) {
			runtime.scheduleReconnect("aba retomada");
			await vi.advanceTimersByTimeAsync(delay);
			await vi.waitFor(() => expect(connectionStatus().status).toBe("failed"));
		}
		runtime.scheduleReconnect("aba retomada");

		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(
			1 + LIVE_AGENT_RECONNECT_DELAYS_MS.length,
		);
		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.CONNECTION_LOST },
		});
	});

	it("reports an absent Agent after the readiness timeout without leaving the Room", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		expect(connectionStatus()).toEqual({ status: "connecting" });

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS);

		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE },
		});
		expect(rooms[0].disconnect).not.toHaveBeenCalled();
	});

	it("waits for an Agent missing after a reconnection and drops that deadline when it returns", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness({
			isAgentPresent: true,
		});
		await runtime.connect();
		expect(connectionStatus()).toEqual({ status: "connected" });
		const room = rooms[0];

		room.remoteParticipants.delete(AGENT.identity);
		recoverLiveKitRoomTransport(room);
		expect(connectionStatus()).toEqual({ status: "connecting" });
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS / 2);
		room.emit(RoomEvent.ParticipantConnected, room.joinAgent());
		expect(connectionStatus()).toEqual({ status: "connected" });
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS);
		expect(connectionStatus()).toEqual({ status: "connected" });
		runtime.release();
	});

	it("reports an Agent still missing after a reconnection once the deadline passes, keeps the Room, and accepts a late Agent", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness({
			isAgentPresent: true,
		});
		await runtime.connect();
		const room = rooms[0];

		room.remoteParticipants.delete(AGENT.identity);
		recoverLiveKitRoomTransport(room);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS - 1);
		expect(connectionStatus()).toEqual({ status: "connecting" });
		await vi.advanceTimersByTimeAsync(1);

		expect(connectionStatus()).toEqual(LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE);
		expect(room.disconnect).not.toHaveBeenCalled();
		expect(runtime.isConnected()).toBe(true);

		room.emit(RoomEvent.ParticipantConnected, room.joinAgent());
		expect(connectionStatus()).toEqual({ status: "connected" });
		runtime.release();
	});

	it("keeps one readiness deadline across repeated reconnections without the Agent", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness({
			isAgentPresent: true,
		});
		await runtime.connect();
		const room = rooms[0];
		room.remoteParticipants.delete(AGENT.identity);

		recoverLiveKitRoomTransport(room);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS - 1000);
		recoverLiveKitRoomTransport(room);
		recoverLiveKitRoomTransport(room);
		expect(connectionStatus()).toEqual({ status: "connecting" });
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(1000);
		expect(connectionStatus()).toEqual(LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE);

		// Once the deadline has passed, a reconnection that still finds no Agent
		// reports it again instead of starting another wait.
		recoverLiveKitRoomTransport(room);
		expect(connectionStatus()).toEqual(LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE);
		expect(vi.getTimerCount()).toBe(0);

		// A returning Agent ends that absence, so a later one gets a full deadline.
		room.emit(RoomEvent.ParticipantConnected, room.joinAgent());
		expect(connectionStatus()).toEqual({ status: "connected" });
		room.remoteParticipants.delete(AGENT.identity);
		recoverLiveKitRoomTransport(room);
		expect(connectionStatus()).toEqual({ status: "connecting" });
		expect(vi.getTimerCount()).toBe(1);

		runtime.release();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("drops the join's readiness deadline when a reconnection finds the Agent", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		expect(connectionStatus()).toEqual({ status: "connecting" });

		rooms[0].joinAgent();
		recoverLiveKitRoomTransport(rooms[0]);
		expect(connectionStatus()).toEqual({ status: "connected" });
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS);
		expect(connectionStatus()).toEqual({ status: "connected" });
		runtime.release();
	});

	it("gives a replacement Room its own readiness deadline, untouched by the dropped Room's", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		const elapsedBeforeDrop = LIVE_AGENT_READY_TIMEOUT_MS / 2;
		await vi.advanceTimersByTimeAsync(elapsedBeforeDrop);
		rooms[0].state = ConnectionState.Disconnected;
		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);
		expect(rooms).toHaveLength(2);
		expect(connectionStatus()).toEqual({ status: "connecting" });

		// Past the dropped Room's deadline, short of the replacement's.
		await vi.advanceTimersByTimeAsync(elapsedBeforeDrop);
		expect(connectionStatus()).toEqual({ status: "connecting" });
		await vi.advanceTimersByTimeAsync(
			LIVE_AGENT_READY_TIMEOUT_MS - elapsedBeforeDrop,
		);
		expect(connectionStatus()).toEqual(LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE);
		expect(rooms).toHaveLength(2);
		runtime.release();
	});

	it("releases the Room when the Agent had already failed before the join, so a retry can connect", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		dependencies.createRoom.mockImplementationOnce(() => {
			const room = new FakeLiveKitRoom();
			room.joinAgent({
				[LIVE_AGENT_FAILURE_ATTRIBUTE]: JSON.stringify({
					code: LIVE_AGENT_FAILURE_CODE.CONNECTION_FAILED,
				}),
			});
			rooms.push(room);
			return room;
		});

		await runtime.connect();
		expect(connectionStatus().status).toBe("failed");
		expect(rooms[0].disconnect).toHaveBeenCalled();

		await runtime.connect({ replaceAttempt: true });
		expect(rooms).toHaveLength(2);
	});

	it("waits for a gesture when autoplay is blocked and drops that wait on release", async () => {
		const { runtime, rooms, gestureTarget } =
			createLiveAgentConversationHarness();
		const addListener = vi.spyOn(gestureTarget, "addEventListener");
		const removeListener = vi.spyOn(gestureTarget, "removeEventListener");
		await runtime.connect();
		rooms[0].canPlaybackAudio = false;

		rooms[0].emit(RoomEvent.AudioPlaybackStatusChanged);
		rooms[0].emit(RoomEvent.AudioPlaybackStatusChanged);
		expect(addListener).toHaveBeenCalledTimes(2);

		runtime.release();
		expect(removeListener).toHaveBeenCalledTimes(2);
		gestureTarget.dispatchEvent(new Event("pointerdown"));
		expect(rooms[0].startAudio).not.toHaveBeenCalled();
	});

	it("borrows the published track, follows replacements and drops stale listeners", async () => {
		const { rooms, runtime } = createLiveAgentConversationHarness();
		await runtime.connect();
		const track = Object.assign(new EventEmitter(), {
			mediaStreamTrack: { readyState: "live" },
		});
		rooms[0].emit(RoomEvent.LocalTrackPublished, {
			source: Track.Source.Microphone,
			track,
		});
		expect(useAudioStore.getState().microphoneTrack).toBe(
			track.mediaStreamTrack,
		);
		track.mediaStreamTrack = { readyState: "live" };
		track.emit(TrackEvent.Restarted);
		expect(useAudioStore.getState().microphoneTrack).toBe(
			track.mediaStreamTrack,
		);
		track.mediaStreamTrack.readyState = "ended";
		track.emit(TrackEvent.Muted);
		expect(connectionStatus().status).toBe("failed");
		expect(track.listenerCount(TrackEvent.Restarted)).toBe(0);
		expect(useAudioStore.getState().microphoneTrack).toBeNull();
	});
	it("serializes rapid mute and unmute, then fails closed when mute is rejected", async () => {
		const { rooms, runtime } = createLiveAgentConversationHarness();
		await runtime.connect();
		const publish = rooms[0].localParticipant.setMicrophoneEnabled;
		publish.mockClear();
		const pending = deferred<undefined>();
		publish.mockImplementationOnce(() => pending.promise);
		for (const muted of [true, false, true, false]) {
			useAudioStore.getState().setMuted(muted);
			runtime.setMicMuted(muted);
		}
		expect(publish.mock.calls).toEqual([[false]]);
		pending.resolve(undefined);
		await vi.advanceTimersByTimeAsync(0);
		expect(publish.mock.calls).toEqual([[false], [true]]);
		publish.mockRejectedValueOnce(new Error());
		runtime.setMicMuted(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(rooms[0].microphoneTrack.stop).toHaveBeenCalledOnce();
		expect(connectionStatus().status).toBe("failed");
	});

	it("holds mute toggles made while joining until the delayed publication settles, then applies the latest", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		const joined = deferred<void>();
		const published = deferred<undefined>();
		dependencies.createRoom.mockImplementationOnce(() => {
			const room = new FakeLiveKitRoom();
			room.connect.mockImplementationOnce(() => joined.promise);
			room.localParticipant.setMicrophoneEnabled.mockImplementationOnce(
				() => published.promise,
			);
			rooms.push(room);
			return room;
		});

		const connecting = runtime.connect();
		await vi.advanceTimersByTimeAsync(0);
		const publish = rooms[0].localParticipant.setMicrophoneEnabled;
		toggleStudentMute(runtime, true);
		expect(publish).not.toHaveBeenCalled();

		joined.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(publish.mock.calls).toEqual([[false]]);
		for (const muted of [false, true, false]) {
			toggleStudentMute(runtime, muted);
		}
		expect(publish.mock.calls).toEqual([[false]]);

		published.resolve(undefined);
		await connecting;

		expect(publish.mock.calls).toEqual([[false], [true]]);
		expect(useAudioStore.getState().isMicReady).toBe(true);
		runtime.release();
	});

	it("leaves a torn-down Room's delayed publication alone and serializes its replacement", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		const published = deferred<undefined>();
		dependencies.createRoom.mockImplementationOnce(() => {
			const room = new FakeLiveKitRoom();
			room.localParticipant.setMicrophoneEnabled.mockImplementationOnce(
				() => published.promise,
			);
			rooms.push(room);
			return room;
		});

		const connecting = runtime.connect();
		await vi.advanceTimersByTimeAsync(0);
		const dropped = rooms[0];
		const droppedPublish = dropped.localParticipant.setMicrophoneEnabled;
		expect(droppedPublish.mock.calls).toEqual([[true]]);
		toggleStudentMute(runtime, true);
		// A dropped connection keeps the Student's mute for its replacement.
		dropped.state = ConnectionState.Disconnected;
		dropped.emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		expect(connectionStatus()).toEqual({ status: "reconnecting" });
		dropped.microphoneTrack.stop.mockClear();

		published.resolve(undefined);
		await connecting;

		expect(droppedPublish.mock.calls).toEqual([[true]]);
		// The track the late publication produced is stopped, not adopted.
		expect(dropped.microphoneTrack.stop).toHaveBeenCalledOnce();
		expect(useAudioStore.getState().isMicReady).toBe(false);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);
		const publish = rooms[1].localParticipant.setMicrophoneEnabled;
		expect(publish.mock.calls).toEqual([[false]]);
		toggleStudentMute(runtime, false);
		await vi.advanceTimersByTimeAsync(0);
		expect(publish.mock.calls).toEqual([[false], [true]]);
		runtime.release();
	});

	it("reports a denied microphone and waits for an explicit retry", async () => {
		const { runtime, dependencies, rooms } =
			createLiveAgentConversationHarness();
		dependencies.createRoom.mockImplementationOnce(() => {
			const room = new FakeLiveKitRoom();
			room.localParticipant.setMicrophoneEnabled.mockRejectedValueOnce(
				new DOMException("", "NotAllowedError"),
			);
			rooms.push(room);
			return room;
		});
		await runtime.connect();
		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.MICROPHONE_UNAVAILABLE },
		});
		runtime.scheduleReconnect("visibility");
		await vi.runAllTimersAsync();
		expect(rooms).toHaveLength(1);
		expect(rooms[0].disconnect).toHaveBeenCalledOnce();
	});
	it("replaces the attempt when rebuilding after the Agent left", async () => {
		const { runtime, rooms, dependencies } = createLiveAgentConversationHarness(
			{ isAgentPresent: true },
		);
		await runtime.connect();
		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{},
		);

		rooms[0].remoteParticipants.delete(AGENT.identity);
		rooms[0].emit(RoomEvent.ParticipantDisconnected, AGENT);
		expect(connectionStatus()).toEqual({ status: "reconnecting" });
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);

		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-1" },
		);
		expect(rooms).toHaveLength(2);
		expect(connectionStatus()).toEqual({ status: "connected" });
		runtime.release();
	});

	it("reattaches without replacing after a transport drop while the Agent was present", async () => {
		const { runtime, rooms, dependencies } = createLiveAgentConversationHarness(
			{ isAgentPresent: true },
		);
		await runtime.connect();
		rooms[0].state = ConnectionState.Disconnected;
		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);

		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(2);
		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{},
		);
		runtime.release();
	});

	it("reports a provider failure published while LiveKit was reconnecting and does not rebuild when the Agent leaves", async () => {
		const { runtime, rooms, dependencies } = createLiveAgentConversationHarness(
			{ isAgentPresent: true },
		);
		await runtime.connect();
		const room = rooms[0];
		room.joinAgent({
			[LIVE_AGENT_FAILURE_ATTRIBUTE]: JSON.stringify({
				code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED,
			}),
		});

		recoverLiveKitRoomTransport(room);
		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED },
		});
		expect(room.disconnect).toHaveBeenCalledOnce();

		room.emit(RoomEvent.ParticipantDisconnected, AGENT);
		runtime.scheduleReconnect("aba retomada");
		await vi.runAllTimersAsync();
		expect(dependencies.acquireAttachment).toHaveBeenCalledOnce();
		expect(connectionStatus().status).toBe("failed");
	});

	it("does not treat an Agent that joins with a published failure as ready", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		const agent = rooms[0].joinAgent({
			[LIVE_AGENT_FAILURE_ATTRIBUTE]: JSON.stringify({
				code: LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED,
			}),
		});

		rooms[0].emit(RoomEvent.ParticipantConnected, agent);

		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED },
		});
		expect(vi.getTimerCount()).toBe(0);
	});

	it("replaces the failed attempt on an explicit retry and recovers in place", async () => {
		const { runtime, rooms, dependencies } = createLiveAgentConversationHarness(
			{ isAgentPresent: true },
		);
		await runtime.connect();
		rooms[0].emit(
			RoomEvent.ParticipantAttributesChanged,
			{
				[LIVE_AGENT_FAILURE_ATTRIBUTE]: JSON.stringify({
					code: LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE,
				}),
			},
			AGENT,
		);
		expect(connectionStatus().status).toBe("failed");
		dependencies.acquireAttachment.mockResolvedValueOnce({
			...ATTACHMENT,
			data: { ...ATTACHMENT.data, liveSessionId: "live-session-2" },
		});

		runtime.retryWithReplacementAttempt();
		await vi.waitFor(() =>
			expect(connectionStatus()).toEqual({ status: "connected" }),
		);

		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-1" },
		);
		expect(rooms).toHaveLength(2);

		// The next retry names the attempt that replaced it, not the dead one.
		runtime.retryWithReplacementAttempt();
		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-2" },
		);
		runtime.release();
	});

	it("gives up on a LiveKit reconnection that outlasts its deadline, then retries in place", async () => {
		const { runtime, rooms, dependencies } = createLiveAgentConversationHarness(
			{ isAgentPresent: true },
		);
		await runtime.connect();
		const room = rooms[0];
		room.state = ConnectionState.Reconnecting;
		room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Reconnecting);
		// Further reports from the same stretch keep its deadline.
		room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Reconnecting);
		runtime.scheduleReconnect("aba retomada");
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DEADLINE_MS - 1);
		expect(connectionStatus()).toEqual({ status: "reconnecting" });
		await vi.advanceTimersByTimeAsync(1);

		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.CONNECTION_LOST },
		});
		expect(room.disconnect).toHaveBeenCalledOnce();
		expect(runtime.isConnected()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);

		runtime.retryWithReplacementAttempt();
		await vi.waitFor(() =>
			expect(connectionStatus()).toEqual({ status: "connected" }),
		);
		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-1" },
		);
		runtime.release();
	});

	it("drops the reconnection deadline once LiveKit recovers the Room", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness({
			isAgentPresent: true,
		});
		await runtime.connect();

		recoverLiveKitRoomTransport(rooms[0]);
		expect(connectionStatus()).toEqual({ status: "connected" });
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DEADLINE_MS);
		expect(connectionStatus()).toEqual({ status: "connected" });
		runtime.release();
	});

	it("keeps backing off across rebuilds that join without the Agent, then reports the lost connection", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		await runtime.connect();

		// Each rebuild joins, but the Room drops again before any Agent arrives.
		const dropLatestRoom = () => {
			const room = rooms[rooms.length - 1];
			room.state = ConnectionState.Disconnected;
			room.emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		};
		for (const delay of LIVE_AGENT_RECONNECT_DELAYS_MS) {
			dropLatestRoom();
			expect(connectionStatus()).toEqual({ status: "reconnecting" });
			await vi.advanceTimersByTimeAsync(delay);
			expect(connectionStatus()).toEqual({ status: "connecting" });
		}
		dropLatestRoom();

		expect(connectionStatus()).toEqual({
			status: "failed",
			failure: { code: LIVE_AGENT_FAILURE_CODE.CONNECTION_LOST },
		});
		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(
			1 + LIVE_AGENT_RECONNECT_DELAYS_MS.length,
		);
		await vi.runAllTimersAsync();
		expect(dependencies.acquireAttachment).toHaveBeenCalledTimes(
			1 + LIVE_AGENT_RECONNECT_DELAYS_MS.length,
		);
	});

	it("replaces an attempt whose Agent never arrived when its Room is rebuilt", async () => {
		const { runtime, rooms, dependencies } =
			createLiveAgentConversationHarness();
		await runtime.connect();
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_READY_TIMEOUT_MS);
		expect(connectionStatus()).toEqual(LIVE_AGENT_UNAVAILABLE_CONNECTION_STATE);

		rooms[0].state = ConnectionState.Disconnected;
		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);

		expect(dependencies.acquireAttachment).toHaveBeenLastCalledWith(
			"rehearsal-1",
			{ replaceLiveSessionId: "live-session-1" },
		);
		runtime.release();
	});

	it("retains mute when replacing a dropped connection", async () => {
		const { runtime, rooms } = createLiveAgentConversationHarness();
		await runtime.connect();
		useAudioStore.getState().setMuted(true);
		rooms[0].state = ConnectionState.Disconnected;
		rooms[0].emit(RoomEvent.Disconnected, DisconnectReason.SIGNAL_CLOSE);
		await vi.advanceTimersByTimeAsync(LIVE_AGENT_RECONNECT_DELAYS_MS[0]);
		expect(rooms[1].localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(
			false,
		);
		runtime.release();
	});

	describe("reporting Agent playback for the greeting", () => {
		const subscribeAgentAudio = (room: FakeLiveKitRoom, sid: string) => {
			const agent = room.joinAgent();
			room.emit(
				RoomEvent.TrackSubscribed,
				{ kind: Track.Kind.Audio, sid },
				{},
				agent,
			);
		};
		const playbackReports = (room: FakeLiveKitRoom) =>
			room.localParticipant.sendText.mock.calls.filter(
				([, options]) => options?.topic === LIVE_AGENT_STUDENT_PLAYBACK_TOPIC,
			);

		it("tells the Agent once its audio plays, and only once per track", async () => {
			const { runtime, rooms } = createLiveAgentConversationHarness();
			await runtime.connect();

			subscribeAgentAudio(rooms[0], "TR_agent");
			await vi.waitFor(() => expect(playbackReports(rooms[0])).toHaveLength(1));
			expect(playbackReports(rooms[0])[0]?.[1]).toEqual({
				topic: LIVE_AGENT_STUDENT_PLAYBACK_TOPIC,
				destinationIdentities: ["agent"],
			});

			rooms[0].emit(RoomEvent.AudioPlaybackStatusChanged);
			await Promise.resolve();
			expect(playbackReports(rooms[0])).toHaveLength(1);
			runtime.release();
		});

		it("waits for autoplay to be unblocked before reporting", async () => {
			const { runtime, rooms } = createLiveAgentConversationHarness();
			await runtime.connect();
			rooms[0].canPlaybackAudio = false;
			rooms[0].startAudio.mockRejectedValueOnce(new Error("blocked"));

			subscribeAgentAudio(rooms[0], "TR_agent");
			await vi.advanceTimersByTimeAsync(0);
			expect(playbackReports(rooms[0])).toHaveLength(0);

			rooms[0].canPlaybackAudio = true;
			rooms[0].emit(RoomEvent.AudioPlaybackStatusChanged);
			await vi.waitFor(() => expect(playbackReports(rooms[0])).toHaveLength(1));
			runtime.release();
		});

		it("reports again for a replacement Agent track", async () => {
			const { runtime, rooms } = createLiveAgentConversationHarness();
			await runtime.connect();

			subscribeAgentAudio(rooms[0], "TR_first");
			await vi.waitFor(() => expect(playbackReports(rooms[0])).toHaveLength(1));
			subscribeAgentAudio(rooms[0], "TR_second");
			await vi.waitFor(() => expect(playbackReports(rooms[0])).toHaveLength(2));
			runtime.release();
		});
	});
});
