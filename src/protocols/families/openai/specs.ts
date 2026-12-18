import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import {
  isGoogleOpenAiCompatUrl,
  isXaiUrl,
} from '../../endpoints'
import {
  GIF_MAX_DURATION_MS,
  GIF_MAX_FRAMES,
  isGptImage26,
  parseGptImageModel,
} from '../../gptImage'
import {
  applyTransparentFormatMutex,
  COMMON_CUSTOM_SIZE_PRESETS_4K,
  getStandardFormats,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeInputFidelityControl,
  makeModerationControl,
  makePartialImagesControl,
  makeResponseFormatControl,
  makeResponsesControls,
  makeSafetyIdentifierControl,
  type IsolatedModelSpec,
  type ModelControlSpec,
  type ModelParamSchema,
} from '../../shared'
import type { OpenAiParams } from '../../params'
import {
  getImage26Formats,
  GPT_2_OPENROUTER_RATIOS,
  GPT_2_RATIOS_BASE,
  GPT_54_IMAGE_2_RATIOS,
  isDalleModelName,
  isGptImageModelName,
  isOpenAiRelayCtx,
  makeBackgroundControl,
  makeComplexityControl,
  makeMarkupModeControl,
  makeOpenRouterStreamControl,
} from './helpers'

const GOOGLE_OPENAI_COMPAT_RATIOS = [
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

function sanitizeOpenAiGptPatch(
  schema: ModelParamSchema<OpenAiParams>,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const next = { ...current, ...patch }
  const out: Partial<GenerationParams> = { ...patch }
  applyTransparentFormatMutex(current, patch, out)
  if (schema.supportsImage26Extras && next.outputFormat === 'svg' && (next.n || 1) > 1) {
    out.n = 1
  }
  if (patch.outputFormat === 'svg' || patch.outputFormat === 'gif') {
    if (next.partialImages != null) out.partialImages = null
    // 04 §4.3.1：Responses API 下 svg / gif 允许保留 stream: true 接收生命周期事件（仅 partial_images 须为 0）
    const isResponsesSchema = schema.controls.some((c) => c.key === 'responsesAction')
    if (!isResponsesSchema && next.streamOutput === true) out.streamOutput = null
  }
  return out
}

function summarizeOpenAiGptParams(
  _schema: ModelParamSchema<OpenAiParams>,
  params: GenerationParams,
): string[] {
  const parts: string[] = []
  if (params.responsesAction && params.responsesAction !== 'auto') {
    parts.push(params.responsesAction.toUpperCase())
  }
  if (params.responsesBackground === true) {
    parts.push(tr('后台', 'Bg'))
  }
  if (params.partialImages != null && params.partialImages > 0) {
    parts.push(`Stream:${params.partialImages}`)
  }
  if (params.background === 'transparent') {
    parts.push(tr('透明底', 'Transp'))
  }
  if (params.inputFidelity === 'high') {
    parts.push(tr('高保真', 'Hi-Fi'))
  }
  if (params.streamOutput === true) {
    parts.push(tr('流式', 'Stream'))
  }
  return parts
}

// ============================================================================
// 独立协议 0：Google AI Studio OpenAI 兼容层 (/v1beta/openai/images/generations)
// ============================================================================
const googleOpenAiCompatSpec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:google-compat',
  priority: 100,
  matches: ({ protocol, provider }) =>
    protocol === 'openai-images' &&
    !!provider?.baseURL &&
    isGoogleOpenAiCompatUrl(provider.baseURL),
  nativeProtocols: ['openai-images'],
  executeNative: async (ctx) => (await import('./images')).executeGoogleOpenAiCompatImages(ctx),
  summarize: (_s, params) => (params.groundingSearch === true ? [tr('联网', 'Web')] : []),
  buildSchema: ({ model }) => {
    const isGemini25 = /gemini[-_.]?2[-_.]5/i.test(model)
    return {
      specId: 'openai:google-compat',
      adapted: true,
      familyLabel: tr(
        'Google AI Studio (OpenAI 兼容层)',
        'Google AI Studio (OpenAI Compat)',
      ),
      sizeMode: 'ratio-only',
      ratios: GOOGLE_OPENAI_COMPAT_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 4,
      supportsImage26Extras: false,
      controls: [
        ...(!isGemini25
          ? [
              {
                kind: 'boolean' as const,
                key: 'groundingSearch' as const,
                label: tr('联网搜索接地 (extra_body.google.tools)', 'Google Search Grounding'),
                allowDefault: false,
                falseLabel: tr('关闭', 'Off'),
                trueLabel: tr('开启检索', 'On'),
              },
            ]
          : []),
        makeResponseFormatControl(),
        makeCustomPixelSizeControl('1024x1024'),
      ],
      defaults: { ratio: 'auto',
        responseFormat: 'b64_json',
        n: 1,
      },
    }
  },
}

function makeGifControls(gate?: (p: GenerationParams) => boolean): ModelControlSpec[] {
  return [
    {
      kind: 'number',
      key: 'frameCount',
      label: tr(`GIF 帧数 (2-${GIF_MAX_FRAMES})`, `GIF Frames (2-${GIF_MAX_FRAMES})`),
      min: 2,
      max: GIF_MAX_FRAMES,
      step: 1,
      placeholder: tr('默认 (9)', 'Default (9)'),
      visibleWhen: (p) => p.outputFormat === 'gif' && (!gate || gate(p)),
    },
    {
      kind: 'number',
      key: 'frameDurationMs',
      label: tr('单帧时长 ms (20-2000)', 'Frame Duration ms (20-2000)'),
      min: 20,
      max: GIF_MAX_DURATION_MS,
      step: 10,
      placeholder: tr('默认 (200)', 'Default (200)'),
      visibleWhen: (p) => p.outputFormat === 'gif' && (!gate || gate(p)),
    },
  ]
}

function makeSvgControls(
  allowEffortWithoutModel: boolean,
  gate?: (p: GenerationParams) => boolean,
): ModelControlSpec[] {
  return [
    {
      kind: 'text',
      key: 'svgModel',
      label: tr('SVG 矢量作者模型 (svg.model)', 'SVG Author Model (svg.model)'),
      placeholder: tr(
        '需项目权限，如 gpt-5.6-sol（留空省略 svg 对象）',
        'Requires permission, e.g. gpt-5.6-sol',
      ),
      visibleWhen: (p) => p.outputFormat === 'svg' && (!gate || gate(p)),
    },
    {
      kind: 'pills',
      key: 'svgReasoningEffort',
      label: tr('SVG 推理强度 (svg.reasoning.effort)', 'SVG Reasoning Effort'),
      options: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'none', label: 'None' },
        { value: 'minimal', label: 'Minimal' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'xhigh', label: 'X-High' },
        { value: 'max', label: 'Max' },
      ],
      visibleWhen: (p) =>
        p.outputFormat === 'svg' &&
        (!gate || gate(p)) &&
        (allowEffortWithoutModel || !!(p.svgModel || '').trim()),
    },
  ]
}

// ============================================================================
// 独立协议 1：OpenAI GPT Image 2.6 (sunburst / flare)
// ============================================================================
const gptImage26Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:gpt-image-2.6',
  priority: 95,
  matches: ({ model }) => isGptImage26(model),
  nativeProtocols: ['openai-images'],
  sanitizePatch: sanitizeOpenAiGptPatch,
  summarize: summarizeOpenAiGptParams,
  executeNative: async (ctx) =>
    (await import('./images')).runIsolatedGptImage(ctx, {
      allowInputFidelity: false,
      allowTransparentBackground: true,
      allowMarkup: true,
      allowComplexity: true,
      allow26Formats: true,
    }),
  buildSchema: (ctx) => {
    const gpt = parseGptImageModel(ctx.model)
    const variantLabel =
      gpt?.variant === 'flare' ? 'Flare' : gpt?.variant === 'sunburst' ? 'Sunburst' : ''
    const isResponses = ctx.protocol === 'responses-image'
    const isOpenAiImages = ctx.protocol === 'openai-images'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isFalEdit = isFal && /\/edit$/i.test(ctx.lower)
    return {
      specId: 'openai:gpt-image-2.6',
      adapted: true,
      familyLabel: `GPT Image 2.6 ${variantLabel}`.trim(),
      sizeMode: 'ratio-res',
      ratios: isOpenRouter ? GPT_2_OPENROUTER_RATIOS : GPT_2_RATIOS_BASE,
      resolutions: ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'xhigh', label: 'X-High' },
        { value: 'max', label: tr('Max 极限', 'Max') },
      ],
      formats:
        isOpenRouter || isFalEdit
          ? [...getStandardFormats(), { value: 'gif', label: tr('GIF 动图', 'GIF') }]
          : getImage26Formats(),
      maxCount: isResponses ? 1 : ctx.protocol === 'together' ? 4 : 10,
      supportsImage26Extras: true,
      controls: [
        isFal
          ? {
              ...makeComplexityControl(),
              label: tr('渲染规划强度 (reasoning_effort)', 'Reasoning Effort (reasoning_effort)'),
            }
          : makeComplexityControl(),
        makeBackgroundControl(true),
        ...(!isOpenAiImages && !isOpenRouter && !isResponses && !isFal && !isReplicate
          ? [makeInputFidelityControl()]
          : []),
        ...(!isFal ? [makeModerationControl()] : []),
        makeCompressionControl(),
        ...(!isResponses && !isOpenRouter && !isReplicate ? [makeMarkupModeControl()] : []),
        ...(isOpenRouter ? [makeOpenRouterStreamControl(true)] : []),
        makeCustomPixelSizeControl('1536x1024', undefined, COMMON_CUSTOM_SIZE_PRESETS_4K),
        ...makeGifControls(),
        ...(isOpenAiImages || isResponses ? makeSvgControls(isResponses) : []),
        ...((isFal && !isFalEdit) || isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'svgModel' as const,
                label: tr('SVG 矢量化模型 (svg_model)', 'SVG Model (svg_model)'),
                options: isReplicate
                  ? [
                      { value: '', label: tr('默认 (gpt-5.6-terra)', 'Default (gpt-5.6-terra)') },
                      { value: 'gpt-5.6-terra', label: 'gpt-5.6-terra' },
                      { value: 'gpt-6-astra', label: 'gpt-6-astra' },
                      { value: 'gpt-5.5', label: 'gpt-5.5' },
                      { value: 'gpt-5.4', label: 'gpt-5.4' },
                      { value: 'gpt-6-luna', label: 'gpt-6-luna' },
                    ]
                  : [
                      { value: '', label: tr('默认 (gpt-6-astra)', 'Default (gpt-6-astra)') },
                      { value: 'gpt-6-astra', label: 'gpt-6-astra' },
                      { value: 'gpt-6-luna', label: 'gpt-6-luna' },
                      { value: 'gpt-6-sol', label: 'gpt-6-sol' },
                      { value: 'gpt-5.6-terra', label: 'gpt-5.6-terra' },
                      { value: 'gpt-5.5', label: 'gpt-5.5' },
                      { value: 'gpt-5.4', label: 'gpt-5.4' },
                    ],
                visibleWhen: (p: GenerationParams) => p.outputFormat === 'svg',
              },
            ]
          : []),
        ...(isFal ? [makeDisableSafetyCheckerControl(), makeSafetyIdentifierControl(true)] : []),
        ...(isOpenAiImages ? [makePartialImagesControl()] : []),
        ...(isResponses ? makeResponsesControls() : []),
        ...(isOpenAiImages || isResponses ? [makeSafetyIdentifierControl()] : []),
        ...(isOpenAiRelayCtx(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto',
        resolution: '1k',
        complexity: '',
      },
    }
  },
}

// ============================================================================
// 独立协议 2：OpenAI GPT Image 2.5 (sunburst / flare) —— 支持 complexity、markup、4K、xhigh/max；无 svg / gif / input_fidelity
// ============================================================================
const gptImage25Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:gpt-image-2.5',
  priority: 90,
  matches: ({ model }) => {
    const gpt = parseGptImageModel(model)
    return gpt?.major === 2 && gpt.minor === 5
  },
  nativeProtocols: ['openai-images'],
  sanitizePatch: sanitizeOpenAiGptPatch,
  summarize: summarizeOpenAiGptParams,
  executeNative: async (ctx) =>
    (await import('./images')).runIsolatedGptImage(ctx, {
      allowInputFidelity: false,
      allowTransparentBackground: true,
      allowMarkup: true,
      allowComplexity: true,
      allow26Formats: false,
    }),
  buildSchema: (ctx) => {
    const gpt = parseGptImageModel(ctx.model)
    const variantLabel =
      gpt?.variant === 'flare' ? 'Flare' : gpt?.variant === 'sunburst' ? 'Sunburst' : ''
    const isResponses = ctx.protocol === 'responses-image'
    const isOpenAiImages = ctx.protocol === 'openai-images'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    return {
      specId: 'openai:gpt-image-2.5',
      adapted: true,
      familyLabel: `GPT Image 2.5 ${variantLabel}`.trim(),
      sizeMode: 'ratio-res',
      ratios: isOpenRouter ? GPT_2_OPENROUTER_RATIOS : GPT_2_RATIOS_BASE,
      resolutions: ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'xhigh', label: 'X-High' },
        { value: 'max', label: tr('Max 极限', 'Max') },
      ],
      formats: getStandardFormats(),
      maxCount: isResponses ? 1 : ctx.protocol === 'together' ? 4 : 10,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenAiImages ? [makeComplexityControl()] : []),
        makeBackgroundControl(true),
        ...(!isOpenAiImages && !isOpenRouter && !isResponses && !isFal && !isReplicate
          ? [makeInputFidelityControl()]
          : []),
        ...(!isFal ? [makeModerationControl()] : []),
        makeCompressionControl(),
        ...(isFal ? [makeDisableSafetyCheckerControl(), makeSafetyIdentifierControl(true)] : []),
        ...(isOpenAiImages ? [makeMarkupModeControl(), makePartialImagesControl()] : []),
        ...(isOpenRouter ? [makeOpenRouterStreamControl(false)] : []),
        makeCustomPixelSizeControl('1536x1024', undefined, COMMON_CUSTOM_SIZE_PRESETS_4K),
        ...(isResponses ? makeResponsesControls() : []),
        ...(isOpenAiImages || isResponses ? [makeSafetyIdentifierControl()] : []),
        ...(isOpenAiRelayCtx(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto',
        resolution: '1k',
        complexity: '',
      },
    }
  },
}

// ============================================================================
// 独立协议 3：OpenAI GPT Image 2 (纯 2.0 / gpt-image-2-2026-04-21) —— 无 input_fidelity，预览支持 transparent 背景
// ============================================================================
const gptImage20Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:gpt-image-2.0',
  priority: 85,
  matches: ({ model }) => {
    const gpt = parseGptImageModel(model)
    return gpt?.major === 2 && gpt.minor === 0
  },
  nativeProtocols: ['openai-images'],
  sanitizePatch: sanitizeOpenAiGptPatch,
  summarize: summarizeOpenAiGptParams,
  executeNative: async (ctx) =>
    (await import('./images')).runIsolatedGptImage(ctx, {
      allowInputFidelity: false,
      allowTransparentBackground: true,
      allowMarkup: false,
      allowComplexity: false,
      allow26Formats: false,
    }),
  buildSchema: (ctx) => {
    const isResponses = ctx.protocol === 'responses-image'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isChatImage = ctx.protocol === 'chat-image'
    const isReplicate = ctx.protocol === 'replicate'
    const isGpt54 = parseGptImageModel(ctx.model)?.variant === 'gpt54'
    return {
      specId: 'openai:gpt-image-2.0',
      adapted: true,
      familyLabel: isGpt54
        ? 'GPT-5.4 Image 2'
        : isReplicate
          ? tr('GPT Image 2（2027-02-10 停服 · 无透明底）', 'GPT Image 2 (Sunset 2027-02-10 · No Transparent)')
          : 'GPT Image 2',
      sizeMode: isGpt54 && isChatImage ? 'ratio-only' : 'ratio-res',
      ratios: isGpt54
        ? GPT_54_IMAGE_2_RATIOS
        : isOpenRouter
          ? GPT_2_OPENROUTER_RATIOS
          : GPT_2_RATIOS_BASE,
      resolutions: isGpt54 && isChatImage ? [] : ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      formats: getStandardFormats(),
      maxCount: isResponses || isChatImage ? 1 : ctx.protocol === 'together' ? 4 : 10,
      supportsImage26Extras: false,
      controls: [
        makeBackgroundControl(!isGpt54 && !isOpenRouter && !isReplicate),
        ...(ctx.protocol !== 'fal' ? [makeModerationControl()] : []),
        makeCompressionControl(),
        ...(ctx.protocol === 'fal'
          ? [makeDisableSafetyCheckerControl(), makeSafetyIdentifierControl(true)]
          : []),
        ...(ctx.protocol === 'openai-images' ? [makePartialImagesControl()] : []),
        ...(isOpenRouter || isChatImage ? [makeOpenRouterStreamControl(false)] : []),
        makeCustomPixelSizeControl(
          isGpt54 && isChatImage ? '2048x1152' : '1536x1024',
          undefined,
          COMMON_CUSTOM_SIZE_PRESETS_4K,
        ),
        ...(isResponses ? makeResponsesControls() : []),
        ...(ctx.protocol === 'openai-images' || isResponses
          ? [makeSafetyIdentifierControl()]
          : []),
        ...(isOpenAiRelayCtx(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto',
        resolution: isGpt54 && isChatImage ? '' : '1k',
      },
    }
  },
}

// ============================================================================
// 独立协议 4：OpenAI GPT Image 1 / 1.5 / 1-mini / chatgpt-image-latest
// ============================================================================
const gptImage1Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:gpt-image-1.x',
  priority: 80,
  matches: ({ model }) => parseGptImageModel(model)?.major === 1,
  nativeProtocols: ['openai-images'],
  sanitizePatch: sanitizeOpenAiGptPatch,
  summarize: summarizeOpenAiGptParams,
  executeNative: async (ctx) => {
    const parsed = parseGptImageModel(ctx.model)
    return (await import('./images')).runIsolatedGptImage(ctx, {
      allowInputFidelity: true,
      inputFidelityLowOnly: !!parsed?.isMini,
      allowTransparentBackground: true,
      allowMarkup: false,
      allowComplexity: false,
      allow26Formats: false,
    })
  },
  buildSchema: (ctx) => {
    const gpt = parseGptImageModel(ctx.model)
    const useOpenRouterRatio = ctx.protocol === 'openrouter'
    const isResponses = ctx.protocol === 'responses-image'
    const isReplicate = ctx.protocol === 'replicate'
    return {
      specId: 'openai:gpt-image-1.x',
      adapted: true,
      familyLabel: isReplicate
        ? tr('GPT Image 1.x（Replicate 404 已下架）', 'GPT Image 1.x (Removed 404 on Replicate)')
        : gpt?.isMini
          ? 'GPT Image 1 Mini'
          : gpt?.minor === 5
            ? tr('GPT Image 1.5（支持高保真垫图 & 透明底）', 'GPT Image 1.5 (High-Fidelity & Transparent)')
            : tr('GPT Image 1（支持高保真垫图 & 透明底）', 'GPT Image 1 (High-Fidelity & Transparent)'),
      sizeMode: useOpenRouterRatio ? 'ratio-only' : 'fixed-sizes',
      ratios: useOpenRouterRatio ? ['auto', '1:1', '3:2', '2:3'] : [],
      resolutions: [],
      fixedSizes: useOpenRouterRatio
        ? []
        : [
            { value: '', label: tr('Auto 自适应', 'Auto') },
            { value: '1024x1024', label: '1:1 (1024×1024)' },
            { value: '1536x1024', label: tr('3:2 横图 (1536×1024)', '3:2 Landscape (1536×1024)') },
            { value: '1024x1536', label: tr('2:3 竖图 (1024×1536)', '2:3 Portrait (1024×1536)') },
          ],
      qualities: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      formats: getStandardFormats(),
      maxCount: isResponses ? 1 : ctx.protocol === 'together' ? 4 : 10,
      supportsImage26Extras: false,
      controls: [
        makeBackgroundControl(true),
        makeInputFidelityControl(!!gpt?.isMini),
        makeModerationControl(),
        makeCompressionControl(),
        ...(ctx.protocol === 'openai-images' ? [makePartialImagesControl()] : []),
        ...(isResponses ? makeResponsesControls() : []),
        ...(ctx.protocol === 'openai-images' || isResponses
          ? [makeSafetyIdentifierControl()]
          : []),
        ...(isOpenAiRelayCtx(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ...(useOpenRouterRatio ? { ratio: 'auto' } : {}),
      },
    }
  },
}

// ============================================================================
// 独立协议 4.5：OpenAI Responses 主控对话模型直选（gpt-6.* / gpt-5.6 / 5.5 / 5.4 / 5.2 / chat-latest）
// ============================================================================
const responsesHostSpec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:responses-host',
  priority: 100,
  matches: ({ protocol, provider, model, slug }) =>
    protocol === 'responses-image' &&
    !isGptImageModelName(model) &&
    !isDalleModelName(model) &&
    !isXaiUrl(provider?.baseURL || '') &&
    !/^grok[-_.]/i.test(slug),
  nativeProtocols: ['responses-image'],
  executeNative: async (ctx) => (await import('./responses')).executeResponsesImage(ctx),
  sanitizePatch: (schema, current, patch) => {
    const out = sanitizeOpenAiGptPatch(schema, current, patch)
    const next = { ...current, ...out }
    if (patch.responsesToolModel !== undefined) {
      const targetTool = patch.responsesToolModel || 'gpt-image-2.6-sunburst'
      if (!isGptImage26(targetTool)) {
        if (next.outputFormat === 'svg' || next.outputFormat === 'gif') out.outputFormat = ''
        if (next.complexity) out.complexity = ''
      }
      const parsedTool = parseGptImageModel(targetTool)
      if (
        parsedTool?.major === 2 &&
        parsedTool.minor === 0 &&
        (next.quality === 'xhigh' || next.quality === 'max')
      ) {
        out.quality = 'high'
      }
    }
    return out
  },
  summarize: summarizeOpenAiGptParams,
  buildSchema: () => {
    const is26ToolGate = (p: GenerationParams) =>
      !p.responsesToolModel || isGptImage26(p.responsesToolModel)
    return {
      specId: 'openai:responses-host',
      adapted: true,
      familyLabel: tr(
        'Responses 主控模型 + image_generation 工具',
        'Responses Host + image_generation Tool',
      ),
      sizeMode: 'ratio-res',
      ratios: GPT_2_RATIOS_BASE,
      resolutions: ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [
        { value: '', label: tr('默认', 'Default') },
        { value: 'auto', label: 'Auto' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'xhigh', label: 'X-High' },
        { value: 'max', label: tr('Max 极限', 'Max') },
      ],
      formats: getImage26Formats(),
      maxCount: 1,
      supportsImage26Extras: true,
      controls: [
        {
          kind: 'pills',
          key: 'responsesToolModel',
          label: tr('工具生图子模型 (tools[].model)', 'Tool Image Model (tools[].model)'),
          options: [
            { value: '', label: tr('服务端默认 (2.6 Sunburst)', 'Server Default (2.6 Sunburst)') },
            { value: 'gpt-image-2.6-sunburst', label: '2.6 Sunburst' },
            { value: 'gpt-image-2.6-flare', label: '2.6 Flare' },
            { value: 'gpt-image-2.5-sunburst', label: '2.5 Sunburst' },
            { value: 'gpt-image-2.5-flare', label: '2.5 Flare' },
            { value: 'gpt-image-2', label: tr('GPT Image 2 (弃用)', 'GPT Image 2 (Deprecated)') },
          ],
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
        { ...makeComplexityControl(), visibleWhen: is26ToolGate },
        makeBackgroundControl(true),
        makeModerationControl(),
        makeCompressionControl(),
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
        makeCustomPixelSizeControl('1536x1024'),
        ...makeGifControls(is26ToolGate),
        ...makeSvgControls(true, is26ToolGate),
        makeSafetyIdentifierControl(),
      ],
      defaults: { ratio: 'auto', resolution: '1k', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 5：OpenAI DALL·E 3（独立纯文生图协议）
// ============================================================================
const dalle3Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:dall-e-3',
  priority: 75,
  matches: ({ slug }) => slug.includes('dall-e-3'),
  nativeProtocols: ['openai-images'],
  executeNative: async (ctx) => (await import('./images')).runIsolatedDalle3(ctx),
  summarize: (_s, params) =>
    params.style && params.style !== 'AUTO' && params.style !== 'Auto' ? [params.style] : [],
  buildSchema: () => ({
    specId: 'openai:dall-e-3',
    adapted: true,
    familyLabel: 'OpenAI DALL·E 3',
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1024x1024', label: '1:1 (1024×1024)' },
      { value: '1792x1024', label: tr('横屏 (1792×1024)', 'Landscape (1792×1024)') },
      { value: '1024x1792', label: tr('竖屏 (1024×1792)', 'Portrait (1024×1792)') },
    ],
    qualities: [
      { value: 'standard', label: tr('Standard 标准', 'Standard') },
      { value: 'hd', label: tr('HD 精细纹理', 'HD') },
    ],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'style',
        label: tr('视觉风格 (style)', 'Style'),
        options: [
          { value: 'vivid', label: tr('Vivid 鲜艳超现实', 'Vivid') },
          { value: 'natural', label: tr('Natural 自然写实', 'Natural') },
        ],
      },
      makeResponseFormatControl(),
      makeSafetyIdentifierControl(true),
    ],
    defaults: { size: '1024x1024',
      quality: 'standard',
      style: 'vivid',
      n: 1,
    },
  }),
}

// ============================================================================
// 独立协议 6：OpenAI DALL·E 2（独立生图 + 单图蒙版编辑协议）
// ============================================================================
const dalle2Spec: IsolatedModelSpec<OpenAiParams> = {
  id: 'openai:dall-e-2',
  priority: 75,
  matches: ({ slug }) => slug.includes('dall-e-2'),
  nativeProtocols: ['openai-images'],
  executeNative: async (ctx) => (await import('./images')).runIsolatedDalle2(ctx),
  buildSchema: () => ({
    specId: 'openai:dall-e-2',
    adapted: true,
    familyLabel: 'OpenAI DALL·E 2',
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1024x1024', label: '1024×1024' },
      { value: '512x512', label: '512×512' },
      { value: '256x256', label: '256×256' },
    ],
    qualities: [],
    formats: [],
    maxCount: 10,
    supportsImage26Extras: false,
    controls: [makeResponseFormatControl(), makeSafetyIdentifierControl(true)],
    defaults: { size: '1024x1024', n: 1 },
  }),
}

export const OPENAI_MODEL_SPECS: IsolatedModelSpec[] = [
  googleOpenAiCompatSpec,
  gptImage26Spec,
  gptImage25Spec,
  gptImage20Spec,
  gptImage1Spec,
  dalle3Spec,
  dalle2Spec,
  responsesHostSpec,
]

