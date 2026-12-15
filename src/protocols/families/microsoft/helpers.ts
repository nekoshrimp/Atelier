import { tr } from '@/lib/i18n'

export const MAI_MIN_SIDE = 768
export const MAI_27_MAX_TOTAL_PIXELS = 4_194_304 // 2048 × 2048
export const MAI_26_MAX_TOTAL_PIXELS = 2_359_296 // 1536 × 1536
export const MAI_LEGACY_MAX_TOTAL_PIXELS = 1_048_576 // 1024 × 1024
export const MAI_MAX_EDIT_REFS = 5
export const MAI_FAL_MAX_PROMPT_CHARS = 20_000
export const MAI_FAL_MAX_SIDE = 4096

/**
 * 13 §13.3.1：严禁原样透传给原生 `/mai/v1/images/*` 的 OpenAI 不兼容参数黑名单
 * （特别是 `/edits` 传入 `n=1` 会直接触发 HTTP 400）
 */
export const MAI_OPENAI_INCOMPATIBLE_KEYS = [
  'size',
  'n',
  'response_format',
  'output_format',
  'output_compression',
  'quality',
  'style',
  'moderation',
  'seed',
  'user',
  'mask',
  'markup',
  'stream',
  'partial_images',
] as const

export interface MaiPixelDim {
  width: number
  height: number
}

/**
 * 13 §13.3.2：各画幅比例 16 倍数合规像素预设表
 * - 全表严格满足：单边 >= 768、16 的整数倍、总像素 <= 各代模型总像素上限
 * - 2K 档已校准两个易超上限 0.2% 触发 400 的临界点：4:3 -> 2352×1760（非 2368×1776）、21:9 -> 3168×1312（非 3200×1312）
 */
export const MAI_1K_PIXEL_MAP: Record<string, MaiPixelDim> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768, height: 1344 },
  '4:3': { width: 1152, height: 864 },
  '3:4': { width: 864, height: 1152 },
  '3:2': { width: 1248, height: 832 },
  '2:3': { width: 832, height: 1248 },
  '21:9': { width: 1792, height: 768 },
}

export const MAI_15K_PIXEL_MAP: Record<string, MaiPixelDim> = {
  '1:1': { width: 1536, height: 1536 },
  '16:9': { width: 2048, height: 1152 },
  '9:16': { width: 1152, height: 2048 },
  '4:3': { width: 1760, height: 1328 },
  '3:4': { width: 1328, height: 1760 },
  '3:2': { width: 1872, height: 1248 },
  '2:3': { width: 1248, height: 1872 },
  '21:9': { width: 2304, height: 1024 },
}

export const MAI_2K_PIXEL_MAP: Record<string, MaiPixelDim> = {
  '1:1': { width: 2048, height: 2048 },
  '16:9': { width: 2720, height: 1520 },
  '9:16': { width: 1520, height: 2720 },
  '4:3': { width: 2352, height: 1760 },
  '3:4': { width: 1760, height: 2352 },
  '3:2': { width: 2496, height: 1664 },
  '2:3': { width: 1664, height: 2496 },
  '21:9': { width: 3168, height: 1312 },
}

export type MicrosoftMaiGeneration = '2.7' | '2.6' | '2.5' | '2e' | '2' | '1' | 'custom'

export interface MicrosoftMaiModelInfo {
  generation: MicrosoftMaiGeneration
  isFlash: boolean
  isPro: boolean
  retired: boolean
  consumerOnly: boolean
  supportsEdits: boolean
  supportsBackground: boolean
  maxTotalPixels: number
  retirementDate?: string
}

/**
 * 13 §13.2.1：按官方退役日程表与 Model Card 精确判定 MAI-Image 代际、生命周期状态与硬件上限
 */
export function classifyMicrosoftMaiModel(model: string): MicrosoftMaiModelInfo {
  const lower = model.trim().toLowerCase()
  const isFlash = /(?:^|[-_./])flash(?:$|[-_./])/.test(lower)
  const isPro = /(?:^|[-_./])pro(?:$|[-_./])/.test(lower)

  if (/mai[-_.]?image[-_.]?2\.7(?=$|[-_./:])/.test(lower)) {
    return {
      generation: '2.7',
      isFlash,
      isPro: false,
      retired: false,
      consumerOnly: false,
      supportsEdits: true,
      supportsBackground: true,
      maxTotalPixels: MAI_27_MAX_TOTAL_PIXELS,
    }
  }
  if (/mai[-_.]?image[-_.]?2\.6(?=$|[-_./:])/.test(lower)) {
    return {
      generation: '2.6',
      isFlash,
      isPro: false,
      retired: false,
      consumerOnly: false,
      supportsEdits: true,
      supportsBackground: false,
      maxTotalPixels: MAI_26_MAX_TOTAL_PIXELS,
      retirementDate: '2027-05-01',
    }
  }
  if (/mai[-_.]?image[-_.]?2\.5(?=$|[-_./:])/.test(lower)) {
    return {
      generation: '2.5',
      isFlash,
      isPro,
      retired: true,
      consumerOnly: false,
      supportsEdits: true,
      supportsBackground: false,
      maxTotalPixels: MAI_LEGACY_MAX_TOTAL_PIXELS,
      retirementDate: '2026-11-24',
    }
  }
  if (/mai[-_.]?image[-_.]?2e(?=$|[-_./:])/.test(lower)) {
    return {
      generation: '2e',
      isFlash: false,
      isPro: false,
      retired: true,
      consumerOnly: false,
      supportsEdits: false,
      supportsBackground: false,
      maxTotalPixels: MAI_LEGACY_MAX_TOTAL_PIXELS,
      retirementDate: '2026-08-28',
    }
  }
  if (/mai[-_.]?image[-_.]?2(?=$|[-_/:])/.test(lower)) {
    return {
      generation: '2',
      isFlash: false,
      isPro: false,
      retired: true,
      consumerOnly: false,
      supportsEdits: false,
      supportsBackground: false,
      maxTotalPixels: MAI_LEGACY_MAX_TOTAL_PIXELS,
      retirementDate: '2026-08-15',
    }
  }
  if (/mai[-_.]?image[-_.]?1(?=$|[-_./:])/.test(lower)) {
    return {
      generation: '1',
      isFlash: false,
      isPro: false,
      retired: false,
      consumerOnly: true,
      supportsEdits: false,
      supportsBackground: false,
      maxTotalPixels: MAI_LEGACY_MAX_TOTAL_PIXELS,
    }
  }

  // 自定义业务部署名（如 prod-poster-gen，对应 13 §13.5.2）：按最新 2.7 能力放行
  return {
    generation: 'custom',
    isFlash,
    isPro,
    retired: false,
    consumerOnly: false,
    supportsEdits: true,
    supportsBackground: true,
    maxTotalPixels: MAI_27_MAX_TOTAL_PIXELS,
  }
}

export function parseMaiCustomSize(raw: string | undefined): MaiPixelDim | null {
  if (!raw) return null
  const m = /^\s*(\d+)\s*[xX×*]\s*(\d+)\s*$/.exec(raw)
  if (!m) return null
  const width = Number(m[1])
  const height = Number(m[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

export type MaiDimensionValidationResult =
  | { ok: true; width: number; height: number; alignedWarning?: string }
  | { ok: false; reason: string }

/**
 * 13 §13.1 & §13.3.2：校验 MAI 输出像素尺寸：
 * - 单边 >= 768 px
 * - 非 16 倍数自动向下取整至最近 16 倍数并给出告警（与服务端行为一致）
 * - width × height <= 模型总像素上限（2.7*: 4,194,304 px；2.6*: 2,359,296 px）
 */
export function validateMicrosoftMaiDimensions(
  width: number,
  height: number,
  maxTotalPixels: number,
): MaiDimensionValidationResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      ok: false,
      reason: tr(
        `无效的图像尺寸（width=${width}, height=${height}），请提供正整数像素`,
        `Invalid image dimensions (width=${width}, height=${height}).`,
      ),
    }
  }
  const intW = Math.floor(width)
  const intH = Math.floor(height)
  if (intW < MAI_MIN_SIDE || intH < MAI_MIN_SIDE) {
    return {
      ok: false,
      reason: tr(
        `MAI-Image 单边像素不得小于 ${MAI_MIN_SIDE} px（当前 ${intW}×${intH}）`,
        `MAI-Image width and height must each be >= ${MAI_MIN_SIDE}px (got ${intW}x${intH}).`,
      ),
    }
  }
  const alignedW = Math.floor(intW / 16) * 16
  const alignedH = Math.floor(intH / 16) * 16
  if (alignedW < MAI_MIN_SIDE || alignedH < MAI_MIN_SIDE) {
    return {
      ok: false,
      reason: tr(
        `MAI-Image 16 倍数向下取整后单边小于 ${MAI_MIN_SIDE} px（${intW}×${intH} -> ${alignedW}×${alignedH}）`,
        `MAI-Image dimensions fall below ${MAI_MIN_SIDE}px after 16px floor alignment (${intW}x${intH} -> ${alignedW}x${alignedH}).`,
      ),
    }
  }

  const totalPx = alignedW * alignedH
  if (totalPx > maxTotalPixels) {
    const capLabel =
      maxTotalPixels >= MAI_27_MAX_TOTAL_PIXELS
        ? '4,194,304 px (2K / 2048×2048)'
        : '2,359,296 px (1.5K / 1536×1536)'
    const tip =
      intW === 2368 && intH === 1776
        ? tr('（4:3 2K 请改用校准尺寸 2352×1760）', ' (use calibrated 2352x1760 for 4:3 2K)')
        : intW === 3200 && intH === 1312
          ? tr('（21:9 2K 请改用校准尺寸 3168×1312）', ' (use calibrated 3168x1312 for 21:9 2K)')
          : ''
    return {
      ok: false,
      reason: tr(
        `MAI-Image 总像素 ${alignedW}×${alignedH} = ${totalPx.toLocaleString()} px 超出该模型上限 ${capLabel}${tip}`,
        `MAI-Image total pixels ${alignedW}x${alignedH} (${totalPx.toLocaleString()} px) exceeds model limit ${capLabel}${tip}.`,
      ),
    }
  }

  const alignedWarning =
    alignedW !== intW || alignedH !== intH
      ? tr(
          `MAI-Image 要求边长为 16 的整数倍，已按服务端规则将 ${intW}×${intH} 向下对齐为 ${alignedW}×${alignedH}`,
          `MAI-Image rounds sides down to multiples of 16; aligned ${intW}x${intH} to ${alignedW}x${alignedH}.`,
        )
      : undefined

  return { ok: true, width: alignedW, height: alignedH, alignedWarning }
}

/**
 * 按 13 §13.3.2 预设表将 (ratio, resolution) 解析为合规的 16 倍数像素宽高
 */
export function resolveMicrosoftMaiPixelDimensions(
  ratio: string | undefined,
  resolution: string | undefined,
  maxTotalPixels: number,
): MaiPixelDim | null {
  const cleanRatio = (ratio || '').trim().toLowerCase()
  if (!cleanRatio || cleanRatio === 'auto') return null
  const cleanRes = (resolution || '1k').trim().toLowerCase()
  if (cleanRes === '2k') {
    if (maxTotalPixels < MAI_27_MAX_TOTAL_PIXELS) {
      return null
    }
    return MAI_2K_PIXEL_MAP[cleanRatio] || MAI_2K_PIXEL_MAP['1:1']
  }
  if (cleanRes === '1.5k') {
    return MAI_15K_PIXEL_MAP[cleanRatio] || MAI_15K_PIXEL_MAP['1:1']
  }
  return MAI_1K_PIXEL_MAP[cleanRatio] || MAI_1K_PIXEL_MAP['1:1']
}

/**
 * 13 §13.1 & §13.4.1：输出图像 Token 精确公式：floor((width × height) / 1024)
 */
export function computeMaiOutputTokens(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 0
  return Math.floor((Math.floor(width) * Math.floor(height)) / 1024)
}

export interface OpenAiCompatibleMaiUsage {
  input_tokens: number
  output_tokens: number
  total_tokens: number
  input_tokens_details: {
    text_tokens: number
    image_tokens: number
  }
}

/**
 * 13 §13.4.1：向 OpenAI 标准 ImagesResponse.usage 的无损映射公式
 * （兼容早期 2.5 部分编辑响应遗留的同值字段 `output_image_tokens`）
 */
export function toOpenAiCompatibleMaiUsage(
  usage: Record<string, unknown> | null | undefined,
): OpenAiCompatibleMaiUsage | null {
  if (!usage || typeof usage !== 'object') return null
  const inText =
    typeof usage.num_input_text_tokens === 'number' && Number.isFinite(usage.num_input_text_tokens)
      ? usage.num_input_text_tokens
      : 0
  const inImg =
    typeof usage.num_input_image_tokens === 'number' &&
    Number.isFinite(usage.num_input_image_tokens)
      ? usage.num_input_image_tokens
      : 0
  const outImg =
    typeof usage.num_output_tokens === 'number' && Number.isFinite(usage.num_output_tokens)
      ? usage.num_output_tokens
      : typeof usage.output_image_tokens === 'number' &&
          Number.isFinite(usage.output_image_tokens)
        ? usage.output_image_tokens
        : 0
  if (
    usage.num_input_text_tokens === undefined &&
    usage.num_input_image_tokens === undefined &&
    usage.num_output_tokens === undefined &&
    usage.output_image_tokens === undefined
  ) {
    return null
  }
  return {
    input_tokens: inText + inImg,
    output_tokens: outImg,
    total_tokens: inText + inImg + outImg,
    input_tokens_details: {
      text_tokens: inText,
      image_tokens: inImg,
    },
  }
}

export interface MicrosoftMaiMetadataSummary {
  created: number | null
  size: string | null
  width: number | null
  height: number | null
  numInputTextTokens: number | null
  numInputImageTokens: number | null
  numOutputTokens: number | null
  openAiUsage: OpenAiCompatibleMaiUsage | null
  apimRequestId: string | null
}

/**
 * 13 §13.4.1 & §13.4.2：从 MAI 原生完整 JSON 响应与响应头提取真实输出尺寸、三类 Token 用量与 apim-request-id
 */
export function extractMicrosoftMaiMetadataSummary(
  raw: unknown,
  headers?: Headers | Record<string, string> | null,
): MicrosoftMaiMetadataSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const created =
    typeof obj.created === 'number' && Number.isFinite(obj.created) ? obj.created : null
  const size = typeof obj.size === 'string' && obj.size.trim() ? obj.size.trim() : null
  const dim = parseMaiCustomSize(size || undefined)
  const usageObj =
    obj.usage && typeof obj.usage === 'object' && !Array.isArray(obj.usage)
      ? (obj.usage as Record<string, unknown>)
      : null
  const numInputTextTokens =
    typeof usageObj?.num_input_text_tokens === 'number' ? usageObj.num_input_text_tokens : null
  const numInputImageTokens =
    typeof usageObj?.num_input_image_tokens === 'number' ? usageObj.num_input_image_tokens : null
  const numOutputTokens =
    typeof usageObj?.num_output_tokens === 'number'
      ? usageObj.num_output_tokens
      : typeof usageObj?.output_image_tokens === 'number'
        ? usageObj.output_image_tokens
        : null
  const openAiUsage = toOpenAiCompatibleMaiUsage(usageObj)

  let apimRequestId: string | null = null
  if (headers) {
    if (typeof (headers as Headers).get === 'function') {
      const h = headers as Headers
      apimRequestId =
        h.get('apim-request-id')?.trim() || h.get('x-ms-request-id')?.trim() || null
    } else {
      for (const [k, v] of Object.entries(headers)) {
        const lk = k.toLowerCase()
        if ((lk === 'apim-request-id' || lk === 'x-ms-request-id') && v.trim()) {
          apimRequestId = v.trim()
          break
        }
      }
    }
  }

  if (
    created == null &&
    size == null &&
    numInputTextTokens == null &&
    numInputImageTokens == null &&
    numOutputTokens == null &&
    apimRequestId == null
  ) {
    return null
  }

  return {
    created,
    size,
    width: dim?.width ?? null,
    height: dim?.height ?? null,
    numInputTextTokens,
    numInputImageTokens,
    numOutputTokens,
    openAiUsage,
    apimRequestId,
  }
}
