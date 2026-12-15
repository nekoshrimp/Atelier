import { imageMimeFromBytes } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isMiniMaxChinaUrl,
  isMiniMaxDeprecatedChatUrl,
  isMiniMaxGlobalUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import {
  buildMiniMaxInternalCodeError,
  extractMiniMaxErrorEnvelope,
  minimaxH3Hooks,
  minimaxLegacyHooks,
} from '../../hooks/minimax'
import { ApiError, blobToDataUrl, requestJson, safeSnippet } from '../../http'
import { buildAdapterResult, isPlainObject, mergeExtraOptions, overlayExtraOntoBody } from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import { uploadMiniMaxFile } from './apiTools'
import {
  classifyMiniMaxModel,
  computeMiniMaxH3Dimensions,
  extractMiniMaxMetadataSummary,
  MINIMAX_H3_MAX_N,
  MINIMAX_H3_MAX_PROMPT_CHARS,
  MINIMAX_H3_MAX_REFS,
  MINIMAX_H3_MAX_REQUEST_BYTES,
  MINIMAX_H3_MIN_TIMEOUT_MS,
  MINIMAX_H3_REF_MAX_RATIO,
  MINIMAX_H3_REF_MAX_SIDE,
  MINIMAX_H3_REF_MIN_SIDE,
  MINIMAX_LEGACY_ASPECT_PIXELS,
  MINIMAX_LEGACY_MAX_N,
  MINIMAX_LEGACY_MAX_PROMPT_CHARS,
  MINIMAX_LEGACY_MAX_REF_BYTES,
  MINIMAX_LEGACY_STYLE_TYPES,
  normalizeMiniMaxH3Area,
  validateMiniMaxH3AspectRatio,
  validateMiniMaxH3B64Budget,
  validateMiniMaxH3CustomSize,
  validateMiniMaxLegacyCustomSize,
} from './helpers'

const H3_ALLOWED_REF_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

const LEGACY_ALLOWED_REF_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png'])
const LEGACY_STYLE_SET = new Set<string>(MINIMAX_LEGACY_STYLE_TYPES)

/** Base64 Data URI 膨胀约 4/3 倍，留出 8 MiB JSON 文本余量触发自动 `/v1/files/upload` 预上传 */
const H3_AUTO_PREUPLOAD_ESTIMATED_BYTES = 56 * 1024 * 1024

async function detectCanonicalMime(img: RefImageInput): Promise<string> {
  let mime = (img.blob.type || img.mime || '').toLowerCase().split(';')[0].trim()
  if (mime === 'image/jpg') mime = 'image/jpeg'
  if (!mime || mime === 'application/octet-stream') {
    try {
      const head = new Uint8Array(await img.blob.slice(0, 64).arrayBuffer())
      const sniffed = imageMimeFromBytes(head, '')
      mime = sniffed === 'image/jpg' ? 'image/jpeg' : sniffed
    } catch {
      // ignore
    }
  }
  return mime
}

function assertMiniMaxNotDeprecatedHost(baseURL: string): void {
  if (isMiniMaxDeprecatedChatUrl(baseURL)) {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax 旧域名 api.minimax.chat 已废弃淘汰（区别于仍在活跃互通的 api.minimaxi.com），请改用中国站 https://api.minimax.cn/v1（或 https://api.minimaxi.com/v1）或国际站 https://api.minimax.io/v1',
        'Legacy host api.minimax.chat is deprecated (unlike active alias api.minimaxi.com). Use https://api.minimax.cn/v1 or https://api.minimax.io/v1.',
      ),
    )
  }
}

function assertNotMiniMaxBadModelId(model: string): void {
  const info = classifyMiniMaxModel(model)
  if (info.kind === 'context-ir-sku') {
    throw new ApiError(
      'configuration',
      tr(
        'H3-Image-Context-IR 仅为计费 SKU 名称，不是合法的请求 model 值：独立扩写 POST /v1/h3_image_context_ir 与生图端点均须传 "MiniMax-H3-Image"',
        'H3-Image-Context-IR is a billing SKU, not a request model ID. Pass "MiniMax-H3-Image" instead.',
      ),
    )
  }
  if (info.kind === 'video-context-ir-sku') {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax-H3-Context-IR 是视频 V2 异步计费项，并非图像生图模型。请改用 MiniMax-H3-Image 或 MiniMax-H3-Image-Highspeed',
        'MiniMax-H3-Context-IR is a Video V2 billing item, not an image model. Use MiniMax-H3-Image or MiniMax-H3-Image-Highspeed.',
      ),
    )
  }
  if (info.kind === 'retired-text') {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 是 /v1/models 残留的已下线文本 LLM 僵尸 ID（调用必返 404 / 2069），并非生图模型。请改用 MiniMax-H3-Image、MiniMax-H3-Image-Highspeed、image-01 或 image-01-live`,
        `${model} is a retired text LLM zombie ID (HTTP 404 / 2069), not an image model. Use MiniMax-H3-Image, MiniMax-H3-Image-Highspeed, image-01, or image-01-live.`,
      ),
    )
  }
}

function stripContentTypeHeader(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'content-type') continue
    out[k] = v
  }
  return out
}

/**
 * 14 §14.1–§14.4：MiniMax H3 主力原生协议执行器（`MiniMax-H3-Image` / `MiniMax-H3-Image-Highspeed`）
 * - 文生图：`POST /v1/images/generations` (`application/json`)
 * - 图像编辑（1–16 图）：`POST /v1/images/edits`（默认生产首选 `application/json` `images: [{ image_url }]`，超 64 MiB 风险自动预上传 `/v1/files/upload` 获取 `mm_file://{file_id}`；亦支持经 extraOptions 切 `multipart/form-data`）
 * - 同步超时保底 >= 600s、非幂等绝不自动重试、SSE `stream: true` 乱序归位与 `n > 1` 部分失败容错
 */
export async function executeIsolatedMiniMaxH3(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const warnings: string[] = []

  assertMiniMaxNotDeprecatedHost(provider.baseURL)
  assertNotMiniMaxBadModelId(model)

  const info = classifyMiniMaxModel(model)
  const wireModel = info.isH3 ? info.canonicalWireModel : model.trim()
  const editing = refImages.length > 0

  // 1) Prompt 1..32,000 Unicode 字符校验（空串或纯空白必返 400/2014）
  const trimmedPrompt = prompt.trim()
  if (!trimmedPrompt) {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax H3 提示词不能为空（去除首尾空白后须为 1–32,000 个字符，空串必返 HTTP 400 / 2014）',
        'MiniMax H3 prompt cannot be empty (1–32,000 Unicode chars required; empty returns HTTP 400 / 2014).',
      ),
    )
  }
  const promptChars = Array.from(trimmedPrompt).length
  if (promptChars > MINIMAX_H3_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `MiniMax H3 提示词长度上限为 32,000 Unicode 字符（当前 ${promptChars} 字符）`,
        `MiniMax H3 prompt exceeds 32,000 Unicode characters (got ${promptChars}).`,
      ),
    )
  }

  // 2) 14 §14.1：H3 云端 API 明确不支持 mask 局部涂抹蒙版
  if (markup) {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax H3 云端 API 明确不支持 mask / 局部涂抹蒙版参数，请清除蒙版涂鸦后改用纯文字指令描述局部修改区域',
        'MiniMax H3 Cloud API does not support mask/markup overlays. Clear the mask and describe local edits in the prompt.',
      ),
    )
  }

  const url = resolveImageEndpoint(provider, wireModel, editing)
  if (!url) {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax 基础地址无效，请填写 https://api.minimax.io/v1 或 https://api.minimax.cn/v1',
        'Invalid MiniMax Base URL. Provide https://api.minimax.io/v1 or https://api.minimax.cn/v1.',
      ),
    )
  }

  const extra = mergeExtraOptions(ctx)
  const useMultipart = extra.__transport === 'multipart'
  if ('__transport' in extra) {
    delete extra.__transport
  }

  const rawN = Number(params.n) || 1
  if (rawN < 1 || rawN > MINIMAX_H3_MAX_N) {
    throw new ApiError(
      'configuration',
      tr(
        `MiniMax H3 单次生成张数 n 范围为 1–10（当前 ${rawN}）`,
        `MiniMax H3 n must be between 1 and 10 (got ${rawN}).`,
      ),
    )
  }
  const n = Math.max(1, Math.min(MINIMAX_H3_MAX_N, Math.round(rawN)))

  // 3) 14 §14.3.1 & §14.3.3：disable_prompt_enhanced 强耦合校验与编辑强制扩写规则
  let disablePromptEnhanced = false
  if (params.promptExtend === false || extra.disable_prompt_enhanced === true) {
    if (editing) {
      warnings.push(
        tr(
          'POST /v1/images/edits 没有 disable_prompt_enhanced 参数（云端编辑强制开启多模态 Context-IR 扩写），已自动忽略关闭扩写设置',
          'POST /v1/images/edits has no disable_prompt_enhanced parameter (cloud edits always run Context-IR); ignored disable request.',
        ),
      )
      delete extra.disable_prompt_enhanced
    } else {
      disablePromptEnhanced = true
    }
  }

  // 4) 尺寸 / 比例 / 面积档位严格互斥解析
  const explicitSize = (params.size?.trim() || '').trim()
  const useCustomSize = Boolean(explicitSize && explicitSize.toLowerCase() !== 'auto')
  let resolvedWidth = 4096
  let resolvedHeight = 4096

  const body: Record<string, unknown> = {
    model: wireModel,
    prompt,
    n,
  }

  if (disablePromptEnhanced) {
    body.disable_prompt_enhanced = true
  }

  if (useCustomSize) {
    const sizeCheck = validateMiniMaxH3CustomSize(explicitSize)
    if (!sizeCheck.ok) {
      throw new ApiError('configuration', sizeCheck.error!)
    }
    resolvedWidth = sizeCheck.width!
    resolvedHeight = sizeCheck.height!
    body.size = sizeCheck.normalized
    if (sizeCheck.missed4kDiscountWarning) {
      warnings.push(sizeCheck.missed4kDiscountWarning)
    }
    // 14 §14.3.1 互斥红线：传具体 size 时严禁同传 aspect_ratio / area
    delete extra.aspect_ratio
    delete extra.area
  } else {
    const rawRatio = params.ratio?.trim() || 'auto'
    const arCheck = validateMiniMaxH3AspectRatio(rawRatio)
    if (!arCheck.ok) {
      throw new ApiError('configuration', arCheck.error!)
    }
    const normalizedRatio = arCheck.normalized || 'auto'
    if (disablePromptEnhanced && normalizedRatio === 'auto') {
      throw new ApiError(
        'configuration',
        tr(
          'MiniMax H3 关闭内置提示词增强（disable_prompt_enhanced: true）时必须显式指定具体画幅（填写具体 size "WIDTHxHEIGHT" 或选择具体 aspect_ratio 如 "16:9"，不可为 "auto"，否则服务端必返 HTTP 400）',
          'MiniMax H3 with disable_prompt_enhanced: true requires explicit framing (concrete size "WIDTHxHEIGHT" or concrete aspect_ratio like "16:9", never "auto").',
        ),
      )
    }
    const areaTier = normalizeMiniMaxH3Area(params.resolution)
    if (normalizedRatio !== 'auto') {
      body.aspect_ratio = normalizedRatio
    }
    body.area = areaTier
    const dim = computeMiniMaxH3Dimensions(normalizedRatio, areaTier)
    resolvedWidth = dim.width
    resolvedHeight = dim.height
  }

  // 5) 输出编码格式与压缩质量（云端默认 jpeg 95；png 自动忽略 output_compression）
  const rawFmt = (params.outputFormat || '').trim().toLowerCase()
  const effectiveFormat = rawFmt === 'jpg' ? 'jpeg' : rawFmt || 'jpeg'
  if (!['jpeg', 'png', 'webp'].includes(effectiveFormat)) {
    throw new ApiError(
      'configuration',
      tr(
        `MiniMax H3 output_format 仅支持 jpeg / jpg / png / webp（当前 "${rawFmt}"）`,
        `MiniMax H3 output_format only accepts jpeg / jpg / png / webp (got "${rawFmt}").`,
      ),
    )
  }
  if (rawFmt) {
    body.output_format = rawFmt === 'jpg' ? 'jpg' : effectiveFormat
  }
  if (params.outputCompression != null) {
    const q = Math.round(Number(params.outputCompression))
    if (!Number.isFinite(q) || q < 0 || q > 100) {
      throw new ApiError(
        'configuration',
        tr(
          `MiniMax H3 output_compression 必须在 0–100 之间（当前 ${params.outputCompression}）`,
          `MiniMax H3 output_compression must be in [0, 100] (got ${params.outputCompression}).`,
        ),
      )
    }
    if (effectiveFormat !== 'png') {
      body.output_compression = q
    }
  }

  // 6) response_format（url / b64_json）与 stream 互斥 + b64_json 总面积上限校验
  const responseFormat = (params.responseFormat || '').trim().toLowerCase() || 'url'
  if (responseFormat !== 'url' && responseFormat !== 'b64_json') {
    throw new ApiError(
      'configuration',
      tr(
        `MiniMax H3 response_format 仅支持 "url" 或 "b64_json"（当前 "${responseFormat}"；注意 "base64" 仅适用于 Legacy image-01）`,
        `MiniMax H3 response_format only accepts "url" or "b64_json" (got "${responseFormat}").`,
      ),
    )
  }
  if (params.responseFormat) {
    body.response_format = responseFormat
  }

  const wantStream = params.streamOutput === true || extra.stream === true
  if (wantStream && responseFormat === 'b64_json') {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax H3 流式推送（stream: true）仅支持搭配 response_format: "url"，不可与 "b64_json" 同时使用（同传必返 HTTP 400）',
        'MiniMax H3 streaming (stream: true) is only supported with response_format: "url", not "b64_json" (HTTP 400).',
      ),
    )
  }
  if (responseFormat === 'b64_json') {
    const b64Check = validateMiniMaxH3B64Budget(n, resolvedWidth, resolvedHeight, effectiveFormat)
    if (!b64Check.ok) {
      throw new ApiError('configuration', b64Check.error!)
    }
  }
  if (wantStream) {
    body.stream = true
  }

  // 7) 14 §14.1 & §14.3.1：中国站独占参数 `aigc_watermark`
  const isChinaHost = isMiniMaxChinaUrl(provider.baseURL)
  const isGlobalHost = isMiniMaxGlobalUrl(provider.baseURL)
  if (params.watermark != null) {
    if (isChinaHost || params.watermark === true) {
      body.aigc_watermark = params.watermark
      if (isGlobalHost && params.watermark === true) {
        warnings.push(
          tr(
            'aigc_watermark 仅在中国站（api.minimax.cn / api.minimaxi.com）文档化支持，国际站（api.minimax.io）Schema 无此字段',
            'aigc_watermark is only documented on China endpoints (api.minimax.cn / api.minimaxi.com); Global Schema omits this field.',
          ),
        )
      }
    }
  }

  // 8) 14 §14.3.3：编辑参考图严格校验（1–16 张、格式白名单、128–8192px、<=4:1、<=64 MiB）
  const validatedRefs: { blob: Blob; mime: string; filename: string }[] = []
  if (editing) {
    if (refImages.length > MINIMAX_H3_MAX_REFS) {
      throw new ApiError(
        'reference',
        tr(
          `MiniMax H3 图像编辑最多支持 16 张参考图（当前传入 ${refImages.length} 张）`,
          `MiniMax H3 image edit supports at most 16 reference images (got ${refImages.length}).`,
        ),
      )
    }
    let totalRawBytes = 0
    for (let i = 0; i < refImages.length; i++) {
      const img = refImages[i]
      const mime = await detectCanonicalMime(img)
      if (!H3_ALLOWED_REF_MIMES.has(mime)) {
        throw new ApiError(
          'reference',
          tr(
            `第 ${i + 1} 张参考图格式（${mime || 'unknown'}）不被 MiniMax H3 接受：仅支持 JPG / JPEG / PNG / WEBP / HEIC / HEIF`,
            `Reference image #${i + 1} (${mime || 'unknown'}) is not supported by MiniMax H3 (allowed: JPG, JPEG, PNG, WEBP, HEIC, HEIF).`,
          ),
        )
      }
      if (img.blob.size > MINIMAX_H3_MAX_REQUEST_BYTES) {
        throw new ApiError(
          'reference',
          tr(
            `第 ${i + 1} 张参考图体积超出 64 MiB 单文件上限（当前 ${(img.blob.size / (1024 * 1024)).toFixed(2)} MiB，必返 HTTP 413）`,
            `Reference image #${i + 1} exceeds 64 MiB limit (got ${(img.blob.size / (1024 * 1024)).toFixed(2)} MiB; HTTP 413).`,
          ),
        )
      }
      if (img.width && img.height) {
        if (
          img.width < MINIMAX_H3_REF_MIN_SIDE ||
          img.width > MINIMAX_H3_REF_MAX_SIDE ||
          img.height < MINIMAX_H3_REF_MIN_SIDE ||
          img.height > MINIMAX_H3_REF_MAX_SIDE
        ) {
          throw new ApiError(
            'reference',
            tr(
              `第 ${i + 1} 张参考图尺寸 ${img.width}×${img.height} 越界：单张宽高均须在 [128, 8192] px 闭区间内`,
              `Reference image #${i + 1} (${img.width}x${img.height}) is out of bounds: width and height must be in [128, 8192] px.`,
            ),
          )
        }
        const refRatio = Math.max(img.width / img.height, img.height / img.width)
        if (refRatio > MINIMAX_H3_REF_MAX_RATIO + 1e-9) {
          throw new ApiError(
            'reference',
            tr(
              `第 ${i + 1} 张参考图长短边比（${refRatio.toFixed(2)}:1）超过 4:1 上限`,
              `Reference image #${i + 1} aspect ratio (${refRatio.toFixed(2)}:1) exceeds 4:1 limit.`,
            ),
          )
        }
      }
      totalRawBytes += img.blob.size
      const ext =
        mime === 'image/jpeg'
          ? 'jpg'
          : mime === 'image/webp'
            ? 'webp'
            : mime === 'image/heic'
              ? 'heic'
              : mime === 'image/heif'
                ? 'heif'
                : 'png'
      validatedRefs.push({ blob: img.blob, mime, filename: `ref_${i + 1}.${ext}` })
    }

    if (useMultipart) {
      if (totalRawBytes > MINIMAX_H3_MAX_REQUEST_BYTES) {
        throw new ApiError(
          'reference',
          tr(
            `Multipart 总参考图体积超过 64 MiB 上限（当前 ${(totalRawBytes / (1024 * 1024)).toFixed(2)} MiB），请改用 JSON 模式自动走 /v1/files/upload 预上传`,
            `Total multipart reference size exceeds 64 MiB limit; use JSON mode for automatic /v1/files/upload pre-upload.`,
          ),
        )
      }
    } else {
      const estimatedJsonBytes = Math.ceil((totalRawBytes * 4) / 3) + prompt.length * 2 + 2048
      const shouldPreupload = estimatedJsonBytes > H3_AUTO_PREUPLOAD_ESTIMATED_BYTES
      const imageEntries: { image_url: string }[] = []
      if (shouldPreupload) {
        for (const ref of validatedRefs) {
          const uploaded = await uploadMiniMaxFile(
            provider,
            { blob: ref.blob, filename: ref.filename, mime: ref.mime },
            signal,
          )
          imageEntries.push({ image_url: uploaded.mmFileUri })
        }
      } else {
        for (const ref of validatedRefs) {
          // 14 §14.3.3：Data URI `<format>` 须小写（如 data:image/jpeg;base64,...）
          const typedBlob =
            ref.blob.type.toLowerCase() === ref.mime
              ? ref.blob
              : new Blob([ref.blob], { type: ref.mime })
          const dataUrl = await blobToDataUrl(typedBlob, ref.mime)
          imageEntries.push({ image_url: dataUrl })
        }
      }
      body.images = imageEntries
    }
  }

  overlayExtraOntoBody(body, extra)

  // 若用户在 extraOptions 里覆写了具体 size，自动移除冲突的 aspect_ratio / area 防 400
  if (typeof body.size === 'string' && body.size.trim() && body.size.trim().toLowerCase() !== 'auto') {
    delete body.aspect_ratio
    delete body.area
  }

  // 9) 14 §14.1：同步超时保底 >= 600s，绝不自动重试（非幂等防重复扣费）
  const timeoutMs = Math.max(provider.requestTimeoutMs || 0, MINIMAX_H3_MIN_TIMEOUT_MS)
  const headers = buildAuthHeaders(provider)

  let raw: unknown
  if (editing && useMultipart) {
    const form = new FormData()
    for (const ref of validatedRefs) {
      form.append('image', ref.blob, ref.filename)
    }
    for (const [k, v] of Object.entries(body)) {
      if (k === 'images' || v === undefined || v === null) continue
      form.append(k, typeof v === 'boolean' || typeof v === 'number' ? String(v) : String(v))
    }
    raw = await requestJson(url, {
      method: 'POST',
      headers: stripContentTypeHeader(headers),
      body: form,
      signal,
      timeoutMs,
      hooks: minimaxH3Hooks,
    })
  } else {
    raw = await requestJson(url, {
      method: 'POST',
      headers,
      body,
      signal,
      timeoutMs,
      hooks: minimaxH3Hooks,
    })
  }

  // 10) 14 §14.4.1 & §14.4.2：处理 SSE 终态全败错误 & `n > 1` 部分成功/部分失败槽位容错
  if (isPlainObject(raw) && raw.type === 'error' && raw.error) {
    const env = extractMiniMaxErrorEnvelope('', raw)
    const httpCodeNum = Number(env.httpCode) || 500
    if (env.code !== null && env.code !== 0) {
      throw buildMiniMaxInternalCodeError(
        env.code,
        httpCodeNum,
        env.message,
        safeSnippet(raw),
        env.requestId,
      )
    }
    throw new ApiError(
      'api',
      tr(
        `MiniMax H3 流式生成全部失败（${env.message || '未知错误'}，本次不计费）`,
        `MiniMax H3 streaming generation failed completely (${env.message || 'unknown error'}; unbilled).`,
      ),
      safeSnippet(raw),
    )
  }

  const meta = extractMiniMaxMetadataSummary(raw)
  if (meta?.partialFailures.length) {
    const slotText = meta.partialFailures
      .map((f) => `#${f.index + 1}(${f.code || 'err'}${f.message ? `: ${f.message}` : ''})`)
      .join('；')
    warnings.push(
      tr(
        `本次批量出图存在 ${meta.partialFailures.length} 张单槽失败（失败张数不计费）：${slotText}`,
        `${meta.partialFailures.length} image slot(s) failed (unbilled): ${slotText}`,
      ),
    )
  }

  return buildAdapterResult(raw, effectiveFormat, warnings.length ? warnings : undefined, {
    hooks: minimaxH3Hooks,
  })
}

/**
 * 14 §14.3.5 & §14.4.3：MiniMax Legacy 历史协议执行器（`image-01` / `image-01-live` -> `POST /v1/image_generation`）
 * - 人像主体参考固定字段名 `subject_reference: [{ type: "character", image_file }]`（绝不写成 `image_url`）
 * - `response_format` 精确为 `"url"` 或 `"base64"`（自动归一化误传的 `"b64_json"`）
 * - 严格拦截 HTTP 200 + `base_resp.status_code !== 0` 的假绿灯业务失败
 */
export async function executeIsolatedMiniMaxLegacy(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const warnings: string[] = []

  assertMiniMaxNotDeprecatedHost(provider.baseURL)

  const info = classifyMiniMaxModel(model)
  const isLive = info.isLive
  const wireModel = isLive ? 'image-01-live' : 'image-01'

  const trimmedPrompt = prompt.trim()
  if (!trimmedPrompt) {
    throw new ApiError(
      'configuration',
      tr('MiniMax image-01 提示词不能为空', 'MiniMax image-01 prompt cannot be empty.'),
    )
  }
  const promptChars = Array.from(trimmedPrompt).length
  if (promptChars > MINIMAX_LEGACY_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `MiniMax ${wireModel} 提示词上限为 1,500 字符（当前 ${promptChars} 字符；如需 32,000 字符超长提示词请切换至 MiniMax-H3-Image）`,
        `MiniMax ${wireModel} prompt limit is 1,500 characters (got ${promptChars}; use MiniMax-H3-Image for up to 32,000 chars).`,
      ),
    )
  }

  if (markup) {
    warnings.push(
      tr(
        `MiniMax Legacy ${wireModel} 不支持蒙版涂鸦参数，已忽略蒙版`,
        `MiniMax Legacy ${wireModel} does not support mask overlays; mask ignored.`,
      ),
    )
  }

  const url = resolveImageEndpoint(provider, wireModel, refImages.length > 0)
  if (!url) {
    throw new ApiError(
      'configuration',
      tr('MiniMax 接口地址无效', 'Invalid MiniMax Base URL.'),
    )
  }

  const rawN = Number(params.n) || 1
  if (rawN > MINIMAX_LEGACY_MAX_N) {
    warnings.push(
      tr(
        `MiniMax Legacy ${wireModel} 单次生成上限为 9 张（H3 为 10 张），已自动收敛为 9`,
        `MiniMax Legacy ${wireModel} max n is 9 (H3 allows 10); clamped to 9.`,
      ),
    )
  }
  const n = Math.max(1, Math.min(MINIMAX_LEGACY_MAX_N, Math.round(rawN)))

  const body: Record<string, unknown> = {
    model: wireModel,
    prompt,
    n,
  }

  // 尺寸与比例：仅 image-01 支持自定义 width/height（512–2048 且 8 倍数，与 aspect_ratio 互斥）及 21:9
  const explicitSize = (params.size?.trim() || '').trim()
  if (explicitSize && explicitSize.toLowerCase() !== 'auto') {
    if (isLive) {
      throw new ApiError(
        'configuration',
        tr(
          'MiniMax image-01-live 不支持自定义 width / height，请清空自定义像素尺寸并改选预设比例（不含 21:9）',
          'MiniMax image-01-live does not support custom width/height. Clear custom size and use preset aspect_ratio.',
        ),
      )
    }
    const sizeCheck = validateMiniMaxLegacyCustomSize(explicitSize)
    if (!sizeCheck.ok) {
      throw new ApiError('configuration', sizeCheck.error!)
    }
    body.width = sizeCheck.width
    body.height = sizeCheck.height
  } else {
    const ratio = params.ratio && params.ratio !== 'auto' ? params.ratio.trim() : '1:1'
    if (isLive && ratio === '21:9') {
      throw new ApiError(
        'configuration',
        tr(
          'MiniMax image-01-live 不支持 21:9 比例（仅 image-01 支持 21:9）',
          'MiniMax image-01-live does not support 21:9 aspect_ratio (image-01 only).',
        ),
      )
    }
    if (!(ratio in MINIMAX_LEGACY_ASPECT_PIXELS)) {
      throw new ApiError(
        'configuration',
        tr(
          `MiniMax ${wireModel} 不支持比例 "${ratio}"，仅支持 ${Object.keys(MINIMAX_LEGACY_ASPECT_PIXELS)
            .filter((r) => !isLive || r !== '21:9')
            .join(' / ')}`,
          `MiniMax ${wireModel} does not support aspect_ratio "${ratio}".`,
        ),
      )
    }
    body.aspect_ratio = ratio
  }

  // 14 §14.3.5：仅中国站 image-01-live 文档化支持 style: { style_type, style_weight }
  if (params.style?.trim()) {
    const styleType = params.style.trim()
    if (!isLive) {
      warnings.push(
        tr(
          'style 参数仅适用于 image-01-live（中国站），image-01 不支持，已自动忽略',
          'style parameter is only supported on image-01-live (China); ignored on image-01.',
        ),
      )
    } else if (!LEGACY_STYLE_SET.has(styleType)) {
      throw new ApiError(
        'configuration',
        tr(
          `MiniMax image-01-live 的 style_type 仅支持 漫画 / 元气 / 中世纪 / 水彩（当前 "${styleType}"）`,
          `MiniMax image-01-live style_type only accepts 漫画 / 元气 / 中世纪 / 水彩 (got "${styleType}").`,
        ),
      )
    } else {
      const styleObj: Record<string, unknown> = { style_type: styleType }
      if (params.styleWeight != null) {
        const w = Number(params.styleWeight)
        if (!Number.isFinite(w) || w <= 0 || w > 1) {
          throw new ApiError(
            'configuration',
            tr(
              `MiniMax image-01-live 的 style_weight 须在 (0, 1] 区间内（当前 ${params.styleWeight}）`,
              `MiniMax image-01-live style_weight must be in (0, 1] (got ${params.styleWeight}).`,
            ),
          )
        }
        styleObj.style_weight = w
      }
      body.style = styleObj
      if (isMiniMaxGlobalUrl(provider.baseURL)) {
        warnings.push(
          tr(
            '注意：国际站（api.minimax.io）文档移除了 image-01-live 的 style 参数，该参数仅中国站文档化支持',
            'Note: Global api.minimax.io docs omit style for image-01-live (documented on China endpoints only).',
          ),
        )
      }
    }
  }

  // 14 §14.3.5：Legacy response_format 为 "url" 或 "base64"（非 "b64_json"）
  if (params.responseFormat?.trim()) {
    const rawRf = params.responseFormat.trim().toLowerCase()
    body.response_format = rawRf === 'b64_json' || rawRf === 'base64' ? 'base64' : 'url'
  }

  if (params.seed != null) {
    body.seed = Math.round(Number(params.seed))
  }
  if (params.promptExtend != null) {
    body.prompt_optimizer = params.promptExtend
  }

  const isChinaHost = isMiniMaxChinaUrl(provider.baseURL)
  if (params.watermark != null && (isChinaHost || params.watermark === true)) {
    body.aigc_watermark = params.watermark
  }

  // 14 §14.3.5：人像主体参考 subject_reference（固定字段名 image_file，单张 JPG/JPEG/PNG < 10 MB）
  if (refImages.length > 0) {
    if (refImages.length > 1) {
      warnings.push(
        tr(
          `MiniMax Legacy ${wireModel} 仅支持单张人像主体参考图，已取第 1 张（多图参考 1–16 张请改用 MiniMax-H3-Image）`,
          `MiniMax Legacy ${wireModel} only supports 1 character subject reference image; used the first image (use MiniMax-H3-Image for 1–16 refs).`,
        ),
      )
    }
    const ref = refImages[0]
    const mime = await detectCanonicalMime(ref)
    if (!LEGACY_ALLOWED_REF_MIMES.has(mime)) {
      throw new ApiError(
        'reference',
        tr(
          `MiniMax Legacy ${wireModel} 人像主体参考图仅支持 JPG / JPEG / PNG（当前 ${mime || 'unknown'}）`,
          `MiniMax Legacy ${wireModel} subject_reference only supports JPG / JPEG / PNG (got ${mime || 'unknown'}).`,
        ),
      )
    }
    if (ref.blob.size >= MINIMAX_LEGACY_MAX_REF_BYTES) {
      throw new ApiError(
        'reference',
        tr(
          `MiniMax Legacy ${wireModel} 人像参考图体积须小于 10 MB（当前 ${(ref.blob.size / (1024 * 1024)).toFixed(2)} MB）`,
          `MiniMax Legacy ${wireModel} subject_reference image must be < 10 MB (got ${(ref.blob.size / (1024 * 1024)).toFixed(2)} MB).`,
        ),
      )
    }
    const typedBlob =
      ref.blob.type.toLowerCase() === mime ? ref.blob : new Blob([ref.blob], { type: mime })
    const dataUrl = await blobToDataUrl(typedBlob, mime)
    body.subject_reference = [
      {
        type: 'character',
        image_file: dataUrl,
      },
    ]
  }

  const extra = mergeExtraOptions(ctx)
  overlayExtraOntoBody(body, extra)

  const raw = await requestJson(url, {
    method: 'POST',
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: Math.max(provider.requestTimeoutMs || 0, MINIMAX_H3_MIN_TIMEOUT_MS),
    hooks: minimaxLegacyHooks,
  })

  // 14 §14.4.3：严格校验 HTTP 200 + base_resp.status_code === 0（防止无效 Key / 余额不足 / 限流假绿灯）
  if (isPlainObject(raw) && isPlainObject(raw.base_resp)) {
    const env = extractMiniMaxErrorEnvelope('', raw)
    if (env.code !== null && env.code !== 0) {
      throw buildMiniMaxInternalCodeError(
        env.code,
        200,
        env.message,
        safeSnippet(raw),
        env.requestId,
      )
    }
  }

  const meta = extractMiniMaxMetadataSummary(raw)
  if (meta && meta.failedCount && meta.failedCount > 0 && meta.successCount && meta.successCount > 0) {
    warnings.push(
      tr(
        `MiniMax ${wireModel} 部分成功：成功 ${meta.successCount} 张，失败 ${meta.failedCount} 张（仅对成功张数计费）`,
        `MiniMax ${wireModel} partial success: ${meta.successCount} succeeded, ${meta.failedCount} failed (billed per succeeded image only).`,
      ),
    )
  }

  return buildAdapterResult(raw, 'jpeg', warnings.length ? warnings : undefined, {
    hooks: minimaxLegacyHooks,
  })
}

/**
 * 14 §14.1：MiniMax 协议总分发入口（按模型代际精准分流 H3 vs Legacy `image-01*`，绝不混用）
 */
export async function executeIsolatedMiniMaxDispatch(
  ctx: GenerateContext,
): Promise<AdapterResult> {
  const effectiveCtx: GenerateContext =
    ctx.provider.protocol === 'minimax'
      ? ctx
      : { ...ctx, provider: { ...ctx.provider, protocol: 'minimax' } }
  const info = classifyMiniMaxModel(effectiveCtx.model)
  if (info.isLegacy) {
    return executeIsolatedMiniMaxLegacy(effectiveCtx)
  }
  return executeIsolatedMiniMaxH3(effectiveCtx)
}
