import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { isXaiUrl } from '../../endpoints'
import type { XaiParams } from '../../params'
import {
  getPngJpegFormats,
  getStandardFormats,
  hasSegmentPrefix,
  makeDisableSafetyCheckerControl,
  makeResponseFormatControl,
  makeSafetyIdentifierControl,
  type IsolatedModelSpec,
} from '../../shared'
import { GROK_IMAGINE_10_RATIOS, GROK_IMAGINE_20_RATIOS } from './helpers'

function sanitizeXaiDeferredPatch(
  _schema: unknown,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const next = { ...current, ...patch }
  const out: Partial<GenerationParams> = { ...patch }
  // 08 §8.3.1：xAI deferred=true 仅支持 response_format: "url"，与 b64_json 互斥
  if (patch.xaiDeferred === true && next.responseFormat === 'b64_json') {
    out.responseFormat = ''
  } else if (patch.responseFormat === 'b64_json' && next.xaiDeferred === true) {
    out.xaiDeferred = false
  }
  return out
}

const xaiResponsesSpec: IsolatedModelSpec<XaiParams> = {
  id: 'xai:responses-image',
  priority: 100,
  matches: ({ protocol, provider, slug }) =>
    protocol === 'responses-image' &&
    (isXaiUrl(provider?.baseURL || '') || /^grok[-_.]/i.test(slug)),
  nativeProtocols: ['responses-image'],
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedXaiResponses(ctx),
  summarize: (_s, params) => {
    const parts: string[] = []
    if (params.responsesAction && params.responsesAction !== 'auto') {
      parts.push(params.responsesAction.toUpperCase())
    }
    if (params.streamOutput === true) {
      parts.push(tr('流式', 'Stream'))
    }
    return parts
  },
  buildSchema: () => ({
    specId: 'xai:responses-image',
    adapted: true,
    familyLabel: tr(
      'xAI Grok Responses (image_generation 工具)',
      'xAI Grok Responses (image_generation Tool)',
    ),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'responsesAction',
        label: tr('工具动作 (action)', 'Tool Action (action)'),
        options: [
          { value: '', label: tr('默认 (Auto)', 'Default (Auto)') },
          { value: 'auto', label: 'Auto' },
          { value: 'generate', label: tr('Generate 仅文生图', 'Generate') },
          { value: 'edit', label: tr('Edit 仅编辑图', 'Edit') },
        ],
      },
      {
        kind: 'boolean',
        key: 'streamOutput',
        label: tr('SSE 流式状态推送 (stream，无渐进预览图)', 'SSE Status Stream (no partial images)'),
        allowDefault: true,
        trueLabel: tr('开启流式', 'On'),
        falseLabel: tr('关闭', 'Off'),
      },
      makeSafetyIdentifierControl(false),
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 1：xAI Grok 2 Image (grok-2-image-1212，已弃用/下线历史兼容)
// ============================================================================
const grok2LegacySpec: IsolatedModelSpec<XaiParams> = {
  id: 'xai:grok-2-image',
  priority: 85,
  matches: ({ segments }) => hasSegmentPrefix(segments, 'grok-2-image'),
  nativeProtocols: ['xai'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedXaiGrok(ctx, {
      allowEdits: false,
      allowResolution: false,
      allow15k: false,
      allowQuality: false,
      maxRefs: 0,
    }),
  buildSchema: ({ protocol }) => ({
    specId: 'xai:grok-2-image',
    adapted: true,
    familyLabel: 'xAI Grok 2 Image (Legacy / Deprecated)',
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: protocol === 'xai' ? [] : getPngJpegFormats(),
    maxCount: 10,
    supportsImage26Extras: false,
    controls:
      protocol === 'xai' ? [makeResponseFormatControl(), makeSafetyIdentifierControl(true)] : [],
    defaults: { n: 1 },
  }),
}

const GROK_REPLICATE_RATIOS = [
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
  '19.5:9',
  '9:19.5',
  '20:9',
  '9:20',
]

// ============================================================================
// 独立协议 2：xAI Grok Imagine 2.0（唯一支持 quality: low/medium/auto；16 比例、1k/1.5k/2k、5 图 JSON 编辑、n=1..10）
// ============================================================================
const grokImagine20Spec: IsolatedModelSpec<XaiParams> = {
  id: 'xai:grok-imagine-image-2.0',
  priority: 85,
  matches: ({ protocol, slug }) =>
    slug.includes('grok') &&
    slug.includes('image') &&
    (protocol === 'fal' || protocol === 'replicate'
      ? /(?:2\.0|2-0|v2\.0|image-2(?=$|[-:@]))/i.test(slug)
      : /(?:2\.0|2-0|v2\.0|image-2(?=$|[-:@])|pro|quality)/i.test(slug)),
  nativeProtocols: ['xai'],
  sanitizePatch: sanitizeXaiDeferredPatch,
  summarize: (_s, params) => (params.xaiDeferred === true ? [tr('异步', 'Deferred')] : []),
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedXaiGrok(ctx, {
      allowEdits: true,
      allowResolution: true,
      allow15k: true,
      allowQuality: true,
      maxRefs: 5,
    }),
  buildSchema: ({ protocol }) => ({
    specId: 'xai:grok-imagine-image-2.0',
    adapted: true,
    familyLabel: 'xAI Grok Imagine 2.0',
    sizeMode: 'ratio-res',
    ratios: protocol === 'replicate' ? GROK_REPLICATE_RATIOS : GROK_IMAGINE_20_RATIOS,
    resolutions: protocol === 'xai' || protocol === 'fal' ? ['1k', '1.5k', '2k'] : ['1k', '2k'],
    fixedSizes: [],
    qualities:
      protocol === 'replicate'
        ? [
            { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
            { value: 'low', label: 'Low' },
            { value: 'medium', label: tr('Medium 真高画质', 'Medium (Best Quality)') },
          ]
        : [
            { value: '', label: tr('默认', 'Default') },
            { value: 'auto', label: 'Auto' },
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
          ],
    formats: protocol === 'xai' || protocol === 'replicate' ? [] : getStandardFormats(),
    maxCount: protocol === 'replicate' ? 1 : 10,
    supportsImage26Extras: false,
    controls:
      protocol === 'xai'
        ? [
            makeResponseFormatControl(),
            {
              kind: 'boolean',
              key: 'xaiDeferred',
              label: tr('异步延迟轮询 (deferred，仅 url)', 'Deferred Async Polling (url only)'),
              allowDefault: false,
              falseLabel: tr('同步直出', 'Sync'),
              trueLabel: tr('异步轮询', 'Deferred'),
            },
            makeSafetyIdentifierControl(true),
          ]
        : protocol === 'fal'
          ? [makeDisableSafetyCheckerControl()]
          : [],
    defaults: { ratio: protocol === 'replicate' ? '1:1' : 'auto',
      resolution: protocol === 'replicate' ? '2k' : '1k',
      n: 1,
    },
  }),
}

// ============================================================================
// 独立协议 3：xAI Grok Imagine 1.0 Base（1k/2k 统一定价与 5 图编辑，不支持 quality）
// ============================================================================
const grokImagineBaseSpec: IsolatedModelSpec<XaiParams> = {
  id: 'xai:grok-imagine-image',
  priority: 30,
  matches: ({ slug }) => slug.includes('grok') && slug.includes('image'),
  nativeProtocols: ['xai'],
  sanitizePatch: sanitizeXaiDeferredPatch,
  summarize: (_s, params) => (params.xaiDeferred === true ? [tr('异步', 'Deferred')] : []),
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedXaiGrok(ctx, {
      allowEdits: true,
      allowResolution: true,
      allow15k: false,
      allowQuality: false,
      maxRefs: 5,
    }),
  buildSchema: ({ protocol, lower }) => {
    const isReplicate = protocol === 'replicate'
    const isRepQuality = isReplicate && /quality/i.test(lower)
    return {
      specId: 'xai:grok-imagine-image',
      adapted: true,
      familyLabel: isRepQuality
        ? tr('xAI Grok Imagine Quality（兼容路由 · 底层 2.0 low 档）', 'xAI Grok Imagine Quality (Legacy -> 2.0 low)')
        : protocol === 'fal' && /\/quality\//i.test(lower)
          ? 'xAI Grok Imagine 1.x Quality'
          : 'xAI Grok Imagine 1.0',
      sizeMode: isReplicate && !isRepQuality ? 'ratio-only' : 'ratio-res',
      ratios: isReplicate
        ? GROK_REPLICATE_RATIOS
        : protocol === 'fal' && /\/quality\/text-to-image$/i.test(lower)
          ? GROK_IMAGINE_10_RATIOS.filter((r) => r !== 'auto')
          : GROK_IMAGINE_10_RATIOS,
      resolutions: isReplicate && !isRepQuality ? [] : ['1k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: protocol === 'xai' || isReplicate ? [] : getStandardFormats(),
      maxCount: isReplicate ? 1 : protocol === 'fal' ? 4 : 10,
      supportsImage26Extras: false,
      controls:
        protocol === 'xai'
          ? [
              makeResponseFormatControl(),
              {
                kind: 'boolean',
                key: 'xaiDeferred',
                label: tr('异步延迟轮询 (deferred，仅 url)', 'Deferred Async Polling (url only)'),
                allowDefault: false,
                falseLabel: tr('同步直出', 'Sync'),
                trueLabel: tr('异步轮询', 'Deferred'),
              },
              makeSafetyIdentifierControl(true),
            ]
          : protocol === 'fal'
            ? [makeDisableSafetyCheckerControl()]
            : [],
      defaults: { ratio:
          isReplicate || (protocol === 'fal' && /\/quality\/text-to-image$/i.test(lower))
            ? '1:1'
            : 'auto',
        resolution: isRepQuality ? '2k' : isReplicate ? '' : '1k',
        n: 1,
      },
    }
  },
}

export const XAI_MODEL_SPECS: IsolatedModelSpec[] = [
  xaiResponsesSpec,
  grok2LegacySpec,
  grokImagine20Spec,
  grokImagineBaseSpec,
]

