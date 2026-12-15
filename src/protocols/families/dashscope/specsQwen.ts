import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { DashScopeParams } from '../../params'
import {
  getPngJpegFormats,
  getStandardFormats,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeResponseFormatControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
} from '../../shared'
import { REGION_BJ_SG } from './helpers'

export const zImageTurboSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:z-image-turbo',
  priority: 95,
  matches: ({ slug }) => /z[-_.]image/i.test(slug),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) =>
    (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: false,
      allowRefImages: false,
      allowPromptExtend: true,
      allowWatermark: false,
      omitCountParam: true,
      allowThinkingMode: false,
      allowSequential: false,
      allowNegativePrompt: false,
      allowAsyncMode: false,
      supportedRegions: REGION_BJ_SG,
      maxPromptChars: 800,
      pixelAreaBounds: { min: 512 * 512, max: 2048 * 2048 },
      maxCount: 1,
    }),
  buildSchema: ({ protocol, lower }) => {
    const isFal = protocol === 'fal'
    const isFalBase = isFal && /\/base(?:\/|$)/i.test(lower)
    const isReplicate = protocol === 'replicate'
    if (isReplicate) {
      const isBase = /\/z-image$/i.test(lower)
      const isImg2Img = /img2img/i.test(lower)
      const isInpaint = /inpaint/i.test(lower)
      const isControlnet = /controlnet/i.test(lower)
      const isLora = /-lora$/i.test(lower)
      const isOfficialTurbo = /\/z-image-turbo$/i.test(lower)
      return {
        specId: 'dashscope:z-image-turbo',
        adapted: true,
        familyLabel: isOfficialTurbo
          ? 'PrunaAI Z-Image Turbo (Replicate)'
          : tr(
              `PrunaAI ${lower.split('/').pop() || 'z-image'}（版本锁定 is_official: false）`,
              `PrunaAI ${lower.split('/').pop() || 'z-image'} (Versioned)`,
            ),
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          ...(!isImg2Img
            ? [
                makeCustomPixelSizeControl(
                  '1024x1024',
                  tr('输出像素尺寸 (width×height，64–2048)', 'Output Size (64–2048)'),
                ),
              ]
            : [
                {
                  kind: 'number' as const,
                  key: 'strength' as const,
                  label: tr('图生图重绘强度 (strength, 0-1)', 'Img2Img Strength (0-1)'),
                  min: 0,
                  max: 1,
                  step: 0.05,
                  placeholder: '0.75',
                },
              ]),
          {
            kind: 'number',
            key: 'steps',
            label: tr('推理步数 (num_inference_steps, 1-50)', 'Steps (1-50)'),
            min: 1,
            max: 50,
            step: 1,
            placeholder: isBase ? '28' : '8',
          },
          {
            kind: 'number',
            key: 'guidanceScale',
            label: isBase
              ? tr('CFG 引导强度 (guidance_scale，推荐 3–5)', 'Guidance Scale (3–5)')
              : tr('CFG 引导强度 (guidance_scale，Turbo 保持 0)', 'Guidance Scale (keep 0 for Turbo)'),
            min: 0,
            max: 20,
            step: 0.5,
            placeholder: isBase ? '4.0' : '0',
          },
          ...(isLora || isImg2Img || isInpaint || isControlnet
            ? [
                {
                  kind: 'text' as const,
                  key: 'bflFinetuneId' as const,
                  label: tr('LoRA 权重 URL (lora_weights)', 'LoRA Weights URL'),
                  placeholder: 'https://.../z-image-lora.safetensors',
                  fullWidth: true,
                },
                {
                  kind: 'number' as const,
                  key: 'bflFinetuneStrength' as const,
                  label: tr('LoRA 权重强度 (lora_scales)', 'LoRA Scale'),
                  min: -1,
                  max: 3,
                  step: 0.1,
                  placeholder: '1.0',
                },
              ]
            : []),
          makeCompressionControl(),
          makeSeedControl(),
          ...(isBase ? [makeNegativePromptControl()] : []),
        ],
        defaults: { ...(isImg2Img ? {} : { size: '1024x1024' }), n: 1 },
      }
    }
    return {
      specId: 'dashscope:z-image-turbo',
      adapted: true,
      familyLabel: isFalBase
        ? 'Z-Image Base (fal)'
        : tr('阿里百炼 Z-Image Turbo（亚秒生图）', 'Z-Image Turbo (Sub-second)'),
      sizeMode: protocol === 'dashscope' ? 'fixed-sizes' : 'ratio-only',
      ratios: protocol === 'dashscope' ? [] : ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
      resolutions: [],
      fixedSizes:
        protocol === 'dashscope'
          ? [
              { value: '1024x1536', label: '2:3 默认 (1024×1536)' },
              { value: '1024x1024', label: '1:1 1024 (1024×1024)' },
              { value: '1280x1280', label: '1:1 1280 (1280×1280)' },
              { value: '1536x1536', label: '1:1 1536 (1536×1536)' },
              { value: '1536x1024', label: '3:2 (1536×1024)' },
              { value: '1280x720', label: '16:9 1024档 (1280×720)' },
              { value: '720x1280', label: '9:16 1024档 (720×1280)' },
              { value: '1536x864', label: '16:9 1280档 (1536×864)' },
              { value: '864x1536', label: '9:16 1280档 (864×1536)' },
              { value: '2048x1152', label: '16:9 1536档 (2048×1152)' },
              { value: '1152x2048', label: '9:16 1536档 (1152×2048)' },
              { value: '1472x1104', label: '4:3 (1472×1104)' },
              { value: '1104x1472', label: '3:4 (1104×1472)' },
              { value: '1344x576', label: '21:9 (1344×576)' },
              { value: '576x1344', label: '9:21 (576×1344)' },
            ]
          : [],
      qualities: [],
      formats: isFal ? getStandardFormats() : [],
      maxCount: isFal ? 4 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isFal
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: isFalBase
                  ? tr('推理步数 (1-50)', 'Steps (1-50)')
                  : tr('推理步数 (1-8，超 8 必报 422)', 'Steps (1-8, >8 fails 422)'),
                min: 1,
                max: isFalBase ? 50 : 8,
                step: 1,
                placeholder: isFalBase ? '28' : '8',
              },
              ...(isFalBase
                ? [
                    {
                      kind: 'number' as const,
                      key: 'guidanceScale' as const,
                      label: tr('CFG 引导强度 (1-20)', 'Guidance Scale (1-20)'),
                      min: 1,
                      max: 20,
                      step: 0.5,
                      placeholder: '4.0',
                    },
                    makeNegativePromptControl(),
                  ]
                : [
                    {
                      kind: 'boolean' as const,
                      key: 'promptExtend' as const,
                      label: tr('提示词自动扩写 (enable_prompt_expansion)', 'Prompt Expansion'),
                      allowDefault: true,
                      trueLabel: tr('开启', 'On'),
                      falseLabel: tr('关闭', 'Off'),
                    },
                  ]),
              makeCustomPixelSizeControl('1024x768'),
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(protocol === 'dashscope'
          ? [
              {
                kind: 'boolean' as const,
                key: 'promptExtend' as const,
                label: tr('智能改写与思考 (prompt_extend，默认关)', 'Prompt Extend (Default Off)'),
                allowDefault: true,
                trueLabel: tr('开启改写+思考', 'On (+Thinking)'),
                falseLabel: tr('关闭 (极速低价)', 'Off (Fast)'),
              },
              makeCustomPixelSizeControl('1024x1536', tr('自定义像素尺寸 (总像素 512²–2048²)', 'Custom Size (512²–2048² px)')),
            ]
          : []),
        makeSeedControl(),
      ],
      defaults: { ...(protocol === 'dashscope' ? { size: '1024x1536', promptExtend: false } : { ratio: '1:1' }),
        n: 1,
      },
    }
  },
}


export const qwenMtImageSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:qwen-mt-image',
  priority: 95,
  matches: ({ slug }) => /^qwen[-_.]mt[-_.]image/i.test(slug),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => (await import('./qwenExec')).executeQwenMtImage(ctx),
  summarize: (_s, params) => {
    const parts: string[] = []
    if (params.dashscopeAsync === true) parts.push(tr('异步', 'Async'))
    if (params.mtSourceLang || params.mtTargetLang) {
      parts.push(`${params.mtSourceLang || 'auto'}→${params.mtTargetLang || 'en'}`)
    }
    return parts
  },
  buildSchema: ({ slug }) => {
    const isV2 = /2[-_.]0/i.test(slug)
    return {
      specId: 'dashscope:qwen-mt-image',
      adapted: true,
      familyLabel: isV2
        ? tr('千问图像翻译 2.0（55 语种同步/异步）', 'Qwen-MT-Image 2.0 (55 langs)')
        : tr('千问图像翻译 1.0（已进入退市期）', 'Qwen-MT-Image 1.0 (Sunsetting)'),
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
          kind: 'text',
          key: 'mtImageUrl',
          label: tr('待翻译图片公网 URL（不支持 Base64，禁含中文）', 'Image URL (http(s):// or oss://, no Base64)'),
          placeholder: 'https://example.com/poster.png',
          fullWidth: true,
        },
        {
          kind: 'text',
          key: 'mtSourceLang',
          label: tr('源语种 (source_lang，支持 auto / zh / zh-tw / en / ja …)', 'Source Language (source_lang)'),
          placeholder: 'auto',
        },
        {
          kind: 'text',
          key: 'mtTargetLang',
          label: tr('目标语种 (target_lang，禁填 auto)', 'Target Language (target_lang, no auto)'),
          placeholder: 'en',
        },
        {
          kind: 'boolean',
          key: 'mtImageSegment',
          label: tr('跳过前景主体文字 (ext.config.imageSegment)', 'Skip Foreground Subject Text (imageSegment)'),
          allowDefault: true,
          trueLabel: tr('跳过主体文字', 'Skip Subject'),
          falseLabel: tr('翻译全图', 'Full Image'),
        },
        ...(isV2
          ? [
              {
                kind: 'boolean' as const,
                key: 'dashscopeAsync' as const,
                label: tr('调用模式 (qwen-mt-image-2.0 支持同步直返/异步)', 'Execution Mode (Sync / Async)'),
                allowDefault: true,
                falseLabel: tr('同步直返 (默认)', 'Sync (Default)'),
                trueLabel: tr('异步轮询', 'Async Task'),
              },
            ]
          : []),
      ],
      defaults: { mtSourceLang: 'auto',
        mtTargetLang: 'en',
        mtImageSegment: false,
        dashscopeAsync: false,
      },
    }
  },
}

// ============================================================================
// 独立协议 3：阿里百炼 Qwen Image Edit（06 §6.3.2：2026-10-10 已 EoS，保留存量中转兼容）
// ============================================================================
export const qwenImageEditSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:qwen-image-edit',
  priority: 85,
  matches: ({ slug }) =>
    (slug.includes('qwen-image') && slug.includes('edit')) || /qwen-edit-multiangle/i.test(slug),
  nativeProtocols: ['dashscope'],
  executeNative: async (ctx) => {
    const isMulti = /edit-(?:plus|max)/i.test(ctx.model)
    return (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: true,
      allowRefImages: true,
      maxRefs: 3,
      allowPromptExtend: true,
      allowThinkingMode: false,
      allowSequential: false,
      allowNegativePrompt: true,
      allowAsyncMode: false,
      maxCount: isMulti ? 6 : 1,
    })
  },
  buildSchema: ({ protocol, lower, slug }) => {
    if (protocol === 'fal') {
      const isQwen3Edit = /alibaba\/qwen-image-3\/edit/i.test(lower)
      const isEdit2511 = /qwen-image-edit-2511/i.test(lower)
      const isSingleI2iOrInpaint = /qwen-image-edit\/(?:image-to-image|inpaint)/i.test(lower)
      return {
        specId: 'dashscope:qwen-image-edit',
        adapted: true,
        familyLabel: isQwen3Edit
          ? 'Alibaba Qwen Image 3 Edit (fal)'
          : isEdit2511
            ? 'Qwen Image Edit 2511 (fal)'
            : 'Qwen Image Edit (fal)',
        sizeMode: 'ratio-only',
        ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: isQwen3Edit || isEdit2511 ? getStandardFormats() : getPngJpegFormats(),
        maxCount: isQwen3Edit ? 6 : 4,
        supportsImage26Extras: false,
        controls: [
          ...(isQwen3Edit
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('自动提示词重写 (enable_prompt_expansion)', 'Prompt Expansion'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : [
                {
                  kind: 'number' as const,
                  key: 'steps' as const,
                  label: tr('推理步数 (num_inference_steps)', 'Steps'),
                  min: 1,
                  max: 50,
                  step: 1,
                  placeholder: isEdit2511 ? '28' : '30',
                },
                {
                  kind: 'number' as const,
                  key: 'guidanceScale' as const,
                  label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
                  min: 1,
                  max: 20,
                  step: 0.5,
                  placeholder: isEdit2511 ? '4.5' : '4.0',
                },
                ...(isSingleI2iOrInpaint
                  ? [
                      {
                        kind: 'number' as const,
                        key: 'strength' as const,
                        label: tr('重绘强度 (strength, 0-1)', 'Strength (0-1)'),
                        min: 0.01,
                        max: 1,
                        step: 0.05,
                        placeholder: '0.94',
                      },
                    ]
                  : []),
              ]),
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: 'auto', n: 1 },
      }
    }
    if (protocol === 'replicate') {
      const isMultiangle = /multiangle/i.test(lower)
      const isPlusOr2511 = /edit-(?:plus|2511)/i.test(lower)
      const hasLora = /2511|plus-lora|multiangle/i.test(lower)
      return {
        specId: 'dashscope:qwen-image-edit',
        adapted: true,
        familyLabel: isMultiangle
          ? 'Qwen Edit Multiangle (Replicate)'
          : /edit-2511/i.test(lower)
            ? 'Qwen Image Edit 2511 (Replicate)'
            : isPlusOr2511
              ? 'Qwen Image Edit Plus (Replicate)'
              : 'Qwen Image Edit (Replicate)',
        sizeMode: isPlusOr2511 || isMultiangle ? 'ratio-only' : 'none',
        ratios: isPlusOr2511 || isMultiangle ? ['auto', '1:1', '16:9', '9:16', '4:3', '3:4'] : [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          ...(isMultiangle
            ? [
                {
                  kind: 'number' as const,
                  key: 'steps' as const,
                  label: tr('推理步数 (num_inference_steps, 1-40)', 'Steps (1-40)'),
                  min: 1,
                  max: 40,
                  step: 1,
                  placeholder: '4',
                },
                {
                  kind: 'number' as const,
                  key: 'guidanceScale' as const,
                  label: tr('引导系数 (true_guidance_scale)', 'True Guidance Scale'),
                  min: 0,
                  max: 20,
                  step: 0.5,
                  placeholder: '1.0',
                },
              ]
            : []),
          ...(hasLora
            ? [
                {
                  kind: 'text' as const,
                  key: 'bflFinetuneId' as const,
                  label: tr('LoRA 权重 (.safetensors 直链或 HF slug，禁 .zip/.tar)', 'LoRA Weights (.safetensors / HF slug)'),
                  placeholder: 'https://.../edit-lora.safetensors',
                  fullWidth: true,
                },
                {
                  kind: 'number' as const,
                  key: 'bflFinetuneStrength' as const,
                  label: tr('LoRA 强度 (lora_scale, 0-4)', 'LoRA Scale (0-4)'),
                  min: 0,
                  max: 4,
                  step: 0.1,
                  placeholder: '1.0',
                },
              ]
            : []),
          makeCompressionControl(),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
        ],
        defaults: { ...(isPlusOr2511 || isMultiangle ? { ratio: 'auto' } : {}), n: 1 },
      }
    }
    const isMulti = /edit-(?:plus|max)/i.test(slug)
    return {
      specId: 'dashscope:qwen-image-edit',
      adapted: true,
      familyLabel: tr('阿里百炼 Qwen Image Edit (已于 2026-10-10 停服)', 'Qwen Image Edit (EoS 2026-10-10)'),
      sizeMode: 'none',
      ratios: [],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: isMulti ? 6 : 1,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('智能改写 (prompt_extend)', 'Prompt Extend'),
          allowDefault: true,
          trueLabel: tr('开启', 'On'),
          falseLabel: tr('关闭', 'Off'),
        },
        makeWatermarkControl(),
        makeSeedControl(),
        makeNegativePromptControl(),
      ],
      defaults: { watermark: false },
    }
  },
}

// ============================================================================
// 独立协议 4：阿里百炼 Qwen Image 3.0 / 2.1 / 2.0（06 §6.3.1）
// ============================================================================
export const qwenImageSpec: IsolatedModelSpec<DashScopeParams> = {
  id: 'dashscope:qwen-image',
  priority: 40,
  matches: ({ slug }) => slug.includes('qwen-image') && !slug.includes('edit'),
  nativeProtocols: ['dashscope'],
  sanitizePatch: (_s, current, patch) => {
    const next = { ...current, ...patch }
    const out: Partial<GenerationParams> = { ...patch }
    if (patch.dashscopeAsync === true && next.responseFormat === 'b64_json') {
      out.responseFormat = ''
    } else if (patch.responseFormat === 'b64_json' && next.dashscopeAsync === true) {
      out.dashscopeAsync = false
    }
    if (patch.promptExtend === false) {
      if (next.enableThinking != null) out.enableThinking = null
      if (next.promptExtendMode) out.promptExtendMode = ''
    }
    return out
  },
  summarize: (_s, params) => {
    const parts: string[] = []
    if (params.promptExtendMode) parts.push(`Ext:${params.promptExtendMode}`)
    if (params.enableThinking === true) parts.push(tr('深思', 'Think'))
    if (params.dashscopeAsync === true) parts.push(tr('异步', 'Async'))
    return parts
  },
  executeNative: async (ctx) => {
    const clean = ctx.model.trim().toLowerCase().replace(/^[^/]+\//, '')
    const is30 = /^qwen-image[-_.]?3/i.test(clean)
    const is21 = /^qwen-image[-_.]?2[-_.]1/i.test(clean)
    const is20 = /^qwen-image[-_.]?2[-_.]0/i.test(clean)
    const isLegacy1x = !is30 && !is21 && !is20
    return (await import('./common')).executeIsolatedDashScope(ctx, {
      requireRefImages: false,
      allowRefImages: !isLegacy1x,
      maxRefs: is21 ? 10 : isLegacy1x ? 0 : 3,
      allowPromptExtend: true,
      allowPromptExtendMode: is30 || is21,
      allowEnableThinking: is30 || is21,
      allowResponseFormat: is30 || is21,
      allowThinkingMode: false,
      allowSequential: false,
      allowNegativePrompt: !is21,
      allowAsyncMode: is30 || is21,
      supportedRegions: is20 ? REGION_BJ_SG : undefined,
      maxRefBytes: 10 * 1024 * 1024,
      maxNegativePromptChars: is20 ? 500 : undefined,
      pixelAreaBounds: isLegacy1x
        ? undefined
        : {
            min: 512 * 512,
            max: 2048 * 2048,
            ...(is30 || is21 ? { minRatio: 1 / 8, maxRatio: 8 } : {}),
          },
      maxCount: isLegacy1x ? 1 : 6,
    })
  },
  buildSchema: ({ protocol, lower, slug }) => {
    if (protocol === 'fal') {
      const isLayered = /qwen-image-layered/i.test(lower)
      const isQwen3 = /alibaba\/qwen-image-3/i.test(lower)
      const is2512 = /qwen-image-2512/i.test(lower)
      if (isLayered) {
        return {
          specId: 'dashscope:qwen-image',
          adapted: true,
          familyLabel: tr('Qwen Image Layered RGBA 分层 (fal)', 'Qwen Image Layered (fal)'),
          sizeMode: 'none',
          ratios: [],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: [
            { value: '', label: tr('默认 (PNG)', 'Default (PNG)') },
            { value: 'png', label: 'PNG' },
            { value: 'webp', label: 'WebP' },
          ],
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'number',
              key: 'maxImages',
              label: tr('拆解层数 (num_layers, 1-10)', 'Layer Count (num_layers, 1-10)'),
              min: 1,
              max: 10,
              step: 1,
              placeholder: '4',
            },
            {
              kind: 'number',
              key: 'steps',
              label: tr('推理步数 (num_inference_steps)', 'Steps'),
              min: 1,
              max: 50,
              step: 1,
              placeholder: '28',
            },
            {
              kind: 'number',
              key: 'guidanceScale',
              label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
              min: 1,
              max: 20,
              step: 0.5,
              placeholder: '5.0',
            },
            makeDisableSafetyCheckerControl(),
            makeSeedControl(),
            makeNegativePromptControl(),
          ],
          defaults: { n: 1 },
        }
      }
      return {
        specId: 'dashscope:qwen-image',
        adapted: true,
        familyLabel: isQwen3 ? 'Alibaba Qwen Image 3 (fal)' : is2512 ? 'Qwen Image 2512 (fal)' : 'Qwen Image (fal)',
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: isQwen3 || is2512 ? getStandardFormats() : getPngJpegFormats(),
        maxCount: isQwen3 ? 6 : 4,
        supportsImage26Extras: false,
        controls: [
          ...(isQwen3
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('自动提示词重写 (enable_prompt_expansion)', 'Prompt Expansion'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : [
                {
                  kind: 'number' as const,
                  key: 'steps' as const,
                  label: tr('推理步数 (num_inference_steps)', 'Steps'),
                  min: 1,
                  max: 50,
                  step: 1,
                  placeholder: is2512 ? '28' : '30',
                },
                {
                  kind: 'number' as const,
                  key: 'guidanceScale' as const,
                  label: tr('CFG 引导强度 (guidance_scale)', 'Guidance Scale'),
                  min: 1,
                  max: 20,
                  step: 0.5,
                  placeholder: is2512 ? '4.0' : '2.5',
                },
              ]),
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: '1:1', n: 1 },
      }
    }
    if (protocol === 'replicate') {
      const isLayered = /qwen-image-layered/i.test(lower)
      const is21Lora = /qwen-image-2\.1-lora/i.test(lower)
      const isGen23 = /qwen-image-(?:2(?:-pro)?|3(?:-pro)?)$/i.test(lower.split(':')[0])
      const is2512 = /qwen-image-2512/i.test(lower)
      if (isLayered) {
        return {
          specId: 'dashscope:qwen-image',
          adapted: true,
          familyLabel: tr('Qwen Image Layered 图层拆解 (2–8 层 · Replicate)', 'Qwen Image Layered (2–8 Layers · Replicate)'),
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
              key: 'maxImages',
              label: tr('拆解层数 (num_layers, 2-8，默认 4)', 'Layer Count (num_layers, 2-8)'),
              min: 2,
              max: 8,
              step: 1,
              placeholder: '4',
            },
            makeCompressionControl(),
            makeDisableSafetyCheckerControl(),
            makeSeedControl(),
          ],
          defaults: { n: 1 },
        }
      }
      if (isGen23) {
        return {
          specId: 'dashscope:qwen-image',
          adapted: true,
          familyLabel: /qwen-image-3-pro/i.test(lower)
            ? 'Alibaba Qwen Image 3 Pro (Replicate)'
            : /qwen-image-3/i.test(lower)
              ? 'Alibaba Qwen Image 3 (Replicate)'
              : /qwen-image-2-pro/i.test(lower)
                ? 'Qwen Image 2 Pro (Replicate)'
                : 'Qwen Image 2 (Replicate)',
          sizeMode: 'ratio-only',
          ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2'],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: [],
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'boolean',
              key: 'promptExtend',
              label: tr('自动提示词扩展 (enable_prompt_expansion)', 'Prompt Expansion'),
              allowDefault: true,
              trueLabel: tr('开启', 'On'),
              falseLabel: tr('关闭', 'Off'),
            },
            makeSeedControl(),
            makeNegativePromptControl(),
          ],
          defaults: { ratio: '1:1', n: 1 },
        }
      }
      if (is21Lora) {
        return {
          specId: 'dashscope:qwen-image',
          adapted: true,
          familyLabel: tr('Qwen Image 2.1 LoRA（版本锁定 · 多图参考）', 'Qwen Image 2.1 LoRA (Versioned)'),
          sizeMode: 'ratio-only',
          ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: [
            { value: '', label: tr('默认 (PNG)', 'Default (PNG)') },
            { value: 'png', label: 'PNG' },
            { value: 'webp', label: 'WebP' },
          ],
          maxCount: 4,
          supportsImage26Extras: false,
          controls: [
            makeCustomPixelSizeControl('1024x1024', tr('自定义像素 (32 倍数)', 'Custom Size (32px multiple)')),
            {
              kind: 'number',
              key: 'steps',
              label: tr('推理步数 (num_inference_steps, 1-100)', 'Steps (1-100)'),
              min: 1,
              max: 100,
              step: 1,
              placeholder: '40',
            },
            {
              kind: 'number',
              key: 'guidanceScale',
              label: tr('True CFG (guidance_scale, 1-10；>1 时负向词生效)', 'Guidance Scale (1-10, >1 for negative prompt)'),
              min: 1,
              max: 10,
              step: 0.5,
              placeholder: '1',
            },
            {
              kind: 'text',
              key: 'bflFinetuneId',
              label: tr('LoRA 权重直链 (lora)', 'LoRA URL (lora)'),
              placeholder: 'https://.../qwen21-lora.safetensors',
              fullWidth: true,
            },
            {
              kind: 'number',
              key: 'bflFinetuneStrength',
              label: tr('LoRA 权重强度 (lora_scale, -3 至 3)', 'LoRA Scale (-3 to 3)'),
              min: -3,
              max: 3,
              step: 0.1,
              placeholder: '1',
            },
            makeCompressionControl(),
            makeSeedControl(),
            makeNegativePromptControl(),
          ],
          defaults: { ratio: '1:1', n: 1 },
        }
      }
      return {
        specId: 'dashscope:qwen-image',
        adapted: true,
        familyLabel: is2512 ? 'Qwen Image 2512 (Replicate)' : 'Qwen Image (Replicate)',
        sizeMode: 'ratio-only',
        ratios: ['16:9', '1:1', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          ...(is2512 ? [makeCustomPixelSizeControl('1024x1024', tr('自定义像素 (256–2048，16 倍数)', 'Custom Size (256–2048, 16px)'))] : []),
          {
            kind: 'number',
            key: 'steps',
            label: is2512 ? tr('推理步数 (20-50)', 'Steps (20-50)') : tr('推理步数 (1-50)', 'Steps (1-50)'),
            min: is2512 ? 20 : 1,
            max: 50,
            step: 1,
            placeholder: is2512 ? '40' : '30',
          },
          {
            kind: 'number',
            key: 'guidanceScale',
            label: tr('引导系数 (guidance, 0-10)', 'Guidance (0-10)'),
            min: 0,
            max: 10,
            step: 0.5,
            placeholder: is2512 ? '4' : '3',
          },
          {
            kind: 'number',
            key: 'strength',
            label: tr('图生图重绘强度 (strength, 0-1)', 'Img2Img Strength (0-1)'),
            min: 0,
            max: 1,
            step: 0.05,
            placeholder: is2512 ? '0.8' : '0.9',
          },
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr('自动扩展提示词 (enhance_prompt)', 'Enhance Prompt'),
            allowDefault: true,
            trueLabel: tr('开启', 'On'),
            falseLabel: tr('关闭', 'Off'),
          },
          makeCompressionControl(),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
          makeNegativePromptControl(),
        ],
        defaults: { ratio: '16:9', n: 1 },
      }
    }
    if (protocol === 'openrouter') {
      return {
        specId: 'dashscope:qwen-image',
        adapted: true,
        familyLabel: 'Qwen Image 3 (OpenRouter)',
        sizeMode: 'ratio-res',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '2:1', '1:2', '4:1', '1:4'],
        resolutions: ['1k', '2k'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 6,
        supportsImage26Extras: false,
        controls: [makeCustomPixelSizeControl('1024x1024'), makeSeedControl()],
        defaults: { ratio: '1:1', resolution: '1k', n: 1 },
      }
    }
    const is30 = /qwen-image[-_.]?3/i.test(slug)
    const is21 = /qwen-image[-_.]?2[-_.]1/i.test(slug)
    const is20 = /qwen-image[-_.]?2[-_.]0/i.test(slug)
    const isLegacy1x = !is30 && !is21 && !is20
    const isDashScope = protocol === 'dashscope'
    const isDeepInfra = protocol === 'deepinfra'
    const supportsThinkExtend = (isDashScope && (is30 || is21)) || (isDeepInfra && is30)

    const fixedSizes = isLegacy1x
      ? [
          { value: '1328x1328', label: '1:1 (1328×1328)' },
          { value: '1664x928', label: '16:9 (1664×928)' },
          { value: '928x1664', label: '9:16 (928×1664)' },
          { value: '1472x1140', label: '4:3 (1472×1140)' },
          { value: '1140x1472', label: '3:4 (1140×1472)' },
        ]
      : [
          { value: '', label: tr('Auto 自动推荐', 'Auto') },
          { value: '1024x1024', label: '1:1 (1024×1024)' },
          { value: '1536x1536', label: '1:1 1.5K (1536×1536)' },
          { value: '2048x2048', label: '1:1 2K (2048×2048)' },
          { value: '1280x720', label: '16:9 (1280×720)' },
          { value: '720x1280', label: '9:16 (720×1280)' },
          { value: '2688x1536', label: '16:9 2K (2688×1536)' },
          { value: '1536x2688', label: '9:16 2K (1536×2688)' },
          { value: '1280x960', label: '4:3 (1280×960)' },
          { value: '960x1280', label: '3:4 (960×1280)' },
          { value: '2368x1728', label: '4:3 2K (2368×1728)' },
          { value: '1728x2368', label: '3:4 2K (1728×2368)' },
          { value: '1152x768', label: '3:2 (1152×768)' },
          { value: '768x1152', label: '2:3 (768×1152)' },
          { value: '1344x576', label: '21:9 (1344×576)' },
        ]

    return {
      specId: 'dashscope:qwen-image',
      adapted: true,
      familyLabel: is30
        ? tr('阿里百炼 Qwen Image 3.0', 'Qwen Image 3.0')
        : is21
          ? tr('阿里百炼 Qwen Image 2.1（10 图 / 原生 RGBA 透明底）', 'Qwen Image 2.1 (10 refs / RGBA)')
          : is20
            ? tr('阿里百炼 Qwen Image 2.0（京/新纯同步）', 'Qwen Image 2.0 (Sync Only)')
            : tr('阿里百炼 Qwen Image 1.x（已于 2026-10-10 停服）', 'Qwen Image 1.x (EoS 2026-10-10)'),
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes,
      qualities: [],
      formats: [],
      maxCount: isLegacy1x ? 1 : 6,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: tr('智能改写扩充 (prompt_extend)', 'Prompt Extend'),
          allowDefault: true,
          trueLabel: tr('开启扩写', 'On'),
          falseLabel: tr('严格原词', 'Strict'),
        },
        ...(supportsThinkExtend
          ? [
              {
                kind: 'pills' as const,
                key: 'promptExtendMode' as const,
                label: tr('扩写模式 (prompt_extend_mode，agent 仅文生图)', 'Prompt Extend Mode (agent = T2I only)'),
                options: [
                  { value: '', label: tr('默认 (Direct)', 'Default (Direct)') },
                  { value: 'direct', label: 'Direct (DPE)' },
                  { value: 'agent', label: 'Agent (APE · T2I)' },
                ],
                visibleWhen: (p: GenerationParams) => p.promptExtend !== false,
              },
              {
                kind: 'boolean' as const,
                key: 'enableThinking' as const,
                label: tr('深度思考增强 (enable_thinking，需开 prompt_extend)', 'Enable Thinking (requires prompt_extend)'),
                allowDefault: true,
                trueLabel: tr('开启思考', 'On'),
                falseLabel: tr('关闭', 'Off'),
                visibleWhen: (p: GenerationParams) => p.promptExtend !== false,
              },
            ]
          : []),
        ...(isDashScope && (is30 || is21)
          ? [
              {
                ...makeResponseFormatControl(),
                visibleWhen: (p: GenerationParams) => p.dashscopeAsync !== true,
              },
              {
                kind: 'boolean' as const,
                key: 'dashscopeAsync' as const,
                label: tr('异步任务模式 (image-generation/generation)', 'Async Mode (image-generation)'),
                allowDefault: true,
                falseLabel: tr('同步直返 (默认)', 'Sync (Default)'),
                trueLabel: tr('异步轮询 (禁 b64_json)', 'Async Poll'),
              },
            ]
          : []),
        ...(!isLegacy1x ? [makeCustomPixelSizeControl('2048x2048')] : []),
        makeWatermarkControl(),
        makeSeedControl(),
        ...(!is21 ? [makeNegativePromptControl()] : []),
      ],
      defaults: { ...(isLegacy1x ? { size: '1328x1328' } : {}), watermark: false },
    }
  },
}

// ============================================================================
// 独立协议 5：阿里万相 Wan 2.7 / Wan 2.7 Pro（06 §6.3.4：京/新、4K 仅 Pro 纯 T2I、color_palette、bbox_list、thinking_mode）
// ============================================================================

