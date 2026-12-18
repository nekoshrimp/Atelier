import { newId } from './db'
import { tr } from '@/lib/i18n'
import {
  modelTargetKey,
  type AuthMode,
  type EndpointMode,
  type GenerationParams,
  type ModelTarget,
  type ProtocolId,
  type ProviderConfig,
} from '@/types/studio'

export const PROVIDERS_STORAGE_KEY = 'atelier.providers.v1'
export const SELECTED_TARGETS_KEY = 'atelier.selectedTargets.v1'
export const MODEL_PARAMS_KEY = 'atelier.modelParams.v1'
export const MODEL_ORDER_KEY = 'atelier.modelOrder.v1'
export const MODEL_ALIASES_KEY = 'atelier.modelAliases.v1'
export const PREFERRED_MODEL_CHANNELS_KEY = 'atelier.preferredModelChannels.v1'
export const CROSS_CHANNEL_PARAM_SYNC_KEY = 'atelier.crossChannelParamSync.v1'

export const DEFAULT_TIMEOUT_MS = 180000
export const MIN_TIMEOUT_MS = 30000
export const MAX_TIMEOUT_MS = 1800000

export interface ProviderQuickTemplate {
  id: string
  label: string
  labelEn: string
  name: string
  nameEn: string
  protocol: ProtocolId
  baseURL: string
  defaultModels: string[]
}

export const PROVIDER_QUICK_TEMPLATES: ProviderQuickTemplate[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    labelEn: 'OpenRouter',
    name: 'OpenRouter',
    nameEn: 'OpenRouter',
    protocol: 'openrouter',
    baseURL: 'https://openrouter.ai/api/v1',
    defaultModels: [
      'google/gemini-nano-banana-3',
      'openai/gpt-image-2.6-sunburst',
      'bytedance-seed/seedream-5-0-lite',
      'black-forest-labs/flux.2-pro',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    labelEn: 'OpenAI Official',
    name: 'OpenAI',
    nameEn: 'OpenAI',
    protocol: 'openai-images',
    baseURL: 'https://api.openai.com/v1',
    defaultModels: [
      'gpt-image-2.6-sunburst',
      'gpt-image-2.6-flare',
      'gpt-image-2.5-sunburst',
      'gpt-image-2.5-flare',
    ],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    labelEn: 'Google Gemini',
    name: 'Google Gemini',
    nameEn: 'Google Gemini',
    protocol: 'google-gemini',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModels: [
      'gemini-nano-banana-3',
      'gemini-nano-banana-2.1',
      'gemini-3.1-flash-image',
      'gemini-3.1-flash-lite-image',
      'gemini-3-pro-image',
    ],
  },
  {
    id: 'volcengine',
    label: '火山方舟 Seedream',
    labelEn: 'Volcengine Ark (CN)',
    name: '火山方舟',
    nameEn: 'Volcengine Ark',
    protocol: 'volcengine',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModels: [
      'doubao-seedream-5-5-261028',
      'doubao-seedream-5-0-pro-260628',
      'doubao-seedream-5-0-flash-260915',
      'doubao-seedream-4-0-260415',
    ],
  },
  {
    id: 'byteplus',
    label: 'BytePlus ModelArk (海外)',
    labelEn: 'BytePlus ModelArk (APAC)',
    name: 'BytePlus ModelArk',
    nameEn: 'BytePlus ModelArk',
    protocol: 'volcengine',
    baseURL: 'https://ark.ap-southeast.bytepluses.com/api/v3',
    defaultModels: [
      'dola-seedream-5-5-261028',
      'dola-seedream-5-0-pro-260628',
      'dola-seedream-5-0-flash-260915',
      'seedream-5-0-260128',
      'seedream-4-5-251128',
      'seedream-4-0-250828',
    ],
  },
  {
    id: 'dashscope',
    label: '阿里百炼',
    labelEn: 'Alibaba DashScope',
    name: '阿里百炼',
    nameEn: 'DashScope',
    protocol: 'dashscope',
    baseURL: 'https://dashscope.aliyuncs.com/api/v1',
    defaultModels: ['qwen-image-3.0-pro', 'qwen-image-2.1-turbo', 'wan2.7-image-pro', 'z-image-turbo'],
  },
  {
    id: 'bfl',
    label: 'BFL FLUX (需反代)',
    labelEn: 'BFL FLUX (Proxy)',
    name: 'BFL FLUX',
    nameEn: 'BFL FLUX',
    protocol: 'bfl',
    baseURL: 'https://api.bfl.ai/v1',
    defaultModels: ['flux-3.1-image', 'flux-3-image', 'flux-2-pro-preview', 'flux-2-max', 'flux-2-flex'],
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    labelEn: 'xAI Grok',
    name: 'xAI Grok',
    nameEn: 'xAI Grok',
    protocol: 'xai',
    baseURL: 'https://api.x.ai/v1',
    defaultModels: ['grok-imagine-image-2.0', 'grok-imagine-image'],
  },
  {
    id: 'fal',
    label: 'fal.ai',
    labelEn: 'fal.ai',
    name: 'fal.ai',
    nameEn: 'fal.ai',
    protocol: 'fal',
    baseURL: 'https://fal.run',
    defaultModels: [
      'google/nano-banana-3',
      'openai/gpt-image-2.6/sunburst/text-to-image',
      'blackforestlabs/flux-3.1/text-to-image',
      'bytedance/seedream/v5.5/text-to-image',
      'ideogram/v4.6',
    ],
  },
  {
    id: 'replicate',
    label: 'Replicate (需反代)',
    labelEn: 'Replicate (Proxy)',
    name: 'Replicate',
    nameEn: 'Replicate',
    protocol: 'replicate',
    baseURL: 'https://api.replicate.com/v1',
    defaultModels: [
      'google/nano-banana-3',
      'openai/gpt-image-2.6-sunburst',
      'black-forest-labs/flux-3.1-image',
      'bytedance/seedream-5-pro',
      'ideogram-ai/ideogram-4-6',
    ],
  },
  {
    id: 'recraft',
    label: 'Recraft (需反代)',
    labelEn: 'Recraft (Proxy)',
    name: 'Recraft',
    nameEn: 'Recraft',
    protocol: 'recraft',
    baseURL: 'https://external.api.recraft.ai/v1',
    defaultModels: [
      'recraftv4_1',
      'recraftv4_1_pro',
      'recraftv4_1_vector',
      'recraftv4_1_flash_v2',
      'recraftv4_styles',
      'recraftv3',
    ],
  },
  {
    id: 'microsoft-mai',
    label: 'Microsoft Foundry MAI (需反代)',
    labelEn: 'Microsoft Foundry MAI (Proxy)',
    name: 'Microsoft Foundry MAI',
    nameEn: 'Microsoft Foundry MAI',
    protocol: 'microsoft-mai',
    baseURL: 'https://<your-foundry-resource>.services.ai.azure.com',
    defaultModels: [
      'MAI-Image-2.7-Flash',
      'MAI-Image-2.7',
      'MAI-Image-2.6-Flash',
      'MAI-Image-2.6',
    ],
  },
  {
    id: 'minimax-global',
    label: 'MiniMax 国际站 (api.minimax.io)',
    labelEn: 'MiniMax Global (api.minimax.io)',
    name: 'MiniMax 国际站',
    nameEn: 'MiniMax Global',
    protocol: 'minimax',
    baseURL: 'https://api.minimax.io/v1',
    defaultModels: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed', 'image-01'],
  },
  {
    id: 'minimax-cn',
    label: 'MiniMax 中国站 (api.minimax.cn)',
    labelEn: 'MiniMax China (api.minimax.cn)',
    name: 'MiniMax 中国站',
    nameEn: 'MiniMax China',
    protocol: 'minimax',
    baseURL: 'https://api.minimax.cn/v1',
    defaultModels: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed', 'image-01', 'image-01-live'],
  },
  {
    id: 'relay',
    label: 'NewAPI / 通用中转',
    labelEn: 'NewAPI / Custom Relay',
    name: '自定义中转',
    nameEn: 'Custom Relay',
    protocol: 'openai-images',
    baseURL: '',
    defaultModels: [],
  },
]

const VALID_AUTH_MODES: AuthMode[] = [
  'auto',
  'bearer',
  'key',
  'api-key',
  'x-api-key',
  'x-key',
  'x-goog-api-key',
]

const VALID_PROTOCOLS: ProtocolId[] = [
  'auto',
  'openai-images',
  'openrouter',
  'chat-image',
  'responses-image',
  'google-gemini',
  'dashscope',
  'volcengine',
  'xai',
  'recraft',
  'microsoft-mai',
  'minimax',
  'bfl',
  'fal',
  'replicate',
  'together',
  'fireworks',
  'deepinfra',
  'custom-json',
]

export function normalizeTimeoutMs(value: unknown): number {
  const ms = Number(value)
  if (!Number.isFinite(ms)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(ms / 1000) * 1000))
}

function normalizeAuthMode(value: unknown): AuthMode {
  return VALID_AUTH_MODES.includes(value as AuthMode) ? (value as AuthMode) : 'auto'
}

function normalizeEndpointMode(value: unknown): EndpointMode {
  return value === 'base' || value === 'full' ? value : 'auto'
}

function normalizeProtocol(value: unknown): ProtocolId {
  return VALID_PROTOCOLS.includes(value as ProtocolId) ? (value as ProtocolId) : 'auto'
}

export function normalizeProvider(raw: Partial<ProviderConfig>): ProviderConfig {
  const models = Array.isArray(raw.models)
    ? [...new Set(raw.models.map((m) => String(m || '').trim()).filter(Boolean))]
    : []
  return {
    id: raw.id || newId('provider'),
    name: String(raw.name || tr('未命名通道', 'Unnamed Channel')).trim(),
    baseURL: String(raw.baseURL || '').trim(),
    apiKey: String(raw.apiKey || ''),
    protocol: normalizeProtocol(raw.protocol),
    authMode: normalizeAuthMode(raw.authMode),
    endpointMode: normalizeEndpointMode(raw.endpointMode),
    editEndpoint: String(raw.editEndpoint || '').trim(),
    modelsEndpoint: String(raw.modelsEndpoint || '').trim(),
    requestTimeoutMs: normalizeTimeoutMs(raw.requestTimeoutMs),
    extraOptions: String(raw.extraOptions || '').trim(),
    models,
  }
}

export function loadProviders(): ProviderConfig[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(PROVIDERS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(normalizeProvider) : []
  } catch {
    return []
  }
}

export function saveProviders(providers: ProviderConfig[]): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(PROVIDERS_STORAGE_KEY, JSON.stringify(providers))
}

export function upsertProvider(input: Partial<ProviderConfig>): ProviderConfig[] {
  const list = loadProviders()
  const normalized = normalizeProvider(input)
  const idx = list.findIndex((p) => p.id === normalized.id)
  if (idx >= 0) list[idx] = normalized
  else list.push(normalized)
  saveProviders(list)
  return list
}

export function removeProvider(id: string): ProviderConfig[] {
  const list = loadProviders().filter((p) => p.id !== id)
  saveProviders(list)
  return list
}

export function clearAllProviderKeys(): ProviderConfig[] {
  const list = loadProviders().map((p) => ({ ...p, apiKey: '' }))
  saveProviders(list)
  return list
}

export function stripProviderKey(provider: ProviderConfig): ProviderConfig {
  return { ...provider, apiKey: '' }
}

export function loadSelectedTargets(providers: ProviderConfig[]): ModelTarget[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(SELECTED_TARGETS_KEY)
    if (raw !== null) {
      const parsed = JSON.parse(raw) as ModelTarget[]
      if (Array.isArray(parsed)) {
        return parsed.filter((t) =>
          providers.some((p) => p.id === t.providerId && p.models.includes(t.model)),
        )
      }
    }
  } catch {
    // ignore
  }
  const firstWithModel = providers.find((p) => p.models.length > 0)
  return firstWithModel ? [{ providerId: firstWithModel.id, model: firstWithModel.models[0] }] : []
}

export function saveSelectedTargets(targets: ModelTarget[]): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(SELECTED_TARGETS_KEY, JSON.stringify(targets))
}

export function loadModelParamsMap(): Record<string, Partial<GenerationParams>> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(MODEL_PARAMS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function saveModelParamsMap(map: Record<string, Partial<GenerationParams>>): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(MODEL_PARAMS_KEY, JSON.stringify(map))
}

export function loadModelOrder(): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(MODEL_ORDER_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? [...new Set(parsed.map((k) => String(k || '').trim()).filter(Boolean))]
      : []
  } catch {
    return []
  }
}

export function saveModelOrder(order: string[]): void {
  if (typeof localStorage === 'undefined') return
  const deduped = [...new Set(order.map((k) => String(k || '').trim()).filter(Boolean))]
  localStorage.setItem(MODEL_ORDER_KEY, JSON.stringify(deduped))
}

export function loadModelAliases(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(MODEL_ALIASES_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const clean = String(v || '').trim()
      if (k && clean) out[k] = clean
    }
    return out
  } catch {
    return {}
  }
}

export function saveModelAliases(aliases: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(MODEL_ALIASES_KEY, JSON.stringify(aliases))
}

export function loadPreferredModelChannels(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(PREFERRED_MODEL_CHANNELS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const cleanKey = String(k || '').trim()
      const cleanVal = String(v || '').trim()
      if (cleanKey && cleanVal) out[cleanKey] = cleanVal
    }
    return out
  } catch {
    return {}
  }
}

export function savePreferredModelChannels(map: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(PREFERRED_MODEL_CHANNELS_KEY, JSON.stringify(map))
}

export function loadCrossChannelParamSync(): boolean {
  if (typeof localStorage === 'undefined') return true
  try {
    const raw = localStorage.getItem(CROSS_CHANNEL_PARAM_SYNC_KEY)
    if (raw === null) return true
    return raw !== 'false' && raw !== '0'
  } catch {
    return true
  }
}

export function saveCrossChannelParamSync(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(CROSS_CHANNEL_PARAM_SYNC_KEY, enabled ? 'true' : 'false')
}

export function buildModelRankMap(
  modelOrder: string[],
  providers: ProviderConfig[],
): Map<string, number> {
  const rank = new Map<string, number>()
  let idx = 0
  for (const key of modelOrder) {
    if (!rank.has(key)) {
      rank.set(key, idx++)
    }
  }
  for (const p of providers) {
    for (const m of p.models) {
      const key = modelTargetKey({ providerId: p.id, model: m })
      if (!rank.has(key)) {
        rank.set(key, idx++)
      }
    }
  }
  return rank
}

export function sortTargetsByModelOrder(
  targets: ModelTarget[],
  modelOrder: string[],
  providers: ProviderConfig[],
): ModelTarget[] {
  if (targets.length <= 1) return targets
  const rank = buildModelRankMap(modelOrder, providers)
  return targets
    .map((t, i) => ({ t, r: rank.get(modelTargetKey(t)) ?? 100000 + i }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.t)
}
