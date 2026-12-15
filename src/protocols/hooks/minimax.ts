import { imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks, type SseEventParser, type SseProgressEvent } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  extractSsePartialImage,
  notifySseEvent,
  tryParseJsonObject,
} from './helpers'

export interface ParsedMiniMaxErrorEnvelope {
  code: number | null
  errorType: string
  httpCode: string
  message: string
  requestId: string
  isLegacyBaseResp: boolean
}

/**
 * 14 §14.4.3：双代 MiniMax 错误信封提取
 * - H3：`{"type":"error","error":{"type":"...","message":"... (2013)","http_code":"400"},"request_id":"..."}`，内部数字码位于 message 末尾圆括号内 `/\((\d+)\)\s*$/`
 * - Legacy / Files / M Plan：`{"base_resp":{"status_code":1004,"status_msg":"..."},"id":"..."}`
 */
export function extractMiniMaxErrorEnvelope(
  rawText: string,
  parsedObj?: Record<string, unknown> | null,
): ParsedMiniMaxErrorEnvelope {
  const parsed = parsedObj ?? tryParseJsonObject(rawText)
  if (!parsed) {
    const codeMatch = /\((\d{4})\)\s*$/.exec(rawText.trim())
    return {
      code: codeMatch ? Number(codeMatch[1]) : null,
      errorType: '',
      httpCode: '',
      message: rawText.trim(),
      requestId: '',
      isLegacyBaseResp: false,
    }
  }

  // Legacy / Files / M Plan `base_resp` 信封
  if (parsed.base_resp && typeof parsed.base_resp === 'object' && !Array.isArray(parsed.base_resp)) {
    const br = parsed.base_resp as Record<string, unknown>
    const statusCode =
      typeof br.status_code === 'number'
        ? br.status_code
        : typeof br.status_code === 'string' && /^\d+$/.test(br.status_code.trim())
          ? Number(br.status_code.trim())
          : null
    const statusMsg = typeof br.status_msg === 'string' ? br.status_msg.trim() : ''
    const traceId =
      typeof parsed.id === 'string' && parsed.id.trim()
        ? parsed.id.trim()
        : typeof parsed.request_id === 'string'
          ? parsed.request_id.trim()
          : ''
    return {
      code: statusCode,
      errorType: '',
      httpCode: '',
      message: statusMsg,
      requestId: traceId,
      isLegacyBaseResp: true,
    }
  }

  // H3 标准错误信封
  const errObj =
    parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error)
      ? (parsed.error as Record<string, unknown>)
      : parsed
  const message =
    typeof errObj.message === 'string'
      ? errObj.message.trim()
      : typeof errObj.status_msg === 'string'
        ? errObj.status_msg.trim()
        : ''
  const errorType = typeof errObj.type === 'string' ? errObj.type.trim() : ''
  const httpCode =
    typeof errObj.http_code === 'string' || typeof errObj.http_code === 'number'
      ? String(errObj.http_code).trim()
      : ''
  const requestId =
    typeof parsed.request_id === 'string' && parsed.request_id.trim()
      ? parsed.request_id.trim()
      : typeof parsed.id === 'string'
        ? parsed.id.trim()
        : ''

  let code: number | null = null
  if (typeof errObj.code === 'number' && Number.isFinite(errObj.code)) {
    code = errObj.code
  } else if (typeof errObj.code === 'string' && /^\d+$/.test(errObj.code.trim())) {
    code = Number(errObj.code.trim())
  } else if (message) {
    const paren = /\((\d+)\)\s*$/.exec(message)
    if (paren) code = Number(paren[1])
  }

  return {
    code,
    errorType,
    httpCode,
    message,
    requestId,
    isLegacyBaseResp: false,
  }
}

/**
 * 14 §14.4.3：按 MiniMax 全量内部错误码生成精准诊断（覆盖 H3 非 200 与 Legacy HTTP 200 业务失败）
 */
export function buildMiniMaxInternalCodeError(
  code: number,
  httpStatus: number,
  message: string,
  rawDetail: string,
  requestId = '',
): ApiError {
  const reqSuffix = requestId ? ` [request_id: ${requestId}]` : ''
  const detailSuffix = message ? `：${message.slice(0, 320)}` : ''
  const statusTag = httpStatus ? `HTTP ${httpStatus} · ` : ''

  // 401 鉴权 / 海内外双站 Key 混用 / GroupId 不匹配
  if (code === 1003 || code === 1004 || code === 1016 || code === 2049) {
    return new ApiError(
      'auth',
      tr(
        `MiniMax 鉴权失败（${statusTag}错误码 ${code}）：API Key 无效、未带 Bearer、或海内外双站 Key 混用（国际站 api.minimax.io 与中国站 api.minimax.cn / api.minimaxi.com 账号与 Key 物理隔离，不可跨站混用）${reqSuffix}${detailSuffix}`,
        `MiniMax authentication failed (${statusTag}code ${code}): invalid API Key, missing Bearer prefix, or cross-region key mismatch (Global api.minimax.io and China api.minimax.cn / api.minimaxi.com are strictly isolated)${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  // 402 余额 / Credits 不足
  if (code === 1008 || code === 2053) {
    return new ApiError(
      'api',
      code === 2053
        ? tr(
            `MiniMax Credits 点数不足（${statusTag}错误码 2053）：请充值 Credits 或切换可用渠道（不可重试）${reqSuffix}${detailSuffix}`,
            `MiniMax insufficient Credits (${statusTag}code 2053): top up Credits or switch channel (do not retry)${reqSuffix}${detailSuffix}`,
          )
        : tr(
            `MiniMax 开放平台账户余额不足（${statusTag}错误码 1008）：请充值或切换备用渠道（不可重试）${reqSuffix}${detailSuffix}`,
            `MiniMax insufficient account balance (${statusTag}code 1008): top up balance or switch channel (do not retry)${reqSuffix}${detailSuffix}`,
          ),
      rawDetail.slice(0, 1500),
    )
  }

  // 402 凭证/套餐类型不匹配（M Plan Go 调 Highspeed / 套餐外模型 / 按量 Key 调订阅接口）
  if (code === 2057 || code === 2061 || code === 2068) {
    return new ApiError(
      'auth',
      code === 2068
        ? tr(
            `MiniMax M Plan 套餐权限不匹配（${statusTag}错误码 2068）：M Plan Go 档不支持 MiniMax-H3-Image-Highspeed，请改用 MiniMax-H3-Image 或升级至 Explore / Build / Scale 档位${reqSuffix}${detailSuffix}`,
            `MiniMax M Plan tier mismatch (${statusTag}code 2068): M Plan Go tier does not support MiniMax-H3-Image-Highspeed. Switch to MiniMax-H3-Image or upgrade to Explore+${reqSuffix}${detailSuffix}`,
          )
        : code === 2057
          ? tr(
              `MiniMax 密钥类型不匹配（${statusTag}错误码 2057）：当前为开放平台按量付费 Key（sk-api-...），无法调用 M Plan / Token Plan 订阅专属接口${reqSuffix}${detailSuffix}`,
              `MiniMax key type mismatch (${statusTag}code 2057): pay-as-you-go API key cannot access M Plan / Token Plan subscription endpoints${reqSuffix}${detailSuffix}`,
            )
          : tr(
              `MiniMax 模型不在当前套餐权限内（${statusTag}错误码 2061）：M Plan 订阅全档位仅支持 H3 系列（不支持 Legacy image-01 / image-01-live），请核对套餐或改用按量付费 Key${reqSuffix}${detailSuffix}`,
              `MiniMax model not covered by current plan (${statusTag}code 2061): M Plan supports H3 models only (not Legacy image-01 / image-01-live)${reqSuffix}${detailSuffix}`,
            ),
      rawDetail.slice(0, 1500),
    )
  }

  // 429 / 402 M Plan 订阅周额度耗尽或动态限流（14.4.3 勘误：图像模型仅受 7 天周额度窗口限制，非 5 小时窗口）
  if (code === 2056 || code === 2062 || code === 2067) {
    return new ApiError(
      'api',
      code === 2062
        ? tr(
            `MiniMax M Plan 触发订阅动态限流（${statusTag}错误码 2062）：请降低并发退避重试（注：生图模型仅消耗 7 天周额度，不受 5 小时窗口限制）${reqSuffix}${detailSuffix}`,
            `MiniMax M Plan dynamic rate limit (${statusTag}code 2062): reduce concurrency and back off (note: image models consume 7-day weekly quota only, not the 5-hour window)${reqSuffix}${detailSuffix}`,
          )
        : tr(
            `MiniMax M Plan 7 天周额度已耗尽（${statusTag}错误码 ${code}）：图像模型仅受 7 天周额度窗口限制（非 5 小时窗口），请等待 weekly_end_time 重置、开启 Credits 自动抵扣或切换按量付费 Key${reqSuffix}${detailSuffix}`,
            `MiniMax M Plan 7-day weekly quota exhausted (${statusTag}code ${code}): image models are bound to the 7-day weekly quota (not the 5-hour window). Wait for weekly_end_time reset, enable Credits, or switch to a pay-as-you-go key${reqSuffix}${detailSuffix}`,
          ),
      rawDetail.slice(0, 1500),
    )
  }

  // 429 IPM / RPM / 突发限流
  if (code === 1002 || code === 1045 || code === 2045) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 触发速率限流（${statusTag}错误码 ${code}）：H3 标准版与 Highspeed 各享独立 1,000 IPM 配额桶（Context-IR 为 200 RPM，Legacy image-01* 为 10 RPM / 60 张每分钟），可指数退避或在双模型配额池间分流${reqSuffix}${detailSuffix}`,
        `MiniMax rate limit exceeded (${statusTag}code ${code}): H3 standard and Highspeed each have independent 1,000 IPM pools (Context-IR 200 RPM, Legacy image-01* 10 RPM / 60 images/min). Back off or balance across models${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  // 429 账号级 TPM / Token 突发增长限流（14.4.3 勘误：非 max_tokens 问题）
  if (code === 1039 || code === 2046) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 触发账号级 TPM / Token 突发速率限流（${statusTag}错误码 ${code}）：请降低并发并指数退避后重发（与 max_tokens 无关）${reqSuffix}${detailSuffix}`,
        `MiniMax account-level TPM / token burst rate limit (${statusTag}code ${code}): reduce concurrency and retry with exponential backoff${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  // 422 输入/输出内容安全拦截
  if (code === 1026 || code === 1046) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 输入内容安全拦截（${statusTag}错误码 ${code}）：提示词、扩写词或输入参考图触发${code === 1046 ? '身份策略' : '内容安全策略'}拒绝（整单不计费，请修改描述或参考图）${reqSuffix}${detailSuffix}`,
        `MiniMax input safety check failed (${statusTag}code ${code}): prompt, expanded prompt, or reference image blocked by ${code === 1046 ? 'identity policy' : 'content safety'} (unbilled; revise prompt or references)${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }
  if (code === 1027) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 输出图片内容安全拦截（${statusTag}错误码 1027）：生成结果未通过安全审查（被拦截张数不计费，请调整描述降低敏感歧义，勿原样盲目重试）${reqSuffix}${detailSuffix}`,
        `MiniMax output image failed content safety check (${statusTag}code 1027; unbilled; adjust prompt rather than blindly retrying)${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  // 400 参数校验 / 空输入 / 非法字符
  if (code === 1042 || code === 2013 || code === 2014) {
    return new ApiError(
      'configuration',
      code === 2014
        ? tr(
            `MiniMax 请求输入为空（${statusTag}错误码 2014）：prompt 去除首尾空白后须包含 1–32,000 个有效字符${reqSuffix}${detailSuffix}`,
            `MiniMax empty input (${statusTag}code 2014): trimmed prompt must contain 1–32,000 characters${reqSuffix}${detailSuffix}`,
          )
        : code === 1042
          ? tr(
              `MiniMax 请求包含过高比例隐形/非法字符（${statusTag}错误码 1042）：请清理提示词中的控制字符后重试${reqSuffix}${detailSuffix}`,
              `MiniMax excessive invisible/invalid characters (${statusTag}code 1042): clean control characters from prompt${reqSuffix}${detailSuffix}`,
            )
          : tr(
              `MiniMax 参数校验失败（${statusTag}错误码 2013）：请检查 size 与 aspect_ratio/area 互斥、disable_prompt_enhanced: true 须传具体画幅、b64_json 与 stream 互斥、Context-IR 仅支持 MiniMax-H3-Image、以及输出像素与比例范围${reqSuffix}${detailSuffix}`,
              `MiniMax invalid parameters (${statusTag}code 2013): verify size vs aspect_ratio/area mutex, explicit framing when disable_prompt_enhanced=true, b64_json vs stream mutex, and Context-IR model restriction${reqSuffix}${detailSuffix}`,
            ),
      rawDetail.slice(0, 2000),
    )
  }

  // 400 / 404 模型不存在或已退役下线
  if (code === 2022 || code === 2069) {
    return new ApiError(
      'configuration',
      code === 2069
        ? tr(
            `MiniMax 模型已退役下线（${statusTag}错误码 2069）：请核对现役生图模型名（MiniMax-H3-Image / MiniMax-H3-Image-Highspeed / image-01 / image-01-live）${reqSuffix}${detailSuffix}`,
            `MiniMax model retired (${statusTag}code 2069): use an active image model ID (MiniMax-H3-Image / MiniMax-H3-Image-Highspeed / image-01 / image-01-live)${reqSuffix}${detailSuffix}`,
          )
        : tr(
            `MiniMax 模型名不存在（${statusTag}错误码 2022）：请核对大小写精确模型名（如 MiniMax-H3-Image、MiniMax-H3-Image-Highspeed、image-01）${reqSuffix}${detailSuffix}`,
            `MiniMax model not found (${statusTag}code 2022): check exact case-sensitive model ID (e.g. MiniMax-H3-Image, MiniMax-H3-Image-Highspeed, image-01)${reqSuffix}${detailSuffix}`,
          ),
      rawDetail.slice(0, 1500),
    )
  }

  // 500 / 504 服务端超时（非幂等防重复扣费警告）
  if (code === 1001 || code === 2066) {
    return new ApiError(
      'timeout',
      tr(
        `MiniMax 服务端处理或 Prompt 改写超时（${statusTag}错误码 ${code}）：请确认客户端超时 >= 600s；因接口非幂等，谨慎重试以免重复扣费${reqSuffix}${detailSuffix}`,
        `MiniMax server processing or prompt expansion timeout (${statusTag}code ${code}): ensure client timeout >= 600s; retry with caution to avoid non-idempotent duplicate billing${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  // 500 服务端内部异常或扩写子服务故障
  if (code === 1000 || code === 1013 || code === 1024 || code === 1033) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 服务端内部异常或扩写子服务故障（${statusTag}错误码 ${code}）：仅在确认未进入长耗时重复计费窗口时小幅退避重试，并留存 request_id 排查${reqSuffix}${detailSuffix}`,
        `MiniMax internal server or prompt-expansion error (${statusTag}code ${code}): only retry cautiously when safe from duplicate billing and record request_id${reqSuffix}${detailSuffix}`,
      ),
      rawDetail.slice(0, 1500),
    )
  }

  return new ApiError(
    httpStatus === 401 || httpStatus === 403
      ? 'auth'
      : httpStatus === 400 || httpStatus === 404
        ? 'configuration'
        : 'api',
    tr(
      `MiniMax 接口返回业务错误（${statusTag}错误码 ${code}）${reqSuffix}${detailSuffix}`,
      `MiniMax returned error (${statusTag}code ${code})${reqSuffix}${detailSuffix}`,
    ),
    rawDetail.slice(0, 2000),
  )
}

/**
 * 14 §14.4.3：MiniMax 专属 HTTP 错误诊断（H3 与 Legacy 统一入口，支持自定义反代域名）
 */
export function parseMiniMaxHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  _url: string,
): ApiError | null {
  const env = extractMiniMaxErrorEnvelope(rawText)
  const reqId = env.requestId || headers.get('x-request-id')?.trim() || ''

  if (env.code !== null && env.code !== 0) {
    return buildMiniMaxInternalCodeError(env.code, status, env.message, rawText, reqId)
  }

  const reqSuffix = reqId ? ` [request_id: ${reqId}]` : ''
  const detailSuffix = env.message
    ? `：${env.message.slice(0, 320)}`
    : rawText.trim()
      ? `：${rawText.trim().slice(0, 320)}`
      : ''

  if (status === 413) {
    return new ApiError(
      'reference',
      tr(
        `MiniMax 请求包体超出 64 MiB 上限（HTTP 413）：单张参考图及单次 HTTP 请求总包体均须 <= 64 MiB（Base64 会膨胀约 4/3 倍），请改用公网 URL 或先调用 POST /v1/files/upload 获取 mm_file://{file_id}${reqSuffix}${detailSuffix}`,
        `MiniMax request payload exceeded 64 MiB limit (HTTP 413): each image and total HTTP body must be <= 64 MiB. Use public URLs or pre-upload via POST /v1/files/upload (mm_file://{file_id})${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }
  if (status === 401 || status === 403) {
    return new ApiError(
      'auth',
      tr(
        `MiniMax 鉴权失败（HTTP ${status}）：请核对 Bearer API Key 是否正确，且国际站（api.minimax.io）与中国站（api.minimax.cn / api.minimaxi.com）Key 严格隔离不可混用${reqSuffix}${detailSuffix}`,
        `MiniMax authentication failed (HTTP ${status}): verify Bearer API Key and ensure Global (api.minimax.io) and China (api.minimax.cn / api.minimaxi.com) keys are not mixed${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }
  if (status === 402) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 余额不足或 M Plan 套餐权限受限（HTTP 402）：请检查开放平台余额 / Credits，或确认 M Plan 档位权限（Go 档不支持 Highspeed，M Plan 全档位不支持 Legacy image-01*）${reqSuffix}${detailSuffix}`,
        `MiniMax insufficient balance or M Plan tier restriction (HTTP 402): check balance/Credits or M Plan tier (Go excludes Highspeed; M Plan excludes Legacy image-01*)${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }
  if (status === 422) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 内容安全审查拦截（HTTP 422）：输入或全部生成图均未通过安全策略（整单不计费，请调整提示词或参考图）${reqSuffix}${detailSuffix}`,
        `MiniMax content safety filter blocked request (HTTP 422; unbilled; adjust prompt or reference images)${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }
  if (status === 429) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 触发速率或周配额限制（HTTP 429）：H3 标准版与 Highspeed 各享独立 1,000 IPM；若为 M Plan 生图配额，请留意仅受 7 天周额度限制${reqSuffix}${detailSuffix}`,
        `MiniMax rate or weekly quota limit exceeded (HTTP 429): H3 standard and Highspeed each have 1,000 IPM; M Plan image models are bound to 7-day weekly quota${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }
  if (status === 400 || status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `MiniMax 请求参数或路径异常（HTTP ${status}）：请检查端点路径（复用 Anthropic 配置时须剥离末尾 /anthropic）、模型名大小写及参数互斥规则${reqSuffix}${detailSuffix}`,
        `MiniMax invalid request or path (HTTP ${status}): verify endpoint path (strip trailing /anthropic), exact model casing, and parameter constraints${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status >= 500) {
    return new ApiError(
      'api',
      tr(
        `MiniMax 服务端异常（HTTP ${status}）：因生图接口非幂等，请勿在长耗时超时后盲目重试以免重复扣费${reqSuffix}${detailSuffix}`,
        `MiniMax server error (HTTP ${status}): endpoint is non-idempotent—avoid blind retries after long requests to prevent duplicate billing${reqSuffix}${detailSuffix}`,
      ),
      rawText.slice(0, 1500),
    )
  }

  return null
}

/**
 * 14 §14.4.2：MiniMax H3 流式 SSE 状态机（`stream: true`，仅限 `response_format: "url"`）
 * - 支持文生图（`image_generation.*`）与图像编辑（`image_edit.*`）双前缀事件
 * - 自动忽略每 15 秒一次的 `: keepalive` 注释保活行（由 `http.ts` 行驱动过滤）
 * - 按 `image_index` 将乱序推送的图片精准归位，合成与非流式完全同构的 `data[]`（含单张 `error` 槽位）与唯一汇总 `usage` / `request_id`
 */
export function createMiniMaxH3SseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  const slots = new Map<number, Record<string, unknown>>()
  const partialErrors: Record<string, unknown>[] = []
  let created: number | null = null
  let model = ''
  let outputFormat = ''
  let usage: Record<string, unknown> | null = null
  let requestId = ''
  let terminalErrorEvent: Record<string, unknown> | null = null

  const resolveSlotIndex = (evt: Record<string, unknown>): number => {
    if (typeof evt.image_index === 'number' && Number.isFinite(evt.image_index)) {
      return evt.image_index
    }
    if (typeof evt.index === 'number' && Number.isFinite(evt.index)) {
      return evt.index
    }
    return slots.size
  }

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event

      if (typeof evt.created === 'number') created = evt.created
      if (typeof evt.model === 'string' && evt.model) model = evt.model
      if (typeof evt.output_format === 'string' && evt.output_format) {
        outputFormat = evt.output_format
      }
      if (typeof evt.request_id === 'string' && evt.request_id) requestId = evt.request_id

      if (
        evtType === 'image_generation.partial_succeeded' ||
        evtType === 'image_edit.partial_succeeded'
      ) {
        const idx = resolveSlotIndex(evt)
        const item: Record<string, unknown> = {
          ...(typeof evt.url === 'string' ? { url: evt.url } : {}),
          ...(typeof evt.b64_json === 'string' ? { b64_json: evt.b64_json } : {}),
          ...(typeof evt.size === 'string' ? { size: evt.size } : {}),
          ...(typeof evt.output_format === 'string' ? { output_format: evt.output_format } : {}),
          ...(typeof evt.revised_prompt === 'string' ? { revised_prompt: evt.revised_prompt } : {}),
          image_index: idx,
        }
        slots.set(idx, item)
        notifySseEvent(onSseEvent, evtType, evt, extractSsePartialImage(evt))
        return false
      }

      if (
        evtType === 'image_generation.partial_failed' ||
        evtType === 'image_edit.partial_failed'
      ) {
        const idx = resolveSlotIndex(evt)
        const errCode =
          typeof evt.code === 'string' || typeof evt.code === 'number' ? String(evt.code) : ''
        const errMsg = typeof evt.message === 'string' ? evt.message : ''
        const errPayload =
          evt.error && typeof evt.error === 'object' && !Array.isArray(evt.error)
            ? (evt.error as Record<string, unknown>)
            : { code: errCode, message: errMsg }
        slots.set(idx, { image_index: idx, error: errPayload })
        partialErrors.push({ image_index: idx, ...errPayload })
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }

      if (evtType === 'image_generation.completed' || evtType === 'image_edit.completed') {
        if (evt.usage && typeof evt.usage === 'object' && !Array.isArray(evt.usage)) {
          usage = evt.usage as Record<string, unknown>
        }
        notifySseEvent(onSseEvent, evtType, evt)
        return true
      }

      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        if (evt.usage && typeof evt.usage === 'object' && !Array.isArray(evt.usage)) {
          usage = evt.usage as Record<string, unknown>
        }
        terminalErrorEvent = evt
        notifySseEvent(onSseEvent, evtType || 'error', evt)
        return true
      }

      notifySseEvent(onSseEvent, evtType, evt)
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (terminalErrorEvent && slots.size === 0) {
        return {
          type: 'error',
          error: terminalErrorEvent.error ?? terminalErrorEvent,
          ...(usage ? { usage } : {}),
          ...(requestId ? { request_id: requestId } : {}),
        }
      }
      if (slots.size > 0) {
        const ordered = [...slots.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, item]) => item)
        return {
          ...(created != null ? { created } : {}),
          ...(model ? { model } : {}),
          ...(outputFormat ? { output_format: outputFormat } : {}),
          data: ordered,
          ...(usage ? { usage } : {}),
          ...(requestId ? { request_id: requestId } : {}),
          ...(partialErrors.length > 0 ? { partial_errors: partialErrors } : {}),
        }
      }
      if (terminalErrorEvent) return terminalErrorEvent
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

/**
 * 14 §14.4.1：MiniMax H3 提图器（安全跳过 `n > 1` 部分失败的 `data[i].error` 槽位，支持 `url` 与 `b64_json`）
 */
export function extractMiniMaxH3Images(
  raw: unknown,
  requestedFormat?: string,
): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()
  if (!Array.isArray(r.data)) return images
  const topFormat = typeof r.output_format === 'string' && r.output_format ? r.output_format : ''
  for (const item of r.data as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') continue
    if (item.error && !item.url && !item.b64_json) continue
    if (typeof item.b64_json === 'string' && item.b64_json.trim()) {
      const b64 = item.b64_json.trim()
      if (b64.startsWith('data:')) {
        push(b64, true)
      } else {
        const fmt = String(
          item.output_format || topFormat || requestedFormat || 'jpeg',
        ).toLowerCase()
        const mime = imageMimeType(fmt === 'jpg' ? 'jpeg' : fmt)
        push(`data:${mime};base64,${b64}`, true)
      }
    } else if (typeof item.url === 'string' && item.url.trim()) {
      push(item.url)
    }
  }
  return images
}

/**
 * 14 §14.3.5：MiniMax Legacy `POST /v1/image_generation` 提图器（解析 `data.image_urls[]` 与 `data.image_base64[]`）
 */
export function extractMiniMaxLegacyImages(
  raw: unknown,
  requestedFormat?: string,
): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const dataObj =
    r.data && typeof r.data === 'object' && !Array.isArray(r.data)
      ? (r.data as Record<string, unknown>)
      : null
  if (!dataObj) return []
  const { images, push } = createImageCollector()
  if (Array.isArray(dataObj.image_urls)) {
    for (const u of dataObj.image_urls) {
      if (typeof u === 'string' && u.trim()) push(u)
    }
  }
  if (Array.isArray(dataObj.image_base64)) {
    const mime = imageMimeType(requestedFormat || 'jpeg')
    for (const b64 of dataObj.image_base64) {
      if (typeof b64 !== 'string' || !b64.trim()) continue
      const clean = b64.trim()
      push(clean.startsWith('data:') ? clean : `data:${mime};base64,${clean}`, true)
    }
  }
  return images
}

/** MiniMax 合并提图器（H3 + Legacy） */
export function extractMiniMaxImages(
  raw: unknown,
  requestedFormat?: string,
): ExtractedImage[] {
  const h3 = extractMiniMaxH3Images(raw, requestedFormat)
  if (h3.length > 0) return h3
  return extractMiniMaxLegacyImages(raw, requestedFormat)
}

/**
 * 14 §14.4.1：提取 H3 `data[].revised_prompt`（逐张独立扩写）与 Context-IR 顶层 `revised_prompt`
 */
export function extractMiniMaxRevisedPrompt(raw: unknown): string | null {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return null
  const { push, done } = createRevisedPromptCollector()
  if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      if (item && typeof item === 'object' && typeof item.revised_prompt === 'string') {
        push(item.revised_prompt)
      }
    }
  }
  return done()
}

export const minimaxH3Hooks: RequestHooks = {
  parseError: parseMiniMaxHttpError,
  createSseParser: createMiniMaxH3SseParser,
  extractImages: extractMiniMaxH3Images,
  extractRevisedPrompt: extractMiniMaxRevisedPrompt,
}

export const minimaxLegacyHooks: RequestHooks = {
  parseError: parseMiniMaxHttpError,
  extractImages: extractMiniMaxLegacyImages,
  extractRevisedPrompt: () => null,
}

export const minimaxHooks: RequestHooks = {
  parseError: parseMiniMaxHttpError,
  createSseParser: createMiniMaxH3SseParser,
  extractImages: extractMiniMaxImages,
  extractRevisedPrompt: extractMiniMaxRevisedPrompt,
}
