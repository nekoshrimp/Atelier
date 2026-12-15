import { tr } from '@/lib/i18n'
import { isGeminiDevApiV1Url } from '../../endpoints'
import { isNanoBanana3 } from '../../gptImage'
import { ApiError } from '../../http'
import {
  getPngJpegFormats,
  getStandardFormats,
  isPlainObject,
  type ModelControlSpec,
  type ModelLookupContext,
  type OptionItem,
} from '../../shared'
import type { GenerateContext } from '../../types'

export const GEMINI_BASE_RATIOS = [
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

export const GEMINI_ULTRAWIDE_RATIOS = [...GEMINI_BASE_RATIOS, '4:1', '1:4', '8:1', '1:8']

export const IMAGEN_CAPABILITY_EDIT_MODES: OptionItem[] = [
  { value: '', label: tr('自动（有蒙版默认插入）', 'Auto (Inpaint Insert w/ mask)') },
  { value: 'EDIT_MODE_INPAINT_INSERTION', label: tr('蒙版插入 (INPAINT_INSERTION)', 'Inpaint Insertion') },
  { value: 'EDIT_MODE_INPAINT_REMOVAL', label: tr('蒙版消除 (INPAINT_REMOVAL)', 'Inpaint Removal') },
  { value: 'EDIT_MODE_OUTPAINT', label: tr('画面外扩 (OUTPAINT)', 'Outpaint') },
  { value: 'EDIT_MODE_BGSWAP', label: tr('主体换背景 (BGSWAP)', 'Background Swap') },
  { value: 'EDIT_MODE_CONTROLLED_EDITING', label: tr('控制图编辑 (CONTROLLED)', 'Controlled Editing') },
  { value: 'EDIT_MODE_STYLE', label: tr('风格定制 (STYLE)', 'Style Customization') },
  { value: 'EDIT_MODE_PRODUCT_IMAGE', label: tr('商品图编辑 (PRODUCT_IMAGE)', 'Product Image') },
  { value: 'EDIT_MODE_DEFAULT', label: tr('默认模式 (DEFAULT)', 'Default') },
]


export function getGeminiFormats(ctx: ModelLookupContext): OptionItem[] {
  if (ctx.protocol === 'deepinfra') return []
  // 11 §11.3.2.2：Replicate 全系 Nano Banana / Gemini 2.5 仅支持 jpg / png（严禁 webp）
  if (ctx.protocol === 'replicate') return getPngJpegFormats()
  if (ctx.protocol === 'google-gemini') {
    // 05 §5.1.1 & §5.3.3 C：Gemini Developer API /v1 的 responseFormat.image 仅支持 IMAGE_JPEG；
    // Gemini Developer API /v1beta（responseFormat.image）与 Vertex AI（imageOutputOptions）均支持 PNG 与 JPEG（均不支持 WebP）
    if (ctx.provider?.baseURL && isGeminiDevApiV1Url(ctx.provider.baseURL)) {
      return [
        { value: '', label: tr('默认', 'Default') },
        { value: 'jpeg', label: 'JPEG' },
      ]
    }
    return getPngJpegFormats()
  }
  return getStandardFormats()
}

export function makeGeminiStreamControl(): ModelControlSpec {
  return {
    kind: 'boolean',
    key: 'streamOutput',
    label: tr('SSE 流式输出 (4K/8K 防超时)', 'SSE Streaming (4K/8K timeout-safe)'),
    allowDefault: true,
    trueLabel: tr('开启流式', 'On'),
    falseLabel: tr('关闭', 'Off'),
  }
}

export function makeGeminiChatStreamControl(): ModelControlSpec {
  return {
    kind: 'boolean',
    key: 'streamOutput',
    label: tr('SSE 流式输出 (stream)', 'SSE Streaming (stream)'),
    allowDefault: true,
    trueLabel: tr('开启流式', 'On'),
    falseLabel: tr('关闭', 'Off'),
  }
}

export function makeGeminiMediaResolutionControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'mediaResolution',
    label: tr('输入图采样分辨率 (mediaResolution)', 'Input Media Resolution'),
    options: [
      { value: '', label: tr('默认', 'Default') },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'ultra_high', label: tr('Ultra High (单 Part)', 'Ultra High (Per-Part)') },
    ],
  }
}

export function makeProminentPeopleControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'prominentPeople',
    label: tr('公众人物策略 (Vertex AI)', 'Prominent People (Vertex AI)'),
    options: [
      { value: '', label: tr('默认', 'Default') },
      { value: 'ALLOW_PROMINENT_PEOPLE', label: tr('允许', 'Allow') },
      { value: 'BLOCK_PROMINENT_PEOPLE', label: tr('禁止名人', 'Block') },
    ],
  }
}

export function makeGeminiThinkingControls(
  levels: ('minimal' | 'medium' | 'high')[] | null,
  defaultLabel = 'Medium',
  includeThoughtsControl = true,
): ModelControlSpec[] {
  const levelMeta: Record<'minimal' | 'medium' | 'high', OptionItem> = {
    minimal: { value: 'minimal', label: tr('Minimal 极速', 'Minimal (Fast)') },
    medium: { value: 'medium', label: tr('Medium 均衡', 'Medium') },
    high: { value: 'high', label: tr('High 深度排版/逻辑', 'High (Layout & Logic)') },
  }
  return [
    ...(levels && levels.length > 0
      ? [
          {
            kind: 'pills' as const,
            key: 'thinkingLevel' as const,
            label: tr('构图推理深度 (thinkingLevel)', 'Thinking Level'),
            options: [
              { value: '', label: tr(`默认 (${defaultLabel})`, `Default (${defaultLabel})`) },
              ...levels.map((l) => levelMeta[l]),
            ],
          },
        ]
      : []),
    ...(includeThoughtsControl
      ? [
          {
            kind: 'boolean' as const,
            key: 'includeThoughts' as const,
            label: tr('回传推理摘要 (includeThoughts)', 'Include Thought Summary'),
            allowDefault: true,
            falseLabel: tr('关闭', 'Off'),
            trueLabel: tr('开启', 'On'),
          },
        ]
      : []),
  ]
}

export function makeGeminiGroundingControls(allowImageSearch: boolean): ModelControlSpec[] {
  return [
    {
      kind: 'boolean',
      key: 'groundingSearch',
      label: tr('联网网页搜索接地 (Google Search)', 'Google Web Search Grounding'),
      allowDefault: false,
      falseLabel: tr('关闭', 'Off'),
      trueLabel: tr('开启网页检索', 'Web Search'),
    },
    ...(allowImageSearch
      ? [
          {
            kind: 'boolean' as const,
            key: 'imageSearch' as const,
            label: tr('联网图片检索接地 (Image Search)', 'Google Image Search Grounding'),
            allowDefault: false,
            falseLabel: tr('关闭', 'Off'),
            trueLabel: tr('开启搜图参考', 'Image Search'),
          },
        ]
      : []),
  ]
}


export function isOfficialNanoBananaTask(task?: string): task is 'UPSCALE' | 'SVG_LAYERING' {
  return task === 'UPSCALE' || task === 'SVG_LAYERING'
}

export function validateNanoBanana3Constraints(ctx: GenerateContext): void {
  const { model, params, refImages, markup } = ctx
  if (!isNanoBanana3(model)) return
  if (params.imageTask === 'UPSCALE' && refImages.length === 0) {
    throw new ApiError(
      'reference',
      tr(
        'Nano Banana 3 的「无损超分 (UPSCALE)」需要先添加至少 1 张参考底图',
        'Nano Banana 3 Lossless Upscale (UPSCALE) requires at least 1 reference image',
      ),
    )
  }
  if (params.imageTask === 'LAYER_DECOMPOSITION' && refImages.length === 0 && !ctx.prompt.trim()) {
    throw new ApiError(
      'reference',
      tr(
        'Nano Banana 3 的「多图层元素拆解」需要先添加参考底图或填写画面描述提示词',
        'Nano Banana 3 Layer Decomposition requires a reference image or a generation prompt',
      ),
    )
  }
  if (isOfficialNanoBananaTask(params.imageTask)) {
    if (markup && refImages.length > 0) {
      throw new ApiError(
        'configuration',
        tr(
          `Nano Banana 3 的 ${params.imageTask} 管线任务不能与二值蒙版 (MASK) 涂抹层同时使用（官方接口会报 400），请先清除涂抹蒙版或切回标准改图`,
          `Nano Banana 3 ${params.imageTask} cannot be combined with a binary MASK overlay (returns HTTP 400). Clear the mask or switch to standard editing.`,
        ),
      )
    }
    if (params.groundingSearch === true || params.imageSearch === true) {
      throw new ApiError(
        'configuration',
        tr(
          `Nano Banana 3 的 ${params.imageTask} 管线任务不能与 Google 联网/搜图接地同时开启，请先关闭搜索接地或切回标准生图`,
          `Nano Banana 3 ${params.imageTask} cannot be combined with Google Search / Image Search grounding. Disable grounding or switch to standard generation.`,
        ),
      )
    }
  }
  if (refImages.length > 14) {
    throw new ApiError(
      'reference',
      tr(
        'Nano Banana 3 单次最多支持传入 14 张参考图',
        'Nano Banana 3 accepts at most 14 reference images per request',
      ),
    )
  }
}

export function resolveGeminiEffectivePrompt(ctx: GenerateContext): string {
  const clean = ctx.prompt.trim()
  if (isNanoBanana3(ctx.model)) {
    if (ctx.params.imageTask === 'UPSCALE' && !clean) {
      return 'Upscale this image while preserving exact composition, lighting, and fine details.'
    }
    if (ctx.params.imageTask === 'LAYER_DECOMPOSITION') {
      if (!clean) {
        return 'Decompose this image into 3 to 6 clean, full-canvas RGBA layers, separating the inpainted background plate, main subjects, text, and foreground elements.'
      }
      if (!/(?:layer|decompos|分层|拆解|拆层)/i.test(clean)) {
        return `${clean}\n\nOutput as 3 to 6 separate full-canvas RGBA raster layers (inpainted background plate, isolated subjects, foreground/text elements).`
      }
    }
  }
  return clean || ctx.prompt
}

export function resolveGeminiTimeoutMs(ctx: GenerateContext): number {
  const base = ctx.provider.requestTimeoutMs
  const res = String(ctx.params.resolution || '').toLowerCase()
  const heavy =
    res === '8k' ||
    res === '4k' ||
    ctx.params.thinkingLevel === 'high' ||
    ctx.params.imageTask === 'UPSCALE' ||
    ctx.params.imageTask === 'SVG_LAYERING' ||
    ctx.params.imageTask === 'LAYER_DECOMPOSITION'
  return heavy ? Math.max(base, 300000) : base
}


export interface GeminiMetadataSummary {
  modelVersion?: string
  responseId?: string
  serviceTier?: string
  trafficType?: string
  promptTokenCount?: number
  candidatesTokenCount?: number
  thoughtsTokenCount?: number
  cachedContentTokenCount?: number
  totalTokenCount?: number
  thoughtSignatures: string[]
  webSearchQueries: string[]
  imageSearchQueries: string[]
  groundingSources: { uri: string; title?: string; imageUri?: string; domain?: string }[]
  searchEntryPointHtml?: string
  continuationToken?: string
}

/**
 * 05 §5.5.1 & §5.5.4：解析 Gemini generateContent 与 Interactions API 响应中的计费明细、
 * trafficType / serviceTier、thoughtSignatures 与 Google Search / Image Search Grounding 溯源信息。
 */
export function extractGeminiMetadataSummary(raw: unknown): GeminiMetadataSummary | null {
  if (!isPlainObject(raw)) return null
  const thoughtSignatures: string[] = []
  const webSearchQueries: string[] = []
  const imageSearchQueries: string[] = []
  const groundingSources: { uri: string; title?: string; imageUri?: string; domain?: string }[] = []
  let searchEntryPointHtml: string | undefined

  const summary: GeminiMetadataSummary = {
    thoughtSignatures,
    webSearchQueries,
    imageSearchQueries,
    groundingSources,
  }

  let hasData = false
  if (typeof raw.modelVersion === 'string') {
    summary.modelVersion = raw.modelVersion
    hasData = true
  } else if (typeof raw.model === 'string') {
    summary.modelVersion = raw.model
    hasData = true
  }
  if (typeof raw.responseId === 'string') {
    summary.responseId = raw.responseId
    hasData = true
  } else if (typeof raw.id === 'string') {
    summary.responseId = raw.id
    hasData = true
  }
  if (typeof raw.continuation_token === 'string' && raw.continuation_token) {
    summary.continuationToken = raw.continuation_token
    hasData = true
  }

  if (isPlainObject(raw.usageMetadata)) {
    const u = raw.usageMetadata
    hasData = true
    if (typeof u.promptTokenCount === 'number') summary.promptTokenCount = u.promptTokenCount
    if (typeof u.candidatesTokenCount === 'number') {
      summary.candidatesTokenCount = u.candidatesTokenCount
    }
    if (typeof u.thoughtsTokenCount === 'number') summary.thoughtsTokenCount = u.thoughtsTokenCount
    if (typeof u.cachedContentTokenCount === 'number') {
      summary.cachedContentTokenCount = u.cachedContentTokenCount
    }
    if (typeof u.totalTokenCount === 'number') summary.totalTokenCount = u.totalTokenCount
    if (typeof u.serviceTier === 'string') summary.serviceTier = u.serviceTier
    if (typeof u.trafficType === 'string') summary.trafficType = u.trafficType
  } else if (isPlainObject(raw.usage)) {
    const u = raw.usage
    hasData = true
    if (typeof u.total_input_tokens === 'number') summary.promptTokenCount = u.total_input_tokens
    if (typeof u.total_output_tokens === 'number') {
      summary.candidatesTokenCount = u.total_output_tokens
    }
    if (typeof u.total_thought_tokens === 'number') {
      summary.thoughtsTokenCount = u.total_thought_tokens
    }
    if (typeof u.total_cached_tokens === 'number') {
      summary.cachedContentTokenCount = u.total_cached_tokens
    }
    if (typeof u.total_tokens === 'number') summary.totalTokenCount = u.total_tokens
  }

  if (Array.isArray(raw.candidates)) {
    for (const c of raw.candidates as Record<string, unknown>[]) {
      const content = c?.content as Record<string, unknown> | undefined
      if (Array.isArray(content?.parts)) {
        for (const p of content.parts as Record<string, unknown>[]) {
          if (typeof p?.thoughtSignature === 'string' && p.thoughtSignature) {
            thoughtSignatures.push(p.thoughtSignature)
            hasData = true
          }
        }
      }
      const gm = c?.groundingMetadata as Record<string, unknown> | undefined
      if (isPlainObject(gm)) {
        hasData = true
        if (Array.isArray(gm.webSearchQueries)) {
          for (const q of gm.webSearchQueries) {
            if (typeof q === 'string' && q) webSearchQueries.push(q)
          }
        }
        if (Array.isArray(gm.imageSearchQueries)) {
          for (const q of gm.imageSearchQueries) {
            if (typeof q === 'string' && q) imageSearchQueries.push(q)
          }
        }
        if (
          isPlainObject(gm.searchEntryPoint) &&
          typeof gm.searchEntryPoint.renderedContent === 'string'
        ) {
          searchEntryPointHtml = gm.searchEntryPoint.renderedContent
        }
        if (Array.isArray(gm.groundingChunks)) {
          for (const chunk of gm.groundingChunks as Record<string, unknown>[]) {
            if (isPlainObject(chunk?.web) && typeof chunk.web.uri === 'string') {
              groundingSources.push({
                uri: chunk.web.uri,
                ...(typeof chunk.web.title === 'string' ? { title: chunk.web.title } : {}),
              })
            } else if (isPlainObject(chunk?.image)) {
              const sourceUri =
                typeof chunk.image.sourceUri === 'string'
                  ? chunk.image.sourceUri
                  : typeof chunk.image.uri === 'string'
                    ? chunk.image.uri
                    : ''
              if (sourceUri) {
                groundingSources.push({
                  uri: sourceUri,
                  ...(typeof chunk.image.title === 'string' ? { title: chunk.image.title } : {}),
                  ...(typeof chunk.image.imageUri === 'string'
                    ? { imageUri: chunk.image.imageUri }
                    : {}),
                  ...(typeof chunk.image.domain === 'string' ? { domain: chunk.image.domain } : {}),
                })
              }
            }
          }
        }
      }
    }
  }

  if (Array.isArray(raw.steps)) {
    for (const step of raw.steps as Record<string, unknown>[]) {
      if (typeof step?.signature === 'string' && step.signature) {
        thoughtSignatures.push(step.signature)
        hasData = true
      }
    }
  }

  if (searchEntryPointHtml) summary.searchEntryPointHtml = searchEntryPointHtml
  return hasData ? summary : null
}

