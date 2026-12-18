import { create } from 'zustand'
import { newId } from '@/storage/db'
import {
  clearAllAssets,
  computeStorageUsage,
  deleteAssets,
  ensureAssetSha256,
  getAssets,
  listAssets,
  mergeReorderedSessionAssets,
  putAsset,
  saveSessionAssetOrder,
  sortAssetMetas,
  toggleAssetFavorite,
  updateAssetMeta,
} from '@/storage/assets'
import {
  clearAllLayers,
  createLayer,
  deleteLayers,
  listLayers,
} from '@/storage/layers'
import {
  clearAllGenerations,
  createGeneration,
  deleteGenerations,
  listGenerations,
  recoverStalePendingGenerations,
  updateGeneration,
} from '@/storage/generations'
import {
  clearAllSessions,
  createSession as repoCreateSession,
  deleteSessionRecord,
  ensureInitialSessions,
  listSessions,
  saveSession,
  saveSessionCompareItems,
  saveSessionOrder,
  updateSession,
} from '@/storage/sessions'
import {
  buildModelRankMap,
  clearAllProviderKeys,
  loadCrossChannelParamSync,
  loadModelAliases,
  loadModelOrder,
  loadModelParamsMap,
  loadPreferredModelChannels,
  loadProviders,
  loadSelectedTargets,
  removeProvider,
  saveCrossChannelParamSync,
  saveModelAliases,
  saveModelOrder,
  saveModelParamsMap,
  savePreferredModelChannels,
  saveSelectedTargets,
  sortTargetsByModelOrder,
  upsertProvider,
} from '@/storage/providers'
import {
  ApiError,
  generateImages,
  getModelParamSchema,
  resolveProtocol,
  summarizeModelParams,
  supportsPromptlessTask,
  toBlob,
  type RefImageInput,
} from '@/protocols'
import {
  computeChannelSwitch,
  findSameNameSiblingTargets,
  groupModelChoicesByName,
  isSameModelByName,
  normalizeModelGroupName,
  projectParamsToTargetSchema,
  type ModelChoiceItem,
} from '@/lib/modelGroups'
import { formatAutoModelShortName, resolveModelDisplayName } from '@/lib/modelNames'
import { computeBlobSha256, imageExtension, imageMimeType } from '@/storage/imageMeta'
import {
  canDeleteSingleOutputAsset,
  collectDeletableOutputs,
  isAssetReferencedByHistory,
} from '@/lib/layers'
import {
  applyDomLocale,
  detectInitialLocale,
  formatSessionTitle,
  isDefaultSessionTitle,
  tr,
  type Locale,
} from '@/lib/i18n'
import { revokeAllAssetUrls, revokeAssetUrls } from '@/lib/objectUrlCache'
import {
  modelTargetKey,
  type AssetMeta,
  type CompareItem,
  type GenerationParams,
  type GenerationRecord,
  type LayerGroup,
  type LayerRecord,
  type ModelTarget,
  type ProviderConfig,
  type SessionRecord,
  type StorageUsage,
} from '@/types/studio'

const DEFAULT_THEME_KEY = 'atelier.defaultTheme.v1'
const LEGACY_THEME_KEY = 'atelier.theme.v1'
const ACTIVE_SESSION_KEY = 'atelier.activeSessionId.v1'
const DRAFTS_STORAGE_KEY = 'atelier.drafts.v1'
const GLOBAL_COMPARE_STORAGE_KEY = 'atelier.globalCompareItems.v1'

interface ActiveTask {
  genId: string
  sessionId: string
  layerId: string
  controller: AbortController
}

interface PendingUndo {
  id: string
  message: string
  timer: ReturnType<typeof setTimeout>
  restore: () => Promise<void> | void
  commit: () => Promise<void> | void
}

export interface JumpHighlight {
  token: number
  layerId?: string
  assetId?: string
  generationId?: string
}

export interface AppliedRunParamsNotice {
  id: string
  runId: string
  layerIndex: number
  target: ModelTarget
  providerName: string
  displayName: string
  summary: string
  previousModelParamsByTarget: Record<string, Partial<GenerationParams>>
  previousSelectedTargets: ModelTarget[]
  previousPreferredModelChannels: Record<string, string>
  appliedAt: number
}

export interface DraftLayerState {
  prompt: string
  refImageIds: string[]
  markupAssetId: string | null
  /** 若是从上层承接新建的，记住来源层序号与最初提示词 */
  sourceLayerIndex?: number | null
  sourcePrompt?: string
  rootPrompt?: string
}

interface StudioState {
  initialized: boolean
  bootError: string | null
  locale: Locale
  theme: 'dark' | 'light'
  /** 电脑系统当前深浅色模式 */
  systemTheme: 'dark' | 'light'
  /** 用户手动固定的默认主题；为 null 时优先按照电脑系统模式作为默认 */
  pinnedDefaultTheme: 'dark' | 'light' | null

  sessions: SessionRecord[]
  activeSessionId: string
  layers: LayerRecord[]
  generations: GenerationRecord[]
  assets: AssetMeta[]
  usage: StorageUsage | null

  providers: ProviderConfig[]
  selectedTargets: ModelTarget[]
  /** 自定义模型胶囊排序（key = `${providerId}::${model}`） */
  modelOrder: string[]
  /** 自定义模型简称（key = `${providerId}::${model}`，留空则自动使用智能短名称） */
  modelAliases: Record<string, string>
  /** 每个模型完全独立保存各自的参数（key = `${providerId}::${model}`） */
  modelParamsByTarget: Record<string, Partial<GenerationParams>>
  /** 多渠道同名模型各自记住的当前激活渠道（key = groupKey） */
  preferredModelChannels: Record<string, string>
  /** 是否开启「同名模型跨渠道设置沿用」（默认开启，按模型命名匹配，无视原始 ID 差异） */
  crossChannelParamSync: boolean
  /** 从某楼某模型一键采用参数后的底部常驻提示与撤销快照（直到下次手动改参数或点撤销才消失） */
  appliedParamNotice: AppliedRunParamsNotice | null

  draftsBySession: Record<string, DraftLayerState>
  focusedLayerId: string | null
  activeTasks: Record<string, ActiveTask>
  /** 全局跨工作区常驻对比台队列 */
  compareItems: CompareItem[]
  compareOpen: boolean
  jumpSignal: JumpHighlight | null
  toast: { id: string; text: string; tone: 'info' | 'warn' | 'error' | 'success' } | null
  pendingUndo: PendingUndo | null

  // Lifecycle
  init: () => Promise<void>
  refreshFromDB: () => Promise<void>
  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  setTheme: (theme: 'dark' | 'light') => void
  toggleTheme: () => void
  setCurrentThemeAsDefault: () => void
  showToast: (text: string, tone?: 'info' | 'warn' | 'error' | 'success') => void
  clearToast: () => void

  // Sessions (= Workspaces)
  createSession: (title?: string) => Promise<SessionRecord>
  createSessionWithImportedRef: (sourceAssetId: string) => Promise<SessionRecord | null>
  createSessionWithFiles: (files: File[]) => Promise<SessionRecord | null>
  selectSession: (id: string) => void
  renameSession: (id: string, title: string) => Promise<void>
  reorderSessions: (orderedIds: string[]) => Promise<void>
  deleteSessionWithUndo: (id: string) => Promise<void>

  // Providers & Per-Model Independent Parameters
  saveProvider: (provider: Partial<ProviderConfig>) => void
  deleteProvider: (id: string) => void
  clearKeys: () => void
  toggleModelTarget: (target: ModelTarget) => void
  clearSelectedTargets: () => void
  setSelectedTargets: (targets: ModelTarget[]) => void
  setModelOrder: (order: string[]) => void
  setModelAlias: (target: ModelTarget, alias: string) => void
  setPreferredModelChannel: (groupKey: string, choiceKey: string) => void
  getEffectiveModelParams: (target: ModelTarget) => GenerationParams
  patchModelParams: (target: ModelTarget, patch: Partial<GenerationParams>) => void
  resetModelParams: (target: ModelTarget) => void
  setCrossChannelParamSync: (enabled: boolean, anchorTarget?: ModelTarget | null) => void
  carryOverModelParams: (fromTarget: ModelTarget, toTarget: ModelTarget) => void
  applyRunParamsToModel: (
    run: GenerationRecord,
    layerIndex: number,
  ) => { ok: boolean; target?: ModelTarget }
  undoAppliedRunParams: () => void
  dismissAppliedRunParams: () => void

  // Draft & Layer focus
  setFocusedLayer: (layerId: string | null) => void
  patchDraft: (sessionId: string, patch: Partial<DraftLayerState>) => void
  branchLayerToDraft: (layer: Pick<LayerGroup, 'index' | 'prompt' | 'rootPrompt' | 'refImageIds' | 'markupAssetId'>) => void
  canAddRefWithoutDuplicate: (existingRefIds: string[], candidateAssetId: string) => Promise<boolean>
  addRefToDraft: (sessionId: string, assetId: string) => Promise<boolean>
  removeRefFromDraft: (sessionId: string, assetId: string) => void
  reorderDraftRefs: (sessionId: string, orderedRefIds: string[]) => void

  // Materials (Strictly Per-Session Assets)
  uploadMaterialFiles: (files: File[], sessionId?: string) => Promise<AssetMeta[]>
  resolveAssetForSession: (
    sourceAssetId: string,
    targetSessionId: string,
  ) => Promise<{ asset: AssetMeta; createdNew: boolean } | null>
  importAssetToSessionAsRef: (
    sourceAssetId: string,
    targetSessionId: string,
  ) => Promise<AssetMeta | null>
  saveMarkupBlob: (blob: Blob, sessionId?: string) => Promise<AssetMeta>
  toggleFavorite: (assetId: string) => Promise<void>
  reorderSessionAssets: (sessionId: string, orderedVisibleIds: string[]) => Promise<void>
  deleteAssetWithUndo: (assetId: string) => Promise<void>

  // Generation
  generateInLayer: (options: {
    sessionId?: string
    layerId?: string
    prompt: string
    rootPrompt?: string
    refImageIds: string[]
    markupAssetId?: string | null
    targets?: ModelTarget[]
    params?: Partial<GenerationParams>
  }) => Promise<{ ok: boolean; layerId?: string }>
  cancelRun: (genId: string) => void
  retryRun: (genId: string) => Promise<void>
  deleteOutputImageWithUndo: (genId: string, assetId: string) => Promise<void>
  deleteRunWithUndo: (genId: string) => Promise<void>
  deleteLayerWithUndo: (layerId: string) => Promise<void>

  // Right Compare Panel
  setCompareOpen: (open: boolean) => void
  addToCompare: (item: Omit<CompareItem, 'id' | 'addedAt'>) => Promise<void>
  removeFromCompare: (itemId: string) => Promise<void>
  clearCompare: () => Promise<void>
  jumpToSource: (target: {
    sessionId?: string
    layerId?: string
    assetId?: string
    generationId?: string
  }) => void

  // Undo & Maintenance
  triggerUndo: () => Promise<void>
  clearAllData: () => Promise<void>
}

const emptyDraft = (): DraftLayerState => ({
  prompt: '',
  refImageIds: [],
  markupAssetId: null,
  sourceLayerIndex: null,
  sourcePrompt: undefined,
  rootPrompt: undefined,
})

export function hasDraftContent(draft?: DraftLayerState | null): boolean {
  if (!draft) return false
  return (
    draft.prompt.trim().length > 0 ||
    (Array.isArray(draft.refImageIds) && draft.refImageIds.length > 0) ||
    !!draft.markupAssetId
  )
}

function loadDraftsMap(): Record<string, DraftLayerState> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(DRAFTS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, DraftLayerState> = {}
    for (const [sid, val] of Object.entries(parsed)) {
      if (!sid || !val || typeof val !== 'object') continue
      const d = val as Partial<DraftLayerState>
      const normalized: DraftLayerState = {
        prompt: typeof d.prompt === 'string' ? d.prompt : '',
        refImageIds: Array.isArray(d.refImageIds)
          ? d.refImageIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          : [],
        markupAssetId: typeof d.markupAssetId === 'string' ? d.markupAssetId : null,
        sourceLayerIndex: typeof d.sourceLayerIndex === 'number' ? d.sourceLayerIndex : null,
        sourcePrompt: typeof d.sourcePrompt === 'string' ? d.sourcePrompt : undefined,
        rootPrompt: typeof d.rootPrompt === 'string' ? d.rootPrompt : undefined,
      }
      if (hasDraftContent(normalized)) {
        out[sid] = normalized
      }
    }
    return out
  } catch {
    return {}
  }
}

function saveDraftsMap(map: Record<string, DraftLayerState>): void {
  if (typeof localStorage === 'undefined') return
  try {
    const compact: Record<string, DraftLayerState> = {}
    for (const [sid, d] of Object.entries(map)) {
      if (sid && hasDraftContent(d)) {
        compact[sid] = d
      }
    }
    if (Object.keys(compact).length === 0) {
      localStorage.removeItem(DRAFTS_STORAGE_KEY)
    } else {
      localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(compact))
    }
  } catch {
    // ignore
  }
}

export function isUntouchedEmptySession(
  session: SessionRecord,
  ctx: {
    layers: LayerRecord[]
    generations: GenerationRecord[]
    assets: AssetMeta[]
    activeTasks?: Record<string, ActiveTask>
    draftsBySession: Record<string, DraftLayerState>
  },
): boolean {
  if (!isDefaultSessionTitle(session.title)) return false
  if (Array.isArray(session.compareItems) && session.compareItems.length > 0) return false
  if (hasDraftContent(ctx.draftsBySession[session.id])) return false
  if (ctx.layers.some((l) => l.sessionId === session.id)) return false
  if (ctx.generations.some((g) => g.sessionId === session.id)) return false
  if (ctx.assets.some((a) => a.sessionId === session.id)) return false
  if (
    ctx.activeTasks &&
    Object.values(ctx.activeTasks).some((t) => t.sessionId === session.id)
  ) {
    return false
  }
  return true
}

function healTruncatedSessionTitles(
  sessions: SessionRecord[],
  layers: LayerRecord[],
): { sessions: SessionRecord[]; healed: { id: string; title: string; updatedAt: number }[] } {
  const earliestPromptBySession = new Map<string, { createdAt: number; prompt: string }>()
  for (const l of layers) {
    const clean = (l.rootPrompt || l.prompt || '').replace(/\s+/g, ' ').trim()
    if (!clean) continue
    const cur = earliestPromptBySession.get(l.sessionId)
    if (!cur || l.createdAt < cur.createdAt) {
      earliestPromptBySession.set(l.sessionId, { createdAt: l.createdAt, prompt: clean })
    }
  }

  const healed: { id: string; title: string; updatedAt: number }[] = []
  const nextSessions = sessions.map((s) => {
    const first = earliestPromptBySession.get(s.id)
    if (!first) return s
    const prefixMatch = /^(\[[^\]]+\]\s*)(.*)$/.exec(s.title)
    const wsPrefix = prefixMatch ? prefixMatch[1] : ''
    const body = prefixMatch ? prefixMatch[2] : s.title
    const hasEllipsis = /(?:\.{3}|…)\s*$/.test(body)
    const stripped = body.replace(/(?:\.{3}|…)\s*$/, '')
    const strippedTrimmed = stripped.trim()

    // 仅修复此前自动按 22 字截断（或迁移带 … 省略号）的提示词标题，绝不动用户手改的自定义名称
    const wasAutoTruncated =
      strippedTrimmed.length >= 10 &&
      first.prompt.length > strippedTrimmed.length &&
      (hasEllipsis || stripped.length === 22 || strippedTrimmed.length === 22) &&
      (first.prompt.startsWith(stripped) || first.prompt.startsWith(strippedTrimmed))

    if (!wasAutoTruncated) return s
    const fullTitle = `${wsPrefix}${first.prompt}`
    if (fullTitle === s.title) return s
    healed.push({ id: s.id, title: fullTitle, updatedAt: s.updatedAt })
    return { ...s, title: fullTitle }
  })

  return { sessions: nextSessions, healed }
}

function detectInitialCompareOpen(): boolean {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 1024px)').matches
  }
  return true
}

function isMobileCompareOverlayViewport(): boolean {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return !window.matchMedia('(min-width: 768px)').matches
  }
  return false
}

function detectSystemTheme(): 'dark' | 'light' {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

function loadPinnedDefaultTheme(): 'dark' | 'light' | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(DEFAULT_THEME_KEY)
    return raw === 'dark' || raw === 'light' ? raw : null
  } catch {
    return null
  }
}

let systemThemeListenerBound = false

function applyDomTheme(theme: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme === 'dark')
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#09090b' : '#f4f1ea')
  }
}

function loadGlobalCompareItems(): CompareItem[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(GLOBAL_COMPARE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is CompareItem =>
        !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.assetId === 'string',
    )
  } catch {
    return []
  }
}

function saveGlobalCompareItems(items: CompareItem[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(GLOBAL_COMPARE_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // ignore
  }
}

function pruneGlobalCompareAssets(
  items: CompareItem[],
  removedAssetIds: Set<string>,
): { nextCompareItems: CompareItem[]; prevCompare: CompareItem[] | null; nextCompare: CompareItem[] | null } {
  if (removedAssetIds.size === 0 || items.length === 0) {
    return { nextCompareItems: items, prevCompare: null, nextCompare: null }
  }
  const filtered = items.filter((c) => !removedAssetIds.has(c.assetId))
  if (filtered.length === items.length) {
    return { nextCompareItems: items, prevCompare: null, nextCompare: null }
  }
  return { nextCompareItems: filtered, prevCompare: items, nextCompare: filtered }
}

export const useStudioStore = create<StudioState>((set, get) => ({
  initialized: false,
  bootError: null,
  locale: detectInitialLocale(),
  theme: loadPinnedDefaultTheme() ?? detectSystemTheme(),
  systemTheme: detectSystemTheme(),
  pinnedDefaultTheme: loadPinnedDefaultTheme(),

  sessions: [],
  activeSessionId: '',
  layers: [],
  generations: [],
  assets: [],
  usage: null,

  providers: [],
  selectedTargets: [],
  modelOrder: [],
  modelAliases: {},
  modelParamsByTarget: {},
  preferredModelChannels: loadPreferredModelChannels(),
  crossChannelParamSync: loadCrossChannelParamSync(),
  appliedParamNotice: null,

  draftsBySession: loadDraftsMap(),
  focusedLayerId: null,
  activeTasks: {},
  compareItems: loadGlobalCompareItems(),
  compareOpen: detectInitialCompareOpen(),
  jumpSignal: null,
  toast: null,
  pendingUndo: null,

  async init() {
    try {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(LEGACY_THEME_KEY)
        }
      } catch {
        // ignore
      }
      const locale = detectInitialLocale()
      applyDomLocale(locale)
      const systemTheme = detectSystemTheme()
      const pinnedDefaultTheme = loadPinnedDefaultTheme()
      const initialTheme = pinnedDefaultTheme ?? systemTheme
      applyDomTheme(initialTheme)

      if (
        !systemThemeListenerBound &&
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function'
      ) {
        systemThemeListenerBound = true
        const mql = window.matchMedia('(prefers-color-scheme: dark)')
        const onSysChange = (ev: MediaQueryListEvent) => {
          const nextSys: 'dark' | 'light' = ev.matches ? 'dark' : 'light'
          const cur = get()
          // 若未手动固定覆盖默认主题，并且当前主题正跟随之前的系统默认，则实时同步电脑模式切换
          const shouldSyncActive = cur.pinnedDefaultTheme === null && cur.theme === cur.systemTheme
          if (shouldSyncActive) {
            applyDomTheme(nextSys)
            set({ systemTheme: nextSys, theme: nextSys })
          } else {
            set({ systemTheme: nextSys })
          }
        }
        mql.addEventListener?.('change', onSysChange)
      }

      const providers = loadProviders()
      const modelOrder = loadModelOrder()
      const modelAliases = loadModelAliases()
      const selectedTargets = sortTargetsByModelOrder(
        loadSelectedTargets(providers),
        modelOrder,
        providers,
      )
      const modelParamsByTarget = loadModelParamsMap()
      const preferredModelChannels = loadPreferredModelChannels()
      const crossChannelParamSync = loadCrossChannelParamSync()
      const loadedDrafts = loadDraftsMap()
      const [rawSessions, layers, generations, assets, usage] = await Promise.all([
        ensureInitialSessions(),
        listLayers(),
        recoverStalePendingGenerations(),
        listAssets(),
        computeStorageUsage(),
      ])

      const savedSessionId =
        typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_SESSION_KEY) : null
      const initialActiveId =
        savedSessionId && rawSessions.some((s) => s.id === savedSessionId)
          ? savedSessionId
          : rawSessions[0]?.id || ''

      // 自动清理历史遗留的非当前空白重复「新会话」，确保不会堆积多余的 0 层空会话
      const staleEmptyIds: string[] = []
      const prunedSessions =
        rawSessions.length > 1
          ? rawSessions.filter((s) => {
              if (s.id === initialActiveId) return true
              const empty = isUntouchedEmptySession(s, {
                layers,
                generations,
                assets,
                draftsBySession: loadedDrafts,
              })
              if (empty) {
                staleEmptyIds.push(s.id)
                return false
              }
              return true
            })
          : rawSessions

      if (staleEmptyIds.length > 0) {
        await Promise.all(staleEmptyIds.map((sid) => deleteSessionRecord(sid)))
      }

      // 自动无损补全此前被 22 字硬截断（如 "Smooth out this image …"）的会话完整标题
      const { sessions, healed } = healTruncatedSessionTitles(prunedSessions, layers)
      if (healed.length > 0) {
        await Promise.all(
          healed.map((h) => updateSession(h.id, { title: h.title, updatedAt: h.updatedAt })),
        )
      }

      const validSessionIds = new Set(sessions.map((s) => s.id))
      const draftsBySession: Record<string, DraftLayerState> = {}
      for (const [sid, d] of Object.entries(loadedDrafts)) {
        if (validSessionIds.has(sid) && hasDraftContent(d)) {
          draftsBySession[sid] = d
        }
      }
      saveDraftsMap(draftsBySession)

      // 合并全局对比台并无损迁移旧会话内残存的 compareItems，使其跨工作区常驻
      const storedGlobalCompare = loadGlobalCompareItems()
      const mergedCompare: CompareItem[] = []
      const seenCompareAssetIds = new Set<string>()
      for (const item of storedGlobalCompare) {
        if (seenCompareAssetIds.has(item.assetId)) continue
        seenCompareAssetIds.add(item.assetId)
        mergedCompare.push(item)
      }
      const migratedLegacySessionIds: string[] = []
      for (const s of rawSessions) {
        if (!Array.isArray(s.compareItems) || s.compareItems.length === 0) continue
        migratedLegacySessionIds.push(s.id)
        for (const item of s.compareItems) {
          if (!item?.assetId || seenCompareAssetIds.has(item.assetId)) continue
          seenCompareAssetIds.add(item.assetId)
          mergedCompare.push({
            ...item,
            sessionId: item.sessionId || s.id,
          })
        }
      }
      if (migratedLegacySessionIds.length > 0) {
        saveGlobalCompareItems(mergedCompare)
        await Promise.all(
          migratedLegacySessionIds
            .filter((sid) => validSessionIds.has(sid))
            .map((sid) => saveSessionCompareItems(sid, [])),
        )
      }
      const cleanedSessions =
        migratedLegacySessionIds.length > 0
          ? sessions.map((s) => (s.compareItems.length > 0 ? { ...s, compareItems: [] } : s))
          : sessions

      const activeSessionId =
        initialActiveId && validSessionIds.has(initialActiveId)
          ? initialActiveId
          : cleanedSessions[0]?.id || ''

      set({
        initialized: true,
        bootError: null,
        locale,
        theme: initialTheme,
        systemTheme,
        pinnedDefaultTheme,
        compareItems: mergedCompare,
        compareOpen: detectInitialCompareOpen(),
        providers,
        selectedTargets,
        modelOrder,
        modelAliases,
        modelParamsByTarget,
        preferredModelChannels,
        crossChannelParamSync,
        draftsBySession,
        sessions: cleanedSessions,
        activeSessionId,
        layers,
        generations,
        assets,
        usage,
      })

      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        void navigator.storage.persist().then(async () => {
          const freshUsage = await computeStorageUsage().catch(() => null)
          if (freshUsage) set({ usage: freshUsage })
        })
      }
    } catch (err) {
      set({
        initialized: true,
        bootError: err instanceof Error ? err.message : String(err),
      })
    }
  },

  async refreshFromDB() {
    const providers = loadProviders()
    const modelOrder = loadModelOrder()
    const modelAliases = loadModelAliases()
    const selectedTargets = sortTargetsByModelOrder(
      loadSelectedTargets(providers),
      modelOrder,
      providers,
    )
    const [sessions, layers, generations, assets, usage] = await Promise.all([
      listSessions(),
      listLayers(),
      listGenerations(),
      listAssets(),
      computeStorageUsage(),
    ])
    const currentActive = get().activeSessionId
    const activeSessionId = sessions.some((s) => s.id === currentActive)
      ? currentActive
      : sessions[0]?.id || ''
    set({
      providers,
      selectedTargets,
      modelOrder,
      modelAliases,
      sessions,
      layers,
      generations,
      assets,
      usage,
      activeSessionId,
    })
  },

  setLocale(locale) {
    applyDomLocale(locale)
    set({ locale })
  },

  toggleLocale() {
    const next: Locale = get().locale === 'zh' ? 'en' : 'zh'
    get().setLocale(next)
  },

  setTheme(theme) {
    applyDomTheme(theme)
    set({ theme })
  },

  toggleTheme() {
    get().setTheme(get().theme === 'dark' ? 'light' : 'dark')
  },

  setCurrentThemeAsDefault() {
    const { theme, systemTheme } = get()
    // 优先按照电脑系统模式设置默认：若当前切回的主题本就与电脑系统模式一致，则清除强制覆盖以恢复跟随电脑模式
    const nextPinned = theme === systemTheme ? null : theme
    try {
      if (typeof localStorage !== 'undefined') {
        if (nextPinned === null) {
          localStorage.removeItem(DEFAULT_THEME_KEY)
        } else {
          localStorage.setItem(DEFAULT_THEME_KEY, nextPinned)
        }
      }
    } catch {
      // ignore
    }
    set({ pinnedDefaultTheme: nextPinned })
    get().showToast(
      nextPinned === null
        ? tr(
            `已恢复按电脑系统模式（${theme === 'dark' ? '深色' : '浅色'}）作为默认`,
            `Restored system mode (${theme === 'dark' ? 'Dark' : 'Light'}) as default`,
          )
        : tr(
            `已将${theme === 'dark' ? '黑曜石深色' : '棉纸浅色'}设为默认外观`,
            `Set ${theme === 'dark' ? 'Obsidian Dark' : 'Cotton Light'} as default theme`,
          ),
      'success',
    )
  },

  showToast(text, tone = 'info') {
    const id = newId('toast')
    set({ toast: { id, text, tone } })
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null })
    }, 4000)
  },

  clearToast() {
    set({ toast: null })
  },

  async createSession(title) {
    const state = get()
    // 若未强制指定自定义标题，且已有空白「新会话」工作区，则不重复新建，直接跳转过去
    if (title === undefined) {
      const activeObj = state.sessions.find((s) => s.id === state.activeSessionId)
      const existingEmpty =
        activeObj && isUntouchedEmptySession(activeObj, state)
          ? activeObj
          : state.sessions.find((s) => isUntouchedEmptySession(s, state))
      if (existingEmpty) {
        if (state.activeSessionId !== existingEmpty.id) {
          get().selectSession(existingEmpty.id)
        } else {
          set({ focusedLayerId: null })
        }
        return existingEmpty
      }
    }

    const effectiveTitle = title ?? tr('新会话', 'New Session')
    const session = await repoCreateSession(effectiveTitle)
    set((s) => {
      // 若从空白「新会话」上触发了自定义命名新建，也顺带回收旧的空白「新会话」
      const prevObj = s.sessions.find((item) => item.id === s.activeSessionId)
      const dropPrevEmpty =
        prevObj && isUntouchedEmptySession(prevObj, s) ? prevObj.id : null
      if (dropPrevEmpty) {
        void deleteSessionRecord(dropPrevEmpty)
      }
      const baseList = dropPrevEmpty
        ? s.sessions.filter((item) => item.id !== dropPrevEmpty)
        : s.sessions
      return {
        sessions: [session, ...baseList],
        activeSessionId: session.id,
        focusedLayerId: null,
      }
    })
    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, session.id)
    } catch {
      // ignore
    }
    return session
  },

  async createSessionWithImportedRef(sourceAssetId) {
    if (!sourceAssetId) return null
    const [src] = await getAssets([sourceAssetId])
    if (!src || !src.blob) {
      get().showToast(
        tr('未找到源图片数据，无法导入', 'Source image data unavailable'),
        'warn',
      )
      return null
    }
    const session = await repoCreateSession(tr('新会话', 'New Session'))
    set((s) => ({
      sessions: [session, ...s.sessions],
    }))
    const resolved = await get().resolveAssetForSession(sourceAssetId, session.id)
    if (resolved) {
      set((s) => {
        const cur = s.draftsBySession[session.id] || emptyDraft()
        if (cur.refImageIds.includes(resolved.asset.id)) return s
        const nextMap = {
          ...s.draftsBySession,
          [session.id]: { ...cur, refImageIds: [...cur.refImageIds, resolved.asset.id] },
        }
        saveDraftsMap(nextMap)
        return { draftsBySession: nextMap }
      })
      get().showToast(
        tr('已新建工作区并导入为参考图', 'Created new workspace with reference'),
        'success',
      )
    }
    return session
  },

  async createSessionWithFiles(files) {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'))
    if (!imageFiles.length) return null
    const session = await repoCreateSession(tr('新会话', 'New Session'))
    set((s) => ({
      sessions: [session, ...s.sessions],
    }))
    const uploaded = await get().uploadMaterialFiles(imageFiles, session.id)
    for (const meta of uploaded) {
      await get().addRefToDraft(session.id, meta.id)
    }
    if (uploaded.length) {
      get().showToast(
        tr(
          `已新建工作区并导入 ${uploaded.length} 张参考图`,
          `Created new workspace with ${uploaded.length} reference(s)`,
        ),
        'success',
      )
    }
    return session
  },

  selectSession(id) {
    const state = get()
    if (!state.sessions.some((s) => s.id === id)) return
    if (state.activeSessionId === id) {
      set({ focusedLayerId: null })
      return
    }

    const leavingSession = state.sessions.find((s) => s.id === state.activeSessionId)
    const shouldAutoDismissLeaving =
      !!leavingSession &&
      state.sessions.length > 1 &&
      isUntouchedEmptySession(leavingSession, state)

    if (shouldAutoDismissLeaving && leavingSession) {
      const nextSessions = state.sessions.filter((s) => s.id !== leavingSession.id)
      const { [leavingSession.id]: _dropped, ...restDrafts } = state.draftsBySession
      saveDraftsMap(restDrafts)
      set({
        sessions: nextSessions,
        draftsBySession: restDrafts,
        activeSessionId: id,
        focusedLayerId: null,
      })
      void deleteSessionRecord(leavingSession.id)
    } else {
      set({ activeSessionId: id, focusedLayerId: null })
    }

    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, id)
    } catch {
      // ignore
    }
  },

  async renameSession(id, title) {
    const clean = title.trim()
    if (!clean) return
    const updated = await updateSession(id, { title: clean })
    if (!updated) return
    set((s) => ({
      sessions: s.sessions.map((item) => (item.id === id ? updated : item)),
    }))
  },

  async reorderSessions(orderedIds) {
    const state = get()
    if (orderedIds.length <= 1) return
    const rank = new Map<string, number>()
    orderedIds.forEach((id, idx) => rank.set(id, idx))
    let fallback = orderedIds.length
    const nextSessions = state.sessions
      .map((s) => ({ ...s, sortOrder: rank.get(s.id) ?? fallback++ }))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    set({ sessions: nextSessions })
    await saveSessionOrder(nextSessions.map((s) => s.id))
  },

  async deleteSessionWithUndo(id) {
    const state = get()
    if (state.sessions.length <= 1) {
      state.showToast(tr('至少保留一个会话', 'Keep at least one session'), 'warn')
      return
    }
    if (state.pendingUndo) {
      clearTimeout(state.pendingUndo.timer)
      await state.pendingUndo.commit()
    }

    for (const task of Object.values(state.activeTasks)) {
      if (task.sessionId === id) {
        try {
          task.controller.abort()
        } catch {
          // ignore
        }
      }
    }

    const removedIndex = state.sessions.findIndex((s) => s.id === id)
    const removedSession = removedIndex >= 0 ? state.sessions[removedIndex] : undefined
    if (!removedSession) return
    const removedLayers = state.layers.filter((l) => l.sessionId === id)
    const removedGens = state.generations.filter((g) => g.sessionId === id)
    const removedAssets = state.assets.filter((a) => a.sessionId === id)

    const removedDraft = state.draftsBySession[id]
    const removedAssetIds = new Set(removedAssets.map((a) => a.id))
    const { nextCompareItems, prevCompare, nextCompare } = pruneGlobalCompareAssets(
      state.compareItems,
      removedAssetIds,
    )
    const nextSessions = state.sessions.filter((s) => s.id !== id)
    const fallbackIdx = Math.min(Math.max(0, removedIndex), nextSessions.length - 1)
    const nextActive =
      state.activeSessionId === id
        ? nextSessions[fallbackIdx]?.id || ''
        : state.activeSessionId
    const { [id]: _omitDraft, ...remainingDrafts } = state.draftsBySession
    saveDraftsMap(remainingDrafts)
    if (nextCompare) saveGlobalCompareItems(nextCompare)

    set({
      sessions: nextSessions,
      activeSessionId: nextActive,
      draftsBySession: remainingDrafts,
      compareItems: nextCompareItems,
      layers: state.layers.filter((l) => l.sessionId !== id),
      generations: state.generations.filter((g) => g.sessionId !== id),
      assets: state.assets.filter((a) => a.sessionId !== id),
    })
    try {
      if (nextActive) localStorage.setItem(ACTIVE_SESSION_KEY, nextActive)
    } catch {
      // ignore
    }

    const undoId = newId('undo')
    const commit = async () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      const layerIds = removedLayers.map((l) => l.id)
      if (layerIds.length) await deleteLayers(layerIds)
      const genIds = removedGens.map((g) => g.id)
      if (genIds.length) await deleteGenerations(genIds)
      const assetIds = removedAssets.map((a) => a.id)
      if (assetIds.length) {
        await deleteAssets(assetIds)
        revokeAssetUrls(assetIds)
      }
      await deleteSessionRecord(id)
      const usage = await computeStorageUsage()
      set({ usage })
    }
    const restore = () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      set((s) => {
        const restoredSessions = s.sessions.slice()
        const insertAt = Math.min(Math.max(0, removedIndex), restoredSessions.length)
        restoredSessions.splice(insertAt, 0, removedSession)
        const nextDrafts = removedDraft
          ? { ...s.draftsBySession, [removedSession.id]: removedDraft }
          : s.draftsBySession
        saveDraftsMap(nextDrafts)
        if (prevCompare) saveGlobalCompareItems(prevCompare)
        return {
          sessions: restoredSessions,
          draftsBySession: nextDrafts,
          compareItems: prevCompare ?? s.compareItems,
          layers: [...removedLayers, ...s.layers].sort((a, b) => a.createdAt - b.createdAt),
          generations: [...removedGens, ...s.generations].sort((a, b) => b.createdAt - a.createdAt),
          assets: sortAssetMetas([...removedAssets, ...s.assets]),
          activeSessionId: removedSession.id,
        }
      })
      try {
        localStorage.setItem(ACTIVE_SESSION_KEY, removedSession.id)
      } catch {
        // ignore
      }
    }
    const timer = setTimeout(() => void commit(), 5000)
    set({
      pendingUndo: {
        id: undoId,
        message: tr(
          `已删除会话「${removedSession.title}」`,
          `Deleted session "${removedSession.title}"`,
        ),
        timer,
        restore,
        commit,
      },
    })
  },

  saveProvider(providerInput) {
    const prevProviders = get().providers
    const providers = upsertProvider(providerInput)
    const currentTargets = get().selectedTargets
    let nextTargets = currentTargets.filter((t) =>
      providers.some((p) => p.id === t.providerId && p.models.includes(t.model)),
    )
    // 若这是用户首次新建通道且挂载了模型，自动帮选第一个模型以便开箱即用
    if (prevProviders.length === 0 && nextTargets.length === 0) {
      const first = providers.find((p) => p.models.length > 0)
      if (first) nextTargets = [{ providerId: first.id, model: first.models[0] }]
    }
    saveSelectedTargets(nextTargets)
    set({ providers, selectedTargets: nextTargets })
  },

  deleteProvider(id) {
    const providers = removeProvider(id)
    const nextTargets = get().selectedTargets.filter((t) => t.providerId !== id)
    const nextOrder = get().modelOrder.filter((k) => !k.startsWith(`${id}::`))
    const nextAliases: Record<string, string> = {}
    for (const [k, v] of Object.entries(get().modelAliases)) {
      if (!k.startsWith(`${id}::`)) nextAliases[k] = v
    }
    saveSelectedTargets(nextTargets)
    saveModelOrder(nextOrder)
    saveModelAliases(nextAliases)
    set({
      providers,
      selectedTargets: nextTargets,
      modelOrder: nextOrder,
      modelAliases: nextAliases,
    })
  },

  clearKeys() {
    const providers = clearAllProviderKeys()
    set({ providers })
    get().showToast(
      tr('已清除所有本机保存的 API Key', 'Cleared all locally saved API keys'),
      'info',
    )
  },

  /** 支持彻底取消选中，让已选模型可以为空（[]），并始终保持与胶囊排序一致 */
  toggleModelTarget(target) {
    const state = get()
    const current = state.selectedTargets
    const exists = current.some(
      (t) => t.providerId === target.providerId && t.model === target.model,
    )
    const rawNext = exists
      ? current.filter((t) => !(t.providerId === target.providerId && t.model === target.model))
      : [...current, target]
    const next = sortTargetsByModelOrder(rawNext, state.modelOrder, state.providers)
    saveSelectedTargets(next)
    set({ selectedTargets: next })
  },

  clearSelectedTargets() {
    saveSelectedTargets([])
    set({ selectedTargets: [] })
  },

  setSelectedTargets(targets) {
    const state = get()
    const next = sortTargetsByModelOrder(targets, state.modelOrder, state.providers)
    saveSelectedTargets(next)
    set({ selectedTargets: next })
  },

  setModelOrder(order) {
    const state = get()
    const deduped = [...new Set(order.map((k) => k.trim()).filter(Boolean))]
    saveModelOrder(deduped)
    const nextTargets = sortTargetsByModelOrder(state.selectedTargets, deduped, state.providers)
    saveSelectedTargets(nextTargets)
    set({ modelOrder: deduped, selectedTargets: nextTargets })
  },

  setModelAlias(target, alias) {
    const key = modelTargetKey(target)
    const clean = alias.trim()
    set((s) => {
      const next = { ...s.modelAliases }
      if (clean) next[key] = clean
      else delete next[key]
      saveModelAliases(next)
      return { modelAliases: next }
    })
  },

  setPreferredModelChannel(groupKey, choiceKey) {
    set((s) => {
      if (s.preferredModelChannels[groupKey] === choiceKey) return s
      const next = { ...s.preferredModelChannels, [groupKey]: choiceKey }
      savePreferredModelChannels(next)
      return { preferredModelChannels: next }
    })
  },

  getEffectiveModelParams(target) {
    const state = get()
    const provider = state.providers.find((p) => p.id === target.providerId) || null
    const schema = getModelParamSchema(provider, target.model)
    const saved = state.modelParamsByTarget[modelTargetKey(target)]
    if (saved && Object.keys(saved).length > 0) {
      return { ...schema.defaults, ...saved } as GenerationParams
    }

    // 开启「跨渠道设置沿用」且当前通道尚无独立配置时，按模型命名从其他已配置渠道动态沿用兼容参数
    if (state.crossChannelParamSync) {
      const siblings = findSameNameSiblingTargets(target, state.providers, state.modelAliases)
      if (siblings.length > 0) {
        const selectedKeySet = new Set(state.selectedTargets.map((t) => modelTargetKey(t)))
        const rankMap = buildModelRankMap(state.modelOrder, state.providers)
        const rankedSiblings = siblings.slice().sort((a, b) => {
          const aSel = selectedKeySet.has(modelTargetKey(a)) ? 0 : 1
          const bSel = selectedKeySet.has(modelTargetKey(b)) ? 0 : 1
          if (aSel !== bSel) return aSel - bSel
          return (
            (rankMap.get(modelTargetKey(a)) ?? 99999) - (rankMap.get(modelTargetKey(b)) ?? 99999)
          )
        })
        const targetProtocol = provider ? resolveProtocol(provider) : null
        for (const sib of rankedSiblings) {
          const sibSaved = state.modelParamsByTarget[modelTargetKey(sib)]
          if (!sibSaved || Object.keys(sibSaved).length === 0) continue
          const sibProvider = state.providers.find((p) => p.id === sib.providerId) || null
          const sibSchema = getModelParamSchema(sibProvider, sib.model)
          const sibEffective = { ...sibSchema.defaults, ...sibSaved } as GenerationParams
          const inherited = projectParamsToTargetSchema(
            sibEffective,
            schema,
            { ...schema.defaults } as GenerationParams,
            {
              sameProtocol: Boolean(
                sibProvider && targetProtocol && resolveProtocol(sibProvider) === targetProtocol,
              ),
            },
          )
          return { ...schema.defaults, ...inherited } as GenerationParams
        }
      }
    }

    return { ...schema.defaults } as GenerationParams
  },

  patchModelParams(target, patch) {
    const key = modelTargetKey(target)
    set((s) => {
      const next: Record<string, Partial<GenerationParams>> = {
        ...s.modelParamsByTarget,
        [key]: { ...(s.modelParamsByTarget[key] || {}), ...patch },
      }

      if (s.crossChannelParamSync) {
        const sourceProvider = s.providers.find((p) => p.id === target.providerId) || null
        const sourceProtocol = sourceProvider ? resolveProtocol(sourceProvider) : null
        const sourceSchema = getModelParamSchema(sourceProvider, target.model)
        const sourceEffective = { ...sourceSchema.defaults, ...next[key] } as GenerationParams
        const siblings = findSameNameSiblingTargets(target, s.providers, s.modelAliases)
        for (const sib of siblings) {
          const sibKey = modelTargetKey(sib)
          const sibProvider = s.providers.find((p) => p.id === sib.providerId) || null
          const sibProtocol = sibProvider ? resolveProtocol(sibProvider) : null
          const sibSchema = getModelParamSchema(sibProvider, sib.model)
          const sibPrev = next[sibKey]
          const sibHasSaved = Boolean(sibPrev && Object.keys(sibPrev).length > 0)
          const sibCurrent = { ...sibSchema.defaults, ...(sibPrev || {}) } as GenerationParams
          // 目标通道尚未落盘过配置时，从源通道完整投影一次，避免丢失先前已设的其他参数
          const projected = projectParamsToTargetSchema(
            sibHasSaved ? patch : sourceEffective,
            sibSchema,
            sibCurrent,
            { sameProtocol: Boolean(sourceProtocol && sibProtocol && sourceProtocol === sibProtocol) },
          )
          if (Object.keys(projected).length > 0) {
            next[sibKey] = { ...(sibPrev || {}), ...projected }
          }
        }
      }

      saveModelParamsMap(next)
      return { modelParamsByTarget: next, appliedParamNotice: null }
    })
  },

  resetModelParams(target) {
    const key = modelTargetKey(target)
    set((s) => {
      const next = { ...s.modelParamsByTarget }
      delete next[key]
      if (s.crossChannelParamSync) {
        const siblings = findSameNameSiblingTargets(target, s.providers, s.modelAliases)
        for (const sib of siblings) {
          delete next[modelTargetKey(sib)]
        }
      }
      saveModelParamsMap(next)
      return { modelParamsByTarget: next, appliedParamNotice: null }
    })
  },

  setCrossChannelParamSync(enabled, anchorTarget) {
    saveCrossChannelParamSync(enabled)
    set({ crossChannelParamSync: enabled })
    if (enabled && anchorTarget) {
      const state = get()
      const siblings = findSameNameSiblingTargets(anchorTarget, state.providers, state.modelAliases)
      for (const sib of siblings) {
        get().carryOverModelParams(anchorTarget, sib)
      }
    }
  },

  carryOverModelParams(fromTarget, toTarget) {
    const state = get()
    if (!state.crossChannelParamSync) return
    const fromKey = modelTargetKey(fromTarget)
    const toKey = modelTargetKey(toTarget)
    if (fromKey === toKey) return
    if (!isSameModelByName(fromTarget, toTarget, state.modelAliases)) return

    const fromEffective = state.getEffectiveModelParams(fromTarget)
    const fromProvider = state.providers.find((p) => p.id === fromTarget.providerId) || null
    const toProvider = state.providers.find((p) => p.id === toTarget.providerId) || null
    const toSchema = getModelParamSchema(toProvider, toTarget.model)
    const toSavedPrev = state.modelParamsByTarget[toKey] || {}
    const toCurrent = { ...toSchema.defaults, ...toSavedPrev } as GenerationParams
    const projected = projectParamsToTargetSchema(fromEffective, toSchema, toCurrent, {
      sameProtocol: Boolean(
        fromProvider && toProvider && resolveProtocol(fromProvider) === resolveProtocol(toProvider),
      ),
    })
    if (Object.keys(projected).length === 0) return

    const nextToSaved: Partial<GenerationParams> = { ...toSavedPrev, ...projected }
    const unchanged =
      Object.keys(nextToSaved).length === Object.keys(toSavedPrev).length &&
      (Object.keys(nextToSaved) as Array<keyof GenerationParams>).every(
        (k) => nextToSaved[k] === toSavedPrev[k],
      )
    if (unchanged) return

    const next = {
      ...state.modelParamsByTarget,
      [toKey]: nextToSaved,
    }
    saveModelParamsMap(next)
    set({ modelParamsByTarget: next })
  },

  applyRunParamsToModel(run, layerIndex) {
    const state = get()
    const { providers, modelAliases, modelOrder, selectedTargets, preferredModelChannels } = state
    const rankMap = buildModelRankMap(modelOrder, providers)

    const allChoices: ModelChoiceItem[] = []
    for (const p of providers) {
      for (const m of p.models) {
        allChoices.push({
          providerId: p.id,
          providerName: p.name,
          model: m,
          displayName: resolveModelDisplayName(modelAliases, m, p.id),
          key: modelTargetKey({ providerId: p.id, model: m }),
        })
      }
    }
    allChoices.sort((a, b) => (rankMap.get(a.key) ?? 99999) - (rankMap.get(b.key) ?? 99999))

    // 1) 优先匹配原渠道 + 原模型；若渠道/ID 已变更，按模型规范化命名兜底匹配同名模型
    let matchedChoice =
      allChoices.find((c) => c.providerId === run.providerId && c.model === run.model) || null

    if (!matchedChoice) {
      const runDisplay = resolveModelDisplayName(modelAliases, run.model, run.providerId)
      const normTargets = new Set<string>(
        [
          normalizeModelGroupName(runDisplay),
          normalizeModelGroupName(formatAutoModelShortName(run.model)),
        ].filter(Boolean),
      )
      const nameCandidates = allChoices.filter((c) =>
        normTargets.has(normalizeModelGroupName(c.displayName)),
      )
      if (nameCandidates.length > 0) {
        const selectedSet = new Set(selectedTargets.map((t) => modelTargetKey(t)))
        matchedChoice =
          nameCandidates.find((c) => c.providerId === run.providerId) ||
          nameCandidates.find((c) => run.providerName && c.providerName === run.providerName) ||
          nameCandidates.find((c) => selectedSet.has(c.key)) ||
          nameCandidates[0]
      }
    }

    if (!matchedChoice) {
      state.showToast(
        tr(
          '当前通道列表中已找不到该模型，请先在「管理通道」里添加',
          'Model not found in current channels — add it under Channels first',
        ),
        'warn',
      )
      return { ok: false }
    }

    const target: ModelTarget = {
      providerId: matchedChoice.providerId,
      model: matchedChoice.model,
    }
    const targetKey = matchedChoice.key
    const targetProvider = providers.find((p) => p.id === target.providerId) || null
    const targetSchema = getModelParamSchema(targetProvider, target.model)
    const runProvider = providers.find((p) => p.id === run.providerId) || null
    const sameProtocol = Boolean(
      targetProvider &&
        (run.providerId === target.providerId ||
          (runProvider && resolveProtocol(runProvider) === resolveProtocol(targetProvider))),
    )

    // 连续在同一个模型上试采不同楼层参数时，保留首次借用前的原始基线以便一键彻底撤销
    const existingNotice = state.appliedParamNotice
    const reuseBaseline =
      existingNotice !== null && isSameModelByName(existingNotice.target, target, modelAliases)
    const previousModelParamsByTarget: Record<string, Partial<GenerationParams>> = reuseBaseline
      ? existingNotice.previousModelParamsByTarget
      : Object.fromEntries(
          Object.entries(state.modelParamsByTarget).map(([k, v]) => [k, { ...v }]),
        )
    const previousSelectedTargets: ModelTarget[] = reuseBaseline
      ? existingNotice.previousSelectedTargets
      : selectedTargets.map((t) => ({ ...t }))
    const previousPreferredModelChannels: Record<string, string> = reuseBaseline
      ? existingNotice.previousPreferredModelChannels
      : { ...preferredModelChannels }

    const projected = projectParamsToTargetSchema(
      run.params || {},
      targetSchema,
      { ...targetSchema.defaults } as GenerationParams,
      { sameProtocol },
    )

    const nextParamsMap: Record<string, Partial<GenerationParams>> = {
      ...state.modelParamsByTarget,
      [targetKey]: { ...projected },
    }

    if (state.crossChannelParamSync) {
      const targetProtocol = targetProvider ? resolveProtocol(targetProvider) : null
      const sourceEffective = { ...targetSchema.defaults, ...projected } as GenerationParams
      const siblings = findSameNameSiblingTargets(target, providers, modelAliases)
      for (const sib of siblings) {
        const sibKey = modelTargetKey(sib)
        const sibProvider = providers.find((p) => p.id === sib.providerId) || null
        const sibProtocol = sibProvider ? resolveProtocol(sibProvider) : null
        const sibSchema = getModelParamSchema(sibProvider, sib.model)
        const sibPrev = nextParamsMap[sibKey] || {}
        const sibCurrent = { ...sibSchema.defaults, ...sibPrev } as GenerationParams
        const sibProjected = projectParamsToTargetSchema(sourceEffective, sibSchema, sibCurrent, {
          sameProtocol: Boolean(targetProtocol && sibProtocol && targetProtocol === sibProtocol),
        })
        if (Object.keys(sibProjected).length > 0) {
          nextParamsMap[sibKey] = { ...sibPrev, ...sibProjected }
        }
      }
    }

    // 同步多渠道胶囊的激活渠道，并确保目标模型处于勾选态（不清空其他已选模型）
    let nextPreferred = preferredModelChannels
    let nextSelected = selectedTargets
    let nextOrder = modelOrder

    const groups = groupModelChoicesByName(allChoices, selectedTargets, preferredModelChannels, null)
    const matchedGroup = groups.find((g) => g.choices.some((c) => c.key === targetKey)) || null

    if (matchedGroup && matchedGroup.choices.length > 1) {
      if (preferredModelChannels[matchedGroup.groupKey] !== targetKey) {
        nextPreferred = { ...preferredModelChannels, [matchedGroup.groupKey]: targetKey }
      }
      if (matchedGroup.activeChoice.key !== targetKey) {
        const sw = computeChannelSwitch({
          group: matchedGroup,
          nextChoice: matchedChoice,
          selectedTargets,
          allOrderedKeys: allChoices.map((c) => c.key),
        })
        if (sw.selectionChanged) nextSelected = sw.nextSelectedTargets
        if (sw.orderChanged) nextOrder = sw.nextModelOrder
      }
    }

    if (!nextSelected.some((t) => t.providerId === target.providerId && t.model === target.model)) {
      nextSelected = sortTargetsByModelOrder([...nextSelected, target], nextOrder, providers)
    }

    saveModelParamsMap(nextParamsMap)
    if (nextPreferred !== preferredModelChannels) {
      savePreferredModelChannels(nextPreferred)
    }
    if (nextOrder !== modelOrder) {
      saveModelOrder(nextOrder)
    }
    if (nextSelected !== selectedTargets) {
      saveSelectedTargets(nextSelected)
    }

    const effectiveApplied = { ...targetSchema.defaults, ...projected } as GenerationParams
    const summary = summarizeModelParams(targetSchema, effectiveApplied)

    const notice: AppliedRunParamsNotice = {
      id: newId('apply'),
      runId: run.id,
      layerIndex,
      target,
      providerName: matchedChoice.providerName,
      displayName: matchedChoice.displayName,
      summary,
      previousModelParamsByTarget,
      previousSelectedTargets,
      previousPreferredModelChannels,
      appliedAt: Date.now(),
    }

    set({
      modelParamsByTarget: nextParamsMap,
      preferredModelChannels: nextPreferred,
      modelOrder: nextOrder,
      selectedTargets: nextSelected,
      appliedParamNotice: notice,
    })

    return { ok: true, target }
  },

  undoAppliedRunParams() {
    const state = get()
    const notice = state.appliedParamNotice
    if (!notice) return

    // 过滤已被删除的通道，确保撤销后不会留下无效选中目标
    const validSelected = notice.previousSelectedTargets.filter((t) =>
      state.providers.some((p) => p.id === t.providerId && p.models.includes(t.model)),
    )
    const restoredSelected = sortTargetsByModelOrder(
      validSelected,
      state.modelOrder,
      state.providers,
    )

    saveModelParamsMap(notice.previousModelParamsByTarget)
    saveSelectedTargets(restoredSelected)
    savePreferredModelChannels(notice.previousPreferredModelChannels)

    set({
      modelParamsByTarget: notice.previousModelParamsByTarget,
      selectedTargets: restoredSelected,
      preferredModelChannels: notice.previousPreferredModelChannels,
      appliedParamNotice: null,
    })
  },

  dismissAppliedRunParams() {
    set({ appliedParamNotice: null })
  },

  setFocusedLayer(layerId) {
    set({ focusedLayerId: layerId })
  },

  patchDraft(sessionId, patch) {
    set((s) => {
      const prev = s.draftsBySession[sessionId] || emptyDraft()
      const nextMap = {
        ...s.draftsBySession,
        [sessionId]: { ...prev, ...patch },
      }
      saveDraftsMap(nextMap)
      return {
        draftsBySession: nextMap,
      }
    })
  },

  branchLayerToDraft(layer) {
    const sessionId = get().activeSessionId
    if (!sessionId) return
    get().patchDraft(sessionId, {
      prompt: layer.prompt,
      refImageIds: [...layer.refImageIds],
      markupAssetId: layer.markupAssetId,
      sourceLayerIndex: layer.index,
      sourcePrompt: layer.prompt,
      rootPrompt: layer.rootPrompt || layer.prompt,
    })
    set({ focusedLayerId: null })
    const num = String(layer.index).padStart(2, '0')
    get().showToast(
      tr(`已从 #${num} 承接到新的一层`, `Branched #${num} into a new layer`),
      'success',
    )
  },

  async canAddRefWithoutDuplicate(existingRefIds, candidateAssetId) {
    if (!candidateAssetId) return false
    if (existingRefIds.includes(candidateAssetId)) {
      get().showToast(
        tr('该参考图已在本层中，无需重复添加', 'Reference image is already in this layer'),
        'info',
      )
      return false
    }
    if (existingRefIds.length === 0) return true
    const candidateHash = await ensureAssetSha256(candidateAssetId)
    if (!candidateHash) return true
    const existingHashes = await Promise.all(existingRefIds.map((id) => ensureAssetSha256(id)))
    if (existingHashes.some((h) => h && h === candidateHash)) {
      get().showToast(
        tr('检测到图片内容一致，已跳过重复参考图', 'Identical image detected, skipped duplicate'),
        'info',
      )
      return false
    }
    return true
  },

  async addRefToDraft(sessionId, assetId) {
    const prev = get().draftsBySession[sessionId] || emptyDraft()
    const allowed = await get().canAddRefWithoutDuplicate(prev.refImageIds, assetId)
    if (!allowed) return false
    set((s) => {
      const cur = s.draftsBySession[sessionId] || emptyDraft()
      if (cur.refImageIds.includes(assetId)) return s
      const nextMap = {
        ...s.draftsBySession,
        [sessionId]: { ...cur, refImageIds: [...cur.refImageIds, assetId] },
      }
      saveDraftsMap(nextMap)
      return {
        draftsBySession: nextMap,
      }
    })
    return true
  },

  removeRefFromDraft(sessionId, assetId) {
    set((s) => {
      const prev = s.draftsBySession[sessionId] || emptyDraft()
      const nextRefs = prev.refImageIds.filter((id) => id !== assetId)
      const resetMarkup = prev.refImageIds[0] === assetId ? null : prev.markupAssetId
      const nextMap = {
        ...s.draftsBySession,
        [sessionId]: { ...prev, refImageIds: nextRefs, markupAssetId: resetMarkup },
      }
      saveDraftsMap(nextMap)
      return {
        draftsBySession: nextMap,
      }
    })
  },

  reorderDraftRefs(sessionId, orderedRefIds) {
    let clearedMarkup = false
    set((s) => {
      const prev = s.draftsBySession[sessionId] || emptyDraft()
      if (prev.refImageIds.length <= 1) return s
      const existingSet = new Set(prev.refImageIds)
      const seen = new Set<string>()
      const nextRefs: string[] = []
      for (const id of orderedRefIds) {
        if (existingSet.has(id) && !seen.has(id)) {
          seen.add(id)
          nextRefs.push(id)
        }
      }
      for (const id of prev.refImageIds) {
        if (!seen.has(id)) nextRefs.push(id)
      }
      if (nextRefs.join(',') === prev.refImageIds.join(',')) return s
      const firstChanged = prev.refImageIds[0] !== nextRefs[0]
      if (firstChanged && prev.markupAssetId) clearedMarkup = true
      const nextMap = {
        ...s.draftsBySession,
        [sessionId]: {
          ...prev,
          refImageIds: nextRefs,
          markupAssetId: firstChanged ? null : prev.markupAssetId,
        },
      }
      saveDraftsMap(nextMap)
      return {
        draftsBySession: nextMap,
      }
    })
    if (clearedMarkup) {
      get().showToast(
        tr('首图已变更，原首图标注已清除', 'Primary reference changed; previous mask cleared'),
        'info',
      )
    }
  },

  async uploadMaterialFiles(files, sessionIdOverride) {
    const sessionId = sessionIdOverride || get().activeSessionId
    if (!sessionId || !files.length) return []

    const existingSessionAssets = get().assets.filter(
      (a) => a.sessionId === sessionId && a.source !== 'markup',
    )
    const seenHashes = new Map<string, AssetMeta>()
    for (const a of existingSessionAssets) {
      if (a.sha256) seenHashes.set(a.sha256, a)
    }

    const resultMetas: AssetMeta[] = []
    const created: AssetMeta[] = []
    let skippedDuplicates = 0

    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      const sha256 = await computeBlobSha256(file).catch(() => null)
      if (sha256) {
        let matched = seenHashes.get(sha256)
        if (!matched) {
          for (const cand of existingSessionAssets) {
            if (!cand.sha256 && cand.size === file.size) {
              const h = await ensureAssetSha256(cand.id)
              if (h) seenHashes.set(h, cand)
              if (h === sha256) {
                matched = cand
                break
              }
            }
          }
        }
        if (matched) {
          if (matched.hiddenFromLibrary) {
            let minOrder: number | null = null
            for (const item of get().assets) {
              if (item.sessionId !== sessionId || item.source === 'markup') continue
              if (typeof item.sortOrder === 'number') {
                minOrder = minOrder === null ? item.sortOrder : Math.min(minOrder, item.sortOrder)
              }
            }
            const nextPatch = {
              hiddenFromLibrary: false,
              createdAt: Date.now(),
              ...(minOrder !== null ? { sortOrder: minOrder - 1 } : {}),
            }
            const restoredMeta =
              (await updateAssetMeta(matched.id, nextPatch)) || { ...matched, ...nextPatch }
            seenHashes.set(sha256, restoredMeta)
            set((s) => ({
              assets: sortAssetMetas([
                restoredMeta,
                ...s.assets.filter((a) => a.id !== restoredMeta.id),
              ]),
            }))
            if (!resultMetas.some((m) => m.id === restoredMeta.id)) {
              resultMetas.push(restoredMeta)
            }
            continue
          }
          skippedDuplicates += 1
          if (!resultMetas.some((m) => m.id === matched!.id)) {
            resultMetas.push(matched)
          }
          continue
        }
      }

      const saved = await putAsset({
        blob: file,
        sessionId,
        mime: file.type || 'image/png',
        sha256,
        source: 'reference-uploaded',
      })
      const { blob: _b, ...meta } = saved
      created.push(meta)
      resultMetas.push(meta)
      if (sha256) seenHashes.set(sha256, meta)
    }

    if (created.length) {
      const usage = await computeStorageUsage()
      set((s) => ({
        assets: sortAssetMetas([...created.reverse(), ...s.assets]),
        usage,
      }))
    }
    if (skippedDuplicates > 0) {
      get().showToast(
        created.length > 0
          ? tr(
              `已自动过滤 ${skippedDuplicates} 张相同图片`,
              `Filtered ${skippedDuplicates} duplicate image(s)`,
            )
          : tr(
              '该图片已在当前会话素材中，无需重复添加',
              'Image is already in this session library',
            ),
        'info',
      )
    }
    return resultMetas
  },

  async resolveAssetForSession(sourceAssetId, targetSessionId) {
    if (!sourceAssetId || !targetSessionId) return null
    const existingLocal = get().assets.find(
      (a) => a.id === sourceAssetId && a.sessionId === targetSessionId,
    )
    if (existingLocal) {
      return { asset: existingLocal, createdNew: false }
    }

    const [src] = await getAssets([sourceAssetId])
    if (!src || !src.blob) {
      get().showToast(
        tr('未找到源图片数据，无法导入', 'Source image data unavailable'),
        'warn',
      )
      return null
    }
    if (src.sessionId === targetSessionId) {
      const { blob: _b, ...meta } = src
      return { asset: meta, createdNew: false }
    }

    const sha256 = src.sha256 || (await computeBlobSha256(src.blob).catch(() => null))

    // 在目标工作区独立查重（保持工作区完全隔离，仅匹配目标工作区自己的参考图库）
    const targetRefAssets = get().assets.filter(
      (a) =>
        a.sessionId === targetSessionId &&
        (a.source === 'reference-uploaded' || a.source === 'imported'),
    )
    let targetAsset: AssetMeta | null = null
    if (sha256) {
      targetAsset = targetRefAssets.find((a) => a.sha256 === sha256) || null
      if (!targetAsset) {
        for (const cand of targetRefAssets) {
          if (!cand.sha256 && cand.size === src.blob.size) {
            const h = await ensureAssetSha256(cand.id)
            if (h === sha256) {
              targetAsset = cand
              break
            }
          }
        }
      }
    }

    let createdNew = false
    if (targetAsset) {
      if (targetAsset.hiddenFromLibrary) {
        let minOrder: number | null = null
        for (const item of get().assets) {
          if (item.sessionId !== targetSessionId || item.source === 'markup') continue
          if (typeof item.sortOrder === 'number') {
            minOrder = minOrder === null ? item.sortOrder : Math.min(minOrder, item.sortOrder)
          }
        }
        const nextPatch = {
          hiddenFromLibrary: false,
          createdAt: Date.now(),
          ...(minOrder !== null ? { sortOrder: minOrder - 1 } : {}),
        }
        const restored =
          (await updateAssetMeta(targetAsset.id, nextPatch)) || { ...targetAsset, ...nextPatch }
        targetAsset = restored
        set((s) => ({
          assets: sortAssetMetas([restored, ...s.assets.filter((a) => a.id !== restored.id)]),
        }))
        createdNew = true
      }
    } else {
      const saved = await putAsset({
        blob: src.blob,
        sessionId: targetSessionId,
        mime: src.mime || src.blob.type || 'image/png',
        width: src.width,
        height: src.height,
        sha256,
        source: 'imported',
      })
      const { blob: _b, ...meta } = saved
      targetAsset = meta
      createdNew = true
      const usage = await computeStorageUsage()
      set((s) => ({
        assets: sortAssetMetas([meta, ...s.assets]),
        usage,
      }))
    }

    return { asset: targetAsset, createdNew }
  },

  async importAssetToSessionAsRef(sourceAssetId, targetSessionId) {
    if (!sourceAssetId || !targetSessionId) return null
    const targetSession = get().sessions.find((s) => s.id === targetSessionId)
    if (!targetSession) return null

    const resolved = await get().resolveAssetForSession(sourceAssetId, targetSessionId)
    if (!resolved) return null
    const { asset: targetAsset, createdNew } = resolved
    const sha256 = targetAsset.sha256 || (await ensureAssetSha256(targetAsset.id))

    // 同步挂入目标工作区的新层草稿参考图（按 ID 与 SHA-256 严格去重，不弹无关重复提示）
    const prevDraft = get().draftsBySession[targetSessionId] || emptyDraft()
    let alreadyInDraft = prevDraft.refImageIds.includes(targetAsset.id)
    if (!alreadyInDraft && sha256 && prevDraft.refImageIds.length > 0) {
      const existingHashes = await Promise.all(
        prevDraft.refImageIds.map((id) => ensureAssetSha256(id)),
      )
      alreadyInDraft = existingHashes.some((h) => !!h && h === sha256)
    }

    if (!alreadyInDraft) {
      const importedId = targetAsset.id
      set((s) => {
        const cur = s.draftsBySession[targetSessionId] || emptyDraft()
        if (cur.refImageIds.includes(importedId)) return s
        const nextMap = {
          ...s.draftsBySession,
          [targetSessionId]: { ...cur, refImageIds: [...cur.refImageIds, importedId] },
        }
        saveDraftsMap(nextMap)
        return { draftsBySession: nextMap }
      })
    }

    const label = formatSessionTitle(targetSession.title)
    if (createdNew || !alreadyInDraft) {
      get().showToast(
        tr(`已导入为「${label}」的参考图`, `Imported as reference into "${label}"`),
        'success',
      )
    } else {
      get().showToast(
        tr(`该图已在「${label}」的参考图中`, `Already in "${label}" references`),
        'info',
      )
    }

    return targetAsset
  },

  async saveMarkupBlob(blob, sessionIdOverride) {
    const sessionId = sessionIdOverride || get().activeSessionId
    const saved = await putAsset({
      blob,
      sessionId,
      mime: 'image/png',
      source: 'markup',
    })
    const { blob: _b, ...meta } = saved
    const usage = await computeStorageUsage()
    set((s) => ({
      assets: [meta, ...s.assets],
      usage,
    }))
    return meta
  },

  async toggleFavorite(assetId) {
    const updated = await toggleAssetFavorite(assetId)
    if (!updated) return
    set((s) => ({
      assets: s.assets.map((a) => (a.id === assetId ? updated : a)),
    }))
  },

  async reorderSessionAssets(sessionId, orderedVisibleIds) {
    if (!sessionId || orderedVisibleIds.length <= 1) return
    set((s) => {
      const sessionNonMarkup = s.assets.filter(
        (a) => a.sessionId === sessionId && a.source !== 'markup',
      )
      const merged = mergeReorderedSessionAssets(sessionNonMarkup, orderedVisibleIds)
      const updatedById = new Map(merged.map((a) => [a.id, a]))
      return {
        assets: sortAssetMetas(s.assets.map((a) => updatedById.get(a.id) ?? a)),
      }
    })
    await saveSessionAssetOrder(sessionId, orderedVisibleIds)
  },

  async deleteAssetWithUndo(assetId) {
    const state = get()
    const target = state.assets.find((a) => a.id === assetId)
    if (!target) return
    if (state.pendingUndo) {
      clearTimeout(state.pendingUndo.timer)
      await state.pendingUndo.commit()
    }

    const freshState = get()
    const freshTarget = freshState.assets.find((a) => a.id === assetId) || target
    const { nextCompareItems, prevCompare, nextCompare } = pruneGlobalCompareAssets(
      freshState.compareItems,
      new Set([assetId]),
    )
    if (nextCompare) saveGlobalCompareItems(nextCompare)

    const prevDraft = freshState.draftsBySession[freshTarget.sessionId]
    const draftHadAsset = Boolean(
      prevDraft &&
        (prevDraft.refImageIds.includes(assetId) || prevDraft.markupAssetId === assetId),
    )
    const nextDraft =
      draftHadAsset && prevDraft
        ? {
            ...prevDraft,
            refImageIds: prevDraft.refImageIds.filter((id) => id !== assetId),
            markupAssetId:
              prevDraft.refImageIds[0] === assetId || prevDraft.markupAssetId === assetId
                ? null
                : prevDraft.markupAssetId,
          }
        : null
    const nextDraftsMap =
      nextDraft
        ? { ...freshState.draftsBySession, [freshTarget.sessionId]: nextDraft }
        : freshState.draftsBySession
    if (nextDraft) saveDraftsMap(nextDraftsMap)

    const keepForHistory = isAssetReferencedByHistory(
      assetId,
      freshState.layers,
      freshState.generations,
    )

    set((s) => ({
      assets: keepForHistory
        ? s.assets.map((a) => (a.id === assetId ? { ...a, hiddenFromLibrary: true } : a))
        : s.assets.filter((a) => a.id !== assetId),
      compareItems: nextCompareItems,
      draftsBySession: nextDraftsMap,
    }))

    const undoId = newId('undo')
    let settled = false
    const commit = async () => {
      if (settled) return
      settled = true
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      const cur = get()
      if (isAssetReferencedByHistory(assetId, cur.layers, cur.generations)) {
        // 仍被历史层引用时仅从底栏隐藏，保留底层原图与缓存 URL，避免历史层参考图变成裂图占位
        await updateAssetMeta(assetId, { hiddenFromLibrary: true })
        set((s) => ({
          assets: s.assets.map((a) =>
            a.id === assetId ? { ...a, hiddenFromLibrary: true } : a,
          ),
        }))
      } else {
        await deleteAssets([assetId])
        revokeAssetUrls([assetId])
        set((s) => ({
          assets: s.assets.filter((a) => a.id !== assetId),
        }))
      }
      const usage = await computeStorageUsage()
      set({ usage })
    }
    const restore = () => {
      if (settled) return
      settled = true
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      set((s) => {
        const restoredDrafts =
          draftHadAsset && prevDraft
            ? { ...s.draftsBySession, [freshTarget.sessionId]: prevDraft }
            : s.draftsBySession
        if (draftHadAsset && prevDraft) saveDraftsMap(restoredDrafts)
        if (prevCompare) saveGlobalCompareItems(prevCompare)
        return {
          assets: sortAssetMetas([
            freshTarget,
            ...s.assets.filter((a) => a.id !== freshTarget.id),
          ]),
          compareItems: prevCompare ?? s.compareItems,
          draftsBySession: restoredDrafts,
        }
      })
    }
    const timer = setTimeout(() => void commit(), 5000)
    set({
      pendingUndo: {
        id: undoId,
        message: tr('已删除 1 张素材', 'Deleted 1 asset'),
        timer,
        restore,
        commit,
      },
    })
  },

  async generateInLayer({
    sessionId: sidOverride,
    layerId: existingLayerId,
    prompt,
    rootPrompt,
    refImageIds,
    markupAssetId = null,
    targets: targetOverride,
    params: paramsOverride,
  }) {
    const state = get()
    const sessionId = sidOverride || state.activeSessionId
    const cleanPrompt = prompt.trim()
    const effectiveRootPrompt = (rootPrompt || cleanPrompt).trim()
    const targets = targetOverride ?? state.selectedTargets

    const maybeAutoTitleSession = () => {
      const latest = get()
      const currentSession = latest.sessions.find((s) => s.id === sessionId)
      const isFirstLayer = !state.layers.some((l) => l.sessionId === sessionId)
      if (
        currentSession &&
        isDefaultSessionTitle(currentSession.title) &&
        cleanPrompt &&
        isFirstLayer
      ) {
        void get().renameSession(sessionId, cleanPrompt.replace(/\s+/g, ' '))
      } else if (currentSession) {
        void saveSession(currentSession)
      }
    }

    // 选择模型为空时：直接创建一个干净的 LayerRecord 空层（不发任何接口请求）
    if (!targets.length) {
      if (existingLayerId) {
        state.showToast(
          tr(
            '当前未选择模型，请先在底部勾选至少一个模型再追加',
            'No model selected. Select at least one model below to run.',
          ),
          'info',
        )
        return { ok: false }
      }
      if (!cleanPrompt && refImageIds.length === 0) {
        state.showToast(
          tr('请输入提示词或添加参考图', 'Enter a prompt or add a reference image'),
          'warn',
        )
        return { ok: false }
      }
      const createdLayer = await createLayer({
        sessionId,
        prompt: cleanPrompt,
        rootPrompt: effectiveRootPrompt,
        refImageIds: [...refImageIds],
        markupAssetId,
      })
      set((s) => ({ layers: [...s.layers, createdLayer] }))
      maybeAutoTitleSession()
      state.showToast(
        tr('已创建空层（未选模型，不发起生图请求）', 'Created empty draft layer (no model selected)'),
        'info',
      )
      return { ok: true, layerId: createdLayer.id }
    }

    const allowsPromptlessTask =
      refImageIds.length > 0 &&
      targets.every((t) =>
        supportsPromptlessTask(t.model, {
          ...state.getEffectiveModelParams(t),
          ...(paramsOverride || {}),
        }),
      )

    if (!cleanPrompt && !allowsPromptlessTask) {
      state.showToast(tr('请先输入提示词', 'Please enter a prompt first'), 'warn')
      return { ok: false }
    }
    const firstTask =
      paramsOverride?.imageTask ||
      (targets[0] ? state.getEffectiveModelParams(targets[0]).imageTask : '')
    const layerDisplayPrompt =
      cleanPrompt ||
      (firstTask === 'LAYER_DECOMPOSITION'
        ? tr('多图层元素拆解', 'Layer Decomposition')
        : tr('无损超分 (Nano Banana 3)', 'Lossless Upscale (Nano Banana 3)'))

    const validRuns = targets
      .map((t) => ({ target: t, provider: state.providers.find((p) => p.id === t.providerId) }))
      .filter((x): x is { target: ModelTarget; provider: ProviderConfig } => !!x.provider)

    if (!validRuns.length) {
      state.showToast(
        tr('所选模型的接口通道不存在，请检查通道设置', 'Provider channel not found. Check settings.'),
        'error',
      )
      return { ok: false }
    }

    const missingKeyProvider = validRuns.find((x) => !x.provider.apiKey.trim())
    if (missingKeyProvider) {
      state.showToast(
        tr(
          `通道「${missingKeyProvider.provider.name}」尚未填写 API Key`,
          `API key is missing for channel "${missingKeyProvider.provider.name}"`,
        ),
        'warn',
      )
      return { ok: false }
    }

    const refAssets = refImageIds.length ? await getAssets(refImageIds) : []
    if (refAssets.length !== refImageIds.length) {
      state.showToast(
        tr('部分参考图已丢失，请重新选择参考图', 'Some reference images are missing. Please reselect.'),
        'error',
      )
      return { ok: false }
    }
    const refImages: RefImageInput[] = refAssets
      .filter((a) => !!a.blob)
      .map((a) => ({ blob: a.blob!, mime: a.mime, width: a.width, height: a.height }))

    let markup: RefImageInput | null = null
    if (markupAssetId && refImages.length) {
      const mList = await getAssets([markupAssetId])
      if (mList[0]?.blob) {
        markup = {
          blob: mList[0].blob,
          mime: mList[0].mime,
          width: mList[0].width,
          height: mList[0].height,
        }
      }
    }

    let layerId = existingLayerId || ''
    if (!layerId) {
      const createdLayer = await createLayer({
        sessionId,
        prompt: layerDisplayPrompt,
        rootPrompt: effectiveRootPrompt || layerDisplayPrompt,
        refImageIds: [...refImageIds],
        markupAssetId,
      })
      layerId = createdLayer.id
      set((s) => ({ layers: [...s.layers, createdLayer] }))
    }
    maybeAutoTitleSession()

    // 并行启动所有选中模型：每个模型完全使用自己独立保存的专属参数
    const runPromises = validRuns.map(async ({ target, provider }) => {
      const baseModelParams = get().getEffectiveModelParams(target)
      const mergedParams: GenerationParams = {
        ...baseModelParams,
        ...(paramsOverride || {}),
      }

      const controller = new AbortController()
      const gen = await createGeneration({
        sessionId,
        layerId,
        prompt: layerDisplayPrompt,
        rootPrompt: effectiveRootPrompt || layerDisplayPrompt,
        refImageIds: [...refImageIds],
        markupAssetId,
        providerId: provider.id,
        providerName: provider.name,
        model: target.model,
        params: mergedParams,
        statusMessage: tr('生成中…', 'Generating…'),
      })

      set((s) => ({
        generations: [gen, ...s.generations],
        activeTasks: {
          ...s.activeTasks,
          [gen.id]: { genId: gen.id, sessionId, layerId, controller },
        },
      }))

      const createdAssetIds: string[] = []
      try {
        const result = await generateImages({
          provider,
          model: target.model,
          prompt: cleanPrompt,
          refImages,
          markup,
          params: mergedParams,
          signal: controller.signal,
        })

        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')

        if (!result.images.length) {
          const emptyRec = await updateGeneration(gen.id, {
            status: 'empty',
            rawResponseSnippet: result.snippet,
            elapsedMs: Date.now() - gen.createdAt,
          })
          if (emptyRec) {
            set((s) => ({
              generations: s.generations.map((g) => (g.id === gen.id ? emptyRec : g)),
            }))
          }
          return
        }

        const outputImageIds: string[] = []
        const returnedMimes = new Set<string>()
        const newMetas: AssetMeta[] = []

        for (const img of result.images) {
          if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
          const blob = await toBlob(img, controller.signal)
          returnedMimes.add(blob.type)
          if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
          const saved = await putAsset({
            blob,
            sessionId,
            mime: blob.type,
            source: 'generated',
          })
          createdAssetIds.push(saved.id)
          outputImageIds.push(saved.id)
          const { blob: _b, ...meta } = saved
          newMetas.push(meta)
        }

        const requestedN = Math.max(1, Number(mergedParams.n) || 1)
        const partial = requestedN > 1 && outputImageIds.length < requestedN
        const wrongFormat =
          !!result.requestedFormat &&
          [...returnedMimes].some((m) => m !== imageMimeType(result.requestedFormat))

        const noteParts: string[] = []
        if (partial) {
          noteParts.push(
            tr(
              `请求 ${requestedN} 张，实际返回 ${outputImageIds.length} 张`,
              `Requested ${requestedN}, received ${outputImageIds.length}`,
            ),
          )
        }
        if (result.warnings?.length) {
          noteParts.push(...result.warnings)
        }

        const doneRec = await updateGeneration(gen.id, {
          status: 'success',
          outputImageIds,
          elapsedMs: Date.now() - gen.createdAt,
          revisedPrompt: result.revisedPrompt || null,
          partialNote: noteParts.length ? noteParts.join(' · ') : null,
          formatNote: wrongFormat
            ? tr(
                `请求 ${result.requestedFormat!.toUpperCase()}，实际返回 ${[...returnedMimes]
                  .map((m) => imageExtension(m).toUpperCase())
                  .join(' / ')}`,
                `Requested ${result.requestedFormat!.toUpperCase()}, received ${[...returnedMimes]
                  .map((m) => imageExtension(m).toUpperCase())
                  .join(' / ')}`,
              )
            : null,
        })

        if (!doneRec) {
          if (createdAssetIds.length) await deleteAssets(createdAssetIds)
          return
        }

        const usage = await computeStorageUsage()
        set((s) => ({
          generations: s.generations.map((g) => (g.id === gen.id ? doneRec : g)),
          assets: sortAssetMetas([...newMetas.reverse(), ...s.assets]),
          usage,
        }))
      } catch (err) {
        if (createdAssetIds.length) {
          await deleteAssets(createdAssetIds).catch(() => {})
        }
        const aborted =
          controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')
        const message = aborted
          ? tr('已取消生成', 'Cancelled')
          : err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : String(err)
        const failRec = await updateGeneration(gen.id, {
          status: 'failed',
          error: message,
          errorDetail: err instanceof ApiError ? err.detail : null,
          failureCategory: aborted ? 'cancelled' : err instanceof ApiError ? err.category : 'unknown',
          elapsedMs: Date.now() - gen.createdAt,
        })
        if (failRec) {
          set((s) => ({
            generations: s.generations.map((g) => (g.id === gen.id ? failRec : g)),
          }))
        }
      } finally {
        set((s) => {
          const { [gen.id]: _drop, ...rest } = s.activeTasks
          return { activeTasks: rest }
        })
      }
    })

    void Promise.allSettled(runPromises)
    return { ok: true, layerId }
  },

  cancelRun(genId) {
    const task = get().activeTasks[genId]
    if (!task) return
    try {
      task.controller.abort()
    } catch {
      // ignore
    }
  },

  async retryRun(genId) {
    const state = get()
    const gen = state.generations.find((g) => g.id === genId)
    if (!gen) return
    const provider =
      state.providers.find((p) => p.id === gen.providerId) ||
      state.providers.find((p) => p.models.includes(gen.model)) ||
      state.providers[0]
    if (!provider) {
      state.showToast(tr('未找到对应的接口通道', 'Matching provider channel not found'), 'warn')
      return
    }
    await state.generateInLayer({
      sessionId: gen.sessionId,
      layerId: gen.layerId,
      prompt: gen.prompt,
      rootPrompt: gen.rootPrompt,
      refImageIds: gen.refImageIds,
      markupAssetId: gen.markupAssetId,
      targets: [{ providerId: provider.id, model: gen.model }],
      params: gen.params,
    })
  },

  /**
   * 删除某层里的单张成品图：
   * - 若该次输出有多张图，仅移除这一张；
   * - 若该次输出只剩这一张图，直接移除整条输出（若本层仅剩这一条输出，整层同步移除）。
   */
  async deleteOutputImageWithUndo(genId, assetId) {
    const state = get()
    const record = state.generations.find((g) => g.id === genId)
    if (!record) return
    const remainingIds = record.outputImageIds.filter((id) => id !== assetId)
    if (remainingIds.length === 0) {
      await state.deleteRunWithUndo(genId)
      return
    }

    if (state.pendingUndo) {
      clearTimeout(state.pendingUndo.timer)
      await state.pendingUndo.commit()
    }

    const updatedRecord: GenerationRecord = { ...record, outputImageIds: remainingIds }
    const { nextCompareItems, prevCompare, nextCompare } = pruneGlobalCompareAssets(
      state.compareItems,
      new Set([assetId]),
    )
    if (nextCompare) saveGlobalCompareItems(nextCompare)

    set((s) => ({
      generations: s.generations.map((g) => (g.id === genId ? updatedRecord : g)),
      compareItems: nextCompareItems,
    }))

    const undoId = newId('undo')
    const commit = async () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      await updateGeneration(genId, { outputImageIds: remainingIds })
      const cur = get()
      if (canDeleteSingleOutputAsset(assetId, cur.generations, cur.assets, cur.layers)) {
        await deleteAssets([assetId])
        revokeAssetUrls([assetId])
        set((s) => ({ assets: s.assets.filter((a) => a.id !== assetId) }))
      }
      const usage = await computeStorageUsage()
      set({ usage })
    }
    const restore = () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      if (prevCompare) saveGlobalCompareItems(prevCompare)
      set((s) => ({
        generations: s.generations.map((g) => (g.id === genId ? record : g)),
        compareItems: prevCompare ?? s.compareItems,
      }))
    }
    const timer = setTimeout(() => void commit(), 5000)
    set({
      pendingUndo: {
        id: undoId,
        message: tr('已移除该张图片', 'Removed 1 image'),
        timer,
        restore,
        commit,
      },
    })
  },

  async deleteRunWithUndo(genId) {
    const state = get()
    state.cancelRun(genId)
    const record = state.generations.find((g) => g.id === genId)
    if (!record) return

    // 若这是该层唯一一条生成记录，按交互约定整层一并移除
    const siblingRuns = state.generations.filter(
      (g) => g.layerId === record.layerId && g.id !== genId,
    )
    if (siblingRuns.length === 0) {
      await state.deleteLayerWithUndo(record.layerId)
      return
    }

    if (state.pendingUndo) {
      clearTimeout(state.pendingUndo.timer)
      await state.pendingUndo.commit()
    }
    const allBefore = state.generations
    const { nextCompareItems, prevCompare, nextCompare } = pruneGlobalCompareAssets(
      state.compareItems,
      new Set(record.outputImageIds),
    )
    if (nextCompare) saveGlobalCompareItems(nextCompare)

    set((s) => ({
      generations: s.generations.filter((g) => g.id !== genId),
      compareItems: nextCompareItems,
    }))

    const undoId = newId('undo')
    const commit = async () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      const cur = get()
      const deletable = collectDeletableOutputs([genId], allBefore, cur.assets, cur.layers)
      await deleteGenerations([genId])
      if (deletable.length) {
        await deleteAssets(deletable)
        revokeAssetUrls(deletable)
        set((s) => ({ assets: s.assets.filter((a) => !deletable.includes(a.id)) }))
      }
      const usage = await computeStorageUsage()
      set({ usage })
    }
    const restore = () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      if (prevCompare) saveGlobalCompareItems(prevCompare)
      set((s) => ({
        generations: [record, ...s.generations].sort((a, b) => b.createdAt - a.createdAt),
        compareItems: prevCompare ?? s.compareItems,
      }))
    }
    const timer = setTimeout(() => void commit(), 5000)
    set({
      pendingUndo: {
        id: undoId,
        message: tr(
          `已删除「${record.model || '生成结果'}」`,
          `Deleted "${record.model || 'output'}"`,
        ),
        timer,
        restore,
        commit,
      },
    })
  },

  async deleteLayerWithUndo(layerId) {
    const state = get()
    const targetLayer = state.layers.find((l) => l.id === layerId)
    const layerGens = state.generations.filter((g) => g.layerId === layerId)
    if (!targetLayer && !layerGens.length) return

    for (const g of layerGens) state.cancelRun(g.id)
    if (state.pendingUndo) {
      clearTimeout(state.pendingUndo.timer)
      await state.pendingUndo.commit()
    }

    const allGensBefore = state.generations
    const allLayersBefore = state.layers
    const deletingIds = layerGens.map((g) => g.id)
    const removedOutputs = new Set(layerGens.flatMap((g) => g.outputImageIds))

    const { nextCompareItems, prevCompare, nextCompare } = pruneGlobalCompareAssets(
      state.compareItems,
      removedOutputs,
    )
    if (nextCompare) saveGlobalCompareItems(nextCompare)

    set((s) => ({
      layers: s.layers.filter((l) => l.id !== layerId),
      generations: s.generations.filter((g) => g.layerId !== layerId),
      compareItems: nextCompareItems,
      focusedLayerId: s.focusedLayerId === layerId ? null : s.focusedLayerId,
    }))

    const undoId = newId('undo')
    const commit = async () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      const deletable = collectDeletableOutputs(
        deletingIds,
        allGensBefore,
        get().assets,
        allLayersBefore,
        [layerId],
      )
      await Promise.all([
        deleteLayers([layerId]),
        deletingIds.length ? deleteGenerations(deletingIds) : Promise.resolve(),
      ])
      if (deletable.length) {
        await deleteAssets(deletable)
        revokeAssetUrls(deletable)
        set((s) => ({ assets: s.assets.filter((a) => !deletable.includes(a.id)) }))
      }
      const usage = await computeStorageUsage()
      set({ usage })
    }
    const restore = () => {
      if (get().pendingUndo?.id === undoId) set({ pendingUndo: null })
      if (prevCompare) saveGlobalCompareItems(prevCompare)
      set((s) => ({
        layers: targetLayer
          ? [...s.layers, targetLayer].sort((a, b) => a.createdAt - b.createdAt)
          : s.layers,
        generations: [...layerGens, ...s.generations].sort((a, b) => b.createdAt - a.createdAt),
        compareItems: prevCompare ?? s.compareItems,
      }))
    }
    const timer = setTimeout(() => void commit(), 5000)
    set({
      pendingUndo: {
        id: undoId,
        message: tr('已删除整层', 'Deleted layer'),
        timer,
        restore,
        commit,
      },
    })
  },

  setCompareOpen(open) {
    set({ compareOpen: open })
  },

  async addToCompare(item) {
    const state = get()
    const existing = state.compareItems
    if (existing.some((x) => x.assetId === item.assetId)) {
      set({ compareOpen: true })
      state.showToast(tr('该图片已在右侧对比区中', 'Already in Compare panel'), 'info')
      return
    }
    const nextItem: CompareItem = {
      ...item,
      sessionId: item.sessionId || state.activeSessionId,
      id: newId('cmp'),
      addedAt: Date.now(),
    }
    const nextItems = [...existing, nextItem]
    const mobileOverlay = isMobileCompareOverlayViewport()
    saveGlobalCompareItems(nextItems)
    set((s) => ({
      compareOpen: mobileOverlay ? s.compareOpen : true,
      compareItems: nextItems,
    }))
    if (mobileOverlay && !state.compareOpen) {
      state.showToast(tr('已加入右上角对比台', 'Added to Compare'), 'success')
    }
  },

  async removeFromCompare(itemId) {
    const nextItems = get().compareItems.filter((x) => x.id !== itemId)
    saveGlobalCompareItems(nextItems)
    set({ compareItems: nextItems })
  },

  async clearCompare() {
    saveGlobalCompareItems([])
    set({ compareItems: [] })
  },

  jumpToSource({ sessionId, layerId, assetId, generationId }) {
    if (sessionId && sessionId !== get().activeSessionId) {
      get().selectSession(sessionId)
    }
    set({
      jumpSignal: {
        token: Date.now(),
        layerId,
        assetId,
        generationId,
      },
    })
  },

  async triggerUndo() {
    const pending = get().pendingUndo
    if (!pending) return
    clearTimeout(pending.timer)
    await pending.restore()
  },

  async clearAllData() {
    const state = get()
    for (const task of Object.values(state.activeTasks)) {
      try {
        task.controller.abort()
      } catch {
        // ignore
      }
    }
    await Promise.all([
      clearAllLayers(),
      clearAllGenerations(),
      clearAllAssets(),
      clearAllSessions(),
    ])
    revokeAllAssetUrls()
    const fresh = await repoCreateSession(tr('新会话', 'New Session'))
    const usage = await computeStorageUsage()
    saveDraftsMap({})
    saveGlobalCompareItems([])
    set({
      sessions: [fresh],
      activeSessionId: fresh.id,
      layers: [],
      generations: [],
      assets: [],
      compareItems: [],
      activeTasks: {},
      draftsBySession: {},
      focusedLayerId: null,
      appliedParamNotice: null,
      usage,
    })
    get().showToast(
      tr(
        '已清空所有本地图片与历史（通道配置已保留）',
        'Cleared all local images & history (channels preserved)',
      ),
      'info',
    )
  },
}))
