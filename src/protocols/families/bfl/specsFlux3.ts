import { tr } from '@/lib/i18n'
import {
  getPngJpegFormats,
  getStandardFormats,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeResponseFormatControl,
  makeSafetyIdentifierControl,
  makeSeedControl,
  type IsolatedModelSpec,
} from '../../shared'
import {
  FAL_FLUX3_RATIOS,
  FLUX_31_NATIVE_RESOLUTIONS,
  FLUX_31_RATIOS,
  FLUX_3_RATIOS,
  FLUX_BASE_RATIOS,
  makePromptUpsamplingControl,
  makeSafetyToleranceControl,
  needsRelayResponseFormat,
} from './helpers'

const BFL_UINT32_MAX = 4_294_967_295

export const flux31Spec: IsolatedModelSpec = {
  id: 'bfl:flux-3.1-image',
  matches: ({ slug }) => slug.includes('flux') && /flux[-_.]?3[-_.]?1/i.test(slug),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const [{ executeIsolatedBfl }, { FLUX31_ALLOWED_KEYS }] = await Promise.all([
      import('./executor'),
      import('./validation'),
    ])
    return executeIsolatedBfl(ctx, {
      sizing: 'flux31-tier',
      refSchema: 'images-array',
      maxRefs: 10,
      maxSafetyTolerance: 4,
      allowOutputFormat: true,
      pngJpegOnly: true,
      allowSeed: false,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: false,
      allowGuidance: false,
      allowMode: 'flux31',
      groundingMode: 'tristate',
      allowMask: true,
      requirePrompt: true,
      allowWebhook: true,
      strictAllowedKeys: FLUX31_ALLOWED_KEYS,
    })
  },
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const resolutions =
      isNativeBfl || isReplicate
        ? FLUX_31_NATIVE_RESOLUTIONS
        : isFal
          ? ['1k', '2k', '4k']
          : isOpenRouter
            ? ['1k', '1.5k', '2k', '2.5k', '3.5k', '4k']
            : ['1k', '1.5k', '2k', '4k']
    return {
      specId: 'bfl:flux-3.1-image',
      adapted: true,
      familyLabel: isFal && /\/fast\//i.test(ctx.lower) ? 'FLUX 3.1 Fast' : 'FLUX 3.1 Image',
      sizeMode: 'ratio-res',
      ratios: isNativeBfl || isReplicate ? FLUX_31_RATIOS : isFal ? FAL_FLUX3_RATIOS : FLUX_3_RATIOS,
      resolutions,
      fixedSizes: [],
      qualities: isOpenRouter
        ? [
            { value: '', label: tr('默认', 'Default') },
            { value: 'low', label: tr('Low (Fast 快速)', 'Low (Fast)') },
            { value: 'high', label: tr('High (Quality 精绘)', 'High (Quality)') },
          ]
        : [],
      formats: isNativeBfl || isOpenRouter || isFal ? getPngJpegFormats() : getStandardFormats(),
      maxCount: ctx.protocol === 'bfl' || ctx.protocol === 'openrouter' || isFal || isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(isNativeBfl || isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'bflMode' as const,
                label: tr('推理档位 (mode)', 'Generation Mode'),
                options: [
                  { value: '', label: tr('默认 (Quality)', 'Default (Quality)') },
                  { value: 'quality', label: tr('Quality 精绘', 'Quality') },
                  { value: 'fast', label: tr('Fast 极速', 'Fast') },
                ],
              },
            ]
          : []),
        ...(isNativeBfl || isOpenRouter || isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'bflGrounding' as const,
                label: tr('联网检索增强 (grounding)', 'Web Grounding'),
                options: [
                  { value: '', label: tr('默认 (Off)', 'Default (Off)') },
                  { value: 'off', label: tr('关闭 (off)', 'Off') },
                  { value: 'auto', label: tr('自动判定 (auto)', 'Auto') },
                  { value: 'force', label: tr('强制联网 (force)', 'Force') },
                ],
              },
            ]
          : []),
        ...(isFal ? [makePromptUpsamplingControl()] : []),
        makeSafetyToleranceControl(4),
        ...(isFal
          ? [
              {
                kind: 'text' as const,
                key: 'bboxList' as const,
                label: tr(
                  '空间边界框 (bounding_boxes JSON，0.0–1.0，1–32 框)',
                  'Bounding Boxes (fal JSON, 0.0–1.0, 1–32 items)',
                ),
                placeholder: tr(
                  '可选，如 [{"label":"logo","description":"...","box":{"x_min":0.1,"y_min":0.1,"x_max":0.5,"y_max":0.5}}]',
                  'Optional: [{"label":"logo","description":"...","box":{"x_min":0.1,"y_min":0.1,"x_max":0.5,"y_max":0.5}}]',
                ),
                fullWidth: true,
              },
            ]
          : []),
        ...(isNativeBfl || isReplicate
          ? [
              makeCustomPixelSizeControl(
                '2048x1152',
                tr(
                  '自由像素尺寸 (WxH，无 16 倍数限制，单边 177–16384 / 0.25–16.82MP)',
                  'Custom Pixel Size (WxH, 177–16384px, 0.25–16.82MP)',
                ),
              ),
              {
                kind: 'text' as const,
                key: 'bboxList' as const,
                label: tr(
                  '结构化边界框 (bounding_boxes JSON，0.0–1.0 浮点，1–32 框)',
                  'Structured Bounding Boxes (JSON, 0.0–1.0, 1–32 items)',
                ),
                placeholder: tr(
                  '可选，如 [{"id":"obj_1","bbox":[0.1,0.2,0.8,0.9],"desc":"..."}]',
                  'Optional, e.g. [{"id":"obj_1","bbox":[0.1,0.2,0.8,0.9],"desc":"..."}]',
                ),
                fullWidth: true,
              },
            ]
          : []),
        ...(isNativeBfl ? [makeSafetyIdentifierControl(true)] : []),
        ...(isReplicate ? [makeCompressionControl()] : []),
        ...(!isNativeBfl && !isOpenRouter && !isFal && !isReplicate ? [makeSeedControl()] : []),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto',
        resolution: isNativeBfl || isReplicate ? 'auto' : '1k',
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 2：BFL FLUX 3 Image Klein（5.6B 开源托管版：steps 1-16 + uint32 seed + png/jpeg + 无 grounding/version/match_input/webhook）
// ============================================================================
export const flux3KleinSpec: IsolatedModelSpec = {
  id: 'bfl:flux-3-image-klein',
  matches: ({ slug }) => slug.includes('flux') && /flux[-_.]?3/i.test(slug) && slug.includes('klein'),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const [{ executeIsolatedBfl }, { FLUX3_KLEIN_ALLOWED_KEYS }] = await Promise.all([
      import('./executor'),
      import('./validation'),
    ])
    return executeIsolatedBfl(ctx, {
      sizing: 'flux3-klein-tier',
      refSchema: 'images-array',
      maxRefs: 10,
      maxSafetyTolerance: 4,
      allowOutputFormat: true,
      pngJpegOnly: true,
      allowSeed: true,
      seedMax: BFL_UINT32_MAX,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: true,
      stepsRange: [1, 16],
      allowGuidance: false,
      groundingMode: 'none',
      requirePrompt: true,
      allowWebhook: false,
      strictAllowedKeys: FLUX3_KLEIN_ALLOWED_KEYS,
    })
  },
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isFalBaseLora = isFal && /\/base\//i.test(ctx.lower)
    if (isReplicate) {
      // 11 §11.3.1.8 B：replicate/flux-3-klein-image-lora (is_official: false, width/height 64-4096, distilled/steps/guidance/upsample_prompt/lora_url/seed)
      return {
        specId: 'bfl:flux-3-image-klein',
        adapted: true,
        familyLabel: tr('FLUX 3 Klein LoRA (Replicate · 版本锁定)', 'FLUX 3 Klein LoRA (Replicate · Versioned)'),
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          makeCustomPixelSizeControl('1024x1024', tr('输出像素宽高 (width×height，64–4096)', 'Output Size (64–4096)')),
          {
            kind: 'number',
            key: 'steps',
            label: tr('推理步数 (0=自动：蒸馏16步/基座50步，0-100)', 'Steps (0=auto, 0-100)'),
            min: 0,
            max: 100,
            step: 1,
            placeholder: '0',
          },
          {
            kind: 'number',
            key: 'guidanceScale',
            label: tr('基座 CFG 引导 (guidance, 1-10，distilled=false 生效)', 'Guidance (1-10, base only)'),
            min: 1,
            max: 10,
            step: 0.5,
            placeholder: '3.5',
          },
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr('自动扩写提示词 (upsample_prompt，挂含触发词 LoRA 须关闭)', 'Upsample Prompt (disable for LoRA triggers)'),
            allowDefault: true,
            trueLabel: tr('开启扩写', 'On'),
            falseLabel: tr('关闭 (保触发词)', 'Off (Keep Triggers)'),
          },
          {
            kind: 'text',
            key: 'bflFinetuneId',
            label: tr('LoRA 权重直链 (lora_url)', 'LoRA Weights URL (lora_url)'),
            placeholder: 'https://.../my-flux3-lora.safetensors',
            fullWidth: true,
          },
          {
            kind: 'number',
            key: 'bflFinetuneStrength',
            label: tr('LoRA 权重强度 (lora_scale, -3 至 3)', 'LoRA Scale (-3 to 3)'),
            min: -3,
            max: 3,
            step: 0.1,
            placeholder: '1.0',
          },
          { ...makeSeedControl(), min: -1 },
        ],
        defaults: { size: '1024x1024', n: 1 },
      }
    }
    return {
      specId: 'bfl:flux-3-image-klein',
      adapted: true,
      familyLabel: 'FLUX 3 Image Klein',
      sizeMode: isFal ? 'ratio-only' : 'ratio-res',
      ratios: isFal ? ['auto', ...FLUX_BASE_RATIOS] : FLUX_3_RATIOS,
      resolutions: isFal
        ? []
        : isOpenRouter
          ? ['768', '1k', '1.5k', '2k', '4k']
          : isNativeBfl
            ? ['auto', '768sq', '1k', '1.5k', '2k', '4k']
            : ['768sq', '1k', '1.5k', '2k', '4k'],
      fixedSizes: [],
      qualities: [],
      formats: isNativeBfl || isOpenRouter ? getPngJpegFormats() : getStandardFormats(),
      maxCount: isNativeBfl || isOpenRouter ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(!isFal
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: tr('推理步数 (1-16)', 'Steps (1-16)'),
                min: 1,
                max: 16,
                step: 1,
                placeholder: '16',
              },
              makeSafetyToleranceControl(4),
            ]
          : [
              ...(isFalBaseLora
                ? [
                    {
                      kind: 'number' as const,
                      key: 'steps' as const,
                      label: tr('推理步数 (4-50)', 'Steps (4-50)'),
                      min: 4,
                      max: 50,
                      step: 1,
                      placeholder: '50',
                    },
                    {
                      kind: 'number' as const,
                      key: 'guidanceScale' as const,
                      label: tr('CFG 引导强度 (0-20)', 'Guidance Scale (0-20)'),
                      min: 0,
                      max: 20,
                      step: 0.5,
                      placeholder: '3.5',
                    },
                    makeNegativePromptControl(),
                  ]
                : []),
              makePromptUpsamplingControl(),
              makeDisableSafetyCheckerControl(),
              makeCustomPixelSizeControl('1024x1024'),
            ]),
        ...(isNativeBfl
          ? [
              makeCustomPixelSizeControl(
                '1024x1024',
                tr('自由像素尺寸 (WxH，64–6256px，≤16.82MP)', 'Custom Pixel Size (WxH, 64–6256px)'),
              ),
              makeSafetyIdentifierControl(true),
            ]
          : []),
        {
          ...makeSeedControl(),
          ...(isNativeBfl ? { max: BFL_UINT32_MAX } : {}),
        },
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto', resolution: isFal ? '' : isNativeBfl ? 'auto' : '1k', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 3：BFL FLUX 3 Image（严格 Schema：固定输出 PNG、无 output_format/seed/webhook + 布尔 grounding + 10 图）
// ============================================================================
export const flux3Spec: IsolatedModelSpec = {
  id: 'bfl:flux-3-image',
  matches: ({ slug }) => slug.includes('flux') && /flux[-_.]?3/i.test(slug),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const [{ executeIsolatedBfl }, { FLUX3_ALLOWED_KEYS }] = await Promise.all([
      import('./executor'),
      import('./validation'),
    ])
    return executeIsolatedBfl(ctx, {
      sizing: 'flux3-tier',
      refSchema: 'images-array',
      maxRefs: 10,
      maxSafetyTolerance: 4,
      allowOutputFormat: false,
      defaultResultFormat: 'png',
      allowSeed: false,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: false,
      allowGuidance: false,
      groundingMode: 'boolean',
      requirePrompt: true,
      allowWebhook: false,
      strictAllowedKeys: FLUX3_ALLOWED_KEYS,
    })
  },
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const resolutions = isNativeBfl
      ? ['768sq', '1k', '1.5k', '2k', '4k', 'match_input']
      : isOpenRouter
        ? ['768', '1k', '1.5k', '2k', '4k']
        : ['768sq', '1k', '1.5k', '2k', '4k']
    return {
      specId: 'bfl:flux-3-image',
      adapted: true,
      familyLabel: 'FLUX 3 Image',
      sizeMode: 'ratio-res',
      ratios: isFal ? FAL_FLUX3_RATIOS : FLUX_3_RATIOS,
      resolutions,
      fixedSizes: [],
      qualities: [],
      formats: isNativeBfl ? [] : isFal ? getPngJpegFormats() : getStandardFormats(),
      maxCount: isNativeBfl || isOpenRouter || isFal || isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(isNativeBfl || isOpenRouter || isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'bflGrounding' as const,
                label: tr('联网检索增强 (grounding，默认开)', 'Web Grounding (Default On)'),
                options: [
                  { value: '', label: tr('默认 (开启)', 'Default (On)') },
                  { value: 'auto', label: tr('开启 (true)', 'On (true)') },
                  { value: 'off', label: tr('关闭 (false)', 'Off (false)') },
                ],
              },
            ]
          : []),
        ...(isFal ? [makePromptUpsamplingControl()] : []),
        makeSafetyToleranceControl(4),
        ...(isFal
          ? [
              {
                kind: 'text' as const,
                key: 'bboxList' as const,
                label: tr(
                  '空间边界框 (bounding_boxes JSON，0.0–1.0，1–32 框)',
                  'Bounding Boxes (fal JSON, 0.0–1.0, 1–32 items)',
                ),
                placeholder: tr(
                  '可选，如 [{"label":"obj","description":"...","box":{"x_min":0.1,"y_min":0.1,"x_max":0.5,"y_max":0.5}}]',
                  'Optional: [{"label":"obj","description":"...","box":{"x_min":0.1,"y_min":0.1,"x_max":0.5,"y_max":0.5}}]',
                ),
                fullWidth: true,
              },
            ]
          : []),
        ...(isNativeBfl
          ? [
              makeCustomPixelSizeControl(
                '2048x1152',
                tr(
                  '自由像素尺寸 (WxH，256–6256px，带参考图 ≤4MP)',
                  'Custom Pixel Size (256–6256px, <=4MP with refs)',
                ),
              ),
              makeSafetyIdentifierControl(true),
            ]
          : []),
        ...(isReplicate ? [makeCompressionControl()] : []),
        ...(!isNativeBfl && !isOpenRouter && !isFal && !isReplicate ? [makeSeedControl()] : []),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto', resolution: '1k', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 4：BFL FLUX Tools — Outpainting (`POST /v1/flux-tools/outpainting-v1`, FluxOutpaintingInputs)
// ============================================================================
export const fluxToolsOutpaintingSpec: IsolatedModelSpec = {
  id: 'bfl:flux-tools-outpainting',
  matches: ({ lower }) => /(?:^|\/)flux-tools\/outpainting-v1$/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const [{ executeIsolatedBfl }, { FLUX_OUTPAINTING_ALLOWED_KEYS }] = await Promise.all([
      import('./executor'),
      import('./validation'),
    ])
    return executeIsolatedBfl(ctx, {
      sizing: 'outpainting-canvas',
      refSchema: 'single-input-image',
      maxRefs: 1,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      defaultResultFormat: 'png',
      allowSeed: false,
      allowRaw: false,
      allowUpsampling: false,
      allowDisablePup: true,
      allowSteps: false,
      allowGuidance: false,
      allowMode: 'outpainting',
      requirePrompt: false,
      allowWebhook: false,
      strictAllowedKeys: FLUX_OUTPAINTING_ALLOWED_KEYS,
      allowOutpaintControls: true,
    })
  },
  buildSchema: () => ({
    specId: 'bfl:flux-tools-outpainting',
    adapted: true,
    familyLabel: tr('FLUX Outpainting 扩图', 'FLUX Outpainting'),
    sizeMode: 'ratio-res',
    ratios: FLUX_BASE_RATIOS,
    resolutions: ['1k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: getStandardFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'bflMode',
        label: tr('扩图模式 (mode)', 'Outpainting Mode'),
        options: [
          { value: '', label: tr('默认 (High 高保真)', 'Default (High)') },
          { value: 'high', label: tr('High 高保真', 'High') },
          { value: 'fast', label: tr('Fast 低延迟 (仅 Base64)', 'Fast (Base64 only)') },
        ],
      },
      makeCustomPixelSizeControl(
        '1920x1080',
        tr('目标画布尺寸 (width×height，≥64 且 ≤4MP)', 'Target Canvas Size (WxH, >=64 & <=4MP)'),
      ),
      {
        kind: 'text',
        key: 'bflOutpaintOffset',
        label: tr('参考图偏移 (reference_offset_x,y，留空居中)', 'Reference Offset (x,y; empty=centered)'),
        placeholder: tr('可选整数，允许负值，如 128,0', 'Optional integers, e.g. 128,0'),
      },
      {
        kind: 'boolean',
        key: 'bflAutoCrop',
        label: tr('越界自动裁剪 (auto_crop)', 'Auto Crop Overflow (auto_crop)'),
        allowDefault: true,
        trueLabel: tr('开启自动裁剪', 'Auto Crop'),
        falseLabel: tr('越界报错 (默认)', 'Reject (Default)'),
      },
      makePromptUpsamplingControl('disable-pup'),
      makeSafetyToleranceControl(5),
      makeSafetyIdentifierControl(true),
    ],
    defaults: { ratio: '16:9', resolution: '1k', n: 1 },
  }),
}

// ============================================================================
// 独立协议 5：BFL FLUX Tools — Erase (`POST /v1/flux-tools/erase-v1`, Flux2EraseInputs)
// ============================================================================
export const fluxToolsEraseSpec: IsolatedModelSpec = {
  id: 'bfl:flux-tools-erase',
  matches: ({ lower }) => /(?:^|\/)flux-tools\/erase-v1$/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'none',
      refSchema: 'image-and-mask',
      maxRefs: 2,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      defaultResultFormat: 'png',
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: false,
      allowGuidance: false,
      omitPrompt: true,
      allowWebhook: true,
      allowDilatePixels: true,
    }),
  buildSchema: () => ({
    specId: 'bfl:flux-tools-erase',
    adapted: true,
    familyLabel: tr('FLUX Erase 掩码消除', 'FLUX Erase'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: getStandardFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'number',
        key: 'bflDilatePixels',
        label: tr('掩码边缘膨胀像素 (dilate_pixels, 0-25)', 'Mask Dilation (0-25 px)'),
        min: 0,
        max: 25,
        step: 1,
        placeholder: '10',
      },
      makeSafetyToleranceControl(5),
      makeSeedControl(),
      makeSafetyIdentifierControl(true),
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 6：BFL FLUX Tools — Deblur (`POST /v1/flux-tools/deblur-v1`, Flux2DeblurInputs)
// ============================================================================
export const fluxToolsDeblurSpec: IsolatedModelSpec = {
  id: 'bfl:flux-tools-deblur',
  matches: ({ lower }) => /(?:^|\/)flux-tools\/deblur-v1$/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'none',
      refSchema: 'image-only',
      maxRefs: 1,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      defaultResultFormat: 'png',
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: false,
      allowGuidance: false,
      omitPrompt: true,
      allowWebhook: true,
    }),
  buildSchema: () => ({
    specId: 'bfl:flux-tools-deblur',
    adapted: true,
    familyLabel: tr('FLUX Deblur 去模糊锐化', 'FLUX Deblur'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: getStandardFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [makeSafetyToleranceControl(5), makeSeedControl(), makeSafetyIdentifierControl(true)],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 7：BFL FLUX Tools — Virtual Try-On v2 & v1 (`POST /v1/flux-tools/vto-v2`, `vto-v1`)
// ============================================================================
export const fluxToolsVtoSpec: IsolatedModelSpec = {
  id: 'bfl:flux-tools-vto',
  matches: ({ lower }) => /(?:^|\/)flux-tools\/vto-v[12]$/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const [{ executeIsolatedBfl }, { BFL_2MP_PX, BFL_4MP_PX, BFL_DEFAULT_VTO_PROMPT }] =
      await Promise.all([import('./executor'), import('./validation')])
    const isV1 = /vto-v1$/i.test(ctx.model.trim())
    return executeIsolatedBfl(ctx, {
      sizing: 'none',
      refSchema: 'vto-person-garment',
      maxRefs: 2,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      defaultResultFormat: 'jpeg',
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: true,
      promptDefault: BFL_DEFAULT_VTO_PROMPT,
      allowWebhook: true,
      vtoMaxMpPx: isV1 ? BFL_2MP_PX : BFL_4MP_PX,
    })
  },
  buildSchema: (ctx) => {
    const isV1 = /vto-v1$/i.test(ctx.lower)
    return {
      specId: 'bfl:flux-tools-vto',
      adapted: true,
      familyLabel: isV1
        ? tr('FLUX 虚拟试衣 v1 (≤2MP)', 'FLUX Virtual Try-On v1 (<=2MP)')
        : tr('FLUX 虚拟试衣 v2 (≤4MP)', 'FLUX Virtual Try-On v2 (<=4MP)'),
      sizeMode: 'none',
      ratios: [],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: getStandardFormats(),
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [makeSafetyToleranceControl(5), makeSeedControl(), makeSafetyIdentifierControl(true)],
      defaults: { n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 8：BFL FLUX.2 Klein LoRA 托管推理（Public Beta 6 个 -finetuned 端点，含 finetune_id / finetune_strength）
// ============================================================================
