/** What one avatar scene tells its owner; nothing else leaves the scene. */
export type AvatarSceneReports = {
	onReadinessChange: (ready: boolean) => void;
	onAssetError: (message: string) => void;
};

/**
 * Binds a scene's reports to the visual configuration that produced them.
 * A load or error from a configuration the scene has since replaced is
 * dropped, so it can neither mark the replacement ready nor fail it.
 */
export function bindAvatarSceneReports(
	sceneKey: string,
	readCurrentSceneKey: () => string,
	reports: AvatarSceneReports,
): AvatarSceneReports {
	return {
		onReadinessChange(ready) {
			if (readCurrentSceneKey() === sceneKey) reports.onReadinessChange(ready);
		},
		onAssetError(message) {
			if (readCurrentSceneKey() === sceneKey) reports.onAssetError(message);
		},
	};
}

export function createAvatarSceneKey(
	modelPath: string,
	backgroundImage: string,
) {
	return `${modelPath}|${backgroundImage}`;
}
