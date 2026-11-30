import * as THREE from "three";
import { createAvatarPresenceAnimator } from "/lipsync/avatar-presence.js";
import {
	createAvatarLipsyncEngine,
	frequencySourceFromAnalyser,
} from "/lipsync/lipsync.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

const visemes = [
	"sil",
	"PP",
	"FF",
	"TH",
	"DD",
	"kk",
	"CH",
	"SS",
	"nn",
	"RR",
	"aa",
	"E",
	"I",
	"O",
	"U",
].map((name) => `viseme_${name}`);
const renderer = new THREE.WebGLRenderer({
	antialias: false,
	preserveDrawingBuffer: true,
});
renderer.setSize(480, 480);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
document.getElementById("stage").append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color("#202936");
scene.add(new THREE.HemisphereLight(0xffffff, 0x7d889d, 2.3));
const light = new THREE.DirectionalLight(0xffffff, 3.2);
light.position.set(1, 3, 4);
scene.add(light);
const fill = new THREE.DirectionalLight(0xb5d8ff, 1.2);
fill.position.set(-2, 1, 2);
scene.add(fill);
const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 30);
const loader = new GLTFLoader();
let model;
let presenceAnimator;
let presenceEnabled = true;
let currentFile;
let original = false;
let meshes = [];
let heads = [];
let sequence = false;
let bodyMixer;
let bodyAction;
let lastFrame = performance.now();
let loadingToken = 0;
const status = document.getElementById("status");
const speechAudio = document.getElementById("speech-audio");
const speechEngine = createAvatarLipsyncEngine();
let speechContext;
let speechSource;
let speechAnalyser;
let speechMode = false;
let speechObjectUrl;
let speechFrameCount = 0;
let speechCpuTotal = 0;
let speechCpuMaximum = 0;
const speechCpuSamples = new Float64Array(4096);
let speechMaximumWeight = 0;
let speechMaximumStep = 0;
let speechLastWeight = 0;
let speechMetricsAt = 0;
let speechReleaseAt;
let speechReleaseMilliseconds;

function readAvatarSpeechMetrics() {
	const samples = speechCpuSamples
		.slice(0, Math.min(speechFrameCount, speechCpuSamples.length))
		.sort();
	return {
		frames: speechFrameCount,
		meanCpuMilliseconds: speechFrameCount
			? speechCpuTotal / speechFrameCount
			: 0,
		maximumCpuMilliseconds: speechCpuMaximum,
		p95CpuMilliseconds: samples[Math.floor((samples.length - 1) * 0.95)] ?? 0,
		maximumTotalWeight: speechMaximumWeight,
		maximumWeightStep: speechMaximumStep,
		currentTotalWeight: speechLastWeight,
		releaseMilliseconds: speechReleaseMilliseconds,
	};
}

function releaseAvatarSpeech() {
	if (!speechMode) return;
	speechReleaseAt = performance.now();
	speechReleaseMilliseconds = undefined;
}

async function playAvatarSpeech() {
	if (original) await loadAvatar(currentFile);
	sequence = false;
	clearAvatarMorphs();
	if (!speechContext) {
		speechContext = new AudioContext();
		const analyser = speechContext.createAnalyser();
		speechAnalyser = analyser;
		analyser.fftSize = 1024;
		const source = speechContext.createMediaElementSource(speechAudio);
		source.connect(analyser);
		analyser.connect(speechContext.destination);
		speechSource = frequencySourceFromAnalyser(analyser);
	}
	await speechContext.resume();
	lastFrame = performance.now();
	speechMode = true;
	speechReleaseAt = undefined;
	speechReleaseMilliseconds = undefined;
	await speechAudio.play();
}

function stopAvatarSpeech() {
	speechAudio.pause();
	releaseAvatarSpeech();
}

speechAudio.onplay = () => {
	if (!speechContext || !speechMode) {
		playAvatarSpeech().catch((error) => {
			stopAvatarSpeech();
			document.getElementById("speech-metrics").textContent = String(error);
		});
	} else speechReleaseAt = undefined;
};
speechAudio.onpause = releaseAvatarSpeech;
speechAudio.onended = releaseAvatarSpeech;
speechAudio.onerror = () => {
	stopAvatarSpeech();
	document.getElementById("speech-metrics").textContent =
		"Audio could not load. Select another sample or generate the Fish fixture with pnpm --filter @rehearsal/api avatars:audio.";
};
document.getElementById("speech-play").onclick = () => {
	speechAudio.currentTime = 0;
	playAvatarSpeech().catch((error) => {
		stopAvatarSpeech();
		document.getElementById("speech-metrics").textContent = String(error);
	});
};
document.getElementById("speech-stop").onclick = stopAvatarSpeech;
document.getElementById("speech-strength").oninput = (event) => {
	const value = Number(event.target.value);
	speechEngine.setStrength(value);
	document.getElementById("speech-strength-value").value = value.toFixed(2);
};
document.getElementById("speech-sample").onchange = (event) => {
	stopAvatarSpeech();
	if (speechObjectUrl) URL.revokeObjectURL(speechObjectUrl);
	speechObjectUrl = undefined;
	speechAudio.src = event.target.value;
};
document.getElementById("speech-file").onchange = (event) => {
	const file = event.target.files[0];
	if (!file) return;
	stopAvatarSpeech();
	if (speechObjectUrl) URL.revokeObjectURL(speechObjectUrl);
	speechObjectUrl = URL.createObjectURL(file);
	speechAudio.src = speechObjectUrl;
};

function clearAvatarMorphs() {
	presenceAnimator?.restore();
	for (const mesh of meshes) mesh.morphTargetInfluences.fill(0);
}

function renderAvatar() {
	model?.updateMatrixWorld(true);
	for (const mesh of meshes) mesh.skeleton?.update();
	renderer.render(scene, camera);
}

function frameAvatarFace(headIndex = 0) {
	const head = heads[headIndex];
	if (!head) throw new Error("No avatar head");
	model.updateMatrixWorld(true);
	head.skeleton.update();
	const bounds = new THREE.Box3();
	const position = new THREE.Vector3();
	for (
		let vertex = 0;
		vertex < head.geometry.attributes.position.count;
		vertex++
	) {
		head.getVertexPosition(vertex, position).applyMatrix4(head.matrixWorld);
		bounds.expandByPoint(position);
	}
	const center = bounds.getCenter(new THREE.Vector3());
	const size = bounds.getSize(new THREE.Vector3());
	camera.position.set(
		center.x,
		center.y,
		center.z + Math.max(size.y, size.x) * 2.1,
	);
	camera.lookAt(center);
	camera.updateProjectionMatrix();
	renderAvatar();
}

async function loadAvatar(file, showOriginal = false) {
	stopAvatarSpeech();
	speechMode = false;
	speechEngine.reset();
	speechFrameCount =
		speechCpuTotal =
		speechCpuMaximum =
		speechMaximumWeight =
		speechMaximumStep =
		speechLastWeight =
			0;
	const token = ++loadingToken;
	sequence = false;
	bodyMixer?.stopAllAction();
	bodyMixer = undefined;
	bodyAction = undefined;
	const originalFile = file.replace(/-visemes\.glb$/, ".glb");
	const gltf = await loader.loadAsync(
		`/${showOriginal ? "originals" : "avatars"}/${encodeURIComponent(showOriginal ? originalFile : file)}`,
	);
	if (token !== loadingToken) {
		disposeAvatar(gltf.scene);
		return;
	}
	if (model) {
		scene.remove(model);
		disposeAvatar(model);
	}
	// The product also clones the loaded skeleton before binding morph targets.
	model = clone(gltf.scene);
	currentFile = file;
	original = showOriginal;
	scene.add(model);
	presenceAnimator = createAvatarPresenceAnimator(model);
	const capabilities = presenceAnimator.capabilities;
	document.getElementById("presence-capabilities").textContent =
		`Rig controls: head ${capabilities.headMotion ? "yes" : "missing"} · gaze ${capabilities.eyeGaze ? "yes" : "missing"} · blink ${capabilities.blink ? "yes" : "missing"} · eyebrows ${capabilities.eyebrows ? "yes" : "missing"}`;
	meshes = [];
	heads = [];
	model.traverse((node) => {
		if (
			node.isSkinnedMesh &&
			node.morphTargetDictionary &&
			node.morphTargetInfluences
		)
			meshes.push(node);
		if (node.isSkinnedMesh && node.name.startsWith("Wolf3D_Head"))
			heads.push(node);
	});
	clearAvatarMorphs();
	const characterSelect = document.getElementById("character");
	characterSelect.replaceChildren();
	for (const [index, head] of heads.entries())
		characterSelect.add(
			new Option(head.userData.name ?? head.name, String(index)),
		);
	characterSelect.disabled = heads.length === 1;
	frameAvatarFace();
	status.textContent = `${showOriginal ? "Original" : "Transferred"}: ${file} · ${heads.length} character${heads.length === 1 ? "" : "s"} · ${meshes.length} face meshes`;
	document.getElementById("original").textContent = showOriginal
		? "Show transferred"
		: "Show original";
	return { heads: heads.length, meshes: meshes.length };
}

async function recordAvatarSpeechAnimation() {
	await playAvatarSpeech();
	speechAudio.pause();
	speechAudio.currentTime = 0;
	const stream = renderer.domElement.captureStream(30);
	const destination = speechContext.createMediaStreamDestination();
	speechAnalyser.connect(destination);
	for (const track of destination.stream.getAudioTracks())
		stream.addTrack(track);
	const recorder = new MediaRecorder(stream, {
		mimeType: "video/webm;codecs=vp9,opus",
	});
	const chunks = [];
	recorder.ondataavailable = (event) => chunks.push(event.data);
	const finished = new Promise((resolve, reject) => {
		recorder.onstop = resolve;
		recorder.onerror = reject;
	});
	try {
		recorder.start();
		await playAvatarSpeech();
		await new Promise((resolve, reject) => {
			const timeout = setTimeout(
				() => reject(new Error("Speech recording timed out")),
				45000,
			);
			speechAudio.addEventListener(
				"ended",
				() => {
					clearTimeout(timeout);
					setTimeout(resolve, 700);
				},
				{ once: true },
			);
		});
		recorder.stop();
		await finished;
		const blob = new Blob(chunks, { type: "video/webm" });
		return await new Promise((resolve) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.readAsDataURL(blob);
		});
	} finally {
		if (recorder.state !== "inactive") recorder.stop();
		speechAnalyser.disconnect(destination);
		stream.getTracks().forEach((track) => track.stop());
		stopAvatarSpeech();
	}
}

function disposeAvatar(root) {
	const geometries = new Set();
	const materials = new Set();
	const textures = new Set();
	root.traverse((node) => {
		if (node.geometry) geometries.add(node.geometry);
		for (const material of Array.isArray(node.material)
			? node.material
			: node.material
				? [node.material]
				: []) {
			materials.add(material);
			for (const value of Object.values(material))
				if (value?.isTexture) textures.add(value);
		}
	});
	for (const geometry of geometries) geometry.dispose();
	for (const material of materials) material.dispose();
	for (const texture of textures) {
		texture.dispose();
		texture.source?.data?.close?.();
	}
}

function setAvatarViseme(name, weight = 1) {
	stopAvatarSpeech();
	speechMode = false;
	clearAvatarMorphs();
	for (const mesh of meshes) {
		const index = mesh.morphTargetDictionary[name];
		if (index !== undefined) mesh.morphTargetInfluences[index] = weight;
	}
	renderAvatar();
}

function measureAvatarPresenceAnimation() {
	presenceAnimator.restore();
	clearAvatarMorphs();
	const neutral = readAvatarPixels();
	const head = model.getObjectByName("Head");
	const eye = model.getObjectByName("LeftEye");
	const headNeutral = head.quaternion.clone();
	const eyeNeutral = eye.quaternion.clone();
	const measuredAnimator = createAvatarPresenceAnimator(model, () => 0.75);
	let maximumHeadRadians = 0;
	let maximumEyeRadians = 0;
	let maximumChangedPixels = 0;
	for (let frame = 0; frame < 300; frame++) {
		measuredAnimator.restore();
		measuredAnimator.advance(1 / 60, 0.3);
		maximumHeadRadians = Math.max(
			maximumHeadRadians,
			head.quaternion.angleTo(headNeutral),
		);
		maximumEyeRadians = Math.max(
			maximumEyeRadians,
			eye.quaternion.angleTo(eyeNeutral),
		);
		if (frame % 15 === 0)
			maximumChangedPixels = Math.max(
				maximumChangedPixels,
				measureAvatarPixelDifference(neutral, readAvatarPixels()).changedPixels,
			);
	}
	measuredAnimator.restore();
	const reset = measureAvatarPixelDifference(neutral, readAvatarPixels());
	return {
		capabilities: measuredAnimator.capabilities,
		maximumHeadRadians,
		maximumEyeRadians,
		maximumChangedPixels,
		reset,
	};
}

function readAvatarPixels() {
	renderAvatar();
	const gl = renderer.getContext();
	const pixels = new Uint8Array(480 * 480 * 4);
	gl.readPixels(0, 0, 480, 480, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
	if (gl.getError() !== gl.NO_ERROR)
		throw new Error("WebGL framebuffer read failed");
	return pixels;
}

function measureAvatarPixelDifference(first, second) {
	let changedPixels = 0;
	let maximumChannelDifference = 0;
	for (let index = 0; index < first.length; index += 4) {
		let maximum = 0;
		for (let channel = 0; channel < 3; channel++)
			maximum = Math.max(
				maximum,
				Math.abs(first[index + channel] - second[index + channel]),
			);
		if (maximum > 3) changedPixels++;
		maximumChannelDifference = Math.max(maximumChannelDifference, maximum);
	}
	return { changedPixels, maximumChannelDifference };
}

function captureAvatarSheet(headIndex = 0) {
	sequence = false;
	clearAvatarMorphs();
	frameAvatarFace(headIndex);
	const canvas = document.createElement("canvas");
	canvas.width = 1440;
	canvas.height = 2048;
	const context = canvas.getContext("2d");
	const names = ["neutral", ...visemes];
	for (const [index, name] of names.entries()) {
		setAvatarViseme(name, name === "neutral" ? 0 : 1);
		const x = (index % 3) * 480;
		const y = Math.floor(index / 3) * 336;
		context.fillStyle = "#171c24";
		context.fillRect(x, y, 480, 336);
		context.drawImage(renderer.domElement, x + 88, y, 304, 304);
		context.fillStyle = "#e9edf3";
		context.font = "18px system-ui";
		context.fillText(name, x + 20, y + 326);
	}
	clearAvatarMorphs();
	renderAvatar();
	return canvas.toDataURL("image/png");
}

function createAvatarVisemeAnimationClip() {
	const tracks = [];
	for (const mesh of meshes) {
		for (const [index, name] of visemes.entries()) {
			const binding = mesh.morphTargetDictionary[name];
			if (binding === undefined)
				throw new Error(`Missing ${name} on ${mesh.name}`);
			const start = index * 0.4;
			tracks.push(
				new THREE.NumberKeyframeTrack(
					`${mesh.uuid}.morphTargetInfluences[${binding}]`,
					[0, start + 0.01, start + 0.2, start + 0.39, 6.4],
					[0, 0, 1, 0, 0],
				),
			);
		}
	}
	return new THREE.AnimationClip("AvatarVisemeVerification", 6.4, tracks);
}

async function measureAvatarAnimationPlayback() {
	clearAvatarMorphs();
	const neutral = readAvatarPixels();
	const mixer = new THREE.AnimationMixer(model);
	const clip = createAvatarVisemeAnimationClip();
	mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
	const visemeFrames = [];
	for (let index = 1; index < visemes.length; index++) {
		mixer.setTime(index * 0.4 + 0.2);
		const weight =
			heads[0].morphTargetInfluences[
				heads[0].morphTargetDictionary[visemes[index]]
			];
		if (Math.abs(weight - 1) > 1e-5)
			throw new Error(
				`AnimationMixer failed to apply ${visemes[index]} weight: ${weight}`,
			);
		visemeFrames.push({
			viseme: visemes[index],
			weight,
			...measureAvatarPixelDifference(neutral, readAvatarPixels()),
		});
	}
	mixer.setTime(6.4);
	const reset = measureAvatarPixelDifference(neutral, readAvatarPixels());
	mixer.stopAllAction();
	mixer.uncacheRoot(model);
	clearAvatarMorphs();
	return { visemeFrames, reset };
}

async function measureAvatarBodyAnimation() {
	const animations = await Promise.all(
		["Idle.fbx", "StandingGreeting.fbx"].map((file) =>
			new FBXLoader().loadAsync(`/animations/${file}`),
		),
	);
	const results = [];
	for (const [index, fbx] of animations.entries()) {
		const clip = fbx.animations[0].clone();
		const mixer = new THREE.AnimationMixer(model);
		const bones = [];
		model.traverse((node) => {
			if (node.isBone) bones.push(node);
		});
		const originalTransforms = bones.map((bone) => ({
			position: bone.position.clone(),
			quaternion: bone.quaternion.clone(),
			scale: bone.scale.clone(),
		}));
		const action = mixer.clipAction(clip).play();
		mixer.setTime(Math.min(clip.duration * 0.35, 0.6));
		setAvatarViseme("viseme_aa", 0.7);
		const changedBones = bones.filter(
			(bone, boneIndex) =>
				bone.position.distanceTo(originalTransforms[boneIndex].position) >
					1e-6 ||
				1 -
					Math.abs(
						bone.quaternion.dot(originalTransforms[boneIndex].quaternion),
					) >
					1e-6,
		).length;
		if (
			heads.some(
				(head) =>
					Math.abs(
						head.morphTargetInfluences[head.morphTargetDictionary.viseme_aa] -
							0.7,
					) > 1e-6,
			)
		)
			throw new Error("Body animation overwrote viseme");
		results.push({
			clip: index === 0 ? "Idle" : "StandingGreeting",
			changedBones,
			visemeWeight: 0.7,
		});
		action.stop();
		mixer.uncacheRoot(model);
		bones.forEach((bone, boneIndex) => {
			bone.position.copy(originalTransforms[boneIndex].position);
			bone.quaternion.copy(originalTransforms[boneIndex].quaternion);
			bone.scale.copy(originalTransforms[boneIndex].scale);
		});
	}
	clearAvatarMorphs();
	renderAvatar();
	return results;
}

async function verifyAvatarRendering(file) {
	presenceEnabled = false;
	sequence = false;
	await loadAvatar(file, true);
	const originals = heads.map((_, index) => {
		frameAvatarFace(index);
		return readAvatarPixels();
	});
	await loadAvatar(file);
	const characters = [];
	for (let index = 0; index < heads.length; index++) {
		frameAvatarFace(index);
		clearAvatarMorphs();
		const neutral = readAvatarPixels();
		const originalDifference = measureAvatarPixelDifference(
			originals[index],
			neutral,
		);
		const morphFrames = visemes.map((name) => {
			setAvatarViseme(name, 0.5);
			const midpoint = readAvatarPixels();
			setAvatarViseme(name, 1);
			const full = readAvatarPixels();
			return {
				viseme: name,
				...measureAvatarPixelDifference(neutral, full),
				midpointDifference: measureAvatarPixelDifference(neutral, midpoint),
				midpointToFullDifference: measureAvatarPixelDifference(midpoint, full),
			};
		});
		clearAvatarMorphs();
		characters.push({
			head: heads[index].name,
			originalDifference,
			morphFrames,
			resetDifference: measureAvatarPixelDifference(
				neutral,
				readAvatarPixels(),
			),
		});
	}
	frameAvatarFace();
	const animation = await measureAvatarAnimationPlayback();
	const bodyAnimations = await measureAvatarBodyAnimation();
	return { file, characters, animation, bodyAnimations };
}

async function recordAvatarVisemeAnimation() {
	sequence = false;
	clearAvatarMorphs();
	frameAvatarFace();
	const neutralPixels = readAvatarPixels();
	const recordedVisemes = visemes
		.slice(1)
		.map((viseme) => ({ viseme, maximumWeight: 0, maximumChangedPixels: 0 }));
	const stream = renderer.domElement.captureStream(30);
	const chunks = [];
	const recorder = new MediaRecorder(stream, {
		mimeType: "video/webm;codecs=vp9",
		videoBitsPerSecond: 1500000,
	});
	recorder.ondataavailable = (event) => chunks.push(event.data);
	const completed = new Promise((resolve, reject) => {
		recorder.onstop = resolve;
		recorder.onerror = reject;
	});
	const mixer = new THREE.AnimationMixer(model);
	const recordingClip = createAvatarVisemeAnimationClip();
	for (const track of recordingClip.tracks) track.scale(2);
	recordingClip.duration *= 2;
	mixer.clipAction(recordingClip).setLoop(THREE.LoopOnce, 1).play();
	recorder.start();
	let start;
	await new Promise((resolve) => {
		function advance(now) {
			// RAF timestamps can precede performance.now() from a busy frame.
			// Starting on the first callback avoids ending a LoopOnce action at negative time.
			start ??= now;
			const seconds = (now - start) / 1000;
			mixer.setTime(Math.min(seconds, recordingClip.duration));
			renderAvatar();
			const active = recordedVisemes.filter(
				(metric) =>
					heads[0].morphTargetInfluences[
						heads[0].morphTargetDictionary[metric.viseme]
					] > metric.maximumWeight,
			);
			if (active.length) {
				const changedPixels = measureAvatarPixelDifference(
					neutralPixels,
					readAvatarPixels(),
				).changedPixels;
				for (const metric of active) {
					metric.maximumWeight =
						heads[0].morphTargetInfluences[
							heads[0].morphTargetDictionary[metric.viseme]
						];
					metric.maximumChangedPixels = Math.max(
						metric.maximumChangedPixels,
						changedPixels,
					);
				}
			}
			if (seconds < recordingClip.duration + 0.3)
				requestAnimationFrame(advance);
			else resolve();
		}
		requestAnimationFrame(advance);
	});
	recorder.stop();
	await completed;
	stream.getTracks().forEach((track) => track.stop());
	mixer.stopAllAction();
	mixer.uncacheRoot(model);
	clearAvatarMorphs();
	window.avatarVisemePreview.lastRecordingMetrics = recordedVisemes;
	const missedVisemes = recordedVisemes.filter(
		(metric) => metric.maximumWeight < 0.5 || metric.maximumChangedPixels < 25,
	);
	if (missedVisemes.length)
		throw new Error(
			`Video recording missed speech visemes: ${JSON.stringify(missedVisemes)}`,
		);
	const blob = new Blob(chunks, { type: "video/webm" });
	return new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.readAsDataURL(blob);
	});
}

function animateAvatar(now) {
	const elapsed = Math.max(0, (now - lastFrame) / 1000);
	lastFrame = now;
	presenceAnimator?.restore();
	if (bodyMixer) bodyMixer.update(Math.min(elapsed, 0.1));
	if (sequence) {
		const phase = (now / 1000) % 7.5;
		const index = Math.floor(phase / 0.5);
		const weight = Math.sin(((phase % 0.5) / 0.5) * Math.PI) ** 2;
		setAvatarViseme(visemes[index], weight);
		document.getElementById("viseme").value = visemes[index];
		document.getElementById("weight").value = String(weight);
		document.getElementById("weight-value").value = weight.toFixed(2);
	}
	if (speechMode) {
		const started = performance.now();
		speechEngine.advance(
			speechAudio.paused || speechAudio.ended ? null : speechSource,
			elapsed * 1000,
		);
		let totalWeight = 0;
		for (const name of visemes) totalWeight += speechEngine.weights[name];
		for (const mesh of meshes) {
			for (const name of visemes) {
				const index = mesh.morphTargetDictionary[name];
				if (index !== undefined)
					mesh.morphTargetInfluences[index] = speechEngine.weights[name];
			}
		}
		if (presenceEnabled) presenceAnimator?.advance(elapsed, totalWeight);
		const cpu = performance.now() - started;
		speechCpuSamples[speechFrameCount % speechCpuSamples.length] = cpu;
		speechFrameCount++;
		speechCpuTotal += cpu;
		speechCpuMaximum = Math.max(speechCpuMaximum, cpu);
		speechMaximumWeight = Math.max(speechMaximumWeight, totalWeight);
		speechMaximumStep = Math.max(
			speechMaximumStep,
			Math.abs(totalWeight - speechLastWeight),
		);
		speechLastWeight = totalWeight;
		if (
			speechReleaseAt !== undefined &&
			speechReleaseMilliseconds === undefined &&
			totalWeight < 0.005
		) {
			speechReleaseMilliseconds = performance.now() - speechReleaseAt;
		}
		if (now - speechMetricsAt > 250) {
			speechMetricsAt = now;
			document.getElementById("speech-metrics").textContent =
				`Mouth ${totalWeight.toFixed(3)} · peak ${speechMaximumWeight.toFixed(3)} · driver mean ${(speechCpuTotal / speechFrameCount).toFixed(3)} ms/frame · release ${speechReleaseMilliseconds === undefined ? "—" : `${Math.round(speechReleaseMilliseconds)} ms`}`;
		}
	}
	if (presenceEnabled && !speechMode) presenceAnimator?.advance(elapsed, 0);
	if (sequence || bodyMixer || speechMode || presenceEnabled) renderAvatar();
	requestAnimationFrame(animateAvatar);
}

document.getElementById("presence-enabled").onchange = (event) => {
	presenceEnabled = event.target.checked;
	presenceAnimator?.restore();
	renderAvatar();
};

try {
	const files = await (await fetch("/manifest.json")).json();
	const avatarSelect = document.getElementById("avatar");
	const visemeSelect = document.getElementById("viseme");
	document.getElementById("character").onchange = () =>
		frameAvatarFace(Number(document.getElementById("character").value));
	for (const file of files) avatarSelect.add(new Option(file, file));
	for (const name of visemes) visemeSelect.add(new Option(name, name));
	visemeSelect.value = "viseme_aa";
	avatarSelect.onchange = async () => {
		await loadAvatar(avatarSelect.value);
		setAvatarViseme(
			visemeSelect.value,
			Number(document.getElementById("weight").value),
		);
	};
	function scrubAvatarViseme() {
		sequence = false;
		const weight = Number(document.getElementById("weight").value);
		document.getElementById("weight-value").value = weight.toFixed(2);
		setAvatarViseme(visemeSelect.value, weight);
	}
	visemeSelect.onchange = scrubAvatarViseme;
	document.getElementById("weight").oninput = scrubAvatarViseme;
	document.getElementById("play").onclick = async () => {
		if (original) await loadAvatar(currentFile);
		sequence = !sequence;
		document.getElementById("play").textContent = sequence
			? "Pause sequence"
			: "Play sequence";
	};
	document.getElementById("original").onclick = () =>
		loadAvatar(currentFile, !original);
	document.getElementById("body").onclick = async () => {
		if (bodyMixer) {
			bodyAction.stop();
			bodyMixer = undefined;
			clearAvatarMorphs();
			frameAvatarFace();
			return;
		}
		const fbx = await new FBXLoader().loadAsync(
			"/animations/StandingGreeting.fbx",
		);
		bodyMixer = new THREE.AnimationMixer(model);
		bodyAction = bodyMixer.clipAction(fbx.animations[0]).play();
		camera.position.set(0, 1.1, 3.6);
		camera.lookAt(0, 0.9, 0);
		sequence = true;
	};
	await loadAvatar(files[0]);
	window.avatarVisemePreview = {
		files,
		loadAvatar,
		setAvatarViseme,
		playAvatarSpeech,
		stopAvatarSpeech,
		readAvatarSpeechMetrics,
		measureAvatarPresenceAnimation,
		getAvatarPresenceCapabilities: () => presenceAnimator.capabilities,
		setAvatarPresenceEnabled: (enabled) => {
			presenceEnabled = enabled;
			presenceAnimator?.restore();
		},
		recordAvatarSpeechAnimation,
		frameAvatarFace,
		verifyAvatarRendering,
		captureAvatarSheet,
		recordAvatarVisemeAnimation,
		renderer: renderer.info,
		rendererMetadata: {
			threeRevision: THREE.REVISION,
			webglVersion: renderer
				.getContext()
				.getParameter(renderer.getContext().VERSION),
			canvasWidth: renderer.domElement.width,
			canvasHeight: renderer.domElement.height,
		},
		ready: true,
	};
	requestAnimationFrame(animateAvatar);
} catch (error) {
	status.textContent = String(error);
	window.avatarVisemePreview = { error: String(error) };
	throw error;
}
