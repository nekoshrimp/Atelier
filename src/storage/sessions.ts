import { getDB, newId, STORE_SESSIONS } from './db'
import type { CompareItem, SessionRecord } from '@/types/studio'

export function sortSessionRecords(records: SessionRecord[]): SessionRecord[] {
  return records.slice().sort((a, b) => {
    const oa = typeof a.sortOrder === 'number' ? a.sortOrder : null
    const ob = typeof b.sortOrder === 'number' ? b.sortOrder : null
    if (oa !== null && ob !== null && oa !== ob) return oa - ob
    if (oa !== null && ob === null) return -1
    if (oa === null && ob !== null) return 1
    return (b.updatedAt || 0) - (a.updatedAt || 0)
  })
}

export async function listSessions(): Promise<SessionRecord[]> {
  const db = await getDB()
  const all = (await db.getAll(STORE_SESSIONS)) as SessionRecord[]
  return sortSessionRecords(
    all.map((s) => ({ ...s, compareItems: Array.isArray(s.compareItems) ? s.compareItems : [] })),
  )
}

export async function ensureInitialSessions(): Promise<SessionRecord[]> {
  const existing = await listSessions()
  if (existing.length > 0) return existing
  const first = await createSession('新创作会话')
  return [first]
}

export async function createSession(title = '新会话', id?: string): Promise<SessionRecord> {
  const db = await getDB()
  const existing = (await db.getAll(STORE_SESSIONS)) as SessionRecord[]
  let minOrder: number | null = null
  for (const s of existing) {
    if (typeof s.sortOrder === 'number') {
      minOrder = minOrder === null ? s.sortOrder : Math.min(minOrder, s.sortOrder)
    }
  }
  const now = Date.now()
  const record: SessionRecord = {
    id: id || newId('session'),
    title: title.trim() || '新会话',
    createdAt: now,
    updatedAt: now,
    ...(minOrder !== null ? { sortOrder: minOrder - 1 } : {}),
    compareItems: [],
  }
  await db.put(STORE_SESSIONS, record)
  return record
}

export async function saveSession(session: SessionRecord): Promise<SessionRecord> {
  const db = await getDB()
  const updated: SessionRecord = {
    ...session,
    compareItems: Array.isArray(session.compareItems) ? session.compareItems : [],
    updatedAt: Date.now(),
  }
  await db.put(STORE_SESSIONS, updated)
  return updated
}

export async function updateSession(
  id: string,
  patch: Partial<Pick<SessionRecord, 'title' | 'compareItems' | 'updatedAt' | 'sortOrder'>>,
): Promise<SessionRecord | null> {
  const db = await getDB()
  const existing = (await db.get(STORE_SESSIONS, id)) as SessionRecord | undefined
  if (!existing) return null
  const updated: SessionRecord = {
    ...existing,
    ...patch,
    compareItems: Array.isArray(patch.compareItems)
      ? patch.compareItems
      : existing.compareItems || [],
    updatedAt: patch.updatedAt ?? Date.now(),
  }
  await db.put(STORE_SESSIONS, updated)
  return updated
}

export async function saveSessionOrder(orderedIds: string[]): Promise<void> {
  if (orderedIds.length === 0) return
  const db = await getDB()
  const tx = db.transaction(STORE_SESSIONS, 'readwrite')
  const store = tx.objectStore(STORE_SESSIONS)
  const rank = new Map<string, number>()
  orderedIds.forEach((id, idx) => rank.set(id, idx))

  const all = (await store.getAll()) as SessionRecord[]
  let fallback = orderedIds.length
  for (const s of all) {
    const nextOrder = rank.get(s.id) ?? fallback++
    if (s.sortOrder !== nextOrder) {
      await store.put({ ...s, sortOrder: nextOrder })
    }
  }
  await tx.done
}

export async function deleteSessionRecord(id: string): Promise<void> {
  const db = await getDB()
  await db.delete(STORE_SESSIONS, id)
}

export async function clearAllSessions(): Promise<void> {
  const db = await getDB()
  await db.clear(STORE_SESSIONS)
}

export async function saveSessionCompareItems(
  sessionId: string,
  items: CompareItem[],
): Promise<void> {
  await updateSession(sessionId, { compareItems: items })
}
