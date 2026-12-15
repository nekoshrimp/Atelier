import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  getVolcengineRegion,
  isVolcengineArkUrl,
  isVolcengineCodingUrl,
  isVolcenginePlanUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import { computeSeedreamSize } from '../../gptImage'
import { ApiError, blobToBase64, requestJson } from '../../http'
import { seedreamHooks } from '../../hooks/seedream'
import {
  buildAdapterResult,
  mergeExtraOptions,
  overlayExtraOntoBody,
} from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import { extractSeedreamMetadataSummary } from './helpers'

const SEEDREAM_ALLOWED_REF_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'image/gif',
  'image/heic',
  'image/heif',
])

const SEEDREAM_DECOMPOSE_REF_MIMES = new Set(['image/png', 'image/jpeg'])
const SEEDREAM_MAX_REF_BYTES = 30 * 1024 * 1024
const SEEDREAM_MAX_REF_PIXELS = 36_000_000
const SEEDREAM_DECOMPOSE_MIN_PIXELS = 262_144 // 512 × 512
const SEEDREAM_SAFETY_ID_MAX_LEN = 64

function normalizeSeedreamImageMime(rawMime: string): string {
  const clean = String(rawMime || 'image/png')
    .trim()
    .toLowerCase()
    .split(';')[0]
    .trim()
  if (clean === 'image/jpg') return 'image/jpeg'
  if (clean === 'image/tif') return 'image/tiff'
  return clean || 'image/png'
}

/**
 * 07 §7.3.1：Seedream 5.0-pro / 5.0-flash / 5.5 交互式编辑 `[0, 999]` 横纵归一化坐标换算（带边缘防越界 clamp）。
 */

export interface SeedreamExecutionCaps {
  /** 'adaptive' = SeedEdit 3.0; 'fixed' = Seedream 3.0 T2I; 'dynamic' = 4.x/5.x */
  sizingMode: 'adaptive' | 'fixed' | 'dynamic'
  /** 07 §7.3.1 官方像素映射表代系 */
  sizeFamily?: 'v5-gen' | 'v4-lite'
  /** 允许的档位预设（如 ['1K', '1.5K', '2K'] / ['2K', '3K', '4K'] / ['2K', '4K'] / ['1K', '2K', '4K']） */
  allowedTierSizes?: string[]
  /** 常规自定义 WxH 总像素面积上下限 */
  minCustomPixels?: number
  maxCustomPixels?: number
  requireSingleRef?: boolean
  allowRefImages: boolean
  maxRefs: number
  allowOutputFormat: boolean
  /**
   * 07 §7.3.5：
   * - 'full': Seedream 5.5（auto / opaque / transparent，T2I 与 1–10 图全支持）
   * - 'opaque-transparent-single-png': Seedream 5.0-pro / 5.0-flash（仅 opaque / transparent，透明底仅限单张 RGBA PNG 输入）
   * - 'none': 5.0-lite / 4.x / 3.x 不支持 background
   */
  backgroundMode: 'none' | 'opaque-transparent-single-png' | 'full'
  allowOptimizePrompt: 'none' | 'standard-only' | 'standard-and-fast'
  allowWebSearchTool: boolean
  allowSequential: boolean
  allowLayerDecomposition: boolean
  /** 07 §7.3.5：仅 Seedream 5.5 支持 layer_decomposition_options（5.0-pro/flash 严禁传该对象） */
  allowLayerDecompositionOptions?: boolean
  maxDecomposeLayers?: number
  allowTextRecognition?: boolean
  allowSafetyIdentifier?: boolean
  allowStream: boolean
  allowSeed: boolean
  allowGuidanceScale: boolean
}

export async function executeIsolatedSeedream(
  ctx: GenerateContext,
  caps: SeedreamExecutionCaps,
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const isDecompose = caps.allowLayerDecomposition && params.imageTask === 'LAYER_DECOMPOSITION'
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []

  // 07 §7.1.1 & §7.1.2：端点、地域、Agent Plan 订阅路径与生命周期前置护栏
  if (isVolcengineCodingUrl(url) || isVolcengineCodingUrl(provider.baseURL)) {
    throw new ApiError(
      'configuration',
      tr(
        '火山方舟 / BytePlus 纯代码套餐路径 /api/coding/v3 不支持任何生图模型（会报 404 UnsupportedModel），请改用 Agent Plan 订阅路径 /api/plan/v3 或按量付费路径 /api/v3',
        'Volcengine Ark / BytePlus /api/coding/v3 does not support any image generation model (404 UnsupportedModel). Use /api/plan/v3 (Agent Plan) or /api/v3 (Pay-As-You-Go).',
      ),
    )
  }
  if (/\/images\/edits\/?$/i.test(url)) {
    throw new ApiError(
      'configuration',
      tr(
        '火山方舟 / BytePlus 无 /images/edits 端点（会报 404 PathNotFound）：图生图、多图融合、局部编辑与图层拆解均统一通过 POST /api/v3/images/generations（或 /api/plan/v3/images/generations）传 image 字段提交',
        'Volcengine Ark / BytePlus has no /images/edits endpoint (404 PathNotFound). All editing and decomposition requests must use POST /api/v3/images/generations (or /api/plan/v3/images/generations) with the image field.',
      ),
    )
  }
  const region = getVolcengineRegion(url)
  if (region === 'eu-west-1') {
    throw new ApiError(
      'configuration',
      tr(
        'BytePlus 欧洲区（ark.eu-west.bytepluses.com）的 seedream-5-0-lite-260128 已于 2026-09-10 停服，当前 eu-west-1 无任何现役生图模型，海外生图请统一改用亚太柔佛端点 https://ark.ap-southeast.bytepluses.com/api/v3',
        'BytePlus EU (ark.eu-west.bytepluses.com) has no active image generation models after seedream-5-0-lite-260128 was retired on 2026-09-10. Use https://ark.ap-southeast.bytepluses.com/api/v3 instead.',
      ),
    )
  }
  if (isVolcenginePlanUrl(url) && /-\d{6,8}$/.test(model.trim())) {
    throw new ApiError(
      'configuration',
      tr(
        `Agent Plan 订阅端点 /api/plan/v3 仅支持无日期后缀订阅别名（如 doubao-seedream-5.5 / dola-seedream-5.5），传入带日期快照 ID「${model}」会报 404 UnsupportedModel`,
        `Agent Plan endpoint /api/plan/v3 only accepts dateless aliases (e.g. doubao-seedream-5.5 / dola-seedream-5.5). Dated snapshot "${model}" returns 404 UnsupportedModel.`,
      ),
    )
  }

  // 非阻塞 EOS 与海内外命名提醒（仅在官方域名上提示，不中断存量自定义反代或迁移审计）
  if (isVolcengineArkUrl(url)) {
    const cleanModelLower = model.trim().toLowerCase()
    if (/seededit[-_.]?3/i.test(cleanModelLower)) {
      warnings.push(
        tr(
          '提示：SeedEdit 3.0 已于 2026-01-22（海外）/ 2026-03-31（国内）正式下线 EOS，建议迁往 Seedream 5.5 / 5.0-pro / 5.0-flash',
          'Notice: SeedEdit 3.0 reached EOS on 2026-01-22 (intl) / 2026-03-31 (CN). Migrate to Seedream 5.5 / 5.0-pro / 5.0-flash.',
        ),
      )
    } else if (/seedream[-_./]?v?3/i.test(cleanModelLower)) {
      warnings.push(
        tr(
          '提示：Seedream 3.0 T2I 已于 2026-05-11（国内）/ 2026-05-13（海外）正式下线 EOS，建议迁往 Seedream 5.5 / 5.0-pro / 5.0-flash',
          'Notice: Seedream 3.0 T2I reached EOS on 2026-05-11 (CN) / 2026-05-13 (intl). Migrate to Seedream 5.5 / 5.0-pro / 5.0-flash.',
        ),
      )
    } else if (region === 'cn-beijing') {
      if (
        /seedream.*5[-_.]?0(?:[-_.]?lite)?(?:-260128)?$/i.test(cleanModelLower) &&
        !/(?:pro|flash)/i.test(cleanModelLower)
      ) {
        warnings.push(
          tr(
            '提示：国内火山方舟已于 2026-11-24 关停 Seedream 5.0 Lite（组图/流式国内请迁往 doubao-seedream-4-0-260415；联网搜索仅海外 BytePlus ap-southeast-1 现役支持 seedream-5-0-260128）',
            'Notice: Seedream 5.0 Lite reached EOS in CN on 2026-11-24 (use doubao-seedream-4-0-260415 in CN for storyboard/streaming, or BytePlus ap-southeast-1 seedream-5-0-260128 for web_search).',
          ),
        )
      } else if (/seedream.*4[-_.]?5/i.test(cleanModelLower)) {
        warnings.push(
          tr(
            '提示：国内火山方舟已于 2026-11-24 关停 Seedream 4.5，国内组图/流式请迁往 doubao-seedream-4-0-260415，或改用海外 BytePlus seedream-4-5-251128',
            'Notice: Seedream 4.5 reached EOS in CN on 2026-11-24. Use doubao-seedream-4-0-260415 in CN or seedream-4-5-251128 on BytePlus.',
          ),
        )
      } else if (/seedream[-_.]?4[-_.]?0[-_.]250828/i.test(cleanModelLower)) {
        warnings.push(
          tr(
            '提示：国内旧版 doubao-seedream-4-0-250828 已于 2026-11-24 下线，国内现役型号为 doubao-seedream-4-0-260415',
            'Notice: CN doubao-seedream-4-0-250828 reached EOS on 2026-11-24; use doubao-seedream-4-0-260415.',
          ),
        )
      }
      if (/^(?:dola|bytedance)-/i.test(cleanModelLower)) {
        warnings.push(
          tr(
            '提示：中国大陆火山方舟使用 doubao-seedream-* 前缀，dola-* / bytedance-* 为海外 BytePlus 前缀',
            'Notice: China Volcengine Ark uses doubao-seedream-* model IDs; dola-* / bytedance-* are BytePlus international IDs.',
          ),
        )
      }
    } else if (region === 'ap-southeast-1' && /^doubao-/i.test(cleanModelLower)) {
      warnings.push(
        tr(
          '提示：海外 BytePlus 5.0-pro/flash/5.5 使用 dola-seedream-* 前缀，4.0/4.5/5.0-lite 使用 seedream-* 前缀（不含 doubao-）',
          'Notice: BytePlus uses dola-seedream-* (5.0-pro/flash/5.5) and seedream-* (4.0/4.5/5.0-lite), not doubao-*.',
        ),
      )
    }
  }

  // 参考图张数、格式、文件大小与像素范围校验（07 §7.3.1）
  if (!caps.allowRefImages && refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        'Seedream 3.0 T2I 仅支持纯文生图，改图请改用 Seedream 5.5 / 5.0-pro / 5.0-flash / 4.0',
        'Seedream 3.0 T2I is text-to-image only. Use Seedream 5.5 / 5.0-pro / 5.0-flash / 4.0 for editing.',
      ),
    )
  }
  if ((caps.requireSingleRef || isDecompose) && refImages.length !== 1) {
    throw new ApiError(
      'reference',
      isDecompose
        ? tr(
            'Seedream 图层拆解 (layer_decomposition) 必须且仅能传入 1 张待拆解参考底图',
            'Seedream layer_decomposition requires exactly 1 input reference image',
          )
        : tr(
            'SeedEdit 3.0 必须且仅能传入 1 张待编辑参考底图',
            'SeedEdit 3.0 requires exactly 1 input reference image',
          ),
    )
  }
  if (refImages.length > caps.maxRefs) {
    throw new ApiError(
      'reference',
      tr(
        `该 Seedream 模型单次最多支持传入 ${caps.maxRefs} 张参考图`,
        `This Seedream model accepts at most ${caps.maxRefs} reference images per request`,
      ),
    )
  }

  const normalizedRefMimes: string[] = []
  for (let i = 0; i < refImages.length; i++) {
    const img = refImages[i]
    const mime = normalizeSeedreamImageMime(img.blob.type || img.mime)
    normalizedRefMimes.push(mime)

    if (isDecompose && !SEEDREAM_DECOMPOSE_REF_MIMES.has(mime)) {
      throw new ApiError(
        'reference',
        tr(
          `Seedream 图层拆解仅支持 PNG 或 JPEG 参考底图，当前格式为 ${mime}`,
          `Seedream layer_decomposition only accepts PNG or JPEG input images (got ${mime}).`,
        ),
      )
    }
    if (!isDecompose && !SEEDREAM_ALLOWED_REF_MIMES.has(mime)) {
      throw new ApiError(
        'reference',
        tr(
          `Seedream 参考图仅支持 jpeg / png / webp / bmp / tiff / gif / heic / heif 格式，第 ${i + 1} 张为 ${mime}`,
          `Seedream reference images support jpeg/png/webp/bmp/tiff/gif/heic/heif only (image #${i + 1} is ${mime}).`,
        ),
      )
    }
    if (img.blob.size > SEEDREAM_MAX_REF_BYTES) {
      throw new ApiError(
        'reference',
        tr(
          `Seedream 单张参考图大小不能超过 30 MB（第 ${i + 1} 张为 ${(img.blob.size / 1024 / 1024).toFixed(1)} MB）`,
          `Seedream reference image #${i + 1} exceeds the 30 MB limit (${(img.blob.size / 1024 / 1024).toFixed(1)} MB).`,
        ),
      )
    }
    if (img.width && img.height && img.width > 0 && img.height > 0) {
      const area = img.width * img.height
      const aspect = Math.max(img.width, img.height) / Math.min(img.width, img.height)
      if (aspect > 16) {
        throw new ApiError(
          'reference',
          tr(
            `Seedream 参考图宽高比须在 [1/16, 16] 内（第 ${i + 1} 张为 ${img.width}×${img.height}）`,
            `Seedream reference image #${i + 1} aspect ratio must be within [1/16, 16] (${img.width}x${img.height}).`,
          ),
        )
      }
      if (isDecompose) {
        if (area < SEEDREAM_DECOMPOSE_MIN_PIXELS || area > SEEDREAM_MAX_REF_PIXELS) {
          throw new ApiError(
            'reference',
            tr(
              `Seedream 图层拆解输入图总像素须在 [262,144 (512×512), 36,000,000 (6000×6000)] 内，当前为 ${img.width}×${img.height} (${area.toLocaleString()} px)`,
              `Seedream layer_decomposition input pixels must be within [262,144, 36,000,000] (got ${img.width}x${img.height}).`,
            ),
          )
        }
      } else {
        // 07 §7.3.1：同时满足单边 > 14 (即 >= 15) 且总像素 [225, 36,000,000] 以兼容服务端双侧校验
        if (img.width < 15 || img.height < 15 || area < 225 || area > SEEDREAM_MAX_REF_PIXELS) {
          throw new ApiError(
            'reference',
            tr(
              `Seedream 参考图单边须 ≥ 15 px 且总像素在 [225, 36,000,000] 内（第 ${i + 1} 张为 ${img.width}×${img.height}）`,
              `Seedream reference image #${i + 1} must be >= 15px per edge and within [225, 36,000,000] total pixels (${img.width}x${img.height}).`,
            ),
          )
        }
      }
    }
  }

  const extra = mergeExtraOptions(ctx)

  // 07 §7.3.5：background 规则与 layer_decomposition 强互斥
  let effectiveBackground = ''
  if (isDecompose) {
    if (params.background) {
      warnings.push(
        tr(
          '图层拆解 (layer_decomposition=true) 严禁传入 background 参数，已自动省略以防触发 400 报错',
          'layer_decomposition=true forbids the background parameter; omitted automatically to avoid 400 error.',
        ),
      )
    }
  } else if (caps.backgroundMode === 'full' && params.background) {
    if (['auto', 'opaque', 'transparent'].includes(params.background)) {
      effectiveBackground = params.background
    }
  } else if (caps.backgroundMode === 'opaque-transparent-single-png' && params.background) {
    if (params.background === 'auto') {
      warnings.push(
        tr(
          'Seedream 5.0 Pro / Flash 不支持 background="auto"（仅 5.5 支持），已省略该字段',
          'Seedream 5.0 Pro / Flash does not support background="auto" (5.5 only); omitted.',
        ),
      )
    } else if (params.background === 'opaque' || params.background === 'transparent') {
      if (params.background === 'transparent') {
        if (refImages.length !== 1 || normalizedRefMimes[0] !== 'image/png') {
          throw new ApiError(
            'reference',
            tr(
              'Seedream 5.0 Pro / Flash 开启 background="transparent" 仅支持单张带 Alpha 透明通道的 PNG 参考图输入（纯文生图、多图或非 PNG 均会报错；全场景原生透明底请使用 Seedream 5.5）',
              'Seedream 5.0 Pro / Flash background="transparent" requires exactly 1 RGBA PNG reference image (use Seedream 5.5 for T2I or multi-image RGBA).',
            ),
          )
        }
      }
      effectiveBackground = params.background
    }
  }

  let effectiveFormat = caps.allowOutputFormat ? params.outputFormat || '' : ''
  if (effectiveBackground === 'transparent' && (!effectiveFormat || effectiveFormat === 'jpeg')) {
    effectiveFormat = 'png'
  }
  if (effectiveFormat && effectiveFormat !== 'png' && effectiveFormat !== 'jpeg') {
    effectiveFormat = 'png'
  }

  // 07 §7.3.1：火山方舟 /api/v3/images/generations 严禁传 `n`，且拆层省略 prompt 时执行自动全拆
  const trimmedPrompt = prompt.trim()
  const body: Record<string, unknown> = {
    model,
    ...(trimmedPrompt || !isDecompose ? { prompt: trimmedPrompt || prompt } : {}),
  }

  // 07 §7.3.1 & §7.3.5：size 档位与自定义像素面积/比例严格校验
  const sizeFamily = caps.sizeFamily || 'v4-lite'
  if (caps.sizingMode === 'adaptive') {
    body.size = 'adaptive'
  } else if (isDecompose) {
    const rawCustomSize = params.size?.trim() || ''
    if (rawCustomSize) {
      if (/^auto$/i.test(rawCustomSize)) {
        body.size = 'auto'
      } else if (/^(?:1k|1\.5k|2k)$/i.test(rawCustomSize)) {
        body.size = rawCustomSize.toUpperCase()
      } else {
        throw new ApiError(
          'configuration',
          tr(
            `Seedream 图层拆解的 size 仅支持枚举 "auto" / "1K" / "1.5K" / "2K"，不支持自定义像素 "${rawCustomSize}"`,
            `Seedream layer_decomposition size only supports "auto" / "1K" / "1.5K" / "2K", not custom "${rawCustomSize}".`,
          ),
        )
      }
    } else if (params.resolution) {
      const resLower = params.resolution.trim().toLowerCase()
      if (resLower === 'auto') body.size = 'auto'
      else if (['1k', '1.5k', '2k'].includes(resLower)) body.size = resLower.toUpperCase()
      else body.size = 'auto'
    } else {
      body.size = 'auto'
    }
    if (params.ratio && params.ratio !== 'auto') {
      warnings.push(
        tr(
          `图层拆解仅支持档位预设（已发送 size="${String(body.size)}"），无法按宽高比 ${params.ratio} 换算自定义像素`,
          `Layer decomposition only supports size presets (sent size="${String(body.size)}"); aspect ratio ${params.ratio} pixel conversion was skipped.`,
        ),
      )
    }
  } else if (params.size?.trim()) {
    const rawSize = params.size.trim()
    const tierMatch = /^(1k|1\.5k|2k|3k|4k)$/i.exec(rawSize)
    const wxhMatch = /^(\d+)\s*[xX×*]\s*(\d+)$/.exec(rawSize)
    if (tierMatch) {
      const upperTier = tierMatch[1].toUpperCase()
      if (caps.allowedTierSizes && !caps.allowedTierSizes.includes(upperTier)) {
        throw new ApiError(
          'configuration',
          tr(
            `当前 Seedream 模型不支持档位 "${upperTier}"（仅支持 ${caps.allowedTierSizes.join(' / ')}）`,
            `This Seedream model does not support tier "${upperTier}" (allowed: ${caps.allowedTierSizes.join(' / ')}).`,
          ),
        )
      }
      body.size = upperTier
    } else if (wxhMatch) {
      const w = Number(wxhMatch[1])
      const h = Number(wxhMatch[2])
      if (caps.sizingMode === 'fixed') {
        if (w < 512 || w > 2048 || h < 512 || h > 2048) {
          throw new ApiError(
            'configuration',
            tr(
              `Seedream 3.0 T2I 自定义单边宽高均须在 [512, 2048] 内，当前为 ${w}x${h}`,
              `Seedream 3.0 T2I custom width and height must each be in [512, 2048] (got ${w}x${h}).`,
            ),
          )
        }
      } else {
        const area = w * h
        const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h))
        if (aspect > 16) {
          throw new ApiError(
            'configuration',
            tr(
              `Seedream 输出尺寸宽高比须在 [1/16, 16] 内，当前为 ${w}x${h}`,
              `Seedream output aspect ratio must be within [1/16, 16] (got ${w}x${h}).`,
            ),
          )
        }
        if (
          (caps.minCustomPixels != null && area < caps.minCustomPixels) ||
          (caps.maxCustomPixels != null && area > caps.maxCustomPixels)
        ) {
          throw new ApiError(
            'configuration',
            tr(
              `当前 Seedream 模型自定义尺寸总像素须在 [${(caps.minCustomPixels ?? 0).toLocaleString()}, ${(caps.maxCustomPixels ?? 0).toLocaleString()}] 内，${w}x${h} (${area.toLocaleString()} px) 会触发 400`,
              `Custom size ${w}x${h} (${area.toLocaleString()} px) is outside this Seedream model's allowed pixel range [${(caps.minCustomPixels ?? 0).toLocaleString()}, ${(caps.maxCustomPixels ?? 0).toLocaleString()}].`,
            ),
          )
        }
      }
      body.size = `${w}x${h}`
    } else {
      body.size = rawSize
    }
  } else if (caps.sizingMode === 'fixed') {
    body.size = '1024x1024'
  } else if (params.ratio && params.ratio !== 'auto') {
    const sdSize = computeSeedreamSize(params.ratio, params.resolution || '2k', sizeFamily)
    if (sdSize) body.size = sdSize
  } else if (params.resolution) {
    const upperTier = params.resolution.trim().toUpperCase()
    if (caps.allowedTierSizes && !caps.allowedTierSizes.includes(upperTier)) {
      throw new ApiError(
        'configuration',
        tr(
          `当前 Seedream 模型不支持档位 "${upperTier}"（仅支持 ${caps.allowedTierSizes.join(' / ')}）`,
          `This Seedream model does not support tier "${upperTier}" (allowed: ${caps.allowedTierSizes.join(' / ')}).`,
        ),
      )
    }
    body.size = upperTier
  }

  if (effectiveFormat) body.output_format = effectiveFormat
  if (params.responseFormat) body.response_format = params.responseFormat
  if (effectiveBackground) body.background = effectiveBackground
  if (params.watermark != null) body.watermark = params.watermark
  if (caps.allowSafetyIdentifier && params.safetyIdentifier?.trim()) {
    const sid = params.safetyIdentifier.trim()
    if (sid.length > SEEDREAM_SAFETY_ID_MAX_LEN) {
      throw new ApiError(
        'configuration',
        tr(
          `火山方舟 / BytePlus safety_identifier 长度不得超过 ${SEEDREAM_SAFETY_ID_MAX_LEN} 个字符（当前 ${sid.length} 字符）`,
          `Volcengine Ark / BytePlus safety_identifier must be <= ${SEEDREAM_SAFETY_ID_MAX_LEN} characters (got ${sid.length}).`,
        ),
      )
    }
    body.safety_identifier = sid
  }
  if (caps.allowGuidanceScale && params.guidanceScale != null) {
    body.guidance_scale = Math.max(1, Math.min(10, params.guidanceScale))
  }
  if (caps.allowOptimizePrompt !== 'none' && params.optimizePromptMode) {
    const mode =
      caps.allowOptimizePrompt === 'standard-only' && params.optimizePromptMode === 'fast'
        ? 'standard'
        : params.optimizePromptMode
    body.optimize_prompt_options = { mode }
  }
  if (isDecompose) {
    body.layer_decomposition = true
    // 07 §7.3.5：仅 Seedream 5.5 支持 layer_decomposition_options（5.0-pro / 5.0-flash 传入会报 400）
    if (caps.allowLayerDecompositionOptions) {
      const decompOpts: Record<string, unknown> = {}
      if (params.maxImages != null) {
        const cap = caps.maxDecomposeLayers || 100
        const clampedMax = Math.max(2, Math.min(cap, Math.round(params.maxImages)))
        decompOpts.max_images = clampedMax
        if (clampedMax > 50) {
          warnings.push(
            tr(
              `Seedream 5.5 自 2026-12-05 起默认限流为 50 IPM，图层拆解按 max_images=${clampedMax} 全额预扣；若账户未提额至 ≥100 IPM 将触发 429 ModelAccountIpmRateLimitExceeded`,
              `Seedream 5.5 defaults to 50 IPM (pre-deducting max_images=${clampedMax}); accounts without an IPM quota increase >=100 will hit 429.`,
            ),
          )
        }
      }
      if (caps.allowTextRecognition && params.textRecognition != null) {
        decompOpts.text_recognition = params.textRecognition
      }
      if (Object.keys(decompOpts).length > 0) {
        body.layer_decomposition_options = decompOpts
      }
    }
  } else if (caps.allowSequential && params.sequentialMode) {
    body.sequential_image_generation = params.sequentialMode
    if (params.sequentialMode === 'auto' && params.maxImages != null) {
      const maxAllowed = Math.max(1, 15 - refImages.length)
      const requested = Math.max(1, Math.round(params.maxImages))
      const clamped = Math.min(maxAllowed, requested)
      if (clamped < requested) {
        warnings.push(
          tr(
            `Seedream 组图需满足「参考图(${refImages.length}) + 出图张数 ≤ 15」，已自动收束 max_images 为 ${clamped}`,
            `Seedream requires refImages(${refImages.length}) + max_images <= 15; clamped max_images to ${clamped}.`,
          ),
        )
      }
      body.sequential_image_generation_options = { max_images: clamped }
    }
  }
  if (caps.allowStream && !isDecompose && params.streamOutput === true) {
    body.stream = true
  }
  // 07 §7.3.2：seed 仅 3.0 历史系列支持，取值 [-1, 2147483647]；4.x/5.x 传 seed 报 400
  if (caps.allowSeed && params.seed != null) {
    body.seed = Math.max(-1, Math.min(2147483647, Math.round(params.seed)))
  }

  const mergedTools = (() => {
    if (!(caps.allowWebSearchTool && params.groundingSearch === true)) return null
    const extraTools = Array.isArray(extra.tools) ? extra.tools : []
    const hasWebSearch = extraTools.some(
      (t) => t && typeof t === 'object' && (t as Record<string, unknown>).type === 'web_search',
    )
    return hasWebSearch ? extraTools : [...extraTools, { type: 'web_search' }]
  })()
  if (mergedTools) {
    body.tools = mergedTools
  }

  // 07 §7.3.1：Base64 Data URI 中 <IMAGE_FORMAT> 必须全部小写字母（防 InvalidImageURL.InvalidFormat）
  if (refImages.length > 0) {
    const urls = await Promise.all(
      refImages.map(async (img, idx) => {
        const b64 = await blobToBase64(img.blob)
        return `data:${normalizedRefMimes[idx]};base64,${b64}`
      }),
    )
    body.image = urls.length === 1 ? urls[0] : urls
  }

  overlayExtraOntoBody(body, extra, mergedTools ? ['tools'] : [])

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: isDecompose
      ? Math.max(provider.requestTimeoutMs, 300000)
      : provider.requestTimeoutMs,
    hooks: seedreamHooks,
  })
  const result = buildAdapterResult(raw, effectiveFormat, warnings, { hooks: seedreamHooks })

  // 07 §7.4.1 & §7.4.2：统一处理非流式 data[].error 与流式 partial_errors / 顶层 error
  const meta = extractSeedreamMetadataSummary(raw)
  const rawObj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  const topErr =
    rawObj?.error && typeof rawObj.error === 'object' && !Array.isArray(rawObj.error)
      ? (rawObj.error as Record<string, unknown>)
      : null

  if (result.images.length === 0 && (topErr || (meta && meta.partialErrors.length > 0))) {
    const firstErr = topErr || meta!.partialErrors[0]
    const code = typeof firstErr.code === 'string' ? firstErr.code : 'SeedreamError'
    const message = typeof firstErr.message === 'string' ? firstErr.message : ''
    throw new ApiError(
      'api',
      tr(
        `火山方舟 / BytePlus 生成失败（${code}）${message ? `：${message.slice(0, 240)}` : ''}`,
        `Volcengine Ark / BytePlus generation failed (${code})${message ? `: ${message.slice(0, 240)}` : ''}`,
      ),
      JSON.stringify(raw).slice(0, 1600),
    )
  }

  if (meta && meta.partialErrors.length > 0) {
    const hasInternalAbort = meta.partialErrors.some((e) => e.isInternalServiceError)
    const codes = [...new Set(meta.partialErrors.map((e) => e.code).filter(Boolean))].join(', ')
    result.warnings = [
      ...(result.warnings || []),
      hasInternalAbort
        ? tr(
            `组图生成中触发服务端内部异常（${codes || 'InternalServiceError'}），后续子图已终止（已保留 ${result.images.length} 张成功图）`,
            `Storyboard generation stopped due to ${codes || 'InternalServiceError'} (${result.images.length} successful image(s) preserved).`,
          )
        : tr(
            `组图返回中存在 ${meta.partialErrors.length} 张子图失败${codes ? `（${codes}）` : ''}，已保留其余 ${result.images.length} 张成功图`,
            `${meta.partialErrors.length} storyboard frame(s) failed${codes ? ` (${codes})` : ''}; ${result.images.length} successful frame(s) preserved.`,
          ),
    ]
  }
  return result
}

