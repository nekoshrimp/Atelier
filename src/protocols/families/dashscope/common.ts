import { tr } from '@/lib/i18n'
import { imageMimeFromBytes } from '@/storage/imageMeta'
import {
  buildAuthHeaders,
  getDashScopeRegion,
  isDashScopeCodingOrTokenPlanUrl,
  isDashScopeOpenAiCompatModel,
  isDashScopeSharedDomainUrl,
  isDashScopeTrialUrl,
  isDashScopeUrl,
  resolveImageEndpoint,
  type DashScopeRegion,
} from '../../endpoints'
import { ApiError, blobToDataUrl, requestJson, safeSnippet } from '../../http'
import { dashscopeHooks, extractDashScopeImages } from '../../hooks/dashscope'
import {
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import {
  DASHSCOPE_HEADER_KEYS,
  DASHSCOPE_POLL_DELAYS_MS,
  parseDashScopeBboxList,
  parseDashScopeColorPalette,
  REGION_BJ_SG,
  REGION_TRIAL,
} from './helpers'

export interface DashScopeModelCaps {
  requireRefImages: boolean
  allowRefImages: boolean
  maxRefs?: number
  allowPromptExtend: boolean
  allowPromptExtendMode?: boolean
  allowEnableThinking?: boolean
  allowResponseFormat?: boolean
  allowWatermark?: boolean
  omitCountParam?: boolean
  allowThinkingMode: boolean
  allowSequential: boolean
  maxSequentialCount?: number
  allowColorPalette?: boolean
  allowInterleave?: boolean
  allowBboxList?: boolean
  allowNegativePrompt: boolean
  maxCount?: number
  allow4k?: boolean
  restrict4kToPureT2i?: boolean
  allowAsyncMode?: boolean
  supportedRegions?: DashScopeRegion[]
  maxRefBytes?: number
  maxPromptChars?: number
  maxNegativePromptChars?: number
  pixelAreaBounds?: {
    min: number
    max: number
    maxPureT2iPro?: number
    minRatio?: number
    maxRatio?: number
    minSide?: number
    maxSide?: number
  }
}


export async function blobToSniffedDataUrl(img: RefImageInput): Promise<string> {
  let mime = img.blob.type || img.mime || 'image/png'
  try {
    const head = new Uint8Array(await img.blob.slice(0, 64).arrayBuffer())
    if (head.byteLength > 0) {
      mime = imageMimeFromBytes(head, mime)
    }
  } catch {
    // ignore sniffing fallback
  }
  return blobToDataUrl(img.blob, mime)
}

export function extractDashScopeExtraHeaders(extra: Record<string, unknown>): {
  extraHeaders: Record<string, string>
  cleanedExtra: Record<string, unknown>
} {
  const extraHeaders: Record<string, string> = {}
  const cleanedExtra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(extra)) {
    if (k === 'headers' && isPlainObject(v)) {
      for (const [hk, hv] of Object.entries(v)) {
        if (typeof hv === 'string' && hv.trim()) {
          extraHeaders[hk] = hv.trim()
        }
      }
      continue
    }
    if (DASHSCOPE_HEADER_KEYS.has(k.toLowerCase()) && typeof v === 'string' && v.trim()) {
      extraHeaders[k] = v.trim()
      continue
    }
    cleanedExtra[k] = v
  }
  return { extraHeaders, cleanedExtra }
}

export function hasOssUriDeep(value: unknown): boolean {
  if (typeof value === 'string') return /^oss:\/\//i.test(value.trim())
  if (Array.isArray(value)) return value.some(hasOssUriDeep)
  if (isPlainObject(value)) return Object.values(value).some(hasOssUriDeep)
  return false
}

export function normalizeAliyunHttpUrls(result: AdapterResult): AdapterResult {
  let changed = false
  const images = result.images.map((img) => {
    if (img.kind === 'url' && /^http:\/\/[^/]+\.aliyuncs\.com\//i.test(img.value)) {
      changed = true
      return { ...img, value: img.value.replace(/^http:\/\//i, 'https://') }
    }
    return img
  })
  return changed ? { ...result, images } : result
}

export function parsePixelDimensions(raw: string): { w: number; h: number } | null {
  const m = /^(\d+)\s*[*x×]\s*(\d+)$/i.exec(raw.trim())
  if (!m) return null
  const w = Number(m[1])
  const h = Number(m[2])
  return w > 0 && h > 0 ? { w, h } : null
}

export function collectLifecycleWarnings(url: string, model: string, warnings: string[]): void {
  if (!isDashScopeUrl(url)) return
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')

  // 06 §6.2.5：2026-10-10 已正式停服（EoS）
  if (
    /^qwen-image(?:-plus|-max|-edit(?:-(?:plus|max))?)?(?:-\d{4}-\d{2}-\d{2})?$/i.test(clean)
  ) {
    warnings.push(
      tr(
        `${model} 已于 2026-10-10 正式下线（EoS），建议迁移至 qwen-image-3.0-pro / qwen-image-2.1-turbo`,
        `${model} reached End-of-Service on 2026-10-10. Migrate to qwen-image-3.0-pro or qwen-image-2.1-turbo.`,
      ),
    )
    return
  }

  // 06 §6.2.1 / §6.2.3 / §6.2.5：退市过渡期（统一于 2027-03-01 EoS）
  if (
    clean === 'qwen-image-2.0-pro-2026-03-03' ||
    /^wan2[-_.]?6[-_.](?:image|t2i)$/i.test(clean) ||
    /^wan2[-_.]?5[-_.](?:t2i|i2i)-preview$/i.test(clean) ||
    /^wan2[-_.]?2[-_.]t2i-plus$/i.test(clean) ||
    /^wanx?2[-_.]?1[-_.]t2i-(?:plus|turbo)$/i.test(clean) ||
    /^wanx2[-_.]?0[-_.]t2i-turbo$/i.test(clean) ||
    /^wanx-v1$/i.test(clean) ||
    /^wan2[-_.]?7[-_.]image-realtime$/i.test(clean) ||
    /^qwen-mt-image$/i.test(clean)
  ) {
    warnings.push(
      tr(
        `${model} 已进入百炼退市过渡期（计划 2027-03-01 正式停服 EoS），建议尽快迁移至现役推荐模型`,
        `${model} is in DashScope sunset transition (EoS 2027-03-01). Consider migrating to a current GA model.`,
      ),
    )
  }
}

export function validateDashScopeDomainAndRegion(
  url: string,
  model: string,
  supportedRegions?: DashScopeRegion[],
): void {
  if (isDashScopeCodingOrTokenPlanUrl(url)) {
    throw new ApiError(
      'configuration',
      tr(
        '百炼 Token Plan / Coding Plan 域名（token-plan.*.maas.aliyuncs.com / coding.dashscope.aliyuncs.com）仅限交互式编程工具使用，不支持图像原生 /api/v1 端点',
        'DashScope Token Plan / Coding Plan hosts do not support native /api/v1 image endpoints.',
      ),
    )
  }

  const region = getDashScopeRegion(url)
  if (isDashScopeTrialUrl(url) && region && !REGION_TRIAL.includes(region)) {
    throw new ApiError(
      'configuration',
      tr(
        `百炼试用域名 trial.{region}.maas.aliyuncs.com 仅支持北京 (cn-beijing)、新加坡 (ap-southeast-1) 与香港 (cn-hongkong)，不支持 ${region}`,
        `DashScope trial domain only supports cn-beijing, ap-southeast-1, and cn-hongkong (not ${region}).`,
      ),
    )
  }

  if (!region) return

  if (supportedRegions && !supportedRegions.includes(region)) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 未在百炼 ${region} 地域部署（仅支持：${supportedRegions.join(' / ')}）`,
        `${model} is not deployed in DashScope region ${region} (supported: ${supportedRegions.join(', ')})`,
      ),
    )
  }

  // 06 §6.2.3 & §6.3.6：2.1 文生图跨区 Model ID 差异（北京带 x，新加坡去 x）
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  if (region === 'ap-southeast-1' && /^wanx2\.1-t2i-(?:plus|turbo)$/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `新加坡地域（ap-southeast-1）的万相 2.1 文生图模型 ID 不含字母 x，请改用 ${clean.replace(/^wanx/, 'wan')}`,
        `In Singapore (ap-southeast-1), Wan 2.1 T2I omits the 'x': use ${clean.replace(/^wanx/, 'wan')}.`,
      ),
    )
  }
  if (region === 'cn-beijing' && /^wan2\.1-t2i-(?:plus|turbo)$/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `北京地域（cn-beijing）的万相 2.1 文生图模型 ID 含字母 x，请改用 ${clean.replace(/^wan/, 'wanx')}`,
        `In Beijing (cn-beijing), Wan 2.1 T2I includes 'x': use ${clean.replace(/^wan/, 'wanx')}.`,
      ),
    )
  }
}

export function formatDashScopeTaskError(
  code: string,
  message: string,
  taskStatus: string,
): string {
  const detail = message || code || taskStatus
  if (code === 'IPInfringementSuspect') {
    return tr(
      `百炼异步任务触发版权/IP 拦截（IPInfringementSuspect）：可设 prompt_extend=false 后重试（${detail}）`,
      `DashScope async task triggered IP/copyright filter (IPInfringementSuspect); try prompt_extend=false (${detail})`,
    )
  }
  if (code === 'DataInspectionFailed') {
    return tr(
      `百炼异步任务触发内容安全拦截（DataInspectionFailed：${detail}）`,
      `DashScope async task blocked by content safety (DataInspectionFailed: ${detail})`,
    )
  }
  if (taskStatus === 'UNKNOWN') {
    return tr(
      '百炼异步任务状态为 UNKNOWN（任务不存在、已超过 24 小时保留期，或轮询域名/业务空间与提交时不一致）',
      'DashScope task status UNKNOWN (expired >24h, missing, or region/workspace mismatch)',
    )
  }
  return tr(
    `百炼异步任务失败（${code ? `${code}: ` : ''}${detail}）`,
    `DashScope async task failed (${code ? `${code}: ` : ''}${detail})`,
  )
}

export async function cancelDashScopeAsyncTaskBestEffort(
  origin: string,
  taskId: string,
  headers: Record<string, string>,
): Promise<void> {
  if (!origin || !taskId) return
  try {
    await fetch(`${origin}/api/v1/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: 'POST',
      headers,
    })
  } catch {
    // 06 §6.4.2 ⑤：取消接口仅支持 PENDING 排队态，RUNNING/终态报 400 UnsupportedOperation，静默兜底即可
  }
}

export async function pollDashScopeTaskIfNeeded(
  initialRaw: Record<string, unknown>,
  url: string,
  baseHeaders: Record<string, string>,
  timeoutMs: number,
  outputFormat: string | undefined,
  signal: AbortSignal | undefined,
  warnings: string[],
): Promise<Record<string, unknown>> {
  const directImages = extractDashScopeImages(initialRaw, outputFormat)
  const outObj = isPlainObject(initialRaw?.output) ? initialRaw.output : null
  const taskId = typeof outObj?.task_id === 'string' ? outObj.task_id : null
  if (directImages.length > 0 || !taskId) return initialRaw

  let origin = ''
  try {
    origin = new URL(url).origin
  } catch {
    return initialRaw
  }
  if (!origin) return initialRaw

  const taskUrl = `${origin}/api/v1/tasks/${encodeURIComponent(taskId)}`
  const deadline = Date.now() + timeoutMs
  let raw = initialRaw
  let taskStatus = String(outObj?.task_status || '').toUpperCase()
  let attempt = 0

  while (Date.now() < deadline && taskStatus !== 'SUCCEEDED') {
    const delayMs =
      DASHSCOPE_POLL_DELAYS_MS[Math.min(attempt, DASHSCOPE_POLL_DELAYS_MS.length - 1)]
    attempt += 1
    try {
      await sleepAbortable(delayMs, signal)
    } catch (err) {
      if (signal?.aborted) {
        await cancelDashScopeAsyncTaskBestEffort(origin, taskId, baseHeaders)
      }
      throw err
    }

    try {
      raw = (await requestJson(taskUrl, {
        method: 'GET',
        headers: baseHeaders,
        signal,
        timeoutMs: 30000,
        hooks: dashscopeHooks,
      })) as Record<string, unknown>
    } catch (err) {
      if (signal?.aborted) {
        await cancelDashScopeAsyncTaskBestEffort(origin, taskId, baseHeaders)
      }
      throw err
    }

    const polledOut = isPlainObject(raw?.output) ? raw.output : null
    taskStatus = String(polledOut?.task_status || '').toUpperCase()
    if (taskStatus === 'SUCCEEDED') break
    if (taskStatus === 'FAILED' || taskStatus === 'CANCELED' || taskStatus === 'UNKNOWN') {
      const errCode = typeof polledOut?.code === 'string' ? polledOut.code : ''
      const errMsg = typeof polledOut?.message === 'string' ? polledOut.message : ''
      throw new ApiError(
        'api',
        formatDashScopeTaskError(errCode, errMsg, taskStatus),
        safeSnippet(raw),
      )
    }
  }

  if (taskStatus !== 'SUCCEEDED') {
    await cancelDashScopeAsyncTaskBestEffort(origin, taskId, baseHeaders)
    throw new ApiError(
      'timeout',
      tr('百炼异步任务轮询超时', 'DashScope async task polling timed out'),
    )
  }

  // 06 §6.4.2 ③：经典 output.results[] n>1 部分成功容错告警
  const finalOut = isPlainObject(raw?.output) ? raw.output : null
  if (Array.isArray(finalOut?.results)) {
    const failedItems = (finalOut.results as Record<string, unknown>[]).filter(
      (item) => isPlainObject(item) && typeof item.url !== 'string' && (item.code || item.message),
    )
    if (failedItems.length > 0) {
      const succeededCount = finalOut.results.length - failedItems.length
      const firstReason = String(failedItems[0].code || failedItems[0].message || 'FAILED')
      warnings.push(
        tr(
          `部分子图生成失败（成功 ${succeededCount} / 失败 ${failedItems.length}，原因：${firstReason}），仅按成功张数计费`,
          `Partial failure (${succeededCount} succeeded / ${failedItems.length} failed: ${firstReason}); billed only for succeeded images.`,
        ),
      )
    }
  }

  return raw
}

export function finalizeSubmitHeaders(
  baseHeaders: Record<string, string>,
  extraHeaders: Record<string, string>,
  body: Record<string, unknown>,
  url: string,
  warnings: string[],
  opts: { asyncHeader?: boolean; sseHeader?: boolean } = {},
): { submitHeaders: Record<string, string>; pollHeaders: Record<string, string> } {
  const pollHeaders: Record<string, string> = { ...baseHeaders }
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (k.toLowerCase() === 'x-dashscope-workspace') {
      pollHeaders[k] = v
    }
  }

  const submitHeaders: Record<string, string> = {
    ...baseHeaders,
    ...extraHeaders,
  }
  if (opts.asyncHeader) {
    submitHeaders['X-DashScope-Async'] = 'enable'
  }
  if (opts.sseHeader) {
    submitHeaders['X-DashScope-Sse'] = 'enable'
  }
  if (hasOssUriDeep(body)) {
    submitHeaders['X-DashScope-OssResourceResolve'] = 'enable'
    const region = getDashScopeRegion(url)
    if (region && !REGION_BJ_SG.includes(region)) {
      warnings.push(
        tr(
          `检测到 oss:// 临时资源地址，但当前地域（${region}）不支持百炼临时上传接口（仅限 cn-beijing / ap-southeast-1）`,
          `Detected oss:// URI, but temporary OSS uploads are only supported in cn-beijing / ap-southeast-1 (not ${region}).`,
        ),
      )
    }
  }
  return { submitHeaders, pollHeaders }
}

export async function executeIsolatedDashScope(
  ctx: GenerateContext,
  caps: DashScopeModelCaps,
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const interleaveOn = caps.allowInterleave === true && params.enableInterleave === true

  if (caps.requireRefImages && !interleaveOn && refImages.length === 0) {
    throw new ApiError(
      'reference',
      tr(
        `${model} 在当前模式下需要先添加至少 1 张参考图`,
        `${model} requires at least 1 input reference image in this mode`,
      ),
    )
  }
  if (!caps.allowRefImages && refImages.length > 0) {
    throw new ApiError(
      'reference',
      tr(
        `该百炼纯文生图模型 (${model}) 不支持传入参考图，改图请改用 qwen-image-3.0-pro 或 wan2.7-image-pro`,
        `This DashScope text-to-image model (${model}) does not accept reference images. Use qwen-image-3.0-pro or wan2.7-image-pro for editing.`,
      ),
    )
  }
  const effectiveMaxRefs = interleaveOn ? 1 : caps.maxRefs
  if (effectiveMaxRefs != null && refImages.length > effectiveMaxRefs) {
    throw new ApiError(
      'reference',
      tr(
        `${model} 在当前模式下单次最多支持传入 ${effectiveMaxRefs} 张参考图`,
        `${model} accepts at most ${effectiveMaxRefs} reference image(s) in this mode`,
      ),
    )
  }
  if (caps.maxRefBytes) {
    for (const img of refImages) {
      if (img.blob.size > caps.maxRefBytes) {
        const limitMb = Math.round(caps.maxRefBytes / (1024 * 1024))
        throw new ApiError(
          'reference',
          tr(
            `${model} 单张参考图大小不能超过 ${limitMb} MB`,
            `${model} reference image must be <= ${limitMb} MB`,
          ),
        )
      }
    }
  }

  let url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const warnings: string[] = []
  validateDashScopeDomainAndRegion(url, model, caps.supportedRegions)
  collectLifecycleWarnings(url, model, warnings)

  // 06 §6.1.3 & §6.3.1 / §6.3.3：显式开启异步双模（仅支持双模的模型）
  if (params.dashscopeAsync === true) {
    if (!caps.allowAsyncMode) {
      throw new ApiError(
        'configuration',
        tr(
          `${model} 仅支持原生同步调用，不支持异步 image-generation 端点`,
          `${model} only supports synchronous multimodal-generation and does not support async mode`,
        ),
      )
    }
    if (
      provider.endpointMode !== 'full' &&
      /\/services\/aigc\/multimodal-generation\/generation\/?$/i.test(url)
    ) {
      url = url.replace(
        /\/services\/aigc\/multimodal-generation\/generation\/?$/i,
        '/services/aigc/image-generation/generation',
      )
    }
  }

  // 06 §6.3.1 & §6.3.3：拒绝不支持异步的模型钉死异步端点
  if (/\/services\/aigc\/image-generation\/generation\/?$/i.test(url) && caps.allowAsyncMode === false) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 不支持异步端点 /api/v1/services/aigc/image-generation/generation，请改用同步 multimodal-generation/generation`,
        `${model} does not support async /api/v1/services/aigc/image-generation/generation; use sync multimodal-generation.`,
      ),
    )
  }

  // 06 §6.1.2 & §6.3.5：法兰克福（eu-central-1）禁止对 wan2.6-* 调用同步端点
  const region = getDashScopeRegion(url)
  const cleanModel = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  if (
    region === 'eu-central-1' &&
    /^wan2[-_.]?6[-_.](?:image|t2i)$/i.test(cleanModel) &&
    /\/services\/aigc\/multimodal-generation\/generation\/?$/i.test(url)
  ) {
    throw new ApiError(
      'configuration',
      tr(
        `法兰克福地域（eu-central-1）对 ${model} 仅支持异步端点 /api/v1/services/aigc/image-generation/generation，同步调用会返回 InvalidParameter`,
        `Frankfurt (eu-central-1) only supports async /api/v1/services/aigc/image-generation/generation for ${model}.`,
      ),
    )
  }

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)

  if (caps.maxPromptChars && prompt.length > caps.maxPromptChars) {
    warnings.push(
      tr(
        `提示词长度（${prompt.length} 字符）超过 ${model} 上限（${caps.maxPromptChars} 字符），服务端将自动截断`,
        `Prompt length (${prompt.length} chars) exceeds ${model} limit (${caps.maxPromptChars} chars) and will be truncated.`,
      ),
    )
  }
  if (
    caps.allowNegativePrompt &&
    caps.maxNegativePromptChars &&
    params.negativePrompt &&
    params.negativePrompt.trim().length > caps.maxNegativePromptChars
  ) {
    warnings.push(
      tr(
        `反向提示词超过 ${caps.maxNegativePromptChars} 字符上限，服务端将自动截断`,
        `Negative prompt exceeds ${caps.maxNegativePromptChars} chars and will be truncated.`,
      ),
    )
  }

  // 06 §6.3.1：prompt_extend_mode="agent" 仅限文生图（T2I），图生图传入必报 400
  if (caps.allowPromptExtendMode && params.promptExtendMode === 'agent' && refImages.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 的 prompt_extend_mode="agent" 仅支持纯文生图（T2I），图生图/编辑模式请切换为 "direct"`,
        `${model} prompt_extend_mode="agent" is text-to-image only; switch to "direct" when using reference images.`,
      ),
    )
  }

  // OpenAI 兼容端点：/compatible-mode/v1/images/generations（06 §6.1.3 & §6.3.1）
  if (/\/compatible-mode(?:\/v\d+)?\/images\/generations\/?$/i.test(url)) {
    if (isDashScopeSharedDomainUrl(url)) {
      throw new ApiError(
        'configuration',
        tr(
          '百炼传统共享域名（dashscope*.aliyuncs.com）不挂载 /compatible-mode/v1/images/generations（会返回 404）；请改用业务空间专属域名 https://{WorkspaceId}.{region}.maas.aliyuncs.com 或原生 /api/v1 端点',
          'Traditional DashScope shared domains (dashscope*.aliyuncs.com) return 404 on /compatible-mode/v1/images/generations. Use your workspace MaaS domain or native /api/v1.',
        ),
      )
    }
    if (isDashScopeUrl(url) && !isDashScopeOpenAiCompatModel(model)) {
      throw new ApiError(
        'configuration',
        tr(
          `百炼 OpenAI 兼容端点仅支持 qwen-image-3.0* 与 qwen-image-2.1*，${model} 请改用原生 /api/v1 端点`,
          `DashScope OpenAI-compatible endpoint only supports qwen-image-3.0* and qwen-image-2.1*. Use native /api/v1 for ${model}.`,
        ),
      )
    }

    const compatN = Math.max(1, Math.min(caps.maxCount || 6, Math.round(Number(params.n) || 1)))
    const compatBody: Record<string, unknown> = {
      model,
      prompt,
      n: compatN,
    }
    if (params.size?.trim()) {
      const sz = params.size.trim()
      compatBody.size =
        sz.toLowerCase() === 'auto' ? 'auto' : sz.replace(/^(\d+)\s*[*×]\s*(\d+)$/i, '$1x$2')
    }
    if (caps.allowResponseFormat && params.responseFormat) {
      compatBody.response_format = params.responseFormat
    }
    if (caps.allowWatermark !== false && params.watermark != null) {
      compatBody.watermark = params.watermark
    }
    if (caps.allowPromptExtend && params.promptExtend != null) {
      compatBody.prompt_extend = params.promptExtend
    }
    if (caps.allowPromptExtendMode && params.promptExtendMode) {
      compatBody.prompt_extend_mode = params.promptExtendMode
    }
    if (
      caps.allowEnableThinking &&
      params.enableThinking != null &&
      params.promptExtend !== false
    ) {
      compatBody.enable_thinking = params.enableThinking
    }
    if (caps.allowNegativePrompt && params.negativePrompt?.trim()) {
      compatBody.negative_prompt = params.negativePrompt.trim()
    }
    if (params.seed != null) compatBody.seed = params.seed
    if (refImages.length > 0) {
      const urls = await Promise.all(refImages.map(blobToSniffedDataUrl))
      compatBody.image = urls.length === 1 ? urls[0] : urls
    }
    overlayExtraOntoBody(compatBody, extra)
    if (
      compatBody.image === null ||
      (Array.isArray(compatBody.image) && compatBody.image.length === 0)
    ) {
      delete compatBody.image
    }

    const { submitHeaders } = finalizeSubmitHeaders(
      buildAuthHeaders(provider),
      extraHeaders,
      compatBody,
      url,
      warnings,
    )
    const raw = await requestJson(url, {
      headers: submitHeaders,
      body: compatBody,
      signal,
      timeoutMs: compatN > 1 ? Math.max(provider.requestTimeoutMs, 600_000) : provider.requestTimeoutMs,
      hooks: dashscopeHooks,
    })
    return normalizeAliyunHttpUrls(
      buildAdapterResult(raw, params.outputFormat, warnings, { hooks: dashscopeHooks }),
    )
  }

  const isLegacyText2Image = /\/services\/aigc\/text2image\/image-synthesis\/?$/i.test(url)
  const isImage2Image = /\/services\/aigc\/image2image\/image-synthesis\/?$/i.test(url)
  const isAsyncImageGen = /\/services\/aigc\/image-generation\/generation\/?$/i.test(url)
  const isSyncMultimodal = /\/services\/aigc\/multimodal-generation\/generation\/?$/i.test(url)
  const needsAsyncHeader = isLegacyText2Image || isImage2Image || isAsyncImageGen

  // 06 §6.3.1：b64_json 仅支持 qwen-image-3.0* / 2.1* 同步调用；异步端点传 b64_json 必报 InvalidParameter
  if (params.responseFormat === 'b64_json') {
    if (!caps.allowResponseFormat) {
      throw new ApiError(
        'configuration',
        tr(
          `${model} 不支持 response_format="b64_json"（仅 qwen-image-3.0* 与 2.1* 同步调用支持）`,
          `${model} does not support response_format="b64_json" (only sync qwen-image-3.0* / 2.1* support it).`,
        ),
      )
    }
    if (needsAsyncHeader) {
      throw new ApiError(
        'configuration',
        tr(
          '百炼异步接口不支持 response_format="b64_json"（会导致任务返回 InvalidParameter），请切回同步模式或改用 "url"',
          'DashScope async endpoints reject response_format="b64_json" (InvalidParameter). Use sync mode or "url".',
        ),
      )
    }
  }

  let effectiveN = Math.max(1, Math.round(Number(params.n) || 1))
  let effectiveSequential: boolean | null = null
  if (!isLegacyText2Image && !isImage2Image && caps.allowSequential) {
    if (params.sequentialMode === 'auto') {
      effectiveSequential = true
    } else if (params.sequentialMode === 'disabled') {
      effectiveSequential = false
    } else if (effectiveN > 4) {
      effectiveSequential = true
    }
    const maxAllowed = effectiveSequential ? caps.maxSequentialCount || 12 : 4
    if (effectiveN > maxAllowed) {
      warnings.push(
        tr(
          `非组图模式下单次最多生成 ${maxAllowed} 张，已自动收束为 ${maxAllowed}（开启组图套图后支持最多 12 张）`,
          `Non-sequential mode supports up to ${maxAllowed} images; clamped to ${maxAllowed} (enable sequential mode for up to 12).`,
        ),
      )
      effectiveN = maxAllowed
    }
  } else if (interleaveOn) {
    effectiveN = 1
  } else if (caps.maxCount) {
    effectiveN = Math.min(caps.maxCount, effectiveN)
  }

  const parameters: Record<string, unknown> = {}
  if (!caps.omitCountParam) {
    parameters.n = effectiveN
  }

  if (caps.allowResponseFormat && params.responseFormat && !needsAsyncHeader) {
    parameters.response_format = params.responseFormat
  }

  const rawSize = params.size?.trim() || ''
  if (rawSize && rawSize.toLowerCase() !== 'auto') {
    const starSize = rawSize.replace(/^(\d+)\s*[x×*]\s*(\d+)$/i, '$1*$2')
    const dims = parsePixelDimensions(starSize)
    if (dims && caps.pixelAreaBounds) {
      const area = dims.w * dims.h
      const ratio = dims.w / dims.h
      const maxArea =
        caps.pixelAreaBounds.maxPureT2iPro &&
        caps.allow4k &&
        refImages.length === 0 &&
        effectiveSequential !== true
          ? caps.pixelAreaBounds.maxPureT2iPro
          : interleaveOn
            ? 1280 * 1280
            : caps.pixelAreaBounds.max
      if (caps.pixelAreaBounds.minSide && (dims.w < caps.pixelAreaBounds.minSide || dims.h < caps.pixelAreaBounds.minSide)) {
        throw new ApiError(
          'configuration',
          tr(
            `${model} 单边像素不能小于 ${caps.pixelAreaBounds.minSide}（当前 ${starSize}）`,
            `${model} width/height must be >= ${caps.pixelAreaBounds.minSide}px (got ${starSize})`,
          ),
        )
      }
      if (caps.pixelAreaBounds.maxSide && (dims.w > caps.pixelAreaBounds.maxSide || dims.h > caps.pixelAreaBounds.maxSide)) {
        throw new ApiError(
          'configuration',
          tr(
            `${model} 单边像素不能超过 ${caps.pixelAreaBounds.maxSide}（当前 ${starSize}）`,
            `${model} width/height must be <= ${caps.pixelAreaBounds.maxSide}px (got ${starSize})`,
          ),
        )
      }
      if (area < caps.pixelAreaBounds.min || area > maxArea) {
        throw new ApiError(
          'configuration',
          tr(
            `${model} 自定义尺寸 ${starSize}（${area.toLocaleString()} px）超出合法总像素范围 [${caps.pixelAreaBounds.min.toLocaleString()}, ${maxArea.toLocaleString()}]`,
            `${model} custom size ${starSize} (${area.toLocaleString()} px) is outside [${caps.pixelAreaBounds.min.toLocaleString()}, ${maxArea.toLocaleString()}]`,
          ),
        )
      }
      if (
        (caps.pixelAreaBounds.minRatio && ratio < caps.pixelAreaBounds.minRatio - 1e-6) ||
        (caps.pixelAreaBounds.maxRatio && ratio > caps.pixelAreaBounds.maxRatio + 1e-6)
      ) {
        throw new ApiError(
          'configuration',
          tr(
            `${model} 自定义尺寸 ${starSize} 宽高比超出官方允许范围`,
            `${model} custom size ${starSize} aspect ratio is outside the allowed range`,
          ),
        )
      }
    }
    parameters.size = starSize
  } else if (params.resolution && !interleaveOn) {
    // 06 §6.3.5：wan2.6-image 图文混排（enable_interleave=true）严禁传 "1K"/"2K" 字符串档位！
    let tier = params.resolution.toUpperCase()
    if (tier === '4K' && caps.allow4k === false) {
      warnings.push(
        tr(
          `${model} 最高支持 2K（不支持 4K），已自动降档为 2K`,
          `${model} supports up to 2K (no 4K); downgraded to 2K.`,
        ),
      )
      tier = '2K'
    } else if (
      caps.restrict4kToPureT2i &&
      tier === '4K' &&
      (refImages.length > 0 || effectiveSequential === true)
    ) {
      warnings.push(
        tr(
          'Wan 2.7 Pro 的 4K 仅支持纯文生图（无参考图且非组图），编辑/套图模式已自动降档为 2K 以避免 400',
          'Wan 2.7 Pro 4K is text-to-image only (no refs/sequential); downgraded to 2K to avoid HTTP 400.',
        ),
      )
      tier = '2K'
    }
    parameters.size = tier
  }

  if (caps.allowWatermark !== false && params.watermark != null) {
    parameters.watermark = params.watermark
  }
  if (caps.allowPromptExtend && !interleaveOn && params.promptExtend != null) {
    parameters.prompt_extend = params.promptExtend
  }
  if (caps.allowPromptExtendMode && params.promptExtendMode) {
    parameters.prompt_extend_mode = params.promptExtendMode
  }
  if (
    caps.allowEnableThinking &&
    params.enableThinking != null &&
    params.promptExtend !== false
  ) {
    parameters.enable_thinking = params.enableThinking
  }
  // 06 §6.3.4：Wan 2.7 的 thinking_mode 仅在 enable_sequential=false 且无参考图时有效
  if (
    !isLegacyText2Image &&
    !isImage2Image &&
    caps.allowThinkingMode &&
    params.thinkingMode != null &&
    effectiveSequential !== true &&
    refImages.length === 0
  ) {
    parameters.thinking_mode = params.thinkingMode
  }
  if (effectiveSequential !== null) {
    parameters.enable_sequential = effectiveSequential
  }
  if (caps.allowColorPalette && params.paletteColors?.trim()) {
    if (effectiveSequential === true) {
      warnings.push(
        tr(
          'Wan 2.7 开启组图（enable_sequential=true）时不支持 color_palette，已自动省略配色参数',
          'Wan 2.7 color_palette is incompatible with enable_sequential=true and was omitted.',
        ),
      )
    } else {
      parameters.color_palette = parseDashScopeColorPalette(params.paletteColors)
    }
  }

  let needsSseHeader = false
  if (caps.allowInterleave && params.enableInterleave != null) {
    parameters.enable_interleave = params.enableInterleave
    if (params.enableInterleave) {
      if (params.maxImages != null) {
        parameters.max_images = Math.max(1, Math.min(5, Math.round(params.maxImages)))
      }
      // 06 §6.1.4 & §6.3.5 & §6.4.3：同步端点 + enable_interleave=true 强制必须同时传 stream: true 与 X-DashScope-Sse: enable
      if (isSyncMultimodal) {
        parameters.stream = true
        needsSseHeader = true
      }
    }
  }
  if (!isLegacyText2Image && !isImage2Image && caps.allowBboxList && params.bboxList?.trim()) {
    parameters.bbox_list = parseDashScopeBboxList(params.bboxList.trim(), refImages.length)
  }
  if (params.seed != null) parameters.seed = params.seed
  if (!isLegacyText2Image && !isImage2Image && caps.allowNegativePrompt && params.negativePrompt?.trim()) {
    parameters.negative_prompt = params.negativePrompt.trim()
  }

  const { input: extraInput, parameters: extraParams, ...restExtra } = extra
  if (isPlainObject(extraParams)) {
    Object.assign(parameters, extraParams)
  }
  for (const [k, v] of Object.entries(restExtra)) {
    if (k !== 'model') parameters[k] = v
  }
  if (parameters.enable_sequential === true) {
    delete parameters.thinking_mode
    delete parameters.color_palette
  }
  // 防御：异步端点或非混排模式不得携带 stream: true
  if (!isSyncMultimodal || !interleaveOn) {
    if (caps.allowInterleave) {
      delete parameters.stream
      needsSseHeader = false
    }
  }

  let body: Record<string, unknown>
  if (isLegacyText2Image) {
    body = {
      model,
      input: {
        prompt,
        ...(caps.allowNegativePrompt && params.negativePrompt?.trim()
          ? { negative_prompt: params.negativePrompt.trim() }
          : {}),
        ...(isPlainObject(extraInput) ? extraInput : {}),
      },
      parameters,
    }
  } else if (isImage2Image) {
    const urls = await Promise.all(refImages.map(blobToSniffedDataUrl))
    body = {
      model,
      input: {
        prompt,
        images: urls,
        ...(caps.allowNegativePrompt && params.negativePrompt?.trim()
          ? { negative_prompt: params.negativePrompt.trim() }
          : {}),
        ...(isPlainObject(extraInput) ? extraInput : {}),
      },
      parameters,
    }
  } else {
    const content: Record<string, unknown>[] = []
    for (const img of refImages) {
      content.push({ image: await blobToSniffedDataUrl(img) })
    }
    content.push({ text: prompt })
    body = {
      model,
      input: {
        messages: [{ role: 'user', content }],
        ...(isPlainObject(extraInput) ? extraInput : {}),
      },
      parameters,
    }
  }

  const { submitHeaders, pollHeaders } = finalizeSubmitHeaders(
    buildAuthHeaders(provider),
    extraHeaders,
    body,
    url,
    warnings,
    { asyncHeader: needsAsyncHeader, sseHeader: needsSseHeader },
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
// 独立协议 1：阿里百炼 Z-Image Turbo（06 §6.3.3：纯同步、京/新、仅 size/prompt_extend/seed，严禁传 n/watermark）
// ============================================================================
