import {
  DEFAULT_GENERATION_PARAMS,
  type GenerationParams,
  type ProtocolId,
  type ProviderConfig,
} from '@/types/studio'
import { tr } from '@/lib/i18n'
import { isNanoBanana3 } from './gptImage'
import {
  ApiError,
  extractGenericImages,
  extractGenericRevisedPrompt,
  safeSnippet,
  type RequestHooks,
} from './http'
import type { AdapterResult, GenerateContext } from './types'

export interface OptionItem {
  value: string
  label: string
}

export type ControlParamKey =
  | 'size'
  | 'background'
  | 'moderation'
  | 'inputFidelity'
  | 'outputCompression'
  | 'style'
  | 'styleWeight'
  | 'complexity'
  | 'frameCount'
  | 'frameDurationMs'
  | 'editMaskMode'
  | 'promptRewriter'
  | 'svgModel'
  | 'svgReasoningEffort'
  | 'responsesHostModel'
  | 'responsesToolModel'
  | 'responsesAction'
  | 'responsesBackground'
  | 'partialImages'
  | 'safetyIdentifier'
  | 'responseFormat'
  | 'personGeneration'
  | 'prominentPeople'
  | 'mediaResolution'
  | 'thinkingLevel'
  | 'includeThoughts'
  | 'imageTask'
  | 'autoAspectRatio'
  | 'groundingSearch'
  | 'imageSearch'
  | 'imagenEditMode'
  | 'enhanceInputImage'
  | 'watermark'
  | 'promptExtend'
  | 'promptExtendMode'
  | 'enableThinking'
  | 'optimizePromptMode'
  | 'thinkingMode'
  | 'sequentialMode'
  | 'maxImages'
  | 'enableInterleave'
  | 'bboxList'
  | 'dashscopeAsync'
  | 'wanxEditFunction'
  | 'upscaleFactor'
  | 'isSketch'
  | 'expandScale'
  | 'refMode'
  | 'mtSourceLang'
  | 'mtTargetLang'
  | 'mtImageUrl'
  | 'mtImageSegment'
  | 'klingSkill'
  | 'klingLength'
  | 'textRecognition'
  | 'streamOutput'
  | 'xaiDeferred'
  | 'raw'
  | 'safetyTolerance'
  | 'disableSafetyChecker'
  | 'bflMode'
  | 'bflGrounding'
  | 'bflFinetuneId'
  | 'bflFinetuneStrength'
  | 'bflDilatePixels'
  | 'bflOutpaintOffset'
  | 'bflAutoCrop'
  | 'bflExpandPadding'
  | 'imagePromptStrength'
  | 'steps'
  | 'guidanceScale'
  | 'strength'
  | 'renderingSpeed'
  | 'substyle'
  | 'styleId'
  | 'styleMatch'
  | 'recraftRefMode'
  | 'paletteColors'
  | 'bgColor'
  | 'recraftUpscale'
  | 'recraftArtisticLevel'
  | 'recraftNoText'
  | 'recraftTextLayout'
  | 'recraftOutpaintExpand'
  | 'recraftZoomOutPercentage'
  | 'recraftVectorizeVersion'
  | 'recraftShapeStacking'
  | 'recraftRefinement'
  | 'zdr'
  | 'seed'
  | 'negativePrompt'

export interface PillsControlSpec {
  kind: 'pills'
  key: ControlParamKey
  label: string
  options: OptionItem[]
  visibleWhen?: (params: GenerationParams) => boolean
}

export interface BooleanControlSpec {
  kind: 'boolean'
  key: ControlParamKey
  label: string
  allowDefault?: boolean
  trueLabel?: string
  falseLabel?: string
  visibleWhen?: (params: GenerationParams) => boolean
}

export interface NumberControlSpec {
  kind: 'number'
  key: ControlParamKey
  label: string
  min?: number
  max?: number
  step?: number
  placeholder?: string
  visibleWhen?: (params: GenerationParams) => boolean
}

export interface TextControlSpec {
  kind: 'text'
  key: ControlParamKey
  label: string
  placeholder?: string
  fullWidth?: boolean
  /** 渲染在输入框旁的常用快捷预设（点击填入，再次点击清空回退默认） */
  presets?: OptionItem[]
  visibleWhen?: (params: GenerationParams) => boolean
}

export type ModelControlSpec =
  | PillsControlSpec
  | BooleanControlSpec
  | NumberControlSpec
  | TextControlSpec

export interface ModelParamSchema<
  TSpecParams extends Partial<GenerationParams> = Partial<GenerationParams>,
> {
  /** 单模型专属协议标识（如 openai:gpt-image-2.6、gemini:nano-banana-3、bfl:flux-3-image） */
  specId?: string
  /** 是否为已独立建档特调适配的模型；false 时在界面明确标示「暂未特调适配」并仅提供原始 JSON 大框 */
  adapted: boolean
  familyLabel: string
  sizeMode: 'ratio-res' | 'fixed-sizes' | 'ratio-only' | 'res-only' | 'none'
  ratios: string[]
  resolutions: string[]
  fixedSizes: OptionItem[]
  qualities: OptionItem[]
  formats: OptionItem[]
  maxCount: number
  supportsImage26Extras: boolean
  controls: ModelControlSpec[]
  /** 单模型专属精简扁平默认值（仅含该模型真正支持的字段，无跨模型僵尸空键） */
  defaults: TSpecParams
}

export interface ModelLookupContext {
  protocol: ProtocolId
  provider: Pick<ProviderConfig, 'protocol' | 'baseURL'> | null | undefined
  model: string
  lower: string
  slug: string
  /** 按 `/` 拆分的全部小写路径段，兼容多级中转/网关前缀（如 `fal-ai/minimax/image-01`） */
  segments: string[]
  /** 最末段模型名 */
  leaf: string
}

/** 判断多段路径中是否存在以给定前缀开头的路径段 */
export function hasSegmentPrefix(segments: string[], prefix: string): boolean {
  const p = prefix.toLowerCase()
  return segments.some((seg) => seg.startsWith(p))
}

/**
 * 「一模型一独立协议」五位一体契约：
 * 每个模型拥有各自独立的匹配器（带显式优先级）、精简扁平参数面板 Schema、
 * 参数互斥收敛 `sanitizePatch`、底栏摘要 `summarize` 与原生请求执行器，互不混用、零交叉污染。
 */
export interface IsolatedModelSpec<
  TSpecParams extends Partial<GenerationParams> = Partial<GenerationParams>,
> {
  id: string
  /** 显式匹配优先级（数值越高越先匹配；缺省为 0，同优先级维持注册表声明顺序） */
  priority?: number
  matches: (ctx: ModelLookupContext) => boolean
  buildSchema: (ctx: ModelLookupContext) => ModelParamSchema<TSpecParams>
  /** 单模型参数互斥与联动收敛逻辑（返回收敛后的 patch 字段） */
  sanitizePatch?: (
    schema: ModelParamSchema<TSpecParams>,
    current: GenerationParams,
    patch: Partial<GenerationParams>,
  ) => Partial<GenerationParams>
  /** 单模型底栏状态摘要专属徽章列表（追加在通用尺寸/格式/画质之后、张数/+JSON 之前） */
  summarize?: (schema: ModelParamSchema<TSpecParams>, params: GenerationParams) => string[]
  /** 当渠道为该模型所属的官方/直连协议时，使用此模型专属的独立请求序列化器 */
  nativeProtocols?: ProtocolId[]
  executeNative?: (ctx: GenerateContext) => Promise<AdapterResult>
}

/** 透明背景与非透明格式（JPEG / GIF / SVG）互斥联动公共小工具，供支持 transparent 的模型 Spec 按需调用 */
export function applyTransparentFormatMutex(
  current: GenerationParams,
  patch: Partial<GenerationParams>,
  out: Partial<GenerationParams>,
): void {
  const next = { ...current, ...out }
  if (
    next.background === 'transparent' &&
    (next.outputFormat === 'jpeg' || next.outputFormat === 'gif' || next.outputFormat === 'svg')
  ) {
    if (patch.background === 'transparent') {
      out.outputFormat = 'png'
    } else if (patch.outputFormat === 'jpeg') {
      out.background = 'opaque'
    } else if (patch.outputFormat === 'gif' || patch.outputFormat === 'svg') {
      out.background = ''
    }
  }
}

export const CLEAN_DEFAULTS: GenerationParams = {
  ...DEFAULT_GENERATION_PARAMS,
  ratio: '',
  resolution: '',
  size: '',
  quality: '',
  n: 1,
  outputFormat: '',
  background: '',
  moderation: '',
  inputFidelity: '',
  outputCompression: null,
  style: '',
  styleWeight: null,
  complexity: '',
  frameCount: null,
  frameDurationMs: null,
  editMaskMode: '',
  promptRewriter: null,
  svgModel: '',
  svgReasoningEffort: '',
  responsesHostModel: '',
  responsesToolModel: '',
  responsesAction: '',
  responsesBackground: null,
  partialImages: null,
  safetyIdentifier: '',
  responseFormat: '',
  personGeneration: '',
  prominentPeople: '',
  mediaResolution: '',
  thinkingLevel: '',
  includeThoughts: null,
  imageTask: '',
  autoAspectRatio: null,
  groundingSearch: null,
  imageSearch: null,
  imagenEditMode: '',
  enhanceInputImage: null,
  watermark: null,
  promptExtend: null,
  promptExtendMode: '',
  enableThinking: null,
  optimizePromptMode: '',
  thinkingMode: null,
  sequentialMode: '',
  maxImages: null,
  enableInterleave: null,
  bboxList: '',
  dashscopeAsync: null,
  wanxEditFunction: '',
  upscaleFactor: null,
  isSketch: null,
  expandScale: '',
  refMode: '',
  mtSourceLang: '',
  mtTargetLang: '',
  mtImageUrl: '',
  mtImageSegment: null,
  klingSkill: '',
  klingLength: '',
  textRecognition: null,
  streamOutput: null,
  xaiDeferred: null,
  raw: null,
  safetyTolerance: null,
  disableSafetyChecker: null,
  bflMode: '',
  bflGrounding: '',
  bflFinetuneId: '',
  bflFinetuneStrength: null,
  bflDilatePixels: null,
  bflOutpaintOffset: '',
  bflAutoCrop: null,
  bflExpandPadding: '',
  imagePromptStrength: null,
  steps: null,
  guidanceScale: null,
  strength: null,
  renderingSpeed: '',
  substyle: '',
  styleId: '',
  styleMatch: '',
  recraftRefMode: '',
  paletteColors: '',
  bgColor: '',
  recraftUpscale: '',
  recraftArtisticLevel: null,
  recraftNoText: null,
  recraftTextLayout: '',
  recraftOutpaintExpand: '',
  recraftZoomOutPercentage: null,
  recraftVectorizeVersion: '',
  recraftShapeStacking: '',
  recraftRefinement: '',
  zdr: null,
  seed: null,
  negativePrompt: '',
  extraOptions: '',
}

export function getStandardFormats(): OptionItem[] {
  return [
    { value: '', label: tr('默认', 'Default') },
    { value: 'png', label: 'PNG' },
    { value: 'jpeg', label: 'JPEG' },
    { value: 'webp', label: 'WebP' },
  ]
}

export function getPngJpegFormats(): OptionItem[] {
  return [
    { value: '', label: tr('默认', 'Default') },
    { value: 'png', label: 'PNG' },
    { value: 'jpeg', label: 'JPEG' },
  ]
}

export const COMMON_CUSTOM_SIZE_PRESETS: OptionItem[] = [
  { value: '1536x1024', label: '1536×1024 · 3:2' },
  { value: '1024x1536', label: '1024×1536 · 2:3' },
  { value: '1920x1088', label: '1920×1088 · 16:9' },
  { value: '2048x2048', label: '2048×2048 · 1:1' },
  { value: '2560x1440', label: '2560×1440 · 16:9' },
  { value: '1440x2560', label: '1440×2560 · 9:16' },
]

export const COMMON_CUSTOM_SIZE_PRESETS_4K: OptionItem[] = [
  ...COMMON_CUSTOM_SIZE_PRESETS,
  { value: '3840x2160', label: '3840×2160 · 4K' },
  { value: '2160x3840', label: '2160×3840 · 4K' },
]

export const COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN: OptionItem[] = [
  { value: '2048x2048', label: '2048×2048 · 1:1' },
  { value: '2560x1440', label: '2560×1440 · 16:9' },
  { value: '1440x2560', label: '1440×2560 · 9:16' },
  { value: '2848x1600', label: '2848×1600 · 16:9' },
  { value: '3840x2160', label: '3840×2160 · 4K' },
  { value: '2160x3840', label: '2160×3840 · 4K' },
]

const COMMON_CUSTOM_SIZE_PRESETS_MAX_2048: OptionItem[] = [
  { value: '1024x1024', label: '1024×1024 · 1:1' },
  { value: '1536x1024', label: '1536×1024 · 3:2' },
  { value: '1024x1536', label: '1024×1536 · 2:3' },
  { value: '1920x1088', label: '1920×1088 · 16:9' },
  { value: '2048x2048', label: '2048×2048 · 1:1' },
]

const COMMON_CUSTOM_SIZE_PRESETS_MAX_1440: OptionItem[] = [
  { value: '1024x1024', label: '1024×1024 · 1:1' },
  { value: '1344x768', label: '1344×768 · 16:9' },
  { value: '768x1344', label: '768×1344 · 9:16' },
  { value: '1440x1024', label: '1440×1024 · 4:3' },
  { value: '1024x1440', label: '1024×1440 · 3:4' },
]

export function makeCustomPixelSizeControl(
  hintPlaceholder = '1536x1024',
  customLabel?: string,
  presets?: OptionItem[],
): TextControlSpec {
  const isStarFormat =
    hintPlaceholder.includes('*') || Boolean(customLabel && /\bW\*H\b/i.test(customLabel))
  let resolvedPresets: OptionItem[] | undefined = presets
  if (resolvedPresets === undefined && !isStarFormat) {
    if (customLabel && /(?:–|-|~)\s*1440\b/.test(customLabel)) {
      resolvedPresets = COMMON_CUSTOM_SIZE_PRESETS_MAX_1440
    } else if (customLabel && /(?:–|-|~)\s*2048(?!²)\b/.test(customLabel)) {
      resolvedPresets = COMMON_CUSTOM_SIZE_PRESETS_MAX_2048
    } else {
      resolvedPresets = COMMON_CUSTOM_SIZE_PRESETS
    }
  }
  return {
    kind: 'text',
    key: 'size',
    label:
      customLabel ||
      tr('自由像素尺寸 (WxH，16 倍数覆盖比例)', 'Custom Pixel Size (WxH, 16px multiple)'),
    placeholder: tr(
      `可选，如 ${hintPlaceholder}（留空按上方比例×档位）`,
      `Optional, e.g. ${hintPlaceholder} (empty uses ratio × tier)`,
    ),
    ...(resolvedPresets && resolvedPresets.length > 0
      ? { presets: resolvedPresets, fullWidth: true }
      : {}),
  }
}

export function makeCompressionControl(): NumberControlSpec {
  return {
    kind: 'number',
    key: 'outputCompression',
    label: tr('压缩率 (0-100)', 'Compression (0-100)'),
    min: 0,
    max: 100,
    step: 5,
    placeholder: tr('默认 (100)', 'Default (100)'),
    visibleWhen: (p) => p.outputFormat === 'jpeg' || p.outputFormat === 'webp',
  }
}

export function makeModerationControl(): PillsControlSpec {
  return {
    kind: 'pills',
    key: 'moderation',
    label: tr('安全审查 (moderation)', 'Moderation'),
    options: [
      { value: '', label: tr('默认', 'Default') },
      { value: 'auto', label: tr('Auto 标准', 'Auto') },
      { value: 'low', label: tr('Low 宽松', 'Low') },
    ],
  }
}

export function makeInputFidelityControl(lowOnly = false): PillsControlSpec {
  return {
    kind: 'pills',
    key: 'inputFidelity',
    label: tr('参考图特征还原 (input_fidelity)', 'Input Fidelity'),
    options: lowOnly
      ? [
          { value: '', label: tr('默认', 'Default') },
          { value: 'low', label: tr('Low 轻量还原 (mini 仅支持)', 'Low (mini only)') },
        ]
      : [
          { value: '', label: tr('默认', 'Default') },
          { value: 'high', label: tr('High 高保真锁脸/细节', 'High (Lock Details)') },
          { value: 'low', label: tr('Low 自由发挥', 'Low (Creative)') },
        ],
  }
}

export function makeSafetyIdentifierControl(asLegacyUser = false): TextControlSpec {
  return {
    kind: 'text',
    key: 'safetyIdentifier',
    label: asLegacyUser
      ? tr('终端用户标识 (user)', 'End-User ID (user)')
      : tr('安全追踪标识 (safety_identifier)', 'Safety Identifier'),
    placeholder: asLegacyUser
      ? tr('可选终端用户标识字符串', 'Optional end-user ID')
      : tr('可选端用户哈希 ID（≤128 字符，替代 user）', 'Optional hashed user ID (<=128 chars)'),
  }
}

export function makePartialImagesControl(): NumberControlSpec {
  return {
    kind: 'number',
    key: 'partialImages',
    label: tr('流式渐进帧数 (partial_images, 0-3)', 'Streaming Partial Images (0-3)'),
    min: 0,
    max: 3,
    step: 1,
    placeholder: tr('默认关闭 (0)', 'Off (0)'),
    visibleWhen: (p) => p.outputFormat !== 'svg' && p.outputFormat !== 'gif',
  }
}

export function makeResponsesControls(): ModelControlSpec[] {
  return [
    {
      kind: 'text',
      key: 'responsesHostModel',
      label: tr('Responses 主控对话模型 (顶层 model)', 'Responses Host Model (top-level model)'),
      placeholder: tr(
        '默认 gpt-6-luna（推荐 gpt-6.3-astra / gpt-6.2-sol / gpt-6-luna / gpt-5.6-sol）',
        'Default gpt-6-luna (e.g. gpt-6.3-astra, gpt-6.2-sol, gpt-5.6-sol)',
      ),
    },
    {
      kind: 'pills',
      key: 'responsesAction',
      label: tr('工具动作 (action)', 'Tool Action (action)'),
      options: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'generate', label: tr('Generate 强制生图', 'Generate') },
        { value: 'edit', label: tr('Edit 强制改图', 'Edit') },
      ],
    },
    makePartialImagesControl(),
    {
      kind: 'boolean',
      key: 'streamOutput',
      label: tr('SSE 流式事件推送 (stream)', 'SSE Event Stream (stream)'),
      allowDefault: true,
      trueLabel: tr('开启流式', 'On'),
      falseLabel: tr('关闭', 'Off'),
    },
    {
      kind: 'boolean',
      key: 'responsesBackground',
      label: tr('异步后台模式 (background)', 'Async Background Mode (background)'),
      allowDefault: true,
      trueLabel: tr('后台轮询防超时', 'Background Poll'),
      falseLabel: tr('同步等待', 'Sync'),
    },
  ]
}

export function makeResponseFormatControl(): PillsControlSpec {
  return {
    kind: 'pills',
    key: 'responseFormat',
    label: tr('回包格式 (response_format)', 'Response Format'),
    options: [
      { value: '', label: tr('默认', 'Default') },
      { value: 'b64_json', label: tr('Base64 内联 (防跨域)', 'Base64 (CORS-safe)') },
      { value: 'url', label: tr('URL 外链', 'URL') },
    ],
  }
}

export function makePersonGenerationControl(mode: 'vertex-gemini' | 'imagen' = 'vertex-gemini'): PillsControlSpec {
  if (mode === 'imagen') {
    return {
      kind: 'pills',
      key: 'personGeneration',
      label: tr('人物生成策略 (personGeneration)', 'Person Generation'),
      options: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'allow_all', label: tr('允许全部', 'Allow All') },
        { value: 'allow_adult', label: tr('仅成年人', 'Adults Only') },
        { value: 'dont_allow', label: tr('禁止人物', 'Disallow') },
      ],
    }
  }
  return {
    kind: 'pills',
    key: 'personGeneration',
    label: tr('人物生成策略 (Vertex AI)', 'Person Generation (Vertex AI)'),
    options: [
      { value: '', label: tr('默认', 'Default') },
      { value: 'ALLOW_ALL', label: tr('允许全部', 'Allow All') },
      { value: 'ALLOW_ADULT', label: tr('仅成年人', 'Adults Only') },
      { value: 'ALLOW_NONE', label: tr('禁止人物 (ALLOW_NONE)', 'Disallow (ALLOW_NONE)') },
    ],
  }
}

export function makeDisableSafetyCheckerControl(): BooleanControlSpec {
  return {
    kind: 'boolean',
    key: 'disableSafetyChecker',
    label: tr('关闭安全检测 (disable_safety_checker)', 'Disable Safety Checker'),
    allowDefault: true,
    falseLabel: tr('开启检测', 'Enabled'),
    trueLabel: tr('关闭检测', 'Disabled'),
  }
}

export function makeSeedControl(): NumberControlSpec {
  return {
    kind: 'number',
    key: 'seed',
    label: tr('随机种子 (seed)', 'Seed'),
    min: 0,
    max: 2147483647,
    step: 1,
    placeholder: tr('随机', 'Random'),
  }
}

export function makeNegativePromptControl(): TextControlSpec {
  return {
    kind: 'text',
    key: 'negativePrompt',
    label: tr('反向提示词 (negative_prompt)', 'Negative Prompt'),
    placeholder: tr(
      '填写不想出现的元素，如：模糊、畸变、多余文字…',
      'Elements to avoid, e.g. blurry, distorted, extra text…',
    ),
    fullWidth: true,
  }
}

export function makeWatermarkControl(): BooleanControlSpec {
  return {
    kind: 'boolean',
    key: 'watermark',
    label: tr('官方水印 (watermark)', 'Watermark'),
    allowDefault: true,
    falseLabel: tr('去水印', 'Off'),
    trueLabel: tr('保留水印', 'On'),
  }
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function parseExtraJson(raw?: string): Record<string, unknown> {
  const trimmed = (raw || '').trim()
  if (!trimmed) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ApiError(
      'configuration',
      tr('额外 JSON 参数语法无效，请检查括号与引号', 'Invalid Extra JSON syntax. Check brackets and quotes.'),
    )
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiError(
      'configuration',
      tr(
        '额外参数必须是 JSON 对象（例如 {"seed": 42}）',
        'Extra options must be a JSON object (e.g. {"seed": 42})',
      ),
    )
  }
  return parsed as Record<string, unknown>
}

export function mergeExtraOptions(ctx: GenerateContext): Record<string, unknown> {
  return {
    ...parseExtraJson(ctx.provider.extraOptions),
    ...parseExtraJson(ctx.params.extraOptions),
  }
}

export function overlayExtraOntoBody(
  body: Record<string, unknown>,
  extra: Record<string, unknown>,
  skipKeys: string[] = [],
): void {
  const skip = new Set(skipKeys)
  for (const [k, v] of Object.entries(extra)) {
    if (skip.has(k)) continue
    if (isPlainObject(v) && isPlainObject(body[k])) {
      body[k] = { ...(body[k] as Record<string, unknown>), ...v }
    } else {
      body[k] = v
    }
  }
}

export function applyExtraOntoFormData(
  form: FormData,
  extra: Record<string, unknown>,
  reservedFileKeys: string[] = ['image', 'image[]', 'mask', 'markup'],
): void {
  const skip = new Set(reservedFileKeys)
  for (const [k, v] of Object.entries(extra)) {
    if (!skip.has(k) && v !== undefined && v !== null) {
      form.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
    }
  }
}

export function buildAdapterResult(
  raw: unknown,
  requestedFormat?: string,
  warnings?: string[],
  extractOpts?: { skipChatMarkdown?: boolean; hooks?: RequestHooks },
): AdapterResult {
  const images = extractOpts?.hooks?.extractImages
    ? extractOpts.hooks.extractImages(raw, requestedFormat, extractOpts)
    : extractGenericImages(raw, requestedFormat)
  const revisedPrompt = extractOpts?.hooks?.extractRevisedPrompt
    ? extractOpts.hooks.extractRevisedPrompt(raw)
    : extractGenericRevisedPrompt(raw)
  return {
    images,
    raw,
    snippet: images.length ? null : safeSnippet(raw),
    requestedFormat,
    revisedPrompt,
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
  }
}

export async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function isSeedream5DecomposeCapable(model: string): boolean {
  const lower = model.trim().toLowerCase()
  return /seedream.*(?:5[-_.]?5|5[-_.]?0?[-_.]?(?:pro|flash)|v5\/pro)/i.test(lower)
}

/**
 * 判断特定模型+任务是否允许空白提示词直接提交（如 Nano Banana 3 的无损超分/图层拆解、Seedream 5.0 的 layer_decomposition）
 */
export function supportsPromptlessTask(
  model: string,
  params: Partial<GenerationParams>,
): boolean {
  if (
    isNanoBanana3(model) &&
    (params.imageTask === 'UPSCALE' || params.imageTask === 'LAYER_DECOMPOSITION')
  ) {
    return true
  }
  if (/imagen[-_.]?4.*upscale/i.test(model) || /virtual[-_.]?try[-_.]?on/i.test(model)) {
    return true
  }
  if (/qwen[-_.]mt[-_.]image/i.test(model)) {
    return true
  }
  if (isSeedream5DecomposeCapable(model) && params.imageTask === 'LAYER_DECOMPOSITION') {
    return true
  }
  if (/recraft[-_.]?v?4[-_.]1[-_.]utility/i.test(model)) {
    return true
  }
  // 12 §12.3.6 & §12.3.7：Recraft 原生无提示词变体/擦除/后处理端点（既支持 recraftRefMode 动作切换，也支持专用工具 ID）
  if (
    params.recraftRefMode &&
    [
      'variate',
      'erase_region',
      'vectorize',
      'remove_background',
      'crisp_upscale',
      'creative_upscale',
      'enhance',
    ].includes(params.recraftRefMode)
  ) {
    return true
  }
  if (
    /^(?:recraft(?:-ai)?\/)?(?:vectorize(?:[-_./]pro)?|remove[-_]?background|crisp[-_]?upscale|creative[-_]?upscale|enhance|erase[-_]?region|variate(?:[-_]?image)?)$/i.test(
      model.trim(),
    )
  ) {
    return true
  }
  // 09 §9.3.9 & §9.3.10：BFL FLUX Tools（outpainting/erase/deblur/vto）与 FLUX.1 Fill/Expand 支持无/可选 prompt
  if (
    /(?:^|\/)flux-tools\/(?:outpainting-v1|erase-v1|deblur-v1|vto-v[12])$/i.test(model.trim()) ||
    /(?:^|\/)flux-pro-1\.0-(?:fill|expand)$/i.test(model.trim())
  ) {
    return true
  }
  // 10 §10.2：fal.ai 无/可选 prompt 的专用视觉工具与编辑端点
  const cleanFal = model.trim().toLowerCase().replace(/^\/+/, '')
  if (
    cleanFal === 'fal-ai/flux-2-pro/outpaint' ||
    /^google\/nano-banana-3\/(?:upsample|layer-decomposition|segment|dense-perception)$/i.test(cleanFal) ||
    /^bytedance\/seedream\/v(?:5\.5|5\/(?:pro|flash))\/layerize$/i.test(cleanFal) ||
    cleanFal === 'fal-ai/qwen-image-layered' ||
    /^fal-ai\/ideogram\/v3\/(?:reframe|layerize-text)$/i.test(cleanFal) ||
    cleanFal === 'ideogram/vector/image-to-vector' ||
    /^recraft\/(?:v4\/(?:pro\/)?create-style|vectorize\/pro|remove-background)$/i.test(cleanFal) ||
    cleanFal === 'fal-ai/recraft/v3/create-style' ||
    cleanFal === 'fal-ai/recraft/upscale/crisp' ||
    /^bria\/(?:rmbg-3|fibo-2\/generate)$/i.test(cleanFal) ||
    /^fal-ai\/bria\/(?:background\/remove|eraser)$/i.test(cleanFal) ||
    /^krea\/v3\/edit(?:\/lora)?$/i.test(cleanFal) ||
    cleanFal === 'baidu/unlimited-svg'
  ) {
    return true
  }
  // 11 §11.2 & §11.3：Replicate 无/可选 prompt 的图像变体、图层拆解、试穿与合规后期工具
  const cleanRep = cleanFal.split(':')[0]
  if (
    /^black-forest-labs\/flux-redux-(?:dev|schnell)$/i.test(cleanRep) ||
    cleanRep === 'ideogram-ai/layerize' ||
    cleanRep === 'qwen/qwen-image-layered' ||
    cleanRep === 'qwen/qwen-edit-multiangle' ||
    /^bria\/(?:expand-image|eraser|remove-background|product-packshot)$/i.test(cleanRep) ||
    cleanRep === 'prunaai/p-image-try-on'
  ) {
    return true
  }
  return false
}
