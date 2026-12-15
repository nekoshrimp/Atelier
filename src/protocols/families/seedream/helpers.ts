import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { ModelControlSpec } from '../../shared'

export const SEEDREAM_RATIOS = [
  'auto',
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '4:5',
  '5:4',
  '21:9',
  '9:21',
  '2:1',
  '1:2',
]

// 02 §2.2.4：OpenRouter Seedream 全系支持 18 种比例（含手机长屏 9:19.5 / 9:20 / 9:21）
export const SEEDREAM_OPENROUTER_RATIOS = [
  ...SEEDREAM_RATIOS,
  '19.5:9',
  '9:19.5',
  '20:9',
  '9:20',
]

// 11 §11.3.3：Replicate Seedream 4 / 5-lite / 5-pro 严格 9 项（不含 4:5 / 5:4 / 9:21），4.5 严格 12 项
export const SEEDREAM_REPLICATE_9_RATIOS = ['auto', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9']
export const SEEDREAM_REPLICATE_12_RATIOS = [
  'auto',
  '1:1',
  '4:3',
  '3:4',
  '4:5',
  '5:4',
  '16:9',
  '9:16',
  '3:2',
  '2:3',
  '21:9',
  '9:21',
]


function clampSeedreamCoord(px: number, edge: number): number {
  if (!(edge > 0) || !Number.isFinite(px)) return 0
  return Math.min(999, Math.max(0, Math.round((px / edge) * 1000)))
}

export function formatSeedreamPointTag(
  xPx: number,
  yPx: number,
  width: number,
  height: number,
  imageIndex?: number,
): string {
  const x = clampSeedreamCoord(xPx, width)
  const y = clampSeedreamCoord(yPx, height)
  const prefix = imageIndex != null && imageIndex >= 1 ? `图${Math.round(imageIndex)}` : ''
  return `${prefix}<point>${x} ${y}</point>`
}

export function formatSeedreamBboxTag(
  x1Px: number,
  y1Px: number,
  x2Px: number,
  y2Px: number,
  width: number,
  height: number,
  imageIndex?: number,
): string {
  const aX = clampSeedreamCoord(x1Px, width)
  const bX = clampSeedreamCoord(x2Px, width)
  const aY = clampSeedreamCoord(y1Px, height)
  const bY = clampSeedreamCoord(y2Px, height)
  const x1 = Math.min(aX, bX)
  const x2 = Math.max(aX, bX)
  const y1 = Math.min(aY, bY)
  const y2 = Math.max(aY, bY)
  const prefix = imageIndex != null && imageIndex >= 1 ? `图${Math.round(imageIndex)}` : ''
  return `${prefix}<bbox>${x1} ${y1} ${x2} ${y2}</bbox>`
}

export interface SeedreamBoundingBoxSummary {
  absolute?: [number, number, number, number]
  /** 07 §7.3.5 #3：服务端 absolute 采用闭区间首尾像素索引，精确像素跨度为 right - left + 1、bottom - top + 1 */
  inclusiveWidth?: number
  inclusiveHeight?: number
  normalized?: [number, number, number, number]
}

export interface SeedreamOcrLineSummary {
  text: string
  boundingBox?: SeedreamBoundingBoxSummary
  unrotatedBoundingBox?: SeedreamBoundingBoxSummary
  rotationAngle?: number
  rotationCenter?: [number, number]
  runs: { text: string; style?: Record<string, unknown> }[]
}

export interface SeedreamLayerMeta {
  zIndex: number
  url?: string
  size?: string
  outputFormat?: string
  background?: string
  name?: string
  description?: string
  boundingBox?: SeedreamBoundingBoxSummary
  textRecognition?: {
    text: string
    lines: SeedreamOcrLineSummary[]
  }
}

export interface SeedreamPartialErrorMeta {
  imageIndex?: number
  code?: string
  message?: string
  isInternalServiceError: boolean
}

export interface SeedreamMetadataSummary {
  model?: string
  created?: number
  safetyIdentifier?: string
  usage?: {
    inputImages?: number
    generatedImages?: number
    outputTokens?: number
    totalTokens?: number
    webSearchCalls?: number
  }
  layers: SeedreamLayerMeta[]
  partialErrors: SeedreamPartialErrorMeta[]
}

function parseQuadTuple(val: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(val) || val.length !== 4) return undefined
  const nums = val.map((n) => Number(n))
  if (nums.some((n) => !Number.isFinite(n))) return undefined
  return [nums[0], nums[1], nums[2], nums[3]]
}

function parseSeedreamBoundingBox(raw: unknown): SeedreamBoundingBoxSummary | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const absolute = parseQuadTuple(o.absolute)
  const normalized = parseQuadTuple(o.normalized)
  if (!absolute && !normalized) return undefined
  return {
    ...(absolute
      ? {
          absolute,
          inclusiveWidth: Math.max(1, absolute[2] - absolute[0] + 1),
          inclusiveHeight: Math.max(1, absolute[3] - absolute[1] + 1),
        }
      : {}),
    ...(normalized ? { normalized } : {}),
  }
}

/**
 * 07 §7.4.1–§7.4.3：统一提取火山方舟 / BytePlus 响应中的 usage（含 input_images 与 tool_usage.web_search）、
 * safety_identifier、图层拆解几何（含闭区间 +1 px 修正）与富文本 OCR（拼接 runs[].text 与倾斜旋转中心）、
 * 以及非流式 `data[].error` / 流式 `partial_errors`。
 */
export function extractSeedreamMetadataSummary(raw: unknown): SeedreamMetadataSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const layers: SeedreamLayerMeta[] = []
  const partialErrors: SeedreamPartialErrorMeta[] = []

  const pushPartialError = (errLike: unknown, imageIndex?: number) => {
    if (!errLike || typeof errLike !== 'object' || Array.isArray(errLike)) return
    const o = errLike as Record<string, unknown>
    const inner =
      o.error && typeof o.error === 'object' && !Array.isArray(o.error)
        ? (o.error as Record<string, unknown>)
        : o
    const code = typeof inner.code === 'string' ? inner.code : undefined
    const message = typeof inner.message === 'string' ? inner.message : undefined
    if (!code && !message) return
    const idx =
      typeof imageIndex === 'number'
        ? imageIndex
        : typeof o.image_index === 'number'
          ? o.image_index
          : undefined
    partialErrors.push({
      ...(idx != null ? { imageIndex: idx } : {}),
      ...(code ? { code } : {}),
      ...(message ? { message } : {}),
      isInternalServiceError: code === 'InternalServiceError',
    })
  }

  if (Array.isArray(r.data)) {
    ;(r.data as Record<string, unknown>[]).forEach((item, idx) => {
      if (!item || typeof item !== 'object') return
      if (item.error) {
        pushPartialError(item.error, idx)
      }
      if (typeof item.z_index === 'number') {
        const bbox = parseSeedreamBoundingBox(item.bounding_box)
        let textRecognition: SeedreamLayerMeta['textRecognition']
        if (
          item.text_recognition &&
          typeof item.text_recognition === 'object' &&
          !Array.isArray(item.text_recognition)
        ) {
          const ocr = item.text_recognition as Record<string, unknown>
          const rawLines = Array.isArray(ocr.lines) ? (ocr.lines as Record<string, unknown>[]) : []
          const lines: SeedreamOcrLineSummary[] = rawLines.map((line) => {
            const rawRuns = Array.isArray(line.runs)
              ? (line.runs as Record<string, unknown>[])
              : []
            const runs = rawRuns.map((run) => ({
              text: typeof run.text === 'string' ? run.text : '',
              ...(run.style && typeof run.style === 'object' && !Array.isArray(run.style)
                ? { style: run.style as Record<string, unknown> }
                : {}),
            }))
            const lineBbox = parseSeedreamBoundingBox(line.bounding_box)
            const unrotatedBbox = parseSeedreamBoundingBox(line.unrotated_bounding_box)
            const rotationAngle =
              typeof line.rotation_angle === 'number' && Number.isFinite(line.rotation_angle)
                ? line.rotation_angle
                : undefined
            const rotationCenter: [number, number] | undefined = unrotatedBbox?.absolute
              ? [
                  (unrotatedBbox.absolute[0] + unrotatedBbox.absolute[2]) / 2,
                  (unrotatedBbox.absolute[1] + unrotatedBbox.absolute[3]) / 2,
                ]
              : undefined
            return {
              text: runs.map((run) => run.text).join(''),
              ...(lineBbox ? { boundingBox: lineBbox } : {}),
              ...(unrotatedBbox ? { unrotatedBoundingBox: unrotatedBbox } : {}),
              ...(rotationAngle != null ? { rotationAngle } : {}),
              ...(rotationCenter ? { rotationCenter } : {}),
              runs,
            }
          })
          textRecognition = {
            text:
              typeof ocr.text === 'string'
                ? ocr.text
                : lines.map((l) => l.text).filter(Boolean).join('\n'),
            lines,
          }
        }
        layers.push({
          zIndex: item.z_index,
          ...(typeof item.url === 'string' ? { url: item.url } : {}),
          ...(typeof item.size === 'string' ? { size: item.size } : {}),
          ...(typeof item.output_format === 'string' ? { outputFormat: item.output_format } : {}),
          ...(typeof item.background === 'string' ? { background: item.background } : {}),
          ...(typeof item.name === 'string' ? { name: item.name } : {}),
          ...(typeof item.description === 'string' ? { description: item.description } : {}),
          ...(bbox ? { boundingBox: bbox } : {}),
          ...(textRecognition ? { textRecognition } : {}),
        })
      }
    })
  }

  if (Array.isArray(r.partial_errors)) {
    for (const pe of r.partial_errors) {
      pushPartialError(pe)
    }
  } else if (r.partial_error) {
    pushPartialError(r.partial_error)
  }

  const rawUsage =
    r.usage && typeof r.usage === 'object' && !Array.isArray(r.usage)
      ? (r.usage as Record<string, unknown>)
      : null
  let usage: SeedreamMetadataSummary['usage']
  if (rawUsage) {
    const toolUsage =
      rawUsage.tool_usage &&
      typeof rawUsage.tool_usage === 'object' &&
      !Array.isArray(rawUsage.tool_usage)
        ? (rawUsage.tool_usage as Record<string, unknown>)
        : null
    usage = {
      ...(typeof rawUsage.input_images === 'number' ? { inputImages: rawUsage.input_images } : {}),
      ...(typeof rawUsage.generated_images === 'number'
        ? { generatedImages: rawUsage.generated_images }
        : {}),
      ...(typeof rawUsage.output_tokens === 'number'
        ? { outputTokens: rawUsage.output_tokens }
        : {}),
      ...(typeof rawUsage.total_tokens === 'number' ? { totalTokens: rawUsage.total_tokens } : {}),
      ...(typeof toolUsage?.web_search === 'number'
        ? { webSearchCalls: toolUsage.web_search }
        : {}),
    }
  }

  const safetyIdentifier =
    typeof r.safety_identifier === 'string' && r.safety_identifier.trim()
      ? r.safety_identifier.trim()
      : undefined
  const model = typeof r.model === 'string' && r.model.trim() ? r.model.trim() : undefined
  const created = typeof r.created === 'number' ? r.created : undefined

  if (!usage && !safetyIdentifier && layers.length === 0 && partialErrors.length === 0 && !model) {
    return null
  }
  return {
    ...(model ? { model } : {}),
    ...(created != null ? { created } : {}),
    ...(safetyIdentifier ? { safetyIdentifier } : {}),
    ...(usage ? { usage } : {}),
    layers: layers.sort((a, b) => a.zIndex - b.zIndex),
    partialErrors,
  }
}


export function makeSeedreamBackgroundControl(includeAuto = true): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'background',
    label: includeAuto
      ? tr('透明背景输出 (background)', 'Background')
      : tr('透明背景输出 (background，仅单张透明 PNG 改图)', 'Background (Single RGBA PNG Only)'),
    options: includeAuto
      ? [
          { value: '', label: tr('默认', 'Default') },
          { value: 'auto', label: 'Auto' },
          { value: 'transparent', label: tr('透明底 PNG', 'Transparent PNG') },
          { value: 'opaque', label: tr('不透明', 'Opaque') },
        ]
      : [
          { value: '', label: tr('默认', 'Default') },
          { value: 'opaque', label: tr('不透明', 'Opaque') },
          { value: 'transparent', label: tr('透明底 PNG', 'Transparent PNG') },
        ],
    visibleWhen: (p: GenerationParams) => p.imageTask !== 'LAYER_DECOMPOSITION',
  }
}

export function makeSeedreamSafetyIdentifierControl(): ModelControlSpec {
  return {
    kind: 'text',
    key: 'safetyIdentifier',
    label: tr('终端用户安全标识 (safety_identifier)', 'Safety Identifier'),
    placeholder: tr(
      '可选英文/哈希 ID（≤64 字符，用于违规追溯隔离）',
      'Optional hashed user ID (<=64 chars)',
    ),
  }
}


export function makeOptimizePromptControl(allowFast: boolean): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'optimizePromptMode',
    label: tr('提示词优化模式 (optimize_prompt)', 'Prompt Optimization'),
    options: allowFast
      ? [
          { value: '', label: tr('默认', 'Default') },
          { value: 'standard', label: tr('Standard 精细扩写', 'Standard') },
          { value: 'fast', label: tr('Fast 轻量极速', 'Fast') },
        ]
      : [
          { value: '', label: tr('默认', 'Default') },
          { value: 'standard', label: tr('Standard 精细扩写', 'Standard') },
        ],
  }
}

