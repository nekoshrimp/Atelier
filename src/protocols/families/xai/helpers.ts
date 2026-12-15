import { isPlainObject } from '../../shared'

export const GROK_IMAGINE_10_RATIOS = [
  'auto',
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '2:1',
  '1:2',
  '19.5:9',
  '9:19.5',
  '20:9',
  '9:20',
]

export const GROK_IMAGINE_20_RATIOS = [...GROK_IMAGINE_10_RATIOS, '21:9', '5:2']

export const XAI_TICKS_PER_USD = 10_000_000_000

export function convertXaiTicksToUsd(ticks: number): number {
  if (!Number.isFinite(ticks)) return 0
  return ticks / XAI_TICKS_PER_USD
}

/**
 * 08 §8.3.2：生成 xAI 多图参考编辑提示词中的 0 起始图像引用标签（`<IMAGE_0>` .. `<IMAGE_4>`）。
 */
export function formatXaiImageRefTag(index: number): string {
  const clamped = Math.max(0, Math.min(4, Math.floor(Number.isFinite(index) ? index : 0)))
  return `<IMAGE_${clamped}>`
}

export interface XaiFileOutputMeta {
  index: number
  fileId: string | null
  filename: string | null
  expiresAt: number | null
  publicUrl: string | null
  publicUrlExpiresAt: number | null
  publicUrlError: string | null
  storageError: string | null
}

export interface XaiResponsesToolCallMeta {
  id: string | null
  kind: 'generate' | 'edit' | 'unknown'
  status: string | null
  prompt: string | null
}

export interface XaiMetadataSummary {
  requestId: string | null
  status: string | null
  costInUsdTicks: number | null
  costUsd: number | null
  usage: {
    inputTokens: number | null
    outputTokens: number | null
    totalTokens: number | null
    cachedTokens: number | null
    inputImageTokens: number | null
    inputTextTokens: number | null
    outputImageTokens: number | null
    outputTextTokens: number | null
    reasoningTokens: number | null
    imageGenerationCalls: number | null
  } | null
  moderatedCount: number
  files: XaiFileOutputMeta[]
  toolCalls: XaiResponsesToolCallMeta[]
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * 08 §8.1 / §8.3.3 / §8.5.1 / §8.5.2：提取 xAI 图像与 Responses 响应元数据
 * （cost_in_usd_ticks 费用换算、Token 明细、image_generation_calls 计数、
 * Files API file_output/storage_error、respect_moderation 拦截统计、ig_/ie_ 工具调用项）。
 */
export function extractXaiMetadataSummary(raw: unknown): XaiMetadataSummary {
  if (!isPlainObject(raw)) {
    return {
      requestId: null,
      status: null,
      costInUsdTicks: null,
      costUsd: null,
      usage: null,
      moderatedCount: 0,
      files: [],
      toolCalls: [],
    }
  }

  const requestId = typeof raw.request_id === 'string' && raw.request_id.trim() ? raw.request_id.trim() : null
  const status = typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : null

  const usageObj = isPlainObject(raw.usage) ? raw.usage : null
  const costInUsdTicks = asFiniteNumber(usageObj?.cost_in_usd_ticks)
  const costUsd = costInUsdTicks != null ? convertXaiTicksToUsd(costInUsdTicks) : null

  let usage: XaiMetadataSummary['usage'] = null
  if (usageObj) {
    const inDetails = isPlainObject(usageObj.input_tokens_details) ? usageObj.input_tokens_details : null
    const outDetails = isPlainObject(usageObj.output_tokens_details) ? usageObj.output_tokens_details : null
    const toolDetails = isPlainObject(usageObj.server_side_tool_usage_details)
      ? usageObj.server_side_tool_usage_details
      : null
    usage = {
      inputTokens: asFiniteNumber(usageObj.input_tokens),
      outputTokens: asFiniteNumber(usageObj.output_tokens),
      totalTokens: asFiniteNumber(usageObj.total_tokens),
      cachedTokens: asFiniteNumber(inDetails?.cached_tokens),
      inputImageTokens: asFiniteNumber(inDetails?.image_tokens),
      inputTextTokens: asFiniteNumber(inDetails?.text_tokens),
      outputImageTokens: asFiniteNumber(outDetails?.image_tokens),
      outputTextTokens: asFiniteNumber(outDetails?.text_tokens),
      reasoningTokens: asFiniteNumber(outDetails?.reasoning_tokens),
      imageGenerationCalls: asFiniteNumber(toolDetails?.image_generation_calls),
    }
  }

  let moderatedCount = 0
  const files: XaiFileOutputMeta[] = []
  if (Array.isArray(raw.data)) {
    raw.data.forEach((entry, index) => {
      if (!isPlainObject(entry)) return
      if (entry.respect_moderation === false) moderatedCount += 1
      const fileOut = isPlainObject(entry.file_output) ? entry.file_output : null
      const storageErr =
        typeof entry.storage_error === 'string' && entry.storage_error.trim()
          ? entry.storage_error.trim()
          : null
      if (fileOut || storageErr) {
        files.push({
          index,
          fileId: typeof fileOut?.file_id === 'string' ? fileOut.file_id : null,
          filename: typeof fileOut?.filename === 'string' ? fileOut.filename : null,
          expiresAt: asFiniteNumber(fileOut?.expires_at),
          publicUrl: typeof fileOut?.public_url === 'string' ? fileOut.public_url : null,
          publicUrlExpiresAt: asFiniteNumber(fileOut?.public_url_expires_at),
          publicUrlError:
            typeof fileOut?.public_url_error === 'string' && fileOut.public_url_error.trim()
              ? fileOut.public_url_error.trim()
              : null,
          storageError: storageErr,
        })
      }
    })
  }

  const toolCalls: XaiResponsesToolCallMeta[] = []
  if (Array.isArray(raw.output)) {
    for (const item of raw.output) {
      if (!isPlainObject(item) || item.type !== 'image_generation_call') continue
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : null
      const kind: XaiResponsesToolCallMeta['kind'] = id?.startsWith('ie_')
        ? 'edit'
        : id?.startsWith('ig_')
          ? 'generate'
          : 'unknown'
      toolCalls.push({
        id,
        kind,
        status: typeof item.status === 'string' ? item.status : null,
        prompt: typeof item.prompt === 'string' ? item.prompt : null,
      })
    }
  }

  return {
    requestId,
    status,
    costInUsdTicks,
    costUsd,
    usage,
    moderatedCount,
    files,
    toolCalls,
  }
}

