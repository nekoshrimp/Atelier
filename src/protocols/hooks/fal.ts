import { imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseFalHttpError(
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
            `fal.ai 权限拒绝或账户受限（HTTP 403）：请检查 API Key 权限预设（推荐 API Preset 含 models:requests:submit/read/cancel）、Allowed models 白名单或账户余额${msgHint}`,
            `fal.ai access forbidden (HTTP 403): check API Key preset (API preset with models:requests:submit/read/cancel), Allowed models allowlist, or account balance${msgHint}`,
          )
        : tr(
            `fal.ai 鉴权失败（HTTP 401）：必须使用 Authorization: Key $FAL_KEY（非 Bearer），请检查密钥是否有效或过期${msgHint}`,
            `fal.ai authentication failed (HTTP 401): Authorization: Key $FAL_KEY (not Bearer) is required; verify your key${msgHint}`,
          ),
      rawText.slice(0, 1200),
    )
  }

  const falHeaderErrorType = headers.get('x-fal-error-type')?.trim() || ''
  const falErrorType = falHeaderErrorType || errMeta?.errorType || ''
  const falTimeoutType = headers.get('x-fal-request-timeout-type')?.trim() || ''
  const falNeedsRetry = headers.get('x-fal-needs-retry')?.trim() || ''
  const falRetryType = headers.get('x-fal-needs-retry-type')?.trim() || ''
  const errTypeTag = falErrorType ? ` · ${falErrorType}` : ''

  if (status === 400) {
    return new ApiError(
      'configuration',
      tr(
        `fal.ai 请求格式错误或状态不满足（HTTP 400${errTypeTag}）：如超时头非法、任务未 COMPLETED 就拉取结果或取消已完成任务${msgDetail}`,
        `fal.ai bad request (HTTP 400${errTypeTag}): check header format, or ensure queue job is COMPLETED before fetching result${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `fal.ai 端点不存在/已下架，或队列结果缓存已过期（≥10KB 缓存仅 ~6 分钟，或 request_id 不属当前账号，HTTP 404）${msgDetail}`,
        `fal.ai endpoint not found/deprecated, or queue result cache expired (~6 min for >=10KB payloads) / cross-account NOT_FOUND (HTTP 404)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 405) {
    return new ApiError(
      'configuration',
      tr(
        `fal.ai 方法不允许（HTTP 405）：队列 Status/Result/Cancel 路径必须仅保留前两段 {owner}/{app}（剥离 Subpath）且 GET 轮询严禁携带请求体${msgDetail}`,
        `fal.ai method not allowed (HTTP 405): queue status/result/cancel URL must strip subpath after {owner}/{app} and GET requests must have an empty body${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 413) {
    return new ApiError(
      'reference',
      tr(
        `fal.ai 单次请求体超过 64 MiB 网关上限（HTTP 413）：请改用 fal CDN v3 上传接口（rest.fal.ai/storage/upload/initiate）或压缩参考图${msgDetail}`,
        `fal.ai payload exceeded 64 MiB limit (HTTP 413): upload reference images via fal CDN v3 (rest.fal.ai/storage/upload/initiate) or reduce image size${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 422) {
    const entries = errMeta?.falDetailEntries || []
    const policyEntry = entries.find((e) => e.type === 'content_policy_violation')
    if (policyEntry) {
      const cats = policyEntry.categories.length
        ? ` (${policyEntry.categories.join(', ')})`
        : errMeta?.moderationCategories.length
          ? ` (${errMeta.moderationCategories.join(', ')})`
          : ''
      return new ApiError(
        'api',
        tr(
          `fal.ai 内容安全审核拦截（HTTP 422 · content_policy_violation${cats}）${msgDetail}`,
          `fal.ai content policy violation (HTTP 422 · content_policy_violation${cats})${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    const machineTypes = [...new Set(entries.map((e) => e.type).filter(Boolean))]
    const fieldNames = [...new Set(entries.map((e) => e.field).filter(Boolean))]
    const typeTag = machineTypes.length > 0 ? ` · ${machineTypes.join('/')}` : ''
    const fieldTag = fieldNames.length > 0 ? ` [${fieldNames.join(', ')}]` : ''
    return new ApiError(
      'configuration',
      tr(
        `fal.ai 模型入参校验失败（HTTP 422${typeTag}${fieldTag}）：请核对字段名、枚举大小写、步数上限及参考图键名${msgDetail}`,
        `fal.ai model validation error (HTTP 422${typeTag}${fieldTag}): check field names, enum casing, step caps, and reference image key${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429) {
    const isConcurrency =
      errMeta?.type === 'concurrent_requests_limit' ||
      falRetryType === 'concurrent_requests_limit'
    if (isConcurrency) {
      const scope =
        errMeta?.falConcurrencyAccountWide === true
          ? tr('账号级全局并发上限', 'account-wide concurrency limit')
          : errMeta?.falConcurrencyAccountWide === false
            ? tr('单端点并发上限', 'per-endpoint concurrency limit')
            : tr('并发上限', 'concurrency limit')
      const limText =
        errMeta?.falConcurrencyLimit != null ? ` (${errMeta.falConcurrencyLimit})` : ''
      return new ApiError(
        'api',
        tr(
          `fal.ai 同步接口触发${scope}${limText}（HTTP 429 · concurrent_requests_limit，不计费）：建议切换至 queue.fal.run 队列模式自动排队缓冲${msgDetail}`,
          `fal.ai sync ${scope}${limText} reached (HTTP 429 · concurrent_requests_limit, not billed): switch to queue.fal.run for automatic queuing${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    return new ApiError(
      'api',
      tr(
        `fal.ai 触发并发或队列深度限流（HTTP 429${falNeedsRetry === '1' ? ' · 可重试' : ''}，如 fal_max_queue_length 熔断）${msgDetail}`,
        `fal.ai rate or max-queue-length limit exceeded (HTTP 429${falNeedsRetry === '1' ? ', retryable' : ''})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 499) {
    return new ApiError(
      'api',
      tr(
        `fal.ai 任务已取消或客户端提前断连（HTTP 499${errTypeTag || ' · client_cancelled'}）${msgDetail}`,
        `fal.ai request cancelled or client disconnected (HTTP 499${errTypeTag || ' · client_cancelled'})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 504) {
    const isStartup = falErrorType === 'startup_timeout' || falTimeoutType === 'user'
    return new ApiError(
      'timeout',
      isStartup
        ? tr(
            `fal.ai 队列启动超时（HTTP 504 · startup_timeout，未计费）：超过 X-Fal-Request-Start-Timeout 截止时间仍未分配到 Runner，请适当放宽超时后重试${msgDetail}`,
            `fal.ai startup timeout (HTTP 504 · startup_timeout, not billed): exceeded X-Fal-Request-Start-Timeout before runner execution${msgDetail}`,
          )
        : tr(
            `fal.ai 单次推理执行超时（HTTP 504${errTypeTag || ' · request_timeout'}，永不计费），请改用 queue.fal.run 异步队列${msgDetail}`,
            `fal.ai inference execution timed out (HTTP 504${errTypeTag || ' · request_timeout'}, never billed); use queue.fal.run${msgDetail}`,
          ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 500 || status === 502 || status === 503) {
    const detailTypes = (errMeta?.falDetailEntries || []).map((e) => e.type).filter(Boolean)
    const subTag = falErrorType || detailTypes[0] || ''
    return new ApiError(
      'api',
      tr(
        `fal.ai Runner 或基础设施临时故障（HTTP ${status}${subTag ? ` · ${subTag}` : ''}，5xx 永不计费${falNeedsRetry === '1' ? '，可安全重试' : ''}）${msgDetail}`,
        `fal.ai transient runner/infrastructure error (HTTP ${status}${subTag ? ` · ${subTag}` : ''}, never billed${falNeedsRetry === '1' ? ', safe to retry' : ''})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

export function extractFalImages(raw: unknown, outputFormat?: string): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()
  const pushFalFile = (item: unknown) => {
    if (typeof item === 'string') {
      push(item)
    } else if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>
      if (typeof o.url === 'string') push(o.url)
      else if (typeof o.b64_json === 'string') {
        const mime = imageMimeType(String(o.content_type || o.mime_type || outputFormat || 'png'))
        push(`data:${mime};base64,${o.b64_json}`, true)
      }
    }
  }
  if (r.svg != null) pushFalFile(r.svg)
  if (r.preview_image != null) pushFalFile(r.preview_image)
  if (Array.isArray(r.images)) {
    for (const img of r.images as unknown[]) pushFalFile(img)
  }
  if (Array.isArray(r.layers)) {
    for (const layer of r.layers as unknown[]) pushFalFile(layer)
  }
  if (typeof r.image_url === 'string') push(r.image_url)
  if (r.image != null) pushFalFile(r.image)
  if (Array.isArray(r.image_layers)) {
    for (const layer of r.image_layers as unknown[]) pushFalFile(layer)
  }
  return images
}

export const falHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseFalHttpError(status, headers, rawText),
  extractImages: extractFalImages,
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
    if (typeof r.actual_prompt === 'string') push(r.actual_prompt)
    if (typeof r.generated_text === 'string') push(r.generated_text)
    if (typeof r.description === 'string') push(r.description)
    return done()
  },
}
