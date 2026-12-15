import type { BflParams } from './bfl'
import type { DashScopeParams } from './dashscope'
import type { GeminiParams } from './gemini'
import type { MicrosoftMaiParams } from './microsoft'
import type { MiniMaxParams } from './minimax'
import type { OpenAiParams } from './openai'
import type { RecraftParams } from './recraft'
import type { SeedreamParams } from './seedream'
import type { StandaloneParams } from './standalone'
import type { XaiParams } from './xai'

export type {
  BflParams,
  DashScopeParams,
  GeminiParams,
  MicrosoftMaiParams,
  MiniMaxParams,
  OpenAiParams,
  RecraftParams,
  SeedreamParams,
  StandaloneParams,
  XaiParams,
}

/**
 * 全局扁平参数字段池（无伪公共层）：
 * - 每个独立 `IsolatedModelSpec<TSpecParams>` 仅声明并产出自身真正支持的精简扁平 `defaults`；
 * - UI 控件与本地持久化层通过该扁平交集池强类型读写，运行时保持 100% 单层扁平 JSON 零嵌套。
 */
export type GenerationParamsPool = OpenAiParams &
  GeminiParams &
  DashScopeParams &
  SeedreamParams &
  XaiParams &
  BflParams &
  RecraftParams &
  MicrosoftMaiParams &
  MiniMaxParams &
  StandaloneParams
