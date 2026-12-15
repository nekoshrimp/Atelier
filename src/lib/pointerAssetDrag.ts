import type { DragAssetPayload } from './dnd'

export type ExternalDropTarget =
  | { kind: 'compare'; panelId: string }
  | { kind: 'draft' }
  | { kind: 'layer'; layerId: string }
  | { kind: 'session'; sessionId: string; sidebarId: string }
  | { kind: 'new-session'; sidebarId: string }

export interface PointerAssetDropEvent {
  target: ExternalDropTarget
  payload: DragAssetPayload
}

type HoverListener = (target: ExternalDropTarget | null) => void
type DropListener = (event: PointerAssetDropEvent) => void

let currentHover: ExternalDropTarget | null = null
const hoverListeners = new Set<HoverListener>()
const dropListeners = new Set<DropListener>()

export function sameExternalDropTarget(
  a: ExternalDropTarget | null,
  b: ExternalDropTarget | null,
): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === 'layer' && b.kind === 'layer') return a.layerId === b.layerId
  if (a.kind === 'compare' && b.kind === 'compare') return a.panelId === b.panelId
  if (a.kind === 'session' && b.kind === 'session') {
    return a.sessionId === b.sessionId && a.sidebarId === b.sidebarId
  }
  if (a.kind === 'new-session' && b.kind === 'new-session') {
    return a.sidebarId === b.sidebarId
  }
  return true
}

export function setPointerAssetHover(target: ExternalDropTarget | null): void {
  if (sameExternalDropTarget(currentHover, target)) return
  currentHover = target
  for (const fn of hoverListeners) {
    fn(target)
  }
}

export function subscribePointerAssetHover(fn: HoverListener): () => void {
  hoverListeners.add(fn)
  return () => {
    hoverListeners.delete(fn)
  }
}

export function emitPointerAssetDrop(event: PointerAssetDropEvent): void {
  setPointerAssetHover(null)
  for (const fn of dropListeners) {
    fn(event)
  }
}

export function subscribePointerAssetDrop(fn: DropListener): () => void {
  dropListeners.add(fn)
  return () => {
    dropListeners.delete(fn)
  }
}

/**
 * 探测指针当前所处的外部落点（右侧对比台 / 历史层提示词区 / 新层卡片），
 * 自动跳过 inert 或收起宽度为 0 的隐藏容器。
 */
export function findExternalDropTargetAt(
  clientX: number,
  clientY: number,
): ExternalDropTarget | null {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return null
  }
  const elements = document.elementsFromPoint(clientX, clientY)
  for (const el of elements) {
    if (!(el instanceof HTMLElement)) continue
    if (el.closest('[inert]')) continue

    const compareEl = el.closest('[data-compare-dropzone]') as HTMLElement | null
    if (compareEl && !compareEl.closest('[inert]')) {
      const panelId = compareEl.getAttribute('data-compare-dropzone')
      const r = compareEl.getBoundingClientRect()
      if (panelId && r.width > 12 && r.height > 12) return { kind: 'compare', panelId }
    }

    const newSessionEl = el.closest('[data-new-session-dropzone="true"]') as HTMLElement | null
    if (newSessionEl && !newSessionEl.closest('[inert]')) {
      const sidebarId = newSessionEl.getAttribute('data-session-sidebar-id') || ''
      const r = newSessionEl.getBoundingClientRect()
      if (r.width > 12 && r.height > 12) {
        return { kind: 'new-session', sidebarId }
      }
    }

    const sessionEl = el.closest('[data-session-dropzone]') as HTMLElement | null
    if (sessionEl && !sessionEl.closest('[inert]')) {
      const sessionId = sessionEl.getAttribute('data-session-dropzone')
      const sidebarId = sessionEl.getAttribute('data-session-sidebar-id') || ''
      const r = sessionEl.getBoundingClientRect()
      if (sessionId && r.width > 12 && r.height > 12) {
        return { kind: 'session', sessionId, sidebarId }
      }
    }

    const layerEl = el.closest('[data-layer-dropzone]') as HTMLElement | null
    if (layerEl && !layerEl.closest('[inert]')) {
      const layerId = layerEl.getAttribute('data-layer-dropzone')
      if (layerId) return { kind: 'layer', layerId }
    }

    const draftEl = el.closest('[data-draft-dropzone="true"]') as HTMLElement | null
    if (draftEl && !draftEl.closest('[inert]')) {
      return { kind: 'draft' }
    }
  }
  return null
}
