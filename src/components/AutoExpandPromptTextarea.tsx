import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  type TextareaHTMLAttributes,
} from 'react'

interface AutoExpandPromptTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows' | 'value'> {
  value: string
  /** 收起态展示行数（默认 2 行；点击聚焦自动丝滑展开，点外面自动收起） */
  collapsedLines?: number
  /** 展开态最大高度上限（同时受视口 55vh 保护，超出后才出现内部滚动条） */
  maxExpandedHeight?: number
  textareaRef?: RefObject<HTMLTextAreaElement | null>
}

/**
 * 点开自动展开、点外面自动收起的丝滑提示词输入框：
 * - 用同宽隐形排版镜像实时测量全量文本高度，绝不触发 `height: auto` 抖动，也不会打断点击拖选文字；
 * - 收起态固定为清爽紧凑高度（超出时底部柔和渐隐、无多余滚动条）；
 * - 展开/收起切换播放 220ms 阻尼动画，打字换行期间 0ms 即时跟手不拖沓；
 * - 点外部触发收起时会等待本次 `pointerup` 完成再收起，杜绝按钮/图片在松手前上移导致误点落空。
 */
export function AutoExpandPromptTextarea({
  value,
  collapsedLines = 2,
  maxExpandedHeight = 480,
  textareaRef,
  className = '',
  placeholder,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  style,
  ...rest
}: AutoExpandPromptTextareaProps) {
  const localRef = useRef<HTMLTextAreaElement | null>(null)
  const mirrorRef = useRef<HTMLDivElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [transitionReady, setTransitionReady] = useState(false)
  const [suppressTransition, setSuppressTransition] = useState(false)
  const measureRef = useRef<() => void>(() => {})
  const lastMirrorWidthRef = useRef<number>(0)
  const outsidePointerPendingRef = useRef(false)
  const collapseTimerRef = useRef<number | null>(null)
  const typingRestoreRafRef = useRef<number | null>(null)

  const [metrics, setMetrics] = useState<{
    collapsedHeight: number
    contentHeight: number
    effectiveMax: number
  }>(() => ({
    collapsedHeight: collapsedLines * 22,
    contentHeight: collapsedLines * 22,
    effectiveMax: maxExpandedHeight,
  }))

  const setMergedRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      localRef.current = node
      if (textareaRef) {
        textareaRef.current = node
      }
    },
    [textareaRef],
  )

  const measure = useCallback(() => {
    const ta = localRef.current
    const mirror = mirrorRef.current
    if (!ta || !mirror) return

    const cs = window.getComputedStyle(ta)
    const parsedLineHeight = parseFloat(cs.lineHeight)
    const parsedFontSize = parseFloat(cs.fontSize) || 14
    const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : parsedFontSize * 1.625
    const collapsedHeight = Math.max(24, Math.ceil(lineHeight * collapsedLines))

    const viewportCap = Math.max(220, Math.round(window.innerHeight * 0.55))
    const effectiveMax = Math.min(maxExpandedHeight, viewportCap)
    const rawContentHeight = value ? Math.ceil(mirror.scrollHeight) + 2 : collapsedHeight
    const contentHeight = Math.max(collapsedHeight, rawContentHeight)

    setMetrics((prev) => {
      if (
        prev.collapsedHeight === collapsedHeight &&
        prev.contentHeight === contentHeight &&
        prev.effectiveMax === effectiveMax
      ) {
        return prev
      }
      return { collapsedHeight, contentHeight, effectiveMax }
    })
  }, [collapsedLines, maxExpandedHeight, value])

  measureRef.current = measure

  // 首帧测量落位后再永久打开 height 过渡，保证无论第几次点击展开/收起都自带完整丝滑动效
  useEffect(() => {
    const id = requestAnimationFrame(() => setTransitionReady(true))
    return () => cancelAnimationFrame(id)
  }, [])

  useLayoutEffect(() => {
    measure()
    if (!expanded && localRef.current) {
      localRef.current.scrollTop = 0
    }
  }, [expanded, value, measure])

  useLayoutEffect(() => {
    const mirror = mirrorRef.current
    if (!mirror || typeof ResizeObserver === 'undefined') return
    lastMirrorWidthRef.current = mirror.clientWidth
    const ro = new ResizeObserver(() => {
      const nextWidth = mirror.clientWidth
      if (nextWidth === lastMirrorWidthRef.current) return
      lastMirrorWidthRef.current = nextWidth
      measureRef.current()
    })
    ro.observe(mirror)
    const onResize = () => {
      measureRef.current()
    }
    window.addEventListener('resize', onResize)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const scheduleCollapse = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current)
    }
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null
      const el = localRef.current
      if (el && document.activeElement === el) {
        el.blur()
      }
      setSuppressTransition(false)
      setExpanded(false)
    }, 0)
  }, [])

  useEffect(
    () => () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current)
        collapseTimerRef.current = null
      }
      if (typingRestoreRafRef.current !== null) {
        cancelAnimationFrame(typingRestoreRafRef.current)
        typingRestoreRafRef.current = null
      }
    },
    [],
  )

  // 展开态下点任意外部区域即自动收起；延迟到 pointerup 下一拍执行，避免下方按钮/图片在松手前上移导致点击落空
  useEffect(() => {
    if (!expanded) {
      outsidePointerPendingRef.current = false
      return
    }
    const onPointerDown = (e: PointerEvent) => {
      const el = localRef.current
      if (!el) return
      if (el.contains(e.target as Node)) {
        outsidePointerPendingRef.current = false
        return
      }
      outsidePointerPendingRef.current = true
    }
    const onPointerEnd = () => {
      if (!outsidePointerPendingRef.current) return
      outsidePointerPendingRef.current = false
      scheduleCollapse()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerEnd, true)
    window.addEventListener('pointercancel', onPointerEnd, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerEnd, true)
      window.removeEventListener('pointercancel', onPointerEnd, true)
    }
  }, [expanded, scheduleCollapse])

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    // 仅在打字换行的当帧临时关闭高度过渡，下一帧立刻恢复，绝不误伤后续收起/展开动效
    setSuppressTransition(true)
    if (typingRestoreRafRef.current !== null) {
      cancelAnimationFrame(typingRestoreRafRef.current)
    }
    typingRestoreRafRef.current = requestAnimationFrame(() => {
      typingRestoreRafRef.current = null
      setSuppressTransition(false)
    })
    onChange?.(e)
  }

  const handleFocus = (e: FocusEvent<HTMLTextAreaElement>) => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current)
      collapseTimerRef.current = null
    }
    outsidePointerPendingRef.current = false
    setSuppressTransition(false)
    setExpanded(true)
    onFocus?.(e)
  }

  const handleBlur = (e: FocusEvent<HTMLTextAreaElement>) => {
    if (outsidePointerPendingRef.current) {
      // 由本次外部点击的 pointerup 下一拍统一收起，避免下方按钮/图片提前上移错位
      onBlur?.(e)
      return
    }
    setSuppressTransition(false)
    setExpanded(false)
    onBlur?.(e)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      outsidePointerPendingRef.current = false
      setSuppressTransition(false)
      setExpanded(false)
      e.currentTarget.blur()
      return
    }
    onKeyDown?.(e)
  }

  const expandedHeight = Math.max(
    metrics.collapsedHeight,
    Math.min(metrics.effectiveMax, metrics.contentHeight),
  )
  const isOverflowing = Boolean(value) && metrics.contentHeight > metrics.collapsedHeight + 2
  const needsExpandedScroll = expanded && metrics.contentHeight > metrics.effectiveMax
  const targetHeight = expanded ? expandedHeight : metrics.collapsedHeight
  const mirrorText = value ? (value.endsWith('\n') ? `${value} ` : value) : ' '

  return (
    <div className="relative w-full">
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className={`pointer-events-none invisible absolute inset-x-0 top-0 -z-10 whitespace-pre-wrap break-words overflow-hidden ${className}`}
      >
        {mirrorText}
      </div>

      <textarea
        {...rest}
        ref={setMergedRef}
        value={value}
        placeholder={placeholder}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        style={{
          ...style,
          height: `${targetHeight}px`,
          transition:
            transitionReady && !suppressTransition
              ? expanded
                ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'height 185ms cubic-bezier(0.32, 0.72, 0, 1)'
              : 'none',
          ...(!expanded && isOverflowing
            ? {
                maskImage: 'linear-gradient(to bottom, #000 66%, rgba(0, 0, 0, 0.16) 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, #000 66%, rgba(0, 0, 0, 0.16) 100%)',
              }
            : {}),
        }}
        className={`block ${needsExpandedScroll ? 'overflow-y-auto' : 'overflow-hidden'} ${className}`}
      />
    </div>
  )
}
