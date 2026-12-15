/**
 * OpenAI GPT Image (1 / 1.5 / 2 / 2.5 / 2.6)、DALL·E (2 / 3) 与 Responses 图像工具的扁平参数片段。
 */
export interface OpenAiParams {
  ratio?: string
  resolution?: string
  size?: string
  quality?: string
  n?: number
  outputFormat?: string
  background?: string
  moderation?: string
  inputFidelity?: string
  outputCompression?: number | null
  style?: string
  complexity?: string
  frameCount?: number | null
  frameDurationMs?: number | null
  /** GPT Image 2.6 编辑时将涂抹层作为透明标注指引 (markup) 还是传统镂空重绘蒙版 (mask) */
  editMaskMode?: string
  /** GPT Image 2.5 / 2.6 内置提示词自动改写（与 markup、svg 互斥） */
  promptRewriter?: boolean | null
  /** GPT Image 2.6 SVG 矢量作者模型与推理强度 */
  svgModel?: string
  svgReasoningEffort?: string
  /** OpenAI Responses API 主控对话模型、工具内生图模型、动作、异步后台模式与流式渐进预览帧数（0-3） */
  responsesHostModel?: string
  responsesToolModel?: string
  responsesAction?: string
  responsesBackground?: boolean | null
  partialImages?: number | null
  /** OpenAI 端用户安全追踪标识（<=128 字符，取代已废弃的 user 参数） */
  safetyIdentifier?: string
  streamOutput?: boolean | null
  responseFormat?: string
  extraOptions?: string
}
