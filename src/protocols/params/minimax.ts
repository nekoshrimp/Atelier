/**
 * MiniMax 原生（H3 主力 + Legacy image-01*）及多渠道托管专属扁平参数片段（对应 14-minimax.md）。
 * 所有字段均平铺在顶层 GenerationParams 中，保持单层 JSON 零嵌套存储。
 */
export interface MiniMaxParams {
  ratio?: string
  /** H3 原生 `area`（1K / 2K / 4K，默认 4K 享整单 5 折）或 OpenRouter `resolution` */
  resolution?: string
  /** H3 原生自定义 `size: "WIDTHxHEIGHT"`（与 aspect_ratio / area 严格互斥），或 Legacy `image-01` 的 `width`/`height` */
  size?: string
  n?: number
  /** H3 原生 `output_format`：jpeg（默认）/ png / webp */
  outputFormat?: string
  /** H3 原生 `output_compression`（0–100，默认 95；仅 jpeg/webp 生效，png 时云端自动忽略） */
  outputCompression?: number | null
  /** H3 原生 `response_format`（url / b64_json）或 Legacy `image-01*`（url / base64） */
  responseFormat?: string
  /**
   * 提示词增强开关：
   * - H3 原生文生图 / OpenRouter：`false` -> `disable_prompt_enhanced: true`（H3 编辑强制开启无此字段）
   * - fal.ai H3 文生图：`enable_prompt_expansion`
   * - Legacy `image-01*`：`prompt_optimizer`（默认 false）
   */
  promptExtend?: boolean | null
  /** H3 原生 SSE 流式逐张推送（`stream: true`，仅支持搭配 `response_format: "url"`） */
  streamOutput?: boolean | null
  /** 仅中国站（`api.minimax.cn` / `api.minimaxi.com`）文档化支持：`aigc_watermark`（默认 false） */
  watermark?: boolean | null
  /** 仅 Legacy `image-01*` 及本地 SGLang/vLLM-Omni 支持（H3 云端 API 明确不支持 seed） */
  seed?: number | null
  /** 仅中国站 Legacy `image-01-live` 支持：`style.style_type`（漫画 / 元气 / 中世纪 / 水彩） */
  style?: string
  /** 仅中国站 Legacy `image-01-live` 支持：`style.style_weight`（范围 `(0, 1]`，默认 0.8） */
  styleWeight?: number | null
  extraOptions?: string
}
