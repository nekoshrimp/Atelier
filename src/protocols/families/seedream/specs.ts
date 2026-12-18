import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { SeedreamParams } from '../../params'
import {
  applyTransparentFormatMutex,
  COMMON_CUSTOM_SIZE_PRESETS_4K,
  COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN,
  getPngJpegFormats,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeResponseFormatControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
} from '../../shared'
import {
  makeOptimizePromptControl,
  makeSeedreamBackgroundControl,
  makeSeedreamSafetyIdentifierControl,
  SEEDREAM_OPENROUTER_RATIOS,
  SEEDREAM_RATIOS,
  SEEDREAM_REPLICATE_12_RATIOS,
  SEEDREAM_REPLICATE_9_RATIOS,
} from './helpers'

function sanitizeSeedreamDecomposePatch(
  _schema: unknown,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const next = { ...current, ...patch }
  const out: Partial<GenerationParams> = { ...patch }
  applyTransparentFormatMutex(current, patch, out)
  // 07 §7.3.5：layer_decomposition=true 严禁传入 background，且 size 仅支持 auto/1K/1.5K/2K 枚举不支持 WxH
  if (patch.imageTask === 'LAYER_DECOMPOSITION') {
    if (next.background) out.background = ''
    if (next.size && !/^(?:auto|1k|1\.5k|2k)$/i.test(next.size.trim())) {
      out.size = ''
    }
  } else if (patch.background && current.imageTask === 'LAYER_DECOMPOSITION') {
    out.imageTask = ''
  }
  return out
}

function summarizeSeedreamParams(_schema: unknown, params: GenerationParams): string[] {
  const parts: string[] = []
  if (params.background === 'transparent') {
    parts.push(tr('透明底', 'Transp'))
  }
  if (params.imageTask === 'LAYER_DECOMPOSITION') {
    parts.push(tr('图层拆解', 'Decompose'))
  }
  if (params.textRecognition === true) {
    parts.push('OCR')
  }
  if (params.groundingSearch === true) {
    parts.push(tr('联网', 'Web'))
  }
  if (params.optimizePromptMode) {
    parts.push(`Opt:${params.optimizePromptMode}`)
  }
  if (params.sequentialMode === 'auto') {
    parts.push(tr('组图', 'Story'))
  } else if (params.sequentialMode === 'disabled') {
    parts.push(tr('单图', 'Single'))
  }
  if (params.streamOutput === true) {
    parts.push(tr('流式', 'Stream'))
  }
  return parts
}

// ============================================================================
// 独立协议 1：火山 Seedream 5.5（全场景原生 RGBA + 99 层拆解 & OCR + safety_identifier；无 sequential/stream/web_search/seed）
// ============================================================================
const seedream55Spec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-5.5',
  priority: 95,
  matches: ({ slug }) => /seedream.*5[-_.]5/i.test(slug) || /seedream\/v5\.5/i.test(slug),
  nativeProtocols: ['volcengine'],
  sanitizePatch: sanitizeSeedreamDecomposePatch,
  summarize: summarizeSeedreamParams,
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'dynamic',
      sizeFamily: 'v5-gen',
      allowedTierSizes: ['1K', '1.5K', '2K'],
      minCustomPixels: 921_600,
      maxCustomPixels: 8_294_400,
      allowRefImages: true,
      maxRefs: 10,
      allowOutputFormat: true,
      backgroundMode: 'full',
      allowOptimizePrompt: 'standard-only',
      allowWebSearchTool: false,
      allowSequential: false,
      allowLayerDecomposition: true,
      allowLayerDecompositionOptions: true,
      maxDecomposeLayers: 100,
      allowTextRecognition: true,
      allowSafetyIdentifier: true,
      allowStream: false,
      allowSeed: false,
      allowGuidanceScale: false,
    }),
  buildSchema: ({ protocol, lower }) => {
    const isNativeArk = protocol === 'volcengine'
    const isFal = protocol === 'fal'
    const isFalLayerize = isFal && /\/layerize$/i.test(lower)
    const allowOrDecompose = protocol === 'openrouter'
    return {
      specId: 'volcengine:seedream-5.5',
      adapted: true,
      familyLabel: isFalLayerize
        ? tr('Seedream 5.5 Layerize 图层拆解 (fal)', 'Seedream 5.5 Layerize (fal)')
        : tr('火山 Seedream 5.5（透明底 & 99层拆解）', 'Seedream 5.5 (Transparent & 99-Layer)'),
      sizeMode: isFalLayerize ? 'res-only' : 'ratio-res',
      ratios: isFalLayerize
        ? []
        : allowOrDecompose
          ? SEEDREAM_OPENROUTER_RATIOS
          : SEEDREAM_RATIOS,
      resolutions: isFalLayerize ? ['auto', '1k', '1.5k', '2k'] : ['1k', '1.5k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: isFal && !isFalLayerize ? 6 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(!isFalLayerize ? [makeSeedreamBackgroundControl(true)] : []),
        ...(isFalLayerize
          ? [
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('拆解总层数上限 (max_images, 2-100)', 'Max Decomposed Layers (2-100)'),
                min: 2,
                max: 100,
                step: 1,
                placeholder: tr('默认 (30)', 'Default (30)'),
              },
              {
                kind: 'boolean' as const,
                key: 'textRecognition' as const,
                label: tr('OCR 富文本识别 (enable_text_recognition)', 'OCR Text Recognition'),
                allowDefault: true,
                trueLabel: tr('开启 OCR', 'On'),
                falseLabel: tr('关闭', 'Off'),
              },
            ]
          : []),
        ...(isFal
          ? [
              makeWatermarkControl(),
              ...(!isFalLayerize
                ? [makeCustomPixelSizeControl('2048x2048', undefined, COMMON_CUSTOM_SIZE_PRESETS_4K)]
                : []),
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(isNativeArk || allowOrDecompose
          ? [
              {
                kind: 'pills' as const,
                key: 'imageTask' as const,
                label: tr('专属管线任务 (layer_decomposition)', 'Pipeline Task'),
                options: [
                  { value: '', label: tr('标准生图 / 改图', 'Generate / Edit') },
                  {
                    value: 'LAYER_DECOMPOSITION',
                    label: allowOrDecompose
                      ? tr('图层拆解 (1底图 + 2–16 层 RGBA)', 'Layer Decomposition (2–16 RGBA)')
                      : tr('图层拆解 (1底图 + 最多99层 RGBA)', 'Layer Decomposition (up to 99 RGBA)'),
                  },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: allowOrDecompose
                  ? tr('拆解总层数上限 (2-16)', 'Max Decomposed Layers (2-16)')
                  : tr('拆解总层数上限 (2-100，默认50 IPM限≤50)', 'Max Decomposed Layers (2-100, <=50 at default 50 IPM)'),
                min: 2,
                max: allowOrDecompose ? 16 : 100,
                step: 1,
                placeholder: allowOrDecompose ? tr('默认 (8)', 'Default (8)') : tr('默认 (30)', 'Default (30)'),
                visibleWhen: (p: GenerationParams) => p.imageTask === 'LAYER_DECOMPOSITION',
              },
              ...(isNativeArk
                ? [
                    {
                      kind: 'boolean' as const,
                      key: 'textRecognition' as const,
                      label: tr('图层文字 OCR 识别 (text_recognition)', 'Layer OCR (text_recognition)'),
                      allowDefault: true,
                      trueLabel: tr('开启 OCR', 'On'),
                      falseLabel: tr('关闭', 'Off'),
                      visibleWhen: (p: GenerationParams) => p.imageTask === 'LAYER_DECOMPOSITION',
                    },
                  ]
                : []),
            ]
          : []),
        ...(isNativeArk || protocol === 'deepinfra' ? [makeOptimizePromptControl(false)] : []),
        ...(allowOrDecompose
          ? [makeCustomPixelSizeControl('2560x1440', undefined, COMMON_CUSTOM_SIZE_PRESETS_4K)]
          : []),
        ...(isNativeArk
          ? [
              makeWatermarkControl(),
              makeCustomPixelSizeControl('2816x1584', undefined, COMMON_CUSTOM_SIZE_PRESETS_4K),
              makeResponseFormatControl(),
              makeSeedreamSafetyIdentifierControl(),
            ]
          : []),
      ],
      defaults: { ratio: isFalLayerize ? '' : 'auto',
        resolution: isFalLayerize ? 'auto' : '2k',
        ...(isNativeArk ? { watermark: false } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 2：火山 Seedream 5.0 Pro（1K/1.5K/2K + 单张 RGBA PNG 透明底 + 16层拆解 + standard/fast + safety_identifier）
// ============================================================================
const seedream50ProSpec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-5.0-pro',
  priority: 90,
  matches: ({ slug }) =>
    /seedream.*5[-_.]?0?[-_.]?pro/i.test(slug) || /seedream\/v5\/pro/i.test(slug),
  nativeProtocols: ['volcengine'],
  sanitizePatch: sanitizeSeedreamDecomposePatch,
  summarize: summarizeSeedreamParams,
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'dynamic',
      sizeFamily: 'v5-gen',
      allowedTierSizes: ['1K', '1.5K', '2K'],
      minCustomPixels: 921_600,
      maxCustomPixels: 4_624_220,
      allowRefImages: true,
      maxRefs: 10,
      allowOutputFormat: true,
      backgroundMode: 'opaque-transparent-single-png',
      allowOptimizePrompt: 'standard-and-fast',
      allowWebSearchTool: false,
      allowSequential: false,
      allowLayerDecomposition: true,
      allowLayerDecompositionOptions: false,
      maxDecomposeLayers: 17,
      allowSafetyIdentifier: true,
      allowStream: false,
      allowSeed: false,
      allowGuidanceScale: false,
    }),
  buildSchema: ({ protocol, lower }) => {
    const isNativeArk = protocol === 'volcengine'
    const isOpenRouter = protocol === 'openrouter'
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    const isFalLayerize = isFal && /\/layerize$/i.test(lower)
    return {
      specId: 'volcengine:seedream-5.0-pro',
      adapted: true,
      familyLabel: isFalLayerize
        ? tr('Seedream 5.0 Pro Layerize (fal)', 'Seedream 5.0 Pro Layerize (fal)')
        : tr('火山 Seedream 5.0 Pro', 'Seedream 5.0 Pro'),
      sizeMode: isFalLayerize ? 'res-only' : 'ratio-res',
      ratios: isFalLayerize
        ? []
        : isReplicate
          ? SEEDREAM_REPLICATE_9_RATIOS
          : isOpenRouter
            ? SEEDREAM_OPENROUTER_RATIOS
            : SEEDREAM_RATIOS,
      resolutions: isFalLayerize
        ? ['auto', '1k', '1.5k', '2k']
        : isReplicate
          ? ['1k', '1.5k', '2k']
          : ['1k', '1.5k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: isFal && !isFalLayerize ? 6 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenRouter
          ? [makeSeedreamBackgroundControl(true), makeCustomPixelSizeControl('2560x1440'), makeSeedControl()]
          : []),
        ...(isNativeArk || (isFal && !isFalLayerize) ? [makeSeedreamBackgroundControl(false)] : []),
        ...(isNativeArk || protocol === 'replicate'
          ? [
              {
                kind: 'pills' as const,
                key: 'imageTask' as const,
                label: tr('专属管线任务 (layer_decomposition)', 'Pipeline Task'),
                options: [
                  { value: '', label: tr('标准生图 / 改图', 'Generate / Edit') },
                  {
                    value: 'LAYER_DECOMPOSITION',
                    label: tr('图层拆解 (1底图 + 最多16层 RGBA)', 'Layer Decomposition (up to 16 RGBA)'),
                  },
                ],
              },
            ]
          : []),
        ...(isNativeArk || protocol === 'deepinfra' || isFal ? [makeOptimizePromptControl(true)] : []),
        ...(isFal
          ? [
              makeWatermarkControl(),
              ...(!isFalLayerize ? [makeCustomPixelSizeControl('2048x2048')] : []),
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(isNativeArk
          ? [
              makeWatermarkControl(),
              makeCustomPixelSizeControl('2816x1584'),
              makeResponseFormatControl(),
              makeSeedreamSafetyIdentifierControl(),
            ]
          : []),
      ],
      defaults: { ratio: isFalLayerize ? '' : 'auto',
        resolution: isFalLayerize ? 'auto' : '2k',
        ...(isNativeArk ? { watermark: false } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 3：火山 Seedream 5.0 Flash（1K/1.5K/2K + 单张 RGBA PNG 透明底 + 16层拆解 + standard 优化 + safety_identifier）
// ============================================================================
const seedream50FlashSpec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-5.0-flash',
  priority: 90,
  matches: ({ slug }) =>
    /seedream.*5[-_.]?0[-_.]?flash/i.test(slug) || /seedream\/v5\/flash/i.test(slug),
  nativeProtocols: ['volcengine'],
  sanitizePatch: sanitizeSeedreamDecomposePatch,
  summarize: summarizeSeedreamParams,
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'dynamic',
      sizeFamily: 'v5-gen',
      allowedTierSizes: ['1K', '1.5K', '2K'],
      minCustomPixels: 921_600,
      maxCustomPixels: 4_624_220,
      allowRefImages: true,
      maxRefs: 10,
      allowOutputFormat: true,
      backgroundMode: 'opaque-transparent-single-png',
      allowOptimizePrompt: 'standard-only',
      allowWebSearchTool: false,
      allowSequential: false,
      allowLayerDecomposition: true,
      allowLayerDecompositionOptions: false,
      maxDecomposeLayers: 17,
      allowSafetyIdentifier: true,
      allowStream: false,
      allowSeed: false,
      allowGuidanceScale: false,
    }),
  buildSchema: ({ protocol, lower }) => {
    const isNativeArk = protocol === 'volcengine'
    const isOpenRouter = protocol === 'openrouter'
    const isFal = protocol === 'fal'
    const isFalLayerize = isFal && /\/layerize$/i.test(lower)
    return {
      specId: 'volcengine:seedream-5.0-flash',
      adapted: true,
      familyLabel: isFalLayerize
        ? tr('Seedream 5.0 Flash Layerize (fal)', 'Seedream 5.0 Flash Layerize (fal)')
        : tr('火山 Seedream 5.0 Flash', 'Seedream 5.0 Flash'),
      sizeMode: isFalLayerize ? 'res-only' : 'ratio-res',
      ratios: isFalLayerize ? [] : isOpenRouter ? SEEDREAM_OPENROUTER_RATIOS : SEEDREAM_RATIOS,
      resolutions: isFalLayerize ? ['auto', '1k', '1.5k', '2k'] : ['1k', '1.5k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: isFal && !isFalLayerize ? 6 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenRouter
          ? [makeSeedreamBackgroundControl(true), makeCustomPixelSizeControl('2560x1440'), makeSeedControl()]
          : []),
        ...(isFal
          ? [
              ...(!isFalLayerize ? [makeSeedreamBackgroundControl(false)] : []),
              makeWatermarkControl(),
              ...(!isFalLayerize ? [makeCustomPixelSizeControl('2048x2048')] : []),
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(isNativeArk
          ? [
              makeSeedreamBackgroundControl(false),
              {
                kind: 'pills' as const,
                key: 'imageTask' as const,
                label: tr('专属管线任务 (layer_decomposition)', 'Pipeline Task'),
                options: [
                  { value: '', label: tr('标准生图 / 改图', 'Generate / Edit') },
                  {
                    value: 'LAYER_DECOMPOSITION',
                    label: tr('图层拆解 (1底图 + 最多16层 RGBA)', 'Layer Decomposition (up to 16 RGBA)'),
                  },
                ],
              },
              makeOptimizePromptControl(false),
              makeWatermarkControl(),
              makeCustomPixelSizeControl('2816x1584'),
              makeResponseFormatControl(),
              makeSeedreamSafetyIdentifierControl(),
            ]
          : []),
      ],
      defaults: { ratio: isFalLayerize ? '' : 'auto',
        resolution: isFalLayerize ? 'auto' : '2k',
        ...(isNativeArk ? { watermark: false } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 4：Seedream 5.0 Lite / seedream-5-0-260128（海外 BytePlus 现役：2K/3K/4K + 组图 + 流式 + 唯一支持 web_search）
// ============================================================================
const seedream50LiteSpec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-5.0-lite',
  priority: 85,
  matches: ({ slug }) =>
    /seedream.*5/i.test(slug) &&
    !/seedream.*(?:5[-_.]5|v5\.5|5[-_.]?0?[-_.]?(?:pro|flash)|v5\/(?:pro|flash))/i.test(slug),
  nativeProtocols: ['volcengine'],
  summarize: summarizeSeedreamParams,
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'dynamic',
      sizeFamily: 'v4-lite',
      allowedTierSizes: ['2K', '3K', '4K'],
      minCustomPixels: 3_686_400,
      maxCustomPixels: 16_777_216,
      allowRefImages: true,
      maxRefs: 14,
      allowOutputFormat: true,
      backgroundMode: 'none',
      allowOptimizePrompt: 'standard-only',
      allowWebSearchTool: true,
      allowSequential: true,
      allowLayerDecomposition: false,
      allowStream: true,
      allowSeed: false,
      allowGuidanceScale: false,
    }),
  buildSchema: ({ protocol }) => {
    const isNativeArk = protocol === 'volcengine'
    const isOpenRouter = protocol === 'openrouter'
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    return {
      specId: 'volcengine:seedream-5.0-lite',
      adapted: true,
      familyLabel: isReplicate
        ? tr('Seedream 5 Lite（2K/3K · 组图 · Replicate）', 'Seedream 5 Lite (2K/3K · Storyboard · Replicate)')
        : tr('Seedream 5.0 Lite（2K–4K · 组图 · 联网）', 'Seedream 5.0 Lite (2K–4K · Storyboard · Web)'),
      sizeMode: 'ratio-res',
      ratios: isReplicate
        ? SEEDREAM_REPLICATE_9_RATIOS
        : isOpenRouter
          ? SEEDREAM_OPENROUTER_RATIOS
          : SEEDREAM_RATIOS,
      resolutions: isReplicate ? ['2k', '3k'] : isOpenRouter ? ['2k', '4k'] : ['2k', '3k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: isFal ? 6 : isOpenRouter || protocol === 'together' ? 4 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenRouter
          ? [
              makeCustomPixelSizeControl('2560x1440', undefined, COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN),
              makeSeedControl(),
            ]
          : []),
        ...(isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图模式 (sequential_image_generation)', 'Sequential Storyboard'),
                options: [
                  { value: '', label: tr('默认 (Disabled)', 'Default (Disabled)') },
                  { value: 'disabled', label: tr('Disabled 单图', 'Disabled (Single)') },
                  { value: 'auto', label: tr('Auto 连贯组图', 'Auto Storyboard') },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('连贯组图张数上限 (max_images, 1-15)', 'Max Storyboard Images (1-15)'),
                min: 1,
                max: 15,
                step: 1,
                placeholder: '1',
                visibleWhen: (p: GenerationParams) => p.sequentialMode === 'auto',
              },
            ]
          : []),
        ...(isFal
          ? [
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图模式 (sequential_image_generation)', 'Sequential Storyboard'),
                options: [
                  { value: '', label: tr('默认', 'Default') },
                  { value: 'disabled', label: tr('Disabled 单图', 'Disabled (Single)') },
                  { value: 'auto', label: tr('Auto 连贯组图', 'Auto Storyboard') },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('连贯组图张数上限 (max_images, 1-15)', 'Max Storyboard Images (1-15)'),
                min: 1,
                max: 15,
                step: 1,
                placeholder: '1',
              },
              makeWatermarkControl(),
              makeCustomPixelSizeControl('2048x2048', undefined, COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN),
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(isNativeArk
          ? [
              makeOptimizePromptControl(false),
              {
                kind: 'boolean' as const,
                key: 'groundingSearch' as const,
                label: tr('联网搜索增强 (tools: web_search)', 'Web Search (tools: web_search)'),
                allowDefault: false,
                falseLabel: tr('关闭', 'Off'),
                trueLabel: tr('开启实时检索', 'Live Search'),
              },
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图故事板 (sequential)', 'Sequential Storyboard'),
                options: [
                  { value: '', label: tr('默认', 'Default') },
                  { value: 'disabled', label: tr('Disabled 强制单图', 'Disabled (Single)') },
                  { value: 'auto', label: tr('Auto 连贯组图', 'Auto Storyboard') },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('组图上限张数 (1-15)', 'Max Storyboard Images (1-15)'),
                min: 1,
                max: 15,
                step: 1,
                placeholder: '4',
                visibleWhen: (p: GenerationParams) => p.sequentialMode === 'auto',
              },
              {
                kind: 'boolean' as const,
                key: 'streamOutput' as const,
                label: tr('流式返回 (stream，组图防超时)', 'Streaming Output (stream)'),
                allowDefault: false,
                falseLabel: tr('关闭', 'Off'),
                trueLabel: tr('开启 SSE 流式', 'Stream On'),
              },
              makeWatermarkControl(),
              makeCustomPixelSizeControl('2848x1600', undefined, COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN),
              makeResponseFormatControl(),
            ]
          : []),
      ],
      defaults: { ratio: 'auto',
        resolution: '2k',
        ...(isNativeArk ? { watermark: false, groundingSearch: false } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 5：火山 Seedream 4.5 / 4.0（4.0 支持 standard/fast + 1K/2K/4K；4.5 仅 standard + 2K/4K 且下限 3.68M px）
// ============================================================================
const seedream4xSpec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-4.x',
  priority: 80,
  matches: ({ slug }) =>
    (slug.includes('seedream') || slug.includes('seededit')) &&
    !/seed(?:ream|edit)[-_./]?v?3/i.test(slug) &&
    !/seedream.*5/i.test(slug),
  nativeProtocols: ['volcengine'],
  summarize: summarizeSeedreamParams,
  executeNative: async (ctx) => {
    const is45 = /seedream.*4[-_.]?5/i.test(ctx.model)
    return (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'dynamic',
      sizeFamily: 'v4-lite',
      allowedTierSizes: is45 ? ['2K', '4K'] : ['1K', '2K', '4K'],
      minCustomPixels: is45 ? 3_686_400 : 921_600,
      maxCustomPixels: 16_777_216,
      allowRefImages: true,
      maxRefs: 14,
      allowOutputFormat: false,
      backgroundMode: 'none',
      allowOptimizePrompt: is45 ? 'standard-only' : 'standard-and-fast',
      allowWebSearchTool: false,
      allowSequential: true,
      allowLayerDecomposition: false,
      allowStream: true,
      allowSeed: false,
      allowGuidanceScale: false,
    })
  },
  buildSchema: ({ protocol, slug }) => {
    const is45 = /seedream.*4[-_.]?5/i.test(slug)
    const isNativeArk = protocol === 'volcengine'
    const isOpenRouter = protocol === 'openrouter'
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    return {
      specId: 'volcengine:seedream-4.x',
      adapted: true,
      familyLabel: is45 ? tr('火山 Seedream 4.5', 'Seedream 4.5') : tr('火山 Seedream 4.0', 'Seedream 4.0'),
      sizeMode: 'ratio-res',
      ratios: isReplicate
        ? is45
          ? SEEDREAM_REPLICATE_12_RATIOS
          : SEEDREAM_REPLICATE_9_RATIOS
        : isOpenRouter
          ? SEEDREAM_OPENROUTER_RATIOS
          : SEEDREAM_RATIOS,
      resolutions: isOpenRouter ? ['1k', '2k', '4k'] : is45 ? ['2k', '4k'] : ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: isOpenRouter ? 10 : isFal ? 6 : protocol === 'together' ? 4 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenRouter
          ? [
              makeCustomPixelSizeControl(
                '2048x2048',
                undefined,
                is45 ? COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN : COMMON_CUSTOM_SIZE_PRESETS_4K,
              ),
              makeSeedControl(),
            ]
          : []),
        ...(isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图模式 (sequential_image_generation)', 'Sequential Storyboard'),
                options: [
                  { value: '', label: tr('默认 (Disabled)', 'Default (Disabled)') },
                  { value: 'disabled', label: tr('Disabled 单图', 'Disabled (Single)') },
                  { value: 'auto', label: tr('Auto 连贯组图', 'Auto Storyboard') },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('组图上限张数 (max_images, 1-15)', 'Max Storyboard Images (1-15)'),
                min: 1,
                max: 15,
                step: 1,
                placeholder: '1',
                visibleWhen: (p: GenerationParams) => p.sequentialMode === 'auto',
              },
              ...(!is45
                ? [
                    {
                      kind: 'boolean' as const,
                      key: 'promptExtend' as const,
                      label: tr('服务端提示词增强 (enhance_prompt)', 'Enhance Prompt'),
                      allowDefault: true,
                      trueLabel: tr('开启', 'On'),
                      falseLabel: tr('关闭', 'Off'),
                    },
                  ]
                : [makeDisableSafetyCheckerControl()]),
              makeCustomPixelSizeControl(
                '2048x2048',
                tr('自定义像素尺寸 (1024–4096)', 'Custom Pixel Size (1024–4096)'),
                is45 ? COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN : COMMON_CUSTOM_SIZE_PRESETS_4K,
              ),
            ]
          : []),
        ...(isFal
          ? [
              ...(!is45 ? [makeOptimizePromptControl(true)] : []),
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('连贯组图张数上限 (max_images, 1-6)', 'Max Storyboard Images (1-6)'),
                min: 1,
                max: 6,
                step: 1,
                placeholder: '1',
              },
              makeCustomPixelSizeControl(
                '2048x2048',
                undefined,
                is45 ? COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN : COMMON_CUSTOM_SIZE_PRESETS_4K,
              ),
              makeDisableSafetyCheckerControl(),
              makeSeedControl(),
            ]
          : []),
        ...(isNativeArk
          ? [
              makeOptimizePromptControl(!is45),
              makeWatermarkControl(),
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图故事板 (sequential)', 'Sequential Storyboard'),
                options: [
                  { value: '', label: tr('默认', 'Default') },
                  { value: 'disabled', label: tr('Disabled 强制单图', 'Disabled (Single)') },
                  { value: 'auto', label: tr('Auto 连贯组图', 'Auto Storyboard') },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: tr('组图上限张数 (1-15)', 'Max Storyboard Images (1-15)'),
                min: 1,
                max: 15,
                step: 1,
                placeholder: '4',
                visibleWhen: (p: GenerationParams) => p.sequentialMode === 'auto',
              },
              {
                kind: 'boolean' as const,
                key: 'streamOutput' as const,
                label: tr('流式返回 (stream，组图防超时)', 'Streaming Output (stream)'),
                allowDefault: false,
                falseLabel: tr('关闭', 'Off'),
                trueLabel: tr('开启 SSE 流式', 'Stream On'),
              },
              makeCustomPixelSizeControl(
                '2048x2048',
                undefined,
                is45 ? COMMON_CUSTOM_SIZE_PRESETS_HIGH_MIN : COMMON_CUSTOM_SIZE_PRESETS_4K,
              ),
              makeResponseFormatControl(),
            ]
          : []),
      ],
      defaults: { ratio: 'auto',
        resolution: '2k',
        ...(isNativeArk ? { watermark: false } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 6：火山 SeedEdit 3.0（已于 2026-01/03 停服；固定 size="adaptive"，必传 1 图，guidance_scale 默认 5.5，支持 seed）
// ============================================================================
const seededit30Spec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seededit-3.0',
  priority: 85,
  matches: ({ slug }) => /seededit[-_.]?3/i.test(slug),
  nativeProtocols: ['volcengine'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'adaptive',
      requireSingleRef: true,
      allowRefImages: true,
      maxRefs: 1,
      allowOutputFormat: false,
      backgroundMode: 'none',
      allowOptimizePrompt: 'none',
      allowWebSearchTool: false,
      allowSequential: false,
      allowLayerDecomposition: false,
      allowStream: false,
      allowSeed: true,
      allowGuidanceScale: true,
    }),
  buildSchema: ({ protocol }) => ({
    specId: 'volcengine:seededit-3.0',
    adapted: true,
    familyLabel: tr('火山 SeedEdit 3.0（已停服 · 单图自适应编辑）', 'Volcengine SeedEdit 3.0 (EOS · Adaptive Edit)'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      ...(protocol === 'volcengine' ? [makeWatermarkControl(), makeResponseFormatControl()] : []),
      {
        kind: 'number',
        key: 'guidanceScale',
        label: tr('引导强度 (guidance_scale)', 'Guidance Scale'),
        min: 1,
        max: 10,
        step: 0.5,
        placeholder: tr('默认 (5.5)', 'Default (5.5)'),
      },
      { ...makeSeedControl(), min: -1 },
    ],
    defaults: { ...(protocol === 'volcengine' ? { watermark: false } : {}), n: 1 },
  }),
}

// ============================================================================
// 独立协议 7：火山 Seedream 3.0 T2I（已于 2026-05 停服；纯文生图，支持 seed 与 guidance_scale 默认 2.5）
// ============================================================================
const seedream30Spec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:seedream-3.0',
  priority: 85,
  matches: ({ slug }) => /seedream[-_./]?v?3/i.test(slug),
  nativeProtocols: ['volcengine'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedSeedream(ctx, {
      sizingMode: 'fixed',
      allowRefImages: false,
      maxRefs: 0,
      allowOutputFormat: false,
      backgroundMode: 'none',
      allowOptimizePrompt: 'none',
      allowWebSearchTool: false,
      allowSequential: false,
      allowLayerDecomposition: false,
      allowStream: false,
      allowSeed: true,
      allowGuidanceScale: true,
    }),
  buildSchema: ({ protocol }) => {
    const isReplicate = protocol === 'replicate'
    if (isReplicate) {
      return {
        specId: 'volcengine:seedream-3.0',
        adapted: true,
        familyLabel: tr('ByteDance Seedream 3 (Replicate)', 'ByteDance Seedream 3 (Replicate)'),
        sizeMode: 'ratio-res',
        ratios: ['16:9', '1:1', '3:4', '4:3', '9:16', '2:3', '3:2', '21:9'],
        resolutions: ['small', 'regular', 'big'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'number',
            key: 'guidanceScale',
            label: tr('引导强度 (guidance_scale, 1-10)', 'Guidance Scale (1-10)'),
            min: 1,
            max: 10,
            step: 0.5,
            placeholder: '2.5',
          },
          makeCustomPixelSizeControl('2048x2048', tr('自定义像素尺寸 (512–2048，覆写比例)', 'Custom Size (512–2048)')),
          makeSeedControl(),
        ],
        defaults: { ratio: '16:9', resolution: 'regular', n: 1 },
      }
    }
    return {
      specId: 'volcengine:seedream-3.0',
      adapted: true,
      familyLabel: tr('火山 Seedream 3.0 T2I（已停服）', 'Volcengine Seedream 3.0 T2I (EOS)'),
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes: [
        { value: '1024x1024', label: '1:1 (1024×1024)' },
        { value: '1344x768', label: '16:9 (1344×768)' },
        { value: '768x1344', label: '9:16 (768×1344)' },
        { value: '1152x864', label: '4:3 (1152×864)' },
        { value: '864x1152', label: '3:4 (864×1152)' },
        { value: '2048x2048', label: tr('2K 方形 (2048×2048)', '2K Square (2048×2048)') },
      ],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        ...(protocol === 'volcengine' ? [makeWatermarkControl(), makeResponseFormatControl()] : []),
        {
          kind: 'number',
          key: 'guidanceScale',
          label: tr('引导强度 (guidance_scale)', 'Guidance Scale'),
          min: 1,
          max: 10,
          step: 0.5,
          placeholder: tr('默认 (2.5)', 'Default (2.5)'),
        },
        { ...makeSeedControl(), min: -1 },
      ],
      defaults: { size: '1024x1024', ...(protocol === 'volcengine' ? { watermark: false } : {}), n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 8：ByteDance 即梦 Dreamina 3.1（11 §11.3.3.6：Replicate 官方高美感文生图，use_pre_llm 严禁 enhance_prompt）
// ============================================================================
const dreamina31Spec: IsolatedModelSpec<SeedreamParams> = {
  id: 'volcengine:dreamina-3.1',
  priority: 90,
  matches: ({ slug }) => /dreamina[-_.]?3[-_.]1/i.test(slug),
  buildSchema: () => ({
    specId: 'volcengine:dreamina-3.1',
    adapted: true,
    familyLabel: tr('即梦 Dreamina 3.1 (1K/2K · use_pre_llm)', 'ByteDance Dreamina 3.1'),
    sizeMode: 'ratio-res',
    ratios: ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '21:9', '9:21'],
    resolutions: ['1k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'boolean',
        key: 'promptExtend',
        label: tr('前置 LLM 美学重构 (use_pre_llm)', 'Pre-LLM Prompt Rewrite (use_pre_llm)'),
        allowDefault: true,
        trueLabel: tr('开启', 'On'),
        falseLabel: tr('关闭', 'Off'),
      },
      makeCustomPixelSizeControl('1328x1328', tr('自定义像素尺寸 (512–3024，覆写比例)', 'Custom Size (512–3024)')),
      makeSeedControl(),
    ],
    defaults: { ratio: '1:1', resolution: '2k', n: 1 },
  }),
}

export const SEEDREAM_MODEL_SPECS: IsolatedModelSpec[] = [
  dreamina31Spec,
  seededit30Spec,
  seedream30Spec,
  seedream55Spec,
  seedream50ProSpec,
  seedream50FlashSpec,
  seedream50LiteSpec,
  seedream4xSpec,
]

