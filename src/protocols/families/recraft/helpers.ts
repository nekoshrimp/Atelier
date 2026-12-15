import { tr } from '@/lib/i18n'
import type { OptionItem, PillsControlSpec } from '../../shared'
import type { GenerateContext } from '../../types'

/** 12 §12.3.3：全系通用 14 种 w:h 比例（矢量模型 *_vector 仅支持此列） */
export const RECRAFT_UNIVERSAL_RATIOS = [
  'auto',
  '1:1',
  '2:1',
  '1:2',
  '3:2',
  '2:3',
  '4:3',
  '3:4',
  '5:4',
  '4:5',
  '6:10',
  '14:10',
  '10:14',
  '16:9',
  '9:16',
]

export const RECRAFT_UNIVERSAL_RATIO_SET = new Set(RECRAFT_UNIVERSAL_RATIOS.filter((r) => r !== 'auto'))

/** 12 §12.3.3：1K 光栅模型精确 WxH 像素白名单（recraftv4_1, v4_1_utility, v4_1_flash_v2, v4, v4_styles） */
export const RECRAFT_1K_PIXEL_SIZES = [
  '1024x1024',
  '1536x768',
  '768x1536',
  '1280x832',
  '832x1280',
  '1216x896',
  '896x1216',
  '1152x896',
  '896x1152',
  '832x1344',
  '1280x896',
  '896x1280',
  '1344x768',
  '768x1344',
] as const

/** 12 §12.3.3：2K Pro 光栅模型精确 WxH 像素白名单（v4_1_pro, v4_1_utility_pro, v4_pro, v4_styles_pro） */
export const RECRAFT_2K_PRO_PIXEL_SIZES = [
  '2048x2048',
  '3072x1536',
  '1536x3072',
  '2560x1664',
  '1664x2560',
  '2432x1792',
  '1792x2432',
  '2304x1792',
  '1792x2304',
  '1664x2688',
  '2560x1792',
  '1792x2560',
  '2688x1536',
  '1536x2688',
] as const

/** 12 §12.3.3：V2 / V3 光栅模型精确 WxH 像素白名单（含 OpenAPI 横向 1707x1024） */
export const RECRAFT_V2_V3_PIXEL_SIZES = [
  '1024x1024',
  '2048x1024',
  '1024x2048',
  '1536x1024',
  '1024x1536',
  '1365x1024',
  '1024x1365',
  '1280x1024',
  '1024x1280',
  '1024x1707',
  '1707x1024',
  '1434x1024',
  '1024x1434',
  '1820x1024',
  '1024x1820',
] as const

const RECRAFT_1K_PIXEL_SET = new Set<string>(RECRAFT_1K_PIXEL_SIZES)
const RECRAFT_2K_PRO_PIXEL_SET = new Set<string>(RECRAFT_2K_PRO_PIXEL_SIZES)
const RECRAFT_V2_V3_PIXEL_SET = new Set<string>(RECRAFT_V2_V3_PIXEL_SIZES)

/** 12 §12.3.4：Recraft V3 光栅全部 66 个官方预置风格（1 Raw + 21 Photorealistic + 39 Illustration + 5 Emblem） */
export const RECRAFT_V3_RASTER_STYLE_NAMES = [
  // Raw (1)
  'Recraft V3 Raw',
  // Photorealistic (21)
  'Photorealism',
  'Enterprise',
  'Natural light',
  'Studio photo',
  'HDR',
  'Hard flash',
  'Motion blur',
  'Black & white',
  'Evening light',
  'Faded Nostalgia',
  'Forest life',
  'Mystic Naturalism',
  'Natural Tones',
  'Organic Calm',
  'Real-Life Glow',
  'Retro Realism',
  'Retro Snapshot',
  'Urban Drama',
  'Village Realism',
  'Warm Folk',
  'Product photo',
  // Illustration (39)
  'Illustration',
  'Hand-drawn',
  'Grain',
  'Bold Sketch',
  'Pencil sketch',
  'Retro Pop',
  'Clay',
  'Risograph',
  'Color engraving',
  'Pixel art',
  'Antiquarian',
  'Bold fantasy',
  'Child book',
  'Cover',
  'Crosshatch',
  'Digital engraving',
  'Expressionism',
  'Freehand details',
  'Grain 2.0',
  'Graphic intensity',
  'Hard Comics',
  'Long shadow',
  'Modern Folk',
  'Multicolor',
  'Neon Calm',
  'Noir',
  'Nostalgic pastel',
  'Outline details',
  'Pastel gradient',
  'Pastel sketch',
  'Pop art',
  'Pop renaissance',
  'Street art',
  'Tablet sketch',
  'Urban Glow',
  'Urban sketching',
  'Young adult book',
  'Young adult book 2',
  'Seamless Digital',
  // Emblem (5)
  'Prestige Emblem',
  'Pop Graphic',
  'Stamp',
  'Punk Graphic',
  'Vintage Emblem',
] as const

/** 12 §12.3.4：Recraft V3 Vector 全部 23 个官方预置风格 */
export const RECRAFT_V3_VECTOR_STYLE_NAMES = [
  'Vector art',
  'Line art',
  'Linocut',
  'Color blobs',
  'Engraving',
  'Bold stroke',
  'Chemistry',
  'Colored stencil',
  'Cosmics',
  'Cutout',
  'Depressive',
  'Editorial',
  'Emotional flat',
  'Marker outline',
  'Mosaic',
  'Naivector',
  'Roundish flat',
  'Segmented Colors',
  'Sharp contrast',
  'Thin',
  'Vector Photo',
  'Vivid shapes',
  'Seamless Vector',
] as const

/** 12 §12.3.4：Recraft V2 光栅全部 27 个官方预置风格（9 Photorealistic + 18 Illustration） */
export const RECRAFT_V2_RASTER_STYLE_NAMES = [
  // Photorealistic (9)
  'Photorealism',
  'Enterprise',
  'Natural light',
  'Studio photo',
  'HDR',
  'Hard flash',
  'Motion blur',
  'Black & white',
  'Product photo',
  // Illustration (18)
  'Illustration',
  '3D render',
  'Glow',
  'Watercolor',
  'Hand-drawn',
  'Kawaii',
  'Grain',
  'Bold Sketch',
  'Pencil sketch',
  'Retro Pop',
  'Clay',
  'Risograph',
  'Psychedelic',
  'Seamless Digital',
  'Color engraving',
  'Pixel art',
  "80's",
  'Voxel art',
] as const

/** 12 §12.3.4：Recraft V2 Vector 全部 21 个官方预置风格（10 Vector + 11 Icon，Icon 仅 V2 Vector 支持） */
export const RECRAFT_V2_VECTOR_STYLE_NAMES = [
  // Vector (10)
  'Vector art',
  'Line art',
  'Linocut',
  'Cartoon',
  'Flat 2.0',
  'Color blobs',
  'Vector Kawaii',
  'Doodle Line art',
  'Seamless Vector',
  'Engraving',
  // Icon (11, V2 Vector exclusive)
  'Icon',
  'Outline',
  'Pictogram',
  'Colored outline',
  'Doodle',
  'Colored shape',
  'Gradient outline',
  'Offset doodle',
  'Gradient shape',
  'Broken line',
  'Offset fill',
] as const

export const RECRAFT_V3_RASTER_STYLES: OptionItem[] = [
  { value: '', label: tr('默认 (Recraft V3 Raw)', 'Default (Recraft V3 Raw)') },
  ...RECRAFT_V3_RASTER_STYLE_NAMES.map((s) => ({ value: s, label: s })),
]

export const RECRAFT_V3_VECTOR_STYLES: OptionItem[] = [
  { value: '', label: tr('默认 (Vector art)', 'Default (Vector art)') },
  ...RECRAFT_V3_VECTOR_STYLE_NAMES.map((s) => ({ value: s, label: s })),
]

export const RECRAFT_V2_RASTER_STYLES: OptionItem[] = [
  { value: '', label: tr('默认 (Photorealism)', 'Default (Photorealism)') },
  ...RECRAFT_V2_RASTER_STYLE_NAMES.map((s) => ({ value: s, label: s })),
]

export const RECRAFT_V2_VECTOR_STYLES: OptionItem[] = [
  { value: '', label: tr('默认 (Vector art)', 'Default (Vector art)') },
  ...RECRAFT_V2_VECTOR_STYLE_NAMES.map((s) => ({ value: s, label: s })),
]

const RECRAFT_V3_RASTER_STYLE_SET = new Set<string>(RECRAFT_V3_RASTER_STYLE_NAMES)
const RECRAFT_V3_VECTOR_STYLE_SET = new Set<string>(RECRAFT_V3_VECTOR_STYLE_NAMES)
const RECRAFT_V2_RASTER_STYLE_SET = new Set<string>(RECRAFT_V2_RASTER_STYLE_NAMES)
const RECRAFT_V2_VECTOR_STYLE_SET = new Set<string>(RECRAFT_V2_VECTOR_STYLE_NAMES)

/** 12 §12.2.1：全部 21 个官方主模型 + 11 个 _raster 别名（共 32 个 TransformModel）及历史退役别名映射 */
export const RECRAFT_CANONICAL_MODELS: Record<string, string> = {
  recraftv4_1_flash_v2: 'recraftv4_1_flash_v2',
  recraftv4_1_flash_v2_raster: 'recraftv4_1_flash_v2',
  recraftv4_1_flash: 'recraftv4_1_flash_v2',
  recraftv4_1_flash_raster: 'recraftv4_1_flash_v2',
  recraftv4_1: 'recraftv4_1',
  recraftv4_1_raster: 'recraftv4_1',
  recraftv4_1_vector: 'recraftv4_1_vector',
  recraftv4_1_pro: 'recraftv4_1_pro',
  recraftv4_1_pro_raster: 'recraftv4_1_pro',
  recraftv4_1_pro_vector: 'recraftv4_1_pro_vector',
  recraftv4_1_utility: 'recraftv4_1_utility',
  recraftv4_1_utility_raster: 'recraftv4_1_utility',
  recraftv4_1_utility_vector: 'recraftv4_1_utility_vector',
  recraftv4_1_utility_pro: 'recraftv4_1_utility_pro',
  recraftv4_1_utility_pro_raster: 'recraftv4_1_utility_pro',
  recraftv4_1_utility_pro_vector: 'recraftv4_1_utility_pro_vector',
  recraftv4_styles: 'recraftv4_styles',
  recraftv4_styles_raster: 'recraftv4_styles',
  recraftv4_styles_vector: 'recraftv4_styles_vector',
  recraftv4_styles_pro: 'recraftv4_styles_pro',
  recraftv4_styles_pro_raster: 'recraftv4_styles_pro',
  recraftv4_styles_pro_vector: 'recraftv4_styles_pro_vector',
  recraftv4: 'recraftv4',
  recraftv4_raster: 'recraftv4',
  recraftv4_vector: 'recraftv4_vector',
  recraftv4_pro: 'recraftv4_pro',
  recraftv4_pro_raster: 'recraftv4_pro',
  recraftv4_pro_vector: 'recraftv4_pro_vector',
  recraftv3: 'recraftv3',
  recraftv3_raster: 'recraftv3',
  recraftv3_vector: 'recraftv3_vector',
  recraftv3_svg: 'recraftv3_vector',
  recraftv2: 'recraftv2',
  recraftv2_raster: 'recraftv2',
  recraftv2_vector: 'recraftv2_vector',
  recraftv2_svg: 'recraftv2_vector',
  recraft20b: 'recraftv2',
  recraft20b_vector: 'recraftv2_vector',
  recraft20b_svg: 'recraftv2_vector',
}

export function normalizeRecraftNativeModel(rawModel: string): string {
  const cleaned = rawModel
    .trim()
    .toLowerCase()
    .replace(/^fal-ai\//, '')
    .replace(/^recraft(?:-ai)?\//, '')
  const direct = cleaned.replace(/[\s.-]+/g, '_').replace(/^recraft_v/, 'recraftv')
  if (RECRAFT_CANONICAL_MODELS[direct]) {
    return RECRAFT_CANONICAL_MODELS[direct]
  }
  // 兼容多段路径（如 `fal-ai/recraft/v4.1/pro/text-to-image`、`fal-ai/recraft/v4.1/text-to-vector`）
  const verMatch = cleaned.match(/(?:^|[-_./])v?(4\.1|4|3|2)(?=$|[-_./])/)
  if (verMatch) {
    const ver = verMatch[1].replace('.', '_')
    const isVector = /vector|svg/.test(cleaned)
    const isPro = /(?:^|[-_./])pro(?=$|[-_./])/.test(cleaned)
    const isFlashV2 = /flash(?:[-_./]?v?2)?(?=$|[-_./])/.test(cleaned)
    const isStyles = /(?:^|[-_./])styles?(?=$|[-_./])/.test(cleaned)
    const isUtility = /utility/.test(cleaned)
    let candidate = `recraftv${ver}`
    if (ver === '4_1' && isFlashV2) candidate = 'recraftv4_1_flash_v2'
    else if (ver === '4' && isStyles) candidate = `recraftv4_styles${isPro ? '_pro' : ''}${isVector ? '_vector' : ''}`
    else if (ver === '4_1' && isUtility) candidate = `recraftv4_1_utility${isPro ? '_pro' : ''}${isVector ? '_vector' : ''}`
    else candidate = `recraftv${ver}${isPro ? '_pro' : ''}${isVector ? '_vector' : ''}`
    if (RECRAFT_CANONICAL_MODELS[candidate]) {
      return RECRAFT_CANONICAL_MODELS[candidate]
    }
  }
  return rawModel.trim().replace(/^recraft(?:-ai)?\//i, '')
}

export interface RecraftTierInfo {
  isV4: boolean
  isV41: boolean
  isV3: boolean
  isV2: boolean
  isPro: boolean
  isUtility: boolean
  isVector: boolean
  isFlashV2: boolean
  isStylesSeries: boolean
  promptMaxLength: number
  supportsStyleIdAndRefs: boolean
  supportsPresetStyle: boolean
  supportsNegativePrompt: boolean
  supportsImageToImage: boolean
  supportsInpaint: boolean
  /** 12 §12.2.2：仅 V3 支持 outpaint / replaceBackground / generateBackground / inpaint */
  supportsV3EditEndpoints: boolean
  /** 12 §12.2.2：仅 V3 支持 text_layout 与 controls.artistic_level / controls.no_text */
  supportsTextLayout: boolean
  supportsArtisticControls: boolean
}

export function classifyRecraftModel(wireModel: string): RecraftTierInfo {
  const lower = wireModel.toLowerCase()
  const isV4 = /^recraftv4/.test(lower)
  const isV41 = /^recraftv4_1/.test(lower)
  const isV3 = /^recraftv3/.test(lower)
  const isV2 = /^recraftv2/.test(lower)
  const isPro = /(?:^|_)pro(?:$|_)/.test(lower)
  const isUtility = lower.includes('utility')
  const isVector = lower.includes('vector') || lower.endsWith('svg')
  const isFlashV2 = lower.includes('flash')
  const isStylesSeries = lower.includes('v4_styles')
  return {
    isV4,
    isV41,
    isV3,
    isV2,
    isPro,
    isUtility,
    isVector,
    isFlashV2,
    isStylesSeries,
    promptMaxLength: isV4 ? 10000 : 1000,
    supportsStyleIdAndRefs: !isFlashV2,
    supportsPresetStyle: isV2 || isV3,
    supportsNegativePrompt: isV2 || isV3,
    supportsImageToImage: (isV3 || isV4) && !isFlashV2 && !isStylesSeries,
    supportsInpaint: isV3,
    supportsV3EditEndpoints: isV3,
    supportsTextLayout: isV3,
    supportsArtisticControls: isV3,
  }
}

/** 12 §12.3.3：返回对应光栅模型档位合法的精确 WxH 像素白名单（矢量模型返回空数组） */
export function getAllowedRecraftPixelSizes(wireModel: string): readonly string[] {
  const tier = classifyRecraftModel(wireModel)
  if (tier.isVector) return []
  if (tier.isV2 || tier.isV3) return RECRAFT_V2_V3_PIXEL_SIZES
  if (tier.isPro) return RECRAFT_2K_PRO_PIXEL_SIZES
  return RECRAFT_1K_PIXEL_SIZES
}

/** 12 §12.3.3：校验传入 `size` 是否符合模型所属档位（14 种 w:h 通用比例或模型专属精确 WxH 表） */
export function validateRecraftSizeForModel(
  rawSize: string,
  wireModel: string,
): { ok: boolean; normalized: string; reason?: string } {
  const clean = rawSize.trim()
  if (!clean) return { ok: true, normalized: '' }
  const tier = classifyRecraftModel(wireModel)

  if (/^\d+\s*:\s*\d+$/.test(clean)) {
    const normalized = clean.replace(/\s+/g, '')
    if (!RECRAFT_UNIVERSAL_RATIO_SET.has(normalized)) {
      return {
        ok: false,
        normalized,
        reason: tr(
          `Recraft 不支持宽高比 ${normalized}，仅支持官方 14 种比例：${[...RECRAFT_UNIVERSAL_RATIO_SET].join(', ')}`,
          `Recraft does not support ratio ${normalized}. Supported ratios: ${[...RECRAFT_UNIVERSAL_RATIO_SET].join(', ')}`,
        ),
      }
    }
    return { ok: true, normalized }
  }

  if (/^\d+\s*[x×]\s*\d+$/i.test(clean)) {
    const normalized = clean.toLowerCase().replace(/\s*[x×]\s*/i, 'x')
    if (tier.isVector) {
      return {
        ok: false,
        normalized,
        reason: tr(
          'Recraft 矢量模型（*_vector）的 size 仅支持 w:h 比例字符串（如 16:9），不支持 WxH 像素尺寸',
          'Recraft vector models (*_vector) only accept w:h aspect ratio strings for size, not WxH pixels.',
        ),
      }
    }
    const allowedSet =
      tier.isV2 || tier.isV3
        ? RECRAFT_V2_V3_PIXEL_SET
        : tier.isPro
          ? RECRAFT_2K_PRO_PIXEL_SET
          : RECRAFT_1K_PIXEL_SET
    if (!allowedSet.has(normalized)) {
      const tierLabel = tier.isV2 || tier.isV3 ? 'V2/V3' : tier.isPro ? '2K Pro' : '1K'
      const sample = [...allowedSet].slice(0, 6).join(', ')
      return {
        ok: false,
        normalized,
        reason: tr(
          `Recraft ${wireModel}（${tierLabel} 档位）不支持精确尺寸 ${normalized}（跨档位传值会报 400），请改用 w:h 比例或 ${tierLabel} 专属像素（如 ${sample}…）`,
          `Recraft ${wireModel} (${tierLabel} tier) rejects pixel size ${normalized} (HTTP 400). Use a w:h ratio or an exact ${tierLabel} size (e.g. ${sample}…).`,
        ),
      }
    }
    return { ok: true, normalized }
  }

  return {
    ok: false,
    normalized: clean,
    reason: tr(
      `Recraft size 格式无效「${clean}」，请填写 w:h 比例（如 16:9）或档位精确 WxH 像素（如 1024x1024 / 2048x2048）`,
      `Invalid Recraft size "${clean}". Use a w:h ratio (e.g. 16:9) or exact tier WxH pixels.`,
    ),
  }
}

/** 12 §12.3.4：判断预置 style 是否属于指定 V2/V3 模型（仅在已知集合内检测跨代误传，如 Icon 仅限 V2 Vector） */
export function getRecraftPresetStyleSet(wireModel: string): Set<string> | null {
  const tier = classifyRecraftModel(wireModel)
  if (!tier.supportsPresetStyle) return null
  if (tier.isV2) return tier.isVector ? RECRAFT_V2_VECTOR_STYLE_SET : RECRAFT_V2_RASTER_STYLE_SET
  return tier.isVector ? RECRAFT_V3_VECTOR_STYLE_SET : RECRAFT_V3_RASTER_STYLE_SET
}

export interface RecraftColorEntry {
  rgb: [number, number, number]
  weight?: number
  std?: number[]
}

function parseHexColorToken(token: string): {
  rgb: [number, number, number]
  weight?: number
  invalidWeight?: boolean
} | null {
  const trimmed = token.trim()
  if (!trimmed) return null
  const [colorPart, weightPart] = trimmed.split(/[:@]/)
  const hex = (colorPart || '').trim().replace(/^#/, '')
  let rgb: [number, number, number] | null = null
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    rgb = [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ]
  } else if (/^[0-9a-f]{6}$/i.test(hex)) {
    rgb = [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ]
  }
  if (!rgb) return null
  if (weightPart !== undefined && weightPart.trim() !== '') {
    const w = Number(weightPart.trim())
    if (!Number.isFinite(w) || w < 0 || w > 1) {
      return { rgb, invalidWeight: true }
    }
    return { rgb, weight: w }
  }
  return { rgb }
}

/** 12 §12.3.5：校验 controls.colors 调色板数组（最多 10 项；weight 要么全设要么全不设，且总和 ≤ 1.0） */
export function validateRecraftColorPalette(colors: RecraftColorEntry[]): {
  ok: boolean
  reason?: string
} {
  if (colors.length > 10) {
    return {
      ok: false,
      reason: tr(
        `Recraft controls.colors 最多支持 10 项颜色（当前 ${colors.length} 项）`,
        `Recraft controls.colors supports at most 10 colors (got ${colors.length}).`,
      ),
    }
  }
  let withWeight = 0
  let weightSum = 0
  for (const item of colors) {
    if (
      !Array.isArray(item.rgb) ||
      item.rgb.length !== 3 ||
      item.rgb.some((c) => !Number.isInteger(c) || c < 0 || c > 255)
    ) {
      return {
        ok: false,
        reason: tr(
          'Recraft 颜色 rgb 必须是 0–255 整数三元组 [R, G, B]',
          'Recraft color rgb must be a 3-integer tuple [R, G, B] in 0–255.',
        ),
      }
    }
    if (item.weight !== undefined) {
      if (!Number.isFinite(item.weight) || item.weight < 0 || item.weight > 1) {
        return {
          ok: false,
          reason: tr(
            `Recraft 颜色权重 weight 必须在 0.0–1.0 之间（收到 ${item.weight}）`,
            `Recraft color weight must be within 0.0–1.0 (got ${item.weight}).`,
          ),
        }
      }
      withWeight += 1
      weightSum += item.weight
    }
  }
  if (withWeight > 0 && withWeight < colors.length) {
    return {
      ok: false,
      reason: tr(
        'Recraft controls.colors 的 weight 要么全部颜色都设置、要么全都不设置（不可仅部分色值带权重）',
        'Recraft controls.colors weights must be set on either ALL colors or NONE of them.',
      ),
    }
  }
  if (withWeight > 0 && weightSum > 1 + 1e-6) {
    return {
      ok: false,
      reason: tr(
        `Recraft controls.colors 权重总和不可超过 1.0（当前总和 ${Number(weightSum.toFixed(4))}）`,
        `Recraft controls.colors weight sum must be <= 1.0 (got ${Number(weightSum.toFixed(4))}).`,
      ),
    }
  }
  return { ok: true }
}

export function buildRecraftControls(
  params: GenerateContext['params'],
  opts?: { isV3?: boolean; strict?: boolean },
): Record<string, unknown> | null {
  const controls: Record<string, unknown> = {}
  if (params.paletteColors?.trim()) {
    const parsedTokens = params.paletteColors
      .split(/[,;\s]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map(parseHexColorToken)
      .filter((x): x is NonNullable<ReturnType<typeof parseHexColorToken>> => !!x)

    if (opts?.strict) {
      if (parsedTokens.some((t) => t.invalidWeight)) {
        throw new Error(
          tr(
            'Recraft 品牌色板权重格式错误：请使用 #RRGGBB:0.5 格式且权重在 0.0–1.0 之间',
            'Invalid Recraft palette weight: use #RRGGBB:0.5 with weight in 0.0–1.0.',
          ),
        )
      }
      if (parsedTokens.length > 10) {
        throw new Error(
          tr(
            `Recraft controls.colors 最多支持 10 项颜色（当前输入 ${parsedTokens.length} 项）`,
            `Recraft controls.colors allows at most 10 colors (got ${parsedTokens.length}).`,
          ),
        )
      }
    }

    const colors: RecraftColorEntry[] = parsedTokens
      .slice(0, 10)
      .map((t) => (t.weight !== undefined ? { rgb: t.rgb, weight: t.weight } : { rgb: t.rgb }))

    if (colors.length > 0) {
      if (opts?.strict) {
        const check = validateRecraftColorPalette(colors)
        if (!check.ok) throw new Error(check.reason)
      }
      controls.colors = colors
    }
  }
  if (params.bgColor?.trim()) {
    const bg = parseHexColorToken(params.bgColor)
    if (bg) controls.background_color = { rgb: bg.rgb }
  }
  if (opts?.isV3) {
    if (params.recraftArtisticLevel != null) {
      const level = Math.round(Number(params.recraftArtisticLevel))
      if (Number.isFinite(level)) {
        if (opts.strict && (level < 0 || level > 5)) {
          throw new Error(
            tr(
              `Recraft V3 controls.artistic_level 必须为 0–5 整数（当前 ${params.recraftArtisticLevel}）`,
              `Recraft V3 controls.artistic_level must be an integer 0–5 (got ${params.recraftArtisticLevel}).`,
            ),
          )
        }
        controls.artistic_level = Math.max(0, Math.min(5, level))
      }
    }
    if (typeof params.recraftNoText === 'boolean') {
      controls.no_text = params.recraftNoText
    }
  }
  return Object.keys(controls).length > 0 ? controls : null
}

/**
 * 12 §12.3.5：Recraft V3 `text_layout` 官方精确允许字符集（单字/单词，严禁含空格与小写拉丁字母 a–z）
 * 标点数字：`! " # $ % & ' ( ) * + , - . / 0-9 : ; < > ? @ _ { }`
 * 拉丁大写：`A-Z`、`Ø Đ Ħ Ł Ŋ Ŧ`、`ß ẞ`
 * 希腊/西里尔部分大写：`Α Β Ε Ζ Η Ι Κ Μ Ν Ο Ρ Τ Υ Χ`、`І`、`А В Е К М Н О Р С Т У Х`
 */
const RECRAFT_TEXT_LAYOUT_ALLOWED_CHARS = new Set<string>([
  ...'!"#$%&\'()*+,-./0123456789:;<=>?@_{}',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ...'ØĐĦŁŊŦßẞ',
  ...'ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ',
  'І',
  ...'АВЕКМНОРСТУХ',
])

export interface RecraftTextLayoutItem {
  text: string
  bbox: [[number, number], [number, number], [number, number], [number, number]]
}

/**
 * 12 §12.3.5：解析并严格校验 Recraft V3 `text_layout`（拦截空格、小写 a-z、非法字符与非 4 顶点 bbox）
 */
export function parseRecraftTextLayout(
  raw: string | unknown,
): { ok: boolean; items?: RecraftTextLayoutItem[]; reason?: string } {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return { ok: true, items: [] }
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return {
        ok: false,
        reason: tr(
          'Recraft V3 text_layout 必须是合法 JSON 数组，例如 [{"text":"RECRAFT","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]',
          'Recraft V3 text_layout must be a valid JSON array, e.g. [{"text":"RECRAFT","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]',
        ),
      }
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return {
      ok: false,
      reason: tr(
        'Recraft V3 text_layout 必须是非空数组',
        'Recraft V3 text_layout must be a non-empty array.',
      ),
    }
  }

  const out: RecraftTextLayoutItem[] = []
  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i] as Record<string, unknown> | null | undefined
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return {
        ok: false,
        reason: tr(
          `text_layout[${i}] 必须是包含 text 与 bbox 的对象`,
          `text_layout[${i}] must be an object with text and bbox.`,
        ),
      }
    }
    const text = typeof entry.text === 'string' ? entry.text : ''
    if (!text) {
      return {
        ok: false,
        reason: tr(
          `text_layout[${i}].text 不能为空`,
          `text_layout[${i}].text must be a non-empty string.`,
        ),
      }
    }
    if (/\s/.test(text)) {
      return {
        ok: false,
        reason: tr(
          `text_layout[${i}].text（「${text}」）严禁包含空格，多词请拆分为多个 text_layout 项`,
          `text_layout[${i}].text ("${text}") must be a single word without spaces; split multiple words into separate items.`,
        ),
      }
    }
    if (/[a-z]/.test(text)) {
      return {
        ok: false,
        reason: tr(
          `text_layout[${i}].text（「${text}」）严禁包含小写拉丁字母 a–z，请改为全大写（如 "${text.toUpperCase()}"）`,
          `text_layout[${i}].text ("${text}") must not contain lowercase a–z; use uppercase (e.g. "${text.toUpperCase()}").`,
        ),
      }
    }
    for (const ch of text) {
      if (!RECRAFT_TEXT_LAYOUT_ALLOWED_CHARS.has(ch)) {
        return {
          ok: false,
          reason: tr(
            `text_layout[${i}].text 含官方字符集外的字符「${ch}」（仅支持大写拉丁、数字标点及指定希腊/西里尔大写字符）`,
            `text_layout[${i}].text contains unsupported character "${ch}" outside Recraft's allowed uppercase/symbol set.`,
          ),
        }
      }
    }

    const bbox = entry.bbox
    if (!Array.isArray(bbox) || bbox.length !== 4) {
      return {
        ok: false,
        reason: tr(
          `text_layout[${i}].bbox 必须是严格 4 个顶点的二维坐标数组 [[x1,y1],[x2,y2],[x3,y3],[x4,y4]]`,
          `text_layout[${i}].bbox must have exactly 4 [x, y] vertices.`,
        ),
      }
    }
    const pts: [number, number][] = []
    for (let p = 0; p < 4; p++) {
      const pt = bbox[p]
      if (
        !Array.isArray(pt) ||
        pt.length !== 2 ||
        typeof pt[0] !== 'number' ||
        typeof pt[1] !== 'number' ||
        !Number.isFinite(pt[0]) ||
        !Number.isFinite(pt[1])
      ) {
        return {
          ok: false,
          reason: tr(
            `text_layout[${i}].bbox[${p}] 必须是有效的数值二元组 [x, y]`,
            `text_layout[${i}].bbox[${p}] must be a finite [x, y] numeric pair.`,
          ),
        }
      }
      pts.push([pt[0], pt[1]])
    }
    out.push({
      text,
      bbox: pts as [[number, number], [number, number], [number, number], [number, number]],
    })
  }
  return { ok: true, items: out }
}

/**
 * 12 §12.3.6 ③：解析 Recraft V3 outpaint 四边扩展像素 "left,right,top,bottom"（uint32，0–4096）
 */
export function parseRecraftOutpaintExpand(raw?: string): {
  ok: boolean
  values?: { expand_left: number; expand_right: number; expand_top: number; expand_bottom: number }
  reason?: string
} {
  const trimmed = (raw || '').trim()
  if (!trimmed) return { ok: true }
  const parts = trimmed.split(/[,;\s]+/).filter(Boolean)
  if (parts.length !== 4) {
    return {
      ok: false,
      reason: tr(
        'outpaint 扩边像素需填写 4 个非负整数：left,right,top,bottom（如 256,256,0,0）',
        'Outpaint expand requires 4 non-negative integers: left,right,top,bottom (e.g. 256,256,0,0).',
      ),
    }
  }
  const nums = parts.map((p) => Number(p))
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 4096)) {
    return {
      ok: false,
      reason: tr(
        'outpaint 每边扩展像素 expand_* 必须为 0–4096 之间的整数',
        'Each outpaint expand_* value must be an integer in 0–4096.',
      ),
    }
  }
  return {
    ok: true,
    values: {
      expand_left: nums[0],
      expand_right: nums[1],
      expand_top: nums[2],
      expand_bottom: nums[3],
    },
  }
}

export function resolveRecraftRasterImageFormat(
  outputFormat: string | undefined,
  isVector: boolean,
): 'webp' | 'png' | null {
  if (isVector || !outputFormat) return null
  const fmt = outputFormat.toLowerCase()
  if (fmt === 'webp' || fmt === 'png') return fmt
  return null
}

export function getRecraftRasterFormats(): OptionItem[] {
  return [
    { value: '', label: tr('默认 (WebP)', 'Default (WebP)') },
    { value: 'webp', label: 'WebP' },
    { value: 'png', label: 'PNG' },
  ]
}

/** 12 §12.3.2 & §12.4.3：Recraft 专属 response_format（支持 url / b64_json / 低延迟 multipart） */
export function makeRecraftResponseFormatControl(): PillsControlSpec {
  return {
    kind: 'pills',
    key: 'responseFormat',
    label: tr('回包格式 (response_format)', 'Response Format'),
    options: [
      { value: '', label: tr('默认 (URL · 24h)', 'Default (URL · 24h)') },
      { value: 'b64_json', label: tr('b64_json 内联 (防外链过期/ZDR)', 'b64_json Inline') },
      { value: 'multipart', label: tr('multipart 低延迟二进制流', 'multipart Binary Stream') },
      { value: 'url', label: tr('URL 外链', 'URL') },
    ],
  }
}

export interface RecraftMetadataSummary {
  responseType: 'generate' | 'process' | 'style' | 'prompt_enhance' | 'user' | 'unknown'
  created: number | null
  credits: number | null
  /** $1 USD = 1,000 API units */
  costUsd: number | null
  styleId: string | null
  imageIds: string[]
}

/**
 * 12 §12.4.1 & §12.4.2：提取 Recraft 响应元数据（created、credits、美元折算、条件返回 style_id 与 image_id 列表）
 */
export function extractRecraftMetadataSummary(raw: unknown): RecraftMetadataSummary {
  const empty: RecraftMetadataSummary = {
    responseType: 'unknown',
    created: null,
    credits: null,
    costUsd: null,
    styleId: null,
    imageIds: [],
  }
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object' || Array.isArray(r)) return empty

  const created = typeof r.created === 'number' && Number.isFinite(r.created) ? r.created : null
  const credits = typeof r.credits === 'number' && Number.isFinite(r.credits) ? r.credits : null
  const costUsd = credits != null ? Number((credits / 1000).toFixed(4)) : null
  const styleId = typeof r.style_id === 'string' && r.style_id.trim() ? r.style_id.trim() : null
  const imageIds: string[] = []

  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      if (typeof item?.image_id === 'string' && item.image_id.trim()) {
        imageIds.push(item.image_id.trim())
      }
    }
    return { responseType: 'generate', created, credits, costUsd, styleId, imageIds }
  }
  if (r.image && typeof r.image === 'object' && !Array.isArray(r.image)) {
    const img = r.image as Record<string, unknown>
    if (typeof img.image_id === 'string' && img.image_id.trim()) {
      imageIds.push(img.image_id.trim())
    }
    return { responseType: 'process', created, credits, costUsd, styleId, imageIds }
  }
  if (typeof r.enhanced_prompt === 'string') {
    return { responseType: 'prompt_enhance', created, credits: null, costUsd: null, styleId: null, imageIds }
  }
  if (typeof r.id === 'string' && typeof r.style === 'string' && typeof r.creation_time === 'string') {
    return { responseType: 'style', created, credits, costUsd, styleId: r.id, imageIds }
  }
  if (typeof r.id === 'string' && credits != null) {
    return { responseType: 'user', created, credits, costUsd, styleId: null, imageIds }
  }
  return { responseType: 'unknown', created, credits, costUsd, styleId, imageIds }
}
