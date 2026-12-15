import {
  isBflUrl,
  isDashScopeUrl,
  isFalUrl,
  isGeminiDeveloperApiUrl,
  isMicrosoftMaiEndpointUrl,
  isMiniMaxContextIrEndpointUrl,
  isMiniMaxLegacyEndpointUrl,
  isMiniMaxUrl,
  isRecraftUrl,
  isReplicateUrl,
  isVertexAiUrl,
  isVolcengineArkUrl,
  isXaiUrl,
} from '../endpoints'
import {
  ApiError,
  extractGenericImages,
  extractGenericRevisedPrompt,
  requestTransportJson,
  runSseParserOnText,
  type RequestHooks,
  type RequestJsonOptions,
  type SseEventParser,
  type SseProgressEvent,
} from '../http'
import type { ExtractedImage } from '../types'
import { bflHooks, extractBflImages, parseBflHttpError } from './bfl'
import { createChatSseParser, extractChatChoiceImages } from './chat'
import {
  createDashScopeSseParser,
  extractDashScopeImages,
  extractDashScopeRevisedPrompt,
  parseDashScopeHttpError,
} from './dashscope'
import { extractFalImages, parseFalHttpError } from './fal'
import { createGeminiSseParser, extractGeminiImages, parseGeminiHttpError } from './gemini'
import {
  extractDataArrayImages,
  getRequestHeaderValue,
  hasRequestHeader,
  parseStandardErrorEnvelope,
} from './helpers'
import {
  createOpenAiImagesSseParser,
  createResponsesSseParser,
  extractOpenAiRevisedPrompt,
  extractResponsesOutputImages,
  parseOpenAiHttpError,
} from './openai'
import { openrouterHooks, parseOpenRouterHttpError } from './openrouter'
import { parseMicrosoftMaiHttpError } from './microsoft'
import {
  createMiniMaxH3SseParser,
  extractMiniMaxLegacyImages,
  parseMiniMaxHttpError,
} from './minimax'
import { parseRecraftHttpError, parseRecraftMultipartResponse } from './recraft'
import { extractReplicateImages, parseReplicateHttpError } from './replicate'
import { createSeedreamSseParser, parseSeedreamHttpError } from './seedream'
import { parseTogetherHttpError } from './together'
import { parseXaiHttpError } from './xai'

function isMiniMaxRequestContext(url: string): boolean {
  return isMiniMaxUrl(url) || isMiniMaxLegacyEndpointUrl(url) || isMiniMaxContextIrEndpointUrl(url)
}

function isBflRequestContext(url: string, headers?: Record<string, string>): boolean {
  return isBflUrl(url) || hasRequestHeader(headers, 'x-key')
}

function isFalRequestContext(url: string, headers?: Record<string, string>): boolean {
  if (isFalUrl(url)) return true
  const auth = getRequestHeaderValue(headers, 'authorization').trim()
  return /^key\s+\S+/i.test(auth)
}

function isReplicateRequestContext(url: string, headers?: Record<string, string>): boolean {
  if (isReplicateUrl(url)) return true
  if (hasRequestHeader(headers, 'cancel-after')) return true
  if (/^wait(?:=\d+)?$/i.test(getRequestHeaderValue(headers, 'prefer').trim())) return true
  const auth = getRequestHeaderValue(headers, 'authorization').trim()
  if (/^bearer\s+r8_/i.test(auth)) return true
  return /\/(?:models\/[^/]+\/[^/]+\/predictions|deployments\/[^/]+\/[^/]+\/predictions|predictions(?:\/[^/?#]+(?:\/cancel)?)?)(?:\?|$)/i.test(
    url,
  )
}

/**
 * 组合错误诊断（仅用于直接调用门面 `requestJson(url)` 且未指定渠道钩子的测试/兜底场景）。
 * 正常渠道执行器均直接绑定对应厂商的 `RequestHooks`，不依赖域名猜测。
 */
export function compatParseHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  url: string,
  requestHeaders?: Record<string, string>,
): ApiError | null {
  if (status === 401 || status === 403) {
    const togetherErr = parseTogetherHttpError(status, headers, rawText)
    if (togetherErr) return togetherErr

    const dashErr = parseDashScopeHttpError(status, headers, rawText, url, isDashScopeUrl(url))
    if (dashErr) return dashErr

    const arkErr = parseSeedreamHttpError(status, headers, rawText, url, isVolcengineArkUrl(url))
    if (arkErr) return arkErr

    if (status === 403) {
      const orErr = parseOpenRouterHttpError(status, headers, rawText, url)
      if (orErr) return orErr

      const errMeta = parseStandardErrorEnvelope(rawText)
      if (
        isGeminiDeveloperApiUrl(url) ||
        isVertexAiUrl(url) ||
        errMeta?.status === 'PERMISSION_DENIED'
      ) {
        const gemErr = parseGeminiHttpError(status, headers, rawText, url)
        if (gemErr) return gemErr
      }
    }

    if (isXaiUrl(url)) return parseXaiHttpError(status, headers, rawText, url)
    if (isMicrosoftMaiEndpointUrl(url)) return parseMicrosoftMaiHttpError(status, headers, rawText, url)
    if (isMiniMaxRequestContext(url)) return parseMiniMaxHttpError(status, headers, rawText, url)
    if (isRecraftUrl(url)) return parseRecraftHttpError(status, headers, rawText, url)
    if (isBflRequestContext(url, requestHeaders)) return parseBflHttpError(status, headers, rawText)
    if (isFalRequestContext(url, requestHeaders)) return parseFalHttpError(status, headers, rawText)
    if (isReplicateRequestContext(url, requestHeaders)) {
      return parseReplicateHttpError(status, headers, rawText)
    }
    return null
  }

  if (status === 402) {
    if (isMiniMaxRequestContext(url)) return parseMiniMaxHttpError(status, headers, rawText, url)
    const orErr = parseOpenRouterHttpError(status, headers, rawText, url)
    if (orErr) return orErr
    if (isBflRequestContext(url, requestHeaders)) return parseBflHttpError(status, headers, rawText)
    if (isReplicateRequestContext(url, requestHeaders)) {
      return parseReplicateHttpError(status, headers, rawText)
    }
    return null
  }

  if (isXaiUrl(url)) {
    const xaiErr = parseXaiHttpError(status, headers, rawText, url)
    if (xaiErr) return xaiErr
  }
  if (isMicrosoftMaiEndpointUrl(url)) {
    const maiErr = parseMicrosoftMaiHttpError(status, headers, rawText, url)
    if (maiErr) return maiErr
  }
  if (isMiniMaxRequestContext(url)) {
    const mmErr = parseMiniMaxHttpError(status, headers, rawText, url)
    if (mmErr) return mmErr
  }
  if (isRecraftUrl(url)) {
    const recraftErr = parseRecraftHttpError(status, headers, rawText, url)
    if (recraftErr) return recraftErr
  }
  if (isBflRequestContext(url, requestHeaders)) {
    const bflErr = parseBflHttpError(status, headers, rawText)
    if (bflErr) return bflErr
  }
  if (isFalRequestContext(url, requestHeaders)) {
    const falErr = parseFalHttpError(status, headers, rawText)
    if (falErr) return falErr
  }
  if (isReplicateRequestContext(url, requestHeaders)) {
    const repErr = parseReplicateHttpError(status, headers, rawText)
    if (repErr) return repErr
  }

  const openAiErr = parseOpenAiHttpError(status, headers, rawText)
  if (openAiErr) return openAiErr

  const arkErr = parseSeedreamHttpError(status, headers, rawText, url, isVolcengineArkUrl(url))
  if (arkErr) return arkErr

  const dashErr = parseDashScopeHttpError(status, headers, rawText, url, isDashScopeUrl(url))
  if (dashErr) return dashErr

  const errMeta = parseStandardErrorEnvelope(rawText)
  if (
    isGeminiDeveloperApiUrl(url) ||
    isVertexAiUrl(url) ||
    ['INVALID_ARGUMENT', 'NOT_FOUND', 'RESOURCE_EXHAUSTED', 'UNAVAILABLE'].includes(
      errMeta?.status || '',
    )
  ) {
    const gemErr = parseGeminiHttpError(status, headers, rawText, url)
    if (gemErr) return gemErr
  }

  const orTailErr = parseOpenRouterHttpError(status, headers, rawText, url)
  if (orTailErr) return orTailErr

  return null
}

/**
 * 组合 SSE 状态机门面（仅用于 `parseSseEventStreamPayload` 与未指定渠道钩子的直接 `requestJson` 调用）。
 * 按事件特征自动锁定向对应的 6 套渠道状态机分发。
 */
export function createCompatSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let activeKind:
    | 'responses'
    | 'seedream'
    | 'minimax'
    | 'images'
    | 'gemini'
    | 'chat'
    | 'dashscope'
    | null = null
  let activeParser: SseEventParser | null = null

  const selectParser = (
    evt: Record<string, unknown>,
    eventName: string,
  ): SseEventParser | null => {
    const evtType =
      typeof evt.type === 'string' && evt.type
        ? evt.type
        : typeof evt.event_type === 'string' && evt.event_type
          ? evt.event_type
          : eventName

    if (evtType === 'keepalive' && activeParser) return activeParser

    if (
      evtType.startsWith('response.') ||
      evt.type === 'image_generation_call' ||
      evt.type === 'openrouter:image_generation'
    ) {
      if (!activeParser || activeKind !== 'responses') {
        activeKind = 'responses'
        activeParser = createResponsesSseParser(onSseEvent)
      }
      return activeParser
    }

    if (
      evtType === 'image_edit.partial_succeeded' ||
      evtType === 'image_edit.partial_failed' ||
      ((evtType === 'image_generation.partial_succeeded' ||
        evtType === 'image_generation.partial_failed') &&
        (typeof evt.output_format === 'string' ||
          typeof evt.revised_prompt === 'string' ||
          typeof evt.request_id === 'string' ||
          (typeof evt.model === 'string' && /minimax-h3/i.test(evt.model))))
    ) {
      if (!activeParser || activeKind !== 'minimax') {
        activeKind = 'minimax'
        activeParser = createMiniMaxH3SseParser(onSseEvent)
      }
      return activeParser
    }

    if (
      evtType === 'image_generation.partial_succeeded' ||
      evtType === 'image_generation.partial_failed'
    ) {
      if (!activeParser || activeKind !== 'seedream') {
        activeKind = 'seedream'
        activeParser = createSeedreamSseParser(onSseEvent)
      }
      return activeParser
    }

    if (
      evtType === 'image_generation.text_chunk' ||
      evtType === 'image_generation.completed' ||
      evtType === 'image_edit.completed' ||
      evtType === 'image_generation.failed' ||
      evtType === 'image_edit.failed' ||
      evtType === 'image_generation.partial_image' ||
      evtType === 'image_edit.partial_image'
    ) {
      if (!activeParser) {
        activeKind = 'images'
        activeParser = createOpenAiImagesSseParser(onSseEvent)
      }
      return activeParser
    }

    if (
      evtType === 'interaction.created' ||
      evtType === 'interaction.status_update' ||
      evtType === 'interaction.completed' ||
      evtType === 'step.start' ||
      evtType === 'step.delta' ||
      evtType === 'step.stop' ||
      Array.isArray(evt.candidates) ||
      (evt.promptFeedback &&
        typeof evt.promptFeedback === 'object' &&
        !Array.isArray(evt.promptFeedback))
    ) {
      if (!activeParser || activeKind !== 'gemini') {
        activeKind = 'gemini'
        activeParser = createGeminiSseParser(onSseEvent)
      }
      return activeParser
    }

    if (Array.isArray(evt.choices)) {
      if (!activeParser || activeKind !== 'chat') {
        activeKind = 'chat'
        activeParser = createChatSseParser(onSseEvent)
      }
      return activeParser
    }

    if (evt.output && typeof evt.output === 'object') {
      if (!activeParser || activeKind !== 'dashscope') {
        activeKind = 'dashscope'
        activeParser = createDashScopeSseParser(onSseEvent)
      }
      return activeParser
    }

    return activeParser
  }

  let fallbackError: unknown = null

  return {
    onEvent(evt, meta) {
      const target = selectParser(evt, meta.event)
      if (target) {
        return target.onEvent(evt, meta)
      }
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : meta.event
      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        fallbackError = evt.error || evt
        if (onSseEvent) {
          try {
            onSseEvent({ type: evtType || 'error', data: evt })
          } catch {
            // ignore
          }
        }
        return true
      }
      if (typeof evt.code === 'string' && typeof evt.message === 'string') {
        fallbackError = evt
        return true
      }
      return false
    },
    finalize(fallback) {
      if (activeParser) return activeParser.finalize(fallback)
      if (fallbackError) return { error: fallbackError }
      return fallback.lastParsed || { rawSse: fallback.rawPreview }
    },
  }
}

/**
 * 组合提图门面（向后兼容 `extractImagesFromPayload` 公共导出与现有单测）
 */
export function extractImagesFromPayload(
  raw: unknown,
  outputFormat?: string,
  options?: { skipChatMarkdown?: boolean },
): ExtractedImage[] {
  if (Array.isArray(raw)) {
    const arrImgs = extractGenericImages(raw, outputFormat)
    if (arrImgs.length) return arrImgs
  }
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []

  // 1. OpenAI / Ark / DashScope / xAI / Recraft / Together / MiniMax H3: data[] (含 xAI respect_moderation 过滤)
  const fromData = extractDataArrayImages(r, outputFormat, true)
  if (fromData.length) return fromData

  // 1b. MiniMax Legacy /v1/image_generation: data.{image_urls, image_base64}
  const fromMiniMaxLegacy = extractMiniMaxLegacyImages(raw, outputFormat)
  if (fromMiniMaxLegacy.length) return fromMiniMaxLegacy

  // 2 & 3. Google Gemini candidates / Imagen predictions / Interactions steps
  const fromGemini = extractGeminiImages(raw, outputFormat)
  if (fromGemini.length) return fromGemini

  // 4. OpenAI Responses output[] / DashScope output.{choices,results} / Replicate output
  const fromResponses = extractResponsesOutputImages(raw, outputFormat)
  if (fromResponses.length) return fromResponses
  const fromDashScope = extractDashScopeImages(raw, outputFormat)
  if (fromDashScope.length) return fromDashScope
  const fromReplicate = extractReplicateImages(raw)
  if (fromReplicate.length) return fromReplicate

  // 5. Chat Completions 4-tier
  const fromChat = extractChatChoiceImages(raw, outputFormat, options)
  if (fromChat.length) return fromChat

  // 6. BFL result.sample / samples[]
  const fromBfl = extractBflImages(raw)
  if (fromBfl.length) return fromBfl

  // 7. fal.ai / OpenRouter async urls[] / generic fallback
  const fromFal = extractFalImages(raw, outputFormat)
  if (fromFal.length) return fromFal

  const fromOr = openrouterHooks.extractImages?.(raw, outputFormat) || []
  if (fromOr.length) return fromOr

  return extractGenericImages(raw, outputFormat)
}

/**
 * 组合改写提示词提取门面（向后兼容 `extractRevisedPromptFromPayload` 公共导出）
 */
export function extractRevisedPromptFromPayload(raw: unknown): string | null {
  const parts: string[] = []
  const seen = new Set<string>()
  const add = (val: string | null | undefined) => {
    if (!val) return
    for (const seg of val.split('\n\n')) {
      const clean = seg.trim()
      if (!clean || seen.has(clean)) continue
      seen.add(clean)
      parts.push(clean)
    }
  }
  add(extractGenericRevisedPrompt(raw))
  add(bflHooks.extractRevisedPrompt?.(raw))
  add(extractOpenAiRevisedPrompt(raw))
  add(extractDashScopeRevisedPrompt(raw))
  // predictions[].prompt
  const r = raw as Record<string, unknown> | null | undefined
  if (r && typeof r === 'object' && Array.isArray(r.predictions)) {
    for (const pred of r.predictions as Record<string, unknown>[]) {
      if (typeof pred?.prompt === 'string') add(pred.prompt)
    }
  }
  return parts.length > 0 ? parts.join('\n\n') : null
}

export const compatAllChannelsHooks: RequestHooks = {
  parseError: compatParseHttpError,
  createSseParser: createCompatSseParser,
  parseResponse: parseRecraftMultipartResponse,
  extractImages: extractImagesFromPayload,
  extractRevisedPrompt: extractRevisedPromptFromPayload,
}

export function parseSseEventStreamPayload(
  rawText: string,
  onSseEvent?: (evt: SseProgressEvent) => void,
): unknown {
  return runSseParserOnText(rawText, createCompatSseParser(onSseEvent))
}

export async function requestJson(
  url: string,
  options: RequestJsonOptions = {},
): Promise<unknown> {
  return requestTransportJson(url, {
    ...options,
    hooks: options.hooks ?? compatAllChannelsHooks,
  })
}
