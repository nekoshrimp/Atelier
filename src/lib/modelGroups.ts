import { modelTargetKey, type ModelTarget } from '@/types/studio'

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

export function normalizeModelGroupName(displayName: string): string {
  return String(displayName || '')
    .trim()
    .toLowerCase()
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
