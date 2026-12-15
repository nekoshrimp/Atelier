import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  resolveImageEndpoint,
  resolveRecraftToolModelAction,
  type RecraftEndpointAction,
} from '../../endpoints'
import { recraftHooks } from '../../hooks/recraft'
import { ApiError, blobToDataUrl, requestJson } from '../../http'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { buildAdapterResult, isPlainObject, mergeExtraOptions, overlayExtraOntoBody } from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import {
  buildRecraftControls,
  classifyRecraftModel,
  extractRecraftMetadataSummary,
  getRecraftPresetStyleSet,
  normalizeRecraftNativeModel,
  parseRecraftOutpaintExpand,
  parseRecraftTextLayout,
  resolveRecraftRasterImageFormat,
  validateRecraftColorPalette,
  validateRecraftSizeForModel,
  type RecraftColorEntry,
} from './helpers'

const RECRAFT_MAX_SINGLE_FILE_BYTES = 20 * 1024 * 1024
const RECRAFT_MAX_STYLE_TOTAL_BYTES = 64 * 1024 * 1024
const RECRAFT_MAX_PIXELS = 16_000_000
const RECRAFT_MAX_SIDE = 4096
const RECRAFT_UINT32_MAX = 4_294_967_295

const RASTER_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
const SVG_MIMES = new Set(['image/svg+xml'])

const PROCESS_SINGLE_IMAGE_ACTIONS = new Set<RecraftEndpointAction>([
  'erase_region',
  'vectorize',
  'remove_background',
  'crisp_upscale',
  'creative_upscale',
  'enhance',
])

const SVG_ALLOWED_INPUT_ACTIONS = new Set<RecraftEndpointAction>([
  'image_to_image',
  'inpaint',
  'outpaint',
  'replace_background',
  'generate_background',
  'variate',
  'erase_region',
  'remove_background',
])

const V3_ONLY_EDIT_ACTIONS = new Set<RecraftEndpointAction>([
  'inpaint',
  'outpaint',
  'replace_background',
  'generate_background',
])

const EXPLICIT_URL_ACTION_MAP: Array<[RegExp, RecraftEndpointAction]> = [
  [/\/images\/generations\/raster\/?$/i, 'generations_raster'],
  [/\/images\/generations\/vector\/?$/i, 'generations_vector'],
  [/\/images\/imageToImage\/?$/i, 'image_to_image'],
  [/\/images\/inpaint\/?$/i, 'inpaint'],
  [/\/images\/outpaint\/?$/i, 'outpaint'],
  [/\/images\/replaceBackground\/?$/i, 'replace_background'],
  [/\/images\/generateBackground\/?$/i, 'generate_background'],
  [/\/images\/variateImage\/?$/i, 'variate'],
  [/\/images\/eraseRegion\/?$/i, 'erase_region'],
  [/\/images\/vectorize\/?$/i, 'vectorize'],
  [/\/images\/removeBackground\/?$/i, 'remove_background'],
  [/\/images\/crispUpscale\/?$/i, 'crisp_upscale'],
  [/\/images\/creativeUpscale\/?$/i, 'creative_upscale'],
  [/\/images\/enhance\/?$/i, 'enhance'],
]

function detectExplicitUrlAction(baseUrl: string): RecraftEndpointAction | null {
  let pathname = ''
  try {
    pathname = new URL(baseUrl.trim()).pathname
  } catch {
    return null
  }
  for (const [re, action] of EXPLICIT_URL_ACTION_MAP) {
    if (re.test(pathname)) return action
  }
  return null
}

function isSvgRef(img: RefImageInput): boolean {
  const mime = (img.mime || img.blob.type || '').toLowerCase().split(';')[0].trim()
  return SVG_MIMES.has(mime)
}

function validateRecraftInputImage(
  img: RefImageInput,
  opts: { allowSvg: boolean; minSide: number; skipSvgMinSide?: boolean; label: string },
): void {
  const mime = (img.mime || img.blob.type || '').toLowerCase().split(';')[0].trim()
  const isSvg = SVG_MIMES.has(mime)
  const isRaster = RASTER_MIMES.has(mime)
  if (!isRaster && !(opts.allowSvg && isSvg)) {
    throw new ApiError(
      'reference',
      opts.allowSvg
        ? tr(
            `Recraft ${opts.label} 仅支持 PNG / JPG / WEBP / SVG 格式（当前为 ${mime || '未知格式'}）`,
            `Recraft ${opts.label} only accepts PNG / JPG / WEBP / SVG (got ${mime || 'unknown'}).`,
          )
        : tr(
            `Recraft ${opts.label} 仅支持 PNG / JPG / WEBP 光栅格式（不支持 ${mime || '当前格式'}）`,
            `Recraft ${opts.label} only accepts raster PNG / JPG / WEBP (got ${mime || 'unknown'}).`,
          ),
    )
  }
  if (img.blob.size >= RECRAFT_MAX_SINGLE_FILE_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `Recraft ${opts.label} 单文件大小必须小于 20 MB（当前 ${(img.blob.size / (1024 * 1024)).toFixed(2)} MB）`,
        `Recraft ${opts.label} must be smaller than 20 MB (got ${(img.blob.size / (1024 * 1024)).toFixed(2)} MB).`,
      ),
    )
  }
  if (img.width && img.height && img.width > 0 && img.height > 0) {
    const minDim = Math.min(img.width, img.height)
    const maxDim = Math.max(img.width, img.height)
    const pixels = img.width * img.height
    if (pixels > RECRAFT_MAX_PIXELS) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft ${opts.label} 总像素不得超过 16 MP（当前 ${img.width}×${img.height} = ${(pixels / 1_000_000).toFixed(2)} MP）`,
          `Recraft ${opts.label} exceeds 16 MP limit (${img.width}x${img.height}).`,
        ),
      )
    }
    if (maxDim > RECRAFT_MAX_SIDE) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft ${opts.label} 最长边不得超过 ${RECRAFT_MAX_SIDE} px（当前 ${img.width}×${img.height}）`,
          `Recraft ${opts.label} max side must be <= ${RECRAFT_MAX_SIDE}px (got ${img.width}x${img.height}).`,
        ),
      )
    }
    if (!(isSvg && opts.skipSvgMinSide) && minDim < opts.minSide) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft ${opts.label} 最短边不得小于 ${opts.minSide} px（当前 ${img.width}×${img.height}）`,
          `Recraft ${opts.label} min side must be >= ${opts.minSide}px (got ${img.width}x${img.height}).`,
        ),
      )
    }
  }
}

function validateRecraftSeed(seed: number | null | undefined): number | undefined {
  if (seed == null) return undefined
  const num = Number(seed)
  if (!Number.isInteger(num) || num < 0 || num > RECRAFT_UINT32_MAX) {
    throw new ApiError(
      'configuration',
      tr(
        `Recraft random_seed 必须为 uint32 整数（0–${RECRAFT_UINT32_MAX}，当前 ${seed}）`,
        `Recraft random_seed must be a uint32 integer (0–${RECRAFT_UINT32_MAX}, got ${seed}).`,
      ),
    )
  }
  return num
}

function validateRecraftRasterOutputFormat(
  outputFormat: string | undefined,
  isVector: boolean,
): 'webp' | 'png' | null {
  if (isVector || !outputFormat) return null
  const fmt = outputFormat.trim().toLowerCase()
  if (fmt === 'jpg' || fmt === 'jpeg') {
    throw new ApiError(
      'configuration',
      tr(
        'Recraft 光栅输出 image_format 仅支持 webp（默认无损）或 png，不支持输出 jpg/jpeg（传入会报 400）',
        'Recraft image_format only supports webp (default lossless) or png — jpg/jpeg output is rejected (HTTP 400).',
      ),
    )
  }
  return resolveRecraftRasterImageFormat(fmt, false)
}

function validateRecraftResponseFormat(
  responseFormat: string | undefined,
): 'url' | 'b64_json' | 'multipart' | undefined {
  if (!responseFormat) return undefined
  const rf = responseFormat.trim().toLowerCase()
  if (rf === 'url' || rf === 'b64_json' || rf === 'multipart') return rf
  throw new ApiError(
    'configuration',
    tr(
      `Recraft response_format 仅支持 url / b64_json / multipart（收到 ${responseFormat}）`,
      `Recraft response_format must be url, b64_json, or multipart (got ${responseFormat}).`,
    ),
  )
}

function computeSyncTimeoutMs(
  configuredMs: number | undefined,
  needsExtendedTimeout: boolean,
): number {
  const base = configuredMs || 180000
  return needsExtendedTimeout ? Math.max(base, 300000) : base
}

export async function executeIsolatedRecraft(
  ctx: GenerateContext,
  opts?: { isV4?: boolean },
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const extra = mergeExtraOptions(ctx)
  const warnings: string[] = []

  const rawModelClean = model.trim().toLowerCase()
  const toolModelAction = resolveRecraftToolModelAction(model)
  const wireModel = toolModelAction ? '' : normalizeRecraftNativeModel(model)
  const tier = classifyRecraftModel(wireModel || 'recraftv4_1')
  const isV4 = toolModelAction ? true : (opts?.isV4 ?? tier.isV4)

  // 12 §12.2.1 & §12.3.9：退役别名友好提示
  if (/^recraft[-_.]?v?4[-_.]1[-_.]flash(?:[-_.]raster)?$/i.test(rawModelClean)) {
    warnings.push(
      tr(
        'recraftv4_1_flash 已于 2026-11 下线，已自动映射至现役 recraftv4_1_flash_v2',
        'recraftv4_1_flash was retired in 2026-11; automatically mapped to recraftv4_1_flash_v2.',
      ),
    )
  } else if (/recraft[-_.]?20b/i.test(rawModelClean)) {
    warnings.push(
      tr(
        `历史别名 recraft20b 已移除，已自动映射至 ${wireModel}`,
        `Legacy alias recraft20b was removed; automatically mapped to ${wireModel}.`,
      ),
    )
  }

  const explicitUrlAction = detectExplicitUrlAction(provider.baseURL)
  const paramRefMode = (params.recraftRefMode || '').trim()
  const cleanStyleId = !toolModelAction && tier.supportsStyleIdAndRefs ? params.styleId?.trim() || '' : ''
  const responseFormat = validateRecraftResponseFormat(params.responseFormat)
  const seed = validateRecraftSeed(params.seed)

  // 1) 判定本次调用的精确端点动作（覆盖全部 15 个 /v1/images/* 端点）
  const explicitActionModes = new Set<RecraftEndpointAction>([
    'outpaint',
    'replace_background',
    'generate_background',
    'variate',
    'erase_region',
    'vectorize',
    'remove_background',
    'crisp_upscale',
    'creative_upscale',
    'enhance',
  ])

  let action: RecraftEndpointAction
  let useStyleRefs = false

  if (explicitUrlAction) {
    action = explicitUrlAction
    if (
      (action === 'generations_raster' || action === 'generations_vector') &&
      tier.supportsStyleIdAndRefs &&
      (paramRefMode === 'style_ref' || tier.isStylesSeries) &&
      refImages.length > 0
    ) {
      useStyleRefs = true
    }
  } else if (toolModelAction) {
    action = toolModelAction
  } else if (explicitActionModes.has(paramRefMode as RecraftEndpointAction)) {
    action = paramRefMode as RecraftEndpointAction
  } else if (
    tier.supportsStyleIdAndRefs &&
    (paramRefMode === 'style_ref' || tier.isStylesSeries) &&
    refImages.length > 0
  ) {
    action = 'generations'
    useStyleRefs = true
  } else if (refImages.length > 0) {
    action = markup ? 'inpaint' : 'image_to_image'
  } else {
    action = 'generations'
  }

  // 2) 严格互斥校验：style_id 与 style_reference_urls 严禁同传（12 §12.3.2）
  if (useStyleRefs && cleanStyleId) {
    throw new ApiError(
      'configuration',
      tr(
        'Recraft 的 style_id 与风格参考图（style_reference_urls）严格互斥，不可同时传入。请清空 style_id 或移除参考图',
        'Recraft style_id and style_reference_urls are mutually exclusive. Clear style_id or remove style reference images.',
      ),
    )
  }

  // 3) ZDR 与 style_reference_urls 互斥校验（12 §12.1 & §12.3.2）
  if (params.zdr === true && useStyleRefs) {
    throw new ApiError(
      'configuration',
      tr(
        'Recraft 的零数据留存（zdr: true）与风格参考图（style_reference_urls）互斥，因为风格参考会创建持久化风格记录。请关闭 ZDR（账号开启全局 ZDR 时请显式设为 false）或改用已创建的 style_id',
        'Recraft zdr: true cannot be combined with style_reference_urls (which persists a style). Set zdr to false (required if global ZDR is enabled) or reuse an existing style_id.',
      ),
    )
  }
  if (params.zdr === true && (!responseFormat || responseFormat === 'url')) {
    warnings.push(
      tr(
        '提示：zdr: true 搭配 response_format="url" 仍会临时生成 24h 下载文件，严格零存储建议切换为 b64_json 或 multipart',
        'Note: zdr: true with response_format="url" still writes a temporary download object; use b64_json or multipart for strict zero storage.',
      ),
    )
  }

  const isGenerationAction =
    action === 'generations' || action === 'generations_raster' || action === 'generations_vector'
  const isProcessSingleAction = PROCESS_SINGLE_IMAGE_ACTIONS.has(action)
  const isVariateAction = action === 'variate'

  // ============================================================================
  // A. 无 model / 无 prompt 的 6 个单图后处理与擦除端点（ProcessImageResponse）
  //    eraseRegion / vectorize / removeBackground / crispUpscale / creativeUpscale / enhance
  // ============================================================================
  if (isProcessSingleAction) {
    if (refImages.length !== 1) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft /v1/images/${action} 需要且仅支持传入 1 张待处理图像（当前 ${refImages.length} 张）`,
          `Recraft ${action} requires exactly 1 input image (got ${refImages.length}).`,
        ),
      )
    }
    const baseImg = refImages[0]
    const allowSvg = SVG_ALLOWED_INPUT_ACTIONS.has(action)
    const minSide = action === 'crisp_upscale' ? 32 : 256
    validateRecraftInputImage(baseImg, {
      allowSvg,
      minSide,
      skipSvgMinSide: action === 'remove_background',
      label: action,
    })

    const isSvgInput = isSvgRef(baseImg)
    const isVectorOutput = action === 'vectorize' || (action === 'remove_background' && isSvgInput)
    const imageFormat = validateRecraftRasterOutputFormat(params.outputFormat, isVectorOutput)

    const body: Record<string, unknown> = {
      image_url: await blobToDataUrl(baseImg.blob, baseImg.mime),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(!isVectorOutput && imageFormat ? { image_format: imageFormat } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
    }

    if (action === 'erase_region') {
      if (!markup) {
        throw new ApiError(
          'reference',
          tr(
            'Recraft 区域擦除（/v1/images/eraseRegion）必须涂抹黑白二值蒙版（白=擦除、黑=保留）',
            'Recraft /v1/images/eraseRegion requires a binary mask overlay (white=erase, black=keep).',
          ),
        )
      }
      if (!isSvgInput) {
        const check = await validateMarkupOverlay(baseImg.blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
      }
      const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
      body.mask_url = await blobToDataUrl(maskBlob, 'image/png')
    } else if (action === 'vectorize') {
      if (params.recraftVectorizeVersion === 'v1' || params.recraftVectorizeVersion === 'v1_pro') {
        body.version = params.recraftVectorizeVersion
      }
      if (
        params.recraftShapeStacking === 'hierarchical' ||
        params.recraftShapeStacking === 'cut_out'
      ) {
        body.shape_stacking = params.recraftShapeStacking
      }
    } else if (action === 'enhance') {
      if (params.recraftRefinement === 'moderate' || params.recraftRefinement === 'subtle') {
        body.refinement = params.recraftRefinement
      }
    }

    overlayExtraOntoBody(body, extra)
    const url = resolveImageEndpoint(provider, model, true, {
      hasMask: action === 'erase_region',
      recraftAction: action,
    })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: computeSyncTimeoutMs(
        provider.requestTimeoutMs,
        action === 'creative_upscale' || action === 'enhance',
      ),
      hooks: recraftHooks,
    })
    return buildAdapterResult(
      raw,
      isVectorOutput ? 'svg' : imageFormat || 'webp',
      warnings,
      { hooks: recraftHooks },
    )
  }

  // ============================================================================
  // B. 图像变体 / Remix（POST /v1/images/variateImage，无 prompt，必填 image_url + size）
  // ============================================================================
  if (isVariateAction) {
    if (refImages.length !== 1) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft 图像变体（/v1/images/variateImage）需要且仅支持 1 张底图（当前 ${refImages.length} 张）`,
          `Recraft /v1/images/variateImage requires exactly 1 input image (got ${refImages.length}).`,
        ),
      )
    }
    validateRecraftInputImage(refImages[0], {
      allowSvg: true,
      minSide: 256,
      label: 'variateImage',
    })
    const rawSize = params.size?.trim() || (params.ratio && params.ratio !== 'auto' ? params.ratio : '')
    if (!rawSize) {
      throw new ApiError(
        'configuration',
        tr(
          'Recraft 图像变体（/v1/images/variateImage）的 size 为必填项，请先选择目标比例（如 1:1 / 16:9）或精确 WxH 像素尺寸',
          'Recraft /v1/images/variateImage requires size (select an aspect ratio or exact WxH pixel size).',
        ),
      )
    }
    const targetModel = wireModel || undefined
    const sizeCheck = validateRecraftSizeForModel(rawSize, targetModel || 'recraftv4_1')
    if (!sizeCheck.ok) {
      throw new ApiError('configuration', sizeCheck.reason || 'Recraft size 校验失败')
    }
    const n = Math.max(1, Math.min(6, Number(params.n) || 1))
    const isVec = targetModel ? classifyRecraftModel(targetModel).isVector : false
    const imageFormat = validateRecraftRasterOutputFormat(params.outputFormat, isVec)
    const body: Record<string, unknown> = {
      image_url: await blobToDataUrl(refImages[0].blob, refImages[0].mime),
      size: sizeCheck.normalized,
      ...(targetModel ? { model: targetModel } : {}),
      n,
      ...(seed != null ? { random_seed: seed } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(imageFormat ? { image_format: imageFormat } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
    }
    overlayExtraOntoBody(body, extra)
    const url = resolveImageEndpoint(provider, wireModel || model, true, { recraftAction: 'variate' })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: computeSyncTimeoutMs(provider.requestTimeoutMs, n >= 4 || tier.isPro),
      hooks: recraftHooks,
    })
    return buildAdapterResult(raw, isVec ? 'svg' : imageFormat || 'webp', warnings, {
      hooks: recraftHooks,
    })
  }

  // ============================================================================
  // C. 以下全部为带 model & prompt 的生成/编辑端点：统一前置校验
  // ============================================================================
  if (prompt.length > tier.promptMaxLength) {
    throw new ApiError(
      'configuration',
      tr(
        `Recraft 模型 ${wireModel} 提示词长度上限为 ${tier.promptMaxLength.toLocaleString()} 字符（当前 ${prompt.length.toLocaleString()} 字符）`,
        `Recraft ${wireModel} prompt limit is ${tier.promptMaxLength.toLocaleString()} chars (got ${prompt.length.toLocaleString()}).`,
      ),
    )
  }

  // 12 §12.3.1：显式子端点 /generations/raster 与 /generations/vector 类型强约束
  if (action === 'generations_raster' && tier.isVector) {
    throw new ApiError(
      'configuration',
      tr(
        `端点 /v1/images/generations/raster 仅限光栅模型，拒绝矢量模型 ${wireModel}`,
        `Endpoint /v1/images/generations/raster rejects vector model ${wireModel}.`,
      ),
    )
  }
  if (action === 'generations_vector' && !tier.isVector) {
    throw new ApiError(
      'configuration',
      tr(
        `端点 /v1/images/generations/vector 仅限 *_vector 矢量模型，拒绝光栅模型 ${wireModel}`,
        `Endpoint /v1/images/generations/vector rejects raster model ${wireModel}.`,
      ),
    )
  }

  // 12 §12.2.2：V4 Styles 必传 style_id 或风格参考图之一
  if (isGenerationAction && tier.isStylesSeries && !cleanStyleId && !useStyleRefs) {
    throw new ApiError(
      'configuration',
      tr(
        `Recraft V4 Styles 系列（${wireModel}）必须传入 style_id 或 1–10 张风格参考图`,
        `Recraft V4 Styles (${wireModel}) requires either a style_id or 1–10 style reference images.`,
      ),
    )
  }

  // 12 §12.2.2：编辑端点代际隔离（inpaint / outpaint / replaceBackground / generateBackground 仅 V3）
  if (V3_ONLY_EDIT_ACTIONS.has(action) && !tier.supportsV3EditEndpoints) {
    const epName =
      action === 'inpaint'
        ? 'inpaint'
        : action === 'outpaint'
          ? 'outpaint'
          : action === 'replace_background'
            ? 'replaceBackground'
            : 'generateBackground'
    throw new ApiError(
      'reference',
      tr(
        `Recraft /v1/images/${epName} 目前仅支持 recraftv3 / recraftv3_vector；当前模型 ${wireModel} 不支持此编辑端点，请切换到 recraftv3${action === 'inpaint' ? ' 或移除涂抹蒙版' : ''}`,
        `Recraft /v1/images/${epName} is only supported on recraftv3 / recraftv3_vector; ${wireModel} does not support it.`,
      ),
    )
  }

  if (action === 'image_to_image' && !tier.supportsImageToImage) {
    throw new ApiError(
      'reference',
      tr(
        `Recraft 模型 ${wireModel} 不支持图生图重绘（imageToImage）；请改用 recraftv4_1 / recraftv4 / recraftv3，或${tier.supportsStyleIdAndRefs ? '将参考图用途切换为风格提取（style_reference_urls）' : '移除参考图'}`,
        `Recraft ${wireModel} does not support imageToImage. Switch to recraftv4_1 / recraftv4 / recraftv3${tier.supportsStyleIdAndRefs ? ', or switch Reference Role to Style References' : ' or remove reference images'}.`,
      ),
    )
  }

  const isEditingAction = !isGenerationAction
  if (isEditingAction && refImages.length === 0) {
    throw new ApiError(
      'reference',
      tr(
        `Recraft 编辑端点（${action}）必须传入 1 张底图`,
        `Recraft edit endpoint (${action}) requires 1 input base image.`,
      ),
    )
  }
  if (isEditingAction && refImages.length > 1) {
    throw new ApiError(
      'reference',
      tr(
        'Recraft 图生图重绘（imageToImage / inpaint / outpaint / 换背景）仅支持传入 1 张底图；若需传入最多 10 张风格参考图，请将「参考图用途」切换为「style_reference 风格提取」',
        'Recraft imageToImage / inpaint / outpaint / background edit only accepts 1 base image. To pass up to 10 style references, switch "Reference Image Role" to "Style References".',
      ),
    )
  }

  // 构建并校验 controls（含 V3 专属 artistic_level / no_text 与全系 colors 权重一致性）
  let controls: Record<string, unknown> | null = null
  try {
    controls = buildRecraftControls(params, { isV3: tier.supportsArtisticControls, strict: true })
  } catch (err) {
    throw new ApiError('configuration', err instanceof Error ? err.message : String(err))
  }

  // 12 §12.3.5：V3 专属 text_layout 校验（单词、禁止空格和小写 a–z、4 顶点归一化坐标）
  let textLayoutItems: ReturnType<typeof parseRecraftTextLayout>['items'] | undefined
  if (tier.supportsTextLayout && params.recraftTextLayout?.trim()) {
    const parsedLayout = parseRecraftTextLayout(params.recraftTextLayout)
    if (!parsedLayout.ok) {
      throw new ApiError('configuration', parsedLayout.reason || 'text_layout 校验失败')
    }
    if (parsedLayout.items && parsedLayout.items.length > 0) {
      textLayoutItems = parsedLayout.items
    }
  }

  // 12 §12.3.4：V2/V3 预置画风跨模型提醒校验（如 Icon 仅限 recraftv2_vector）
  const presetStyle =
    tier.supportsPresetStyle && !cleanStyleId && !useStyleRefs && params.style?.trim()
      ? params.style.trim()
      : ''
  if (presetStyle) {
    const allowedStyles = getRecraftPresetStyleSet(wireModel)
    if (allowedStyles && !allowedStyles.has(presetStyle)) {
      throw new ApiError(
        'configuration',
        tr(
          `Recraft 预置画风「${presetStyle}」不适用于模型 ${wireModel}（例如 Icon 系列仅限 recraftv2_vector、3D render/Watercolor 仅限 recraftv2、Emblem 系列仅限 recraftv3）`,
          `Recraft preset style "${presetStyle}" is not supported on ${wireModel} (e.g. Icon is V2 Vector only, 3D render/Watercolor are V2 only).`,
        ),
      )
    }
  }

  // 12 §12.2.2：style_match 代际校验（V4/V4.1: flexible|precise；V2/V3: 仅 regular）
  let resolvedStyleMatch: string | undefined
  if (tier.supportsStyleIdAndRefs && (cleanStyleId || useStyleRefs) && params.styleMatch) {
    if (isV4) {
      if (params.styleMatch === 'flexible' || params.styleMatch === 'precise') {
        resolvedStyleMatch = params.styleMatch
      } else {
        throw new ApiError(
          'configuration',
          tr(
            `Recraft V4 / V4.1 的 style_match 仅支持 flexible 或 precise（收到 ${params.styleMatch}）`,
            `Recraft V4/V4.1 style_match only supports flexible or precise (got ${params.styleMatch}).`,
          ),
        )
      }
    } else if (params.styleMatch === 'regular') {
      resolvedStyleMatch = 'regular'
    } else {
      throw new ApiError(
        'configuration',
        tr(
          `Recraft V2 / V3 的 style_match 仅支持 regular（收到 ${params.styleMatch}）`,
          `Recraft V2/V3 style_match only supports regular (got ${params.styleMatch}).`,
        ),
      )
    }
  }

  const n = Math.max(1, Math.min(6, Number(params.n) || 1))
  const imageFormat = validateRecraftRasterOutputFormat(params.outputFormat, tier.isVector)
  const syncTimeoutMs = computeSyncTimeoutMs(provider.requestTimeoutMs, tier.isPro || n >= 4)

  const validateMergedControls = (body: Record<string, unknown>) => {
    if (isPlainObject(body.controls) && Array.isArray(body.controls.colors)) {
      const check = validateRecraftColorPalette(body.controls.colors as RecraftColorEntry[])
      if (!check.ok) throw new ApiError('configuration', check.reason || 'controls.colors 校验失败')
    }
  }

  // ============================================================================
  // D. 文生图 / 风格提取直出（POST /v1/images/generations | /raster | /vector）
  // ============================================================================
  if (isGenerationAction) {
    let size: string | null = null
    if (params.size?.trim()) {
      const sizeCheck = validateRecraftSizeForModel(params.size, wireModel)
      if (!sizeCheck.ok) {
        throw new ApiError('configuration', sizeCheck.reason || 'Recraft size 校验失败')
      }
      size = sizeCheck.normalized
    } else if (params.ratio && params.ratio !== 'auto') {
      const ratioCheck = validateRecraftSizeForModel(params.ratio, wireModel)
      if (!ratioCheck.ok) {
        throw new ApiError('configuration', ratioCheck.reason || 'Recraft ratio 校验失败')
      }
      size = ratioCheck.normalized
    }

    if (useStyleRefs) {
      // 12 §12.1：风格参考图 1–10 张，仅 PNG/JPG/WEBP，单张 < 20 MB，总大小 ≤ 64 MB
      if (refImages.length > 10) {
        throw new ApiError(
          'reference',
          tr(
            `Recraft 风格参考图（style_reference_urls）最多支持 10 张（当前 ${refImages.length} 张）`,
            `Recraft style_reference_urls supports at most 10 images (got ${refImages.length}).`,
          ),
        )
      }
      let totalBytes = 0
      for (let i = 0; i < refImages.length; i++) {
        validateRecraftInputImage(refImages[i], {
          allowSvg: false,
          minSide: 256,
          label: `style_reference_urls[${i}]`,
        })
        totalBytes += refImages[i].blob.size
      }
      if (totalBytes > RECRAFT_MAX_STYLE_TOTAL_BYTES) {
        throw new ApiError(
          'reference',
          tr(
            `Recraft 风格参考图总大小不得超过 64 MB（当前 ${(totalBytes / (1024 * 1024)).toFixed(2)} MB）`,
            `Recraft style reference images total size must be <= 64 MB (got ${(totalBytes / (1024 * 1024)).toFixed(2)} MB).`,
          ),
        )
      }
    }

    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      n,
      ...(size ? { size } : {}),
      ...(presetStyle ? { style: presetStyle } : {}),
      ...(cleanStyleId ? { style_id: cleanStyleId } : {}),
      ...(resolvedStyleMatch ? { style_match: resolvedStyleMatch } : {}),
      ...(seed != null ? { random_seed: seed } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(imageFormat ? { image_format: imageFormat } : {}),
      ...(!tier.isVector &&
      (params.recraftUpscale === 'upscale4mp' || params.recraftUpscale === 'upscale16mp')
        ? { upscale: params.recraftUpscale }
        : {}),
      ...(controls ? { controls } : {}),
      ...(textLayoutItems ? { text_layout: textLayoutItems } : {}),
      ...(tier.supportsNegativePrompt && params.negativePrompt?.trim()
        ? { negative_prompt: params.negativePrompt.trim() }
        : {}),
    }
    if (useStyleRefs) {
      body.style_reference_urls = await Promise.all(
        refImages.map((img) => blobToDataUrl(img.blob, img.mime)),
      )
    }
    overlayExtraOntoBody(body, extra)
    validateMergedControls(body)

    const url = resolveImageEndpoint(provider, wireModel, false, { recraftAction: action })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: syncTimeoutMs,
      hooks: recraftHooks,
    })
    const meta = extractRecraftMetadataSummary(raw)
    if (useStyleRefs && meta.styleId) {
      warnings.push(
        tr(
          `Recraft 已按参考图新建风格 style_id=${meta.styleId}（下次生图可直接填入 style_id 复用，免收 5 units 建风格费）`,
          `Recraft created style_id=${meta.styleId} from references (reuse it in style_id next time to save 5 units).`,
        ),
      )
    }
    return buildAdapterResult(raw, tier.isVector ? 'svg' : imageFormat || 'webp', warnings, {
      hooks: recraftHooks,
    })
  }

  // 以下全部为单张底图编辑端点，统一校验底图输入规格（均允许 PNG/JPG/WEBP/SVG）
  const baseImg = refImages[0]
  validateRecraftInputImage(baseImg, { allowSvg: true, minSide: 256, label: action })
  const baseImageUrl = await blobToDataUrl(baseImg.blob, baseImg.mime)
  const isBaseSvg = isSvgRef(baseImg)

  // ============================================================================
  // E. 局部重绘 / 蒙版生成背景（inpaint & generateBackground，仅 V3，必填二值 mask_url）
  // ============================================================================
  if (action === 'inpaint' || action === 'generate_background') {
    if (!markup) {
      throw new ApiError(
        'reference',
        tr(
          `Recraft /v1/images/${action === 'inpaint' ? 'inpaint' : 'generateBackground'} 必须涂抹黑白二值蒙版（白=${action === 'inpaint' ? '重绘区' : '新背景'}、黑=${action === 'inpaint' ? '保留区' : '保留主体'}）`,
          `Recraft ${action} requires a binary mask overlay.`,
        ),
      )
    }
    if (!isBaseSvg) {
      const check = await validateMarkupOverlay(baseImg.blob, markup.blob)
      if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
    }
    const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      image_url: baseImageUrl,
      mask_url: await blobToDataUrl(maskBlob, 'image/png'),
      n,
      ...(presetStyle ? { style: presetStyle } : {}),
      ...(cleanStyleId ? { style_id: cleanStyleId } : {}),
      ...(cleanStyleId && resolvedStyleMatch === 'regular' ? { style_match: 'regular' } : {}),
      ...(seed != null ? { random_seed: seed } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(imageFormat ? { image_format: imageFormat } : {}),
      ...(controls ? { controls } : {}),
      ...(textLayoutItems ? { text_layout: textLayoutItems } : {}),
      ...(params.negativePrompt?.trim() ? { negative_prompt: params.negativePrompt.trim() } : {}),
    }
    overlayExtraOntoBody(body, extra)
    validateMergedControls(body)

    const url = resolveImageEndpoint(provider, wireModel, true, {
      hasMask: true,
      recraftAction: action,
    })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: syncTimeoutMs,
      hooks: recraftHooks,
    })
    return buildAdapterResult(raw, tier.isVector ? 'svg' : imageFormat || 'webp', warnings, {
      hooks: recraftHooks,
    })
  }

  // ============================================================================
  // F. 扩图外绘（POST /v1/images/outpaint，仅 V3，size 与 expand_* 互斥，至少选一项扩展参数）
  // ============================================================================
  if (action === 'outpaint') {
    const parsedExpand = parseRecraftOutpaintExpand(params.recraftOutpaintExpand)
    if (!parsedExpand.ok) {
      throw new ApiError('configuration', parsedExpand.reason || 'outpaint 扩边参数无效')
    }
    const expandVals = parsedExpand.values
    const hasExpandFromParams = Boolean(
      expandVals &&
        (expandVals.expand_left > 0 ||
          expandVals.expand_right > 0 ||
          expandVals.expand_top > 0 ||
          expandVals.expand_bottom > 0),
    )
    const hasExpandFromExtra =
      extra.expand_left !== undefined ||
      extra.expand_right !== undefined ||
      extra.expand_top !== undefined ||
      extra.expand_bottom !== undefined
    const hasExpand = hasExpandFromParams || hasExpandFromExtra

    let outpaintSize: string | null = null
    if (params.size?.trim()) {
      const sizeCheck = validateRecraftSizeForModel(params.size, wireModel)
      if (!sizeCheck.ok) {
        throw new ApiError('configuration', sizeCheck.reason || 'outpaint size 无效')
      }
      outpaintSize = sizeCheck.normalized
    } else if (params.ratio && params.ratio !== 'auto') {
      const ratioCheck = validateRecraftSizeForModel(params.ratio, wireModel)
      if (!ratioCheck.ok) {
        throw new ApiError('configuration', ratioCheck.reason || 'outpaint ratio 无效')
      }
      outpaintSize = ratioCheck.normalized
    }
    const hasSize = Boolean(outpaintSize || extra.size)

    if (hasSize && hasExpand) {
      throw new ApiError(
        'configuration',
        tr(
          'Recraft /v1/images/outpaint 中 size 与 expand_left/right/top/bottom 严格互斥，不可同时传入',
          'Recraft /v1/images/outpaint: size and expand_left/right/top/bottom are mutually exclusive.',
        ),
      )
    }

    let zoomOut: number | undefined
    if (params.recraftZoomOutPercentage != null) {
      const z = Number(params.recraftZoomOutPercentage)
      if (!Number.isFinite(z) || z < 0 || z >= 100) {
        throw new ApiError(
          'configuration',
          tr(
            `Recraft outpaint zoom_out_percentage 必须在 [0, 100) 范围内（当前 ${params.recraftZoomOutPercentage}）`,
            `Recraft outpaint zoom_out_percentage must be in [0, 100) (got ${params.recraftZoomOutPercentage}).`,
          ),
        )
      }
      zoomOut = z
    }
    const hasZoomOut =
      (zoomOut != null && zoomOut > 0) ||
      (typeof extra.zoom_out_percentage === 'number' && extra.zoom_out_percentage > 0)

    if (!hasSize && !hasExpand && !hasZoomOut) {
      throw new ApiError(
        'configuration',
        tr(
          'Recraft /v1/images/outpaint 必须至少指定一项扩展参数：目标画布比例/size、expand_left/right/top/bottom 或 zoom_out_percentage (>0)',
          'Recraft /v1/images/outpaint requires at least one of: size/ratio, expand_left/right/top/bottom, or zoom_out_percentage (>0).',
        ),
      )
    }

    if (expandVals && baseImg.width && baseImg.height) {
      const outW = baseImg.width + expandVals.expand_left + expandVals.expand_right
      const outH = baseImg.height + expandVals.expand_top + expandVals.expand_bottom
      if (outW > RECRAFT_MAX_SIDE || outH > RECRAFT_MAX_SIDE) {
        throw new ApiError(
          'configuration',
          tr(
            `Recraft outpaint 扩展后最终尺寸 ${outW}×${outH} 超过单边上限 ${RECRAFT_MAX_SIDE} px`,
            `Recraft outpaint resulting dimensions ${outW}x${outH} exceed max side ${RECRAFT_MAX_SIDE}px.`,
          ),
        )
      }
    }

    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      image_url: baseImageUrl,
      ...(outpaintSize ? { size: outpaintSize } : {}),
      ...(expandVals && hasExpandFromParams ? expandVals : {}),
      ...(zoomOut != null && zoomOut > 0 ? { zoom_out_percentage: zoomOut } : {}),
      n,
      ...(presetStyle ? { style: presetStyle } : {}),
      ...(cleanStyleId ? { style_id: cleanStyleId } : {}),
      ...(cleanStyleId && resolvedStyleMatch === 'regular' ? { style_match: 'regular' } : {}),
      ...(seed != null ? { random_seed: seed } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(imageFormat ? { image_format: imageFormat } : {}),
      ...(controls ? { controls } : {}),
      ...(textLayoutItems ? { text_layout: textLayoutItems } : {}),
      ...(params.negativePrompt?.trim() ? { negative_prompt: params.negativePrompt.trim() } : {}),
    }
    overlayExtraOntoBody(body, extra)
    validateMergedControls(body)

    const url = resolveImageEndpoint(provider, wireModel, true, { recraftAction: 'outpaint' })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: syncTimeoutMs,
      hooks: recraftHooks,
    })
    return buildAdapterResult(raw, tier.isVector ? 'svg' : imageFormat || 'webp', warnings, {
      hooks: recraftHooks,
    })
  }

  // ============================================================================
  // G. 自动换背景（POST /v1/images/replaceBackground，仅 V3，无需蒙版）
  // ============================================================================
  if (action === 'replace_background') {
    const body: Record<string, unknown> = {
      model: wireModel,
      prompt,
      image_url: baseImageUrl,
      n,
      ...(presetStyle ? { style: presetStyle } : {}),
      ...(cleanStyleId ? { style_id: cleanStyleId } : {}),
      ...(cleanStyleId && resolvedStyleMatch === 'regular' ? { style_match: 'regular' } : {}),
      ...(seed != null ? { random_seed: seed } : {}),
      ...(params.zdr != null ? { zdr: params.zdr } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
      ...(imageFormat ? { image_format: imageFormat } : {}),
      ...(controls ? { controls } : {}),
      ...(textLayoutItems ? { text_layout: textLayoutItems } : {}),
      ...(params.negativePrompt?.trim() ? { negative_prompt: params.negativePrompt.trim() } : {}),
    }
    overlayExtraOntoBody(body, extra)
    validateMergedControls(body)

    const url = resolveImageEndpoint(provider, wireModel, true, {
      recraftAction: 'replace_background',
    })
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: syncTimeoutMs,
      hooks: recraftHooks,
    })
    return buildAdapterResult(raw, tier.isVector ? 'svg' : imageFormat || 'webp', warnings, {
      hooks: recraftHooks,
    })
  }

  // ============================================================================
  // H. 图生图重绘（POST /v1/images/imageToImage，原生 JSON + image_url + strength，不传 size；V4/V4.1 不传风格参数）
  // ============================================================================
  const rawStrength = params.strength ?? extra.strength ?? 0.65
  const strength = Math.max(0, Math.min(1, Number(rawStrength)))
  const body: Record<string, unknown> = {
    model: wireModel,
    prompt,
    image_url: baseImageUrl,
    strength,
    n,
    ...(seed != null ? { random_seed: seed } : {}),
    ...(params.zdr != null ? { zdr: params.zdr } : {}),
    ...(responseFormat ? { response_format: responseFormat } : {}),
    ...(imageFormat ? { image_format: imageFormat } : {}),
    ...(controls ? { controls } : {}),
    ...(!isV4 && presetStyle ? { style: presetStyle } : {}),
    ...(!isV4 && cleanStyleId ? { style_id: cleanStyleId } : {}),
    ...(!isV4 && cleanStyleId && resolvedStyleMatch === 'regular' ? { style_match: 'regular' } : {}),
    ...(!isV4 && textLayoutItems ? { text_layout: textLayoutItems } : {}),
    ...(!isV4 && params.negativePrompt?.trim()
      ? { negative_prompt: params.negativePrompt.trim() }
      : {}),
  }
  overlayExtraOntoBody(body, extra)
  validateMergedControls(body)

  const url = resolveImageEndpoint(provider, wireModel, true, { recraftAction: 'image_to_image' })
  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: syncTimeoutMs,
    hooks: recraftHooks,
  })
  return buildAdapterResult(raw, tier.isVector ? 'svg' : imageFormat || 'webp', warnings, {
    hooks: recraftHooks,
  })
}
