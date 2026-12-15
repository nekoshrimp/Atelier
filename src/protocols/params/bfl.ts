/**
 * Black Forest Labs FLUX (3.1 / 3 / 3 Klein / 2 Pro/Max/Flex/Klein / Kontext / 1.1 / 1.0 / Tools / LoRA) 的扁平参数片段。
 */
export interface BflParams {
  ratio?: string
  resolution?: string
  size?: string
  n?: number
  outputFormat?: string
  raw?: boolean | null
  safetyTolerance?: number | null
  bflMode?: string
  bflGrounding?: string
  /** BFL LoRA / Finetuned 端点挂载 ID（如 my-lora 或 org-id/lora-name）与融合权重强度 (0.0-2.0) */
  bflFinetuneId?: string
  bflFinetuneStrength?: number | null
  /** BFL FLUX Erase 边缘膨胀像素 (0-25，默认 10) */
  bflDilatePixels?: number | null
  /** BFL FLUX Outpainting 参考图画布偏移 ("x,y"，允许负整数) 与越界自动裁剪开关 */
  bflOutpaintOffset?: string
  bflAutoCrop?: boolean | null
  /** BFL FLUX.1 Expand 四边扩展像素 ("top,right,bottom,left" 或 "top=256,bottom=256"，0-2048) */
  bflExpandPadding?: string
  imagePromptStrength?: number | null
  promptExtend?: boolean | null
  steps?: number | null
  guidanceScale?: number | null
  seed?: number | null
  extraOptions?: string
}
