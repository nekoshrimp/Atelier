import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { isVertexAiUrl } from '../../endpoints'
import type { GeminiParams } from '../../params'
import {
  getPngJpegFormats,
  makeNegativePromptControl,
  makePersonGenerationControl,
  makeSeedControl,
  makeWatermarkControl,
  type IsolatedModelSpec,
} from '../../shared'
import { IMAGEN_CAPABILITY_EDIT_MODES } from './helpers'

// 05 §5.4.2 & §5.4.5：Imagen / Virtual Try-On 使用 seed 必须关闭 addWatermark（Imagen 4/3/Product Recontext 须同时关闭 enhancePrompt）
function makeImagenSeedSanitizer(alsoDisablePromptExtend: boolean) {
  return (
    _schema: unknown,
    current: GenerationParams,
    patch: Partial<GenerationParams>,
  ): Partial<GenerationParams> => {
    const next = { ...current, ...patch }
    const out: Partial<GenerationParams> = { ...patch }
    if (patch.seed != null) {
      if (next.watermark === true) out.watermark = false
      if (alsoDisablePromptExtend && next.promptExtend === true) {
        out.promptExtend = false
      }
    }
    return out
  }
}

export const imagen4UpscaleSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:imagen-4-upscale',
  priority: 95,
  matches: ({ slug }) => /imagen[-_.]?4.*upscale/i.test(slug),
  nativeProtocols: ['google-gemini'],
  summarize: (_s, params) => (params.enhanceInputImage === true ? [tr('去噪', 'Denoise')] : []),
  executeNative: async (ctx) => (await import('./imagenExecutor')).executeImagen4Upscale(ctx),
  buildSchema: () => ({
    specId: 'google:imagen-4-upscale',
    adapted: true,
    familyLabel: tr('Vertex AI Imagen 4 无损超分', 'Vertex AI Imagen 4 Upscale'),
    sizeMode: 'res-only',
    ratios: [],
    resolutions: ['x2', 'x3', 'x4'],
    fixedSizes: [],
    qualities: [],
    formats: getPngJpegFormats(),
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'boolean',
        key: 'enhanceInputImage',
        label: tr('前置去噪增强 (enhanceInputImage)', 'Denoise Input (enhanceInputImage)'),
        allowDefault: true,
        falseLabel: tr('关闭', 'Off'),
        trueLabel: tr('开启去噪', 'On'),
      },
      makeWatermarkControl(),
      makePersonGenerationControl('imagen'),
      {
        kind: 'number',
        key: 'outputCompression',
        label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
        min: 0,
        max: 100,
        step: 5,
        placeholder: tr('默认 (75)', 'Default (75)'),
        visibleWhen: (p) => p.outputFormat === 'jpeg',
      },
    ],
    defaults: { resolution: 'x2', n: 1 },
  }),
}

// ============================================================================
// 独立协议 2：Vertex AI Imagen 3 编辑/重绘/扩图/定制 (`imagen-3.0-capability-001`, 05 §5.4.3)
// ============================================================================
export const imagen3CapabilitySpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:imagen-3-capability',
  priority: 95,
  matches: ({ slug }) => /imagen[-_.]?3.*capability/i.test(slug),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: makeImagenSeedSanitizer(false),
  summarize: (_s, params) =>
    params.imagenEditMode ? [params.imagenEditMode.replace(/^EDIT_MODE_/, '')] : [],
  executeNative: async (ctx) => (await import('./imagenExecutor')).executeImagen3Capability(ctx),
  buildSchema: () => ({
    specId: 'google:imagen-3-capability',
    adapted: true,
    familyLabel: tr('Vertex AI Imagen 3 编辑/定制', 'Vertex AI Imagen 3 Capability'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: getPngJpegFormats(),
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      {
        kind: 'pills',
        key: 'imagenEditMode',
        label: tr('编辑模式 (editMode)', 'Edit Mode (editMode)'),
        options: IMAGEN_CAPABILITY_EDIT_MODES,
      },
      {
        kind: 'number',
        key: 'steps',
        label: tr('扩散采样步数 (baseSteps, 1-75)', 'Diffusion Steps (baseSteps, 1-75)'),
        min: 1,
        max: 75,
        step: 1,
        placeholder: tr('推荐 35 (默认 75)', 'Rec. 35 (Default 75)'),
      },
      {
        kind: 'number',
        key: 'guidanceScale',
        label: tr('文本引导强度 (guidanceScale, 0-500)', 'Guidance Scale (0-500)'),
        min: 0,
        max: 500,
        step: 5,
        placeholder: tr('插入 60 / 其余 75', 'Insert 60 / Other 75'),
      },
      makeNegativePromptControl(),
      makePersonGenerationControl('imagen'),
      makeWatermarkControl(),
      {
        kind: 'number',
        key: 'outputCompression',
        label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
        min: 0,
        max: 100,
        step: 5,
        placeholder: tr('默认 (75)', 'Default (75)'),
        visibleWhen: (p) => p.outputFormat === 'jpeg',
      },
      { ...makeSeedControl(), min: 1 },
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 3：Vertex AI 商品场景重构 (`imagen-product-recontext-preview-06-30`, 05 §5.4.5.1)
// ============================================================================
export const imagenProductRecontextSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:imagen-product-recontext',
  priority: 95,
  matches: ({ slug }) => /imagen[-_.]?product[-_.]?recontext/i.test(slug),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: makeImagenSeedSanitizer(true),
  executeNative: async (ctx) => (await import('./imagenExecutor')).executeImagenProductRecontext(ctx),
  buildSchema: () => ({
    specId: 'google:imagen-product-recontext',
    adapted: true,
    familyLabel: tr('Vertex AI 商品场景重构', 'Vertex AI Product Recontext'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: getPngJpegFormats(),
    maxCount: 4,
    supportsImage26Extras: false,
    controls: [
      makePersonGenerationControl('imagen'),
      {
        kind: 'boolean',
        key: 'promptExtend',
        label: tr('提示词润色 (enhancePrompt)', 'Enhance Prompt'),
        allowDefault: true,
        trueLabel: tr('开启润色', 'On'),
        falseLabel: tr('原词直出', 'Off'),
      },
      makeWatermarkControl(),
      {
        kind: 'number',
        key: 'outputCompression',
        label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
        min: 0,
        max: 100,
        step: 5,
        placeholder: tr('默认 (75)', 'Default (75)'),
        visibleWhen: (p) => p.outputFormat === 'jpeg',
      },
      { ...makeSeedControl(), min: 1 },
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 4：Vertex AI 虚拟试穿 (`virtual-try-on-001`, GA 在役至 2027-01-20, 05 §5.4.5.2)
// ============================================================================
export const virtualTryOnSpec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:virtual-try-on',
  priority: 95,
  matches: ({ slug }) => /virtual[-_.]?try[-_.]?on/i.test(slug),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: makeImagenSeedSanitizer(false),
  executeNative: async (ctx) => (await import('./imagenExecutor')).executeVirtualTryOn(ctx),
  buildSchema: () => ({
    specId: 'google:virtual-try-on',
    adapted: true,
    familyLabel: tr('Vertex AI 虚拟试穿 (VTO)', 'Vertex AI Virtual Try-On'),
    sizeMode: 'none',
    ratios: [],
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
        label: tr('采样步数 (baseSteps，默认 32)', 'Sampling Steps (baseSteps, default 32)'),
        min: 1,
        max: 100,
        step: 1,
        placeholder: tr('默认 (32)', 'Default (32)'),
      },
      makePersonGenerationControl('imagen'),
      makeWatermarkControl(),
      {
        kind: 'number',
        key: 'outputCompression',
        label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
        min: 0,
        max: 100,
        step: 5,
        placeholder: tr('默认 (75)', 'Default (75)'),
        visibleWhen: (p) => p.outputFormat === 'jpeg',
      },
      { ...makeSeedControl(), min: 1 },
    ],
    defaults: { n: 1 },
  }),
}

// ============================================================================
// 独立协议 5：Google Gemini Nano Banana 3（原生 8K / 透明底 / 无损超分 / SVG 分层 / 双检索接地，严禁传 seed）
// ============================================================================

export const imagen4Spec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:imagen-4',
  priority: 75,
  matches: ({ slug }) => /imagen[-_.]?4/i.test(slug) && !/upscale/i.test(slug),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: makeImagenSeedSanitizer(true),
  executeNative: async (ctx) => {
    const lower = ctx.model.toLowerCase()
    const isFast = lower.includes('fast')
    return (await import('./imagenExecutor')).runIsolatedImagenPredict(ctx, {
      allowImageSize: !isFast,
      allowEnhancePrompt: true,
      allowNegativePrompt: false,
      maxSamples: 4,
    })
  },
  buildSchema: ({ protocol, slug, provider }) => {
    const isUltra = slug.includes('ultra')
    const isFast = slug.includes('fast')
    const isReplicate = protocol === 'replicate'
    const vertexAi =
      protocol === 'google-gemini' && !!provider?.baseURL && isVertexAiUrl(provider.baseURL)
    return {
      specId: 'google:imagen-4',
      adapted: true,
      familyLabel: isReplicate
        ? tr('Google Imagen 4（Replicate 404 已下架）', 'Google Imagen 4 (Removed 404 on Replicate)')
        : isUltra
          ? 'Google Imagen 4 Ultra'
          : isFast
            ? 'Google Imagen 4 Fast'
            : 'Google Imagen 4',
      sizeMode: isFast || isReplicate ? 'ratio-only' : 'ratio-res',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
      resolutions: isFast || isReplicate ? [] : ['1k', '2k'],
      fixedSizes: [],
      qualities: [],
      formats: protocol === 'google-gemini' && !vertexAi ? [] : getPngJpegFormats(),
      maxCount: isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: isReplicate
        ? []
        : [
            makePersonGenerationControl('imagen'),
            ...(vertexAi
              ? [
                  {
                    kind: 'number' as const,
                    key: 'outputCompression' as const,
                    label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
                    min: 0,
                    max: 100,
                    step: 5,
                    placeholder: tr('默认 (75)', 'Default (75)'),
                    visibleWhen: (p: { outputFormat?: string }) => p.outputFormat === 'jpeg',
                  },
                ]
              : []),
            {
              kind: 'boolean',
              key: 'promptExtend',
              label: tr('提示词润色 (enhancePrompt)', 'Enhance Prompt'),
              allowDefault: true,
              trueLabel: tr('开启润色', 'On'),
              falseLabel: tr('原词直出', 'Off'),
            },
            makeWatermarkControl(),
            {
              ...makeSeedControl(),
              min: 1,
            },
          ],
      defaults: { ratio: '1:1', resolution: isFast || isReplicate ? '' : '1k', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 11：Google Imagen 3 (`predict` 专用协议；002 仅支持 enhancePrompt 不支持 negativePrompt)
// ============================================================================
export const imagen3Spec: IsolatedModelSpec<GeminiParams> = {
  id: 'google:imagen-3',
  priority: 70,
  matches: ({ slug }) =>
    slug.includes('imagen') &&
    !/imagen[-_.]?4/i.test(slug) &&
    !/capability|product[-_.]?recontext/i.test(slug),
  nativeProtocols: ['google-gemini'],
  sanitizePatch: makeImagenSeedSanitizer(true),
  executeNative: async (ctx) => {
    const is002 = ctx.model.toLowerCase().includes('002')
    return (await import('./imagenExecutor')).runIsolatedImagenPredict(ctx, {
      allowImageSize: false,
      allowEnhancePrompt: is002,
      allowNegativePrompt: !is002,
      maxSamples: 4,
    })
  },
  buildSchema: ({ protocol, slug, provider }) => {
    const is002 = slug.includes('002')
    const isReplicate = protocol === 'replicate'
    const vertexAi =
      protocol === 'google-gemini' && !!provider?.baseURL && isVertexAiUrl(provider.baseURL)
    return {
      specId: 'google:imagen-3',
      adapted: true,
      familyLabel: isReplicate
        ? tr('Google Imagen 3（Replicate 404 已下架）', 'Google Imagen 3 (Removed 404 on Replicate)')
        : is002
          ? 'Google Imagen 3 (002)'
          : 'Google Imagen 3',
      sizeMode: 'ratio-only',
      ratios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: protocol === 'google-gemini' && !vertexAi ? [] : getPngJpegFormats(),
      maxCount: isReplicate ? 1 : 4,
      supportsImage26Extras: false,
      controls: isReplicate
        ? []
        : [
            makePersonGenerationControl('imagen'),
            ...(vertexAi
              ? [
                  {
                    kind: 'number' as const,
                    key: 'outputCompression' as const,
                    label: tr('JPEG 压缩质量 (0-100)', 'JPEG Compression Quality (0-100)'),
                    min: 0,
                    max: 100,
                    step: 5,
                    placeholder: tr('默认 (75)', 'Default (75)'),
                    visibleWhen: (p: { outputFormat?: string }) => p.outputFormat === 'jpeg',
                  },
                ]
              : []),
            ...(is002
              ? [
                  {
                    kind: 'boolean' as const,
                    key: 'promptExtend' as const,
                    label: tr('提示词润色 (enhancePrompt)', 'Enhance Prompt'),
                    allowDefault: true,
                    trueLabel: tr('开启润色', 'On'),
                    falseLabel: tr('原词直出', 'Off'),
                  },
                ]
              : [makeNegativePromptControl()]),
            makeWatermarkControl(),
            { ...makeSeedControl(), min: 1 },
          ],
      defaults: { ratio: '1:1', n: 1 },
    }
  },
}

// ============================================================================
// 独立协议 12：Google Gemini 3 Pro Image / Nano Banana Pro（固定 HIGH 思考，仅配 includeThoughts）
// ============================================================================

