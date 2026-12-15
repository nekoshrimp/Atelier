import { tr } from '@/lib/i18n'
import type { GenerationParams } from '@/types/studio'
import type { BflParams } from '../../params'
import type { IsolatedModelSpec } from '../../shared'
import {
  flux31Spec,
  flux3KleinSpec,
  flux3Spec,
  fluxToolsDeblurSpec,
  fluxToolsEraseSpec,
  fluxToolsOutpaintingSpec,
  fluxToolsVtoSpec,
} from './specsFlux3'
import {
  flux11UltraFinetunedSpec,
  flux11UltraSpec,
  flux1DevSchnellSpec,
  flux1ExpandSpec,
  flux1FillSpec,
  flux2DevSpec,
  flux2FlexSpec,
  flux2KleinFinetunedSpec,
  flux2KleinSpec,
  flux2ProMaxSpec,
  fluxKontextSpec,
  fluxProStandardSpec,
} from './specsFlux2And1'

export {
  extractBflMetadataSummary,
  formatFlux3InlineBboxPrompt,
  parseBflSampleExpiry,
  type BflMetadataSummary,
  type Flux3InlineBoundingBox,
} from './helpers'

function summarizeBflParams(_schema: unknown, params: GenerationParams): string[] {
  const parts: string[] = []
  if (params.bflMode) {
    parts.push(
      params.bflMode === 'fast' ? 'Fast' : params.bflMode === 'high' ? 'High' : 'Quality',
    )
  }
  if (params.bflGrounding && params.bflGrounding !== 'off') {
    parts.push(`Ground:${params.bflGrounding}`)
  }
  if (params.bflFinetuneId?.trim()) {
    parts.push(`LoRA:${params.bflFinetuneId.trim()}`)
  }
  if (params.bflDilatePixels != null) {
    parts.push(`Dilate:${params.bflDilatePixels}`)
  }
  if (params.bflAutoCrop === true) {
    parts.push(tr('自动裁剪', 'AutoCrop'))
  }
  if (params.bflExpandPadding?.trim()) {
    parts.push(`Pad:${params.bflExpandPadding.trim()}`)
  }
  if (params.raw === true) {
    parts.push('Raw')
  }
  return parts
}

const BFL_SPEC_PRIORITIES: Record<string, number> = {
  'bfl:flux-3.1-image': 95,
  'bfl:flux-3-image-klein': 92,
  'bfl:flux-3-image': 90,
  'bfl:flux-tools-outpainting': 95,
  'bfl:flux-tools-erase': 95,
  'bfl:flux-tools-deblur': 95,
  'bfl:flux-tools-vto': 95,
  'bfl:flux-2-klein-finetuned': 88,
  'bfl:flux-2-klein': 85,
  'bfl:flux-2-dev': 85,
  'bfl:flux-2-flex': 85,
  'bfl:flux-2-pro-max': 80,
  'bfl:flux-kontext': 85,
  'bfl:flux-1.1-ultra-finetuned': 88,
  'bfl:flux-1.1-ultra': 85,
  'bfl:flux-1-fill': 85,
  'bfl:flux-1-expand': 85,
  'bfl:flux-1-dev-schnell': 30,
  'bfl:flux-pro': 20,
}

export const BFL_MODEL_SPECS: IsolatedModelSpec<BflParams>[] = [
  flux31Spec,
  flux3KleinSpec,
  flux3Spec,
  fluxToolsOutpaintingSpec,
  fluxToolsEraseSpec,
  fluxToolsDeblurSpec,
  fluxToolsVtoSpec,
  flux2KleinFinetunedSpec,
  flux2KleinSpec,
  flux2DevSpec,
  flux2FlexSpec,
  flux2ProMaxSpec,
  fluxKontextSpec,
  flux11UltraFinetunedSpec,
  flux11UltraSpec,
  flux1FillSpec,
  flux1ExpandSpec,
  flux1DevSchnellSpec,
  fluxProStandardSpec,
].map((spec) => ({
  ...spec,
  priority: spec.priority ?? BFL_SPEC_PRIORITIES[spec.id] ?? 50,
  summarize: spec.summarize ?? summarizeBflParams,
}))
