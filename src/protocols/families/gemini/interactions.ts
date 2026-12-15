import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  getVertexAiLocation,
  isGeminiDevApiV1Url,
  isGeminiDeveloperApiUrl,
  isVertexAiUrl,
} from '../../endpoints'
import {
  isNanoBanana3,
} from '../../gptImage'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { ApiError, blobToBase64, requestJson } from '../../http'
import { geminiHooks } from '../../hooks/gemini'
import {
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  collectGoogleLifecycleWarnings,
  detectBlobMime,
  finalizeGoogleResult,
  INTERACTIONS_POLL_INTERVAL_MS,
  INTERACTIONS_POLL_MAX_INTERVAL_MS,
  INTERACTIONS_POLL_TIMEOUT_MS,
  normalizeGeminiImageSize,
  validateCustomPixelSize,
  type GeminiGenerateCaps,
} from './common'
import {
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
} from './helpers'

export async function runGoogleInteractionsApi(
  ctx: GenerateContext,
  caps: GeminiGenerateCaps,
  url: string,
): Promise<AdapterResult> {
  const { provider, model, refImages, markup, params, signal } = ctx
  const vertexAi = isVertexAiUrl(url)
  const geminiDevV1 = isGeminiDevApiV1Url(url)
  const vertexLoc = getVertexAiLocation(url)
  const extra = mergeExtraOptions(ctx)
  const warnings: string[] = []
  collectGoogleLifecycleWarnings(model, url, warnings)

  if (vertexAi) {
    if (!/\/v1beta1\//i.test(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'Vertex AI Interactions API 必须使用 v1beta1 版本路径（/v1beta1/projects/{PROJECT_ID}/locations/global/interactions）',
          'Vertex AI Interactions API requires /v1beta1/projects/{PROJECT_ID}/locations/global/interactions.',
        ),
      )
    }
    if (vertexLoc && vertexLoc !== 'global') {
      throw new ApiError(
        'configuration',
        tr(
          `Vertex AI Interactions API 仅支持 locations/global（当前为 locations/${vertexLoc}，单区域会返回 HTTP 400）`,
          `Vertex AI Interactions API only supports locations/global (got locations/${vertexLoc}; single-region returns HTTP 400).`,
        ),
      )
    }
    if (!isNanoBanana3(model)) {
      throw new ApiError(
        'configuration',
        tr(
          `Vertex AI Interactions API 当前仅支持 gemini-nano-banana-3（当前模型为 ${model}）`,
          `Vertex AI Interactions API currently only supports gemini-nano-banana-3 (got ${model}).`,
        ),
      )
    }
  }

  const isUpscale = caps.allowTask && params.imageTask === 'UPSCALE'
  const isSvgLayering = caps.allowTask && params.imageTask === 'SVG_LAYERING'
  const hasMask = caps.allowBinaryMaskParts && !!markup && refImages.length > 0 && !isUpscale

  const storeExplicit = typeof extra.store === 'boolean' ? extra.store : undefined
  const wantBackground = extra.background === true
  if (storeExplicit === false && (wantBackground || typeof extra.previous_interaction_id === 'string')) {
    throw new ApiError(
      'configuration',
      tr(
        'Interactions API 中 background: true 与 previous_interaction_id 均强制要求 store: true，不可与 store: false 同传（会报 HTTP 400）',
        'Interactions API requires store: true when using background: true or previous_interaction_id (cannot pair with store: false).',
      ),
    )
  }

  // 解析输出规格
  const customPixelSize =
    caps.allowCustomPixelSize && params.size?.trim() ? params.size.trim() : ''
  let validatedCustomSize = ''
  if (customPixelSize && !isUpscale && !hasMask) {
    if (!vertexAi && isGeminiDeveloperApiUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'Gemini Developer API Interactions 不支持自定义 WIDTHxHEIGHT 像素尺寸（仅 Vertex AI v1beta1 的 generation_config.image_config.image_size 支持）',
          'Custom WIDTHxHEIGHT is not supported on Gemini Developer API Interactions (Vertex AI v1beta1 only).',
        ),
      )
    }
    validatedCustomSize = validateCustomPixelSize(customPixelSize)
  }

  let effectiveBg = ''
  if (caps.allowBackground && params.background && !isUpscale) {
    if (params.imageTask === 'LAYER_DECOMPOSITION' && params.background.toLowerCase() === 'transparent') {
      warnings.push(
        tr(
          '图层拆解任务已自动省略 background="transparent"（否则会打穿第 0 层底图背景）',
          'Omitted background="transparent" for Layer Decomposition to avoid punching out Layer 0.',
        ),
      )
    } else {
      effectiveBg = params.background.toLowerCase()
    }
  }

  let presetImageSize = ''
  if (isUpscale) {
    const upRes = normalizeGeminiImageSize(params.resolution || '2K')
    presetImageSize = ['2K', '4K', '8K'].includes(upRes) ? upRes : '2K'
  } else if (!hasMask && !validatedCustomSize && caps.allowImageSize && params.resolution) {
    const norm = normalizeGeminiImageSize(params.resolution)
    if (!caps.allowedImageSizes || caps.allowedImageSizes.includes(norm)) {
      presetImageSize = norm
    }
  }

  let mimeType = ''
  const rawFmt = (params.outputFormat || '').toLowerCase()
  if (effectiveBg === 'transparent' && rawFmt === 'jpeg') {
    mimeType = 'image/png'
    warnings.push(
      tr(
        '透明背景不可搭配 image/jpeg（会报 400），已自动切换为 image/png',
        'Transparent background cannot be paired with image/jpeg (HTTP 400); switched to image/png.',
      ),
    )
  } else if (rawFmt === 'png' || rawFmt === 'jpeg') {
    mimeType = `image/${rawFmt}`
  }

  // 05 §5.1.1 & §5.3.1.3：Dev API /v1/interactions 严格不支持 8K / image/png / background / task / mask annotations
  if (geminiDevV1) {
    const blockedV1: string[] = []
    if (presetImageSize === '8K') blockedV1.push('image_size="8K"')
    if (mimeType === 'image/png') blockedV1.push('mime_type="image/png"')
    if (effectiveBg) blockedV1.push('background')
    if (isUpscale || isSvgLayering) blockedV1.push(`task="${params.imageTask?.toLowerCase()}"`)
    if (hasMask) blockedV1.push('mask annotations')
    if (blockedV1.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `Gemini Developer API /v1/interactions 不支持以下高阶特性：${blockedV1.join(', ')}；请改用 /v1beta/interactions`,
          `Gemini Developer API /v1/interactions does not support ${blockedV1.join(', ')}; use /v1beta/interactions instead.`,
        ),
      )
    }
  }

  // 构建 input[]（硬二值掩码通过 annotations 嵌套标记）
  const inputBlocks: Record<string, unknown>[] = []
  const partResolution = params.mediaResolution?.trim().toLowerCase() || ''
  if (hasMask && markup) {
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
    const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
    const baseMime = await detectBlobMime(refImages[0].blob, refImages[0].mime)
    inputBlocks.push({
      type: 'image',
      mime_type: baseMime,
      data: await blobToBase64(refImages[0].blob),
      ...(partResolution ? { resolution: partResolution } : {}),
      annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
    })
    inputBlocks.push({
      type: 'image',
      mime_type: 'image/png',
      data: await blobToBase64(maskBlob),
      annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
    })
    for (const img of refImages.slice(1)) {
      inputBlocks.push({
        type: 'image',
        mime_type: await detectBlobMime(img.blob, img.mime),
        data: await blobToBase64(img.blob),
        ...(partResolution ? { resolution: partResolution } : {}),
      })
    }
  } else {
    for (const img of refImages) {
      inputBlocks.push({
        type: 'image',
        mime_type: await detectBlobMime(img.blob, img.mime),
        data: await blobToBase64(img.blob),
        ...(partResolution ? { resolution: partResolution } : {}),
      })
    }
  }

  if (isUpscale) {
    if (ctx.prompt.trim()) {
      warnings.push(
        tr(
          'Nano Banana 3 的无损超分 (UPSCALE) 模式不支持附带文本提示词，已自动省略提示词以防报 400',
          'Nano Banana 3 UPSCALE does not accept text prompts; omitted prompt to prevent HTTP 400.',
        ),
      )
    }
  } else {
    inputBlocks.push({ type: 'text', text: resolveGeminiEffectivePrompt(ctx) })
  }

  // 05 §5.3.1.3：response_format.image_size 仅接受预设档位（绝不传 WxH）；数组形态保留图文混排
  const imageRespFormat: Record<string, unknown> = { type: 'image' }
  if (mimeType) imageRespFormat.mime_type = mimeType
  if (effectiveBg) imageRespFormat.background = effectiveBg
  if (!isUpscale && !hasMask && !validatedCustomSize) {
    if (params.ratio && params.ratio !== 'auto') imageRespFormat.aspect_ratio = params.ratio
    if (presetImageSize) imageRespFormat.image_size = presetImageSize
  } else if (isUpscale && presetImageSize) {
    imageRespFormat.image_size = presetImageSize
  }

  const imageConfig: Record<string, unknown> = {}
  if (isUpscale) imageConfig.task = 'upscale'
  else if (isSvgLayering) imageConfig.task = 'svg_layering'
  if (validatedCustomSize) imageConfig.image_size = validatedCustomSize
  if (vertexAi && caps.allowPersonGeneration && params.personGeneration) {
    const pg = params.personGeneration.toLowerCase()
    imageConfig.person_generation = pg === 'dont_allow' ? 'allow_none' : pg
  }
  if (vertexAi && caps.allowPersonGeneration && params.prominentPeople) {
    imageConfig.prominent_people =
      params.prominentPeople === 'BLOCK_PROMINENT_PEOPLE' ? 'block' : 'allow'
  }

  const generationConfig: Record<string, unknown> = {}
  if (Object.keys(imageConfig).length > 0) generationConfig.image_config = imageConfig
  if (caps.allowThinking && params.thinkingLevel && caps.allowedThinkingLevels?.length && !isUpscale) {
    const lowerLevel = params.thinkingLevel.toLowerCase() as 'minimal' | 'medium' | 'high'
    if (caps.allowedThinkingLevels.includes(lowerLevel)) {
      generationConfig.thinking_level = lowerLevel
    }
  }
  if (caps.allowSamplingParams && params.seed != null) {
    generationConfig.seed = params.seed
  }

  const wantStream = extra.stream === false ? false : params.streamOutput === true || extra.stream === true
  const body: Record<string, unknown> = {
    model,
    input: inputBlocks,
    response_format: [{ type: 'text' }, imageRespFormat],
    ...(Object.keys(generationConfig).length > 0 ? { generation_config: generationConfig } : {}),
    ...(wantStream ? { stream: true } : {}),
  }
  overlayExtraOntoBody(body, extra)

  const headers: Record<string, string> = {
    ...buildAuthHeaders(provider),
    // 05 §5.3.1.3：Dev API /v1beta/interactions 裸调 REST 建议携带 Api-Revision: 2026-05-20 锁定现代 steps[] + annotations 结构
    ...(isGeminiDeveloperApiUrl(url) && !geminiDevV1 ? { 'Api-Revision': '2026-05-20' } : {}),
  }

  const timeoutMs = resolveGeminiTimeoutMs(ctx)
  let raw = await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs,
    hooks: geminiHooks,
  })

  // 05 §5.3.1.3 & §5.5.4：background: true 异步后台轮询（仅 status === "completed" 放行，取消时尽力 POST /cancel）
  if (
    isPlainObject(raw) &&
    typeof raw.id === 'string' &&
    raw.id.trim() &&
    (raw.status === 'queued' || raw.status === 'in_progress')
  ) {
    const interactionId = raw.id.trim()
    const cleanBase = url.replace(/\/+$/, '')
    const pollUrl = `${cleanBase}/${encodeURIComponent(interactionId)}`
    const cancelUrl = `${pollUrl}/cancel`
    const deadline = Date.now() + Math.max(timeoutMs, INTERACTIONS_POLL_TIMEOUT_MS)
    let pollInterval = INTERACTIONS_POLL_INTERVAL_MS

    try {
      while (
        isPlainObject(raw) &&
        (raw.status === 'queued' || raw.status === 'in_progress')
      ) {
        if (Date.now() > deadline) {
          throw new ApiError(
            'timeout',
            tr(
              `Google Interactions 后台任务轮询超时（id=${interactionId}）`,
              `Google Interactions background polling timed out (id=${interactionId})`,
            ),
          )
        }
        await sleepAbortable(pollInterval, signal)
        pollInterval = Math.min(INTERACTIONS_POLL_MAX_INTERVAL_MS, Math.round(pollInterval * 1.25))
        raw = await requestJson(pollUrl, {
          method: 'GET',
          headers,
          signal,
          timeoutMs: 30000,
          hooks: geminiHooks,
        })
      }
    } catch (err) {
      if (signal?.aborted) {
        void requestJson(cancelUrl, { method: 'POST', headers, timeoutMs: 5000 }).catch(() => {})
      }
      throw err
    }
  }

  return finalizeGoogleResult(raw, params.outputFormat, warnings, 'Gemini Interactions', {
    expectSvgLayering: isSvgLayering,
  })
}

