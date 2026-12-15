import type { ProviderConfig } from '@/types/studio'
import { tr } from '@/lib/i18n'
import { dispatchProtocolGenerate } from './registry'
import {
  buildAuthHeaders,
  isBflEuUrl,
  isBflNonExistentHostUrl,
  isFalRealtimeOnlyModel,
  isKnownCorsBlockedOfficialUrl,
  isMiniMaxDeprecatedChatUrl,
  isOpenRouterUrl,
  isXaiUsRegionalUrl,
  resolveImageEndpoint,
  resolveModelsEndpoint,
  resolveProtocol,
} from './endpoints'
import { ApiError, requestTransportJson } from './http'
import { CURATED_MODELS, type AdapterResult, type GenerateContext, type ModelEntry } from './types'

export * from './types'
export type * from './params'
export * from './endpoints'
export {
  ApiError,
  blobToBase64,
  blobToDataUrl,
  combineAbortSignals,
  dataUrlToBlob,
  extractGenericImages,
  extractGenericRevisedPrompt,
  requestTransportJson,
  runSseParserOnText,
  safeSnippet,
  toBlob,
  type ErrorCategory,
  type RequestHooks,
  type RequestJsonOptions,
  type SseEventMeta,
  type SseEventParser,
  type SseParserFallback,
  type SseProgressEvent,
} from './http'
export {
  extractImagesFromPayload,
  extractRevisedPromptFromPayload,
  parseSseEventStreamPayload,
  requestJson,
} from './hooks/compat'
export * from './gptImage'
export * from './maskCanvas'
export * from './capabilities'
export * from './shared'
export * from './registry'
export { extractResponsesUsageSummary } from './families/openai'
export { extractGeminiMetadataSummary } from './families/gemini'
export {
  extractDashScopeMetadataSummary,
  parseDashScopeBboxList,
  parseDashScopeColorPalette,
} from './families/dashscope'
export {
  extractSeedreamMetadataSummary,
  formatSeedreamBboxTag,
  formatSeedreamPointTag,
} from './families/seedream'
export {
  convertXaiTicksToUsd,
  extractXaiMetadataSummary,
  formatXaiImageRefTag,
} from './families/xai'
export {
  extractBflMetadataSummary,
  formatFlux3InlineBboxPrompt,
  parseBflSampleExpiry,
} from './families/bfl'
export {
  classifyRecraftModel,
  extractRecraftMetadataSummary,
  getAllowedRecraftPixelSizes,
  getRecraftPresetStyleSet,
  normalizeRecraftNativeModel,
  parseRecraftOutpaintExpand,
  parseRecraftTextLayout,
  RECRAFT_1K_PIXEL_SIZES,
  RECRAFT_2K_PRO_PIXEL_SIZES,
  RECRAFT_V2_RASTER_STYLE_NAMES,
  RECRAFT_V2_V3_PIXEL_SIZES,
  RECRAFT_V2_VECTOR_STYLE_NAMES,
  RECRAFT_V3_RASTER_STYLE_NAMES,
  RECRAFT_V3_VECTOR_STYLE_NAMES,
  validateRecraftColorPalette,
  validateRecraftSizeForModel,
  type RecraftColorEntry,
  type RecraftMetadataSummary,
  type RecraftTextLayoutItem,
} from './families/recraft'
export {
  createRecraftStyle,
  deleteRecraftStyle,
  enhanceRecraftPrompt,
  getRecraftStyle,
  getRecraftUserMe,
  listRecraftBasicStyles,
  listRecraftStyles,
  type CreateRecraftStyleOptions,
  type CreateRecraftStyleResponse,
  type RecraftBaseStyleCategory,
  type RecraftBasicStyleItem,
  type RecraftStyleObject,
  type RecraftUserMeResponse,
} from './families/recraft/apiTools'
export {
  classifyMicrosoftMaiModel,
  computeMaiOutputTokens,
  extractMicrosoftMaiMetadataSummary,
  MAI_15K_PIXEL_MAP,
  MAI_1K_PIXEL_MAP,
  MAI_26_MAX_TOTAL_PIXELS,
  MAI_27_MAX_TOTAL_PIXELS,
  MAI_2K_PIXEL_MAP,
  MAI_FAL_MAX_PROMPT_CHARS,
  MAI_FAL_MAX_SIDE,
  MAI_LEGACY_MAX_TOTAL_PIXELS,
  MAI_MAX_EDIT_REFS,
  MAI_MIN_SIDE,
  MAI_OPENAI_INCOMPATIBLE_KEYS,
  parseMaiCustomSize,
  resolveMicrosoftMaiPixelDimensions,
  toOpenAiCompatibleMaiUsage,
  validateMicrosoftMaiDimensions,
  type MaiDimensionValidationResult,
  type MaiPixelDim,
  type MicrosoftMaiGeneration,
  type MicrosoftMaiMetadataSummary,
  type MicrosoftMaiModelInfo,
  type OpenAiCompatibleMaiUsage,
} from './families/microsoft'
export {
  classifyMiniMaxModel,
  computeMiniMaxH3Dimensions,
  estimateMiniMaxH3OutputTokens,
  extractMiniMaxMetadataSummary,
  MINIMAX_H3_4K_DISCOUNT_MIN_PIXELS,
  MINIMAX_H3_B64_MAX_TOTAL_PIXELS_LOSSY,
  MINIMAX_H3_B64_MAX_TOTAL_PIXELS_PNG,
  MINIMAX_H3_MAX_AREA,
  MINIMAX_H3_MAX_N,
  MINIMAX_H3_MAX_PROMPT_CHARS,
  MINIMAX_H3_MAX_REFS,
  MINIMAX_H3_MAX_REQUEST_BYTES,
  MINIMAX_H3_MIN_AREA,
  MINIMAX_H3_MIN_TIMEOUT_MS,
  MINIMAX_H3_PRESET_PIXELS,
  MINIMAX_H3_REF_MAX_RATIO,
  MINIMAX_H3_REF_MAX_SIDE,
  MINIMAX_H3_REF_MIN_SIDE,
  MINIMAX_H3_UNSUPPORTED_KEYS,
  MINIMAX_LEGACY_ASPECT_PIXELS,
  MINIMAX_LEGACY_MAX_N,
  MINIMAX_LEGACY_MAX_PROMPT_CHARS,
  MINIMAX_LEGACY_MAX_REF_BYTES,
  MINIMAX_LEGACY_MAX_SIDE,
  MINIMAX_LEGACY_MIN_SIDE,
  MINIMAX_LEGACY_SIDE_STEP,
  MINIMAX_LEGACY_STYLE_TYPES,
  normalizeMiniMaxH3Area,
  parseMiniMaxCountField,
  validateMiniMaxH3AspectRatio,
  validateMiniMaxH3B64Budget,
  validateMiniMaxH3CustomSize,
  validateMiniMaxLegacyCustomSize,
  type MiniMaxAspectRatioValidation,
  type MiniMaxCustomSizeValidation,
  type MiniMaxH3AreaTier,
  type MiniMaxLegacyStyleType,
  type MiniMaxMetadataSummary,
  type MiniMaxModelInfo,
  type MiniMaxModelKind,
  type MiniMaxPartialFailureSlot,
  type MiniMaxPixelDim,
} from './families/minimax'
export {
  deleteMiniMaxFile,
  enhanceMiniMaxH3Prompt,
  getMiniMaxMPlanRemains,
  uploadMiniMaxFile,
  type MiniMaxContextIrOptions,
  type MiniMaxContextIrResponse,
  type MiniMaxMPlanWeeklyRemains,
  type MiniMaxUploadedFileInfo,
} from './families/minimax/apiTools'
import {
  checkFalLifecycleAndRealtimeGuard,
  extractFalMetadataSummary,
  parseFalBoundingBoxes,
  uploadFileToFalCdnV3,
} from './channels/falHelpers'
import { checkReplicateModelGuard } from './channels/replicateGuards'
import {
  clearReplicateVersionCache,
  deleteReplicateFile,
  extractReplicateMetadataSummary,
  formatReplicateRuntimeError,
  uploadReplicateFile,
} from './channels/replicateHelpers'

export {
  checkFalLifecycleAndRealtimeGuard,
  checkReplicateModelGuard,
  clearReplicateVersionCache,
  deleteReplicateFile,
  extractFalMetadataSummary,
  extractReplicateMetadataSummary,
  formatReplicateRuntimeError,
  parseFalBoundingBoxes,
  uploadFileToFalCdnV3,
  uploadReplicateFile,
}

export async function generateImages(ctx: GenerateContext): Promise<AdapterResult> {
  if (!ctx.provider)
    throw new ApiError('configuration', tr('未选择有效的接口通道', 'No valid API channel selected'))
  if (!ctx.provider.baseURL.trim())
    throw new ApiError(
      'configuration',
      tr('请先填写通道接口地址', 'Please enter the channel Base URL first'),
    )
  if (!ctx.model.trim())
    throw new ApiError(
      'configuration',
      tr('请先选择或填写模型 ID', 'Please select or enter a model ID'),
    )
  if (ctx.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  return dispatchProtocolGenerate(ctx)
}

function extractModelId(item: unknown): string {
  if (typeof item === 'string') return item.trim()
  if (!item || typeof item !== 'object') return ''
  const o = item as Record<string, unknown>
  if (typeof o.endpoint_id === 'string') return o.endpoint_id.trim()
  if (typeof o.id === 'string') return o.id.trim()
  // 11 §11.1.2：Replicate GET /v1/search 返回嵌套项 { model: { owner, name }, metadata }，GET /v1/models 返回 { owner, name }
  if (o.model && typeof o.model === 'object' && !Array.isArray(o.model)) {
    const inner = o.model as Record<string, unknown>
    if (typeof inner.owner === 'string' && typeof inner.name === 'string') {
      return `${inner.owner.trim()}/${inner.name.trim()}`
    }
  }
  if (typeof o.owner === 'string' && typeof o.name === 'string') {
    return `${o.owner.trim()}/${o.name.trim()}`
  }
  if (typeof o.model === 'string') return o.model.trim()
  if (typeof o.name === 'string') {
    return o.name.startsWith('models/') ? o.name.slice(7).trim() : o.name.trim()
  }
  return ''
}

export async function fetchProviderModels(
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<{ models: ModelEntry[]; source: 'remote' | 'curated'; url: string }> {
  const url = resolveModelsEndpoint(provider)
  const protocol = resolveProtocol(provider)
  if (!url) {
    const curated = (CURATED_MODELS[protocol] || []).map((id) => ({ id }))
    return { models: curated, source: 'curated', url: '' }
  }

  const isPublicOpenRouterCatalog =
    isOpenRouterUrl(url) && /\/(?:images\/models|models)(?:\?|$)/i.test(url)
  const raw = (await requestTransportJson(url, {
    method: 'GET',
    headers: isPublicOpenRouterCatalog ? {} : buildAuthHeaders(provider),
    signal,
    timeoutMs: 15000,
  })) as Record<string, unknown> | unknown[]

  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.data)
      ? raw.data
      : Array.isArray(raw?.models)
        ? raw.models
        : []

  const seen = new Set<string>()
  const models: ModelEntry[] = []
  for (const item of list) {
    const id = extractModelId(item)
    if (!id || seen.has(id)) continue
    const obj = typeof item === 'object' && item ? (item as Record<string, unknown>) : null
    // 02 §2.1.2 #3 & §2.2：OpenRouter /api/v1/models?output_modalities=image 含 58 款纯图像模型与 :batch 变体，Chat 协议须仅保留支持 /chat/completions 的多模态模型
    if (isPublicOpenRouterCatalog && protocol === 'chat-image') {
      if (id.endsWith(':batch')) continue
      if (Array.isArray(obj?.endpoints)) {
        const supportsChat = obj.endpoints.some(
          (ep) => typeof ep === 'string' && ep.includes('/chat/completions'),
        )
        if (!supportsChat) continue
      }
    }
    seen.add(id)
    const metaObj =
      obj?.metadata && typeof obj.metadata === 'object' && !Array.isArray(obj.metadata)
        ? (obj.metadata as Record<string, unknown>)
        : null
    const name =
      typeof metaObj?.display_name === 'string' && metaObj.display_name !== id
        ? metaObj.display_name
        : typeof obj?.displayName === 'string'
          ? obj.displayName
          : typeof obj?.name === 'string' && obj.name !== id
            ? obj.name
            : undefined
    models.push({ id, name })
  }
  return { models, source: 'remote', url }
}

const MODEL_IN_PATH_PROTOCOLS = new Set([
  'google-gemini',
  'bfl',
  'fal',
  'replicate',
  'fireworks',
  'deepinfra',
])

/**
 * 真实零计费连接与浏览器 CORS 跨域预检实测：
 * 直接向该渠道实际解析出的生图端点发起一次带真实鉴权头 + `Content-Type: application/json` 的空探测负载，
 * 强制触发与真实出图完全一致的浏览器 `OPTIONS` 跨域预检与网关鉴权校验，但因不含 `prompt`/`input` 绝不触发模型推理计费。
 */
export async function testProviderConnection(
  provider: ProviderConfig,
): Promise<{ ok: boolean; message: string; modelCount?: number }> {
  if (!provider.baseURL.trim()) {
    return { ok: false, message: tr('请先填写接口地址', 'Please enter the Base URL first') }
  }

  const protocol = resolveProtocol(provider)
  const hasUserKey = provider.apiKey.trim().length > 0
  // 未填 Key 时也附带同名探测鉴权头，确保浏览器 OPTIONS 预检严格校验 Access-Control-Allow-Headers
  const probeProvider: ProviderConfig = hasUserKey
    ? provider
    : { ...provider, apiKey: 'atelier-cors-preflight-probe' }
  const probeAuthHeaders = buildAuthHeaders(probeProvider)

  const userFirstModel = provider.models[0]?.trim() || ''
  const sampleModel = userFirstModel || CURATED_MODELS[protocol]?.[0] || 'cors-probe-model'
  const genUrl = resolveImageEndpoint(provider, sampleModel, false)
  if (!genUrl) {
    return {
      ok: false,
      message: tr(
        '接口地址格式无效，请填写完整的 http(s):// 地址',
        'Invalid URL format. Please enter a full http(s):// URL.',
      ),
    }
  }
  if (isXaiUsRegionalUrl(genUrl)) {
    return {
      ok: false,
      message: tr(
        'xAI 美国区域端点 us.api.x.ai 当前仅服务文本模型（grok-4.7 / 4.6），不提供图像生成 API（必返 404），请改用 https://api.x.ai/v1',
        'xAI US regional endpoint us.api.x.ai is text-only (grok-4.7 / 4.6) and does not provide image generation APIs (404). Use https://api.x.ai/v1.',
      ),
    }
  }
  if (isMiniMaxDeprecatedChatUrl(genUrl)) {
    return {
      ok: false,
      message: tr(
        'MiniMax 旧域名 api.minimax.chat 已废弃淘汰（区别于仍在活跃互通的 api.minimaxi.com），请改用中国站 https://api.minimax.cn/v1（或 https://api.minimaxi.com/v1）或国际站 https://api.minimax.io/v1',
        'Legacy host api.minimax.chat is deprecated (unlike active alias api.minimaxi.com). Use https://api.minimax.cn/v1 or https://api.minimax.io/v1.',
      ),
    }
  }
  if (isBflNonExistentHostUrl(genUrl)) {
    return {
      ok: false,
      message: tr(
        'BFL 域名 api.us2.bfl.ai 实际不存在（DNS 解析 ENOTFOUND），请改用 https://api.bfl.ai/v1 或 https://api.us.bfl.ai/v1（浏览器直连还需自备反代）',
        'BFL host api.us2.bfl.ai does not exist (DNS ENOTFOUND). Use https://api.bfl.ai/v1 or https://api.us.bfl.ai/v1 via your CORS proxy.',
      ),
    }
  }
  if (protocol === 'bfl' && isBflEuUrl(genUrl) && /flux[-_.]?3[-_.]?1/i.test(sampleModel)) {
    return {
      ok: false,
      message: tr(
        'FLUX 3.1 Image 暂未部署于 EU/EEA 区域（api.eu.bfl.ai），请改用 https://api.bfl.ai/v1 或 https://api.us.bfl.ai/v1（需 EU 数据驻留请选 FLUX 3 或 FLUX.2）',
        'FLUX 3.1 Image is not deployed in EU/EEA (api.eu.bfl.ai). Use https://api.bfl.ai/v1 or https://api.us.bfl.ai/v1, or use FLUX 3 / FLUX.2 for EU residency.',
      ),
    }
  }
  if (protocol === 'fal' && isFalRealtimeOnlyModel(sampleModel)) {
    return {
      ok: false,
      message: tr(
        `fal.ai 端点 ${sampleModel} 为纯 WebSocket 实时流端点（wss://fal.run/...），不支持 HTTP POST 探测，请改选常规 HTTP 端点（如 google/nano-banana-3、fal-ai/flux-2/klein/9b）`,
        `fal.ai endpoint ${sampleModel} is WebSocket-only (wss://fal.run/...) and does not support HTTP POST probing.`,
      ),
    }
  }
  if (protocol === 'replicate') {
    try {
      checkReplicateModelGuard(sampleModel)
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      }
    }
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)
  let probeResp: Response
  try {
    probeResp = await fetch(genUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...probeAuthHeaders,
      },
      body: '{"__atelier_cors_probe__":true}',
      signal: ctrl.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    if (ctrl.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return {
        ok: false,
        message: tr(
          `连接生图端点超时（12 秒无响应）：${genUrl}`,
          `Timed out connecting to generation endpoint (12s): ${genUrl}`,
        ),
      }
    }
    if (isKnownCorsBlockedOfficialUrl(genUrl)) {
      return {
        ok: false,
        message: tr(
          '实测请求被浏览器拦截：该渠道官方直连不支持 CORS，请自行解决跨域（换为自建反代地址）',
          'Live probe blocked by browser: official direct endpoint does not support CORS. Please use your own CORS proxy.',
        ),
      }
    }
    return {
      ok: false,
      message: tr(
        `实测生图端点被浏览器拦截（未放行 CORS 跨域或地址不可达）：POST ${genUrl}`,
        `Live generation endpoint blocked by browser (CORS blocked or URL unreachable): POST ${genUrl}`,
      ),
    }
  } finally {
    clearTimeout(timer)
  }

  // 能拿到 Response 说明浏览器 OPTIONS 预检（含 POST + Content-Type + 鉴权头）与 ACAO 已实测通过
  if (probeResp.status === 401 || probeResp.status === 403) {
    if (!hasUserKey) {
      return {
        ok: true,
        message: tr(
          'CORS 跨域预检实测通过（浏览器可直连该生图端点，请填写 API Key 后保存）',
          'CORS preflight verified! Browser can reach this generation endpoint directly. Enter your API Key to use.',
        ),
      }
    }
    return {
      ok: false,
      message: tr(
        `CORS 跨域已连通，但 API Key 鉴权失败（HTTP ${probeResp.status}）`,
        `CORS passed, but API Key authentication failed (HTTP ${probeResp.status})`,
      ),
    }
  }

  if (probeResp.status === 404) {
    const modelInPath = MODEL_IN_PATH_PROTOCOLS.has(protocol)
    if (!modelInPath) {
      return {
        ok: false,
        message: tr(
          `CORS 已连通，但生图路径不存在（HTTP 404：${genUrl}），请检查协议格式或基础地址`,
          `CORS passed, but generation path returned HTTP 404 (${genUrl}). Check protocol or Base URL.`,
        ),
      }
    }
    if (userFirstModel) {
      return {
        ok: false,
        message: tr(
          `CORS 已连通，但模型路径返回 404（请检查模型 ID「${userFirstModel}」是否正确）`,
          `CORS passed, but model endpoint returned 404 (check model ID "${userFirstModel}")`,
        ),
      }
    }
  }

  if (probeResp.status >= 500) {
    return {
      ok: false,
      message: tr(
        `CORS 已连通，但目标服务端异常（HTTP ${probeResp.status}）`,
        `CORS passed, but server returned error (HTTP ${probeResp.status})`,
      ),
    }
  }

  // 14 §14.4.3：MiniMax Legacy `/v1/image_generation` 业务鉴权失败常返 HTTP 200 + `base_resp.status_code`（1004/2049 等），防止测活假绿灯
  if (protocol === 'minimax' && probeResp.status === 200) {
    try {
      const probeJson = (await probeResp.clone().json()) as {
        base_resp?: { status_code?: number | string; status_msg?: string }
      }
      const code = Number(probeJson?.base_resp?.status_code)
      if (code === 1003 || code === 1004 || code === 1016 || code === 2049) {
        if (!hasUserKey) {
          return {
            ok: true,
            message: tr(
              'CORS 跨域预检实测通过（浏览器可直连该生图端点，请填写 API Key 后保存）',
              'CORS preflight verified! Browser can reach this generation endpoint directly. Enter your API Key to use.',
            ),
          }
        }
        return {
          ok: false,
          message: tr(
            `CORS 已连通，但 MiniMax 业务鉴权失败（HTTP 200 · base_resp.status_code=${code}）：请核对 Key 是否有效或与国际站/中国站站点匹配`,
            `CORS passed, but MiniMax auth failed (HTTP 200 · base_resp.status_code=${code}): verify API Key and Global/China region isolation`,
          ),
        }
      }
    } catch {
      // ignore non-JSON body
    }
  }

  if (!hasUserKey) {
    return {
      ok: true,
      message: tr(
        'CORS 跨域预检实测通过（生图端点支持浏览器直连，请补充 API Key）',
        'CORS preflight verified (generation endpoint allows direct browser calls; add API Key to use)',
      ),
    }
  }

  // 第二步：若该协议提供 /models 端点，顺带尝试拉取模型数；即使该渠道不开放 /models，也以生图端点实测通过为准
  const modelsUrl = resolveModelsEndpoint(provider)
  if (modelsUrl) {
    try {
      const { models } = await fetchProviderModels(provider)
      return {
        ok: true,
        message: tr(
          `生图端点 CORS 与连接实测通过（获取到 ${models.length} 个可用模型，零计费）`,
          `Generation endpoint CORS & connection verified (${models.length} models found, zero-cost probe)`,
        ),
        modelCount: models.length,
      }
    } catch (err) {
      if (err instanceof ApiError && err.category === 'auth') {
        return {
          ok: false,
          message: err.message,
        }
      }
    }
  }

  return {
    ok: true,
    message: tr(
      '生图端点 CORS 跨域与鉴权预检实测通过（零计费探测正常）',
      'Generation endpoint CORS & auth preflight verified (zero-cost live probe passed)',
    ),
  }
}
