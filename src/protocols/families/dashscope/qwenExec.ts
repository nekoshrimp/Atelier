import { tr } from '@/lib/i18n'
import { buildAuthHeaders, resolveImageEndpoint } from '../../endpoints'
import { ApiError, requestJson } from '../../http'
import { dashscopeHooks } from '../../hooks/dashscope'
import { buildAdapterResult, isPlainObject, mergeExtraOptions } from '../../shared'
import type { AdapterResult, GenerateContext } from '../../types'
import {
  collectLifecycleWarnings,
  extractDashScopeExtraHeaders,
  finalizeSubmitHeaders,
  normalizeAliyunHttpUrls,
  pollDashScopeTaskIfNeeded,
  validateDashScopeDomainAndRegion,
} from './common'
import { REGION_BEIJING_ONLY, REGION_BJ_SG } from './helpers'

// ============================================================================
// 独立协议 2：千问图像翻译专模 qwen-mt-image-2.0 / qwen-mt-image（06 §6.3.9）
// ============================================================================
export async function executeQwenMtImage(ctx: GenerateContext): Promise<AdapterResult> {
  const { provider, model, prompt, refImages, params, signal } = ctx
  const clean = model.trim().toLowerCase().replace(/^[^/]+\//, '')
  const isV2 = /2[-_.]0/i.test(clean)
  const url = resolveImageEndpoint(provider, model, true)
  const warnings: string[] = []

  validateDashScopeDomainAndRegion(url, model, isV2 ? REGION_BJ_SG : REGION_BEIJING_ONLY)
  collectLifecycleWarnings(url, model, warnings)

  const rawExtra = mergeExtraOptions(ctx)
  const { extraHeaders, cleanedExtra: extra } = extractDashScopeExtraHeaders(rawExtra)
  const extraInput = isPlainObject(extra.input) ? extra.input : {}

  const imageUrl =
    (typeof extraInput.image_url === 'string' && extraInput.image_url.trim()) ||
    params.mtImageUrl?.trim() ||
    ''

  if (!imageUrl) {
    throw new ApiError(
      'reference',
      refImages.length > 0
        ? tr(
            `${model} 不支持 Base64 直传本地图片，请在「待翻译图片 URL」中填写公网 http(s):// 地址（URL 禁含中文）或服务端上传的 oss:// 地址`,
            `${model} does not accept Base64 uploads. Provide a public http(s):// URL (no Chinese characters) or server-side oss:// URL in mtImageUrl.`,
          )
        : tr(
            `${model} 需要填写待翻译图片的公网 http(s):// 或 oss:// 地址（不支持 Base64）`,
            `${model} requires a public http(s):// or oss:// image_url (Base64 is not supported).`,
          ),
    )
  }
  if (/^data:/i.test(imageUrl)) {
    throw new ApiError(
      'reference',
      tr(
        `${model} 不支持 Base64 Data URL，请传入公网 HTTP/HTTPS 图片链接或 oss:// 临时地址`,
        `${model} does not support Base64 Data URLs. Pass a public HTTP/HTTPS URL or oss:// URI.`,
      ),
    )
  }
  if (/[\u4e00-\u9fff]/.test(imageUrl)) {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 的 image_url 中不能包含中文字符，请先对路径进行 URL 编码`,
        `${model} image_url must not contain Chinese characters; URL-encode the path first.`,
      ),
    )
  }

  const sourceLang =
    (typeof extraInput.source_lang === 'string' && extraInput.source_lang.trim()) ||
    params.mtSourceLang?.trim() ||
    'auto'
  const targetLang =
    (typeof extraInput.target_lang === 'string' && extraInput.target_lang.trim()) ||
    params.mtTargetLang?.trim() ||
    'en'

  if (targetLang.toLowerCase() === 'auto') {
    throw new ApiError(
      'configuration',
      tr(
        '图像翻译 target_lang（目标语种）不支持 "auto"，请指定具体目标语种（如 en / zh / zh-tw / ja）',
        'Image translation target_lang does not support "auto"; specify a concrete language (e.g. en, zh, zh-tw, ja).',
      ),
    )
  }
  if (sourceLang.toLowerCase() === targetLang.toLowerCase()) {
    throw new ApiError(
      'configuration',
      tr(
        `图像翻译 source_lang（${sourceLang}）与 target_lang（${targetLang}）不能相同`,
        `source_lang (${sourceLang}) and target_lang (${targetLang}) cannot be identical.`,
      ),
    )
  }

  const ext: Record<string, unknown> = isPlainObject(extraInput.ext)
    ? { ...(extraInput.ext as Record<string, unknown>) }
    : {}
  if (!ext.domainHint && prompt.trim()) {
    ext.domainHint = prompt.trim()
  }
  if (params.mtImageSegment != null) {
    const prevCfg = isPlainObject(ext.config) ? (ext.config as Record<string, unknown>) : {}
    ext.config = { ...prevCfg, imageSegment: params.mtImageSegment }
  }

  const input: Record<string, unknown> = {
    image_url: imageUrl,
    source_lang: sourceLang,
    target_lang: targetLang,
    ...(Object.keys(ext).length > 0 ? { ext } : {}),
  }
  for (const [k, v] of Object.entries(extraInput)) {
    if (!['image_url', 'source_lang', 'target_lang', 'ext'].includes(k)) {
      input[k] = v
    }
  }

  const body: Record<string, unknown> = {
    model,
    input,
    ...(isPlainObject(extra.parameters) ? { parameters: extra.parameters } : {}),
  }

  // 06 §6.1.4 & §6.3.9：qwen-mt-image-2.0 省略 X-DashScope-Async 走同步，传 enable 走异步；初代 qwen-mt-image 仅异步
  const useAsync = !isV2 || params.dashscopeAsync === true
  const { submitHeaders, pollHeaders } = finalizeSubmitHeaders(
    buildAuthHeaders(provider),
    extraHeaders,
    body,
    url,
    warnings,
    { asyncHeader: useAsync },
  )

  let raw = (await requestJson(url, {
    headers: submitHeaders,
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs,
    hooks: dashscopeHooks,
  })) as Record<string, unknown>

  raw = await pollDashScopeTaskIfNeeded(
    raw,
    url,
    pollHeaders,
    provider.requestTimeoutMs,
    'jpeg',
    signal,
    warnings,
  )

  // 06 §6.3.9：无文字图片照常 SUCCEEDED 并计费 1 张，提示用户注意 output.message
  const outObj = isPlainObject(raw?.output) ? raw.output : null
  if (typeof outObj?.message === 'string' && outObj.message.trim()) {
    warnings.push(
      tr(
        `千问图像翻译提示（仍按 1 张计费）：${outObj.message.trim()}`,
        `Qwen-MT-Image notice (still billed 1 image): ${outObj.message.trim()}`,
      ),
    )
  }

  return normalizeAliyunHttpUrls(
    buildAdapterResult(raw, 'jpeg', warnings, { hooks: dashscopeHooks }),
  )
}

