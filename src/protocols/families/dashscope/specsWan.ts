import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { DashScopeParams } from '../../params'
import {
  getStandardFormats,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
  type OptionItem,
} from '../../shared'
import {
  REGION_BEIJING_ONLY,
  REGION_BJ_SG,
  REGION_WAN26,
  WANX21_EDIT_FUNCTIONS,
  WANX_V1_STYLES,
} from './helpers'

export const wan27Spec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wan-2.7',
  priority: 90,
  matches: ({ lower }) => /(?:^|\/)wan[-_./]?v?2[-_.]7(?=$|[-_./:@])/i.test(lower),
  nativeProtocols: ['dashscope'],
  sanitizePatch: (_s, current, patch) => {
    const next = { ...current, ...patch }
    const out: Partial<GenerationParams> = { ...patch }
    if (patch.sequentialMode === 'auto') {
      if (next.thinkingMode) out.thinkingMode = null
      if (next.paletteColors?.trim()) out.paletteColors = ''
    } else if (patch.thinkingMode === true && next.sequentialMode === 'auto') {
      out.sequentialMode = ''
    } else if (patch.paletteColors?.trim() && next.sequentialMode === 'auto') {
      out.sequentialMode = ''
    }
    return out
  },
  summarize: (_s, params) => {
    const parts: string[] = []
    if (params.sequentialMode === 'auto') parts.push(tr('组图', 'Story'))
    else if (params.sequentialMode === 'disabled') parts.push(tr('单图', 'Single'))
    if (params.bboxList?.trim()) parts.push('BBox')
    if (params.paletteColors?.trim()) parts.push(tr('控色', 'Palette'))
    if (params.dashscopeAsync === true) parts.push(tr('异步', 'Async'))
    return parts
  },
  executeNative: async (ctx) => {
    const isPro = /pro/i.test(ctx.model)
    return (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: false,
      allowRefImages: true,
      maxRefs: 9,
      allowPromptExtend: false,
      allowThinkingMode: true,
      allowSequential: true,
      maxSequentialCount: 12,
      allowColorPalette: true,
      allowBboxList: true,
      allowNegativePrompt: false,
      allow4k: isPro,
      restrict4kToPureT2i: true,
      allowAsyncMode: true,
      supportedRegions: REGION_BJ_SG,
      maxRefBytes: 20 * 1024 * 1024,
      maxPromptChars: 5000,
      pixelAreaBounds: {
        min: 768 * 768,
        max: 2048 * 2048,
        maxPureT2iPro: 4096 * 4096,
        minRatio: 1 / 8,
        maxRatio: 8,
      },
    })
  },
  buildSchema: ({ protocol, lower, slug }) => {
    const isPro = slug.includes('pro')
    if (protocol === 'fal') {
      const isEdit = /\/edit$/i.test(lower)
      return {
        specId: 'dashscope:wan-2.7',
        adapted: true,
        familyLabel: isPro ? 'Wan 2.7 Pro (fal)' : 'Wan 2.7 (fal)',
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: isEdit ? 4 : 5,
        supportsImage26Extras: false,
        controls: [
          ...(isEdit
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('编辑指令扩展 (enable_prompt_expansion)', 'Prompt Expansion'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : []),
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: '1:1', n: 1 },
      }
    }
    if (protocol === 'replicate') {
      // 11 §11.3.6.6：Replicate Wan 2.7 严格封闭星号枚举（标准 12 项 / Pro 18 项，4K 仅纯文生图）且 OpenAPI 硬限 num_outputs ≤ 4
      const baseSizes: OptionItem[] = [
        { value: '2K', label: tr('2K 自适应 (默认)', '2K Auto (Default)') },
        { value: '1K', label: tr('1K 自适应', '1K Auto') },
        { value: '1024*1024', label: '1:1 1K (1024*1024)' },
        { value: '2048*2048', label: '1:1 2K (2048*2048)' },
        { value: '1280*720', label: '16:9 1K (1280*720)' },
        { value: '720*1280', label: '9:16 1K (720*1280)' },
        { value: '2048*1152', label: '16:9 2K (2048*1152)' },
        { value: '1152*2048', label: '9:16 2K (1152*2048)' },
        { value: '1024*768', label: '4:3 1K (1024*768)' },
        { value: '768*1024', label: '3:4 1K (768*1024)' },
        { value: '2048*1536', label: '4:3 2K (2048*1536)' },
        { value: '1536*2048', label: '3:4 2K (1536*2048)' },
      ]
      const proSizes: OptionItem[] = [
        ...baseSizes,
        { value: '4K', label: tr('4K 自适应（仅纯文生图）', '4K Auto (Pure T2I Only)') },
        { value: '4096*4096', label: '1:1 4K (4096*4096 · T2I)' },
        { value: '4096*2304', label: '16:9 4K (4096*2304 · T2I)' },
        { value: '2304*4096', label: '9:16 4K (2304*4096 · T2I)' },
        { value: '4096*3072', label: '4:3 4K (4096*3072 · T2I)' },
        { value: '3072*4096', label: '3:4 4K (3072*4096 · T2I)' },
      ]
      return {
        specId: 'dashscope:wan-2.7',
        adapted: true,
        familyLabel: isPro
          ? tr('万相 Wan 2.7 Image Pro（封闭尺寸枚举 · ≤4张）', 'Wan 2.7 Image Pro (Replicate)')
          : tr('万相 Wan 2.7 Image（封闭尺寸枚举 · ≤4张）', 'Wan 2.7 Image (Replicate)'),
        sizeMode: 'fixed-sizes',
        ratios: [],
        resolutions: [],
        fixedSizes: isPro ? proSizes : baseSizes,
        qualities: [],
        formats: [],
        maxCount: 4,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'boolean',
            key: 'thinkingMode',
            label: tr('构图思考模式 (thinking_mode，纯文生图单图生效)', 'Thinking Mode (Pure T2I Single Only)'),
            allowDefault: true,
            trueLabel: tr('开启思考', 'On'),
            falseLabel: tr('关闭', 'Off'),
            visibleWhen: (p: GenerationParams) => p.sequentialMode !== 'auto',
          },
          {
            kind: 'pills',
            key: 'sequentialMode',
            label: tr('连贯套图模式 (image_set_mode，OpenAPI 限 ≤4 张)', 'Image Set Mode (max 4 on Replicate)'),
            options: [
              { value: '', label: tr('默认 (单图)', 'Default (Single)') },
              { value: 'disabled', label: tr('关闭', 'Off') },
              { value: 'auto', label: tr('开启连贯套图', 'On (Image Set)') },
            ],
          },
          makeSeedControl(),
        ],
        defaults: { size: '2K', thinkingMode: true, n: 1 },
      }
    }
    const isDeepInfra = protocol === 'deepinfra'
    const isDashScope = protocol === 'dashscope'
    return {
      specId: 'dashscope:wan-2.7',
      adapted: true,
      familyLabel: isPro ? tr('阿里万相 Wan 2.7 Pro', 'Wan 2.7 Pro') : tr('阿里万相 Wan 2.7', 'Wan 2.7'),
      sizeMode: isDeepInfra ? 'fixed-sizes' : 'res-only',
      ratios: [],
      resolutions: isDeepInfra ? [] : isPro ? ['1k', '2k', '4k'] : ['1k', '2k'],
      fixedSizes: isDeepInfra
        ? [
            { value: '1024x1024', label: '1:1 (1024×1024)' },
            { value: '2048x2048', label: '1:1 2K (2048×2048)' },
            { value: '2560x1440', label: '16:9 2K (2560×1440)' },
            { value: '1440x2560', label: '9:16 2K (1440×2560)' },
          ]
        : [],
      qualities: [],
      formats: [],
      maxCount: isDeepInfra ? 4 : 12,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'thinkingMode',
          label: tr('构图思考模式 (thinking_mode，纯文生图单图生效)', 'Thinking Mode (Pure T2I Single Only)'),
          allowDefault: true,
          trueLabel: tr('开启思考', 'On'),
          falseLabel: tr('关闭', 'Off'),
          visibleWhen: (p: GenerationParams) => p.sequentialMode !== 'auto',
        },
        ...(!isDeepInfra
          ? [
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('组图套图 (enable_sequential，最高12张)', 'Sequential Image Set (up to 12)'),
                options: [
                  { value: '', label: tr('默认', 'Default') },
                  { value: 'disabled', label: tr('单图 (≤4张)', 'Single (<=4)') },
                  { value: 'auto', label: tr('开启套图 (≤12张)', 'Sequential (<=12)') },
                ],
              },
            ]
          : [
              {
                kind: 'boolean' as const,
                key: 'promptExtend' as const,
                label: tr('提示词改写 (prompt_extend)', 'Prompt Extend'),
                allowDefault: true,
                trueLabel: tr('开启', 'On'),
                falseLabel: tr('关闭', 'Off'),
              },
              makeNegativePromptControl(),
            ]),
        ...(isDashScope
          ? [
              {
                kind: 'text' as const,
                key: 'paletteColors' as const,
                label: tr('品牌控色 (color_palette，3–10 色总和 100.00%)', 'Color Palette (3–10 colors, sum 100%)'),
                placeholder: tr(
                  '如 #0B1D3A:55, #D4AF37:25, #F5F7FA:20 或标准 JSON',
                  'e.g. #0B1D3A:55, #D4AF37:25, #F5F7FA:20 or JSON',
                ),
                fullWidth: true,
                visibleWhen: (p: GenerationParams) => p.sequentialMode !== 'auto',
              },
              {
                kind: 'boolean' as const,
                key: 'dashscopeAsync' as const,
                label: tr('异步任务模式 (image-generation/generation)', 'Async Mode (image-generation)'),
                allowDefault: true,
                falseLabel: tr('同步直返 (推荐)', 'Sync (Recommended)'),
                trueLabel: tr('异步轮询', 'Async Poll'),
              },
            ]
          : []),
        {
          kind: 'text',
          key: 'bboxList',
          label: tr('框选局部编辑坐标 (bbox_list)', 'Regional Edit Boxes (bbox_list)'),
          placeholder: tr(
            '可选 JSON，如 [[[100,150,400,450]]]（每图最多2框）',
            'Optional JSON, e.g. [[[100,150,400,450]]] (max 2 boxes/img)',
          ),
          fullWidth: true,
        },
        makeCustomPixelSizeControl(
          '2048x1152',
          tr('自定义像素尺寸 (W*H，覆盖档位，不强制 16 倍数)', 'Custom Pixel Size (W*H, overrides tier)'),
        ),
        makeWatermarkControl(),
        makeSeedControl(),
      ],
      defaults: { ...(isDeepInfra ? { size: '2048x2048' } : { resolution: '2k' }),
        thinkingMode: true,
        watermark: false,
      },
    }
  },
}

// ============================================================================
// 独立协议 6：阿里万相 Wan 2.6 Image（06 §6.3.5：编辑 1-4 图 / 混排同步必开 SSE+stream、禁传 1K/2K 档位）
// ============================================================================
export const wan26ImageSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wan-2.6-image',
  priority: 85,
  matches: ({ lower }) =>
    /(?:^|\/)wan[-_./]?v?2[-_.]6(?=$|[-_./:@])/i.test(lower) && !lower.includes('t2i'),
  nativeProtocols: ['dashscope'],
  sanitizePatch: (_s, current, patch) => {
    const next = { ...current, ...patch }
    const out: Partial<GenerationParams> = { ...patch }
    if (patch.enableInterleave === true) {
      if (next.resolution) out.resolution = ''
      if ((next.n || 1) > 1) out.n = 1
      if (next.promptExtend != null) out.promptExtend = null
    }
    return out
  },
  summarize: (_s, params) => {
    const parts: string[] = []
    if (params.enableInterleave === true) parts.push(tr('图文混排', 'Interleave'))
    if (params.dashscopeAsync === true) parts.push(tr('异步', 'Async'))
    return parts
  },
  executeNative: async (ctx) =>
    (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: true,
      allowRefImages: true,
      maxRefs: 4,
      allowPromptExtend: true,
      allowThinkingMode: false,
      allowSequential: false,
      allowInterleave: true,
      allowNegativePrompt: true,
      allowAsyncMode: true,
      supportedRegions: REGION_WAN26,
      maxRefBytes: 10 * 1024 * 1024,
      maxPromptChars: 2000,
      maxNegativePromptChars: 500,
      pixelAreaBounds: {
        min: 768 * 768,
        max: 2048 * 2048,
        minRatio: 1 / 4,
        maxRatio: 4,
      },
      maxCount: 4,
    }),
  buildSchema: ({ protocol, lower }) => {
    if (protocol === 'fal') {
      const isT2i = /\/text-to-image$/i.test(lower)
      return {
        specId: 'dashscope:wan-2.6-image',
        adapted: true,
        familyLabel: 'Wan 2.6 Image (fal)',
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: isT2i ? 5 : 4,
        supportsImage26Extras: false,
        controls: [
          ...(!isT2i
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('提示词扩写 (enable_prompt_expansion)', 'Prompt Expansion'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : []),
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: '1:1', n: 1 },
      }
    }
    return {
    specId: 'dashscope:wan-2.6-image',
    adapted: true,
    familyLabel: tr('阿里万相 Wan 2.6 Image（编辑 / 图文混排）', 'Wan 2.6 Image (Edit / Interleave)'),
    sizeMode: 'res-only',
    ratios: [],
    resolutions: ['1k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'boolean',
        key: 'enableInterleave',
        label: tr('图文混排模式 (enable_interleave，同步自动开 SSE 流式)', 'Interleaved Mode (Auto SSE on Sync)'),
        allowDefault: false,
        falseLabel: tr('关闭 (必传1-4参考图)', 'Off (1-4 refs req)'),
        trueLabel: tr('开启混排 (0-1参考图)', 'Interleave On (0-1 ref)'),
      },
      {
        kind: 'number',
        key: 'maxImages',
        label: tr('混排最大出图数 (max_images, 1-5)', 'Max Interleaved Images (1-5)'),
        min: 1,
        max: 5,
        step: 1,
        placeholder: '5',
        visibleWhen: (p: GenerationParams) => p.enableInterleave === true,
      },
      {
        kind: 'boolean',
        key: 'promptExtend',
        label: tr('智能改写 (prompt_extend，仅编辑模式生效)', 'Prompt Extend (Edit Mode Only)'),
        allowDefault: true,
        trueLabel: tr('开启扩写', 'On'),
        falseLabel: tr('严格原词', 'Strict'),
        visibleWhen: (p: GenerationParams) => p.enableInterleave !== true,
      },
      ...(protocol === 'dashscope'
        ? [
            {
              kind: 'boolean' as const,
              key: 'dashscopeAsync' as const,
              label: tr('异步任务模式 (法兰克福地域自动强制异步)', 'Async Mode (Auto on Frankfurt)'),
              allowDefault: true,
              falseLabel: tr('同步 / SSE', 'Sync / SSE'),
              trueLabel: tr('异步轮询', 'Async Poll'),
            },
          ]
        : []),
      makeCustomPixelSizeControl('1280x1280'),
      makeWatermarkControl(),
      makeSeedControl(),
      makeNegativePromptControl(),
    ],
    defaults: { resolution: '1k', enableInterleave: false, watermark: false },
  }
  },
}

// ============================================================================
// 独立协议 7：阿里万相 Wan 2.6 T2I（06 §6.3.5：纯文生图，1.62M–2.07M px，显式 n=1 防 4 倍计费）
// ============================================================================
export const wan26T2iSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wan-2.6-t2i',
  priority: 85,
  matches: ({ lower }) =>
    /(?:^|\/)wan[-_./]?v?2[-_.]6(?=$|[-_./:@])/i.test(lower) && lower.includes('t2i'),
  nativeProtocols: ['dashscope'],
  summarize: (_s, params) => (params.dashscopeAsync === true ? [tr('异步', 'Async')] : []),
  executeNative: async (ctx) =>
    (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: false,
      allowRefImages: false,
      allowPromptExtend: true,
      allowThinkingMode: false,
      allowSequential: false,
      allowNegativePrompt: true,
      allowAsyncMode: true,
      supportedRegions: REGION_WAN26,
      maxPromptChars: 2100,
      maxNegativePromptChars: 500,
      // 06 §6.3.5 ②：非方形推荐尺寸如 1104*1472 (1.625MP) 略低于 1280²，切勿按 >= 1280² 机械拦截
      pixelAreaBounds: { min: 1_500_000, max: 1440 * 1440, minRatio: 1 / 4, maxRatio: 4 },
      maxCount: 4,
    }),
  buildSchema: ({ protocol }) => ({
    specId: 'dashscope:wan-2.6-t2i',
    adapted: true,
    familyLabel: tr('阿里万相 Wan 2.6 T2I（纯文生图）', 'Wan 2.6 T2I'),
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1280x1280', label: '1:1 默认 (1280×1280)' },
      { value: '1440x1440', label: '1:1 HD (1440×1440)' },
      { value: '1696x960', label: '16:9 (1696×960)' },
      { value: '960x1696', label: '9:16 (960×1696)' },
      { value: '1472x1104', label: '4:3 (1472×1104)' },
      { value: '1104x1472', label: '3:4 (1104×1472)' },
    ],
    qualities: [],
    formats: [],
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'boolean',
        key: 'promptExtend',
        label: tr('智能改写 (prompt_extend)', 'Prompt Extend'),
        allowDefault: true,
        trueLabel: tr('开启扩写', 'On'),
        falseLabel: tr('严格原词', 'Strict'),
      },
      ...(protocol === 'dashscope'
        ? [
            {
              kind: 'boolean' as const,
              key: 'dashscopeAsync' as const,
              label: tr('异步任务模式 (法兰克福地域自动强制异步)', 'Async Mode (Auto on Frankfurt)'),
              allowDefault: true,
              falseLabel: tr('同步直返', 'Sync'),
              trueLabel: tr('异步轮询', 'Async Poll'),
            },
          ]
        : []),
      makeCustomPixelSizeControl('1280x1280'),
      makeWatermarkControl(),
      makeSeedControl(),
      makeNegativePromptControl(),
    ],
    defaults: { size: '1280x1280', watermark: false },
  }),
}


export const wanx21ImageEditSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wanx-2.1-imageedit',
  priority: 90,
  matches: ({ slug }) => /^wanx2[-_.]?1[-_.]imageedit/i.test(slug),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./wanExec')).executeWanx21ImageEdit(ctx),
  summarize: (_s, params) => (params.wanxEditFunction ? [params.wanxEditFunction] : []),
  buildSchema: () => ({
    specId: 'dashscope:wanx-2.1-imageedit',
    adapted: true,
    familyLabel: tr('阿里万相 Wanx 2.1 通用图像编辑（10 合 1 · 北京）', 'Wanx 2.1 Image Edit (10-in-1)'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'wanxEditFunction',
        label: tr('编辑功能 (input.function)', 'Edit Function (input.function)'),
        options: WANX21_EDIT_FUNCTIONS,
      },
      {
        kind: 'number',
        key: 'strength',
        label: tr('改动幅度 (strength, 0.0–1.0)', 'Edit Strength (0.0–1.0)'),
        min: 0,
        max: 1,
        step: 0.1,
        placeholder: '0.5',
        visibleWhen: (p: GenerationParams) =>
          !p.wanxEditFunction ||
          p.wanxEditFunction === 'description_edit' ||
          p.wanxEditFunction === 'stylization_all',
      },
      {
        kind: 'text',
        key: 'expandScale',
        label: tr('四方向扩图倍率 (top,bottom,left,right ∈ [1.0,2.0])', 'Expand Scales [1.0–2.0] (t,b,l,r)'),
        placeholder: '1.5,1.5,1.0,1.0',
        visibleWhen: (p: GenerationParams) => p.wanxEditFunction === 'expand',
      },
      {
        kind: 'number',
        key: 'upscaleFactor',
        label: tr('超分放大倍率 (upscale_factor, 1–4)', 'Upscale Factor (1–4)'),
        min: 1,
        max: 4,
        step: 1,
        placeholder: '2',
        visibleWhen: (p: GenerationParams) => p.wanxEditFunction === 'super_resolution',
      },
      {
        kind: 'boolean',
        key: 'isSketch',
        label: tr('输入是否为线稿/涂鸦 (is_sketch)', 'Input Is Sketch (is_sketch)'),
        allowDefault: true,
        falseLabel: tr('普通图提取线稿 (false)', 'Extract from RGB'),
        trueLabel: tr('直接按线稿上色 (true)', 'Direct Sketch'),
        visibleWhen: (p: GenerationParams) => p.wanxEditFunction === 'doodle',
      },
      makeWatermarkControl(),
      makeSeedControl(),
    ],
    defaults: { wanxEditFunction: 'description_edit',
      watermark: false,
    },
  }),
}


export const wanxV1Spec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wanx-v1',
  priority: 85,
  matches: ({ slug }) => /^wanx[-_.]v1$/i.test(slug),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./wanExec')).executeWanxV1(ctx),
  summarize: (_s, params) =>
    params.style && params.style !== 'AUTO' && params.style !== 'Auto' ? [params.style] : [],
  buildSchema: () => ({
    specId: 'dashscope:wanx-v1',
    adapted: true,
    familyLabel: tr('阿里万相 Wanx V1（经典风格/垫图 · 北京）', 'Wanx V1 (Legacy Style / Ref)'),
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1024x1024', label: '1:1 (1024×1024)' },
      { value: '1280x720', label: '16:9 (1280×720)' },
      { value: '720x1280', label: '9:16 (720×1280)' },
      { value: '768x1152', label: '2:3 (768×1152)' },
    ],
    qualities: [],
    formats: [],
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'style',
        label: tr('预设风格 (style)', 'Preset Style'),
        options: WANX_V1_STYLES,
      },
      {
        kind: 'pills',
        key: 'refMode',
        label: tr('垫图模式 (ref_mode，有参考图时生效)', 'Reference Mode (ref_mode)'),
        options: [
          { value: '', label: tr('默认 (repaint)', 'Default (repaint)') },
          { value: 'repaint', label: tr('内容重绘 (repaint)', 'Repaint') },
          { value: 'refonly', label: tr('仅参考风格 (refonly)', 'Style Only (refonly)') },
        ],
      },
      {
        kind: 'number',
        key: 'strength',
        label: tr('垫图相似度 (ref_strength, 0.0–1.0)', 'Ref Strength (0.0–1.0)'),
        min: 0,
        max: 1,
        step: 0.1,
        placeholder: '0.5',
      },
      makeSeedControl(),
      makeNegativePromptControl(),
    ],
    defaults: { size: '1024x1024' },
  }),
}

// ============================================================================
// 独立协议 10：旧版异步万相（06 §6.3.6：wan2.5-t2i / wan2.5-i2i / wan2.2 / wanx2.1 / wan2.1 / wanx2.0）
// ============================================================================
export const wanxLegacyAsyncSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:wanx-legacy-async',
  priority: 20,
  matches: ({ lower }) =>
    /(?:^|\/)wan(?:x|[-_./]?v?2(?![-_.]?[67]))/i.test(lower) &&
    !/(?:^|\/)wan[-_./]?v?2[-_.][67](?=$|[-_./:@])/i.test(lower) &&
    !/(?:^|\/)wanx2[-_.]?1[-_.]imageedit/i.test(lower) &&
    !/(?:^|\/)wanx[-_.]v1$/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => {
    const clean = ctx.model.trim().toLowerCase().replace(/^[^/]+\//, '')
    const isI2i = /i2i/i.test(clean)
    const isWan25 = /^wan2[-_.]5/i.test(clean)
    const isWan20 = /^wanx2[-_.]0/i.test(clean)
    return (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: isI2i,
      allowRefImages: isI2i,
      maxRefs: isI2i ? 3 : 0,
      allowPromptExtend: true,
      allowThinkingMode: false,
      allowSequential: false,
      allowNegativePrompt: true,
      supportedRegions: isWan20 ? REGION_BEIJING_ONLY : REGION_BJ_SG,
      maxRefBytes: isI2i ? 10 * 1024 * 1024 : undefined,
      maxPromptChars: isWan25 ? 2000 : isWan20 ? 800 : 500,
      maxNegativePromptChars: 500,
      pixelAreaBounds: isI2i
        ? { min: 768 * 768, max: 1280 * 1280, minRatio: 1 / 4, maxRatio: 4 }
        : isWan25
          ? { min: 1_500_000, max: 1440 * 1440, minRatio: 1 / 4, maxRatio: 4 }
          : { min: 512 * 512, max: 1440 * 1440, minSide: 512, maxSide: 1440 },
      maxCount: 4,
    })
  },
  buildSchema: ({ slug }) => {
    const isI2i = /i2i/i.test(slug)
    const isWan25 = /^wan2[-_.]5/i.test(slug)
    const fixedSizes = isI2i
      ? [
          { value: '', label: tr('自动跟随输入图 (~1280²)', 'Auto Follow Ref (~1280²)') },
          { value: '1280x1280', label: '1:1 (1280×1280)' },
          { value: '1024x1024', label: '1:1 (1024×1024)' },
          { value: '1200x800', label: '3:2 (1200×800)' },
          { value: '800x1200', label: '2:3 (800×1200)' },
          { value: '1280x960', label: '4:3 (1280×960)' },
          { value: '960x1280', label: '3:4 (960×1280)' },
          { value: '1280x720', label: '16:9 (1280×720)' },
          { value: '720x1280', label: '9:16 (720×1280)' },
          { value: '1344x576', label: '21:9 (1344×576)' },
        ]
      : isWan25
        ? [
            { value: '1280x1280', label: '1:1 (1280×1280)' },
            { value: '1440x1440', label: '1:1 HD (1440×1440)' },
            { value: '1696x960', label: '16:9 (1696×960)' },
            { value: '960x1696', label: '9:16 (960×1696)' },
            { value: '1472x1104', label: '4:3 (1472×1104)' },
            { value: '1104x1472', label: '3:4 (1104×1472)' },
          ]
        : [
            { value: '1024x1024', label: '1:1 (1024×1024)' },
            { value: '1280x720', label: '16:9 (1280×720)' },
            { value: '720x1280', label: '9:16 (720×1280)' },
            { value: '1280x960', label: '4:3 (1280×960)' },
            { value: '960x1280', label: '3:4 (960×1280)' },
            { value: '1440x1440', label: '1:1 Max (1440×1440)' },
          ]
    return {
      specId: 'dashscope:wanx-legacy-async',
      adapted: true,
      familyLabel: isI2i
        ? tr('阿里万相 Wan 2.5 I2I 多图编辑 (异步)', 'Wan 2.5 I2I Multi-Edit (Async)')
        : tr('阿里万相 Wan 2.5 / 2.2 / Wanx 2.1 (异步)', 'Wan 2.5 / 2.2 / Wanx 2.1 (Async)'),
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes,
      qualities: [],
      formats: [],
      maxCount: 4,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('智能改写 (prompt_extend)', 'Prompt Extend'),
          allowDefault: true,
          trueLabel: tr('开启扩写', 'On'),
          falseLabel: tr('严格原词', 'Strict'),
        },
        makeCustomPixelSizeControl(isI2i ? '1280x720' : isWan25 ? '768x2700' : '1024x1024'),
        makeWatermarkControl(),
        makeSeedControl(),
        makeNegativePromptControl(),
      ],
      defaults: { size: fixedSizes[0].value, watermark: false },
    }
  },
}

// ============================================================================
// 独立协议 11：百炼托管可灵 Kling 图像与长图生成（06 §6.3.10 ①：纯北京异步，resolution 小写 k）
// ============================================================================

