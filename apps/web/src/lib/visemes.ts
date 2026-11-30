/**
 * The Oculus viseme set. This is exactly the morph-target list our Ready
 * Player Me models export (verified on avatar1.glb and
 * avatar2highquality-oc.glb — they carry these 15 shapes and nothing else, no
 * ARKit blendshapes).
 *
 * Lives in its own module for the renderer, audio driver, and inspection tool.
 */
export const VISEMES = {
	sil: "viseme_sil",
	PP: "viseme_PP",
	FF: "viseme_FF",
	TH: "viseme_TH",
	DD: "viseme_DD",
	kk: "viseme_kk",
	CH: "viseme_CH",
	SS: "viseme_SS",
	nn: "viseme_nn",
	RR: "viseme_RR",
	aa: "viseme_aa",
	E: "viseme_E",
	I: "viseme_I",
	O: "viseme_O",
	U: "viseme_U",
} as const;

export type VisemeValue = (typeof VISEMES)[keyof typeof VISEMES];
