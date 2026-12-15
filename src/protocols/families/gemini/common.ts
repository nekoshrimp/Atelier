import { imageMimeFromBytes } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  getVertexAiLocation,
  isGeminiDeveloperApiUrl,
  isVertexAiUrl,
} from '../../endpoints'
import { ApiError } from '../../http'
import { buildAdapterResult, isPlainObject } from '../../shared'
import { geminiHooks } from '../../hooks/gemini'
import type { AdapterResult } from '../../types'

export const VERTEX_INLINE_25_LIMIT_BYTES = 7 * 1024 * 1024
export const IMAGEN_UPSCALE_MAX_BYTES = 10 * 1024 * 1024
export const IMAGEN_UPSCALE_MAX_PIXELS = 17_000_000
export const VTO_MAX_INLINE_BYTES = 7 * 1024 * 1024
export const INTERACTIONS_POLL_INTERVAL_MS = 1500
export const INTERACTIONS_POLL_MAX_INTERVAL_MS = 4000
export const INTERACTIONS_POLL_TIMEOUT_MS = 10 * 60 * 1000

export const NB3_CUSTOM_MIN_PIXELS = 260_000 // ~512x512 (~0.26 MP)
export const NB3_CUSTOM_MAX_PIXELS = 4_250_000 // ~2048x2048 (~4.2 MP)

export const GEMINI_UNSUPPORTED_ALL_GEN_KEYS = ['maxOutputTokens', 'max_output_tokens']
export const GEMINI_UNSUPPORTED_SAMPLING_KEYS = [
  'seed',
  'temperature',
  'topP',
  'top_p',
  'topK',
  'top_k',
  'logprobs',
  'responseLogprobs',
  'response_logprobs',
  'responseMimeType',
  'response_mime_type',
  'responseSchema',
  'response_schema',
  'responseJsonSchema',
  'response_json_schema',
]


export async function detectBlobMime(blob: Blob, fallbackMime?: string): Promise<string> {
  const fallback = fallbackMime || blob.type || 'image/png'
  try {
    const headBuf = await blob.slice(0, 64).arrayBuffer()
    const bytes = new Uint8Array(headBuf)
    if (bytes.length > 0) {
      return imageMimeFromBytes(bytes, fallback)
    }
  } catch {
    // ignore blob slice errors in mocked test environments
  }
  return fallback
}

export function normalizeGeminiImageSize(raw: string): string {
  const clean = raw.trim().toUpperCase()
  if (clean === '0.5K' || clean === '512PX') return '512'
  return clean
}

export function toGeminiStreamUrl(url: string): string {
  if (/:streamGenerateContent/i.test(url)) return url
  if (!/:generateContent(?:$|\?)/i.test(url)) return url
  try {
    const parsed = new URL(url)
    parsed.pathname = parsed.pathname.replace(/:generateContent\/?$/i, ':streamGenerateContent')
    if (!parsed.searchParams.has('alt')) parsed.searchParams.set('alt', 'sse')
    return parsed.toString()
  } catch {
    const replaced = url.replace(/:generateContent/i, ':streamGenerateContent')
    return replaced.includes('?') ? `${replaced}&alt=sse` : `${replaced}?alt=sse`
  }
}

export function validateCustomPixelSize(raw: string): string {
  const clean = raw.trim().toLowerCase()
  const match = /^(\d+)x(\d+)$/.exec(clean)
  if (!match) {
    throw new ApiError(
      'configuration',
      tr(
        `自定义像素尺寸格式无效「${raw}」，请填写 WIDTHxHEIGHT（如 1920x1080）`,
        `Invalid custom pixel size "${raw}". Use WIDTHxHEIGHT (e.g. 1920x1080).`,
      ),
    )
  }
  const w = Number(match[1])
  const h = Number(match[2])
  const area = w * h
  const ratio = Math.max(w, h) / Math.max(1, Math.min(w, h))
  if (
    !(w > 0 && h > 0) ||
    area < NB3_CUSTOM_MIN_PIXELS ||
    area > NB3_CUSTOM_MAX_PIXELS ||
    ratio > 8
  ) {
    throw new ApiError(
      'configuration',
      tr(
        `Vertex AI Nano Banana 3 自定义尺寸「${w}x${h}」超出允许范围（总像素约 512×512 ~0.26 MP 至 2048×2048 ~4.2 MP，宽高比 1:8–8:1）`,
        `Vertex AI Nano Banana 3 custom size "${w}x${h}" is out of range (~0.26–4.2 MP, aspect ratio 1:8–8:1).`,
      ),
    )
  }
  return `${w}x${h}`
}

export function collectGoogleLifecycleWarnings(model: string, url: string, warnings: string[]): void {
  const lower = model.trim().toLowerCase()
  const isDev = isGeminiDeveloperApiUrl(url)
  const isVertex = isVertexAiUrl(url)
  if (!isDev && !isVertex) return

  if (isDev && /^gemini-3(?:\.1-flash|-pro)-image-preview$/i.test(lower)) {
    const gaId = lower.replace(/-preview$/i, '')
    warnings.push(
      tr(
        `${model} 已于 2026-06-25 在 Gemini Developer API 下线，建议改用正式版模型 ID「${gaId}」`,
        `${model} was shut down on Gemini Developer API on 2026-06-25; migrate to GA model "${gaId}".`,
      ),
    )
  } else if (isDev && /^gemini-2\.5-flash-image-preview$/i.test(lower)) {
    warnings.push(
      tr(
        `${model} 已于 2026-01-15 下线，建议迁移至 gemini-nano-banana-3 或 gemini-3.1-flash-lite-image`,
        `${model} was shut down on 2026-01-15; migrate to gemini-nano-banana-3 or gemini-3.1-flash-lite-image.`,
      ),
    )
  } else if (/^gemini-2\.0-flash-(?:preview|exp)-image-generation$/i.test(lower)) {
    warnings.push(
      tr(
        `${model} 已于 2025-11-14 下线，建议迁移至 gemini-nano-banana-3`,
        `${model} was shut down on 2025-11-14; migrate to gemini-nano-banana-3.`,
      ),
    )
  } else if (isDev && /^imagen-[34]/i.test(lower)) {
    warnings.push(
      tr(
        `Gemini Developer API 上的所有 Imagen 3/4 模型已于 2025-11 至 2026-08 全面停服，官方推荐迁移至 gemini-nano-banana-3 或 gemini-3.1-flash-lite-image`,
        `All Imagen 3/4 models on Gemini Developer API were shut down (2025-11 to 2026-08). Migrate to gemini-nano-banana-3 or gemini-3.1-flash-lite-image.`,
      ),
    )
  } else if (
    isVertex &&
    /^imagen-(?:3\.0-|4\.0-(?:generate|fast-generate|ultra-generate))/i.test(lower)
  ) {
    warnings.push(
      tr(
        `Vertex AI 上的 ${model} 已标注于 2026-06-30 退役，建议迁移至 Gemini Nano Banana 系列原生生图模型`,
        `${model} on Vertex AI reached retirement on 2026-06-30; migrate to Gemini Nano Banana native image models.`,
      ),
    )
  }
}


export const UNSPECIFIED_BLOCK_REASONS = new Set([
  'BLOCK_REASON_UNSPECIFIED',
  'BLOCKED_REASON_UNSPECIFIED',
])

export function formatGeminiFinishReason(reason: string): string {
  switch (reason) {
    case 'IMAGE_SAFETY':
      return tr(
        'finishReason=IMAGE_SAFETY（生成图像触发安全策略拦截；透明底 RGBA 拦截率略高于不透明底）',
        'finishReason=IMAGE_SAFETY (image blocked by safety filter; transparent RGBA has higher filter sensitivity)',
      )
    case 'IMAGE_PROHIBITED_CONTENT':
      return tr(
        'finishReason=IMAGE_PROHIBITED_CONTENT（生成图像含禁止内容）',
        'finishReason=IMAGE_PROHIBITED_CONTENT (prohibited content in generated image)',
      )
    case 'IMAGE_RECITATION':
      return tr(
        'finishReason=IMAGE_RECITATION（生成图像触发版权复现拦截）',
        'finishReason=IMAGE_RECITATION (image blocked by recitation/copyright policy)',
      )
    case 'NO_IMAGE':
      return tr(
        'finishReason=NO_IMAGE（模型未产出图像，请补充更明确的生图指令）',
        'finishReason=NO_IMAGE (model produced no image; clarify the generation prompt)',
      )
    case 'IMAGE_OTHER':
      return tr(
        'finishReason=IMAGE_OTHER（图像生成中止，请检查输入参考图格式与内容）',
        'finishReason=IMAGE_OTHER (image generation halted; check input image integrity/MIME)',
      )
    case 'MISSING_THOUGHT_SIGNATURE':
      return tr(
        'finishReason=MISSING_THOUGHT_SIGNATURE（多轮编辑历史缺少必需的 thoughtSignature）',
        'finishReason=MISSING_THOUGHT_SIGNATURE (required thoughtSignature missing in multi-turn history)',
      )
    case 'MODEL_ARMOR':
      return tr(
        'finishReason=MODEL_ARMOR（响应被 Vertex AI Model Armor 策略拦截）',
        'finishReason=MODEL_ARMOR (response blocked by Vertex AI Model Armor policy)',
      )
    case 'MAX_TOKENS':
      return tr(
        'finishReason=MAX_TOKENS（输出或思考 Token 配额提前耗尽，请勿传入 maxOutputTokens）',
        'finishReason=MAX_TOKENS (output/thinking token limit exhausted; never pass maxOutputTokens)',
      )
    default:
      return `finishReason=${reason}`
  }
}

export function extractGeminiBlockReason(raw: unknown): string | null {
  if (!isPlainObject(raw)) return null
  // 05 §5.5.1：兼容 Gemini Developer API (BLOCK_REASON_UNSPECIFIED) 与 Vertex AI (BLOCKED_REASON_UNSPECIFIED) 两种未拦截默认枚举
  const feedback = isPlainObject(raw.promptFeedback) ? raw.promptFeedback : null
  if (
    typeof feedback?.blockReason === 'string' &&
    feedback.blockReason &&
    !UNSPECIFIED_BLOCK_REASONS.has(feedback.blockReason)
  ) {
    const msg =
      typeof feedback.blockReasonMessage === 'string' && feedback.blockReasonMessage.trim()
        ? ` — ${feedback.blockReasonMessage.trim()}`
        : ''
    return `promptFeedback.blockReason=${feedback.blockReason}${msg}`
  }
  if (Array.isArray(raw.candidates)) {
    for (const c of raw.candidates) {
      if (isPlainObject(c) && typeof c.finishReason === 'string' && c.finishReason !== 'STOP') {
        return formatGeminiFinishReason(c.finishReason)
      }
    }
    // 05 §5.5.1：纯文本安全拒答也可能返回 finishReason="STOP" 且无图像 part
    for (const c of raw.candidates) {
      if (!isPlainObject(c) || !isPlainObject(c.content) || !Array.isArray(c.content.parts)) {
        continue
      }
      const texts: string[] = []
      for (const p of c.content.parts as Record<string, unknown>[]) {
        if (p?.thought === true) continue
        if (typeof p?.text === 'string' && p.text.trim()) texts.push(p.text.trim())
      }
      if (texts.length > 0) {
        return `text_only_response=${texts.join(' ').slice(0, 220)}`
      }
    }
  }
  if (Array.isArray(raw.predictions)) {
    for (const p of raw.predictions) {
      if (isPlainObject(p) && typeof p.raiFilteredReason === 'string' && p.raiFilteredReason) {
        return `raiFilteredReason=${p.raiFilteredReason}`
      }
    }
  }
  if (raw.object === 'interaction' || Array.isArray(raw.steps)) {
    if (Array.isArray(raw.errors) && raw.errors.length > 0) {
      const first = raw.errors[0]
      const errText = isPlainObject(first)
        ? String(first.message || first.code || JSON.stringify(first))
        : String(first)
      return `interaction.errors=${errText.slice(0, 240)}`
    }
    if (typeof raw.status === 'string' && raw.status !== 'completed') {
      return `interaction.status=${raw.status}`
    }
  }
  return null
}

export function extractGcsOutputUris(raw: unknown): string[] {
  if (!isPlainObject(raw)) return []
  const uris: string[] = []
  if (Array.isArray(raw.candidates)) {
    for (const c of raw.candidates as Record<string, unknown>[]) {
      const content = c?.content as Record<string, unknown> | undefined
      if (!Array.isArray(content?.parts)) continue
      for (const p of content.parts as Record<string, unknown>[]) {
        if (p?.thought === true) continue
        const fd = (p?.fileData || p?.file_data) as Record<string, unknown> | undefined
        const uri = fd?.fileUri || fd?.file_uri
        if (typeof uri === 'string' && uri.startsWith('gs://')) uris.push(uri)
      }
    }
  }
  if (Array.isArray(raw.predictions)) {
    for (const p of raw.predictions as Record<string, unknown>[]) {
      if (typeof p?.gcsUri === 'string' && p.gcsUri.startsWith('gs://')) uris.push(p.gcsUri)
    }
  }
  if (Array.isArray(raw.steps)) {
    for (const step of raw.steps as Record<string, unknown>[]) {
      if (!isPlainObject(step) || step.type === 'thought' || !Array.isArray(step.content)) continue
      for (const part of step.content as Record<string, unknown>[]) {
        if (part?.type === 'image' && typeof part.uri === 'string' && part.uri.startsWith('gs://')) {
          uris.push(part.uri)
        }
      }
    }
  }
  return uris
}


export function finalizeGoogleResult(
  raw: unknown,
  outputFormat: string | undefined,
  warnings: string[],
  modelLabel: string,
  extraOpts?: { expectSvgLayering?: boolean },
): AdapterResult {
  // 05 §5.5.2：Imagen 部分出图成功且其余被 RAI 过滤时，把 raiFilteredReason 汇总进 warnings
  if (isPlainObject(raw) && Array.isArray(raw.predictions)) {
    for (const p of raw.predictions as Record<string, unknown>[]) {
      if (isPlainObject(p) && typeof p.raiFilteredReason === 'string' && p.raiFilteredReason) {
        warnings.push(`RAI filtered: ${p.raiFilteredReason}`)
      }
    }
  }

  const result = buildAdapterResult(raw, outputFormat, warnings, { hooks: geminiHooks })
  if (result.images.length === 0) {
    const gcsUris = extractGcsOutputUris(raw)
    if (gcsUris.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `${modelLabel} 已将图像直接写入 Cloud Storage（${gcsUris.join(', ')}），浏览器无法直接读取 gs:// 路径；如需在画室直接预览，请移除 outputConfig / storageUri / gcs_uri`,
          `${modelLabel} wrote output directly to Cloud Storage (${gcsUris.join(', ')}), which browsers cannot fetch directly. Remove outputConfig / storageUri / gcs_uri for inline preview.`,
        ),
        result.snippet,
      )
    }
    const blockReason = extractGeminiBlockReason(raw)
    if (blockReason) {
      throw new ApiError(
        'api',
        tr(`${modelLabel} 未返回图片（${blockReason}）`, `${modelLabel} returned no images (${blockReason})`),
        result.snippet,
      )
    }
  } else if (
    extraOpts?.expectSvgLayering &&
    !result.images.some((img) => img.value.startsWith('data:image/svg+xml'))
  ) {
    // 05 §5.3.3 C & §5.5.1：I2SVG 输入不支持格式或 SVG 组装失败时服务端仅回退扁平 PNG 预览
    const nextWarnings = [
      ...(result.warnings || []),
      tr(
        'SVG_LAYERING 未返回 image/svg+xml 矢量分片（可能因参考图非 PNG/JPEG/WebP 或 SVG 组装回退），当前仅返回扁平 PNG 预览图',
        'SVG_LAYERING omitted image/svg+xml (input must be PNG/JPEG/WebP or SVG assembly fell back to flat PNG preview).',
      ),
    ]
    return { ...result, warnings: nextWarnings }
  }
  return result
}

export interface GeminiGenerateCaps {
  allowImageSize: boolean
  allowedImageSizes?: string[]
  allowCustomPixelSize?: boolean
  allowSamplingParams: boolean
  allowBackground: boolean
  allowTask: boolean
  allowedThinkingLevels?: ('minimal' | 'medium' | 'high')[]
  allowThinking: boolean
  allowWebSearch: boolean
  allowImageSearch: boolean
  allowBinaryMaskParts: boolean
  allowPersonGeneration: boolean
  vertexGlobalOnly?: boolean
  maxInlineBytesVertex?: number
  maxRefs?: number
}

export function validatePlatformAndExtraGuards(
  url: string,
  extra: Record<string, unknown>,
  caps: GeminiGenerateCaps,
  model: string,
): void {
  const vertexAi = isVertexAiUrl(url)
  const geminiDevApi = isGeminiDeveloperApiUrl(url)
  const vertexLoc = getVertexAiLocation(url)

  // 05 §5.1.1 & §5.3.1.2：NB3 / NB2.1 / 3 Pro / 3.1 Flash Lite 在 Vertex AI 仅支持 locations/global
  if (vertexAi && caps.vertexGlobalOnly && vertexLoc && vertexLoc !== 'global') {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 在 Vertex AI 上仅支持全球端点 locations/global（当前为 locations/${vertexLoc}，区域端点会返回 HTTP 404），请改用 https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/global/publishers/google`,
        `${model} on Vertex AI only supports locations/global (got locations/${vertexLoc}, which returns HTTP 404). Use https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/global/publishers/google.`,
      ),
    )
  }

  // 05 §5.3.3 A & G：Vertex AI 上 modelArmorConfig 与 safetySettings 严格互斥
  if (vertexAi && extra.modelArmorConfig !== undefined && extra.safetySettings !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'Vertex AI 中顶层 modelArmorConfig 与 safetySettings 严格互斥，不能同时传入（会返回 HTTP 400）',
        'On Vertex AI, modelArmorConfig and safetySettings are mutually exclusive (returns HTTP 400).',
      ),
    )
  }

  const extraGenCfg = isPlainObject(extra.generationConfig) ? extra.generationConfig : null
  const extraImgCfg =
    extraGenCfg && isPlainObject(extraGenCfg.imageConfig) ? extraGenCfg.imageConfig : null

  // 05 §5.3.2 注 1：禁止将 Vertex AI 专属字段发送至 Gemini Developer API（必报 HTTP 400）
  if (geminiDevApi) {
    const forbiddenVertexKeys: string[] = []
    if (extra.outputConfig !== undefined) forbiddenVertexKeys.push('outputConfig')
    if (extra.modelArmorConfig !== undefined) forbiddenVertexKeys.push('modelArmorConfig')
    if (extraImgCfg?.imageOutputOptions !== undefined) {
      forbiddenVertexKeys.push('generationConfig.imageConfig.imageOutputOptions')
    }
    if (extraImgCfg?.personGeneration !== undefined) {
      forbiddenVertexKeys.push('generationConfig.imageConfig.personGeneration')
    }
    if (extraImgCfg?.prominentPeople !== undefined) {
      forbiddenVertexKeys.push('generationConfig.imageConfig.prominentPeople')
    }
    if (Array.isArray(extra.safetySettings)) {
      for (const item of extra.safetySettings as Record<string, unknown>[]) {
        if (item?.method !== undefined) {
          forbiddenVertexKeys.push('safetySettings[].method')
          break
        }
        if (typeof item?.category === 'string' && item.category.startsWith('HARM_CATEGORY_IMAGE_')) {
          forbiddenVertexKeys.push(item.category)
          break
        }
      }
    }
    if (forbiddenVertexKeys.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `以下字段仅 Vertex AI / Cloud Gemini Platform 支持，发送至 Gemini Developer API 会返回 HTTP 400：${forbiddenVertexKeys.join(', ')}`,
          `Vertex AI-only fields cannot be sent to Gemini Developer API (returns HTTP 400): ${forbiddenVertexKeys.join(', ')}`,
        ),
      )
    }
  }

  if (vertexAi && !caps.allowPersonGeneration && extraImgCfg?.personGeneration !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 在 Vertex AI 上不支持 imageConfig.personGeneration（仅 Gemini 3 / Nano Banana 2–3 支持）`,
        `${model} does not support imageConfig.personGeneration on Vertex AI (Gemini 3 / Nano Banana 2–3 only).`,
      ),
    )
  }

  // 05 §5.3.3 A & B：MEDIA_RESOLUTION_ULTRA_HIGH 在双平台均仅限单 part 级设置，顶层 generationConfig.mediaResolution 不接受
  if (
    typeof extraGenCfg?.mediaResolution === 'string' &&
    extraGenCfg.mediaResolution.toUpperCase() === 'MEDIA_RESOLUTION_ULTRA_HIGH'
  ) {
    throw new ApiError(
      'configuration',
      tr(
        'MEDIA_RESOLUTION_ULTRA_HIGH 在双平台均仅限单 part 级（contents[].parts[].mediaResolution.level）设置，顶层 generationConfig.mediaResolution 不支持',
        'MEDIA_RESOLUTION_ULTRA_HIGH is only valid per-part (contents[].parts[].mediaResolution.level), not on top-level generationConfig.mediaResolution.',
      ),
    )
  }
}

/**
 * 05 §5.3.1.3 & §5.5.4：Google Gemini Developer API / Vertex AI Interactions API 执行器
 * 当通道地址指向 `/v1/interactions`、`/v1beta/interactions` 或 `/v1beta1/projects/.../locations/global/interactions` 时自动启用。
 */
