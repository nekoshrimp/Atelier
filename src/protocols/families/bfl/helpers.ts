import { tr } from '@/lib/i18n'
import { isAzureOpenAIUrl, isOpenAIUrl } from '../../endpoints'
import {
  getPngJpegFormats,
  getStandardFormats,
  isPlainObject,
  type ModelControlSpec,
  type ModelLookupContext,
} from '../../shared'

export const FLUX_BASE_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21']
export const FLUX_3_RATIOS = [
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
  '7:5',
  '5:7',
  '2:1',
  '1:2',
  '21:9',
  '9:21',
]
export const FLUX_31_RATIOS = ['auto', 'match_first_image', ...FLUX_3_RATIOS.slice(1)]
// 10 §10.2.1 E：fal.ai FLUX 3 / 3.1 的 aspect_ratio 严格 15 项，不含 9:21（传 9:21 必报 422）
export const FAL_FLUX3_RATIOS = FLUX_3_RATIOS.filter((r) => r !== '9:21')
export const FLUX_31_NATIVE_RESOLUTIONS = [
  'auto',
  '1k',
  '2k',
  '4k',
  '1MP',
  '2MP',
  '4MP',
  '8MP',
  '12MP',
  '16MP',
  'hd',
  'fhd',
  'qhd',
  'uhd',
  'match_first_image',
]

// 09 §9.1：二进制 MiP (1 MP = 1024^2 = 1,048,576 px) 与 FLUX 3/3.1 精确像素上限

export function makeSafetyToleranceControl(max: 4 | 5 | 6 = 6): ModelControlSpec {
  return {
    kind: 'number',
    key: 'safetyTolerance',
    label: tr(`审查宽松度 (0-${max}，${max}最宽)`, `Safety Tolerance (0-${max})`),
    min: 0,
    max,
    step: 1,
    placeholder: tr('默认 (2)', 'Default (2)'),
  }
}

export function makePromptUpsamplingControl(
  mode: 'upsampling-default-off' | 'upsampling-default-on' | 'disable-pup' = 'upsampling-default-off',
): ModelControlSpec {
  const label =
    mode === 'disable-pup'
      ? tr('提示词自动扩写 (默认开 / 关发 disable_pup)', 'Prompt Upsampling (Default On, disable_pup)')
      : mode === 'upsampling-default-on'
        ? tr('提示词扩写 (prompt_upsampling，默认开)', 'Prompt Upsampling (Default On)')
        : tr('提示词扩写 (prompt_upsampling)', 'Prompt Upsampling')
  return {
    kind: 'boolean',
    key: 'promptExtend',
    label,
    allowDefault: true,
    trueLabel: tr('开启扩写', 'On'),
    falseLabel: tr('原词直出', 'Off'),
  }
}

export function makeFinetuneControls(defaultStrength = '1.0'): ModelControlSpec[] {
  return [
    {
      kind: 'text',
      key: 'bflFinetuneId',
      label: tr('LoRA / 微调 ID (finetune_id，必填)', 'LoRA / Finetune ID (finetune_id, required)'),
      placeholder: tr('如 my-lora 或 org-id/lora-name', 'e.g. my-lora or org-id/lora-name'),
      fullWidth: true,
    },
    {
      kind: 'number',
      key: 'bflFinetuneStrength',
      label: tr('融合强度 (finetune_strength, 0-2.0)', 'Finetune Strength (0-2.0)'),
      min: 0,
      max: 2,
      step: 0.05,
      placeholder: defaultStrength,
    },
  ]
}

export function needsRelayResponseFormat(ctx: ModelLookupContext): boolean {
  if (ctx.protocol === 'together') return true
  return (
    (ctx.protocol === 'openai-images' || ctx.protocol === 'custom-json') &&
    !!ctx.provider?.baseURL &&
    !isOpenAIUrl(ctx.provider.baseURL) &&
    !isAzureOpenAIUrl(ctx.provider.baseURL)
  )
}

export function resolveFluxFormats(ctx: ModelLookupContext, nativePngJpegOnly = false) {
  if (ctx.protocol === 'together') return getPngJpegFormats()
  if (ctx.protocol === 'bfl' && nativePngJpegOnly) return getPngJpegFormats()
  if (ctx.protocol === 'deepinfra') return getPngJpegFormats()
  return getStandardFormats()
}


export interface BflMetadataSummary {
  id: string | null
  status: string | null
  costCredits: number | null
  costUsd: number | null
  inputMp: number | null
  outputMp: number | null
  seed: number | null
  durationSec: number | null
  upsampledPrompt: string | null
  moderationReasons: string[]
  sampleUrl: string | null
  sampleExpiresAt: string | null
}

/**
 * 09 §9.1 & §9.4.2：解析 BFL result.sample 签名 URL 中的权威过期时间参数 `se=`（Azure SAS SignedExpiry UTC）
 */
export function parseBflSampleExpiry(sampleUrl: string): string | null {
  try {
    const parsed = new URL(sampleUrl.trim())
    const se = parsed.searchParams.get('se')
    if (!se) return null
    const dt = new Date(se)
    return Number.isNaN(dt.getTime()) ? se : dt.toISOString()
  } catch {
    return null
  }
}

/**
 * 09 §9.1 & §9.4.2：提取 BFL 初始响应 / Ready / Moderated 响应中的结构化计费与元数据摘要（1 credit = $0.01 USD）
 */
export function extractBflMetadataSummary(raw: unknown): BflMetadataSummary | null {
  if (!isPlainObject(raw)) return null
  const resultObj = isPlainObject(raw.result) ? raw.result : null
  const detailsObj = isPlainObject(raw.details) ? raw.details : null
  const costCredits = typeof raw.cost === 'number' && Number.isFinite(raw.cost) ? raw.cost : null
  const costUsd = costCredits != null ? Math.round(costCredits * 0.01 * 100000) / 100000 : null
  const sampleUrl = typeof resultObj?.sample === 'string' ? resultObj.sample : null
  const rawReasons =
    detailsObj?.['Moderation Reasons'] ?? detailsObj?.moderation_reasons ?? detailsObj?.reasons
  const moderationReasons = Array.isArray(rawReasons)
    ? rawReasons.map((r) => String(r)).filter(Boolean)
    : []

  const hasSignal =
    typeof raw.id === 'string' ||
    typeof raw.status === 'string' ||
    costCredits != null ||
    sampleUrl != null ||
    moderationReasons.length > 0
  if (!hasSignal) return null

  return {
    id: typeof raw.id === 'string' ? raw.id : null,
    status: typeof raw.status === 'string' ? raw.status : null,
    costCredits,
    costUsd,
    inputMp: typeof raw.input_mp === 'number' && Number.isFinite(raw.input_mp) ? raw.input_mp : null,
    outputMp:
      typeof raw.output_mp === 'number' && Number.isFinite(raw.output_mp) ? raw.output_mp : null,
    seed: typeof resultObj?.seed === 'number' && Number.isFinite(resultObj.seed) ? resultObj.seed : null,
    durationSec:
      typeof resultObj?.duration === 'number' && Number.isFinite(resultObj.duration)
        ? resultObj.duration
        : null,
    upsampledPrompt:
      typeof resultObj?.upsampled_prompt === 'string' && resultObj.upsampled_prompt.trim()
        ? resultObj.upsampled_prompt.trim()
        : null,
    moderationReasons,
    sampleUrl,
    sampleExpiresAt: sampleUrl ? parseBflSampleExpiry(sampleUrl) : null,
  }
}

export interface Flux3InlineBoundingBox {
  id: string
  desc?: string
  bbox?: [number, number, number, number]
  from?: string | null
  src_bbox?: [number, number, number, number] | null
  tgt_bbox?: [number, number, number, number] | null
}

/**
 * 09 §9.3.2 & §9.3.3：按 FLUX 3 Image / FLUX 3 Image Klein 规范将 0–1000 整数网格边界框 JSON 配列拼至 prompt 末尾。
 * 坐标顺序为 [top, left, bottom, right]；编辑模式新增/替换对象须显式传 from: null, src_bbox: null。
 */
export function formatFlux3InlineBboxPrompt(
  prompt: string,
  boxes: Flux3InlineBoundingBox[],
): string {
  const cleanPrompt = prompt.trim()
  if (!boxes.length) return cleanPrompt
  const clampCoord = (n: number) => Math.max(0, Math.min(1000, Math.round(n)))
  const clampBox = (b: [number, number, number, number]): [number, number, number, number] => [
    clampCoord(b[0]),
    clampCoord(b[1]),
    clampCoord(b[2]),
    clampCoord(b[3]),
  ]
  const normalized = boxes.map((item) => {
    const out: Record<string, unknown> = { id: item.id }
    if (item.bbox !== undefined) {
      out.bbox = clampBox(item.bbox)
    } else {
      out.from = item.from === undefined ? null : item.from
      out.src_bbox = item.src_bbox ? clampBox(item.src_bbox) : null
      out.tgt_bbox = item.tgt_bbox ? clampBox(item.tgt_bbox) : null
    }
    if (item.desc !== undefined) out.desc = item.desc
    return out
  })
  return cleanPrompt ? `${cleanPrompt} ${JSON.stringify(normalized)}` : JSON.stringify(normalized)
}

// ============================================================================
// 独立协议 1：BFL FLUX 3.1 Image（最新旗舰：15 档分辨率、mode、三态 grounding、mask、bounding_boxes、无 seed、无 16px 限制）
// ============================================================================
