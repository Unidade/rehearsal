// Isolated Chromium run with real service calls. See docs/deployment.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(
	process.env.PLAYWRIGHT_PATH ?? "playwright",
);
const project = process.argv[2];
assert.match(project ?? "", /^rehearsal-(?:smoke[a-z0-9-]*|r8)$/);
const origin = "http://localhost:13001";
const compose = (...args) => [
	"compose",
	"-p",
	project,
	"-f",
	"deploy/compose.smoke.yaml",
	...args,
];
const port = execFileSync("pnpm", compose("port", "api", "3001"), {
	encoding: "utf8",
}).trim();
assert.ok(port.endsWith("127.0.0.1:13001"), "Expected a running isolated API");
const deny = process.argv.includes("--deny");
const reconnect = process.argv.includes("--reconnect");
assert.ok(!(deny && reconnect), "Run denial and reconnection separately");
// Sustained traffic: each turn waits for the stored reply and quiet output
// before the Student speaks again, so no turn interrupts the Stakeholder.
const turnsArgument = process.argv.find((arg) => arg.startsWith("--turns="));
const turns = turnsArgument ? Number(turnsArgument.slice(8)) : 1;
assert.ok(
	Number.isInteger(turns) && turns >= 1 && turns <= 60,
	"--turns= takes 1 to 60",
);
assert.ok(!(deny && turns > 1), "Run denial with one turn");
const fixture = readFileSync(
	"apps/web/scripts/fixtures/avatar-lipsync-fish-pt-br.mp3",
).toString("base64");
// A marker names the step and its elapsed time only, never a payload,
// transcript or credential, so a timeout can be located from the output.
const liveTurnVerificationStartedAt = performance.now();
let liveTurnVerificationStep = "launch";
function markLiveTurnVerificationStep(step) {
	liveTurnVerificationStep = step;
	console.log(
		JSON.stringify({
			step,
			elapsedMs: Math.round(performance.now() - liveTurnVerificationStartedAt),
		}),
	);
}
// Served at the app's origin, so the page keeps its CSP.
const LIVE_TURN_OUTPUT_METER_URL = origin + "/__smoke/output-meter.js";
const LIVE_TURN_OUTPUT_METER = `registerProcessor(
	"output-meter",
	class extends AudioWorkletProcessor {
		last = -1;
		process([input]) {
			const samples = input[0];
			if (
				samples?.some((value) => Math.abs(value) > 0.01) &&
				currentTime - this.last > 0.05
			) {
				this.last = currentTime;
				this.port.postMessage(currentTime);
			}
			return true;
		}
	},
);`;
const LIVE_TURN_ACTIVITY_ANSWER = {
	type: "free_text",
	value: "Resumo de teste",
};
// Every message role, unfiltered, so an unexpected role fails the assertion.
const listLiveTurnTranscriptRoles = (snapshot) =>
	snapshot.messages.map((message) => message.role);
const countLiveTurnReplies = (snapshot) =>
	listLiveTurnTranscriptRoles(snapshot).filter((role) => role === "assistant")
		.length;
/**
 * The greeting, then for each turn one or more Student messages and exactly one
 * reply. Speech recognition may end a turn at a short pause and store the rest
 * as a second Student message; that is a split, not a duplicate, so two
 * adjacent Student messages must differ. Returns the number of splits.
 */
function assertLiveTurnTranscript(snapshot) {
	const roles = listLiveTurnTranscriptRoles(snapshot);
	const transcriptOrderMessage =
		"Transcript must hold the greeting, then each Student turn and one reply, in order";
	assert.ok(
		roles.every((role) => role === "assistant" || role === "user"),
		transcriptOrderMessage,
	);
	assert.equal(roles[0], "assistant", transcriptOrderMessage);
	assert.equal(roles.at(-1), "assistant", transcriptOrderMessage);
	assert.equal(
		countLiveTurnReplies(snapshot),
		1 + turns,
		transcriptOrderMessage,
	);
	let splits = 0;
	for (let i = 1; i < roles.length; i++) {
		assert.ok(
			!(roles[i] === "assistant" && roles[i - 1] === "assistant"),
			transcriptOrderMessage,
		);
		if (roles[i] === "user" && roles[i - 1] === "user") {
			assert.notEqual(
				snapshot.messages[i].content,
				snapshot.messages[i - 1].content,
				"A Student turn must not be stored twice",
			);
			splits++;
		}
	}
	return splits;
}
(async () => {
	const password = crypto.randomUUID();
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM_PATH,
		args: [
			"--use-fake-device-for-media-stream",
			"--use-fake-ui-for-media-stream",
			"--enable-unsafe-swiftshader",
			"--autoplay-policy=no-user-gesture-required",
		],
	});
	try {
		async function post(page, path, data) {
			const r = await page.request.post(origin + "/api/" + path, {
				headers: { origin },
				data,
			});
			if (!r.ok()) throw Error(path.split("/")[0] + " " + r.status());
			return r.json();
		}
		async function provision(role) {
			const email = role + "-" + crypto.randomUUID() + "@example.invalid";
			const cmd = compose(
				"exec",
				"-T",
				"api",
				"sh",
				"-c",
				"read -r pass && export " +
					role.toUpperCase() +
					'_PASSWORD="$pass" && node scripts/provision-user.ts --role ' +
					role +
					" --email " +
					email +
					" --name Test",
			);
			try {
				execFileSync("pnpm", cmd, {
					input: password + "\n",
					stdio: ["pipe", "ignore", "ignore"],
				});
			} catch {
				throw Error("Disposable account provisioning failed");
			}
			const page = await browser.newPage();
			await post(page, "auth/sign-in/email", { email, password });
			return page;
		}
		const teacher = await provision("instructor");
		const page = await provision("student");
		markLiveTurnVerificationStep("accounts provisioned");
		const draft = await post(teacher, "instructor/scenarios", {
			name: "Ensaio",
			stakeholder: {
				name: "Ana",
				description: null,
				systemPrompt:
					"Você trabalha em uma clínica. Responda em português em uma frase curta.",
				firstMessage: "Olá, vamos começar?",
				avatarAssetVersionId: "stakeholder-01:v1",
				backgroundAssetVersionId: "office-executive:v1",
				speechProfileId: "male-pt-br",
			},
			activities: [
				{
					title: "Resumo",
					type: "free_text",
					configuration: { prompt: "Resuma." },
				},
			],
		});
		await post(teacher, "rooms/" + draft.id + "/publication", {
			dueAt: new Date(Date.now() + 86400000).toISOString(),
			authoringTimezone: "America/Sao_Paulo",
			conversationDurationSeconds: Math.max(600, turns * 40),
		});
		const entry = await post(page, "rehearsals/entry", {
			key: draft.invitationCode,
		});
		markLiveTurnVerificationStep("rehearsal entered");
		page.on("pageerror", (e) => console.log("page error", e.name));
		page.on("console", (msg) => {
			if (!msg.text().startsWith('{"event":"live_agent"')) return;
			const {
				stage,
				turnId,
				elapsedMs,
				durationMs,
				sinceSpeakerInactiveMs,
				slowFrames,
				avatarFrames,
				longTasks,
				packetsLost,
				concealedSamples,
				meanJitterBufferMs,
				meanDecodeMs,
				meanPlayoutMs,
			} = JSON.parse(msg.text());
			console.log(
				JSON.stringify({
					stage,
					turnId,
					elapsedMs,
					durationMs,
					sinceSpeakerInactiveMs,
					slowFrames,
					avatarFrames,
					longTasks,
					packetsLost,
					concealedSamples,
					meanJitterBufferMs,
					meanDecodeMs,
					meanPlayoutMs,
				}),
			);
		});
		await page.addInitScript(
			({ fixture, deny, reconnect, outputMeterUrl }) => {
				if (reconnect) {
					// Only the disposable stack's signaling socket. Media continues over RTC.
					window.WebSocket = class extends WebSocket {
						constructor(url, ...options) {
							super(url, ...options);
							if (new URL(url).port === "17880") window.liveKitSignal = this;
						}
					};
				}
				window.mics = [];
				window.times = [];
				const audio = new AudioContext();
				navigator.mediaDevices.getUserMedia = async () => {
					if (deny && !window.permissionRestored)
						throw new DOMException("", "NotAllowedError");
					const dest = audio.createMediaStreamDestination();
					window.mics.push(dest);
					return dest.stream;
				};
				window.speak = async () => {
					await audio.resume();
					const source = audio.createBufferSource();
					source.buffer = await audio.decodeAudioData(
						Uint8Array.from(atob(fixture), (x) => x.charCodeAt(0)).buffer,
					);
					source.connect(window.mics.at(-1));
					source.start(0, 0, 1.7);
					window.end = performance.now() + 1700;
				};
				// Software rendering of the avatar can stall the main thread for
				// seconds, long enough to miss a whole short reply. An AudioWorklet
				// observes the rendered output on the audio thread and stamps it with
				// the audio clock, mapped once onto the page clock.
				const NativeAudioContext = window.AudioContext;
				window.AudioContext = class extends NativeAudioContext {
					constructor(...options) {
						super(...options);
						this.outputMeterModule =
							this.audioWorklet.addModule(outputMeterUrl);
					}
				};
				const connect = AudioNode.prototype.connect;
				AudioNode.prototype.connect = function (node, ...args) {
					if (
						node instanceof AudioDestinationNode &&
						this instanceof GainNode &&
						this.context.outputMeterModule
					) {
						const gain = this;
						let last = -Infinity;
						void this.context.outputMeterModule.then(() => {
							const meter = new AudioWorkletNode(gain.context, "output-meter");
							const audioOrigin = gain.context.currentTime;
							const pageOrigin = performance.now();
							meter.port.onmessage = ({ data: audioTime }) => {
								const t = pageOrigin + (audioTime - audioOrigin) * 1000;
								if (t - last > 600) window.times.push(t);
								last = t;
								window.lastOutput = t;
							};
							connect.call(gain, meter);
						});
					}
					return connect.call(this, node, ...args);
				};
			},
			{ fixture, deny, reconnect, outputMeterUrl: LIVE_TURN_OUTPUT_METER_URL },
		);
		// Playwright routes miss worklet module requests, so the DevTools
		// protocol answers this one URL.
		const devtools = await page.context().newCDPSession(page);
		devtools.on("Fetch.requestPaused", ({ requestId }) =>
			devtools.send("Fetch.fulfillRequest", {
				requestId,
				responseCode: 200,
				responseHeaders: [{ name: "Content-Type", value: "text/javascript" }],
				body: Buffer.from(LIVE_TURN_OUTPUT_METER).toString("base64"),
			}),
		);
		await devtools.send("Fetch.enable", {
			patterns: [{ urlPattern: LIVE_TURN_OUTPUT_METER_URL }],
		});
		await page.goto(origin + "/student/rehearsal/" + entry.rehearsalId);
		const wait = (ms) => page.waitForTimeout(ms);
		const start = page.getByText("Iniciar entrevista", { exact: true }).first();
		await start.waitFor();
		markLiveTurnVerificationStep("preparation shown");
		if (deny) {
			// A reload or navigation would drop this marker.
			await page.evaluate(() => (window.preparationDocument = true));
			const startButton = (disabled) =>
				page.getByRole("button", {
					name: "Iniciar entrevista",
					exact: true,
					disabled,
				});
			await page
				.getByText(/^Acesso bloqueado/)
				.first()
				.waitFor({ timeout: 45000 });
			assert.ok(await startButton(true).isVisible(), "Start must be disabled");
			assert.equal(await page.evaluate(() => window.mics.length), 0);
			console.log("Microphone denied with Start disabled and no input tracks");
			await page.evaluate(() => (window.permissionRestored = true));
			await page
				.getByRole("button", { name: "Tentar de novo", exact: true })
				.click();
			await startButton(false).waitFor({ timeout: 45000 });
			assert.deepEqual(
				await page.evaluate(() => window.mics.map((d) => d.stream.active)),
				[true],
			);
		}
		await wait(3500);
		await page.evaluate(() => (window.start = performance.now()));
		await start.click();
		if (deny) {
			await page
				.getByText("Ao vivo", { exact: true })
				.first()
				.waitFor({ timeout: 45000 });
			await page.waitForFunction(() => window.mics.length > 1);
			assert.deepEqual(
				await page.evaluate(() => window.mics.map((d) => d.stream.active)),
				[false, true],
			);
			assert.equal(
				await page.evaluate(() => window.preparationDocument),
				true,
				"Expected the same document",
			);
			console.log(
				"Preview retry started in the same document with one live capture",
			);
			return;
		}
		await page
			.getByText("Ao vivo", { exact: true })
			.first()
			.waitFor({ timeout: 45000 });
		markLiveTurnVerificationStep("live");
		await page.waitForFunction(() => window.times.length > 0);
		markLiveTurnVerificationStep("greeting playing");
		await wait(5500);
		if (reconnect) {
			await page.waitForFunction(
				() => window.liveKitSignal?.readyState === WebSocket.OPEN,
			);
			const restored = page.waitForEvent(
				"console",
				(message) =>
					message.text().startsWith('{"event":"live_agent"') &&
					JSON.parse(message.text()).stage === "reconnected",
			);
			await page.evaluate(() => window.liveKitSignal.close(4000, "smoke"));
			await restored;
			markLiveTurnVerificationStep("LiveKit signaling recovered");
		}
		assert.deepEqual(
			await page.evaluate(() => window.mics.map((d) => d.stream.active)),
			[false, true],
		);
		const readLiveTurnSnapshot = () =>
			post(page, "rehearsals/entry", { key: entry.rehearsalId });
		const fixtureEndToOutputMs = [];
		for (let turn = 1; turn <= turns; turn++) {
			const label = turns > 1 ? `turn ${turn}: ` : "";
			await page.evaluate(() => window.speak());
			markLiveTurnVerificationStep(label + "fixture injected");
			await page.waitForFunction(() =>
				window.times.some((t) => t > window.end),
			);
			markLiveTurnVerificationStep(label + "reply playing");
			const times = await page.evaluate(() => ({
				avatarDpr: Array.from(document.querySelectorAll("canvas"))
					.filter((c) => c.clientHeight > 100)
					.map((c) => c.width / c.clientWidth),
				startToOutputMs: Math.round(window.times[0] - window.start),
				fixtureEndToOutputMs: Math.round(
					window.times.find((t) => t > window.end) - window.end,
				),
			}));
			fixtureEndToOutputMs.push(times.fixtureEndToOutputMs);
			console.log(
				turn === 1
					? times
					: { turn, fixtureEndToOutputMs: times.fixtureEndToOutputMs },
			);
			// The Agent stores each turn once its item completes. Waiting for the
			// stored reply replaces a fixed pause before the next turn, mute and
			// finalization. Count replies: a split Student turn adds a message.
			const replyPersistenceDeadline = Date.now() + 45000;
			while (countLiveTurnReplies(await readLiveTurnSnapshot()) < 1 + turn) {
				if (Date.now() > replyPersistenceDeadline)
					throw Error("Reply turn was not persisted within 45 s");
				await wait(500);
			}
			markLiveTurnVerificationStep(label + "reply persisted");
			if (turn < turns)
				await page.waitForFunction(
					() => performance.now() - window.lastOutput > 1200,
					undefined,
					{ timeout: 45000 },
				);
		}
		if (turns > 1) {
			const sorted = fixtureEndToOutputMs.toSorted((a, b) => a - b);
			console.log(
				JSON.stringify({
					turns,
					fixtureEndToOutputMs: {
						min: sorted[0],
						median: sorted[Math.floor(sorted.length / 2)],
						max: sorted.at(-1),
						perTurn: fixtureEndToOutputMs,
					},
				}),
			);
		}
		// Each click flips the mute intent at once; wait for the label and pressed
		// state so every toggle lands, ending unmuted after an even count.
		for (let toggle = 0; toggle < 6; toggle++) {
			const muting = toggle % 2 === 0;
			await page
				.getByRole("button", {
					name: muting ? "Desativar microfone" : "Ativar microfone",
					exact: true,
				})
				.click();
			await page
				.getByRole("button", {
					name: muting ? "Ativar microfone" : "Desativar microfone",
					exact: true,
					pressed: !muting,
				})
				.waitFor();
		}
		assert.deepEqual(
			await page.evaluate(() => window.mics.map((d) => d.stream.active)),
			[false, true],
			"Mute toggles must keep the single live capture",
		);
		markLiveTurnVerificationStep("mute toggled");
		await page.getByRole("tab", { name: /^Atividades/ }).click();
		await page
			.getByRole("tab", { name: /^Atividades/, selected: true })
			.waitFor();
		markLiveTurnVerificationStep("activities opened");
		const deliveryPaths = [];
		page.on("request", (request) => {
			const path = new URL(request.url()).pathname;
			if (
				request.method() === "POST" &&
				/\/(activity-responses|finalization)$/.test(path)
			) {
				deliveryPaths.push(path);
			}
		});
		const answerField = page.locator("textarea[data-activity-answer]");
		await answerField.fill(LIVE_TURN_ACTIVITY_ANSWER.value);
		await answerField.blur();
		await page
			.getByRole("button", { name: "Finalizar prática", exact: true })
			.click();
		// Finalizing while conversing asks in an in-app dialog, not window.confirm.
		const conversationEndConfirmation = page
			.getByRole("alertdialog")
			.filter({ hasText: "Encerrar a conversa e finalizar?" });
		await conversationEndConfirmation.waitFor();
		assert.deepEqual(
			deliveryPaths,
			[],
			"Editing and opening confirmation must stay local",
		);
		assert.deepEqual(
			(await readLiveTurnSnapshot()).activityResponses,
			[],
			"Drafts must not reach Evidence",
		);
		markLiveTurnVerificationStep("finalization confirmation open");
		const finalization = page.waitForResponse(
			(response) =>
				response.request().method() === "POST" &&
				response.url().endsWith("/finalization"),
		);
		await conversationEndConfirmation
			.getByRole("button", { name: "Enviar e finalizar", exact: true })
			.click();
		assert.equal(
			(await finalization).status(),
			200,
			"Finalization must succeed",
		);
		assert.deepEqual(deliveryPaths, [
			`/api/rehearsals/${entry.rehearsalId}/finalization`,
		]);
		markLiveTurnVerificationStep("finalized");
		await page.waitForFunction(() =>
			window.mics.every((d) => !d.stream.active),
		);
		assert.equal(
			await page.evaluate(() => window.mics.length),
			2,
			"Finalization must not open another capture",
		);
		markLiveTurnVerificationStep("inputs released");
		const snapshot = await readLiveTurnSnapshot();
		assert.equal(
			snapshot.workspace.rehearsal.lifecycleState,
			"completed",
			"Rehearsal must be completed",
		);
		assert.ok(
			snapshot.workspace.rehearsal.completedAt,
			"Completed Rehearsal must record its completion time",
		);
		assert.equal(
			snapshot.readOnlyReason,
			"completed",
			"Completed Rehearsal must be read-only",
		);
		const splitStudentTurns = assertLiveTurnTranscript(snapshot);
		console.log(JSON.stringify({ studentTurns: turns, splitStudentTurns }));
		const answers = await page.request.get(
			origin + "/api/rehearsals/" + entry.rehearsalId + "/activity-responses",
		);
		assert.equal(answers.status(), 200, "Activity Responses must be readable");
		const expectedActivityResponses = [
			{
				activityId: snapshot.workspace.activities[0].id,
				answer: LIVE_TURN_ACTIVITY_ANSWER,
			},
		];
		for (const responses of [await answers.json(), snapshot.activityResponses])
			assert.deepEqual(
				responses.map(({ activityId, answer }) => ({ activityId, answer })),
				expectedActivityResponses,
				"Exactly the submitted Activity Response must persist",
			);
		console.log(
			"Finalized with ordered messages, the exact Activity Response and no live input tracks",
		);
	} finally {
		await browser.close();
	}
})().catch((e) => {
	console.error(
		"Failed after step " +
			JSON.stringify(liveTurnVerificationStep) +
			": " +
			e.message.split("\n")[0],
	);
	process.exitCode = 1;
});
