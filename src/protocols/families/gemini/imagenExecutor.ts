import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  getVertexAiLocation,
  isGeminiDeveloperApiUrl,
  isVertexAiUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import { ApiError, blobToBase64, requestJson } from '../../http'
import { geminiHooks } from '../../hooks/gemini'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { mergeExtraOptions, overlayExtraOntoBody } from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  collectGoogleLifecycleWarnings,
  detectBlobMime,
  finalizeGoogleResult,
  IMAGEN_UPSCALE_MAX_BYTES,
  IMAGEN_UPSCALE_MAX_PIXELS,
  normalizeGeminiImageSize,
  VTO_MAX_INLINE_BYTES,
} from './common'

function buildVertexImagenOutputOptions(
  vertexAi: boolean,
  params: GenerateContext['params'],
): Record<string, unknown> {
  const outputOptions: Record<string, unknown> = {}
  if (!vertexAi) return outputOptions
  if (params.outputFormat === 'png' || params.outputFormat === 'jpeg') {
    outputOptions.mimeType = `image/${params.outputFormat}`
  }
  // 05 §5.4.2 / §5.4.4 / §5.4.5：compressionQuality 仅对 JPEG 有效，输出 PNG 时必须省略
  if ((params.outputFormat === 'jpeg' || !params.outputFormat) && params.outputCompression != null) {
    if (!outputOptions.mimeType) outputOptions.mimeType = 'image/jpeg'
    outputOptions.compressionQuality = Math.max(
      0,
      Math.min(100, Math.round(params.outputCompression)),
    )
  }
  return outputOptions
}

function normalizeImagenPersonGeneration(raw?: string): string {
  if (!raw) return ''
  const lower = raw.toLowerCase()
  return lower === 'allow_none' ? 'dont_allow' : lower
}

function clampImagenSeed(seed?: number | null): number | null {
  if (seed == null || !Number.isFinite(seed)) return null
  return Math.min(2147483647, Math.max(1, Math.round(seed)))
}

export async function runIsolatedImagenPredict(
  ctx: GenerateContext,
  opts: {
    allowImageSize: boolean
    allowEnhancePrompt: boolean
    allowNegativePrompt: boolean
    maxSamples: number
  },
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  if (refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        'Google Imagen predict 文生图接口不支持传入参考图，改图请使用 Gemini Nano Banana 3、3.1 Flash Image 或 Vertex AI 专用编辑模型',
        'Google Imagen predict is text-to-image only. Use Gemini Nano Banana 3, 3.1 Flash Image, or a specialized Vertex AI edit model.',
      ),
    )
  }
  const extra = mergeExtraOptions(ctx)
  const url = resolveImageEndpoint(provider, model, false)
  const vertexAi = isVertexAiUrl(url)
  const warnings: string[] = []
  collectGoogleLifecycleWarnings(model, url, warnings)

  const outputOptions = buildVertexImagenOutputOptions(vertexAi, params)
  const validSeed = clampImagenSeed(params.seed)
  const personGen = normalizeImagenPersonGeneration(params.personGeneration)

  if (validSeed != null && params.watermark === true) {
    warnings.push(
      tr(
        'Imagen 使用 seed 必须关闭 addWatermark，已自动覆盖为 addWatermark=false',
        'Imagen requires addWatermark=false when seed is set; automatically set addWatermark=false.',
      ),
    )
  }

  const parameters: Record<string, unknown> = {
    sampleCount: Math.max(1, Math.min(opts.maxSamples, Number(params.n) || 1)),
    ...(params.ratio && params.ratio !== 'auto' ? { aspectRatio: params.ratio } : {}),
    ...(opts.allowImageSize && params.resolution
      ? { [vertexAi ? 'sampleImageSize' : 'imageSize']: normalizeGeminiImageSize(params.resolution) }
      : {}),
    ...(personGen ? { personGeneration: personGen } : {}),
    ...(opts.allowNegativePrompt && params.negativePrompt?.trim()
      ? { negativePrompt: params.negativePrompt.trim() }
      : {}),
    ...(opts.allowEnhancePrompt
      ? validSeed != null
        ? { enhancePrompt: false }
        : params.promptExtend != null
          ? { enhancePrompt: params.promptExtend }
          : {}
      : {}),
    ...(validSeed != null
      ? { seed: validSeed, addWatermark: false }
      : params.watermark != null
        ? { addWatermark: params.watermark }
        : {}),
    ...(Object.keys(outputOptions).length ? { outputOptions } : {}),
  }
  overlayExtraOntoBody(parameters, extra)

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body: { instances: [{ prompt }], parameters },
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: geminiHooks,
  })
  return finalizeGoogleResult(raw, params.outputFormat, warnings, 'Imagen')
}

// ============================================================================
// 独立协议 1：Vertex AI Imagen 4 无损超分 (`imagen-4.0-upscale-preview`, 05 §5.4.4)
// ============================================================================

export async function executeImagen4Upscale(ctx: GenerateContext): Promise<AdapterResult> {
    const { provider, model, prompt, refImages, params, signal } = ctx
    const url = resolveImageEndpoint(provider, model, true)
    if (isGeminiDeveloperApiUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'imagen-4.0-upscale-preview 仅 Vertex AI 支持，不支持 Gemini Developer API',
          'imagen-4.0-upscale-preview is only supported on Vertex AI, not Gemini Developer API.',
        ),
      )
    }
    if (refImages.length !== 1) {
      throw new ApiError(
        'reference',
        tr(
          'imagen-4.0-upscale-preview 需要且仅支持 1 张输入图像（PNG 或 JPEG，≤ 10 MB）',
          'imagen-4.0-upscale-preview requires exactly 1 input image (PNG or JPEG, <= 10 MB).',
        ),
      )
    }
    const img = refImages[0]
    if (img.blob.size > IMAGEN_UPSCALE_MAX_BYTES) {
      throw new ApiError(
        'reference',
        tr(
          'imagen-4.0-upscale-preview 输入图不得超过 10 MB',
          'imagen-4.0-upscale-preview input image must be <= 10 MB.',
        ),
      )
    }
    const mime = await detectBlobMime(img.blob, img.mime)
    if (mime !== 'image/png' && mime !== 'image/jpeg') {
      throw new ApiError(
        'reference',
        tr(
          `imagen-4.0-upscale-preview 仅支持 PNG / JPEG 输入（检测到 ${mime}）`,
          `imagen-4.0-upscale-preview only accepts PNG or JPEG input (got ${mime}).`,
        ),
      )
    }
    const rawFactor = String(params.resolution || 'x2').toLowerCase()
    const upscaleFactor = rawFactor === 'x3' || rawFactor === 'x4' ? rawFactor : 'x2'
    const mult = Number(upscaleFactor.slice(1))
    if (img.width && img.height && img.width > 0 && img.height > 0) {
      const outPixels = img.width * mult * img.height * mult
      if (outPixels > IMAGEN_UPSCALE_MAX_PIXELS) {
        throw new ApiError(
          'configuration',
          tr(
            `超分输出总像素 (${(outPixels / 1_000_000).toFixed(1)} MP) 超出 imagen-4.0-upscale-preview 的 17 MP 上限，请调低倍率`,
            `Upscaled output (${(outPixels / 1_000_000).toFixed(1)} MP) exceeds the 17 MP cap for imagen-4.0-upscale-preview. Lower the upscale factor.`,
          ),
        )
      }
    }

    const extra = mergeExtraOptions(ctx)
    const outputOptions = buildVertexImagenOutputOptions(true, params)
    const personGen = normalizeImagenPersonGeneration(params.personGeneration)
    const upscaleConfig: Record<string, unknown> = {
      upscaleFactor,
      ...(params.enhanceInputImage != null ? { enhanceInputImage: params.enhanceInputImage } : {}),
    }
    const parameters: Record<string, unknown> = {
      mode: 'upscale',
      upscaleConfig,
      ...(params.watermark != null ? { addWatermark: params.watermark } : {}),
      ...(personGen ? { personGeneration: personGen } : {}),
      ...(Object.keys(outputOptions).length ? { outputOptions } : {}),
    }
    overlayExtraOntoBody(parameters, extra)

    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body: {
        instances: [
          {
            prompt: prompt.trim() || 'Upscale the image',
            image: { bytesBase64Encoded: await blobToBase64(img.blob) },
          },
        ],
        parameters,
      },
      signal,
      timeoutMs: Math.max(provider.requestTimeoutMs, 240000),
      hooks: geminiHooks,
    })
    return finalizeGoogleResult(raw, params.outputFormat, [], 'Imagen Upscale')
}

export async function executeImagen3Capability(ctx: GenerateContext): Promise<AdapterResult> {
    const { provider, model, prompt, refImages, markup, params, signal } = ctx
    const url = resolveImageEndpoint(provider, model, refImages.length > 0)
    if (isGeminiDeveloperApiUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'imagen-3.0-capability-001 仅 Vertex AI 支持，不支持 Gemini Developer API',
          'imagen-3.0-capability-001 is only supported on Vertex AI, not Gemini Developer API.',
        ),
      )
    }
    if (refImages.length > 4) {
      throw new ApiError(
        'reference',
        tr(
          'imagen-3.0-capability-001 单次最多支持 4 张参考图',
          'imagen-3.0-capability-001 accepts at most 4 reference images.',
        ),
      )
    }
    const extra = mergeExtraOptions(ctx)
    const warnings: string[] = []
    collectGoogleLifecycleWarnings(model, url, warnings)

    const { referenceImages: extraRefImages, ...restExtraParams } = extra
    const editMode =
      params.imagenEditMode ||
      (markup && refImages.length > 0 ? 'EDIT_MODE_INPAINT_INSERTION' : '')

    let referenceImages: unknown[] = []
    if (Array.isArray(extraRefImages)) {
      referenceImages = extraRefImages
    } else if (refImages.length > 0) {
      let nextId = 1
      referenceImages.push({
        referenceType: 'REFERENCE_TYPE_RAW',
        referenceId: nextId++,
        referenceImage: { bytesBase64Encoded: await blobToBase64(refImages[0].blob) },
      })
      if (markup) {
        const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
        const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
        const dilation = editMode === 'EDIT_MODE_BGSWAP' ? 0.0 : 0.01
        referenceImages.push({
          referenceType: 'REFERENCE_TYPE_MASK',
          referenceId: nextId++,
          referenceImage: { bytesBase64Encoded: await blobToBase64(maskBlob) },
          maskImageConfig: {
            maskMode: 'MASK_MODE_USER_PROVIDED',
            dilation,
          },
        })
      }
      for (const extraRef of refImages.slice(1)) {
        referenceImages.push({
          referenceType:
            editMode === 'EDIT_MODE_STYLE'
              ? 'REFERENCE_TYPE_STYLE'
              : editMode === 'EDIT_MODE_CONTROLLED_EDITING'
                ? 'REFERENCE_TYPE_CONTROL'
                : 'REFERENCE_TYPE_DEFAULT',
          referenceId: nextId++,
          referenceImage: { bytesBase64Encoded: await blobToBase64(extraRef.blob) },
        })
      }
    }

    const outputOptions = buildVertexImagenOutputOptions(true, params)
    const validSeed = clampImagenSeed(params.seed)
    const personGen = normalizeImagenPersonGeneration(params.personGeneration)
    const parameters: Record<string, unknown> = {
      sampleCount: Math.max(1, Math.min(4, Number(params.n) || 1)),
      ...(editMode ? { editMode } : {}),
      ...(params.steps != null
        ? { editConfig: { baseSteps: Math.max(1, Math.min(75, Math.round(params.steps))) } }
        : {}),
      ...(params.guidanceScale != null
        ? { guidanceScale: Math.max(0, Math.min(500, params.guidanceScale)) }
        : {}),
      ...(params.negativePrompt?.trim() ? { negativePrompt: params.negativePrompt.trim() } : {}),
      ...(personGen ? { personGeneration: personGen } : {}),
      ...(validSeed != null
        ? { seed: validSeed, addWatermark: false }
        : params.watermark != null
          ? { addWatermark: params.watermark }
          : {}),
      ...(Object.keys(outputOptions).length ? { outputOptions } : {}),
    }
    overlayExtraOntoBody(parameters, restExtraParams)

    const instance: Record<string, unknown> = {
      prompt,
      ...(referenceImages.length > 0 ? { referenceImages } : {}),
    }

    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body: { instances: [instance], parameters },
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: geminiHooks,
    })
    return finalizeGoogleResult(raw, params.outputFormat, warnings, 'Imagen 3 Capability')
}

export async function executeImagenProductRecontext(ctx: GenerateContext): Promise<AdapterResult> {
    const { provider, model, prompt, refImages, params, signal } = ctx
    const url = resolveImageEndpoint(provider, model, true)
    if (isGeminiDeveloperApiUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'imagen-product-recontext-preview-06-30 仅 Vertex AI 支持，不支持 Gemini Developer API',
          'imagen-product-recontext-preview-06-30 is only supported on Vertex AI.',
        ),
      )
    }
    if (refImages.length === 0 || refImages.length > 3) {
      throw new ApiError(
        'reference',
        tr(
          '商品场景重构需要传入 1–3 张同一商品的不同视角参考图',
          'Product Recontext requires 1 to 3 product angle images.',
        ),
      )
    }
    const extra = mergeExtraOptions(ctx)
    const productImages = await Promise.all(
      refImages.map(async (img) => ({
        image: { bytesBase64Encoded: await blobToBase64(img.blob) },
      })),
    )
    const outputOptions = buildVertexImagenOutputOptions(true, params)
    const validSeed = clampImagenSeed(params.seed)
    const personGen = normalizeImagenPersonGeneration(params.personGeneration)
    const parameters: Record<string, unknown> = {
      sampleCount: Math.max(1, Math.min(4, Number(params.n) || 1)),
      ...(validSeed != null
        ? { seed: validSeed, addWatermark: false, enhancePrompt: false }
        : {
            ...(params.promptExtend != null ? { enhancePrompt: params.promptExtend } : {}),
            ...(params.watermark != null ? { addWatermark: params.watermark } : {}),
          }),
      ...(personGen ? { personGeneration: personGen } : {}),
      ...(Object.keys(outputOptions).length ? { outputOptions } : {}),
    }
    overlayExtraOntoBody(parameters, extra)

    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body: {
        instances: [{ prompt, productImages }],
        parameters,
      },
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: geminiHooks,
    })
    return finalizeGoogleResult(raw, params.outputFormat, [], 'Imagen Product Recontext')
}

export async function executeVirtualTryOn(ctx: GenerateContext): Promise<AdapterResult> {
    const { provider, model, prompt, refImages, markup, params, signal } = ctx
    const url = resolveImageEndpoint(provider, model, true)
    if (isGeminiDeveloperApiUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          'virtual-try-on-001 仅支持 Vertex AI 单区域 :predict 端点，不支持 Gemini Developer API',
          'virtual-try-on-001 is only supported on Vertex AI regional :predict endpoints, not Gemini Developer API.',
        ),
      )
    }
    const vertexLoc = getVertexAiLocation(url)
    if (isVertexAiUrl(url) && vertexLoc === 'global') {
      throw new ApiError(
        'configuration',
        tr(
          'virtual-try-on-001 不支持 Vertex AI locations/global 全球端点（会报 HTTP 404），请改用单区域端点（如 us-central1 / europe-west4 / asia-northeast1）',
          'virtual-try-on-001 does not support Vertex AI locations/global (returns HTTP 404). Use a regional endpoint such as us-central1, europe-west4, or asia-northeast1.',
        ),
      )
    }
    // 05 §5.4.5.2：严格要求 1 张人物图 + 1 张单件服饰图（总输入图严格为 2 张）
    if (refImages.length !== 2) {
      throw new ApiError(
        'reference',
        tr(
          'virtual-try-on-001 需要严格传入 2 张参考图：第 1 张为人物图 (personImage)，第 2 张为单件服饰图 (productImages[0])',
          'virtual-try-on-001 requires exactly 2 reference images: #1 person image (personImage) and #2 single garment image (productImages[0]).',
        ),
      )
    }
    for (let i = 0; i < refImages.length; i++) {
      const img = refImages[i]
      if (img.blob.size > VTO_MAX_INLINE_BYTES) {
        throw new ApiError(
          'reference',
          tr(
            `virtual-try-on-001 内联单图上限为 7 MB（第 ${i + 1} 张超限），请压缩图片或改用 gcsUri`,
            `virtual-try-on-001 inline image limit is 7 MB (image #${i + 1} exceeded limit). Compress or use gcsUri.`,
          ),
        )
      }
      const mime = await detectBlobMime(img.blob, img.mime)
      if (mime !== 'image/png' && mime !== 'image/jpeg') {
        throw new ApiError(
          'reference',
          tr(
            `virtual-try-on-001 仅接受 image/jpeg 或 image/png 输入（第 ${i + 1} 张检测到 ${mime}）`,
            `virtual-try-on-001 only accepts image/jpeg or image/png inputs (image #${i + 1} is ${mime}).`,
          ),
        )
      }
    }

    const extra = mergeExtraOptions(ctx)
    const productItem: Record<string, unknown> = {
      image: { bytesBase64Encoded: await blobToBase64(refImages[1].blob) },
    }
    if (markup) {
      const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
      productItem.maskImage = { bytesBase64Encoded: await blobToBase64(maskBlob) }
    }

    const instance: Record<string, unknown> = {
      ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      personImage: { image: { bytesBase64Encoded: await blobToBase64(refImages[0].blob) } },
      productImages: [productItem],
    }

    const outputOptions = buildVertexImagenOutputOptions(true, params)
    const validSeed = clampImagenSeed(params.seed)
    const personGen = normalizeImagenPersonGeneration(params.personGeneration)
    const parameters: Record<string, unknown> = {
      sampleCount: Math.max(1, Math.min(4, Number(params.n) || 1)),
      ...(params.steps != null ? { baseSteps: Math.max(1, Math.round(params.steps)) } : {}),
      ...(personGen ? { personGeneration: personGen } : {}),
      ...(validSeed != null
        ? { seed: validSeed, addWatermark: false }
        : params.watermark != null
          ? { addWatermark: params.watermark }
          : {}),
      ...(Object.keys(outputOptions).length ? { outputOptions } : {}),
    }
    overlayExtraOntoBody(parameters, extra)

    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body: { instances: [instance], parameters },
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: geminiHooks,
    })
    return finalizeGoogleResult(raw, params.outputFormat, [], 'Virtual Try-On')
}
