import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createAvatarVisemePreviewServer } from "./avatar-viseme-preview-server.mjs";

const evidenceDirectory = new URL(
	"../../../docs/research/avatar-viseme-transfer/",
	import.meta.url,
);
assert.ok(
	process.argv
		.slice(2)
		.every((argument) => ["--record-only", "--speech-only"].includes(argument)),
	"Usage: verify-avatar-visemes.mjs [--record-only | --speech-only]",
);
const speechOnly = process.argv.includes("--speech-only");
const recordingOnly = process.argv.includes("--record-only");
const server = createAvatarVisemePreviewServer();
const profile = await mkdtemp("/tmp/rehearsal-avatar-chromium-");
const pendingCalls = new Map();
const browserErrors = [];
let browser;
let socket;
let callIndex = 0;

function callAvatarBrowser(method, params = {}) {
	return new Promise((resolve, reject) => {
		const id = ++callIndex;
		const timeout = setTimeout(() => {
			pendingCalls.delete(id);
			reject(new Error(`Browser timeout: ${method}`));
		}, 60000);
		pendingCalls.set(id, { resolve, reject, timeout });
		socket.send(JSON.stringify({ id, method, params }));
	});
}

async function evaluateAvatarBrowser(expression) {
	const result = await callAvatarBrowser("Runtime.evaluate", {
		expression,
		awaitPromise: true,
		returnByValue: true,
	});
	if (result.exceptionDetails)
		throw new Error(JSON.stringify(result.exceptionDetails));
	return result.result.value;
}

async function saveAvatarBrowserDataUrl(filename, expression) {
	const dataUrl = await evaluateAvatarBrowser(expression);
	assert.ok(dataUrl.startsWith("data:"));
	await writeFile(
		new URL(filename, evidenceDirectory),
		Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
	);
}

try {
	await mkdir(evidenceDirectory, { recursive: true });
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	browser = spawn(
		process.env.AVATAR_CHROMIUM_EXECUTABLE ?? "/usr/bin/chromium",
		[
			"--headless",
			"--autoplay-policy=no-user-gesture-required",
			"--no-sandbox",
			"--disable-dev-shm-usage",
			"--use-gl=angle",
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
			"--remote-debugging-port=0",
			`--user-data-dir=${profile}`,
			"about:blank",
		],
		{ stdio: ["ignore", "ignore", "pipe"] },
	);
	let stderr = "";
	let browserDebuggingUrl;
	browser.stderr.on("data", (data) => {
		stderr += data;
		const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
		if (match) browserDebuggingUrl = match[1];
	});
	for (
		let attempt = 0;
		attempt < 100 && !browserDebuggingUrl && browser.exitCode === null;
		attempt++
	)
		await new Promise((resolve) => setTimeout(resolve, 100));
	assert.ok(
		browserDebuggingUrl,
		`Chromium failed to start: ${stderr.slice(-1500)}`,
	);
	const debuggingOrigin = browserDebuggingUrl
		.replace(/^ws:/, "http:")
		.replace(/\/devtools\/.*$/, "");
	const targets = await (await fetch(`${debuggingOrigin}/json`)).json();
	const target = targets.find((entry) => entry.type === "page");
	socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	socket.addEventListener("message", (event) => {
		const message = JSON.parse(event.data);
		if (message.id) {
			const pending = pendingCalls.get(message.id);
			if (!pending) return;
			pendingCalls.delete(message.id);
			clearTimeout(pending.timeout);
			if (message.error)
				pending.reject(new Error(JSON.stringify(message.error)));
			else pending.resolve(message.result);
		} else if (message.method === "Runtime.exceptionThrown")
			browserErrors.push(message.params.exceptionDetails.text);
		else if (
			message.method === "Log.entryAdded" &&
			message.params.entry.level === "error"
		)
			browserErrors.push(
				`${message.params.entry.url ?? ""}: ${message.params.entry.text}`,
			);
		else if (
			message.method === "Runtime.consoleAPICalled" &&
			["error", "warning"].includes(message.params.type)
		) {
			browserErrors.push(
				message.params.args
					.map((argument) => argument.value ?? argument.description)
					.join(" "),
			);
		}
	});
	await callAvatarBrowser("Runtime.enable");
	await callAvatarBrowser("Log.enable");
	await callAvatarBrowser("Page.navigate", {
		url: `http://127.0.0.1:${server.address().port}`,
	});
	let ready;
	for (let attempt = 0; attempt < 200; attempt++) {
		ready = await evaluateAvatarBrowser("window.avatarVisemePreview?.ready");
		if (ready) break;
		const error = await evaluateAvatarBrowser(
			"window.avatarVisemePreview?.error",
		);
		if (error) throw new Error(error);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.ok(ready, "Avatar inspection page did not become ready");
	if (speechOnly) {
		const results = [];
		for (const file of [
			"informal-masculino-jaqueta-colorida-visemes.glb",
			"formal-masculino-terno-azul-barba-visemes.glb",
		]) {
			await evaluateAvatarBrowser(
				`window.avatarVisemePreview.loadAvatar(${JSON.stringify(file)})`,
			);
			const presence = await evaluateAvatarBrowser(
				"window.avatarVisemePreview.measureAvatarPresenceAnimation()",
			);
			assert.ok(
				presence.capabilities.headMotion && presence.capabilities.eyeGaze,
				"RPM head and eye bones are missing",
			);
			assert.ok(
				presence.maximumHeadRadians > 0.001 &&
					presence.maximumHeadRadians < 0.04,
				"Head motion is absent or excessive",
			);
			assert.ok(
				presence.maximumEyeRadians > 0.001 && presence.maximumEyeRadians < 0.04,
				"Gaze is absent or excessive",
			);
			assert.ok(
				presence.maximumChangedPixels > 25,
				"Secondary motion is not visible",
			);
			assert.equal(
				presence.reset.changedPixels,
				0,
				"Secondary motion did not restore the body pose",
			);
			await evaluateAvatarBrowser(
				"window.avatarVisemePreview.playAvatarSpeech()",
			);
			await new Promise((resolve) => setTimeout(resolve, 2000));
			await saveAvatarBrowserDataUrl(
				file.replace("-visemes.glb", "-speech.png"),
				"document.querySelector('canvas').toDataURL('image/png')",
			);
			const beforeInterruption =
				await evaluateAvatarBrowser(`new Promise((resolve, reject) => {
				const deadline = performance.now() + 5000;
				function waitForAudibleSpeech() {
					const metrics = window.avatarVisemePreview.readAvatarSpeechMetrics();
					if (metrics.currentTotalWeight > 0.12) {
						window.avatarVisemePreview.stopAvatarSpeech();
						resolve(metrics);
					} else if (performance.now() > deadline) reject(new Error("No active speech to interrupt"));
					else requestAnimationFrame(waitForAudibleSpeech);
				}
				waitForAudibleSpeech();
			})`);
			await new Promise((resolve) => setTimeout(resolve, 650));
			const interruption = await evaluateAvatarBrowser(
				"window.avatarVisemePreview.readAvatarSpeechMetrics()",
			);
			assert.ok(
				interruption.currentTotalWeight < 0.005,
				"Interrupted speech did not release to rest",
			);
			assert.ok(
				interruption.maximumTotalWeight > 0.05,
				"Real audio did not animate the mouth",
			);
			assert.ok(
				interruption.maximumTotalWeight <= 0.68,
				"Speech exceeded deformation budget",
			);
			await saveAvatarBrowserDataUrl(
				file.replace("-visemes.glb", "-speech.webm"),
				"window.avatarVisemePreview.recordAvatarSpeechAnimation()",
			);
			const metrics = await evaluateAvatarBrowser(
				"window.avatarVisemePreview.readAvatarSpeechMetrics()",
			);
			assert.ok(
				metrics.currentTotalWeight < 0.005,
				"Finished speech did not release to rest",
			);
			assert.ok(
				metrics.meanCpuMilliseconds < 2,
				"Speech driver is too expensive",
			);
			results.push({
				file,
				presence,
				beforeInterruption,
				interruption,
				playback: metrics,
			});
			console.log(
				`PASS ${file}: real Fish playback, interruption, smooth release, bounded weights.`,
			);
		}
		assert.deepEqual(
			browserErrors,
			[],
			"Browser reported speech playback errors",
		);
		await writeFile(
			new URL("speech-report.json", evidenceDirectory),
			`${JSON.stringify({ renderer: await evaluateAvatarBrowser("window.avatarVisemePreview.rendererMetadata"), results }, null, 2)}\n`,
		);
	} else {
		const files = await evaluateAvatarBrowser(
			"window.avatarVisemePreview.files",
		);
		const transferReport = JSON.parse(
			await readFile(
				new URL("transfer-report.json", evidenceDirectory),
				"utf8",
			),
		);
		const expectedAssets = new Map(
			transferReport.assets.map((asset) => [
				asset.output.split("/").at(-1),
				asset,
			]),
		);
		assert.deepEqual(
			files,
			[...expectedAssets.keys()].sort(),
			"Expected all legacy avatar exports",
		);
		const results = [];
		for (const file of recordingOnly ? [] : files) {
			const result = await evaluateAvatarBrowser(
				`window.avatarVisemePreview.verifyAvatarRendering(${JSON.stringify(file)})`,
			);
			assert.equal(
				result.characters.length,
				expectedAssets.get(file).skeletons,
				`${file}: some characters were not inspected`,
			);
			for (const character of result.characters) {
				assert.ok(
					character.originalDifference.changedPixels <= 23,
					`${file}/${character.head}: neutral render differs beyond the 0.01% rasterization tolerance (${character.originalDifference.changedPixels} pixels)`,
				);
				assert.equal(
					character.resetDifference.changedPixels,
					0,
					`${file}/${character.head}: reset did not restore neutral`,
				);
				for (const frame of character.morphFrames) {
					if (frame.viseme === "viseme_sil")
						assert.equal(frame.changedPixels, 0);
					else {
						assert.ok(
							frame.changedPixels >= 25,
							`${file}/${character.head}/${frame.viseme}: insufficient visible movement (${frame.changedPixels} pixels)`,
						);
						assert.ok(
							frame.midpointDifference.changedPixels >= 5,
							`${file}/${frame.viseme}: weight 0.5 has no movement`,
						);
						assert.ok(
							frame.midpointToFullDifference.changedPixels >= 5,
							`${file}/${frame.viseme}: weights 0.5 and 1 have identical renders`,
						);
					}
				}
			}
			for (const frame of result.animation.visemeFrames)
				assert.ok(
					frame.changedPixels >= 25,
					`${file}/${frame.viseme}: AnimationMixer produced no visible movement`,
				);
			assert.equal(
				result.animation.reset.changedPixels,
				0,
				`${file}: AnimationMixer did not return to neutral`,
			);
			for (const clip of result.bodyAnimations)
				assert.ok(
					clip.changedBones > 0,
					`${file}/${clip.clip}: body animation did not run`,
				);
			results.push(result);
			console.log(
				`PASS ${file}: ${result.characters.length} character(s), 15 shapes, interpolated weights, mixer playback, Idle and greeting.`,
			);
		}
		const recordings = [];
		for (const [file, label] of [
			["001-formal-masculino-visemes.glb", "male"],
			["006-formal-feminino-visemes.glb", "female"],
		]) {
			await evaluateAvatarBrowser(
				`window.avatarVisemePreview.loadAvatar(${JSON.stringify(file)})`,
			);
			await saveAvatarBrowserDataUrl(
				`${label}-viseme-sheet.png`,
				"window.avatarVisemePreview.captureAvatarSheet()",
			);
			await saveAvatarBrowserDataUrl(
				`${label}-viseme-animation.webm`,
				"window.avatarVisemePreview.recordAvatarVisemeAnimation()",
			);
			recordings.push({
				file,
				visemes: await evaluateAvatarBrowser(
					"window.avatarVisemePreview.lastRecordingMetrics",
				),
			});
		}
		assert.deepEqual(
			browserErrors.filter((message) => !message.includes("favicon.ico")),
			[],
			"Browser reported rendering or animation errors",
		);
		if (recordingOnly) {
			await writeFile(
				new URL("recording-report.json", evidenceDirectory),
				`${JSON.stringify({ recordings }, null, 2)}\n`,
			);
			console.log(
				"Saved measured male and female viseme animation recordings.",
			);
		} else {
			const animatedCharacters = results.reduce(
				(sum, result) => sum + result.characters.length,
				0,
			);
			const report = {
				renderer: await evaluateAvatarBrowser(
					"window.avatarVisemePreview.rendererMetadata",
				),
				thresholds: {
					ignoredChannelDifference: 3,
					minimumVisibleSpeechPixels: 25,
					minimumInterpolatedPixels: 5,
					maximumNeutralChangedPixels: 23,
					maximumResetChangedPixels: 0,
				},
				summary: {
					assets: results.length,
					characters: animatedCharacters,
					visibleSpeechVisemes: animatedCharacters * 14,
					neutralPreserved: true,
					animationMixerPlayback: true,
					bodyAnimationCompatible: true,
					browserErrors: [],
				},
				results,
				recordings,
			};
			await writeFile(
				new URL("browser-report.json", evidenceDirectory),
				`${JSON.stringify(report, null, 2)}\n`,
			);
			console.log(
				`Verified ${results.length} GLBs, ${animatedCharacters} characters and ${animatedCharacters * 14} visible speech shapes. Evidence: docs/research/avatar-viseme-transfer/`,
			);
		}
	}
} finally {
	for (const pending of pendingCalls.values()) clearTimeout(pending.timeout);
	socket?.close();
	if (browser && browser.exitCode === null) {
		browser.kill("SIGTERM");
		await new Promise((resolve) => browser.once("exit", resolve));
	}
	await new Promise((resolve) => server.close(resolve));
	await rm(profile, {
		recursive: true,
		force: true,
		maxRetries: 10,
		retryDelay: 200,
	});
}
