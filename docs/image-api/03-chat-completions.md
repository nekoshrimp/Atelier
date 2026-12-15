> [← 返回总目录](./README.md) · 上一章：[2. OpenRouter 图片接口](./02-openrouter.md) · 下一章：[4. Responses 图片工具](./04-responses-tool.md)

# 3. Chat Completions 对话出图

## 本章目录

- [3.1 协议概览](#31-协议概览)
- [3.2 主流平台与模型模式总表](#32-主流平台与模型模式总表)
- [3.3 接口与全量参数表（标准字段 & 厂商扩展）](#33-接口与全量参数表标准字段--厂商扩展)
- [3.4 响应格式与图像提取规范（4 种主流格式）](#34-响应格式与图像提取规范4-种主流格式)
- [3.5 官方文档参考链接](#35-官方文档参考链接)

---

## 3.1 协议概览

OpenAI 官方原生 Chat Completions（`POST /v1/chat/completions`）**本身不提供官方文生图工具**（OpenAI 官方对话式出图统一迁移至第 4 章（Responses 图片工具，`POST /v1/responses`））。但行业内的主流多模态网关与聚合平台广泛通过扩展 `POST /v1/chat/completions` 实现对话式文生图与图生图：

| 平台 / 网关类型 | Base URL | 鉴权方式 | 同步 / 流式机制与端点分工 |
| :--- | :--- | :--- | :--- |
| **OpenRouter** | `https://openrouter.ai/api/v1`（注：`openrouter:image_generation` 服务端工具仅限 Global 主域名，`us` / `eu` 区域端点返回 `403`） | `Authorization: Bearer <OPENROUTER_API_KEY>`（可选 `HTTP-Referer`, `X-OpenRouter-Title`（兼容旧名 `X-Title`）） | **仅 9 款原生图文双输出多模态 LLM**（及 `openrouter/auto*`）支持 `/chat/completions` 直出图像（同步 `choices[].message.images[]` / 流式 `delta.images[]`）；**全部纯生图模型（FLUX / Seedream / Riverflow / GPT Image 2.x / Recraft / Grok Imagine 等）不支持 Chat，必须走第 2 章 `POST /api/v1/images`**；另支持 `openrouter:image_generation` 服务端工具 |
| **Vercel AI Gateway** | `https://ai-gateway.vercel.sh/v1` | `Authorization: Bearer <AI_GATEWAY_API_KEY>` 或 `<VERCEL_OIDC_TOKEN>` | **仅多模态 LLM** 支持 `/v1/chat/completions` 生图，且**必须传顶层 `modalities: ["text", "image"]`**（同步 `choices[].message.images[]` / 流式 `delta.images[]`）；**纯生图模型（`bfl/flux-*`、`openai/gpt-image-2`、`spacexai/grok-imagine-image`、`recraft/*`）不接受 `modalities` 且严禁走 Chat，必须调用 `/v1/images/generations` 与 `/v1/images/edits`（顶层传 `providerOptions`）** |
| **Google Gemini OpenAI 兼容层** | `https://generativelanguage.googleapis.com/v1beta/openai/`（**末尾 `openai/` 不可省略**，原文档第 1159 行 `/v1beta/` 系官方笔误） | `Authorization: Bearer <GEMINI_API_KEY>` | **⚠️ 直连 `/v1beta/openai/chat/completions` 不能生图**（官方兼容层未实现 Chat 图像输出序列化，直连调用生图模型会报 `400 INVALID_ARGUMENT`）；直连 Google 兼容层单次生图**必须走第 1 章 `POST /v1beta/openai/images/generations`**，多轮连续对话改图须改用第 5 章原生 `generateContent` 或 Interactions API |
| **NewAPI / LiteLLM / 第三方中转站** | `https://<your-gateway>/v1` | `Authorization: Bearer <API_KEY>` | 支持同步与 SSE 流式；**NewAPI (`QuantumNous/new-api`)** 命中 `supported_imagine_models` 白名单时将 Gemini `inlineData` 拼为 Markdown `![image](data:...)` 写入 `message.content` / `delta.content`；**LiteLLM (`v1.77.0+`)** 统一对齐为 `message.images[]`（废除旧单数 `message.image`）；逆向中转站多返回 Markdown 远程链接 |

---

## 3.2 主流平台与模型模式总表

| 模式分类 | 代表模型 ID | 核心触发机制 | 典型响应载体 |
| :--- | :--- | :--- | :--- |
| **1. OpenRouter / Vercel AI Gateway / LiteLLM 标准化多模态 LLM Chat 协议** | • **OpenRouter（仅限 9 款图文双输出模型）**：Google Gemini / Nano Banana 全系 8 款（`google/gemini-nano-banana-3`、`gemini-nano-banana-2.1`、`gemini-3.1-flash-image(-preview)`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image(-preview)`、`gemini-2.5-flash-image`）+ `openai/gpt-5.4-image-2`（及 `openrouter/auto*`）<br>• **Vercel AI Gateway**：多模态生图 LLM（如 `google/gemini-3.1-flash-image-preview`、`google/gemini-2.5-flash-image`、`google/gemini-3-pro-image-preview`、支持生图的 GPT-5 变体）<br>• **LiteLLM (`v1.77.0+`)**：`gemini/*-image*` 等多模态模型 | • **OpenRouter**：必传顶层 `modalities: ["image", "text"]`（顺序不限；仅对上述 9 款多模态模型省略文本时可传 `["image"]`）+ 可选 `image_config`；**58 款纯图像模型（`output_modalities: ["image"]`，如 FLUX / Seedream / Riverflow / GPT Image 2.x / Recraft）调 Chat 必报 `400`/`404`，须走 `POST /api/v1/images`**<br>• **Vercel AI Gateway**：**必传顶层 `modalities: ["text", "image"]`**（Python SDK 用单层 `extra_body={"modalities": ["text", "image"]}`）；纯生图模型须走 `/v1/images/generations` 或 `/v1/images/edits`（注：`/v1/images/edits` 亦桥接了 `google/gemini-3.1-flash-image`，最多 16 图 Multipart 或 JSON `images: [{image_url}]`，不支持 `file_id` 与流式局部预览） | `choices[0].message.images[]`（流式：`choices[0].delta.images[]`），元素含 `image_url.url`（通常为 `data:image/...;base64,...`，部分聚合路由可能返回 `https://...`）；**注意**：多模态模型自主决定是否画图，即使开启 `modalities` 亦可能仅回纯文本而无 `images` 字段，客户端须判空兜底 |
| **2. OpenRouter 服务端生图工具（`openrouter:image_generation`，Beta）** | 外层为任意支持 Tool Calling 的文本/多模态 Chat LLM（如 `anthropic/claude-*`、`openai/gpt-5.*`、`deepseek/*`）；底层渲染默认 `"openai/gpt-image-2.6-flare"` | 请求传入 `tools: [{"type": "openrouter:image_generation", "parameters"?: {...}}]`；Chat Completions 外层工具循环用 **`stop_server_tools_when`**（条件数组）控制（注：顶层 `max_tool_calls` 仅在 `/api/v1/responses` OpenAPI 中显式声明，未列入 `ChatRequest` Schema）；**仅限 Global 主域名 `openrouter.ai`（`us.openrouter.ai` / `eu.openrouter.ai` 返回 `403`）** | • `/api/v1/chat/completions`：网关代执行生图并在 `choices[0].message.images[]`（流式 `delta.images[]`）返回图像，触发时附带 `usage.server_tool_use_details`<br>• 官方主推 `/api/v1/responses`：从 `output[]` 独立项 `type == "openrouter:image_generation"` 的 `result` 读取 Data URI，文本须**倒序**取最后一条 `message`<br>• **⚠️ 严禁从模型回复正文中提取 Markdown 图片链接**（主模型常编造 `![...](/mnt/data/0.png)` 沙盒虚拟占位路径） |
| **3. Gemini 原生模型转 OpenAI Chat 格式（NewAPI / 兼容网关转换）** | 默认内置白名单 7 款：`gemini-2.5-flash-image`、`gemini-3-pro-image(-preview)`、`gemini-3.1-flash-image(-preview)`、`gemini-2.0-flash-exp(-image-generation)`（**⚠️ 新模型如 `gemini-nano-banana-3`、`gemini-nano-banana-2.1`、`gemini-3.1-flash-lite-image` 默认未入白名单，须后台手动添加**） | **仅传 OpenAI `messages`（严禁按 `docs.newapi.ai` 错误导出 Schema 混传 `contents`）**；NewAPI `to_gemini_chat_req.go` **不读取 `modalities`**，仅当上游模型名精确命中后台 `gemini.supported_imagine_models` 时自动注入 `responseModalities = ["TEXT", "IMAGE"]`；生图参数走顶层驼峰 **`imageConfig`**（原样透传全部子键）或顶层 **`extra_body.google.image_config`**（仅拷贝 `aspect_ratio` 与 `image_size`，**且会整块覆盖顶层 `imageConfig`**） | NewAPI `to_oai_chat_resp.go` 固定将 `inlineData` 拼装为 Markdown `![image](data:image/png;base64,...)` 输出至字符串 `message.content` / `delta.content`；部分二开/聚合网关（如 LiteLLM）统一返回 `message.images[]` |
| **4. 第三方中转逆向/封装模式（ChatGPT/Sora 封装）** | `gpt-4o-image`、`gpt-4o-image-vip`、`sora_image` | 按普通聊天传 `messages`（可含参考图 `image_url`）；部分中转站同时支持 `/v1/images/generations` 与 `/v1/chat/completions` | 流式输出思考/进度文本，最终在 `message.content` / `delta.content` 中以 **Markdown 远程链接 `![...](https://...)`** 或 Base64 Markdown 返回 |
| **5. 第三方 Flux / Midjourney 对话封装模式** | `flux-pro`、`flux-kontext`、`mj_imagine`、`mj_fast` 等（各中转站自定义命名） | 以用户消息文本作 prompt（部分 MJ 封装支持在 prompt 末尾写 `--ar 16:9`、`--v 7` 等非标指令参数），或附带 `image_url` 垫图（注：在 Open WebUI 等客户端直连标准网关时，切勿将纯生图模型注册为普通 Chat 模型，否则误调 `/chat/completions` 会直接报 `400`） | `message.content` 中返回 Markdown 图片链接 `![...](https://...)` |

---

## 3.3 接口与全量参数表（标准字段 & 厂商扩展）

- **统一端点**：`POST /v1/chat/completions`（OpenRouter 为 `POST /api/v1/chat/completions`；Google Gemini OpenAI 兼容层为 `POST /v1beta/openai/chat/completions`）
- **Content-Type**：`application/json`

### 3.3.1 标准化核心请求参数

| 参数名 | 类型 | 必填/可选 | 枚举 / 取值范围 / 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | 必填（OpenRouter 语法上条件必填，生图场景必填） | 网关支持的对话生图模型 ID | 如 `google/gemini-3.1-flash-image-preview`、`google/gemini-nano-banana-3`、`openai/gpt-5.4-image-2`、`gpt-4o-image`、`sora_image` |
| `messages` | `array<object>` | 必填 | `role`: `"system" \| "developer" \| "user" \| "assistant" \| "tool"` | • **纯文生图**：`content` 为 `string`<br>• **图生图 / 多图编辑**：`content` 为多模态分片数组，支持多个 `{ "type": "text", "text": "..." }` 与 `{ "type": "image_url", "image_url": { "url": "https://... 或 data:image/png;base64,...", "detail"?: "auto" \| "low" \| "high" \| "original" } }`（**协议边界核实**：OpenAI 官方仅在第 4 章 **Responses API** `input_image.detail` 中收录了 `"original"`，**OpenAI 官方 `/v1/chat/completions` OpenAPI 标准枚举仍仅为 `"auto" \| "low" \| "high"`**；在 Chat Completions 下，`"original"` 属于 **OpenRouter 扩展枚举**——请求原始分辨率输入，遇不支持的上游自动降级为 `"high"`；NewAPI `dto.MessageImageUrl.Detail` 为普通字符串可原样透传） |
| `modalities` | `array<string>` | **条件必填（OpenRouter / Vercel AI Gateway / LiteLLM 生图必填）** | OpenRouter：`"text" \| "image" \| "audio"`；Vercel AI Gateway Chat：`"text" \| "image"` | • **OpenRouter**：支持 Chat 路由的 9 款多模态模型传 `["image", "text"]`（顺序不限；仅要图省略文本时传 `["image"]`；纯图像模型传 `["image"]` 调 Chat 会报错，须走 `POST /api/v1/images`）<br>• **Vercel AI Gateway**：多模态 LLM 生图**必须传 `["text", "image"]`**（Python SDK 用单层 `extra_body={"modalities": ["text", "image"]}`）<br>• **NewAPI 源码核实**：`GeneralOpenAIRequest` 虽保留了 `Modalities`（转发 OpenRouter 等上游时不被剥离），但 **NewAPI 原生 Gemini 转换器 `to_gemini_chat_req.go` 完全忽略 `modalities`**，仅凭后台 `gemini.supported_imagine_models` 模型白名单决定是否注入 `responseModalities = ["TEXT", "IMAGE"]` |
| `stream` | `boolean` | 可选 | `false`（默认）, `true` | 开启 SSE 流式返回；流式下需同时监听 `delta.content` 与 `delta.images`（注：NewAPI `docs.newapi.ai` 导出 JSON 漏写了流式 `text/event-stream` `chat.completion.chunk` 定义，且将非流式响应 `message.content` 误标为非空必填，实际运行时 `tool_calls` 允许 `content: null` 且完整支持标准 SSE） |
| `n` | `integer` | 可选 | 默认 `1` | 期望返回候选数（多数对话出图模型或中转站实际仅支持 `n=1`；**OpenRouter `ChatRequest` 不存在 `n` 参数**，批量多图 `n: 1–10` 请改用 `POST /api/v1/images`） |
| `temperature` / `top_p` / `seed` | `number` / `integer` | 可选（**Nano Banana 3 禁传**） | 依模型而定 | 影响文本改写与多模态采样随机性（**⚠️ 硬报错避坑**：Google 官方明确规定 **`gemini-nano-banana-3` 硬性拒绝 `temperature`、`topP`、`topK`、`seed`、`logprobs` 与 `responseMimeType`/`responseSchema`，传入直接返回 `HTTP 400`**；部分路由对 Nano Banana 2.1 显式传 `temperature` 或 `seed` 亦会报 `400`，调用时请完全省略） |
| `max_tokens` / `max_completion_tokens` | `integer` | 可选（**Gemini 生图禁传**） | 依模型而定 | **⚠️ 关键避坑**：Google 官方明确声明 **Nano Banana 全系生图模型不支持 `max_output_tokens`**（NewAPI `to_gemini_chat_req.go` 会将 `max_completion_tokens` 或 `max_tokens` 直接映射为 `generationConfig.maxOutputTokens`），调用 Gemini / Nano Banana 生图时**必须完全省略**这两个参数——传入不仅不会限制图像 token 计费，还会导致出图不完整或请求直接失败 |
| `user` / `safety_identifier` | `string` | 可选 | 字符串 | 终端用户标识（**NewAPI 避坑**：NewAPI `/v1/chat/completions` 默认会过滤剥离 `safety_identifier`，仅当后台渠道显式开启 `allow_safety_identifier` 时才向上游转发；未开启时建议同时携带 `user` 作为回退） |

### 3.3.2 主流网关 / 厂商扩展参数表

> **裸 HTTP、OpenAI Python SDK 与 JS/TS SDK `extra_body` 差异及 NewAPI 重编码（remarshal）陷阱**：
> 1. **真顶层扩展键**（如 OpenRouter / Vercel 的 `modalities`，OpenRouter 的 `image_config`、`stop_server_tools_when`、`provider`、`plugins`，以及 NewAPI 的顶层驼峰 `imageConfig`）：裸 HTTP JSON 直接写在**请求体顶层**；**OpenAI Python SDK** 通过**单层** `extra_body={"modalities": ["text", "image"], "image_config": ...}` 注入（发包时自动拍平至顶层）；**OpenAI JS/TS SDK** 直接将扩展键写在请求对象顶层（如 `chat.completions.create({ ..., modalities: ['text', 'image'] } as any)`，切勿包在 `extra_body` 内，否则 JS/TS SDK 会原样发送字面量 `"extra_body"` 键）。
> 2. **字面量 `"extra_body"` 容器键**（如 NewAPI `GeneralOpenAIRequest.ExtraBody` 绑定的 `json:"extra_body"`，以及 Google 官方 OpenAI 兼容层 REST 规范中的 `"extra_body"`）：裸 HTTP JSON **必须在顶层保留 `"extra_body": { "google": { ... } }` 外壳**（若直接拍平写成顶层 `"google"`，NewAPI 的 `req.ExtraBody` 为空，配置会被 **100% 静默丢弃**！）；**OpenAI Python SDK** 因单层 `extra_body` 会被拍平，**必须双层包裹**为 `extra_body={"extra_body": {"google": { ... }}}`；**OpenAI JS/TS SDK** 则直接传**单层** `extra_body: { google: { ... } }`。
> 3. **NewAPI `GeneralOpenAIRequest` 重编码剥离与双入口覆盖陷阱**：NewAPI 的 `GeneralOpenAIRequest` 仅显式声明了驼峰 `imageConfig`、`extra_body` 与 `modalities`，**未声明蛇形 `image_config`**！因此：① 通过 NewAPI 反代上游 OpenRouter `/chat/completions` 时，若渠道未开启请求体透传（`pass_through_body_enabled`），顶层蛇形 `image_config` 会在重编码时被**静默剥离**；② 对接 NewAPI 原生 Gemini 渠道时，**切勿同时传顶层 `imageConfig` 与 `extra_body.google.image_config`**——后者在 `to_gemini_chat_req.go` 中会重新序列化一个仅含 `aspectRatio` 和 `imageSize` 的字典并**整块覆盖** `imageConfig`，导致 `background`、`task` 等扩展字段丢失。

| 参数位置 / 名称 | 适用平台 | 类型 | 合法枚举 / 取值示例 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `tools` (`type: "openrouter:image_generation"`) | **OpenRouter（Server Tool，Beta）** | `array<object>` | `[{ "type": "openrouter:image_generation", "parameters"?: { "model"?: string, "aspect_ratio"?: string, "quality"?: string, "size"?: string, "background"?: string, "output_format"?: string, "output_compression"?: integer, "moderation"?: string } }]` | 使任意支持工具调用的文本/对话 LLM 在服务端自动调用生图引擎；`parameters.model` 省略时默认 **`"openai/gpt-image-2.6-flare"`**；**`parameters.size`（显式像素）严禁与 `aspect_ratio` 或 `resolution` 同传**（部分底层模型即使比例一致亦直报 `400`）；外层主请求的 `provider` 路由偏好**不会**透传至内部生图调用（但账号级与 Guardrail 级 ZDR/预算依然生效）；**仅限 Global 主域名 `openrouter.ai`**（`us` / `eu` 区域端点返回 `403`） |
| `stop_server_tools_when`（注：顶层 `max_tool_calls` 仅限 `/responses`） | **OpenRouter（Server Tool 循环控制）** | `array<object>` | `[{ "type": "step_count_is", "step_count": 5 }, { "type": "max_cost", "max_cost_in_dollars": 0.5 }]` | 控制 `openrouter:image_generation` 等服务端工具的外层停止条件（**OR 逻辑**，支持 `step_count_is` / `max_cost` / `max_tokens_used` / `has_tool_call` / `finish_reason_is` 5 类判据，触发时执行完挂起工具调用后再收尾生成自然语言回复）。**OpenAPI 核实**：服务端默认上限为 `30` 步，但顶层 `max_tool_calls` 仅在 `/api/v1/responses` Schema 中显式声明，`ChatRequest` 仅收录了 `stop_server_tools_when`（设置后覆盖默认步数上限） |
| `image_config.aspect_ratio` | **OpenRouter**（顶层对象，仅限 9 款 Chat 多模态生图模型） | `string` | 通用 10 比例 `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`, `"21:9"`；Gemini 3.1 / NB 2.1 & 3 扩展 `"1:4"`, `"4:1"`, `"1:8"`, `"8:1"`；`gpt-5.4-image-2` 另支持 `"auto"` | 仅对支持 `/chat/completions` 的 9 款多模态生图模型生效，不可与冲突的显式像素 `size` 同传 |
| `image_config.size` | **OpenRouter**（顶层对象，仅限 9 款 Chat 多模态生图模型） | `string` | 显式像素串，如 `"2048x1152"` | 主要适用于 `openai/gpt-5.4-image-2`（宽高均为 16 的倍数且长短边比 ≤ `3:1`；Gemini 模型会近似换算为最接近的档位与比例），**严禁与冲突的 `aspect_ratio` 同传**（注：FLUX.2 / Seedream / Riverflow 2.6 等纯生图模型的像素 `size` 须走 `POST /api/v1/images` 顶层传参） |
| `image_config.{quality, background, output_format, output_compression, moderation}` & 历史 `image_size` 注意 | **OpenRouter**（顶层对象，仅限 9 款 Chat 多模态生图模型） | `string` / `integer` | 如 `"quality": "high"`, `"background": "transparent"`, `"output_format": "png"`；Cookbook 向 Gemini 透传 `"image_size": "1K" \| "2K" \| "4K" \| "8K"` | • OpenAPI `ImageConfig` 的 `additionalProperties` 仅允许 `string \| number \| array`（**禁传嵌套对象**）；Riverflow 的 `font_inputs`（旧 `super_resolution_references` 已彻底移除）、Recraft 的 `style`/`controls`/`text_layout`、FLUX 的 `steps`/`guidance` **均不属于 Chat `image_config`**，必须走 `POST /api/v1/images` 的 `provider.options[provider_slug]`<br>• **分辨率档位避坑**：OpenRouter 现行规范统一以 `POST /api/v1/images` 顶层 `resolution`（`"512"`, `"1K"`, `"2K"`, `"4K"`, `"8K"`）为准；Chat 路由下虽有官方 Cookbook 向 Gemini 透传 `image_config.image_size`（`"1K"`–`"8K"`），但**严禁传非标缩写 `"0.5K"`**（Google 官方 512px 档位名为 `"512"` 且仅 `gemini-3.1-flash(-lite)-image` 支持，固定 1K 的 `gemini-2.5-flash-image` 不支持多档） |
| `provider.sort.partition` / `plugins[].id` | **OpenRouter（路由与插件 Schema 修正）** | `string` | `partition`: `"model"`（默认）\| `"none"`；Decisions Router `id`: `"jev-router"` | **OpenAPI 排雷**：① 旧顶层 `route` 已弃用，官方弃用注释误写为复数 `providers.sort.partition`，**真实字段路径为单数 `provider.sort.partition`**；② `JevRouterPlugin.id` 服务端运行时兼容 `"decisions-router"` 别名，但 OpenAPI 枚举与 Discriminator 仅放行 **`"jev-router"`**，强类型 SDK 请固定传 `"jev-router"` |
| `imageConfig`（裸 HTTP / JS SDK 顶层驼峰，Python SDK 单层 `extra_body`） | **NewAPI Gemini Chat 转换通道（推荐全功能入口）** | `object` | `{ "aspectRatio": "16:9", "imageSize": "2K", "background": "TRANSPARENT", "task": "UPSCALE" }` | 裸 HTTP 顶层直接传驼峰 `"imageConfig"`（Python SDK 传单层 `extra_body={"imageConfig": ...}`），NewAPI `to_gemini_chat_req.go` 第 25 行将该 `json.RawMessage` **原样无损透传**至上游 `generationConfig.imageConfig`（可携带 Nano Banana 3 新增的 `background`、`task` 等驼峰键；但不可与 `extra_body.google.image_config` 同传以免被覆盖；需硬遮罩 `Part.imageMetadata.referenceType` 时须改走开启透传的原生 `:generateContent`） |
| `extra_body.google.image_config`（裸 HTTP / JS SDK 单层 `extra_body`，Python SDK **双层** `extra_body`） | **NewAPI Gemini Chat 转换通道（仅限基础宽高比/档位）** | `object` | `{ "aspect_ratio": "16:9", "image_size": "2K" }` | 裸 HTTP 与 JS/TS SDK 写 `"extra_body": {"google": {"image_config": {"aspect_ratio": "16:9", "image_size": "2K"}}}`（Python SDK 须双层包裹 `extra_body={"extra_body": {"google": {"image_config": ...}}}`）；NewAPI `to_gemini_chat_req.go` **严格校验蛇形键名**（传 `imageConfig`、`aspectRatio`、`imageSize` 直接报错）且**仅拷贝 `aspect_ratio` 与 `image_size` 两项**，其余子键（如 `background`、`task`、`person_generation`）会被静默丢弃并覆盖顶层 `imageConfig`（Issue `#8586` / `#8588`） |
| `reasoning_effort` 与 `extra_body.google.{cached_content, thinking_config}` | **Google Gemini OpenAI 兼容层（Chat 文本/视觉理解）** | `string` / `object` | `reasoning_effort`: `"none"`（仅 2.5，映射预算 `0`）\| `"minimal"` \| `"low"` \| `"medium"` \| `"high"` \| `"xhigh"`（仅 `gemini-4-neon` / `hydrogen`） | **互斥铁律**：`reasoning_effort` 与 `extra_body.google.thinking_config` 功能重叠，**同一请求严禁同传**（Gemini 3 / 4 不可关闭思考，不支持 `"none"`）。Google 官方 `/v1beta/openai/chat/completions` **不支持生图**，且在 Chat 的 `extra_body.google` 中传 `safety_settings` 会报 `Unknown name "safety_settings"`；生图专属 `aspect_ratio` / `generation_config` / `safety_settings` / `tools`（`[{"google_search": {}}]`，**支持所有 Gemini 3 及更新代际模型**，原文档底表写“仅限 `gemini-3-pro-image-preview`”系旧版遗留未更新）在官方兼容层中均须调用第 1 章 `POST /v1beta/openai/images/generations` |
| `size` / `aspect_ratio` / `quality`（裸 HTTP / JS SDK 顶层，Python SDK 单层 `extra_body`） | **部分第三方中转站** | `string` | 如 `"1024x1024"`, `"16:9"`, `"hd"` | **非统一标准**：裸 HTTP 放顶层（Python SDK 经单层 `extra_body` 传入）；各中转站对 `gpt-4o-image` / `sora_image` / `flux` 的顶层字段透传规则不一，但无论何平台**显式像素 `size` 均切勿与 `aspect_ratio` 同传** |

### 3.3.3 标准多图参考 + 扩展配置请求示例（OpenRouter 格式）

```json
{
  "model": "google/gemini-3.1-flash-image-preview",
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "text", "text": "将图 1 的主角放入图 2 的赛博朋克雨夜街道中，保持角色服装不变。" },
        { "type": "image_url", "image_url": { "url": "https://example.com/character.png" } },
        { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,/9j/4AAQSkZJRg..." } }
      ]
    }
  ],
  "modalities": ["image", "text"],
  "image_config": {
    "aspect_ratio": "16:9",
    "image_size": "2K"
  },
  "stream": true
}
```

### 3.3.4 多轮连续对话改图：Assistant 历史图像回放、`thought_signature` 保活与跨模型清洗规范

在 `/v1/chat/completions` 下进行多轮连续图像编辑（或使用开启推理的 **Gemini 3 / 4 / Nano Banana** 模型）时，不同平台对历史 `assistant` 消息的图像载体、`thought_signature` 加密推理签名保活以及跨模型切换有严格约束，混用会导致历史图像丢失、上游报 `400 INVALID_ARGUMENT` 签名校验失败或撑爆后续模型上下文：

| 平台 / 网关 | 历史 `assistant` 图像回放格式 | Gemini 3+ / Nano Banana `thought_signature` 跨轮保活机制与切换禁忌 |
| :--- | :--- | :--- |
| **OpenRouter** | 必须在历史 `assistant` 消息中原样回传 **`images: [{ "type": "image_url", "image_url": { "url": "data:image/..." } }]`** 数组 | 调用开启推理的 Gemini 3+ / Nano Banana 生图模型时，**必须同时在历史 `assistant` 消息中原样保留并回传 `assistant.reasoning_details`**（流式须拼接保存 `delta.reasoning_details`），以便 OpenRouter 将底层 `thought_signature` 完整还原至下一轮请求 |
| **NewAPI（`QuantumNous/new-api`）** | **`dto.Message` 未声明 `images` 字段**（传入 `assistant.images[]` 会在反序列化时被**静默丢弃**！）；同一 Gemini 生图模型连续改图时，必须原样保留 `assistant.content` 字符串中的内联 Markdown **`![...](data:image/...;base64,...)`** | NewAPI `to_gemini_chat_req.go` 会自动从历史 `assistant.content` 扫描 `![...](data:...)` 还原为 Gemini `model` 角色的 `inlineData` 分片，并在后台 `gemini.function_call_thought_signature_enabled = true`（默认开启）时自动调用 **`AttachThoughtSignatureBypass`** 注入占位签名绕过强校验。<br>**⚠️ 跨模型切换爆炸预警（Issue `#3376`）**：若同一会话下一轮切换至 Claude / GPT / DeepSeek 等非 Gemini 模型，残留在 `assistant.content` 中的数兆 Base64 Markdown 会作为纯文本原样发给下游，直接撑爆上下文窗口或报错！**跨模型切换前客户端必须剥离或将内联 Data URI 替换为持久化 URL** |
| **Google 官方 OpenAI 兼容层（及原样透传网关）** | 官方 `/v1beta/openai/chat/completions` 本身不支持生图输出（多轮改图须走原生 `generateContent` 或 Interactions API `store: true`） | 在 `/v1beta/openai/chat/completions` 下对 Gemini 3+ 进行多轮推理或工具调用时，签名附着在响应 `message` / `tool_calls` 的扩展字段 **`extra_content.google.thought_signature`** 中；许多通用 OpenAI SDK 封装会自动剥离未知字段，未原样回传必报 `400 INVALID_ARGUMENT (missing a thought_signature)`。此外 **Google 官方限制 `gemini-nano-banana-3` 的 `thoughtSignature` 与早期 Gemini 生图模型不跨代兼容**，多轮改图严禁中途切换模型代际 |

---

## 3.4 响应格式与图像提取规范（4 种主流格式）

Chat Completions 对话出图在不同网关间存在 **4 种典型图像回传格式**，以下按**生产级客户端推荐解析优先级（格式 1 → 格式 4）**依次说明：

### 3.4.1 格式 1：扩展 `message.images` / 流式 `delta.images` 数组（OpenRouter / Vercel AI Gateway / LiteLLM 标准）

- **非流式**：`choices[0].message.images[]`（注：LiteLLM Proxy 自 `v1.77.0` 起已废除旧版单数 `message.image`，全面对齐至 `message.images[]` 数组）
- **流式 SSE**：`choices[0].delta.images[]`（通常在末尾或独立 chunk 中随 `chat.completion.chunk` 下发；OpenRouter 等待生图渲染期间会周期性发送 `: OPENROUTER PROCESSING` 等以 `:` 开头的 SSE 注释保活行，流式解析器必须忽略所有非 `data:` 开头的行；开启 `stream_options: {"include_usage": true}` 时中间 chunk 的 `usage` 为 `null`/`None`，须判空后读取）
- **OpenAPI / 强类型 SDK 与客户端解析器三大避坑**：
  1. **流式 `ChatStreamDelta` 漏声明 `images`**：尽管 OpenRouter 与 Vercel 运行时 SSE 均推送 `choices[].delta.images[]`，但 OpenRouter 官方 OpenAPI 的 `ChatStreamDelta` Schema **漏声明了 `images` 属性**（仅非流式 `ChatAssistantMessage` 包含 `images`），使用自动生成的 TypeScript / Go / Rust 强类型 SDK 消费流式 chunk 时需扩展类型或从原始 JSON 帧读取 `delta.images`。
  2. **切勿硬校验 `item.type === "image_url"` 或仅认 Base64 前缀**：OpenRouter OpenAPI 的 `ChatAssistantImages` 仅定义 `required: ["image_url"]`（**Schema 未声明 `type` 字段**，尽管运行时与 Vercel 通常附带 `"type": "image_url"`），且部分聚合网关可能返回远程 `https://...` URL（如 Cherry Studio Issue `#25121` 因只认 Base64 导致白屏）——解析器应直接读取 `item?.image_url?.url`，同时支持 `data:image/...` 与 `https://...`。
  3. **多模态无图纯文本正常分支**：多模态 LLM 开启 `modalities: ["text", "image"]` 后仍可能按语境仅回纯文本（`message.images` 缺省或为空数组），不可将无 `images` 直接视作接口异常。

```json
{
  "id": "gen-1765705200-abc",
  "object": "chat.completion",
  "model": "google/gemini-3.1-flash-image",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "这是为您生成的赛博朋克雨夜场景：",
        "images": [
          {
            "type": "image_url",
            "image_url": {
              "url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA..."
            }
          }
        ]
      },
      "finish_reason": "stop"
    }
  ]
}
```

- **流式 SSE `delta.images` 示例**（`stream: true`）：

```text
data: {"id":"gen-1765705200-abc","object":"chat.completion.chunk","model":"google/gemini-3.1-flash-image","choices":[{"index":0,"delta":{"role":"assistant","content":"这是为您生成的赛博朋克雨夜场景："},"finish_reason":null}]}

data: {"id":"gen-1765705200-abc","object":"chat.completion.chunk","model":"google/gemini-3.1-flash-image","choices":[{"index":0,"delta":{"images":[{"type":"image_url","image_url":{"url":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA..."}}]},"finish_reason":"stop"}]}

data: [DONE]
```

### 3.4.2 格式 2：多模态 `content` 分片数组（部分兼容网关 / SDK 封装）

`choices[0].message.content` 不为字符串，而是多模态对象数组（因此**必须先检测 `Array.isArray(content)`**，避免直接对数组跑正则抛出异常）：

```json
{
  "role": "assistant",
  "content": [
    { "type": "text", "text": "已为您生成海报：" },
    { "type": "image_url", "image_url": { "url": "data:image/png;base64,iVBORw0KGgo..." } }
  ]
}
```

### 3.4.3 格式 3：Markdown Data URI Base64（NewAPI / OneAPI Gemini 转换常见）

网关将上游 Base64 / `inlineData` 直接转为内联 Markdown 写入字符串型 `content`：

```markdown
![image](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...)
```

- **提取方式**：先确认 `typeof content === "string"`，再使用正则 `!\[[^\]]*\]\((data:image/[a-zA-Z0-9.+-]+(?:;[^;,)]+)*;base64,[A-Za-z0-9+/=]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)`（兼容可选 `charset` 等 MIME 参数及可选 Markdown 标题），按首个逗号拆分获取 MIME 类型与纯 Base64 数据。

### 3.4.4 格式 4：Markdown 远程图片链接（`gpt-4o-image` / `sora_image` / MJ / Flux 中转常见）

图像 URL 直接嵌在字符串型 `choices[0].message.content`（或流式拼接后的 `delta.content`）中：

```markdown
正在生成图像...
![Generated Image](https://cdn.example-relay.com/files/out_98a7bc.png)
```

- **提取方式**：确认 `typeof content === "string"` 后，正则匹配 `!\[[^\]]*\]\((https?://[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)`（兼容末尾可选标题，如 `![img](https://... "title")`）。

- **推荐客户端通用提取顺序**：`message.images` / `delta.images` → `Array.isArray(content)` 中的 `image_url` 分片 → 字符串 `content` 中的 Markdown `data:image/...;base64,...` → 字符串 `content` 中的 Markdown `https://...` 图片链接。

### 3.4.5 常见错误响应与异常处理

兼容网关普遍沿用 OpenAI 标准错误包裹结构：

```json
{
  "error": {
    "message": "Model does not support image generation via chat/completions; use /api/v1/images instead.",
    "type": "invalid_request_error",
    "code": "invalid_request"
  }
}
```

- **排查要点**：
  - `400 Bad Request` / `INVALID_ARGUMENT` 或配置静默失效：
    - **直连 Google 官方兼容层误调 `/chat/completions` 生图**：直连 `generativelanguage.googleapis.com/v1beta/openai/chat/completions` 调用 Gemini 生图模型会因未实现图像输出序列化而报 `INVALID_ARGUMENT`（须改调 `/v1beta/openai/images/generations` 或原生 `generateContent`）；或将 `reasoning_effort` 与 `extra_body.google.thinking_config` 同传、在 Chat `extra_body.google` 中误传 `safety_settings`。
    - **纯生图模型强走 `/chat/completions`**：对仅由专用图像接口服务的纯生图模型（OpenRouter 58 款纯图像模型、Vercel AI Gateway 的 `gpt-image-2` / `bfl/flux-*` / `spacexai/grok-imagine-image` / `recraft/*`，或 Open WebUI 中误注册为普通 Chat 模型的 FLUX 等）调用 `/chat/completions` 会直接报 `400`/`404`（注：改走 OpenRouter `POST /api/v1/images` 流式请求时，对 `supports_streaming: false` 的模型服务端会静默降级返回 `Content-Type: application/json` 单次响应体，客户端须先检查 `Content-Type` 再决定走 SSE 还是 JSON 解析）。
    - **多轮签名与历史回放失配**：OpenRouter 多轮改图遗漏回传 `assistant.reasoning_details`（或直连/透传网关剥离了 `extra_content.google.thought_signature`）导致 Gemini 3+ `thought_signature` 校验失败；将 `gemini-nano-banana-3` 的多轮会话中途切换至旧代 Gemini 生图模型；NewAPI 多轮改图误用 `assistant.images[]`（被 `dto.Message` 静默丢弃），或跨模型切换到 Claude/GPT 前未清洗 `assistant.content` 中的数兆 Base64 Markdown 导致上下文爆炸（Issue `#3376`）。
    - **NewAPI 转换与重编码陷阱**：新模型（如 `gemini-nano-banana-3`）尚未加入后台 `gemini.supported_imagine_models` 白名单导致漏注 `responseModalities` 不出图；误按 `docs.newapi.ai` 错误 Schema 在 `/v1/chat/completions` 混传 `contents`；同时传了顶层 `imageConfig` 与 `extra_body.google.image_config` 导致 `background`/`task` 被覆盖抹除；把 `extra_body.google` 拍平到了顶层 `google`；或通过 NewAPI 非透传反代 OpenRouter 时顶层蛇形 `image_config` 被剥离。
    - **模型参数禁令与尺寸冲突**：对 Gemini / Nano Banana 全系传入了禁用的 `max_tokens` / `max_completion_tokens`；对 `gemini-nano-banana-3` 传入了硬拒绝（400）的 `temperature` / `top_p` / `seed` / `response_format`；向固定 1K 的 `gemini-2.5-flash-image` 传 `image_size` 或误传非标缩写 `"0.5K"`；或将显式像素 `size` 与 `aspect_ratio` / `resolution` 同传。
  - `403 Forbidden`（OpenRouter 区域端点）：在 `us.openrouter.ai` 或 `eu.openrouter.ai` 上调用了仅限 Global 主域名的 `openrouter:image_generation` 服务端工具。
  - `finish_reason: "content_filter"`、空图回复或虚拟图片路径：安全审核拦截；调用 OpenRouter / Vercel AI Gateway / LiteLLM 多模态模型时漏传 `modalities: ["text", "image"]` 导致仅回复文本；或在使用 `openrouter:image_generation` 时误从正文解析了主模型编造的 `![...](/mnt/data/0.png)` 占位符。
  - **SSE 流式错误**：部分网关（如 OpenRouter / NewAPI）在 HTTP `200` 建流后中途失败时会推送含顶层 `"error"` 对象（且 `finish_reason: "error"`）的 `data:` chunk，解析器需显式检测 `chunk.error` 并中止当前流。

---

## 3.5 官方文档参考链接

- **OpenRouter 官方文档**
  - [OpenRouter Create Chat Completion API Reference](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion)（Chat Completions 完整请求/响应规范、`modalities`、`image_config`、`stop_server_tools_when` 与 `ChatAssistantImages`）
  - [OpenRouter Image Generation Guide (`POST /api/v1/images`)](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)（纯生图模型专用统一接口、尺寸规则与流式降级规范）
  - [OpenRouter Image Generation Server Tool (`openrouter:image_generation`)](https://openrouter.ai/docs/guides/features/server-tools/image-generation)（Beta 服务端生图工具、`parameters` 与独立工具输出项规范）
  - [OpenRouter Server Tools Overview](https://openrouter.ai/docs/guides/features/server-tools)（服务端工具循环控制 `stop_server_tools_when`、区域路由 `403` 矩阵与 `usage.server_tool_use_details`）
- **NewAPI / LiteLLM 官方文档与源码**
  - [NewAPI 官方文档](https://docs.newapi.ai/)（AI 模型接口 -> 聊天 / 图像 / Gemini 原生格式；[历史域名](https://docs.newapi.pro/)）
  - [NewAPI GitHub 仓库 (`QuantumNous/new-api`)](https://github.com/QuantumNous/new-api)（仓库与 Issue 统一归属 `QuantumNous/new-api`，Docker Hub 镜像为 `calciumion/new-api`；含 `relaykit/dto/openai_request.go`、`to_gemini_chat_req.go`、`to_oai_chat_resp.go` 与 `setting/model_setting/gemini.go` 源码）
  - [LiteLLM Gemini Image Generation Docs](https://docs.litellm.ai/docs/providers/gemini)（`v1.77.0+` `modalities: ["image", "text"]` 与 `choices[0].message.images` 标准化迁移说明）
- **Google Gemini OpenAI 兼容层官方文档**
  - [Google AI Studio OpenAI Compatibility](https://aistudio.google.com/docs/openai)（规范主入口；[ai.google.dev 镜像](https://ai.google.dev/gemini-api/docs/openai)，含 `/v1beta/openai/chat/completions` & `/images/generations`、`reasoning_effort` 与双层 `extra_body` 规范）
- **Vercel AI Gateway 官方文档**
  - [Vercel AI Gateway Chat Completions Image Generation Reference](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/image-generation)（多模态 LLM `POST /v1/chat/completions` 必填 `modalities: ["text", "image"]`、`message.images` / `delta.images` 与纯文本回退权威规范）
  - [Vercel AI Gateway OpenAI-Compatible Image Generation](https://vercel.com/docs/ai-gateway/modalities/image-generation/openai)（纯生图模型 `/v1/images/generations` & `/v1/images/edits` + `providerOptions` 分工规范）
  - [Vercel AI Gateway Docs](https://vercel.com/docs/ai-gateway)（统一鉴权与网关总览）

---

> [← 返回总目录](./README.md) · 上一章：[2. OpenRouter 图片接口](./02-openrouter.md) · 下一章：[4. Responses 图片工具](./04-responses-tool.md)
