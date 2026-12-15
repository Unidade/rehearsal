// Isolated Chromium run with real service calls. See docs/deployment.md.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
const fixture = readFileSync(
	"apps/web/scripts/fixtures/avatar-lipsync-fish-pt-br.mp3",
).toString("base64");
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
			conversationDurationSeconds: 600,
		});
		const entry = await post(page, "rehearsals/entry", {
			key: draft.invitationCode,
		});
		page.on("pageerror", (e) => console.log("page error", e.name));
		page.on("console", (msg) => {
			if (!msg.text().startsWith('{"event":"live_agent"')) return;
			const {
				stage,
				elapsedMs,
				durationMs,
				slowFrames,
				avatarFrames,
				meanJitterBufferMs,
			} = JSON.parse(msg.text());
			console.log(
				JSON.stringify({
					stage,
					elapsedMs,
					durationMs,
					slowFrames,
					avatarFrames,
					meanJitterBufferMs,
				}),
			);
		});
		await page.addInitScript(
			({ fixture, deny }) => {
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
				const connect = AudioNode.prototype.connect;
				AudioNode.prototype.connect = function (node, ...args) {
					if (
						node instanceof AudioDestinationNode &&
						this instanceof GainNode
					) {
						const meter = this.context.createAnalyser();
						connect.call(this, meter);
						const buf = new Float32Array(meter.fftSize);
						let last = -Infinity;
						setInterval(() => {
							meter.getFloatTimeDomainData(buf);
							if (buf.some((v) => Math.abs(v) > 0.01)) {
								const t = performance.now();
								if (t - last > 600) window.times.push(t);
								last = t;
							}
						}, 10);
					}
					return connect.call(this, node, ...args);
				};
			},
			{ fixture, deny },
		);
		await page.goto(origin + "/student/rehearsal/" + entry.rehearsalId);
		const wait = (ms) => page.waitForTimeout(ms);
		const start = page.getByText("Iniciar prática", { exact: true }).first();
		await start.waitFor();
		await wait(3500);
		await page.evaluate(() => (window.start = performance.now()));
		await start.click();
		if (deny) {
			await page
				.getByText(/Verifique a conexão e a permissão/)
				.first()
				.waitFor({ timeout: 45000 });
			assert.equal(await page.evaluate(() => window.mics.length), 0);
			console.log("Microphone denied and feedback shown");
			await page.evaluate(() => {
				window.permissionRestored = true;
			});
			await page
				.getByRole("button", { name: "Tentar novamente" })
				.first()
				.click();
			await page
				.getByText("Ao vivo", { exact: true })
				.first()
				.waitFor({ timeout: 45000 });
			assert.deepEqual(
				await page.evaluate(() => window.mics.map((d) => d.stream.active)),
				[true],
			);
			console.log("Explicit retry recovered in the same document");
			return;
		}
		await page
			.getByText("Ao vivo", { exact: true })
			.first()
			.waitFor({ timeout: 45000 });
		await page.waitForFunction(() => window.times.length > 0);
		await wait(5500);
		assert.deepEqual(
			await page.evaluate(() => window.mics.map((d) => d.stream.active)),
			[false, true],
		);
		await page.evaluate(() => window.speak());
		await page.waitForFunction(() => window.times.some((t) => t > window.end));
		const times = await page.evaluate(() => ({
			avatarDpr: Array.from(document.querySelectorAll("canvas"))
				.filter((c) => c.clientHeight > 100)
				.map((c) => c.width / c.clientWidth),
			startToOutputMs: Math.round(window.times[0] - window.start),
			fixtureEndToOutputMs: Math.round(
				window.times.find((t) => t > window.end) - window.end,
			),
		}));
		console.log(times);
		await wait(12000);
		const button = page.getByRole("button", {
			name: /^(Ativar|Desativar) microfone$/,
		});
		for (let i = 0; i < 6; i++) await button.click();
		assert.equal(await page.evaluate(() => window.mics.length), 2);
		await page.getByRole("button", { name: "Atividades" }).first().click();
		await page.getByPlaceholder("Sua resposta…").fill("Resumo de teste");
		await page.getByText("Salvar rascunho", { exact: true }).click();
		page.once("dialog", (dialog) => dialog.accept());
		await page.getByText("Finalizar prática", { exact: true }).click();
		await page.waitForFunction(() =>
			window.mics.every((d) => !d.stream.active),
		);
		const snapshot = await post(page, "rehearsals/entry", {
			key: entry.rehearsalId,
		});
		assert.equal(snapshot.workspace.rehearsal.lifecycleState, "completed");
		assert.deepEqual(
			snapshot.messages.map((m) => m.role),
			["assistant", "user", "assistant"],
		);
		const answers = await page.request.get(
			origin + "/api/rehearsals/" + entry.rehearsalId + "/activity-responses",
		);
		assert.equal((await answers.json()).length, 1);
		console.log(
			"Finalized with ordered messages, one Activity Response and no live input tracks",
		);
	} finally {
		await browser.close();
	}
})().catch((e) => {
	console.error(e.message.split("\n")[0]);
	process.exitCode = 1;
});
