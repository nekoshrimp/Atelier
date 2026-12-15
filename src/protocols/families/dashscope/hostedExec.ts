import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../../endpoints'
import { ApiError, blobToDataUrl, requestJson } from '../../http'
import { dashscopeHooks } from '../../hooks/dashscope'
import { overlayToBinaryMaskBlob } from '../../maskCanvas'
import { buildAdapterResult, isPlainObject, mergeExtraOptions } from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import {
  blobToSniffedDataUrl,
  extractDashScopeExtraHeaders,
  finalizeSubmitHeaders,
  normalizeAliyunHttpUrls,
  parsePixelDimensions,
  pollDashScopeTaskIfNeeded,
  validateDashScopeDomainAndRegion,
} from './common'
import {
  REGION_BEIJING_ONLY,
  REGION_BJ_SG,
  VIDU_Q2_FAST_1K_SIZES,
  VIDU_Q31_ASPECT_RATIOS,
} from './helpers'

function countEnglishAndNonEnglish(text: string): { en: number; nonEn: number } {
  let en = 0
  let nonEn = 0
  for (const ch of text) {
    if (ch.charCodeAt(0) <= 0x7f) en += 1
    else nonEn += 1
  }
  return { en, nonEn }
}

export async function executeDashScopeKlingLongImage(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  // 06 §6.3.10 ①：kling-v4-long-image-generation 严禁传 input.element_list
  if (isPlainObject(extraInput) && extraInput.element_list !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'kling-v4-long-image-generation 严禁传入 input.element_list（会直接返回 InvalidParameter）',
        'kling-v4-long-image-generation forbids input.element_list (InvalidParameter).',
      ),
    )
  }

  const skill =
    (isPlainObject(extraParams) && typeof extraParams.skill === 'string' && extraParams.skill.trim()) ||
    params.klingSkill?.trim() ||
    'ecommerce'
  if (skill !== 'ecommerce' && skill !== 'webpage') {
    throw new ApiError(
      'configuration',
      tr('可灵长图 skill 仅支持 "ecommerce" 或 "webpage"', 'Kling long-image skill must be "ecommerce" or "webpage".'),
    )
  }

  if (skill === 'ecommerce' && (refImages.length < 1 || refImages.length > 3)) {
    throw new ApiError(
      'reference',
      tr(
        '可灵长图 skill="ecommerce" 必传 1–3 张商品参考图（且严禁传 content[].image_type）',
        'Kling long-image skill="ecommerce" requires 1–3 product images (and forbids content[].image_type).',
      ),
    )
  }
  if (skill === 'webpage' && refImages.length > 2) {
    throw new ApiError(
      'reference',
      tr(
        '可灵长图 skill="webpage" 最多支持 2 张参考图（至多 1 张 style + 1 张 subject）',
        'Kling long-image skill="webpage" accepts at most 2 reference images (at most 1 style + 1 subject).',
      ),
    )
  }

  for (const img of refImages) {
    if (img.blob.size > 30 * 1024 * 1024) {
      throw new ApiError(
        'reference',
        tr('可灵 V4 长图单张参考图不能超过 30 MB', 'Kling V4 long-image reference image must be <= 30 MB.'),
      )
    }
  }

  const { en, nonEn } = countEnglishAndNonEnglish(prompt)
  if (en / 166000 + nonEn / 71000 > 1) {
    warnings.push(
      tr('提示词超出可灵长图字数混合上限（纯英文 ≤166,000 / 非英文 ≤71,000）', 'Prompt exceeds Kling long-image character limit.'),
    )
  }

  const content: Record<string, unknown>[] = []
  const webpageRoles: ('style' | 'subject')[] = ['style', 'subject']
  for (let i = 0; i < refImages.length; i += 1) {
    const dataUrl = await blobToSniffedDataUrl(refImages[i])
    if (skill === 'webpage') {
      content.push({ image: dataUrl, image_type: webpageRoles[i] })
    } else {
      content.push({ image: dataUrl })
    }
  }
  content.push({ text: prompt })

  const resolution = (params.resolution || '1k').toLowerCase()
  const parameters: Record<string, unknown> = {
    skill,
    resolution: resolution === '2k' ? '2k' : '1k',
    n: 1,
  }
  if (skill === 'ecommerce' && params.klingLength) {
    parameters.length = params.klingLength
  }
  if (params.watermark != null) parameters.watermark = params.watermark
  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }
  if (parameters.skill === 'webpage') {
    delete parameters.length
  }
  delete parameters.aspect_ratio
  delete parameters.result_type

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
      ...(isPlainObject(extraInput) ? extraInput : {}),
    },
    parameters,
  }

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
    'png',
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, 'png', warnings, { hooks: dashscopeHooks }),
  )
}


export async function executeDashScopeKlingImage(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const lower = model.trim().toLowerCase()
  const isV4 = /kling-v4/i.test(lower)
  const isV3Omni = /kling-v3-omni/i.test(lower)
  const isV3 = !isV4 && !isV3Omni

  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []
  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  const elementList =
    isPlainObject(extraInput) && Array.isArray(extraInput.element_list)
      ? extraInput.element_list
      : []

  if (isV3 && elementList.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        'kling/kling-v3-image-generation 不支持 input.element_list 主体库，请改用 kling-v3-omni 或 kling-v4',
        'kling-v3-image-generation does not support input.element_list; use kling-v3-omni or kling-v4.',
      ),
    )
  }

  const maxTotalRefs = isV3 ? 1 : 10
  if (refImages.length + elementList.length > maxTotalRefs) {
    throw new ApiError(
      'reference',
      tr(
        `${model} 的参考图与 element_list 总数不能超过 ${maxTotalRefs}（当前 ${refImages.length + elementList.length}）`,
        `${model} accepts at most ${maxTotalRefs} total reference images + element_list items.`,
      ),
    )
  }

  const maxBytes = isV4 ? 30 * 1024 * 1024 : 10 * 1024 * 1024
  for (const img of refImages) {
    if (img.blob.size > maxBytes) {
      const limitMb = Math.round(maxBytes / (1024 * 1024))
      throw new ApiError(
        'reference',
        tr(`${model} 单张参考图不能超过 ${limitMb} MB`, `${model} reference image must be <= ${limitMb} MB`),
      )
    }
  }
  if (refImages.length > 0) {
    warnings.push(
      tr(
        `${model} 官方文档要求参考图为公网 HTTP/HTTPS URL（本机上传图已转 Data URL；若被官方拒绝请改用公网图链）`,
        `${model} officially expects public HTTP/HTTPS reference URLs (local blobs sent as Data URLs).`,
      ),
    )
  }

  if (isV4) {
    const { en, nonEn } = countEnglishAndNonEnglish(prompt)
    if (en / 50000 + nonEn / 21000 > 1) {
      warnings.push(
        tr('提示词超过 Kling V4 字数上限（纯英文 ≤50,000 / 非英文 ≤21,000）', 'Prompt exceeds Kling V4 character limit.'),
      )
    }
  } else if (prompt.length > 2500) {
    warnings.push(
      tr(`${model} 提示词上限 2500 字符`, `${model} prompt limit is 2500 chars.`),
    )
  }

  const content: Record<string, unknown>[] = []
  for (const img of refImages) {
    content.push({ image: await blobToSniffedDataUrl(img) })
  }
  content.push({ text: prompt })

  // 06 §6.3.10 ①：resolution 的 k 必须小写！
  const allowedRes = isV4 ? ['2k', '4k', '8k'] : isV3Omni ? ['1k', '2k', '4k'] : ['1k', '2k']
  const defaultRes = isV4 ? '2k' : '1k'
  const requestedRes = (params.resolution || defaultRes).toLowerCase()
  const resolution = allowedRes.includes(requestedRes) ? requestedRes : defaultRes

  const allowedRatios = isV4
    ? ['auto', '9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9', '21:9']
    : ['16:9', '9:16', '1:1']
  const defaultRatio = isV4 ? 'auto' : '16:9'
  const requestedRatio = params.ratio || defaultRatio
  const aspectRatio = allowedRatios.includes(requestedRatio) ? requestedRatio : defaultRatio

  const parameters: Record<string, unknown> = {
    resolution,
    aspect_ratio: aspectRatio,
  }

  const isSeries = !isV3 && params.sequentialMode === 'auto'
  if (!isV3) {
    parameters.result_type = isSeries ? 'series' : 'single'
  }
  if (isSeries) {
    if (params.maxImages != null) {
      const maxSeries = isV4 ? 10 : 9
      const amt = Math.round(Number(params.maxImages))
      if (amt < 2 || amt > maxSeries) {
        throw new ApiError(
          'configuration',
          tr(
            `${model} 组图张数 series_amount 必须在 2–${maxSeries} 之间`,
            `${model} series_amount must be between 2 and ${maxSeries}.`,
          ),
        )
      }
      parameters.series_amount = amt
    } else if (isV4) {
      parameters.series_amount = 'auto'
    } else {
      parameters.series_amount = 4
    }
  } else {
    parameters.n = Math.max(1, Math.min(9, Math.round(Number(params.n) || 1)))
  }

  if (params.watermark != null) parameters.watermark = params.watermark
  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }
  if (typeof parameters.resolution === 'string') {
    parameters.resolution = parameters.resolution.toLowerCase()
  }

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
      ...(isPlainObject(extraInput) ? extraInput : {}),
    },
    parameters,
  }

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
    'png',
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, 'png', warnings, { hooks: dashscopeHooks }),
  )
}


function validateViduTotalRefBytes(refImages: RefImageInput[]): void {
  const totalBytes = refImages.reduce((sum, img) => sum + img.blob.size, 0)
  if (totalBytes > 50 * 1024 * 1024) {
    throw new ApiError(
      'reference',
      tr(
        `Vidu 单次请求所有参考图总大小不能超过 50 MB（当前 ${(totalBytes / (1024 * 1024)).toFixed(1)} MB）`,
        `Total size of all Vidu reference images must be <= 50 MB (got ${(totalBytes / (1024 * 1024)).toFixed(1)} MB).`,
      ),
    )
  }
}

export async function executeDashScopeViduI25(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)
  if (refImages.length > 16) {
    throw new ApiError(
      'reference',
      tr(`${model} 最多支持 16 张参考图`, `${model} accepts at most 16 reference images.`),
    )
  }
  validateViduTotalRefBytes(refImages)
  if (prompt.length > 32000) {
    warnings.push(
      tr(`${model} 提示词上限 32,000 字符`, `${model} prompt limit is 32,000 chars.`),
    )
  }

  const bg = params.background || ''
  const fmt = params.outputFormat || ''
  if (bg === 'transparent' && fmt === 'jpeg') {
    throw new ApiError(
      'configuration',
      tr(
        'Vidu i2.5 透明背景 (background="transparent") 必须配合 png 或 webp，不可选 jpeg',
        'Vidu i2.5 background="transparent" requires png or webp output_format (not jpeg).',
      ),
    )
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  const content: Record<string, unknown>[] = []
  for (const img of refImages) {
    content.push({ image: await blobToSniffedDataUrl(img) })
  }
  content.push({ text: prompt })

  const parameters: Record<string, unknown> = {
    n: Math.max(1, Math.min(10, Math.round(Number(params.n) || 1))),
  }

  const rawSize = params.size?.trim() || ''
  if (rawSize) {
    if (rawSize.toLowerCase() === 'auto') {
      parameters.size = 'auto'
    } else {
      const starSize = rawSize.replace(/^(\d+)\s*[x×*]\s*(\d+)$/i, '$1*$2')
      const dims = parsePixelDimensions(starSize)
      if (!dims) {
        throw new ApiError(
          'configuration',
          tr(`Vidu i2.5 自定义尺寸格式无效：${rawSize}（示例 2048*1152 或 auto）`, `Invalid Vidu i2.5 size: ${rawSize}`),
        )
      }
      const area = dims.w * dims.h
      const ratio = dims.w / dims.h
      if (
        dims.w % 16 !== 0 ||
        dims.h % 16 !== 0 ||
        Math.max(dims.w, dims.h) > 3840 ||
        area < 655360 ||
        area > 8294400 ||
        ratio < 1 / 3 - 1e-6 ||
        ratio > 3 + 1e-6
      ) {
        throw new ApiError(
          'configuration',
          tr(
            `Vidu i2.5 自定义尺寸 ${starSize} 须满足：宽高 16 倍数、最长边 ≤3840、比例 1:3~3:1、总像素 [655,360, 8,294,400]`,
            `Vidu i2.5 size ${starSize} must be multiples of 16, longest side <= 3840, ratio 1:3..3:1, area [655360, 8294400].`,
          ),
        )
      }
      parameters.size = starSize
    }
  }

  if (params.quality) parameters.quality = params.quality
  if (bg) parameters.background = bg
  if (fmt) parameters.output_format = fmt
  if (params.seed != null) parameters.seed = params.seed
  if (params.watermark != null) parameters.watermark = params.watermark

  if (markup) {
    if (refImages.length === 0) {
      warnings.push(
        tr('Vidu i2.5 的 mask 仅在带参考图的编辑任务中生效，纯文生图已忽略遮罩', 'Vidu i2.5 mask only applies with reference images; ignored for T2I.'),
      )
    } else {
      const binMask = await overlayToBinaryMaskBlob(markup.blob)
      parameters.mask = { image: await blobToDataUrl(binMask, 'image/png') }
    }
  }

  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
      ...(isPlainObject(extraInput) ? extraInput : {}),
    },
    parameters,
  }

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
    fmt || 'png',
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, fmt || 'png', warnings, { hooks: dashscopeHooks }),
  )
}


export async function executeDashScopeViduQ31Fast(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, REGION_BEIJING_ONLY)
  if (refImages.length > 14) {
    throw new ApiError(
      'reference',
      tr(`${model} 最多支持 14 张参考图`, `${model} accepts at most 14 reference images.`),
    )
  }
  validateViduTotalRefBytes(refImages)
  if (prompt.length > 5000) {
    warnings.push(tr(`${model} 提示词上限 5000 字符`, `${model} prompt limit is 5000 chars.`))
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  const content: Record<string, unknown>[] = []
  for (const img of refImages) {
    content.push({ image: await blobToSniffedDataUrl(img) })
  }
  content.push({ text: prompt })

  const parameters: Record<string, unknown> = { n: 1 }
  const resTier = params.resolution?.trim().toUpperCase() || ''
  const customSize = params.size?.trim().replace(/^(\d+)\s*[x×*]\s*(\d+)$/i, '$1*$2') || ''

  // 06 §6.3.10 ②：viduq3.1-fast 必须在 resolution (1K/2K/4K 大写 K) 与白名单 size 之间二选一必填
  if (resTier === '1K' || resTier === '2K' || resTier === '4K') {
    parameters.resolution = resTier
    if (params.ratio && VIDU_Q31_ASPECT_RATIOS.includes(params.ratio)) {
      parameters.aspect_ratio = params.ratio
    }
  } else if (customSize) {
    parameters.size = customSize
  }

  if (params.watermark != null) parameters.watermark = params.watermark
  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }
  // seed 不生效，移除避免无效透传；未传 resolution 时禁传 aspect_ratio
  delete parameters.seed
  if (parameters.resolution) {
    parameters.resolution = String(parameters.resolution).toUpperCase()
    delete parameters.size
  } else {
    delete parameters.aspect_ratio
  }

  if (!parameters.resolution && !parameters.size) {
    throw new ApiError(
      'configuration',
      tr(
        'viduq3.1-fast_reference2image 必须在 resolution（1K/2K/4K）与白名单 size 之间至少传入其一，两者不可同时省略',
        'viduq3.1-fast_reference2image requires either resolution (1K/2K/4K) or a whitelist size.',
      ),
    )
  }

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
      ...(isPlainObject(extraInput) ? extraInput : {}),
    },
    parameters,
  }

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
    'png',
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, 'png', warnings, { hooks: dashscopeHooks }),
  )
}


export async function executeDashScopeViduWhitelist(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const lower = model.trim().toLowerCase()
  const isGlobalViduImage = /(?:^|\/)vidu-image_reference2image$/i.test(lower)
  const isQ2Fast = /viduq2[-_.]fast/i.test(lower)

  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(
    url,
    model,
    isGlobalViduImage ? REGION_BJ_SG : REGION_BEIJING_ONLY,
  )
  if (refImages.length > 14) {
    throw new ApiError(
      'reference',
      tr(`${model} 最多支持 14 张参考图`, `${model} accepts at most 14 reference images.`),
    )
  }
  validateViduTotalRefBytes(refImages)
  if (prompt.length > 5000) {
    warnings.push(tr(`${model} 提示词上限 5000 字符`, `${model} prompt limit is 5000 chars.`))
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const { input: extraInput, parameters: extraParams, ...restExtra } = extra

  const content: Record<string, unknown>[] = []
  for (const img of refImages) {
    content.push({ image: await blobToSniffedDataUrl(img) })
  }
  content.push({ text: prompt })

  const size = (params.size?.trim() || '1024*1024').replace(/^(\d+)\s*[x×*]\s*(\d+)$/i, '$1*$2')
  if (isQ2Fast && !VIDU_Q2_FAST_1K_SIZES.has(size)) {
    throw new ApiError(
      'configuration',
      tr(
        `viduq2-fast_reference2image 仅支持 1K 档 10 种白名单尺寸（不支持 2K/4K），当前 ${size} 不在白名单内`,
        `viduq2-fast_reference2image only supports the 10 1K whitelist sizes (no 2K/4K); ${size} is invalid.`,
      ),
    )
  }

  const parameters: Record<string, unknown> = {
    n: 1,
    size,
  }
  if (params.seed != null) parameters.seed = params.seed
  if (params.watermark != null) parameters.watermark = params.watermark
  if (isPlainObject(extraParams)) Object.assign(parameters, extraParams)
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }

  const body: Record<string, unknown> = {
    model,
    input: {
      messages: [{ role: 'user', content }],
      ...(isPlainObject(extraInput) ? extraInput : {}),
    },
    parameters,
  }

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
    'png',
    signal,
    warnings,
  )

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, 'png', warnings, { hooks: dashscopeHooks }),
  )
}

