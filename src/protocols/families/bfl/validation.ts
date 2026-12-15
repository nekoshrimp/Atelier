import { tr } from '@/lib/i18n'
import {
  isBflEuUrl,
  isBflLegacyDirectHostUrl,
  isBflNonExistentHostUrl,
  isBflUsUrl,
  normalizedApiBase,
} from '../../endpoints'
import { ApiError } from '../../http'
import { isPlainObject } from '../../shared'
import type { RefImageInput } from '../../types'

export const BFL_1MP_PX = 1_048_576
export const BFL_2MP_PX = 2_097_152
export const BFL_4MP_PX = 4_194_304
export const BFL_16MP_PX = 16_777_216
export const BFL_20MP_PX = 20_971_520
export const BFL_FLUX3_MAX_AREA_PX = 16_822_272
export const BFL_FLUX31_MIN_AREA_PX = 250_000
export const BFL_MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const BFL_UINT32_MAX = 4_294_967_295
export const BFL_DEFAULT_VTO_PROMPT =
  'The person of image 1, maintaining exactly their face and pose, wearing the garments of image 2.'

// 09 §9.4.2 & §9.4.3：严格采用「进行中白名单」判定，禁止使用黑名单导致 Moderated/Task not found 死循环
export const BFL_IN_PROGRESS_STATUSES = new Set(['pending', 'reasoning', 'generating', 'processing'])

// 09 §9.3：开启 additionalProperties: false 的 4 个严格图像端点顶层字段白名单
export const FLUX31_ALLOWED_KEYS = new Set([
  'prompt',
  'images',
  'mask',
  'aspect_ratio',
  'resolution',
  'width',
  'height',
  'mode',
  'grounding',
  'bounding_boxes',
  'output_format',
  'safety_tolerance',
  'version',
  'webhook_url',
  'webhook_secret',
  'user',
])
export const FLUX31_BBOX_ALLOWED_KEYS = new Set(['id', 'desc', 'bbox', 'from', 'src_bbox', 'tgt_bbox'])
export const FLUX3_ALLOWED_KEYS = new Set([
  'prompt',
  'images',
  'aspect_ratio',
  'resolution',
  'width',
  'height',
  'grounding',
  'safety_tolerance',
  'version',
  'user',
])
export const FLUX3_KLEIN_ALLOWED_KEYS = new Set([
  'prompt',
  'images',
  'aspect_ratio',
  'resolution',
  'width',
  'height',
  'seed',
  'steps',
  'output_format',
  'safety_tolerance',
  'user',
])
export const FLUX_OUTPAINTING_ALLOWED_KEYS = new Set([
  'input_image',
  'width',
  'height',
  'reference_offset_x',
  'reference_offset_y',
  'auto_crop',
  'mode',
  'prompt',
  'disable_pup',
  'output_format',
  'safety_tolerance',
  'user',
])

export const FLUX3_KLEIN_VALID_RESOLUTIONS = new Set(['768sq', '1k', '1.5k', '2k', '4k'])


export function computeBflDimensions(
  ratio: string,
  resolution: string,
  maxPixels: number,
  align: 16 | 32 = 16,
  minDim = 256,
  maxDim = 4096,
): { width: number; height: number } | null {
  if (!ratio || ratio === 'auto') return null
  const [rw, rh] = ratio.split(':').map(Number)
  if (!(rw > 0 && rh > 0)) return null
  const tier = resolution.toLowerCase()
  const targetArea =
    tier === '4k'
      ? Math.min(maxPixels, 8_294_400)
      : tier === '2k'
        ? Math.min(maxPixels, 4_000_000)
        : BFL_1MP_PX
  const aspect = rw / rh
  const rawW = Math.sqrt(targetArea * aspect)
  const rawH = Math.sqrt(targetArea / aspect)
  const snap = (v: number) => Math.max(minDim, Math.min(maxDim, Math.round(v / align) * align))
  let width = snap(rawW)
  let height = snap(rawH)
  if (width * height > maxPixels) {
    const s = Math.sqrt(maxPixels / (width * height))
    width = Math.max(minDim, Math.floor((width * s) / align) * align)
    height = Math.max(minDim, Math.floor((height * s) / align) * align)
  }
  return { width, height }
}

export function normalizeFlux31Resolution(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const lower = trimmed.toLowerCase()
  const mpMatch = /^(1|2|4|8|12|16)mp$/i.exec(trimmed)
  if (mpMatch) return `${mpMatch[1]}MP`
  if (
    ['auto', '1k', '2k', '4k', 'hd', 'fhd', 'qhd', 'uhd', 'match_first_image'].includes(lower)
  ) {
    return lower
  }
  return trimmed
}

export function formatBflModerationDetails(polled: Record<string, unknown>): string {
  if (!isPlainObject(polled.details)) return ''
  const reasons =
    polled.details['Moderation Reasons'] ??
    polled.details.moderation_reasons ??
    polled.details.reasons
  if (Array.isArray(reasons) && reasons.length > 0) {
    return ` [${reasons.map((r) => String(r)).join(', ')}]`
  }
  return ''
}

export function isBflOfficialHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === 'bfl.ai' || h.endsWith('.bfl.ai') || h === 'bfl.ml' || h.endsWith('.bfl.ml')
}

export function rewriteBflProxyUrl(targetUrl: string, providerBaseUrl: string): string {
  try {
    const base = new URL(normalizedApiBase(providerBaseUrl, 'bfl'))
    const target = new URL(targetUrl, base)
    if (target.hostname.toLowerCase() === base.hostname.toLowerCase()) return target.toString()
    // 官方直连（含非浏览器环境）必须保留 BFL 分配的区域主机（如 api.us.bfl.ai / api.eu.bfl.ai）
    if (isBflOfficialHost(base.hostname)) return target.toString()
    // 用户走自建反代时，若反代原样透传了 *.bfl.ai / *.bfl.ml 的 polling_url，自动改写回反代 origin + path 防止第二步轮询撞 CORS
    if (isBflOfficialHost(target.hostname)) {
      const cleanBasePath = base.pathname.replace(/\/+$/, '')
      const suffix = cleanBasePath
        ? target.pathname.replace(/^\/v1(?=\/|$)/i, '')
        : target.pathname
      return `${base.origin}${cleanBasePath}${suffix}${target.search}`
    }
    return target.toString()
  } catch {
    return targetUrl
  }
}

export function normalizeBflModelSlug(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/^(?:v1|black-forest-labs|blackforestlabs|bfl)\//i, '')
}

export function isHttpUrl(val: unknown): boolean {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim())
}

/**
 * 09 §9.4.5 #3：将 Data URI 或含换行符的 Base64 归一化为纯 ASCII Base64 字符串，
 * 在 FLUX.1 / 1.1 全系及 Outpainting fast 模式下兼容无差别提交。
 */
export function stripDataUriToPureBase64(val: string): string {
  const trimmed = val.trim()
  const stripped = /^data:[^;,]+;base64,/i.test(trimmed)
    ? trimmed.replace(/^data:[^;,]+;base64,/i, '')
    : trimmed
  return stripped.replace(/\s+/g, '')
}

export function parseOutpaintOffset(raw?: string): { x: number | null; y: number | null } {
  const trimmed = (raw || '').trim()
  if (!trimmed) return { x: null, y: null }
  const parts = trimmed.split(/[\s,;:]+/).filter(Boolean)
  if (parts.length !== 2) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX Outpainting 偏移量格式无效：请填写两个整数（允许负值），例如 "128,0" 或 "-64,32"',
        'Invalid FLUX Outpainting offset format: enter two integers (negatives allowed), e.g. "128,0" or "-64,32".',
      ),
    )
  }
  const x = Number(parts[0])
  const y = Number(parts[1])
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX Outpainting 偏移量 reference_offset_x / reference_offset_y 必须为整数',
        'FLUX Outpainting reference_offset_x / reference_offset_y must be integers.',
      ),
    )
  }
  return { x, y }
}

export function parseExpandPadding(raw?: string): {
  top?: number
  right?: number
  bottom?: number
  left?: number
} {
  const trimmed = (raw || '').trim()
  if (!trimmed) return {}
  if (/=|:/.test(trimmed)) {
    const out: { top?: number; right?: number; bottom?: number; left?: number } = {}
    for (const seg of trimmed.split(/[,\s;]+/).filter(Boolean)) {
      const m = /^(top|bottom|left|right)\s*[:=]\s*(-?\d+)$/i.exec(seg)
      if (!m) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX.1 Expand 扩边参数无法解析：「${seg}」，示例：top=256,bottom=256 或 0,256,0,256`,
            `Invalid FLUX.1 Expand padding segment "${seg}". Example: top=256,bottom=256 or 0,256,0,256.`,
          ),
        )
      }
      const key = m[1].toLowerCase() as 'top' | 'bottom' | 'left' | 'right'
      const val = Number(m[2])
      if (!Number.isInteger(val) || val < 0 || val > 2048) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX.1 Expand 的 ${key} 必须在 0–2048 整数像素范围内`,
            `FLUX.1 Expand "${key}" must be an integer between 0 and 2048.`,
          ),
        )
      }
      out[key] = val
    }
    return out
  }
  const nums = trimmed.split(/[\s,;]+/).filter(Boolean).map(Number)
  if (
    !(nums.length === 1 || nums.length === 2 || nums.length === 4) ||
    nums.some((n) => !Number.isInteger(n) || n < 0 || n > 2048)
  ) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX.1 Expand 扩边像素格式无效：支持单值 "256"（四边同扩）、"上下,左右" 或 "上,右,下,左"（每项 0–2048 整数）',
        'Invalid FLUX.1 Expand padding: enter 1 value ("256"), 2 values ("v,h"), or 4 values ("top,right,bottom,left"), each 0–2048 integer.',
      ),
    )
  }
  if (nums.length === 1) return { top: nums[0], right: nums[0], bottom: nums[0], left: nums[0] }
  if (nums.length === 2) return { top: nums[0], right: nums[1], bottom: nums[0], left: nums[1] }
  return { top: nums[0], right: nums[1], bottom: nums[2], left: nums[3] }
}

/**
 * 09 §9.3.1：严格校验 FLUX 3.1 Image 的 Flux31BoundingBox[] 结构（1–32 对象、0.0–1.0 浮点坐标、from="target" 禁传 src_bbox）
 */
export function validateFlux31BoundingBoxes(rawBoxes: unknown, isEditMode: boolean): unknown[] {
  if (!Array.isArray(rawBoxes)) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX 3.1 bounding_boxes 必须是 JSON 对象数组（1–32 个元素）',
        'FLUX 3.1 bounding_boxes must be an array of 1–32 objects.',
      ),
    )
  }
  if (rawBoxes.length < 1 || rawBoxes.length > 32) {
    throw new ApiError(
      'configuration',
      tr(
        `FLUX 3.1 bounding_boxes 数量必须在 1–32 之间（当前 ${rawBoxes.length} 个）`,
        `FLUX 3.1 bounding_boxes must contain 1–32 items (got ${rawBoxes.length}).`,
      ),
    )
  }
  const validateNormBox = (box: unknown, fieldName: string, idx: number) => {
    if (!Array.isArray(box) || box.length !== 4 || box.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} 必须为 4 元归一化浮点数组 [y_min, x_min, y_max, x_max]`,
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} must be a 4-number array [y_min, x_min, y_max, x_max].`,
        ),
      )
    }
    const [yMin, xMin, yMax, xMax] = box as number[]
    if (yMin < 0 || xMin < 0 || yMax > 1 || xMax > 1 || yMin > 1 || xMin > 1 || yMax < 0 || xMax < 0) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} 坐标必须在 0.0–1.0 归一化范围内（注意 FLUX 3.1 使用 0.0–1.0 浮点，而非 FLUX 3 的 0–1000 整数网格）`,
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} coordinates must be normalized floats in 0.0–1.0 (not FLUX 3's 0–1000 integer grid).`,
        ),
      )
    }
    if (yMin >= yMax || xMin >= xMax) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} 坐标顺序错误：须满足 y_min < y_max 且 x_min < x_max`,
          `FLUX 3.1 bounding_boxes[${idx}].${fieldName} requires y_min < y_max and x_min < x_max.`,
        ),
      )
    }
  }

  for (let i = 0; i < rawBoxes.length; i++) {
    const item = rawBoxes[i]
    if (!isPlainObject(item)) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${i}] 必须是 JSON 对象`,
          `FLUX 3.1 bounding_boxes[${i}] must be a JSON object.`,
        ),
      )
    }
    const unknownKeys = Object.keys(item).filter((k) => !FLUX31_BBOX_ALLOWED_KEYS.has(k))
    if (unknownKeys.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${i}] 包含未定义字段（additionalProperties: false，必报 422）：${unknownKeys.join(', ')}`,
          `FLUX 3.1 bounding_boxes[${i}] contains unsupported fields (strict schema 422): ${unknownKeys.join(', ')}`,
        ),
      )
    }
    if (item.id !== undefined && item.id !== null) {
      if (typeof item.id !== 'string' || item.id.length > 64 || !/^[A-Za-z][A-Za-z0-9_]*$/.test(item.id)) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX 3.1 bounding_boxes[${i}].id 格式非法：须以字母开头、仅含字母/数字/下划线且 ≤ 64 字符`,
            `FLUX 3.1 bounding_boxes[${i}].id must match /^[A-Za-z][A-Za-z0-9_]*$/ (max 64 chars).`,
          ),
        )
      }
    }
    if (item.desc !== undefined && item.desc !== null && (typeof item.desc !== 'string' || item.desc.length > 1000)) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${i}].desc 须为字符串且 ≤ 1000 字符`,
          `FLUX 3.1 bounding_boxes[${i}].desc must be a string up to 1000 chars.`,
        ),
      )
    }
    if (item.bbox !== undefined && item.bbox !== null) {
      validateNormBox(item.bbox, 'bbox', i)
    }
    if (item.src_bbox !== undefined && item.src_bbox !== null) {
      validateNormBox(item.src_bbox, 'src_bbox', i)
    }
    if (item.tgt_bbox !== undefined && item.tgt_bbox !== null) {
      validateNormBox(item.tgt_bbox, 'tgt_bbox', i)
    }
    // 09 §9.3.1 高危避坑：from="target" 时必须省略 src_bbox，同传直报 422
    if (item.from === 'target' && item.src_bbox !== undefined && item.src_bbox !== null) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${i}] 冲突：当 from 为 "target"（新增/替换对象）时必须省略 src_bbox，同时传入会直接返回 HTTP 422`,
          `FLUX 3.1 bounding_boxes[${i}] conflict: omit src_bbox when from is "target" (sending both returns HTTP 422).`,
        ),
      )
    }
    if (
      item.from !== undefined &&
      item.from !== null &&
      item.from !== 'target' &&
      (typeof item.from !== 'string' || !/^ref_image_\d+$/.test(item.from))
    ) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 bounding_boxes[${i}].from 须为 "ref_image_N"（0 基索引）或 "target"`,
          `FLUX 3.1 bounding_boxes[${i}].from must be "ref_image_N" (0-indexed) or "target".`,
        ),
      )
    }
    if (!isEditMode && (item.from !== undefined || item.src_bbox !== undefined || item.tgt_bbox !== undefined)) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX 3.1 纯文生图模式（未传参考图）下 bounding_boxes[${i}] 仅可使用 bbox，不可传编辑字段 from / src_bbox / tgt_bbox`,
          `FLUX 3.1 text-to-image bounding_boxes[${i}] must use bbox (from/src_bbox/tgt_bbox require reference images).`,
        ),
      )
    }
  }
  return rawBoxes
}

/**
 * 09 §9.1 & §9.2：前置拦截 2025-10-31 已下线的历史端点与无托管 API 的纯本地开源权重模型
 */
export function checkBflDeprecatedOrLocalModel(rawModel: string): void {
  const slug = normalizeBflModelSlug(rawModel)
  if (!slug) return
  if (slug === 'flux-pro') {
    throw new ApiError(
      'configuration',
      tr(
        'BFL FLUX.1 [pro] (/v1/flux-pro) 已于 2025-10-31 正式停用下线，请迁移至 flux-pro-1.1 或 flux-kontext-pro',
        'BFL FLUX.1 [pro] (/v1/flux-pro) was deprecated and shut down on 2025-10-31. Migrate to flux-pro-1.1 or flux-kontext-pro.',
      ),
    )
  }
  if (slug === 'flux-pro-1.0-canny' || slug === 'flux-pro-1.0-depth') {
    throw new ApiError(
      'configuration',
      tr(
        `BFL ${slug} 已于 2025-10-31 正式停用下线，请迁移至 FLUX 3.1 / FLUX 3 / FLUX.2 参考图或上下文编辑工作流`,
        `BFL ${slug} was shut down on 2025-10-31. Migrate to FLUX 3.1 / FLUX 3 / FLUX.2 reference or context editing workflows.`,
      ),
    )
  }
  if (
    slug === 'finetune' ||
    slug === 'flux-pro-finetuned' ||
    slug === 'flux-pro-1.0-fill-finetuned' ||
    slug === 'flux-pro-1.0-canny-finetuned' ||
    slug === 'flux-pro-1.0-depth-finetuned'
  ) {
    throw new ApiError(
      'configuration',
      tr(
        `BFL 旧版微调端点 /v1/${slug} 已于 2025-10-31 正式停用下线；新方案为本地训练 LoRA 上传至 Dashboard 后调用 flux-2-klein-*-finetuned 端点`,
        `Legacy BFL finetuning endpoint /v1/${slug} was shut down on 2025-10-31. Upload local LoRAs in BFL Dashboard and use flux-2-klein-*-finetuned endpoints.`,
      ),
    )
  }
  if (
    slug === 'flux-2-dev' ||
    slug === 'flux-2-klein-base-4b' ||
    slug === 'flux-2-klein-base-9b'
  ) {
    throw new ApiError(
      'configuration',
      tr(
        `BFL 官方不提供 ${slug} 公共托管 API（仅开源权重本地推理/训练）；自训 LoRA 请调用对应 -finetuned 端点（如 flux-2-klein-base-9b-finetuned），或经由 Together / DeepInfra / fal.ai 调用 FLUX.2 [dev]`,
        `BFL does not offer a public hosted API for ${slug} (open-weights local only). Use the corresponding -finetuned endpoint for uploaded LoRAs, or call FLUX.2 [dev] via Together / DeepInfra / fal.ai.`,
      ),
    )
  }
  if (slug === 'flux-kontext-dev') {
    throw new ApiError(
      'configuration',
      tr(
        'BFL 官方不提供 FLUX.1 Kontext [dev] 公共托管 API（仅开源权重本地部署），托管调用请改用 flux-kontext-pro / flux-kontext-max 或 FLUX.2 / FLUX 3',
        'BFL does not provide a public hosted API for FLUX.1 Kontext [dev] (open-weights local only). Use flux-kontext-pro / flux-kontext-max or FLUX.2 / FLUX 3.',
      ),
    )
  }
}

/**
 * 09 §9.1 & §9.3.11：校验 BFL 官方区域节点约束与历史弃用节点迁移提示
 */
export function checkBflRegionAndHost(
  baseUrl: string,
  modelSlug: string,
  warnings: string[],
): void {
  if (isBflNonExistentHostUrl(baseUrl)) {
    throw new ApiError(
      'configuration',
      tr(
        'BFL 域名 api.us2.bfl.ai 实际不存在（DNS 解析 ENOTFOUND），请改用主入口 https://api.bfl.ai/v1 或美国多集群入口 https://api.us.bfl.ai/v1',
        'BFL host api.us2.bfl.ai does not exist (DNS ENOTFOUND). Use https://api.bfl.ai/v1 or https://api.us.bfl.ai/v1.',
      ),
    )
  }
  if (isBflLegacyDirectHostUrl(baseUrl)) {
    warnings.push(
      tr(
        '检测到旧版 BFL 单集群或 *.bfl.ml 域名：官方规范要求初始提交统一走 https://api.bfl.ai/v1、https://api.eu.bfl.ai/v1 或 https://api.us.bfl.ai/v1（仅按响应原样轮询 polling_url）',
        'Legacy BFL single-cluster or *.bfl.ml host detected: submit new tasks to api.bfl.ai / api.eu.bfl.ai / api.us.bfl.ai (poll the returned polling_url verbatim).',
      ),
    )
  }
  if (modelSlug === 'flux-3.1-image' && isBflEuUrl(baseUrl)) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX 3.1 Image (/v1/flux-3.1-image) 暂未部署于 EU/EEA 区域（api.eu.bfl.ai），请切换至 https://api.bfl.ai/v1 或 https://api.us.bfl.ai/v1；需严格 EU 数据驻留请改用 flux-3-image 或 FLUX.2',
        'FLUX 3.1 Image (/v1/flux-3.1-image) is not deployed in EU/EEA (api.eu.bfl.ai). Switch to https://api.bfl.ai/v1 or https://api.us.bfl.ai/v1, or use FLUX 3 / FLUX.2 for EU residency.',
      ),
    )
  }
  if (modelSlug === 'flux-pro-1.1-ultra-finetuned' && (isBflEuUrl(baseUrl) || isBflUsUrl(baseUrl))) {
    throw new ApiError(
      'configuration',
      tr(
        '历史微调端点 /v1/flux-pro-1.1-ultra-finetuned 的 OpenAPI servers 锁定全局入口 https://api.bfl.ai/v1，不可走 api.eu.bfl.ai / api.us.bfl.ai',
        'Legacy /v1/flux-pro-1.1-ultra-finetuned is pinned to global https://api.bfl.ai/v1 and cannot be called via api.eu.bfl.ai or api.us.bfl.ai.',
      ),
    )
  }
}

export function validateBflCommonRefs(
  refs: RefImageInput[],
  opts: {
    maxBytes?: number
    maxPixels?: number
    minSide?: number
    warnDownsampleOverPx?: number
    modelLabel: string
  },
  warnings: string[],
): void {
  for (let i = 0; i < refs.length; i++) {
    const img = refs[i]
    if (opts.maxBytes && img.blob.size > opts.maxBytes) {
      const mb = (img.blob.size / (1024 * 1024)).toFixed(1)
      throw new ApiError(
        'reference',
        tr(
          `${opts.modelLabel} 第 ${i + 1} 张参考图体积过大（${mb} MB，上限 ${Math.round(opts.maxBytes / (1024 * 1024))} MB）`,
          `${opts.modelLabel} reference image #${i + 1} exceeds size limit (${mb} MB > ${Math.round(opts.maxBytes / (1024 * 1024))} MB).`,
        ),
      )
    }
    const w = img.width ?? 0
    const h = img.height ?? 0
    if (w > 0 && h > 0) {
      if (opts.minSide && (w < opts.minSide || h < opts.minSide)) {
        throw new ApiError(
          'reference',
          tr(
            `${opts.modelLabel} 第 ${i + 1} 张参考图尺寸过小（${w}×${h}，要求单边 ≥ ${opts.minSide}px，否则服务端返回 HTTP 422）`,
            `${opts.modelLabel} reference image #${i + 1} is too small (${w}x${h}; minimum ${opts.minSide}x${opts.minSide}, otherwise HTTP 422).`,
          ),
        )
      }
      const area = w * h
      if (opts.maxPixels && area > opts.maxPixels) {
        throw new ApiError(
          'reference',
          tr(
            `${opts.modelLabel} 第 ${i + 1} 张参考图像素超限（${w}×${h} = ${(area / 1e6).toFixed(2)} MP，上限 ${(opts.maxPixels / BFL_1MP_PX).toFixed(0)} MP）`,
            `${opts.modelLabel} reference image #${i + 1} exceeds pixel limit (${w}x${h}).`,
          ),
        )
      }
      if (opts.warnDownsampleOverPx && area > opts.warnDownsampleOverPx) {
        warnings.push(
          tr(
            `${opts.modelLabel} 第 ${i + 1} 张参考图（${w}×${h}）超过 4MP，推理前服务端将自动等比降采样至 4MP`,
            `${opts.modelLabel} reference image #${i + 1} (${w}x${h}) exceeds 4MP and will be auto-downsampled to 4MP before inference.`,
          ),
        )
      }
    }
  }
}

export function validateBflUserAndWebhook(
  body: Record<string, unknown>,
  allowWebhook: boolean,
  modelLabel: string,
): void {
  if (body.user !== undefined && body.user !== null) {
    const u = String(body.user)
    if (u.length < 1 || u.length > 256 || u.includes('\x00')) {
      throw new ApiError(
        'configuration',
        tr(
          `${modelLabel} 的 user 字段长度须在 1–256 字符之间且不可包含 NUL 空字符`,
          `${modelLabel} user must be 1–256 characters with no NUL bytes.`,
        ),
      )
    }
  }
  const hasWebhook =
    (body.webhook_url !== undefined && body.webhook_url !== null && String(body.webhook_url).trim() !== '') ||
    (body.webhook_secret !== undefined && body.webhook_secret !== null && String(body.webhook_secret).trim() !== '')
  if (hasWebhook && !allowWebhook) {
    throw new ApiError(
      'configuration',
      tr(
        `${modelLabel} 开启了严格校验且不支持 webhook_url / webhook_secret（传入会直接返回 HTTP 422），请移除回调字段并走 polling_url 轮询`,
        `${modelLabel} does not support webhook_url / webhook_secret (strict schema HTTP 422). Remove webhook fields and use polling_url.`,
      ),
    )
  }
  if (body.webhook_url !== undefined && body.webhook_url !== null) {
    const wh = String(body.webhook_url).trim()
    if (!/^https:\/\//i.test(wh) || wh.length > 2083) {
      throw new ApiError(
        'configuration',
        tr(
          `${modelLabel} 的 webhook_url 仅支持 HTTPS 协议且长度 ≤ 2083 字符`,
          `${modelLabel} webhook_url must be an HTTPS URL (<= 2083 chars).`,
        ),
      )
    }
  }
}

export function validateStrictKeys(
  body: Record<string, unknown>,
  allowed: Set<string>,
  modelLabel: string,
): void {
  const unknown = Object.keys(body).filter((k) => !allowed.has(k))
  if (unknown.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        `${modelLabel} 开启了 additionalProperties: false，严禁传入未定义字段（否则必报 HTTP 422）：${unknown.join(', ')}`,
        `${modelLabel} enforces additionalProperties: false; unsupported fields would trigger HTTP 422: ${unknown.join(', ')}`,
      ),
    )
  }
}

export function normalizeAndGuardPureBase64Field(
  body: Record<string, unknown>,
  field: string,
  modelLabel: string,
): void {
  const val = body[field]
  if (typeof val !== 'string' || !val.trim()) return
  if (isHttpUrl(val)) {
    throw new ApiError(
      'configuration',
      tr(
        `${modelLabel} 的 ${field} 仅接受纯 Base64 字符串，不支持 HTTP(S) 图片 URL（传 URL 将直接返回 HTTP 422）`,
        `${modelLabel} "${field}" requires pure Base64 only and does not accept HTTP(S) URLs (HTTP 422).`,
      ),
    )
  }
  body[field] = stripDataUriToPureBase64(val)
}

export function parseFastApiErrorText(rawText: string): string {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>
    if (typeof parsed.detail === 'string') return parsed.detail.trim()
    if (Array.isArray(parsed.detail)) {
      return parsed.detail
        .map((item) => {
          if (typeof item === 'string') return item
          if (isPlainObject(item)) {
            const loc = Array.isArray(item.loc) ? item.loc.map(String).join('.') : ''
            const msg = typeof item.msg === 'string' ? item.msg : ''
            return loc && msg ? `${loc}: ${msg}` : msg
          }
          return ''
        })
        .filter(Boolean)
        .join('; ')
    }
    if (typeof parsed.message === 'string') return parsed.message.trim()
    if (typeof parsed.error === 'string') return parsed.error.trim()
  } catch {
    // ignore non-JSON
  }
  return ''
}

