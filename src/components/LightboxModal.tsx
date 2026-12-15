import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  ImagePlus,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { AssetImg } from './AssetImg'
import { preloadAssetObjectUrls } from '@/lib/objectUrlCache'
import { getAssetBlob } from '@/storage/assets'
import { downloadBlob } from '@/lib/layers'

const MIN_SCALE = 1
const MAX_SCALE = 8
const CLICK_ZOOM_SCALE = 2
const DRAG_THRESHOLD_PX = 4

interface ViewState {
  scale: number
  x: number
  y: number
}

type GestureState =
  | {
      mode: 'single'
      pointerId: number
      hitImage: boolean
      startClientX: number
      startClientY: number
      startX: number
      startY: number
      maxDist: number
      dragged: boolean
    }
  | {
      mode: 'pinch'
      startDist: number
      startMidX: number
      startMidY: number
      startScale: number
      startX: number
      startY: number
    }

function clearBrowserSelection(): void {
  try {
    window.getSelection()?.removeAllRanges()
  } catch {
    // ignore
  }
}

interface LightboxModalProps {
  assetId: string
  list: string[]
  onChange: (assetId: string) => void
  onClose: () => void
  onUseAsRef: (assetId: string) => void
  onAddToCompare: (assetId: string) => void
}

export function LightboxModal({
  assetId,
  list,
  onChange,
  onClose,
  onUseAsRef,
  onAddToCompare,
}: LightboxModalProps) {
  const assets = useStudioStore((s) => s.assets)
  const toggleFavorite = useStudioStore((s) => s.toggleFavorite)
  const { t } = useI18n()

  const [zoomUi, setZoomUi] = useState<{ isZoomed: boolean; atMax: boolean }>({
    isZoomed: false,
    atMax: false,
  })
  const [isDragging, setIsDragging] = useState(false)

  const stageRef = useRef<HTMLDivElement>(null)
  const imgWrapRef = useRef<HTMLDivElement>(null)
  const scaleLabelRef = useRef<HTMLSpanElement>(null)
  const viewRef = useRef<ViewState>({ scale: 1, x: 0, y: 0 })
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const gestureRef = useRef<GestureState | null>(null)

  const idx = list.indexOf(assetId)
  const canCycle = list.length > 1

  const meta = assets.find((a) => a.id === assetId)
  const isFav = !!meta?.favorite
  const isZoomed = zoomUi.isZoomed

  const goPrev = useCallback(() => {
    if (!canCycle || idx < 0) return
    onChange(list[(idx - 1 + list.length) % list.length])
  }, [canCycle, idx, list, onChange])

  const goNext = useCallback(() => {
    if (!canCycle || idx < 0) return
    onChange(list[(idx + 1) % list.length])
  }, [canCycle, idx, list, onChange])

  const clampOffset = useCallback((x: number, y: number, scale: number) => {
    if (scale <= 1.01) return { x: 0, y: 0 }
    const stage = stageRef.current
    const wrap = imgWrapRef.current
    if (!stage || !wrap) return { x, y }
    const scaledW = wrap.offsetWidth * scale
    const scaledH = wrap.offsetHeight * scale
    const maxX = Math.max(0, (scaledW - stage.clientWidth) / 2)
    const maxY = Math.max(0, (scaledH - stage.clientHeight) / 2)
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    }
  }, [])

  const applyView = useCallback(
    (nextScale: number, rawX: number, rawY: number, animate: boolean) => {
      const normalizedScale =
        nextScale <= 1.01 ? MIN_SCALE : Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
      const clamped = clampOffset(rawX, rawY, normalizedScale)
      const next: ViewState = { scale: normalizedScale, x: clamped.x, y: clamped.y }
      viewRef.current = next

      const wrap = imgWrapRef.current
      if (wrap) {
        wrap.style.transition = animate
          ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none'
        wrap.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`
      }
      if (scaleLabelRef.current) {
        scaleLabelRef.current.textContent = `${Math.round(next.scale * 100)}%`
      }
      const nextIsZoomed = next.scale > 1.01
      const nextAtMax = next.scale >= MAX_SCALE - 0.01
      setZoomUi((prev) =>
        prev.isZoomed === nextIsZoomed && prev.atMax === nextAtMax
          ? prev
          : { isZoomed: nextIsZoomed, atMax: nextAtMax },
      )
    },
    [clampOffset],
  )

  const zoomAtPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number, animate: boolean) => {
      const nextScale =
        targetScale <= 1.01 ? MIN_SCALE : Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale))
      if (nextScale === MIN_SCALE) {
        applyView(MIN_SCALE, 0, 0, animate)
        return
      }
      const prev = viewRef.current
      const stageRect = stageRef.current?.getBoundingClientRect()
      if (!stageRect) {
        applyView(nextScale, prev.x, prev.y, animate)
        return
      }
      const cx = stageRect.left + stageRect.width / 2
      const cy = stageRect.top + stageRect.height / 2
      const px = clientX - cx
      const py = clientY - cy
      const ratio = nextScale / prev.scale
      const nextX = px - ratio * (px - prev.x)
      const nextY = py - ratio * (py - prev.y)
      applyView(nextScale, nextX, nextY, animate)
    },
    [applyView],
  )

  const zoomAtCenter = useCallback(
    (targetScale: number) => {
      const stageRect = stageRef.current?.getBoundingClientRect()
      if (!stageRect) {
        applyView(targetScale, 0, 0, true)
        return
      }
      zoomAtPoint(
        targetScale,
        stageRect.left + stageRect.width / 2,
        stageRect.top + stageRect.height / 2,
        true,
      )
    },
    [applyView, zoomAtPoint],
  )

  const resetView = useCallback(() => {
    applyView(MIN_SCALE, 0, 0, true)
  }, [applyView])

  useEffect(() => {
    pointersRef.current.clear()
    gestureRef.current = null
    setIsDragging(false)
    applyView(MIN_SCALE, 0, 0, false)
    clearBrowserSelection()
    if (canCycle && idx >= 0) {
      const prevId = list[(idx - 1 + list.length) % list.length]
      const nextId = list[(idx + 1) % list.length]
      preloadAssetObjectUrls([prevId, nextId], 'full')
    }
  }, [assetId, canCycle, idx, list, applyView])

  useEffect(() => {
    const onResize = () => {
      const cur = viewRef.current
      if (cur.scale > 1.01) {
        applyView(cur.scale, cur.x, cur.y, false)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [applyView])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const deltaPx =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY
      const factor = Math.exp(-deltaPx * 0.0022)
      const targetScale = viewRef.current.scale * factor
      zoomAtPoint(targetScale, e.clientX, e.clientY, false)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [zoomAtPoint])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && canCycle) goPrev()
      if (e.key === 'ArrowRight' && canCycle) goNext()
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        zoomAtCenter(viewRef.current.scale * 1.3)
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        zoomAtCenter(viewRef.current.scale / 1.3)
      }
      if (e.key === '0') {
        e.preventDefault()
        resetView()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [canCycle, goNext, goPrev, onClose, resetView, zoomAtCenter])

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    clearBrowserSelection()
    const stage = stageRef.current
    if (!stage) return
    try {
      stage.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }

    const hitImage = !!imgWrapRef.current && imgWrapRef.current.contains(e.target as Node)
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (pointersRef.current.size === 1) {
      gestureRef.current = {
        mode: 'single',
        pointerId: e.pointerId,
        hitImage,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startX: viewRef.current.x,
        startY: viewRef.current.y,
        maxDist: 0,
        dragged: false,
      }
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values())
      gestureRef.current = {
        mode: 'pinch',
        startDist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        startMidX: (p1.x + p2.x) / 2,
        startMidY: (p1.y + p2.y) / 2,
        startScale: viewRef.current.scale,
        startX: viewRef.current.x,
        startY: viewRef.current.y,
      }
      setIsDragging(true)
    }
  }

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const gesture = gestureRef.current
    if (!gesture) return

    if (gesture.mode === 'pinch' && pointersRef.current.size >= 2) {
      const [p1, p2] = Array.from(pointersRef.current.values())
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
      const midX = (p1.x + p2.x) / 2
      const midY = (p1.y + p2.y) / 2
      const rawScale = gesture.startScale * (dist / gesture.startDist)
      const nextScale =
        rawScale <= 1.01 ? MIN_SCALE : Math.min(MAX_SCALE, Math.max(MIN_SCALE, rawScale))
      const stageRect = stageRef.current?.getBoundingClientRect()
      if (!stageRect || nextScale === MIN_SCALE) {
        applyView(nextScale, 0, 0, false)
        return
      }
      const cx = stageRect.left + stageRect.width / 2
      const cy = stageRect.top + stageRect.height / 2
      const p0x = gesture.startMidX - cx
      const p0y = gesture.startMidY - cy
      const p1x = midX - cx
      const p1y = midY - cy
      const ratio = nextScale / gesture.startScale
      const nextX = p1x - ratio * (p0x - gesture.startX)
      const nextY = p1y - ratio * (p0y - gesture.startY)
      applyView(nextScale, nextX, nextY, false)
      return
    }

    if (gesture.mode === 'single' && gesture.pointerId === e.pointerId) {
      const dx = e.clientX - gesture.startClientX
      const dy = e.clientY - gesture.startClientY
      const dist = Math.hypot(dx, dy)
      if (dist > gesture.maxDist) gesture.maxDist = dist

      if (gesture.hitImage && viewRef.current.scale > 1.01 && gesture.maxDist >= DRAG_THRESHOLD_PX) {
        if (!gesture.dragged) {
          gesture.dragged = true
          setIsDragging(true)
        }
        applyView(viewRef.current.scale, gesture.startX + dx, gesture.startY + dy, false)
      }
    }
  }

  const finishStagePointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!pointersRef.current.has(e.pointerId)) return
    pointersRef.current.delete(e.pointerId)
    try {
      if (stageRef.current?.hasPointerCapture(e.pointerId)) {
        stageRef.current.releasePointerCapture(e.pointerId)
      }
    } catch {
      // ignore
    }

    const gesture = gestureRef.current
    if (pointersRef.current.size === 1) {
      const [[remId, remPos]] = Array.from(pointersRef.current.entries())
      gestureRef.current = {
        mode: 'single',
        pointerId: remId,
        hitImage: true,
        startClientX: remPos.x,
        startClientY: remPos.y,
        startX: viewRef.current.x,
        startY: viewRef.current.y,
        maxDist: DRAG_THRESHOLD_PX,
        dragged: true,
      }
      return
    }

    if (pointersRef.current.size === 0) {
      setIsDragging(false)
      gestureRef.current = null
      if (!cancelled && gesture?.mode === 'single' && !gesture.dragged && gesture.maxDist < DRAG_THRESHOLD_PX) {
        if (gesture.hitImage) {
          if (viewRef.current.scale <= 1.01) {
            zoomAtPoint(CLICK_ZOOM_SCALE, e.clientX, e.clientY, true)
          } else {
            resetView()
          }
        } else {
          onClose()
        }
      }
    }
  }

  const handleDownload = async () => {
    const blob = await getAssetBlob(assetId)
    if (blob) downloadBlob(blob, `image_${assetId.slice(-6)}`)
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#242428]/95 backdrop-blur-sm select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#18181b]/85 px-4 py-3 text-white">
        <div className="flex items-center gap-2 text-xs text-white/70 tabular-nums">
          <span>
            {idx >= 0 ? `${idx + 1} / ${list.length}` : t('原图预览', 'Original Preview')}
          </span>
          {meta?.width && meta?.height && (
            <span>
              · {meta.width}×{meta.height}
            </span>
          )}
          <span className="hidden sm:inline">
            {t('· 点击/滚轮缩放，放大后拖拽平移', '· Click/scroll to zoom, drag to pan')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg bg-white/10 text-xs tabular-nums">
            <button
              type="button"
              onClick={() => zoomAtCenter(viewRef.current.scale / 1.3)}
              disabled={!isZoomed}
              title={t('缩小 (-)', 'Zoom out (-)')}
              className="rounded-l-lg p-1.5 text-white hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              title={t('重置缩放 (0)', 'Reset zoom (0)')}
              className="min-w-[3rem] px-1.5 py-1 text-center text-white/90 hover:bg-white/15 cursor-pointer"
            >
              <span ref={scaleLabelRef}>100%</span>
            </button>
            <button
              type="button"
              onClick={() => zoomAtCenter(viewRef.current.scale * 1.3)}
              disabled={zoomUi.atMax}
              title={t('放大 (+)', 'Zoom in (+)')}
              className="rounded-r-lg p-1.5 text-white hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void toggleFavorite(assetId)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer ${
              isFav
                ? 'bg-amber-400/20 text-amber-300'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
            {isFav ? t('已收藏', 'Saved') : t('收藏', 'Favorite')}
          </button>
          <button
            type="button"
            onClick={() => {
              onAddToCompare(assetId)
              onClose()
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20 cursor-pointer"
          >
            <Columns2 className="h-3.5 w-3.5" />
            {t('加入对比', 'Compare')}
          </button>
          <button
            type="button"
            onClick={() => {
              onUseAsRef(assetId)
              onClose()
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20 cursor-pointer"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {t('设为参考图', 'Use as Ref')}
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs font-medium text-stone-900 hover:bg-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {t('下载原图', 'Download')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={(e) => finishStagePointer(e, false)}
        onPointerCancel={(e) => finishStagePointer(e, true)}
        className="relative flex flex-1 min-h-0 overflow-hidden items-center justify-center p-4 select-none touch-none"
      >
        {canCycle && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              goPrev()
            }}
            className="fixed left-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 p-2.5 text-white hover:bg-black cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          ref={imgWrapRef}
          style={{
            transformOrigin: 'center center',
          }}
          className={`shrink-0 overflow-hidden rounded-[2px] bg-[#303036] ring-1 ring-white/22 shadow-[0_12px_48px_rgba(0,0,0,0.55)] select-none ${
            !isZoomed
              ? 'cursor-zoom-in'
              : isDragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
          }`}
        >
          <AssetImg
            assetId={assetId}
            variant="full"
            loading="eager"
            draggable={false}
            fallbackClassName="h-64 w-64"
            className="pointer-events-none block max-h-[82vh] max-w-[90vw] object-contain select-none"
          />
        </div>

        {canCycle && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              goNext()
            }}
            className="fixed right-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 p-2.5 text-white hover:bg-black cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  )
}
