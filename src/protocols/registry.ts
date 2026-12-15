import type { GenerationParams, ProtocolId, ProviderConfig } from '@/types/studio'
import { tr } from '@/lib/i18n'
import {
  isAzureOpenAIUrl,
  isGoogleOpenAiCompatUrl,
  isMicrosoftFoundryUrl,
  isMiniMaxUrl,
  isOpenAIUrl,
  resolveProtocol,
} from './endpoints'
import { BFL_MODEL_SPECS } from './families/bfl'
import { DASHSCOPE_MODEL_SPECS } from './families/dashscope'
import { GEMINI_MODEL_SPECS } from './families/gemini'
import { MICROSOFT_MAI_MODEL_SPECS } from './families/microsoft'
import { MINIMAX_MODEL_SPECS } from './families/minimax'
import { OPENAI_MODEL_SPECS } from './families/openai'
import { RECRAFT_MODEL_SPECS } from './families/recraft'
import { SEEDREAM_MODEL_SPECS } from './families/seedream'
import { STANDALONE_MODEL_SPECS } from './families/standalone'
import { XAI_MODEL_SPECS } from './families/xai'
import {
  applyTransparentFormatMutex,
  type IsolatedModelSpec,
  type ModelLookupContext,
  type ModelParamSchema,
} from './shared'
import type { AdapterResult, GenerateContext } from './types'

/**
 * 全站「一模型一独立协议」总注册表（按显式 `priority` 降序稳定排序，防止泛化正则误截胡具体变体）。
 * 每个具体模型代系拥有各自独立的匹配器、精简扁平 Schema、互斥收敛 `sanitizePatch`、底栏摘要 `summarize` 与原生执行器。
 */
export const ISOLATED_MODEL_REGISTRY: IsolatedModelSpec[] = [
  ...OPENAI_MODEL_SPECS,
  ...GEMINI_MODEL_SPECS,
  ...SEEDREAM_MODEL_SPECS,
  ...DASHSCOPE_MODEL_SPECS,
  ...BFL_MODEL_SPECS,
  ...XAI_MODEL_SPECS,
  ...RECRAFT_MODEL_SPECS,
  ...MICROSOFT_MAI_MODEL_SPECS,
  ...MINIMAX_MODEL_SPECS,
  ...STANDALONE_MODEL_SPECS,
].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))

const SPEC_BY_ID = new Map<string, IsolatedModelSpec>(
  ISOLATED_MODEL_REGISTRY.map((spec) => [spec.id, spec]),
)

function buildLookupContext(
  provider: Pick<ProviderConfig, 'protocol' | 'baseURL'> | null | undefined,
  model: string,
): ModelLookupContext {
  const protocol: ProtocolId = provider ? resolveProtocol(provider) : 'openai-images'
  const lower = model.trim().toLowerCase()
  const segments = lower.split('/').filter(Boolean)
  const slug = segments.length > 1 ? segments.slice(1).join('/') : lower
  const leaf = segments[segments.length - 1] || lower
  return { protocol, provider, model, lower, slug, segments, leaf }
}

export function findIsolatedModelSpec(
  provider: Pick<ProviderConfig, 'protocol' | 'baseURL'> | null | undefined,
  model: string,
): { spec: IsolatedModelSpec | null; lookup: ModelLookupContext } {
  const lookup = buildLookupContext(provider, model)
  const spec = ISOLATED_MODEL_REGISTRY.find((item) => item.matches(lookup)) || null
  return { spec, lookup }
}

export function getModelParamSchema(
  provider: Pick<ProviderConfig, 'protocol' | 'baseURL'> | null | undefined,
  model: string,
): ModelParamSchema {
  const { spec, lookup } = findIsolatedModelSpec(provider, model)
  if (spec) {
    return spec.buildSchema(lookup)
  }

  return {
    specId: 'unadapted:raw-json',
    adapted: false,
    familyLabel: tr('暂未特调适配', 'Unadapted (Raw JSON)'),
    sizeMode: 'none',
    ratios: [],
    resolutions: [],
    fixedSizes: [],
    qualities: [],
    formats: [],
    maxCount: 1,
    supportsImage26Extras: false,
    controls: [],
    defaults: { extraOptions: '' },
  }
}

export function sanitizeModelParamsPatch(
  schema: ModelParamSchema,
  current: GenerationParams,
  patch: Partial<GenerationParams>,
): Partial<GenerationParams> {
  const spec = schema.specId ? SPEC_BY_ID.get(schema.specId) : undefined
  if (spec?.sanitizePatch) {
    return spec.sanitizePatch(schema, current, patch)
  }
  const out: Partial<GenerationParams> = { ...patch }
  applyTransparentFormatMutex(current, patch, out)
  return out
}

export function summarizeModelParams(
  schema: ModelParamSchema,
  params: GenerationParams,
): string {
  if (!schema.adapted) {
    return params.extraOptions?.trim()
      ? tr('未适配 · 自定义 JSON', 'Unadapted · JSON')
      : tr('未适配', 'Unadapted')
  }
  const parts: string[] = []
  if (params.outputFormat === 'gif' && schema.supportsImage26Extras) {
    parts.push('GIF')
  } else if (params.outputFormat === 'svg') {
    parts.push('SVG')
  } else if (params.size) {
    parts.push(params.size)
  } else {
    if (schema.sizeMode === 'ratio-res' || schema.sizeMode === 'ratio-only') {
      parts.push(params.ratio === 'auto' || !params.ratio ? 'Auto' : params.ratio)
    }
    if ((schema.sizeMode === 'ratio-res' || schema.sizeMode === 'res-only') && params.resolution) {
      parts.push(
        params.resolution === 'match_input' || params.resolution === 'match_first_image'
          ? tr('原图尺寸', 'Match')
          : params.resolution.toUpperCase(),
      )
    }
  }
  if (params.quality && params.quality !== 'auto') {
    parts.push(params.quality.toUpperCase())
  }
  const spec = schema.specId ? SPEC_BY_ID.get(schema.specId) : undefined
  if (spec?.summarize) {
    parts.push(...spec.summarize(schema, params))
  }
  if (schema.maxCount > 1 && (params.n || 1) > 1) {
    parts.push(`×${params.n}`)
  }
  if (params.extraOptions?.trim()) {
    parts.push('+JSON')
  }
  return parts.join(' · ') || tr('默认', 'Default')
}

export async function dispatchProtocolGenerate(ctx: GenerateContext): Promise<AdapterResult> {
  const { spec, lookup } = findIsolatedModelSpec(ctx.provider, ctx.model)
  const { protocol } = lookup

  // 1) 优先命中该模型自身绑定的原生独立协议执行器（一模型一独立协议）
  if (spec?.executeNative && spec.nativeProtocols?.includes(protocol)) {
    return spec.executeNative(ctx)
  }

  // 2) 聚合/多模型承载网关按需动态 import() 执行，透传已解析的 spec.id 避免二次正则漂移
  const specId = spec?.id ?? null
  switch (protocol) {
    case 'openrouter':
      return (await import('./channels/openrouter')).executeOpenRouter(ctx, specId)
    case 'chat-image':
      return (await import('./channels/chat')).executeChatImage(ctx)
    case 'responses-image':
      return (await import('./families/openai/responses')).executeResponsesImage(ctx)
    case 'fal':
      return (await import('./channels/fal')).executeFal(ctx, specId)
    case 'replicate':
      return (await import('./channels/replicate')).executeReplicate(ctx, specId)
    case 'deepinfra':
      return (await import('./channels/deepinfra')).executeDeepInfra(ctx, specId)
    case 'together':
      return (await import('./channels/together')).executeTogether(ctx, specId)
    case 'fireworks':
      return (await import('./channels/fireworks')).executeFireworks(ctx)
    case 'custom-json':
      return (await import('./channels/customJson')).executeCustomImagesJson(ctx)
    // 3) 若用户在官方协议下填写了自定义私有微调/未收录模型名，按该厂商最小干净兜底协议按需加载执行，绝不跨厂商串协议
    case 'xai':
      return (await import('./families/xai/executor')).executeIsolatedXaiGrok(ctx, {
        allowEdits: true,
        allowResolution: true,
        allow15k: true,
        allowQuality: true,
        maxRefs: 5,
      })
    case 'volcengine':
      // 07 §7.1.2：兼容用户自定义推理接入点 ID（ep-2026xxxx-xxxxx）或新发布别名
      return (await import('./families/seedream/executor')).executeIsolatedSeedream(ctx, {
        sizingMode: 'dynamic',
        sizeFamily: 'v5-gen',
        allowRefImages: true,
        maxRefs: 14,
        allowOutputFormat: true,
        backgroundMode: 'full',
        allowOptimizePrompt: 'standard-and-fast',
        allowWebSearchTool: false,
        allowSequential: true,
        allowLayerDecomposition: false,
        allowSafetyIdentifier: true,
        allowStream: true,
        allowSeed: false,
        allowGuidanceScale: false,
      })
    case 'dashscope':
      return (await import('./families/dashscope/common')).executeIsolatedDashScope(ctx, {
        requireRefImages: false,
        allowRefImages: true,
        maxRefs: 4,
        allowPromptExtend: true,
        allowThinkingMode: false,
        allowSequential: false,
        allowNegativePrompt: true,
      })
    case 'bfl':
      return (await import('./families/bfl/executor')).executeIsolatedBfl(ctx, {
        sizing: 'aspect-ratio',
        refSchema: 'numbered-inputs',
        maxRefs: 4,
        maxSafetyTolerance: 5,
        allowOutputFormat: true,
        allowSeed: true,
        allowRaw: false,
        allowUpsampling: false,
        allowSteps: false,
        allowGuidance: false,
      })
    case 'recraft':
      return (await import('./families/recraft/executor')).executeIsolatedRecraft(ctx, {
        isV4: !/recraft[-_.]?v?[23]/i.test(ctx.model),
      })
    case 'microsoft-mai':
      return (await import('./families/microsoft/executor')).executeIsolatedMicrosoftMai(ctx)
    case 'minimax':
      return (await import('./families/minimax/executor')).executeIsolatedMiniMaxDispatch(ctx)
    case 'google-gemini': {
      const fallbackGemini =
        GEMINI_MODEL_SPECS.find((s) => s.id === 'google:gemini-2.5-flash-image') ||
        GEMINI_MODEL_SPECS[GEMINI_MODEL_SPECS.length - 1]
      return fallbackGemini.executeNative!(ctx)
    }
    case 'openai-images':
    default: {
      // 01 §1.6.2：NewAPI / OneAPI 兼容网关下的百炼 qwen-image / qwen-image-edit 走混合桥接 JSON 契约
      const baseUrl = ctx.provider.baseURL || ''
      // 13 §13.1：Microsoft Foundry (*.services.ai.azure.com) 同时承载 Azure OpenAI 与 MAI 两套接口；
      // 若用户保持 protocol: 'auto'（或 openai-images）且只粘了根域名 /api/projects/...，遇到 MAI 模型时自动分流至原生 /mai/v1 执行器，同时不干扰同域名下的 Azure OpenAI 模型
      if (isMicrosoftFoundryUrl(baseUrl) && specId?.startsWith('microsoft:')) {
        return (await import('./families/microsoft/executor')).executeIsolatedMicrosoftMai({
          ...ctx,
          provider: { ...ctx.provider, protocol: 'microsoft-mai' },
        })
      }
      // 14 §14.1：若用户显式用 OpenAI 兼容协议直连 MiniMax 官方域名（api.minimax.io / api.minimax.cn / api.minimaxi.com），仍走 MiniMax 原生协议执行器防参数误发
      if (isMiniMaxUrl(baseUrl) && specId?.startsWith('minimax:')) {
        return (await import('./families/minimax/executor')).executeIsolatedMiniMaxDispatch({
          ...ctx,
          provider: { ...ctx.provider, protocol: 'minimax' },
        })
      }
      const isThirdPartyOpenAiRelay =
        !isOpenAIUrl(baseUrl) && !isAzureOpenAIUrl(baseUrl) && !isGoogleOpenAiCompatUrl(baseUrl)
      if (
        isThirdPartyOpenAiRelay &&
        (specId === 'dashscope:qwen-image' || specId === 'dashscope:qwen-image-edit')
      ) {
        return (await import('./families/openai/images')).executeNewApiQwenImage(ctx)
      }
      // 未收录的 OpenAI 兼容模型（如第三方中转站自定义 LoRA）：若无参考图发干净 JSON，有参考图走标准 multipart edits
      if (ctx.refImages.length === 0) {
        return (await import('./channels/customJson')).executeCustomImagesJson(ctx)
      }
      const fallbackOpenAi =
        OPENAI_MODEL_SPECS.find((s) => s.id === 'openai:gpt-image-1.x') || OPENAI_MODEL_SPECS[4]
      return fallbackOpenAi.executeNative!(ctx)
    }
  }
}
