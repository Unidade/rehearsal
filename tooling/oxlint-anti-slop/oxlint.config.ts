import { defineConfig } from "oxlint";

import { antiSlopOxlintConfig } from "./oxlint-anti-slop-config.ts";
import { eslintRecommendedOxlintConfig } from "./eslint-recommended-oxlint-config.ts";

export default defineConfig({
	extends: [eslintRecommendedOxlintConfig, antiSlopOxlintConfig],
});
