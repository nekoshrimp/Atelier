export const DND_STUDIO_MIME = 'application/x-image-studio-item'
export const DND_LAYER_MIME = 'application/x-image-studio-layer'
export const DND_COMPARE_MIME = 'application/x-image-studio-compare'

export interface DragAssetPayload {
  assetId: string
  sourceType: 'output' | 'material'
  sessionId: string
  layerId?: string
  generationId?: string
  model?: string
  label: string
  sublabel?: string
}

export interface DragLayerPayload {
  layerId: string
  index: number
  prompt: string
  rootPrompt: string
  refImageIds: string[]
  markupAssetId: string | null
}

export interface DragComparePayload {
  compareItemId: string
  assetId: string
}

export function writeDragAsset(dt: DataTransfer, payload: DragAssetPayload): void {
  dt.effectAllowed = 'copy'
  dt.setData(DND_STUDIO_MIME, JSON.stringify(payload))
  dt.setData('text/plain', payload.assetId)
}

export function readDragAsset(dt: DataTransfer): DragAssetPayload | null {
  try {
    const raw = dt.getData(DND_STUDIO_MIME)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DragAssetPayload
    if (!parsed?.assetId) return null
    return parsed
  } catch {
    return null
  }
}

export function hasStudioDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false
  return Array.from(dt.types || []).includes(DND_STUDIO_MIME)
}

export function writeDragLayer(dt: DataTransfer, payload: DragLayerPayload): void {
  dt.effectAllowed = 'copy'
  dt.setData(DND_LAYER_MIME, JSON.stringify(payload))
  dt.setData('text/plain', payload.prompt)
}

export function readDragLayer(dt: DataTransfer): DragLayerPayload | null {
  try {
    const raw = dt.getData(DND_LAYER_MIME)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DragLayerPayload
    if (!parsed?.layerId) return null
    return parsed
  } catch {
    return null
  }
}

export function hasLayerDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false
  return Array.from(dt.types || []).includes(DND_LAYER_MIME)
}

export function writeDragCompare(dt: DataTransfer, payload: DragComparePayload): void {
  dt.effectAllowed = 'copyMove'
  dt.setData(DND_COMPARE_MIME, JSON.stringify(payload))
  dt.setData('text/plain', payload.compareItemId)
}

export function readDragCompare(dt: DataTransfer): DragComparePayload | null {
  try {
    const raw = dt.getData(DND_COMPARE_MIME)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DragComparePayload
    if (!parsed?.compareItemId) return null
    return parsed
  } catch {
    return null
  }
}

export function hasCompareDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false
  return Array.from(dt.types || []).includes(DND_COMPARE_MIME)
}

export function extractImageFilesFromTransfer(dt: DataTransfer | null): File[] {
  if (!dt?.files?.length) return []
  return Array.from(dt.files).filter((f) => f.type.startsWith('image/'))
}
