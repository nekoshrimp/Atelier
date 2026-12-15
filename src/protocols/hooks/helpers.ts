import { imageMimeType } from '@/storage/imageMeta'
import type { ExtractedImage } from '../types'
import type { SseProgressEvent } from '../http'

export function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 32768) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 32768)))
  }
  return btoa(parts.join(''))
}

export function extractSsePartialImage(evt: Record<string, unknown>): ExtractedImage | undefined {
  if (typeof evt.partial_image_b64 === 'string' && evt.partial_image_b64) {
    const mime = imageMimeType(String(evt.output_format || 'png'))
    return { kind: 'dataUrl', value: `data:${mime};base64,${evt.partial_image_b64}` }
  }
  if (typeof evt.b64_json === 'string' && evt.b64_json) {
    const mime = imageMimeType(
      String(evt.media_type || evt.mime_type || evt.output_format || 'png'),
    )
    return { kind: 'dataUrl', value: `data:${mime};base64,${evt.b64_json}` }
  }
  if (typeof evt.url === 'string' && evt.url.trim()) {
    const value = evt.url.trim()
    return { kind: value.startsWith('data:') ? 'dataUrl' : 'url', value }
  }
  return undefined
}

export function notifySseEvent(
  onSseEvent: ((evt: SseProgressEvent) => void) | undefined,
  evtType: string,
  evt: Record<string, unknown>,
  partialImage?: ExtractedImage,
): void {
  if (!onSseEvent) return
  try {
    onSseEvent({ type: evtType, data: evt, ...(partialImage ? { partialImage } : {}) })
  } catch {
    // ignore user progress callback errors so streaming generation never aborts
  }
}

export function hasRequestHeader(
  headers: Record<string, string> | undefined,
  targetKey: string,
): boolean {
  if (!headers) return false
  const lower = targetKey.toLowerCase()
  return Object.keys(headers).some((k) => k.toLowerCase() === lower)
}

export function getRequestHeaderValue(
  headers: Record<string, string> | undefined,
  targetKey: string,
): string {
  if (!headers) return ''
  const lower = targetKey.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return String(v || '')
  }
  return ''
}

export interface ParsedFalDetailEntry {
  field: string
  msg: string
  type: string
  categories: string[]
}

export function parseFalDetailEntries(detail: unknown): ParsedFalDetailEntry[] {
  if (!Array.isArray(detail)) return []
  const entries: ParsedFalDetailEntry[] = []
  for (const item of detail) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const obj = item as Record<string, unknown>
    // 10 §10.1.7：FastAPI/Pydantic 规范下 loc[0] 固定为请求位置 "body"，loc[1] 才是具体字段名
    let field = ''
    if (Array.isArray(obj.loc) && obj.loc.length > 0) {
      const locParts = obj.loc.map((x) => String(x))
      field =
        locParts[0] === 'body' && locParts.length > 1
          ? locParts.slice(1).join('.')
          : locParts.join('.')
    } else if (typeof obj.loc === 'string') {
      field = obj.loc
    }
    const msg =
      typeof obj.msg === 'string'
        ? obj.msg.trim()
        : typeof obj.message === 'string'
          ? obj.message.trim()
          : ''
    const type = typeof obj.type === 'string' ? obj.type.trim() : ''
    const categories = Array.isArray(obj.categories)
      ? obj.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : []
    entries.push({ field, msg, type, categories })
  }
  return entries
}

export function formatFastApiDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail.trim()
  if (Array.isArray(detail)) {
    const parts: string[] = []
    for (const item of detail) {
      if (typeof item === 'string' && item.trim()) {
        parts.push(item.trim())
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        const obj = item as Record<string, unknown>
        const loc = Array.isArray(obj.loc)
          ? obj.loc.map((x) => String(x)).join('.')
          : typeof obj.loc === 'string'
            ? obj.loc
            : ''
        const msg =
          typeof obj.msg === 'string'
            ? obj.msg
            : typeof obj.message === 'string'
              ? obj.message
              : ''
        if (loc && msg) parts.push(`${loc}: ${msg}`)
        else if (msg) parts.push(msg)
      }
    }
    return parts.join('; ')
  }
  return ''
}

export interface StandardErrorEnvelope {
  type: string
  code: string
  errorType: string
  param: string
  status: string
  title: string
  message: string
  moderationStage: string
  moderationCategories: string[]
  falDetailEntries: ParsedFalDetailEntry[]
  falConcurrencyLimit: number | null
  falConcurrencyAccountWide: boolean | null
  limitSource: string
  reason: string
  scope: string
  limitUsd: number | null
  spendUsd: number | null
  resetsAt: string
}

export function parseStandardErrorEnvelope(rawText: string): StandardErrorEnvelope | null {
  const parsed = tryParseJsonObject(rawText)
  const fastApiDetail = parsed ? formatFastApiDetail(parsed.detail) : ''
  const falDetailEntries = parsed ? parseFalDetailEntries(parsed.detail) : []
  const errObj =
    parsed && typeof parsed.error === 'object' && parsed.error && !Array.isArray(parsed.error)
      ? (parsed.error as Record<string, unknown>)
      : parsed &&
          (typeof parsed.code === 'string' ||
            typeof parsed.message === 'string' ||
            typeof parsed.error === 'string' ||
            typeof parsed.error_type === 'string' ||
            typeof parsed.type === 'string' ||
            fastApiDetail.length > 0)
        ? parsed
        : null
  if (!errObj) return null
  const details =
    errObj.moderation_details &&
    typeof errObj.moderation_details === 'object' &&
    !Array.isArray(errObj.moderation_details)
      ? (errObj.moderation_details as Record<string, unknown>)
      : null
  const meta =
    errObj.metadata && typeof errObj.metadata === 'object' && !Array.isArray(errObj.metadata)
      ? (errObj.metadata as Record<string, unknown>)
      : null
  const dataObj =
    errObj.data && typeof errObj.data === 'object' && !Array.isArray(errObj.data)
      ? (errObj.data as Record<string, unknown>)
      : null
  const cats = Array.isArray(details?.categories)
    ? details.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : []
  const detailCats = [...new Set(falDetailEntries.flatMap((e) => e.categories))]
  return {
    type: typeof errObj.type === 'string' ? errObj.type : '',
    code: typeof errObj.code === 'string' ? errObj.code : '',
    errorType: typeof errObj.error_type === 'string' ? errObj.error_type : '',
    param: typeof errObj.param === 'string' ? errObj.param : '',
    status: typeof errObj.status === 'string' ? errObj.status : '',
    title: typeof errObj.title === 'string' ? errObj.title : '',
    message:
      typeof errObj.message === 'string'
        ? errObj.message
        : typeof errObj.error === 'string'
          ? errObj.error
          : fastApiDetail,
    moderationStage: typeof details?.moderation_stage === 'string' ? details.moderation_stage : '',
    moderationCategories: cats.length > 0 ? cats : detailCats,
    falDetailEntries,
    falConcurrencyLimit: typeof dataObj?.limit === 'number' ? dataObj.limit : null,
    falConcurrencyAccountWide: typeof dataObj?.notify === 'boolean' ? dataObj.notify : null,
    limitSource: typeof meta?.limit_source === 'string' ? meta.limit_source : '',
    reason: typeof meta?.reason === 'string' ? meta.reason : '',
    scope: typeof meta?.scope === 'string' ? meta.scope : '',
    limitUsd: typeof meta?.limit_usd === 'number' ? meta.limit_usd : null,
    spendUsd: typeof meta?.spend_usd === 'number' ? meta.spend_usd : null,
    resetsAt: typeof meta?.resets_at === 'string' ? meta.resets_at : '',
  }
}

export function createImageCollector() {
  const images: ExtractedImage[] = []
  const seen = new Set<string>()
  const push = (value: unknown, forceData = false) => {
    if (typeof value !== 'string' || !value.trim()) return
    const v = value.trim()
    if (seen.has(v)) return
    seen.add(v)
    const isData = forceData || v.startsWith('data:')
    images.push({ kind: isData ? 'dataUrl' : 'url', value: v })
  }
  return { images, push }
}

export function extractDataArrayImages(
  r: Record<string, unknown>,
  outputFormat?: string,
  filterXaiModeration = false,
): ExtractedImage[] {
  const { images, push } = createImageCollector()
  if (!Array.isArray(r.data)) return images
  for (const item of r.data as Record<string, unknown>[]) {
    if (filterXaiModeration && item?.respect_moderation === false) continue
    if (typeof item?.b64_json === 'string' && item.b64_json.trim()) {
      const b64 = item.b64_json.trim()
      if (b64.startsWith('data:')) {
        push(b64, true)
      } else {
        const mime = imageMimeType(
          String(
            item.media_type ||
              item.mime_type ||
              item.output_format ||
              r.output_format ||
              outputFormat ||
              'png',
          ),
        )
        push(`data:${mime};base64,${b64}`, true)
      }
    } else if (typeof item?.url === 'string') {
      push(item.url)
    } else if (typeof item?.image === 'string') {
      push(item.image)
    }
  }
  return images
}

export function createRevisedPromptCollector() {
  const found: string[] = []
  const seen = new Set<string>()
  const push = (val: unknown) => {
    if (typeof val !== 'string') return
    const clean = val.trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    found.push(clean)
  }
  const done = () => (found.length > 0 ? found.join('\n\n') : null)
  return { push, done }
}
