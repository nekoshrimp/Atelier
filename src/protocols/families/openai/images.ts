import { imageExtension, readImageDimensions } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isAzureOpenAIUrl,
  isOpenAIUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import {
  clampGifDurationMs,
  clampGifFrames,
  computeImageSize,
} from '../../gptImage'
import { convertBlobToPng, overlayToOpenAiAlphaMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { ApiError, blobToDataUrl, requestJson, type RequestHooks } from '../../http'
import { dashscopeHooks } from '../../hooks/dashscope'
import { parseGeminiHttpError } from '../../hooks/gemini'
import { openaiImagesHooks, parseOpenAiHttpError } from '../../hooks/openai'

const googleOpenAiCompatHooks: RequestHooks = {
  ...openaiImagesHooks,
  parseError: (status, headers, rawText, url) =>
    parseOpenAiHttpError(status, headers, rawText) ||
    parseGeminiHttpError(status, headers, rawText, url),
}
import {
  applyExtraOntoFormData,
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
} from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  DALLE2_MAX_PROMPT_CHARS,
  DALLE3_MAX_PROMPT_CHARS,
  resolveOpenAiPixelSize,
  sanitizeSafetyIdentifier,
  validateGptImage26Constraints,
} from './helpers'

export interface GptImageGenerationCaps {
  allowInputFidelity: boolean
  inputFidelityLowOnly?: boolean
  allowTransparentBackground: boolean
  allowMarkup: boolean
  allowComplexity: boolean
  allow26Formats: boolean
}

export async function runIsolatedGptImage(
  ctx: GenerateContext,
  caps: GptImageGenerationCaps,
): Promise<AdapterResult> {
  validateGptImage26Constraints(ctx)
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const editing = refImages.length > 0
  const url = resolveImageEndpoint(provider, model, editing)
  const official = isOpenAIUrl(url)
  const azure = isAzureOpenAIUrl(url)
  const extra = mergeExtraOptions(ctx)
  const wireModel = official ? model.replace(/^openai\//, '') : model
  const size = resolveOpenAiPixelSize(ctx)

  let effectiveFormat = params.outputFormat || ''
  if (!caps.allow26Formats && (effectiveFormat === 'svg' || effectiveFormat === 'gif')) {
    effectiveFormat = ''
  }

  // 01 R1 / R4 / R5：transparent 严格仅兼容 png 与 webp，与 jpeg / gif / svg 互斥
  let effectiveBackground =
    params.background === 'transparent' && !caps.allowTransparentBackground
      ? ''
      : params.background || ''
  if (effectiveBackground === 'transparent') {
    if (effectiveFormat === 'svg' || effectiveFormat === 'gif') {
      effectiveBackground = ''
    } else if (!effectiveFormat || effectiveFormat === 'jpeg') {
      effectiveFormat = 'png'
    }
  }

  const n =
    caps.allow26Formats && effectiveFormat === 'svg'
      ? 1
      : Math.max(1, Math.min(10, Number(params.n) || 1))
  const canCompress = effectiveFormat === 'jpeg' || effectiveFormat === 'webp'
  const isRasterFormat = effectiveFormat !== 'svg' && effectiveFormat !== 'gif'
  const clampedPartial =
    isRasterFormat && params.partialImages != null
      ? Math.max(0, Math.min(3, Math.round(params.partialImages)))
      : null
  const wantStream =
    isRasterFormat && (params.streamOutput === true || (clampedPartial != null && clampedPartial > 0))

  if (markup && editing) {
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '标注层校验失败')
  }

  const effectiveFidelity =
    caps.allowInputFidelity && params.inputFidelity
      ? caps.inputFidelityLowOnly && params.inputFidelity === 'high'
        ? 'low'
        : params.inputFidelity
      : ''

  const svgModel = caps.allow26Formats && effectiveFormat === 'svg' ? (params.svgModel || '').trim() : ''
  const svgEffort = svgModel ? (params.svgReasoningEffort || '').trim() : ''
  const safetyId = sanitizeSafetyIdentifier(params.safetyIdentifier)

  if (!editing) {
    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      n,
    }
    if (size) body.size = size
    if (params.quality) body.quality = params.quality
    if (effectiveFormat) body.output_format = effectiveFormat
    if (effectiveBackground) body.background = effectiveBackground
    if (params.moderation) body.moderation = params.moderation
    if (canCompress && params.outputCompression != null) {
      body.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
    }
    if (wantStream) {
      body.stream = true
      if (clampedPartial != null) body.partial_images = clampedPartial
    }
    if (params.seed != null && !official && !azure) body.seed = params.seed
    if (safetyId) {
      body.safety_identifier = safetyId
      // 01 §1.6.1 #3 & R9：第三方 NewAPI/OneAPI 网关未开启 safety_identifier 透传时，携带 user 作为兼容回退
      if (!official && !azure) body.user = safetyId
    }
    if (caps.allowComplexity && params.complexity) {
      body.complexity = params.complexity
    }
    if (caps.allow26Formats) {
      // 01 §1.3.1 & R4：传入 svg 对象时 svg.model 必填，推理强度嵌套于 svg.reasoning.effort
      if (svgModel) {
        body.svg = {
          model: svgModel,
          ...(svgEffort ? { reasoning: { effort: svgEffort } } : {}),
        }
      }
      if (effectiveFormat === 'gif') {
        if (params.frameCount != null) body.frame_count = clampGifFrames(params.frameCount)
        if (params.frameDurationMs != null) {
          body.frame_duration_ms = clampGifDurationMs(params.frameDurationMs)
        }
      }
    }
    if (params.responseFormat && !official && !azure) {
      body.response_format = params.responseFormat
    }
    overlayExtraOntoBody(body, extra)
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: openaiImagesHooks,
    })
    return buildAdapterResult(raw, effectiveFormat, undefined, { hooks: openaiImagesHooks })
  }

  const useMarkupGuide = !!markup && caps.allowMarkup && params.editMaskMode !== 'mask'
  const form = new FormData()
  form.set('model', wireModel)
  form.set('prompt', prompt)
  form.set('n', String(n))
  if (size) form.set('size', size)
  if (params.quality) form.set('quality', params.quality)
  if (effectiveFormat) form.set('output_format', effectiveFormat)
  if (effectiveBackground) form.set('background', effectiveBackground)
  if (params.moderation) form.set('moderation', params.moderation)
  if (canCompress && params.outputCompression != null) {
    form.set(
      'output_compression',
      String(Math.max(0, Math.min(100, Math.round(params.outputCompression)))),
    )
  }
  if (effectiveFidelity) {
    form.set('input_fidelity', effectiveFidelity)
  }
  if (wantStream) {
    form.set('stream', 'true')
    if (clampedPartial != null) form.set('partial_images', String(clampedPartial))
  }
  if (caps.allowComplexity && params.complexity) {
    form.set('complexity', params.complexity)
  }
  if (caps.allow26Formats) {
    // 01 §1.3.1 & R4：Multipart edits 表单字段为 svg[model] 与 svg[reasoning][effort]
    if (svgModel) {
      form.set('svg[model]', svgModel)
      if (svgEffort) form.set('svg[reasoning][effort]', svgEffort)
    }
    if (effectiveFormat === 'gif') {
      if (params.frameCount != null) form.set('frame_count', String(clampGifFrames(params.frameCount)))
      if (params.frameDurationMs != null) {
        form.set('frame_duration_ms', String(clampGifDurationMs(params.frameDurationMs)))
      }
    }
  }
  if (safetyId) {
    form.set('safety_identifier', safetyId)
    if (!official && !azure) form.set('user', safetyId)
  }
  if (params.responseFormat && !official && !azure) {
    form.set('response_format', params.responseFormat)
  }
  applyExtraOntoFormData(form, extra)

  const field = refImages.length > 1 ? 'image[]' : 'image'
  const needPngFirstRefForMask = !!markup && !useMarkupGuide && refImages[0].mime !== 'image/png'
  for (let idx = 0; idx < refImages.length; idx += 1) {
    const img = refImages[idx]
    if (idx === 0 && needPngFirstRefForMask) {
      // 01 R3：传统 mask 必须与首张原图同格式且含 Alpha 通道，自动将 JPEG/非 PNG 首图转为 PNG
      const pngBlob = await convertBlobToPng(img.blob)
      form.append(field, pngBlob, 'image-1.png')
    } else {
      form.append(field, img.blob, `image-${idx + 1}.${imageExtension(img.mime)}`)
    }
  }
  if (markup) {
    if (useMarkupGuide) {
      form.set('markup', markup.blob, 'markup.png')
    } else {
      const alphaMask = await overlayToOpenAiAlphaMaskBlob(markup.blob)
      form.set('mask', alphaMask, 'mask.png')
    }
  }

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body: form,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: openaiImagesHooks,
  })
  return buildAdapterResult(raw, effectiveFormat, undefined, { hooks: openaiImagesHooks })
}

export async function runIsolatedDalle3(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  if (refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        'DALL·E 3 仅支持纯文生图（无 /images/edits 接口），请移除参考图或改用 GPT Image 模型',
        'DALL·E 3 only supports text-to-image (no /images/edits endpoint). Remove reference images or use GPT Image.',
      ),
    )
  }
  if (prompt.length > DALLE3_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `DALL·E 3 提示词最长支持 ${DALLE3_MAX_PROMPT_CHARS} 字符（当前 ${prompt.length} 字符）`,
        `DALL·E 3 prompts support at most ${DALLE3_MAX_PROMPT_CHARS} characters (got ${prompt.length})`,
      ),
    )
  }
  const url = resolveImageEndpoint(provider, model, false)
  const official = isOpenAIUrl(url)
  const extra = mergeExtraOptions(ctx)
  const body: Record<string, unknown> = {
    model: official ? model.replace(/^openai\//, '') : model,
    prompt,
    n: 1,
    size: params.size?.trim() || '1024x1024',
  }
  if (params.quality) body.quality = params.quality
  if (params.style) body.style = params.style
  if (params.responseFormat) body.response_format = params.responseFormat
  const legacyUser = sanitizeSafetyIdentifier(params.safetyIdentifier)
  if (legacyUser) body.user = legacyUser
  overlayExtraOntoBody(body, extra)

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: openaiImagesHooks,
  })
  return buildAdapterResult(raw, undefined, undefined, { hooks: openaiImagesHooks })
}

export async function runIsolatedDalle2(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  if (prompt.length > DALLE2_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `DALL·E 2 提示词最长支持 ${DALLE2_MAX_PROMPT_CHARS} 字符（当前 ${prompt.length} 字符）`,
        `DALL·E 2 prompts support at most ${DALLE2_MAX_PROMPT_CHARS} characters (got ${prompt.length})`,
      ),
    )
  }
  const editing = refImages.length > 0
  if (editing && refImages.length > 1) {
    throw new ApiError(
      'reference',
      tr(
        'DALL·E 2 编辑接口仅支持传入 1 张底图，多图参考请改用 GPT Image 系列',
        'DALL·E 2 edits only accept 1 base image. Use GPT Image models for multi-image references.',
      ),
    )
  }
  const url = resolveImageEndpoint(provider, model, editing)
  const official = isOpenAIUrl(url)
  const wireModel = official ? model.replace(/^openai\//, '') : model
  const extra = mergeExtraOptions(ctx)
  const n = Math.max(1, Math.min(10, Number(params.n) || 1))
  const size = params.size?.trim() || '1024x1024'

  const legacyUser = sanitizeSafetyIdentifier(params.safetyIdentifier)

  if (!editing) {
    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      n,
      size,
      ...(params.responseFormat ? { response_format: params.responseFormat } : {}),
      ...(legacyUser ? { user: legacyUser } : {}),
    }
    overlayExtraOntoBody(body, extra)
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: openaiImagesHooks,
    })
    return buildAdapterResult(raw, undefined, undefined, { hooks: openaiImagesHooks })
  }

  if (refImages[0].mime !== 'image/png' || refImages[0].blob.size > 4 * 1024 * 1024) {
    throw new ApiError(
      'reference',
      tr(
        'DALL·E 2 编辑底图必须是小于 4MB 的正方形 PNG',
        'DALL·E 2 edit input must be a square PNG under 4MB',
      ),
    )
  }
  const baseDims = await readImageDimensions(refImages[0].blob)
  if (baseDims && baseDims.width !== baseDims.height) {
    throw new ApiError(
      'reference',
      tr(
        'DALL·E 2 编辑底图必须是正方形 PNG（宽 === 高）',
        'DALL·E 2 edit input must be a square PNG (width === height)',
      ),
    )
  }
  if (markup) {
    if (markup.blob.size > 4 * 1024 * 1024) {
      throw new ApiError(
        'reference',
        tr('DALL·E 2 蒙版文件不能超过 4MB', 'DALL·E 2 mask PNG must be under 4MB'),
      )
    }
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
  }
  const form = new FormData()
  form.set('model', wireModel)
  form.set('prompt', prompt)
  form.set('n', String(n))
  form.set('size', size)
  if (params.responseFormat) form.set('response_format', params.responseFormat)
  if (legacyUser) form.set('user', legacyUser)
  applyExtraOntoFormData(form, extra)
  form.set('image', refImages[0].blob, `image.${imageExtension(refImages[0].mime)}`)
  if (markup) {
    const alphaMask = await overlayToOpenAiAlphaMaskBlob(markup.blob)
    form.set('mask', alphaMask, 'mask.png')
  }
  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body: form,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: openaiImagesHooks,
  })
  return buildAdapterResult(raw, undefined, undefined, { hooks: openaiImagesHooks })
}


export async function executeNewApiQwenImage(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const editing = refImages.length > 0
  const url = resolveImageEndpoint(provider, model, editing)
  const extra = mergeExtraOptions(ctx)

  const content: Record<string, unknown>[] = []
  for (const img of refImages) {
    content.push({ image: await blobToDataUrl(img.blob, img.mime) })
  }
  content.push({ text: prompt })

  const parameters: Record<string, unknown> = {}
  const n = Math.max(1, Math.min(6, Number(params.n) || 1))
  if (params.n != null) parameters.n = n
  const rawSize = params.size?.trim()
    ? params.size.trim()
    : params.ratio && params.ratio !== 'auto'
      ? computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null)
      : null
  if (rawSize) parameters.size = rawSize.replace(/[xX]/g, '*')
  if (params.negativePrompt?.trim()) parameters.negative_prompt = params.negativePrompt.trim()
  if (params.promptExtend != null) parameters.prompt_extend = params.promptExtend
  if (params.watermark != null) parameters.watermark = params.watermark

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
    },
    ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
  }
  overlayExtraOntoBody(body, extra)
  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: dashscopeHooks,
  })
  return buildAdapterResult(raw, undefined, undefined, { hooks: dashscopeHooks })
}

/**
 * 01 §1.6.4：Google AI Studio 官方 OpenAI 兼容层 (`/v1beta/openai/images/generations`) 执行器
 * 仅白名单 5 个标准 OpenAI 字段（model / prompt / n / size / response_format）+ 单层 `extra_body.google` 扩展命名空间。
 */
export async function executeGoogleOpenAiCompatImages(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  if (refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        'Google AI Studio OpenAI 兼容层 (/v1beta/openai/) 仅实现了 /images/generations（不支持 /images/edits），带参考图编辑请改用「Google Gemini 原生」协议',
        'Google AI Studio OpenAI-compatible layer (/v1beta/openai/) only implements /images/generations (no /images/edits). Use the native Google Gemini protocol for image editing.',
      ),
    )
  }
  const url = resolveImageEndpoint(provider, model, false)
  const extra = mergeExtraOptions(ctx)
  const cleanModel = model.replace(/^(?:google|models)\//i, '')
  const isGemini25 = /gemini[-_.]?2[-_.]5/i.test(cleanModel)

  const body: Record<string, unknown> = {
    model: cleanModel,
    prompt,
    n: Math.max(1, Math.min(4, Number(params.n) || 1)),
    response_format: params.responseFormat || 'b64_json',
  }
  if (params.size?.trim()) body.size = params.size.trim()

  const googleExt: Record<string, unknown> = {}
  if (params.ratio && params.ratio !== 'auto') {
    googleExt.aspect_ratio = params.ratio
  }
  // 01 §1.6.4：extra_body.google.tools 仅限 Gemini 3 及更新模型，gemini-2.5-flash-image 不支持
  if (params.groundingSearch === true && !isGemini25) {
    googleExt.tools = [{ google_search: {} }]
  }

  const userExtraBody = isPlainObject(extra.extra_body) ? extra.extra_body : null
  const userGoogleExt =
    userExtraBody && isPlainObject(userExtraBody.google) ? userExtraBody.google : null
  const mergedGoogle = { ...googleExt, ...(userGoogleExt || {}) }
  if (Object.keys(mergedGoogle).length > 0 || userExtraBody) {
    body.extra_body = {
      ...(userExtraBody || {}),
      ...(Object.keys(mergedGoogle).length > 0 ? { google: mergedGoogle } : {}),
    }
  }
  overlayExtraOntoBody(body, extra, ['extra_body'])

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: googleOpenAiCompatHooks,
  })
  return buildAdapterResult(raw, undefined, undefined, { hooks: googleOpenAiCompatHooks })
}

