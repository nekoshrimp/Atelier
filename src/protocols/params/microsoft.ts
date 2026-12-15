/**
 * Microsoft Foundry / MAI-Image 专属扁平参数片段（对应 13-microsoft-mai.md）。
 * 所有字段均平铺在顶层 GenerationParams 中，保持单层 JSON 零嵌套存储。
 */
export interface MicrosoftMaiParams {
  ratio?: string
  resolution?: string
  size?: string
  n?: number
  outputFormat?: string
  background?: string
  /** 13 §13.3.2：auto_aspect_ratio（开启后覆盖/忽略 width & height；官方实测 2.6 易塌缩为 1536×1536 导致 2.25× 成本） */
  autoAspectRatio?: boolean | null
  /** 13 §13.3.2：web_grounding（联网实时网页检索增强，全球商用附加 $0.014 / 次） */
  groundingSearch?: boolean | null
  extraOptions?: string
}
