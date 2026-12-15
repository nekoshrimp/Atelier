import { useEffect, useRef, useState } from 'react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { formatAutoModelShortName, resolveModelDisplayName } from '@/lib/modelNames'
import { modelTargetKey } from '@/types/studio'

interface ModelAliasInputProps {
  providerId: string
  model: string
  className?: string
  widthClassName?: string
}

/**
 * 原生级自由光标与拖选的模型简称输入框：
 * - `onFocus` / `onMouseDown` 期间零 `setState` 重渲染，保证鼠标按住拖动框选任意一段文字（如只框选 `Image` 或 `5.0`）100% 原生顺滑；
 * - 外层严禁使用 `<label>` 包裹（规避 Chromium `<label>` 在 `mouseup` 时强制折叠选区的原生行为）；
 * - 去掉整条下划线，改为独立微凹小输入框，选中块高亮清晰；
 * - 回车或失焦时提交保存（若删空或与默认简称一致则自动恢复默认提炼简称）。
 */
export function ModelAliasInput({
  providerId,
  model,
  className = '',
  widthClassName = 'w-34',
}: ModelAliasInputProps) {
  const targetKey = modelTargetKey({ providerId, model })
  const modelAliases = useStudioStore((s) => s.modelAliases)
  const setModelAlias = useStudioStore((s) => s.setModelAlias)
  const { t } = useI18n()

  const autoShort = formatAutoModelShortName(model)
  const effectiveDisplay = resolveModelDisplayName(modelAliases, model, providerId)

  const [draft, setDraft] = useState(effectiveDisplay)
  const focusedRef = useRef(false)
  const preFocusValueRef = useRef(effectiveDisplay)
  const composingRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(effectiveDisplay)
    }
  }, [effectiveDisplay, targetKey])

  const commit = (raw: string) => {
    const clean = raw.trim()
    if (!clean || clean === autoShort) {
      setModelAlias({ providerId, model }, '')
      setDraft(autoShort)
    } else {
      setModelAlias({ providerId, model }, clean)
      setDraft(clean)
    }
  }

  return (
    <input
      ref={inputRef}
      type="text"
      spellCheck={false}
      value={draft}
      placeholder={autoShort}
      title={t(
        `可直接按住鼠标拖动框选任意一段文字修改（清空后回车/失焦恢复默认「${autoShort}」，原始 ID：${model}）`,
        `Drag to select & edit any part (clear & press Enter/blur to reset to "${autoShort}"; raw ID: ${model})`,
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDragStart={(e) => e.preventDefault()}
      onFocus={() => {
        // 注意：聚焦瞬间不调用任何 setState，防止打断鼠标按下后紧接着的拖动框选选区手势
        focusedRef.current = true
        preFocusValueRef.current = draft
      }}
      onCompositionStart={() => {
        composingRef.current = true
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false
        setDraft(e.currentTarget.value)
      }}
      onChange={(e) => {
        setDraft(e.target.value)
      }}
      onBlur={() => {
        composingRef.current = false
        focusedRef.current = false
        commit(draft)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !composingRef.current) {
          e.preventDefault()
          commit(draft)
          inputRef.current?.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          const prev = preFocusValueRef.current
          setDraft(prev)
          focusedRef.current = false
          inputRef.current?.blur()
        }
      }}
      className={`select-text cursor-text rounded-md bg-[var(--bg)] px-2 py-0.5 text-xs font-medium text-[var(--fg)] placeholder:text-[var(--fg-subtle)]/55 outline-none ring-1 ring-[var(--border)] transition-shadow hover:ring-[var(--border-strong)] focus:ring-[var(--primary)] ${widthClassName} ${className}`}
    />
  )
}
