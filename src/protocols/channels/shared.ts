import { isNanoBanana3 } from '../gptImage'

export const FAL_ENUM_SIZES: Record<string, string> = {
  '1:1': 'square_hd',
  '16:9': 'landscape_16_9',
  '9:16': 'portrait_16_9',
  '4:3': 'landscape_4_3',
  '3:4': 'portrait_4_3',
}

export function isGeminiOrBananaModel(model: string): boolean {
  return isNanoBanana3(model) || /(?:gemini|nano[-_.]?banana|flash-image)/i.test(model)
}

export function isGemini25Model(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  return /gemini[-_.]?2[-_.]5/.test(clean) || clean === 'nano-banana' || clean === 'flash-image-2.5'
}

export function parseWxH(sizeStr?: string | null): { width: number; height: number } | null {
  const m = /^(\d+)[x*](\d+)$/i.exec((sizeStr || '').trim())
  if (!m) return null
  const width = Number(m[1])
  const height = Number(m[2])
  return width > 0 && height > 0 ? { width, height } : null
}

/**
 * 稀疏二维表（行：渠道网关 × 列：模型档案 specId）的单元格特调契约。
 * 优先按 `specId` 精确命中，其次按家族前缀（如 `bfl:`、`volcengine:`）命中，
 * 若未适配或调用方未传 `specId`，再回退到显式 `fallbackList` 的 `matches` 断言。
 */
export interface CellOverride<TState> {
  /** 可选附加条件（用于区分同 specId 下的细分变体，如 qwen-image 3.0 vs 2.0） */
  matches?: (state: TState) => boolean
  apply: (state: TState) => void | Promise<void>
}

export function resolveCellOverride<TState extends { specId?: string | null }>(
  table: Record<string, CellOverride<TState>>,
  fallbackList: CellOverride<TState>[],
  state: TState,
): CellOverride<TState> | null {
  const sid = state.specId
  if (sid) {
    const exact = table[sid]
    if (exact && (!exact.matches || exact.matches(state))) {
      return exact
    }
    const colonIdx = sid.indexOf(':')
    if (colonIdx > 0) {
      const prefixKey = `${sid.slice(0, colonIdx)}:`
      const byFamily = table[prefixKey]
      if (byFamily && (!byFamily.matches || byFamily.matches(state))) {
        return byFamily
      }
    }
    return null
  }
  if (sid === undefined || sid === null) {
    for (const entry of fallbackList) {
      if (entry.matches?.(state)) return entry
    }
  }
  return null
}

/**
 * 按精确 `specId` -> 家族前缀 `prefix:` -> 未传/未适配 fallbackList 依次收集所有命中的特调单元格并执行。
 * 适合单个模型可能同时叠加家族级与单模型级规则的场景（去重执行）。
 */
export async function applyMatchingCellOverrides<TState extends { specId?: string | null }>(
  table: Record<string, CellOverride<TState>>,
  fallbackList: CellOverride<TState>[],
  state: TState,
): Promise<boolean> {
  const executed = new Set<CellOverride<TState>>()
  let matchedAny = false
  const sid = state.specId

  if (sid) {
    const colonIdx = sid.indexOf(':')
    if (colonIdx > 0) {
      const prefixKey = `${sid.slice(0, colonIdx)}:`
      const byFamily = table[prefixKey]
      if (byFamily && !executed.has(byFamily) && (!byFamily.matches || byFamily.matches(state))) {
        executed.add(byFamily)
        matchedAny = true
        await byFamily.apply(state)
      }
    }
    const exact = table[sid]
    if (exact && !executed.has(exact) && (!exact.matches || exact.matches(state))) {
      executed.add(exact)
      matchedAny = true
      await exact.apply(state)
    }
    if (matchedAny) return true
  }

  for (const entry of fallbackList) {
    if (!executed.has(entry) && entry.matches?.(state)) {
      executed.add(entry)
      matchedAny = true
      await entry.apply(state)
    }
  }
  return matchedAny
}
