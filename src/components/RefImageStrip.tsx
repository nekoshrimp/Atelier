import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Brush, X } from 'lucide-react'
import { useI18n } from '@/lib/useI18n'
import { useStudioStore } from '@/store/useStudioStore'
import type { DragAssetPayload } from '@/lib/dnd'
import {
  emitPointerAssetDrop,
  findExternalDropTargetAt,
  sameExternalDropTarget,
  setPointerAssetHover,
  type ExternalDropTarget,
} from '@/lib/pointerAssetDrag'
import { AssetImg } from './AssetImg'

interface RefImageStripProps {
  refImageIds: string[]
  markupAssetId: string | null
  onReorder: (orderedRefIds: string[]) => void
  onRemove: (assetId: string) => void
  onPreview: (assetId: string, list: string[]) => void
  onOpenMarkup: (baseAssetId: string) => void
  brushTitle: string
  removeTitle: string
}

/**
 * 层内 / 新层参考图条：
 * - 条内拖动：2D FLIP 按住拖动实时换位重排，实时显示参考图序号（#1 为主图/标注底图）；
 * - 拖出参考图条：切换为跨区域转移模式，可直接拖入左侧其他工作区作为参考图导入，或拖入其他层 / 右侧对比台。
 */
export function RefImageStrip({
  refImageIds,
  markupAssetId,
  onReorder,
  onRemove,
  onPreview,
  onOpenMarkup,
  brushTitle,
  removeTitle,
}: RefImageStripProps) {
  const { t } = useI18n()
  const activeSessionId = useStudioStore((s) => s.activeSessionId)

  const [liveOrder, setLiveOrder] = useState<string[] | null>(null)
  const [dragUi, setDragUi] = useState<{
    id: string
    mode: 'reorder' | 'transfer'
    dropKind: ExternalDropTarget['kind'] | null
  } | null>(null)

  const listRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const floatingGhostRef = useRef<HTMLDivElement>(null)
  const prevPosRef = useRef<Map<string, { x: number; y: number }>>(new Map())
  const justDraggedRef = useRef(false)
  const abortActiveDragRef = useRef<(() => void) | null>(null)

  const dragRef = useRef<{
    id: string
    payload: DragAssetPayload
    startX: number
    startY: number
    currentX: number
    currentY: number
    grabOffsetX: number
    grabOffsetY: number
    active: boolean
    mode: 'reorder' | 'transfer'
    canReorder: boolean
    initialOrder: string[]
    order: string[]
    isSingleRow: boolean
    hostLayerId: string | null
    hostIsDraft: boolean
    hoverTarget: ExternalDropTarget | null
  } | null>(null)

  useEffect(
    () => () => {
      abortActiveDragRef.current?.()
    },
    [],
  )

  const displayedIds = useMemo(() => {
    if (!liveOrder) return refImageIds
    const valid = new Set(refImageIds)
    const filtered = liveOrder.filter((id) => valid.has(id))
    const seen = new Set(filtered)
    for (const id of refImageIds) {
      if (!seen.has(id)) filtered.push(id)
    }
    return filtered
  }, [refImageIds, liveOrder])

  const syncDraggedRefAndMaybeSwap = useCallback(() => {
    const sess = dragRef.current
    const listEl = listRef.current
    if (!sess || !sess.active || sess.mode !== 'reorder' || !listEl) return

    const dragEl = itemRefs.current.get(sess.id)
    if (!dragEl) return

    const listRect = listEl.getBoundingClientRect()
    const desiredViewportLeft = sess.currentX - sess.grabOffsetX
    const desiredViewportTop = sess.currentY - sess.grabOffsetY
    const dragLeft = desiredViewportLeft - listRect.left
    const dragRight = dragLeft + dragEl.offsetWidth
    const dragTop = desiredViewportTop - listRect.top
    const dragCenterY = dragTop + dragEl.offsetHeight * 0.5
    const px = sess.currentX - listRect.left

    const order = sess.order
    const idx = order.indexOf(sess.id)
    if (idx !== -1) {
      const dragSlotTop = dragEl.offsetTop
      const dragSlotH = dragEl.offsetHeight
      let targetIdx = -1

      // 1) 同行左右相邻：中线迟滞判定，避免不等宽/边界抖动
      if (idx < order.length - 1) {
        const nextEl = itemRefs.current.get(order[idx + 1])
        if (
          nextEl &&
          Math.abs(nextEl.offsetTop - dragSlotTop) < dragSlotH * 0.5 &&
          Math.abs(dragCenterY - (nextEl.offsetTop + nextEl.offsetHeight * 0.5)) <
            nextEl.offsetHeight * 0.9 &&
          dragRight > nextEl.offsetLeft + nextEl.offsetWidth * 0.5
        ) {
          targetIdx = idx + 1
        }
      }
      if (targetIdx === -1 && idx > 0) {
        const prevEl = itemRefs.current.get(order[idx - 1])
        if (
          prevEl &&
          Math.abs(prevEl.offsetTop - dragSlotTop) < dragSlotH * 0.5 &&
          Math.abs(dragCenterY - (prevEl.offsetTop + prevEl.offsetHeight * 0.5)) <
            prevEl.offsetHeight * 0.9 &&
          dragLeft < prevEl.offsetLeft + prevEl.offsetWidth * 0.5
        ) {
          targetIdx = idx - 1
        }
      }

      // 2) 多行换行时跨行 2D 命中换位
      if (targetIdx === -1) {
        for (let i = 0; i < order.length; i++) {
          if (i === idx) continue
          const candEl = itemRefs.current.get(order[i])
          if (!candEl) continue
          const oTop = candEl.offsetTop
          const oH = candEl.offsetHeight
          if (Math.abs(oTop - dragSlotTop) < dragSlotH * 0.5) continue
          const oLeft = candEl.offsetLeft
          const oW = candEl.offsetWidth
          if (
            dragCenterY >= oTop + 2 &&
            dragCenterY <= oTop + oH - 2 &&
            px >= oLeft &&
            px <= oLeft + oW
          ) {
            targetIdx = i
            break
          }
        }
      }

      if (targetIdx !== -1 && targetIdx !== idx) {
        const snap = new Map<string, { x: number; y: number }>()
        for (const [k, node] of itemRefs.current.entries()) {
          if (k === sess.id) continue
          const r = node.getBoundingClientRect()
          snap.set(k, { x: r.left - listRect.left, y: r.top - listRect.top })
        }
        prevPosRef.current = snap

        const nextOrder = order.slice()
        const [moved] = nextOrder.splice(idx, 1)
        nextOrder.splice(targetIdx, 0, moved)
        sess.order = nextOrder
        setLiveOrder(nextOrder)
        return
      }
    }

    const dx = desiredViewportLeft - (listRect.left + dragEl.offsetLeft)
    const dy = desiredViewportTop - (listRect.top + dragEl.offsetTop)
    dragEl.style.transition = 'none'
    dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.05)`
  }, [])

  useLayoutEffect(() => {
    const sess = dragRef.current
    const listEl = listRef.current
    if (!sess || !sess.active || sess.mode !== 'reorder' || !listEl || !liveOrder) return

    const listRect = listEl.getBoundingClientRect()
    const dragEl = itemRefs.current.get(sess.id)
    if (dragEl) {
      const dx = sess.currentX - sess.grabOffsetX - (listRect.left + dragEl.offsetLeft)
      const dy = sess.currentY - sess.grabOffsetY - (listRect.top + dragEl.offsetTop)
      dragEl.style.transition = 'none'
      dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.05)`
    }

    const prevMap = prevPosRef.current
    if (prevMap.size === 0) return
    prevPosRef.current = new Map()

    const animatedNodes: HTMLDivElement[] = []
    for (const [k, oldPos] of prevMap.entries()) {
      if (k === sess.id) continue
      const node = itemRefs.current.get(k)
      if (!node) continue
      const deltaX = oldPos.x - node.offsetLeft
      const deltaY = oldPos.y - node.offsetTop
      if (Math.abs(deltaX) > 0.5 || Math.abs(deltaY) > 0.5) {
        node.style.transition = 'none'
        node.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`
        animatedNodes.push(node)
      }
    }

    if (animatedNodes.length > 0) {
      void listEl.offsetWidth
      for (const node of animatedNodes) {
        node.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
        node.style.transform = 'translate3d(0, 0, 0)'
      }
    }
  }, [liveOrder])

  useLayoutEffect(() => {
    if (dragUi?.mode !== 'transfer') return
    const sess = dragRef.current
    const ghost = floatingGhostRef.current
    if (sess && ghost) {
      ghost.style.transform = `translate3d(${sess.currentX - 36}px, ${sess.currentY - 36}px, 0)`
    }
  }, [dragUi?.mode, dragUi?.id])

  const startRefPointerDrag = (refId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const targetEl = e.target as HTMLElement | null
    if (targetEl?.closest('button')) return

    const tileEl = itemRefs.current.get(refId)
    const listEl = listRef.current
    if (!tileEl || !listEl) return

    const rect = tileEl.getBoundingClientRect()
    const initialOrder = refImageIds.slice()
    const canReorder = initialOrder.length > 1
    const isTouch = e.pointerType === 'touch'
    const isSingleRow = listEl.offsetHeight <= tileEl.offsetHeight * 1.5
    const hostLayerId =
      listEl.closest('[data-layer-dropzone]')?.getAttribute('data-layer-dropzone') ?? null
    const hostIsDraft = !!listEl.closest('[data-draft-dropzone="true"]')

    const payload: DragAssetPayload = {
      assetId: refId,
      sourceType: 'material',
      sessionId: activeSessionId,
      label: t('参考图', 'Reference'),
    }

    dragRef.current = {
      id: refId,
      payload,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      active: false,
      mode: canReorder ? 'reorder' : 'transfer',
      canReorder,
      initialOrder,
      order: initialOrder,
      isSingleRow,
      hostLayerId,
      hostIsDraft,
      hoverTarget: null,
    }

    const filterExternalTarget = (
      raw: ExternalDropTarget | null,
      cur: NonNullable<typeof dragRef.current>,
    ): ExternalDropTarget | null => {
      if (!raw) return null
      if (raw.kind === 'layer' && cur.hostLayerId && raw.layerId === cur.hostLayerId) return null
      if (raw.kind === 'draft' && cur.hostIsDraft) return null
      return raw
    }

    const evaluateMode = (clientX: number, clientY: number) => {
      const cur = dragRef.current
      if (!cur) return { nextMode: 'transfer' as const, externalTarget: null }
      const externalTarget = filterExternalTarget(findExternalDropTargetAt(clientX, clientY), cur)
      const listRect = listRef.current?.getBoundingClientRect()
      const outsideStrip =
        !listRect ||
        clientY < listRect.top - 22 ||
        clientY > listRect.bottom + 22 ||
        clientX < listRect.left - 22 ||
        clientX > listRect.right + 22
      const nextMode: 'reorder' | 'transfer' =
        !cur.canReorder || outsideStrip || !!externalTarget ? 'transfer' : 'reorder'
      return { nextMode, externalTarget }
    }

    const onWindowMove = (ev: PointerEvent) => {
      const cur = dragRef.current
      if (!cur) return
      const dx = ev.clientX - cur.startX
      const dy = ev.clientY - cur.startY

      if (!cur.active) {
        if (cur.isSingleRow && isTouch && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) {
          cleanupDrag(false)
          return
        }
        if (Math.hypot(dx, dy) < 6) return

        cur.active = true
        justDraggedRef.current = true
        cur.currentX = ev.clientX
        cur.currentY = ev.clientY
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'grabbing'

        const { nextMode, externalTarget } = evaluateMode(ev.clientX, ev.clientY)
        cur.mode = nextMode
        if (nextMode === 'reorder') {
          setLiveOrder(cur.order)
          setDragUi({ id: cur.id, mode: 'reorder', dropKind: null })
        } else {
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setDragUi({
            id: cur.id,
            mode: 'transfer',
            dropKind: externalTarget?.kind ?? null,
          })
        }
      }

      ev.preventDefault()
      cur.currentX = ev.clientX
      cur.currentY = ev.clientY

      const { nextMode, externalTarget } = evaluateMode(ev.clientX, ev.clientY)

      if (nextMode !== cur.mode) {
        if (nextMode === 'transfer') {
          for (const node of itemRefs.current.values()) {
            node.style.transition = ''
            node.style.transform = ''
          }
          if (cur.order.join(',') !== cur.initialOrder.join(',')) {
            cur.order = cur.initialOrder.slice()
          }
          setLiveOrder(null)
          cur.mode = 'transfer'
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setDragUi({
            id: cur.id,
            mode: 'transfer',
            dropKind: externalTarget?.kind ?? null,
          })
        } else {
          cur.hoverTarget = null
          setPointerAssetHover(null)
          cur.mode = 'reorder'
          setLiveOrder(cur.order)
          setDragUi({ id: cur.id, mode: 'reorder', dropKind: null })
          syncDraggedRefAndMaybeSwap()
        }
        return
      }

      if (cur.mode === 'transfer') {
        const ghost = floatingGhostRef.current
        if (ghost) {
          ghost.style.transform = `translate3d(${ev.clientX - 36}px, ${ev.clientY - 36}px, 0)`
        }
        if (!sameExternalDropTarget(cur.hoverTarget, externalTarget)) {
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setDragUi((prev) =>
            prev ? { ...prev, dropKind: externalTarget?.kind ?? null } : prev,
          )
        }
      } else {
        syncDraggedRefAndMaybeSwap()
      }
    }

    const cleanupDrag = (commit: boolean) => {
      window.removeEventListener('pointermove', onWindowMove)
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowCancel)
      abortActiveDragRef.current = null

      const cur = dragRef.current
      dragRef.current = null
      if (!cur) return

      if (cur.active) {
        document.body.style.userSelect = ''
        document.body.style.cursor = ''

        if (cur.mode === 'transfer') {
          const dropTarget = commit
            ? filterExternalTarget(findExternalDropTargetAt(cur.currentX, cur.currentY), cur) ||
              cur.hoverTarget
            : null
          setPointerAssetHover(null)
          if (dropTarget) {
            emitPointerAssetDrop({ target: dropTarget, payload: cur.payload })
          }
        } else {
          const dragEl = itemRefs.current.get(cur.id)
          if (dragEl) {
            dragEl.style.transition = 'transform 165ms cubic-bezier(0.22, 1, 0.36, 1)'
            dragEl.style.transform = 'translate3d(0, 0, 0)'
            const clearInline = () => {
              if (!dragRef.current) {
                dragEl.style.transition = ''
                dragEl.style.transform = ''
              }
            }
            setTimeout(clearInline, 180)
          }

          const finalOrder = cur.order
          if (commit && finalOrder.join(',') !== cur.initialOrder.join(',')) {
            onReorder(finalOrder)
          }
        }

        setDragUi(null)
        setLiveOrder(null)
        requestAnimationFrame(() => {
          setTimeout(() => {
            justDraggedRef.current = false
          }, 0)
        })
      }
    }

    const onWindowUp = () => cleanupDrag(true)
    const onWindowCancel = () => cleanupDrag(false)
    abortActiveDragRef.current = () => cleanupDrag(false)

    window.addEventListener('pointermove', onWindowMove, { passive: false })
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowCancel)
  }

  if (displayedIds.length === 0) return null

  const canReorder = displayedIds.length > 1
  const isDraggingAny = dragUi !== null
  const currentMarkupOwnerId = refImageIds[0]

  return (
    <div
      ref={listRef}
      onClickCapture={(e) => {
        if (justDraggedRef.current) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
      className="relative mb-3 flex flex-wrap items-center gap-2.5 select-none"
    >
      {displayedIds.map((refId, idx) => {
        const isDraggingThis = dragUi?.id === refId
        const isReorderingThis = isDraggingThis && dragUi?.mode === 'reorder'
        const isTransferringThis = isDraggingThis && dragUi?.mode === 'transfer'
        return (
          <div
            key={refId}
            ref={(node) => {
              if (node) itemRefs.current.set(refId, node)
              else itemRefs.current.delete(refId)
            }}
            onPointerDown={(e) => startRefPointerDrag(refId, e)}
            title={
              canReorder
                ? t(
                    '点击查看大图 · 条内拖动调顺序（#1 为主图与标注底图）· 拖到左侧其他工作区或对比台可直接导入',
                    'Click to preview · Drag to reorder (#1 is primary / mask base) · Drag to another workspace or Compare',
                  )
                : t(
                    '点击查看大图 · 按住可拖入左侧其他工作区作为参考图或右侧对比台',
                    'Click to preview · Hold & drag to another workspace or Compare',
                  )
            }
            className={`group/ref relative h-18 w-18 overflow-hidden rounded-xl bg-[var(--ps-img-bg)] border border-[var(--ps-edge)] shadow-2xs select-none ${
              isReorderingThis
                ? 'z-30 ring-2 ring-[var(--primary)] shadow-[var(--shadow-pop)] cursor-grabbing'
                : isTransferringThis
                  ? 'opacity-35 scale-95 transition duration-150 cursor-grabbing'
                  : 'cursor-grab'
            }`}
          >
            <AssetImg
              assetId={refId}
              variant="thumb"
              draggable={false}
              onClick={(e) => {
                e.stopPropagation()
                onPreview(refId, displayedIds)
              }}
              className={`h-full w-full object-cover select-none ${
                isDraggingThis ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            />

            {refId === currentMarkupOwnerId && markupAssetId && (
              <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary-fg)]">
                {t('标注', 'Mask')}
              </span>
            )}

            {canReorder && (
              <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/62 px-1 py-0.5 font-mono text-[9.5px] font-semibold leading-none text-white/90 tabular-nums backdrop-blur-xs">
                {idx + 1}
              </span>
            )}

            {!isDraggingAny && idx === 0 && (
              <button
                type="button"
                title={brushTitle}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenMarkup(refId)
                }}
                className="absolute top-1 left-1 rounded-md bg-stone-900/75 p-1 text-white opacity-0 transition group-hover/ref:opacity-100 cursor-pointer"
              >
                <Brush className="h-3 w-3" />
              </button>
            )}

            {!isDraggingAny && (
              <button
                type="button"
                title={removeTitle}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(refId)
                }}
                className="absolute top-1 right-1 rounded-md bg-stone-900/75 p-1 text-white opacity-0 transition group-hover/ref:opacity-100 hover:bg-rose-600 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )
      })}

      {dragUi?.mode === 'transfer' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={floatingGhostRef}
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 z-[75] flex flex-col items-center gap-1.5 will-change-transform"
          >
            <div className="h-18 w-18 overflow-hidden rounded-xl bg-[var(--ps-img-bg)] ring-2 ring-[var(--primary)] shadow-[var(--shadow-pop)]">
              <AssetImg
                assetId={dragUi.id}
                variant="thumb"
                draggable={false}
                className="h-full w-full object-cover select-none"
              />
            </div>
            {dragUi.dropKind && (
              <span className="whitespace-nowrap rounded-lg bg-[var(--primary)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--primary-fg)] shadow-[var(--shadow-pop)]">
                {dragUi.dropKind === 'compare'
                  ? t('松手加入对比台', 'Drop to Compare')
                  : dragUi.dropKind === 'new-session'
                    ? t('松手新建工作区并导入', 'Drop to Create Workspace')
                    : dragUi.dropKind === 'session'
                      ? t('松手导入该工作区参考图', 'Drop as Workspace Ref')
                      : dragUi.dropKind === 'draft'
                        ? t('松手加入新层参考图', 'Drop into New Layer')
                        : t('松手加入此层参考图', 'Drop into Layer')}
              </span>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
