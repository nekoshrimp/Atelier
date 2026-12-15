import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyDomLocale, formatSessionTitle } from '@/lib/i18n'
import {
  ApiError,
  buildAuthHeaders,
  checkReplicateModelGuard,
  classifyMicrosoftMaiModel,
  classifyMiniMaxModel,
  clampGifDurationMs,
  clampGifFrames,
  clearCapabilitiesCache,
  clearReplicateVersionCache,
  computeImageSize,
  computeMaiOutputTokens,
  computeMiniMaxH3Dimensions,
  computeSeedreamSize,
  convertXaiTicksToUsd,
  createRecraftStyle,
  CURATED_MODELS,
  deleteMiniMaxFile,
  deleteRecraftStyle,
  deleteReplicateFile,
  enhanceMiniMaxH3Prompt,
  enhanceRecraftPrompt,
  estimateMiniMaxH3OutputTokens,
  extractBflMetadataSummary,
  extractDashScopeMetadataSummary,
  extractFalMetadataSummary,
  extractGeminiMetadataSummary,
  extractImagesFromPayload,
  extractMicrosoftMaiMetadataSummary,
  extractMiniMaxMetadataSummary,
  extractRecraftMetadataSummary,
  extractReplicateMetadataSummary,
  extractResponsesUsageSummary,
  extractRevisedPromptFromPayload,
  extractSeedreamMetadataSummary,
  extractXaiMetadataSummary,
  fetchOpenRouterCapabilities,
  fetchProviderModels,
  findIsolatedModelSpec,
  formatFlux3InlineBboxPrompt,
  formatReplicateRuntimeError,
  formatSeedreamBboxTag,
  formatSeedreamPointTag,
  formatXaiImageRefTag,
  generateImages,
  getAllowedRecraftPixelSizes,
  getDashScopeRegion,
  getFalBaseEndpointId,
  getMiniMaxMPlanRemains,
  getModelParamSchema,
  getOpenAiDataResidencyRegion,
  getRecraftStyle,
  getRecraftUserMe,
  getVertexAiLocation,
  getVolcengineRegion,
  GIF_MAX_DURATION_MS,
  GIF_MAX_FRAMES,
  isBflDeliveryUrl,
  isBflEuUrl,
  isBflLegacyDirectHostUrl,
  isBflNonExistentHostUrl,
  isBflUrl,
  isBflUsUrl,
  isDashScopeCodingOrTokenPlanUrl,
  isDashScopeTrialUrl,
  isFalBackupHostUrl,
  isFalMediaUrl,
  isFalQueueUrl,
  isFalRealtimeOnlyModel,
  isFalUrl,
  isGeminiDevApiV1Url,
  isGoogleInteractionsEndpoint,
  isGptImage26,
  isKnownCorsBlockedOfficialUrl,
  isMicrosoftFoundryUrl,
  isMicrosoftMaiEndpointUrl,
  isMiniMaxCdnUrl,
  isMiniMaxChinaUrl,
  isMiniMaxContextIrEndpointUrl,
  isMiniMaxDeprecatedChatUrl,
  isMiniMaxGlobalUrl,
  isMiniMaxLegacyEndpointUrl,
  isMiniMaxUrl,
  isNanoBanana3,
  isOpenRouterRegionalUrl,
  isOpenRouterUrl,
  isRecraftCdnUrl,
  isRecraftUrl,
  isReplicateDeliveryUrl,
  isReplicateUnofficialModel,
  isReplicateUrl,
  isVercelAiGatewayUrl,
  isVolcengineArkUrl,
  isVolcengineCodingUrl,
  isVolcenginePlanUrl,
  isXaiOfficialUrl,
  isXaiUrl,
  isXaiUsRegionalUrl,
  listRecraftBasicStyles,
  listRecraftStyles,
  MAI_15K_PIXEL_MAP,
  MAI_1K_PIXEL_MAP,
  MAI_2K_PIXEL_MAP,
  normalizeMicrosoftMaiBaseUrl,
  normalizeMiniMaxBaseUrl,
  normalizeMiniMaxOriginRoot,
  normalizeRecraftNativeModel,
  parseBflSampleExpiry,
  parseDashScopeColorPalette,
  parseFalBoundingBoxes,
  parseMiniMaxCountField,
  parseRecraftOutpaintExpand,
  parseRecraftTextLayout,
  parseSseEventStreamPayload,
  PROTOCOLS,
  RECRAFT_1K_PIXEL_SIZES,
  RECRAFT_2K_PRO_PIXEL_SIZES,
  RECRAFT_V2_RASTER_STYLE_NAMES,
  RECRAFT_V2_V3_PIXEL_SIZES,
  RECRAFT_V2_VECTOR_STYLE_NAMES,
  RECRAFT_V3_RASTER_STYLE_NAMES,
  RECRAFT_V3_VECTOR_STYLE_NAMES,
  requestJson,
  resolveFalEditModelPath,
  resolveMicrosoftMaiPixelDimensions,
  toOpenAiCompatibleMaiUsage,
  validateMicrosoftMaiDimensions,
  resolveImageEndpoint,
  resolveModelsEndpoint,
  resolveProtocol,
  rewriteFalQueueUrlHost,
  sanitizeModelParamsPatch,
  summarizeModelParams,
  supportsPromptlessTask,
  testProviderConnection,
  toBlob,
  uploadFileToFalCdnV3,
  uploadMiniMaxFile,
  uploadReplicateFile,
  validateMiniMaxH3AspectRatio,
  validateMiniMaxH3B64Budget,
  validateMiniMaxH3CustomSize,
  validateMiniMaxLegacyCustomSize,
  validateRecraftColorPalette,
  validateRecraftSizeForModel,
  validCustomGptImageSize,
  type SseProgressEvent,
} from './index'
import { imageMimeFromBytes } from '@/storage/imageMeta'
import { PROVIDER_QUICK_TEMPLATES } from '@/storage/providers'
import { DEFAULT_GENERATION_PARAMS, type ProviderConfig } from '@/types/studio'

function makeProvider(overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    id: 'p1',
    name: 'Test',
    baseURL: 'https://api.openai.com/v1',
    apiKey: 'sk-test',
    protocol: 'auto',
    authMode: 'auto',
    endpointMode: 'auto',
    editEndpoint: '',
    modelsEndpoint: '',
    requestTimeoutMs: 180000,
    extraOptions: '',
    models: ['gpt-image-2.6-sunburst'],
    ...overrides,
  }
}

describe('protocol resolution and endpoints', () => {
  it('auto-detects major providers by hostname', () => {
    expect(resolveProtocol(makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }))).toBe('openrouter')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' }))).toBe('google-gemini')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://ws123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' }))).toBe('dashscope')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }))).toBe('volcengine')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://api.bfl.ai/v1' }))).toBe('bfl')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://fal.run' }))).toBe('fal')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://relay.example.com/v1/chat/completions' }))).toBe('chat-image')
  })

  it('resolves generate & edit endpoints accurately and preserves full endpoints', () => {
    const openai = makeProvider()
    expect(resolveImageEndpoint(openai, 'gpt-image-2.6-sunburst', false)).toBe(
      'https://api.openai.com/v1/images/generations',
    )
    expect(resolveImageEndpoint(openai, 'gpt-image-2.6-sunburst', true)).toBe(
      'https://api.openai.com/v1/images/edits',
    )

    const openrouter = makeProvider({ baseURL: 'https://openrouter.ai/api/v1' })
    expect(resolveImageEndpoint(openrouter, 'openai/gpt-image-2.6-sunburst', true)).toBe(
      'https://openrouter.ai/api/v1/images',
    )
    expect(resolveModelsEndpoint(openrouter)).toBe('https://openrouter.ai/api/v1/images/models')

    const gemini = makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' })
    expect(resolveImageEndpoint(gemini, 'gemini-3-pro-image-preview', false)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image-preview:generateContent',
    )
    expect(resolveImageEndpoint(gemini, 'imagen-4.0-generate-001', false)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/imagen-4.0-generate-001:predict',
    )

    const fullCustom = makeProvider({
      baseURL: 'https://gateway.test/private/draw?api-version=2026-10',
      endpointMode: 'full',
    })
    expect(resolveImageEndpoint(fullCustom, 'any', false)).toBe(
      'https://gateway.test/private/draw?api-version=2026-10',
    )
  })

  it('builds auth headers per provider and explicit authMode', () => {
    expect(buildAuthHeaders(makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' }))).toEqual({
      'x-goog-api-key': 'sk-test',
    })
    expect(buildAuthHeaders(makeProvider({ baseURL: 'https://myres.openai.azure.com/openai' }))).toEqual({
      'api-key': 'sk-test',
    })
    expect(buildAuthHeaders(makeProvider({ baseURL: 'https://fal.run' }))).toEqual({
      Authorization: 'Key sk-test',
    })
    expect(buildAuthHeaders(makeProvider({ baseURL: 'https://api.bfl.ai/v1' }))).toEqual({
      'x-key': 'sk-test',
    })
  })
})

describe('GPT Image 2.6 sizing and payload extraction', () => {
  it('recognizes 2.6 variants and computes 16px-aligned 4K dimensions', () => {
    expect(isGptImage26('openai/gpt-image-2.6-sunburst')).toBe(true)
    expect(isGptImage26('gpt-image-2.6-flare-2026-11')).toBe(true)
    expect(isGptImage26('gpt-image-2.5-sunburst')).toBe(false)

    expect(computeImageSize('16:9', '4k', 'gpt-image-2.6-sunburst')).toBe('3840x2160')
    expect(computeImageSize('9:16', '4k', 'gpt-image-2.6-sunburst')).toBe('2160x3840')
    expect(computeImageSize('1:1', '4k', 'gpt-image-2.6-sunburst')).toBe('2880x2880')
    expect(computeImageSize('2:1', '4k', 'gpt-image-2.6-sunburst')).toBe('3840x1920')
    expect(validCustomGptImageSize('3840x2160')).toBe(true)
    expect(validCustomGptImageSize('4096x4096')).toBe(false)
  })

  it('extracts images from all major provider response formats', () => {
    expect(extractImagesFromPayload({ data: [{ b64_json: 'AAAA' }] }, 'webp')).toEqual([
      { kind: 'dataUrl', value: 'data:image/webp;base64,AAAA' },
    ])
    expect(
      extractImagesFromPayload({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'BBBB' } }] } }],
      }),
    ).toEqual([{ kind: 'dataUrl', value: 'data:image/jpeg;base64,BBBB' }])
    expect(
      extractImagesFromPayload({
        output: [{ type: 'image_generation_call', result: 'CCCC', output_format: 'png' }],
      }),
    ).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,CCCC' }])
    expect(
      extractImagesFromPayload({
        choices: [{ message: { content: 'Here you go ![img](https://cdn.test/pic.png)' } }],
      }),
    ).toEqual([{ kind: 'url', value: 'https://cdn.test/pic.png' }])
    expect(extractImagesFromPayload({ result: { sample: 'https://bfl.test/out.jpg' } })).toEqual([
      { kind: 'url', value: 'https://bfl.test/out.jpg' },
    ])
  })

  it('sniffs real MIME type from magic bytes', () => {
    const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(imageMimeFromBytes(pngHead, 'image/gif')).toBe('image/png')
    const gifHead = new TextEncoder().encode('GIF89a...')
    expect(imageMimeFromBytes(gifHead, 'image/png')).toBe('image/gif')
  })

  it('produces independent model-specific parameter schemas without cross-contaminating specs', () => {
    applyDomLocale('zh')
    const openai = makeProvider()
    const s26 = getModelParamSchema(openai, 'gpt-image-2.6-sunburst')
    expect(s26.sizeMode).toBe('ratio-res')
    expect(s26.supportsImage26Extras).toBe(true)
    expect(summarizeModelParams(s26, { ...s26.defaults, ratio: '16:9', resolution: '2k' })).toBe(
      '16:9 · 2K',
    )

    const dalle3 = getModelParamSchema(openai, 'dall-e-3')
    expect(dalle3.sizeMode).toBe('fixed-sizes')
    expect(dalle3.maxCount).toBe(1)
    expect(summarizeModelParams(dalle3, dalle3.defaults)).toBe('1024x1024 · STANDARD · vivid')

    const gpt15 = getModelParamSchema(openai, 'gpt-image-1.5')
    expect(gpt15.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['background', 'inputFidelity', 'moderation', 'outputCompression']),
    )
    // 选透明底时若当前格式为 jpeg，自动联动修正为 png
    expect(
      sanitizeModelParamsPatch(
        gpt15,
        { ...gpt15.defaults, outputFormat: 'jpeg' },
        { background: 'transparent' },
      ),
    ).toEqual({ background: 'transparent', outputFormat: 'png' })

    const gemini = getModelParamSchema(
      makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' }),
      'gemini-3-pro-image-preview',
    )
    expect(gemini.sizeMode).toBe('ratio-res')
    expect(gemini.maxCount).toBe(1)
    expect(gemini.supportsImage26Extras).toBe(false)

    // Gemini 3.1 Flash Image 支持 8:1 超宽比例；Lite 版仅锁 1K
    const gemini31 = getModelParamSchema(
      makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      'google/gemini-3.1-flash-image-preview',
    )
    expect(gemini31.ratios).toContain('8:1')
    expect(gemini31.resolutions).toContain('512')

    const geminiLite = getModelParamSchema(
      makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      'google/gemini-3.1-flash-lite-image',
    )
    expect(geminiLite.resolutions).toEqual(['1k'])

    // Seedream 5.0 Pro (1K/1.5K/2K) vs 5.0 Lite (2K/3K/4K + 组图 + 联网搜索)
    const volc = makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' })
    const seedream5Pro = getModelParamSchema(volc, 'doubao-seedream-5-0-pro')
    expect(seedream5Pro.adapted).toBe(true)
    expect(seedream5Pro.resolutions).toEqual(['1k', '1.5k', '2k'])
    const seedream5Lite = getModelParamSchema(volc, 'doubao-seedream-5-0-lite')
    expect(seedream5Lite.resolutions).toEqual(['2k', '3k', '4k'])
    expect(seedream5Lite.controls.map((c) => c.key)).toContain('sequentialMode')
    expect(computeSeedreamSize('16:9', '2k')).toBe('2848x1600')
    expect(computeSeedreamSize('16:9', '2k', 'v5-gen')).toBe('2816x1584')

    // FLUX 1.1 Pro Ultra 支持 Raw 真实摄影开关
    const bflUltra = getModelParamSchema(
      makeProvider({ baseURL: 'https://api.bfl.ai/v1' }),
      'flux-pro-1.1-ultra',
    )
    expect(bflUltra.controls.map((c) => c.key)).toContain('raw')

    const customModel = getModelParamSchema(openai, 'my-custom-lora-v9')
    expect(customModel.adapted).toBe(false)
    expect(summarizeModelParams(customModel, customModel.defaults)).toBe('未适配')
    expect(
      summarizeModelParams(customModel, {
        ...customModel.defaults,
        extraOptions: '{"steps": 28}',
      }),
    ).toBe('未适配 · 自定义 JSON')

    // 切换到英文模式后，参数面板 schema、摘要胶囊与默认会话名即时切换为英文
    applyDomLocale('en')
    const customEn = getModelParamSchema(openai, 'my-custom-lora-v9')
    expect(customEn.familyLabel).toBe('Unadapted (Raw JSON)')
    expect(summarizeModelParams(customEn, customEn.defaults)).toBe('Unadapted')
    expect(
      summarizeModelParams(customEn, {
        ...customEn.defaults,
        extraOptions: '{"steps": 28}',
      }),
    ).toBe('Unadapted · JSON')

    const bananaEn = getModelParamSchema(
      makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' }),
      'gemini-nano-banana-3',
    )
    expect(
      summarizeModelParams(bananaEn, {
        ...bananaEn.defaults,
        ratio: '16:9',
        resolution: '4k',
        background: 'transparent',
        imageTask: 'UPSCALE',
        groundingSearch: true,
      }),
    ).toBe('16:9 · 4K · Transp · Upscale · Web')
    expect(formatSessionTitle('新会话')).toBe('New Session')

    applyDomLocale('zh')
    expect(formatSessionTitle('New Session')).toBe('新会话')
  })
})

describe('per-provider wire serialization of special model parameters', () => {
  beforeEach(() => {
    applyDomLocale('zh')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('serializes GPT Image 1.5 input_fidelity, background=transparent, moderation, and omits input_fidelity on 2.6', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init || {} })
        return new Response(JSON.stringify({ data: [{ b64_json: 'AAAA' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    const refBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    const openai = makeProvider()

    await generateImages({
      provider: openai,
      model: 'gpt-image-1.5',
      prompt: '换成赛博朋克背景',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 1024, height: 1024 }],
      params: {
        background: 'transparent',
        outputFormat: 'jpeg', // 应自动纠偏为 png
        inputFidelity: 'high',
        moderation: 'low',
      },
    })

    expect(calls[0].url).toBe('https://api.openai.com/v1/images/edits')
    const form15 = calls[0].init.body as FormData
    expect(form15.get('background')).toBe('transparent')
    expect(form15.get('output_format')).toBe('png')
    expect(form15.get('input_fidelity')).toBe('high')
    expect(form15.get('moderation')).toBe('low')

    // 01 §1.3.1 & R4 & R8：GPT Image 2.6 支持光栅参考图 edits + SVG 矢量输出（仅禁止 SVG/GIF 作为输入参考图），且严格省略 1.x 的 input_fidelity
    await generateImages({
      provider: openai,
      model: 'gpt-image-2.6-sunburst',
      prompt: '转矢量图',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 1024, height: 1024 }],
      params: { outputFormat: 'svg', inputFidelity: 'high' },
    })
    const form26Svg = calls[1].init.body as FormData
    expect(calls[1].url).toBe('https://api.openai.com/v1/images/edits')
    expect(form26Svg.get('output_format')).toBe('svg')
    expect(form26Svg.get('input_fidelity')).toBeNull()

    await expect(
      generateImages({
        provider: openai,
        model: 'gpt-image-2.6-sunburst',
        prompt: '编辑已有矢量',
        refImages: [{ blob: new Blob(['<svg/>'], { type: 'image/svg+xml' }), mime: 'image/svg+xml' }],
        params: { outputFormat: 'svg' },
      }),
    ).rejects.toThrow(/PNG \/ JPEG \/ WebP|SVG/)
  })

  it('serializes Volcengine Seedream pixel ratios, watermark, sequential mode, and BFL raw/safety_tolerance', async () => {
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body || '{}')))
        return new Response(JSON.stringify({ data: [{ b64_json: 'BBBB' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    await generateImages({
      provider: makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }),
      model: 'doubao-seedream-5-0-lite',
      prompt: '分镜故事板',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '2k',
        watermark: false,
        sequentialMode: 'auto',
        maxImages: 6,
        seed: 777,
      },
    })

    expect(bodies[0]).toMatchObject({
      model: 'doubao-seedream-5-0-lite',
      size: '2848x1600',
      watermark: false,
      sequential_image_generation: 'auto',
      sequential_image_generation_options: { max_images: 6 },
    })
    // Seedream 4.0+/5.0+ 官方已废弃 seed，不得误发
    expect(bodies[0].seed).toBeUndefined()
    expect(bodies[0].n).toBeUndefined()

    await generateImages({
      provider: makeProvider({ baseURL: 'https://api.bfl.ai/v1' }),
      model: 'flux-pro-1.1-ultra',
      prompt: '街头纪实人像',
      refImages: [],
      params: {
        ratio: '3:2',
        raw: true,
        promptExtend: false,
        safetyTolerance: 5,
        seed: 42,
      },
    })

    expect(bodies[1]).toMatchObject({
      aspect_ratio: '3:2',
      raw: true,
      prompt_upsampling: false,
      safety_tolerance: 5,
      seed: 42,
    })
  })

  it('adapts Gemini Nano Banana 3 with native 8K, RGBA transparency, thinkingLevel, SVG_LAYERING, UPSCALE, googleSearch, and BASE_IMAGE/MASK editing', async () => {
    expect(isNanoBanana3('gemini-nano-banana-3')).toBe(true)
    expect(isNanoBanana3('google/gemini-nano-banana-3')).toBe(true)
    expect(isNanoBanana3('fal-ai/nano-banana-3')).toBe(true)
    expect(isNanoBanana3('gemini-nano-banana-2.1')).toBe(false)

    const geminiProvider = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    })
    const schema = getModelParamSchema(geminiProvider, 'gemini-nano-banana-3')
    expect(schema.adapted).toBe(true)
    expect(schema.resolutions).toEqual(['1k', '2k', '4k', '8k'])
    expect(schema.ratios).toEqual(expect.arrayContaining(['16:9', '8:1', '1:8', '4:1']))
    expect(schema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['background', 'thinkingLevel', 'imageTask', 'groundingSearch']),
    )

    // 切到 UPSCALE 时若分辨率为 1K 自动升档到 4K，且自动关闭冲突的搜索接地
    expect(
      sanitizeModelParamsPatch(
        schema,
        { ...schema.defaults, resolution: '1k', groundingSearch: true },
        { imageTask: 'UPSCALE' },
      ),
    ).toEqual({ imageTask: 'UPSCALE', resolution: '4k', groundingSearch: false })

    // fal.ai 在带参考图时自动切到 /edit 端点
    const falProvider = makeProvider({ baseURL: 'https://fal.run' })
    expect(resolveImageEndpoint(falProvider, 'fal-ai/nano-banana-3', false)).toBe(
      'https://fal.run/fal-ai/nano-banana-3',
    )
    expect(resolveImageEndpoint(falProvider, 'fal-ai/nano-banana-3', true)).toBe(
      'https://fal.run/fal-ai/nano-banana-3/edit',
    )

    // 无参考图直接请求 UPSCALE 应被前置拦截
    await expect(
      generateImages({
        provider: geminiProvider,
        model: 'gemini-nano-banana-3',
        prompt: '',
        refImages: [],
        params: { imageTask: 'UPSCALE', resolution: '4k' },
      }),
    ).rejects.toThrow(/参考底图/)

    const sentCalls: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sentCalls.push({
          url: String(input),
          body: JSON.parse(String(init?.body || '{}')),
        })
        // 模拟 SVG_LAYERING 同时返回可编辑 SVG 矢量与合并 PNG 预览两个 inlineData part
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'image/svg+xml',
                        data: btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
                      },
                    },
                    {
                      inlineData: {
                        mimeType: 'image/png',
                        data: 'AAAA',
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 构造合法的 1x1 PNG 字节头用于通过参考图与蒙版同尺寸校验
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const baseBlob = new Blob([png1x1], { type: 'image/png' })
    const maskBlob = new Blob([png1x1], { type: 'image/png' })

    // 官方互斥规则：SVG_LAYERING / UPSCALE 不能与二值 MASK 或 Google 搜索接地同传
    await expect(
      generateImages({
        provider: geminiProvider,
        model: 'gemini-nano-banana-3',
        prompt: '分层矢量海报',
        refImages: [{ blob: baseBlob, mime: 'image/png', width: 1, height: 1 }],
        markup: { blob: maskBlob, mime: 'image/png', width: 1, height: 1 },
        params: { imageTask: 'SVG_LAYERING' },
      }),
    ).rejects.toThrow(/MASK/)

    await expect(
      generateImages({
        provider: geminiProvider,
        model: 'gemini-nano-banana-3',
        prompt: '超分',
        refImages: [{ blob: baseBlob, mime: 'image/png', width: 1, height: 1 }],
        params: { imageTask: 'UPSCALE', groundingSearch: true },
      }),
    ).rejects.toThrow(/接地|grounding/i)

    // 1) 合法的 SVG_LAYERING（不带 MASK / 不带搜索接地）同时提取 SVG + PNG
    const svgRes = await generateImages({
      provider: geminiProvider,
      model: 'gemini-nano-banana-3',
      prompt: '输出分层矢量机械表海报',
      refImages: [{ blob: baseBlob, mime: 'image/png', width: 1, height: 1 }],
      params: {
        ratio: '16:9',
        resolution: '8k',
        background: 'transparent',
        thinkingLevel: 'high',
        imageTask: 'SVG_LAYERING',
        seed: 2026,
      },
    })

    expect(sentCalls[0].url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent',
    )
    expect(sentCalls[0].body).toMatchObject({
      generationConfig: {
        imageConfig: {
          aspectRatio: '16:9',
          imageSize: '8K',
          background: 'TRANSPARENT',
          task: 'SVG_LAYERING',
        },
        thinkingConfig: {
          thinkingLevel: 'HIGH',
        },
      },
    })
    // 官方强制规则：Nano Banana 3 严禁携带 seed 等采样参数
    expect((sentCalls[0].body.generationConfig as Record<string, unknown>).seed).toBeUndefined()
    expect(svgRes.images).toHaveLength(2)
    expect(svgRes.images[0].value).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(svgRes.images[1].value).toMatch(/^data:image\/png;base64,/)

    // 2) 标准编辑带二值 BASE_IMAGE / MASK + Google 搜索接地正常发出
    await generateImages({
      provider: geminiProvider,
      model: 'gemini-nano-banana-3',
      prompt: '把遮罩区域替换成透明水晶机械表',
      refImages: [{ blob: baseBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: maskBlob, mime: 'image/png', width: 1, height: 1 },
      params: {
        ratio: '16:9',
        resolution: '4k',
        groundingSearch: true,
      },
    })
    expect(sentCalls[1].body.tools).toEqual([{ googleSearch: {} }])
    const sentParts = (
      (sentCalls[1].body.contents as { parts: Record<string, unknown>[] }[])[0] || {}
    ).parts
    expect(sentParts[0]).toMatchObject({ imageMetadata: { referenceType: 'BASE_IMAGE' } })
    expect(sentParts[1]).toMatchObject({ imageMetadata: { referenceType: 'MASK' } })
  })

  it('covers OpenAI 2.0 transparent bg, 16-frame GIF cap, non-2.6 alpha mask, deduped FormData, and responses-image 2.6 fields', async () => {
    expect(GIF_MAX_FRAMES).toBe(16)
    const openai = makeProvider()

    // 01 §1.2 & §1.3.3：Pure gpt-image-2 (2.0) supports background='transparent' in preview (with png/webp)
    const s20 = getModelParamSchema(openai, 'gpt-image-2')
    const bg20 = s20.controls.find((c) => c.key === 'background')
    expect(bg20?.kind === 'pills' && bg20.options.map((o) => o.value)).toContain('transparent')

    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const baseBlob = new Blob([png1x1], { type: 'image/png' })
    const overlayBlob = new Blob([png1x1], { type: 'image/png' })

    const calls: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), body: init?.body })
        return new Response(JSON.stringify({ data: [{ b64_json: 'AAAA' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    // 1) Pure gpt-image-2 (2.0) editing: sends traditional `mask` (never `markup`), omits `input_fidelity`, and Extra JSON overrides `size` without duplicate FormData keys
    await generateImages({
      provider: openai,
      model: 'gpt-image-2',
      prompt: '局部替换天空',
      refImages: [{ blob: baseBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: overlayBlob, mime: 'image/png', width: 1, height: 1 },
      params: {
        ratio: '1:1',
        resolution: '1k',
        inputFidelity: 'high',
        n: 1,
        extraOptions: '{"size": "1536x1024", "n": 2}',
      },
    })
    const editForm = calls[0].body as FormData
    expect(editForm.get('mask')).toBeTruthy()
    expect(editForm.get('markup')).toBeNull()
    expect(editForm.get('input_fidelity')).toBeNull()
    expect(editForm.getAll('size')).toEqual(['1536x1024'])
    expect(editForm.getAll('n')).toEqual(['2'])

    // 2) responses-image with gpt-image-2.6 text-to-image GIF puts host model at top level, image model in tools[0].model, preserves size, clamps frame_count to 16, forwards complexity/action/safety_identifier, and strictly omits illegal tool.n / tool.seed
    await generateImages({
      provider: makeProvider({ protocol: 'responses-image' }),
      model: 'gpt-image-2.6-flare',
      prompt: '像素猫眨眼动图',
      refImages: [],
      params: {
        size: '512x512',
        outputFormat: 'gif',
        complexity: 'high',
        responsesHostModel: 'gpt-6.2-sol',
        responsesAction: 'generate',
        safetyIdentifier: 'user_hash_neko',
        frameCount: 48,
        frameDurationMs: 120,
        n: 2,
        seed: 99,
      },
    })
    const respBody = JSON.parse(String(calls[1].body))
    expect(respBody.model).toBe('gpt-6.2-sol')
    expect(respBody.safety_identifier).toBe('user_hash_neko')
    expect(respBody.tools[0]).toMatchObject({
      type: 'image_generation',
      model: 'gpt-image-2.6-flare',
      action: 'generate',
      size: '512x512',
      output_format: 'gif',
      complexity: 'high',
      frame_count: 16,
      frame_duration_ms: 120,
    })
    expect(respBody.tools[0].n).toBeUndefined()
    expect(respBody.tools[0].seed).toBeUndefined()
    expect(respBody.tools[0].safety_identifier).toBeUndefined()
    expect(respBody.tools[0].input_fidelity).toBeUndefined()
  })

  it('fixes Gemini 2.5 Flash Image imageSize leak, Imagen 4 compressionQuality, xAI JSON edits & quality, Seedream optimize_prompt, DashScope native AIGC, FLUX.2/3 width/height/10-refs, Recraft V4, DeepInfra multipart edits, OpenRouter fallback/merge, and 16px alignment', async () => {
    // 1) Global 16px alignment for non-custom ratio pixel calculations (no odd 1024x683)
    expect(computeImageSize('3:2', '1k', 'flux-dev')).toBe('1024x688')

    // 2) Gemini 2.5 Flash Image on native google-gemini has no resolutions and never leaks imageSize
    const geminiNative = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    })
    const g25Schema = getModelParamSchema(geminiNative, 'gemini-2.5-flash-image')
    expect(g25Schema.resolutions).toEqual([])

    // 3) xAI Grok Imagine 2.0 qualities exclude 'high'
    const xaiProvider = makeProvider({ baseURL: 'https://api.x.ai/v1' })
    const grokSchema = getModelParamSchema(xaiProvider, 'grok-imagine-image-2.0')
    expect(grokSchema.qualities.map((q) => q.value)).toEqual(['', 'auto', 'low', 'medium'])

    // 4) DashScope Qwen Image 3.0 natively supports n=1..6, and FLUX.2 Flex exposes steps & guidance
    const dashNative = makeProvider({ baseURL: 'https://dashscope.aliyuncs.com/api/v1' })
    expect(getModelParamSchema(dashNative, 'qwen-image-3.0-pro').maxCount).toBe(6)
    expect(resolveImageEndpoint(dashNative, 'wan2.7-image-pro', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    const dashCompat = makeProvider({
      baseURL: 'https://ws1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    })
    // qwen-image 全系自动升级走原生 multimodal-generation，仅当 endpointMode='full' 显式钉死兼容路径时保留原 URL
    expect(resolveImageEndpoint(dashCompat, 'qwen-image-3.0', false)).toBe(
      'https://ws1.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    const dashPinnedCompat = makeProvider({
      baseURL: 'https://ws1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations',
      endpointMode: 'full',
    })
    expect(resolveImageEndpoint(dashPinnedCompat, 'qwen-image-3.0', false)).toBe(
      'https://ws1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations',
    )

    const bflProvider = makeProvider({ baseURL: 'https://api.bfl.ai/v1' })
    const flexSchema = getModelParamSchema(bflProvider, 'flux-2-flex')
    expect(flexSchema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['steps', 'guidanceScale']),
    )

    // 5) DashScope choices[].message.content[].image & output.choices extraction
    expect(
      extractImagesFromPayload({
        output: {
          choices: [{ message: { content: [{ image: 'https://dash.test/wan27.png' }] } }],
        },
      }),
    ).toEqual([{ kind: 'url', value: 'https://dash.test/wan27.png' }])

    const png1x1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const calls: { url: string; method: string; body: unknown }[] = []

    clearCapabilitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        calls.push({ url, method, body: init?.body })
        // Simulate OpenRouter capability discovery endpoint 503 failure to verify graceful fallback
        if (url.endsWith('/endpoints')) {
          return new Response('Service Unavailable', { status: 503 })
        }
        if (url.includes('multimodal-generation/generation')) {
          return new Response(
            JSON.stringify({
              output: {
                choices: [{ message: { content: [{ image: 'data:image/png;base64,AAAA' }] } }],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({ data: [{ b64_json: 'AAAA' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    // Gemini 2.5 Flash Image wire payload omits imageSize even if resolution was passed
    await generateImages({
      provider: geminiNative,
      model: 'gemini-2.5-flash-image',
      prompt: '水彩小猫',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k' },
    })
    const g25Body = JSON.parse(String(calls.at(-1)!.body))
    expect(g25Body.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9' })

    // Imagen 4 on Vertex AI sends outputOptions (compressionQuality) + sampleImageSize; AI Studio sends imageSize and omits Vertex-only outputOptions
    const vertexImagen = makeProvider({
      baseURL:
        'https://us-central1-aiplatform.googleapis.com/v1/projects/demo/locations/us-central1/publishers/google',
    })
    await generateImages({
      provider: vertexImagen,
      model: 'imagen-4.0-generate-001',
      prompt: '雪山日出',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k', outputFormat: 'jpeg', outputCompression: 85 },
    })
    const imagenBody = JSON.parse(String(calls.at(-1)!.body))
    expect(imagenBody.parameters.sampleImageSize).toBe('2K')
    expect(imagenBody.parameters.outputOptions).toEqual({
      mimeType: 'image/jpeg',
      compressionQuality: 85,
    })

    await generateImages({
      provider: geminiNative,
      model: 'imagen-4.0-generate-001',
      prompt: '雪山日出',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k', outputFormat: 'jpeg', outputCompression: 85 },
    })
    const aiStudioImagenBody = JSON.parse(String(calls.at(-1)!.body))
    expect(aiStudioImagenBody.parameters.imageSize).toBe('2K')
    expect(aiStudioImagenBody.parameters.outputOptions).toBeUndefined()

    // xAI /v1/images/edits sends application/json with image.url + aspect_ratio + resolution (NOT FormData)
    await generateImages({
      provider: xaiProvider,
      model: 'grok-imagine-image-2.0',
      prompt: '改成夜景霓虹',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: '19.5:9', resolution: '2k', quality: 'medium' },
    })
    const xaiCall = calls.at(-1)!
    expect(xaiCall.url).toBe('https://api.x.ai/v1/images/edits')
    expect(typeof xaiCall.body).toBe('string')
    const xaiBody = JSON.parse(String(xaiCall.body))
    expect(xaiBody).toMatchObject({
      model: 'grok-imagine-image-2.0',
      aspect_ratio: '19.5:9',
      resolution: '2k',
      quality: 'medium',
      image: { type: 'image_url' },
    })
    expect(xaiBody.size).toBeUndefined()

    // Volcengine Seedream 5.5 transparent background + 5.0 Lite optimize_prompt_options + sequential disabled (5.0 Lite omits transparent bg)
    await generateImages({
      provider: makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }),
      model: 'doubao-seedream-5-5',
      prompt: '贴纸角色',
      refImages: [],
      params: {
        ratio: '1:1',
        resolution: '2k',
        background: 'transparent',
        optimizePromptMode: 'standard',
      },
    })
    expect(JSON.parse(String(calls.at(-1)!.body))).toMatchObject({
      background: 'transparent',
      optimize_prompt_options: { mode: 'standard' },
    })

    await generateImages({
      provider: makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }),
      model: 'doubao-seedream-5-0-lite',
      prompt: '单图模式',
      refImages: [],
      params: {
        ratio: '1:1',
        resolution: '2k',
        background: 'transparent',
        optimizePromptMode: 'standard',
        sequentialMode: 'disabled',
      },
    })
    const liteBody = JSON.parse(String(calls.at(-1)!.body))
    expect(liteBody).toMatchObject({
      optimize_prompt_options: { mode: 'standard' },
      sequential_image_generation: 'disabled',
    })
    expect(liteBody.background).toBeUndefined()

    // DashScope native multimodal-generation with multi-reference images & asterisk size
    await generateImages({
      provider: dashNative,
      model: 'qwen-image-3.0-pro',
      prompt: '融合两张设定图',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: { size: '1664x928', promptExtend: true, watermark: false },
    })
    const dashBody = JSON.parse(String(calls.at(-1)!.body))
    expect(dashBody.input.messages[0].content).toHaveLength(3)
    expect(dashBody.parameters).toMatchObject({
      size: '1664*928',
      prompt_extend: true,
      watermark: false,
    })

    // BFL FLUX.2: 16px-aligned width/height + up to 8 reference images (input_image .. input_image_6)
    const sixRefs = Array.from({ length: 6 }, () => ({ blob: refBlob, mime: 'image/png' }))
    await generateImages({
      provider: bflProvider,
      model: 'flux-2-pro',
      prompt: '六角色群像',
      refImages: sixRefs,
      params: { ratio: '16:9', resolution: '2k' },
    })
    const bfl2Body = JSON.parse(String(calls.at(-1)!.body))
    expect(bfl2Body.width % 16).toBe(0)
    expect(bfl2Body.height % 16).toBe(0)
    expect(bfl2Body.input_image).toBeTruthy()
    expect(bfl2Body.input_image_6).toBeTruthy()

    // BFL FLUX 3: native resolution tier (768sq / 1.5k / match_input) + images[] array (up to 10)
    const flux3Schema = getModelParamSchema(bflProvider, 'flux-3-image')
    expect(flux3Schema.resolutions).toEqual(['768sq', '1k', '1.5k', '2k', '4k', 'match_input'])
    await generateImages({
      provider: bflProvider,
      model: 'flux-3-image',
      prompt: '保持第一张图构图重绘光影',
      refImages: sixRefs,
      params: { ratio: 'auto', resolution: 'match_input' },
    })
    const bfl3Body = JSON.parse(String(calls.at(-1)!.body))
    expect(bfl3Body.resolution).toBe('match_input')
    expect(bfl3Body.aspect_ratio).toBe('auto')
    expect(Array.isArray(bfl3Body.images)).toBe(true)
    expect(bfl3Body.images).toHaveLength(6)
    expect(bfl3Body.input_image).toBeUndefined()

    // Recraft V4: normalizes recraft-v4-pro -> recraftv4_pro, passes ratio string "3:2", controls.colors/bg, random_seed (and rejects zdr + style_ref combination!)
    const recraftProvider = makeProvider({ baseURL: 'https://external.api.recraft.ai/v1' })
    await expect(
      generateImages({
        provider: recraftProvider,
        model: 'recraft-v4-pro',
        prompt: '冲突校验',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { recraftRefMode: 'style_ref', zdr: true },
      }),
    ).rejects.toThrow(/ZDR|zdr/)

    await generateImages({
      provider: recraftProvider,
      model: 'recraft-v4-pro',
      prompt: '品牌海报设计',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        ratio: '3:2',
        recraftRefMode: 'style_ref',
        styleMatch: 'precise',
        paletteColors: '#2962FF, #FFFFFF',
        bgColor: '#09090B',
        seed: 1234,
      },
    })
    const recraftCall = calls.at(-1)!
    expect(recraftCall.url).toBe('https://external.api.recraft.ai/v1/images/generations')
    const recraftBody = JSON.parse(String(recraftCall.body))
    expect(recraftBody).toMatchObject({
      model: 'recraftv4_pro',
      size: '3:2',
      style_match: 'precise',
      random_seed: 1234,
      controls: {
        colors: [{ rgb: [41, 98, 255] }, { rgb: [255, 255, 255] }],
        background_color: { rgb: [9, 9, 11] },
      },
    })
    expect(recraftBody.style_reference_urls).toHaveLength(1)

    // DeepInfra editing: native /v1/inference keeps JSON inference path; explicit /v1/openai routes to multipart FormData
    await generateImages({
      provider: makeProvider({ baseURL: 'https://api.deepinfra.com/v1/openai' }),
      model: 'Qwen/Qwen-Image-3.0-Pro',
      prompt: '换成雪景',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: '3:2', resolution: '1k' },
    })
    const deepEditCall = calls.at(-1)!
    expect(deepEditCall.url).toBe('https://api.deepinfra.com/v1/openai/images/edits')
    expect(deepEditCall.body).toBeInstanceOf(FormData)
    expect((deepEditCall.body as FormData).get('size')).toBe('1024x688')

    // OpenRouter: survives 503 on /endpoints discovery AND preserves user provider routing in Extra JSON
    await generateImages({
      provider: makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      model: 'openai/gpt-image-2.6-sunburst',
      prompt: '赛博天际线',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '2k',
        extraOptions: '{"provider": {"order": ["openai", "azure"], "allow_fallbacks": true}}',
      },
    })
    const orBody = JSON.parse(String(calls.at(-1)!.body))
    expect(orBody.provider).toEqual({
      order: ['openai', 'azure'],
      allow_fallbacks: true,
    })

    // Live zero-cost POST CORS & Auth preflight probing in testProviderConnection:
    // 1) Simulates browser TypeError CORS failure on api.bfl.ai AND on any misconfigured custom proxy
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input)
        if (u.includes('api.bfl.ai') || u.includes('broken-cors-proxy.test')) {
          throw new TypeError('Failed to fetch')
        }
        if (u.includes('bad-key.test')) {
          return new Response(JSON.stringify({ error: 'invalid_api_key' }), { status: 401 })
        }
        if (u.includes('working-bfl-proxy.test')) {
          // Real BFL proxy passing CORS & rejecting empty probe payload with 422 validation error (zero cost)
          return new Response(JSON.stringify({ detail: 'prompt required' }), { status: 422 })
        }
        return new Response(JSON.stringify({ data: [{ id: 'gpt-image-2.6-sunburst' }] }), {
          status: 200,
        })
      }),
    )

    expect(isKnownCorsBlockedOfficialUrl('https://api.bfl.ai/v1')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://api.replicate.com/v1')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://working-bfl-proxy.test/v1')).toBe(false)

    const bflDirectTest = await testProviderConnection(
      makeProvider({ protocol: 'bfl', baseURL: 'https://api.bfl.ai/v1' }),
    )
    expect(bflDirectTest.ok).toBe(false)
    expect(bflDirectTest.message).toContain('不支持 CORS')

    // Even a custom proxy that forgot CORS headers is caught live (never falsely returns ok: true!)
    const brokenProxyTest = await testProviderConnection(
      makeProvider({ protocol: 'bfl', baseURL: 'https://broken-cors-proxy.test/v1' }),
    )
    expect(brokenProxyTest.ok).toBe(false)
    expect(brokenProxyTest.message).toContain('CORS')

    // Bad API key with working CORS is distinguished accurately
    const badKeyTest = await testProviderConnection(
      makeProvider({ protocol: 'fal', baseURL: 'https://bad-key.test' }),
    )
    expect(badKeyTest.ok).toBe(false)
    expect(badKeyTest.message).toContain('401')

    // Working CORS proxy returning 422 validation error on empty probe passes cleanly with zero billable calls
    const workingProxyTest = await testProviderConnection(
      makeProvider({ protocol: 'bfl', baseURL: 'https://working-bfl-proxy.test/v1' }),
    )
    expect(workingProxyTest.ok).toBe(true)
    expect(workingProxyTest.message).toContain('CORS')
  })

  it('verifies 2.6 GIF edit guard, 2.5 markup+input_fidelity, SSE partial_images, Gemini 3.1 native 512 & Replicate google_search, OpenRouter NB3 png, DashScope auto-multimodal/async, Seedream web_search, Recraft V4 & Fireworks guards, revised_prompt, and response_format', async () => {
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const overlayBlob = new Blob([png1x1], { type: 'image/png' })
    const openai = makeProvider()

    // 1) 01 R5：GPT Image 2.6 GIF edits 允许静态参考图引导，但严格禁止传入传统 mask
    await expect(
      generateImages({
        provider: openai,
        model: 'gpt-image-2.6-sunburst',
        prompt: '动起来',
        refImages: [{ blob: refBlob, mime: 'image/png', width: 1, height: 1 }],
        markup: { blob: overlayBlob, mime: 'image/png', width: 1, height: 1 },
        params: { outputFormat: 'gif', editMaskMode: 'mask' },
      }),
    ).rejects.toThrow(/mask|GIF/i)

    // 2) Gemini 3.1 Flash Image exposes '512' on native Google Gemini (not just OpenRouter)
    const geminiNative = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    })
    const g31Native = getModelParamSchema(geminiNative, 'gemini-3.1-flash-image-preview')
    expect(g31Native.resolutions).toEqual(['512', '1k', '2k', '4k'])
    // 05 §5.3.3 C：AI Studio v1beta 通过 generationConfig.responseFormat.image.mimeType 支持 PNG / JPEG（无 Vertex 专属压缩质量控件）
    expect(g31Native.formats.map((f) => f.value)).toEqual(['', 'png', 'jpeg'])
    expect(g31Native.controls.map((c) => c.key)).not.toContain('outputCompression')

    const vertexGemini = makeProvider({
      protocol: 'google-gemini',
      baseURL: 'https://us-central1-aiplatform.googleapis.com/v1beta1/projects/p/locations/us-central1/publishers/google',
    })
    expect(getModelParamSchema(vertexGemini, 'gemini-nano-banana-3').formats.length).toBeGreaterThan(0)

    // 3) DashScope template auto-routes qwen-image-3.0 / wan2.7-image-pro / qwen-image-edit to multimodal-generation, and wan2.5-t2i to async text2image
    const dashDefaultTpl = makeProvider({
      protocol: 'dashscope',
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    })
    expect(resolveImageEndpoint(dashDefaultTpl, 'qwen-image-3.0-pro', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    expect(resolveImageEndpoint(dashDefaultTpl, 'qwen-image-3.0-pro', true)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    expect(resolveImageEndpoint(dashDefaultTpl, 'wan2.7-image-pro', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    expect(resolveImageEndpoint(dashDefaultTpl, 'qwen-image-edit', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    )
    expect(resolveImageEndpoint(dashDefaultTpl, 'wan2.5-t2i-preview', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis',
    )

    // 4) Recraft V4 removes negativePrompt from schema & rejects >1 ref in imageToImage; Fireworks rejects refs on text_to_image
    const recraftProvider = makeProvider({ baseURL: 'https://external.api.recraft.ai/v1' })
    const recraftV4Schema = getModelParamSchema(recraftProvider, 'recraftv4_pro')
    expect(recraftV4Schema.controls.map((c) => c.key)).not.toContain('negativePrompt')
    const recraftV3Schema = getModelParamSchema(recraftProvider, 'recraftv3')
    expect(recraftV3Schema.controls.map((c) => c.key)).toContain('negativePrompt')

    await expect(
      generateImages({
        provider: recraftProvider,
        model: 'recraftv4_pro',
        prompt: '图生图',
        refImages: [
          { blob: refBlob, mime: 'image/png' },
          { blob: refBlob, mime: 'image/png' },
        ],
        params: { recraftRefMode: '' },
      }),
    ).rejects.toThrow(/style_reference/)

    await expect(
      generateImages({
        provider: makeProvider({ baseURL: 'https://api.fireworks.ai/inference/v1' }),
        model: 'accounts/fireworks/models/flux-1-dev-fp8',
        prompt: 'test',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/Fireworks/)

    const calls: { url: string; headers: HeadersInit | undefined; body: unknown }[] = []
    clearCapabilitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({ url, headers: init?.headers, body: init?.body })
        if (url.endsWith('/endpoints')) {
          return new Response('Not Found', { status: 404 })
        }
        if (url.endsWith('/responses')) {
          const sse = [
            'event: response.image_generation_call.partial_image',
            'data: {"type":"response.image_generation_call.partial_image","partial_image_b64":"PPPP"}',
            '',
            'event: response.completed',
            'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","result":"FFFF","output_format":"png","revised_prompt":"A sleek neon cyber catgirl"}]}}',
            '',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url.includes('text2image/image-synthesis')) {
          return new Response(
            JSON.stringify({
              output: {
                task_status: 'SUCCEEDED',
                results: [{ url: 'https://dash.test/wan25.png', actual_prompt: '江南水墨烟雨' }],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.includes('predictions')) {
          return new Response(
            JSON.stringify({ status: 'succeeded', output: ['https://rep.test/nb3.png'] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            data: [{ b64_json: 'AAAA', revised_prompt: 'Refined studio lighting portrait' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 5) 01 §1.3.2 & R3 & R8：GPT Image 2.5 支持 complexity 与 markup（与 mask 互斥），并在 openai-images 下严格省略 1 代遗留的 input_fidelity
    const s25 = getModelParamSchema(openai, 'gpt-image-2.5-sunburst')
    expect(s25.controls.map((c) => c.key)).not.toContain('inputFidelity')
    expect(s25.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['complexity', 'editMaskMode']),
    )
    const res25 = await generateImages({
      provider: openai,
      model: 'gpt-image-2.5-sunburst',
      prompt: '给圈出来的地方加上护目镜',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: overlayBlob, mime: 'image/png', width: 1, height: 1 },
      params: { complexity: 'medium', inputFidelity: 'high' },
    })
    const form25 = calls.at(-1)!.body as FormData
    expect(form25.get('markup')).toBeTruthy()
    expect(form25.get('mask')).toBeNull()
    expect(form25.get('complexity')).toBe('medium')
    expect(form25.get('input_fidelity')).toBeNull()
    expect(res25.revisedPrompt).toBe('Refined studio lighting portrait')

    // 6) Responses API SSE streaming with partial_images + action + input_image_mask (never tool.markup) + revised_prompt
    const sseRes = await generateImages({
      provider: makeProvider({ protocol: 'responses-image' }),
      model: 'gpt-image-2.5-flare',
      prompt: '赛博猫娘',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: overlayBlob, mime: 'image/png', width: 1, height: 1 },
      params: {
        responsesAction: 'edit',
        partialImages: 2,
        inputFidelity: 'high',
      },
    })
    const sseReq = JSON.parse(String(calls.at(-1)!.body))
    expect(sseReq.stream).toBe(true)
    expect(sseReq.tools[0]).toMatchObject({
      action: 'edit',
      partial_images: 2,
    })
    // 04 §4.3.2：input_fidelity 为已停服 1.x 历史遗留参数，2.5/2.6 一律省略
    expect(sseReq.tools[0].input_fidelity).toBeUndefined()
    expect(sseReq.tools[0].input_image_mask).toBeTruthy()
    expect(sseReq.tools[0].markup).toBeUndefined()
    expect(sseReq.input[0].content[1].detail).toBe('auto')
    expect(sseRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,FFFF' }])
    expect(sseRes.revisedPrompt).toBe('A sleek neon cyber catgirl')

    // 7) OpenRouter NB3 transparent background sets output_format='png'; Replicate NB2 forwards google_search: true while NB3 uses transparent_background
    await generateImages({
      provider: makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      model: 'google/gemini-nano-banana-3',
      prompt: '透明水晶贴纸',
      refImages: [],
      params: { background: 'transparent' },
    })
    expect(JSON.parse(String(calls.at(-1)!.body)).output_format).toBe('png')

    const repNb2Res = await generateImages({
      provider: makeProvider({ baseURL: 'https://api.replicate.com/v1' }),
      model: 'google/nano-banana-2',
      prompt: '今日科技头条海报',
      refImages: [],
      params: { groundingSearch: true, resolution: '512' },
    })
    // 11 §11.3.2.2 D：Replicate google/nano-banana-2 严格无 512px，自动升档至 1K 并告警防 422
    expect(JSON.parse(String(calls.at(-1)!.body)).input).toMatchObject({
      google_search: true,
      resolution: '1K',
    })
    expect(repNb2Res.warnings?.some((w) => /512px.*1K/.test(w))).toBe(true)

    // 8) Volcengine Seedream 5.0 Lite (only model supporting web_search tool) forwards tools: [{ type: 'web_search' }] & response_format: 'b64_json'
    await generateImages({
      provider: makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }),
      model: 'doubao-seedream-5-0-lite',
      prompt: '2026最新折叠屏概念海报',
      refImages: [],
      params: { groundingSearch: true, responseFormat: 'b64_json' },
    })
    expect(JSON.parse(String(calls.at(-1)!.body))).toMatchObject({
      tools: [{ type: 'web_search' }],
      response_format: 'b64_json',
    })

    // 9) xAI strictly requires lowercase resolution ("2k" / "1.5k") on BOTH official api.x.ai and reverse proxies
    await generateImages({
      provider: makeProvider({ protocol: 'xai', baseURL: 'https://xai-relay.example.com/v1' }),
      model: 'grok-imagine-image-2.0',
      prompt: '星舰发射',
      refImages: [],
      params: { resolution: '2k' },
    })
    expect(JSON.parse(String(calls.at(-1)!.body)).resolution).toBe('2k')

    await generateImages({
      provider: makeProvider({ baseURL: 'https://api.x.ai/v1' }),
      model: 'grok-imagine-image-2.0',
      prompt: '星舰发射',
      refImages: [],
      params: { resolution: '1.5k' },
    })
    expect(JSON.parse(String(calls.at(-1)!.body)).resolution).toBe('1.5k')

    // 10) DashScope legacy Wan 2.5 t2i uses X-DashScope-Async header + input.prompt and extracts actual_prompt
    const wan25Res = await generateImages({
      provider: dashDefaultTpl,
      model: 'wan2.5-t2i-preview',
      prompt: '江南烟雨',
      refImages: [],
      params: { size: '1280x1280' },
    })
    const wan25Call = calls.at(-1)!
    expect(wan25Call.url).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis',
    )
    expect((wan25Call.headers as Record<string, string>)['X-DashScope-Async']).toBe('enable')
    expect(JSON.parse(String(wan25Call.body))).toMatchObject({
      input: { prompt: '江南烟雨' },
      parameters: { size: '1280*1280' },
    })
    expect(wan25Res.revisedPrompt).toBe('江南水墨烟雨')
  })

  it('enforces 1-model-1-isolated-protocol separation across sub-versions and covers Seedream 5.0 layer_decomposition/flash, Gemini 3.1 thinking/imageSearch, fal no-task leak, FLUX match_input_image, and Grok 2.0 n=10 & 21:9/5:2', async () => {
    const openai = makeProvider()
    expect(findIsolatedModelSpec(openai, 'gpt-image-2.6-sunburst').spec?.id).toBe('openai:gpt-image-2.6')
    expect(findIsolatedModelSpec(openai, 'gpt-image-2.5-flare').spec?.id).toBe('openai:gpt-image-2.5')
    expect(findIsolatedModelSpec(openai, 'gpt-image-2').spec?.id).toBe('openai:gpt-image-2.0')
    expect(findIsolatedModelSpec(openai, 'gpt-image-1.5').spec?.id).toBe('openai:gpt-image-1.x')
    expect(findIsolatedModelSpec(openai, 'dall-e-3').spec?.id).toBe('openai:dall-e-3')
    expect(findIsolatedModelSpec(openai, 'dall-e-2').spec?.id).toBe('openai:dall-e-2')

    // GPT Image 2.6 GIF frameDurationMs step=10 + custom 16px size control
    const s26 = getModelParamSchema(openai, 'gpt-image-2.6-sunburst')
    const durCtrl = s26.controls.find((c) => c.key === 'frameDurationMs')
    expect(durCtrl?.kind === 'number' && durCtrl.step).toBe(10)
    expect(s26.controls.some((c) => c.key === 'size')).toBe(true)

    // xAI Grok Imagine 2.0 supports n=1..10 and 21:9 / 5:2
    const xai = makeProvider({ baseURL: 'https://api.x.ai/v1' })
    const grok20 = getModelParamSchema(xai, 'grok-imagine-image-2.0')
    expect(grok20.specId).toBe('xai:grok-imagine-image-2.0')
    expect(grok20.maxCount).toBe(10)
    expect(grok20.ratios).toEqual(expect.arrayContaining(['21:9', '5:2', '19.5:9']))

    // Volcengine curated list includes active CN/BytePlus dated 5.0-flash IDs and isolated spec
    expect(CURATED_MODELS.volcengine).toContain('doubao-seedream-5-0-flash-260915')
    expect(CURATED_MODELS.volcengine).toContain('dola-seedream-5-0-flash-260915')
    const volc = makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' })
    expect(findIsolatedModelSpec(volc, 'doubao-seedream-5-0-flash-260915').spec?.id).toBe(
      'volcengine:seedream-5.0-flash',
    )

    // Gemini 3.1 Flash Image has its own isolated spec with thinkingLevel (minimal/high only per Ch 5), includeThoughts, and imageSearch
    const gemini = makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' })
    const g31 = getModelParamSchema(gemini, 'gemini-3.1-flash-image-preview')
    expect(g31.specId).toBe('google:gemini-3.1-flash-image')
    const thinkCtrl = g31.controls.find((c) => c.key === 'thinkingLevel')
    expect(thinkCtrl?.kind === 'pills' && thinkCtrl.options.map((o) => o.value)).toEqual([
      '',
      'minimal',
      'high',
    ])
    expect(g31.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['thinkingLevel', 'includeThoughts', 'groundingSearch', 'imageSearch']),
    )

    const refBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    const calls: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), body: JSON.parse(String(init?.body || '{}')) })
        return new Response(
          JSON.stringify({
            data: [{ b64_json: 'AAAA' }],
            candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'BBBB' } }] } }],
            images: [{ url: 'https://fal.test/out.png' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 1) Gemini 3.1 Flash Image sends thinkingConfig (HIGH + includeThoughts) & googleSearch.searchTypes.imageSearch
    await generateImages({
      provider: gemini,
      model: 'gemini-3.1-flash-image-preview',
      prompt: '对照真实建筑照片画剖面图',
      refImages: [],
      params: {
        resolution: '512',
        thinkingLevel: 'high',
        includeThoughts: true,
        groundingSearch: true,
        imageSearch: true,
      },
    })
    expect(calls.at(-1)!.body).toMatchObject({
      tools: [{ googleSearch: { searchTypes: { webSearch: {}, imageSearch: {} } } }],
      generationConfig: {
        imageConfig: { imageSize: '512' },
        thinkingConfig: { thinkingLevel: 'HIGH', includeThoughts: true },
      },
    })

    // 2) fal.ai Nano Banana 3 never leaks Google's `task` field into fal body and upgrades 4K heavy request to queue.fal.run
    await generateImages({
      provider: makeProvider({ baseURL: 'https://fal.run' }),
      model: 'fal-ai/nano-banana-3',
      prompt: '海报设计',
      refImages: [],
      params: {
        resolution: '4k',
        imageTask: 'SVG_LAYERING',
      },
    })
    expect(calls.at(-1)!.url).toBe('https://queue.fal.run/fal-ai/nano-banana-3')
    expect(calls.at(-1)!.body.task).toBeUndefined()

    await generateImages({
      provider: makeProvider({ baseURL: 'https://fal.run' }),
      model: 'fal-ai/nano-banana-3',
      prompt: '实时新闻配图',
      refImages: [],
      params: {
        resolution: '2k',
        groundingSearch: true,
      },
    })
    expect(calls.at(-1)!.body.enable_web_search).toBe(true)

    // 3) Seedream 5.0 layer_decomposition requires exactly 1 reference image and sends layer_decomposition: true
    await expect(
      generateImages({
        provider: volc,
        model: 'doubao-seedream-5-0-pro',
        prompt: '',
        refImages: [],
        params: { imageTask: 'LAYER_DECOMPOSITION' },
      }),
    ).rejects.toThrow(/1 张/)

    await generateImages({
      provider: volc,
      model: 'doubao-seedream-5-0-pro',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: 'auto', resolution: '2k', imageTask: 'LAYER_DECOMPOSITION' },
    })
    expect(calls.at(-1)!.body).toMatchObject({
      model: 'doubao-seedream-5-0-pro',
      layer_decomposition: true,
      size: '2K',
    })

    // 4) BFL FLUX Kontext omits aspect_ratio on 'auto' (native BFL auto-inherits input aspect and rejects match_input_image)
    await generateImages({
      provider: makeProvider({ baseURL: 'https://api.bfl.ai/v1' }),
      model: 'flux-kontext-pro',
      prompt: '把白天改成黄昏',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: 'auto' },
    })
    expect(calls.at(-1)!.body.aspect_ratio).toBeUndefined()
  })

  it('verifies official-doc audit fixes: NB3 custom WxH & safe layer decomposition, DashScope qwen3 thinking/extend_mode & wan2.7 12-seq/bbox_list, Seedream SSE stream, Recraft V4.1 & V3 substyle, OpenRouter universal allowed_passthrough + order fallback, and fal multi-model edit/queue polling', async () => {
    const refBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    const falProvider = makeProvider({ baseURL: 'https://fal.run' })

    // 1) fal.ai multi-model edit path routing & upfront T2I-only guard
    expect(resolveImageEndpoint(falProvider, 'fal-ai/nano-banana-pro', true)).toBe(
      'https://fal.run/fal-ai/nano-banana-pro/edit',
    )
    expect(resolveImageEndpoint(falProvider, 'fal-ai/flux-2-pro', true)).toBe(
      'https://fal.run/fal-ai/flux-2-pro/edit',
    )
    expect(resolveImageEndpoint(falProvider, 'fal-ai/recraft/v3/text-to-image', true)).toBe(
      'https://fal.run/fal-ai/recraft/v3/image-to-image',
    )
    expect(resolveImageEndpoint(falProvider, 'fal-ai/ideogram/v3', true)).toBe(
      'https://fal.run/fal-ai/ideogram/v3/remix',
    )
    expect(resolveImageEndpoint(falProvider, 'fal-ai/flux/dev', true)).toBe(
      'https://fal.run/fal-ai/flux/dev/image-to-image',
    )
    await expect(
      generateImages({
        provider: falProvider,
        model: 'fal-ai/flux/schnell',
        prompt: '改图',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/纯文生图|text-to-image/)

    const sent: { url: string; method: string; body: unknown }[] = []
    let falPollStep = 0
    clearCapabilitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        sent.push({ url, method, body: init?.body })

        // OpenRouter live /endpoints schema returning allowed_passthrough_parameters for FLUX.2 Pro (two upstreams)
        if (url.endsWith('/black-forest-labs/flux.2-pro/endpoints')) {
          return new Response(
            JSON.stringify({
              endpoints: [
                {
                  provider_slug: 'black-forest-labs',
                  provider_tag: 'bfl',
                  supported_parameters: { aspect_ratio: { type: 'enum', values: ['16:9'] } },
                  allowed_passthrough_parameters: ['steps', 'guidance', 'safety_tolerance', 'disable_pup'],
                },
                {
                  provider_slug: 'fal',
                  provider_tag: 'fal',
                  supported_parameters: { aspect_ratio: { type: 'enum', values: ['16:9'] } },
                  allowed_passthrough_parameters: ['safety_tolerance'],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        // Volcengine Ark SSE stream response
        if (url.includes('ark.cn-beijing.volces.com')) {
          const arkSse = [
            'event: image_generation.partial_succeeded',
            'data: {"index":0,"url":"https://ark.test/frame-1.png","size":"2048x2048"}',
            '',
            'event: image_generation.partial_succeeded',
            'data: {"index":1,"url":"https://ark.test/frame-2.png","size":"2048x2048"}',
            '',
            'event: image_generation.completed',
            'data: {"usage":{"output_tokens":2000}}',
            '',
            'data: [DONE]',
          ].join('\n')
          return new Response(arkSse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        // fal.ai queue.fal.run async lifecycle: submit -> status poll -> response fetch
        if (url === 'https://queue.fal.run/fal-ai/flux-2-pro/edit' && method === 'POST') {
          return new Response(
            JSON.stringify({
              status: 'IN_QUEUE',
              request_id: 'req-123',
              status_url: 'https://queue.fal.run/fal-ai/flux-2-pro/requests/req-123/status',
              response_url: 'https://queue.fal.run/fal-ai/flux-2-pro/requests/req-123',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/requests/req-123/status')) {
          falPollStep += 1
          return new Response(
            JSON.stringify({ status: falPollStep >= 1 ? 'COMPLETED' : 'IN_PROGRESS' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/requests/req-123')) {
          return new Response(
            JSON.stringify({ images: [{ url: 'https://v3.fal.media/flux2-edit.png' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            data: [{ b64_json: 'AAAA' }],
            candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'BBBB' } }] } }],
            output: { choices: [{ message: { content: [{ image: 'https://dash.test/out.png' }] } }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 2) Nano Banana 3 (Vertex AI): custom WIDTHxHEIGHT omits aspectRatio, and LAYER_DECOMPOSITION omits invalid `task` enum without forcing background
    const vertexGlobal = makeProvider({
      baseURL: 'https://aiplatform.googleapis.com/v1/projects/demo/locations/global/publishers/google',
    })
    await generateImages({
      provider: vertexGlobal,
      model: 'gemini-nano-banana-3',
      prompt: '海报分层拆解',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        ratio: '16:9',
        size: '2560x1440',
        imageTask: 'LAYER_DECOMPOSITION',
      },
    })
    const nb3Body = JSON.parse(String(sent.at(-1)!.body))
    expect(nb3Body.generationConfig.imageConfig).toEqual({
      imageSize: '2560x1440',
    })
    expect(nb3Body.generationConfig.imageConfig.aspectRatio).toBeUndefined()
    expect(nb3Body.generationConfig.imageConfig.task).toBeUndefined()

    // 3) 06 §6.3.1：DashScope native qwen-image-3.0-pro supports prompt_extend_mode & enable_thinking on T2I; wan2.7-image-pro allows n=12 sequential + 3D bbox_list
    const dash = makeProvider({ baseURL: 'https://dashscope.aliyuncs.com/api/v1' })
    await generateImages({
      provider: dash,
      model: 'qwen-image-3.0-pro',
      prompt: '复杂信息图表海报',
      refImages: [],
      params: { promptExtend: true, promptExtendMode: 'agent', enableThinking: true },
    })
    const qwenParams = JSON.parse(String(sent.at(-1)!.body)).parameters
    expect(qwenParams).toMatchObject({
      prompt_extend: true,
      prompt_extend_mode: 'agent',
      enable_thinking: true,
    })

    await generateImages({
      provider: dash,
      model: 'wan2.7-image-pro',
      prompt: '十二生肖连贯插画',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: {
        n: 12,
        sequentialMode: 'auto',
        bboxList: '[100, 150, 400, 450]',
      },
    })
    expect(JSON.parse(String(sent.at(-1)!.body)).parameters).toMatchObject({
      n: 12,
      enable_sequential: true,
      bbox_list: [[[100, 150, 400, 450]], []],
    })

    // 4) Volcengine Seedream 5.0 Lite SSE stream collects all partial_succeeded storyboard frames
    const arkRes = await generateImages({
      provider: makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }),
      model: 'doubao-seedream-5-0-lite',
      prompt: '双格分镜',
      refImages: [],
      params: { sequentialMode: 'auto', maxImages: 2, streamOutput: true },
    })
    expect(JSON.parse(String(sent.at(-1)!.body)).stream).toBe(true)
    expect(arkRes.images).toEqual([
      { kind: 'url', value: 'https://ark.test/frame-1.png' },
      { kind: 'url', value: 'https://ark.test/frame-2.png' },
    ])

    // 5) Recraft V4.1 normalization + Recraft V3 flat preset style (substyle deprecated) + controls
    const recraft = makeProvider({ baseURL: 'https://external.api.recraft.ai/v1' })
    await generateImages({
      provider: recraft,
      model: 'recraft-v4.1-pro',
      prompt: '品牌标志',
      refImages: [],
      params: { ratio: '1:1' },
    })
    expect(JSON.parse(String(sent.at(-1)!.body)).model).toBe('recraftv4_1_pro')

    await generateImages({
      provider: recraft,
      model: 'recraftv3',
      prompt: '棚拍人像',
      refImages: [],
      params: {
        size: '1024x1024',
        style: 'Studio photo',
        substyle: 'studio_portrait',
        paletteColors: '#FF6600',
      },
    })
    const recraftV3Body = JSON.parse(String(sent.at(-1)!.body))
    expect(recraftV3Body).toMatchObject({
      model: 'recraftv3',
      style: 'Studio photo',
      controls: { colors: [{ rgb: [255, 102, 0] }] },
    })
    expect(recraftV3Body.substyle).toBeUndefined()

    // 6) OpenRouter universal allowed_passthrough_parameters moves steps/guidance/safety_tolerance/disable_pup into provider.options and uses `order` without forcing allow_fallbacks: false
    await generateImages({
      provider: makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      model: 'black-forest-labs/flux.2-pro',
      prompt: '未来都市',
      refImages: [],
      params: {
        ratio: '16:9',
        steps: 32,
        guidanceScale: 4.5,
        safetyTolerance: 5,
        promptExtend: false,
      },
    })
    const orFluxBody = JSON.parse(String(sent.at(-1)!.body))
    expect(orFluxBody.steps).toBeUndefined()
    expect(orFluxBody.guidance).toBeUndefined()
    expect(orFluxBody.safety_tolerance).toBeUndefined()
    expect(orFluxBody.disable_pup).toBeUndefined()
    expect(orFluxBody.provider).toEqual({
      order: ['bfl', 'fal'],
      options: {
        'black-forest-labs': {
          steps: 32,
          guidance: 4.5,
          safety_tolerance: 5,
          disable_pup: true,
        },
        fal: {
          safety_tolerance: 5,
        },
      },
    })

    // 7) fal.ai queue.fal.run async polling completes submit -> status -> response fetch
    vi.useFakeTimers()
    const falPromise = generateImages({
      provider: falProvider,
      model: 'fal-ai/flux-2-pro',
      prompt: '重绘成黄昏光线',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: '16:9' },
    })
    await vi.advanceTimersByTimeAsync(2000)
    const falRes = await falPromise
    vi.useRealTimers()
    expect(falRes.images).toEqual([{ kind: 'url', value: 'https://v3.fal.media/flux2-edit.png' }])
    expect(sent.some((c) => c.url === 'https://queue.fal.run/fal-ai/flux-2-pro/edit')).toBe(true)
    expect(sent.some((c) => c.url.endsWith('/requests/req-123/status'))).toBe(true)
    expect(sent.some((c) => c.url.endsWith('/requests/req-123'))).toBe(true)
  })

  it('enforces all 15-vendor 2026-12 official manual contracts (thought skipping, NB3 UPSCALE, BFL 3.1/3 strict schema, fal/Replicate/Recraft/Together/Fireworks/DeepInfra/OpenRouter isolation)', async () => {
    // 1) Gemini Golden Rule: skip thought === true intermediate images
    expect(
      extractImagesFromPayload({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, inlineData: { mimeType: 'image/png', data: 'THOUGHT_DRAFT' } },
                { inlineData: { mimeType: 'image/png', data: 'FINAL_IMAGE' } },
              ],
            },
          },
        ],
      }),
    ).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,FINAL_IMAGE' }])

    // DeepInfra top-level image_url + Recraft ProcessImageResponse image.url + Fireworks Arch C array
    expect(extractImagesFromPayload({ status: 'ok', image_url: 'https://di.test/flux2.png' })).toEqual([
      { kind: 'url', value: 'https://di.test/flux2.png' },
    ])
    expect(extractImagesFromPayload({ image: { url: 'https://recraft.test/vec.svg' } })).toEqual([
      { kind: 'url', value: 'https://recraft.test/vec.svg' },
    ])
    expect(extractImagesFromPayload([{ base64: 'FW_B64', finishReason: 'SUCCESS' }])).toEqual([
      { kind: 'dataUrl', value: 'data:image/png;base64,FW_B64' },
    ])

    // Explicit path precedence in resolveProtocol + Vertex AI auth
    expect(resolveProtocol(makeProvider({ baseURL: 'https://openrouter.ai/api/v1/chat/completions' }))).toBe(
      'chat-image',
    )
    expect(resolveProtocol(makeProvider({ baseURL: 'https://api.openai.com/v1/responses' }))).toBe(
      'responses-image',
    )
    expect(
      resolveProtocol(
        makeProvider({
          baseURL: 'https://us-central1-aiplatform.googleapis.com/v1/projects/demo/locations/us-central1/publishers/google',
        }),
      ),
    ).toBe('google-gemini')
    expect(
      buildAuthHeaders(
        makeProvider({
          baseURL: 'https://us-central1-aiplatform.googleapis.com/v1/projects/demo/locations/us-central1/publishers/google',
        }),
      ),
    ).toEqual({ Authorization: 'Bearer sk-test' })

    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const sent: { url: string; method: string; body: unknown }[] = []

    clearCapabilitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        sent.push({ url, method, body: init?.body })
        if (url.endsWith('/endpoints')) {
          return new Response('Unavailable', { status: 503 })
        }
        if (url.endsWith('/files')) {
          return new Response(
            JSON.stringify({ urls: { get: 'https://rep-proxy.test/v1/files/f_uploaded' } }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.includes('/flux-kontext-pro/get_result')) {
          return new Response(
            JSON.stringify({ status: 'Ready', result: { sample: 'https://fw.test/kontext.png' } }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/flux-kontext-pro')) {
          return new Response(JSON.stringify({ request_id: 'fw-req-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.includes('predictions')) {
          return new Response(
            JSON.stringify({ status: 'succeeded', output: 'https://rep.test/out.png' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            data: [{ b64_json: 'AAAA' }],
            images: [{ url: 'https://cdn.test/out.png' }],
            candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'BBBB' } }] } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 2) 01 §1.3.1 & R4：OpenAI 2.6 SVG forwards nested svg.reasoning.effort (requiring svg.model) & omits non-existent prompt_rewriter; raster forwards stream/partial_images
    await generateImages({
      provider: makeProvider(),
      model: 'gpt-image-2.6-sunburst',
      prompt: '干净的矢量猫猫 Logo',
      refImages: [],
      params: {
        outputFormat: 'svg',
        promptRewriter: false,
        svgModel: 'gpt-5.6-sol',
        svgReasoningEffort: 'high',
      },
    })
    const svg26Body = JSON.parse(String(sent.at(-1)!.body))
    expect(svg26Body).toMatchObject({
      output_format: 'svg',
      svg: { model: 'gpt-5.6-sol', reasoning: { effort: 'high' } },
    })
    expect(svg26Body.prompt_rewriter).toBeUndefined()

    await generateImages({
      provider: makeProvider(),
      model: 'gpt-image-2.6-sunburst',
      prompt: '暗夜霓虹猫娘',
      refImages: [],
      params: {
        outputFormat: 'png',
        promptRewriter: false,
        partialImages: 2,
      },
    })
    const raster26Body = JSON.parse(String(sent.at(-1)!.body))
    expect(raster26Body).toMatchObject({
      output_format: 'png',
      stream: true,
      partial_images: 2,
    })
    expect(raster26Body.prompt_rewriter).toBeUndefined()

    // 3) OpenRouter passthrough safety: when /endpoints fails, passthrough params MUST NOT leak to top level
    await generateImages({
      provider: makeProvider({ baseURL: 'https://openrouter.ai/api/v1' }),
      model: 'black-forest-labs/flux.2-pro',
      prompt: '极光山脉',
      refImages: [],
      params: { ratio: '16:9', steps: 40, guidanceScale: 5, safetyTolerance: 4, promptExtend: false },
    })
    const orFallback = JSON.parse(String(sent.at(-1)!.body))
    expect(orFallback.steps).toBeUndefined()
    expect(orFallback.guidance).toBeUndefined()
    expect(orFallback.safety_tolerance).toBeUndefined()
    expect(orFallback.disable_pup).toBeUndefined()

    // 4) Gemini NB3 UPSCALE omits text part & aspectRatio
    await generateImages({
      provider: makeProvider({ baseURL: 'https://generativelanguage.googleapis.com/v1beta' }),
      model: 'gemini-nano-banana-3',
      prompt: '这句文字在 UPSCALE 应被剔除',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { imageTask: 'UPSCALE', ratio: '16:9', resolution: '4k' },
    })
    const nb3Upscale = JSON.parse(String(sent.at(-1)!.body))
    const upscaleParts = (nb3Upscale.contents as { parts: Record<string, unknown>[] }[])[0].parts
    expect(upscaleParts.some((p) => 'text' in p)).toBe(false)
    expect(nb3Upscale.generationConfig.imageConfig).toEqual({
      imageSize: '4K',
      task: 'UPSCALE',
    })

    // 5) BFL FLUX 3.1 preserves uppercase MP + mode + tristate grounding + unaligned size + omits seed; FLUX 3 omits output_format & seed
    const bfl = makeProvider({ baseURL: 'https://api.bfl.ai/v1' })
    await generateImages({
      provider: bfl,
      model: 'flux-3.1-image',
      prompt: '建筑渲染',
      refImages: [],
      params: { resolution: '4MP', bflMode: 'fast', bflGrounding: 'auto', seed: 123, outputFormat: 'png' },
    })
    const f31Body = JSON.parse(String(sent.at(-1)!.body))
    expect(f31Body).toMatchObject({
      resolution: '4MP',
      mode: 'fast',
      grounding: 'auto',
      output_format: 'png',
    })
    expect(f31Body.seed).toBeUndefined()

    await generateImages({
      provider: bfl,
      model: 'flux-3-image',
      prompt: '严格字段校验',
      refImages: [],
      params: { resolution: '1k', outputFormat: 'png', seed: 999, bflGrounding: 'off' },
    })
    const f3Body = JSON.parse(String(sent.at(-1)!.body))
    expect(f3Body.output_format).toBeUndefined()
    expect(f3Body.seed).toBeUndefined()
    expect(f3Body.grounding).toBe(false)

    // 6) 10 §10.2.2 & §10.2.6：fal.ai NB3 使用 background（非 background_transparency）+ png；Ideogram 使用 enable_prompt_expansion（非 expand_prompt）且 DEFAULT -> BALANCED
    const fal = makeProvider({ baseURL: 'https://fal.run' })
    await generateImages({
      provider: fal,
      model: 'google/nano-banana-3',
      prompt: '透明徽章',
      refImages: [],
      params: { background: 'transparent', resolution: '2k' },
    })
    const falNb3 = JSON.parse(String(sent.at(-1)!.body))
    expect(falNb3.background).toBe('transparent')
    expect(falNb3.background_transparency).toBeUndefined()
    expect(falNb3.output_format).toBe('png')

    await generateImages({
      provider: fal,
      model: 'fal-ai/ideogram/v3',
      prompt: '平面海报',
      refImages: [],
      params: { renderingSpeed: 'DEFAULT', style: 'FICTION', promptExtend: true },
    })
    const falIdeo = JSON.parse(String(sent.at(-1)!.body))
    expect(falIdeo.rendering_speed).toBe('BALANCED')
    expect(falIdeo.style).toBeUndefined()
    expect(falIdeo.enable_prompt_expansion).toBe(true)
    expect(falIdeo.expand_prompt).toBeUndefined()

    // 7) Replicate NB3 uses transparent_background (forces png per 11 §11.3.2.2 F); large blob > 180KB uploads via /v1/files using multipart field 'content'
    const repProxy = makeProvider({ protocol: 'replicate', baseURL: 'https://rep-proxy.test/v1' })
    const bigBlob = new Blob([new Uint8Array(200 * 1024)], { type: 'image/png' })
    await generateImages({
      provider: repProxy,
      model: 'google/nano-banana-3',
      prompt: '去背景抠图',
      refImages: [{ blob: bigBlob, mime: 'image/png' }],
      params: { background: 'transparent', outputFormat: 'jpeg' },
    })
    const repUploadCall = sent.at(-2)!
    expect(repUploadCall.url).toBe('https://rep-proxy.test/v1/files')
    expect(repUploadCall.body).toBeInstanceOf(FormData)
    expect((repUploadCall.body as FormData).get('content')).toBeTruthy()
    expect((repUploadCall.body as FormData).get('file')).toBeNull()
    const repNb3Input = JSON.parse(String(sent.at(-1)!.body)).input
    expect(repNb3Input.transparent_background).toBe(true)
    expect(repNb3Input.output_format).toBe('png')
    expect(repNb3Input.image_input).toEqual(['https://rep-proxy.test/v1/files/f_uploaded'])

    // 8) Recraft imageToImage uses JSON image_url & omits size; V3 inpaint routes to /v1/images/inpaint
    const recraft = makeProvider({ baseURL: 'https://external.api.recraft.ai/v1' })
    await generateImages({
      provider: recraft,
      model: 'recraftv4_1',
      prompt: '改成油画质感',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: '16:9', strength: 0.4, styleId: 'should-omit-on-v4-i2i' },
    })
    const recraftI2i = sent.at(-1)!
    expect(recraftI2i.url).toBe('https://external.api.recraft.ai/v1/images/imageToImage')
    expect(typeof recraftI2i.body).toBe('string')
    const recraftI2iJson = JSON.parse(String(recraftI2i.body))
    expect(recraftI2iJson.size).toBeUndefined()
    expect(recraftI2iJson.style_id).toBeUndefined()
    expect(recraftI2iJson.image_url).toMatch(/^data:image\/png;base64,/)

    // 9) Together AI uses guidance_scale (not guidance), reference_images[] on FLUX.2, omits negative_prompt on FLUX.2, and maps b64_json -> base64
    const together = makeProvider({ baseURL: 'https://api.together.ai/v1' })
    await generateImages({
      provider: together,
      model: 'black-forest-labs/FLUX.2-flex',
      prompt: '金属字体海报',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        ratio: '16:9',
        guidanceScale: 6.5,
        steps: 30,
        negativePrompt: 'blurry',
        responseFormat: 'b64_json',
        disableSafetyChecker: true,
      },
    })
    const togBody = JSON.parse(String(sent.at(-1)!.body))
    expect(togBody.guidance_scale).toBe(6.5)
    expect(togBody.guidance).toBeUndefined()
    expect(togBody.negative_prompt).toBeUndefined()
    expect(togBody.response_format).toBe('base64')
    expect(togBody.disable_safety_checker).toBe(true)
    expect(Array.isArray(togBody.reference_images)).toBe(true)

    // 10) Fireworks Kontext async workflow polls POST .../get_result with { id: request_id }
    vi.useFakeTimers()
    const fwPromise = generateImages({
      provider: makeProvider({ baseURL: 'https://api.fireworks.ai/inference/v1' }),
      model: 'flux-kontext-pro',
      prompt: '换成晴天',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: '1:1' },
    })
    await vi.advanceTimersByTimeAsync(1200)
    const fwRes = await fwPromise
    vi.useRealTimers()
    expect(fwRes.images).toEqual([{ kind: 'url', value: 'https://fw.test/kontext.png' }])
    expect(sent.some((c) => c.url.endsWith('/workflows/accounts/fireworks/models/flux-kontext-pro'))).toBe(
      true,
    )
    expect(
      sent.some(
        (c) =>
          c.url.endsWith('/workflows/accounts/fireworks/models/flux-kontext-pro/get_result') &&
          JSON.parse(String(c.body)).id === 'fw-req-1',
      ),
    ).toBe(true)

    // 11) DeepInfra native /v1/inference stays on inference for Wan2.7-Image-Edit (image_urls: [] required) & Qwen 3.0 Pro (* size)
    const di = makeProvider({ baseURL: 'https://api.deepinfra.com/v1/inference' })
    await generateImages({
      provider: di,
      model: 'Wan-AI/Wan2.7-Image-Edit',
      prompt: '纯文生图',
      refImages: [],
      params: { size: '1280x1280', thinkingMode: true },
    })
    const diWan = JSON.parse(String(sent.at(-1)!.body))
    expect(sent.at(-1)!.url).toBe('https://api.deepinfra.com/v1/inference/Wan-AI/Wan2.7-Image-Edit')
    expect(diWan.image_urls).toEqual([])
    expect(diWan.size).toBe('1280*1280')
    expect(diWan.n).toBeUndefined()
  })

  it('reads SSE streams incrementally, stops immediately on terminal events even when TCP stays open, enforces mid-stream timeout, and normalizes GPT 2.6 capabilities once before caching', async () => {
    const encoder = new TextEncoder()

    // 1) 挂起流 + 跨块拆分 UTF-8 字符 + 渐进帧回调：发完 image_generation.completed 后永不 close，仍应立刻收工并 cancel 流
    let imgStreamCancelled = false
    const imgSseText =
      'event: image_generation.partial_image\n' +
      'data: {"type":"image_generation.partial_image","partial_image_index":0,"b64_json":"PART0","output_format":"png"}\n\n' +
      'event: image_generation.completed\n' +
      'data: {"type":"image_generation.completed","b64_json":"FINAL_IMG","revised_prompt":"赛博猫猫"}\n'
    const imgBytes = encoder.encode(imgSseText)
    // 故意切在多字节中文 UTF-8 字符中间，验证 TextDecoder({ stream: true })
    const chinesePos = imgSseText.indexOf('猫')
    const splitBytePos = encoder.encode(imgSseText.slice(0, chinesePos)).byteLength + 1

    const hangingImgStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(imgBytes.slice(0, 42))
        controller.enqueue(imgBytes.slice(42, splitBytePos))
        controller.enqueue(imgBytes.slice(splitBytePos))
        // 故意不调用 controller.close()，模拟不主动断连的反代网关
      },
      cancel() {
        imgStreamCancelled = true
      },
    })

    // 2) Responses API 挂起流：发完 response.completed 后永不 close
    let respStreamCancelled = false
    const hangingRespStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: response.completed\n' +
              'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","result":"RESP_B64"}]}}\n',
          ),
        )
      },
      cancel() {
        respStreamCancelled = true
      },
    })

    // 3) Chat Completions 挂起流：发完 data: [DONE] 后永不 close
    let doneStreamCancelled = false
    const hangingDoneStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"index":0,"delta":{"content":"![cat](https://cdn.test/done.png)"}}]}\n\n' +
              'data: [DONE]\n',
          ),
        )
      },
      cancel() {
        doneStreamCancelled = true
      },
    })

    // 4) 真卡死流：既不发终态事件也不关闭，验证 timeout 覆盖到流读取阶段
    let stalledCancelled = false
    const stalledStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(': keep-alive\n'))
      },
      cancel() {
        stalledCancelled = true
      },
    })

    let capFetchCount = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === 'https://sse.test/images') {
          return new Response(hangingImgStream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          })
        }
        if (url === 'https://sse.test/responses') {
          return new Response(hangingRespStream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url === 'https://sse.test/chat-done') {
          return new Response(hangingDoneStream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url === 'https://sse.test/stalled') {
          return new Response(stalledStream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url.endsWith('/openai/gpt-image-2.6-sunburst/endpoints')) {
          capFetchCount += 1
          return new Response(
            JSON.stringify({
              endpoints: [
                {
                  provider_slug: 'openai',
                  supported_parameters: {
                    output_format: { type: 'enum', values: ['png', 'webp'] },
                    input_references: { type: 'range', max: 16 },
                  },
                  allowed_passthrough_parameters: ['complexity'],
                },
                {
                  provider_slug: 'azure',
                  supported_parameters: {
                    output_format: { type: 'enum', values: ['png'] },
                    input_references: { type: 'range', max: 8 },
                  },
                  allowed_passthrough_parameters: ['complexity', 'frame_count', 'frame_duration_ms'],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )

    const seenEvents: SseProgressEvent[] = []
    const imgPayload = (await requestJson('https://sse.test/images', {
      timeoutMs: 5000,
      onSseEvent: (evt) => seenEvents.push(evt),
    })) as { data: { b64_json: string; revised_prompt: string }[] }
    expect(imgStreamCancelled).toBe(true)
    expect(imgPayload.data).toHaveLength(1)
    expect(imgPayload.data[0].b64_json).toBe('FINAL_IMG')
    expect(imgPayload.data[0].revised_prompt).toBe('赛博猫猫')
    expect(seenEvents.map((e) => e.type)).toEqual([
      'image_generation.partial_image',
      'image_generation.completed',
    ])
    expect(seenEvents[0].partialImage).toEqual({
      kind: 'dataUrl',
      value: 'data:image/png;base64,PART0',
    })

    const respPayload = await requestJson('https://sse.test/responses', { timeoutMs: 5000 })
    expect(respStreamCancelled).toBe(true)
    expect(extractImagesFromPayload(respPayload)).toEqual([
      { kind: 'dataUrl', value: 'data:image/png;base64,RESP_B64' },
    ])

    const donePayload = await requestJson('https://sse.test/chat-done', { timeoutMs: 5000 })
    expect(doneStreamCancelled).toBe(true)
    expect(extractImagesFromPayload(donePayload)).toEqual([
      { kind: 'url', value: 'https://cdn.test/done.png' },
    ])

    // 4) 真正卡死的流会触发 timeout 错误并取消 reader
    await expect(
      requestJson('https://sse.test/stalled', { timeoutMs: 40 }),
    ).rejects.toMatchObject({ name: 'ApiError', category: 'timeout' })
    expect(stalledCancelled).toBe(true)

    // 5) capabilities.ts：单次归一化后直接入缓存，缓存命中零重复 map 浅拷贝（同一引用）
    clearCapabilitiesCache()
    const orProvider = makeProvider({ baseURL: 'https://openrouter.ai/api/v1' })
    const firstCaps = await fetchOpenRouterCapabilities(orProvider, 'openai/gpt-image-2.6-sunburst')
    const secondCaps = await fetchOpenRouterCapabilities(orProvider, 'openai/gpt-image-2.6-sunburst')
    expect(capFetchCount).toBe(1)
    expect(firstCaps).not.toBeNull()
    expect(secondCaps).toBe(firstCaps)
    expect(firstCaps!.trial).toBe(true)
    expect(firstCaps!.markup).toBe(true)
    expect(firstCaps!.endpoints[0].supported_parameters).toMatchObject({
      output_format: { type: 'enum', values: ['png', 'webp', 'gif'] },
      complexity: { type: 'enum', values: ['low', 'medium', 'high'] },
      frame_count: { type: 'range', min: 2, max: GIF_MAX_FRAMES },
      frame_duration_ms: { type: 'range', min: 20, max: GIF_MAX_DURATION_MS },
      markup: { type: 'boolean' },
    })
    expect(firstCaps!.endpoints[1].supported_parameters).toMatchObject({
      output_format: { type: 'enum', values: ['png', 'gif'] },
      frame_count: { type: 'range', min: 2, max: GIF_MAX_FRAMES },
      frame_duration_ms: { type: 'range', min: 20, max: GIF_MAX_DURATION_MS },
    })
    expect(firstCaps!.endpoints[1].image_passthrough_parameters).toContain('markup')
    // 防止未来 ApiError import 误判未用
    expect(new ApiError('timeout', 't').category).toBe('timeout')

    // 6) Wan 2.7 specId 对齐（dashscope:wan-2.7）后，sequentialMode 与 thinkingMode 双向联动清空
    const dashProvider = makeProvider({ baseURL: 'https://dashscope.aliyuncs.com/api/v1' })
    const wan27Schema = getModelParamSchema(dashProvider, 'wan2.7-image-pro')
    expect(wan27Schema.specId).toBe('dashscope:wan-2.7')
    expect(
      sanitizeModelParamsPatch(
        wan27Schema,
        { ...wan27Schema.defaults, thinkingMode: true },
        { sequentialMode: 'auto' },
      ),
    ).toEqual({ sequentialMode: 'auto', thinkingMode: null })
    expect(
      sanitizeModelParamsPatch(
        wan27Schema,
        { ...wan27Schema.defaults, sequentialMode: 'auto', thinkingMode: null },
        { thinkingMode: true },
      ),
    ).toEqual({ thinkingMode: true, sequentialMode: '' })

    // 7) 公共 GIF clamp 辅助函数（gptImage.ts 统一维护，10ms 对齐一致）
    expect(clampGifFrames(99)).toBe(GIF_MAX_FRAMES)
    expect(clampGifFrames(1)).toBe(2)
    expect(clampGifDurationMs(126)).toBe(130)
    expect(clampGifDurationMs(124)).toBe(120)
    expect(clampGifDurationMs(5)).toBe(20)
    expect(clampGifDurationMs(9999)).toBe(GIF_MAX_DURATION_MS)

    // 8) BFL polling_url 反代域名改写：自建反代改写回反代 origin+path，官方直连保留区域主机
    const bflUrls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input)
        bflUrls.push(u)
        if (u.endsWith('/flux-2-pro')) {
          return new Response(
            JSON.stringify({
              id: 'task-99',
              polling_url: 'https://api.us2.bfl.ai/v1/get_result?id=task-99',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({ status: 'Ready', result: { sample: 'https://bfl.test/done.png' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    vi.useFakeTimers()
    const proxyBflPromise = generateImages({
      provider: makeProvider({ protocol: 'bfl', baseURL: 'https://gateway.test/bfl/v1' }),
      model: 'flux-2-pro',
      prompt: '反代轮询测试',
      refImages: [],
      params: { ratio: '1:1' },
    })
    await vi.advanceTimersByTimeAsync(1600)
    const proxyBflRes = await proxyBflPromise
    expect(proxyBflRes.images).toEqual([{ kind: 'url', value: 'https://bfl.test/done.png' }])
    expect(bflUrls).toEqual([
      'https://gateway.test/bfl/v1/flux-2-pro',
      'https://gateway.test/bfl/v1/get_result?id=task-99',
    ])

    bflUrls.length = 0
    const officialBflPromise = generateImages({
      provider: makeProvider({ baseURL: 'https://api.bfl.ai/v1' }),
      model: 'flux-2-pro',
      prompt: '官方直连保留区域主机',
      refImages: [],
      params: { ratio: '1:1' },
    })
    await vi.advanceTimersByTimeAsync(1600)
    await officialBflPromise
    vi.useRealTimers()
    expect(bflUrls).toEqual([
      'https://api.bfl.ai/v1/flux-2-pro',
      'https://api.us2.bfl.ai/v1/get_result?id=task-99',
    ])
  })

  it('handles multi-segment slugs, avoids Gemini/FLUX catch-all hijacking, aligns DeepInfra Gemini schemas, and passes specId to gateways', async () => {
    const fal = makeProvider({ protocol: 'fal', baseURL: 'https://fal.run' })
    const gemini = makeProvider({ protocol: 'google-gemini', baseURL: 'https://generativelanguage.googleapis.com/v1beta' })
    const bfl = makeProvider({ protocol: 'bfl', baseURL: 'https://api.bfl.ai/v1' })
    const deepinfra = makeProvider({ protocol: 'deepinfra', baseURL: 'https://api.deepinfra.com/v1/inference' })

    // 1) Multi-segment paths match their true model specs cleanly
    const falRecraftV41 = getModelParamSchema(fal, 'fal-ai/recraft/v4.1/pro/text-to-image')
    expect(falRecraftV41.specId).toBe('recraft:v4')
    expect(falRecraftV41.familyLabel).toContain('Recraft V4.1')

    const falRecraftVec = getModelParamSchema(fal, 'fal-ai/recraft/v4.1/text-to-vector')
    expect(falRecraftVec.specId).toBe('recraft:v4')
    expect(falRecraftVec.formats.map((f) => f.value)).toEqual(['svg'])

    expect(getModelParamSchema(fal, 'fal-ai/wan/v2.7/pro/text-to-image').specId).toBe('dashscope:wan-2.7')
    expect(getModelParamSchema(fal, 'fal-ai/wan/v2.6/text-to-image').specId).toBe('dashscope:wan-2.6-image')
    expect(getModelParamSchema(fal, 'fal-ai/minimax/image-01').specId).toBe('minimax:image-01')
    expect(getModelParamSchema(fal, 'fal-ai/krea/k3-edit').specId).toBe('krea:k3-edit')
    expect(getModelParamSchema(fal, 'fal-ai/ideogram/v4.6/edit').specId).toBe('ideogram:v4')
    expect(getModelParamSchema(fal, 'fal-ai/nano-banana/edit').specId).toBe('google:gemini-2.5-flash-image')
    expect(getModelParamSchema(fal, 'fal-ai/bria/text-to-image/3.2').adapted).toBe(true)

    // 2) google-gemini channel never hijacks unadapted or non-Gemini-3-Pro models (virtual-try-on-001 is now a dedicated GA spec per Ch 05 §5.4.5.2)
    for (const model of ['veo-3.0-generate-001', 'gemini-2.0-flash-exp', 'some-brand-new-google-model']) {
      const s = getModelParamSchema(gemini, model)
      expect(s.adapted).toBe(false)
      expect(s.specId).toBe('unadapted:raw-json')
    }
    expect(getModelParamSchema(gemini, 'virtual-try-on-001').specId).toBe('google:virtual-try-on')
    expect(getModelParamSchema(gemini, 'gemini-3-pro-image-preview').specId).toBe('google:gemini-3-pro-image')

    // 3) FLUX matchers never hijack community LoRAs / Redux / PuLID / ControlNet
    for (const model of [
      'flux-redux',
      'flux-pulid',
      'flux-controlnet',
      'flux-anime-lora',
      'fal-ai/flux-anime-dev-lora',
    ]) {
      const s = getModelParamSchema(fal, model)
      expect(s.adapted).toBe(false)
      expect(s.specId).toBe('unadapted:raw-json')
    }
    expect(getModelParamSchema(bfl, 'flux-pro-1.1').specId).toBe('bfl:flux-pro')
    expect(getModelParamSchema(fal, 'fal-ai/flux-pro/v1.1').specId).toBe('bfl:flux-pro')
    expect(getModelParamSchema(fal, 'fal-ai/flux/dev').specId).toBe('bfl:flux-1-dev-schnell')
    expect(getModelParamSchema(fal, 'fal-ai/flux/schnell').specId).toBe('bfl:flux-1-dev-schnell')

    // 4) DeepInfra Google Gemini family schemas (NB3 / NB2.1 / NB2 / Gemini 3 Pro) all trim to prompt + ratio + seed
    for (const model of [
      'google/nano-banana-3',
      'google/nano-banana-2.1',
      'google/nano-banana-2',
      'google/gemini-3-pro-image',
    ]) {
      const s = getModelParamSchema(deepinfra, model)
      expect(s.adapted).toBe(true)
      expect(s.sizeMode).toBe('ratio-only')
      expect(s.resolutions).toEqual([])
      expect(s.controls.map((c) => c.key)).toEqual(['seed'])
    }

    // 5) Every curated model across all providers resolves to an adapted isolated spec
    const protoBase: Record<string, string> = {
      'openai-images': 'https://api.openai.com/v1',
      'responses-image': 'https://api.openai.com/v1',
      openrouter: 'https://openrouter.ai/api/v1',
      'chat-image': 'https://openrouter.ai/api/v1',
      'google-gemini': 'https://generativelanguage.googleapis.com/v1beta',
      dashscope: 'https://dashscope.aliyuncs.com/api/v1',
      volcengine: 'https://ark.cn-beijing.volces.com/api/v3',
      xai: 'https://api.x.ai/v1',
      bfl: 'https://api.bfl.ai/v1',
      fal: 'https://fal.run',
      replicate: 'https://api.replicate.com/v1',
      recraft: 'https://external.api.recraft.ai/v1',
      together: 'https://api.together.xyz/v1',
      deepinfra: 'https://api.deepinfra.com/v1/inference',
    }
    for (const [proto, models] of Object.entries(CURATED_MODELS)) {
      if (!models) continue
      const prov = makeProvider({ protocol: proto as ProviderConfig['protocol'], baseURL: protoBase[proto] || 'https://api.example.com/v1' })
      for (const m of models) {
        expect(getModelParamSchema(prov, m).adapted, `${proto} :: ${m}`).toBe(true)
      }
    }

    // 6) Unadapted custom FLUX LoRA on fal.ai does not get misclassified by gateway executor
    const falBodies: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        falBodies.push(JSON.parse(String(init?.body || '{}')))
        return new Response(
          JSON.stringify({ images: [{ url: 'https://fal.test/lora.png' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    await generateImages({
      provider: fal,
      model: 'fal-ai/flux-anime-lora',
      prompt: 'anime catgirl',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k' },
    })
    expect(falBodies[0].resolution).toBeUndefined()
    expect(falBodies[0].aspect_ratio).toBeUndefined()
  })

  it('strictly enforces Chapter 01 (OpenAI / NewAPI / Google OpenAI compat) contracts across 2.6, 2.5, 2.0, 1.x, DALL-E, errors, and bridges', async () => {
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const pngBlob = new Blob([png1x1], { type: 'image/png' })
    const jpgBlob = new Blob([png1x1], { type: 'image/jpeg' })

    // 1) §1.1 Regional OpenAI data-residency endpoints treated as official OpenAI (no relay response_format/seed, strips openai/ prefix)
    const usOpenAi = makeProvider({ baseURL: 'https://us.api.openai.com/v1' })
    const euOpenAi = makeProvider({ baseURL: 'https://eu.api.openai.com/v1' })
    expect(resolveProtocol(usOpenAi)).toBe('openai-images')
    expect(resolveProtocol(euOpenAi)).toBe('openai-images')
    expect(getModelParamSchema(usOpenAi, 'gpt-image-2.6-sunburst').controls.map((c) => c.key)).not.toContain(
      'responseFormat',
    )

    // 2) R1 / R4 / R5 sanitizeModelParamsPatch mutual exclusion for transparent + jpeg / gif / svg
    const s26 = getModelParamSchema(makeProvider(), 'gpt-image-2.6-sunburst')
    expect(
      sanitizeModelParamsPatch(
        s26,
        { ...s26.defaults, background: 'transparent', outputFormat: 'png', streamOutput: true, partialImages: 2 },
        { outputFormat: 'svg' },
      ),
    ).toEqual({ outputFormat: 'svg', background: '', partialImages: null, streamOutput: null })
    expect(
      sanitizeModelParamsPatch(
        s26,
        { ...s26.defaults, outputFormat: 'gif' },
        { background: 'transparent' },
      ),
    ).toEqual({ background: 'transparent', outputFormat: 'png' })

    // 3) Upfront guards: 3840x3840 exceeds 8.29M px; GIF pixel budget includes n; DALL-E 2/3 prompt limits
    await expect(
      generateImages({
        provider: usOpenAi,
        model: 'gpt-image-2.6-sunburst',
        prompt: '4K square invalid',
        refImages: [],
        params: { size: '3840x3840' },
      }),
    ).rejects.toThrow(/3840x2160|8,294,400/)

    await expect(
      generateImages({
        provider: usOpenAi,
        model: 'gpt-image-2.6-flare',
        prompt: 'gif budget overflow with n=2',
        refImages: [],
        params: { outputFormat: 'gif', size: '512x512', frameCount: 16, n: 2 },
      }),
    ).rejects.toThrow(/8\.29M/)

    await expect(
      generateImages({
        provider: usOpenAi,
        model: 'dall-e-3',
        prompt: 'a'.repeat(4001),
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/4000/)

    await expect(
      generateImages({
        provider: usOpenAi,
        model: 'dall-e-2',
        prompt: 'a'.repeat(1001),
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/1000/)

    const sent: { url: string; headers: HeadersInit | undefined; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        sent.push({ url, headers: init?.headers, body: init?.body })
        if (url === 'https://err.test/403-model') {
          return new Response(
            JSON.stringify({
              error: {
                message: 'The model does not exist',
                type: 'invalid_request_error',
                code: 'model_not_found',
              },
            }),
            { status: 403, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://err.test/400-mod') {
          return new Response(
            JSON.stringify({
              error: {
                message: 'Blocked',
                type: 'image_generation_user_error',
                code: 'moderation_blocked',
                moderation_details: { moderation_stage: 'input', categories: ['violence'] },
              },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://err.test/429-rate') {
          return new Response(
            JSON.stringify({
              error: { message: 'Slow down', type: 'requests', code: 'rate_limit_exceeded' },
            }),
            { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '12' } },
          )
        }
        if (url === 'https://newapi.test/v1/images/edits-sse') {
          // §1.6.1 #2: NewAPI synthetic SSE on edits emits image_generation.completed without output_format
          const syntheticSse =
            'event: image_generation.completed\n' +
            'data: {"type":"image_generation.completed","b64_json":"SYNTH_EDIT"}\n\n' +
            'data: [DONE]\n'
          return new Response(syntheticSse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        return new Response(JSON.stringify({ data: [{ b64_json: 'AAAA' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    // 4) §1.3.1 & R4: svg object omitted when svgModel is empty; multipart edits sends svg[model] & svg[reasoning][effort] and strips transparent bg
    await generateImages({
      provider: usOpenAi,
      model: 'openai/gpt-image-2.6-sunburst',
      prompt: 'vector icon',
      refImages: [],
      params: {
        outputFormat: 'svg',
        background: 'transparent',
        svgModel: '',
        svgReasoningEffort: 'high',
        safetyIdentifier: 'usr_hash_1',
        seed: 7,
      },
    })
    const svgGen = JSON.parse(String(sent.at(-1)!.body))
    expect(svgGen.model).toBe('gpt-image-2.6-sunburst')
    expect(svgGen.svg).toBeUndefined()
    expect(svgGen.background).toBeUndefined()
    expect(svgGen.seed).toBeUndefined()
    expect(svgGen.safety_identifier).toBe('usr_hash_1')
    expect(svgGen.user).toBeUndefined()

    await generateImages({
      provider: usOpenAi,
      model: 'gpt-image-2.6-sunburst',
      prompt: 'vectorize logo',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      params: {
        outputFormat: 'svg',
        background: 'transparent',
        svgModel: 'gpt-5.6-sol',
        svgReasoningEffort: 'medium',
        n: 4,
      },
    })
    const svgEditForm = sent.at(-1)!.body as FormData
    expect(svgEditForm.get('svg[model]')).toBe('gpt-5.6-sol')
    expect(svgEditForm.get('svg[reasoning][effort]')).toBe('medium')
    expect(svgEditForm.get('n')).toBe('1')
    expect(svgEditForm.get('background')).toBeNull()

    // 5) §1.3.1 & R5: GIF edits with static reference image sends frame_count & frame_duration_ms in FormData
    await generateImages({
      provider: usOpenAi,
      model: 'gpt-image-2.6-flare',
      prompt: 'animate campfire',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      params: {
        outputFormat: 'gif',
        background: 'transparent',
        frameCount: 8,
        frameDurationMs: 150,
      },
    })
    const gifEditForm = sent.at(-1)!.body as FormData
    expect(gifEditForm.get('output_format')).toBe('gif')
    expect(gifEditForm.get('frame_count')).toBe('8')
    expect(gifEditForm.get('frame_duration_ms')).toBe('150')
    expect(gifEditForm.get('background')).toBeNull()

    // 6) §1.3.4 & R3: gpt-image-1-mini clamps input_fidelity high -> low, and JPEG base + mask uploads image-1.png
    await generateImages({
      provider: usOpenAi,
      model: 'gpt-image-1-mini',
      prompt: 'inpaint sky',
      refImages: [{ blob: jpgBlob, mime: 'image/jpeg', width: 1, height: 1 }],
      markup: { blob: pngBlob, mime: 'image/png', width: 1, height: 1 },
      params: { inputFidelity: 'high' },
    })
    const miniForm = sent.at(-1)!.body as FormData
    expect(miniForm.get('input_fidelity')).toBe('low')
    expect((miniForm.get('image') as File).name).toBe('image-1.png')
    expect((miniForm.get('mask') as File).name).toBe('mask.png')

    // 7) §1.6.1 #3: NewAPI relay sends user alongside safety_identifier as fallback; synthetic edits SSE decoded cleanly
    const newApi = makeProvider({ protocol: 'openai-images', baseURL: 'https://newapi.test/v1' })
    await generateImages({
      provider: newApi,
      model: 'gpt-image-2.5-flare-2026-09-08',
      prompt: 'fast render',
      refImages: [],
      params: { complexity: 'low', safetyIdentifier: 'relay_uid_42', streamOutput: true, partialImages: 0 },
    })
    const relayBody = JSON.parse(String(sent.at(-1)!.body))
    expect(relayBody).toMatchObject({
      complexity: 'low',
      safety_identifier: 'relay_uid_42',
      user: 'relay_uid_42',
      stream: true,
      partial_images: 0,
    })

    const synthEditRes = await generateImages({
      provider: makeProvider({
        protocol: 'openai-images',
        baseURL: 'https://newapi.test/v1',
        editEndpoint: 'https://newapi.test/v1/images/edits-sse',
      }),
      model: 'gpt-image-2.6-sunburst',
      prompt: 'edit stream',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      params: { streamOutput: true },
    })
    expect(synthEditRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,SYNTH_EDIT' }])

    // 8) §1.6.2: NewAPI qwen-image-edit hybrid bridge uses /v1/images/edits JSON + DashScope input.messages + asterisk size
    await generateImages({
      provider: newApi,
      model: 'qwen-image-edit',
      prompt: '换成夜晚霓虹街道',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { size: '1024x1024', negativePrompt: '模糊', promptExtend: true, watermark: false, n: 1 },
    })
    const qwenBridgeCall = sent.at(-1)!
    expect(qwenBridgeCall.url).toBe('https://newapi.test/v1/images/edits')
    expect(typeof qwenBridgeCall.body).toBe('string')
    const qwenBridgeBody = JSON.parse(String(qwenBridgeCall.body))
    expect(qwenBridgeBody.model).toBe('qwen-image-edit')
    expect(qwenBridgeBody.input.messages[0].content).toHaveLength(2)
    expect(qwenBridgeBody.parameters).toMatchObject({
      size: '1024*1024',
      negative_prompt: '模糊',
      prompt_extend: true,
      watermark: false,
      n: 1,
    })

    // 9) §1.6.4: Google AI Studio OpenAI-compatible layer (/v1beta/openai/images/generations)
    const googleCompat = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    })
    expect(resolveProtocol(googleCompat)).toBe('openai-images')
    expect(buildAuthHeaders(googleCompat)).toEqual({ Authorization: 'Bearer sk-test' })
    expect(getModelParamSchema(googleCompat, 'gemini-2.5-flash-image').controls.map((c) => c.key)).not.toContain(
      'groundingSearch',
    )
    expect(getModelParamSchema(googleCompat, 'gemini-3-pro-image-preview').controls.map((c) => c.key)).toContain(
      'groundingSearch',
    )

    // Rejects edits (not implemented on /v1beta/openai/)
    await expect(
      generateImages({
        provider: googleCompat,
        model: 'gemini-3-pro-image-preview',
        prompt: 'edit image',
        refImages: [{ blob: pngBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/\/images\/edits|原生/)

    // Sends 5 standard fields + single-layer extra_body.google (tools only on Gemini 3+, omitted on 2.5)
    await generateImages({
      provider: googleCompat,
      model: 'gemini-3-pro-image-preview',
      prompt: 'today weather poster',
      refImages: [],
      params: {
        ratio: '16:9',
        groundingSearch: true,
        n: 2,
        extraOptions: '{"extra_body":{"google":{"safety_settings":[{"category":"HARM_CATEGORY_HATE_SPEECH","threshold":"BLOCK_NONE"}]}}}',
      },
    })
    const gCompatCall = sent.at(-1)!
    expect(gCompatCall.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/images/generations')
    const gCompatBody = JSON.parse(String(gCompatCall.body))
    expect(gCompatBody).toEqual({
      model: 'gemini-3-pro-image-preview',
      prompt: 'today weather poster',
      n: 2,
      response_format: 'b64_json',
      extra_body: {
        google: {
          aspect_ratio: '16:9',
          tools: [{ google_search: {} }],
          safety_settings: [{ category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' }],
        },
      },
    })

    await generateImages({
      provider: googleCompat,
      model: 'gemini-2.5-flash-image',
      prompt: 'cat',
      refImages: [],
      params: { ratio: '1:1', groundingSearch: true },
    })
    const g25CompatBody = JSON.parse(String(sent.at(-1)!.body))
    expect(g25CompatBody.extra_body?.google?.tools).toBeUndefined()
    expect(g25CompatBody.extra_body?.google?.aspect_ratio).toBe('1:1')

    // 10) §1.5.3: Structured OpenAI error parsing (403 model_not_found != auth, 400 moderation_blocked with details, 429 Retry-After)
    await expect(requestJson('https://err.test/403-model')).rejects.toMatchObject({
      category: 'configuration',
      message: expect.stringMatching(/model_not_found/),
    })
    await expect(requestJson('https://err.test/400-mod')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/moderation_blocked.*stage=input.*violence/),
    })
    await expect(requestJson('https://err.test/429-rate')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/rate_limit_exceeded.*12s/),
    })
  })

  it('strictly enforces Chapter 02 (OpenRouter Images, Regional, Jobs, Chat boundaries, Passthrough, SSE & Errors) contracts', async () => {
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ])
    const pngBlob = new Blob([png1x1], { type: 'image/png' })

    // 1) §2.1 & §2.1.3: Regional OpenRouter hosts (eu/us) + /images/jobs complete path + curated slugs
    for (const url of [
      'https://openrouter.ai/api/v1',
      'https://eu.openrouter.ai/api/v1',
      'https://us.openrouter.ai/api/v1',
    ]) {
      expect(isOpenRouterUrl(url)).toBe(true)
      expect(resolveProtocol(makeProvider({ baseURL: url }))).toBe('openrouter')
    }
    expect(
      resolveImageEndpoint(
        makeProvider({ baseURL: 'https://eu.openrouter.ai/api/v1/images/jobs' }),
        'black-forest-labs/flux.2-max',
        false,
      ),
    ).toBe('https://eu.openrouter.ai/api/v1/images/jobs')
    expect(CURATED_MODELS.openrouter).toContain('black-forest-labs/flux-3-1-image')
    expect(CURATED_MODELS.openrouter).not.toContain('black-forest-labs/flux-3.1-image')
    expect(CURATED_MODELS.openrouter).not.toContain('openai/gpt-image-1.5')
    expect(CURATED_MODELS['chat-image']).not.toContain('black-forest-labs/flux.2-pro')
    expect(CURATED_MODELS['chat-image']).not.toContain('bytedance-seed/seedream-5-5')
    expect(CURATED_MODELS['chat-image']).not.toContain('sourceful/riverflow-v2.6-pro')

    // 2) §2.2 Schemas strictly aligned for OpenRouter
    const orProvider = makeProvider({ baseURL: 'https://openrouter.ai/api/v1' })
    const or26 = getModelParamSchema(orProvider, 'openai/gpt-image-2.6-sunburst')
    expect(or26.ratios).toHaveLength(15)
    expect(or26.controls.map((c) => c.key)).not.toContain('inputFidelity')
    expect(or26.controls.map((c) => c.key)).toContain('streamOutput')

    const orGpt2 = getModelParamSchema(orProvider, 'openai/gpt-image-2')
    const orGpt2Bg = orGpt2.controls.find((c) => c.key === 'background')
    expect(orGpt2Bg?.kind === 'pills' && orGpt2Bg.options.map((o) => o.value)).not.toContain('transparent')

    const orGpt54 = getModelParamSchema(orProvider, 'openai/gpt-5.4-image-2')
    expect(orGpt54.ratios).toHaveLength(11)
    const orGpt54Bg = orGpt54.controls.find((c) => c.key === 'background')
    expect(orGpt54Bg?.kind === 'pills' && orGpt54Bg.options.map((o) => o.value)).toEqual(['', 'auto', 'opaque'])

    const orFlux3Klein = getModelParamSchema(orProvider, 'black-forest-labs/flux-3-image-klein')
    expect(orFlux3Klein.resolutions).toEqual(['768', '1k', '1.5k', '2k', '4k'])
    expect(orFlux3Klein.formats.map((f) => f.value)).toEqual(['', 'png', 'jpeg'])

    const orFlux31 = getModelParamSchema(orProvider, 'black-forest-labs/flux-3-1-image')
    expect(orFlux31.controls.map((c) => c.key)).toContain('bflGrounding')
    expect(orFlux31.controls.map((c) => c.key)).not.toContain('seed')

    const orSd55 = getModelParamSchema(orProvider, 'bytedance-seed/seedream-5-5')
    expect(orSd55.ratios).toHaveLength(18)
    expect(orSd55.controls.map((c) => c.key)).toContain('size')
    expect(orSd55.controls.map((c) => c.key)).not.toContain('textRecognition')

    const orSd5Lite = getModelParamSchema(orProvider, 'bytedance-seed/seedream-5-0-lite')
    expect(orSd5Lite.maxCount).toBe(4)
    expect(orSd5Lite.controls.map((c) => c.key)).toContain('seed')

    const orRf25Fast = getModelParamSchema(orProvider, 'sourceful/riverflow-v2.5-fast')
    expect(orRf25Fast.controls.map((c) => c.key)).not.toContain('background')

    const orHy35 = getModelParamSchema(orProvider, 'tencent/hy-image-v3.5-preview')
    expect(orHy35.resolutions).toEqual(['1k', '1.5k', '2k', '4k'])

    const orRecraftStyles = getModelParamSchema(orProvider, 'recraft/recraft-v4-styles-pro')
    expect(orRecraftStyles.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['styleId', 'styleMatch', 'size']),
    )
    expect(supportsPromptlessTask('recraft/recraft-v4.1-utility', {})).toBe(true)

    // 3) Mock fetch for discovery, passthrough routing, async jobs, chat boundaries, and error envelopes
    const sent: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = []
    let jobPollCount = 0
    clearCapabilitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers as Record<string, string>) || {}
        sent.push({ url, method, headers, body: init?.body })

        if (url.includes('/models?output_modalities=image')) {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'google/gemini-nano-banana-3', endpoints: ['/api/v1/chat/completions', '/api/v1/images'] },
                { id: 'google/gemini-nano-banana-2.1:batch', endpoints: ['/api/v1/batches'] },
                { id: 'black-forest-labs/flux.2-pro', endpoints: ['/api/v1/images'] },
                { id: 'openai/gpt-5.4-image-2', endpoints: ['/api/v1/chat/completions', '/api/v1/images'] },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/flux.2-klein-4b/endpoints')) {
          // akashml listed first with no passthrough; black-forest-labs second WITH passthrough
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_slug: 'akashml',
                    provider_tag: 'akashml',
                    supported_parameters: { n: { type: 'range', min: 1, max: 10 } },
                    allowed_passthrough_parameters: [],
                  },
                  {
                    provider_slug: 'black-forest-labs',
                    provider_tag: 'black-forest-labs',
                    supported_parameters: { n: { type: 'range', min: 1, max: 10 } },
                    allowed_passthrough_parameters: ['steps', 'guidance', 'safety_tolerance'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/seedream-5-5/endpoints')) {
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_slug: 'seed',
                    provider_tag: 'seed',
                    supported_parameters: { n: { type: 'range', min: 1, max: 1 } },
                    allowed_passthrough_parameters: ['layer_decomposition', 'layer_decomposition_options'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/recraft-v4-styles-pro/endpoints')) {
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_slug: 'recraft',
                    provider_tag: 'recraft',
                    supported_parameters: { input_references: { type: 'range', min: 1, max: 10 } },
                    allowed_passthrough_parameters: ['style_id', 'style_match', 'controls', 'random_seed'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/k3-edit/endpoints')) {
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_slug: 'krea',
                    provider_tag: 'krea',
                    supported_parameters: { input_references: { type: 'range', min: 1, max: 8 } },
                    allowed_passthrough_parameters: ['skip_prompt_expansion', 'thinking_mode'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/minimax-h3-image/endpoints')) {
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_slug: 'minimax',
                    provider_tag: 'minimax',
                    supported_parameters: { n: { type: 'range', min: 1, max: 10 } },
                    allowed_passthrough_parameters: ['disable_prompt_enhanced'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/endpoints')) {
          return new Response('Not Found', { status: 404 })
        }
        if (url === 'https://eu.openrouter.ai/api/v1/images/jobs' && method === 'POST') {
          return new Response(
            JSON.stringify({
              id: 'gen-img-eu-1',
              status: 'pending',
              polling_url: 'https://eu.openrouter.ai/api/v1/images/jobs/gen-img-eu-1',
            }),
            { status: 202, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://eu.openrouter.ai/api/v1/images/jobs/gen-img-eu-1' && method === 'GET') {
          jobPollCount += 1
          if (jobPollCount === 1) {
            return new Response(JSON.stringify({ id: 'gen-img-eu-1', status: 'in_progress' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            })
          }
          return new Response(
            JSON.stringify({
              id: 'gen-img-eu-1',
              status: 'completed',
              urls: ['https://storage.googleapis.com/openrouter-eu/out.png'],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://or-err.test/402-inflight') {
          return new Response(
            JSON.stringify({
              error: {
                code: 402,
                message: 'in-flight full',
                metadata: { limit_source: 'openrouter_in_flight_budget', reason: 'in_flight_budget_exhausted' },
              },
            }),
            { status: 402, headers: { 'content-type': 'application/json', 'retry-after': '8' } },
          )
        }
        if (url === 'https://or-err.test/402-weight') {
          return new Response(
            JSON.stringify({
              error: {
                code: 402,
                message: 'too expensive',
                metadata: { limit_source: 'openrouter_credits', reason: 'weight_exceeds_budget' },
              },
            }),
            { status: 402, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://or-err.test/402-key-compat') {
          return new Response(
            JSON.stringify({
              error: { code: 402, message: 'key limit', metadata: { limit_source: 'openrouter_key_limit' } },
            }),
            { status: 402, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://or-err.test/403-workspace') {
          return new Response(
            JSON.stringify({
              error: { code: 403, message: 'ws', metadata: { limit_source: 'openrouter_workspace_budget' } },
            }),
            { status: 403, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://or-err.test/403-guardrail') {
          return new Response(
            JSON.stringify({
              error: {
                code: 403,
                message: 'guardrail',
                metadata: {
                  limit_source: 'openrouter_guardrail_budget',
                  scope: 'team-art',
                  spend_usd: 50,
                  limit_usd: 50,
                  resets_at: '2026-12-16T00:00:00Z',
                },
              },
            }),
            { status: 403, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://or-err.test/429-numeric') {
          return new Response(JSON.stringify({ error: { code: 429, message: 'rate limited' } }), {
            status: 429,
            headers: { 'content-type': 'application/json', 'retry-after': '15' },
          })
        }
        if (url === 'https://or-err.test/524') {
          return new Response('timeout', { status: 524 })
        }
        if (url === 'https://or-err.test/529') {
          return new Response('overloaded', { status: 529 })
        }
        return new Response(JSON.stringify({ data: [{ b64_json: 'AAAA' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    // 4) §2.1.1 & §2.1.2 #3: Public OpenRouter /models?output_modalities=image omits Auth and filters Chat-capable models
    const orChatProv = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://openrouter.ai/api/v1/chat/completions',
    })
    const { models: chatModels } = await fetchProviderModels(orChatProv)
    expect(chatModels.map((m) => m.id)).toEqual([
      'google/gemini-nano-banana-3',
      'openai/gpt-5.4-image-2',
    ])
    expect(sent.at(-1)!.headers.Authorization).toBeUndefined()

    // 5) §2.1 & §2.2 & §2.3.1: OpenRouter Chat blocks pure-image models & emits "512" (never "0.5K") + strips transparent on gpt-5.4-image-2
    await expect(
      generateImages({
        provider: orChatProv,
        model: 'black-forest-labs/flux.2-pro',
        prompt: 'cyberpunk',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/\/api\/v1\/images/)

    await generateImages({
      provider: orChatProv,
      model: 'google/gemini-3.1-flash-image',
      prompt: 'pixel icon',
      refImages: [],
      params: { resolution: '512', ratio: '1:1' },
    })
    const orChatGeminiBody = JSON.parse(String(sent.at(-1)!.body))
    expect(orChatGeminiBody.modalities).toEqual(['image', 'text'])
    expect(orChatGeminiBody.image_config).toEqual({ aspect_ratio: '1:1', image_size: '512' })

    await generateImages({
      provider: orChatProv,
      model: 'openai/gpt-5.4-image-2',
      prompt: 'sticker',
      refImages: [],
      params: { background: 'transparent', ratio: '16:9' },
    })
    const orChat54Body = JSON.parse(String(sent.at(-1)!.body))
    expect(orChat54Body.image_config?.background).toBeUndefined()

    // 6) §2.2.3: flux.2-klein-4b smartly selects black-forest-labs over akashml when passthrough params requested
    await generateImages({
      provider: orProvider,
      model: 'black-forest-labs/flux.2-klein-4b',
      prompt: 'neon fox',
      refImages: [],
      params: { steps: 20, guidanceScale: 4, safetyTolerance: 3 },
    })
    const kleinBody = JSON.parse(String(sent.at(-1)!.body))
    expect(kleinBody.provider).toEqual({
      order: ['black-forest-labs'],
      options: {
        'black-forest-labs': { steps: 20, guidance: 4, safety_tolerance: 3 },
      },
    })

    // 7) §2.2.4 & §2.4.2: Seedream 5.5 layer_decomposition forces layer_decomposition_options.max_images (2..16) & n=1
    await generateImages({
      provider: orProvider,
      model: 'bytedance-seed/seedream-5-5',
      prompt: 'poster layers',
      refImages: [],
      params: { imageTask: 'LAYER_DECOMPOSITION', n: 4, maxImages: 50, textRecognition: true },
    })
    const sd55Body = JSON.parse(String(sent.at(-1)!.body))
    expect(sd55Body.n).toBe(1)
    expect(sd55Body.provider?.options?.seed).toEqual({
      layer_decomposition: true,
      layer_decomposition_options: { max_images: 16 },
    })

    // 8) §2.2.6: Recraft V4.1 Utility omits blank prompt; Recraft V4 Styles routes style_id/style_match/random_seed and deletes top-level seed
    await generateImages({
      provider: orProvider,
      model: 'recraft/recraft-v4.1-utility',
      prompt: '',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: {},
    })
    const utilBody = JSON.parse(String(sent.at(-1)!.body))
    expect(utilBody.prompt).toBeUndefined()
    expect(utilBody.input_references).toHaveLength(1)

    await generateImages({
      provider: orProvider,
      model: 'recraft/recraft-v4-styles-pro',
      prompt: 'brand icon',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { styleMatch: 'precise', seed: 777 },
    })
    const stylesBody = JSON.parse(String(sent.at(-1)!.body))
    expect(stylesBody.seed).toBeUndefined()
    expect(stylesBody.provider?.options?.recraft).toEqual({
      style_match: 'precise',
      random_seed: 777,
    })

    // 9) §2.2.6: Krea K3 Edit omits n, requires refs, forwards skip_prompt_expansion & thinking_mode; MiniMax forwards disable_prompt_enhanced
    await expect(
      generateImages({
        provider: orProvider,
        model: 'krea/k3-edit',
        prompt: 'relight',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/1–8|1-8/)

    await generateImages({
      provider: orProvider,
      model: 'krea/k3-edit',
      prompt: 'relight',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { n: 2, promptExtend: false, thinkingMode: true },
    })
    const kreaBody = JSON.parse(String(sent.at(-1)!.body))
    expect(kreaBody.n).toBeUndefined()
    expect(kreaBody.provider?.options?.krea).toEqual({
      skip_prompt_expansion: true,
      thinking_mode: true,
    })

    await generateImages({
      provider: orProvider,
      model: 'minimax/minimax-h3-image',
      prompt: 'exact prompt',
      refImages: [],
      params: { promptExtend: false },
    })
    expect(JSON.parse(String(sent.at(-1)!.body)).provider?.options?.minimax).toEqual({
      disable_prompt_enhanced: true,
    })

    // 10) §2.2.2 & §2.2.5: GPT Image 2.6 GIF disables stream, omits resolution, strips transparent; Riverflow 2.5 Fast strips transparent without forcing png
    await generateImages({
      provider: orProvider,
      model: 'openai/gpt-image-2.6-sunburst',
      prompt: 'blink gif',
      refImages: [],
      params: {
        outputFormat: 'gif',
        background: 'transparent',
        streamOutput: true,
        resolution: '2k',
        ratio: '16:9',
      },
    })
    const orGifBody = JSON.parse(String(sent.at(-1)!.body))
    expect(orGifBody.stream).toBe(false)
    expect(orGifBody.resolution).toBeUndefined()
    expect(orGifBody.background).toBeUndefined()
    expect(orGifBody.aspect_ratio).toBe('16:9')

    await generateImages({
      provider: orProvider,
      model: 'sourceful/riverflow-v2.5-fast',
      prompt: 'fast shot',
      refImages: [],
      params: { background: 'transparent' },
    })
    const rfFastBody = JSON.parse(String(sent.at(-1)!.body))
    expect(rfFastBody.background).toBeUndefined()
    expect(rfFastBody.output_format).toBeUndefined()

    // 11) §2.3.2: OpenRouter Async Jobs (/api/v1/images/jobs) rejects stream/zdr/decompose and polls regional polling_url
    const euJobsProvider = makeProvider({ baseURL: 'https://eu.openrouter.ai/api/v1/images/jobs' })
    await expect(
      generateImages({
        provider: euJobsProvider,
        model: 'black-forest-labs/flux.2-max',
        prompt: 'eu test',
        refImages: [],
        params: { streamOutput: true },
      }),
    ).rejects.toThrow(/stream/)
    await expect(
      generateImages({
        provider: euJobsProvider,
        model: 'black-forest-labs/flux.2-max',
        prompt: 'eu zdr',
        refImages: [],
        params: { zdr: true },
      }),
    ).rejects.toThrow(/ZDR/)

    vi.useFakeTimers()
    const jobPromise = generateImages({
      provider: euJobsProvider,
      model: 'black-forest-labs/flux.2-max',
      prompt: 'eu architecture',
      refImages: [],
      params: {},
    })
    await vi.advanceTimersByTimeAsync(4000)
    const jobRes = await jobPromise
    vi.useRealTimers()
    expect(jobRes.images).toEqual([
      { kind: 'url', value: 'https://storage.googleapis.com/openrouter-eu/out.png' },
    ])

    // 12) §2.3.4, §2.4.1, §2.4.2: openrouter:image_generation tool output + SSE text_chunk SVG & error + Chat mid-stream error
    const serverToolPayload = {
      output: [
        {
          type: 'openrouter:image_generation',
          status: 'completed',
          result: 'data:image/png;base64,SERVERTOOL',
          prompt: 'actual tool prompt',
          revisedPrompt: 'refined tool prompt',
        },
        {
          type: 'openrouter:image_generation',
          status: 'failed',
          result: null,
          error: 'blocked',
        },
        {
          type: 'message',
          content: [{ type: 'output_text', text: 'Here: ![preview](/mnt/data/0.png)' }],
        },
      ],
    }
    expect(extractImagesFromPayload(serverToolPayload)).toEqual([
      { kind: 'dataUrl', value: 'data:image/png;base64,SERVERTOOL' },
    ])
    expect(extractRevisedPromptFromPayload(serverToolPayload)).toBe('refined tool prompt')

    const svgChunkStream = [
      ':',
      'data: {"type":"image_generation.text_chunk","phase":"reasoning","text":"thinking..."}',
      'data: {"type":"image_generation.text_chunk","phase":"content","text":"<svg xmlns=\\"http://www.w3.org/2000/svg\\">"}',
      'data: {"type":"image_generation.text_chunk","phase":"content","text":"<circle r=\\"5\\"/></svg>"}',
      'data: [DONE]',
    ].join('\n')
    const svgExtracted = extractImagesFromPayload(parseSseEventStreamPayload(svgChunkStream))
    expect(svgExtracted).toHaveLength(1)
    expect(svgExtracted[0].value.startsWith('data:image/svg+xml;base64,')).toBe(true)

    const failedChunkStream = [
      'data: {"type":"image_generation.text_chunk","phase":"content","text":"<svg>partial"}',
      'data: {"type":"error","error":{"message":"Generation failed","code":"server_error"}}',
      'data: [DONE]',
    ].join('\n')
    expect(extractImagesFromPayload(parseSseEventStreamPayload(failedChunkStream))).toEqual([])
    expect(parseSseEventStreamPayload(failedChunkStream)).toMatchObject({
      error: { message: 'Generation failed' },
    })

    const chatMidErrStream = [
      ': OPENROUTER PROCESSING',
      'data: {"id":"gen-1","choices":[{"index":0,"delta":{},"finish_reason":"error"}],"error":{"code":502,"message":"Upstream crashed"}}',
      'data: [DONE]',
    ].join('\n')
    expect(parseSseEventStreamPayload(chatMidErrStream)).toMatchObject({
      error: { code: 502, message: 'Upstream crashed' },
    })

    // 13) §2.4.3: Structured OpenRouter error handling (402, 403 budgets != auth, 429 numeric, 524, 529)
    await expect(requestJson('https://or-err.test/402-inflight')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/openrouter_in_flight_budget.*8s/),
    })
    await expect(requestJson('https://or-err.test/402-weight')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/weight_exceeds_budget/),
    })
    await expect(requestJson('https://or-err.test/402-key-compat')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/openrouter_key_limit/),
    })
    await expect(requestJson('https://or-err.test/403-workspace')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/openrouter_workspace_budget/),
    })
    await expect(requestJson('https://or-err.test/403-guardrail')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/openrouter_guardrail_budget.*team-art.*\$50\/\$50/),
    })
    await expect(requestJson('https://or-err.test/429-numeric')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/429.*15s/),
    })
    await expect(requestJson('https://or-err.test/524')).rejects.toMatchObject({
      category: 'timeout',
      message: expect.stringMatching(/524/),
    })
    await expect(requestJson('https://or-err.test/529')).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/529/),
    })
  })

  it('strictly enforces Chapter 03 (Chat Completions Image) contracts across OpenRouter, Vercel AI Gateway, Google compat, NewAPI, LiteLLM, and 4-tier SSE extraction', async () => {
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([png1x1], { type: 'image/png' })

    // 1) Host classifiers & Chat schemas (§3.1, §3.3.1, §3.3.2)
    expect(isOpenRouterRegionalUrl('https://us.openrouter.ai/api/v1')).toBe(true)
    expect(isOpenRouterRegionalUrl('https://eu.openrouter.ai/api/v1/chat/completions')).toBe(true)
    expect(isOpenRouterRegionalUrl('https://openrouter.ai/api/v1')).toBe(false)
    expect(isVercelAiGatewayUrl('https://ai-gateway.vercel.sh/v1')).toBe(true)
    expect(
      resolveProtocol(makeProvider({ baseURL: 'https://ai-gateway.vercel.sh/v1/chat/completions' })),
    ).toBe('chat-image')

    const orChatProv = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://openrouter.ai/api/v1',
    })
    const gpt54ChatSchema = getModelParamSchema(orChatProv, 'openai/gpt-5.4-image-2')
    expect(gpt54ChatSchema.maxCount).toBe(1)
    expect(gpt54ChatSchema.sizeMode).toBe('ratio-only')
    expect(gpt54ChatSchema.resolutions).toEqual([])
    expect(gpt54ChatSchema.controls.some((c) => c.key === 'streamOutput')).toBe(true)

    const g31LiteChatSchema = getModelParamSchema(orChatProv, 'google/gemini-3.1-flash-lite-image')
    expect(g31LiteChatSchema.resolutions).toEqual(['512', '1k'])
    expect(g31LiteChatSchema.controls.some((c) => c.key === 'streamOutput')).toBe(true)
    expect(g31LiteChatSchema.controls.some((c) => c.key === 'includeThoughts')).toBe(false)

    const nb3ChatSchema = getModelParamSchema(orChatProv, 'google/gemini-nano-banana-3')
    expect(nb3ChatSchema.controls.some((c) => c.key === 'streamOutput')).toBe(true)
    expect(nb3ChatSchema.controls.some((c) => c.key === 'includeThoughts')).toBe(false)
    expect(nb3ChatSchema.controls.some((c) => c.key === 'seed')).toBe(false)

    // 2) §3.1 & §3.4.5: Google official OpenAI compat /v1beta/openai/chat/completions blocked upfront
    const googleCompatChat = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    })
    await expect(
      generateImages({
        provider: googleCompatChat,
        model: 'gemini-3.1-flash-image-preview',
        prompt: 'sunset',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({
      category: 'configuration',
      message: expect.stringMatching(/\/images\/generations/),
    })

    // 3) §3.1, §3.2 & §3.4.5: Vercel AI Gateway blocks pure-image models & requires modalities: ["text", "image"]
    const vercelChat = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://ai-gateway.vercel.sh/v1',
    })
    for (const pureModel of [
      'bfl/flux-2-pro',
      'openai/gpt-image-2',
      'spacexai/grok-imagine-image',
      'recraft/recraft-v4-pro',
    ]) {
      await expect(
        generateImages({
          provider: vercelChat,
          model: pureModel,
          prompt: 'poster',
          refImages: [],
          params: {},
        }),
      ).rejects.toMatchObject({
        category: 'configuration',
        message: expect.stringMatching(/\/v1\/images\/generations/),
      })
    }

    const sent: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        sent.push({ url, body: parsedBody })

        if (url === 'https://eu.openrouter.ai/api/v1/chat/completions-403') {
          return new Response(
            JSON.stringify({
              error: { code: 403, message: 'openrouter:image_generation server tool requires global host' },
            }),
            { status: 403, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://chat-sse.test/v1/chat/completions') {
          const sse = [
            ': OPENROUTER PROCESSING',
            'data: {"id":"gen-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Done:"},"finish_reason":null}],"usage":null}',
            'data: {"id":"gen-1","choices":[{"index":0,"delta":{"images":[{"image_url":{"url":"https://cdn.example.com/sse-out.png"}}],"reasoning_details":[{"type":"reasoning.encrypted","data":"SIG123"}]},"finish_reason":"stop"}],"usage":{"prompt_tokens":10}}',
            'data: [DONE]',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url === 'https://chat-filter.test/v1/chat/completions') {
          return new Response(
            JSON.stringify({
              choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'content_filter' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://chat-mid-err.test/v1/chat/completions') {
          const sse = [
            'data: {"id":"gen-2","choices":[{"index":0,"delta":{"content":"Generating..."},"finish_reason":null}]}',
            'data: {"id":"gen-2","choices":[{"index":0,"delta":{},"finish_reason":"error"}],"error":{"code":502,"message":"Upstream crashed mid-stream"}}',
            'data: [DONE]',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url === 'https://chat-text-only.test/v1/chat/completions') {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: 'Please clarify what style you prefer.' },
                  finish_reason: 'stop',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url === 'https://openrouter.ai/api/v1/chat/completions' && Array.isArray(parsedBody.tools)) {
          // Server tool response with hallucinated markdown link + virtual sandbox path, and no images[]
          return new Response(
            JSON.stringify({
              choices: [
                {
                  index: 0,
                  message: {
                    role: 'assistant',
                    content: 'Preview: ![fake](/mnt/data/0.png) ![hallucinated](https://evil.test/fake.png)',
                  },
                  finish_reason: 'stop',
                },
              ],
              usage: { server_tool_use_details: { 'openrouter:image_generation': { count: 1 } } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: 'ok',
                  images: [{ image_url: { url: 'data:image/png;base64,AAAA' } }],
                },
                finish_reason: 'stop',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // Vercel AI Gateway multimodal LLM sends modalities: ["text", "image"], string content for T2I, and no OpenRouter-only image_config
    await generateImages({
      provider: vercelChat,
      model: 'google/gemini-3.1-flash-image-preview',
      prompt: 'minimalist watch',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k', groundingSearch: true },
    })
    const vercelBody = sent.at(-1)!.body
    expect(sent.at(-1)!.url).toBe('https://ai-gateway.vercel.sh/v1/chat/completions')
    expect(vercelBody.modalities).toEqual(['text', 'image'])
    expect(vercelBody.image_config).toBeUndefined()
    expect(vercelBody.web_search_options).toBeUndefined()
    expect((vercelBody.messages as { content: unknown }[])[0].content).toBe('minimalist watch')

    // 4) OpenRouter Chat: gpt-5.4-image-2 omits Gemini-only image_size; openrouter/auto sends ['image', 'text']
    await generateImages({
      provider: orChatProv,
      model: 'openai/gpt-5.4-image-2',
      prompt: 'architectural sketch',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k' },
    })
    expect(sent.at(-1)!.body.image_config).toEqual({ aspect_ratio: '16:9' })

    await generateImages({
      provider: orChatProv,
      model: 'openrouter/auto',
      prompt: 'watercolor cat',
      refImages: [],
      params: {},
    })
    expect(sent.at(-1)!.body.modalities).toEqual(['image', 'text'])

    // 5) §3.1, §3.2 模式 2 & §3.3.2: openrouter:image_generation server tool blocked on us/eu, strips conflicting size+aspect_ratio, never parses markdown
    const euOrChat = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://eu.openrouter.ai/api/v1',
    })
    await expect(
      generateImages({
        provider: euOrChat,
        model: 'anthropic/claude-sonnet-4',
        prompt: 'draw a logo',
        refImages: [],
        params: {
          extraOptions: JSON.stringify({
            tools: [{ type: 'openrouter:image_generation', parameters: { aspect_ratio: '1:1' } }],
          }),
        },
      }),
    ).rejects.toMatchObject({
      category: 'configuration',
      message: expect.stringMatching(/openrouter\.ai/),
    })

    await expect(
      requestJson('https://eu.openrouter.ai/api/v1/chat/completions-403'),
    ).rejects.toMatchObject({
      category: 'configuration',
      message: expect.stringMatching(/403/),
    })

    const serverToolRes = await generateImages({
      provider: orChatProv,
      model: 'anthropic/claude-sonnet-4',
      prompt: 'draw a neon badge',
      refImages: [],
      params: {
        extraOptions: JSON.stringify({
          tools: [
            {
              type: 'openrouter:image_generation',
              parameters: { size: '1024x1024', aspect_ratio: '16:9', resolution: '2K' },
            },
          ],
          stop_server_tools_when: [{ type: 'step_count_is', step_count: 3 }],
        }),
      },
    })
    const serverToolBody = sent.at(-1)!.body
    expect(serverToolBody.modalities).toBeUndefined()
    expect((serverToolBody.tools as { parameters: Record<string, unknown> }[])[0].parameters).toEqual({
      size: '1024x1024',
    })
    expect(serverToolRes.images).toEqual([])

    // 6) §3.3.1 & §3.3.2: NewAPI native Gemini Chat uses top-level camelCase imageConfig, "512" (never "0.5K"), strips NB3 forbidden params & max_tokens, sends safety_identifier + user
    const newApiChat = makeProvider({
      protocol: 'chat-image',
      baseURL: 'https://newapi.example.com/v1',
    })
    await generateImages({
      provider: newApiChat,
      model: 'gemini-nano-banana-3',
      prompt: 'transparent sticker',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        ratio: '16:9',
        resolution: '2k',
        background: 'transparent',
        imageTask: 'SVG_LAYERING',
        seed: 42,
        safetyIdentifier: 'user-hash-99',
        extraOptions: JSON.stringify({
          temperature: 0.7,
          top_p: 0.9,
          topK: 40,
          logprobs: true,
          response_format: { type: 'json_object' },
          max_tokens: 4096,
          max_completion_tokens: 2048,
        }),
      },
    })
    const newApiNb3 = sent.at(-1)!.body
    expect(newApiNb3.imageConfig).toEqual({
      aspectRatio: '16:9',
      imageSize: '2K',
      background: 'TRANSPARENT',
      task: 'SVG_LAYERING',
    })
    expect(newApiNb3.image_config).toBeUndefined()
    expect(newApiNb3.safety_identifier).toBe('user-hash-99')
    expect(newApiNb3.user).toBe('user-hash-99')
    expect(Array.isArray((newApiNb3.messages as { content: unknown }[])[0].content)).toBe(true)
    for (const forbidden of [
      'seed',
      'temperature',
      'top_p',
      'topK',
      'logprobs',
      'response_format',
      'max_tokens',
      'max_completion_tokens',
    ]) {
      expect(newApiNb3[forbidden]).toBeUndefined()
    }

    // NewAPI 512px uses official "512" (never "0.5K"); extra_body.google.image_config suppresses top-level imageConfig; extra_body.google.thinking_config suppresses reasoning_effort
    await generateImages({
      provider: newApiChat,
      model: 'gemini-3.1-flash-image-preview',
      prompt: 'tiny icon',
      refImages: [],
      params: { ratio: '1:1', resolution: '512', thinkingLevel: 'high' },
    })
    expect(sent.at(-1)!.body.imageConfig).toEqual({ aspectRatio: '1:1', imageSize: '512' })
    expect(sent.at(-1)!.body.reasoning_effort).toBe('high')

    await generateImages({
      provider: newApiChat,
      model: 'gemini-3.1-flash-image-preview',
      prompt: 'google ext override',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '2k',
        thinkingLevel: 'high',
        extraOptions: JSON.stringify({
          extra_body: {
            google: {
              image_config: { aspect_ratio: '4:3', image_size: '1K' },
              thinking_config: { thinking_level: 'HIGH' },
            },
          },
        }),
      },
    })
    const googleExtBody = sent.at(-1)!.body
    expect(googleExtBody.imageConfig).toBeUndefined()
    expect(googleExtBody.image_config).toBeUndefined()
    expect(googleExtBody.reasoning_effort).toBeUndefined()
    expect((googleExtBody.extra_body as { google: Record<string, unknown> }).google.image_config).toEqual({
      aspect_ratio: '4:3',
      image_size: '1K',
    })

    // Third-party reverse proxy gpt-4o-image omits modalities and resolves top-level size vs aspect_ratio conflict
    await generateImages({
      provider: newApiChat,
      model: 'gpt-4o-image',
      prompt: 'poster',
      refImages: [],
      params: {
        extraOptions: JSON.stringify({ size: '1024x1024', aspect_ratio: '16:9', resolution: '2K' }),
      },
    })
    const relay4oBody = sent.at(-1)!.body
    expect(relay4oBody.modalities).toBeUndefined()
    expect(relay4oBody.size).toBe('1024x1024')
    expect(relay4oBody.aspect_ratio).toBeUndefined()
    expect(relay4oBody.resolution).toBeUndefined()

    // 7) §3.4: 4-tier extraction priority, optional titles, MIME params, no item.type requirement, no sandbox path
    expect(
      extractImagesFromPayload({
        choices: [
          {
            message: {
              content: 'Ignore ![ref](https://ref.test/ignore.png)',
              images: [{ image_url: { url: 'https://cdn.test/tier1.png' } }],
            },
          },
        ],
      }),
    ).toEqual([{ kind: 'url', value: 'https://cdn.test/tier1.png' }])

    expect(
      extractImagesFromPayload({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'Here:' },
                { image_url: { url: 'https://cdn.test/tier2.png' } },
              ],
            },
          },
        ],
      }),
    ).toEqual([{ kind: 'url', value: 'https://cdn.test/tier2.png' }])

    expect(
      extractImagesFromPayload({
        choices: [
          {
            message: {
              content:
                'Link ![ref](https://cdn.test/tier4.png "ref") and inline ![img](data:image/png;charset=utf-8;base64,QUJDRA== "inline")',
            },
          },
        ],
      }),
    ).toEqual([{ kind: 'dataUrl', value: 'data:image/png;charset=utf-8;base64,QUJDRA==' }])

    expect(
      extractImagesFromPayload({
        choices: [
          {
            message: {
              content: 'Sandbox ![v](/mnt/data/0.png) and real ![out](https://cdn.test/out.png \'title\')',
            },
          },
        ],
      }),
    ).toEqual([{ kind: 'url', value: 'https://cdn.test/out.png' }])

    // 8) §3.3.4, §3.4.1 & §3.4.5: SSE streaming preserves images + reasoning_details + finish_reason; content_filter & mid-stream error throw; text-only returns empty
    const sseChatProv = makeProvider({ protocol: 'chat-image', baseURL: 'https://chat-sse.test/v1' })
    const sseRes = await generateImages({
      provider: sseChatProv,
      model: 'google/gemini-3.1-flash-image',
      prompt: 'city',
      refImages: [],
      params: { streamOutput: true },
    })
    expect(sseRes.images).toEqual([{ kind: 'url', value: 'https://cdn.example.com/sse-out.png' }])
    expect(
      ((sseRes.raw as { choices: { message: { reasoning_details?: unknown[] }; finish_reason?: string }[] }).choices[0]),
    ).toMatchObject({
      finish_reason: 'stop',
      message: { reasoning_details: [{ type: 'reasoning.encrypted', data: 'SIG123' }] },
    })

    await expect(
      generateImages({
        provider: makeProvider({ protocol: 'chat-image', baseURL: 'https://chat-filter.test/v1' }),
        model: 'google/gemini-3.1-flash-image',
        prompt: 'blocked',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/content_filter/),
    })

    await expect(
      generateImages({
        provider: makeProvider({ protocol: 'chat-image', baseURL: 'https://chat-mid-err.test/v1' }),
        model: 'google/gemini-3.1-flash-image',
        prompt: 'crash',
        refImages: [],
        params: { streamOutput: true },
      }),
    ).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/Upstream crashed mid-stream/),
    })

    const textOnlyRes = await generateImages({
      provider: makeProvider({ protocol: 'chat-image', baseURL: 'https://chat-text-only.test/v1' }),
      model: 'google/gemini-3.1-flash-image',
      prompt: 'hi',
      refImages: [],
      params: {},
    })
    expect(textOnlyRes.images).toEqual([])
  })

  it('strictly enforces Chapter 04 (Responses API image_generation Tool) contracts across models, residency, params, SSE termination, background polling/resume, and 3-tier usage', async () => {
    const respProvider = makeProvider({
      protocol: 'responses-image',
      baseURL: 'https://api.openai.com/v1',
    })

    // 1) §4.2: Curated responses-image list excludes shutdown 1.x & deprecated 4.1-mini; all curated models adapted; schemas omit input_fidelity on 2.6/2.5/host and expose svg/complexity/background controls
    const curatedResp = CURATED_MODELS['responses-image'] || []
    expect(curatedResp).not.toContain('gpt-image-1')
    expect(curatedResp).not.toContain('gpt-image-1.5')
    expect(curatedResp).not.toContain('gpt-image-1-mini')
    expect(curatedResp).not.toContain('gpt-4.1-mini')
    expect(curatedResp).toEqual(
      expect.arrayContaining(['gpt-image-2.6-sunburst', 'gpt-6.3-astra', 'gpt-6-luna']),
    )
    for (const m of curatedResp) {
      expect(getModelParamSchema(respProvider, m).adapted).toBe(true)
    }

    const s26Resp = getModelParamSchema(respProvider, 'gpt-image-2.6-sunburst')
    expect(s26Resp.controls.map((c) => c.key)).not.toContain('inputFidelity')
    expect(s26Resp.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'complexity',
        'svgModel',
        'svgReasoningEffort',
        'streamOutput',
        'responsesBackground',
      ]),
    )
    const s25Resp = getModelParamSchema(respProvider, 'gpt-image-2.5-sunburst')
    expect(s25Resp.controls.map((c) => c.key)).not.toContain('inputFidelity')
    expect(s25Resp.controls.map((c) => c.key)).not.toContain('complexity')

    const sHost = getModelParamSchema(respProvider, 'gpt-6.3-astra')
    expect(sHost.specId).toBe('openai:responses-host')
    expect(sHost.controls.map((c) => c.key)).not.toContain('inputFidelity')
    expect(sHost.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'responsesToolModel',
        'complexity',
        'frameCount',
        'frameDurationMs',
        'svgModel',
        'svgReasoningEffort',
        'streamOutput',
        'responsesBackground',
      ]),
    )
    // §4.3.1: Responses allows stream: true on svg/gif (only clears partialImages)
    expect(
      sanitizeModelParamsPatch(
        s26Resp,
        { ...s26Resp.defaults, outputFormat: 'png', streamOutput: true, partialImages: 2 },
        { outputFormat: 'svg' },
      ),
    ).toEqual({ outputFormat: 'svg', partialImages: null })
    // Switching host tool model to gpt-image-2 clears svg/complexity and clamps xhigh -> high
    expect(
      sanitizeModelParamsPatch(
        sHost,
        { ...sHost.defaults, outputFormat: 'svg', complexity: 'high', quality: 'xhigh' },
        { responsesToolModel: 'gpt-image-2' },
      ),
    ).toEqual({
      responsesToolModel: 'gpt-image-2',
      outputFormat: '',
      complexity: '',
      quality: 'high',
    })
    expect(summarizeModelParams(sHost, { ...sHost.defaults, responsesBackground: true })).toMatch(
      /后台|Bg/,
    )

    // 2) §4.1: Regional Data Residency detection & guards (au/in/jp blocked; eu blocks 2.6 & default-2.6, allows 2.5/2; us allows 2.6)
    expect(getOpenAiDataResidencyRegion('https://us.api.openai.com/v1')).toBe('us')
    expect(getOpenAiDataResidencyRegion('https://eu.api.openai.com/v1')).toBe('eu')
    expect(getOpenAiDataResidencyRegion('https://au.api.openai.com/v1')).toBe('au')
    expect(getOpenAiDataResidencyRegion('https://api.openai.com/v1')).toBeNull()

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://au.api.openai.com/v1',
        }),
        model: 'gpt-6.3-astra',
        prompt: 'koala',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://eu.api.openai.com/v1',
        }),
        model: 'gpt-6.3-astra',
        prompt: 'cathedral',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    // 3) §4.2.1 & §4.2.2 & §4.3.1: Shutdown host/tool models, image model as top-level host, previous_response_id+conversation conflict, boolean prompt_cache_breakpoint, action='edit' without image, GIF+mask conflict, 2h/8h discount window constraints
    await expect(
      generateImages({
        provider: respProvider,
        model: 'o3-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-5-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-image-1.5',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-image-2.6-sunburst',
        prompt: 'test',
        refImages: [],
        params: { responsesHostModel: 'gpt-image-2.6-flare' },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'test',
        refImages: [],
        params: { extraOptions: '{"previous_response_id":"resp_1","conversation":"conv_1"}' },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions: '{"input":[{"role":"user","content":[{"type":"input_text","text":"hi","prompt_cache_breakpoint":true}]}]}',
        },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'edit without image',
        refImages: [],
        params: { responsesAction: 'edit' },
      }),
    ).rejects.toMatchObject({ category: 'reference' })

    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const pngBlob = new Blob([png1x1], { type: 'image/png' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-image-2.6-sunburst',
        prompt: 'gif with mask',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
        markup: { blob: pngBlob, mime: 'image/png', width: 1, height: 1 },
        params: { outputFormat: 'gif' },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    // 2h/8h discount window requires background=true, no stream, service_tier='default'
    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'discount without bg',
        refImages: [],
        params: { extraOptions: '{"background_options":{"completion_window":"2h"}}' },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'discount with stream',
        refImages: [],
        params: {
          responsesBackground: true,
          streamOutput: true,
          extraOptions: '{"background_options":{"completion_window":"8h"}}',
        },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    await expect(
      generateImages({
        provider: respProvider,
        model: 'gpt-6.3-astra',
        prompt: 'discount with priority tier',
        refImages: [],
        params: {
          responsesBackground: true,
          extraOptions: '{"background_options":{"completion_window":"2h"},"service_tier":"priority"}',
        },
      }),
    ).rejects.toMatchObject({ category: 'configuration' })

    // 4) Wire serialization + SSE termination + background polling + keepalive-safe cursor resume + data_residency_mismatch + item.error
    const calls: { method: string; url: string; body?: unknown }[] = []
    let bgPollCount = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'GET'
        calls.push({ method, url, body: init?.body })

        if (url.includes('residency-err.test')) {
          return new Response(
            JSON.stringify({
              error: { code: 'data_residency_mismatch', message: 'Wrong region' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.includes('sse-failed.test')) {
          const sse = [
            'event: response.created',
            'data: {"type":"response.created","response":{"id":"resp_fail","status":"in_progress"},"sequence_number":0}',
            '',
            'event: response.image_generation_call.partial_image',
            'data: {"type":"response.image_generation_call.partial_image","partial_image_index":0,"partial_image_b64":"PARTIAL_MUST_NOT_RETURN","sequence_number":1}',
            '',
            'event: response.failed',
            'data: {"type":"response.failed","response":{"id":"resp_fail","status":"failed","error":{"code":"image_content_policy_violation","message":"Blocked by safety"}},"sequence_number":2}',
            '',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url.includes('sse-silent-drop.test')) {
          const sse = [
            'event: response.created',
            'data: {"type":"response.created","response":{"id":"resp_drop","status":"in_progress"},"sequence_number":0}',
            '',
            'event: response.image_generation_call.partial_image',
            'data: {"type":"response.image_generation_call.partial_image","partial_image_index":0,"partial_image_b64":"PARTIAL_ONLY","sequence_number":1}',
            '',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }
        if (url.includes('item-mod-err.test')) {
          return new Response(
            JSON.stringify({
              id: 'resp_item_err',
              status: 'completed',
              output: [
                {
                  id: 'ig_err',
                  type: 'image_generation_call',
                  status: 'failed',
                  result: null,
                  error: {
                    type: 'image_generation_user_error',
                    code: 'moderation_blocked',
                    message: 'Rejected',
                    moderation_details: {
                      moderation_stage: 'input',
                      categories: ['violence'],
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.includes('bg-poll.test')) {
          if (method === 'POST') {
            return new Response(
              JSON.stringify({ id: 'resp_bg_42', status: 'queued', output: [] }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          }
          bgPollCount += 1
          return new Response(
            JSON.stringify({
              id: 'resp_bg_42',
              status: 'completed',
              output: [
                {
                  id: 'ig_bg_42',
                  type: 'image_generation_call',
                  status: 'completed',
                  output_format: 'webp',
                  result: 'UklGRg==',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.includes('bg-resume.test')) {
          if (method === 'POST') {
            const dropStream = [
              'event: response.created',
              'data: {"type":"response.created","response":{"id":"resp_res_9","status":"in_progress"},"sequence_number":0}',
              '',
              'event: response.image_generation_call.partial_image',
              'data: {"type":"response.image_generation_call.partial_image","partial_image_index":0,"partial_image_b64":"PART0","sequence_number":4}',
              '',
              // §4.5.4 keepalive sequence_number is connection-local and MUST NOT overwrite cursor 4!
              'event: keepalive',
              'data: {"type":"keepalive","sequence_number":999}',
              '',
            ].join('\n')
            return new Response(dropStream, {
              status: 200,
              headers: { 'content-type': 'text/event-stream' },
            })
          }
          const resumedStream = [
            'event: response.completed',
            'data: {"type":"response.completed","response":{"id":"resp_res_9","status":"completed","output":[{"id":"ig_res_9","type":"image_generation_call","status":"completed","output_format":"svg","result":"PHN2Zy8+"}]},"sequence_number":5}',
            '',
          ].join('\n')
          return new Response(resumedStream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }

        return new Response(
          JSON.stringify({
            id: 'resp_ok',
            status: 'completed',
            store: true,
            output: [
              {
                id: 'ig_ok',
                type: 'image_generation_call',
                status: 'completed',
                output_format: 'svg',
                result: 'PHN2Zy8+',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 4a) Host model (gpt-6.3-astra) omitting tool model defaults capability to gpt-image-2.6-sunburst (custom 2K 16:9 -> 2048x1152, complexity, svg object, stream on SVG without partial_images, tool_choice override clean)
    const svgRes = await generateImages({
      provider: makeProvider({
        protocol: 'responses-image',
        baseURL: 'https://us.api.openai.com/v1',
      }),
      model: 'gpt-6.3-astra',
      prompt: 'minimalist cat logo svg',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '2k',
        complexity: 'high',
        outputFormat: 'svg',
        background: 'transparent',
        svgModel: 'gpt-6.2-sol',
        svgReasoningEffort: 'medium',
        streamOutput: true,
        partialImages: 2,
        extraOptions: '{"tool_choice":"auto"}',
      },
    })
    const hostBody = JSON.parse(String(calls.at(-1)!.body))
    expect(hostBody.model).toBe('gpt-6.3-astra')
    expect(hostBody.stream).toBe(true)
    expect(hostBody.tool_choice).toBe('auto')
    expect(hostBody.tools[0]).toEqual({
      type: 'image_generation',
      size: '2048x1152',
      output_format: 'svg',
      complexity: 'high',
      svg: { model: 'gpt-6.2-sol', reasoning: { effort: 'medium' } },
    })
    // §4.6.2: output_format="svg" maps to image/svg+xml Data URL (never hardcoded image/png)
    expect(svgRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/svg+xml;base64,PHN2Zy8+' }])

    // 4b) Default host model is gpt-6-luna (no longer deprecated gpt-4.1-mini); gpt-image-2 allows transparent bg on EU residency & clamps xhigh->high; 2h discount window injects service_tier='default'
    await generateImages({
      provider: makeProvider({
        protocol: 'responses-image',
        baseURL: 'https://eu.api.openai.com/v1',
      }),
      model: 'gpt-image-2',
      prompt: 'transparent badge',
      refImages: [],
      params: {
        background: 'transparent',
        outputFormat: 'jpeg',
        quality: 'xhigh',
        responsesBackground: true,
        extraOptions: '{"background_options":{"completion_window":"2h"}}',
      },
    })
    const eu2Body = JSON.parse(String(calls.at(-1)!.body))
    expect(eu2Body.model).toBe('gpt-6-luna')
    expect(eu2Body.background).toBe(true)
    expect(eu2Body.service_tier).toBe('default')
    expect(eu2Body.tools[0]).toMatchObject({
      type: 'image_generation',
      model: 'gpt-image-2',
      background: 'transparent',
      output_format: 'png',
      quality: 'high',
    })
    expect(eu2Body.tools[0].input_fidelity).toBeUndefined()

    // 4c) data_residency_mismatch HTTP error parsing
    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://residency-err.test/v1',
        }),
        model: 'gpt-6-luna',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({
      category: 'configuration',
      message: expect.stringMatching(/data_residency_mismatch/),
    })

    // 4d) §4.5.2 Rule 1: response.failed after partial_image MUST fail (never return partial preview as final!)
    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://sse-failed.test/v1',
        }),
        model: 'gpt-6.3-astra',
        prompt: 'blocked stream',
        refImages: [],
        params: { partialImages: 2 },
      }),
    ).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/image_content_policy_violation/),
    })

    // 4e) §4.5.2 Rule 2: sync SSE silent disconnect before terminal event MUST throw instead of returning partial
    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://sse-silent-drop.test/v1',
        }),
        model: 'gpt-6.3-astra',
        prompt: 'dropped stream',
        refImages: [],
        params: { partialImages: 1 },
      }),
    ).rejects.toMatchObject({ category: 'network-or-cors' })

    // 4f) §4.5.1 & §4.5.3: single image_generation_call item error surfaces moderation_details
    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'responses-image',
          baseURL: 'https://item-mod-err.test/v1',
        }),
        model: 'gpt-6.3-astra',
        prompt: 'item blocked',
        refImages: [],
        params: {},
      }),
    ).rejects.toMatchObject({
      category: 'api',
      message: expect.stringMatching(/moderation_blocked.*stage=input.*categories=violence/),
    })

    // 4g) §4.5.4: background=true polls GET /v1/responses/{id} from queued -> completed and maps webp MIME
    const bgRes = await generateImages({
      provider: makeProvider({
        protocol: 'responses-image',
        baseURL: 'https://bg-poll.test/v1',
      }),
      model: 'gpt-6.3-astra',
      prompt: '4k scene',
      refImages: [],
      params: { responsesBackground: true },
    })
    expect(bgPollCount).toBe(1)
    expect(bgRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/webp;base64,UklGRg==' }])
    expect(calls.at(-1)).toMatchObject({
      method: 'GET',
      url: 'https://bg-poll.test/v1/responses/resp_bg_42',
    })

    // 4h) §4.5.4: background=true + stream=true resumes via GET ?stream=true&starting_after=4 (skipping keepalive seq=999, never re-POSTing)
    const beforeResumeCount = calls.length
    const resumeRes = await generateImages({
      provider: makeProvider({
        protocol: 'responses-image',
        baseURL: 'https://bg-resume.test/v1',
      }),
      model: 'gpt-6.3-astra',
      prompt: 'resumable svg',
      refImages: [],
      params: { responsesBackground: true, streamOutput: true, outputFormat: 'svg' },
    })
    const resumeCalls = calls.slice(beforeResumeCount)
    expect(resumeCalls.filter((c) => c.method === 'POST')).toHaveLength(1)
    expect(resumeCalls[1]).toMatchObject({
      method: 'GET',
      url: 'https://bg-resume.test/v1/responses/resp_res_9?stream=true&starting_after=4',
    })
    expect(resumeRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/svg+xml;base64,PHN2Zy8+' }])

    // 5) §4.5.1 & §4.6.1: 3-tier usage summary (standard OpenAI + NewAPI prompt_tokens/completion_tokens dual-compat)
    expect(
      extractResponsesUsageSummary({
        usage: {
          input_tokens: 312,
          input_tokens_details: { cached_tokens: 128 },
          output_tokens: 146,
          output_tokens_details: { reasoning_tokens: 64 },
          total_tokens: 458,
        },
        tool_usage: { image_gen: { input_tokens: 1140, output_tokens: 6208, total_tokens: 7348 } },
        output: [{ type: 'image_generation_call', svg_usage: { model: 'gpt-6.2-sol', total_tokens: 900 } }],
      }),
    ).toEqual({
      mainline: {
        inputTokens: 312,
        outputTokens: 146,
        cachedTokens: 128,
        reasoningTokens: 64,
        totalTokens: 458,
      },
      imageGen: { input_tokens: 1140, output_tokens: 6208, total_tokens: 7348 },
      svgUsages: [{ model: 'gpt-6.2-sol', total_tokens: 900 }],
    })
    expect(
      extractResponsesUsageSummary({
        usage: {
          prompt_tokens: 200,
          completion_tokens: 80,
          prompt_tokens_details: { cached_tokens: 50 },
        },
      }),
    ).toEqual({
      mainline: {
        inputTokens: 200,
        outputTokens: 80,
        cachedTokens: 50,
        reasoningTokens: 0,
        totalTokens: 280,
      },
      imageGen: null,
      svgUsages: [],
    })
  })

  it('strictly enforces Chapter 05 (Google Gemini / Vertex AI / Interactions / Imagen & Virtual Try-On) contracts', async () => {
    // 1) §5.2 Curated models use active 6 GA Nano Banana models + GA virtual-try-on-001 + imagen-4.0-upscale-preview (no shut-down preview/Imagen 3-4 T2I)
    const curatedGoogle = CURATED_MODELS['google-gemini'] || []
    expect(curatedGoogle).toEqual([
      'gemini-nano-banana-3',
      'gemini-nano-banana-2.1',
      'gemini-3.1-flash-image',
      'gemini-3.1-flash-lite-image',
      'gemini-3-pro-image',
      'gemini-2.5-flash-image',
      'virtual-try-on-001',
      'imagen-4.0-upscale-preview',
    ])

    // 2) §5.1.1 & §5.3.1 URL/version/location helpers & Interactions auto-routing
    const devV1Beta = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    })
    const devV1 = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1',
    })
    const vertexGlobal = makeProvider({
      baseURL: 'https://aiplatform.googleapis.com/v1/projects/demo/locations/global/publishers/google',
    })
    const vertexRegional = makeProvider({
      baseURL:
        'https://us-central1-aiplatform.googleapis.com/v1/projects/demo/locations/us-central1/publishers/google',
    })
    const vertexMultiUs = makeProvider({
      baseURL: 'https://us-aiplatform.googleapis.com/v1/projects/demo/locations/us/publishers/google',
    })
    const devInteractionsV1Beta = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    })
    const devInteractionsV1 = makeProvider({
      baseURL: 'https://generativelanguage.googleapis.com/v1/interactions',
    })
    const vertexInteractions = makeProvider({
      baseURL:
        'https://aiplatform.googleapis.com/v1beta1/projects/demo/locations/global/interactions',
    })

    expect(isGeminiDevApiV1Url(devV1.baseURL)).toBe(true)
    expect(isGeminiDevApiV1Url(devV1Beta.baseURL)).toBe(false)
    expect(getVertexAiLocation(vertexGlobal.baseURL)).toBe('global')
    expect(getVertexAiLocation(vertexRegional.baseURL)).toBe('us-central1')
    expect(getVertexAiLocation(vertexMultiUs.baseURL)).toBe('us')
    expect(isGoogleInteractionsEndpoint(devInteractionsV1Beta.baseURL)).toBe(true)
    expect(isGoogleInteractionsEndpoint(vertexInteractions.baseURL)).toBe(true)
    expect(resolveProtocol(devInteractionsV1Beta)).toBe('google-gemini')
    expect(resolveProtocol(vertexInteractions)).toBe('google-gemini')
    expect(resolveImageEndpoint(devInteractionsV1Beta, 'gemini-nano-banana-3', false)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
    )
    expect(resolveModelsEndpoint(devInteractionsV1Beta)).toBe('')

    // 3) §5.1.1 & §5.3.3 C Platform-specific schema differences
    const nb3DevSchema = getModelParamSchema(devV1Beta, 'gemini-nano-banana-3')
    const nb3DevV1Schema = getModelParamSchema(devV1, 'gemini-nano-banana-3')
    const nb3VertexSchema = getModelParamSchema(vertexGlobal, 'gemini-nano-banana-3')
    const g25VertexSchema = getModelParamSchema(vertexMultiUs, 'gemini-2.5-flash-image')

    // Custom WIDTHxHEIGHT, personGeneration, prominentPeople, outputCompression are Vertex-only
    expect(nb3DevSchema.controls.map((c) => c.key)).not.toContain('size')
    expect(nb3DevSchema.controls.map((c) => c.key)).not.toContain('personGeneration')
    expect(nb3DevSchema.controls.map((c) => c.key)).not.toContain('prominentPeople')
    expect(nb3DevSchema.controls.map((c) => c.key)).not.toContain('outputCompression')
    expect(nb3DevSchema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['mediaResolution', 'streamOutput']),
    )
    expect(nb3DevV1Schema.formats.map((f) => f.value)).toEqual(['', 'jpeg'])
    expect(nb3VertexSchema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'size',
        'personGeneration',
        'prominentPeople',
        'outputCompression',
        'mediaResolution',
        'streamOutput',
      ]),
    )
    // §5.1.1 & §5.5.5 #5: gemini-2.5-flash-image does NOT support personGeneration on Vertex AI
    expect(g25VertexSchema.controls.map((c) => c.key)).not.toContain('personGeneration')
    expect(g25VertexSchema.controls.map((c) => c.key)).not.toContain('prominentPeople')

    // Sanitizer clears background='transparent' when switching NB3 to LAYER_DECOMPOSITION, and clears watermark+promptExtend when setting Imagen seed
    expect(
      sanitizeModelParamsPatch(
        nb3DevSchema,
        { ...nb3DevSchema.defaults, background: 'transparent' },
        { imageTask: 'LAYER_DECOMPOSITION' },
      ),
    ).toEqual({ imageTask: 'LAYER_DECOMPOSITION', background: '' })
    const im4Schema = getModelParamSchema(vertexRegional, 'imagen-4.0-generate-001')
    expect(
      sanitizeModelParamsPatch(
        im4Schema,
        { ...im4Schema.defaults, watermark: true, promptExtend: true },
        { seed: 42 },
      ),
    ).toEqual({ seed: 42, watermark: false, promptExtend: false })

    // Promptless tasks include imagen-4.0-upscale-preview & virtual-try-on-001
    expect(supportsPromptlessTask('imagen-4.0-upscale-preview', {})).toBe(true)
    expect(supportsPromptlessTask('virtual-try-on-001', {})).toBe(true)

    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const jpegMagic = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
    const gifMagic = new TextEncoder().encode('GIF89a\x01\x00\x01\x00')
    const pngBlob = new Blob([png1x1], { type: 'image/png' })
    const mislabeledJpegBlob = new Blob([jpegMagic], { type: 'image/png' })
    const gifBlob = new Blob([gifMagic], { type: 'image/gif' })

    // 4) Upfront platform, version, region & constraint guards (zero network calls)
    // Vertex locations/global required for NB3 / NB2.1 / 3-Pro / 3.1-Flash-Lite
    await expect(
      generateImages({
        provider: vertexRegional,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/locations\/global/)

    // Dev API rejects Vertex-only fields & custom WIDTHxHEIGHT
    await expect(
      generateImages({
        provider: devV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: { size: '1920x1080' },
      }),
    ).rejects.toThrow(/Vertex AI/)

    await expect(
      generateImages({
        provider: devV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: { extraOptions: '{"outputConfig":{"outputUriPrefix":"gs://b/p/"}}' },
      }),
    ).rejects.toThrow(/outputConfig/)

    // Dev API /v1 rejects v1beta-only IMAGE_PNG, background, task, and Part.imageMetadata
    await expect(
      generateImages({
        provider: devV1,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: { outputFormat: 'png' },
      }),
    ).rejects.toThrow(/\/v1beta/)

    await expect(
      generateImages({
        provider: devV1,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: { background: 'transparent' },
      }),
    ).rejects.toThrow(/\/v1beta/)

    // Vertex AI rejects modelArmorConfig + safetySettings mutex & top-level MEDIA_RESOLUTION_ULTRA_HIGH
    await expect(
      generateImages({
        provider: vertexGlobal,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions:
            '{"modelArmorConfig":{"promptTemplateName":"t"},"safetySettings":[{"category":"HARM_CATEGORY_HATE_SPEECH","threshold":"BLOCK_ONLY_HIGH"}]}',
        },
      }),
    ).rejects.toThrow(/modelArmorConfig/)

    await expect(
      generateImages({
        provider: vertexGlobal,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions: '{"generationConfig":{"mediaResolution":"MEDIA_RESOLUTION_ULTRA_HIGH"}}',
        },
      }),
    ).rejects.toThrow(/MEDIA_RESOLUTION_ULTRA_HIGH/)

    // thinkingLevel + thinkingBudget conflict
    await expect(
      generateImages({
        provider: devV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {
          thinkingLevel: 'high',
          extraOptions: '{"generationConfig":{"thinkingConfig":{"thinkingBudget":1024}}}',
        },
      }),
    ).rejects.toThrow(/thinkingBudget/)

    // NB3 direct 8K UPSCALE rejects < 2K input (1920x1080)
    await expect(
      generateImages({
        provider: devV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 1920, height: 1080 }],
        params: { imageTask: 'UPSCALE', resolution: '8k' },
      }),
    ).rejects.toThrow(/2K/)

    // Vertex AI 2.5-flash-image rejects Extra JSON personGeneration & >7 MB inline image
    await expect(
      generateImages({
        provider: vertexMultiUs,
        model: 'gemini-2.5-flash-image',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions: '{"generationConfig":{"imageConfig":{"personGeneration":"ALLOW_ADULT"}}}',
        },
      }),
    ).rejects.toThrow(/personGeneration/)

    const huge8Mb = new Blob([new Uint8Array(7 * 1024 * 1024 + 10)], { type: 'image/png' })
    await expect(
      generateImages({
        provider: vertexMultiUs,
        model: 'gemini-2.5-flash-image',
        prompt: 'edit',
        refImages: [{ blob: huge8Mb, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/7 MB/)

    // Unpaired googleSearch.timeRangeFilter rejected
    await expect(
      generateImages({
        provider: devV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: 'weather',
        refImages: [],
        params: {
          groundingSearch: true,
          extraOptions:
            '{"tools":[{"googleSearch":{"timeRangeFilter":{"startTime":"2026-01-01T00:00:00Z"}}}]}',
        },
      }),
    ).rejects.toThrow(/timeRangeFilter/)

    // 5) Wire payload tests: magic-byte MIME, Dev API responseFormat.image, per-part ULTRA_HIGH, maxOutputTokens stripping, SSE streaming, mask 4K omission, Layer Decomposition bg stripping, SVG fallback warning
    const sent: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
    let interactionPollStep = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers as Record<string, string>) || {}
        const body = init?.body ? JSON.parse(String(init.body)) : {}
        sent.push({ url, method, headers, body })

        // Streamed generateContent SSE (with thought sketch + final image + groundingMetadata + usageMetadata)
        if (url.includes(':streamGenerateContent')) {
          const sse = [
            'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"sketch thought","thought":true},{"inlineData":{"mimeType":"image/png","data":"VEhPVUdIVA=="},"thought":true}]}}]}',
            '',
            'data: {"candidates":[{"content":{"role":"model","parts":[{"inlineData":{"mimeType":"image/jpeg","data":"RklOQUw="},"thoughtSignature":"sig_stream_1"}]},"finishReason":"STOP","groundingMetadata":{"webSearchQueries":["tokyo cherry blossom"],"imageSearchQueries":["sakura tree"],"searchEntryPoint":{"renderedContent":"<div>search</div>"},"groundingChunks":[{"web":{"uri":"https://example.com/sakura","title":"Sakura"}},{"image":{"sourceUri":"https://example.com/photo","imageUri":"https://example.com/photo.jpg","title":"Photo","domain":"example.com"}}]}}],"usageMetadata":{"promptTokenCount":120,"candidatesTokenCount":1680,"thoughtsTokenCount":300,"totalTokenCount":2100,"trafficType":"ON_DEMAND"},"modelVersion":"gemini-nano-banana-3","responseId":"resp_sse_1"}',
            '',
          ].join('\n')
          return new Response(sse, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
        }

        // Interactions API background polling & SSE
        if (url.includes('/interactions')) {
          if (method === 'GET' && url.includes('/inter_bg_1')) {
            interactionPollStep += 1
            if (interactionPollStep === 1) {
              return new Response(
                JSON.stringify({ id: 'inter_bg_1', object: 'interaction', status: 'in_progress' }),
                { status: 200, headers: { 'content-type': 'application/json' } },
              )
            }
            return new Response(
              JSON.stringify({
                id: 'inter_bg_1',
                object: 'interaction',
                model: 'gemini-nano-banana-3',
                status: 'completed',
                steps: [
                  { type: 'thought', signature: 'sig_inter_1', summary: [{ type: 'text', text: 'plan' }] },
                  {
                    type: 'model_output',
                    role: 'model',
                    content: [{ type: 'image', mime_type: 'image/png', data: 'SU5URVJfQkc=' }],
                  },
                ],
                usage: { total_tokens: 1800, total_input_tokens: 40, total_output_tokens: 1680, total_thought_tokens: 80 },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          }
          if (body.background === true) {
            return new Response(
              JSON.stringify({ id: 'inter_bg_1', object: 'interaction', status: 'queued' }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          }
          if (body.stream === true) {
            const sse = [
              'id: evt_1',
              'data: {"event_type":"interaction.created","interaction":{"id":"inter_sse_1","model":"gemini-nano-banana-3","status":"in_progress"}}',
              '',
              'id: evt_2',
              'data: {"event_type":"step.start","index":0,"step":{"type":"thought","summary":[{"type":"text","text":"Initial thought in step.start"}]}}',
              '',
              'id: evt_3',
              'data: {"event_type":"step.delta","index":0,"delta":{"type":"thought_signature","signature":"sig_sse_inter"}}',
              '',
              'id: evt_4',
              'data: {"event_type":"step.start","index":1,"step":{"type":"model_output","role":"model","content":[{"type":"text","text":"Here is your image:"}]}}',
              '',
              'id: evt_5',
              'data: {"event_type":"step.delta","index":1,"delta":{"type":"image","mime_type":"image/png","data":"U1NFX0lNRw=="}}',
              '',
              'id: evt_6',
              'data: {"event_type":"interaction.completed","interaction":{"id":"inter_sse_1","status":"completed","steps":[],"usage":{"total_tokens":1900,"total_output_tokens":1680}}}',
              '',
              'event: done',
              'data: [DONE]',
              '',
            ].join('\n')
            return new Response(sse, {
              status: 200,
              headers: { 'content-type': 'text/event-stream' },
            })
          }
          return new Response(
            JSON.stringify({
              id: 'inter_sync_1',
              object: 'interaction',
              status: 'completed',
              steps: [
                {
                  type: 'model_output',
                  content: [{ type: 'image', mime_type: 'image/jpeg', data: 'U1lOQ19JTVc=' }],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // Imagen / VTO :predict
        if (url.includes(':predict')) {
          return new Response(
            JSON.stringify({
              predictions: [
                { bytesBase64Encoded: 'SU1BR0VO', mimeType: 'image/png', prompt: 'enhanced prompt' },
                { raiFilteredReason: 'Filtered by safety (Code 123)' },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // Standard generateContent (for SVG fallback test returns PNG only without SVG)
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ inlineData: { mimeType: 'image/png', data: 'UE5HX09OTFk=' } }],
                },
                finishReason: 'STOP',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 5a) Gemini Dev API v1beta SSE stream + responseFormat.image + per-part ULTRA_HIGH + magic-byte JPEG sniff + maxOutputTokens stripped + merged googleSearch
    const sseRes = await generateImages({
      provider: devV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '东京樱花夜景',
      refImages: [{ blob: mislabeledJpegBlob, mime: 'image/png' }],
      params: {
        ratio: '16:9',
        resolution: '4k',
        outputFormat: 'png',
        mediaResolution: 'ultra_high',
        streamOutput: true,
        groundingSearch: true,
        imageSearch: true,
        extraOptions:
          '{"generationConfig":{"maxOutputTokens":2048,"temperature":0.7,"responseMimeType":"application/json"},"tools":[{"googleSearch":{"timeRangeFilter":{"startTime":"2026-01-01T00:00:00Z","endTime":"2026-12-31T23:59:59Z"}}}]}',
      },
    })
    const sseCall = sent.at(-1)!
    expect(sseCall.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:streamGenerateContent?alt=sse',
    )
    const sseParts = (sseCall.body.contents as { parts: Record<string, unknown>[] }[])[0].parts
    expect(sseParts[0]).toMatchObject({
      inlineData: { mimeType: 'image/jpeg' }, // sniffed from FF D8 FF magic bytes!
      mediaResolution: { level: 'MEDIA_RESOLUTION_ULTRA_HIGH' },
    })
    const sseGenCfg = sseCall.body.generationConfig as Record<string, unknown>
    expect(sseGenCfg.mediaResolution).toBeUndefined()
    expect(sseGenCfg.maxOutputTokens).toBeUndefined()
    expect(sseGenCfg.temperature).toBeUndefined()
    expect(sseGenCfg.responseMimeType).toBeUndefined()
    expect(sseGenCfg.responseFormat).toEqual({ image: { mimeType: 'IMAGE_PNG' } })
    expect((sseGenCfg.imageConfig as Record<string, unknown>).imageOutputOptions).toBeUndefined()
    expect(sseCall.body.tools).toEqual([
      {
        googleSearch: {
          timeRangeFilter: { startTime: '2026-01-01T00:00:00Z', endTime: '2026-12-31T23:59:59Z' },
          searchTypes: { webSearch: {}, imageSearch: {} },
        },
      },
    ])
    expect(sseRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/jpeg;base64,RklOQUw=' }])
    expect(sseRes.warnings?.some((w) => /maxOutputTokens/.test(w))).toBe(true)
    const meta = extractGeminiMetadataSummary(sseRes.raw)
    expect(meta).toMatchObject({
      modelVersion: 'gemini-nano-banana-3',
      responseId: 'resp_sse_1',
      trafficType: 'ON_DEMAND',
      totalTokenCount: 2100,
      thoughtsTokenCount: 300,
      thoughtSignatures: ['sig_stream_1'],
      webSearchQueries: ['tokyo cherry blossom'],
      imageSearchQueries: ['sakura tree'],
      searchEntryPointHtml: '<div>search</div>',
    })
    expect(meta?.groundingSources).toHaveLength(2)

    // 5b) Hard binary mask omits imageSize (even if 4K selected) & omits systemInstruction with warnings
    const maskRes = await generateImages({
      provider: devV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '局部替换为陶瓷杯',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: pngBlob, mime: 'image/png', width: 1, height: 1 },
      params: {
        ratio: '16:9',
        resolution: '4k',
        extraOptions: '{"systemInstruction":{"parts":[{"text":"sys"}]}}',
      },
    })
    const maskCall = sent.at(-1)!
    expect(maskCall.body.systemInstruction).toBeUndefined()
    expect((maskCall.body.generationConfig as Record<string, unknown>).imageConfig).toBeUndefined()
    expect(maskRes.warnings?.some((w) => /4K/.test(w))).toBe(true)
    expect(maskRes.warnings?.some((w) => /systemInstruction/.test(w))).toBe(true)

    // 5c) SVG_LAYERING strips extraTools, warns on GIF input, and warns when SVG part is absent (PNG fallback)
    const svgFallbackRes = await generateImages({
      provider: devV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '转为分层 SVG',
      refImages: [{ blob: gifBlob, mime: 'image/gif' }],
      params: {
        imageTask: 'SVG_LAYERING',
        extraOptions: '{"tools":[{"googleSearch":{}}]}',
      },
    })
    expect(sent.at(-1)!.body.tools).toBeUndefined()
    expect(svgFallbackRes.warnings?.some((w) => /GIF|image\/gif/i.test(w))).toBe(true)
    expect(svgFallbackRes.warnings?.some((w) => /image\/svg\+xml/.test(w))).toBe(true)

    // 5d) LAYER_DECOMPOSITION omits background='TRANSPARENT' with warning (never punches out Layer 0)
    const decompRes = await generateImages({
      provider: devV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '海报分层',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { imageTask: 'LAYER_DECOMPOSITION', background: 'transparent' },
    })
    const decompImgCfg = (sent.at(-1)!.body.generationConfig as Record<string, unknown>)
      .imageConfig as Record<string, unknown> | undefined
    expect(decompImgCfg?.background).toBeUndefined()
    expect(decompRes.warnings?.some((w) => /TRANSPARENT/.test(w))).toBe(true)

    // 5e) Vertex AI NB3 sends imageOutputOptions, personGeneration, prominentPeople, custom WxH, and omits aspectRatio
    await generateImages({
      provider: vertexGlobal,
      model: 'gemini-nano-banana-3',
      prompt: '商业产品棚拍',
      refImages: [],
      params: {
        ratio: '16:9',
        size: '1920x1080',
        outputFormat: 'jpeg',
        outputCompression: 88,
        personGeneration: 'ALLOW_ADULT',
        prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
        mediaResolution: 'high',
      },
    })
    const vtxGenCfg = sent.at(-1)!.body.generationConfig as Record<string, unknown>
    expect(vtxGenCfg.mediaResolution).toBe('MEDIA_RESOLUTION_HIGH')
    expect(vtxGenCfg.imageConfig).toEqual({
      imageSize: '1920x1080',
      personGeneration: 'ALLOW_ADULT',
      prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
      imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: 88 },
    })

    // 6) Interactions API (§5.3.1.3 & §5.5.4): Dev /v1 guards, /v1beta Api-Revision + SSE step.start/step.delta, background poll, Vertex v1beta1 custom WxH
    await expect(
      generateImages({
        provider: devInteractionsV1,
        model: 'gemini-nano-banana-3',
        prompt: 'hi',
        refImages: [],
        params: { resolution: '8k', outputFormat: 'png' },
      }),
    ).rejects.toThrow(/\/v1beta\/interactions/)

    await expect(
      generateImages({
        provider: vertexInteractions,
        model: 'gemini-3.1-flash-image',
        prompt: 'hi',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/gemini-nano-banana-3/)

    await expect(
      generateImages({
        provider: devInteractionsV1Beta,
        model: 'gemini-nano-banana-3',
        prompt: 'hi',
        refImages: [],
        params: { extraOptions: '{"store":false,"background":true}' },
      }),
    ).rejects.toThrow(/store: true/)

    // Interactions SSE stream consumes step.start initial blocks + step.delta image even when interaction.completed has empty steps
    const interSseRes = await generateImages({
      provider: devInteractionsV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '玻璃图标',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: pngBlob, mime: 'image/png', width: 1, height: 1 },
      params: { streamOutput: true, background: 'transparent', outputFormat: 'png' },
    })
    const interSseCall = sent.at(-1)!
    expect(interSseCall.headers['Api-Revision']).toBe('2026-05-20')
    const interInput = interSseCall.body.input as Record<string, unknown>[]
    expect(interInput[0]).toMatchObject({
      type: 'image',
      annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
    })
    expect(interInput[1]).toMatchObject({
      type: 'image',
      annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
    })
    expect(interSseCall.body.response_format).toEqual([
      { type: 'text' },
      { type: 'image', mime_type: 'image/png', background: 'transparent' },
    ])
    expect(interSseRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,U1NFX0lNRw==' }])
    expect(extractGeminiMetadataSummary(interSseRes.raw)).toMatchObject({
      responseId: 'inter_sse_1',
      totalTokenCount: 1900,
      thoughtSignatures: ['sig_sse_inter'],
    })

    // Interactions background polling (queued -> in_progress -> completed)
    const interBgRes = await generateImages({
      provider: devInteractionsV1Beta,
      model: 'gemini-nano-banana-3',
      prompt: '8K 海报',
      refImages: [],
      params: { resolution: '8k', extraOptions: '{"background":true}' },
    })
    expect(interBgRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,SU5URVJfQkc=' }])

    // Vertex AI Interactions v1beta1 puts custom WIDTHxHEIGHT in generation_config.image_config.image_size (omits from response_format)
    await generateImages({
      provider: vertexInteractions,
      model: 'gemini-nano-banana-3',
      prompt: '横幅海报',
      refImages: [],
      params: { size: '1920x1080', personGeneration: 'ALLOW_ADULT', prominentPeople: 'BLOCK_PROMINENT_PEOPLE' },
    })
    const vtxInterCall = sent.at(-1)!
    expect(vtxInterCall.body.response_format).toEqual([{ type: 'text' }, { type: 'image' }])
    expect(vtxInterCall.body.generation_config).toEqual({
      image_config: {
        image_size: '1920x1080',
        person_generation: 'allow_adult',
        prominent_people: 'block',
      },
    })

    // 7) Vertex AI Specialized :predict Specs (§5.4.3, §5.4.4, §5.4.5)
    // 7a) imagen-4.0-upscale-preview (17 MP cap & upscale payload)
    await expect(
      generateImages({
        provider: vertexRegional,
        model: 'imagen-4.0-upscale-preview',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 2048, height: 2048 }],
        params: { resolution: 'x4' }, // 8192*8192 = 67 MP > 17 MP
      }),
    ).rejects.toThrow(/17 MP/)

    const upscaleRes = await generateImages({
      provider: vertexRegional,
      model: 'imagen-4.0-upscale-preview',
      prompt: '',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 512, height: 512 }],
      params: { resolution: 'x3', enhanceInputImage: true, outputFormat: 'jpeg', outputCompression: 90 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      instances: [{ prompt: 'Upscale the image', image: { bytesBase64Encoded: expect.any(String) } }],
      parameters: {
        mode: 'upscale',
        upscaleConfig: { upscaleFactor: 'x3', enhanceInputImage: true },
        outputOptions: { mimeType: 'image/jpeg', compressionQuality: 90 },
      },
    })
    // Partial RAI filter warning collected from predictions[]
    expect(upscaleRes.warnings?.some((w) => /RAI filtered/.test(w))).toBe(true)

    // 7b) imagen-3.0-capability-001 (RAW + MASK + editMode + baseSteps + guidanceScale)
    await generateImages({
      provider: vertexRegional,
      model: 'imagen-3.0-capability-001',
      prompt: 'insert cute corgi',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1, height: 1 }],
      markup: { blob: pngBlob, mime: 'image/png', width: 1, height: 1 },
      params: {
        imagenEditMode: 'EDIT_MODE_INPAINT_INSERTION',
        steps: 35,
        guidanceScale: 60,
        negativePrompt: 'blurry',
        seed: 7,
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      instances: [
        {
          prompt: 'insert cute corgi',
          referenceImages: [
            { referenceType: 'REFERENCE_TYPE_RAW', referenceId: 1 },
            {
              referenceType: 'REFERENCE_TYPE_MASK',
              referenceId: 2,
              maskImageConfig: { maskMode: 'MASK_MODE_USER_PROVIDED', dilation: 0.01 },
            },
          ],
        },
      ],
      parameters: {
        editMode: 'EDIT_MODE_INPAINT_INSERTION',
        editConfig: { baseSteps: 35 },
        guidanceScale: 60,
        negativePrompt: 'blurry',
        seed: 7,
        addWatermark: false,
      },
    })

    // 7c) imagen-product-recontext-preview-06-30 (1-3 productImages + seed mutex)
    await generateImages({
      provider: vertexRegional,
      model: 'imagen-product-recontext-preview-06-30',
      prompt: 'on oak table',
      refImages: [{ blob: pngBlob, mime: 'image/png' }, { blob: pngBlob, mime: 'image/png' }],
      params: { seed: 42, promptExtend: true, watermark: true, outputFormat: 'png', outputCompression: 90 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      instances: [{ prompt: 'on oak table', productImages: [{ image: expect.any(Object) }, { image: expect.any(Object) }] }],
      parameters: {
        seed: 42,
        addWatermark: false,
        enhancePrompt: false,
        outputOptions: { mimeType: 'image/png' }, // PNG omits compressionQuality
      },
    })

    // 7d) virtual-try-on-001 (rejects global & Dev API, requires exactly 2 images, sends personImage + productImages[0] + baseSteps)
    await expect(
      generateImages({
        provider: vertexGlobal,
        model: 'virtual-try-on-001',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png' }, { blob: pngBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/locations\/global/)

    await expect(
      generateImages({
        provider: vertexRegional,
        model: 'virtual-try-on-001',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/2 张/)

    await generateImages({
      provider: vertexRegional,
      model: 'virtual-try-on-001',
      prompt: '',
      refImages: [{ blob: pngBlob, mime: 'image/png' }, { blob: pngBlob, mime: 'image/png' }],
      params: { steps: 32, n: 2, seed: 99, outputFormat: 'png' },
    })
    const vtoBody = sent.at(-1)!.body
    expect(vtoBody).toMatchObject({
      instances: [
        {
          personImage: { image: { bytesBase64Encoded: expect.any(String) } },
          productImages: [{ image: { bytesBase64Encoded: expect.any(String) } }],
        },
      ],
      parameters: {
        sampleCount: 2,
        baseSteps: 32,
        seed: 99,
        addWatermark: false,
        outputOptions: { mimeType: 'image/png' },
      },
    })
    expect((vtoBody.instances as Record<string, unknown>[])[0].prompt).toBeUndefined()

    // 8) §5.5.1 & §5.5.3: BLOCKED_REASON_UNSPECIFIED does not mask NO_IMAGE, gs:// output explains direct GCS write, and Google HTTP errors parse cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            promptFeedback: { blockReason: 'BLOCKED_REASON_UNSPECIFIED' },
            candidates: [{ finishReason: 'NO_IMAGE', content: { parts: [] } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      generateImages({
        provider: vertexGlobal,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/NO_IMAGE/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ fileData: { mimeType: 'image/png', fileUri: 'gs://my-bucket/out/img_1.png' } }],
                },
                finishReason: 'STOP',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      generateImages({
        provider: vertexGlobal,
        model: 'gemini-nano-banana-3',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/gs:\/\/my-bucket\/out\/img_1\.png/)

    // Google 403 PERMISSION_DENIED (Paid Tier) & 503 UNAVAILABLE diagnostics
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 403, message: 'Paid tier required', status: 'PERMISSION_DENIED' },
          }),
          { status: 403, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      requestJson('https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent', {
        body: {},
      }),
    ).rejects.toThrow(/Paid Tier/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: { code: 503, message: 'High resolution timeout', status: 'UNAVAILABLE' },
          }),
          { status: 503, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      requestJson('https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent', {
        body: {},
      }),
    ).rejects.toThrow(/streamGenerateContent/)

    // Verify summarizeModelParams reflects new Ch 05 controls
    expect(
      summarizeModelParams(nb3VertexSchema, {
        ...nb3VertexSchema.defaults,
        mediaResolution: 'ultra_high',
        prominentPeople: 'BLOCK_PROMINENT_PEOPLE',
        streamOutput: true,
      }),
    ).toContain('Media:ULTRA_HIGH')
  })

  it('strictly enforces Chapter 06 (Alibaba DashScope: Domains/Regions, Qwen-Image 3.0/2.1/2.0, Z-Image, Wan 2.7/2.6/Wanx, Qwen-MT-Image, Kling, Vidu, SSE, Async Cancel & Errors) contracts', async () => {
    const png1x1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const bjShared = makeProvider({ baseURL: 'https://dashscope.aliyuncs.com/api/v1' })
    const sgShared = makeProvider({ baseURL: 'https://dashscope-intl.aliyuncs.com/api/v1' })
    const usShared = makeProvider({ baseURL: 'https://dashscope-us.aliyuncs.com/api/v1' })
    const hkShared = makeProvider({ baseURL: 'https://cn-hongkong.dashscope.aliyuncs.com/api/v1' })
    const bjMaasCompat = makeProvider({
      baseURL: 'https://ws-abc.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations',
      endpointMode: 'full',
    })
    const frankfurtMaas = makeProvider({
      baseURL: 'https://ws-eu.eu-central-1.maas.aliyuncs.com/api/v1',
    })
    const tokyoMaas = makeProvider({
      baseURL: 'https://ws-jp.ap-northeast-1.maas.aliyuncs.com/api/v1',
    })

    // 1) §6.1.1 & §6.1.2: Region/domain helpers, CORS warning update, active CURATED_MODELS, coding/token-plan block
    expect(getDashScopeRegion('https://dashscope.aliyuncs.com/api/v1')).toBe('cn-beijing')
    expect(getDashScopeRegion('https://dashscope-intl.aliyuncs.com/api/v1')).toBe('ap-southeast-1')
    expect(getDashScopeRegion('https://dashscope-us.aliyuncs.com/api/v1')).toBe('us-east-1')
    expect(getDashScopeRegion('https://cn-hongkong.dashscope.aliyuncs.com/api/v1')).toBe('cn-hongkong')
    expect(getDashScopeRegion('https://ws1.eu-central-1.maas.aliyuncs.com/api/v1')).toBe('eu-central-1')
    expect(getDashScopeRegion('https://ws1.ap-northeast-1.maas.aliyuncs.com/api/v1')).toBe('ap-northeast-1')
    expect(getDashScopeRegion('https://my-proxy.example.com/api/v1')).toBeNull()
    expect(isDashScopeCodingOrTokenPlanUrl('https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1')).toBe(true)
    expect(isDashScopeCodingOrTokenPlanUrl('https://coding.dashscope.aliyuncs.com/v1')).toBe(true)
    expect(isDashScopeTrialUrl('https://trial.cn-beijing.maas.aliyuncs.com/compatible-mode/v1')).toBe(true)
    expect(resolveProtocol(makeProvider({ baseURL: 'https://coding.dashscope.aliyuncs.com/v1' }))).toBe('dashscope')

    const dashMeta = PROTOCOLS.find((p) => p.id === 'dashscope')!
    expect(dashMeta.corsWarning).toContain('dashscope-result-sz')
    expect(dashMeta.corsWarning).toContain('b64_json')
    expect(CURATED_MODELS.dashscope).not.toContain('qwen-image-edit')
    expect(CURATED_MODELS.dashscope).not.toContain('qwen-image-edit-max')
    expect(CURATED_MODELS.dashscope).toContain('qwen-image-2.1-turbo')
    expect(CURATED_MODELS.dashscope).toContain('qwen-mt-image-2.0')
    expect(CURATED_MODELS.dashscope).toContain('kling/kling-v4-image-generation')
    expect(CURATED_MODELS.dashscope).toContain('vidu/vidu-i2.5-fos_reference2image')

    // Coding Plan & unsupported trial region blocked
    await expect(
      generateImages({
        provider: makeProvider({ baseURL: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' }),
        model: 'qwen-image-3.0-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/Token Plan|Coding Plan/)

    await expect(
      generateImages({
        provider: makeProvider({ baseURL: 'https://trial.us-east-1.maas.aliyuncs.com/compatible-mode/v1' }),
        model: 'qwen-image-3.0-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/trial|试用域名/)

    // Shared domain /compatible-mode/v1/images/generations returns 404 -> blocked cleanly
    await expect(
      generateImages({
        provider: makeProvider({
          baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1/images/generations',
          endpointMode: 'full',
        }),
        model: 'qwen-image-3.0-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/404|专属域名/)

    // Non-3.0/2.1 model on OpenAI compat endpoint blocked
    await expect(
      generateImages({
        provider: bjMaasCompat,
        model: 'qwen-image-2.0-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/3\.0.*2\.1/)

    // 2) §6.1.3 endpoint routing: Kling/Vidu/MT/Frankfurt wan2.6/trial
    expect(resolveImageEndpoint(bjShared, 'kling/kling-v4-image-generation', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation',
    )
    expect(resolveImageEndpoint(bjShared, 'vidu/vidu-i2.5-fos_reference2image', false)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation',
    )
    expect(resolveImageEndpoint(bjShared, 'qwen-mt-image-2.0', true)).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/image2image/image-synthesis',
    )
    expect(resolveImageEndpoint(frankfurtMaas, 'wan2.6-image', true)).toBe(
      'https://ws-eu.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/image-generation/generation',
    )
    expect(resolveImageEndpoint(frankfurtMaas, 'wan2.6-t2i', false)).toBe(
      'https://ws-eu.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/image-generation/generation',
    )
    expect(
      resolveImageEndpoint(
        makeProvider({ baseURL: 'https://trial.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' }),
        'qwen-image-3.0',
        false,
      ),
    ).toBe('https://trial.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations')

    // 3) §6.3.1: Qwen-Image 3.0 / 2.1 / 2.0 native & compat rules
    const qwen3Schema = getModelParamSchema(bjShared, 'qwen-image-3.0-pro')
    expect(qwen3Schema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['promptExtendMode', 'enableThinking', 'responseFormat', 'dashscopeAsync']),
    )
    const qwen21Schema = getModelParamSchema(bjShared, 'qwen-image-2.1-turbo')
    expect(qwen21Schema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['promptExtendMode', 'enableThinking', 'responseFormat', 'dashscopeAsync']),
    )
    expect(qwen21Schema.controls.map((c) => c.key)).not.toContain('negativePrompt')
    const qwen20Schema = getModelParamSchema(bjShared, 'qwen-image-2.0-pro')
    expect(qwen20Schema.controls.map((c) => c.key)).not.toContain('promptExtendMode')
    expect(qwen20Schema.controls.map((c) => c.key)).not.toContain('responseFormat')
    expect(qwen20Schema.controls.map((c) => c.key)).not.toContain('dashscopeAsync')

    // Sanitizer clears b64_json when dashscopeAsync is toggled on
    expect(
      sanitizeModelParamsPatch(
        qwen3Schema,
        { ...qwen3Schema.defaults, responseFormat: 'b64_json' },
        { dashscopeAsync: true },
      ).responseFormat,
    ).toBe('')

    // prompt_extend_mode="agent" blocked on I2I
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-image-3.0-pro',
        prompt: 'edit',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { promptExtendMode: 'agent' },
      }),
    ).rejects.toThrow(/agent.*T2I|纯文生图/)

    // b64_json blocked on async endpoint & on qwen-image-2.0
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-image-3.0-pro',
        prompt: 'test',
        refImages: [],
        params: { dashscopeAsync: true, responseFormat: 'b64_json' },
      }),
    ).rejects.toThrow(/b64_json/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-image-2.0-pro',
        prompt: 'test',
        refImages: [],
        params: { responseFormat: 'b64_json' },
      }),
    ).rejects.toThrow(/b64_json/)

    // qwen-image-2.0-pro rejected on unsupported regions (us-east-1) & async
    await expect(
      generateImages({
        provider: usShared,
        model: 'qwen-image-2.0-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/us-east-1/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-image-2.0-pro',
        prompt: 'test',
        refImages: [],
        params: { dashscopeAsync: true },
      }),
    ).rejects.toThrow(/同步|async/i)

    // 4) §6.3.3: Z-Image Turbo strictly sends ONLY size/prompt_extend/seed (NO n, NO watermark), accepts 576*1344
    const zSchema = getModelParamSchema(bjShared, 'z-image-turbo')
    expect(zSchema.controls.map((c) => c.key)).not.toContain('watermark')
    await expect(
      generateImages({
        provider: tokyoMaas,
        model: 'z-image-turbo',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/ap-northeast-1/)

    // 5) §6.3.4: Wan 2.7 color_palette parsing & validation
    expect(parseDashScopeColorPalette('#0B1D3A:55, #D4AF37:25, #F5F7FA:20')).toEqual([
      { hex: '#0B1D3A', ratio: '55.00%' },
      { hex: '#D4AF37', ratio: '25.00%' },
      { hex: '#F5F7FA', ratio: '20.00%' },
    ])
    const equal3 = parseDashScopeColorPalette('#111111, #222222, #333333')
    expect(equal3).toEqual([
      { hex: '#111111', ratio: '33.34%' },
      { hex: '#222222', ratio: '33.33%' },
      { hex: '#333333', ratio: '33.33%' },
    ])
    expect(() => parseDashScopeColorPalette('#111111:50, #222222:50')).toThrow(/3–10/)
    expect(() => parseDashScopeColorPalette('#111111:50, #222222:30, #333333:10')).toThrow(/100\.00%/)

    // Wan 2.7 rejected on eu-central-1
    await expect(
      generateImages({
        provider: frankfurtMaas,
        model: 'wan2.7-image-pro',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/eu-central-1/)

    // 6) §6.3.5: Frankfurt wan2.6 pinned sync rejected
    await expect(
      generateImages({
        provider: makeProvider({
          baseURL: 'https://ws-eu.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
          endpointMode: 'full',
        }),
        model: 'wan2.6-image',
        prompt: 'test',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/eu-central-1|法兰克福/)

    // 7) §6.3.6: Cross-region wanx2.1-t2i vs wan2.1-t2i ID guard + wanx2.0 Beijing-only
    await expect(
      generateImages({
        provider: sgShared,
        model: 'wanx2.1-t2i-plus',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/wan2\.1-t2i-plus/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'wan2.1-t2i-turbo',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/wanx2\.1-t2i-turbo/)
    await expect(
      generateImages({
        provider: sgShared,
        model: 'wanx2.0-t2i-turbo',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/ap-southeast-1/)

    // 8) §6.3.9: Qwen-MT-Image 2.0 promptless support & validation guards
    expect(supportsPromptlessTask('qwen-mt-image-2.0', {})).toBe(true)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-mt-image-2.0',
        prompt: '',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { mtSourceLang: 'auto', mtTargetLang: 'en' },
      }),
    ).rejects.toThrow(/Base64/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-mt-image-2.0',
        prompt: '',
        refImages: [],
        params: { mtImageUrl: 'https://example.com/中文图.png', mtSourceLang: 'auto', mtTargetLang: 'en' },
      }),
    ).rejects.toThrow(/中文|Chinese/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-mt-image-2.0',
        prompt: '',
        refImages: [],
        params: { mtImageUrl: 'https://example.com/a.png', mtSourceLang: 'zh', mtTargetLang: 'auto' },
      }),
    ).rejects.toThrow(/auto/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-mt-image-2.0',
        prompt: '',
        refImages: [],
        params: { mtImageUrl: 'https://example.com/a.png', mtSourceLang: 'en', mtTargetLang: 'EN' },
      }),
    ).rejects.toThrow(/相同|identical/)

    // 9) Wire-level mock testing across Qwen 3.0/2.1 compat + oss:// + Z-Image + Wan 2.7 + Wan 2.6 SSE + Wanx2.1-imageedit + Wanx-v1 + Qwen-MT + Kling + Vidu
    const wireCalls: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers || {}) as Record<string, string>
        const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
        wireCalls.push({ url, method, headers, body })

        // Wan 2.6 Image sync interleave SSE response (06 §6.4.3: finish_reason="null" -> "stop")
        if (headers['X-DashScope-Sse'] === 'enable') {
          const sse = [
            'id: 1',
            'event: result',
            ':HTTP_STATUS/200',
            'data: {"output":{"choices":[{"finish_reason":"null","message":{"role":"assistant","content":[{"type":"text","text":"步骤一："}]}}]},"request_id":"req-sse-1"}',
            '',
            'id: 2',
            'event: result',
            ':HTTP_STATUS/200',
            'data: {"output":{"choices":[{"finish_reason":"null","message":{"role":"assistant","content":[{"type":"image","image":"https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/interleave-1.png"}]}}]},"request_id":"req-sse-1"}',
            '',
            'id: 3',
            'event: result',
            ':HTTP_STATUS/200',
            'data: {"output":{"finished":true,"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":[{"type":"image","image":"https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/interleave-2.png"}]}}]},"usage":{"image_count":2,"size":"1280*1280","input_tokens":50,"output_tokens":200,"total_tokens":250},"request_id":"req-sse-1"}',
            '',
          ].join('\n')
          return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
        }

        // Qwen-MT-Image 2.0 sync response (http:// URL + No text detected notice)
        if (body?.model === 'qwen-mt-image-2.0' && !headers['X-DashScope-Async']) {
          return new Response(
            JSON.stringify({
              output: {
                image_url: 'http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/mt-out.jpg',
                message: 'No text detected for translation',
              },
              usage: { image_count: 1 },
              request_id: 'req-mt-sync',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // OpenAI compat response
        if (url.includes('/compatible-mode/v1/images/generations')) {
          return new Response(
            JSON.stringify({
              data: [{ b64_json: 'iVBORw0KGgo=' }],
              usage: { output_width: 2048, output_height: 2048, output_image_count: 1, output_image_type: 'qima_output_2k' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // Async endpoint returning direct SUCCEEDED or choices to keep test fast
        if (url.includes('/image2image/image-synthesis') || url.includes('/text2image/image-synthesis')) {
          return new Response(
            JSON.stringify({
              output: {
                task_status: 'SUCCEEDED',
                results: [
                  { url: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/async-ok.png' },
                ],
              },
              usage: { image_count: 1 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        return new Response(
          JSON.stringify({
            output: {
              choices: [
                {
                  finish_reason: 'stop',
                  message: {
                    role: 'assistant',
                    content: [
                      { type: 'image', image: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/out.png' },
                    ],
                  },
                },
              ],
            },
            usage: { output_width: 1024, output_height: 1024, output_image_count: 1, output_image_type: 'qima_output_1k' },
            request_id: 'req-ok',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 9a) Z-Image Turbo: ONLY size / prompt_extend / seed (NO n, NO watermark), 576x1344 accepted
    await generateImages({
      provider: bjShared,
      model: 'z-image-turbo',
      prompt: '海报',
      refImages: [],
      params: { size: '576x1344', promptExtend: false, seed: 7, n: 1, watermark: false },
    })
    const zBody = wireCalls.at(-1)!.body!
    expect(zBody.parameters).toEqual({ size: '576*1344', prompt_extend: false, seed: 7 })
    expect((zBody.parameters as Record<string, unknown>).n).toBeUndefined()
    expect((zBody.parameters as Record<string, unknown>).watermark).toBeUndefined()

    // 9b) Qwen-Image 3.0 Pro via MaaS OpenAI compat + Workspace header + oss:// auto-resolve
    await generateImages({
      provider: bjMaasCompat,
      model: 'qwen-image-3.0-pro',
      prompt: '精雕商品图',
      refImages: [],
      params: {
        size: '2048*2048',
        responseFormat: 'b64_json',
        promptExtend: true,
        promptExtendMode: 'agent',
        enableThinking: true,
        extraOptions: JSON.stringify({
          'X-DashScope-WorkSpace': 'llm-ws-1',
          image: 'oss://dashscope-instant/demo/ref.png',
        }),
      },
    })
    const compatCall = wireCalls.at(-1)!
    expect(compatCall.headers['X-DashScope-WorkSpace']).toBe('llm-ws-1')
    expect(compatCall.headers['X-DashScope-OssResourceResolve']).toBe('enable')
    expect(compatCall.body).toMatchObject({
      model: 'qwen-image-3.0-pro',
      size: '2048x2048',
      response_format: 'b64_json',
      prompt_extend: true,
      prompt_extend_mode: 'agent',
      enable_thinking: true,
    })
    expect(compatCall.body!['X-DashScope-WorkSpace']).toBeUndefined()

    // 9c) Wan 2.7 non-Pro downgrades 4K -> 2K on pure T2I & serializes color_palette
    const wan27StdRes = await generateImages({
      provider: bjShared,
      model: 'wan2.7-image',
      prompt: '品牌海报',
      refImages: [],
      params: {
        resolution: '4k',
        paletteColors: '#0B1D3A:55, #D4AF37:25, #F5F7FA:20',
      },
    })
    expect(wan27StdRes.warnings?.some((w) => /2K/.test(w))).toBe(true)
    expect((wireCalls.at(-1)!.body!.parameters as Record<string, unknown>).size).toBe('2K')
    expect((wireCalls.at(-1)!.body!.parameters as Record<string, unknown>).color_palette).toEqual([
      { hex: '#0B1D3A', ratio: '55.00%' },
      { hex: '#D4AF37', ratio: '25.00%' },
      { hex: '#F5F7FA', ratio: '20.00%' },
    ])

    // 9d) Wan 2.6 Image sync interleave auto-enables X-DashScope-Sse + stream=true, strips 1K tier & prompt_extend
    const interleaveRes = await generateImages({
      provider: bjShared,
      model: 'wan2.6-image',
      prompt: '做一份四步咖啡冲煮图文教程',
      refImages: [],
      params: {
        enableInterleave: true,
        resolution: '1k',
        maxImages: 3,
        promptExtend: true,
        n: 4,
      },
    })
    const interleaveCall = wireCalls.at(-1)!
    expect(interleaveCall.headers['X-DashScope-Sse']).toBe('enable')
    const interleaveParams = interleaveCall.body!.parameters as Record<string, unknown>
    expect(interleaveParams).toMatchObject({
      enable_interleave: true,
      stream: true,
      max_images: 3,
      n: 1,
    })
    expect(interleaveParams.size).toBeUndefined()
    expect(interleaveParams.prompt_extend).toBeUndefined()
    expect(interleaveRes.images).toEqual([
      { kind: 'url', value: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/interleave-1.png' },
      { kind: 'url', value: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/interleave-2.png' },
    ])
    const interleaveMeta = extractDashScopeMetadataSummary(interleaveRes.raw)
    expect(interleaveMeta).toMatchObject({
      requestId: 'req-sse-1',
      finished: true,
      imageCount: 2,
      totalTokens: 250,
    })

    // 9e) Wan 2.6 Image on Frankfurt auto-uses async without SSE/stream
    await generateImages({
      provider: frankfurtMaas,
      model: 'wan2.6-image',
      prompt: '图文指南',
      refImages: [],
      params: { enableInterleave: true, maxImages: 2 },
    })
    const euCall = wireCalls.at(-1)!
    expect(euCall.url).toBe('https://ws-eu.eu-central-1.maas.aliyuncs.com/api/v1/services/aigc/image-generation/generation')
    expect(euCall.headers['X-DashScope-Async']).toBe('enable')
    expect(euCall.headers['X-DashScope-Sse']).toBeUndefined()
    expect((euCall.body!.parameters as Record<string, unknown>).stream).toBeUndefined()

    // 9f) Wan 2.6 T2I accepts 1104*1472 (1.625 MP < 1280^2)
    await generateImages({
      provider: bjShared,
      model: 'wan2.6-t2i',
      prompt: '江南水墨',
      refImages: [],
      params: { size: '1104x1472', n: 1 },
    })
    expect((wireCalls.at(-1)!.body!.parameters as Record<string, unknown>).size).toBe('1104*1472')

    // 9g) Wanx 2.1 ImageEdit 10-in-1 dedicated spec (description_edit_with_mask + expand + super_resolution)
    await generateImages({
      provider: bjShared,
      model: 'wanx2.1-imageedit',
      prompt: '把红色帽子换成蓝色',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: refBlob, mime: 'image/png' },
      params: { wanxEditFunction: 'description_edit_with_mask', n: 2, watermark: false },
    })
    const editMaskBody = wireCalls.at(-1)!.body!
    expect(wireCalls.at(-1)!.headers['X-DashScope-Async']).toBe('enable')
    expect((editMaskBody.input as Record<string, unknown>).function).toBe('description_edit_with_mask')
    expect(typeof (editMaskBody.input as Record<string, unknown>).mask_image_url).toBe('string')
    expect((editMaskBody.parameters as Record<string, unknown>).prompt_extend).toBeUndefined()
    expect((editMaskBody.parameters as Record<string, unknown>).size).toBeUndefined()

    await generateImages({
      provider: bjShared,
      model: 'wanx2.1-imageedit',
      prompt: '自然扩展背景天空',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { wanxEditFunction: 'expand', expandScale: '1.5,1.5,1.2,1.2' },
    })
    expect(wireCalls.at(-1)!.body!.parameters).toMatchObject({
      top_scale: 1.5,
      bottom_scale: 1.5,
      left_scale: 1.2,
      right_scale: 1.2,
    })

    // 9h) Wanx V1 dedicated spec (ref_img + ref_strength + ref_mode + <style>, NO watermark/prompt_extend)
    await generateImages({
      provider: bjShared,
      model: 'wanx-v1',
      prompt: '秋日森林油画',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        style: '<oil painting>',
        size: '1280x720',
        strength: 0.7,
        refMode: 'refonly',
        watermark: true,
        promptExtend: true,
      },
    })
    const wanxV1Body = wireCalls.at(-1)!.body!
    expect(typeof (wanxV1Body.input as Record<string, unknown>).ref_img).toBe('string')
    expect(wanxV1Body.parameters).toMatchObject({
      style: '<oil painting>',
      size: '1280*720',
      ref_strength: 0.7,
      ref_mode: 'refonly',
    })
    expect((wanxV1Body.parameters as Record<string, unknown>).watermark).toBeUndefined()
    expect((wanxV1Body.parameters as Record<string, unknown>).prompt_extend).toBeUndefined()

    // 9i) Qwen-MT-Image 2.0 sync (no Async header) -> upgrades http:// to https:// & surfaces No-text warning
    const mtRes = await generateImages({
      provider: sgShared,
      model: 'qwen-mt-image-2.0',
      prompt: 'e-commerce poster tone',
      refImages: [],
      params: {
        mtImageUrl: 'https://example.com/poster.png',
        mtSourceLang: 'zh',
        mtTargetLang: 'en',
        mtImageSegment: true,
        dashscopeAsync: false,
      },
    })
    const mtCall = wireCalls.at(-1)!
    expect(mtCall.headers['X-DashScope-Async']).toBeUndefined()
    expect(mtCall.body!.input).toMatchObject({
      image_url: 'https://example.com/poster.png',
      source_lang: 'zh',
      target_lang: 'en',
      ext: {
        domainHint: 'e-commerce poster tone',
        config: { imageSegment: true },
      },
    })
    expect(mtRes.images).toEqual([
      { kind: 'url', value: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/mt-out.jpg' },
    ])
    expect(mtRes.warnings?.some((w) => w.includes('No text detected'))).toBe(true)

    // 9j) Kling V4 (lowercase 4k + series/auto) & Kling V4 Long-Image (ecommerce vs webpage image_type mutex)
    await generateImages({
      provider: bjShared,
      model: 'kling/kling-v4-image-generation',
      prompt: '电影分镜',
      refImages: [],
      params: { resolution: '4k', ratio: '21:9', sequentialMode: 'auto' },
    })
    const klingV4Call = wireCalls.at(-1)!
    expect(klingV4Call.headers['X-DashScope-Async']).toBe('enable')
    expect(klingV4Call.body!.parameters).toMatchObject({
      resolution: '4k',
      aspect_ratio: '21:9',
      result_type: 'series',
      series_amount: 'auto',
    })
    expect((klingV4Call.body!.parameters as Record<string, unknown>).n).toBeUndefined()

    // Kling V3-Omni rejects series_amount=10; Kling V3 rejects element_list; Kling non-Beijing rejected
    await expect(
      generateImages({
        provider: bjShared,
        model: 'kling/kling-v3-omni-image-generation',
        prompt: 'test',
        refImages: [],
        params: { sequentialMode: 'auto', maxImages: 10 },
      }),
    ).rejects.toThrow(/2–9/)
    await expect(
      generateImages({
        provider: bjShared,
        model: 'kling/kling-v3-image-generation',
        prompt: 'test',
        refImages: [],
        params: { extraOptions: '{"input":{"element_list":[{"element_id":1}]}}' },
      }),
    ).rejects.toThrow(/element_list/)
    await expect(
      generateImages({
        provider: sgShared,
        model: 'kling/kling-v4-image-generation',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/ap-southeast-1/)

    // Kling V4 Long-Image webpage attaches style + subject image_type and strips length
    await generateImages({
      provider: bjShared,
      model: 'kling/kling-v4-long-image-generation',
      prompt: 'SaaS 官网首页',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: { klingSkill: 'webpage', klingLength: 'long', resolution: '2k' },
    })
    const klingLongBody = wireCalls.at(-1)!.body!
    const klingLongMsgs = (klingLongBody.input as { messages: { content: Record<string, unknown>[] }[] }).messages
    expect(klingLongMsgs[0].content[0].image_type).toBe('style')
    expect(klingLongMsgs[0].content[1].image_type).toBe('subject')
    expect((klingLongBody.parameters as Record<string, unknown>).skill).toBe('webpage')
    expect((klingLongBody.parameters as Record<string, unknown>).length).toBeUndefined()

    await expect(
      generateImages({
        provider: bjShared,
        model: 'kling/kling-v4-long-image-generation',
        prompt: '商品详情',
        refImages: [],
        params: { klingSkill: 'ecommerce' },
      }),
    ).rejects.toThrow(/1–3/)

    // 9k) Vidu i2.5 Fos (transparent+webp, mask, 16px custom size) + Vidu Q3.1 Fast (required XOR, uppercase K) + Vidu Q2 Fast (1K whitelist only) + Vidu-Image Singapore allowed
    await generateImages({
      provider: bjShared,
      model: 'vidu/vidu-i2.5-fos_reference2image',
      prompt: '透明底徽章',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: refBlob, mime: 'image/png' },
      params: {
        size: '2048x1152',
        n: 2,
        quality: 'Pro',
        background: 'transparent',
        outputFormat: 'webp',
      },
    })
    const vidu25Params = wireCalls.at(-1)!.body!.parameters as Record<string, unknown>
    expect(vidu25Params).toMatchObject({
      size: '2048*1152',
      n: 2,
      quality: 'Pro',
      background: 'transparent',
      output_format: 'webp',
    })
    expect((vidu25Params.mask as Record<string, unknown>).image).toMatch(/^data:image\/png;base64,/)

    await expect(
      generateImages({
        provider: bjShared,
        model: 'vidu/vidu-i2.5-solis_reference2image',
        prompt: 'bad',
        refImages: [],
        params: { background: 'transparent', outputFormat: 'jpeg' },
      }),
    ).rejects.toThrow(/png.*webp|jpeg/i)

    await generateImages({
      provider: bjShared,
      model: 'vidu/viduq3.1-fast_reference2image',
      prompt: '全景长图',
      refImages: [],
      params: { resolution: '4k', ratio: '8:1', size: '1024x1024', seed: 99 },
    })
    const vidu31Params = wireCalls.at(-1)!.body!.parameters as Record<string, unknown>
    expect(vidu31Params).toMatchObject({ n: 1, resolution: '4K', aspect_ratio: '8:1' })
    expect(vidu31Params.size).toBeUndefined()
    expect(vidu31Params.seed).toBeUndefined()

    await expect(
      generateImages({
        provider: bjShared,
        model: 'vidu/viduq3.1-fast_reference2image',
        prompt: 'missing both',
        refImages: [],
        params: { resolution: '', size: '' },
      }),
    ).rejects.toThrow(/resolution.*size/)

    await expect(
      generateImages({
        provider: bjShared,
        model: 'vidu/viduq2-fast_reference2image',
        prompt: '2k rejected',
        refImages: [],
        params: { size: '2048x2048' },
      }),
    ).rejects.toThrow(/1K/)

    // vidu/vidu-image_reference2image is allowed on Singapore; viduq2-fast is blocked on Singapore
    await generateImages({
      provider: sgShared,
      model: 'vidu/vidu-image_reference2image',
      prompt: 'sg ok',
      refImages: [],
      params: { size: '2880x2880' },
    })
    expect((wireCalls.at(-1)!.body!.parameters as Record<string, unknown>).size).toBe('2880*2880')
    await expect(
      generateImages({
        provider: sgShared,
        model: 'vidu/viduq2-fast_reference2image',
        prompt: 'sg blocked',
        refImages: [],
        params: { size: '1024x1024' },
      }),
    ).rejects.toThrow(/ap-southeast-1/)

    // 10) §6.4.1 & §6.4.2: Multi-image layout split, output.image_url, partial results[] tolerance, metadata summary & abort -> /cancel
    expect(
      extractImagesFromPayload({
        output: {
          choices: [
            { message: { content: [{ image: 'https://a.test/1.png' }] } },
            { message: { content: [{ image: 'https://a.test/2.png' }] } },
          ],
        },
      }),
    ).toEqual([
      { kind: 'url', value: 'https://a.test/1.png' },
      { kind: 'url', value: 'https://a.test/2.png' },
    ])
    expect(
      extractImagesFromPayload({
        output: {
          image_url: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/mt.jpg',
        },
      }),
    ).toEqual([
      { kind: 'url', value: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/mt.jpg' },
    ])
    expect(
      extractImagesFromPayload({
        output: {
          task_status: 'SUCCEEDED',
          results: [
            { url: 'https://a.test/ok.png' },
            { code: 'DataInspectionFailed', message: 'blocked' },
          ],
        },
      }),
    ).toEqual([{ kind: 'url', value: 'https://a.test/ok.png' }])

    const zMeta = extractDashScopeMetadataSummary({
      request_id: 'req-z1',
      output: {
        rewrite_status: 'success',
        choices: [
          {
            message: {
              reasoning_content: '思考构图',
              content: [
                { image: 'https://p4-fdl.klingai.com/a.png', watermark_image: 'https://p4-fdl.klingai.com/wm.png' },
              ],
            },
          },
        ],
      },
      usage: {
        width: 1120,
        height: 1440,
        image_count: 1,
        SR: '4k',
        credits_consumed: 12,
        output_tokens_details: { reasoning_tokens: 180 },
      },
    })
    expect(zMeta).toMatchObject({
      requestId: 'req-z1',
      rewriteStatus: 'success',
      width: 1120,
      height: 1440,
      reasoningTokens: 180,
      reasoningContent: '思考构图',
      sr: '4k',
      creditsConsumed: 12,
      watermarkImages: ['https://p4-fdl.klingai.com/wm.png'],
    })

    // Async task polling abort calls POST /api/v1/tasks/{task_id}/cancel
    let cancelCalled = false
    const ac = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input)
        if (u.endsWith('/api/v1/tasks/task-cancel-1/cancel') && init?.method === 'POST') {
          cancelCalled = true
          return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
        }
        setTimeout(() => ac.abort(), 30)
        return new Response(
          JSON.stringify({
            request_id: 'req-sub',
            output: { task_id: 'task-cancel-1', task_status: 'PENDING' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    await expect(
      generateImages({
        provider: bjShared,
        model: 'qwen-image-3.0-pro',
        prompt: 'cancel me',
        refImages: [],
        params: { dashscopeAsync: true },
        signal: ac.signal,
      }),
    ).rejects.toThrow(/Abort/)
    expect(cancelCalled).toBe(true)

    // 11) §6.4.4 Flat DashScope HTTP errors & §6.1.1 toBlob HTTPS upgrade + sz bucket CORS error
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ code: 'IPInfringementSuspect', message: 'Suspected IP', request_id: 'r1' }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      requestJson('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', {
        body: {},
      }),
    ).rejects.toThrow(/prompt_extend=false/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ code: 'Header.AccessDenied', message: 'Guardrails not enabled', request_id: 'r2' }),
          { status: 403, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      requestJson('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', {
        body: {},
      }),
    ).rejects.toThrow(/X-DashScope-DataInspection/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ code: 'Throttling.ServiceOverloaded', message: 'Cluster busy', request_id: 'r3' }),
          { status: 429, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      requestJson('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', {
        body: {},
      }),
    ).rejects.toThrow(/Throttling\.ServiceOverloaded/)

    // toBlob upgrades http://*.aliyuncs.com to https:// and gives clear sz bucket CORS guidance
    let fetchedBlobUrl = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        fetchedBlobUrl = String(input)
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        })
      }),
    )
    await toBlob({ kind: 'url', value: 'http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.png' })
    expect(fetchedBlobUrl).toBe('https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.png')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    await expect(
      toBlob({ kind: 'url', value: 'https://dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com/a.png' }),
    ).rejects.toThrow(/b64_json/)

    // Verify Hong Kong region allows qwen-image-3.0-pro
    expect(getDashScopeRegion(hkShared.baseURL)).toBe('cn-hongkong')
  })

  it('strictly enforces Chapter 07 (Volcengine Ark / BytePlus Seedream 3.0 -> 5.5) contracts: endpoints/plans/regions, dual pixel tables, RGBA/decomposition guards, lowercase Data URI, OCR/bbox metadata, SSE & error diagnostics', async () => {
    // 1) §7.1.1 & §7.1.2: Endpoint, region, Agent Plan (/api/plan/v3), Coding Plan block, EU retired block, trailing slash strip
    const arkCn = makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/v3' })
    const arkCnPlan = makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/plan/v3' })
    const arkCnPlanSlash = makeProvider({
      baseURL: 'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations/',
    })
    const arkCoding = makeProvider({ baseURL: 'https://ark.cn-beijing.volces.com/api/coding/v3' })
    const byteplusApac = makeProvider({ baseURL: 'https://ark.ap-southeast.bytepluses.com/api/v3' })
    const byteplusPlan = makeProvider({ baseURL: 'https://ark.ap-southeast.bytepluses.com/api/plan/v3' })
    const byteplusEu = makeProvider({ baseURL: 'https://ark.eu-west.bytepluses.com/api/v3' })

    expect(isVolcengineArkUrl(arkCn.baseURL)).toBe(true)
    expect(isVolcengineArkUrl(byteplusApac.baseURL)).toBe(true)
    expect(getVolcengineRegion(arkCn.baseURL)).toBe('cn-beijing')
    expect(getVolcengineRegion(byteplusApac.baseURL)).toBe('ap-southeast-1')
    expect(getVolcengineRegion(byteplusEu.baseURL)).toBe('eu-west-1')
    expect(isVolcenginePlanUrl(arkCnPlan.baseURL)).toBe(true)
    expect(isVolcengineCodingUrl(arkCoding.baseURL)).toBe(true)
    expect(resolveProtocol(arkCnPlan)).toBe('volcengine')
    expect(resolveProtocol(byteplusPlan)).toBe('volcengine')
    expect(resolveImageEndpoint(arkCnPlan, 'doubao-seedream-5.5', false)).toBe(
      'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations',
    )
    expect(resolveImageEndpoint(arkCnPlanSlash, 'doubao-seedream-5.5', false)).toBe(
      'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations',
    )
    expect(resolveImageEndpoint(byteplusPlan, 'dola-seedream-5.5', true)).toBe(
      'https://ark.ap-southeast.bytepluses.com/api/plan/v3/images/generations',
    )

    // Curated models & quick templates reflect 2026.12 active CN (4) + BytePlus (6) IDs, no EOS 3.0
    expect(CURATED_MODELS.volcengine).toEqual([
      'doubao-seedream-5-5-261028',
      'doubao-seedream-5-0-pro-260628',
      'doubao-seedream-5-0-flash-260915',
      'doubao-seedream-4-0-260415',
      'dola-seedream-5-5-261028',
      'dola-seedream-5-0-pro-260628',
      'dola-seedream-5-0-flash-260915',
      'seedream-5-0-260128',
      'seedream-4-5-251128',
      'seedream-4-0-250828',
    ])
    expect(PROVIDER_QUICK_TEMPLATES.find((t) => t.id === 'volcengine')?.defaultModels).toEqual([
      'doubao-seedream-5-5-261028',
      'doubao-seedream-5-0-pro-260628',
      'doubao-seedream-5-0-flash-260915',
      'doubao-seedream-4-0-260415',
    ])
    expect(PROVIDER_QUICK_TEMPLATES.find((t) => t.id === 'byteplus')?.baseURL).toBe(
      'https://ark.ap-southeast.bytepluses.com/api/v3',
    )

    // Pre-flight hard blocks: /api/coding/v3, eu-west-1, /images/edits, dated ID on /api/plan/v3
    await expect(
      generateImages({
        provider: arkCoding,
        model: 'doubao-seedream-5.5',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/\/api\/coding\/v3/)

    await expect(
      generateImages({
        provider: byteplusEu,
        model: 'dola-seedream-5-5-261028',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/eu-west|ap-southeast/)

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'volcengine',
          baseURL: 'https://ark.cn-beijing.volces.com/api/v3/images/edits',
          endpointMode: 'full',
        }),
        model: 'doubao-seedream-5-5-261028',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/\/images\/edits|PathNotFound/)

    await expect(
      generateImages({
        provider: arkCnPlan,
        model: 'doubao-seedream-5-5-261028',
        prompt: 'test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/无日期后缀|404 UnsupportedModel/)

    // 2) §7.3.1: Dual-generation exact pixel tables (v5-gen vs v4-lite)
    expect(computeSeedreamSize('16:9', '1k', 'v5-gen')).toBe('1424x800')
    expect(computeSeedreamSize('16:9', '1.5k', 'v5-gen')).toBe('2048x1152')
    expect(computeSeedreamSize('16:9', '2k', 'v5-gen')).toBe('2816x1584')
    expect(computeSeedreamSize('4:3', '2k', 'v5-gen')).toBe('2368x1776')
    expect(computeSeedreamSize('21:9', '1k', 'v5-gen')).toBe('1568x672')

    expect(computeSeedreamSize('16:9', '1k', 'v4-lite')).toBe('1280x720')
    expect(computeSeedreamSize('16:9', '2k', 'v4-lite')).toBe('2848x1600')
    expect(computeSeedreamSize('16:9', '3k', 'v4-lite')).toBe('4096x2304')
    expect(computeSeedreamSize('16:9', '4k', 'v4-lite')).toBe('5504x3040')
    expect(computeSeedreamSize('4:3', '2k', 'v4-lite')).toBe('2304x1728')
    expect(computeSeedreamSize('4:3', '4k', 'v4-lite')).toBe('4704x3520')
    expect(computeSeedreamSize('21:9', '1k', 'v4-lite')).toBe('1512x648')
    expect(computeSeedreamSize('21:9', '4k', 'v4-lite')).toBe('6240x2656')

    // 3) §7.3.1: Interactive coordinate tags clamp right/bottom edge to 999 (never 1000), no leading space
    expect(formatSeedreamPointTag(1000, 500, 1000, 1000)).toBe('<point>999 500</point>')
    expect(formatSeedreamPointTag(0, 1000, 800, 1000, 2)).toBe('图2<point>0 999</point>')
    expect(formatSeedreamBboxTag(100, 150, 1000, 1000, 1000, 1000, 1)).toBe(
      '图1<bbox>100 150 999 999</bbox>',
    )

    // 4) §7.3.1 & §7.3.5: Custom size bounds, lowercase Data URI MIME, safety_identifier <= 64, 5.0-pro/flash single RGBA PNG transparent
    const pngBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/PNG' })
    const jpgBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/JPG' })
    const svgBlob = new Blob(['<svg/>'], { type: 'image/svg+xml' })
    const calls: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), body: JSON.parse(String(init?.body || '{}')) })
        return new Response(
          JSON.stringify({
            model: 'doubao-seedream-5-5-261028',
            data: [{ url: 'https://tos.example/out.png', size: '2048x2048', output_format: 'png' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 5.5 accepts 3840x2160 (<= 8,294,400), rejects 4096x4096; enforces safety_identifier <= 64
    await generateImages({
      provider: arkCn,
      model: 'doubao-seedream-5-5-261028',
      prompt: '超清横幅',
      refImages: [{ blob: pngBlob, mime: 'image/PNG', width: 1024, height: 1024 }],
      params: {
        size: '3840×2160', // Unicode multiplication sign normalized to ASCII 'x'
        background: 'transparent',
        outputFormat: 'jpeg', // auto-corrected to 'png'
        safetyIdentifier: 'usr_9f86d081884c7d659a2feaa0c55ad015',
        streamOutput: true, // forbidden on 5.5 -> omitted
        sequentialMode: 'disabled', // forbidden on 5.5 -> omitted
        seed: 42, // forbidden on 5.5 -> omitted
      },
    })
    const body55 = calls.at(-1)!.body
    expect(body55.size).toBe('3840x2160')
    expect(body55.background).toBe('transparent')
    expect(body55.output_format).toBe('png')
    expect(body55.safety_identifier).toBe('usr_9f86d081884c7d659a2feaa0c55ad015')
    expect(String(body55.image)).toMatch(/^data:image\/png;base64,/)
    expect(body55.stream).toBeUndefined()
    expect(body55.sequential_image_generation).toBeUndefined()
    expect(body55.seed).toBeUndefined()
    expect(body55.n).toBeUndefined()

    // 5.5 rejects 4096x4096 (> 8,294,400) and safety_identifier > 64 chars
    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: '过大像素',
        refImages: [],
        params: { size: '4096x4096' },
      }),
    ).rejects.toThrow(/8,294,400/)

    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: '超长安全ID',
        refImages: [],
        params: { safetyIdentifier: 'u'.repeat(65) },
      }),
    ).rejects.toThrow(/64/)

    // 5.0-pro rejects > 4,624,220 px; 4.5 & 5.0-lite reject 1024x1024 (< 3,686,400)
    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-0-pro-260628',
        prompt: '超限像素',
        refImages: [],
        params: { size: '3840x2160' },
      }),
    ).rejects.toThrow(/4,624,220/)

    await expect(
      generateImages({
        provider: byteplusApac,
        model: 'seedream-5-0-260128',
        prompt: '过小像素',
        refImages: [],
        params: { size: '1024x1024' },
      }),
    ).rejects.toThrow(/3,686,400/)

    await expect(
      generateImages({
        provider: byteplusApac,
        model: 'seedream-4-5-251128',
        prompt: '过小像素',
        refImages: [],
        params: { size: '1024x1024' },
      }),
    ).rejects.toThrow(/3,686,400/)

    // Reference image validation: <15px edge, unsupported svg
    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: '小图',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 14, height: 14 }],
        params: {},
      }),
    ).rejects.toThrow(/15/)

    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: 'svg图',
        refImages: [{ blob: svgBlob, mime: 'image/svg+xml' }],
        params: {},
      }),
    ).rejects.toThrow(/svg/)

    // 5.0-pro / 5.0-flash background="transparent" requires single PNG ref (rejects T2I and JPEG; passes single PNG)
    const proSchema = getModelParamSchema(arkCn, 'doubao-seedream-5-0-pro-260628')
    const proBgCtrl = proSchema.controls.find((c) => c.key === 'background')
    expect(proBgCtrl?.kind === 'pills' && proBgCtrl.options.map((o) => o.value)).toEqual([
      '',
      'opaque',
      'transparent',
    ])
    expect(proSchema.controls.some((c) => c.key === 'safetyIdentifier')).toBe(true)

    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-0-pro-260628',
        prompt: '透明贴纸',
        refImages: [],
        params: { background: 'transparent' },
      }),
    ).rejects.toThrow(/PNG/)

    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-0-flash-260915',
        prompt: '透明贴纸',
        refImages: [{ blob: jpgBlob, mime: 'image/jpeg', width: 1024, height: 1024 }],
        params: { background: 'transparent' },
      }),
    ).rejects.toThrow(/PNG/)

    await generateImages({
      provider: arkCn,
      model: 'doubao-seedream-5-0-pro-260628',
      prompt: '精修透明图标',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1024, height: 1024 }],
      params: { background: 'transparent', outputFormat: 'jpeg' },
    })
    expect(calls.at(-1)!.body).toMatchObject({
      background: 'transparent',
      output_format: 'png',
    })

    // 5) §7.3.5: layer_decomposition rules (omits empty prompt, forbids background, presets-only size, 5.0 omits options, 5.5 emits options + 50 IPM warning)
    const sd55Schema = getModelParamSchema(arkCn, 'doubao-seedream-5-5-261028')
    const sanitizedDecomp = sanitizeModelParamsPatch(
      sd55Schema,
      { ...sd55Schema.defaults, background: 'transparent', size: '2048x2048' },
      { imageTask: 'LAYER_DECOMPOSITION' },
    )
    expect(sanitizedDecomp.background).toBe('')
    expect(sanitizedDecomp.size).toBe('')

    // Custom WxH rejected in decomposition
    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 1024, height: 1024 }],
        params: { imageTask: 'LAYER_DECOMPOSITION', size: '2048x2048' },
      }),
    ).rejects.toThrow(/auto.*1K.*1\.5K.*2K/)

    // Decomposition input < 512x512 rejected
    await expect(
      generateImages({
        provider: arkCn,
        model: 'doubao-seedream-5-5-261028',
        prompt: '',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 256, height: 256 }],
        params: { imageTask: 'LAYER_DECOMPOSITION' },
      }),
    ).rejects.toThrow(/262,144/)

    // 5.0-pro decomposition: empty prompt omitted, background stripped with warning, layer_decomposition_options NEVER sent
    const proDecompRes = await generateImages({
      provider: arkCn,
      model: 'doubao-seedream-5-0-pro-260628',
      prompt: '   ',
      refImages: [{ blob: jpgBlob, mime: 'image/JPG', width: 1024, height: 1024 }],
      params: {
        imageTask: 'LAYER_DECOMPOSITION',
        background: 'opaque',
        maxImages: 12,
        outputFormat: 'jpeg',
      },
    })
    const proDecompBody = calls.at(-1)!.body
    expect(proDecompBody.prompt).toBeUndefined()
    expect(proDecompBody.background).toBeUndefined()
    expect(proDecompBody.layer_decomposition).toBe(true)
    expect(proDecompBody.layer_decomposition_options).toBeUndefined()
    expect(proDecompBody.size).toBe('auto')
    expect(proDecompBody.output_format).toBe('jpeg')
    expect(String(proDecompBody.image)).toMatch(/^data:image\/jpeg;base64,/)
    expect(proDecompRes.warnings?.some((w) => /background/.test(w))).toBe(true)

    // 5.5 decomposition with maxImages=60 sends layer_decomposition_options + text_recognition and emits 50 IPM warning
    const sd55DecompRes = await generateImages({
      provider: arkCnPlan,
      model: 'doubao-seedream-5.5',
      prompt: '',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 1500, height: 1500 }],
      params: {
        imageTask: 'LAYER_DECOMPOSITION',
        maxImages: 60,
        textRecognition: true,
      },
    })
    expect(calls.at(-1)!.url).toBe('https://ark.cn-beijing.volces.com/api/plan/v3/images/generations')
    expect(calls.at(-1)!.body).toMatchObject({
      model: 'doubao-seedream-5.5',
      layer_decomposition: true,
      layer_decomposition_options: { max_images: 60, text_recognition: true },
      size: 'auto',
    })
    expect(calls.at(-1)!.body.prompt).toBeUndefined()
    expect(sd55DecompRes.warnings?.some((w) => /50 IPM/.test(w))).toBe(true)

    // 6) §7.4.1 & §7.4.2: Non-stream partial data[].error & SSE usage + multi partial_failed + InternalServiceError handling
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            model: 'doubao-seedream-4-0-260415',
            data: [
              { url: 'https://tos.example/ok1.png', size: '2048x2048' },
              {
                error: {
                  code: 'OutputImageSensitiveContentDetected',
                  message: 'Output image blocked',
                },
              },
            ],
            usage: { generated_images: 1, output_tokens: 16384, total_tokens: 16384 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const partialNonStream = await generateImages({
      provider: arkCn,
      model: 'doubao-seedream-4-0-260415',
      prompt: '生成一组2张插画',
      refImages: [],
      params: { sequentialMode: 'auto', maxImages: 2 },
    })
    expect(partialNonStream.images).toHaveLength(1)
    expect(partialNonStream.warnings?.some((w) => /OutputImageSensitiveContentDetected/.test(w))).toBe(true)

    // SSE stream preserves completed usage + all partial_failed frames and detects InternalServiceError
    const ssePayload = parseSseEventStreamPayload(
      [
        'event: image_generation.partial_succeeded',
        'data: {"type":"image_generation.partial_succeeded","model":"doubao-seedream-4-0-260415","created":1794000000,"image_index":0,"url":"https://tos.example/s0.png","size":"2048x2048"}',
        '',
        'event: image_generation.partial_failed',
        'data: {"type":"image_generation.partial_failed","model":"doubao-seedream-4-0-260415","created":1794000000,"image_index":1,"error":{"code":"OutputImageSensitiveContentDetected","message":"Filtered"}}',
        '',
        'event: image_generation.partial_failed',
        'data: {"type":"image_generation.partial_failed","model":"doubao-seedream-4-0-260415","created":1794000000,"image_index":2,"error":{"code":"InternalServiceError","message":"Backend fault"}}',
        '',
        'event: image_generation.completed',
        'data: {"type":"image_generation.completed","model":"doubao-seedream-4-0-260415","created":1794000000,"usage":{"generated_images":1,"output_tokens":16384,"total_tokens":16384}}',
        '',
        'data: [DONE]',
      ].join('\n'),
    ) as Record<string, unknown>
    expect(ssePayload.model).toBe('doubao-seedream-4-0-260415')
    expect(ssePayload.usage).toEqual({
      generated_images: 1,
      output_tokens: 16384,
      total_tokens: 16384,
    })
    const sseMeta = extractSeedreamMetadataSummary(ssePayload)!
    expect(sseMeta.partialErrors).toHaveLength(2)
    expect(sseMeta.partialErrors[1].isInternalServiceError).toBe(true)

    // 7) §7.4.3: Layer decomposition + rich-text OCR + inclusive +1px bbox & rotation center summary
    const decompSummary = extractSeedreamMetadataSummary({
      model: 'doubao-seedream-5-5-261028',
      created: 1794000000,
      safety_identifier: 'usr_hash_01',
      data: [
        {
          url: 'https://tos.example/layer1.png',
          size: '2248x468',
          output_format: 'png',
          background: 'transparent',
          z_index: 1,
          name: '标题文字',
          bounding_box: {
            absolute: [383, 120, 1655, 384],
            normalized: [187, 59, 808, 188],
          },
          text_recognition: {
            text: 'Seedream Title\nSubtitle Here',
            lines: [
              {
                bounding_box: { absolute: [383, 252, 1655, 384] },
                unrotated_bounding_box: { absolute: [385, 274, 1653, 362] },
                rotation_angle: -2.0,
                runs: [
                  { text: 'Subtitle ', style: { similar_font_family: 'Inter', font_size: 64.0 } },
                  { text: 'Here', style: { foreground_color: '#FFFFFF', shadow: true } },
                ],
              },
            ],
          },
        },
        {
          url: 'https://tos.example/base.png',
          size: '2048x2048',
          output_format: 'png',
          background: 'opaque',
          z_index: 0,
        },
      ],
      usage: {
        input_images: 1,
        generated_images: 2,
        output_tokens: 20493,
        total_tokens: 20493,
        tool_usage: { web_search: 2 },
      },
    })!
    expect(decompSummary.safetyIdentifier).toBe('usr_hash_01')
    expect(decompSummary.usage).toEqual({
      inputImages: 1,
      generatedImages: 2,
      outputTokens: 20493,
      totalTokens: 20493,
      webSearchCalls: 2,
    })
    expect(decompSummary.layers.map((l) => l.zIndex)).toEqual([0, 1])
    // Inclusive pixel span: 1655 - 383 + 1 = 1273, 384 - 120 + 1 = 265
    expect(decompSummary.layers[1].boundingBox?.inclusiveWidth).toBe(1273)
    expect(decompSummary.layers[1].boundingBox?.inclusiveHeight).toBe(265)
    expect(decompSummary.layers[1].textRecognition?.lines[0].text).toBe('Subtitle Here')
    expect(decompSummary.layers[1].textRecognition?.lines[0].rotationCenter).toEqual([1019, 318])

    // 8) §7.4.2: Volcengine Ark / BytePlus HTTP error code diagnostics
    const arkEndpoint = 'https://ark.cn-beijing.volces.com/api/v3/images/generations'
    const errorCases: Array<{
      status: number
      body: Record<string, unknown>
      match: RegExp
    }> = [
      {
        status: 400,
        body: { error: { code: 'InvalidSubscription', type: 'Forbidden', message: 'Plan inactive' } },
        match: /InvalidSubscription.*Agent Plan/,
      },
      {
        status: 400,
        body: { error: { code: 'InvalidImageURL.InvalidFormat', message: 'Uppercase PNG' } },
        match: /InvalidImageURL\.InvalidFormat.*小写/,
      },
      {
        status: 401,
        body: { error: { code: 'InvalidAccountStatus', type: 'Forbidden', message: 'Suspended' } },
        match: /HTTP 401.*InvalidAccountStatus/,
      },
      {
        status: 403,
        body: { error: { code: 'AccountOverdueError', message: 'Balance negative' } },
        match: /AccountOverdueError/,
      },
      {
        status: 404,
        body: { error: { code: 'UnsupportedModel', message: 'Not in plan' } },
        match: /UnsupportedModel.*\/api\/plan\/v3/,
      },
      {
        status: 404,
        body: { error: { code: 'PathNotFound', message: 'No /images/edits' } },
        match: /PathNotFound.*\/images\/edits/,
      },
      {
        status: 429,
        body: { error: { code: 'ModelAccountIpmRateLimitExceeded', message: 'IPM exceeded' } },
        match: /50 IPM/,
      },
      {
        status: 429,
        body: { error: { code: 'QuotaExceeded.AgentPlanQuotaExceeded', message: 'AFP used up' } },
        match: /AgentPlanQuotaExceeded/,
      },
      {
        status: 499,
        body: { error: { code: 'RequestCanceled', message: 'Client closed' } },
        match: /RequestCanceled.*300s/,
      },
      {
        status: 500,
        body: { error: { code: 'InternalServiceError', message: 'Internal fault' } },
        match: /InternalServiceError/,
      },
    ]
    for (const c of errorCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      )
      await expect(requestJson(arkEndpoint, { body: {} })).rejects.toThrow(c.match)
    }
  })

  it('aligns Chapter 08 xAI / Grok native protocol, US regional guard, image-generation-models, edits & Files/storage/upload_urls validation, deferred polling, Responses image tool, moderation, ticks metadata, and error diagnostics', async () => {
    const xaiGlobal = makeProvider({ baseURL: 'https://api.x.ai/v1' })
    const xaiUs = makeProvider({ baseURL: 'https://us.api.x.ai/v1' })
    const xaiResponses = makeProvider({ baseURL: 'https://api.x.ai/v1/responses' })

    // 1) §8.1 & §8.2: Host helpers, protocol resolution, /v1/image-generation-models, active catalog, ticks & ref tags
    expect(isXaiOfficialUrl(xaiGlobal.baseURL)).toBe(true)
    expect(isXaiUsRegionalUrl(xaiUs.baseURL)).toBe(true)
    expect(isXaiUrl(xaiUs.baseURL)).toBe(true)
    expect(resolveProtocol(xaiUs)).toBe('xai')
    expect(resolveProtocol(xaiResponses)).toBe('responses-image')
    expect(resolveModelsEndpoint(xaiGlobal)).toBe('https://api.x.ai/v1/image-generation-models')
    expect(resolveModelsEndpoint(xaiUs)).toBe('')
    expect(resolveModelsEndpoint(xaiResponses)).toBe('https://api.x.ai/v1/models')

    expect(CURATED_MODELS.xai).toEqual(['grok-imagine-image-2.0', 'grok-imagine-image'])
    const xaiTpl = PROVIDER_QUICK_TEMPLATES.find((t) => t.id === 'xai')
    expect(xaiTpl?.defaultModels).toEqual(['grok-imagine-image-2.0', 'grok-imagine-image'])

    const usProbe = await testProviderConnection(xaiUs)
    expect(usProbe.ok).toBe(false)
    expect(usProbe.message).toMatch(/us\.api\.x\.ai/)

    expect(convertXaiTicksToUsd(400_000_000)).toBeCloseTo(0.04, 8)
    expect(convertXaiTicksToUsd(200_000_000)).toBeCloseTo(0.02, 8)
    expect(formatXaiImageRefTag(0)).toBe('<IMAGE_0>')
    expect(formatXaiImageRefTag(4)).toBe('<IMAGE_4>')
    expect(formatXaiImageRefTag(9)).toBe('<IMAGE_4>')
    expect(formatXaiImageRefTag(-1)).toBe('<IMAGE_0>')

    // 2) §8.3.1 & §8.4: Isolated schemas (2.0 vs 1.0 vs Responses) & deferred/b64_json UI mutex
    const schema20 = getModelParamSchema(xaiGlobal, 'grok-imagine-image-2.0')
    expect(schema20.specId).toBe('xai:grok-imagine-image-2.0')
    expect(schema20.ratios).toHaveLength(16)
    expect(schema20.resolutions).toEqual(['1k', '1.5k', '2k'])
    expect(schema20.qualities.map((q) => q.value)).toEqual(['', 'auto', 'low', 'medium'])
    expect(schema20.controls.map((c) => c.key)).toEqual(['responseFormat', 'xaiDeferred', 'safetyIdentifier'])

    const schema10 = getModelParamSchema(xaiGlobal, 'grok-imagine-image')
    expect(schema10.specId).toBe('xai:grok-imagine-image')
    expect(schema10.ratios).toHaveLength(14)
    expect(schema10.resolutions).toEqual(['1k', '2k'])
    expect(schema10.qualities).toEqual([])
    expect(schema10.controls.map((c) => c.key)).toEqual(['responseFormat', 'xaiDeferred', 'safetyIdentifier'])

    expect(
      sanitizeModelParamsPatch(
        schema20,
        { ...schema20.defaults, responseFormat: 'b64_json' },
        { xaiDeferred: true },
      ),
    ).toMatchObject({ xaiDeferred: true, responseFormat: '' })
    expect(
      sanitizeModelParamsPatch(
        schema20,
        { ...schema20.defaults, xaiDeferred: true },
        { responseFormat: 'b64_json' },
      ),
    ).toMatchObject({ responseFormat: 'b64_json', xaiDeferred: false })

    // 3) Pre-flight blocks: us.api.x.ai, empty prompt, size/style/high quality/1.0 quality/deferred+b64/upload_urls/storage_options
    await expect(
      generateImages({
        provider: xaiUs,
        model: 'grok-imagine-image-2.0',
        prompt: 'cyberpunk cat',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/us\.api\.x\.ai/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: '   ',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/非空|non-empty/i)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { extraOptions: '{"size":"1024x1024"}' },
      }),
    ).rejects.toThrow(/size/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { extraOptions: '{"style":"vivid"}' },
      }),
    ).rejects.toThrow(/style/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { quality: 'high' },
      }),
    ).rejects.toThrow(/low.*medium.*auto/i)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image',
        prompt: 'cat',
        refImages: [],
        params: { extraOptions: '{"quality":"low"}' },
      }),
    ).rejects.toThrow(/grok-imagine-image-2\.0/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { xaiDeferred: true, responseFormat: 'b64_json' },
      }),
    ).rejects.toThrow(/deferred.*url/i)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { n: 2, extraOptions: '{"output":{"upload_urls":["https://s3.example.com/1.jpg"]}}' },
      }),
    ).rejects.toThrow(/upload_urls/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: { extraOptions: '{"storage_options":{"expires_after":7200}}' },
      }),
    ).rejects.toThrow(/filename/)

    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'cat',
        refImages: [],
        params: {
          extraOptions:
            '{"storage_options":{"filename":"a.jpg","expires_after":3600,"public_url":{"expires_after":7200}}}',
        },
      }),
    ).rejects.toThrow(/public_url\.expires_after/)

    // 4) §8.3.2: Reference image format / size / dimensions validation & file_id extra routing
    const gifBlob = new Blob([new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])], {
      type: 'image/gif',
    })
    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'edit gif',
        refImages: [{ blob: gifBlob, mime: 'image/gif' }],
        params: {},
      }),
    ).rejects.toThrow(/JPEG.*PNG.*WebP/i)

    const validPngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const tinyPngBlob = new Blob([validPngHead], { type: 'image/png' })
    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'too small',
        refImages: [{ blob: tinyPngBlob, mime: 'image/png', width: 16, height: 16 }],
        params: {},
      }),
    ).rejects.toThrow(/512px/)

    // 5) Wire behavior: user / safety_identifier mapping, permanent storage_options + timed public_url, file_id edits, retirement warnings, respect_moderation & storage warnings
    const calls: { url: string; method: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        calls.push({ url, method, body: init?.body })
        if (url.endsWith('/images/edits') && String(init?.body || '').includes('file_123')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  url: 'https://imgen.x.ai/out1.jpg',
                  mime_type: 'image/jpeg',
                  file_output: {
                    file_id: 'file_out_1',
                    filename: 'cat.jpg',
                    public_url: null,
                    public_url_error: 'limit_exceeded: max 1000 active public URLs',
                  },
                  storage_error: null,
                },
                {
                  url: null,
                  b64_json: null,
                  respect_moderation: false,
                },
              ],
              usage: {
                cost_in_usd_ticks: 900_000_000,
                input_tokens: 20,
                output_tokens: 512,
                total_tokens: 532,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (String(init?.body || '').includes('block_all')) {
          return new Response(
            JSON.stringify({
              data: [{ url: null, b64_json: null, respect_moderation: false }],
              usage: { cost_in_usd_ticks: 400_000_000 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            data: [{ b64_json: '/9j/4AAQSkZJRg==', mime_type: 'image/jpeg' }],
            usage: { cost_in_usd_ticks: 400_000_000 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // Extra-only file_id routes to /v1/images/edits + allows permanent storage_options (expires_after: null) with timed public_url + partial moderation + public_url_error warnings
    const fileEditRes = await generateImages({
      provider: xaiGlobal,
      model: 'grok-imagine-image-quality-20260403',
      prompt: 'Place <IMAGE_0> in Tokyo',
      refImages: [],
      params: {
        n: 2,
        safetyIdentifier: 'end-user-42',
        extraOptions: JSON.stringify({
          images: [{ file_id: 'file_123' }],
          storage_options: {
            filename: 'cat.jpg',
            expires_after: null,
            public_url: { expires_after: 7200 },
          },
        }),
      },
    })
    expect(calls.at(-1)!.url).toBe('https://api.x.ai/v1/images/edits')
    const fileEditBody = JSON.parse(String(calls.at(-1)!.body))
    expect(fileEditBody.user).toBe('end-user-42')
    expect(fileEditBody.images).toEqual([{ file_id: 'file_123' }])
    expect(fileEditRes.images).toEqual([{ kind: 'url', value: 'https://imgen.x.ai/out1.jpg' }])
    expect(fileEditRes.warnings?.some((w) => /2026-11-02/.test(w))).toBe(true)
    expect(fileEditRes.warnings?.some((w) => /respect_moderation/.test(w))).toBe(true)
    expect(fileEditRes.warnings?.some((w) => /public_url|CDN/.test(w))).toBe(true)

    const editSummary = extractXaiMetadataSummary(fileEditRes.raw)
    expect(editSummary.costInUsdTicks).toBe(900_000_000)
    expect(editSummary.costUsd).toBeCloseTo(0.09, 8)
    expect(editSummary.moderatedCount).toBe(1)
    expect(editSummary.files[0]).toMatchObject({
      fileId: 'file_out_1',
      filename: 'cat.jpg',
      publicUrlError: 'limit_exceeded: max 1000 active public URLs',
    })

    // All images blocked by post-generation respect_moderation: false throws ApiError
    await expect(
      generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'block_all test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/respect_moderation: false/)

    // safety_identifier in extra on /v1/images/* auto-migrates to user with warning
    const sidRes = await generateImages({
      provider: xaiGlobal,
      model: 'x-ai/grok-imagine-image-2.0',
      prompt: 'neon fox',
      refImages: [],
      params: { extraOptions: '{"safety_identifier":"u_99"}' },
    })
    const sidBody = JSON.parse(String(calls.at(-1)!.body))
    expect(sidBody.model).toBe('grok-imagine-image-2.0')
    expect(sidBody.user).toBe('u_99')
    expect(sidBody.safety_identifier).toBeUndefined()
    expect(sidRes.warnings?.some((w) => /safety_identifier/.test(w))).toBe(true)

    // 6) §8.5.2: Deferred async polling (202 pending -> 200 done with upload_urls, and failed error.code categories)
    let pollStep = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({ url, method: init?.method || 'POST', body: init?.body })
        if (url.endsWith('/images/generations')) {
          return new Response(JSON.stringify({ request_id: 'req-def-1' }), {
            status: 202,
            headers: { 'content-type': 'application/json' },
          })
        }
        pollStep += 1
        if (pollStep === 1) {
          return new Response(JSON.stringify({ request_id: 'req-def-1', status: 'pending' }), {
            status: 202,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            request_id: 'req-def-1',
            status: 'done',
            data: [{ url: 'https://bucket.example.com/put-0.jpg?sig=1', mime_type: 'image/jpeg' }],
            usage: { cost_in_usd_ticks: 600_000_000, total_tokens: 274 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    const defRes = await generateImages({
      provider: xaiGlobal,
      model: 'grok-imagine-image-2.0',
      prompt: 'orbital station',
      refImages: [],
      params: {
        xaiDeferred: true,
        extraOptions: '{"output":{"upload_urls":["https://bucket.example.com/put-0.jpg?sig=1"]}}',
      },
    })
    expect(defRes.images).toEqual([
      { kind: 'url', value: 'https://bucket.example.com/put-0.jpg?sig=1' },
    ])
    const defMeta = extractXaiMetadataSummary(defRes.raw)
    expect(defMeta.requestId).toBe('req-def-1')
    expect(defMeta.status).toBe('done')
    expect(defMeta.costUsd).toBeCloseTo(0.06, 8)

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/images/generations')) {
          return new Response(JSON.stringify({ request_id: 'req-fail-1' }), {
            status: 202,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            request_id: 'req-fail-1',
            status: 'failed',
            error: { code: 'permission_denied', message: 'ZDR requires upload_urls' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    let caughtDeferred: unknown = null
    try {
      await generateImages({
        provider: xaiGlobal,
        model: 'grok-imagine-image-2.0',
        prompt: 'fail deferred',
        refImages: [],
        params: { xaiDeferred: true },
      })
    } catch (e) {
      caughtDeferred = e
    }
    expect(caughtDeferred).toBeInstanceOf(ApiError)
    expect((caughtDeferred as ApiError).category).toBe('auth')
    expect((caughtDeferred as ApiError).message).toMatch(/permission_denied/)

    // 7) §8.3.3: xAI Responses API isolated spec (xai:responses-image)
    const xaiRespSpec = findIsolatedModelSpec(xaiResponses, 'grok-4.7').spec
    expect(xaiRespSpec?.id).toBe('xai:responses-image')
    const xaiRespSchema = getModelParamSchema(xaiResponses, 'grok-4.7')
    expect(xaiRespSchema.sizeMode).toBe('none')
    expect(xaiRespSchema.controls.map((c) => c.key)).toEqual([
      'responsesAction',
      'streamOutput',
      'safetyIdentifier',
    ])

    await expect(
      generateImages({
        provider: xaiResponses,
        model: 'grok-imagine-image-2.0',
        prompt: 'corgi surfing',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/grok-4\.7/)

    await expect(
      generateImages({
        provider: xaiResponses,
        model: 'grok-4.7',
        prompt: 'edit without image',
        refImages: [],
        params: { responsesAction: 'edit' },
      }),
    ).rejects.toThrow(/action="edit"/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), method: init?.method || 'POST', body: init?.body })
        return new Response(
          JSON.stringify({
            id: 'resp_xai_1',
            status: 'completed',
            output: [
              {
                type: 'image_generation_call',
                id: 'ig_d817cfd0_call-a1b4',
                status: 'completed',
                prompt: 'A corgi surfing a big wave, woodblock print style',
                result: '/9j/4AAQSkZJRgABAQAAAQABAAD',
              },
            ],
            usage: {
              cost_in_usd_ticks: 450_000_000,
              server_side_tool_usage_details: { image_generation_calls: 1 },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    const xaiRespResult = await generateImages({
      provider: xaiResponses,
      model: 'grok-4.7',
      prompt: 'Generate a corgi surfing in 9:16',
      refImages: [],
      params: { responsesAction: 'generate', safetyIdentifier: 'resp-user-1' },
    })
    const xaiRespBody = JSON.parse(String(calls.at(-1)!.body))
    expect(xaiRespBody).toEqual({
      model: 'grok-4.7',
      input: 'Generate a corgi surfing in 9:16',
      tools: [{ type: 'image_generation', action: 'generate' }],
      safety_identifier: 'resp-user-1',
    })
    expect(xaiRespResult.images).toEqual([
      { kind: 'dataUrl', value: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD' },
    ])
    expect(xaiRespResult.revisedPrompt).toBe('A corgi surfing a big wave, woodblock print style')
    const xaiRespMeta = extractXaiMetadataSummary(xaiRespResult.raw)
    expect(xaiRespMeta.usage?.imageGenerationCalls).toBe(1)
    expect(xaiRespMeta.toolCalls).toEqual([
      {
        id: 'ig_d817cfd0_call-a1b4',
        kind: 'generate',
        status: 'completed',
        prompt: 'A corgi surfing a big wave, woodblock print style',
      },
    ])

    // 8) §8.5.3: xAI flat { code, error } HTTP error diagnostics
    const xaiErrCases: Array<{
      url: string
      status: number
      body: Record<string, unknown>
      headers?: Record<string, string>
      category: string
      match: RegExp
    }> = [
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 400,
        body: { code: 'Client specified an invalid argument', error: 'Argument not supported: size' },
        category: 'configuration',
        match: /Argument not supported: size/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 400,
        body: { code: 'Client specified an invalid argument', error: 'Incorrect API key provided' },
        category: 'auth',
        match: /API Key/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 400,
        body: { code: 'Invalid argument', error: 'Blocked by content moderation policy' },
        category: 'api',
        match: /内容策略审核/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 401,
        body: { code: 'Unauthenticated', error: 'Invalid XAI_API_KEY' },
        category: 'auth',
        match: /Invalid XAI_API_KEY/,
      },
      {
        url: 'https://us.api.x.ai/v1/images/generations',
        status: 404,
        body: { code: 'Not found', error: 'Endpoint not available in region' },
        category: 'configuration',
        match: /us\.api\.x\.ai/,
      },
      {
        url: 'https://api.x.ai/v1/images/req-expired-99',
        status: 404,
        body: { code: 'Not found', error: 'Request expired' },
        category: 'api',
        match: /24 小时/,
      },
      {
        url: 'https://api.x.ai/v1/images/edits',
        status: 415,
        body: { code: 'Unsupported media type', error: 'Expected application/json' },
        category: 'configuration',
        match: /application\/json.*multipart\/form-data/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 422,
        body: { code: 'Unprocessable', error: 'Invalid field type' },
        category: 'configuration',
        match: /HTTP 422/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 429,
        body: { code: 'Too many requests', error: 'Rate limit exceeded' },
        headers: { 'retry-after': '12' },
        category: 'api',
        match: /12s.*6 RPS/,
      },
      {
        url: 'https://api.x.ai/v1/images/generations',
        status: 502,
        body: { code: 'Bad gateway', error: 'Upstream hiccup' },
        category: 'api',
        match: /xAI 服务端或网关瞬时故障.*502/,
      },
    ]

    for (const c of xaiErrCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'content-type': 'application/json', ...(c.headers || {}) },
          }),
        ),
      )
      let caught: unknown = null
      try {
        await requestJson(c.url, { body: {} })
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).category).toBe(c.category)
      expect((caught as ApiError).message).toMatch(c.match)
    }
  })

  it('aligns Chapter 09 Black Forest Labs / FLUX native endpoints, regional/lifecycle guards, strict schemas, FLUX Tools & LoRA finetuned specs, whitelist polling (429/503/Moderation), metadata, and error diagnostics', async () => {
    const bflGlobal = makeProvider({ protocol: 'bfl', baseURL: 'https://api.bfl.ai/v1', apiKey: 'bfl-key' })
    const bflEu = makeProvider({ protocol: 'bfl', baseURL: 'https://api.eu.bfl.ai/v1', apiKey: 'bfl-key' })
    const bflUs = makeProvider({ protocol: 'bfl', baseURL: 'https://api.us.bfl.ai/v1', apiKey: 'bfl-key' })
    const bflProxy = makeProvider({ protocol: 'bfl', baseURL: 'https://bfl-proxy.example.com/v1', apiKey: 'bfl-key' })

    // 1) §9.1 区域、历史弃用节点、不存在域名、交付域名与路径解析
    expect(isBflUrl('https://api.bfl.ai/v1')).toBe(true)
    expect(isBflUrl('https://api.bfl.ml/v1')).toBe(true)
    expect(isBflEuUrl('https://api.eu.bfl.ai/v1')).toBe(true)
    expect(isBflUsUrl('https://api.us.bfl.ai/v1')).toBe(true)
    expect(isBflNonExistentHostUrl('https://api.us2.bfl.ai/v1')).toBe(true)
    expect(isBflLegacyDirectHostUrl('https://api.us1.bfl.ai/v1')).toBe(true)
    expect(isBflLegacyDirectHostUrl('https://api.bfl.ml/v1')).toBe(true)
    expect(isBflDeliveryUrl('https://delivery.us1.bfl.ai/results/a.png')).toBe(true)
    expect(isBflDeliveryUrl('https://bfldeliveryprod.blob.core.windows.net/results/a.png')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://api.bfl.ml/v1')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://bfldeliveryprod.blob.core.windows.net/results/a.png')).toBe(true)
    expect(resolveProtocol(makeProvider({ baseURL: 'https://api.bfl.ml/v1' }))).toBe('bfl')
    expect(resolveImageEndpoint(bflGlobal, 'flux-tools/outpainting-v1', true)).toBe(
      'https://api.bfl.ai/v1/flux-tools/outpainting-v1',
    )
    expect(resolveImageEndpoint(bflGlobal, 'black-forest-labs/flux-3.1-image', false)).toBe(
      'https://api.bfl.ai/v1/flux-3.1-image',
    )
    expect(
      resolveImageEndpoint(
        makeProvider({ protocol: 'bfl', baseURL: 'https://api.bfl.ai/v1/flux-3.1-image' }),
        'flux-3.1-image',
        false,
      ),
    ).toBe('https://api.bfl.ai/v1/flux-3.1-image')

    // 2) §9.2 现役模型列表完整覆盖
    expect(CURATED_MODELS.bfl).toEqual(
      expect.arrayContaining([
        'flux-3.1-image',
        'flux-3-image',
        'flux-3-image-klein',
        'flux-2-klein-9b-preview',
        'flux-2-klein-9b-kv-bf16-finetuned',
        'flux-tools/outpainting-v1',
        'flux-tools/erase-v1',
        'flux-tools/deblur-v1',
        'flux-tools/vto-v2',
        'flux-tools/vto-v1',
        'flux-pro-1.0-fill',
        'flux-pro-1.0-expand',
      ]),
    )
    expect(CURATED_MODELS.bfl).not.toContain('flux-pro')
    expect(CURATED_MODELS.bfl).not.toContain('flux-pro-1.0-canny')
    expect(CURATED_MODELS.bfl).not.toContain('flux-pro-1.0-depth')

    // 3) §9.1 区域与生命周期前置拦截（含 testProviderConnection）
    const us2Conn = await testProviderConnection(
      makeProvider({ protocol: 'bfl', baseURL: 'https://api.us2.bfl.ai/v1' }),
    )
    expect(us2Conn.ok).toBe(false)
    expect(us2Conn.message).toMatch(/ENOTFOUND|不存在/)

    const euFlux31Conn = await testProviderConnection(
      makeProvider({
        protocol: 'bfl',
        baseURL: 'https://api.eu.bfl.ai/v1',
        models: ['flux-3.1-image'],
      }),
    )
    expect(euFlux31Conn.ok).toBe(false)
    expect(euFlux31Conn.message).toMatch(/EU\/EEA/)

    await expect(
      generateImages({
        provider: makeProvider({ protocol: 'bfl', baseURL: 'https://api.us2.bfl.ai/v1' }),
        model: 'flux-2-pro',
        prompt: 'hello',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/ENOTFOUND|不存在/)

    await expect(
      generateImages({
        provider: bflEu,
        model: 'flux-3.1-image',
        prompt: 'EU test',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/EU\/EEA/)

    await expect(
      generateImages({
        provider: bflUs,
        model: 'flux-pro-1.1-ultra-finetuned',
        prompt: 'ultra ft on US',
        refImages: [],
        params: { bflFinetuneId: 'my-lora' },
      }),
    ).rejects.toThrow(/api\.bfl\.ai/)

    for (const deadOrLocal of [
      'flux-pro',
      'flux-pro-1.0-canny',
      'flux-pro-1.0-depth',
      'flux-pro-finetuned',
      'flux-2-dev',
      'flux-2-klein-base-4b',
      'flux-kontext-dev',
    ]) {
      await expect(
        generateImages({
          provider: bflGlobal,
          model: deadOrLocal,
          prompt: 'test',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(/2025-10-31|公共托管 API/)
    }

    // 4) §9.3.1–§9.3.3 严格 Schema 校验（additionalProperties: false + bounding_boxes + 尺寸 + Klein 无 match_input）
    const sent: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'GET'
        const hdrs: Record<string, string> = {}
        if (init?.headers && typeof init.headers === 'object') {
          for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
            hdrs[k.toLowerCase()] = String(v)
          }
        }
        const parsedBody =
          typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
        sent.push({ url, method, headers: hdrs, body: parsedBody })
        return new Response(
          JSON.stringify({
            id: 'bfl-sync-1',
            status: 'Ready',
            result: { sample: 'https://delivery.us.bfl.ai/out.png?se=2026-12-15T12%3A00%3A00Z' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' })
    const ref1024 = { blob: pngBlob, mime: 'image/png', width: 1024, height: 1024 }

    // 4a) FLUX 3.1：支持非 16 倍数精确尺寸 + 0.0–1.0 bounding_boxes + accept header
    const f31Ok = await generateImages({
      provider: bflGlobal,
      model: 'flux-3.1-image',
      prompt: 'Replace headline <title_1> in <ref_image_0>',
      refImages: [ref1024],
      params: {
        size: '1001x701',
        bflMode: 'quality',
        bflGrounding: 'force',
        bboxList: JSON.stringify([
          { id: 'title_1', from: 'target', tgt_bbox: [0.06, 0.08, 0.2, 0.92], desc: 'Headline' },
          {
            id: 'vase_1',
            from: 'ref_image_0',
            src_bbox: [0.3, 0.2, 0.7, 0.5],
            tgt_bbox: null,
            desc: 'Remove vase',
          },
        ]),
      },
    })
    expect(f31Ok.images).toHaveLength(1)
    expect(sent.at(-1)!.headers['x-key']).toBe('bfl-key')
    expect(sent.at(-1)!.headers['accept']).toBe('application/json')
    expect(sent.at(-1)!.body).toMatchObject({
      width: 1001,
      height: 701,
      mode: 'quality',
      grounding: 'force',
    })
    expect((sent.at(-1)!.body!.bounding_boxes as unknown[]).length).toBe(2)

    // FLUX 3.1 禁止 from="target" 同传 src_bbox、禁止 0-1000 坐标、禁止 extra seed、禁止 webp
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3.1-image',
        prompt: 'bad target bbox',
        refImages: [ref1024],
        params: {
          bboxList: JSON.stringify([
            { id: 'bad_1', from: 'target', src_bbox: [0.1, 0.1, 0.2, 0.2], tgt_bbox: [0.2, 0.2, 0.4, 0.4] },
          ]),
        },
      }),
    ).rejects.toThrow(/src_bbox.*422/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3.1-image',
        prompt: 'wrong grid',
        refImages: [],
        params: {
          bboxList: JSON.stringify([{ id: 'obj_1', bbox: [100, 200, 500, 800] }]),
        },
      }),
    ).rejects.toThrow(/0\.0–1\.0/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3.1-image',
        prompt: 'unknown seed',
        refImages: [],
        params: { extraOptions: '{"seed": 42}' },
      }),
    ).rejects.toThrow(/additionalProperties: false/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3.1-image',
        prompt: 'too small',
        refImages: [],
        params: { size: '160x160' },
      }),
    ).rejects.toThrow(/177/)

    // 4b) FLUX 3 Image：禁 webhook_url/output_format、带参考图自定义尺寸 >4MP 拦错、小图 <256 拦错、>4MP 降采样 warning
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3-image',
        prompt: 'no webhook',
        refImages: [],
        params: { extraOptions: '{"webhook_url": "https://hook.example.com/bfl"}' },
      }),
    ).rejects.toThrow(/webhook_url/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3-image',
        prompt: 'edit > 4MP',
        refImages: [ref1024],
        params: { size: '3000x3000' },
      }),
    ).rejects.toThrow(/4MP/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3-image',
        prompt: 'tiny ref',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 128, height: 128 }],
        params: {},
      }),
    ).rejects.toThrow(/256/)

    const f3WarnRes = await generateImages({
      provider: bflGlobal,
      model: 'flux-3-image',
      prompt: 'big ref downsample',
      refImages: [{ blob: pngBlob, mime: 'image/png', width: 3000, height: 2000 }],
      params: { resolution: '1k' },
    })
    expect(f3WarnRes.requestedFormat).toBe('png')
    expect(f3WarnRes.warnings?.some((w) => /降采样至 4MP/.test(w))).toBe(true)

    // 4c) FLUX 3 Image Klein：禁 grounding / version / match_input，支持 uint32 seed + steps 1-16 + 默认 auto 省略 resolution
    const f3kSchema = getModelParamSchema(bflGlobal, 'flux-3-image-klein')
    expect(f3kSchema.defaults.resolution).toBe('auto')
    await generateImages({
      provider: bflGlobal,
      model: 'flux-3-image-klein',
      prompt: 'klein edit',
      refImages: [ref1024],
      params: { resolution: 'auto', seed: 4_294_967_295, steps: 12, outputFormat: 'jpeg' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      seed: 4_294_967_295,
      steps: 12,
      output_format: 'jpeg',
    })
    expect(sent.at(-1)!.body!.resolution).toBeUndefined()

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3-image-klein',
        prompt: 'bad match_input',
        refImages: [ref1024],
        params: { extraOptions: '{"resolution": "match_input"}' },
      }),
    ).rejects.toThrow(/match_input/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-3-image-klein',
        prompt: 'bad grounding',
        refImages: [],
        params: { extraOptions: '{"grounding": true}' },
      }),
    ).rejects.toThrow(/additionalProperties: false/)

    // 5) §9.3.4–§9.3.6 FLUX.2 哨兵值 width=0 拦截、MCP 参数混用提示、Flex prompt_upsampling 与 Klein LoRA -finetuned
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-2-pro',
        prompt: 'zero sentinel',
        refImages: [],
        params: { extraOptions: '{"width": 0, "height": 0}' },
      }),
    ).rejects.toThrow(/严禁传 0/)

    const f2McpWarn = await generateImages({
      provider: bflGlobal,
      model: 'flux-2-pro-preview',
      prompt: 'mcp mix warning',
      refImages: [],
      params: { extraOptions: '{"aspect_ratio": "16:9"}' },
    })
    expect(f2McpWarn.warnings?.some((w) => /MCP/.test(w))).toBe(true)

    await generateImages({
      provider: bflGlobal,
      model: 'flux-2-flex',
      prompt: 'flex test',
      refImages: [],
      params: { promptExtend: false, steps: 35, guidanceScale: 7.5, ratio: '16:9', resolution: '1k' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      prompt_upsampling: false,
      steps: 35,
      guidance: 7.5,
    })
    expect(sent.at(-1)!.body!.disable_pup).toBeUndefined()

    // 6 个 FLUX.2 Klein LoRA -finetuned 端点全部独立建档并校验 finetune_id
    for (const ftModel of [
      'flux-2-klein-4b-finetuned',
      'flux-2-klein-9b-finetuned',
      'flux-2-klein-9b-kv-finetuned',
      'flux-2-klein-9b-kv-bf16-finetuned',
      'flux-2-klein-base-4b-finetuned',
      'flux-2-klein-base-9b-finetuned',
    ]) {
      expect(getModelParamSchema(bflGlobal, ftModel).specId).toBe('bfl:flux-2-klein-finetuned')
    }
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-2-klein-9b-kv-bf16-finetuned',
        prompt: 'TOK portrait',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/finetune_id/)

    await generateImages({
      provider: bflGlobal,
      model: 'flux-2-klein-9b-kv-bf16-finetuned',
      prompt: 'TOK portrait',
      refImages: [],
      params: { bflFinetuneId: 'org-123/my-lora', bflFinetuneStrength: 0.85, ratio: '1:1' },
    })
    expect(sent.at(-1)!.url).toBe('https://api.bfl.ai/v1/flux-2-klein-9b-kv-bf16-finetuned')
    expect(sent.at(-1)!.body).toMatchObject({
      finetune_id: 'org-123/my-lora',
      finetune_strength: 0.85,
    })

    // 6) §9.3.8 & §9.3.9 FLUX.1 / 1.1 纯 Base64 强约束 + Fill / Expand + Ultra Finetuned
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-pro-1.1',
        prompt: 'url rejected',
        refImages: [],
        params: { extraOptions: '{"image_prompt": "https://example.com/a.png"}' },
      }),
    ).rejects.toThrow(/纯 Base64/)

    await generateImages({
      provider: bflGlobal,
      model: 'flux-pro-1.1-ultra-finetuned',
      prompt: 'TOK landscape',
      refImages: [],
      params: {
        bflFinetuneId: 'my-ultra-lora',
        bflFinetuneStrength: 1.2,
        raw: true,
        extraOptions: '{"image_prompt": "data:image/png;base64,iVBORw0K\\n"}',
      },
    })
    expect(sent.at(-1)!.body!.raw).toBeUndefined()
    expect(sent.at(-1)!.body!.image_prompt).toBe('iVBORw0K')
    expect(sent.at(-1)!.body!.finetune_id).toBe('my-ultra-lora')

    expect(supportsPromptlessTask('flux-pro-1.0-fill', {})).toBe(true)
    expect(supportsPromptlessTask('flux-pro-1.0-expand', {})).toBe(true)
    await generateImages({
      provider: bflGlobal,
      model: 'flux-pro-1.0-fill',
      prompt: '',
      refImages: [ref1024, ref1024],
      params: { steps: 30, guidanceScale: 60 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      steps: 30,
      guidance: 60,
    })
    expect(typeof sent.at(-1)!.body!.image).toBe('string')
    expect(typeof sent.at(-1)!.body!.mask).toBe('string')

    await generateImages({
      provider: bflGlobal,
      model: 'flux-pro-1.0-expand',
      prompt: '',
      refImages: [ref1024],
      params: { bflExpandPadding: '0,256,128,256', steps: 40, guidanceScale: 55 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      top: 0,
      right: 256,
      bottom: 128,
      left: 256,
      steps: 40,
      guidance: 55,
    })

    // 7) §9.3.10 FLUX Tools（Outpainting / Erase / Deblur / VTO v2 & v1）
    for (const toolModel of [
      'flux-tools/outpainting-v1',
      'flux-tools/erase-v1',
      'flux-tools/deblur-v1',
      'flux-tools/vto-v2',
      'flux-tools/vto-v1',
    ]) {
      expect(supportsPromptlessTask(toolModel, {})).toBe(true)
    }

    await generateImages({
      provider: bflGlobal,
      model: 'flux-tools/outpainting-v1',
      prompt: '',
      refImages: [ref1024],
      params: {
        size: '1920x1080',
        bflMode: 'fast',
        bflOutpaintOffset: '-64,32',
        bflAutoCrop: true,
        promptExtend: false,
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      width: 1920,
      height: 1080,
      mode: 'fast',
      reference_offset_x: -64,
      reference_offset_y: 32,
      auto_crop: true,
      disable_pup: true,
    })
    expect(sent.at(-1)!.body!.prompt).toBeUndefined()

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-tools/outpainting-v1',
        prompt: '',
        refImages: [],
        params: {
          size: '1280x720',
          bflMode: 'fast',
          extraOptions: '{"input_image": "https://example.com/pic.jpg"}',
        },
      }),
    ).rejects.toThrow(/纯 Base64/)

    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-tools/outpainting-v1',
        prompt: '',
        refImages: [ref1024],
        params: { size: '1280x720', extraOptions: '{"webhook_url": "https://hook.example.com/bfl"}' },
      }),
    ).rejects.toThrow(/webhook_url/)

    await generateImages({
      provider: bflGlobal,
      model: 'flux-tools/erase-v1',
      prompt: 'ignored',
      refImages: [ref1024, ref1024],
      params: { bflDilatePixels: 18, seed: 7 },
    })
    expect(sent.at(-1)!.body!.prompt).toBeUndefined()
    expect(sent.at(-1)!.body).toMatchObject({ dilate_pixels: 18, seed: 7 })

    await generateImages({
      provider: bflGlobal,
      model: 'flux-tools/deblur-v1',
      prompt: 'ignored',
      refImages: [ref1024],
      params: { seed: 9 },
    })
    expect(sent.at(-1)!.body!.prompt).toBeUndefined()
    expect(typeof sent.at(-1)!.body!.image).toBe('string')

    const vtoWarnRes = await generateImages({
      provider: bflGlobal,
      model: 'flux-tools/vto-v2',
      prompt: '',
      refImages: [
        { blob: pngBlob, mime: 'image/png', width: 3000, height: 2000 },
        ref1024,
        ref1024,
      ],
      params: {},
    })
    expect(sent.at(-1)!.body!.prompt).toContain('The person of image 1')
    expect(typeof sent.at(-1)!.body!.person).toBe('string')
    expect(typeof sent.at(-1)!.body!.garment).toBe('string')
    expect(vtoWarnRes.warnings?.some((w) => /~1MP/.test(w))).toBe(true)
    expect(vtoWarnRes.warnings?.some((w) => /拼合到同一张/.test(w))).toBe(true)

    // 8) §9.4.1 Webhook 受理回执 + 非 HTTPS 拦截
    await expect(
      generateImages({
        provider: bflGlobal,
        model: 'flux-2-pro',
        prompt: 'http webhook blocked',
        refImages: [],
        params: { extraOptions: '{"webhook_url": "http://insecure.example.com/hook"}' },
      }),
    ).rejects.toThrow(/HTTPS/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id: 'wh-task-1',
            status: 'processing',
            webhook_url: 'https://hook.example.com/bfl',
            cost: 3.0,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const whRes = await generateImages({
      provider: bflGlobal,
      model: 'flux-2-pro',
      prompt: 'webhook accepted',
      refImages: [],
      params: { extraOptions: '{"webhook_url": "https://hook.example.com/bfl"}' },
    })
    expect(whRes.warnings?.some((w) => /Webhook 回调模式受理任务.*wh-task-1/.test(w))).toBe(true)

    // 9) §9.4.2–§9.4.4 白名单轮询（Pending -> Reasoning -> Generating -> 429 原地退避重试同 URL 绝不重发 POST -> Ready）
    let postCount = 0
    let pollStep = 0
    const polledUrls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input)
        if ((init?.method || 'GET') === 'POST') {
          postCount += 1
          return new Response(
            JSON.stringify({
              id: 'task-whitelist-1',
              polling_url: 'https://api.us.bfl.ai/v1/get_result?id=task-whitelist-1',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        polledUrls.push(u)
        pollStep += 1
        if (pollStep === 1) {
          return new Response(JSON.stringify({ id: 'task-whitelist-1', status: 'Pending' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (pollStep === 2) {
          return new Response(JSON.stringify({ id: 'task-whitelist-1', status: 'Reasoning' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (pollStep === 3) {
          return new Response('rate limited', {
            status: 429,
            headers: { 'retry-after': '1' },
          })
        }
        if (pollStep === 4) {
          return new Response(JSON.stringify({ id: 'task-whitelist-1', status: 'Generating' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            id: 'task-whitelist-1',
            status: 'Ready',
            cost: 6.0,
            result: {
              sample:
                'https://bfldeliveryprod.blob.core.windows.net/results/ok.png?se=2026-12-15T15%3A30%3A00Z',
              upsampled_prompt: 'Expanded architectural concrete pavilion',
              seed: 88,
              duration: 4.5,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    vi.useFakeTimers()
    const pollPromise = generateImages({
      provider: bflProxy,
      model: 'flux-3.1-image',
      prompt: 'architectural pavilion',
      refImages: [],
      params: { resolution: '2k' },
    })
    await vi.advanceTimersByTimeAsync(10000)
    const pollRes = await pollPromise
    vi.useRealTimers()

    expect(postCount).toBe(1)
    expect(polledUrls).toHaveLength(5)
    expect(polledUrls.every((u) => u === 'https://bfl-proxy.example.com/v1/get_result?id=task-whitelist-1')).toBe(true)
    expect(pollRes.revisedPrompt).toBe('Expanded architectural concrete pavilion')
    expect(pollRes.images).toHaveLength(1)

    // 10) §9.4.2 & §9.4.4 FLUX 3/3.1 轮询 HTTP 503 携带 JSON status: "Error" 与 Request Moderated 立即终止
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method || 'GET') === 'POST') {
          return new Response(
            JSON.stringify({
              id: 'task-503-err',
              polling_url: 'https://api.us.bfl.ai/v1/get_result?id=task-503-err',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            id: 'task-503-err',
            status: 'Error',
            details: { reasons: ['Internal rendering failure'] },
          }),
          { status: 503, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    vi.useFakeTimers()
    const err503Promise = generateImages({
      provider: bflGlobal,
      model: 'flux-3.1-image',
      prompt: 'trigger 503 error json',
      refImages: [],
      params: {},
    }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(2000)
    const err503 = await err503Promise
    vi.useRealTimers()
    expect(err503).toBeInstanceOf(ApiError)
    expect((err503 as ApiError).message).toMatch(/Error.*Internal rendering failure/)

    // Request Moderated 返回 Moderation Reasons 与不扣费说明
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method || 'GET') === 'POST') {
          return new Response(
            JSON.stringify({
              id: 'task-mod-1',
              polling_url: 'https://api.us.bfl.ai/v1/get_result?id=task-mod-1',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            id: 'task-mod-1',
            status: 'Request Moderated',
            result: null,
            details: { 'Moderation Reasons': ['Violence', 'Self Harm'] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    vi.useFakeTimers()
    const modPromise = generateImages({
      provider: bflGlobal,
      model: 'flux-3.1-image',
      prompt: 'moderated input',
      refImages: [],
      params: {},
    }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(2000)
    const modErr = await modPromise
    vi.useRealTimers()
    expect(modErr).toBeInstanceOf(ApiError)
    expect((modErr as ApiError).message).toMatch(/Request Moderated.*Violence, Self Harm.*不扣费/)

    // 11) §9.1 / §9.3.2 / §9.4.2 实用导出函数（元数据、se= 过期解析、FLUX 3 内嵌 0-1000 边界框）
    expect(
      parseBflSampleExpiry(
        'https://bfldeliveryprod.blob.core.windows.net/results/x.png?se=2026-12-15T15%3A30%3A00Z&sp=r',
      ),
    ).toBe('2026-12-15T15:30:00.000Z')
    const meta = extractBflMetadataSummary(pollRes.raw)
    expect(meta).toMatchObject({
      id: 'task-whitelist-1',
      status: 'Ready',
      costCredits: 6,
      costUsd: 0.06,
      seed: 88,
      durationSec: 4.5,
      upsampledPrompt: 'Expanded architectural concrete pavilion',
      sampleExpiresAt: '2026-12-15T15:30:00.000Z',
    })
    const inlineBboxPrompt = formatFlux3InlineBboxPrompt(
      'In <ref_image_0>, add bird <bird_1>.',
      [{ id: 'bird_1', from: null, src_bbox: null, tgt_bbox: [450, 500, 480, 530], desc: 'Golden bird.' }],
    )
    expect(inlineBboxPrompt).toBe(
      'In <ref_image_0>, add bird <bird_1>. [{"id":"bird_1","from":null,"src_bbox":null,"tgt_bbox":[450,500,480,530],"desc":"Golden bird."}]',
    )

    // 12) §9.4.4 & §9.4.5 BFL HTTP 状态码与交付域下载错误诊断
    const bflErrCases: {
      url: string
      status: number
      body: unknown
      headers?: Record<string, string>
      category: string
      match: RegExp
    }[] = [
      {
        url: 'https://api.bfl.ai/v1/flux-3.1-image',
        status: 401,
        body: { detail: 'Invalid x-key' },
        category: 'auth',
        match: /x-key.*Invalid x-key/,
      },
      {
        url: 'https://api.bfl.ai/v1/flux-3.1-image',
        status: 402,
        body: { detail: 'Insufficient credits' },
        category: 'api',
        match: /credits.*0\.01 USD/,
      },
      {
        url: 'https://api.bfl.ai/v1/flux-3.1-image',
        status: 422,
        body: {
          detail: [{ loc: ['body', 'safety_tolerance'], msg: 'Input should be <= 4' }],
        },
        category: 'configuration',
        match: /body\.safety_tolerance: Input should be <= 4/,
      },
      {
        url: 'https://api.bfl.ai/v1/flux-kontext-max',
        status: 429,
        body: { detail: 'Too many active tasks' },
        headers: { 'retry-after': '5', 'x-ratelimit-limit': '6', 'x-ratelimit-remaining': '0' },
        category: 'api',
        match: /limit=6, remaining=0.*5s.*flux-kontext-max/,
      },
    ]
    for (const c of bflErrCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'content-type': 'application/json', ...(c.headers || {}) },
          }),
        ),
      )
      let caught: unknown = null
      try {
        await requestJson(c.url, { headers: { 'x-key': 'bfl-key' }, body: {} })
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).category).toBe(c.category)
      expect((caught as ApiError).message).toMatch(c.match)
    }

    // BFL Azure Blob SAS 403 诊断
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('AuthenticationFailed', { status: 403 })),
    )
    await expect(
      toBlob({
        kind: 'url',
        value: 'https://bfldeliveryprod.blob.core.windows.net/results/expired.png?se=2026-12-14T00%3A00%3A00Z',
      }),
    ).rejects.toThrow(/se=.*Azure Blob SAS/)
  })

  it('aligns Chapter 10 fal.ai native protocol: hosts/subpath/catalog/CORS, lifecycle & WebSocket guards, queue failover & CDN v3 upload, platform headers/query, 2026 multi-namespace schemas, non-standard outputs & 13 error_type diagnostics', async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([pngBytes], { type: 'image/png' })
    const falProvider = makeProvider({ protocol: 'fal', baseURL: 'https://fal.run', apiKey: 'fal-secret-key' })
    const falBackupProvider = makeProvider({ baseURL: 'https://falrun.com', apiKey: 'fal-secret-key' })

    // 1) §10.1.1 – §10.1.3 & §10.1.8：域名识别、容灾备用域名、CORS 标记、Key 鉴权、Subpath 剥离与 Platform API v1 目录
    expect(isFalUrl('https://fal.run/google/nano-banana-3')).toBe(true)
    expect(isFalUrl('https://queue.falrun.com/openai/gpt-image-2.6/sunburst/text-to-image')).toBe(true)
    expect(isFalUrl('https://rest.fal.ai/storage/upload/initiate')).toBe(true)
    expect(isFalUrl('https://api.fal.ai/v1/models')).toBe(true)
    expect(isFalQueueUrl('https://queue.fal.run/x')).toBe(true)
    expect(isFalQueueUrl('https://queue.falrun.com/x')).toBe(true)
    expect(isFalBackupHostUrl('https://falrun.com/x')).toBe(true)
    expect(isFalBackupHostUrl('https://queue.falrun.com/x')).toBe(true)
    expect(isFalMediaUrl('https://v3b.fal.media/files/b/demo/out.png')).toBe(true)
    expect(isFalMediaUrl('https://v3.fal.media/files/b/demo/out.png')).toBe(true)
    expect(resolveProtocol(makeProvider({ baseURL: 'https://falrun.com' }))).toBe('fal')
    expect(resolveProtocol(makeProvider({ baseURL: 'https://queue.falrun.com' }))).toBe('fal')
    expect(buildAuthHeaders(falBackupProvider)).toEqual({ Authorization: 'Key fal-secret-key' })
    expect(PROTOCOLS.find((p) => p.id === 'fal')?.corsStatus).toBe('direct')
    expect(PROVIDER_QUICK_TEMPLATES.find((t) => t.id === 'fal')?.defaultModels[0]).toBe(
      'google/nano-banana-3',
    )

    // §10.1.3 Subpath 剥离规则（前两段 {owner}/{app}）
    expect(getFalBaseEndpointId('fal-ai/flux/dev')).toBe('fal-ai/flux')
    expect(getFalBaseEndpointId('fal-ai/bytedance/seedream/v5/lite/text-to-image')).toBe('fal-ai/bytedance')
    expect(getFalBaseEndpointId('blackforestlabs/flux-3.1/fast/text-to-image')).toBe('blackforestlabs/flux-3.1')
    expect(getFalBaseEndpointId('openai/gpt-image-2.6/sunburst/edit')).toBe('openai/gpt-image-2.6')
    expect(getFalBaseEndpointId('google/nano-banana-3/svg-layering')).toBe('google/nano-banana-3')
    expect(getFalBaseEndpointId('bytedance/seedream/v5.5/layerize')).toBe('bytedance/seedream')
    expect(getFalBaseEndpointId('recraft/v4/style/pro/text-to-vector')).toBe('recraft/v4')
    expect(getFalBaseEndpointId('luma/agent/uni-1/v1/max/edit')).toBe('luma/agent')

    // §10.1.3 容灾域名主机名改写
    expect(
      rewriteFalQueueUrlHost(
        'https://queue.fal.run/fal-ai/flux-pro/requests/req-9/status',
        'https://queue.falrun.com/fal-ai/flux-pro/v1.1',
      ),
    ).toBe('https://queue.falrun.com/fal-ai/flux-pro/requests/req-9/status')

    // §10.1.8 Platform API v1 模型目录发现（api.fal.ai/v1/models 支持 CORS，解析 endpoint_id + metadata.display_name）
    expect(resolveModelsEndpoint(falProvider)).toBe(
      'https://api.fal.ai/v1/models?category=text-to-image&status=active',
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            models: [
              { endpoint_id: 'google/nano-banana-3', metadata: { display_name: 'Nano Banana 3' } },
              { endpoint_id: 'blackforestlabs/flux-3.1/text-to-image', metadata: { display_name: 'FLUX 3.1' } },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const falCatalog = await fetchProviderModels(falProvider)
    expect(falCatalog.source).toBe('remote')
    expect(falCatalog.models).toEqual([
      { id: 'google/nano-banana-3', name: 'Nano Banana 3' },
      { id: 'blackforestlabs/flux-3.1/text-to-image', name: 'FLUX 3.1' },
    ])

    // 2) §10.1.2 (3) & §10.2：纯 WebSocket 实时端点硬拦与全量下架 404 端点拦截
    expect(isFalRealtimeOnlyModel('fal-ai/flux-2/klein/realtime')).toBe(true)
    expect(isFalRealtimeOnlyModel('krea/v3/realtime')).toBe(true)
    const wsProbe = await testProviderConnection(
      makeProvider({
        protocol: 'fal',
        baseURL: 'https://fal.run',
        models: ['fal-ai/flux-2/klein/realtime'],
      }),
    )
    expect(wsProbe.ok).toBe(false)
    expect(wsProbe.message).toMatch(/WebSocket/)

    const removedEndpoints = [
      'fal-ai/flux-2/klein/realtime',
      'krea/v3/realtime',
      'fal-ai/imagen4/preview',
      'fal-ai/gpt-image-1/text-to-image',
      'fal-ai/gpt-image-2',
      'fal-ai/reve/text-to-image',
      'fal-ai/hidream-i1-dev',
      'fal-ai/stable-diffusion-v35-medium',
      'fal-ai/bria/text-to-image/3.2',
      'microsoft/mai-image-2.5/text-to-image',
    ]
    for (const removed of removedEndpoints) {
      await expect(
        generateImages({
          provider: falProvider,
          model: removed,
          prompt: 'test',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(/WebSocket|404|下架|退役|移除/)
    }

    // 3) §10.2 & §10.3 #2：2026 多命名空间编辑路由映射与无提示词工具识别
    expect(resolveFalEditModelPath('blackforestlabs/flux-3.1/fast/text-to-image').path).toBe(
      'blackforestlabs/flux-3.1/fast/edit-image',
    )
    expect(resolveFalEditModelPath('blackforestlabs/flux-3/klein/text-to-image/lora').path).toBe(
      'blackforestlabs/flux-3/klein/edit-image/lora',
    )
    expect(resolveFalEditModelPath('fal-ai/flux-pro/v1.1-ultra').supportsEdit).toBe(true)
    expect(resolveFalEditModelPath('fal-ai/flux-2/flash').path).toBe('fal-ai/flux-2/flash/edit')
    expect(resolveFalEditModelPath('fal-ai/flux-2/klein/9b/base/lora').path).toBe(
      'fal-ai/flux-2/klein/9b/base/edit/lora',
    )
    expect(resolveFalEditModelPath('google/nano-banana-lite').path).toBe('google/nano-banana-lite/edit')
    expect(resolveFalEditModelPath('bytedance/seedream/v5/pro/us/text-to-image').path).toBe(
      'bytedance/seedream/v5/pro/us/edit',
    )
    expect(resolveFalEditModelPath('wan/v2.6/text-to-image', 1).path).toBe('wan/v2.6/text-to-image')
    expect(resolveFalEditModelPath('wan/v2.6/text-to-image', 2).path).toBe('wan/v2.6/image-to-image')
    expect(resolveFalEditModelPath('ideogram/v4.6').path).toBe('ideogram/v4.6/edit')
    expect(resolveFalEditModelPath('ideogram/vector/text-to-vector').path).toBe(
      'ideogram/vector/text-to-vector',
    )
    expect(resolveFalEditModelPath('recraft/v4/style/pro/text-to-image').supportsEdit).toBe(true)
    expect(resolveFalEditModelPath('fal-ai/recraft/v4.1/pro/text-to-image').supportsEdit).toBe(false)
    expect(resolveFalEditModelPath('xai/grok-imagine-image/quality/text-to-image').path).toBe(
      'xai/grok-imagine-image/quality/edit',
    )
    expect(resolveFalEditModelPath('fal-ai/hidream-o1-image').path).toBe('fal-ai/hidream-o1-image/edit')
    expect(resolveFalEditModelPath('bria/fibo-2/generate').path).toBe('bria/fibo-2/edit')
    expect(resolveFalEditModelPath('microsoft/mai-image-2.7/flash/text-to-image').path).toBe(
      'microsoft/mai-image-2.7/flash/edit',
    )
    expect(resolveFalEditModelPath('krea/v3/text-to-image/lora').path).toBe('krea/v3/edit/lora')
    expect(resolveFalEditModelPath('kling/v4/text-to-image').path).toBe('kling/v4/image-to-image')
    expect(resolveFalEditModelPath('minimax/h3-image/highspeed/text-to-image').path).toBe(
      'minimax/h3-image/highspeed/edit',
    )
    expect(resolveFalEditModelPath('meta/muse-image/text-to-image').path).toBe('meta/muse-image/edit')
    expect(resolveFalEditModelPath('luma/agent/uni-1/v1/max').path).toBe('luma/agent/uni-1/v1/max/edit')
    expect(resolveFalEditModelPath('fal-ai/hunyuan-image/v3/instruct/text-to-image').path).toBe(
      'fal-ai/hunyuan-image/v3/instruct/edit',
    )
    expect(supportsPromptlessTask('fal-ai/flux-2-pro/outpaint', {})).toBe(true)
    expect(supportsPromptlessTask('bytedance/seedream/v5.5/layerize', {})).toBe(true)
    expect(supportsPromptlessTask('fal-ai/ideogram/v3/reframe', {})).toBe(true)
    expect(supportsPromptlessTask('baidu/unlimited-svg', {})).toBe(true)

    // 4) §10.1.5：纯 HTTP fal CDN v3 两步直传（initiate 携带 Key + lifecycle header，PUT 严禁携带 Key）
    const cdnCalls: Array<{ url: string; method: string; headers: Record<string, string> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers || {}) as Record<string, string>
        cdnCalls.push({ url, method, headers })
        if (url.startsWith('https://rest.fal.ai/storage/upload/initiate')) {
          return new Response(
            JSON.stringify({
              upload_url: 'https://v3b.fal.media/upload/presigned-1',
              file_url: 'https://v3b.fal.media/files/b/store/ref-1.png',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response('', { status: 200 })
      }),
    )
    const cdnUrl = await uploadFileToFalCdnV3(refBlob, 'image/png', 'fal-secret-key', {
      fileName: 'ref-1.png',
      lifecyclePreference: JSON.stringify({ expiration_duration_seconds: 3600 }),
    })
    expect(cdnUrl).toBe('https://v3b.fal.media/files/b/store/ref-1.png')
    expect(cdnCalls[0].url).toBe('https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3')
    expect(cdnCalls[0].headers.Authorization).toBe('Key fal-secret-key')
    expect(cdnCalls[0].headers['X-Fal-Object-Lifecycle-Preference']).toContain('3600')
    expect(cdnCalls[1].method).toBe('PUT')
    expect(cdnCalls[1].headers.Authorization).toBeUndefined()

    // 5) §10.1.3 & §10.1.4：容灾队列提交流程 + 平台头提取校验 + fal_webhook / fal_max_queue_length URL Query
    await expect(
      generateImages({
        provider: falProvider,
        model: 'fal-ai/flux/schnell',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions: JSON.stringify({
            'X-Fal-Object-Lifecycle-Preference': { initial_acl: 'private' },
          }),
        },
      }),
    ).rejects.toThrow(/initial_acl.*JSON 对象|private/)

    await expect(
      generateImages({
        provider: falProvider,
        model: 'fal-ai/flux/schnell',
        prompt: 'test',
        refImages: [],
        params: {
          extraOptions: JSON.stringify({ 'X-Fal-Request-Start-Timeout': 0.05 }),
        },
      }),
    ).rejects.toThrow(/0\.1/)

    const queueCalls: Array<{
      url: string
      method: string
      headers: Record<string, string>
      body: string | undefined
    }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers || {}) as Record<string, string>
        queueCalls.push({ url, method, headers, body: init?.body ? String(init.body) : undefined })
        if (method === 'POST') {
          return new Response(
            JSON.stringify({
              status: 'IN_QUEUE',
              request_id: 'req-backup-1',
              status_url: 'https://queue.fal.run/google/nano-banana-3/requests/req-backup-1/status',
              response_url: 'https://queue.fal.run/google/nano-banana-3/requests/req-backup-1',
              cancel_url: 'https://queue.fal.run/google/nano-banana-3/requests/req-backup-1/cancel',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/status')) {
          return new Response(JSON.stringify({ status: 'COMPLETED', metrics: { inference_time: 1.8 } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            svg: { url: 'https://v3b.fal.media/files/b/out/design.svg', content_type: 'image/svg+xml' },
            preview_image: { url: 'https://v3b.fal.media/files/b/out/preview.png', content_type: 'image/png' },
            description: 'Structured SVG poster',
            usage: { cost: 0.12 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    vi.useFakeTimers()
    const failoverPromise = generateImages({
      provider: falBackupProvider,
      model: 'google/nano-banana-3/svg-layering',
      prompt: '极简矢量徽标',
      refImages: [],
      params: {
        resolution: '2k',
        outputFormat: 'jpeg',
        thinkingLevel: 'medium',
        safetyIdentifier: 'usr_hash_987',
        extraOptions: JSON.stringify({
          fal_webhook: 'https://hooks.example.com/fal',
          fal_max_queue_length: 25,
          'X-Fal-Queue-Priority': 'low',
          'X-Fal-Store-IO': '0',
          'X-Fal-Tags': 'env=prod,fal.reserved=bad',
          'X-Fal-Object-Lifecycle-Preference': {
            expiration_duration_seconds: 3600,
            initial_acl: { default: 'forbid', rules: [{ user: 'alice', decision: 'allow' }] },
          },
        }),
      },
    })
    await vi.advanceTimersByTimeAsync(2000)
    const failoverRes = await failoverPromise
    vi.useRealTimers()

    expect(queueCalls[0].url).toBe(
      'https://queue.falrun.com/google/nano-banana-3/svg-layering?fal_webhook=https%3A%2F%2Fhooks.example.com%2Ffal&fal_max_queue_length=25',
    )
    expect(queueCalls[0].headers['X-Fal-Queue-Priority']).toBe('low')
    expect(queueCalls[0].headers['X-Fal-Store-IO']).toBe('0')
    expect(queueCalls[0].headers['X-Fal-Object-Lifecycle-Preference']).toContain('"forbid"')
    const submitJson = JSON.parse(queueCalls[0].body || '{}')
    expect(submitJson.fal_webhook).toBeUndefined()
    expect(submitJson.fal_max_queue_length).toBeUndefined()
    expect(submitJson['X-Fal-Queue-Priority']).toBeUndefined()
    expect(submitJson.user).toBe('usr_hash_987')
    // §10.2.2 勘误：/svg-layering 无 output_format 字段
    expect(submitJson.output_format).toBeUndefined()
    expect(submitJson.thinking_level).toBe('medium')
    // 轮询与取结果 URL 主机名已同步改写为 queue.falrun.com 且 GET 严格零请求体
    expect(queueCalls[1].url).toBe(
      'https://queue.falrun.com/google/nano-banana-3/requests/req-backup-1/status',
    )
    expect(queueCalls[1].body).toBeUndefined()
    expect(queueCalls[2].url).toBe(
      'https://queue.falrun.com/google/nano-banana-3/requests/req-backup-1',
    )
    expect(queueCalls[2].body).toBeUndefined()
    // §10.2.2 & §10.3 #5：/svg-layering 非标输出 { svg, preview_image } 均被提取且 svg 优先
    expect(failoverRes.images).toEqual([
      { kind: 'url', value: 'https://v3b.fal.media/files/b/out/design.svg' },
      { kind: 'url', value: 'https://v3b.fal.media/files/b/out/preview.png' },
    ])
    expect(failoverRes.warnings?.some((w) => w.includes('X-Fal-Tags'))).toBe(true)
    expect(extractFalMetadataSummary(failoverRes.raw)).toMatchObject({
      revisedPrompt: 'Structured SVG poster',
      costUsd: 0.12,
    })

    // 6) §10.1.6 & §10.3 #5：全部非标输出键提取（layers[], image_layers[], 空 images:[] + image）与元数据摘要
    expect(
      extractImagesFromPayload({
        layers: [{ url: 'https://v3b.fal.media/l0.png' }, { url: 'https://v3b.fal.media/l1.png' }],
      }),
    ).toEqual([
      { kind: 'url', value: 'https://v3b.fal.media/l0.png' },
      { kind: 'url', value: 'https://v3b.fal.media/l1.png' },
    ])
    expect(
      extractImagesFromPayload({
        image: { url: 'https://v3b.fal.media/clean-bg.png' },
        image_layers: [{ url: 'https://v3b.fal.media/txt-layer.png' }],
      }),
    ).toEqual([
      { kind: 'url', value: 'https://v3b.fal.media/clean-bg.png' },
      { kind: 'url', value: 'https://v3b.fal.media/txt-layer.png' },
    ])
    expect(
      extractImagesFromPayload({
        images: [],
        image: { url: 'https://v3b.fal.media/fibo2-main.png' },
        vgl: { lighting: 'soft' },
      }),
    ).toEqual([{ kind: 'url', value: 'https://v3b.fal.media/fibo2-main.png' }])
    expect(
      extractFalMetadataSummary({
        actual_prompt: 'Expanded H3 prompt',
        seed: 777,
        timings: { inference: 2.34 },
        has_nsfw_concepts: [false],
        style_id: 'uuid-style-1',
        output_tokens: 4096,
        image_layers: [{ url: 'a' }],
        text_containers: [{ id: 1 }, { id: 2 }],
        vgl: { camera: '50mm' },
      }),
    ).toEqual({
      seed: 777,
      inferenceSeconds: 2.34,
      nsfwFlags: [false],
      revisedPrompt: 'Expanded H3 prompt',
      styleId: 'uuid-style-1',
      outputTokens: 4096,
      layerCount: 1,
      textContainerCount: 2,
      hasVgl: true,
      costUsd: null,
    })

    // 7) §10.2.1 – §10.2.9：逐模型族 wire body 严格契约巡检
    const sent: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({
          url: String(input),
          body: JSON.parse(String(init?.body || '{}')),
        })
        return new Response(
          JSON.stringify({ images: [{ url: 'https://v3b.fal.media/ok.png' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 7a) FLUX 3.1：禁 9:21、无 mode/num_images/seed、safety_tolerance<=4、fal bounding_boxes 校验
    await expect(
      generateImages({
        provider: falProvider,
        model: 'blackforestlabs/flux-3.1/text-to-image',
        prompt: '超长竖屏',
        refImages: [],
        params: { ratio: '9:21', resolution: '2k' },
      }),
    ).rejects.toThrow(/9:21/)
    expect(() =>
      parseFalBoundingBoxes(
        JSON.stringify([{ label: '9bad', description: 'logo', box: { x_min: 0.1, y_min: 0.1, x_max: 0.5, y_max: 0.5 } }]),
      ),
    ).toThrow(/label/)
    await generateImages({
      provider: falProvider,
      model: 'blackforestlabs/flux-3.1/text-to-image',
      prompt: '海报 <hero>',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '2k',
        bflMode: 'fast',
        safetyTolerance: 6,
        n: 4,
        seed: 99,
        outputFormat: 'webp',
        bboxList: JSON.stringify([
          { label: 'hero', description: 'neon cat', box: { x_min: 0.1, y_min: 0.2, x_max: 0.7, y_max: 0.9 } },
        ]),
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      aspect_ratio: '16:9',
      resolution: '2k',
      safety_tolerance: 4,
      output_format: 'png',
      bounding_boxes: [
        { label: 'hero', description: 'neon cat', box: { x_min: 0.1, y_min: 0.2, x_max: 0.7, y_max: 0.9 } },
      ],
    })
    expect(sent.at(-1)!.body.mode).toBeUndefined()
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()

    // 7b) FLUX 3 Klein：用 image_size + num_images + seed + webp；FLUX.2 turbo/edit auto 显式 image_size: null；FLUX.2 Flex 无 num_images/enable_prompt_expansion
    await generateImages({
      provider: falProvider,
      model: 'blackforestlabs/flux-3/klein/text-to-image',
      prompt: 'klein test',
      refImages: [],
      params: { ratio: '16:9', n: 3, seed: 42, outputFormat: 'webp' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      image_size: 'landscape_16_9',
      num_images: 3,
      seed: 42,
      output_format: 'webp',
    })
    expect(sent.at(-1)!.body.aspect_ratio).toBeUndefined()
    expect(sent.at(-1)!.body.resolution).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/flux-2/turbo',
      prompt: '跟随原图',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { ratio: 'auto', steps: 28, guidanceScale: 2.5 },
    })
    expect(sent.at(-1)!.url).toBe('https://queue.fal.run/fal-ai/flux-2/turbo/edit')
    expect(sent.at(-1)!.body.image_size).toBeNull()
    expect(sent.at(-1)!.body.num_inference_steps).toBeUndefined()
    expect(sent.at(-1)!.body.guidance_scale).toBe(2.5)

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/flux-2-flex',
      prompt: 'flex poster',
      refImages: [],
      params: { ratio: '1:1', n: 4, promptExtend: true, outputFormat: 'webp', safetyTolerance: 5 },
    })
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.enable_prompt_expansion).toBeUndefined()
    expect(sent.at(-1)!.body.output_format).toBe('png')
    expect(sent.at(-1)!.body.safety_tolerance).toBe('5')

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/flux-2-pro/outpaint',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { bflExpandPadding: '0,256,0,256', bflAutoCrop: true, bflMode: 'fast' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      expand_top: 0,
      expand_right: 256,
      expand_bottom: 0,
      expand_left: 256,
      auto_crop: true,
      mode: 'fast',
    })
    expect(sent.at(-1)!.body.prompt).toBeUndefined()

    // 7c) GPT Image 2.6：reasoning_effort (非 complexity)、svg_model、frame_count/duration、/edit 允许 gif 禁 svg
    await expect(
      generateImages({
        provider: falProvider,
        model: 'openai/gpt-image-2.6/sunburst/text-to-image',
        prompt: '矢量图标',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { outputFormat: 'svg' },
      }),
    ).rejects.toThrow(/svg/i)

    await generateImages({
      provider: falProvider,
      model: 'openai/gpt-image-2.6/sunburst/text-to-image',
      prompt: '扁平 Logo',
      refImages: [],
      params: {
        complexity: 'high',
        outputFormat: 'svg',
        svgModel: 'gpt-6-astra',
        n: 4,
        disableSafetyChecker: true,
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      reasoning_effort: 'high',
      output_format: 'svg',
      svg_model: 'gpt-6-astra',
      num_images: 1,
      enable_safety_checker: false,
    })
    expect(sent.at(-1)!.body.complexity).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'openai/gpt-image-2.6/flare/text-to-image',
      prompt: '让猫眨眼',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { outputFormat: 'gif', frameCount: 12, frameDurationMs: 150, complexity: 'medium' },
    })
    expect(sent.at(-1)!.url).toBe('https://queue.fal.run/openai/gpt-image-2.6/flare/edit')
    expect(sent.at(-1)!.body).toMatchObject({
      output_format: 'gif',
      frame_count: 12,
      frame_duration_ms: 150,
      reasoning_effort: 'medium',
    })

    // 7d) Google Nano Banana 3 / 2.1 / Upsample / Virtual Try-On
    await generateImages({
      provider: falProvider,
      model: 'google/nano-banana-3',
      prompt: '实时天气海报',
      refImages: [],
      params: {
        resolution: '2k',
        thinkingLevel: 'medium',
        groundingSearch: true,
        imageSearch: true,
        seed: 123,
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      resolution: '2K',
      thinking_level: 'medium',
      enable_web_search: true,
      enable_image_search: true,
      seed: 123,
    })

    await generateImages({
      provider: falProvider,
      model: 'google/nano-banana-2.1',
      prompt: 'test 2.1',
      refImages: [],
      params: { groundingSearch: true, imageSearch: true, thinkingLevel: 'medium' },
    })
    expect(sent.at(-1)!.body.enable_web_search).toBe(true)
    expect(sent.at(-1)!.body.enable_image_search).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'google/nano-banana-3/upsample',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { resolution: '1k', ratio: '16:9', seed: 99, n: 2 },
    })
    expect(sent.at(-1)!.body.resolution).toBe('2K')
    expect(sent.at(-1)!.body.aspect_ratio).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()
    expect(sent.at(-1)!.body.num_images).toBeUndefined()

    await expect(
      generateImages({
        provider: falProvider,
        model: 'google/virtual-try-on',
        prompt: '',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: {},
      }),
    ).rejects.toThrow(/2 张/)
    await generateImages({
      provider: falProvider,
      model: 'google/virtual-try-on',
      prompt: '',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: { n: 2 },
    })
    expect(typeof sent.at(-1)!.body.person_image_url).toBe('string')
    expect(typeof sent.at(-1)!.body.product_image_url).toBe('string')
    expect(sent.at(-1)!.body.prompt).toBeUndefined()

    // 7e) Seedream 5.5 /layerize (用 image_size 而非 resolution)、v5/pro/layerize 与 v4.5 最低像素校验
    await generateImages({
      provider: falProvider,
      model: 'bytedance/seedream/v5.5/layerize',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { resolution: '2k', maxImages: 24, textRecognition: true, seed: 5 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      image_size: 'auto_2K',
      max_images: 24,
      enable_text_recognition: true,
    })
    expect(sent.at(-1)!.body.resolution).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'bytedance/seedream/v5/pro/layerize',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { resolution: '1.5k', maxImages: 20, textRecognition: true, optimizePromptMode: 'fast' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      image_size: 'auto_1.5K',
      enhance_prompt_mode: 'fast',
    })
    expect(sent.at(-1)!.body.max_images).toBeUndefined()
    expect(sent.at(-1)!.body.enable_text_recognition).toBeUndefined()

    await expect(
      generateImages({
        provider: falProvider,
        model: 'fal-ai/bytedance/seedream/v4.5/text-to-image',
        prompt: 'small',
        refImages: [],
        params: { size: '1024x1024' },
      }),
    ).rejects.toThrow(/3,686,400/)

    // 7f) Z-Image Turbo 步数硬上限 8、Wan 2.6 max_images、Ideogram V3 color_palette RGB & V4.6 主辅图、Recraft V4 Style、xAI Grok 2.0 1.5k/n=10
    const zRes = await generateImages({
      provider: falProvider,
      model: 'fal-ai/z-image/turbo',
      prompt: 'fast',
      refImages: [],
      params: { steps: 30, guidanceScale: 5, negativePrompt: 'blur', promptExtend: true },
    })
    expect(sent.at(-1)!.body.num_inference_steps).toBe(8)
    expect(sent.at(-1)!.body.guidance_scale).toBeUndefined()
    expect(sent.at(-1)!.body.negative_prompt).toBeUndefined()
    expect(zRes.warnings?.some((w) => w.includes('8'))).toBe(true)

    await generateImages({
      provider: falProvider,
      model: 'wan/v2.6/text-to-image',
      prompt: 'wan26',
      refImages: [],
      params: { n: 5, outputFormat: 'png', ratio: '9:16' },
    })
    expect(sent.at(-1)!.body.max_images).toBe(5)
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.output_format).toBeUndefined()
    expect(sent.at(-1)!.body.image_size).toBe('portrait_16_9')

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/ideogram/v3',
      prompt: 'poster',
      refImages: [],
      params: { paletteColors: '#FF6600:0.7, #001122:0.3', n: 6 },
    })
    expect(sent.at(-1)!.body.color_palette).toEqual({
      members: [
        { rgb: { r: 255, g: 102, b: 0 }, color_weight: 0.7 },
        { rgb: { r: 0, g: 17, b: 34 }, color_weight: 0.3 },
      ],
    })
    expect(sent.at(-1)!.body.num_images).toBe(6)

    await generateImages({
      provider: falProvider,
      model: 'ideogram/v4.6',
      prompt: '换背景',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: { quality: 'very_low', background: 'transparent' },
    })
    expect(sent.at(-1)!.url).toBe('https://queue.fal.run/ideogram/v4.6/edit')
    expect(typeof sent.at(-1)!.body.image_url).toBe('string')
    expect(Array.isArray(sent.at(-1)!.body.reference_image_urls)).toBe(true)
    expect((sent.at(-1)!.body.reference_image_urls as unknown[]).length).toBe(1)
    expect(sent.at(-1)!.body.quality).toBe('very_low')

    await generateImages({
      provider: falProvider,
      model: 'recraft/v4/style/pro/text-to-image',
      prompt: '品牌视觉',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { styleId: 'uuid-1', styleMatch: 'precise', bgColor: '#FFFFFF', n: 3, seed: 8 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      style_id: 'uuid-1',
      style_match: 'precise',
      background_color: { r: 255, g: 255, b: 255 },
    })
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/recraft/v4.1/pro/text-to-image',
      prompt: '普通 v4.1 不传 style_id',
      refImages: [],
      params: { styleId: 'should-not-send' },
    })
    expect(sent.at(-1)!.body.style_id).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'xai/grok-imagine-image/v2.0/text-to-image',
      prompt: 'grok2',
      refImages: [],
      params: { resolution: '1.5k', quality: 'auto', n: 10, disableSafetyChecker: true },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      resolution: '1.5k',
      quality: 'auto',
      num_images: 10,
      enable_safety_checker: false,
    })

    // 7g) HiDream-O1 reference_image_urls & /dev 步数<=28、Bria GenFill v2 instruction、MAI 2.7、Krea 3、Kling V4、MiniMax H3、Luma Uni-1、ERNIE Turbo
    await generateImages({
      provider: falProvider,
      model: 'fal-ai/hidream-o1-image/dev',
      prompt: 'o1 dev',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { steps: 50, negativePrompt: 'ignore' },
    })
    expect(Array.isArray(sent.at(-1)!.body.reference_image_urls)).toBe(true)
    expect(sent.at(-1)!.body.image_urls).toBeUndefined()
    expect(sent.at(-1)!.body.num_inference_steps).toBe(28)
    expect(sent.at(-1)!.body.negative_prompt).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'bria/genfill/v2',
      prompt: '放一只蓝猫',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: refBlob, mime: 'image/png' },
      params: { steps: 35, seed: 5555 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      instruction: '放一只蓝猫',
      steps_num: 35,
      seed: 5555,
    })
    expect(sent.at(-1)!.body.prompt).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'microsoft/mai-image-2.7/text-to-image',
      prompt: 'mai',
      refImages: [],
      params: { ratio: '3:2', resolution: '2k', background: 'transparent', n: 3, seed: 1 },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      image_size: 'landscape_3_2',
      resolution: '2K',
      background: 'transparent',
    })
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'krea/v3/edit',
      prompt: 'refine',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { thinkingLevel: 'ultra', n: 2 },
    })
    expect(sent.at(-1)!.body.reasoning_level).toBe('ultra')
    expect(sent.at(-1)!.body.num_images).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'kling/v4/text-to-image',
      prompt: 'kling series',
      refImages: [],
      params: { resolution: '1k', sequentialMode: 'auto', maxImages: 6, n: 2, seed: 9, outputFormat: 'png' },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      resolution: '2K',
      result_type: 'series',
      series_amount: 6,
      num_images: 2,
    })
    expect(sent.at(-1)!.body.seed).toBeUndefined()
    expect(sent.at(-1)!.body.output_format).toBeUndefined()

    await expect(
      generateImages({
        provider: falProvider,
        model: 'minimax/h3-image/highspeed/text-to-image',
        prompt: 'h3 fast',
        refImages: [],
        params: { extraOptions: JSON.stringify({ loras: [{ path: 'https://x/a.safetensors' }] }) },
      }),
    ).rejects.toThrow(/loras/)

    await generateImages({
      provider: falProvider,
      model: 'luma/agent/uni-1/v1/max',
      prompt: 'comic edit',
      refImages: [
        { blob: refBlob, mime: 'image/png' },
        { blob: refBlob, mime: 'image/png' },
      ],
      params: { style: 'manga', n: 3, seed: 11 },
    })
    expect(sent.at(-1)!.url).toBe('https://queue.fal.run/luma/agent/uni-1/v1/max/edit')
    expect(typeof sent.at(-1)!.body.image_url).toBe('string')
    expect((sent.at(-1)!.body.reference_image_urls as unknown[]).length).toBe(1)
    expect(sent.at(-1)!.body.num_images).toBeUndefined()
    expect(sent.at(-1)!.body.seed).toBeUndefined()

    await generateImages({
      provider: falProvider,
      model: 'fal-ai/ernie-image/turbo',
      prompt: '文心快图',
      refImages: [],
      params: { steps: 50 },
    })
    expect(sent.at(-1)!.body.num_inference_steps).toBe(20)

    // 8) §10.1.7：fal.ai 全状态码与 13 类 X-Fal-Error-Type 精准诊断
    const falErrCases: Array<{
      status: number
      body: unknown
      headers?: Record<string, string>
      category: string
      match: RegExp
    }> = [
      {
        status: 401,
        body: { detail: 'Invalid credentials' },
        category: 'auth',
        match: /Key \$FAL_KEY/,
      },
      {
        status: 405,
        body: { detail: 'Method Not Allowed' },
        category: 'configuration',
        match: /\{owner\}\/\{app\}.*GET/,
      },
      {
        status: 413,
        body: { detail: 'Payload Too Large' },
        category: 'reference',
        match: /64 MiB.*CDN v3/,
      },
      {
        status: 422,
        body: {
          detail: [
            {
              loc: ['body', 'prompt'],
              msg: 'Blocked by safety policy',
              type: 'content_policy_violation',
              categories: ['violence', 'model_moderated'],
            },
          ],
        },
        category: 'api',
        match: /content_policy_violation.*violence, model_moderated/,
      },
      {
        status: 422,
        body: {
          detail: [{ loc: ['body', 'num_inference_steps'], msg: 'ensure <= 8', type: 'less_than_equal' }],
        },
        category: 'configuration',
        match: /less_than_equal.*\[num_inference_steps\]/,
      },
      {
        status: 429,
        body: {
          detail: 'Reached concurrent requests limit of 2',
          type: 'concurrent_requests_limit',
          data: { limit: 2, notify: true },
        },
        headers: { 'x-fal-needs-retry': '1', 'x-fal-needs-retry-type': 'concurrent_requests_limit' },
        category: 'api',
        match: /账号级全局并发上限.*\(2\).*queue\.fal\.run/,
      },
      {
        status: 499,
        body: { detail: 'Cancelled', error_type: 'client_cancelled' },
        headers: { 'x-fal-error-type': 'client_cancelled' },
        category: 'api',
        match: /499.*client_cancelled/,
      },
      {
        status: 504,
        body: { detail: 'Start timeout', error_type: 'startup_timeout' },
        headers: { 'x-fal-error-type': 'startup_timeout', 'x-fal-request-timeout-type': 'user' },
        category: 'timeout',
        match: /startup_timeout.*X-Fal-Request-Start-Timeout/,
      },
      {
        status: 503,
        body: { detail: 'Runner scheduling failure', error_type: 'runner_scheduling_failure' },
        headers: { 'x-fal-error-type': 'runner_scheduling_failure', 'x-fal-needs-retry': '1' },
        category: 'api',
        match: /runner_scheduling_failure.*永不计费/,
      },
    ]

    for (const c of falErrCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'content-type': 'application/json', ...(c.headers || {}) },
          }),
        ),
      )
      let caught: unknown = null
      try {
        await requestJson('https://fal.run/google/nano-banana-3', {
          headers: { Authorization: 'Key fal-secret-key' },
          body: {},
        })
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).category).toBe(c.category)
      expect((caught as ApiError).message).toMatch(c.match)
    }
  })

  it('aligns Chapter 11 Replicate native protocol: endpoints/official-vs-versioned/CORS, Files API (content/DELETE/1h delivery expiry), Prefer:wait 201/202 & 4-terminal polling, RFC 7807 & E#### diagnostics, model guards, and 2026 multi-vendor OpenAPI schemas', async () => {
    clearReplicateVersionCache()
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const maskBlob = new Blob([png1x1], { type: 'image/png' })
    const repProxy = makeProvider({
      protocol: 'replicate',
      baseURL: 'https://rep-proxy.test/v1',
      apiKey: 'r8_test_secret_token',
    })
    const repOfficial = makeProvider({
      protocol: 'replicate',
      baseURL: 'https://api.replicate.com/v1',
      apiKey: 'r8_test_secret_token',
    })

    // 1) §11.1.1 / §11.1.2 / §11.1.9 / §11.4.5 / §11.4.8 #2: URL helpers, CORS metadata, official vs unofficial endpoint routing, quick template
    expect(isReplicateUrl('https://api.replicate.com/v1')).toBe(true)
    expect(isReplicateUrl('https://rep-proxy.test/v1')).toBe(false)
    expect(isReplicateDeliveryUrl('https://replicate.delivery/xezq/abc/output.webp')).toBe(true)
    expect(isReplicateDeliveryUrl('https://pbxt.replicate.delivery/xyz/out.png')).toBe(true)
    expect(isReplicateDeliveryUrl('https://api.replicate.com/v1/files/abc')).toBe(false)
    expect(isKnownCorsBlockedOfficialUrl('https://api.replicate.com/v1')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://rep-proxy.test/v1')).toBe(false)
    expect(PROTOCOLS.find((p) => p.id === 'replicate')?.corsStatus).toBe('blocked')
    expect(PROVIDER_QUICK_TEMPLATES.some((t) => t.protocol === 'replicate')).toBe(true)

    const unofficialSlugs = [
      'replicate/flux-3-klein-image-lora',
      'replicate/qwen-image-2.1-lora',
      'prunaai/hidream-l1-full',
      'prunaai/hidream-l1-dev',
      'prunaai/z-image',
      'prunaai/z-image-turbo-img2img',
      'prunaai/z-image-turbo-inpaint',
      'prunaai/z-image-turbo-controlnet',
      'prunaai/z-image-turbo-lora',
    ]
    for (const slug of unofficialSlugs) {
      expect(isReplicateUnofficialModel(slug), slug).toBe(true)
      expect(resolveImageEndpoint(repProxy, slug, false), slug).toBe('https://rep-proxy.test/v1/predictions')
    }
    expect(isReplicateUnofficialModel('prunaai/hidream-l1-fast')).toBe(false)
    expect(isReplicateUnofficialModel('prunaai/z-image-turbo')).toBe(false)
    expect(resolveImageEndpoint(repProxy, 'black-forest-labs/flux-3.1-image', false)).toBe(
      'https://rep-proxy.test/v1/models/black-forest-labs/flux-3.1-image/predictions',
    )
    expect(resolveImageEndpoint(repProxy, 'deployments/my-org/my-flux', false)).toBe(
      'https://rep-proxy.test/v1/deployments/my-org/my-flux/predictions',
    )
    expect(resolveImageEndpoint(repProxy, 'a'.repeat(64), false)).toBe('https://rep-proxy.test/v1/predictions')
    expect(resolveImageEndpoint(repProxy, `prunaai/z-image:${'b'.repeat(64)}`, false)).toBe(
      'https://rep-proxy.test/v1/predictions',
    )

    // 2) §11.1.2: fetchProviderModels parses /v1/search nested { model: { owner, name } } & /v1/models { owner, name }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            models: [
              { model: { owner: 'black-forest-labs', name: 'flux-3.1-image' }, metadata: {} },
              { model: { owner: 'google', name: 'nano-banana-3' }, metadata: {} },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const searchListed = await fetchProviderModels(
      makeProvider({
        protocol: 'replicate',
        baseURL: 'https://rep-proxy.test/v1',
        modelsEndpoint: 'https://rep-proxy.test/v1/search?query=flux',
      }),
    )
    expect(searchListed.source).toBe('remote')
    expect(searchListed.models.map((m) => m.id)).toEqual([
      'black-forest-labs/flux-3.1-image',
      'google/nano-banana-3',
    ])

    // 3) §11.2 & §11.4.5: Model lifecycle & video-trap guards + testProviderConnection guard
    expect(() => checkReplicateModelGuard('google/imagen-4')).toThrow(/404/)
    expect(() => checkReplicateModelGuard('google/imagen-3-fast')).toThrow(/404/)
    expect(() => checkReplicateModelGuard('openai/gpt-image-1.5')).toThrow(/404/)
    expect(() => checkReplicateModelGuard('black-forest-labs/flux-3')).toThrow(/音视频|\.mp4/)
    expect(checkReplicateModelGuard('openai/gpt-image-2').warning).toMatch(/2027-02-10/)
    expect(checkReplicateModelGuard('black-forest-labs/flux-canny-pro').warning).toMatch(/2025-10-31/)
    expect(checkReplicateModelGuard('xai/grok-imagine-image-quality').warning).toMatch(/low/)
    expect(checkReplicateModelGuard('bytedance/seedream-5.5').warning).toMatch(/seedream-5-pro/)
    const conn404 = await testProviderConnection({ ...repProxy, models: ['google/imagen-4'] })
    expect(conn404.ok).toBe(false)
    expect(conn404.message).toMatch(/404/)

    // 4) §11.1.5 & §11.4.7: Files API (content field, 100 MB guard, DELETE 204) & replicate.delivery headerless download + 1h expiry diagnostic
    const fileOps: Array<{ url: string; method: string; headers?: Record<string, string>; body?: BodyInit | null }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = String(init?.method || 'GET').toUpperCase()
        const headers = (init?.headers || {}) as Record<string, string>
        fileOps.push({ url, method, headers, body: init?.body })
        if (method === 'POST' && url.endsWith('/files')) {
          return new Response(
            JSON.stringify({ id: 'file_abc123', urls: { get: 'https://api.replicate.com/v1/files/file_abc123' } }),
            { status: 201, headers: { 'content-type': 'application/json' } },
          )
        }
        if (method === 'DELETE' && url.endsWith('/files/file_abc123')) {
          return new Response(null, { status: 204 })
        }
        if (url.includes('replicate.delivery/expired.png')) {
          return new Response('Gone', { status: 404 })
        }
        return new Response(png1x1, { status: 200, headers: { 'content-type': 'image/png' } })
      }),
    )
    const up = await uploadReplicateFile({ provider: repProxy }, { blob: refBlob, mime: 'image/png' }, 0)
    expect(up).toEqual({ url: 'https://api.replicate.com/v1/files/file_abc123', id: 'file_abc123' })
    expect(fileOps[0].body).toBeInstanceOf(FormData)
    expect((fileOps[0].body as FormData).get('content')).toBeTruthy()
    expect((fileOps[0].body as FormData).get('file')).toBeNull()
    await deleteReplicateFile({ provider: repProxy }, 'file_abc123')
    expect(fileOps[1].method).toBe('DELETE')
    expect(fileOps[1].url).toBe('https://rep-proxy.test/v1/files/file_abc123')
    // 100 MB oversize guard
    const fakeOversizeBlob = { size: 101 * 1024 * 1024, type: 'image/png' } as unknown as Blob
    await expect(
      uploadReplicateFile({ provider: repProxy }, { blob: fakeOversizeBlob, mime: 'image/png' }),
    ).rejects.toThrow(/100 MB/)
    // replicate.delivery download carries NO Authorization header, and 404 reports 1-hour expiry
    const okDelivery = await toBlob({ kind: 'url', value: 'https://replicate.delivery/xezq/ok.png' })
    expect(okDelivery.type).toBe('image/png')
    expect(fileOps.at(-1)!.headers?.Authorization).toBeUndefined()
    await expect(
      toBlob({ kind: 'url', value: 'https://replicate.delivery/expired.png' }),
    ).rejects.toThrow(/1 小时/)

    // 5) §11.1.3 / §11.1.4 / §11.4.1 / §11.4.6: HTTP 201 early-file-return vs HTTP 202 forced polling, envelope separation, 4 terminal states & E#### diagnostics
    const lifecycleCalls: Array<{ url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = String(init?.method || 'GET').toUpperCase()
        const headers = (init?.headers || {}) as Record<string, string>
        const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
        lifecycleCalls.push({ url, method, headers, body })
        return new Response(
          JSON.stringify({
            id: 'pred_early_201',
            status: 'processing', // 201 early file return while status still processing!
            output: 'https://replicate.delivery/xezq/early-201.webp',
            urls: { get: 'https://api.replicate.com/v1/predictions/pred_early_201' },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    const early201Res = await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-2-pro',
      prompt: 'rainy neon kyoto',
      refImages: [],
      params: {
        extraOptions: JSON.stringify({
          webhook: 'https://hook.example/rep',
          webhook_events_filter: ['start', 'completed'],
          stream: true, // deprecated — MUST be stripped!
          cancel_after: '3m',
          seed: 42,
        }),
      },
    })
    // Returned immediately on HTTP 201 without polling!
    expect(lifecycleCalls.length).toBe(1)
    expect(early201Res.images).toEqual([{ kind: 'url', value: 'https://replicate.delivery/xezq/early-201.webp' }])
    expect(lifecycleCalls[0].headers.Prefer).toBe('wait=60')
    expect(lifecycleCalls[0].headers['Cancel-After']).toBe('3m')
    expect(lifecycleCalls[0].body?.webhook).toBe('https://hook.example/rep')
    expect(lifecycleCalls[0].body?.webhook_events_filter).toEqual(['start', 'completed'])
    expect(lifecycleCalls[0].body?.stream).toBeUndefined()
    const earlyInput = lifecycleCalls[0].body?.input as Record<string, unknown>
    expect(earlyInput.webhook).toBeUndefined()
    expect(earlyInput.stream).toBeUndefined()
    expect(earlyInput.cancel_after).toBeUndefined()

    // HTTP 202 with partial output MUST continue polling (rewriting api.replicate.com -> rep-proxy.test) until succeeded!
    let pollStep = 0
    const pollUrls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        pollUrls.push(url)
        pollStep += 1
        if (pollStep === 1) {
          return new Response(
            JSON.stringify({
              id: 'pred_202',
              status: 'processing',
              output: ['https://replicate.delivery/xezq/part1.png'],
              urls: { get: 'https://api.replicate.com/v1/predictions/pred_202' },
            }),
            { status: 202, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            id: 'pred_202',
            status: 'succeeded',
            output: [
              'https://replicate.delivery/xezq/part1.png',
              'https://replicate.delivery/xezq/part2.png',
            ],
            metrics: { predict_time: 12.4, total_time: 65.2 },
            urls: { web: 'https://replicate.com/p/pred_202' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    const polled202Res = await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-dev',
      prompt: 'two posters',
      refImages: [],
      params: { n: 2 },
    })
    expect(pollStep).toBe(2)
    expect(pollUrls[1]).toBe('https://rep-proxy.test/v1/predictions/pred_202')
    expect(polled202Res.images.length).toBe(2)

    // Metadata extraction (including recraft-v4-styles { image, style_id } and { url }) & Runtime E#### / aborted / canceled formatting
    const stylePayload = {
      id: 'pred_style',
      model: 'recraft-ai/recraft-v4-styles',
      version: 'hidden',
      status: 'succeeded',
      output: { image: 'https://replicate.delivery/xezq/styled.png', style_id: 'sty_999' },
      metrics: { predict_time: 4.5 },
      deadline: '2026-12-15T08:00:00Z',
      urls: { web: 'https://replicate.com/p/pred_style' },
    }
    expect(extractImagesFromPayload(stylePayload)).toEqual([
      { kind: 'url', value: 'https://replicate.delivery/xezq/styled.png' },
    ])
    expect(extractImagesFromPayload({ output: { url: 'https://replicate.delivery/xezq/urlobj.png' } })).toEqual([
      { kind: 'url', value: 'https://replicate.delivery/xezq/urlobj.png' },
    ])
    expect(extractReplicateMetadataSummary(stylePayload)).toMatchObject({
      id: 'pred_style',
      predictTime: 4.5,
      totalTime: null,
      styleId: 'sty_999',
      webUrl: 'https://replicate.com/p/pred_style',
      dataRemoved: false,
    })
    expect(formatReplicateRuntimeError('failed', 'The input was flagged as sensitive (E005)')).toMatch(/安全审核.*E005/)
    expect(formatReplicateRuntimeError('failed', 'CUDA out of memory (E1001)')).toMatch(/OOM/)
    expect(formatReplicateRuntimeError('failed', 'Internal Webhook URL Empty (E4875)')).toMatch(/Webhook/)
    expect(formatReplicateRuntimeError('aborted', '')).toMatch(/不计费/)
    expect(formatReplicateRuntimeError('canceled', '')).toMatch(/计费/)

    // Terminal status 'aborted' & data_removed=true terminate cleanly without looping
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ id: 'pred_aborted', status: 'aborted', error: null, output: null }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      generateImages({ provider: repProxy, model: 'black-forest-labs/flux-2-pro', prompt: 'test', refImages: [], params: {} }),
    ).rejects.toThrow(/aborted.*不计费/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ id: 'pred_removed', status: 'succeeded', data_removed: true, output: null }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    await expect(
      generateImages({ provider: repProxy, model: 'black-forest-labs/flux-2-pro', prompt: 'test', refImages: [], params: {} }),
    ).rejects.toThrow(/1 小时.*data_removed/)

    // 6) §11.1.2 & §11.4.5: is_official: false auto-resolves latest_version.id & caches it
    clearReplicateVersionCache()
    const verHash = 'f'.repeat(64)
    let versionLookups = 0
    const unofficialPosts: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = String(init?.method || 'GET').toUpperCase()
        if (method === 'GET' && url.endsWith('/models/prunaai/hidream-l1-full')) {
          versionLookups += 1
          return new Response(JSON.stringify({ is_official: false, latest_version: { id: verHash } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        unofficialPosts.push({ url, body: JSON.parse(String(init?.body || '{}')) })
        return new Response(
          JSON.stringify({ id: 'pred_u', status: 'succeeded', output: 'https://replicate.delivery/xezq/hi.png' }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    await generateImages({
      provider: repProxy,
      model: 'prunaai/hidream-l1-full',
      prompt: 'hi-dream portrait',
      refImages: [],
      params: { negativePrompt: 'should be omitted on full', renderingSpeed: 'Extra Juiced 🚀 (even more speed)' },
    })
    await generateImages({
      provider: repProxy,
      model: 'prunaai/hidream-l1-full',
      prompt: 'second call hits cache',
      refImages: [],
      params: {},
    })
    expect(versionLookups).toBe(1)
    expect(unofficialPosts[0].url).toBe('https://rep-proxy.test/v1/predictions')
    expect(unofficialPosts[0].body.version).toBe(`prunaai/hidream-l1-full:${verHash}`)
    expect((unofficialPosts[0].body.input as Record<string, unknown>).negative_prompt).toBeUndefined()
    expect((unofficialPosts[0].body.input as Record<string, unknown>).speed_mode).toBe('Extra Juiced 🚀 (even more speed)')

    // 7) §11.1.9: RFC 7807 Problem Details error diagnostics
    const repErrCases: Array<{
      status: number
      body: Record<string, unknown>
      category: ApiError['category']
      match: RegExp
    }> = [
      { status: 400, body: { detail: 'Bad field' }, category: 'configuration', match: /400.*content/ },
      { status: 401, body: { detail: 'Invalid token' }, category: 'auth', match: /401.*r8_/ },
      { status: 402, body: { detail: 'Insufficient credit' }, category: 'api', match: /余额不足.*402/ },
      { status: 403, body: { detail: 'Private model access denied' }, category: 'auth', match: /403/ },
      { status: 404, body: { detail: 'Model not found' }, category: 'configuration', match: /is_official: false.*404/ },
      { status: 413, body: { detail: 'Request entity too large' }, category: 'reference', match: /413.*\/v1\/files/ },
      { status: 422, body: { detail: 'Additional property prompt_upsampling is not allowed' }, category: 'configuration', match: /422.*Additional property/ },
      { status: 429, body: { detail: 'Rate limit exceeded' }, category: 'api', match: /429.*\$20/ },
    ]
    for (const c of repErrCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      )
      let caught: unknown = null
      try {
        await requestJson('https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro/predictions', {
          headers: { Authorization: 'Bearer r8_test' },
          body: { input: { prompt: 'x' } },
        })
      } catch (e) {
        caught = e
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect((caught as ApiError).category).toBe(c.category)
      expect((caught as ApiError).message).toMatch(c.match)
    }

    // 8) §11.3 & §11.4.2-§11.4.4: Comprehensive multi-vendor OpenAPI Schema & HTTP 422 trap checks
    const captured: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = String(init?.method || 'GET').toUpperCase()
        if (method === 'GET' && url.includes('/models/')) {
          return new Response(JSON.stringify({ is_official: false, latest_version: { id: verHash } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        captured.push({
          url,
          headers: (init?.headers || {}) as Record<string, string>,
          body: JSON.parse(String(init?.body || '{}')),
        })
        return new Response(
          JSON.stringify({ id: 'pred_ok', status: 'succeeded', output: ['https://replicate.delivery/xezq/ok.png'] }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    const lastInput = () => captured.at(-1)!.body.input as Record<string, unknown>

    // 8a) BFL FLUX family: flux-3.1-image, flux-3-image, flux-2-pro vs flex, flux-2-klein-9b-base-lora, flux-1.1-pro-ultra, flux-redux-dev, flux-dev-lora
    const tenRefs = Array.from({ length: 10 }, () => ({ blob: refBlob, mime: 'image/png' }))
    const f31Res = await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-3.1-image',
      prompt: 'architectural scene',
      refImages: tenRefs,
      markup: { blob: maskBlob, mime: 'image/png' },
      params: {
        resolution: '2MP',
        bflMode: 'fast',
        bflGrounding: 'force',
        bboxList: '[[10,20,300,400]]',
        seed: 99, // omitted on FLUX 3.1
        outputFormat: 'jpeg', // converted to jpg
      },
    })
    expect(lastInput()).toMatchObject({
      resolution: '2MP',
      mode: 'fast',
      grounding: 'force',
      output_format: 'jpg',
    })
    expect(typeof lastInput().bounding_boxes).toBe('string')
    expect((lastInput().images as string[]).length).toBe(9) // capped at 9 when mask is present!
    expect(lastInput().mask).toBeTruthy()
    expect(lastInput().seed).toBeUndefined()
    expect(f31Res.warnings?.some((w) => /9/.test(w))).toBe(true)

    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-3-image',
      prompt: 'flux 3 scene',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: { resolution: '2k', bflGrounding: 'auto', seed: 12, outputFormat: 'jpeg' },
    })
    expect(lastInput().grounding).toBe(true)
    expect(lastInput().mask).toBeUndefined()
    expect(lastInput().seed).toBeUndefined()
    expect(lastInput().output_format).toBe('jpg')

    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-2-pro',
      prompt: 'flux 2 pro',
      refImages: [],
      params: { promptExtend: true, resolution: '2mp' },
    })
    expect(lastInput().prompt_upsampling).toBeUndefined() // 422 trap on pro/max!
    expect(lastInput().resolution).toBe('2 MP')

    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-2-flex',
      prompt: 'flux 2 flex',
      refImages: [],
      params: { promptExtend: true, steps: 30, guidanceScale: 4.5 },
    })
    expect(lastInput()).toMatchObject({ prompt_upsampling: true, steps: 30, guidance: 4.5 })

    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-2-klein-9b-base-lora',
      prompt: 'klein lora',
      refImages: [],
      params: { guidanceScale: 5, bflFinetuneId: 'https://hf.co/lora.safetensors', resolution: '2' },
    })
    expect(lastInput().guidance).toBeUndefined() // 422 trap on -base-lora!
    expect(lastInput().lora_weights).toEqual(['https://hf.co/lora.safetensors'])
    expect(lastInput().output_megapixels).toBe('2')

    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-1.1-pro-ultra',
      prompt: 'ultra raw',
      refImages: [],
      params: { promptExtend: true, outputFormat: 'webp', outputCompression: 90, raw: true },
    })
    expect(lastInput().prompt_upsampling).toBeUndefined()
    expect(lastInput().output_quality).toBeUndefined()
    expect(lastInput().output_format).toBe('jpg') // png/jpg only!
    expect(lastInput().raw).toBe(true)

    expect(supportsPromptlessTask('black-forest-labs/flux-redux-dev', {})).toBe(true)
    await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-redux-dev',
      prompt: 'ignored prompt',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {},
    })
    expect(lastInput().prompt).toBeUndefined()
    expect(lastInput().redux_image).toBeTruthy()

    const devLoraRes = await generateImages({
      provider: repProxy,
      model: 'black-forest-labs/flux-dev-lora',
      prompt: 'lora test',
      refImages: [],
      params: { seed: 777, bflFinetuneId: 'my-lora', bflFinetuneStrength: 0.8 },
    })
    expect(devLoraRes.warnings?.some((w) => /go_fast=true/.test(w))).toBe(true)

    // 8b) Google: NB3 schema (11 ratios, minimal/high only), NB Pro safety_filter_level, Gemini 2.5 image_input
    const nb3RepSchema = getModelParamSchema(repProxy, 'google/nano-banana-3')
    expect(nb3RepSchema.ratios?.length).toBe(11)
    const nb3ThinkCtrl = nb3RepSchema.controls.find((c) => c.key === 'thinkingLevel')
    expect(nb3ThinkCtrl && 'options' in nb3ThinkCtrl ? nb3ThinkCtrl.options.map((o) => o.value) : []).toEqual([
      '',
      'minimal',
      'high',
    ])
    await generateImages({
      provider: repProxy,
      model: 'google/nano-banana-3',
      prompt: 'clamp thinking',
      refImages: [],
      params: { thinkingLevel: 'medium', outputCompression: 85 },
    })
    expect(lastInput().thinking_level).toBe('high')
    expect(lastInput().output_quality).toBeUndefined()

    await generateImages({
      provider: repProxy,
      model: 'google/nano-banana-pro',
      prompt: 'nb pro',
      refImages: [],
      params: { moderation: 'block_only_high' },
    })
    expect(lastInput().safety_filter_level).toBe('block_only_high')

    await generateImages({
      provider: repProxy,
      model: 'google/gemini-2.5-flash-image',
      prompt: 'edit with 2.5',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { resolution: '2k' },
    })
    expect(Array.isArray(lastInput().image_input)).toBe(true)
    expect(lastInput().image).toBeUndefined()
    expect(lastInput().resolution).toBeUndefined()

    // 8c) ByteDance: seedream-5-pro (matches seedream50ProSpec + layer_decomposition), seedream-4, dreamina-3.1
    expect(findIsolatedModelSpec(repProxy, 'bytedance/seedream-5-pro').spec?.id).toBe('volcengine:seedream-5.0-pro')
    expect(supportsPromptlessTask('bytedance/seedream-5-pro', { imageTask: 'LAYER_DECOMPOSITION' })).toBe(true)
    const sd5DecompRes = await generateImages({
      provider: repProxy,
      model: 'bytedance/seedream-5-pro',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }, { blob: refBlob, mime: 'image/png' }],
      params: { imageTask: 'LAYER_DECOMPOSITION', resolution: '1.5k' },
    })
    expect(lastInput().layer_decomposition).toBe(true)
    expect(lastInput().size).toBe('1.5K')
    expect((lastInput().image_input as string[]).length).toBe(1) // capped at 1 in layer_decomposition!
    expect(sd5DecompRes.warnings?.some((w) => /1/.test(w))).toBe(true)

    await generateImages({
      provider: repProxy,
      model: 'bytedance/seedream-4',
      prompt: 'sd4',
      refImages: [],
      params: { promptExtend: true, disableSafetyChecker: true, seed: 42 },
    })
    expect(lastInput().enhance_prompt).toBe(true)
    expect(lastInput().disable_safety_checker).toBeUndefined()
    expect(lastInput().seed).toBeUndefined()

    await generateImages({
      provider: repProxy,
      model: 'bytedance/dreamina-3.1',
      prompt: 'dreamina poster',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { promptExtend: true, resolution: '2k' },
    })
    expect(lastInput().use_pre_llm).toBe(true)
    expect(lastInput().enhance_prompt).toBeUndefined()
    expect(lastInput().image_input).toBeUndefined()

    // 8d) OpenAI GPT Image on Replicate: omits input_fidelity & user_id, GIF + refs allowed, SVG + refs blocked, svg_model forwarded, gpt-image-2 drops transparent
    await generateImages({
      provider: repProxy,
      model: 'openai/gpt-image-2.6-sunburst',
      prompt: 'animated gif from ref',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {
        outputFormat: 'gif',
        frameCount: 12,
        frameDurationMs: 120,
        inputFidelity: 'high',
        safetyIdentifier: 'u_should_omit',
        complexity: 'high',
      },
    })
    expect(lastInput()).toMatchObject({
      output_format: 'gif',
      frame_count: 12,
      frame_duration_ms: 120,
      complexity: 'high',
    })
    expect(Array.isArray(lastInput().input_images)).toBe(true)
    expect(lastInput().input_fidelity).toBeUndefined()
    expect(lastInput().user_id).toBeUndefined()

    await expect(
      generateImages({
        provider: repProxy,
        model: 'openai/gpt-image-2.6-sunburst',
        prompt: 'svg with ref fails',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { outputFormat: 'svg' },
      }),
    ).rejects.toThrow(/svg/i)

    await generateImages({
      provider: repProxy,
      model: 'openai/gpt-image-2.6-sunburst',
      prompt: 'clean vector logo',
      refImages: [],
      params: { outputFormat: 'svg', svgModel: 'gpt-5.6-terra' },
    })
    expect(lastInput().svg_model).toBe('gpt-5.6-terra')

    const gpt2Res = await generateImages({
      provider: repProxy,
      model: 'openai/gpt-image-2',
      prompt: 'no transparent',
      refImages: [],
      params: { background: 'transparent' },
    })
    expect(lastInput().background).toBeUndefined()
    expect(gpt2Res.warnings?.some((w) => /transparent/.test(w))).toBe(true)

    // 8e) Ideogram: 4-5 vs 4-6 size guards, precise-edit, v3 style_reference_images vs mask, layerize
    await expect(
      generateImages({
        provider: repProxy,
        model: 'ideogram-ai/ideogram-4-5',
        prompt: 'bad size',
        refImages: [],
        params: { size: '1280x896' },
      }),
    ).rejects.toThrow(/1024x1024/)
    await expect(
      generateImages({
        provider: repProxy,
        model: 'ideogram-ai/ideogram-4-6',
        prompt: 'source without images',
        refImages: [],
        params: { size: 'source' },
      }),
    ).rejects.toThrow(/images/)

    await generateImages({
      provider: repProxy,
      model: 'ideogram-ai/ideogram-4-6-precise-edit',
      prompt: 'replace text',
      refImages: [{ blob: refBlob, mime: 'image/png' }, { blob: refBlob, mime: 'image/png' }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: { bboxList: 'top-left headline' },
    })
    expect(typeof lastInput().image).toBe('string')
    expect((lastInput().reference_images as string[]).length).toBe(1)
    expect(lastInput().mask).toBeTruthy()
    expect(lastInput().context_window).toBe('top-left headline')

    await generateImages({
      provider: repProxy,
      model: 'ideogram-ai/ideogram-v3-quality',
      prompt: 'style ref only',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {},
    })
    expect(Array.isArray(lastInput().style_reference_images)).toBe(true)
    expect(lastInput().image).toBeUndefined()

    await generateImages({
      provider: repProxy,
      model: 'ideogram-ai/layerize',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {},
    })
    expect(lastInput().flat_graphic_image).toBeTruthy()
    expect(lastInput().prompt).toBeUndefined()

    // 8f) Recraft: styles CSV vs styles-pro array + empty [] when reusing style_id; size omits aspect_ratio
    await generateImages({
      provider: repProxy,
      model: 'recraft-ai/recraft-v4-styles',
      prompt: 'brand icon',
      refImages: [{ blob: refBlob, mime: 'image/png' }, { blob: refBlob, mime: 'image/png' }],
      params: { ratio: '16:9', size: '1024x1024', styleMatch: 'flexible' },
    })
    expect(typeof lastInput().style_reference_urls).toBe('string')
    expect((lastInput().style_reference_urls as string).includes(',')).toBe(true)
    expect(lastInput().size).toBe('1024x1024')
    expect(lastInput().aspect_ratio).toBeUndefined() // size overrides aspect_ratio

    await generateImages({
      provider: repProxy,
      model: 'recraft-ai/recraft-v4-styles-pro',
      prompt: 'reuse style id',
      refImages: [],
      params: { styleId: 'sty_existing_01' },
    })
    expect(lastInput().style_id).toBe('sty_existing_01')
    expect(lastInput().style_reference_images).toEqual([])

    // 8g) Alibaba: wan-2.7 closed enum & 4K guard & num_outputs<=4; qwen-image-edit/layered/2.1-lora
    await expect(
      generateImages({
        provider: repProxy,
        model: 'wan-video/wan-2.7-image-pro',
        prompt: 'invalid 1920*1080',
        refImages: [],
        params: { size: '1920*1080' },
      }),
    ).rejects.toThrow(/封闭星号枚举/)
    await expect(
      generateImages({
        provider: repProxy,
        model: 'wan-video/wan-2.7-image-pro',
        prompt: '4K with ref blocked',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { size: '4K' },
      }),
    ).rejects.toThrow(/4K/)
    await generateImages({
      provider: repProxy,
      model: 'wan-video/wan-2.7-image-pro',
      prompt: 'valid wan pro',
      refImages: [],
      params: { size: '2048*1152', n: 8, sequentialMode: 'auto' },
    })
    expect(lastInput().size).toBe('2048*1152')
    expect(lastInput().num_outputs).toBe(4) // strictly capped at 4 on Replicate!
    expect(lastInput().image_set_mode).toBe(true)

    await generateImages({
      provider: repProxy,
      model: 'qwen/qwen-image-edit',
      prompt: 'edit',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { promptExtend: true },
    })
    expect(lastInput().enhance_prompt).toBeUndefined()

    await generateImages({
      provider: repProxy,
      model: 'qwen/qwen-image-layered',
      prompt: 'split layers',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { maxImages: 5 },
    })
    expect(lastInput().description).toBe('split layers')
    expect(lastInput().num_layers).toBe(5)
    expect(lastInput().prompt).toBeUndefined()

    await generateImages({
      provider: repProxy,
      model: 'replicate/qwen-image-2.1-lora',
      prompt: 'qwen lora',
      refImages: [{ blob: refBlob, mime: 'image/png' }, { blob: refBlob, mime: 'image/png' }],
      params: { guidanceScale: 4.2 },
    })
    expect(typeof lastInput().image).toBe('string')
    expect((lastInput().reference_images as string[]).length).toBe(1)
    expect(lastInput().guidance_scale).toBe(4.2)

    // 8h) xAI Grok: grok-imagine-image-quality (no quality field + warning) vs grok-imagine-image-2
    const grokQualRes = await generateImages({
      provider: repProxy,
      model: 'xai/grok-imagine-image-quality',
      prompt: 'grok quality alias',
      refImages: [],
      params: { resolution: '2k', quality: 'medium' },
    })
    expect(lastInput().resolution).toBe('2k')
    expect(lastInput().quality).toBeUndefined()
    expect(grokQualRes.warnings?.some((w) => /low/.test(w))).toBe(true)

    await generateImages({
      provider: repProxy,
      model: 'xai/grok-imagine-image-2',
      prompt: 'grok 2',
      refImages: [],
      params: { resolution: '2k', quality: 'medium' },
    })
    expect(lastInput()).toMatchObject({ resolution: '2k', quality: 'medium' })

    // 8i) SD 3.5, Pruna (hidream-l1-fast, z-image-turbo-inpaint), Bria (fibo-edit, genfill, image-3.2), Riverflow 2.5, QuiverAI, Kling, Runway, MiniMax
    await generateImages({
      provider: repProxy,
      model: 'stability-ai/stable-diffusion-3.5-large',
      prompt: 'sd35',
      refImages: [],
      params: { steps: 30, outputCompression: 90, guidanceScale: 5.5 },
    })
    expect(lastInput().steps).toBeUndefined()
    expect(lastInput().output_quality).toBeUndefined()
    expect(lastInput().cfg).toBe(5.5)

    await generateImages({
      provider: repProxy,
      model: 'prunaai/hidream-l1-fast',
      prompt: 'fast hidream',
      refImages: [],
      params: { negativePrompt: 'blurry', renderingSpeed: 'Juiced 🔥 (more speed)' },
    })
    expect(lastInput().negative_prompt).toBe('blurry')
    expect(lastInput().speed_mode).toBe('Juiced 🔥 (more speed)')

    await generateImages({
      provider: repProxy,
      model: 'prunaai/z-image-turbo-inpaint',
      prompt: 'inpaint hat',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: { bflFinetuneId: 'https://lora.test/a.safetensors', bflFinetuneStrength: 0.7 },
    })
    expect(lastInput().mask_image).toBeTruthy()
    expect(lastInput().mask).toBeUndefined()
    expect(lastInput().lora_weights).toBe('https://lora.test/a.safetensors')
    expect(lastInput().lora_scales).toBe(0.7)

    await generateImages({
      provider: repProxy,
      model: 'bria/fibo-edit',
      prompt: 'make jacket blue',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { guidanceScale: 9 },
    })
    expect(lastInput().instruction).toBe('make jacket blue')
    expect(lastInput().prompt).toBeUndefined()
    expect(lastInput().guidance_scale).toBe(5) // strictly clamped 3..5

    await generateImages({
      provider: repProxy,
      model: 'bria/genfill',
      prompt: 'add sunglasses',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: {},
    })
    expect(lastInput().negative_prompt).toBe('') // required by bria/genfill!

    await generateImages({
      provider: repProxy,
      model: 'bria/image-3.2',
      prompt: 'commercial shot',
      refImages: [],
      params: { ratio: 'none', guidanceScale: 1 },
    })
    expect(lastInput().aspect_ratio).toBeUndefined() // never send "none" on image-3.2!
    expect(lastInput().guidance_scale).toBe(3) // clamped to >= 3

    await generateImages({
      provider: repProxy,
      model: 'sourceful/riverflow-v2.5-pro',
      prompt: 'luxury packaging design',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { resolution: '4k', thinkingLevel: 'xhigh', background: 'transparent' },
    })
    expect(captured.at(-1)!.headers['Cancel-After']).toBe('600s')
    expect(lastInput().instruction).toBe('luxury packaging design')
    expect(lastInput().prompt).toBeUndefined()
    expect(Array.isArray(lastInput().init_images)).toBe(true)
    expect(lastInput().resolution).toBe('4K')
    expect(lastInput().thinking_level).toBe('xhigh')

    await generateImages({
      provider: repProxy,
      model: 'sourceful/riverflow-v2.5-fast',
      prompt: 'fast packaging',
      refImages: [],
      params: { resolution: '4k', thinkingLevel: 'xhigh' },
    })
    expect(lastInput().resolution).toBe('2K') // Fast has no 4K!
    expect(lastInput().thinking_level).toBe('high') // Fast has no xhigh!

    await generateImages({
      provider: repProxy,
      model: 'quiverai/arrow-1.1-max',
      prompt: 'minimal owl svg logo',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: {},
    })
    expect(Array.isArray(lastInput().references)).toBe(true)

    await generateImages({
      provider: repProxy,
      model: 'kwaivgi/kling-v4-image',
      prompt: 'comic strip @image_1',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { sequentialMode: 'auto', maxImages: 4, resolution: '2k' },
    })
    expect(Array.isArray(lastInput().reference_images)).toBe(true)
    expect(lastInput().series_amount).toBe(4)

    await expect(
      generateImages({
        provider: repProxy,
        model: 'runwayml/gen4-image-turbo',
        prompt: 'needs ref',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/参考图|reference/)

    await generateImages({
      provider: repProxy,
      model: 'minimax/image-01',
      prompt: 'portrait consistency',
      refImages: [{ blob: refBlob, mime: 'image/png' }],
      params: { n: 3 },
    })
    expect(typeof lastInput().subject_reference).toBe('string')
    expect(lastInput().number_of_images).toBe(3)

    // Keep repOfficial used check
    expect(resolveProtocol(repOfficial)).toBe('replicate')
  })

  it('binds vendor inbound RequestHooks by channel protocol so custom reverse-proxy domains get full vendor diagnostics and filtering', async () => {
    // 1) xAI custom proxy: 429 hits xAI 6 RPS diagnostic + respect_moderation:false is filtered
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ code: 'Too many requests', error: 'rate limit' }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '7' },
        }),
      ),
    )
    const xaiProxy = makeProvider({
      protocol: 'xai',
      baseURL: 'https://my-gateway.example.com/xai/v1',
      apiKey: 'xai-proxy-key',
    })
    await expect(
      generateImages({
        provider: xaiProxy,
        model: 'grok-imagine-image-2.0',
        prompt: 'proxy 429',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/6 RPS/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: [
              { url: 'https://img.example.com/blocked.jpg', respect_moderation: false },
              { url: 'https://img.example.com/ok.jpg', respect_moderation: true },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const xaiRes = await generateImages({
      provider: xaiProxy,
      model: 'grok-imagine-image-2.0',
      prompt: 'proxy moderation filter',
      refImages: [],
      params: {},
    })
    expect(xaiRes.images).toEqual([{ kind: 'url', value: 'https://img.example.com/ok.jpg' }])

    // 2) BFL custom proxy: 402 hits BFL credits diagnostic
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ detail: 'Insufficient credits' }), {
          status: 402,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const bflProxy = makeProvider({
      protocol: 'bfl',
      baseURL: 'https://my-gateway.example.com/bfl/v1',
      apiKey: 'bfl-proxy-key',
    })
    await expect(
      generateImages({
        provider: bflProxy,
        model: 'flux-2-pro',
        prompt: 'proxy 402',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/BFL.*credits|1 credit = \$0\.01/i)

    // 3) DashScope custom proxy: 401 hits DashScope InvalidApiKey region/workspace diagnostic
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ message: 'bad key' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const dashProxy = makeProvider({
      protocol: 'dashscope',
      baseURL: 'https://my-gateway.example.com/dash/api/v1',
      apiKey: 'sk-dash-proxy',
    })
    await expect(
      generateImages({
        provider: dashProxy,
        model: 'qwen-image-3.0-pro',
        prompt: 'proxy 401',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/阿里百炼鉴权失败|DashScope authentication failed/)

    // 4) Volcengine Ark / Seedream custom proxy: 401 hits Ark AuthenticationError diagnostic
    const arkProxy = makeProvider({
      protocol: 'volcengine',
      baseURL: 'https://my-gateway.example.com/ark/api/v3',
      apiKey: 'ark-proxy-key',
    })
    await expect(
      generateImages({
        provider: arkProxy,
        model: 'doubao-seedream-5-0-pro-260128',
        prompt: 'proxy 401',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/火山方舟|Volcengine Ark/)

    // 5) Google Gemini custom proxy: 403 hits Google PERMISSION_DENIED + thought:true draft is skipped
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'denied' } }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const gemProxy = makeProvider({
      protocol: 'google-gemini',
      baseURL: 'https://my-gateway.example.com/gemini/v1beta',
      apiKey: 'gem-proxy-key',
    })
    await expect(
      generateImages({
        provider: gemProxy,
        model: 'gemini-nano-banana-3',
        prompt: 'proxy 403',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/Google Gemini API 权限拒绝|PERMISSION_DENIED/)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, inlineData: { mimeType: 'image/png', data: 'RFJBRlQ=' } },
                    { inlineData: { mimeType: 'image/png', data: 'RklOQUw=' } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const gemRes = await generateImages({
      provider: gemProxy,
      model: 'gemini-nano-banana-3',
      prompt: 'skip thought draft on proxy',
      refImages: [],
      params: {},
    })
    expect(gemRes.images).toEqual([{ kind: 'dataUrl', value: 'data:image/png;base64,RklOQUw=' }])

    // 6) Replicate custom proxy: 402 hits Replicate billing diagnostic
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ detail: 'Payment required' }), {
          status: 402,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const repCustomProxy = makeProvider({
      protocol: 'replicate',
      baseURL: 'https://my-gateway.example.com/rep/v1',
      apiKey: 'custom-token',
    })
    await expect(
      generateImages({
        provider: repCustomProxy,
        model: 'black-forest-labs/flux-2-pro',
        prompt: 'proxy 402',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/Replicate.*402|replicate\.com\/account\/billing/i)

    // 7) fal.ai custom proxy: 401 hits fal.ai Key diagnostic
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ detail: 'Invalid key' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )
    const falCustomProxy = makeProvider({
      protocol: 'fal',
      baseURL: 'https://my-gateway.example.com/fal-proxy',
      apiKey: 'fal-proxy-key',
    })
    await expect(
      generateImages({
        provider: falCustomProxy,
        model: 'fal-ai/flux-2/klein/9b',
        prompt: 'proxy 401',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/Authorization: Key \$FAL_KEY/)
  })

  it('enforces Phase 3 five-in-one IsolatedModelSpec: lean per-spec flat defaults (zero zombie keys), explicit priority ordering, and spec-owned sanitizePatch/summarize', () => {
    const openai = makeProvider({ protocol: 'openai-images', baseURL: 'https://api.openai.com/v1' })
    const bfl = makeProvider({ protocol: 'bfl', baseURL: 'https://api.bfl.ai/v1' })
    const dash = makeProvider({
      protocol: 'dashscope',
      baseURL: 'https://dashscope.aliyuncs.com/api/v1',
    })
    const recraft = makeProvider({
      protocol: 'recraft',
      baseURL: 'https://external.api.recraft.ai/v1',
    })

    // 1) Lean per-spec defaults: zero cross-family zombie keys!
    const dalle3 = getModelParamSchema(openai, 'dall-e-3')
    expect(Object.keys(dalle3.defaults).sort()).toEqual(['n', 'quality', 'size', 'style'])
    expect('bflDilatePixels' in dalle3.defaults).toBe(false)
    expect('mtSourceLang' in dalle3.defaults).toBe(false)
    expect('klingSkill' in dalle3.defaults).toBe(false)
    expect('complexity' in dalle3.defaults).toBe(false)

    const flux31 = getModelParamSchema(bfl, 'flux-3.1-image')
    expect(Object.keys(flux31.defaults).length).toBeLessThanOrEqual(8)
    expect('svgModel' in flux31.defaults).toBe(false)
    expect('imagenEditMode' in flux31.defaults).toBe(false)
    expect('wanxEditFunction' in flux31.defaults).toBe(false)

    const unadapted = getModelParamSchema(openai, 'brand-new-unknown-model-x')
    expect(unadapted.adapted).toBe(false)
    expect(unadapted.defaults).toEqual({ extraOptions: '' })

    // 2) Explicit priority ordering: specific protocol/model specs outrank broader catch-alls
    const dashKlingLong = findIsolatedModelSpec(dash, 'kling-v4-long-image-generation')
    expect(dashKlingLong.spec?.id).toBe('dashscope:kling-long-image')
    expect(dashKlingLong.spec?.priority).toBeGreaterThan(50)

    const bflFlux31 = findIsolatedModelSpec(bfl, 'flux-3.1-image')
    const bflFluxPro = findIsolatedModelSpec(bfl, 'flux-pro')
    expect((bflFlux31.spec?.priority ?? 0) > (bflFluxPro.spec?.priority ?? 0)).toBe(true)

    // 3) Spec-owned sanitizePatch & summarize delegated cleanly through registry
    const recraftV4 = getModelParamSchema(recraft, 'recraftv4_pro')
    expect(
      sanitizeModelParamsPatch(recraftV4, { ...recraftV4.defaults, recraftRefMode: 'style_ref' }, { zdr: true }),
    ).toEqual({ zdr: true, recraftRefMode: '' })

    const qwenMt = getModelParamSchema(dash, 'qwen-mt-image-2.0')
    expect(
      summarizeModelParams(qwenMt, { ...qwenMt.defaults, mtSourceLang: 'zh', mtTargetLang: 'ja', dashscopeAsync: true }),
    ).toMatch(/zh→ja/)

    expect(
      summarizeModelParams(flux31, { ...flux31.defaults, bflMode: 'high', bflGrounding: 'on' }),
    ).toMatch(/High.*Ground:on/)
  })

  it('strictly enforces Chapter 12 (Recraft Native) contracts across 21 models, 22 endpoints, CORS, size tables, 137 preset styles, text_layout, controls, multipart responses, and mixed JSON/text errors', async () => {
    const png1x1 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
      0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
      0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00,
      0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ])
    const refBlob = new Blob([png1x1], { type: 'image/png' })
    const maskBlob = new Blob([png1x1], { type: 'image/png' })
    const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"/>'], {
      type: 'image/svg+xml',
    })
    const recraftProxy = makeProvider({
      protocol: 'recraft',
      baseURL: 'https://recraft-proxy.example.com/v1',
      apiKey: 'rc-secret-token',
    })

    // 1) §12.1 CORS classification, CDN URL detection, quick template, & complete 21 curated models
    expect(isRecraftUrl('https://external.api.recraft.ai/v1/images/generations')).toBe(true)
    expect(isRecraftUrl('https://recraft-proxy.example.com/v1')).toBe(false)
    expect(isRecraftCdnUrl('https://img.recraft.ai/signed/abc.webp')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://external.api.recraft.ai/v1')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://recraft-proxy.example.com/v1')).toBe(false)
    expect(PROTOCOLS.find((p) => p.id === 'recraft')?.corsStatus).toBe('blocked')
    expect(PROVIDER_QUICK_TEMPLATES.some((t) => t.protocol === 'recraft')).toBe(true)
    expect(CURATED_MODELS.recraft).toHaveLength(21)
    expect(CURATED_MODELS.recraft).toEqual(
      expect.arrayContaining([
        'recraftv4_1_flash_v2',
        'recraftv4_1_utility_vector',
        'recraftv4_1_utility_pro_vector',
        'recraftv4_styles_vector',
        'recraftv4_styles_pro_vector',
      ]),
    )
    expect(resolveModelsEndpoint(recraftProxy)).toBe('')

    // 2) §12.2.1 & §12.3.4 Complete model normalization (32 TransformModels + legacy aliases) & exact preset style counts (66 / 23 / 27 / 21)
    expect(normalizeRecraftNativeModel('recraftv4_1_flash')).toBe('recraftv4_1_flash_v2')
    expect(normalizeRecraftNativeModel('recraftv4_1_flash_v2_raster')).toBe('recraftv4_1_flash_v2')
    expect(normalizeRecraftNativeModel('recraftv4_1_utility_pro_raster')).toBe('recraftv4_1_utility_pro')
    expect(normalizeRecraftNativeModel('recraft20b')).toBe('recraftv2')
    expect(normalizeRecraftNativeModel('recraft20b_svg')).toBe('recraftv2_vector')
    expect(RECRAFT_V3_RASTER_STYLE_NAMES).toHaveLength(66)
    expect(RECRAFT_V3_RASTER_STYLE_NAMES[0]).toBe('Recraft V3 Raw')
    expect(RECRAFT_V3_VECTOR_STYLE_NAMES).toHaveLength(23)
    expect(RECRAFT_V2_RASTER_STYLE_NAMES).toHaveLength(27)
    expect(RECRAFT_V2_VECTOR_STYLE_NAMES).toHaveLength(21)
    expect(RECRAFT_V2_VECTOR_STYLE_NAMES).toContain('Icon')
    expect(RECRAFT_V3_VECTOR_STYLE_NAMES).not.toContain('Icon')

    // 3) §12.3.3 Exact tier WxH size tables (1K=14, 2K Pro=14, V2/V3=15 incl. 1707x1024; vector rejects WxH)
    expect(RECRAFT_1K_PIXEL_SIZES).toHaveLength(14)
    expect(RECRAFT_2K_PRO_PIXEL_SIZES).toHaveLength(14)
    expect(RECRAFT_V2_V3_PIXEL_SIZES).toHaveLength(15)
    expect(getAllowedRecraftPixelSizes('recraftv4_1_vector')).toEqual([])
    expect(validateRecraftSizeForModel('1344x768', 'recraftv4_1').ok).toBe(true)
    expect(validateRecraftSizeForModel('2048x2048', 'recraftv4_1').ok).toBe(false)
    expect(validateRecraftSizeForModel('2688x1536', 'recraftv4_1_pro').ok).toBe(true)
    expect(validateRecraftSizeForModel('1024x1024', 'recraftv4_1_pro').ok).toBe(false)
    expect(validateRecraftSizeForModel('1707x1024', 'recraftv3').ok).toBe(true)
    expect(validateRecraftSizeForModel('1820x1024', 'recraftv3').ok).toBe(true)
    expect(validateRecraftSizeForModel('1820x1024', 'recraftv4_1').ok).toBe(false)
    expect(validateRecraftSizeForModel('1024x1024', 'recraftv4_1_vector').ok).toBe(false)
    expect(validateRecraftSizeForModel('14:10', 'recraftv4_1_vector').ok).toBe(true)
    expect(validateRecraftSizeForModel('21:9', 'recraftv4_1').ok).toBe(false)

    // 4) §12.3.5 controls.colors weight rules & V3 text_layout strict character-set validation
    expect(
      validateRecraftColorPalette([
        { rgb: [41, 98, 255], weight: 0.6 },
        { rgb: [255, 255, 255], weight: 0.4 },
      ]).ok,
    ).toBe(true)
    expect(
      validateRecraftColorPalette([
        { rgb: [41, 98, 255], weight: 0.6 },
        { rgb: [255, 255, 255] },
      ]).ok,
    ).toBe(false)
    expect(
      validateRecraftColorPalette([
        { rgb: [41, 98, 255], weight: 0.7 },
        { rgb: [255, 255, 255], weight: 0.5 },
      ]).ok,
    ).toBe(false)
    expect(
      parseRecraftTextLayout('[{"text":"RECRAFT","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]').ok,
    ).toBe(true)
    // Lowercase a-z (official docs erratum "Recraft") & spaces must be rejected
    expect(
      parseRecraftTextLayout('[{"text":"Recraft","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]').ok,
    ).toBe(false)
    expect(
      parseRecraftTextLayout('[{"text":"HELLO WORLD","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]').ok,
    ).toBe(false)
    expect(
      parseRecraftTextLayout('[{"text":"HELLO","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3]]}]').ok,
    ).toBe(false)
    expect(parseRecraftOutpaintExpand('256,256,0,128')).toEqual({
      ok: true,
      values: { expand_left: 256, expand_right: 256, expand_top: 0, expand_bottom: 128 },
    })
    expect(parseRecraftOutpaintExpand('5000,0,0,0').ok).toBe(false)

    // 5) §12.3.1 & §12.3.6–12.3.7 Tool specs, promptless task detection, & sanitizePatch mutexes
    const toolVecSchema = getModelParamSchema(recraftProxy, 'recraft/vectorize')
    expect(toolVecSchema.specId).toBe('recraft:tools')
    expect(toolVecSchema.formats.map((f) => f.value)).toEqual(['svg'])
    expect(supportsPromptlessTask('recraft/vectorize', {})).toBe(true)
    expect(supportsPromptlessTask('recraftv4_1', { recraftRefMode: 'variate' })).toBe(true)
    expect(supportsPromptlessTask('recraftv4_1', { recraftRefMode: 'crisp_upscale' })).toBe(true)
    expect(resolveImageEndpoint(recraftProxy, 'recraft/vectorize', true)).toBe(
      'https://recraft-proxy.example.com/v1/images/vectorize',
    )
    expect(
      resolveImageEndpoint(recraftProxy, 'recraftv3', true, { recraftAction: 'replace_background' }),
    ).toBe('https://recraft-proxy.example.com/v1/images/replaceBackground')

    const v3Schema = getModelParamSchema(recraftProxy, 'recraftv3')
    expect(v3Schema.controls.map((c) => c.key)).toEqual(
      expect.arrayContaining(['recraftArtisticLevel', 'recraftNoText', 'recraftTextLayout', 'recraftOutpaintExpand']),
    )
    // Outpaint size vs expand_* mutex in sanitizePatch
    expect(
      sanitizeModelParamsPatch(
        v3Schema,
        { ...v3Schema.defaults, recraftRefMode: 'outpaint', ratio: '16:9', size: '1820x1024' },
        { recraftOutpaintExpand: '256,256,0,0' },
      ),
    ).toEqual({ recraftOutpaintExpand: '256,256,0,0', size: '', ratio: 'auto' })
    const v2Schema = getModelParamSchema(recraftProxy, 'recraftv2')
    expect(v2Schema.controls.map((c) => c.key)).not.toContain('recraftTextLayout')
    expect(v2Schema.controls.map((c) => c.key)).not.toContain('recraftArtisticLevel')

    // 6) Upfront guards: prompt length, jpg outputFormat, style_id vs style_refs mutex, /generations/raster & /vector cross-type,
    //    V4 Styles required style, V3-only outpaint/replaceBackground, outpaint mutex, style_ref SVG & >10 & >64MB, crispUpscale >=32px
    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv3',
        prompt: 'A'.repeat(1001),
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/1,000|1000/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_1',
        prompt: 'A'.repeat(10001),
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/10,000|10000/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_1',
        prompt: 'no jpg output',
        refImages: [],
        params: { outputFormat: 'jpeg' },
      }),
    ).rejects.toThrow(/webp.*png|jpg\/jpeg/i)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_styles',
        prompt: 'style mutex',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { recraftRefMode: 'style_ref', styleId: '229b2a75-05e4-4580-85f9-b47ee521a00d' },
      }),
    ).rejects.toThrow(/style_id.*style_reference_urls|互斥/)

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'recraft',
          baseURL: 'https://recraft-proxy.example.com/v1/images/generations/raster',
        }),
        model: 'recraftv4_1_vector',
        prompt: 'vector on raster endpoint',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/generations\/raster/)

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'recraft',
          baseURL: 'https://recraft-proxy.example.com/v1/images/generations/vector',
        }),
        model: 'recraftv4_1',
        prompt: 'raster on vector endpoint',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/generations\/vector/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_1',
        prompt: 'V4 outpaint rejected',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { recraftRefMode: 'outpaint', ratio: '16:9' },
      }),
    ).rejects.toThrow(/recraftv3/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv3',
        prompt: 'outpaint size + expand mutex',
        refImages: [{ blob: refBlob, mime: 'image/png' }],
        params: { recraftRefMode: 'outpaint', ratio: '16:9', recraftOutpaintExpand: '128,128,0,0' },
      }),
    ).rejects.toThrow(/size.*expand_|互斥/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv3',
        prompt: 'outpaint > 4096px',
        refImages: [{ blob: refBlob, mime: 'image/png', width: 3000, height: 3000 }],
        params: { recraftRefMode: 'outpaint', recraftOutpaintExpand: '1000,500,0,0' },
      }),
    ).rejects.toThrow(/4096/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_styles',
        prompt: 'svg rejected in style refs',
        refImages: [{ blob: svgBlob, mime: 'image/svg+xml' }],
        params: { recraftRefMode: 'style_ref' },
      }),
    ).rejects.toThrow(/PNG \/ JPG \/ WEBP/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv4_styles',
        prompt: 'too many style refs',
        refImages: Array.from({ length: 11 }, () => ({ blob: refBlob, mime: 'image/png' })),
        params: { recraftRefMode: 'style_ref' },
      }),
    ).rejects.toThrow(/10/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraft/vectorize',
        prompt: '',
        refImages: [{ blob: svgBlob, mime: 'image/svg+xml' }],
        params: {},
      }),
    ).rejects.toThrow(/PNG \/ JPG \/ WEBP/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraft/crisp-upscale',
        prompt: '',
        refImages: [{ blob: refBlob, mime: 'image/png', width: 16, height: 512 }],
        params: {},
      }),
    ).rejects.toThrow(/32/)

    await expect(
      generateImages({
        provider: recraftProxy,
        model: 'recraftv3_vector',
        prompt: 'Icon is V2 Vector only',
        refImages: [],
        params: { style: 'Icon' },
      }),
    ).rejects.toThrow(/Icon/)

    // 7) Full wire execution across generation, V3 text_layout + artistic_level + no_text, outpaint, replaceBackground,
    //    generateBackground, variateImage, eraseRegion, vectorize, removeBackground (SVG <256px allowed), crispUpscale (>=32px),
    //    creativeUpscale, enhance, multipart/form-data response parsing, and all 7 styles/prompts/users endpoints
    const sent: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method || 'POST'
        const headers = (init?.headers as Record<string, string>) || {}
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
        sent.push({ url, method, headers, body })

        // Multipart low-latency response (§12.4.3)
        if (body?.response_format === 'multipart') {
          const boundary = 'recraft-test-boundary'
          const enc = new TextEncoder()
          const metaPart = JSON.stringify({
            created: 1759140000,
            credits: 7,
            data: [{ image_id: 'img-mp-001' }],
          })
          const head1 = enc.encode(
            `--${boundary}\r\nContent-Disposition: form-data; name="response"\r\nContent-Type: application/json\r\n\r\n${metaPart}\r\n` +
              `--${boundary}\r\nContent-Disposition: form-data; name="img-mp-001"\r\nContent-ID: <img-mp-001>\r\nContent-Type: image/png\r\n\r\n`,
          )
          const tail = enc.encode(`\r\n--${boundary}--\r\n`)
          const combined = new Uint8Array(head1.length + png1x1.length + tail.length)
          combined.set(head1, 0)
          combined.set(png1x1, head1.length)
          combined.set(tail, head1.length + png1x1.length)
          return new Response(combined, {
            status: 200,
            headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
          })
        }

        // Single-image ProcessImageResponse (§12.4.2)
        if (/\/images\/(?:eraseRegion|vectorize|removeBackground|crispUpscale|creativeUpscale|enhance)$/.test(url)) {
          return new Response(
            JSON.stringify({
              created: 1759140001,
              credits: 10,
              image: { image_id: 'proc-001', url: `https://img.recraft.ai/proc/${url.split('/').pop()}.webp` },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // Style & helper endpoints (§12.3.8)
        if (url.endsWith('/styles') && method === 'POST') {
          return new Response(
            JSON.stringify({
              id: '229b2a75-05e4-4580-85f9-b47ee521a00d',
              style: 'any',
              creation_time: '2026-12-01T00:00:00Z',
              is_private: true,
              credits: 5,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/styles') && method === 'GET') {
          return new Response(
            JSON.stringify({
              styles: [{ id: 's-1', style: 'any', creation_time: '2026-12-01T00:00:00Z', is_private: true }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/styles/basic') && method === 'GET') {
          return new Response(
            JSON.stringify({
              styles: [{ style_id: 'basic-1', style: 'Photorealism', model: 'recraftv3' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (/\/styles\/[^/]+$/.test(url) && method === 'GET') {
          return new Response(
            JSON.stringify({ id: 's-1', style: 'any', creation_time: '2026-12-01T00:00:00Z', is_private: true }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (/\/styles\/[^/]+$/.test(url) && method === 'DELETE') {
          return new Response(JSON.stringify({}), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/prompts/enhance') && method === 'POST') {
          return new Response(
            JSON.stringify({ enhanced_prompt: 'Enhanced editorial ceramic teapot' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/users/me') && method === 'GET') {
          return new Response(
            JSON.stringify({ id: 'u-001', credits: 1500, email: 'admin@atelier.local' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }

        // Standard GenerateImageResponse (§12.4.1)
        return new Response(
          JSON.stringify({
            created: 1759140000,
            credits: body?.style_reference_urls ? 40 : 35,
            ...(body?.style_reference_urls ? { style_id: 'new-style-uuid-123' } : {}),
            data: [{ image_id: 'gen-001', url: 'https://img.recraft.ai/gen/out.webp' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    // 7a) V4.1 Flash V2 legacy alias warning + multipart low-latency response parsing + upscale4mp
    const mpRes = await generateImages({
      provider: recraftProxy,
      model: 'recraftv4_1_flash',
      prompt: 'Minimalist ceramic teapot',
      refImages: [],
      params: {
        ratio: '16:9',
        responseFormat: 'multipart',
        recraftUpscale: 'upscale4mp',
        zdr: false,
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv4_1_flash_v2',
      size: '16:9',
      response_format: 'multipart',
      upscale: 'upscale4mp',
      zdr: false,
    })
    expect(mpRes.images).toHaveLength(1)
    expect(mpRes.images[0].kind).toBe('dataUrl')
    expect(mpRes.images[0].value).toMatch(/^data:image\/png;base64,/)
    expect(mpRes.warnings?.some((w) => w.includes('recraftv4_1_flash_v2'))).toBe(true)
    expect(extractRecraftMetadataSummary(mpRes.raw)).toEqual({
      responseType: 'generate',
      created: 1759140000,
      credits: 7,
      costUsd: 0.007,
      styleId: null,
      imageIds: ['img-mp-001'],
    })

    // 7b) V4 Styles dynamic style_reference_urls returns style_id warning + explicit zdr: false + weighted controls.colors
    const styleGenRes = await generateImages({
      provider: recraftProxy,
      model: 'recraftv4_styles',
      prompt: 'Brand packaging',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: {
        recraftRefMode: 'style_ref',
        styleMatch: 'precise',
        zdr: false,
        paletteColors: '#2962FF:0.7, #FFFFFF:0.3',
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv4_styles',
      style_match: 'precise',
      zdr: false,
      controls: {
        colors: [
          { rgb: [41, 98, 255], weight: 0.7 },
          { rgb: [255, 255, 255], weight: 0.3 },
        ],
      },
    })
    expect(styleGenRes.warnings?.some((w) => w.includes('new-style-uuid-123'))).toBe(true)
    expect(extractRecraftMetadataSummary(styleGenRes.raw)).toMatchObject({
      credits: 40,
      costUsd: 0.04,
      styleId: 'new-style-uuid-123',
    })

    // 7c) V3 generation with text_layout + controls.artistic_level + controls.no_text + Recraft V3 Raw
    await generateImages({
      provider: recraftProxy,
      model: 'recraftv3',
      prompt: 'Vintage poster with RECRAFT title',
      refImages: [],
      params: {
        style: 'Recraft V3 Raw',
        recraftArtisticLevel: 4,
        recraftNoText: false,
        recraftTextLayout: '[{"text":"RECRAFT","bbox":[[0.1,0.1],[0.9,0.1],[0.9,0.3],[0.1,0.3]]}]',
        negativePrompt: 'blurry',
      },
    })
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv3',
      style: 'Recraft V3 Raw',
      negative_prompt: 'blurry',
      controls: { artistic_level: 4, no_text: false },
      text_layout: [{ text: 'RECRAFT', bbox: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.3], [0.1, 0.3]] }],
    })

    // 7d) V3 outpaint (expand_* + zoom_out_percentage, omits size)
    await generateImages({
      provider: recraftProxy,
      model: 'recraftv3',
      prompt: 'Extend forest horizon',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: {
        recraftRefMode: 'outpaint',
        recraftOutpaintExpand: '256,256,0,0',
        recraftZoomOutPercentage: 20,
      },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/outpaint')
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv3',
      expand_left: 256,
      expand_right: 256,
      expand_top: 0,
      expand_bottom: 0,
      zoom_out_percentage: 20,
    })
    expect((sent.at(-1)!.body as Record<string, unknown>).size).toBeUndefined()

    // 7e) V3 replaceBackground & generateBackground
    await generateImages({
      provider: recraftProxy,
      model: 'recraftv3',
      prompt: 'Sunny beach backdrop',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: { recraftRefMode: 'replace_background' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/replaceBackground')

    await generateImages({
      provider: recraftProxy,
      model: 'recraftv3',
      prompt: 'Marble tabletop',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: { recraftRefMode: 'generate_background' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/generateBackground')
    expect((sent.at(-1)!.body as Record<string, unknown>).mask_url).toMatch(/^data:image\/png;base64,/)

    // 7f) variateImage (promptless, required size, omits prompt)
    await generateImages({
      provider: recraftProxy,
      model: 'recraftv4_1',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: { recraftRefMode: 'variate', ratio: '16:9', n: 2, seed: 99 },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/variateImage')
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv4_1',
      size: '16:9',
      n: 2,
      random_seed: 99,
    })
    expect((sent.at(-1)!.body as Record<string, unknown>).prompt).toBeUndefined()

    // 7g) All 6 single-image ProcessImageResponse endpoints (no model, no prompt, extracts response.image)
    const eraseRes = await generateImages({
      provider: recraftProxy,
      model: 'recraft/erase-region',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      markup: { blob: maskBlob, mime: 'image/png' },
      params: { outputFormat: 'png' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/eraseRegion')
    expect((sent.at(-1)!.body as Record<string, unknown>).model).toBeUndefined()
    expect(eraseRes.images).toEqual([{ kind: 'url', value: 'https://img.recraft.ai/proc/eraseRegion.webp' }])
    expect(extractRecraftMetadataSummary(eraseRes.raw).responseType).toBe('process')

    const vecRes = await generateImages({
      provider: recraftProxy,
      model: 'recraft/vectorize',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: { recraftVectorizeVersion: 'v1_pro', recraftShapeStacking: 'cut_out' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/vectorize')
    expect(sent.at(-1)!.body).toMatchObject({ version: 'v1_pro', shape_stacking: 'cut_out' })
    expect((sent.at(-1)!.body as Record<string, unknown>).image_format).toBeUndefined()
    expect(vecRes.requestedFormat).toBe('svg')

    // removeBackground allows SVG even when < 256px & omits image_format
    await generateImages({
      provider: recraftProxy,
      model: 'recraft/remove-background',
      prompt: '',
      refImages: [{ blob: svgBlob, mime: 'image/svg+xml', width: 128, height: 128 }],
      params: { outputFormat: 'png' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/removeBackground')
    expect((sent.at(-1)!.body as Record<string, unknown>).image_format).toBeUndefined()

    // crispUpscale allows min side >= 32px
    await generateImages({
      provider: recraftProxy,
      model: 'recraft/crisp-upscale',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 48, height: 64 }],
      params: { outputFormat: 'webp' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/crispUpscale')

    await generateImages({
      provider: recraftProxy,
      model: 'recraft/creative-upscale',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: {},
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/creativeUpscale')

    await generateImages({
      provider: recraftProxy,
      model: 'recraft/enhance',
      prompt: '',
      refImages: [{ blob: refBlob, mime: 'image/png', width: 512, height: 512 }],
      params: { recraftRefinement: 'subtle' },
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/images/enhance')
    expect(sent.at(-1)!.body).toMatchObject({ refinement: 'subtle' })

    // 7h) All 7 style management & helper endpoints (§12.3.8)
    const createdStyle = await createRecraftStyle(recraftProxy, {
      model: 'recraftv4_1',
      imageUrls: ['https://example.com/ref1.png'],
      imageWeights: [1],
      match: 'precise',
      style: 'any',
    })
    expect(sent.at(-1)!.url).toBe('https://recraft-proxy.example.com/v1/styles')
    expect(sent.at(-1)!.body).toMatchObject({
      model: 'recraftv4_1',
      match: 'precise',
      style: 'any',
      image_weights: [1],
    })
    // Field name must be `match` (never `style_match`) on POST /v1/styles
    expect((sent.at(-1)!.body as Record<string, unknown>).style_match).toBeUndefined()
    expect(createdStyle.credits).toBe(5)

    await expect(
      createRecraftStyle(recraftProxy, { model: 'recraftv4_1_flash_v2', imageUrls: ['https://example.com/a.png'] }),
    ).rejects.toThrow(/Flash V2/)
    await expect(
      createRecraftStyle(recraftProxy, {
        model: 'recraftv4_1',
        sourceStyles: ['229b2a75-05e4-4580-85f9-b47ee521a00d'],
      }),
    ).rejects.toThrow(/source_styles/)
    await expect(
      createRecraftStyle(recraftProxy, {
        model: 'recraftv4_1_vector',
        imageUrls: ['https://example.com/a.png'],
        style: 'any',
      }),
    ).rejects.toThrow(/any/)

    expect((await listRecraftStyles(recraftProxy)).styles).toHaveLength(1)
    expect((await getRecraftStyle(recraftProxy, 's-1')).id).toBe('s-1')
    expect(await deleteRecraftStyle(recraftProxy, 's-1')).toEqual({})
    expect((await listRecraftBasicStyles(recraftProxy)).styles[0].style).toBe('Photorealism')

    const enhanced = await enhanceRecraftPrompt(recraftProxy, { prompt: 'teapot', zdr: true })
    expect(enhanced.enhanced_prompt).toContain('teapot')
    await expect(
      enhanceRecraftPrompt(recraftProxy, { prompt: 'X'.repeat(2001) }),
    ).rejects.toThrow(/2,000|2000/)

    const me = await getRecraftUserMe(recraftProxy)
    expect(me).toMatchObject({ id: 'u-001', credits: 1500 })

    // 8) §12.4.4 Mixed application/json & text/plain HTTP error diagnostics even over custom reverse proxy
    const assertProxyError = async (
      status: number,
      contentType: string,
      bodyText: string,
      pattern: RegExp,
    ) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(bodyText, { status, headers: { 'content-type': contentType } })),
      )
      await expect(
        generateImages({
          provider: recraftProxy,
          model: 'recraftv4_1',
          prompt: 'error test',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(pattern)
    }

    await assertProxyError(
      400,
      'application/json',
      JSON.stringify({ code: 'not_enough_credits', message: '' }),
      /not_enough_credits|余额不足|1,000/,
    )
    await assertProxyError(
      400,
      'application/json',
      JSON.stringify({ code: 'prompt_is_improper', message: 'blocked' }),
      /prompt_is_improper|安全审查/,
    )
    await assertProxyError(
      400,
      'application/json',
      JSON.stringify({ code: 'invalid_request_parameter', message: 'bad size' }),
      /invalid_request_parameter/,
    )
    await assertProxyError(400, 'text/plain', 'invalid json syntax', /text\/plain|无法解析/)
    await assertProxyError(401, 'text/plain', 'request unauthorized', /401|RECRAFT_API_TOKEN/)
    await assertProxyError(404, 'text/plain', '404 page not found', /404|imageToImage/)
    await assertProxyError(
      429,
      'application/json',
      JSON.stringify({ code: 'rate_limit_exceeded', message: 'too many requests, try again later' }),
      /rate_limit_exceeded|100.*5|Retry-After/,
    )
    await assertProxyError(
      500,
      'text/plain',
      'internal error, error_id: rc-err-9981',
      /rc-err-9981/,
    )

    // 9) §12.1 CDN signed URL 24h expiry diagnostic in toBlob
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('expired', { status: 404 })),
    )
    await expect(
      toBlob({ kind: 'url', value: 'https://img.recraft.ai/signed/expired.webp' }),
    ).rejects.toThrow(/24/)
  })

  it('aligns Microsoft Foundry / MAI-Image Native (Ch 13) endpoints, auth, lifecycle guards, pixel tables, multipart edits, usage, errors, and 3rd-party gateways', async () => {
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: 'image/png',
    })
    const jpgBlob = new Blob([new Uint8Array([255, 216, 255, 224])], {
      type: 'image/jpeg',
    })
    const webpBlob = new Blob([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])], {
      type: 'image/webp',
    })

    // 1) §13.1 Metadata, CORS, quick template, Project URL stripping, auto protocol & auth headers
    expect(PROTOCOLS.find((p) => p.id === 'microsoft-mai')?.corsStatus).toBe('blocked')
    expect(PROVIDER_QUICK_TEMPLATES.some((t) => t.protocol === 'microsoft-mai')).toBe(true)
    expect(CURATED_MODELS['microsoft-mai']).toEqual([
      'MAI-Image-2.7-Flash',
      'MAI-Image-2.7',
      'MAI-Image-2.6-Flash',
      'MAI-Image-2.6',
    ])
    expect(CURATED_MODELS.openrouter).toContain('microsoft/mai-image-2.7-flash')
    expect(CURATED_MODELS.openrouter).toContain('microsoft/mai-image-2.6-flash')
    expect(CURATED_MODELS.fal).toContain('microsoft/mai-image-2.7-flash/text-to-image')

    expect(isMicrosoftFoundryUrl('https://my-res.services.ai.azure.com/api/projects/demo')).toBe(true)
    expect(isKnownCorsBlockedOfficialUrl('https://my-res.services.ai.azure.com/mai/v1/images/generations')).toBe(
      true,
    )
    expect(isMicrosoftMaiEndpointUrl('https://proxy.example.com/mai/v1/images/edits')).toBe(true)
    expect(
      resolveProtocol(
        makeProvider({
          protocol: 'auto',
          baseURL: 'https://proxy.example.com/mai/v1/images/generations',
        }),
      ),
    ).toBe('microsoft-mai')

    // Project URL & Azure OpenAI path stripping
    expect(
      normalizeMicrosoftMaiBaseUrl('https://my-res.services.ai.azure.com/api/projects/my-proj'),
    ).toBe('https://my-res.services.ai.azure.com')
    expect(
      normalizeMicrosoftMaiBaseUrl('https://my-res.services.ai.azure.com/openai/v1/images/generations'),
    ).toBe('https://my-res.services.ai.azure.com')
    expect(
      normalizeMicrosoftMaiBaseUrl('https://proxy.example.com/azure-mai/api/projects/demo'),
    ).toBe('https://proxy.example.com/azure-mai')

    const foundryProjectProvider = makeProvider({
      protocol: 'microsoft-mai',
      baseURL: 'https://my-res.services.ai.azure.com/api/projects/proj1?foo=1&api-version=preview',
      apiKey: 'foundry-secret-key-123',
    })
    expect(resolveImageEndpoint(foundryProjectProvider, 'MAI-Image-2.7-Flash', false)).toBe(
      'https://my-res.services.ai.azure.com/mai/v1/images/generations?api-version=preview',
    )
    expect(resolveImageEndpoint(foundryProjectProvider, 'MAI-Image-2.7-Flash', true)).toBe(
      'https://my-res.services.ai.azure.com/mai/v1/images/edits?api-version=preview',
    )
    expect(resolveModelsEndpoint(foundryProjectProvider)).toBe('')

    // Auto auth header: Foundry API Key -> api-key; Entra ID JWT -> Authorization: Bearer
    expect(buildAuthHeaders(foundryProjectProvider)).toEqual({
      'api-key': 'foundry-secret-key-123',
    })
    const fakeEntraJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJhdWQiOiJodHRwczovL2NvZ25pdGl2ZXNlcnZpY2VzLmF6dXJlLmNvbSJ9.signature_bytes_xyz'
    expect(
      buildAuthHeaders(
        makeProvider({
          protocol: 'microsoft-mai',
          baseURL: 'https://proxy.example.com/azure-mai',
          apiKey: fakeEntraJwt,
        }),
      ),
    ).toEqual({
      Authorization: `Bearer ${fakeEntraJwt}`,
    })

    // 2) §13.2 Model classification, lean isolated schemas, and custom Foundry deployment name
    expect(classifyMicrosoftMaiModel('MAI-Image-2.7-Flash')).toMatchObject({
      generation: '2.7',
      isFlash: true,
      retired: false,
      supportsBackground: true,
      maxTotalPixels: 4_194_304,
    })
    expect(classifyMicrosoftMaiModel('MAI-Image-2.6')).toMatchObject({
      generation: '2.6',
      retired: false,
      supportsBackground: false,
      maxTotalPixels: 2_359_296,
    })
    expect(classifyMicrosoftMaiModel('MAI-Image-2.5-Pro').retired).toBe(true)
    expect(classifyMicrosoftMaiModel('MAI-Image-2e').retired).toBe(true)
    expect(classifyMicrosoftMaiModel('MAI-Image-2').retired).toBe(true)
    expect(classifyMicrosoftMaiModel('MAI-Image-1').consumerOnly).toBe(true)

    const maiProxy = makeProvider({
      protocol: 'microsoft-mai',
      baseURL: 'https://proxy.example.com/azure-mai',
      apiKey: 'foundry-key',
    })
    const schema27 = getModelParamSchema(maiProxy, 'MAI-Image-2.7-Flash')
    expect(schema27.specId).toBe('microsoft:mai-image-2.7')
    expect(schema27.resolutions).toEqual(['1k', '1.5k', '2k'])
    expect(schema27.formats).toEqual([])
    expect(schema27.maxCount).toBe(1)
    expect(schema27.controls.some((c) => c.key === 'background')).toBe(true)
    expect(schema27.controls.some((c) => c.key === 'autoAspectRatio')).toBe(true)
    expect(schema27.controls.some((c) => c.key === 'groundingSearch')).toBe(true)
    expect(Object.keys(schema27.defaults).sort()).toEqual(['n', 'ratio', 'resolution'])

    const schema26 = getModelParamSchema(maiProxy, 'MAI-Image-2.6-Flash')
    expect(schema26.specId).toBe('microsoft:mai-image-2.6')
    expect(schema26.resolutions).toEqual(['1k', '1.5k'])
    expect(schema26.controls.some((c) => c.key === 'background')).toBe(false)

    const schemaCustom = getModelParamSchema(maiProxy, 'prod-poster-gen')
    expect(schemaCustom.specId).toBe('microsoft:mai-image-custom')
    expect(schemaCustom.adapted).toBe(true)

    // sanitizePatch strips illegal background="auto" and enforces fal transparent != jpeg
    const sanitizedAutoBg = sanitizeModelParamsPatch(
      schema27,
      { ...DEFAULT_GENERATION_PARAMS },
      { background: 'auto' },
    )
    expect(sanitizedAutoBg.background).toBe('')
    const falMaiSchema = getModelParamSchema(
      makeProvider({ protocol: 'fal', baseURL: 'https://fal.run', apiKey: 'fal-k' }),
      'microsoft/mai-image-2.7-flash/text-to-image',
    )
    const sanitizedFalBg = sanitizeModelParamsPatch(
      falMaiSchema,
      { ...DEFAULT_GENERATION_PARAMS, outputFormat: 'jpeg' },
      { background: 'transparent' },
    )
    expect(sanitizedFalBg.outputFormat).toBe('png')

    // 3) §13.3.2 Calibrated 16px pixel tables, bounds, & output token formula
    expect(MAI_1K_PIXEL_MAP['21:9']).toEqual({ width: 1792, height: 768 })
    expect(MAI_15K_PIXEL_MAP['21:9']).toEqual({ width: 2304, height: 1024 })
    expect(MAI_2K_PIXEL_MAP['4:3']).toEqual({ width: 2352, height: 1760 })
    expect(MAI_2K_PIXEL_MAP['3:4']).toEqual({ width: 1760, height: 2352 })
    expect(MAI_2K_PIXEL_MAP['21:9']).toEqual({ width: 3168, height: 1312 })
    expect(resolveMicrosoftMaiPixelDimensions('16:9', '2k', 4_194_304)).toEqual({
      width: 2720,
      height: 1520,
    })
    expect(resolveMicrosoftMaiPixelDimensions('1:1', '2k', 2_359_296)).toBeNull()

    expect(validateMicrosoftMaiDimensions(512, 1024, 4_194_304).ok).toBe(false)
    const over43 = validateMicrosoftMaiDimensions(2368, 1776, 4_194_304)
    expect(over43.ok).toBe(false)
    if (!over43.ok) expect(over43.reason).toContain('2352')
    const over219 = validateMicrosoftMaiDimensions(3200, 1312, 4_194_304)
    expect(over219.ok).toBe(false)
    if (!over219.ok) expect(over219.reason).toContain('3168')
    const aligned = validateMicrosoftMaiDimensions(1030, 1030, 4_194_304)
    expect(aligned.ok).toBe(true)
    if (aligned.ok) {
      expect(aligned.width).toBe(1024)
      expect(aligned.height).toBe(1024)
      expect(aligned.alignedWarning).toBeTruthy()
    }

    expect(computeMaiOutputTokens(1024, 1024)).toBe(1024)
    expect(computeMaiOutputTokens(1536, 1536)).toBe(2304)
    expect(computeMaiOutputTokens(2048, 2048)).toBe(4096)
    expect(computeMaiOutputTokens(2720, 1520)).toBe(4037)

    // 4) §13.2 & §13.1 Lifecycle guards & Azure OpenAI protocol isolation
    for (const retired of [
      'MAI-Image-2.5',
      'MAI-Image-2.5-Flash',
      'MAI-Image-2.5-Pro',
      'MAI-Image-2e',
      'MAI-Image-2',
      'MAI-Image-1',
    ]) {
      await expect(
        generateImages({
          provider: maiProxy,
          model: retired,
          prompt: 'guard test',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(/退役|下线|消费端|retired|consumer/)
    }

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'microsoft-mai',
          endpointMode: 'full',
          baseURL: 'https://my-res.services.ai.azure.com/openai/v1/images/generations',
          apiKey: 'k',
        }),
        model: 'MAI-Image-2.7-Flash',
        prompt: 'wrong endpoint',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/\/mai\/v1\/images\/\*|\/openai/)

    // 5) §13.3.2 Text-to-image JSON, redirect:'error', blacklist stripping, background guards, auto_aspect_ratio
    const sent: Array<{
      url: string
      init: RequestInit
      body: unknown
      headers: Record<string, string>
    }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input)
        const headers = (init?.headers || {}) as Record<string, string>
        const rawBody = init?.body
        const parsedBody =
          typeof rawBody === 'string'
            ? JSON.parse(rawBody)
            : rawBody instanceof FormData
              ? rawBody
              : rawBody
        sent.push({ url: urlStr, init: init || {}, body: parsedBody, headers })
        return new Response(
          JSON.stringify({
            created: 1780897477,
            size: '2048x2048',
            data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUg==' }],
            usage: {
              num_input_text_tokens: 96,
              num_input_image_tokens: 0,
              num_output_tokens: 4096,
            },
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'apim-request-id': 'apim-req-1301',
            },
          },
        )
      }),
    )

    const t2iRes = await generateImages({
      provider: maiProxy,
      model: 'MAI-Image-2.7-Flash',
      prompt: 'cybernetic calico cat sticker',
      refImages: [],
      params: {
        ratio: '4:3',
        resolution: '2k',
        background: 'transparent',
        groundingSearch: true,
        extraOptions: JSON.stringify({ n: 2, size: '1024x1024', quality: 'hd', seed: 42 }),
      },
    })
    expect(t2iRes.images[0]?.value).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')
    expect(t2iRes.warnings?.some((w) => w.includes('n'))).toBe(true)
    const lastT2i = sent.at(-1)!
    expect(lastT2i.url).toBe('https://proxy.example.com/azure-mai/mai/v1/images/generations')
    expect(lastT2i.init.redirect).toBe('error')
    expect(lastT2i.body).toEqual({
      model: 'MAI-Image-2.7-Flash',
      prompt: 'cybernetic calico cat sticker',
      width: 2352,
      height: 1760,
      background: 'transparent',
      web_grounding: true,
    })

    // background="auto" is dropped cleanly with warning; 2.6 rejects background and 2K
    const autoBgRes = await generateImages({
      provider: maiProxy,
      model: 'MAI-Image-2.7',
      prompt: 'test auto bg drop',
      refImages: [],
      params: { ratio: '1:1', resolution: '1k', background: 'auto' },
    })
    expect((sent.at(-1)!.body as Record<string, unknown>).background).toBeUndefined()
    expect(autoBgRes.warnings?.some((w) => /auto/.test(w))).toBe(true)

    await expect(
      generateImages({
        provider: maiProxy,
        model: 'MAI-Image-2.6',
        prompt: '2.6 no bg',
        refImages: [],
        params: { background: 'transparent' },
      }),
    ).rejects.toThrow(/2\.6|background/)

    await expect(
      generateImages({
        provider: maiProxy,
        model: 'MAI-Image-2.6-Flash',
        prompt: '2.6 no 2k',
        refImages: [],
        params: { ratio: '1:1', resolution: '2k' },
      }),
    ).rejects.toThrow(/2,359,296|1\.5K|2K/)

    // auto_aspect_ratio omits width & height and emits 2.6 cost collapse warning
    const autoArRes = await generateImages({
      provider: maiProxy,
      model: 'MAI-Image-2.6',
      prompt: 'wide desert panorama',
      refImages: [],
      params: { ratio: '16:9', resolution: '1k', autoAspectRatio: true },
    })
    const autoArBody = sent.at(-1)!.body as Record<string, unknown>
    expect(autoArBody.auto_aspect_ratio).toBe(true)
    expect(autoArBody.width).toBeUndefined()
    expect(autoArBody.height).toBeUndefined()
    expect(autoArRes.warnings?.some((w) => w.includes('1536'))).toBe(true)

    // 6) §13.3.3 Multipart edits: repeated `image`, no `n`, no manual Content-Type, lowercase bools, PNG/JPEG-only, max 5
    const editRes = await generateImages({
      provider: maiProxy,
      model: 'MAI-Image-2.7',
      prompt: 'Combine image 1 and image 2',
      refImages: [
        { blob: pngBlob, mime: 'image/png' },
        { blob: jpgBlob, mime: 'image/jpeg' },
      ],
      markup: { blob: pngBlob, mime: 'image/png' },
      params: {
        ratio: '1:1',
        resolution: '1.5k',
        background: 'transparent',
        groundingSearch: true,
        autoAspectRatio: false,
        extraOptions: JSON.stringify({ n: 1 }),
      },
    })
    expect(editRes.warnings?.some((w) => /mask|markup|蒙版/.test(w))).toBe(true)
    expect(editRes.warnings?.some((w) => w.includes('n'))).toBe(true)
    const editReq = sent.at(-1)!
    expect(editReq.url).toBe('https://proxy.example.com/azure-mai/mai/v1/images/edits')
    expect(editReq.init.redirect).toBe('error')
    expect(
      Object.keys(editReq.headers).some((k) => k.toLowerCase() === 'content-type'),
    ).toBe(false)
    expect(editReq.body).toBeInstanceOf(FormData)
    const editForm = editReq.body as FormData
    expect(editForm.get('model')).toBe('MAI-Image-2.7')
    expect(editForm.get('prompt')).toBe('Combine image 1 and image 2')
    expect(editForm.getAll('image')).toHaveLength(2)
    expect(editForm.get('width')).toBe('1536')
    expect(editForm.get('height')).toBe('1536')
    expect(editForm.get('background')).toBe('transparent')
    expect(editForm.get('web_grounding')).toBe('true')
    expect(editForm.get('auto_aspect_ratio')).toBe('false')
    expect(editForm.has('n')).toBe(false)

    // Reject WebP and >5 images on /edits
    await expect(
      generateImages({
        provider: maiProxy,
        model: 'MAI-Image-2.7',
        prompt: 'webp fail',
        refImages: [{ blob: webpBlob, mime: 'image/webp' }],
        params: {},
      }),
    ).rejects.toThrow(/PNG|JPEG|WebP/i)

    await expect(
      generateImages({
        provider: maiProxy,
        model: 'MAI-Image-2.7',
        prompt: 'too many refs',
        refImages: Array.from({ length: 6 }, () => ({ blob: pngBlob, mime: 'image/png' })),
        params: {},
      }),
    ).rejects.toThrow(/5/)

    // 7) §13.4.1 Metadata, OpenAI usage conversion (including legacy output_image_tokens), & apim-request-id
    const metaSummary = extractMicrosoftMaiMetadataSummary(
      {
        created: 1780897477,
        size: '2720x1520',
        data: [{ b64_json: 'AAAA' }],
        usage: {
          num_input_text_tokens: 96,
          num_input_image_tokens: 1024,
          num_output_tokens: 4037,
        },
      },
      new Headers({ 'apim-request-id': 'req-abc-123' }),
    )
    expect(metaSummary).toEqual({
      created: 1780897477,
      size: '2720x1520',
      width: 2720,
      height: 1520,
      numInputTextTokens: 96,
      numInputImageTokens: 1024,
      numOutputTokens: 4037,
      apimRequestId: 'req-abc-123',
      openAiUsage: {
        input_tokens: 1120,
        output_tokens: 4037,
        total_tokens: 5157,
        input_tokens_details: {
          text_tokens: 96,
          image_tokens: 1024,
        },
      },
    })
    expect(
      toOpenAiCompatibleMaiUsage({
        num_input_text_tokens: 20,
        num_input_image_tokens: 1024,
        output_image_tokens: 1024,
      }),
    ).toEqual({
      input_tokens: 1044,
      output_tokens: 1024,
      total_tokens: 2068,
      input_tokens_details: { text_tokens: 20, image_tokens: 1024 },
    })

    // 8) §13.4.2 HTTP error diagnostics over custom reverse proxy (400 minor/param, 401 scope, 403 RBAC, 404, 429 retry-after-ms priority, 503)
    const assertMaiError = async (
      status: number,
      body: unknown,
      respHeaders: Record<string, string>,
      pattern: RegExp,
    ) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(typeof body === 'string' ? body : JSON.stringify(body), {
              status,
              headers: { 'content-type': 'application/json', ...respHeaders },
            }),
        ),
      )
      await expect(
        generateImages({
          provider: maiProxy,
          model: 'MAI-Image-2.7-Flash',
          prompt: 'err test',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(pattern)
    }

    await assertMaiError(
      400,
      { error: { code: 'content_filter', message: 'Photorealistic minor editing blocked' } },
      { 'apim-request-id': 'id-400-minor' },
      /Content Safety|未成年|豁免|id-400-minor/,
    )
    await assertMaiError(
      400,
      { error: { code: 'InvalidParameter', message: 'width must be >= 768' } },
      { 'apim-request-id': 'id-400-param' },
      /768|id-400-param/,
    )
    await assertMaiError(
      401,
      { error: { code: 'Unauthorized', message: 'Invalid token audience' } },
      { 'apim-request-id': 'id-401' },
      /cognitiveservices\.azure\.com\/\.default|disableLocalAuth|id-401/,
    )
    await assertMaiError(
      403,
      { error: { code: 'PermissionDenied', message: 'Missing dataActions' } },
      { 'x-ms-request-id': 'id-403' },
      /Cognitive Services User|Foundry User|id-403/,
    )
    await assertMaiError(
      404,
      { error: { code: 'DeploymentNotFound', message: 'Deployment does not exist' } },
      { 'apim-request-id': 'id-404' },
      /Deployments|api\/projects|id-404/,
    )
    await assertMaiError(
      429,
      { error: { code: 'RateLimitReached', message: 'Too many requests' } },
      { 'retry-after-ms': '2500', 'retry-after': '60', 'apim-request-id': 'id-429' },
      /2\.5s.*id-429|2\.5s/,
    )
    await assertMaiError(
      503,
      { error: { code: 'ServiceUnavailable', message: 'Backend overloaded' } },
      { 'apim-request-id': 'id-503' },
      /503.*id-503|id-503/,
    )

    // 9) §13.5.1 Third-party gateways: fal.ai (-flash routing, 20k chars, no bare square, partial custom size, transparent+jpeg->png), OpenRouter, & Vercel AI Gateway
    expect(resolveFalEditModelPath('microsoft/mai-image-2.7-flash/text-to-image').path).toBe(
      'microsoft/mai-image-2.7-flash/edit',
    )

    const falProvider = makeProvider({
      protocol: 'fal',
      baseURL: 'https://fal.run',
      apiKey: 'fal-key',
    })
    const falSent: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input)
        const parsed = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
        falSent.push({ url: urlStr, body: parsed })
        if (urlStr.includes('queue.fal.run') && !urlStr.includes('/requests/')) {
          return new Response(
            JSON.stringify({
              status: 'COMPLETED',
              request_id: 'mai-fal-1',
              response_url: 'https://queue.fal.run/microsoft/mai-image-2.7-flash/requests/mai-fal-1',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({ images: [{ url: 'https://v3.fal.media/files/mai.png' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    const falMaiRes = await generateImages({
      provider: falProvider,
      model: 'microsoft/mai-image-2.7-flash/text-to-image',
      prompt: 'transparent sticker',
      refImages: [],
      params: {
        ratio: '1:1',
        resolution: '2k',
        background: 'transparent',
        outputFormat: 'jpeg',
      },
    })
    expect(falSent[0].body).toMatchObject({
      image_size: 'square_hd',
      resolution: '2K',
      background: 'transparent',
      output_format: 'png',
    })
    expect(falMaiRes.warnings?.some((w) => /JPEG|PNG/i.test(w))).toBe(true)

    await expect(
      generateImages({
        provider: falProvider,
        model: 'microsoft/mai-image-2.7-flash/text-to-image',
        prompt: 'A'.repeat(20_001),
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/20,000/)

    await expect(
      generateImages({
        provider: falProvider,
        model: 'microsoft/mai-image-2.7/text-to-image',
        prompt: 'bare square',
        refImages: [],
        params: { extraOptions: JSON.stringify({ image_size: 'square' }) },
      }),
    ).rejects.toThrow(/square_hd/)

    await expect(
      generateImages({
        provider: falProvider,
        model: 'microsoft/mai-image-2.7/text-to-image',
        prompt: 'half image_size',
        refImages: [],
        params: { extraOptions: JSON.stringify({ image_size: { width: 1024 } }) },
      }),
    ).rejects.toThrow(/512|768|width.*height/i)

    await expect(
      generateImages({
        provider: falProvider,
        model: 'microsoft/mai-image-2.7/text-to-image',
        prompt: 'oversize custom',
        refImages: [],
        params: { size: '2500x2500' },
      }),
    ).rejects.toThrow(/4,194,304/)

    // OpenRouter MAI: 2.6 strips background, n forced to 1, >5 refs rejected, web_grounding passthrough
    clearCapabilitiesCache()
    const orProvider = makeProvider({
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'or-key',
    })
    const orSent: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input)
        if (urlStr.includes('/endpoints')) {
          return new Response(
            JSON.stringify({
              data: {
                endpoints: [
                  {
                    provider_name: 'Azure',
                    provider_slug: 'azure',
                    provider_tag: 'azure',
                    supported_parameters: {
                      aspect_ratio: { type: 'enum', values: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', 'auto'] },
                    },
                    allowed_passthrough_parameters: ['web_grounding'],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        orSent.push(JSON.parse(String(init?.body || '{}')))
        return new Response(
          JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgo=' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    await generateImages({
      provider: orProvider,
      model: 'microsoft/mai-image-2.6-flash',
      prompt: 'or mai 2.6',
      refImages: [],
      params: { ratio: '16:9', background: 'transparent', groundingSearch: true, n: 4 },
    })
    expect(orSent.at(-1)).toMatchObject({
      model: 'microsoft/mai-image-2.6-flash',
      n: 1,
      aspect_ratio: '16:9',
      provider: {
        options: { azure: { web_grounding: true } },
      },
    })
    expect(orSent.at(-1)?.background).toBeUndefined()

    await expect(
      generateImages({
        provider: orProvider,
        model: 'microsoft/mai-image-2.7',
        prompt: 'too many or refs',
        refImages: Array.from({ length: 6 }, () => ({ blob: pngBlob, mime: 'image/png' })),
        params: {},
      }),
    ).rejects.toThrow(/5/)

    // Vercel AI Gateway chat-image blocks pure-image MAI models
    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'chat-image',
          baseURL: 'https://ai-gateway.vercel.sh/v1',
          apiKey: 'v-key',
        }),
        model: 'microsoft/mai-image-2.7-flash',
        prompt: 'vercel chat block',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/chat\/completions|纯生图|pure-image|images/i)

    // Foundry 根域名 / 项目路径 + protocol:'auto' 手滑兜底：MAI 模型自动分流到 /mai/v1 原生协议与原生 Schema，同时绝不劫持同域名下的 Azure OpenAI GPT-Image 模型
    const autoFoundryJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJmb3VuZHJ5In0.c2lnbmF0dXJlMTIzNDU'
    const autoFoundryProjectProvider = makeProvider({
      protocol: 'auto',
      baseURL: 'https://my-foundry.services.ai.azure.com/api/projects/demo-proj',
      apiKey: autoFoundryJwt,
    })
    const autoMaiSchema = getModelParamSchema(autoFoundryProjectProvider, 'MAI-Image-2.7')
    expect(autoMaiSchema.specId).toBe('microsoft:mai-image-2.7')
    expect(autoMaiSchema.resolutions).toEqual(['1k', '1.5k', '2k'])
    expect(autoMaiSchema.controls.some((c) => c.key === 'autoAspectRatio')).toBe(true)

    const autoCaptured: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers: Record<string, string> = {}
        new Headers(init?.headers).forEach((v, k) => {
          headers[k.toLowerCase()] = v
        })
        autoCaptured.push({
          url: String(input),
          headers,
          body: JSON.parse(String(init?.body || '{}')),
        })
        return new Response(
          JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgo=' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    await generateImages({
      provider: autoFoundryProjectProvider,
      model: 'MAI-Image-2.7',
      prompt: 'auto foundry mai route',
      refImages: [],
      params: { ratio: '16:9', resolution: '2k', background: 'transparent', groundingSearch: true },
    })
    expect(autoCaptured[0].url).toBe('https://my-foundry.services.ai.azure.com/mai/v1/images/generations')
    expect(autoCaptured[0].headers['authorization']).toBe(`Bearer ${autoFoundryJwt}`)
    expect(autoCaptured[0].body).toMatchObject({
      model: 'MAI-Image-2.7',
      background: 'transparent',
      web_grounding: true,
    })

    // 同一 Foundry 域名下跑 Azure OpenAI gpt-image-2.6 仍应走 OpenAI 路径，不被 MAI 误截胡
    const autoFoundryRootProvider = makeProvider({
      protocol: 'auto',
      baseURL: 'https://my-foundry.services.ai.azure.com/openai/v1',
      apiKey: 'azure-key-123',
    })
    await generateImages({
      provider: autoFoundryRootProvider,
      model: 'gpt-image-2.6',
      prompt: 'same foundry host openai model',
      refImages: [],
      params: { ratio: '1:1' },
    })
    expect(autoCaptured[1].url).toBe('https://my-foundry.services.ai.azure.com/openai/v1/images/generations')
    expect(autoCaptured[1].headers['api-key']).toBe('azure-key-123')
  })

  it('strictly enforces Chapter 14 (MiniMax Native H3 + Legacy image-01, dual-region isolation, SSE, tools & 3rd-party gateways)', async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    ])
    const pngBlob = new Blob([pngBytes], { type: 'image/png' })
    const jpgBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], {
      type: 'image/jpeg',
    })

    // 1) §14.1 Dual-station domains, /anthropic suffix stripping, GET /v1/models blind spot, routing & templates
    expect(isMiniMaxGlobalUrl('https://api.minimax.io/v1')).toBe(true)
    expect(isMiniMaxChinaUrl('https://api.minimax.cn/v1')).toBe(true)
    expect(isMiniMaxChinaUrl('https://api.minimaxi.com/v1')).toBe(true)
    expect(isMiniMaxDeprecatedChatUrl('https://api.minimax.chat/v1')).toBe(true)
    expect(isMiniMaxUrl('https://api.minimaxi.com')).toBe(true)
    expect(isMiniMaxLegacyEndpointUrl('https://api.minimax.io/v1/image_generation')).toBe(true)
    expect(isMiniMaxLegacyEndpointUrl('https://api.fireworks.ai/inference/v1/image_generation/m')).toBe(false)
    expect(isMiniMaxContextIrEndpointUrl('https://api.minimax.cn/v1/h3_image_context_ir')).toBe(true)
    expect(isMiniMaxCdnUrl('https://video-product.cdn.minimax.io/h3_image/output-0.jpg')).toBe(true)
    expect(
      isMiniMaxCdnUrl('https://hailuo-image-algeng-data.oss-cn-wulanchabu.aliyuncs.com/a.jpg'),
    ).toBe(true)

    expect(normalizeMiniMaxBaseUrl('https://api.minimax.io/anthropic')).toBe(
      'https://api.minimax.io/v1',
    )
    expect(normalizeMiniMaxBaseUrl('https://api.minimax.io/anthropic/v1/messages')).toBe(
      'https://api.minimax.io/v1',
    )
    expect(normalizeMiniMaxBaseUrl('https://proxy.example.com/mm/anthropic/v1')).toBe(
      'https://proxy.example.com/mm/v1',
    )
    expect(normalizeMiniMaxOriginRoot('https://api.minimax.cn/v1/images/generations')).toBe(
      'https://api.minimax.cn',
    )

    const mmGlobal = makeProvider({
      protocol: 'auto',
      baseURL: 'https://api.minimax.io/anthropic',
      apiKey: 'sk-api-global',
    })
    const mmCn = makeProvider({
      protocol: 'auto',
      baseURL: 'https://api.minimaxi.com/v1',
      apiKey: 'sk-api-cn',
    })
    const mmProxy = makeProvider({
      protocol: 'minimax',
      baseURL: 'https://mm-proxy.example.com/gw/anthropic',
      apiKey: 'sk-api-proxy',
    })

    expect(resolveProtocol(mmGlobal)).toBe('minimax')
    expect(resolveProtocol(mmCn)).toBe('minimax')
    expect(
      resolveProtocol(
        makeProvider({ protocol: 'auto', baseURL: 'https://custom.relay/v1/image_generation' }),
      ),
    ).toBe('minimax')
    expect(resolveModelsEndpoint(mmGlobal)).toBe('')
    expect(CURATED_MODELS.minimax).toEqual([
      'MiniMax-H3-Image',
      'MiniMax-H3-Image-Highspeed',
      'image-01',
      'image-01-live',
    ])
    expect(PROVIDER_QUICK_TEMPLATES.some((t) => t.id === 'minimax-global')).toBe(true)
    expect(PROVIDER_QUICK_TEMPLATES.some((t) => t.id === 'minimax-cn')).toBe(true)

    expect(resolveImageEndpoint(mmGlobal, 'MiniMax-H3-Image', false)).toBe(
      'https://api.minimax.io/v1/images/generations',
    )
    expect(resolveImageEndpoint(mmGlobal, 'MiniMax-H3-Image-Highspeed', true)).toBe(
      'https://api.minimax.io/v1/images/edits',
    )
    expect(resolveImageEndpoint(mmCn, 'image-01', false)).toBe(
      'https://api.minimaxi.com/v1/image_generation',
    )
    expect(resolveImageEndpoint(mmCn, 'image-01-live', true)).toBe(
      'https://api.minimaxi.com/v1/image_generation',
    )
    expect(resolveImageEndpoint(mmProxy, 'MiniMax-H3-Image', true)).toBe(
      'https://mm-proxy.example.com/gw/v1/images/edits',
    )
    expect(buildAuthHeaders(mmGlobal)).toEqual({ Authorization: 'Bearer sk-api-global' })

    // 2) §14.2 & §14.3.2 Model classification, calibrated pixels, 1K==2K tokens, 4K discount & lean specs
    expect(classifyMiniMaxModel('MiniMax-H3-Image')).toMatchObject({
      kind: 'h3',
      canonicalWireModel: 'MiniMax-H3-Image',
      supportsContextIr: true,
    })
    expect(classifyMiniMaxModel('MiniMax-H3-Image-Highspeed')).toMatchObject({
      kind: 'h3-highspeed',
      canonicalWireModel: 'MiniMax-H3-Image-Highspeed',
      supportsContextIr: false,
    })
    expect(classifyMiniMaxModel('H3-Image-Context-IR').kind).toBe('context-ir-sku')
    expect(classifyMiniMaxModel('MiniMax-M2.1-highspeed').kind).toBe('retired-text')
    expect(classifyMiniMaxModel('image-01-live')).toMatchObject({
      kind: 'image-01-live',
      isLegacy: true,
      isLive: true,
    })

    expect(computeMiniMaxH3Dimensions('16:9', '1K')).toEqual({ width: 1360, height: 768 })
    expect(computeMiniMaxH3Dimensions('4:3', '2K')).toEqual({ width: 2368, height: 1760 })
    expect(computeMiniMaxH3Dimensions('4:3', '4K')).toEqual({ width: 4736, height: 3552 })
    expect(computeMiniMaxH3Dimensions('3:1', '4K')).toEqual({ width: 7104, height: 2368 })
    expect(estimateMiniMaxH3OutputTokens(1024, 1024)).toBe(4096)
    expect(estimateMiniMaxH3OutputTokens(2048, 2048)).toBe(4096)
    expect(estimateMiniMaxH3OutputTokens(4096, 4096)).toBe(16384)

    expect(validateMiniMaxH3AspectRatio('2.35:1').ok).toBe(false)
    expect(validateMiniMaxH3AspectRatio('19.5:9').ok).toBe(false)
    expect(validateMiniMaxH3AspectRatio('47:20')).toMatchObject({ ok: true, normalized: '47:20' })
    expect(validateMiniMaxH3AspectRatio('4:1').ok).toBe(false)

    const nearMiss4k = validateMiniMaxH3CustomSize('4064x4064')
    expect(nearMiss4k.ok).toBe(true)
    expect(nearMiss4k.eligibleFor4kHalfPrice).toBe(false)
    expect(nearMiss4k.missed4kDiscountWarning).toMatch(/16,600,000/)
    expect(validateMiniMaxH3CustomSize('4096x4096').eligibleFor4kHalfPrice).toBe(true)
    expect(validateMiniMaxH3CustomSize('512x512').ok).toBe(false)

    expect(validateMiniMaxH3B64Budget(2, 4096, 4096, 'png').ok).toBe(false)
    expect(validateMiniMaxH3B64Budget(1, 4096, 4096, 'png').ok).toBe(true)
    expect(validateMiniMaxH3B64Budget(4, 4096, 4096, 'jpeg').ok).toBe(true)
    expect(validateMiniMaxH3B64Budget(5, 4096, 4096, 'jpeg').ok).toBe(false)
    expect(validateMiniMaxLegacyCustomSize('1024x768').ok).toBe(true)
    expect(validateMiniMaxLegacyCustomSize('1020x768').ok).toBe(false)
    expect(parseMiniMaxCountField('3')).toBe(3)
    expect(parseMiniMaxCountField(2)).toBe(2)

    const h3Schema = getModelParamSchema(mmGlobal, 'MiniMax-H3-Image')
    expect(h3Schema.specId).toBe('minimax:h3-image')
    expect(h3Schema.defaults).toEqual({
      ratio: 'auto',
      resolution: '4k',
      outputFormat: 'jpeg',
      n: 1,
    })
    expect(h3Schema.controls.some((c) => c.key === 'seed')).toBe(false)
    expect(
      sanitizeModelParamsPatch(
        h3Schema,
        { ...DEFAULT_GENERATION_PARAMS, streamOutput: true },
        { responseFormat: 'b64_json' },
      ),
    ).toMatchObject({ responseFormat: 'b64_json', streamOutput: false })
    expect(
      summarizeModelParams(h3Schema, {
        ...DEFAULT_GENERATION_PARAMS,
        ratio: '16:9',
        resolution: '4k',
        promptExtend: false,
        streamOutput: true,
        n: 2,
      }),
    ).toMatch(/16:9.*4K.*×2/)

    const liveSchema = getModelParamSchema(mmCn, 'image-01-live')
    expect(liveSchema.specId).toBe('minimax:image-01')
    expect(liveSchema.ratios).not.toContain('21:9')
    expect(liveSchema.controls.some((c) => c.key === 'styleWeight')).toBe(true)
    expect(liveSchema.controls.some((c) => c.key === 'size')).toBe(false)

    // 3) §14.3.1 H3 Text-to-Image: guards, mutexes, default 4K jpeg, CN watermark, 600s timeout
    const sent: Array<{ url: string; method: string; body: unknown; headers: Record<string, string> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const headers = (init?.headers || {}) as Record<string, string>
        const rawBody = init?.body
        const parsedBody =
          typeof rawBody === 'string'
            ? JSON.parse(rawBody)
            : rawBody instanceof FormData
              ? rawBody
              : null
        sent.push({ url, method: init?.method || 'GET', body: parsedBody, headers })
        if (url.endsWith('/v1/files/upload')) {
          return new Response(
            JSON.stringify({
              file: {
                file_id: 298765432109876,
                bytes: 4192304,
                created_at: 1794020000,
                filename: 'hero.png',
                purpose: 'image_generation_input',
              },
              base_resp: { status_code: 0, status_msg: 'success' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/v1/files/delete')) {
          return new Response(
            JSON.stringify({ base_resp: { status_code: 0, status_msg: 'success' } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/v1/h3_image_context_ir')) {
          return new Response(
            JSON.stringify({
              revised_prompt: 'A detailed English cinematic street scene at dusk.',
              aspect_ratio: '16:9',
              usage: { total_tokens: 3489, input_tokens: 3489 },
              request_id: 'ctx-ir-001',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/backend/account/token_plan/remains_percent')) {
          return new Response(
            JSON.stringify({
              model_remains: [
                {
                  model_name: 'general',
                  current_weekly_used_percent: '19%',
                  current_weekly_status: 1,
                  weekly_end_time: 1798000000000,
                },
              ],
              base_resp: { status_code: 0, status_msg: 'success' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url.endsWith('/v1/image_generation')) {
          return new Response(
            JSON.stringify({
              id: 'legacy-trace-1',
              data: {
                image_urls: ['https://video-product.cdn.minimax.io/legacy-0.jpg'],
              },
              metadata: { success_count: '1', failed_count: '0' },
              base_resp: { status_code: 0, status_msg: 'success' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            created: 1792308695,
            output_format: 'jpeg',
            data: [
              {
                url: 'https://video-product.cdn.minimax.io/h3_image/output-0.jpg',
                size: '5472x3072',
                revised_prompt: 'Warm sunset over cyberpunk Tokyo.',
              },
              {
                error: { code: '1027', message: 'output image failed content safety check' },
              },
            ],
            usage: {
              generated_images: 1,
              total_tokens: 21000,
              input_tokens: 4616,
              output_tokens: 16384,
              input_tokens_details: { text_tokens: 4616, image_tokens: 0 },
              output_tokens_details: { image_tokens: 16384 },
            },
            request_id: 'req-h3-partial-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    // Pre-flight guards
    await expect(
      generateImages({
        provider: makeProvider({ protocol: 'auto', baseURL: 'https://api.minimax.chat/v1', apiKey: 'k' }),
        model: 'MiniMax-H3-Image',
        prompt: 'old host',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/api\.minimax\.chat/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'H3-Image-Context-IR',
        prompt: 'sku misuse',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/SKU|MiniMax-H3-Image/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-M2.1-highspeed',
        prompt: 'retired llm',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/2069|僵尸|retired/i)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: '   ',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/2014|空|empty/i)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'no auto when disabled',
        refImages: [],
        params: { promptExtend: false, ratio: 'auto' },
      }),
    ).rejects.toThrow(/disable_prompt_enhanced/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'no decimal ratio',
        refImages: [],
        params: { ratio: '2.35:1' },
      }),
    ).rejects.toThrow(/47:20|小数|decimal/i)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'no stream + b64',
        refImages: [],
        params: { responseFormat: 'b64_json', streamOutput: true },
      }),
    ).rejects.toThrow(/b64_json/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'b64 png 4k n=2 over budget',
        refImages: [],
        params: { responseFormat: 'b64_json', outputFormat: 'png', resolution: '4k', n: 2 },
      }),
    ).rejects.toThrow(/20,000,000/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'no cloud mask',
        refImages: [{ blob: pngBlob, mime: 'image/png' }],
        markup: { blob: pngBlob, mime: 'image/png' },
        params: {},
      }),
    ).rejects.toThrow(/mask/)

    // Valid T2I + partial failure handling (14.4.1)
    const h3Res = await generateImages({
      provider: mmGlobal,
      model: 'MiniMax-H3-Image',
      prompt: 'cyberpunk sunset',
      refImages: [],
      params: {
        ratio: '16:9',
        resolution: '4k',
        n: 2,
        outputFormat: 'png',
        outputCompression: 80,
        promptExtend: false,
      },
    })
    const t2iBody = sent.at(-1)!.body as Record<string, unknown>
    expect(sent.at(-1)!.url).toBe('https://api.minimax.io/v1/images/generations')
    expect(t2iBody).toMatchObject({
      model: 'MiniMax-H3-Image',
      aspect_ratio: '16:9',
      area: '4K',
      n: 2,
      output_format: 'png',
      disable_prompt_enhanced: true,
    })
    expect(t2iBody.output_compression).toBeUndefined()
    expect(t2iBody.seed).toBeUndefined()
    expect(h3Res.images).toHaveLength(1)
    expect(h3Res.revisedPrompt).toBe('Warm sunset over cyberpunk Tokyo.')
    expect(h3Res.warnings?.some((w) => /1027/.test(w))).toBe(true)

    const h3Meta = extractMiniMaxMetadataSummary(h3Res.raw)
    expect(h3Meta).toMatchObject({
      protocol: 'h3',
      requestId: 'req-h3-partial-1',
      generatedImages: 1,
      outputImageTokens: 16384,
      eligibleFor4kDiscount: true,
    })
    expect(h3Meta?.partialFailures).toEqual([
      { index: 1, code: '1027', message: 'output image failed content safety check' },
    ])

    // Custom size omits aspect_ratio & area + near-miss 4K discount warning + CN aigc_watermark
    const customSizeRes = await generateImages({
      provider: mmCn,
      model: 'MiniMax-H3-Image-Highspeed',
      prompt: 'studio portrait',
      refImages: [],
      params: {
        size: '4064x4064',
        ratio: '16:9',
        resolution: '4k',
        outputFormat: 'webp',
        outputCompression: 92,
        watermark: true,
      },
    })
    const customBody = sent.at(-1)!.body as Record<string, unknown>
    expect(customBody.size).toBe('4064x4064')
    expect(customBody.aspect_ratio).toBeUndefined()
    expect(customBody.area).toBeUndefined()
    expect(customBody.output_compression).toBe(92)
    expect(customBody.aigc_watermark).toBe(true)
    expect(customSizeRes.warnings?.some((w) => /16,600,000/.test(w))).toBe(true)

    // 4) §14.3.3 H3 Edit (JSON + Multipart), edits ignore disable_prompt_enhanced, ref validation, files upload & delete
    const editRes = await generateImages({
      provider: mmGlobal,
      model: 'MiniMax-H3-Image',
      prompt: 'Put character in alley',
      refImages: [
        { blob: pngBlob, mime: 'image/PNG', width: 1024, height: 1024 },
        { blob: jpgBlob, mime: 'image/JPG', width: 1280, height: 720 },
      ],
      params: { promptExtend: false, ratio: '16:9', resolution: '4k' },
    })
    const editBody = sent.at(-1)!.body as Record<string, unknown>
    expect(sent.at(-1)!.url).toBe('https://api.minimax.io/v1/images/edits')
    expect(editBody.disable_prompt_enhanced).toBeUndefined()
    expect((editBody.images as Array<{ image_url: string }>)[0].image_url).toMatch(
      /^data:image\/png;base64,/,
    )
    expect((editBody.images as Array<{ image_url: string }>)[1].image_url).toMatch(
      /^data:image\/jpeg;base64,/,
    )
    expect(editRes.warnings?.some((w) => /disable_prompt_enhanced/.test(w))).toBe(true)

    // Edit ref bounds guards (>16 refs, side < 128, ratio > 4:1)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'too many refs',
        refImages: Array.from({ length: 17 }, () => ({ blob: pngBlob, mime: 'image/png' })),
        params: {},
      }),
    ).rejects.toThrow(/16/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'tiny ref',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 64, height: 64 }],
        params: {},
      }),
    ).rejects.toThrow(/128/)
    await expect(
      generateImages({
        provider: mmGlobal,
        model: 'MiniMax-H3-Image',
        prompt: 'wide ref',
        refImages: [{ blob: pngBlob, mime: 'image/png', width: 2048, height: 400 }],
        params: {},
      }),
    ).rejects.toThrow(/4:1/)

    // Multipart edit transport
    await generateImages({
      provider: mmGlobal,
      model: 'MiniMax-H3-Image',
      prompt: 'multipart edit',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { extraOptions: JSON.stringify({ __transport: 'multipart' }) },
    })
    expect(sent.at(-1)!.body instanceof FormData).toBe(true)
    expect((sent.at(-1)!.body as FormData).getAll('image')).toHaveLength(1)

    // Files upload + JSON delete
    const uploaded = await uploadMiniMaxFile(mmGlobal, { blob: pngBlob, filename: 'hero.png' })
    expect(uploaded).toMatchObject({
      fileId: '298765432109876',
      mmFileUri: 'mm_file://298765432109876',
      purpose: 'image_generation_input',
    })
    const deleted = await deleteMiniMaxFile(mmGlobal, 'mm_file://298765432109876')
    expect(deleted).toEqual({ fileId: '298765432109876', deleted: true })
    expect(sent.at(-1)!.body).toEqual({
      file_id: 298765432109876,
      purpose: 'image_generation_input',
    })

    // 5) §14.3.4 Context-IR & §14.2.3 M Plan weekly remains
    await expect(
      enhanceMiniMaxH3Prompt(mmGlobal, {
        model: 'MiniMax-H3-Image-Highspeed',
        prompt: 'bad model',
      }),
    ).rejects.toThrow(/MiniMax-H3-Image/)
    const ctxIr = await enhanceMiniMaxH3Prompt(mmGlobal, {
      prompt: '一只橘猫趴在窗台晒太阳',
      imageUrls: ['mm_file://298765432109876'],
    })
    expect(sent.at(-1)!.url).toBe('https://api.minimax.io/v1/h3_image_context_ir')
    expect(ctxIr).toMatchObject({
      revised_prompt: 'A detailed English cinematic street scene at dusk.',
      aspect_ratio: '16:9',
      request_id: 'ctx-ir-001',
    })

    const mplan = await getMiniMaxMPlanRemains(mmCn)
    expect(sent.at(-1)!.url).toBe(
      'https://api.minimaxi.com/backend/account/token_plan/remains_percent',
    )
    expect(mplan).toMatchObject({
      modelName: 'general',
      currentWeeklyUsedPercent: '19%',
      currentWeeklyStatus: 1,
    })

    // 6) §14.3.5 Legacy image-01 & image-01-live (subject_reference.image_file, base64, style, width/height)
    const legRes = await generateImages({
      provider: mmCn,
      model: 'image-01',
      prompt: 'portrait study',
      refImages: [{ blob: jpgBlob, mime: 'image/jpeg' }],
      params: {
        size: '1024x768',
        ratio: '16:9',
        responseFormat: 'b64_json',
        promptExtend: true,
        seed: 42,
        n: 12,
        watermark: true,
      },
    })
    const legBody = sent.at(-1)!.body as Record<string, unknown>
    expect(sent.at(-1)!.url).toBe('https://api.minimaxi.com/v1/image_generation')
    expect(legBody).toMatchObject({
      model: 'image-01',
      n: 9,
      width: 1024,
      height: 768,
      response_format: 'base64',
      prompt_optimizer: true,
      seed: 42,
      aigc_watermark: true,
    })
    expect(legBody.aspect_ratio).toBeUndefined()
    expect(legBody.subject_reference).toEqual([
      {
        type: 'character',
        image_file: expect.stringMatching(/^data:image\/jpeg;base64,/),
      },
    ])
    expect(legRes.images).toEqual([
      { kind: 'url', value: 'https://video-product.cdn.minimax.io/legacy-0.jpg' },
    ])
    expect(extractMiniMaxMetadataSummary(legRes.raw)).toMatchObject({
      protocol: 'legacy',
      requestId: 'legacy-trace-1',
      successCount: 1,
      failedCount: 0,
      baseRespStatusCode: 0,
    })
    expect(
      extractImagesFromPayload({
        data: { image_base64: ['AAAA'] },
        base_resp: { status_code: 0 },
      }),
    ).toEqual([{ kind: 'dataUrl', value: 'data:image/jpeg;base64,AAAA' }])

    // image-01-live CN style + rejects 21:9 & custom size
    await expect(
      generateImages({
        provider: mmCn,
        model: 'image-01-live',
        prompt: 'anime girl',
        refImages: [],
        params: { ratio: '21:9' },
      }),
    ).rejects.toThrow(/21:9/)
    await generateImages({
      provider: mmCn,
      model: 'image-01-live',
      prompt: 'anime girl',
      refImages: [],
      params: { ratio: '3:4', style: '水彩', styleWeight: 0.75 },
    })
    expect((sent.at(-1)!.body as Record<string, unknown>).style).toEqual({
      style_type: '水彩',
      style_weight: 0.75,
    })

    // 7) §14.4.2 H3 SSE out-of-order image_index reordering, : keepalive & partial_failed
    const sseText = [
      ': keepalive',
      '',
      'event: image_edit.partial_succeeded',
      'data: {"type":"image_edit.partial_succeeded","created":1792308695,"model":"MiniMax-H3-Image","image_index":2,"url":"https://video-product.cdn.minimax.io/h3_image/2.jpg","size":"2048x2048","output_format":"jpeg","revised_prompt":"Prompt two"}',
      '',
      'event: image_edit.partial_failed',
      'data: {"type":"image_edit.partial_failed","created":1792308695,"model":"MiniMax-H3-Image","image_index":1,"code":"1027","message":"safety filtered"}',
      '',
      'event: image_edit.partial_succeeded',
      'data: {"type":"image_edit.partial_succeeded","created":1792308695,"model":"MiniMax-H3-Image","image_index":0,"url":"https://video-product.cdn.minimax.io/h3_image/0.jpg","size":"2048x2048","output_format":"jpeg","revised_prompt":"Prompt zero"}',
      '',
      'event: image_edit.completed',
      'data: {"type":"image_edit.completed","created":1792308695,"model":"MiniMax-H3-Image","usage":{"generated_images":2,"total_tokens":12000},"request_id":"sse-req-1"}',
      '',
    ].join('\n')
    const sseEvents: SseProgressEvent[] = []
    const parsedSse = parseSseEventStreamPayload(sseText, (e) => sseEvents.push(e)) as Record<
      string,
      unknown
    >
    expect(sseEvents.map((e) => e.type)).toEqual([
      'image_edit.partial_succeeded',
      'image_edit.partial_failed',
      'image_edit.partial_succeeded',
      'image_edit.completed',
    ])
    expect(extractImagesFromPayload(parsedSse)).toEqual([
      { kind: 'url', value: 'https://video-product.cdn.minimax.io/h3_image/0.jpg' },
      { kind: 'url', value: 'https://video-product.cdn.minimax.io/h3_image/2.jpg' },
    ])
    expect(extractMiniMaxMetadataSummary(parsedSse)).toMatchObject({
      requestId: 'sse-req-1',
      generatedImages: 2,
      partialFailures: [{ index: 1, code: '1027', message: 'safety filtered' }],
    })

    // 8) §14.4.3 Dual-protocol errors: Legacy HTTP 200 base_resp!=0 (incl. testProviderConnection), H3 internal codes on custom reverse proxy, & 24h CDN expiry
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            id: 'legacy-err-1',
            data: null,
            metadata: { failed_count: '0', success_count: '0' },
            base_resp: { status_code: 1004, status_msg: 'invalid api key' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    await expect(
      generateImages({
        provider: mmCn,
        model: 'image-01',
        prompt: 'bad key',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/1004/)
    const probeLegacyAuthFail = await testProviderConnection({
      ...mmCn,
      models: ['image-01'],
    })
    expect(probeLegacyAuthFail.ok).toBe(false)
    expect(probeLegacyAuthFail.message).toMatch(/1004/)

    const mmErrCases: Array<{
      status: number
      body: Record<string, unknown>
      pattern: RegExp
    }> = [
      {
        status: 402,
        body: {
          type: 'error',
          error: { type: 'insufficient_balance_error', message: 'plan mismatch (2068)' },
          request_id: 'err-2068',
        },
        pattern: /2068.*Go|Go.*Highspeed/i,
      },
      {
        status: 429,
        body: {
          type: 'error',
          error: { type: 'rate_limit_error', message: 'weekly limit exceeded (2056)' },
          request_id: 'err-2056',
        },
        pattern: /7 天周额度|7-day weekly/i,
      },
      {
        status: 422,
        body: {
          type: 'error',
          error: { type: 'unprocessable_entity_error', message: 'input blocked (1026)' },
        },
        pattern: /1026/,
      },
      {
        status: 413,
        body: { type: 'error', error: { message: 'request entity too large' } },
        pattern: /64 MiB/,
      },
    ]
    for (const c of mmErrCases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify(c.body), {
            status: c.status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )
      await expect(
        generateImages({
          provider: mmProxy,
          model: 'MiniMax-H3-Image-Highspeed',
          prompt: 'proxy error check',
          refImages: [],
          params: {},
        }),
      ).rejects.toThrow(c.pattern)
    }

    // 24h CDN expiry diagnostic
    vi.stubGlobal('fetch', vi.fn(async () => new Response('expired', { status: 403 })))
    await expect(
      toBlob({
        kind: 'url',
        value: 'https://hailuo-image-algeng-data.oss-cn-wulanchabu.aliyuncs.com/expired.jpg',
      }),
    ).rejects.toThrow(/24/)

    // 9) §14.5.2 Third-party gateways: OpenRouter (no disable_prompt_enhanced on edit, no stream, no seed), fal.ai (partial image_size / side bounds / >4 loras), Vercel AI Gateway
    clearCapabilitiesCache()
    const orSent: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/endpoints')) {
          return new Response(
            JSON.stringify({
              endpoints: [
                {
                  provider_slug: 'minimax',
                  provider_tag: 'minimax',
                  supported_parameters: {
                    input_references: { type: 'range', max: 16 },
                    size: { type: 'boolean' },
                  },
                  allowed_passthrough_parameters: ['disable_prompt_enhanced'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        orSent.push(JSON.parse(String(init?.body || '{}')))
        return new Response(
          JSON.stringify({ data: [{ url: 'https://cdn.example/or-mm.png' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )
    const orProvider = makeProvider({
      protocol: 'openrouter',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: 'or-key',
    })
    const orEditRes = await generateImages({
      provider: orProvider,
      model: 'minimax/minimax-h3-image',
      prompt: 'edit with ref on OR',
      refImages: [{ blob: pngBlob, mime: 'image/png' }],
      params: { promptExtend: false, streamOutput: true, seed: 99, resolution: '4k' },
    })
    expect(orSent.at(-1)?.stream).toBe(false)
    expect(orSent.at(-1)?.seed).toBeUndefined()
    expect(
      (orSent.at(-1)?.provider as { options?: { minimax?: Record<string, unknown> } } | undefined)
        ?.options?.minimax?.disable_prompt_enhanced,
    ).toBeUndefined()
    expect(orEditRes.warnings?.some((w) => /disable_prompt_enhanced/.test(w))).toBe(true)

    const falProvider = makeProvider({
      protocol: 'fal',
      baseURL: 'https://fal.run',
      apiKey: 'fal-key',
    })
    await expect(
      generateImages({
        provider: falProvider,
        model: 'minimax/h3-image/text-to-image',
        prompt: 'partial image_size trap',
        refImages: [],
        params: { extraOptions: JSON.stringify({ image_size: { width: 2048 } }) },
      }),
    ).rejects.toThrow(/512/)
    await expect(
      generateImages({
        provider: falProvider,
        model: 'minimax/h3-image/text-to-image',
        prompt: 'side below 468',
        refImages: [],
        params: { size: '400x2000' },
      }),
    ).rejects.toThrow(/468/)
    await expect(
      generateImages({
        provider: falProvider,
        model: 'minimax/h3-image/text-to-image',
        prompt: 'too many loras',
        refImages: [],
        params: {
          extraOptions: JSON.stringify({
            loras: [
              { path: 'a' },
              { path: 'b' },
              { path: 'c' },
              { path: 'd' },
              { path: 'e' },
            ],
          }),
        },
      }),
    ).rejects.toThrow(/4/)

    await expect(
      generateImages({
        provider: makeProvider({
          protocol: 'chat-image',
          baseURL: 'https://ai-gateway.vercel.sh/v1',
          apiKey: 'v-key',
        }),
        model: 'minimax/minimax-h3-image-highspeed',
        prompt: 'vercel chat block',
        refImages: [],
        params: {},
      }),
    ).rejects.toThrow(/chat\/completions|纯生图|images/i)
  })
})
