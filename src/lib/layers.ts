import type { AssetMeta, GenerationRecord, LayerGroup, LayerRecord } from '@/types/studio'
import { imageExtension } from '@/storage/imageMeta'

/**
 * 将某个会话内的分层记录（LayerRecord）与模型出图记录（GenerationRecord）组装为有序层列表（#01 → #N）。
 * - 同一层的不同模型输出归在同一个 LayerGroup.runs 里并排展示。
 * - 空层草稿天然是 runs 为空的 LayerRecord，无需任何占位生成记录。
 */
export function deriveSessionLayers(
  layers: LayerRecord[],
  generations: GenerationRecord[],
  sessionId: string,
): LayerGroup[] {
  const runsByLayer = new Map<string, GenerationRecord[]>()
  for (const run of generations) {
    if (run.sessionId !== sessionId) continue
    let list = runsByLayer.get(run.layerId)
    if (!list) {
      list = []
      runsByLayer.set(run.layerId, list)
    }
    list.push(run)
  }

  for (const list of runsByLayer.values()) {
    list.sort((a, b) => a.createdAt - b.createdAt)
  }

  const sessionLayers = layers
    .filter((l) => l.sessionId === sessionId)
    .sort((a, b) => a.createdAt - b.createdAt)

  return sessionLayers.map((l, idx) => ({
    layerId: l.id,
    index: idx + 1,
    createdAt: l.createdAt,
    prompt: l.prompt,
    rootPrompt: l.rootPrompt || l.prompt,
    refImageIds: [...l.refImageIds],
    markupAssetId: l.markupAssetId,
    runs: runsByLayer.get(l.id) || [],
  }))
}

/**
 * 检查某个素材是否仍被任意存活的历史层或生成记录引用（参考图、标注层或成品图）。
 */
export function isAssetReferencedByHistory(
  assetId: string,
  layers: LayerRecord[],
  generations: GenerationRecord[],
): boolean {
  for (const l of layers) {
    if (l.refImageIds.includes(assetId) || l.markupAssetId === assetId) return true
  }
  for (const g of generations) {
    if (
      g.outputImageIds.includes(assetId) ||
      g.refImageIds.includes(assetId) ||
      g.markupAssetId === assetId
    ) {
      return true
    }
  }
  return false
}

/**
 * 引用感知清理：删除生成记录或层时，只清理不再被任何存活层/记录引用、非收藏、且来源为 generated/markup（或已从素材库隐藏的参考图）的底层字节。
 */
export function collectDeletableOutputs(
  deletingGenIds: string[],
  allGenerations: GenerationRecord[],
  allAssets: AssetMeta[],
  survivingLayers: LayerRecord[] = [],
  deletingLayerIds: string[] = [],
): string[] {
  const deletingSet = new Set(deletingGenIds)
  const deletingLayerSet = new Set(deletingLayerIds)
  const survivingRefs = new Set<string>()
  const candidateOutputs = new Set<string>()

  for (const l of survivingLayers) {
    if (deletingLayerSet.has(l.id)) {
      for (const rid of l.refImageIds || []) candidateOutputs.add(rid)
      if (l.markupAssetId) candidateOutputs.add(l.markupAssetId)
    } else {
      for (const rid of l.refImageIds || []) survivingRefs.add(rid)
      if (l.markupAssetId) survivingRefs.add(l.markupAssetId)
    }
  }

  for (const g of allGenerations) {
    if (deletingSet.has(g.id)) {
      for (const oid of g.outputImageIds || []) candidateOutputs.add(oid)
      for (const rid of g.refImageIds || []) candidateOutputs.add(rid)
      if (g.markupAssetId) candidateOutputs.add(g.markupAssetId)
    } else {
      for (const oid of g.outputImageIds || []) survivingRefs.add(oid)
      for (const rid of g.refImageIds || []) survivingRefs.add(rid)
      if (g.markupAssetId) survivingRefs.add(g.markupAssetId)
    }
  }

  const assetMap = new Map(allAssets.map((a) => [a.id, a]))
  const deletable: string[] = []
  for (const id of candidateOutputs) {
    if (survivingRefs.has(id)) continue
    const meta = assetMap.get(id)
    if (!meta) continue
    if (meta.favorite) continue
    if (meta.source === 'generated' || meta.source === 'markup' || meta.hiddenFromLibrary) {
      deletable.push(id)
    }
  }
  return deletable
}

/**
 * 单图删除时的引用检查：若该产出图未被其他存活层/记录引用且未收藏，则可清理底层字节。
 */
export function canDeleteSingleOutputAsset(
  assetId: string,
  remainingGenerations: GenerationRecord[],
  allAssets: AssetMeta[],
  survivingLayers: LayerRecord[] = [],
): boolean {
  const meta = allAssets.find((a) => a.id === assetId)
  if (!meta || meta.favorite) return false
  if (meta.source !== 'generated' && meta.source !== 'markup' && !meta.hiddenFromLibrary) {
    return false
  }
  return !isAssetReferencedByHistory(assetId, survivingLayers, remainingGenerations)
}

export function downloadBlob(blob: Blob, baseName: string): void {
  const ext = imageExtension(blob.type)
  const safeName = baseName.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) || 'image'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function formatElapsed(ms?: number): string {
  if (ms == null || !Number.isFinite(ms)) return ''
  const sec = ms / 1000
  return sec < 10 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`
}
