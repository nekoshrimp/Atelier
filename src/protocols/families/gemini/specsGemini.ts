import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { isVertexAiUrl } from '../../endpoints'
import { isNanoBanana3 } from '../../gptImage'
import type { GeminiParams } from '../../params'
import {
  applyTransparentFormatMutex,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makePersonGenerationControl,
  makeSeedControl,
  type IsolatedModelSpec,
  type ModelParamSchema,
} from '../../shared'
import {
  GEMINI_BASE_RATIOS,
  GEMINI_ULTRAWIDE_RATIOS,
  getGeminiFormats,
  makeGeminiChatStreamControl,
  makeGeminiGroundingControls,
  makeGeminiMediaResolutionControl,
  makeGeminiStreamControl,
  makeGeminiThinkingControls,
  makeProminentPeopleControl,
} from './helpers'

const VERTEX_INLINE_25_LIMIT_BYTES = 7 * 1024 * 1024

function summarizeGeminiParams(
  _schema: ModelParamSchema<GeminiParams>,
  params: GenerationParams,
): string[] {
  const parts: string[] = []
  if (params.background === 'transparent') {
    parts.push(tr('透明底', 'Transp'))
  }
  if (params.imageTask === 'UPSCALE') {
    parts.push(tr('超分', 'Upscale'))
  } else if (params.imageTask === 'SVG_LAYERING') {
    parts.push(tr('SVG分层', 'SVG'))
  } else if (params.imageTask === 'LAYER_DECOMPOSITION') {
    parts.push(tr('图层拆解', 'Decompose'))
  }
  if (params.mediaResolution) {
    parts.push(`Media:${params.mediaResolution.toUpperCase()}`)
  }
  if (params.prominentPeople === 'BLOCK_PROMINENT_PEOPLE') {
    parts.push(tr('禁名人', 'NoVIP'))
  }
  if (params.thinkingLevel && params.thinkingLevel !== 'medium') {
    parts.push(`${tr('思考', 'Think')}:${params.thinkingLevel.toUpperCase()}`)
  }
  if (params.groundingSearch === true || params.imageSearch === true) {
    parts.push(
      params.imageSearch === true && params.groundingSearch !== true
        ? tr('搜图', 'ImgSearch')
        : tr('联网', 'Web'),
    )
  }
  if (params.streamOutput === true) {
    parts.push(tr('流式', 'Stream'))
  }
  return parts
}

export const nanoBanana3Spec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:nano-banana-3',
  priority: 95,
  matches: ({ model }) => isNanoBanana3(model),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: (_schema, current, patch) => {
    const next = { ...current, ...patch }
    const out: Partial<GenerationParams> = { ...patch }
    applyTransparentFormatMutex(current, patch, out)
    if (patch.imageTask === 'UPSCALE' || patch.imageTask === 'SVG_LAYERING') {
      if (next.groundingSearch) out.groundingSearch = false
      if (next.imageSearch) out.imageSearch = false
      if (patch.imageTask === 'UPSCALE') {
        if (!next.resolution || next.resolution === '1k') {
          out.resolution = '4k'
        }
        if (next.size) out.size = ''
      }
    }
    // 05 §5.3.3 C：图层分解任务切勿设 TRANSPARENT，否则连第 0 层底图也会被强制镂空
    if (patch.imageTask === 'LAYER_DECOMPOSITION' && next.background === 'transparent') {
      out.background = ''
    }
    if (
      (patch.groundingSearch === true || patch.imageSearch === true) &&
      (current.imageTask === 'UPSCALE' || current.imageTask === 'SVG_LAYERING')
    ) {
      out.imageTask = ''
    }
    return out
  },
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: true,
      allowedImageSizes: ['1K', '2K', '4K', '8K'],
      allowCustomPixelSize: true,
      allowSamplingParams: false,
      allowBackground: true,
      allowTask: true,
      allowedThinkingLevels: ['minimal', 'medium', 'high'],
      allowThinking: true,
      allowWebSearch: true,
      allowImageSearch: true,
      allowBinaryMaskParts: true,
      allowPersonGeneration: true,
      vertexGlobalOnly: true,
      maxRefs: 14,
    }),
  buildSchema: (ctx) => {
    const isDeepInfra = ctx.protocol === 'deepinfra'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const lowerFal = ctx.lower
    const isFalSvgLayering = isFal && /\/svg-layering$/i.test(lowerFal)
    const isFalLayerDecomp = isFal && /\/layer-decomposition$/i.test(lowerFal)
    const isFalUpsample = isFal && /\/upsample$/i.test(lowerFal)
    const isFalSegment = isFal && /\/segment$/i.test(lowerFal)
    const isFalDense = isFal && /\/dense-perception$/i.test(lowerFal)
    const isFalNoFormatSub =
      isFalSvgLayering || isFalLayerDecomp || isFalSegment || isFalDense
    const formats = isFalNoFormatSub ? [] : getGeminiFormats(ctx)
    return {
      specId: 'google:nano-banana-3',
      adapted: true,
      familyLabel: tr('Gemini Nano Banana 3 · 原生 8K', 'Gemini Nano Banana 3 · Native 8K'),
      sizeMode: isDeepInfra ? 'ratio-only' : isFalUpsample ? 'res-only' : 'ratio-res',
      ratios: isFalUpsample ? [] : isReplicate ? GEMINI_BASE_RATIOS : GEMINI_ULTRAWIDE_RATIOS,
      resolutions: isDeepInfra
        ? []
        : isFalUpsample
          ? ['2k', '4k', '8k']
          : ['1k', '2k', '4k', '8k'],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount:
        isFal && !isFalSvgLayering && !isFalLayerDecomp && !isFalUpsample && !isFalSegment && !isFalDense
          ? 4
          : 1,
      supportsImage26Extras: false,
      controls: isDeepInfra
        ? [makeSeedControl()]
        : [
            ...(!isFalSvgLayering && !isFalLayerDecomp && !isFalUpsample && !isFalSegment && !isFalDense
              ? [
                  {
                    kind: 'pills' as const,
                    key: 'background' as const,
                    label: isReplicate
                      ? tr('原生透明背景 (transparent_background)', 'Transparent Background')
                      : tr('透明通道 (background)', 'Background'),
                    options: [
                      { value: '', label: tr('默认', 'Default') },
                      ...(!isReplicate ? [{ value: 'auto', label: tr('Auto 自动', 'Auto') }] : []),
                      { value: 'transparent', label: tr('透明底 RGBA', 'Transparent RGBA') },
                      { value: 'opaque', label: tr('不透明底', 'Opaque') },
                    ],
                  },
                ]
              : []),
            ...(!isFalUpsample
              ? makeGeminiThinkingControls(
                  isReplicate ? ['minimal', 'high'] : ['minimal', 'medium', 'high'],
                  isReplicate || isFalLayerDecomp || isFalDense ? 'High' : 'Medium',
                  ctx.protocol !== 'chat-image' && !isFal && !isReplicate,
                )
              : []),
            ...(isFalLayerDecomp
              ? [
                  {
                    kind: 'number' as const,
                    key: 'maxImages' as const,
                    label: tr('拆解图层数 (num_layers, 3–6)', 'Layer Count (num_layers, 3–6)'),
                    min: 3,
                    max: 6,
                    step: 1,
                    placeholder: '4',
                  },
                ]
              : []),
            ...(ctx.protocol !== 'fal' && !isReplicate
              ? [
                  {
                    kind: 'pills' as const,
                    key: 'imageTask' as const,
                    label: tr('专属管线任务 (task)', 'Pipeline Task'),
                    options: [
                      { value: '', label: tr('标准生图 / 改图', 'Generate / Edit') },
                      { value: 'UPSCALE', label: tr('无损超分 (2K–8K)', 'Lossless Upscale (2K–8K)') },
                      { value: 'SVG_LAYERING', label: tr('SVG 矢量分层 + PNG', 'SVG Layering + PNG') },
                      {
                        value: 'LAYER_DECOMPOSITION',
                        label: tr('多图层元素拆解 (3–6层)', 'Layer Decomposition (3–6 Layers)'),
                      },
                    ],
                  },
                ]
              : []),
            ...(!isReplicate && !isFalUpsample && !isFalLayerDecomp && !isFalSegment && !isFalDense && !isFalSvgLayering
              ? makeGeminiGroundingControls(isGoogleNative || isFal)
              : []),
            ...(isFal
              ? [
                  {
                    kind: 'number' as const,
                    key: 'safetyTolerance' as const,
                    label: tr('安全宽容度 (safety_tolerance, 1-6)', 'Safety Tolerance (1-6)'),
                    min: 1,
                    max: 6,
                    step: 1,
                    placeholder: '4',
                  },
                  ...(!isFalUpsample ? [makeSeedControl()] : []),
                ]
              : []),
            ...(isGoogleNative ? [makeGeminiMediaResolutionControl(), makeGeminiStreamControl()] : []),
            ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
            // 05 §5.1.1 & §5.3.3 C：自定义 WIDTHxHEIGHT 仅 Vertex AI / Cloud Gemini Platform 支持
            ...(vertexAi
              ? [
                  makeCustomPixelSizeControl(
                    '1920x1080',
                    tr(
                      '自定义像素尺寸 (Vertex AI 专属 WIDTHxHEIGHT，自动省略比例)',
                      'Custom Pixel Size (Vertex AI WIDTHxHEIGHT, omits aspectRatio)',
                    ),
                  ),
                  makePersonGenerationControl('vertex-gemini'),
                  makeProminentPeopleControl(),
                ]
              : []),
            ...((vertexAi || (!isGoogleNative && !isFal && !isReplicate && formats.length > 0))
              ? [makeCompressionControl()]
              : []),
          ],
      defaults: { ratio: isFalUpsample ? '' : 'auto',
        resolution: isDeepInfra ? '' : isReplicate ? '1k' : '2k',
        groundingSearch: false,
        imageSearch: false,
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 6：Google Gemini Nano Banana 2.1（1K/2K/4K 无 512，严禁传 seed，含双检索接地）
// ============================================================================
export const nanoBanana21Spec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:nano-banana-2.1',
  priority: 92,
  matches: ({ slug }) => /nano[-_.]?banana[-_.]?2[-_.]1/i.test(slug),
  nativeProtocols: ['google-gemini'],
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: true,
      allowedImageSizes: ['1K', '2K', '4K'],
      allowSamplingParams: false,
      allowBackground: false,
      allowTask: false,
      allowedThinkingLevels: ['minimal', 'medium', 'high'],
      allowThinking: true,
      allowWebSearch: true,
      allowImageSearch: true,
      allowBinaryMaskParts: false,
      allowPersonGeneration: true,
      vertexGlobalOnly: true,
      maxRefs: 14,
    }),
  buildSchema: (ctx) => {
    const isDeepInfra = ctx.protocol === 'deepinfra'
    const isReplicate = ctx.protocol === 'replicate'
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const formats = getGeminiFormats(ctx)
    return {
      specId: 'google:nano-banana-2.1',
      adapted: true,
      familyLabel: 'Gemini Nano Banana 2.1',
      sizeMode: isDeepInfra ? 'ratio-only' : 'ratio-res',
      ratios: GEMINI_ULTRAWIDE_RATIOS,
      resolutions: isDeepInfra ? [] : ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount: ctx.protocol === 'fal' ? 4 : 1,
      supportsImage26Extras: false,
      controls: isDeepInfra
        ? [makeSeedControl()]
        : [
            ...(!isReplicate
              ? makeGeminiThinkingControls(
                  ['minimal', 'medium', 'high'],
                  'Medium',
                  ctx.protocol !== 'chat-image' && ctx.protocol !== 'fal',
                )
              : []),
            ...makeGeminiGroundingControls(isGoogleNative || isReplicate),
            ...(ctx.protocol === 'fal'
              ? [
                  {
                    kind: 'number' as const,
                    key: 'safetyTolerance' as const,
                    label: tr('安全宽容度 (safety_tolerance, 1-6)', 'Safety Tolerance (1-6)'),
                    min: 1,
                    max: 6,
                    step: 1,
                    placeholder: '4',
                  },
                  makeSeedControl(),
                ]
              : []),
            ...(isGoogleNative ? [makeGeminiMediaResolutionControl(), makeGeminiStreamControl()] : []),
            ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
            ...(vertexAi
              ? [makePersonGenerationControl('vertex-gemini'), makeProminentPeopleControl()]
              : []),
            ...((vertexAi || (!isGoogleNative && ctx.protocol !== 'fal' && !isReplicate && formats.length > 0))
              ? [makeCompressionControl()]
              : []),
          ],
      defaults: { ratio: 'auto',
        resolution: isDeepInfra ? '' : '1k',
        groundingSearch: false,
        imageSearch: false,
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 7：Google Gemini 3.1 Flash Lite Image（锁 1K、14 比例、不支持搜索接地）
// ============================================================================
export const gemini31FlashLiteSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:gemini-3.1-flash-lite-image',
  priority: 90,
  matches: ({ slug }) =>
    slug.includes('lite') &&
    (/gemini[-_.]?3[-_.]1/i.test(slug) ||
      /flash[-_.]image[-_.]3[-_.]1/i.test(slug) ||
      /nano[-_.]?banana/i.test(slug)),
  nativeProtocols: ['google-gemini'],
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: true,
      allowedImageSizes: ['1K'],
      allowSamplingParams: true,
      allowBackground: false,
      allowTask: false,
      allowedThinkingLevels: ['minimal', 'high'],
      allowThinking: true,
      allowWebSearch: false,
      allowImageSearch: false,
      allowBinaryMaskParts: false,
      allowPersonGeneration: true,
      vertexGlobalOnly: true,
      maxRefs: 14,
    }),
  buildSchema: (ctx) => {
    const isDeepInfra = ctx.protocol === 'deepinfra'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const formats = getGeminiFormats(ctx)
    return {
      specId: 'google:gemini-3.1-flash-lite-image',
      adapted: true,
      familyLabel: isReplicate
        ? 'Google Nano Banana 2 Lite'
        : isFal
          ? 'Google Nano Banana Lite'
          : 'Gemini 3.1 Flash Lite Image',
      sizeMode: isDeepInfra || isFal || isReplicate ? 'ratio-only' : 'ratio-res',
      ratios: GEMINI_ULTRAWIDE_RATIOS,
      resolutions:
        isDeepInfra || isFal || isReplicate ? [] : ctx.protocol === 'chat-image' ? ['512', '1k'] : ['1k'],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount: isFal ? 4 : 1,
      supportsImage26Extras: false,
      controls: isDeepInfra
        ? [makeSeedControl()]
        : isReplicate
          ? []
          : [
              ...makeGeminiThinkingControls(
                ['minimal', 'high'],
                'Minimal',
                ctx.protocol !== 'chat-image' && !isFal,
              ),
              ...(isFal
                ? [
                    {
                      kind: 'number' as const,
                      key: 'safetyTolerance' as const,
                      label: tr('安全宽容度 (safety_tolerance, 1-6)', 'Safety Tolerance (1-6)'),
                      min: 1,
                      max: 6,
                      step: 1,
                      placeholder: '4',
                    },
                  ]
                : []),
              ...(isGoogleNative ? [makeGeminiMediaResolutionControl(), makeGeminiStreamControl()] : []),
              ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
              ...(vertexAi
                ? [
                    makePersonGenerationControl('vertex-gemini'),
                    makeProminentPeopleControl(),
                    makeCompressionControl(),
                  ]
                : []),
              makeSeedControl(),
            ],
      defaults: { ratio: 'auto',
        resolution: isDeepInfra || isFal || isReplicate ? '' : '1k',
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 8：Google Gemini 3.1 Flash Image / Nano Banana 2 (唯一支持 512 / thinking MINIMAL|HIGH / 双检索接地)
// ============================================================================
export const gemini31FlashImageSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:gemini-3.1-flash-image',
  priority: 80,
  matches: ({ lower }) =>
    !lower.includes('lite') &&
    !/nano[-_.]?banana[-_.]?2[-_.]1/i.test(lower) &&
    (/gemini[-_.]?3[-_.]1.*image/i.test(lower) ||
      /flash[-_.]image[-_.]3[-_.]1/i.test(lower) ||
      /(?:^|\/)nano[-_.]?banana[-_.]?2(?=$|[-:@/])/i.test(lower)),
  nativeProtocols: ['google-gemini'],
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: true,
      allowedImageSizes: ['512', '1K', '2K', '4K'],
      allowSamplingParams: true,
      allowBackground: false,
      allowTask: false,
      allowedThinkingLevels: ['minimal', 'high'],
      allowThinking: true,
      allowWebSearch: true,
      allowImageSearch: true,
      allowBinaryMaskParts: false,
      allowPersonGeneration: true,
      vertexGlobalOnly: false,
      maxRefs: 14,
    }),
  buildSchema: (ctx) => {
    const isDeepInfra = ctx.protocol === 'deepinfra'
    const isReplicate = ctx.protocol === 'replicate'
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const formats = getGeminiFormats(ctx)
    return {
      specId: 'google:gemini-3.1-flash-image',
      adapted: true,
      familyLabel: 'Gemini 3.1 Flash Image / Nano Banana 2',
      sizeMode: isDeepInfra ? 'ratio-only' : 'ratio-res',
      ratios: GEMINI_ULTRAWIDE_RATIOS,
      // 11 §11.3.2.2 D：Replicate 上 google/nano-banana-2 严格仅支持 1K/2K/4K（无 512px / 0.5K，传必报 422）
      resolutions: isDeepInfra ? [] : isReplicate ? ['1k', '2k', '4k'] : ['512', '1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount: ctx.protocol === 'fal' ? 4 : 1,
      supportsImage26Extras: false,
      controls: isDeepInfra
        ? [makeSeedControl()]
        : isReplicate
          ? makeGeminiGroundingControls(true)
          : [
              ...makeGeminiThinkingControls(
                ['minimal', 'high'],
                'Minimal',
                ctx.protocol !== 'chat-image' && ctx.protocol !== 'fal',
              ),
              ...makeGeminiGroundingControls(
                isGoogleNative || ctx.protocol === 'fal',
              ),
              ...(ctx.protocol === 'fal'
                ? [
                    {
                      kind: 'number' as const,
                      key: 'safetyTolerance' as const,
                      label: tr('安全宽容度 (safety_tolerance, 1-6)', 'Safety Tolerance (1-6)'),
                      min: 1,
                      max: 6,
                      step: 1,
                      placeholder: '4',
                    },
                  ]
                : []),
              ...(isGoogleNative ? [makeGeminiMediaResolutionControl(), makeGeminiStreamControl()] : []),
              ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
              ...(vertexAi
                ? [makePersonGenerationControl('vertex-gemini'), makeProminentPeopleControl()]
                : []),
              ...((vertexAi || (!isGoogleNative && formats.length > 0))
                ? [makeCompressionControl()]
                : []),
              makeSeedControl(),
            ],
      defaults: { ratio: 'auto',
        resolution: isDeepInfra ? '' : '1k',
        groundingSearch: false,
        imageSearch: false,
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 9：Google Gemini 2.5 Flash Image（纯比例控制，绝不发送 imageSize/thinking/personGeneration，最多 3 图）
// ============================================================================
export const gemini25FlashImageSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:gemini-2.5-flash-image',
  priority: 25,
  matches: ({ lower }) =>
    (/gemini[-_.]?2[-_.]5/i.test(lower) && lower.includes('image')) ||
    /flash[-_.]image[-_.]2[-_.]5/i.test(lower) ||
    /(?:^|\/)nano[-_.]?banana(?=$|\/(?:edit|text-to-image)$)/i.test(lower),
  nativeProtocols: ['google-gemini'],
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: false,
      allowSamplingParams: true,
      allowBackground: false,
      allowTask: false,
      allowThinking: false,
      allowWebSearch: false,
      allowImageSearch: false,
      allowBinaryMaskParts: false,
      // 05 §5.1.1 & §5.2.1 & §5.3.3 C & §5.5.5 #5：gemini-2.5-flash-image 在 Vertex AI 不支持 personGeneration，且内联单图限 7 MB
      allowPersonGeneration: false,
      vertexGlobalOnly: false,
      maxInlineBytesVertex: VERTEX_INLINE_25_LIMIT_BYTES,
      maxRefs: 3,
    }),
  buildSchema: (ctx) => {
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const formats = getGeminiFormats(ctx)
    return {
      specId: 'google:gemini-2.5-flash-image',
      adapted: true,
      familyLabel: 'Gemini 2.5 Flash Image',
      sizeMode: 'ratio-only',
      ratios: GEMINI_BASE_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount: ctx.protocol === 'fal' ? 4 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(ctx.protocol === 'fal'
          ? [
              {
                kind: 'number' as const,
                key: 'safetyTolerance' as const,
                label: tr('安全宽容度 (safety_tolerance, 1-6)', 'Safety Tolerance (1-6)'),
                min: 1,
                max: 6,
                step: 1,
                placeholder: '4',
              },
              makeSeedControl(),
            ]
          : []),
        ...(isGoogleNative ? [makeGeminiStreamControl()] : []),
        ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
        ...(vertexAi ? [makeCompressionControl()] : []),
        ...(isGoogleNative || ctx.protocol === 'deepinfra' ? [makeSeedControl()] : []),
      ],
      defaults: { ratio: 'auto', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 10：Google Imagen 4 / Imagen 4 Ultra / Imagen 4 Fast (`predict` 专用协议)
// ============================================================================

export const gemini3ProImageSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:gemini-3-pro-image',
  priority: 75,
  matches: ({ lower }) =>
    /gemini[-_.]?3(?:[-_.]0)?[-_.]?pro[-_.]?image/i.test(lower) ||
    /nano[-_.]?banana[-_.]?pro/i.test(lower),
  nativeProtocols: ['google-gemini'],
  summarize: summarizeGeminiParams,
  executeNative: async (ctx) =>
    (await import('./generateContent')).runIsolatedGeminiGenerateContent(ctx, {
      allowImageSize: true,
      allowedImageSizes: ['1K', '2K', '4K'],
      allowSamplingParams: true,
      allowBackground: false,
      allowTask: false,
      allowedThinkingLevels: [],
      allowThinking: true,
      allowWebSearch: true,
      allowImageSearch: false,
      allowBinaryMaskParts: false,
      allowPersonGeneration: true,
      vertexGlobalOnly: true,
      maxRefs: 14,
    }),
  buildSchema: (ctx) => {
    const isDeepInfra = ctx.protocol === 'deepinfra'
    const isReplicate = ctx.protocol === 'replicate'
    const isGoogleNative = ctx.protocol === 'google-gemini'
    const vertexAi =
      isGoogleNative && !!ctx.provider?.baseURL && isVertexAiUrl(ctx.provider.baseURL)
    const formats = getGeminiFormats(ctx)
    return {
      specId: 'google:gemini-3-pro-image',
      adapted: true,
      familyLabel: 'Gemini 3 Pro Image / Nano Banana Pro',
      sizeMode: isDeepInfra ? 'ratio-only' : 'ratio-res',
      ratios: vertexAi ? GEMINI_ULTRAWIDE_RATIOS : GEMINI_BASE_RATIOS,
      resolutions: isDeepInfra ? [] : ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats,
      maxCount: ctx.protocol === 'fal' ? 4 : 1,
      supportsImage26Extras: false,
      controls: isDeepInfra
        ? [makeSeedControl()]
        : isReplicate
          ? [
              {
                kind: 'pills',
                key: 'moderation',
                label: tr('安全过滤等级 (safety_filter_level)', 'Safety Filter Level'),
                options: [
                  { value: '', label: tr('默认 (block_only_high)', 'Default (block_only_high)') },
                  { value: 'block_only_high', label: 'block_only_high' },
                  { value: 'block_medium_and_above', label: 'block_medium_and_above' },
                  { value: 'block_low_and_above', label: 'block_low_and_above' },
                ],
              },
            ]
          : [
              ...makeGeminiThinkingControls(null, 'High', ctx.protocol !== 'chat-image'),
              ...makeGeminiGroundingControls(false),
              ...(isGoogleNative ? [makeGeminiMediaResolutionControl(), makeGeminiStreamControl()] : []),
              ...(ctx.protocol === 'chat-image' ? [makeGeminiChatStreamControl()] : []),
              ...(vertexAi
                ? [makePersonGenerationControl('vertex-gemini'), makeProminentPeopleControl()]
                : []),
              ...((vertexAi || (!isGoogleNative && formats.length > 0))
                ? [makeCompressionControl()]
                : []),
              makeSeedControl(),
            ],
      defaults: { ratio: 'auto',
        resolution: isDeepInfra ? '' : isReplicate ? '2k' : '1k',
        groundingSearch: false,
        n: 1,
      },
    }
  },
}

