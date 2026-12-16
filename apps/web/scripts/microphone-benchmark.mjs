import { createElement, Profiler } from "react";
import { createRoot } from "react-dom/client";
import { VoiceDock } from "../src/components/rehearsal/voice-dock";
import { MicrophoneCheckPanel } from "../src/components/rehearsal/microphone-check-panel";
import { useMicrophoneCheck } from "../src/hooks/useMicrophoneCheck";
import { useAudioStore } from "../src/stores/audio-store";
import { getSharedAudioContext } from "../src/lib/browser-audio";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
window.runBenchmark = async () => {
	const ctx = getSharedAudioContext();
	await ctx.resume();
	const destination = ctx.createMediaStreamDestination();
	const tone = ctx.createOscillator(),
		gain = ctx.createGain();
	gain.gain.value = 0;
	tone.connect(gain).connect(destination);
	tone.start();
	const tracks = [];
	navigator.mediaDevices.getUserMedia = async () => {
		const stream = destination.stream.clone();
		tracks.push(...stream.getTracks());
		return stream;
	};
	let commits = 0,
		reads = 0,
		draws = 0,
		cpu = 0,
		lastSignal = 0,
		onset = 0;
	const delays = [];
	let newest = 0,
		mutedAt = 0,
		clearedAt = 0;
	const canvas = HTMLCanvasElement.prototype,
		rect = canvas.getBoundingClientRect;
	canvas.getBoundingClientRect = function () {
		reads++;
		return rect.call(this);
	};
	const proto = CanvasRenderingContext2D.prototype;
	for (const key of ["fillRect", "roundRect"]) {
		const draw = proto[key];
		proto[key] = function (...args) {
			if (args[2] <= 3 && args[3] > 6) {
				lastSignal = performance.now();
				if (onset && args[0] === newest) {
					delays.push(lastSignal - onset);
					onset = 0;
				}
			}
			return draw.apply(this, args);
		};
	}
	const raf = window.requestAnimationFrame.bind(window);
	let drawing = false;
	const clear = proto.clearRect;
	proto.clearRect = function (...args) {
		drawing = true;
		if (mutedAt && !clearedAt) clearedAt = performance.now();
		return clear.apply(this, args);
	};
	window.requestAnimationFrame = (fn) =>
		raf((t) => {
			drawing = false;
			const start = performance.now();
			fn(t);
			if (drawing) {
				draws++;
				cpu += performance.now() - start;
			}
		});
	const root = createRoot(document.querySelector("#root"));
	const render = (component, props) =>
		root.render(
			createElement(
				Profiler,
				{ id: "bench", onRender: () => commits++ },
				createElement(component, props),
			),
		);
	gain.gain.value = 0.1;
	const MicrophonePreview = () =>
		createElement(MicrophoneCheckPanel, {
			check: useMicrophoneCheck(true),
			statusMessageId: "microphone-preview-status",
		});
	render(MicrophonePreview, {});
	await sleep(600);
	commits = 0;
	await sleep(1000);
	const previewCommits = commits;
	gain.gain.value = 0;
	const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	const captures = tracks.length;
	useAudioStore.setState({
		isMicReady: true,
		userMediaStream: stream,
		microphoneTrack: stream.getAudioTracks()[0],
	});
	render(VoiceDock, { phase: "live" });
	await sleep(700);
	draws = cpu = reads = commits = 0;
	newest = Math.floor(document.querySelector("canvas").clientWidth / 4) * 4 - 4;
	const start = performance.now();
	for (let i = 0; i < 20; i++) {
		onset = performance.now();
		gain.gain.value = i % 2 ? 0.03 : 0.3;
		await sleep(i === 0 ? 800 : 100);
		onset = 0;
		gain.gain.value = 0;
		await sleep(190);
	}
	const duration = performance.now() - start;
	const result = {
		previewCommits,
		extraCaptures: tracks.length - captures,
		commits,
		reads,
		fps: (draws * 1000) / duration,
		meanDrawMs: cpu / draws,
		onsets: delays.length,
		p95Ms: delays.sort((a, b) => a - b)[18] ?? null,
	};
	gain.gain.value = 0.3;
	await sleep(200);
	mutedAt = performance.now();
	useAudioStore.getState().setMuted(true);
	await sleep(150);
	result.muteClearMs =
		clearedAt && lastSignal >= mutedAt - 50 && lastSignal <= clearedAt
			? clearedAt - mutedAt
			: null;
	root.unmount();
	result.borrowedTrackLive = stream.active;
	stream.getTracks().forEach((track) => track.stop());
	result.leaks = tracks.filter((track) => track.readyState === "live").length;
	tone.stop();
	await ctx.close();
	return result;
};
