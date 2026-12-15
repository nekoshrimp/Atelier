/**
 * Recraft (V4.1 / V4 / V4 Vector / V4 Styles / V4.1 Flash V2 / V3 / V2 / 工具端点) 的扁平参数片段。
 */
export interface RecraftParams {
  ratio?: string
  size?: string
  n?: number
  outputFormat?: string
  style?: string
  /** 兼容旧记录的 Recraft 子画风字段（2026 原生 API 已废弃，仅 Replicate V3 合并使用） */
  substyle?: string
  styleId?: string
  styleMatch?: string
  /** 参考图用途 / 原生操作端点：''(默认改图) | 'style_ref' | 'outpaint' | 'replace_background' | 'generate_background' | 'variate' | 'erase_region' | 'vectorize' | 'remove_background' | 'crisp_upscale' | 'creative_upscale' | 'enhance' */
  recraftRefMode?: string
  paletteColors?: string
  bgColor?: string
  /** 12 §12.3.2 OpenAPI 级直出超分：'' | 'upscale4mp' | 'upscale16mp' */
  recraftUpscale?: string
  /** 12 §12.3.5 仅 V3：controls.artistic_level (0–5 整数) */
  recraftArtisticLevel?: number | null
  /** 12 §12.3.5 仅 V3：controls.no_text */
  recraftNoText?: boolean | null
  /** 12 §12.3.5 仅 V3：text_layout JSON 数组字符串（单词、禁止空格和小写 a–z、4 顶点归一化 bbox） */
  recraftTextLayout?: string
  /** 12 §12.3.6 ③ 仅 V3 outpaint：四边扩展像素 "left,right,top,bottom"（与 size 互斥，每边 0–4096） */
  recraftOutpaintExpand?: string
  /** 12 §12.3.6 ③ 仅 V3 outpaint：zoom_out_percentage，范围 [0, 100) */
  recraftZoomOutPercentage?: number | null
  /** 12 §12.3.7 ⑧ vectorize：'' | 'v1' | 'v1_pro' */
  recraftVectorizeVersion?: string
  /** 12 §12.3.7 ⑧ vectorize：'' | 'hierarchical' | 'cut_out' */
  recraftShapeStacking?: string
  /** 12 §12.3.7 ⑫ enhance：'' | 'moderate' | 'subtle' */
  recraftRefinement?: string
  zdr?: boolean | null
  strength?: number | null
  seed?: number | null
  negativePrompt?: string
  responseFormat?: string
  extraOptions?: string
}
