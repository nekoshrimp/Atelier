import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { isMiniMaxUrl } from '../../endpoints'
import type { MiniMaxParams } from '../../params'
import {
  getStandardFormats,
  hasSegmentPrefix,
  makeCustomPixelSizeControl,
  makeResponseFormatControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
  type ModelControlSpec,
  type ModelParamSchema,
} from '../../shared'
import { classifyMiniMaxModel, MINIMAX_LEGACY_STYLE_TYPES } from './helpers'

const MINIMAX_H3_NATIVE_RATIOS = [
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
  '2:1',
  '1:2',
  '21:9',
  '9:21',
  '3:1',
  '1:3',
]

const MINIMAX_H3_OPENROUTER_RATIOS = [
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
  '2:1',
  '1:2',
  '21:9',
  '9:21',
]

const MINIMAX_H3_FAL_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']

function makeMiniMaxH3Formats() {
  return [
    { value: '', label: tr('默认 (JPEG 95)', 'Default (JPEG 95)') },
    { value: 'jpeg', label: 'JPEG' },
    { value: 'png', label: 'PNG' },
    { value: 'webp', label: 'WebP' },
  ]
}

function makeMiniMaxH3CompressionControl(): ModelControlSpec {
  return {
    kind: 'number',
    key: 'outputCompression',
    label: tr(
      '有损压缩质量 (output_compression，0–100，默认 95，PNG 时云端忽略)',
      'Compression Quality (0–100, default 95)',
    ),
    min: 0,
    max: 100,
    step: 1,
    placeholder: '95',
    visibleWhen: (p) => !p.outputFormat || p.outputFormat === 'jpeg' || p.outputFormat === 'webp',
  }
}

function makeMiniMaxLegacyResponseFormatControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'responseFormat',
    label: tr('返回格式 (response_format，Legacy 用 base64 而非 b64_json)', 'Response Format'),
    options: [
      { value: '', label: tr('默认 (URL 24h)', 'Default (URL 24h)') },
      { value: 'url', label: 'URL' },
      { value: 'base64', label: 'Base64' },
    ],
  }
}

function makeMiniMaxLiveStyleControls(): ModelControlSpec[] {
  return [
    {
      kind: 'pills',
      key: 'style',
      label: tr('风格类型 (style.style_type · 仅中国站 image-01-live)', 'Style Type (CN Only)'),
      options: [
        { value: '', label: tr('默认', 'Default') },
        ...MINIMAX_LEGACY_STYLE_TYPES.map((s) => ({ value: s, label: s })),
      ],
    },
    {
      kind: 'number',
      key: 'styleWeight',
      label: tr('风格权重 (style.style_weight · (0, 1]，默认 0.8)', 'Style Weight (0, 1]'),
      min: 0.01,
      max: 1,
      step: 0.05,
      placeholder: '0.8',
      visibleWhen: (p) => Boolean(p.style),
    },
  ]
}

function sanitizeMiniMaxH3Params(
  _schema: ModelParamSchema<MiniMaxParams>,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const out: Partial<GenerationParams> = { ...patch }
  const next = { ...current, ...out }
  // 14 §14.3.1：`stream: true` 仅支持搭配 `response_format: "url"`，与 `b64_json` 严格互斥
  if (next.responseFormat === 'b64_json' && next.streamOutput === true) {
    if (patch.responseFormat === 'b64_json') {
      out.streamOutput = false
    } else if (patch.streamOutput === true) {
      out.responseFormat = 'url'
    }
  }
  return out
}

function summarizeMiniMaxH3Params(
  _schema: ModelParamSchema<MiniMaxParams>,
  params: GenerationParams,
): string[] {
  const parts: string[] = []
  if (params.promptExtend === false) parts.push(tr('原词直出', 'RawPrompt'))
  if (params.streamOutput === true) parts.push(tr('流式', 'Stream'))
  if (params.watermark === true) parts.push(tr('水印', 'WM'))
  return parts
}

function summarizeMiniMaxLegacyParams(
  _schema: ModelParamSchema<MiniMaxParams>,
  params: GenerationParams,
): string[] {
  const parts: string[] = []
  if (params.style) {
    parts.push(
      params.styleWeight != null ? `${params.style}(${params.styleWeight})` : params.style,
    )
  }
  if (params.promptExtend === true) parts.push(tr('优化词', 'OptPrompt'))
  if (params.watermark === true) parts.push(tr('水印', 'WM'))
  return parts
}

/**
 * 14 §14.2 & §14.3.1–§14.3.3：MiniMax H3 主力系列（MiniMax-H3-Image / MiniMax-H3-Image-Highspeed）
 * - 原生 `minimax` 协议默认 `area: "4K"`（自动享 16.6MP 整单 5 折）+ `jpeg` (95) + SSE 流式 + 1–16 参考图，严禁发送云端不支持的 `seed`
 * - fal.ai / OpenRouter / 本地 SGLang & vLLM-Omni 按各自契约独立出 Schema
 */
export const minimaxH3Spec: IsolatedModelSpec<MiniMaxParams> = {
  id: 'minimax:h3-image',
  priority: 85,
  matches: ({ lower, slug }) =>
    slug.includes('minimax-h3') ||
    lower.includes('minimax/h3-image') ||
    slug === 'h3-image-context-ir',
  nativeProtocols: ['minimax'],
  sanitizePatch: sanitizeMiniMaxH3Params,
  summarize: summarizeMiniMaxH3Params,
  buildSchema: ({ protocol, provider, lower, model }) => {
    const info = classifyMiniMaxModel(model)
    const isHighspeed = info.isHighspeed || lower.includes('highspeed')
    const isNativeMiniMax =
      protocol === 'minimax' ||
      (protocol === 'openai-images' && isMiniMaxUrl(provider?.baseURL || ''))

    if (isNativeMiniMax) {
      const baseName = isHighspeed ? 'MiniMax H3 Image Highspeed' : 'MiniMax H3 Image'
      return {
        specId: 'minimax:h3-image',
        adapted: true,
        familyLabel: isHighspeed
          ? tr(
              `${baseName}（原生 · 4K 5折 · 2× 图片价 · 1–16 图）`,
              `${baseName} (Native · 4K 50% Off · 2x Img Price)`,
            )
          : tr(
              `${baseName}（原生 · 4K 5折 · 1–16 图 · 支持 Context-IR）`,
              `${baseName} (Native · 4K 50% Off · 1–16 Refs)`,
            ),
        sizeMode: 'ratio-res',
        ratios: MINIMAX_H3_NATIVE_RATIOS,
        resolutions: ['1k', '2k', '4k'],
        fixedSizes: [],
        qualities: [],
        formats: makeMiniMaxH3Formats(),
        maxCount: 10,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr(
              '提示词增强 (disable_prompt_enhanced · 关时须指定画幅，编辑强制开启)',
              'Prompt Enhancement (T2I only; off requires explicit framing)',
            ),
            allowDefault: true,
            trueLabel: tr('开启增强 (默认)', 'On (Default)'),
            falseLabel: tr('原词直出', 'Off (Raw)'),
          },
          makeMiniMaxH3CompressionControl(),
          makeResponseFormatControl(),
          {
            kind: 'boolean',
            key: 'streamOutput',
            label: tr(
              '流式逐张推送 (stream · 仅限 response_format=url)',
              'SSE Stream (url only)',
            ),
            allowDefault: true,
            trueLabel: tr('开启流式', 'On'),
            falseLabel: tr('关闭', 'Off'),
            visibleWhen: (p) => p.responseFormat !== 'b64_json',
          },
          {
            ...makeWatermarkControl(),
            label: tr('显式 AIGC 水印 (aigc_watermark · 仅中国站支持)', 'AIGC Watermark (CN Only)'),
          },
          makeCustomPixelSizeControl(
            '4096x4096',
            tr(
              '自定义像素 (size: WxH，655,360–20MP，1:3–3:1，与比例/档位互斥，≥16.6MP 享 5 折)',
              'Custom Size (WxH, 655k–20MP, 1:3–3:1, mutex with ratio/area)',
            ),
          ),
        ],
        defaults: { ratio: 'auto', resolution: '4k', outputFormat: 'jpeg', n: 1 },
      }
    }

    if (protocol === 'fal') {
      const isFalEdit = /\/edit$/i.test(lower)
      return {
        specId: 'minimax:h3-image',
        adapted: true,
        familyLabel: isHighspeed
          ? 'MiniMax H3 Image Highspeed (fal · 2K · No LoRA)'
          : 'MiniMax H3 Image (fal · 2K)',
        sizeMode: 'ratio-only',
        ratios: MINIMAX_H3_FAL_RATIOS,
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 10,
        supportsImage26Extras: false,
        controls: [
          ...(!isFalEdit
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('提示词扩写 (enable_prompt_expansion)', 'Prompt Expansion'),
                  allowDefault: true,
                  trueLabel: tr('开启增强', 'On'),
                  falseLabel: tr('原词直出', 'Off'),
                },
              ]
            : []),
          makeCustomPixelSizeControl(
            '2048x2048',
            tr(
              '自定义像素 (image_size: WxH，单边 468–7745 且总面积 655,360–20MP)',
              'Custom Size (WxH, side 468–7745, area 655k–20MP)',
            ),
          ),
        ],
        defaults: { ratio: 'auto', n: 1 },
      }
    }

    if (protocol === 'openrouter') {
      return {
        specId: 'minimax:h3-image',
        adapted: true,
        familyLabel: isHighspeed
          ? 'MiniMax H3 Image Highspeed (OpenRouter)'
          : 'MiniMax H3 Image (OpenRouter)',
        sizeMode: 'ratio-res',
        ratios: MINIMAX_H3_OPENROUTER_RATIOS,
        resolutions: ['1k', '2k', '4k'],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 10,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr(
              '提示词增强 (disable_prompt_enhanced · 带参考图时请勿关闭)',
              'Prompt Enhancement (keep On with references)',
            ),
            allowDefault: true,
            trueLabel: tr('开启增强', 'On'),
            falseLabel: tr('原词直出', 'Off'),
          },
          makeCustomPixelSizeControl('2048x2048'),
        ],
        defaults: { ratio: 'auto', resolution: '4k', n: 1 },
      }
    }

    // 14 §14.5.1：本地 SGLang / vLLM-Omni 或通用 OpenAI 兼容中转（本地部署支持 seed 与自定义 WxH）
    return {
      specId: 'minimax:h3-image',
      adapted: true,
      familyLabel: isHighspeed ? 'MiniMax H3 Image Highspeed' : 'MiniMax H3 Image',
      sizeMode: 'ratio-res',
      ratios: MINIMAX_H3_OPENROUTER_RATIOS,
      resolutions: ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats: getStandardFormats(),
      maxCount: 10,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('提示词增强 (disable_prompt_enhanced)', 'Prompt Enhancement'),
          allowDefault: true,
          trueLabel: tr('开启增强', 'On'),
          falseLabel: tr('原词直出', 'Off'),
        },
        makeCustomPixelSizeControl('2048x2048'),
        makeSeedControl(),
      ],
      defaults: { ratio: 'auto', resolution: '2k', n: 1 },
    }
  },
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedMiniMaxH3(ctx),
}

/**
 * 14 §14.3.5：MiniMax Legacy 历史系列（`image-01` / `image-01-live`）
 * - 原生 `minimax` 协议走 `POST /v1/image_generation`（`subject_reference[].image_file`、`base64` 返回、`base_resp` 业务码校验）
 * - Replicate 托管 `minimax/image-01`（裁剪 `width`/`height` 与 `seed`，保留 `number_of_images`、`subject_reference`、`prompt_optimizer`）
 */
export const minimaxImage01Spec: IsolatedModelSpec<MiniMaxParams> = {
  id: 'minimax:image-01',
  priority: 82,
  matches: ({ segments }) => hasSegmentPrefix(segments, 'image-01'),
  nativeProtocols: ['minimax', 'custom-json'],
  summarize: summarizeMiniMaxLegacyParams,
  buildSchema: ({ protocol, provider, slug }) => {
    const isLive = slug.includes('live')
    const isReplicate = protocol === 'replicate'
    const isNative =
      protocol === 'minimax' ||
      (protocol === 'openai-images' && isMiniMaxUrl(provider?.baseURL || ''))
    return {
      specId: 'minimax:image-01',
      adapted: true,
      familyLabel: isLive
        ? tr('MiniMax image-01-live（Legacy 风格版）', 'MiniMax image-01-live (Legacy)')
        : tr('MiniMax image-01（Legacy 按量版）', 'MiniMax image-01 (Legacy)'),
      sizeMode: 'ratio-only',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', ...(!isLive ? ['21:9'] : [])],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 9,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('提示词优化 (prompt_optimizer · 默认关闭)', 'Prompt Optimizer (default Off)'),
          allowDefault: true,
          trueLabel: tr('开启优化', 'On'),
          falseLabel: tr('原词直出', 'Off'),
        },
        ...(!isReplicate && !isLive
          ? [
              makeCustomPixelSizeControl(
                '1024x1024',
                tr(
                  '自定义宽高 (width/height，512–2048 且 8 倍数，仅 image-01，优先级低于比例)',
                  'Custom Width/Height (512–2048, multiple of 8, image-01 only)',
                ),
              ),
            ]
          : []),
        ...(!isReplicate && isLive ? makeMiniMaxLiveStyleControls() : []),
        ...(!isReplicate
          ? [
              {
                ...makeWatermarkControl(),
                label: tr('显式 AIGC 水印 (aigc_watermark · 仅中国站支持)', 'AIGC Watermark (CN Only)'),
              },
              isNative ? makeMiniMaxLegacyResponseFormatControl() : makeResponseFormatControl(),
              makeSeedControl(),
            ]
          : []),
      ],
      defaults: { ratio: '1:1', ...(!isReplicate ? { watermark: false } : {}), n: 1 },
    }
  },
  executeNative: async (ctx) => {
    if (ctx.provider.protocol === 'custom-json') {
      return (await import('../../channels/customJson')).executeCustomImagesJson(ctx)
    }
    return (await import('./executor')).executeIsolatedMiniMaxLegacy(ctx)
  },
}

/**
 * 14 §14.1：仅在 `protocol === 'minimax'` 下兜底捕获用户手填的其他模型名或僵尸 ID（如 `MiniMax-M2`），
 * 交由原生分发执行器给出清晰迁移报错或走 H3 兜底，绝不跨渠道截胡。
 */
export const minimaxCustomSpec: IsolatedModelSpec<MiniMaxParams> = {
  id: 'minimax:custom',
  priority: 35,
  matches: ({ protocol, lower, slug, segments }) =>
    protocol === 'minimax' &&
    !slug.includes('minimax-h3') &&
    !lower.includes('minimax/h3-image') &&
    slug !== 'h3-image-context-ir' &&
    !hasSegmentPrefix(segments, 'image-01'),
  nativeProtocols: ['minimax'],
  sanitizePatch: sanitizeMiniMaxH3Params,
  summarize: summarizeMiniMaxH3Params,
  buildSchema: () => ({
    specId: 'minimax:custom',
    adapted: true,
    familyLabel: tr('MiniMax 原生（自定义模型 ID）', 'MiniMax Native (Custom Model ID)'),
    sizeMode: 'ratio-res',
    ratios: MINIMAX_H3_NATIVE_RATIOS,
    resolutions: ['1k', '2k', '4k'],
    fixedSizes: [],
    qualities: [],
    formats: makeMiniMaxH3Formats(),
    maxCount: 10,
    supportsImage26Extras: false,
    controls: [
      makeMiniMaxH3CompressionControl(),
      makeResponseFormatControl(),
      makeCustomPixelSizeControl('4096x4096'),
    ],
    defaults: { ratio: 'auto', resolution: '4k', outputFormat: 'jpeg', n: 1 },
  }),
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedMiniMaxDispatch(ctx),
}

export const MINIMAX_MODEL_SPECS: IsolatedModelSpec<MiniMaxParams>[] = [
  minimaxH3Spec,
  minimaxImage01Spec,
  minimaxCustomSpec,
]
