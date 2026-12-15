import { tr } from '@/lib/i18n'
import {
  getPngJpegFormats,
  getStandardFormats,
  hasSegmentPrefix,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeSeedControl,
  type IsolatedModelSpec,
} from '../../shared'

export const riverflowSpec: IsolatedModelSpec = {
  id: 'sourceful:riverflow-v2',
  matches: ({ slug }) => slug.includes('riverflow'),
  buildSchema: ({ protocol, slug }) => {
    const is26Pro = slug.includes('2.6-pro') || slug.includes('2-6-pro')
    const is25Pro = slug.includes('2.5-pro') || slug.includes('2-5-pro')
    const is25Fast = slug.includes('2.5-fast') || slug.includes('2-5-fast')
    if (protocol === 'replicate') {
      return {
        specId: 'sourceful:riverflow-v2',
        adapted: true,
        familyLabel: is25Fast
          ? tr('Sourceful Riverflow 2.5 Fast（最高 2K · instruction · Replicate）', 'Sourceful Riverflow 2.5 Fast (Replicate)')
          : tr('Sourceful Riverflow 2.5 Pro（4K · 10图 · instruction · Replicate）', 'Sourceful Riverflow 2.5 Pro (Replicate)'),
        sizeMode: 'ratio-res',
        ratios: ['auto', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16'],
        resolutions: is25Fast ? ['1k', '2k'] : ['1k', '2k', '4k'],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'thinkingLevel',
            label: tr('视觉规划推理深度 (thinking_level)', 'Thinking Level'),
            options: [
              { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              ...(!is25Fast ? [{ value: 'xhigh', label: 'X-High (Pro)' }] : []),
            ],
          },
          {
            kind: 'pills',
            key: 'background',
            label: tr('背景处理 (background)', 'Background'),
            options: [
              { value: '', label: tr('默认 (Original)', 'Default (Original)') },
              { value: 'original', label: tr('Original 原背景', 'Original') },
              { value: 'transparent', label: tr('Transparent 透明底', 'Transparent') },
              { value: 'solid', label: tr('Solid 纯色底', 'Solid Color') },
            ],
          },
          {
            kind: 'text',
            key: 'bgColor',
            label: tr('纯色底 Hex (background_color)', 'Background Color (#hex)'),
            placeholder: '#ffffff',
            visibleWhen: (p) => p.background === 'solid',
          },
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr('指令扩写 (enhance_prompt)', 'Enhance Prompt'),
            allowDefault: true,
            trueLabel: tr('开启', 'On'),
            falseLabel: tr('关闭', 'Off'),
          },
        ],
        defaults: { ratio: 'auto', resolution: '1k', n: 1 },
      }
    }
    // 02 §2.2.5：riverflow-v2.5-fast 仅暴露 JPEG 输出，不支持 transparent 背景
    const supportsBg = is26Pro || is25Pro
    return {
      specId: 'sourceful:riverflow-v2',
      adapted: true,
      familyLabel: is26Pro ? 'Sourceful Riverflow V2.6 Pro' : 'Sourceful Riverflow V2',
      sizeMode: 'ratio-res',
      ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9'],
      resolutions: is25Fast ? ['1k', '2k'] : ['1k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats:
        is26Pro || is25Pro
          ? getStandardFormats()
          : is25Fast
            ? [{ value: 'jpeg', label: 'JPEG' }]
            : [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        ...(supportsBg
          ? [
              {
                kind: 'pills' as const,
                key: 'background' as const,
                label: tr('背景透明 (background)', 'Background'),
                options: [
                  { value: 'auto', label: 'Auto' },
                  { value: 'transparent', label: tr('透明底', 'Transparent') },
                  { value: 'opaque', label: tr('不透明', 'Opaque') },
                ],
              },
            ]
          : []),
        ...(is26Pro ? [makeCustomPixelSizeControl('2048x1152')] : []),
      ],
      defaults: { ratio: 'auto', resolution: '1k', n: 1 },
    }
  },
}

export const kreaSpec: IsolatedModelSpec = {
  id: 'krea:family',
  matches: ({ lower, segments }) =>
    hasSegmentPrefix(segments, 'krea-3') ||
    hasSegmentPrefix(segments, 'krea-2') ||
    hasSegmentPrefix(segments, 'k3-edit') ||
    /^krea\/v[23]\//i.test(lower),
  buildSchema: ({ protocol, lower, segments }) => {
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    const isKrea3Rep = isReplicate && hasSegmentPrefix(segments, 'krea-3')
    const isKrea2Rep = isReplicate && hasSegmentPrefix(segments, 'krea-2')
    const isKrea3Fal = isFal && /^krea\/v3\//i.test(lower)
    const isK3Edit = hasSegmentPrefix(segments, 'k3-edit')
    if (isKrea3Rep) {
      return {
        specId: 'krea:krea-3',
        adapted: true,
        familyLabel: 'Krea 3 (Replicate)',
        sizeMode: 'ratio-res',
        ratios: ['auto', '1:1', '4:5', '3:4', '2:3', '9:16', '5:4', '4:3', '3:2', '16:9', '21:9'],
        resolutions: ['1k', '2k'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'thinkingLevel',
            label: tr('构图推理模式 (thinking_mode)', 'Thinking Mode'),
            options: [
              { value: '', label: tr('默认 (Fast)', 'Default (Fast)') },
              { value: 'fast', label: 'Fast' },
              { value: 'high', label: 'High' },
            ],
          },
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: 'auto', resolution: '2k', n: 1 },
      }
    }
    if (isKrea2Rep) {
      return {
        specId: 'krea:krea-2',
        adapted: true,
        familyLabel: 'Krea 2 (Replicate)',
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2.35:1'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'style',
            label: tr('创意度 (creativity)', 'Creativity'),
            options: [
              { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
              { value: 'raw', label: 'Raw' },
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ],
          },
          {
            kind: 'number',
            key: 'strength',
            label: tr('风格参考强度 (style_reference_strength, 0-1)', 'Style Ref Strength (0-1)'),
            min: 0,
            max: 1,
            step: 0.05,
            placeholder: '0.5',
          },
          makeSeedControl(),
        ],
        defaults: { ratio: '1:1', n: 1 },
      }
    }
    if (isKrea3Fal) {
      const isEdit = /\/edit(?:\/|$)/i.test(lower)
      return {
        specId: isEdit ? 'krea:k3-edit' : 'krea:krea-3',
        adapted: true,
        familyLabel: isEdit ? 'Krea 3 Edit (fal)' : 'Krea 3 (fal)',
        sizeMode: 'ratio-only',
        ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getPngJpegFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'thinkingLevel',
            label: tr('美学推理深度 (reasoning_level)', 'Reasoning Level'),
            options: [
              { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              ...(isEdit ? [{ value: 'ultra', label: 'Ultra' }] : []),
            ],
          },
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: 'auto', n: 1 },
      }
    }
    return {
      specId: isK3Edit ? 'krea:k3-edit' : 'krea:krea-2',
      adapted: true,
      familyLabel: isK3Edit ? 'Krea K3 Edit' : 'Krea 2',
      sizeMode: 'ratio-res',
      ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:2', '2:3', '4:5'],
      resolutions: isK3Edit ? ['1k', '2k'] : ['1k'],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        ...(isK3Edit
          ? [
              {
                kind: 'boolean' as const,
                key: 'thinkingMode' as const,
                label: tr('思考推理模式 (thinking_mode)', 'Thinking Mode'),
                allowDefault: true,
                trueLabel: tr('开启思考', 'On'),
                falseLabel: tr('关闭', 'Off'),
              },
              {
                kind: 'boolean' as const,
                key: 'promptExtend' as const,
                label: tr('提示词自动扩写 (skip_prompt_expansion)', 'Prompt Expansion'),
                allowDefault: true,
                trueLabel: tr('开启扩写', 'On'),
                falseLabel: tr('跳过扩写', 'Skip'),
              },
            ]
          : [
              {
                kind: 'number' as const,
                key: 'strength' as const,
                label: tr('重绘强度 (strength, 0-1)', 'Strength (0-1)'),
                min: 0,
                max: 1,
                step: 0.05,
                placeholder: '0.5',
              },
            ]),
        makeSeedControl(),
      ],
      defaults: { ratio: '1:1', resolution: '1k', n: 1 },
    }
  },
}

export const metaMuseSpec: IsolatedModelSpec = {
  id: 'meta:muse-image',
  matches: ({ slug }) => slug.includes('muse-image'),
  buildSchema: ({ protocol }) => ({
    specId: 'meta:muse-image',
    adapted: true,
    familyLabel: 'Meta Muse Image',
    sizeMode: 'ratio-only',
    ratios: [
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
    ],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: getStandardFormats(),
    maxCount: 10,
    supportsImage26Extras: false,
    controls:
      protocol === 'fal'
        ? []
        : [
            {
              kind: 'boolean',
              key: 'streamOutput',
              label: tr('原生 SSE 流式渐进输出 (stream)', 'Native SSE Streaming'),
              allowDefault: true,
              trueLabel: tr('开启流式', 'On'),
              falseLabel: tr('关闭', 'Off'),
            },
            makeSeedControl(),
          ],
    defaults: { ratio: 'auto', n: 1 },
  }),
}

export const lumaUni1Spec: IsolatedModelSpec = {
  id: 'luma:uni-1',
  matches: ({ lower }) => /^luma\/agent\/uni-1\//i.test(lower),
  buildSchema: ({ lower }) => {
    const isEdit = /\/edit$/i.test(lower)
    return {
      specId: 'luma:uni-1',
      adapted: true,
      familyLabel: isEdit ? 'Luma Uni-1 Edit (fal)' : 'Luma Uni-1 Agent (fal)',
      sizeMode: isEdit ? 'none' : 'ratio-only',
      ratios: isEdit ? [] : ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '3:1', '1:3'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: getPngJpegFormats(),
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'pills',
          key: 'style',
          label: tr('画风模式 (style)', 'Style'),
          options: [
            { value: '', label: tr('默认 (Auto)', 'Default (Auto)') },
            { value: 'auto', label: 'Auto' },
            { value: 'manga', label: tr('Manga 漫画', 'Manga') },
          ],
        },
        ...(!isEdit
          ? [
              {
                kind: 'boolean' as const,
                key: 'groundingSearch' as const,
                label: tr('联网检索 (enable_web_search)', 'Web Search'),
                allowDefault: true,
                trueLabel: tr('开启', 'On'),
                falseLabel: tr('关闭', 'Off'),
              },
            ]
          : []),
        makeDisableSafetyCheckerControl(),
      ],
      defaults: { ratio: isEdit ? '' : '1:1', n: 1 },
    }
  },
}


export const quiverArrowSpec: IsolatedModelSpec = {
  id: 'quiverai:arrow-1.1',
  matches: ({ lower }) => /^quiverai\/arrow-1\.1/i.test(lower),
  buildSchema: ({ lower }) => {
    const isMax = /max$/i.test(lower)
    return {
      specId: 'quiverai:arrow-1.1',
      adapted: true,
      familyLabel: isMax
        ? tr('QuiverAI Arrow 1.1 Max（原生 SVG · ≤16参考图）', 'QuiverAI Arrow 1.1 Max (SVG)')
        : tr('QuiverAI Arrow 1.1（原生 SVG · ≤4参考图）', 'QuiverAI Arrow 1.1 (SVG)'),
      sizeMode: 'none',
      ratios: [],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [],
      defaults: { outputFormat: 'svg', n: 1 },
    }
  },
}


export const leonardoLucidOriginSpec: IsolatedModelSpec = {
  id: 'leonardoai:lucid-origin',
  matches: ({ lower }) => /lucid-origin/i.test(lower),
  buildSchema: () => ({
    specId: 'leonardoai:lucid-origin',
    adapted: true,
    familyLabel: 'LeonardoAI Lucid Origin (Replicate)',
    sizeMode: 'ratio-only',
    ratios: ['16:9', '1:1', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '2:1', '1:2', '3:1', '1:3'],
    resolutions: [],
    fixedSizes: [],
    qualities: [
      { value: '', label: tr('默认 (Standard)', 'Default (Standard)') },
      { value: 'standard', label: 'Standard' },
      { value: 'ultra', label: 'Ultra' },
    ],
    formats: [],
    maxCount: 8,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'style',
        label: tr('摄影/设计预设 (style)', 'Style Preset'),
        options: [
          { value: '', label: tr('默认 (none)', 'Default (none)') },
          { value: 'none', label: 'None' },
          { value: 'cinematic', label: 'Cinematic' },
          { value: 'fashion', label: 'Fashion' },
          { value: 'hdr', label: 'HDR' },
          { value: 'stock_photo', label: 'Stock Photo' },
          { value: 'vibrant', label: 'Vibrant' },
          { value: 'illustration', label: 'Illustration' },
        ],
      },
      {
        kind: 'boolean',
        key: 'promptExtend',
        label: tr('提示词增强 (prompt_enhance)', 'Prompt Enhance'),
        allowDefault: true,
        trueLabel: tr('开启', 'On'),
        falseLabel: tr('关闭', 'Off'),
      },
    ],
    defaults: { ratio: '16:9', n: 1 },
  }),
}


export const runwayGen4Spec: IsolatedModelSpec = {
  id: 'runwayml:gen4-image',
  matches: ({ lower }) => /^runwayml\/gen4-image/i.test(lower),
  buildSchema: ({ lower }) => {
    const isTurbo = /turbo$/i.test(lower)
    return {
      specId: 'runwayml:gen4-image',
      adapted: true,
      familyLabel: isTurbo
        ? tr('Runway Gen-4 Image Turbo（必填 1–3 张参考图）', 'Runway Gen-4 Image Turbo (1–3 refs required)')
        : 'Runway Gen-4 Image (Replicate)',
      sizeMode: 'ratio-res',
      ratios: ['16:9', '9:16', '4:3', '3:4', '1:1', '21:9'],
      resolutions: ['720p', '1080p'],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [makeSeedControl()],
      defaults: { ratio: '16:9', resolution: '1080p', n: 1 },
    }
  },
}
