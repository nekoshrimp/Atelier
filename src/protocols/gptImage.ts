export const GIF_MAX_FRAMES = 16
export const GIF_MAX_DURATION_MS = 2000
export const MAX_MARKUP_PIXELS = 16777216

export function clampGifFrames(v: number): number {
  return Math.max(2, Math.min(GIF_MAX_FRAMES, Math.round(v)))
}

export function clampGifDurationMs(v: number): number {
  const clamped = Math.max(20, Math.min(GIF_MAX_DURATION_MS, v))
  return Math.round(clamped / 10) * 10
}

const RESOLUTIONS: Record<string, number> = {
  '512': 512,
  '1k': 1024,
  '2k': 2048,
  '3k': 3072,
  '4k': 4096,
  '8k': 8192,
}
const MIN_PIXELS = 655360
const MAX_PIXELS = 8294400

// 07 §7.3.1：火山方舟 / BytePlus 官方标准像素映射表（区分 5.5/5.0-pro/5.0-flash 与 4.0/4.5/5.0-lite 代际精确像素）
const SEEDREAM_V5_GEN_TABLE: Record<string, Record<string, string>> = {
  '1k': {
    '1:1': '1024x1024',
    '4:3': '1152x864',
    '3:4': '864x1152',
    '16:9': '1424x800',
    '9:16': '800x1424',
    '3:2': '1248x832',
    '2:3': '832x1248',
    '21:9': '1568x672',
    '9:21': '672x1568',
  },
  '1.5k': {
    '1:1': '1536x1536',
    '4:3': '1792x1344',
    '3:4': '1344x1792',
    '16:9': '2048x1152',
    '9:16': '1152x2048',
    '3:2': '1872x1248',
    '2:3': '1248x1872',
    '21:9': '2352x1008',
    '9:21': '1008x2352',
  },
  '2k': {
    '1:1': '2048x2048',
    '4:3': '2368x1776',
    '3:4': '1776x2368',
    '16:9': '2816x1584',
    '9:16': '1584x2816',
    '3:2': '2496x1664',
    '2:3': '1664x2496',
    '21:9': '3136x1344',
    '9:21': '1344x3136',
  },
}

const SEEDREAM_V4_LITE_TABLE: Record<string, Record<string, string>> = {
  '1k': {
    '1:1': '1024x1024',
    '4:3': '1152x864',
    '3:4': '864x1152',
    '16:9': '1280x720',
    '9:16': '720x1280',
    '3:2': '1248x832',
    '2:3': '832x1248',
    '21:9': '1512x648',
    '9:21': '648x1512',
  },
  '2k': {
    '1:1': '2048x2048',
    '4:3': '2304x1728',
    '3:4': '1728x2304',
    '16:9': '2848x1600',
    '9:16': '1600x2848',
    '3:2': '2496x1664',
    '2:3': '1664x2496',
    '21:9': '3136x1344',
    '9:21': '1344x3136',
  },
  '3k': {
    '1:1': '3072x3072',
    '4:3': '3456x2592',
    '3:4': '2592x3456',
    '16:9': '4096x2304',
    '9:16': '2304x4096',
    '3:2': '3744x2496',
    '2:3': '2496x3744',
    '21:9': '4704x2016',
    '9:21': '2016x4704',
  },
  '4k': {
    '1:1': '4096x4096',
    '4:3': '4704x3520',
    '3:4': '3520x4704',
    '16:9': '5504x3040',
    '9:16': '3040x5504',
    '3:2': '4992x3328',
    '2:3': '3328x4992',
    '21:9': '6240x2656',
    '9:21': '2656x6240',
  },
}

export function parseGptImageModel(model = '') {
  const raw = String(model).trim().toLowerCase()
  // 兼容 fal 多段路径如 openai/gpt-image-2.6/sunburst/text-to-image、fal-ai/gpt-image-1/text-to-image
  const normalizedPath = raw
    .replace(/^(?:openai|fal-ai|azure)\//i, '')
    .replace(/\/(?:text-to-image|edit-image|edit|byok)(?:\/|$)/gi, '/')
    .replace(/\/+/g, '-')
    .replace(/^-|-$/g, '')
  const slug = normalizedPath
    .replace(/[\s_]+/g, '-')
    .replace(/^gpt-image-1-5(?=$|[-:@])/, 'gpt-image-1.5')
    .replace(/^gpt-image-2-([56])(?=$|[-:@])/, 'gpt-image-2.$1')

  if (/^chatgpt-image-latest(?=$|[-:@])/.test(slug)) {
    return { major: 1, minor: 5, variant: '', isMini: false, id: 'chatgpt-image-latest' }
  }
  if (/^gpt-5(?:\.\d+)?-image-2(?=$|[-:@])/.test(slug)) {
    return { major: 2, minor: 0, variant: 'gpt54', isMini: false, id: 'gpt-5.4-image-2' }
  }
  if (/^gpt-5(?:\.\d+)?-image(?:-mini)?(?=$|[-:@])/.test(slug)) {
    return {
      major: 1,
      minor: 5,
      variant: slug.includes('-mini') ? 'mini' : '',
      isMini: slug.includes('-mini'),
      id: slug,
    }
  }

  const match =
    /^gpt-image-(1(?:\.(5)|-mini)?|2(?:\.([56])(?:-(sunburst|flare))?)?)(?=$|[-:@])/.exec(slug)
  if (!match) return null
  const major = Number(match[1][0])
  const minor = major === 1 ? Number(match[2] || 0) : Number(match[3] || 0)
  const isMini = major === 1 && match[1].includes('-mini')
  return {
    major,
    minor,
    variant: isMini ? 'mini' : match[4] || '',
    isMini,
    id: match[0],
  }
}

export function isGptImage26(model = ''): boolean {
  const parsed = parseGptImageModel(model)
  return parsed?.major === 2 && parsed.minor === 6
}

/**
 * 识别 Google Gemini Nano Banana 3 全渠道模型 ID：
 * - Google Gemini 原生 / Vertex: `gemini-nano-banana-3`
 * - OpenRouter / Replicate / 中转: `google/gemini-nano-banana-3`, `google/nano-banana-3`
 * - fal.ai: `fal-ai/nano-banana-3`, `fal-ai/nano-banana-3/edit`
 */
export function isNanoBanana3(model = ''): boolean {
  const clean = String(model).trim().toLowerCase()
  return /(?:^|[/_-])(?:nano[-_.]?)?banana[-_.]?3(?=$|[/_.:@-])/i.test(clean)
}

export function hasExtendedGptQuality(model = ''): boolean {
  const parsed = parseGptImageModel(model)
  return parsed?.major === 2 && (parsed.minor === 5 || parsed.minor === 6)
}

/**
 * OpenAI 官方 2026-12 规范：仅 GPT Image 2.6 支持透明涂鸦标注指引层 (`markup`)；
 * GPT Image 1 / 1.5 / 2.0 / 2.5 均只接受传统镂空蒙版 (`mask`)。
 */
export function hasGptMarkupSupport(model = ''): boolean {
  const parsed = parseGptImageModel(model)
  return parsed?.major === 2 && parsed.minor === 6
}

/**
 * `input_fidelity` ("high" | "low") 在 GPT Image 1 / 1.5 / 2.5 / 2.6 中受支持（1-mini 仅限 low）；
 * 仅纯 GPT Image 2 (2.0) 移除该字段并拒绝显式传参。
 */
export function supportsGptInputFidelity(model = ''): boolean {
  const parsed = parseGptImageModel(model)
  if (!parsed) return true
  return parsed.major === 1 || (parsed.major === 2 && (parsed.minor === 5 || parsed.minor === 6))
}

export function hasCustomGptImageSizes(model = ''): boolean {
  return parseGptImageModel(model)?.major === 2
}

export function validCustomGptImageSize(size: string): boolean {
  if (size === 'auto') return true
  if (!/^\d+x\d+$/.test(size || '')) return false
  const [w, h] = size.split('x').map(Number)
  return (
    w > 0 &&
    h > 0 &&
    w % 16 === 0 &&
    h % 16 === 0 &&
    Math.max(w, h) <= 3840 &&
    w * h >= MIN_PIXELS &&
    w * h <= MAX_PIXELS &&
    Math.max(w, h) / Math.min(w, h) <= 3
  )
}

/**
 * 火山方舟 / BytePlus Seedream 系列按 07 §7.3.1 官方代际标准表映射精确 `"宽x高"`：
 * - `v5-gen` (`5.5` / `5.0-pro` / `5.0-flash`): 1K / 1.5K / 2K 精确像素表
 * - `v4-lite` (`4.0` / `4.5` / `5.0-lite`): 1K / 2K / 3K / 4K 精确像素表
 * 表外比例（如 4:5 / 5:4 / 2:1 / 1:2）按目标面积与代际像素区间做 16px 对齐动态计算。
 */
export function computeSeedreamSize(
  ratio: string,
  resolution: string,
  family: 'v4-lite' | 'v5-gen' = 'v4-lite',
): string | null {
  if (!ratio || ratio === 'auto') return null
  const tier = String(resolution || '2k').toLowerCase()
  const table = family === 'v5-gen' ? SEEDREAM_V5_GEN_TABLE : SEEDREAM_V4_LITE_TABLE
  const exact = table[tier]?.[ratio]
  if (exact) return exact

  const [rw, rh] = ratio.split(':').map(Number)
  if (!(rw > 0 && rh > 0)) return null
  const mult =
    tier === '1k' ? 0.5 : tier === '1.5k' ? 0.75 : tier === '3k' ? 1.5 : tier === '4k' ? 2 : 1
  const targetArea = 2048 * 2048 * mult * mult
  const maxArea = family === 'v5-gen' ? 4624220 : 16777216
  const minArea = family === 'v4-lite' && tier !== '1k' ? 3686400 : 921600
  const clampedArea = Math.min(maxArea, Math.max(minArea, targetArea))

  let fw = Math.max(512, Math.round(Math.sqrt(clampedArea * (rw / rh)) / 16) * 16)
  let fh = Math.max(512, Math.round(Math.sqrt(clampedArea * (rh / rw)) / 16) * 16)
  if (fw * fh > maxArea) {
    const shrink = Math.sqrt(maxArea / (fw * fh))
    fw = Math.max(512, Math.floor((fw * shrink) / 16) * 16)
    fh = Math.max(512, Math.floor((fh * shrink) / 16) * 16)
  } else if (fw * fh < minArea) {
    const grow = Math.sqrt(minArea / (fw * fh))
    fw = Math.ceil((fw * grow) / 16) * 16
    fh = Math.ceil((fh * grow) / 16) * 16
  }
  return `${fw}x${fh}`
}

export function computeImageSize(
  ratio: string,
  resolution: string,
  model = '',
  reference: { width?: number | null; height?: number | null } | null = null,
): string | null {
  const tier = String(resolution || '').toLowerCase()
  const base = RESOLUTIONS[tier]
  if (!base) return null
  const custom = hasCustomGptImageSizes(model)

  let aspect: number
  if (!ratio || ratio === 'auto') {
    if (!custom) return null
    if (reference && !(reference.width && reference.height && reference.width > 0 && reference.height > 0)) {
      return null
    }
    aspect = reference?.width && reference?.height ? reference.width / reference.height : 1
  } else {
    const [w, h] = String(ratio).split(':').map(Number)
    if (!(w > 0 && h > 0)) return null
    aspect = w / h
  }

  if (!custom) {
    const align16 = (v: number) => Math.max(64, Math.round(v / 16) * 16)
    const alignedBase = align16(base)
    return aspect >= 1
      ? `${alignedBase}x${align16(alignedBase / aspect)}`
      : `${align16(alignedBase * aspect)}x${alignedBase}`
  }

  aspect = Math.min(3, Math.max(1 / 3, aspect))
  const edge = Math.min(base, 3840)
  let width = aspect >= 1 ? edge : edge * aspect
  let height = aspect >= 1 ? edge / aspect : edge
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
  width = Math.floor((width * scale) / 16) * 16
  height = Math.floor((height * scale) / 16) * 16
  width = Math.min(width, height * 3)
  height = Math.min(height, width * 3)
  if (width * height < MIN_PIXELS) {
    const grow = Math.sqrt(MIN_PIXELS / (width * height))
    width = Math.ceil((width * grow) / 16) * 16
    height = Math.ceil((height * grow) / 16) * 16
  }
  return `${width}x${height}`
}
