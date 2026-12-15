import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  getOpenAiDataResidencyRegion,
  isOpenAIUrl,
  isOpenRouterUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import {
  clampGifDurationMs,
  clampGifFrames,
  isGptImage26,
  parseGptImageModel,
} from '../../gptImage'
import { convertBlobToPng, overlayToOpenAiAlphaMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import { ApiError, blobToDataUrl, requestJson, safeSnippet, type RequestHooks } from '../../http'
import { openaiResponsesHooks } from '../../hooks/openai'
import { parseOpenRouterHttpError } from '../../hooks/openrouter'
import {
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  isDalleModelName,
  isGptImageModelName,
  resolveOpenAiPixelSize,
  sanitizeSafetyIdentifier,
  validateGptImage26Constraints,
} from './helpers'

const DEFAULT_RESPONSES_HOST_MODEL = 'gpt-6-luna'
const DEFAULT_RESPONSES_TOOL_MODEL = 'gpt-image-2.6-sunburst'
const MAX_RESPONSES_INLINE_DATA_URL_CHARS = 20_971_520
const MAX_RESPONSES_INLINE_TOTAL_BYTES = 512 * 1024 * 1024

function isShutdownOpenAiResponsesHost(model: string): boolean {
  const slug = model.trim().toLowerCase().replace(/^openai\//, '')
  return (
    /^gpt-5(?:$|-(?:mini|nano|pro|chat|20\d{2}))/.test(slug) ||
    /^o(?:1|3|4-mini)(?:$|[-:@])/.test(slug) ||
    /^gpt-4\.1-nano(?:$|[-:@])/.test(slug) ||
    /^gpt-4o-2024-05-13(?:$|[-:@])/.test(slug)
  )
}

function isShutdownOpenAiImageToolModel(model: string): boolean {
  return parseGptImageModel(model)?.major === 1
}

function hasBooleanPromptCacheBreakpoint(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false
  if (Array.isArray(val)) return val.some(hasBooleanPromptCacheBreakpoint)
  const obj = val as Record<string, unknown>
  if ('prompt_cache_breakpoint' in obj && !isPlainObject(obj.prompt_cache_breakpoint)) {
    return true
  }
  return Object.values(obj).some(hasBooleanPromptCacheBreakpoint)
}

function buildResponsesFailureError(
  status: string,
  errObj: unknown,
  incompleteDetails?: unknown,
  raw?: unknown,
): ApiError {
  const detail = raw ? safeSnippet(raw) : errObj ? safeSnippet(errObj) : null
  const err = isPlainObject(errObj) ? errObj : null
  const code = typeof err?.code === 'string' ? err.code : ''
  const type = typeof err?.type === 'string' ? err.type : ''
  const message = typeof err?.message === 'string' ? err.message : ''
  const modDetails = isPlainObject(err?.moderation_details) ? err.moderation_details : null
  const modStage =
    typeof modDetails?.moderation_stage === 'string' ? modDetails.moderation_stage : ''
  const modCats = Array.isArray(modDetails?.categories)
    ? modDetails.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : []

  if (
    code === 'moderation_blocked' ||
    code === 'image_content_policy_violation' ||
    code === 'content_policy_violation'
  ) {
    const parts = [
      modStage ? `stage=${modStage}` : '',
      modCats.length > 0 ? `categories=${modCats.join(',')}` : '',
    ].filter(Boolean)
    const suffix = parts.length > 0 ? ` (${parts.join(', ')})` : ''
    return new ApiError(
      'api',
      tr(
        `Responses 生图被安全审核拦截（${code}）${suffix}`,
        `Responses image generation blocked by safety moderation (${code})${suffix}`,
      ),
      detail,
    )
  }
  if (type === 'image_generation_user_error') {
    return new ApiError(
      'configuration',
      tr(
        `Responses 生图参数或输入约束错误（image_generation_user_error${code ? ` / ${code}` : ''}）${message ? `：${message}` : ''}`,
        `Responses image generation error (image_generation_user_error${code ? ` / ${code}` : ''})${message ? `: ${message}` : ''}`,
      ),
      detail,
    )
  }
  if (status === 'cancelled') {
    return new ApiError(
      'api',
      tr('Responses 后台生图任务已取消（status: cancelled）', 'Responses background job was cancelled (status: cancelled).'),
      detail,
    )
  }
  if (status === 'incomplete') {
    const inc = isPlainObject(incompleteDetails) ? incompleteDetails : null
    const reason = typeof inc?.reason === 'string' ? inc.reason : ''
    return new ApiError(
      'api',
      tr(
        `Responses 响应未完成（status: incomplete${reason ? ` · ${reason}` : ''}）`,
        `Responses output incomplete (status: incomplete${reason ? ` · ${reason}` : ''})`,
      ),
      detail,
    )
  }
  return new ApiError(
    'api',
    tr(
      `Responses 生图失败（status: ${status || 'failed'}${code ? ` · ${code}` : ''}）${message ? `：${message}` : ''}`,
      `Responses image generation failed (status: ${status || 'failed'}${code ? ` · ${code}` : ''})${message ? `: ${message}` : ''}`,
    ),
    detail,
  )
}


export async function executeResponsesImage(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  if (isDalleModelName(model)) {
    throw new ApiError(
      'configuration',
      tr(
        'OpenAI Responses API 的 image_generation 工具不支持 DALL·E 2/3，请选用 GPT Image 2.6 / 2.5 或现役主控对话模型（如 gpt-6.3-astra / gpt-6-luna）',
        'OpenAI Responses image_generation tool does not support DALL·E 2/3. Use GPT Image 2.6/2.5 or an active host model (e.g. gpt-6.3-astra, gpt-6-luna).',
      ),
    )
  }

  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const official = isOpenAIUrl(url)
  const extra = mergeExtraOptions(ctx)
  const selectedIsImageModel = isGptImageModelName(model)
  const wireModel = official ? model.replace(/^openai\//, '') : model
  const toolImageModel = selectedIsImageModel
    ? wireModel
    : (params.responsesToolModel || '').trim()
  const topLevelModel = selectedIsImageModel
    ? (params.responsesHostModel || '').trim() || DEFAULT_RESPONSES_HOST_MODEL
    : wireModel

  // 04 §4.3.1：顶层 model 必须为主控对话模型，严禁填 gpt-image-* 或 dall-e-*
  if (isGptImageModelName(topLevelModel) || isDalleModelName(topLevelModel)) {
    throw new ApiError(
      'configuration',
      tr(
        `Responses 顶层主控模型 (model) 不能填生图模型 "${topLevelModel}"，请改填现役对话模型（如 gpt-6.3-astra / gpt-6.2-sol / gpt-6-luna / gpt-5.6-sol）`,
        `Top-level Responses host model cannot be an image model ("${topLevelModel}"). Use an active chat model (e.g. gpt-6.3-astra, gpt-6.2-sol, gpt-6-luna).`,
      ),
    )
  }

  // 04 §4.2.2：省略 tools[].model 时服务端默认执行 gpt-image-2.6-sunburst，据此判定能力与像素规则
  const effectiveImageModel = toolImageModel || DEFAULT_RESPONSES_TOOL_MODEL

  // 04 §4.1：区域数据驻留校验（au/in/jp 等非 us/eu 区域不支持 Responses 托管工具；2.6 仅支持全球或 us，不支持 eu）
  const region = getOpenAiDataResidencyRegion(url)
  if (region && region !== 'us' && region !== 'eu') {
    throw new ApiError(
      'configuration',
      tr(
        `OpenAI ${region.toUpperCase()} 区域端点 (${region}.api.openai.com) 不支持 Responses 内置托管工具 (image_generation) 的区内执行，请改用全球 api.openai.com 或 us/eu 区域端点`,
        `OpenAI regional endpoint (${region}.api.openai.com) does not support Responses hosted tools (image_generation). Use api.openai.com or us/eu regional endpoints.`,
      ),
    )
  }
  if (region === 'eu' && isGptImage26(effectiveImageModel)) {
    throw new ApiError(
      'configuration',
      tr(
        `gpt-image-2.6 系列仅支持全球与美国区 (us.api.openai.com)，不支持 eu.api.openai.com；在 EU 区域请改用 gpt-image-2.5-sunburst / flare 或 gpt-image-2`,
        `gpt-image-2.6 models are only available on global / us.api.openai.com (not eu.api.openai.com). Switch to gpt-image-2.5-sunburst/flare or gpt-image-2 for EU residency.`,
      ),
    )
  }

  // 04 §4.2.1 & §4.2.2：直连官方拦截已停服主控模型与已停服 1.x 工具生图模型
  if (official && isShutdownOpenAiResponsesHost(topLevelModel)) {
    throw new ApiError(
      'configuration',
      tr(
        `顶层主控模型 "${topLevelModel}" 已在 OpenAI 官方停服（初代 gpt-5 / o3 / o4-mini / o1 已下线），请迁移至 gpt-6.3-astra、gpt-6.2-sol 或 gpt-6-luna`,
        `Host model "${topLevelModel}" has been shut down on OpenAI (legacy gpt-5 / o3 / o4-mini / o1). Migrate to gpt-6.3-astra, gpt-6.2-sol, or gpt-6-luna.`,
      ),
    )
  }
  if (official && isShutdownOpenAiImageToolModel(effectiveImageModel)) {
    throw new ApiError(
      'configuration',
      tr(
        `工具生图模型 "${effectiveImageModel}" 已在 OpenAI 官方停服（gpt-image-1 / 1.5 / 1-mini / chatgpt-image-latest 已下线），请改用 gpt-image-2.6-sunburst / flare 或 2.5`,
        `Image tool model "${effectiveImageModel}" has been shut down on OpenAI (gpt-image-1 / 1.5 / 1-mini / chatgpt-image-latest). Switch to gpt-image-2.6-sunburst/flare or 2.5.`,
      ),
    )
  }

  // 04 §4.3.1 & §4.4.4：顶层互斥与显式缓存断点结构防呆
  if (extra.previous_response_id && extra.conversation) {
    throw new ApiError(
      'configuration',
      tr(
        'Responses 请求严禁同时传入 previous_response_id 与 conversation，请仅保留其一',
        'Responses API forbids sending both previous_response_id and conversation together.',
      ),
    )
  }
  if (hasBooleanPromptCacheBreakpoint(extra)) {
    throw new ApiError(
      'configuration',
      tr(
        'prompt_cache_breakpoint 必须为对象（如 {"mode": "explicit", "ttl": "30m"}），严禁传布尔值 true',
        'prompt_cache_breakpoint must be an object (e.g. {"mode": "explicit", "ttl": "30m"}), never boolean true.',
      ),
    )
  }

  // 04 §4.3.2：上下文无任何图像却强制 action: "edit" 接口必报错
  const hasContextCarry =
    refImages.length > 0 ||
    !!extra.previous_response_id ||
    !!extra.conversation ||
    Array.isArray(extra.input)
  if (params.responsesAction === 'edit' && !hasContextCarry) {
    throw new ApiError(
      'reference',
      tr(
        'Responses 工具 action="edit" 要求上下文至少包含一张参考图或 previous_response_id / conversation 历史图，当前无输入图请先添加参考图或将 action 改为 auto/generate',
        'Responses tool action="edit" requires at least one reference image or previous_response_id/conversation context. Add an image or switch action to auto/generate.',
      ),
    )
  }

  validateGptImage26Constraints({ ...ctx, model: effectiveImageModel })
  const parsedEffective = parseGptImageModel(effectiveImageModel)
  const is26 = isGptImage26(effectiveImageModel)
  const isPure20 = parsedEffective?.major === 2 && parsedEffective.minor === 0
  const isLegacy1x = parsedEffective?.major === 1
  const lowOnlyFidelity = !!parsedEffective?.isMini

  let effectiveFormat = params.outputFormat || ''
  if (!is26 && (effectiveFormat === 'svg' || effectiveFormat === 'gif')) {
    effectiveFormat = ''
  }

  // 04 §4.2.2 & §4.3.2：gpt-image-2 预览支持 transparent；transparent 仅兼容 png/webp，与 jpeg/gif/svg 互斥
  let effectiveBackground = params.background || ''
  if (effectiveBackground === 'transparent') {
    if (effectiveFormat === 'svg' || effectiveFormat === 'gif') {
      effectiveBackground = ''
    } else if (!effectiveFormat || effectiveFormat === 'jpeg') {
      effectiveFormat = 'png'
    }
  }
  const isRasterFormat = effectiveFormat !== 'svg' && effectiveFormat !== 'gif'

  // 04 §4.3.2：GIF 输出不支持 input_image_mask
  if (effectiveFormat === 'gif' && !!markup && refImages.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        'Responses API 的 GIF 动图输出不支持 input_image_mask 局部重绘遮罩，请移除遮罩或切换 PNG/WebP',
        'Responses API GIF output does not support input_image_mask. Remove the mask or switch to PNG/WebP.',
      ),
    )
  }

  const hasMask = !!markup && refImages.length > 0 && effectiveFormat !== 'gif'
  if (hasMask) {
    const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
    if (!check.ok) throw new ApiError('reference', check.reason || '标注层校验失败')
  }

  // 04 §4.3.2 约束 3 & §4.4.4：遮罩必须与首张原图同格式同尺寸且含 Alpha；非 PNG 首图自动转为 PNG，且 input_image 显式携带 detail: "auto"
  const content: unknown[] = [{ type: 'input_text', text: prompt }]
  let totalInlineBytes = 0
  for (let idx = 0; idx < refImages.length; idx += 1) {
    const img = refImages[idx]
    let imgDataUrl: string
    if (idx === 0 && hasMask && img.mime !== 'image/png') {
      const pngBlob = await convertBlobToPng(img.blob)
      imgDataUrl = await blobToDataUrl(pngBlob, 'image/png')
    } else {
      imgDataUrl = await blobToDataUrl(img.blob, img.mime)
    }
    if (imgDataUrl.length > MAX_RESPONSES_INLINE_DATA_URL_CHARS) {
      throw new ApiError(
        'reference',
        tr(
          `第 ${idx + 1} 张参考图内联 Base64 Data URL 超过 20,971,520 字符上限，请压缩图片后再试`,
          `Reference image #${idx + 1} inline Base64 Data URL exceeds 20,971,520 character limit.`,
        ),
      )
    }
    totalInlineBytes += imgDataUrl.length
    content.push({ type: 'input_image', image_url: imgDataUrl, detail: 'auto' })
  }
  if (totalInlineBytes >= MAX_RESPONSES_INLINE_TOTAL_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        'Responses 单次请求内联图像总大小须小于 512 MiB，请减少或压缩参考图',
        'Total inline image payload in a Responses request must be under 512 MiB.',
      ),
    )
  }

  // 04 §4.3.1：svg/gif 允许开启 stream: true 接收生命周期事件，但 partial_images 须为 0/省略
  let useStream =
    extra.stream === false ? false : params.streamOutput === true || extra.stream === true
  const tool: Record<string, unknown> = {
    type: 'image_generation',
    ...(toolImageModel ? { model: toolImageModel } : {}),
  }
  if (params.responsesAction) tool.action = params.responsesAction
  if (isRasterFormat && params.partialImages != null) {
    const clampedPartial = Math.max(0, Math.min(3, Math.round(params.partialImages)))
    tool.partial_images = clampedPartial
    if (clampedPartial > 0) useStream = true
  }
  if (params.quality) {
    tool.quality =
      isPure20 && (params.quality === 'xhigh' || params.quality === 'max') ? 'high' : params.quality
  }
  const size = resolveOpenAiPixelSize({ ...ctx, model: effectiveImageModel })
  if (size) tool.size = size
  if (effectiveFormat) tool.output_format = effectiveFormat
  if (effectiveBackground) tool.background = effectiveBackground
  if (params.moderation) tool.moderation = params.moderation
  if ((effectiveFormat === 'jpeg' || effectiveFormat === 'webp') && params.outputCompression != null) {
    tool.output_compression = Math.max(0, Math.min(100, Math.round(params.outputCompression)))
  }
  // 04 §4.3.2：input_fidelity 仅为已停服 1.x 历史遗留参数，现役 2.6 / 2.5 / 2 一律省略不传
  if (isLegacy1x && params.inputFidelity && refImages.length > 0) {
    tool.input_fidelity =
      lowOnlyFidelity && params.inputFidelity === 'high' ? 'low' : params.inputFidelity
  }
  if (is26) {
    if (params.complexity) tool.complexity = params.complexity
    if (effectiveFormat === 'svg') {
      const svgModel = (params.svgModel || '').trim()
      const svgEffort = (params.svgReasoningEffort || '').trim()
      // 04 §4.3.2：未开通模型选择权限时省略 svg 对象；model 与 reasoning.effort 均可选
      if (svgModel || svgEffort) {
        tool.svg = {
          ...(svgModel ? { model: svgModel } : {}),
          ...(svgEffort ? { reasoning: { effort: svgEffort } } : {}),
        }
      }
    }
    if (effectiveFormat === 'gif') {
      if (params.frameCount != null) tool.frame_count = clampGifFrames(params.frameCount)
      if (params.frameDurationMs != null) {
        tool.frame_duration_ms = clampGifDurationMs(params.frameDurationMs)
      }
    }
  }
  // OpenAI Responses API image_generation 工具仅定义 input_image_mask（不含 markup、n、seed）
  if (hasMask) {
    const alphaMask = await overlayToOpenAiAlphaMaskBlob(markup.blob)
    tool.input_image_mask = { image_url: await blobToDataUrl(alphaMask, 'image/png') }
  }

  // 04 §4.3.1 & §4.5.4：异步后台模式与 2h/8h 折扣完成窗口约束校验
  const wantBackground = params.responsesBackground === true || extra.background === true
  const bgOpts = isPlainObject(extra.background_options) ? extra.background_options : null
  const bgWindow = typeof bgOpts?.completion_window === 'string' ? bgOpts.completion_window : ''
  const isDiscountBgWindow = bgWindow === '2h' || bgWindow === '8h'
  if (isDiscountBgWindow) {
    if (!wantBackground) {
      throw new ApiError(
        'configuration',
        tr(
          `background_options.completion_window="${bgWindow}" 折扣后台窗口必须同时开启 background: true`,
          `background_options.completion_window="${bgWindow}" requires background: true.`,
        ),
      )
    }
    if (useStream) {
      throw new ApiError(
        'configuration',
        tr(
          `background_options.completion_window="${bgWindow}" 折扣后台窗口不支持 stream: true 或 partial_images > 0，请关闭流式后重试`,
          `background_options.completion_window="${bgWindow}" does not support stream: true or partial_images > 0.`,
        ),
      )
    }
    if (typeof extra.service_tier === 'string' && extra.service_tier !== 'default') {
      throw new ApiError(
        'configuration',
        tr(
          `background_options.completion_window="${bgWindow}" 必须搭配标准处理层 service_tier: "default"（当前为 "${extra.service_tier}"）`,
          `background_options.completion_window="${bgWindow}" requires service_tier: "default" (got "${extra.service_tier}").`,
        ),
      )
    }
  }

  const safetyId = sanitizeSafetyIdentifier(params.safetyIdentifier)
  const body: Record<string, unknown> = {
    model: topLevelModel,
    tools: [tool],
    tool_choice: extra.tool_choice !== undefined ? extra.tool_choice : { type: 'image_generation' },
    ...(safetyId ? { safety_identifier: safetyId } : {}),
    ...(useStream ? { stream: true } : {}),
    ...(wantBackground ? { background: true } : {}),
    ...(isDiscountBgWindow && extra.service_tier === undefined ? { service_tier: 'default' } : {}),
    input: [{ role: 'user', content }],
  }
  overlayExtraOntoBody(body, extra, ['tool_choice'])

  const headers = buildAuthHeaders(provider)
  const responsesHooks: RequestHooks = isOpenRouterUrl(url)
    ? { ...openaiResponsesHooks, parseError: parseOpenRouterHttpError }
    : openaiResponsesHooks
  const responsesBaseUrl = url.replace(/\/+$/, '')
  let raw = await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: responsesHooks,
  })

  // 04 §4.5.2 铁律 2 & §4.5.4：处理 SSE 静默断流（后台流按 starting_after 游标续传，同步流直接报中断）
  if (isPlainObject(raw) && raw.__responsesStreamIncomplete === true) {
    const respId = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (body.background === true && respId) {
      let cursor =
        typeof raw.__lastSequenceNumber === 'number' ? raw.__lastSequenceNumber : null
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const query =
          cursor != null
            ? `?stream=true&starting_after=${encodeURIComponent(String(cursor))}`
            : '?stream=true'
        try {
          raw = await requestJson(`${responsesBaseUrl}/${encodeURIComponent(respId)}${query}`, {
            method: 'GET',
            headers,
            signal,
            timeoutMs: provider.requestTimeoutMs,
            hooks: responsesHooks,
          })
        } catch (err) {
          if (signal?.aborted) throw err
          break
        }
        if (!isPlainObject(raw) || raw.__responsesStreamIncomplete !== true) break
        if (typeof raw.__lastSequenceNumber === 'number') {
          cursor = raw.__lastSequenceNumber
        }
      }
      // 续流仍未达终态时退化为 GET /v1/responses/{id} 状态轮询，绝不重复 POST 创建新任务
      if (isPlainObject(raw) && raw.__responsesStreamIncomplete === true) {
        raw = { id: respId, status: 'in_progress' }
      }
    } else {
      throw new ApiError(
        'network-or-cors',
        tr(
          'Responses SSE 流在收到终态事件（completed / failed / incomplete）前意外中断，请检查网络后重试',
          'Responses SSE stream closed before receiving a terminal event (completed/failed/incomplete).',
        ),
        safeSnippet(raw),
      )
    }
  }

  // 04 §4.5.4：background: true 异步后台 6 态状态机轮询（queued / in_progress 续轮询，终态即停；中止时尽力幂等 cancel）
  if (
    isPlainObject(raw) &&
    (raw.status === 'queued' || raw.status === 'in_progress') &&
    typeof raw.id === 'string' &&
    raw.id.trim()
  ) {
    const respId = raw.id.trim()
    const pollUrl = `${responsesBaseUrl}/${encodeURIComponent(respId)}`
    const cancelUrl = `${pollUrl}/cancel`
    const deadline = Date.now() + Math.max(provider.requestTimeoutMs || 180000, 120000)
    let pollAttempt = 0
    try {
      while (
        isPlainObject(raw) &&
        (raw.status === 'queued' || raw.status === 'in_progress')
      ) {
        if (Date.now() >= deadline) {
          throw new ApiError(
            'timeout',
            tr(
              `Responses 后台任务轮询超时（id: ${respId}，当前状态: ${String(raw.status)}）`,
              `Timed out polling Responses background job (id: ${respId}, status: ${String(raw.status)}).`,
            ),
            safeSnippet(raw),
          )
        }
        await sleepAbortable(Math.min(3000, 1200 + pollAttempt * 300), signal)
        pollAttempt += 1
        raw = await requestJson(pollUrl, {
          method: 'GET',
          headers,
          signal,
          timeoutMs: 30000,
          hooks: responsesHooks,
        })
      }
    } catch (err) {
      if (signal?.aborted) {
        void fetch(cancelUrl, { method: 'POST', headers }).catch(() => {})
      }
      throw err
    }
  }

  // 04 §4.5.1 / §4.5.2 / §4.5.3：终态失败 / 未完成 / 已取消判定
  if (isPlainObject(raw)) {
    const topStatus = typeof raw.status === 'string' ? raw.status : ''
    if (topStatus === 'failed' || topStatus === 'incomplete' || topStatus === 'cancelled') {
      throw buildResponsesFailureError(topStatus, raw.error, raw.incomplete_details, raw)
    }
    if (raw.error != null && (!Array.isArray(raw.output) || raw.output.length === 0)) {
      throw buildResponsesFailureError('failed', raw.error, raw.incomplete_details, raw)
    }
  }

  const result = buildAdapterResult(raw, effectiveFormat, undefined, { hooks: responsesHooks })
  if (result.images.length === 0 && isPlainObject(raw) && Array.isArray(raw.output)) {
    for (const item of raw.output) {
      if (
        isPlainObject(item) &&
        item.type === 'image_generation_call' &&
        (item.status === 'failed' || item.error != null)
      ) {
        throw buildResponsesFailureError(
          typeof item.status === 'string' ? item.status : 'failed',
          item.error,
          undefined,
          raw,
        )
      }
    }
  }
  return result
}

