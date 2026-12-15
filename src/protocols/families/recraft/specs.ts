import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import { resolveRecraftToolModelAction, type RecraftEndpointAction } from '../../endpoints'
import type { RecraftParams } from '../../params'
import {
  makeCustomPixelSizeControl,
  makeNegativePromptControl,
  makeSeedControl,
  type IsolatedModelSpec,
  type ModelControlSpec,
} from '../../shared'
import {
  classifyRecraftModel,
  getRecraftRasterFormats,
  makeRecraftResponseFormatControl,
  normalizeRecraftNativeModel,
  RECRAFT_UNIVERSAL_RATIOS,
  RECRAFT_V2_RASTER_STYLES,
  RECRAFT_V2_VECTOR_STYLES,
  RECRAFT_V3_RASTER_STYLES,
  RECRAFT_V3_VECTOR_STYLES,
} from './helpers'

function sanitizeRecraftPatch(
  _schema: unknown,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const next = { ...current, ...patch }
  const out: Partial<GenerationParams> = { ...patch }
  // 12 §12.1 & §12.3.2：zdr: true 与 style_reference_urls 严格互斥
  if (patch.zdr === true && next.recraftRefMode === 'style_ref') {
    out.recraftRefMode = ''
  } else if (patch.recraftRefMode === 'style_ref' && next.zdr === true) {
    out.zdr = false
  }
  // 12 §12.3.6 ③：V3 outpaint 中 size 与 expand_* 严格互斥
  if (next.recraftRefMode === 'outpaint') {
    if (patch.recraftOutpaintExpand?.trim()) {
      out.size = ''
      out.ratio = 'auto'
    } else if (patch.size?.trim() || (patch.ratio && patch.ratio !== 'auto')) {
      if (next.recraftOutpaintExpand?.trim()) {
        out.recraftOutpaintExpand = ''
      }
    }
  }
  return out
}

const RECRAFT_MODE_BADGES: Record<string, string> = {
  style_ref: 'Style Ref',
  outpaint: 'Outpaint',
  replace_background: 'Replace BG',
  generate_background: 'Gen BG',
  variate: 'Variate',
  erase_region: 'Erase',
  vectorize: 'Vectorize',
  remove_background: 'Remove BG',
  crisp_upscale: 'Crisp Upscale',
  creative_upscale: 'Creative Upscale',
  enhance: 'Enhance',
}

function summarizeRecraftParams(_schema: unknown, params: GenerationParams): string[] {
  const parts: string[] = []
  if (params.recraftRefMode && RECRAFT_MODE_BADGES[params.recraftRefMode]) {
    parts.push(RECRAFT_MODE_BADGES[params.recraftRefMode])
  }
  if (params.style && params.style !== 'AUTO' && params.style !== 'Auto') {
    parts.push(params.style)
  }
  if (params.recraftUpscale) {
    parts.push(params.recraftUpscale)
  }
  return parts
}

function makeRecraftPostProcessControls(
  modeCondition: (p: GenerationParams) => boolean,
  specificAction?: RecraftEndpointAction,
): ModelControlSpec[] {
  const isVec = (p: GenerationParams) =>
    specificAction ? specificAction === 'vectorize' : modeCondition(p) && p.recraftRefMode === 'vectorize'
  const isEnh = (p: GenerationParams) =>
    specificAction ? specificAction === 'enhance' : modeCondition(p) && p.recraftRefMode === 'enhance'

  return [
    {
      kind: 'pills',
      key: 'recraftVectorizeVersion',
      label: tr('矢量化引擎版本 (version)', 'Vectorize Version'),
      options: [
        { value: '', label: tr('默认 (v1 · $0.01)', 'Default (v1 · $0.01)') },
        { value: 'v1', label: 'v1' },
        { value: 'v1_pro', label: tr('v1_pro 锐利曲线 ($0.04)', 'v1_pro ($0.04)') },
      ],
      visibleWhen: isVec,
    },
    {
      kind: 'pills',
      key: 'recraftShapeStacking',
      label: tr('矢量图层堆叠 (shape_stacking)', 'Shape Stacking'),
      options: [
        { value: '', label: tr('默认 (hierarchical)', 'Default (hierarchical)') },
        { value: 'hierarchical', label: tr('hierarchical 分层堆叠', 'hierarchical') },
        { value: 'cut_out', label: tr('cut_out 互不重叠裁切', 'cut_out (Vinyl/Print)') },
      ],
      visibleWhen: isVec,
    },
    {
      kind: 'pills',
      key: 'recraftRefinement',
      label: tr('V4.1 Pro 精修力度 (refinement)', 'Enhance Refinement'),
      options: [
        { value: '', label: tr('默认 (moderate)', 'Default (moderate)') },
        { value: 'moderate', label: tr('moderate 丰富细节纹理', 'moderate') },
        { value: 'subtle', label: tr('subtle 忠实原图锐化', 'subtle') },
      ],
      visibleWhen: isEnh,
    },
  ]
}

function makeRecraftUpscaleControl(): ModelControlSpec {
  return {
    kind: 'pills',
    key: 'recraftUpscale',
    label: tr('直出超分 (upscale · OpenAPI)', 'Direct Upscale (OpenAPI)'),
    options: [
      { value: '', label: tr('关闭', 'Off') },
      { value: 'upscale4mp', label: 'upscale4mp' },
      { value: 'upscale16mp', label: 'upscale16mp' },
    ],
    visibleWhen: (p) => !p.recraftRefMode || p.recraftRefMode === 'style_ref',
  }
}

// ============================================================================
// 独立协议 0：Recraft 原生无模型专用后处理/变体/擦除工具端点（12 §12.3.6 & §12.3.7）
// 仅在 protocol === 'recraft' 时匹配，绝不干扰 fal / replicate 渠道路由
// ============================================================================
const recraftToolsSpec: IsolatedModelSpec<RecraftParams> = {
  id: 'recraft:tools',
  priority: 95,
  matches: ({ protocol, model }) =>
    protocol === 'recraft' && resolveRecraftToolModelAction(model) !== null,
  nativeProtocols: ['recraft'],
  sanitizePatch: sanitizeRecraftPatch,
  summarize: summarizeRecraftParams,
  executeNative: async (ctx) =>
    (await import('./executor')).executeIsolatedRecraft(ctx, { isV4: true }),
  buildSchema: ({ model }) => {
    const action = resolveRecraftToolModelAction(model) || 'vectorize'
    const isVectorize = action === 'vectorize'
    const isVariate = action === 'variate'
    const labels: Record<string, string> = {
      vectorize: 'Recraft Vectorize (位图转 SVG)',
      remove_background: 'Recraft Remove Background (智能抠图)',
      crisp_upscale: 'Recraft Crisp Upscale (清晰超分 · ≥32px)',
      creative_upscale: 'Recraft Creative Upscale (创意超分)',
      enhance: 'Recraft Enhance (V4.1 Pro 精修)',
      erase_region: 'Recraft Erase Region (蒙版擦除)',
      variate: 'Recraft Variate Image (Remix 变体)',
    }
    return {
      specId: 'recraft:tools',
      adapted: true,
      familyLabel: labels[action] || 'Recraft Tool',
      sizeMode: isVariate ? 'ratio-only' : 'none',
      ratios: isVariate ? RECRAFT_UNIVERSAL_RATIOS : [],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: isVectorize
        ? [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }]
        : getRecraftRasterFormats(),
      maxCount: isVariate ? 6 : 1,
      supportsImage26Extras: false,
      controls: [
        ...(isVariate
          ? [
              makeCustomPixelSizeControl(
                '1024x1024',
                tr('精确像素尺寸 (size，覆盖比例)', 'Exact Pixel Size (overrides ratio)'),
              ),
              makeSeedControl(),
            ]
          : []),
        ...makeRecraftPostProcessControls(() => true, action),
        {
          kind: 'boolean',
          key: 'zdr',
          label: tr('零数据留存 (zdr)', 'Zero Data Retention (zdr)'),
          allowDefault: true,
          trueLabel: tr('开启 ZDR', 'ZDR On'),
          falseLabel: tr('关闭 (false)', 'Off (false)'),
        },
        makeRecraftResponseFormatControl(),
      ],
      defaults: {
        ...(isVariate ? { ratio: '1:1' } : {}),
        ...(isVectorize ? { outputFormat: 'svg' } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 1：Recraft V4.1 / V4 / Utility / Styles / Flash V2（14 比例、无 preset style / negative_prompt）
// ============================================================================
const recraftV4Spec: IsolatedModelSpec<RecraftParams> = {
  id: 'recraft:v4',
  priority: 85,
  matches: ({ lower }) => lower.includes('recraft') && /recraft[-_./]?v?4(?=$|[-_./:@])/i.test(lower),
  nativeProtocols: ['recraft'],
  sanitizePatch: sanitizeRecraftPatch,
  summarize: summarizeRecraftParams,
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedRecraft(ctx, { isV4: true }),
  buildSchema: ({ protocol, lower, slug }) => {
    if (
      protocol === 'fal' &&
      /(?:vectorize\/pro|remove-background|upscale\/crisp)$/i.test(lower)
    ) {
      const isRmbg = /remove-background$/i.test(lower)
      const isVec = /vectorize\/pro$/i.test(lower)
      return {
        specId: 'recraft:v3',
        adapted: true,
        familyLabel: isRmbg
          ? 'Recraft Remove Background (fal)'
          : isVec
            ? 'Recraft Vectorize Pro (fal)'
            : 'Recraft Crisp Upscale (fal)',
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: isRmbg
          ? getRecraftRasterFormats()
          : isVec
            ? [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }]
            : [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [],
        defaults: { ...(isVec ? { outputFormat: 'svg' } : {}), n: 1 },
      }
    }
    const wire = normalizeRecraftNativeModel(slug)
    const tier = classifyRecraftModel(wire)
    const familyLabel = tier.isFlashV2
      ? 'Recraft V4.1 Flash V2'
      : tier.isStylesSeries
        ? tier.isVector
          ? 'Recraft V4 Styles Vector'
          : 'Recraft V4 Styles'
        : tier.isV41
          ? tier.isUtility
            ? tier.isVector
              ? 'Recraft V4.1 Utility Vector'
              : 'Recraft V4.1 Utility'
            : tier.isVector
              ? 'Recraft V4.1 Vector'
              : 'Recraft V4.1'
          : tier.isVector
            ? 'Recraft V4 Vector'
            : 'Recraft V4'

    const isReplicate = protocol === 'replicate'
    const isNativeRecraft = protocol === 'recraft'
    const sizeHint = tier.isPro ? '2048x2048 / 2688x1536' : '1024x1024 / 1344x768'

    return {
      specId: 'recraft:v4',
      adapted: true,
      familyLabel,
      sizeMode: 'ratio-only',
      ratios: RECRAFT_UNIVERSAL_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: tier.isVector
        ? [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }]
        : isNativeRecraft
          ? getRecraftRasterFormats()
          : [],
      maxCount: protocol === 'fal' || isReplicate ? 1 : 6,
      supportsImage26Extras: false,
      controls: [
        ...((isNativeRecraft && tier.supportsStyleIdAndRefs) ||
        ((protocol === 'openrouter' || protocol === 'fal' || isReplicate) && tier.isStylesSeries)
          ? [
              ...(isNativeRecraft && !tier.isStylesSeries
                ? [
                    {
                      kind: 'pills' as const,
                      key: 'recraftRefMode' as const,
                      label: tr('参考图用途 / 操作端点', 'Reference Role / Endpoint'),
                      options: [
                        { value: '', label: tr('imageToImage 图生图重绘', 'imageToImage Content Edit') },
                        {
                          value: 'style_ref',
                          label: tr('style_reference 风格提取 (1–10张)', 'Style References (1–10)'),
                        },
                        { value: 'variate', label: tr('variateImage 变体 Remix (无提示词)', 'variateImage (No Prompt)') },
                        { value: 'erase_region', label: tr('eraseRegion 蒙版擦除', 'eraseRegion') },
                        { value: 'vectorize', label: tr('vectorize 转 SVG', 'vectorize') },
                        { value: 'remove_background', label: tr('removeBackground 抠图', 'removeBackground') },
                        { value: 'crisp_upscale', label: tr('crispUpscale 清晰超分', 'crispUpscale') },
                        { value: 'creative_upscale', label: tr('creativeUpscale 创意超分', 'creativeUpscale') },
                        { value: 'enhance', label: tr('enhance V4.1 Pro 精修', 'enhance') },
                      ],
                    },
                  ]
                : []),
              {
                kind: 'pills' as const,
                key: 'styleMatch' as const,
                label: tr('风格锁定强度 (style_match)', 'Style Match'),
                options: isReplicate
                  ? [
                      { value: '', label: tr('默认 (Precise)', 'Default (Precise)') },
                      { value: 'precise', label: tr('Precise 严格细节', 'Precise') },
                      { value: 'flexible', label: tr('Flexible 氛围还原', 'Flexible') },
                    ]
                  : [
                      { value: '', label: tr('默认 (Flexible)', 'Default (Flexible)') },
                      { value: 'flexible', label: tr('Flexible 氛围还原', 'Flexible') },
                      { value: 'precise', label: tr('Precise 严格细节', 'Precise') },
                    ],
                visibleWhen: (p: GenerationParams) =>
                  !isNativeRecraft || !p.recraftRefMode || p.recraftRefMode === 'style_ref',
              },
              {
                kind: 'text' as const,
                key: 'styleId' as const,
                label: tr('自定义风格 ID (style_id)', 'Custom Style UUID (style_id)'),
                placeholder: tier.isStylesSeries
                  ? tr('与风格参考图严格互斥（复用已有 style_id 时留空参考图）', 'Exclusive with style refs')
                  : tr('可选 UUID（须与创建时绑定模型一致，与风格参考图互斥）', 'Optional UUID (must match bound model; exclusive with refs)'),
                visibleWhen: (p: GenerationParams) =>
                  !isNativeRecraft || !p.recraftRefMode || p.recraftRefMode === 'style_ref',
              },
            ]
          : []),
        ...(isNativeRecraft
          ? [
              ...(!tier.isVector
                ? [
                    makeCustomPixelSizeControl(
                      sizeHint,
                      tr(
                        `精确档位像素 (${tier.isPro ? '2K Pro' : '1K'} 专属表，覆盖比例)`,
                        `Exact ${tier.isPro ? '2K Pro' : '1K'} Pixel Size (overrides ratio)`,
                      ),
                    ),
                    makeRecraftUpscaleControl(),
                  ]
                : []),
              ...makeRecraftPostProcessControls((p) => Boolean(p.recraftRefMode)),
              {
                kind: 'boolean' as const,
                key: 'zdr' as const,
                label: tr(
                  '零数据留存 (zdr，全局开启时传风格图须显式选关闭)',
                  'Zero Data Retention (zdr; pick false if account default ZDR + style refs)',
                ),
                allowDefault: true,
                trueLabel: tr('开启 ZDR', 'ZDR On'),
                falseLabel: tr('关闭 (false)', 'Off (false)'),
              },
              ...(tier.supportsImageToImage
                ? [
                    {
                      kind: 'number' as const,
                      key: 'strength' as const,
                      label: tr('图生图重绘幅度 (strength, 0–1.0)', 'Img2Img Strength (0–1.0)'),
                      min: 0,
                      max: 1,
                      step: 0.05,
                      placeholder: '0.65',
                      visibleWhen: (p: GenerationParams) => !p.recraftRefMode,
                    },
                  ]
                : []),
              makeRecraftResponseFormatControl(),
            ]
          : []),
        ...(isNativeRecraft || protocol === 'openrouter' || protocol === 'fal'
          ? [
              {
                kind: 'text' as const,
                key: 'paletteColors' as const,
                label: tr(
                  '品牌色板 (controls.colors，最多10色，支持 #HEX:权重)',
                  'Brand Palette (up to 10 HEX, optional :weight)',
                ),
                placeholder: '#2962FF, #FFFFFF（或 #2962FF:0.7, #FFFFFF:0.3）',
              },
              {
                kind: 'text' as const,
                key: 'bgColor' as const,
                label: tr('指定底色 (background_color)', 'Background Color'),
                placeholder: '#FFFFFF',
              },
            ]
          : []),
        ...(protocol === 'openrouter' || protocol === 'fal' || isReplicate
          ? [makeCustomPixelSizeControl(lower.includes('pro') ? '2048x2048' : '1024x1024')]
          : []),
        ...(protocol !== 'fal' && !isReplicate ? [makeSeedControl()] : []),
      ],
      defaults: {
        ratio: 'auto',
        ...(tier.isStylesSeries ? { recraftRefMode: 'style_ref' } : {}),
        ...(tier.isVector ? { outputFormat: 'svg' } : {}),
        n: 1,
      },
    }
  },
}

// ============================================================================
// 独立协议 2：Recraft V3 / V2（14 比例 + 完整 66/23/27/21 预置 style + V3 全编辑/text_layout/artistic_level）
// ============================================================================
const recraftV3Spec: IsolatedModelSpec<RecraftParams> = {
  id: 'recraft:v3',
  priority: 75,
  matches: ({ lower }) => lower.includes('recraft') && !/recraft[-_./]?v?4(?=$|[-_./:@])/i.test(lower),
  nativeProtocols: ['recraft'],
  sanitizePatch: sanitizeRecraftPatch,
  summarize: summarizeRecraftParams,
  executeNative: async (ctx) => (await import('./executor')).executeIsolatedRecraft(ctx, { isV4: false }),
  buildSchema: ({ protocol, lower, slug }) => {
    if (
      protocol === 'fal' &&
      /(?:vectorize\/pro|remove-background|upscale\/crisp)$/i.test(lower)
    ) {
      const isRmbg = /remove-background$/i.test(lower)
      const isVec = /vectorize\/pro$/i.test(lower)
      return {
        specId: 'recraft:v3',
        adapted: true,
        familyLabel: isRmbg
          ? 'Recraft Remove Background (fal)'
          : isVec
            ? 'Recraft Vectorize Pro (fal)'
            : 'Recraft Crisp Upscale (fal)',
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: isRmbg
          ? getRecraftRasterFormats()
          : isVec
            ? [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }]
            : [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [],
        defaults: { ...(isVec ? { outputFormat: 'svg' } : {}), n: 1 },
      }
    }
    const isReplicate = protocol === 'replicate'
    const isNativeRecraft = protocol === 'recraft'
    const is20b = /recraft[-_.]?20b/i.test(slug)
    const wire = normalizeRecraftNativeModel(slug)
    const tier = classifyRecraftModel(wire)
    const styleOptions = tier.isV2
      ? tier.isVector
        ? RECRAFT_V2_VECTOR_STYLES
        : RECRAFT_V2_RASTER_STYLES
      : tier.isVector
        ? RECRAFT_V3_VECTOR_STYLES
        : RECRAFT_V3_RASTER_STYLES

    const familyLabel = is20b
      ? tier.isVector
        ? 'Recraft 20B SVG'
        : 'Recraft 20B'
      : tier.isV2
        ? tier.isVector
          ? 'Recraft V2 Vector'
          : 'Recraft V2'
        : tier.isVector
          ? 'Recraft V3 Vector'
          : 'Recraft V3'

    const isPostProcessMode = (p: GenerationParams) =>
      [
        'variate',
        'erase_region',
        'vectorize',
        'remove_background',
        'crisp_upscale',
        'creative_upscale',
        'enhance',
      ].includes(p.recraftRefMode || '')

    return {
      specId: 'recraft:v3',
      adapted: true,
      familyLabel,
      sizeMode: 'ratio-only',
      ratios: RECRAFT_UNIVERSAL_RATIOS,
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: tier.isVector
        ? [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }]
        : isNativeRecraft
          ? getRecraftRasterFormats()
          : [],
      maxCount: protocol === 'fal' || isReplicate ? 1 : 6,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'pills',
          key: 'style',
          label: tr('预置画风 (style)', 'Preset Style'),
          options: styleOptions,
          visibleWhen: (p: GenerationParams) =>
            !p.styleId?.trim() && p.recraftRefMode !== 'style_ref' && !isPostProcessMode(p),
        },
        ...(isNativeRecraft
          ? [
              ...(tier.isV3
                ? [
                    {
                      kind: 'pills' as const,
                      key: 'recraftRefMode' as const,
                      label: tr('参考图用途 / 操作端点', 'Reference Role / Endpoint'),
                      options: [
                        {
                          value: '',
                          label: tr('imageToImage / inpaint 改图', 'imageToImage / inpaint'),
                        },
                        {
                          value: 'style_ref',
                          label: tr('style_reference 风格提取 (1–10张)', 'Style References (1–10)'),
                        },
                        { value: 'outpaint', label: tr('outpaint 扩图外绘 (仅V3)', 'outpaint (V3)') },
                        {
                          value: 'replace_background',
                          label: tr('replaceBackground 自动换背景', 'replaceBackground'),
                        },
                        {
                          value: 'generate_background',
                          label: tr('generateBackground 蒙版生背景', 'generateBackground'),
                        },
                        { value: 'variate', label: tr('variateImage 变体 Remix', 'variateImage') },
                        { value: 'erase_region', label: tr('eraseRegion 蒙版擦除', 'eraseRegion') },
                        { value: 'vectorize', label: tr('vectorize 转 SVG', 'vectorize') },
                        {
                          value: 'remove_background',
                          label: tr('removeBackground 抠图', 'removeBackground'),
                        },
                        { value: 'crisp_upscale', label: tr('crispUpscale 清晰超分', 'crispUpscale') },
                        {
                          value: 'creative_upscale',
                          label: tr('creativeUpscale 创意超分', 'creativeUpscale'),
                        },
                        { value: 'enhance', label: tr('enhance V4.1 Pro 精修', 'enhance') },
                      ],
                    },
                  ]
                : [
                    {
                      kind: 'pills' as const,
                      key: 'recraftRefMode' as const,
                      label: tr('参考图用途 / 后处理端点', 'Reference Role / Tool'),
                      options: [
                        {
                          value: 'style_ref',
                          label: tr('style_reference 风格提取 (1–10张)', 'Style References (1–10)'),
                        },
                        { value: 'variate', label: tr('variateImage 变体 Remix', 'variateImage') },
                        { value: 'erase_region', label: tr('eraseRegion 蒙版擦除', 'eraseRegion') },
                        { value: 'vectorize', label: tr('vectorize 转 SVG', 'vectorize') },
                        {
                          value: 'remove_background',
                          label: tr('removeBackground 抠图', 'removeBackground'),
                        },
                        { value: 'crisp_upscale', label: tr('crispUpscale 清晰超分', 'crispUpscale') },
                        {
                          value: 'creative_upscale',
                          label: tr('creativeUpscale 创意超分', 'creativeUpscale'),
                        },
                        { value: 'enhance', label: tr('enhance V4.1 Pro 精修', 'enhance') },
                      ],
                    },
                  ]),
              ...(!tier.isVector
                ? [
                    makeCustomPixelSizeControl(
                      '1024x1024 / 1820x1024',
                      tr('精确 V2/V3 像素尺寸 (size，覆盖比例)', 'Exact V2/V3 Pixel Size (overrides ratio)'),
                    ),
                    makeRecraftUpscaleControl(),
                  ]
                : []),
              {
                kind: 'text' as const,
                key: 'styleId' as const,
                label: tr('自定义风格 ID (style_id)', 'Custom Style UUID (style_id)'),
                placeholder: tr('可选 UUID（填写后将替代预置画风）', 'Optional UUID (overrides preset style)'),
                visibleWhen: (p: GenerationParams) => !isPostProcessMode(p),
              },
              ...(tier.isV3
                ? [
                    {
                      kind: 'text' as const,
                      key: 'recraftOutpaintExpand' as const,
                      label: tr(
                        '扩边像素 expand_left,right,top,bottom (0–4096，与 size 互斥)',
                        'Outpaint Expand left,right,top,bottom (0–4096, exclusive with size)',
                      ),
                      placeholder: '256,256,0,0',
                      visibleWhen: (p: GenerationParams) => p.recraftRefMode === 'outpaint',
                    },
                    {
                      kind: 'number' as const,
                      key: 'recraftZoomOutPercentage' as const,
                      label: tr(
                        '外扩缩放比例 zoom_out_percentage [0, 100)',
                        'Outpaint Zoom Out % [0, 100)',
                      ),
                      min: 0,
                      max: 99,
                      step: 5,
                      placeholder: '0',
                      visibleWhen: (p: GenerationParams) => p.recraftRefMode === 'outpaint',
                    },
                    {
                      kind: 'number' as const,
                      key: 'recraftArtisticLevel' as const,
                      label: tr('艺术表现力 (controls.artistic_level, 0–5 仅V3)', 'Artistic Level (0–5, V3)'),
                      min: 0,
                      max: 5,
                      step: 1,
                      placeholder: tr('默认', 'Default'),
                      visibleWhen: (p: GenerationParams) => !isPostProcessMode(p),
                    },
                    {
                      kind: 'boolean' as const,
                      key: 'recraftNoText' as const,
                      label: tr('禁止自动插字 (controls.no_text 仅V3)', 'Avoid Auto Text (no_text, V3)'),
                      allowDefault: true,
                      trueLabel: tr('禁止文字', 'No Text'),
                      falseLabel: tr('允许', 'Allow'),
                      visibleWhen: (p: GenerationParams) => !isPostProcessMode(p),
                    },
                    {
                      kind: 'text' as const,
                      key: 'recraftTextLayout' as const,
                      label: tr(
                        '精确文字坐标排版 (text_layout JSON，单词且须全大写)',
                        'Text Layout JSON (single UPPERCASE words, V3)',
                      ),
                      placeholder: '[{"text":"RECRAFT","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]',
                      fullWidth: true,
                      visibleWhen: (p: GenerationParams) => !isPostProcessMode(p),
                    },
                  ]
                : []),
              ...makeRecraftPostProcessControls((p) => Boolean(p.recraftRefMode)),
              {
                kind: 'boolean' as const,
                key: 'zdr' as const,
                label: tr('零数据留存 (zdr)', 'Zero Data Retention (zdr)'),
                allowDefault: true,
                trueLabel: tr('开启 ZDR', 'ZDR On'),
                falseLabel: tr('关闭 (false)', 'Off (false)'),
              },
              ...(tier.supportsImageToImage
                ? [
                    {
                      kind: 'number' as const,
                      key: 'strength' as const,
                      label: tr('图生图重绘幅度 (strength, 0–1.0)', 'Img2Img Strength (0–1.0)'),
                      min: 0,
                      max: 1,
                      step: 0.05,
                      placeholder: '0.65',
                      visibleWhen: (p: GenerationParams) => !p.recraftRefMode,
                    },
                  ]
                : []),
              makeNegativePromptControl(),
              makeRecraftResponseFormatControl(),
            ]
          : []),
        ...(isNativeRecraft || protocol === 'openrouter' || protocol === 'fal'
          ? [
              {
                kind: 'text' as const,
                key: 'paletteColors' as const,
                label: tr(
                  '品牌色板 (controls.colors，最多10色，支持 #HEX:权重)',
                  'Brand Palette (up to 10 HEX, optional :weight)',
                ),
                placeholder: '#2962FF, #FFFFFF',
              },
              ...(protocol !== 'fal'
                ? [
                    {
                      kind: 'text' as const,
                      key: 'bgColor' as const,
                      label: tr('指定底色 (background_color)', 'Background Color'),
                      placeholder: '#FFFFFF',
                    },
                  ]
                : []),
            ]
          : []),
        ...(protocol === 'fal'
          ? [
              {
                kind: 'text' as const,
                key: 'styleId' as const,
                label: tr('自定义风格 ID (style_id)', 'Custom Style UUID (style_id)'),
                placeholder: tr('可选 UUID（填写后替代预置画风）', 'Optional UUID'),
              },
              {
                kind: 'number' as const,
                key: 'strength' as const,
                label: tr('图生图重绘幅度 (strength, 0-1)', 'Img2Img Strength (0-1)'),
                min: 0,
                max: 1,
                step: 0.05,
                placeholder: '0.5',
              },
              makeCustomPixelSizeControl('1024x1024'),
            ]
          : []),
        ...(protocol === 'openrouter' || isReplicate ? [makeCustomPixelSizeControl('1024x1024')] : []),
        ...(protocol !== 'fal' && !isReplicate ? [makeSeedControl()] : []),
      ],
      defaults: {
        ratio: 'auto',
        ...(tier.isV2 ? { recraftRefMode: 'style_ref' } : {}),
        ...(tier.isVector ? { outputFormat: 'svg' } : {}),
        n: 1,
      },
    }
  },
}

export const RECRAFT_MODEL_SPECS: IsolatedModelSpec[] = [
  recraftToolsSpec,
  recraftV4Spec,
  recraftV3Spec,
]
