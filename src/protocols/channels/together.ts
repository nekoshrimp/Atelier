import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import { computeImageSize } from '../gptImage'
import { ApiError, blobToDataUrl, requestJson } from '../http'
import { togetherHooks } from '../hooks/together'
import { buildAdapterResult, mergeExtraOptions, overlayExtraOntoBody } from '../shared'
import type { AdapterResult, GenerateContext } from '../types'
import { parseWxH, resolveCellOverride, type CellOverride } from './shared'

// Together AI google/gemini-3-pro-image 官方精确白名单分辨率表（Ch 13 §1.3 C）
const TOGETHER_GEMINI3_PRO_SIZES: Record<string, Record<string, [number, number]>> = {
  '1k': {
    '1:1': [1024, 1024],
    '3:2': [1264, 848],
    '2:3': [848, 1264],
    '4:3': [1200, 896],
    '3:4': [896, 1200],
    '4:5': [928, 1152],
    '5:4': [1152, 928],
    '9:16': [768, 1376],
    '16:9': [1376, 768],
    '21:9': [1584, 672],
  },
  '2k': {
    '1:1': [2048, 2048],
    '3:2': [2528, 1696],
    '2:3': [1696, 2528],
    '4:3': [2400, 1792],
    '3:4': [1792, 2400],
    '4:5': [1856, 2304],
    '5:4': [2304, 1856],
    '9:16': [1536, 2752],
    '16:9': [2752, 1536],
    '21:9': [3168, 1344],
  },
  '4k': {
    '1:1': [4096, 4096],
    '3:2': [5056, 3392],
    '2:3': [3392, 5056],
    '4:3': [4800, 3584],
    '3:4': [3584, 4800],
    '4:5': [3712, 4608],
    '5:4': [4608, 3712],
    '9:16': [3072, 5504],
    '16:9': [5504, 3072],
    '21:9': [6336, 2688],
  },
}

interface TogetherCellState {
  specId?: string | null
  lower: string
  flags: {
    blockRefs: boolean
    alignFlux2: boolean
    useAspectRatio: boolean
    useGemini3ProTable: boolean
    allowSteps: boolean
    allowGuidance: boolean
    allowNegative: boolean
    allowPromptUpsampling: boolean
    singleImageUrlRef: boolean
  }
}

const flux11ProCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /flux\.1\.1-pro/i.test(lower),
  apply: ({ flags }) => {
    flags.blockRefs = true
    flags.allowSteps = false
    flags.allowGuidance = false
  },
}

const flux2Cell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /flux\.2-/i.test(lower),
  apply: ({ lower, flags }) => {
    flags.alignFlux2 = true
    flags.allowNegative = false
    if (/flux\.2-(?:pro|max)/i.test(lower)) {
      flags.allowSteps = false
      flags.allowGuidance = false
    }
    if (/flux\.2-(?:pro|max|flex)/i.test(lower)) {
      flags.allowPromptUpsampling = true
    }
  },
}

const fluxKontextCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /kontext/i.test(lower),
  apply: ({ flags }) => {
    flags.useAspectRatio = true
    flags.allowGuidance = false
    flags.allowNegative = false
    flags.singleImageUrlRef = true
  },
}

const gemini3ProCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /google\/gemini-3-pro-image/i.test(lower),
  apply: ({ flags }) => {
    flags.useGemini3ProTable = true
    flags.allowSteps = false
    flags.allowGuidance = false
    flags.allowNegative = false
  },
}

const googleCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /^google\//i.test(lower),
  apply: ({ flags }) => {
    flags.allowSteps = false
    flags.allowGuidance = false
    flags.allowNegative = false
  },
}

const openAiCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /^openai\//i.test(lower),
  apply: ({ flags }) => {
    flags.allowSteps = false
    flags.allowGuidance = false
    flags.allowNegative = false
  },
}

const seedreamCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /seedream/i.test(lower),
  apply: ({ flags }) => {
    flags.allowSteps = false
    flags.allowGuidance = false
  },
}

const ideogramCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /ideogram/i.test(lower),
  apply: ({ flags }) => {
    flags.allowSteps = false
    flags.allowGuidance = false
  },
}

const flux1SchnellCell: CellOverride<TogetherCellState> = {
  matches: ({ lower }) => /schnell/i.test(lower),
  apply: ({ flags }) => {
    flags.allowGuidance = false
  },
}

const TOGETHER_CELL_OVERRIDES: Record<string, CellOverride<TogetherCellState>> = {
  'bfl:flux-pro': flux11ProCell,
  'bfl:flux-2-pro-max': flux2Cell,
  'bfl:flux-2-flex': flux2Cell,
  'bfl:flux-2-dev': flux2Cell,
  'bfl:flux-2-klein': flux2Cell,
  'bfl:flux-2-klein-finetuned': flux2Cell,
  'bfl:flux-kontext': fluxKontextCell,
  'bfl:flux-1-dev-schnell': flux1SchnellCell,
  'google:gemini-3-pro-image': gemini3ProCell,
  'google:': googleCell,
  'openai:': openAiCell,
  'volcengine:': seedreamCell,
  'ideogram:': ideogramCell,
}

const TOGETHER_CELL_FALLBACKS: CellOverride<TogetherCellState>[] = [
  flux11ProCell,
  flux2Cell,
  fluxKontextCell,
  gemini3ProCell,
  googleCell,
  openAiCell,
  seedreamCell,
  ideogramCell,
  flux1SchnellCell,
]

/**
 * 独立网关 6：Together AI 原生驱动 (`/v1/images/generations`)
 * - 修正 guidance_scale 字段名、n 上限 4、output_format 限 jpeg/png
 * - 按稀疏二维表精准切分 reference_images[] vs image_url、剔除 FLUX.2/Google/OpenAI 非法 negative_prompt
 * - 内置 google/gemini-3-pro-image 官方白名单分辨率与 FLUX.2 256–1920（8px 对齐）约束
 */
export async function executeTogether(
  ctx: GenerateContext,
  specId?: string | null,
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const extra = mergeExtraOptions(ctx)
  const lower = model.trim().toLowerCase()

  const state: TogetherCellState = {
    specId,
    lower,
    flags: {
      blockRefs: false,
      alignFlux2: false,
      useAspectRatio: false,
      useGemini3ProTable: false,
      allowSteps: true,
      allowGuidance: true,
      allowNegative: true,
      allowPromptUpsampling: false,
      singleImageUrlRef: false,
    },
  }
  const cell = resolveCellOverride(TOGETHER_CELL_OVERRIDES, TOGETHER_CELL_FALLBACKS, state)
  if (cell) await cell.apply(state)
  // 若传入的 specId 不在表中（或细分变体兜底），保留 snel/pro/max/ideogram 名称守卫
  if (!cell) {
    if (/schnell/i.test(lower)) state.flags.allowGuidance = false
    if (/ideogram/i.test(lower)) {
      state.flags.allowSteps = false
      state.flags.allowGuidance = false
    }
  }
  const { flags } = state

  if (flags.blockRefs && refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        'Together AI 上的 FLUX.1.1-pro 仅支持纯文生图，不支持参考图编辑。请切换至 FLUX.2-pro / FLUX.2-dev / FLUX.1-kontext-pro 或移除参考图',
        'FLUX.1.1-pro on Together AI is text-to-image only. Switch to FLUX.2-pro, FLUX.2-dev, or FLUX.1-kontext-pro, or remove reference images.',
      ),
    )
  }

  const n = Math.max(1, Math.min(4, Number(params.n) || 1))
  const body: Record<string, unknown> = {
    model,
    prompt,
    n,
  }

  // 尺寸与比例
  const explicitDim = parseWxH(params.size)
  if (explicitDim) {
    body.width = flags.alignFlux2
      ? Math.max(256, Math.min(1920, Math.round(explicitDim.width / 8) * 8))
      : explicitDim.width
    body.height = flags.alignFlux2
      ? Math.max(256, Math.min(1920, Math.round(explicitDim.height / 8) * 8))
      : explicitDim.height
  } else if (params.ratio && params.ratio !== 'auto') {
    if (flags.useAspectRatio) {
      body.aspect_ratio = params.ratio
    } else if (flags.useGemini3ProTable) {
      const tierKey = (params.resolution || '1k').toLowerCase()
      const pair =
        TOGETHER_GEMINI3_PRO_SIZES[tierKey]?.[params.ratio] ||
        TOGETHER_GEMINI3_PRO_SIZES['1k']?.[params.ratio]
      if (pair) {
        body.width = pair[0]
        body.height = pair[1]
      }
    } else {
      const computed = parseWxH(
        computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null),
      )
      if (computed) {
        body.width = flags.alignFlux2
          ? Math.max(256, Math.min(1920, Math.round(computed.width / 8) * 8))
          : computed.width
        body.height = flags.alignFlux2
          ? Math.max(256, Math.min(1920, Math.round(computed.height / 8) * 8))
          : computed.height
      }
    }
  }

  if (params.outputFormat) {
    const fmt = params.outputFormat.toLowerCase()
    body.output_format = fmt === 'png' || fmt === 'jpeg' ? fmt : 'png'
  }
  if (params.responseFormat) {
    body.response_format = params.responseFormat === 'b64_json' ? 'base64' : params.responseFormat
  }

  if (flags.allowSteps && params.steps != null) body.steps = params.steps
  if (flags.allowGuidance && params.guidanceScale != null) body.guidance_scale = params.guidanceScale
  if (params.seed != null) body.seed = params.seed
  if (flags.allowNegative && params.negativePrompt?.trim()) {
    body.negative_prompt = params.negativePrompt.trim()
  }
  if (params.promptExtend != null && flags.allowPromptUpsampling) {
    body.prompt_upsampling = params.promptExtend
  }
  if (params.disableSafetyChecker != null) {
    body.disable_safety_checker = params.disableSafetyChecker
  }

  if (refImages.length > 0) {
    const urls = await Promise.all(refImages.map((img) => blobToDataUrl(img.blob, img.mime)))
    if (flags.singleImageUrlRef) {
      body.image_url = urls[0]
    } else {
      body.reference_images = urls
    }
  }

  overlayExtraOntoBody(body, extra)

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: togetherHooks,
  })
  return buildAdapterResult(raw, params.outputFormat, undefined, { hooks: togetherHooks })
}
