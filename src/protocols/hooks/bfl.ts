import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseBflHttpError(
  status: number,
  headers: Headers,
  rawText: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const msgRaw = errMeta?.message || ''
  const msgDetail = msgRaw ? `：${msgRaw.slice(0, 320)}` : ''
  const msgHint = msgRaw ? `：${msgRaw.slice(0, 240)}` : ''

  if (status === 401 || status === 403) {
    return new ApiError(
      'auth',
      status === 403
        ? tr(
            `BFL 权限拒绝（HTTP 403）：API Key 权限不足或项目无权访问该端点/区域${msgHint}`,
            `BFL access forbidden (HTTP 403): insufficient API key permissions or endpoint/region access${msgHint}`,
          )
        : tr(
            `BFL 鉴权失败（HTTP 401）：请核对 x-key 请求头是否有效（提交与轮询均须带 x-key，下载 result.sample 签名链接严禁带 x-key）${msgHint}`,
            `BFL authentication failed (HTTP 401): verify x-key header (required for submit & polling, must NOT be sent when downloading result.sample)${msgHint}`,
          ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 402) {
    return new ApiError(
      'api',
      tr(
        `BFL 账户 credits 余额不足（HTTP 402，1 credit = $0.01 USD），请在 BFL Dashboard 充值后重试${msgHint}`,
        `Insufficient BFL credits (HTTP 402; 1 credit = $0.01 USD). Top up in the BFL Dashboard before retrying${msgHint}`,
      ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 400) {
    return new ApiError(
      'configuration',
      tr(
        `BFL 请求格式或输入图体积超限（HTTP 400，如 FLUX 3 Image 参考图 > 16MP）${msgDetail}`,
        `BFL bad request or input image limit exceeded (HTTP 400, e.g. FLUX 3 Image reference > 16MP)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `BFL 端点不存在或任务未找到（HTTP 404）：请检查模型路径（注意 flux-pro / canny / depth 已于 2025-10-31 停用），轮询时严禁手动拼接 /v1/get_result，必须直连初始响应返回的 polling_url${msgDetail}`,
        `BFL endpoint or task not found (HTTP 404): verify model path (flux-pro/canny/depth deprecated 2025-10-31) and always poll the returned polling_url directly${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 422) {
    return new ApiError(
      'configuration',
      tr(
        `BFL 参数校验失败（HTTP 422）：请检查未知字段（FLUX 3/3.1 与 Outpainting 设 additionalProperties: false）、safety_tolerance 分代上限（3系≤4 / 2系&Tools≤5 / 1系≤6）、width/height（非 0 且对齐 16/32 倍数）、纯 Base64 要求及蒙版尺寸${msgDetail}`,
        `BFL validation error (HTTP 422): check unknown fields (strict additionalProperties on FLUX 3/3.1 & Outpainting), safety_tolerance generation cap (3.x<=4, 2.x/Tools<=5, 1.x<=6), width/height alignment (never 0), pure Base64 rules, and mask dimensions${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429) {
    const retryAfter = headers.get('retry-after')?.trim()
    const remaining = headers.get('x-ratelimit-remaining')?.trim()
    const limit = headers.get('x-ratelimit-limit')?.trim()
    const limitHint = limit ? ` (limit=${limit}${remaining ? `, remaining=${remaining}` : ''})` : ''
    const retryHint = retryAfter
      ? tr(`，建议 ${retryAfter}s 后退避重试`, `, retry after ${retryAfter}s`)
      : ''
    return new ApiError(
      'api',
      tr(
        `BFL 触发并发或速率限制（HTTP 429${limitHint}${retryHint}）：常规图像端点上限 24 并发、flux-kontext-max 上限 6 并发（POST 429 任务未创建可安全重试；GET polling_url 429 须继续轮询同一地址严禁重发 POST）${msgDetail}`,
        `BFL rate or concurrency limit exceeded (HTTP 429${limitHint}${retryHint}): 24 concurrent active tasks (6 for flux-kontext-max). Safe to retry POST on submit 429; on polling 429 retry the SAME polling_url only${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 500 || status === 503) {
    return new ApiError(
      'api',
      tr(
        `BFL 服务端异常或短暂维护（HTTP ${status}），可确认非终态失败后退避重试${msgDetail}`,
        `BFL server error or maintenance (HTTP ${status}); retry with backoff after confirming non-terminal failure${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

export function extractBflImages(raw: unknown): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()
  const bflResult = r.result as Record<string, unknown> | undefined
  if (typeof bflResult?.sample === 'string') {
    push(bflResult.sample)
  }
  if (Array.isArray(bflResult?.samples)) {
    for (const s of bflResult.samples as unknown[]) {
      if (typeof s === 'string') push(s)
    }
  }
  return images
}

export const bflHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseBflHttpError(status, headers, rawText),
  extractImages: extractBflImages,
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    const bflResult = r.result as Record<string, unknown> | undefined
    if (typeof bflResult?.upsampled_prompt === 'string') push(bflResult.upsampled_prompt)
    return done()
  },
}
