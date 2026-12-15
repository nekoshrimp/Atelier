import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isGoogleOpenAiCompatUrl,
  isOpenRouterRegionalUrl,
  isOpenRouterUrl,
  isVercelAiGatewayUrl,
  resolveImageEndpoint,
} from '../endpoints'
import {
  isNanoBanana3,
  parseGptImageModel,
} from '../gptImage'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../maskCanvas'
import { ApiError, blobToDataUrl, requestJson } from '../http'
import { chatImageHooks } from '../hooks/chat'
import { buildAdapterResult, isPlainObject, mergeExtraOptions, overlayExtraOntoBody } from '../shared'
import type { AdapterResult, GenerateContext } from '../types'
import {
  isOfficialNanoBananaTask,
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
  validateNanoBanana3Constraints,
} from '../families/gemini'
import { isGemini25Model, isGeminiOrBananaModel } from './shared'

/**
 * 02 §2.1 & §2.2 / 03 §3.1 & §3.2：识别 OpenRouter 58 款纯图像输出模型（endpoints 仅为 ["/api/v1/images"]，严禁走 /chat/completions）。
 */
function isKnownOpenRouterPureImageModel(model: string): boolean {
  const lower = model.trim().toLowerCase()
  if (
    /^openrouter\/auto/i.test(lower) ||
    isGeminiOrBananaModel(lower) ||
    parseGptImageModel(lower)?.variant === 'gpt54'
  ) {
    return false
  }
  return (
    /black-forest-labs\/|\/?flux(?:[-_.]?[123]|-kontext)/i.test(lower) ||
    /bytedance-seed\/|seedream/i.test(lower) ||
    /sourceful\/|riverflow/i.test(lower) ||
    /(?:^|\/)gpt-image-/i.test(lower) ||
    /(?:^|\/)dall-e-[23]/i.test(lower) ||
    /recraft/i.test(lower) ||
    /grok-imagine/i.test(lower) ||
    /qwen-image/i.test(lower) ||
    /mai-image/i.test(lower) ||
    /hy-image|hy-world|hunyuan/i.test(lower) ||
    /minimax-h3|(?:^|\/)image-01/i.test(lower) ||
    /(?:^|\/)(?:k3-edit|krea-2)/i.test(lower) ||
    /muse-image/i.test(lower) ||
    /(?:^|\/)imagen[-_.]?[34]/i.test(lower) ||
    /ideogram|stable-diffusion|sd3|sdxl|(?:^|\/)bria|(?:^|\/)fibo|(?:^|\/)p-image|ming-image|z-image|wan2|kolors|juggernaut|hidream|glm-image|cogview/i.test(
      lower,
    )
  )
}

/**
 * 03 §3.1 & §3.2：识别 Vercel AI Gateway 纯生图模型（不接受 modalities 且严禁走 /v1/chat/completions，须改走 /v1/images/generations 或 /edits）。
 */
function isKnownVercelPureImageModel(model: string): boolean {
  const lower = model.trim().toLowerCase()
  if (isGeminiOrBananaModel(lower) || parseGptImageModel(lower)?.variant === 'gpt54') {
    return false
  }
  return (
    /^(?:bfl|black-forest-labs|recraft|bytedance-seed|sourceful|microsoft|minimax)\//i.test(
      lower,
    ) ||
    /^(?:openai\/gpt-image-|openai\/dall-e-|spacexai\/grok-imagine|x-?ai\/grok-imagine|google\/imagen)/i.test(
      lower,
    ) ||
    /(?:^|\/)(?:gpt-image-|dall-e-[23]|flux[-_.]?[123]|flux-kontext|grok-imagine|recraft|imagen[-_.]?[34]|seedream|riverflow|mai-image|minimax-h3)/i.test(
      lower,
    )
  )
}

/**
 * 聚合网关 2：Chat Completions 对话出图专属驱动 (`/chat/completions`，对齐 03-chat-completions.md)
 */
export async function executeChatImage(ctx: GenerateContext): Promise<AdapterResult> {
  validateNanoBanana3Constraints(ctx)
  const { provider, model, refImages, markup, params, signal } = ctx
  const prompt = resolveGeminiEffectivePrompt(ctx)
  const banana3 = isNanoBanana3(model)
  const isBanana21 = /nano[-_.]?banana[-_.]?2[-_.]1/i.test(model)
  const isGeminiFamily = isGeminiOrBananaModel(model)
  const isGemini25 = isGemini25Model(model)
  const isGpt54Image2 = parseGptImageModel(model)?.variant === 'gpt54'
  const isOpenRouterAuto = /^openrouter\/auto/i.test(model.trim())
  const isNativeMultimodalChatModel = isGeminiFamily || isGpt54Image2 || isOpenRouterAuto
  const isOpenRouter = isOpenRouterUrl(provider.baseURL)
  const isOpenRouterRegional = isOpenRouterRegionalUrl(provider.baseURL)
  const isVercelAiGateway = isVercelAiGatewayUrl(provider.baseURL)
  const isGoogleOpenAiCompat = isGoogleOpenAiCompatUrl(provider.baseURL)

  // 03 §3.1 & §3.4.5：直连 Google 官方 OpenAI 兼容层 /v1beta/openai/chat/completions 不支持图像输出序列化（必报 400 INVALID_ARGUMENT）
  if (isGoogleOpenAiCompat) {
    throw new ApiError(
      'configuration',
      tr(
        'Google AI Studio 官方 OpenAI 兼容层 (/v1beta/openai/chat/completions) 不支持对话生图（直连会报 400 INVALID_ARGUMENT）。单次生图请切换至「OpenAI / NewAPI 标准 Images」（/v1beta/openai/images/generations），多图编辑请改用「Google Gemini 原生」',
        'Google AI Studio OpenAI-compatible /v1beta/openai/chat/completions does not support image generation (returns 400 INVALID_ARGUMENT). Use OpenAI Images (/v1beta/openai/images/generations) for single-turn generation or native Google Gemini for editing.',
      ),
    )
  }

  // 02 §2.1 & §2.2 / 03 §3.1 & §3.2：OpenRouter 全部 58 款纯图像输出模型严禁走 /chat/completions，须改走 POST /api/v1/images
  if (isOpenRouter && isKnownOpenRouterPureImageModel(model)) {
    throw new ApiError(
      'configuration',
      tr(
        `OpenRouter 纯图像模型「${model}」仅支持 POST /api/v1/images（不支持 /chat/completions），请将通道协议切换为「OpenRouter 图片接口」`,
        `OpenRouter image-only model "${model}" only supports POST /api/v1/images (not /chat/completions). Switch channel protocol to OpenRouter Images API.`,
      ),
    )
  }

  // 03 §3.1, §3.2 & §3.4.5：Vercel AI Gateway 纯生图模型严禁走 /v1/chat/completions，须改走 /v1/images/generations 或 /edits
  if (isVercelAiGateway && isKnownVercelPureImageModel(model)) {
    throw new ApiError(
      'configuration',
      tr(
        `Vercel AI Gateway 纯生图模型「${model}」不接受 modalities 且不支持 /v1/chat/completions，请将通道协议切换为「OpenAI / NewAPI 标准 Images」（调用 /v1/images/generations 或 /edits）`,
        `Vercel AI Gateway image-only model "${model}" does not support /v1/chat/completions. Switch channel protocol to OpenAI Images (/v1/images/generations or /edits).`,
      ),
    )
  }

  const extra = mergeExtraOptions(ctx)

  // 03 §3.1, §3.2 模式 2 & §3.3.2：检测 OpenRouter 服务端生图工具 (openrouter:image_generation)
  const hasOpenRouterImageTool =
    Array.isArray(extra.tools) &&
    extra.tools.some((t) => isPlainObject(t) && t.type === 'openrouter:image_generation')
  if (hasOpenRouterImageTool && isOpenRouterRegional) {
    throw new ApiError(
      'configuration',
      tr(
        'OpenRouter 服务端生图工具 (openrouter:image_generation) 仅限 Global 主域名 https://openrouter.ai/api/v1，us/eu 区域端点会返回 HTTP 403',
        'OpenRouter server tool (openrouter:image_generation) is only available on the global host https://openrouter.ai/api/v1; us/eu regional endpoints return HTTP 403.',
      ),
    )
  }

  // 03 §3.3.1：纯文生图 content 传字符串，图生图/多图编辑传多模态分片数组
  let userContent: string | unknown[]
  if (refImages.length === 0) {
    userContent = prompt
  } else {
    const contentParts: unknown[] = [{ type: 'text', text: prompt }]
    for (const img of refImages) {
      contentParts.push({
        type: 'image_url',
        image_url: { url: await blobToDataUrl(img.blob, img.mime) },
      })
    }
    if (banana3 && markup) {
      const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
      if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
      const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
      contentParts.push({
        type: 'image_url',
        image_url: { url: await blobToDataUrl(maskBlob, 'image/png') },
      })
    }
    userContent = contentParts
  }

  let effectiveBg = params.background || ''
  if (isOpenRouter && isGpt54Image2 && effectiveBg === 'transparent') {
    effectiveBg = ''
  }
  let effectiveFormat = params.outputFormat || ''
  if (effectiveBg === 'transparent' && (!effectiveFormat || effectiveFormat === 'jpeg')) {
    effectiveFormat = 'png'
  }

  const extraBodyObj = isPlainObject(extra.extra_body) ? extra.extra_body : null
  const extraGoogleObj =
    extraBodyObj && isPlainObject(extraBodyObj.google) ? extraBodyObj.google : null
  const userPassedGoogleImageConfig = !!(
    extraGoogleObj && isPlainObject(extraGoogleObj.image_config)
  )
  const userPassedGoogleThinkingConfig = !!(
    extraGoogleObj && isPlainObject(extraGoogleObj.thinking_config)
  )

  // 03 §3.3.2：NewAPI 原生 Gemini Chat 转换通道（无 vendor/ 前缀）不声明蛇形 image_config，须走顶层驼峰 imageConfig（且严禁与 extra_body.google.image_config 同传）
  const useNewApiCamelImageConfig =
    !isOpenRouter &&
    !isVercelAiGateway &&
    isGeminiFamily &&
    !model.includes('/') &&
    !userPassedGoogleImageConfig &&
    !isPlainObject(extra.image_config)

  const newApiImageConfig: Record<string, unknown> = {}
  const imageCfg: Record<string, unknown> = {}

  if (useNewApiCamelImageConfig) {
    if (params.size?.trim()) {
      newApiImageConfig.imageSize = params.size.trim()
    } else {
      if (params.ratio && params.ratio !== 'auto') newApiImageConfig.aspectRatio = params.ratio
      if (params.resolution && !isGemini25) {
        const r = params.resolution.trim().toLowerCase()
        // 03 §3.3.2 & §3.4.5：严禁传非标缩写 "0.5K"，保留 Google 官方 "512"
        newApiImageConfig.imageSize = r === '512' ? '512' : r.toUpperCase()
      }
    }
    if (effectiveBg) newApiImageConfig.background = effectiveBg.toUpperCase()
    if (banana3 && isOfficialNanoBananaTask(params.imageTask)) {
      newApiImageConfig.task = params.imageTask
    }
  } else if (
    !isVercelAiGateway &&
    !hasOpenRouterImageTool &&
    !userPassedGoogleImageConfig &&
    (isOpenRouter || isNativeMultimodalChatModel)
  ) {
    if (params.size?.trim()) {
      imageCfg.size = params.size.trim()
    } else {
      if (params.ratio && params.ratio !== 'auto') imageCfg.aspect_ratio = params.ratio
      // 03 §3.3.2：image_size 仅面向 Gemini（不含固定 1K 的 2.5 Flash，亦不发给 gpt-5.4-image-2）；严禁传 "0.5K"
      if (isGeminiFamily && !isGemini25 && params.resolution) {
        const r = params.resolution.trim().toLowerCase()
        imageCfg.image_size = r === '512' ? '512' : r.toUpperCase()
      }
    }
    if (params.quality) imageCfg.quality = params.quality
    if (effectiveBg) imageCfg.background = effectiveBg
    if (effectiveFormat) imageCfg.output_format = effectiveFormat
    if (
      (effectiveFormat === 'jpeg' || effectiveFormat === 'webp') &&
      params.outputCompression != null
    ) {
      imageCfg.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
    }
    if (params.moderation) imageCfg.moderation = params.moderation
    if (banana3 && isOfficialNanoBananaTask(params.imageTask)) {
      imageCfg.task = params.imageTask
    }
  }

  const safetyId = params.safetyIdentifier?.trim() || ''
  const thinkingEffort =
    isGeminiFamily && !isGemini25 && params.thinkingLevel
      ? params.thinkingLevel.trim().toLowerCase()
      : ''

  const body: Record<string, unknown> = {
    ...(isVercelAiGateway
      ? { modalities: ['text', 'image'] }
      : isOpenRouter
        ? hasOpenRouterImageTool
          ? {}
          : { modalities: isNativeMultimodalChatModel ? ['image', 'text'] : ['image'] }
        : isNativeMultimodalChatModel
          ? { modalities: ['image', 'text'] }
          : {}),
    ...(Object.keys(newApiImageConfig).length ? { imageConfig: newApiImageConfig } : {}),
    ...(Object.keys(imageCfg).length ? { image_config: imageCfg } : {}),
    ...(thinkingEffort && thinkingEffort !== 'none' && !userPassedGoogleThinkingConfig
      ? { reasoning_effort: thinkingEffort }
      : {}),
    ...(isGeminiFamily && !isGemini25 && !isVercelAiGateway && params.groundingSearch === true
      ? { web_search_options: {} }
      : {}),
    // 03 §3.3.1：Nano Banana 3 硬拒绝 seed，Nano Banana 2.1 部分路由亦拒绝 seed
    ...(params.seed != null && !banana3 && !isBanana21 ? { seed: params.seed } : {}),
    // 03 §3.3.1：NewAPI 默认过滤 safety_identifier，非 OpenRouter/Vercel 兼容网关同时携带 safety_identifier 与 user 回退
    ...(safetyId
      ? !isOpenRouter && !isVercelAiGateway
        ? { safety_identifier: safetyId, user: safetyId }
        : { user: safetyId }
      : {}),
    model,
    stream: params.streamOutput === true,
    messages: [{ role: 'user', content: userContent }],
  }
  overlayExtraOntoBody(body, extra)

  // 03 §3.3.1 & §3.4.5：Gemini / Nano Banana 参数禁令与互斥清理
  if (isGeminiFamily) {
    // Nano Banana 全系生图禁传 max_tokens / max_completion_tokens（否则出图残缺或失败）
    delete body.max_tokens
    delete body.max_completion_tokens
    delete body.max_output_tokens
  }
  if (banana3) {
    // gemini-nano-banana-3 硬拒绝采样与结构化输出字段（传入直接 HTTP 400）
    delete body.temperature
    delete body.top_p
    delete body.topP
    delete body.top_k
    delete body.topK
    delete body.seed
    delete body.logprobs
    delete body.response_format
    delete body.responseMimeType
    delete body.responseSchema
  } else if (isBanana21) {
    delete body.temperature
    delete body.seed
  }

  // 03 §3.3.2：extra_body.google 互斥守卫（thinking_config vs reasoning_effort；google.image_config vs 顶层 imageConfig）
  const finalExtraBody = isPlainObject(body.extra_body) ? body.extra_body : null
  const finalGoogle =
    finalExtraBody && isPlainObject(finalExtraBody.google) ? finalExtraBody.google : null
  if (finalGoogle) {
    if (isPlainObject(finalGoogle.thinking_config) && extra.reasoning_effort === undefined) {
      delete body.reasoning_effort
    }
    if (isPlainObject(finalGoogle.image_config) && extra.imageConfig === undefined) {
      delete body.imageConfig
    }
  }

  // 03 §3.3.2 & §3.4.5：显式像素 size 严禁与 aspect_ratio / resolution / image_size 同传
  if (isPlainObject(body.image_config)) {
    if (typeof body.image_config.size === 'string' && body.image_config.size.trim()) {
      delete body.image_config.aspect_ratio
      delete body.image_config.image_size
      delete body.image_config.resolution
    }
  }
  if (
    isPlainObject(body.imageConfig) &&
    typeof body.imageConfig.imageSize === 'string' &&
    /^\d+x\d+$/i.test(body.imageConfig.imageSize.trim())
  ) {
    delete body.imageConfig.aspectRatio
  }
  if (typeof body.size === 'string' && body.size.trim()) {
    delete body.aspect_ratio
    delete body.resolution
  }
  if (Array.isArray(body.tools)) {
    body.tools = body.tools.map((tool) => {
      if (
        isPlainObject(tool) &&
        tool.type === 'openrouter:image_generation' &&
        isPlainObject(tool.parameters) &&
        typeof tool.parameters.size === 'string' &&
        tool.parameters.size.trim()
      ) {
        const cleanedParams = { ...tool.parameters }
        delete cleanedParams.aspect_ratio
        delete cleanedParams.resolution
        return { ...tool, parameters: cleanedParams }
      }
      return tool
    })
  }

  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: resolveGeminiTimeoutMs(ctx),
    hooks: chatImageHooks,
  })
  const result = buildAdapterResult(raw, effectiveFormat, undefined, {
    skipChatMarkdown: hasOpenRouterImageTool,
    hooks: chatImageHooks,
  })

  // 03 §3.4.1 #3 & §3.4.5：区分明确错误/安全拦截（报错）与多模态模型正常纯文本回复（保留 empty 不误报异常）
  if (result.images.length === 0 && isPlainObject(raw)) {
    if (raw.error != null) {
      const errObj = isPlainObject(raw.error) ? raw.error : null
      const errMsg =
        typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.message.trim()
          : typeof raw.error === 'string' && raw.error.trim()
            ? raw.error.trim()
            : tr('对话生图流中途返回错误', 'Chat image stream returned an error')
      throw new ApiError('api', errMsg, result.snippet)
    }
    if (Array.isArray(raw.choices)) {
      const reasons = raw.choices
        .map((c) => (isPlainObject(c) && typeof c.finish_reason === 'string' ? c.finish_reason : ''))
        .filter(Boolean)
      if (reasons.includes('content_filter')) {
        throw new ApiError(
          'api',
          tr(
            '对话生图被安全审核拦截（finish_reason: content_filter）',
            'Chat image generation blocked by safety filter (finish_reason: content_filter)',
          ),
          result.snippet,
        )
      }
      if (reasons.includes('error')) {
        throw new ApiError(
          'api',
          tr(
            '对话流式生图异常终止（finish_reason: error）',
            'Chat image stream terminated with error (finish_reason: error)',
          ),
          result.snippet,
        )
      }
    }
  }
  return result
}
