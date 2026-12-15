import { imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { isVertexAiUrl } from '../endpoints'
import { ApiError, type RequestHooks, type SseEventParser, type SseProgressEvent } from '../http'
import type { ExtractedImage } from '../types'
import {
  createImageCollector,
  createRevisedPromptCollector,
  notifySseEvent,
  parseStandardErrorEnvelope,
} from './helpers'

export function parseGeminiHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  url: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const msgDetail = errMeta?.message ? `：${errMeta.message.slice(0, 280)}` : ''
  const grpcStatus = errMeta?.status || ''

  if (status === 403) {
    const isVertex = isVertexAiUrl(url)
    const msgHint = errMeta?.message ? `：${errMeta.message.slice(0, 240)}` : ''
    return new ApiError(
      'auth',
      isVertex
        ? tr(
            `Google Vertex AI 权限不足（HTTP 403 · PERMISSION_DENIED）：请确认已开通结算并授予 roles/aiplatform.user（使用 GCS 读写还需 roles/storage.objectViewer / objectCreator）${msgHint}`,
            `Google Vertex AI permission denied (HTTP 403 · PERMISSION_DENIED): check billing and roles/aiplatform.user (and roles/storage.objectViewer/objectCreator for GCS)${msgHint}`,
          )
        : tr(
            `Google Gemini API 权限拒绝（HTTP 403 · PERMISSION_DENIED）：全部 6 款 Nano Banana 生图模型均无免费层，请确认 API Key 所属项目已升级 Paid Tier${msgHint}`,
            `Google Gemini API permission denied (HTTP 403 · PERMISSION_DENIED): all 6 Nano Banana image models require a Paid Tier billing account${msgHint}`,
          ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 400 && (grpcStatus === 'INVALID_ARGUMENT' || !grpcStatus)) {
    return new ApiError(
      'configuration',
      tr(
        `Google 参数或约束校验失败（HTTP 400 · INVALID_ARGUMENT）${msgDetail}`,
        `Google invalid parameter or constraint (HTTP 400 · INVALID_ARGUMENT)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 404 && (grpcStatus === 'NOT_FOUND' || !grpcStatus)) {
    return new ApiError(
      'configuration',
      tr(
        `Google 模型或区域端点不存在（HTTP 404 · NOT_FOUND）：NB3/2.1/3-Pro/3.1-Flash-Lite 仅支持 Vertex locations/global，virtual-try-on-001 仅支持单区域端点，或该旧版模型已停服${msgDetail}`,
        `Google model or endpoint not found (HTTP 404 · NOT_FOUND): NB3/2.1/3-Pro/3.1-Flash-Lite require Vertex locations/global, virtual-try-on-001 requires a regional endpoint, or the legacy model is shut down${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 429 && (grpcStatus === 'RESOURCE_EXHAUSTED' || !grpcStatus)) {
    const retryAfter = headers.get('retry-after')?.trim()
    return new ApiError(
      'api',
      tr(
        `Google 配额或速率受限（HTTP 429 · RESOURCE_EXHAUSTED${retryAfter ? `，建议 ${retryAfter}s 后重试` : ''}）${msgDetail}`,
        `Google quota or rate limit exceeded (HTTP 429 · RESOURCE_EXHAUSTED${retryAfter ? `, retry after ${retryAfter}s` : ''})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 503 && (grpcStatus === 'UNAVAILABLE' || !grpcStatus)) {
    return new ApiError(
      'timeout',
      tr(
        `Google 服务端暂不可用或高分同步超时（HTTP 503 · UNAVAILABLE）：4K/8K 建议开启 SSE 流式 (:streamGenerateContent) 或配置 Vertex outputConfig 直写 GCS${msgDetail}`,
        `Google service unavailable or high-res sync timeout (HTTP 503 · UNAVAILABLE): enable SSE streaming (:streamGenerateContent) or Vertex outputConfig GCS direct write for 4K/8K${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

/** Google Gemini (:streamGenerateContent?alt=sse) & Interactions API SSE 状态机 */
export function createGeminiSseParser(
  onSseEvent?: (evt: SseProgressEvent) => void,
): SseEventParser {
  let sawGeminiSse = false
  const geminiParts: Record<string, unknown>[] = []
  let geminiFinishReason: string | null = null
  let geminiPromptFeedback: Record<string, unknown> | null = null
  let geminiGroundingMetadata: Record<string, unknown> | null = null
  let geminiUsageMetadata: Record<string, unknown> | null = null
  let geminiModelVersion = ''
  let geminiResponseId = ''

  let isInteractionsStream = false
  let interactionId = ''
  let interactionModel = ''
  let interactionStatus = ''
  let interactionContinuationToken = ''
  let interactionLastEventId = ''
  let interactionUsage: Record<string, unknown> | null = null
  const interactionErrors: unknown[] = []
  const interactionSteps = new Map<
    number,
    {
      id?: string
      type: string
      role?: string
      signature?: string
      summary: Record<string, unknown>[]
      content: Record<string, unknown>[]
    }
  >()
  let lastError: unknown = null

  return {
    onEvent(evt, { event, id }) {
      const evtType =
        typeof evt.type === 'string' && evt.type
          ? evt.type
          : typeof evt.event_type === 'string' && evt.event_type
            ? evt.event_type
            : event
      if (typeof evt.event_id === 'string' && evt.event_id.trim()) {
        interactionLastEventId = evt.event_id.trim()
      } else if (id) {
        interactionLastEventId = id
      }

      // Google Interactions API SSE (05 §5.5.4)
      if (
        evtType === 'interaction.created' ||
        evtType === 'interaction.status_update' ||
        evtType === 'interaction.completed' ||
        evtType === 'step.start' ||
        evtType === 'step.delta' ||
        evtType === 'step.stop'
      ) {
        isInteractionsStream = true
        const interObj =
          evt.interaction && typeof evt.interaction === 'object' && !Array.isArray(evt.interaction)
            ? (evt.interaction as Record<string, unknown>)
            : evt
        if (typeof interObj.id === 'string' && interObj.id.trim()) {
          interactionId = interObj.id.trim()
        }
        if (typeof interObj.model === 'string' && interObj.model.trim()) {
          interactionModel = interObj.model.trim()
        }
        if (typeof interObj.status === 'string' && interObj.status.trim()) {
          interactionStatus = interObj.status.trim()
        }
        if (typeof interObj.continuation_token === 'string' && interObj.continuation_token.trim()) {
          interactionContinuationToken = interObj.continuation_token.trim()
        }
        if (interObj.usage && typeof interObj.usage === 'object' && !Array.isArray(interObj.usage)) {
          interactionUsage = interObj.usage as Record<string, unknown>
        }
        if (Array.isArray(interObj.errors) && interObj.errors.length > 0) {
          interactionErrors.push(...interObj.errors)
        }

        if (evtType === 'step.start') {
          const idx = typeof evt.index === 'number' ? evt.index : interactionSteps.size
          const stepObj =
            evt.step && typeof evt.step === 'object' && !Array.isArray(evt.step)
              ? (evt.step as Record<string, unknown>)
              : {}
          interactionSteps.set(idx, {
            ...(typeof stepObj.id === 'string' ? { id: stepObj.id } : {}),
            type: typeof stepObj.type === 'string' && stepObj.type ? stepObj.type : 'model_output',
            ...(typeof stepObj.role === 'string' ? { role: stepObj.role } : {}),
            ...(typeof stepObj.signature === 'string' ? { signature: stepObj.signature } : {}),
            summary: Array.isArray(stepObj.summary)
              ? (stepObj.summary.filter((x) => x && typeof x === 'object') as Record<string, unknown>[])
              : [],
            content: Array.isArray(stepObj.content)
              ? (stepObj.content.filter((x) => x && typeof x === 'object') as Record<string, unknown>[])
              : [],
          })
          notifySseEvent(onSseEvent, evtType, evt)
          return false
        }

        if (evtType === 'step.delta') {
          const idx =
            typeof evt.index === 'number' ? evt.index : Math.max(0, interactionSteps.size - 1)
          const delta =
            evt.delta && typeof evt.delta === 'object' && !Array.isArray(evt.delta)
              ? (evt.delta as Record<string, unknown>)
              : evt
          let stepEntry = interactionSteps.get(idx)
          if (!stepEntry) {
            stepEntry = {
              type:
                delta.type === 'thought_summary' || delta.type === 'thought_signature'
                  ? 'thought'
                  : 'model_output',
              summary: [],
              content: [],
            }
            interactionSteps.set(idx, stepEntry)
          }
          if (delta.type === 'thought_signature' && typeof delta.signature === 'string') {
            stepEntry.signature = delta.signature
          } else if (delta.type === 'thought_signature' && typeof delta.text === 'string') {
            stepEntry.signature = delta.text
          } else if (delta.type === 'thought_summary' && typeof delta.text === 'string') {
            const lastSummary = stepEntry.summary[stepEntry.summary.length - 1]
            if (lastSummary && lastSummary.type === 'text' && typeof lastSummary.text === 'string') {
              lastSummary.text += delta.text
            } else {
              stepEntry.summary.push({ type: 'text', text: delta.text })
            }
          } else if (delta.type === 'text' && typeof delta.text === 'string') {
            const lastContent = stepEntry.content[stepEntry.content.length - 1]
            if (lastContent && lastContent.type === 'text' && typeof lastContent.text === 'string') {
              lastContent.text += delta.text
            } else {
              stepEntry.content.push({ type: 'text', text: delta.text })
            }
          } else if (delta.type === 'image') {
            const mime = imageMimeType(String(delta.mime_type || delta.mimeType || 'image/png'))
            stepEntry.content.push({
              type: 'image',
              mime_type: mime,
              ...(typeof delta.data === 'string' ? { data: delta.data } : {}),
              ...(typeof delta.uri === 'string' ? { uri: delta.uri } : {}),
            })
            const partialImg: ExtractedImage | undefined =
              typeof delta.data === 'string' && delta.data
                ? { kind: 'dataUrl', value: `data:${mime};base64,${delta.data}` }
                : typeof delta.uri === 'string' && /^https?:\/\//i.test(delta.uri)
                  ? { kind: 'url', value: delta.uri }
                  : undefined
            notifySseEvent(onSseEvent, evtType, evt, partialImg)
            return false
          }
          notifySseEvent(onSseEvent, evtType, evt)
          return false
        }

        if (evtType === 'interaction.completed') {
          if (!interactionStatus) interactionStatus = 'completed'
          if (interactionSteps.size === 0 && Array.isArray(interObj.steps)) {
            ;(interObj.steps as Record<string, unknown>[]).forEach((s, i) => {
              if (!s || typeof s !== 'object') return
              interactionSteps.set(i, {
                ...(typeof s.id === 'string' ? { id: s.id } : {}),
                type: typeof s.type === 'string' ? s.type : 'model_output',
                ...(typeof s.role === 'string' ? { role: s.role } : {}),
                ...(typeof s.signature === 'string' ? { signature: s.signature } : {}),
                summary: Array.isArray(s.summary)
                  ? (s.summary as Record<string, unknown>[])
                  : [],
                content: Array.isArray(s.content)
                  ? (s.content as Record<string, unknown>[])
                  : [],
              })
            })
          }
          notifySseEvent(onSseEvent, evtType, evt)
          return true
        }

        notifySseEvent(onSseEvent, evtType, evt)
        return false
      }

      if (evtType === 'error' || (evt.error !== undefined && evt.error !== null)) {
        lastError = evt.error || evt
        if (isInteractionsStream) {
          interactionStatus = 'failed'
          interactionErrors.push(evt.error || evt)
        }
        notifySseEvent(onSseEvent, evtType || 'error', evt)
        return true
      }

      // Google Gemini SSE (`:streamGenerateContent?alt=sse`, 05 §5.5.1 & §5.5.3)
      if (
        Array.isArray(evt.candidates) ||
        (evt.promptFeedback &&
          typeof evt.promptFeedback === 'object' &&
          !Array.isArray(evt.promptFeedback))
      ) {
        sawGeminiSse = true
        if (
          evt.promptFeedback &&
          typeof evt.promptFeedback === 'object' &&
          !Array.isArray(evt.promptFeedback)
        ) {
          geminiPromptFeedback = evt.promptFeedback as Record<string, unknown>
        }
        if (
          evt.usageMetadata &&
          typeof evt.usageMetadata === 'object' &&
          !Array.isArray(evt.usageMetadata)
        ) {
          geminiUsageMetadata = evt.usageMetadata as Record<string, unknown>
        }
        if (typeof evt.modelVersion === 'string' && evt.modelVersion) {
          geminiModelVersion = evt.modelVersion
        }
        if (typeof evt.responseId === 'string' && evt.responseId) {
          geminiResponseId = evt.responseId
        }
        if (Array.isArray(evt.candidates)) {
          for (const cand of evt.candidates as Record<string, unknown>[]) {
            if (typeof cand?.finishReason === 'string' && cand.finishReason) {
              geminiFinishReason = cand.finishReason
            }
            if (
              cand?.groundingMetadata &&
              typeof cand.groundingMetadata === 'object' &&
              !Array.isArray(cand.groundingMetadata)
            ) {
              geminiGroundingMetadata = cand.groundingMetadata as Record<string, unknown>
            }
            const content = cand?.content as Record<string, unknown> | undefined
            if (Array.isArray(content?.parts)) {
              for (const part of content.parts as Record<string, unknown>[]) {
                if (part?.thought === true) continue
                geminiParts.push(part)
              }
            }
          }
        }
        notifySseEvent(onSseEvent, evtType || 'gemini.candidate', evt)
        return false
      }

      notifySseEvent(onSseEvent, evtType, evt)
      return false
    },
    finalize({ lastParsed, rawPreview }) {
      if (isInteractionsStream) {
        const steps = [...interactionSteps.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, s]) => ({
            ...(s.id ? { id: s.id } : {}),
            type: s.type,
            ...(s.role ? { role: s.role } : {}),
            ...(s.signature ? { signature: s.signature } : {}),
            ...(s.summary.length > 0 ? { summary: s.summary } : {}),
            ...(s.content.length > 0 ? { content: s.content } : {}),
          }))
        return {
          ...(interactionId ? { id: interactionId } : {}),
          object: 'interaction',
          ...(interactionModel ? { model: interactionModel } : {}),
          status: interactionStatus || (lastError ? 'failed' : 'completed'),
          steps,
          ...(interactionUsage ? { usage: interactionUsage } : {}),
          ...(interactionErrors.length > 0 ? { errors: interactionErrors } : {}),
          ...(interactionContinuationToken
            ? { continuation_token: interactionContinuationToken }
            : {}),
          ...(interactionLastEventId ? { __lastEventId: interactionLastEventId } : {}),
        }
      }
      if (sawGeminiSse) {
        const candidate: Record<string, unknown> = {
          content: { parts: geminiParts },
          ...(geminiFinishReason ? { finishReason: geminiFinishReason } : {}),
          ...(geminiGroundingMetadata ? { groundingMetadata: geminiGroundingMetadata } : {}),
        }
        return {
          candidates:
            geminiParts.length > 0 || geminiFinishReason || geminiGroundingMetadata
              ? [candidate]
              : [],
          ...(geminiPromptFeedback ? { promptFeedback: geminiPromptFeedback } : {}),
          ...(geminiUsageMetadata ? { usageMetadata: geminiUsageMetadata } : {}),
          ...(geminiModelVersion ? { modelVersion: geminiModelVersion } : {}),
          ...(geminiResponseId ? { responseId: geminiResponseId } : {}),
        }
      }
      if (lastError) return { error: lastError }
      return lastParsed || { rawSse: rawPreview }
    },
  }
}

export function extractGeminiImages(raw: unknown, outputFormat?: string): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()

  // 1. Gemini generateContent: candidates[].content.parts[] (黄金准则：强制跳过 thought===true 草图！)
  if (Array.isArray(r.candidates)) {
    for (const c of r.candidates as Record<string, unknown>[]) {
      const content = c?.content as Record<string, unknown> | undefined
      const parts = Array.isArray(content?.parts) ? (content.parts as Record<string, unknown>[]) : []
      for (const part of parts) {
        if (part?.thought === true) continue
        const inline = (part?.inlineData || part?.inline_data) as Record<string, unknown> | undefined
        if (typeof inline?.data === 'string') {
          const mime = imageMimeType(String(inline.mimeType || inline.mime_type || 'image/png'))
          push(`data:${mime};base64,${inline.data}`, true)
          continue
        }
        const fileData = (part?.fileData || part?.file_data) as Record<string, unknown> | undefined
        const fileUri = fileData?.fileUri || fileData?.file_uri
        if (typeof fileUri === 'string' && /^https?:\/\//i.test(fileUri)) {
          push(fileUri)
        }
      }
    }
    if (images.length) return images
  }

  // 2. Imagen predict: predictions[].bytesBase64Encoded / gcsUri
  if (Array.isArray(r.predictions)) {
    for (const p of r.predictions as Record<string, unknown>[]) {
      if (typeof p?.bytesBase64Encoded === 'string') {
        const mime = imageMimeType(String(p.mimeType || 'image/png'))
        push(`data:${mime};base64,${p.bytesBase64Encoded}`, true)
      } else if (typeof p?.gcsUri === 'string' && /^https?:\/\//i.test(p.gcsUri)) {
        push(p.gcsUri)
      }
    }
    if (images.length) return images
  }

  // 3. Interactions API (05 §5.5.4): steps[] (跳过 type==='thought')
  if (Array.isArray(r.steps)) {
    for (const step of r.steps as Record<string, unknown>[]) {
      if (!step || typeof step !== 'object' || step.type === 'thought') continue
      const content = Array.isArray(step.content)
        ? (step.content as Record<string, unknown>[])
        : []
      for (const part of content) {
        if (!part || typeof part !== 'object' || part.type !== 'image') continue
        if (typeof part.data === 'string' && part.data) {
          const mime = imageMimeType(
            String(part.mime_type || part.mimeType || outputFormat || 'image/png'),
          )
          push(`data:${mime};base64,${part.data}`, true)
        } else if (typeof part.uri === 'string' && /^https?:\/\//i.test(part.uri)) {
          push(part.uri)
        }
      }
    }
  }
  return images
}

export const geminiHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) => parseGeminiHttpError(status, headers, rawText, url),
  createSseParser: createGeminiSseParser,
  extractImages: (raw, requestedFormat) => extractGeminiImages(raw, requestedFormat),
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (Array.isArray(r.predictions)) {
      for (const pred of r.predictions as Record<string, unknown>[]) {
        push(pred?.prompt)
      }
    }
    return done()
  },
}
