import { tr } from '@/lib/i18n'

/** 14 §14.1–§14.3：MiniMax H3 与 Legacy 关键硬性契约常数 */
export const MINIMAX_H3_MAX_PROMPT_CHARS = 32_000
export const MINIMAX_H3_MAX_REFS = 16
export const MINIMAX_H3_MAX_N = 10
export const MINIMAX_H3_MIN_AREA = 655_360
export const MINIMAX_H3_MAX_AREA = 20_000_000
/** 14 §14.2.2：最终交付图 `W × H >= 16,600,000 px` 时整单总费用享限时 5 折 */
export const MINIMAX_H3_4K_DISCOUNT_MIN_PIXELS = 16_600_000
export const MINIMAX_H3_MAX_REQUEST_BYTES = 64 * 1024 * 1024 // 67,108,864 bytes
export const MINIMAX_H3_REF_MIN_SIDE = 128
export const MINIMAX_H3_REF_MAX_SIDE = 8_192
export const MINIMAX_H3_REF_MAX_RATIO = 4
export const MINIMAX_H3_OUTPUT_MIN_RATIO = 1 / 3
export const MINIMAX_H3_OUTPUT_MAX_RATIO = 3
export const MINIMAX_H3_B64_MAX_TOTAL_PIXELS_PNG = 20_000_000
export const MINIMAX_H3_B64_MAX_TOTAL_PIXELS_LOSSY = 80_000_000
/** 14 §14.1：服务端同步最长等待 600s（非幂等，客户端超时保底 >= 600s 且绝不自动重试） */
export const MINIMAX_H3_MIN_TIMEOUT_MS = 600_000
/** 14 §14.3.5：Legacy image-01 / image-01-live 限制 */
export const MINIMAX_LEGACY_MAX_PROMPT_CHARS = 1_500
export const MINIMAX_LEGACY_MAX_N = 9
export const MINIMAX_LEGACY_MAX_REF_BYTES = 10 * 1024 * 1024
export const MINIMAX_LEGACY_MIN_SIDE = 512
export const MINIMAX_LEGACY_MAX_SIDE = 2_048
export const MINIMAX_LEGACY_SIDE_STEP = 8

export const MINIMAX_LEGACY_STYLE_TYPES = ['漫画', '元气', '中世纪', '水彩'] as const
export type MiniMaxLegacyStyleType = (typeof MINIMAX_LEGACY_STYLE_TYPES)[number]

/** 14 §14.1：H3 云端 API 明确不支持的参数字段 */
export const MINIMAX_H3_UNSUPPORTED_KEYS = [
  'seed',
  'mask',
  'markup',
  'background',
  'negative_prompt',
  'partial_images',
  'width',
  'height',
  'quality',
  'user',
] as const

export type MiniMaxH3AreaTier = '1K' | '2K' | '4K'

export interface MiniMaxPixelDim {
  width: number
  height: number
}

/**
 * 14 §14.3.2：MiniMax H3 `area` 档位官方校准像素速查表（含 1K/2K 独立向 32 取整及 16:9 1360x768 等精确值）
 */
export const MINIMAX_H3_PRESET_PIXELS: Record<
  MiniMaxH3AreaTier,
  Record<string, MiniMaxPixelDim>
> = {
  '1K': {
    '1:1': { width: 1024, height: 1024 },
    '4:3': { width: 1184, height: 896 },
    '3:4': { width: 896, height: 1184 },
    '3:2': { width: 1248, height: 832 },
    '2:3': { width: 832, height: 1248 },
    '16:9': { width: 1360, height: 768 },
    '9:16': { width: 768, height: 1360 },
    '21:9': { width: 1568, height: 672 },
    '9:21': { width: 672, height: 1568 },
    '3:1': { width: 1792, height: 608 },
    '1:3': { width: 608, height: 1792 },
  },
  '2K': {
    '1:1': { width: 2048, height: 2048 },
    '4:3': { width: 2368, height: 1760 },
    '3:4': { width: 1760, height: 2368 },
    '3:2': { width: 2496, height: 1664 },
    '2:3': { width: 1664, height: 2496 },
    '16:9': { width: 2720, height: 1536 },
    '9:16': { width: 1536, height: 2720 },
    '21:9': { width: 3136, height: 1344 },
    '9:21': { width: 1344, height: 3136 },
    '3:1': { width: 3552, height: 1184 },
    '1:3': { width: 1184, height: 3552 },
  },
  '4K': {
    '1:1': { width: 4096, height: 4096 },
    '4:3': { width: 4736, height: 3552 },
    '3:4': { width: 3552, height: 4736 },
    '3:2': { width: 5024, height: 3360 },
    '2:3': { width: 3360, height: 5024 },
    '16:9': { width: 5472, height: 3072 },
    '9:16': { width: 3072, height: 5472 },
    '21:9': { width: 6272, height: 2688 },
    '9:21': { width: 2688, height: 6272 },
    '3:1': { width: 7104, height: 2368 },
    '1:3': { width: 2368, height: 7104 },
  },
}

/** 14 §14.3.5：Legacy `image-01` / `image-01-live` 预设比例像素映射 */
export const MINIMAX_LEGACY_ASPECT_PIXELS: Record<string, MiniMaxPixelDim> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1280, height: 720 },
  '4:3': { width: 1152, height: 864 },
  '3:2': { width: 1248, height: 832 },
  '2:3': { width: 832, height: 1248 },
  '3:4': { width: 864, height: 1152 },
  '9:16': { width: 720, height: 1280 },
  '21:9': { width: 1344, height: 576 },
}

export type MiniMaxModelKind =
  | 'h3'
  | 'h3-highspeed'
  | 'image-01'
  | 'image-01-live'
  | 'context-ir-sku'
  | 'video-context-ir-sku'
  | 'retired-text'
  | 'unknown'

export interface MiniMaxModelInfo {
  kind: MiniMaxModelKind
  /** 发送给 MiniMax 原生接口的规范大小写模型名（若无法确定则回退原字符串） */
  canonicalWireModel: string
  isH3: boolean
  isHighspeed: boolean
  isLegacy: boolean
  isLive: boolean
  supportsContextIr: boolean
}

/**
 * 14 §14.2.1：识别 MiniMax 全系图像模型、计费 SKU 误填项与已下线文本僵尸 ID
 */
export function classifyMiniMaxModel(rawModel: string): MiniMaxModelInfo {
  const trimmed = rawModel.trim()
  const lower = trimmed.toLowerCase()
  const leaf = (lower.split('/').pop() || lower).trim()

  if (leaf === 'h3-image-context-ir') {
    return {
      kind: 'context-ir-sku',
      canonicalWireModel: 'MiniMax-H3-Image',
      isH3: false,
      isHighspeed: false,
      isLegacy: false,
      isLive: false,
      supportsContextIr: false,
    }
  }
  if (leaf === 'minimax-h3-context-ir') {
    return {
      kind: 'video-context-ir-sku',
      canonicalWireModel: trimmed,
      isH3: false,
      isHighspeed: false,
      isLegacy: false,
      isLive: false,
      supportsContextIr: false,
    }
  }
  if (/^minimax-m2(?:\.1(?:-[a-z0-9-]+)?)?$/i.test(leaf)) {
    return {
      kind: 'retired-text',
      canonicalWireModel: trimmed,
      isH3: false,
      isHighspeed: false,
      isLegacy: false,
      isLive: false,
      supportsContextIr: false,
    }
  }
  if (/minimax[-_.]?h3[-_.]?image[-_.]?highspeed/i.test(lower) || /minimax\/h3-image\/highspeed/i.test(lower)) {
    return {
      kind: 'h3-highspeed',
      canonicalWireModel: 'MiniMax-H3-Image-Highspeed',
      isH3: true,
      isHighspeed: true,
      isLegacy: false,
      isLive: false,
      supportsContextIr: false,
    }
  }
  if (/minimax[-_.]?h3[-_.]?image/i.test(lower) || /minimax\/h3-image/i.test(lower)) {
    return {
      kind: 'h3',
      canonicalWireModel: 'MiniMax-H3-Image',
      isH3: true,
      isHighspeed: false,
      isLegacy: false,
      isLive: false,
      supportsContextIr: true,
    }
  }
  if (/^image-01-live$/i.test(leaf) || (leaf.startsWith('image-01') && leaf.includes('live'))) {
    return {
      kind: 'image-01-live',
      canonicalWireModel: 'image-01-live',
      isH3: false,
      isHighspeed: false,
      isLegacy: true,
      isLive: true,
      supportsContextIr: false,
    }
  }
  if (/^image-01$/i.test(leaf) || leaf.startsWith('image-01')) {
    return {
      kind: 'image-01',
      canonicalWireModel: 'image-01',
      isH3: false,
      isHighspeed: false,
      isLegacy: true,
      isLive: false,
      supportsContextIr: false,
    }
  }

  return {
    kind: 'unknown',
    canonicalWireModel: trimmed,
    isH3: false,
    isHighspeed: false,
    isLegacy: false,
    isLive: false,
    supportsContextIr: false,
  }
}

export function normalizeMiniMaxH3Area(raw?: string | null): MiniMaxH3AreaTier {
  const up = (raw || '').trim().toUpperCase()
  if (up === '1K') return '1K'
  if (up === '2K') return '2K'
  return '4K'
}

export interface MiniMaxAspectRatioValidation {
  ok: boolean
  normalized?: string
  x?: number
  y?: number
  error?: string
}

/**
 * 14 §14.3.1：校验 H3 原生 `aspect_ratio`
 * - 允许 `"auto"` 或 `"X:Y"`（`X` 与 `Y` 须为 `1..300` 正整数，**不支持小数比**如 `"2.35:1"` / `"19.5:9"`，比值须在 `[1:3, 3:1]` 闭区间内）
 */
export function validateMiniMaxH3AspectRatio(rawRatio: string): MiniMaxAspectRatioValidation {
  const clean = rawRatio.trim()
  if (!clean || clean.toLowerCase() === 'auto') {
    return { ok: true, normalized: 'auto' }
  }
  const decimalMatch = /^(\d+\.\d+|\d+):(\d+\.\d+|\d+)$/.exec(clean)
  if (decimalMatch && (decimalMatch[1].includes('.') || decimalMatch[2].includes('.'))) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 原生 aspect_ratio 不支持小数比值 "${clean}"（X 与 Y 必须为 1–300 的正整数，例如将 2.35:1 化简为 47:20、19.5:9 化简为 39:18）`,
        `MiniMax H3 native aspect_ratio does not accept decimal ratios like "${clean}" (X and Y must be integers in 1–300, e.g. 47:20 for 2.35:1 or 39:18 for 19.5:9).`,
      ),
    }
  }
  const m = /^(\d+):(\d+)$/.exec(clean)
  if (!m) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 原生 aspect_ratio 格式无效："${clean}"（须为 "auto" 或 "X:Y" 正整数比，如 "16:9"）`,
        `Invalid MiniMax H3 aspect_ratio "${clean}" (must be "auto" or integer "X:Y", e.g. "16:9").`,
      ),
    }
  }
  const x = Number(m[1])
  const y = Number(m[2])
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 300 || y < 1 || y > 300) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 原生 aspect_ratio "${clean}" 分子分母必须在 1–300 之间`,
        `MiniMax H3 aspect_ratio "${clean}" components must each be integers between 1 and 300.`,
      ),
    }
  }
  const ratio = x / y
  if (ratio < MINIMAX_H3_OUTPUT_MIN_RATIO - 1e-9 || ratio > MINIMAX_H3_OUTPUT_MAX_RATIO + 1e-9) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 输出宽高比 "${clean}" 越界：必须在 1:3 至 3:1（含边界）之间，超限服务端将返回 HTTP 400`,
        `MiniMax H3 aspect_ratio "${clean}" is out of bounds: ratio must be within [1:3, 3:1] inclusive.`,
      ),
    }
  }
  return { ok: true, normalized: `${x}:${y}`, x, y }
}

/**
 * 14 §14.3.2：按官方校准表与独立 32 倍数取整公式计算 `aspect_ratio + area` 的实际像素宽高
 */
export function computeMiniMaxH3Dimensions(
  aspectRatio: string,
  area: MiniMaxH3AreaTier = '4K',
): MiniMaxPixelDim {
  const clean = aspectRatio.trim()
  const key = !clean || clean.toLowerCase() === 'auto' ? '1:1' : clean
  const preset = MINIMAX_H3_PRESET_PIXELS[area][key]
  if (preset) return { ...preset }

  const check = validateMiniMaxH3AspectRatio(key)
  const x = check.ok && check.x ? check.x : 1
  const y = check.ok && check.y ? check.y : 1
  const baseSide = area === '1K' ? 1024 : area === '2K' ? 2048 : 4096
  const baseArea = baseSide * baseSide
  const width = Math.max(32, Math.round(Math.sqrt((baseArea * x) / y) / 32) * 32)
  const height = Math.max(32, Math.round(Math.sqrt((baseArea * y) / x) / 32) * 32)
  return { width, height }
}

export interface MiniMaxCustomSizeValidation {
  ok: boolean
  width?: number
  height?: number
  area?: number
  normalized?: string
  eligibleFor4kHalfPrice?: boolean
  missed4kDiscountWarning?: string
  error?: string
}

/**
 * 14 §14.3.1 & §14.2.2：校验 H3 原生自定义 `size: "WIDTHxHEIGHT"`
 * - 两个正整数，`655,360 <= W × H <= 20,000,000` 且 `1:3 <= W:H <= 3:1`（服务端绝不自动缩放或取整）
 * - 若像素在 15,000,000..16,599,999 贴近 4K 5 折硬门槛 16,600,000 px，返回醒目省钱提示
 */
export function validateMiniMaxH3CustomSize(sizeStr: string): MiniMaxCustomSizeValidation {
  const clean = sizeStr.trim()
  const m = /^(\d+)[x×*](\d+)$/i.exec(clean)
  if (!m) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 自定义 size "${clean}" 格式无效，须为 "WIDTHxHEIGHT" 正整数格式（如 "4096x4096"、"2720x1536"）`,
        `Invalid MiniMax H3 custom size "${clean}". Expected "WIDTHxHEIGHT" integers (e.g. "4096x4096").`,
      ),
    }
  }
  const width = Number(m[1])
  const height = Number(m[2])
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 自定义尺寸 "${clean}" 必须为正整数`,
        `MiniMax H3 custom size "${clean}" must be positive integers.`,
      ),
    }
  }
  const area = width * height
  if (area < MINIMAX_H3_MIN_AREA || area > MINIMAX_H3_MAX_AREA) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 自定义尺寸 ${width}×${height}（${area.toLocaleString()} px）越界：总面积须在 655,360 至 20,000,000 像素之间（服务端绝不自动缩放，越界必返 HTTP 400）`,
        `MiniMax H3 custom size ${width}x${height} (${area.toLocaleString()} px) is out of bounds: total area must be between 655,360 and 20,000,000 px.`,
      ),
    }
  }
  const ratio = width / height
  if (ratio < MINIMAX_H3_OUTPUT_MIN_RATIO - 1e-9 || ratio > MINIMAX_H3_OUTPUT_MAX_RATIO + 1e-9) {
    return {
      ok: false,
      error: tr(
        `MiniMax H3 自定义尺寸 ${width}×${height} 宽高比越界：必须在 1:3 至 3:1（含边界）之间`,
        `MiniMax H3 custom size ${width}x${height} aspect ratio must be within [1:3, 3:1] inclusive.`,
      ),
    }
  }
  const eligibleFor4kHalfPrice = area >= MINIMAX_H3_4K_DISCOUNT_MIN_PIXELS
  const missed4kDiscountWarning =
    !eligibleFor4kHalfPrice && area >= 15_000_000
      ? tr(
          `注意计费门槛：自定义尺寸 ${width}×${height} 总像素为 ${area.toLocaleString()} px，略低于 4K 整单 5 折硬门槛 16,600,000 px（实付将接近 4096×4096 的 2 倍），建议调至 >= 16,600,000 px（如 4096x4096）享受整单 5 折`,
          `Billing note: ${width}x${height} (${area.toLocaleString()} px) is just below the 16,600,000 px threshold for the 50% 4K total-order discount (costing ~2x more than 4096x4096). Consider >= 16,600,000 px.`,
        )
      : undefined
  return {
    ok: true,
    width,
    height,
    area,
    normalized: `${width}x${height}`,
    eligibleFor4kHalfPrice,
    missed4kDiscountWarning,
  }
}

/**
 * 14 §14.3.1：校验 H3 `response_format: "b64_json"` 的单次请求总输出像素面积上限
 * - `png`：总面积 `n × W × H <= 20,000,000 px`（4K 最多 `n=1`）
 * - `jpeg` / `jpg` / `webp`：总面积 `n × W × H <= 80,000,000 px`（4K 最多 `n=4`，2K 可满配 `n=10`）
 */
export function validateMiniMaxH3B64Budget(
  n: number,
  width: number,
  height: number,
  outputFormat: string,
): { ok: boolean; totalPixels: number; maxPixels: number; error?: string } {
  const fmt = (outputFormat || 'jpeg').trim().toLowerCase()
  const isPng = fmt === 'png'
  const maxPixels = isPng
    ? MINIMAX_H3_B64_MAX_TOTAL_PIXELS_PNG
    : MINIMAX_H3_B64_MAX_TOTAL_PIXELS_LOSSY
  const totalPixels = Math.max(1, n) * width * height
  if (totalPixels > maxPixels) {
    return {
      ok: false,
      totalPixels,
      maxPixels,
      error: isPng
        ? tr(
            `MiniMax H3 使用 response_format="b64_json" + PNG 时单次总输出像素上限为 20,000,000 px（4K 最多 n=1），当前 ${n} × ${width}×${height} = ${totalPixels.toLocaleString()} px 超限（必返 HTTP 400），请改用 response_format="url"、降低 n 或切换 jpeg/webp`,
            `MiniMax H3 b64_json + PNG total output area cap is 20,000,000 px (4K max n=1); got ${n} x ${width}x${height} = ${totalPixels.toLocaleString()} px. Use response_format="url", reduce n, or switch to jpeg/webp.`,
          )
        : tr(
            `MiniMax H3 使用 response_format="b64_json" + ${fmt.toUpperCase()} 时单次总输出像素上限为 80,000,000 px（4K 最多 n=4），当前 ${n} × ${width}×${height} = ${totalPixels.toLocaleString()} px 超限（必返 HTTP 400），请改用 response_format="url" 或调低 n / 尺寸`,
            `MiniMax H3 b64_json + ${fmt.toUpperCase()} total output area cap is 80,000,000 px (4K max n=4); got ${n} x ${width}x${height} = ${totalPixels.toLocaleString()} px. Use response_format="url" or lower n/size.`,
          ),
    }
  }
  return { ok: true, totalPixels, maxPixels }
}

/**
 * 14 §14.3.5：校验 Legacy `image-01` 自定义 `width` / `height`（`[512, 2048]` 且均为 8 的整数倍）
 */
export function validateMiniMaxLegacyCustomSize(sizeStr: string): {
  ok: boolean
  width?: number
  height?: number
  error?: string
} {
  const clean = sizeStr.trim()
  const m = /^(\d+)[x×*](\d+)$/i.exec(clean)
  if (!m) {
    return {
      ok: false,
      error: tr(
        `MiniMax image-01 自定义尺寸 "${clean}" 格式无效，须为 "WIDTHxHEIGHT"（如 "1024x1024"）`,
        `Invalid MiniMax image-01 custom size "${clean}". Expected "WIDTHxHEIGHT".`,
      ),
    }
  }
  const width = Number(m[1])
  const height = Number(m[2])
  if (
    width < MINIMAX_LEGACY_MIN_SIDE ||
    width > MINIMAX_LEGACY_MAX_SIDE ||
    height < MINIMAX_LEGACY_MIN_SIDE ||
    height > MINIMAX_LEGACY_MAX_SIDE ||
    width % MINIMAX_LEGACY_SIDE_STEP !== 0 ||
    height % MINIMAX_LEGACY_SIDE_STEP !== 0
  ) {
    return {
      ok: false,
      error: tr(
        `MiniMax image-01 自定义宽高 ${width}×${height} 非法：width 与 height 必须成对设置在 [512, 2048] 闭区间内且均为 8 的整数倍`,
        `Invalid MiniMax image-01 dimensions ${width}x${height}: width and height must both be multiples of 8 within [512, 2048].`,
      ),
    }
  }
  return { ok: true, width, height }
}

/**
 * 14 §14.2.2：估算 H3 单张输出图片视觉 Token（每 Token 32×32 = 1,024 px；云端最小推理画布固定 2048×2048，因此 1K 与 2K 计费 Token 相同）
 */
export function estimateMiniMaxH3OutputTokens(width: number, height: number): number {
  const area = Math.max(0, width) * Math.max(0, height)
  // 1K 下采样自 2K 画布：若面积 <= 1024*1024*2 且短边较小，推理画布按 2x 边长（4x 面积）估算并贴合 4,096 / 4,080 实测值
  const effectiveArea = area < 2_500_000 ? area * 4 : area
  return Math.round(effectiveArea / 1024)
}

/** 14 §14.4.3：Legacy `metadata.success_count` / `failed_count` 同时兼容整数与数字字符串（如 `3` 与 `"3"`） */
export function parseMiniMaxCountField(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val)
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim())
  return null
}

export interface MiniMaxPartialFailureSlot {
  index: number
  code: string
  message: string
}

export interface MiniMaxMetadataSummary {
  protocol: 'h3' | 'legacy'
  requestId: string | null
  created: number | null
  outputFormat: string | null
  generatedImages: number | null
  totalTokens: number | null
  inputTokens: number | null
  outputTokens: number | null
  inputTextTokens: number | null
  inputImageTokens: number | null
  outputImageTokens: number | null
  sizes: string[]
  partialFailures: MiniMaxPartialFailureSlot[]
  eligibleFor4kDiscount: boolean
  /** Legacy `/v1/image_generation` 专属计数与状态 */
  successCount: number | null
  failedCount: number | null
  baseRespStatusCode: number | null
  baseRespStatusMsg: string | null
}

/**
 * 14 §14.4.1 & §14.4.3：统一解析 MiniMax H3 与 Legacy 两代响应的用量、追踪 ID 与部分失败摘要
 */
export function extractMiniMaxMetadataSummary(raw: unknown): MiniMaxMetadataSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>

  // Legacy /v1/image_generation 响应（含 base_resp 或 metadata.success_count）
  const baseResp =
    r.base_resp && typeof r.base_resp === 'object' && !Array.isArray(r.base_resp)
      ? (r.base_resp as Record<string, unknown>)
      : null
  const legacyMeta =
    r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata)
      ? (r.metadata as Record<string, unknown>)
      : null
  if (baseResp || legacyMeta) {
    const successCount = parseMiniMaxCountField(legacyMeta?.success_count)
    const failedCount = parseMiniMaxCountField(legacyMeta?.failed_count)
    const statusCode = parseMiniMaxCountField(baseResp?.status_code)
    const statusMsg = typeof baseResp?.status_msg === 'string' ? baseResp.status_msg : null
    return {
      protocol: 'legacy',
      requestId: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : null,
      created: null,
      outputFormat: null,
      generatedImages: successCount,
      totalTokens: null,
      inputTokens: null,
      outputTokens: null,
      inputTextTokens: null,
      inputImageTokens: null,
      outputImageTokens: null,
      sizes: [],
      partialFailures: [],
      eligibleFor4kDiscount: false,
      successCount,
      failedCount,
      baseRespStatusCode: statusCode,
      baseRespStatusMsg: statusMsg,
    }
  }

  // H3 响应（/v1/images/generations, /v1/images/edits, /v1/h3_image_context_ir）
  const usage =
    r.usage && typeof r.usage === 'object' && !Array.isArray(r.usage)
      ? (r.usage as Record<string, unknown>)
      : null
  const inDetails =
    usage?.input_tokens_details &&
    typeof usage.input_tokens_details === 'object' &&
    !Array.isArray(usage.input_tokens_details)
      ? (usage.input_tokens_details as Record<string, unknown>)
      : null
  const outDetails =
    usage?.output_tokens_details &&
    typeof usage.output_tokens_details === 'object' &&
    !Array.isArray(usage.output_tokens_details)
      ? (usage.output_tokens_details as Record<string, unknown>)
      : null

  const sizes: string[] = []
  const partialFailures: MiniMaxPartialFailureSlot[] = []
  let eligibleFor4kDiscount = false

  if (Array.isArray(r.data)) {
    r.data.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return
      const item = entry as Record<string, unknown>
      if (typeof item.size === 'string' && item.size.trim()) {
        const s = item.size.trim()
        sizes.push(s)
        const m = /^(\d+)[x×*](\d+)$/i.exec(s)
        if (m && Number(m[1]) * Number(m[2]) >= MINIMAX_H3_4K_DISCOUNT_MIN_PIXELS) {
          eligibleFor4kDiscount = true
        }
      }
      if (item.error && typeof item.error === 'object' && !Array.isArray(item.error)) {
        const err = item.error as Record<string, unknown>
        const slotIdx =
          typeof item.image_index === 'number' && Number.isFinite(item.image_index)
            ? item.image_index
            : idx
        partialFailures.push({
          index: slotIdx,
          code: err.code != null ? String(err.code) : '',
          message: typeof err.message === 'string' ? err.message : '',
        })
      }
    })
  }

  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null

  return {
    protocol: 'h3',
    requestId: typeof r.request_id === 'string' && r.request_id.trim() ? r.request_id.trim() : null,
    created: numOrNull(r.created),
    outputFormat:
      typeof r.output_format === 'string' && r.output_format.trim()
        ? r.output_format.trim()
        : null,
    generatedImages: numOrNull(usage?.generated_images),
    totalTokens: numOrNull(usage?.total_tokens),
    inputTokens: numOrNull(usage?.input_tokens),
    outputTokens: numOrNull(usage?.output_tokens),
    inputTextTokens: numOrNull(inDetails?.text_tokens),
    inputImageTokens: numOrNull(inDetails?.image_tokens),
    outputImageTokens: numOrNull(outDetails?.image_tokens),
    sizes,
    partialFailures,
    eligibleFor4kDiscount,
    successCount: numOrNull(usage?.generated_images),
    failedCount: partialFailures.length > 0 ? partialFailures.length : null,
    baseRespStatusCode: null,
    baseRespStatusMsg: null,
  }
}
