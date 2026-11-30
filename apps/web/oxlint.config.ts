import { defineConfig } from "oxlint";

import { antiSlopOxlintConfig } from "../../tooling/oxlint-anti-slop/oxlint-anti-slop-config.ts";
import { eslintRecommendedOxlintConfig } from "../../tooling/oxlint-anti-slop/eslint-recommended-oxlint-config.ts";

export default defineConfig({
	extends: [eslintRecommendedOxlintConfig, antiSlopOxlintConfig],
});
