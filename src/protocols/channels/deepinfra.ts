import { imageExtension } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import {
  computeImageSize,
  computeSeedreamSize,
} from '../gptImage'
import { overlayToBinaryMaskBlob, overlayToOpenAiAlphaMaskBlob, validateMarkupOverlay } from '../maskCanvas'
import { ApiError, blobToBase64, blobToDataUrl, requestJson } from '../http'
import { openaiImagesHooks } from '../hooks/openai'
import {
  applyExtraOntoFormData,
  buildAdapterResult,
  mergeExtraOptions,
  overlayExtraOntoBody,
} from '../shared'
import type { AdapterResult, GenerateContext } from '../types'
import { parseWxH, resolveCellOverride, type CellOverride } from './shared'

function parseDeepInfraBboxList(raw: string, refCount: number): number[][][] | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ApiError(
      'configuration',
      tr(
        '区域编辑 bbox_list 须为合法 JSON 坐标数组（例如 [100,150,400,450]）',
        'bbox_list must be a valid JSON coordinate array (e.g. [100,150,400,450]).',
      ),
    )
  }
  const isBox = (v: unknown): v is number[] =>
    Array.isArray(v) &&
    v.length === 4 &&
    v.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0)

  let normalized: number[][][]
  if (isBox(parsed)) {
    normalized = [[parsed]]
  } else if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isBox)) {
    normalized = [parsed]
  } else if (
    Array.isArray(parsed) &&
    parsed.every((row) => Array.isArray(row) && row.every(isBox))
  ) {
    normalized = parsed as number[][][]
  } else {
    throw new ApiError(
      'configuration',
      tr(
        'bbox_list 坐标须为非负整数四元组 [x1, y1, x2, y2]',
        'bbox_list coordinates must be non-negative integer quads [x1, y1, x2, y2].',
      ),
    )
  }
  while (normalized.length < refCount) normalized.push([])
  return normalized.slice(0, Math.max(refCount, normalized.length))
}

function snapClamp(v: number, min: number, max: number, align: number): number {
  return Math.max(min, Math.min(max, Math.round(v / align) * align))
}

interface DeepInfraCellState {
  ctx: GenerateContext
  specId?: string | null
  lower: string
  explicitDim: { width: number; height: number } | null
  fallbackDim: { width: number; height: number } | null
  body: Record<string, unknown>
}

const fluxCell: CellOverride<DeepInfraCellState> = {
  matches: ({ specId, lower }) =>
    specId !== undefined && specId !== null
      ? specId.startsWith('bfl:')
      : /black-forest-labs\/flux-(?:1-schnell|1-dev|2-dev|2-klein|1\.1-pro|2-pro|2-max)/i.test(lower),
  apply: async ({ ctx, specId, lower, fallbackDim, body }) => {
    const { prompt, refImages, params } = ctx
    const hasSpec = specId !== undefined
    body.prompt = prompt
    const isProMax = hasSpec
      ? specId === 'bfl:flux-pro' || specId === 'bfl:flux-2-pro-max'
      : /flux-(?:1\.1-pro|2-pro|2-max)/i.test(lower)
    const isKlein = hasSpec ? specId === 'bfl:flux-2-klein' : /flux-2-klein/i.test(lower)
    const isFlux2Dev = hasSpec ? specId === 'bfl:flux-2-dev' : /flux-2-dev/i.test(lower)
    const isSchnell = /flux-1-schnell/i.test(lower)
    const isFlux1 = hasSpec
      ? specId === 'bfl:flux-1-dev-schnell'
      : /flux-1-(?:schnell|dev)/i.test(lower)

    if (fallbackDim) {
      if (isProMax) {
        body.width = snapClamp(fallbackDim.width, 256, 1440, 32)
        body.height = snapClamp(fallbackDim.height, 256, 1440, 32)
      } else {
        body.width = snapClamp(fallbackDim.width, 128, 1920, 16)
        body.height = snapClamp(fallbackDim.height, 128, 1920, 16)
      }
    }
    if (isFlux1) {
      const numImages = Math.max(1, Math.min(4, Number(params.n) || 1))
      if (numImages > 1) body.num_images = numImages
      if (params.steps != null) body.num_inference_steps = params.steps
      if (!isSchnell && params.guidanceScale != null) body.guidance_scale = params.guidanceScale
    } else if (isFlux2Dev) {
      if (params.steps != null) body.num_inference_steps = params.steps
      if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
      for (let i = 0; i < Math.min(refImages.length, 4); i++) {
        body[`input_image_${i + 1}`] = await blobToBase64(refImages[i].blob)
      }
    } else if (isKlein) {
      if (params.safetyTolerance != null) {
        body.safety_tolerance = Math.max(0, Math.min(5, Math.round(params.safetyTolerance)))
      }
      if (params.outputFormat === 'png' || params.outputFormat === 'jpeg') {
        body.output_format = params.outputFormat
      }
      for (let i = 0; i < Math.min(refImages.length, 4); i++) {
        body[`input_image_${i + 1}`] = await blobToBase64(refImages[i].blob)
      }
    } else if (isProMax) {
      if (params.safetyTolerance != null) {
        body.safety_tolerance = Math.max(0, Math.min(6, Math.round(params.safetyTolerance)))
      }
      if (/1\.1-pro/i.test(lower) && params.promptExtend != null) {
        body.prompt_upsampling = params.promptExtend
      }
      if (
        !/1\.1-pro/i.test(lower) &&
        (params.outputFormat === 'png' || params.outputFormat === 'jpeg')
      ) {
        body.output_format = params.outputFormat
      }
      if (!/1\.1-pro/i.test(lower) && refImages.length > 0) {
        const cap = /flux-2-max/i.test(lower) ? 8 : 4
        const used = refImages.slice(0, cap)
        body.input_image = await blobToBase64(used[0].blob)
        for (let i = 1; i < used.length; i++) {
          body[`input_image_${i + 1}`] = await blobToBase64(used[i].blob)
        }
      }
    }
    if (params.seed != null) body.seed = params.seed
  },
}

const seedreamCell: CellOverride<DeepInfraCellState> = {
  matches: ({ specId, lower }) =>
    specId !== undefined && specId !== null
      ? specId.startsWith('volcengine:')
      : /bytedance\/seedream/i.test(lower),
  apply: async ({ ctx, specId, lower, body }) => {
    const { prompt, refImages, params } = ctx
    body.prompt = prompt
    const is5 =
      specId !== undefined ? Boolean(specId?.startsWith('volcengine:seedream-5')) : /seedream-5/i.test(lower)
    if (params.size?.trim()) {
      body.size = params.size.trim()
    } else if (params.ratio && params.ratio !== 'auto') {
      body.size = computeSeedreamSize(params.ratio, params.resolution || '2k')
    } else if (params.resolution) {
      body.size = params.resolution.toUpperCase()
    }
    if (is5) {
      const cap = /5\.5/i.test(lower) ? 10 : 4
      const used = refImages.slice(0, cap)
      if (used.length > 0) {
        body.image = await blobToDataUrl(used[0].blob, used[0].mime)
        for (let i = 1; i < used.length; i++) {
          body[`image_${i + 1}`] = await blobToDataUrl(used[i].blob, used[i].mime)
        }
      }
      if (params.outputFormat === 'png' || params.outputFormat === 'jpeg') {
        body.output_format = params.outputFormat
      }
      if (params.background) body.background = params.background
      if (params.optimizePromptMode) body.optimize_prompt_mode = params.optimizePromptMode
    } else {
      if (params.seed != null) body.seed = params.seed
      if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
      if (refImages.length > 0) {
        body.image = await blobToDataUrl(refImages[0].blob, refImages[0].mime)
      }
    }
  },
}

const qwen3ProCell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /3\.0/i.test(lower) && /qwen/i.test(lower),
  apply: async ({ ctx, fallbackDim, body }) => {
    const { prompt, refImages, params } = ctx
    body.prompt = prompt
    if (params.negativePrompt?.trim()) body.negative_prompt = params.negativePrompt.trim()
    if (fallbackDim) body.size = `${fallbackDim.width}*${fallbackDim.height}`
    const numImages = Math.max(1, Math.min(6, Number(params.n) || 1))
    if (numImages > 1) body.num_images = numImages
    if (refImages.length > 0) {
      body.image_urls = await Promise.all(
        refImages.slice(0, 3).map((img) => blobToDataUrl(img.blob, img.mime)),
      )
    }
    if (params.promptExtend != null) body.prompt_extend = params.promptExtend
    if (params.promptExtendMode && !(params.promptExtendMode === 'agent' && refImages.length > 0)) {
      body.prompt_extend_mode = params.promptExtendMode
    }
    if (params.enableThinking != null) body.enable_thinking = params.enableThinking
    if (params.watermark != null) body.watermark = params.watermark
    if (params.seed != null) body.seed = params.seed
  },
}

const wan27Cell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /wan-ai\/wan2\.7-image-edit/i.test(lower),
  apply: async ({ ctx, fallbackDim, body }) => {
    const { prompt, refImages, params } = ctx
    body.prompt = prompt
    // DeepInfra Wan2.7-Image-Edit Schema 将 image_urls 标为必填（纯文生图必传 []）
    body.image_urls = await Promise.all(
      refImages.slice(0, 9).map((img) => blobToDataUrl(img.blob, img.mime)),
    )
    if (params.negativePrompt?.trim()) body.negative_prompt = params.negativePrompt.trim()
    if (fallbackDim) body.size = `${fallbackDim.width}*${fallbackDim.height}`
    const numImages = Math.max(1, Math.min(4, Number(params.n) || 1))
    if (numImages > 1) body.num_images = numImages
    if (params.promptExtend != null) body.prompt_extend = params.promptExtend
    if (params.thinkingMode != null) body.thinking_mode = params.thinkingMode
    if (params.bboxList?.trim()) {
      const boxes = parseDeepInfraBboxList(params.bboxList, refImages.length)
      if (boxes) body.bbox_list = boxes
    }
    if (params.watermark != null) body.watermark = params.watermark
    if (params.seed != null) body.seed = params.seed
  },
}

const briaCell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /^bria\//i.test(lower),
  apply: async ({ ctx, lower, body }) => {
    const { prompt, refImages, markup, params } = ctx
    if (/bria-3\.2/i.test(lower)) {
      body.prompt = prompt
      const numResults = Math.max(1, Math.min(4, Number(params.n) || 1))
      if (numResults > 1) body.num_results = numResults
      if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
      if (params.steps != null) body.steps_num = params.steps
      if (params.guidanceScale != null) body.text_guidance_scale = params.guidanceScale
      if (params.seed != null) body.seed = params.seed
    } else if (/fibo_edit/i.test(lower)) {
      const is15 = /1\.5/i.test(lower)
      if (prompt) body.instruction = prompt
      if (refImages.length > 0) {
        body.image = await blobToBase64(refImages[0].blob)
        if (is15 && !markup && refImages.length > 1) {
          for (let i = 1; i < Math.min(refImages.length, 4); i++) {
            body[`image_${i + 1}`] = await blobToBase64(refImages[i].blob)
          }
        }
        if (markup) {
          const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
          if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
          const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
          body.mask = await blobToBase64(maskBlob)
        }
      }
      if (is15 && params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
      if (params.negativePrompt?.trim()) body.negative_prompt = params.negativePrompt.trim()
      if (params.guidanceScale != null) {
        body.guidance_scale = Math.max(3, Math.min(5, Math.round(params.guidanceScale)))
      }
      if (params.steps != null) {
        body.steps_num = Math.max(20, Math.min(50, Math.round(params.steps)))
      }
      if (params.seed != null) body.seed = params.seed
      if (is15 && (params.outputFormat === 'png' || params.outputFormat === 'jpeg')) {
        body.output_type = params.outputFormat
      }
    } else if (/fibo-2\.0/i.test(lower)) {
      if (prompt) body.prompt = prompt
      if (refImages.length > 0) body.image = await blobToBase64(refImages[0].blob)
      if (params.resolution) {
        body.resolution = params.resolution.toUpperCase() === '4MP' ? '4MP' : '1MP'
      }
      if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
      if (params.seed != null) body.seed = params.seed
      if (params.outputFormat === 'png' || params.outputFormat === 'jpeg') {
        body.output_type = params.outputFormat
      }
    } else {
      // Bria 视觉工具（remove_background / erase / expand / enhance / gen_fill / replace_background / blur_background）
      if (refImages.length > 0) body.image = await blobToBase64(refImages[0].blob)
      if (prompt && /remove_background_guided|expand|gen_fill|replace_background/i.test(lower)) {
        body.prompt = prompt
      }
      if (/expand/i.test(lower) && params.ratio && params.ratio !== 'auto') {
        body.aspect_ratio = params.ratio
      }
      if (/enhance/i.test(lower)) {
        if (params.resolution) body.resolution = params.resolution.toUpperCase()
        if (params.steps != null) body.steps_num = params.steps
      }
      if (/replace_background/i.test(lower) && refImages.length > 1) {
        body.ref_images = await blobToBase64(refImages[1].blob)
      }
      if (/erase$|gen_fill/i.test(lower) && markup && refImages.length > 0) {
        const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
        const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
        body.mask = await blobToBase64(maskBlob)
      }
      if (params.negativePrompt?.trim() && /gen_fill|replace_background/i.test(lower)) {
        body.negative_prompt = params.negativePrompt.trim()
      }
      if (params.seed != null && /expand|enhance|gen_fill|replace_background/i.test(lower)) {
        body.seed = params.seed
      }
    }
  },
}

const googleCell: CellOverride<DeepInfraCellState> = {
  matches: ({ specId, lower }) =>
    specId !== undefined && specId !== null
      ? Boolean(specId.startsWith('google:') && !specId.startsWith('google:imagen'))
      : /^google\//i.test(lower),
  apply: async ({ ctx, body }) => {
    const { prompt, refImages, params } = ctx
    body.prompt = prompt
    if (refImages.length > 0) body.image = await blobToBase64(refImages[0].blob)
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.seed != null) body.seed = params.seed
  },
}

const prunaCell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /^prunaai\/p-image/i.test(lower),
  apply: async ({ ctx, lower, explicitDim, body }) => {
    const { prompt, refImages, params } = ctx
    body.prompt = prompt
    if (/edit/i.test(lower) && refImages.length > 0) {
      body.images = await Promise.all(refImages.map((img) => blobToDataUrl(img.blob, img.mime)))
    }
    if (explicitDim) {
      body.aspect_ratio = 'custom'
      body.width = snapClamp(explicitDim.width, 256, 1440, 16)
      body.height = snapClamp(explicitDim.height, 256, 1440, 16)
    } else if (params.ratio && params.ratio !== 'auto') {
      body.aspect_ratio = params.ratio
    }
    if (params.seed != null) body.seed = params.seed
    if (params.disableSafetyChecker != null) {
      body.disable_safety_checker = params.disableSafetyChecker
    }
  },
}

const mingCell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /inclusionai\/ming-image/i.test(lower),
  apply: ({ ctx, body }) => {
    const { prompt, params } = ctx
    body.prompt = prompt
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.resolution) {
      body.resolution = params.resolution.toUpperCase() === '1K' ? '1K' : '2K'
    }
    if (params.steps != null) body.num_inference_steps = params.steps
    if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
    if (params.seed != null) body.seed = params.seed
  },
}

const clarityCell: CellOverride<DeepInfraCellState> = {
  matches: ({ lower }) => /^clarityai\//i.test(lower),
  apply: async ({ ctx, lower, body }) => {
    const { prompt, refImages, params } = ctx
    if (refImages.length > 0) body.image = await blobToDataUrl(refImages[0].blob, refImages[0].mime)
    if (prompt && !/crystal/i.test(lower)) body.prompt = prompt
    if (/creative/i.test(lower) && params.style) body.style = params.style
    if (/crystal/i.test(lower) && params.outputFormat) {
      body.output_format = params.outputFormat === 'png' ? 'png' : 'jpg'
    }
  },
}

const DEEPINFRA_CELL_OVERRIDES: Record<string, CellOverride<DeepInfraCellState>> = {
  'bfl:': fluxCell,
  'volcengine:': seedreamCell,
  'dashscope:qwen-image': qwen3ProCell,
  'dashscope:wan-2.7': wan27Cell,
  'bria:commercial': briaCell,
  'google:': googleCell,
  'prunaai:p-image': prunaCell,
  'inclusionai:ming-image': mingCell,
  'clarityai:upscale': clarityCell,
}

const DEEPINFRA_CELL_FALLBACKS: CellOverride<DeepInfraCellState>[] = [
  fluxCell,
  seedreamCell,
  qwen3ProCell,
  wan27Cell,
  briaCell,
  googleCell,
  prunaCell,
  mingCell,
  clarityCell,
]

/**
 * 独立网关 5：DeepInfra 原生驱动
 * - 套路 A（显式指向 `/v1/openai/images/*`）：标准 OpenAI JSON / multipart（编辑仅单图 `image`）
 * - 套路 B（原生 `/v1/inference/{model}`，文生图与多图编辑均直连）：按稀疏二维表 `DEEPINFRA_CELL_OVERRIDES` 精确分流
 */
export async function executeDeepInfra(
  ctx: GenerateContext,
  specId?: string | null,
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const editing = refImages.length > 0
  const url = resolveImageEndpoint(provider, model, editing)
  const extra = mergeExtraOptions(ctx)
  const lower = model.trim().toLowerCase()
  const warnings: string[] = []

  // 套路 A：OpenAI 兼容接口（/v1/openai/images/* 或 /v1/images/*）
  if (/\/(?:openai\/|v\d+\/)images\/(?:generations|edits|variations)\/?$/i.test(url)) {
    const n = Math.max(1, Math.min(4, Number(params.n) || 1))
    const computedSize = params.size?.trim()
      ? params.size.trim()
      : params.ratio && params.ratio !== 'auto'
        ? computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null)
        : null

    if (editing && /\/images\/edits\/?$/i.test(url)) {
      if (refImages.length > 1) {
        warnings.push(
          tr(
            'DeepInfra OpenAI 兼容 /images/edits 接口仅接收单张 image，已取第 1 张；如需多图编辑请使用原生 /v1/inference 地址',
            'DeepInfra OpenAI-compat /images/edits accepts a single image; used the first. Use native /v1/inference for multi-image edits.',
          ),
        )
      }
      if (markup) {
        const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
      }
      const form = new FormData()
      form.set('model', model)
      form.set('prompt', prompt)
      form.set('n', String(n))
      if (computedSize) form.set('size', computedSize)
      if (params.responseFormat) form.set('response_format', params.responseFormat)
      if (params.safetyIdentifier?.trim()) form.set('user', params.safetyIdentifier.trim())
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
      return buildAdapterResult(raw, params.outputFormat, warnings, { hooks: openaiImagesHooks })
    }

    const body: Record<string, unknown> = {
      model,
      prompt,
      n,
      ...(computedSize ? { size: computedSize } : {}),
      ...(params.responseFormat ? { response_format: params.responseFormat } : {}),
      ...(params.safetyIdentifier?.trim() ? { user: params.safetyIdentifier.trim() } : {}),
    }
    overlayExtraOntoBody(body, extra)
    const raw = await requestJson(url, {
      headers: buildAuthHeaders(provider),
      body,
      signal,
      timeoutMs: provider.requestTimeoutMs,
      hooks: openaiImagesHooks,
    })
    return buildAdapterResult(raw, params.outputFormat, warnings, { hooks: openaiImagesHooks })
  }

  // 套路 B：DeepInfra 原生 `/v1/inference/{model}`（绝不发无效顶层 `n`）
  const body: Record<string, unknown> = {}
  const explicitDim = parseWxH(params.size)
  const fallbackDim =
    explicitDim ||
    (params.ratio && params.ratio !== 'auto'
      ? parseWxH(computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null))
      : null)

  const state: DeepInfraCellState = { ctx, specId, lower, explicitDim, fallbackDim, body }
  const cell = resolveCellOverride(DEEPINFRA_CELL_OVERRIDES, DEEPINFRA_CELL_FALLBACKS, state)
  if (cell) {
    await cell.apply(state)
  } else {
    // 通用 DeepInfra 推理模型兜底（仅发标准字段，不发多余 `n`）
    body.prompt = prompt
    const numImages = Math.max(1, Math.min(4, Number(params.n) || 1))
    if (numImages > 1) body.num_images = numImages
    if (fallbackDim) {
      body.width = fallbackDim.width
      body.height = fallbackDim.height
    }
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.steps != null) body.num_inference_steps = params.steps
    if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
    if (params.seed != null) body.seed = params.seed
    if (params.negativePrompt?.trim()) body.negative_prompt = params.negativePrompt.trim()
    if (refImages.length > 0) {
      const urls = await Promise.all(refImages.map((img) => blobToDataUrl(img.blob, img.mime)))
      body.image = urls.length === 1 ? urls[0] : urls
    }
  }

  overlayExtraOntoBody(body, extra)

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
  })
  return buildAdapterResult(raw, params.outputFormat, warnings)
}
