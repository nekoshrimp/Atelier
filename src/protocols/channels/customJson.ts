import { buildAuthHeaders, resolveImageEndpoint } from '../endpoints'
import { computeImageSize } from '../gptImage'
import { blobToDataUrl, requestJson } from '../http'
import { buildAdapterResult, mergeExtraOptions, overlayExtraOntoBody } from '../shared'
import type { AdapterResult, GenerateContext } from '../types'

/**
 * 独立网关 8：通用 Images JSON / 国产兼容中转（智谱 / MiniMax / 混元 / 自定义中转 JSON）
 */
export async function executeCustomImagesJson(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const extra = mergeExtraOptions(ctx)
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const n = Math.max(1, Number(params.n) || 1)
  const computedSize = params.size?.trim()
    ? params.size.trim()
    : params.ratio && params.ratio !== 'auto'
      ? computeImageSize(params.ratio, params.resolution || '1k', model, refImages[0] || null)
      : null

  const body: Record<string, unknown> = {
    model,
    prompt,
    n,
  }
  if (/^image-01/i.test(model.replace(/^[^/]+\//, ''))) {
    if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.promptExtend != null) body.prompt_optimizer = params.promptExtend
  } else {
    if (computedSize) body.size = computedSize
    else if (params.ratio && params.ratio !== 'auto') body.aspect_ratio = params.ratio
    if (params.promptExtend != null) body.prompt_extend = params.promptExtend
  }
  if (params.quality) body.quality = params.quality
  if (params.outputFormat) body.output_format = params.outputFormat
  if (params.responseFormat) body.response_format = params.responseFormat
  if (params.background) body.background = params.background
  if (params.style) body.style = params.style
  if (params.watermark != null) body.watermark = params.watermark
  if (params.steps != null) body.steps = params.steps
  if (params.guidanceScale != null) body.guidance_scale = params.guidanceScale
  if (params.seed != null) body.seed = params.seed
  if (params.negativePrompt?.trim()) body.negative_prompt = params.negativePrompt.trim()
  if (refImages.length > 0) {
    const urls = await Promise.all(refImages.map((img) => blobToDataUrl(img.blob, img.mime)))
    body.image = urls.length === 1 ? urls[0] : urls
  }

  overlayExtraOntoBody(body, extra)
  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
  })
  return buildAdapterResult(raw, params.outputFormat)
}
