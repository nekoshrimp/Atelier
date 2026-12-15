/**
 * 火山方舟 / BytePlus Seedream (3.0 / 4.0 / 4.5 / 5.0 Lite / Flash / Pro / 5.5) 的扁平参数片段。
 */
export interface SeedreamParams {
  ratio?: string
  resolution?: string
  size?: string
  n?: number
  outputFormat?: string
  background?: string
  imageTask?: string
  watermark?: boolean | null
  optimizePromptMode?: string
  sequentialMode?: string
  maxImages?: number | null
  /** 火山方舟 Seedream 5.5 图层拆解内置文字识别 OCR（text_recognition） */
  textRecognition?: boolean | null
  streamOutput?: boolean | null
  groundingSearch?: boolean | null
  guidanceScale?: number | null
  seed?: number | null
  responseFormat?: string
  extraOptions?: string
}
