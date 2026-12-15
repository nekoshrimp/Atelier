import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Database,
  ExternalLink,
  GripVertical,
  ImagePlus,
  Moon,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { hasDraftContent, useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { formatBytes } from '@/storage/imageMeta'
import {
  extractImageFilesFromTransfer,
  hasCompareDrag,
  hasStudioDrag,
  readDragAsset,
  readDragCompare,
} from '@/lib/dnd'
import {
  subscribePointerAssetDrop,
  subscribePointerAssetHover,
} from '@/lib/pointerAssetDrag'

interface SessionRowSnapshot {
  offsetTop: number
  offsetHeight: number
  title: string
  layerCount: number
  assetCount: number
  compareCount: number
  hasDraft: boolean
}

interface ExitingSessionGhost extends SessionRowSnapshot {
  ghostKey: string
}

function readCurrentTranslateY(el: HTMLElement): number {
  if (typeof window === 'undefined') return 0
  const tf = window.getComputedStyle(el).transform
  if (!tf || tf === 'none') return 0
  const m3d = tf.match(/^matrix3d\((.+)\)$/)
  if (m3d) {
    const vals = m3d[1].split(',').map(Number)
    return Number.isFinite(vals[13]) ? vals[13] : 0
  }
  const m2d = tf.match(/^matrix\((.+)\)$/)
  if (m2d) {
    const vals = m2d[1].split(',').map(Number)
    return Number.isFinite(vals[5]) ? vals[5] : 0
  }
  return 0
}

interface SessionSidebarProps {
  onOpenProviders: () => void
  onOpenBackup: () => void
  onSelectDone?: () => void
}

export function SessionSidebar({
  onOpenProviders,
  onOpenBackup,
  onSelectDone,
}: SessionSidebarProps) {
  const sessions = useStudioStore((s) => s.sessions)
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const layers = useStudioStore((s) => s.layers)
  const assets = useStudioStore((s) => s.assets)
  const activeTasks = useStudioStore((s) => s.activeTasks)
  const draftsBySession = useStudioStore((s) => s.draftsBySession)
  const usage = useStudioStore((s) => s.usage)
  const theme = useStudioStore((s) => s.theme)
  const systemTheme = useStudioStore((s) => s.systemTheme)
  const pinnedDefaultTheme = useStudioStore((s) => s.pinnedDefaultTheme)
  const providers = useStudioStore((s) => s.providers)
  const createSession = useStudioStore((s) => s.createSession)
  const createSessionWithImportedRef = useStudioStore((s) => s.createSessionWithImportedRef)
  const createSessionWithFiles = useStudioStore((s) => s.createSessionWithFiles)
  const selectSession = useStudioStore((s) => s.selectSession)
  const renameSession = useStudioStore((s) => s.renameSession)
  const reorderSessions = useStudioStore((s) => s.reorderSessions)
  const deleteSessionWithUndo = useStudioStore((s) => s.deleteSessionWithUndo)
  const importAssetToSessionAsRef = useStudioStore((s) => s.importAssetToSessionAsRef)
  const uploadMaterialFiles = useStudioStore((s) => s.uploadMaterialFiles)
  const addRefToDraft = useStudioStore((s) => s.addRefToDraft)
  const showToast = useStudioStore((s) => s.showToast)
  const toggleTheme = useStudioStore((s) => s.toggleTheme)
  const setCurrentThemeAsDefault = useStudioStore((s) => s.setCurrentThemeAsDefault)
  const { isEn, toggleLocale, t, sessionTitle } = useI18n()
  const sidebarId = useId()

  const effectiveDefaultTheme = pinnedDefaultTheme ?? systemTheme
  const isCurrentThemeDefault = theme === effectiveDefaultTheme

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [query, setQuery] = useState('')

  // 会话按住上下拖拽实时自动排序状态
  const [liveOrder, setLiveOrder] = useState<string[] | null>(null)
  const [draggingSessionId, setDraggingSessionId] = useState<string | null>(null)

  // 跨工作区拖入图片导入为参考图的悬停与落袋闪烁态
  const [nativeDropSessionId, setNativeDropSessionId] = useState<string | null>(null)
  const [pointerDropSessionId, setPointerDropSessionId] = useState<string | null>(null)
  const [nativeDropNewSession, setNativeDropNewSession] = useState(false)
  const [pointerDropNewSession, setPointerDropNewSession] = useState(false)
  const [importedFlashSessionId, setImportedFlashSessionId] = useState<string | null>(null)
  const importedFlashTimerRef = useRef<number | null>(null)

  const triggerImportedFlash = useCallback((sessionId: string) => {
    setImportedFlashSessionId(sessionId)
    if (importedFlashTimerRef.current !== null) {
      window.clearTimeout(importedFlashTimerRef.current)
    }
    importedFlashTimerRef.current = window.setTimeout(() => {
      importedFlashTimerRef.current = null
      setImportedFlashSessionId((cur) => (cur === sessionId ? null : cur))
    }, 900)
  }, [])

  useEffect(
    () => () => {
      if (importedFlashTimerRef.current !== null) {
        window.clearTimeout(importedFlashTimerRef.current)
      }
    },
    [],
  )

  const importAssetRef = useRef(importAssetToSessionAsRef)
  importAssetRef.current = importAssetToSessionAsRef
  const createSessionWithImportedRefFn = useRef(createSessionWithImportedRef)
  createSessionWithImportedRefFn.current = createSessionWithImportedRef

  useEffect(() => {
    const unsubHover = subscribePointerAssetHover((target) => {
      if (target?.kind === 'session' && target.sidebarId === sidebarId) {
        setPointerDropSessionId(target.sessionId)
        setPointerDropNewSession(false)
      } else if (target?.kind === 'new-session' && target.sidebarId === sidebarId) {
        setPointerDropSessionId(null)
        setPointerDropNewSession(true)
      } else {
        setPointerDropSessionId(null)
        setPointerDropNewSession(false)
      }
    })
    const unsubDrop = subscribePointerAssetDrop((event) => {
      if (event.target.kind === 'session' && event.target.sidebarId === sidebarId) {
        const targetId = event.target.sessionId
        void importAssetRef.current(event.payload.assetId, targetId).then((res) => {
          if (res) triggerImportedFlash(targetId)
        })
      } else if (event.target.kind === 'new-session' && event.target.sidebarId === sidebarId) {
        void createSessionWithImportedRefFn.current(event.payload.assetId).then((sess) => {
          if (sess) triggerImportedFlash(sess.id)
        })
      }
    })
    return () => {
      unsubHover()
      unsubDrop()
    }
  }, [sidebarId, triggerImportedFlash])

  const handleNewSessionDragOver = (e: React.DragEvent<HTMLButtonElement>) => {
    const dt = e.dataTransfer
    const canDrop =
      hasStudioDrag(dt) || hasCompareDrag(dt) || Array.from(dt.types || []).includes('Files')
    if (!canDrop) return
    e.preventDefault()
    e.stopPropagation()
    dt.dropEffect = 'copy'
    setNativeDropNewSession(true)
  }

  const handleNewSessionDragLeave = (e: React.DragEvent<HTMLButtonElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setNativeDropNewSession(false)
  }

  const handleNewSessionDrop = async (e: React.DragEvent<HTMLButtonElement>) => {
    setNativeDropNewSession(false)
    const studioPayload = readDragAsset(e.dataTransfer)
    if (studioPayload?.assetId) {
      e.preventDefault()
      e.stopPropagation()
      const sess = await createSessionWithImportedRef(studioPayload.assetId)
      if (sess) triggerImportedFlash(sess.id)
      return
    }
    const comparePayload = readDragCompare(e.dataTransfer)
    if (comparePayload?.assetId) {
      e.preventDefault()
      e.stopPropagation()
      const sess = await createSessionWithImportedRef(comparePayload.assetId)
      if (sess) triggerImportedFlash(sess.id)
      return
    }
    const files = extractImageFilesFromTransfer(e.dataTransfer)
    if (files.length) {
      e.preventDefault()
      e.stopPropagation()
      const sess = await createSessionWithFiles(files)
      if (sess) triggerImportedFlash(sess.id)
    }
  }

  const handleSessionDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    sessionId: string,
    isActive: boolean,
  ) => {
    const dt = e.dataTransfer
    const isFileDrop = Array.from(dt.types || []).includes('Files')
    const isCompareDrop = hasCompareDrag(dt)
    const isStudioDrop = hasStudioDrag(dt)
    if (!isStudioDrop && !isCompareDrop && !isFileDrop) return
    // 同工作区的普通图拖到自己身上跳过；来自跨工作区对比台或本地文件的图允许拖入任意工作区（含当前工作区）
    if (isActive && !isFileDrop && !isCompareDrop) return
    e.preventDefault()
    e.stopPropagation()
    dt.dropEffect = 'copy'
    setNativeDropSessionId((cur) => (cur === sessionId ? cur : sessionId))
  }

  const handleSessionDragLeave = (e: React.DragEvent<HTMLDivElement>, sessionId: string) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setNativeDropSessionId((cur) => (cur === sessionId ? null : cur))
  }

  const handleSessionDrop = async (
    e: React.DragEvent<HTMLDivElement>,
    sessionId: string,
    title: string,
    isActive: boolean,
  ) => {
    setNativeDropSessionId((cur) => (cur === sessionId ? null : cur))
    const studioPayload = readDragAsset(e.dataTransfer)
    if (studioPayload?.assetId) {
      if (isActive) return
      e.preventDefault()
      e.stopPropagation()
      const res = await importAssetToSessionAsRef(studioPayload.assetId, sessionId)
      if (res) triggerImportedFlash(sessionId)
      return
    }
    const comparePayload = readDragCompare(e.dataTransfer)
    if (comparePayload?.assetId) {
      e.preventDefault()
      e.stopPropagation()
      const res = await importAssetToSessionAsRef(comparePayload.assetId, sessionId)
      if (res) triggerImportedFlash(sessionId)
      return
    }
    const files = extractImageFilesFromTransfer(e.dataTransfer)
    if (files.length) {
      e.preventDefault()
      e.stopPropagation()
      const uploaded = await uploadMaterialFiles(files, sessionId)
      for (const meta of uploaded) {
        await addRefToDraft(sessionId, meta.id)
      }
      if (uploaded.length) {
        triggerImportedFlash(sessionId)
        const label = sessionTitle(title)
        showToast(
          t(
            `已导入 ${uploaded.length} 张图片为「${label}」的参考图`,
            `Imported ${uploaded.length} image(s) as reference into "${label}"`,
          ),
          'success',
        )
      }
    }
  }

  const listRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const prevVisualTopsRef = useRef<Map<string, number>>(new Map())
  const justDraggedRef = useRef(false)

  const dragSessionRef = useRef<{
    id: string
    startX: number
    startY: number
    currentY: number
    grabOffsetY: number
    active: boolean
    order: string[]
    rafId: number | null
  } | null>(null)

  const activeSessionIdRef = useRef<string>(activeSessionId)
  activeSessionIdRef.current = activeSessionId

  const prevActiveIdRef = useRef<string>(activeSessionId)
  const hasInitialMeasuredRef = useRef(false)
  const lastListSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 })

  // 新建 / 删除 / 空会话自动消失时的纵向推挤 FLIP 快照与离场残影
  const hasInitialListSnapshotRef = useRef(false)
  const prevWasFilteringRef = useRef(false)
  const prevListSnapshotRef = useRef<{
    order: string[]
    map: Map<string, SessionRowSnapshot>
  }>({ order: [], map: new Map() })
  const flipTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const ghostTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const [exitingGhosts, setExitingGhosts] = useState<ExitingSessionGhost[]>([])

  const [activeBar, setActiveBar] = useState<{
    rowY: number
    rowH: number
    barY: number
    barH: number
    visible: boolean
    animate: boolean
    curve: 'glide' | 'push'
  }>({ rowY: 0, rowH: 0, barY: 0, barH: 0, visible: false, animate: false, curve: 'glide' })

  const sessionStats = useMemo(() => {
    const layerCounts = new Map<string, number>()
    for (const l of layers) {
      layerCounts.set(l.sessionId, (layerCounts.get(l.sessionId) || 0) + 1)
    }
    const assetCounts = new Map<string, number>()
    for (const a of assets) {
      if (a.source === 'markup') continue
      assetCounts.set(a.sessionId, (assetCounts.get(a.sessionId) || 0) + 1)
    }
    const runningSessions = new Set(Object.values(activeTasks).map((t) => t.sessionId))
    return { layerCounts, assetCounts, runningSessions }
  }, [layers, assets, activeTasks])

  const orderedSessions = useMemo(() => {
    if (!liveOrder) return sessions
    const rank = new Map<string, number>()
    liveOrder.forEach((id, idx) => rank.set(id, idx))
    return sessions
      .slice()
      .sort((a, b) => (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999))
  }, [sessions, liveOrder])

  const isFiltering = query.trim().length > 0
  const canDragSessions = !isFiltering && orderedSessions.length > 1 && editingId === null

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q
      ? orderedSessions.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            sessionTitle(s.title).toLowerCase().includes(q),
        )
      : orderedSessions
  }, [orderedSessions, query, sessionTitle])

  const syncActiveBar = useCallback(
    (requestAnimate: boolean, curve: 'glide' | 'push' = 'glide') => {
      const row = itemRefs.current.get(activeSessionIdRef.current)
      if (!row || row.offsetHeight === 0) {
        setActiveBar((prev) =>
          prev.visible ? { ...prev, visible: false, animate: false } : prev,
        )
        return
      }
      const rowY = row.offsetTop
      const rowH = row.offsetHeight
      const insetY = 9
      const barY = rowY + insetY
      const barH = Math.max(16, rowH - insetY * 2)

      const canAnimate = requestAnimate && hasInitialMeasuredRef.current
      hasInitialMeasuredRef.current = true

      setActiveBar((prev) => {
        if (
          prev.visible &&
          prev.rowY === rowY &&
          prev.rowH === rowH &&
          prev.barY === barY &&
          prev.barH === barH
        ) {
          return prev
        }
        return {
          rowY,
          rowH,
          barY,
          barH,
          visible: true,
          animate: canAnimate,
          curve,
        }
      })
    },
    [],
  )

  useEffect(() => {
    const flipMap = flipTimersRef.current
    const ghostSet = ghostTimersRef.current
    return () => {
      for (const timer of flipMap.values()) clearTimeout(timer)
      flipMap.clear()
      for (const timer of ghostSet) clearTimeout(timer)
      ghostSet.clear()
    }
  }, [])

  // 新建会话 / 删除会话 / 空会话切走自动消失：上下推挤 FLIP 动效 + 选中滑条同步
  useLayoutEffect(() => {
    const switched = prevActiveIdRef.current !== activeSessionId
    prevActiveIdRef.current = activeSessionId

    const listEl = listRef.current
    const isVisibleInstance = !!listEl && listEl.offsetParent !== null

    const captureCurrentSnapshot = () => {
      const map = new Map<string, SessionRowSnapshot>()
      const order: string[] = []
      for (const s of filteredSessions) {
        const node = itemRefs.current.get(s.id)
        order.push(s.id)
        map.set(s.id, {
          offsetTop: node ? node.offsetTop : 0,
          offsetHeight: node ? node.offsetHeight : 0,
          title: s.title,
          layerCount: sessionStats.layerCounts.get(s.id) || 0,
          assetCount: sessionStats.assetCounts.get(s.id) || 0,
          compareCount: s.compareItems.length,
          hasDraft: hasDraftContent(draftsBySession[s.id]),
        })
      }
      prevListSnapshotRef.current = { order, map }
    }

    if (!hasInitialListSnapshotRef.current) {
      captureCurrentSnapshot()
      prevWasFilteringRef.current = isFiltering
      hasInitialListSnapshotRef.current = true
      if (draggingSessionId !== activeSessionId) {
        syncActiveBar(false)
      }
      return
    }

    const prevOrder = prevListSnapshotRef.current.order
    const prevMap = prevListSnapshotRef.current.map
    const currentIds = filteredSessions.map((s) => s.id)
    const currentIdSet = new Set(currentIds)

    const addedIds = currentIds.filter((id) => !prevMap.has(id))
    const removedIds = prevOrder.filter((id) => !currentIdSet.has(id))
    const listMembershipChanged = addedIds.length > 0 || removedIds.length > 0
    const canAnimateListShift =
      isVisibleInstance &&
      listMembershipChanged &&
      !isFiltering &&
      !prevWasFilteringRef.current &&
      !dragSessionRef.current

    if (canAnimateListShift && listEl) {
      // 1. 先读取幸存会话在被打断瞬间可能仍在飞行中的 translateY，计算真实视觉起点
      const survivingFlip: { id: string; node: HTMLDivElement; deltaY: number }[] = []
      for (const id of currentIds) {
        if (!prevMap.has(id)) continue
        const node = itemRefs.current.get(id)
        const prevMeta = prevMap.get(id)
        if (!node || !prevMeta || prevMeta.offsetHeight === 0) continue
        const inFlightY = readCurrentTranslateY(node)
        const wasVisualTop = prevMeta.offsetTop + inFlightY
        const deltaY = wasVisualTop - node.offsetTop
        if (Math.abs(deltaY) > 0.5) {
          survivingFlip.push({ id, node, deltaY })
        }
      }

      // 2. 为被删除或自动消失的会话生成原位渐隐收缩残影
      if (removedIds.length > 0) {
        const now = Date.now()
        const spawned: ExitingSessionGhost[] = []
        for (const remId of removedIds) {
          const meta = prevMap.get(remId)
          if (!meta || meta.offsetHeight === 0) continue
          spawned.push({
            ...meta,
            ghostKey: `${remId}_${now}`,
          })
        }
        if (spawned.length > 0) {
          const keysToDrop = new Set(spawned.map((g) => g.ghostKey))
          setExitingGhosts((prev) => [...prev, ...spawned])
          const gt = setTimeout(() => {
            ghostTimersRef.current.delete(gt)
            setExitingGhosts((prev) => prev.filter((g) => !keysToDrop.has(g.ghostKey)))
          }, 215)
          ghostTimersRef.current.add(gt)
        }
      }

      // 3. 批量设置新插入会话与被推挤会话的起始帧（零过渡）
      const addedNodes: { id: string; node: HTMLDivElement }[] = []
      for (const id of addedIds) {
        const node = itemRefs.current.get(id)
        if (!node) continue
        const oldTimer = flipTimersRef.current.get(id)
        if (oldTimer) clearTimeout(oldTimer)
        node.style.transition = 'none'
        node.style.opacity = '0'
        node.style.transform = 'translate3d(0, -12px, 0) scale(0.97)'
        addedNodes.push({ id, node })
      }

      for (const { id, node, deltaY } of survivingFlip) {
        const oldTimer = flipTimersRef.current.get(id)
        if (oldTimer) clearTimeout(oldTimer)
        node.style.transition = 'none'
        node.style.opacity = '1'
        node.style.transform = `translate3d(0, ${deltaY}px, 0)`
      }

      // 强制一次同步重排后统一推向目标态（260ms 丝滑挤下 / 挤上）
      void listEl.offsetHeight

      for (const { id, node } of addedNodes) {
        node.style.transition =
          'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 190ms ease-out'
        node.style.opacity = '1'
        node.style.transform = 'translate3d(0, 0, 0) scale(1)'
        const timer = setTimeout(() => {
          flipTimersRef.current.delete(id)
          if (dragSessionRef.current?.id !== id) {
            node.style.transition = ''
            node.style.transform = ''
            node.style.opacity = ''
          }
        }, 275)
        flipTimersRef.current.set(id, timer)
      }

      for (const { id, node } of survivingFlip) {
        node.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
        node.style.transform = 'translate3d(0, 0, 0)'
        const timer = setTimeout(() => {
          flipTimersRef.current.delete(id)
          if (dragSessionRef.current?.id !== id) {
            node.style.transition = ''
            node.style.transform = ''
            node.style.opacity = ''
          }
        }, 275)
        flipTimersRef.current.set(id, timer)
      }
    }

    prevWasFilteringRef.current = isFiltering
    if (!dragSessionRef.current) {
      captureCurrentSnapshot()
    }

    if (draggingSessionId !== activeSessionId) {
      if (canAnimateListShift) {
        syncActiveBar(true, 'push')
      } else {
        syncActiveBar(switched || draggingSessionId !== null, 'glide')
      }
    }
  }, [
    activeSessionId,
    filteredSessions,
    editingId,
    draggingSessionId,
    isFiltering,
    sessionStats,
    draftsBySession,
    syncActiveBar,
  ])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    lastListSizeRef.current = { w: el.clientWidth, h: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w === lastListSizeRef.current.w && h === lastListSizeRef.current.h) {
        return
      }
      lastListSizeRef.current = { w, h }
      syncActiveBar(false)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [syncActiveBar])

  /**
   * 纵向按住拖动会话实时换位与位置补偿（带不等高迟滞中线判定，零抖动往返）
   */
  const syncDraggedSessionAndMaybeSwap = useCallback(() => {
    const sess = dragSessionRef.current
    const listEl = listRef.current
    if (!sess || !sess.active || !listEl) return

    const dragEl = itemRefs.current.get(sess.id)
    if (!dragEl) return

    const listRect = listEl.getBoundingClientRect()
    const desiredViewportTop = sess.currentY - sess.grabOffsetY
    const desiredListY = desiredViewportTop - listRect.top + listEl.scrollTop
    const dragH = dragEl.offsetHeight
    const dragTop = desiredListY
    const dragBottom = desiredListY + dragH

    const order = sess.order
    const idx = order.indexOf(sess.id)
    if (idx !== -1) {
      let swapWith = -1
      if (idx < order.length - 1) {
        const nextEl = itemRefs.current.get(order[idx + 1])
        if (nextEl && dragBottom > nextEl.offsetTop + nextEl.offsetHeight * 0.5) {
          swapWith = idx + 1
        }
      }
      if (swapWith === -1 && idx > 0) {
        const prevEl = itemRefs.current.get(order[idx - 1])
        if (prevEl && dragTop < prevEl.offsetTop + prevEl.offsetHeight * 0.5) {
          swapWith = idx - 1
        }
      }

      if (swapWith !== -1) {
        const visualTops = new Map<string, number>()
        for (const [k, node] of itemRefs.current.entries()) {
          if (k === sess.id) continue
          const r = node.getBoundingClientRect()
          visualTops.set(k, r.top - listRect.top + listEl.scrollTop)
        }
        prevVisualTopsRef.current = visualTops

        const nextOrder = order.slice()
        const [moved] = nextOrder.splice(idx, 1)
        nextOrder.splice(swapWith, 0, moved)
        sess.order = nextOrder
        setLiveOrder(nextOrder)
        return
      }
    }

    const slotViewportTop = listRect.top - listEl.scrollTop + dragEl.offsetTop
    const dy = desiredViewportTop - slotViewportTop
    dragEl.style.transition = 'none'
    dragEl.style.transform = `translate3d(0, ${dy}px, 0) scale(1.015)`
  }, [])

  // 每次 liveOrder 实时换位后，在浏览器绘制前修正拖拽行位移并触发相邻会话纵向 FLIP 滑行
  useLayoutEffect(() => {
    const sess = dragSessionRef.current
    const listEl = listRef.current
    if (!sess || !sess.active || !listEl || !liveOrder) return

    const listRect = listEl.getBoundingClientRect()
    const dragEl = itemRefs.current.get(sess.id)
    if (dragEl) {
      const desiredViewportTop = sess.currentY - sess.grabOffsetY
      const slotViewportTop = listRect.top - listEl.scrollTop + dragEl.offsetTop
      const dy = desiredViewportTop - slotViewportTop
      dragEl.style.transition = 'none'
      dragEl.style.transform = `translate3d(0, ${dy}px, 0) scale(1.015)`
    }

    const prevMap = prevVisualTopsRef.current
    if (prevMap.size === 0) return
    prevVisualTopsRef.current = new Map()

    const animatedNodes: HTMLDivElement[] = []
    for (const [k, oldY] of prevMap.entries()) {
      const node = itemRefs.current.get(k)
      if (!node) continue
      const deltaY = oldY - node.offsetTop
      if (Math.abs(deltaY) > 0.5) {
        node.style.transition = 'none'
        node.style.transform = `translate3d(0, ${deltaY}px, 0)`
        animatedNodes.push(node)
      }
    }

    if (animatedNodes.length > 0) {
      void listEl.offsetHeight
      for (const node of animatedNodes) {
        node.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
        node.style.transform = 'translate3d(0, 0, 0)'
      }
    }
  }, [liveOrder])

  const startSessionPointerDrag = (sessionId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !canDragSessions) return
    const targetEl = e.target as HTMLElement | null
    if (targetEl?.closest('button, input')) return

    const rowEl = itemRefs.current.get(sessionId)
    if (!rowEl) return

    const rect = rowEl.getBoundingClientRect()
    const initialOrder = orderedSessions.map((s) => s.id)
    const isTouch = e.pointerType === 'touch'

    dragSessionRef.current = {
      id: sessionId,
      startX: e.clientX,
      startY: e.clientY,
      currentY: e.clientY,
      grabOffsetY: e.clientY - rect.top,
      active: false,
      order: initialOrder,
      rafId: null,
    }

    const runEdgeAutoScroll = () => {
      const cur = dragSessionRef.current
      const listEl = listRef.current
      if (!cur || !cur.active || !listEl) return

      const lr = listEl.getBoundingClientRect()
      const edgeZone = 40
      let speed = 0
      if (cur.currentY < lr.top + edgeZone) {
        speed = -Math.ceil(((lr.top + edgeZone - cur.currentY) / edgeZone) * 9)
      } else if (cur.currentY > lr.bottom - edgeZone) {
        speed = Math.ceil(((cur.currentY - (lr.bottom - edgeZone)) / edgeZone) * 9)
      }

      if (speed !== 0) {
        const prevScroll = listEl.scrollTop
        listEl.scrollTop += speed
        if (listEl.scrollTop !== prevScroll) {
          syncDraggedSessionAndMaybeSwap()
        }
      }
      cur.rafId = requestAnimationFrame(runEdgeAutoScroll)
    }

    const onWindowMove = (ev: PointerEvent) => {
      const cur = dragSessionRef.current
      if (!cur) return
      const dx = ev.clientX - cur.startX
      const dy = ev.clientY - cur.startY

      if (!cur.active) {
        if (isTouch && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) {
          cleanupDrag(false)
          return
        }
        if (Math.abs(dy) < 5) return

        cur.active = true
        justDraggedRef.current = true
        setDraggingSessionId(cur.id)
        setLiveOrder(cur.order)
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'grabbing'
        cur.rafId = requestAnimationFrame(runEdgeAutoScroll)
      }

      ev.preventDefault()
      cur.currentY = ev.clientY
      syncDraggedSessionAndMaybeSwap()
    }

    const cleanupDrag = (commit: boolean) => {
      window.removeEventListener('pointermove', onWindowMove)
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowCancel)

      const cur = dragSessionRef.current
      dragSessionRef.current = null
      if (!cur) return

      if (cur.rafId !== null) {
        cancelAnimationFrame(cur.rafId)
      }

      if (cur.active) {
        document.body.style.userSelect = ''
        document.body.style.cursor = ''

        const dragEl = itemRefs.current.get(cur.id)
        if (dragEl) {
          dragEl.style.transition = 'transform 165ms cubic-bezier(0.22, 1, 0.36, 1)'
          dragEl.style.transform = 'translate3d(0, 0, 0)'
          const clearInline = () => {
            if (!dragSessionRef.current) {
              dragEl.style.transition = ''
              dragEl.style.transform = ''
            }
          }
          setTimeout(clearInline, 180)
        }

        const finalOrder = cur.order
        if (commit) {
          void reorderSessions(finalOrder)
        }
        setDraggingSessionId(null)
        setLiveOrder(null)
        requestAnimationFrame(() => {
          syncActiveBar(false)
          setTimeout(() => {
            justDraggedRef.current = false
          }, 0)
        })
      }
    }

    const onWindowUp = () => cleanupDrag(true)
    const onWindowCancel = () => cleanupDrag(false)

    window.addEventListener('pointermove', onWindowMove, { passive: false })
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowCancel)
  }

  const startRename = (id: string, title: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingId(id)
    setEditTitle(title)
  }

  const commitRename = async () => {
    if (editingId && editTitle.trim()) {
      await renameSession(editingId, editTitle)
    }
    setEditingId(null)
  }

  const isDraggingActiveSession = draggingSessionId !== null && draggingSessionId === activeSessionId

  return (
    <div className="flex h-full flex-col bg-[var(--surface)] border-r border-[var(--border)] select-none">
      {/* 极简画室品牌头：左上角徽章改为 ZH/EN 语言切换按钮，副标题精简为「生图工作台」不挡字 */}
      <div className="flex items-center justify-between gap-1 px-3.5 pt-5 pb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={toggleLocale}
            title={t('Switch to English (EN)', '切换到简体中文')}
            aria-label={t('切换语言为英文', 'Switch language to Chinese')}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary)] font-bold leading-none text-[var(--primary-fg)] transition hover:opacity-90 active:scale-95 cursor-pointer ${
              isEn ? 'text-[12px]' : 'font-mono text-[10.5px] tracking-tight'
            }`}
          >
            {isEn ? '中' : 'EN'}
          </button>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold tracking-tight text-[var(--fg)]">
              Atelier
            </div>
            <div className="truncate text-[10px] text-[var(--fg-subtle)]">
              {t('生图工作台', 'Image Studio')}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isCurrentThemeDefault && (
            <button
              type="button"
              onClick={setCurrentThemeAsDefault}
              title={
                theme === systemTheme
                  ? t(
                      '恢复优先跟随电脑系统模式作为默认外观',
                      'Restore system appearance as default',
                    )
                  : t(
                      `将当前${theme === 'dark' ? '黑曜石深色' : '棉纸浅色'}设为每次打开的默认外观`,
                      `Set ${theme === 'dark' ? 'Obsidian Dark' : 'Cotton Light'} as default`,
                    )
              }
              className="whitespace-nowrap rounded-lg border border-[var(--border-strong)] bg-[var(--surface-2)] px-1.5 py-1 text-[10px] font-medium text-[var(--fg)] transition hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              {t('设为默认', 'Set Default')}
            </button>
          )}
          <button
            type="button"
            title={
              theme === 'dark'
                ? t('切换到棉纸浅色', 'Switch to Cotton Light')
                : t('切换到黑曜石深色', 'Switch to Obsidian Dark')
            }
            onClick={toggleTheme}
            className="rounded-lg p-1.5 text-[var(--fg)] transition hover:bg-[var(--surface-2)] cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-white" strokeWidth={2} />
            ) : (
              <Moon className="h-4 w-4 text-[var(--fg)]" strokeWidth={2} />
            )}
          </button>
        </div>
      </div>

      {/* 新建会话（点击新建，也可直接拖入任意图片自动创建新工作区并导入为参考图） */}
      <div className="px-3.5 pb-3">
        <button
          type="button"
          data-new-session-dropzone="true"
          data-session-sidebar-id={sidebarId}
          onDragOver={handleNewSessionDragOver}
          onDragLeave={handleNewSessionDragLeave}
          onDrop={(e) => void handleNewSessionDrop(e)}
          onClick={async () => {
            await createSession()
            onSelectDone?.()
          }}
          title={t(
            '点击新建会话 · 也可将任意图片直接拖到这里，自动新建工作区并导入为参考图',
            'Click for a new session · Or drop any image here to create a new workspace with it as reference',
          )}
          className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition active:scale-[0.99] cursor-pointer ${
            nativeDropNewSession || pointerDropNewSession
              ? 'bg-[var(--accent-soft)] text-[var(--fg)] ring-2 ring-[var(--primary)] scale-[1.01] cursor-copy'
              : 'bg-[var(--primary)] text-[var(--primary-fg)] hover:opacity-90'
          }`}
        >
          {nativeDropNewSession || pointerDropNewSession ? (
            <>
              <ImagePlus className="h-3.5 w-3.5" />
              {t('松手新建并导入参考图', 'Drop to Create & Import Ref')}
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              {t('新建会话', 'New Session')}
            </>
          )}
        </button>
      </div>

      <div className="px-3.5 pb-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--fg-subtle)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('筛选会话…', 'Filter sessions…')}
            className="w-full rounded-lg bg-[var(--surface-note)] py-1.5 pr-6 pl-7 text-xs text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none focus:ring-1 focus:ring-[var(--border-strong)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('清空筛选', 'Clear filter')}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-[var(--fg-subtle)] hover:text-[var(--fg)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* 会话列表 */}
      <div className="px-4 pb-2 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[var(--fg-subtle)]">
        <span>{t('会话空间', 'Workspaces')}</span>
        <span className="tabular-nums">{sessions.length}</span>
      </div>

      <div
        ref={listRef}
        onClickCapture={(e) => {
          if (justDraggedRef.current) {
            e.stopPropagation()
            e.preventDefault()
          }
        }}
        className="relative isolate flex-1 overflow-y-auto px-2.5 pb-3 flex flex-col gap-0.5"
      >
        {/* 共享滑行选中底块：工作区数据 0ms 瞬切，背景与左侧白条同步滑行（增删推挤时自动对齐 260ms 物理曲线） */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-2.5 left-2.5 z-0 rounded-xl bg-[var(--surface-2)]"
          style={{
            height: `${activeBar.rowH}px`,
            opacity: activeBar.visible && !isDraggingActiveSession ? 1 : 0,
            transform: `translate3d(0, ${activeBar.rowY}px, 0)`,
            transition: activeBar.animate
              ? activeBar.curve === 'push'
                ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), height 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease'
                : 'transform 330ms cubic-bezier(0.32, 0.72, 0, 1), height 330ms cubic-bezier(0.32, 0.72, 0, 1), opacity 120ms ease'
              : 'opacity 120ms ease',
            willChange: 'transform, height',
          }}
        />

        {/* 共享滑行左侧亮白条：从上到下/从下到上依次清晰滑过 */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-2.5 z-20 w-[3.5px] rounded-full bg-[var(--primary)]"
          style={{
            height: `${activeBar.barH}px`,
            opacity: activeBar.visible && !isDraggingActiveSession ? 1 : 0,
            transform: `translate3d(0, ${activeBar.barY}px, 0)`,
            boxShadow:
              theme === 'dark' ? '0 0 10px rgba(244, 244, 245, 0.38)' : 'none',
            transition: activeBar.animate
              ? activeBar.curve === 'push'
                ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), height 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease'
                : 'transform 330ms cubic-bezier(0.32, 0.72, 0, 1), height 330ms cubic-bezier(0.32, 0.72, 0, 1), opacity 120ms ease'
              : 'opacity 120ms ease',
            willChange: 'transform, height',
          }}
        />

        {/* 被删除或空白切走消失时的原位渐隐收缩残影 */}
        {exitingGhosts.map((ghost) => (
          <div
            key={ghost.ghostKey}
            aria-hidden="true"
            style={{
              top: `${ghost.offsetTop}px`,
              height: `${ghost.offsetHeight}px`,
            }}
            className="session-exit-ghost pointer-events-none absolute right-2.5 left-2.5 z-0 flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[var(--fg-muted)]"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium leading-snug">
                {sessionTitle(ghost.title)}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--fg-subtle)] tabular-nums">
                <span>
                  {isEn
                    ? `${ghost.layerCount} ${ghost.layerCount === 1 ? 'layer' : 'layers'}`
                    : `${ghost.layerCount} 层`}
                </span>
                {ghost.layerCount === 0 && ghost.hasDraft && (
                  <span>· {t('草稿', 'draft')}</span>
                )}
                {ghost.assetCount > 0 && (
                  <span>· {isEn ? `${ghost.assetCount} img` : `${ghost.assetCount} 图`}</span>
                )}
                {ghost.compareCount > 0 && (
                  <span>
                    · {t('对比', 'Cmp')} {ghost.compareCount}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}

        {filteredSessions.map((session) => {
          const active = session.id === activeSessionId
          const layerCount = sessionStats.layerCounts.get(session.id) || 0
          const assetCount = sessionStats.assetCounts.get(session.id) || 0
          const isRunning = sessionStats.runningSessions.has(session.id)
          const isEditing = editingId === session.id
          const isDraggingThis = draggingSessionId === session.id
          const isDropHot =
            nativeDropSessionId === session.id ||
            (!active && pointerDropSessionId === session.id)
          const isImportedFlashed = importedFlashSessionId === session.id

          return (
            <div
              key={session.id}
              ref={(node) => {
                if (node) itemRefs.current.set(session.id, node)
                else itemRefs.current.delete(session.id)
              }}
              data-session-dropzone={!active ? session.id : undefined}
              data-session-sidebar-id={!active ? sidebarId : undefined}
              onPointerDown={(e) => startSessionPointerDrag(session.id, e)}
              onDragOver={(e) => handleSessionDragOver(e, session.id, active)}
              onDragLeave={(e) => handleSessionDragLeave(e, session.id)}
              onDrop={(e) => void handleSessionDrop(e, session.id, session.title, active)}
              onClick={() => {
                if (!isEditing) {
                  selectSession(session.id)
                  onSelectDone?.()
                }
              }}
              onDoubleClick={(e) => startRename(session.id, sessionTitle(session.title), e)}
              title={
                canDragSessions
                  ? t(
                      '单击切换工作区 · 按住上下拖动可排序 · 双击重命名 · 支持拖入任意图片导入为参考图',
                      'Click to switch · Hold & drag to reorder · Double-click to rename · Drop any image here to import as reference',
                    )
                  : t(
                      '支持拖入图片导入为参考图',
                      'Drop images here to import as reference',
                    )
              }
              className={`group relative flex items-center gap-2 rounded-xl px-3 py-2.5 text-left transition-colors duration-200 ${
                isDraggingThis
                  ? `z-30 shadow-[var(--shadow-pop)] ring-1 ring-[var(--border-strong)] cursor-grabbing ${
                      active
                        ? 'bg-[var(--surface-2)] text-[var(--fg)]'
                        : 'bg-[var(--surface-card)] text-[var(--fg)]'
                    }`
                  : isDropHot
                    ? 'z-20 bg-[var(--accent-soft)] text-[var(--fg)] ring-2 ring-[var(--primary)] cursor-copy'
                    : isImportedFlashed
                      ? 'z-10 jump-flash bg-[var(--accent-soft)]/70 text-[var(--fg)] cursor-pointer'
                      : active
                        ? 'z-10 text-[var(--fg)] cursor-pointer'
                        : 'z-10 text-[var(--fg-muted)] hover:bg-[var(--surface-2)]/45 hover:text-[var(--fg)] cursor-pointer'
              }`}
            >
              {/* 若正在直接拖拽当前选中会话，让亮白条随该卡片一起跟手移动 */}
              {isDraggingThis && active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[9px] bottom-[9px] left-0 w-[3.5px] rounded-full bg-[var(--primary)]"
                  style={{
                    boxShadow:
                      theme === 'dark' ? '0 0 10px rgba(244, 244, 245, 0.38)' : 'none',
                  }}
                />
              )}

              {isRunning && (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)] animate-pulse" />
              )}

              {isEditing ? (
                <div
                  className="flex flex-1 items-center gap-1 min-w-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename()
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                    autoFocus
                    className="w-full min-w-0 rounded-md bg-[var(--bg)] px-2 py-0.5 text-xs text-[var(--fg)] outline-none ring-1 ring-[var(--border-strong)]"
                  />
                  <button
                    type="button"
                    onClick={() => void commitRename()}
                    className="p-1 text-[var(--success)] hover:bg-[var(--surface-hover)] rounded cursor-pointer"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="p-1 text-[var(--fg-subtle)] hover:bg-[var(--surface-hover)] rounded cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium leading-snug">
                      {sessionTitle(session.title)}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--fg-subtle)] tabular-nums">
                      <span>
                        {isEn
                          ? `${layerCount} ${layerCount === 1 ? 'layer' : 'layers'}`
                          : `${layerCount} 层`}
                      </span>
                      {layerCount === 0 && hasDraftContent(draftsBySession[session.id]) && (
                        <span className="text-[var(--accent)]">· {t('草稿', 'draft')}</span>
                      )}
                      {assetCount > 0 && (
                        <span>
                          · {isEn ? `${assetCount} img` : `${assetCount} 图`}
                        </span>
                      )}
                    </div>
                  </div>
                  {isDropHot ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary-fg)] shadow-2xs">
                      <ImagePlus className="h-3 w-3" />
                      {t('导入参考图', 'Import Ref')}
                    </span>
                  ) : (
                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    {canDragSessions && (
                      <span
                        aria-hidden="true"
                        className="p-1 text-[var(--fg-subtle)]/70 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="h-3 w-3" />
                      </span>
                    )}
                    <button
                      type="button"
                      title={t('重命名（或双击标题）', 'Rename (or double-click title)')}
                      onClick={(e) => startRename(session.id, sessionTitle(session.title), e)}
                      className="rounded-md p-1 text-[var(--fg-subtle)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        title={t('删除会话', 'Delete session')}
                        onClick={(e) => {
                          e.stopPropagation()
                          void deleteSessionWithUndo(session.id)
                        }}
                        className="rounded-md p-1 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>

      {/* 底部低频设置与本地隐私说明 */}
      <div className="border-t border-[var(--border)] p-3 space-y-0.5">
        <button
          type="button"
          onClick={onOpenProviders}
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--fg-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Sliders className="h-3.5 w-3.5 text-[var(--fg-subtle)]" />
            {t('接口通道', 'API Channels')}
          </span>
          <span className="text-[11px] tabular-nums text-[var(--fg-subtle)]">
            {providers.length}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenBackup}
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--fg-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-[var(--fg-subtle)]" />
            {t('本地存储与备份', 'Storage & Backup')}
          </span>
          <span className="text-[11px] tabular-nums text-[var(--fg-subtle)]">
            {formatBytes(usage?.businessBytes)}
          </span>
        </button>

        <a
          href="https://github.com/nekoshrimp/Atelier"
          target="_blank"
          rel="noopener noreferrer"
          title="https://github.com/nekoshrimp/Atelier"
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs text-[var(--fg-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="currentColor"
              className="h-3.5 w-3.5 text-[var(--fg-subtle)]"
            >
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            {t('GitHub 开源仓库', 'GitHub')}
          </span>
          <ExternalLink className="h-3 w-3 text-[var(--fg-subtle)]" />
        </a>

        <div
          className="pt-2 px-2.5 flex items-start gap-1.5 text-[10px] leading-snug text-[var(--fg-subtle)]"
          title={t(
            '本站仅开启 Cloudflare Web 分析（匿名访问统计），所有 API Key、提示词与原图 100% 仅保存在本机浏览器',
            'Only Cloudflare Web Analytics (anonymous pageviews) is enabled; all API keys, prompts, and images stay 100% in your local browser.',
          )}
        >
          <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0 opacity-75" />
          <span>
            {t(
              '本站仅开启 CF Web 分析，其余 100% 本地',
              'Only CF Web Analytics · Everything else 100% local',
            )}
          </span>
        </div>
      </div>
    </div>
  )
}
