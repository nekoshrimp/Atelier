import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'

interface SmoothWidthProps {
  /** 仅当该 key 变化时触发水平像素宽度平滑伸缩（首次挂载不播放动画） */
  watchKey: string
  /** 拖拽等场景下临时禁用伸缩，避免干扰跟手位移 */
  disabled?: boolean
  durationMs?: number
  className?: string
  children: ReactNode
}

/**
 * 水平宽度平滑伸缩容器（左右伸缩动效）：
 * - 切渠道（如 openrouter ↔ kouri ai ↔ CORS）、切换参数摘要（1K ↔ 16:9 · 2K）或勾选标显隐时，
 *   从当前实时渲染宽度平滑过渡到新内容自然宽度，让自身与右侧相邻胶囊按 1:1 物理间距同步左右滑动；
 * - 连续快速点击时自动从当前中途渲染宽度续接，零跳闪、零内部留白。
 */
export function SmoothWidth({
  watchKey,
  disabled = false,
  durationMs = 240,
  className = '',
  children,
}: SmoothWidthProps) {
  const outerRef = useRef<HTMLSpanElement>(null)
  const innerRef = useRef<HTMLSpanElement>(null)
  const prevWidthRef = useRef<number | null>(null)
  const prevKeyRef = useRef(watchKey)
  const timerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    },
    [],
  )

  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return

    const targetWidth = Math.ceil(inner.getBoundingClientRect().width)
    const keyChanged = prevKeyRef.current !== watchKey
    prevKeyRef.current = watchKey

    if (disabled || prevWidthRef.current === null || !keyChanged) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      outer.style.transition = ''
      outer.style.width = ''
      prevWidthRef.current = targetWidth
      return
    }

    const startWidth = Math.ceil(outer.getBoundingClientRect().width)
    prevWidthRef.current = targetWidth

    if (Math.abs(targetWidth - startWidth) <= 0.5) {
      return
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }

    outer.style.transition = 'none'
    outer.style.width = `${startWidth}px`
    void outer.offsetWidth
    outer.style.transition = `width ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
    outer.style.width = `${targetWidth}px`

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      if (outerRef.current) {
        outerRef.current.style.transition = ''
        outerRef.current.style.width = ''
      }
    }, durationMs + 24)
  }, [watchKey, disabled, durationMs])

  return (
    <span
      ref={outerRef}
      className={`inline-flex items-center overflow-hidden align-middle ${className}`}
    >
      <span ref={innerRef} className="inline-flex items-center whitespace-nowrap">
        {children}
      </span>
    </span>
  )
}
