import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Columns2,
  Copy,
  CopyPlus,
  Download,
  GripHorizontal,
  History,
  ImagePlus,
  Loader2,
  Maximize2,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Star,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { AssetImg } from './AssetImg'
import { AutoExpandPromptTextarea } from './AutoExpandPromptTextarea'
import { RefImageStrip } from './RefImageStrip'
import {
  extractImageFilesFromTransfer,
  hasCompareDrag,
  hasStudioDrag,
  readDragAsset,
  readDragCompare,
  writeDragAsset,
  writeDragLayer,
} from '@/lib/dnd'
import {
  subscribePointerAssetDrop,
  subscribePointerAssetHover,
} from '@/lib/pointerAssetDrag'
import { downloadBlob, formatElapsed, type LayerRefCommand } from '@/lib/layers'
import { resolveModelDisplayName } from '@/lib/modelNames'
import { supportsPromptlessTask } from '@/protocols'
import { getAssetBlob } from '@/storage/assets'
import type { GenerationRecord, LayerGroup } from '@/types/studio'

function LiveElapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  return <span className="tabular-nums">{formatElapsed(Math.max(0, now - startedAt))}</span>
}

interface LayerCardProps {
  layer: LayerGroup
  isFocused: boolean
  isFlashed: boolean
  incomingRefCommands: LayerRefCommand[]
  onConsumeIncomingRefCommands: (seqs: number[]) => void
  onFocusLayer: () => void
  onOpenMarkup: (
    baseAssetId: string,
    existingMarkupId: string | null,
    onSaved: (markupId: string) => void,
  ) => void
  onPreview: (assetId: string, list: string[]) => void
  onUseAsRef: (assetId: string) => void
  onSpawnedNewLayer?: (newLayerId: string) => void
  onBranchToDraft?: () => void
}

export function LayerCard({
  layer,
  isFocused,
  isFlashed,
  incomingRefCommands,
  onConsumeIncomingRefCommands,
  onFocusLayer,
  onOpenMarkup,
  onPreview,
  onUseAsRef,
  onSpawnedNewLayer,
  onBranchToDraft,
}: LayerCardProps) {
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const providers = useStudioStore((s) => s.providers)
  const selectedTargets = useStudioStore((s) => s.selectedTargets)
  const modelAliases = useStudioStore((s) => s.modelAliases)
  const getEffectiveModelParams = useStudioStore((s) => s.getEffectiveModelParams)
  const activeTasks = useStudioStore((s) => s.activeTasks)
  const assets = useStudioStore((s) => s.assets)
  const appliedParamNotice = useStudioStore((s) => s.appliedParamNotice)
  const applyRunParamsToModel = useStudioStore((s) => s.applyRunParamsToModel)
  const undoAppliedRunParams = useStudioStore((s) => s.undoAppliedRunParams)
  const generateInLayer = useStudioStore((s) => s.generateInLayer)
  const branchLayerToDraft = useStudioStore((s) => s.branchLayerToDraft)
  const cancelRun = useStudioStore((s) => s.cancelRun)
  const retryRun = useStudioStore((s) => s.retryRun)
  const deleteOutputImageWithUndo = useStudioStore((s) => s.deleteOutputImageWithUndo)
  const deleteRunWithUndo = useStudioStore((s) => s.deleteRunWithUndo)
  const deleteLayerWithUndo = useStudioStore((s) => s.deleteLayerWithUndo)
  const uploadMaterialFiles = useStudioStore((s) => s.uploadMaterialFiles)
  const resolveAssetForSession = useStudioStore((s) => s.resolveAssetForSession)
  const canAddRefWithoutDuplicate = useStudioStore((s) => s.canAddRefWithoutDuplicate)
  const toggleFavorite = useStudioStore((s) => s.toggleFavorite)
  const addToCompare = useStudioStore((s) => s.addToCompare)
  const showToast = useStudioStore((s) => s.showToast)
  const { isEn, t } = useI18n()

  const [editPrompt, setEditPrompt] = useState(layer.prompt)
  const [editRefs, setEditRefs] = useState<string[]>(layer.refImageIds)
  const [editMarkupId, setEditMarkupId] = useState<string | null>(layer.markupAssetId)
  const [promptDragOver, setPromptDragOver] = useState(false)
  const [pointerDragOver, setPointerDragOver] = useState(false)
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null)
  const [expandedRevisedId, setExpandedRevisedId] = useState<string | null>(null)
  /** 默认中等尺寸（一排），点击图片中间切换展开 / 缩回一排 */
  const [expandedAssetIds, setExpandedAssetIds] = useState<Record<string, boolean>>({})
  const handledIncomingSeqsRef = useRef<Set<number>>(new Set())
  const editEpochRef = useRef(0)
  const appendChainRef = useRef<Promise<void>>(Promise.resolve())
  const editRefsRef = useRef<string[]>(layer.refImageIds)

  const commitEditRefs = (next: string[]) => {
    editRefsRef.current = next
    setEditRefs(next)
  }

  const assetMetaMap = useMemo(() => {
    const m = new Map<string, { favorite: boolean; mime: string }>()
    for (const a of assets) {
      m.set(a.id, { favorite: a.favorite, mime: a.mime })
    }
    return m
  }, [assets])

  const origRefsKey = layer.refImageIds.join(',')
  const editRefsKey = editRefs.join(',')
  const promptChanged = editPrompt.trim() !== layer.prompt.trim()
  const refsChanged = editRefsKey !== origRefsKey || editMarkupId !== layer.markupAssetId
  const isModified = promptChanged || refsChanged
  const hasDistinctRootPrompt =
    !!layer.rootPrompt.trim() &&
    layer.rootPrompt.trim() !== layer.prompt.trim() &&
    editPrompt.trim() !== layer.rootPrompt.trim()

  useEffect(() => {
    editEpochRef.current += 1
    setEditPrompt(layer.prompt)
    editRefsRef.current = layer.refImageIds
    setEditRefs(layer.refImageIds)
    setEditMarkupId(layer.markupAssetId)
  }, [layer.layerId, layer.prompt, origRefsKey, layer.markupAssetId])

  const revertedIncomingSeqsRef = useRef<Set<number>>(new Set())
  const addedIncomingSeqsRef = useRef<Map<number, string>>(new Map())

  const enqueueAppendRefs = (items: Array<{ assetId: string; seq?: number }>) => {
    if (!items.length) return Promise.resolve()
    const startEpoch = editEpochRef.current
    const task = appendChainRef.current.then(async () => {
      for (const item of items) {
        if (editEpochRef.current !== startEpoch) return
        if (item.seq !== undefined && revertedIncomingSeqsRef.current.has(item.seq)) {
          continue
        }
        const ok = await canAddRefWithoutDuplicate(editRefsRef.current, item.assetId)
        if (editEpochRef.current !== startEpoch) return
        if (item.seq !== undefined && revertedIncomingSeqsRef.current.has(item.seq)) {
          continue
        }
        if (!ok) continue
        const latest = editRefsRef.current
        if (latest.includes(item.assetId)) continue
        commitEditRefs([...latest, item.assetId])
        if (item.seq !== undefined) {
          addedIncomingSeqsRef.current.set(item.seq, item.assetId)
        }
      }
    })
    appendChainRef.current = task.catch(() => {})
    return task
  }

  const appendUniqueRefs = (candidateIds: string[], trackSeq?: number) =>
    enqueueAppendRefs(
      candidateIds.map((assetId, idx) => ({
        assetId,
        seq: idx === 0 && candidateIds.length === 1 ? trackSeq : undefined,
      })),
    )

  useEffect(() => {
    if (!incomingRefCommands.length) return
    const unseen = incomingRefCommands.filter(
      (cmd) => cmd.targetLayerId === layer.layerId && !handledIncomingSeqsRef.current.has(cmd.seq),
    )
    if (!unseen.length) return

    const consumedSeqs: number[] = []
    for (const cmd of unseen) {
      handledIncomingSeqsRef.current.add(cmd.seq)
      consumedSeqs.push(cmd.seq)
    }
    onConsumeIncomingRefCommands(consumedSeqs)

    const addsToRun: Array<{ assetId: string; seq: number }> = []
    for (const cmd of unseen) {
      if (cmd.action === 'revert' && cmd.targetSeq !== undefined) {
        revertedIncomingSeqsRef.current.add(cmd.targetSeq)
        const pendingIdx = addsToRun.findIndex(
          (a) => a.seq === cmd.targetSeq && a.assetId === cmd.assetId,
        )
        if (pendingIdx !== -1) {
          addsToRun.splice(pendingIdx, 1)
          continue
        }
        const addedAsset = addedIncomingSeqsRef.current.get(cmd.targetSeq)
        if (addedAsset === cmd.assetId) {
          addedIncomingSeqsRef.current.delete(cmd.targetSeq)
          const prev = editRefsRef.current
          const next = prev.filter((id) => id !== addedAsset)
          commitEditRefs(next)
          if (prev[0] === addedAsset) setEditMarkupId(null)
        }
      } else if (cmd.action === 'add') {
        addsToRun.push({ assetId: cmd.assetId, seq: cmd.seq })
      }
    }

    if (addsToRun.length) {
      void enqueueAppendRefs(addsToRun)
    }
  }, [incomingRefCommands, layer.layerId, onConsumeIncomingRefCommands])

  const appendUniqueRefsRef = useRef(appendUniqueRefs)
  appendUniqueRefsRef.current = appendUniqueRefs
  const onFocusLayerRef = useRef(onFocusLayer)
  onFocusLayerRef.current = onFocusLayer

  useEffect(() => {
    const unsubHover = subscribePointerAssetHover((target) => {
      setPointerDragOver(target?.kind === 'layer' && target.layerId === layer.layerId)
    })
    const unsubDrop = subscribePointerAssetDrop((event) => {
      if (event.target.kind === 'layer' && event.target.layerId === layer.layerId) {
        onFocusLayerRef.current()
        void appendUniqueRefsRef.current([event.payload.assetId])
      }
    })
    return () => {
      unsubHover()
      unsubDrop()
    }
  }, [layer.layerId])

  const layerOutputAssetIds = useMemo(
    () => layer.runs.flatMap((r) => r.outputImageIds || []),
    [layer.runs],
  )

  const recentOutputClickRef = useRef<{
    assetId: string
    x: number
    y: number
    at: number
  } | null>(null)
  const lastOutputPreviewRef = useRef<{ assetId: string; at: number } | null>(null)

  const toggleExpandImage = (assetId: string) => {
    setExpandedAssetIds((prev) => ({
      ...prev,
      [assetId]: !prev[assetId],
    }))
  }

  const openOutputFullscreenAndCollapse = (assetId: string) => {
    const now = Date.now()
    recentOutputClickRef.current = null
    if (
      lastOutputPreviewRef.current?.assetId === assetId &&
      now - lastOutputPreviewRef.current.at < 350
    ) {
      return
    }
    lastOutputPreviewRef.current = { assetId, at: now }
    setExpandedAssetIds((prev) => (prev[assetId] ? { ...prev, [assetId]: false } : prev))
    try {
      window.getSelection()?.removeAllRanges()
    } catch {
      // ignore
    }
    onPreview(assetId, layerOutputAssetIds)
  }

  const handleGalleryClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const recent = recentOutputClickRef.current
    if (!recent) return
    if ((e.target as HTMLElement | null)?.closest('button')) return
    const now = Date.now()
    if (
      now - recent.at <= 360 &&
      Math.hypot(e.clientX - recent.x, e.clientY - recent.y) <= 24
    ) {
      e.stopPropagation()
      e.preventDefault()
      openOutputFullscreenAndCollapse(recent.assetId)
    }
  }

  const handleOutputImageClick = (e: React.MouseEvent, assetId: string) => {
    e.stopPropagation()
    if (e.detail >= 2) {
      openOutputFullscreenAndCollapse(assetId)
      return
    }
    recentOutputClickRef.current = {
      assetId,
      x: e.clientX,
      y: e.clientY,
      at: Date.now(),
    }
    toggleExpandImage(assetId)
  }

  const handleOutputImageDoubleClick = (e: React.MouseEvent, assetId: string) => {
    e.stopPropagation()
    openOutputFullscreenAndCollapse(assetId)
  }

  const handleResetEdits = () => {
    editEpochRef.current += 1
    setEditPrompt(layer.prompt)
    editRefsRef.current = layer.refImageIds
    setEditRefs(layer.refImageIds)
    setEditMarkupId(layer.markupAssetId)
  }

  const handleSubmit = async () => {
    const clean = editPrompt.trim()
    const currentRefs = editRefsRef.current
    const targetRefs = isModified ? currentRefs : layer.refImageIds
    const allowsPromptlessTask =
      targetRefs.length > 0 &&
      selectedTargets.length > 0 &&
      selectedTargets.every((t) => supportsPromptlessTask(t.model, getEffectiveModelParams(t)))
    if (!clean && selectedTargets.length > 0 && !allowsPromptlessTask) {
      showToast(t('请输入提示词', 'Please enter a prompt'), 'warn')
      return
    }
    if (isModified) {
      const res = await generateInLayer({
        sessionId: activeSessionId,
        prompt: clean,
        rootPrompt: layer.rootPrompt || layer.prompt,
        refImageIds: [...currentRefs],
        markupAssetId: editMarkupId,
      })
      if (res.ok && res.layerId) {
        handleResetEdits()
        onSpawnedNewLayer?.(res.layerId)
      }
    } else {
      await generateInLayer({
        sessionId: activeSessionId,
        layerId: layer.layerId,
        prompt: layer.prompt,
        rootPrompt: layer.rootPrompt || layer.prompt,
        refImageIds: layer.refImageIds,
        markupAssetId: layer.markupAssetId,
      })
    }
  }

  /**
   * 仅提示词输入便签区接收参考图拖入（外层卡片与下方画廊不拦截拖拽），
   * 且每次添加都通过 SHA-256 严格校验图片内容是否一致，绝不重复添加相同参考图。
   */
  const handlePromptBoxDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setPromptDragOver(false)
    onFocusLayer()

    const payload = readDragAsset(e.dataTransfer)
    if (payload?.assetId) {
      const resolved = await resolveAssetForSession(payload.assetId, activeSessionId)
      if (resolved) await appendUniqueRefs([resolved.asset.id])
      return
    }
    const comparePayload = readDragCompare(e.dataTransfer)
    if (comparePayload?.assetId) {
      const resolved = await resolveAssetForSession(comparePayload.assetId, activeSessionId)
      if (resolved) await appendUniqueRefs([resolved.asset.id])
      return
    }
    const files = extractImageFilesFromTransfer(e.dataTransfer)
    if (files.length) {
      const uploaded = await uploadMaterialFiles(files, activeSessionId)
      if (uploaded.length) {
        await appendUniqueRefs(uploaded.map((u) => u.id))
      }
    }
  }

  const removeRef = (assetId: string) => {
    onFocusLayer()
    const prev = editRefsRef.current
    const next = prev.filter((id) => id !== assetId)
    commitEditRefs(next)
    if (prev[0] === assetId) setEditMarkupId(null)
  }

  const reorderRefs = (nextRefs: string[]) => {
    onFocusLayer()
    const prev = editRefsRef.current
    if (nextRefs.join(',') === prev.join(',')) return
    commitEditRefs(nextRefs)
    if (prev[0] !== nextRefs[0] && editMarkupId) {
      setEditMarkupId(null)
      showToast(
        t('首图已变更，原首图标注已清除', 'Primary reference changed; previous mask cleared'),
        'info',
      )
    }
  }

  const handleDownloadAsset = async (assetId: string, model: string) => {
    const blob = await getAssetBlob(assetId)
    if (blob) downloadBlob(blob, `L${layer.index}_${model}_${assetId.slice(-6)}`)
  }

  const hasMultiProviders = useMemo(() => {
    if (providers.length > 1) return true
    const distinctRunProviders = new Set(layer.runs.map((r) => r.providerId).filter(Boolean))
    return distinctRunProviders.size > 1
  }, [providers.length, layer.runs])

  const renderRunGalleryItem = (run: GenerationRecord) => {
    const isPending = run.status === 'pending' || !!activeTasks[run.id]
    const outputIds = run.outputImageIds || []
    const runHasExpanded = outputIds.some((id) => !!expandedAssetIds[id])
    const displayModelName = resolveModelDisplayName(modelAliases, run.model, run.providerId)

    const specSummary = [
      run.params?.size ||
        [
          run.params?.ratio && run.params.ratio !== 'auto' ? run.params.ratio : null,
          run.params?.resolution ? String(run.params.resolution).toUpperCase() : null,
        ]
          .filter(Boolean)
          .join(' · '),
      run.params?.quality && run.params.quality !== 'auto' ? run.params.quality : null,
      run.params?.background === 'transparent' ? t('透明底', 'Transparent') : null,
      run.params?.imageTask === 'UPSCALE'
        ? t('超分', 'Upscale')
        : run.params?.imageTask === 'SVG_LAYERING'
          ? t('SVG分层', 'SVG Layering')
          : run.params?.imageTask === 'LAYER_DECOMPOSITION'
            ? t('图层拆解', 'Layer Decomposition')
            : null,
      run.params?.thinkingLevel && run.params.thinkingLevel !== 'medium'
        ? `${t('思考', 'Think')}:${String(run.params.thinkingLevel).toUpperCase()}`
        : null,
      run.params?.groundingSearch ? t('联网', 'Web') : null,
      run.params?.inputFidelity === 'high' ? t('高保真', 'High-Fidelity') : null,
      run.params?.raw ? 'Raw' : null,
      run.params?.style && run.params.style !== 'AUTO' ? run.params.style : null,
      run.params?.outputFormat ? String(run.params.outputFormat).toUpperCase() : null,
      run.params?.n && run.params.n > 1 ? `×${run.params.n}` : null,
      run.params?.extraOptions?.trim() ? '+JSON' : null,
    ]
      .filter(Boolean)
      .join(' · ')
    const isAppliedRun = appliedParamNotice?.runId === run.id
    const specLabel = specSummary || t('默认参数', 'Defaults')
    const specTooltip = isAppliedRun
      ? t(
          `当前底栏已采用本次参数（${specLabel}）· 再次点击取消并还原旧参数，或手动改参数后自动解除`,
          `Currently applied to bottom bar (${specLabel}) · Click again to cancel & restore previous params`,
        )
      : t(
          `参数：${specLabel} · 点击将本次参数采用到底栏（再点一次可取消还原）`,
          `Params: ${specLabel} · Click to apply to bottom bar (click again to cancel)`,
        )

    return (
      <div
        key={run.id}
        className={`group/run flex flex-col transition-all ${
          runHasExpanded ? 'w-full' : 'max-w-full'
        }`}
      >
        {/* 轻盈无框模型题头 */}
        <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0 flex items-center gap-1.5">
            {hasMultiProviders && run.providerName && (
              <span className="shrink-0 rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg-muted)]">
                {run.providerName}
              </span>
            )}
            <span
              className="truncate max-w-[200px] text-[12px] font-medium text-[var(--fg)]"
              title={
                run.providerName
                  ? `${run.providerName} · ${run.model}`
                  : run.model
              }
            >
              {displayModelName}
            </span>
            <button
              type="button"
              title={specTooltip}
              onClick={(e) => {
                e.stopPropagation()
                if (isAppliedRun) {
                  undoAppliedRunParams()
                } else {
                  applyRunParamsToModel(run, layer.index)
                }
              }}
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] tabular-nums transition cursor-pointer ${
                isAppliedRun
                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]'
              }`}
            >
              {specLabel}
            </button>
            {run.revisedPrompt && run.revisedPrompt.trim() !== run.prompt.trim() && (
              <button
                type="button"
                title={t('查看模型改写后的实际生图提示词 (revised_prompt)', 'View model-rewritten prompt (revised_prompt)')}
                onClick={(e) => {
                  e.stopPropagation()
                  setExpandedRevisedId((cur) => (cur === run.id ? null : run.id))
                }}
                className={`shrink-0 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition cursor-pointer ${
                  expandedRevisedId === run.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                <span>{t('改写词', 'Revised')}</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--fg-subtle)]">
            {isPending ? (
              <span className="flex items-center gap-1 text-[var(--accent)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                <LiveElapsed startedAt={run.createdAt} />
              </span>
            ) : run.elapsedMs != null ? (
              <span className="tabular-nums opacity-75">{formatElapsed(run.elapsedMs)}</span>
            ) : null}

            {isPending ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  cancelRun(run.id)
                }}
                className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--danger)] hover:opacity-90 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                {t('停止', 'Stop')}
              </button>
            ) : (
              <div className="flex items-center gap-0.5 opacity-0 transition group-hover/run:opacity-100">
                <button
                  type="button"
                  title={t('用同参数再生成一次', 'Re-run with same parameters')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void retryRun(run.id)
                  }}
                  className="rounded-md p-1 hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title={t('删除本组模型结果', 'Delete this run')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void deleteRunWithUndo(run.id)
                  }}
                  className="rounded-md p-1 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 成品图区域：默认中等尺寸一排，点开会展开，点中间缩回一排，右上角删除，右下角全屏 */}
        {isPending ? (
          <div className="flex h-42 w-48 flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--surface-note)] text-xs text-[var(--fg-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
            <span>{t('正在渲染…', 'Rendering…')}</span>
          </div>
        ) : run.status === 'failed' || run.status === 'empty' ? (
          <div className="min-w-[220px] max-w-md rounded-2xl bg-[var(--danger-soft)] px-3.5 py-3 text-xs">
            <div className="flex items-start gap-2 text-[var(--danger)] font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="break-words">
                {run.error ||
                  (run.status === 'empty'
                    ? t('接口未返回图片内容', 'No image returned by API')
                    : t('生成未完成', 'Generation failed'))}
              </span>
            </div>
            {(run.errorDetail || run.rawResponseSnippet) && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setExpandedErrorId((cur) => (cur === run.id ? null : run.id))
                  }}
                  className="text-[11px] text-[var(--fg-muted)] underline cursor-pointer"
                >
                  {expandedErrorId === run.id
                    ? t('收起原始响应', 'Hide raw response')
                    : t('查看详情', 'View details')}
                </button>
                {expandedErrorId === run.id && (
                  <pre className="mt-2 max-h-36 overflow-auto rounded-xl bg-black/25 p-2.5 font-mono text-[10px] text-[var(--fg-muted)] whitespace-pre-wrap break-all">
                    {run.errorDetail || run.rawResponseSnippet}
                  </pre>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                void retryRun(run.id)
              }}
              className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] shadow-2xs hover:bg-[var(--surface-2)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              {t('重试', 'Retry')}
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            {run.revisedPrompt && expandedRevisedId === run.id && (
              <div className="max-w-xl rounded-xl border border-[var(--border)] bg-[var(--surface-note)] px-3 py-2 text-[11px] text-[var(--fg-muted)]">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--fg)]">
                    {t('模型改写提示词 (revised_prompt)', 'Model Revised Prompt')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void navigator.clipboard
                          ?.writeText(run.revisedPrompt || '')
                          .then(() => showToast(t('已复制改写提示词', 'Copied revised prompt'), 'success'))
                      }}
                      className="rounded px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
                    >
                      {t('复制', 'Copy')}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditPrompt(run.revisedPrompt || '')
                        onFocusLayer()
                      }}
                      className="rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
                    >
                      {t('填入输入框', 'Use Prompt')}
                    </button>
                  </div>
                </div>
                <p className="leading-relaxed whitespace-pre-wrap break-words">{run.revisedPrompt}</p>
              </div>
            )}
            {(run.partialNote || run.formatNote) && (
              <div className="rounded-xl bg-[var(--amber-soft)] px-3 py-1 text-[11px] text-[var(--amber-fg)]">
                {run.partialNote || run.formatNote}
              </div>
            )}
            <div
              onClickCapture={handleGalleryClickCapture}
              className="flex flex-wrap items-start gap-3"
            >
              {(() => {
                const runHasSvg = outputIds.some(
                  (id) => assetMetaMap.get(id)?.mime === 'image/svg+xml',
                )
                const isDecomposeTask = run.params?.imageTask === 'LAYER_DECOMPOSITION'
                return outputIds.map((assetId, idx) => {
                  const isExpanded = !!expandedAssetIds[assetId]
                  const metaInfo = assetMetaMap.get(assetId)
                  const isFav = !!metaInfo?.favorite
                  const isSvg = metaInfo?.mime === 'image/svg+xml'
                  const isGif = metaInfo?.mime === 'image/gif'
                  const isPairedPreview = !isSvg && runHasSvg && outputIds.length > 1
                  const typeBadge = isSvg
                    ? {
                        text: t('SVG 矢量源', 'SVG Vector'),
                        cls: 'text-emerald-300',
                      }
                    : isPairedPreview
                      ? {
                          text: t('PNG 合成预览', 'Flattened PNG'),
                          cls: 'text-sky-300',
                        }
                      : isGif
                        ? {
                            text: 'GIF',
                            cls: 'text-amber-300',
                          }
                        : isDecomposeTask && outputIds.length > 1
                          ? {
                              text: t(`拆解图层 #${idx + 1}`, `Layer #${idx + 1}`),
                              cls: 'text-violet-300',
                            }
                          : null
                  return (
                  <div
                    key={assetId}
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation()
                      recentOutputClickRef.current = null
                      writeDragAsset(e.dataTransfer, {
                        assetId,
                        sourceType: 'output',
                        sessionId: run.sessionId,
                        layerId: layer.layerId,
                        generationId: run.id,
                        model: run.model,
                        label: `L${layer.index} · ${displayModelName}${outputIds.length > 1 ? ` #${idx + 1}` : ''}`,
                        sublabel: run.providerName,
                      })
                    }}
                    onClick={(e) => handleOutputImageClick(e, assetId)}
                    onDoubleClick={(e) => handleOutputImageDoubleClick(e, assetId)}
                    className={`group/img relative flex items-center justify-center overflow-hidden rounded-2xl bg-[var(--ps-canvas)] border border-[var(--ps-edge)] select-none transition-colors duration-150 ${
                      isExpanded
                        ? 'w-full p-3 cursor-zoom-out'
                        : 'h-42 sm:h-46 min-w-[120px] max-w-[272px] p-1.5 hover:border-[var(--border-strong)] cursor-zoom-in'
                    }`}
                    title={
                      isExpanded
                        ? t(
                            '单击缩回一排 · 双击全屏原图 · 可拖到右侧对比台或左侧其他工作区导入参考图',
                            'Click to collapse · Double-click for fullscreen · Drag to Compare or another workspace',
                          )
                        : t(
                            '单击展开查看 · 双击全屏原图 · 可拖到右侧对比台或左侧其他工作区导入参考图',
                            'Click to expand · Double-click for fullscreen · Drag to Compare or another workspace',
                          )
                    }
                  >
                    {/* 单击：中等尺寸 <-> 展开 / 缩回一排；双击：直接进入全屏预览 */}
                    <AssetImg
                      assetId={assetId}
                      variant={isExpanded ? 'full' : 'thumb'}
                      draggable={false}
                      fallbackClassName={
                        isExpanded ? 'h-64 w-64 rounded-md' : 'h-38 sm:h-42 w-36 rounded-[10px]'
                      }
                      className={
                        isExpanded
                          ? 'block max-h-[520px] max-w-full w-auto h-auto rounded-md bg-[var(--ps-img-bg)] ring-1 ring-[var(--ps-edge)] object-contain shadow-xs transition duration-200 select-none'
                          : 'block max-h-full max-w-full w-auto h-auto rounded-[10px] bg-[var(--ps-img-bg)] ring-1 ring-[var(--ps-edge)] object-contain transition duration-200 group-hover/img:scale-[1.01] select-none'
                      }
                    />

                    {/* 左上角：收藏角标与 SVG 矢量源文件 / 合成预览图 / 拆解图层 / GIF 动图区分标识 */}
                    {(isFav || typeBadge) && (
                      <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1">
                        {isFav && (
                          <span className="rounded-full bg-black/65 p-1 text-amber-400 backdrop-blur-md">
                            <Star className="h-3 w-3 fill-current" />
                          </span>
                        )}
                        {typeBadge && (
                          <span
                            className={`rounded-lg bg-black/72 px-1.5 py-0.5 font-mono text-[10px] font-semibold backdrop-blur-md ${typeBadge.cls}`}
                          >
                            {typeBadge.text}
                          </span>
                        )}
                      </div>
                    )}

                    {/* 右上角：删除单张图片（若仅剩一张自动移除整条输出/整层，支持撤销） */}
                    <button
                      type="button"
                      title={
                        outputIds.length <= 1
                          ? t(
                              '删除此图（仅剩一张，将移除此输出）',
                              'Delete image (last in run, removes output)',
                            )
                          : t('删除此张图', 'Delete image')
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        recentOutputClickRef.current = null
                        void deleteOutputImageWithUndo(run.id, assetId)
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className={`absolute top-2 right-2 z-10 rounded-xl bg-black/68 p-1.5 text-zinc-200 backdrop-blur-md transition hover:bg-rose-600 hover:text-white cursor-pointer ${
                        isExpanded ? 'opacity-90' : 'opacity-0 group-hover/img:opacity-100'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>

                    {/* 右下角：全屏大图 */}
                    <button
                      type="button"
                      title={t('全屏查看原图', 'View fullscreen')}
                      onClick={(e) => {
                        e.stopPropagation()
                        recentOutputClickRef.current = null
                        onPreview(assetId, layerOutputAssetIds)
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className={`absolute bottom-2 right-2 z-10 inline-flex items-center gap-1 rounded-xl bg-black/68 px-2 py-1.5 text-[11px] font-medium text-zinc-100 backdrop-blur-md transition hover:bg-black/90 hover:text-white cursor-pointer ${
                        isExpanded ? 'opacity-95' : 'opacity-0 group-hover/img:opacity-100'
                      }`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      {isExpanded && <span>{t('全屏', 'Full')}</span>}
                    </button>

                    {/* 左下角：快捷操作（对比 / 设为参考 / 收藏 / 下载） */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="absolute bottom-2 left-2 z-10 flex items-center gap-0.5 rounded-xl bg-black/68 px-1.5 py-1 opacity-0 backdrop-blur-md transition group-hover/img:opacity-100"
                    >
                      <button
                        type="button"
                        title={t('加入右侧对比', 'Add to Compare')}
                        onClick={(e) => {
                          e.stopPropagation()
                          void addToCompare({
                            assetId,
                            sourceType: 'output',
                            sessionId: run.sessionId,
                            layerId: layer.layerId,
                            generationId: run.id,
                            model: run.model,
                            label: `L${layer.index} · ${displayModelName}${outputIds.length > 1 ? ` #${idx + 1}` : ''}`,
                            sublabel: run.providerName,
                          })
                        }}
                        className="rounded-lg p-1 text-zinc-200 hover:bg-white/15 hover:text-white cursor-pointer"
                      >
                        <Columns2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title={t('加为参考图', 'Use as reference')}
                        onClick={(e) => {
                          e.stopPropagation()
                          onUseAsRef(assetId)
                        }}
                        className="rounded-lg p-1 text-zinc-200 hover:bg-white/15 hover:text-white cursor-pointer"
                      >
                        <ImagePlus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title={isFav ? t('取消收藏', 'Unfavorite') : t('收藏到本会话素材', 'Favorite')}
                        onClick={(e) => {
                          e.stopPropagation()
                          void toggleFavorite(assetId)
                        }}
                        className={`rounded-lg p-1 transition cursor-pointer ${
                          isFav
                            ? 'text-amber-400 hover:bg-white/15'
                            : 'text-zinc-200 hover:bg-white/15 hover:text-amber-300'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        title={t('下载原图', 'Download original')}
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDownloadAsset(assetId, run.model)
                        }}
                        className="rounded-lg p-1 text-zinc-200 hover:bg-white/15 hover:text-white cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  )
                })
              })()}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <article
      data-layer-id={layer.layerId}
      className={`group/layer rounded-3xl bg-[var(--surface-card)] p-5 sm:p-6 shadow-[var(--shadow-card)] border transition ${
        isFlashed
          ? 'jump-flash border-[var(--accent)]'
          : isFocused
            ? 'border-[var(--border-strong)]'
            : 'border-[var(--border)]'
      }`}
    >
      {/* 极简可拖拽层头：按住往下拖到新层框或点右侧承接按钮直接复制 */}
      <div
        draggable
        onDragStart={(e) =>
          writeDragLayer(e.dataTransfer, {
            layerId: layer.layerId,
            index: layer.index,
            prompt: editPrompt,
            rootPrompt: layer.rootPrompt || layer.prompt,
            refImageIds: editRefs,
            markupAssetId: editMarkupId,
          })
        }
        title={t('按住此栏向下拖到「新的一层」可快速复制本层', 'Drag down onto New Layer to branch')}
        className="mb-3.5 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-mono text-[11px] font-semibold tracking-wider text-[var(--fg-subtle)] tabular-nums">
            #{String(layer.index).padStart(2, '0')}
          </span>
          <GripHorizontal className="h-3.5 w-3.5 text-[var(--fg-subtle)] opacity-50 group-hover/layer:opacity-100 transition" />
          <span className="text-[11px] text-[var(--fg-subtle)] tabular-nums">
            {new Date(layer.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          {(promptChanged || refsChanged) && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              {promptChanged && refsChanged
                ? t('提示词与参考图已修改', 'Prompt & refs modified')
                : promptChanged
                  ? t('提示词已修改', 'Prompt modified')
                  : t('参考图已修改', 'References modified')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 opacity-0 transition group-hover/layer:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            title={t('承接本层提示词与参考图到下方新层', 'Branch prompt & references to a new layer')}
            onClick={(e) => {
              e.stopPropagation()
              branchLayerToDraft({
                index: layer.index,
                prompt: editPrompt,
                rootPrompt: layer.rootPrompt || layer.prompt,
                refImageIds: editRefs,
                markupAssetId: editMarkupId,
              })
              onBranchToDraft?.()
            }}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
          >
            <CopyPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('复制提示词', 'Copy prompt')}
            onClick={(e) => {
              e.stopPropagation()
              void navigator.clipboard
                ?.writeText(editPrompt)
                .then(() => showToast(t('已复制提示词', 'Copied prompt'), 'success'))
            }}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('删除整层', 'Delete layer')}
            onClick={(e) => {
              e.stopPropagation()
              void deleteLayerWithUndo(layer.layerId)
            }}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 上方：提示词与缩小参考图输入区 */}
      <div
        data-layer-dropzone={layer.layerId}
        onClick={onFocusLayer}
        onDragOver={(e) => {
          if (
            hasStudioDrag(e.dataTransfer) ||
            hasCompareDrag(e.dataTransfer) ||
            e.dataTransfer.types.includes('Files')
          ) {
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = 'copy'
            setPromptDragOver(true)
          }
        }}
        onDragLeave={() => setPromptDragOver(false)}
        onDrop={(e) => void handlePromptBoxDrop(e)}
        className={`rounded-2xl bg-[var(--surface-note)] px-4 py-3.5 transition focus-within:ring-1 focus-within:ring-[var(--border-strong)] ${
          promptDragOver || pointerDragOver
            ? 'ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/25'
            : ''
        }`}
      >
        <RefImageStrip
          refImageIds={editRefs}
          markupAssetId={editMarkupId}
          onReorder={reorderRefs}
          onRemove={removeRef}
          onPreview={onPreview}
          onOpenMarkup={(baseAssetId) =>
            onOpenMarkup(baseAssetId, editMarkupId, (newId) => setEditMarkupId(newId))
          }
          brushTitle={t(
            '涂抹局部重绘蒙版 / 圈选标注首图（自动适配 OpenAI 1~2.5 镂空 Mask、2.6 Markup 与 Nano Banana 3 二值蒙版）',
            'Paint inpaint mask / markup on first image (auto-adapts to OpenAI 1–2.5 Alpha Mask, 2.6 Markup & Nano Banana 3 Binary Mask)',
          )}
          removeTitle={t('移除此参考图', 'Remove reference image')}
        />

        <AutoExpandPromptTextarea
          value={editPrompt}
          onChange={(e) => setEditPrompt(e.target.value)}
          onFocus={onFocusLayer}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              void handleSubmit()
            }
          }}
          collapsedLines={2}
          placeholder={t(
            '直接在此微调提示词，Ctrl+Enter 自动在下方生成新的一层…',
            'Refine prompt here; press Ctrl+Enter to branch a new layer below…',
          )}
          className="w-full resize-none border-none bg-transparent p-0 text-[13.5px] leading-relaxed text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {isModified ? (
              <>
                <span className="text-[var(--accent)] font-medium">
                  {t('已改动 · 提交后自动在下方新建下一层', 'Modified · Submitting creates a new layer below')}
                </span>
                <button
                  type="button"
                  onClick={handleResetEdits}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] shadow-2xs cursor-pointer"
                >
                  <Undo2 className="h-3 w-3" />
                  {refsChanged && promptChanged
                    ? t('还原原层内容', 'Revert layer edits')
                    : refsChanged
                      ? t('还原原层参考图', 'Revert references')
                      : t('返回原层提示词', 'Revert to layer prompt')}
                </button>
              </>
            ) : (
              <span className="text-[var(--fg-subtle)]">
                {t(
                  '原地改词自动裂变新层，也可直接追加其他模型并排对比',
                  'Edit prompt to branch a new layer, or append models directly to compare',
                )}
              </span>
            )}

            {hasDistinctRootPrompt && (
              <button
                type="button"
                title={`${t('最初 Layer 提示词：', 'Root layer prompt: ')}${layer.rootPrompt}`}
                onClick={() => setEditPrompt(layer.rootPrompt)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2 py-0.5 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] shadow-2xs cursor-pointer"
              >
                <History className="h-3 w-3" />
                {t('返回最初 Layer 提示词', 'Revert to root prompt')}
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!isModified && selectedTargets.length === 0}
            onClick={() => void handleSubmit()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition active:scale-[0.99] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ${
              isModified
                ? 'bg-[var(--primary)] text-[var(--primary-fg)] hover:opacity-90'
                : 'bg-[var(--surface-2)] text-[var(--fg)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            {isModified ? (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                {selectedTargets.length === 0
                  ? t('生成空新层', 'Create Empty Layer')
                  : isEn
                    ? `Branch Layer · ${selectedTargets.length} ${selectedTargets.length === 1 ? 'model' : 'models'}`
                    : `生成新层 · ${selectedTargets.length} 模型`}
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                {selectedTargets.length === 0
                  ? t('未选模型', 'No model selected')
                  : isEn
                    ? `Append · ${selectedTargets.length} ${selectedTargets.length === 1 ? 'model' : 'models'}`
                    : `同层追加 · ${selectedTargets.length} 模型`}
              </>
            )}
          </button>
        </div>
      </div>

      {/* 下方：出的成品图（默认中等尺寸一排，点开会展开，点中间缩放回一排） */}
      {layer.runs.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-start gap-4">
          {layer.runs.map(renderRunGalleryItem)}
        </div>
      ) : (
        <div className="mt-3.5 rounded-2xl bg-[var(--surface-note)]/70 px-4 py-3 text-xs text-[var(--fg-subtle)]">
          {t(
            '空层草稿（尚未运行模型）—— 在底部勾选任意模型后点上方「同层追加」即可在此出图。',
            'Empty draft layer — select any model below and click "Append" above to generate here.',
          )}
        </div>
      )}
    </article>
  )
}
