import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import {
  ApiError,
  blobToDataUrl,
  extractGenericImages,
  requestJson,
  safeSnippet,
  type RequestHooks,
} from '../http'
import { extractBflImages } from '../hooks/bfl'

const fireworksKontextHooks: RequestHooks = {
  extractImages: (raw, fmt) => {
    const bflImgs = extractBflImages(raw)
    return bflImgs.length > 0 ? bflImgs : extractGenericImages(raw, fmt)
  },
}
import {
  buildAdapterResult,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../shared'
import type { AdapterResult, GenerateContext } from '../types'

/**
 * 独立网关 7：Fireworks 原生驱动（官方已于 2026-06-10 弃用 Serverless 生图，保留历史私有部署兼容）
 * - 架构 A（Workflow 同步直出）：动态 Accept (image/jpeg | image/png)，阻断误传参考图
 * - 架构 B（FLUX Kontext Workflow 异步）：允许单张 input_image，POST /get_result 传 { id: request_id } 轮询
 */
export async function executeFireworks(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const isKontext = /kontext/i.test(model)
  const extra = mergeExtraOptions(ctx)
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)

  if (isKontext) {
    if (markup) {
      throw new ApiError(
        'reference',
        tr(
          'Fireworks FLUX Kontext 异步工作流不支持显式蒙版（mask），请移除涂抹蒙版并改用文字指令描述修改',
          'Fireworks FLUX Kontext workflow does not support explicit masks. Remove the mask and describe edits in prompt.',
        ),
      )
    }
    if (refImages.length > 1) {
      throw new ApiError(
        'reference',
        tr(
          'Fireworks FLUX Kontext 异步工作流仅支持传入 1 张参考图（input_image）',
          'Fireworks FLUX Kontext workflow accepts at most 1 reference image (input_image).',
        ),
      )
    }
    const body: Record<string, unknown> = { prompt }
    if (refImages.length === 1) {
      body.input_image = await blobToDataUrl(refImages[0].blob, refImages[0].mime)
    }
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.seed != null) body.seed = params.seed
    if (params.promptExtend != null) body.prompt_upsampling = params.promptExtend
    if (params.safetyTolerance != null) {
      body.safety_tolerance = Math.max(0, Math.min(6, Math.round(params.safetyTolerance)))
    }
    if (params.outputFormat === 'png' || params.outputFormat === 'jpeg') {
      body.output_format = params.outputFormat
    }
    overlayExtraOntoBody(body, extra)

    const headers = buildAuthHeaders(provider)
    const initial = (await requestJson(url, {
      headers,
      body,
      signal,
      timeoutMs: provider.requestTimeoutMs,
    })) as Record<string, unknown>

    if ((fireworksKontextHooks.extractImages?.(initial, params.outputFormat).length || 0) > 0) {
      return buildAdapterResult(initial, params.outputFormat, undefined, {
        hooks: fireworksKontextHooks,
      })
    }

    const requestId = typeof initial.request_id === 'string' ? initial.request_id : null
    if (!requestId) {
      return buildAdapterResult(initial, params.outputFormat, undefined, {
        hooks: fireworksKontextHooks,
      })
    }

    const pollUrl = `${url.replace(/\/+$/, '')}/get_result`
    const deadline = Date.now() + provider.requestTimeoutMs
    while (Date.now() < deadline) {
      await sleepAbortable(1000, signal)
      const polled = (await requestJson(pollUrl, {
        headers,
        body: { id: requestId },
        signal,
        timeoutMs: 30000,
      })) as Record<string, unknown>
      const status = String(polled.status || '').toLowerCase()
      if (status === 'ready' || status === 'succeeded') {
        return buildAdapterResult(polled, params.outputFormat, undefined, {
          hooks: fireworksKontextHooks,
        })
      }
      if (
        ['error', 'failed', 'request moderated', 'content moderated', 'task not found'].includes(
          status,
        )
      ) {
        throw new ApiError(
          'api',
          `Fireworks Kontext 任务失败（${String(polled.status)}）`,
          safeSnippet(polled),
        )
      }
    }
    throw new ApiError(
      'timeout',
      tr('Fireworks 异步工作流轮询超时', 'Fireworks async workflow polling timed out'),
    )
  }

  // 架构 A：Workflow 同步直出（FLUX.1 Schnell / Dev）
  if (
    (refImages.length > 0 || markup) &&
    !provider.editEndpoint.trim() &&
    provider.endpointMode !== 'full'
  ) {
    throw new ApiError(
      'reference',
      tr(
        'Fireworks 原生 text_to_image 端点不支持传入参考图或蒙版，请先移除参考图，或在通道高级设置中填写自定义改图端点',
        'Fireworks native text_to_image endpoint does not accept reference images or masks. Remove references or configure a custom edit endpoint.',
      ),
    )
  }
  const body: Record<string, unknown> = { prompt }
  if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
  if (params.steps != null) body.num_inference_steps = params.steps
  if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
  if (params.seed != null) body.seed = params.seed
  overlayExtraOntoBody(body, extra)

  const acceptHeader =
    params.outputFormat === 'jpeg'
      ? 'image/jpeg, application/json'
      : 'image/png, application/json'
  const raw = await requestJson(url, {
    headers: { ...buildAuthHeaders(provider), Accept: acceptHeader },
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
  })
  return buildAdapterResult(raw, params.outputFormat)
}
