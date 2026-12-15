import { imageExtension } from '@/storage/imageMeta'
import { tr } from '@/lib/i18n'
import { buildAuthHeaders, isReplicateUnofficialModel, normalizedApiBase } from '../endpoints'
import { ApiError, blobToDataUrl, requestJson, safeSnippet } from '../http'
import { replicateHooks } from '../hooks/replicate'
import { isPlainObject } from '../shared'
import type { GenerateContext, RefImageInput } from '../types'

export { checkReplicateModelGuard } from './replicateGuards'

export const REPLICATE_DATA_URI_SAFE_BYTES = 180 * 1024
export const REPLICATE_MAX_FILE_BYTES = 100 * 1024 * 1024
export const REPLICATE_RIVERFLOW_MAX_BODY_BYTES = 4.5 * 1024 * 1024
export const REPLICATE_TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled', 'aborted'])
export const REPLICATE_WEBHOOK_EVENTS = new Set(['start', 'output', 'logs', 'completed'])

export const REPLICATE_WAN27_STD_SIZES = new Set([
  '1K',
  '2K',
  '1024*1024',
  '2048*2048',
  '1280*720',
  '720*1280',
  '2048*1152',
  '1152*2048',
  '1024*768',
  '768*1024',
  '2048*1536',
  '1536*2048',
])
export const REPLICATE_WAN27_PRO_4K_SIZES = new Set([
  '4K',
  '4096*4096',
  '4096*2304',
  '2304*4096',
  '4096*3072',
  '3072*4096',
])
export const REPLICATE_IDEOGRAM_45_SIZES = new Set([
  'source',
  '1024x1024',
  '1280x896',
  '896x1280',
  '1344x768',
  '768x1344',
  '1536x640',
  '640x1536',
])
export const REPLICATE_GPT_PIXEL_BY_RES: Record<string, Record<string, string>> = {
  '2k': {
    '1:1': '2048x2048',
    '16:9': '2048x1152',
    '9:16': '1152x2048',
    '3:2': '1536x1024',
    '2:3': '1024x1536',
    '4:3': '1536x1152',
    '3:4': '1152x1536',
  },
  '4k': {
    '16:9': '3840x2160',
    '9:16': '2160x3840',
    '1:1': '2048x2048',
  },
}
export const REPLICATE_HIDREAM_SPEED_MODES = [
  'Unsqueezed 🍋 (highest quality)',
  'Lightly Juiced 🍊 (more consistent)',
  'Juiced 🔥 (more speed)',
  'Extra Juiced 🚀 (even more speed)',
]
export const REPLICATE_HIDREAM_RESOLUTIONS = [
  '1024 × 1024 (Square)',
  '768 × 1360 (Portrait)',
  '1360 × 768 (Landscape)',
  '880 × 1168 (Portrait)',
  '1168 × 880 (Landscape)',
  '1248 × 832 (Landscape)',
  '832 × 1248 (Portrait)',
]

const replicateVersionCache = new Map<string, string>()

export function clearReplicateVersionCache(): void {
  replicateVersionCache.clear()
}

/**
 * 11 §11.1.9 & §11.4.8 #4：Replicate 运行时 E#### 诊断码、E005 安全拦截与 canceled/aborted 计费语义格式化
 */
export function formatReplicateRuntimeError(status: string, errorText?: unknown): string {
  const errStr = typeof errorText === 'string' ? errorText.trim() : String(errorText || '').trim()
  const lower = errStr.toLowerCase()
  if (status === 'aborted') {
    return tr(
      `Replicate 任务在开始运行前触发 Cancel-After 超时中止（aborted，完全不计费）${errStr ? `：${errStr}` : ''}`,
      `Replicate prediction aborted before execution started (not billed)${errStr ? `: ${errStr}` : ''}`,
    )
  }
  if (status === 'canceled') {
    return tr(
      `Replicate 任务运行中被取消或触发 Cancel-After 超时（canceled，按已运行的 GPU 时长计费）${errStr ? `：${errStr}` : ''}`,
      `Replicate prediction canceled while running (billed for elapsed GPU time)${errStr ? `: ${errStr}` : ''}`,
    )
  }
  if (
    /\bE005\b/i.test(errStr) ||
    lower.includes('flagged as sensitive') ||
    lower.includes('nsfw content detected')
  ) {
    return tr(
      `Replicate 内容安全审核拦截（HTTP 200/201 · status=failed · E005）：输入或输出触发安全策略，请调整提示词或参考图后重试（${errStr}）`,
      `Replicate content safety filter triggered (HTTP 200/201 · status=failed · E005): ${errStr}`,
    )
  }
  const codeHints: Array<[RegExp, string, string]> = [
    [
      /\bE1001\b/i,
      '容器内存或显存溢出 (OOM)，请降低分辨率或减少参考图数量',
      'Container RAM/VRAM OOM; try lowering resolution or reference count',
    ],
    [/\bE4875\b/i, '内部 Webhook 地址为空 (Internal Webhook URL Empty)', 'Internal Webhook URL Empty (E4875)'],
    [/\bE6716\b/i, '模型容器冷启动超时 (Cold boot timeout)', 'Model container cold boot timed out (E6716)'],
    [
      /\bE8367\b/i,
      '预测未达终态即意外中断 (Unexpected non-terminal exit)',
      'Unexpected non-terminal termination (E8367)',
    ],
    [/\bE8765\b/i, '容器健康检查失败 (Health check failed)', 'Container health check failed (E8765)'],
    [/\bE9243\b/i, '模型初始化启动失败 (Model startup failed)', 'Model initialization startup failed (E9243)'],
    [
      /\bE9825\b/i,
      '输出文件上传至 replicate.delivery 失败 (Output upload failed)',
      'Output file upload failed (E9825)',
    ],
    [/\bE1000\b/i, '未知运行时异常 (Unknown runtime error)', 'Unknown runtime error (E1000)'],
  ]
  for (const [re, zh, en] of codeHints) {
    if (re.test(errStr)) {
      return tr(`Replicate 运行失败：${zh}（${errStr}）`, `Replicate runtime error: ${en} (${errStr})`)
    }
  }
  return tr(
    `Replicate 任务失败（${status}）：${errStr || status}`,
    `Replicate prediction failed (${status}): ${errStr || status}`,
  )
}

/**
 * 11 §11.1.4 & §11.3.5.4：提取 Replicate Prediction 响应元数据（兼容 Prefer: wait 提前返回缺失 metrics 与 recraft-v4-styles* 的 style_id）
 */
export function extractReplicateMetadataSummary(raw: unknown): {
  id: string | null
  model: string | null
  version: string | null
  status: string | null
  predictTime: number | null
  totalTime: number | null
  deadline: string | null
  dataRemoved: boolean
  styleId: string | null
  webUrl: string | null
} {
  const r = isPlainObject(raw) ? raw : {}
  const metrics = isPlainObject(r.metrics) ? r.metrics : null
  const urls = isPlainObject(r.urls) ? r.urls : null
  const outObj = isPlainObject(r.output) ? r.output : null
  return {
    id: typeof r.id === 'string' ? r.id : null,
    model: typeof r.model === 'string' ? r.model : null,
    version: typeof r.version === 'string' ? r.version : null,
    status: typeof r.status === 'string' ? r.status : null,
    predictTime: typeof metrics?.predict_time === 'number' ? metrics.predict_time : null,
    totalTime: typeof metrics?.total_time === 'number' ? metrics.total_time : null,
    deadline: typeof r.deadline === 'string' ? r.deadline : null,
    dataRemoved: r.data_removed === true,
    styleId: typeof outObj?.style_id === 'string' ? outObj.style_id : null,
    webUrl: typeof urls?.web === 'string' ? urls.web : null,
  }
}

export function rewriteReplicateProxyUrl(targetUrl: string, providerBaseUrl: string): string {
  try {
    const target = new URL(targetUrl)
    const base = new URL(normalizedApiBase(providerBaseUrl, 'replicate'))
    if (target.hostname.toLowerCase() === base.hostname.toLowerCase()) return targetUrl
    if (target.hostname.toLowerCase() === 'api.replicate.com') {
      const cleanBasePath = base.pathname.replace(/\/+$/, '')
      const suffix = target.pathname.replace(/^\/v1/i, '')
      return `${base.origin}${cleanBasePath}${suffix}${target.search}`
    }
    return targetUrl
  } catch {
    return targetUrl
  }
}

/**
 * 11 §11.1.5：通过 POST /v1/files 上传输入文件（Multipart 字段名必须为 `content`，最大 100 MB，24h 过期；返回 urls.get，切勿拼 /download）
 */
export async function uploadReplicateFile(
  ctx: Pick<GenerateContext, 'provider' | 'signal'>,
  file: RefImageInput,
  index = 0,
): Promise<{ url: string; id: string | null }> {
  if (file.blob.size > REPLICATE_MAX_FILE_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `参考图体积 (${(file.blob.size / (1024 * 1024)).toFixed(1)} MB) 超过 Replicate Files API 100 MB 单文件上限`,
        `Reference file size (${(file.blob.size / (1024 * 1024)).toFixed(1)} MB) exceeds Replicate Files API 100 MB limit.`,
      ),
    )
  }
  const base = normalizedApiBase(ctx.provider.baseURL, 'replicate')
  const ext = imageExtension(file.mime)
  const fileName = `input-${index + 1}.${ext}`.slice(0, 255)
  const form = new FormData()
  // 11 §11.1.5 协议细节：Multipart 字段名必须为 content（传 file 会直接触发 HTTP 400）
  form.set('content', file.blob, fileName)
  const uploaded = (await requestJson(`${base}/files`, {
    headers: buildAuthHeaders(ctx.provider),
    body: form,
    signal: ctx.signal,
    timeoutMs: 60000,
    hooks: replicateHooks,
  })) as Record<string, unknown>
  const fileUrl = isPlainObject(uploaded?.urls) ? uploaded.urls.get : null
  if (typeof fileUrl === 'string' && fileUrl) {
    return { url: fileUrl, id: typeof uploaded.id === 'string' ? uploaded.id : null }
  }
  throw new ApiError(
    'api',
    tr('Replicate Files API 未返回有效的 urls.get 文件地址', 'Replicate Files API did not return a valid urls.get URI.'),
    safeSnippet(uploaded),
  )
}

/**
 * 11 §11.1.2 & §11.1.5：通过 DELETE /v1/files/{file_id}（返回 204）在 24h 到期前立即物理销毁已上传参考图
 */
export async function deleteReplicateFile(
  ctx: Pick<GenerateContext, 'provider' | 'signal'>,
  fileId: string,
): Promise<void> {
  const cleanId = fileId.trim()
  if (!cleanId) return
  const base = normalizedApiBase(ctx.provider.baseURL, 'replicate')
  await requestJson(`${base}/files/${encodeURIComponent(cleanId)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(ctx.provider),
    signal: ctx.signal,
    timeoutMs: 15000,
    hooks: replicateHooks,
  })
}

export async function uploadReplicateFileIfNeeded(
  ctx: GenerateContext,
  file: RefImageInput,
  index: number,
): Promise<string> {
  if (file.blob.size > REPLICATE_MAX_FILE_BYTES) {
    throw new ApiError(
      'reference',
      tr(
        `参考图体积 (${(file.blob.size / (1024 * 1024)).toFixed(1)} MB) 超过 Replicate 100 MB 上限`,
        `Reference file size (${(file.blob.size / (1024 * 1024)).toFixed(1)} MB) exceeds Replicate 100 MB limit.`,
      ),
    )
  }
  if (file.blob.size <= REPLICATE_DATA_URI_SAFE_BYTES) {
    return blobToDataUrl(file.blob, file.mime)
  }
  try {
    const uploaded = await uploadReplicateFile(ctx, file, index)
    return uploaded.url
  } catch (err) {
    if (err instanceof ApiError && (err.category === 'auth' || err.category === 'reference')) {
      throw err
    }
    // 自定义中转未实现 /v1/files 时优雅回退 Data URI
  }
  return blobToDataUrl(file.blob, file.mime)
}

/**
 * 11 §11.1.2 & §11.2 & §11.4.5：对 is_official: false 版本锁定模型自动调用 GET /v1/models/{owner}/{name} 获取 latest_version.id 并缓存
 */
export async function resolveReplicateVersionIfUnofficial(
  ctx: GenerateContext,
  cleanModel: string,
): Promise<string | undefined> {
  if (/^[0-9a-f]{64}$/i.test(cleanModel)) return cleanModel
  if (cleanModel.includes(':')) return cleanModel
  if (!isReplicateUnofficialModel(cleanModel)) return undefined

  const base = normalizedApiBase(ctx.provider.baseURL, 'replicate')
  const cacheKey = `${base}::${cleanModel.toLowerCase()}`
  const cached = replicateVersionCache.get(cacheKey)
  if (cached) return cached

  let meta: Record<string, unknown>
  try {
    meta = (await requestJson(`${base}/models/${cleanModel}`, {
      method: 'GET',
      headers: buildAuthHeaders(ctx.provider),
      signal: ctx.signal,
      timeoutMs: 15000,
      hooks: replicateHooks,
    })) as Record<string, unknown>
  } catch (err) {
    throw new ApiError(
      'configuration',
      tr(
        `模型 ${cleanModel} 在 Replicate 上为 is_official: false，必须走 POST /v1/predictions + 64 位 version hash；自动查询 latest_version.id 失败，请手动填写「${cleanModel}:<64位hash>」或确保反代放行 GET /v1/models/${cleanModel}`,
        `${cleanModel} has is_official: false on Replicate and requires POST /v1/predictions with a 64-char version hash. Auto-lookup via GET /v1/models/${cleanModel} failed; specify "${cleanModel}:<64-char-hash>" manually.`,
      ),
      err instanceof Error ? err.message : String(err),
    )
  }
  const latest = isPlainObject(meta?.latest_version) ? meta.latest_version : null
  const versionId = typeof latest?.id === 'string' ? latest.id.trim() : ''
  if (!versionId) {
    throw new ApiError(
      'configuration',
      tr(
        `模型 ${cleanModel}（is_official: false）未返回 latest_version.id，请手动以「${cleanModel}:<64位version_id>」格式指定版本`,
        `${cleanModel} (is_official: false) returned no latest_version.id. Specify "${cleanModel}:<64-char-version-id>" explicitly.`,
      ),
      safeSnippet(meta),
    )
  }
  const fullVersion = `${cleanModel}:${versionId}`
  replicateVersionCache.set(cacheKey, fullVersion)
  return fullVersion
}

export type ReplicateRefFieldKind =
  | 'none'
  | 'input_images'
  | 'images'
  | 'image_input'
  | 'input_image'
  | 'image_prompt'
  | 'control_image'
  | 'redux_image'
  | 'reference_images'
  | 'init_images'
  | 'references'
  | 'style_reference_urls_csv'
  | 'style_reference_images'
  | 'character_reference_image'
  | 'subject_reference'
  | 'flat_graphic_image'
  | 'img_cond_path'
  | 'person_and_garment'
  | 'image_plus_reference_images'
  | 'image_array'
  | 'image'

export function resolveReplicateRefSpec(
  model: string,
  hasMask: boolean,
  isSeedreamDecompose: boolean,
): { field: ReplicateRefFieldKind; maxRefs: number; required?: boolean; minRefs?: number } {
  const lower = model.trim().toLowerCase().replace(/^\/+/, '').split(':')[0]

  // 严格纯文生图模型（不接受任何参考图，严禁注入未知 image 字段触发 422）
  if (
    /^black-forest-labs\/flux-schnell(?:-lora)?$/i.test(lower) ||
    lower === 'replicate/flux-3-klein-image-lora' ||
    lower === 'bytedance/seedream-3' ||
    lower === 'bytedance/dreamina-3.1' ||
    /^ideogram-ai\/ideogram-v4-(?:turbo|balanced|quality)$/i.test(lower) ||
    /^recraft-ai\/recraft-(?:20b|v3|v4(?:\.1)?)(?:-(?:pro|utility(?:-pro)?|svg|pro-svg))?$/i.test(lower) ||
    lower === 'tencent/hunyuan-image-3' ||
    lower === 'leonardoai/lucid-origin' ||
    /^prunaai\/(?:p-image(?:-lora|-ideogram)?|flux-fast|z-image(?:-turbo(?:-lora)?)?|hidream-l1-(?:fast|full|dev))$/i.test(
      lower,
    ) ||
    lower === 'bria/image-3.2'
  ) {
    return { field: 'none', maxRefs: 0 }
  }

  // Recraft V4 Styles（11 §11.3.5.4：仅 recraft-v4-styles 用逗号字符串，其余 3 款用数组）
  if (lower === 'recraft-ai/recraft-v4-styles') {
    return { field: 'style_reference_urls_csv', maxRefs: 10 }
  }
  if (/^recraft-ai\/recraft-v4-styles-(?:pro|svg|pro-svg)$/i.test(lower)) {
    return { field: 'style_reference_images', maxRefs: 10 }
  }

  // Ideogram 全系分化（11 §11.3.4）
  if (lower === 'ideogram-ai/layerize') {
    return { field: 'flat_graphic_image', maxRefs: 1, required: true }
  }
  if (lower === 'ideogram-ai/ideogram-character') {
    return { field: 'character_reference_image', maxRefs: hasMask ? 2 : 1, required: true }
  }
  if (/^ideogram-ai\/ideogram-4-[56]-precise-edit$/i.test(lower)) {
    return { field: 'image_plus_reference_images', maxRefs: hasMask ? 4 : 5, required: true }
  }
  if (/^ideogram-ai\/ideogram-4-[56]$/i.test(lower)) {
    return { field: 'images', maxRefs: 5 }
  }
  if (/^ideogram-ai\/ideogram-v3-/i.test(lower)) {
    return hasMask
      ? { field: 'image', maxRefs: 1 }
      : { field: 'style_reference_images', maxRefs: 5 }
  }

  // Sourceful Riverflow 2.5（init_images：Pro ≤10 / Fast ≤4）
  if (/^sourceful\/riverflow-v2\.5-/i.test(lower)) {
    return { field: 'init_images', maxRefs: /fast/i.test(lower) ? 4 : 10 }
  }
  // QuiverAI Arrow 1.1（references：1.1 ≤4 / max ≤16）
  if (/^quiverai\/arrow-1\.1/i.test(lower)) {
    return { field: 'references', maxRefs: /max/i.test(lower) ? 16 : 4 }
  }
  // Kling V4 / Runway Gen-4（reference_images）
  if (lower === 'kwaivgi/kling-v4-image') {
    return { field: 'reference_images', maxRefs: 10 }
  }
  if (/^runwayml\/gen4-image(?:-turbo)?$/i.test(lower)) {
    return {
      field: 'reference_images',
      maxRefs: 3,
      required: /turbo$/i.test(lower),
      minRefs: /turbo$/i.test(lower) ? 1 : 0,
    }
  }
  // MiniMax Image-01（subject_reference）
  if (lower === 'minimax/image-01') {
    return { field: 'subject_reference', maxRefs: 1 }
  }
  // Krea 3 / Krea 2
  if (lower === 'krea/krea-3') return { field: 'images', maxRefs: 8 }
  if (/^krea\/krea-2-/i.test(lower)) return { field: 'style_reference_images', maxRefs: 8 }

  // PrunaAI 专用参考字段
  if (lower === 'prunaai/flux-kontext-fast') {
    return { field: 'img_cond_path', maxRefs: 1, required: true }
  }
  if (lower === 'prunaai/p-image-try-on') {
    return { field: 'person_and_garment', maxRefs: 8, required: true, minRefs: 2 }
  }
  if (/^prunaai\/p-image-edit(?:-lora)?$/i.test(lower)) {
    return { field: 'images', maxRefs: 8, required: lower === 'prunaai/p-image-edit' }
  }
  if (lower === 'prunaai/z-image-turbo-controlnet') {
    return { field: 'control_image', maxRefs: 1, required: true }
  }
  if (/^prunaai\/z-image-turbo-(?:img2img|inpaint)$/i.test(lower)) {
    return { field: 'image', maxRefs: 1, required: true }
  }

  // BFL FLUX 系列
  if (/flux-2-(?:pro|max|flex|dev)|gpt-image-/i.test(lower)) {
    const maxRefs = /flux-2-dev/i.test(lower)
      ? 5
      : /flux-2-flex/i.test(lower)
        ? 10
        : /gpt-image-2/i.test(lower)
          ? 16
          : 8
    return { field: 'input_images', maxRefs }
  }
  if (/flux-2-klein|flux-3(?:\.1)?-image|wan-2\.7-image/i.test(lower)) {
    const maxRefs = /flux-2-klein/i.test(lower)
      ? 5
      : /wan-2\.7/i.test(lower)
        ? 9
        : /flux-3\.1/i.test(lower) && hasMask
          ? 9
          : 10
    return { field: 'images', maxRefs }
  }
  if (/flux-kontext/i.test(lower)) {
    return { field: 'input_image', maxRefs: 1, required: /flux-kontext-dev$/i.test(lower) }
  }
  if (/flux-1\.1-pro/i.test(lower)) return { field: 'image_prompt', maxRefs: 1 }
  if (/flux-(?:canny|depth)/i.test(lower)) return { field: 'control_image', maxRefs: 1, required: true }
  if (/flux-redux/i.test(lower)) return { field: 'redux_image', maxRefs: 1, required: true }
  if (/flux-fill/i.test(lower)) return { field: 'image', maxRefs: 1, required: true }

  // Google Nano Banana / Gemini 2.5 & ByteDance Seedream 4/5
  if (/nano-banana|gemini-2\.5-flash-image|seedream-[45]/i.test(lower)) {
    const maxRefs = /seedream-5-pro/i.test(lower)
      ? isSeedreamDecompose
        ? 1
        : 10
      : /seedream-4$/i.test(lower)
        ? 10
        : 14
    return { field: 'image_input', maxRefs, required: /seedream-5-pro/i.test(lower) && isSeedreamDecompose }
  }

  // Alibaba Qwen 系列
  if (lower === 'replicate/qwen-image-2.1-lora') {
    return { field: 'image_plus_reference_images', maxRefs: 10 }
  }
  if (/qwen-image-edit-(?:plus|2511)/i.test(lower)) {
    return { field: 'image_array', maxRefs: 6, required: true }
  }
  if (
    lower === 'qwen/qwen-image-edit' ||
    lower === 'qwen/qwen-edit-multiangle' ||
    lower === 'qwen/qwen-image-layered'
  ) {
    return { field: 'image', maxRefs: 1, required: true }
  }

  // Bria 编辑/工具（11 §11.3.9.4）
  if (/^bria\/(?:fibo-edit|expand-image|genfill|eraser|remove-background|product-packshot)$/i.test(lower)) {
    return { field: 'image', maxRefs: 1, required: true }
  }

  return { field: 'image', maxRefs: 1 }
}

export function parseReplicateBoundingBoxesJson(raw: string): string {
  const trimmed = raw.trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX 3.1 bounding_boxes 须为合法 JSON 数组（Replicate 上将自动序列化为 JSON 字符串发送）',
        'FLUX 3.1 bounding_boxes must be a valid JSON array (serialized as a JSON string for Replicate).',
      ),
    )
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 32) {
    throw new ApiError(
      'configuration',
      tr(
        'FLUX 3.1 bounding_boxes 须为包含 1–32 个对象的 JSON 数组',
        'FLUX 3.1 bounding_boxes must be a JSON array of 1–32 box objects.',
      ),
    )
  }
  return JSON.stringify(parsed)
}
