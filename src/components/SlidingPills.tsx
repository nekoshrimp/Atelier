import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface SlidingPillOption<T extends string = string> {
  value: T
  label: ReactNode
  title?: string
  disabled?: boolean
}

interface SlidingPillsProps<T extends string = string> {
  options: readonly SlidingPillOption<T>[]
  value: T
  onChange: (next: T) => void
  /**
   * - `chips`: 独立参数档位块（支持多行换行，高亮滑块为 `--primary` 亮白/深墨实心块，肉眼可见滑过每个档位）
   * - `track`: 一体式分段轨道（用于顶部筛选 / 对比模式切换）
   */
  variant?: 'chips' | 'track'
  size?: 'sm' | 'md'
  uppercase?: boolean
  tabularNums?: boolean
  /** 为 false 时切换选项瞬时落位不播放滑行过渡（例如抽屉刚从闭合态推开的当帧） */
  animateChanges?: boolean
  className?: string
}

interface PillRect {
  x: number
  y: number
  w: number
  h: number
  visible: boolean
  animate: boolean
}

const INITIAL_RECT: PillRect = {
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  visible: false,
  animate: false,
}

/**
 * 状态 0ms 瞬时提交 + 前端显式丝滑滑行反馈胶囊组：
 * - 点击瞬间立即触发 `onChange` 写入真实状态（即使立刻关掉抽屉也不会丢失选择）；
 * - 视觉上保留完整、清晰的滑块横移轨迹（290ms 平滑滑过中间项）。
 * - 内部 <button> 保持 static 定位（不创建独立层叠上下文），
 *   使得底层按钮卡片 (z-0) → 亮色滑动块 (z-10) → 差值混色文字 (z-20) 三层精确叠放，
 *   滑块扫过文字边缘时实时反色，不会出现黑字叠黑底的闪烁盲区。
 */
export function SlidingPills<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'chips',
  size = 'md',
  uppercase = false,
  tabularNums = false,
  animateChanges = true,
  className = '',
}: SlidingPillsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const valueRef = useRef<string>(value)
  valueRef.current = value

  const prevValueRef = useRef<string>(value)
  const hasInitialMeasuredRef = useRef(false)
  const lastContainerSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 })
  const [rect, setRect] = useState<PillRect>(INITIAL_RECT)

  const syncRect = useCallback((requestAnimate: boolean) => {
    const btn = btnRefs.current.get(valueRef.current)
    if (!btn) {
      setRect((prev) => (prev.visible ? { ...prev, visible: false, animate: false } : prev))
      return
    }
    const w = btn.offsetWidth
    const h = btn.offsetHeight
    if (w === 0 || h === 0) return
    const x = btn.offsetLeft
    const y = btn.offsetTop

    const canAnimate = requestAnimate && hasInitialMeasuredRef.current
    hasInitialMeasuredRef.current = true

    setRect((prev) => {
      if (
        prev.visible &&
        prev.x === x &&
        prev.y === y &&
        prev.w === w &&
        prev.h === h
      ) {
        return prev
      }
      return {
        x,
        y,
        w,
        h,
        visible: true,
        animate: canAnimate && prev.visible,
      }
    })
  }, [])

  useLayoutEffect(() => {
    const valueChanged = prevValueRef.current !== value
    prevValueRef.current = value
    syncRect(valueChanged && animateChanges)
  }, [value, options, animateChanges, syncRect])

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    lastContainerSizeRef.current = { w: el.clientWidth, h: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w === lastContainerSizeRef.current.w && h === lastContainerSizeRef.current.h) {
        return
      }
      lastContainerSizeRef.current = { w, h }
      syncRect(false)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [syncRect])

  const isTrack = variant === 'track'

  const containerClasses = isTrack
    ? `relative isolate inline-flex items-center gap-0.5 rounded-lg bg-[var(--surface-note)] p-0.5 ${className}`
    : `relative isolate flex flex-wrap gap-1 ${className}`

  const indicatorClasses = isTrack
    ? 'pointer-events-none absolute top-0 left-0 z-10 rounded-md bg-[var(--primary)] shadow-2xs'
    : 'pointer-events-none absolute top-0 left-0 z-10 rounded-lg bg-[var(--primary)] shadow-xs'

  const buttonPadding = isTrack
    ? size === 'sm'
      ? 'px-1.5 py-1 rounded-md'
      : 'px-2 py-0.5 rounded-md'
    : size === 'sm'
      ? 'px-2 py-0.5 rounded-lg'
      : 'px-2.5 py-1 rounded-lg'

  return (
    <div ref={containerRef} className={containerClasses}>
      <span
        aria-hidden="true"
        className={indicatorClasses}
        style={{
          width: `${rect.w}px`,
          height: `${rect.h}px`,
          opacity: rect.visible ? 1 : 0,
          transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
          transition: rect.animate
            ? 'transform 290ms cubic-bezier(0.32, 0.72, 0, 1), width 290ms cubic-bezier(0.32, 0.72, 0, 1), height 290ms cubic-bezier(0.32, 0.72, 0, 1), opacity 140ms ease'
            : 'opacity 140ms ease',
          willChange: 'transform, width, height',
        }}
      />

      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value || '__empty__'}
            ref={(node) => {
              if (node) btnRefs.current.set(opt.value, node)
              else btnRefs.current.delete(opt.value)
            }}
            type="button"
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => {
              if (!opt.disabled) {
                onChange(opt.value)
              }
            }}
            className={`group/pill ${buttonPadding} text-[11px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isTrack
                ? 'bg-transparent'
                : 'bg-[var(--surface-card)] hover:bg-[var(--surface-2)]/80'
            } ${uppercase ? 'uppercase' : ''} ${tabularNums ? 'tabular-nums' : ''}`}
          >
            <span
              className={`relative z-20 inline-flex items-center gap-1 mix-blend-difference transition-colors duration-200 ${
                active
                  ? 'text-white font-medium'
                  : 'text-[#a3a3ad] group-hover/pill:text-[#d8d8df]'
              }`}
            >
              {opt.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}
