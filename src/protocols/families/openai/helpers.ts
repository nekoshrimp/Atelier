import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import {
  isAzureOpenAIUrl,
  isGoogleOpenAiCompatUrl,
  isOpenAIUrl,
} from '../../endpoints'
import {
  clampGifFrames,
  computeImageSize,
  hasCustomGptImageSizes,
  isGptImage26,
  parseGptImageModel,
  validCustomGptImageSize,
} from '../../gptImage'
import { ApiError } from '../../http'
import {
  getStandardFormats,
  isPlainObject,
  type ModelControlSpec,
  type ModelLookupContext,
  type OptionItem,
} from '../../shared'
import type { GenerateContext } from '../../types'

export function isOpenAiRelayCtx(ctx: ModelLookupContext): boolean {
  return (
    (ctx.protocol === 'openai-images' || ctx.protocol === 'custom-json') &&
    !!ctx.provider?.baseURL &&
    !isOpenAIUrl(ctx.provider.baseURL) &&
    !isAzureOpenAIUrl(ctx.provider.baseURL) &&
    !isGoogleOpenAiCompatUrl(ctx.provider.baseURL)
  )
}

export function getImage26Formats(): OptionItem[] {
  return [
    ...getStandardFormats(),
    { value: 'gif', label: tr('GIF 动图', 'GIF') },
    { value: 'svg', label: tr('SVG 矢量', 'SVG') },
  ]
}

export function makeComplexityControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'complexity',
    label: tr('构图推理复杂度 (complexity)', 'Complexity'),
    options: [
      { value: '', label: tr('默认 (High)', 'Default (High)') },
      { value: 'low', label: tr('Low 极速', 'Low (Fast)') },
      { value: 'medium', label: tr('Medium 均衡', 'Medium') },
      { value: 'high', label: tr('High 精细布局', 'High (Detailed)') },
    ],
  }
}

export function makeBackgroundControl(allowTransparent = true): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'background',
    label: tr('背景模式 (background)', 'Background'),
    options: allowTransparent
      ? [
          { value: '', label: tr('默认', 'Default') },
          { value: 'auto', label: 'Auto' },
          { value: 'transparent', label: tr('透明底 (PNG/WebP)', 'Transparent (PNG/WebP)') },
          { value: 'opaque', label: tr('不透明', 'Opaque') },
        ]
      : [
          { value: '', label: tr('默认', 'Default') },
          { value: 'auto', label: 'Auto' },
          { value: 'opaque', label: tr('不透明', 'Opaque') },
        ],
  }
}

export function makeMarkupModeControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'editMaskMode',
    label: tr('参考图涂抹层模式', 'Markup / Mask Mode'),
    options: [
      {
        value: '',
        label: tr('Markup 透明标注指引 (2.5/2.6 推荐)', 'Markup Visual Guide (2.5/2.6)'),
      },
      { value: 'mask', label: tr('Mask 传统镂空局部重绘', 'Traditional Alpha Mask') },
    ],
  }
}

export const GPT_1X_RATIO_MAP: Record<string, string> = {
  '1:1': '1024x1024',
  '3:2': '1536x1024',
  '16:9': '1536x1024',
  '4:3': '1536x1024',
  '2:3': '1024x1536',
  '9:16': '1024x1536',
  '3:4': '1024x1536',
}

export function resolveOpenAiPixelSize(ctx: GenerateContext): string | null {
  const { params, model, refImages } = ctx
  if (params.size && params.size.trim()) return params.size.trim()
  // GIF 模式下不自动套 1024x1024（9 帧会直接超过 8.29M 精灵图总像素上限导致 400），留空让 API 自动选最优帧尺寸
  if (params.outputFormat === 'gif') return null
  if (hasCustomGptImageSizes(model)) {
    if (
      (!params.ratio || params.ratio === 'auto') &&
      (!params.resolution || params.resolution.toLowerCase() === '1k') &&
      refImages.length === 0
    ) {
      return null
    }
    const computed = computeImageSize(
      params.ratio || 'auto',
      params.resolution || '1k',
      model,
      refImages[0] || null,
    )
    if (computed && validCustomGptImageSize(computed)) {
      return computed
    }
    return null
  }
  if (params.ratio && params.ratio !== 'auto') {
    if (parseGptImageModel(model)?.major === 1) {
      return GPT_1X_RATIO_MAP[params.ratio] || '1024x1024'
    }
    return computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null)
  }
  return null
}

export function sanitizeSafetyIdentifier(raw?: string): string | null {
  const clean = (raw || '').trim()
  return clean ? clean.slice(0, 128) : null
}

export function isGptImageModelName(model: string): boolean {
  return !!parseGptImageModel(model)
}

export function isDalleModelName(model: string): boolean {
  const slug = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  return /^dall-e-[23](?:$|[-:@])/.test(slug)
}

export const GPT_ALLOWED_REF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp'])
export const MAX_GIF_SPRITE_PIXELS = 8_294_400
export const GPT_MAX_PROMPT_CHARS = 32_000
export const DALLE3_MAX_PROMPT_CHARS = 4_000
export const DALLE2_MAX_PROMPT_CHARS = 1_000

export function validateGptImage26Constraints(ctx: GenerateContext): void {
  const { model, prompt, params, refImages, markup, provider } = ctx
  const parsed = parseGptImageModel(model)
  if (!parsed) return

  if (prompt.length > GPT_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `GPT Image 提示词最长支持 ${GPT_MAX_PROMPT_CHARS} 字符（当前 ${prompt.length} 字符）`,
        `GPT Image prompts support at most ${GPT_MAX_PROMPT_CHARS} characters (got ${prompt.length})`,
      ),
    )
  }

  if (refImages.length > 16) {
    throw new ApiError(
      'reference',
      tr(
        'GPT Image 单次最多支持传入 16 张参考图',
        'GPT Image accepts at most 16 reference images per request',
      ),
    )
  }
  for (const img of refImages) {
    if (img.blob.size >= 50 * 1024 * 1024) {
      throw new ApiError(
        'reference',
        tr(
          'GPT Image 单张参考图大小必须小于 50MB',
          'Each GPT Image reference image must be under 50MB',
        ),
      )
    }
    if (img.mime && !GPT_ALLOWED_REF_MIMES.has(img.mime.toLowerCase())) {
      throw new ApiError(
        'reference',
        tr(
          'GPT Image 仅支持 PNG / JPEG / WebP 作为输入参考图（不支持 SVG / GIF）',
          'GPT Image only accepts PNG, JPEG, or WebP as input reference images (no SVG or GIF)',
        ),
      )
    }
  }

  const manualSize = params.size?.trim() || ''
  if (isGptImage26(model)) {
    // 01 §1.3.1 & R5：GIF 支持 edits 静态参考图引导，但禁止传入传统 mask
    if (params.outputFormat === 'gif' && !!markup && params.editMaskMode === 'mask') {
      throw new ApiError(
        'configuration',
        tr(
          'GPT Image 2.6 的 GIF 动图输出不支持传统局部重绘蒙版 (mask)，请移除蒙版、改用 Markup 或切换 PNG/WebP',
          'GPT Image 2.6 GIF output does not support mask inpainting. Remove mask or switch to PNG/WebP.',
        ),
      )
    }
    if (params.outputFormat === 'gif' && manualSize && manualSize.toLowerCase() !== 'auto') {
      const m = /^(\d+)x(\d+)$/i.exec(manualSize)
      if (!m) {
        throw new ApiError(
          'configuration',
          tr(
            `自定义尺寸 "${manualSize}" 格式无效，须为 "auto" 或 16 倍数 "宽x高"（例如 896x896）`,
            `Invalid custom size "${manualSize}". Use "auto" or a 16px-multiple "WIDTHxHEIGHT" (e.g. 896x896).`,
          ),
        )
      }
      const w = Number(m[1])
      const h = Number(m[2])
      const frames = params.frameCount != null ? clampGifFrames(params.frameCount) : 9
      const effectiveN =
        provider?.protocol === 'responses-image' ? 1 : Math.max(1, Math.min(10, Number(params.n) || 1))
      const maxEdge = Math.max(w, h)
      const minEdge = Math.min(w, h)
      if (
        !(w > 0 && h > 0) ||
        w % 16 !== 0 ||
        h % 16 !== 0 ||
        maxEdge > 3840 ||
        maxEdge / minEdge > 3 ||
        w * h * frames * effectiveN > MAX_GIF_SPRITE_PIXELS
      ) {
        throw new ApiError(
          'configuration',
          tr(
            `GIF 总像素 (${effectiveN > 1 ? `${effectiveN} 张 × ` : ''}${frames} 帧 × ${w}×${h}) 超出 8.29M 像素上限、单边超 3840、比例超 3:1 或非 16 倍数，请调小尺寸/帧数或留空使用 auto`,
            `GIF pixel budget (${effectiveN > 1 ? `${effectiveN} × ` : ''}${frames} frames × ${w}×${h}) exceeds 8.29M pixels, 3840px edge, 3:1 aspect ratio, or 16px multiple rule.`,
          ),
        )
      }
      return
    }
  }

  // GPT Image 2 / 2.5 / 2.6 非 GIF 模式下校验手填自定义像素尺寸（含拒绝 3840x3840 等超总像素组合）
  if (hasCustomGptImageSizes(model) && manualSize && !validCustomGptImageSize(manualSize)) {
    throw new ApiError(
      'configuration',
      tr(
        `GPT Image 2.x 自定义尺寸 "${manualSize}" 不合规：宽高均须为 16 倍数、单边 ≤3840、总像素 655,360–8,294,400（最大 3840x2160 / 2160x3840，不可 3840x3840）、比例 1:3–3:1`,
        `Invalid GPT Image 2.x custom size "${manualSize}": width & height must be multiples of 16, max edge <= 3840, total pixels 655,360–8,294,400 (max 3840x2160 / 2160x3840), aspect ratio 1:3–3:1.`,
      ),
    )
  }
}


export interface ResponsesUsageSummary {
  mainline: {
    inputTokens: number
    outputTokens: number
    cachedTokens: number
    reasoningTokens: number
    totalTokens: number
  } | null
  imageGen: Record<string, unknown> | null
  svgUsages: Record<string, unknown>[]
}

/**
 * 04 §4.5.1 & §4.6.1：三层 Token 核算解析（兼容 NewAPI / Chat 反代回退的 prompt_tokens / completion_tokens 命名）
 */
export function extractResponsesUsageSummary(raw: unknown): ResponsesUsageSummary {
  if (!isPlainObject(raw)) {
    return { mainline: null, imageGen: null, svgUsages: [] }
  }
  const usage = isPlainObject(raw.usage) ? raw.usage : null
  let mainline: ResponsesUsageSummary['mainline'] = null
  if (usage) {
    const inputDetails = isPlainObject(usage.input_tokens_details)
      ? usage.input_tokens_details
      : isPlainObject(usage.prompt_tokens_details)
        ? usage.prompt_tokens_details
        : null
    const outputDetails = isPlainObject(usage.output_tokens_details)
      ? usage.output_tokens_details
      : isPlainObject(usage.completion_tokens_details)
        ? usage.completion_tokens_details
        : null
    const inputTokens = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0) || 0
    const outputTokens = Number(usage.output_tokens ?? usage.completion_tokens ?? 0) || 0
    const cachedTokens = Number(inputDetails?.cached_tokens ?? 0) || 0
    const reasoningTokens = Number(outputDetails?.reasoning_tokens ?? 0) || 0
    const totalTokens = Number(usage.total_tokens ?? inputTokens + outputTokens) || 0
    mainline = { inputTokens, outputTokens, cachedTokens, reasoningTokens, totalTokens }
  }
  const toolUsage = isPlainObject(raw.tool_usage) ? raw.tool_usage : null
  const imageGen = toolUsage && isPlainObject(toolUsage.image_gen) ? toolUsage.image_gen : null
  const svgUsages: Record<string, unknown>[] = []
  if (Array.isArray(raw.output)) {
    for (const item of raw.output) {
      if (isPlainObject(item) && isPlainObject(item.svg_usage)) {
        svgUsages.push(item.svg_usage)
      }
    }
  }
  return { mainline, imageGen, svgUsages }
}

/**
 * Responses API (`/v1/responses`) 专属序列化器（04 章节全量对齐）：
 * 双层模型架构、区域数据驻留与停服守卫、SVG/GIF/遮罩同格式转码、SSE 静默断流防护、background 异步轮询与游标续传。
 */

export const GPT_2_RATIOS_BASE = [
  'auto',
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '2:1',
  '1:2',
  '3:1',
  '1:3',
]

export const GPT_2_OPENROUTER_RATIOS = [...GPT_2_RATIOS_BASE, '4:5', '5:4', '21:9']

export const GPT_54_IMAGE_2_RATIOS = [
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
]

export function makeOpenRouterStreamControl(hideOnGif = false): ModelControlSpec {
  return {
    kind: 'boolean',
    key: 'streamOutput',
    label: tr('原生 SSE 流式输出 (stream)', 'Native SSE Streaming (stream)'),
    allowDefault: true,
    trueLabel: tr('开启流式', 'On'),
    falseLabel: tr('关闭', 'Off'),
    ...(hideOnGif ? { visibleWhen: (p: GenerationParams) => p.outputFormat !== 'gif' } : {}),
  }
}

/**
 * 01 §1.6.2：NewAPI / OneAPI 通义千问百炼 `qwen-image` / `qwen-image-edit` 混合桥接执行器
 * 挂载端点为 OpenAI 路径 `/v1/images/generations` 与 `/v1/images/edits`（均为 JSON），
 * 请求体采用百炼原生 `{ model, input: { messages }, parameters: { size: "W*H", ... } }`，响应为标准 OpenAI `data[]`。
 */
