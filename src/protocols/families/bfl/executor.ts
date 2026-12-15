import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isKnownCorsBlockedOfficialUrl,
  resolveImageEndpoint,
} from '../../endpoints'
import { overlayToBinaryMaskBlob, validateMarkupOverlay } from '../../maskCanvas'
import {
  ApiError,
  blobToBase64,
  combineAbortSignals,
  requestJson,
  safeSnippet,
} from '../../http'
import { bflHooks, extractBflImages } from '../../hooks/bfl'
import {
  buildAdapterResult,
  isPlainObject,
  mergeExtraOptions,
  overlayExtraOntoBody,
  sleepAbortable,
} from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  BFL_16MP_PX,
  BFL_1MP_PX,
  BFL_20MP_PX,
  BFL_2MP_PX,
  BFL_4MP_PX,
  BFL_FLUX31_MIN_AREA_PX,
  BFL_FLUX3_MAX_AREA_PX,
  BFL_IN_PROGRESS_STATUSES,
  BFL_MAX_IMAGE_BYTES,
  checkBflDeprecatedOrLocalModel,
  checkBflRegionAndHost,
  computeBflDimensions,
  FLUX3_KLEIN_VALID_RESOLUTIONS,
  formatBflModerationDetails,
  normalizeAndGuardPureBase64Field,
  normalizeBflModelSlug,
  normalizeFlux31Resolution,
  parseExpandPadding,
  parseFastApiErrorText,
  parseOutpaintOffset,
  rewriteBflProxyUrl,
  validateBflCommonRefs,
  validateBflUserAndWebhook,
  validateFlux31BoundingBoxes,
  validateStrictKeys,
} from './validation'

function formatBflTerminalError(polled: Record<string, unknown>): ApiError {
  const rawStatus = String(polled.status || 'Unknown').trim()
  const lower = rawStatus.toLowerCase()
  const reasonSuffix = formatBflModerationDetails(polled)
  if (lower === 'request moderated') {
    return new ApiError(
      'api',
      tr(
        `BFL 输入审核拦截（Request Moderated${reasonSuffix}）：输入提示词或参考图未通过安全审核（不扣费，请修改输入后重试，勿原样重发）`,
        `BFL input moderation blocked (Request Moderated${reasonSuffix}): prompt or reference rejected (no charge; modify input before retrying).`,
      ),
      safeSnippet(polled),
    )
  }
  if (lower === 'content moderated') {
    return new ApiError(
      'api',
      tr(
        `BFL 输出审核拦截（Content Moderated${reasonSuffix}）：生成图未通过安全审核（不扣费，可调整提示词或在允许范围内放宽 safety_tolerance）`,
        `BFL output moderation blocked (Content Moderated${reasonSuffix}): generated image rejected (no charge; adjust prompt or raise safety_tolerance within endpoint cap).`,
      ),
      safeSnippet(polled),
    )
  }
  if (lower === 'task not found') {
    return new ApiError(
      'api',
      tr(
        'BFL 任务未找到（Task not found）：任务 ID 不存在、已过期，或跨区轮询了错误集群节点（须直连初始响应返回的 polling_url）',
        'BFL Task not found: ID invalid, expired, or polled on the wrong regional cluster (always poll polling_url verbatim).',
      ),
      safeSnippet(polled),
    )
  }
  if (lower === 'no card generated') {
    return new ApiError(
      'api',
      tr(
        'BFL 返回特殊终态（No Card Generated）',
        'BFL returned terminal status (No Card Generated)',
      ),
      safeSnippet(polled),
    )
  }
  return new ApiError(
    'api',
    tr(
      `BFL 任务失败（${rawStatus}${reasonSuffix}）`,
      `BFL task failed (${rawStatus}${reasonSuffix})`,
    ),
    safeSnippet(polled),
  )
}

/**
 * 09 §9.4.2 & §9.4.4：专用单次 BFL 轮询调用，完整覆盖：
 * 1) HTTP 429 仅退避重试同一 polling_url（严禁重发 POST）；
 * 2) HTTP 503 先尝试解析 JSON status（FLUX 3/3.1 失败态可能伴随 503 + 标准 JSON status）；
 * 3) 每次轮询必带 x-key 与 accept: application/json。
 */
async function pollBflResultOnce(
  pollUrl: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<
  | { kind: 'json'; data: Record<string, unknown> }
  | { kind: 'rate-limited'; retryAfterSec: number; rawText: string }
  | { kind: 'transient-503'; rawText: string }
> {
  const timeoutCtrl = new AbortController()
  const timer = setTimeout(() => {
    try {
      timeoutCtrl.abort(new DOMException('Timed out', 'TimeoutError'))
    } catch {
      timeoutCtrl.abort()
    }
  }, 60000)
  const combined = combineAbortSignals([signal, timeoutCtrl.signal])
  try {
    let resp: Response
    try {
      resp = await fetch(pollUrl, {
        method: 'GET',
        headers,
        signal: combined,
      })
    } catch (err) {
      if (signal?.aborted) throw err
      if (timeoutCtrl.signal.aborted || (err instanceof Error && err.name === 'TimeoutError')) {
        throw new ApiError('timeout', tr('BFL 轮询请求超时（60 秒）', 'BFL poll request timed out (60s)'), String(err))
      }
      throw new ApiError(
        'network-or-cors',
        isKnownCorsBlockedOfficialUrl(pollUrl)
          ? tr(
              'BFL 轮询地址不支持浏览器 CORS，请确认你的反代网关已同时代理 /v1/get_result',
              'BFL polling URL does not support browser CORS. Ensure your reverse proxy also forwards /v1/get_result.',
            )
          : tr(
              'BFL 轮询网络请求失败（可能受跨域拦截或地址不可达）',
              'BFL polling network request failed (possible CORS block or unreachable URL)',
            ),
        `GET ${pollUrl}\n${String(err)}`,
      )
    }

    if (resp.status === 429) {
      const rawText = await resp.text().catch(() => '')
      const rawRetry = Number(resp.headers.get('retry-after'))
      const retryAfterSec =
        Number.isFinite(rawRetry) && rawRetry > 0 ? Math.min(30, Math.max(1, Math.ceil(rawRetry))) : 2
      return { kind: 'rate-limited', retryAfterSec, rawText }
    }

    if (resp.status === 503) {
      const rawText = await resp.text().catch(() => '')
      try {
        const parsed = JSON.parse(rawText) as unknown
        if (isPlainObject(parsed) && typeof parsed.status === 'string' && parsed.status.trim()) {
          return { kind: 'json', data: parsed }
        }
      } catch {
        // non-JSON 503 -> transient server unavailable
      }
      return { kind: 'transient-503', rawText }
    }

    if (!resp.ok) {
      const rawText = await resp.text().catch(() => '')
      const detail = parseFastApiErrorText(rawText)
      const detailSuffix = detail ? `：${detail.slice(0, 280)}` : ''
      if (resp.status === 401 || resp.status === 403) {
        throw new ApiError(
          'auth',
          tr(
            `BFL 轮询鉴权失败（HTTP ${resp.status}）：GET polling_url 必须携带有效 x-key 请求头${detailSuffix}`,
            `BFL polling authentication failed (HTTP ${resp.status}): GET polling_url requires a valid x-key header${detailSuffix}`,
          ),
          rawText.slice(0, 1200),
        )
      }
      if (resp.status === 404) {
        throw new ApiError(
          'api',
          tr(
            `BFL 轮询返回 404（任务不存在、已过期或跨区误轮询）${detailSuffix}`,
            `BFL polling returned 404 (task not found, expired, or wrong regional cluster)${detailSuffix}`,
          ),
          rawText.slice(0, 1200),
        )
      }
      throw new ApiError(
        'api',
        tr(
          `BFL 轮询接口返回错误（HTTP ${resp.status}）${detailSuffix}`,
          `BFL polling returned error (HTTP ${resp.status})${detailSuffix}`,
        ),
        rawText.slice(0, 1200),
      )
    }

    const data = (await resp.json()) as Record<string, unknown>
    return { kind: 'json', data }
  } finally {
    clearTimeout(timer)
  }
}

export interface BflExecutionProfile {
  sizing:
    | 'flux31-tier'
    | 'flux3-tier'
    | 'flux3-klein-tier'
    | 'flux2-pixels'
    | 'flux1-pixels-32'
    | 'aspect-ratio'
    | 'outpainting-canvas'
    | 'none'
  refSchema:
    | 'images-array'
    | 'numbered-inputs'
    | 'image-prompt'
    | 'single-input-image'
    | 'image-and-mask'
    | 'image-only'
    | 'vto-person-garment'
  maxRefs: number
  maxSafetyTolerance: 4 | 5 | 6
  allowOutputFormat: boolean
  pngJpegOnly?: boolean
  defaultResultFormat?: string
  allowSeed: boolean
  seedMax?: number
  allowRaw: boolean
  allowImagePromptStrength?: boolean
  allowUpsampling: boolean
  allowDisablePup?: boolean
  allowSteps: boolean
  stepsRange?: [number, number]
  allowGuidance: boolean
  guidanceRange?: [number, number]
  allowMode?: 'flux31' | 'outpainting'
  groundingMode?: 'none' | 'boolean' | 'tristate'
  allowMask?: boolean
  requirePrompt?: boolean | 'when-no-ref'
  omitPrompt?: boolean
  promptDefault?: string
  pureBase64Only?: boolean
  allowWebhook?: boolean
  strictAllowedKeys?: Set<string>
  requireFinetuneId?: boolean
  allowDilatePixels?: boolean
  allowOutpaintControls?: boolean
  allowExpandPadding?: boolean
  isFlux2Family?: boolean
  vtoMaxMpPx?: number
  deprecatedNotice?: string
}

export async function executeIsolatedBfl(
  ctx: GenerateContext,
  profile: BflExecutionProfile,
): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, markup, params, signal } = ctx
  const modelSlug = normalizeBflModelSlug(model)
  const warnings: string[] = []

  // 1) 前置拦截 2025-10-31 已停用端点 / 无托管 API 的本地开源权重模型，以及官方区域/旧节点约束
  checkBflDeprecatedOrLocalModel(modelSlug)
  checkBflRegionAndHost(provider.baseURL, modelSlug, warnings)
  if (profile.deprecatedNotice) {
    warnings.push(profile.deprecatedNotice)
  }

  const extra = mergeExtraOptions(ctx)
  const url = resolveImageEndpoint(provider, model, refImages.length > 0)
  const headers: Record<string, string> = {
    ...buildAuthHeaders(provider),
    accept: 'application/json',
  }

  const body: Record<string, unknown> = {}
  const trimmedPrompt = prompt.trim()

  if (!profile.omitPrompt) {
    if (trimmedPrompt) {
      body.prompt = prompt
    } else if (profile.promptDefault) {
      body.prompt = profile.promptDefault
      warnings.push(
        tr(
          '未填写提示词，已按官方规范自动填入默认穿戴指令（VTO 接口 prompt 为必填项）',
          'Prompt was empty; auto-filled the official default VTO instruction (prompt is required by BFL VTO).',
        ),
      )
    } else if (profile.requirePrompt === true && typeof extra.prompt !== 'string') {
      throw new ApiError(
        'configuration',
        tr(
          `${modelSlug || 'BFL FLUX'} 要求传入非空 prompt 提示词`,
          `${modelSlug || 'BFL FLUX'} requires a non-empty prompt.`,
        ),
      )
    } else if (
      profile.requirePrompt === 'when-no-ref' &&
      refImages.length === 0 &&
      typeof extra.prompt !== 'string' &&
      typeof extra.image_prompt !== 'string'
    ) {
      throw new ApiError(
        'configuration',
        tr(
          `${modelSlug || 'BFL FLUX'} 在未提供参考图（image_prompt）时必须填写非空提示词`,
          `${modelSlug || 'BFL FLUX'} requires a non-empty prompt when no image_prompt is supplied.`,
        ),
      )
    } else if (profile.sizing !== 'outpainting-canvas') {
      body.prompt = ''
    }
  }

  // 2) 尺寸与分辨率计算
  const customMatch = /^(\d+)x(\d+)$/i.exec(params.size?.trim() || '')

  if (profile.sizing === 'outpainting-canvas') {
    let w: number
    let h: number
    if (customMatch) {
      w = Math.round(Number(customMatch[1]))
      h = Math.round(Number(customMatch[2]))
    } else {
      const dims = computeBflDimensions(
        params.ratio && params.ratio !== 'auto' ? params.ratio : '16:9',
        params.resolution || '1k',
        BFL_4MP_PX,
        16,
        64,
        4096,
      )
      w = dims?.width ?? 1536
      h = dims?.height ?? 1024
    }
    body.width = w
    body.height = h
  } else if (customMatch && profile.sizing !== 'aspect-ratio' && profile.sizing !== 'none') {
    const rawW = Math.round(Number(customMatch[1]))
    const rawH = Math.round(Number(customMatch[2]))
    if (profile.sizing === 'flux31-tier') {
      // 09 §9.3.1：无 16 倍数限制，单边 >= 177px，总面积 250,000–16,822,272 px，宽高比 <= 8:1
      body.width = rawW
      body.height = rawH
    } else if (profile.sizing === 'flux3-tier') {
      body.width = rawW
      body.height = rawH
    } else if (profile.sizing === 'flux3-klein-tier') {
      body.width = rawW
      body.height = rawH
    } else if (profile.sizing === 'flux1-pixels-32') {
      body.width = Math.max(256, Math.min(1440, Math.round(rawW / 32) * 32))
      body.height = Math.max(256, Math.min(1440, Math.round(rawH / 32) * 32))
    } else {
      // FLUX.2: 16 的倍数，>= 64，面积 <= 4MP (4,194,304 px)
      let w = Math.max(64, Math.min(4096, Math.round(rawW / 16) * 16))
      let h = Math.max(64, Math.min(4096, Math.round(rawH / 16) * 16))
      if (w * h > BFL_4MP_PX) {
        const s = Math.sqrt(BFL_4MP_PX / (w * h))
        w = Math.max(64, Math.floor((w * s) / 16) * 16)
        h = Math.max(64, Math.floor((h * s) / 16) * 16)
      }
      body.width = w
      body.height = h
    }
  } else if (profile.sizing === 'flux31-tier') {
    const rawRes = normalizeFlux31Resolution(params.resolution || '')
    const effectiveRes =
      rawRes === 'match_first_image' && refImages.length === 0 ? 'auto' : rawRes
    if (effectiveRes) body.resolution = effectiveRes
    if (params.ratio && params.ratio !== 'auto') {
      if (params.ratio === 'match_first_image' && refImages.length === 0) {
        body.aspect_ratio = 'auto'
      } else {
        body.aspect_ratio = params.ratio
      }
    }
  } else if (profile.sizing === 'flux3-tier') {
    const rawRes = (params.resolution || '1k').toLowerCase()
    const effectiveRes = rawRes === 'match_input' && refImages.length === 0 ? '1k' : rawRes
    if (effectiveRes) body.resolution = effectiveRes
    if (params.ratio && params.ratio !== 'auto') {
      body.aspect_ratio = params.ratio
    } else if (refImages.length > 0) {
      body.aspect_ratio = 'auto'
    }
  } else if (profile.sizing === 'flux3-klein-tier') {
    const rawRes = (params.resolution || '').toLowerCase()
    if (rawRes && rawRes !== 'match_input' && rawRes !== 'auto') {
      body.resolution = rawRes
    }
    if (params.ratio && params.ratio !== 'auto') {
      body.aspect_ratio = params.ratio
    }
  } else if (profile.sizing === 'flux2-pixels') {
    // 09 §9.3.4 & §9.4.5 #6：FLUX.2 REST API 仅用 16 倍数 width/height（无 aspect_ratio/resolution），auto 时省略
    if (params.ratio && params.ratio !== 'auto') {
      const dims = computeBflDimensions(
        params.ratio,
        params.resolution || '1k',
        BFL_4MP_PX,
        16,
        64,
        4096,
      )
      if (dims) {
        body.width = dims.width
        body.height = dims.height
      }
    }
  } else if (profile.sizing === 'flux1-pixels-32') {
    // 09 §9.3.8：FLUX.1 Dev & FLUX 1.1 Pro 为 256–1440 且必须 32 倍数（避免默认 1024x768 偏差）
    if (params.ratio && params.ratio !== 'auto') {
      const dims = computeBflDimensions(params.ratio, '1k', BFL_1MP_PX, 32, 256, 1440)
      if (dims) {
        body.width = dims.width
        body.height = dims.height
      }
    }
  } else if (profile.sizing === 'aspect-ratio') {
    // aspect-ratio 模式（Kontext、FLUX 1.1 Ultra / Ultra Finetuned）：auto 时省略
    if (params.ratio && params.ratio !== 'auto') {
      body.aspect_ratio = params.ratio
    }
  }

  // 3) 通用与端点专属字段序列化
  if (profile.allowOutputFormat && params.outputFormat) {
    if (profile.pngJpegOnly && params.outputFormat === 'webp') {
      body.output_format = 'png'
    } else {
      body.output_format = params.outputFormat
    }
  }
  if (profile.allowRaw && params.raw != null) body.raw = params.raw
  if (profile.allowMode && params.bflMode) {
    body.mode = params.bflMode
  }
  if (profile.groundingMode === 'tristate' && params.bflGrounding) {
    body.grounding = params.bflGrounding
  } else if (profile.groundingMode === 'boolean' && params.bflGrounding) {
    body.grounding = params.bflGrounding !== 'off'
  }
  if (profile.allowUpsampling && params.promptExtend != null) {
    body.prompt_upsampling = params.promptExtend
  } else if (profile.allowDisablePup && params.promptExtend === false) {
    body.disable_pup = true
  }
  if (params.safetyTolerance != null) {
    body.safety_tolerance = Math.max(
      0,
      Math.min(profile.maxSafetyTolerance, Math.round(params.safetyTolerance)),
    )
  }
  if (profile.allowSteps && params.steps != null) {
    const [minS, maxS] = profile.stepsRange || [1, 50]
    body.steps = Math.max(minS, Math.min(maxS, Math.round(params.steps)))
  }
  if (profile.allowGuidance && params.guidanceScale != null) {
    const [minG, maxG] = profile.guidanceRange || [1.5, 10]
    body.guidance = Math.max(minG, Math.min(maxG, Number(params.guidanceScale)))
  }
  if (profile.allowSeed && params.seed != null) {
    const maxSeed = profile.seedMax ?? Number.MAX_SAFE_INTEGER
    const clampedSeed = Math.max(0, Math.min(maxSeed, Math.round(params.seed)))
    body.seed = clampedSeed
  }
  if (params.safetyIdentifier?.trim()) body.user = params.safetyIdentifier.trim()

  if (profile.requireFinetuneId) {
    if (params.bflFinetuneId?.trim()) {
      body.finetune_id = params.bflFinetuneId.trim()
    }
    if (params.bflFinetuneStrength != null) {
      body.finetune_strength = Math.max(0, Math.min(2, Number(params.bflFinetuneStrength)))
    }
  }
  if (profile.allowDilatePixels && params.bflDilatePixels != null) {
    body.dilate_pixels = Math.max(0, Math.min(25, Math.round(params.bflDilatePixels)))
  }
  if (profile.allowOutpaintControls) {
    const off = parseOutpaintOffset(params.bflOutpaintOffset)
    if (off.x != null) body.reference_offset_x = off.x
    if (off.y != null) body.reference_offset_y = off.y
    if (params.bflAutoCrop != null) body.auto_crop = params.bflAutoCrop
  }
  if (profile.allowExpandPadding) {
    const pad = parseExpandPadding(params.bflExpandPadding)
    if (pad.top != null) body.top = pad.top
    if (pad.bottom != null) body.bottom = pad.bottom
    if (pad.left != null) body.left = pad.left
    if (pad.right != null) body.right = pad.right
  }
  if (profile.sizing === 'flux31-tier' && params.bboxList?.trim()) {
    let parsedBoxes: unknown
    try {
      parsedBoxes = JSON.parse(params.bboxList.trim())
    } catch {
      throw new ApiError(
        'configuration',
        tr(
          'FLUX 3.1 bounding_boxes JSON 语法无效，请检查数组格式',
          'Invalid JSON syntax in FLUX 3.1 bounding_boxes.',
        ),
      )
    }
    body.bounding_boxes = parsedBoxes
  }

  // 4) 参考图与蒙版按各端点独立 Schema 序列化 + 尺寸/大小校验
  const attachMask = Boolean(profile.allowMask && markup && refImages.length > 0)
  if (markup && !profile.allowMask && profile.refSchema !== 'image-and-mask') {
    warnings.push(
      tr(
        `${modelSlug || '该 FLUX 端点'} 不支持独立涂抹蒙版（mask），已自动忽略涂抹层；局部掩码编辑请改用 flux-3.1-image、flux-tools/erase-v1 或 flux-pro-1.0-fill`,
        `${modelSlug || 'This FLUX endpoint'} does not accept a mask overlay; ignored. Use flux-3.1-image, flux-tools/erase-v1, or flux-pro-1.0-fill for masked edits.`,
      ),
    )
  } else if (markup && profile.allowMask && refImages.length === 0) {
    warnings.push(
      tr(
        '未选择参考图，独立涂抹蒙版（mask）仅在带参考图编辑时生效，已自动忽略',
        'No reference image selected; mask overlay only applies when editing an image.',
      ),
    )
  }

  if (profile.refSchema === 'single-input-image') {
    if (refImages.length > 0) {
      if (refImages.length > 1) {
        warnings.push(
          tr(
            `${modelSlug} 仅支持单张输入图（input_image），已自动取第 1 张`,
            `${modelSlug} accepts a single input_image; used the first reference image.`,
          ),
        )
      }
      body.input_image = await blobToBase64(refImages[0].blob)
    }
  } else if (profile.refSchema === 'image-only') {
    if (refImages.length > 0) {
      if (refImages.length > 1) {
        warnings.push(
          tr(
            `${modelSlug} 仅支持单张输入图（image），已自动取第 1 张`,
            `${modelSlug} accepts a single image; used the first reference image.`,
          ),
        )
      }
      if (modelSlug === 'flux-tools/deblur-v1') {
        validateBflCommonRefs(
          [refImages[0]],
          { maxPixels: BFL_4MP_PX, modelLabel: 'FLUX Deblur' },
          warnings,
        )
      }
      body.image = await blobToBase64(refImages[0].blob)
    }
  } else if (profile.refSchema === 'image-and-mask') {
    if (refImages.length > 0) {
      body.image = await blobToBase64(refImages[0].blob)
      if (markup) {
        const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
        if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
        const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
        body.mask = await blobToBase64(maskBlob)
      } else if (refImages.length >= 2) {
        // 允许将第 2 张参考图直接作为黑白二值掩码图（白=编辑/擦除，黑=保留）
        body.mask = await blobToBase64(refImages[1].blob)
        if (refImages.length > 2) {
          warnings.push(
            tr(
              `${modelSlug} 仅接收原图（第 1 张）与掩码图（第 2 张），已忽略其余参考图`,
              `${modelSlug} uses image #1 as source and image #2 as mask; extra references ignored.`,
            ),
          )
        }
      }
    }
  } else if (profile.refSchema === 'vto-person-garment') {
    if (refImages.length > 0) {
      if (refImages.length > 2) {
        warnings.push(
          tr(
            'BFL Virtual Try-On 仅提供单张 person 与单张 garment 槽位（不支持多服装数组）：已取前 2 张；如需试穿多件穿搭请先将多件单品拼合到同一张服装画布图上',
            'BFL Virtual Try-On accepts one person and one garment image (no garment array): used the first 2 images. Composite multiple garments onto a single canvas first.',
          ),
        )
      }
      const personImg = refImages[0]
      body.person = await blobToBase64(personImg.blob)
      if (profile.vtoMaxMpPx && personImg.width && personImg.height) {
        const area = personImg.width * personImg.height
        if (area > profile.vtoMaxMpPx) {
          const maxMpLabel = profile.vtoMaxMpPx === BFL_2MP_PX ? '2MP' : '4MP'
          warnings.push(
            tr(
              `人物原图尺寸（${personImg.width}×${personImg.height}）超过 ${modelSlug} 的 ${maxMpLabel} 上限：服务端不会缩至 ${maxMpLabel}，而是直降至 ~1MP！如需高清输出请先在本地缩至 ≤ ${maxMpLabel}`,
              `Person image (${personImg.width}x${personImg.height}) exceeds ${modelSlug} ${maxMpLabel} limit: BFL drops oversized inputs down to ~1MP instead of ${maxMpLabel}. Resize locally to <= ${maxMpLabel} for HD output.`,
            ),
          )
        }
      }
      if (refImages.length >= 2) {
        body.garment = await blobToBase64(refImages[1].blob)
      }
    }
  } else if (refImages.length > 0) {
    const effectiveMaxRefs = attachMask ? Math.min(profile.maxRefs, 9) : profile.maxRefs
    if (refImages.length > effectiveMaxRefs) {
      warnings.push(
        tr(
          `该 FLUX 模型单次最多支持 ${effectiveMaxRefs} 张参考图${attachMask ? '（含蒙版合计上限 10 张）' : ''}，已自动截取前 ${effectiveMaxRefs} 张`,
          `This FLUX model accepts up to ${effectiveMaxRefs} reference images${attachMask ? ' (10 total including mask)' : ''}; used the first ${effectiveMaxRefs}.`,
        ),
      )
    }
    const usedRefs = refImages.slice(0, effectiveMaxRefs)
    if (profile.sizing === 'flux31-tier') {
      validateBflCommonRefs(
        usedRefs,
        { maxBytes: BFL_MAX_IMAGE_BYTES, modelLabel: 'FLUX 3.1 Image' },
        warnings,
      )
    } else if (profile.sizing === 'flux3-tier') {
      validateBflCommonRefs(
        usedRefs,
        {
          minSide: 256,
          maxPixels: BFL_16MP_PX,
          warnDownsampleOverPx: BFL_4MP_PX,
          modelLabel: 'FLUX 3 Image',
        },
        warnings,
      )
    } else if (profile.isFlux2Family || modelSlug.includes('kontext')) {
      validateBflCommonRefs(
        usedRefs,
        { maxBytes: BFL_MAX_IMAGE_BYTES, maxPixels: BFL_20MP_PX, modelLabel: modelSlug || 'FLUX' },
        warnings,
      )
    }

    if (profile.refSchema === 'images-array') {
      body.images = await Promise.all(usedRefs.map((img) => blobToBase64(img.blob)))
    } else if (profile.refSchema === 'image-prompt') {
      body.image_prompt = await blobToBase64(usedRefs[0].blob)
      if (profile.allowImagePromptStrength && params.imagePromptStrength != null) {
        body.image_prompt_strength = Math.max(0, Math.min(1, Number(params.imagePromptStrength)))
      }
    } else {
      body.input_image = await blobToBase64(usedRefs[0].blob)
      for (let i = 1; i < usedRefs.length; i++) {
        body[`input_image_${i + 1}`] = await blobToBase64(usedRefs[i].blob)
      }
    }
    if (attachMask && markup) {
      const check = await validateMarkupOverlay(refImages[0].blob, markup.blob)
      if (!check.ok) throw new ApiError('reference', check.reason || '蒙版尺寸校验失败')
      const maskBlob = await overlayToBinaryMaskBlob(markup.blob)
      body.mask = await blobToBase64(maskBlob)
    }
  }

  // 5) 叠加用户 Extra JSON 并在发送前执行严格的 post-overlay 守护校验
  overlayExtraOntoBody(body, extra)

  // 5a) user / webhook 校验
  validateBflUserAndWebhook(body, profile.allowWebhook !== false, modelSlug || 'BFL FLUX')

  // 5b) strict additionalProperties: false 校验（FLUX 3.1 / FLUX 3 / FLUX 3 Klein / Outpainting）
  if (profile.strictAllowedKeys) {
    validateStrictKeys(body, profile.strictAllowedKeys, modelSlug || 'BFL FLUX')
  }

  // 5c) 分端点专项约束（覆盖 extraOptions 后的最终值）
  const hasAnyImages =
    (Array.isArray(body.images) && body.images.length > 0) ||
    typeof body.images === 'string' ||
    typeof body.input_image === 'string' ||
    typeof body.image === 'string'

  if (profile.sizing === 'flux31-tier') {
    if (body.output_format === 'webp') {
      throw new ApiError(
        'configuration',
        tr(
          'FLUX 3.1 Image 仅支持 jpeg 与 png 输出格式，不支持 webp',
          'FLUX 3.1 Image only supports output_format "jpeg" or "png" (webp is unsupported).',
        ),
      )
    }
    if (body.width !== undefined || body.height !== undefined) {
      if (body.width == null || body.height == null) {
        throw new ApiError(
          'configuration',
          tr('FLUX 3.1 Image 自定义 width 与 height 必须成对传入', 'FLUX 3.1 Image width and height must be provided together.'),
        )
      }
      const w = Number(body.width)
      const h = Number(body.height)
      const area = w * h
      if (
        !Number.isInteger(w) ||
        !Number.isInteger(h) ||
        w < 177 ||
        h < 177 ||
        area < BFL_FLUX31_MIN_AREA_PX ||
        area > BFL_FLUX3_MAX_AREA_PX ||
        Math.max(w / h, h / w) > 8
      ) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX 3.1 Image 自定义尺寸 ${w}×${h} 超出范围：要求单边 ≥ 177px、总面积 250,000–16,822,272 px 且宽高比 ≤ 8:1`,
            `FLUX 3.1 Image size ${w}x${h} out of range: min side >= 177px, area 250,000–16,822,272 px, aspect ratio <= 8:1.`,
          ),
        )
      }
    }
    if (body.bounding_boxes !== undefined && body.bounding_boxes !== null) {
      validateFlux31BoundingBoxes(body.bounding_boxes, hasAnyImages)
    }
  } else if (profile.sizing === 'flux3-tier') {
    if (body.width !== undefined || body.height !== undefined) {
      if (body.width == null || body.height == null) {
        throw new ApiError(
          'configuration',
          tr('FLUX 3 Image 自定义 width 与 height 必须成对传入', 'FLUX 3 Image width and height must be provided together.'),
        )
      }
      const w = Number(body.width)
      const h = Number(body.height)
      const area = w * h
      const maxArea = hasAnyImages ? BFL_4MP_PX : BFL_FLUX3_MAX_AREA_PX
      if (
        !Number.isInteger(w) ||
        !Number.isInteger(h) ||
        w < 256 ||
        w > 6256 ||
        h < 256 ||
        h > 6256 ||
        Math.max(w / h, h / w) > 8 ||
        area > maxArea
      ) {
        throw new ApiError(
          'configuration',
          tr(
            hasAnyImages
              ? `FLUX 3 Image 带参考图时自定义尺寸 ${w}×${h} 超限：单边 [256, 6256]、比例 ≤ 8:1 且带参考图总面积须 ≤ 4MP (4,194,304 px)`
              : `FLUX 3 Image 自定义尺寸 ${w}×${h} 超限：单边 [256, 6256]、比例 ≤ 8:1 且总面积须 ≤ 16,822,272 px`,
            hasAnyImages
              ? `FLUX 3 Image custom size ${w}x${h} exceeds edit cap: sides [256, 6256], ratio <= 8:1, and total area <= 4MP (4,194,304 px) with references.`
              : `FLUX 3 Image custom size ${w}x${h} out of range: sides [256, 6256], ratio <= 8:1, area <= 16,822,272 px.`,
          ),
        )
      }
    }
  } else if (profile.sizing === 'flux3-klein-tier') {
    if (body.output_format === 'webp') {
      throw new ApiError(
        'configuration',
        tr(
          'FLUX 3 Image Klein 仅支持 jpeg 与 png 输出格式，不支持 webp',
          'FLUX 3 Image Klein only supports output_format "jpeg" or "png" (webp is unsupported).',
        ),
      )
    }
    if (body.resolution !== undefined && body.resolution !== null) {
      const resLower = String(body.resolution).toLowerCase()
      if (resLower === 'match_input' || !FLUX3_KLEIN_VALID_RESOLUTIONS.has(resLower)) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX 3 Image Klein 不支持 resolution="${String(body.resolution)}"（不含 match_input，编辑省略 resolution 即自动跟随首图尺寸；合法档位：768sq / 1k / 1.5k / 2k / 4k）`,
            `FLUX 3 Image Klein rejects resolution="${String(body.resolution)}" (no match_input; omit resolution to match first image. Valid: 768sq, 1k, 1.5k, 2k, 4k).`,
          ),
        )
      }
      body.resolution = resLower
    }
    if (body.width !== undefined || body.height !== undefined) {
      if (body.width == null || body.height == null) {
        throw new ApiError(
          'configuration',
          tr('FLUX 3 Image Klein 自定义 width 与 height 必须成对传入', 'FLUX 3 Image Klein width and height must be provided together.'),
        )
      }
      const w = Number(body.width)
      const h = Number(body.height)
      if (
        !Number.isInteger(w) ||
        !Number.isInteger(h) ||
        w < 64 ||
        w > 6256 ||
        h < 64 ||
        h > 6256 ||
        w * h > BFL_FLUX3_MAX_AREA_PX
      ) {
        throw new ApiError(
          'configuration',
          tr(
            `FLUX 3 Image Klein 自定义尺寸 ${w}×${h} 超限：单边 [64, 6256] 且总面积须 ≤ 16,822,272 px`,
            `FLUX 3 Image Klein custom size ${w}x${h} out of range: sides [64, 6256], area <= 16,822,272 px.`,
          ),
        )
      }
    }
  } else if (profile.isFlux2Family) {
    // 09 §9.3.4 & §9.4.5 #4：严禁向 FLUX.2 传 width: 0 / height: 0（OpenAPI 哨兵值泄漏必报 422）
    for (const dimKey of ['width', 'height'] as const) {
      if (body[dimKey] !== undefined && body[dimKey] !== null) {
        const val = Number(body[dimKey])
        if (!Number.isInteger(val) || val < 64 || val % 16 !== 0) {
          throw new ApiError(
            'configuration',
            tr(
              `FLUX.2 的 ${dimKey}=${String(body[dimKey])} 非法：必须为 ≥ 64 且是 16 的倍数（自动尺寸请省略或传 null，严禁传 0）`,
              `Invalid FLUX.2 ${dimKey}=${String(body[dimKey])}: must be an integer >= 64 and a multiple of 16 (omit or use null for auto; never send 0).`,
            ),
          )
        }
      }
    }
    if (body.width != null && body.height != null && Number(body.width) * Number(body.height) > BFL_4MP_PX) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX.2 输出尺寸 ${body.width}×${body.height} 超过 4MP 上限（4,194,304 px）`,
          `FLUX.2 output size ${body.width}x${body.height} exceeds 4MP ceiling (4,194,304 px).`,
        ),
      )
    }
    // 09 §9.4.5 #6：提醒切勿把 MCP Server 参数（aspect_ratio / resolution）混入 FLUX.2 REST API
    if (body.aspect_ratio !== undefined || body.resolution !== undefined) {
      warnings.push(
        tr(
          'FLUX.2 原生 REST API 仅接受像素 width / height，无 aspect_ratio / resolution 字段（切勿与官方 MCP Server 参数混用）',
          'FLUX.2 native REST API uses pixel width/height only (no aspect_ratio/resolution; do not mix MCP Server tool parameters).',
        ),
      )
    }
  } else if (profile.sizing === 'outpainting-canvas') {
    if (typeof body.input_image !== 'string' || !body.input_image.trim()) {
      throw new ApiError(
        'reference',
        tr(
          'FLUX Outpainting 必须提供待扩图参考图（input_image）',
          'FLUX Outpainting requires a reference image (input_image).',
        ),
      )
    }
    const mode = String(body.mode || 'high').toLowerCase()
    if (mode === 'fast') {
      normalizeAndGuardPureBase64Field(body, 'input_image', 'FLUX Outpainting (mode="fast")')
    }
    const w = Number(body.width)
    const h = Number(body.height)
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 64 || h < 64 || w * h > BFL_4MP_PX) {
      throw new ApiError(
        'configuration',
        tr(
          `FLUX Outpainting 目标画布 width/height（${w}×${h}）无效：须为 ≥ 64 整数且总面积 ≤ 4MP (4,194,304 px)`,
          `FLUX Outpainting canvas ${w}x${h} invalid: width and height must be integers >= 64 with area <= 4MP (4,194,304 px).`,
        ),
      )
    }
    if (mode === 'fast' && w * h >= BFL_4MP_PX) {
      warnings.push(
        tr(
          'FLUX Outpainting fast 模式含内部潜空间对齐 padding，紧贴 4MP 上限可能触发 HTTP 422，建议略留像素余量',
          'FLUX Outpainting fast mode adds internal latent padding; right at 4MP may return HTTP 422—leave a small margin.',
        ),
      )
    }
  }

  // 5d) 必填参考图 / 掩码 / VTO / LoRA finetune_id / 纯 Base64 校验
  if (profile.refSchema === 'image-only') {
    if (typeof body.image !== 'string' || !body.image.trim()) {
      throw new ApiError(
        'reference',
        tr(
          `${modelSlug} 必须提供至少 1 张输入图片（image）`,
          `${modelSlug} requires an input image.`,
        ),
      )
    }
  } else if (profile.refSchema === 'image-and-mask') {
    if (typeof body.image !== 'string' || !body.image.trim()) {
      throw new ApiError(
        'reference',
        tr(
          `${modelSlug} 必须提供待编辑原图（image）`,
          `${modelSlug} requires a source image.`,
        ),
      )
    }
    if (modelSlug === 'flux-tools/erase-v1' && (typeof body.mask !== 'string' || !body.mask.trim())) {
      throw new ApiError(
        'reference',
        tr(
          'FLUX Erase 必须同时提供原图（image）与同尺寸黑白掩码（请使用涂抹工具绘制擦除区域，或添加第 2 张黑白蒙版参考图）',
          'FLUX Erase requires both image and a matching-dimension mask (paint a mask overlay or provide a 2nd B&W mask reference image).',
        ),
      )
    }
  } else if (profile.refSchema === 'vto-person-garment') {
    if (
      typeof body.person !== 'string' ||
      !body.person.trim() ||
      typeof body.garment !== 'string' ||
      !body.garment.trim()
    ) {
      throw new ApiError(
        'reference',
        tr(
          'BFL Virtual Try-On 必须同时提供 2 张参考图：第 1 张为人物图（person），第 2 张为单张服装图（garment）',
          'BFL Virtual Try-On requires 2 reference images: image #1 as person and image #2 as garment.',
        ),
      )
    }
  }

  if (profile.pureBase64Only) {
    normalizeAndGuardPureBase64Field(body, 'image_prompt', modelSlug || 'FLUX.1')
    normalizeAndGuardPureBase64Field(body, 'image', modelSlug || 'FLUX.1')
    normalizeAndGuardPureBase64Field(body, 'mask', modelSlug || 'FLUX.1')
  }

  if (profile.requireFinetuneId) {
    const fid = typeof body.finetune_id === 'string' ? body.finetune_id.trim() : ''
    if (!fid) {
      throw new ApiError(
        'configuration',
        tr(
          `${modelSlug} 必须填写 finetune_id（自有 LoRA 名称如 my-lora，或跨组织共享格式 org-id/lora-name）`,
          `${modelSlug} requires finetune_id (your LoRA name e.g. my-lora, or org-id/lora-name for shared LoRAs).`,
        ),
      )
    }
    if (!/^(?:[a-z0-9_-]+|[^/\s]+\/[a-z0-9_-]+)$/i.test(fid)) {
      warnings.push(
        tr(
          `finetune_id "${fid}" 与 Dashboard 推荐命名格式（[a-z0-9_-] 或 org-id/lora-name）略有差异，请确认已在 BFL Dashboard 上传并匹配当前基座与精度`,
          `finetune_id "${fid}" differs from typical Dashboard naming ([a-z0-9_-] or org-id/lora-name); ensure it matches the selected base model & precision.`,
        ),
      )
    }
    body.finetune_id = fid
  }

  // 6) 提交异步生图任务
  const initial = (await requestJson(url, {
    headers,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: bflHooks,
  })) as Record<string, unknown>

  const effectiveResultFormat = profile.defaultResultFormat || params.outputFormat
  const directImages = extractBflImages(initial)
  if (directImages.length) {
    return buildAdapterResult(initial, effectiveResultFormat, warnings, { hooks: bflHooks })
  }

  const rawPollUrl = typeof initial.polling_url === 'string' ? initial.polling_url : null
  const pollUrl = rawPollUrl ? rewriteBflProxyUrl(rawPollUrl, provider.baseURL) : null
  if (!pollUrl) {
    // 09 §9.4.1：Webhook 回调模式初始回执（status: "processing" + webhook_url，不返回 polling_url）
    if (
      String(initial.status || '').toLowerCase() === 'processing' ||
      typeof initial.webhook_url === 'string'
    ) {
      const taskId = typeof initial.id === 'string' ? initial.id : ''
      const whUrl = typeof initial.webhook_url === 'string' ? initial.webhook_url : String(body.webhook_url || '')
      warnings.push(
        tr(
          `BFL 已按 Webhook 回调模式受理任务${taskId ? `（id=${taskId}）` : ''}，结果将 POST 至 ${whUrl}（不会返回 polling_url；如需在画室直接展示成图请移除 webhook_url）`,
          `BFL accepted task in Webhook mode${taskId ? ` (id=${taskId})` : ''}; results will POST to ${whUrl} (no polling_url returned; remove webhook_url to view results in Studio).`,
        ),
      )
    }
    return buildAdapterResult(initial, effectiveResultFormat, warnings, { hooks: bflHooks })
  }

  // 7) 09 §9.4.2 – §9.4.5：重型任务超时保障 + 进行中白名单安全轮询 + 429/503 处理
  const isHeavyTask =
    (profile.sizing === 'flux31-tier' ||
      profile.sizing === 'flux3-tier' ||
      profile.sizing === 'flux3-klein-tier') &&
      (['4k', '8mp', '12mp', '16mp', 'uhd', 'qhd'].includes(String(body.resolution || '').toLowerCase()) ||
        (Number(body.width) || 0) * (Number(body.height) || 0) > BFL_4MP_PX) ||
    refImages.length >= 4 ||
    (modelSlug === 'flux-2-flex' && (Number(body.steps) || 50) >= 30)

  const totalPollTimeoutMs = isHeavyTask
    ? Math.max(provider.requestTimeoutMs, 240_000)
    : provider.requestTimeoutMs
  const deadline = Date.now() + totalPollTimeoutMs
  let consecutive503 = 0

  while (Date.now() < deadline) {
    // 09 §9.4.2 & §9.4.5 #1：首次及每次轮询前等待 1s，避免跨节点状态同步瞬时 Task not found
    await sleepAbortable(1000, signal)
    const outcome = await pollBflResultOnce(pollUrl, headers, signal)

    if (outcome.kind === 'rate-limited') {
      // 09 §9.4.4 铁律：轮询返回 429 时任务已创建，必须退避后继续轮询同一 polling_url，严禁重发 POST！
      await sleepAbortable(outcome.retryAfterSec * 1000, signal)
      continue
    }

    if (outcome.kind === 'transient-503') {
      consecutive503 += 1
      if (consecutive503 > 3) {
        throw new ApiError(
          'api',
          tr(
            'BFL 轮询持续返回 HTTP 503（服务端短暂不可用），任务状态待确认，请勿盲目重复提交以免双倍扣费',
            'BFL polling returned persistent HTTP 503 (service unavailable); do not blindly re-POST to avoid duplicate charges.',
          ),
          outcome.rawText.slice(0, 1200),
        )
      }
      await sleepAbortable(2000, signal)
      continue
    }

    consecutive503 = 0
    const polled = outcome.data
    const lowerStatus = String(polled.status || '').trim().toLowerCase()

    if (BFL_IN_PROGRESS_STATUSES.has(lowerStatus)) {
      continue
    }
    if (lowerStatus === 'ready' || lowerStatus === 'succeeded') {
      return buildAdapterResult(polled, effectiveResultFormat, warnings, { hooks: bflHooks })
    }
    throw formatBflTerminalError(polled)
  }
  throw new ApiError('timeout', tr('BFL 异步轮询超时', 'BFL async polling timed out'))
}

// ============================================================================
// 实用导出函数：09 §9.1 / §9.3.2 / §9.4.2 结果元数据提取、SAS 过期解析与 FLUX 3 内嵌边界框拼接
// ============================================================================

