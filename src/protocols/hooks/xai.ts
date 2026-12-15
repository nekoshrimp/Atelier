import { tr } from '@/lib/i18n'
import { isXaiUsRegionalUrl } from '../endpoints'
import { ApiError, type RequestHooks } from '../http'
import { extractDataArrayImages, parseStandardErrorEnvelope } from './helpers'
import {
  createResponsesSseParser,
  extractOpenAiRevisedPrompt,
  extractResponsesOutputImages,
} from './openai'

export function parseXaiHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  url: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const msgRaw = errMeta?.message || errMeta?.code || ''
  const msgDetail = msgRaw ? `：${msgRaw.slice(0, 280)}` : ''
  const msgHint = errMeta?.message ? `：${errMeta.message.slice(0, 240)}` : ''
  const combined = `${errMeta?.code || ''} ${errMeta?.message || ''} ${rawText}`

  if (status === 401 || status === 403) {
    return new ApiError(
      'auth',
      status === 403
        ? tr(
            `xAI 权限拒绝或团队配额受限（HTTP 403）：请检查 XAI_API_KEY 权限与团队配额${msgHint}`,
            `xAI access denied or team quota restricted (HTTP 403): check XAI_API_KEY permissions and team quota${msgHint}`,
          )
        : tr(
            `xAI 鉴权失败（HTTP 401）：请检查 XAI_API_KEY 是否有效${msgHint}`,
            `xAI authentication failed (HTTP 401): please verify your XAI_API_KEY${msgHint}`,
          ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 400) {
    // 08 §8.5.3：官方 debugging.md 将部分格式非法的错误 API Key 亦归入 400
    if (
      /(?:invalid|incorrect|malformed|missing)[\s_-]*api[\s_-]*key|api[\s_-]*key[\s\S]{0,40}(?:invalid|incorrect|malformed)|unauthenticated/i.test(
        combined,
      )
    ) {
      return new ApiError(
        'auth',
        tr(
          `xAI API Key 格式非法或无效（HTTP 400）：请检查 XAI_API_KEY${msgDetail}`,
          `xAI API Key invalid or malformed (HTTP 400): please check your XAI_API_KEY${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    if (
      /(?:moderation|content[\s_-]*policy|safety|usage[\s_-]*guideline|violat)/i.test(combined)
    ) {
      return new ApiError(
        'api',
        tr(
          `xAI 前置内容策略审核拦截（HTTP 400）${msgDetail}`,
          `xAI pre-generation content moderation blocked request (HTTP 400)${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    return new ApiError(
      'configuration',
      tr(
        `xAI 请求参数或约束校验失败（HTTP 400）：请核对是否误传 size/style、在 1.0 上误传 quality 或 quality="high"、同传 image 与 images、upload_urls 长度不等于 n，或 ZDR 模式下误用 storage_options/file_id${msgDetail}`,
        `xAI parameter or constraint error (HTTP 400): check unsupported size/style, quality on 1.0 or quality="high", image/images mutex, upload_urls.length !== n, or ZDR restrictions on storage_options/file_id${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404) {
    if (isXaiUsRegionalUrl(url)) {
      return new ApiError(
        'configuration',
        tr(
          `xAI 美国区域端点 us.api.x.ai 当前仅服务文本模型（grok-4.7 / 4.6），不提供图像生成与编辑 API（HTTP 404），请切换至全球端点 https://api.x.ai/v1${msgDetail}`,
          `xAI US regional endpoint us.api.x.ai is text-only (grok-4.7 / 4.6) and does not serve image APIs (HTTP 404). Switch to https://api.x.ai/v1${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    if (/\/images\/[^/?#]+$/i.test(url) && !/\/images\/(?:generations|edits)$/i.test(url)) {
      return new ApiError(
        'api',
        tr(
          `xAI 延迟生图任务不存在或已超过 24 小时保留期（HTTP 404）${msgDetail}`,
          `xAI deferred image request_id not found or expired past 24-hour retention (HTTP 404)${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    return new ApiError(
      'configuration',
      tr(
        `xAI 目标端点或模型不存在（HTTP 404）${msgDetail}`,
        `xAI endpoint or model not found (HTTP 404)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 415) {
    return new ApiError(
      'configuration',
      tr(
        `xAI 接口拒绝媒体类型（HTTP 415）：必须使用 Content-Type: application/json，/v1/images/edits 不支持 multipart/form-data${msgDetail}`,
        `xAI unsupported media type (HTTP 415): Content-Type: application/json is required; /v1/images/edits does not accept multipart/form-data${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 422) {
    return new ApiError(
      'configuration',
      tr(
        `xAI 请求字段格式或类型结构无法解析（HTTP 422）${msgDetail}`,
        `xAI unprocessable request entity (HTTP 422): check field types and JSON structure${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429) {
    const retryAfter = headers.get('retry-after')?.trim()
    const retryHint = retryAfter
      ? tr(`，建议 ${retryAfter}s 后退避重试`, `, retry after ${retryAfter}s`)
      : ''
    return new ApiError(
      'api',
      tr(
        `xAI 图像端点触发速率限制（HTTP 429${retryHint}）：图像模型默认固定 6 RPS（消费额自动升档仅适用于文本与语音，提额需联系 sales@x.ai 或改用 Batch API）${msgDetail}`,
        `xAI image rate limit exceeded (HTTP 429${retryHint}): image endpoints default to fixed 6 RPS (auto spend tiering applies to text/voice only; contact sales@x.ai or use Batch API)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 500 || status === 502 || status === 503) {
    return new ApiError(
      'api',
      tr(
        `xAI 服务端或网关瞬时故障/过载（HTTP ${status}），可带指数退避安全重试${msgDetail}`,
        `xAI transient server or gateway error (HTTP ${status}); safe to retry with exponential backoff${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

export const xaiHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) => parseXaiHttpError(status, headers, rawText, url),
  createSseParser: createResponsesSseParser,
  extractImages: (raw, requestedFormat) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return []
    // 08 §8.1 & §8.5.1：严格过滤 respect_moderation === false 的拦截项
    const fromData = extractDataArrayImages(r, requestedFormat, true)
    if (fromData.length) return fromData
    return extractResponsesOutputImages(raw, requestedFormat)
  },
  extractRevisedPrompt: extractOpenAiRevisedPrompt,
}
