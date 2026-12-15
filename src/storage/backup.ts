import JSZip from 'jszip'
import { tr } from '@/lib/i18n'
import {
  getDB,
  STORE_ASSETS,
  STORE_ASSET_BLOBS,
  STORE_ASSET_THUMBS,
  STORE_GENERATIONS,
  STORE_LAYERS,
  STORE_SESSIONS,
} from './db'
import { getAssetBlob, listAssets } from './assets'
import { listLayers } from './layers'
import { listGenerations } from './generations'
import { listSessions } from './sessions'
import { loadProviders, normalizeProvider, saveProviders, stripProviderKey } from './providers'
import { computeBlobSha256, createThumbnailBlob, imageExtension } from './imageMeta'
import type {
  AssetMeta,
  GenerationRecord,
  LayerRecord,
  ProviderConfig,
  SessionRecord,
} from '@/types/studio'

export const BACKUP_SCHEMA_VERSION = 1

export interface BackupManifest {
  app: 'atelier'
  kind: 'library'
  schemaVersion: number
  exportedAt: number
  sessions: SessionRecord[]
  layers: LayerRecord[]
  runs: GenerationRecord[]
  assets: (AssetMeta & { file: string })[]
  providers: ProviderConfig[]
}

/**
 * 导出整库 ZIP（自动剥离全部 API Key，完整保留会话、分层、生成记录与无损原图）。
 */
export async function exportLibraryZip(): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip()
  const [assets, layers, runs, sessions] = await Promise.all([
    listAssets(),
    listLayers(),
    listGenerations(),
    listSessions(),
  ])
  const providers = loadProviders().map(stripProviderKey)

  const assetsFolder = zip.folder('assets')!
  const manifestAssets: (AssetMeta & { file: string })[] = []
  for (const a of assets) {
    const ext = imageExtension(a.mime)
    const filename = `${a.id}.${ext}`
    const blob = await getAssetBlob(a.id)
    if (!blob) continue
    assetsFolder.file(filename, await blob.arrayBuffer())
    manifestAssets.push({
      ...a,
      file: `assets/${filename}`,
    })
  }

  const manifest: BackupManifest = {
    app: 'atelier',
    kind: 'library',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    sessions,
    layers,
    runs,
    assets: manifestAssets,
    providers,
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2))

  const now = new Date()
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const blob = await zip.generateAsync({ type: 'blob' })
  return { blob, filename: `AtelierBackup_${dateStr}.zip` }
}

/**
 * 导入整库 ZIP（绝不覆盖本机已有 API Key，自动补齐缩略图与 SHA-256 指纹）。
 */
export async function importLibraryZip(
  file: Blob,
  onProgress?: (p: { phase: 'read' | 'write'; done: number; total: number }) => void,
): Promise<{ assetCount: number; layerCount: number; runCount: number; sessionCount: number }> {
  onProgress?.({ phase: 'read', done: 0, total: 0 })
  const zip = await JSZip.loadAsync(file).catch(() => null)
  if (!zip) throw new Error(tr('文件不是有效的 ZIP 压缩包', 'File is not a valid ZIP archive'))
  const manifestFile = zip.file('manifest.json')
  if (!manifestFile)
    throw new Error(tr('备份包缺少 manifest.json', 'Backup archive is missing manifest.json'))

  const manifest = JSON.parse(await manifestFile.async('string')) as Partial<BackupManifest>
  if (manifest.kind !== 'library')
    throw new Error(
      tr('备份类型不是 Atelier 整库备份', 'Archive is not an Atelier full library backup'),
    )

  const sessions: SessionRecord[] = Array.isArray(manifest.sessions)
    ? manifest.sessions.map((s) => ({
        ...s,
        compareItems: Array.isArray(s.compareItems) ? s.compareItems : [],
      }))
    : []
  const layers: LayerRecord[] = Array.isArray(manifest.layers) ? manifest.layers : []
  const runs: GenerationRecord[] = (Array.isArray(manifest.runs) ? manifest.runs : []).map((r) =>
    r.status === 'pending'
      ? {
          ...r,
          status: 'failed' as const,
          error: tr('导入时中止的未完成任务', 'Incomplete task aborted on import'),
        }
      : r,
  )
  const rawAssets = Array.isArray(manifest.assets) ? manifest.assets : []

  const fallbackSessionId = sessions[0]?.id || 'session_imported'
  if (sessions.length === 0 && (layers.length > 0 || runs.length > 0 || rawAssets.length > 0)) {
    const now = Date.now()
    sessions.push({
      id: fallbackSessionId,
      title: tr('导入会话', 'Imported Session'),
      createdAt: now,
      updatedAt: now,
      compareItems: [],
    })
  }

  const assetRecords: { meta: AssetMeta; blob: Blob; thumb: Blob | null }[] = []
  let done = 0
  for (const a of rawAssets) {
    const entry = zip.file(a.file)
    if (!entry) continue
    const buf = await entry.async('arraybuffer')
    done += 1
    onProgress?.({ phase: 'read', done, total: rawAssets.length })
    const mime = a.mime || 'image/png'
    const blob = new Blob([buf], { type: mime })
    const [sha256, thumb] = await Promise.all([
      a.sha256 ? Promise.resolve(a.sha256) : computeBlobSha256(blob).catch(() => null),
      createThumbnailBlob(blob).catch(() => null),
    ])
    assetRecords.push({
      meta: {
        id: a.id,
        sessionId: a.sessionId || fallbackSessionId,
        mime,
        width: a.width ?? null,
        height: a.height ?? null,
        size: a.size ?? buf.byteLength,
        sha256,
        createdAt: a.createdAt || Date.now(),
        source: a.source || 'imported',
        favorite: !!a.favorite,
        ...(typeof a.sortOrder === 'number' ? { sortOrder: a.sortOrder } : {}),
        ...(a.hiddenFromLibrary ? { hiddenFromLibrary: true } : {}),
      },
      blob,
      thumb,
    })
  }

  if (Array.isArray(manifest.providers)) {
    const current = loadProviders()
    const byId = new Map(current.map((p) => [p.id, p]))
    for (const incoming of manifest.providers) {
      const existing = byId.get(incoming.id)
      byId.set(
        incoming.id,
        normalizeProvider({
          ...stripProviderKey(incoming),
          apiKey: existing?.apiKey || '',
        }),
      )
    }
    saveProviders([...byId.values()])
  }

  onProgress?.({ phase: 'write', done: 0, total: 1 })
  const db = await getDB()
  const tx = db.transaction(
    [
      STORE_SESSIONS,
      STORE_LAYERS,
      STORE_GENERATIONS,
      STORE_ASSETS,
      STORE_ASSET_BLOBS,
      STORE_ASSET_THUMBS,
    ],
    'readwrite',
  )
  for (const s of sessions) await tx.objectStore(STORE_SESSIONS).put(s)
  for (const l of layers) await tx.objectStore(STORE_LAYERS).put(l)
  for (const r of runs) await tx.objectStore(STORE_GENERATIONS).put(r)
  for (const { meta, blob, thumb } of assetRecords) {
    await tx.objectStore(STORE_ASSETS).put(meta)
    await tx.objectStore(STORE_ASSET_BLOBS).put({ id: meta.id, blob })
    if (thumb) await tx.objectStore(STORE_ASSET_THUMBS).put({ id: meta.id, blob: thumb })
  }
  await tx.done
  onProgress?.({ phase: 'write', done: 1, total: 1 })

  return {
    assetCount: assetRecords.length,
    layerCount: layers.length,
    runCount: runs.length,
    sessionCount: sessions.length,
  }
}
