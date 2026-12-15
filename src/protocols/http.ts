import { imageMimeFromBytes, imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  isBflDeliveryUrl,
  isKnownCorsBlockedOfficialUrl,
  isMiniMaxCdnUrl,
  isRecraftCdnUrl,
  isReplicateDeliveryUrl,
} from './endpoints'
import type { ExtractedImage } from './types'

export type ErrorCategory =
  | 'auth'
  | 'network-or-cors'
  | 'timeout'
  | 'api'
  | 'configuration'
  | 'reference'
  | 'unknown'

export class ApiError extends Error {
  category: ErrorCategory
  detail: string | null

  constructor(category: ErrorCategory, message: string, detail: string | null = null) {
    super(message)
    this.name = 'ApiError'
    this.category = category
    this.detail = detail
  }
}

const IMAGE_DOWNLOAD_TIMEOUT_MS = 60000

export function combineAbortSignals(signals: (AbortSignal | undefined | null)[]): AbortSignal | undefined {
  const active = signals.filter((s): s is AbortSignal => !!s)
  if (!active.length) return undefined
  if (active.length === 1) return active[0]
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any(active)
  }
  const controller = new AbortController()
  const listeners = new Map<AbortSignal, () => void>()
  const cleanup = () => {
    for (const [src, fn] of listeners) src.removeEventListener('abort', fn)
    listeners.clear()
  }
  const abortFrom = (src: AbortSignal) => {
    if (controller.signal.aborted) return
    cleanup()
    try {
      controller.abort(src.reason)
    } catch {
      controller.abort()
    }
  }
  for (const src of active) {
    if (src.aborted) {
      abortFrom(src)
      break
    }
    const fn = () => abortFrom(src)
    listeners.set(src, fn)
    src.addEventListener('abort', fn, { once: true })
  }
  return controller.signal
}

export interface SseProgressEvent {
  type: string
  data: Record<string, unknown>
  partialImage?: ExtractedImage
}

export interface SseEventMeta {
  event: string
  id: string
}

export interface SseParserFallback {
  lastParsed: Record<string, unknown> | null
  rawPreview: string
}

/**
 * 渠道级 SSE 状态机接口：由纯传输层的通用 SSE 行切分器驱动事件投递，
 * 各厂商仅需关注自身协议事件，互不污染。
 */
export interface SseEventParser {
  /** 消费一条已解析的 SSE JSON 事件；返回 true 表示已收到明确终态事件，可立刻收工断流 */
  onEvent: (evt: Record<string, unknown>, meta: SseEventMeta) => boolean
  finalize: (fallback: SseParserFallback) => unknown
}

/**
 * 渠道级入站钩子契约（控制反转）：
 * 绑定在具体渠道调用上（而非仅靠猜测官方域名），确保自建反代域名也能 100% 命中对应厂商诊断与解析。
 */
export interface RequestHooks {
  parseError?: (
    status: number,
    headers: Headers,
    rawText: string,
    url: string,
    requestHeaders?: Record<string, string>,
  ) => ApiError | null
  createSseParser?: (onSseEvent?: (evt: SseProgressEvent) => void) => SseEventParser
  /** 可选自定义成功响应解析器（如 Recraft response_format="multipart" 原生多段二进制流）；返回 undefined 时走默认 JSON/image/SSE 分支 */
  parseResponse?: (resp: Response, contentType: string) => Promise<unknown | undefined>
  extractImages?: (
    raw: unknown,
    requestedFormat?: string,
    options?: { skipChatMarkdown?: boolean },
  ) => ExtractedImage[]
  extractRevisedPrompt?: (raw: unknown) => string | null
}

export interface RequestJsonOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  headers?: Record<string, string>
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
  /** 可选重定向策略（如 'error' 防止 api-key / Bearer Token 随异常 3xx 重定向跨域泄露） */
  redirect?: RequestRedirect
  onSseEvent?: (evt: SseProgressEvent) => void
  onResponseMeta?: (meta: { status: number; headers: Headers }) => void
  hooks?: RequestHooks
}

function tryParseJsonObj(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function createGenericSseParser(onSseEvent?: (evt: SseProgressEvent) => void): SseEventParser {
  let lastError: unknown = null
  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (onSseEvent) {
        try {
          onSseEvent({ type: evtType || 'message', data: evt })
        } catch {
          // ignore callback errors
        }
      }
      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        lastError = evt.error || evt
        return true
      }
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

function createSseLineDriver(parser: SseEventParser) {
  const pendingDataLines: string[] = []
  let currentEvent = ''
  let currentEventId = ''
  let lastParsed: Record<string, unknown> | null = null
  let rawPreview = ''

  const dispatchParsed = (evt: Record<string, unknown>): boolean => {
    lastParsed = evt
    return parser.onEvent(evt, { event: currentEvent, id: currentEventId })
  }

  const flushPendingData = (): boolean => {
    if (pendingDataLines.length === 0) return false
    const joined = pendingDataLines.join('\n')
    pendingDataLines.length = 0
    const parsed = tryParseJsonObj(joined)
    return parsed ? dispatchParsed(parsed) : false
  }

  const feedLine = (line: string): boolean => {
    if (rawPreview.length < 2000) {
      rawPreview += (rawPreview ? '\n' : '') + line.slice(0, 2000 - rawPreview.length)
    }
    const trimmed = line.trim()
    if (!trimmed) {
      const done = flushPendingData()
      currentEvent = ''
      return done
    }
    if (trimmed.startsWith(':')) return false
    if (trimmed.startsWith('id:')) {
      currentEventId = trimmed.slice(3).trim()
      return false
    }
    if (trimmed.startsWith('event:')) {
      if (pendingDataLines.length > 0 && flushPendingData()) return true
      currentEvent = trimmed.slice(6).trim()
      return false
    }
    if (!trimmed.startsWith('data:')) return false
    const dataStr = trimmed.slice(5).trim()
    if (!dataStr) return false
    if (dataStr === '[DONE]') {
      pendingDataLines.length = 0
      return true
    }

    // 单行 JSON 立即解析并判断终态（防止反代漏发尾空行后挂死）；若被拆成多行 data: 则暂存拼接
    pendingDataLines.push(dataStr)
    const joined = pendingDataLines.length === 1 ? dataStr : pendingDataLines.join('\n')
    const parsed = tryParseJsonObj(joined)
    if (parsed) {
      pendingDataLines.length = 0
      return dispatchParsed(parsed)
    }
    // 兼容前一行是无空行分隔的非 JSON 心跳（如 `data: ping`）但当前行自身是完整 JSON
    if (pendingDataLines.length > 1) {
      const single = tryParseJsonObj(dataStr)
      if (single) {
        pendingDataLines.length = 0
        return dispatchParsed(single)
      }
    }
    return false
  }

  const feedText = (rawText: string): boolean => {
    for (const line of rawText.split(/\r?\n/)) {
      if (feedLine(line)) return true
    }
    return flushPendingData()
  }

  const finalize = (): unknown => parser.finalize({ lastParsed, rawPreview })

  return { feedLine, feedText, flush: flushPendingData, finalize }
}

/** 通用 SSE 行切分执行器（同步文本输入，用于测试或无 ReadableStream 的降级响应） */
export function runSseParserOnText(rawText: string, parser: SseEventParser): unknown {
  const driver = createSseLineDriver(parser)
  driver.feedText(rawText)
  return driver.finalize()
}

async function readSseStreamWithParser(
  resp: Response,
  parser: SseEventParser,
  signal?: AbortSignal,
): Promise<unknown> {
  const driver = createSseLineDriver(parser)

  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const sseText = await resp.text()
    driver.feedText(sseText)
    return driver.finalize()
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let stoppedEarly = false
  let streamDone = false

  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  if (signal) {
    if (signal.aborted) {
      onAbort()
      try {
        reader.releaseLock()
      } catch {
        // ignore
      }
      throw signal.reason || new DOMException('Aborted', 'AbortError')
    }
    signal.addEventListener('abort', onAbort, { once: true })
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        streamDone = true
        break
      }
      if (!value || value.byteLength === 0) continue
      const chunk = decoder.decode(value, { stream: true })
      if (!chunk) continue
      buffer += chunk

      let lineStart = 0
      while (true) {
        const nlIdx = buffer.indexOf('\n', lineStart)
        if (nlIdx === -1) break
        const rawLine = buffer.slice(lineStart, nlIdx)
        lineStart = nlIdx + 1
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
        if (driver.feedLine(line)) {
          stoppedEarly = true
          break
        }
      }
      if (lineStart > 0) {
        buffer = buffer.slice(lineStart)
      }
      if (stoppedEarly) break
    }

    if (!stoppedEarly && signal?.aborted) {
      throw signal.reason || new DOMException('Aborted', 'AbortError')
    }

    if (!stoppedEarly) {
      const tail = decoder.decode()
      if (tail) buffer += tail
      if (buffer) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          if (driver.feedLine(rawLine)) break
        }
      }
      driver.flush()
    }
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort)
    if (!streamDone) {
      try {
        await reader.cancel()
      } catch {
        // ignore cancel errors on already-closed or aborted streams
      }
    }
    try {
      reader.releaseLock()
    } catch {
      // ignore if lock already released
    }
  }

  return driver.finalize()
}

/**
 * 纯传输层 HTTP JSON / SSE 请求函数：
 * 仅负责 fetch、超时、AbortSignal 合并、通用 SSE 行切分与基础状态码兜底；
 * 所有厂商专属错误诊断与 SSE 状态机均通过 `options.hooks` 按需注入。
 */
export async function requestTransportJson(
  url: string,
  options: RequestJsonOptions = {},
): Promise<unknown> {
  const method = options.method || 'POST'
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData
  const timeout = options.timeoutMs ?? 180000
  const timeoutCtrl = new AbortController()
  const timer =
    timeout > 0
      ? setTimeout(() => {
          try {
            timeoutCtrl.abort(new DOMException('Timed out', 'TimeoutError'))
          } catch {
            timeoutCtrl.abort()
          }
        }, timeout)
      : null

  const signal = combineAbortSignals([options.signal, timeout > 0 ? timeoutCtrl.signal : null])
  const toTimeoutError = (err: unknown) => {
    const secs = Math.round(timeout / 1000)
    return new ApiError(
      'timeout',
      tr(`请求超时（${secs} 秒）`, `Request timed out (${secs}s)`),
      String(err),
    )
  }

  try {
    let resp: Response
    try {
      resp = await fetch(url, {
        method,
        headers: {
          ...(!isForm && method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {}),
        },
        ...(method !== 'GET' && options.body !== undefined
          ? { body: isForm ? (options.body as FormData) : JSON.stringify(options.body) }
          : {}),
        ...(options.redirect ? { redirect: options.redirect } : {}),
        signal,
      })
    } catch (err) {
      if (options.signal?.aborted) throw err
      if (timeoutCtrl.signal.aborted || (err instanceof Error && err.name === 'TimeoutError')) {
        throw toTimeoutError(err)
      }
      if (options.redirect === 'error' && /redirect/i.test(String(err))) {
        throw new ApiError(
          'network-or-cors',
          tr(
            '请求遭遇 3xx 重定向并已被安全策略阻断（防止 api-key / Bearer 凭据跨域泄露），请检查目标基础地址是否正确',
            'Request hit a 3xx redirect and was blocked by redirect:error policy (to prevent api-key / Bearer credential leakage). Verify the target URL.',
          ),
          `${method} ${url}\n${String(err)}`,
        )
      }
      throw new ApiError(
        'network-or-cors',
        isKnownCorsBlockedOfficialUrl(url)
          ? tr(
              '该渠道官方直连不支持 CORS，请自行解决跨域（配置反代网关地址或改走支持跨域的渠道）',
              'Official direct endpoint does not support browser CORS. Please use your own CORS proxy URL.',
            )
          : tr(
              '网络请求失败（可能被目标站点 CORS 拦截或地址不可达）',
              'Network request failed (possibly blocked by CORS or unreachable URL)',
            ),
        `${method} ${url}\n${String(err)}`,
      )
    }

    if (!resp.ok) {
      let text = ''
      try {
        text = await resp.text()
      } catch {
        // ignore
      }
      const hookErr = options.hooks?.parseError?.(
        resp.status,
        resp.headers,
        text,
        url,
        options.headers,
      )
      if (hookErr) throw hookErr

      if (resp.status === 401 || resp.status === 403) {
        throw new ApiError(
          'auth',
          tr(
            `鉴权失败（HTTP ${resp.status}），请检查 API Key`,
            `Authentication failed (HTTP ${resp.status}). Please check your API Key.`,
          ),
          text.slice(0, 1200),
        )
      }
      if (resp.status === 402) {
        throw new ApiError(
          'api',
          tr(
            '账户余额不足或需充值（HTTP 402）',
            'Insufficient credits / payment required (HTTP 402)',
          ),
          text.slice(0, 1200),
        )
      }
      if (resp.status === 429) {
        const retryAfter = resp.headers.get('retry-after')?.trim()
        const resetMs = Number(resp.headers.get('x-ratelimit-reset'))
        const waitHint = retryAfter
          ? tr(`，建议 ${retryAfter}s 后重试`, `, retry after ${retryAfter}s`)
          : Number.isFinite(resetMs) && resetMs > Date.now()
            ? tr(
                `，配额将在约 ${Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))}s 后重置`,
                `, quota resets in ~${Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))}s`,
              )
            : ''
        throw new ApiError(
          'api',
          tr(`触发速率或配额限制（HTTP 429${waitHint}）`, `Rate or quota limit exceeded (HTTP 429${waitHint})`),
          text.slice(0, 2000),
        )
      }
      throw new ApiError(
        'api',
        tr(`接口返回错误（HTTP ${resp.status}）`, `API returned error (HTTP ${resp.status})`),
        text.slice(0, 2000),
      )
    }

    options.onResponseMeta?.({ status: resp.status, headers: resp.headers })
    if (resp.status === 204) {
      return null
    }
    const contentType = resp.headers.get('content-type') || ''
    try {
      if (options.hooks?.parseResponse) {
        const customParsed = await options.hooks.parseResponse(resp, contentType)
        if (customParsed !== undefined) return customParsed
      }
      if (contentType.startsWith('image/')) {
        const blob = await resp.blob()
        const dataUrl = await blobToDataUrl(blob)
        return { data: [{ url: dataUrl }] }
      }
      if (contentType.includes('text/event-stream')) {
        const sseParser = options.hooks?.createSseParser
          ? options.hooks.createSseParser(options.onSseEvent)
          : createGenericSseParser(options.onSseEvent)
        return await readSseStreamWithParser(resp, sseParser, signal)
      }
      return await resp.json()
    } catch (err) {
      if (options.signal?.aborted) throw err
      if (timeoutCtrl.signal.aborted || (err instanceof Error && err.name === 'TimeoutError')) {
        throw toTimeoutError(err)
      }
      throw err
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 内部传输层别名（渠道执行器与内部辅助函数优先直接传 `options.hooks` 调用，不拉入组合兼容层） */
export const requestJson = requestTransportJson

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 32768) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 32768)))
  }
  return btoa(parts.join(''))
}

export async function blobToDataUrl(blob: Blob, fallbackMime = 'image/png'): Promise<string> {
  const b64 = await blobToBase64(blob)
  const mime = blob.type || fallbackMime
  return `data:${mime};base64,${b64}`
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  const head = comma >= 0 ? dataUrl.slice(0, comma) : ''
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const mimeMatch = /data:([^;,]+)/.exec(head)
  const mime = mimeMatch ? mimeMatch[1] : 'image/png'
  if (/;base64/i.test(head)) {
    const bin = atob(payload)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: imageMimeFromBytes(bytes, mime) })
  }
  const decoded = decodeURIComponent(payload)
  const bytes = new TextEncoder().encode(decoded)
  return new Blob([bytes], { type: imageMimeFromBytes(bytes, mime) })
}

export async function toBlob(image: ExtractedImage, signal?: AbortSignal): Promise<Blob> {
  if (image.kind === 'dataUrl') {
    return dataUrlToBlob(image.value)
  }
  const timeoutCtrl = new AbortController()
  const timer = setTimeout(() => {
    try {
      timeoutCtrl.abort(new DOMException('Timed out', 'TimeoutError'))
    } catch {
      timeoutCtrl.abort()
    }
  }, IMAGE_DOWNLOAD_TIMEOUT_MS)
  const combined = combineAbortSignals([signal, timeoutCtrl.signal])
  // 06 §6.1.1 #3 & §6.3.9：百炼图像翻译等接口偶发返回 http://*.aliyuncs.com 链接，拉取前强升 HTTPS 防 Mixed Content 拦截
  const fetchUrl = /^http:\/\/[^/]+\.aliyuncs\.com\//i.test(image.value)
    ? image.value.replace(/^http:\/\//i, 'https://')
    : image.value
  try {
    const resp = await fetch(fetchUrl, { signal: combined })
    if (!resp.ok) {
      // 09 §9.1 & §9.4.5：BFL Azure Blob / delivery 签名 URL 返回 400/403 常见于 SAS se= 过期或代理错带 x-key/Authorization 头
      if (isBflDeliveryUrl(fetchUrl) && (resp.status === 400 || resp.status === 403)) {
        throw new ApiError(
          'api',
          tr(
            `下载 BFL 结果图片被拒绝（HTTP ${resp.status}）：签名 URL 可能已过期（FLUX.1/2/Tools 约 10 分钟，FLUX 3/3.1 约 1 小时，详见 URL 的 se= 参数），或中转/代理意外附带了 x-key / Authorization 请求头与 Azure Blob SAS 冲突`,
            `BFL result download rejected (HTTP ${resp.status}): signed URL may have expired (check se= query param: ~10 min for FLUX.1/2/Tools, ~1 hr for FLUX 3/3.1), or a proxy attached x-key/Authorization headers conflicting with Azure Blob SAS`,
          ),
          fetchUrl,
        )
      }
      // 11 §11.1.4 & §11.1.9 & §11.4.7：Replicate API 预测输出 URL 仅保留 1 小时，且 replicate.delivery 免鉴权下载
      if (isReplicateDeliveryUrl(fetchUrl) && (resp.status === 404 || resp.status === 410)) {
        throw new ApiError(
          'api',
          tr(
            `下载 Replicate 结果图片失败（HTTP ${resp.status}）：API 预测产出的 replicate.delivery 链接默认仅保留 1 小时，过期后已被自动清除`,
            `Failed to download Replicate output (HTTP ${resp.status}): replicate.delivery URLs from API predictions expire and are removed after 1 hour`,
          ),
          fetchUrl,
        )
      }
      // 12 §12.1：Recraft 结果图公开签名 URL 约保留 24 小时，过期丢失不可找回
      if (isRecraftCdnUrl(fetchUrl) && (resp.status === 404 || resp.status === 410)) {
        throw new ApiError(
          'api',
          tr(
            `下载 Recraft 结果图片失败（HTTP ${resp.status}）：Recraft 临时签名链接仅保留约 24 小时且过期不可找回（建议改用 b64_json 或 multipart）`,
            `Failed to download Recraft output (HTTP ${resp.status}): signed URLs expire after ~24 hours and cannot be recovered (use b64_json or multipart for inline bytes)`,
          ),
          fetchUrl,
        )
      }
      // 14 §14.1：MiniMax 结果图临时链接（中国站乌兰察布 OSS 24h / 国际站 CDN 临时链接）过期提示
      if (
        isMiniMaxCdnUrl(fetchUrl) &&
        (resp.status === 403 || resp.status === 404 || resp.status === 410)
      ) {
        throw new ApiError(
          'api',
          tr(
            `下载 MiniMax 结果图片失败（HTTP ${resp.status}）：MiniMax 结果外链为 <= 24 小时临时签名链接，过期后不可再访问，生产环境请立即转存或改用 b64_json / base64`,
            `Failed to download MiniMax output (HTTP ${resp.status}): MiniMax output URLs are temporary (<= 24h) signed links. Persist immediately or use b64_json / base64.`,
          ),
          fetchUrl,
        )
      }
      throw new Error(`HTTP ${resp.status}`)
    }
    const blob = await resp.blob()
    const headBytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer())
    const realMime = imageMimeFromBytes(headBytes, blob.type || 'image/png')
    return realMime === blob.type ? blob : new Blob([blob], { type: realMime })
  } catch (err) {
    if (signal?.aborted) throw err
    if (err instanceof ApiError) throw err
    if (timeoutCtrl.signal.aborted || (err instanceof Error && err.name === 'TimeoutError')) {
      throw new ApiError(
        'timeout',
        tr('下载结果图片超时', 'Timed out downloading output image'),
        String(err),
      )
    }
    if (isBflDeliveryUrl(fetchUrl)) {
      throw new ApiError(
        'network-or-cors',
        tr(
          '下载 BFL 结果图被浏览器 CORS 拦截：delivery.*.bfl.ai 与 bfldeliveryprod.blob.core.windows.net 均未开启跨域，请经由反代网关同时代理 result.sample 图像拉取（且拉取时切勿附带 x-key 或 Authorization 头）',
          'BFL result image blocked by browser CORS: delivery.*.bfl.ai and bfldeliveryprod.blob.core.windows.net lack CORS headers. Proxy result.sample downloads through your gateway without sending x-key or Authorization headers.',
        ),
        String(err),
      )
    }
    if (
      /^https?:\/\/dashscope-result-(?:sz\.oss-cn-shenzhen|wlcb[^/]*\.oss-cn-wulanchabu[^/]*)\.aliyuncs\.com\//i.test(
        fetchUrl,
      )
    ) {
      throw new ApiError(
        'network-or-cors',
        tr(
          '下载百炼深圳/乌兰察布 OSS 结果图被浏览器 CORS 拦截（该桶未配 CORS）：Qwen-Image 3.0/2.1 同步建议开启 response_format=b64_json 彻底绕开 OSS，其余模型需轻量代理兜底',
          'DashScope Shenzhen/Wulanchabu result OSS bucket blocked browser CORS: use response_format=b64_json on sync Qwen-Image 3.0/2.1 to bypass OSS, or proxy this bucket.',
        ),
        String(err),
      )
    }
    throw new ApiError(
      'network-or-cors',
      tr('下载外链图片失败（可能受跨域限制）', 'Failed to download output image URL (possible CORS block)'),
      String(err),
    )
  } finally {
    clearTimeout(timer)
  }
}

export function safeSnippet(raw: unknown): string {
  try {
    const str = JSON.stringify(raw)
    return str.length > 2000 ? `${str.slice(0, 2000)}…(truncated)` : str
  } catch {
    return String(raw)
  }
}

/**
 * 精简通用提图兜底器：仅用于 `custom-json`、未适配模型或反代返回的常见扁平结构
 *（顶层数组 / `data[]` / `images[]` / `urls[]` / `image_url` / `image` / `b64_json`）。
 * 官方渠道的精确解析（Gemini 跳过草图、xAI 审核过滤、Chat 四级提取、fal 非标图层等）由各渠道钩子承担。
 */
export function extractGenericImages(raw: unknown, outputFormat?: string): ExtractedImage[] {
  const images: ExtractedImage[] = []
  const seen = new Set<string>()
  const push = (value: unknown, forceData = false) => {
    if (typeof value !== 'string' || !value.trim()) return
    const v = value.trim()
    if (seen.has(v)) return
    seen.add(v)
    const isData = forceData || v.startsWith('data:')
    images.push({ kind: isData ? 'dataUrl' : 'url', value: v })
  }

  // 顶层数组（如 Fireworks /image_generation samples>1: [{ base64, finishReason }]）
  if (Array.isArray(raw)) {
    for (const item of raw as Record<string, unknown>[]) {
      if (typeof item === 'string') push(item)
      else if (item && typeof item === 'object') {
        if (typeof item.base64 === 'string') {
          const mime = imageMimeType(String(outputFormat || 'png'))
          push(`data:${mime};base64,${item.base64}`, true)
        } else if (typeof item.b64_json === 'string') {
          const mime = imageMimeType(String(item.output_format || outputFormat || 'png'))
          push(`data:${mime};base64,${item.b64_json}`, true)
        } else if (typeof item.url === 'string') {
          push(item.url)
        }
      }
    }
    return images
  }

  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []

  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      if (typeof item?.b64_json === 'string' && item.b64_json.trim()) {
        const b64 = item.b64_json.trim()
        if (b64.startsWith('data:')) {
          push(b64, true)
        } else {
          const mime = imageMimeType(
            String(
              item.media_type ||
                item.mime_type ||
                item.output_format ||
                r.output_format ||
                outputFormat ||
                'png',
            ),
          )
          push(`data:${mime};base64,${b64}`, true)
        }
      } else if (typeof item?.url === 'string') {
        push(item.url)
      } else if (typeof item?.image === 'string') {
        push(item.image)
      }
    }
    if (images.length) return images
  }

  const pushFile = (item: unknown) => {
    if (typeof item === 'string') push(item)
    else if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>
      if (typeof o.url === 'string') push(o.url)
      else if (typeof o.b64_json === 'string') {
        const mime = imageMimeType(String(o.content_type || o.mime_type || outputFormat || 'png'))
        push(`data:${mime};base64,${o.b64_json}`, true)
      }
    }
  }

  if (Array.isArray(r.images)) {
    for (const img of r.images as unknown[]) pushFile(img)
  }
  if (Array.isArray(r.urls)) {
    for (const u of r.urls as unknown[]) {
      if (typeof u === 'string') push(u)
    }
  }
  if (typeof r.image_url === 'string') push(r.image_url)
  if (r.image != null) pushFile(r.image)
  if (typeof r.b64_json === 'string') {
    const mime = imageMimeType(
      String(r.media_type || r.mime_type || r.output_format || outputFormat || 'png'),
    )
    push(`data:${mime};base64,${r.b64_json}`, true)
  }
  return images
}

/** 精简通用改写提示词兜底提取器 */
export function extractGenericRevisedPrompt(raw: unknown): string | null {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return null
  const found: string[] = []
  const seen = new Set<string>()
  const push = (val: unknown) => {
    if (typeof val !== 'string') return
    const clean = val.trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    found.push(clean)
  }
  if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
  if (typeof r.actual_prompt === 'string') push(r.actual_prompt)
  if (typeof r.generated_text === 'string') push(r.generated_text)
  if (typeof r.description === 'string') push(r.description)
  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      push(item?.revised_prompt)
    }
  }
  return found.length > 0 ? found.join('\n\n') : null
}
