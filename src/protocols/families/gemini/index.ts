import type { IsolatedModelSpec } from '../../shared'
import {
  imagen3CapabilitySpec,
  imagen3Spec,
  imagen4Spec,
  imagen4UpscaleSpec,
  imagenProductRecontextSpec,
  virtualTryOnSpec,
} from './specsImagen'
import {
  gemini25FlashImageSpec,
  gemini31FlashImageSpec,
  gemini31FlashLiteSpec,
  gemini3ProImageSpec,
  nanoBanana21Spec,
  nanoBanana3Spec,
} from './specsGemini'

export {
  extractGeminiMetadataSummary,
  isOfficialNanoBananaTask,
  resolveGeminiEffectivePrompt,
  resolveGeminiTimeoutMs,
  validateNanoBanana3Constraints,
  type GeminiMetadataSummary,
} from './helpers'

export const GEMINI_MODEL_SPECS: IsolatedModelSpec[] = [
  imagen4UpscaleSpec,
  imagen3CapabilitySpec,
  imagenProductRecontextSpec,
  virtualTryOnSpec,
  imagen4Spec,
  imagen3Spec,
  nanoBanana3Spec,
  nanoBanana21Spec,
  gemini31FlashLiteSpec,
  gemini31FlashImageSpec,
  gemini25FlashImageSpec,
  gemini3ProImageSpec,
]
