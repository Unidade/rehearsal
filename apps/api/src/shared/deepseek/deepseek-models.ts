/**
 * The DeepSeek models this deployment calls, owned by the API: typed replies
 * and prompt authoring call them directly, and live speech pipelines name one
 * in their recorded setup.
 *
 * Both ids are served by DeepSeek with thinking disabled. `deepseek-flash` is
 * the default because the model is most of a spoken turn's latency budget;
 * `deepseek-v4-pro` remains available where reply quality matters more than
 * the pause before it.
 */
export const DEEPSEEK_MODEL = {
  FLASH: 'deepseek-flash',
  V4_PRO: 'deepseek-v4-pro',
} as const

export type DeepSeekModel = typeof DEEPSEEK_MODEL[keyof typeof DEEPSEEK_MODEL]

/** The model every Stakeholder reply uses, typed or spoken. */
export const STAKEHOLDER_DEEPSEEK_MODEL: DeepSeekModel = DEEPSEEK_MODEL.FLASH
