const MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  gif: 'image/gif',
  bmp: 'image/bmp',
}

export function imageMimeType(format = ''): string {
  const value = String(format).toLowerCase().split(';')[0].trim()
  return /^image\/[a-z0-9.+-]+$/i.test(value) ? value : MIME_TYPES[value] || 'image/png'
}

export function imageExtension(mime = ''): string {
  const type = String(mime).toLowerCase().split(';')[0].trim()
  const found = Object.entries(MIME_TYPES).find(([ext, val]) => ext !== 'jpeg' && val === type)
  if (found) return found[0]
  return /^image\/[a-z0-9]+$/.test(type) ? type.slice(6) : 'png'
}

export function imageMimeFromBytes(bytes: Uint8Array, fallback = 'image/png'): string {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  const head = String.fromCharCode(...bytes.slice(0, 4096))
  if (/^GIF8[79]a/.test(head)) return 'image/gif'
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp'
  if (/<svg(?:\s|>)/i.test(head)) return 'image/svg+xml'
  return fallback
}

export async function readImageDimensions(
  blob: Blob | null | undefined,
): Promise<{ width: number; height: number } | null> {
  if (!blob) return null
  // 快速字节头直读（对 4K/8K PNG 与 GIF 无需整图解码，0.01ms 秒取宽高，且兼容无 DOM 环境）
  try {
    const headBuf = await blob.slice(0, 32).arrayBuffer()
    const bytes = new Uint8Array(headBuf)
    const view = new DataView(headBuf)
    if (
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const width = view.getUint32(16, false)
      const height = view.getUint32(20, false)
      if (width > 0 && height > 0) return { width, height }
    }
    if (
      bytes.length >= 10 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      const width = view.getUint16(6, true)
      const height = view.getUint16(8, true)
      if (width > 0 && height > 0) return { width, height }
    }
  } catch {
    // Fallback to DOM decoders
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      const res = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return res
    } catch {
      // Fallback to HTMLImageElement for SVG/unsupported formats
    }
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined') return null
  const url = URL.createObjectURL(blob)
  try {
    return await new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
      img.onerror = () => resolve(null)
      img.src = url
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * 为静态大图生成轻量 WebP/JPEG 缩略图，避免素材库与历史流重复解码 4K 原图。
 * GIF / SVG 保持原样返回，不破坏动图与矢量图。
 */
export async function createThumbnailBlob(blob: Blob, maxEdge = 420): Promise<Blob | null> {
  if (
    !blob ||
    blob.type === 'image/gif' ||
    blob.type === 'image/svg+xml' ||
    blob.size < 45 * 1024 ||
    typeof document === 'undefined'
  ) {
    return null
  }
  try {
    let drawable: ImageBitmap | HTMLImageElement
    let width = 0
    let height = 0
    let revokeUrl: string | null = null

    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob)
      drawable = bmp
      width = bmp.width
      height = bmp.height
    } else {
      revokeUrl = URL.createObjectURL(blob)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = reject
        el.src = revokeUrl!
      })
      drawable = img
      width = img.naturalWidth
      height = img.naturalHeight
    }

    try {
      if (!(width > 0 && height > 0)) return null
      const scale = Math.min(1, maxEdge / Math.max(width, height))
      const tw = Math.max(1, Math.round(width * scale))
      const th = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = tw
      canvas.height = th
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(drawable, 0, 0, tw, th)
      return await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((out) => resolve(out), 'image/webp', 0.82)
      })
    } finally {
      if ('close' in drawable && typeof drawable.close === 'function') drawable.close()
      if (revokeUrl) URL.revokeObjectURL(revokeUrl)
    }
  } catch {
    return null
  }
}

export async function computeBlobSha256(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }
  // 兜底非安全上下文下的确定性双指纹（FNV-1a 64-bit 模拟 + 字节长度）
  const bytes = new Uint8Array(buffer)
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i]
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= bytes[i] ^ (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `fnv_${bytes.length}_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(1)} ${units[i]}`
}
