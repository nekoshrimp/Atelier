import { getAssetBlob, getAssetThumbOrBlob } from '@/storage/assets'

const thumbUrls = new Map<string, string>()
const fullUrls = new Map<string, string>()
const inflightThumb = new Map<string, Promise<string | null>>()
const inflightFull = new Map<string, Promise<string | null>>()

/**
 * 同步读取内存已缓存的 ObjectURL，命中时可实现 0ms 无闪烁切帧（尤其用于右侧循环播放对比）。
 */
export function peekAssetObjectUrl(
  assetId: string,
  variant: 'thumb' | 'full' = 'thumb',
): string | null {
  if (!assetId) return null
  const cache = variant === 'thumb' ? thumbUrls : fullUrls
  return cache.get(assetId) || (variant === 'thumb' ? fullUrls.get(assetId) || null : null)
}

export async function getAssetObjectUrl(
  assetId: string,
  variant: 'thumb' | 'full' = 'thumb',
): Promise<string | null> {
  if (!assetId) return null
  const cache = variant === 'thumb' ? thumbUrls : fullUrls
  const existing = cache.get(assetId)
  if (existing) return existing

  const inflight = variant === 'thumb' ? inflightThumb : inflightFull
  const pending = inflight.get(assetId)
  if (pending) return pending

  const promise = (async () => {
    const blob =
      variant === 'thumb' ? await getAssetThumbOrBlob(assetId) : await getAssetBlob(assetId)
    if (!blob) return null
    const url = URL.createObjectURL(blob)
    cache.set(assetId, url)
    return url
  })()

  inflight.set(assetId, promise)
  try {
    return await promise
  } finally {
    inflight.delete(assetId)
  }
}

export function preloadAssetObjectUrls(
  assetIds: string[],
  variant: 'thumb' | 'full' = 'full',
): void {
  for (const id of assetIds) {
    if (!id) continue
    if (!peekAssetObjectUrl(id, variant)) {
      void getAssetObjectUrl(id, variant)
    }
  }
}

export function dropAssetObjectUrl(assetId: string, variant: 'thumb' | 'full' = 'thumb'): void {
  const cache = variant === 'thumb' ? thumbUrls : fullUrls
  const existing = cache.get(assetId)
  if (existing) {
    URL.revokeObjectURL(existing)
    cache.delete(assetId)
  }
}

export function revokeAssetUrls(assetIds: string[]): void {
  for (const id of assetIds) {
    const t = thumbUrls.get(id)
    if (t) {
      URL.revokeObjectURL(t)
      thumbUrls.delete(id)
    }
    const f = fullUrls.get(id)
    if (f) {
      URL.revokeObjectURL(f)
      fullUrls.delete(id)
    }
  }
}

export function revokeAllAssetUrls(): void {
  for (const url of thumbUrls.values()) URL.revokeObjectURL(url)
  for (const url of fullUrls.values()) URL.revokeObjectURL(url)
  thumbUrls.clear()
  fullUrls.clear()
}
