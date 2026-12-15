import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks, type SseEventParser, type SseProgressEvent } from '../http'
import {
  createRevisedPromptCollector,
  extractDataArrayImages,
  extractSsePartialImage,
  notifySseEvent,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseSeedreamHttpError(
  status: number,
  _headers: Headers,
  rawText: string,
  _url: string,
  strictMode = true,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const arkCode = errMeta?.code || ''
  const msgHint = errMeta?.message ? `：${errMeta.message.slice(0, 220)}` : ''

  if (
    status === 401 &&
    (arkCode === 'InvalidAccountStatus' ||
      (strictMode && (!arkCode || arkCode === 'AuthenticationError')))
  ) {
    return new ApiError(
      'auth',
      arkCode === 'InvalidAccountStatus'
        ? tr(
            `火山方舟 / BytePlus 账户状态异常（HTTP 401 · InvalidAccountStatus）：请检查账号实名/状态或更换有效 API Key${msgHint}`,
            `Volcengine Ark / BytePlus invalid account status (HTTP 401 · InvalidAccountStatus): verify account status or API Key${msgHint}`,
          )
        : tr(
            `火山方舟 / BytePlus 鉴权失败（HTTP 401 · ${arkCode || 'AuthenticationError'}）：请核对 API Key 是否有效且未跨区混用（中国区 volces.com、海外 ap-southeast 与 eu-west 的 Key 严格隔离）${msgHint}`,
            `Volcengine Ark / BytePlus authentication failed (HTTP 401 · ${arkCode || 'AuthenticationError'}): verify API Key and region isolation (CN volces.com vs BytePlus ap-southeast / eu-west)${msgHint}`,
          ),
      rawText.slice(0, 1200),
    )
  }

  if (status === 403) {
    if (
      arkCode === 'AccountOverdueError' ||
      arkCode === 'OperationDenied.ServiceOverdue' ||
      arkCode === 'OperationDenied.ServiceNotOpen'
    ) {
      return new ApiError(
        'auth',
        arkCode === 'OperationDenied.ServiceNotOpen'
          ? tr(
              `火山方舟 / BytePlus 模型服务未开通（HTTP 403 · OperationDenied.ServiceNotOpen）：请先在控制台激活方舟/ModelArk 服务与目标模型${msgHint}`,
              `Volcengine Ark / BytePlus service not activated (HTTP 403 · OperationDenied.ServiceNotOpen): enable the service/model in console first${msgHint}`,
            )
          : tr(
              `火山方舟 / BytePlus 账户欠费停服（HTTP 403 · ${arkCode}）：请充值结清账单后重试${msgHint}`,
              `Volcengine Ark / BytePlus account overdue (HTTP 403 · ${arkCode}): settle billing balance before retrying${msgHint}`,
            ),
        rawText.slice(0, 1200),
      )
    }
  }

  if (!errMeta) return null
  const isArkSensitive =
    /(?:InputText|InputImage|OutputImage)SensitiveContentDetected/i.test(arkCode) ||
    (strictMode && /RiskDetection/i.test(arkCode))
  const isArkSpecificCode =
    arkCode === 'InvalidSubscription' ||
    arkCode === 'InvalidImageURL.EmptyURL' ||
    arkCode === 'InvalidImageURL.InvalidFormat' ||
    isArkSensitive ||
    arkCode === 'ModelNotOpen' ||
    arkCode === 'InvalidEndpointOrModel.NotFound' ||
    arkCode === 'InvalidEndpointOrModel.ModelIDAccessDisabled' ||
    arkCode === 'ModelAccountIpmRateLimitExceeded' ||
    arkCode === 'QuotaExceeded.AgentPlanQuotaExceeded' ||
    arkCode === 'SetLimitExceeded' ||
    (strictMode &&
      (arkCode === 'InvalidParameter' ||
        arkCode === 'InvalidParameter.UnsupportedParameter' ||
        arkCode === 'MissingParameter' ||
        arkCode === 'UnsupportedModel' ||
        arkCode === 'PathNotFound' ||
        arkCode === 'RequestCanceled' ||
        arkCode === 'InternalServiceError'))

  if (!isArkSpecificCode) return null

  const msgDetail = errMeta.message ? `：${errMeta.message.slice(0, 280)}` : ''
  const paramHint = errMeta.param ? ` [param=${errMeta.param}]` : ''
  if (arkCode === 'InvalidSubscription') {
    return new ApiError(
      'auth',
      tr(
        `火山方舟 / BytePlus 订阅套餐校验失败（HTTP ${status} · InvalidSubscription）：调用 /api/plan/v3 须开通生效中的 Agent Plan 并使用套餐专属 API Key（不可混用普通按量 Key）${msgDetail}`,
        `Volcengine Ark / BytePlus subscription invalid (HTTP ${status} · InvalidSubscription): /api/plan/v3 requires an active Agent Plan and its dedicated API Key${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (arkCode === 'InvalidImageURL.EmptyURL' || arkCode === 'InvalidImageURL.InvalidFormat') {
    return new ApiError(
      'reference',
      tr(
        `火山方舟 / BytePlus 参考图地址或格式无效（HTTP ${status} · ${arkCode}）：请确认参考图公网可达、格式受支持且 Base64 Data URI 的图像格式后缀必须全部小写（如 data:image/png;base64,...）${msgDetail}`,
        `Volcengine Ark / BytePlus invalid reference image (HTTP ${status} · ${arkCode}): verify image reachability/format and ensure Base64 Data URI image format is lowercase (e.g. data:image/png;base64,...)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (isArkSensitive) {
    return new ApiError(
      'api',
      tr(
        `火山方舟 / BytePlus 内容安全护栏拦截（HTTP ${status} · ${arkCode}）${msgDetail}`,
        `Volcengine Ark / BytePlus content safety filter triggered (HTTP ${status} · ${arkCode})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (
    arkCode === 'ModelNotOpen' ||
    arkCode === 'InvalidEndpointOrModel.NotFound' ||
    arkCode === 'InvalidEndpointOrModel.ModelIDAccessDisabled' ||
    arkCode === 'UnsupportedModel' ||
    arkCode === 'PathNotFound'
  ) {
    return new ApiError(
      'configuration',
      arkCode === 'PathNotFound'
        ? tr(
            `火山方舟 / BytePlus 路径不存在（HTTP ${status} · PathNotFound）：方舟无 /images/edits 端点，图生图与编辑均统一 POST /api/v3/images/generations（或 /api/plan/v3/images/generations）${msgDetail}`,
            `Volcengine Ark / BytePlus path not found (HTTP ${status} · PathNotFound): Ark has no /images/edits endpoint; send edits to POST /api/v3/images/generations (or /api/plan/v3/images/generations)${msgDetail}`,
          )
        : arkCode === 'UnsupportedModel'
          ? tr(
              `火山方舟 / BytePlus 订阅通道不支持该模型（HTTP ${status} · UnsupportedModel）：/api/plan/v3 仅支持无日期后缀订阅别名，纯代码套餐 /api/coding/v3 不支持任何生图模型${msgDetail}`,
              `Volcengine Ark / BytePlus unsupported model for plan channel (HTTP ${status} · UnsupportedModel): /api/plan/v3 accepts dateless aliases only; /api/coding/v3 does not support image models${msgDetail}`,
            )
          : tr(
              `火山方舟 / BytePlus 模型或接入点不可用（HTTP ${status} · ${arkCode}）：请确认已在控制台开通模型、未调用已关停 EOS 型号，且采用 AK/SK 鉴权时须传接入点 ep-... 而非 Model ID${msgDetail}`,
              `Volcengine Ark / BytePlus model or endpoint unavailable (HTTP ${status} · ${arkCode}): verify model activation, non-EOS model ID, and use ep-... endpoint ID when using AK/SK auth${msgDetail}`,
            ),
      rawText.slice(0, 2000),
    )
  }
  if (
    arkCode === 'ModelAccountIpmRateLimitExceeded' ||
    arkCode === 'QuotaExceeded.AgentPlanQuotaExceeded' ||
    arkCode === 'SetLimitExceeded'
  ) {
    return new ApiError(
      'api',
      arkCode === 'QuotaExceeded.AgentPlanQuotaExceeded'
        ? tr(
            `火山方舟 / BytePlus Agent Plan 订阅配额已耗尽（HTTP 429 · QuotaExceeded.AgentPlanQuotaExceeded）${msgDetail}`,
            `Volcengine Ark / BytePlus Agent Plan quota exhausted (HTTP 429 · QuotaExceeded.AgentPlanQuotaExceeded)${msgDetail}`,
          )
        : arkCode === 'SetLimitExceeded'
          ? tr(
              `触发火山方舟控制台用量上限/安心体验模式限制（HTTP 429 · SetLimitExceeded），请在控制台调高限额后重试${msgDetail}`,
              `Volcengine Ark console usage limit / safe-experience cap reached (HTTP 429 · SetLimitExceeded)${msgDetail}`,
            )
          : tr(
              `火山方舟 / BytePlus 每分钟出图数 (IPM) 超限（HTTP 429 · ModelAccountIpmRateLimitExceeded）：Seedream 5.5 默认限流 50 IPM（拆层按 max_images 全额预扣，未提额账户单次传 51–100 必报 429）${msgDetail}`,
              `Volcengine Ark / BytePlus IPM rate limit exceeded (HTTP 429 · ModelAccountIpmRateLimitExceeded): Seedream 5.5 defaults to 50 IPM (layer decomposition pre-deducts max_images; values 51-100 require a quota increase)${msgDetail}`,
            ),
      rawText.slice(0, 2000),
    )
  }
  if (arkCode === 'RequestCanceled' || status === 499) {
    return new ApiError(
      'timeout',
      tr(
        `火山方舟 / BytePlus 请求在完成前被客户端或网关断开（HTTP ${status} · RequestCanceled）：多图层拆解 + OCR 常需 60–180s+，建议将超时调至 ≥ 300s${msgDetail}`,
        `Volcengine Ark / BytePlus request canceled before completion (HTTP ${status} · RequestCanceled): layer decomposition + OCR can take 60-180s+; set timeout >= 300s${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (arkCode === 'InternalServiceError') {
    return new ApiError(
      'api',
      tr(
        `火山方舟 / BytePlus 服务端内部异常（HTTP ${status} · InternalServiceError），请指数退避重试${msgDetail}`,
        `Volcengine Ark / BytePlus internal service error (HTTP ${status} · InternalServiceError); retry with exponential backoff${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return new ApiError(
    'configuration',
    tr(
      `火山方舟 / BytePlus 参数校验失败（HTTP ${status} · ${arkCode}${paramHint}）：请核对模型像素区间、拆层禁传 background、5.5/5.0-pro/flash 禁传 stream/sequential 及禁透传 OpenAI n/quality/style${msgDetail}`,
      `Volcengine Ark / BytePlus parameter error (HTTP ${status} · ${arkCode}${paramHint}): check pixel bounds, no background in decomposition, no stream/sequential on 5.5/5.0-pro/flash, and no OpenAI n/quality/style${msgDetail}`,
    ),
    rawText.slice(0, 2000),
  )
}

/** 火山方舟 / BytePlus Seedream 组图 SSE 状态机 */
export function createSeedreamSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let completedResponse: unknown = null
  const completedItems: Record<string, unknown>[] = []
  const arkSucceeded: { idx: number; item: Record<string, unknown> }[] = []
  const arkFailed: Record<string, unknown>[] = []
  let arkModel = ''
  let arkCreated: number | null = null
  let arkUsage: Record<string, unknown> | null = null
  const arkPartials = new Map<number, Record<string, unknown>>()
  let lastError: unknown = null

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (evtType === 'image_generation.completed' || evtType === 'image_edit.completed') {
        if (typeof evt.model === 'string' && evt.model) arkModel = evt.model
        if (typeof evt.created === 'number') arkCreated = evt.created
        if (evt.usage && typeof evt.usage === 'object' && !Array.isArray(evt.usage)) {
          arkUsage = evt.usage as Record<string, unknown>
        }
        if (Array.isArray(evt.data) && evt.data.length > 0) {
          completedResponse = evt
        } else if (typeof evt.b64_json === 'string' || typeof evt.url === 'string') {
          completedItems.push(evt)
        }
        notifySseEvent(onSseEvent, evtType, evt)
        return true
      }
      if (evtType === 'image_generation.failed' || evtType === 'image_edit.failed') {
        lastError = evt.error || evt
        notifySseEvent(onSseEvent, evtType, evt)
        return true
      }
      if (evtType === 'image_generation.partial_succeeded') {
        if (typeof evt.model === 'string' && evt.model) arkModel = evt.model
        if (typeof evt.created === 'number') arkCreated = evt.created
        if (typeof evt.url === 'string' || typeof evt.b64_json === 'string') {
          const idx =
            typeof evt.image_index === 'number'
              ? evt.image_index
              : typeof evt.index === 'number'
                ? evt.index
                : arkSucceeded.length
          arkSucceeded.push({ idx, item: evt })
          notifySseEvent(onSseEvent, evtType, evt, extractSsePartialImage(evt))
        }
        return false
      }
      if (
        evtType === 'image_generation.partial_image' ||
        evtType === 'image_edit.partial_image'
      ) {
        if (typeof evt.url === 'string' || typeof evt.b64_json === 'string') {
          const idx =
            typeof evt.partial_image_index === 'number'
              ? evt.partial_image_index
              : typeof evt.index === 'number'
                ? evt.index
                : arkPartials.size
          arkPartials.set(idx, evt)
          notifySseEvent(onSseEvent, evtType, evt, extractSsePartialImage(evt))
        }
        return false
      }
      if (evtType === 'image_generation.partial_failed') {
        if (typeof evt.model === 'string' && evt.model) arkModel = evt.model
        if (typeof evt.created === 'number') arkCreated = evt.created
        arkFailed.push(evt)
        lastError = evt.error || evt
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        lastError = evt.error || evt
        notifySseEvent(onSseEvent, evtType || 'error', evt)
        return true
      }
      notifySseEvent(onSseEvent, evtType, evt)
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (completedResponse) return completedResponse
      if (completedItems.length > 0) return { data: completedItems }
      if (arkSucceeded.length > 0) {
        return {
          ...(arkModel ? { model: arkModel } : {}),
          ...(arkCreated != null ? { created: arkCreated } : {}),
          data: arkSucceeded.sort((a, b) => a.idx - b.idx).map((x) => x.item),
          ...(arkUsage ? { usage: arkUsage } : {}),
          ...(arkFailed.length > 0 ? { partial_errors: arkFailed } : {}),
          ...(lastError ? { partial_error: lastError } : {}),
        }
      }
      if (arkFailed.length > 0) {
        return {
          ...(arkModel ? { model: arkModel } : {}),
          ...(arkCreated != null ? { created: arkCreated } : {}),
          data: [],
          partial_errors: arkFailed,
          ...(arkUsage ? { usage: arkUsage } : {}),
          ...(lastError ? { error: lastError } : {}),
        }
      }
      if (arkPartials.size > 0) {
        return {
          data: [...arkPartials.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item),
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

export const seedreamHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) =>
    parseSeedreamHttpError(status, headers, rawText, url, true),
  createSseParser: createSeedreamSseParser,
  extractImages: (raw, requestedFormat) => {
    const r = raw as Record<string, unknown> | null | undefined
    return r && typeof r === 'object' ? extractDataArrayImages(r, requestedFormat, false) : []
  },
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
    if (Array.isArray(r.data)) {
      for (const item of r.data as Record<string, unknown>[]) {
        push(item?.revised_prompt)
      }
    }
    return done()
  },
}
