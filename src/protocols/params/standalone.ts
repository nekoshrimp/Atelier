/**
 * 独立多渠道生态模型（Ideogram / MiniMax / 混元 / 智谱 / Riverflow / Bria / Krea / Kling / Runway / 开源 Diffusion 等）
 * 与未适配模型原始 JSON 覆盖的扁平参数片段。
 */
export interface StandaloneParams {
  ratio?: string
  resolution?: string
  size?: string
  quality?: string
  n?: number
  outputFormat?: string
  background?: string
  style?: string
  renderingSpeed?: string
  disableSafetyChecker?: boolean | null
  steps?: number | null
  guidanceScale?: number | null
  strength?: number | null
  seed?: number | null
  negativePrompt?: string
  watermark?: boolean | null
  promptExtend?: boolean | null
  thinkingLevel?: string
  sequentialMode?: string
  maxImages?: number | null
  klingSkill?: string
  klingLength?: string
  bflFinetuneId?: string
  bflFinetuneStrength?: number | null
  bflExpandPadding?: string
  raw?: boolean | null
  safetyTolerance?: number | null
  responseFormat?: string
  extraOptions?: string
}
