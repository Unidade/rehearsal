import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const threeDirectory = resolve(dirname(require.resolve("three")), "..");
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const avatarDirectory = resolve(
	fileURLToPath(
		new URL("../../api/public/rehearsal/avatars/", import.meta.url),
	),
);
const originalDirectory = resolve(
	fileURLToPath(new URL("../../api/asset-sources/avatars/", import.meta.url)),
);
const animationDirectory = resolve(
	fileURLToPath(new URL("../public/animations/", import.meta.url)),
);
const mimeTypes = {
	".html": "text/html",
	".mjs": "text/javascript",
	".js": "text/javascript",
	".glb": "model/gltf-binary",
	".fbx": "application/octet-stream",
	".mp3": "audio/mpeg",
	".json": "application/json",
};

/** Local inspection tool; serves an allowlist of code, model assets and speech fixtures. */
export function createAvatarVisemePreviewServer() {
	return createServer(async (request, response) => {
		try {
			const pathname = decodeURIComponent(
				new URL(request.url, "http://localhost").pathname,
			);
			if (
				[
					"/lipsync/lipsync.js",
					"/lipsync/visemes.js",
					"/lipsync/avatar-presence.js",
				].includes(pathname)
			) {
				const name = pathname.split("/").at(-1).replace(/\.js$/, "");
				const source = await readFile(
					resolve(scriptDirectory, `../src/lib/${name}.ts`),
					"utf8",
				);
				response.setHeader("Content-Type", "text/javascript");
				response.setHeader("Cache-Control", "no-store");
				response.end(
					stripTypeScriptTypes(source).replace(
						'"./visemes"',
						'"/lipsync/visemes.js"',
					),
				);
				return;
			}
			if (pathname === "/favicon.ico") {
				response.writeHead(204).end();
				return;
			}
			if (pathname === "/manifest.json") {
				const files = (await readdir(avatarDirectory))
					.filter((file) => file.endsWith("-visemes.glb"))
					.sort();
				response.setHeader("Content-Type", "application/json");
				response.end(JSON.stringify(files));
				return;
			}
			const routes = [
				["/three/", threeDirectory],
				["/avatars/", avatarDirectory],
				["/originals/", originalDirectory],
				["/animations/", animationDirectory],
				["/audio/", resolve(scriptDirectory, "../public/audios")],
				["/speech/", resolve(scriptDirectory, "fixtures")],
			];
			let filename;
			if (pathname === "/")
				filename = resolve(scriptDirectory, "avatar-viseme-preview.html");
			else if (pathname === "/preview.mjs")
				filename = resolve(scriptDirectory, "avatar-viseme-preview.mjs");
			else {
				const route = routes.find(([prefix]) => pathname.startsWith(prefix));
				if (route) {
					filename = resolve(route[1], pathname.slice(route[0].length));
					if (!filename.startsWith(route[1] + sep)) filename = undefined;
				}
			}
			if (!filename || !mimeTypes[extname(filename)]) {
				response.writeHead(404).end();
				return;
			}
			response.setHeader("Content-Type", mimeTypes[extname(filename)]);
			response.setHeader("Cache-Control", "no-store");
			response.end(await readFile(filename));
		} catch (error) {
			response
				.writeHead(error.code === "ENOENT" ? 404 : 500)
				.end(String(error.message));
		}
	});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const server = createAvatarVisemePreviewServer();
	server.listen(5186, "127.0.0.1", () =>
		console.log("Avatar viseme preview: http://127.0.0.1:5186"),
	);
}
