import { openDB, type IDBPDatabase } from 'idb'

/**
 * 纯净绿地本地数据库 `atelier-studio` (v1)：
 * - sessions: 独立工作区会话与对比台队列
 * - layers:   一等公民分层记录（支持空层草稿、分支溯源、参考图与标注层）
 * - runs:     各模型并发出图记录（按 sessionId / layerId 索引）
 * - assets:   严格归属单会话的图像元数据与 SHA-256 指纹
 * - assetBlobs / assetThumbs: 原图字节流与缩略图缓存分离存储
 */
export const DB_NAME = 'atelier-studio'
export const DB_VERSION = 1

export const STORE_SESSIONS = 'sessions'
export const STORE_LAYERS = 'layers'
export const STORE_GENERATIONS = 'runs'
export const STORE_ASSETS = 'assets'
export const STORE_ASSET_BLOBS = 'assetBlobs'
export const STORE_ASSET_THUMBS = 'assetThumbs'

let dbPromise: Promise<IDBPDatabase> | null = null

export async function resetDBForTest(): Promise<void> {
  const prev = dbPromise
  dbPromise = null
  if (prev) {
    try {
      const db = await prev
      db.close()
    } catch {
      // ignore
    }
  }
}

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          const sessions = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' })
          sessions.createIndex('updatedAt', 'updatedAt')
        }

        if (!db.objectStoreNames.contains(STORE_LAYERS)) {
          const layers = db.createObjectStore(STORE_LAYERS, { keyPath: 'id' })
          layers.createIndex('sessionId', 'sessionId')
          layers.createIndex('createdAt', 'createdAt')
        }

        if (!db.objectStoreNames.contains(STORE_GENERATIONS)) {
          const runs = db.createObjectStore(STORE_GENERATIONS, { keyPath: 'id' })
          runs.createIndex('sessionId', 'sessionId')
          runs.createIndex('layerId', 'layerId')
          runs.createIndex('createdAt', 'createdAt')
        }

        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          const assets = db.createObjectStore(STORE_ASSETS, { keyPath: 'id' })
          assets.createIndex('sessionId', 'sessionId')
          assets.createIndex('createdAt', 'createdAt')
        }

        if (!db.objectStoreNames.contains(STORE_ASSET_BLOBS)) {
          db.createObjectStore(STORE_ASSET_BLOBS, { keyPath: 'id' })
        }

        if (!db.objectStoreNames.contains(STORE_ASSET_THUMBS)) {
          db.createObjectStore(STORE_ASSET_THUMBS, { keyPath: 'id' })
        }
      },
    })
  }
  return dbPromise
}

export function newId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}
