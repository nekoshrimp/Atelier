> [← 返回总目录](./README.md) · 上一章：[3. Chat Completions 对话出图](./03-chat-completions.md) · 下一章：[5. Google Gemini / Imagen 原生](./05-google-gemini-imagen.md)

# 4. Responses 图片工具

## 本章目录

- [4.1 协议概览](#41-协议概览)
- [4.2 双层模型支持总表（主控模型 × 生图工具模型）](#42-双层模型支持总表主控模型--生图工具模型)
- [4.3 接口与全量参数表（顶层参数 & `image_generation` 工具对象）](#43-接口与全量参数表顶层参数--image_generation-工具对象)
- [4.4 多轮编辑、参考图输入与无状态重放机制](#44-多轮编辑参考图输入与无状态重放机制)
- [4.5 响应对象、三层用量核算、SSE 流式与异步后台规范](#45-响应对象三层用量核算sse-流式与异步后台规范)
- [4.6 NewAPI 兼容网关与开源社区生态适配指南](#46-newapi-兼容网关与开源社区生态适配指南)
- [4.7 官方文档与社区实证参考链接](#47-官方文档与社区实证参考链接)

---

## 4.1 协议概览

| 维度 | 官方规格（核定基准：`2026-12-15`） |
| :--- | :--- |
| **核心端点** | • **创建响应**：`POST https://api.openai.com/v1/responses`<br>• **生命周期管理**：`GET /v1/responses/{response_id}`（状态轮询；若创建时同时开启了 `background: true` 与 `stream: true`，支持加 `?stream=true&starting_after=<sequence_number>` 断点续传 SSE 流——注：官方 API Reference 页面因 SDK 方法拆分将该查询参数误渲染为 `stream: optional false`，真实 Wire 协议完整支持 `stream=true`）、`POST /v1/responses/{response_id}/cancel`（幂等取消后台响应）、`DELETE /v1/responses/{response_id}`（删除持久化响应）、`GET /v1/responses/{response_id}/input_items`（分页查询输入项）<br>• **上下文压缩与预估**：`POST /v1/responses/compact`（无状态上下文压缩）、`POST /v1/responses/input_tokens`（输入 Token 预估）<br>• **持久长连接与离线批处理**：WebSocket `wss://api.openai.com/v1/responses`（天然流式，**禁传 `stream` 且不支持 `background` / `background_options`**）；异步批处理 `POST /v1/batches`（`endpoint: "/v1/responses"`，享 50% 批处理折扣） |
| **区域数据驻留 (Data Residency)** | 区域端点 `https://{region}.api.openai.com/v1`（`2026-03-05` 及之后发布模型加收 **+10%** 区域驻留溢价；跨区不匹配返回 `error.code: "data_residency_mismatch"`）：**`au`、`in`、`jp` 等区域端点不支持 Responses 内置托管工具（Hosted Tools，含 `image_generation`）的区内执行**；生图工具模型中 **`gpt-image-2.6-sunburst/flare` 仅支持美国区 `us`（不支持 `eu`）**，`gpt-image-2.5-*`（及 `gpt-image-2`）支持 `us` 与 `eu` 双区 |
| **鉴权方式** | `Authorization: Bearer <OPENAI_API_KEY>`（可选 `OpenAI-Organization`、`OpenAI-Project`） |
| **Content-Type** | `application/json` |
| **内置工具声明** | `tools: [{ "type": "image_generation", ... }]` |
| **同步 / 流式 / 异步后台机制** | • **同步模式（默认）**：返回 JSON `Response` 对象（原生 HTTP JSON **包含 `store: boolean`** 与可选 **`tool_usage.image_gen`**，**不包含**仅限各语言 SDK 客户端注入的顶层 `output_text` 属性）<br>• **流式模式（`stream: true`）**：以 SSE (`text/event-stream`) 推送全生命周期语义事件，配合工具内 `partial_images`（`0`–`3`，默认 `0`）实现渐进预览渲染<br>• **异步后台模式（`background: true`）**：**完全兼容 `store: false` 与 ZDR（零数据保留）组织**（服务端在 `soonest`、`2h`、`8h` 全窗口下静态加密**临时存储**响应数据以供执行与短期取回），支持 `background_options.completion_window`（`"2h"` 享 7 折 / `"8h"` 享 6 折）、`GET` 轮询、SSE 断点续流与 **Standard Webhooks** 终态回调（详见 `4.5.4`） |
| **核心优势与标准费率（对比 Images API）** | 由顶层主控对话/推理模型自动理解多轮上下文、自动扩写优化提示词（写入 `revised_prompt`）、按需决定新画或改图，原生支持 `previous_response_id` / `item_reference` 多轮迭代、Files API `file_id` 引用以及与 Web Search、Code Interpreter 等内置工具协同编排。<br>**生图工具标准费率（`gpt-image-2.6-*` 与 `2.5-*` 单价一致）**：文本输入 **`$5.00/1M`**（缓存命中 **`$1.25/1M`**）、图像输入 **`$8.00/1M`**（缓存命中 **`$2.00/1M`**）、图像输出 **`$30.00/1M`**（每张 `partial_images` 预览图额外 **`+100`** image output tokens；调整 `complexity` 无附加费）。**仅 Responses API `image_generation` 工具享受缓存输入折扣**（直连 `/v1/images/*` 不适用），整轮账单 = 外层主控模型 `usage` + 生图工具 `tool_usage.image_gen`（+ SVG 模式下的 `output[].svg_usage`） |

---

## 4.2 双层模型支持总表（主控模型 × 生图工具模型）

Responses API 采取**双层模型指定架构**：请求顶层 `model` 指定负责理解对话上下文、改写提示词与编排工具调用的**主控模型（Mainline Model）**，工具对象内 `tools[].model` 指定实际执行渲染的**生图模型**。

### 4.2.1 顶层主控模型（Request `model`）

根据 OpenAI 官方《Responses Image Generation Tool Guide》公布的 **21 个非弃用主控模型清单**与《Deprecations》停服时间表（截至 `2026-12-15`；注：《Image Generation Guide》末尾遗留的“`gpt-5` 及更新模型均支持”旧表述已随初代 `gpt-5` 下线而失效，切勿采信）：

| 模型系列 | 官方支持模型 ID / 生命周期状态（2026-12-15） | 说明与迁移约束 |
| :--- | :--- | :--- |
| **GPT-6 系列（现役主推，9 个）** | `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-astra`, `gpt-6-cyber`, `gpt-6-luna`, `gpt-6-sol` | 最新旗舰对话与推理主控系列；其中 `gpt-6.3-astra`、`gpt-6.2-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna` 额外支持 `background_options` 的 `"2h"` / `"8h"` 折扣后台完成窗口（注：自 `GPT-6.2` 起新模型不再提供 `service_tier: "flex"`，改由后台折扣窗口承接低成本异步任务） |
| **GPT-5.6 / 5.5 / 5.4 / 5.2 系列与别名（现役支持，12 个）** | • **5.6**：`gpt-5.6-cyber`, `gpt-5.6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`<br>• **5.5**：`gpt-5.5`, `gpt-5.5-pro`<br>• **5.4**：`gpt-5.4`, `gpt-5.4-mini`, `gpt-5.4-pro`<br>• **5.2**：`gpt-5.2`, `gpt-5.2-pro`<br>• **动态别名**：`chat-latest` | 现役非弃用 GPT-5.x 主控矩阵。支持顶层 `reasoning.effort` 协同（工具级 `complexity` 省略时优先继承受支持的外层推理力度）；`gpt-5.6+` 支持 `prompt_cache_options` 与显式 `prompt_cache_breakpoint`。<br>⚠️ **区域服务层预警**：EU 数据驻留下的 `gpt-5.2`、`gpt-5.4`、`gpt-5.4-mini` 搭配 `service_tier: "fast" \| "priority"` 将于 **`2027-01-11`** 停服（需改用 `"default"` 标准层或升级 `GPT-6.2` 系列） |
| **部分 GPT-5.x 过渡模型（⚠️ 已弃用，仍在役）** | `gpt-5.1`（含 `-2025-11-13`）, `gpt-5.4-nano`（含 `-2026-03-17`）, `gpt-5.3-codex` | `2026-10-01` 发布弃用通知，**将于 `2027-04-01` 停服**；新项目禁止选用，存量请迁移至 `gpt-6.2-sol` / `gpt-6-luna` |
| **GPT-4.1 / GPT-4o 系列（⚠️ 已弃用，即将停服）** | `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o`, `gpt-4o-mini` | `2026-10-14` 发布弃用通知，**将于 `2027-01-14` 停服**（`gpt-4.1-nano` 与 `gpt-4o-2024-05-13` 已于 `2026-10-23` 提前停服）；官方推荐替代为 `gpt-6-luna` |
| **初代 GPT-5 与 o-Series（⛔ 已停服 Shutdown）** | `gpt-5`（含 `mini`/`nano`/`pro`）、`o3`（含 `o3-pro`）、`o4-mini`、`o1` 全系 | **`o4-mini` / `o1` 全系已于 `2026-10-23` 停服；初代 `gpt-5` 全系与 `o3` 全系已于 `2026-12-11` 停服**。其中 `gpt-5-pro` 与 `o3-pro` 官方指定迁移至 **`gpt-6.2-sol` + `reasoning: { "mode": "pro" }`** |

### 4.2.2 工具层生图模型（`tools[].model`）

| 工具 `model` 值 | 状态（2026-12-15） | 适用定位与代际差异 |
| :--- | :--- | :--- |
| **省略（服务端默认 `"gpt-image-2.6-sunburst"`）** | **Active** | OpenAPI Schema 默认值已切换至 **`"gpt-image-2.6-sunburst"`**；为避免后续平台默认模型热切换导致画风或计费波动，**生产环境强烈建议显式锁定 `gpt-image-2.6-sunburst` 或 `gpt-image-2.6-flare`** |
| **`gpt-image-2.6-sunburst`** | **Active（默认与精细编辑主推）** | 最高精度、复杂构图、密集文字排版与多轮角色/商品一致性；完整支持 `complexity`（模型自身默认 `"high"`）、`quality` 含 `xhigh`/`max`、最高 `8,294,400` 总像素（4K 横竖屏）、静态矢量 `svg` 与动图 `gif` |
| **`gpt-image-2.6-flare`** | **Active（高速生图主推）** | 高速低延迟日常生图与快速迭代；功能集与 `2.6-sunburst` 对齐（支持 `complexity`、`xhigh`/`max`、`svg`、`gif`） |
| **`gpt-image-2.5-sunburst`** / **`gpt-image-2.5-flare`** | **Active（现役兼容）** | 含快照 `gpt-image-2.5-sunburst-2026-09-08`、`gpt-image-2.5-flare-2026-09-08`；支持 `xhigh`/`max` 质量与自定义 `WIDTHxHEIGHT`，但**分辨率超过 `2560x1440` 时属实验性特性（experimental）**，且不支持 `complexity`、`svg`、`gif` |
| **`gpt-image-2`**（含 `gpt-image-2-2026-04-21`） | **⚠️ Deprecated（`2027-02-10` 停服）** | `2026-11-10` 公告弃用（官方替代为 `2.6-sunburst` / `2.6-flare`）；**`quality` 最高仅支持到 `"high"`（不支持 `xhigh`/`max`）**，`background: "transparent"` 为预览支持（须配 `png` 或 `webp`），强制高保真处理输入图且**禁传 `input_fidelity`（传参直接报错）** |
| **`gpt-image-1.5`**（含 `-2025-12-16`）/ **`gpt-image-1-mini`** / **`chatgpt-image-latest`** | **⛔ Shutdown（`2026-12-01` 已停服）** | **重要避坑**：尽管 `responses.md` OpenAPI 枚举尚未清理这批 ID，**线上接口已于 `2026-12-01` 正式关停**，严禁作为可用选项传入 |
| **`gpt-image-1`** / **`dall-e-2`** / **`dall-e-3`** | **⛔ Shutdown（`2026-10-23` / `05-12` 已停服）** | 历史淘汰模型（其中 `dall-e-*` 从未作为 Responses `image_generation` 工具模型），仅作历史成本对照参考 |

---

## 4.3 接口与全量参数表（顶层参数 & `image_generation` 工具对象）

### 4.3.1 顶层请求关联参数（位于 `POST /v1/responses` 根对象）

| 参数名 | 类型 | 必填/可选 | 枚举 / 默认值 | 说明与生图联动约束 |
| :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | **必填** | 如 `"gpt-6.3-astra"`, `"gpt-6.2-sol"`, `"gpt-5.6-sol"` | 顶层主控模型 ID（须选自 4.2.1 节现役主控模型，**不可直接填 `gpt-image-*`**） |
| `input` | `string` \| `array` | 可选（常规生图必传） | 纯文本，或包含消息、`input_image`、`item_reference`、`image_generation_call` 等输入项的数组 | 详见 4.4 节四种输入与多轮编辑模式；单次请求内联图像与音频数据（含 Data URL 前缀与编码字节）总大小须 `< 512 MiB` |
| `instructions` | `string` \| `null` | 可选 | 系统/开发者级指令字符串 | **多轮注意**：使用 `previous_response_id` 续接时，上一轮的 `instructions` 不会自动延续覆盖到新请求，如需维持系统级画风/约束指令须在每轮请求中重新传入 |
| `tools` | `array<object>` | **必填（生图）** | 包含 `{ "type": "image_generation", ... }` 的数组 | 可与 `web_search`、`file_search`、`code_interpreter`、`function` 等工具并存编排 |
| `tool_choice` | `string` \| `object` | 可选 | 默认 `"auto"`；可选 `"none"`, `"required"`, **`{ "type": "image_generation" }`**, 或 `{ "type": "allowed_tools", "mode": "auto" \| "required", "tools": [...] }` | • 设为 **`{ "type": "image_generation" }`** 时强制本轮必须调用生图工具（防止主控模型只回文本不画图）<br>• 内置工具强制枚举（`ToolChoiceTypes`，共 8 项）：`"file_search"` \| `"web_search_preview"` \| `"web_search_preview_2025_03_11"` \| `"computer"` \| `"computer_use_preview"` \| `"computer_use"` \| `"code_interpreter"` \| `"image_generation"` |
| `max_tool_calls` | `integer` \| `null` | 可选 | 正整数（默认 `null` 不限） | 限制单次响应中**所有内置托管工具（含 `image_generation`）的最大总调用次数**；超出上限的后续生图调用尝试将被忽略，可用于防止主控模型单轮连发多张图导致成本超支 |
| `previous_response_id` | `string` \| `null` | 可选 | 如 `"resp_686eef60..."` | 续接上一轮响应上下文实现有状态多轮改图（要求上一轮响应在服务端可寻址，如 `store: true` 且未过期；**严禁与 `conversation` 同时传入**） |
| `conversation` | `string` \| `{ "id": string }` \| `null` | 可选 | 会话对象 ID | 绑定服务端会话容器，自动前置历史项并追加本轮输入输出；**不可与 `previous_response_id` 共用** |
| `store` | `boolean` \| `null` | 可选 | 默认 `true` | 是否在服务端持久化响应（至少保留 30 天）。`previous_response_id` 与仅传 ID 的 `item_reference` 依赖历史响应已存储；**但 `background: true` 不要求 `store: true`**（见下） |
| `background` | `boolean` \| `null` | 可选 | 默认 `false` | 开启异步后台执行（规避 4K / `xhigh` / 复杂 SVG / 多工具长耗时 HTTP 超时）。**即使 `store: false` 或处于 ZDR 零数据保留组织，后台模式也会静态加密临时存储响应供轮询/Webhook 取回**（WebSocket 模式不支持） |
| `background_options` | `object` | 可选 | `{ "completion_window"?: "soonest" \| "2h" \| "8h", "continuation_id"?: string }` | HTTP 后台执行高级选项：<br>• `"soonest"`（默认）：无折扣，走常规速率限制，支持 `stream: true`<br>• **`"2h"`（模型 Token 享标准价 7 折 / 30% off）** 与 **`"8h"`（享标准价 6 折 / 40% off）**：公开测试（支持 `gpt-6.3-astra`、`gpt-6.2-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna`），**必须搭配 `background: true`、标准处理层（`service_tier: "default"`）且不开启流式（`stream: false` 或省略）**；与 Batch API 共享配额池，其写入的缓存不可被窗口外常规请求复用<br>• `continuation_id`：多步后台续接时复用同一 `continuation_id`、模型与项目可获更高队列优先级（仅用于调度提权，不自动注入历史上下文） |
| `service_tier` | `string` \| `null` | 可选 | 默认 `"auto"`；全量 7 项枚举：`"auto"` \| `"default"` \| `"flex"` \| `"scale"` \| `"priority"` \| `"fast"` \| `"ultrafast"` | 请求服务处理层：传 `"fast"` 或 `"priority"` 启用 Fast 模式，**响应体统一回显 `"priority"`**；`"ultrafast"` 为受控准入层（当前支持 `gpt-5.6-sol`）；使用 `"2h"` / `"8h"` 后台折扣窗口时须显式设为 `"default"` |
| `stream` | `boolean` \| `null` | 可选 | 默认 `false` | 开启 SSE 流式事件推送（使用 `partial_images > 0` 时必须开启；`svg` / `gif` 模式下开启 `stream: true` 仍可流式接收 Responses 生命周期事件，但 `partial_images` 须为 `0`；WebSocket 模式下隐式流式，禁传此字段） |
| `include` | `array<string>` \| `null` | 可选 | 全量 8 项枚举见右 | 指定响应额外内联返回的数据：<br>• `"message.input_image.image_url"`：在响应输入消息中回显输入参考图 URL / Data URL<br>• **`"reasoning.encrypted_content"`**：返回加密推理 Token，**`store: false` / ZDR 无状态多轮重放时必配**<br>• 其余 6 项：`"file_search_call.results"`, `"web_search_call.results"`, `"web_search_call.action.sources"`, `"computer_call_output.output.image_url"`, `"code_interpreter_call.outputs"`, `"message.output_text.logprobs"` |
| `image` | `object` | 可选 | `{ "context_compression"?: "auto" \| "enabled" \| "disabled" }` | 请求级图像上下文压缩策略（默认 `"auto"`）。HTTP 与 WebSocket 对同一工具图像的内部表示可能不同，从而降低缓存命中；无状态重放同一模型历史时，建议回传上一轮响应 `response.image.context_compression` 的实际值（`"enabled"` 或 `"disabled"`）以维持缓存复用（不支持压缩的模型传 `"enabled"` 会报错） |
| `reasoning` | `object` \| `null` | 可选 | `{ "effort"?: "none" \| "minimal" \| "low" \| "medium" \| "high" \| "xhigh" \| "max", "mode"?: "standard" \| "pro", "context"?: "auto" \| "current_turn" \| "all_turns", "summary"?: "auto" \| "concise" \| "detailed" }` | 主控推理配置：若生图工具省略了 `complexity`，生图规划阶段优先继承外层受支持的 `reasoning.effort`（`low`/`medium`/`high`），显式设置 `complexity` 则覆盖外层配置 |
| `prompt_cache_key` | `string` \| `null` | 可选 | 自定义路由字符串 | 辅助相同前缀的多轮图文请求路由至同一缓存实例以提升缓存命中率（取代旧版 `user` 的缓存分桶职能） |
| `prompt_cache_options` | `object` | 可选 | `{ "mode"?: "implicit" \| "explicit", "ttl"?: "30m" \| "12h", "prewarm"?: boolean, "comparison_response_id"?: string \| null }` | **仅 `gpt-5.6` 及更新模型支持**（取代已弃用的 `prompt_cache_retention`）：默认 `"implicit"` 自动建 1 个隐式断点并允许最多 3 个显式 `prompt_cache_breakpoint`；`"explicit"` 禁用隐式断点并允许最多 4 个显式断点；`prewarm: true` 仅预热缓存而不生成输出（等效覆盖 WebSocket 的 `generate: false`） |
| `safety_identifier` | `string` \| `null` | 可选（强烈推荐） | `≤ 128` 字符哈希字符串 | **必须置于 Responses 请求顶层（严禁放入 `tools[]` 内）**；传入终端用户账号/邮箱的单向哈希值（取代已弃用的 `user`）。**多轮编辑的每次请求均须携带**，且不会在 Responses / Images / Realtime API 之间自动继承 |

### 4.3.2 `tools[]` 中 `type: "image_generation"` 工具对象全量参数表

`ImageGeneration` 工具 Schema 共定义 **16 个官方属性**（下方另附 `markup`、`n` 两个常见跨 API 误传参数防呆说明）：

| 参数名 | 类型 | 必填/可选 | 枚举 / 范围 / 默认值 | 权威约束与模型兼容规则 |
| :--- | :--- | :--- | :--- | :--- |
| `type` | `string` | **必填** | 固定 `"image_generation"` | 声明调用内置托管生图工具 |
| `model` | `string` | 可选 | 默认 **`"gpt-image-2.6-sunburst"`**；现役可选 `"gpt-image-2.6-flare"`, `"gpt-image-2.5-sunburst"`（含 `-2026-09-08`）, `"gpt-image-2.5-flare"`（含 `-2026-09-08`）；在役弃用 `"gpt-image-2"`（含 `-2026-04-21`） | 生产环境推荐显式传 `"gpt-image-2.6-sunburst"` 或 `"gpt-image-2.6-flare"`；切勿传入 Schema 枚举残留但已停服的 `1` / `1-mini` / `1.5` / `chatgpt-image-latest` |
| `action` | `string` | 可选 | `"auto"`（默认）, `"generate"`, `"edit"` | • `"auto"`：由模型根据上下文自动判断新生成或编辑已有图<br>• `"generate"`：强制全新生成<br>• `"edit"`：强制基于上下文图像编辑（**若上下文中无任何图像却强制 `"edit"`，接口直接返回错误**） |
| `size` | `string` | 可选 | 默认 `"auto"`；标准推荐尺寸 `"1024x1024"`, `"1536x1024"`, `"1024x1536"`；自定义 `"WIDTHxHEIGHT"` 字符串 | `2.6` / `2.5` / `2` 均支持自定义 `"WIDTHxHEIGHT"`（如 `"1536x864"`、`"2048x1152"`、横屏 4K `"3840x2160"`、**竖屏 4K `"2160x3840"`**）：**宽高均为 `16` 的倍数、长短边比 `≤ 3:1`（`1:3` 至 `3:1`）、单边均 `≤ 3840` px、总像素 `655,360`–`8,294,400`**。<br>⚠️ 代际差异：`2.5` 系列超过 `2560x1440` 属实验性特性（experimental），`2.6` 已正式支持；`gif` 模式下 `size` 描述单帧尺寸，需与 `frame_count` 共同满足请求总像素预算 |
| `quality` | `string` | 可选 | 默认 `"auto"`；可选 `"low"`, `"medium"`, `"high"`, **`"xhigh"`, `"max"`** | **`"xhigh"` 与 `"max"` 仅 `2.6` 和 `2.5` 的 Sunburst / Flare 支持**（`gpt-image-2` 最高仅支持 `"high"`）；在 `output_format: "svg"` 下控制内部生成的参考底图渲染质量 |
| `complexity` | `string` | 可选 | `"low"`, `"medium"`, `"high"`（省略时继承或取模型默认） | **2.6 专属规划计算控制（调整无额外附加费）**：独立于渲染 `quality`，控制生图前的构图规划深度（改背景/改标牌等局部微调适合 `"low"`，密集文字与多物体复杂布局适合 `"high"`）。省略时优先继承外层受支持的 `reasoning.effort`，否则回退图像模型默认值（`2.6` 默认 `"high"`）。SVG 模式下仅控制内部参考图规划，不控制 SVG 作者推理 |
| `output_format` | `string` | 可选 | 默认 `"png"`；可选 `"jpeg"`, `"webp"`, **`"gif"`, `"svg"`** | • 静态光栅图支持 `png` / `jpeg` / `webp`（延迟敏感场景优先选 `jpeg`）<br>• `"svg"`（2.6 + 项目开通 SVG 权限）：产出**纯静态 UTF-8 XML 矢量图**（禁 `<script>`、外部资源及内嵌位图）；编辑时仅接受光栅输入图（PNG/JPEG/WebP），不支持输入已有 SVG<br>• `"gif"`（2.6）：产出循环动图；**不支持 `partial_images > 0`、`input_image_mask` 与自定义 `output_compression`**（顶层 `stream: true` 仍可流式推送生命周期事件） |
| `background` | `string` | 可选 | 默认 `"auto"`；可选 `"opaque"`, `"transparent"` | 设为 `"transparent"` 时，**`output_format` 必须设为 `"png"` 或 `"webp"`**（`jpeg`、`gif`、`svg` 均不支持 `background: "transparent"`；`gpt-image-2` 的透明背景处于预览态） |
| `output_compression` | `integer` | 可选 | `0`–`100`；默认 `100` | **仅在 `output_format` 为 `"jpeg"` 或 `"webp"` 时生效**（如 `50` 表示 50% 压缩）；`png`、`gif`、`svg` 模式下请省略勿传 |
| `partial_images` | `integer` | 可选 | **`0`–`3` 整数；默认 `0`** | 配合顶层 `stream: true` 使用：`0` 仅返回最终完成图；`1`–`3` 最多推送对应张数的中间预览图（`partial_image_index` 从 `0` 起编，若原图快速生成完毕，实际返回张数可能少于设定值；**每张分片额外计收 `+100` image output tokens**）。**`gif` 与 `svg` 输出不支持 `partial_images > 0`** |
| `input_image_mask` | `object` | 可选 | `{ "file_id"?: string, "image_url"?: string }` | 局部重绘遮罩（`file_id` 与 Base64 Data URL `image_url` 二选一）：<br>1. **纯提示词软引导**：GPT Image 将遮罩作为提示词级区域引导而非像素级硬裁剪锁死，边缘可能随上下文自然过渡；<br>2. **首图绑定**：传入多张 `input_image` 时，遮罩**固定作用于第一张输入图**；<br>3. **格式硬约束**：遮罩必须**包含 Alpha 通道、文件 `< 50MB`，且与第一张待编辑原图保持完全相同的图像格式与宽高尺寸**（若原图为无 Alpha 的 JPEG，须先将原图与遮罩统一转为同尺寸 PNG/WebP）；<br>4. **`gif` 输出不支持 `input_image_mask`** |
| `moderation` | `string` | 可选 | `"auto"`（默认）, `"low"` | 内容审核严格度：`"auto"` 为标准年龄与内容过滤，`"low"` 为较宽松过滤（仍受平台核心安全红线约束） |
| `frame_count` | `integer` | 条件可选 | `2`–`16`；默认 `9` | **仅 `output_format: "gif"` 时可用**（非 GIF 模式禁传）；总帧数 × 单帧像素须在模型单次请求总像素预算内 |
| `frame_duration_ms` | `integer` | 条件可选 | `20`–`2000`（按 `10` ms 取整）；默认 `200` | **仅 `output_format: "gif"` 时可用**；单帧停留毫秒数（如默认 `9` 帧 × `200` ms = `1.8` 秒循环） |
| `svg` | `object` | 条件可选 | `{ "model"?: string, "reasoning"?: { "effort"?: "none" \| "minimal" \| "low" \| "medium" \| "high" \| "xhigh" \| "max" } }` | **仅 `output_format: "svg"` 时可用**。当项目额外开通 **SVG 模型选择权限** 时，可显式指定 `svg.model` 与 `svg.reasoning.effort`（省略 `svg` 对象则默认复用外层顶层 `model` 作为 SVG 编写模型）；未开通模型选择权限时固定使用平台默认 SVG 作者，**必须省略 `svg` 对象**（显式覆盖报错） |
| `input_fidelity` | `string` \| `null` | ⚠️ 历史遗留（请省略） | `"low"` \| `"high"` \| `null` | **历史淘汰参数**：仅已于 `2026-12-01` 停服的 `gpt-image-1.5` / `1-mini` 使用；`gpt-image-2` 强制高保真且传此参数直接报错，**现役 `2.6` / `2.5` 接入请一律省略不传** |
| `markup` | — | **不支持** | — | **Responses `image_generation` 工具无 `markup` 参数**（传入报未知字段错误）；透明圈选标注层引导改图仅限 Images API（`POST /v1/images/edits`），Responses API 区域引导请用 `input_image_mask` |
| `n` | — | **不支持** | — | **Responses `image_generation` 工具无 `n` 参数**（单次工具调用固定产出 1 张图）；批量单次多图请调 Images API（`n: 1–10`），或在 Responses 中通过提示词引导多次工具调用并用顶层 `max_tool_calls` 设上限 |

---

## 4.4 多轮编辑、参考图输入与无状态重放机制

### 4.4.1 模式 1：有状态整轮续接（`previous_response_id`，`store: true` 默认最简推荐）

在默认 `store: true`（非 ZDR）场景下，第一轮生成后保存 `response.id`，下一轮直接通过 `previous_response_id` 续接，无需重传数 MB 的图像 Base64。注意每轮仍需携带 `safety_identifier`（若上一轮用了 `instructions`，也需重新传入）：

```json
{
  "model": "gpt-6.3-astra",
  "previous_response_id": "resp_686eef60237881a2bd1180bb8b13de43",
  "safety_identifier": "usr_sha256_9f86d081884c7d659a2feaa0c55ad015",
  "input": "Edit the image: change the owl's hat to a red beret and keep the background unchanged.",
  "tools": [
    {
      "type": "image_generation",
      "model": "gpt-image-2.6-sunburst",
      "action": "edit",
      "quality": "high",
      "complexity": "low"
    }
  ]
}
```

### 4.4.2 模式 2：有状态按单张生成图 ID 精准引用（`item_reference`，自管上下文跨 SDK 标准写法）

当应用自行裁剪/管理多轮对话消息、不想通过 `previous_response_id` 继承整轮历史时，可在 `input` 数组中按 ID 引用历史某次 `image_generation_call`（形如 `ig_...`）：

- **前置条件（仍属服务端有状态寻址）**：产出该 `ig_...` 的历史响应**必须已在服务端持久化**（请求时 `store: true`、未超过保留期且非 ZDR 组织）；若历史响应未存储，仅传 ID 会报寻址失败，须改用 `4.4.3` 无状态重放或 `4.4.4` `input_image`。
- **跨语言 SDK 兼容性裁定**：OpenAPI 输入 Schema 因直接复用了输出 `ImageGenerationCall` 定义，将 `result` 与 `status` 误标为必填（见 [`openai-python #2648`](https://github.com/openai/openai-python/issues/2648)）。虽然 Python SDK（PR `#2973` 修复后）、Ruby SDK 与裸 HTTP 服务端均支持传 `{"type": "image_generation_call", "id": "ig_..."}`，但 TypeScript、C#、Go、Java 等强类型 SDK 会对缺省 `result`/`status` 的 `image_generation_call` 拦截报错。**跨语言最稳妥的标准写法是统一使用 `type: "item_reference"`**：

```json
{
  "model": "gpt-6.3-astra",
  "safety_identifier": "usr_sha256_9f86d081884c7d659a2feaa0c55ad015",
  "input": [
    {
      "role": "user",
      "content": [
        {
          "type": "input_text",
          "text": "Edit this image into a watercolor illustration and reframe to 16:9."
        }
      ]
    },
    {
      "type": "item_reference",
      "id": "ig_685343a1381c819085d44c354e1b330e"
    }
  ],
  "tools": [
    {
      "type": "image_generation",
      "model": "gpt-image-2.6-sunburst",
      "action": "edit",
      "size": "2048x1152"
    }
  ]
}
```

### 4.4.3 模式 3：无状态多轮完整重放（`store: false` 或 ZDR 零数据保留组织专用）

当设置 `store: false` 或组织启用 ZDR 时，服务端不保留历史响应，`previous_response_id` 与仅传 ID 的 `item_reference` 均不可用。此时须遵循标准无状态重放规范：

1. **首轮请求**：设置 `store: false` 并携带 `include: ["reasoning.encrypted_content"]`，客户端在本地保存原始 `input`、完整 `response.output` 数组（含 `reasoning.encrypted_content` 与带完整 Base64 `result` 的 `image_generation_call`）以及 `response.image.context_compression`。
2. **续接请求**：在 `input` 数组中按原始顺序重放历史用户输入与上一轮完整 `output` 项（含 `"status": "completed"` 与完整 Base64 `"result"`），再追加本轮新 `user` 指令，并显式回传相同的 `image.context_compression` 以保障缓存前缀一致：

```json
{
  "model": "gpt-6.3-astra",
  "store": false,
  "include": ["reasoning.encrypted_content"],
  "image": { "context_compression": "enabled" },
  "safety_identifier": "usr_sha256_9f86d081884c7d659a2feaa0c55ad015",
  "input": [
    {
      "role": "user",
      "content": [{ "type": "input_text", "text": "Draw a gray tabby cat hugging an otter with an orange scarf." }]
    },
    {
      "id": "rs_686eef5f...",
      "type": "reasoning",
      "summary": [],
      "encrypted_content": "gAAAAABn..."
    },
    {
      "id": "ig_686eef60...",
      "type": "image_generation_call",
      "status": "completed",
      "result": "iVBORw0KGgoAAAANSUhEUgAA..."
    },
    {
      "role": "user",
      "content": [{ "type": "input_text", "text": "Edit the image to make the lighting photorealistic golden hour." }]
    }
  ],
  "tools": [
    {
      "type": "image_generation",
      "model": "gpt-image-2.6-sunburst"
    }
  ]
}
```

### 4.4.4 模式 4：外部参考图输入、局部遮罩重绘与显式缓存断点（`input_image` + `input_image_mask`）

在 `input` 的 `user` 消息 `content` 数组中传入一个或多个 `type: "input_image"` 内容块，并可搭配 `input_image_mask` 与强制 `tool_choice`：

- **三种参考图来源**：① 完整 HTTPS URL；② Base64 Data URL（`data:image/png;base64,...`，单字符串最长 `20,971,520` 字符）；③ Files API（`purpose: "vision"`）上传返回的 `file_id`。
- **`detail` 字段的 Wire 与 SDK 差异**：服务端 HTTP JSON 协议中 `detail`（`"auto" | "low" | "high" | "original"`，其中 `"original"` 支持 `gpt-5.4+` / `5.5` / `5.6-*` / `6-*` 原始分辨率输入）为**可选字段**（省略默认 `"auto"`）；但在 `openai-python`（`ResponseInputImageParam` `TypedDict`）、TypeScript、Go、Java 等强类型 SDK 中均被静态类型标记为 **`Required` 必填**，工程代码建议始终显式传 `"auto"` 或 `"original"`。
- **`prompt_cache_breakpoint` 结构防错**：显式缓存断点仅支持 **`gpt-5.6` 及更新主控模型**，且其值**必须是对象 `{ "mode": "explicit", "ttl"?: "30m" | "12h" }`（严禁传布尔值 `true`，否则直接触发 HTTP 400 Schema 校验失败）**。
- **提示词与多图遮罩铁律**：提示词中显式使用 `draw` 或 `edit` 效果最佳；多图融合建议写 *"edit the first image by adding ... from the second image"*（优于 *"combine/merge"*）。同时传入多张 `input_image` 与 `input_image_mask` 时，**遮罩固定作用于第一张 `input_image`**，且遮罩须含 Alpha 通道、`< 50MB` 并与第一张原图同格式同尺寸：

```json
{
  "model": "gpt-6.3-astra",
  "include": ["message.input_image.image_url"],
  "prompt_cache_key": "workspace_design_session_42",
  "prompt_cache_options": {
    "mode": "implicit",
    "ttl": "30m"
  },
  "safety_identifier": "usr_sha256_9f86d081884c7d659a2feaa0c55ad015",
  "input": [
    {
      "role": "user",
      "content": [
        {
          "type": "input_text",
          "text": "Edit the first image by placing a glass coffee cup matching the style of the second image into the masked table area, with natural shadows."
        },
        {
          "type": "input_image",
          "file_id": "file-abc123basepng",
          "detail": "original",
          "prompt_cache_breakpoint": { "mode": "explicit", "ttl": "30m" }
        },
        {
          "type": "input_image",
          "image_url": "https://example.com/cup-style-ref.png",
          "detail": "auto"
        }
      ]
    }
  ],
  "tools": [
    {
      "type": "image_generation",
      "model": "gpt-image-2.6-sunburst",
      "action": "edit",
      "quality": "high",
      "input_image_mask": {
        "file_id": "file-xyz789maskpng"
      },
      "output_format": "webp",
      "output_compression": 90
    }
  ],
  "tool_choice": {
    "type": "image_generation"
  }
}
```

---

## 4.5 响应对象、三层用量核算、SSE 流式与异步后台规范

### 4.5.1 响应对象结构、`image_generation_call` 字段与三层 Token 用量对账

首先注意**原生 HTTP JSON 响应与 SDK 封装对象的三处差异**：
1. 真实 HTTP JSON 响应**必含 `store: boolean`**（官方 Reference Schema 漏列，但全部真实响应均返回）；
2. **`output_text` 仅限 Python / JS / Go / Java / C# / Ruby SDK 客户端注入的便捷聚合属性**，裸 HTTP JSON 响应**绝不返回**顶层 `output_text`（裸 HTTP 客户端须遍历 `output[]` 中 `type === "message"` 的 `content[]` 提取文本）；
3. `completed_at` 在非 `completed` 状态（如 `in_progress`、`cancelled`、`failed`）下可能为 `null` 或省略，客户端须按 `number | null | undefined` 容错解析。

`output[]` 中 `type: "image_generation_call"` 输出项全量字段如下：

| 字段名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string` | 本次生图工具调用的唯一 ID（如 `ig_...`），有状态场景下可供 `item_reference` 引用 |
| `type` | `string` | 固定为 `"image_generation_call"` |
| `status` | `string` | 执行状态：`"in_progress"` \| `"generating"` \| `"completed"` \| `"failed"` |
| `action` | `string` \| `null` | 实际执行的动作：`"generate"` \| `"edit"` \| `"auto"` \| `null` |
| `background` | `string` \| `null` | 实际采用的背景模式：`"transparent"` \| `"opaque"` \| `"auto"` \| `null` |
| `output_format` | `string` \| `null` | 实际采用的输出格式：`"png"` \| `"webp"` \| `"jpeg"` \| `"gif"` \| `"svg"` \| `null`（**客户端落盘扩展名与 Data URL MIME 类型必须以此字段为准，不可硬编码 `image/png`**） |
| `quality` | `string` \| `null` | 实际采用的质量档位：`"low"` \| `"medium"` \| `"high"` \| `"xhigh"` \| `"max"` \| `"auto"` \| `null` |
| `size` | `string` \| `null` | 实际生成的图像宽高（`"WIDTHxHEIGHT"`，如 `"1024x1024"`、`"2048x1152"`） |
| `revised_prompt` | `string` \| `null` | 顶层主控模型根据对话上下文自动优化改写后送入生图引擎的实际提示词 |
| `result` | `string` \| `null` | 生成完成后的纯 Base64 图像字节字符串（`svg` 时为 UTF-8 静态 SVG XML 文本的 Base64）；未完成或失败时为 `null` |
| `svg_usage` | `object` \| `null` | 仅 `output_format: "svg"` 时返回：记录 SVG 矢量编写模型的独立 Token 消耗 `{ "model": string, "input_tokens": int, "output_tokens": int, "reasoning_tokens": int, "total_tokens": int }` |
| `error` | `object` \| `null` | 单项生图失败（如审核拦截）时的错误详情 `{ "code": string \| null, "type": string, "message": string, "param": string \| null, "moderation_details"?: { "categories": string[], "moderation_stage": "input" \| "output" \| "unknown" } }` |

**真实 HTTP `200` 同步响应与三层用量对账示例**：

```json
{
  "id": "resp_686eef60237881a2bd1180bb8b13de43",
  "object": "response",
  "created_at": 1752100704,
  "completed_at": 1752100718,
  "status": "completed",
  "store": true,
  "model": "gpt-6.3-astra",
  "image": {
    "context_compression": "enabled"
  },
  "output": [
    {
      "id": "ig_686eef63a91c819085d44c354e1b330e",
      "type": "image_generation_call",
      "status": "completed",
      "action": "edit",
      "background": "opaque",
      "output_format": "webp",
      "quality": "high",
      "size": "1536x1024",
      "revised_prompt": "A wide cinematic shot of a sunlit glass coffee cup resting on a walnut table...",
      "result": "UklGRiQAAABXRUJQVlA4IBgAAAAw..."
    },
    {
      "id": "msg_686eef69b1208190a77525dc6de64b41",
      "type": "message",
      "role": "assistant",
      "status": "completed",
      "content": [
        {
          "type": "output_text",
          "text": "已将玻璃咖啡杯按参考风格自然融入桌面区域。",
          "annotations": []
        }
      ]
    }
  ],
  "usage": {
    "input_tokens": 312,
    "input_tokens_details": {
      "cached_tokens": 128,
      "cache_write_tokens": 184
    },
    "output_tokens": 146,
    "output_tokens_details": {
      "reasoning_tokens": 64
    },
    "total_tokens": 458
  },
  "tool_usage": {
    "image_gen": {
      "input_tokens": 1140,
      "input_tokens_details": {
        "text_tokens": 52,
        "image_tokens": 1088
      },
      "cached_tokens": 1088,
      "cached_tokens_details": {
        "cached_text_tokens": 0,
        "cached_image_tokens": 1088
      },
      "output_tokens": 6208,
      "output_tokens_details": {
        "image_tokens": 6208,
        "text_tokens": 0
      },
      "total_tokens": 7348
    }
  }
}
```

- **三层 Token 成本核算分工（消解指南与 Schema 的表面冲突）**：
  1. **顶层 `response.usage`**：**仅统计外层主控模型（Mainline `model`）** 的文本/多模态上下文与推理 Token，绝不包含生图工具自身的渲染输出 Token；
  2. **顶层 `response.tool_usage.image_gen`（可选汇总对象）**：专门汇报内置 `image_generation` 工具跨单次或多次调用的汇总输入/输出 Token（`input_tokens_details.{text_tokens, image_tokens}`、`output_tokens_details.{image_tokens, text_tokens}`）及可选缓存命中明细（`cached_tokens`、`cached_tokens_details.{cached_image_tokens, cached_text_tokens}`）。注意：当底层某次子调用用量记录暂缺或 `cached_tokens` 省略时，代表**响应回显未知（unknown）而非未命中缓存**，缓存折扣仍会在后台账单自动生效，最终财务对账请以组织 Billing / Costs API 为准；
  3. **输出项 `output[].svg_usage`**：开启 `output_format: "svg"` 时，除 `tool_usage.image_gen` 记录内部参考底图开销外，负责编写 SVG XML 的作者模型 Token 单独记录在对应输出项的 `svg_usage` 中。

### 4.5.2 SSE 流式事件全周期与断流判定规范（`stream: true`）

开启流式后，整轮响应按以下语义事件推进（若最终图较快生成完毕，实际收到的 `partial_image` 事件数**可能少于**请求的 `partial_images` 上限，客户端严禁死等固定帧数）：

| 顺序 | SSE `event` / `type` 名称 | 触发时机与关键载荷字段 |
| :--- | :--- | :--- |
| 0 | `response.created` → `response.in_progress` | 整轮 Responses 流启动，携带初始 `response` 对象（`id`, `status: "in_progress"`）与递增 `sequence_number` |
| 1 | `response.output_item.added` | `output[]` 新增 `type: "image_generation_call"`、`status: "in_progress"` 占位项 |
| 2 | `response.image_generation_call.in_progress` | 主控模型触发工具，生图任务初始化；含 `item_id`, `output_index`, `sequence_number` |
| 3 | `response.image_generation_call.generating` | 底层生图引擎进入主动渲染态；含 `item_id`, `output_index`, `sequence_number` |
| 4 | `response.image_generation_call.partial_image` | `partial_images` 为 `1`–`3` 时推送 0 至 N 次；必含 **0-based `partial_image_index`**（`0`, `1`, `2`）、**`partial_image_b64`**、`item_id`、`output_index`、`sequence_number`，及 4 个可选元数据字段：`background`、`output_format`、`quality`、`size` |
| 5 | `response.image_generation_call.completed` | 单次生图工具渲染完成通知；含 `item_id`, `output_index`, `sequence_number` |
| 6 | `response.output_item.done` | 该 `image_generation_call` 项定稿，携带 `revised_prompt` 与最终全清晰度 Base64 **`result`** |
| 7 | `response.completed` | **整轮响应成功终态**，汇总完整 `output[]`、`usage` 与 `tool_usage` |

```text
event: response.created
data: {"type":"response.created","response":{"id":"resp_686eef60","object":"response","status":"in_progress","store":true},"sequence_number":0}

event: response.in_progress
data: {"type":"response.in_progress","response":{"id":"resp_686eef60","object":"response","status":"in_progress","store":true},"sequence_number":1}

event: response.output_item.added
data: {"type":"response.output_item.added","output_index":0,"item":{"id":"ig_686eef63","type":"image_generation_call","status":"in_progress","result":null},"sequence_number":2}

event: response.image_generation_call.in_progress
data: {"type":"response.image_generation_call.in_progress","output_index":0,"item_id":"ig_686eef63","sequence_number":3}

event: response.image_generation_call.generating
data: {"type":"response.image_generation_call.generating","output_index":0,"item_id":"ig_686eef63","sequence_number":4}

event: response.image_generation_call.partial_image
data: {"type":"response.image_generation_call.partial_image","output_index":0,"item_id":"ig_686eef63","partial_image_index":0,"partial_image_b64":"UklGRiQAAABXRUJQ...","size":"1536x1024","quality":"high","background":"opaque","output_format":"webp","sequence_number":5}

event: response.image_generation_call.completed
data: {"type":"response.image_generation_call.completed","output_index":0,"item_id":"ig_686eef63","sequence_number":6}

event: response.output_item.done
data: {"type":"response.output_item.done","output_index":0,"item":{"id":"ig_686eef63","type":"image_generation_call","status":"completed","output_format":"webp","revised_prompt":"A wide cinematic shot...","result":"UklGRiQAAABXRUJQVlA4IBgAAAAw..."},"sequence_number":7}

event: response.completed
data: {"type":"response.completed","response":{"id":"resp_686eef60","object":"response","status":"completed","store":true,"output":[...],"usage":{...},"tool_usage":{...}},"sequence_number":8}
```

- **流式终态与静默断流防护铁律**：
  1. 在收到顶层 **`response.completed`** 之前，所有流式分片乃至单个 `output_item.done` 均应视为临时态；客户端必须同时独立监听并处理 **`response.incomplete`**、**`response.failed`** 与顶层 **`error`** 事件。
  2. **迭代器结束后的断流校验**：网络异常时 SSE 迭代器可能在未抛异常的情况下提前结束。循环退出后必须检查是否已收到任一终态事件（`completed` / `failed` / `incomplete`）或 `error`；若均未收到，须显式报错为连接中断（若开启了 `background: true`，应按 `4.5.4` 凭游标恢复同一条流，**切勿重新发起第二次 `POST` 创建请求**）。

### 4.5.3 安全审核拦截（`moderation_blocked`）与错误重试规范

- **`error.type` 与 `error.code` 严格区分（切勿混淆）**：
  当生图请求因内容安全策略或用户侧可修正问题被拒绝时，**`error.type` 为 `"image_generation_user_error"`**，而**程序化稳定判别码必须读取 `error.code`**（如安全审核拦截时 **`error.code === "moderation_blocked"`**）。
- **`moderation_details` 诊断上下文**：当 `error.code === "moderation_blocked"` 时，HTTP `400` 错误体（或失败的 `image_generation_call.error`）可能附带可选的 `moderation_details`：
  - `moderation_stage`：`"input"`（输入提示词或参考图触发拦截）、`"output"`（生成结果触发下游输出审核拦截）或 `"unknown"`（来源兜底）；
  - `categories`：粗粒度公开分类标签数组（如 `["harassment"]`、`["sexual"]`、`["violence"]`、`["self-harm"]`，后续可能扩充新枚举）。

```json
{
  "error": {
    "type": "image_generation_user_error",
    "code": "moderation_blocked",
    "message": "Your request was rejected as a result of our safety system.",
    "param": null,
    "moderation_details": {
      "moderation_stage": "input",
      "categories": ["harassment"]
    }
  }
}
```

```text
# 流式过程中整轮响应失败事件（顶层 ResponseError 的 code 为 image_content_policy_violation / server_error / rate_limit_exceeded 等）
event: response.failed
data: {"type":"response.failed","response":{"id":"resp_686eef60","object":"response","status":"failed","error":{"code":"image_content_policy_violation","message":"Image generation failed due to content policy violation."}},"sequence_number":6}
```

- **重试铁律**：仅对 HTTP `429` 速率限制（非配额耗尽 `insufficient_quota`）和 `5xx` 服务端瞬时错误执行指数退避重试；**严禁在不修改提示词或输入图像的情况下自动重试 `error.type === "image_generation_user_error"` 或 `error.code === "moderation_blocked"`**。

### 4.5.4 异步后台模式（`background: true` + `background_options`）、Webhook、Batch 与 WebSocket 规范

复杂提示词生图延迟最高可达约 **2 分钟**（4K + `xhigh`/`max`、复杂 SVG 或多工具串联耗时更长），生产网关建议启用 `background: true` 异步执行：

1. **存储机制与 6 态状态机**：
   - **兼容 `store: false` 与 ZDR**：后台模式在所有完成窗口（`soonest`、`2h`、`8h`）下均会静态加密**临时存储**响应数据以完成异步执行并支持短期取回，不再强制要求 `store: true`。
   - **顶层 `response.status` 全量 6 态**：`"queued"` \| `"in_progress"` \| `"completed"` \| `"failed"` \| `"cancelled"` \| `"incomplete"`（轮询在 `"queued"` 或 `"in_progress"` 时继续，进入其余 4 个终态即停止）。
   - **SSE 断点续传与 `keepalive` 游标陷阱**：仅当创建时采用默认 `"soonest"` 窗口并显式传入 `background: true, stream: true` 时，断线后方可通过 `GET /v1/responses/{response_id}?stream=true&starting_after=<cursor>` 恢复流（创建时未开 `stream: true` 的响应事后不可转为流式；`"2h"` / `"8h"` 折扣窗口不支持流式）。**记录 `cursor` 时必须跳过 `event.type === "keepalive"`**——因为 `keepalive` 事件中的 `sequence_number` 是当前连接局部流量计数器，而非服务端存储事件的恢复位置，误存会导致续传游标错位。
   - **幂等取消**：`POST /v1/responses/{response_id}/cancel` 重复调用幂等返回最终 `Response`（注：同步非后台请求取消应直接断开 HTTP 连接）。
2. **Standard Webhooks 终态推送与二次取图**：
   - **4 类终态事件**：`response.completed`、`response.failed`、`response.cancelled`、`response.incomplete`。
   - **验签与防重放**：请求头含 `webhook-id`（持久落库作幂等去重键）、`webhook-timestamp`（Unix 秒级时间戳，须校验 `±5 分钟` 时钟窗口）、`webhook-signature`（`v1,<base64>`，密钥轮换期可含空格分隔多签名）；**必须对未经 JSON 中间件解析改写的原始字节体（raw body）** 调用官方 SDK `client.webhooks.unwrap(rawBody, headers, secret)` 验签。
   - **投递规则与 Thin Payload 取图**：接收端须快速返回 `2xx`（**不跟随 `3xx` 重定向**，`3xx` 一律按失败触发最长 **72 小时**指数退避重试）。Webhook 事件体仅为轻量索引 `data: { "id": "resp_..." }`，**不含 `output[]` 与图像 Base64**，收到 `response.completed` 后须再调 `GET /v1/responses/{id}` 提取 `image_generation_call.result`（若该次 `GET` 瞬时失败应返回 `5xx` 让 Webhook 稍后重推，勿提前回 `200` 丢单）。
3. **Batch API 与 WebSocket 长连接边界约束**：
   - **离线批处理（`POST /v1/batches`）**：支持 `endpoint: "/v1/responses"`（`24h` 窗口享 **50% 批处理折扣**）；若任务包含多步动态工具交互或模型暂未开放 Batch 路由，优先改用上方 `background: true` + `background_options.completion_window: "2h"`（7 折）/ `"8h"`（6 折）。
   - **WebSocket 模式（`wss://api.openai.com/v1/responses`）**：通过发送 `{"type": "response.create", ...}` 创建响应、发送 `{"type": "response.steer", ...}` 实时队列化追加图文输入。**切记 WebSocket 天然流式，请求体中不得传 `stream`，也不支持 `background` / `background_options`**；支持 WebSocket 专属字段 `stream_id` 与 `generate: false`（仅准备请求状态供后续同连接 `previous_response_id` 续接而不生成输出；HTTP 端仅预热缓存请改用 `prompt_cache_options.prewarm: true`）。

---

## 4.6 NewAPI 兼容网关与开源社区生态适配指南

针对常见聚合网关（以 NewAPI 及其导出的 `createresponse.openapi.json` 为代表）、官方多语言 SDK 及主流开源客户端的线上实证反馈，跨平台接入须做以下防御性适配：

### 4.6.1 NewAPI `/v1/responses` 协议差异与双字段兼容

1. **`usage` 字段命名双兼容解析（修正 Apifox 简版 OpenAPI 失真）**：
   NewAPI 核心网关在原生直连透传 OpenAI `POST /v1/responses` 时，实际返回标准的 `usage.input_tokens` / `usage.output_tokens`（见 [`QuantumNous/new-api #6883`](https://github.com/QuantumNous/new-api/issues/6883)）；但 `docs.newapi.ai` 导出的简版 `createresponse.openapi.json` 误挂载了 Chat Completions 的 `usage` DTO（写成 `prompt_tokens` / `completion_tokens`，且将 `status` 少列为 4 态、请求参数仅列 12 项），部分旧版 Chat 反代转换渠道也可能返回旧命名。客户端统一采用双兼容读取：
   - **主模型输入 Token**：`usage.input_tokens ?? usage.prompt_tokens ?? 0`
   - **主模型输出 Token**：`usage.output_tokens ?? usage.completion_tokens ?? 0`
   - **主模型缓存命中 Token**：`usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0`
   - **生图工具独立 Token**：优先读取 `response.tool_usage?.image_gen`（第三方网关可能未透传该可选字段，须做空值保护）。
2. **托管生图工具计费回退与伪转换渠道排查（[`QuantumNous/new-api #6470`](https://github.com/QuantumNous/new-api/issues/6470)）**：
   - **计费钩子坑**：部分旧版 NewAPI 在检测到 `/v1/responses` 返回 `image_generation_call` 时，内部计费函数（`GetGPTImage1PriceOnceCall`）存在按早期 `gpt-image-1` 固定档位（缺省 `$0.167`/次）硬编码扣费的问题，无法准确反映 `gpt-image-2.6-*` 的 `xhigh`/`max`、4K 自定义尺寸或 SVG/GIF 实际 Token 消耗，自建网关管理员需升级至修复了 `tool_usage.image_gen` 动态核算的新版。
   - **原生渠道核验**：确认上游渠道为**原生 `/v1/responses` 直连透传**而非“Responses 转 Chat Completions”的协议降级渠道——后者会导致 `image_generation` 内置工具、`previous_response_id`、`item_reference`、`background_options`（`2h`/`8h` 折扣）、`POST /v1/responses/compact` 及 `svg`/`gif` 输出全部失效。

### 4.6.2 官方 SDK 与开源框架/客户端（AI SDK / LiteLLM / 对话面板）高频踩坑清单

| 生态组件 | 社区实证痛点与根因 | 标准规避与修复方案 |
| :--- | :--- | :--- |
| **官方多语言 SDK**<br>(`openai-python` / `openai-node` / `openai-go` / `openai-java`) | ① 多轮仅传 `{"type": "image_generation_call", "id": "ig_..."}` 在强类型 SDK 报缺 `result`/`status`（`openai-python #2648`，已由 PR `#2973` 修复，但 TS/Go/C#/Java 仍受限）；<br>② `openai-node #1983` 早期 `responses.retrieve` TS 类型未暴露 `stream: true` 重载；<br>③ `input_image` 的 `detail` 在 SDK 静态类型中标为 `Required` | ① 有状态按 ID 引用生图项时，**跨语言统一传 `{"type": "item_reference", "id": "ig_..."}`**；<br>② 升级最新 SDK，后台流续传使用 `responses.stream` / `retrieveStreaming` 辅助方法并传入 `starting_after`；<br>③ 构造 `input_image` 时始终显式传 `detail: "auto"`（或 `"original"`） |
| **Vercel AI SDK**<br>(`@ai-sdk/openai`) | 通过 `openai.tools.imageGeneration({...})` 在 `generateText` / `streamText` 中调用时，封装层驼峰 schema 对 `2.6` 新增字段（`complexity`、`svg`、`frame_count`、`frame_duration_ms`）跟进存在版本滞后 | 升级最新 `@ai-sdk/openai`；若封装层尚未透出 `2.6` 新字段，对重度生图/改图链路直接调用官方 `openai` SDK `client.responses.create` |
| **LiteLLM 网关** | 严格响应模型转换器曾因 `image_generation_call` 新增返回元数据（`action`、`background`、`output_format`、`quality`、`size`、`svg_usage`、`error.moderation_details`）抛出未知字段异常 | 升级 LiteLLM 至同步最新 OpenAI Responses Schema 的版本，并优先走 `/v1/responses` 原生 passthrough 路由而非跨协议转换 |
| **开源对话客户端**<br>(Cherry Studio / LobeChat / Open WebUI 等) | 部分客户端将 `image_generation_call.result` 硬编码拼接为 `data:image/png;base64,${result}` 或固定存为 `.png`，导致 `2.6` 返回的 **`svg`**（实为 UTF-8 XML 的 Base64）、**`gif` 动图**或 `webp`/`jpeg` 无法渲染或动图静止 | 客户端渲染或落盘时**必须读取 `item.output_format` 动态映射 MIME 与文件后缀**：<br>• `"png"` → `image/png` (`.png`)<br>• `"jpeg"` → `image/jpeg` (`.jpg`)<br>• `"webp"` → `image/webp` (`.webp`)<br>• `"gif"` → `image/gif` (`.gif`)<br>• `"svg"` → `image/svg+xml` (`.svg`，前端内联渲染时务必保留静态沙箱策略，禁止执行任何脚本) |

---

## 4.7 官方文档与社区实证参考链接

- **OpenAI 官方开发者文档**
  - [Image Generation Guide](https://developers.openai.com/api/docs/guides/image-generation)（Images API & Responses API 选型、GPT-Image-2.6 `complexity` / SVG / GIF / `moderation_details` 规范；[镜像入口](https://platform.openai.com/docs/guides/image-generation)）
  - [Responses API Image Generation Tool Guide](https://developers.openai.com/api/docs/guides/tools-image-generation)（21 个非弃用顶层主控模型清单、多轮编辑与流式分片；[镜像入口](https://platform.openai.com/docs/guides/tools-image-generation)）
  - [Responses API Reference](https://developers.openai.com/api/reference/resources/responses)（`POST / GET / DELETE / cancel / compact`、WebSocket `Connect`、`ImageGeneration` 与 `tool_usage.image_gen` 完整 Schema；[镜像入口](https://platform.openai.com/docs/api-reference/responses)）
  - [Responses Streaming Events Guide](https://developers.openai.com/api/docs/guides/streaming-responses)（SSE 语义事件、终态判定与静默断流检测；[镜像入口](https://platform.openai.com/docs/guides/streaming-responses)）
  - [Background Mode Guide](https://developers.openai.com/api/docs/guides/background)（`background: true` 临时加密存储、`background_options` `2h`/`8h` 折扣窗口与 `starting_after` 断点续流；[镜像入口](https://platform.openai.com/docs/guides/background)）
  - [Responses WebSocket Mode Guide](https://developers.openai.com/api/docs/guides/websocket-mode)（`wss://api.openai.com/v1/responses`、`response.create` 与 `response.steer` 规范）
  - [Webhooks Guide](https://developers.openai.com/api/docs/guides/webhooks)（Standard Webhooks 原始字节验签、`response.completed` 异步通知与 72 小时重试机制；[镜像入口](https://platform.openai.com/docs/guides/webhooks)）
  - [Model Deprecations & Shutdown Schedule](https://developers.openai.com/api/docs/deprecations)（主控模型与 `gpt-image-*` 停服时间表；[镜像入口](https://platform.openai.com/docs/deprecations)）
  - [Safety Best Practices — Safety Identifiers](https://developers.openai.com/api/docs/guides/safety-best-practices#implement-safety-identifiers)（顶层 `safety_identifier` 替代 `user`；[镜像入口](https://platform.openai.com/docs/guides/safety-best-practices)）
- **官方 SDK、NewAPI 与社区仓库实证参考**
  - [`openai/openai-python #2648`](https://github.com/openai/openai-python/issues/2648) & [`PR #2973`](https://github.com/openai/openai-python/pull/2973)（`ImageGenerationCall` 输入 Schema 误标 `result`/`status` 必填的官方确认与修复）
  - [`openai/openai-node #1983`](https://github.com/openai/openai-node/issues/1983)（`GET /v1/responses/{id}` 流式续传 `stream: true` 支持核实）
  - [NewAPI Responses API 文档](https://doc.newapi.pro/en/api/openai-responses/)、[`QuantumNous/new-api #6883`](https://github.com/QuantumNous/new-api/issues/6883)（原生 `usage.input_tokens` 透传实证）与 [`QuantumNous/new-api #6470`](https://github.com/QuantumNous/new-api/issues/6470)（Responses 托管 `image_generation_call` 计费回退问题追踪）

---

> [← 返回总目录](./README.md) · 上一章：[3. Chat Completions 对话出图](./03-chat-completions.md) · 下一章：[5. Google Gemini / Imagen 原生](./05-google-gemini-imagen.md)
