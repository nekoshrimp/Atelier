/**
 * xAI Grok Imagine (2.0 / 1.0 / 2-image) 与 Grok Responses 工具的扁平参数片段。
 */
export interface XaiParams {
  ratio?: string
  resolution?: string
  quality?: string
  n?: number
  outputFormat?: string
  /** xAI 延迟异步生成轮询（deferred: true） */
  xaiDeferred?: boolean | null
  responsesAction?: string
  streamOutput?: boolean | null
  safetyIdentifier?: string
  responseFormat?: string
  extraOptions?: string
}
