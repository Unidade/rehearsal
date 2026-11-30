import { defineConfig } from "oxlint";

import { eslintRecommendedOxlintConfig } from "../../tooling/oxlint-anti-slop/eslint-recommended-oxlint-config.ts";

export default defineConfig({ extends: [eslintRecommendedOxlintConfig] });
