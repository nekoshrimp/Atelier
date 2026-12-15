/**
 * Google Gemini (Nano Banana 3 / 3.1 Flash / 3 Pro / 2.5 Flash)、Imagen (3 / 4 / Upscale / Capability / Recontext) 与 Virtual Try-On 的扁平参数片段。
 */
export interface GeminiParams {
  ratio?: string
  resolution?: string
  size?: string
  n?: number
  outputFormat?: string
  background?: string
  outputCompression?: number | null
  personGeneration?: string
  prominentPeople?: string
  mediaResolution?: string
  thinkingLevel?: string
  includeThoughts?: boolean | null
  imageTask?: string
  groundingSearch?: boolean | null
  imageSearch?: boolean | null
  imagenEditMode?: string
  enhanceInputImage?: boolean | null
  watermark?: boolean | null
  promptExtend?: boolean | null
  steps?: number | null
  guidanceScale?: number | null
  seed?: number | null
  negativePrompt?: string
  streamOutput?: boolean | null
  extraOptions?: string
}
