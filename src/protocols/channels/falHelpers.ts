import { imageExtension } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { isFalRealtimeOnlyModel } from '../endpoints'
import { isNanoBanana3 } from '../gptImage'
import { ApiError, requestJson, safeSnippet } from '../http'
import { falHooks } from '../hooks/fal'
import { isPlainObject } from '../shared'
import type { GenerateContext } from '../types'

export const FAL_MAX_PAYLOAD_BYTES = 64 * 1024 * 1024
export const FAL_CDN_AUTO_UPLOAD_THRESHOLD_BYTES = 6 * 1024 * 1024

const FAL_PLATFORM_HEADER_CANONICAL: Record<string, string> = {
  'x-fal-object-lifecycle-preference': 'X-Fal-Object-Lifecycle-Preference',
  'x-fal-request-start-timeout': 'X-Fal-Request-Start-Timeout',
  'x-fal-request-timeout': 'X-Fal-Request-Timeout',
  'x-fal-queue-priority': 'X-Fal-Queue-Priority',
  'x-fal-no-retry': 'X-Fal-No-Retry',
  'x-fal-retry-config': 'X-Fal-Retry-Config',
  'x-fal-store-io': 'X-Fal-Store-IO',
  'x-fal-runner-hint': 'X-Fal-Runner-Hint',
  'x-app-fal-disable-fallback': 'x-app-fal-disable-fallback',
  'x-fal-tags': 'X-Fal-Tags',
  'x-fal-workflow-envelope': 'X-Fal-Workflow-Envelope',
}

const FAL_IDEOGRAM_PALETTE_PRESETS = new Set([
  'EMBER',
  'FRESH',
  'JUNGLE',
  'MAGIC',
  'MELON',
  'MOSAIC',
  'PASTEL',
  'ULTRAMARINE',
])

export const FAL_FLUX3_ALLOWED_RATIOS = new Set([
  'auto',
  '21:9',
  '2:1',
  '16:9',
  '3:2',
  '7:5',
  '4:3',
  '5:4',
  '1:1',
  '4:5',
  '3:4',
  '5:7',
  '2:3',
  '9:16',
  '1:2',
])

export const FAL_GPT26_SVG_MODELS = new Set([
  'gpt-6-astra',
  'gpt-5.5',
  'gpt-5.4',
  'gpt-5.6-terra',
  'gpt-6-luna',
  'gpt-6-sol',
])

/**
 * 10 §10.2：校验已下架 (HTTP 404)、纯 WebSocket 实时端点及已弃用路由的迁移提示
 */
export function checkFalLifecycleAndRealtimeGuard(
  rawModel: string,
  warnings: string[],
): void {
  const clean = rawModel.trim().toLowerCase().replace(/^\/+/, '')
  if (!clean) return

  if (isFalRealtimeOnlyModel(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `fal.ai 端点 ${rawModel} 为纯双向 WebSocket 实时流端点（wss://fal.run/${clean}，Queue OpenAPI 路径为空），不支持 HTTP POST / Queue API；请使用 WebSocket 客户端（经 POST https://rest.fal.ai/tokens/realtime 签发短期令牌）或切换至常规 HTTP 端点（如 fal-ai/flux-2/klein/9b、krea/v3/text-to-image）`,
        `fal.ai endpoint ${rawModel} is a WebSocket-only real-time endpoint (wss://fal.run/${clean}) and does not support HTTP POST / Queue API. Use a WebSocket client (token via POST https://rest.fal.ai/tokens/realtime) or switch to a standard HTTP endpoint.`,
      ),
    )
  }

  // 10 §10.2.2 A：Imagen 4 已全面退役 404
  if (/^fal-ai\/imagen4(?:\/|$)/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `fal.ai 端点 ${rawModel} 已退役下架（HTTP 404），请迁移至 google/nano-banana-3、google/nano-banana-2.1 或 google/nano-banana-lite`,
        `fal.ai endpoint ${rawModel} is deprecated/removed (HTTP 404). Migrate to google/nano-banana-3, google/nano-banana-2.1, or google/nano-banana-lite.`,
      ),
    )
  }
  // 10 §10.2.3：GPT Image 1.x 与错误前缀 fal-ai/gpt-image-2 已下架 404
  if (/^fal-ai\/gpt-image-(?:1(?:\.5|-mini)?|2)(?:\/|$)/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `fal.ai 端点 ${rawModel} 已下架或路径不存在（HTTP 404；OpenAI GPT Image 2.x 位于独立命名空间 openai/），请迁移至 openai/gpt-image-2.6/sunburst/text-to-image 或 openai/gpt-image-2.6/flare/text-to-image`,
        `fal.ai endpoint ${rawModel} is removed or invalid (HTTP 404; GPT Image 2.x uses the openai/ namespace). Migrate to openai/gpt-image-2.6/sunburst/text-to-image or openai/gpt-image-2.6/flare/text-to-image.`,
      ),
    )
  }
  // 10 §10.2.8 C：Reve 全系已从 fal 移除 404
  if (/^(?:fal-ai\/)?reve(?:\/|$)/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `fal.ai Reve 系列端点 ${rawModel} 已从平台目录移除（HTTP 404），请迁移至 ideogram/v4.6、fal-ai/recraft/v4.1/* 或 openai/gpt-image-2.6/sunburst/*`,
        `fal.ai Reve endpoint ${rawModel} has been removed (HTTP 404). Migrate to ideogram/v4.6, fal-ai/recraft/v4.1/*, or openai/gpt-image-2.6/sunburst/*.`,
      ),
    )
  }
  // 10 §10.2.8 B/D/E & §10.2.9 A：其余已下架 404 端点
  if (clean === 'fal-ai/hidream-i1-dev') {
    throw new ApiError(
      'configuration',
      tr(
        'fal-ai/hidream-i1-dev 已退役下架（HTTP 404），请迁移至 fal-ai/hidream-i1-fast 或 fal-ai/hidream-o1-image',
        'fal-ai/hidream-i1-dev is deprecated/removed (HTTP 404). Migrate to fal-ai/hidream-i1-fast or fal-ai/hidream-o1-image.',
      ),
    )
  }
  if (clean === 'fal-ai/stable-diffusion-v35-medium') {
    throw new ApiError(
      'configuration',
      tr(
        'fal-ai/stable-diffusion-v35-medium 已下架（HTTP 404），请改用 fal-ai/stable-diffusion-v35-large 或 fal-ai/stable-diffusion-v35-large/turbo',
        'fal-ai/stable-diffusion-v35-medium has been removed (HTTP 404). Use fal-ai/stable-diffusion-v35-large or /turbo.',
      ),
    )
  }
  if (clean === 'fal-ai/bria/text-to-image/3.2') {
    throw new ApiError(
      'configuration',
      tr(
        'fal-ai/bria/text-to-image/3.2 已下架（HTTP 404），请迁移至 bria/fibo-2/generate 或 fal-ai/bria/text-to-image/hd',
        'fal-ai/bria/text-to-image/3.2 has been removed (HTTP 404). Migrate to bria/fibo-2/generate or fal-ai/bria/text-to-image/hd.',
      ),
    )
  }
  if (/^microsoft\/mai-image-2\.5(?:\/|$|-)/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `microsoft/mai-image-2.5 系列端点 ${rawModel} 已退役（404），请迁移至 microsoft/mai-image-2.7-flash/text-to-image 或 microsoft/mai-image-2.7/text-to-image（/edit）`,
        `${rawModel} (MAI-Image 2.5) is retired (404). Migrate to microsoft/mai-image-2.7-flash/text-to-image or microsoft/mai-image-2.7/text-to-image (/edit).`,
      ),
    )
  }

  // 仍可能在线但官方已标 deprecated / 即将停服的端点（仅发提醒，不阻断）
  if (/^fal-ai\/bytedance\/seedream\/v3(?:\/|$)/i.test(clean)) {
    warnings.push(
      tr(
        'fal-ai/bytedance/seedream/v3/* 已标记为 deprecated，建议升级至 bytedance/seedream/v5.5/text-to-image 或 v5/pro',
        'fal-ai/bytedance/seedream/v3/* is marked deprecated; consider upgrading to bytedance/seedream/v5.5/text-to-image.',
      ),
    )
  } else if (
    /^fal-ai\/qwen-image-2(?:\/|$)/i.test(clean) ||
    clean === 'fal-ai/qwen-image-edit'
  ) {
    warnings.push(
      tr(
        `${rawModel} 在 fal.ai 目录中已标记为 deprecated，建议迁移至 alibaba/qwen-image-3/* 或 fal-ai/qwen-image-edit-2511`,
        `${rawModel} is marked deprecated on fal.ai; migrate to alibaba/qwen-image-3/* or fal-ai/qwen-image-edit-2511.`,
      ),
    )
  } else if (/^openai\/gpt-image-2(?:\/edit)?$/i.test(clean)) {
    warnings.push(
      tr(
        'openai/gpt-image-2 计划于 2027-02-10 停服，建议迁移至 openai/gpt-image-2.6/sunburst/* 或 flare/*',
        'openai/gpt-image-2 is scheduled for shutdown on 2027-02-10; consider upgrading to openai/gpt-image-2.6/*.',
      ),
    )
  }
}

/**
 * 10 §10.1.3 (1) & §10.1.4 (1)：从 Extra JSON 提取 fal 平台级请求头与队列 Query 参数，并校验 ACL/超时/标签规范
 */
export function extractFalExtraHeadersAndQuery(
  rawExtra: Record<string, unknown>,
  warnings: string[],
): {
  platformHeaders: Record<string, string>
  queryParams: Record<string, string>
  cleanedExtra: Record<string, unknown>
} {
  const platformHeaders: Record<string, string> = {}
  const queryParams: Record<string, string> = {}
  const cleanedExtra: Record<string, unknown> = {}

  const ingestHeader = (key: string, val: unknown) => {
    const canonical = FAL_PLATFORM_HEADER_CANONICAL[key.toLowerCase()]
    if (!canonical || val === undefined || val === null) return false
    const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val).trim()
    if (!strVal) return true

    if (canonical === 'X-Fal-Object-Lifecycle-Preference') {
      let parsed: unknown
      try {
        parsed = typeof val === 'object' ? val : JSON.parse(strVal)
      } catch {
        throw new ApiError(
          'configuration',
          tr(
            'X-Fal-Object-Lifecycle-Preference 必须是合法 JSON 对象字符串',
            'X-Fal-Object-Lifecycle-Preference must be a valid JSON object string.',
          ),
        )
      }
      if (!isPlainObject(parsed)) {
        throw new ApiError(
          'configuration',
          tr(
            'X-Fal-Object-Lifecycle-Preference 必须是 JSON 对象',
            'X-Fal-Object-Lifecycle-Preference must be a JSON object.',
          ),
        )
      }
      if (parsed.initial_acl !== undefined) {
        if (!isPlainObject(parsed.initial_acl)) {
          throw new ApiError(
            'configuration',
            tr(
              'X-Fal-Object-Lifecycle-Preference.initial_acl 必须是 JSON 对象（严禁传字符串 "private"），default 与 rules[].decision 严格为 "allow" | "forbid" | "hide"',
              'X-Fal-Object-Lifecycle-Preference.initial_acl must be a JSON object (never string "private") with decision values "allow" | "forbid" | "hide".',
            ),
          )
        }
        const validAcl = new Set(['allow', 'forbid', 'hide'])
        const def = parsed.initial_acl.default
        if (def !== undefined && (typeof def !== 'string' || !validAcl.has(def))) {
          throw new ApiError(
            'configuration',
            tr(
              `initial_acl.default 值 "${String(def)}" 非法，必须为 "allow" | "forbid" | "hide"`,
              `Invalid initial_acl.default "${String(def)}"; must be "allow" | "forbid" | "hide".`,
            ),
          )
        }
        if (Array.isArray(parsed.initial_acl.rules)) {
          for (const rule of parsed.initial_acl.rules) {
            if (
              !isPlainObject(rule) ||
              typeof rule.decision !== 'string' ||
              !validAcl.has(rule.decision)
            ) {
              throw new ApiError(
                'configuration',
                tr(
                  'initial_acl.rules[].decision 必须严格为 "allow" | "forbid" | "hide"',
                  'initial_acl.rules[].decision must be "allow" | "forbid" | "hide".',
                ),
              )
            }
          }
        }
      }
      platformHeaders[canonical] = JSON.stringify(parsed)
      return true
    }

    if (canonical === 'X-Fal-Request-Start-Timeout' || canonical === 'X-Fal-Request-Timeout') {
      const secs = Number(strVal)
      if (!Number.isFinite(secs) || secs <= 0.1) {
        throw new ApiError(
          'configuration',
          tr(
            `${canonical} 必须是大于 0.1 的浮点数秒数（当前 ${strVal}）`,
            `${canonical} must be a float > 0.1 seconds (got ${strVal}).`,
          ),
        )
      }
      platformHeaders['X-Fal-Request-Start-Timeout'] = String(secs)
      return true
    }

    if (canonical === 'X-Fal-Queue-Priority') {
      const prio = strVal.toLowerCase()
      if (prio !== 'normal' && prio !== 'low') {
        throw new ApiError(
          'configuration',
          tr(
            `X-Fal-Queue-Priority 仅支持 "normal" 或 "low"（当前 ${strVal}）`,
            `X-Fal-Queue-Priority must be "normal" or "low" (got ${strVal}).`,
          ),
        )
      }
      platformHeaders[canonical] = prio
      return true
    }

    if (canonical === 'X-Fal-Tags') {
      const pairs = strVal
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const bytes = new TextEncoder().encode(strVal).byteLength
      if (pairs.length > 10 || bytes > 1024) {
        warnings.push(
          tr(
            'X-Fal-Tags 超过单次 10 个标签或 1 KB 限制，超限标签将被 fal 网关静默丢弃（X-Fal-Tags-Dropped: 1）',
            'X-Fal-Tags exceeds 10 tags or 1 KB; excess tags will be dropped by fal gateway (X-Fal-Tags-Dropped: 1).',
          ),
        )
      }
      for (const pair of pairs) {
        const eqIdx = pair.indexOf('=')
        if (eqIdx <= 0) continue
        const k = pair.slice(0, eqIdx).trim().toLowerCase()
        const v = pair.slice(eqIdx + 1).trim()
        if (k.startsWith('fal.') || v === '*' || (v.startsWith('(') && v.endsWith(')'))) {
          warnings.push(
            tr(
              `X-Fal-Tags 中的保留标签 "${pair}"（fal.* 前缀、* 或 (...) 值）将被网关静默丢弃`,
              `Reserved X-Fal-Tags entry "${pair}" (fal.* prefix, *, or (...) value) will be dropped by fal gateway.`,
            ),
          )
        }
      }
      platformHeaders[canonical] = strVal
      return true
    }

    platformHeaders[canonical] = strVal
    return true
  }

  for (const [k, v] of Object.entries(rawExtra)) {
    if (k === '__headers' || k === 'headers') {
      if (isPlainObject(v)) {
        for (const [hk, hv] of Object.entries(v)) {
          if (!ingestHeader(hk, hv) && hv != null && String(hv).trim()) {
            platformHeaders[hk] = String(hv).trim()
          }
        }
      }
      continue
    }
    if (ingestHeader(k, v)) continue
    // 10 §10.1.3 (1) 勘误：fal_webhook 与 fal_max_queue_length 严格仅作 URL Query 参数生效
    if (k === 'fal_webhook' && typeof v === 'string' && v.trim()) {
      const wh = v.trim()
      if (!/^https:\/\//i.test(wh)) {
        warnings.push(
          tr(
            'fal_webhook 强烈建议使用直达最终路径的 HTTPS 地址（fal 绝不跟随任何 3xx 重定向）',
            'fal_webhook should be a direct HTTPS URL (fal never follows 3xx redirects).',
          ),
        )
      }
      queryParams.fal_webhook = wh
      continue
    }
    if (k === 'fal_max_queue_length' && v != null) {
      const maxLen = Math.round(Number(v))
      if (!Number.isInteger(maxLen) || maxLen < 1) {
        throw new ApiError(
          'configuration',
          tr(
            'fal_max_queue_length 必须是 ≥1 的正整数（仅作 URL Query 参数生效）',
            'fal_max_queue_length must be a positive integer >= 1 (URL query parameter only).',
          ),
        )
      }
      queryParams.fal_max_queue_length = String(maxLen)
      continue
    }
    cleanedExtra[k] = v
  }

  return { platformHeaders, queryParams, cleanedExtra }
}

/**
 * 10 §10.1.5：纯 HTTP 两步法直传 fal CDN v3（rest.fal.ai/storage/upload/initiate -> PUT upload_url）
 */
export async function uploadFileToFalCdnV3(
  blob: Blob,
  mime: string,
  apiKey: string,
  opts: {
    fileName?: string
    lifecyclePreference?: string
    signal?: AbortSignal
  } = {},
): Promise<string> {
  const cleanMime = (mime || blob.type || 'image/png').split(';')[0].trim().toLowerCase()
  const ext = imageExtension(cleanMime)
  const fileName = opts.fileName || `atelier-ref-${Date.now()}.${ext}`
  const initHeaders: Record<string, string> = {
    Authorization: `Key ${apiKey.trim()}`,
    ...(opts.lifecyclePreference
      ? { 'X-Fal-Object-Lifecycle-Preference': opts.lifecyclePreference }
      : {}),
  }
  const initiated = (await requestJson(
    'https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3',
    {
      method: 'POST',
      headers: initHeaders,
      body: {
        file_name: fileName,
        content_type: cleanMime,
      },
      signal: opts.signal,
      timeoutMs: 30000,
      hooks: falHooks,
    },
  )) as Record<string, unknown>

  const uploadUrl = typeof initiated?.upload_url === 'string' ? initiated.upload_url.trim() : ''
  const fileUrl = typeof initiated?.file_url === 'string' ? initiated.file_url.trim() : ''
  if (!uploadUrl || !fileUrl) {
    throw new ApiError(
      'api',
      tr(
        'fal CDN v3 上传初始化未返回 upload_url / file_url',
        'fal CDN v3 upload initiation did not return upload_url / file_url.',
      ),
      safeSnippet(initiated),
    )
  }

  // 第 2 步：PUT 二进制流到预签名 upload_url（严禁再次携带 $FAL_KEY）
  const putResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': cleanMime },
    body: blob,
    signal: opts.signal,
  })
  if (!putResp.ok) {
    throw new ApiError(
      'api',
      tr(
        `fal CDN v3 二进制上传失败（HTTP ${putResp.status}）`,
        `fal CDN v3 binary upload failed (HTTP ${putResp.status}).`,
      ),
    )
  }
  return fileUrl
}

/**
 * 10 §10.2.1 E：解析并校验 fal.ai FLUX 3 / 3.1 / Klein 专属 bounding_boxes 结构
 * 格式：[{ label?: "^[A-Za-z][A-Za-z0-9_]*$", description: string (<=500), box: { x_min, y_min, x_max, y_max } (0..1) }]
 */
export function parseFalBoundingBoxes(raw: string): Array<{
  label?: string
  description: string
  box: { x_min: number; y_min: number; x_max: number; y_max: number }
}> | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ApiError(
      'configuration',
      tr(
        'fal FLUX 3 bounding_boxes 必须是合法 JSON 数组',
        'fal FLUX 3 bounding_boxes must be a valid JSON array.',
      ),
    )
  }
  const items = Array.isArray(parsed) ? parsed : [parsed]
  if (items.length === 0 || items.length > 32) {
    throw new ApiError(
      'configuration',
      tr(
        `fal FLUX 3 bounding_boxes 数量须为 1–32 项（当前 ${items.length} 项）`,
        `fal FLUX 3 bounding_boxes must contain 1–32 items (got ${items.length}).`,
      ),
    )
  }
  const out: Array<{
    label?: string
    description: string
    box: { x_min: number; y_min: number; x_max: number; y_max: number }
  }> = []
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i]
    if (!isPlainObject(it)) {
      throw new ApiError(
        'configuration',
        tr(
          `bounding_boxes[${i}] 必须是 JSON 对象`,
          `bounding_boxes[${i}] must be a JSON object.`,
        ),
      )
    }
    const desc =
      typeof it.description === 'string'
        ? it.description.trim()
        : typeof it.desc === 'string'
          ? it.desc.trim()
          : ''
    if (!desc || desc.length > 500) {
      throw new ApiError(
        'configuration',
        tr(
          `bounding_boxes[${i}].description 必填且不得超过 500 字符`,
          `bounding_boxes[${i}].description is required and must be <= 500 characters.`,
        ),
      )
    }
    const label = typeof it.label === 'string' && it.label.trim() ? it.label.trim() : undefined
    if (label && (label.length > 64 || !/^[A-Za-z][A-Za-z0-9_]*$/.test(label))) {
      throw new ApiError(
        'configuration',
        tr(
          `bounding_boxes[${i}].label "${label}" 格式无效，须 ≤64 字符且匹配 ^[A-Za-z][A-Za-z0-9_]*$`,
          `Invalid bounding_boxes[${i}].label "${label}"; must be <=64 chars matching ^[A-Za-z][A-Za-z0-9_]*$.`,
        ),
      )
    }
    const boxRaw = it.box
    if (!isPlainObject(boxRaw)) {
      throw new ApiError(
        'configuration',
        tr(
          `bounding_boxes[${i}].box 必须为 { x_min, y_min, x_max, y_max } 对象（0.0–1.0 归一化浮点）`,
          `bounding_boxes[${i}].box must be { x_min, y_min, x_max, y_max } (0.0–1.0 floats).`,
        ),
      )
    }
    const xMin = Number(boxRaw.x_min)
    const yMin = Number(boxRaw.y_min)
    const xMax = Number(boxRaw.x_max)
    const yMax = Number(boxRaw.y_max)
    const validCoord = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
    if (
      !validCoord(xMin) ||
      !validCoord(yMin) ||
      !validCoord(xMax) ||
      !validCoord(yMax) ||
      xMin >= xMax ||
      yMin >= yMax
    ) {
      throw new ApiError(
        'configuration',
        tr(
          `bounding_boxes[${i}].box 坐标须在 [0.0, 1.0] 范围内且满足 x_min < x_max、y_min < y_max`,
          `bounding_boxes[${i}].box coordinates must be in [0.0, 1.0] with x_min < x_max and y_min < y_max.`,
        ),
      )
    }
    out.push({
      ...(label ? { label } : {}),
      description: desc,
      box: { x_min: xMin, y_min: yMin, x_max: xMax, y_max: yMax },
    })
  }
  return out
}

/**
 * 10 §10.2.6 A 勘误：Ideogram V3 color_palette 严格要求 8 种预设名或整数 rgb 对象（传 #RRGGBB 字符串必报 422）
 */
export function parseFalIdeogramPalette(raw?: string): Record<string, unknown> | null {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  const upper = trimmed.toUpperCase()
  if (FAL_IDEOGRAM_PALETTE_PRESETS.has(upper)) {
    return { name: upper }
  }
  const tokens = trimmed.split(/[,;\s]+/).filter(Boolean)
  const members: Array<{ rgb: { r: number; g: number; b: number }; color_weight?: number }> = []
  for (const tok of tokens) {
    const [hexPart, weightPart] = tok.split(':')
    const hex = hexPart.trim().replace(/^#/, '')
    let r = -1
    let g = -1
    let b = -1
    if (/^[0-9a-f]{3}$/i.test(hex)) {
      r = parseInt(hex[0] + hex[0], 16)
      g = parseInt(hex[1] + hex[1], 16)
      b = parseInt(hex[2] + hex[2], 16)
    } else if (/^[0-9a-f]{6}$/i.test(hex)) {
      r = parseInt(hex.slice(0, 2), 16)
      g = parseInt(hex.slice(2, 4), 16)
      b = parseInt(hex.slice(4, 6), 16)
    }
    if (r >= 0) {
      const entry: { rgb: { r: number; g: number; b: number }; color_weight?: number } = {
        rgb: { r, g, b },
      }
      if (weightPart !== undefined) {
        const w = Number(weightPart)
        if (Number.isFinite(w) && w >= 0.05 && w <= 1) {
          entry.color_weight = w
        }
      }
      members.push(entry)
    }
  }
  return members.length > 0 ? { members } : null
}

export function parseFalExpandPadding(raw?: string): {
  expand_top?: number
  expand_right?: number
  expand_bottom?: number
  expand_left?: number
} | null {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  const clampPad = (v: number) => Math.max(0, Math.min(2048, Math.round(v)))
  const out: {
    expand_top?: number
    expand_right?: number
    expand_bottom?: number
    expand_left?: number
  } = {}
  if (/[a-z]=/i.test(trimmed)) {
    for (const part of trimmed.split(/[,;\s]+/)) {
      const m = /^(top|right|bottom|left)=(\d+)$/i.exec(part.trim())
      if (m) {
        const k = `expand_${m[1].toLowerCase()}` as keyof typeof out
        out[k] = clampPad(Number(m[2]))
      }
    }
  } else {
    const nums = trimmed
      .split(/[,;\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= 0)
    if (nums.length === 1) {
      out.expand_top = out.expand_right = out.expand_bottom = out.expand_left = clampPad(nums[0])
    } else if (nums.length === 4) {
      out.expand_top = clampPad(nums[0])
      out.expand_right = clampPad(nums[1])
      out.expand_bottom = clampPad(nums[2])
      out.expand_left = clampPad(nums[3])
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

/**
 * 10 §10.1.6 & §10.2：提取 fal.ai 响应中的核心工程元数据摘要
 */
export function extractFalMetadataSummary(raw: unknown): {
  seed: number | null
  inferenceSeconds: number | null
  nsfwFlags: boolean[]
  revisedPrompt: string | null
  styleId: string | null
  outputTokens: number | null
  layerCount: number
  textContainerCount: number
  hasVgl: boolean
  costUsd: number | null
} | null {
  if (!isPlainObject(raw)) return null
  const timings = isPlainObject(raw.timings) ? raw.timings : null
  const usage = isPlainObject(raw.usage) ? raw.usage : null
  const nsfwFlags = Array.isArray(raw.has_nsfw_concepts)
    ? raw.has_nsfw_concepts.filter((x): x is boolean => typeof x === 'boolean')
    : []
  const layerCount = Array.isArray(raw.layers)
    ? raw.layers.length
    : Array.isArray(raw.image_layers)
      ? raw.image_layers.length
      : 0
  const textContainerCount = Array.isArray(raw.text_containers) ? raw.text_containers.length : 0
  const revised =
    typeof raw.revised_prompt === 'string' && raw.revised_prompt.trim()
      ? raw.revised_prompt.trim()
      : typeof raw.actual_prompt === 'string' && raw.actual_prompt.trim()
        ? raw.actual_prompt.trim()
        : typeof raw.generated_text === 'string' && raw.generated_text.trim()
          ? raw.generated_text.trim()
          : typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim()
            : typeof raw.prompt === 'string' && raw.prompt.trim()
              ? raw.prompt.trim()
              : null
  return {
    seed: typeof raw.seed === 'number' ? raw.seed : null,
    inferenceSeconds: typeof timings?.inference === 'number' ? timings.inference : null,
    nsfwFlags,
    revisedPrompt: revised,
    styleId: typeof raw.style_id === 'string' && raw.style_id.trim() ? raw.style_id.trim() : null,
    outputTokens: typeof raw.output_tokens === 'number' ? raw.output_tokens : null,
    layerCount,
    textContainerCount,
    hasVgl: isPlainObject(raw.vgl) || isPlainObject(raw.structured_prompt),
    costUsd: typeof usage?.cost === 'number' ? usage.cost : null,
  }
}

export function shouldUpgradeFalToQueue(
  url: string,
  ctx: GenerateContext,
  hasQueueQueryParams: boolean,
): boolean {
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host !== 'fal.run' && host !== 'falrun.com') return false
  if (hasQueueQueryParams) return true
  const lower = ctx.model.toLowerCase()
  const res = String(ctx.params.resolution || '').toLowerCase()
  return (
    isNanoBanana3(ctx.model) ||
    /flux[-_.]?[23]/i.test(lower) ||
    /gpt-image-2/i.test(lower) ||
    /seedream\/v5/i.test(lower) ||
    /grok-imagine/i.test(lower) ||
    /qwen-image-3/i.test(lower) ||
    /wan\/v2\.7/i.test(lower) ||
    /kling\/v4/i.test(lower) ||
    /krea\/v3/i.test(lower) ||
    /ideogram\/v4\.[56]/i.test(lower) ||
    /minimax\/h3-image/i.test(lower) ||
    /microsoft\/mai-image-2\.7/i.test(lower) ||
    /luma\/agent\/uni-1/i.test(lower) ||
    /bria\/fibo-2/i.test(lower) ||
    res === '4k' ||
    res === '8k' ||
    ctx.params.thinkingLevel === 'high' ||
    (Number(ctx.params.n) || 1) > 1
  )
}

export interface FalRefSchema {
  mode:
    | 'image_url'
    | 'image_urls'
    | 'reference_image_urls'
    | 'structure_image_url'
    | 'images_data_url'
    | 'primary_plus_refs'
    | 'virtual_try_on'
  maxRefs: number
}

/**
 * 10 §10.2 & §10.3 #2：按 2026-12 fal.ai 实时 OpenAPI 精准确定参考图字段名与张数上限
 */
export function resolveFalRefSchema(resolvedPath: string): FalRefSchema {
  const p = resolvedPath.toLowerCase()
  if (/^google\/virtual-try-on$/i.test(p)) {
    return { mode: 'virtual_try_on', maxRefs: 2 }
  }
  if (/^ideogram\/v4\.[56]\/edit$/i.test(p)) {
    return { mode: 'primary_plus_refs', maxRefs: 5 }
  }
  if (/^luma\/agent\/uni-1\/v1\/(?:max\/)?edit$/i.test(p)) {
    return { mode: 'primary_plus_refs', maxRefs: 9 }
  }
  if (/^fal-ai\/hidream-o1-image(?:\/|$)/i.test(p)) {
    return { mode: 'reference_image_urls', maxRefs: 10 }
  }
  if (/^luma\/agent\/uni-1\/v1\/(?:text-to-image|max)$/i.test(p)) {
    return { mode: 'reference_image_urls', maxRefs: 9 }
  }
  if (/^fal-ai\/bria\/reimagine$/i.test(p)) {
    return { mode: 'structure_image_url', maxRefs: 1 }
  }
  if (/^fal-ai\/recraft\/v3\/create-style$/i.test(p)) {
    return { mode: 'images_data_url', maxRefs: 1 }
  }
  if (
    /flux\/(?:dev|lora)\/image-to-image|flux-lora\/image-to-image|flux-kontext\/dev|flux-kontext-lora|flux-pro\/v1\.1-ultra|flux-2-pro\/outpaint|ideogram\/v3\/(?:edit|remix|reframe|replace-background|layerize-text)|ideogram\/v4\/image-to-image|ideogram\/vector\/image-to-vector|recraft\/v3\/image-to-image|recraft\/(?:vectorize\/pro|remove-background|upscale\/crisp)|nano-banana-3\/(?:layer-decomposition|segment|dense-perception)|seedream\/v(?:5\.5|5\/(?:pro|flash))\/layerize|qwen-image-layered|qwen-image-edit\/(?:image-to-image|inpaint)|wan\/v2\.6\/text-to-image|bria\/(?:fibo\/generate|fibo-2\/generate|product-shot|rmbg-3|background\/remove|eraser|genfill)|baidu\/unlimited-svg/i.test(
      p,
    ) ||
    (/flux-pro\/kontext(?:\/max)?$/i.test(p) && !p.includes('/multi'))
  ) {
    return { mode: 'image_url', maxRefs: 1 }
  }
  if (/grok-imagine|alibaba\/qwen-image-3|kling\/v4\/long-image/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 3 }
  }
  if (/kontext.*\/multi|flux-2\/lora\/edit|bria\/fibo-2\/edit/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 4 }
  }
  if (/microsoft\/mai-image-2\.7/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 5 }
  }
  if (/^krea\/v3\//i.test(p)) {
    return { mode: 'image_urls', maxRefs: 8 }
  }
  if (/flux-2-pro\/edit/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 9 }
  }
  if (/nano[-_.]?banana|gemini-(?:25|3\.1)-flash-image/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 14 }
  }
  if (/gpt-image-2|minimax\/h3-image/i.test(p)) {
    return { mode: 'image_urls', maxRefs: 16 }
  }
  return { mode: 'image_urls', maxRefs: 10 }
}
