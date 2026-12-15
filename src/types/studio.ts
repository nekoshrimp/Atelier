import type { GenerationParamsPool } from '@/protocols/params'

export type ProtocolId =
  | 'auto'
  | 'openai-images'
  | 'openrouter'
  | 'chat-image'
  | 'responses-image'
  | 'google-gemini'
  | 'dashscope'
  | 'volcengine'
  | 'xai'
  | 'recraft'
  | 'microsoft-mai'
  | 'minimax'
  | 'bfl'
  | 'fal'
  | 'replicate'
  | 'together'
  | 'fireworks'
  | 'deepinfra'
  | 'custom-json'

export type AuthMode =
  | 'auto'
  | 'bearer'
  | 'key'
  | 'api-key'
  | 'x-api-key'
  | 'x-key'
  | 'x-goog-api-key'

export type EndpointMode = 'auto' | 'base' | 'full'

export interface ProviderConfig {
  id: string
  name: string
  baseURL: string
  apiKey: string
  protocol: ProtocolId
  authMode: AuthMode
  endpointMode: EndpointMode
  editEndpoint: string
  modelsEndpoint: string
  requestTimeoutMs: number
  extraOptions: string
  models: string[]
}

export interface ModelTarget {
  providerId: string
  model: string
}

export function modelTargetKey(target: ModelTarget): string {
  return `${target.providerId}::${target.model}`
}

/**
 * 全局扁平参数字段池：由各模型家族参数片段拼合而成，保持运行时单层扁平 JSON 兼容现有 IndexedDB / localStorage。
 * 单个模型 Spec 通过 `IsolatedModelSpec<TSpecParams>` 仅产出自身支持的精简 `defaults`。
 */
export type GenerationParams = GenerationParamsPool

export const DEFAULT_GENERATION_PARAMS: GenerationParams = {
  ratio: 'auto',
  resolution: '1k',
  size: '',
  quality: '',
  n: 1,
  outputFormat: '',
  background: '',
  moderation: '',
  inputFidelity: '',
  outputCompression: null,
  style: '',
  styleWeight: null,
  complexity: 'high',
  frameCount: null,
  frameDurationMs: null,
  editMaskMode: '',
  promptRewriter: null,
  svgModel: '',
  svgReasoningEffort: '',
  responsesHostModel: '',
  responsesToolModel: '',
  responsesAction: '',
  responsesBackground: null,
  partialImages: null,
  safetyIdentifier: '',
  personGeneration: '',
  prominentPeople: '',
  mediaResolution: '',
  thinkingLevel: '',
  includeThoughts: null,
  imageTask: '',
  autoAspectRatio: null,
  groundingSearch: null,
  imageSearch: null,
  imagenEditMode: '',
  enhanceInputImage: null,
  watermark: null,
  promptExtend: null,
  promptExtendMode: '',
  enableThinking: null,
  optimizePromptMode: '',
  thinkingMode: null,
  sequentialMode: '',
  maxImages: null,
  enableInterleave: null,
  bboxList: '',
  dashscopeAsync: null,
  wanxEditFunction: '',
  upscaleFactor: null,
  isSketch: null,
  expandScale: '',
  refMode: '',
  mtSourceLang: '',
  mtTargetLang: '',
  mtImageUrl: '',
  mtImageSegment: null,
  klingSkill: '',
  klingLength: '',
  textRecognition: null,
  streamOutput: null,
  xaiDeferred: null,
  raw: null,
  safetyTolerance: null,
  disableSafetyChecker: null,
  bflMode: '',
  bflGrounding: '',
  bflFinetuneId: '',
  bflFinetuneStrength: null,
  bflDilatePixels: null,
  bflOutpaintOffset: '',
  bflAutoCrop: null,
  bflExpandPadding: '',
  imagePromptStrength: null,
  steps: null,
  guidanceScale: null,
  strength: null,
  renderingSpeed: '',
  substyle: '',
  styleId: '',
  styleMatch: '',
  recraftRefMode: '',
  paletteColors: '',
  bgColor: '',
  recraftUpscale: '',
  recraftArtisticLevel: null,
  recraftNoText: null,
  recraftTextLayout: '',
  recraftOutpaintExpand: '',
  recraftZoomOutPercentage: null,
  recraftVectorizeVersion: '',
  recraftShapeStacking: '',
  recraftRefinement: '',
  zdr: null,
  seed: null,
  negativePrompt: '',
  extraOptions: '',
  responseFormat: '',
}

export type AssetSource = 'generated' | 'reference-uploaded' | 'imported' | 'markup'

export interface AssetMeta {
  id: string
  sessionId: string
  mime: string
  width: number | null
  height: number | null
  size: number
  sha256: string | null
  createdAt: number
  source: AssetSource
  favorite: boolean
  /** 自定义拖拽排序序号（越小越靠前；缺省时按 createdAt 倒序） */
  sortOrder?: number
  /** 若该素材已从底栏素材库移除但仍被历史层引用，仅隐藏不删底层原图避免裂图 */
  hiddenFromLibrary?: boolean
}

export interface AssetWithBlob extends AssetMeta {
  blob: Blob | null
}

export interface LayerRecord {
  id: string
  sessionId: string
  createdAt: number
  prompt: string
  /** 若该层是从上游层裂变/承接新建的，记录整条迭代链最初的 Layer 提示词 */
  rootPrompt: string
  refImageIds: string[]
  markupAssetId: string | null
}

export type GenerationStatus = 'pending' | 'success' | 'failed' | 'empty'

export interface GenerationRecord {
  id: string
  sessionId: string
  layerId: string
  createdAt: number
  prompt: string
  rootPrompt?: string
  refImageIds: string[]
  markupAssetId: string | null
  providerId?: string
  providerName?: string
  model: string
  params: Partial<GenerationParams>
  outputImageIds: string[]
  status: GenerationStatus
  statusMessage?: string
  error: string | null
  errorDetail?: string | null
  failureCategory?: string | null
  elapsedMs?: number
  partialNote?: string | null
  formatNote?: string | null
  /** 服务端生图模型返回的可选改写后提示词（revised_prompt / actual_prompt） */
  revisedPrompt?: string | null
  rawResponseSnippet?: string | null
}

export interface CompareItem {
  id: string
  assetId: string
  label: string
  sublabel?: string
  sourceType: 'output' | 'material'
  sessionId: string
  layerId?: string
  generationId?: string
  model?: string
  addedAt: number
}

export interface SessionRecord {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 自定义拖拽排序序号（越小越靠前；缺省时按 updatedAt 倒序） */
  sortOrder?: number
  compareItems: CompareItem[]
}

export interface LayerGroup {
  layerId: string
  index: number
  createdAt: number
  prompt: string
  rootPrompt: string
  refImageIds: string[]
  markupAssetId: string | null
  runs: GenerationRecord[]
}

export interface StorageUsage {
  businessBytes: number
  assetCount: number
  browserUsage: number | null
  browserQuota: number | null
  persisted: boolean | null
}
