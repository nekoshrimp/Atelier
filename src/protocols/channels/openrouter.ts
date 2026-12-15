import { tr } from '@/lib/i18n'
import { fetchOpenRouterCapabilities, type OpenRouterEndpointSpec } from '../capabilities'
import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import {
  clampGifDurationMs,
  clampGifFrames,
  hasCustomGptImageSizes,
  hasGptMarkupSupport,
  isGptImage26,
  isNanoBanana3,
  parseGptImageModel,
} from '../gptImage'
import { overlayToBinaryMaskBlob, overlayToOpenAiAlphaMaskBlob, validateMarkupOverlay } from '../maskCanvas'
import { ApiError, blobToDataUrl, requestJson, safeSnippet } from '../http'
import { openrouterHooks } from '../hooks/openrouter'
import {
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../shared'
import type { AdapterResult, GenerateContext } from '../types'
import {
  isOfficialNanoBananaTask,
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
  validateNanoBanana3Constraints,
} from '../families/gemini'
import { resolveOpenAiPixelSize, validateGptImage26Constraints } from '../families/openai'
import { buildRecraftControls } from '../families/recraft'
import {
  applyMatchingCellOverrides,
  isGemini25Model,
  isGeminiOrBananaModel,
  parseWxH,
  type CellOverride,
} from './shared'

function openRouterRejectsPixelSize(model: string): boolean {
  const lower = model.trim().toLowerCase()
  return (
    lower.includes('grok-imagine') ||
    /flux[-_.]?3/i.test(lower) ||
    /riverflow[-_.]?v2(?!\.6|-6)(?:[-.]|$)/i.test(lower)
  )
}

interface OpenRouterPassthroughState {
  ctx: GenerateContext
  specId?: string | null
  model: string
  lowerModel: string
  passthroughCandidates: Record<string, unknown>
  warnings: string[]
}

const fluxPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ model }) => /flux/i.test(model),
  apply: ({ ctx, specId, model, lowerModel, passthroughCandidates }) => {
    const { params } = ctx
    const isFlux31 = specId === 'bfl:flux-3.1-image' || /flux[-_.]?3[-_.]?1/i.test(lowerModel)
    const isFlux3Base =
      specId === 'bfl:flux-3-image' ||
      (/flux[-_.]?3/i.test(lowerModel) && !isFlux31 && !lowerModel.includes('klein'))
    if (isFlux31 && params.bflGrounding) {
      passthroughCandidates.grounding = params.bflGrounding
    } else if (isFlux3Base && params.bflGrounding) {
      passthroughCandidates.grounding = params.bflGrounding !== 'off'
    }
    if (params.promptExtend === false && specId !== 'bfl:flux-2-flex' && !/flex/i.test(model)) {
      passthroughCandidates.disable_pup = true
    } else if (
      params.promptExtend != null &&
      (specId === 'bfl:flux-2-flex' || /flex/i.test(model))
    ) {
      passthroughCandidates.prompt_upsampling = params.promptExtend
    }
  },
}

const recraftPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ model }) => /recraft/i.test(model),
  apply: ({ ctx, passthroughCandidates }) => {
    const { params } = ctx
    const recraftControls = buildRecraftControls(params)
    if (recraftControls) passthroughCandidates.controls = recraftControls
    if (params.styleId?.trim()) passthroughCandidates.style_id = params.styleId.trim()
    if (params.styleMatch) passthroughCandidates.style_match = params.styleMatch
    if (params.seed != null) passthroughCandidates.random_seed = params.seed
  },
}

const seedreamPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ model }) => /seedream/i.test(model),
  apply: ({ ctx, passthroughCandidates }) => {
    const { params } = ctx
    // 02 §2.2.4 & §2.4.2：Seedream 5.5 开启 layer_decomposition 时必须携带 layer_decomposition_options.max_images (2..16)
    if (params.imageTask === 'LAYER_DECOMPOSITION') {
      passthroughCandidates.layer_decomposition = true
      const maxLayers =
        params.maxImages != null ? Math.max(2, Math.min(16, Math.round(params.maxImages))) : 8
      passthroughCandidates.layer_decomposition_options = { max_images: maxLayers }
    }
  },
}

const maiPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ lowerModel }) => /mai[-_.]?image/i.test(lowerModel),
  apply: ({ ctx, passthroughCandidates }) => {
    if (ctx.params.groundingSearch != null) {
      passthroughCandidates.web_grounding = ctx.params.groundingSearch
    }
  },
}

const kreaPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ lowerModel }) => /(?:^|\/)(?:k3-edit|krea-2)/i.test(lowerModel),
  apply: ({ ctx, specId, lowerModel, passthroughCandidates }) => {
    const { params } = ctx
    const isK3Edit = specId === 'krea:k3-edit' || /(?:^|\/)k3-edit/i.test(lowerModel)
    if (isK3Edit) {
      if (params.promptExtend === false) passthroughCandidates.skip_prompt_expansion = true
      if (params.thinkingMode != null) passthroughCandidates.thinking_mode = params.thinkingMode
    } else if (params.strength != null) {
      passthroughCandidates.strength = params.strength
    }
  },
}

const minimaxH3PassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ lowerModel }) => /minimax-h3/i.test(lowerModel),
  apply: ({ ctx, passthroughCandidates, warnings }) => {
    if (ctx.params.promptExtend != null) {
      // 14 §14.5.2 元数据探测 Bug 避坑：OpenRouter 合并 T2I/Edit 后仍暴露 disable_prompt_enhanced，但带 input_references 参考图时切勿设为 true
      if (ctx.refImages.length > 0 && ctx.params.promptExtend === false) {
        warnings.push(
          tr(
            'OpenRouter MiniMax H3 传入参考图（input_references）时强制开启多模态扩写，已自动忽略 disable_prompt_enhanced: true',
            'OpenRouter MiniMax H3 with input_references requires prompt enhancement; ignored disable_prompt_enhanced: true.',
          ),
        )
        return
      }
      passthroughCandidates.disable_prompt_enhanced = !ctx.params.promptExtend
    }
  },
}

const geminiPassthroughCell: CellOverride<OpenRouterPassthroughState> = {
  matches: ({ specId, model }) =>
    specId !== undefined && specId !== null
      ? Boolean(specId.startsWith('google:') && !specId.startsWith('google:imagen'))
      : isGeminiOrBananaModel(model),
  apply: ({ ctx, specId, model, passthroughCandidates }) => {
    const { params } = ctx
    if (!isGemini25Model(model)) {
      if (params.thinkingLevel) {
        passthroughCandidates.thinking_level = params.thinkingLevel.toLowerCase()
      }
      if (params.groundingSearch === true) passthroughCandidates.web_search = true
    }
    const banana3 = specId !== undefined ? specId === 'google:nano-banana-3' : isNanoBanana3(model)
    if (banana3 && isOfficialNanoBananaTask(params.imageTask)) {
      passthroughCandidates.task = params.imageTask
    }
  },
}

const OPENROUTER_PASSTHROUGH_CELLS: Record<string, CellOverride<OpenRouterPassthroughState>> = {
  'bfl:': fluxPassthroughCell,
  'recraft:': recraftPassthroughCell,
  'volcengine:': seedreamPassthroughCell,
  'microsoft:': maiPassthroughCell,
  'krea:': kreaPassthroughCell,
  'minimax:h3-image': minimaxH3PassthroughCell,
  'google:': geminiPassthroughCell,
}

const OPENROUTER_PASSTHROUGH_FALLBACKS: CellOverride<OpenRouterPassthroughState>[] = [
  fluxPassthroughCell,
  recraftPassthroughCell,
  seedreamPassthroughCell,
  maiPassthroughCell,
  kreaPassthroughCell,
  minimaxH3PassthroughCell,
  geminiPassthroughCell,
]

/**
 * 聚合网关 1：OpenRouter `/api/v1/images`（及 `/api/v1/images/jobs` 异步作业）专属驱动
 * - 顶层仅发 OpenRouter 官方契约字段；所有上游专有参数均先暂存至 passthroughCandidates，
 *   仅在 `/endpoints` 明确声明支持时写入 `provider.options[slug]`，绝不裸发到顶层触发 400。
 */
export async function executeOpenRouter(
  ctx: GenerateContext,
  specId?: string | null,
): Promise<AdapterResult> {
  validateGptImage26Constraints(ctx)
  validateNanoBanana3Constraints(ctx)
  const { provider, model, refImages, markup, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const isAsyncJobs = /\/images\/jobs\/?$/i.test(url)
  const prompt = resolveGeminiEffectivePrompt(ctx)
  const lowerModel = model.trim().toLowerCase()
  const banana3 = specId !== undefined ? specId === 'google:nano-banana-3' : isNanoBanana3(model)
  const isFlux31 = specId === 'bfl:flux-3.1-image' || /flux[-_.]?3[-_.]?1/i.test(lowerModel)
  const isRecraftUtility = /recraft[-_.]?v?4[-_.]1[-_.]utility/i.test(lowerModel)
  const isRecraftStyles = /recraft[-_.]?v?4[-_.]styles/i.test(lowerModel)
  const isSeedream =
    specId !== undefined ? Boolean(specId?.startsWith('volcengine:')) : /seedream/i.test(model)
  const isSeedreamDecompose = isSeedream && params.imageTask === 'LAYER_DECOMPOSITION'
  const isKrea =
    specId === 'krea:k3-edit' ||
    specId === 'krea:krea-2' ||
    /(?:^|\/)(?:k3-edit|krea-2)/i.test(lowerModel)
  const isK3Edit = specId === 'krea:k3-edit' || /(?:^|\/)k3-edit/i.test(lowerModel)
  const isMicrosoftMai =
    Boolean(specId?.startsWith('microsoft:')) || /mai[-_.]?image/i.test(lowerModel)
  const isMicrosoftMai27 = isMicrosoftMai && /mai[-_.]?image[-_.]?2\.7(?=$|[-_./:])/i.test(lowerModel)
  const isMiniMaxH3 = specId === 'minimax:h3-image' || /minimax-h3/i.test(lowerModel)
  const isRiverflow25Fast = /riverflow[-_.]?v2\.5-fast/i.test(lowerModel)
  const warnings: string[] = []
  const gptInfo = parseGptImageModel(model)
  const isPureGpt20 = !!gptInfo && gptInfo.major === 2 && gptInfo.minor === 0

  // 02 §2.2.6：必填参考图前置校验（Recraft V4 Styles 1–10 张、Krea K3 Edit 1–8 张）
  if (isRecraftStyles && refImages.length === 0 && !params.styleId?.trim()) {
    throw new ApiError(
      'reference',
      tr(
        'OpenRouter Recraft V4 Styles 系列须传入 1–10 张风格参考图（或在参数中填写 style_id）',
        'OpenRouter Recraft V4 Styles models require 1–10 style reference images (or a style_id).',
      ),
    )
  }
  if (isK3Edit && refImages.length === 0) {
    throw new ApiError(
      'reference',
      tr(
        'OpenRouter krea/k3-edit 为图生图编辑模型，须传入 1–8 张参考图',
        'OpenRouter krea/k3-edit requires 1–8 reference images.',
      ),
    )
  }
  // 13 §13.5.1：OpenRouter microsoft/mai-image-* 统一端点最多支持 5 张参考图
  if (isMicrosoftMai && refImages.length > 5) {
    throw new ApiError(
      'reference',
      tr(
        `OpenRouter Microsoft MAI-Image 最多支持 5 张参考图（当前传入 ${refImages.length} 张）`,
        `OpenRouter Microsoft MAI-Image supports at most 5 reference images (got ${refImages.length}).`,
      ),
    )
  }
  // 14 §14.5.2：OpenRouter minimax/minimax-h3-image* 最多支持 16 张参考图
  if (isMiniMaxH3 && refImages.length > 16) {
    throw new ApiError(
      'reference',
      tr(
        `OpenRouter MiniMax H3 Image 最多支持 16 张参考图（当前传入 ${refImages.length} 张）`,
        `OpenRouter MiniMax H3 Image supports at most 16 reference images (got ${refImages.length}).`,
      ),
    )
  }

  const extra = mergeExtraOptions(ctx)

  // 02 §2.3.2：异步作业 /api/v1/images/jobs 强制 URL 交付且严禁 stream / ZDR / layer_decomposition
  if (isAsyncJobs) {
    const extraProv = isPlainObject(extra.provider) ? extra.provider : null
    if (params.streamOutput === true || extra.stream === true) {
      throw new ApiError(
        'configuration',
        tr(
          'OpenRouter 异步作业 /api/v1/images/jobs 不支持 stream: true，请关闭流式输出或改用同步 /api/v1/images',
          'OpenRouter async /api/v1/images/jobs does not support stream: true. Disable streaming or use sync /api/v1/images.',
        ),
      )
    }
    if (params.zdr === true || extraProv?.zdr === true) {
      throw new ApiError(
        'configuration',
        tr(
          'OpenRouter 异步作业 /api/v1/images/jobs 强制落盘签名 URL，不兼容 ZDR 零数据留存策略',
          'OpenRouter async /api/v1/images/jobs requires signed URL storage and is incompatible with ZDR.',
        ),
      )
    }
    if (isSeedreamDecompose) {
      throw new ApiError(
        'configuration',
        tr(
          'OpenRouter 异步作业 /api/v1/images/jobs 不支持 Seedream 图层拆解（layer_decomposition），请改用同步 /api/v1/images',
          'OpenRouter async /api/v1/images/jobs does not support Seedream layer_decomposition. Use sync /api/v1/images.',
        ),
      )
    }
  }

  const caps = await fetchOpenRouterCapabilities(provider, model)
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  let effectiveFormat = params.outputFormat || ''
  let effectiveBg = params.background || ''
  // 13 §13.5.1：OpenRouter MAI-Image 仅 2.7* 支持 background (opaque | transparent)，2.6* 不支持，且全系禁传 "auto"
  if (isMicrosoftMai) {
    if (!isMicrosoftMai27 || effectiveBg === 'auto') {
      effectiveBg = ''
    }
  }
  if (
    effectiveBg === 'transparent' &&
    (isPureGpt20 ||
      isRiverflow25Fast ||
      effectiveFormat === 'gif' ||
      effectiveFormat === 'svg')
  ) {
    effectiveBg = ''
  }
  if (effectiveBg === 'transparent' && (!effectiveFormat || effectiveFormat === 'jpeg')) {
    effectiveFormat = 'png'
  }
  const n =
    (isGptImage26(model) && effectiveFormat === 'svg') || isSeedreamDecompose || isMicrosoftMai
      ? 1
      : Math.max(1, Math.min(10, Number(params.n) || 1))

  const wantStream =
    !isAsyncJobs && !isMiniMaxH3 && params.streamOutput === true && effectiveFormat !== 'gif'
  const body: Record<string, unknown> = {
    model,
    ...(!isRecraftUtility || prompt.trim() ? { prompt } : {}),
    ...(!isAsyncJobs ? { stream: wantStream } : {}),
    ...(!isKrea ? { n } : {}),
  }

  // 显式像素 size 与 aspect_ratio / resolution 互斥（Ch 2 §2.3.2）；OpenAI GPT Image 忽略 resolution（Ch 2 §2.2.2）
  const customSize = hasCustomGptImageSizes(model)
  const pixelSize = resolveOpenAiPixelSize(ctx)
  const explicitSize = params.size?.trim() || ''
  if (explicitSize && !openRouterRejectsPixelSize(model)) {
    body.size = explicitSize
  } else if (customSize && pixelSize && !openRouterRejectsPixelSize(model)) {
    body.size = pixelSize
  } else {
    if (params.resolution && !isGemini25Model(model) && !gptInfo) {
      const normalizedRes =
        params.resolution.trim().toLowerCase() === '768sq'
          ? '768'
          : params.resolution.trim().toUpperCase()
      body.resolution = normalizedRes
    }
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
  }

  if (params.quality) body.quality = params.quality
  if (effectiveFormat) body.output_format = effectiveFormat
  if (effectiveBg) body.background = effectiveBg
  if (
    (effectiveFormat === 'jpeg' || effectiveFormat === 'webp') &&
    params.outputCompression != null
  ) {
    body.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
  }
  if (params.seed != null && !isMiniMaxH3) body.seed = params.seed
  if (!isAsyncJobs && (params.responseFormat === 'url' || params.responseFormat === 'b64_json')) {
    body.response_format = params.responseFormat
  }
  if (params.safetyIdentifier?.trim()) body.user = params.safetyIdentifier.trim()

  if (isGptImage26(model) && effectiveFormat === 'gif') {
    const frames = params.frameCount != null ? clampGifFrames(params.frameCount) : 9
    if (params.frameCount != null) body.frame_count = frames
    if (params.frameDurationMs != null) {
      body.frame_duration_ms = clampGifDurationMs(params.frameDurationMs)
    }
    const dim = parseWxH(typeof body.size === 'string' ? body.size : null)
    if (dim && frames * dim.width * dim.height * n > 8_294_400) {
      throw new ApiError(
        'configuration',
        tr(
          `GIF 总像素预算超限（${frames} 帧 × ${dim.width}×${dim.height} × ${n} 超过 8,294,400），请调低帧数、张数或缩小尺寸`,
          `GIF pixel budget exceeded (${frames} frames × ${dim.width}×${dim.height} × ${n} > 8,294,400). Reduce frames, n, or size.`,
        ),
      )
    }
  }

  // 所有上游专有参数均暂存到 passthroughCandidates，仅写入匹配 endpoint 的 provider.options[slug]
  const passthroughCandidates: Record<string, unknown> = {}
  if (params.moderation) passthroughCandidates.moderation = params.moderation
  if (isGptImage26(model) && params.complexity) {
    passthroughCandidates.complexity = params.complexity
  }
  if (params.steps != null) passthroughCandidates.steps = params.steps
  if (params.guidanceScale != null) passthroughCandidates.guidance = params.guidanceScale
  if (params.safetyTolerance != null) {
    passthroughCandidates.safety_tolerance = params.safetyTolerance
  }
  if (params.style) passthroughCandidates.style = params.style

  await applyMatchingCellOverrides(OPENROUTER_PASSTHROUGH_CELLS, OPENROUTER_PASSTHROUGH_FALLBACKS, {
    ctx,
    specId,
    model,
    lowerModel,
    passthroughCandidates,
    warnings,
  })

  if (refImages.length) {
    body.input_references = await Promise.all(
      refImages.map(async (img) => ({
        type: 'image_url',
        image_url: { url: await blobToDataUrl(img.blob, img.mime) },
      })),
    )
  }

  if (markup && refImages.length) {
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '标注层校验失败')
    if (hasGptMarkupSupport(model) && params.editMaskMode !== 'mask') {
      // OpenRouter /api/v1/images 顶层原生支持 GPT Image 2.6 markup 对象
      body.markup = {
        type: 'image_url',
        image_url: { url: await blobToDataUrl(markup.blob, 'image/png') },
      }
    } else if (banana3 || isFlux31) {
      const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
      passthroughCandidates.mask = {
        type: 'image_url',
        image_url: { url: await blobToDataUrl(maskBlob, 'image/png') },
      }
    } else if (effectiveFormat !== 'gif') {
      const alphaMask = await overlayToOpenAiAlphaMaskBlob(markup.blob)
      passthroughCandidates.mask = {
        type: 'image_url',
        image_url: { url: await blobToDataUrl(alphaMask, 'image/png') },
      }
    }
  }

  if (params.zdr != null) {
    const prevProv = isPlainObject(body.provider) ? body.provider : {}
    body.provider = { ...prevProv, zdr: params.zdr }
  }

  overlayExtraOntoBody(body, extra)

  // 若用户在 Extra JSON 里写了 size，移除冲突的 aspect_ratio / resolution
  if (typeof body.size === 'string' && body.size.trim()) {
    delete body.aspect_ratio
    delete body.resolution
  }

  if (caps?.endpoints.length) {
    const userProvider = isPlainObject(body.provider) ? body.provider : null
    const preferredList = [
      ...(Array.isArray(userProvider?.only) ? userProvider.only : []),
      ...(Array.isArray(userProvider?.order) ? userProvider.order : []),
    ].map((x) => String(x).toLowerCase())
    const ignoredSet = new Set(
      (Array.isArray(userProvider?.ignore) ? userProvider.ignore : []).map((x) =>
        String(x).toLowerCase(),
      ),
    )

    const getPassthroughFields = (e: OpenRouterEndpointSpec): string[] => [
      ...new Set([
        ...(Array.isArray(e.allowed_passthrough_parameters)
          ? e.allowed_passthrough_parameters
          : []),
        ...(Array.isArray(e.image_passthrough_parameters) ? e.image_passthrough_parameters : []),
      ]),
    ]

    const nonIgnored = caps.endpoints.filter(
      (e) =>
        !(e.provider_tag && ignoredSet.has(e.provider_tag.toLowerCase())) &&
        !(e.provider_slug && ignoredSet.has(e.provider_slug.toLowerCase())),
    )
    const pool = nonIgnored.length > 0 ? nonIgnored : caps.endpoints

    const pickEndpoint = (): OpenRouterEndpointSpec => {
      if (preferredList.length > 0) {
        const matched = pool.find(
          (e) =>
            (e.provider_tag && preferredList.includes(e.provider_tag.toLowerCase())) ||
            (e.provider_slug && preferredList.includes(e.provider_slug.toLowerCase())),
        )
        if (matched) return matched
      }
      const refEligible =
        refImages.length > 0
          ? pool.filter((e) => (e.supported_parameters.input_references?.max ?? 0) >= refImages.length)
          : pool
      const candidates = refEligible.length > 0 ? refEligible : pool

      // 02 §2.2.3（如 flux.2-klein-4b 的 akashml vs black-forest-labs）：优先命中覆盖最多用户透传参数的端点
      const desiredKeys = Object.keys(passthroughCandidates)
      if (desiredKeys.length > 0) {
        let best = candidates[0]
        let bestHits = -1
        for (const c of candidates) {
          const allowed = new Set(getPassthroughFields(c))
          const hits = desiredKeys.filter((k) => allowed.has(k)).length
          if (hits > bestHits) {
            best = c
            bestHits = hits
          }
        }
        if (bestHits > 0) return best
      }
      return candidates[0]
    }

    const ep = pickEndpoint()
    const passthrough: Record<string, unknown> = {}
    for (const field of getPassthroughFields(ep)) {
      if (Object.hasOwn(passthroughCandidates, field)) {
        passthrough[field] = passthroughCandidates[field]
      } else if (Object.hasOwn(body, field) && field !== 'markup') {
        passthrough[field] = body[field]
        delete body[field]
      }
    }
    // Recraft V4 Styles 等端点透传 random_seed 而非顶层 seed 时，避免顶层 seed 残留
    if (
      Object.hasOwn(passthrough, 'random_seed') &&
      !ep.supported_parameters.seed &&
      Object.hasOwn(body, 'seed')
    ) {
      delete body.seed
    }

    const usedFields = Object.keys(passthrough)
    if (usedFields.length && ep.provider_slug) {
      const prevProvider = userProvider || {}
      const prevOpts = isPlainObject(prevProvider.options) ? prevProvider.options : {}
      const mergedOptions: Record<string, unknown> = { ...prevOpts }
      const orderedTags: string[] = []

      const orderedCandidates = [ep, ...pool.filter((c) => c !== ep)]
      for (const candidate of orderedCandidates) {
        if (!candidate.provider_slug) continue
        const supported = new Set(getPassthroughFields(candidate))
        const matchedEntries = usedFields.filter((f) => supported.has(f))
        if (matchedEntries.length === 0) continue
        const candidatePassthrough: Record<string, unknown> = {}
        for (const f of matchedEntries) candidatePassthrough[f] = passthrough[f]
        const prevSlugOpts = isPlainObject(prevOpts[candidate.provider_slug])
          ? (prevOpts[candidate.provider_slug] as Record<string, unknown>)
          : {}
        mergedOptions[candidate.provider_slug] = {
          ...candidatePassthrough,
          ...prevSlugOpts,
        }
        if (candidate.provider_tag && !orderedTags.includes(candidate.provider_tag)) {
          orderedTags.push(candidate.provider_tag)
        }
      }

      const hasUserRouting =
        Array.isArray(prevProvider.only) || Array.isArray(prevProvider.order)
      body.provider = {
        ...(!hasUserRouting && orderedTags.length > 0 ? { order: orderedTags } : {}),
        ...prevProvider,
        options: mergedOptions,
      }
    }
  }

  const headers = buildAuthHeaders(provider)
  const raw = await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs: resolveGeminiTimeoutMs(ctx),
    hooks: openrouterHooks,
  })

  // 02 §2.3.2：/api/v1/images/jobs 返回 HTTP 202 { status: "pending", polling_url }，按固定区域 polling_url 轮询至终态
  if (isPlainObject(raw) && typeof raw.polling_url === 'string' && raw.polling_url.trim()) {
    const initialStatus = String(raw.status || '').toLowerCase()
    if (initialStatus === 'pending' || initialStatus === 'in_progress') {
      const pollUrl = raw.polling_url.trim()
      const deadline = Date.now() + Math.max(resolveGeminiTimeoutMs(ctx), 15 * 60 * 1000)
      while (Date.now() < deadline) {
        await sleepAbortable(1500, signal)
        const polled = (await requestJson(pollUrl, {
          method: 'GET',
          headers,
          signal,
          timeoutMs: 30000,
          hooks: openrouterHooks,
        })) as Record<string, unknown>
        const status = String(polled?.status || '').toLowerCase()
        if (status === 'completed') {
          return buildAdapterResult(polled, effectiveFormat, undefined, { hooks: openrouterHooks })
        }
        if (status === 'failed') {
          const errText =
            typeof polled.error === 'string' && polled.error.trim()
              ? polled.error.trim()
              : tr('OpenRouter 异步生图作业失败', 'OpenRouter async image job failed')
          throw new ApiError('api', errText, safeSnippet(polled))
        }
      }
      throw new ApiError(
        'timeout',
        tr('OpenRouter 异步生图作业轮询超时', 'OpenRouter async image job polling timed out'),
      )
    }
  }

  return buildAdapterResult(raw, effectiveFormat, warnings.length ? warnings : undefined, {
    hooks: openrouterHooks,
  })
}
