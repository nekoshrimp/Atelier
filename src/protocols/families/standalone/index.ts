import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { StandaloneParams } from '../../params'
import type { IsolatedModelSpec } from '../../shared'
import { ideogramV3Spec, ideogramV4Spec } from './ideogram'
import {
  baiduErnieImageSpec,
  baiduUnlimitedSvgSpec,
  hunyuanImageSpec,
  klingV4FalSpec,
  mingImageSpec,
  zhipuCogViewSpec,
  zhipuGlmSpec,
} from './domestic'
import {
  kreaSpec,
  leonardoLucidOriginSpec,
  lumaUni1Spec,
  metaMuseSpec,
  quiverArrowSpec,
  riverflowSpec,
  runwayGen4Spec,
} from './creative'
import { briaSpec, clarityUpscaleSpec, prunaImageSpec, sdAndKolorsSpec } from './diffusion'

function summarizeStandaloneParams(_schema: unknown, params: GenerationParams): string[] {
  const parts: string[] = []
  if (params.background === 'transparent') parts.push(tr('透明底', 'Transp'))
  if (params.thinkingLevel && params.thinkingLevel !== 'medium') {
    parts.push(`${tr('思考', 'Think')}:${params.thinkingLevel.toUpperCase()}`)
  }
  if (params.sequentialMode === 'auto') parts.push(tr('组图', 'Story'))
  else if (params.sequentialMode === 'disabled') parts.push(tr('单图', 'Single'))
  if (params.raw === true) parts.push('Raw')
  if (params.style && params.style !== 'AUTO' && params.style !== 'Auto') parts.push(params.style)
  if (params.bflFinetuneId?.trim()) parts.push(`LoRA:${params.bflFinetuneId.trim()}`)
  if (params.bflExpandPadding?.trim()) parts.push(`Pad:${params.bflExpandPadding.trim()}`)
  if (params.klingSkill) parts.push(params.klingSkill)
  if (params.streamOutput === true) parts.push(tr('流式', 'Stream'))
  return parts
}

export const STANDALONE_MODEL_SPECS: IsolatedModelSpec<StandaloneParams>[] = [
  ideogramV4Spec,
  ideogramV3Spec,
  zhipuGlmSpec,
  zhipuCogViewSpec,
  hunyuanImageSpec,
  riverflowSpec,
  kreaSpec,
  metaMuseSpec,
  briaSpec,
  prunaImageSpec,
  mingImageSpec,
  clarityUpscaleSpec,
  klingV4FalSpec,
  lumaUni1Spec,
  baiduErnieImageSpec,
  baiduUnlimitedSvgSpec,
  quiverArrowSpec,
  leonardoLucidOriginSpec,
  runwayGen4Spec,
  sdAndKolorsSpec,
].map((spec) => ({
  ...spec,
  priority: spec.priority ?? (spec.id === 'diffusion:sd-kolors' ? 20 : 50),
  summarize: spec.summarize ?? summarizeStandaloneParams,
}))
