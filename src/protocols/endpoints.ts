import type { ProtocolId, ProviderConfig } from '@/types/studio'
import { getProtocolMeta, PROTOCOLS } from './types'

const COMPLETE_PATH =
  /\/(?:images(?:\/(?:generations(?:\/(?:raster|vector))?|edits|jobs|imageToImage|inpaint|outpaint|eraseRegion|replaceBackground|generateBackground|vectorize|removeBackground|crispUpscale|creativeUpscale|enhance|variateImage))?|services\/aigc\/(?:multimodal-generation\/generation|image-generation\/generation|text2image\/image-synthesis|image2image\/image-synthesis)|chat\/completions|responses|interactions|workflows\/.+\/(?:text_to_image|get_result)|image_generation(?:\/.+)?|h3_image_context_ir|models\/[^/]+:(?:generateContent|streamGenerateContent|predict)|models\/.+\/predictions|deployments\/.+\/predictions|v1\/(?:flux-(?:3(?:\.1)?-image(?:-klein)?|2-[a-z0-9-]+|kontext-(?:pro|max)|pro-1\.[01](?:-[a-z0-9-]+)?|pro(?:-finetuned)?|dev)|flux-tools\/[a-z0-9-]+))\/?$/i
const API_SUFFIX =
  /\/(?:images(?:\/(?:generations(?:\/(?:raster|vector))?|edits|models|imageToImage|inpaint|outpaint|eraseRegion|replaceBackground|generateBackground|vectorize|removeBackground|crispUpscale|creativeUpscale|enhance|variateImage))?|services\/aigc\/(?:multimodal-generation\/generation|image-generation\/generation|text2image\/image-synthesis|image2image\/image-synthesis)|image_generation|h3_image_context_ir|files\/(?:upload|delete)|chat\/completions|responses|models)\/?$/i

function parseUrl(value: string): URL | null {
  try {
    return new URL(value.trim())
  } catch {
    return null
  }
}

const OPENROUTER_HOSTS = new Set([
  'openrouter.ai',
  'www.openrouter.ai',
  'eu.openrouter.ai',
  'us.openrouter.ai',
])

const OPENROUTER_REGIONAL_HOSTS = new Set(['eu.openrouter.ai', 'us.openrouter.ai'])

export function isOpenRouterUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return OPENROUTER_HOSTS.has(host)
}

export function isOpenRouterRegionalUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return OPENROUTER_REGIONAL_HOSTS.has(host)
}

export function isVercelAiGatewayUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'ai-gateway.vercel.sh'
}

const OPENAI_REGIONAL_HOST_RE = /^(us|eu|au|ca|jp|in|sg|kr|gb|ae)\.api\.openai\.com$/

export function isOpenAIUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.openai.com' || OPENAI_REGIONAL_HOST_RE.test(host)
}

/**
 * 04 §4.1：提取 OpenAI 区域数据驻留前缀（如 us / eu / au / in / jp）；全球域名或非 OpenAI 地址返回 null
 */
export function getOpenAiDataResidencyRegion(value: string): string | null {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  const match = OPENAI_REGIONAL_HOST_RE.exec(host)
  return match ? match[1] : null
}

export function isGoogleOpenAiCompatUrl(value: string): boolean {
  const parsed = parseUrl(value)
  if (!parsed) return false
  return (
    parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
    /\/openai(?:\/|$)/i.test(parsed.pathname)
  )
}

export function isAzureOpenAIUrl(value: string): boolean {
  return /\.(?:openai\.azure\.com|services\.ai\.azure\.com)$/.test(
    parseUrl(value)?.hostname.toLowerCase() || '',
  )
}

/**
 * 13 §13.1：识别 Microsoft Foundry 官方资源域名（`*.services.ai.azure.com`）
 */
export function isMicrosoftFoundryUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host.endsWith('.services.ai.azure.com')
}

/**
 * 13 §13.1：识别显式 `/mai/v1/images/*` 专用协议路径（与 Azure OpenAI `/openai/*` 完全隔离）
 */
export function isMicrosoftMaiEndpointUrl(value: string): boolean {
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/mai\/v1(?:\/images(?:\/(?:generations|edits))?)?\/?$/.test(pathname)
}

/**
 * 13 §13.1 Project URL 剥离避坑：
 * 若配置了 Microsoft Foundry 项目端点（`/api/projects/<project>`）、Azure OpenAI 兼容端点（`/openai/v1` / `/openai/deployments/...`）
 * 或完整 `/mai/v1/images/*` 路径，拼接 MAI 路由前必须剥离后缀，仅保留资源根域名（自建反代则保留其自定义前缀）。
 */
export function normalizeMicrosoftMaiBaseUrl(rawUrl: string): string {
  const parsed = parseUrl(rawUrl)
  if (!parsed) return ''
  if (isMicrosoftFoundryUrl(rawUrl)) {
    return parsed.origin
  }
  const cleanedPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/api\/projects\/.*$/i, '')
    .replace(/\/openai(?:\/.*)?$/i, '')
    .replace(/\/mai\/v1(?:\/.*)?$/i, '')
    .replace(/\/images\/(?:generations|edits)\/?$/i, '')
  return `${parsed.origin}${cleanedPath}`
}

/**
 * 14 §14.1：识别 MiniMax 国际站官方域名（`api.minimax.io`，与中国站物理隔离）
 */
export function isMiniMaxGlobalUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.minimax.io'
}

/**
 * 14 §14.1：识别 MiniMax 中国站官方双域名（规范主域 `api.minimax.cn` 与线上活跃等效别名 `api.minimaxi.com`）
 */
export function isMiniMaxChinaUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.minimax.cn' || host === 'api.minimaxi.com'
}

/**
 * 14 §14.1：识别已废弃淘汰的早期旧域名 `api.minimax.chat`（区别于仍在活跃互通的 `api.minimaxi.com`）
 */
export function isMiniMaxDeprecatedChatUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.minimax.chat'
}

/**
 * 14 §14.1：识别 MiniMax 官方全部域名（国际站 / 中国站双域 / 已废弃旧域）
 */
export function isMiniMaxUrl(value: string): boolean {
  return (
    isMiniMaxGlobalUrl(value) || isMiniMaxChinaUrl(value) || isMiniMaxDeprecatedChatUrl(value)
  )
}

/**
 * 14 §14.1 & §14.3.5：识别 MiniMax Legacy 历史生图端点（`POST /v1/image_generation`，不含 Fireworks `/image_generation/{model}` 子段）
 */
export function isMiniMaxLegacyEndpointUrl(value: string): boolean {
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/(?:v\d+\/)?image_generation\/?$/.test(pathname)
}

/**
 * 14 §14.1 & §14.3.4：识别 MiniMax H3 独立同步提示词增强端点（顶层 `POST /v1/h3_image_context_ir`）
 */
export function isMiniMaxContextIrEndpointUrl(value: string): boolean {
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/(?:v\d+\/)?h3_image_context_ir\/?$/.test(pathname)
}

/**
 * 14 §14.1：识别 MiniMax 结果图临时 CDN / OSS 交付域名（统一按 ≤24 小时临时链接处理）
 */
export function isMiniMaxCdnUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host === 'video-product.cdn.minimax.io' ||
    host.endsWith('.cdn.minimax.io') ||
    host === 'hailuo-image-algeng-data.oss-cn-wulanchabu.aliyuncs.com'
  )
}

/**
 * 14 §14.1 路径后缀剥离避坑：
 * 剥离复用的 Anthropic 兼容后缀（`/anthropic`、`/anthropic/v1/messages`）及任意生图/文件/订阅端点尾缀，
 * 返回 MiniMax 根路径（保留自建反代自定义前缀，不含 `/v1`）。
 */
export function normalizeMiniMaxOriginRoot(rawUrl: string): string {
  const parsed = parseUrl(rawUrl)
  if (!parsed) return ''
  const cleanedPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/anthropic(?:\/v\d+)?(?:\/messages)?$/i, '')
    .replace(/\/backend\/account\/token_plan\/remains_percent$/i, '')
    .replace(
      /\/v\d+(?:\/(?:images(?:\/(?:generations|edits))?|image_generation|h3_image_context_ir|files(?:\/(?:upload|delete))?|messages|models))?$/i,
      '',
    )
    .replace(/\/(?:images(?:\/(?:generations|edits))?|image_generation|h3_image_context_ir|files(?:\/(?:upload|delete))?|models)$/i, '')
  return `${parsed.origin}${cleanedPath}`
}

/**
 * 14 §14.1：规范化 MiniMax API 基础地址至 `.../v1`（自动剥离 `/anthropic*` 与端点后缀）
 */
export function normalizeMiniMaxBaseUrl(rawUrl: string): string {
  const root = normalizeMiniMaxOriginRoot(rawUrl)
  return root ? `${root}/v1` : ''
}

function isMiniMaxLegacyModelId(model: string): boolean {
  const leaf = (model.trim().toLowerCase().split('/').pop() || '').trim()
  return /^image-01(?:$|[-_])/i.test(leaf)
}

export function isVertexAiUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'aiplatform.googleapis.com' || host.endsWith('-aiplatform.googleapis.com')
}

export function isGeminiDeveloperApiUrl(value: string): boolean {
  const parsed = parseUrl(value)
  if (!parsed) return false
  return (
    parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
    !/\/openai(?:\/|$)/i.test(parsed.pathname)
  )
}

/**
 * 05 §5.1.1：识别 Gemini Developer API 稳定版 `/v1` 路径（不含 `/v1beta`），
 * 用于拦截仅 `/v1beta` 开放的特性（IMAGE_PNG / background / task / Part.imageMetadata / Interactions NB3 特性）。
 */
export function isGeminiDevApiV1Url(value: string): boolean {
  if (!isGeminiDeveloperApiUrl(value)) return false
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/v1(?:\/|$)/.test(pathname) && !/\/v1beta\d*(?:\/|$)/.test(pathname)
}

/**
 * 05 §5.3.1.2 & §5.4.5.2：提取 Vertex AI 端点区域（如 `global`、`us`、`eu`、`us-central1`）
 */
export function getVertexAiLocation(value: string): string | null {
  const parsed = parseUrl(value)
  if (!parsed) return null
  const host = parsed.hostname.toLowerCase()
  if (host !== 'aiplatform.googleapis.com' && !host.endsWith('-aiplatform.googleapis.com')) {
    return null
  }
  const pathMatch = /\/locations\/([^/]+)/i.exec(parsed.pathname)
  if (pathMatch) return pathMatch[1].toLowerCase()
  const hostMatch = /^([a-z0-9-]+)-aiplatform\.googleapis\.com$/i.exec(host)
  if (hostMatch) return hostMatch[1].toLowerCase()
  return 'global'
}

/**
 * 05 §5.3.1.3：识别 Google Gemini / Vertex AI Interactions API 端点 (`.../interactions`)
 */
export function isGoogleInteractionsEndpoint(value: string): boolean {
  const parsed = parseUrl(value)
  if (!parsed) return false
  return /\/interactions\/?$/i.test(parsed.pathname)
}

export function isXaiOfficialUrl(value: string): boolean {
  return parseUrl(value)?.hostname.toLowerCase() === 'api.x.ai'
}

/**
 * 08 §8.1：识别 xAI 美国区域端点 `us.api.x.ai`（仅服务文本模型 grok-4.7/4.6，不提供图像/视频生成 API，请求必返 404）
 */
export function isXaiUsRegionalUrl(value: string): boolean {
  return parseUrl(value)?.hostname.toLowerCase() === 'us.api.x.ai'
}

export function isXaiUrl(value: string): boolean {
  return isXaiOfficialUrl(value) || isXaiUsRegionalUrl(value)
}

/**
 * 09 §9.1：识别 Black Forest Labs (BFL) 官方域名（含主域、区域多集群节点、历史单集群节点与旧后缀 *.bfl.ml）
 */
export function isBflUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host === 'bfl.ai' ||
    host.endsWith('.bfl.ai') ||
    host === 'bfl.ml' ||
    host.endsWith('.bfl.ml')
  )
}

/**
 * 09 §9.1：识别 BFL 欧洲区域多集群/旧节点（api.eu.bfl.ai / api.eu1.bfl.ai；FLUX 3.1 暂未部署于 EU/EEA）
 */
export function isBflEuUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.eu.bfl.ai' || host === 'api.eu1.bfl.ai' || host === 'api.eu.bfl.ml'
}

/**
 * 09 §9.1：识别 BFL 美国区域多集群/旧节点（api.us.bfl.ai / api.us1.bfl.ai / api.us2.bfl.ai）
 */
export function isBflUsUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host === 'api.us.bfl.ai' ||
    host === 'api.us1.bfl.ai' ||
    host === 'api.us2.bfl.ai' ||
    host === 'api.us.bfl.ml'
  )
}

/**
 * 09 §9.1：识别实际不存在的 BFL 域名 api.us2.bfl.ai（DNS 返回 ENOTFOUND）
 */
export function isBflNonExistentHostUrl(value: string): boolean {
  return parseUrl(value)?.hostname.toLowerCase() === 'api.us2.bfl.ai'
}

/**
 * 09 §9.1：识别不应在业务代码中直接提交的 BFL 历史单集群节点与旧后缀域名（api.us1 / api.eu1 / *.bfl.ml）
 */
export function isBflLegacyDirectHostUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host === 'api.us1.bfl.ai' ||
    host === 'api.eu1.bfl.ai' ||
    host === 'bfl.ml' ||
    host.endsWith('.bfl.ml')
  )
}

/**
 * 09 §9.1 & §9.4.5：识别 BFL 结果签名交付域名（delivery.*.bfl.ai 与 Azure Blob 存储域，均无浏览器 CORS 且禁带鉴权头）
 */
export function isBflDeliveryUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    (host.startsWith('delivery.') && (host.endsWith('.bfl.ai') || host.endsWith('.bfl.ml'))) ||
    host === 'bfldeliveryprod.blob.core.windows.net'
  )
}

const FAL_HOSTS = new Set([
  'fal.run',
  'queue.fal.run',
  'falrun.com',
  'queue.falrun.com',
  'api.fal.ai',
  'rest.fal.ai',
])

/**
 * 10 §10.1.1 & §10.1.2：识别 fal.ai 官方全链路网关域名（含高可用容灾备用域名 falrun.com / queue.falrun.com、Platform API 与 Storage REST）
 */
export function isFalUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return FAL_HOSTS.has(host)
}

/**
 * 10 §10.1.3：识别 fal.ai 队列网关域名（queue.fal.run / queue.falrun.com）
 */
export function isFalQueueUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'queue.fal.run' || host === 'queue.falrun.com'
}

/**
 * 10 §10.1.2 & §10.1.3：识别 fal.ai 容灾备用域名（falrun.com / queue.falrun.com）
 */
export function isFalBackupHostUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'falrun.com' || host === 'queue.falrun.com'
}

/**
 * 10 §10.1.1 & §10.1.5：识别 fal.ai CDN v3 媒体域名（v3b.fal.media / v3.fal.media，支持 CORS *）
 */
export function isFalMediaUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'v3b.fal.media' || host === 'v3.fal.media' || host.endsWith('.fal.media')
}

/**
 * 11 §11.1.1 & §11.4.8 #2：识别 Replicate 官方 REST API 域名（零浏览器 CORS 支持，须走自建反代）
 */
export function isReplicateUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'api.replicate.com'
}

/**
 * 11 §11.1.4 & §11.4.7：识别 Replicate 公网输出图交付 CDN 域名（1 小时过期，下载时无需且严禁附带 Authorization 头）
 */
export function isReplicateDeliveryUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'replicate.delivery' || host.endsWith('.replicate.delivery')
}

/**
 * 12 §12.1：识别 Recraft 官方 API 域名（浏览器直连触发 CORS 且暴露 Bearer Token，须走服务端/自建反代）
 */
export function isRecraftUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'external.api.recraft.ai'
}

/**
 * 12 §12.1：识别 Recraft 结果图 CDN 域名（公开签名链接，约保留 24 小时，下载免鉴权）
 */
export function isRecraftCdnUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'img.recraft.ai' || host.endsWith('.img.recraft.ai')
}

export type RecraftEndpointAction =
  | 'generations'
  | 'generations_raster'
  | 'generations_vector'
  | 'image_to_image'
  | 'inpaint'
  | 'outpaint'
  | 'replace_background'
  | 'generate_background'
  | 'variate'
  | 'erase_region'
  | 'vectorize'
  | 'remove_background'
  | 'crisp_upscale'
  | 'creative_upscale'
  | 'enhance'

const RECRAFT_ACTION_PATH_SEGMENT: Record<RecraftEndpointAction, string> = {
  generations: 'generations',
  generations_raster: 'generations/raster',
  generations_vector: 'generations/vector',
  image_to_image: 'imageToImage',
  inpaint: 'inpaint',
  outpaint: 'outpaint',
  replace_background: 'replaceBackground',
  generate_background: 'generateBackground',
  variate: 'variateImage',
  erase_region: 'eraseRegion',
  vectorize: 'vectorize',
  remove_background: 'removeBackground',
  crisp_upscale: 'crispUpscale',
  creative_upscale: 'creativeUpscale',
  enhance: 'enhance',
}

/**
 * 12 §12.3.1 & §12.3.7：识别 Recraft 原生专用工具/无 model 端点别名（如 recraft/vectorize、crispUpscale 等）
 */
export function resolveRecraftToolModelAction(model: string): RecraftEndpointAction | null {
  const clean = model
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/^recraft(?:-ai)?\//, '')
  if (/^vectorize(?:[-_./]pro)?$/i.test(clean)) return 'vectorize'
  if (/^remove[-_]?background$/i.test(clean)) return 'remove_background'
  if (/^crisp[-_]?upscale$|^upscale\/crisp$/i.test(clean)) return 'crisp_upscale'
  if (/^creative[-_]?upscale$|^upscale\/creative$/i.test(clean)) return 'creative_upscale'
  if (/^enhance$/i.test(clean)) return 'enhance'
  if (/^erase[-_]?region$/i.test(clean)) return 'erase_region'
  if (/^variate(?:[-_]?image)?$|^remix$/i.test(clean)) return 'variate'
  return null
}

const REPLICATE_UNOFFICIAL_MODELS = new Set([
  'replicate/flux-3-klein-image-lora',
  'replicate/qwen-image-2.1-lora',
  'prunaai/hidream-l1-full',
  'prunaai/hidream-l1-dev',
  'prunaai/z-image',
  'prunaai/z-image-turbo-img2img',
  'prunaai/z-image-turbo-inpaint',
  'prunaai/z-image-turbo-controlnet',
  'prunaai/z-image-turbo-lora',
])

/**
 * 11 §11.1.2 & §11.2 & §11.4.5：识别 `is_official: false` 版本锁定模型（严禁调用免版本 /v1/models/{slug}/predictions，必须走 POST /v1/predictions + 64位 version hash）
 */
export function isReplicateUnofficialModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^\/+/, '').split(':')[0]
  return REPLICATE_UNOFFICIAL_MODELS.has(clean)
}

/**
 * 10 §10.1.2 (3) & §10.2.1 D & §10.2.9 B：识别仅支持双向 WebSocket (`wss://fal.run/...`) 的纯实时流端点（Queue OpenAPI paths 为 {}）
 */
export function isFalRealtimeOnlyModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^\/+/, '')
  return (
    clean === 'fal-ai/flux-2/klein/realtime' ||
    clean === 'krea/v3/realtime' ||
    clean === 'fal-ai/fast-lcm-diffusion' ||
    /\/realtime$/i.test(clean)
  )
}

/**
 * 10 §10.1.3 核心避坑规则：Queue Status / Result / Cancel URL 路径必须剥离前两段 `{owner}/{app}` 之后的全部 Subpath，否则网关返回 HTTP 405
 */
export function getFalBaseEndpointId(endpointId: string): string {
  const parts = endpointId
    .trim()
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts.join('/')
}

/**
 * 10 §10.1.3 避坑 #1：通过容灾备用域名 queue.falrun.com 或自定义反代提交队列任务时，同步改写服务端返回的 status_url / response_url / cancel_url 主机名
 */
export function rewriteFalQueueUrlHost(targetUrl: string, submittedUrl: string): string {
  try {
    const target = new URL(targetUrl)
    const submitted = new URL(submittedUrl)
    const targetHost = target.hostname.toLowerCase()
    const subHost = submitted.hostname.toLowerCase()
    if (targetHost === subHost) return targetUrl
    if (
      (targetHost === 'queue.fal.run' || targetHost === 'queue.falrun.com') &&
      (subHost === 'queue.falrun.com' ||
        subHost === 'queue.fal.run' ||
        (!isFalUrl(submittedUrl) && subHost !== targetHost))
    ) {
      target.protocol = submitted.protocol
      target.host = submitted.host
      return target.toString()
    }
    return targetUrl
  } catch {
    return targetUrl
  }
}

export type VolcengineRegion = 'cn-beijing' | 'ap-southeast-1' | 'eu-west-1'

/**
 * 07 §7.1.1：识别中国大陆火山方舟官方域名（ark.cn-beijing.volces.com 等）
 */
export function isVolcengineChinaUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'ark.cn-beijing.volces.com' || /^ark\.[a-z0-9-]+\.volces\.com$/.test(host)
}

/**
 * 07 §7.1.1：识别海外 BytePlus ModelArk 官方域名（ap-southeast / eu-west）
 */
export function isBytePlusUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host === 'ark.ap-southeast.bytepluses.com' ||
    host === 'ark.eu-west.bytepluses.com' ||
    /^ark\.[a-z0-9-]+\.bytepluses\.com$/.test(host)
  )
}

export function isVolcengineArkUrl(value: string): boolean {
  return isVolcengineChinaUrl(value) || isBytePlusUrl(value)
}

/**
 * 07 §7.1.1：提取火山方舟 / BytePlus 官方地域（自定义反代返回 null）
 */
export function getVolcengineRegion(value: string): VolcengineRegion | null {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  if (host === 'ark.cn-beijing.volces.com' || /^ark\.cn-[a-z0-9-]+\.volces\.com$/.test(host)) {
    return 'cn-beijing'
  }
  if (host === 'ark.ap-southeast.bytepluses.com' || host.startsWith('ark.ap-southeast.')) {
    return 'ap-southeast-1'
  }
  if (host === 'ark.eu-west.bytepluses.com' || host.startsWith('ark.eu-west.')) {
    return 'eu-west-1'
  }
  return null
}

/**
 * 07 §7.1.1 & §7.1.2：识别 Agent Plan (AFP) 订阅专属路径 `/api/plan/v3`
 */
export function isVolcenginePlanUrl(value: string): boolean {
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/api\/plan\/v3(?:\/|$)/.test(pathname)
}

/**
 * 07 §7.1.1 & §7.1.2：识别纯代码套餐路径 `/api/coding/v3`（不支持任何生图模型）
 */
export function isVolcengineCodingUrl(value: string): boolean {
  const pathname = parseUrl(value)?.pathname.toLowerCase() || ''
  return /\/api\/coding\/v3(?:\/|$)/.test(pathname)
}

export type DashScopeRegion =
  | 'cn-beijing'
  | 'ap-southeast-1'
  | 'us-east-1'
  | 'eu-central-1'
  | 'ap-northeast-1'
  | 'cn-hongkong'

const DASHSCOPE_REGIONS = new Set<string>([
  'cn-beijing',
  'ap-southeast-1',
  'us-east-1',
  'eu-central-1',
  'ap-northeast-1',
  'cn-hongkong',
])

const DASHSCOPE_SHARED_HOST_REGION: Record<string, DashScopeRegion> = {
  'dashscope.aliyuncs.com': 'cn-beijing',
  'dashscope-intl.aliyuncs.com': 'ap-southeast-1',
  'dashscope-us.aliyuncs.com': 'us-east-1',
  'cn-hongkong.dashscope.aliyuncs.com': 'cn-hongkong',
}

/**
 * 06 §6.1.1：识别仅限北京交互式 AI 编程工具的 Token Plan / Coding Plan 域名（不支持图像原生 /api/v1 端点）
 */
export function isDashScopeCodingOrTokenPlanUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host === 'coding.dashscope.aliyuncs.com' || /^token-plan\.[a-z0-9-]+\.maas\.aliyuncs\.com$/.test(host)
}

/**
 * 06 §6.1.2：识别百炼试用域名 `trial.{region}.maas.aliyuncs.com`
 */
export function isDashScopeTrialUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return /^trial\.[a-z0-9-]+\.maas\.aliyuncs\.com$/.test(host)
}

/**
 * 06 §6.1.2：识别百炼业务空间专属 MaaS 域名 `{WorkspaceId}.{region}.maas.aliyuncs.com`
 */
export function isDashScopeDedicatedMaasUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    host.endsWith('.maas.aliyuncs.com') &&
    !isDashScopeCodingOrTokenPlanUrl(value) &&
    !isDashScopeTrialUrl(value)
  )
}

/**
 * 06 §6.1.2：识别传统共享域名 `dashscope*.aliyuncs.com`（不挂载 `/compatible-mode/v1/images/generations`）
 */
export function isDashScopeSharedDomainUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return host in DASHSCOPE_SHARED_HOST_REGION
}

export function isDashScopeUrl(value: string): boolean {
  return (
    isDashScopeDedicatedMaasUrl(value) ||
    isDashScopeTrialUrl(value) ||
    isDashScopeSharedDomainUrl(value) ||
    isDashScopeCodingOrTokenPlanUrl(value)
  )
}

/**
 * 06 §6.1.2：提取百炼官方域名所属地域（自定义反代域名返回 null）
 */
export function getDashScopeRegion(value: string): DashScopeRegion | null {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  if (!host) return null
  if (host === 'coding.dashscope.aliyuncs.com') return 'cn-beijing'
  if (host in DASHSCOPE_SHARED_HOST_REGION) return DASHSCOPE_SHARED_HOST_REGION[host]
  const maasMatch = /^[^.]+\.([a-z0-9-]+)\.maas\.aliyuncs\.com$/.exec(host)
  if (maasMatch && DASHSCOPE_REGIONS.has(maasMatch[1])) {
    return maasMatch[1] as DashScopeRegion
  }
  return null
}

/**
 * 06 §6.1.3 & §6.3.10：百炼托管可灵 (kling/*) 与生数 (vidu/*) 仅走新版统一异步端点 `/api/v1/services/aigc/image-generation/generation`
 */
export function isDashScopeAsyncImageGenModel(model: string): boolean {
  const trimmed = model.trim().toLowerCase()
  return (
    /^(?:kling|vidu)\//i.test(trimmed) ||
    /^kling-v[34]-(?:omni-|long-)?image-generation$/i.test(trimmed) ||
    /^vidu[^/]*_reference2image$/i.test(trimmed)
  )
}

export function isDashScopeImage2ImageModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  return /^(?:wan2[-_.]?5[-_.]i2i|wanx2[-_.]?1[-_.]imageedit|qwen[-_.]mt[-_.]image)/i.test(clean)
}

export function isDashScopeLegacyAsyncModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  if (isDashScopeImage2ImageModel(clean) || isDashScopeAsyncImageGenModel(model)) return false
  return (
    /^(?:wanx|wan2[-_.]?[0-5][-_.]t2i)/i.test(clean) ||
    /^qwen-image(?:-plus(?:-\d{4}-\d{2}-\d{2})?)?$/i.test(clean)
  )
}

export function isDashScopeNativeMultimodalModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  if (
    isDashScopeLegacyAsyncModel(clean) ||
    isDashScopeImage2ImageModel(clean) ||
    isDashScopeAsyncImageGenModel(model)
  ) {
    return false
  }
  return /^(?:wan2[-_.]?[6-9]|qwen-image|z-image)/i.test(clean)
}

/**
 * 06 §6.1.3 & §6.3.1：仅 `qwen-image-3.0*` 与 `qwen-image-2.1*` 支持百炼 OpenAI 兼容 `/compatible-mode/v1/images/generations`
 */
export function isDashScopeOpenAiCompatModel(model: string): boolean {
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  return /^qwen-image-(?:3\.0|2\.1)(?:$|[-_.])/i.test(clean)
}

/**
 * 按 10-fal-ai.md（2026-12 官方多命名空间路径规范）把文生图模型映射到对应的改图/重绘/Remix/Multi 端点，
 * 并标示纯文生图模型（防止带参考图直接砸 T2I 路径吃 422）。
 */
export function resolveFalEditModelPath(
  rawModel: string,
  refCount = 1,
  hasMask = false,
): { path: string; supportsEdit: boolean } {
  const clean = rawModel.trim().replace(/^\/+/, '')
  if (!clean) return { path: clean, supportsEdit: true }

  // 1) FLUX Kontext Pro / Max：单图保持原路径，多图（>1）自动切 /multi
  if (/^fal-ai\/flux-pro\/kontext(?:\/max)?$/i.test(clean)) {
    return { path: refCount > 1 ? `${clean}/multi` : clean, supportsEdit: true }
  }
  // 2) FLUX 1.1 Pro Ultra 支持可选单张参考图引导（image_url + image_prompt_strength）
  if (/^fal-ai\/flux-pro\/v1\.1-ultra(?:\/finetuned)?$/i.test(clean)) {
    return { path: clean, supportsEdit: true }
  }
  // 3) Wan 2.6 文生图支持可选单张 image_url，多图自动切 wan/v2.6/image-to-image
  if (/^wan\/v2\.6\/text-to-image$/i.test(clean)) {
    return { path: refCount > 1 ? 'wan/v2.6/image-to-image' : clean, supportsEdit: true }
  }
  // 4) 本身接受可选/必填参考图的生成或专用工具端点（保持原路径）
  if (
    /^recraft\/v4\/(?:style\/|pro\/create-style$|create-style$)/i.test(clean) ||
    /^fal-ai\/recraft\/v3\/create-style$/i.test(clean) ||
    /^ideogram\/vector\/text-to-vector$/i.test(clean) ||
    /^bria\/fibo\/generate$/i.test(clean) ||
    /^fal-ai\/hidream-o1-image\/dev$/i.test(clean) ||
    /(?:\/edit(?:-image)?(?:\/lora)?|\/image-to-image|\/image-to-vector|\/remix|\/multi|\/kontext|\/inpaint|\/outpaint|\/reframe|\/replace-background|\/upscal|\/upsampl|\/layerize(?:-text)?|\/layer-decomposition|\/segment|\/dense-perception|\/video-to-image|\/virtual-try-on|\/reimagine|\/product-shot|\/rmbg-3|\/background\/remove|\/remove-background|\/vectorize|\/genfill|\/eraser|\/long-image|\/unlimited-svg|\/qwen-image-layered|\/qwen-image-edit-2511|\/qwen-image-edit-plus)(?:$|\/)/i.test(
      clean,
    )
  ) {
    return { path: clean, supportsEdit: true }
  }
  // 5) 严格纯文生图模型（无对应编辑子路由，带参考图前置拦截）
  if (
    /^(?:fal-ai\/(?:flux\/schnell|flux-pro(?:\/v1\.1)?$|imagen4(?:\/|$)|bytedance\/seedream\/v3\/|recraft\/v4(?:\.1)?\/|z-image\/|hidream-i1-|stable-diffusion-v35-|bria\/text-to-image\/|qwen-image(?:-2512)?$|ideogram\/v3\/generate-transparent$|hunyuan-image\/v3\/text-to-image$|ernie-image(?:\/|$))|recraft\/v4\.1\/flash(?:\/v2)?\/text-to-image|krea\/v2\/)/i.test(
      clean,
    )
  ) {
    return { path: clean, supportsEdit: false }
  }
  // 6) BFL FLUX 3 / 3.1 / 3 Klein（含 /fast/ 与 /lora）：text-to-image -> edit-image
  if (/^blackforestlabs\/flux-3(?:\.1)?(?:\/[^/]+)*\/text-to-image(\/lora)?$/i.test(clean)) {
    return {
      path: clean.replace(/\/text-to-image(\/lora)?$/i, '/edit-image$1'),
      supportsEdit: true,
    }
  }
  // 7) FLUX.2 Klein Base LoRA：.../base/lora -> .../base/edit/lora
  if (/^fal-ai\/flux-2\/klein\/(?:9b|4b)\/base\/lora$/i.test(clean)) {
    return { path: clean.replace(/\/lora$/i, '/edit/lora'), supportsEdit: true }
  }
  // 8) 多厂商统一 text-to-image -> edit 映射（GPT Image 2.5/2.6、Seedream 4–5.5、Qwen 3、Wan 2.7、Grok 2.0/Quality、MAI 2.7 / 2.7-Flash、Krea 3、MiniMax H3、Meta Muse、Luma Uni-1、混元 V3 Instruct）
  if (
    /^(?:openai\/gpt-image-2\.[56]|(?:fal-ai\/)?bytedance\/seedream\/v(?:4|4\.5|5|5\.5)|fal-ai\/qwen-image-2|alibaba\/qwen-image-3|fal-ai\/wan\/v2\.7|xai\/grok-imagine-image\/(?:v2\.0|quality)|microsoft\/mai-image-2\.7(?:-flash)?|krea\/v3|minimax\/h3-image|meta\/muse-image|luma\/agent\/uni-1\/v1|fal-ai\/hunyuan-image\/v3\/instruct)(?:\/[^/]+)*\/text-to-image(\/lora)?$/i.test(
      clean,
    )
  ) {
    return {
      path: clean.replace(/\/text-to-image(\/lora)?$/i, '/edit$1'),
      supportsEdit: true,
    }
  }
  // 9) 根路径追加 /edit（Nano Banana 全系、Gemini 别名、GPT Image 2、Grok 1.0、FLUX.2 全系、Ideogram 4.5/4.6、HiDream-O1、Luma Uni-1 Max）
  if (
    /(?:^|\/)nano[-_.]?banana(?:[-_.]?(?:3|2\.1|2|pro|lite))?$/i.test(clean) ||
    /^fal-ai\/gemini-(?:25|3\.1)-flash-image(?:-preview)?$/i.test(clean) ||
    /^openai\/gpt-image-2$/i.test(clean) ||
    /^xai\/grok-imagine-image$/i.test(clean) ||
    /^fal-ai\/flux-2(?:[-_.](?:pro|max|flex|dev)|\/(?:turbo|flash|lora|klein\/(?:9b|4b)(?:\/base)?))?$/i.test(
      clean,
    ) ||
    /^ideogram\/v4\.[56]$/i.test(clean) ||
    /^fal-ai\/hidream-o1-image$/i.test(clean) ||
    /^luma\/agent\/uni-1\/v1\/max$/i.test(clean)
  ) {
    return { path: `${clean}/edit`, supportsEdit: true }
  }
  // 10) 特殊后缀映射
  if (/^kling\/v4\/text-to-image$/i.test(clean)) {
    return { path: 'kling/v4/image-to-image', supportsEdit: true }
  }
  if (/^bria\/fibo-2\/generate$/i.test(clean)) {
    return { path: 'bria/fibo-2/edit', supportsEdit: true }
  }
  if (/^fal-ai\/recraft\/v3\/text-to-image$/i.test(clean) || /^fal-ai\/recraft[-_.]?v3$/i.test(clean)) {
    return { path: 'fal-ai/recraft/v3/image-to-image', supportsEdit: true }
  }
  if (/^fal-ai\/ideogram\/v3$/i.test(clean)) {
    return { path: hasMask ? 'fal-ai/ideogram/v3/edit' : 'fal-ai/ideogram/v3/remix', supportsEdit: true }
  }
  if (/^ideogram\/v4$/i.test(clean)) {
    return { path: 'ideogram/v4/image-to-image', supportsEdit: true }
  }
  if (/^fal-ai\/flux(?:\/dev|-lora)$/i.test(clean)) {
    return { path: `${clean}/image-to-image`, supportsEdit: true }
  }
  return { path: clean, supportsEdit: true }
}

const NON_CORS_OFFICIAL_HOSTS = new Set([
  'api.bfl.ai',
  'api.eu.bfl.ai',
  'api.us.bfl.ai',
  'api.us1.bfl.ai',
  'api.us2.bfl.ai',
  'api.eu1.bfl.ai',
  'api.replicate.com',
  'external.api.recraft.ai',
])

/**
 * 判断地址是否指向已确认不返回 Access-Control-Allow-Origin、浏览器直连必撞 CORS 的官方域名
 */
export function isKnownCorsBlockedOfficialUrl(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase() || ''
  return (
    NON_CORS_OFFICIAL_HOSTS.has(host) ||
    host === 'bfl.ml' ||
    host.endsWith('.bfl.ml') ||
    isBflDeliveryUrl(value) ||
    isMicrosoftFoundryUrl(value)
  )
}

export function resolveProtocol(provider: Pick<ProviderConfig, 'protocol' | 'baseURL'>): ProtocolId {
  if (provider.protocol && provider.protocol !== 'auto') return provider.protocol
  const parsed = parseUrl(provider.baseURL)
  const host = parsed?.hostname.toLowerCase() || ''
  if (!host) return 'openai-images'
  const pathname = parsed?.pathname.toLowerCase() || ''

  // 显式端点路径优先于域名推断（防止 openrouter.ai/.../chat/completions、api.openai.com/v1/responses、gemini .../v1beta/openai/images/generations、foundry .../mai/v1/...、minimax /v1/image_generation 误路由）
  if (isMicrosoftMaiEndpointUrl(provider.baseURL)) return 'microsoft-mai'
  if (
    isMiniMaxLegacyEndpointUrl(provider.baseURL) ||
    isMiniMaxContextIrEndpointUrl(provider.baseURL)
  ) {
    return 'minimax'
  }
  if (/\/chat\/completions\/?$/.test(pathname)) return 'chat-image'
  if (/\/responses\/?$/.test(pathname)) return 'responses-image'
  if (/:(?:generatecontent|streamgeneratecontent|predict)\/?$/i.test(pathname)) {
    return 'google-gemini'
  }
  if (
    /\/interactions\/?$/i.test(pathname) &&
    (host === 'generativelanguage.googleapis.com' || isVertexAiUrl(provider.baseURL))
  ) {
    return 'google-gemini'
  }
  if (isGoogleOpenAiCompatUrl(provider.baseURL)) {
    return 'openai-images'
  }
  if (isOpenAIUrl(provider.baseURL)) {
    return 'openai-images'
  }
  if (isMiniMaxUrl(provider.baseURL)) {
    return 'minimax'
  }

  if (isVertexAiUrl(provider.baseURL)) return 'google-gemini'
  if (host.endsWith('.maas.aliyuncs.com') || host === 'coding.dashscope.aliyuncs.com') return 'dashscope'
  if (host === 'bfl.ml' || host.endsWith('.bfl.ml')) return 'bfl'
  for (const meta of PROTOCOLS) {
    if (meta.id !== 'auto' && meta.hosts.includes(host)) return meta.id
  }
  return 'openai-images'
}

export function isCompleteEndpoint(url: string): boolean {
  return COMPLETE_PATH.test(parseUrl(url)?.pathname || '')
}

export function normalizedApiBase(baseURL: string, protocol: ProtocolId): string {
  const meta = getProtocolMeta(protocol)
  const raw = baseURL.trim() || meta.defaultBaseUrl
  if (protocol === 'microsoft-mai') {
    return normalizeMicrosoftMaiBaseUrl(raw)
  }
  if (protocol === 'minimax') {
    return normalizeMiniMaxBaseUrl(raw)
  }
  const url = parseUrl(raw)
  if (!url) return ''
  let path = url.pathname.replace(/\/+$/, '').replace(API_SUFFIX, '')

  if (
    protocol === 'openrouter' ||
    (isOpenRouterUrl(raw) && ['chat-image', 'responses-image'].includes(protocol))
  ) {
    if (!path || path === '/api') path = '/api/v1'
  } else if (
    ['openai-images', 'chat-image', 'responses-image', 'custom-json', 'xai', 'together'].includes(
      protocol,
    )
  ) {
    if (!/\/v\d+(?:beta\d*)?(?:\/openai)?$/i.test(path)) path += '/v1'
  } else if (!path && meta.defaultBaseUrl) {
    path = parseUrl(meta.defaultBaseUrl)?.pathname.replace(/\/+$/, '') || ''
  }
  return `${url.origin}${path}`
}

function extractMaiApiVersionSearch(rawUrl: string): string {
  const parsed = parseUrl(rawUrl)
  const apiVersion = parsed?.searchParams.get('api-version')?.trim()
  return apiVersion ? `?api-version=${encodeURIComponent(apiVersion)}` : ''
}

export function resolveImageEndpoint(
  provider: ProviderConfig,
  model: string,
  editing: boolean,
  editOpts: { refCount?: number; hasMask?: boolean; recraftAction?: RecraftEndpointAction } = {},
): string {
  if (editing && provider.editEndpoint.trim()) return provider.editEndpoint.trim()
  const raw = provider.baseURL.trim()
  const protocol = resolveProtocol(provider)
  if (provider.endpointMode === 'full') return raw
  if (provider.endpointMode === 'auto' && raw && isCompleteEndpoint(raw)) {
    if (protocol === 'microsoft-mai') {
      const search = extractMaiApiVersionSearch(raw)
      const baseRoot = normalizeMicrosoftMaiBaseUrl(raw)
      return baseRoot
        ? `${baseRoot}/mai/v1/images/${editing ? 'edits' : 'generations'}${search}`
        : raw
    }
    if (protocol === 'minimax') {
      if (isMiniMaxContextIrEndpointUrl(raw)) return raw.replace(/\/+$/, '')
      const baseV1 = normalizeMiniMaxBaseUrl(raw)
      if (!baseV1) return raw
      if (isMiniMaxLegacyModelId(model)) {
        return `${baseV1}/image_generation`
      }
      return `${baseV1}/images/${editing ? 'edits' : 'generations'}`
    }
    if (
      editing &&
      /\/images\/generations\/?$/i.test(raw) &&
      ['openai-images', 'xai'].includes(protocol)
    ) {
      return raw.replace(/\/images\/generations\/?$/i, '/images/edits')
    }
    if (protocol === 'recraft' && /\/images\/generations\/?$/i.test(raw)) {
      const action =
        editOpts.recraftAction ||
        resolveRecraftToolModelAction(model) ||
        (editing ? (editOpts.hasMask ? 'inpaint' : 'image_to_image') : 'generations')
      if (action !== 'generations') {
        return raw.replace(
          /\/images\/generations\/?$/i,
          `/images/${RECRAFT_ACTION_PATH_SEGMENT[action]}`,
        )
      }
    }
    // 07 §7.1.2：方舟按量及 Agent Plan 路径末尾严禁多余斜杠
    if (protocol === 'volcengine') {
      return raw.replace(/\/+$/, '')
    }
    return raw
  }

  const base = normalizedApiBase(raw, protocol)
  if (!base) return ''

  switch (protocol) {
    case 'openrouter':
      return `${base}/images`
    case 'chat-image':
      return `${base}/chat/completions`
    case 'responses-image':
      return `${base}/responses`
    case 'google-gemini': {
      const slug = model.replace(/^models\//, '')
      const action = /^(?:imagen|virtual-try-on|imagegeneration|imagetext)/i.test(slug)
        ? 'predict'
        : 'generateContent'
      return `${base}/models/${encodeURIComponent(slug)}:${action}`
    }
    case 'dashscope': {
      const origin = parseUrl(base)?.origin || base.replace(/\/(?:api\/v1|compatible-mode(?:\/v\d+)?)$/i, '')
      if (isDashScopeTrialUrl(base)) {
        return `${origin}/compatible-mode/v1/images/generations`
      }
      if (isDashScopeAsyncImageGenModel(model)) {
        return `${origin}/api/v1/services/aigc/image-generation/generation`
      }
      if (isDashScopeImage2ImageModel(model)) {
        return `${origin}/api/v1/services/aigc/image2image/image-synthesis`
      }
      if (isDashScopeLegacyAsyncModel(model)) {
        return `${origin}/api/v1/services/aigc/text2image/image-synthesis`
      }
      // 06 §6.1.2 & §6.3.5：法兰克福（eu-central-1）对 wan2.6-image / wan2.6-t2i 仅支持异步端点
      const region = getDashScopeRegion(base)
      const cleanModel = model.trim().toLowerCase().replace(/^[^/]+\//, '')
      if (region === 'eu-central-1' && /^wan2[-_.]?6[-_.](?:image|t2i)$/i.test(cleanModel)) {
        return `${origin}/api/v1/services/aigc/image-generation/generation`
      }
      if (/\/compatible-mode(?:\/v\d+)?$/i.test(base) && !editing && !isDashScopeNativeMultimodalModel(model)) {
        return `${base}/images/generations`
      }
      return `${origin}/api/v1/services/aigc/multimodal-generation/generation`
    }
    case 'volcengine':
    case 'together':
    case 'custom-json':
      return `${base}/images/generations`
    case 'xai':
      return `${base}/images/${editing ? 'edits' : 'generations'}`
    case 'recraft': {
      const action =
        editOpts.recraftAction ||
        resolveRecraftToolModelAction(model) ||
        (editing ? (editOpts.hasMask ? 'inpaint' : 'image_to_image') : 'generations')
      return `${base}/images/${RECRAFT_ACTION_PATH_SEGMENT[action]}`
    }
    case 'microsoft-mai': {
      const search = extractMaiApiVersionSearch(raw)
      return `${base}/mai/v1/images/${editing ? 'edits' : 'generations'}${search}`
    }
    case 'minimax':
      return isMiniMaxLegacyModelId(model)
        ? `${base}/image_generation`
        : `${base}/images/${editing ? 'edits' : 'generations'}`
    case 'bfl': {
      // 09 §9.2：支持两段路径如 flux-tools/outpainting-v1，仅剥离意外粘带的 v1/ 或厂商前缀
      const cleanBflModel = model
        .trim()
        .replace(/^\/+/, '')
        .replace(/^(?:v1|black-forest-labs|blackforestlabs|bfl)\//i, '')
      const encoded = cleanBflModel
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/')
      if (!encoded) return base
      const lowerBase = base.toLowerCase()
      const lowerSuffix = `/${encoded.toLowerCase()}`
      if (lowerBase.endsWith(lowerSuffix)) return base
      return `${base}/${encoded}`
    }
    case 'fal': {
      const cleanFalModel = model.replace(/^\/+/, '')
      if (editing) {
        return `${base}/${resolveFalEditModelPath(cleanFalModel, editOpts.refCount ?? 1, !!editOpts.hasMask).path}`
      }
      return `${base}/${cleanFalModel}`
    }
    case 'replicate': {
      const cleanModel = model.trim().replace(/^\/+/, '')
      if (
        cleanModel.includes(':') ||
        /^[0-9a-f]{64}$/i.test(cleanModel) ||
        isReplicateUnofficialModel(cleanModel)
      ) {
        return `${base}/predictions`
      }
      if (cleanModel.startsWith('deployments/')) return `${base}/${cleanModel}/predictions`
      return `${base}/models/${cleanModel}/predictions`
    }
    case 'fireworks': {
      const cleanFw = model.replace(/^\/+/, '')
      const fullPath = cleanFw.startsWith('accounts/')
        ? cleanFw
        : `accounts/fireworks/models/${cleanFw}`
      if (/kontext/i.test(fullPath)) {
        return `${base}/workflows/${fullPath}`
      }
      return `${base}/workflows/${fullPath}/text_to_image`
    }
    case 'deepinfra': {
      const cleanModel = model.replace(/^\/+/, '')
      if (/\/openai(?:\/v\d+)?$/i.test(base)) {
        return `${base}/images/${editing ? 'edits' : 'generations'}`
      }
      // DeepInfra 2026 全部 38 个在役模型（含编辑/超分/工具）均原生走 JSON /v1/inference/{model}；
      // 仅当用户显式填了 /v1/openai 基础地址或 editEndpoint 时才走 OpenAI 兼容层
      return `${base}/${cleanModel}`
    }
    case 'openai-images':
    default:
      return `${base}/images/${editing ? 'edits' : 'generations'}`
  }
}

export function resolveModelsEndpoint(provider: ProviderConfig): string {
  if (provider.modelsEndpoint.trim()) return provider.modelsEndpoint.trim()
  const raw = provider.baseURL.trim()
  const protocol = resolveProtocol(provider)
  if (provider.endpointMode === 'full' && !isCompleteEndpoint(raw)) return ''
  const base = normalizedApiBase(raw, protocol)
  if (!base) return ''

  if (protocol === 'openrouter') return `${base}/images/models`
  if (protocol === 'chat-image' && isOpenRouterUrl(base)) {
    return `${base}/models?output_modalities=image`
  }
  if (protocol === 'google-gemini' && isGoogleInteractionsEndpoint(raw)) {
    return ''
  }
  // 08 §8.2.2：xAI 官方生图专用目录端点 `/v1/image-generation-models`（us.api.x.ai 仅服务文本模型）
  if (protocol === 'xai' && isXaiOfficialUrl(base)) {
    return `${base}/image-generation-models`
  }
  if (protocol === 'xai' && isXaiUsRegionalUrl(base)) {
    return ''
  }
  // 10 §10.1.1 #5 & §10.1.8：fal.ai Platform API v1 模型检索端点原生支持浏览器 CORS（Access-Control-Allow-Origin: *）
  if (protocol === 'fal' && isFalUrl(base)) {
    return 'https://api.fal.ai/v1/models?category=text-to-image&status=active'
  }
  if (
    [
      'bfl',
      'fal',
      'replicate',
      'fireworks',
      'deepinfra',
      'recraft',
      'microsoft-mai',
      'minimax',
    ].includes(protocol)
  ) {
    return ''
  }
  return `${base}/models`
}

export function buildAuthHeaders(provider: Pick<ProviderConfig, 'apiKey' | 'authMode' | 'protocol' | 'baseURL'>): Record<string, string> {
  const key = provider.apiKey.trim()
  if (!key) return {}
  if (provider.authMode === 'key') return { Authorization: `Key ${key}` }
  if (provider.authMode === 'bearer') return { Authorization: `Bearer ${key}` }
  if (
    provider.authMode === 'api-key' ||
    provider.authMode === 'x-api-key' ||
    provider.authMode === 'x-key' ||
    provider.authMode === 'x-goog-api-key'
  ) {
    return { [provider.authMode]: key }
  }

  const protocol = resolveProtocol(provider)
  // 13 §13.1：Microsoft Foundry MAI 原生鉴权支持二选一——Foundry API Key (`api-key`) 或 Microsoft Entra ID JWT (`Authorization: Bearer`)
  if (protocol === 'microsoft-mai') {
    if (/^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/.test(key)) {
      return { Authorization: `Bearer ${key}` }
    }
    return { 'api-key': key }
  }
  if (isAzureOpenAIUrl(provider.baseURL)) return { 'api-key': key }
  if (isVertexAiUrl(provider.baseURL)) return { Authorization: `Bearer ${key}` }
  if (protocol === 'google-gemini') return { 'x-goog-api-key': key }
  if (protocol === 'bfl') return { 'x-key': key }
  if (protocol === 'fal') return { Authorization: `Key ${key}` }
  return { Authorization: `Bearer ${key}` }
}
