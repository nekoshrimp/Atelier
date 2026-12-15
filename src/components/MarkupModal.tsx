import { useEffect, useRef, useState } from 'react'
import { Check, Eraser, Trash2, X } from 'lucide-react'
import { getAssetBlob } from '@/storage/assets'
import { useI18n } from '@/lib/useI18n'

interface MarkupModalProps {
  baseAssetId: string
  existingMarkupId: string | null
  onSave: (blob: Blob) => Promise<void>
  onClose: () => void
}

/**
 * 透明 PNG 标注层绘制器（用于 GPT Image 2.6 markup 参数），输出与原图完全同像素尺寸的透明 PNG，原图绝不重绘压缩。
 */
export function MarkupModal({
  baseAssetId,
  existingMarkupId,
  onSave,
  onClose,
}: MarkupModalProps) {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [bgUrl, setBgUrl] = useState<string | null>(null)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [color, setColor] = useState('#ff3b5c')
  const [brushSize, setBrushSize] = useState(14)
  const [eraser, setEraser] = useState(false)
  const [saving, setSaving] = useState(false)
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    let url: string | null = null
    let alive = true
    void (async () => {
      const blob = await getAssetBlob(baseAssetId)
      if (!blob || !alive) return
      url = URL.createObjectURL(blob)
      const img = new Image()
      img.onload = async () => {
        if (!alive) return
        setBgUrl(url)
        setDims({ w: img.naturalWidth, h: img.naturalHeight })
        if (existingMarkupId) {
          const mBlob = await getAssetBlob(existingMarkupId)
          if (mBlob && canvasRef.current) {
            const mUrl = URL.createObjectURL(mBlob)
            const mImg = new Image()
            mImg.onload = () => {
              canvasRef.current?.getContext('2d')?.drawImage(mImg, 0, 0)
              URL.revokeObjectURL(mUrl)
            }
            mImg.src = mUrl
          }
        }
      }
      img.src = url
    })()
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [baseAssetId, existingMarkupId])

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const strokeTo = (pt: { x: number; y: number }) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const scale = Math.max(1, Math.max(canvas.width, canvas.height) / 900)
    ctx.save()
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over'
    ctx.strokeStyle = color
    ctx.lineWidth = brushSize * scale
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    const prev = lastPtRef.current || pt
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    ctx.restore()
    lastPtRef.current = pt
  }

  const handleClear = () => {
    const canvas = canvasRef.current
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
  }

  const handleSave = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setSaving(true)
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      )
      if (blob) {
        await onSave(blob)
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-pop)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--fg)]">
              {t('参考图局部蒙版与圈选标注', 'Inpaint Mask & Region Markup')}
            </h3>
            <p className="text-[11px] text-[var(--fg-subtle)]">
              {t(
                '原图零压缩；按模型自动转换：GPT Image 1/1.5/2/2.5 转为 Alpha=0 镂空重绘 Mask，2.6 作为透明标注层 Markup（或可切 Mask），Nano Banana 3 转为黑白二值蒙版',
                'Zero compression; auto-converts per model: Alpha=0 inpaint Mask for GPT Image 1/1.5/2/2.5, transparent Markup guide for 2.6, or Binary Mask for Nano Banana 3',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto bg-[var(--ps-canvas)] p-4">
          {bgUrl && dims ? (
            <div className="relative inline-block max-h-[62vh] overflow-hidden rounded-sm bg-[var(--ps-img-bg)] ring-1 ring-[var(--ps-edge)] shadow-sm">
              <img
                src={bgUrl}
                alt={t('参考底图', 'Reference image')}
                draggable={false}
                className="block max-h-[62vh] max-w-full select-none"
              />
              <canvas
                ref={canvasRef}
                width={dims.w}
                height={dims.h}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drawingRef.current = true
                  const pt = getPt(e)
                  lastPtRef.current = pt
                  if (pt) strokeTo(pt)
                }}
                onPointerMove={(e) => {
                  if (!drawingRef.current) return
                  const pt = getPt(e)
                  if (pt) strokeTo(pt)
                }}
                onPointerUp={() => {
                  drawingRef.current = false
                  lastPtRef.current = null
                }}
                className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
              />
            </div>
          ) : (
            <div className="py-12 text-xs text-[var(--fg-subtle)]">
              {t('正在加载参考图…', 'Loading reference image…')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3">
          <div className="flex items-center gap-2">
            {['#ff3b5c', '#f59e0b', '#10b981', '#3b82f6', '#ffffff'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setColor(c)
                  setEraser(false)
                }}
                className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                  !eraser && color === c ? 'border-white scale-110' : 'border-transparent'
                }`}
                style={{ background: c }}
              />
            ))}
            <button
              type="button"
              onClick={() => setEraser((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs cursor-pointer ${
                eraser
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--surface-2)] text-[var(--fg-muted)]'
              }`}
            >
              <Eraser className="h-3.5 w-3.5" />
              {t('橡皮擦', 'Eraser')}
            </button>
            <input
              type="range"
              min={4}
              max={40}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-24 accent-indigo-500"
            />
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-2)] px-2.5 py-1 text-xs text-[var(--fg-muted)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('清空', 'Clear')}
            </button>
          </div>

          <button
            type="button"
            disabled={saving || !dims}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50 cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            {t('保存标注层', 'Save Mask')}
          </button>
        </div>
      </div>
    </div>
  )
}
