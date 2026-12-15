import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks } from '../http'
import type { ExtractedImage } from '../types'
import { createImageCollector, parseStandardErrorEnvelope } from './helpers'

function extractAzureRequestId(headers: Headers): string {
  return (
    headers.get('apim-request-id')?.trim() ||
    headers.get('x-ms-request-id')?.trim() ||
    ''
  )
}

/**
 * 13 §13.4.2：Azure APIM 双限流头解析优先级——优先解析毫秒级 `retry-after-ms`，不存在时回退读取秒级 `Retry-After`。
 */
export function parseMicrosoftMaiRetryAfterSeconds(headers: Headers): number | null {
  const msRaw = headers.get('retry-after-ms')?.trim()
  if (msRaw) {
    const ms = Number(msRaw)
    if (Number.isFinite(ms) && ms >= 0) {
      return Math.round((ms / 1000) * 1000) / 1000
    }
  }
  const secRaw = headers.get('retry-after')?.trim()
  if (secRaw) {
    const sec = Number(secRaw)
    if (Number.isFinite(sec) && sec >= 0) {
      return sec
    }
  }
  return null
}

/**
 * 13 §13.4.2：Microsoft Foundry / MAI-Image 专属 HTTP 错误诊断
 * - 精准解析 Azure APIM / MAI 错误包 `{"error":{"code","message"}}` 与 `apim-request-id` / `x-ms-request-id`
 * - 覆盖 400 参数/未成年人写实编辑安全拦截、401 OAuth Scope / disableLocalAuth、403 RBAC 角色陷阱、404 Project URL / 退役部署、429 双限流头与 5xx 退避提示
 */
export function parseMicrosoftMaiHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  _url: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const code = errMeta?.code || ''
  const message = errMeta?.message || ''
  const lowerCode = code.toLowerCase()
  const lowerMsg = message.toLowerCase()
  const reqId = extractAzureRequestId(headers)
  const reqIdSuffix = reqId ? ` [apim-request-id: ${reqId}]` : ''
  const detailSnippet = message
    ? `：${message.slice(0, 320)}`
    : rawText.trim()
      ? `：${rawText.trim().slice(0, 320)}`
      : ''

  if (status === 400) {
    const isContentSafety =
      lowerCode.includes('content_filter') ||
      lowerCode.includes('contentfilter') ||
      lowerCode.includes('content_policy') ||
      lowerCode.includes('responsibleai') ||
      lowerCode.includes('safety') ||
      lowerCode.includes('minor') ||
      lowerMsg.includes('content safety') ||
      lowerMsg.includes('content filter') ||
      lowerMsg.includes('responsible ai') ||
      lowerMsg.includes('photorealistic minor') ||
      /\b(?:minor|minors|child|children)\b/.test(lowerMsg)

    if (isContentSafety) {
      return new ApiError(
        'api',
        tr(
          `Microsoft MAI 触发 Azure AI Content Safety 或未成年人写实人像编辑拦截（HTTP 400${code ? ` · ${code}` : ''}）：请调整提示词或参考图；正当商用场景（家庭摄影/教育出版）可提交微软未成年人图像编辑企业豁免申请（自动审批开通）${reqIdSuffix}${detailSnippet}`,
          `Microsoft MAI blocked by Azure AI Content Safety or photorealistic minor edit guard (HTTP 400${code ? ` · ${code}` : ''}). Adjust prompt/references, or apply for Microsoft enterprise minor-editing exemption for legitimate commercial use${reqIdSuffix}${detailSnippet}`,
        ),
        rawText.slice(0, 2000),
      )
    }

    return new ApiError(
      'configuration',
      tr(
        `Microsoft MAI 参数校验失败（HTTP 400${code ? ` · ${code}` : ''}）：请检查单边 >= 768 px、总像素上限（2.7* <= 4,194,304 px / 2.6* <= 2,359,296 px）、2.6* 不可传 background、background 禁传 "auto"、/edits 严禁传 n（含 n=1）且仅接收 PNG/JPEG multipart（勿手动指定 Content-Type）${reqIdSuffix}${detailSnippet}`,
        `Microsoft MAI invalid request (HTTP 400${code ? ` · ${code}` : ''}): check side >= 768px, total pixel cap (2.7* <= 4,194,304 / 2.6* <= 2,359,296), no background on 2.6*, no background="auto", no n on /edits (even n=1), and PNG/JPEG-only multipart without manual Content-Type${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status === 401) {
    return new ApiError(
      'auth',
      tr(
        `Microsoft Foundry 鉴权失败（HTTP 401${code ? ` · ${code}` : ''}）：请检查 api-key 是否正确、资源是否启用了 disableLocalAuth: true（禁用本地密钥），或 Entra ID Token 是否过期 / OAuth Scope 误填为 https://ai.azure.com/.default（必须固定为 https://cognitiveservices.azure.com/.default）${reqIdSuffix}${detailSnippet}`,
        `Microsoft Foundry authentication failed (HTTP 401${code ? ` · ${code}` : ''}): check api-key, whether disableLocalAuth: true is enabled, or Entra ID token expiry / OAuth Scope (must be https://cognitiveservices.azure.com/.default, NOT https://ai.azure.com/.default)${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 1500),
    )
  }

  if (status === 403) {
    return new ApiError(
      'auth',
      tr(
        `Microsoft Foundry 权限被拒绝（HTTP 403${code ? ` · ${code}` : ''}）：Entra ID 主体必须获授 Cognitive Services User 或 Foundry User（原 Azure AI User）；仅授予 Cognitive Services OpenAI User 或 ARM Owner/Contributor 会因缺少 dataActions 报错（新绑定 RBAC 需等待 2–5 分钟生效），同时请核对 VNet / Private Endpoint 防火墙${reqIdSuffix}${detailSnippet}`,
        `Microsoft Foundry access forbidden (HTTP 403${code ? ` · ${code}` : ''}): Entra principal requires Cognitive Services User or Foundry User (NOT Cognitive Services OpenAI User or ARM Owner/Contributor alone; wait 2–5 min for RBAC propagation), or check VNet/Private Endpoint firewall${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 1500),
    )
  }

  if (status === 404) {
    return new ApiError(
      'configuration',
      tr(
        `Microsoft Foundry 部署或路径不存在（HTTP 404${code ? ` · ${code}` : ''}）：请核对 model 是否与 Foundry 门户 Deployments 部署名一致、模型是否已退役（MAI-Image-2.5* / 2 / 2e 已下线），以及基础地址是否误残留了 /api/projects/<project> 或 /openai/... 路径后缀${reqIdSuffix}${detailSnippet}`,
        `Microsoft Foundry deployment or path not found (HTTP 404${code ? ` · ${code}` : ''}): verify deployment name in Foundry portal, ensure the model is not retired (MAI-Image-2.5*/2/2e are retired), and strip any /api/projects/<project> or /openai/... suffix from Base URL${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status === 429) {
    const waitSec = parseMicrosoftMaiRetryAfterSeconds(headers)
    const waitHint =
      waitSec != null
        ? tr(`，建议 ${waitSec}s 后退避重试`, `, retry after ${waitSec}s with jitter`)
        : ''
    return new ApiError(
      'api',
      tr(
        `Microsoft Foundry 触发速率限流（HTTP 429${code ? ` · ${code}` : ''}${waitHint}）：Global Standard 按企业订阅层级限制 RPM（Tier 0 无默认配额、Tier 1 为 6 RPM）；可同时部署 MAI-Image-2.7 与 MAI-Image-2.7-Flash 利用独立配额桶扩容${reqIdSuffix}${detailSnippet}`,
        `Microsoft Foundry rate limit reached (HTTP 429${code ? ` · ${code}` : ''}${waitHint}): Global Standard enforces tiered RPM (Tier 0 = 0, Tier 1 = 6 RPM); deploy both MAI-Image-2.7 and MAI-Image-2.7-Flash for separate quota buckets${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  if (status >= 500) {
    return new ApiError(
      'api',
      tr(
        `Microsoft Foundry 服务端瞬时故障或推理超时（HTTP ${status}${code ? ` · ${code}` : ''}）：2K 或开启 web_grounding 时延迟较高，建议指数退避重试最多 2 次并保留请求 ID 排查${reqIdSuffix}${detailSnippet}`,
        `Microsoft Foundry transient server error or timeout (HTTP ${status}${code ? ` · ${code}` : ''}): 2K or web_grounding requests take longer; retry up to 2 times with exponential backoff and retain the request ID${reqIdSuffix}${detailSnippet}`,
      ),
      rawText.slice(0, 2000),
    )
  }

  return null
}

/**
 * 13 §13.4.1：原生 /mai/v1/images/* 固定返回 data[0].b64_json（无前缀纯 Base64 无损 PNG）；
 * 兼容经自建反代转出的 url 字段。
 */
export function extractMicrosoftMaiImages(raw: unknown): ExtractedImage[] {
  const { images, push } = createImageCollector()
  if (!raw || typeof raw !== 'object') return images
  const obj = raw as Record<string, unknown>
  if (Array.isArray(obj.data)) {
    for (const item of obj.data) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      if (typeof rec.b64_json === 'string' && rec.b64_json.trim()) {
        const b64 = rec.b64_json.trim()
        push(b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`, true)
      } else if (typeof rec.url === 'string' && rec.url.trim()) {
        push(rec.url.trim())
      }
    }
  }
  return images
}

export function extractMicrosoftMaiRevisedPrompt(): string | null {
  return null
}

export const microsoftMaiHooks: RequestHooks = {
  parseError: parseMicrosoftMaiHttpError,
  extractImages: extractMicrosoftMaiImages,
  extractRevisedPrompt: extractMicrosoftMaiRevisedPrompt,
}
