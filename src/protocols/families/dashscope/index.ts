import type { IsolatedModelSpec } from '../../shared'
import {
  dashscopeKlingImageSpec,
  dashscopeKlingLongSpec,
  dashscopeViduI25Spec,
  dashscopeViduQ31FastSpec,
  dashscopeViduWhitelistSpec,
} from './specsHosted'
import { qwenImageEditSpec, qwenImageSpec, qwenMtImageSpec, zImageTurboSpec } from './specsQwen'
import {
  wan26ImageSpec,
  wan26T2iSpec,
  wan27Spec,
  wanx21ImageEditSpec,
  wanxLegacyAsyncSpec,
  wanxV1Spec,
} from './specsWan'

export {
  extractDashScopeMetadataSummary,
  parseDashScopeBboxList,
  parseDashScopeColorPalette,
  type DashScopeColorPaletteEntry,
  type DashScopeMetadataSummary,
} from './helpers'

export const DASHSCOPE_MODEL_SPECS: IsolatedModelSpec[] = [
  zImageTurboSpec,
  qwenMtImageSpec,
  qwenImageEditSpec,
  qwenImageSpec,
  wan27Spec,
  wan26T2iSpec,
  wan26ImageSpec,
  wanx21ImageEditSpec,
  wanxV1Spec,
  wanxLegacyAsyncSpec,
  dashscopeKlingLongSpec,
  dashscopeKlingImageSpec,
  dashscopeViduI25Spec,
  dashscopeViduQ31FastSpec,
  dashscopeViduWhitelistSpec,
]
