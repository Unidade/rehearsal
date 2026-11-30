import { fileURLToPath } from "node:url";
import type { OxlintConfig } from "oxlint";

/**
 * The anti-slop plugin with every rule enabled, for each workspace package's
 * oxlint config to spread. The plugin is addressed by absolute path because
 * oxlint resolves a relative specifier against the config that names it, and
 * that config lives in the consuming package, not here.
 */
export const antiSlopOxlintConfig: OxlintConfig = {
	jsPlugins: [
		{
			name: "anti-slop",
			specifier: fileURLToPath(new URL("./index.ts", import.meta.url)),
		},
	],
	rules: {
		"anti-slop/no-chained-type-assertions": "error",
		"anti-slop/no-conditional-empty-object-spread": "error",
		"anti-slop/no-known-value-widening": "error",
		"anti-slop/no-object-parameters": "error",
		"anti-slop/no-runtime-typeof": "error",
		"anti-slop/no-shape-in-symbol-names": "error",
		"anti-slop/no-unknown-parameters": "error",
		"anti-slop/no-unknown-type-aliases": "error",
		"anti-slop/no-unsafe-dictionary-type": "error",
		"anti-slop/no-widen-then-assert": "error",
	},
};
