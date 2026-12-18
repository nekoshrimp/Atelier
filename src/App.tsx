import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Columns2,
  Loader2,
  Menu,
  RotateCcw,
  X,
} from 'lucide-react'
import { useStudioStore } from './store/useStudioStore'
import { useI18n } from './lib/useI18n'
import { tr } from './lib/i18n'
import {
  consumeLayerRefCommands,
  deriveSessionLayers,
  enqueueLayerRefCommand,
  pruneLayerRefCommands,
  type LayerRefCommand,
} from './lib/layers'
import { SessionSidebar } from './components/SessionSidebar'
import { LayerCard } from './components/LayerCard'
import { DraftLayerCard } from './components/DraftLayerCard'
import { BottomDock } from './components/BottomDock'
import { ComparePanel } from './components/ComparePanel'
import { ProviderModal } from './components/ProviderModal'
import { BackupModal } from './components/BackupModal'
import { LightboxModal } from './components/LightboxModal'
import { MarkupModal } from './components/MarkupModal'

const EMPTY_LAYER_REF_COMMANDS: LayerRefCommand[] = []

export function App() {
  const initialized = useStudioStore((s) => s.initialized)
  const bootError = useStudioStore((s) => s.bootError)
  const init = useStudioStore((s) => s.init)
  const sessions = useStudioStore((s) => s.sessions)
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const rawLayers = useStudioStore((s) => s.layers)
  const generations = useStudioStore((s) => s.generations)
  const focusedLayerId = useStudioStore((s) => s.focusedLayerId)
  const compareItems = useStudioStore((s) => s.compareItems)
  const compareOpen = useStudioStore((s) => s.compareOpen)
  const jumpSignal = useStudioStore((s) => s.jumpSignal)
  const toast = useStudioStore((s) => s.toast)
  const pendingUndo = useStudioStore((s) => s.pendingUndo)

  const setFocusedLayer = useStudioStore((s) => s.setFocusedLayer)
  const setCompareOpen = useStudioStore((s) => s.setCompareOpen)
  const addRefToDraft = useStudioStore((s) => s.addRefToDraft)
  const removeRefFromDraft = useStudioStore((s) => s.removeRefFromDraft)
  const resolveAssetForSession = useStudioStore((s) => s.resolveAssetForSession)
  const uploadMaterialFiles = useStudioStore((s) => s.uploadMaterialFiles)
  const saveMarkupBlob = useStudioStore((s) => s.saveMarkupBlob)
  const addToCompare = useStudioStore((s) => s.addToCompare)
  const triggerUndo = useStudioStore((s) => s.triggerUndo)
  const clearToast = useStudioStore((s) => s.clearToast)
  const showToast = useStudioStore((s) => s.showToast)
  const { isEn, t, sessionTitle } = useI18n()

  const [providersOpen, setProvidersOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [preview, setPreview] = useState<{ assetId: string; list: string[] } | null>(null)
  const [markupDialog, setMarkupDialog] = useState<{
    baseAssetId: string
    existingMarkupId: string | null
    onSaved: (markupId: string) => void
  } | null>(null)
  const [flashedLayerId, setFlashedLayerId] = useState<string | null>(null)
  const [incomingRefQueue, setIncomingRefQueue] = useState<LayerRefCommand[]>([])
  const refSeq = useRef(0)
  const lastMaterialPickRef = useRef<
    | {
        kind: 'draft'
        sessionId: string
        assetId: string
        addedPromise: Promise<boolean>
        at: number
      }
    | {
        kind: 'layer'
        layerId: string
        assetId: string
        seq: number
        at: number
      }
    | null
  >(null)
  const streamEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || [])
      const files = items
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => !!f)
      if (!files.length) return
      e.preventDefault()
      const uploaded = await uploadMaterialFiles(files)
      for (const a of uploaded) {
        handlePickMaterial(a.id)
      }
      if (uploaded.length) {
        showToast(
          tr(
            `已粘贴 ${uploaded.length} 张参考图`,
            `Pasted ${uploaded.length} reference image(s)`,
          ),
          'success',
        )
      }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [focusedLayerId, activeSessionId])

  // 全局 Ctrl/Cmd+Z 快捷触发删除撤销（不拦截输入框原生撤销）
  useEffect(() => {
    if (!pendingUndo) return
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        void triggerUndo()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [pendingUndo, triggerUndo])

  useEffect(() => {
    if (!jumpSignal?.layerId) return
    const targetId = jumpSignal.layerId
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-layer-id="${targetId}"]`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setFlashedLayerId(targetId)
        setTimeout(() => setFlashedLayerId((cur) => (cur === targetId ? null : cur)), 1350)
      }
    })
  }, [jumpSignal])

  const currentSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId),
    [sessions, activeSessionId],
  )

  const layers = useMemo(
    () => deriveSessionLayers(rawLayers, generations, activeSessionId),
    [rawLayers, generations, activeSessionId],
  )

  useEffect(() => {
    const validLayerIds = new Set(layers.map((l) => l.layerId))
    setIncomingRefQueue((prev) => pruneLayerRefCommands(prev, validLayerIds))
  }, [layers])

  const incomingRefCommandsByLayer = useMemo(() => {
    const map = new Map<string, LayerRefCommand[]>()
    for (const cmd of incomingRefQueue) {
      let list = map.get(cmd.targetLayerId)
      if (!list) {
        list = []
        map.set(cmd.targetLayerId, list)
      }
      list.push(cmd)
    }
    return map
  }, [incomingRefQueue])

  const handleConsumeIncomingRefCommands = useCallback((seqs: number[]) => {
    if (!seqs.length) return
    setIncomingRefQueue((prev) => consumeLayerRefCommands(prev, seqs))
  }, [])

  const compareCount = compareItems.length

  const handlePickMaterial = (assetId: string) => {
    const state = useStudioStore.getState()
    const targetSessionId = state.activeSessionId
    const targetLayerIdAtPick = state.focusedLayerId
    const dispatchForSessionAsset = (resolvedAssetId: string) => {
      const latest = useStudioStore.getState()
      if (latest.activeSessionId !== targetSessionId) return
      const latestLayers = deriveSessionLayers(
        latest.layers,
        latest.generations,
        targetSessionId,
      )
      const effectiveLayerId =
        targetLayerIdAtPick && latestLayers.some((l) => l.layerId === targetLayerIdAtPick)
          ? targetLayerIdAtPick
          : latest.focusedLayerId && latestLayers.some((l) => l.layerId === latest.focusedLayerId)
            ? latest.focusedLayerId
            : null
      if (effectiveLayerId) {
        refSeq.current += 1
        const seq = refSeq.current
        lastMaterialPickRef.current = {
          kind: 'layer',
          layerId: effectiveLayerId,
          assetId: resolvedAssetId,
          seq,
          at: Date.now(),
        }
        setIncomingRefQueue((prev) =>
          enqueueLayerRefCommand(prev, {
            seq,
            targetLayerId: effectiveLayerId,
            assetId: resolvedAssetId,
            action: 'add',
          }),
        )
      } else {
        const addedPromise = addRefToDraft(targetSessionId, resolvedAssetId)
        lastMaterialPickRef.current = {
          kind: 'draft',
          sessionId: targetSessionId,
          assetId: resolvedAssetId,
          addedPromise,
          at: Date.now(),
        }
      }
    }

    const srcMeta = state.assets.find((a) => a.id === assetId)
    if (srcMeta && srcMeta.sessionId !== targetSessionId) {
      void resolveAssetForSession(assetId, targetSessionId).then((res) => {
        if (res) dispatchForSessionAsset(res.asset.id)
      })
      return
    }
    dispatchForSessionAsset(assetId)
  }

  const handleRevertLastMaterialPick = (assetId: string) => {
    const pick = lastMaterialPickRef.current
    if (!pick || pick.assetId !== assetId || Date.now() - pick.at > 900) return
    lastMaterialPickRef.current = null
    if (pick.kind === 'draft') {
      void pick.addedPromise.then((added) => {
        if (added) {
          removeRefFromDraft(pick.sessionId, pick.assetId)
        }
      })
    } else {
      refSeq.current += 1
      const seq = refSeq.current
      setIncomingRefQueue((prev) =>
        enqueueLayerRefCommand(prev, {
          seq,
          targetLayerId: pick.layerId,
          assetId: pick.assetId,
          action: 'revert',
          targetSeq: pick.seq,
        }),
      )
    }
  }

  const scrollToLayer = (layerId?: string) => {
    requestAnimationFrame(() => {
      const el = layerId ? document.querySelector(`[data-layer-id="${layerId}"]`) : null
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      else streamEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    })
  }

  const handleSpawnedNewLayer = (newLayerId: string) => {
    setFocusedLayer(newLayerId)
    scrollToLayer(newLayerId)
  }

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] text-[var(--fg-muted)]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
          <span className="text-xs">{t('正在进入工作台…', 'Loading studio…')}</span>
        </div>
      </div>
    )
  }

  if (bootError) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] p-6">
        <div className="max-w-sm rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-6 text-center space-y-3 shadow-[var(--shadow-card)]">
          <AlertCircle className="mx-auto h-6 w-6 text-[var(--danger)]" />
          <div className="text-sm font-semibold">
            {t('初始化本地数据库失败', 'Failed to initialize local database')}
          </div>
          <p className="text-xs text-[var(--fg-muted)]">{bootError}</p>
          <button
            type="button"
            onClick={() => void init()}
            className="rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-fg)] cursor-pointer"
          >
            {t('重试', 'Retry')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg)] text-[var(--fg)]">
      {/* 左栏：会话空间 */}
      <div className="hidden w-58 shrink-0 lg:block">
        <SessionSidebar
          onOpenProviders={() => setProvidersOpen(true)}
          onOpenBackup={() => setBackupOpen(true)}
        />
      </div>

      {/* 移动端侧栏：平滑抽屉过渡 */}
      <div
        aria-hidden={!mobileNavOpen}
        inert={!mobileNavOpen ? true : undefined}
        className={`fixed inset-0 z-50 flex lg:hidden transition-[background-color,visibility] duration-220 ${
          mobileNavOpen
            ? 'visible bg-stone-950/60 pointer-events-auto'
            : 'invisible bg-stone-950/0 pointer-events-none'
        }`}
        onClick={() => setMobileNavOpen(false)}
      >
        <div
          className={`h-full w-66 max-w-[82vw] transition-transform duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <SessionSidebar
            onOpenProviders={() => {
              setMobileNavOpen(false)
              setProvidersOpen(true)
            }}
            onOpenBackup={() => {
              setMobileNavOpen(false)
              setBackupOpen(true)
            }}
            onSelectDone={() => setMobileNavOpen(false)}
          />
        </div>
      </div>

      {/* 中间画廊主区 */}
      <main className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)]/85 px-6 py-3 backdrop-blur-md">
          <div className="flex flex-1 items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="shrink-0 rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] lg:hidden cursor-pointer"
              aria-label={t('打开会话列表', 'Open workspace list')}
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="min-w-0 max-h-24 overflow-y-auto text-[14px] font-semibold leading-snug tracking-tight text-[var(--fg)] break-words">
              <span>
                {currentSession ? sessionTitle(currentSession.title) : t('新会话', 'New Session')}
              </span>
              <span className="ml-2 inline-block whitespace-nowrap text-[11px] font-normal text-[var(--fg-subtle)] tabular-nums">
                ·{' '}
                {isEn
                  ? `${layers.length} ${layers.length === 1 ? 'layer' : 'layers'}`
                  : `${layers.length} 层`}
              </span>
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setCompareOpen(!compareOpen)}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              compareOpen
                ? 'bg-[var(--surface-2)] text-[var(--fg)]'
                : 'text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>{t('对比台', 'Compare')}</span>
            {compareCount > 0 && (
              <span className="rounded-full bg-[var(--primary)] px-1.5 text-[10px] font-semibold text-[var(--primary-fg)] tabular-nums">
                {compareCount}
              </span>
            )}
          </button>
        </header>

        {/* 舒展画廊流 */}
        <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-8">
          <div className="mx-auto max-w-4xl space-y-6">
            {layers.map((layer) => (
              <LayerCard
                key={layer.layerId}
                layer={layer}
                isFocused={focusedLayerId === layer.layerId}
                isFlashed={flashedLayerId === layer.layerId}
                incomingRefCommands={
                  incomingRefCommandsByLayer.get(layer.layerId) ?? EMPTY_LAYER_REF_COMMANDS
                }
                onConsumeIncomingRefCommands={handleConsumeIncomingRefCommands}
                onFocusLayer={() => setFocusedLayer(layer.layerId)}
                onOpenMarkup={(baseAssetId, existingMarkupId, onSaved) =>
                  setMarkupDialog({ baseAssetId, existingMarkupId, onSaved })
                }
                onPreview={(assetId, list) => setPreview({ assetId, list })}
                onUseAsRef={handlePickMaterial}
                onSpawnedNewLayer={handleSpawnedNewLayer}
                onBranchToDraft={() => scrollToLayer()}
              />
            ))}

            <DraftLayerCard
              nextLayerIndex={layers.length + 1}
              isFocused={focusedLayerId === null}
              onFocusDraft={() => setFocusedLayer(null)}
              onOpenMarkup={(baseAssetId, existingMarkupId, onSaved) =>
                setMarkupDialog({ baseAssetId, existingMarkupId, onSaved })
              }
              onPreview={(assetId, list) => setPreview({ assetId, list })}
              onOpenProviders={() => setProvidersOpen(true)}
              onCreatedLayer={scrollToLayer}
            />
            <div ref={streamEndRef} />
          </div>
        </div>

        {/* 底座：素材在上 + 模型独立胶囊在下 */}
        <BottomDock
          onOpenProviders={() => setProvidersOpen(true)}
          onPickMaterial={handlePickMaterial}
          onRevertLastMaterialPick={handleRevertLastMaterialPick}
          onPreviewAsset={(assetId, list) => setPreview({ assetId, list })}
        />
      </main>

      {/* 右栏：循环对比台（定宽内层 + 外层平滑宽度收展，推拉过程零文字重排挤压） */}
      <div
        aria-hidden={!compareOpen}
        inert={!compareOpen ? true : undefined}
        className={`hidden md:block shrink-0 overflow-hidden transition-[width] duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          compareOpen ? 'w-[336px] xl:w-[376px]' : 'w-0'
        }`}
      >
        <div
          className={`h-full w-[336px] xl:w-[376px] transition-[transform,opacity] duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            compareOpen ? 'translate-x-0 opacity-100' : 'translate-x-8 opacity-0'
          }`}
        >
          <ComparePanel onPreview={(assetId, list) => setPreview({ assetId, list })} />
        </div>
      </div>

      <div
        aria-hidden={!compareOpen}
        inert={!compareOpen ? true : undefined}
        className={`fixed inset-0 z-50 flex justify-end md:hidden transition-[background-color,visibility] duration-220 ${
          compareOpen
            ? 'visible bg-stone-950/60 pointer-events-auto'
            : 'invisible bg-stone-950/0 pointer-events-none'
        }`}
        onClick={() => setCompareOpen(false)}
      >
        <div
          className={`h-full w-[88vw] max-w-sm transition-transform duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            compareOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <ComparePanel onPreview={(assetId, list) => setPreview({ assetId, list })} />
        </div>
      </div>

      {providersOpen && <ProviderModal onClose={() => setProvidersOpen(false)} />}
      {backupOpen && <BackupModal onClose={() => setBackupOpen(false)} />}
      {preview && (
        <LightboxModal
          assetId={preview.assetId}
          list={preview.list}
          onChange={(nextId) => setPreview((p) => (p ? { ...p, assetId: nextId } : null))}
          onClose={() => setPreview(null)}
          onUseAsRef={handlePickMaterial}
          onAddToCompare={(assetId) => {
            const srcMeta = useStudioStore.getState().assets.find((a) => a.id === assetId)
            void addToCompare({
              assetId,
              sourceType: srcMeta?.source === 'generated' ? 'output' : 'material',
              sessionId: srcMeta?.sessionId || activeSessionId,
              label: t('预览图', 'Preview'),
            })
          }}
        />
      )}
      {markupDialog && (
        <MarkupModal
          baseAssetId={markupDialog.baseAssetId}
          existingMarkupId={markupDialog.existingMarkupId}
          onSave={async (blob) => {
            const saved = await saveMarkupBlob(blob, activeSessionId)
            markupDialog.onSaved(saved.id)
          }}
          onClose={() => setMarkupDialog(null)}
        />
      )}

      {/* 温和悬浮撤销与提示（支持 Ctrl+Z 撤销） */}
      <div className="pointer-events-none fixed bottom-28 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
        {pendingUndo && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl bg-[var(--elevated)] px-4 py-2 text-xs text-[var(--fg)] shadow-[var(--shadow-pop)]">
            <span>{pendingUndo.message}</span>
            <button
              type="button"
              onClick={() => void triggerUndo()}
              title={t('快捷键 Ctrl+Z', 'Shortcut Ctrl+Z')}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-fg)] hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              {t('撤销', 'Undo')}
            </button>
          </div>
        )}
        {toast && (
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-[var(--elevated)] px-4 py-2 text-xs text-[var(--fg)] shadow-[var(--shadow-pop)]">
            <span
              className={`h-2 w-2 rounded-full ${
                toast.tone === 'error'
                  ? 'bg-[var(--danger)]'
                  : toast.tone === 'warn'
                    ? 'bg-[var(--accent)]'
                    : toast.tone === 'success'
                      ? 'bg-[var(--success)]'
                      : 'bg-[var(--fg-muted)]'
              }`}
            />
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={clearToast}
              className="text-[var(--fg-subtle)] hover:text-[var(--fg)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
