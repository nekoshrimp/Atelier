import { getDB, newId, STORE_GENERATIONS } from './db'
import type { GenerationRecord } from '@/types/studio'

function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export async function createGeneration(
  input: Omit<GenerationRecord, 'id' | 'createdAt' | 'outputImageIds' | 'status' | 'error'> & {
    id?: string
    createdAt?: number
  },
): Promise<GenerationRecord> {
  const db = await getDB()
  const record = toPlain<GenerationRecord>({
    ...input,
    id: input.id || newId('run'),
    createdAt: input.createdAt ?? Date.now(),
    outputImageIds: [],
    status: 'pending',
    error: null,
  })
  await db.put(STORE_GENERATIONS, record)
  return record
}

export async function putGeneration(record: GenerationRecord): Promise<GenerationRecord> {
  const db = await getDB()
  const plain = toPlain(record)
  await db.put(STORE_GENERATIONS, plain)
  return plain
}

export async function updateGeneration(
  id: string,
  patch: Partial<GenerationRecord>,
): Promise<GenerationRecord | null> {
  const db = await getDB()
  const existing = (await db.get(STORE_GENERATIONS, id)) as GenerationRecord | undefined
  if (!existing) return null
  const updated = toPlain<GenerationRecord>({ ...existing, ...patch })
  await db.put(STORE_GENERATIONS, updated)
  return updated
}

export async function listGenerations(): Promise<GenerationRecord[]> {
  const db = await getDB()
  const all = (await db.getAllFromIndex(STORE_GENERATIONS, 'createdAt')) as GenerationRecord[]
  return all.reverse()
}

export async function recoverStalePendingGenerations(): Promise<GenerationRecord[]> {
  const all = await listGenerations()
  const now = Date.now()
  const stale = all.filter((g) => g.status === 'pending')
  if (!stale.length) return all

  await Promise.all(
    stale.map((g) =>
      updateGeneration(g.id, {
        status: 'failed',
        error: '页面刷新导致生成中断',
        elapsedMs: Math.max(0, now - g.createdAt),
      }),
    ),
  )
  return listGenerations()
}

export async function deleteGenerations(ids: string[]): Promise<void> {
  if (!ids.length) return
  const db = await getDB()
  const tx = db.transaction(STORE_GENERATIONS, 'readwrite')
  await Promise.all(ids.map((id) => tx.store.delete(id)))
  await tx.done
}

export async function clearAllGenerations(): Promise<void> {
  const db = await getDB()
  await db.clear(STORE_GENERATIONS)
}
