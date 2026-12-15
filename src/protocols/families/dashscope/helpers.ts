import { tr } from '@/lib/i18n'
import type { DashScopeRegion } from '../../endpoints'
import { ApiError } from '../../http'
import { isPlainObject, type OptionItem } from '../../shared'

export interface DashScopeColorPaletteEntry {
  hex: string
  ratio: string
}

export interface DashScopeMetadataSummary {
  requestId: string | null
  taskId: string | null
  taskStatus: string | null
  rewriteStatus: string | null
  finished: boolean | null
  imageCount: number | null
  width: number | null
  height: number | null
  size: string | null
  inputImageCount: number | null
  inputImageType: string | null
  outputImageCount: number | null
  outputImageType: string | null
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
  reasoningTokens: number | null
  reasoningContent: string | null
  sr: string | null
  creditsConsumed: number | null
  skill: string | null
  length: string | null
  watermarkImages: string[]
  taskMetrics: { total: number; succeeded: number; failed: number } | null
  outputMessage: string | null
}

export const REGION_BEIJING_ONLY: DashScopeRegion[] = ['cn-beijing']
export const REGION_BJ_SG: DashScopeRegion[] = ['cn-beijing', 'ap-southeast-1']
export const REGION_WAN26: DashScopeRegion[] = ['cn-beijing', 'ap-southeast-1', 'us-east-1', 'eu-central-1']
export const REGION_TRIAL: DashScopeRegion[] = ['cn-beijing', 'ap-southeast-1', 'cn-hongkong']

export const DASHSCOPE_POLL_DELAYS_MS = [2000, 3000, 4000, 5000]

export const DASHSCOPE_HEADER_KEYS = new Set([
  'x-dashscope-workspace',
  'x-dashscope-ossresourceresolve',
  'x-dashscope-datainspection',
  'x-dashscope-async',
  'x-dashscope-sse',
])

export const WANX_V1_STYLES: OptionItem[] = [
  { value: '', label: tr('默认 (<auto>)', 'Default (<auto>)') },
  { value: '<auto>', label: '<auto>' },
  { value: '<photography>', label: tr('摄影 (<photography>)', '<photography>') },
  { value: '<portrait>', label: tr('人像 (<portrait>)', '<portrait>') },
  { value: '<3d cartoon>', label: tr('3D 卡通 (<3d cartoon>)', '<3d cartoon>') },
  { value: '<anime>', label: tr('二次元 (<anime>)', '<anime>') },
  { value: '<oil painting>', label: tr('油画 (<oil painting>)', '<oil painting>') },
  { value: '<watercolor>', label: tr('水彩 (<watercolor>)', '<watercolor>') },
  { value: '<sketch>', label: tr('素描 (<sketch>)', '<sketch>') },
  { value: '<chinese painting>', label: tr('国画 (<chinese painting>)', '<chinese painting>') },
  { value: '<flat illustration>', label: tr('扁平插画 (<flat illustration>)', '<flat illustration>') },
]

export const WANX21_EDIT_FUNCTIONS: OptionItem[] = [
  { value: 'description_edit', label: tr('指令编辑 (description_edit)', 'Instruction Edit') },
  { value: 'description_edit_with_mask', label: tr('局部重绘 (with_mask)', 'Mask Inpaint') },
  { value: 'stylization_all', label: tr('全局风格化 (stylization_all)', 'Global Style') },
  { value: 'stylization_local', label: tr('局部风格化 (stylization_local)', 'Local Style') },
  { value: 'remove_watermark', label: tr('去水印 (remove_watermark)', 'Remove Watermark') },
  { value: 'expand', label: tr('扩图 (expand)', 'Outpaint (expand)') },
  { value: 'super_resolution', label: tr('超分 (super_resolution)', 'Super Resolution') },
  { value: 'colorization', label: tr('老照片上色 (colorization)', 'Colorization') },
  { value: 'doodle', label: tr('线稿生图 (doodle)', 'Doodle / Sketch') },
  { value: 'control_cartoon_feature', label: tr('卡通形象参考 (cartoon)', 'Cartoon Reference') },
]

export const VIDU_Q2_FAST_1K_SIZES = new Set([
  '1024*1024',
  '1152*864',
  '864*1152',
  '1280*720',
  '720*1280',
  '1248*832',
  '832*1248',
  '1152*896',
  '896*1152',
  '1568*672',
])

export const VIDU_Q31_ASPECT_RATIOS = [
  'auto',
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
  '1:4',
  '4:1',
  '1:8',
  '8:1',
]

function isValidBox4(v: unknown): v is [number, number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 4 &&
    v.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0) &&
    v[2] > v[0] &&
    v[3] > v[1]
  )
}

/**
 * 解析并规范化阿里万相 Wan 2.7 的 `parameters.bbox_list`（官方 3 维结构：`array[array[array[int]]]`）：
 * - 外层数组长度必须等于输入参考图张数（不编辑的图传空数组 `[]`）
 * - 每张图最多 2 个 `[x1, y1, x2, y2]` 非负整数像素坐标框
 * - 兼容快捷写法 `[x1,y1,x2,y2]` 与 `[[x1,y1,x2,y2]]`，自动补齐外层维度与尾随 `[]`
 */
export function parseDashScopeBboxList(raw: string, refCount: number): number[][][] {
  if (refCount <= 0) {
    throw new ApiError(
      'reference',
      tr(
        'Wan 2.7 的框选编辑坐标 (bbox_list) 需要先添加至少 1 张参考图',
        'Wan 2.7 bbox_list requires at least 1 input reference image',
      ),
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new ApiError(
      'configuration',
      tr(
        'bbox_list JSON 语法无效，示例：[[[100,150,400,450]]]',
        'Invalid bbox_list JSON syntax. Example: [[[100,150,400,450]]]',
      ),
    )
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new ApiError(
      'configuration',
      tr(
        'bbox_list 必须是非空坐标数组，例如 [[[100,150,400,450]]]',
        'bbox_list must be a non-empty coordinate array, e.g. [[[100,150,400,450]]]',
      ),
    )
  }

  let normalized: number[][][]
  if (isValidBox4(parsed)) {
    normalized = [[parsed]]
  } else if (parsed.every(isValidBox4)) {
    normalized = [parsed]
  } else if (
    parsed.every((imgBoxes) => Array.isArray(imgBoxes) && imgBoxes.every(isValidBox4))
  ) {
    normalized = parsed as number[][][]
  } else {
    throw new ApiError(
      'configuration',
      tr(
        'bbox_list 坐标格式错误，每个框必须是 [x1, y1, x2, y2] 非负整数且满足 x2 > x1、y2 > y1',
        'Invalid bbox_list format. Each box must be non-negative integers [x1, y1, x2, y2] with x2 > x1 and y2 > y1.',
      ),
    )
  }

  if (normalized.length > refCount) {
    throw new ApiError(
      'configuration',
      tr(
        `bbox_list 外层条目数（${normalized.length}）超过了当前参考图张数（${refCount}）`,
        `bbox_list outer length (${normalized.length}) exceeds reference image count (${refCount})`,
      ),
    )
  }
  for (const imgBoxes of normalized) {
    if (imgBoxes.length > 2) {
      throw new ApiError(
        'configuration',
        tr(
          'Wan 2.7 单张参考图最多支持 2 个 bbox_list 框选区域',
          'Wan 2.7 supports at most 2 bounding boxes per reference image',
        ),
      )
    }
  }
  while (normalized.length < refCount) {
    normalized.push([])
  }
  return normalized
}

/**
 * 06 §6.3.4：解析并校验万相 Wan 2.7 的 `parameters.color_palette`：
 * - 长度严格为 3–10 种颜色
 * - 每项 `{"hex": "#RRGGBB", "ratio": "XX.XX%"}`，精确到小数点后两位
 * - 所有颜色百分比之和必须严格等于 `100.00%`（使用基点整数 10000 校验避免浮点误差）
 * - 支持完整 JSON 数组，也支持快捷语法 `#0B1D3A:55, #D4AF37:25, #F5F7FA:20` 或等分 `#0B1D3A, #D4AF37, #F5F7FA`
 */
export function parseDashScopeColorPalette(raw: string): DashScopeColorPaletteEntry[] {
  const trimmed = raw.trim()
  if (!trimmed) return []

  const items: { hex: string; bps: number | null }[] = []

  if (trimmed.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      throw new ApiError(
        'configuration',
        tr(
          'color_palette JSON 语法无效，示例：[{"hex":"#0B1D3A","ratio":"55.00%"},{"hex":"#D4AF37","ratio":"25.00%"},{"hex":"#F5F7FA","ratio":"20.00%"}]',
          'Invalid color_palette JSON. Example: [{"hex":"#0B1D3A","ratio":"55.00%"},{"hex":"#D4AF37","ratio":"25.00%"},{"hex":"#F5F7FA","ratio":"20.00%"}]',
        ),
      )
    }
    if (!Array.isArray(parsed)) {
      throw new ApiError(
        'configuration',
        tr('color_palette 必须是颜色数组（3–10 种颜色）', 'color_palette must be an array of 3–10 colors'),
      )
    }
    for (const entry of parsed) {
      if (!isPlainObject(entry) || typeof entry.hex !== 'string') {
        throw new ApiError(
          'configuration',
          tr('color_palette 每项须包含 hex（#RRGGBB）与 ratio（如 "50.00%"）', 'Each color_palette item needs hex (#RRGGBB) and ratio (e.g. "50.00%")'),
        )
      }
      const hex = entry.hex.trim().toUpperCase()
      if (!/^#[0-9A-F]{6}$/.test(hex)) {
        throw new ApiError(
          'configuration',
          tr(`无效十六进制颜色：${entry.hex}（须为 #RRGGBB）`, `Invalid hex color: ${entry.hex} (expected #RRGGBB)`),
        )
      }
      const ratioStr = String(entry.ratio ?? '').trim().replace(/%$/, '')
      const pct = Number(ratioStr)
      if (!ratioStr || !Number.isFinite(pct) || pct <= 0 || pct >= 100) {
        throw new ApiError(
          'configuration',
          tr(`无效配色占比：${String(entry.ratio)}（须为正百分比，总和严格等于 100.00%）`, `Invalid color ratio: ${String(entry.ratio)}`),
        )
      }
      items.push({ hex, bps: Math.round(pct * 100) })
    }
  } else {
    const tokens = trimmed.split(/[\s,;|]+/).filter(Boolean)
    for (const token of tokens) {
      const [hexPart, ratioPart] = token.split(':')
      const hex = (hexPart || '').trim().toUpperCase()
      if (!/^#[0-9A-F]{6}$/.test(hex)) {
        throw new ApiError(
          'configuration',
          tr(
            `color_palette 颜色格式无效：${token}（支持 #0B1D3A:55, #D4AF37:25, #F5F7FA:20 或 3–10 个 #RRGGBB）`,
            `Invalid color_palette token: ${token} (use #0B1D3A:55, #D4AF37:25, #F5F7FA:20 or 3–10 #RRGGBB values)`,
          ),
        )
      }
      if (ratioPart !== undefined && ratioPart.trim() !== '') {
        const pct = Number(ratioPart.trim().replace(/%$/, ''))
        if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) {
          throw new ApiError(
            'configuration',
            tr(`无效配色占比：${ratioPart}`, `Invalid color ratio: ${ratioPart}`),
          )
        }
        items.push({ hex, bps: Math.round(pct * 100) })
      } else {
        items.push({ hex, bps: null })
      }
    }
  }

  if (items.length < 3 || items.length > 10) {
    throw new ApiError(
      'configuration',
      tr(
        `Wan 2.7 的 color_palette 必须包含 3–10 种颜色（当前为 ${items.length} 种）`,
        `Wan 2.7 color_palette requires 3–10 colors (got ${items.length})`,
      ),
    )
  }

  const allUnspecified = items.every((it) => it.bps === null)
  if (allUnspecified) {
    const base = Math.floor(10000 / items.length)
    let remainder = 10000 - base * items.length
    return items.map((it) => {
      const bps = base + (remainder > 0 ? 1 : 0)
      if (remainder > 0) remainder -= 1
      return { hex: it.hex, ratio: `${(bps / 100).toFixed(2)}%` }
    })
  }

  if (items.some((it) => it.bps === null)) {
    throw new ApiError(
      'configuration',
      tr(
        'color_palette 请为全部颜色指定占比，或全部省略占比以自动等分',
        'Specify ratios for all colors in color_palette, or omit all ratios for equal split',
      ),
    )
  }

  const sumBps = items.reduce((acc, it) => acc + (it.bps || 0), 0)
  if (sumBps !== 10000) {
    throw new ApiError(
      'configuration',
      tr(
        `Wan 2.7 的 color_palette 占比总和必须严格等于 100.00%（当前为 ${(sumBps / 100).toFixed(2)}%）`,
        `Wan 2.7 color_palette ratios must sum to exactly 100.00% (got ${(sumBps / 100).toFixed(2)}%)`,
      ),
    )
  }

  return items.map((it) => ({
    hex: it.hex,
    ratio: `${((it.bps || 0) / 100).toFixed(2)}%`,
  }))
}

/**
 * 06 §6.4.1 & §6.4.2：统一解析百炼五类模型 usage、rewrite_status、任务指标、Z-Image 思考链与可灵水印图字段
 */
export function extractDashScopeMetadataSummary(raw: unknown): DashScopeMetadataSummary | null {
  if (!isPlainObject(raw)) return null
  const out = isPlainObject(raw.output) ? raw.output : null
  const usage = isPlainObject(raw.usage) ? raw.usage : null
  if (!out && !usage && typeof raw.request_id !== 'string') return null

  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null
  const strOrNull = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim() : null

  const outTokensDetails = isPlainObject(usage?.output_tokens_details)
    ? usage.output_tokens_details
    : null

  let reasoningContent: string | null = null
  const watermarkImages: string[] = []
  if (Array.isArray(out?.choices)) {
    for (const ch of out.choices as Record<string, unknown>[]) {
      const msg = isPlainObject(ch?.message) ? ch.message : null
      if (!reasoningContent && typeof msg?.reasoning_content === 'string' && msg.reasoning_content.trim()) {
        reasoningContent = msg.reasoning_content.trim()
      }
      if (Array.isArray(msg?.content)) {
        for (const part of msg.content as Record<string, unknown>[]) {
          if (typeof part?.watermark_image === 'string' && part.watermark_image.trim()) {
            watermarkImages.push(part.watermark_image.trim())
          }
        }
      }
    }
  }

  let taskMetrics: { total: number; succeeded: number; failed: number } | null = null
  if (isPlainObject(out?.task_metrics)) {
    const m = out.task_metrics
    taskMetrics = {
      total: Number(m.TOTAL) || 0,
      succeeded: Number(m.SUCCEEDED) || 0,
      failed: Number(m.FAILED) || 0,
    }
  }

  return {
    requestId: strOrNull(raw.request_id),
    taskId: strOrNull(out?.task_id),
    taskStatus: strOrNull(out?.task_status),
    rewriteStatus: strOrNull(out?.rewrite_status),
    finished: typeof out?.finished === 'boolean' ? out.finished : null,
    imageCount: numOrNull(usage?.image_count),
    width: numOrNull(usage?.output_width) ?? numOrNull(usage?.width),
    height: numOrNull(usage?.output_height) ?? numOrNull(usage?.height),
    size: strOrNull(usage?.size),
    inputImageCount: numOrNull(usage?.input_image_count),
    inputImageType: strOrNull(usage?.input_image_type),
    outputImageCount: numOrNull(usage?.output_image_count),
    outputImageType: strOrNull(usage?.output_image_type),
    inputTokens: numOrNull(usage?.input_tokens),
    outputTokens: numOrNull(usage?.output_tokens),
    totalTokens: numOrNull(usage?.total_tokens),
    reasoningTokens: numOrNull(outTokensDetails?.reasoning_tokens),
    reasoningContent,
    sr: strOrNull(usage?.SR),
    creditsConsumed: numOrNull(usage?.credits_consumed),
    skill: strOrNull(usage?.skill),
    length: strOrNull(usage?.length),
    watermarkImages,
    taskMetrics,
    outputMessage: strOrNull(out?.message),
  }
}

