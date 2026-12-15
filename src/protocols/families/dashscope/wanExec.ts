import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../../endpoints'
import { ApiError, blobToDataUrl, requestJson } from '../../http'
import { dashscopeHooks } from '../../hooks/dashscope'
import { overlayToBinaryMaskBlob } from '../../maskCanvas'
import { buildAdapterResult, isPlainObject, mergeExtraOptions } from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  blobToSniffedDataUrl,
  collectLifecycleWarnings,
  extractDashScopeExtraHeaders,
  finalizeSubmitHeaders,
  normalizeAliyunHttpUrls,
  pollDashScopeTaskIfNeeded,
  validateDashScopeDomainAndRegion,
} from './common'
import { REGION_BEIJING_ONLY } from './helpers'

// ============================================================================
// 独立协议 8：通义万相 2.1 通用功能化图像编辑 wanx2.1-imageedit（06 §6.3.7：10 合 1 功能，纯北京异步）
// ============================================================================
function parseWanxExpandScales(raw: string): {
  top_scale: number
  bottom_scale: number
  left_scale: number
  right_scale: number
} {
  const parts = raw
    .split(/[\s,;|]+/)
    .filter(Boolean)
    .map(Number)
  if (!parts.length || parts.some((v) => !Number.isFinite(v) || v < 1.0 || v > 2.0)) {
    throw new ApiError(
      'configuration',
      tr(
        'expand 扩图倍率必须在 [1.0, 2.0] 之间，格式如 "1.5" 或 "1.5,1.5,1.2,1.2"（上,下,左,右）',
        'expand scale must be in [1.0, 2.0], e.g. "1.5" or "1.5,1.5,1.2,1.2" (top,bottom,left,right).',
      ),
    )
  }
  const [t, b = t, l = t, r = l] = parts
  return { top_scale: t, bottom_scale: b, left_scale: l, right_scale: r }
}

export async function executeWanx21ImageEdit(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, true)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)
  if (!prompt.trim()) {
    throw new ApiError(
      'configuration',
      tr(
        'wanx2.1-imageedit 在全部 10 种 function 模式下均强制要求传入非空 prompt',
        'wanx2.1-imageedit unconditionally requires a non-empty prompt for all 10 functions.',
      ),
    )
  }
  if (prompt.trim().length > 800) {
    warnings.push(
      tr(
        `prompt 长度超过 800 字符上限（当前 ${prompt.trim().length}），服务端将自动截断`,
        `prompt exceeds 800 chars (${prompt.trim().length}) and will be truncated.`,
      ),
    )
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const extraInput = isPlainObject(extra.input) ? extra.input : {}
  const extraParams = isPlainObject(extra.parameters) ? extra.parameters : {}

  const fnName =
    (typeof extraInput.function === 'string' && extraInput.function.trim()) ||
    params.wanxEditFunction?.trim() ||
    'description_edit'

  if (refImages.length === 0 && typeof extraInput.base_image_url !== 'string') {
    throw new ApiError(
      'reference',
      tr(
        'wanx2.1-imageedit 需要先添加至少 1 张原图（base_image_url）',
        'wanx2.1-imageedit requires at least 1 base image (base_image_url).',
      ),
    )
  }
  if (refImages[0] && refImages[0].blob.size > 10 * 1024 * 1024) {
    throw new ApiError(
      'reference',
      tr('wanx2.1-imageedit 原图大小不能超过 10 MB', 'wanx2.1-imageedit base image must be <= 10 MB'),
    )
  }

  const baseImageUrl =
    (typeof extraInput.base_image_url === 'string' && extraInput.base_image_url.trim()) ||
    (await blobToSniffedDataUrl(refImages[0]))

  const input: Record<string, unknown> = {
    function: fnName,
    prompt: prompt.trim(),
    base_image_url: baseImageUrl,
  }

  if (fnName === 'description_edit_with_mask') {
    let maskUrl =
      typeof extraInput.mask_image_url === 'string' ? extraInput.mask_image_url.trim() : ''
    if (!maskUrl && markup) {
      const binaryMask = await overlayToBinaryMaskBlob(markup.blob)
      maskUrl = await blobToDataUrl(binaryMask, 'image/png')
    } else if (!maskUrl && refImages[1]) {
      maskUrl = await blobToSniffedDataUrl(refImages[1])
    }
    if (!maskUrl) {
      throw new ApiError(
        'reference',
        tr(
          'wanx2.1-imageedit 的 description_edit_with_mask 模式必须提供黑白遮罩图（请涂抹蒙版、添加第 2 张黑白遮罩图，或在 Extra JSON 填 input.mask_image_url）',
          'wanx2.1-imageedit description_edit_with_mask requires mask_image_url (paint mask overlay, add a 2nd mask image, or set input.mask_image_url).',
        ),
      )
    }
    input.mask_image_url = maskUrl
  }

  for (const [k, v] of Object.entries(extraInput)) {
    if (!['function', 'prompt', 'base_image_url', 'mask_image_url'].includes(k)) {
      input[k] = v
    }
  }

  const parameters: Record<string, unknown> = {
    n: Math.max(1, Math.min(4, Math.round(Number(params.n) || 1))),
  }
  if (params.watermark != null) parameters.watermark = params.watermark
  if (params.seed != null) parameters.seed = params.seed
  if (
    (fnName === 'description_edit' || fnName === 'stylization_all') &&
    params.strength != null
  ) {
    parameters.strength = Math.max(0, Math.min(1, Number(params.strength)))
  }
  if (fnName === 'expand' && params.expandScale?.trim()) {
    Object.assign(parameters, parseWanxExpandScales(params.expandScale.trim()))
  }
  if (fnName === 'super_resolution' && params.upscaleFactor != null) {
    parameters.upscale_factor = Math.max(1, Math.min(4, Math.round(Number(params.upscaleFactor))))
  }
  if (fnName === 'doodle' && params.isSketch != null) {
    parameters.is_sketch = params.isSketch
  }
  Object.assign(parameters, extraParams)

  const body: Record<string, unknown> = { model, input, parameters }
  const { submitHeaders, pollHeaders } = finalizeSubmitHeaders(
    buildAuthHeaders(provider),
    extraHeaders,
    body,
    url,
    warnings,
    { asyncHeader: true },
  )

  let raw = (await requestJson(url, {
    headers: submitHeaders,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: dashscopeHooks,
  })) as Record<string, unknown>

  raw = await pollDashScopeTaskIfNeeded(
    raw,
    url,
    pollHeaders,
    provider.requestTimeoutMs,
    params.outputFormat,
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, params.outputFormat, warnings, { hooks: dashscopeHooks }),
  )
}


// ============================================================================
// 独立协议 9：通义万相初代 wanx-v1（06 §6.3.8：纯北京异步、10 种尖括号风格、ref_img 垫图，无 prompt_extend/watermark）
// ============================================================================
export async function executeWanxV1(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, false)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)
  collectLifecycleWarnings(url, model, warnings)

  if (refImages.length > 1) {
    throw new ApiError(
      'reference',
      tr('wanx-v1 最多仅支持 1 张垫图（ref_img）', 'wanx-v1 supports at most 1 reference image (ref_img).'),
    )
  }
  if (prompt.length > 800) {
    warnings.push(
      tr('wanx-v1 正向提示词上限 800 字符，超长将被截断', 'wanx-v1 prompt limit is 800 chars; excess text will be truncated.'),
    )
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  const input: Record<string, unknown> = {
    prompt,
    ...(params.negativePrompt?.trim() ? { negative_prompt: params.negativePrompt.trim() } : {}),
    ...(refImages[0] ? { ref_img: await blobToSniffedDataUrl(refImages[0]) } : {}),
    ...(isPlainObject(extraInput) ? extraInput : {}),
  }

  const parameters: Record<string, unknown> = {
    n: Math.max(1, Math.min(4, Math.round(Number(params.n) || 1))),
  }
  const sz = (params.size?.trim() || '1024*1024').replace(/^(\d+)x(\d+)$/i, '$1*$2')
  parameters.size = sz
  if (params.style) parameters.style = params.style
  if (params.seed != null) parameters.seed = params.seed
  if (refImages[0] || typeof input.ref_img === 'string') {
    if (params.strength != null) {
      parameters.ref_strength = Math.max(0, Math.min(1, Number(params.strength)))
    }
    if (params.refMode) {
      parameters.ref_mode = params.refMode
    }
  }
  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }
  // 06 §6.3.8：wanx-v1 不支持 prompt_extend 与 watermark
  delete parameters.prompt_extend
  delete parameters.watermark

  const body: Record<string, unknown> = { model, input, parameters }
  const { submitHeaders, pollHeaders } = finalizeSubmitHeaders(
    buildAuthHeaders(provider),
    extraHeaders,
    body,
    url,
    warnings,
    { asyncHeader: true },
  )

  let raw = (await requestJson(url, {
    headers: submitHeaders,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: dashscopeHooks,
  })) as Record<string, unknown>

  raw = await pollDashScopeTaskIfNeeded(
    raw,
    url,
    pollHeaders,
    provider.requestTimeoutMs,
    params.outputFormat,
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, params.outputFormat, warnings, { hooks: dashscopeHooks }),
  )
}

