import { describe, expect, it, vi } from "vitest";
import {
	bindAvatarSceneReports,
	createAvatarSceneKey,
} from "./avatar-scene-reports";

describe("avatar scene reports", () => {
	it("forwards reports from the configuration the scene still shows", () => {
		const reports = { onReadinessChange: vi.fn(), onAssetError: vi.fn() };
		const sceneKey = createAvatarSceneKey("/a.glb", "/office.png");
		const bound = bindAvatarSceneReports(sceneKey, () => sceneKey, reports);
		bound.onReadinessChange(true);
		bound.onAssetError("broken");
		expect(reports.onReadinessChange).toHaveBeenCalledWith(true);
		expect(reports.onAssetError).toHaveBeenCalledWith("broken");
	});

	it("drops a stale load or failure after the scene was given new assets", () => {
		const reports = { onReadinessChange: vi.fn(), onAssetError: vi.fn() };
		let currentSceneKey = createAvatarSceneKey("/a.glb", "/office.png");
		const staleBound = bindAvatarSceneReports(
			currentSceneKey,
			() => currentSceneKey,
			reports,
		);
		currentSceneKey = createAvatarSceneKey("/b.glb", "/office.png");
		staleBound.onReadinessChange(true);
		staleBound.onAssetError("old model failed");
		expect(reports.onReadinessChange).not.toHaveBeenCalled();
		expect(reports.onAssetError).not.toHaveBeenCalled();
	});
});
