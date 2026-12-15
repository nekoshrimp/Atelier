import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import {
  clampGifDurationMs,
  clampGifFrames,
  isGptImage26,
  isNanoBanana3,
} from '../gptImage'
import { overlayToBinaryMaskBlob, overlayToInvertedBinaryMaskBlob, validateMarkupOverlay } from '../maskCanvas'
import { ApiError, requestJson, safeSnippet } from '../http'
import { extractReplicateImages, replicateHooks } from '../hooks/replicate'
import {
  buildAdapterResult,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../shared'
import type { AdapterResult, GenerateContext } from '../types'
import {
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
  validateNanoBanana3Constraints,
} from '../families/gemini'
import { validateGptImage26Constraints } from '../families/openai'
import {
  checkReplicateModelGuard,
  formatReplicateRuntimeError,
  parseReplicateBoundingBoxesJson,
  REPLICATE_GPT_PIXEL_BY_RES,
  REPLICATE_HIDREAM_RESOLUTIONS,
  REPLICATE_HIDREAM_SPEED_MODES,
  REPLICATE_IDEOGRAM_45_SIZES,
  REPLICATE_RIVERFLOW_MAX_BODY_BYTES,
  REPLICATE_TERMINAL_STATUSES,
  REPLICATE_WAN27_PRO_4K_SIZES,
  REPLICATE_WAN27_STD_SIZES,
  REPLICATE_WEBHOOK_EVENTS,
  resolveReplicateRefSpec,
  resolveReplicateVersionIfUnofficial,
  rewriteReplicateProxyUrl,
  uploadReplicateFileIfNeeded,
} from './replicateHelpers'
import {
  isGemini25Model,
  parseWxH,
  resolveCellOverride,
  type CellOverride,
} from './shared'

export {
  checkReplicateModelGuard,
  clearReplicateVersionCache,
  deleteReplicateFile,
  extractReplicateMetadataSummary,
  formatReplicateRuntimeError,
  uploadReplicateFile,
} from './replicateHelpers'

interface ReplicateFlags {
  isRiverflow: boolean
  isRiverflowPro: boolean
  isRiverflowFast: boolean
  banana3: boolean
  isNb2Lite: boolean
  isNbPro: boolean
  isNb2Or21: boolean
  isNanoBanana: boolean
  isIdeogram: boolean
  isIdeogramLayerize: boolean
  isIdeogramCharacter: boolean
  isIdeogramV4Base: boolean
  isIdeogram45: boolean
  isIdeogram46: boolean
  isIdeogramPreciseEdit: boolean
  isIdeogram45Or46: boolean
  isRecraft: boolean
  isRecraftStyles: boolean
  isGpt: boolean
  isDreamina31: boolean
  isSeedream: boolean
  isSeedreamDecompose: boolean
  isGrok: boolean
  isPrunaPImage: boolean
  isZImage: boolean
  isHiDream: boolean
  isBria: boolean
  isKling: boolean
  isKrea: boolean
  isQuiverArrow: boolean
  isHunyuan: boolean
  isMiniMax01: boolean
  isLucidOrigin: boolean
  isRunwayGen4: boolean
  isFlux3KleinLora: boolean
  isFluxRedux: boolean
  isFlux: boolean
  isFlux3: boolean
  isFlux31: boolean
  isFlux2: boolean
  isFlux2Klein: boolean
  isFluxKontext: boolean
  isSd35: boolean
  isQwenLayered: boolean
  isQwen21Lora: boolean
  isQwenGen23: boolean
  isQwenEdit: boolean
  isQwen: boolean
  isWan27: boolean
}

function classifyReplicateModel(
  model: string,
  lower: string,
  params: GenerateContext['params'],
  specId?: string | null,
): ReplicateFlags {
  const hasSpec = specId !== undefined
  const isRiverflow = /^sourceful\/riverflow/i.test(lower)
  const isRiverflowPro = /^sourceful\/riverflow-v2\.5-pro$/i.test(lower)
  const isRiverflowFast = /^sourceful\/riverflow-v2\.5-fast$/i.test(lower)
  const banana3 = hasSpec ? specId === 'google:nano-banana-3' : isNanoBanana3(model)
  const isNb2Lite = /^google\/nano-banana-2-lite$/i.test(lower)
  const isNbPro = /^google\/nano-banana-pro$/i.test(lower)
  const isNb2Or21 =
    !isNb2Lite &&
    (hasSpec
      ? specId === 'google:gemini-3.1-flash-image' || specId === 'google:nano-banana-2.1'
      : /nano[-_.]?banana[-_.]?2(?:\.1)?$/i.test(lower))
  const isNanoBanana = hasSpec
    ? Boolean(specId?.startsWith('google:') && !specId.startsWith('google:imagen'))
    : /nano[-_.]?banana|gemini-2\.5-flash-image/i.test(lower)
  const isIdeogram =
    /^ideogram-ai\//i.test(lower) || (hasSpec && Boolean(specId?.startsWith('ideogram:')))
  const isIdeogramLayerize = lower === 'ideogram-ai/layerize'
  const isIdeogramCharacter = lower === 'ideogram-ai/ideogram-character'
  const isIdeogramV4Base = /^ideogram-ai\/ideogram-v4-(?:turbo|balanced|quality)$/i.test(lower)
  const isIdeogram45 = lower === 'ideogram-ai/ideogram-4-5'
  const isIdeogram46 = lower === 'ideogram-ai/ideogram-4-6'
  const isIdeogramPreciseEdit = /^ideogram-ai\/ideogram-4-[56]-precise-edit$/i.test(lower)
  const isIdeogram45Or46 = isIdeogram45 || isIdeogram46 || isIdeogramPreciseEdit
  const isRecraft =
    /^recraft-ai\//i.test(lower) || (hasSpec && Boolean(specId?.startsWith('recraft:')))
  const isRecraftStyles = /^recraft-ai\/recraft-v4-styles/i.test(lower)
  const isGpt = hasSpec ? Boolean(specId?.startsWith('openai:gpt-image')) : /gpt-image/i.test(lower)
  const isDreamina31 =
    lower === 'bytedance/dreamina-3.1' || (hasSpec && specId === 'volcengine:dreamina-3.1')
  const isSeedream =
    !isDreamina31 &&
    (hasSpec ? Boolean(specId?.startsWith('volcengine:')) : /seedream/i.test(lower))
  const isSeedreamDecompose =
    /seedream-5-pro/i.test(lower) && params.imageTask === 'LAYER_DECOMPOSITION'
  const isGrok = hasSpec ? Boolean(specId?.startsWith('xai:')) : /grok-imagine/i.test(lower)
  const isPrunaPImage = /^prunaai\/(?:p-image|flux-(?:fast|kontext-fast))/i.test(lower)
  const isZImage =
    /^prunaai\/z-image/i.test(lower) || (hasSpec && specId === 'dashscope:z-image-turbo')
  const isHiDream = /^prunaai\/hidream-l1-/i.test(lower) || /hidream-l1/i.test(lower)
  const isBria = /^bria\//i.test(lower) || (hasSpec && Boolean(specId?.startsWith('bria:')))
  const isKling = lower === 'kwaivgi/kling-v4-image'
  const isKrea = /^krea\/krea-[23]/i.test(lower)
  const isQuiverArrow = /^quiverai\/arrow-1\.1/i.test(lower)
  const isHunyuan = lower === 'tencent/hunyuan-image-3'
  const isMiniMax01 = lower === 'minimax/image-01'
  const isLucidOrigin = lower === 'leonardoai/lucid-origin'
  const isRunwayGen4 = /^runwayml\/gen4-image/i.test(lower)
  const isFlux3KleinLora = lower === 'replicate/flux-3-klein-image-lora'
  const isFluxRedux = /^black-forest-labs\/flux-redux-(?:dev|schnell)$/i.test(lower)
  const isFlux = !isPrunaPImage && (hasSpec ? Boolean(specId?.startsWith('bfl:')) : /flux/i.test(lower))
  const isFlux3 =
    !isFlux3KleinLora &&
    (hasSpec ? Boolean(specId?.startsWith('bfl:flux-3')) : /flux-3(?:\.1)?-image/i.test(lower))
  const isFlux31 = /flux-3\.1/i.test(lower)
  const isFlux2 = hasSpec ? Boolean(specId?.startsWith('bfl:flux-2')) : /flux-2-/i.test(lower)
  const isFlux2Klein = hasSpec ? specId === 'bfl:flux-2-klein' : /flux-2-klein/i.test(lower)
  const isFluxKontext =
    !isPrunaPImage && (hasSpec ? specId === 'bfl:flux-kontext' : /flux-kontext/i.test(lower))
  const isSd35 = /stable-diffusion-3\.5/i.test(lower)
  const isQwenLayered = lower === 'qwen/qwen-image-layered'
  const isQwen21Lora = lower === 'replicate/qwen-image-2.1-lora'
  const isQwenGen23 = /^(?:qwen\/qwen-image-2(?:-pro)?|alibaba\/qwen-image-3(?:-pro)?)$/i.test(lower)
  const isQwenEdit = /^qwen\/(?:qwen-image-edit|qwen-edit-multiangle)/i.test(lower)
  const isQwen = hasSpec
    ? Boolean(specId?.startsWith('dashscope:qwen-image'))
    : /qwen-(?:image|edit)/i.test(lower)
  const isWan27 = hasSpec ? specId === 'dashscope:wan-2.7' : /wan-2\.7-image/i.test(lower)

  return {
    isRiverflow,
    isRiverflowPro,
    isRiverflowFast,
    banana3,
    isNb2Lite,
    isNbPro,
    isNb2Or21,
    isNanoBanana,
    isIdeogram,
    isIdeogramLayerize,
    isIdeogramCharacter,
    isIdeogramV4Base,
    isIdeogram45,
    isIdeogram46,
    isIdeogramPreciseEdit,
    isIdeogram45Or46,
    isRecraft,
    isRecraftStyles,
    isGpt,
    isDreamina31,
    isSeedream,
    isSeedreamDecompose,
    isGrok,
    isPrunaPImage,
    isZImage,
    isHiDream,
    isBria,
    isKling,
    isKrea,
    isQuiverArrow,
    isHunyuan,
    isMiniMax01,
    isLucidOrigin,
    isRunwayGen4,
    isFlux3KleinLora,
    isFluxRedux,
    isFlux,
    isFlux3,
    isFlux31,
    isFlux2,
    isFlux2Klein,
    isFluxKontext,
    isSd35,
    isQwenLayered,
    isQwen21Lora,
    isQwenGen23,
    isQwenEdit,
    isQwen,
    isWan27,
  }
}

interface ReplicateCellState {
  ctx: GenerateContext
  specId?: string | null
  lower: string
  f: ReplicateFlags
  input: Record<string, unknown>
  extra: Record<string, unknown>
  warnings: string[]
}

const nanoBananaReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isNanoBanana,
  apply: ({ ctx, f, input, warnings }) => {
    const { model, params } = ctx
    if (!isGemini25Model(model) && !f.isNb2Lite && params.resolution) {
      const r = params.resolution.toLowerCase()
      if (f.isNb2Or21 && (r === '512' || r === '512px' || r === '0.5k')) {
        // 11 §11.3.2.2 D：Replicate google/nano-banana-2 严格无 512px/0.5K，自动升档至 1K 防 422
        input.resolution = '1K'
        warnings.push(
          tr(
            'Replicate 上 google/nano-banana-2 严格仅支持 1K / 2K / 4K（无 512px），已自动调整为 1K 防止 HTTP 422',
            'Replicate google/nano-banana-2 strictly supports 1K / 2K / 4K (no 512px); upgraded to 1K to avoid HTTP 422.',
          ),
        )
      } else {
        input.resolution = r.toUpperCase()
      }
    }
    if (f.banana3) {
      if (params.thinkingLevel) {
        const tl = params.thinkingLevel.toLowerCase()
        // 11 §11.3.2.2 F：Replicate NB3 严格仅支持 high / minimal 两档（无 medium）
        input.thinking_level = tl === 'minimal' ? 'minimal' : 'high'
      }
      if (params.background === 'transparent') input.transparent_background = true
      else if (params.background === 'opaque') input.transparent_background = false
    } else if (f.isNb2Or21) {
      if (params.groundingSearch != null) input.google_search = params.groundingSearch
      if (params.imageSearch != null) input.image_search = params.imageSearch
    } else if (f.isNbPro && params.moderation) {
      const allowedProMod = new Set([
        'block_low_and_above',
        'block_medium_and_above',
        'block_only_high',
      ])
      if (allowedProMod.has(params.moderation)) {
        input.safety_filter_level = params.moderation
      }
    }
  },
}

const gptReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isGpt,
  apply: ({ ctx, lower, input, warnings }) => {
    const { model, params } = ctx
    // 11 §11.3.7.2：Replicate GPT Image 全系严禁传 user_id 与 input_fidelity（必报 422）
    const n =
      isGptImage26(model) && params.outputFormat === 'svg'
        ? 1
        : Math.max(1, Math.min(10, Number(params.n) || 1))
    if (n > 1) input.number_of_images = n
    if (params.quality) input.quality = params.quality
    if (isGptImage26(model) && params.complexity) input.complexity = params.complexity
    if (params.background) {
      if (lower === 'openai/gpt-image-2' && params.background === 'transparent') {
        warnings.push(
          tr(
            'openai/gpt-image-2 不支持 background="transparent"，已自动忽略（如需透明底请切换 2.5 或 2.6）',
            'openai/gpt-image-2 does not support background="transparent"; omitted (use 2.5 or 2.6 for transparency).',
          ),
        )
      } else {
        input.background = params.background
      }
    }
    if (params.moderation) input.moderation = params.moderation
    if (
      params.outputCompression != null &&
      params.outputFormat !== 'png' &&
      params.outputFormat !== 'gif' &&
      params.outputFormat !== 'svg'
    ) {
      input.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
    }
    if (isGptImage26(model) && params.outputFormat === 'gif') {
      if (params.frameCount != null) input.frame_count = clampGifFrames(params.frameCount)
      if (params.frameDurationMs != null) {
        input.frame_duration_ms = clampGifDurationMs(params.frameDurationMs)
      }
    }
    if (isGptImage26(model) && params.outputFormat === 'svg' && params.svgModel?.trim()) {
      input.svg_model = params.svgModel.trim()
    }
  },
}

const dreamina31ReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isDreamina31,
  apply: ({ ctx, input }) => {
    // 11 §11.3.3.6：Dreamina 3.1 使用 use_pre_llm（严禁传 enhance_prompt，必报 422）
    if (ctx.params.promptExtend != null) input.use_pre_llm = ctx.params.promptExtend
  },
}

const seedreamReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isSeedream,
  apply: ({ ctx, lower, f, input }) => {
    const { params } = ctx
    if (f.isSeedreamDecompose) {
      input.layer_decomposition = true
    } else if (/seedream-(?:4(?:\.5)?|5-lite)$/i.test(lower)) {
      if (params.sequentialMode) input.sequential_image_generation = params.sequentialMode
      if (params.sequentialMode === 'auto' && params.maxImages != null) {
        input.max_images = Math.max(1, Math.min(15, Math.round(params.maxImages)))
      }
    }
    if (/seedream-3$/i.test(lower) && params.guidanceScale != null) {
      input.guidance_scale = params.guidanceScale
    }
    if (/seedream-4$/i.test(lower) && params.promptExtend != null) {
      input.enhance_prompt = params.promptExtend
    }
    // 11 §11.3.3.2 & §11.3.3.3：仅 seedream-4.5 支持 disable_safety_checker，seedream-4 无此字段
    if (/seedream-4\.5$/i.test(lower) && params.disableSafetyChecker != null) {
      input.disable_safety_checker = params.disableSafetyChecker
    }
  },
}

const ideogramReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isIdeogram,
  apply: ({ ctx, lower, f, input }) => {
    const { params } = ctx
    if (f.isIdeogram45Or46) {
      if (params.quality) input.quality = params.quality
      const n = Math.max(1, Math.min(8, Number(params.n) || 1))
      if (n > 1) input.num_images = n
      if (lower === 'ideogram-ai/ideogram-4-6-precise-edit' && params.bboxList?.trim()) {
        input.context_window = params.bboxList.trim()
      }
    } else if (f.isIdeogramCharacter) {
      if (params.renderingSpeed) {
        const s = params.renderingSpeed.toLowerCase()
        input.rendering_speed = s === 'turbo' ? 'Turbo' : s === 'quality' ? 'Quality' : 'Default'
      }
      if (params.style) {
        const u = params.style.toUpperCase()
        if (u === 'AUTO') input.style_type = 'Auto'
        else if (u === 'FICTION') input.style_type = 'Fiction'
        else if (u === 'REALISTIC') input.style_type = 'Realistic'
      }
      if (params.promptExtend != null) {
        input.magic_prompt_option = params.promptExtend ? 'On' : 'Off'
      }
    } else if (!f.isIdeogramV4Base && !f.isIdeogramLayerize) {
      // Ideogram V3：无 rendering_speed，枚举均用 Title Case
      if (params.promptExtend != null) {
        input.magic_prompt_option = params.promptExtend ? 'On' : 'Off'
      }
      if (params.style) {
        const upper = params.style.toUpperCase()
        if (upper === 'AUTO') input.style_type = 'Auto'
        else if (upper === 'GENERAL') input.style_type = 'General'
        else if (upper === 'REALISTIC') input.style_type = 'Realistic'
        else if (upper === 'DESIGN') input.style_type = 'Design'
        else if (upper === 'NONE') input.style_type = 'None'
      }
      if (params.substyle?.trim()) {
        input.style_preset = params.substyle.trim()
      }
    }
  },
}

const grokReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isGrok,
  apply: ({ ctx, lower, input }) => {
    const { params } = ctx
    if (/grok-imagine-image-2$/i.test(lower)) {
      if (params.resolution) input.resolution = params.resolution.toLowerCase()
      if (params.quality && params.quality !== 'auto') {
        input.quality = params.quality === 'low' ? 'low' : 'medium'
      }
    } else if (/grok-imagine-image-quality$/i.test(lower)) {
      // 11 §11.3.8.2：grok-imagine-image-quality 仅支持 resolution（无 quality 字段）
      if (params.resolution) input.resolution = params.resolution.toLowerCase()
    }
  },
}

const fluxReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isFlux3KleinLora || f.isFlux,
  apply: ({ ctx, lower, f, input, extra, warnings }) => {
    const { params, refImages } = ctx
    if (f.isFlux3KleinLora) {
      if (params.steps != null) {
        input.num_inference_steps = Math.max(0, Math.min(100, Math.round(params.steps)))
      }
      if (params.guidanceScale != null) input.guidance = params.guidanceScale
      if (params.promptExtend != null) input.upsample_prompt = params.promptExtend
      if (params.bflFinetuneId?.trim()) {
        input.lora_url = params.bflFinetuneId.trim()
        if (params.promptExtend == null) {
          warnings.push(
            tr(
              'replicate/flux-3-klein-image-lora 挂载 lora_url 时建议显式关闭 upsample_prompt=false，避免自动改写丢失触发词',
              'When using lora_url on replicate/flux-3-klein-image-lora, set upsample_prompt=false to preserve LoRA trigger words.',
            ),
          )
        }
      }
      if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      return
    }
    if (f.isFlux3) {
      if (params.resolution && !input.width) {
        const rawRes = params.resolution.trim()
        if (f.isFlux31) {
          // 11 §11.3.1.8 A：FLUX 3.1 保留 1MP..16MP 大写 MP，不含 1.5k
          if (/^\d+mp$/i.test(rawRes)) {
            input.resolution = rawRes.toUpperCase()
          } else if (rawRes.toLowerCase() !== '1.5k') {
            input.resolution = rawRes.toLowerCase()
          }
        } else {
          const r = rawRes.toLowerCase()
          if (['768sq', '1k', '1.5k', '2k', '4k'].includes(r)) {
            input.resolution = r
          }
        }
      }
      if (f.isFlux31) {
        if (params.bflMode) input.mode = params.bflMode
        // 11 §11.3.1.8 A：FLUX 3.1 grounding 为三态字符串 "off" | "auto" | "force"
        if (params.bflGrounding) input.grounding = params.bflGrounding
        // 11 §11.3.1.8 A：Replicate FLUX 3.1 bounding_boxes 必须为 JSON 序列化字符串
        if (params.bboxList?.trim()) {
          input.bounding_boxes = parseReplicateBoundingBoxesJson(params.bboxList)
        }
      } else if (params.bflGrounding) {
        // 11 §11.3.1.8 A：FLUX 3.0 grounding 为布尔 true / false
        input.grounding = params.bflGrounding !== 'off'
      }
      if (params.safetyTolerance != null) {
        input.safety_tolerance = Math.max(0, Math.min(4, Math.round(params.safetyTolerance)))
      }
    } else if (f.isFlux2Klein) {
      if (params.resolution) {
        const r = params.resolution.toLowerCase().replace(/\s*mp$/, '')
        input.output_megapixels =
          r === '0.25' || r === '0.5' || r === '1' || r === '2' || r === '4'
            ? r
            : r === '4k'
              ? '4'
              : r === '2k'
                ? '2'
                : '1'
      }
      // 11 §11.3.1.6 D：仅纯基座 -base 暴露 guidance；蒸馏版与 -base-lora 传 guidance 必报 422
      if (/-base$/i.test(lower) && params.guidanceScale != null) {
        input.guidance = Math.max(1, Math.min(10, params.guidanceScale))
      }
      if (/-base-lora$/i.test(lower) && params.bflFinetuneId?.trim()) {
        input.lora_weights = params.bflFinetuneId
          .split(/[,\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
        if (params.bflFinetuneStrength != null) {
          input.lora_scales = (input.lora_weights as string[]).map(() => params.bflFinetuneStrength!)
        }
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (f.isFlux2) {
      const isFlex = /flux-2-flex/i.test(lower)
      const isDev = /flux-2-dev/i.test(lower)
      if (params.resolution && !isDev && !input.width) {
        const r = params.resolution.toLowerCase().replace(/\s+/g, '')
        input.resolution =
          r === 'match_input_image'
            ? 'match_input_image'
            : r === '0.5mp'
              ? '0.5 MP'
              : r === '4k' || r === '4mp'
                ? '4 MP'
                : r === '2k' || r === '2mp'
                  ? '2 MP'
                  : '1 MP'
      }
      if (isFlex) {
        if (params.steps != null) input.steps = Math.max(1, Math.min(50, Math.round(params.steps)))
        if (params.guidanceScale != null) {
          input.guidance = Math.max(1.5, Math.min(10, params.guidanceScale))
        }
        // 11 §11.3.1.6 A & B：仅 flux-2-flex 暴露 prompt_upsampling；flux-2-pro / max 传必报 422！
        if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
      }
      if (params.safetyTolerance != null && !isDev) {
        input.safety_tolerance = Math.max(1, Math.min(5, Math.round(params.safetyTolerance)))
      }
      if (isDev && params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (f.isFluxKontext) {
      if (/kontext-dev/i.test(lower)) {
        if (params.steps != null) {
          input.num_inference_steps = Math.max(4, Math.min(50, Math.round(params.steps)))
        }
        if (params.guidanceScale != null) {
          input.guidance = Math.max(0, Math.min(10, params.guidanceScale))
        }
        if (/kontext-dev-lora/i.test(lower) && params.bflFinetuneId?.trim()) {
          input.lora_weights = params.bflFinetuneId.trim()
          if (params.bflFinetuneStrength != null) input.lora_strength = params.bflFinetuneStrength
        }
        if (params.disableSafetyChecker != null) {
          input.disable_safety_checker = params.disableSafetyChecker
        }
      } else {
        if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
        if (params.safetyTolerance != null) {
          const maxTol = refImages.length > 0 ? 2 : 6
          input.safety_tolerance = Math.max(0, Math.min(maxTol, Math.round(params.safetyTolerance)))
        }
      }
    } else if (/flux-(?:fill|canny|depth)-pro$/i.test(lower)) {
      if (lower.endsWith('flux-fill-pro') && params.bflExpandPadding?.trim()) {
        input.outpaint = params.bflExpandPadding.trim()
      }
      if (params.steps != null) input.steps = Math.max(15, Math.min(50, Math.round(params.steps)))
      if (params.guidanceScale != null) input.guidance = params.guidanceScale
      if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
      if (params.safetyTolerance != null) {
        input.safety_tolerance = Math.max(1, Math.min(6, Math.round(params.safetyTolerance)))
      }
    } else if (/flux-(?:fill|canny|depth|redux)-(?:dev|schnell)$/i.test(lower)) {
      const isSchnell = /schnell$/i.test(lower)
      const n = Math.max(1, Math.min(4, Number(params.n) || 1))
      if (n > 1) input.num_outputs = n
      if (params.steps != null) {
        input.num_inference_steps = Math.max(
          1,
          Math.min(isSchnell ? 4 : 50, Math.round(params.steps)),
        )
      }
      if (!isSchnell && params.guidanceScale != null) input.guidance = params.guidanceScale
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (/ultra/i.test(lower)) {
      // 11 §11.3.1.4：flux-1.1-pro-ultra(-finetuned) 无 prompt_upsampling、无 output_quality、无 webp
      if (params.raw != null) input.raw = params.raw
      if (params.imagePromptStrength != null) input.image_prompt_strength = params.imagePromptStrength
      if (/finetuned$/i.test(lower)) {
        if (!params.bflFinetuneId?.trim() && !extra.finetune_id) {
          throw new ApiError(
            'configuration',
            tr(
              'black-forest-labs/flux-1.1-pro-ultra-finetuned 必填 finetune_id',
              'black-forest-labs/flux-1.1-pro-ultra-finetuned requires finetune_id.',
            ),
          )
        }
        if (params.bflFinetuneId?.trim()) input.finetune_id = params.bflFinetuneId.trim()
        if (params.bflFinetuneStrength != null) {
          input.finetune_strength = Math.max(0, Math.min(2, params.bflFinetuneStrength))
        }
      }
      if (params.safetyTolerance != null) {
        input.safety_tolerance = Math.max(1, Math.min(6, Math.round(params.safetyTolerance)))
      }
    } else if (/flux-1\.1-pro$/i.test(lower)) {
      if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
      if (params.safetyTolerance != null) {
        input.safety_tolerance = Math.max(1, Math.min(6, Math.round(params.safetyTolerance)))
      }
    } else {
      // flux-schnell / flux-schnell-lora / flux-dev / flux-dev-lora / flux-krea-dev
      const isSchnell = /schnell/i.test(lower)
      const n = Math.max(1, Math.min(4, Number(params.n) || 1))
      if (n > 1) input.num_outputs = n
      if (params.steps != null) {
        input.num_inference_steps = Math.max(
          1,
          Math.min(isSchnell ? 4 : 50, Math.round(params.steps)),
        )
      }
      if (!isSchnell && params.guidanceScale != null) {
        input.guidance = Math.max(0, Math.min(10, params.guidanceScale))
      }
      if (!isSchnell && params.strength != null && refImages.length > 0) {
        input.prompt_strength = Math.max(0, Math.min(1, params.strength))
      }
      if (/lora/i.test(lower) && params.bflFinetuneId?.trim()) {
        input.lora_weights = params.bflFinetuneId.trim()
        if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      }
      if ((params.seed != null || input.lora_weights) && extra.go_fast === undefined) {
        warnings.push(
          tr(
            '提示：FLUX.1 默认开启 go_fast=true（fp8 量化），可能导致固定 seed 复现漂移且 lora_scale 自动按 1.5× 放大；如需严格复现或精确权重可在 Extra JSON 设 {"go_fast": false}',
            'Note: FLUX.1 defaults to go_fast=true (fp8), which can make fixed seeds non-deterministic and scale lora_scale by 1.5x; set {"go_fast": false} in Extra JSON for exact reproducibility.',
          ),
        )
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    }
  },
}

const sd35ReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isSd35,
  apply: ({ ctx, input }) => {
    const { params, refImages } = ctx
    if (params.guidanceScale != null) input.cfg = Math.max(1, Math.min(10, params.guidanceScale))
    if (params.strength != null && refImages.length > 0) input.prompt_strength = params.strength
  },
}

const zImageReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isZImage,
  apply: ({ ctx, lower, input }) => {
    const { params } = ctx
    if (params.steps != null) {
      input.num_inference_steps = Math.max(1, Math.min(50, Math.round(params.steps)))
    }
    if (params.guidanceScale != null) {
      input.guidance_scale = Math.max(0, Math.min(20, params.guidanceScale))
    }
    if (/img2img/i.test(lower) && params.strength != null) {
      input.strength = Math.max(0, Math.min(1, params.strength))
    }
    if (params.bflFinetuneId?.trim() && /(?:lora|img2img|inpaint|controlnet)/i.test(lower)) {
      const urlsList = params.bflFinetuneId
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      // 11 §11.3.9.2 B：inpaint / controlnet 的 Cog Schema 声明 lora_weights 为 string、lora_scales 为 number（传数组报 422）
      if (/(?:inpaint|controlnet)/i.test(lower)) {
        input.lora_weights = urlsList[0]
        if (params.bflFinetuneStrength != null) input.lora_scales = params.bflFinetuneStrength
      } else {
        input.lora_weights = urlsList
        if (params.bflFinetuneStrength != null) {
          input.lora_scales = urlsList.map(() => params.bflFinetuneStrength!)
        }
      }
    }
  },
}

const prunaAndHiDreamReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isHiDream || f.isPrunaPImage,
  apply: ({ ctx, lower, f, input, extra }) => {
    const { params } = ctx
    if (f.isHiDream) {
      // 11 §11.3.9.3：speed_mode 必须原样含 Emoji
      if (params.renderingSpeed && REPLICATE_HIDREAM_SPEED_MODES.includes(params.renderingSpeed)) {
        input.speed_mode = params.renderingSpeed
      }
      return
    }
    if (lower === 'prunaai/p-image-ideogram') {
      if (params.thinkingLevel) input.thinking = params.thinkingLevel
      if (params.resolution) input.image_size = params.resolution.toUpperCase()
      if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
    } else if (/^prunaai\/p-image(?:-lora)?$/i.test(lower)) {
      if (params.promptExtend != null) input.prompt_upsampling = params.promptExtend
      if (params.bflFinetuneId?.trim()) {
        input.lora_weights = params.bflFinetuneId.trim()
        if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (/^prunaai\/p-image-edit(?:-lora)?$/i.test(lower)) {
      if (lower.endsWith('-lora')) {
        if (!params.bflFinetuneId?.trim() && !extra.lora_weights) {
          throw new ApiError(
            'configuration',
            tr(
              'prunaai/p-image-edit-lora 必填 lora_weights',
              'prunaai/p-image-edit-lora requires lora_weights.',
            ),
          )
        }
        if (params.bflFinetuneId?.trim()) input.lora_weights = params.bflFinetuneId.trim()
        if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (lower === 'prunaai/flux-fast' || lower === 'prunaai/flux-kontext-fast') {
      if (params.steps != null) input.num_inference_steps = Math.round(params.steps)
      if (lower === 'prunaai/flux-fast' && params.guidanceScale != null) {
        input.guidance = params.guidanceScale
      }
      if (params.renderingSpeed) input.speed_mode = params.renderingSpeed
    }
  },
}

const briaReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isBria,
  apply: ({ ctx, lower, input }) => {
    const { params } = ctx
    if (/^bria\/(?:image-3\.2|fibo|fibo-edit)$/i.test(lower)) {
      if (params.guidanceScale != null) {
        // 11 §11.3.9.4：OpenAPI 硬性约束 minimum: 3, maximum: 5（越界即报 422）
        const clamped = Math.max(3, Math.min(5, params.guidanceScale))
        input.guidance_scale = /^bria\/fibo/i.test(lower) ? Math.round(clamped) : clamped
      }
    }
    if (lower === 'bria/image-3.2' && params.promptExtend != null) {
      input.prompt_enhancement = params.promptExtend
    }
    if (lower === 'bria/product-packshot' && params.bgColor?.trim()) {
      input.background_color = params.bgColor.trim()
    }
    // 11 §11.3.9.4 C：bria/genfill 将 negative_prompt 列为 required，缺省时显式传 ""
    if (lower === 'bria/genfill') {
      input.negative_prompt = params.negativePrompt?.trim() || ''
    }
  },
}

const klingReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isKling,
  apply: ({ ctx, input }) => {
    const { params } = ctx
    if (params.resolution) input.resolution = params.resolution.toLowerCase()
    const isSeries = params.sequentialMode === 'auto'
    if (isSeries) {
      input.result_type = 'series'
      if (params.maxImages != null) {
        const amt = Math.round(params.maxImages)
        // 11 §11.3.10.1：series_amount 为 0 或 2–10（不含 1）
        input.series_amount = amt <= 0 ? 0 : Math.max(2, Math.min(10, amt))
      }
    } else {
      if (params.sequentialMode === 'disabled') input.result_type = 'single'
      const n = Math.max(1, Math.min(9, Number(params.n) || 1))
      if (n > 1) input.num_images = n
    }
  },
}

const kreaReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isKrea,
  apply: ({ ctx, lower, input }) => {
    const { params } = ctx
    if (lower === 'krea/krea-3') {
      if (params.resolution) input.resolution = params.resolution.toLowerCase()
      if (params.thinkingLevel) {
        input.thinking_mode = params.thinkingLevel === 'high' ? 'high' : 'fast'
      }
    } else {
      if (params.style) input.creativity = params.style.toLowerCase()
      if (params.strength != null) {
        input.style_reference_strength = Math.max(0, Math.min(1, params.strength))
      }
    }
  },
}

const riverflowReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isRiverflow,
  apply: ({ ctx, f, input }) => {
    const { params } = ctx
    if (params.resolution) {
      const r = params.resolution.toUpperCase()
      // 11 §11.3.10.3：Riverflow Fast 最高 2K，不支持 4K
      input.resolution = f.isRiverflowFast && r === '4K' ? '2K' : r
    }
    if (params.thinkingLevel) {
      const tl = params.thinkingLevel.toLowerCase()
      input.thinking_level = f.isRiverflowFast && tl === 'xhigh' ? 'high' : tl
    }
    if (params.background) {
      input.background = params.background === 'opaque' ? 'original' : params.background
      if (input.background === 'solid' && params.bgColor?.trim()) {
        input.background_color = params.bgColor.trim()
      }
    }
    if (params.promptExtend != null) input.enhance_prompt = params.promptExtend
  },
}

const hunyuanReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isHunyuan,
  apply: ({ ctx, input }) => {
    if (ctx.params.disableSafetyChecker != null) {
      input.disable_safety_checker = ctx.params.disableSafetyChecker
    }
  },
}

const minimax01ReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isMiniMax01,
  apply: ({ ctx, input }) => {
    const { params } = ctx
    const n = Math.max(1, Math.min(9, Number(params.n) || 1))
    if (n > 1) input.number_of_images = n
    if (params.promptExtend != null) input.prompt_optimizer = params.promptExtend
  },
}

const lucidOriginReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isLucidOrigin,
  apply: ({ ctx, input }) => {
    const { params } = ctx
    if (params.quality) input.generation_mode = params.quality === 'ultra' ? 'ultra' : 'standard'
    const n = Math.max(1, Math.min(8, Number(params.n) || 1))
    if (n > 1) input.num_images = n
    if (params.style) input.style = params.style
    if (params.promptExtend != null) input.prompt_enhance = params.promptExtend
  },
}

const runwayGen4ReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isRunwayGen4,
  apply: ({ ctx, input }) => {
    if (ctx.params.resolution) input.resolution = ctx.params.resolution.toLowerCase()
  },
}

const qwenReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isQwen,
  apply: ({ ctx, lower, f, input }) => {
    const { params, refImages } = ctx
    if (f.isQwenLayered) {
      if (params.maxImages != null) {
        input.num_layers = Math.max(2, Math.min(8, Math.round(params.maxImages)))
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else if (f.isQwenGen23) {
      if (params.promptExtend != null) input.enable_prompt_expansion = params.promptExtend
      if (refImages.length > 0 && (!params.ratio || params.ratio === 'auto')) {
        input.match_input_image = true
      }
    } else if (f.isQwen21Lora) {
      const n = Math.max(1, Math.min(4, Number(params.n) || 1))
      if (n > 1) input.num_outputs = n
      if (params.steps != null) {
        input.num_inference_steps = Math.max(1, Math.min(100, Math.round(params.steps)))
      }
      // 11 §11.3.6.5 B：qwen-image-2.1-lora 使用 guidance_scale（默认 1，>1 时负向词才生效）
      if (params.guidanceScale != null) {
        input.guidance_scale = Math.max(1, Math.min(10, params.guidanceScale))
      }
      if (params.bflFinetuneId?.trim()) {
        input.lora = params.bflFinetuneId.trim()
        if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      }
    } else if (f.isQwenEdit) {
      // 11 §11.3.6.3：qwen-image-edit* 无 enhance_prompt 字段（传必报 422）
      if (lower === 'qwen/qwen-edit-multiangle') {
        if (params.steps != null) {
          input.num_inference_steps = Math.max(1, Math.min(40, Math.round(params.steps)))
        }
        if (params.guidanceScale != null) input.true_guidance_scale = params.guidanceScale
      }
      if (/2511|plus-lora|multiangle/i.test(lower) && params.bflFinetuneId?.trim()) {
        const loraUrl = params.bflFinetuneId.trim()
        if (/plus-lora/i.test(lower) && /\.(?:zip|tar(?:\.gz)?)(?:\?|$)/i.test(loraUrl)) {
          throw new ApiError(
            'configuration',
            tr(
              'qwen/qwen-image-edit-plus-lora 底层缓存加载器不支持 .zip / .tar 压缩包，请直接传 .safetensors 直链或 HuggingFace 仓库 slug',
              'qwen/qwen-image-edit-plus-lora rejects .zip/.tar archives; pass a direct .safetensors URL or HuggingFace repo slug.',
            ),
          )
        }
        input.lora_weights = loraUrl
        if (params.bflFinetuneStrength != null) input.lora_scale = params.bflFinetuneStrength
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    } else {
      // qwen/qwen-image & qwen/qwen-image-2512
      if (params.promptExtend != null) input.enhance_prompt = params.promptExtend
      if (params.steps != null) {
        input.num_inference_steps = Math.max(1, Math.min(50, Math.round(params.steps)))
      }
      if (params.guidanceScale != null) {
        input.guidance = Math.max(0, Math.min(10, params.guidanceScale))
      }
      if (params.strength != null && refImages.length > 0) {
        input.strength = Math.max(0, Math.min(1, params.strength))
      }
      if (params.disableSafetyChecker != null) {
        input.disable_safety_checker = params.disableSafetyChecker
      }
    }
  },
}

const wan27ReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isWan27,
  apply: ({ ctx, input }) => {
    const { params, refImages } = ctx
    const seqOn = params.sequentialMode === 'auto'
    if (seqOn) input.image_set_mode = true
    // 11 §11.3.6.6：Replicate Wan 2.7 OpenAPI 硬性校验 num_outputs <= 4（即使开启 image_set_mode，超 4 必报 422）
    const n = Math.max(1, Math.min(4, Number(params.n) || 1))
    if (n > 1) input.num_outputs = n
    if (params.thinkingMode != null && !seqOn && refImages.length === 0) {
      input.thinking_mode = params.thinkingMode
    }
  },
}

const recraftReplicateCell: CellOverride<ReplicateCellState> = {
  matches: ({ f }) => f.isRecraft,
  apply: ({ ctx, lower, f, input }) => {
    const { params, refImages } = ctx
    if (f.isRecraftStyles) {
      if (params.styleMatch) input.style_match = params.styleMatch
      if (params.styleId?.trim() && refImages.length === 0) {
        input.style_id = params.styleId.trim()
        // 11 §11.3.5.4：recraft-v4-styles-pro OpenAPI 将 style_reference_images 误标为 required，仅用 style_id 时必须补传空数组 []
        if (lower === 'recraft-ai/recraft-v4-styles-pro') {
          input.style_reference_images = []
        }
      }
    } else if (/recraft-(?:v3|20b)/i.test(lower) && params.style) {
      input.style = params.style
    }
  },
}

const REPLICATE_FAMILY_CELLS: Record<string, CellOverride<ReplicateCellState>> = {
  'google:': nanoBananaReplicateCell,
  'openai:': gptReplicateCell,
  'volcengine:dreamina-3.1': dreamina31ReplicateCell,
  'volcengine:': seedreamReplicateCell,
  'ideogram:': ideogramReplicateCell,
  'xai:': grokReplicateCell,
  'bfl:': fluxReplicateCell,
  'diffusion:sd-kolors': sd35ReplicateCell,
  'dashscope:z-image-turbo': zImageReplicateCell,
  'prunaai:p-image': prunaAndHiDreamReplicateCell,
  'bria:commercial': briaReplicateCell,
  'kling:v4-fal': klingReplicateCell,
  'dashscope:kling-image': klingReplicateCell,
  'standalone:mai-krea': kreaReplicateCell,
  'sourceful:riverflow-v2': riverflowReplicateCell,
  'tencent:hunyuan-image': hunyuanReplicateCell,
  'minimax:image-01': minimax01ReplicateCell,
  'leonardoai:lucid-origin': lucidOriginReplicateCell,
  'runwayml:gen4-image': runwayGen4ReplicateCell,
  'dashscope:qwen-image': qwenReplicateCell,
  'dashscope:qwen-image-edit': qwenReplicateCell,
  'dashscope:wan-2.7': wan27ReplicateCell,
  'recraft:': recraftReplicateCell,
}

const REPLICATE_FAMILY_FALLBACKS: CellOverride<ReplicateCellState>[] = [
  nanoBananaReplicateCell,
  gptReplicateCell,
  dreamina31ReplicateCell,
  seedreamReplicateCell,
  ideogramReplicateCell,
  grokReplicateCell,
  fluxReplicateCell,
  sd35ReplicateCell,
  zImageReplicateCell,
  prunaAndHiDreamReplicateCell,
  briaReplicateCell,
  klingReplicateCell,
  kreaReplicateCell,
  riverflowReplicateCell,
  hunyuanReplicateCell,
  minimax01ReplicateCell,
  lucidOriginReplicateCell,
  runwayGen4ReplicateCell,
  qwenReplicateCell,
  wan27ReplicateCell,
  recraftReplicateCell,
]

function applyReplicateSizing(
  ctx: GenerateContext,
  lower: string,
  f: ReplicateFlags,
  input: Record<string, unknown>,
): void {
  const { model, params, refImages, markup } = ctx
  if (f.isWan27) {
    const isPro = /pro$/i.test(lower)
    const rawSize =
      params.size?.trim().replace(/x/gi, '*') ||
      (params.resolution ? params.resolution.toUpperCase() : '')
    if (rawSize) {
      const normalized = /^[124]k$/i.test(rawSize) ? rawSize.toUpperCase() : rawSize
      const is4kChoice = REPLICATE_WAN27_PRO_4K_SIZES.has(normalized)
      const isValid = REPLICATE_WAN27_STD_SIZES.has(normalized) || (isPro && is4kChoice)
      if (!isValid) {
        throw new ApiError(
          'configuration',
          tr(
            `Replicate ${model} 的 size 为严格封闭星号枚举（标准 12 项 / Pro 18 项），"${rawSize}" 不在白名单内会触发 HTTP 422（16:9 请用 1280*720 / 2048*1152 或 Pro 4096*2304）`,
            `Replicate ${model} enforces a strict closed size enum ("${rawSize}" triggers HTTP 422; use e.g. 2K, 2048*1152, or 4096*2304 on Pro).`,
          ),
        )
      }
      if (is4kChoice && (refImages.length > 0 || params.sequentialMode === 'auto')) {
        throw new ApiError(
          'configuration',
          tr(
            'Replicate wan-2.7-image-pro 的 4K 尺寸仅支持纯文生图单图模式（无参考图且关闭连贯套图），请改用 2K 或 1K',
            'Replicate wan-2.7-image-pro 4K sizes are pure text-to-image only (no images & image_set_mode=false). Use 2K or 1K.',
          ),
        )
      }
      input.size = normalized
    }
  } else if (f.isDreamina31) {
    if (params.size?.trim()) {
      const d = parseWxH(params.size)
      if (d) {
        input.aspect_ratio = 'custom'
        input.width = Math.max(512, Math.min(3024, d.width))
        input.height = Math.max(512, Math.min(3024, d.height))
      }
    } else {
      if (params.resolution) input.resolution = params.resolution.toUpperCase()
      if (params.ratio && params.ratio !== 'auto') input.aspect_ratio = params.ratio
    }
  } else if (f.isSeedream) {
    const isSeedream3 = /seedream-3\b/i.test(lower)
    if (isSeedream3) {
      if (params.size?.trim()) {
        const d = parseWxH(params.size)
        if (d) {
          input.aspect_ratio = 'custom'
          input.width = Math.max(512, Math.min(2048, d.width))
          input.height = Math.max(512, Math.min(2048, d.height))
        }
      } else {
        if (params.ratio && params.ratio !== 'auto') input.aspect_ratio = params.ratio
        if (params.resolution) {
          const r = params.resolution.toLowerCase()
          input.size =
            r === 'small' || r === 'regular' || r === 'big'
              ? r
              : r === '2k' || r === '4k'
                ? 'big'
                : 'regular'
        }
      }
    } else {
      if (params.size?.trim() && /seedream-4/i.test(lower)) {
        const d = parseWxH(params.size)
        if (d) {
          input.size = 'custom'
          input.width = Math.max(1024, Math.min(4096, d.width))
          input.height = Math.max(1024, Math.min(4096, d.height))
        }
      } else {
        if (params.resolution) {
          const r = params.resolution.toLowerCase()
          if (/seedream-5-lite/i.test(lower)) {
            input.size = r === '3k' ? '3K' : '2K'
          } else if (/seedream-5-pro/i.test(lower)) {
            if (f.isSeedreamDecompose) {
              input.size = r === 'auto' ? 'auto' : r === '1.5k' ? '1.5K' : r === '1k' ? '1K' : '2K'
            } else {
              input.size = r === '1k' ? '1K' : '2K'
            }
          } else {
            input.size = r.toUpperCase()
          }
        }
        if (!f.isSeedreamDecompose) {
          if (params.ratio && params.ratio !== 'auto') {
            input.aspect_ratio = params.ratio
          } else if (refImages.length > 0) {
            input.aspect_ratio = 'match_input_image'
          }
        }
      }
    }
  } else if (f.isRecraft) {
    // 11 §11.3.5：Recraft 中非 "Not set" 的 aspect_ratio 会覆写 size，两者不同时传
    if (params.size?.trim()) {
      input.size = params.size.trim()
    } else if (params.ratio && params.ratio !== 'auto' && params.ratio !== 'Not set') {
      input.aspect_ratio = params.ratio
    }
  } else if (f.isIdeogram) {
    if (f.isIdeogram45) {
      // 11 §11.3.4.2 B：ideogram-4-5 仅支持 8 项 1K 枚举；无源图纯文生图仅支持 source / 1024x1024
      if (!markup && params.size?.trim()) {
        const sz = params.size.trim().toLowerCase()
        if (!REPLICATE_IDEOGRAM_45_SIZES.has(sz)) {
          throw new ApiError(
            'configuration',
            tr(
              `ideogram-4-5 仅支持 8 项 1K 尺寸枚举（source / 1024x1024 / 1280x896 等，不支持 auto/2K/4K），"${params.size}" 会触发 HTTP 422`,
              `ideogram-4-5 only accepts 8 1K size presets (no auto/2K/4K); "${params.size}" triggers HTTP 422.`,
            ),
          )
        }
        if (refImages.length === 0 && sz !== 'source' && sz !== '1024x1024') {
          throw new ApiError(
            'configuration',
            tr(
              `ideogram-4-5 在无参考图（纯文生图）模式下仅支持 size="source" 或 "1024x1024"，非方图尺寸 "${sz}" 须传入 images 源图`,
              `ideogram-4-5 pure text-to-image only supports size="source" or "1024x1024" (non-square "${sz}" requires input images).`,
            ),
          )
        }
        input.size = sz
      }
    } else if (f.isIdeogram46) {
      // 11 §11.3.4.2 B：ideogram-4-6 中 size="source" 必须提供 images 源图
      if (!markup && params.size?.trim()) {
        const sz = params.size.trim().toLowerCase()
        if (sz === 'source' && refImages.length === 0) {
          throw new ApiError(
            'configuration',
            tr(
              'ideogram-4-6 的 size="source" 必须配合参考图 images 使用；纯文生图请改用 "auto" / "auto_2k" / "auto_4k" 或精确像素枚举',
              'ideogram-4-6 size="source" requires input images; use "auto", "auto_2k", "auto_4k", or pixel dimensions for text-to-image.',
            ),
          )
        }
        input.size = sz
      }
    } else if (f.isIdeogramV4Base) {
      if (params.size?.trim()) input.resolution = params.size.trim()
    } else if (!f.isIdeogramLayerize && !f.isIdeogramPreciseEdit) {
      // Ideogram V3 & ideogram-character：resolution 优先级高于 aspect_ratio
      if (params.size?.trim()) {
        input.resolution = params.size.trim()
      } else if (params.ratio && params.ratio !== 'auto') {
        input.aspect_ratio = params.ratio
      }
    }
  } else if (f.isFlux3KleinLora) {
    const d = parseWxH(params.size)
    if (d) {
      input.width = Math.max(64, Math.min(4096, d.width))
      input.height = Math.max(64, Math.min(4096, d.height))
    }
  } else if (f.isZImage) {
    // 11 §11.3.9.2：z-image-turbo-img2img 无 width/height，其余变体仅 width/height 生效
    if (!/img2img/i.test(lower)) {
      const d = parseWxH(params.size)
      if (d) {
        input.width = Math.max(64, Math.min(2048, d.width))
        input.height = Math.max(64, Math.min(2048, d.height))
      }
    }
  } else if (f.isHiDream) {
    if (params.size?.trim() && REPLICATE_HIDREAM_RESOLUTIONS.includes(params.size.trim())) {
      input.resolution = params.size.trim()
    }
  } else if (f.isPrunaPImage) {
    if (/p-image-try-on$/i.test(lower)) {
      // 无 aspect_ratio
    } else if (params.size?.trim() && /^prunaai\/p-image(?:-lora|-ideogram)?$/i.test(lower)) {
      const d = parseWxH(params.size)
      if (d) {
        const maxEdge = /ideogram/i.test(lower) ? 2560 : 1440
        const minEdge = /ideogram/i.test(lower) ? 64 : 256
        input.aspect_ratio = 'custom'
        input.width = Math.max(minEdge, Math.min(maxEdge, Math.round(d.width / 16) * 16))
        input.height = Math.max(minEdge, Math.min(maxEdge, Math.round(d.height / 16) * 16))
      }
    } else if (params.ratio && params.ratio !== 'auto') {
      input.aspect_ratio = params.ratio
    } else if (refImages.length > 0 && /(?:p-image-edit|flux-kontext-fast)/i.test(lower)) {
      input.aspect_ratio = 'match_input_image'
    }
  } else if (f.isBria) {
    // 11 §11.3.9.4：仅 image-3.2 / fibo / expand-image 有 aspect_ratio；image-3.2 & fibo 严禁传 "none"
    if (/^bria\/(?:image-3\.2|fibo|expand-image)$/i.test(lower)) {
      if (
        params.ratio &&
        params.ratio !== 'auto' &&
        (lower === 'bria/expand-image' || params.ratio.toLowerCase() !== 'none')
      ) {
        input.aspect_ratio = params.ratio
      }
    }
  } else if (f.isQuiverArrow || f.isQwenLayered) {
    // 无尺寸参数
  } else if (f.isFlux31 && params.size?.trim()) {
    // 11 §11.3.1.8 A：FLUX 3.1 成对传 width/height（177–16384，无 16 倍数限制），覆盖 resolution 与 aspect_ratio
    const d = parseWxH(params.size)
    if (d) {
      input.width = Math.max(177, Math.min(16384, d.width))
      input.height = Math.max(177, Math.min(16384, d.height))
    }
  } else if (
    params.size?.trim() &&
    (f.isFlux2 || /flux-1\.1-pro$/i.test(lower) || /qwen-image-2512$/i.test(lower))
  ) {
    const d = parseWxH(params.size)
    if (d) {
      input.aspect_ratio = 'custom'
      input.width = d.width
      input.height = d.height
    }
  } else if (f.isQwen21Lora && params.size?.trim()) {
    const d = parseWxH(params.size)
    if (d) {
      input.width = Math.max(64, Math.round(d.width / 32) * 32)
      input.height = Math.max(64, Math.round(d.height / 32) * 32)
    }
  } else if (f.isGpt) {
    if (params.size?.trim()) {
      input.aspect_ratio = params.size.trim()
    } else if (params.ratio && params.ratio !== 'auto') {
      const resLower = String(params.resolution || '').toLowerCase()
      const mappedPx =
        params.outputFormat !== 'gif' ? REPLICATE_GPT_PIXEL_BY_RES[resLower]?.[params.ratio] : undefined
      input.aspect_ratio = mappedPx || params.ratio
    } else if (params.ratio === 'auto') {
      input.aspect_ratio = 'auto'
    }
  } else {
    const isMatchInputSupported =
      f.isFluxKontext ||
      f.isFlux2 ||
      f.isNanoBanana ||
      /qwen-image-edit-(?:plus|2511)/i.test(lower)
    const isAutoRatioModel = f.isFlux3 || f.isGrok || f.isKling || f.isKrea || f.isRiverflow
    if (params.ratio && params.ratio !== 'auto') {
      input.aspect_ratio = params.ratio
    } else if (
      isMatchInputSupported &&
      refImages.length > 0 &&
      !/flux-(?:fill|canny|depth|redux)/i.test(lower)
    ) {
      input.aspect_ratio = 'match_input_image'
    } else if (isAutoRatioModel && params.ratio === 'auto') {
      input.aspect_ratio = 'auto'
    }
  }
}

/**
 * 聚合网关 4：Replicate 原生驱动（完整对齐 11-replicate.md 2026-12 规范）
 * - is_official: false 版本自动解析（GET /v1/models/{owner}/{name} -> latest_version.id）
 * - POST /v1/files 使用 `content` 字段上传 >180KB 图片（上限 100MB）
 * - Prefer: wait=60 双状态码（HTTP 201 文件提前返回 / HTTP 202 强制轮询至 4 终态）+ Cancel-After 保护
 * - 通过 `REPLICATE_FAMILY_CELLS` 稀疏映射表精准适配全站 50+ 主流模型 Schema、13+ 参考图键名、黑白反色蒙版与防 422 字段白名单裁剪
 */
export async function executeReplicate(
  ctx: GenerateContext,
  specId?: string | null,
): Promise<AdapterResult> {
  const { provider, model, refImages, markup, params, signal } = ctx
  const cleanModel = model.trim().replace(/^\/+/, '')
  const lower = cleanModel.toLowerCase().split(':')[0]

  // 0) 404 已下架模型与音视频同名模型前置拦截
  const guard = checkReplicateModelGuard(cleanModel)
  validateGptImage26Constraints(ctx)
  validateNanoBanana3Constraints(ctx)

  const prompt = resolveGeminiEffectivePrompt(ctx)
  const rawExtra = mergeExtraOptions(ctx)
  const warnings: string[] = []
  if (guard.warning) warnings.push(guard.warning)

  // 从 extraOptions 分离外层 Envelope / Header 键，避免落入 input 触发 HTTP 422 Additional property
  const extra: Record<string, unknown> = {}
  let envelopeWebhook: string | undefined
  let envelopeWebhookFilter: string[] | undefined
  let envelopeVersionOverride: string | undefined
  let customPreferHeader: string | undefined
  let customCancelAfterHeader: string | undefined
  for (const [k, v] of Object.entries(rawExtra)) {
    if (k === 'webhook' && typeof v === 'string' && v.trim()) {
      envelopeWebhook = v.trim()
    } else if (k === 'webhook_events_filter' && Array.isArray(v)) {
      const validEvents = v.filter(
        (e): e is string => typeof e === 'string' && REPLICATE_WEBHOOK_EVENTS.has(e),
      )
      if (validEvents.length > 0) envelopeWebhookFilter = validEvents
    } else if (k === 'version' && typeof v === 'string' && v.trim()) {
      envelopeVersionOverride = v.trim()
    } else if (k.toLowerCase() === 'prefer' && typeof v === 'string' && v.trim()) {
      customPreferHeader = v.trim()
    } else if (
      (k.toLowerCase() === 'cancel-after' || k.toLowerCase() === 'cancel_after') &&
      (typeof v === 'string' || typeof v === 'number') &&
      String(v).trim()
    ) {
      customCancelAfterHeader = String(v).trim()
    } else if (k === 'stream') {
      // 11 §11.1.3：Envelope 顶层 stream 已弃用，静默忽略防 422
    } else {
      extra[k] = v
    }
  }

  const f = classifyReplicateModel(model, lower, params, specId)

  // 11 §11.3.10.3：riverflow-v2.5-pro 高思考档官方建议超时上限留足至 10 分钟（600s）
  const baseTimeoutMs = resolveGeminiTimeoutMs(ctx)
  const timeoutMs =
    f.isRiverflowPro &&
    (params.thinkingLevel === 'high' || params.thinkingLevel === 'xhigh' || !params.thinkingLevel)
      ? Math.max(baseTimeoutMs, 600_000)
      : baseTimeoutMs
  const cancelAfterSec = Math.max(5, Math.min(86400, Math.ceil(timeoutMs / 1000)))

  const headers: Record<string, string> = {
    ...buildAuthHeaders(provider),
    Prefer: customPreferHeader || 'wait=60',
    'Cancel-After': customCancelAfterHeader || `${cancelAfterSec}s`,
  }

  // GPT Image 2.6 SVG 仅限纯文生图（11 §11.3.7.2）
  if (f.isGpt && isGptImage26(model) && params.outputFormat === 'svg' && refImages.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        'Replicate 上 openai/gpt-image-2.6 的 output_format="svg" 仅支持纯文生图，请清空参考图或改用 png/webp/gif（GIF 支持图生动图）',
        'On Replicate, openai/gpt-image-2.6 output_format="svg" is text-to-image only. Remove reference images or use png/webp/gif.',
      ),
    )
  }

  // 构建 input（注意无 prompt 或文本键名为 instruction / description 的特殊模型！）
  const input: Record<string, unknown> = {}
  const isPromptlessBria = /^bria\/(?:eraser|remove-background|product-packshot)$/i.test(lower)
  if (f.isRiverflow) {
    const inst = prompt.trim()
    if (inst.length < 2) {
      throw new ApiError(
        'configuration',
        tr(
          'Sourceful Riverflow 2.5 必填 instruction 字段且长度不少于 2 个字符（严禁传 prompt）',
          'Sourceful Riverflow 2.5 requires instruction (>= 2 chars) and rejects prompt.',
        ),
      )
    }
    input.instruction = inst
  } else if (lower === 'bria/fibo-edit') {
    if (prompt.trim()) input.instruction = prompt.trim()
  } else if (f.isQwenLayered) {
    if (prompt.trim()) input.description = prompt.trim()
  } else if (f.isFluxRedux || isPromptlessBria) {
    // 11 §11.3.1.7 C & §11.3.9.4 C：flux-redux-* 与 bria/{eraser,remove-background,product-packshot} 无 prompt 字段，传必报 422
  } else if (
    (f.isIdeogramLayerize ||
      lower === 'bria/expand-image' ||
      lower === 'prunaai/p-image-try-on' ||
      lower === 'qwen/qwen-edit-multiangle' ||
      f.isSeedreamDecompose) &&
    !prompt.trim()
  ) {
    // 可选 prompt 留空不传
  } else {
    input.prompt = prompt
  }

  // 1) 尺寸与比例
  applyReplicateSizing(ctx, lower, f, input)

  // 2) 各模型家族专属字段（通过稀疏二维表 REPLICATE_FAMILY_CELLS 按 specId 分发，严格白名单裁剪防 HTTP 422）
  const cellState: ReplicateCellState = { ctx, specId, lower, f, input, extra, warnings }
  const familyCell = resolveCellOverride(
    REPLICATE_FAMILY_CELLS,
    REPLICATE_FAMILY_FALLBACKS,
    cellState,
  )
  if (familyCell) {
    await familyCell.apply(cellState)
  } else {
    // 当 specId 命中外部键但对应模型归属子分支（如 prunaai/hidream-l1 或 prunaai/z-image），回退检查
    for (const fallback of REPLICATE_FAMILY_FALLBACKS) {
      if (fallback.matches?.(cellState)) {
        await fallback.apply(cellState)
        break
      }
    }
  }

  // 3) 输出格式与压缩质量（精准区分 jpg vs jpeg，严禁向无 output_format / output_quality 的模型发送！）
  const omitOutputFormat =
    f.isRecraft ||
    f.isIdeogram ||
    f.isGrok ||
    f.isWan27 ||
    f.isBria ||
    f.isKling ||
    f.isKrea ||
    f.isQuiverArrow ||
    f.isMiniMax01 ||
    f.isLucidOrigin ||
    f.isRunwayGen4 ||
    f.isDreamina31 ||
    f.isFlux3KleinLora ||
    f.isQwenGen23 ||
    /seedream-(?:3|4(?:\.5)?)$/i.test(lower) ||
    /^prunaai\/p-image(?:-(?:lora|edit(?:-lora)?))?$/i.test(lower)

  let effectiveOutputFormat = params.outputFormat?.toLowerCase() || ''
  if (f.banana3 && input.transparent_background === true) {
    // 11 §11.3.2.2 F：transparent_background=true 时强制输出 PNG
    effectiveOutputFormat = 'png'
    input.output_format = 'png'
  } else if (!omitOutputFormat && effectiveOutputFormat) {
    const keepJpeg = f.isGpt || /seedream-5/i.test(lower)
    const pngJpegOnly =
      f.isNanoBanana ||
      /seedream-5/i.test(lower) ||
      /flux-1\.1-pro-ultra/i.test(lower) ||
      /^black-forest-labs\/flux-kontext-(?:pro|max)$/i.test(lower) ||
      /^black-forest-labs\/flux-(?:fill|canny|depth)-pro$/i.test(lower)
    const pngWebpOnly = f.isQwen21Lora
    let wireFmt = !keepJpeg && effectiveOutputFormat === 'jpeg' ? 'jpg' : effectiveOutputFormat
    if (pngJpegOnly && wireFmt === 'webp') {
      wireFmt = keepJpeg ? 'jpeg' : 'jpg'
    } else if (pngWebpOnly && (wireFmt === 'jpg' || wireFmt === 'jpeg')) {
      wireFmt = 'png'
    }
    input.output_format = wireFmt
  }

  // 11 §11.3.9.1 / §11.3.1.4 / §11.3.1.5 / §11.3.1.7 / §11.3.10.3：严禁向 SD3.5 / Riverflow / Nano Banana / Seedream / FLUX Pro Commercial 传 output_quality
  const supportsOutputQuality =
    !omitOutputFormat &&
    !f.isGpt &&
    !f.isNanoBanana &&
    !f.isSeedream &&
    !f.isSd35 &&
    !f.isRiverflow &&
    !/flux-1\.1-pro-ultra/i.test(lower) &&
    !/^black-forest-labs\/flux-kontext-(?:pro|max)$/i.test(lower) &&
    !/^black-forest-labs\/flux-(?:fill|canny|depth)-pro$/i.test(lower) &&
    input.output_format !== 'png'
  if (supportsOutputQuality && params.outputCompression != null) {
    const minQ = f.isHiDream || f.isQwen21Lora ? 1 : 0
    input.output_quality = Math.max(minQ, Math.min(100, Math.round(params.outputCompression)))
  }

  // 4) Seed & Negative Prompt（严格白名单）
  const allowSeed =
    !f.isNanoBanana &&
    !f.isGrok &&
    !f.isRecraft &&
    !f.isGpt &&
    !f.isFlux3 &&
    !f.isIdeogramV4Base &&
    !f.isKling &&
    !f.isRiverflow &&
    !f.isQuiverArrow &&
    !f.isMiniMax01 &&
    !f.isLucidOrigin &&
    !(f.isSeedream && !/seedream-3$/i.test(lower)) &&
    !/^bria\/(?:eraser|remove-background|product-packshot)$/i.test(lower)
  if (allowSeed && params.seed != null) input.seed = params.seed

  const allowNegative =
    f.isSd35 ||
    (f.isQwen && !f.isQwenEdit && !f.isQwenLayered) ||
    lower === 'prunaai/z-image' ||
    lower === 'prunaai/hidream-l1-fast' ||
    lower === 'krea/krea-3' ||
    /^bria\/(?:image-3\.2|fibo|fibo-edit|expand-image|genfill)$/i.test(lower)
  if (allowNegative && params.negativePrompt?.trim()) {
    input.negative_prompt = params.negativePrompt.trim()
  }

  // 5) 参考图（>180KB 自动走 POST /v1/files [content] 上传防 413）& 蒙版
  const refSpec = resolveReplicateRefSpec(cleanModel, !!markup, f.isSeedreamDecompose)
  if (refSpec.required && refImages.length < (refSpec.minRefs ?? 1)) {
    throw new ApiError(
      'reference',
      tr(
        `Replicate 模型 ${cleanModel} 至少需要 ${refSpec.minRefs ?? 1} 张参考图才能执行`,
        `Replicate model ${cleanModel} requires at least ${refSpec.minRefs ?? 1} reference image(s).`,
      ),
    )
  }

  if (refImages.length > 0) {
    if (refSpec.field === 'none' || refSpec.maxRefs === 0) {
      warnings.push(
        tr(
          `Replicate 模型 ${cleanModel} 为纯文生图模型（不支持输入参考图），已自动忽略参考图防止 HTTP 422`,
          `Replicate ${cleanModel} is text-to-image only; ignored reference images to avoid HTTP 422.`,
        ),
      )
    } else {
      if (refImages.length > refSpec.maxRefs) {
        warnings.push(
          tr(
            `Replicate 模型 ${cleanModel} 最多支持 ${refSpec.maxRefs} 张参考图，已自动截取前 ${refSpec.maxRefs} 张`,
            `Replicate ${cleanModel} accepts up to ${refSpec.maxRefs} reference images; used the first ${refSpec.maxRefs}.`,
          ),
        )
      }
      const usedRefs = refImages.slice(0, refSpec.maxRefs)
      if (f.isIdeogramLayerize && usedRefs[0].blob.size > 10 * 1024 * 1024) {
        throw new ApiError(
          'reference',
          tr(
            'ideogram-ai/layerize 输入图大小不能超过 10 MB',
            'ideogram-ai/layerize requires flat_graphic_image <= 10 MB.',
          ),
        )
      }
      const urls = await Promise.all(
        usedRefs.map((img, i) => uploadReplicateFileIfNeeded(ctx, img, i)),
      )
      switch (refSpec.field) {
        case 'image_array':
          input.image = urls
          break
        case 'input_images':
        case 'images':
        case 'image_input':
        case 'reference_images':
        case 'init_images':
        case 'references':
        case 'style_reference_images':
          input[refSpec.field] = urls
          break
        case 'style_reference_urls_csv':
          input.style_reference_urls = urls.join(',')
          break
        case 'image_plus_reference_images':
          input.image = urls[0]
          if (urls.length > 1) input.reference_images = urls.slice(1)
          break
        case 'person_and_garment':
          input.person_image = urls[0]
          input.garment_images = urls.slice(1)
          break
        case 'character_reference_image':
          input.character_reference_image = urls[0]
          if (markup && urls.length > 1) input.image = urls[1]
          break
        default:
          input[refSpec.field] = urls[0]
          break
      }

      const supportsMask =
        f.isIdeogram45Or46 ||
        /^ideogram-ai\/ideogram-v3-/i.test(lower) ||
        f.isIdeogramCharacter ||
        f.isFlux31 ||
        /flux-fill/i.test(lower) ||
        /^bria\/(?:fibo-edit|eraser|genfill)$/i.test(lower) ||
        lower === 'prunaai/z-image-turbo-inpaint'
      if (markup && supportsMask) {
        const baseIdx = f.isIdeogramCharacter && urls.length > 1 ? 1 : 0
        const check = await validateMarkupOverlay(usedRefs[baseIdx].blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
        // 11 §11.4.3：Ideogram 全系黑改白保（反色），FLUX / Bria / Z-Image 白改黑保
        const maskBlob = f.isIdeogram
          ? await overlayToInvertedBinaryMaskBlob(markup.blob)
          : await overlayToBinaryMaskBlob(markup.blob)
        const maskUrl = await uploadReplicateFileIfNeeded(
          ctx,
          { blob: maskBlob, mime: 'image/png' },
          99,
        )
        if (lower === 'prunaai/z-image-turbo-inpaint') {
          input.mask_image = maskUrl
        } else {
          input.mask = maskUrl
        }
      }
    }
  }

  // Ideogram V4：prompt 与 json_prompt 严格互斥（11 §11.3.4.2 A）
  if (f.isIdeogramV4Base && typeof extra.json_prompt === 'string' && extra.json_prompt.trim()) {
    delete input.prompt
  }
  // Recraft V4 Styles：style_id 与参考图互斥（11 §11.3.5.4）
  if (
    f.isRecraftStyles &&
    (input.style_reference_urls ||
      (Array.isArray(input.style_reference_images) &&
        (input.style_reference_images as unknown[]).length > 0))
  ) {
    delete input.style_id
  }

  overlayExtraOntoBody(input, extra)

  // 解析 is_official: false 版本号（动态调用 GET /v1/models/{owner}/{name} 并缓存）
  const resolvedVersion =
    envelopeVersionOverride || (await resolveReplicateVersionIfUnofficial(ctx, cleanModel))
  const effectiveModelForEndpoint = resolvedVersion || cleanModel
  const url = resolveImageEndpoint(provider, effectiveModelForEndpoint, refImages.length > 0)

  const body: Record<string, unknown> = {
    ...(resolvedVersion ? { version: resolvedVersion } : {}),
    input,
    ...(envelopeWebhook ? { webhook: envelopeWebhook } : {}),
    ...(envelopeWebhookFilter ? { webhook_events_filter: envelopeWebhookFilter } : {}),
  }

  // 11 §11.3.10.3：Sourceful Riverflow 2.5 总请求体上限 4.5 MB 前置告警/拦截
  if (f.isRiverflow) {
    const bodyBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength
    if (bodyBytes > REPLICATE_RIVERFLOW_MAX_BODY_BYTES) {
      throw new ApiError(
        'reference',
        tr(
          `Sourceful Riverflow 2.5 总请求体 (${(bodyBytes / (1024 * 1024)).toFixed(2)} MB) 超过官方 4.5 MB 上限，请确保反代放行 POST /v1/files 或压缩参考图`,
          `Sourceful Riverflow 2.5 payload (${(bodyBytes / (1024 * 1024)).toFixed(2)} MB) exceeds the 4.5 MB limit; upload images via /v1/files or compress them.`,
        ),
      )
    }
  }

  let submitHttpStatus = 200
  let result = (await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs,
    hooks: replicateHooks,
    onResponseMeta: ({ status }) => {
      submitHttpStatus = status
    },
  })) as Record<string, unknown>

  // 11 §11.1.3 & §11.4.6：HTTP 201 且 output 已有完整图时直接返回；HTTP 202 强制轮询至 4 终态之一
  const initialImages = extractReplicateImages(result)
  if (submitHttpStatus === 201 && initialImages.length > 0 && result.data_removed !== true) {
    return buildAdapterResult(result, effectiveOutputFormat, warnings, { hooks: replicateHooks })
  }

  const shouldPoll = (statusVal: unknown, forceFirstPoll: boolean): boolean => {
    const s = String(statusVal || '')
    if (REPLICATE_TERMINAL_STATUSES.has(s)) return false
    return forceFirstPoll || s === 'starting' || s === 'processing'
  }

  const deadline = Date.now() + timeoutMs
  let pollAttempt = 0
  let forceInitial202Poll = submitHttpStatus === 202
  try {
    while (shouldPoll(result.status, forceInitial202Poll) && Date.now() < deadline) {
      forceInitial202Poll = false
      const rawGetUrl = (result.urls as Record<string, unknown> | undefined)?.get
      if (typeof rawGetUrl !== 'string') break
      const getUrl = rewriteReplicateProxyUrl(rawGetUrl, provider.baseURL)
      const waitMs = Math.min(3000, 1500 + pollAttempt * 500)
      pollAttempt += 1
      await sleepAbortable(waitMs, signal)
      result = (await requestJson(getUrl, {
        method: 'GET',
        headers: buildAuthHeaders(provider),
        signal,
        timeoutMs: 30000,
        hooks: replicateHooks,
      })) as Record<string, unknown>
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const rawCancelUrl = (result.urls as Record<string, unknown> | undefined)?.cancel
      if (typeof rawCancelUrl === 'string') {
        const cancelUrl = rewriteReplicateProxyUrl(rawCancelUrl, provider.baseURL)
        void requestJson(cancelUrl, {
          method: 'POST',
          headers: buildAuthHeaders(provider),
          timeoutMs: 5000,
        }).catch(() => {})
      }
    }
    throw err
  }

  const finalStatus = String(result.status || '')
  if (finalStatus === 'starting' || finalStatus === 'processing') {
    throw new ApiError('timeout', tr('Replicate 异步预测轮询超时', 'Replicate prediction timed out'))
  }
  if (finalStatus === 'failed' || finalStatus === 'canceled' || finalStatus === 'aborted') {
    throw new ApiError(
      'api',
      formatReplicateRuntimeError(finalStatus, result.error),
      safeSnippet(result),
    )
  }
  if (result.data_removed === true) {
    throw new ApiError(
      'api',
      tr(
        'Replicate 预测结果已超过 1 小时保留期并被自动清除（data_removed=true）',
        'Replicate prediction output expired past 1-hour retention and was removed (data_removed=true).',
      ),
      safeSnippet(result),
    )
  }
  return buildAdapterResult(result, effectiveOutputFormat, warnings, { hooks: replicateHooks })
}
