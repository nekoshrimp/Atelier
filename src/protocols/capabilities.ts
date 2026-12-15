import type { ProviderConfig } from '@/types/studio'
import { isOpenRouterUrl, resolveModelsEndpoint, resolveProtocol } from './endpoints'
import { GIF_MAX_DURATION_MS, GIF_MAX_FRAMES, isGptImage26 } from './gptImage'

export interface ParamDescriptor {
  type?: 'enum' | 'range' | 'boolean' | 'integer' | 'unknown'
  values?: string[]
  min?: number
  max?: number
}

export interface OpenRouterEndpointSpec {
  provider_slug?: string
  provider_tag?: string | null
  provider_name?: string
  input_image_role?: 'edit' | 'reference'
  supported_parameters: Record<string, ParamDescriptor>
  allowed_passthrough_parameters?: string[]
  image_passthrough_parameters?: string[]
}

export interface OpenRouterCapabilities {
  model: string
  endpoints: OpenRouterEndpointSpec[]
  markup: boolean
  trial?: boolean
}

const cache = new Map<string, { value: OpenRouterCapabilities; expires: number }>()
const TTL = 5 * 60 * 1000

export function clearCapabilitiesCache(): void {
  cache.clear()
}

function collectEndpointPassthrough(ep: OpenRouterEndpointSpec): string[] {
  return [
    ...new Set([
      ...(Array.isArray(ep.allowed_passthrough_parameters) ? ep.allowed_passthrough_parameters : []),
      ...(Array.isArray(ep.image_passthrough_parameters) ? ep.image_passthrough_parameters : []),
    ]),
  ]
}

function supportsMarkup(ep: OpenRouterEndpointSpec): boolean {
  const maxRefs = ep.supported_parameters.input_references?.max ?? 0
  const passthrough = collectEndpointPassthrough(ep)
  return (
    maxRefs > 0 &&
    (ep.supported_parameters.markup?.type === 'boolean' || passthrough.includes('markup'))
  )
}

function normalizeEndpointSpec(
  ep: OpenRouterEndpointSpec,
  isGpt26: boolean,
): OpenRouterEndpointSpec {
  // 统一兼容 OpenRouter 官方 `allowed_passthrough_parameters` 与旧字段 `image_passthrough_parameters`，覆盖所有模型家族
  const passthrough = new Set(collectEndpointPassthrough(ep))
  if (!isGpt26 || !ep.provider_slug) {
    return {
      ...ep,
      image_passthrough_parameters: [...passthrough],
    }
  }

  const fields = { ...ep.supported_parameters }
  const existingFormats = fields.output_format?.values || ['png']
  fields.output_format = {
    type: 'enum',
    values: [...new Set([...existingFormats, 'gif'])],
  }

  const addIfPassthrough = (field: string, desc: ParamDescriptor) => {
    if (!fields[field] && passthrough.has(field)) {
      fields[field] = desc
    }
  }
  addIfPassthrough('complexity', { type: 'enum', values: ['low', 'medium', 'high'] })
  addIfPassthrough('frame_count', { type: 'range', min: 2, max: GIF_MAX_FRAMES })
  addIfPassthrough('frame_duration_ms', { type: 'range', min: 20, max: GIF_MAX_DURATION_MS })

  if (ep.provider_slug === 'openai') {
    fields.frame_count ??= { type: 'range', min: 2, max: GIF_MAX_FRAMES }
    fields.frame_duration_ms ??= { type: 'range', min: 20, max: GIF_MAX_DURATION_MS }
    if ((fields.input_references?.max ?? 0) > 0) {
      fields.markup ??= { type: 'boolean' }
    }
  } else if ((fields.input_references?.max ?? 0) > 0) {
    passthrough.add('markup')
  }

  return {
    ...ep,
    supported_parameters: fields,
    image_passthrough_parameters: [...passthrough],
  }
}

export async function fetchOpenRouterCapabilities(
  provider: ProviderConfig,
  model: string,
): Promise<OpenRouterCapabilities | null> {
  if (resolveProtocol(provider) !== 'openrouter' || !model) return null
  const listUrl = resolveModelsEndpoint(provider)
  if (!/\/images\/models$/.test(listUrl)) return null
  const encodedModel = model.split('/').map(encodeURIComponent).join('/')
  const url = `${listUrl}/${encodedModel}/endpoints`

  const saved = cache.get(url)
  if (saved && saved.expires > Date.now()) {
    return saved.value
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10000)
  try {
    const headers: Record<string, string> =
      !isOpenRouterUrl(url) && provider.apiKey
        ? { Authorization: `Bearer ${provider.apiKey}` }
        : {}
    const resp = await fetch(url, { method: 'GET', headers, signal: ctrl.signal })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const raw = (await resp.json()) as {
      endpoints?: OpenRouterEndpointSpec[]
      data?: { endpoints?: OpenRouterEndpointSpec[] }
    }
    const rawEndpoints = Array.isArray(raw.endpoints)
      ? raw.endpoints
      : Array.isArray(raw.data?.endpoints)
        ? raw.data.endpoints
        : []
    const gpt26 = isGptImage26(model)
    const endpoints = rawEndpoints
      .filter((ep) => ep?.supported_parameters && typeof ep.supported_parameters === 'object')
      .map((ep) => normalizeEndpointSpec(ep, gpt26))
    if (!endpoints.length) return null

    const caps: OpenRouterCapabilities = {
      model,
      endpoints,
      markup: gpt26 && endpoints.some(supportsMarkup),
      ...(gpt26 ? { trial: true } : {}),
    }
    cache.set(url, { value: caps, expires: Date.now() + TTL })
    return caps
  } catch {
    // 无论中转站还是 OpenRouter 官方探测接口临时超时/404，统一优雅回退到标准直发请求，绝不阻断生图
    return null
  } finally {
    clearTimeout(timer)
  }
}
