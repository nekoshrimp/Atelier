import { readImageDimensions } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'

const MAX_MARKUP_PIXELS = 16_777_216

/**
 * 将画室涂抹的透明 PNG 标注层转换为 Nano Banana 3 / FLUX / Recraft / DashScope 硬蒙版精修所需的黑白二值 PNG：
 * - 涂抹区域（alpha > 12）输出纯白 `#FFFFFF`（允许重绘区）
 * - 未涂抹区域输出纯黑 `#000000`（像素级锁定保护区）
 * 在无 DOM 的测试环境下直接原样返回。
 */
export async function overlayToBinaryMaskBlob(overlayBlob: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return overlayBlob
  }
  const url = URL.createObjectURL(overlayBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!(w > 0 && h > 0)) return overlayBlob
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return overlayBlob
    ctx.drawImage(img, 0, 0)
    const imgData = ctx.getImageData(0, 0, w, h)
    const d = imgData.data
    let paintedCount = 0
    for (let i = 0; i < d.length; i += 4) {
      const isPainted = d[i + 3] > 12
      if (isPainted) paintedCount += 1
      const painted = isPainted ? 255 : 0
      d[i] = painted
      d[i + 1] = painted
      d[i + 2] = painted
      d[i + 3] = 255
    }
    if (paintedCount === 0) {
      throw new Error(
        tr(
          '蒙版涂抹层没有任何有效绘制像素（全黑蒙版会被服务端拒绝），请先在画布上涂抹待重绘区域',
          'Mask overlay has no painted pixels (all-black masks are rejected). Paint the area to edit first.',
        ),
      )
    }
    ctx.putImageData(imgData, 0, 0)
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    )
    return out || overlayBlob
  } catch (err) {
    if (err instanceof Error && /蒙版涂抹层|Mask overlay/.test(err.message)) throw err
    return overlayBlob
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * 反相二值蒙版（涂抹区为纯黑 `#000000` 待重绘，未涂抹区为纯白 `#FFFFFF` 保护），
 * 专用于 Replicate Ideogram V3（其官方规范与 FLUX/Gemini 相反：黑改白保）。
 */
export async function overlayToInvertedBinaryMaskBlob(overlayBlob: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return overlayBlob
  }
  const url = URL.createObjectURL(overlayBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!(w > 0 && h > 0)) return overlayBlob
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return overlayBlob
    ctx.drawImage(img, 0, 0)
    const imgData = ctx.getImageData(0, 0, w, h)
    const d = imgData.data
    for (let i = 0; i < d.length; i += 4) {
      const val = d[i + 3] > 12 ? 0 : 255
      d[i] = val
      d[i + 1] = val
      d[i + 2] = val
      d[i + 3] = 255
    }
    ctx.putImageData(imgData, 0, 0)
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    )
    return out || overlayBlob
  } catch {
    return overlayBlob
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * 将画室涂抹的透明 PNG 标注层转换为 OpenAI 标准局部重绘 `mask` PNG（供 GPT Image 1/1.5/2/2.5/2.6、DALL·E 2、DeepInfra 等使用）：
 * - 用户涂抹区域（alpha > 12）输出完全透明 `alpha = 0`（允许模型重绘区）
 * - 未涂抹区域输出完全不透明 `alpha = 255`（像素保护锁定区）
 * 在无 DOM 的测试环境下直接原样返回。
 */
export async function overlayToOpenAiAlphaMaskBlob(overlayBlob: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return overlayBlob
  }
  const url = URL.createObjectURL(overlayBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!(w > 0 && h > 0)) return overlayBlob
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return overlayBlob
    ctx.drawImage(img, 0, 0)
    const imgData = ctx.getImageData(0, 0, w, h)
    const d = imgData.data
    for (let i = 0; i < d.length; i += 4) {
      const painted = d[i + 3] > 12
      d[i] = 0
      d[i + 1] = 0
      d[i + 2] = 0
      d[i + 3] = painted ? 0 : 255
    }
    ctx.putImageData(imgData, 0, 0)
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    )
    return out || overlayBlob
  } catch {
    return overlayBlob
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * OpenAI Images API R3：传统 `mask` 必须与首张待编辑原图同格式、同尺寸且含 Alpha 通道。
 * 当首张原图为 JPEG 等无 Alpha 格式而用户附带传统 `mask.png` 时，自动在浏览器端将首图无损转为 PNG。
 * 在无 DOM 的测试环境下原样返回。
 */
export async function convertBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return blob
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    })
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!(w > 0 && h > 0)) return blob
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return blob
    ctx.drawImage(img, 0, 0)
    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    )
    return out || blob
  } catch {
    return blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function validateMarkupOverlay(
  baseBlob: Blob,
  markupBlob: Blob,
): Promise<{ ok: boolean; reason?: string }> {
  if (markupBlob.type !== 'image/png' || markupBlob.size > 50 * 1024 * 1024) {
    return {
      ok: false,
      reason: tr(
        '标注层必须是不超过 50MB 的透明 PNG',
        'Mask/markup overlay must be a PNG under 50MB',
      ),
    }
  }
  const [baseDims, overlayDims] = await Promise.all([
    readImageDimensions(baseBlob),
    readImageDimensions(markupBlob),
  ])
  if (!baseDims || !overlayDims) {
    return {
      ok: false,
      reason: tr(
        '无法读取参考图或标注层尺寸',
        'Unable to read reference image or mask dimensions',
      ),
    }
  }
  if (baseDims.width !== overlayDims.width || baseDims.height !== overlayDims.height) {
    return {
      ok: false,
      reason: tr(
        '标注层与首张参考图尺寸不一致',
        'Mask/markup dimensions do not match the first reference image',
      ),
    }
  }
  if (baseDims.width * baseDims.height > MAX_MARKUP_PIXELS) {
    return {
      ok: false,
      reason: tr(
        '参考图总像素超过标注上限（1677 万像素）',
        'Reference image exceeds max mask resolution (16.77 MP)',
      ),
    }
  }
  return { ok: true }
}
