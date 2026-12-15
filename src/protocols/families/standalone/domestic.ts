import { tr } from '@/lib/i18n'
import type { GenerateContext } from '../../types'
import {
  getPngJpegFormats,
  getStandardFormats,
  hasSegmentPrefix,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
} from '../../shared'

export const zhipuGlmSpec: IsolatedModelSpec = {
  id: 'zhipu:glm-image',
  matches: ({ slug }) => slug.includes('glm-image'),
  nativeProtocols: ['openai-images', 'custom-json'],
  executeNative: async (ctx: GenerateContext) =>
    (await import('../../channels/customJson')).executeCustomImagesJson(ctx),
  buildSchema: () => ({
    specId: 'zhipu:glm-image',
    adapted: true,
    familyLabel: tr('智谱 GLM-Image', 'Zhipu GLM-Image'),
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1280x1280', label: '1:1 (1280×1280)' },
      { value: '1728x960', label: '16:9 (1728×960)' },
      { value: '960x1728', label: '9:16 (960×1728)' },
      { value: '1472x1088', label: '4:3 (1472×1088)' },
      { value: '1088x1472', label: '3:4 (1088×1472)' },
      { value: '1568x1056', label: '3:2 (1568×1056)' },
      { value: '1056x1568', label: '2:3 (1056×1568)' },
    ],
    qualities: [
      { value: 'standard', label: tr('Standard 标准', 'Standard') },
      { value: 'hd', label: tr('HD 高清', 'HD') },
    ],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [makeWatermarkControl()],
    defaults: { size: '1280x1280', quality: 'standard', watermark: false },
  }),
}

export const zhipuCogViewSpec: IsolatedModelSpec = {
  id: 'zhipu:cogview-4',
  matches: ({ slug }) => slug.includes('cogview'),
  nativeProtocols: ['openai-images', 'custom-json'],
  executeNative: async (ctx: GenerateContext) =>
    (await import('../../channels/customJson')).executeCustomImagesJson(ctx),
  buildSchema: () => ({
    specId: 'zhipu:cogview-4',
    adapted: true,
    familyLabel: tr('智谱 CogView-4', 'Zhipu CogView-4'),
    sizeMode: 'fixed-sizes',
    ratios: [],
    resolutions: [],
    fixedSizes: [
      { value: '1024x1024', label: '1:1 (1024×1024)' },
      { value: '1344x768', label: '16:9 (1344×768)' },
      { value: '768x1344', label: '9:16 (768×1344)' },
      { value: '1152x864', label: '4:3 (1152×864)' },
      { value: '864x1152', label: '3:4 (864×1152)' },
      { value: '1440x720', label: '2:1 (1440×720)' },
      { value: '720x1440', label: '1:2 (720×1440)' },
    ],
    qualities: [
      { value: 'standard', label: tr('Standard 标准', 'Standard') },
      { value: 'hd', label: tr('HD 高清', 'HD') },
    ],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [makeWatermarkControl(), makeSeedControl(), makeNegativePromptControl()],
    defaults: { size: '1024x1024', quality: 'standard', watermark: false },
  }),
}

export const hunyuanImageSpec: IsolatedModelSpec = {
  id: 'tencent:hunyuan-image',
  matches: ({ lower, segments }) =>
    lower.includes('hunyuan') ||
    hasSegmentPrefix(segments, 'hy-image') ||
    hasSegmentPrefix(segments, 'hy-world'),
  nativeProtocols: ['openai-images', 'custom-json'],
  executeNative: async (ctx: GenerateContext) =>
    (await import('../../channels/customJson')).executeCustomImagesJson(ctx),
  buildSchema: ({ protocol, lower, segments }) => {
    const isHy35 = /hy-image-v?3\.5/i.test(lower)
    const isHyWorld = hasSegmentPrefix(segments, 'hy-world')
    if (protocol === 'fal' && /hunyuan-image\/v3/i.test(lower)) {
      const isInstruct = /\/instruct\//i.test(lower)
      return {
        specId: 'tencent:hunyuan-image',
        adapted: true,
        familyLabel: isInstruct ? 'Hunyuan Image V3 Instruct (fal)' : 'Hunyuan Image V3 (fal)',
        sizeMode: 'ratio-only',
        ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getPngJpegFormats(),
        maxCount: 4,
        supportsImage26Extras: false,
        controls: [
          ...(!isInstruct
            ? [
                {
                  kind: 'number' as const,
                  key: 'steps' as const,
                  label: tr('推理步数 (num_inference_steps)', 'Steps'),
                  min: 1,
                  max: 50,
                  step: 1,
                  placeholder: '28',
                },
              ]
            : []),
          {
            kind: 'number',
            key: 'guidanceScale',
            label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
            min: 1,
            max: 20,
            step: 0.5,
            placeholder: isInstruct ? '3.5' : '7.5',
          },
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr('提示词扩写 (enable_prompt_expansion)', 'Prompt Expansion'),
            allowDefault: true,
            trueLabel: tr('开启', 'On'),
            falseLabel: tr('关闭', 'Off'),
          },
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          ...(!isInstruct ? [makeNegativePromptControl()] : []),
        ],
        defaults: { ratio: isInstruct ? 'auto' : '1:1', n: 1 },
      }
    }
    if (isHyWorld) {
      return {
        specId: 'tencent:hy-world-2.1',
        adapted: true,
        familyLabel: tr('腾讯混元 HY World 2.1 全景', 'Tencent HY World 2.1 Panorama'),
        sizeMode: 'ratio-only',
        ratios: ['2:1'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [makeSeedControl()],
        defaults: { ratio: '2:1', n: 1 },
      }
    }
    if (isHy35) {
      return {
        specId: 'tencent:hy-image-3.5',
        adapted: true,
        familyLabel: tr('腾讯混元 HY Image 3.5', 'Tencent HY Image 3.5'),
        sizeMode: 'ratio-res',
        ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'],
        resolutions: ['1k', '1.5k', '2k', '4k'],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [makeCustomPixelSizeControl('2048x1152'), makeSeedControl()],
        defaults: { ratio: 'auto', resolution: '1k', n: 1 },
      }
    }
    if (protocol === 'replicate') {
      return {
        specId: 'tencent:hunyuan-image',
        adapted: true,
        familyLabel: tr('腾讯混元 Hunyuan Image 3 (Replicate)', 'Tencent Hunyuan Image 3 (Replicate)'),
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9', '9:21'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [makeCompressionControl(), makeDisableSafetyCheckerControl(), makeSeedControl()],
        defaults: { ratio: '1:1', n: 1 },
      }
    }
    return {
      specId: 'tencent:hunyuan-image',
      adapted: true,
      familyLabel: tr('腾讯混元 Hunyuan Image', 'Tencent Hunyuan Image'),
      sizeMode: 'ratio-only',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [makeWatermarkControl(), makeSeedControl(), makeNegativePromptControl()],
      defaults: { ratio: '1:1', watermark: false },
    }
  },
}

export const mingImageSpec: IsolatedModelSpec = {
  id: 'inclusionai:ming-image',
  matches: ({ slug }) => slug.includes('ming-image'),
  buildSchema: () => ({
    specId: 'inclusionai:ming-image',
    adapted: true,
    familyLabel: 'inclusionAI Ming-Image 0.2 Design',
    sizeMode: 'ratio-res',
    ratios: ['1:1', '16:9', '4:3', '2:3'],
    resolutions: ['2k', '1k'],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'number',
        key: 'steps',
        label: tr('推理步数 (1-50)', 'Steps (1-50)'),
        min: 1,
        max: 50,
        step: 1,
        placeholder: '12',
      },
      {
        kind: 'number',
        key: 'guidanceScale',
        label: tr('CFG 引导强度 (0-20)', 'Guidance Scale (0-20)'),
        min: 0,
        max: 20,
        step: 0.5,
        placeholder: '1.0',
      },
      makeSeedControl(),
    ],
    defaults: { ratio: '1:1', resolution: '2k', n: 1 },
  }),
}

export const klingV4FalSpec: IsolatedModelSpec = {
  id: 'kling:v4-fal',
  matches: ({ protocol, lower }) =>
    (protocol === 'fal' && /^kling\/v4\//i.test(lower)) ||
    (protocol === 'replicate' && /^kwaivgi\/kling-v4-image$/i.test(lower)),
  buildSchema: ({ protocol, lower }) => {
    const isReplicate = protocol === 'replicate'
    const isLong = /\/long-image$/i.test(lower)
    if (isLong) {
      return {
        specId: 'kling:v4-fal',
        adapted: true,
        familyLabel: tr('可灵 Kling V4 长图 (fal)', 'Kling V4 Long Image (fal)'),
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
            label: tr('长图技能 (skill)', 'Long Image Skill'),
            options: [
              { value: 'webpage', label: tr('网页长图 (webpage)', 'Webpage') },
              { value: 'ecommerce', label: tr('电商详情页 (ecommerce)', 'Ecommerce') },
            ],
          },
          {
            kind: 'pills',
            key: 'klingLength',
            label: tr('长图篇幅 (length)', 'Length'),
            options: [
              { value: 'short', label: tr('短版 (short)', 'Short') },
              { value: 'medium', label: tr('标准 (medium)', 'Medium') },
              { value: 'long', label: tr('超长 (long)', 'Long') },
            ],
          },
        ],
        defaults: { resolution: '1k', klingSkill: 'webpage', klingLength: 'medium', n: 1 },
      }
    }
    return {
      specId: 'kling:v4-fal',
      adapted: true,
      familyLabel: isReplicate
        ? tr('可灵 Kling V4 (8K · 组图 · Replicate)', 'Kling V4 (8K · Series · Replicate)')
        : tr('可灵 Kling V4 (8K · 组图 · fal)', 'Kling V4 (8K · Series · fal)'),
      sizeMode: 'ratio-res',
      ratios: ['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'],
      resolutions: ['2k', '4k', '8k'],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 9,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'pills',
          key: 'sequentialMode',
          label: tr('输出模式 (result_type)', 'Result Type'),
          options: [
            { value: '', label: tr('默认 (Single)', 'Default (Single)') },
            { value: 'disabled', label: tr('Single 单图', 'Single') },
            { value: 'auto', label: tr('Series 连贯组图', 'Series') },
          ],
        },
        {
          kind: 'number',
          key: 'maxImages',
          label: isReplicate
            ? tr('连贯组图张数 (series_amount，0=自动 或 2–10)', 'Series Amount (0=auto or 2–10)')
            : tr('连贯组图张数 (series_amount, 2-10)', 'Series Amount (2-10)'),
          min: isReplicate ? 0 : 2,
          max: 10,
          step: 1,
          placeholder: '4',
          visibleWhen: (p) => p.sequentialMode === 'auto',
        },
      ],
      defaults: { ratio: 'auto', resolution: '2k', n: 1 },
    }
  },
}


export const baiduErnieImageSpec: IsolatedModelSpec = {
  id: 'baidu:ernie-image',
  matches: ({ lower }) => /ernie-image/i.test(lower),
  buildSchema: ({ lower }) => {
    const isTurbo = /\/turbo$/i.test(lower)
    return {
      specId: 'baidu:ernie-image',
      adapted: true,
      familyLabel: isTurbo
        ? tr('百度 ERNIE Image Turbo (fal)', 'Baidu ERNIE Image Turbo (fal)')
        : tr('百度 ERNIE Image (fal)', 'Baidu ERNIE Image (fal)'),
      sizeMode: 'ratio-only',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: 4,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'number',
          key: 'steps',
          label: isTurbo
            ? tr('推理步数 (1-20，超 20 必报 422)', 'Steps (1-20, >20 fails 422)')
            : tr('推理步数 (1-100)', 'Steps (1-100)'),
          min: 1,
          max: isTurbo ? 20 : 100,
          step: 1,
          placeholder: isTurbo ? '8' : '50',
        },
        {
          kind: 'number',
          key: 'guidanceScale',
          label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
          min: 0,
          max: 20,
          step: 0.5,
          placeholder: isTurbo ? '1' : '5',
        },
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('提示词扩写 (enable_prompt_expansion)', 'Prompt Expansion'),
          allowDefault: true,
          trueLabel: tr('开启', 'On'),
          falseLabel: tr('关闭', 'Off'),
        },
        makeCustomPixelSizeControl('1024x1024'),
        makeDisableSafetyCheckerControl(),
        makeSeedControl(),
        makeNegativePromptControl(),
      ],
      defaults: { ratio: '1:1', n: 1 },
    }
  },
}


export const baiduUnlimitedSvgSpec: IsolatedModelSpec = {
  id: 'baidu:unlimited-svg',
  matches: ({ lower }) => /(?:^|\/)unlimited-svg$/i.test(lower),
  buildSchema: () => ({
    specId: 'baidu:unlimited-svg',
    adapted: true,
    familyLabel: tr('百度 Unlimited SVG 位图矢量化 (fal)', 'Baidu Unlimited SVG (fal)'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [makeSeedControl()],
    defaults: { outputFormat: 'svg', n: 1 },
  }),
}

