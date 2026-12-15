import { imageMimeType } from '@/storage/imageMeta'
import type { RequestHooks, SseEventParser, SseProgressEvent } from '../http'
import type { ExtractedImage } from '../types'
import { createImageCollector, createRevisedPromptCollector, notifySseEvent } from './helpers'
import { parseOpenRouterHttpError } from './openrouter'

/** Chat Completions SSE 状态机 (`chat.completion.chunk`) */
export function createChatSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  const chatChoices = new Map<
    number,
    {
      contentParts: string[]
      contentBlocks: unknown[]
      images: unknown[]
      reasoningDetails: unknown[]
      finishReason: string | null
    }
  >()
  let lastUsage: Record<string, unknown> | null = null
  let lastError: unknown = null

  return {
    onEvent(evt, { event }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (evt.usage && typeof evt.usage === 'object' && !Array.isArray(evt.usage)) {
        lastUsage = evt.usage as Record<string, unknown>
      }
      if (Array.isArray(evt.choices)) {
        let hasErrorFinish = false
        for (const ch of evt.choices as Record<string, unknown>[]) {
          if (ch.finish_reason === 'error') hasErrorFinish = true
          const idx = typeof ch.index === 'number' ? ch.index : 0
          let acc = chatChoices.get(idx)
          if (!acc) {
            acc = {
              contentParts: [],
              contentBlocks: [],
              images: [],
              reasoningDetails: [],
              finishReason: null,
            }
            chatChoices.set(idx, acc)
          }
          if (typeof ch.finish_reason === 'string' && ch.finish_reason) {
            acc.finishReason = ch.finish_reason
          }
          const delta = (ch.delta || ch.message) as Record<string, unknown> | undefined
          if (delta && typeof delta === 'object') {
            if (Array.isArray(delta.images)) acc.images.push(...delta.images)
            if (Array.isArray(delta.content)) {
              acc.contentBlocks.push(...delta.content)
            } else if (typeof delta.content === 'string') {
              acc.contentParts.push(delta.content)
            }
            if (Array.isArray(delta.reasoning_details)) {
              acc.reasoningDetails.push(...delta.reasoning_details)
            }
          }
        }
        if (evt.error !== undefined && evt.error !== null) {
          lastError = evt.error
        }
        notifySseEvent(onSseEvent, evtType || 'chat.completion.chunk', evt)
        return hasErrorFinish || lastError != null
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
      if (chatChoices.size > 0) {
        const choices = [...chatChoices.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([index, acc]) => {
            const contentValue =
              acc.contentBlocks.length > 0 ? acc.contentBlocks : acc.contentParts.join('')
            return {
              index,
              message: {
                role: 'assistant',
                content: contentValue,
                ...(acc.images.length > 0 ? { images: acc.images } : {}),
                ...(acc.reasoningDetails.length > 0
                  ? { reasoning_details: acc.reasoningDetails }
                  : {}),
              },
              ...(acc.finishReason ? { finish_reason: acc.finishReason } : {}),
            }
          })
        const hasUsefulChoice = choices.some(
          (c) =>
            (Array.isArray(c.message.images) && c.message.images.length > 0) ||
            (Array.isArray(c.message.content) && c.message.content.length > 0) ||
            (typeof c.message.content === 'string' && c.message.content.trim().length > 0) ||
            c.finish_reason === 'content_filter',
        )
        if (hasUsefulChoice || !lastError) {
          return {
            choices,
            ...(lastUsage ? { usage: lastUsage } : {}),
            ...(lastError ? { error: lastError } : {}),
          }
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

/**
 * 03 §3.4：Chat Completions 严格 4 级优先级提取（message/delta.images -> content[] -> Markdown Data URI -> Markdown https URL）
 */
export function extractChatChoiceImages(
  raw: unknown,
  outputFormat?: string,
  options?: { skipChatMarkdown?: boolean },
): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object' || !Array.isArray(r.choices)) return []
  const { images, push } = createImageCollector()

  const choiceMsgs: Record<string, unknown>[] = []
  for (const choice of r.choices as Record<string, unknown>[]) {
    const msg = (choice?.message || choice?.delta) as Record<string, unknown> | undefined
    if (msg && typeof msg === 'object') choiceMsgs.push(msg)
  }

  // 格式 1：扩展 message.images[] / delta.images[]
  for (const msg of choiceMsgs) {
    if (!Array.isArray(msg.images)) continue
    for (const img of msg.images as unknown[]) {
      if (typeof img === 'string') push(img)
      else if (img && typeof img === 'object') {
        const o = img as Record<string, unknown>
        if (typeof o.image_url === 'string') push(o.image_url)
        else if (typeof o.b64_json === 'string') {
          push(
            `data:${imageMimeType(String(o.mime_type || outputFormat || 'png'))};base64,${o.b64_json}`,
            true,
          )
        } else {
          const inner = o.image_url as Record<string, unknown> | undefined
          push(inner?.url || o.url || o.image)
        }
      }
    }
  }
  if (images.length) return images

  // 格式 2：多模态 content 分片数组
  for (const msg of choiceMsgs) {
    if (!Array.isArray(msg.content)) continue
    for (const part of msg.content as Record<string, unknown>[]) {
      if (!part || typeof part !== 'object') continue
      if (typeof part.image === 'string') {
        push(part.image)
      } else if (part.image_url !== undefined) {
        const iu = part.image_url
        push(typeof iu === 'string' ? iu : (iu as Record<string, unknown> | undefined)?.url)
      } else if (typeof part.url === 'string') {
        push(part.url)
      } else if (typeof part.b64_json === 'string') {
        push(
          `data:${imageMimeType(String(part.mime_type || outputFormat || 'png'))};base64,${part.b64_json}`,
          true,
        )
      }
    }
  }
  if (images.length) return images

  // 03 §3.2 模式 2 & §3.4.5：openrouter:image_generation 服务端工具严禁从正文提取 Markdown 图片链接
  const usageObj =
    r.usage && typeof r.usage === 'object' && !Array.isArray(r.usage)
      ? (r.usage as Record<string, unknown>)
      : null
  const skipMarkdown =
    options?.skipChatMarkdown === true || usageObj?.server_tool_use_details != null

  if (!skipMarkdown) {
    // 格式 3：字符串 content 中的 Markdown Data URI Base64
    const dataUriRe =
      /!\[[^\]]*\]\((data:image\/[a-zA-Z0-9.+-]+(?:;[^;,)]+)*;base64,[A-Za-z0-9+/=]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g
    for (const msg of choiceMsgs) {
      if (typeof msg.content !== 'string') continue
      for (const match of msg.content.matchAll(dataUriRe)) {
        push(match[1], true)
      }
    }
    if (images.length) return images

    // 格式 4：字符串 content 中的 Markdown 远程图片链接（绝不匹配相对路径）
    const remoteUrlRe = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g
    for (const msg of choiceMsgs) {
      if (typeof msg.content !== 'string') continue
      for (const match of msg.content.matchAll(remoteUrlRe)) {
        push(match[1])
      }
    }
  }
  return images
}

export const chatImageHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) => parseOpenRouterHttpError(status, headers, rawText, url),
  createSseParser: createChatSseParser,
  extractImages: (raw, requestedFormat, options) =>
    extractChatChoiceImages(raw, requestedFormat, options),
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
    return done()
  },
}
