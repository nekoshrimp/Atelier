import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ArrowRightToLine,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  GripVertical,
  LayoutGrid,
  Maximize2,
  MoveHorizontal,
  Repeat,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { AssetImg } from './AssetImg'
import { SlidingPills } from './SlidingPills'
import {
  hasCompareDrag,
  hasStudioDrag,
  readDragAsset,
  readDragCompare,
  writeDragCompare,
} from '@/lib/dnd'
import {
  subscribePointerAssetDrop,
  subscribePointerAssetHover,
} from '@/lib/pointerAssetDrag'
import { preloadAssetObjectUrls } from '@/lib/objectUrlCache'
import { getAssetBlob } from '@/storage/assets'
import { downloadBlob } from '@/lib/layers'
import { formatCompareItemLabel } from '@/lib/modelNames'
import type { CompareItem } from '@/types/studio'

interface ComparePanelProps {
  onPreview: (assetId: string, list: string[]) => void
}

export function ComparePanel({ onPreview }: ComparePanelProps) {
  const sessions = useStudioStore((s) => s.sessions)
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const compareItems = useStudioStore((s) => s.compareItems)
  const assets = useStudioStore((s) => s.assets)
  const modelAliases = useStudioStore((s) => s.modelAliases)
  const addToCompare = useStudioStore((s) => s.addToCompare)
  const removeFromCompare = useStudioStore((s) => s.removeFromCompare)
  const clearCompare = useStudioStore((s) => s.clearCompare)
  const jumpToSource = useStudioStore((s) => s.jumpToSource)
  const setCompareOpen = useStudioStore((s) => s.setCompareOpen)
  const showToast = useStudioStore((s) => s.showToast)
  const { isEn, t, sessionTitle } = useI18n()

  const items: CompareItem[] = compareItems
  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])
  const sessionTitleMap = useMemo(
    () => new Map(sessions.map((s) => [s.id, sessionTitle(s.title)])),
    [sessions, sessionTitle],
  )

  const [dragOver, setDragOver] = useState(false)
  const [pointerDragOver, setPointerDragOver] = useState(false)
  const [draggingCompareId, setDraggingCompareId] = useState<string | null>(null)
  const [rightEdgeHot, setRightEdgeHot] = useState(false)
  const [swipeState, setSwipeState] = useState<{ id: string; startX: number; dx: number } | null>(
    null,
  )
  const comparePanelId = useId()

  useEffect(() => {
    const unsubHover = subscribePointerAssetHover((target) => {
      setPointerDragOver(target?.kind === 'compare' && target.panelId === comparePanelId)
    })
    const unsubDrop = subscribePointerAssetDrop((event) => {
      if (event.target.kind === 'compare' && event.target.panelId === comparePanelId) {
        const payload = event.payload
        void addToCompare({
          assetId: payload.assetId,
          label: payload.label,
          sublabel: payload.sublabel,
          sourceType: payload.sourceType,
          sessionId: payload.sessionId,
          layerId: payload.layerId,
          generationId: payload.generationId,
          model: payload.model,
        })
      }
    })
    return () => {
      unsubHover()
      unsubDrop()
    }
  }, [comparePanelId, addToCompare])

  // 默认同框手动循环翻页对比模式（无自动轮播定时器）
  const [mode, setMode] = useState<'loop' | 'grid' | 'split'>('loop')
  const [loopIndex, setLoopIndex] = useState(0)

  const [splitA, setSplitA] = useState<string>('')
  const [splitB, setSplitB] = useState<string>('')
  const [sliderPct, setSliderPct] = useState(50)
  const [zoom, setZoom] = useState(1)
  const splitBoxRef = useRef<HTMLDivElement>(null)

  const allAssetIds = useMemo(() => items.map((i) => i.assetId), [items])
  const allAssetIdsKey = allAssetIds.join(',')

  // 预先将对比队列中的所有原图载入 ObjectURL 内存缓存，保证循环轮播 0ms 无闪烁切帧
  useEffect(() => {
    if (allAssetIds.length > 0) {
      preloadAssetObjectUrls(allAssetIds, 'full')
      preloadAssetObjectUrls(allAssetIds, 'thumb')
    }
  }, [allAssetIdsKey])

  const safeLoopIndex = items.length > 0 ? loopIndex % items.length : 0
  const activeLoopItem = items[safeLoopIndex] || null

  const effectiveA = items.find((i) => i.id === splitA) || items[0]
  const effectiveB = items.find((i) => i.id === splitB && i.id !== effectiveA?.id) || items[1]

  useEffect(() => {
    if (loopIndex >= items.length && items.length > 0) {
      setLoopIndex(0)
    }
  }, [items.length, loopIndex])

  const stepLoop = (delta: number) => {
    if (!items.length) return
    setLoopIndex((prev) => (prev + delta + items.length) % items.length)
  }

  const onDragOver = (e: React.DragEvent) => {
    if (hasCompareDrag(e.dataTransfer)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setRightEdgeHot(e.clientX >= window.innerWidth - 56)
      return
    }
    if (hasStudioDrag(e.dataTransfer)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDragOver(true)
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    setRightEdgeHot(false)
    setDraggingCompareId(null)

    const cmpDrag = readDragCompare(e.dataTransfer)
    if (cmpDrag) {
      if (e.clientX >= window.innerWidth - 56) {
        void removeFromCompare(cmpDrag.compareItemId)
        showToast(t('已移出对比区', 'Removed from Compare'), 'info')
      }
      return
    }

    const payload = readDragAsset(e.dataTransfer)
    if (!payload) return
    void addToCompare({
      assetId: payload.assetId,
      label: payload.label,
      sublabel: payload.sublabel,
      sourceType: payload.sourceType,
      sessionId: payload.sessionId,
      layerId: payload.layerId,
      generationId: payload.generationId,
      model: payload.model,
    })
  }

  const handleSplitPointer = (clientX: number) => {
    const rect = splitBoxRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    setSliderPct(Math.max(2, Math.min(98, pct)))
  }

  const handleDownload = async (item: CompareItem) => {
    const blob = await getAssetBlob(item.assetId)
    if (blob) downloadBlob(blob, `${item.label}_${item.assetId.slice(-6)}`)
  }

  const showRightRemoveZone = !!draggingCompareId || (swipeState && swipeState.dx > 20)

  return (
    <aside
      data-compare-dropzone={comparePanelId}
      onDragOver={onDragOver}
      onDragLeave={() => {
        setDragOver(false)
        setRightEdgeHot(false)
      }}
      onDrop={onDrop}
      className={`relative flex h-full flex-col border-l border-[var(--border)] bg-[var(--surface)] transition-colors overflow-hidden ${
        dragOver || pointerDragOver ? 'bg-[var(--accent-soft)]' : ''
      }`}
    >
      {/* 顶栏 */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Columns2 className="h-4 w-4 text-[var(--fg-muted)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--fg)]">{t('对比台', 'Compare')}</span>
          <span className="text-[11px] tabular-nums text-[var(--fg-subtle)]">{items.length}</span>
        </div>

        <div className="flex items-center gap-1">
          {items.length >= 1 && (
            <SlidingPills
              variant="track"
              size="sm"
              value={mode}
              onChange={setMode}
              options={[
                {
                  value: 'loop' as const,
                  title: t('同框循环翻页对比', 'Same-frame loop flip compare'),
                  label: <Repeat className="h-3.5 w-3.5" />,
                },
                {
                  value: 'grid' as const,
                  title: t('并排列表对比', 'Stacked list compare'),
                  label: <LayoutGrid className="h-3.5 w-3.5" />,
                },
                ...(items.length >= 2
                  ? [
                      {
                        value: 'split' as const,
                        title: t('A/B 卷帘滑块对比', 'A/B split slider compare'),
                        label: <MoveHorizontal className="h-3.5 w-3.5" />,
                      },
                    ]
                  : []),
              ]}
            />
          )}

          {items.length > 0 && (
            <button
              type="button"
              title={t('清空对比区', 'Clear Compare')}
              onClick={() => void clearCompare()}
              className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title={t('收起对比区', 'Collapse Compare')}
            onClick={() => setCompareOpen(false)}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3.5">
        {items.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-2xl bg-[var(--surface-note)]/75 p-6 text-center">
            <Repeat className="mb-3 h-6 w-6 text-[var(--fg-subtle)]" />
            <div className="text-xs font-medium text-[var(--fg-muted)]">
              {t('将成品图或素材拖到这里同框对比', 'Drag outputs or assets here to compare')}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--fg-subtle)]">
              {t(
                '对比台跨工作区常驻不清空，可把图自由拖入任意工作区、历史层、新层草稿或素材条作为参考图，往最右侧拖动移出。',
                'Persists across workspaces; drag images freely to any workspace, layer, draft, or library as references, or far-right to remove.',
              )}
            </p>
          </div>
        ) : mode === 'loop' && activeLoopItem ? (
          <div className="flex flex-col gap-3">
            {/* 循环播放主舞台：直接点击中间就是全屏 */}
            <div
              draggable
              onDragStart={(e) => {
                setDraggingCompareId(activeLoopItem.id)
                writeDragCompare(e.dataTransfer, {
                  compareItemId: activeLoopItem.id,
                  assetId: activeLoopItem.assetId,
                })
              }}
              onDragEnd={(e) => {
                if (e.clientX >= window.innerWidth - 40) {
                  void removeFromCompare(activeLoopItem.id)
                  showToast(t('已移出对比区', 'Removed from Compare'), 'info')
                }
                setDraggingCompareId(null)
                setRightEdgeHot(false)
              }}
              className="group/stage relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-[var(--ps-canvas)] border border-[var(--ps-edge)] p-2 shadow-[var(--shadow-card)]"
              title={t(
                '点击图片中间直接打开全屏 · 可拖往任意工作区/层/草稿/素材条作为参考图 · 往最右侧拖移出',
                'Click center for fullscreen · Drag to any workspace/layer/draft/library as ref · Drag far-right to remove',
              )}
            >
              <AssetImg
                assetId={activeLoopItem.assetId}
                variant="full"
                draggable={false}
                fallbackClassName="h-full w-full rounded-lg"
                onClick={() => onPreview(activeLoopItem.assetId, allAssetIds)}
                className="block max-h-full max-w-full w-auto h-auto rounded-md bg-[var(--ps-img-bg)] ring-1 ring-[var(--ps-edge)] object-contain cursor-zoom-in select-none"
              />

              {/* 左上角：当前帧序号与来源 */}
              <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[78%] truncate rounded-xl bg-black/68 px-2.5 py-1 text-[11px] font-medium text-zinc-100 backdrop-blur-md tabular-nums">
                {safeLoopIndex + 1}/{items.length} ·{' '}
                {formatCompareItemLabel(
                  activeLoopItem.label,
                  activeLoopItem.model,
                  modelAliases,
                )}
                {activeLoopItem.sessionId &&
                  activeLoopItem.sessionId !== activeSessionId &&
                  sessionTitleMap.get(activeLoopItem.sessionId) && (
                    <span className="ml-1 text-zinc-300/85">
                      · {sessionTitleMap.get(activeLoopItem.sessionId)}
                    </span>
                  )}
              </div>

              {/* 右上角：移出当前图 */}
              <button
                type="button"
                title={t('移出对比区', 'Remove from Compare')}
                onClick={(e) => {
                  e.stopPropagation()
                  void removeFromCompare(activeLoopItem.id)
                }}
                className="absolute top-2.5 right-2.5 rounded-xl bg-black/68 p-1.5 text-zinc-200 opacity-0 backdrop-blur-md transition group-hover/stage:opacity-100 hover:bg-rose-600 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>

              {/* 底部圆点指示器 */}
              {items.length > 1 && (
                <div
                  className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 backdrop-blur-md"
                  onClick={(e) => e.stopPropagation()}
                >
                  {items.map((it, idx) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setLoopIndex(idx)}
                      aria-label={t(`切换到第 ${idx + 1} 张`, `Frame ${idx + 1}`)}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === safeLoopIndex ? 'w-3.5 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/75'
                      }`}
                    />
                  ))}
                </div>
              )}

              {/* 右下角轻提示：点中间全屏 */}
              <div className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-xl bg-black/65 px-2 py-1 text-[10px] text-zinc-200 opacity-0 backdrop-blur-md transition group-hover/stage:opacity-100">
                <Maximize2 className="h-3 w-3" />
                {t('点击全屏', 'Fullscreen')}
              </div>
            </div>

            {/* 手动首尾循环切图控制条 */}
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--surface-note)] px-3 py-2">
              <button
                type="button"
                disabled={items.length < 2}
                title={t('上一张（首尾循环）', 'Previous (wrap-around)')}
                onClick={() => stepLoop(-1)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] transition hover:bg-[var(--surface-2)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                {t('上一张', 'Prev')}
              </button>

              <span className="text-[11px] font-medium tabular-nums text-[var(--fg-muted)]">
                {items.length >= 2
                  ? `${safeLoopIndex + 1} / ${items.length}`
                  : t('再拖入一张可切换对比', 'Add 1 more to flip')}
              </span>

              <button
                type="button"
                disabled={items.length < 2}
                title={t('下一张（首尾循环）', 'Next (wrap-around)')}
                onClick={() => stepLoop(1)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] transition hover:bg-[var(--surface-2)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                {t('下一张', 'Next')}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 当前帧快捷操作 */}
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  jumpToSource({
                    sessionId: activeLoopItem.sessionId,
                    layerId: activeLoopItem.layerId,
                    assetId: activeLoopItem.assetId,
                    generationId: activeLoopItem.generationId,
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--surface-note)] px-2.5 py-1 font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
              >
                <ArrowUpRight className="h-3 w-3" />
                {t('跳回当前图所在层', 'Jump to source layer')}
              </button>
              <button
                type="button"
                onClick={() => void handleDownload(activeLoopItem)}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--surface-note)] px-2.5 py-1 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
              >
                <Download className="h-3 w-3" />
                {t('下载', 'Save')}
              </button>
            </div>

            {/* 对比队列胶片条：点选切帧，往最右拖动移出 */}
            <div className="pt-1 space-y-2 border-t border-[var(--border)]">
              <div className="flex items-center justify-between px-0.5 text-[10px] text-[var(--fg-subtle)]">
                <span>
                  {t(
                    '跨工作区队列（点选切帧 · 可自由拖入任意工作区/层 · 最右移出）',
                    'Cross-workspace queue (click to switch · drag to any workspace/layer · far-right removes)',
                  )}
                </span>
                <ArrowRightToLine className="h-3 w-3" />
              </div>

              <div className="space-y-1.5">
                {items.map((item, idx) => {
                  const isCurrent = idx === safeLoopIndex
                  const meta = assetMap.get(item.assetId)
                  const isSwiping = swipeState?.id === item.id
                  const dx = isSwiping ? Math.max(0, swipeState.dx) : 0
                  const willDismiss = dx > 72

                  return (
                    <div
                      key={item.id}
                      draggable
                      onClick={() => setLoopIndex(idx)}
                      onDragStart={(e) => {
                        setSwipeState(null)
                        setDraggingCompareId(item.id)
                        writeDragCompare(e.dataTransfer, {
                          compareItemId: item.id,
                          assetId: item.assetId,
                        })
                      }}
                      onDragEnd={(e) => {
                        if (e.clientX >= window.innerWidth - 40) {
                          void removeFromCompare(item.id)
                          showToast(t('已移出对比区', 'Removed from Compare'), 'info')
                        }
                        setDraggingCompareId(null)
                        setRightEdgeHot(false)
                      }}
                      onPointerDown={(e) => {
                        if ((e.target as HTMLElement).closest('button')) return
                        setSwipeState({ id: item.id, startX: e.clientX, dx: 0 })
                      }}
                      onPointerMove={(e) => {
                        if (!swipeState || swipeState.id !== item.id || e.buttons !== 1) return
                        const delta = e.clientX - swipeState.startX
                        if (delta > 6) setSwipeState({ ...swipeState, dx: delta })
                      }}
                      onPointerUp={(e) => {
                        if (!swipeState || swipeState.id !== item.id) return
                        const delta = e.clientX - swipeState.startX
                        setSwipeState(null)
                        if (delta > 72 || e.clientX >= window.innerWidth - 36) {
                          void removeFromCompare(item.id)
                          showToast(t('已移出对比区', 'Removed from Compare'), 'info')
                        }
                      }}
                      onPointerCancel={() => setSwipeState(null)}
                      style={
                        dx > 6
                          ? {
                              transform: `translateX(${dx}px)`,
                              opacity: Math.max(0.28, 1 - dx / 220),
                            }
                          : undefined
                      }
                      className={`flex items-center justify-between gap-2 rounded-xl p-1.5 border transition cursor-pointer select-none ${
                        willDismiss
                          ? 'border-[var(--danger)] bg-[var(--danger-soft)]'
                          : isCurrent
                            ? 'border-[var(--border-strong)] bg-[var(--surface-card)] shadow-2xs'
                            : 'border-[var(--border)] bg-[var(--surface-note)]/60 hover:bg-[var(--surface-note)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--fg-subtle)]" />
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[var(--ps-img-bg)] border border-[var(--ps-edge)]">
                          <AssetImg
                            assetId={item.assetId}
                            variant="thumb"
                            draggable={false}
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              onPreview(item.assetId, allAssetIds)
                            }}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[var(--fg)]">
                            {formatCompareItemLabel(item.label, item.model, modelAliases)}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--fg-subtle)] tabular-nums">
                            {meta?.width && meta?.height && (
                              <span>
                                {meta.width}×{meta.height}
                              </span>
                            )}
                            {item.sessionId &&
                              item.sessionId !== activeSessionId &&
                              sessionTitleMap.get(item.sessionId) && (
                                <span className="truncate max-w-[100px] text-[var(--accent)]">
                                  · {sessionTitleMap.get(item.sessionId)}
                                </span>
                              )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          title={t('全屏大图', 'View fullscreen')}
                          onClick={(e) => {
                            e.stopPropagation()
                            onPreview(item.assetId, allAssetIds)
                          }}
                          className="rounded-lg p-1 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                        >
                          <Maximize2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={t('跳转到原层', 'Jump to source layer')}
                          onClick={(e) => {
                            e.stopPropagation()
                            jumpToSource({
                              sessionId: item.sessionId,
                              layerId: item.layerId,
                              assetId: item.assetId,
                              generationId: item.generationId,
                            })
                          }}
                          className="rounded-lg px-2 py-1 text-[10px] font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                        >
                          {t('跳转', 'Jump')}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ) : mode === 'split' && effectiveA && effectiveB ? (
          <div className="flex flex-col gap-3">
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="shrink-0 font-semibold text-[var(--fg-subtle)]">A</span>
                <SlidingPills
                  size="sm"
                  className="flex-nowrap shrink-0"
                  value={effectiveA.id}
                  onChange={setSplitA}
                  options={items.map((it) => ({
                    value: it.id,
                    label: formatCompareItemLabel(it.label, it.model, modelAliases),
                  }))}
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="shrink-0 font-semibold text-[var(--fg-subtle)]">B</span>
                <SlidingPills
                  size="sm"
                  className="flex-nowrap shrink-0"
                  value={effectiveB.id}
                  onChange={setSplitB}
                  options={items.map((it) => ({
                    value: it.id,
                    label: formatCompareItemLabel(it.label, it.model, modelAliases),
                  }))}
                />
              </div>
            </div>

            <div
              ref={splitBoxRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                handleSplitPointer(e.clientX)
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleSplitPointer(e.clientX)
              }}
              className="relative aspect-square w-full overflow-hidden rounded-2xl bg-[var(--ps-canvas)] border border-[var(--ps-edge)] cursor-ew-resize select-none"
            >
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
              >
                <AssetImg
                  assetId={effectiveB.assetId}
                  variant="full"
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </div>
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
              >
                <div
                  className="h-full w-full flex items-center justify-center"
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
                >
                  <AssetImg
                    assetId={effectiveA.assetId}
                    variant="full"
                    draggable={false}
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-stone-100 shadow-[0_0_8px_rgba(0,0,0,0.6)]"
                style={{ left: `${sliderPct}%` }}
              >
                <div className="absolute top-1/2 -left-3.5 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-stone-100 text-stone-900 shadow-lg">
                  <MoveHorizontal className="h-3.5 w-3.5" />
                </div>
              </div>
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg bg-stone-950/65 px-2 py-0.5 text-[10px] font-medium text-stone-100 backdrop-blur-sm">
                A · {formatCompareItemLabel(effectiveA.label, effectiveA.model, modelAliases)}
              </span>
              <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-lg bg-stone-950/65 px-2 py-0.5 text-[10px] font-medium text-stone-100 backdrop-blur-sm">
                B · {formatCompareItemLabel(effectiveB.label, effectiveB.model, modelAliases)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-note)] px-3 py-1.5 text-[11px]">
              <span className="text-[var(--fg-muted)]">{t('同步缩放', 'Sync Zoom')}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                  className="rounded p-1 hover:bg-[var(--surface-2)] cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-9 text-center tabular-nums font-medium">{zoom}x</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                  className="rounded p-1 hover:bg-[var(--surface-2)] cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[effectiveA, effectiveB].map((it, idx) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() =>
                    jumpToSource({
                      sessionId: it.sessionId,
                      layerId: it.layerId,
                      assetId: it.assetId,
                      generationId: it.generationId,
                    })
                  }
                  className="flex items-center justify-center gap-1 rounded-xl bg-[var(--surface-note)] px-2 py-1.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <ArrowUpRight className="h-3 w-3" />
                  {t('定位', 'Locate')} {idx === 0 ? 'A' : 'B'}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="text-[10px] text-[var(--fg-subtle)] flex items-center justify-between px-0.5">
              <span>
                {t(
                  '点图全屏 · 可自由拖入任意工作区/层 · 最右拖移出',
                  'Click for fullscreen · Drag to any workspace/layer · Far-right removes',
                )}
              </span>
              <ArrowRightToLine className="h-3 w-3" />
            </div>

            {items.map((item) => {
              const meta = assetMap.get(item.assetId)
              const isSwiping = swipeState?.id === item.id
              const dx = isSwiping ? Math.max(0, swipeState.dx) : 0
              const willDismiss = dx > 72

              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    setSwipeState(null)
                    setDraggingCompareId(item.id)
                    writeDragCompare(e.dataTransfer, {
                      compareItemId: item.id,
                      assetId: item.assetId,
                    })
                  }}
                  onDragEnd={(e) => {
                    if (e.clientX >= window.innerWidth - 40) {
                      void removeFromCompare(item.id)
                      showToast(t('已移出对比区', 'Removed from Compare'), 'info')
                    }
                    setDraggingCompareId(null)
                    setRightEdgeHot(false)
                  }}
                  style={
                    dx > 0
                      ? {
                          transform: `translateX(${dx}px)`,
                          opacity: Math.max(0.28, 1 - dx / 220),
                        }
                      : undefined
                  }
                  className={`group overflow-hidden rounded-2xl bg-[var(--surface-card)] shadow-[var(--shadow-card)] border transition-all ${
                    willDismiss ? 'border-[var(--danger)]' : 'border-[var(--border)]'
                  }`}
                >
                  <div className="relative flex items-center justify-center bg-[var(--ps-canvas)] p-2">
                    <AssetImg
                      assetId={item.assetId}
                      variant="thumb"
                      draggable={false}
                      fallbackClassName="h-44 w-44 rounded-md"
                      onClick={() => onPreview(item.assetId, allAssetIds)}
                      className="block max-h-64 max-w-full w-auto h-auto rounded-md bg-[var(--ps-img-bg)] ring-1 ring-[var(--ps-edge)] object-contain cursor-zoom-in"
                    />
                    <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                      <button
                        type="button"
                        title={t('下载原图', 'Download original')}
                        onClick={() => void handleDownload(item)}
                        className="rounded-lg bg-stone-950/70 p-1.5 text-white backdrop-blur-sm hover:bg-stone-950 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('移出对比区', 'Remove from Compare')}
                        onClick={() => void removeFromCompare(item.id)}
                        className="rounded-lg bg-stone-950/70 p-1.5 text-white backdrop-blur-sm hover:bg-rose-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return
                      e.currentTarget.setPointerCapture(e.pointerId)
                      setSwipeState({ id: item.id, startX: e.clientX, dx: 0 })
                    }}
                    onPointerMove={(e) => {
                      if (!swipeState || swipeState.id !== item.id) return
                      const delta = e.clientX - swipeState.startX
                      if (delta > 0) setSwipeState({ ...swipeState, dx: delta })
                    }}
                    onPointerUp={(e) => {
                      if (!swipeState || swipeState.id !== item.id) return
                      const delta = e.clientX - swipeState.startX
                      setSwipeState(null)
                      if (delta > 72 || e.clientX >= window.innerWidth - 36) {
                        void removeFromCompare(item.id)
                        showToast(t('已移出对比区', 'Removed from Compare'), 'info')
                      }
                    }}
                    onPointerCancel={() => setSwipeState(null)}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 cursor-grab active:cursor-grabbing select-none"
                    title={t('按住往右拖动移出对比区', 'Drag right to remove from Compare')}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--fg-subtle)]" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--fg)]">
                          {formatCompareItemLabel(item.label, item.model, modelAliases)}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--fg-subtle)] tabular-nums">
                          {item.sublabel && <span className="truncate">{item.sublabel}</span>}
                          {meta?.width && meta?.height && (
                            <span>
                              {meta.width}×{meta.height}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        jumpToSource({
                          sessionId: item.sessionId,
                          layerId: item.layerId,
                          assetId: item.assetId,
                          generationId: item.generationId,
                        })
                      }
                      className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--surface-note)] px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                    >
                      {t('跳转', 'Jump')}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 最右侧拖出移除感应带 */}
      {showRightRemoveZone && (
        <div
          className={`pointer-events-none absolute top-12 right-0 bottom-0 flex w-12 flex-col items-center justify-center gap-2 border-l transition ${
            rightEdgeHot
              ? 'border-[var(--danger)] bg-rose-500/20 text-[var(--danger)]'
              : 'border-[var(--border-strong)] bg-[var(--bg)]/85 text-[var(--fg-muted)]'
          }`}
        >
          <ArrowRightToLine className="h-4 w-4" />
          <span
            className={`[writing-mode:vertical-rl] text-[11px] font-medium ${
              isEn ? 'tracking-wider' : 'tracking-widest'
            }`}
          >
            {t('拖到最右移出', 'Drop right to remove')}
          </span>
        </div>
      )}
    </aside>
  )
}
