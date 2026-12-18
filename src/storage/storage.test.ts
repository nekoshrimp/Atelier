import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DB_NAME, resetDBForTest } from './db'
import {
  ensureAssetSha256,
  getAsset,
  listAssets,
  putAsset,
  saveSessionAssetOrder,
} from './assets'
import { createLayer, listLayers } from './layers'
import {
  createGeneration,
  recoverStalePendingGenerations,
  updateGeneration,
} from './generations'
import { createSession, ensureInitialSessions, listSessions, saveSessionOrder } from './sessions'
import {
  loadCrossChannelParamSync,
  loadModelOrder,
  loadPreferredModelChannels,
  loadProviders,
  loadSelectedTargets,
  PROVIDER_QUICK_TEMPLATES,
  saveCrossChannelParamSync,
  saveModelOrder,
  savePreferredModelChannels,
  saveSelectedTargets,
  sortTargetsByModelOrder,
  upsertProvider,
} from './providers'
import { exportLibraryZip, importLibraryZip } from './backup'
import { computeBlobSha256 } from './imageMeta'
import {
  canDeleteSingleOutputAsset,
  collectDeletableOutputs,
  consumeLayerRefCommands,
  deriveSessionLayers,
  enqueueLayerRefCommand,
  pruneLayerRefCommands,
  type LayerRefCommand,
} from '@/lib/layers'
import { formatAutoModelShortName, formatCompareItemLabel, resolveModelDisplayName } from '@/lib/modelNames'
import {
  computeChannelSwitch,
  groupModelChoicesByName,
  isSameModelByName,
  moveKeyBlockInOrder,
  normalizeModelGroupName,
  pickTargetForChannelFilter,
  type ModelChoiceItem,
} from '@/lib/modelGroups'
import { getModelParamSchema } from '@/protocols'
import { validCustomGptImageSize } from '@/protocols/gptImage'
import { useStudioStore } from '@/store/useStudioStore'
import type { AssetMeta, GenerationRecord, LayerRecord } from '@/types/studio'

function mockLocalStorage() {
  const store = new Map<string, string>()
  const api = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v))
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
    clear: () => {
      store.clear()
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: api, configurable: true })
  return api
}

describe('clean atelier-studio v1 storage, layer model, and backup engine', () => {
  beforeEach(async () => {
    await resetDBForTest()
    mockLocalStorage()
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    })
  })

  it('initializes default session cleanly and recovers stale pending runs on reload', async () => {
    const sessions = await ensureInitialSessions()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].compareItems).toEqual([])

    const layer = await createLayer({
      sessionId: sessions[0].id,
      prompt: '赛博猫娘在午后书房看书',
    })
    const staleRun = await createGeneration({
      sessionId: sessions[0].id,
      layerId: layer.id,
      prompt: layer.prompt,
      refImageIds: [],
      markupAssetId: null,
      model: 'gpt-image-2.6-sunburst',
      params: {},
    })
    expect(staleRun.status).toBe('pending')

    const recovered = await recoverStalePendingGenerations()
    expect(recovered.find((r) => r.id === staleRun.id)?.status).toBe('failed')
  })

  it('stores providers with quick templates, supports empty model selection, and creates native empty layers', async () => {
    const tpl = PROVIDER_QUICK_TEMPLATES.find((t) => t.id === 'openrouter')!
    upsertProvider({
      name: tpl.name,
      protocol: tpl.protocol,
      baseURL: tpl.baseURL,
      apiKey: 'sk-or-secret',
      models: tpl.defaultModels,
    })

    const providers = loadProviders()
    expect(providers).toHaveLength(1)
    expect(providers[0].models).toContain('openai/gpt-image-2.6-sunburst')

    saveSelectedTargets([])
    expect(loadSelectedTargets(providers)).toEqual([])

    const emptyLayer = await createLayer({
      sessionId: 's1',
      prompt: '先写下提示词草稿',
      rootPrompt: '最初的提示词',
      refImageIds: [],
    })
    const allLayers = await listLayers()
    const derived = deriveSessionLayers(allLayers, [], 's1')
    expect(derived).toHaveLength(1)
    expect(derived[0].layerId).toBe(emptyLayer.id)
    expect(derived[0].runs).toEqual([])
    expect(derived[0].rootPrompt).toBe('最初的提示词')
  })

  it('groups multi-model runs in the same layer and protects referenced or favorited assets', () => {
    const layers: LayerRecord[] = [
      {
        id: 'layer_1',
        sessionId: 's1',
        createdAt: 100,
        prompt: 'prompt v1',
        rootPrompt: 'prompt v1',
        refImageIds: ['ref_1'],
        markupAssetId: null,
      },
      {
        id: 'layer_2',
        sessionId: 's1',
        createdAt: 200,
        prompt: 'prompt v2',
        rootPrompt: 'prompt v1',
        refImageIds: ['out_1'],
        markupAssetId: null,
      },
      {
        id: 'layer_draft_empty',
        sessionId: 's1',
        createdAt: 250,
        prompt: 'empty layer holding out_2',
        rootPrompt: 'prompt v1',
        refImageIds: ['out_2'],
        markupAssetId: null,
      },
    ]

    const gens: GenerationRecord[] = [
      {
        id: 'g1',
        sessionId: 's1',
        layerId: 'layer_1',
        createdAt: 101,
        prompt: 'prompt v1',
        refImageIds: ['ref_1'],
        markupAssetId: null,
        model: 'model-a',
        params: {},
        outputImageIds: ['out_1'],
        status: 'success',
        error: null,
      },
      {
        id: 'g2',
        sessionId: 's1',
        layerId: 'layer_1',
        createdAt: 105,
        prompt: 'prompt v1',
        refImageIds: ['ref_1'],
        markupAssetId: null,
        model: 'model-b',
        params: {},
        outputImageIds: ['out_2', 'out_4'],
        status: 'success',
        error: null,
      },
      {
        id: 'g3',
        sessionId: 's1',
        layerId: 'layer_2',
        createdAt: 205,
        prompt: 'prompt v2',
        refImageIds: ['out_1'],
        markupAssetId: null,
        model: 'model-a',
        params: {},
        outputImageIds: ['out_3'],
        status: 'success',
        error: null,
      },
    ]

    const derived = deriveSessionLayers(layers, gens, 's1')
    expect(derived).toHaveLength(3)
    expect(derived[0].runs.map((r) => r.model)).toEqual(['model-a', 'model-b'])
    expect(derived[2].runs).toEqual([])

    const assets: AssetMeta[] = [
      { id: 'out_1', sessionId: 's1', mime: 'image/png', width: 512, height: 512, size: 10, sha256: null, createdAt: 100, source: 'generated', favorite: false },
      { id: 'out_2', sessionId: 's1', mime: 'image/png', width: 512, height: 512, size: 10, sha256: null, createdAt: 105, source: 'generated', favorite: false },
      { id: 'out_3', sessionId: 's1', mime: 'image/png', width: 512, height: 512, size: 10, sha256: null, createdAt: 200, source: 'generated', favorite: true },
      { id: 'out_4', sessionId: 's1', mime: 'image/png', width: 512, height: 512, size: 10, sha256: null, createdAt: 106, source: 'generated', favorite: false },
    ]

    // 删除 layer_1：out_1 被 layer_2 引用，out_2 被空层 layer_draft_empty 引用，仅 out_4 可清理
    expect(collectDeletableOutputs(['g1', 'g2'], gens, assets, layers, ['layer_1'])).toEqual([
      'out_4',
    ])
    // 已收藏的 out_3 绝不清理
    expect(collectDeletableOutputs(['g3'], gens, assets, layers, ['layer_2'])).toEqual([])
    expect(canDeleteSingleOutputAsset('out_4', [gens[0], gens[2]], assets, layers)).toBe(true)
    expect(canDeleteSingleOutputAsset('out_2', [gens[0], gens[2]], assets, layers)).toBe(false)
  })

  it('strictly scopes assets per session, deduplicates via SHA-256, and round-trips keyless ZIP backups', async () => {
    const s1 = await createSession('角色设定')
    const s2 = await createSession('场景原画')

    const bytesA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const bytesB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7, 6])

    const a1 = await putAsset({
      blob: new Blob([bytesA], { type: 'image/png' }),
      sessionId: s1.id,
      mime: 'image/png',
      source: 'reference-uploaded',
    })
    const a2 = await putAsset({
      blob: new Blob([bytesB], { type: 'image/png' }),
      sessionId: s2.id,
      mime: 'image/png',
      source: 'generated',
      favorite: true,
    })

    expect(a1.sessionId).toBe(s1.id)
    expect(a2.sessionId).toBe(s2.id)
    expect(a1.sha256).toBe(await computeBlobSha256(new Blob([bytesA])))
    expect(await ensureAssetSha256(a1.id)).toBe(a1.sha256)

    const l1 = await createLayer({ sessionId: s1.id, prompt: '猫娘立绘', refImageIds: [a1.id] })
    const g1 = await createGeneration({
      sessionId: s1.id,
      layerId: l1.id,
      prompt: '猫娘立绘',
      refImageIds: [a1.id],
      markupAssetId: null,
      model: 'gpt-image-2.6-sunburst',
      params: {},
    })
    await updateGeneration(g1.id, { status: 'success', outputImageIds: [a2.id] })

    upsertProvider({
      id: 'prov_1',
      name: 'OpenRouter',
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-never-export-me',
      models: ['openai/gpt-image-2.6-sunburst'],
    })

    const { blob: zipBlob, filename } = await exportLibraryZip()
    expect(filename).toMatch(/^AtelierBackup_/)

    // 清空数据库，保留本机另一个通道 Key，再导入 ZIP 验证无损恢复且不泄露/覆盖 Key
    await resetDBForTest()
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    })
    upsertProvider({
      id: 'prov_1',
      name: 'OpenRouter',
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'sk-local-preserved',
      models: ['openai/gpt-image-2.6-sunburst'],
    })

    const res = await importLibraryZip(zipBlob)
    expect(res).toEqual({
      sessionCount: 2,
      layerCount: 1,
      runCount: 1,
      assetCount: 2,
    })
    expect(loadProviders()[0].apiKey).toBe('sk-local-preserved')
    const restoredAsset = await getAsset(a1.id)
    expect(restoredAsset?.blob?.size).toBe(bytesA.byteLength)
    expect((await listAssets()).length).toBe(2)
  })

  it('persists custom drag-reordered model order and synchronizes selectedTargets order', () => {
    upsertProvider({
      id: 'p_or',
      name: 'OpenRouter',
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      models: ['google/gemini-nano-banana-3', 'openai/gpt-image-2.6-sunburst'],
    })
    upsertProvider({
      id: 'p_gem',
      name: 'Google Gemini',
      protocol: 'google-gemini',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
      models: ['gemini-3.1-flash-image-preview'],
    })

    const providers = loadProviders()
    const customOrder = [
      'p_gem::gemini-3.1-flash-image-preview',
      'p_or::openai/gpt-image-2.6-sunburst',
      'p_or::google/gemini-nano-banana-3',
    ]
    saveModelOrder(customOrder)
    expect(loadModelOrder()).toEqual(customOrder)

    const unsortedTargets = [
      { providerId: 'p_or', model: 'google/gemini-nano-banana-3' },
      { providerId: 'p_gem', model: 'gemini-3.1-flash-image-preview' },
    ]
    const sorted = sortTargetsByModelOrder(unsortedTargets, loadModelOrder(), providers)
    expect(sorted).toEqual([
      { providerId: 'p_gem', model: 'gemini-3.1-flash-image-preview' },
      { providerId: 'p_or', model: 'google/gemini-nano-banana-3' },
    ])
  })

  it('auto-shortens verbose raw model IDs by stripping only vendor prefix & numeric suffixes while preserving all variant words', () => {
    expect(formatAutoModelShortName('google/gemini-nano-banana-3')).toBe('Gemini Nano Banana 3')
    expect(formatAutoModelShortName('fal-ai/nano-banana-3')).toBe('Nano Banana 3')
    expect(formatAutoModelShortName('gemini-3.1-flash-image-preview')).toBe(
      'Gemini 3.1 Flash Image Preview',
    )
    expect(formatAutoModelShortName('gemini-2.5-flash-preview-05-20')).toBe(
      'Gemini 2.5 Flash Preview',
    )
    expect(formatAutoModelShortName('openai/gpt-image-2.6-sunburst')).toBe(
      'GPT Image 2.6 Sunburst',
    )
    expect(formatAutoModelShortName('openai/gpt-image-2.6-flare')).toBe('GPT Image 2.6 Flare')
    expect(formatAutoModelShortName('bytedance-seed/seedream-5-0-lite')).toBe('Seedream 5.0 Lite')
    expect(formatAutoModelShortName('bytedance-seed/seedream-5-0-flash')).toBe('Seedream 5.0 Flash')
    expect(formatAutoModelShortName('doubao-seedream-5-0-flash-251201')).toBe(
      'Doubao Seedream 5.0 Flash',
    )
    expect(formatAutoModelShortName('google/gemini-nano-banana-2.1')).toBe(
      'Gemini Nano Banana 2.1',
    )
    expect(formatAutoModelShortName('qwen-image-3.0-flash')).toBe('Qwen Image 3.0 Flash')
    expect(formatAutoModelShortName('doubao-seedream-4-5-250415')).toBe('Doubao Seedream 4.5')
    expect(formatAutoModelShortName('fal-ai/flux-pro/v1.1-ultra')).toBe('FLUX Pro V1.1 Ultra')
    expect(formatAutoModelShortName('imagen-4.0-ultra-generate-001')).toBe(
      'Imagen 4.0 Ultra Generate',
    )
    expect(formatAutoModelShortName('grok-2-image-1212')).toBe('Grok 2 Image')
    expect(formatAutoModelShortName('cogview-4-250304')).toBe('CogView 4')
    expect(formatAutoModelShortName('image-01')).toBe('Image 01')

    // 无「公司/」前缀的纯裸模型名同样精准识别（简称提炼 + 参数特调协议适配双验证）
    expect(formatAutoModelShortName('gpt-image-2.6-sunburst')).toBe('GPT Image 2.6 Sunburst')
    expect(formatAutoModelShortName('gpt-image-1-5')).toBe('GPT Image 1.5')
    expect(formatAutoModelShortName('banana-3')).toBe('Banana 3')
    expect(formatAutoModelShortName('nano-banana-3')).toBe('Nano Banana 3')
    expect(formatAutoModelShortName('doubao-seedream-5-0-251201')).toBe('Doubao Seedream 5.0')
    expect(formatAutoModelShortName('seedream-5.0-pro')).toBe('Seedream 5.0 Pro')
    expect(formatAutoModelShortName('flux-pro-1.1-ultra')).toBe('FLUX Pro 1.1 Ultra')
    expect(formatAutoModelShortName('my-anime-xl-20261201')).toBe('My Anime XL')

    expect(getModelParamSchema(null, 'gpt-image-2.6-sunburst').adapted).toBe(true)
    expect(getModelParamSchema(null, 'banana-3').adapted).toBe(true)
    expect(getModelParamSchema(null, 'doubao-seedream-5-0-251201').adapted).toBe(true)
    expect(getModelParamSchema(null, 'fal-ai/flux-pro/v1.1-ultra').adapted).toBe(true)
    expect(getModelParamSchema(null, 'fal-ai/ideogram/v3').adapted).toBe(true)

    const aliases = {
      'p_or::google/gemini-nano-banana-3': '香蕉3',
    }
    expect(resolveModelDisplayName(aliases, 'google/gemini-nano-banana-3', 'p_or')).toBe('香蕉3')
    expect(resolveModelDisplayName(aliases, 'google/gemini-nano-banana-3', 'p_other')).toBe(
      'Gemini Nano Banana 3',
    )
    expect(
      formatCompareItemLabel(
        'L1 · google/gemini-nano-banana-3',
        'google/gemini-nano-banana-3',
        aliases,
      ),
    ).toBe('L1 · 香蕉3')
  })

  it('persists custom drag-reordered session order across reloads and prepends newly created sessions cleanly', async () => {
    const sA = await createSession('会话 A')
    const sB = await createSession('会话 B')
    const sC = await createSession('会话 C')

    await saveSessionOrder([sB.id, sC.id, sA.id])
    const reordered = await listSessions()
    expect(reordered.map((s) => s.id)).toEqual([sB.id, sC.id, sA.id])

    // 新建会话应自动排在最顶部，且不打乱下方已排好的自定义顺序
    const sNew = await createSession('置顶新会话')
    const afterCreate = await listSessions()
    expect(afterCreate.map((s) => s.id)).toEqual([sNew.id, sB.id, sC.id, sA.id])
  })

  it('reuses existing empty session on createSession, auto-dismisses untouched empty session on switch, and keeps draft-typed sessions', async () => {
    const base = await createSession('主力插画工作区')
    await createLayer({ sessionId: base.id, prompt: '第一层正式构图' })
    // 模拟历史残留了两个多余的空白「新会话」
    await createSession('新会话')
    await createSession('新会话')
    localStorage.setItem('atelier.activeSessionId.v1', base.id)

    await useStudioStore.getState().init()
    // 启动时自动清理非激活的历史残留空白「新会话」
    expect(useStudioStore.getState().sessions.map((s) => s.id)).toEqual([base.id])

    // 第一次点「新建会话」：正常在顶部新建并跳转
    const created1 = await useStudioStore.getState().createSession()
    expect(useStudioStore.getState().sessions).toHaveLength(2)
    expect(useStudioStore.getState().activeSessionId).toBe(created1.id)

    // 连续再点「新建会话」：因当前已有空工作区，不重复添加，直接停留在原空会话
    const createdAgain = await useStudioStore.getState().createSession()
    expect(createdAgain.id).toBe(created1.id)
    expect(useStudioStore.getState().sessions).toHaveLength(2)

    // 未创建新层也未输入提示词，直接切回「主力插画工作区」：空的新会话立即自动消失
    useStudioStore.getState().selectSession(base.id)
    expect(useStudioStore.getState().activeSessionId).toBe(base.id)
    expect(useStudioStore.getState().sessions.map((s) => s.id)).toEqual([base.id])

    // 再次新建会话并输入了提示词草稿（尚未点生成），切走后该会话与草稿应完整保留
    const draftSession = await useStudioStore.getState().createSession()
    useStudioStore.getState().patchDraft(draftSession.id, { prompt: '一只戴护目镜的赛博猫娘' })
    useStudioStore.getState().selectSession(base.id)
    expect(useStudioStore.getState().sessions.map((s) => s.id)).toEqual([
      draftSession.id,
      base.id,
    ])

    // 刷新重新 init 后，未发送的提示词草稿与会话依然保留
    await useStudioStore.getState().init()
    expect(useStudioStore.getState().draftsBySession[draftSession.id]?.prompt).toBe(
      '一只戴护目镜的赛博猫娘',
    )

    // 此前被 22 字硬截断带省略号的旧会话标题会在 init 时从首层完整提示词自动恢复，供主栏顶栏完整展示
    const truncated = await createSession('Smooth out this image …')
    await createLayer({
      sessionId: truncated.id,
      prompt: 'Smooth out this image and restore crisp anime linework on the hair',
    })
    await useStudioStore.getState().init()
    expect(
      useStudioStore.getState().sessions.find((s) => s.id === truncated.id)?.title,
    ).toBe('Smooth out this image and restore crisp anime linework on the hair')
  })

  it('collapses compare panel by default on mobile viewports so it does not block the screen', async () => {
    const prevWindow = (globalThis as Record<string, unknown>).window
    Object.defineProperty(globalThis, 'window', {
      value: {
        matchMedia: (query: string) => ({
          matches: query.includes('prefers-color-scheme') ? true : false, // < 768px 窄屏移动端
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }),
      },
      configurable: true,
    })

    try {
      await useStudioStore.getState().init()
      expect(useStudioStore.getState().compareOpen).toBe(false)

      // 移动端把图片加入对比时仅入队提示，不强弹全屏遮罩挡住画廊
      await useStudioStore.getState().addToCompare({
        assetId: 'asset_mobile_1',
        sourceType: 'output',
        sessionId: useStudioStore.getState().activeSessionId,
        label: 'L1 · Nano Banana 3',
      })
      expect(useStudioStore.getState().compareOpen).toBe(false)
      expect(useStudioStore.getState().compareItems).toHaveLength(1)
    } finally {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true })
    }
  })

  it('persists compare panel across workspaces and isolates cross-workspace dragged reference imports', async () => {
    const s1 = await createSession('工作区 A')
    const s2 = await createSession('工作区 B')
    localStorage.setItem('atelier.activeSessionId.v1', s1.id)
    localStorage.removeItem('atelier.globalCompareItems.v1')

    const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const assetA = await putAsset({
      blob: new Blob([imgBytes], { type: 'image/png' }),
      sessionId: s1.id,
      mime: 'image/png',
      source: 'generated',
    })

    await useStudioStore.getState().init()
    await useStudioStore.getState().addToCompare({
      assetId: assetA.id,
      sourceType: 'output',
      sessionId: s1.id,
      label: 'L1 · Model A',
    })
    expect(useStudioStore.getState().compareItems).toHaveLength(1)

    // 切换到工作区 B 后对比台依然驻留工作区 A 的图片
    useStudioStore.getState().selectSession(s2.id)
    expect(useStudioStore.getState().activeSessionId).toBe(s2.id)
    expect(useStudioStore.getState().compareItems).toHaveLength(1)
    expect(useStudioStore.getState().compareItems[0].assetId).toBe(assetA.id)

    // 将对比台里工作区 A 的图片拖入工作区 B 导入为参考图：在工作区 B 独立生成副本且挂入草稿
    const imported = await useStudioStore.getState().importAssetToSessionAsRef(assetA.id, s2.id)
    expect(imported).toBeTruthy()
    expect(imported!.sessionId).toBe(s2.id)
    expect(imported!.id).not.toBe(assetA.id)
    expect(imported!.source).toBe('imported')
    expect(useStudioStore.getState().draftsBySession[s2.id]?.refImageIds).toContain(imported!.id)

    // 直接拖到「新建会话」按钮：在保持当前工作区不变的前提下自动新建工作区并带入独立参考图与草稿
    const createdSess = await useStudioStore.getState().createSessionWithImportedRef(assetA.id)
    expect(createdSess).toBeTruthy()
    expect(useStudioStore.getState().activeSessionId).toBe(s2.id)
    expect(useStudioStore.getState().sessions[0].id).toBe(createdSess!.id)
    const createdRefs = useStudioStore.getState().draftsBySession[createdSess!.id]?.refImageIds || []
    expect(createdRefs).toHaveLength(1)
    expect(createdRefs[0]).not.toBe(assetA.id)
  })

  it('protects layer-referenced assets when deleted from BottomDock, restores drafts & lossless blobs on Undo, and garbage-collects hidden assets once the last referencing layer is deleted', async () => {
    const s1 = await createSession('修图测试')
    localStorage.setItem('atelier.activeSessionId.v1', s1.id)
    const origBytes = new Uint8Array(64 * 1024)
    origBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
    const refAsset = await putAsset({
      blob: new Blob([origBytes], { type: 'image/png' }),
      sessionId: s1.id,
      mime: 'image/png',
      source: 'reference-uploaded',
    })
    const layer = await createLayer({
      sessionId: s1.id,
      prompt: 'Smooth out this image',
      refImageIds: [refAsset.id],
    })

    await useStudioStore.getState().init()
    await useStudioStore.getState().addRefToDraft(s1.id, refAsset.id)
    expect(useStudioStore.getState().draftsBySession[s1.id]?.refImageIds).toEqual([refAsset.id])

    // 1) 删除参考图后立即撤销：草稿与素材完整恢复，底层无损原图字节纹丝不动
    await useStudioStore.getState().deleteAssetWithUndo(refAsset.id)
    expect(useStudioStore.getState().draftsBySession[s1.id]?.refImageIds).toEqual([])
    expect(
      useStudioStore.getState().assets.find((a) => a.id === refAsset.id)?.hiddenFromLibrary,
    ).toBe(true)

    await useStudioStore.getState().triggerUndo()
    expect(useStudioStore.getState().draftsBySession[s1.id]?.refImageIds).toEqual([refAsset.id])
    expect(
      useStudioStore.getState().assets.find((a) => a.id === refAsset.id)?.hiddenFromLibrary,
    ).toBeFalsy()
    expect((await getAsset(refAsset.id))?.blob?.size).toBe(origBytes.byteLength)

    // 2) 真正落库删除（未撤销）时：因历史层仍在引用，仅从底栏隐藏，不删原图，历史层不会裂图
    await useStudioStore.getState().deleteAssetWithUndo(refAsset.id)
    const pendingAssetDelete = useStudioStore.getState().pendingUndo
    expect(pendingAssetDelete).not.toBeNull()
    clearTimeout(pendingAssetDelete!.timer)
    await pendingAssetDelete!.commit()
    const afterCommit = await getAsset(refAsset.id)
    expect(afterCommit?.hiddenFromLibrary).toBe(true)
    expect(afterCommit?.blob?.size).toBe(origBytes.byteLength)

    // 3) 当最后一层引用该隐藏参考图的历史层也被删除并落库时，自动垃圾回收底层字节
    await useStudioStore.getState().deleteLayerWithUndo(layer.id)
    const pendingLayerDelete = useStudioStore.getState().pendingUndo
    expect(pendingLayerDelete).not.toBeNull()
    clearTimeout(pendingLayerDelete!.timer)
    await pendingLayerDelete!.commit()
    expect(await getAsset(refAsset.id)).toBeUndefined()
  })

  it('persists custom drag-reordered session assets across filtered tabs, reloads, new uploads, Undo, and ZIP backups, and reorders draft refs cleanly', async () => {
    const s1 = await createSession('素材排序测试')
    localStorage.setItem('atelier.activeSessionId.v1', s1.id)

    const mkBlob = (tag: number) => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, tag])], { type: 'image/png' })
    const r1 = await putAsset({ blob: mkBlob(1), sessionId: s1.id, source: 'reference-uploaded', createdAt: 100 })
    const g1 = await putAsset({ blob: mkBlob(2), sessionId: s1.id, source: 'generated', createdAt: 200 })
    const r2 = await putAsset({ blob: mkBlob(3), sessionId: s1.id, source: 'reference-uploaded', createdAt: 300 })
    const g2 = await putAsset({ blob: mkBlob(4), sessionId: s1.id, source: 'generated', createdAt: 400 })
    const r3 = await putAsset({ blob: mkBlob(5), sessionId: s1.id, source: 'reference-uploaded', createdAt: 500 })

    await useStudioStore.getState().init()
    // 初始按 createdAt 倒序：[r3, g2, r2, g1, r1]，参考图 Tab 为 [r3, r2, r1]
    expect(useStudioStore.getState().assets.map((a) => a.id)).toEqual([r3.id, g2.id, r2.id, g1.id, r1.id])

    // 1) 仅在「参考图」筛选视图下把 r1 拖到最前：[r1, r3, r2]
    await useStudioStore.getState().reorderSessionAssets(s1.id, [r1.id, r3.id, r2.id])
    // 槽位保序合并：成品 g2、g1 留在原槽位不动，参考图槽位更新为 r1, r3, r2
    expect(useStudioStore.getState().assets.map((a) => a.id)).toEqual([r1.id, g2.id, r3.id, g1.id, r2.id])

    // 重新从 IndexedDB 加载，顺序完整持久化
    await useStudioStore.getState().init()
    expect(useStudioStore.getState().assets.map((a) => a.id)).toEqual([r1.id, g2.id, r3.id, g1.id, r2.id])

    // 2) 排好序后新上传一张参考图 r4，应自动置顶到最前而不打乱下方顺序
    const r4 = await putAsset({ blob: mkBlob(6), sessionId: s1.id, source: 'reference-uploaded', createdAt: 600 })
    expect((await listAssets()).map((a) => a.id)).toEqual([r4.id, r1.id, g2.id, r3.id, g1.id, r2.id])

    // 3) 删除中间的 r3 再撤销，r3 应回到原本排好的位置而不是跳到最前/最后
    await useStudioStore.getState().init()
    await useStudioStore.getState().deleteAssetWithUndo(r3.id)
    await useStudioStore.getState().triggerUndo()
    expect(useStudioStore.getState().assets.map((a) => a.id)).toEqual([r4.id, r1.id, g2.id, r3.id, g1.id, r2.id])

    // 4) ZIP 备份导出再导入，完整保留自定义 sortOrder
    const { blob: zipBlob } = await exportLibraryZip()
    await resetDBForTest()
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    })
    await importLibraryZip(zipBlob)
    expect((await listAssets()).map((a) => a.id)).toEqual([r4.id, r1.id, g2.id, r3.id, g1.id, r2.id])

    // 5) 新层草稿内参考图拖动调序：保持同集合重排；首图不变保留标注，首图变化自动清理旧标注
    await saveSessionAssetOrder(s1.id, [r1.id, r2.id])
    await useStudioStore.getState().init()
    useStudioStore.getState().patchDraft(s1.id, {
      refImageIds: [r1.id, r2.id, r3.id],
      markupAssetId: 'markup_for_r1',
    })
    // 调换 #2 与 #3，首图仍是 r1，保留标注
    useStudioStore.getState().reorderDraftRefs(s1.id, [r1.id, r3.id, r2.id])
    expect(useStudioStore.getState().draftsBySession[s1.id]?.refImageIds).toEqual([r1.id, r3.id, r2.id])
    expect(useStudioStore.getState().draftsBySession[s1.id]?.markupAssetId).toBe('markup_for_r1')
    // 将 r3 拖到首位，首图变更，旧标注自动清空
    useStudioStore.getState().reorderDraftRefs(s1.id, [r3.id, r1.id, r2.id])
    expect(useStudioStore.getState().draftsBySession[s1.id]?.refImageIds).toEqual([r3.id, r1.id, r2.id])
    expect(useStudioStore.getState().draftsBySession[s1.id]?.markupAssetId).toBeNull()
  })

  it('跨渠道同名模型自动去重聚合、筛选切通道不回弹、向上浮层一键换通道且零跳位', () => {
    const choices: ModelChoiceItem[] = [
      {
        providerId: 'p_or',
        providerName: 'openrouter',
        model: 'openai/gpt-image-2.6-sunburst',
        displayName: 'GPT Image 2.6 Sunburst',
        key: 'p_or::openai/gpt-image-2.6-sunburst',
      },
      {
        providerId: 'p_or',
        providerName: 'openrouter',
        model: 'google/gemini-nano-banana-3',
        displayName: 'Gemini Nano Banana 3',
        key: 'p_or::google/gemini-nano-banana-3',
      },
      {
        providerId: 'p_cors',
        providerName: 'CORS',
        model: 'gpt-image-2.6-sunburst',
        displayName: 'GPT Image 2.6 Sunburst',
        key: 'p_cors::gpt-image-2.6-sunburst',
      },
      // 同一渠道内若出现两个解析为相同简称的不同模型 ID，不互相吞并
      {
        providerId: 'p_or',
        providerName: 'openrouter',
        model: 'openai/gpt-image-2.6-sunburst-20261201',
        displayName: 'GPT Image 2.6 Sunburst',
        key: 'p_or::openai/gpt-image-2.6-sunburst-20261201',
      },
    ]

    const selected = [{ providerId: 'p_or', model: 'openai/gpt-image-2.6-sunburst' }]
    const groups = groupModelChoicesByName(choices, selected, {}, 'p_or::openai/gpt-image-2.6-sunburst')

    // 跨渠道同名 GPT Image 2.6 Sunburst 合并成 1 个胶囊（含 openrouter + CORS 两个渠道），位置锚定在首位
    expect(groups).toHaveLength(3)
    expect(groups[0].displayName).toBe('GPT Image 2.6 Sunburst')
    expect(groups[0].choices.map((c) => c.providerName)).toEqual(['openrouter', 'CORS'])
    expect(groups[0].activeChoice.key).toBe('p_or::openai/gpt-image-2.6-sunburst')
    // 同渠道内另一模型 ID 保持独立不被隐藏
    expect(groups[2].choices).toHaveLength(1)
    expect(groups[2].activeChoice.key).toBe('p_or::openai/gpt-image-2.6-sunburst-20261201')

    // 1) 抽屉顶部通道筛选切到 CORS 时，智能切到 CORS 下的同名模型（不再被误判反弹回全部通道）
    const corsInspect = pickTargetForChannelFilter({
      filterProviderId: 'p_cors',
      allChoices: choices,
      groupedItems: groups,
      selectedTargets: selected,
      currentEditingKey: 'p_or::openai/gpt-image-2.6-sunburst',
    })
    expect(corsInspect).toBe('p_cors::gpt-image-2.6-sunburst')

    // 切回全部通道时，重新对齐到聚合组当前激活渠道
    const backAllInspect = pickTargetForChannelFilter({
      filterProviderId: '__all__',
      allChoices: choices,
      groupedItems: groups,
      selectedTargets: selected,
      currentEditingKey: 'p_cors::gpt-image-2.6-sunburst',
    })
    expect(backAllInspect).toBe('p_or::openai/gpt-image-2.6-sunburst')

    // 2) 点击渠道名向上浮层从 openrouter 切到 CORS：自动替换已勾选目标、前置顺位零跳动
    const switched = computeChannelSwitch({
      group: groups[0],
      nextChoice: choices[2],
      selectedTargets: selected,
      allOrderedKeys: choices.map((c) => c.key),
    })
    expect(switched.selectionChanged).toBe(true)
    expect(switched.nextSelectedTargets).toEqual([
      { providerId: 'p_cors', model: 'gpt-image-2.6-sunburst' },
    ])
    expect(switched.orderChanged).toBe(true)
    expect(switched.nextModelOrder[0]).toBe('p_cors::gpt-image-2.6-sunburst')
    expect(switched.nextModelOrder[1]).toBe('p_or::openai/gpt-image-2.6-sunburst')

    // 首选渠道持久化往返正常
    savePreferredModelChannels({ [groups[0].groupKey]: switched.preferredKey })
    expect(loadPreferredModelChannels()).toEqual({
      [groups[0].groupKey]: 'p_cors::gpt-image-2.6-sunburst',
    })

    // 3) 若两渠道同时勾选，取消勾选其中一个后，聚合胶囊自动切换展示剩余已勾选渠道（绝不隐藏已选状态）
    const dualSelected = [
      { providerId: 'p_or', model: 'openai/gpt-image-2.6-sunburst' },
      { providerId: 'p_cors', model: 'gpt-image-2.6-sunburst' },
    ]
    const dualGroups = groupModelChoicesByName(
      choices,
      dualSelected,
      { [groups[0].groupKey]: 'p_cors::gpt-image-2.6-sunburst' },
      null,
    )
    expect(dualGroups[0].activeChoice.key).toBe('p_cors::gpt-image-2.6-sunburst')
    expect(dualGroups[0].checkedChoices).toHaveLength(2)

    // 取消勾选 CORS 后，即便偏好仍记着 CORS，也自动切回展示仍被勾选的 openrouter
    const afterUncheckCors = groupModelChoicesByName(
      choices,
      [{ providerId: 'p_or', model: 'openai/gpt-image-2.6-sunburst' }],
      { [groups[0].groupKey]: 'p_cors::gpt-image-2.6-sunburst' },
      null,
    )
    expect(afterUncheckCors[0].activeChoice.key).toBe('p_or::openai/gpt-image-2.6-sunburst')

    // 4) 拖拽聚合胶囊重排时，整组多渠道 key 作为整体块移动
    const reordered = moveKeyBlockInOrder(
      switched.nextModelOrder,
      groups[0].choices.map((c) => c.key),
      ['p_or::google/gemini-nano-banana-3'],
      true,
    )
    expect(reordered.slice(0, 3)).toEqual([
      'p_or::google/gemini-nano-banana-3',
      'p_cors::gpt-image-2.6-sunburst',
      'p_or::openai/gpt-image-2.6-sunburst',
    ])
  })

  it('按模型命名判定同一模型（不同原始 ID 同样视为同一模型）并支持跨渠道设置沿用与安全投影', async () => {
    // 1) 不同原始 ID 只要规范化命名一致即判定为同一模型；不同版本/变体绝不误合并
    expect(normalizeModelGroupName('FLUX.2 Pro')).toBe(normalizeModelGroupName('FLUX 2 Pro'))
    expect(normalizeModelGroupName('Seedream 5.0 Pro')).toBe(
      normalizeModelGroupName('Seedream 5 Pro'),
    )
    expect(normalizeModelGroupName('Grok Imagine Image 2.0')).toBe(
      normalizeModelGroupName('Grok Imagine Image 2'),
    )
    expect(normalizeModelGroupName('Qwen Image 3.0 Pro')).toBe(
      normalizeModelGroupName('Qwen Image 3 Pro'),
    )
    expect(normalizeModelGroupName('GPT Image 2.6 Sunburst')).not.toBe(
      normalizeModelGroupName('GPT Image 2.6 Flare'),
    )
    expect(normalizeModelGroupName('Seedream 5.0 Pro')).not.toBe(
      normalizeModelGroupName('Seedream 5.5 Pro'),
    )

    // 2) 配置两个不同协议、不同原始 ID 但同名的渠道：OpenRouter 与 OpenAI CORS 代理
    const pOr = upsertProvider({
      name: 'openrouter',
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      models: ['openai/gpt-image-2.6-sunburst', 'bytedance-seed/seedream-5-0-pro'],
    }).find((p) => p.name === 'openrouter')!

    const pCors = upsertProvider({
      name: 'CORS',
      protocol: 'openai-images',
      baseURL: 'https://cors-proxy.example.com/v1',
      models: ['gpt-image-2.6-sunburst'],
    }).find((p) => p.name === 'CORS')!

    const pVolc = upsertProvider({
      name: '火山方舟',
      protocol: 'volcengine',
      baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
      models: ['doubao-seedream-5-0-pro-260628'],
    }).find((p) => p.name === '火山方舟')!

    const orSunburst = { providerId: pOr.id, model: 'openai/gpt-image-2.6-sunburst' }
    const corsSunburst = { providerId: pCors.id, model: 'gpt-image-2.6-sunburst' }
    const orSeedream = { providerId: pOr.id, model: 'bytedance-seed/seedream-5-0-pro' }
    const volcSeedream = { providerId: pVolc.id, model: 'doubao-seedream-5-0-pro-260628' }

    await useStudioStore.getState().init()
    expect(useStudioStore.getState().crossChannelParamSync).toBe(true)
    expect(isSameModelByName(orSunburst, corsSunburst, {})).toBe(true)

    // 3) 在 OpenRouter 上调整参数（含 OpenRouter 专属 zdr 与跨协议 extraOptions）
    useStudioStore.getState().patchModelParams(orSunburst, {
      ratio: '16:9',
      resolution: '2k',
      quality: 'high',
      n: 2,
      background: 'transparent',
      outputFormat: 'png',
      zdr: true,
      extraOptions: '{"provider":{"sort":"price"}}',
    })

    // 不同原始 ID 的 CORS 渠道自动沿用全部兼容设置，且不泄漏 OpenRouter 专属 zdr 或跨协议 extraOptions
    const corsEffective = useStudioStore.getState().getEffectiveModelParams(corsSunburst)
    expect(corsEffective.ratio).toBe('16:9')
    expect(corsEffective.resolution).toBe('2k')
    expect(corsEffective.quality).toBe('high')
    expect(corsEffective.n).toBe(2)
    expect(corsEffective.background).toBe('transparent')
    expect(corsEffective.outputFormat).toBe('png')
    expect(corsEffective.zdr).toBeUndefined()
    expect(corsEffective.extraOptions || '').toBe('')

    // 4) 切回 OpenRouter 时（CORS -> OpenRouter 沿用），共享参数生效同时保留 OpenRouter 专属 zdr
    useStudioStore.getState().patchModelParams(corsSunburst, { ratio: '3:2', size: '' })
    useStudioStore.getState().carryOverModelParams(corsSunburst, orSunburst)
    const orAfterBack = useStudioStore.getState().getEffectiveModelParams(orSunburst)
    expect(orAfterBack.ratio).toBe('3:2')
    expect(orAfterBack.zdr).toBe(true)

    // 5) 全新渠道（未落盘任何独立设置）按命名自动动态继承已配置渠道的兼容参数
    const pRelay = upsertProvider({
      name: 'NewAPI',
      protocol: 'openai-images',
      baseURL: 'https://relay.example.com/v1',
      models: ['gpt-image-2.6-sunburst-20261201'],
    }).find((p) => p.name === 'NewAPI')!
    await useStudioStore.getState().refreshFromDB()
    const relaySunburst = { providerId: pRelay.id, model: 'gpt-image-2.6-sunburst-20261201' }
    const relayEffective = useStudioStore.getState().getEffectiveModelParams(relaySunburst)
    expect(relayEffective.ratio).toBe('3:2')
    expect(relayEffective.resolution).toBe('2k')
    expect(relayEffective.quality).toBe('high')

    // 6) 两个完全不同原始 ID 的模型，通过自定义简称改为同一名字后，立即按同一模型沿用设置
    useStudioStore.getState().patchModelParams(orSeedream, { ratio: '21:9', resolution: '2k' })
    expect(isSameModelByName(orSeedream, volcSeedream, useStudioStore.getState().modelAliases)).toBe(
      false,
    )
    useStudioStore.getState().setModelAlias(volcSeedream, 'Seedream 5.0 Pro')
    expect(isSameModelByName(orSeedream, volcSeedream, useStudioStore.getState().modelAliases)).toBe(
      true,
    )
    const volcInherited = useStudioStore.getState().getEffectiveModelParams(volcSeedream)
    expect(volcInherited.ratio).toBe('21:9')
    expect(volcInherited.resolution).toBe('2k')

    // 7) 关闭「跨渠道沿用设置」后，各渠道完全独立修改且状态持久化；恢复默认在开启时同步清空同名组
    useStudioStore.getState().setCrossChannelParamSync(false)
    expect(loadCrossChannelParamSync()).toBe(false)
    useStudioStore.getState().patchModelParams(corsSunburst, { ratio: '1:1', size: '' })
    expect(useStudioStore.getState().getEffectiveModelParams(corsSunburst).ratio).toBe('1:1')
    expect(useStudioStore.getState().getEffectiveModelParams(orSunburst).ratio).toBe('3:2')

    // 重新开启并以 CORS 为锚点同步回 OpenRouter
    useStudioStore.getState().setCrossChannelParamSync(true, corsSunburst)
    expect(loadCrossChannelParamSync()).toBe(true)
    expect(useStudioStore.getState().getEffectiveModelParams(orSunburst).ratio).toBe('1:1')
    saveCrossChannelParamSync(true)

    // 开启态下重置一个渠道，同名跨渠道同步恢复默认，不会回弹旧设置
    useStudioStore.getState().resetModelParams(orSunburst)
    expect(useStudioStore.getState().getEffectiveModelParams(orSunburst).ratio).toBe('auto')
    expect(useStudioStore.getState().getEffectiveModelParams(corsSunburst).ratio).toBe('auto')
  })

  it('点击某楼某模型参数摘要一键采用到底栏、支持撤销还原，且在下一次手动改动后自动清除提示条', async () => {
    const pOr = upsertProvider({
      name: 'openrouter',
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      models: ['openai/gpt-image-2.6-sunburst'],
    }).find((p) => p.name === 'openrouter')!

    const pKouri = upsertProvider({
      name: 'kouri ai',
      protocol: 'openai-images',
      baseURL: 'https://kouri.example.com/v1',
      models: ['gpt-image-2.6-sunburst'],
    }).find((p) => p.name === 'kouri ai')!

    const orTarget = { providerId: pOr.id, model: 'openai/gpt-image-2.6-sunburst' }
    const kouriTarget = { providerId: pKouri.id, model: 'gpt-image-2.6-sunburst' }

    await useStudioStore.getState().init()
    useStudioStore.getState().setSelectedTargets([orTarget])
    useStudioStore.getState().patchModelParams(orTarget, {
      ratio: '16:9',
      resolution: '2k',
      quality: 'high',
    })

    const fakeRunFloor1: GenerationRecord = {
      id: 'gen_floor_1',
      sessionId: useStudioStore.getState().activeSessionId,
      layerId: 'layer_1',
      prompt: 'test',
      refImageIds: [],
      markupAssetId: null,
      providerId: pKouri.id,
      providerName: 'kouri ai',
      model: 'gpt-image-2.6-sunburst',
      params: {
        ...useStudioStore.getState().getEffectiveModelParams(kouriTarget),
        ratio: '3:4',
        resolution: '1k',
        quality: 'low',
        n: 2,
      },
      status: 'success',
      error: null,
      outputImageIds: [],
      createdAt: 1000,
    }

    const fakeRunFloor2: GenerationRecord = {
      ...fakeRunFloor1,
      id: 'gen_floor_2',
      layerId: 'layer_2',
      params: {
        ...fakeRunFloor1.params,
        ratio: '1:1',
        resolution: '4k',
        quality: 'medium',
        n: 1,
      },
    }

    // 1) 点击 #01 楼 kouri ai 的参数摘要：参数落到底栏、切换激活渠道、展示常驻「已应用 + 撤销」条
    const res1 = useStudioStore.getState().applyRunParamsToModel(fakeRunFloor1, 1)
    expect(res1.ok).toBe(true)
    expect(useStudioStore.getState().appliedParamNotice?.runId).toBe('gen_floor_1')
    expect(useStudioStore.getState().appliedParamNotice?.layerIndex).toBe(1)
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).ratio).toBe('3:4')
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).resolution).toBe('1k')
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).n).toBe(2)

    // 2) 未手动改参数前继续点 #02 楼试采：保留最初 16:9 / 2k 基线，点一次撤销即可彻底回到最原初配置
    useStudioStore.getState().applyRunParamsToModel(fakeRunFloor2, 2)
    expect(useStudioStore.getState().appliedParamNotice?.runId).toBe('gen_floor_2')
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).ratio).toBe('1:1')
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).resolution).toBe('4k')

    useStudioStore.getState().undoAppliedRunParams()
    expect(useStudioStore.getState().appliedParamNotice).toBeNull()
    expect(useStudioStore.getState().getEffectiveModelParams(orTarget).ratio).toBe('16:9')
    expect(useStudioStore.getState().getEffectiveModelParams(orTarget).resolution).toBe('2k')
    expect(useStudioStore.getState().getEffectiveModelParams(orTarget).quality).toBe('high')
    expect(useStudioStore.getState().selectedTargets).toEqual([orTarget])

    // 3) 再次采用后，若用户下一次手动修改任意参数，提示条自动消失且保留新的手动改动
    useStudioStore.getState().applyRunParamsToModel(fakeRunFloor1, 1)
    expect(useStudioStore.getState().appliedParamNotice).not.toBeNull()
    useStudioStore.getState().patchModelParams(kouriTarget, { ratio: '2:3', size: '' })
    expect(useStudioStore.getState().appliedParamNotice).toBeNull()
    expect(useStudioStore.getState().getEffectiveModelParams(kouriTarget).ratio).toBe('2:3')

    // 4) 若历史出图的原渠道已删除，按模型命名自动兜底找到当前还在的同名渠道采用参数
    const deletedProviderRun: GenerationRecord = {
      ...fakeRunFloor1,
      id: 'gen_deleted_provider',
      providerId: 'p_deleted_old',
      providerName: 'old-relay',
      model: 'gpt-image-2.6-sunburst',
      params: {
        ...fakeRunFloor1.params,
        ratio: '4:3',
        resolution: '2k',
      },
    }
    const fallbackRes = useStudioStore.getState().applyRunParamsToModel(deletedProviderRun, 3)
    expect(fallbackRes.ok).toBe(true)
    expect(useStudioStore.getState().appliedParamNotice?.runId).toBe('gen_deleted_provider')
    expect(useStudioStore.getState().getEffectiveModelParams(orTarget).ratio).toBe('4:3')
  })

  it('scopes incoming layer reference commands strictly to targetLayerId without replaying onto newly focused or branched layers', async () => {
    // 复现路径：#08 聚焦时点选第 3 张参考图 -> 消费完毕 -> 删掉第 3 张生成 #09（2 张图）-> 点击聚焦 #09 / #10 不应再冒出 #08 的第 3 张图
    let queue: LayerRefCommand[] = []
    queue = enqueueLayerRefCommand(queue, {
      seq: 1,
      targetLayerId: 'layer_8',
      assetId: 'ref_3',
      action: 'add',
    })
    // 队列仅路由给 layer_8，layer_9 永远看不到
    expect(queue.filter((c) => c.targetLayerId === 'layer_8')).toHaveLength(1)
    expect(queue.filter((c) => c.targetLayerId === 'layer_9')).toHaveLength(0)

    // layer_8 消费后立刻清空，防止任何后续聚焦重放
    queue = consumeLayerRefCommands(queue, [1])
    expect(queue).toEqual([])

    // 连续粘贴两张参考图时，按顺序完整入队，不会互相覆盖
    queue = enqueueLayerRefCommand(queue, {
      seq: 2,
      targetLayerId: 'layer_9',
      assetId: 'ref_a',
      action: 'add',
    })
    queue = enqueueLayerRefCommand(queue, {
      seq: 3,
      targetLayerId: 'layer_9',
      assetId: 'ref_b',
      action: 'add',
    })
    expect(queue.map((c) => c.assetId)).toEqual(['ref_a', 'ref_b'])

    // 双击全屏触发 revert：若对应的 add 还在队内尚未消费，直接原地抵消
    queue = enqueueLayerRefCommand(queue, {
      seq: 4,
      targetLayerId: 'layer_9',
      assetId: 'ref_b',
      action: 'revert',
      targetSeq: 3,
    })
    expect(queue.map((c) => ({ seq: c.seq, assetId: c.assetId }))).toEqual([
      { seq: 2, assetId: 'ref_a' },
    ])

    // 已消费的 add 收到 revert 时，精准路由回原 targetLayerId
    queue = consumeLayerRefCommands(queue, [2])
    queue = enqueueLayerRefCommand(queue, {
      seq: 5,
      targetLayerId: 'layer_9',
      assetId: 'ref_a',
      action: 'revert',
      targetSeq: 2,
    })
    expect(queue).toEqual([
      {
        seq: 5,
        targetLayerId: 'layer_9',
        assetId: 'ref_a',
        action: 'revert',
        targetSeq: 2,
      },
    ])

    // 切换会话或删除层时，prune 自动清理失效目标指令；有效时保持引用不变
    const kept = pruneLayerRefCommands(queue, new Set(['layer_9', 'layer_10']))
    expect(kept).toBe(queue)
    expect(pruneLayerRefCommands(queue, new Set(['layer_10']))).toEqual([])

    // 端到端校验空层裂变：#08(3张) -> 删掉第3张生成 #09(2张) -> 改词生成 #10(严格沿用 #09 的 2 张)
    await useStudioStore.getState().init()
    const sessionId = useStudioStore.getState().activeSessionId
    useStudioStore.getState().setSelectedTargets([])

    const r1 = await useStudioStore.getState().generateInLayer({
      sessionId,
      prompt: 'initial 3 refs',
      refImageIds: ['ref_1', 'ref_2', 'ref_3'],
    })
    expect(r1.ok).toBe(true)

    const r2 = await useStudioStore.getState().generateInLayer({
      sessionId,
      prompt: 'removed 3rd ref',
      rootPrompt: 'initial 3 refs',
      refImageIds: ['ref_1', 'ref_2'],
    })
    expect(r2.ok).toBe(true)

    const r3 = await useStudioStore.getState().generateInLayer({
      sessionId,
      prompt: 'edited prompt on 2-ref layer',
      rootPrompt: 'initial 3 refs',
      refImageIds: ['ref_1', 'ref_2'],
    })
    expect(r3.ok).toBe(true)

    const derived = deriveSessionLayers(
      useStudioStore.getState().layers,
      useStudioStore.getState().generations,
      sessionId,
    )
    expect(derived.map((l) => l.refImageIds)).toEqual([
      ['ref_1', 'ref_2', 'ref_3'],
      ['ref_1', 'ref_2'],
      ['ref_1', 'ref_2'],
    ])
  })

  it('exposes protocol-safe common custom pixel size presets including 1536x1024 and 2560x1440', () => {
    const parsePx = (s: string) => {
      const [w, h] = s.split('x').map(Number)
      return { w, h, area: w * h }
    }

    // 1) GPT Image 2.6（OpenRouter）：包含 1536x1024 与 2560x1440 及 4K 档，且全部通过官方 16px / 8.29MP 校验
    const gptSchema = getModelParamSchema(
      { protocol: 'openrouter', baseURL: 'https://openrouter.ai/api/v1' },
      'openai/gpt-image-2.6-sunburst',
    )
    const gptSizeCtrl = gptSchema.controls.find((c) => c.key === 'size')
    expect(gptSizeCtrl?.kind).toBe('text')
    const gptPresets = gptSizeCtrl?.kind === 'text' ? gptSizeCtrl.presets || [] : []
    const gptValues = gptPresets.map((p) => p.value)
    expect(gptValues).toContain('1536x1024')
    expect(gptValues).toContain('2560x1440')
    expect(gptValues).toContain('3840x2160')
    for (const v of gptValues) {
      expect(validCustomGptImageSize(v)).toBe(true)
    }

    // 2) Seedream 5.0 Pro（单图上限 4.62MP）：包含 1536x1024 与 2560x1440，且不含超限 3840x2160
    const sdProSchema = getModelParamSchema(
      { protocol: 'openrouter', baseURL: 'https://openrouter.ai/api/v1' },
      'bytedance-seed/seedream-5.0-pro',
    )
    const sdProCtrl = sdProSchema.controls.find((c) => c.key === 'size')
    const sdProValues = sdProCtrl?.kind === 'text' ? (sdProCtrl.presets || []).map((p) => p.value) : []
    expect(sdProValues).toContain('1536x1024')
    expect(sdProValues).toContain('2560x1440')
    expect(sdProValues).not.toContain('3840x2160')
    for (const v of sdProValues) {
      const { area } = parsePx(v)
      expect(area).toBeGreaterThanOrEqual(921_600)
      expect(area).toBeLessThanOrEqual(4_624_220)
    }

    // 3) Seedream 5.0 Lite（单图下限 3.68MP）：包含 2560x1440，自动排除低于下限的 1536x1024
    const sdLiteSchema = getModelParamSchema(
      { protocol: 'openrouter', baseURL: 'https://openrouter.ai/api/v1' },
      'bytedance-seed/seedream-5.0-lite',
    )
    const sdLiteCtrl = sdLiteSchema.controls.find((c) => c.key === 'size')
    const sdLiteValues = sdLiteCtrl?.kind === 'text' ? (sdLiteCtrl.presets || []).map((p) => p.value) : []
    expect(sdLiteValues).toContain('2560x1440')
    expect(sdLiteValues).not.toContain('1536x1024')
    for (const v of sdLiteValues) {
      expect(parsePx(v).area).toBeGreaterThanOrEqual(3_686_400)
    }

    // 4) FLUX 1.1 Pro（最大边 1440）：自动限制在 1440 以内且 32px 对齐
    const flux11Schema = getModelParamSchema(
      { protocol: 'bfl', baseURL: 'https://api.bfl.ai' },
      'flux-pro-1.1',
    )
    const flux11Ctrl = flux11Schema.controls.find((c) => c.key === 'size')
    const flux11Values = flux11Ctrl?.kind === 'text' ? (flux11Ctrl.presets || []).map((p) => p.value) : []
    expect(flux11Values.length).toBeGreaterThan(0)
    for (const v of flux11Values) {
      const { w, h } = parsePx(v)
      expect(Math.max(w, h)).toBeLessThanOrEqual(1440)
      expect(w % 32).toBe(0)
      expect(h % 32).toBe(0)
    }
  })
})
