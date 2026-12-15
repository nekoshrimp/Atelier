import { imageMimeFromBytes } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../../endpoints'
import { microsoftMaiHooks } from '../../hooks/microsoft'
import { ApiError, requestJson } from '../../http'
import { buildAdapterResult, mergeExtraOptions } from '../../shared'
import type { AdapterResult, GenerateContext, RefImageInput } from '../../types'
import {
  classifyMicrosoftMaiModel,
  MAI_26_MAX_TOTAL_PIXELS,
  MAI_MAX_EDIT_REFS,
  MAI_OPENAI_INCOMPATIBLE_KEYS,
  parseMaiCustomSize,
  resolveMicrosoftMaiPixelDimensions,
  validateMicrosoftMaiDimensions,
} from './helpers'

const MAI_ALLOWED_EDIT_MIMES = new Set(['image/png', 'image/jpeg'])
const MAI_INCOMPATIBLE_SET = new Set<string>(MAI_OPENAI_INCOMPATIBLE_KEYS)

async function resolveAndValidateEditRefImage(
  img: RefImageInput,
  index: number,
): Promise<{ blob: Blob; mime: 'image/png' | 'image/jpeg'; filename: string }> {
  let mime = (img.blob.type || img.mime || '').toLowerCase().split(';')[0].trim()
  if (mime === 'image/jpg') mime = 'image/jpeg'
  if (!mime || mime === 'application/octet-stream') {
    try {
      const head = new Uint8Array(await img.blob.slice(0, 64).arrayBuffer())
      const sniffed = imageMimeFromBytes(head, '')
      mime = sniffed === 'image/jpg' ? 'image/jpeg' : sniffed
    } catch {
      // ignore sniff errors
    }
  }
  if (!MAI_ALLOWED_EDIT_MIMES.has(mime)) {
    throw new ApiError(
      'reference',
      tr(
        `第 ${index + 1} 张参考图格式 (${mime || 'unknown'}) 不被 Microsoft MAI /mai/v1/images/edits 接受：仅支持 PNG (image/png) 或 JPEG (image/jpeg)，不支持 WebP / GIF / SVG，请先转为 PNG 或 JPEG 后再试`,
        `Reference image #${index + 1} (${mime || 'unknown'}) is not accepted by Microsoft MAI /mai/v1/images/edits. Only PNG (image/png) and JPEG (image/jpeg) are supported (no WebP/GIF/SVG).`,
      ),
    )
  }
  const canonicalMime = mime as 'image/png' | 'image/jpeg'
  const ext = canonicalMime === 'image/jpeg' ? 'jpg' : 'png'
  const typedBlob =
    img.blob.type === canonicalMime
      ? img.blob
      : new Blob([img.blob], { type: canonicalMime })
  return {
    blob: typedBlob,
    mime: canonicalMime,
    filename: `ref_${index + 1}.${ext}`,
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
 * 13 §13.1–§13.4：Microsoft Foundry / MAI-Image 原生独立协议执行器
 * - 文生图：`POST /mai/v1/images/generations` (`application/json`)
 * - 图像编辑/多图融合：`POST /mai/v1/images/edits` (`multipart/form-data`，重复同名 `image` 字段 1–5 张，仅 PNG/JPEG，严禁传 `n` 与手动 `Content-Type`)
 * - 纯同步阻塞架构（超时保底 ≥180s，2K 或 web_grounding 保底 ≥240s），强制 `redirect: 'error'` 防止凭据随 3xx 泄露
 */
export async function executeIsolatedMicrosoftMai(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const info = classifyMicrosoftMaiModel(model)
  const warnings: string[] = []

  // 1) 13 §13.2 生命周期退役与消费端守卫
  if (info.consumerOnly) {
    throw new ApiError(
      'configuration',
      tr(
        `${model}（MAI-Image-1）仅服务 Bing Image Creator 与 Copilot 消费端内部使用，从未开放 Microsoft Foundry 企业 API 部署。请改用 MAI-Image-2.7-Flash、MAI-Image-2.7、MAI-Image-2.6-Flash 或 MAI-Image-2.6`,
        `${model} (MAI-Image-1) is consumer-only (Bing/Copilot) and was never published to Microsoft Foundry API. Use MAI-Image-2.7-Flash, MAI-Image-2.7, MAI-Image-2.6-Flash, or MAI-Image-2.6.`,
      ),
    )
  }
  if (info.retired) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 已于 ${info.retirementDate || '历史窗口'} 从 Microsoft Foundry 正式退役下线${!info.supportsEdits ? '（且原本不支持 /edits 编辑端点）' : ''}，严禁继续接入。请迁移至在役模型 MAI-Image-2.7-Flash / MAI-Image-2.7（2K + 透明底）或 MAI-Image-2.6-Flash / MAI-Image-2.6（GA 1.5K）`,
        `${model} was retired from Microsoft Foundry on ${info.retirementDate || 'a prior date'}. Migrate to MAI-Image-2.7-Flash / MAI-Image-2.7 (2K + transparent) or MAI-Image-2.6-Flash / MAI-Image-2.6 (GA 1.5K).`,
      ),
    )
  }

  // 2) 13 §13.1 端点解析与 Azure OpenAI 协议隔离校验（强制按 microsoft-mai 解析路径与鉴权头，兼容 protocol:'auto' 粘贴 Foundry 根域名/项目 URL 的手滑场景）
  const effectiveProvider =
    provider.protocol === 'microsoft-mai'
      ? provider
      : { ...provider, protocol: 'microsoft-mai' as const }
  const editing = refImages.length > 0
  const url = resolveImageEndpoint(effectiveProvider, model, editing)
  if (!url) {
    throw new ApiError(
      'configuration',
      tr(
        'Microsoft Foundry MAI 基础地址无效，请填写 https://<your-resource>.services.ai.azure.com 或你的反代网关地址',
        'Invalid Microsoft Foundry MAI Base URL. Provide https://<your-resource>.services.ai.azure.com or your proxy URL.',
      ),
    )
  }
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    if (/\/openai(?:\/|$)/.test(pathname)) {
      throw new ApiError(
        'configuration',
        tr(
          `Microsoft MAI 使用独立的 /mai/v1/images/* 协议，严禁发往 Azure OpenAI 路径 (${pathname})。请将地址模式设为「自动判断/基础地址」或改为 /mai/v1/images/${editing ? 'edits' : 'generations'}`,
          `Microsoft MAI uses the dedicated /mai/v1/images/* protocol and must NOT target Azure OpenAI endpoints (${pathname}). Switch Endpoint Mode to Base/Auto or use /mai/v1/images/${editing ? 'edits' : 'generations'}.`,
        ),
      )
    }
  } catch (err) {
    if (err instanceof ApiError) throw err
  }

  if (!prompt.trim()) {
    throw new ApiError(
      'configuration',
      tr(
        'Microsoft MAI 原生文生图与图像编辑端点均要求提供非空 prompt 指令',
        'Microsoft MAI generations and edits both require a non-empty prompt.',
      ),
    )
  }

  if (editing && refImages.length > MAI_MAX_EDIT_REFS) {
    throw new ApiError(
      'reference',
      tr(
        `Microsoft MAI /mai/v1/images/edits 单次最多支持 ${MAI_MAX_EDIT_REFS} 张参考图（当前传入 ${refImages.length} 张），请精简后重试`,
        `Microsoft MAI /mai/v1/images/edits accepts at most ${MAI_MAX_EDIT_REFS} reference images (got ${refImages.length}).`,
      ),
    )
  }

  if (markup) {
    warnings.push(
      tr(
        'Microsoft MAI 原生接口无 mask / markup 局部蒙版字段，已忽略涂鸦图层；请直接在提示词中用自然语言描述局部修改区域',
        'Microsoft MAI native API has no mask/markup field; ignored overlay mask. Specify localized edits in natural language in the prompt.',
      ),
    )
  }

  // 3) 合并 Extra JSON 并隔离 OpenAI 不兼容参数黑名单（13 §13.3.1 & §13.3.3 #2）
  const rawExtra = mergeExtraOptions(ctx)
  const strippedKeys: string[] = []
  const safeExtra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(rawExtra)) {
    if (MAI_INCOMPATIBLE_SET.has(k)) {
      strippedKeys.push(k)
      continue
    }
    safeExtra[k] = v
  }
  if (strippedKeys.length > 0) {
    warnings.push(
      tr(
        `已按 Microsoft MAI 原生协议自动剔除不兼容的 OpenAI 字段：${strippedKeys.join(', ')}（/edits 传入 n 哪怕 n=1 也会直接报 HTTP 400）`,
        `Stripped incompatible OpenAI fields for Microsoft MAI: ${strippedKeys.join(', ')} (sending n even as 1 on /edits returns HTTP 400).`,
      ),
    )
  }

  // 4) background 校验（仅 2.7* / 自定义部署支持，仅允许 opaque | transparent，严禁 "auto"）
  const rawBg =
    typeof safeExtra.background === 'string'
      ? safeExtra.background.trim().toLowerCase()
      : (params.background || '').trim().toLowerCase()
  delete safeExtra.background
  let finalBackground: 'opaque' | 'transparent' | undefined
  if (rawBg) {
    if (rawBg === 'auto') {
      warnings.push(
        tr(
          'Microsoft MAI background 仅接受 "transparent" 或 "opaque"，已自动丢弃不兼容的 "auto"',
          'Microsoft MAI background only accepts "transparent" or "opaque"; dropped unsupported "auto".',
        ),
      )
    } else if (rawBg !== 'opaque' && rawBg !== 'transparent') {
      throw new ApiError(
        'configuration',
        tr(
          `Microsoft MAI background 仅接受 "opaque" 或 "transparent"（当前为 "${rawBg}"）`,
          `Microsoft MAI background only accepts "opaque" or "transparent" (got "${rawBg}").`,
        ),
      )
    } else if (!info.supportsBackground) {
      throw new ApiError(
        'configuration',
        tr(
          `${model}（MAI-Image-2.6*）不支持 background 参数（传入会触发 HTTP 400）；原生透明背景仅 MAI-Image-2.7 与 MAI-Image-2.7-Flash 支持`,
          `${model} (MAI-Image-2.6*) does not support the background parameter (HTTP 400). Native transparent background requires MAI-Image-2.7 or MAI-Image-2.7-Flash.`,
        ),
      )
    } else {
      finalBackground = rawBg
    }
  }

  // 5) auto_aspect_ratio 与 width / height 校验
  const autoAspectRatio =
    typeof safeExtra.auto_aspect_ratio === 'boolean'
      ? safeExtra.auto_aspect_ratio
      : params.autoAspectRatio
  delete safeExtra.auto_aspect_ratio

  const webGrounding =
    typeof safeExtra.web_grounding === 'boolean' ? safeExtra.web_grounding : params.groundingSearch
  delete safeExtra.web_grounding

  let finalWidth: number | undefined
  let finalHeight: number | undefined

  const extraWidth = typeof safeExtra.width === 'number' ? safeExtra.width : undefined
  const extraHeight = typeof safeExtra.height === 'number' ? safeExtra.height : undefined
  delete safeExtra.width
  delete safeExtra.height

  if (autoAspectRatio === true) {
    warnings.push(
      info.generation === '2.6'
        ? tr(
            '已开启 auto_aspect_ratio: true（已省略 width/height）；官方实测 MAI-Image-2.6 开启该项极易全部返回 1536×1536 正方形上限（2.25× 输出成本），如对画幅或预算敏感请关闭并显式指定比例',
            'auto_aspect_ratio: true is enabled (omitting width/height). Official benchmarks show MAI-Image-2.6 often collapses to 1536x1536 (2.25x cost); disable it and set explicit ratio for predictable aspect/cost.',
          )
        : tr(
            '已开启 auto_aspect_ratio: true，服务端将自动推断画幅并覆盖/忽略 width 与 height',
            'auto_aspect_ratio: true is enabled; server will infer aspect ratio and ignore width/height.',
          ),
    )
  } else {
    let candidateW: number | undefined
    let candidateH: number | undefined
    if (params.size?.trim()) {
      const parsed = parseMaiCustomSize(params.size)
      if (!parsed) {
        throw new ApiError(
          'configuration',
          tr(
            `Microsoft MAI 自定义尺寸 "${params.size}" 格式无效，请填写 WxH 整数（如 2048x2048 或 1536x1536）`,
            `Invalid Microsoft MAI custom size "${params.size}". Use WxH integers (e.g. 2048x2048).`,
          ),
        )
      }
      candidateW = parsed.width
      candidateH = parsed.height
    } else if (extraWidth !== undefined || extraHeight !== undefined) {
      if (extraWidth === undefined || extraHeight === undefined) {
        throw new ApiError(
          'configuration',
          tr(
            'Microsoft MAI width 与 height 须成对传入',
            'Microsoft MAI width and height must be provided as a pair.',
          ),
        )
      }
      candidateW = extraWidth
      candidateH = extraHeight
    } else if (params.ratio && params.ratio !== 'auto') {
      const resLower = (params.resolution || '1k').trim().toLowerCase()
      if (resLower === '2k' && info.maxTotalPixels < 4_194_304) {
        throw new ApiError(
          'configuration',
          tr(
            `${model}（MAI-Image-2.6*）最大总像素为 2,359,296 px（1.5K），不支持 2K 分辨率；请改选 1K / 1.5K 或切换至 MAI-Image-2.7 / 2.7-Flash`,
            `${model} (MAI-Image-2.6*) max total pixels is 2,359,296 px (1.5K) and does not support 2K. Use 1K/1.5K or switch to MAI-Image-2.7 / 2.7-Flash.`,
          ),
        )
      }
      const preset = resolveMicrosoftMaiPixelDimensions(
        params.ratio,
        params.resolution,
        info.maxTotalPixels,
      )
      if (preset) {
        candidateW = preset.width
        candidateH = preset.height
      }
    }

    if (candidateW !== undefined && candidateH !== undefined) {
      const dimCheck = validateMicrosoftMaiDimensions(candidateW, candidateH, info.maxTotalPixels)
      if (!dimCheck.ok) {
        throw new ApiError('configuration', dimCheck.reason)
      }
      if (dimCheck.alignedWarning) warnings.push(dimCheck.alignedWarning)
      finalWidth = dimCheck.width
      finalHeight = dimCheck.height
    }
  }

  // 6) 纯同步超时保底（13 §13.1：官方要求 ≥180s；2K 或 web_grounding 延长至 ≥240s）
  const isHighCostSync =
    webGrounding === true ||
    (finalWidth != null && finalHeight != null && finalWidth * finalHeight > MAI_26_MAX_TOTAL_PIXELS)
  const timeoutMs = Math.max(
    provider.requestTimeoutMs || 180000,
    isHighCostSync ? 240000 : 180000,
  )

  let raw: unknown
  if (!editing) {
    // 13 §13.3.2：文生图 POST /mai/v1/images/generations (application/json)
    const body: Record<string, unknown> = {
      model,
      prompt,
      ...(finalWidth != null && finalHeight != null
        ? { width: finalWidth, height: finalHeight }
        : {}),
      ...(finalBackground ? { background: finalBackground } : {}),
      ...(autoAspectRatio != null ? { auto_aspect_ratio: autoAspectRatio } : {}),
      ...(webGrounding != null ? { web_grounding: webGrounding } : {}),
      ...safeExtra,
    }
    raw = await requestJson(url, {
      method: 'POST',
      headers: buildAuthHeaders(effectiveProvider),
      body,
      signal,
      timeoutMs,
      redirect: 'error',
      hooks: microsoftMaiHooks,
    })
  } else {
    // 13 §13.3.3：图像编辑/多参考图融合 POST /mai/v1/images/edits (multipart/form-data)
    const validatedRefs = await Promise.all(
      refImages.map((img, idx) => resolveAndValidateEditRefImage(img, idx)),
    )
    const form = new FormData()
    form.append('model', model)
    form.append('prompt', prompt)
    // 严禁使用 image[] / images / image_1，必须重复使用同名表单字段 image
    for (const ref of validatedRefs) {
      form.append('image', ref.blob, ref.filename)
    }
    if (finalWidth != null && finalHeight != null) {
      form.append('width', String(finalWidth))
      form.append('height', String(finalHeight))
    }
    if (finalBackground) {
      form.append('background', finalBackground)
    }
    if (autoAspectRatio != null) {
      form.append('auto_aspect_ratio', autoAspectRatio ? 'true' : 'false')
    }
    if (webGrounding != null) {
      form.append('web_grounding', webGrounding ? 'true' : 'false')
    }
    for (const [k, v] of Object.entries(safeExtra)) {
      if (v === undefined || v === null || k === 'model' || k === 'prompt' || k === 'image') {
        continue
      }
      if (typeof v === 'boolean') {
        form.append(k, v ? 'true' : 'false')
      } else if (typeof v === 'object') {
        form.append(k, JSON.stringify(v))
      } else {
        form.append(k, String(v))
      }
    }

    // 13 §13.3.3 #1：调用 /edits 时严禁手动设置 Content-Type，交由 fetch 自动生成 multipart boundary
    raw = await requestJson(url, {
      method: 'POST',
      headers: stripContentTypeHeader(buildAuthHeaders(effectiveProvider)),
      body: form,
      signal,
      timeoutMs,
      redirect: 'error',
      hooks: microsoftMaiHooks,
    })
  }

  return buildAdapterResult(raw, 'png', warnings, { hooks: microsoftMaiHooks })
}
