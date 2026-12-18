import { resolveModelDisplayName } from '@/lib/modelNames'
import { sanitizeModelParamsPatch, type ModelParamSchema } from '@/protocols'
import {
  modelTargetKey,
  type GenerationParams,
  type ModelTarget,
  type ProviderConfig,
} from '@/types/studio'

export interface ModelChoiceItem {
  providerId: string
  providerName: string
  model: string
  displayName: string
  key: string
}

export interface ModelGroupItem {
  /** 稳定渲染键：跨渠道同名聚合为规范化名称键，同渠道内重名时保持各自独立 */
  groupKey: string
  displayName: string
  /** 当前展示并激活的通道项 */
  activeChoice: ModelChoiceItem
  /** 该同名模型下的所有跨通道候选项（不同 providerId） */
  choices: ModelChoiceItem[]
  /** 该组下所有已勾选参与出图的通道项 */
  checkedChoices: ModelChoiceItem[]
}

/**
 * 按模型展示名规范化为「同名模型键」：
 * - 两个模型即便原始 ID 完全不同（如 `openai/gpt-image-2.6-sunburst` vs `gpt-image-2.6-sunburst`、
 *   `black-forest-labs/flux.2-pro` vs `flux-2-pro`、`bytedance-seed/seedream-5-0-pro` vs `bytedance/seedream-5-pro`、
 *   或用户通过简称命名为同一名字），只要命名一致即判定为同一个模型。
 */
export function normalizeModelGroupName(displayName: string): string {
  return String(displayName || '')
    .trim()
    .toLowerCase()
    .replace(/[·•\-_/]+/g, ' ')
    .replace(/([a-z])\.(\d)/g, '$1 $2')
    .replace(/(^|[^.\d])(\d+)\.0(?=$|[^.\d])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 判断两个不同渠道（或不同原始 ID）的模型是否按命名属于同一个模型。
 */
export function isSameModelByName(
  targetA: ModelTarget,
  targetB: ModelTarget,
  modelAliases: Record<string, string>,
): boolean {
  const nameA = normalizeModelGroupName(
    resolveModelDisplayName(modelAliases, targetA.model, targetA.providerId),
  )
  const nameB = normalizeModelGroupName(
    resolveModelDisplayName(modelAliases, targetB.model, targetB.providerId),
  )
  return Boolean(nameA && nameB && nameA === nameB)
}

/**
 * 查找其他渠道中与目标模型「同名」的所有模型目标（严格按展示命名匹配，无视原始 ID 差异）。
 */
export function findSameNameSiblingTargets(
  target: ModelTarget,
  providers: ProviderConfig[],
  modelAliases: Record<string, string>,
): ModelTarget[] {
  const targetNorm = normalizeModelGroupName(
    resolveModelDisplayName(modelAliases, target.model, target.providerId),
  )
  if (!targetNorm) return []
  const siblings: ModelTarget[] = []
  for (const p of providers) {
    if (p.id === target.providerId) continue
    for (const m of p.models) {
      const candNorm = normalizeModelGroupName(resolveModelDisplayName(modelAliases, m, p.id))
      if (candNorm === targetNorm) {
        siblings.push({ providerId: p.id, model: m })
      }
    }
  }
  return siblings
}

function matchAllowedString(
  raw: unknown,
  allowed: readonly string[],
  allowFormatAlias = false,
): string | undefined {
  if (typeof raw !== 'string') return undefined
  if (allowed.includes(raw)) return raw
  const lower = raw.toLowerCase()
  const ciMatch = allowed.find((item) => item.toLowerCase() === lower)
  if (ciMatch !== undefined) return ciMatch
  if (allowFormatAlias) {
    if (lower === 'jpg') {
      const jpegMatch = allowed.find((item) => item.toLowerCase() === 'jpeg')
      if (jpegMatch !== undefined) return jpegMatch
    } else if (lower === 'jpeg') {
      const jpgMatch = allowed.find((item) => item.toLowerCase() === 'jpg')
      if (jpgMatch !== undefined) return jpgMatch
    }
  }
  return undefined
}

/**
 * 将源渠道的参数（或单次修改 patch）安全投影到目标渠道模型的 Schema 上：
 * - 仅沿用目标渠道真实支持的字段，并做大小写/格式别名对齐（如 `2k` ↔ `2K`、`jpg` ↔ `jpeg`）与数值区间钳制；
 * - 目标渠道不支持的专属字段（如 OpenRouter 独有的 `zdr`）不会泄漏；
 * - 最终经过目标模型自身的 `sanitizeModelParamsPatch` 跑一遍互斥收敛，保证零非法组合。
 */
export function projectParamsToTargetSchema(
  sourcePatch: Partial<GenerationParams>,
  targetSchema: ModelParamSchema,
  targetCurrentParams: GenerationParams,
  options?: { sameProtocol?: boolean },
): Partial<GenerationParams> {
  const projected: Record<string, unknown> = {}

  if (!targetSchema.adapted) {
    if ('extraOptions' in sourcePatch && typeof sourcePatch.extraOptions === 'string') {
      projected.extraOptions = sourcePatch.extraOptions
    }
    return projected as Partial<GenerationParams>
  }

  if ('ratio' in sourcePatch && targetSchema.ratios.length > 0) {
    if (sourcePatch.ratio === '') {
      projected.ratio = ''
    } else {
      const matched = matchAllowedString(sourcePatch.ratio, targetSchema.ratios)
      if (matched !== undefined) projected.ratio = matched
    }
  }

  if ('resolution' in sourcePatch && targetSchema.resolutions.length > 0) {
    if (sourcePatch.resolution === '') {
      projected.resolution = ''
    } else {
      const matched = matchAllowedString(sourcePatch.resolution, targetSchema.resolutions)
      if (matched !== undefined) projected.resolution = matched
    }
  }

  if ('size' in sourcePatch && typeof sourcePatch.size === 'string') {
    if (targetSchema.sizeMode === 'fixed-sizes') {
      if (sourcePatch.size === '') {
        projected.size = ''
      } else {
        const matched = matchAllowedString(
          sourcePatch.size,
          targetSchema.fixedSizes.map((s) => s.value),
        )
        if (matched !== undefined) projected.size = matched
      }
    } else if (
      sourcePatch.size === '' ||
      targetSchema.controls.some((c) => c.key === 'size')
    ) {
      projected.size = sourcePatch.size
    }
  }

  if ('quality' in sourcePatch && targetSchema.qualities.length > 0) {
    const matched = matchAllowedString(
      sourcePatch.quality,
      targetSchema.qualities.map((q) => q.value),
    )
    if (matched !== undefined) projected.quality = matched
  }

  if ('outputFormat' in sourcePatch && targetSchema.formats.length > 0) {
    const matched = matchAllowedString(
      sourcePatch.outputFormat,
      targetSchema.formats.map((f) => f.value),
      true,
    )
    if (matched !== undefined) projected.outputFormat = matched
  }

  if ('n' in sourcePatch && typeof sourcePatch.n === 'number' && Number.isFinite(sourcePatch.n)) {
    if (targetSchema.maxCount > 1) {
      projected.n = Math.max(1, Math.min(targetSchema.maxCount, Math.round(sourcePatch.n)))
    } else {
      projected.n = 1
    }
  }

  for (const ctrl of targetSchema.controls) {
    if (ctrl.key === 'size') continue
    if (!(ctrl.key in sourcePatch)) continue
    const val = sourcePatch[ctrl.key]
    if (ctrl.kind === 'pills') {
      const matched = matchAllowedString(
        String(val ?? ''),
        ctrl.options.map((o) => o.value),
      )
      if (matched !== undefined) projected[ctrl.key] = matched
    } else if (ctrl.kind === 'boolean') {
      if (typeof val === 'boolean') {
        projected[ctrl.key] = val
      } else if (val === null && ctrl.allowDefault) {
        projected[ctrl.key] = null
      }
    } else if (ctrl.kind === 'number') {
      if (val === null) {
        projected[ctrl.key] = null
      } else if (typeof val === 'number' && Number.isFinite(val)) {
        let clamped = val
        if (typeof ctrl.min === 'number') clamped = Math.max(ctrl.min, clamped)
        if (typeof ctrl.max === 'number') clamped = Math.min(ctrl.max, clamped)
        projected[ctrl.key] = clamped
      }
    } else if (ctrl.kind === 'text') {
      if (typeof val === 'string') {
        projected[ctrl.key] = val
      }
    }
  }

  if (
    options?.sameProtocol &&
    'extraOptions' in sourcePatch &&
    typeof sourcePatch.extraOptions === 'string'
  ) {
    projected.extraOptions = sourcePatch.extraOptions
  }

  const rawProjected = projected as Partial<GenerationParams>
  if (Object.keys(rawProjected).length === 0) return {}
  return sanitizeModelParamsPatch(targetSchema, targetCurrentParams, rawProjected)
}

export function resolveActiveGroupChoice(
  members: ModelChoiceItem[],
  checkedKeySet: ReadonlySet<string>,
  preferredKey?: string,
  editingTargetKey?: string | null,
): ModelChoiceItem {
  const checkedMembers = members.filter((m) => checkedKeySet.has(m.key))
  if (checkedMembers.length > 0) {
    if (preferredKey) {
      const prefChecked = checkedMembers.find((m) => m.key === preferredKey)
      if (prefChecked) return prefChecked
    }
    if (editingTargetKey) {
      const editChecked = checkedMembers.find((m) => m.key === editingTargetKey)
      if (editChecked) return editChecked
    }
    return checkedMembers[0]
  }

  if (preferredKey) {
    const pref = members.find((m) => m.key === preferredKey)
    if (pref) return pref
  }
  if (editingTargetKey) {
    const edit = members.find((m) => m.key === editingTargetKey)
    if (edit) return edit
  }
  return members[0]
}

/**
 * 将已按 modelOrder 排好序的模型列表按「规范化展示名」跨渠道去重聚合：
 * - 不同渠道下同名的模型（如 openrouter 与 CORS 下的 GPT Image 2.6 Sunburst）折叠为 1 个胶囊，位置锚定在组内最靠前顺位；
 * - 同一渠道内若存在两个解析为相同简称的不同原始模型 ID，保持各自独立，避免隐藏同渠道模型。
 */
export function groupModelChoicesByName(
  orderedChoices: ModelChoiceItem[],
  selectedTargets: ModelTarget[],
  preferredByGroup: Record<string, string>,
  editingTargetKey?: string | null,
): ModelGroupItem[] {
  const checkedKeySet = new Set(selectedTargets.map((t) => modelTargetKey(t)))
  const groups: Array<{
    groupKey: string
    displayName: string
    members: ModelChoiceItem[]
    providerIds: Set<string>
  }> = []
  const byNormName = new Map<string, (typeof groups)[number]>()

  for (const choice of orderedChoices) {
    const norm = normalizeModelGroupName(choice.displayName)
    const existing = norm ? byNormName.get(norm) : undefined
    if (existing && !existing.providerIds.has(choice.providerId)) {
      existing.members.push(choice)
      existing.providerIds.add(choice.providerId)
    } else {
      const groupKey =
        norm && !byNormName.has(norm) ? `name::${norm}` : `solo::${choice.key}`
      const entry = {
        groupKey,
        displayName: choice.displayName,
        members: [choice],
        providerIds: new Set([choice.providerId]),
      }
      groups.push(entry)
      if (norm && !byNormName.has(norm)) {
        byNormName.set(norm, entry)
      }
    }
  }

  return groups.map((g) => {
    const activeChoice = resolveActiveGroupChoice(
      g.members,
      checkedKeySet,
      preferredByGroup[g.groupKey],
      editingTargetKey,
    )
    const checkedChoices = g.members.filter((m) => checkedKeySet.has(m.key))
    return {
      groupKey: g.groupKey,
      displayName: activeChoice.displayName,
      activeChoice,
      choices: g.members,
      checkedChoices,
    }
  })
}

/**
 * 在完整 modelOrder 数组中，把一组 key（movingKeys）作为整体移动到 targetKeys 之前或之后，
 * 既支持聚合后的多渠道模型胶囊拖拽，也兼容单渠道筛选视图下的单模型拖拽。
 */
export function moveKeyBlockInOrder(
  fullOrder: string[],
  movingKeys: string[],
  targetKeys: string[],
  placeAfter: boolean,
): string[] {
  const movingSet = new Set(movingKeys)
  const targetSet = new Set(targetKeys)
  const orderedMoving = fullOrder.filter((k) => movingSet.has(k))
  if (orderedMoving.length === 0) return fullOrder.slice()

  const remaining = fullOrder.filter((k) => !movingSet.has(k))
  let insertIdx = -1
  if (placeAfter) {
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (targetSet.has(remaining[i])) {
        insertIdx = i + 1
        break
      }
    }
  } else {
    for (let i = 0; i < remaining.length; i++) {
      if (targetSet.has(remaining[i])) {
        insertIdx = i
        break
      }
    }
  }

  if (insertIdx === -1) return fullOrder.slice()
  const next = remaining.slice()
  next.splice(insertIdx, 0, ...orderedMoving)
  return next
}

export interface ChannelSwitchResult {
  preferredKey: string
  nextSelectedTargets: ModelTarget[]
  selectionChanged: boolean
  nextModelOrder: string[]
  orderChanged: boolean
}

/**
 * 切换多渠道同名模型胶囊的当前渠道：
 * 1. 若原激活渠道已勾选、且目标渠道未勾选，则无缝替换为目标渠道（一键换通道出图）；
 * 2. 若原激活渠道未勾选，或两个渠道均已勾选，则仅切换胶囊激活渠道不误改其他勾选；
 * 3. 在 modelOrder 中把目标渠道前置到该同名组的最靠前锚点位置，既保证胶囊原地不跳位，
 *    又保证并发出图顺序与视觉顺序一致，同时不打乱其他单渠道视图的相对顺序。
 */
export function computeChannelSwitch(args: {
  group: ModelGroupItem
  nextChoice: ModelChoiceItem
  selectedTargets: ModelTarget[]
  allOrderedKeys: string[]
}): ChannelSwitchResult {
  const { group, nextChoice, selectedTargets, allOrderedKeys } = args
  const prevChoice = group.activeChoice
  const prevKey = prevChoice.key
  const nextKey = nextChoice.key

  let nextSelectedTargets = selectedTargets
  let selectionChanged = false
  if (prevKey !== nextKey) {
    const prevChecked = selectedTargets.some(
      (t) => t.providerId === prevChoice.providerId && t.model === prevChoice.model,
    )
    const nextChecked = selectedTargets.some(
      (t) => t.providerId === nextChoice.providerId && t.model === nextChoice.model,
    )
    if (prevChecked && !nextChecked) {
      nextSelectedTargets = selectedTargets.map((t) =>
        t.providerId === prevChoice.providerId && t.model === prevChoice.model
          ? { providerId: nextChoice.providerId, model: nextChoice.model }
          : t,
      )
      selectionChanged = true
    }
  }

  // 把目标渠道移动到组内最靠前锚点，使同组位置零跳变且并发顺序同步
  const groupKeySet = new Set(group.choices.map((c) => c.key))
  let anchorIdx = -1
  for (let i = 0; i < allOrderedKeys.length; i++) {
    if (groupKeySet.has(allOrderedKeys[i])) {
      anchorIdx = i
      break
    }
  }

  let nextModelOrder = allOrderedKeys
  let orderChanged = false
  if (anchorIdx !== -1) {
    const curIdx = allOrderedKeys.indexOf(nextKey)
    if (curIdx !== -1 && curIdx !== anchorIdx) {
      const copy = allOrderedKeys.slice()
      copy.splice(curIdx, 1)
      const insertAt = curIdx < anchorIdx ? anchorIdx - 1 : anchorIdx
      copy.splice(insertAt, 0, nextKey)
      nextModelOrder = copy
      orderChanged = true
    }
  }

  return {
    preferredKey: nextKey,
    nextSelectedTargets,
    selectionChanged,
    nextModelOrder,
    orderChanged,
  }
}

/**
 * 用户点击抽屉顶部「通道筛选」时，智能决定新的检视模型 key：
 * - 切回 '__all__' 时，对齐到当前检视模型所属聚合组的 activeChoice（防止高亮框和参数区错位）；
 * - 切到具体渠道时，若当前模型已在该渠道则保持不动；否则优先切到该渠道内的同名模型，
 *   其次该渠道内已勾选的模型，再其次该渠道的第一个模型。
 */
export function pickTargetForChannelFilter(args: {
  filterProviderId: string
  allChoices: ModelChoiceItem[]
  groupedItems: ModelGroupItem[]
  selectedTargets: ModelTarget[]
  currentEditingKey: string | null
}): string | null {
  const { filterProviderId, allChoices, groupedItems, selectedTargets, currentEditingKey } = args
  if (!currentEditingKey) return null

  if (filterProviderId === '__all__') {
    const matchedGroup = groupedItems.find((g) =>
      g.choices.some((c) => c.key === currentEditingKey),
    )
    return matchedGroup ? matchedGroup.activeChoice.key : currentEditingKey
  }

  const channelChoices = allChoices.filter((c) => c.providerId === filterProviderId)
  if (channelChoices.length === 0) return currentEditingKey

  if (channelChoices.some((c) => c.key === currentEditingKey)) {
    return currentEditingKey
  }

  const currentChoice = allChoices.find((c) => c.key === currentEditingKey)
  if (currentChoice) {
    const norm = normalizeModelGroupName(currentChoice.displayName)
    const sameNameInChannel = channelChoices.find(
      (c) => normalizeModelGroupName(c.displayName) === norm,
    )
    if (sameNameInChannel) return sameNameInChannel.key
  }

  const checkedKeySet = new Set(selectedTargets.map((t) => modelTargetKey(t)))
  const checkedInChannel = channelChoices.find((c) => checkedKeySet.has(c.key))
  if (checkedInChannel) return checkedInChannel.key

  return channelChoices[0].key
}
