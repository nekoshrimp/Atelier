import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { DashScopeParams } from '../../params'
import {
  makeCustomPixelSizeControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
  type OptionItem,
} from '../../shared'
import { VIDU_Q31_ASPECT_RATIOS } from './helpers'

export const dashscopeKlingLongSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:kling-long-image',
  priority: 100,
  matches: ({ protocol, lower }) =>
    protocol === 'dashscope' && /kling[-_./]?v?4[-_.]long[-_.]image/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./hostedExec')).executeDashScopeKlingLongImage(ctx),
  summarize: (_s, params) => (params.klingSkill ? [params.klingSkill] : []),
  buildSchema: () => ({
    specId: 'dashscope:kling-long-image',
    adapted: true,
    familyLabel: tr('百炼可灵 Kling V4 长图（电商/网页 · 北京异步）', 'Kling V4 Long Image (DashScope)'),
    sizeMode: 'res-only',
    ratios: [],
    resolutions: ['1k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'klingSkill',
        label: tr('长图技能 (skill，必填)', 'Long-Image Skill (Required)'),
        options: [
          { value: 'ecommerce', label: tr('电商详情 (ecommerce · 必传1-3图)', 'Ecommerce (1-3 refs req)') },
          { value: 'webpage', label: tr('网页 UI (webpage · 0-2图)', 'Webpage UI (0-2 refs)') },
        ],
      },
      {
        kind: 'pills',
        key: 'klingLength',
        label: tr('电商长图模块长度 (length，仅 ecommerce 生效)', 'Length (ecommerce only)'),
        options: [
          { value: '', label: tr('默认 (medium)', 'Default (medium)') },
          { value: 'short', label: tr('短 (2-5 模块)', 'Short (2-5)') },
          { value: 'medium', label: tr('中 (6-10 模块)', 'Medium (6-10)') },
          { value: 'long', label: tr('长 (11-18 模块)', 'Long (11-18)') },
        ],
        visibleWhen: (p: GenerationParams) => !p.klingSkill || p.klingSkill === 'ecommerce',
      },
      makeWatermarkControl(),
    ],
    defaults: { resolution: '1k',
      klingSkill: 'ecommerce',
      watermark: false,
    },
  }),
}


export const dashscopeKlingImageSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:kling-image',
  priority: 95,
  matches: ({ protocol, lower }) =>
    protocol === 'dashscope' &&
    /(?:^|\/)kling[-_./]?v?[34]/i.test(lower) &&
    !/long[-_.]image/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./hostedExec')).executeDashScopeKlingImage(ctx),
  buildSchema: ({ lower }) => {
    const isV4 = /kling-v4/i.test(lower)
    const isV3Omni = /kling-v3-omni/i.test(lower)
    const isV3 = !isV4 && !isV3Omni
    return {
      specId: 'dashscope:kling-image',
      adapted: true,
      familyLabel: isV4
        ? tr('百炼可灵 Kling V4（2K/4K/8K · 北京异步）', 'Kling V4 Image (DashScope)')
        : isV3Omni
          ? tr('百炼可灵 Kling V3 Omni（1K/2K/4K · 北京异步）', 'Kling V3 Omni (DashScope)')
          : tr('百炼可灵 Kling V3（1K/2K · 北京异步）', 'Kling V3 Image (DashScope)'),
      sizeMode: 'ratio-res',
      ratios: isV4
        ? ['auto', '9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9', '21:9']
        : ['16:9', '9:16', '1:1'],
      resolutions: isV4 ? ['2k', '4k', '8k'] : isV3Omni ? ['1k', '2k', '4k'] : ['1k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 9,
      supportsImage26Extras: false,
      controls: [
        ...(!isV3
          ? [
              {
                kind: 'pills' as const,
                key: 'sequentialMode' as const,
                label: tr('输出类型 (result_type)', 'Result Type'),
                options: [
                  { value: 'disabled', label: tr('单图/多候选 (single · n=1-9)', 'Single (n=1-9)') },
                  {
                    value: 'auto',
                    label: isV4
                      ? tr('连贯组图 (series · 2-10/auto)', 'Series (2-10 / auto)')
                      : tr('连贯组图 (series · 2-9)', 'Series (2-9)'),
                  },
                ],
              },
              {
                kind: 'number' as const,
                key: 'maxImages' as const,
                label: isV4
                  ? tr('组图张数 (series_amount, 2–10，留空为 auto)', 'Series Amount (2–10, empty = auto)')
                  : tr('组图张数 (series_amount, 2–9，默认 4)', 'Series Amount (2–9, default 4)'),
                min: 2,
                max: isV4 ? 10 : 9,
                step: 1,
                placeholder: isV4 ? 'auto' : '4',
                visibleWhen: (p: GenerationParams) => p.sequentialMode === 'auto',
              },
            ]
          : []),
        makeWatermarkControl(),
      ],
      defaults: { ratio: isV4 ? 'auto' : '16:9',
        resolution: isV4 ? '2k' : '1k',
        sequentialMode: 'disabled',
        watermark: false,
      },
    }
  },
}

// ============================================================================
// 独立协议 12：百炼托管生数 Vidu 9 款图像模型（06 §6.3.10 ②：纯异步，50MB 总图上限）
// ============================================================================

export const dashscopeViduI25Spec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:vidu-i2.5',
  priority: 100,
  matches: ({ protocol, lower }) =>
    protocol === 'dashscope' && /vidu[-_.]i2[-_.]5[-_.](?:fos|solis)/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./hostedExec')).executeDashScopeViduI25(ctx),
  buildSchema: ({ lower }) => {
    const isSolis = lower.includes('solis')
    return {
      specId: 'dashscope:vidu-i2.5',
      adapted: true,
      familyLabel: isSolis
        ? tr('百炼生数 Vidu i2.5 Solis（16 图 / 透明底 · 北京异步）', 'Vidu i2.5 Solis (DashScope)')
        : tr('百炼生数 Vidu i2.5 Fos（16 图 / 透明底 · 北京异步）', 'Vidu i2.5 Fos (DashScope)'),
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes: [
        { value: 'auto', label: tr('Auto 自动决定', 'Auto') },
        { value: '1024x1024', label: '1:1 1K (1024×1024)' },
        { value: '2048x2048', label: '1:1 2K (2048×2048)' },
        { value: '2560x1440', label: '16:9 2K (2560×1440)' },
        { value: '1440x2560', label: '9:16 2K (1440×2560)' },
        { value: '3840x2160', label: '16:9 4K (3840×2160)' },
        { value: '2160x3840', label: '9:16 4K (2160×3840)' },
      ],
      qualities: [
        { value: '', label: tr('默认 (auto)', 'Default (auto)') },
        { value: 'auto', label: 'Auto' },
        { value: 'Lite', label: 'Lite' },
        { value: 'Std', label: 'Std' },
        { value: 'Pro', label: 'Pro' },
        { value: 'Prime', label: 'Prime' },
        { value: 'Ultra', label: 'Ultra' },
      ],
      formats: [
        { value: '', label: tr('默认 (PNG)', 'Default (PNG)') },
        { value: 'png', label: 'PNG' },
        { value: 'jpeg', label: 'JPEG' },
        { value: 'webp', label: 'WebP' },
      ],
      maxCount: 10,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'pills',
          key: 'background',
          label: tr('背景透明通道 (background)', 'Background'),
          options: [
            { value: '', label: tr('默认 (auto)', 'Default (auto)') },
            { value: 'auto', label: 'Auto' },
            { value: 'opaque', label: tr('不透明 (opaque)', 'Opaque') },
            { value: 'transparent', label: tr('透明底 (PNG/WebP)', 'Transparent (PNG/WebP)') },
          ],
        },
        makeCustomPixelSizeControl('2048x1152'),
        makeWatermarkControl(),
        makeSeedControl(),
      ],
      defaults: { size: 'auto', watermark: false },
    }
  },
}


export const dashscopeViduQ31FastSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:vidu-q3.1-fast',
  priority: 100,
  matches: ({ protocol, lower }) =>
    protocol === 'dashscope' && /viduq3[-_.]1[-_.]fast/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./hostedExec')).executeDashScopeViduQ31Fast(ctx),
  buildSchema: () => ({
    specId: 'dashscope:vidu-q3.1-fast',
    adapted: true,
    familyLabel: tr('百炼生数 Vidu Q3.1 Fast（1K/2K/4K + 15 比例 · 北京异步）', 'Vidu Q3.1 Fast (DashScope)'),
    sizeMode: 'ratio-res',
    ratios: VIDU_Q31_ASPECT_RATIOS,
    resolutions: ['1k', '2k', '4k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      makeCustomPixelSizeControl(
        '1024*1024',
        tr('白名单 size（仅在不选 resolution 时生效）', 'Whitelist size (when resolution omitted)'),
      ),
      makeWatermarkControl(),
    ],
    defaults: { ratio: 'auto', resolution: '1k', watermark: false },
  }),
}


export const dashscopeViduWhitelistSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:vidu-whitelist',
  priority: 90,
  matches: ({ protocol, lower }) =>
    protocol === 'dashscope' &&
    /(?:^|\/)vidu/i.test(lower) &&
    !/vidu[-_.]i2[-_.]5/i.test(lower) &&
    !/viduq3[-_.]1[-_.]fast/i.test(lower),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./hostedExec')).executeDashScopeViduWhitelist(ctx),
  buildSchema: ({ lower }) => {
    const isQ2Fast = /viduq2[-_.]fast/i.test(lower)
    const isQ3Fast = /viduq3[-_.]fast/i.test(lower)
    const isQ2Pro = /viduq2[-_.]pro/i.test(lower)
    const isGlobalVidu = /(?:^|\/)vidu-image_reference2image$/i.test(lower)

    const base1k: OptionItem[] = [
      { value: '1024x1024', label: '1:1 1K (1024×1024)' },
      { value: '1280x720', label: '16:9 1K (1280×720)' },
      { value: '720x1280', label: '9:16 1K (720×1280)' },
      { value: '1152x864', label: '4:3 1K (1152×864)' },
      { value: '864x1152', label: '3:4 1K (864×1152)' },
      { value: '1248x832', label: '3:2 1K (1248×832)' },
      { value: '832x1248', label: '2:3 1K (832×1248)' },
      { value: '1152x896', label: '9:7 1K (1152×896)' },
      { value: '896x1152', label: '7:9 1K (896×1152)' },
      { value: '1568x672', label: '21:9 1K (1568×672)' },
    ]

    const fixedSizes: OptionItem[] = isQ2Fast
      ? base1k
      : isQ3Fast
        ? [
            ...base1k,
            { value: '2048x2048', label: '1:1 2K (2048×2048)' },
            { value: '2560x1440', label: '16:9 2K (2560×1440)' },
            { value: '1440x2560', label: '9:16 2K (1440×2560)' },
            { value: '4096x4096', label: '1:1 4K (4096×4096)' },
          ]
        : isQ2Pro
          ? [
              ...base1k,
              { value: '2048x2048', label: '1:1 2K (2048×2048)' },
              { value: '2560x1440', label: '16:9 2K (2560×1440)' },
              { value: '1440x2560', label: '9:16 2K (1440×2560)' },
              { value: '2880x2880', label: '1:1 4K (2880×2880)' },
            ]
          : [
              ...base1k,
              { value: '2048x2048', label: '1:1 2K (2048×2048)' },
              { value: '2560x1440', label: '16:9 2K (2560×1440)' },
              { value: '1440x2560', label: '9:16 2K (1440×2560)' },
              { value: '2880x2880', label: '1:1 4K (2880×2880)' },
            ]

    return {
      specId: 'dashscope:vidu-whitelist',
      adapted: true,
      familyLabel: isQ2Fast
        ? tr('百炼生数 Vidu Q2 Fast（仅 1K 10 尺寸 · 北京异步）', 'Vidu Q2 Fast (1K Only · DashScope)')
        : isGlobalVidu
          ? tr('百炼生数 Vidu Image（京/新异步 · 33 尺寸）', 'Vidu Image (BJ/SG · DashScope)')
          : tr('百炼生数 Vidu 白名单尺寸系列（北京异步）', 'Vidu Whitelist Sizes (DashScope)'),
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes,
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        ...(!isQ2Fast
          ? [makeCustomPixelSizeControl('2048*2048', tr('自定义白名单尺寸 (W*H)', 'Custom Whitelist Size (W*H)'))]
          : []),
        makeWatermarkControl(),
        makeSeedControl(),
      ],
      defaults: { size: '1024x1024', watermark: false },
    }
  },
}


