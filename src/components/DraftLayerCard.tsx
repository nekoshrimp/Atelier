import { useEffect, useRef, useState } from 'react'
import { CopyPlus, History, Sparkles, Undo2 } from 'lucide-react'
import { useStudioStore, type DraftLayerState } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { supportsPromptlessTask } from '@/protocols'
import { resolveTargetDisplayName } from '@/lib/modelNames'
import { AutoExpandPromptTextarea } from './AutoExpandPromptTextarea'
import { RefImageStrip } from './RefImageStrip'
import {
  extractImageFilesFromTransfer,
  hasCompareDrag,
  hasLayerDrag,
  hasStudioDrag,
  readDragAsset,
  readDragCompare,
  readDragLayer,
} from '@/lib/dnd'
import {
  subscribePointerAssetDrop,
  subscribePointerAssetHover,
} from '@/lib/pointerAssetDrag'

interface DraftLayerCardProps {
  nextLayerIndex: number
  isFocused: boolean
  onFocusDraft: () => void
  onOpenMarkup: (
    baseAssetId: string,
    existingMarkupId: string | null,
    onSaved: (markupId: string) => void,
  ) => void
  onPreview: (assetId: string, list: string[]) => void
  onOpenProviders: () => void
  onCreatedLayer?: (layerId: string) => void
}

const EMPTY_DRAFT: DraftLayerState = {
  prompt: '',
  refImageIds: [],
  markupAssetId: null,
  sourceLayerIndex: null,
  sourcePrompt: undefined,
  rootPrompt: undefined,
}

export function DraftLayerCard({
  nextLayerIndex,
  isFocused,
  onFocusDraft,
  onOpenMarkup,
  onPreview,
  onOpenProviders,
  onCreatedLayer,
}: DraftLayerCardProps) {
  const activeSessionId = useStudioStore((s) => s.activeSessionId)
  const draft = useStudioStore((s) => s.draftsBySession[s.activeSessionId] || EMPTY_DRAFT)
  const selectedTargets = useStudioStore((s) => s.selectedTargets)
  const modelAliases = useStudioStore((s) => s.modelAliases)
  const modelParamsByTarget = useStudioStore((s) => s.modelParamsByTarget)
  const getEffectiveModelParams = useStudioStore((s) => s.getEffectiveModelParams)
  const providers = useStudioStore((s) => s.providers)
  const patchDraft = useStudioStore((s) => s.patchDraft)
  const addRefToDraft = useStudioStore((s) => s.addRefToDraft)
  const removeRefFromDraft = useStudioStore((s) => s.removeRefFromDraft)
  const reorderDraftRefs = useStudioStore((s) => s.reorderDraftRefs)
  const uploadMaterialFiles = useStudioStore((s) => s.uploadMaterialFiles)
  const resolveAssetForSession = useStudioStore((s) => s.resolveAssetForSession)
  const generateInLayer = useStudioStore((s) => s.generateInLayer)
  const showToast = useStudioStore((s) => s.showToast)
  const { isEn, t } = useI18n()

  const [dragKind, setDragKind] = useState<'none' | 'asset' | 'layer'>('none')
  const [pointerDragOver, setPointerDragOver] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const onFocusDraftRef = useRef(onFocusDraft)
  onFocusDraftRef.current = onFocusDraft

  useEffect(() => {
    const unsubHover = subscribePointerAssetHover((target) => {
      setPointerDragOver(target?.kind === 'draft')
    })
    const unsubDrop = subscribePointerAssetDrop((event) => {
      if (event.target.kind === 'draft') {
        onFocusDraftRef.current()
        void addRefToDraft(activeSessionId, event.payload.assetId)
      }
    })
    return () => {
      unsubHover()
      unsubDrop()
    }
  }, [activeSessionId, addRefToDraft])

  const promptChangedFromSource =
    draft.sourcePrompt != null && draft.prompt.trim() !== draft.sourcePrompt.trim()
  const hasDistinctRoot =
    !!draft.rootPrompt &&
    draft.rootPrompt.trim() !== draft.prompt.trim() &&
    draft.rootPrompt.trim() !== (draft.sourcePrompt || '').trim()

  const handleSubmit = async () => {
    if (!draft.prompt.trim() && draft.refImageIds.length === 0) return
    const res = await generateInLayer({
      sessionId: activeSessionId,
      prompt: draft.prompt,
      rootPrompt: draft.rootPrompt || draft.prompt,
      refImageIds: draft.refImageIds,
      markupAssetId: draft.markupAssetId,
    })
    if (res.ok && res.layerId) {
      patchDraft(activeSessionId, {
        prompt: '',
        refImageIds: [],
        markupAssetId: null,
        sourceLayerIndex: null,
        sourcePrompt: undefined,
        rootPrompt: undefined,
      })
      onCreatedLayer?.(layerIdOrScroll(res.layerId))
    }
  }

  const layerIdOrScroll = (id: string) => id

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragKind('none')
    onFocusDraft()

    const draggedLayer = readDragLayer(e.dataTransfer)
    if (draggedLayer) {
      patchDraft(activeSessionId, {
        prompt: draggedLayer.prompt,
        refImageIds: [...draggedLayer.refImageIds],
        markupAssetId: draggedLayer.markupAssetId,
        sourceLayerIndex: draggedLayer.index,
        sourcePrompt: draggedLayer.prompt,
        rootPrompt: draggedLayer.rootPrompt || draggedLayer.prompt,
      })
      const num = String(draggedLayer.index).padStart(2, '0')
      showToast(t(`已从 #${num} 复制到新层`, `Copied #${num} into new layer`), 'success')
      requestAnimationFrame(() => textareaRef.current?.focus())
      return
    }

    const payload = readDragAsset(e.dataTransfer)
    if (payload?.assetId) {
      const resolved = await resolveAssetForSession(payload.assetId, activeSessionId)
      if (resolved) await addRefToDraft(activeSessionId, resolved.asset.id)
      return
    }

    const comparePayload = readDragCompare(e.dataTransfer)
    if (comparePayload?.assetId) {
      const resolved = await resolveAssetForSession(comparePayload.assetId, activeSessionId)
      if (resolved) await addRefToDraft(activeSessionId, resolved.asset.id)
      return
    }

    const files = extractImageFilesFromTransfer(e.dataTransfer)
    if (files.length) {
      const uploaded = await uploadMaterialFiles(files, activeSessionId)
      for (const u of uploaded) {
        await addRefToDraft(activeSessionId, u.id)
      }
    }
  }

  void modelParamsByTarget
  const allowsPromptlessTask =
    draft.refImageIds.length > 0 &&
    selectedTargets.length > 0 &&
    selectedTargets.every((t) => supportsPromptlessTask(t.model, getEffectiveModelParams(t)))

  const canSubmit =
    selectedTargets.length === 0
      ? !!(draft.prompt.trim() || draft.refImageIds.length > 0)
      : !!(draft.prompt.trim() || allowsPromptlessTask)

  return (
    <section
      data-draft-dropzone="true"
      onClick={onFocusDraft}
      onDragOver={(e) => {
        if (hasLayerDrag(e.dataTransfer)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDragKind('layer')
        } else if (
          hasStudioDrag(e.dataTransfer) ||
          hasCompareDrag(e.dataTransfer) ||
          e.dataTransfer.types.includes('Files')
        ) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setDragKind('asset')
        }
      }}
      onDragLeave={() => setDragKind('none')}
      onDrop={(e) => void handleDrop(e)}
      className={`rounded-3xl bg-[var(--surface-card)] p-5 sm:p-6 shadow-[var(--shadow-card)] border transition ${
        dragKind === 'layer'
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40'
          : dragKind === 'asset' || pointerDragOver
            ? 'border-[var(--accent)]'
            : isFocused
              ? 'border-[var(--border-strong)]'
              : 'border-[var(--border)]'
      }`}
    >
      {dragKind === 'layer' && (
        <div className="pointer-events-none mb-3 flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs font-medium text-[var(--accent)]">
          <CopyPlus className="h-4 w-4" />
          {t('松手将上一层复制到此新层', 'Drop to copy layer into this new layer')}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-mono text-[11px] font-semibold tracking-wider text-[var(--fg-subtle)] tabular-nums">
            #{String(nextLayerIndex).padStart(2, '0')}
          </span>
          <span className="font-medium text-[var(--fg)]">{t('新的一层', 'New Layer')}</span>
          {draft.sourceLayerIndex != null && (
            <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10px] text-[var(--fg-muted)]">
              {t(
                `承接自 #${String(draft.sourceLayerIndex).padStart(2, '0')}`,
                `From #${String(draft.sourceLayerIndex).padStart(2, '0')}`,
              )}
            </span>
          )}
          {promptChangedFromSource && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
              {t('提示词已修改', 'Prompt modified')}
            </span>
          )}
        </div>

        <span className="text-[11px] text-[var(--fg-subtle)]">
          {selectedTargets.length === 0
            ? t('当前未选模型 · 将保存为空层草稿', 'No model selected · Saves as empty draft layer')
            : `${t('并排出图', 'Side-by-side')} · ${selectedTargets
                .map((tgt) => {
                  const shortName = resolveTargetDisplayName(modelAliases, tgt)
                  if (providers.length <= 1) return shortName
                  const pName = providers.find((p) => p.id === tgt.providerId)?.name
                  return pName ? `${pName}:${shortName}` : shortName
                })
                .join(' / ')}`}
        </span>
      </div>

      <div className="rounded-2xl bg-[var(--surface-note)] px-4 py-3.5 transition focus-within:ring-1 focus-within:ring-[var(--border-strong)]">
        <RefImageStrip
          refImageIds={draft.refImageIds}
          markupAssetId={draft.markupAssetId}
          onReorder={(orderedIds) => {
            onFocusDraft()
            reorderDraftRefs(activeSessionId, orderedIds)
          }}
          onRemove={(refId) => {
            onFocusDraft()
            removeRefFromDraft(activeSessionId, refId)
          }}
          onPreview={onPreview}
          onOpenMarkup={(baseAssetId) =>
            onOpenMarkup(baseAssetId, draft.markupAssetId, (markupId) =>
              patchDraft(activeSessionId, { markupAssetId: markupId }),
            )
          }
          brushTitle={t('涂抹标注首图', 'Paint mask / markup on first image')}
          removeTitle={t('移除参考图', 'Remove reference image')}
        />

        <AutoExpandPromptTextarea
          textareaRef={textareaRef}
          value={draft.prompt}
          onChange={(e) => patchDraft(activeSessionId, { prompt: e.target.value })}
          onFocus={onFocusDraft}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              void handleSubmit()
            }
          }}
          collapsedLines={3}
          placeholder={t(
            '写下你的画面构想…（可把上方任意层拖到这里继续迭代，或粘贴/点选下方参考图，Ctrl+Enter 生成）',
            'Describe your image… (Drag any layer here to iterate, paste/pick reference images below, Ctrl+Enter to generate)',
          )}
          className="w-full resize-none border-none bg-transparent p-0 text-[14px] leading-relaxed text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-subtle)]">
            {promptChangedFromSource && draft.sourcePrompt != null ? (
              <button
                type="button"
                onClick={() => patchDraft(activeSessionId, { prompt: draft.sourcePrompt })}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2 py-0.5 font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] shadow-2xs cursor-pointer"
              >
                <Undo2 className="h-3 w-3" />
                {t('返回原层提示词', 'Revert to source prompt')}
              </button>
            ) : (
              <span>
                {t(
                  '把上层拖下来可承接迭代 · Ctrl+V 直接粘贴参考图',
                  'Drag an upper layer down to branch · Ctrl+V to paste reference images',
                )}
              </span>
            )}
            {hasDistinctRoot && draft.rootPrompt && (
              <button
                type="button"
                onClick={() => patchDraft(activeSessionId, { prompt: draft.rootPrompt })}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-card)] px-2 py-0.5 text-[var(--fg-muted)] hover:text-[var(--fg)] shadow-2xs cursor-pointer"
              >
                <History className="h-3 w-3" />
                {t('返回最初 Layer 提示词', 'Revert to root prompt')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {providers.length === 0 && (
              <button
                type="button"
                onClick={onOpenProviders}
                className="rounded-xl bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                {t('配置接口通道', 'Configure API')}
              </button>
            )}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-1.5 text-xs font-medium text-[var(--primary-fg)] transition hover:opacity-90 active:scale-[0.99] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {selectedTargets.length === 0
                ? t('开始生成 (空)', 'Create Draft (Empty)')
                : isEn
                  ? `Generate · ${selectedTargets.length} ${selectedTargets.length === 1 ? 'model' : 'models'}`
                  : `开始生成 · ${selectedTargets.length} 模型`}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
