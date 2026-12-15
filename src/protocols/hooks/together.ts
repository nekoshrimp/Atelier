import { tr } from '@/lib/i18n'
import { ApiError, type RequestHooks } from '../http'
import { createRevisedPromptCollector, extractDataArrayImages } from './helpers'

export function parseTogetherHttpError(
  status: number,
  _headers: Headers,
  rawText: string,
): ApiError | null {
  if (status === 403 && rawText.includes('third_party_data_sharing_blocked')) {
    return new ApiError(
      'configuration',
      tr(
        'Together AI 组织隐私设置拦截（HTTP 403）：新组织默认开启 ZDR，请在 Together 控制台 Organization Privacy Settings 开启 Prompt storage 与 Passthrough models',
        'Together AI ZDR policy blocked this passthrough model (HTTP 403). Enable Prompt storage & Passthrough models in Together Organization Privacy Settings.',
      ),
      rawText.slice(0, 1200),
    )
  }
  return null
}

export const togetherHooks: RequestHooks = {
  parseError: (status, headers, rawText) => parseTogetherHttpError(status, headers, rawText),
  extractImages: (raw, requestedFormat) => {
    const r = raw as Record<string, unknown> | null | undefined
    return r && typeof r === 'object' ? extractDataArrayImages(r, requestedFormat, false) : []
  },
  extractRevisedPrompt: (raw) => {
    const r = raw as Record<string, unknown> | null | undefined
    if (!r || typeof r !== 'object') return null
    const { push, done } = createRevisedPromptCollector()
    if (typeof r.revised_prompt === 'string') push(r.revised_prompt)
    if (Array.isArray(r.data)) {
      for (const item of r.data as Record<string, unknown>[]) push(item?.revised_prompt)
    }
    return done()
  },
}
