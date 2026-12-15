import type { ProviderConfig } from '@/types/studio'
import { tr } from '@/lib/i18n'
import { buildAuthHeaders, normalizedApiBase } from '../../endpoints'
import { recraftHooks } from '../../hooks/recraft'
import { ApiError, blobToDataUrl, requestJson } from '../../http'
import type { RefImageInput } from '../../types'
import {
  classifyRecraftModel,
  normalizeRecraftNativeModel,
  validateRecraftColorPalette,
  type RecraftColorEntry,
} from './helpers'

export type RecraftBaseStyleCategory =
  | 'any'
  | 'vector_illustration'
  | 'realistic_image'
  | 'digital_illustration'
  | 'icon'
  | 'logo_raster'

export interface CreateRecraftStyleOptions {
  /** 绑定目标模型（省略默认 recraftv4_styles；创建后仅能用于同款模型，建议始终显式传） */
  model?: string
  /** 1–10 张参考图（URL / data URL 字符串或本地 Blob） */
  imageUrls?: string[]
  refImages?: RefImageInput[]
  /** 每张参考图的权重，长度必须与参考图数量一致 */
  imageWeights?: number[]
  /** 仅 V2 / V3：混入已有风格 UUID（可替代或搭配参考图） */
  sourceStyles?: string[]
  /** 仅 V2 / V3：每个源风格的权重，长度须与 sourceStyles 一致 */
  sourceStyleWeights?: number[]
  /** 注意：POST /v1/styles 使用字段名 `match`（区别于生图端点的 `style_match`） */
  match?: 'flexible' | 'precise' | 'regular'
  /** 绑定在风格上的辅助提示词（V4/V4.1 ≤ 10,000 字符；V2/V3 ≤ 1,000 字符） */
  prompt?: string
  /** 绑定在风格上的调色板 */
  palette?: {
    colors?: RecraftColorEntry[]
    background_color?: { rgb: [number, number, number] }
  }
  /** 基础风格底类（精确按模型代际与矢量/光栅类型校验） */
  style?: RecraftBaseStyleCategory
  /** 仅 V2 / V3：多源混合策略 */
  mixPolicy?: 'PaletteMatch' | 'MaxWeight'
  /** 是否私有风格（默认 true） */
  isPrivate?: boolean
}

export interface RecraftStyleObject {
  id: string
  style: string
  creation_time: string
  is_private: boolean
}

export interface CreateRecraftStyleResponse extends RecraftStyleObject {
  credits: number
}

export interface RecraftBasicStyleItem {
  style_id: string
  style: string
  model: string
}

export interface RecraftUserMeResponse {
  id: string
  credits: number
  email?: string
  name?: string
}

const MAX_STYLE_REF_BYTES = 20 * 1024 * 1024
const MAX_STYLE_TOTAL_BYTES = 64 * 1024 * 1024
const ALLOWED_STYLE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])

function resolveRecraftApiBase(provider: ProviderConfig): string {
  const base = normalizedApiBase(provider.baseURL, 'recraft')
  if (!base) {
    throw new ApiError(
      'configuration',
      tr('请先配置有效的 Recraft 接口地址', 'Please configure a valid Recraft Base URL first.'),
    )
  }
  return base
}

/**
 * 12 §12.3.8 ⑬：`POST /v1/styles` 创建可复用自定义风格（$0.005 / 5 units；不支持 ZDR）
 * 注意：字段名为 `match`（而非生成端点的 `style_match`）！
 */
export async function createRecraftStyle(
  provider: ProviderConfig,
  options: CreateRecraftStyleOptions,
  signal?: AbortSignal,
): Promise<CreateRecraftStyleResponse> {
  const wireModel = normalizeRecraftNativeModel(options.model || 'recraftv4_styles')
  const tier = classifyRecraftModel(wireModel)

  if (tier.isFlashV2) {
    throw new ApiError(
      'configuration',
      tr(
        'Recraft V4.1 Flash V2 不支持创建或使用自定义风格（POST /v1/styles）',
        'Recraft V4.1 Flash V2 does not support creating or using custom styles.',
      ),
    )
  }

  const imageUrls: string[] = [...(options.imageUrls || [])]
  if (options.refImages?.length) {
    let totalBytes = 0
    for (let i = 0; i < options.refImages.length; i++) {
      const img = options.refImages[i]
      const mime = (img.mime || img.blob.type || '').toLowerCase().split(';')[0].trim()
      if (!ALLOWED_STYLE_MIMES.has(mime)) {
        throw new ApiError(
          'reference',
          tr(
            `POST /v1/styles 风格参考图仅支持 PNG / JPG / WEBP（第 ${i + 1} 张为 ${mime || '未知格式'}）`,
            `POST /v1/styles only accepts PNG / JPG / WEBP (image #${i + 1} is ${mime || 'unknown'}).`,
          ),
        )
      }
      if (img.blob.size >= MAX_STYLE_REF_BYTES) {
        throw new ApiError(
          'reference',
          tr(
            `POST /v1/styles 单张参考图须小于 20 MB（第 ${i + 1} 张超限）`,
            `POST /v1/styles single image must be < 20 MB (image #${i + 1} exceeded).`,
          ),
        )
      }
      totalBytes += img.blob.size
    }
    if (totalBytes > MAX_STYLE_TOTAL_BYTES) {
      throw new ApiError(
        'reference',
        tr(
          'POST /v1/styles 参考图总大小不得超过 64 MB',
          'POST /v1/styles total image size must be <= 64 MB.',
        ),
      )
    }
    const encoded = await Promise.all(
      options.refImages.map((img) => blobToDataUrl(img.blob, img.mime)),
    )
    imageUrls.push(...encoded)
  }

  if (imageUrls.length > 10) {
    throw new ApiError(
      'reference',
      tr(
        `POST /v1/styles 最多支持 10 张参考图（当前 ${imageUrls.length} 张）`,
        `POST /v1/styles allows at most 10 reference images (got ${imageUrls.length}).`,
      ),
    )
  }

  const sourceStyles = (options.sourceStyles || []).map((s) => s.trim()).filter(Boolean)
  if (tier.isV4 && sourceStyles.length > 0) {
    throw new ApiError(
      'configuration',
      tr(
        'POST /v1/styles 的 source_styles 仅支持 V2 / V3 模型，V4 / V4.1 / V4 Styles 必须通过参考图创建风格',
        'POST /v1/styles source_styles is only supported on V2/V3; V4/V4.1 requires reference images.',
      ),
    )
  }
  if (tier.isV4 && options.mixPolicy) {
    throw new ApiError(
      'configuration',
      tr(
        'POST /v1/styles 的 mix_policy 仅支持 V2 / V3 模型',
        'POST /v1/styles mix_policy is only supported on V2/V3 models.',
      ),
    )
  }
  if (imageUrls.length === 0 && sourceStyles.length === 0) {
    throw new ApiError(
      'configuration',
      tier.isV4
        ? tr(
            'V4 / V4.1 创建风格必须提供 1–10 张参考图（image_urls）',
            'Creating a V4/V4.1 style requires 1–10 reference images (image_urls).',
          )
        : tr(
            '创建风格必须提供参考图（image_urls）或 V2/V3 源风格（source_styles）至少其一',
            'Creating a style requires at least one of image_urls or source_styles (V2/V3).',
          ),
    )
  }

  if (options.imageWeights && options.imageWeights.length !== imageUrls.length) {
    throw new ApiError(
      'configuration',
      tr(
        `image_weights 长度（${options.imageWeights.length}）必须与参考图数量（${imageUrls.length}）一致`,
        `image_weights length (${options.imageWeights.length}) must match image_urls length (${imageUrls.length}).`,
      ),
    )
  }
  if (
    options.sourceStyleWeights &&
    options.sourceStyleWeights.length !== sourceStyles.length
  ) {
    throw new ApiError(
      'configuration',
      tr(
        `source_style_weights 长度（${options.sourceStyleWeights.length}）必须与 source_styles 数量（${sourceStyles.length}）一致`,
        `source_style_weights length (${options.sourceStyleWeights.length}) must match source_styles length (${sourceStyles.length}).`,
      ),
    )
  }

  if (options.match) {
    if (tier.isV4 && options.match !== 'flexible' && options.match !== 'precise') {
      throw new ApiError(
        'configuration',
        tr(
          `V4 / V4.1 创建风格的 match 仅支持 flexible 或 precise（收到 ${options.match}）`,
          `V4/V4.1 POST /v1/styles match only accepts flexible or precise (got ${options.match}).`,
        ),
      )
    }
    if (!tier.isV4 && options.match !== 'regular') {
      throw new ApiError(
        'configuration',
        tr(
          `V2 / V3 创建风格的 match 仅支持 regular（收到 ${options.match}）`,
          `V2/V3 POST /v1/styles match only accepts regular (got ${options.match}).`,
        ),
      )
    }
  }

  if (options.prompt && options.prompt.length > tier.promptMaxLength) {
    throw new ApiError(
      'configuration',
      tr(
        `风格绑定 prompt 超出 ${wireModel} 上限 ${tier.promptMaxLength} 字符（当前 ${options.prompt.length}）`,
        `Style prompt exceeds ${wireModel} limit of ${tier.promptMaxLength} chars (got ${options.prompt.length}).`,
      ),
    )
  }

  if (options.palette?.colors?.length) {
    const check = validateRecraftColorPalette(options.palette.colors)
    if (!check.ok) throw new ApiError('configuration', check.reason || 'palette 调色板无效')
  }

  // 12 §12.3.8 ⑬：基础风格底类 `style` 精确模型兼容校验
  if (options.style) {
    const s = options.style
    const valid =
      (s === 'any' && tier.isV4 && !tier.isVector) ||
      (s === 'vector_illustration' && tier.isVector) ||
      ((s === 'realistic_image' || s === 'digital_illustration') && !tier.isV4 && !tier.isVector) ||
      (s === 'icon' && tier.isV2 && tier.isVector) ||
      (s === 'logo_raster' && tier.isV3 && !tier.isVector)
    if (!valid) {
      throw new ApiError(
        'configuration',
        tr(
          `POST /v1/styles 基础风格底类 style="${s}" 与模型 ${wireModel} 不兼容（any 仅 V4 光栅、vector_illustration 仅 *_vector、realistic_image/digital_illustration 仅 V2/V3 光栅、icon 仅 recraftv2_vector）`,
          `POST /v1/styles base style "${s}" is incompatible with ${wireModel}.`,
        ),
      )
    }
  }

  const body: Record<string, unknown> = {
    model: wireModel,
    ...(imageUrls.length > 0 ? { image_urls: imageUrls } : {}),
    ...(options.imageWeights?.length ? { image_weights: options.imageWeights } : {}),
    ...(sourceStyles.length > 0 ? { source_styles: sourceStyles } : {}),
    ...(options.sourceStyleWeights?.length
      ? { source_style_weights: options.sourceStyleWeights }
      : {}),
    ...(options.match ? { match: options.match } : {}),
    ...(options.prompt?.trim() ? { prompt: options.prompt.trim() } : {}),
    ...(options.palette ? { palette: options.palette } : {}),
    ...(options.style ? { style: options.style } : {}),
    ...(options.mixPolicy ? { mix_policy: options.mixPolicy } : {}),
    ...(typeof options.isPrivate === 'boolean' ? { private: options.isPrivate } : {}),
  }

  const url = `${resolveRecraftApiBase(provider)}/styles`
  return (await requestJson(url, {
    method: 'POST',
    headers: buildAuthHeaders(provider),
    body,
    signal,
    timeoutMs: provider.requestTimeoutMs || 60000,
    hooks: recraftHooks,
  })) as CreateRecraftStyleResponse
}

/** 12 §12.3.8 ⑭：`GET /v1/styles` 列出当前账号自定义风格（免费） */
export async function listRecraftStyles(
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<{ styles: RecraftStyleObject[] }> {
  const url = `${resolveRecraftApiBase(provider)}/styles`
  return (await requestJson(url, {
    method: 'GET',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30000,
    hooks: recraftHooks,
  })) as { styles: RecraftStyleObject[] }
}

/** 12 §12.3.8 ⑭：`GET /v1/styles/{style_id}` 查询单个风格详情（免费） */
export async function getRecraftStyle(
  provider: ProviderConfig,
  styleId: string,
  signal?: AbortSignal,
): Promise<RecraftStyleObject> {
  const cleanId = styleId.trim()
  if (!cleanId) {
    throw new ApiError('configuration', tr('请提供 style_id', 'style_id is required'))
  }
  const url = `${resolveRecraftApiBase(provider)}/styles/${encodeURIComponent(cleanId)}`
  return (await requestJson(url, {
    method: 'GET',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30000,
    hooks: recraftHooks,
  })) as RecraftStyleObject
}

/** 12 §12.3.8 ⑭：`DELETE /v1/styles/{style_id}` 删除自定义风格（免费，返回 200 `{}`） */
export async function deleteRecraftStyle(
  provider: ProviderConfig,
  styleId: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const cleanId = styleId.trim()
  if (!cleanId) {
    throw new ApiError('configuration', tr('请提供待删除的 style_id', 'style_id is required'))
  }
  const url = `${resolveRecraftApiBase(provider)}/styles/${encodeURIComponent(cleanId)}`
  return (await requestJson(url, {
    method: 'DELETE',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30000,
    hooks: recraftHooks,
  })) as Record<string, unknown>
}

/** 12 §12.3.8 ⑭：`GET /v1/styles/basic` 列出基础内置风格及 UUID（免费） */
export async function listRecraftBasicStyles(
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<{ styles: RecraftBasicStyleItem[] }> {
  const url = `${resolveRecraftApiBase(provider)}/styles/basic`
  return (await requestJson(url, {
    method: 'GET',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30000,
    hooks: recraftHooks,
  })) as { styles: RecraftBasicStyleItem[] }
}

/** 12 §12.3.8 ⑭：`POST /v1/prompts/enhance` 提示词扩写增强（输入 ≤ 2,000 字符，支持 zdr，固定扣 10 units，不返回 credits） */
export async function enhanceRecraftPrompt(
  provider: ProviderConfig,
  options: { prompt: string; zdr?: boolean },
  signal?: AbortSignal,
): Promise<{ enhanced_prompt: string }> {
  const cleanPrompt = (options.prompt || '').trim()
  if (!cleanPrompt) {
    throw new ApiError(
      'configuration',
      tr('POST /v1/prompts/enhance 需要非空 prompt', 'POST /v1/prompts/enhance requires a non-empty prompt.'),
    )
  }
  if (cleanPrompt.length > 2000) {
    throw new ApiError(
      'configuration',
      tr(
        `Recraft 提示词增强输入上限为 2,000 字符（当前 ${cleanPrompt.length} 字符）`,
        `Recraft prompt enhancement limit is 2,000 chars (got ${cleanPrompt.length}).`,
      ),
    )
  }
  const url = `${resolveRecraftApiBase(provider)}/prompts/enhance`
  return (await requestJson(url, {
    method: 'POST',
    headers: buildAuthHeaders(provider),
    body: {
      prompt: cleanPrompt,
      ...(typeof options.zdr === 'boolean' ? { zdr: options.zdr } : {}),
    },
    signal,
    timeoutMs: 60000,
    hooks: recraftHooks,
  })) as { enhanced_prompt: string }
}

/** 12 §12.3.8 ⑭：`GET /v1/users/me` 查询当前账号与剩余 API Units（免费；id 与 credits 必填，email/name 可选） */
export async function getRecraftUserMe(
  provider: ProviderConfig,
  signal?: AbortSignal,
): Promise<RecraftUserMeResponse> {
  const url = `${resolveRecraftApiBase(provider)}/users/me`
  return (await requestJson(url, {
    method: 'GET',
    headers: buildAuthHeaders(provider),
    signal,
    timeoutMs: 30000,
    hooks: recraftHooks,
  })) as RecraftUserMeResponse
}
