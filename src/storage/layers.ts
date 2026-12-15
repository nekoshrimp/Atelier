import { getDB, newId, STORE_LAYERS } from './db'
import type { LayerRecord } from '@/types/studio'

function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export async function createLayer(input: {
  id?: string
  sessionId: string
  createdAt?: number
  prompt: string
  rootPrompt?: string
  refImageIds?: string[]
  markupAssetId?: string | null
}): Promise<LayerRecord> {
  const db = await getDB()
  const cleanPrompt = input.prompt.trim()
  const record = toPlain<LayerRecord>({
    id: input.id || newId('layer'),
    sessionId: input.sessionId,
    createdAt: input.createdAt ?? Date.now(),
    prompt: cleanPrompt,
    rootPrompt: (input.rootPrompt ?? cleanPrompt).trim(),
    refImageIds: [...(input.refImageIds || [])],
    markupAssetId: input.markupAssetId ?? null,
  })
  await db.put(STORE_LAYERS, record)
  return record
}

export async function putLayer(layer: LayerRecord): Promise<LayerRecord> {
  const db = await getDB()
  const plain = toPlain(layer)
  await db.put(STORE_LAYERS, plain)
  return plain
}

export async function listLayers(): Promise<LayerRecord[]> {
  const db = await getDB()
  const all = (await db.getAllFromIndex(STORE_LAYERS, 'createdAt')) as LayerRecord[]
  return all
}

export async function deleteLayers(ids: string[]): Promise<void> {
  if (!ids.length) return
  const db = await getDB()
  const tx = db.transaction(STORE_LAYERS, 'readwrite')
  await Promise.all(ids.map((id) => tx.store.delete(id)))
  await tx.done
}

export async function clearAllLayers(): Promise<void> {
  const db = await getDB()
  await db.clear(STORE_LAYERS)
}
