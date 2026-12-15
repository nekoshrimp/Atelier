import { tr } from '@/lib/i18n'
import { isOpenRouterRegionalUrl } from '../endpoints'
import { ApiError, type RequestHooks } from '../http'
import {
  createImageCollector,
  extractDataArrayImages,
  parseStandardErrorEnvelope,
} from './helpers'
import {
  createOpenAiImagesSseParser,
  extractOpenAiRevisedPrompt,
  extractResponsesOutputImages,
  parseOpenAiHttpError,
} from './openai'

export function parseOpenRouterHttpError(
  status: number,
  headers: Headers,
  rawText: string,
  url: string,
): ApiError | null {
  const errMeta = parseStandardErrorEnvelope(rawText)
  const limitSource = errMeta?.limitSource || ''

  if (status === 403) {
    // 02 §2.4.3：按 error.metadata.limit_source 区分 OpenRouter 三类预算/限额拦截（均非 API Key 无效）
    if (limitSource === 'openrouter_key_limit' || rawText.includes('openrouter_key_limit')) {
      return new ApiError(
        'api',
        tr(
          'OpenRouter API Key 消费额度已达上限（HTTP 403 · openrouter_key_limit）',
          'OpenRouter API Key spend limit reached (HTTP 403 · openrouter_key_limit)',
        ),
        rawText.slice(0, 1200),
      )
    }
    if (
      limitSource === 'openrouter_workspace_budget' ||
      rawText.includes('openrouter_workspace_budget')
    ) {
      return new ApiError(
        'api',
        tr(
          'OpenRouter 工作空间预算已耗尽（HTTP 403 · openrouter_workspace_budget）',
          'OpenRouter workspace budget exhausted (HTTP 403 · openrouter_workspace_budget)',
        ),
        rawText.slice(0, 1200),
      )
    }
    if (
      limitSource === 'openrouter_guardrail_budget' ||
      rawText.includes('openrouter_guardrail_budget')
    ) {
      const budgetParts = [
        errMeta?.scope ? `scope=${errMeta.scope}` : '',
        errMeta?.spendUsd != null && errMeta?.limitUsd != null
          ? `$${errMeta.spendUsd}/$${errMeta.limitUsd}`
          : '',
        errMeta?.resetsAt ? `resets=${errMeta.resetsAt}` : '',
      ].filter(Boolean)
      const suffix = budgetParts.length > 0 ? ` (${budgetParts.join(', ')})` : ''
      return new ApiError(
        'api',
        tr(
          `OpenRouter 护栏预算已耗尽（HTTP 403 · openrouter_guardrail_budget${suffix}）`,
          `OpenRouter guardrail budget exhausted (HTTP 403 · openrouter_guardrail_budget${suffix})`,
        ),
        rawText.slice(0, 1200),
      )
    }
    // 03 §3.1 & §3.4.5：OpenRouter us/eu 区域端点不支持 openrouter:image_generation 服务端工具（返回 403）
    if (
      isOpenRouterRegionalUrl(url) &&
      /(?:image_generation|server[_\s-]?tool|region|global)/i.test(rawText)
    ) {
      return new ApiError(
        'configuration',
        tr(
          'OpenRouter 服务端生图工具 (openrouter:image_generation) 仅限 Global 主域名 https://openrouter.ai/api/v1，us/eu 区域端点返回 HTTP 403',
          'OpenRouter server tool (openrouter:image_generation) is only available on the global host https://openrouter.ai/api/v1; regional us/eu endpoints return HTTP 403.',
        ),
        rawText.slice(0, 1200),
      )
    }
  }

  if (status === 402) {
    const retryAfter = headers.get('retry-after')?.trim()
    if (
      limitSource === 'openrouter_in_flight_budget' ||
      rawText.includes('openrouter_in_flight_budget')
    ) {
      return new ApiError(
        'api',
        tr(
          `OpenRouter 并发在途预扣预算已满（HTTP 402 · openrouter_in_flight_budget${retryAfter ? `，建议 ${retryAfter}s 后重试` : '，请稍候待前序请求结算后重试'}）`,
          `OpenRouter in-flight budget temporarily exhausted (HTTP 402 · openrouter_in_flight_budget${retryAfter ? `, retry after ${retryAfter}s` : '; retry once active requests settle'})`,
        ),
        rawText.slice(0, 1200),
      )
    }
    if (limitSource === 'openrouter_key_limit' || rawText.includes('openrouter_key_limit')) {
      return new ApiError(
        'api',
        tr(
          'OpenRouter API Key 消费额度已达上限（HTTP 402 · openrouter_key_limit）',
          'OpenRouter API Key spend limit reached (HTTP 402 · openrouter_key_limit)',
        ),
        rawText.slice(0, 1200),
      )
    }
    if (limitSource === 'openrouter_credits' && errMeta?.reason === 'weight_exceeds_budget') {
      return new ApiError(
        'api',
        tr(
          '单次请求预估费用超出 OpenRouter 在途预算上限（HTTP 402 · weight_exceeds_budget），请充值或降低出图张数/分辨率',
          'Estimated request cost exceeds OpenRouter in-flight budget ceiling (HTTP 402 · weight_exceeds_budget). Add credits or reduce n/resolution.',
        ),
        rawText.slice(0, 1200),
      )
    }
  }

  const openAiErr = parseOpenAiHttpError(status, headers, rawText)
  if (openAiErr) return openAiErr

  if (status === 524) {
    return new ApiError(
      'timeout',
      tr(
        '上游生图耗时过长触发连接超时（HTTP 524），高分辨率或多图建议开启 SSE 流式（stream）或改用 /images/jobs 异步作业',
        'Upstream image generation timed out (HTTP 524). Try enabling SSE streaming (stream) or using /images/jobs for heavy generations.',
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 529) {
    return new ApiError(
      'api',
      tr(
        '上游供应商集群瞬时过载（HTTP 529），请稍后退避重试或放开备用端点回退',
        'Upstream provider cluster overloaded (HTTP 529). Retry shortly or allow provider fallbacks.',
      ),
      rawText.slice(0, 2000),
    )
  }
  if (status === 502) {
    return new ApiError(
      'api',
      tr(
        '上游网关推理失败或中途断流（HTTP 502，OpenRouter Images 遵循全成功或零计费）',
        'Upstream inference failed or disconnected mid-stream (HTTP 502; OpenRouter Images follows all-or-nothing billing).',
      ),
      rawText.slice(0, 2000),
    )
  }
  return null
}

export const openrouterHooks: RequestHooks = {
  parseError: (status, headers, rawText, url) => parseOpenRouterHttpError(status, headers, rawText, url),
  createSseParser: createOpenAiImagesSseParser,
  extractImages: (raw, requestedFormat) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return []
    const fromData = extractDataArrayImages(r, requestedFormat, false)
    if (fromData.length) return fromData
    const fromOutput = extractResponsesOutputImages(raw, requestedFormat)
    if (fromOutput.length) return fromOutput
    // 02 §2.3.2：OpenRouter Async Image Jobs (`GET /api/v1/images/jobs/{jobId}`): urls[]
    if (Array.isArray(r.urls)) {
      const { images, push } = createImageCollector()
      for (const u of r.urls as unknown[]) {
        if (typeof u === 'string') push(u)
      }
      if (images.length) return images
    }
    return []
  },
  extractRevisedPrompt: extractOpenAiRevisedPrompt,
}
