import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks, type SseEventParser, type SseProgressEvent } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  extractDataArrayImages,
  notifySseEvent,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseDashScopeHttpError(
  status: number,
  _headers: Headers,
  rawText: string,
  _url: string,
  strictMode = true,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const code = errMeta?.code || ''
  const msgDetail = errMeta?.message ? `：${errMeta.message.slice(0, 280)}` : ''
  const msgHint = errMeta?.message ? `：${errMeta.message.slice(0, 220)}` : ''

  if (status === 401 && (strictMode || code === 'InvalidApiKey')) {
    return new ApiError(
      'auth',
      tr(
        `阿里百炼鉴权失败（HTTP 401 · ${code || 'InvalidApiKey'}）：请确认 API Key、目标地域、业务空间专属域名及付费方案（按量付费 vs Token/Coding Plan）完全一致${msgHint}`,
        `DashScope authentication failed (HTTP 401 · ${code || 'InvalidApiKey'}): API Key, region, workspace domain, and billing plan (Pay-As-You-Go vs Token/Coding Plan) must match${msgHint}`,
      ),
      rawText.slice(0, 1200),
    )
  }
  if (status === 403) {
    if (code === 'Header.AccessDenied') {
      return new ApiError(
        'configuration',
        tr(
          '阿里百炼拒绝扩展请求头（HTTP 403 · Header.AccessDenied）：未在控制台开通并授权 AI 安全护栏服务时不可携带 X-DashScope-DataInspection 请求头',
          'DashScope rejected custom header (HTTP 403 · Header.AccessDenied): do not send X-DashScope-DataInspection unless AI Guardrails is enabled in your console.',
        ),
        rawText.slice(0, 1200),
      )
    }
    if (code === 'AccessDenied' && strictMode) {
      return new ApiError(
        'auth',
        tr(
          `阿里百炼拒绝访问（HTTP 403 · AccessDenied）：可能是免费额度用完即停、账号未开通权限或临时上传凭证过期${msgHint}`,
          `DashScope access denied (HTTP 403 · AccessDenied): free-quota stop triggered, model access disabled, or upload policy expired${msgHint}`,
        ),
        rawText.slice(0, 1200),
      )
    }
  }
  if (!errMeta) return null

  const isDashCode =
    code === 'DataInspectionFailed' ||
    code === 'IPInfringementSuspect' ||
    code === 'InvalidParameter.DataInspection' ||
    code === 'UnsupportedOperation' ||
    code.startsWith('Throttling.') ||
    (strictMode && (code === 'InvalidParameter' || code === 'invalid_parameter_error'))

  if (!isDashCode) return null

  if (code === 'DataInspectionFailed') {
    return new ApiError(
      'api',
      tr(
        `阿里百炼内容安全审核拦截（HTTP ${status} · DataInspectionFailed）${msgDetail}`,
        `DashScope content moderation blocked input/output (HTTP ${status} · DataInspectionFailed)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (code === 'IPInfringementSuspect') {
    return new ApiError(
      'api',
      tr(
        `阿里百炼触发版权/IP 风险拦截（HTTP ${status} · IPInfringementSuspect）：可尝试关闭 prompt_extend=false 后重试${msgDetail}`,
        `DashScope IP/copyright check triggered (HTTP ${status} · IPInfringementSuspect): try retrying with prompt_extend=false${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (
    code === 'InvalidParameter.DataInspection' ||
    (code === 'invalid_parameter_error' && /oss:\/\//i.test(errMeta.message))
  ) {
    return new ApiError(
      'configuration',
      tr(
        `阿里百炼临时资源解析失败（HTTP ${status} · ${code}）：传入 oss:// 地址必须携带 X-DashScope-OssResourceResolve: enable 请求头且仅限北京/新加坡地域${msgDetail}`,
        `DashScope temporary resource resolution error (HTTP ${status} · ${code}): oss:// URLs require header X-DashScope-OssResourceResolve: enable and Beijing/Singapore region${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (code === 'UnsupportedOperation') {
    return new ApiError(
      'configuration',
      tr(
        `阿里百炼不支持该操作（HTTP ${status} · UnsupportedOperation）：如异步任务已非 PENDING 排队态则无法取消${msgDetail}`,
        `DashScope unsupported operation (HTTP ${status} · UnsupportedOperation)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (code.startsWith('Throttling.')) {
    const isCluster =
      code === 'Throttling.ResourceExhausted' || code === 'Throttling.ServiceOverloaded'
    return new ApiError(
      'api',
      isCluster
        ? tr(
            `阿里百炼集群大盘算力紧张触发动态限流（HTTP ${status} · ${code}），请指数退避重试${msgDetail}`,
            `DashScope cluster capacity throttling (HTTP ${status} · ${code}); retry with exponential backoff${msgDetail}`,
          )
        : tr(
            `阿里百炼账户速率或并发配额超限（HTTP ${status} · ${code}），请稍后退避重试${msgDetail}`,
            `DashScope account rate or concurrency quota exceeded (HTTP ${status} · ${code}); retry after backoff${msgDetail}`,
          ),
      rawText.slice(0, 2000),
    )
  }
  return new ApiError(
    'configuration',
    tr(
      `阿里百炼参数或端点校验失败（HTTP ${status} · ${code}）${msgDetail}`,
      `DashScope parameter or endpoint error (HTTP ${status} · ${code})${msgDetail}`,
    ),
    rawText.slice(0, 2000),
  )
}

/** 阿里百炼原生 SSE (`X-DashScope-Sse`, 06 §6.4.3) */
export function createDashScopeSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let sawDashScopeSse = false
  const dashContentParts: Record<string, unknown>[] = []
  let dashFinishReason: string | null = null
  let dashFinished = false
  let dashRequestId = ''
  let dashUsage: Record<string, unknown> | null = null
  let lastError: unknown = null

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (evt.output && typeof evt.output === 'object') {
        sawDashScopeSse = true
        const outObj = evt.output as Record<string, unknown>
        if (typeof evt.request_id === 'string' && evt.request_id.trim()) {
          dashRequestId = evt.request_id.trim()
        }
        if (evt.usage && typeof evt.usage === 'object' && !Array.isArray(evt.usage)) {
          dashUsage = evt.usage as Record<string, unknown>
        }
        if (outObj.finished === true) dashFinished = true
        let partialImg: ExtractedImage | undefined
        let isTerminalStop = false
        if (Array.isArray(outObj.choices)) {
          for (const ch of outObj.choices as Record<string, unknown>[]) {
            const fr = ch?.finish_reason
            // 06 §6.4.3：中间帧 finish_reason 为字面量字符串 "null"，末帧才变为 "stop"
            if (typeof fr === 'string' && fr && fr.toLowerCase() !== 'null') {
              dashFinishReason = fr
              if (fr === 'stop') isTerminalStop = true
            }
            const msg = ch?.message as Record<string, unknown> | undefined
            if (Array.isArray(msg?.content)) {
              for (const part of msg.content as Record<string, unknown>[]) {
                if (part && typeof part === 'object') {
                  dashContentParts.push(part)
                  if (typeof part.image === 'string' && part.image.trim()) {
                    const imgVal = part.image.trim()
                    partialImg = {
                      kind: imgVal.startsWith('data:') ? 'dataUrl' : 'url',
                      value: imgVal,
                    }
                  }
                }
              }
            }
          }
        }
        notifySseEvent(onSseEvent, evtType || 'dashscope.chunk', evt, partialImg)
        return isTerminalStop
      }
      if (typeof evt.code === 'string' && typeof evt.message === 'string') {
        lastError = evt
        notifySseEvent(onSseEvent, evtType || 'error', evt)
        return true
      }
      notifySseEvent(onSseEvent, evtType, evt)
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (sawDashScopeSse && (dashContentParts.length > 0 || dashFinishReason || dashFinished)) {
        return {
          output: {
            choices: [
              {
                ...(dashFinishReason ? { finish_reason: dashFinishReason } : {}),
                message: { role: 'assistant', content: dashContentParts },
              },
            ],
            ...(dashFinished ? { finished: true } : {}),
          },
          ...(dashUsage ? { usage: dashUsage } : {}),
          ...(dashRequestId ? { request_id: dashRequestId } : {}),
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

export function extractDashScopeImages(raw: unknown, outputFormat?: string): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const fromData = extractDataArrayImages(r, outputFormat, false)
  if (fromData.length) return fromData

  const { images, push } = createImageCollector()
  if (r.output && typeof r.output === 'object' && !Array.isArray(r.output)) {
    const outObj = r.output as Record<string, unknown>
    if (typeof outObj.image_url === 'string') push(outObj.image_url)
    if (typeof outObj.image === 'string') push(outObj.image)
    if (typeof outObj.url === 'string') push(outObj.url)
    if (Array.isArray(outObj.results)) {
      for (const resItem of outObj.results as Record<string, unknown>[]) {
        if (typeof resItem?.url === 'string') push(resItem.url)
        else if (typeof resItem?.image === 'string') push(resItem.image)
        else if (typeof resItem?.b64_image === 'string') {
          push(`data:image/png;base64,${resItem.b64_image}`, true)
        }
      }
    }
    if (Array.isArray(outObj.choices)) {
      for (const choice of outObj.choices as Record<string, unknown>[]) {
        const msg = choice?.message as Record<string, unknown> | undefined
        if (Array.isArray(msg?.content)) {
          for (const part of msg.content as Record<string, unknown>[]) {
            if (typeof part?.image === 'string') push(part.image)
            else if (part?.type === 'image_url') {
              const iu = part.image_url
              push(typeof iu === 'string' ? iu : (iu as Record<string, unknown> | undefined)?.url)
            } else if (typeof part?.url === 'string') push(part.url)
            else if (typeof part?.b64_json === 'string') {
              push(`data:image/png;base64,${part.b64_json}`, true)
            }
          }
        }
      }
    }
  }
  return images
}

export function extractDashScopeRevisedPrompt(raw: unknown): string | null {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return null
  const { push, done } = createRevisedPromptCollector()
  if (typeof r.actual_prompt === 'string') push(r.actual_prompt)
  if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
  if (r.output && typeof r.output === 'object' && !Array.isArray(r.output)) {
    const outObj = r.output as Record<string, unknown>
    if (Array.isArray(outObj.results)) {
      for (const resItem of outObj.results as Record<string, unknown>[]) {
        push(resItem?.actual_prompt || resItem?.revised_prompt)
      }
    }
    if (Array.isArray(outObj.choices)) {
      for (const ch of outObj.choices as Record<string, unknown>[]) {
        const msg = ch?.message as Record<string, unknown> | undefined
        if (Array.isArray(msg?.content)) {
          const hasImg = (msg.content as Record<string, unknown>[]).some(
            (p) => typeof p?.image === 'string',
          )
          if (hasImg) {
            for (const p of msg.content as Record<string, unknown>[]) {
              push(p?.text)
            }
          }
        }
      }
    }
  }
  return done()
}

export const dashscopeHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) =>
    parseDashScopeHttpError(status, headers, rawText, url, true),
  createSseParser: createDashScopeSseParser,
  extractImages: extractDashScopeImages,
  extractRevisedPrompt: extractDashScopeRevisedPrompt,
}
