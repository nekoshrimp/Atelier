import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { isMicrosoftFoundryUrl } from '../../endpoints'
import type { MicrosoftMaiParams } from '../../params'
import {
  applyTransparentFormatMutex,
  getStandardFormats,
  makeCustomPixelSizeControl,
  type IsolatedModelSpec,
  type ModelControlSpec,
  type ModelParamSchema,
} from '../../shared'
import { classifyMicrosoftMaiModel } from './helpers'

const MAI_NATIVE_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']
const MAI_GATEWAY_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']

function makeMaiBackgroundControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'background',
    label: tr('背景透明 (background，仅 opaque / transparent)', 'Background (opaque / transparent)'),
    options: [
      { value: '', label: tr('默认 (Opaque)', 'Default (Opaque)') },
      { value: 'opaque', label: tr('不透明 (opaque)', 'Opaque') },
      { value: 'transparent', label: tr('原生透明 RGBA (transparent)', 'Transparent RGBA') },
    ],
  }
}

function makeMaiWebGroundingControl(): ModelControlSpec {
  return {
    kind: 'boolean',
    key: 'groundingSearch',
    label: tr('联网检索增强 (web_grounding · +$0.014/次)', 'Web Grounding (+$0.014/call)'),
    allowDefault: true,
    trueLabel: tr('开启', 'On'),
    falseLabel: tr('关闭', 'Off'),
  }
}

function makeMaiAutoAspectRatioControl(): ModelControlSpec {
  return {
    kind: 'boolean',
    key: 'autoAspectRatio',
    label: tr(
      '自动画幅推断 (auto_aspect_ratio · 覆盖宽高，2.6 易塌缩 1536²)',
      'Auto Aspect Ratio (overrides WxH)',
    ),
    allowDefault: true,
    trueLabel: tr('开启', 'On'),
    falseLabel: tr('关闭 (推荐)', 'Off (Recommended)'),
  }
}

function sanitizeMaiParams(
  _schema: ModelParamSchema<MicrosoftMaiParams>,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const out: Partial<GenerationParams> = { ...patch }
  // 13 §13.3.1：MAI background 严禁传 OpenAI 的 "auto"
  if (out.background === 'auto') {
    out.background = ''
  }
  // 13 §13.5.1：fal 包装层开启 transparent 时严禁输出 jpeg（否则丢失 Alpha 透明通道）
  applyTransparentFormatMutex(current, patch, out)
  return out
}

function summarizeMaiParams(
  _schema: ModelParamSchema<MicrosoftMaiParams>,
  params: GenerationParams,
): string[] {
  const parts: string[] = []
  if (params.background === 'transparent') parts.push(tr('透明底', 'Transp'))
  if (params.autoAspectRatio === true) parts.push(tr('自动画幅', 'AutoAR'))
  if (params.groundingSearch === true) parts.push(tr('联网', 'Web'))
  return parts
}

/**
 * 13 §13.2 & §13.3：Microsoft MAI-Image-2.7 / 2.7-Flash（当前主力 Public Preview，2K 4,194,304 px + 原生透明背景）
 */
export const maiImage27Spec: IsolatedModelSpec<MicrosoftMaiParams> = {
  id: 'microsoft:mai-image-2.7',
  priority: 85,
  matches: ({ lower }) => /mai[-_.]?image[-_.]?2\.7(?=$|[-_./:])/i.test(lower),
  nativeProtocols: ['microsoft-mai'],
  sanitizePatch: sanitizeMaiParams,
  summarize: summarizeMaiParams,
  buildSchema: ({ protocol, provider, model }) => {
    const info = classifyMicrosoftMaiModel(model)
    const labelBase = info.isFlash ? 'MAI-Image 2.7 Flash' : 'MAI-Image 2.7'
    const isNativeFoundryMai =
      protocol === 'microsoft-mai' ||
      (protocol === 'openai-images' && isMicrosoftFoundryUrl(provider?.baseURL || ''))

    if (isNativeFoundryMai) {
      return {
        specId: 'microsoft:mai-image-2.7',
        adapted: true,
        familyLabel: tr(
          `${labelBase}（Foundry 原生 · 2K · 透明底 · 1–5 图）`,
          `${labelBase} (Foundry Native · 2K · RGBA)`,
        ),
        sizeMode: 'ratio-res',
        ratios: MAI_NATIVE_RATIOS,
        resolutions: ['1k', '1.5k', '2k'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          makeMaiBackgroundControl(),
          makeMaiWebGroundingControl(),
          makeMaiAutoAspectRatioControl(),
          makeCustomPixelSizeControl(
            '2048x2048',
            tr('自定义像素 (WxH，边长 ≥768、16 倍数、≤4,194,304 px)', 'Custom Size (WxH, >=768, 16px, <=4MP)'),
          ),
        ],
        defaults: { ratio: '1:1', resolution: '1k', n: 1 },
      }
    }

    if (protocol === 'fal') {
      return {
        specId: 'microsoft:mai-image-2.7',
        adapted: true,
        familyLabel: `${labelBase} (fal)`,
        sizeMode: 'ratio-res',
        ratios: MAI_GATEWAY_RATIOS,
        resolutions: ['1k', '2k'],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          makeMaiBackgroundControl(),
          makeCustomPixelSizeControl(
            '1024x1024',
            tr('自定义像素 (WxH，768–4096 且乘积 ≤4,194,304)', 'Custom Size (WxH, 768-4096, <=4MP)'),
          ),
        ],
        defaults: { ratio: 'auto', resolution: '1k', n: 1 },
      }
    }

    // OpenRouter / 其余多渠道托管（13 §13.5.1：aspect_ratio 8 枚举 + background + provider.options.azure.web_grounding）
    return {
      specId: 'microsoft:mai-image-2.7',
      adapted: true,
      familyLabel: `Microsoft ${labelBase}`,
      sizeMode: 'ratio-only',
      ratios: MAI_GATEWAY_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        makeMaiBackgroundControl(),
        makeMaiWebGroundingControl(),
        makeCustomPixelSizeControl('1024x1024'),
      ],
      defaults: { ratio: 'auto', n: 1 },
    }
  },
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedMicrosoftMai(ctx),
}

/**
 * 13 §13.2 & §13.3：Microsoft MAI-Image-2.6 / 2.6-Flash（GA 正式版，1.5K 2,359,296 px，不支持 background）
 * 以及历史退役型号 2.5* / 2e / 2 / 1（进入原生执行器时由生命周期守卫明确拦截）
 */
export const maiImage26Spec: IsolatedModelSpec<MicrosoftMaiParams> = {
  id: 'microsoft:mai-image-2.6',
  priority: 80,
  matches: ({ lower }) =>
    /mai[-_.]?image/i.test(lower) && !/mai[-_.]?image[-_.]?2\.7(?=$|[-_./:])/i.test(lower),
  nativeProtocols: ['microsoft-mai'],
  sanitizePatch: sanitizeMaiParams,
  summarize: summarizeMaiParams,
  buildSchema: ({ protocol, provider, model }) => {
    const info = classifyMicrosoftMaiModel(model)
    const isNativeFoundryMai =
      protocol === 'microsoft-mai' ||
      (protocol === 'openai-images' && isMicrosoftFoundryUrl(provider?.baseURL || ''))
    const labelBase =
      info.generation === '2.6'
        ? info.isFlash
          ? 'MAI-Image 2.6 Flash (GA)'
          : 'MAI-Image 2.6 (GA)'
        : info.retired
          ? tr(`MAI-Image ${info.generation} (已退役)`, `MAI-Image ${info.generation} (Retired)`)
          : info.consumerOnly
            ? tr('MAI-Image 1 (仅消费端)', 'MAI-Image 1 (Consumer Only)')
            : 'MAI-Image'

    if (isNativeFoundryMai) {
      return {
        specId: 'microsoft:mai-image-2.6',
        adapted: true,
        familyLabel:
          info.generation === '2.6'
            ? tr(
                `${labelBase}（Foundry 原生 · 1.5K · 1–5 图 · 无透明底）`,
                `${labelBase} (Foundry Native · 1.5K · No Transparent)`,
              )
            : labelBase,
        sizeMode: 'ratio-res',
        ratios: MAI_NATIVE_RATIOS,
        resolutions: ['1k', '1.5k'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          makeMaiWebGroundingControl(),
          makeMaiAutoAspectRatioControl(),
          makeCustomPixelSizeControl(
            '1536x1536',
            tr('自定义像素 (WxH，边长 ≥768、16 倍数、≤2,359,296 px)', 'Custom Size (WxH, >=768, 16px, <=2.36MP)'),
          ),
        ],
        defaults: { ratio: '1:1', resolution: '1k', n: 1 },
      }
    }

    return {
      specId: 'microsoft:mai-image-2.6',
      adapted: true,
      familyLabel: `Microsoft ${labelBase}`,
      sizeMode: 'ratio-only',
      ratios: MAI_GATEWAY_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [makeMaiWebGroundingControl(), makeCustomPixelSizeControl('1024x1024')],
      defaults: { ratio: 'auto', n: 1 },
    }
  },
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedMicrosoftMai(ctx),
}

/**
 * 13 §13.5.2：支持 Microsoft Foundry 自定义业务部署名（如 prod-poster-gen，不以 MAI-Image- 开头），
 * 仅在 protocol === 'microsoft-mai' 下兜底生效，绝不干扰其他渠道模型匹配。
 */
export const maiImageCustomSpec: IsolatedModelSpec<MicrosoftMaiParams> = {
  id: 'microsoft:mai-image-custom',
  priority: 40,
  matches: ({ protocol, lower }) =>
    protocol === 'microsoft-mai' && !/mai[-_.]?image/i.test(lower),
  nativeProtocols: ['microsoft-mai'],
  sanitizePatch: sanitizeMaiParams,
  summarize: summarizeMaiParams,
  buildSchema: () => ({
    specId: 'microsoft:mai-image-custom',
    adapted: true,
    familyLabel: tr(
      'Microsoft Foundry MAI（自定义部署名 · /mai/v1）',
      'Microsoft Foundry MAI (Custom Deployment)',
    ),
    sizeMode: 'ratio-res',
    ratios: MAI_NATIVE_RATIOS,
    resolutions: ['1k', '1.5k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      makeMaiBackgroundControl(),
      makeMaiWebGroundingControl(),
      makeMaiAutoAspectRatioControl(),
      makeCustomPixelSizeControl(
        '2048x2048',
        tr('自定义像素 (WxH，边长 ≥768、16 倍数、≤4,194,304 px)', 'Custom Size (WxH, >=768, 16px, <=4MP)'),
      ),
    ],
    defaults: { ratio: '1:1', resolution: '1k', n: 1 },
  }),
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedMicrosoftMai(ctx),
}

export const MICROSOFT_MAI_MODEL_SPECS: IsolatedModelSpec<MicrosoftMaiParams>[] = [
  maiImage27Spec,
  maiImage26Spec,
  maiImageCustomSpec,
]
