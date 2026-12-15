import { imageMimeFromBytes, imageMimeType } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { ApiError, blobToDataUrl, type RequestHooks } from '../http'
import type { ExtractedImage } from '../types'
import { createImageCollector, createRevisedPromptCollector } from './helpers'

function parseRecraftErrorBody(
  headers: Headers,
  rawText: string,
): { isJson: boolean; code: string; message: string; plain: string } {
  const ct = (headers.get('content-type') || '').toLowerCase()
  const trimmed = rawText.trim()
  const looksJson = ct.includes('application/json') || ct.includes('+json') || trimmed.startsWith('{')
  if (looksJson && trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const inner =
          parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error)
            ? (parsed.error as Record<string, unknown>)
            : parsed
        const code = typeof inner.code === 'string' ? inner.code.trim() : ''
        const message = typeof inner.message === 'string' ? inner.message.trim() : ''
        return { isJson: true, code, message, plain: trimmed }
      }
    } catch {
      // 12 §12.4.4：JSON 语法无法解析时服务端可能返回 text/plain，严禁抛出 JSON.parse 异常
    }
  }
  return { isJson: false, code: '', message: '', plain: trimmed }
}

/**
 * 12 §12.4.4：Recraft 专属 HTTP 错误诊断（严格区分 application/json 与 text/plain 混用响应）
 */
export function parseRecraftHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  _url: string,
): ApiError | null {
  const { isJson, code, message, plain } = parseRecraftErrorBody(headers, rawText)
  const lowerCode = code.toLowerCase()
  const detailText = message || plain
  const msgDetail = detailText ? `：${detailText.slice(0, 300)}` : ''

  if (status === 401) {
    return new ApiError(
      'auth',
      tr(
        `Recraft 鉴权失败（HTTP 401）：请核对 Authorization: Bearer <RECRAFT_API_TOKEN>（创建可用 Token 前账户须具备正数 API Units 余额；团队空间仅 Workspace admin 可管理 Token）${msgDetail}`,
        `Recraft authentication failed (HTTP 401): verify Authorization: Bearer <RECRAFT_API_TOKEN> (account must have positive API Units balance before minting tokens; only Workspace admin can manage tokens in team workspaces)${msgDetail}`,
      ),
      rawText.slice(0, 1200),
    )
  }

  if (status === 403) {
    return new ApiError(
      'auth',
      tr(
        `Recraft 权限拒绝（HTTP 403）：请检查 API Token 权限或所引用的 style_id 访问范围${msgDetail}`,
        `Recraft access forbidden (HTTP 403): check API token permissions or style_id visibility${msgDetail}`,
      ),
      rawText.slice(0, 1200),
    )
  }

  if (status === 400) {
    if (lowerCode === 'not_enough_credits') {
      return new ApiError(
        'api',
        tr(
          `Recraft API Units 余额不足（HTTP 400 · not_enough_credits）：$1 USD = 1,000 API units，新账号初始余额为 0，请前往 API Portal 充值后重试${msgDetail}`,
          `Insufficient Recraft API Units (HTTP 400 · not_enough_credits): $1 USD = 1,000 API units (new accounts start at 0). Top up in the API Portal before retrying${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    if (lowerCode === 'prompt_is_improper') {
      return new ApiError(
        'api',
        tr(
          `Recraft 触发内容安全审查拦截（HTTP 400 · prompt_is_improper）：安全审核由服务端强制执行，无法关闭，请调整提示词或参考图后重试${msgDetail}`,
          `Recraft content safety moderation blocked request (HTTP 400 · prompt_is_improper): safety checks are server-enforced and cannot be disabled${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    if (lowerCode === 'invalid_request_parameter') {
      return new ApiError(
        'configuration',
        tr(
          `Recraft 请求参数校验失败（HTTP 400 · invalid_request_parameter）：请核对模型与 style_id 绑定是否一致、WxH 像素尺寸是否命中档位表、矢量模型仅传 w:h 比例、image_format 仅支持 webp/png、以及蒙版是否严格为 0/255 二值图${msgDetail}`,
          `Recraft invalid request parameter (HTTP 400 · invalid_request_parameter): check model/style_id match, tier-exact WxH size table, w:h-only ratios for *_vector, webp/png image_format, and strict 0/255 binary masks${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    if (!isJson) {
      return new ApiError(
        'configuration',
        tr(
          `Recraft 请求体无法解析或格式错误（HTTP 400 · text/plain）${msgDetail}`,
          `Recraft malformed request body (HTTP 400 · text/plain)${msgDetail}`,
        ),
        rawText.slice(0, 2000),
      )
    }
    return new ApiError(
      'configuration',
      tr(
        `Recraft 请求被拒绝（HTTP 400${code ? ` · ${code}` : ''}）${msgDetail}`,
        `Recraft bad request (HTTP 400${code ? ` · ${code}` : ''})${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `Recraft 端点路径不存在（HTTP 404）：请检查路径与驼峰大小写（如 /v1/images/generations、imageToImage、replaceBackground、eraseRegion）${msgDetail}`,
        `Recraft endpoint not found (HTTP 404): verify endpoint path and camelCase spelling (e.g. /v1/images/generations, imageToImage, replaceBackground, eraseRegion)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status === 429) {
    return new ApiError(
      'api',
      tr(
        `Recraft 触发速率限制（HTTP 429 · ${code || 'rate_limit_exceeded'}）：限额为 100 张生成图像/分钟、5 请求/秒（跨账号全部 Token 共享，响应不带 Retry-After 头，请采用指数退避重试）${msgDetail}`,
        `Recraft rate limit exceeded (HTTP 429 · ${code || 'rate_limit_exceeded'}): limit is 100 generated images/min and 5 requests/sec across all account tokens (no Retry-After header; use exponential backoff)${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status >= 500) {
    const errIdMatch = /error_id\s*:\s*([A-Za-z0-9_-]+)/i.exec(plain)
    const errIdHint = errIdMatch ? ` · error_id=${errIdMatch[1]}` : ''
    return new ApiError(
      'api',
      tr(
        `Recraft 服务端临时故障（HTTP ${status}${errIdHint}），可采用指数退避安全重试${msgDetail}`,
        `Recraft transient server error (HTTP ${status}${errIdHint}); safe to retry with exponential backoff${msgDetail}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  return null
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, fromIndex = 0): number {
  const nLen = needle.length
  const hLen = haystack.length
  if (nLen === 0 || nLen > hLen) return -1
  outer: for (let i = fromIndex; i <= hLen - nLen; i++) {
    for (let j = 0; j < nLen; j++) {
      if (haystack[i + j] !== needle[j]) continue outer
    }
    return i
  }
  return -1
}

function extractMultipartBoundary(contentType: string): string | null {
  const match = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  return (match?.[1] || match?.[2] || '').trim() || null
}

function parsePartHeaders(headerText: string): {
  name: string
  contentId: string
  contentType: string
} {
  let name = ''
  let contentId = ''
  let contentType = ''
  for (const rawLine of headerText.split(/\r?\n/)) {
    const colon = rawLine.indexOf(':')
    if (colon < 0) continue
    const k = rawLine.slice(0, colon).trim().toLowerCase()
    const v = rawLine.slice(colon + 1).trim()
    if (k === 'content-disposition') {
      const nameMatch = /;\s*name\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(v)
      if (nameMatch) name = (nameMatch[1] ?? nameMatch[2] ?? '').trim()
    } else if (k === 'content-id') {
      contentId = v.replace(/^<|>$/g, '').trim()
    } else if (k === 'content-type') {
      contentType = v.split(';')[0].trim().toLowerCase()
    }
  }
  return { name, contentId, contentType }
}

/**
 * 12 §12.4.3：解析 Recraft `response_format: "multipart"` 低延迟原生二进制多段响应：
 * - `response` JSON part（不含 Content-ID，data[] 或 image 仅含 image_id）
 * - 随后每个图像二进制 part（name 与/或 Content-ID 为 <image_id>，Content-Type 为 image/webp、image/png 或 image/svg+xml）
 */
export async function parseRecraftMultipartResponse(
  resp: Response,
  contentType: string,
): Promise<unknown | undefined> {
  if (!contentType.toLowerCase().includes('multipart/')) return undefined

  const boundary = extractMultipartBoundary(contentType)
  const imageById = new Map<string, string>()
  const orderedImages: Array<{ id: string; dataUrl: string }> = []
  let metaJson: Record<string, unknown> | null = null

  if (boundary) {
    const encoder = new TextEncoder()
    const decoder = new TextDecoder('utf-8')
    const rawBytes = new Uint8Array(await resp.arrayBuffer())
    const delimiter = encoder.encode(`--${boundary}`)
    const headerEndCrlf = new Uint8Array([13, 10, 13, 10])
    const headerEndLf = new Uint8Array([10, 10])

    let pos = indexOfBytes(rawBytes, delimiter, 0)
    while (pos !== -1) {
      let partStart = pos + delimiter.length
      // 终结边界 `--boundary--`
      if (rawBytes[partStart] === 45 && rawBytes[partStart + 1] === 45) break
      if (rawBytes[partStart] === 13 && rawBytes[partStart + 1] === 10) partStart += 2
      else if (rawBytes[partStart] === 10) partStart += 1

      const nextDelim = indexOfBytes(rawBytes, delimiter, partStart)
      if (nextDelim === -1) break

      let partEnd = nextDelim
      if (partEnd >= 2 && rawBytes[partEnd - 2] === 13 && rawBytes[partEnd - 1] === 10) {
        partEnd -= 2
      } else if (partEnd >= 1 && rawBytes[partEnd - 1] === 10) {
        partEnd -= 1
      }

      const partSlice = rawBytes.subarray(partStart, partEnd)
      let sepIdx = indexOfBytes(partSlice, headerEndCrlf, 0)
      let sepLen = 4
      if (sepIdx === -1) {
        sepIdx = indexOfBytes(partSlice, headerEndLf, 0)
        sepLen = 2
      }
      if (sepIdx !== -1) {
        const headerStr = decoder.decode(partSlice.subarray(0, sepIdx))
        const bodyBytes = partSlice.subarray(sepIdx + sepLen)
        const { name, contentId, contentType: partMime } = parsePartHeaders(headerStr)
        const isResponseJson =
          name === 'response' ||
          (!contentId && partMime === 'application/json') ||
          (!contentId && !partMime.startsWith('image/') && bodyBytes[0] === 123)

        if (isResponseJson && !metaJson) {
          try {
            const parsed = JSON.parse(decoder.decode(bodyBytes))
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              metaJson = parsed as Record<string, unknown>
            }
          } catch {
            // ignore malformed meta part
          }
        } else if (bodyBytes.byteLength > 0) {
          const sniffedMime = imageMimeFromBytes(
            bodyBytes.subarray(0, 4096),
            partMime || 'image/webp',
          )
          const blob = new Blob([bodyBytes], { type: sniffedMime })
          const dataUrl = await blobToDataUrl(blob, sniffedMime)
          const idKey = contentId || name
          if (idKey) imageById.set(idKey, dataUrl)
          orderedImages.push({ id: idKey, dataUrl })
        }
      }

      pos = nextDelim
    }
  } else if (typeof resp.formData === 'function') {
    const form = await resp.formData()
    for (const [key, value] of form.entries()) {
      if (key === 'response') {
        const text = typeof value === 'string' ? value : await value.text()
        try {
          const parsed = JSON.parse(text)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            metaJson = parsed as Record<string, unknown>
          }
        } catch {
          // ignore
        }
      } else if (typeof value !== 'string') {
        const bytes = new Uint8Array(await value.slice(0, 4096).arrayBuffer())
        const mime = imageMimeFromBytes(bytes, value.type || 'image/webp')
        const dataUrl = await blobToDataUrl(value, mime)
        imageById.set(key, dataUrl)
        orderedImages.push({ id: key, dataUrl })
      }
    }
  }

  if (metaJson) {
    const merged: Record<string, unknown> = { ...metaJson }
    const consumed = new Set<string>()

    if (Array.isArray(merged.data)) {
      let fallbackIdx = 0
      merged.data = (merged.data as Record<string, unknown>[]).map((item) => {
        if (!item || typeof item !== 'object') return item
        const id = typeof item.image_id === 'string' ? item.image_id : ''
        const matched = id ? imageById.get(id) : undefined
        if (matched) {
          consumed.add(matched)
          return { ...item, url: matched }
        }
        if (typeof item.url === 'string' || typeof item.b64_json === 'string') return item
        while (fallbackIdx < orderedImages.length && consumed.has(orderedImages[fallbackIdx].dataUrl)) {
          fallbackIdx += 1
        }
        const nextImg = orderedImages[fallbackIdx++]
        if (nextImg) {
          consumed.add(nextImg.dataUrl)
          return { ...item, url: nextImg.dataUrl }
        }
        return item
      })
      for (const extra of orderedImages) {
        if (!consumed.has(extra.dataUrl)) {
          ;(merged.data as Record<string, unknown>[]).push({
            ...(extra.id ? { image_id: extra.id } : {}),
            url: extra.dataUrl,
          })
        }
      }
      return merged
    }

    if (merged.image && typeof merged.image === 'object' && !Array.isArray(merged.image)) {
      const imgObj = merged.image as Record<string, unknown>
      const id = typeof imgObj.image_id === 'string' ? imgObj.image_id : ''
      const matched = (id ? imageById.get(id) : undefined) || orderedImages[0]?.dataUrl
      if (matched) {
        merged.image = { ...imgObj, url: matched }
      }
      return merged
    }

    if (orderedImages.length > 0) {
      merged.data = orderedImages.map((img) => ({
        ...(img.id ? { image_id: img.id } : {}),
        url: img.dataUrl,
      }))
    }
    return merged
  }

  return {
    data: orderedImages.map((img) => ({
      ...(img.id ? { image_id: img.id } : {}),
      url: img.dataUrl,
    })),
  }
}

/**
 * 12 §12.4.1 & §12.4.2：同时支持批量 `GenerateImageResponse`（`data[]`）与单图 `ProcessImageResponse`（`image`）
 * 注意：Recraft 光栅输出默认格式为无损 WebP，矢量模型为 SVG。
 */
export function extractRecraftImages(raw: unknown, outputFormat?: string): ExtractedImage[] {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return []
  const { images, push } = createImageCollector()
  const defaultMime = imageMimeType(outputFormat || 'webp')

  const pushImageEntry = (item: unknown) => {
    if (!item || typeof item !== 'object') return
    const o = item as Record<string, unknown>
    if (typeof o.b64_json === 'string' && o.b64_json.trim()) {
      const b64 = o.b64_json.trim()
      if (b64.startsWith('data:')) {
        push(b64, true)
      } else {
        const mime = imageMimeType(
          String(o.media_type || o.mime_type || o.output_format || outputFormat || defaultMime),
        )
        push(`data:${mime};base64,${b64}`, true)
      }
      return
    }
    if (typeof o.url === 'string' && o.url.trim()) {
      push(o.url)
    }
  }

  if (Array.isArray(r.data)) {
    for (const item of r.data) pushImageEntry(item)
    if (images.length) return images
  }
  if (r.image && typeof r.image === 'object' && !Array.isArray(r.image)) {
    pushImageEntry(r.image)
  }
  return images
}

export function extractRecraftRevisedPrompt(raw: unknown): string | null {
  const r = raw as Record<string, unknown> | null | undefined
  if (!r || typeof r !== 'object') return null
  const { push, done } = createRevisedPromptCollector()
  if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
  if (Array.isArray(r.data)) {
    for (const item of r.data as Record<string, unknown>[]) {
      if (typeof item?.revised_prompt === 'string') push(item.revised_prompt)
    }
  }
  if (r.image && typeof r.image === 'object' && !Array.isArray(r.image)) {
    const img = r.image as Record<string, unknown>
    if (typeof img.revised_prompt === 'string') push(img.revised_prompt)
  }
  return done()
}

export const recraftHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) => parseRecraftHttpError(status, headers, rawText, url),
  parseResponse: parseRecraftMultipartResponse,
  extractImages: extractRecraftImages,
  extractRevisedPrompt: extractRecraftRevisedPrompt,
}
