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
import { ApiError } from '../../http'
import {
  FLUX_BASE_RATIOS,
  makeFinetuneControls,
  makePromptUpsamplingControl,
  makeSafetyToleranceControl,
  needsRelayResponseFormat,
  resolveFluxFormats,
} from './helpers'

export const flux2KleinFinetunedSpec: IsolatedModelSpec = {
  id: 'bfl:flux-2-klein-finetuned',
  matches: ({ slug }) =>
    /flux[-_.]?2[-_.]?klein(?:[-_.]?(?:base[-_.]?)?(?:4b|9b)(?:[-_.]?kv(?:[-_.]?bf16)?)?)[-_.]?finetuned$/i.test(
      slug,
    ),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux2-pixels',
      refSchema: 'numbered-inputs',
      maxRefs: 4,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowDisablePup: false,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: true,
      requireFinetuneId: true,
      isFlux2Family: true,
    }),
  buildSchema: () => ({
    specId: 'bfl:flux-2-klein-finetuned',
    adapted: true,
    familyLabel: tr('FLUX.2 Klein LoRA 微调推理', 'FLUX.2 Klein LoRA Finetuned'),
    sizeMode: 'ratio-res',
    ratios: ['auto', ...FLUX_BASE_RATIOS],
    resolutions: ['1k', '2k'],
    fixedSizes: [],
    qualities: [],
    formats: getStandardFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      ...makeFinetuneControls('1.0'),
      makeSafetyToleranceControl(5),
      makeCustomPixelSizeControl('1536x1024'),
      makeSeedControl(),
      makeSafetyIdentifierControl(true),
    ],
    defaults: { ratio: '1:1', resolution: '1k', n: 1 },
  }),
}

// ============================================================================
// 独立协议 9：BFL FLUX.2 Klein 4B / 9B / 9B (preview)（亚秒级蒸馏版：最多 4 张参考图、无 prompt upsampling）
// ============================================================================
export const flux2KleinSpec: IsolatedModelSpec = {
  id: 'bfl:flux-2-klein',
  matches: ({ slug }) =>
    slug.includes('flux') &&
    /flux[-_.]?2/i.test(slug) &&
    slug.includes('klein') &&
    !slug.endsWith('-finetuned'),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux2-pixels',
      refSchema: 'numbered-inputs',
      maxRefs: 4,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowDisablePup: false,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: true,
      isFlux2Family: true,
    }),
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isFalBase = isFal && /\/base(?:\/|$)/i.test(ctx.lower)
    const isRepPureBase = isReplicate && /-base$/i.test(ctx.slug)
    const isRepBaseLora = isReplicate && /-base-lora$/i.test(ctx.slug)
    const resolutions = isNativeBfl
      ? ['1k', '2k']
      : isReplicate
        ? ['0.25mp', '0.5mp', '1mp', '2mp', '4mp']
        : []
    return {
      specId: 'bfl:flux-2-klein',
      adapted: true,
      familyLabel: isRepBaseLora
        ? 'FLUX.2 Klein Base LoRA'
        : isRepPureBase
          ? 'FLUX.2 Klein Base'
          : 'FLUX.2 Klein',
      sizeMode: resolutions.length > 0 ? 'ratio-res' : 'ratio-only',
      ratios: ['auto', ...FLUX_BASE_RATIOS],
      resolutions,
      fixedSizes: [],
      qualities: [],
      formats: resolveFluxFormats(ctx),
      maxCount: ctx.protocol === 'openrouter' ? 10 : isNativeBfl || isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(ctx.protocol === 'openrouter'
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: tr('推理步数 (steps)', 'Steps'),
                min: 1,
                max: 50,
                step: 1,
                placeholder: '28',
              },
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: tr('CFG 引导强度 (guidance)', 'Guidance'),
                min: 1,
                max: 10,
                step: 0.5,
                placeholder: '3.5',
              },
            ]
          : []),
        ...(isFal
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: isFalBase ? tr('推理步数 (1-50)', 'Steps (1-50)') : tr('推理步数 (4-8)', 'Steps (4-8)'),
                min: isFalBase ? 1 : 4,
                max: isFalBase ? 50 : 8,
                step: 1,
                placeholder: isFalBase ? '28' : '4',
              },
              ...(isFalBase
                ? [
                    {
                      kind: 'number' as const,
                      key: 'guidanceScale' as const,
                      label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
                      min: 0,
                      max: 20,
                      step: 0.5,
                      placeholder: '5.0',
                    },
                    makeNegativePromptControl(),
                  ]
                : []),
              makeCustomPixelSizeControl('1024x1024'),
            ]
          : isReplicate
            ? [
                // 11 §11.3.1.6 D：仅纯基座 4b-base/9b-base 支持 guidance；蒸馏版与 -base-lora 传 guidance 必报 422
                ...(isRepPureBase
                  ? [
                      {
                        kind: 'number' as const,
                        key: 'guidanceScale' as const,
                        label: tr('CFG 引导强度 (guidance, 1-10)', 'Guidance (1-10)'),
                        min: 1,
                        max: 10,
                        step: 0.5,
                        placeholder: '4',
                      },
                    ]
                  : []),
                ...(isRepBaseLora
                  ? [
                      {
                        kind: 'text' as const,
                        key: 'bflFinetuneId' as const,
                        label: tr('LoRA 权重 URL (lora_weights)', 'LoRA Weights URL'),
                        placeholder: 'https://.../my-klein-lora.safetensors',
                        fullWidth: true,
                      },
                      {
                        kind: 'number' as const,
                        key: 'bflFinetuneStrength' as const,
                        label: tr('LoRA 强度 (lora_scales)', 'LoRA Scale'),
                        min: -1,
                        max: 3,
                        step: 0.1,
                        placeholder: '1.0',
                      },
                    ]
                  : []),
                makeCompressionControl(),
                makeDisableSafetyCheckerControl(),
              ]
            : [makeSafetyToleranceControl(5)]),
        ...(ctx.protocol === 'openrouter'
          ? [makeCompressionControl(), makeCustomPixelSizeControl('1536x1024')]
          : []),
        ...(isNativeBfl ? [makeCustomPixelSizeControl('1536x1024'), makeSafetyIdentifierControl(true)] : []),
        ...(ctx.protocol === 'together' || isFal ? [makeDisableSafetyCheckerControl()] : []),
        makeSeedControl(),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: '1:1', resolution: isReplicate ? '1mp' : resolutions[0] || '', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 10：FLUX.2 Dev（开源权重托管版：Together / DeepInfra / fal / Replicate；BFL 原生无托管端点）
// ============================================================================
export const flux2DevSpec: IsolatedModelSpec = {
  id: 'bfl:flux-2-dev',
  matches: ({ protocol, lower, slug }) =>
    (slug.includes('flux') && /flux[-_.]?2/i.test(slug) && slug.includes('dev')) ||
    (protocol === 'fal' &&
      /^fal-ai\/flux-2(?:\/(?:edit|turbo(?:\/edit)?|flash(?:\/edit)?|lora(?:\/edit)?))?$/i.test(lower)),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) => {
    const { checkBflDeprecatedOrLocalModel } = await import('./validation')
    checkBflDeprecatedOrLocalModel(ctx.model)
    throw new ApiError(
      'configuration',
      tr(
        'BFL 官方不提供 FLUX.2 [dev] 公共托管 API，请改用 flux-2-pro / flux-2-flex 或经由第三方托管渠道调用',
        'BFL does not host a public API for FLUX.2 [dev]. Use flux-2-pro / flux-2-flex or a third-party host.',
      ),
    )
  },
  buildSchema: (ctx) => {
    const isReplicate = ctx.protocol === 'replicate'
    const isFalTurboOrFlash = ctx.protocol === 'fal' && /\/(?:turbo|flash)(?:\/|$)/i.test(ctx.lower)
    return {
      specId: 'bfl:flux-2-dev',
      adapted: true,
      familyLabel:
        ctx.protocol === 'fal' && /\/turbo/i.test(ctx.lower)
          ? 'FLUX.2 Turbo'
          : ctx.protocol === 'fal' && /\/flash/i.test(ctx.lower)
            ? 'FLUX.2 Flash'
            : ctx.protocol === 'fal' && /\/lora/i.test(ctx.lower)
              ? 'FLUX.2 LoRA'
              : 'FLUX.2 Dev',
      sizeMode: 'ratio-only',
      ratios: isReplicate
        ? ['auto', '1:1', '16:9', '3:2', '2:3', '4:5', '5:4', '9:16', '3:4', '4:3']
        : ['auto', ...FLUX_BASE_RATIOS],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: resolveFluxFormats(ctx),
      maxCount: ctx.protocol === 'openrouter' || isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: isReplicate
        ? [
            makeCustomPixelSizeControl('1024x1024', tr('自定义像素 (256–1440 的 32 倍数)', 'Custom Size (256–1440, 32px)')),
            makeCompressionControl(),
            makeDisableSafetyCheckerControl(),
            makeSeedControl(),
          ]
        : [
            ...(!isFalTurboOrFlash
              ? [
                  {
                    kind: 'number' as const,
                    key: 'steps' as const,
                    label: tr('推理步数 (1-50)', 'Steps (1-50)'),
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
              placeholder: ctx.protocol === 'fal' ? '2.5' : '3.5',
            },
            ...(ctx.protocol === 'fal'
              ? [makePromptUpsamplingControl(), makeCustomPixelSizeControl('1024x1024')]
              : []),
            ...(ctx.protocol === 'together' || ctx.protocol === 'fal'
              ? [makeDisableSafetyCheckerControl()]
              : []),
            makeSeedControl(),
            ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
          ],
      defaults: { ratio: '1:1', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 11：BFL FLUX.2 Flex（开放 steps 1-50 + guidance 1.5-10 + prompt_upsampling 默认开 + 8 张参考图）
// ============================================================================
export const flux2FlexSpec: IsolatedModelSpec = {
  id: 'bfl:flux-2-flex',
  matches: ({ slug }) => slug.includes('flux') && /flux[-_.]?2/i.test(slug) && slug.includes('flex'),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux2-pixels',
      refSchema: 'numbered-inputs',
      maxRefs: 8,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: true,
      stepsRange: [1, 50],
      allowGuidance: true,
      guidanceRange: [1.5, 10],
      requirePrompt: true,
      isFlux2Family: true,
    }),
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const resolutions = isNativeBfl
      ? ['1k', '2k']
      : isReplicate
        ? ['0.5mp', '1mp', '2mp', '4mp']
        : []
    return {
      specId: 'bfl:flux-2-flex',
      adapted: true,
      familyLabel: 'FLUX.2 Flex',
      sizeMode: resolutions.length > 0 ? 'ratio-res' : 'ratio-only',
      ratios: isReplicate
        ? ['auto', '1:1', '16:9', '3:2', '2:3', '4:5', '5:4', '9:16', '3:4', '4:3']
        : ['auto', ...FLUX_BASE_RATIOS],
      resolutions,
      fixedSizes: [],
      qualities: [],
      formats:
        ctx.protocol === 'openrouter' || isFal ? getPngJpegFormats() : resolveFluxFormats(ctx),
      maxCount:
        isNativeBfl || ctx.protocol === 'fireworks' || ctx.protocol === 'openrouter' || isFal || isReplicate
          ? 1
          : 4,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'number',
          key: 'steps',
          label: tr('推理步数 (1-50)', 'Steps (1-50)'),
          min: 1,
          max: 50,
          step: 1,
          placeholder: isFal ? '28' : isReplicate ? '30' : '50',
        },
        {
          kind: 'number',
          key: 'guidanceScale',
          label: tr('CFG 引导强度 (1.5-10)', 'Guidance Scale (1.5-10)'),
          min: 1.5,
          max: 10,
          step: 0.5,
          placeholder: isFal ? '3.5' : isReplicate ? '4.5' : '5.0',
        },
        ...(!isFal ? [makePromptUpsamplingControl('upsampling-default-on')] : []),
        makeSafetyToleranceControl(5),
        ...(isNativeBfl || ctx.protocol === 'openrouter' || isFal || isReplicate
          ? [makeCustomPixelSizeControl('1536x1024')]
          : []),
        ...(isReplicate ? [makeCompressionControl()] : []),
        ...(isNativeBfl ? [makeSafetyIdentifierControl(true)] : []),
        ...(ctx.protocol === 'together' || isFal ? [makeDisableSafetyCheckerControl()] : []),
        makeSeedControl(),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: '1:1', resolution: isReplicate ? '1mp' : resolutions[0] || '', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 12：BFL FLUX.2 Pro / Pro (preview) / Max（16px width/height + disable_pup + 8 张参考图）
// ============================================================================
export const flux2ProMaxSpec: IsolatedModelSpec = {
  id: 'bfl:flux-2-pro-max',
  matches: ({ slug }) =>
    slug.includes('flux') &&
    /flux[-_.]?2/i.test(slug) &&
    !slug.includes('flex') &&
    !slug.includes('klein') &&
    !slug.includes('dev'),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux2-pixels',
      refSchema: 'numbered-inputs',
      maxRefs: 8,
      maxSafetyTolerance: 5,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: false,
      allowDisablePup: true,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: true,
      isFlux2Family: true,
    }),
  buildSchema: (ctx) => {
    const isNativeBfl = ctx.protocol === 'bfl'
    const isOpenRouter = ctx.protocol === 'openrouter'
    const isFal = ctx.protocol === 'fal'
    const isReplicate = ctx.protocol === 'replicate'
    const isFalOutpaint = isFal && /\/outpaint$/i.test(ctx.lower)
    const isFalMax = isFal && /flux-2-max/i.test(ctx.lower)
    const resolutions = isNativeBfl
      ? ['1k', '2k']
      : isReplicate
        ? ['0.5mp', '1mp', '2mp', '4mp']
        : []
    if (isFalOutpaint) {
      return {
        specId: 'bfl:flux-2-pro-max',
        adapted: true,
        familyLabel: tr('FLUX.2 Pro Outpaint 扩图', 'FLUX.2 Pro Outpaint'),
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getPngJpegFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'text',
            key: 'bflExpandPadding',
            label: tr('四边外扩像素 (top,right,bottom,left，0–2048)', 'Expand Padding (t,r,b,l, 0–2048)'),
            placeholder: '0,256,0,256',
          },
          {
            kind: 'pills',
            key: 'bflMode',
            label: tr('扩图模式 (mode)', 'Outpaint Mode'),
            options: [
              { value: '', label: tr('默认 (High)', 'Default (High)') },
              { value: 'high', label: 'High' },
              { value: 'fast', label: 'Fast' },
            ],
          },
          {
            kind: 'boolean',
            key: 'bflAutoCrop',
            label: tr('自动裁剪 (auto_crop)', 'Auto Crop'),
            allowDefault: true,
            falseLabel: tr('关闭', 'Off'),
            trueLabel: tr('开启', 'On'),
          },
          makeDisableSafetyCheckerControl(),
        ],
        defaults: { n: 1 },
      }
    }
    return {
      specId: 'bfl:flux-2-pro-max',
      adapted: true,
      familyLabel: 'FLUX.2 Pro / Max',
      sizeMode: resolutions.length > 0 ? 'ratio-res' : 'ratio-only',
      ratios: isReplicate
        ? ['auto', '1:1', '16:9', '3:2', '2:3', '4:5', '5:4', '9:16', '3:4', '4:3']
        : [
            'auto',
            ...FLUX_BASE_RATIOS,
            ...(isOpenRouter && ctx.slug.includes('pro') ? ['4:5'] : []),
          ],
      resolutions,
      fixedSizes: [],
      qualities: [],
      formats:
        isOpenRouter || (isFal && !isFalMax) ? getPngJpegFormats() : resolveFluxFormats(ctx),
      maxCount: isNativeBfl || ctx.protocol === 'fireworks' || isOpenRouter || isFal || isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(isOpenRouter
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: tr('推理步数 (steps)', 'Steps'),
                min: 1,
                max: 50,
                step: 1,
                placeholder: '28',
              },
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: tr('CFG 引导强度 (guidance)', 'Guidance'),
                min: 1,
                max: 10,
                step: 0.5,
                placeholder: '3.5',
              },
            ]
          : []),
        // 11 §11.3.1.6 A：Replicate flux-2-pro / max 不暴露 prompt_upsampling（仅 flux-2-flex 支持，传必报 422）
        ...(!isFal && !isReplicate ? [makePromptUpsamplingControl('disable-pup')] : []),
        makeSafetyToleranceControl(5),
        ...(isNativeBfl || isOpenRouter || isFal || isReplicate ? [makeCustomPixelSizeControl('1536x1024')] : []),
        ...(isReplicate ? [makeCompressionControl()] : []),
        ...(isNativeBfl ? [makeSafetyIdentifierControl(true)] : []),
        ...(ctx.protocol === 'together' || isFal ? [makeDisableSafetyCheckerControl()] : []),
        makeSeedControl(),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: '1:1', resolution: isReplicate ? '1mp' : resolutions[0] || '', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 13：BFL FLUX Kontext Pro / Max（上下文编辑：auto 省略 aspect_ratio + 4 张参考图 + 默认 png）
// ============================================================================
export const fluxKontextSpec: IsolatedModelSpec = {
  id: 'bfl:flux-kontext',
  matches: ({ protocol, lower, slug }) =>
    slug.includes('flux') &&
    slug.includes('kontext') &&
    !(protocol === 'replicate' && lower.startsWith('prunaai/')),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'aspect-ratio',
      refSchema: 'numbered-inputs',
      maxRefs: 4,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      defaultResultFormat: 'png',
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: true,
    }),
  buildSchema: (ctx) => {
    const isReplicate = ctx.protocol === 'replicate'
    const isFalKontextDev =
      ctx.protocol === 'fal' && /flux-kontext(?:\/dev|-lora)/i.test(ctx.lower)
    const isRepKontextDev = isReplicate && /kontext-dev/i.test(ctx.lower)
    const isRepKontextDevLora = isReplicate && /kontext-dev-lora/i.test(ctx.lower)
    return {
      specId: 'bfl:flux-kontext',
      adapted: true,
      familyLabel:
        isFalKontextDev || isRepKontextDev
          ? tr('FLUX Kontext Dev / LoRA', 'FLUX Kontext Dev / LoRA')
          : tr('FLUX Kontext 上下文改图', 'FLUX Kontext'),
      sizeMode: 'ratio-only',
      ratios:
        isFalKontextDev || isRepKontextDev
          ? ['auto', '1:1', '16:9', '21:9', '3:2', '2:3', '4:5', '5:4', '3:4', '4:3', '9:16', '9:21']
          : isReplicate
            ? ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9', '9:21', '2:1', '1:2']
            : ['auto', ...FLUX_BASE_RATIOS],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats:
        ctx.protocol === 'fal' || (isReplicate && !isRepKontextDev)
          ? getPngJpegFormats()
          : resolveFluxFormats(ctx),
      maxCount:
        ctx.protocol === 'bfl' || ctx.protocol === 'fireworks' || ctx.protocol === 'openrouter' || isReplicate
          ? 1
          : 4,
      supportsImage26Extras: false,
      controls: [
        ...(isFalKontextDev || isRepKontextDev
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: isRepKontextDev
                  ? tr('推理步数 (num_inference_steps, 4-50)', 'Steps (4-50)')
                  : tr('推理步数 (num_inference_steps)', 'Steps'),
                min: isRepKontextDev ? 4 : 1,
                max: 50,
                step: 1,
                placeholder: isRepKontextDevLora ? '30' : '28',
              },
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: isRepKontextDev
                  ? tr('引导系数 (guidance, 0-10)', 'Guidance (0-10)')
                  : tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
                min: isRepKontextDev ? 0 : 1,
                max: isRepKontextDev ? 10 : 20,
                step: 0.5,
                placeholder: '2.5',
              },
              ...(isRepKontextDevLora
                ? [
                    {
                      kind: 'text' as const,
                      key: 'bflFinetuneId' as const,
                      label: tr('LoRA 权重 URL (lora_weights)', 'LoRA Weights URL'),
                      placeholder: 'https://.../kontext-lora.safetensors',
                      fullWidth: true,
                    },
                    {
                      kind: 'number' as const,
                      key: 'bflFinetuneStrength' as const,
                      label: tr('LoRA 强度 (lora_strength)', 'LoRA Strength'),
                      min: -1,
                      max: 3,
                      step: 0.1,
                      placeholder: '1.0',
                    },
                  ]
                : []),
              ...(isRepKontextDev ? [makeCompressionControl()] : []),
              makeDisableSafetyCheckerControl(),
            ]
          : [
              ...(ctx.protocol === 'fal'
                ? [
                    {
                      kind: 'number' as const,
                      key: 'guidanceScale' as const,
                      label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
                      min: 1,
                      max: 20,
                      step: 0.5,
                      placeholder: '3.5',
                    },
                  ]
                : []),
              makePromptUpsamplingControl(),
              makeSafetyToleranceControl(6),
            ]),
        ...(ctx.protocol === 'bfl' ? [makeSafetyIdentifierControl(true)] : []),
        ...(ctx.protocol === 'together' ? [makeDisableSafetyCheckerControl()] : []),
        makeSeedControl(),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: 'auto', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 14：BFL FLUX 1.1 Pro Ultra Finetuned（保留于 OpenAPI：无 raw、必填 finetune_id、锁定全局 api.bfl.ai）
// ============================================================================
export const flux11UltraFinetunedSpec: IsolatedModelSpec = {
  id: 'bfl:flux-1.1-ultra-finetuned',
  matches: ({ slug }) =>
    /flux[-_.]?(?:pro[-_.]?1\.1|1\.1[-_.]?pro)[-_.]?ultra[-_.]?finetuned$/i.test(slug),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'aspect-ratio',
      refSchema: 'image-prompt',
      maxRefs: 1,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowImagePromptStrength: true,
      allowUpsampling: true,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: 'when-no-ref',
      pureBase64Only: true,
      requireFinetuneId: true,
      deprecatedNotice: tr(
        '提示：/v1/flux-pro-1.1-ultra-finetuned 已被列入 2025-10-31 弃用清单（虽在 OpenAPI 保留），新项目建议迁移至 FLUX.2 Klein -finetuned 端点',
        'Note: /v1/flux-pro-1.1-ultra-finetuned was listed in the 2025-10-31 deprecation notice; migrate new workloads to FLUX.2 Klein -finetuned endpoints.',
      ),
    }),
  buildSchema: (ctx) => ({
    specId: 'bfl:flux-1.1-ultra-finetuned',
    adapted: true,
    familyLabel:
      ctx.protocol === 'replicate'
        ? 'FLUX 1.1 Pro Ultra Finetuned'
        : tr('FLUX 1.1 Ultra 微调 (历史保留)', 'FLUX 1.1 Ultra Finetuned (Legacy)'),
    sizeMode: 'ratio-only',
    ratios: FLUX_BASE_RATIOS,
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: ctx.protocol === 'replicate' ? getPngJpegFormats() : getStandardFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      ...makeFinetuneControls(ctx.protocol === 'replicate' ? '1.0' : '1.2'),
      ...(ctx.protocol === 'replicate'
        ? [
            {
              kind: 'boolean' as const,
              key: 'raw' as const,
              label: tr('Raw 真实摄影质感 (raw)', 'Raw Photographic Mode'),
              allowDefault: false,
              trueLabel: tr('开启 Raw 无滤镜', 'Raw On'),
              falseLabel: tr('标准美学', 'Standard'),
            },
          ]
        : []),
      {
        kind: 'number',
        key: 'imagePromptStrength',
        label: tr('混图引导强度 (image_prompt_strength, 0-1)', 'Image Prompt Strength (0-1)'),
        min: 0,
        max: 1,
        step: 0.05,
        placeholder: '0.1',
      },
      ...(ctx.protocol !== 'replicate' ? [makePromptUpsamplingControl()] : []),
      makeSafetyToleranceControl(6),
      makeSeedControl(),
      ...(ctx.protocol === 'bfl' ? [makeSafetyIdentifierControl(true)] : []),
    ],
    defaults: { ratio: '16:9', n: 1 },
  }),
}

// ============================================================================
// 独立协议 15：BFL FLUX 1.1 Pro Ultra（Raw 真实摄影质感 + 纯 Base64 image_prompt / image_prompt_strength）
// ============================================================================
export const flux11UltraSpec: IsolatedModelSpec = {
  id: 'bfl:flux-1.1-ultra',
  matches: ({ slug }) => slug.includes('flux') && slug.includes('ultra') && !slug.includes('finetuned'),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'aspect-ratio',
      refSchema: 'image-prompt',
      maxRefs: 1,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: true,
      allowImagePromptStrength: true,
      allowUpsampling: true,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: 'when-no-ref',
      pureBase64Only: true,
    }),
  buildSchema: (ctx) => ({
    specId: 'bfl:flux-1.1-ultra',
    adapted: true,
    familyLabel: 'FLUX 1.1 Pro Ultra',
    sizeMode: 'ratio-only',
    ratios: ctx.protocol === 'replicate' ? ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '9:21'] : FLUX_BASE_RATIOS,
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: ctx.protocol === 'replicate' ? getPngJpegFormats() : resolveFluxFormats(ctx),
    maxCount:
      ctx.protocol === 'bfl' || ctx.protocol === 'fireworks' || ctx.protocol === 'openrouter' || ctx.protocol === 'replicate'
        ? 1
        : 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'boolean',
        key: 'raw',
        label: tr('Raw 真实摄影质感 (raw)', 'Raw Photographic Mode'),
        allowDefault: false,
        trueLabel: tr('开启 Raw 无滤镜', 'Raw On'),
        falseLabel: tr('标准美学', 'Standard'),
      },
      {
        kind: 'number',
        key: 'imagePromptStrength',
        label: tr('混图引导强度 (image_prompt_strength, 0-1)', 'Image Prompt Strength (0-1)'),
        min: 0,
        max: 1,
        step: 0.05,
        placeholder: '0.1',
      },
      ...(ctx.protocol !== 'replicate' ? [makePromptUpsamplingControl()] : []),
      makeSafetyToleranceControl(6),
      ...(ctx.protocol === 'bfl' ? [makeSafetyIdentifierControl(true)] : []),
      makeSeedControl(),
      ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
    ],
    defaults: { ratio: '1:1', raw: false, n: 1 },
  }),
}

// ============================================================================
// 独立协议 16：BFL FLUX.1 Fill [pro] (`POST /v1/flux-pro-1.0-fill`, FluxProFillInputs)
// ============================================================================
export const flux1FillSpec: IsolatedModelSpec = {
  id: 'bfl:flux-1-fill',
  matches: ({ protocol, lower }) =>
    /(?:^|\/)flux-pro-1\.0-fill$/i.test(lower) ||
    (protocol === 'replicate' && /(?:^|\/)flux-(?:fill|canny|depth|redux)-(?:pro|dev|schnell)$/i.test(lower)),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'none',
      refSchema: 'image-and-mask',
      maxRefs: 2,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: true,
      stepsRange: [15, 50],
      allowGuidance: true,
      guidanceRange: [1.5, 100],
      requirePrompt: false,
      pureBase64Only: true,
    }),
  buildSchema: (ctx) => {
    const isReplicate = ctx.protocol === 'replicate'
    const lower = ctx.lower
    if (isReplicate) {
      const isRedux = /flux-redux-/i.test(lower)
      const isSchnell = /schnell/i.test(lower)
      const isDev = /-dev$/i.test(lower)
      const isFillPro = /flux-fill-pro$/i.test(lower)
      const isCannyOrDepth = /flux-(?:canny|depth)-/i.test(lower)
      if (isRedux) {
        return {
          specId: 'bfl:flux-1-fill',
          adapted: true,
          familyLabel: isSchnell
            ? tr('FLUX.1 Redux Schnell（纯图变体 · 无 prompt）', 'FLUX.1 Redux Schnell (No Prompt)')
            : tr('FLUX.1 Redux Dev（纯图变体 · 无 prompt）', 'FLUX.1 Redux Dev (No Prompt)'),
          sizeMode: 'ratio-only',
          ratios: ['1:1', '16:9', '21:9', '3:2', '2:3', '4:5', '5:4', '3:4', '4:3', '9:16', '9:21'],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: getStandardFormats(),
          maxCount: 4,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'number',
              key: 'steps',
              label: isSchnell ? tr('推理步数 (1-4)', 'Steps (1-4)') : tr('推理步数 (1-50)', 'Steps (1-50)'),
              min: 1,
              max: isSchnell ? 4 : 50,
              step: 1,
              placeholder: isSchnell ? '4' : '28',
            },
            ...(!isSchnell
              ? [
                  {
                    kind: 'number' as const,
                    key: 'guidanceScale' as const,
                    label: tr('引导系数 (guidance, 0-10)', 'Guidance (0-10)'),
                    min: 0,
                    max: 10,
                    step: 0.5,
                    placeholder: '3',
                  },
                ]
              : []),
            makeCompressionControl(),
            makeDisableSafetyCheckerControl(),
            makeSeedControl(),
          ],
          defaults: { ratio: '1:1', n: 1 },
        }
      }
      return {
        specId: 'bfl:flux-1-fill',
        adapted: true,
        familyLabel: isFillPro
          ? tr('FLUX.1 Fill Pro（局部重绘 / 一键扩图）', 'FLUX.1 Fill Pro (Inpaint / Outpaint)')
          : isCannyOrDepth
            ? isDev
              ? tr('FLUX.1 Control Dev（边缘/深度控制）', 'FLUX.1 Canny/Depth Dev')
              : tr('FLUX.1 Control Pro（BFL 原生已退役）', 'FLUX.1 Canny/Depth Pro (Upstream Retired)')
            : tr('FLUX.1 Fill Dev（开源重绘 + LoRA）', 'FLUX.1 Fill Dev'),
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: isDev ? getStandardFormats() : getPngJpegFormats(),
        maxCount: isDev ? 4 : 1,
        supportsImage26Extras: false,
        controls: [
          ...(isFillPro
            ? [
                {
                  kind: 'pills' as const,
                  key: 'bflExpandPadding' as const,
                  label: tr('一键扩图模式 (outpaint，非 None 时忽略 mask)', 'Outpaint Preset (ignores mask)'),
                  options: [
                    { value: '', label: 'None' },
                    { value: 'Zoom out 1.5x', label: 'Zoom out 1.5x' },
                    { value: 'Zoom out 2x', label: 'Zoom out 2x' },
                    { value: 'Make square', label: 'Make square' },
                    { value: 'Left outpaint', label: 'Left outpaint' },
                    { value: 'Right outpaint', label: 'Right outpaint' },
                    { value: 'Top outpaint', label: 'Top outpaint' },
                    { value: 'Bottom outpaint', label: 'Bottom outpaint' },
                  ],
                },
              ]
            : []),
          {
            kind: 'number',
            key: 'steps',
            label: isDev ? tr('推理步数 (1-50)', 'Steps (1-50)') : tr('推理步数 (15-50)', 'Steps (15-50)'),
            min: isDev ? 1 : 15,
            max: 50,
            step: 1,
            placeholder: isDev ? '28' : '50',
          },
          {
            kind: 'number',
            key: 'guidanceScale',
            label: tr('引导强度 (guidance)', 'Guidance'),
            min: isDev ? 0 : isCannyOrDepth ? 1 : 1.5,
            max: 100,
            step: 1,
            placeholder: isFillPro ? '60' : /depth-dev/i.test(lower) ? '10' : '30',
          },
          ...(!isDev ? [makePromptUpsamplingControl(), makeSafetyToleranceControl(6)] : [makeCompressionControl(), makeDisableSafetyCheckerControl()]),
          makeSeedControl(),
        ],
        defaults: { n: 1 },
      }
    }
    return {
      specId: 'bfl:flux-1-fill',
      adapted: true,
      familyLabel: tr('FLUX.1 Fill [pro] 重绘', 'FLUX.1 Fill [pro]'),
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
          key: 'steps',
          label: tr('推理步数 (15-50)', 'Steps (15-50)'),
          min: 15,
          max: 50,
          step: 1,
          placeholder: '50',
        },
        {
          kind: 'number',
          key: 'guidanceScale',
          label: tr('引导强度 (guidance, 1.5-100)', 'Guidance (1.5-100)'),
          min: 1.5,
          max: 100,
          step: 1,
          placeholder: '60',
        },
        makePromptUpsamplingControl(),
        makeSafetyToleranceControl(6),
        makeSeedControl(),
        makeSafetyIdentifierControl(true),
      ],
      defaults: { n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 17：BFL FLUX.1 Expand [pro] (`POST /v1/flux-pro-1.0-expand`, FluxProExpandInputs)
// ============================================================================
export const flux1ExpandSpec: IsolatedModelSpec = {
  id: 'bfl:flux-1-expand',
  matches: ({ lower }) => /(?:^|\/)flux-pro-1\.0-expand$/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'none',
      refSchema: 'image-only',
      maxRefs: 1,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: true,
      stepsRange: [15, 50],
      allowGuidance: true,
      guidanceRange: [1.5, 100],
      requirePrompt: false,
      pureBase64Only: true,
      allowExpandPadding: true,
    }),
  buildSchema: () => ({
    specId: 'bfl:flux-1-expand',
    adapted: true,
    familyLabel: tr('FLUX.1 Expand [pro] 四边扩图', 'FLUX.1 Expand [pro]'),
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
        kind: 'text',
        key: 'bflExpandPadding',
        label: tr('四边扩图像素 (上,右,下,左 或 top=256，0-2048)', 'Expand Padding (top,right,bottom,left, 0-2048)'),
        placeholder: tr('如 0,256,0,256 或 top=128,bottom=128', 'e.g. 0,256,0,256 or top=128,bottom=128'),
        fullWidth: true,
      },
      {
        kind: 'number',
        key: 'steps',
        label: tr('推理步数 (15-50)', 'Steps (15-50)'),
        min: 15,
        max: 50,
        step: 1,
        placeholder: '50',
      },
      {
        kind: 'number',
        key: 'guidanceScale',
        label: tr('引导强度 (guidance, 1.5-100)', 'Guidance (1.5-100)'),
        min: 1.5,
        max: 100,
        step: 1,
        placeholder: '60',
      },
      makePromptUpsamplingControl(),
      makeSafetyToleranceControl(6),
      makeSeedControl(),
      makeSafetyIdentifierControl(true),
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 18：FLUX.1 Dev / Schnell（32px 倍数宽高 + 纯 Base64 image_prompt；Schnell 隐藏 CFG）
// ============================================================================
export const flux1DevSchnellSpec: IsolatedModelSpec = {
  id: 'bfl:flux-1-dev-schnell',
  matches: ({ protocol, lower }) =>
    lower.includes('flux') &&
    !lower.includes('kontext') &&
    !/flux[-_.]?[23]/i.test(lower) &&
    !/(?:flux-tools|juggernaut|-fill|-expand|-canny|-depth|redux|pulid|controlnet|inpaint)/i.test(lower) &&
    (protocol === 'replicate' || !lower.includes('lora')) &&
    /(?:^|[-_./])(?:dev|schnell)(?=$|[-_./:@])/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux1-pixels-32',
      refSchema: 'image-prompt',
      maxRefs: 1,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: true,
      stepsRange: [1, 50],
      allowGuidance: !ctx.model.toLowerCase().includes('schnell'),
      guidanceRange: [1.5, 5],
      requirePrompt: 'when-no-ref',
      pureBase64Only: true,
    }),
  buildSchema: (ctx) => {
    const isSchnell = ctx.slug.includes('schnell')
    const isNativeBfl = ctx.protocol === 'bfl'
    const isReplicate = ctx.protocol === 'replicate'
    const isRepLora = isReplicate && /lora/i.test(ctx.slug)
    return {
      specId: 'bfl:flux-1-dev-schnell',
      adapted: true,
      familyLabel: isSchnell
        ? isRepLora
          ? 'FLUX.1 Schnell LoRA'
          : 'FLUX.1 Schnell'
        : isReplicate && /krea/i.test(ctx.slug)
          ? 'FLUX.1 Krea Dev'
          : isRepLora
            ? 'FLUX.1 Dev LoRA'
            : 'FLUX.1 Dev',
      sizeMode: 'ratio-only',
      ratios: isReplicate
        ? ['1:1', '16:9', '21:9', '3:2', '2:3', '4:5', '5:4', '3:4', '4:3', '9:16', '9:21']
        : FLUX_BASE_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: resolveFluxFormats(ctx),
      maxCount:
        isNativeBfl || ctx.protocol === 'fireworks' || ctx.protocol === 'openrouter' ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'number',
          key: 'steps',
          label: isSchnell
            ? isReplicate
              ? tr('推理步数 (1-4)', 'Steps (1-4)')
              : tr('推理步数 (1-12)', 'Steps (1-12)')
            : tr('推理步数 (1-50)', 'Steps (1-50)'),
          min: 1,
          max: isSchnell ? (isReplicate ? 4 : 12) : 50,
          step: 1,
          placeholder: isSchnell ? '4' : '28',
        },
        ...(!isSchnell
          ? [
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: isNativeBfl
                  ? tr('CFG 引导强度 (1.5-5.0)', 'Guidance Scale (1.5-5.0)')
                  : isReplicate
                    ? tr('引导系数 (guidance, 0-10)', 'Guidance (0-10)')
                    : tr('CFG 引导强度 (guidance)', 'Guidance Scale (CFG)'),
                min: isNativeBfl ? 1.5 : isReplicate ? 0 : 1,
                max: isNativeBfl ? 5 : isReplicate ? 10 : 20,
                step: 0.5,
                placeholder: isNativeBfl ? '3.0' : isReplicate && /krea/i.test(ctx.slug) ? '4.5' : '3.5',
              },
              ...(isReplicate
                ? [
                    {
                      kind: 'number' as const,
                      key: 'strength' as const,
                      label: tr('图生图重绘强度 (prompt_strength, 0-1)', 'Img2Img Strength (0-1)'),
                      min: 0,
                      max: 1,
                      step: 0.05,
                      placeholder: '0.8',
                    },
                  ]
                : []),
            ]
          : []),
        ...(isRepLora
          ? [
              {
                kind: 'text' as const,
                key: 'bflFinetuneId' as const,
                label: tr('LoRA 权重 URL (lora_weights)', 'LoRA Weights URL'),
                placeholder: 'https://.../my-lora.safetensors',
                fullWidth: true,
              },
              {
                kind: 'number' as const,
                key: 'bflFinetuneStrength' as const,
                label: tr('LoRA 强度 (lora_scale, -1 至 3；go_fast 开启自动 1.5x)', 'LoRA Scale (-1 to 3)'),
                min: -1,
                max: 3,
                step: 0.1,
                placeholder: '1.0',
              },
            ]
          : []),
        ...(isNativeBfl
          ? [
              makePromptUpsamplingControl(),
              makeSafetyToleranceControl(6),
              makeCustomPixelSizeControl(
                '1024x768',
                tr('自由像素尺寸 (WxH，256–1440 的 32 倍数)', 'Custom Pixel Size (256–1440, 32px multiple)'),
              ),
              makeSafetyIdentifierControl(true),
            ]
          : []),
        ...(isReplicate ? [makeCompressionControl()] : []),
        ...(ctx.protocol === 'together' || ctx.protocol === 'fal' || isReplicate
          ? [makeDisableSafetyCheckerControl()]
          : []),
        makeSeedControl(),
        ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
      ],
      defaults: { ratio: '1:1', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 19：BFL FLUX 1.1 Pro 标准版（32px 倍数宽高 + 纯 Base64 image_prompt；不劫持 flux-tools/fill/expand）
// ============================================================================
export const fluxProStandardSpec: IsolatedModelSpec = {
  id: 'bfl:flux-pro',
  matches: ({ lower }) =>
    lower.includes('flux') &&
    !/flux[-_.]?[23]/i.test(lower) &&
    !/(?:kontext|ultra|flux-tools|juggernaut|-fill|-expand|-canny|-depth|redux|pulid|controlnet|lora|inpaint|finetuned)/i.test(
      lower,
    ) &&
    /(?:flux[-_.]?1(?:[-_.]1)?[-_./]?pro|flux[-_.]?pro(?:[-_./]v?1(?:[-_.]1)?)?(?=$|[-_./:@]))/i.test(lower),
  nativeProtocols: ['bfl'],
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedBfl(ctx, {
      sizing: 'flux1-pixels-32',
      refSchema: 'image-prompt',
      maxRefs: 1,
      maxSafetyTolerance: 6,
      allowOutputFormat: true,
      allowSeed: true,
      allowRaw: false,
      allowUpsampling: true,
      allowSteps: false,
      allowGuidance: false,
      requirePrompt: 'when-no-ref',
      pureBase64Only: true,
    }),
  buildSchema: (ctx) => ({
    specId: 'bfl:flux-pro',
    adapted: true,
    familyLabel: tr('FLUX 1.1 Pro', 'FLUX 1.1 Pro'),
    sizeMode: 'ratio-only',
    ratios:
      ctx.protocol === 'replicate'
        ? ['1:1', '16:9', '3:2', '2:3', '4:5', '5:4', '9:16', '3:4', '4:3']
        : FLUX_BASE_RATIOS,
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: resolveFluxFormats(ctx),
    maxCount:
      ctx.protocol === 'bfl' || ctx.protocol === 'fireworks' || ctx.protocol === 'openrouter' || ctx.protocol === 'replicate'
        ? 1
        : 4,
    supportsImage26Extras: false,
    controls: [
      makePromptUpsamplingControl(),
      makeSafetyToleranceControl(6),
      ...(ctx.protocol === 'bfl' || ctx.protocol === 'replicate'
        ? [
            makeCustomPixelSizeControl(
              '1024x768',
              tr('自由像素尺寸 (WxH，256–1440 的 32 倍数)', 'Custom Pixel Size (256–1440, 32px multiple)'),
            ),
          ]
        : []),
      ...(ctx.protocol === 'bfl' ? [makeSafetyIdentifierControl(true)] : []),
      ...(ctx.protocol === 'replicate' ? [makeCompressionControl()] : []),
      ...(ctx.protocol === 'together' ? [makeDisableSafetyCheckerControl()] : []),
      makeSeedControl(),
      ...(needsRelayResponseFormat(ctx) ? [makeResponseFormatControl()] : []),
    ],
    defaults: { ratio: '1:1', n: 1 },
  }),
}

