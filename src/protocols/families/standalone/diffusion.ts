import { tr } from '@/lib/i18n'
import {
  getPngJpegFormats,
  getStandardFormats,
  hasSegmentPrefix,
  makeCompressionControl,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeSeedControl,
  type IsolatedModelSpec,
} from '../../shared'

const REPLICATE_HIDREAM_SPEED_MODES = [
  'Unsqueezed 🍋 (highest quality)',
  'Lightly Juiced 🍊 (more consistent)',
  'Juiced 🔥 (more speed)',
  'Extra Juiced 🚀 (even more speed)',
]
const REPLICATE_HIDREAM_RESOLUTIONS = [
  '1024 × 1024 (Square)',
  '768 × 1360 (Portrait)',
  '1360 × 768 (Landscape)',
  '880 × 1168 (Portrait)',
  '1168 × 880 (Landscape)',
  '1248 × 832 (Landscape)',
  '832 × 1248 (Portrait)',
]

export const briaSpec: IsolatedModelSpec = {
  id: 'bria:commercial',
  matches: ({ segments }) =>
    segments.includes('bria') ||
    hasSegmentPrefix(segments, 'bria-') ||
    hasSegmentPrefix(segments, 'fibo'),
  buildSchema: ({ protocol, lower, slug }) => {
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    const isFibo2 = /fibo-2/i.test(lower)
    const isFiboEdit = /fibo[_-]edit/i.test(slug)
    const is32 = /bria-3\.2|image-3\.2|text-to-image\/3\.2/i.test(lower)
    if (isReplicate) {
      const isFibo = lower === 'bria/fibo'
      const isExpand = lower === 'bria/expand-image'
      const isGenfill = lower === 'bria/genfill'
      const isPackshot = lower === 'bria/product-packshot'
      const isNoRatio = isFiboEdit || isGenfill || /\/(?:eraser|remove-background|product-packshot)$/i.test(lower)
      return {
        specId: isFiboEdit ? 'bria:fibo-edit' : isFibo ? 'bria:fibo' : is32 ? 'bria:3.2' : 'bria:tool',
        adapted: true,
        familyLabel: is32
          ? 'Bria Image 3.2 (Replicate)'
          : isFibo
            ? 'Bria FIBO (Replicate)'
            : isFiboEdit
              ? 'Bria FIBO Edit (Replicate)'
              : isExpand
                ? 'Bria Expand Image (Replicate)'
                : isGenfill
                  ? 'Bria GenFill (Replicate)'
                  : isPackshot
                    ? 'Bria Product Packshot (Replicate)'
                    : 'Bria Visual Tool (Replicate)',
        sizeMode: isNoRatio ? 'none' : 'ratio-only',
        ratios: isNoRatio ? [] : ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          ...(is32 || isFibo || isFiboEdit
            ? [
                {
                  kind: 'number' as const,
                  key: 'guidanceScale' as const,
                  label: tr('引导强度 (guidance_scale，严格 3–5)', 'Guidance Scale (strict 3–5)'),
                  min: 3,
                  max: 5,
                  step: is32 ? 0.5 : 1,
                  placeholder: '5',
                },
              ]
            : []),
          ...(is32
            ? [
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('提示词创意增强 (prompt_enhancement)', 'Prompt Enhancement'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : []),
          ...(isPackshot
            ? [
                {
                  kind: 'text' as const,
                  key: 'bgColor' as const,
                  label: tr('背景色 (background_color，Hex 或 transparent)', 'Background Color (#FFFFFF / transparent)'),
                  placeholder: '#FFFFFF',
                },
              ]
            : []),
          ...(is32 || isFibo || isFiboEdit || isExpand || isGenfill ? [makeNegativePromptControl()] : []),
          ...(is32 || isFibo || isFiboEdit || isExpand || isGenfill ? [makeSeedControl()] : []),
        ],
        defaults: { ...(isNoRatio ? {} : { ratio: '1:1' }), n: 1 },
      }
    }
    if (isFal && isFibo2) {
      return {
        specId: 'bria:fibo-2.0',
        adapted: true,
        familyLabel: /\/edit$/i.test(lower) ? 'Bria FIBO 2 Edit (fal)' : 'Bria FIBO 2 (fal)',
        sizeMode: /\/edit$/i.test(lower) ? 'ratio-only' : 'ratio-res',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4'],
        resolutions: /\/edit$/i.test(lower) ? [] : ['1k', '2k'],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [makeSeedControl()],
        defaults: { ratio: '1:1', resolution: /\/edit$/i.test(lower) ? '' : '1k', n: 1 },
      }
    }
    return {
      specId: isFiboEdit ? 'bria:fibo-edit' : isFibo2 ? 'bria:fibo-2.0' : 'bria:3.2',
      adapted: true,
      familyLabel: isFiboEdit
        ? 'Bria FIBO Edit'
        : isFibo2
          ? 'Bria FIBO 2.0'
          : is32
            ? 'Bria 3.2'
            : 'Bria Visual Tool',
      sizeMode: isFibo2 ? 'ratio-res' : 'ratio-only',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4'],
      resolutions: isFibo2 ? ['1MP', '4MP'] : [],
      fixedSizes: [],
      qualities: [],
      formats: isFibo2 || isFiboEdit ? getPngJpegFormats() : [],
      maxCount: is32 ? 4 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(is32 || isFiboEdit
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: tr('推理步数 (steps_num)', 'Steps (steps_num)'),
                min: isFiboEdit ? 20 : 1,
                max: 50,
                step: 1,
                placeholder: isFiboEdit ? '50' : '30',
              },
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: tr('引导强度', 'Guidance Scale'),
                min: isFiboEdit ? 3 : 0,
                max: isFiboEdit ? 5 : 10,
                step: 0.5,
                placeholder: '5',
              },
            ]
          : []),
        ...(isFiboEdit ? [makeNegativePromptControl()] : []),
        makeSeedControl(),
      ],
      defaults: { ratio: '1:1', resolution: isFibo2 ? '1MP' : '', n: 1 },
    }
  },
}

export const prunaImageSpec: IsolatedModelSpec = {
  id: 'prunaai:p-image',
  matches: ({ protocol, lower, segments }) =>
    hasSegmentPrefix(segments, 'p-image') ||
    (protocol === 'replicate' && /^prunaai\/flux-(?:fast|kontext-fast)$/i.test(lower)),
  buildSchema: ({ protocol, lower, slug }) => {
    if (protocol === 'replicate') {
      const isTryOn = /p-image-try-on/i.test(lower)
      const isIdeogram = /p-image-ideogram/i.test(lower)
      const isEdit = /p-image-edit/i.test(lower)
      const isEditLora = /p-image-edit-lora/i.test(lower)
      const isFluxFast = /\/flux-fast$/i.test(lower)
      const isKontextFast = /\/flux-kontext-fast$/i.test(lower)
      if (isTryOn) {
        return {
          specId: 'prunaai:p-image',
          adapted: true,
          familyLabel: tr('PrunaAI P-Image Try-On（虚拟试穿：1人物图 + 服装图）', 'PrunaAI P-Image Try-On'),
          sizeMode: 'none',
          ratios: [],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: getStandardFormats(),
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [makeCompressionControl(), makeSeedControl()],
          defaults: { n: 1 },
        }
      }
      if (isIdeogram) {
        return {
          specId: 'prunaai:p-image',
          adapted: true,
          familyLabel: 'PrunaAI P-Image Ideogram (Replicate)',
          sizeMode: 'ratio-res',
          ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
          resolutions: ['1k', '2k'],
          fixedSizes: [],
          qualities: [],
          formats: getStandardFormats(),
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'pills',
              key: 'thinkingLevel',
              label: tr('推理深度 (thinking，默认 high)', 'Thinking Level'),
              options: [
                { value: '', label: tr('默认 (high)', 'Default (high)') },
                { value: 'very low', label: 'Very Low' },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'very high', label: 'Very High' },
              ],
            },
            {
              kind: 'boolean',
              key: 'promptExtend',
              label: tr('提示词自动扩展 (prompt_upsampling)', 'Prompt Upsampling'),
              allowDefault: true,
              trueLabel: tr('开启', 'On'),
              falseLabel: tr('关闭', 'Off'),
            },
            makeCustomPixelSizeControl('1024x1024', tr('自定义像素 (0–2560)', 'Custom Size (0–2560)')),
            makeCompressionControl(),
            makeSeedControl(),
          ],
          defaults: { ratio: '1:1', resolution: '1k', n: 1 },
        }
      }
      if (isFluxFast || isKontextFast) {
        return {
          specId: 'prunaai:p-image',
          adapted: true,
          familyLabel: isKontextFast ? 'PrunaAI FLUX Kontext Fast' : 'PrunaAI FLUX Fast',
          sizeMode: 'ratio-only',
          ratios: [
            ...(isKontextFast ? ['auto'] : []),
            '1:1',
            '16:9',
            '9:16',
            '4:3',
            '3:4',
            '3:2',
            '2:3',
            '4:5',
            '5:4',
            '21:9',
            '9:21',
          ],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: getStandardFormats(),
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'pills',
              key: 'renderingSpeed',
              label: tr('加速档位 (speed_mode)', 'Speed Mode'),
              options: [
                { value: '', label: tr('默认 (Extra Juiced 🔥)', 'Default (Extra Juiced 🔥)') },
                { value: 'Unsqueezed 🍋 (highest quality)', label: 'Unsqueezed 🍋' },
                { value: 'Lightly Juiced 🍊 (more consistent)', label: 'Lightly Juiced 🍊' },
                { value: 'Extra Juiced 🔥 (more speed)', label: 'Extra Juiced 🔥' },
                { value: 'Blink of an eye 👁️', label: 'Blink of an eye 👁️' },
                ...(isKontextFast ? [{ value: 'Real Time', label: 'Real Time' }] : []),
              ],
            },
            {
              kind: 'number',
              key: 'steps',
              label: tr('推理步数 (num_inference_steps)', 'Steps'),
              min: 1,
              max: 50,
              step: 1,
              placeholder: isKontextFast ? '30' : '28',
            },
            ...(isFluxFast
              ? [
                  {
                    kind: 'number' as const,
                    key: 'guidanceScale' as const,
                    label: tr('引导强度 (guidance)', 'Guidance'),
                    min: 0,
                    max: 10,
                    step: 0.5,
                    placeholder: '3.5',
                  },
                ]
              : []),
            makeSeedControl(),
          ],
          defaults: { ratio: isKontextFast ? 'auto' : '1:1', n: 1 },
        }
      }
      return {
        specId: 'prunaai:p-image',
        adapted: true,
        familyLabel: isEdit ? 'PrunaAI P-Image Edit (Replicate)' : 'PrunaAI P-Image (Replicate)',
        sizeMode: 'ratio-only',
        ratios: isEdit
          ? ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']
          : ['16:9', '1:1', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          ...(!isEdit
            ? [
                makeCustomPixelSizeControl('1024x1024', tr('自定义像素 (256–1440，16 倍数)', 'Custom Size (256–1440, 16px)')),
                {
                  kind: 'boolean' as const,
                  key: 'promptExtend' as const,
                  label: tr('提示词自动扩展 (prompt_upsampling)', 'Prompt Upsampling'),
                  allowDefault: true,
                  trueLabel: tr('开启', 'On'),
                  falseLabel: tr('关闭', 'Off'),
                },
              ]
            : []),
          ...(!isEdit || isEditLora
            ? [
                {
                  kind: 'text' as const,
                  key: 'bflFinetuneId' as const,
                  label: isEditLora
                    ? tr('LoRA 权重 URL (lora_weights，必填)', 'LoRA Weights URL (Required)')
                    : tr('LoRA 权重 URL (lora_weights)', 'LoRA Weights URL'),
                  placeholder: 'https://.../p-image-lora.safetensors',
                  fullWidth: true,
                },
                {
                  kind: 'number' as const,
                  key: 'bflFinetuneStrength' as const,
                  label: tr('LoRA 权重强度 (lora_scale, -1 至 3)', 'LoRA Scale (-1 to 3)'),
                  min: -1,
                  max: 3,
                  step: 0.1,
                  placeholder: isEditLora ? '1' : '0.5',
                },
              ]
            : []),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
        ],
        defaults: { ratio: isEdit ? 'auto' : '16:9', n: 1 },
      }
    }
    return {
      specId: 'prunaai:p-image',
      adapted: true,
      familyLabel: slug.includes('edit') ? 'PrunaAI P-Image Edit' : 'PrunaAI P-Image',
      sizeMode: 'ratio-only',
      ratios: ['16:9', '1:1', '9:16', '4:3', '3:4', '3:2', '2:3'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        makeCustomPixelSizeControl('1024x1024'),
        makeDisableSafetyCheckerControl(),
        makeSeedControl(),
      ],
      defaults: { ratio: '16:9', n: 1 },
    }
  },
}

export const clarityUpscaleSpec: IsolatedModelSpec = {
  id: 'clarityai:upscale',
  matches: ({ segments }) => segments.includes('clarityai'),
  buildSchema: ({ leaf }) => ({
    specId: 'clarityai:upscale',
    adapted: true,
    familyLabel: `ClarityAI ${leaf}`,
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: leaf.includes('crystal') ? getPngJpegFormats() : [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: leaf.includes('creative')
      ? [
          {
            kind: 'pills',
            key: 'style',
            label: tr('放大风格 (style)', 'Upscale Style'),
            options: [
              { value: 'default', label: 'Default' },
              { value: 'portrait', label: 'Portrait' },
              { value: 'anime', label: 'Anime' },
            ],
          },
        ]
      : [],
    defaults: { n: 1 },
  }),
}

export const sdAndKolorsSpec: IsolatedModelSpec = {
  id: 'diffusion:sd-kolors',
  matches: ({ slug }) =>
    slug.includes('stable-diffusion') ||
    slug.includes('sd3') ||
    slug.includes('sdxl') ||
    slug.includes('kolors') ||
    slug.includes('juggernaut') ||
    slug.includes('hidream'),
  buildSchema: ({ protocol, lower, slug }) => {
    const isReplicateSd35 = protocol === 'replicate' && /stable-diffusion-3\.5/i.test(slug)
    const isReplicateHiDream = protocol === 'replicate' && /hidream/i.test(slug)
    const isFal = protocol === 'fal'
    if (isReplicateHiDream) {
      const isFast = /hidream-l1-fast/i.test(slug)
      return {
        specId: 'hidream:i1',
        adapted: true,
        familyLabel: isFast
          ? 'PrunaAI HiDream-L1 Fast (Replicate)'
          : tr('PrunaAI HiDream-L1（版本锁定 is_official: false）', 'PrunaAI HiDream-L1 (Versioned)'),
        sizeMode: 'fixed-sizes',
        ratios: [],
        resolutions: [],
        fixedSizes: REPLICATE_HIDREAM_RESOLUTIONS.map((r) => ({ value: r, label: r })),
        qualities: [],
        formats: getStandardFormats(),
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'renderingSpeed',
            label: tr('加速模式 (speed_mode，严禁删去 Emoji)', 'Speed Mode (exact Emoji required)'),
            options: [
              { value: '', label: tr('默认', 'Default') },
              ...REPLICATE_HIDREAM_SPEED_MODES.map((m) => ({ value: m, label: m })),
            ],
          },
          makeCompressionControl(),
          { ...makeSeedControl(), min: -1 },
          // 11 §11.3.9.3：仅 hidream-l1-fast 暴露 negative_prompt；full / dev 无此字段
          ...(isFast ? [makeNegativePromptControl()] : []),
        ],
        defaults: { size: REPLICATE_HIDREAM_RESOLUTIONS[0], n: 1 },
      }
    }
    const isHiDreamO1 = isFal && /hidream-o1/i.test(lower)
    const isHiDreamO1Dev = isFal && /hidream-o1-image\/dev$/i.test(lower)
    const isHiDreamFast = isFal && /hidream-i1-fast$/i.test(lower)
    const isSd35Turbo =
      (isFal && /stable-diffusion-v35-large\/turbo$/i.test(lower)) ||
      (isReplicateSd35 && /turbo/i.test(slug))
    const maxSteps = isSd35Turbo ? 12 : isHiDreamO1Dev ? 28 : 50
    return {
      specId: slug.includes('kolors')
        ? 'kwai:kolors'
        : slug.includes('juggernaut')
          ? 'rundiffusion:juggernaut'
          : slug.includes('hidream')
            ? isHiDreamO1
              ? 'hidream:o1'
              : 'hidream:i1'
            : 'stability:sd35',
      adapted: true,
      familyLabel: slug.includes('kolors')
        ? tr('快手可图 Kolors', 'Kwai Kolors')
        : slug.includes('juggernaut')
          ? 'RunDiffusion Juggernaut'
          : slug.includes('hidream')
            ? isHiDreamO1
              ? 'HiDream-O1 Image'
              : 'HiDream-I1'
            : 'Stable Diffusion / SD3.5',
      sizeMode: 'ratio-only',
      // 11 §11.3.9.1：Replicate SD 3.5 严格 9 项比例（不含 4:3 / 3:4）
      ratios: isReplicateSd35
        ? ['1:1', '16:9', '21:9', '3:2', '2:3', '4:5', '5:4', '9:16', '9:21']
        : ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9', '9:21'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: isHiDreamO1 || isReplicateSd35 ? getStandardFormats() : getPngJpegFormats(),
      maxCount: isReplicateSd35 ? 1 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(!isReplicateSd35
          ? [
              {
                kind: 'number' as const,
                key: 'steps' as const,
                label: tr(`采样步数 (1-${maxSteps})`, `Steps (1-${maxSteps})`),
                min: 1,
                max: maxSteps,
                step: 1,
                placeholder: isSd35Turbo ? '4' : isHiDreamO1Dev ? '28' : isHiDreamFast ? '16' : '28',
              },
            ]
          : []),
        ...(!isHiDreamFast
          ? [
              {
                kind: 'number' as const,
                key: 'guidanceScale' as const,
                label: isReplicateSd35
                  ? tr('CFG 引导系数 (cfg, 1-10)', 'CFG Scale (1-10)')
                  : tr('CFG 引导系数', 'Guidance Scale (CFG)'),
                min: isHiDreamO1Dev || (isFal && isSd35Turbo) ? 0 : 1,
                max: isReplicateSd35 ? 10 : 20,
                step: 0.5,
                placeholder: isReplicateSd35
                  ? isSd35Turbo
                    ? '1'
                    : '5'
                  : isHiDreamO1Dev || isSd35Turbo
                    ? '0'
                    : '5.0',
              },
            ]
          : []),
        ...(isReplicateSd35
          ? [
              {
                kind: 'number' as const,
                key: 'strength' as const,
                label: tr('图生图重绘强度 (prompt_strength, 0-1)', 'Img2Img Strength (0-1)'),
                min: 0,
                max: 1,
                step: 0.05,
                placeholder: '0.85',
              },
            ]
          : []),
        ...(isFal ? [makeCustomPixelSizeControl('1024x1024'), makeDisableSafetyCheckerControl()] : []),
        makeSeedControl(),
        ...(!isHiDreamO1 ? [makeNegativePromptControl()] : []),
      ],
      defaults: { ratio: '1:1', n: 1 },
    }
  },
}

