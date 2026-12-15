> [← 返回总目录](./README.md) · 上一章：[1. OpenAI / NewAPI 标准 Images](./01-openai-newapi.md) · 下一章：[3. Chat Completions 对话出图](./03-chat-completions.md)

# 2. OpenRouter 图片接口

## 本章目录

- [2.1 厂商概览与 2026 双接口架构](#21-厂商概览与-2026-双接口架构)
- [2.2 OpenRouter 官方主流生图模型总表（实时 API 核实）](#22-openrouter-官方主流生图模型总表实时-api-核实)
- [2.3 逐接口请求协议与全量参数表](#23-逐接口请求协议与全量参数表)
- [2.4 OpenRouter 响应格式与计费错误处理](#24-openrouter-响应格式与计费错误处理)
- [2.5 OpenRouter 官方参考链接](#25-openrouter-官方参考链接)

---

## 2.1 厂商概览与 2026 双接口架构

OpenRouter 作为统一的多厂商 AI 路由网关，目前在官方 API 体系中提供 **四套生图接入路径**，并支持全球（`openrouter.ai`）与欧盟/美国区域锁定端点（`eu.openrouter.ai` / `us.openrouter.ai`）：

| 接口路径 | 适用定位 | 关键特征 |
| - | - | - |
| **`POST https://openrouter.ai/api/v1/chat/completions`** | **对话式多模态生图 / 改图**（OpenAI Chat 兼容格式） | **仅限 9 款原生图文双输出模型**（8 款 Google Gemini / Nano Banana + `openai/gpt-5.4-image-2`，外加 `openrouter/auto*` 路由器）；通过 `modalities`（`["image", "text"]` 或仅要图时传 `["image"]`）与 `image_config` 控制出图，在 `choices[0].message.images[]` 返回 Base64 Data URL；适合多轮视觉对话编辑及基于 Chat SDK 的客户端 |
| **`POST https://openrouter.ai/api/v1/images`**<br>兼容别名：**`POST /api/v1/images/generations`**<br>异步作业：`POST /api/v1/images/jobs` + `GET /api/v1/images/jobs/{jobId}` | **专用统一生图 / 改图接口**（2026 官方主推，原生兼容 OpenAI `client.images.generate`） | **关键约束**：**全部 58 款纯图像输出模型（`output_modalities: ["image"]`，如 FLUX、Seedream、Riverflow、GPT Image 2.x、Recraft、Grok Imagine、Qwen Image 等）`endpoints` 仅为 `["/api/v1/images"]`，必须调用 `POST /api/v1/images`（或 `/api/v1/images/generations`）**，调 `/chat/completions` 会直接报不支持错误。提供完整归一化参数、响应头 `X-Generation-Id` + `X-Provider-Name`、原生 SSE 流与严格“全成功或零计费（All-or-Nothing）”语义 |
| **`POST https://openrouter.ai/api/v1/batches`**<br>管理：`GET /batches` · `GET /batches/{id}` · `GET /batches/{id}/results` · `POST /batches/{id}/cancel` · `DELETE /batches/{id}` | **大批量离线异步文生图**（Batch API，24h 窗口） | `endpoint` 须传 `"/v1/images/generations"`，模型需具备 `:batch` 变体（OpenAI / Gemini 享 **50% 折扣**，`x-ai/grok-imagine-image-2.0:batch` 为 **0% 折扣**）；仅限纯文本生图（T2I）与 Global 主域名；产出 `/api/v1/batches/media/...` 下 **24 小时有效**图片 URL（批次元数据保留 30 天），支持 HMAC-SHA256 签名 Webhook 回调 |
| **服务端生图工具 `openrouter:image_generation`**（跨 `/responses`、`/chat/completions`、`/messages`）<br>+ **`POST /api/v1/responses` 原生双模式** | **Agent 工具调用生图 & Responses 多模态出图** | • `tools: [{"type": "openrouter:image_generation", "parameters": {...}}]` 可在三大对话/响应端点让任意文本 LLM 自动调用生图（仅限 Global 主域名，默认 `openai/gpt-image-2.6-flare`）<br>• `/api/v1/responses` 同时支持直接传 `modalities: ["text", "image"]` + `image_config` 多模态生图，以及 OpenAI 原生扁平工具 `{"type": "image_generation", ...}` |

### 2.1.1 鉴权与请求头

| Header | 必填 | 说明 |
| - | - | - |
| `Authorization` | **条件必填（推理 / 作业 / 批处理 / 自检必填）** | `Bearer <OPENROUTER_API_KEY>`。**免鉴权例外**：4 个公开目录发现接口（`GET /api/v1/images/models`、`GET /api/v1/images/models/{author}/{slug}/endpoints`、`GET /api/v1/models`、`GET /api/v1/endpoints/zdr`）实测均无需携带 `Authorization` 头即可返回 `200 OK`（OpenAPI 规范顶层全局 `security` 属误标；但 `GET /api/v1/key`、`GET /api/v1/tools`、异步轮询与全部生图/批处理接口均强制要求鉴权） |
| `Content-Type` | **POST 必填** | `application/json`（`GET` 模型发现与作业轮询请求无需携带） |
| `HTTP-Referer` | 否 | 应用站点 URL（如 `https://myapp.com`）；**应用归因与排行榜展示必填** |
| `X-OpenRouter-Title`（兼容旧名 `X-Title`） | 否 | 应用在排行榜与统计面板中的显示名称（需配合 `HTTP-Referer` 使用；`localhost` 调试时二者须同传） |
| `X-OpenRouter-Categories` | 否 | 最多 2 个逗号分隔的应用市场分类（生图推荐 `image-gen`；另有 `creative-writing`, `video-gen`, `cli-agent` 等） |
| `X-OpenRouter-App-Visibility` | 否 | 传 `hidden` 可在首次登记新应用时隐藏于公开榜单（仅保留私有分析） |
| `X-OpenRouter-Metadata` | 否 | 传 `enabled`（兼容旧名 `X-OpenRouter-Experimental-Metadata`）可在 **4 条文本/对话路由**（`/api/v1/chat/completions`、`/api/v1/completions`、`/api/v1/responses`、`/api/v1/messages`，含 `403` 护栏拦截响应）中注入 `openrouter_metadata` 路由详情。**注：不适用于 `POST /api/v1/images`**——Images API 改由响应头 **`X-Generation-Id`** 与 **`X-Provider-Name`** 返回生成 ID 及实际服务供应商（可调 `GET /api/v1/generation?id=<id>` 查询扣费明细） |
| `x-session-id` | 否 | ≤ 256 字符（若请求体同时传入 `session_id` 字段，以请求体字段覆盖该请求头）。**跨接口行为差异**：仅在文本/对话接口（`/chat/completions`、`/responses`、`/messages`）中兼作**供应商粘性路由键（sticky routing key，最大化缓存命中）**与可观测性分组；在专用 **`POST /api/v1/images` 与 `/images/jobs` 中仅用于 Broadcast 与私有日志分组，不参与供应商粘性路由，亦绝不发往上游** |

### 2.1.2 动态能力与模型发现接口

1. **`GET https://openrouter.ai/api/v1/images/models`（公开免鉴权）**：返回全部统一 Images API 支持的模型（实时目录 67 款模型 Slug；若有免费层级图像模型，会以带 `:free` 后缀的独立条目直接列在该列表中——截至 `2026-12-15` 实时目录为 0 款 `:free` 图像模型，**不可**对未列出的基础模型自行拼接 `:free`），给出每个模型的 `architecture`、`supported_parameters`、`supports_streaming`、`input_modalities`/`output_modalities`（Models V2 格式）以及 per-endpoint 链接。
   - **能力描述器类型注意**：顶层 `supported_parameters` 使用 `enum` / `range` / `boolean` 三种描述器；但同一对象内 Models V2 的 `input_modalities[].supported_inputs` 与 `output_modalities[0].supported_parameters` 还广泛使用了 **`integer`**（如 `seed`、`n`、`output_compression`、`references`）和 **`unknown`**（如 MiniMax H3、Riverflow V2.6 Pro、HY-Image 3.5 的 `size`）。
   - **目录未声明字段避坑**：`supported_parameters.size` 在全量 67 款模型中仅上述 4 款模型显式声明（顶层为 `boolean`、V2 层为 `unknown`），而官方尺寸表明确支持显式像素 `size` 的 OpenAI GPT Image、FLUX.2、Seedream、Qwen Image、Microsoft MAI、Recraft（T2I）以及支持 `markup`/`frame_count`/`frame_duration_ms` 的 `gpt-image-2.6-*` 均未在 `supported_parameters` 中列出这些键——客户端**不可**仅凭 `supported_parameters.size == null` 禁用显式像素输入。
2. **`GET https://openrouter.ai/api/v1/images/models/{author}/{slug}/endpoints`（公开免鉴权）**：返回该模型每个上游供应商端点的**精确参数子集**、`input_image_role`（`"edit"` 表示原图变换编辑，`"reference"` 表示引导新图生成）、`allowed_passthrough_parameters`（可用于 `provider.options[provider_slug]` 的白名单键）、`provider_slug`、`provider_tag` 与分档 `pricing[]`（计费单位 `unit` 含 `image`、`megapixel`、`token` 及按次固定附加费 **`request`**）。
3. **`GET https://openrouter.ai/api/v1/models`（公开免鉴权）**：通用模型目录。**默认过滤与特殊条目拆解**：不传 `output_modalities` 时默认等价于 `output_modalities=text`，会排除全部 58 款纯图像输出模型，但默认结果中仍包含 **14 条声明含 `image` 输出的记录**——拆解后实际仅为 **9 款常规可交互图文双输出生图模型**（8 款 Google Gemini / Nano Banana + `openai/gpt-5.4-image-2`），其余 5 条为 **2 款 `:batch` 专属批处理变体**（`gemini-nano-banana-2.1:batch`、`gemini-3.1-flash-lite-image:batch`，`endpoints` 仅为 `["/api/v1/batches"]`）与 **3 个 `openrouter/auto*` 动态路由器**（`openrouter/auto`、`auto-code`、`auto-beta`，其 `pricing.prompt` / `completion` 为 **`"-1"` 哨兵字符串**，表示按实际命中下游模型动态计费，客户端解析浮点数价格排序或展示时**必须特殊过滤负值**）；显式传 `?output_modalities=image` 返回全部 77 条含图像输出能力的条目（58 款纯生图 + 9 款多模态生图 + 7 款 `:batch` 变体 + 3 个 `auto` 路由器）；传 `?region=eu|us` 可按区域合规可用性筛选。
4. **`GET https://openrouter.ai/api/v1/endpoints/zdr`（公开免鉴权） & `GET https://openrouter.ai/api/v1/key`（需 Bearer 鉴权）**：前者列出启用零数据留存（ZDR）资格的上游端点（命中此类端点时 `response_format: "url"` 会静默降级为 `b64_json`）；后者用于自检当前 API Key 的余额上限、已用额度、预算列表（`budgets` / `effective_budget`）与免费模型日配额。
   - **⚠️ ZDR 与 `Allow Safety Retention` 关键合规避坑**：OpenRouter 将数据策略分为 `ZDR`、`Safety Retention`（如 Google Vertex 最多保留 90 天风控审查数据，**不满足严格零留存**）与 `Retention and Training` 三档。**企业账号**开启 ZDR 时默认执行严格 **`ZDR only`**；但**所有自助（self-serve）账号开启 ZDR（含请求传 `provider.zdr: true`）时默认启用 `Allow Safety Retention`**，仍会路由至 Safety Retention 端点（`/api/v1/endpoints/zdr` 亦包含此类端点）。非企业用户若需严格零留存，必须在隐私设置或 Guardrail 中手动切为 **`ZDR only`**（将 `allow_safety_retention_google` 与 `allow_safety_retention_other` 设为 `false`）。

### 2.1.3 区域路由端点（In-Region Routing）与图像合规约束

- **区域锁定 Base URL**：除全球主域名 `https://openrouter.ai/api/v1` 外，支持欧盟 **`https://eu.openrouter.ai/api/v1`** 与美国 **`https://us.openrouter.ai/api/v1`**。
- **套餐门槛与失败闭合（Fail-Closed）**：仅限 **Business / Enterprise** 套餐访问 `eu.` / `us.` 区域主机；非合规套餐或目标区域无可用端点时直接拒绝请求（严格失败闭合，绝不跨区回退）。
- **区域域名锁定 vs Guardrail `allowed_data_regions` 入口限制**：直连 `eu.` / `us.` 主机将请求解密、路由与共享上游推理强制锁定在对应司法辖区；而 Guardrail 中的 `allowed_data_regions`（枚举值 `"global"` → `https://openrouter.ai`、`"europe"` → `https://eu.openrouter.ai`、`"us"` → `https://us.openrouter.ai`；**注意欧盟在 Guardrail 中写作 `"europe"`，与模型查询参数 `region=eu` 不可混用**）**并非在全球主域名内部筛选上游处理区域**，而是**限制受该护栏约束的请求允许从哪个 OpenRouter 入口域名进入**——例如设为 `["europe"]` 时，发往全球主域名 `openrouter.ai` 的请求会在路由与推理前直接被 **`403 Forbidden`** 拦截，强制调用方必须直连 `eu.openrouter.ai`。
- **生图区域覆盖与功能限制**：通过 `GET /api/v1/models?region=eu|us&output_modalities=image` 实测，`region=us` 当前提供 **3 款**平台共享生图模型（`google/gemini-3.1-flash-image`、`black-forest-labs/flux.2-max`、`black-forest-labs/flux.2-flex`），而 `region=eu` 平台共享生图模型为 **0 款**（欧盟区生图须配置指向欧盟上游端点的 **Regional BYOK** 自有密钥并在 Key 的 `Provider agreement -> Data region` 中显式声明对应区域）。在区域域名下提交 `POST /api/v1/images/jobs` 时，响应中的 **`polling_url` 会自动固定（pin）为该区域域名**；而服务端工具 `openrouter:image_generation` 与批处理 `/api/v1/batches` **仅限 Global 主域名**（在 `eu`/`us` 主机调用会返回 `403` / 报错拒绝）。

---

## 2.2 OpenRouter 官方主流生图模型总表（实时 API 核实）

> **关于端点路由边界与 `modalities` 的核心规则（高频踩坑）**：
> - **9 款原生图文双输出模型（同时支持 `POST /api/v1/images` 与 `POST /api/v1/chat/completions` / `/responses` / `/messages`）**：`GET /api/v1/models?output_modalities=image` 中 `endpoints` 包含 `"/api/v1/chat/completions"` 的真实生图模型**仅有 9 款**——即 **Google Gemini / Nano Banana 全系 8 款** + **OpenAI `gpt-5.4-image-2`**（外加 3 个 `openrouter/auto*` 路由器及历史 `gpt-5-image*`）。走 Chat Completions 时通常传 **`modalities: ["image", "text"]`**（同时输出文本与图像），仅需图像无需文字说明时亦可对该 9 款模型传 `modalities: ["image"]`。
> - **58 款纯图像输出模型（`endpoints` 100% 仅为 `["/api/v1/images"]`，严禁走 Chat 路由）**：包括 **FLUX 全系**、**Seedream 全系**、**Riverflow 全系**、**OpenAI `gpt-image-2` / `2.5-*` / `2.6-*`**、**Recraft 全系**、**Grok Imagine**、**Qwen Image**、**Microsoft MAI**、**Tencent HY**、**MiniMax H3**、**Krea**、**Meta Muse** 在内的全部 58 款纯图像模型**均不支持 `/api/v1/chat/completions`**。必须直接调用 **`POST /api/v1/images`**（或 `/api/v1/images/generations`）；若沿用 2025 早期做法将其发往 `/api/v1/chat/completions` 并传 `modalities: ["image"]`，网关会直接拒绝并返回 `400`/`404`（*"No endpoints found that support the requested output modalities"*，系 LiteLLM / SillyTavern / Open WebUI 社区最常见的迁移报错）。

### 2.2.1 Google Gemini / Nano Banana 系列（`output_modalities: ["image", "text"]`，支持 Images + Chat）

| OpenRouter Model ID | 支持端点 / Chat `modalities` | 图像输入/编辑（参考图上限） | 支持的分辨率 / 比例与核心能力 | 定价参考与透传参数（USD） |
| - | - | - | - | - |
| `google/gemini-nano-banana-3` | `Images` + `Chat` (`["image", "text"]`) | 支持（0–14 张） | `n: 1`；`resolution`: `1K, 2K, 4K, 8K`；`aspect_ratio`: 14 种（含 `1:4, 4:1, 1:8, 8:1, 21:9`）；支持 `background` (`auto/transparent/opaque`) | 输入文本 `$1.50/M`、输出文本 `$7.50/M`；输出图 `$30/M` token（`$0.00003/token`）；仅 AI Studio 端点支持透传 `cachedContent`（Vertex 端点无透传项） |
| `google/gemini-nano-banana-2.1` *(+ `:batch`)* | `Images` + `Chat` (`["image", "text"]`) | 支持（0–14 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 14 种（含超宽/超长） | 输入文本 `$1.50/M`、输出文本 `$7.50/M`；输出图 `$30/M` token（`:batch` 半价）；仅 AI Studio 端点支持透传 `cachedContent` |
| `google/gemini-3.1-flash-image`<br>`google/gemini-3.1-flash-image-preview` *(Nano Banana 2)* | `Images` + `Chat` (`["image", "text"]`) | 支持（0–14 张） | `n: 1`；`resolution`: **`512, 1K, 2K, 4K`**；`aspect_ratio`: 14 种（含 `1:4, 4:1, 1:8, 8:1, 21:9`） | 输入文本 `$0.50/M`、输出文本 `$3.00/M`；输出图 `$60/M` token；透传：`cachedContent` |
| `google/gemini-3.1-flash-lite-image` *(+ `:batch`)* | `Images` + `Chat` (`["image", "text"]`) | 支持（0–14 张） | `n: 1`；`resolution`: `1K`；`aspect_ratio`: 14 种 | 输入文本 `$0.25/M`、输出文本 `$1.50/M`；输出图 `$30/M` token（`:batch` 半价）；透传：`cachedContent` |
| `google/gemini-3-pro-image`<br>`google/gemini-3-pro-image-preview` *(Nano Banana Pro)* | `Images` + `Chat` (`["image", "text"]`) | 支持（0–14 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 10 种（`1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9`）；支持 `reasoning` | 标准端点输入文本 `$2.00/M`、输出文本 `$12.00/M`、输入图 `$2.00/M`、输出图 `$120/M` token；**注：`google-ai-studio/global/flex` 半价端点（输入图 `$1.00/M`、输出图 `$60/M`）仅存在于预览版 `gemini-3-pro-image-preview`**（GA 版无 Flex 端点）；透传：`cachedContent` |
| `google/gemini-2.5-flash-image` *(Nano Banana 初代)* | `Images` + `Chat` (`["image", "text"]`) | 支持（0–3 张） | `n: 1`；`aspect_ratio`: 10 种（无多档 `resolution`，固定 1K 档） | 输入文本 `$0.30/M`、输出文本 `$2.50/M`、输入图 `$0.30/M`；输出图 `$30/M` token（仅 Vertex 端点）；透传：`cachedContent` |

### 2.2.2 OpenAI GPT Image 系列

| OpenRouter Model ID | 支持端点 / Chat `modalities` | 图像输入/编辑（参考图上限） | 支持的参数与核心能力 | 定价与透传参数（`provider.options.openai`） |
| - | - | - | - | - |
| `openai/gpt-5.4-image-2` | **`Images` + `Chat` (`["image", "text"]`)** | 支持（0–16 张，亦支持 `file` 输入） | 流式 `stream: true`；`n: 1–10`；`aspect_ratio`: 11 种；显式像素 `size`（16 倍数，最大长宽比 3:1）；`quality`: `auto/low/medium/high`；`background`: `auto/opaque`（**不支持 `transparent`**）；`output_format`: `png/jpeg/webp`；`output_compression` | 输入文本 **`$8.00/M`**（缓存读取 **`$2.00/M`**）、输出文本 `$15.00/M`；输入图 `$8.00/M`、输出图 `$30.00/M` token；透传：`moderation` |
| `openai/gpt-image-2.6-sunburst` *(+ `:batch`)*<br>`openai/gpt-image-2.6-flare` *(+ `:batch`)* | **仅 `POST /api/v1/images`** *(+ `:batch`)* | 支持（0–16 张，支持 **`markup`** 透明标注覆盖层编辑） | 流式 `stream: true`；`n: 1–10`；`aspect_ratio`: 15 种（含 `3:1, 1:3`）；显式像素 `size`；`quality`: `auto/low/medium/high/xhigh/max`；`background`: `auto/transparent/opaque`；`output_format`: `png/jpeg/webp` + **`gif` 动图**（OpenAI 上游严格限制 `frame_count` `2–16`、默认 `9`，`frame_duration_ms` `20–2000`、默认 `200`；`output_compression`；**注：OpenRouter 端点当前未暴露 `svg` 输出**） | `/images/.../endpoints` 细项：`input_text` **`$5.00/M`**、`input_image` **`$8.00/M`**、`output_image` **`$30.00/M`** token（注：`/api/v1/models?output_modalities=image` 顶层 `pricing.prompt` 统一显示为 `$8.00/M`、缓存读 `$2.00/M`）；透传：`moderation`, `complexity` |
| `openai/gpt-image-2.5-sunburst` *(+ `:batch`)*<br>`openai/gpt-image-2.5-flare` *(+ `:batch`)* | **仅 `POST /api/v1/images`** *(+ `:batch`)* | 支持（0–16 张） | 流式 `stream: true`；`n: 1–10`；`aspect_ratio`: 15 种；显式像素 `size`；`quality`: `auto..max`；`background`: 含透明；`output_format`: `png/jpeg/webp`；`output_compression` | 同 2.6 系列（`/endpoints` 输入文本 `$5.00/M`、输入图 `$8.00/M`、输出图 `$30.00/M`；`/models` 顶层 `prompt` 显示 `$8.00/M`）；透传：`moderation` |
| `openai/gpt-image-2` *(⚠️ 已弃用，2027-02-10 停服)* | **仅 `POST /api/v1/images`** | 支持（0–16 张） | 流式 `stream: true`；`n: 1–10`；`aspect_ratio`: 15 种；显式像素 `size`；`quality`: `auto/low/medium/high`；OpenRouter 端点当前仅暴露 `background: auto/opaque`；`output_format`: `png/jpeg/webp`；`output_compression` | 同上（`/endpoints` 输入文本 `$5.00/M`、输入图 `$8.00/M`、输出图 `$30.00/M`；`/models` 顶层 `prompt` 显示 `$8.00/M`）；透传：`moderation`；上游计划于 **2027-02-10** 下线，请迁移至 `gpt-image-2.6-*` |
| *历史模型：`openai/gpt-5-image` / `openai/gpt-5-image-mini`* | 历史 `Chat` (`["image", "text"]`) | 支持 | 2025 年多模态模型（400K 上下文），在 2026 年底实时目录中已被 `gpt-5.4-image-2` 与 `gpt-image-2.x` 迭代替代 | 见历史账单 |

> **OpenAI GPT Image 尺寸特别提醒**：`resolution` 参数对 OpenAI GPT Image 系列**无效**（会被忽略）；仅传 `aspect_ratio` 时，非正方形比例长边固定为 `1536px`（如 `16:9` → `1536x864`），而 `1:1` 特例映射为 `1024x1024`。如需更高像素（如 `2048x1152`），须显式传 `size` 且**不可**与冲突的 `aspect_ratio` 同传（否则返回 `400`），并建议显式设置 `quality`（省略时默认 `auto`）。

### 2.2.3 Black Forest Labs FLUX 系列（`output_modalities: ["image"]`，仅 `POST /api/v1/images`）

| OpenRouter Model ID | 支持端点 | 图像输入/编辑（参考图上限） | 支持的参数与核心能力 | 定价与透传参数（`provider.options[slug]`） |
| - | - | - | - | - |
| `black-forest-labs/flux-3-1-image` | 仅 `POST /api/v1/images` | 支持（0–10 张；单图 `min_edge: 256`, `max_pixels: 16MP`） | `n: 1`；`resolution`: `1K, 1.5K, 2K, 2.5K, 3.5K, 4K`；`aspect_ratio`: 16 种（含 `7:5, 5:7, 9:21, 21:9, auto`）；`quality`: **仅接受 `low`（fast 模式）或 `high`（quality 模式，默认）**，传其他值返回 `400`；`output_format`: `jpeg/png`；拒绝显式 `size`（400） | 按档计费：`low` `$0.0075`–`$0.055`/图，`high` `$0.015`–`$0.14`/图；透传（`black-forest-labs`）：`safety_tolerance`, `grounding`, `version`, `bounding_boxes`, `mask` |
| `black-forest-labs/flux-3-image` | 仅 `POST /api/v1/images` | 支持（0–10 张；单图 `min_edge: 256`, `max_pixels: 16MP`） | `n: 1`；`resolution`: `768, 1K, 1.5K, 2K, 4K`；`aspect_ratio`: 16 种；拒绝显式 `size`（400） | `$0.041`(768) / `$0.048`(1K) / `$0.07`(1.5K) / `$0.10`(2K) / `$0.607`(4K)；透传（`black-forest-labs`）：`safety_tolerance`, `grounding`, `version` |
| `black-forest-labs/flux-3-image-klein` | 仅 `POST /api/v1/images` | 支持（0–10 张；单图 `min_edge: 256`, `max_pixels: 16MP`） | `n: 1`；`resolution`: `768, 1K, 1.5K, 2K, 4K`；`aspect_ratio`: **16 种**（含 `7:5, 5:7, 9:21, 21:9, auto`）；`output_format`: `jpeg/png`；支持 `seed`；拒绝显式 `size`（400） | **`$0.008`(768) / `$0.009`(1K) / `$0.011`(1.5K) / `$0.014`(2K) / `$0.036`(4K)**；透传（`black-forest-labs`）：**`safety_tolerance`, `steps`** |
| `black-forest-labs/flux.2-max` | 仅 `POST /api/v1/images` | 支持（0–8 张） | `n: 1`；`aspect_ratio`: 9 种；支持显式 `size`（16 倍数，≤ 4 MP；注：`supported_parameters.size` 未显式声明）；`output_format`: `png/jpeg`；`seed` | 输出 `$0.07/MP`；透传（`black-forest-labs/us-3`）：`steps`, `guidance`, `safety_tolerance`, `disable_pup` |
| `black-forest-labs/flux.2-pro` | 仅 `POST /api/v1/images` | 支持（0–8 张） | `n: 1`；`aspect_ratio`: 10 种（含 `4:5`）；支持显式 `size`（≤ 4 MP；`supported_parameters.size` 未声明）；`output_format`: `png/jpeg`；`seed` | 输出 `$0.03/MP`；透传（`black-forest-labs`）：`steps`, `guidance`, `safety_tolerance`, `disable_pup` |
| `black-forest-labs/flux.2-flex` | 仅 `POST /api/v1/images` | 支持（0–8 张） | `n: 1`；`aspect_ratio`: 9 种；支持显式 `size`（≤ 4 MP；`supported_parameters.size` 未声明）；`output_format`: `png/jpeg`；`seed` | 输入/输出各 `$0.06/MP`；透传（`black-forest-labs/us-3`）：`steps`, `guidance`, `safety_tolerance`, `prompt_upsampling` |
| `black-forest-labs/flux.2-klein-4b` | 仅 `POST /api/v1/images` | 支持（0–4 张） | `n: 1–10`；`aspect_ratio`: 9 种；支持显式 `size`（≤ 4 MP；`supported_parameters.size` 未声明）；`output_format`: `png/jpeg/webp`；`output_compression`；`seed` | **双供应商计费与透传不同**：<br>• **BFL（`black-forest-labs`）**：输出 **`$0.014/MP`**，透传 `steps`, `guidance`, `safety_tolerance`<br>• **AkashML（`akashml`）**：复合计费 **`$0.014/图` + `$0.001/MP` + 输入图 `$0.001/张`**，无透传参数（`[]`） |

### 2.2.4 ByteDance Seedream 系列（`output_modalities: ["image"]`，仅 `POST /api/v1/images`）

| OpenRouter Model ID | 支持端点 | 图像输入/编辑（参考图上限） | 支持的参数与核心能力 | 定价与透传参数（`provider.options.seed`） |
| - | - | - | - | - |
| `bytedance-seed/seedream-5-5` | 仅 `POST /api/v1/images` | 支持（0–10 张） | `n: 1`；`resolution`: `1K, 1.5K, 2K`；`aspect_ratio`: 18 种（含手机长屏 `9:19.5, 9:20, 9:21`）；`output_format`: `png/jpeg`；`background`: `auto/transparent/opaque`（透明底仅配 `png`）；支持显式 `size`（`supported_parameters.size` 未声明） | 标准 **`$0.02`/图**、高分 `high_resolution` **`$0.035`/图**、超高分 `ultra_high_resolution` **`$0.079`/图**，输入图 **`$0.008`/张**；透传：**`layer_decomposition`**, **`layer_decomposition_options`**（开启 `layer_decomposition: true` 时**必须**传 `layer_decomposition_options: {"max_images": 2..16}` 且顶层 `n` 须为 `1` 或省略；返回 `z_index: 0` 底图 + 透明拆解层及 `0–1000` 归一化坐标框） |
| `bytedance-seed/seedream-5-0-pro` | 仅 `POST /api/v1/images` | 支持（0–14 张） | `n: 1`；`resolution`: `1K, 1.5K, 2K`；`aspect_ratio`: 18 种；`output_format`: `png/jpeg`；`background`: 含透明；`seed`；支持显式 `size` | 标准 `$0.045`/图（高分 `high_resolution` `$0.09`/图），输入图 `$0.003`/张（实时 `/endpoints` 核实未开放 `layer_decomposition` 透传，需图层拆解请用 `seedream-5-5`） |
| `bytedance-seed/seedream-5-0-lite` | 仅 `POST /api/v1/images` | 支持（0–14 张） | `n: 1–4`；`resolution`: `2K, 4K`；`aspect_ratio`: 18 种；`output_format`: `png/jpeg`；`seed`；支持显式 `size` | `$0.035`/图（输入图免费） |
| `bytedance-seed/seedream-5-0-flash` | 仅 `POST /api/v1/images` | 支持（0–14 张） | `n: 1`；`resolution`: `1K, 1.5K, 2K`；`aspect_ratio`: 18 种；`output_format`: `png/jpeg`；`background`: 含透明；支持显式 `size` | **`$0.018`/图**（输入图免费；实时 `/endpoints` 核实未开放 `layer_decomposition` 透传） |
| `bytedance-seed/seedream-4.5` | 仅 `POST /api/v1/images` | 支持（0–14 张） | `n: 1–10`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 18 种；`seed`；支持显式 `size`；默认无水印 | `$0.04`/图（输入图免费） |

### 2.2.5 Sourceful Riverflow 系列（`output_modalities: ["image"]`，仅 `POST /api/v1/images`）

| OpenRouter Model ID | 支持端点 | 图像输入/编辑（参考图上限） | 支持的参数与核心能力 | 定价与透传参数（`provider.options.sourceful`） |
| - | - | - | - | - |
| `sourceful/riverflow-v2.6-pro` | 仅 `POST /api/v1/images` | 支持（0–10 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 11 种；`output_format`: `png/jpeg/webp`；`background`: 含透明；**支持显式像素 `size`**（不可与 `resolution`/`aspect_ratio` 同传）；内置推理规划 | `$0.13`(1K) / `$0.15`(2K) / `$0.17`(4K)；透传：**`font_inputs`**（注：全系已移除旧版 `super_resolution_references`） |
| `sourceful/riverflow-v2.5-pro` | 仅 `POST /api/v1/images` | 支持（0–10 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 9 种；`output_format`: `png/jpeg/webp`；`background`: 含透明；拒绝显式像素 `size`（400） | `$0.13`(1K) / `$0.15`(2K) / `$0.17`(4K)；透传：`font_inputs` |
| `sourceful/riverflow-v2.5-fast` | 仅 `POST /api/v1/images` | 支持（0–4 张） | `n: 1`；`resolution`: `1K, 2K`；`aspect_ratio`: 9 种；**⚠️ 避坑**：实时 `/endpoints` 当前 `output_format` **仅暴露 `["jpeg"]`**（因不支持 `png`/`webp`，传 `background: "transparent"` 实际不可用；需透明底请改用 `v2.5-pro` 或 `v2.6-pro`） | `$0.019`(1K) / `$0.021`(2K)；透传：`font_inputs` |
| `sourceful/riverflow-v2-pro` | 仅 `POST /api/v1/images` | 支持（0–10 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 9 种；拒绝显式像素 `size`（400） | `$0.15`(1K/2K) / `$0.33`(4K)；自定义字体 `input_font` `$0.03`/个；参考图 `input_reference` `$0.20`/张；透传：`font_inputs` |
| `sourceful/riverflow-v2-fast` | 仅 `POST /api/v1/images` | 支持（0–4 张） | `n: 1`；`resolution`: `1K, 2K, 4K`；`aspect_ratio`: 9 种；拒绝显式像素 `size`（400） | `$0.02`(默认/1K) / `$0.04`(2K)（实时 `/endpoints` 未单列 4K 档价）；字体 `$0.03`/个；参考图 `$0.20`/张；透传：`font_inputs` |
| *历史预览版：`riverflow-v2-max-preview` / `standard-preview` / `fast-preview`* | 历史版本 | 支持 | 早期 V2 预览标识，已由上述 `v2-pro` / `v2-fast` / `v2.5` / `v2.6` 正式版接替 | — |

### 2.2.6 OpenRouter 其他厂商全量生图模型汇总（均 `output_modalities: ["image"]`，仅 `POST /api/v1/images`）

> **模型计数口径说明**：2.2.1–2.2.6 汇总对应 `GET /api/v1/images/models` 实时目录中的 **67 款模型 Slug**（若有免费图像模型上线，会作为带 `:free` 后缀的独立条目出现在该接口中；截至 `2026-12-15` 为 0 款，不可自行对任意基础 Slug 追加 `:free`）。

| 厂商 | OpenRouter Model IDs | 输入参考图 | 核心特性、实时定价与透传参数（`provider.options[slug]`） |
| - | - | - | - |
| **Recraft**（18 款） | `recraft/recraft-v4.1` / `-pro` / `-vector` / `-pro-vector` / `-utility` / `-utility-pro` / `-flash` / `-flash-v2`；`recraft/recraft-v4-styles` / `recraft-v4-styles-pro` / `recraft-v4-styles-vector` / `recraft-v4-styles-pro-vector`；`recraft/recraft-v4` / `-pro` / `-vector` / `-pro-vector`；`recraft/recraft-v3`；`recraft/recraft-v2` | V4/V4.1/V3/Utility: 0–1 张；V4 Styles 4 款: **1–10 张必填**（所有支持参考图的端点均要求 `min_edge: 256`）；Flash/V2: 仅文本 | `n: 1–6`；12 种比例；文生图支持显式 `size`（图生图忽略，`supported_parameters.size` 未声明）；`-vector` 后缀支持 `output_format: "svg"`；`recraft-v4.1-utility*` 去背景等纯工具调用可省略 `prompt`。<br>• **全量单价（每张）**：`v4.1` / `v4.1-utility` **`$0.035`**；`v4.1-pro` / `v4.1-utility-pro` **`$0.21`**；`v4` / `v3` **`$0.04`**；`v4-pro` **`$0.25`**；`v4-vector` / `v4.1-vector` **`$0.08`**；`v4-pro-vector` / `v4.1-pro-vector` **`$0.30`**；`v4.1-flash` / `v4.1-flash-v2` **`$0.007`**；`v2` **`$0.022`**；`v4-styles` / `-pro` / `-vector` / `-pro-vector` 为 **`$0.035` / `$0.10` / `$0.05` / `$0.12`**（另收每次固定附加费 **`input_reference: $0.005/request`**）。<br>• **实时 `/endpoints` 透传 `provider.options.recraft`**：**V3 + V4 主模型 4 款 + V4.1 主模型 4 款 + V4.1 Utility 2 款（共 11 款）**均开放 **`["style", "controls", "text_layout"]`**（具体可接受的 `style` 枚举仍受上游各代模型规则校验）；**`recraft-v2`** 为 **`["style", "controls"]`**；真正移除了 `style` 与 `text_layout`（**仅剩 `["controls"]`**）的只有 **`recraft-v4.1-flash` 与 `recraft-v4.1-flash-v2`**；**`recraft-v4-styles*` 4 款**专属透传为 **`["style_id", "style_match", "controls", "random_seed"]`** |
| **xAI Grok Imagine** | `x-ai/grok-imagine-image-2.0` *(+ `:batch`)* | 0–5 张 | `resolution`: `1K, 2K`（实时 `/endpoints` 已核实不含 `1.5K`）；`aspect_ratio`: 16 种；`quality`: `low/medium/auto`；`n: 1–10`；拒绝显式像素 `size`（400）；定价 `low` `$0.04`(1K)/`$0.06`(2K)、`medium` `$0.06`(1K)/`$0.08`(2K) + `$0.01`/输入图（**⚠️ 注意：`x-ai/grok-imagine-image-2.0:batch` 批处理为 0% 折扣，与实时单价相同**，无 OpenAI/Gemini 的 50% 半价优惠） |
| **Qwen Image** | `qwen/qwen-image-3-pro`, `qwen/qwen-image-3`, `qwen/qwen-image-2.1-pro`, `qwen/qwen-image-2.1-turbo` | 3 系列 0–3 张；2.1 系列 0–10 张 | `resolution`: `1K, 2K`；`n: 1–6`；支持 `seed` 与显式 `size`（`supported_parameters.size` 未声明）；定价（`alibaba` 端点）：**`3-pro`** `$0.04`(1K)/`$0.075`(2K) + 输入图 `$0.003`/张；**`3`** `$0.03`/图(1K/2K) + 输入图 `$0.003`/张；**`2.1-pro`** `$0.046`/图（输入图免费）；**`2.1-turbo`** `$0.0184`/图（输入图免费） |
| **Tencent HY** | `tencent/hy-image-v3.5-preview`, `tencent/hy-world-2.1-panorama` | HY 3.5: **0–20 张**；HY World: 仅文本 | `n: 1`；HY 3.5 支持 `1K, 1.5K, 2K, 4K`、13 种比例与显式 `size`（256–8192 px，≤ 16MP，`supported_parameters.size` 已声明）；HY World 输出 360° 等距柱状全景图；两款均按输出图像 token 计费：**`$1.60/M` token** |
| **Microsoft MAI** | `microsoft/mai-image-2.7`, `microsoft/mai-image-2.7-flash`, `microsoft/mai-image-2.6`, `microsoft/mai-image-2.6-flash` | 0–5 张 | 8 种比例；`n: 1`；支持显式 `size`（超限自动钳制，`supported_parameters.size` 未声明）；2.7 系列支持 `background: opaque/transparent`；按 token 计费（输入文本 / 输入图 / 输出图）：**`2.7`** `$5.00/M` / `$8.00/M` / **`$34.00/M`**；**`2.7-flash`** `$1.75/M` / `$2.50/M` / **`$10.00/M`**；**`2.6`** `$5.00/M` / `$8.00/M` / **`$38.00/M`**；**`2.6-flash`** `$1.75/M` / `$2.50/M` / **`$19.00/M`**；透传 `provider.options.azure`: `web_grounding` |
| **MiniMax** | `minimax/minimax-h3-image`, `minimax/minimax-h3-image-highspeed` | 0–16 张 | `resolution`: `1K, 2K, 4K`；24 种比例；`n: 1–10`；**`output_format`: `jpeg/png/webp`**；支持显式像素 `size`（`supported_parameters.size` 已声明；**与 `resolution` / `aspect_ratio` 严格互斥**，同传返回 `400`）；按 token 计费（`h3-image`：输入文本 `$2.30/M`、输入图 `$1.50/M`、输出图 `$3.80/M`；`highspeed`：输入文本 `$2.30/M`、输入图 `$3.00/M`、输出图 `$7.60/M`）；透传 `provider.options.minimax`: `disable_prompt_enhanced` |
| **Krea** | `krea/k3-edit`, `krea/krea-2-large`, `krea/krea-2-medium`, `krea/krea-2-medium-turbo` | `k3-edit`: **1–8 张必填**；Krea 2: 0–1 张 | 不接受 `n` 参数；支持 `seed` 与 `resolution`（`k3-edit`: `1K, 2K`；`krea-2-*`: `1K`）。透传 `provider.options.krea`：<br>• `k3-edit`（5 项）：`preserve_references`, `skip_prompt_expansion`, `thinking_mode`, `regions`, `regional_edit`（输出 `$0.03`[1K]/`$0.06`[2K] + 输入图 `$0.02`[1K]/`$0.07`[2K] + 高思考附加费 `$0.02/request`）<br>• **`krea-2-{large,medium,medium-turbo}`（8 项）**：**`image_style_references`, `moodboards`, `styles`, `creativity`, `intensity`, `complexity`, `movement`, `strength`**（基础/style_references/moodboards 分档价：`large` `$0.06`/`$0.065`/`$0.07`，`medium` `$0.03`/`$0.035`/`$0.04`，`medium-turbo` `$0.015`/`$0.0175`/`$0.02`） |
| **Meta** | `meta/muse-image` | 0–10 张 | **支持原生流式 `stream: true`**；27 种比例；`n: 1–10`；`output_format`: `png/jpeg/webp`；`$0.01`/图；透传 `provider.options.meta`: `reasoning_strength`, `tool_enablement` |

---

## 2.3 逐接口请求协议与全量参数表

### 2.3.1 接口一：Chat Completions 生图接口（`POST /api/v1/chat/completions`）

#### 完整请求参数表

| 参数名 | 类型 | 必填 | 说明 |
| - | - | - | - |
| `model` | string | **条件必填（生图必填）** | OpenAPI `ChatRequest.required` 仅强制要求 `["messages"]`（当传入 `models` 列表、引用 Preset 或走账户默认/`openrouter/auto` 文本路由时语法上可省略），但**生图场景须显式指定目标生图 Model ID**（如 `google/gemini-3.1-flash-image-preview`、`openai/gpt-5.4-image-2`） |
| `models` | string[] | 否 | 备用回退模型列表（配合 `route: "fallback"`） |
| `messages` | array | **是** | 标准对话消息数组：<br>• **文生图**：`{"role": "user", "content": "A futuristic city at sunset"}`<br>• **图生图 / 图像编辑**：`content` 传多模态数组，包含 `{"type": "text", "text": "..."}` 与 `{"type": "image_url", "image_url": {"url": "https://... 或 data:image/png;base64,...", "detail": "auto\|low\|high\|original"}}`（注：`detail: "original"` 为 OpenRouter 扩展，请求原始分辨率输入） |
| `modalities` | string[] | **生图必填** | 控制响应输出模态（支持枚举 `"text"`, `"image"`, `"audio"`）：<br>• **`["image", "text"]`**：推荐写法，用于支持 Chat 路由的 **9 款原生图文双输出模型**（Google Gemini / Nano Banana 全系 8 款 + `openai/gpt-5.4-image-2`），可同时返回说明文本与图像<br>• **`["image"]`**：对上述支持 Chat 路由的多模态模型仅请求图像、省略文本输出（**⚠️ 避坑**：FLUX、Seedream、Riverflow、GPT Image 2.x、Recraft、Grok Imagine、Qwen Image 等全部 58 款纯图像模型 `endpoints` 仅为 `["/api/v1/images"]`，**不支持** `/chat/completions`，传 `modalities: ["image"]` 调 Chat 会报 `400`/`404` 不支持错误） |
| `image_config` | object | 否 | 透传给支持 Chat 路由的多模态生图模型的配置字典（OpenAPI `ImageConfig` 定义 `additionalProperties` 为 `string \| number \| array`，已文档化子字段详见下方专表） |
| `stream` | boolean | 否（默认 `false`） | 开启 SSE 流式输出；网关实时 SSE 数据帧通过扩展字段 `choices[0].delta.images[]` 下发图像（**注**：OpenAPI `ChatStreamDelta` Schema 未建模 `images` 属性，使用基于 OpenAPI 强类型生成的 SDK 时需从原始 JSON chunk 读取） |
| `provider` | object | 否 | 路由偏好控制：`only`, `order`, `ignore`, `sort`（枚举 **`price` / `throughput` / `latency` / `exacto`**，或传对象 `ProviderSortConfig: {by, partition}`）, `allow_fallbacks`, `zdr`, `data_collection` (`allow`/`deny`), `require_parameters` 等 |
| `seed` | integer | 否 | 随机种子，用于复现（依赖上游模型支持） |
| `n` | — | **不支持** | **核实结论**：OpenRouter `ChatRequest` OpenAPI 规范中**不存在 `n` 参数**；Chat Completions 单次调用通常仅返回 1 组回复。若需单次生成多图（`n: 1–10`），请使用专用接口 `POST /api/v1/images` 或客户端并发请求 |
| `reasoning` / `reasoning_effort` | object / string | 否 | 推理型生图模型（如 Gemini 3 Pro Image、Nano Banana 3、GPT-5.4 Image 2）可配置推理强度/预算（多轮连续改图须在历史 `assistant` 消息中原样回传 `images[]` 与 `reasoning_details`） |
| `user` / `session_id` / `trace` | string / object | 否 | 终端用户隔离标识（上游哈希防封号）、会话粘性路由键（≤ 256 字符，Chat 接口会将同 `session_id` 粘性路由至同一供应商以命中缓存）与 Broadcast 追踪元数据 |

#### `image_config` 子字段详表（仅限支持 `/chat/completions` 的 9 款多模态生图模型）

> OpenRouter OpenAPI 将 `ImageConfig` 定义为开放的 `additionalProperties: string | number | array` 对象（官方 `ImageGenerationServerToolConfig` 与 Cookbook 明确列出的标准键为 `aspect_ratio`, `quality`, `size`, `background`, `output_format`, `output_compression`, `moderation`）。**注意**：Riverflow 的 `font_inputs`（旧版 `super_resolution_references` 已移除）、Recraft 的 `style`/`controls`/`text_layout`/`style_id`、FLUX 的 `steps`/`guidance` 等纯生图模型专有参数**不属于 Chat `image_config`**，必须走 `POST /api/v1/images` 的 `provider.options[provider_slug]`（见 `2.3.2`）：

| 子字段 | 类型 | 适用 Chat 多模态生图模型 | 枚举 / 格式与兼容性说明 |
| - | - | - | - |
| `aspect_ratio` | string | Google Gemini / Nano Banana 全系、`openai/gpt-5.4-image-2` | 通用核心 10 比例：`1:1`, `2:3`, `3:2`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`, `21:9`；Gemini 3.1 / Nano Banana 2.1 & 3 扩展支持 `1:4`, `4:1`, `1:8`, `8:1`；`gpt-5.4-image-2` 支持 11 种（含 `auto`） |
| `quality` | string | `openai/gpt-5.4-image-2` | `auto`（默认）, `low`, `medium`, `high` |
| `size` | string | `openai/gpt-5.4-image-2`（及 Gemini 近似转换） | 显式像素尺寸如 `"2048x1152"`（16 的倍数，长短边比 ≤ `3:1`；不可与冲突的 `aspect_ratio` 同传） |
| `background` | string | `google/gemini-nano-banana-3`、`openai/gpt-5.4-image-2` | `gemini-nano-banana-3` 支持 `auto`, `transparent`, `opaque`；`gpt-5.4-image-2` 仅支持 `auto`, `opaque` |
| `output_format` / `output_compression` / `moderation` | string / int | `openai/gpt-5.4-image-2` | 输出编码（`png`/`jpeg`/`webp`）、有损压缩比（`0`–`100`）、审核严格度（`auto`/`low`） |
| *分辨率档位兼容注意（`resolution` vs 历史 `image_size`）* | string | Google Gemini 3 / 3.1 / Nano Banana 系列 | **规范变更提醒**：现行 OpenRouter 官方文档与 OpenAPI 已统一以专用接口 `POST /api/v1/images` 的顶层 **`resolution`**（枚举 **`512`, `1K`, `2K`, `4K`, `8K`**）作为唯一标准分辨率档位参数，全量现行规范中**不再文档化 `image_size` 或 `"0.5K"`**。尽管早期 `@openrouter/ai-sdk-provider` 等社区 Chat 封装曾向 Gemini Chat 路由透传 `image_config.image_size`（`"1K"` / `"2K"` / `"4K"`），但传非标缩写（如 `"0.5K"` 代替 `"512"`）易触发上游参数不匹配或被静默忽略；**凡需精确控制 `512`–`8K` 分辨率档位，官方推荐优先调用 `POST /api/v1/images` 并传 `resolution`** |

#### Chat Completions 请求示例（图生图 + 官方标准 `image_config`）

> 纯文生图时，仅需将 `messages[0].content` 简化为纯文本字符串（如 `"content": "A futuristic city at sunset"`）即可。

```json
{
  "model": "openai/gpt-5.4-image-2",
  "modalities": ["image", "text"],
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "text", "text": "将该照片转为赛博朋克雨夜霓虹风格" },
        {
          "type": "image_url",
          "image_url": { "url": "https://example.com/photo.jpg", "detail": "high" }
        }
      ]
    }
  ],
  "image_config": {
    "aspect_ratio": "16:9",
    "quality": "high"
  },
  "stream": false
}
```

---

### 2.3.2 接口二：OpenRouter 统一 Images API（`POST /api/v1/images`、兼容别名 `/api/v1/images/generations` 及异步 Jobs）

> **双路径挂载与响应头说明**：统一 Images API 同时挂载于 **`POST https://openrouter.ai/api/v1/images`** 与 OpenAI SDK 原生兼容路径 **`POST https://openrouter.ai/api/v1/images/generations`**（可直接用 OpenAI 官方 SDK `client.images.generate(...)` 调用，请求/响应 Schema 完全一致；区域路由下对应 `https://eu.openrouter.ai/api/v1/...` 与 `https://us.openrouter.ai/api/v1/...`）。无论缓冲还是流式响应，成功响应头均成对携带 **`X-Generation-Id`**（账单与调试生成 ID）与 **`X-Provider-Name`**（实际服务该生图请求的上游供应商名称）。

#### `POST /api/v1/images`（及 `/api/v1/images/generations`）全量请求参数表

| 参数名 | 类型 | 必填 | 默认值 | 详细说明与枚举 |
| - | - | - | - | - |
| `model` | string | **是** | — | 模型 Slug（严格取自 `GET /api/v1/images/models` 返回条目；仅当该接口显式列出 `:free` 条目时才可使用 `:free`） |
| `prompt` | string | **条件必填（纯图像工具除外）** | — | 提示词。OpenAPI `ImageGenerationRequest.required` **仅包含 `["model"]`**（不含 `prompt`）：常规文生图/图生图必填（传入时须满足 `minLength: 1`），但去背景等**无提示词纯图像工具模型**（如 `recraft/recraft-v4.1-utility`、`recraft/recraft-v4.1-utility-pro`）可省略 `prompt`，仅传 `input_references` 执行处理 |
| `n` | integer | 否 | `1` | 单次生图上限 `1`–`10`；仅支持单图的供应商在 `n > 1` 时会报错拒绝 |
| `resolution` | string | 否 | 模型默认 | 归一化分辨率档位枚举：**`512`, `768`, `1K`, `1.5K`, `2K`, `2.5K`, `3.5K`, `4K`, `8K`**（不同厂商映射为各自具体像素；OpenAI GPT Image 忽略此项） |
| `aspect_ratio` | string | 否 | `auto` / 模型默认 | 归一化比例全枚举（28 项）：**`1:1`, `1:2`, `1:3`, `1:4`, `1:8`, `2:1`, `2:3`, `3:1`, `2.35:1`, `3:2`, `3:4`, `4:1`, `4:3`, `4:5`, `5:2`, `5:4`, `5:7`, `7:5`, `8:1`, `9:16`, `16:9`, `9:19.5`, `19.5:9`, `9:20`, `20:9`, `9:21`, `21:9`, `auto`**（超出模型子集时可能被钳制或拒收） |
| `size` | string | 否 | `null` | 便捷简写：可传档位（如 `"2K"`）或显式像素（如 `"2048x2048"`）。接受显式像素的供应商（如 OpenAI、FLUX.2、Seedream、Qwen、MAI、Recraft T2I、Riverflow 2.6、MiniMax、HY 3.5 等）将其视为权威值，**若与 `resolution` / `aspect_ratio` 同时传入返回 `400`**；xAI、FLUX 3 全系与 Sourceful V2/V2.5 拒绝显式像素（400）。**注**：`GET /api/v1/images/models` 中仅 MiniMax H3、Riverflow 2.6 Pro、HY 3.5 声明了 `supported_parameters.size`，其余支持显式 `size` 的模型在目录中均未列出该键 |
| `quality` | string | 否 | 模型默认 | 枚举：`auto`, `low`, `medium`, `high`, `xhigh`, `max`（`flux-3-1-image` 仅允许 `low`/`high`） |
| `output_format` | string | 否 | 模型默认 | 枚举：`png`, `jpeg`, `webp`, `svg`（仅矢量模型，UTF-8 Base64 编码于 `b64_json`）, `gif`（仅动图模型如 `gpt-image-2.6-*`） |
| `frame_count` | integer | 否 | — | GIF 动图帧数（OpenRouter 统一接口协议壳范围 `2`–`64`，**实际合法上限以上游模型约束为准**，如 `openai/gpt-image-2.6-*` 上游严格限制 `2`–`16`、默认 `9`，仅 `output_format: "gif"` 且支持动图模型有效） |
| `frame_duration_ms` | integer | 否 | — | GIF 每帧展示时长（`20`–`2000 ms`，OpenAI 2.6 默认 `200 ms`） |
| `background` | string | 否 | `auto` | 枚举：`auto`, `transparent`（需配合 `png`/`webp` 等支持 Alpha 通道格式）, `opaque` |
| `output_compression` | integer | 否 | `100` | `0`–`100`，仅 `jpeg` / `webp` 有效（OpenAI 等在 `png` 下传入可能报错） |
| `seed` | integer | 否 | 随机 | 确定性随机种子（视供应商支持） |
| `response_format` | string | 否 | **`b64_json`** | • `b64_json`（默认）：内联 Base64 字节<br>• `url`（推荐）：存入 OpenRouter 存储并返回 **24 小时有效**的签名下载 URL（响应含 `expires_at`）。**静默降级规则**：开启 `stream: true`、调用方启用任何请求级/护栏级 ZDR、**或者路由命中的上游端点自身属于 ZDR 零数据留存端点（即使调用方完全未开启 ZDR，可通过 `GET /api/v1/endpoints/zdr` 预查）**，以及存储不可用时，均不会落盘而会自动静默降级返回 `b64_json`（客户端必须兼容读取 `data[i].b64_json`） |
| `stream` | boolean | 否 | `false` | 开启原生 SSE 渐进流（由 `supports_streaming: true` 的 7 款模型支持：OpenAI `gpt-image-2*` / `gpt-5.4-image-2` 共 6 款 + `meta/muse-image`；**不支持 `output_format: "gif"`**，且**切勿传入 `partial_images`**——OpenRouter 对 OpenAI 流式请求会自动注入 `partial_images: 2`，但当前上游 `gpt-image-2*` 系列实际仅推送最终 `image_generation.completed` 事件而无中间预览帧）。SSE 协议亦支持通过 `image_generation.text_chunk` 流式下发 `"svg"` 等文本型图像片段（当前 Recraft `-vector` 矢量端点均声明 `supports_streaming: false`，传 `stream: true` 时会自动回退返回普通 `application/json` 缓冲响应） |
| `input_references` | object[] | 否 | `null` | 图生图 / 多参考图编辑数组（常规上限 16 张，HY 3.5 可达 20 张），每项为 `{"type": "image_url", "image_url": {"url": "https://... 或 data:image/...;base64,..."}}`。<br>*重要限制*：HTTP(S) URL 必须允许**多次 GET**（OpenRouter 可能先拉取头部检查尺寸，一次性预签名 URL 请改用 Base64 Data URL）；不支持传 `bbox` 位置参数 |
| `markup` | object | 否 | `null` | 与首张参考图等尺寸的透明 PNG 涂鸦/箭头标注层（结构同 `input_references` 单项），用于局部标注引导编辑（`openai/gpt-image-2.6-*` 支持） |
| `provider` | object | 否 | `null` | 路由偏好与上游专有透传：<br>• **路由筛选**：`only`, `order`, `ignore`（**使用 `/endpoints` 返回的 `provider_tag`** 锁定或排除特定部署，如 `"google-ai-studio"`、`"black-forest-labs/us-3"`；`provider_tag: null` 表示不支持按供应商锁定）、`sort`（**`price` / `throughput` / `latency` / `exacto`**，或对象 `{by, partition}`）、`allow_fallbacks`、`zdr`、`data_collection` (`allow`/`deny`)<br>• **专有参数透传 `options`**：**以 `/endpoints` 返回的 `provider_slug` 为键名**透传 `allowed_passthrough_parameters` 白名单字段（非白名单键会被网关静默丢弃），常见如 `provider.options.sourceful.font_inputs`（`[{font_url, text}]`，最多 2 项）、`provider.options.recraft.{style, controls, text_layout, style_id, style_match, random_seed}`、`provider.options.openai.{moderation: "auto"\|"low", complexity}`、`provider.options["black-forest-labs"].{steps, guidance, safety_tolerance}`（`flux.2-max`/`flex` 键名为 `"black-forest-labs/us-3"`）、`provider.options.seed.{layer_decomposition, layer_decomposition_options}`、`provider.options.azure.web_grounding` |
| `user` / `session_id` / `trace` | string / object | 否 | `null` | 终端用户标识（≤ 256，哈希后发往上游）、会话分组标识（覆盖 `x-session-id` 头；**注：Images API 中仅用于 Broadcast 与私有日志分组，不参与供应商粘性路由，亦绝不发往上游**）与可观测性追踪元数据 |

#### 统一 Images API 最小请求示例（`POST /api/v1/images`）

```json
{
  "model": "openai/gpt-image-2.6-sunburst",
  "prompt": "A minimalist glass conservatory bathed in dawn light, crisp architectural photography",
  "aspect_ratio": "16:9",
  "quality": "high",
  "output_format": "png",
  "response_format": "url",
  "n": 1,
  "provider": {
    "options": {
      "openai": { "complexity": "medium" }
    }
  }
}
```

#### 异步作业端点：`POST /api/v1/images/jobs` & `GET /api/v1/images/jobs/{jobId}`
- 请求体与 `POST /api/v1/images` 相同，但**强制以签名 URL 交付**（`response_format` 视为 `url`），且**请求体大小上限低于同步 `POST /api/v1/images`**，因此以下情况会直接返回 `400 Bad Request` 拒绝：`stream: true`、任意 ZDR 设置（含 `provider.zdr`、账号/护栏 ZDR 或目标模型仅剩 ZDR 端点无法落盘）、账号未启用存储 URL、启用 Seedream 图层拆解（`layer_decomposition`）、或**携带体积较大的内联 Base64 `input_references` 参考图**（异步作业传参请改用公网可多次访问的 HTTPS 图片 URL，或改调同步 `POST /api/v1/images`）。
- 提交成功返回 `HTTP 202`：`{"id": "gen-img-...", "generation_id": "...", "status": "pending", "polling_url": "https://openrouter.ai/api/v1/images/jobs/gen-img-..."}`。**区域路由固定规则**：若通过 `eu.openrouter.ai` 或 `us.openrouter.ai` 提交作业，返回的 `polling_url` 会自动固定（pin）在对应的区域域名上，轮询时须原样访问该区域 `polling_url`。
- 轮询 `GET /api/v1/images/jobs/{jobId}`（即 `polling_url`，须带 `Authorization` 头），作业 `status` 字段严格按 **`pending` → `in_progress` → `completed` | `failed`** 四态流转（无 `queued` 或 `processing` 状态）：`completed` 时返回 `urls[]`（免 Key 即可下载，需视同敏感凭据保管）、`expires_at` 及**可选的** `usage`（部分已完成作业可能不含 `usage`）；`failed` 时返回顶层 **`error` 字符串（`string`，非对象，保留 24 小时可查）**。运行满 15 分钟触发超时取消（客户端仍应继续轮询至落入 `completed` 或 `failed` 终态）；完成结果保留至 24 小时或 `expires_at` 较早者。

---

### 2.3.3 接口三：Batch API 批量异步生图（`POST /api/v1/batches`）

Batch API 面向大批量离线纯文生图（T2I）任务，单次 JSON 请求体最大支持 **200 MB**（流式解析），**仅限 Global 主域名 `https://openrouter.ai/api/v1`**（不支持 `eu` / `us` 区域域名）。

#### 批处理全生命周期端点一览

| HTTP 方法与路径 | 状态码 / 参数 | 功能与特殊边界说明 |
| - | - | - |
| `POST /api/v1/batches` | 成功返回 **`HTTP 202`** | 提交批次作业，初始 `status: "validating"`；顶层配置字段**必须排在 `requests` 数组之前** |
| `GET /api/v1/batches` | 查询参数：`limit`（`1`–`100`，默认 `20`）、`after`、`status`、`created_after`、`created_before` | 分页列出批次元数据列表（列表项中 `results` 恒为 `null`） |
| `GET /api/v1/batches/{id}` | `200` / `402` / **`410`** / **`503`** | 获取批次详情与内联 `results[]`：结算余额不足返回 `402` 且 `results: null`（充值后自动解锁无需重跑）；**超 30 天保留期过期后同样返回 `410 Gone`**；刚受理 `202` 作业行尚未落库可读时可能返回带 `Retry-After` 的 **`503`** |
| `GET /api/v1/batches/{id}/results` | 查询参数：`limit`（`1`–`1000`，默认 `500`）、`cursor` | 游标分页读取大批量结果（4 MiB 行字节预算）：刚受理尚未可读返回带 `Retry-After` 的 **`503`**，运行中未达终态返回 **`409 Conflict`**，超 30 天元数据过期返回 **`410 Gone`**，单行结果超 **4 MiB** 返回 **`413 Payload Too Large`** |
| `POST /api/v1/batches/{id}/cancel` | 需组织级启用 | 请求取消未完成批次（进入 `cancelling → cancelled`）；**图像批次目前仅 OpenAI 生图模型支持取消** |
| `DELETE /api/v1/batches/{id}` | 运行中返回 **`409 Conflict`** | 删除已进入终态的批次记录，并**立即彻底清除已存储的全部输出图片** |

#### `BatchSubmitBody` 请求参数与严格约束

> **⚠️ 严格 JSON 字段顺序硬约束**：为支持 **200 MB** 流式请求解析，JSON 顶层中的 **`endpoint`、`model`、`provider`、`completion_window`、`callback_url` 必须在字节流中出现在 `requests` 数组之前**；若将 `requests` 置于前面，服务端流式解析器会直接返回 `400 Bad Request`。

| 字段名 | 类型 | 必填 | 约束说明 |
| - | - | - | - |
| `endpoint` | string | **是** | 生图批次**必须固定传 `"/v1/images/generations"`**（传 `"/v1/images"` 会被拒绝） |
| `model` | string | **是** | 传**不带 `:batch` 后缀的基础模型 Slug**（如 `"openai/gpt-image-2.6-flare"`、`"google/gemini-nano-banana-2.1"`、`"x-ai/grok-imagine-image-2.0"`），但目标模型必须拥有已上架的 `:batch` 变体。**折扣差异**：OpenAI 与 Gemini 享 **50% 批处理折扣**，而 **`x-ai/grok-imagine-image-2.0:batch` 为 0% 折扣** |
| `completion_window` | string | **否** | 可选（OpenAPI `BatchSubmitBody.required` **仅含 `["endpoint", "model"]`**），默认值且唯一合法枚举为 **`"24h"`**（官方示例通常省略；实际 `BatchObject.expires_at` 由分配的上游窗口决定，如 Google AI Studio 为 48h、Google Vertex 最长可达 **96 小时**，无硬上限的上游为 `null`） |
| `provider` | object | 否 | 仅接受 **`{only?, allow_fallbacks?}`** 两个子字段（传 `order`、`sort` 等路由字段直接返回 `400`） |
| `callback_url` | string | 否 | 终态 Webhook 通知地址，**必须为具备公网 IPv4 `A` 记录的 `https://` URL** |
| `requests` | object[] | **条件必填（常规必填）** | 批处理子项数组（与尚未对普通账号开放的 Vertex BYOK `input.uri` 二选一，且**在 JSON 字节流中必须排在最后**），每项结构为 `{"custom_id": "<唯一键>", "body": {...}}`。<br>• **仅支持纯文本生图（Prompt-only T2I）**（Google AI Studio 上游仅允许 `n: 1`）<br>• **严禁出现以下字段/配置（否则 `400` 拒绝）**：`input_references`、`markup`、`stream`、单条级 `provider`、`session_id`、`trace`、`response_format: "b64_json"`、任何 ZDR 策略、以及区域端点（`eu`/`us`） |

#### 状态流转、输出结构与 Webhook 验签
- **生命周期状态机**：`validating → in_progress → finalizing → completed | failed | expired`（发起取消请求后维持 `in_progress` 或经 `cancelling` 直至上游确认终态 `cancelled`）。
- **单行结果 `BatchImageGenerationResponse` 与有效期分离**：每条成功子项的 `response.body` 包含 `id`（可通过 `GET /api/v1/generation?id=<id>` 查单笔费用）、`created`、`expires_at`、`data[].url`（形如 `https://openrouter.ai/api/v1/batches/media/...`）、可选的 `missing_images: [{index, message}]`（当单条 `n > 1` 且部分子图未能产出有效图像数据时列出缺失项，其余成功图片仍在 `data[]` 中）及 `usage`。**存储期限注意**：批次元数据与结果记录保留 **30 天**（过期后 `GET /batches/{id}` 与 `/results` 均返回 `410 Gone`），但 `data[].url` 图片下载链接**仅有效 24 小时且不可续期**（免鉴权直链，须在 `response.body.expires_at` 前拉取转存）。
- **Webhook 回调与 HMAC 验签**：批次到达终态时向 `callback_url` 发送 `POST` 请求（事件类型：`batch.completed`、`batch.failed`、`batch.expired`、`batch.cancelled`），始终携带幂等头 `X-OpenRouter-Idempotency-Key: <batch_id>-<status>`；**仅当工作空间已在设置中生成了 Webhook Signing Secret 时**，才会附带签名头 `X-OpenRouter-Signature: t=<unix_sec>,v1=<hex_HMAC_SHA256>`——验签时须在解析 JSON 前校验时间戳防重放窗口（官方推荐 **`|now - t| <= 300` 秒**），并以签名密钥对原始字节拼接 **`${t},${rawBody}`** 计算 HMAC-SHA256 十六进制摘要（校验 64 位小写 hex 后做恒定时间比对）。

```json
{
  "endpoint": "/v1/images/generations",
  "model": "openai/gpt-image-2.6-flare",
  "completion_window": "24h",
  "provider": { "only": ["openai"], "allow_fallbacks": false },
  "callback_url": "https://api.example.com/webhooks/openrouter-batch",
  "requests": [
    {
      "custom_id": "banner-001",
      "body": { "prompt": "Isometric brutalist data center in snowy mountains", "aspect_ratio": "16:9", "quality": "high" }
    }
  ]
}
```

---

### 2.3.4 接口四：服务端生图工具与 `/api/v1/responses` 双模式

#### 1. 跨端点服务端生图工具 `openrouter:image_generation`
- **三大支持路由**：可在 **`POST /api/v1/responses`**、**`POST /api/v1/chat/completions`** 与 **`POST /api/v1/messages`**（Anthropic Messages API 兼容接口）的 `tools[]` 中统一声明 `{"type": "openrouter:image_generation", "parameters": {...}}`，由网关在服务端自动拦截工具调用并执行生图（默认底层生图模型为 `openai/gpt-image-2.6-flare`）。
- **`parameters` 配置项与跨端点循环控制差异**：`parameters` 对象支持 `model`, `quality`, `size`, `aspect_ratio`, `background`, `output_format`, `output_compression`, `moderation`（显式 `size` 不可与 `aspect_ratio` 同传）。**外层循环控制注意**：**`stop_server_tools_when`**（停止条件数组：支持步数 `step_count`、花费上限 `max_cost_in_dollars`、token 上限 `max_tokens` 等）跨三大端点通用且优先级最高；而顶层 **`max_tool_calls`**（默认值与上限均为 **`30`**，被 `stop_server_tools_when` 覆盖）在 OpenAPI 中**仅存在于 `/api/v1/responses`（`ResponsesRequest`）**，`ChatRequest` 与 `MessagesRequest` 无 `max_tool_calls` 字段。
- **各端点返回结构与正文占位路径避坑**：
  - **`POST /api/v1/responses` 专属结构（`OutputImageGenerationServerToolItem`）**：在顶层 `output[]` 数组中产出独立工具输出项（位于模型最终 `message` 之前），包含 `type`（`"openrouter:image_generation"`）、`id`、`status`（`"completed"` | `"failed"`）、`result`（生成的图像 Base64 Data URL 或 URL，失败时为 `null`）、`imageUrl`、`imageB64`、`prompt`（主模型实际生成的生图提示词）、`revisedPrompt` 及 `error`（`status: "failed"` 时出现）。
  - **`/api/v1/chat/completions` 与 `/api/v1/messages`**：不返回顶层 `output[]` 数组，分别按各自端点的 `choices[].message`（如 `message.images[]` 及跨轮保活用 `reasoning_details` 中的 `reasoning.server_tool_call`）与 Anthropic `content[]` 内容块结构返回。
  - **⚠️ 严禁解析正文 Markdown 虚拟路径**：实测主模型在回复正文中极易自行拼出 `![...](/mnt/data/0.png)` 等沙盒虚拟占位路径，客户端**绝不能**解析 `output_text` / `message.content` 中的 Markdown 图片链接，必须直接读取结构化工具产物（如 `/responses` 中 `output[]` 内 `type == "openrouter:image_generation"` 项的 `result` 字段）。
- **计费统计、ZDR 与路由边界**：
  - **统计字段**：`/responses` 与 `/chat/completions` 在实际触发服务端工具时返回 `usage.server_tool_use_details`（`{tool_calls_requested, tool_calls_executed, web_search_requests}`，未触发时省略）；`/api/v1/messages` 在 `MessagesResult` 中通过 `ORAnthropicServerToolUsage` 返回 `usage.server_tool_use`（含相同的 `tool_calls_requested` / `tool_calls_executed` 计数器，未触发时为 `null`；注：基础 `AnthropicServerToolUsage` 子 Schema 仅声明了 `web_search_requests` 与 `web_fetch_requests`，部分未展开 `allOf` 覆盖的 OpenAPI 代码生成器可能漏生成通用计数属性）。
  - **路由与 ZDR 边界**：**外层主请求的 `provider` 路由偏好对象不会透传给内部生图工具调用，但内部生图调用仍运行在调用方自身的 API Key 下，因此账号级与 Guardrail 级的 ZDR 及预算策略依然强制生效**；该工具**仅限 Global 主域名**（在 `eu.openrouter.ai` 或 `us.openrouter.ai` 调用返回 `403 Forbidden`）。

#### 2. `POST /api/v1/responses` 的另外两种原生生图模式
除上述 `openrouter:image_generation` 服务端工具外，`/api/v1/responses` 还完整兼容以下两种生图调用方式：
- **直接多模态输出模式**：将 `model` 设为多模态生图模型（如 Gemini / Nano Banana 或 `openai/gpt-5.4-image-2`），直接传入 `modalities: ["text", "image"]` 与 `image_config`，无需挂载 `tools[]` 即可在响应消息中直接产出图像。
- **OpenAI 原生扁平工具兼容模式**：在 `tools[]` 中按 OpenAI Responses 原生扁平格式传入 `{"type": "image_generation", "model": "...", "size": "...", "quality": "...", "background": "...", "output_format": "..."}`（参数直接平铺在工具对象顶层而非嵌套于 `parameters`），响应返回标准 `image_generation_call` 输出项，流式模式下依次推送 `response.image_generation_call.in_progress`、`response.image_generation_call.generating`、`response.image_generation_call.partial_image` 与 `response.image_generation_call.completed` SSE 事件。

---

## 2.4 OpenRouter 响应格式与计费错误处理

### 2.4.1 Chat Completions 响应格式（`POST /api/v1/chat/completions`）

#### 非流式响应（`stream: false`）
```json
{
  "id": "gen-1748372400-xxxx",
  "model": "google/gemini-3.1-flash-image-preview",
  "created": 1748372400,
  "object": "chat.completion",
  "choices": [
    {
      "index": 0,
      "finish_reason": "stop",
      "message": {
        "role": "assistant",
        "content": "Here is your generated image.",
        "images": [
          {
            "type": "image_url",
            "image_url": {
              "url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA..."
            }
          }
        ]
      }
    }
  ],
  "usage": {
    "prompt_tokens": 18,
    "completion_tokens": 1290,
    "total_tokens": 1308,
    "cost": 0.039,
    "is_byok": false,
    "cost_details": {
      "upstream_inference_cost": null,
      "upstream_inference_prompt_cost": 0.00001,
      "upstream_inference_completions_cost": 0.03899
    },
    "completion_tokens_details": {
      "reasoning_tokens": 0,
      "audio_tokens": 0
    }
  }
}
```
- **关键读取路径与 Schema 兼容注意**：直接读取 **`choices[0].message.images[i].image_url.url`**（Base64 Data URL，格式 `data:image/<fmt>;base64,...`）。虽然线上网关运行时通常附带 `"type": "image_url"`，但 OpenAPI `ChatAssistantImages` Schema 仅定义了 `required: ["image_url"]`（**未定义 `type` 属性**），客户端**切勿强校验 `type === "image_url"`** 以免触发类型校验兼容性问题；传 `modalities: ["image"]` 时 `content` 可能为空字符串或 `null`。

#### 流式响应（`stream: true`）
SSE 事件逐帧返回（上游排队/生图等待期间会周期性发送 **`: OPENROUTER PROCESSING`** 等 `:` 开头的 SSE 注释保活行，客户端解析器须跳过所有非 `data:` 开头的行），线上网关将图像载体置于 `choices[0].delta.images[]`（**⚠️ Schema 差异注意**：`openapi.json` 的 `ChatStreamDelta` 目前仅建模了 `content`/`audio`/`reasoning`/`reasoning_details`/`refusal`/`role`/`tool_calls`，**未建模 `images` 字段**，属于网关扩展流式行为——若使用 Speakeasy 等由 OpenAPI 自动生成的强类型 SDK，需从原始 SSE JSON 帧提取 `delta.images`）；若 `HTTP 200` 响应头发出后中途发生上游错误，会下发顶层带 `error` 对象且 `choices[0].finish_reason: "error"` 的数据帧，随后以 `data: [DONE]` 收尾：
```text
: OPENROUTER PROCESSING
data: {"id":"gen-...","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"","images":[{"type":"image_url","image_url":{"url":"data:image/png;base64,..."}}]}}]}
data: [DONE]
```

---

### 2.4.2 统一 Images API 响应格式（`POST /api/v1/images` 及 `/api/v1/images/generations`）

#### 非流式响应（`response_format: "url"` vs `"b64_json"`，响应头含 `X-Generation-Id` 与 `X-Provider-Name`）
```json
{
  "created": 1748372400,
  "expires_at": 1748458800,
  "data": [
    {
      "url": "https://storage.googleapis.com/openrouter-generated-media-us/v1/...",
      "media_type": "image/png"
    }
  ],
  "usage": {
    "prompt_tokens": 0,
    "completion_tokens": 4175,
    "total_tokens": 4175,
    "cost": 0.04,
    "completion_tokens_details": {
      "image_tokens": 4175,
      "reasoning_tokens": 0
    }
  }
}
```
- 当 `response_format` 为 `b64_json`（或发生流式 / 调用方 ZDR / **命中 ZDR 上游端点**自动静默降级）时，`data[i]` 包含 `b64_json`（纯 Base64，不含 `data:` 前缀）与 `media_type`（如 `image/png`、`image/jpeg`、`image/webp`、`image/gif`、`image/svg+xml`），无 `expires_at`。
- 当使用 Seedream 5.5 开启图层拆解（`provider.options.seed.layer_decomposition: true`，须同时传 `layer_decomposition_options: {"max_images": 2..16}` 且顶层 `n` 为 `1` 或省略）时，`data[i]` 额外包含 `layer` 对象：`{z_index, name, description, background ("opaque"|"transparent"), bounding_box: {absolute: [x_min,y_min,x_max,y_max], normalized: [x_min,y_min,x_max,y_max]}, text_recognition?}`：
  - `z_index: 0` 为完整不透明底图，`z_index >= 1` 为拆分透明图层；`bounding_box.absolute` 为像素整数，**`bounding_box.normalized` 为 `0`–`1000` 归一化整数而非 `0`–`1` 浮点数**。
  - `text_recognition`（可选，当上游对文字图层执行了 OCR 识别时返回）：结构为 **`{text: "<完整文本>", lines?: [{bounding_box?: {absolute, normalized}, runs: [{text: "<同样式片段>", style?: {similar_font_family?, foreground_color?, bold?, ...}}]}]}`**。

#### 流式响应（`stream: true`，原生 SSE 4 类事件与保活注释，响应头同样含 `X-Generation-Id` 与 `X-Provider-Name`）
共 **4 种事件类型**，渲染等待期间网关会发送**空 SSE 注释行（`:`）**作为保活心跳（客户端解析器须跳过所有不以 `data:` 开头的行），最终以 `data: [DONE]` 结束（`supports_streaming: false` 的端点如 Recraft `-vector` 或 `seedream-*` 会直接回退返回普通 `application/json` 缓冲响应；当前 OpenAI `gpt-image-2*` 系列仅发送最终 `image_generation.completed` 事件，无中间 `partial_image` 帧）：

1. **`image_generation.partial_image`**：栅格图像渐进预览帧（`{type, partial_image_index, b64_json}`，仅当上游模型实际产出中间预览帧时发送）。
2. **`image_generation.text_chunk`**：文本型图像格式（如 `svg`）流式片段，结构为 **`{type: "image_generation.text_chunk", text: "<文本片段>", phase: "content" | "reasoning" | "draft"}`**（`content` 为可渲染输出如 SVG 标签，`reasoning` 与 `draft` 为上游中间推理/草稿阶段）。
3. **`image_generation.completed`**：最终完成帧（含 `b64_json`、`media_type`［支持 `image/png`、`image/jpeg`、`image/webp`、`image/svg+xml` 等］、`created`、`usage`）。
4. **`error`**：流中途异常中断帧，载荷 `error` 子对象结构为 **`{message, code?, type?, param?}`**（遵循 All-or-Nothing 零计费）。

```text
# 栅格图正常完成流（空注释行保活 → 可选渐进预览 → 最终完成）
:
data: {"type":"image_generation.partial_image","partial_image_index":0,"b64_json":"<base64>"}
data: {"type":"image_generation.completed","b64_json":"<base64>","media_type":"image/png","created":1748372400,"usage":{"prompt_tokens":16,"completion_tokens":272,"total_tokens":288,"cost":0.011}}
data: [DONE]
```

```text
# 文本型图像（如 SVG）流式片段与异常中断示例
data: {"type":"image_generation.text_chunk","phase":"content","text":"<svg xmlns=\"http://www.w3.org/2000/svg\">"}
data: {"type":"error","error":{"message":"Generation failed","code":"server_error","type":"api_error","param":null}}
data: [DONE]
```

### 2.4.3 计费语义、额度自检与常见限额错误码
- **All-or-Nothing 计费**：Images API 要么完整出图并全额计费，要么失败/中途断流返回 `502 Bad Gateway`（或 SSE `error` 事件）且**完全不计费**（流式预览帧 `partial_image` / `text_chunk` 不产生任何部分费用；唯独 `response_format: "url"` 在产物落盘生成 URL 后即计费，即使客户端提前断开）。
- **API Key 额度自检与 `X-RateLimit-*` 限流响应头规则**：
  - 调用 **`GET https://openrouter.ai/api/v1/key`** 可实时查询当前 Key 的总额度、剩余额度（`limit_remaining`）、预算列表（`budgets` / `effective_budget`）、周期已用费用及免费层每日配额（`free_model_daily_requests`）。
  - **`X-RateLimit-*` 响应头触发范围**：`X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`（Unix 毫秒时间戳）**仅在 OpenRouter 平台自身因 `:free` 免费模型配额耗尽或 Key 管理写接口（`POST`/`PATCH`/`DELETE /api/v1/keys*`，默认每日 10,000 次上限）返回 `429 Too Many Requests` 时随错误响应返回**；常规成功推理响应、付费模型调用、每 IP 突发限流 `429` 及上游供应商透传的 `429` 均不携带这组响应头。
- **标准错误响应 JSON 结构（以 `402` 在途预算满额官方结构为例）**：

```json
{
  "error": {
    "code": 402,
    "message": "This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle, or add credits.",
    "metadata": {
      "reason": "in_flight_budget_exhausted",
      "limit_source": "openrouter_in_flight_budget",
      "remedy_hint": "Retry after your in-flight requests settle (see the Retry-After header). Adding credits at https://openrouter.ai/settings/credits raises your in-flight budget, up to a capped ceiling."
    }
  }
}
```

- **常见 HTTP 状态码与计费/限额错误**：
  - `400 Bad Request`：参数非法或冲突（如显式 `size` 与 `resolution`/`aspect_ratio` 冲突、纯生图模型错调 `/chat/completions`、异步 Jobs 携带 `stream: true` / ZDR / `layer_decomposition` / 超大内联 Base64 参考图、Batch 请求未将元数据字段排在 `requests` 之前、上游不支持的枚举值）。
  - `401 Unauthorized`：API Key 缺失、无效或已吊销（公开免鉴权发现接口除外）。
  - `402 Payment Required`：账户余额或在途并发预算拒付，应按 `error.metadata.limit_source` 分支处理（切勿依赖仅供人工阅读的 `remedy_hint` 文本）：
    - `limit_source: "openrouter_in_flight_budget"`（配 `reason: "in_flight_budget_exhausted"`）：运行中及刚完成待结算请求占满在途预扣上限，属瞬态错误，按响应头 `Retry-After` 等待后重试。
    - `limit_source: "openrouter_credits"`：账户可用余额不足，或单次请求预估费用超出整个在途预算上限（后者配 `reason: "weight_exceeds_budget"`，重试无效，需充值或调低请求图片张数/规格）。
  - `403 Forbidden`：预算限额耗尽或策略/区域拦截——预算类拦截通过 `error.metadata.limit_source` 区分 **`"openrouter_key_limit"`**（单 Key 限额耗尽；**工程兼容提示**：因官方 `limits.md` 旧段落仍在 `402` 下残留提及 `openrouter_key_limit`，建议客户端以 `403` 为主判断分支，同时在 `402` 分支对 `limit_source == "openrouter_key_limit"` 保留兼容兜底）、**`"openrouter_workspace_budget"`**（工作空间预算耗尽）与 **`"openrouter_guardrail_budget"`**（护栏预算耗尽，附带 `scope`、`limit_usd`、`spend_usd`、`resets_at`）；亦可能因护栏 `allowed_data_regions` 入口域名限制、非 Business/Enterprise 访问区域端点或在 `eu`/`us` 调用 Global-only 功能（如 `openrouter:image_generation`）被拒。
  - `404 Not Found`：模型 Slug 不存在、无可用合规端点（如纯生图模型走 Chat 路由），或异步 `jobId` / `batchId` 不存在。
  - `409 Conflict` / `410 Gone` / `503 Service Unavailable`（Batch API）：批次仍在运行中时拉取 `/results` 或执行 `DELETE` 返回 `409`；批次超过 **30 天保留期**后访问 **`GET /api/v1/batches/{id}` 或 `GET /api/v1/batches/{id}/results` 均返回 `410 Gone`**（仅早期调用方自有存储的 Vertex BYOK `input` 批次在过期后 `GET /batches/{id}` 仍返回 `200` 元数据与 `output.uri`）；刚提交 `202` 尚未落库可读时访问 `GET /batches/{id}` 或 `/results` 可能短暂返回带 `Retry-After` 的 `503`。
  - `413 Payload Too Large`：请求体超限（如多张高分 Base64 `input_references` 超限、Batch 提交超 200 MB，或 `GET /batches/{id}/results` 单行超 4 MiB）。
  - `429 Too Many Requests`：触发账号、`:free` 层级（带 `X-RateLimit-*` 头）或上游供应商速率限制，按 `Retry-After` 退避重试。
  - `500 Internal Server Error`：OpenRouter 网关内部异常（不计费，建议指数退避重试）。
  - `502 Bad Gateway`：上游推理失败或流式传输中途断开（不计费）。
  - `524 A Timeout Occurred`：上游生图耗时过长触发连接超时（高分辨率或多图同步请求建议改用 `/api/v1/images/jobs` 异步轮询或开启 `stream: true` 利用保活注释帧维持连接）。
  - `529 Site is Overloaded`：上游供应商集群瞬时过载（可退避重试或允许 `allow_fallbacks: true` 自动回退其他端点）。

---

## 2.5 OpenRouter 官方参考链接
- 生图主指南（Markdown）：[Image Generation Guide](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)（[`.md`](https://openrouter.ai/docs/guides/overview/multimodal/image-generation.md)）
- API Reference：[Create Chat Completion](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) | [Generate Image (`POST /images`)](https://openrouter.ai/docs/api/api-reference/images/generate-an-image) | [Async Image Jobs](https://openrouter.ai/docs/api/api-reference/images/create-an-image-generation-job) | [Poll Async Image Job](https://openrouter.ai/docs/api/api-reference/images/poll-an-image-generation-job) | [Image Models Discovery](https://openrouter.ai/docs/api/api-reference/images/list-image-generation-models) | [List Endpoints for an Image Model](https://openrouter.ai/docs/api/api-reference/images/list-endpoints-for-an-image-model) | [API Limits & Rate Limits (`GET /key`)](https://openrouter.ai/docs/api/reference/limits)
- 批处理、区域路由、ZDR 与服务端工具：[Batch API Guide](https://openrouter.ai/docs/guides/features/batch-api) | [Batch Quickstart — Image Generation](https://openrouter.ai/docs/batch-quickstart#image-generation) | [In-Region Routing (`eu` / `us`)](https://openrouter.ai/docs/guides/features/in-region-routing) | [ZDR & Signed URLs for Generated Media](https://openrouter.ai/docs/guides/features/zdr#signed-urls-for-generated-media) | [Image Generation Server Tool](https://openrouter.ai/docs/guides/features/server-tools/image-generation) | [App Attribution Headers](https://openrouter.ai/docs/app-attribution)
- OpenAPI 规范与实时目录：[OpenAPI JSON (`openapi.json`)](https://openrouter.ai/openapi.json) | [OpenAPI YAML (`openapi.yaml`)](https://openrouter.ai/docs/openapi/openapi.yaml) | [Models filtered by image output](https://openrouter.ai/models?output_modalities=image) | `GET https://openrouter.ai/api/v1/images/models` | `GET https://openrouter.ai/api/v1/models?output_modalities=image`

---

> [← 返回总目录](./README.md) · 上一章：[1. OpenAI / NewAPI 标准 Images](./01-openai-newapi.md) · 下一章：[3. Chat Completions 对话出图](./03-chat-completions.md)
