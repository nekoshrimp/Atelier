import { imageMimeFromBytes, readImageDimensions } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isXaiOfficialUrl,
  isXaiUsRegionalUrl,
  normalizedApiBase,
  resolveImageEndpoint,
} from '../../endpoints'
import {
  ApiError,
  blobToBase64,
  requestJson,
  safeSnippet,
  type ErrorCategory,
  type RequestHooks,
} from '../../http'
import { openaiResponsesHooks } from '../../hooks/openai'
import { xaiHooks } from '../../hooks/xai'
import {
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import { extractXaiMetadataSummary } from './helpers'

const xaiResponsesHooks: RequestHooks = {
  parseError: xaiHooks.parseError,
  createSseParser: openaiResponsesHooks.createSseParser,
  extractImages: openaiResponsesHooks.extractImages,
  extractRevisedPrompt: openaiResponsesHooks.extractRevisedPrompt,
}

const MAX_XAI_REF_BYTES = 25 * 1024 * 1024 // 08 §8.3.2：单图上限 25 MiB
const MIN_XAI_REF_EDGE = 8 // 08 §8.3.2：宽高均 >= 8px
const MIN_XAI_REF_PIXELS = 512 // 08 §8.3.2：总像素 >= 512px
const XAI_ALLOWED_REF_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const XAI_STORAGE_MIN_EXPIRES_S = 3600 // 1 小时
const XAI_STORAGE_MAX_EXPIRES_S = 2_592_000 // 30 天

const XAI_DEFERRED_ERROR_CATEGORY: Record<string, ErrorCategory> = {
  invalid_argument: 'configuration',
  permission_denied: 'auth',
  failed_precondition: 'configuration',
  service_unavailable: 'api',
  internal_error: 'api',
}

/**
 * 08 §8.1 & §8.2.2：将 xAI 的 USD ticks（10^-10 USD，适用于 usage.cost_in_usd_ticks、
 * image_price 与 pricing[].price_per_image）换算为美元金额。
 */

function assertNotXaiUsRegionalHost(url: string): void {
  if (isXaiUsRegionalUrl(url)) {
    throw new ApiError(
      'configuration',
      tr(
        'xAI 美国区域端点 https://us.api.x.ai/v1 当前仅服务文本模型（grok-4.7 / grok-4.6），不提供图像生成与编辑 API（请求必返 404）。请切换回全球唯一生图入口 https://api.x.ai/v1',
        'xAI US regional endpoint https://us.api.x.ai/v1 is text-only (grok-4.7 / grok-4.6) and does not serve image APIs (returns 404). Switch to https://api.x.ai/v1.',
      ),
    )
  }
}

async function validateAndEncodeXaiRefImage(img: RefImageInput, index: number): Promise<string> {
  if (img.blob.size > MAX_XAI_REF_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `第 ${index + 1} 张参考图超过 xAI 单图 25 MiB 上限，请压缩后再试`,
        `Reference image #${index + 1} exceeds xAI 25 MiB per-image limit.`,
      ),
    )
  }

  let mime = (img.blob.type || img.mime || '').toLowerCase().split(';')[0].trim()
  if (mime === 'image/jpg') mime = 'image/jpeg'
  if (!mime || mime === 'application/octet-stream') {
    try {
      const head = new Uint8Array(await img.blob.slice(0, 64).arrayBuffer())
      mime = imageMimeFromBytes(head, '')
    } catch {
      // ignore sniff errors
    }
  }
  if (!XAI_ALLOWED_REF_MIMES.has(mime)) {
    throw new ApiError(
      'reference',
      tr(
        `第 ${index + 1} 张参考图格式 (${mime || 'unknown'}) 不被 xAI 支持，仅接受 JPEG、PNG 或 WebP`,
        `Reference image #${index + 1} format (${mime || 'unknown'}) is unsupported by xAI. Only JPEG, PNG, and WebP are accepted.`,
      ),
    )
  }

  let width = typeof img.width === 'number' && img.width > 0 ? img.width : null
  let height = typeof img.height === 'number' && img.height > 0 ? img.height : null
  if (!(width && height)) {
    const dims = await readImageDimensions(img.blob)
    if (dims && dims.width > 0 && dims.height > 0) {
      width = dims.width
      height = dims.height
    }
  }
  if (width && height) {
    if (width < MIN_XAI_REF_EDGE || height < MIN_XAI_REF_EDGE || width * height < MIN_XAI_REF_PIXELS) {
      throw new ApiError(
        'reference',
        tr(
          `第 ${index + 1} 张参考图尺寸 (${width}×${height}) 过小：xAI 要求宽高均 ≥ ${MIN_XAI_REF_EDGE}px 且总像素 ≥ ${MIN_XAI_REF_PIXELS}px`,
          `Reference image #${index + 1} (${width}x${height}) is too small: xAI requires width/height >= ${MIN_XAI_REF_EDGE}px and total pixels >= ${MIN_XAI_REF_PIXELS}px.`,
        ),
      )
    }
  }

  const b64 = await blobToBase64(img.blob)
  return `data:${mime};base64,${b64}`
}

function validateXaiImageInputObject(entry: unknown, label: string): void {
  if (!isPlainObject(entry)) {
    throw new ApiError(
      'configuration',
      tr(
        `xAI 编辑参数 ${label} 必须是包含 url 或 file_id 的 JSON 对象`,
        `xAI edit parameter ${label} must be a JSON object with url or file_id.`,
      ),
    )
  }
  const urlVal =
    typeof entry.url === 'string' && entry.url.trim()
      ? entry.url.trim()
      : typeof entry.image_url === 'string' && entry.image_url.trim()
        ? entry.image_url.trim()
        : ''
  const fileIdVal = typeof entry.file_id === 'string' && entry.file_id.trim() ? entry.file_id.trim() : ''
  if (urlVal && fileIdVal) {
    throw new ApiError(
      'configuration',
      tr(
        `xAI 编辑参数 ${label} 中的 url 与 file_id 互斥，请仅保留其一`,
        `xAI edit parameter ${label} forbids specifying both url and file_id together.`,
      ),
    )
  }
  if (!urlVal && !fileIdVal) {
    throw new ApiError(
      'configuration',
      tr(
        `xAI 编辑参数 ${label} 必须填写 url（公网 HTTPS 或 Data URI）或 file_id（Files API）`,
        `xAI edit parameter ${label} requires either url (public HTTPS / Data URI) or file_id (Files API).`,
      ),
    )
  }
  if (urlVal.startsWith('data:')) {
    const mimeMatch = /^data:([^;,]+)/i.exec(urlVal)
    const dataMime = (mimeMatch?.[1] || '').toLowerCase()
    if (!XAI_ALLOWED_REF_MIMES.has(dataMime)) {
      throw new ApiError(
        'reference',
        tr(
          `xAI 编辑参数 ${label} 的 Data URI 格式 (${dataMime || 'unknown'}) 不受支持，仅接受 image/jpeg、image/png、image/webp`,
          `xAI edit parameter ${label} Data URI MIME (${dataMime || 'unknown'}) is unsupported. Use image/jpeg, image/png, or image/webp.`,
        ),
      )
    }
  }
}

function validateXaiStorageOptions(storage: unknown): void {
  if (!isPlainObject(storage)) {
    throw new ApiError(
      'configuration',
      tr('xAI storage_options 必须是 JSON 对象', 'xAI storage_options must be a JSON object.'),
    )
  }
  if (typeof storage.filename !== 'string' || !storage.filename.trim()) {
    throw new ApiError(
      'configuration',
      tr(
        '启用 xAI storage_options 时 filename 为必填非空字符串（如 "garden.jpg"）',
        'xAI storage_options requires a non-empty filename string (e.g. "garden.jpg").',
      ),
    )
  }
  let fileExpires: number | null = null
  if (storage.expires_after !== undefined && storage.expires_after !== null) {
    const v = Number(storage.expires_after)
    if (!Number.isInteger(v) || v < XAI_STORAGE_MIN_EXPIRES_S || v > XAI_STORAGE_MAX_EXPIRES_S) {
      throw new ApiError(
        'configuration',
        tr(
          `xAI storage_options.expires_after 须为 ${XAI_STORAGE_MIN_EXPIRES_S}–${XAI_STORAGE_MAX_EXPIRES_S} 秒之间的整数（1 小时–30 天），或留空/null 永久保存`,
          `xAI storage_options.expires_after must be an integer between ${XAI_STORAGE_MIN_EXPIRES_S} and ${XAI_STORAGE_MAX_EXPIRES_S} seconds (1h–30d), or omitted/null for permanent storage.`,
        ),
      )
    }
    fileExpires = v
  }
  if (isPlainObject(storage.public_url)) {
    const pubExp = storage.public_url.expires_after
    if (pubExp !== undefined && pubExp !== null) {
      const pv = Number(pubExp)
      if (!Number.isInteger(pv) || pv < XAI_STORAGE_MIN_EXPIRES_S || pv > XAI_STORAGE_MAX_EXPIRES_S) {
        throw new ApiError(
          'configuration',
          tr(
            `xAI storage_options.public_url.expires_after 须为 ${XAI_STORAGE_MIN_EXPIRES_S}–${XAI_STORAGE_MAX_EXPIRES_S} 秒之间的整数（1 小时–30 天）`,
            `xAI storage_options.public_url.expires_after must be an integer between ${XAI_STORAGE_MIN_EXPIRES_S} and ${XAI_STORAGE_MAX_EXPIRES_S} seconds (1h–30d).`,
          ),
        )
      }
      // 08 §8.3.1：仅当同时显式设置了非空的 storage_options.expires_after 时要求 public_url.expires_after <= storage_options.expires_after
      if (fileExpires != null && pv > fileExpires) {
        throw new ApiError(
          'configuration',
          tr(
            `xAI storage_options.public_url.expires_after (${pv}s) 不能大于 storage_options.expires_after (${fileExpires}s)`,
            `xAI storage_options.public_url.expires_after (${pv}s) cannot exceed storage_options.expires_after (${fileExpires}s).`,
          ),
        )
      }
    }
  }
}

function inspectXaiResponseAndBuildResult(
  raw: Record<string, unknown>,
  warnings: string[],
): AdapterResult {
  const summary = extractXaiMetadataSummary(raw)
  const result = buildAdapterResult(raw, undefined, warnings, { hooks: xaiHooks })

  if (summary.moderatedCount > 0) {
    if (result.images.length === 0) {
      throw new ApiError(
        'api',
        tr(
          `xAI 生成后内容审核拦截了全部 ${summary.moderatedCount} 张结果（respect_moderation: false；按官方规范此类请求仍按标准单价计费）`,
          `xAI post-generation content moderation blocked all ${summary.moderatedCount} image(s) (respect_moderation: false; billed per standard pricing).`,
        ),
        safeSnippet(raw),
      )
    }
    warnings.push(
      tr(
        `xAI 生成后内容审核过滤了 ${summary.moderatedCount} 张结果（respect_moderation: false），已保留其余 ${result.images.length} 张`,
        `xAI post-generation content moderation filtered ${summary.moderatedCount} image(s) (respect_moderation: false); kept ${result.images.length}.`,
      ),
    )
  }

  for (const fileMeta of summary.files) {
    if (fileMeta.storageError) {
      warnings.push(
        tr(
          `xAI Files API 持久化失败（第 ${fileMeta.index + 1} 张）：${fileMeta.storageError}`,
          `xAI Files API persistence error (image #${fileMeta.index + 1}): ${fileMeta.storageError}`,
        ),
      )
    }
    if (fileMeta.publicUrlError) {
      warnings.push(
        tr(
          `xAI 公开 CDN 链接创建失败（第 ${fileMeta.index + 1} 张，私有 file_id 仍可用）：${fileMeta.publicUrlError}`,
          `xAI public CDN URL failed (image #${fileMeta.index + 1}; private file_id still valid): ${fileMeta.publicUrlError}`,
        ),
      )
    }
  }

  return warnings.length > 0 ? { ...result, warnings: [...warnings] } : result
}

function buildXaiDeferredFailureError(polled: Record<string, unknown>): ApiError {
  const errObj = isPlainObject(polled.error) ? polled.error : null
  const code = typeof errObj?.code === 'string' ? errObj.code.trim() : ''
  const msg = typeof errObj?.message === 'string' ? errObj.message.trim() : ''
  const category: ErrorCategory = XAI_DEFERRED_ERROR_CATEGORY[code] || 'api'
  const suffix = [code, msg].filter(Boolean).join(': ') || 'failed'
  const extraHint =
    code === 'permission_denied'
      ? tr('（请检查 API Key 或团队权限）', ' (check API Key or team permissions)')
      : code === 'failed_precondition'
        ? tr('（请检查账户/ZDR/预签名上传前置条件）', ' (check account/ZDR/upload preconditions)')
        : code === 'service_unavailable' || code === 'internal_error'
          ? tr('（服务端瞬时故障，可退避重试）', ' (transient server error; safe to retry)')
          : ''
  return new ApiError(
    category,
    tr(
      `xAI 延迟生图失败（${suffix}）${extraHint}`,
      `xAI deferred image generation failed (${suffix})${extraHint}`,
    ),
    safeSnippet(polled),
  )
}

export async function executeIsolatedXaiGrok(
  ctx: GenerateContext,
  opts: {
    allowEdits: boolean
    allowResolution: boolean
    allow15k?: boolean
    allowQuality: boolean
    maxRefs: number
  },
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  if (!prompt.trim()) {
    throw new ApiError(
      'configuration',
      tr('xAI 生图/编辑接口要求 prompt 为非空文本字符串', 'xAI image generation/edits require a non-empty prompt.'),
    )
  }

  const extra = mergeExtraOptions(ctx)
  const hasExtraEditInput =
    extra.image !== undefined || (Array.isArray(extra.images) && extra.images.length > 0)
  const isEditing = refImages.length > 0 || hasExtraEditInput

  if (!opts.allowEdits && isEditing) {
    throw new ApiError(
      'reference',
      tr(
        'grok-2-image 仅支持纯文生图（且已在官方下线），带参考图改图请选用 grok-imagine-image-2.0',
        'grok-2-image is text-to-image only (and deprecated). Use grok-imagine-image-2.0 for image editing.',
      ),
    )
  }

  const warnings: string[] = []
  const slugLower = model.trim().toLowerCase().replace(/^(?:x-?ai|spacexai)\//, '')
  // 08 §8.2.1：已退役/下线模型生命周期提示（pro / quality 已静默重定向至 2.0 low，grok-2-image 已下线）
  if (/^grok-2-image(?:$|-)/i.test(slugLower)) {
    warnings.push(
      tr(
        `${model} 已于 2026 年初从 xAI 在役目录移除下线，请迁移至 grok-imagine-image-2.0 或 grok-imagine-image`,
        `${model} was deprecated and removed from xAI active catalog in early 2026; migrate to grok-imagine-image-2.0 or grok-imagine-image.`,
      ),
    )
  } else if (/^grok-imagine-image-pro(?:$|[-:@])/i.test(slugLower)) {
    warnings.push(
      tr(
        `${model} 已于 2026-05-15 退役并级联重定向至 grok-imagine-image-2.0 (quality: "low")，建议显式迁移至 grok-imagine-image-2.0`,
        `${model} retired on 2026-05-15 and redirects to grok-imagine-image-2.0 (quality: "low"). Migrate to grok-imagine-image-2.0.`,
      ),
    )
  } else if (/^grok-imagine-image-quality(?:$|[-:@])/i.test(slugLower)) {
    warnings.push(
      tr(
        `${model} 已于 2026-11-02 退役并静默重定向至 grok-imagine-image-2.0 (quality: "low")，建议显式迁移至 grok-imagine-image-2.0`,
        `${model} retired on 2026-11-02 and silently redirects to grok-imagine-image-2.0 (quality: "low"). Migrate to grok-imagine-image-2.0.`,
      ),
    )
  }

  if (markup) {
    warnings.push(
      tr(
        'xAI 图像编辑接口不支持局部遮罩/涂鸦层（mask/markup），已忽略标注图层，请在提示词中描述编辑区域',
        'xAI image edits do not support local mask/markup overlays; ignored overlay—describe the edited area in the prompt.',
      ),
    )
  }

  let usedRefs = refImages
  if (refImages.length > opts.maxRefs) {
    warnings.push(
      tr(
        `xAI 编辑接口单次最多支持 ${opts.maxRefs} 张参考图，已自动截取前 ${opts.maxRefs} 张`,
        `xAI edits accept up to ${opts.maxRefs} reference images; used the first ${opts.maxRefs}.`,
      ),
    )
    usedRefs = refImages.slice(0, opts.maxRefs)
  }

  const url = resolveImageEndpoint(provider, model, isEditing)
  assertNotXaiUsRegionalHost(url)
  const wireModel = isXaiOfficialUrl(url) ? model.replace(/^(?:x-?ai|spacexai)\//i, '') : model
  const n = Math.max(1, Math.min(10, Number(params.n) || 1))

  // xAI 原生不接受 output_format / size / style（传任一均报 400）
  const body: Record<string, unknown> = {
    model: wireModel,
    prompt,
    n,
  }
  if (opts.allowEdits && params.ratio && params.ratio !== 'auto') {
    body.aspect_ratio = params.ratio
  }
  if (opts.allowResolution && params.resolution) {
    // 08 §8.3.1：xAI REST 严格要求小写 "1k" | "1.5k" | "2k"（即使走反代同样必须是小写）
    const resLower = params.resolution.toLowerCase()
    if (opts.allow15k === false && resLower === '1.5k') {
      warnings.push(
        tr(
          'grok-imagine-image (1.0) 主要面向 1k / 2k 统一定价，1.5k 为 2.0 分级档位',
          'grok-imagine-image (1.0) is priced flat for 1k/2k; 1.5k is primarily a grok-imagine-image-2.0 tier.',
        ),
      )
    }
    body.resolution = resLower
  }
  if (opts.allowQuality && params.quality) {
    body.quality = params.quality
  }
  if (params.responseFormat) body.response_format = params.responseFormat
  if (opts.allowEdits && params.xaiDeferred === true) {
    body.deferred = true
  }
  // 08 §8.3.1：/v1/images/* 直接调用仍使用 user（safety_identifier 仅开放于 Chat/Responses/Batch）
  const endUser = (params.safetyIdentifier || '').trim()
  if (endUser) {
    body.user = endUser
  }

  // 08 §8.3.2：xAI /v1/images/edits 原生仅接收 application/json（绝不发 multipart/form-data 或像素 size）
  if (usedRefs.length > 0) {
    const urls = await Promise.all(
      usedRefs.map((img, i) => validateAndEncodeXaiRefImage(img, i)),
    )
    if (urls.length === 1) {
      body.image = { type: 'image_url', url: urls[0] }
    } else {
      body.images = urls.map((u) => ({ type: 'image_url', url: u }))
    }
  }

  overlayExtraOntoBody(body, extra)

  // 08 §8.3.1：若在 extra 中误填 safety_identifier，自动提醒并迁移至 /v1/images/* 的 user 字段
  if (body.safety_identifier !== undefined) {
    const sid = typeof body.safety_identifier === 'string' ? body.safety_identifier.trim() : ''
    delete body.safety_identifier
    if (sid && !body.user) body.user = sid
    warnings.push(
      tr(
        'xAI /v1/images/* 端点暂未开放 safety_identifier（仅 Chat/Responses/Batch 可用），已自动改用 user 字段',
        'xAI /v1/images/* does not accept safety_identifier (Chat/Responses/Batch only); mapped to user instead.',
      ),
    )
  }

  // 08 §8.4：明确不支持的参数强拦截（避免白撞 400）
  if (body.size !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'xAI 图像端点明确不支持 size 参数（会直接返回 HTTP 400），请改用 aspect_ratio 与 resolution（"1k"/"1.5k"/"2k"）',
        'xAI image endpoints explicitly reject the size parameter (HTTP 400). Use aspect_ratio and resolution ("1k"/"1.5k"/"2k").',
      ),
    )
  }
  if (body.style !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'xAI 图像端点明确不支持 style 参数（会直接返回 HTTP 400），请移除该字段',
        'xAI image endpoints explicitly reject the style parameter (HTTP 400). Please remove it.',
      ),
    )
  }

  // 08 §8.3.1 & §8.4：quality 仅 2.0 支持且仅开放 low / medium / auto（传 high 必拒单）
  if (body.quality !== undefined && body.quality !== null && body.quality !== '') {
    if (!opts.allowQuality) {
      throw new ApiError(
        'configuration',
        tr(
          `${wireModel} 不支持 quality 参数（仅 grok-imagine-image-2.0 支持），请移除 quality 或切换至 grok-imagine-image-2.0`,
          `${wireModel} does not support quality (grok-imagine-image-2.0 only). Remove quality or switch to grok-imagine-image-2.0.`,
        ),
      )
    }
    const q = String(body.quality).toLowerCase()
    if (!['low', 'medium', 'auto'].includes(q)) {
      throw new ApiError(
        'configuration',
        tr(
          `xAI quality 仅支持 "low" / "medium" / "auto"（传 "${String(body.quality)}" 会被官方 400 拒单）`,
          `xAI quality only allows "low", "medium", or "auto" ("${String(body.quality)}" is rejected with HTTP 400).`,
        ),
      )
    }
    body.quality = q
  }

  // 08 §8.3.1：deferred=true 仅支持 response_format: "url"
  const effectiveN = Math.max(1, Math.min(10, Number(body.n) || n))
  if (body.deferred === true && body.response_format === 'b64_json') {
    throw new ApiError(
      'configuration',
      tr(
        'xAI 延迟异步模式（deferred: true）仅支持 response_format: "url"（ZDR 模式下须搭配 output.upload_urls），不可与 b64_json 同用',
        'xAI deferred mode (deferred: true) only supports response_format: "url" (plus output.upload_urls under ZDR) and cannot be combined with b64_json.',
      ),
    )
  }

  // 08 §8.3.1：output.upload_urls 预签名 PUT 校验（数组长度必须严格等于 n，且仅适用于 response_format: "url"）
  if (body.output !== undefined && body.output !== null) {
    if (!isPlainObject(body.output) || !Array.isArray(body.output.upload_urls)) {
      throw new ApiError(
        'configuration',
        tr(
          'xAI output 字段必须为 { "upload_urls": string[] } 结构',
          'xAI output must be an object with { "upload_urls": string[] }.',
        ),
      )
    }
    const uploadUrls = body.output.upload_urls
    if (
      uploadUrls.length === 0 ||
      uploadUrls.some((u) => typeof u !== 'string' || !/^https?:\/\//i.test(u.trim()))
    ) {
      throw new ApiError(
        'configuration',
        tr(
          'xAI output.upload_urls 必须为非空预签名 HTTP(S) PUT URL 字符串数组',
          'xAI output.upload_urls must be a non-empty array of presigned HTTP(S) PUT URLs.',
        ),
      )
    }
    if (uploadUrls.length !== effectiveN) {
      throw new ApiError(
        'configuration',
        tr(
          `xAI output.upload_urls 长度（${uploadUrls.length}）必须严格等于生成张数 n（${effectiveN}）`,
          `xAI output.upload_urls length (${uploadUrls.length}) must strictly equal n (${effectiveN}).`,
        ),
      )
    }
    if (body.response_format === 'b64_json') {
      throw new ApiError(
        'configuration',
        tr(
          'xAI output.upload_urls 仅适用于 response_format: "url"（默认），不可与 b64_json 同时使用',
          'xAI output.upload_urls only works with response_format: "url" (default) and cannot be combined with b64_json.',
        ),
      )
    }
  }

  // 08 §8.3.1：storage_options 校验
  if (body.storage_options !== undefined && body.storage_options !== null) {
    validateXaiStorageOptions(body.storage_options)
  }

  // 08 §8.3.2：编辑输入 image 与 images 互斥，且每项 url 与 file_id 互斥，images 长度 1..5
  if (body.image !== undefined && body.images !== undefined) {
    throw new ApiError(
      'configuration',
      tr(
        'xAI /v1/images/edits 严禁同时传入 image（单图）与 images（多图），两者互斥',
        'xAI /v1/images/edits forbids passing both image and images (mutually exclusive).',
      ),
    )
  }
  if (body.image !== undefined) {
    validateXaiImageInputObject(body.image, 'image')
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.length === 0 || body.images.length > 5) {
      throw new ApiError(
        'reference',
        tr(
          'xAI /v1/images/edits 的 images 须为长度 1–5 的图像对象数组',
          'xAI /v1/images/edits images must be an array of 1 to 5 image objects.',
        ),
      )
    }
    body.images.forEach((entry, idx) => validateXaiImageInputObject(entry, `images[${idx}]`))
  }

  const headers = buildAuthHeaders(provider)
  const initial = (await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: xaiHooks,
  })) as Record<string, unknown>

  const directImages = xaiHooks.extractImages!(initial)
  if (directImages.length > 0) {
    return inspectXaiResponseAndBuildResult(initial, warnings)
  }

  // 08 §8.5.2：延迟异步轮询（deferred: true -> HTTP 202/200 { request_id } -> 轮询 GET /v1/images/{request_id}）
  const requestId = typeof initial?.request_id === 'string' ? initial.request_id.trim() : null
  if (requestId && !Array.isArray(initial?.data)) {
    const pollUrl = /\/images\/(?:generations|edits)\/?$/i.test(url)
      ? url.replace(/\/images\/(?:generations|edits)\/?$/i, `/images/${encodeURIComponent(requestId)}`)
      : `${normalizedApiBase(provider.baseURL, 'xai')}/images/${encodeURIComponent(requestId)}`
    const deadline = Date.now() + provider.requestTimeoutMs
    while (Date.now() < deadline) {
      await sleepAbortable(1500, signal)
      const polled = (await requestJson(pollUrl, {
        method: 'GET',
        headers,
        signal,
        timeoutMs: 30000,
        hooks: xaiHooks,
      })) as Record<string, unknown>
      const status = String(polled?.status || '').toLowerCase()
      if (status === 'failed') {
        throw buildXaiDeferredFailureError(polled)
      }
      if (status === 'done' || xaiHooks.extractImages!(polled).length > 0) {
        return inspectXaiResponseAndBuildResult(polled, warnings)
      }
    }
    throw new ApiError('timeout', tr('xAI 延迟生图轮询超时', 'xAI deferred image polling timed out'))
  }

  return inspectXaiResponseAndBuildResult(initial, warnings)
}

/**
 * 08 §8.3.3：xAI Responses API 服务端图像生成工具 (`POST https://api.x.ai/v1/responses`) 专属执行器。
 * 顶层 model 为 Grok 对话模型（如 grok-4.7），tools 仅传 `{ type: "image_generation", action? }`
 * （严禁透传 OpenAI 专属的 model/size/aspect_ratio/resolution/quality/partial_images/output_format）。
 */
export async function executeIsolatedXaiResponses(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  if (!prompt.trim()) {
    throw new ApiError(
      'configuration',
      tr('xAI Responses 图像工具要求输入非空提示词', 'xAI Responses image tool requires a non-empty prompt.'),
    )
  }

  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  assertNotXaiUsRegionalHost(url)

  const wireModel = isXaiOfficialUrl(url) ? model.replace(/^(?:x-?ai|spacexai)\//i, '') : model
  if (/^grok-(?:imagine-image|2-image)/i.test(wireModel.trim())) {
    throw new ApiError(
      'configuration',
      tr(
        `xAI Responses API 顶层 model 必须为 Grok 对话模型（如 grok-4.7 / grok-4.6），不可填生图模型 "${wireModel}"（底层服务端工具会自动调用 grok-imagine-image-2.0）`,
        `xAI Responses API top-level model must be a Grok chat model (e.g. grok-4.7 / grok-4.6), not image model "${wireModel}" (the server tool calls grok-imagine-image-2.0 automatically).`,
      ),
    )
  }

  const extra = mergeExtraOptions(ctx)
  const hasContextCarry =
    refImages.length > 0 || !!extra.previous_response_id || Array.isArray(extra.input)
  if (params.responsesAction === 'edit' && !hasContextCarry) {
    throw new ApiError(
      'reference',
      tr(
        'xAI Responses 工具 action="edit" 要求提供参考图或 previous_response_id 历史对话图像，请先添加参考图或改为 auto/generate',
        'xAI Responses tool action="edit" requires a reference image or previous_response_id context. Add an image or switch action to auto/generate.',
      ),
    )
  }

  const warnings: string[] = []
  if (markup) {
    warnings.push(
      tr(
        'xAI Responses image_generation 工具不支持局部遮罩图层，已忽略标注层，请在提示词中描述编辑指令',
        'xAI Responses image_generation tool does not support local mask overlays; ignored overlay.',
      ),
    )
  }

  let inputPayload: unknown = prompt
  if (refImages.length > 0) {
    const content: unknown[] = [{ type: 'input_text', text: prompt }]
    for (let i = 0; i < refImages.length; i += 1) {
      const dataUrl = await validateAndEncodeXaiRefImage(refImages[i], i)
      content.push({ type: 'input_image', image_url: dataUrl })
    }
    inputPayload = [{ role: 'user', content }]
  }

  // 08 §8.3.3：xAI image_generation 工具仅接受 type 与可选 action（auto/generate/edit），严禁塞入 size/aspect_ratio/resolution/partial_images
  const tool: Record<string, unknown> = {
    type: 'image_generation',
    ...(params.responsesAction ? { action: params.responsesAction } : {}),
  }

  const useStream =
    extra.stream === false ? false : params.streamOutput === true || extra.stream === true
  const safetyId = (params.safetyIdentifier || '').trim()

  const body: Record<string, unknown> = {
    model: wireModel,
    input: inputPayload,
    tools: [tool],
    ...(useStream ? { stream: true } : {}),
    ...(safetyId ? { safety_identifier: safetyId } : {}),
  }
  overlayExtraOntoBody(body, extra)

  const raw = await requestJson(url, {
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: xaiResponsesHooks,
  })

  if (isPlainObject(raw)) {
    const topStatus = typeof raw.status === 'string' ? raw.status.toLowerCase() : ''
    if (topStatus === 'failed' || topStatus === 'incomplete' || topStatus === 'cancelled') {
      const errObj = isPlainObject(raw.error) ? raw.error : null
      const msg =
        typeof errObj?.message === 'string'
          ? errObj.message
          : typeof raw.error === 'string'
            ? raw.error
            : topStatus
      throw new ApiError(
        'api',
        tr(`xAI Responses 生图失败（${msg}）`, `xAI Responses image generation failed (${msg})`),
        safeSnippet(raw),
      )
    }
  }

  const result = buildAdapterResult(raw, undefined, warnings, { hooks: xaiResponsesHooks })
  if (result.images.length === 0 && isPlainObject(raw) && Array.isArray(raw.output)) {
    for (const item of raw.output) {
      if (isPlainObject(item) && item.type === 'image_generation_call' && item.status === 'failed') {
        throw new ApiError(
          'api',
          tr(
            `xAI Responses image_generation_call 执行失败（id: ${String(item.id || 'unknown')}）`,
            `xAI Responses image_generation_call failed (id: ${String(item.id || 'unknown')})`,
          ),
          safeSnippet(raw),
        )
      }
    }
  }
  return result
}

// ============================================================================
// 独立协议 0：xAI Responses API 服务端图像工具 (POST /v1/responses，底层自动调用 grok-imagine-image-2.0)
// ============================================================================
