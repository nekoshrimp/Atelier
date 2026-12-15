import {
  getDB,
  newId,
  STORE_ASSETS,
  STORE_ASSET_BLOBS,
  STORE_ASSET_THUMBS,
} from './db'
import {
  computeBlobSha256,
  createThumbnailBlob,
  readImageDimensions,
} from './imageMeta'
import type { AssetMeta, AssetSource, AssetWithBlob, StorageUsage } from '@/types/studio'

export interface PutAssetInput {
  blob: Blob
  sessionId: string
  mime?: string
  width?: number | null
  height?: number | null
  sha256?: string | null
  source?: AssetSource
  id?: string | null
  favorite?: boolean
  createdAt?: number | null
  sortOrder?: number
}

export function sortAssetMetas(records: AssetMeta[]): AssetMeta[] {
  return records.slice().sort((a, b) => {
    const oa = typeof a.sortOrder === 'number' ? a.sortOrder : null
    const ob = typeof b.sortOrder === 'number' ? b.sortOrder : null
    if (oa !== null && ob !== null && oa !== ob) return oa - ob
    if (oa !== null && ob === null) return -1
    if (oa === null && ob !== null) return 1
    return (b.createdAt || 0) - (a.createdAt || 0)
  })
}

/**
 * 将某个筛选视图（如「参考图」「成品」「收藏」「全部」）内拖拽后的顺序，
 * 按原槽位保序合并回当前会话的完整素材队列，并重新编排紧凑的 sortOrder。
 */
export function mergeReorderedSessionAssets(
  sessionAssets: AssetMeta[],
  reorderedVisibleIds: string[],
): AssetMeta[] {
  const sorted = sortAssetMetas(sessionAssets)
  const uniqueVisibleIds = [...new Set(reorderedVisibleIds)]
  const byId = new Map(sorted.map((a) => [a.id, a]))
  const orderedVisible = uniqueVisibleIds
    .map((id) => byId.get(id))
    .filter((a): a is AssetMeta => !!a)
  if (orderedVisible.length <= 1) return sorted

  const visibleSet = new Set(orderedVisible.map((a) => a.id))
  let cursor = 0
  const merged = sorted.map((item) =>
    visibleSet.has(item.id) ? orderedVisible[cursor++]! : item,
  )
  return merged.map((item, idx) => ({ ...item, sortOrder: idx }))
}

export async function putAsset(input: PutAssetInput): Promise<AssetWithBlob> {
  let width = input.width ?? null
  let height = input.height ?? null
  if (!(width && height && width > 0 && height > 0)) {
    const dims = await readImageDimensions(input.blob)
    if (dims) {
      width = dims.width
      height = dims.height
    }
  }
  const sha256 = input.sha256 || (await computeBlobSha256(input.blob).catch(() => null))
  const db = await getDB()
  const thumb = await createThumbnailBlob(input.blob)
  const stores = thumb
    ? [STORE_ASSETS, STORE_ASSET_BLOBS, STORE_ASSET_THUMBS]
    : [STORE_ASSETS, STORE_ASSET_BLOBS]
  const tx = db.transaction(stores, 'readwrite')

  let resolvedSortOrder = input.sortOrder
  if (resolvedSortOrder === undefined && input.source !== 'markup') {
    const existing = (await tx
      .objectStore(STORE_ASSETS)
      .index('sessionId')
      .getAll(input.sessionId)) as AssetMeta[]
    let minOrder: number | null = null
    for (const item of existing) {
      if (item.source === 'markup') continue
      if (typeof item.sortOrder === 'number') {
        minOrder = minOrder === null ? item.sortOrder : Math.min(minOrder, item.sortOrder)
      }
    }
    if (minOrder !== null) {
      resolvedSortOrder = minOrder - 1
    }
  }

  const metadata: AssetMeta = {
    id: input.id || newId('asset'),
    sessionId: input.sessionId,
    mime: input.mime || input.blob.type || 'image/png',
    width,
    height,
    size: input.blob.size,
    sha256,
    createdAt: input.createdAt ?? Date.now(),
    source: input.source || 'generated',
    favorite: !!input.favorite,
    ...(typeof resolvedSortOrder === 'number' ? { sortOrder: resolvedSortOrder } : {}),
  }
  await Promise.all([
    tx.objectStore(STORE_ASSETS).put(metadata),
    tx.objectStore(STORE_ASSET_BLOBS).put({ id: metadata.id, blob: input.blob }),
    ...(thumb ? [tx.objectStore(STORE_ASSET_THUMBS).put({ id: metadata.id, blob: thumb })] : []),
  ])
  await tx.done
  return { ...metadata, blob: input.blob }
}

export async function getAsset(id: string): Promise<AssetWithBlob | undefined> {
  const db = await getDB()
  const tx = db.transaction([STORE_ASSETS, STORE_ASSET_BLOBS], 'readonly')
  const [meta, blobRec] = await Promise.all([
    tx.objectStore(STORE_ASSETS).get(id),
    tx.objectStore(STORE_ASSET_BLOBS).get(id),
  ])
  await tx.done
  if (!meta) return undefined
  return {
    ...(meta as AssetMeta),
    blob: (blobRec as { blob?: Blob } | undefined)?.blob || null,
  }
}

export async function getAssets(ids: string[]): Promise<AssetWithBlob[]> {
  if (!ids.length) return []
  const db = await getDB()
  const tx = db.transaction([STORE_ASSETS, STORE_ASSET_BLOBS], 'readonly')
  const rows = await Promise.all(
    ids.map(async (id) => {
      const [meta, blobRec] = await Promise.all([
        tx.objectStore(STORE_ASSETS).get(id),
        tx.objectStore(STORE_ASSET_BLOBS).get(id),
      ])
      if (!meta) return null
      return {
        ...(meta as AssetMeta),
        blob: (blobRec as { blob?: Blob } | undefined)?.blob || null,
      } satisfies AssetWithBlob
    }),
  )
  await tx.done
  return rows.filter((x): x is AssetWithBlob => x !== null)
}

export async function listAssets(): Promise<AssetMeta[]> {
  const db = await getDB()
  const all = (await db.getAllFromIndex(STORE_ASSETS, 'createdAt')) as AssetMeta[]
  return sortAssetMetas(all)
}

export async function getAssetBlob(id: string): Promise<Blob | null> {
  const db = await getDB()
  const rec = (await db.get(STORE_ASSET_BLOBS, id)) as { blob?: Blob } | undefined
  return rec?.blob || null
}

/**
 * 获取或按需计算并缓存素材的 SHA-256 内容指纹，用于严格拦截重复参考图与重复上传。
 */
export async function ensureAssetSha256(id: string): Promise<string | null> {
  const db = await getDB()
  const meta = (await db.get(STORE_ASSETS, id)) as AssetMeta | undefined
  if (meta?.sha256) return meta.sha256
  const blob = await getAssetBlob(id)
  if (!blob) return null
  const sha256 = await computeBlobSha256(blob).catch(() => null)
  if (sha256 && meta) {
    try {
      await db.put(STORE_ASSETS, { ...meta, sha256 })
    } catch {
      // non-fatal cache update
    }
  }
  return sha256
}

/**
 * 优先取缩略图缓存；无缓存时按需从原图生成并落库。
 */
export async function getAssetThumbOrBlob(id: string): Promise<Blob | null> {
  const db = await getDB()
  const cached = (await db.get(STORE_ASSET_THUMBS, id)) as { blob?: Blob } | undefined
  if (cached?.blob) return cached.blob

  const original = await getAssetBlob(id)
  if (!original) return null
  const thumb = await createThumbnailBlob(original)
  if (thumb) {
    try {
      await db.put(STORE_ASSET_THUMBS, { id, blob: thumb })
    } catch {
      // Cache write failure is non-fatal
    }
    return thumb
  }
  return original
}

export async function toggleAssetFavorite(id: string): Promise<AssetMeta | null> {
  const db = await getDB()
  const row = (await db.get(STORE_ASSETS, id)) as AssetMeta | undefined
  if (!row) return null
  const updated: AssetMeta = { ...row, favorite: !row.favorite }
  await db.put(STORE_ASSETS, updated)
  return updated
}

export async function updateAssetMeta(
  id: string,
  patch: Partial<Pick<AssetMeta, 'hiddenFromLibrary' | 'favorite' | 'createdAt' | 'sortOrder'>>,
): Promise<AssetMeta | null> {
  const db = await getDB()
  const row = (await db.get(STORE_ASSETS, id)) as AssetMeta | undefined
  if (!row) return null
  const updated: AssetMeta = { ...row, ...patch }
  await db.put(STORE_ASSETS, updated)
  return updated
}

export async function saveSessionAssetOrder(
  sessionId: string,
  reorderedVisibleIds: string[],
): Promise<AssetMeta[]> {
  if (!sessionId || reorderedVisibleIds.length <= 1) return []
  const db = await getDB()
  const tx = db.transaction(STORE_ASSETS, 'readwrite')
  const store = tx.objectStore(STORE_ASSETS)
  const existing = (await store.index('sessionId').getAll(sessionId)) as AssetMeta[]
  const nonMarkup = existing.filter((a) => a.source !== 'markup')
  const merged = mergeReorderedSessionAssets(nonMarkup, reorderedVisibleIds)
  const prevOrderById = new Map(nonMarkup.map((a) => [a.id, a.sortOrder]))

  for (const item of merged) {
    if (prevOrderById.get(item.id) !== item.sortOrder) {
      await store.put(item)
    }
  }
  await tx.done
  return merged
}

export async function deleteAssets(ids: string[]): Promise<void> {
  if (!ids.length) return
  const db = await getDB()
  const tx = db.transaction([STORE_ASSETS, STORE_ASSET_BLOBS, STORE_ASSET_THUMBS], 'readwrite')
  await Promise.all(
    ids.flatMap((id) => [
      tx.objectStore(STORE_ASSETS).delete(id),
      tx.objectStore(STORE_ASSET_BLOBS).delete(id),
      tx.objectStore(STORE_ASSET_THUMBS).delete(id),
    ]),
  )
  await tx.done
}

export async function clearAllAssets(): Promise<void> {
  const db = await getDB()
  const tx = db.transaction([STORE_ASSETS, STORE_ASSET_BLOBS, STORE_ASSET_THUMBS], 'readwrite')
  await Promise.all([
    tx.objectStore(STORE_ASSETS).clear(),
    tx.objectStore(STORE_ASSET_BLOBS).clear(),
    tx.objectStore(STORE_ASSET_THUMBS).clear(),
  ])
  await tx.done
}

export async function computeStorageUsage(): Promise<StorageUsage> {
  const db = await getDB()
  let businessBytes = 0
  let assetCount = 0
  let cursor = await db.transaction(STORE_ASSETS).store.openCursor()
  while (cursor) {
    assetCount += 1
    businessBytes += (cursor.value as AssetMeta).size || 0
    cursor = await cursor.continue()
  }
  const estimate =
    typeof navigator !== 'undefined' && navigator.storage?.estimate
      ? await navigator.storage.estimate().catch(() => null)
      : null
  const persisted =
    typeof navigator !== 'undefined' && navigator.storage?.persisted
      ? await navigator.storage.persisted().catch(() => null)
      : null
  return {
    businessBytes,
    assetCount,
    browserUsage: estimate?.usage ?? null,
    browserQuota: estimate?.quota ?? null,
    persisted,
  }
}
