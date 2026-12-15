import type { ProviderConfig } from '@/types/studio'
import { tr } from '@/lib/i18n'
import {
  buildAuthHeaders,
  isMiniMaxDeprecatedChatUrl,
  normalizeMiniMaxBaseUrl,
  normalizeMiniMaxOriginRoot,
} from '../../endpoints'
import {
  buildMiniMaxInternalCodeError,
  extractMiniMaxErrorEnvelope,
  minimaxH3Hooks,
  minimaxHooks,
} from '../../hooks/minimax'
import { ApiError, blobToDataUrl, requestJson } from '../../http'
import type { RefImageInput } from '../../types'
import {
  classifyMiniMaxModel,
  MINIMAX_H3_MAX_PROMPT_CHARS,
  MINIMAX_H3_MAX_REFS,
  MINIMAX_H3_MAX_REQUEST_BYTES,
  MINIMAX_H3_MIN_TIMEOUT_MS,
  normalizeMiniMaxH3Area,
  parseMiniMaxCountField,
  validateMiniMaxH3AspectRatio,
  validateMiniMaxH3CustomSize,
  type MiniMaxH3AreaTier,
} from './helpers'

export interface MiniMaxContextIrOptions {
  /** 14 §14.3.4：固定只能传 `"MiniMax-H3-Image"`（传 Highspeed 或计费名 H3-Image-Context-IR 必返 HTTP 400） */
  model?: string
  prompt: string
  /** 可选 1–16 张参考图 URI（公网 URL / `mm_file://{file_id}` / 小写格式 Data URI） */
  imageUrls?: string[]
  /** 可选本地参考图（自动转小写格式 Data URI） */
  refImages?: RefImageInput[]
  /** 自定义像素尺寸 `"WIDTHxHEIGHT"`（与 aspect_ratio / area 严格互斥） */
  size?: string
  aspectRatio?: string
  area?: MiniMaxH3AreaTier | '1k' | '2k' | '4k'
}

export interface MiniMaxContextIrResponse {
  revised_prompt: string
  /** 仅当请求未锁定具体尺寸或比例时返回模型自动决定的 `"X:Y"` */
  aspect_ratio?: string
  usage?: {
    total_tokens?: number
    input_tokens?: number
  }
  request_id?: string
}

export interface MiniMaxUploadedFileInfo {
  fileId: string
  /** 可直接拼入 H3 `images[].image_url` 的 7 天有效句柄 `mm_file://{file_id}` */
  mmFileUri: string
  bytes: number
  createdAt: number
  filename: string
  purpose: string
}

export interface MiniMaxMPlanWeeklyRemains {
  modelName: string
  currentWeeklyUsedPercent: string
  /** 1: 正常, 2: 耗尽, 3: 无限制 */
  currentWeeklyStatus: number | null
  weeklyEndTime: number | null
  raw: unknown
}

function assertMiniMaxActiveBaseUrl(provider: ProviderConfig): { baseV1: string; root: string } {
  const raw = provider.baseURL.trim()
  if (!raw) {
    throw new ApiError(
      'configuration',
      tr('请先配置有效的 MiniMax 接口地址', 'Please configure a valid MiniMax Base URL first.'),
    )
  }
  if (isMiniMaxDeprecatedChatUrl(raw)) {
    throw new ApiError(
      'configuration',
      tr(
        'MiniMax 旧域名 api.minimax.chat 已废弃淘汰，请改用中国站 https://api.minimax.cn/v1（或等效别名 https://api.minimaxi.com/v1）或国际站 https://api.minimax.io/v1',
        'Legacy host api.minimax.chat is deprecated. Use https://api.minimax.cn/v1 (or alias https://api.minimaxi.com/v1) for China or https://api.minimax.io/v1 for Global.',
      ),
    )
  }
  const baseV1 = normalizeMiniMaxBaseUrl(raw)
  const root = normalizeMiniMaxOriginRoot(raw)
  if (!baseV1 || !root) {
    throw new ApiError(
      'configuration',
      tr('MiniMax 接口地址格式无效', 'Invalid MiniMax Base URL format.'),
    )
  }
  return { baseV1, root }
}

function assertBaseRespOk(raw: unknown): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const r = raw as Record<string, unknown>
  if (!r.base_resp || typeof r.base_resp !== 'object' || Array.isArray(r.base_resp)) return
  const env = extractMiniMaxErrorEnvelope('', r)
  if (env.code !== null && env.code !== 0) {
    throw buildMiniMaxInternalCodeError(
      env.code,
      200,
      env.message,
      JSON.stringify(raw),
      env.requestId,
    )
  }
}

/**
 * 14 §14.3.4：独立同步提示词增强 `POST /v1/h3_image_context_ir`
 * - 固定顶层路径 `/v1/h3_image_context_ir`（非 `/v1/images/context_ir`）
 * - 请求体 `model` 必须为 `"MiniMax-H3-Image"`（拒绝 Highspeed 或计费 SKU `H3-Image-Context-IR`）
 */
export async function enhanceMiniMaxH3Prompt(
  provider: ProviderConfig,
  options: MiniMaxContextIrOptions,
  signal?: AbortSignal,
): Promise<MiniMaxContextIrResponse> {
  const { baseV1 } = assertMiniMaxActiveBaseUrl(provider)
  const rawModel = (options.model || 'MiniMax-H3-Image').trim()
  const info = classifyMiniMaxModel(rawModel)
  if (info.kind !== 'h3') {
    throw new ApiError(
      'configuration',
      tr(
        `POST /v1/h3_image_context_ir 的 model 固定只能传 "MiniMax-H3-Image"（当前 "${rawModel}"；传 MiniMax-H3-Image-Highspeed 或计费名 H3-Image-Context-IR 均必返 HTTP 400）`,
        `POST /v1/h3_image_context_ir requires model="MiniMax-H3-Image" (got "${rawModel}"; Highspeed and billing SKU H3-Image-Context-IR return HTTP 400).`,
      ),
    )
  }

  const trimmedPrompt = options.prompt.trim()
  if (!trimmedPrompt) {
    throw new ApiError(
      'configuration',
      tr('Context-IR 提示词不能为空（空输入将返 HTTP 400 / 2014）', 'Context-IR prompt cannot be empty.'),
    )
  }
  const promptChars = Array.from(trimmedPrompt).length
  if (promptChars > MINIMAX_H3_MAX_PROMPT_CHARS) {
    throw new ApiError(
      'configuration',
      tr(
        `Context-IR 提示词超过 32,000 Unicode 字符上限（当前 ${promptChars} 字符）`,
        `Context-IR prompt exceeds 32,000 Unicode characters (got ${promptChars}).`,
      ),
    )
  }

  const imageEntries: { image_url: string }[] = []
  for (const u of options.imageUrls || []) {
    if (u.trim()) imageEntries.push({ image_url: u.trim() })
  }
  if (options.refImages?.length) {
    for (const img of options.refImages) {
      const mime = (img.blob.type || img.mime || 'image/png').toLowerCase().replace('image/jpg', 'image/jpeg')
      const dataUrl = await blobToDataUrl(img.blob, mime)
      imageEntries.push({ image_url: dataUrl })
    }
  }
  if (imageEntries.length > MINIMAX_H3_MAX_REFS) {
    throw new ApiError(
      'reference',
      tr(
        `POST /v1/h3_image_context_ir 最多支持 16 张参考图（当前 ${imageEntries.length} 张）`,
        `POST /v1/h3_image_context_ir supports at most 16 reference images (got ${imageEntries.length}).`,
      ),
    )
  }

  const body: Record<string, unknown> = {
    model: 'MiniMax-H3-Image',
    prompt: options.prompt,
  }
  if (imageEntries.length > 0) {
    body.images = imageEntries
  }

  const explicitSize = options.size?.trim() || ''
  if (explicitSize && explicitSize.toLowerCase() !== 'auto') {
    if (options.aspectRatio?.trim() || options.area) {
      throw new ApiError(
        'configuration',
        tr(
          'Context-IR 传具体 size ("WIDTHxHEIGHT") 时严禁同时传 aspect_ratio 或 area（哪怕传 "auto" 也会返 HTTP 400）',
          'Context-IR custom size ("WIDTHxHEIGHT") cannot be combined with aspect_ratio or area.',
        ),
      )
    }
    const sizeCheck = validateMiniMaxH3CustomSize(explicitSize)
    if (!sizeCheck.ok) throw new ApiError('configuration', sizeCheck.error!)
    body.size = sizeCheck.normalized
  } else {
    if (options.aspectRatio?.trim()) {
      const arCheck = validateMiniMaxH3AspectRatio(options.aspectRatio)
      if (!arCheck.ok) throw new ApiError('configuration', arCheck.error!)
      body.aspect_ratio = arCheck.normalized
    }
    if (options.area) {
      body.area = normalizeMiniMaxH3Area(options.area)
    }
  }

  const raw = (await requestJson(`${baseV1}/h3_image_context_ir`, {
    method: 'POST',
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: Math.max(provider.requestTimeoutMs || 0, MINIMAX_H3_MIN_TIMEOUT_MS),
    hooks: minimaxH3Hooks,
  })) as Record<string, unknown>

  return {
    revised_prompt: typeof raw?.revised_prompt === 'string' ? raw.revised_prompt : '',
    ...(typeof raw?.aspect_ratio === 'string' && raw.aspect_ratio
      ? { aspect_ratio: raw.aspect_ratio }
      : {}),
    ...(raw?.usage && typeof raw.usage === 'object'
      ? { usage: raw.usage as MiniMaxContextIrResponse['usage'] }
      : {}),
    ...(typeof raw?.request_id === 'string' ? { request_id: raw.request_id } : {}),
  }
}

/**
 * 14 §14.3.3：预上传参考图 `POST /v1/files/upload`（`purpose="image_generation_input"` -> `mm_file://{file_id}`，有效期 7 天）
 */
export async function uploadMiniMaxFile(
  provider: ProviderConfig,
  file: { blob: Blob; filename?: string; mime?: string },
  signal?: AbortSignal,
): Promise<MiniMaxUploadedFileInfo> {
  const { baseV1 } = assertMiniMaxActiveBaseUrl(provider)
  if (file.blob.size > MINIMAX_H3_MAX_REQUEST_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `MiniMax /v1/files/upload 单文件上限为 64 MiB（当前 ${(file.blob.size / (1024 * 1024)).toFixed(2)} MiB）`,
        `MiniMax /v1/files/upload single file limit is 64 MiB (got ${(file.blob.size / (1024 * 1024)).toFixed(2)} MiB).`,
      ),
    )
  }

  const mime = (file.blob.type || file.mime || 'image/png').toLowerCase()
  const ext = mime.includes('jpeg') || mime.includes('jpg')
    ? 'jpg'
    : mime.includes('webp')
      ? 'webp'
      : mime.includes('heic')
        ? 'heic'
        : mime.includes('heif')
          ? 'heif'
          : 'png'
  const filename = file.filename?.trim() || `ref_upload.${ext}`
  const form = new FormData()
  form.append('purpose', 'image_generation_input')
  form.append('file', file.blob, filename)

  const headers = buildAuthHeaders(provider)
  const raw = (await requestJson(`${baseV1}/files/upload`, {
    method: 'POST',
    headers,
    body: form,
    signal,
    timeoutMs: Math.max(provider.requestTimeoutMs || 0, 120_000),
    hooks: minimaxHooks,
  })) as Record<string, unknown>

  assertBaseRespOk(raw)

  const fileObj =
    raw?.file && typeof raw.file === 'object' && !Array.isArray(raw.file)
      ? (raw.file as Record<string, unknown>)
      : null
  const rawFileId = fileObj?.file_id
  if (rawFileId === undefined || rawFileId === null || String(rawFileId).trim() === '') {
    throw new ApiError(
      'api',
      tr(
        'MiniMax /v1/files/upload 未返回有效的 file.file_id',
        'MiniMax /v1/files/upload did not return a valid file.file_id.',
      ),
      JSON.stringify(raw).slice(0, 1000),
    )
  }
  const fileId = String(rawFileId).trim()
  return {
    fileId,
    mmFileUri: `mm_file://${fileId}`,
    bytes: typeof fileObj?.bytes === 'number' ? fileObj.bytes : file.blob.size,
    createdAt: typeof fileObj?.created_at === 'number' ? fileObj.created_at : 0,
    filename: typeof fileObj?.filename === 'string' ? fileObj.filename : filename,
    purpose: typeof fileObj?.purpose === 'string' ? fileObj.purpose : 'image_generation_input',
  }
}

/**
 * 14 §14.3.3：主动删除预上传文件 `POST /v1/files/delete`
 * ⚠️ 严格使用 `application/json`（中国站 OpenAPI 曾误写为 `multipart/form-datan`，切勿采信）
 */
export async function deleteMiniMaxFile(
  provider: ProviderConfig,
  fileId: string | number,
  purpose = 'image_generation_input',
  signal?: AbortSignal,
): Promise<{ fileId: string; deleted: boolean }> {
  const { baseV1 } = assertMiniMaxActiveBaseUrl(provider)
  const cleanId = String(fileId).trim().replace(/^mm_file:\/\//i, '')
  if (!cleanId) {
    throw new ApiError(
      'configuration',
      tr('file_id 不能为空', 'file_id is required.'),
    )
  }
  const numericId = /^\d+$/.test(cleanId) && Number.isSafeInteger(Number(cleanId)) ? Number(cleanId) : cleanId

  const raw = (await requestJson(`${baseV1}/files/delete`, {
    method: 'POST',
    headers: buildAuthHeaders(provider),
    body: { file_id: numericId, purpose },
    signal,
    timeoutMs: 30_000,
    hooks: minimaxHooks,
  })) as Record<string, unknown>

  assertBaseRespOk(raw)
  return { fileId: cleanId, deleted: true }
}

/**
 * 14 §14.2.3：M Plan 实时 7 天周额度余量百分比查询
 * `GET https://api.minimax.io/backend/account/token_plan/remains_percent`（中国站换 `api.minimax.cn`）
 */
export async function getMiniMaxMPlanRemains(
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<MiniMaxMPlanWeeklyRemains> {
  const { root } = assertMiniMaxActiveBaseUrl(provider)
  const raw = (await requestJson(`${root}/backend/account/token_plan/remains_percent`, {
    method: 'GET',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30_000,
    hooks: minimaxHooks,
  })) as Record<string, unknown>

  assertBaseRespOk(raw)

  const remainsList = Array.isArray(raw?.model_remains) ? raw.model_remains : []
  const first =
    remainsList[0] && typeof remainsList[0] === 'object' && !Array.isArray(remainsList[0])
      ? (remainsList[0] as Record<string, unknown>)
      : null

  return {
    modelName: typeof first?.model_name === 'string' ? first.model_name : 'general',
    currentWeeklyUsedPercent:
      typeof first?.current_weekly_used_percent === 'string'
        ? first.current_weekly_used_percent
        : '',
    currentWeeklyStatus: parseMiniMaxCountField(first?.current_weekly_status),
    weeklyEndTime:
      typeof first?.weekly_end_time === 'number' && Number.isFinite(first.weekly_end_time)
        ? first.weekly_end_time
        : null,
    raw,
  }
}
