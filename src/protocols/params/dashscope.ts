/**
 * 阿里云百炼 DashScope（Qwen-Image / Z-Image / Wan 2.7 & 2.6 / Wanx / Qwen-MT-Image / 托管 Kling & Vidu）的扁平参数片段。
 */
export interface DashScopeParams {
  ratio?: string
  resolution?: string
  size?: string
  n?: number
  outputFormat?: string
  watermark?: boolean | null
  promptExtend?: boolean | null
  /** 阿里百炼 Qwen-Image 3.0 / 2.1 提示词改写模式（direct/agent）与深度思考开关 */
  promptExtendMode?: string
  enableThinking?: boolean | null
  thinkingMode?: boolean | null
  sequentialMode?: string
  maxImages?: number | null
  /** 阿里万相 Wan 2.6 图文混排模式（enable_interleave） */
  enableInterleave?: boolean | null
  /** 阿里万相 Wan 2.7 框选局部交互编辑坐标 JSON（[[[x1,y1,x2,y2]]]） */
  bboxList?: string
  /** 阿里百炼双模接口异步切换（image-generation/generation 或 qwen-mt-image-2.0 异步模式） */
  dashscopeAsync?: boolean | null
  /** 阿里万相 wanx2.1-imageedit 功能枚举与专属参数 */
  wanxEditFunction?: string
  upscaleFactor?: number | null
  isSketch?: boolean | null
  expandScale?: string
  /** 阿里万相 wanx-v1 垫图参考模式（repaint / refonly） */
  refMode?: string
  /** 千问图像翻译 qwen-mt-image-2.0 源/目标语种、公网图地址与主体跳过开关 */
  mtSourceLang?: string
  mtTargetLang?: string
  mtImageUrl?: string
  mtImageSegment?: boolean | null
  /** 百炼托管可灵长图 kling-v4-long-image-generation 技能与长度 */
  klingSkill?: string
  klingLength?: string
  paletteColors?: string
  style?: string
  strength?: number | null
  seed?: number | null
  negativePrompt?: string
  responseFormat?: string
  extraOptions?: string
}
