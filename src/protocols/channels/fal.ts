import { imageExtension } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isFalBackupHostUrl,
  isFalUrl,
  resolveFalEditModelPath,
  resolveImageEndpoint,
  rewriteFalQueueUrlHost,
} from '../endpoints'
import {
  clampGifDurationMs,
  clampGifFrames,
  computeImageSize,
  computeSeedreamSize,
  isNanoBanana3,
  parseGptImageModel,
} from '../gptImage'
import { overlayToBinaryMaskBlob, overlayToInvertedBinaryMaskBlob, validateMarkupOverlay } from '../maskCanvas'
import { ApiError, blobToDataUrl, requestJson, safeSnippet } from '../http'
import { extractFalImages, falHooks } from '../hooks/fal'
import {
  buildAdapterResult,
  isPlainObject,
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
import { resolveOpenAiPixelSize, validateGptImage26Constraints } from '../families/openai'
import { buildRecraftControls } from '../families/recraft'
import {
  checkFalLifecycleAndRealtimeGuard,
  extractFalExtraHeadersAndQuery,
  FAL_CDN_AUTO_UPLOAD_THRESHOLD_BYTES,
  FAL_FLUX3_ALLOWED_RATIOS,
  FAL_GPT26_SVG_MODELS,
  FAL_MAX_PAYLOAD_BYTES,
  parseFalBoundingBoxes,
  parseFalExpandPadding,
  parseFalIdeogramPalette,
  resolveFalRefSchema,
  shouldUpgradeFalToQueue,
  uploadFileToFalCdnV3,
} from './falHelpers'
import {
  applyMatchingCellOverrides,
  FAL_ENUM_SIZES,
  parseWxH,
  type CellOverride,
} from './shared'

export {
  checkFalLifecycleAndRealtimeGuard,
  extractFalMetadataSummary,
  parseFalBoundingBoxes,
  uploadFileToFalCdnV3,
} from './falHelpers'

interface FalEndpointFlags {
  banana3: boolean
  isGoogleTryOn: boolean
  isNanoBanana: boolean
  isNanoBananaLite: boolean
  isNanoBanana21: boolean
  isNanoBanana2: boolean
  isNanoBanana1: boolean
  isNb3Upsample: boolean
  isNb3SvgLayering: boolean
  isNb3LayerDecomp: boolean
  isNb3Segment: boolean
  isNb3Dense: boolean
  isNb3NoFormatSub: boolean
  isGpt: boolean
  isGpt26: boolean
  isSeedream: boolean
  isSeedreamLayerize: boolean
  isSeedream55: boolean
  isSeedream5Pro: boolean
  isSeedream5Flash: boolean
  isSeedream5Lite: boolean
  isSeedream45: boolean
  isSeedream4: boolean
  isSeedreamV5Gen: boolean
  isFlux3: boolean
  isFlux31: boolean
  isFlux3Klein: boolean
  isFlux3KleinBase: boolean
  isFlux2: boolean
  isFlux2Commercial: boolean
  isFlux2Outpaint: boolean
  isFlux2Flex: boolean
  isFlux2Max: boolean
  isFlux2TurboOrFlash: boolean
  isFlux2Klein: boolean
  isFlux2KleinBase: boolean
  isFlux2OpenEdit: boolean
  isFluxKontext: boolean
  isFluxKontextDev: boolean
  isFluxUltra: boolean
  isFluxPro1: boolean
  isFlux1Lora: boolean
  isFlux1Schnell: boolean
  isFlux1DevI2i: boolean
  isGrok: boolean
  isGrok20: boolean
  isGrokQualityT2i: boolean
  isQwen: boolean
  isQwen3: boolean
  isQwenLayered: boolean
  isWan27: boolean
  isWan26: boolean
  isZImage: boolean
  isZImageTurbo: boolean
  isIdeogram: boolean
  isIdeogramV3: boolean
  isIdeogramV3Transparent: boolean
  isIdeogramV3Reframe: boolean
  isIdeogramV3Edit: boolean
  isIdeogramV3Remix: boolean
  isIdeogramV3LayerizeText: boolean
  isIdeogramV45: boolean
  isIdeogramV46: boolean
  isIdeogramVector: boolean
  isIdeogramI2V: boolean
  isIdeogramV4Base: boolean
  isRecraft: boolean
  isRecraftV3: boolean
  isRecraftV4Style: boolean
  isRecraftCreateStyle: boolean
  isRecraftTool: boolean
  isHiDream: boolean
  isHiDreamO1: boolean
  isHiDreamO1Dev: boolean
  isHiDreamI1Fast: boolean
  isSd35: boolean
  isSd35Turbo: boolean
  isBria: boolean
  isBriaFibo2: boolean
  isBriaFibo2Edit: boolean
  isBriaFibo1: boolean
  isBriaHd: boolean
  isBriaReimagine: boolean
  isBriaProductShot: boolean
  isBriaRmbg: boolean
  isBriaGenfillV2: boolean
  isBriaEraser: boolean
  isMai27: boolean
  isKrea3: boolean
  isKrea3Edit: boolean
  isKlingV4: boolean
  isKlingV4Long: boolean
  isMiniMaxH3: boolean
  isMiniMaxH3Highspeed: boolean
  isMetaMuse: boolean
  isLumaUni1: boolean
  isLumaUni1Edit: boolean
  isHunyuanV3: boolean
  isHunyuanV3Instruct: boolean
  isErnie: boolean
  isErnieTurbo: boolean
  isBaiduUnlimitedSvg: boolean
}

function classifyFalEndpoint(resolvedPath: string, specId?: string | null): FalEndpointFlags {
  const lower = resolvedPath.toLowerCase()
  const hasSpec = specId !== undefined

  const banana3 = hasSpec ? specId === 'google:nano-banana-3' : isNanoBanana3(resolvedPath)
  const isGoogleTryOn = /^google\/virtual-try-on$/i.test(lower)
  const isNanoBanana =
    !isGoogleTryOn &&
    (hasSpec
      ? Boolean(
          specId?.startsWith('google:') &&
            !specId.startsWith('google:imagen') &&
            specId !== 'google:virtual-try-on',
        )
      : /nano[-_.]?banana|gemini-(?:25|3\.1)-flash-image/i.test(lower))
  const isNanoBananaLite = isNanoBanana && /nano[-_.]?banana[-_.]?lite/i.test(lower)
  const isNanoBanana21 = isNanoBanana && /nano[-_.]?banana[-_.]?2[-_.]1/i.test(lower)
  const isNanoBanana2 =
    isNanoBanana &&
    !isNanoBanana21 &&
    (/nano[-_.]?banana[-_.]?2(?=$|\/)/i.test(lower) || /gemini-3\.1-flash-image/i.test(lower))
  const isNanoBanana1 =
    isNanoBanana &&
    (/nano[-_.]?banana(?=$|\/edit$)/i.test(lower) || /gemini-25-flash-image/i.test(lower))
  const isNb3Upsample = banana3 && /\/upsample$/i.test(lower)
  const isNb3SvgLayering = banana3 && /\/svg-layering$/i.test(lower)
  const isNb3LayerDecomp = banana3 && /\/layer-decomposition$/i.test(lower)
  const isNb3Segment = banana3 && /\/segment$/i.test(lower)
  const isNb3Dense = banana3 && /\/dense-perception$/i.test(lower)
  const isNb3NoFormatSub = isNb3SvgLayering || isNb3LayerDecomp || isNb3Segment || isNb3Dense

  const isGpt = hasSpec ? Boolean(specId?.startsWith('openai:gpt-image')) : /gpt-image/i.test(lower)
  const gptInfo = parseGptImageModel(resolvedPath)
  const isGpt26 = isGpt && gptInfo?.major === 2 && gptInfo.minor === 6

  const isSeedream = hasSpec ? Boolean(specId?.startsWith('volcengine:')) : /seedream/i.test(lower)
  const isSeedreamLayerize = isSeedream && /\/layerize$/i.test(lower)
  const isSeedream55 = isSeedream && /\/v5\.5(?:\/|$)/i.test(lower)
  const isSeedream5Pro = isSeedream && /\/v5\/pro(?:\/|$)/i.test(lower)
  const isSeedream5Flash = isSeedream && /\/v5\/flash(?:\/|$)/i.test(lower)
  const isSeedream5Lite = isSeedream && /\/v5\/lite(?:\/|$)/i.test(lower)
  const isSeedream45 = isSeedream && /\/v4\.5(?:\/|$)/i.test(lower)
  const isSeedream4 = isSeedream && /\/v4(?:\/|$)/i.test(lower)
  const isSeedreamV5Gen = isSeedream55 || isSeedream5Pro || isSeedream5Flash

  const isFlux3 = hasSpec ? Boolean(specId?.startsWith('bfl:flux-3')) : /blackforestlabs\/flux-3/i.test(lower)
  const isFlux31 = isFlux3 && /flux-3\.1/i.test(lower)
  const isFlux3Klein = isFlux3 && /\/klein\//i.test(lower)
  const isFlux3KleinBase = isFlux3Klein && /\/base\//i.test(lower)
  const isFlux2 = hasSpec ? Boolean(specId?.startsWith('bfl:flux-2')) : /fal-ai\/flux-2/i.test(lower)
  const isFlux2Commercial = isFlux2 && /flux-2-(?:pro|flex|max)/i.test(lower)
  const isFlux2Outpaint = isFlux2 && /\/outpaint$/i.test(lower)
  const isFlux2Flex = isFlux2 && /flux-2-flex/i.test(lower)
  const isFlux2Max = isFlux2 && /flux-2-max/i.test(lower)
  const isFlux2TurboOrFlash = isFlux2 && /\/(?:turbo|flash)(?:\/|$)/i.test(lower)
  const isFlux2Klein = isFlux2 && /\/klein\//i.test(lower)
  const isFlux2KleinBase = isFlux2Klein && /\/base(?:\/|$)/i.test(lower)
  const isFlux2OpenEdit = isFlux2 && !isFlux2Commercial && /\/edit(?:\/|$)/i.test(lower)
  const isFluxKontext = hasSpec ? specId === 'bfl:flux-kontext' : /kontext/i.test(lower)
  const isFluxKontextDev = isFluxKontext && /flux-kontext(?:\/dev|-lora)/i.test(lower)
  const isFluxUltra = hasSpec ? specId === 'bfl:flux-1.1-ultra' : /v1\.1-ultra/i.test(lower)
  const isFluxPro1 = /fal-ai\/flux-pro(?:\/v1\.1)?$/i.test(lower)
  const isFlux1Lora = /^fal-ai\/flux-lora(?:\/|$)/i.test(lower)
  const isFlux1Schnell = /^fal-ai\/flux\/schnell$/i.test(lower)
  const isFlux1DevI2i = /^fal-ai\/flux\/dev\/image-to-image$/i.test(lower)

  const isGrok = hasSpec ? Boolean(specId?.startsWith('xai:')) : /grok-imagine/i.test(lower)
  const isGrok20 = isGrok && /\/v2\.0\//i.test(lower)
  const isGrokQualityT2i = isGrok && /\/quality\/text-to-image$/i.test(lower)

  const isQwen = /qwen-image/i.test(lower)
  const isQwen3 = /^alibaba\/qwen-image-3\//i.test(lower)
  const isQwenLayered = /^fal-ai\/qwen-image-layered$/i.test(lower)
  const isWan27 = /^fal-ai\/wan\/v2\.7\//i.test(lower)
  const isWan26 = /^wan\/v2\.6\//i.test(lower)
  const isZImage = /^fal-ai\/z-image\//i.test(lower)
  const isZImageTurbo = isZImage && /\/turbo(?:\/|$)/i.test(lower)

  const isIdeogram = hasSpec ? Boolean(specId?.startsWith('ideogram:')) : /ideogram/i.test(lower)
  const isIdeogramV3 = isIdeogram && /ideogram\/v3(?:\/|$)/i.test(lower)
  const isIdeogramV3Transparent = lower === 'fal-ai/ideogram/v3/generate-transparent'
  const isIdeogramV3Reframe = lower === 'fal-ai/ideogram/v3/reframe'
  const isIdeogramV3Edit = lower === 'fal-ai/ideogram/v3/edit'
  const isIdeogramV3Remix = lower === 'fal-ai/ideogram/v3/remix'
  const isIdeogramV3LayerizeText = lower === 'fal-ai/ideogram/v3/layerize-text'
  const isIdeogramV45 = /^ideogram\/v4\.5(?:\/|$)/i.test(lower)
  const isIdeogramV46 = /^ideogram\/v4\.6(?:\/|$)/i.test(lower)
  const isIdeogramVector = /^ideogram\/vector\//i.test(lower)
  const isIdeogramI2V = lower === 'ideogram/vector/image-to-vector'
  const isIdeogramV4Base =
    isIdeogram && /^ideogram\/v4(?:\/|$)/i.test(lower) && !isIdeogramV45 && !isIdeogramV46

  const isRecraft = hasSpec ? Boolean(specId?.startsWith('recraft:')) : /recraft/i.test(lower)
  const isRecraftV3 = isRecraft && /\/v3\//i.test(lower)
  const isRecraftV4Style = isRecraft && /^recraft\/v4\/style\//i.test(lower)
  const isRecraftCreateStyle = isRecraft && /create-style$/i.test(lower)
  const isRecraftTool =
    isRecraft && /(?:vectorize\/pro|remove-background|upscale\/crisp)$/i.test(lower)

  const isHiDream = /hidream/i.test(lower)
  const isHiDreamO1 = /^fal-ai\/hidream-o1-image(?:\/|$)/i.test(lower)
  const isHiDreamO1Dev = lower === 'fal-ai/hidream-o1-image/dev'
  const isHiDreamI1Fast = lower === 'fal-ai/hidream-i1-fast'
  const isSd35 = /stable-diffusion-v35/i.test(lower)
  const isSd35Turbo = isSd35 && /\/turbo$/i.test(lower)

  const isBria = /(?:^|\/)bria\//i.test(lower)
  const isBriaFibo2 = /^bria\/fibo-2\//i.test(lower)
  const isBriaFibo2Edit = lower === 'bria/fibo-2/edit'
  const isBriaFibo1 = lower === 'bria/fibo/generate'
  const isBriaHd = lower === 'fal-ai/bria/text-to-image/hd'
  const isBriaReimagine = lower === 'fal-ai/bria/reimagine'
  const isBriaProductShot = lower === 'fal-ai/bria/product-shot'
  const isBriaRmbg = lower === 'bria/rmbg-3' || lower === 'fal-ai/bria/background/remove'
  const isBriaGenfillV2 = lower === 'bria/genfill/v2'
  const isBriaEraser = lower === 'fal-ai/bria/eraser'

  // 13 §13.5.1：fal.ai 同时上架 microsoft/mai-image-2.7/* 与 microsoft/mai-image-2.7-flash/*（兼容 /2.7/flash/*）
  const isMai27 = /^microsoft\/mai-image-2\.7(?:-flash)?\//i.test(lower)
  const isKrea3 = /^krea\/v3\//i.test(lower)
  const isKrea3Edit = isKrea3 && /\/edit(?:\/|$)/i.test(lower)
  const isKlingV4 = /^kling\/v4\//i.test(lower)
  const isKlingV4Long = lower === 'kling/v4/long-image'
  const isMiniMaxH3 = /^minimax\/h3-image\//i.test(lower)
  const isMiniMaxH3Highspeed = isMiniMaxH3 && /\/highspeed\//i.test(lower)
  const isMetaMuse = /^meta\/muse-image\//i.test(lower)
  const isLumaUni1 = /^luma\/agent\/uni-1\//i.test(lower)
  const isLumaUni1Edit = isLumaUni1 && /\/edit$/i.test(lower)
  const isHunyuanV3 = /^fal-ai\/hunyuan-image\/v3\//i.test(lower)
  const isHunyuanV3Instruct = isHunyuanV3 && /\/instruct\//i.test(lower)
  const isErnie = /^fal-ai\/ernie-image(?:\/|$)/i.test(lower)
  const isErnieTurbo = isErnie && /\/turbo$/i.test(lower)
  const isBaiduUnlimitedSvg = lower === 'baidu/unlimited-svg'

  return {
    banana3,
    isGoogleTryOn,
    isNanoBanana,
    isNanoBananaLite,
    isNanoBanana21,
    isNanoBanana2,
    isNanoBanana1,
    isNb3Upsample,
    isNb3SvgLayering,
    isNb3LayerDecomp,
    isNb3Segment,
    isNb3Dense,
    isNb3NoFormatSub,
    isGpt,
    isGpt26,
    isSeedream,
    isSeedreamLayerize,
    isSeedream55,
    isSeedream5Pro,
    isSeedream5Flash,
    isSeedream5Lite,
    isSeedream45,
    isSeedream4,
    isSeedreamV5Gen,
    isFlux3,
    isFlux31,
    isFlux3Klein,
    isFlux3KleinBase,
    isFlux2,
    isFlux2Commercial,
    isFlux2Outpaint,
    isFlux2Flex,
    isFlux2Max,
    isFlux2TurboOrFlash,
    isFlux2Klein,
    isFlux2KleinBase,
    isFlux2OpenEdit,
    isFluxKontext,
    isFluxKontextDev,
    isFluxUltra,
    isFluxPro1,
    isFlux1Lora,
    isFlux1Schnell,
    isFlux1DevI2i,
    isGrok,
    isGrok20,
    isGrokQualityT2i,
    isQwen,
    isQwen3,
    isQwenLayered,
    isWan27,
    isWan26,
    isZImage,
    isZImageTurbo,
    isIdeogram,
    isIdeogramV3,
    isIdeogramV3Transparent,
    isIdeogramV3Reframe,
    isIdeogramV3Edit,
    isIdeogramV3Remix,
    isIdeogramV3LayerizeText,
    isIdeogramV45,
    isIdeogramV46,
    isIdeogramVector,
    isIdeogramI2V,
    isIdeogramV4Base,
    isRecraft,
    isRecraftV3,
    isRecraftV4Style,
    isRecraftCreateStyle,
    isRecraftTool,
    isHiDream,
    isHiDreamO1,
    isHiDreamO1Dev,
    isHiDreamI1Fast,
    isSd35,
    isSd35Turbo,
    isBria,
    isBriaFibo2,
    isBriaFibo2Edit,
    isBriaFibo1,
    isBriaHd,
    isBriaReimagine,
    isBriaProductShot,
    isBriaRmbg,
    isBriaGenfillV2,
    isBriaEraser,
    isMai27,
    isKrea3,
    isKrea3Edit,
    isKlingV4,
    isKlingV4Long,
    isMiniMaxH3,
    isMiniMaxH3Highspeed,
    isMetaMuse,
    isLumaUni1,
    isLumaUni1Edit,
    isHunyuanV3,
    isHunyuanV3Instruct,
    isErnie,
    isErnieTurbo,
    isBaiduUnlimitedSvg,
  }
}

interface FalFamilyCellState {
  ctx: GenerateContext
  specId?: string | null
  lower: string
  f: FalEndpointFlags
  body: Record<string, unknown>
  effectiveOutputFormat: string
  warnings: string[]
}

const nanoBananaFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isNanoBanana,
  apply: (state) => {
    const { ctx, f, body } = state
    const { params } = ctx
    if (!f.isNanoBanana1 && !f.isNb3Upsample && params.thinkingLevel) {
      const lv = params.thinkingLevel.trim().toLowerCase()
      if (f.isNanoBanana2 || f.isNanoBananaLite) {
        body.thinking_level = lv === 'high' ? 'high' : 'minimal'
      } else {
        body.thinking_level = lv
      }
    }
    if (
      !f.isNanoBanana1 &&
      !f.isNanoBananaLite &&
      !f.isNb3Upsample &&
      !f.isNb3LayerDecomp &&
      !f.isNb3Segment &&
      !f.isNb3Dense &&
      !f.isNb3SvgLayering
    ) {
      if (params.groundingSearch != null) body.enable_web_search = params.groundingSearch
      // 10 §10.2.2：enable_image_search 仅 Nano 2 与 Nano 3（& /edit）支持，Nano 2.1 无此字段！
      if ((f.isNanoBanana2 || f.banana3) && params.imageSearch != null) {
        body.enable_image_search = params.imageSearch
      }
    }
    if (params.safetyTolerance != null) {
      body.safety_tolerance = String(Math.max(1, Math.min(6, Math.round(params.safetyTolerance))))
    }
    if (f.banana3 && !f.isNb3NoFormatSub && !f.isNb3Upsample && params.background) {
      // 10 §10.2.2 勘误：严格使用 background（非 background_transparency），transparent 须配 output_format: "png"
      body.background = params.background
      if (params.background === 'transparent') {
        state.effectiveOutputFormat = 'png'
      }
    }
    if (f.isNb3LayerDecomp && params.maxImages != null) {
      body.num_layers = Math.max(3, Math.min(6, Math.round(params.maxImages)))
    }
  },
}

const gptFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isGpt,
  apply: (state) => {
    const { ctx, f, body } = state
    const { params, refImages } = ctx
    if (params.quality) body.quality = params.quality
    if (params.background) {
      body.background = params.background
      if (
        params.background === 'transparent' &&
        (!state.effectiveOutputFormat || state.effectiveOutputFormat === 'jpeg')
      ) {
        state.effectiveOutputFormat = 'png'
      }
    }
    // 10 §10.2.3 勘误：fal 上字段名为 reasoning_effort（非 complexity），且仅 GPT Image 2.6 支持
    if (f.isGpt26 && params.complexity) {
      body.reasoning_effort = params.complexity
    }
    if (
      (state.effectiveOutputFormat === 'jpeg' || state.effectiveOutputFormat === 'webp') &&
      params.outputCompression != null
    ) {
      body.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
    }
    if (f.isGpt26 && state.effectiveOutputFormat === 'gif') {
      const frames = params.frameCount != null ? clampGifFrames(params.frameCount) : 9
      if (params.frameCount != null) body.frame_count = frames
      if (params.frameDurationMs != null) {
        body.frame_duration_ms = clampGifDurationMs(params.frameDurationMs)
      }
      if (isPlainObject(body.image_size)) {
        const w = Number(body.image_size.width)
        const h = Number(body.image_size.height)
        if (w > 0 && h > 0 && w * h * frames > 8_294_400) {
          throw new ApiError(
            'configuration',
            tr(
              `fal GPT Image 2.6 GIF 总像素预算超限（${frames} 帧 × ${w}×${h} > 8,294,400），请减小尺寸或帧数`,
              `fal GPT Image 2.6 GIF pixel budget exceeded (${frames} frames × ${w}x${h} > 8,294,400).`,
            ),
          )
        }
      }
    }
    if (
      f.isGpt26 &&
      refImages.length === 0 &&
      state.effectiveOutputFormat === 'svg' &&
      params.svgModel?.trim()
    ) {
      const sm = params.svgModel.trim()
      if (FAL_GPT26_SVG_MODELS.has(sm)) {
        body.svg_model = sm
      }
    }
  },
}

const seedreamFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isSeedream,
  apply: (state) => {
    const { ctx, lower, f, body } = state
    const { params } = ctx
    const isSeedreamEdit = /\/edit$/i.test(lower)
    if (
      !f.isSeedreamLayerize &&
      params.background &&
      (f.isSeedream55 || (isSeedreamEdit && (f.isSeedream5Pro || f.isSeedream5Flash)))
    ) {
      body.background = params.background
      if (params.background === 'transparent') {
        state.effectiveOutputFormat = 'png'
      }
    }
    if (f.isSeedreamLayerize) {
      // 10 §10.2.4 B：max_images 与 enable_text_recognition 仅 v5.5/layerize 支持；enhance_prompt_mode 仅 v5/pro/layerize 支持
      if (f.isSeedream55) {
        if (params.maxImages != null) {
          body.max_images = Math.max(2, Math.min(100, Math.round(params.maxImages)))
        }
        if (params.textRecognition != null) {
          body.enable_text_recognition = params.textRecognition
        }
      } else if (f.isSeedream5Pro && params.optimizePromptMode) {
        body.enhance_prompt_mode = params.optimizePromptMode
      }
    } else {
      if ((f.isSeedream4 || f.isSeedream5Pro) && params.optimizePromptMode) {
        body.enhance_prompt_mode = params.optimizePromptMode
      }
      if (f.isSeedream5Lite) {
        if (params.sequentialMode === 'auto' || params.sequentialMode === 'disabled') {
          body.sequential_image_generation = params.sequentialMode
        }
        if (params.maxImages != null) {
          body.max_images = Math.max(1, Math.min(15, Math.round(params.maxImages)))
        }
      } else if ((f.isSeedream4 || f.isSeedream45) && params.maxImages != null) {
        body.max_images = Math.max(1, Math.min(6, Math.round(params.maxImages)))
      }
    }
    if ((f.isSeedreamV5Gen || f.isSeedream5Lite) && params.watermark != null) {
      body.watermark = params.watermark
    }
  },
}

const grokFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isGrok20,
  apply: ({ ctx, body }) => {
    if (ctx.params.quality) {
      const q = ctx.params.quality.trim().toLowerCase()
      if (q === 'low' || q === 'medium' || q === 'auto') {
        body.quality = q
      }
    }
  },
}

const fluxFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ lower, f }) =>
    f.isFlux3 ||
    f.isFlux2Outpaint ||
    f.isFlux2 ||
    f.isFluxUltra ||
    f.isFluxPro1 ||
    (f.isFluxKontext && !f.isFluxKontextDev) ||
    f.isFlux1DevI2i ||
    /flux-lora\/image-to-image$/i.test(lower),
  apply: ({ ctx, lower, f, body }) => {
    const { params } = ctx
    if (f.isFlux3) {
      // 10 §10.2.1 E：fal FLUX 3 / 3.1 无 mode/grounding/num_images/seed；safety_tolerance 严格 0..4；全系支持 bounding_boxes
      if (!f.isFlux3Klein && params.safetyTolerance != null) {
        body.safety_tolerance = Math.max(0, Math.min(4, Math.round(params.safetyTolerance)))
      }
      if (params.promptExtend != null) {
        body.enable_prompt_expansion = params.promptExtend
      }
      if (params.bboxList?.trim()) {
        const boxes = parseFalBoundingBoxes(params.bboxList)
        if (boxes) body.bounding_boxes = boxes
      }
    } else if (f.isFlux2Outpaint) {
      // 10 §10.2.1 D：fal-ai/flux-2-pro/outpaint 专属扩图参数
      const pads = parseFalExpandPadding(params.bflExpandPadding)
      if (pads) Object.assign(body, pads)
      if (params.bflAutoCrop != null) body.auto_crop = params.bflAutoCrop
      if (params.bflMode === 'high' || params.bflMode === 'fast') body.mode = params.bflMode
    } else if (f.isFlux2) {
      if (f.isFlux2Commercial && params.safetyTolerance != null) {
        body.safety_tolerance = String(Math.max(1, Math.min(5, Math.round(params.safetyTolerance))))
      }
      // 10 §10.2.1 D：仅 flux-2, turbo, flash, lora 支持 enable_prompt_expansion（flex / pro / max / klein 均无）
      if (!f.isFlux2Commercial && !f.isFlux2Klein && params.promptExtend != null) {
        body.enable_prompt_expansion = params.promptExtend
      }
    } else if (f.isFluxUltra || f.isFluxPro1 || (f.isFluxKontext && !f.isFluxKontextDev)) {
      if (f.isFluxUltra && params.raw != null) body.raw = params.raw
      if (f.isFluxUltra && params.imagePromptStrength != null) {
        body.image_prompt_strength = params.imagePromptStrength
      }
      if (params.promptExtend != null) body.enhance_prompt = params.promptExtend
      if (params.safetyTolerance != null) {
        body.safety_tolerance = String(Math.max(1, Math.min(6, Math.round(params.safetyTolerance))))
      }
    } else if (f.isFlux1DevI2i || /flux-lora\/image-to-image$/i.test(lower)) {
      if (params.strength != null) {
        body.strength = Math.max(0.01, Math.min(1, Number(params.strength)))
      }
    }
  },
}

const qwenFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isQwen,
  apply: ({ ctx, lower, f, body }) => {
    const { params } = ctx
    if (f.isQwen3 && params.promptExtend != null) {
      body.enable_prompt_expansion = params.promptExtend
    }
    if (f.isQwenLayered && params.maxImages != null) {
      body.num_layers = Math.max(1, Math.min(10, Math.round(params.maxImages)))
    }
    if (/qwen-image-edit\/(?:image-to-image|inpaint)$/i.test(lower) && params.strength != null) {
      body.strength = Math.max(0.01, Math.min(1, Number(params.strength)))
    }
  },
}

const wanAndZImageFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isWan27 || f.isWan26 || f.isZImageTurbo,
  apply: ({ ctx, lower, f, body }) => {
    const { params } = ctx
    if (f.isWan27 && /\/edit$/i.test(lower) && params.promptExtend != null) {
      body.enable_prompt_expansion = params.promptExtend
    }
    if (f.isWan26 && /\/image-to-image$/i.test(lower) && params.promptExtend != null) {
      body.enable_prompt_expansion = params.promptExtend
    }
    if (f.isZImageTurbo && params.promptExtend != null) {
      body.enable_prompt_expansion = params.promptExtend
    }
  },
}

const ideogramFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isIdeogram,
  apply: ({ ctx, lower, f, body }) => {
    const { params } = ctx
    if (f.isIdeogramV3) {
      if (!f.isIdeogramV3LayerizeText && params.renderingSpeed) {
        const sp = params.renderingSpeed.toUpperCase()
        body.rendering_speed = sp === 'DEFAULT' ? 'BALANCED' : sp === 'FLASH' ? 'TURBO' : sp
      }
      if (
        !f.isIdeogramV3Edit &&
        !f.isIdeogramV3Transparent &&
        !f.isIdeogramV3LayerizeText &&
        params.style
      ) {
        const st = params.style.toUpperCase()
        if (st !== 'FICTION') body.style = st
      }
      if (f.isIdeogramV3Remix && params.strength != null) {
        body.strength = Math.max(0.01, Math.min(1, Number(params.strength)))
      }
      // 10 §10.2.6 A 勘误：严格使用 enable_prompt_expansion（非 expand_prompt）
      if (!f.isIdeogramV3Reframe && !f.isIdeogramV3LayerizeText && params.promptExtend != null) {
        body.enable_prompt_expansion = params.promptExtend
      }
      if (!f.isIdeogramV3Transparent && !f.isIdeogramV3LayerizeText && params.paletteColors?.trim()) {
        const pal = parseFalIdeogramPalette(params.paletteColors)
        if (pal) body.color_palette = pal
      }
    } else if (f.isIdeogramV45 || f.isIdeogramV46) {
      if (params.quality) {
        const q = params.quality.trim().toLowerCase()
        if (q === 'low' || q === 'medium' || q === 'high') {
          body.quality = q
        } else if (q === 'very_low' && (f.isIdeogramV46 || /\/edit$/i.test(lower))) {
          body.quality = q
        }
      }
      if (params.background) {
        const bg = params.background.trim().toLowerCase()
        if (bg === 'transparent' || bg === 'opaque' || (f.isIdeogramV45 && bg === 'auto')) {
          body.background = bg
        }
      }
      if (!/\/edit$/i.test(lower) && params.promptExtend != null) {
        body.enable_prompt_expansion = params.promptExtend
      }
    } else if (f.isIdeogramVector) {
      if (!f.isIdeogramI2V && params.quality) {
        const q = params.quality.trim().toLowerCase()
        if (q === 'low' || q === 'medium' || q === 'high') body.quality = q
      }
    } else if (f.isIdeogramV4Base) {
      if (params.renderingSpeed) {
        const sp = params.renderingSpeed.toUpperCase()
        body.rendering_speed = sp === 'DEFAULT' ? 'BALANCED' : sp === 'FLASH' ? 'TURBO' : sp
      }
    }
  },
}

const recraftFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isRecraft,
  apply: ({ ctx, lower, f, body }) => {
    const { params } = ctx
    if (f.isRecraftV3 && !f.isRecraftCreateStyle && params.style) body.style = params.style
    // 10 §10.2.7：style_id 仅限 V3 生成与 recraft/v4/style/*（标准 v4 / v4.1 / flash 均不支持）
    if ((f.isRecraftV3 || f.isRecraftV4Style) && !f.isRecraftCreateStyle && params.styleId?.trim()) {
      body.style_id = params.styleId.trim()
    }
    if (f.isRecraftV4Style && params.styleMatch) {
      body.style_match = params.styleMatch
    }
    if (f.isRecraftCreateStyle && !f.isRecraftV3 && params.styleMatch) {
      body.match = params.styleMatch
    }
    if (/\/v3\/image-to-image$/i.test(lower) && params.strength != null) {
      body.strength = Math.max(0, Math.min(1, Number(params.strength)))
    }
    if (!f.isRecraftCreateStyle && !f.isRecraftTool) {
      const recraftCtrl = buildRecraftControls(params)
      if (recraftCtrl) {
        if (Array.isArray(recraftCtrl.colors)) {
          body.colors = (recraftCtrl.colors as { rgb: [number, number, number] }[]).map((c) => ({
            r: c.rgb[0],
            g: c.rgb[1],
            b: c.rgb[2],
          }))
        }
        // 10 §10.2.7：background_color 仅 V4 / V4.1 支持（V3 不含此字段）
        if (
          !f.isRecraftV3 &&
          isPlainObject(recraftCtrl.background_color) &&
          Array.isArray(recraftCtrl.background_color.rgb)
        ) {
          const [r, g, b] = recraftCtrl.background_color.rgb as [number, number, number]
          body.background_color = { r, g, b }
        }
      }
    }
  },
}

const maiFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isMai27,
  apply: (state) => {
    const { ctx, body, warnings } = state
    const { params } = ctx
    if (params.background === 'transparent' || params.background === 'opaque') {
      body.background = params.background
      // 13 §13.5.1：fal.ai MAI 包装层开启 transparent 时严禁输出 jpeg（会丢失透明通道），须保持 png 或 webp
      if (params.background === 'transparent' && state.effectiveOutputFormat.toLowerCase() === 'jpeg') {
        state.effectiveOutputFormat = 'png'
        warnings.push(
          tr(
            'fal.ai MAI-Image 2.7 开启透明背景（background: "transparent"）时输出 JPEG 会丢失透明通道，已自动切换为 PNG',
            'fal.ai MAI-Image 2.7 with background: "transparent" loses alpha in JPEG; automatically switched output_format to png.',
          ),
        )
      }
    }
  },
}

const kreaFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isKrea3,
  apply: ({ ctx, f, body }) => {
    const { params } = ctx
    if (f.isKrea3 && params.thinkingLevel) {
      const lv = params.thinkingLevel.trim().toLowerCase()
      if (lv === 'medium' || lv === 'high' || (f.isKrea3Edit && lv === 'ultra')) {
        body.reasoning_level = lv
      }
    }
  },
}

const klingV4FalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isKlingV4,
  apply: ({ ctx, f, body }) => {
    const { params } = ctx
    if (f.isKlingV4Long) {
      if (params.klingSkill === 'ecommerce' || params.klingSkill === 'webpage') {
        body.skill = params.klingSkill
      }
      if (
        params.klingLength === 'short' ||
        params.klingLength === 'medium' ||
        params.klingLength === 'long'
      ) {
        body.length = params.klingLength
      }
    } else {
      if (params.sequentialMode === 'auto') {
        body.result_type = 'series'
        if (params.maxImages != null) {
          body.series_amount = Math.max(2, Math.min(10, Math.round(params.maxImages)))
        }
      } else if (params.sequentialMode === 'disabled') {
        body.result_type = 'single'
      }
    }
  },
}

const minimaxH3FalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isMiniMaxH3,
  apply: ({ ctx, lower, body }) => {
    if (!/\/edit$/i.test(lower) && ctx.params.promptExtend != null) {
      body.enable_prompt_expansion = ctx.params.promptExtend
    }
  },
}

const lumaUni1FalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isLumaUni1,
  apply: ({ ctx, f, body }) => {
    const { params } = ctx
    if (params.style === 'auto' || params.style === 'manga') body.style = params.style
    if (!f.isLumaUni1Edit && params.groundingSearch != null) {
      body.enable_web_search = params.groundingSearch
    }
  },
}

const hunyuanErnieFalCell: CellOverride<FalFamilyCellState> = {
  matches: ({ f }) => f.isHunyuanV3 || f.isErnie,
  apply: ({ ctx, body }) => {
    if (ctx.params.promptExtend != null) {
      body.enable_prompt_expansion = ctx.params.promptExtend
    }
  },
}

const FAL_FAMILY_CELLS: Record<string, CellOverride<FalFamilyCellState>> = {
  'google:': nanoBananaFalCell,
  'openai:': gptFalCell,
  'volcengine:': seedreamFalCell,
  'xai:': grokFalCell,
  'bfl:': fluxFalCell,
  'dashscope:qwen-image': qwenFalCell,
  'dashscope:qwen-image-edit': qwenFalCell,
  'dashscope:wan-2.7': wanAndZImageFalCell,
  'dashscope:wan-2.6-image': wanAndZImageFalCell,
  'dashscope:wan-2.6-t2i': wanAndZImageFalCell,
  'dashscope:z-image-turbo': wanAndZImageFalCell,
  'ideogram:': ideogramFalCell,
  'recraft:': recraftFalCell,
  'microsoft:': maiFalCell,
  'krea:': kreaFalCell,
  'kling:v4-fal': klingV4FalCell,
  'dashscope:kling-image': klingV4FalCell,
  'dashscope:kling-long-image': klingV4FalCell,
  'minimax:h3-image': minimaxH3FalCell,
  'luma:uni-1': lumaUni1FalCell,
  'tencent:hunyuan-image': hunyuanErnieFalCell,
  'baidu:ernie-image': hunyuanErnieFalCell,
}

const FAL_FAMILY_FALLBACKS: CellOverride<FalFamilyCellState>[] = [
  nanoBananaFalCell,
  gptFalCell,
  seedreamFalCell,
  grokFalCell,
  fluxFalCell,
  qwenFalCell,
  wanAndZImageFalCell,
  ideogramFalCell,
  recraftFalCell,
  maiFalCell,
  kreaFalCell,
  klingV4FalCell,
  minimaxH3FalCell,
  lumaUni1FalCell,
  hunyuanErnieFalCell,
]

/**
 * 聚合网关 3：fal.ai 原生驱动（严格对齐 10-fal-ai.md 2026-12 官方规范）
 * - 支持全链路 CORS 直连、falrun.com / queue.falrun.com 容灾域名、CDN v3 两步自动上传与 64 MiB 上限守卫
 * - 通过 `FAL_FAMILY_CELLS` 稀疏映射表精准按 2026 独立厂商命名空间映射字段名、大小写 resolution、步数封顶、Ideogram 黑改白保反相蒙版与队列轮询/取消
 */
export async function executeFal(
  ctx: GenerateContext,
  specId?: string | null,
): Promise<AdapterResult> {
  const warnings: string[] = []
  const { provider, model, refImages, markup, params, signal } = ctx

  // 0) 下架 404 / 纯 WebSocket 实时端点硬拦与 deprecated 迁移提醒
  checkFalLifecycleAndRealtimeGuard(model, warnings)

  validateGptImage26Constraints(ctx)
  validateNanoBanana3Constraints(ctx)

  const hasMask = Boolean(markup && refImages.length > 0)
  const editRoute = resolveFalEditModelPath(model, refImages.length, hasMask)
  if (
    refImages.length > 0 &&
    !provider.editEndpoint.trim() &&
    provider.endpointMode !== 'full' &&
    !editRoute.supportsEdit
  ) {
    throw new ApiError(
      'reference',
      tr(
        `fal.ai 端点 ${model} 仅支持纯文生图（无官方编辑路径），请移除参考图、改用支持改图的模型（如 google/nano-banana-3、fal-ai/flux-2-pro、fal-ai/flux-pro/kontext），或在通道设置中指定自定义编辑端点`,
        `fal.ai endpoint ${model} is text-to-image only. Remove reference images, switch to an edit-capable model (e.g. google/nano-banana-3, fal-ai/flux-2-pro, fal-ai/flux-pro/kontext), or configure a custom Edit Endpoint.`,
      ),
    )
  }

  const prompt = resolveGeminiEffectivePrompt(ctx)
  const rawExtra = mergeExtraOptions(ctx)
  const { platformHeaders, queryParams, cleanedExtra: extra } = extractFalExtraHeadersAndQuery(
    rawExtra,
    warnings,
  )

  const resolvedUrl = resolveImageEndpoint(provider, model, refImages.length > 0, {
    refCount: refImages.length,
    hasMask,
  })
  const hasQueueQueryParams = Object.keys(queryParams).length > 0
  let submitUrl = shouldUpgradeFalToQueue(resolvedUrl, ctx, hasQueueQueryParams)
    ? resolvedUrl
        .replace(/^https:\/\/fal\.run\//i, 'https://queue.fal.run/')
        .replace(/^https:\/\/falrun\.com\//i, 'https://queue.falrun.com/')
    : resolvedUrl
  if (hasQueueQueryParams) {
    try {
      const u = new URL(submitUrl)
      for (const [qk, qv] of Object.entries(queryParams)) {
        u.searchParams.set(qk, qv)
      }
      submitUrl = u.toString()
    } catch {
      // ignore invalid URL
    }
  }

  const resolvedPath = (refImages.length > 0 ? editRoute.path : model).trim().replace(/^\/+/, '')
  const lower = resolvedPath.toLowerCase()
  const f = classifyFalEndpoint(resolvedPath, specId)

  // 10 §10.2.3：GPT Image 2.6 /edit 不含 "svg" 枚举（仅文生图支持 svg，/edit 原生支持 gif）
  if (f.isGpt26 && refImages.length > 0 && params.outputFormat === 'svg') {
    throw new ApiError(
      'configuration',
      tr(
        'fal.ai 上 openai/gpt-image-2.6/*/edit 的 output_format 不支持 "svg"（仅纯文生图端点支持 svg，编辑端点原生支持 png/jpeg/webp/gif）',
        'openai/gpt-image-2.6/*/edit on fal.ai does not support output_format: "svg" (text-to-image only; /edit supports png/jpeg/webp/gif).',
      ),
    )
  }
  // 10 §10.2.9 D & 14 §14.5.2：MiniMax H3 highspeed 无 loras 字段，标准版最多 4 个 LoRA；自定义 ImageSize 须同时传齐 width & height（防默认 512x512 < min_area 655360 吃 422）且单边 468..7745
  if (f.isMiniMaxH3Highspeed && extra.loras !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'minimax/h3-image/highspeed/* 端点不支持 loras 字段（传入必报 422），请改用标准版 minimax/h3-image/* 或移除 loras',
        'minimax/h3-image/highspeed/* does not support loras (HTTP 422). Use standard minimax/h3-image/* or remove loras.',
      ),
    )
  }
  if (f.isMiniMaxH3) {
    if (!f.isMiniMaxH3Highspeed && Array.isArray(extra.loras) && extra.loras.length > 4) {
      throw new ApiError(
        'configuration',
        tr(
          `fal.ai MiniMax H3 标准版最多挂载 4 个 LoRA 权重（当前 ${extra.loras.length} 个）`,
          `fal.ai MiniMax H3 standard supports at most 4 LoRA weights (got ${extra.loras.length}).`,
        ),
      )
    }
    if (isPlainObject(extra.image_size)) {
      const ew = (extra.image_size as Record<string, unknown>).width
      const eh = (extra.image_size as Record<string, unknown>).height
      if ((ew !== undefined) !== (eh !== undefined)) {
        throw new ApiError(
          'configuration',
          tr(
            'fal.ai MiniMax H3 自定义 image_size 必须同时传齐合法的 width 与 height（其上游 OpenAPI 子组件默认值为 512×512 = 262,144 px，小于自身声明的 min_area: 655,360，漏传任意一边必报 422）',
            'fal.ai MiniMax H3 custom image_size must specify both width and height (upstream OpenAPI default 512x512 < min_area 655,360 returns HTTP 422 if either is omitted).',
          ),
        )
      }
      if (typeof ew === 'number' && typeof eh === 'number') {
        const extraArea = ew * eh
        if (ew < 468 || ew > 7745 || eh < 468 || eh > 7745 || extraArea < 655_360 || extraArea > 20_000_000) {
          throw new ApiError(
            'configuration',
            tr(
              `fal.ai MiniMax H3 自定义尺寸 ${ew}×${eh} 越界：单边须在 468–7745 px 之间且总面积在 655,360–20,000,000 px 之间`,
              `fal.ai MiniMax H3 custom size ${ew}x${eh} out of bounds: sides must be 468–7745 px and total area 655,360–20,000,000 px.`,
            ),
          )
        }
      }
    }
  }
  // 10 §10.2.1 A：flux-lora acceleration 仅支持 none / regular
  if (f.isFlux1Lora && extra.acceleration === 'high') {
    throw new ApiError(
      'configuration',
      tr(
        'fal-ai/flux-lora 仅支持 acceleration: "none" 或 "regular"（不含 "high"，传入必报 422）',
        'fal-ai/flux-lora only supports acceleration: "none" or "regular" ("high" returns HTTP 422).',
      ),
    )
  }
  // 13 §13.5.1：fal.ai MAI-Image 2.7 / 2.7-Flash 前端 Schema 限制 prompt 为 1–20,000 字符；自定义 ImageSize 若漏传单边会触发 default:512 < minimum:768 的 422 缺陷
  if (f.isMai27) {
    if (prompt.length > 20_000) {
      throw new ApiError(
        'configuration',
        tr(
          `fal.ai Microsoft MAI-Image 2.7 的 prompt 前端上限为 20,000 字符（当前 ${prompt.length} 字符）`,
          `fal.ai Microsoft MAI-Image 2.7 prompt limit is 20,000 characters (got ${prompt.length}).`,
        ),
      )
    }
    if (extra.image_size === 'square') {
      throw new ApiError(
        'configuration',
        tr(
          'fal.ai MAI-Image 2.7 的 image_size 枚举不含裸 "square"（传入必报 422），请改用 "square_hd"',
          'fal.ai MAI-Image 2.7 image_size enum does not include bare "square" (HTTP 422). Use "square_hd" instead.',
        ),
      )
    }
    if (isPlainObject(extra.image_size)) {
      const ew = (extra.image_size as Record<string, unknown>).width
      const eh = (extra.image_size as Record<string, unknown>).height
      if ((ew !== undefined) !== (eh !== undefined)) {
        throw new ApiError(
          'configuration',
          tr(
            'fal.ai MAI-Image 2.7 自定义 image_size 必须同时传齐 width 与 height（其上游 OpenAPI 默认值 512 小于最小值 768，缺任意一边必报 422）',
            'fal.ai MAI-Image 2.7 custom image_size must specify both width and height (upstream OpenAPI default 512 < minimum 768 causes HTTP 422 if either is omitted).',
          ),
        )
      }
    }
  }

  const body: Record<string, unknown> = {}

  // 1) 提示词 / 特殊指令键名（严防 Bria GenFill v2 / FIBO 2 Edit / Product Shot 传 prompt 吃 422）
  const noPromptEndpoint =
    f.isFlux2Outpaint ||
    f.isGoogleTryOn ||
    f.isIdeogramV3Reframe ||
    f.isIdeogramI2V ||
    f.isRecraftCreateStyle ||
    f.isRecraftTool ||
    f.isBriaEraser ||
    f.isBaiduUnlimitedSvg
  const promptOptional =
    f.isNb3Upsample ||
    f.isNb3LayerDecomp ||
    f.isNb3Segment ||
    f.isNb3Dense ||
    f.isSeedreamLayerize ||
    f.isQwenLayered ||
    f.isIdeogramV3LayerizeText ||
    f.isBriaRmbg ||
    f.isBriaFibo2 ||
    f.isBriaFibo1 ||
    f.isKrea3Edit

  if (f.isBriaGenfillV2 || f.isBriaFibo2Edit) {
    if (prompt.trim()) body.instruction = prompt.trim()
  } else if (f.isBriaProductShot) {
    if (prompt.trim()) body.scene_description = prompt.trim()
  } else if (!noPromptEndpoint && (prompt.trim() || !promptOptional)) {
    body.prompt = prompt
  }

  // 10 §10.1.1：平台级安全溯源元数据 user（最长 256 字符）
  if (params.safetyIdentifier?.trim()) {
    const uid = params.safetyIdentifier.trim()
    if (uid.length > 256) {
      throw new ApiError(
        'configuration',
        tr(
          `fal.ai 安全溯源字段 user 最长支持 256 字符（当前 ${uid.length} 字符）`,
          `fal.ai user metadata supports at most 256 characters (got ${uid.length}).`,
        ),
      )
    }
    body.user = uid
  }

  // 2) 批量出图张数（按各模型精确键名与上限；严禁向无 num_images 的封闭 Schema 群发）
  const rawN = Math.max(1, Math.round(Number(params.n) || 1))
  const noNumImages =
    (f.isFlux3 && !f.isFlux3Klein) ||
    f.isFlux2Commercial ||
    f.isNb3Upsample ||
    f.isNb3SvgLayering ||
    f.isNb3LayerDecomp ||
    f.isNb3Segment ||
    f.isNb3Dense ||
    f.isSeedreamLayerize ||
    f.isQwenLayered ||
    f.isIdeogramV3LayerizeText ||
    f.isIdeogramI2V ||
    f.isRecraft ||
    f.isBriaFibo2 ||
    f.isBriaFibo1 ||
    f.isBriaRmbg ||
    f.isBriaGenfillV2 ||
    f.isBriaEraser ||
    f.isMai27 ||
    f.isKrea3 ||
    f.isKlingV4Long ||
    f.isLumaUni1 ||
    f.isBaiduUnlimitedSvg

  if (f.isWan26 && /\/text-to-image$/i.test(lower)) {
    body.max_images = Math.min(5, rawN)
  } else if (f.isBriaReimagine || f.isBriaProductShot) {
    body.num_results = Math.min(4, rawN)
  } else if (!noNumImages) {
    let cap = 4
    if (f.isGpt) cap = f.isGpt26 && params.outputFormat === 'svg' ? 1 : 10
    else if (f.isGrok20 || f.isMiniMaxH3 || f.isMetaMuse) cap = 10
    else if (f.isKlingV4) cap = 9
    else if (f.isIdeogram && !f.isIdeogramV4Base) cap = 8
    else if (f.isSeedream || f.isQwen3) cap = 6
    else if (f.isWan27 && !/\/edit$/i.test(lower)) cap = 5
    body.num_images = Math.min(cap, rawN)
  }

  // 3) 按模型家族映射尺寸与清晰度（严格遵守大小写、禁 "square" 最低像素下限、禁开源 FLUX.2 传 "auto"）
  const customDim = parseWxH(params.size)
  const isNoSizeEndpoint =
    f.isFlux1DevI2i ||
    f.isFlux2Outpaint ||
    f.isGoogleTryOn ||
    f.isQwenLayered ||
    f.isIdeogramV3Edit ||
    f.isIdeogramV3LayerizeText ||
    f.isIdeogramI2V ||
    f.isRecraftCreateStyle ||
    f.isRecraftTool ||
    f.isBriaReimagine ||
    f.isBriaProductShot ||
    f.isBriaRmbg ||
    f.isBriaGenfillV2 ||
    f.isBriaEraser ||
    f.isLumaUni1Edit ||
    f.isBaiduUnlimitedSvg

  if (!isNoSizeEndpoint) {
    if (f.isFluxKontextDev) {
      // 10 §10.2.1 C：FLUX Kontext Dev / LoRA 使用 resolution_mode（非 aspect_ratio）
      if (params.ratio) {
        body.resolution_mode = params.ratio === 'auto' ? 'match_input' : params.ratio
      }
    } else if (f.isNb3Upsample) {
      // 10 §10.2.2：upsample 无 aspect_ratio，resolution 严格为 2K / 4K / 8K
      if (params.resolution) {
        const up = params.resolution.trim().toUpperCase()
        body.resolution = up === '4K' || up === '8K' ? up : '2K'
      }
    } else if (f.isKlingV4Long) {
      // 10 §10.2.9 C：long-image 仅用 resolution (1K | 2K)
      if (params.resolution) {
        const up = params.resolution.trim().toUpperCase()
        body.resolution = up === '2K' ? '2K' : '1K'
      }
    } else if (
      f.isNanoBanana ||
      (f.isFlux3 && !f.isFlux3Klein) ||
      f.isGrok ||
      f.isFluxUltra ||
      (f.isFluxKontext && !f.isFluxKontextDev) ||
      f.isIdeogramV3Transparent ||
      (f.isIdeogramVector && !f.isIdeogramI2V) ||
      f.isBriaFibo2 ||
      f.isBriaFibo1 ||
      f.isBriaHd ||
      f.isKlingV4 ||
      f.isMetaMuse ||
      f.isLumaUni1
    ) {
      if (params.ratio && params.ratio !== 'auto') {
        if (f.isFlux3 && !f.isFlux3Klein && !FAL_FLUX3_ALLOWED_RATIOS.has(params.ratio)) {
          throw new ApiError(
            'configuration',
            tr(
              `fal.ai FLUX 3 / 3.1 的 aspect_ratio 不支持 "${params.ratio}"（15 项枚举不含 9:21，传入必报 422）`,
              `fal.ai FLUX 3 / 3.1 aspect_ratio does not support "${params.ratio}" (no 9:21; HTTP 422).`,
            ),
          )
        }
        body.aspect_ratio = params.ratio
      } else if (params.ratio === 'auto' && f.isGrokQualityT2i) {
        // 10 §10.2.8 A：quality/text-to-image 枚举不含 "auto"，省略即走默认 1:1
      }
      if (params.resolution) {
        const resLower = params.resolution.trim().toLowerCase()
        const resUpper = resLower.toUpperCase()
        if (f.isFlux31) {
          if (resLower === '1k' || resLower === '2k' || resLower === '4k') {
            body.resolution = resLower
          } else {
            warnings.push(
              tr(
                `fal.ai FLUX 3.1 resolution 严格仅支持 1k / 2k / 4k，已将 "${params.resolution}" 调整为 "1k"`,
                `fal.ai FLUX 3.1 resolution only accepts 1k/2k/4k; adjusted "${params.resolution}" to "1k".`,
              ),
            )
            body.resolution = '1k'
          }
        } else if (f.isFlux3 && !f.isFlux3Klein) {
          body.resolution = resLower
        } else if (f.isGrok20) {
          body.resolution = resLower === '1.5k' || resLower === '2k' ? resLower : '1k'
        } else if (f.isGrok) {
          body.resolution = resLower === '2k' ? '2k' : '1k'
        } else if (f.isNanoBanana && !f.isNanoBanana1 && !f.isNanoBananaLite) {
          if (resLower === '512' || resLower === '0.5k') {
            body.resolution = f.isNanoBanana2 ? '0.5K' : '1K'
          } else {
            body.resolution = resUpper
          }
        } else if (f.isKlingV4) {
          body.resolution = resUpper === '4K' || resUpper === '8K' ? resUpper : '2K'
        } else if (f.isBriaFibo2) {
          // 10 §10.2.8 E：FIBO 2 OpenAPI enum 严格仅 "1K" | "2K"，不收 1MP/4MP
          body.resolution = resUpper === '2K' || resUpper === '4MP' ? '2K' : '1K'
        } else if (f.isBriaFibo1) {
          body.resolution =
            resUpper === '4MP' || resUpper === '2K' || resUpper === '4K' ? '4MP' : '1MP'
        }
      }
    } else if (f.isSeedreamLayerize) {
      // 10 §10.2.4 B：/layerize 严格使用 image_size ("auto" | "auto_1K" | "auto_1.5K" | "auto_2K")，无 resolution 字段
      const resLower = (params.resolution || 'auto').trim().toLowerCase()
      if (resLower === '1k') body.image_size = 'auto_1K'
      else if (resLower === '1.5k') body.image_size = 'auto_1.5K'
      else if (resLower === '2k') body.image_size = 'auto_2K'
      else body.image_size = 'auto'
    } else if (f.isGpt) {
      if (customDim) {
        body.image_size = customDim
      } else if (params.ratio && params.ratio !== 'auto') {
        const px = resolveOpenAiPixelSize(ctx)
        const parsedPx = parseWxH(px)
        body.image_size = parsedPx || FAL_ENUM_SIZES[params.ratio] || 'auto'
      }
    } else if (f.isSeedream) {
      if (customDim) {
        const area = customDim.width * customDim.height
        if (f.isSeedream45 && (area < 3_686_400 || area > 16_777_216)) {
          throw new ApiError(
            'configuration',
            tr(
              `Seedream 4.5 总像素须在 3,686,400–16,777,216 之间（当前 ${customDim.width}×${customDim.height} = ${area.toLocaleString()} px）`,
              `Seedream 4.5 total area must be 3,686,400–16,777,216 px (got ${customDim.width}x${customDim.height}).`,
            ),
          )
        }
        if ((f.isSeedream5Pro || f.isSeedream5Flash) && (area < 921_600 || area > 4_624_220)) {
          throw new ApiError(
            'configuration',
            tr(
              `Seedream 5.0 Pro/Flash 总像素须在 921,600–4,624,220 之间（当前 ${customDim.width}×${customDim.height} = ${area.toLocaleString()} px）`,
              `Seedream 5.0 Pro/Flash total area must be 921,600–4,624,220 px (got ${customDim.width}x${customDim.height}).`,
            ),
          )
        }
        if (f.isSeedream55 && (area < 921_600 || area > 8_294_400)) {
          throw new ApiError(
            'configuration',
            tr(
              `Seedream 5.5 总像素须在 921,600–8,294,400 之间（当前 ${customDim.width}×${customDim.height} = ${area.toLocaleString()} px）`,
              `Seedream 5.5 total area must be 921,600–8,294,400 px (got ${customDim.width}x${customDim.height}).`,
            ),
          )
        }
        body.image_size = customDim
      } else if (params.ratio === 'auto' || !params.ratio) {
        if (params.resolution) {
          const r = params.resolution.trim().toUpperCase()
          if (f.isSeedreamV5Gen) {
            // 10 §10.2.4 A：v5 Flash / Pro / 5.5 支持 auto_1K / auto_1.5K / auto_2K（不含 auto_4K）
            if (r === '1K' || r === '1.5K' || r === '2K') body.image_size = `auto_${r}`
            else body.image_size = 'auto_2K'
          } else if (f.isSeedream5Lite) {
            if (r === '2K' || r === '3K' || r === '4K') body.image_size = `auto_${r}`
          } else if (f.isSeedream45) {
            if (r === '2K' || r === '4K') body.image_size = `auto_${r}`
            else body.image_size = 'auto_2K'
          } else if (f.isSeedream4) {
            if (r === '2K' || r === '4K') body.image_size = `auto_${r}`
            else if (params.ratio === 'auto') body.image_size = 'auto'
          }
        }
      } else {
        const defaultTier = '2k'
        const effectiveRes =
          f.isSeedreamV5Gen && (params.resolution === '3k' || params.resolution === '4k')
            ? '2k'
            : f.isSeedream45 && params.resolution === '1k'
              ? '2k'
              : params.resolution || defaultTier
        const sdPx = parseWxH(
          computeSeedreamSize(params.ratio, effectiveRes, f.isSeedreamV5Gen ? 'v5-gen' : 'v4-lite'),
        )
        if (sdPx) body.image_size = sdPx
      }
    } else if (f.isMai27) {
      // 10 §10.2.9 A & 13 §13.5.1：MAI 2.7 / 2.7-Flash 支持 7 个枚举（无裸 square，含 portrait_3_2 / landscape_3_2）或自定义 {width, height} (768–4096 且乘积 <= 4,194,304) + resolution (1K | 2K)
      const MAI_ENUM: Record<string, string> = {
        ...FAL_ENUM_SIZES,
        '3:2': 'landscape_3_2',
        '2:3': 'portrait_3_2',
      }
      if (customDim) {
        if (
          customDim.width < 768 ||
          customDim.height < 768 ||
          customDim.width > 4096 ||
          customDim.height > 4096 ||
          customDim.width * customDim.height > 4_194_304
        ) {
          throw new ApiError(
            'configuration',
            tr(
              `fal.ai MAI-Image 2.7 自定义尺寸 ${customDim.width}×${customDim.height} 越界：单边须在 768–4096 px 之间且总像素 ≤ 4,194,304 px`,
              `fal.ai MAI-Image 2.7 custom size ${customDim.width}x${customDim.height} is out of bounds: each side must be 768–4096px with total pixels <= 4,194,304.`,
            ),
          )
        }
        body.image_size = { width: customDim.width, height: customDim.height }
      } else if (params.ratio && params.ratio !== 'auto') {
        body.image_size =
          MAI_ENUM[params.ratio] || parseWxH(computeImageSize(params.ratio, '1k', model, null))
      }
      if (params.resolution) {
        body.resolution = params.resolution.trim().toUpperCase() === '2K' ? '2K' : '1K'
      }
    } else if (f.isFlux2OpenEdit || (f.isFlux3Klein && /\/edit-image/i.test(lower))) {
      // 10 §10.2.1 D 避坑：开源 FLUX.2 /edit 严禁传 "auto"（必报 422）；turbo/flash/edit 默认 square_hd，跟随原图须显式传 null
      if (customDim) {
        body.image_size = customDim
      } else if (params.ratio && params.ratio !== 'auto') {
        if (FAL_ENUM_SIZES[params.ratio]) {
          body.image_size = FAL_ENUM_SIZES[params.ratio]
        } else {
          const computed = parseWxH(
            computeImageSize(params.ratio, '1k', model, refImages[0] || null),
          )
          if (computed) body.image_size = computed
        }
      } else if (f.isFlux2TurboOrFlash && params.ratio === 'auto') {
        body.image_size = null
      }
    } else {
      // 标准 fal image_size（FLUX.1/2, FLUX 3 Klein T2I, Qwen, Wan 2.6/2.7, Z-Image, Ideogram V3/V4.5/V4.6, Recraft, Krea 3, MiniMax H3, 混元 V3, ERNIE, HiDream, SD3.5）
      if (customDim) {
        const area = customDim.width * customDim.height
        if (
          f.isMiniMaxH3 &&
          (customDim.width < 468 ||
            customDim.width > 7745 ||
            customDim.height < 468 ||
            customDim.height > 7745 ||
            area < 655_360 ||
            area > 20_000_000)
        ) {
          throw new ApiError(
            'configuration',
            tr(
              `MiniMax H3 (fal) 单边须在 468–7745 px 且总像素须在 655,360–20,000,000 之间（不可传 512×512），当前 ${customDim.width}×${customDim.height}`,
              `MiniMax H3 (fal) sides must be 468–7745 px with total area 655,360–20,000,000 px (no 512x512); got ${customDim.width}x${customDim.height}.`,
            ),
          )
        }
        if (f.isWan26 && (area < 768 * 768 || area > 1280 * 1280)) {
          throw new ApiError(
            'configuration',
            tr(
              `Wan 2.6 总像素须在 768×768 至 1280×1280 之间（当前 ${customDim.width}×${customDim.height}）`,
              `Wan 2.6 total area must be between 768x768 and 1280x1280 (got ${customDim.width}x${customDim.height}).`,
            ),
          )
        }
        body.image_size = customDim
      } else if (params.ratio && params.ratio !== 'auto') {
        if (FAL_ENUM_SIZES[params.ratio]) {
          // 10 §10.2.5 B：Wan 2.6 portrait_16_9 (576×1024=589824) 恰好 >= 768×768，合法
          body.image_size = FAL_ENUM_SIZES[params.ratio]
        } else {
          const defaultRes = f.isMiniMaxH3 ? '2k' : params.resolution || '1k'
          const computed = parseWxH(
            computeImageSize(params.ratio, defaultRes, model, refImages[0] || null),
          )
          if (computed) body.image_size = computed
        }
      } else if (f.isIdeogramV3Reframe) {
        // reframe 必填 image_size
        body.image_size = 'square_hd'
      }
    }
  }

  // 4) 各家族专属参数（通过稀疏二维表 FAL_FAMILY_CELLS 按 specId 分发，严防向封闭 Schema 群发非法字段）
  const familyState: FalFamilyCellState = {
    ctx,
    specId,
    lower,
    f,
    body,
    effectiveOutputFormat: params.outputFormat || '',
    warnings,
  }
  await applyMatchingCellOverrides(FAL_FAMILY_CELLS, FAL_FAMILY_FALLBACKS, familyState)
  const effectiveOutputFormat = familyState.effectiveOutputFormat

  // 5) 通用扩散步数 / CFG / 反向词 / 种子 / 输出格式 / 安全开关（严格按第 10 章封闭 Schema 过滤）
  const allowSteps =
    !f.isGoogleTryOn &&
    !f.isNanoBanana &&
    !f.isGpt &&
    !f.isGrok &&
    !f.isRecraft &&
    !f.isIdeogram &&
    !f.isSeedream &&
    !f.isQwen3 &&
    !f.isWan27 &&
    !f.isWan26 &&
    !f.isMai27 &&
    !f.isKrea3 &&
    !f.isKlingV4 &&
    !f.isMiniMaxH3 &&
    !f.isMetaMuse &&
    !f.isLumaUni1 &&
    !f.isHunyuanV3Instruct &&
    !f.isBaiduUnlimitedSvg &&
    !(f.isFlux3 && !f.isFlux3KleinBase) &&
    !f.isFlux2TurboOrFlash &&
    !(f.isFlux2Commercial && !f.isFlux2Flex) &&
    !f.isFluxPro1 &&
    !f.isFluxUltra &&
    !(f.isFluxKontext && !f.isFluxKontextDev) &&
    !f.isBriaFibo2 &&
    !f.isBriaRmbg &&
    !f.isBriaProductShot &&
    !f.isBriaEraser

  const allowGuidance =
    allowSteps &&
    !f.isZImageTurbo &&
    !f.isHiDreamI1Fast &&
    !(f.isFlux2Klein && !f.isFlux2KleinBase) &&
    !f.isBriaFibo1 &&
    !f.isBriaReimagine &&
    !f.isBriaGenfillV2

  const allowNegative =
    !f.isGoogleTryOn &&
    !f.isNanoBanana &&
    !f.isGpt &&
    !f.isGrok &&
    !f.isZImageTurbo &&
    !f.isFlux3 &&
    !(f.isFlux2 && !f.isFlux2KleinBase) &&
    !f.isFluxKontext &&
    !f.isFluxUltra &&
    !f.isFluxPro1 &&
    !f.isFlux1Schnell &&
    !f.isFlux1DevI2i &&
    !f.isFlux1Lora &&
    !f.isHiDreamO1 &&
    !f.isMai27 &&
    !f.isKlingV4 &&
    !f.isMiniMaxH3 &&
    !f.isMetaMuse &&
    !f.isLumaUni1 &&
    !f.isHunyuanV3Instruct &&
    !f.isBaiduUnlimitedSvg &&
    !f.isBriaFibo2 &&
    !f.isBriaRmbg &&
    !f.isBriaProductShot &&
    !f.isBriaGenfillV2 &&
    !f.isBriaEraser &&
    !(f.isRecraft && !/\/v3\/image-to-image$/i.test(lower)) &&
    !(
      f.isIdeogram &&
      !(f.isIdeogramV3 && !f.isIdeogramV3Edit && !f.isIdeogramV3Reframe && !f.isIdeogramV3LayerizeText)
    )

  if (allowSteps && params.steps != null) {
    let steps = Math.max(1, Math.round(params.steps))
    if (f.isZImageTurbo && steps > 8) {
      warnings.push(
        tr(
          `fal-ai/z-image/turbo 推理步数硬上限为 8（当前 ${steps}，传 >8 必报 422），已自动收束为 8`,
          `fal-ai/z-image/turbo steps hard cap is 8 (got ${steps}; >8 returns 422); clamped to 8.`,
        ),
      )
      steps = 8
    } else if (f.isFlux2Klein && !f.isFlux2KleinBase) {
      const clamped = Math.max(4, Math.min(8, steps))
      if (clamped !== steps) {
        warnings.push(
          tr(
            `FLUX.2 Klein 蒸馏版步数范围为 4–8，已自动调整为 ${clamped}`,
            `FLUX.2 Klein distilled steps must be 4–8; adjusted to ${clamped}.`,
          ),
        )
      }
      steps = clamped
    } else if ((f.isFlux1Schnell || f.isSd35Turbo) && steps > 12) {
      steps = 12
    } else if (f.isErnieTurbo && steps > 20) {
      warnings.push(
        tr(
          `fal-ai/ernie-image/*turbo 步数硬上限为 20（当前 ${steps}，超限必报 422），已自动收束为 20`,
          `fal-ai/ernie-image/*turbo steps hard cap is 20 (got ${steps}); clamped to 20.`,
        ),
      )
      steps = 20
    } else if (f.isHiDreamO1Dev && steps > 28) {
      warnings.push(
        tr(
          `fal-ai/hidream-o1-image/dev 步数硬上限为 28（当前 ${steps}，超限必报 422），已自动收束为 28`,
          `fal-ai/hidream-o1-image/dev steps hard cap is 28 (got ${steps}); clamped to 28.`,
        ),
      )
      steps = 28
    }
    if (f.isBriaFibo1 || f.isBriaGenfillV2) {
      body.steps_num = Math.max(20, Math.min(50, steps))
    } else {
      body.num_inference_steps = steps
    }
  }
  if (
    (allowGuidance ||
      f.isFlux2TurboOrFlash ||
      (f.isFluxKontext && !f.isFluxKontextDev) ||
      f.isHunyuanV3Instruct) &&
    params.guidanceScale != null
  ) {
    body.guidance_scale = params.guidanceScale
  }
  if (allowNegative && params.negativePrompt?.trim()) {
    body.negative_prompt = params.negativePrompt.trim()
  }

  const allowSeed =
    !f.isGrok &&
    !f.isGpt &&
    !f.isRecraft &&
    !(f.isFlux3 && !f.isFlux3Klein) &&
    !f.isFlux2Outpaint &&
    !f.isNb3Upsample &&
    !f.isGoogleTryOn &&
    !(f.isSeedream && !f.isSeedream4 && !f.isSeedream45) &&
    !f.isMai27 &&
    !f.isKlingV4 &&
    !f.isMiniMaxH3 &&
    !f.isMetaMuse &&
    !f.isLumaUni1 &&
    !f.isBriaProductShot &&
    !f.isBriaRmbg &&
    !f.isBriaEraser
  if (allowSeed && params.seed != null) {
    body.seed = params.seed
  }

  const allowOutputFormat =
    !f.isGoogleTryOn &&
    !f.isNb3NoFormatSub &&
    !f.isWan26 &&
    !f.isKlingV4 &&
    !f.isBria &&
    !f.isBaiduUnlimitedSvg &&
    !(f.isSeedream && (f.isSeedream4 || f.isSeedream45)) &&
    !(f.isIdeogram && !f.isIdeogramV4Base) &&
    !(f.isRecraft && lower !== 'recraft/remove-background')
  if (allowOutputFormat && effectiveOutputFormat) {
    let fmt = effectiveOutputFormat.toLowerCase()
    const pngJpegOnly =
      (f.isFlux3 && !f.isFlux3Klein) ||
      (f.isFlux2Commercial && !f.isFlux2Max) ||
      f.isFluxPro1 ||
      f.isFluxUltra ||
      f.isFluxKontext ||
      f.isFlux1Schnell ||
      f.isFlux1DevI2i ||
      f.isFlux1Lora ||
      /^fal-ai\/flux\/dev$/i.test(lower) ||
      f.isSeedream ||
      f.isKrea3 ||
      f.isLumaUni1 ||
      f.isHunyuanV3 ||
      f.isErnie ||
      f.isSd35 ||
      (f.isHiDream && !f.isHiDreamO1) ||
      f.isIdeogramV4Base ||
      (f.isQwen && !f.isQwen3 && !/qwen-image-(?:2512|edit-2511|layered)/i.test(lower))
    if (pngJpegOnly && fmt === 'webp') {
      fmt = 'png'
    } else if (f.isQwenLayered && fmt === 'jpeg') {
      fmt = 'png'
    } else if (lower === 'recraft/remove-background' && fmt === 'jpeg') {
      fmt = 'png'
    }
    body.output_format = fmt
  }

  const allowSafetyChecker =
    !f.isNanoBanana &&
    !(f.isFlux3 && !f.isFlux3Klein) &&
    !f.isFluxPro1 &&
    !f.isFluxUltra &&
    !(f.isFluxKontext && !f.isFluxKontextDev) &&
    !f.isIdeogramVector &&
    !f.isMai27 &&
    !f.isKlingV4 &&
    !f.isMiniMaxH3 &&
    !f.isMetaMuse &&
    !f.isBaiduUnlimitedSvg
  if (allowSafetyChecker && params.disableSafetyChecker != null) {
    body.enable_safety_checker = !params.disableSafetyChecker
  }

  // 6) 参考图与蒙版处理（大图自动走 fal CDN v3 两步上传；Ideogram 严格黑改白保反相）
  const totalRefBytes =
    refImages.reduce((acc, img) => acc + img.blob.size, 0) + (markup ? markup.blob.size : 0)
  const useCdnUpload =
    totalRefBytes > FAL_CDN_AUTO_UPLOAD_THRESHOLD_BYTES &&
    isFalUrl(submitUrl) &&
    provider.apiKey.trim().length > 0

  const encodeFalMedia = async (blob: Blob, mime: string, name: string): Promise<string> => {
    if (useCdnUpload) {
      try {
        return await uploadFileToFalCdnV3(blob, mime, provider.apiKey, {
          fileName: name,
          lifecyclePreference: platformHeaders['X-Fal-Object-Lifecycle-Preference'],
          signal,
        })
      } catch {
        // CDN 上传失败时自动回退 Data URI
      }
    }
    return blobToDataUrl(blob, mime)
  }

  if (refImages.length > 0) {
    const refSchema = resolveFalRefSchema(resolvedPath)
    if (refSchema.mode === 'virtual_try_on' && refImages.length < 2) {
      throw new ApiError(
        'reference',
        tr(
          'google/virtual-try-on 需要 2 张参考图（第 1 张人物图 person_image_url，第 2 张商品服装图 product_image_url）',
          'google/virtual-try-on requires 2 images (1st: person_image_url, 2nd: product_image_url).',
        ),
      )
    }
    if (refImages.length > refSchema.maxRefs) {
      warnings.push(
        tr(
          `fal.ai 端点 ${resolvedPath} 最多支持 ${refSchema.maxRefs} 张参考图，已自动截取前 ${refSchema.maxRefs} 张`,
          `fal.ai endpoint ${resolvedPath} accepts up to ${refSchema.maxRefs} reference images; used the first ${refSchema.maxRefs}.`,
        ),
      )
    }
    const usedRefs = refImages.slice(0, refSchema.maxRefs)
    const urls = await Promise.all(
      usedRefs.map((img, i) =>
        encodeFalMedia(img.blob, img.mime, `ref-${i + 1}.${imageExtension(img.mime)}`),
      ),
    )

    switch (refSchema.mode) {
      case 'virtual_try_on':
        body.person_image_url = urls[0]
        body.product_image_url = urls[1]
        break
      case 'primary_plus_refs':
        body.image_url = urls[0]
        if (urls.length > 1) body.reference_image_urls = urls.slice(1)
        break
      case 'image_url':
        body.image_url = urls[0]
        break
      case 'structure_image_url':
        body.structure_image_url = urls[0]
        break
      case 'images_data_url':
        body.images_data_url = urls[0]
        break
      case 'reference_image_urls':
        body.reference_image_urls = urls
        break
      case 'image_urls':
      default:
        body.image_urls = urls
        break
    }

    if (markup) {
      const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
      if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
      if (f.isGpt26 && params.editMaskMode !== 'mask') {
        body.markup_image_url = await encodeFalMedia(markup.blob, 'image/png', 'markup.png')
      } else if (f.isIdeogramV3Edit || f.isIdeogramV45 || f.isIdeogramV46) {
        // 10 §10.2.6 & §10.3 #7 高危极性反转：Ideogram V3 / V4.5 / V4.6 均为黑改白保
        const invMaskBlob = await overlayToInvertedBinaryMaskBlob(markup.blob)
        body.mask_url = await encodeFalMedia(invMaskBlob, 'image/png', 'mask-inverted.png')
      } else if (!(f.isFlux3 && !f.isFlux3Klein)) {
        const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
        body.mask_url = await encodeFalMedia(maskBlob, 'image/png', 'mask.png')
      }
    }
  }

  overlayExtraOntoBody(body, extra)

  // 10 §10.1.2 & §10.1.3：单次 HTTP 请求体 64 MiB 网关上限前置拦截
  const payloadBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength
  if (payloadBytes > FAL_MAX_PAYLOAD_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `fal.ai 单次请求体体积（${(payloadBytes / (1024 * 1024)).toFixed(1)} MiB）超过 64 MiB 网关上限，请压缩参考图或先上传至公网图床 / fal CDN v3`,
        `fal.ai payload size (${(payloadBytes / (1024 * 1024)).toFixed(1)} MiB) exceeds the 64 MiB gateway limit. Compress images or upload via fal CDN v3.`,
      ),
    )
  }

  const authHeaders = buildAuthHeaders(provider)
  const submitHeaders: Record<string, string> = {
    ...authHeaders,
    ...platformHeaders,
  }
  const timeoutMs = resolveGeminiTimeoutMs(ctx)
  const initial = (await requestJson(submitUrl, {
    headers: submitHeaders,
    body,
    signal,
    timeoutMs,
    hooks: falHooks,
  })) as Record<string, unknown>

  if (extractFalImages(initial, effectiveOutputFormat).length > 0) {
    return buildAdapterResult(initial, effectiveOutputFormat, warnings, { hooks: falHooks })
  }

  // 10 §10.1.3：fal.ai 异步队列（queue.fal.run / queue.falrun.com）直接复用 Submit 返回的 URL 并同步容灾主机名
  const rawStatusUrl = typeof initial?.status_url === 'string' ? initial.status_url : null
  const rawResponseUrl = typeof initial?.response_url === 'string' ? initial.response_url : null
  const rawCancelUrl = typeof initial?.cancel_url === 'string' ? initial.cancel_url : null
  if (rawStatusUrl && rawResponseUrl) {
    const statusUrl = rewriteFalQueueUrlHost(rawStatusUrl, submitUrl)
    const responseUrl = rewriteFalQueueUrlHost(rawResponseUrl, submitUrl)
    const cancelUrl = rawCancelUrl ? rewriteFalQueueUrlHost(rawCancelUrl, submitUrl) : null
    if (isFalBackupHostUrl(submitUrl)) {
      warnings.push(
        tr(
          '当前通过 fal.ai 高可用容灾域名 falrun.com / queue.falrun.com 提交，轮询与取消链接已自动同步主机名',
          'Submitted via fal.ai backup host falrun.com / queue.falrun.com; poll/cancel URL hosts synchronized.',
        ),
      )
    }

    let status = String(initial.status || '').toUpperCase()
    let lastPolled: Record<string, unknown> = initial
    const deadline = Date.now() + timeoutMs
    try {
      while (status !== 'COMPLETED' && Date.now() < deadline) {
        if (status && status !== 'IN_QUEUE' && status !== 'IN_PROGRESS') {
          throw new ApiError(
            'api',
            tr(`fal.ai 队列任务失败（${status}）`, `fal.ai queue job failed (${status})`),
            safeSnippet(lastPolled),
          )
        }
        await sleepAbortable(1500, signal)
        const polled = (await requestJson(statusUrl, {
          method: 'GET',
          headers: authHeaders,
          signal,
          timeoutMs: 30000,
          hooks: falHooks,
        })) as Record<string, unknown>
        lastPolled = polled
        status = String(polled?.status || '').toUpperCase()
        if (status && status !== 'IN_QUEUE' && status !== 'IN_PROGRESS' && status !== 'COMPLETED') {
          throw new ApiError(
            'api',
            tr(`fal.ai 队列任务失败（${status}）`, `fal.ai queue job failed (${status})`),
            safeSnippet(polled),
          )
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && cancelUrl) {
        void requestJson(cancelUrl, { method: 'PUT', headers: authHeaders, timeoutMs: 5000 }).catch(
          () => {},
        )
      }
      throw err
    }
    if (status !== 'COMPLETED') {
      if (cancelUrl) {
        void requestJson(cancelUrl, { method: 'PUT', headers: authHeaders, timeoutMs: 5000 }).catch(
          () => {},
        )
      }
      throw new ApiError('timeout', tr('fal.ai 队列轮询超时', 'fal.ai queue polling timed out'))
    }
    const finalPayload = await requestJson(responseUrl, {
      method: 'GET',
      headers: authHeaders,
      signal,
      timeoutMs: 60000,
      hooks: falHooks,
    })
    const result = buildAdapterResult(finalPayload, effectiveOutputFormat, warnings, {
      hooks: falHooks,
    })
    if (
      result.images.length === 0 &&
      typeof lastPolled?.error === 'string' &&
      lastPolled.error.trim()
    ) {
      const errType = typeof lastPolled.error_type === 'string' ? ` · ${lastPolled.error_type}` : ''
      throw new ApiError(
        'api',
        tr(
          `fal.ai 队列任务执行失败（COMPLETED${errType}）：${lastPolled.error.trim().slice(0, 280)}`,
          `fal.ai queue job failed (COMPLETED${errType}): ${lastPolled.error.trim().slice(0, 280)}`,
        ),
        safeSnippet(lastPolled),
      )
    }
    return result
  }

  return buildAdapterResult(initial, effectiveOutputFormat, warnings, { hooks: falHooks })
}
