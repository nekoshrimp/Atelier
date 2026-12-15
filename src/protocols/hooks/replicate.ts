import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseReplicateHttpError(
  status: number,
  headers: Headers,
  rawText: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const msgRaw = errMeta?.message || errMeta?.title || ''
  const msgDetail = msgRaw ? `：${msgRaw.slice(0, 320)}` : ''
  const msgHint = errMeta?.message ? `：${errMeta.message.slice(0, 240)}` : ''

  if (status === 401 || status === 403) {
    return new ApiError(
      'auth',
      status === 403
        ? tr(
            `Replicate 权限拒绝（HTTP 403）：请检查账号权限或私有模型/Deployment 访问授权${msgHint}`,
            `Replicate access forbidden (HTTP 403): check token scope or private model/deployment permissions${msgHint}`,
          )
        : tr(
            `Replicate 鉴权失败（HTTP 401）：请检查 REPLICATE_API_TOKEN（Bearer r8_...）是否有效${msgHint}`,
            `Replicate authentication failed (HTTP 401): please verify your REPLICATE_API_TOKEN (Bearer r8_...)${msgHint}`,
          ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 402) {
    return new ApiError(
      'api',
      tr(
        `Replicate 账户余额不足或尚未绑定付款方式（HTTP 402），请在 replicate.com/account/billing 充值后重试${msgHint}`,
        `Replicate insufficient credit or billing not set up (HTTP 402). Top up at replicate.com/account/billing${msgHint}`,
      ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 400) {
    return new ApiError(
      'configuration',
      tr(
        `Replicate 请求格式错误（HTTP 400）：上传 /v1/files 必须使用字段名 content，或检查请求体 JSON / 参数格式${msgDetail}`,
        `Replicate bad request (HTTP 400): /v1/files requires multipart field "content"; verify JSON body and parameters${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `Replicate 模型已下架/不存在、预测已过期，或对 is_official: false 社区模型误调了免版本端点（HTTP 404）：如 google/imagen-* 与 openai/gpt-image-1* 均已下架，非官方模型须走 POST /v1/predictions + 64 位 version hash${msgDetail}`,
        `Replicate resource not found (HTTP 404): model may be removed (google/imagen-*, openai/gpt-image-1*), prediction expired, or an is_official: false model was called without POST /v1/predictions + 64-char version hash${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 413) {
    return new ApiError(
      'reference',
      tr(
        `Replicate 请求体过大（HTTP 413）：内联 Data URI 建议 ≤ 256 KB（Riverflow 2.5 总请求体 ≤ 4.5 MB），请改用 POST /v1/files（上限 100 MB）上传或压缩参考图${msgDetail}`,
        `Replicate payload too large (HTTP 413): keep inline Data URIs <= 256 KB (Riverflow 2.5 total body <= 4.5 MB) or upload via POST /v1/files (max 100 MB)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 422) {
    return new ApiError(
      'configuration',
      tr(
        `Replicate 模型入参严格校验失败（HTTP 422）：input 不允许未声明字段（Additional property）、缺必填项或枚举/类型越界（如 flux-3.1 bounding_boxes 须为 JSON 字符串、riverflow 须传 instruction 而非 prompt、hidream speed_mode 须原样带 Emoji）${msgDetail}`,
        `Replicate strict OpenAPI input validation failed (HTTP 422): check Additional property, required fields, types, and enums (e.g. flux-3.1 bounding_boxes string, riverflow instruction, hidream emoji speed_mode)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429) {
    const retryAfter = headers.get('retry-after')?.trim()
    const retryHint = retryAfter
      ? tr(`，建议 ${retryAfter}s 后重试`, `, retry after ${retryAfter}s`)
      : ''
    return new ApiError(
      'api',
      tr(
        `Replicate 触发速率限制（HTTP 429${retryHint}）：常规账号创建预测 600 req/min；未绑卡或余额 < $20 的低余额账号会触发动态节流（约 6 req/min）${msgDetail}`,
        `Replicate rate limit throttled (HTTP 429${retryHint}): standard accounts allow 600 req/min; unbilled or < $20 low-credit accounts are dynamically throttled (~6 req/min)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

export function extractReplicateImages(raw: unknown): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()
  if (typeof r.output === 'string') {
    push(r.output)
  } else if (Array.isArray(r.output)) {
    for (const item of r.output as unknown[]) {
      if (typeof item === 'string') push(item)
      else if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>
        if (typeof o.url === 'string') push(o.url)
        else if (typeof o.image === 'string') push(o.image)
      }
    }
  } else if (r.output && typeof r.output === 'object') {
    const outObj = r.output as Record<string, unknown>
    if (typeof outObj.image_url === 'string') push(outObj.image_url)
    if (typeof outObj.image === 'string') push(outObj.image)
    if (typeof outObj.url === 'string') push(outObj.url)
    if (Array.isArray(outObj.images)) {
      for (const img of outObj.images as unknown[]) {
        if (typeof img === 'string') push(img)
        else if (img && typeof img === 'object') {
          const o = img as Record<string, unknown>
          if (typeof o.url === 'string') push(o.url)
        }
      }
    }
  }
  return images
}

export const replicateHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseReplicateHttpError(status, headers, rawText),
  extractImages: extractReplicateImages,
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
    return done()
  },
}
