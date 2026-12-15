import { imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks, type SseEventParser, type SseProgressEvent } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  extractDataArrayImages,
  extractSsePartialImage,
  notifySseEvent,
  parseStandardErrorEnvelope,
  utf8ToBase64,
} from './helpers'

export function parseOpenAiHttpError(
  status: number,
  headers: Headers,
  rawText: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  if (!errMeta) return null

  // 01 §1.5.3：403 + code=model_not_found 表示组织未认证、未开通 SVG/GIF 预览权限或模型已停服，而非 API Key 无效
  if (status === 403 && errMeta.code === 'model_not_found') {
    return new ApiError(
      'configuration',
      tr(
        '模型不可用或缺少权限（HTTP 403 · model_not_found）：请确认已完成 API Organization Verification、已开通对应 SVG/GIF 预览权限，或该历史模型已停服',
        'Model unavailable or missing permission (HTTP 403 · model_not_found): verify API Organization Verification, SVG/GIF preview access, or check if the legacy model is shut down.',
      ),
      rawText.slice(0, 2000),
    )
  }
  if (
    errMeta.code === 'moderation_blocked' ||
    errMeta.code === 'content_policy_violation' ||
    errMeta.code === 'image_content_policy_violation'
  ) {
    const detailParts = [
      errMeta.moderationStage ? `stage=${errMeta.moderationStage}` : '',
      errMeta.moderationCategories.length > 0
        ? `categories=${errMeta.moderationCategories.join(',')}`
        : '',
    ].filter(Boolean)
    const detailSuffix = detailParts.length > 0 ? ` (${detailParts.join(', ')})` : ''
    return new ApiError(
      'api',
      tr(
        `请求被安全审核拦截（HTTP ${status} · ${errMeta.code}）${detailSuffix}`,
        `Request blocked by safety moderation (HTTP ${status} · ${errMeta.code})${detailSuffix}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (errMeta.code === 'data_residency_mismatch') {
    return new ApiError(
      'configuration',
      tr(
        `区域数据驻留不匹配（HTTP ${status} · data_residency_mismatch）：请检查区域端点（如 us/eu.api.openai.com）与模型驻留支持范围`,
        `Data residency mismatch (HTTP ${status} · data_residency_mismatch): verify the regional endpoint (e.g. us/eu.api.openai.com) and model availability.`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (errMeta.type === 'image_generation_user_error') {
    return new ApiError(
      'configuration',
      tr(
        `生图参数或约束校验失败（HTTP ${status} · image_generation_user_error${errMeta.code ? ` / ${errMeta.code}` : ''}），请调整参数后重试`,
        `Image generation parameter/constraint error (HTTP ${status} · image_generation_user_error${errMeta.code ? ` / ${errMeta.code}` : ''}). Adjust parameters before retrying.`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404 && errMeta.code === 'model_not_found') {
    return new ApiError(
      'configuration',
      tr(
        '目标模型不存在或已停服（HTTP 404 · model_not_found），请检查模型 ID（如改用 gpt-image-2.6-sunburst / 2.5）',
        'Model not found or shut down (HTTP 404 · model_not_found). Check the model ID (e.g. switch to gpt-image-2.6-sunburst / 2.5).',
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429 && errMeta.code === 'rate_limit_exceeded') {
    const retryAfter = headers.get('retry-after')?.trim()
    return new ApiError(
      'api',
      tr(
        `触发接口速率限制（HTTP 429 · rate_limit_exceeded${retryAfter ? `，建议 ${retryAfter}s 后重试` : ''}）`,
        `Rate limit exceeded (HTTP 429 · rate_limit_exceeded${retryAfter ? `, retry after ${retryAfter}s` : ''})`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

/** OpenAI Images / OpenRouter Images SSE 状态机 */
export function createOpenAiImagesSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let completedResponse: unknown = null
  const completedItems: Record<string, unknown>[] = []
  const textChunkParts: string[] = []
  const partials = new Map<number, Record<string, unknown>>()
  let lastError: unknown = null

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (evtType === 'keepalive') {
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (evtType === 'image_generation.text_chunk') {
        if (evt.phase === 'content' && typeof evt.text === 'string' && evt.text) {
          textChunkParts.push(evt.text)
        }
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (evtType === 'image_generation.completed' || evtType === 'image_edit.completed') {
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
                : partials.size
          partials.set(idx, evt)
          notifySseEvent(onSseEvent, evtType, evt, extractSsePartialImage(evt))
        }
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
      if (textChunkParts.length > 0 && !lastError) {
        const assembled = textChunkParts.join('')
        if (assembled.trim()) {
          return {
            data: [{ b64_json: utf8ToBase64(assembled), media_type: 'image/svg+xml' }],
          }
        }
      }
      if (partials.size > 0) {
        return {
          data: [...partials.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item),
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

/** OpenAI / xAI Responses API SSE 状态机 (04 §4.5.2 & §4.5.4) */
export function createResponsesSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let completedResponse: unknown = null
  const collectedOutputs: Record<string, unknown>[] = []
  const responsesPartials = new Map<number, Record<string, unknown>>()
  let isResponsesStream = false
  let responsesTerminalEvent: string | null = null
  let responsesTerminalPayload: Record<string, unknown> | null = null
  let responsesResponseId = ''
  let responsesLastSeq: number | null = null
  let lastError: unknown = null

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      // 04 §4.5.4：keepalive 仅连接保活，sequence_number 为局部计数器，严禁写入续传游标
      if (evtType === 'keepalive') {
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (evtType.startsWith('response.')) {
        isResponsesStream = true
        if (typeof evt.sequence_number === 'number' && Number.isFinite(evt.sequence_number)) {
          responsesLastSeq = evt.sequence_number
        }
        if (evt.response && typeof evt.response === 'object' && !Array.isArray(evt.response)) {
          const respObj = evt.response as Record<string, unknown>
          if (typeof respObj.id === 'string' && respObj.id.trim()) {
            responsesResponseId = respObj.id.trim()
          }
        }
      }
      if (
        (evtType === 'response.completed' || evtType === 'response.done') &&
        evt.response &&
        typeof evt.response === 'object'
      ) {
        responsesTerminalEvent = evtType
        completedResponse = evt.response
        notifySseEvent(onSseEvent, evtType, evt)
        return true
      }
      if (
        evtType === 'response.failed' ||
        evtType === 'response.incomplete' ||
        evtType === 'response.cancelled'
      ) {
        responsesTerminalEvent = evtType
        const fallbackStatus = evtType.slice('response.'.length)
        if (evt.response && typeof evt.response === 'object' && !Array.isArray(evt.response)) {
          const respObj = evt.response as Record<string, unknown>
          responsesTerminalPayload = {
            ...respObj,
            status: typeof respObj.status === 'string' ? respObj.status : fallbackStatus,
          }
          lastError = respObj.error || respObj.incomplete_details || respObj
        } else {
          responsesTerminalPayload = {
            status: fallbackStatus,
            ...(responsesResponseId ? { id: responsesResponseId } : {}),
            ...(evt.error !== undefined ? { error: evt.error } : { error: evt }),
          }
          lastError = evt.error || evt
        }
        notifySseEvent(onSseEvent, evtType, evt)
        return true
      }
      if (evtType === 'response.output_item.done' && evt.item && typeof evt.item === 'object') {
        collectedOutputs.push(evt.item as Record<string, unknown>)
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (
        evtType === 'response.image_generation_call.partial_image' &&
        typeof evt.partial_image_b64 === 'string'
      ) {
        const idx =
          typeof evt.partial_image_index === 'number'
            ? evt.partial_image_index
            : responsesPartials.size
        responsesPartials.set(idx, {
          type: 'image_generation_call',
          result: evt.partial_image_b64,
          output_format: evt.output_format,
        })
        notifySseEvent(onSseEvent, evtType, evt, extractSsePartialImage(evt))
        return false
      }
      if (
        (evt.type === 'image_generation_call' || evt.type === 'openrouter:image_generation') &&
        (typeof evt.result === 'string' ||
          typeof evt.imageUrl === 'string' ||
          typeof evt.imageB64 === 'string')
      ) {
        collectedOutputs.push(evt)
        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }
      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        lastError = evt.error || evt
        if (isResponsesStream) {
          responsesTerminalEvent = 'error'
          responsesTerminalPayload = {
            status: 'failed',
            ...(responsesResponseId ? { id: responsesResponseId } : {}),
            error: evt.error || evt,
          }
        }
        notifySseEvent(onSseEvent, evtType || 'error', evt)
        return true
      }
      notifySseEvent(onSseEvent, evtType, evt)
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (completedResponse) return completedResponse
      // 04 §4.5.2 铁律 1：收到终态错误事件时严禁用中途 partial_image 冒充成功
      if (responsesTerminalPayload) return responsesTerminalPayload
      // 04 §4.5.2 铁律 2：Responses SSE 未收终态即断流，标记供上层报错或续传
      if (isResponsesStream && !responsesTerminalEvent) {
        return {
          __responsesStreamIncomplete: true,
          ...(responsesResponseId ? { id: responsesResponseId } : {}),
          ...(responsesLastSeq != null ? { __lastSequenceNumber: responsesLastSeq } : {}),
          ...(collectedOutputs.length > 0 ? { output: collectedOutputs } : {}),
          ...(lastError ? { error: lastError } : {}),
        }
      }
      if (collectedOutputs.length > 0) return { output: collectedOutputs }
      if (responsesPartials.size > 0) {
        return {
          output: [...responsesPartials.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([, item]) => item),
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

export function extractResponsesOutputImages(
  raw: unknown,
  outputFormat?: string,
): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object' || !Array.isArray(r.output)) return []
  const { images, push } = createImageCollector()
  for (const item of r.output as unknown[]) {
    if (typeof item === 'string') {
      push(item)
      continue
    }
    const obj = item as Record<string, unknown>
    if (
      obj?.type === 'image_generation_call' &&
      obj.status !== 'failed' &&
      typeof obj.result === 'string' &&
      obj.result.trim()
    ) {
      const rawB64 = obj.result.trim()
      if (rawB64.startsWith('data:') || /^https?:\/\//i.test(rawB64)) {
        push(rawB64)
      } else {
        const inferredFormat =
          obj.output_format ||
          outputFormat ||
          (rawB64.startsWith('/9j/')
            ? 'jpeg'
            : rawB64.startsWith('UklGR')
              ? 'webp'
              : rawB64.startsWith('R0lGOD')
                ? 'gif'
                : 'png')
        const mime = imageMimeType(String(inferredFormat))
        push(`data:${mime};base64,${rawB64}`, true)
      }
    }
    // 02 §2.3.4：OpenRouter /api/v1/responses 服务端工具 openrouter:image_generation 结构化产物
    if (obj?.type === 'openrouter:image_generation' && obj.status !== 'failed') {
      const pushServerToolImg = (val: unknown) => {
        if (typeof val !== 'string' || !val.trim()) return
        const trimmed = val.trim()
        if (trimmed.startsWith('data:') || /^https?:\/\//i.test(trimmed)) {
          push(trimmed)
        } else {
          const mime = imageMimeType(String(outputFormat || 'png'))
          push(`data:${mime};base64,${trimmed}`, true)
        }
      }
      if (typeof obj.result === 'string' && obj.result.trim()) {
        pushServerToolImg(obj.result)
      } else if (typeof obj.imageUrl === 'string' && obj.imageUrl.trim()) {
        pushServerToolImg(obj.imageUrl)
      } else if (typeof obj.imageB64 === 'string' && obj.imageB64.trim()) {
        pushServerToolImg(obj.imageB64)
      }
    }
    if (Array.isArray(obj?.content)) {
      for (const c of obj.content as Record<string, unknown>[]) {
        const imgUrl = c?.image_url || c?.imageUrl
        if (typeof imgUrl === 'string') push(imgUrl)
        else if (
          imgUrl &&
          typeof imgUrl === 'object' &&
          typeof (imgUrl as Record<string, unknown>).url === 'string'
        ) {
          push((imgUrl as Record<string, unknown>).url)
        } else if (typeof c?.url === 'string') push(c.url)
        else if (typeof c?.image === 'string') push(c.image)
        else if (typeof c?.b64_json === 'string') push(`data:image/png;base64,${c.b64_json}`, true)
      }
    }
  }
  return images
}

export function extractOpenAiRevisedPrompt(raw: unknown): string | null {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return null
  const { push, done } = createRevisedPromptCollector()
  if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      push(item?.revised_prompt)
    }
  }
  if (Array.isArray(r.output)) {
    for (const item of r.output as unknown[]) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>
        push(
          obj.revised_prompt ||
            obj.revisedPrompt ||
            (obj.type === 'image_generation_call' || obj.type === 'openrouter:image_generation'
              ? obj.prompt
              : undefined),
        )
      }
    }
  }
  return done()
}

export const openaiImagesHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseOpenAiHttpError(status, headers, rawText),
  createSseParser: createOpenAiImagesSseParser,
  extractImages: (raw, requestedFormat) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return []
    return extractDataArrayImages(r, requestedFormat, false)
  },
  extractRevisedPrompt: extractOpenAiRevisedPrompt,
}

export const openaiResponsesHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseOpenAiHttpError(status, headers, rawText),
  createSseParser: createResponsesSseParser,
  extractImages: (raw, requestedFormat) => {
    const imgs = extractResponsesOutputImages(raw, requestedFormat)
    if (imgs.length) return imgs
    const r = raw as Record<string, unknown> | null | undefined
    return r && typeof r === 'object' ? extractDataArrayImages(r, requestedFormat, false) : []
  },
  extractRevisedPrompt: extractOpenAiRevisedPrompt,
}
