import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Check,
  ChevronsUpDown,
  ChevronUp,
  Code2,
  GripVertical,
  ImagePlus,
  Link2,
  Maximize2,
  Pencil,
  RotateCcw,
  Sliders,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { AssetImg } from './AssetImg'
import { ModelAliasInput } from './ModelAliasInput'
import { SlidingPills } from './SlidingPills'
import { SmoothWidth } from './SmoothWidth'
import {
  extractImageFilesFromTransfer,
  hasCompareDrag,
  readDragCompare,
  type DragAssetPayload,
} from '@/lib/dnd'
import {
  emitPointerAssetDrop,
  findExternalDropTargetAt,
  sameExternalDropTarget,
  setPointerAssetHover,
  type ExternalDropTarget,
} from '@/lib/pointerAssetDrag'
import { resolveModelDisplayName } from '@/lib/modelNames'
import {
  computeChannelSwitch,
  groupModelChoicesByName,
  moveKeyBlockInOrder,
  pickTargetForChannelFilter,
  type ModelChoiceItem,
  type ModelGroupItem,
} from '@/lib/modelGroups'
import { buildModelRankMap } from '@/storage/providers'
import {
  getModelParamSchema,
  sanitizeModelParamsPatch,
  summarizeModelParams,
  type ModelControlSpec,
} from '@/protocols'
import {
  modelTargetKey,
  type AssetMeta,
  type GenerationParams,
  type ModelTarget,
} from '@/types/studio'

interface BottomDockProps {
  onOpenProviders: () => void
  onPickMaterial: (assetId: string) => void
  onRevertLastMaterialPick?: (assetId: string) => void
  onPreviewAsset: (assetId: string, list: string[]) => void
}

interface ChannelPickerPopoverState {
  groupKey: string
  source: 'bar' | 'drawer' | 'header'
  triggerEl: HTMLElement
  anchorCenterX: number
  anchorTop: number
  anchorBottom: number
  placement: 'above' | 'below'
  closing: boolean
}

interface DragGroupEntry {
  renderKey: string
  memberKeys: string[]
}

export function BottomDock({
  onOpenProviders,
  onPickMaterial,
  onRevertLastMaterialPick,
  onPreviewAsset,
}: BottomDockProps) {
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const assets = useStudioStore((s) => s.assets)
  const providers = useStudioStore((s) => s.providers)
  const selectedTargets = useStudioStore((s) => s.selectedTargets)
  const modelOrder = useStudioStore((s) => s.modelOrder)
  const modelAliases = useStudioStore((s) => s.modelAliases)
  const modelParamsByTarget = useStudioStore((s) => s.modelParamsByTarget)
  const preferredChannelByGroup = useStudioStore((s) => s.preferredModelChannels)
  const crossChannelParamSync = useStudioStore((s) => s.crossChannelParamSync)
  const appliedParamNotice = useStudioStore((s) => s.appliedParamNotice)
  const jumpSignal = useStudioStore((s) => s.jumpSignal)

  const toggleModelTarget = useStudioStore((s) => s.toggleModelTarget)
  const setSelectedTargets = useStudioStore((s) => s.setSelectedTargets)
  const clearSelectedTargets = useStudioStore((s) => s.clearSelectedTargets)
  const setModelOrder = useStudioStore((s) => s.setModelOrder)
  const setPreferredModelChannel = useStudioStore((s) => s.setPreferredModelChannel)
  const getEffectiveModelParams = useStudioStore((s) => s.getEffectiveModelParams)
  const patchModelParams = useStudioStore((s) => s.patchModelParams)
  const resetModelParams = useStudioStore((s) => s.resetModelParams)
  const setCrossChannelParamSync = useStudioStore((s) => s.setCrossChannelParamSync)
  const carryOverModelParams = useStudioStore((s) => s.carryOverModelParams)
  const undoAppliedRunParams = useStudioStore((s) => s.undoAppliedRunParams)
  const uploadMaterialFiles = useStudioStore((s) => s.uploadMaterialFiles)
  const resolveAssetForSession = useStudioStore((s) => s.resolveAssetForSession)
  const showToast = useStudioStore((s) => s.showToast)
  const toggleFavorite = useStudioStore((s) => s.toggleFavorite)
  const reorderSessionAssets = useStudioStore((s) => s.reorderSessionAssets)
  const deleteAssetWithUndo = useStudioStore((s) => s.deleteAssetWithUndo)
  const { locale, t } = useI18n()

  // 默认显示参考图，顺序：参考图 → 成品 → 收藏 → 全部
  const [materialFilter, setMaterialFilter] = useState<'uploaded' | 'generated' | 'fav' | 'all'>(
    'uploaded',
  )
  const [editingTargetKey, setEditingTargetKey] = useState<string | null>(null)
  // 记住最近一次打开的模型 key，使抽屉向下推回关闭的过程中内容保持稳定不闪烁
  const [retainedTargetKey, setRetainedTargetKey] = useState<string | null>(null)
  // 多渠道时抽屉顶部的通道筛选（默认 '__all__' 混排去重全部模型，支持跨通道自由拖拽排序）
  const [drawerChannelFilter, setDrawerChannelFilter] = useState<string>('__all__')
  // 同名多渠道胶囊点击渠道名时向上丝滑飞出的渠道切换浮层
  const [channelPicker, setChannelPicker] = useState<ChannelPickerPopoverState | null>(null)
  const [channelPopoverLayout, setChannelPopoverLayout] = useState<{
    left: number
    caretX: number
  } | null>(null)
  const [materialDragOver, setMaterialDragOver] = useState(false)
  const [flashedAssetId, setFlashedAssetId] = useState<string | null>(null)
  const [flashedModelKey, setFlashedModelKey] = useState<string | null>(null)
  // 保留最近一次已应用提示内容，使底部提示条收缩关闭动画期间文字不瞬闪消失
  const [retainedAppliedNotice, setRetainedAppliedNotice] = useState(appliedParamNotice)

  // 收起底栏与展开抽屉共享的按住拖拽实时自动排序状态
  const [liveOrder, setLiveOrder] = useState<string[] | null>(null)
  const [dragState, setDragState] = useState<{ key: string; mode: 'bar' | 'drawer' } | null>(null)

  // 会话素材条双模指针拖拽：条内横向 FLIP 实时调序 + 拖出后悬浮转移到层/对比台
  const [liveMaterialOrder, setLiveMaterialOrder] = useState<string[] | null>(null)
  const [materialDragUi, setMaterialDragUi] = useState<{
    assetId: string
    mode: 'reorder' | 'transfer'
    dropKind: ExternalDropTarget['kind'] | null
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const materialStripRef = useRef<HTMLDivElement>(null)
  const materialThumbRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const prevMaterialLeftsRef = useRef<Map<string, number>>(new Map())
  const materialJustDraggedRef = useRef(false)
  const floatingGhostRef = useRef<HTMLDivElement>(null)
  const abortMaterialDragRef = useRef<(() => void) | null>(null)

  const drawerPanelRef = useRef<HTMLDivElement>(null)
  const drawerModelListRef = useRef<HTMLDivElement>(null)
  const drawerChipIndicatorRef = useRef<HTMLSpanElement>(null)
  const drawerModelChipRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const bottomBarRef = useRef<HTMLDivElement>(null)
  const capsuleStripRef = useRef<HTMLDivElement>(null)
  const capsuleRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const channelPopoverRef = useRef<HTMLDivElement>(null)
  const channelPickerCloseTimerRef = useRef<number | null>(null)

  const prevBarLeftsRef = useRef<Map<string, number>>(new Map())
  const prevDrawerPosRef = useRef<Map<string, { x: number; y: number }>>(new Map())
  const justDraggedRef = useRef(false)
  const wasDrawerOpenRef = useRef(false)
  const recentMaterialClickRef = useRef<{ assetId: string; at: number } | null>(null)
  const lastMaterialPreviewRef = useRef<{ assetId: string; at: number } | null>(null)

  const materialDragRef = useRef<{
    assetId: string
    sessionId: string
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
    rafId: number | null
    hoverTarget: ExternalDropTarget | null
  } | null>(null)

  useEffect(
    () => () => {
      recentMaterialClickRef.current = null
      abortMaterialDragRef.current?.()
      if (channelPickerCloseTimerRef.current !== null) {
        window.clearTimeout(channelPickerCloseTimerRef.current)
        channelPickerCloseTimerRef.current = null
      }
    },
    [],
  )

  const dragSessionRef = useRef<{
    key: string
    mode: 'bar' | 'drawer'
    startX: number
    startY: number
    currentX: number
    currentY: number
    grabOffsetX: number
    grabOffsetY: number
    active: boolean
    order: string[]
    groups: DragGroupEntry[]
    rafId: number | null
  } | null>(null)

  useEffect(() => {
    if (editingTargetKey) {
      setRetainedTargetKey(editingTargetKey)
    }
  }, [editingTargetKey])

  const drawerOpen = editingTargetKey !== null
  // 只要抽屉已处于展开态（含刚刚点完选项立刻点外部推回的收起过程），内部白色滑块都保持完整滑行动画不打断
  const allowInnerPillSlide = wasDrawerOpenRef.current

  useEffect(() => {
    wasDrawerOpenRef.current = drawerOpen
  }, [drawerOpen])

  const hasMultiProviders = providers.length > 1

  const updatePreferredChannel = useCallback(
    (groupKey: string, choiceKey: string) => {
      setPreferredModelChannel(groupKey, choiceKey)
    },
    [setPreferredModelChannel],
  )

  useEffect(() => {
    if (!appliedParamNotice) {
      setFlashedModelKey(null)
      return
    }
    setRetainedAppliedNotice(appliedParamNotice)
    const targetKey = modelTargetKey(appliedParamNotice.target)
    setFlashedModelKey(targetKey)
    const matchedGroup = groupedModelItems.find((g) => g.choices.some((c) => c.key === targetKey))
    if (matchedGroup) {
      capsuleRefs.current
        .get(matchedGroup.groupKey)
        ?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
    const timer = window.setTimeout(() => setFlashedModelKey(null), 1300)
    return () => window.clearTimeout(timer)
  }, [appliedParamNotice?.id])

  const closeChannelPicker = useCallback((immediate = false) => {
    if (channelPickerCloseTimerRef.current !== null) {
      window.clearTimeout(channelPickerCloseTimerRef.current)
      channelPickerCloseTimerRef.current = null
    }
    if (immediate) {
      setChannelPicker(null)
      return
    }
    setChannelPicker((prev) => {
      if (!prev || prev.closing) return prev
      channelPickerCloseTimerRef.current = window.setTimeout(() => {
        channelPickerCloseTimerRef.current = null
        setChannelPicker((cur) => (cur?.closing ? null : cur))
      }, 140)
      return { ...prev, closing: true }
    })
  }, [])

  const toggleChannelPicker = useCallback(
    (groupKey: string, source: 'bar' | 'drawer' | 'header', triggerEl: HTMLElement) => {
      if (channelPickerCloseTimerRef.current !== null) {
        window.clearTimeout(channelPickerCloseTimerRef.current)
        channelPickerCloseTimerRef.current = null
      }
      setChannelPicker((prev) => {
        if (prev && !prev.closing && prev.groupKey === groupKey && prev.source === source) {
          channelPickerCloseTimerRef.current = window.setTimeout(() => {
            channelPickerCloseTimerRef.current = null
            setChannelPicker((cur) => (cur?.closing ? null : cur))
          }, 140)
          return { ...prev, closing: true }
        }
        const rect = triggerEl.getBoundingClientRect()
        const placement: 'above' | 'below' = rect.top < 150 ? 'below' : 'above'
        return {
          groupKey,
          source,
          triggerEl,
          anchorCenterX: rect.left + rect.width / 2,
          anchorTop: rect.top,
          anchorBottom: rect.bottom,
          placement,
          closing: false,
        }
      })
    },
    [],
  )

  useEffect(() => {
    if (
      drawerChannelFilter !== '__all__' &&
      !providers.some((p) => p.id === drawerChannelFilter && p.models.length > 0)
    ) {
      setDrawerChannelFilter('__all__')
    }
  }, [providers, drawerChannelFilter])

  // 抽屉关闭时立即收起附着在抽屉内部的渠道切换浮层
  useEffect(() => {
    if (
      !drawerOpen &&
      channelPicker &&
      (channelPicker.source === 'drawer' || channelPicker.source === 'header')
    ) {
      closeChannelPicker(true)
    }
  }, [drawerOpen, channelPicker, closeChannelPicker])

  /**
   * 严格按当前工作区（sessionId）一对一隔离，零跨会话串图。
   */
  const { sessionMaterials, tabCounts } = useMemo(() => {
    const scoped = assets.filter(
      (a) => a.sessionId === activeSessionId && a.source !== 'markup' && !a.hiddenFromLibrary,
    )
    const uploaded = scoped.filter(
      (a) => a.source === 'reference-uploaded' || a.source === 'imported',
    )
    const generated = scoped.filter((a) => a.source === 'generated')
    const fav = scoped.filter((a) => a.favorite)
    const current =
      materialFilter === 'uploaded'
        ? uploaded
        : materialFilter === 'generated'
          ? generated
          : materialFilter === 'fav'
            ? fav
            : scoped
    return {
      sessionMaterials: current,
      tabCounts: {
        uploaded: uploaded.length,
        generated: generated.length,
        fav: fav.length,
        all: scoped.length,
      },
    }
  }, [assets, activeSessionId, materialFilter])

  const effectiveOrder = liveOrder ?? modelOrder

  const modelRankMap = useMemo(
    () => buildModelRankMap(effectiveOrder, providers),
    [effectiveOrder, providers],
  )

  const allModelChoices = useMemo(() => {
    const list: ModelChoiceItem[] = []
    for (const p of providers) {
      for (const m of p.models) {
        list.push({
          providerId: p.id,
          providerName: p.name,
          model: m,
          displayName: resolveModelDisplayName(modelAliases, m, p.id),
          key: modelTargetKey({ providerId: p.id, model: m }),
        })
      }
    }
    if (list.length <= 1) return list
    return list
      .slice()
      .sort((a, b) => (modelRankMap.get(a.key) ?? 99999) - (modelRankMap.get(b.key) ?? 99999))
  }, [providers, modelRankMap, modelAliases])

  const activeInspectKey = editingTargetKey ?? retainedTargetKey

  // 跨渠道同名模型自动聚合（用于底栏胶囊与抽屉「全部通道」视图，不再重复罗列同名模型）
  const groupedModelItems = useMemo(
    () =>
      groupModelChoicesByName(
        allModelChoices,
        selectedTargets,
        preferredChannelByGroup,
        activeInspectKey,
      ),
    [allModelChoices, selectedTargets, preferredChannelByGroup, activeInspectKey],
  )

  const visibleDrawerItems = useMemo<ModelGroupItem[]>(() => {
    if (!hasMultiProviders || drawerChannelFilter === '__all__') {
      return groupedModelItems
    }
    const checkedKeySet = new Set(selectedTargets.map((t) => modelTargetKey(t)))
    return allModelChoices
      .filter((c) => c.providerId === drawerChannelFilter)
      .map((c) => ({
        groupKey: `channel::${c.key}`,
        displayName: c.displayName,
        activeChoice: c,
        choices: [c],
        checkedChoices: checkedKeySet.has(c.key) ? [c] : [],
      }))
  }, [
    hasMultiProviders,
    drawerChannelFilter,
    groupedModelItems,
    allModelChoices,
    selectedTargets,
  ])

  const inspectedChoice = useMemo(() => {
    if (allModelChoices.length === 0) return null
    if (activeInspectKey) {
      const matched = allModelChoices.find((c) => c.key === activeInspectKey)
      if (matched) return matched
    }
    return (
      (selectedTargets[0]
        ? allModelChoices.find((c) => c.key === modelTargetKey(selectedTargets[0]))
        : null) ||
      allModelChoices[0] ||
      null
    )
  }, [activeInspectKey, allModelChoices, selectedTargets])

  const inspectedGroup = useMemo(() => {
    if (!inspectedChoice) return null
    return (
      groupedModelItems.find((g) => g.choices.some((c) => c.key === inspectedChoice.key)) || null
    )
  }, [groupedModelItems, inspectedChoice])

  const inspectedDrawerRenderKey = useMemo(() => {
    if (!inspectedChoice) return ''
    const matched = visibleDrawerItems.find((item) =>
      item.choices.some((c) => c.key === inspectedChoice.key),
    )
    return matched?.groupKey || ''
  }, [visibleDrawerItems, inspectedChoice])

  const inspectedKey = inspectedChoice?.key || ''
  const inspectedDrawerRenderKeyRef = useRef<string>(inspectedDrawerRenderKey)
  inspectedDrawerRenderKeyRef.current = inspectedDrawerRenderKey
  const prevInspectedKeyRef = useRef<string>(inspectedKey)
  const prevInspectedRenderKeyRef = useRef<string>(inspectedDrawerRenderKey)
  const hasDrawerChipMeasuredRef = useRef(false)
  const lastDrawerModelListSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 })
  const [drawerChipRect, setDrawerChipRect] = useState<{
    x: number
    y: number
    w: number
    h: number
    visible: boolean
    animate: boolean
  }>({ x: 0, y: 0, w: 0, h: 0, visible: false, animate: false })

  const syncDrawerChipRect = useCallback((requestAnimate: boolean) => {
    const chip = drawerModelChipRefs.current.get(inspectedDrawerRenderKeyRef.current)
    if (!chip || chip.offsetWidth === 0) {
      setDrawerChipRect((prev) =>
        prev.visible ? { ...prev, visible: false, animate: false } : prev,
      )
      return
    }
    const x = chip.offsetLeft
    const y = chip.offsetTop
    const w = chip.offsetWidth
    const h = chip.offsetHeight
    const canAnimate = requestAnimate && hasDrawerChipMeasuredRef.current
    hasDrawerChipMeasuredRef.current = true

    setDrawerChipRect((prev) => {
      if (prev.visible && prev.x === x && prev.y === y && prev.w === w && prev.h === h) {
        return prev
      }
      return { x, y, w, h, visible: true, animate: canAnimate }
    })
  }, [])

  useLayoutEffect(() => {
    const keyChanged = prevInspectedKeyRef.current !== inspectedKey
    const renderKeyChanged = prevInspectedRenderKeyRef.current !== inspectedDrawerRenderKey
    prevInspectedKeyRef.current = inspectedKey
    prevInspectedRenderKeyRef.current = inspectedDrawerRenderKey
    const isDraggingInspectedInDrawer =
      dragState?.mode === 'drawer' && dragState.key === inspectedDrawerRenderKey
    if (!isDraggingInspectedInDrawer) {
      syncDrawerChipRect(
        (keyChanged || renderKeyChanged || dragState !== null) && allowInnerPillSlide,
      )
    }
  }, [
    inspectedKey,
    inspectedDrawerRenderKey,
    visibleDrawerItems,
    allowInnerPillSlide,
    dragState,
    syncDrawerChipRect,
  ])

  useLayoutEffect(() => {
    const el = drawerModelListRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    lastDrawerModelListSizeRef.current = { w: el.clientWidth, h: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (
        w === lastDrawerModelListSizeRef.current.w &&
        h === lastDrawerModelListSizeRef.current.h
      ) {
        return
      }
      lastDrawerModelListSizeRef.current = { w, h }
      syncDrawerChipRect(false)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [syncDrawerChipRect])

  // 抽屉内切换渠道触发胶囊水平宽度 SmoothWidth 伸缩时，用 rAF 逐帧同步高亮框坐标与宽度，120fps 像素严丝合缝
  useEffect(() => {
    if (!drawerOpen || dragState !== null) return
    const indicator = drawerChipIndicatorRef.current
    if (!indicator) return
    const startedAt = performance.now()
    let rafId = 0
    const tick = (now: number) => {
      const chip = drawerModelChipRefs.current.get(inspectedDrawerRenderKeyRef.current)
      if (chip && chip.offsetWidth > 0 && drawerChipIndicatorRef.current) {
        const ind = drawerChipIndicatorRef.current
        ind.style.transition = 'none'
        ind.style.width = `${chip.offsetWidth}px`
        ind.style.height = `${chip.offsetHeight}px`
        ind.style.transform = `translate3d(${chip.offsetLeft}px, ${chip.offsetTop}px, 0)`
      }
      if (now - startedAt < 280) {
        rafId = requestAnimationFrame(tick)
      } else {
        if (drawerChipIndicatorRef.current) {
          drawerChipIndicatorRef.current.style.transition = ''
        }
        syncDrawerChipRect(false)
      }
    }
    rafId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafId)
      if (drawerChipIndicatorRef.current) {
        drawerChipIndicatorRef.current.style.transition = ''
      }
    }
  }, [preferredChannelByGroup, drawerOpen, dragState, syncDrawerChipRect])

  const inspectedTarget: ModelTarget | null = useMemo(
    () =>
      inspectedChoice
        ? { providerId: inspectedChoice.providerId, model: inspectedChoice.model }
        : null,
    [inspectedChoice],
  )

  const inspectedProvider = useMemo(
    () =>
      inspectedTarget
        ? providers.find((p) => p.id === inspectedTarget.providerId) || null
        : null,
    [providers, inspectedTarget],
  )

  const inspectedSchema = useMemo(
    () =>
      inspectedTarget
        ? getModelParamSchema(inspectedProvider, inspectedTarget.model)
        : null,
    [inspectedProvider, inspectedTarget, locale],
  )

  const inspectedParams = useMemo(() => {
    if (!inspectedTarget) return null
    void modelParamsByTarget
    void crossChannelParamSync
    void modelAliases
    void providers
    return getEffectiveModelParams(inspectedTarget)
  }, [
    inspectedTarget,
    modelParamsByTarget,
    crossChannelParamSync,
    modelAliases,
    providers,
    getEffectiveModelParams,
  ])

  const [adaptedJsonOpenKey, setAdaptedJsonOpenKey] = useState<string | null>(null)
  const currentInspectedKey = inspectedChoice?.key ?? null
  const adaptedJsonOpen = Boolean(currentInspectedKey && adaptedJsonOpenKey === currentInspectedKey)

  const rawJsonError = useMemo(() => {
    if (!inspectedSchema || !inspectedParams?.extraOptions?.trim()) {
      return ''
    }
    try {
      const parsed = JSON.parse(inspectedParams.extraOptions)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return t(
          '必须是 JSON 对象格式，例如 {"size": "1024x1024"}',
          'Must be a JSON object, e.g. {"size": "1024x1024"}',
        )
      }
      return ''
    } catch {
      return t('JSON 语法不合法，请检查括号与双引号', 'Invalid JSON syntax. Check brackets and quotes.')
    }
  }, [inspectedSchema, inspectedParams?.extraOptions, t])

  const activeChannelPickerGroup = useMemo(() => {
    if (!channelPicker) return null
    const found = groupedModelItems.find((g) => g.groupKey === channelPicker.groupKey) || null
    return found && found.choices.length > 1 ? found : null
  }, [channelPicker, groupedModelItems])

  const handleChannelFilterChange = useCallback(
    (nextFilter: string) => {
      closeChannelPicker(true)
      setDrawerChannelFilter(nextFilter)
      if (editingTargetKey) {
        const nextInspectKey = pickTargetForChannelFilter({
          filterProviderId: nextFilter,
          allChoices: allModelChoices,
          groupedItems: groupedModelItems,
          selectedTargets,
          currentEditingKey: editingTargetKey,
        })
        if (nextInspectKey && nextInspectKey !== editingTargetKey) {
          const fromChoice = allModelChoices.find((c) => c.key === editingTargetKey)
          const toChoice = allModelChoices.find((c) => c.key === nextInspectKey)
          if (fromChoice && toChoice) {
            carryOverModelParams(
              { providerId: fromChoice.providerId, model: fromChoice.model },
              { providerId: toChoice.providerId, model: toChoice.model },
            )
          }
          setEditingTargetKey(nextInspectKey)
        }
      }
    },
    [
      closeChannelPicker,
      editingTargetKey,
      allModelChoices,
      groupedModelItems,
      selectedTargets,
      carryOverModelParams,
    ],
  )

  const handleSwitchGroupChannel = useCallback(
    (group: ModelGroupItem, nextChoice: ModelChoiceItem, source: 'bar' | 'drawer' | 'header') => {
      const fromChoice =
        source === 'header' && inspectedChoice ? inspectedChoice : group.activeChoice
      if (fromChoice.key !== nextChoice.key) {
        carryOverModelParams(
          { providerId: fromChoice.providerId, model: fromChoice.model },
          { providerId: nextChoice.providerId, model: nextChoice.model },
        )
      }

      const res = computeChannelSwitch({
        group,
        nextChoice,
        selectedTargets,
        allOrderedKeys: allModelChoices.map((c) => c.key),
      })

      updatePreferredChannel(group.groupKey, res.preferredKey)
      if (res.orderChanged) {
        setModelOrder(res.nextModelOrder)
      }
      if (res.selectionChanged) {
        setSelectedTargets(res.nextSelectedTargets)
      }

      const wasInspectingGroup =
        editingTargetKey !== null && group.choices.some((c) => c.key === editingTargetKey)
      if (wasInspectingGroup || source === 'header') {
        setEditingTargetKey(nextChoice.key)
        if (
          source === 'header' &&
          drawerChannelFilter !== '__all__' &&
          drawerChannelFilter !== nextChoice.providerId
        ) {
          setDrawerChannelFilter(nextChoice.providerId)
        }
      }

      closeChannelPicker()
    },
    [
      inspectedChoice,
      carryOverModelParams,
      selectedTargets,
      allModelChoices,
      updatePreferredChannel,
      setModelOrder,
      setSelectedTargets,
      editingTargetKey,
      drawerChannelFilter,
      closeChannelPicker,
    ],
  )

  const handleToggleChoiceWithGroupPref = useCallback(
    (choice: ModelChoiceItem) => {
      const wasChecked = selectedTargets.some(
        (t) => t.providerId === choice.providerId && t.model === choice.model,
      )
      toggleModelTarget({ providerId: choice.providerId, model: choice.model })
      // 单渠道视图中新勾选某个多渠道同名模型时，顺手把该渠道设为首选展示渠道
      if (!wasChecked) {
        const group = groupedModelItems.find(
          (g) => g.choices.length > 1 && g.choices.some((c) => c.key === choice.key),
        )
        if (group) {
          updatePreferredChannel(group.groupKey, choice.key)
        }
      }
    },
    [selectedTargets, toggleModelTarget, groupedModelItems, updatePreferredChannel],
  )

  // 测量并防溢出对齐渠道切换浮层的横向坐标与底部指示箭头位置
  useLayoutEffect(() => {
    if (!channelPicker || !activeChannelPickerGroup) {
      setChannelPopoverLayout(null)
      return
    }
    const popEl = channelPopoverRef.current
    const popWidth = popEl?.offsetWidth || 196
    const margin = 12
    const rawLeft = channelPicker.anchorCenterX - popWidth / 2
    const clampedLeft = Math.max(
      margin,
      Math.min(rawLeft, window.innerWidth - popWidth - margin),
    )
    const caretX = Math.max(
      16,
      Math.min(popWidth - 16, channelPicker.anchorCenterX - clampedLeft),
    )
    setChannelPopoverLayout({ left: clampedLeft, caretX })
  }, [channelPicker, activeChannelPickerGroup])

  // 渠道切换浮层的外部点击、Esc 优先收起及滚动/缩放重定位
  useEffect(() => {
    if (!channelPicker || channelPicker.closing) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        channelPopoverRef.current?.contains(target) ||
        channelPicker.triggerEl.contains(target)
      ) {
        return
      }
      closeChannelPicker()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeChannelPicker()
      }
    }
    const syncOrCloseOnViewportChange = (e: Event) => {
      if (e.type === 'scroll' && channelPopoverRef.current?.contains(e.target as Node)) {
        return
      }
      const trigger = channelPicker.triggerEl
      if (!trigger.isConnected) {
        closeChannelPicker(true)
        return
      }
      const rect = trigger.getBoundingClientRect()
      if (
        rect.width === 0 ||
        rect.height === 0 ||
        rect.right < 0 ||
        rect.left > window.innerWidth ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight
      ) {
        closeChannelPicker(true)
        return
      }
      setChannelPicker((prev) => {
        if (!prev || prev.closing) return prev
        const placement: 'above' | 'below' = rect.top < 150 ? 'below' : 'above'
        return {
          ...prev,
          anchorCenterX: rect.left + rect.width / 2,
          anchorTop: rect.top,
          anchorBottom: rect.bottom,
          placement,
        }
      })
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', syncOrCloseOnViewportChange)
    window.addEventListener('scroll', syncOrCloseOnViewportChange, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', syncOrCloseOnViewportChange)
      window.removeEventListener('scroll', syncOrCloseOnViewportChange, true)
    }
  }, [channelPicker, closeChannelPicker])

  useEffect(() => {
    if (!editingTargetKey) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        !drawerPanelRef.current?.contains(target) &&
        !bottomBarRef.current?.contains(target) &&
        !channelPopoverRef.current?.contains(target)
      ) {
        setEditingTargetKey(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (channelPicker && !channelPicker.closing) return
        setEditingTargetKey(null)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [editingTargetKey, channelPicker])

  useEffect(() => {
    if (!jumpSignal?.assetId || jumpSignal.layerId) return
    const el = document.querySelector(`[data-material-id="${jumpSignal.assetId}"]`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
      setFlashedAssetId(jumpSignal.assetId)
      const timer = setTimeout(() => setFlashedAssetId(null), 1300)
      return () => clearTimeout(timer)
    }
  }, [jumpSignal])

  /**
   * 换位前同时快照底栏胶囊 (1D) 与展开抽屉模型块 (2D) 的实时视觉坐标，
   * 使无论在收起态还是展开态拖拽，上下两处列表都能同步做无闪烁 FLIP 滑行。
   */
  const snapshotVisualPositionsBeforeSwap = useCallback((excludeKey: string) => {
    const strip = capsuleStripRef.current
    if (strip) {
      const sr = strip.getBoundingClientRect()
      const barMap = new Map<string, number>()
      for (const [k, node] of capsuleRefs.current.entries()) {
        if (k === excludeKey) continue
        const r = node.getBoundingClientRect()
        barMap.set(k, r.left - sr.left + strip.scrollLeft)
      }
      prevBarLeftsRef.current = barMap
    }

    const listEl = drawerModelListRef.current
    if (listEl) {
      const lr = listEl.getBoundingClientRect()
      const drawerMap = new Map<string, { x: number; y: number }>()
      for (const [k, node] of drawerModelChipRefs.current.entries()) {
        if (k === excludeKey) continue
        const r = node.getBoundingClientRect()
        drawerMap.set(k, { x: r.left - lr.left, y: r.top - lr.top })
      }
      prevDrawerPosRef.current = drawerMap
    }
  }, [])

  /**
   * 收起底栏 (1D 横向滚条) 与展开抽屉 (2D 多行自动换行网格) 统一实时跟手与换位引擎。
   */
  const syncDraggedModelAndMaybeSwap = useCallback(() => {
    const sess = dragSessionRef.current
    if (!sess || !sess.active) return

    if (sess.mode === 'bar') {
      const strip = capsuleStripRef.current
      const dragEl = capsuleRefs.current.get(sess.key)
      if (!strip || !dragEl) return

      const stripRect = strip.getBoundingClientRect()
      const desiredViewportLeft = sess.currentX - sess.grabOffsetX
      const desiredStripX = desiredViewportLeft - stripRect.left + strip.scrollLeft
      const dragWidth = dragEl.offsetWidth
      const draggedLeft = desiredStripX
      const draggedRight = desiredStripX + dragWidth

      const groups = sess.groups
      const idx = groups.findIndex((g) => g.renderKey === sess.key)
      if (idx !== -1) {
        let swapWith = -1
        let placeAfter = false
        if (idx < groups.length - 1) {
          const nextEl = capsuleRefs.current.get(groups[idx + 1].renderKey)
          if (nextEl && draggedRight > nextEl.offsetLeft + nextEl.offsetWidth * 0.5) {
            swapWith = idx + 1
            placeAfter = true
          }
        }
        if (swapWith === -1 && idx > 0) {
          const prevEl = capsuleRefs.current.get(groups[idx - 1].renderKey)
          if (prevEl && draggedLeft < prevEl.offsetLeft + prevEl.offsetWidth * 0.5) {
            swapWith = idx - 1
            placeAfter = false
          }
        }

        if (swapWith !== -1) {
          snapshotVisualPositionsBeforeSwap(sess.key)
          const movingGroup = groups[idx]
          const targetGroup = groups[swapWith]
          const nextOrder = moveKeyBlockInOrder(
            sess.order,
            movingGroup.memberKeys,
            targetGroup.memberKeys,
            placeAfter,
          )
          const nextGroups = groups.slice()
          const [moved] = nextGroups.splice(idx, 1)
          nextGroups.splice(swapWith, 0, moved)
          sess.order = nextOrder
          sess.groups = nextGroups
          setLiveOrder(nextOrder)
          return
        }
      }

      const slotViewportLeft = stripRect.left - strip.scrollLeft + dragEl.offsetLeft
      const dx = desiredViewportLeft - slotViewportLeft
      dragEl.style.transition = 'none'
      dragEl.style.transform = `translate3d(${dx}px, 0, 0) scale(1.025)`
      return
    }

    // mode === 'drawer'：支持多行 flex-wrap 跨行/同行 2D 实时重排（聚合胶囊与单渠道胶囊统一走块移动）
    const listEl = drawerModelListRef.current
    const dragEl = drawerModelChipRefs.current.get(sess.key)
    if (!listEl || !dragEl) return

    const listRect = listEl.getBoundingClientRect()
    const desiredViewportLeft = sess.currentX - sess.grabOffsetX
    const desiredViewportTop = sess.currentY - sess.grabOffsetY
    const dragLeft = desiredViewportLeft - listRect.left
    const dragRight = dragLeft + dragEl.offsetWidth
    const dragTop = desiredViewportTop - listRect.top
    const dragCenterY = dragTop + dragEl.offsetHeight * 0.5
    const px = sess.currentX - listRect.left

    const visibleGroups = sess.groups
    const vIdx = visibleGroups.findIndex((g) => g.renderKey === sess.key)
    if (vIdx !== -1) {
      const dragSlotTop = dragEl.offsetTop
      const dragSlotH = dragEl.offsetHeight
      let targetIdx = -1
      let placeAfter = false

      // 1) 同行左右相邻胶囊：不等宽迟滞中线判定（零抖动往返）
      if (vIdx < visibleGroups.length - 1) {
        const nextEl = drawerModelChipRefs.current.get(visibleGroups[vIdx + 1].renderKey)
        if (
          nextEl &&
          Math.abs(nextEl.offsetTop - dragSlotTop) < dragSlotH * 0.5 &&
          Math.abs(dragCenterY - (nextEl.offsetTop + nextEl.offsetHeight * 0.5)) <
            nextEl.offsetHeight * 0.9 &&
          dragRight > nextEl.offsetLeft + nextEl.offsetWidth * 0.5
        ) {
          targetIdx = vIdx + 1
          placeAfter = true
        }
      }
      if (targetIdx === -1 && vIdx > 0) {
        const prevEl = drawerModelChipRefs.current.get(visibleGroups[vIdx - 1].renderKey)
        if (
          prevEl &&
          Math.abs(prevEl.offsetTop - dragSlotTop) < dragSlotH * 0.5 &&
          Math.abs(dragCenterY - (prevEl.offsetTop + prevEl.offsetHeight * 0.5)) <
            prevEl.offsetHeight * 0.9 &&
          dragLeft < prevEl.offsetLeft + prevEl.offsetWidth * 0.5
        ) {
          targetIdx = vIdx - 1
          placeAfter = false
        }
      }

      // 2) 跨行上下移动：当拖拽中心进入另一行某个模型块范围内时直接切入该位置
      if (targetIdx === -1) {
        for (let i = 0; i < visibleGroups.length; i++) {
          if (i === vIdx) continue
          const candEl = drawerModelChipRefs.current.get(visibleGroups[i].renderKey)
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
            placeAfter = i > vIdx
            break
          }
        }
      }

      if (targetIdx !== -1 && targetIdx !== vIdx) {
        snapshotVisualPositionsBeforeSwap(sess.key)
        const movingGroup = visibleGroups[vIdx]
        const targetGroup = visibleGroups[targetIdx]
        const nextOrder = moveKeyBlockInOrder(
          sess.order,
          movingGroup.memberKeys,
          targetGroup.memberKeys,
          placeAfter,
        )
        const nextGroups = visibleGroups.slice()
        const [moved] = nextGroups.splice(vIdx, 1)
        nextGroups.splice(targetIdx, 0, moved)
        sess.order = nextOrder
        sess.groups = nextGroups
        setLiveOrder(nextOrder)
        return
      }
    }

    const dx = desiredViewportLeft - (listRect.left + dragEl.offsetLeft)
    const dy = desiredViewportTop - (listRect.top + dragEl.offsetTop)
    dragEl.style.transition = 'none'
    dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.03)`
  }, [snapshotVisualPositionsBeforeSwap])

  // 每次 liveOrder 实时换位后，在浏览器绘制前无闪烁修正拖拽项位移，并同步播放底栏 1D + 抽屉 2D FLIP 滑动
  useLayoutEffect(() => {
    const sess = dragSessionRef.current
    if (!sess || !sess.active || !liveOrder) return

    const strip = capsuleStripRef.current
    const listEl = drawerModelListRef.current

    if (sess.mode === 'bar' && strip) {
      const stripRect = strip.getBoundingClientRect()
      const dragEl = capsuleRefs.current.get(sess.key)
      if (dragEl) {
        const desiredViewportLeft = sess.currentX - sess.grabOffsetX
        const slotViewportLeft = stripRect.left - strip.scrollLeft + dragEl.offsetLeft
        const dx = desiredViewportLeft - slotViewportLeft
        dragEl.style.transition = 'none'
        dragEl.style.transform = `translate3d(${dx}px, 0, 0) scale(1.025)`
      }
    } else if (sess.mode === 'drawer' && listEl) {
      const listRect = listEl.getBoundingClientRect()
      const dragEl = drawerModelChipRefs.current.get(sess.key)
      if (dragEl) {
        const dx = sess.currentX - sess.grabOffsetX - (listRect.left + dragEl.offsetLeft)
        const dy = sess.currentY - sess.grabOffsetY - (listRect.top + dragEl.offsetTop)
        dragEl.style.transition = 'none'
        dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.03)`
      }
    }

    const animatedNodes: HTMLDivElement[] = []

    const prevBarMap = prevBarLeftsRef.current
    if (prevBarMap.size > 0) {
      prevBarLeftsRef.current = new Map()
      for (const [k, oldX] of prevBarMap.entries()) {
        if (sess.mode === 'bar' && k === sess.key) continue
        const node = capsuleRefs.current.get(k)
        if (!node) continue
        const deltaX = oldX - node.offsetLeft
        if (Math.abs(deltaX) > 0.5) {
          node.style.transition = 'none'
          node.style.transform = `translate3d(${deltaX}px, 0, 0)`
          animatedNodes.push(node)
        }
      }
    }

    const prevDrawerMap = prevDrawerPosRef.current
    if (prevDrawerMap.size > 0) {
      prevDrawerPosRef.current = new Map()
      for (const [k, oldPos] of prevDrawerMap.entries()) {
        if (sess.mode === 'drawer' && k === sess.key) continue
        const node = drawerModelChipRefs.current.get(k)
        if (!node) continue
        const deltaX = oldPos.x - node.offsetLeft
        const deltaY = oldPos.y - node.offsetTop
        if (Math.abs(deltaX) > 0.5 || Math.abs(deltaY) > 0.5) {
          node.style.transition = 'none'
          node.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`
          animatedNodes.push(node)
        }
      }
    }

    if (animatedNodes.length > 0) {
      void (strip?.offsetWidth ?? listEl?.offsetWidth)
      for (const node of animatedNodes) {
        node.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
        node.style.transform = 'translate3d(0, 0, 0)'
      }
    }
  }, [liveOrder])

  const startModelPointerDrag = (
    key: string,
    mode: 'bar' | 'drawer',
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const activeItems = mode === 'drawer' ? visibleDrawerItems : groupedModelItems
    if (e.button !== 0 || activeItems.length <= 1) return
    const el =
      mode === 'drawer' ? drawerModelChipRefs.current.get(key) : capsuleRefs.current.get(key)
    if (!el) return

    const rect = el.getBoundingClientRect()
    const initialOrder = allModelChoices.map((c) => c.key)
    const groups: DragGroupEntry[] = activeItems.map((item) => ({
      renderKey: item.groupKey,
      memberKeys: item.choices.map((c) => c.key),
    }))
    const isTouch = e.pointerType === 'touch'

    dragSessionRef.current = {
      key,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      active: false,
      order: initialOrder,
      groups,
      rafId: null,
    }

    const runEdgeAutoScroll = () => {
      const cur = dragSessionRef.current
      const strip = capsuleStripRef.current
      if (!cur || !cur.active || cur.mode !== 'bar' || !strip) return

      const sr = strip.getBoundingClientRect()
      const edgeZone = 44
      let speed = 0
      if (cur.currentX < sr.left + edgeZone) {
        speed = -Math.ceil(((sr.left + edgeZone - cur.currentX) / edgeZone) * 10)
      } else if (cur.currentX > sr.right - edgeZone) {
        speed = Math.ceil(((cur.currentX - (sr.right - edgeZone)) / edgeZone) * 10)
      }

      if (speed !== 0) {
        const prevScroll = strip.scrollLeft
        strip.scrollLeft += speed
        if (strip.scrollLeft !== prevScroll) {
          syncDraggedModelAndMaybeSwap()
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
        if (cur.mode === 'bar' && isTouch && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) {
          cleanupDrag(false)
          return
        }
        const dist = cur.mode === 'drawer' ? Math.hypot(dx, dy) : Math.abs(dx)
        if (dist < 5) return

        cur.active = true
        justDraggedRef.current = true
        closeChannelPicker(true)
        setDragState({ key: cur.key, mode: cur.mode })
        setLiveOrder(cur.order)
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'grabbing'
        if (cur.mode === 'bar') {
          cur.rafId = requestAnimationFrame(runEdgeAutoScroll)
        }
      }

      ev.preventDefault()
      cur.currentX = ev.clientX
      cur.currentY = ev.clientY
      syncDraggedModelAndMaybeSwap()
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

        const dragEl =
          cur.mode === 'drawer'
            ? drawerModelChipRefs.current.get(cur.key)
            : capsuleRefs.current.get(cur.key)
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
          setModelOrder(finalOrder)
        }
        setDragState(null)
        setLiveOrder(null)
        requestAnimationFrame(() => {
          syncDrawerChipRect(false)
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

  const applyInspectedPatch = (patch: Partial<GenerationParams>) => {
    if (!inspectedTarget || !inspectedSchema || !inspectedParams) return
    const safePatch = sanitizeModelParamsPatch(inspectedSchema, inspectedParams, patch)
    patchModelParams(inspectedTarget, safePatch)
  }

  const renderSpecialControl = (ctrl: ModelControlSpec) => {
    if (!inspectedParams) return null
    if (ctrl.visibleWhen && !ctrl.visibleWhen(inspectedParams)) return null

    if (ctrl.kind === 'pills') {
      const currentVal = String(inspectedParams[ctrl.key] ?? '')
      const pillsEl = (
        <SlidingPills
          animateChanges={allowInnerPillSlide}
          value={currentVal}
          onChange={(nextVal) =>
            applyInspectedPatch({ [ctrl.key]: nextVal } as Partial<GenerationParams>)
          }
          options={ctrl.options.map((opt) => ({
            value: opt.value,
            label: opt.label,
          }))}
        />
      )
      return (
        <div key={ctrl.key}>
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">{ctrl.label}</div>
          {ctrl.options.length > 18 ? (
            <div className="max-h-36 overflow-y-auto pr-1">{pillsEl}</div>
          ) : (
            pillsEl
          )}
        </div>
      )
    }

    if (ctrl.kind === 'boolean') {
      const rawVal = inspectedParams[ctrl.key] as boolean | null | undefined
      const encodedVal = rawVal == null ? '__null__' : rawVal ? 'true' : 'false'
      const boolOptions = [
        ...(ctrl.allowDefault ? [{ value: '__null__', label: t('默认', 'Default') }] : []),
        { value: 'false', label: ctrl.falseLabel || t('关闭', 'Off') },
        { value: 'true', label: ctrl.trueLabel || t('开启', 'On') },
      ]
      return (
        <div key={ctrl.key}>
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">{ctrl.label}</div>
          <SlidingPills
            animateChanges={allowInnerPillSlide}
            value={encodedVal}
            onChange={(next) =>
              applyInspectedPatch({
                [ctrl.key]: next === '__null__' ? null : next === 'true',
              } as Partial<GenerationParams>)
            }
            options={boolOptions}
          />
        </div>
      )
    }

    if (ctrl.kind === 'number') {
      const numVal = inspectedParams[ctrl.key] as number | null | undefined
      return (
        <div key={ctrl.key}>
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">{ctrl.label}</div>
          <input
            type="number"
            min={ctrl.min}
            max={ctrl.max}
            step={ctrl.step ?? 1}
            value={numVal ?? ''}
            placeholder={ctrl.placeholder || t('默认', 'Default')}
            onChange={(e) =>
              applyInspectedPatch({
                [ctrl.key]: e.target.value === '' ? null : Number(e.target.value),
              } as Partial<GenerationParams>)
            }
            className="w-full max-w-[180px] rounded-lg bg-[var(--surface-card)] px-2.5 py-1 text-xs text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none ring-1 ring-[var(--border)] focus:ring-[var(--border-strong)] tabular-nums"
          />
        </div>
      )
    }

    if (ctrl.kind === 'text') {
      const strVal = String(inspectedParams[ctrl.key] ?? '')
      const normalizedVal = strVal.trim().toLowerCase()
      const hasPresets = Boolean(ctrl.presets && ctrl.presets.length > 0)
      return (
        <div
          key={ctrl.key}
          className={ctrl.fullWidth || hasPresets ? 'md:col-span-2 lg:col-span-3' : ''}
        >
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">{ctrl.label}</div>
          {hasPresets ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-52 shrink-0">
                <input
                  type="text"
                  value={strVal}
                  placeholder={ctrl.placeholder || ''}
                  onChange={(e) =>
                    applyInspectedPatch({ [ctrl.key]: e.target.value } as Partial<GenerationParams>)
                  }
                  className={`w-full rounded-lg bg-[var(--surface-card)] py-1.5 pl-3 text-xs text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none ring-1 ring-[var(--border)] focus:ring-[var(--border-strong)] tabular-nums ${
                    strVal ? 'pr-7' : 'pr-3'
                  }`}
                />
                {strVal && (
                  <button
                    type="button"
                    title={t('清空自定义尺寸，恢复按上方比例×档位', 'Clear custom size and revert to ratio × tier')}
                    onClick={() =>
                      applyInspectedPatch({ [ctrl.key]: '' } as Partial<GenerationParams>)
                    }
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-[var(--fg-subtle)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <SlidingPills
                animateChanges={allowInnerPillSlide}
                tabularNums
                className="gap-1.5"
                value={
                  !normalizedVal
                    ? ''
                    : ctrl.presets!.find((p) => p.value.toLowerCase() === normalizedVal)?.value ??
                      '__custom_typed__'
                }
                onChange={(nextVal) =>
                  applyInspectedPatch({
                    [ctrl.key]:
                      nextVal && nextVal.toLowerCase() === normalizedVal ? '' : nextVal,
                  } as Partial<GenerationParams>)
                }
                options={[
                  {
                    value: '',
                    label: t('按比例', 'By Ratio'),
                    title: t('不覆盖像素尺寸，按上方比例×档位', 'Use aspect ratio × tier above'),
                  },
                  ...ctrl.presets!.map((preset) => {
                    const isActive = normalizedVal === preset.value.toLowerCase()
                    const [primaryText, subText] = preset.label.split(' · ')
                    return {
                      value: preset.value,
                      title: isActive
                        ? t(
                            '再次点击取消该尺寸，恢复按上方比例×档位',
                            'Click again to clear and revert to ratio × tier',
                          )
                        : t(`一键填入 ${preset.value}`, `Apply ${preset.value}`),
                      label: (
                        <>
                          <span>{primaryText}</span>
                          {subText && (
                            <span className="text-[10px] font-normal opacity-65">{subText}</span>
                          )}
                        </>
                      ),
                    }
                  }),
                ]}
              />
            </div>
          ) : (
            <input
              type="text"
              value={strVal}
              placeholder={ctrl.placeholder || ''}
              onChange={(e) =>
                applyInspectedPatch({ [ctrl.key]: e.target.value } as Partial<GenerationParams>)
              }
              className="w-full rounded-lg bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none ring-1 ring-[var(--border)] focus:ring-[var(--border-strong)]"
            />
          )}
        </div>
      )
    }
    return null
  }

  const openPopoverFor = (targetKey?: string) => {
    closeChannelPicker(true)
    if (targetKey && editingTargetKey === targetKey) {
      setEditingTargetKey(null)
      return
    }
    const fallback =
      targetKey ||
      (selectedTargets[0] ? modelTargetKey(selectedTargets[0]) : allModelChoices[0]?.key) ||
      '__picker__'
    if (
      targetKey &&
      drawerChannelFilter !== '__all__' &&
      !targetKey.startsWith(`${drawerChannelFilter}::`)
    ) {
      setDrawerChannelFilter('__all__')
    }
    setEditingTargetKey(editingTargetKey && !targetKey ? null : fallback)
  }

  const handleMaterialDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setMaterialDragOver(false)
    const comparePayload = readDragCompare(e.dataTransfer)
    if (comparePayload?.assetId) {
      const resolved = await resolveAssetForSession(comparePayload.assetId, activeSessionId)
      if (resolved) {
        setMaterialFilter('uploaded')
        if (resolved.createdNew) {
          showToast(t('已从对比台导入为本工作区参考图', 'Imported from Compare as reference'), 'success')
        } else {
          showToast(t('该图已在当前工作区中', 'Image is already in this workspace'), 'info')
        }
      }
      return
    }
    const files = extractImageFilesFromTransfer(e.dataTransfer)
    if (files.length) {
      await uploadMaterialFiles(files, activeSessionId)
      setMaterialFilter('uploaded')
    }
  }

  const displayedMaterials = useMemo(() => {
    if (!liveMaterialOrder) return sessionMaterials
    const rank = new Map<string, number>()
    liveMaterialOrder.forEach((id, idx) => rank.set(id, idx))
    return sessionMaterials
      .slice()
      .sort((a, b) => (rank.get(a.id) ?? 99999) - (rank.get(b.id) ?? 99999))
  }, [sessionMaterials, liveMaterialOrder])

  const materialAssetIds = displayedMaterials.map((m) => m.id)

  const syncDraggedMaterialInStrip = useCallback(() => {
    const sess = materialDragRef.current
    const strip = materialStripRef.current
    if (!sess || !sess.active || sess.mode !== 'reorder' || !strip) return

    const dragEl = materialThumbRefs.current.get(sess.assetId)
    if (!dragEl) return

    const stripRect = strip.getBoundingClientRect()
    const desiredViewportLeft = sess.currentX - sess.grabOffsetX
    const desiredStripX = desiredViewportLeft - stripRect.left + strip.scrollLeft
    const dragWidth = dragEl.offsetWidth
    const draggedLeft = desiredStripX
    const draggedRight = desiredStripX + dragWidth

    const order = sess.order
    const idx = order.indexOf(sess.assetId)
    if (idx !== -1) {
      let swapWith = -1
      if (idx < order.length - 1) {
        const nextEl = materialThumbRefs.current.get(order[idx + 1])
        if (nextEl && draggedRight > nextEl.offsetLeft + nextEl.offsetWidth * 0.5) {
          swapWith = idx + 1
        }
      }
      if (swapWith === -1 && idx > 0) {
        const prevEl = materialThumbRefs.current.get(order[idx - 1])
        if (prevEl && draggedLeft < prevEl.offsetLeft + prevEl.offsetWidth * 0.5) {
          swapWith = idx - 1
        }
      }

      if (swapWith !== -1) {
        const leftMap = new Map<string, number>()
        for (const [k, node] of materialThumbRefs.current.entries()) {
          if (k === sess.assetId) continue
          const r = node.getBoundingClientRect()
          leftMap.set(k, r.left - stripRect.left + strip.scrollLeft)
        }
        prevMaterialLeftsRef.current = leftMap

        const nextOrder = order.slice()
        const [moved] = nextOrder.splice(idx, 1)
        nextOrder.splice(swapWith, 0, moved)
        sess.order = nextOrder
        setLiveMaterialOrder(nextOrder)
        return
      }
    }

    const slotViewportLeft = stripRect.left - strip.scrollLeft + dragEl.offsetLeft
    const dx = desiredViewportLeft - slotViewportLeft
    dragEl.style.transition = 'none'
    dragEl.style.transform = `translate3d(${dx}px, 0, 0) scale(1.04)`
  }, [])

  // 素材条内每次 liveMaterialOrder 实时换位后，修正拖拽缩略图位移并播放相邻素材 1D FLIP 滑动
  useLayoutEffect(() => {
    const sess = materialDragRef.current
    const strip = materialStripRef.current
    if (!sess || !sess.active || sess.mode !== 'reorder' || !strip || !liveMaterialOrder) return

    const stripRect = strip.getBoundingClientRect()
    const dragEl = materialThumbRefs.current.get(sess.assetId)
    if (dragEl) {
      const desiredViewportLeft = sess.currentX - sess.grabOffsetX
      const slotViewportLeft = stripRect.left - strip.scrollLeft + dragEl.offsetLeft
      const dx = desiredViewportLeft - slotViewportLeft
      dragEl.style.transition = 'none'
      dragEl.style.transform = `translate3d(${dx}px, 0, 0) scale(1.04)`
    }

    const prevMap = prevMaterialLeftsRef.current
    if (prevMap.size === 0) return
    prevMaterialLeftsRef.current = new Map()

    const animatedNodes: HTMLDivElement[] = []
    for (const [k, oldX] of prevMap.entries()) {
      if (k === sess.assetId) continue
      const node = materialThumbRefs.current.get(k)
      if (!node) continue
      const deltaX = oldX - node.offsetLeft
      if (Math.abs(deltaX) > 0.5) {
        node.style.transition = 'none'
        node.style.transform = `translate3d(${deltaX}px, 0, 0)`
        animatedNodes.push(node)
      }
    }

    if (animatedNodes.length > 0) {
      void strip.offsetWidth
      for (const node of animatedNodes) {
        node.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
        node.style.transform = 'translate3d(0, 0, 0)'
      }
    }
  }, [liveMaterialOrder])

  // 切入悬浮转移态时在绘制前立刻锚定悬浮卡片坐标，零首帧跳闪
  useLayoutEffect(() => {
    const sess = materialDragRef.current
    const ghost = floatingGhostRef.current
    if (!sess || !sess.active || sess.mode !== 'transfer' || !ghost) return
    ghost.style.transform = `translate3d(${sess.currentX - 40}px, ${sess.currentY - 40}px, 0)`
  }, [materialDragUi?.mode, materialDragUi?.assetId])

  const startMaterialPointerDrag = (asset: AssetMeta, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const targetEl = e.target as HTMLElement | null
    if (targetEl?.closest('[data-no-drag="true"]')) return

    const thumbEl = materialThumbRefs.current.get(asset.id)
    if (!thumbEl) return

    const rect = thumbEl.getBoundingClientRect()
    const initialOrder = sessionMaterials.map((m) => m.id)
    const canReorder = initialOrder.length > 1
    const payload: DragAssetPayload = {
      assetId: asset.id,
      sourceType: 'material',
      sessionId: activeSessionId,
      label:
        asset.source === 'generated' ? t('会话成品', 'Session Output') : t('参考素材', 'Reference'),
      sublabel: asset.width && asset.height ? `${asset.width}×${asset.height}` : undefined,
    }

    materialDragRef.current = {
      assetId: asset.id,
      sessionId: activeSessionId,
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
      order: initialOrder.slice(),
      rafId: null,
      hoverTarget: null,
    }

    const runMaterialEdgeAutoScroll = () => {
      const cur = materialDragRef.current
      const strip = materialStripRef.current
      if (!cur || !cur.active || cur.mode !== 'reorder' || !strip) return

      const sr = strip.getBoundingClientRect()
      const edgeZone = 48
      let speed = 0
      if (cur.currentX < sr.left + edgeZone) {
        speed = -Math.ceil(((sr.left + edgeZone - cur.currentX) / edgeZone) * 10)
      } else if (cur.currentX > sr.right - edgeZone) {
        speed = Math.ceil(((cur.currentX - (sr.right - edgeZone)) / edgeZone) * 10)
      }

      if (speed !== 0) {
        const prevScroll = strip.scrollLeft
        strip.scrollLeft += speed
        if (strip.scrollLeft !== prevScroll) {
          syncDraggedMaterialInStrip()
        }
      }
      cur.rafId = requestAnimationFrame(runMaterialEdgeAutoScroll)
    }

    const evaluateMode = (clientX: number, clientY: number) => {
      const cur = materialDragRef.current
      if (!cur) return { nextMode: 'transfer' as const, externalTarget: null }
      const externalTarget = findExternalDropTargetAt(clientX, clientY)
      const stripRect = materialStripRef.current?.getBoundingClientRect()
      const outsideStrip =
        !stripRect ||
        clientY < stripRect.top - 26 ||
        clientY > stripRect.bottom + 44 ||
        clientX > stripRect.right + 14 ||
        clientX < stripRect.left - 24
      const nextMode: 'reorder' | 'transfer' =
        !cur.canReorder || externalTarget !== null || outsideStrip ? 'transfer' : 'reorder'
      return { nextMode, externalTarget }
    }

    const onWindowMove = (ev: PointerEvent) => {
      const cur = materialDragRef.current
      if (!cur) return
      const dx = ev.clientX - cur.startX
      const dy = ev.clientY - cur.startY

      if (!cur.active) {
        if (Math.hypot(dx, dy) < 6) return

        recentMaterialClickRef.current = null
        cur.active = true
        materialJustDraggedRef.current = true
        cur.currentX = ev.clientX
        cur.currentY = ev.clientY
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'grabbing'

        const { nextMode, externalTarget } = evaluateMode(ev.clientX, ev.clientY)
        cur.mode = nextMode
        if (nextMode === 'reorder') {
          setLiveMaterialOrder(cur.order)
          setMaterialDragUi({ assetId: cur.assetId, mode: 'reorder', dropKind: null })
          cur.rafId = requestAnimationFrame(runMaterialEdgeAutoScroll)
        } else {
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setMaterialDragUi({
            assetId: cur.assetId,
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
          if (cur.rafId !== null) {
            cancelAnimationFrame(cur.rafId)
            cur.rafId = null
          }
          for (const node of materialThumbRefs.current.values()) {
            node.style.transition = ''
            node.style.transform = ''
          }
          // 拖出素材条进入外部落点转移态时，自动还原条内临时换位，避免拖去对比/加参考时误打乱顺序
          if (cur.order.join(',') !== cur.initialOrder.join(',')) {
            cur.order = cur.initialOrder.slice()
          }
          setLiveMaterialOrder(null)
          cur.mode = 'transfer'
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setMaterialDragUi({
            assetId: cur.assetId,
            mode: 'transfer',
            dropKind: externalTarget?.kind ?? null,
          })
        } else {
          cur.hoverTarget = null
          setPointerAssetHover(null)
          cur.mode = 'reorder'
          setLiveMaterialOrder(cur.order)
          setMaterialDragUi({ assetId: cur.assetId, mode: 'reorder', dropKind: null })
          cur.rafId = requestAnimationFrame(runMaterialEdgeAutoScroll)
          syncDraggedMaterialInStrip()
        }
        return
      }

      if (cur.mode === 'transfer') {
        const ghost = floatingGhostRef.current
        if (ghost) {
          ghost.style.transform = `translate3d(${ev.clientX - 40}px, ${ev.clientY - 40}px, 0)`
        }
        if (!sameExternalDropTarget(cur.hoverTarget, externalTarget)) {
          cur.hoverTarget = externalTarget
          setPointerAssetHover(externalTarget)
          setMaterialDragUi((prev) =>
            prev ? { ...prev, dropKind: externalTarget?.kind ?? null } : prev,
          )
        }
      } else {
        syncDraggedMaterialInStrip()
      }
    }

    const cleanupMaterialDrag = (commit: boolean) => {
      window.removeEventListener('pointermove', onWindowMove)
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowCancel)
      abortMaterialDragRef.current = null

      const cur = materialDragRef.current
      materialDragRef.current = null
      if (!cur) return

      if (cur.rafId !== null) {
        cancelAnimationFrame(cur.rafId)
      }

      if (cur.active) {
        document.body.style.userSelect = ''
        document.body.style.cursor = ''
        setPointerAssetHover(null)

        if (cur.mode === 'transfer') {
          if (commit) {
            const finalTarget =
              cur.hoverTarget || findExternalDropTargetAt(cur.currentX, cur.currentY)
            if (finalTarget) {
              emitPointerAssetDrop({ target: finalTarget, payload: cur.payload })
            }
          }
        } else {
          const dragEl = materialThumbRefs.current.get(cur.assetId)
          if (dragEl) {
            dragEl.style.transition = 'transform 165ms cubic-bezier(0.22, 1, 0.36, 1)'
            dragEl.style.transform = 'translate3d(0, 0, 0)'
            const clearInline = () => {
              if (!materialDragRef.current) {
                dragEl.style.transition = ''
                dragEl.style.transform = ''
              }
            }
            setTimeout(clearInline, 180)
          }
          const finalOrder = cur.order
          if (commit && finalOrder.join(',') !== cur.initialOrder.join(',')) {
            void reorderSessionAssets(cur.sessionId, finalOrder)
          }
        }

        setMaterialDragUi(null)
        setLiveMaterialOrder(null)
        requestAnimationFrame(() => {
          setTimeout(() => {
            materialJustDraggedRef.current = false
          }, 0)
        })
      }
    }

    const onWindowUp = () => cleanupMaterialDrag(true)
    const onWindowCancel = () => cleanupMaterialDrag(false)
    abortMaterialDragRef.current = () => cleanupMaterialDrag(false)

    window.addEventListener('pointermove', onWindowMove, { passive: false })
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowCancel)
  }

  const openMaterialFullscreen = (assetId: string) => {
    const now = Date.now()
    recentMaterialClickRef.current = null
    if (
      lastMaterialPreviewRef.current?.assetId === assetId &&
      now - lastMaterialPreviewRef.current.at < 350
    ) {
      return
    }
    lastMaterialPreviewRef.current = { assetId, at: now }
    onRevertLastMaterialPick?.(assetId)
    try {
      window.getSelection()?.removeAllRanges()
    } catch {
      // ignore
    }
    onPreviewAsset(assetId, materialAssetIds)
  }

  const handleMaterialThumbClick = (e: React.MouseEvent, assetId: string) => {
    // 键盘触发（Enter/Space）直接加入参考图
    if (e.detail === 0) {
      recentMaterialClickRef.current = null
      onPickMaterial(assetId)
      return
    }
    const recent = recentMaterialClickRef.current
    const isRapidSecondClick =
      e.detail >= 2 || (!!recent && recent.assetId === assetId && Date.now() - recent.at <= 360)
    if (isRapidSecondClick) {
      openMaterialFullscreen(assetId)
      return
    }
    recentMaterialClickRef.current = { assetId, at: Date.now() }
    onPickMaterial(assetId)
  }

  const handleMaterialThumbDoubleClick = (assetId: string) => {
    openMaterialFullscreen(assetId)
  }

  const renderMaterialThumb = (asset: AssetMeta) => {
    const isFlashed = flashedAssetId === asset.id
    const isDraggingThis = materialDragUi?.assetId === asset.id
    const isReorderingThis = isDraggingThis && materialDragUi?.mode === 'reorder'
    const isTransferringThis = isDraggingThis && materialDragUi?.mode === 'transfer'
    const isAnyMaterialDragging = materialDragUi !== null
    return (
      <div
        key={asset.id}
        ref={(node) => {
          if (node) materialThumbRefs.current.set(asset.id, node)
          else materialThumbRefs.current.delete(asset.id)
        }}
        data-material-id={asset.id}
        onPointerDown={(e) => startMaterialPointerDrag(asset, e)}
        className={`group relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--ps-img-bg)] border border-[var(--ps-edge)] select-none ${
          isReorderingThis
            ? 'z-30 ring-2 ring-[var(--primary)] shadow-[var(--shadow-pop)] cursor-grabbing'
            : isTransferringThis
              ? 'opacity-35 scale-95 transition duration-150 cursor-grabbing'
              : isFlashed
                ? 'jump-flash ring-2 ring-[var(--fg)] transition cursor-grab'
                : 'transition hover:opacity-95 cursor-grab'
        }`}
        title={t(
          '单击加为当前层参考图 · 双击全屏查看 · 按住左右拖动调顺序 · 拖向任意层、右侧对比台或左侧其他工作区可直接导入',
          'Click to add as reference · Double-click for fullscreen · Drag horizontally to reorder · Drag to any layer, Compare, or another workspace',
        )}
      >
        <button
          type="button"
          onClick={(e) => handleMaterialThumbClick(e, asset.id)}
          onDoubleClick={() => handleMaterialThumbDoubleClick(asset.id)}
          className={`h-full w-full block ${isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'}`}
        >
          <AssetImg
            assetId={asset.id}
            variant="thumb"
            draggable={false}
            className="h-full w-full object-cover select-none"
          />
        </button>

        {/* 右上角：删除 */}
        {!isAnyMaterialDragging && (
          <button
            type="button"
            data-no-drag="true"
            title={t('删除素材', 'Delete asset')}
            onClick={(e) => {
              e.stopPropagation()
              recentMaterialClickRef.current = null
              void deleteAssetWithUndo(asset.id)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute top-1 right-1 rounded-md bg-black/68 p-1 text-zinc-200 opacity-0 backdrop-blur-xs transition group-hover:opacity-100 hover:bg-rose-600 hover:text-white cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}

        {/* 左下角：收藏（已收藏常亮，未收藏悬停显示） */}
        {!isAnyMaterialDragging && (
          <button
            type="button"
            data-no-drag="true"
            title={asset.favorite ? t('取消收藏', 'Unfavorite') : t('收藏', 'Favorite')}
            onClick={(e) => {
              e.stopPropagation()
              recentMaterialClickRef.current = null
              void toggleFavorite(asset.id)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className={`absolute bottom-1 left-1 rounded-md bg-black/68 p-1 backdrop-blur-xs transition cursor-pointer ${
              asset.favorite
                ? 'opacity-100 text-amber-400 hover:bg-black/85'
                : 'opacity-0 text-zinc-200 group-hover:opacity-100 hover:bg-black/85 hover:text-amber-300'
            }`}
          >
            <Star className={`h-3 w-3 ${asset.favorite ? 'fill-current' : ''}`} />
          </button>
        )}

        {/* 右下角：全屏放大（对比请直接拖动到右侧对比台） */}
        {!isAnyMaterialDragging && (
          <button
            type="button"
            data-no-drag="true"
            title={t('全屏查看原图', 'View fullscreen')}
            onClick={(e) => {
              e.stopPropagation()
              recentMaterialClickRef.current = null
              onPreviewAsset(asset.id, materialAssetIds)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute bottom-1 right-1 rounded-md bg-black/68 p-1 text-zinc-200 opacity-0 backdrop-blur-xs transition group-hover:opacity-100 hover:bg-black/90 hover:text-white cursor-pointer"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
        )}
      </div>
    )
  }

  const isDraggingInspectedInDrawer =
    dragState?.mode === 'drawer' && dragState.key === inspectedDrawerRenderKey

  return (
    <div className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)]">
      {/* 上半层：本会话素材条（默认参考图 → 成品 → 收藏 → 全部） */}
      <div
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files') || hasCompareDrag(e.dataTransfer)) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
            setMaterialDragOver(true)
          }
        }}
        onDragLeave={() => setMaterialDragOver(false)}
        onDrop={(e) => void handleMaterialDrop(e)}
        className={`border-b border-[var(--border)] px-4 py-2.5 transition ${
          materialDragOver ? 'bg-[var(--accent-soft)]' : ''
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-[var(--fg-muted)]">
              {t('会话素材', 'Assets')}
            </span>
            <SlidingPills
              variant="track"
              value={materialFilter}
              onChange={setMaterialFilter}
              options={(
                [
                  ['uploaded', t('参考图', 'Refs'), tabCounts.uploaded],
                  ['generated', t('成品', 'Outputs'), tabCounts.generated],
                  ['fav', t('收藏', 'Saved'), tabCounts.fav],
                  ['all', t('全部', 'All'), tabCounts.all],
                ] as const
              ).map(([key, label, count]) => ({
                value: key,
                label: (
                  <>
                    <span>{label}</span>
                    {count > 0 && (
                      <span className="text-[10px] opacity-65 tabular-nums">{count}</span>
                    )}
                  </>
                ),
              }))}
            />
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] transition hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Upload className="h-3 w-3" />
            {t('上传参考图', 'Upload Ref')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={async (e) => {
              const files = Array.from(e.target.files || [])
              e.target.value = ''
              if (files.length) {
                await uploadMaterialFiles(files, activeSessionId)
                setMaterialFilter('uploaded')
              }
            }}
          />
        </div>

        <div
          ref={materialStripRef}
          onClickCapture={(e) => {
            if (materialJustDraggedRef.current) {
              e.stopPropagation()
              e.preventDefault()
            }
          }}
          onWheel={(e) => {
            const strip = materialStripRef.current
            if (!strip) return
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) {
              strip.scrollLeft += e.deltaY
            }
          }}
          className="relative flex items-center gap-2.5 overflow-x-auto py-1 px-0.5 -my-1 -mx-0.5 select-none"
        >
          {displayedMaterials.length === 0 ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-20 w-full items-center justify-center gap-2 rounded-xl bg-[var(--surface-note)] text-xs text-[var(--fg-subtle)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg-muted)] cursor-pointer"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {materialFilter === 'uploaded'
                ? t(
                    '暂无参考图 · 点击上传、拖入图片或直接 Ctrl+V 粘贴',
                    'No reference images · Click to upload, drop files, or press Ctrl+V to paste',
                  )
                : t('该分类下暂无图片', 'No images in this category')}
            </button>
          ) : (
            displayedMaterials.map(renderMaterialThumb)
          )}
        </div>
      </div>

      {/* 拖出素材条后的跨区域悬浮预览卡（指向层或右侧对比台时给出清晰落点提示） */}
      {materialDragUi?.mode === 'transfer' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={floatingGhostRef}
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 z-[75] flex flex-col items-center gap-1.5 will-change-transform"
          >
            <div className="h-20 w-20 overflow-hidden rounded-xl bg-[var(--surface-2)] ring-2 ring-[var(--primary)] shadow-[var(--shadow-pop)]">
              <AssetImg
                assetId={materialDragUi.assetId}
                variant="thumb"
                draggable={false}
                className="h-full w-full object-cover select-none"
              />
            </div>
            {materialDragUi.dropKind && (
              <span className="whitespace-nowrap rounded-lg bg-[var(--primary)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--primary-fg)] shadow-[var(--shadow-pop)]">
                {materialDragUi.dropKind === 'compare'
                  ? t('松手加入对比台', 'Drop to Compare')
                  : materialDragUi.dropKind === 'new-session'
                    ? t('松手新建工作区并导入', 'Drop to Create Workspace')
                    : materialDragUi.dropKind === 'session'
                      ? t('松手导入该工作区参考图', 'Drop as Workspace Ref')
                      : materialDragUi.dropKind === 'draft'
                        ? t('松手加入新层参考图', 'Drop into New Layer')
                        : t('松手加入此层参考图', 'Drop into Layer')}
              </span>
            )}
          </div>,
          document.body,
        )}

      {/* 下半层：按模型完全独立的规格胶囊条 + 零形变上推式物理参数抽屉 */}
      <div ref={bottomBarRef} className="relative px-4 py-2.5">
        {/* 抽屉裁切槽：底边严丝合缝对齐模型栏顶线，纯刚体上下推拉，无任何缩放形变 */}
        {allModelChoices.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-40 overflow-hidden px-3 pt-14 sm:px-4">
            <div
              ref={drawerPanelRef}
              role="dialog"
              aria-label={t('模型独立参数配置', 'Per-Model Parameters')}
              aria-hidden={!drawerOpen}
              inert={!drawerOpen ? true : undefined}
              style={{
                transform: drawerOpen
                  ? 'translate3d(0, 0, 0)'
                  : 'translate3d(0, calc(100% + 2px), 0)',
                boxShadow: drawerOpen ? 'var(--shadow-drawer)' : 'none',
                transition: drawerOpen
                  ? 'transform 215ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 215ms ease'
                  : 'transform 185ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 150ms ease',
                willChange: 'transform',
              }}
              className={`max-h-[68vh] overflow-y-auto rounded-t-2xl border border-b-0 border-[var(--border-strong)] bg-[var(--elevated)] px-5 pt-2.5 pb-5 ${
                drawerOpen ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              {/* 顶部抽屉把手（点击亦可推回） */}
              <div className="mb-2 flex justify-center">
                <button
                  type="button"
                  title={t('收起参数抽屉', 'Close parameter drawer')}
                  onClick={() => setEditingTargetKey(null)}
                  className="group py-1 px-4 cursor-pointer"
                >
                  <span className="block h-1 w-9 rounded-full bg-[var(--border-strong)] transition group-hover:bg-[var(--fg-subtle)]" />
                </button>
              </div>

              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
                <div className="flex flex-wrap items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[var(--fg-muted)]" />
                  <span className="text-xs font-semibold text-[var(--fg)]">
                    {t('模型独立参数', 'Model Parameters')}
                  </span>
                  <span className="text-[11px] text-[var(--fg-subtle)]">
                    {t(
                      '按住模型块可直接拖动排序 · 点空白处推回',
                      'Hold & drag models to reorder · Click outside to close',
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {selectedTargets.length > 0 && (
                    <button
                      type="button"
                      onClick={clearSelectedTargets}
                      className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                    >
                      {t('置空已选', 'Clear Selection')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTargetKey(null)
                      onOpenProviders()
                    }}
                    className="flex items-center gap-1 rounded-lg bg-[var(--surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <Sliders className="h-3 w-3" />
                    {t('管理通道', 'Channels')}
                  </button>
                </div>
              </div>

              {/* 多渠道时提供通道快速筛选胶囊 + 同名跨渠道设置沿用开关 */}
              {hasMultiProviders && (
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[var(--fg-subtle)]">
                      {t('通道筛选', 'Channel')}
                    </span>
                    <SlidingPills
                      variant="track"
                      animateChanges={drawerOpen}
                      value={drawerChannelFilter}
                      onChange={handleChannelFilterChange}
                      options={[
                        {
                          value: '__all__',
                          title:
                            groupedModelItems.length < allModelChoices.length
                              ? t(
                                  `共 ${groupedModelItems.length} 个模型（同名多通道已聚合，总计 ${allModelChoices.length} 项通道配置）`,
                                  `${groupedModelItems.length} unique models (${allModelChoices.length} channel entries total)`,
                                )
                              : undefined,
                          label: (
                            <>
                              <span>{t('全部通道', 'All')}</span>
                              <span className="text-[10px] opacity-65 tabular-nums">
                                {groupedModelItems.length}
                              </span>
                            </>
                          ),
                        },
                        ...providers
                          .filter((p) => p.models.length > 0)
                          .map((p) => ({
                            value: p.id,
                            label: (
                              <>
                                <span>{p.name}</span>
                                <span className="text-[10px] opacity-65 tabular-nums">
                                  {p.models.length}
                                </span>
                              </>
                            ),
                          })),
                      ]}
                    />
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={crossChannelParamSync}
                    onClick={() =>
                      setCrossChannelParamSync(!crossChannelParamSync, inspectedTarget)
                    }
                    title={t(
                      '按模型名称判定同一模型（无视不同渠道的原始 ID 差异）：开启后切换渠道或修改参数自动沿用兼容设置；关闭后各渠道完全独立配置',
                      'Matches models across channels by name regardless of raw ID differences: when on, compatible settings carry over and sync across channels; when off, each channel is configured independently',
                    )}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                      crossChannelParamSync
                        ? 'bg-[var(--surface-2)] text-[var(--fg)] ring-1 ring-[var(--border-strong)]'
                        : 'bg-[var(--surface-note)] text-[var(--fg-subtle)] hover:text-[var(--fg)]'
                    }`}
                  >
                    <Link2 className="h-3 w-3 shrink-0" />
                    <span>{t('跨渠道沿用设置', 'Carry Settings Across Channels')}</span>
                    <span
                      className={`rounded px-1 py-0.2 text-[10px] ${
                        crossChannelParamSync
                          ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                          : 'bg-[var(--surface-card)] text-[var(--fg-subtle)]'
                      }`}
                    >
                      {crossChannelParamSync ? t('开', 'On') : t('关', 'Off')}
                    </span>
                  </button>
                </div>
              )}

              {/* 展开态模型列表：与底栏完全同步的去重顺序，支持 2D 拖拽排序 + 滑行高亮框 + 点击多渠道标签向上飞出换通道 */}
              <div
                ref={drawerModelListRef}
                onClickCapture={(e) => {
                  if (justDraggedRef.current) {
                    e.stopPropagation()
                    e.preventDefault()
                  }
                }}
                className="relative isolate mb-4 flex flex-wrap items-center gap-1.5 select-none"
              >
                <span
                  ref={drawerChipIndicatorRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 z-0 rounded-xl bg-[var(--surface-2)] ring-1.5 ring-[var(--primary)]"
                  style={{
                    width: `${drawerChipRect.w}px`,
                    height: `${drawerChipRect.h}px`,
                    opacity:
                      drawerChipRect.visible && !isDraggingInspectedInDrawer ? 1 : 0,
                    transform: `translate3d(${drawerChipRect.x}px, ${drawerChipRect.y}px, 0)`,
                    transition: drawerChipRect.animate
                      ? 'transform 280ms cubic-bezier(0.32, 0.72, 0, 1), width 280ms cubic-bezier(0.32, 0.72, 0, 1), height 280ms cubic-bezier(0.32, 0.72, 0, 1), opacity 120ms ease'
                      : 'opacity 120ms ease',
                    willChange: 'transform, width, height',
                  }}
                />

                {visibleDrawerItems.map((item) => {
                  const choice = item.activeChoice
                  const isChecked = item.checkedChoices.length > 0
                  const extraCheckedCount = Math.max(0, item.checkedChoices.length - 1)
                  const isMultiChannel = item.choices.length > 1
                  const isEditingThis = inspectedDrawerRenderKey === item.groupKey
                  const isDraggingThis =
                    dragState?.mode === 'drawer' && dragState.key === item.groupKey
                  const showProviderBadge = hasMultiProviders && drawerChannelFilter === '__all__'
                  const isPickerOpenHere =
                    !!channelPicker &&
                    !channelPicker.closing &&
                    channelPicker.source === 'drawer' &&
                    channelPicker.groupKey === item.groupKey

                  return (
                    <div
                      key={item.groupKey}
                      ref={(node) => {
                        if (node) drawerModelChipRefs.current.set(item.groupKey, node)
                        else drawerModelChipRefs.current.delete(item.groupKey)
                      }}
                      onPointerDown={(e) => startModelPointerDrag(item.groupKey, 'drawer', e)}
                      className={`group/dchip relative inline-flex items-center overflow-hidden rounded-xl border text-xs transition-colors duration-150 ${
                        isDraggingThis
                          ? 'z-30 border-transparent bg-[var(--surface-2)] text-[var(--fg)] ring-1.5 ring-[var(--primary)] shadow-[var(--shadow-pop)] cursor-grabbing'
                          : isEditingThis
                            ? 'z-10 border-transparent text-[var(--fg)]'
                            : isChecked
                              ? 'z-10 border-[var(--border-strong)] bg-[var(--surface-note)]/75 text-[var(--fg)]'
                              : 'z-10 border-[var(--border)] bg-transparent text-[var(--fg-muted)] hover:text-[var(--fg)]'
                      } ${visibleDrawerItems.length > 1 && !isDraggingThis ? 'cursor-grab' : ''}`}
                    >
                      <button
                        type="button"
                        title={
                          isChecked
                            ? t('取消勾选此模型 · 按住可拖动排序', 'Unselect model · Hold & drag to reorder')
                            : t('勾选参与同层并发出图 · 按住可拖动排序', 'Select for concurrent generation · Hold & drag to reorder')
                        }
                        onClick={() => handleToggleChoiceWithGroupPref(choice)}
                        className={`flex h-7 w-7 items-center justify-center border-r border-[var(--border)] transition-colors duration-150 ${
                          isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                        } ${
                          isChecked
                            ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                            : 'hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        {isChecked ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          visibleDrawerItems.length > 1 && (
                            <GripVertical className="h-3 w-3 opacity-35 group-hover/dchip:opacity-75" />
                          )
                        )}
                      </button>

                      {showProviderBadge && isMultiChannel ? (
                        <div className="inline-flex items-center">
                          <button
                            type="button"
                            data-channel-picker="true"
                            aria-haspopup="listbox"
                            aria-expanded={isPickerOpenHere}
                            title={t(
                              `当前通道：${choice.providerName}（共 ${item.choices.length} 个通道可用 · 点击切换通道）`,
                              `Channel: ${choice.providerName} (${item.choices.length} channels available · Click to switch)`,
                            )}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleChannelPicker(item.groupKey, 'drawer', e.currentTarget)
                            }}
                            className={`ml-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition ${
                              isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                            } ${
                              isPickerOpenHere
                                ? 'bg-[var(--primary)] text-[var(--primary-fg)] ring-1 ring-[var(--primary)]'
                                : 'bg-[var(--surface-card)] text-[var(--fg-muted)] ring-1 ring-[var(--border)] hover:ring-[var(--border-strong)] hover:text-[var(--fg)]'
                            }`}
                          >
                            <SmoothWidth
                              watchKey={`${choice.providerName}|${extraCheckedCount}`}
                              disabled={dragState !== null || !drawerOpen}
                            >
                              <span className="max-w-[78px] truncate">{choice.providerName}</span>
                              {extraCheckedCount > 0 && (
                                <span className="ml-1 tabular-nums opacity-75">
                                  +{extraCheckedCount}
                                </span>
                              )}
                            </SmoothWidth>
                            <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
                          </button>
                          <button
                            type="button"
                            title={t(
                              `原始模型 ID：${choice.model}（${choice.providerName} · 点击配置参数，按住可拖动排序）`,
                              `Raw ID: ${choice.model} (${choice.providerName} · Click to configure, hold & drag to reorder)`,
                            )}
                            onClick={() => setEditingTargetKey(choice.key)}
                            className={`inline-flex items-center pl-1.5 pr-2.5 py-1 font-medium ${
                              isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                            }`}
                          >
                            <span>{choice.displayName}</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title={t(
                            `原始模型 ID：${choice.model}（${choice.providerName} · 点击配置参数，按住可拖动排序）`,
                            `Raw ID: ${choice.model} (${choice.providerName} · Click to configure, hold & drag to reorder)`,
                          )}
                          onClick={() => setEditingTargetKey(choice.key)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 font-medium ${
                            isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                          }`}
                        >
                          {showProviderBadge && (
                            <span className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--fg-subtle)]">
                              {choice.providerName}
                            </span>
                          )}
                          <span>{choice.displayName}</span>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* 当前模型的专属参数区 */}
              {inspectedTarget && inspectedChoice && inspectedSchema && inspectedParams && (
                <div className="rounded-2xl bg-[var(--surface-note)] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {hasMultiProviders &&
                        (inspectedGroup && inspectedGroup.choices.length > 1 ? (
                          <button
                            type="button"
                            data-channel-picker="true"
                            aria-haspopup="listbox"
                            aria-expanded={
                              !!channelPicker &&
                              !channelPicker.closing &&
                              channelPicker.source === 'header' &&
                              channelPicker.groupKey === inspectedGroup.groupKey
                            }
                            title={t(
                              `点击切换 ${inspectedChoice.displayName} 的请求通道（共 ${inspectedGroup.choices.length} 个可用）`,
                              `Switch channel for ${inspectedChoice.displayName} (${inspectedGroup.choices.length} available)`,
                            )}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleChannelPicker(
                                inspectedGroup.groupKey,
                                'header',
                                e.currentTarget,
                              )
                            }}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium transition cursor-pointer ${
                              channelPicker &&
                              !channelPicker.closing &&
                              channelPicker.source === 'header' &&
                              channelPicker.groupKey === inspectedGroup.groupKey
                                ? 'bg-[var(--primary)] text-[var(--primary-fg)] ring-1 ring-[var(--primary)]'
                                : 'bg-[var(--surface-card)] text-[var(--fg-muted)] ring-1 ring-[var(--border)] hover:ring-[var(--border-strong)] hover:text-[var(--fg)]'
                            }`}
                          >
                            <SmoothWidth
                              watchKey={inspectedChoice.providerName}
                              disabled={!drawerOpen}
                            >
                              <span>{inspectedChoice.providerName}</span>
                            </SmoothWidth>
                            <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
                          </button>
                        ) : (
                          <span className="rounded-md bg-[var(--surface-card)] px-2 py-0.5 text-[10px] font-medium text-[var(--fg-muted)]">
                            {inspectedChoice.providerName}
                          </span>
                        ))}
                      <span className="text-xs font-semibold text-[var(--fg)]">
                        {inspectedChoice.displayName}
                      </span>
                      {inspectedChoice.displayName !== inspectedTarget.model && (
                        <span
                          className="truncate max-w-[240px] font-mono text-[10.5px] text-[var(--fg-subtle)]"
                          title={t(
                            `实际请求模型 ID：${inspectedTarget.model}`,
                            `Actual API model ID: ${inspectedTarget.model}`,
                          )}
                        >
                          ({inspectedTarget.model})
                        </span>
                      )}
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                          inspectedSchema.adapted
                            ? 'bg-[var(--surface-2)] text-[var(--fg-muted)]'
                            : 'bg-[var(--amber-soft)] text-[var(--amber-fg)]'
                        }`}
                      >
                        {inspectedSchema.familyLabel}
                      </span>

                      {/* 自定义简称内联编辑框：用 div 而非 label 包裹，保证鼠标拖动框选局部文字松手后不折叠选区 */}
                      <div
                        className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--fg-subtle)]"
                        title={t(
                          '可直接按住拖动光标框选一段文字修改（清空后回车/失焦恢复自动简称）',
                          'Drag to select & edit alias (clear & press Enter/blur to reset)',
                        )}
                      >
                        <Pencil className="h-2.5 w-2.5 shrink-0 opacity-70" />
                        <span className="shrink-0">{t('简称', 'Alias')}</span>
                        <ModelAliasInput
                          providerId={inspectedTarget.providerId}
                          model={inspectedTarget.model}
                          widthClassName="w-32"
                          className="text-[11px]"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => resetModelParams(inspectedTarget)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t('恢复默认', 'Reset')}
                    </button>
                  </div>

                  {inspectedSchema.adapted ? (
                    <>
                      {(inspectedSchema.sizeMode === 'ratio-res' ||
                        inspectedSchema.sizeMode === 'ratio-only' ||
                        inspectedSchema.sizeMode === 'res-only') && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {inspectedSchema.ratios.length > 0 && (
                            <div>
                              <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                                {t('宽高比', 'Aspect Ratio')}
                              </div>
                              <SlidingPills
                                animateChanges={allowInnerPillSlide}
                                value={
                                  !inspectedParams.size
                                    ? inspectedParams.ratio ?? ''
                                    : '__custom_size__'
                                }
                                onChange={(r) => applyInspectedPatch({ ratio: r, size: '' })}
                                options={inspectedSchema.ratios.map((r) => ({
                                  value: r,
                                  label: r === 'auto' ? 'Auto' : r,
                                }))}
                              />
                            </div>
                          )}

                          {inspectedSchema.resolutions.length > 0 && (
                            <div>
                              <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                                {t('分辨率档位', 'Resolution')}
                              </div>
                              <SlidingPills
                                animateChanges={allowInnerPillSlide}
                                uppercase
                                className="gap-1.5"
                                value={
                                  !inspectedParams.size
                                    ? inspectedParams.resolution ?? ''
                                    : '__custom_size__'
                                }
                                onChange={(res) =>
                                  applyInspectedPatch({ resolution: res, size: '' })
                                }
                                options={inspectedSchema.resolutions.map((res) => ({
                                  value: res,
                                  label:
                                    res === 'match_input'
                                      ? t('跟随原图', 'Match Input')
                                      : res,
                                }))}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {inspectedSchema.sizeMode === 'fixed-sizes' && (
                        <div>
                          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                            {t('尺寸规格', 'Dimensions')}
                          </div>
                          <SlidingPills
                            animateChanges={allowInnerPillSlide}
                            className="gap-1.5"
                            value={inspectedParams.size ?? ''}
                            onChange={(val) => applyInspectedPatch({ size: val })}
                            options={inspectedSchema.fixedSizes.map((s) => ({
                              value: s.value,
                              label: s.label,
                            }))}
                          />
                        </div>
                      )}

                      {(inspectedSchema.qualities.length > 0 ||
                        inspectedSchema.formats.length > 0 ||
                        inspectedSchema.maxCount > 1) && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                          {inspectedSchema.qualities.length > 0 && (
                            <div>
                              <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                                {t('画质 (quality)', 'Quality')}
                              </div>
                              <SlidingPills
                                animateChanges={allowInnerPillSlide}
                                value={inspectedParams.quality ?? ''}
                                onChange={(val) => applyInspectedPatch({ quality: val })}
                                options={inspectedSchema.qualities.map((q) => ({
                                  value: q.value,
                                  label: q.label,
                                }))}
                              />
                            </div>
                          )}

                          {inspectedSchema.formats.length > 0 && (
                            <div>
                              <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                                {t('输出格式 (output_format)', 'Output Format')}
                              </div>
                              <SlidingPills
                                animateChanges={allowInnerPillSlide}
                                value={inspectedParams.outputFormat ?? ''}
                                onChange={(val) => applyInspectedPatch({ outputFormat: val })}
                                options={inspectedSchema.formats.map((f) => ({
                                  value: f.value,
                                  label: f.label,
                                }))}
                              />
                            </div>
                          )}

                          {inspectedSchema.maxCount > 1 &&
                            !(
                              inspectedSchema.supportsImage26Extras &&
                              inspectedParams.outputFormat === 'svg'
                            ) && (
                              <div>
                                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                                  {t(
                                    `单次生成张数 (1-${inspectedSchema.maxCount})`,
                                    `Image Count (1-${inspectedSchema.maxCount})`,
                                  )}
                                </div>
                                <SlidingPills
                                  animateChanges={allowInnerPillSlide}
                                  tabularNums
                                  value={String(inspectedParams.n ?? 1)}
                                  onChange={(val) => applyInspectedPatch({ n: Number(val) })}
                                  options={[1, 2, 3, 4, 6, 8, 10, 12]
                                    .filter((num) => num <= inspectedSchema.maxCount)
                                    .map((num) => ({
                                      value: String(num),
                                      label: `×${num}`,
                                    }))}
                                />
                              </div>
                            )}
                        </div>
                      )}

                      {inspectedSchema.controls.some(
                        (c) => !c.visibleWhen || c.visibleWhen(inspectedParams),
                      ) && (
                        <div className="grid grid-cols-1 gap-4 pt-3 border-t border-[var(--border)] md:grid-cols-2 lg:grid-cols-3">
                          {inspectedSchema.controls.map(renderSpecialControl)}
                        </div>
                      )}

                      {/* 已适配模型的高级单模型覆盖 JSON（默认折叠保持清爽，有内容时自动展开/高亮） */}
                      <div className="pt-2.5 border-t border-[var(--border)]">
                        <button
                          type="button"
                          onClick={() =>
                            setAdaptedJsonOpenKey((prev) =>
                              prev === currentInspectedKey ? null : currentInspectedKey,
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-subtle)] transition hover:text-[var(--fg)] cursor-pointer"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          <span>
                            {t(
                              '单模型额外覆盖 JSON（高级 · 仅作用于此模型）',
                              'Per-Model Override JSON (Advanced · applies to this model only)',
                            )}
                          </span>
                          {inspectedParams.extraOptions?.trim() && (
                            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--accent)]">
                              +JSON
                            </span>
                          )}
                          <ChevronUp
                            className={`h-3 w-3 transition-transform duration-180 ${
                              adaptedJsonOpen || !!inspectedParams.extraOptions?.trim()
                                ? 'rotate-0'
                                : 'rotate-180'
                            }`}
                          />
                        </button>

                        {(adaptedJsonOpen || !!inspectedParams.extraOptions?.trim()) && (
                          <div className="mt-2 space-y-1.5">
                            <textarea
                              rows={3}
                              value={inspectedParams.extraOptions ?? ''}
                              onChange={(e) =>
                                patchModelParams(inspectedTarget, { extraOptions: e.target.value })
                              }
                              placeholder={t(
                                '{"custom_param": true}  // 深度合并/覆盖此模型的请求字段，不影响同通道其他模型',
                                '{"custom_param": true}  // Deep-merged into this model request without affecting sibling models',
                              )}
                              className="w-full resize-y rounded-xl bg-[var(--surface-card)] p-2.5 font-mono text-xs leading-relaxed text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none ring-1 ring-[var(--border)] focus:ring-[var(--border-strong)]"
                            />
                            {rawJsonError && (
                              <div className="flex items-center gap-1.5 text-[11px] text-[var(--danger)]">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                <span>{rawJsonError}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-start gap-2 rounded-xl bg-[var(--surface-card)] px-3.5 py-2.5 text-xs text-[var(--fg-muted)]">
                        <Code2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--amber-fg)]" />
                        <div className="leading-relaxed">
                          <strong className="text-[var(--fg)]">
                            {t('该模型暂未特调适配', 'Custom / Unadapted Model')}
                          </strong>
                          {' —— '}
                          {t(
                            '可留空直接按服务端默认参数请求，或在下方大框中手写原始请求 JSON 字段（将原样合并进请求体），也可等待后续专门适配。',
                            'Leave empty to use server defaults, or enter raw JSON request fields below (merged directly into the request body).',
                          )}
                        </div>
                      </div>

                      <textarea
                        rows={6}
                        value={inspectedParams.extraOptions ?? ''}
                        onChange={(e) =>
                          patchModelParams(inspectedTarget, { extraOptions: e.target.value })
                        }
                        placeholder={'{\n  "size": "1024x1024",\n  "n": 1\n}'}
                        className="w-full resize-y rounded-xl bg-[var(--surface-card)] p-3.5 font-mono text-xs leading-relaxed text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none ring-1 ring-[var(--border)] focus:ring-[var(--border-strong)]"
                      />

                      {rawJsonError && (
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--danger)]">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{rawJsonError}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 从某楼点击参数摘要后常驻的「已应用 + 撤销」提示条（始终常驻 0fr 容器，保证首下点击也有完整平滑伸缩动效） */}
        {(() => {
          const displayedNotice = appliedParamNotice ?? retainedAppliedNotice
          const noticeVisible = appliedParamNotice !== null
          return (
            <div
              aria-hidden={!noticeVisible}
              inert={!noticeVisible ? true : undefined}
              style={{
                display: 'grid',
                gridTemplateRows: noticeVisible ? '1fr' : '0fr',
                opacity: noticeVisible ? 1 : 0,
                marginBottom: noticeVisible ? '8px' : '0px',
                transition: noticeVisible
                  ? 'grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, margin-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                  : 'grid-template-rows 180ms cubic-bezier(0.32, 0.72, 0, 1), opacity 130ms ease, margin-bottom 180ms cubic-bezier(0.32, 0.72, 0, 1)',
              }}
              className={noticeVisible ? '' : 'pointer-events-none'}
            >
              <div className="overflow-hidden">
                {displayedNotice && (
                  <div
                    style={{
                      transform: noticeVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 6px, 0)',
                      transition: noticeVisible
                        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                        : 'transform 160ms cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-note)] px-3 py-1.5 text-[11px] text-[var(--fg)]"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <SlidersHorizontal className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      <span className="truncate font-medium">
                        {t(
                          `已应用 #${String(displayedNotice.layerIndex).padStart(2, '0')} · ${hasMultiProviders && displayedNotice.providerName ? `${displayedNotice.providerName} · ` : ''}${displayedNotice.displayName} 参数`,
                          `Applied #${String(displayedNotice.layerIndex).padStart(2, '0')} · ${hasMultiProviders && displayedNotice.providerName ? `${displayedNotice.providerName} · ` : ''}${displayedNotice.displayName} params`,
                        )}
                      </span>
                      {displayedNotice.summary && (
                        <span className="shrink-0 rounded bg-[var(--surface-card)] px-1.5 py-0.2 text-[10px] text-[var(--fg-muted)] tabular-nums">
                          {displayedNotice.summary}
                        </span>
                      )}
                      <span className="hidden md:inline text-[10px] text-[var(--fg-subtle)]">
                        · {t('再点或下次手动改动后自动消失', 'Click again or edit manually to dismiss')}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const key = modelTargetKey(displayedNotice.target)
                          if (
                            drawerChannelFilter !== '__all__' &&
                            !key.startsWith(`${drawerChannelFilter}::`)
                          ) {
                            setDrawerChannelFilter('__all__')
                          }
                          setEditingTargetKey(key)
                        }}
                        className="rounded-lg bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                      >
                        {t('查看参数', 'Inspect')}
                      </button>
                      <button
                        type="button"
                        onClick={undoAppliedRunParams}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-fg)] transition hover:opacity-90 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('撤销', 'Undo')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )
        })()}

        {/* 收起态底栏：每个模型自带独立规格摘要胶囊，支持按住左右拖动实时自动排序 */}
        <div className="flex items-center justify-between gap-3">
          <div
            ref={capsuleStripRef}
            onClickCapture={(e) => {
              if (justDraggedRef.current) {
                e.stopPropagation()
                e.preventDefault()
              }
            }}
            onWheel={(e) => {
              const strip = capsuleStripRef.current
              if (!strip) return
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) {
                strip.scrollLeft += e.deltaY
              }
            }}
            className="relative flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto py-0.5 select-none"
          >
            {allModelChoices.length === 0 ? (
              <button
                type="button"
                onClick={onOpenProviders}
                className="flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 py-1.5 text-xs font-medium text-[var(--primary-fg)] hover:opacity-90 cursor-pointer"
              >
                <Sliders className="h-3.5 w-3.5" />
                {t('先配置接口通道与模型', 'Configure API Channels & Models')}
              </button>
            ) : (
              groupedModelItems.map((item) => {
                const choice = item.activeChoice
                const target = { providerId: choice.providerId, model: choice.model }
                const active = item.checkedChoices.length > 0
                const extraCheckedCount = Math.max(0, item.checkedChoices.length - 1)
                const isMultiChannel = item.choices.length > 1
                const provider = providers.find((p) => p.id === choice.providerId) || null
                const schema = getModelParamSchema(provider, choice.model)
                void modelParamsByTarget
                void locale
                const p = getEffectiveModelParams(target)
                const summary = summarizeModelParams(schema, p)
                const isOpen =
                  editingTargetKey !== null &&
                  item.choices.some((c) => c.key === editingTargetKey)
                const isDraggingThis =
                  dragState?.mode === 'bar' && dragState.key === item.groupKey
                const isPickerOpenHere =
                  !!channelPicker &&
                  !channelPicker.closing &&
                  channelPicker.source === 'bar' &&
                  channelPicker.groupKey === item.groupKey
                const isFlashedCapsule =
                  flashedModelKey !== null && item.choices.some((c) => c.key === flashedModelKey)
                const toggleTitle =
                  groupedModelItems.length > 1
                    ? t(
                        `${choice.displayName} (${choice.model}) · ${active ? '点击取消选择' : '点击勾选出图'} · 按住左右拖动排序 (${choice.providerName})`,
                        `${choice.displayName} (${choice.model}) · ${active ? 'Click to unselect' : 'Click to select'} · Hold & drag to reorder (${choice.providerName})`,
                      )
                    : t(
                        `${choice.displayName} (${choice.model}) · ${active ? '点击取消选择' : '点击勾选出图'}`,
                        `${choice.displayName} (${choice.model}) · ${active ? 'Click to unselect' : 'Click to select'}`,
                      )
                const hasLeftPrefixIcons = groupedModelItems.length > 1 || active

                return (
                  <div
                    key={item.groupKey}
                    ref={(node) => {
                      if (node) capsuleRefs.current.set(item.groupKey, node)
                      else capsuleRefs.current.delete(item.groupKey)
                    }}
                    onPointerDown={(e) => startModelPointerDrag(item.groupKey, 'bar', e)}
                    className={`group/cap inline-flex shrink-0 items-center overflow-hidden rounded-xl transition-colors duration-150 ${
                      active
                        ? 'bg-[var(--primary)] text-[var(--primary-fg)] shadow-2xs'
                        : 'bg-[var(--surface-note)] text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]'
                    } ${
                      isDraggingThis
                        ? 'relative z-30 shadow-[var(--shadow-pop)] ring-1 ring-[var(--border-strong)] cursor-grabbing'
                        : isFlashedCapsule
                          ? 'jump-flash ring-2 ring-[var(--accent)]'
                          : groupedModelItems.length > 1
                            ? 'cursor-grab'
                            : ''
                    }`}
                  >
                    {hasMultiProviders && isMultiChannel ? (
                      <div className="flex items-center">
                        {hasLeftPrefixIcons && (
                          <button
                            type="button"
                            title={toggleTitle}
                            onClick={() => handleToggleChoiceWithGroupPref(choice)}
                            className={`flex items-center pl-2 pr-1.5 py-1.5 text-xs font-medium ${
                              isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                            }`}
                          >
                            {groupedModelItems.length > 1 && (
                              <GripVertical
                                className={`h-3 w-3 shrink-0 transition-opacity ${
                                  isDraggingThis
                                    ? 'opacity-90'
                                    : 'opacity-35 group-hover/cap:opacity-75'
                                }`}
                              />
                            )}
                            <SmoothWidth
                              watchKey={active ? '1' : '0'}
                              disabled={dragState !== null}
                              durationMs={200}
                            >
                              {active ? (
                                <Check
                                  className={`${
                                    groupedModelItems.length > 1 ? 'ml-1.5' : ''
                                  } h-3 w-3 shrink-0 opacity-85`}
                                />
                              ) : null}
                            </SmoothWidth>
                          </button>
                        )}
                        <button
                          type="button"
                          data-channel-picker="true"
                          aria-haspopup="listbox"
                          aria-expanded={isPickerOpenHere}
                          title={t(
                            `当前通道：${choice.providerName}（共 ${item.choices.length} 个通道可用 · 点击切换通道）`,
                            `Channel: ${choice.providerName} (${item.choices.length} channels available · Click to switch)`,
                          )}
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleChannelPicker(item.groupKey, 'bar', e.currentTarget)
                          }}
                          className={`${hasLeftPrefixIcons ? '' : 'ml-2'} inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                            isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                          } ${
                            active
                              ? isPickerOpenHere
                                ? 'bg-current/28 opacity-100 ring-1 ring-current/40'
                                : 'bg-current/16 opacity-95 hover:bg-current/24 hover:opacity-100'
                              : isPickerOpenHere
                                ? 'bg-[var(--primary)] text-[var(--primary-fg)] ring-1 ring-[var(--primary)]'
                                : 'bg-[var(--surface-card)] text-[var(--fg-muted)] ring-1 ring-[var(--border)] hover:ring-[var(--border-strong)] hover:text-[var(--fg)]'
                          }`}
                        >
                          <SmoothWidth
                            watchKey={`${choice.providerName}|${extraCheckedCount}`}
                            disabled={dragState !== null}
                          >
                            <span className="max-w-[72px] truncate">{choice.providerName}</span>
                            {extraCheckedCount > 0 && (
                              <span className="ml-0.5 tabular-nums opacity-80">
                                +{extraCheckedCount}
                              </span>
                            )}
                          </SmoothWidth>
                          <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 opacity-75" />
                        </button>
                        <button
                          type="button"
                          title={toggleTitle}
                          onClick={() => handleToggleChoiceWithGroupPref(choice)}
                          className={`flex items-center pl-1.5 pr-2.5 py-1.5 text-xs font-medium ${
                            isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                          }`}
                        >
                          <span className="max-w-[140px] truncate">{choice.displayName}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        title={toggleTitle}
                        onClick={() => handleToggleChoiceWithGroupPref(choice)}
                        className={`flex items-center pl-2 pr-2.5 py-1.5 text-xs font-medium ${
                          isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                        }`}
                      >
                        {groupedModelItems.length > 1 && (
                          <GripVertical
                            className={`mr-1.5 h-3 w-3 shrink-0 transition-opacity ${
                              isDraggingThis
                                ? 'opacity-90'
                                : 'opacity-35 group-hover/cap:opacity-75'
                            }`}
                          />
                        )}
                        <SmoothWidth
                          watchKey={active ? '1' : '0'}
                          disabled={dragState !== null}
                          durationMs={200}
                        >
                          {active ? <Check className="mr-1.5 h-3 w-3 shrink-0 opacity-85" /> : null}
                        </SmoothWidth>
                        {hasMultiProviders && (
                          <span
                            className={`mr-1.5 max-w-[72px] truncate rounded px-1 py-0.2 text-[10px] font-normal ${
                              active
                                ? 'bg-current/14 opacity-90'
                                : 'bg-[var(--surface-card)] text-[var(--fg-subtle)]'
                            }`}
                          >
                            {choice.providerName}
                          </span>
                        )}
                        <span className="max-w-[140px] truncate">{choice.displayName}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      title={t(
                        `点击调整 ${choice.displayName} (${choice.model}) 的参数 · 按住可拖动排序`,
                        `Configure ${choice.displayName} (${choice.model}) · Hold & drag to reorder`,
                      )}
                      onClick={() => openPopoverFor(choice.key)}
                      className={`flex items-center gap-1 border-l px-2 py-1.5 text-[11px] tabular-nums transition-colors ${
                        isDraggingThis ? 'cursor-grabbing' : 'cursor-pointer'
                      } ${
                        active
                          ? 'border-current/15 opacity-85 hover:opacity-100'
                          : 'border-[var(--border)] text-[var(--fg-subtle)] hover:text-[var(--fg)]'
                      } ${isOpen ? 'underline' : ''}`}
                    >
                      <SmoothWidth watchKey={summary} disabled={dragState !== null}>
                        <span>{summary}</span>
                      </SmoothWidth>
                      <ChevronUp
                        className={`h-3 w-3 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                )
              })
            )}
          </div>

          {allModelChoices.length > 0 && (
            <div className="flex shrink-0 items-center gap-1.5">
              {selectedTargets.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelectedTargets}
                  className="rounded-xl px-2.5 py-1.5 text-xs text-[var(--fg-subtle)] transition hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                >
                  {t('置空', 'Clear')}
                </button>
              )}
              <button
                type="button"
                onClick={() => openPopoverFor()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  editingTargetKey
                    ? 'bg-[var(--surface-2)] text-[var(--fg)]'
                    : 'bg-[var(--surface-note)] text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  {editingTargetKey
                    ? t('收起参数', 'Close Params')
                    : t('模型参数', 'Parameters')}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 同名多渠道模型：点击渠道名向上丝滑飞出的渠道切换浮层（Portal 到 body 避免被抽屉/胶囊条 overflow 裁切） */}
      {channelPicker &&
        activeChannelPickerGroup &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const group = activeChannelPickerGroup
            const isAbove = channelPicker.placement === 'above'
            const hasDifferentRawIds = new Set(group.choices.map((c) => c.model)).size > 1
            const fallbackLeft = Math.max(
              12,
              Math.min(channelPicker.anchorCenterX - 96, window.innerWidth - 208),
            )
            const left = channelPopoverLayout?.left ?? fallbackLeft
            const caretX = channelPopoverLayout?.caretX ?? Math.max(16, channelPicker.anchorCenterX - left)
            const animClass = isAbove
              ? channelPicker.closing
                ? 'channel-fly-up-out'
                : 'channel-fly-up-in'
              : channelPicker.closing
                ? 'channel-fly-down-out'
                : 'channel-fly-down-in'
            const currentActiveKey =
              channelPicker.source === 'header' && inspectedChoice
                ? inspectedChoice.key
                : group.activeChoice.key

            return (
              <div
                ref={channelPopoverRef}
                role="listbox"
                data-channel-picker="true"
                aria-label={t(
                  `切换 ${group.displayName} 通道`,
                  `Switch channel for ${group.displayName}`,
                )}
                style={{
                  left: `${left}px`,
                  ...(isAbove
                    ? { bottom: `${Math.max(12, window.innerHeight - channelPicker.anchorTop + 9)}px` }
                    : { top: `${channelPicker.anchorBottom + 9}px` }),
                }}
                className={`fixed z-[90] min-w-[184px] max-w-[272px] rounded-xl border border-[var(--border-strong)] bg-[var(--elevated)] p-1.5 shadow-[var(--shadow-pop)] will-change-transform ${animClass}`}
              >
                <div className="flex items-center justify-between gap-2 px-2 pt-0.5 pb-1 text-[10px] font-medium text-[var(--fg-subtle)]">
                  <span className="truncate">{t('切换通道', 'Switch Channel')}</span>
                  <span className="shrink-0 tabular-nums opacity-75">{group.choices.length}</span>
                </div>

                <div className="max-h-[240px] space-y-0.5 overflow-y-auto">
                  {group.choices.map((c) => {
                    const isActive = c.key === currentActiveKey
                    const isChecked = selectedTargets.some(
                      (tgt) => tgt.providerId === c.providerId && tgt.model === c.model,
                    )
                    return (
                      <button
                        key={c.key}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onClick={() => handleSwitchGroupChannel(group, c, channelPicker.source)}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--surface-2)] font-medium text-[var(--fg)]'
                            : 'text-[var(--fg-muted)] hover:bg-[var(--surface-note)] hover:text-[var(--fg)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate">{c.providerName}</span>
                            {!isActive && isChecked && (
                              <span className="shrink-0 rounded bg-[var(--surface-2)] px-1 py-0.2 text-[9.5px] font-normal text-[var(--fg-subtle)]">
                                {t('已选', 'On')}
                              </span>
                            )}
                          </div>
                          {hasDifferentRawIds && (
                            <div className="mt-0.5 truncate font-mono text-[10px] font-normal text-[var(--fg-subtle)]">
                              {c.model}
                            </div>
                          )}
                        </div>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg)]" />}
                      </button>
                    )
                  })}
                </div>

                {/* 指向渠道胶囊的微小指示尖角 */}
                <span
                  aria-hidden="true"
                  style={{ left: `${caretX}px` }}
                  className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-[var(--elevated)] ${
                    isAbove
                      ? '-bottom-[5px] border-r border-b border-[var(--border-strong)]'
                      : '-top-[5px] border-t border-l border-[var(--border-strong)]'
                  }`}
                />
              </div>
            )
          })(),
          document.body,
        )}
    </div>
  )
}
