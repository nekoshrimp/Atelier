import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isGeminiDevApiV1Url,
  isGeminiDeveloperApiUrl,
  isGoogleInteractionsEndpoint,
  isVertexAiUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { ApiError, blobToBase64, requestJson } from '../../http'
import { geminiHooks } from '../../hooks/gemini'
import { isPlainObject, mergeExtraOptions } from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  collectGoogleLifecycleWarnings,
  detectBlobMime,
  finalizeGoogleResult,
  GEMINI_UNSUPPORTED_ALL_GEN_KEYS,
  GEMINI_UNSUPPORTED_SAMPLING_KEYS,
  normalizeGeminiImageSize,
  toGeminiStreamUrl,
  validateCustomPixelSize,
  validatePlatformAndExtraGuards,
  type GeminiGenerateCaps,
} from './common'
import {
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
  validateNanoBanana3Constraints,
} from './helpers'
import { runGoogleInteractionsApi } from './interactions'

export async function runIsolatedGeminiGenerateContent(
  ctx: GenerateContext,
  caps: GeminiGenerateCaps,
): Promise<AdapterResult> {
  if (caps.allowTask) validateNanoBanana3Constraints(ctx)
  const { provider, model, refImages, markup, params, signal } = ctx
  if (caps.maxRefs && refImages.length > caps.maxRefs) {
    throw new ApiError(
      'reference',
      tr(
        `该 Gemini 模型单次最多支持传入 ${caps.maxRefs} 张参考图`,
        `This Gemini model accepts at most ${caps.maxRefs} reference images per request`,
      ),
    )
  }

  const baseEndpoint = resolveImageEndpoint(provider, model, refImages.length > 0)
  if (isGoogleInteractionsEndpoint(baseEndpoint)) {
    return runGoogleInteractionsApi(ctx, caps, baseEndpoint)
  }

  const isUpscale = caps.allowTask && params.imageTask === 'UPSCALE'
  const isSvgLayering = caps.allowTask && params.imageTask === 'SVG_LAYERING'
  const isLayerDecomp = caps.allowTask && params.imageTask === 'LAYER_DECOMPOSITION'
  const extra = mergeExtraOptions(ctx)
  const url = params.streamOutput === true ? toGeminiStreamUrl(baseEndpoint) : baseEndpoint
  const vertexAi = isVertexAiUrl(url)
  const geminiDevApi = isGeminiDeveloperApiUrl(url)
  const geminiDevV1 = isGeminiDevApiV1Url(url)
  const warnings: string[] = []

  collectGoogleLifecycleWarnings(model, url, warnings)
  validatePlatformAndExtraGuards(url, extra, caps, model)

  // 05 §5.1.1 & §5.3.3 A：Vertex AI 上 gemini-2.5-flash-image 单图 inline 严格限 7 MB
  if (vertexAi && caps.maxInlineBytesVertex) {
    for (const img of refImages) {
      if (img.blob.size > caps.maxInlineBytesVertex) {
        throw new ApiError(
          'reference',
          tr(
            `${model} 在 Vertex AI 上单张内联参考图上限为 ${Math.round(caps.maxInlineBytesVertex / (1024 * 1024))} MB，请压缩图片或改用 GCS fileData.fileUri`,
            `${model} on Vertex AI limits inline images to ${Math.round(caps.maxInlineBytesVertex / (1024 * 1024))} MB each. Compress the image or use GCS fileData.fileUri.`,
          ),
        )
      }
    }
  }

  const hasMask = caps.allowBinaryMaskParts && !!markup && refImages.length > 0 && !isUpscale
  const mediaResChoice = params.mediaResolution?.trim().toLowerCase() || ''
  const usePerPartUltraHigh = mediaResChoice === 'ultra_high'
  const partMediaResObj = usePerPartUltraHigh
    ? { mediaResolution: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' } }
    : {}

  const parts: unknown[] = []
  if (hasMask && markup) {
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
    const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
    const baseMime = await detectBlobMime(refImages[0].blob, refImages[0].mime)
    parts.push({
      inlineData: {
        mimeType: baseMime,
        data: await blobToBase64(refImages[0].blob),
      },
      imageMetadata: { referenceType: 'BASE_IMAGE' },
      ...partMediaResObj,
    })
    parts.push({
      inlineData: {
        mimeType: 'image/png',
        data: await blobToBase64(maskBlob),
      },
      imageMetadata: { referenceType: 'MASK' },
    })
    for (const img of refImages.slice(1)) {
      parts.push({
        inlineData: {
          mimeType: await detectBlobMime(img.blob, img.mime),
          data: await blobToBase64(img.blob),
        },
        ...partMediaResObj,
      })
    }
  } else {
    for (const img of refImages) {
      const detectedMime = await detectBlobMime(img.blob, img.mime)
      if (
        isSvgLayering &&
        !['image/png', 'image/jpeg', 'image/webp'].includes(detectedMime.toLowerCase())
      ) {
        warnings.push(
          tr(
            `SVG_LAYERING 图转 SVG 仅支持 PNG / JPEG / WebP 输入（检测到 ${detectedMime}），服务端将省略 SVG 仅回退扁平 PNG 预览`,
            `SVG_LAYERING I2SVG only accepts PNG/JPEG/WebP inputs (detected ${detectedMime}); server will omit SVG and fall back to flat PNG.`,
          ),
        )
      }
      parts.push({
        inlineData: {
          mimeType: detectedMime,
          data: await blobToBase64(img.blob),
        },
        ...partMediaResObj,
      })
    }
  }

  // 05 §5.3.3 A & C：task="UPSCALE" 严禁传入非空 text part，否则返回 HTTP 400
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
    parts.push({ text: resolveGeminiEffectivePrompt(ctx) })
  }

  const imageConfig: Record<string, unknown> = {}
  if (isUpscale) {
    // 05 §5.3.3 C：UPSCALE 仅允许 2K / 4K / 8K（默认 2K），禁止 aspectRatio 与自定义 WxH
    const rawRes = params.resolution ? normalizeGeminiImageSize(params.resolution) : '2K'
    if (params.resolution && !['2K', '4K', '8K'].includes(rawRes)) {
      warnings.push(
        tr(
          `UPSCALE 仅支持 2K / 4K / 8K，已将「${params.resolution}」自动切换为 2K`,
          `UPSCALE only accepts 2K / 4K / 8K; adjusted "${params.resolution}" to 2K.`,
        ),
      )
    }
    const targetUpRes = ['2K', '4K', '8K'].includes(rawRes) ? rawRes : '2K'
    // 05 §5.3.3 C：直超 8K 要求输入 ≥ 2K 级（>2.1 MP / >2,048 个 32x32 patch 或长边 ≥ 4,096 px）
    if (targetUpRes === '8K' && refImages[0]) {
      const w = refImages[0].width || 0
      const h = refImages[0].height || 0
      if (w > 1 && h > 1) {
        const patches = Math.ceil(w / 32) * Math.ceil(h / 32)
        const area = w * h
        const longEdge = Math.max(w, h)
        if (patches <= 2048 && area <= 2_100_000 && longEdge < 4096) {
          throw new ApiError(
            'configuration',
            tr(
              `Nano Banana 3 直超 8K 要求输入图达到 2K 级以上（>2.1 MP / >2,048 patches 或长边 ≥ 4,096 px），当前底图仅 ${w}×${h}，请先超分到 2K 再超 8K`,
              `Nano Banana 3 direct 8K upscale requires an input ≥ 2K (>2.1 MP / >2,048 patches or long edge ≥ 4,096 px); got ${w}x${h}. Upscale to 2K first.`,
            ),
          )
        }
      }
    }
    imageConfig.imageSize = targetUpRes
    imageConfig.task = 'UPSCALE'
  } else if (hasMask) {
    // 05 §5.3.2 注 2 & §5.3.3 A/C：硬二值掩码编辑输出尺寸强制锁定为 BASE_IMAGE，传 4K/8K 会报 HTTP 400
    const reqRes = params.resolution ? normalizeGeminiImageSize(params.resolution) : ''
    if (reqRes === '4K' || reqRes === '8K') {
      warnings.push(
        tr(
          `硬二值掩码编辑（BASE_IMAGE + MASK）锁定输出为底图原尺寸，传入 ${reqRes} 会报 HTTP 400，已自动省略 imageSize`,
          `Binary mask editing (BASE_IMAGE + MASK) locks output to BASE_IMAGE dimensions and rejects ${reqRes} with HTTP 400; omitted imageSize.`,
        ),
      )
    }
    if (params.size?.trim()) {
      warnings.push(
        tr(
          '硬二值掩码编辑会忽略自定义像素尺寸并锁定底图原尺寸，已自动省略自定义尺寸',
          'Binary mask editing ignores custom pixel size and locks output to BASE_IMAGE dimensions.',
        ),
      )
    }
  } else {
    const customPixelSize =
      caps.allowCustomPixelSize && params.size?.trim() ? params.size.trim() : ''
    if (customPixelSize) {
      if (geminiDevApi) {
        throw new ApiError(
          'configuration',
          tr(
            '自定义像素尺寸 (WIDTHxHEIGHT) 仅 Vertex AI / Cloud Gemini Platform 支持，Gemini Developer API 传入会返回 HTTP 400，请清空自定义尺寸并改用 1K/2K/4K/8K 档位',
            'Custom pixel size (WIDTHxHEIGHT) is only supported on Vertex AI / Cloud Gemini Platform; Gemini Developer API returns HTTP 400. Clear custom size and use 1K/2K/4K/8K.',
          ),
        )
      }
      // 05 §5.3.3 C：使用自定义 WIDTHxHEIGHT 时必须省略 aspectRatio
      imageConfig.imageSize = validateCustomPixelSize(customPixelSize)
    } else {
      if (params.ratio && params.ratio !== 'auto') {
        imageConfig.aspectRatio = params.ratio
      }
      if (caps.allowImageSize && params.resolution) {
        const normRes = normalizeGeminiImageSize(params.resolution)
        if (!caps.allowedImageSizes || caps.allowedImageSizes.includes(normRes)) {
          imageConfig.imageSize = normRes
        } else {
          warnings.push(
            tr(
              `${model} 不支持分辨率档位「${normRes}」（仅支持 ${caps.allowedImageSizes.join('/')}），已自动省略 imageSize`,
              `${model} does not support imageSize "${normRes}" (allowed: ${caps.allowedImageSizes.join('/')}); omitted imageSize.`,
            ),
          )
        }
      }
    }
    if (isSvgLayering) {
      imageConfig.task = 'SVG_LAYERING'
    }
  }

  // 05 §5.1.1 & §5.3.3 C：personGeneration / prominentPeople 仅 Vertex AI 且仅 Gemini 3 / NB 2–3 支持（2.5-flash-image 不支持）
  if (vertexAi && caps.allowPersonGeneration) {
    if (params.personGeneration) {
      imageConfig.personGeneration =
        params.personGeneration === 'DONT_ALLOW'
          ? 'ALLOW_NONE'
          : params.personGeneration.toUpperCase()
    }
    if (params.prominentPeople) {
      imageConfig.prominentPeople = params.prominentPeople.toUpperCase()
    }
  }

  // 05 §5.3.3 C：background 为大写枚举（AUTO / TRANSPARENT / OPAQUE）；图层拆解绝不传 TRANSPARENT（会打穿第 0 层底图）
  let effectiveBg = ''
  if (caps.allowBackground && params.background && !isUpscale) {
    if (isLayerDecomp && params.background.toLowerCase() === 'transparent') {
      warnings.push(
        tr(
          'Nano Banana 3 图层分解（3–6 层）不可设置 background="TRANSPARENT"（会导致第 0 层底图也被镂空），已自动省略 background',
          'Nano Banana 3 Layer Decomposition must not set background="TRANSPARENT" (would punch out Layer 0); omitted background.',
        ),
      )
    } else {
      effectiveBg = params.background.toUpperCase()
      imageConfig.background = effectiveBg
    }
  }

  // 05 §5.1.1 & §5.3.3 C：Vertex AI 走 imageConfig.imageOutputOptions；Gemini Developer API 走 generationConfig.responseFormat.image
  let devResponseFormat: Record<string, unknown> | undefined
  if (vertexAi && (params.outputFormat || effectiveBg === 'TRANSPARENT')) {
    let fmt = (params.outputFormat || '').toLowerCase()
    if (effectiveBg === 'TRANSPARENT' && (!fmt || fmt === 'jpeg')) {
      if (fmt === 'jpeg') {
        warnings.push(
          tr(
            'TRANSPARENT 透明背景搭配 image/jpeg 会返回 HTTP 400，已自动切换为 image/png',
            'TRANSPARENT background cannot be paired with image/jpeg (HTTP 400); switched to image/png.',
          ),
        )
      }
      fmt = 'png'
    }
    if (fmt === 'png' || fmt === 'jpeg') {
      const outputOpts: Record<string, unknown> = { mimeType: `image/${fmt}` }
      if (fmt === 'jpeg' && params.outputCompression != null) {
        outputOpts.compressionQuality = Math.max(
          0,
          Math.min(100, Math.round(params.outputCompression)),
        )
      }
      imageConfig.imageOutputOptions = outputOpts
    }
  } else if (!vertexAi && params.outputFormat) {
    let fmt = params.outputFormat.toLowerCase()
    if (effectiveBg === 'TRANSPARENT' && fmt === 'jpeg') {
      warnings.push(
        tr(
          'TRANSPARENT 透明背景搭配 IMAGE_JPEG 会返回 HTTP 400，已自动切换为 IMAGE_PNG',
          'TRANSPARENT background cannot be paired with IMAGE_JPEG (HTTP 400); switched to IMAGE_PNG.',
        ),
      )
      fmt = 'png'
    }
    if (fmt === 'png' || fmt === 'jpeg') {
      if (geminiDevV1 && fmt === 'png') {
        throw new ApiError(
          'configuration',
          tr(
            'Gemini Developer API /v1 的 responseFormat.image.mimeType 仅支持 IMAGE_JPEG；如需指定 IMAGE_PNG，请将接口地址改为 /v1beta',
            'Gemini Developer API /v1 responseFormat.image.mimeType only supports IMAGE_JPEG. Switch Base URL to /v1beta for IMAGE_PNG.',
          ),
        )
      }
      devResponseFormat = {
        image: {
          mimeType: fmt === 'png' ? 'IMAGE_PNG' : 'IMAGE_JPEG',
        },
      }
    }
  }

  // 05 §5.1.1 & §5.3.1.1：Gemini Developer API /v1 不支持 background / task / Part.imageMetadata
  if (geminiDevV1) {
    const v1BetaOnly: string[] = []
    if (imageConfig.background) v1BetaOnly.push('imageConfig.background')
    if (imageConfig.task) v1BetaOnly.push('imageConfig.task')
    if (hasMask) v1BetaOnly.push('Part.imageMetadata (BASE_IMAGE/MASK)')
    if (v1BetaOnly.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `以下 Nano Banana 3 高阶特性在 Gemini Developer API 必须使用 /v1beta（当前为 /v1）：${v1BetaOnly.join(', ')}`,
          `These Nano Banana 3 features require /v1beta on Gemini Developer API (currently /v1): ${v1BetaOnly.join(', ')}`,
        ),
      )
    }
  }

  const thinkingConfig: Record<string, unknown> = {}
  if (caps.allowThinking && !isUpscale) {
    if (params.thinkingLevel && caps.allowedThinkingLevels?.length) {
      const lowerLevel = params.thinkingLevel.toLowerCase() as 'minimal' | 'medium' | 'high'
      if (caps.allowedThinkingLevels.includes(lowerLevel)) {
        thinkingConfig.thinkingLevel = lowerLevel.toUpperCase()
      }
    }
    if (params.includeThoughts != null) thinkingConfig.includeThoughts = params.includeThoughts
  }

  const extraGenCfg: Record<string, unknown> = isPlainObject(extra.generationConfig)
    ? { ...extra.generationConfig }
    : {}

  // 05 §5.3.3 B & §5.5.5 #1：所有 Nano Banana 生图模型一律剥离 maxOutputTokens
  for (const key of GEMINI_UNSUPPORTED_ALL_GEN_KEYS) {
    if (extraGenCfg[key] !== undefined) {
      delete extraGenCfg[key]
      warnings.push(
        tr(
          'Nano Banana 生图模型不支持 maxOutputTokens（会导致思考链耗尽配额返回 0 图），已自动剥离',
          'Nano Banana image models do not support maxOutputTokens (causes 0-image MAX_TOKENS); stripped automatically.',
        ),
      )
    }
  }

  if (!caps.allowSamplingParams) {
    // 05 §5.3.3 B & §5.5.5 #1：NB3 / NB2.1 传入任何采样/结构化输出参数均报 HTTP 400
    for (const key of GEMINI_UNSUPPORTED_SAMPLING_KEYS) {
      delete extraGenCfg[key]
    }
  }

  const extraImgCfg = isPlainObject(extraGenCfg.imageConfig)
    ? (extraGenCfg.imageConfig as Record<string, unknown>)
    : null
  const extraThinkCfg = isPlainObject(extraGenCfg.thinkingConfig)
    ? (extraGenCfg.thinkingConfig as Record<string, unknown>)
    : null
  const {
    imageConfig: _extraImg,
    thinkingConfig: _extraThink,
    ...restExtraGenCfg
  } = extraGenCfg

  const mergedImageConfig: Record<string, unknown> = {
    ...imageConfig,
    ...(extraImgCfg || {}),
  }
  if (
    hasMask &&
    typeof mergedImageConfig.imageSize === 'string' &&
    ['4K', '8K'].includes(mergedImageConfig.imageSize.toUpperCase())
  ) {
    throw new ApiError(
      'configuration',
      tr(
        '硬二值掩码编辑（BASE_IMAGE + MASK）严禁传入 imageSize="4K" 或 "8K"（会返回 HTTP 400）',
        'Hard binary mask editing (BASE_IMAGE + MASK) forbids imageSize="4K" or "8K" (returns HTTP 400).',
      ),
    )
  }

  const mergedThinkingConfig: Record<string, unknown> = {
    ...thinkingConfig,
    ...(extraThinkCfg || {}),
  }
  // 05 §5.3.3 E：thinkingBudget 与 thinkingLevel 不可同时传入（报 HTTP 400）
  if (
    mergedThinkingConfig.thinkingLevel !== undefined &&
    mergedThinkingConfig.thinkingBudget !== undefined
  ) {
    throw new ApiError(
      'configuration',
      tr(
        'thinkingConfig 中 thinkingLevel 与遗留字段 thinkingBudget 互斥，不可同时传入（会返回 HTTP 400）',
        'thinkingConfig.thinkingLevel and legacy thinkingBudget cannot be passed together (returns HTTP 400).',
      ),
    )
  }

  const topLevelMediaRes =
    mediaResChoice === 'low' || mediaResChoice === 'medium' || mediaResChoice === 'high'
      ? `MEDIA_RESOLUTION_${mediaResChoice.toUpperCase()}`
      : undefined

  const generationConfig: Record<string, unknown> = {
    responseModalities: ['TEXT', 'IMAGE'],
    ...(topLevelMediaRes ? { mediaResolution: topLevelMediaRes } : {}),
    ...(devResponseFormat ? { responseFormat: devResponseFormat } : {}),
    ...(caps.allowSamplingParams && params.seed != null ? { seed: params.seed } : {}),
    ...(Object.keys(mergedImageConfig).length ? { imageConfig: mergedImageConfig } : {}),
    ...(Object.keys(mergedThinkingConfig).length ? { thinkingConfig: mergedThinkingConfig } : {}),
    ...restExtraGenCfg,
  }

  const {
    generationConfig: _gc,
    tools: extraTools,
    systemInstruction: extraSys,
    ...restExtra
  } = extra

  if ((isUpscale || hasMask) && extraSys !== undefined) {
    warnings.push(
      tr(
        `${isUpscale ? 'UPSCALE 超分' : '硬二值掩码编辑'}不允许传入 systemInstruction（会报 HTTP 400），已自动省略`,
        `${isUpscale ? 'UPSCALE' : 'Binary mask editing'} forbids systemInstruction (HTTP 400); omitted automatically.`,
      ),
    )
  }

  // 05 §5.3.3 C & F：UPSCALE 与 SVG_LAYERING 均严禁启用 tools
  const forbidTools = isUpscale || isSvgLayering
  const mergedTools: unknown[] = !forbidTools && Array.isArray(extraTools) ? [...extraTools] : []
  const wantImageSearch = !forbidTools && caps.allowImageSearch && params.imageSearch === true
  const wantWebSearch = !forbidTools && caps.allowWebSearch && params.groundingSearch === true

  if (wantImageSearch || wantWebSearch) {
    const existingIdx = mergedTools.findIndex(
      (t) => isPlainObject(t) && (t.googleSearch !== undefined || t.google_search !== undefined),
    )
    if (existingIdx >= 0) {
      const existingTool = mergedTools[existingIdx] as Record<string, unknown>
      const gsKey = existingTool.googleSearch !== undefined ? 'googleSearch' : 'google_search'
      const curGs = isPlainObject(existingTool[gsKey])
        ? { ...(existingTool[gsKey] as Record<string, unknown>) }
        : {}
      if (wantImageSearch) {
        const curSearchTypes = isPlainObject(curGs.searchTypes) ? curGs.searchTypes : {}
        curGs.searchTypes = {
          ...curSearchTypes,
          ...(wantWebSearch ? { webSearch: {} } : {}),
          imageSearch: {},
        }
      }
      mergedTools[existingIdx] = { ...existingTool, [gsKey]: curGs }
    } else if (wantImageSearch) {
      mergedTools.push({
        googleSearch: {
          searchTypes: {
            ...(wantWebSearch ? { webSearch: {} } : {}),
            imageSearch: {},
          },
        },
      })
    } else {
      mergedTools.push({ googleSearch: {} })
    }
  }

  // 05 §5.3.3 F：校验 googleSearch.timeRangeFilter 必须成对提供 startTime 与 endTime
  for (const t of mergedTools) {
    if (!isPlainObject(t)) continue
    const gs = isPlainObject(t.googleSearch)
      ? t.googleSearch
      : isPlainObject(t.google_search)
        ? t.google_search
        : null
    if (gs && isPlainObject(gs.timeRangeFilter)) {
      const start = String(gs.timeRangeFilter.startTime || '').trim()
      const end = String(gs.timeRangeFilter.endTime || '').trim()
      if (!start || !end) {
        throw new ApiError(
          'configuration',
          tr(
            'googleSearch.timeRangeFilter 的 startTime 与 endTime 必须成对设置（RFC 3339 时间戳）',
            'googleSearch.timeRangeFilter requires both startTime and endTime (RFC 3339 timestamps).',
          ),
        )
      }
    }
  }

  const body: Record<string, unknown> = {
    ...restExtra,
    ...(!isUpscale && !hasMask && extraSys !== undefined ? { systemInstruction: extraSys } : {}),
    ...(mergedTools.length ? { tools: mergedTools } : {}),
    contents: [{ role: 'user', parts }],
    generationConfig,
  }

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: resolveGeminiTimeoutMs(ctx),
    hooks: geminiHooks,
  })
  return finalizeGoogleResult(raw, params.outputFormat, warnings, 'Gemini', {
    expectSvgLayering: isSvgLayering,
  })
}

