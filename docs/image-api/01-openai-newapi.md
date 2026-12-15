> [← 返回总目录](./README.md) · 上一章：[0. 全局速查总表与 2026 关键避坑预警](./00-overview.md) · 下一章：[2. OpenRouter 图片接口](./02-openrouter.md)

# 1. OpenAI / NewAPI 标准 Images

## 本章目录

- [1.1 协议概览](#11-协议概览)
- [1.2 OpenAI 官方生图模型总表（含 2025–2026 生命周期状态）](#12-openai-官方生图模型总表含-20252026-生命周期状态)
- [1.3 按模型拆分的接口清单与全量参数表](#13-按模型拆分的接口清单与全量参数表)
- [1.4 跨参数互斥规则与校验约束矩阵](#14-跨参数互斥规则与校验约束矩阵)
- [1.5 响应格式（非流式 JSON & 流式 SSE）](#15-响应格式非流式-json--流式-sse)
- [1.6 NewAPI / OneAPI 标准 Images 兼容与透传规范](#16-newapi--oneapi-标准-images-兼容与透传规范)
- [1.7 官方文档参考链接](#17-官方文档参考链接)

---

## 1.1 协议概览

| 维度 | OpenAI 官方标准 | NewAPI / OneAPI 兼容网关 |
| :--- | :--- | :--- |
| **Base URL** | • 全局默认：`https://api.openai.com/v1`<br>• 区域数据驻留：`https://{us,eu,au,ca,jp,in,sg,kr,gb,ae}.api.openai.com/v1`（`2026-03-05` 及之后发布模型享区内处理/存储时价格 **+10%**；**`gpt-image-2.6-sunburst/flare` 仅支持美国区 `us` 处理与存储、不支持 `eu` 及其他非美区**；`gpt-image-2.5-*`［含 `-2026-09-08` 快照］与 `gpt-image-2`［官方驻留表仅列主别名，未列 `-2026-04-21` 快照］支持 `us` / `eu` 双区处理及全列区域存储，**但所有非美区域［含 `eu`］的图像能力均须额外联系销售审批开通**） | `https://<your-gateway-domain>/v1`（取决于网关部署节点与上游渠道配置的 Base URL） |
| **鉴权方式** | `Authorization: Bearer <OPENAI_API_KEY>`（可选请求头 `OpenAI-Organization`、`OpenAI-Project`；**注意按请求数据驻留边界**：开启按请求驻留的 Global 项目可直接用 Global Key 调 `us.api.openai.com`，但**调用 `eu.api.openai.com` 必须使用 EU 区域 Project 专属 API Key，并在客户端显式清除/省略继承的 `OpenAI-Organization` 与 `OpenAI-Project` 请求头**） | `Authorization: Bearer <NEWAPI_TOKEN>` |
| **权限前置** | • 调用 GPT Image 系列通常要求在控制台完成 **API Organization Verification**（2.6 的 `svg` / `gif` 另需对应项目或模型预览权限）<br>• **数据驻留销售审批前置**：启用项目级 Data Residency、开通**任何非美区域（含 `eu`）图像支持**（`Requires additional approval. Contact sales`）及访问阿联酋区 `ae.api.openai.com` 均需联系销售审批 | 取决于网关后台配置的渠道与分组权限 |
| **核心端点** | • `POST /v1/images/generations`（文生图）<br>• `POST /v1/images/edits`（图生图/局部编辑/多图合成）<br>• `POST /v1/batches`（异步批处理，`endpoint` 传 `"/v1/images/generations"` 或 `"/v1/images/edits"`；注意路径为复数，误调 `/v1/batch` 返回 `404`）<br>• `POST /v1/images/variations`（变体，**已随 `dall-e-2` 退役**） | • `POST /v1/images/generations`<br>• `POST /v1/images/edits`（切勿与 OpenAI 已于 2024-01-04 关停的早期文本编辑端点 `/v1/edits` 混用）<br>• `POST /v1/batches`（依网关版本与上游文件/批处理渠道透传支持情况）<br>• `POST /v1/images/variations`（新版路由已固定返回 `Not Implemented`） |
| **请求 Content-Type** | • `generations`：`application/json`<br>• `edits`：**同时支持 `application/json`（推荐用于 URL / `file_id` / Base64 数据 URI）与 `multipart/form-data`（用于本地二进制文件上传）**<br>• `variations`：`multipart/form-data`（已退役） | • `generations`：`application/json`<br>• `edits`：同时支持 `multipart/form-data` 与 `application/json`（依上游渠道适配情况；百炼 `qwen-image` 混合桥接契约见 `1.6.2`） |
| **同步 / 流式 / 批处理** | 默认同步 JSON 返回；支持 `stream: true` + `partial_images` 通过 **SSE (`text/event-stream`)** 渐进返回预览图（SVG / GIF 除外）；离线大批量支持 `POST /v1/batches`（`completion_window: "24h"`，享 50% 折扣；**仅 `gpt-image-2.5-sunburst` 与 `gpt-image-2.5-flare`［含 `-2026-09-08` 快照］支持**，`gpt-image-2` 与 `2.6-*` 均不支持） | 默认同步 JSON 返回；新版透传 OpenAI SSE 流式事件，并在下游请求 `stream: true` 而上游仅返回同步 JSON 时自动封装为 `image_generation.completed` + `[DONE]` 合成 SSE 流（注意 `edits` 下合成流事件名兼容缺陷见 `1.6.1`） |
| **零数据留存 (ZDR) 与合规** | 据官方 Data Controls（`your-data`）规范，已获批开启 ZDR 的项目在 `/v1/images/generations` 与 `/v1/images/edits` 上支持 `gpt-image-2.6-*` 及受支持的 `gpt-image-2.5-*` 零数据留存（配合 Private Safety Processing）；**`/v1/files` 与 `/v1/batches` 因依赖持久化文件存储不适用 ZDR**；所有输入图像仍须经过合规安全扫描（命中 CSAM 等违法内容时依法处理） | 网关自身日志落盘与上游渠道 ZDR 策略相互独立，需分别审计 |
| **默认速率限制 (Rate Limits)** | • 据官方模型规格页，`gpt-image-2.5-*` / `gpt-image-2` 参考配额：Build `250,000 TPM / 20 IPM`、Launch `3,000,000 TPM / 150 IPM`、Grow `8,000,000 TPM / 250 IPM`<br>• `gpt-image-2.6-*`：按组织 Usage Tier 动态分配（均以控制台 `Settings > Organization > Limits` 实时配额为准） | 受网关令牌/分组 RPM/TPM 限流策略与上游渠道池总配额双重约束 |
| **缓存输入计费边界** | **直连 `/v1/images/generations` 与 `/v1/images/edits` 不享受 Cached Input 折扣**；缓存输入费率（文本 `$1.25/M`、图像 `$2/M`）**仅适用于第 4 章 Responses API `image_generation` 工具** | 按网关后台配置的模型倍率、按次价格或官方对齐 token 费率结算 |

---

## 1.2 OpenAI 官方生图模型总表（含 2025–2026 生命周期状态）

> **关键核实（截至 2026-12-14）**：OpenAI 已在 2026 年完成了从 DALL-E 及 GPT-Image-1 系列向 **GPT-Image-2.5 / 2.6（Sunburst / Flare 双线）** 的迭代。注意官方 Images API Reference 的 `ImageModel` 枚举中仍残留多款已关停模型，生产选型一律以 `deprecations` 停服表为准（官方对图像模型与专用变体原则上提供至少 3 个月弃用通知期）。下表完整区分**现役主力模型**、**已弃用待下线模型**以及**已下线但仍被 NewAPI / Azure / 历史系统引用的兼容模型**。

| 模型 ID | 已知快照 / 别名 | 官方生命周期状态（2026-12） | 支持端点 | 核心定位与架构特点 |
| :--- | :--- | :--- | :--- | :--- |
| **`gpt-image-2.6-sunburst`** | — | **现役主力 (Active)** | `generations`, `edits` | 旗舰高精度版（`edits` 省略 `model` 时默认）；强细节、复杂排版、多轮编辑一致性；支持 `complexity`（无附加费）、`markup` 透明标注层、原生 `svg` / `gif` 输出、`quality` 扩展至 `xhigh`/`max`、自定义分辨率至 4K（`3840x2160` / `2160x3840`）；官方当前**不支持 `POST /v1/batches`**（注意批处理路径为复数，`/v1/batch` 返回 `404`） |
| **`gpt-image-2.6-flare`** | — | **现役主力 (Active)** | `generations`, `edits` | 2.6 高速版；低延迟高频迭代（搭配 `quality: "low"` 最快；复杂提示词在 GPT Image 系列最高仍可能耗时至 2 分钟），支持 2.6 全部参数与 SVG/GIF/markup 特性；官方当前**不支持 `POST /v1/batches`** |
| **`gpt-image-2.5-sunburst`** | `gpt-image-2.5-sunburst-2026-09-08` | **现役主力 (Active)** | `generations`, `edits`, `batches` | 2.5 高精度版；支持自定义分辨率（≤`3840x2160`）、`quality` 至 `xhigh`/`max`、**`complexity`（`low`/`medium`/`high`，默认 `high`，无附加费）**、透明背景、**`markup` 透明标注层**及 **`POST /v1/batches`**（含快照 `-2026-09-08`，`completion_window: "24h"`，享 50% 批处理折扣：标准输出 `$30/M` image tokens，Batch 折后 `$15/M`）；不支持 2.6 的原生 `svg` / `gif` 输出 |
| **`gpt-image-2.5-flare`** | `gpt-image-2.5-flare-2026-09-08` | **现役主力 (Active)** | `generations`, `edits`, `batches` | 2.5 高速日常版；低延迟生成与快速编辑迭代，支持 `complexity`、`markup` 透明标注层及 **`POST /v1/batches`**（含快照 `-2026-09-08`，`completion_window: "24h"`，50% 批处理折扣）；不支持 `svg` / `gif` 输出 |
| **`gpt-image-2`** | `gpt-image-2-2026-04-21` | **已弃用 (Deprecated)**<br>2026-11-10 弃用，**计划 2027-02-10 下线** | `generations`, `edits` | 2 代初版（**不支持 `POST /v1/batches`**）；支持自定义分辨率（≤`3840x2160`），**移除 `input_fidelity`（默认永久高保真处理参考图，显式传参报错）**；官方默认 `output_format` 仍为 `png`，**`background: "transparent"` 处于预览支持（in preview，须配 `png` 或 `webp`）** |
| **`gpt-image-1.5`** | `gpt-image-1.5-2025-12-16` | **已下线 (Shut Down)**<br>2026-06-02 弃用，**2026-12-01 关闭** | `generations`, `edits` | 1 代升级版；生成与编辑吞吐较 `gpt-image-1` 大幅提速，支持 `input_fidelity` (`low`/`high`)、透明背景、固定三档尺寸；中转/兼容网关仍常见 |
| **`gpt-image-1-mini`** | — | **已下线 (Shut Down)**<br>2026-06-02 弃用，**2026-12-01 关闭** | `generations`, `edits` | 1 代轻量低价版；固定三档尺寸，`input_fidelity` **仅支持 `low`** |
| **`chatgpt-image-latest`** | 动态别名 | **已下线 (Shut Down)**<br>2026-06-02 弃用，**2026-12-01 关闭** | `generations`, `edits` | 历史指向 ChatGPT 生图模型的动态别名；已随 1.5 系列于 2026-12-01 正式停服（未继续滚动映射至 2.x），现役生产环境请显式锁定 `gpt-image-2.6-*` |
| **`gpt-image-1`** | — | **已下线 (Shut Down)**<br>2026-04-22 弃用，**2026-10-23 关闭** | `generations`, `edits` | OpenAI 首代原生多模态生图模型；支持 `input_fidelity` (`low`/`high`)、透明背景、16 图输入、SSE 流式 |
| **`dall-e-3`** | — | **已下线 (Shut Down)**<br>2025-11-14 弃用，**2026-05-12 关闭** | 仅 `generations` | 仅文生图，`n` 仅支持 `1`，独有 `style` (`vivid`/`natural`) 与 `quality` (`standard`/`hd`)，支持 `response_format` (`url`/`b64_json`) |
| **`dall-e-2`** | — | **已下线 (Shut Down)**<br>2025-11-14 弃用，**2026-05-12 关闭** | `generations`, `edits`, `variations` | 唯一支持 `/v1/images/variations` 的官方模型；`edits` 仅单张正方形 PNG (<4MB) |

---

## 1.3 按模型拆分的接口清单与全量参数表

### 1.3.1 `gpt-image-2.6-sunburst` / `gpt-image-2.6-flare`（现役旗舰）

- **支持端点**：
  - `POST /v1/images/generations`（Content-Type：`application/json`）
  - `POST /v1/images/edits`（Content-Type：**`application/json`** 或 **`multipart/form-data`**）

#### 全量参数表

| 参数名 | 类型 | 必填/可选 | 适用端点 | 枚举 / 取值范围 / 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | `generations` 必填 / `edits` 可选 | `generations`, `edits` | `"gpt-image-2.6-sunburst"`（`edits` 省略时默认）, `"gpt-image-2.6-flare"` | Sunburst 偏高精度/精细编辑；Flare 偏低延迟快速迭代（生产建议两类端点均显式传入 `model`） |
| `prompt` | `string` | 必填 | `generations`, `edits` | 最大 32,000 字符 | 描述目标画面、排版文字或编辑指令 |
| `images` | `array<object>` | `edits` JSON 必填 | `edits` (JSON) | 1–16 张参考图；每项对象须二选一：`{ "image_url": string }` 或 `{ "file_id": string }` | `image_url` 支持 HTTPS URL 或 `data:image/{png,jpeg,webp};base64,...`（字符串 `maxLength: 20,971,520`，约 20 MiB；更大原图请改用 Multipart 或 `file_id`）；**原生支持 Files API `file_id`**（官方 Guide 开篇旧文案曾误写仅 Responses API 支持 `file_id`，实际 `edits` JSON 模式完全支持）；每张图 `< 50MB`，支持 PNG / JPEG / WebP（配合 `markup` 时首张主图总像素 `≤ 16,777,216 px`） |
| `image` / `image[]` | `file` / `file[]` | `edits` Multipart 必填 | `edits` (Multipart) | 1–16 个文件；支持 PNG / JPEG / WebP；单文件 `< 50MB` | 本地二进制上传；多图使用重复 `image[]` 表单字段 |
| `mask` | `object` / `file` | 可选 | `edits` | JSON：`{ "image_url": string }`（`maxLength: 20,971,520`）或 `{ "file_id": string }`；Multipart：带 Alpha 通道的同格式图像文件 | Alpha=0（完全透明）区域为待重绘区域；**必须与首张待编辑原图同格式（same format）、同尺寸且 `< 50MB`，同时 `mask` 必须包含 Alpha 透明通道**（若首张原图为无透明通道的 JPEG，传 PNG `mask` 会因格式不一致报错，须先将原图统一转为 PNG 或 WebP）；**与 `markup` 互斥**（注：`output_format: "gif"` 不支持 `mask`） |
| `markup` | `object` / `file` | 可选 | `edits` | JSON：`{ "image_url": string }`（`maxLength: 20,971,520`）或 `{ "file_id": string }`；Multipart：透明 PNG 文件 | **2.5 / 2.6 支持**：透明底视觉标注层（如红圈、箭头、手绘涂鸦），方向校准后尺寸须与首张主图严格一致并含透明像素；**首张主图与 `markup` 各自总像素均须 `≤ 16,777,216 px`（16 MP）且文件 `< 50MB`**；**与 `mask` 互斥** |
| `n` | `integer` | 可选 | `generations`, `edits` | `1`–`10`；默认 `1` | **`output_format: "svg"` 时强制要求 `n=1`** |
| `size` | `string` | 可选 | `generations`, `edits` | `"auto"`（默认）或自定义 `"WIDTHxHEIGHT"`（如 `"1024x1024"`, `"1536x1024"`, `"1024x1536"`, `"2048x2048"`, `"3840x2160"`, `"2160x3840"`） | **自定义像素硬约束**：<br>1. 宽和高均须为 **16 的倍数**<br>2. 单边最大 **3840 px**<br>3. 总像素范围 **655,360 px ~ 8,294,400 px**（因 `3840 × 2160 = 8,294,400`，单边取 `3840` 时另一边上限为 `2160`，即最大分辨率为 `3840x2160` 或 `2160x3840`，**不可传 `3840x3840`**）<br>4. 宽高比范围 **1:3 ~ 3:1**<br>5. 官方 API Reference 标注超过 `2560x1440` 属于实验性分辨率<br>6. `gif` 模式下为单帧尺寸，`frame_count × 单帧像素 × n` 共同受请求总像素预算限制 |
| `quality` | `string` | 可选 | `generations`, `edits` | `"auto"`（默认）, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"` | 控制纹理、细节与渲染输出 token 预算；Flare 配 `low` 最快，Sunburst 配 `high`/`xhigh`/`max` 细节最优 |
| `complexity` | `string` | 可选 | `generations`, `edits` | `"low"`, `"medium"`, `"high"`（省略时默认 `high`） | **2.5 / 2.6（Sunburst / Flare）支持**：独立于 `quality`，控制渲染前的构图规划计算深度（简单换背景/改字牌宜用 `low`，密集文字/复杂对象关系宜用 `high`）；**调整 `complexity` 无单独附加费（`Adjusting complexity has no separate fee`）**；在 `output_format: "svg"` 模式下仅控制内部参考光栅图规划，独立于矢量作者的 `svg.reasoning.effort` |
| `background` | `string` | 可选 | `generations`, `edits` | `"auto"`（默认）, `"opaque"`, `"transparent"` | OpenAI API Reference 与 `openai-python` 严格规定 `transparent` 要求 `output_format` 必须为 **`"png"` 或 `"webp"`**（**与 `"jpeg"`、`"gif"`、`"svg"` 均不兼容**） |
| `output_format` | `string` | 可选 | `generations`, `edits` | `"png"`（默认）, `"jpeg"`, `"webp"`, `"svg"`, `"gif"` | **2.6 新增 `svg` 与 `gif`**（均同时支持 `generations` 与 `edits`）：<br>• `"svg"`：**本身即需项目开通 SVG 访问权限**（即使省略 `svg` 对象），仅返回**纯静态矢量 XML**（不含 `<script>`、外部资源或内嵌光栅图像）；编辑模式仅接受 PNG/JPEG/WebP 光栅参考图、不支持编辑已有 SVG 输入<br>• `"gif"`：**需所选模型开通 GIF 预览访问权限（GIF preview access）**；编辑模式支持静态参考图引导动图、不支持 `mask` |
| `output_compression` | `integer` | 可选 | `generations`, `edits` | `0`–`100`（仅 `jpeg` / `webp` 模式下默认 `100`） | **仅对 `jpeg` 与 `webp` 生效**；在默认 `"png"` 以及 `"svg"`、`"gif"` 模式下**必须省略**（切勿在客户端无条件回填默认值 `100`，否则默认 PNG 请求会触发互斥报错） |
| `svg` | `object` | 条件可选 | `generations`, `edits`（`output_format: "svg"`） | `{ "model": string (minLength: 1), "reasoning"?: { "effort"?: "none" \| "minimal" \| "low" \| "medium" \| "high" \| "xhigh" \| "max" \| null } }`（Multipart `edits` 表单字段为 `svg[model]` 与 `svg[reasoning][effort]`） | **2.6 新增**：在项目已具备 SVG 访问权限基础上，仅当额外开通 **SVG 模型选择权限（SVG model selection enabled）** 时才可传入，用于指定矢量作者模型与独立推理强度（如 `{"model": "gpt-5.6-sol", "reasoning": {"effort": "medium"}}`）；**一旦传入 `svg` 对象，`svg.model`（`minLength: 1`）为必填项**；未开通模型选择权限时必须省略 `svg` 对象（由平台默认矢量作者生成，且 SVG 管线不启用服务端内置提示词自动改写） |
| `frame_count` | `integer` | 可选 | `generations`, `edits`（`output_format: "gif"`） | `2`–`16`；默认 `9` | **2.6 新增**：GIF 动画帧数；超 16 帧直接触发 `type: "image_generation_user_error"`；与单帧 `size` 共同受总像素预算制约 |
| `frame_duration_ms` | `integer` | 可选 | `generations`, `edits`（`output_format: "gif"`） | 指南推荐 `20`–`2000`（ms）；OpenAPI Schema `minimum: 20`（无 `maximum: 2000`，编码帧延迟上限 `655,350` ms）；默认 `200` | **2.6 新增**：每帧停留时长，API 自动四舍五入至 **10 ms** 整数倍 |
| `moderation` | `string` | 可选 | `generations`, `edits` | `"auto"`（默认）, `"low"` | 内容安全审核严格度；`low` 为较宽松过滤 |
| `input_fidelity` | — | **旧代际遗留（应省略）** | `edits`（仅 1 代旧模型） | — | **不适用于 2.5 / 2.6（Sunburst / Flare）**：官方 `images.md` 仅对已关停的 `gpt-image-1.5`（`low`/`high`）与 `gpt-image-1-mini`（仅 `low`）保留枚举说明，`gpt-image-2` 强制省略，官方指南已将其划入 `Earlier GPT Image models`（`not Sunburst or Flare`），新集成切勿依赖该字段 |
| `stream` | `boolean` | 可选 | `generations`, `edits` | `false`（默认）, `true` | 开启后返回 SSE 渐进流；**不支持 `svg` 与 `gif`** |
| `partial_images` | `integer` | 可选 | `generations`, `edits` | `0`–`3`；默认 `0` | 仅 `stream: true` 时生效（`0` 表示仅通过 SSE 返回最终完成事件；若最终渲染较快完成，实际推送的预览帧数可能少于 `partial_images` 设定值）；每张渐进预览图额外消耗 **+100 image output tokens**；**不支持 `svg` 与 `gif`** |
| `safety_identifier` | `string` | 可选 | `generations`, `edits` | ≤ 128 字符（建议哈希后的终端用户 ID 或会话 ID） | **推荐替代 `user`**；用于终端用户级滥用追踪，避免连带封禁整个组织；非空时优先级高于 `user` |
| `user` | `string` | 可选（**已弃用**） | `generations`, `edits` | 终端用户标识字符串 | 已被 `safety_identifier` 取代，仅作为向下兼容回退 |
| `response_format` | — | **不支持** | — | — | **GPT Image 全系不支持 `url` 返回**，固定返回 Base64 字符串 (`b64_json`) |

#### 典型请求 JSON 示例（`generations` 标准 / GIF 与 `edits` JSON）

**① `POST /v1/images/generations`（标准光栅图）**

```json
{
  "model": "gpt-image-2.6-sunburst",
  "prompt": "A minimalist isometric glass greenhouse in morning sunlight, clean editorial lighting",
  "size": "1536x1024",
  "quality": "high",
  "complexity": "medium",
  "output_format": "webp",
  "output_compression": 90,
  "background": "opaque",
  "n": 1,
  "safety_identifier": "usr_sha256_9f86d081884c"
}
```

**② `POST /v1/images/generations`（2.6 GIF 动图；`edits` 亦支持无 `mask` 静态参考图引导动图）**

```json
{
  "model": "gpt-image-2.6-flare",
  "prompt": "A cozy pixel-art campfire flickering gently under a starry night sky, seamless loop",
  "size": "896x896",
  "quality": "medium",
  "output_format": "gif",
  "frame_count": 8,
  "frame_duration_ms": 150
}
```

**③ `POST /v1/images/edits`（JSON 多图参考 + `markup` 透明标注层）**

```json
{
  "model": "gpt-image-2.6-sunburst",
  "prompt": "将红圈标注区域的复古台灯替换为黄铜材质落地灯，保持室内光影自然一致",
  "images": [
    { "image_url": "https://example.com/living-room.png" },
    { "file_id": "file-abc123brasslampref" }
  ],
  "markup": { "image_url": "https://example.com/red-circle-markup.png" },
  "complexity": "medium",
  "size": "1536x1024",
  "output_format": "png"
}
```

---

### 1.3.2 `gpt-image-2.5-sunburst` / `gpt-image-2.5-flare`（现役）

- **支持端点**：
  - `POST /v1/images/generations`（`application/json`）
  - `POST /v1/images/edits`（`application/json` 或 `multipart/form-data`）
  - `POST /v1/batches`（异步批处理，含 `-2026-09-08` 快照，`completion_window: "24h"`，享 50% 批处理折扣）
- **与 `gpt-image-2.6-*` 的精确参数差异**：

| 维度 | `gpt-image-2.5-sunburst` / `gpt-image-2.5-flare` 规格 |
| :--- | :--- |
| **支持的核心参数** | `model`（含快照 `gpt-image-2.5-sunburst-2026-09-08` / `gpt-image-2.5-flare-2026-09-08`）, `prompt`（≤32,000 字符）, `images` / `image[]`（≤16 张, <50MB，JSON 原生支持 `file_id` 与 `image_url`）, `mask`（须与首张原图**同格式、同尺寸**且含 Alpha 通道, <50MB）, **`markup`**（与首图等尺寸透明 PNG，首图与标注层各自 ≤16,777,216 px 且 <50MB，与 `mask` 互斥）, `n`（1–10）, `size`（`auto` 或自定义像素：16 倍数、单边 ≤3840px、总像素 655,360–8,294,400 即上限 `3840x2160` / `2160x3840` 不可传 `3840x3840`、比例 1:3–3:1；超 `2560x1440` 为实验性分辨率）, `quality`（`auto` / `low` / `medium` / `high` / `xhigh` / `max`）, **`complexity`（`low` / `medium` / `high`，默认 `high`，无附加费）**, `background`（`auto` / `opaque` / `transparent`）, `output_format`（仅光栅：`png` 默认 / `jpeg` / `webp`）, `output_compression`（0–100，仅 `jpeg`/`webp` 下默认 `100`，`png` 下须省略）, `moderation`（`auto` / `low`）, `stream`, `partial_images`（0–3）, `safety_identifier`, `user`（已弃用） |
| **不支持 / 旧代际遗留参数** | **不支持** 2.6 专属的 `output_format: "svg"`、`output_format: "gif"`、`svg`、`frame_count`、`frame_duration_ms`，以及退役模型参数 `response_format`、`style`；旧代际 `input_fidelity` 已被官方指南归入早于 Sunburst/Flare 的 1 代模型章节，新集成应省略 |

---

### 1.3.3 `gpt-image-2`（含快照 `gpt-image-2-2026-04-21` — 已弃用，2027-02-10 下线）

- **支持端点**：`POST /v1/images/generations`（JSON）、`POST /v1/images/edits`（JSON / Multipart）；**不支持 `POST /v1/batches`**
- **与 `2.5` / `1.5` 相比的关键破坏性差异（迁移必看）**：

| 参数名 | `gpt-image-2` 行为与限制 |
| :--- | :--- |
| `input_fidelity` | **已移除 / 不支持**：模型默认永久高保真读取参考图，**显式传入 `input_fidelity` 会返回校验错误** |
| `output_format` | 仅支持 `png`（**官方默认**）、`webp`、`jpeg`（不支持 `svg` / `gif`） |
| `background` | 支持 `auto`（默认）、`opaque`，以及**预览支持（in preview）`transparent`**（使用 `transparent` 时须将 `output_format` 设为 `png` 或 `webp`） |
| `size` | 支持 `auto` 及 2 代自定义像素规则（16 倍数、单边 ≤3840px、总像素 655,360–8,294,400［上限 `3840x2160` / `2160x3840`］、1:3–3:1；超 `2560x1440` 为实验性分辨率） |
| `quality` | `auto`, `low`, `medium`, `high`（不含 2.5/2.6 扩展的 `xhigh`/`max`） |
| 其他通用参数 | 支持 `prompt`（≤32,000）、`images`/`image[]`（≤16 张）、`mask`（须与首张原图同格式、同尺寸且含 Alpha 通道）、`n`（1–10）、`output_compression`（0–100，仅 `jpeg`/`webp` 有效，`png` 下须省略）、`moderation`（`auto`/`low`）、`stream`、`partial_images`（0–3）、`safety_identifier`/`user`；不支持 `response_format`、`complexity`、`svg`/`gif`、`markup` |

---

### 1.3.4 `gpt-image-1.5`、`gpt-image-1`、`gpt-image-1-mini`、`chatgpt-image-latest`（历史标准 / 中转兼容主力）

> **说明**：OpenAI 官方已分别于 2026-10-23（`gpt-image-1`）与 2026-12-01（`gpt-image-1.5`、`gpt-image-1-mini`）关闭直连端点，但 Azure 历史部署、NewAPI / OneAPI 聚合中转及开源兼容实现仍大量沿用本套参数规范。

- **支持端点**：
  - `POST /v1/images/generations`（`application/json`）
  - `POST /v1/images/edits`（`multipart/form-data` 与 `application/json`）
  - **均不支持** `POST /v1/images/variations`

| 参数名 | 类型 | 必填/可选 | `gpt-image-1.5` | `gpt-image-1` | `gpt-image-1-mini` | 说明与约束 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | 必填 | `"gpt-image-1.5"` / `"gpt-image-1.5-2025-12-16"` | `"gpt-image-1"` | `"gpt-image-1-mini"` | `chatgpt-image-latest` 曾作为最新别名指向本系列最新稳定版 |
| `prompt` | `string` | 必填 | ≤ 32,000 字符 | ≤ 32,000 字符 | ≤ 32,000 字符 | 支持精细文字排版 |
| `image` / `image[]` / `images` | `file[]` / `object[]` | `edits` 必填 | 最多 16 张，`< 50MB`，PNG/JPEG/WebP | 最多 16 张，`< 50MB`，PNG/JPEG/WebP | 最多 16 张，`< 50MB`，PNG/JPEG/WebP | JSON 模式用 `images: [{ image_url \| file_id }]`；Multipart 用 `image` 或 `image[]` |
| `mask` | `file` / `object` | `edits` 可选 | 同原图格式与尺寸、含 Alpha 通道（`< 50MB`） | 同左 | 同左 | Alpha=0 区域为重绘区域；若原图为无 Alpha 的 JPEG 则不可混传 PNG `mask` |
| `n` | `integer` | 可选 | `1`–`10`（默认 `1`） | `1`–`10`（默认 `1`） | `1`–`10`（默认 `1`） | 生成张数 |
| `size` | `string` | 可选 | `"auto"`（默认）, `"1024x1024"`, `"1536x1024"`, `"1024x1536"` | 同左 | 同左 | **不支持自定义任意像素**，仅固定三档 + `auto` |
| `quality` | `string` | 可选 | `"auto"`（默认）, `"low"`, `"medium"`, `"high"` | 同左 | 同左 | 不支持 `standard`/`hd` 及 `xhigh`/`max` |
| `background` | `string` | 可选 | `"auto"`（默认）, `"opaque"`, `"transparent"` | 同左 | 同左 | `transparent` 要求 `output_format` 为 `png` 或 `webp` |
| `output_format` | `string` | 可选 | `"png"`（默认）, `"jpeg"`, `"webp"` | 同左 | 同左 | 不支持 `svg` / `gif` |
| `output_compression` | `integer` | 可选 | `0`–`100`（仅 `jpeg`/`webp` 下默认 `100`） | 同左 | 同左 | 仅 `jpeg` / `webp` 有效；默认 `png` 下必须省略 |
| `moderation` | `string` | 可选 | `"auto"`（默认）, `"low"` | 同左 | 同左 | 审核严格度 |
| `input_fidelity` | `string` | `edits` 可选 | `"low"`（默认）, `"high"` | `"low"`（默认）, `"high"` | **仅支持 `"low"`** | **`gpt-image-1-mini` 不支持 `high`**；`high` 显著提升人脸/Logo 保持度并增加输入图像 token 计费 |
| `stream` | `boolean` | 可选 | `false`（默认）, `true` | 同左 | 同左 | 开启 SSE 渐进流 |
| `partial_images` | `integer` | 可选 | `0`–`3`（默认 `0`） | 同左 | 同左 | 配合 `stream: true` 返回渐进预览帧 |
| `response_format` | — | **不支持** | 不支持（固定 `b64_json`） | 不支持（固定 `b64_json`） | 不支持（固定 `b64_json`） | 传 `url` 会被官方拒绝（部分中转站会私自转存并回填 URL） |
| `style` | — | **不支持** | 不支持 | 不支持 | 不支持 | 仅 `dall-e-3` 专用 |
| `safety_identifier` / `user` | `string` | 可选 | 支持 | 支持 | 支持 | 终端用户标识 |

---

### 1.3.5 `dall-e-3`（已退役 — 2026-05-12 关闭，中转/旧系统兼容参考）

- **支持端点**：**仅 `POST /v1/images/generations`**（Content-Type：`application/json`）；**不支持 `edits` 和 `variations`**。

| 参数名 | 类型 | 必填/可选 | 合法枚举 / 范围 / 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | 必填 | `"dall-e-3"` | — |
| `prompt` | `string` | 必填 | 最大 **4,000 字符** | 官方会自动改写 prompt 并在响应中返回 `revised_prompt` |
| `n` | `integer` | 可选 | **仅支持 `1`**（默认 `1`） | 传大于 1 会直接报错 |
| `size` | `string` | 可选 | `"1024x1024"`（默认）, `"1792x1024"`, `"1024x1792"` | 固定三档，不支持 `auto` 与 `1536x1024` |
| `quality` | `string` | 可选 | `"standard"`（默认）, `"hd"` | `hd` 提供更精细细节与一致性 |
| `style` | `string` | 可选 | `"vivid"`（默认）, `"natural"` | **`dall-e-3` 独占参数**：`vivid` 偏超现实/戏剧感，`natural` 偏自然写实 |
| `response_format` | `string` | 可选 | `"url"`（默认）, `"b64_json"` | `url` 临时签名链接有效期约 60 分钟 |
| `user` | `string` | 可选 | 字符串 | 终端用户追踪标识 |
| 不支持字段 | — | — | `background`, `output_format`, `output_compression`, `moderation`, `stream`, `partial_images`, `input_fidelity` 等均不支持 | — |

---

### 1.3.6 `dall-e-2`（已退役 — 2026-05-12 关闭，中转/旧系统兼容参考）

- **支持端点**：
  - `POST /v1/images/generations`（Content-Type：`application/json`）
  - `POST /v1/images/edits`（Content-Type：**仅 `multipart/form-data`**）
  - `POST /v1/images/variations`（Content-Type：**仅 `multipart/form-data`**；**整个端点已随 `dall-e-2` 一并退役**，官方迁移方案为改用 `/v1/images/edits` + GPT Image 模型）

| 参数名 | 类型 | 必填/可选 | 适用端点 | 合法枚举 / 范围 / 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | 可选 | 全部 3 个端点 | `"dall-e-2"`（历史上不传 `model` 时的默认值） | — |
| `prompt` | `string` | `generations`, `edits` 必填 | `generations`, `edits` | 最大 **1,000 字符** | `variations` 端点不接受 `prompt` |
| `image` | `file` | `edits`, `variations` 必填 | `edits`, `variations` | **单张正方形 PNG，`< 4MB`** | `edits` 下若不传 `mask`，原图本身必须包含透明区域；仅支持单张，不支持多图数组 |
| `mask` | `file` | `edits` 可选 | `edits` | **单张正方形 PNG，`< 4MB`**，须与 `image` 尺寸完全一致 | Alpha=0 区域为待编辑区 |
| `n` | `integer` | 可选 | 全部 3 个端点 | `1`–`10`；默认 `1` | — |
| `size` | `string` | 可选 | 全部 3 个端点 | `"256x256"`, `"512x512"`, `"1024x1024"`（默认） | 仅支持正方形三档 |
| `response_format` | `string` | 可选 | 全部 3 个端点 | `"url"`（默认）, `"b64_json"` | `url` 有效期约 60 分钟 |
| `user` | `string` | 可选 | 全部 3 个端点 | 字符串 | 终端用户追踪标识 |
| 不支持字段 | — | — | — | `quality`, `style`, `background`, `output_format`, `output_compression`, `moderation`, `stream`, `partial_images`, `input_fidelity` 均不支持 | — |

---

## 1.4 跨参数互斥规则与校验约束矩阵

| 规则编号 | 触发条件 | 强制约束 / 互斥行为 |
| :--- | :--- | :--- |
| **R1** | `background: "transparent"` | OpenAI API Reference 与 `openai-python` 严格规定 `output_format` **必须**为 `"png"` 或 `"webp"`；与 `output_format: "jpeg"`、`"gif"`、`"svg"` **均不兼容/互斥报错**（注：`gpt-image-2` 的 `transparent` 处于预览支持，同样须搭配 `"png"` 或 `"webp"`）。 |
| **R2** | `output_compression`（0–100） | **仅在 `output_format` 为 `jpeg` 或 `webp` 时生效**（省略时默认 `100`）；与 `png`（默认输出格式）、`svg`、`gif` 均不兼容——客户端封装层**严禁自动填充 `"output_compression": 100`**，否则在默认 `png` 请求下会直接报错。 |
| **R3** | `edits` 使用 `mask` 或 `markup` | • **`mask`**：必须与首张待编辑原图**同格式（same format）、同尺寸**（`< 50MB`）且**包含 Alpha 透明通道**（若首张原图传 JPEG 而 `mask` 传 PNG 会因格式不一致报错）；<br>• **`markup`（2.5 / 2.6）**：须为与首张主图方向校准后等尺寸的透明 PNG（首张主图与 `markup` 各自总像素均须 `≤ 16,777,216 px`［16 MP］且文件 `< 50MB`）；<br>• **`mask` 与 `markup` 二者严格互斥**，不可同时传入。 |
| **R4** | `output_format: "svg"`（2.6） | **本身需项目开通 SVG 访问权限**（即使省略 `svg` 对象），且仅输出**纯静态矢量 XML**（不含 `<script>`、外部资源或内嵌光栅图像）；同时支持 `generations` 与 `edits`（`edits` 仅接受 PNG/JPEG/WebP 光栅参考图，不支持直接传入 SVG 输入图编辑）；**强制 `n=1`**；**禁止** `background: "transparent"`、`stream: true`、`partial_images`、`output_compression`（服务端亦不启用内置提示词自动改写）；顶层 `complexity` 仅控制内部参考光栅图规划，独立于 `svg.reasoning.effort`；仅当项目额外开通 SVG 模型选择权限时才可传 `svg` 对象——**传入 `svg` 对象时 `svg.model`（`minLength: 1`）必填**（可选 `svg.reasoning.effort`；Multipart `edits` 支持 `svg[model]` 与 `svg[reasoning][effort]`），未开通模型选择权限时必须省略 `svg` 对象。 |
| **R5** | `output_format: "gif"`（2.6） | **需所选模型开通 GIF 预览访问权限（GIF preview access）**；同时支持 `generations` 与 `edits`（`edits` 支持静态参考图引导动图，但**禁止传入 `mask`**；不支持 `background: "transparent"`）；`frame_count` 严格校验 `2`–`16`（超 16 报 `type: "image_generation_user_error"`）；`frame_duration_ms` 指南推荐 `20`–`2000` ms，Images API OpenAPI Schema 设 `minimum: 20`（无 `maximum: 2000` 硬校验，10ms 步进取整，GIF 编码帧延迟上限 `655,350 ms`）；**禁止** `stream: true`、`partial_images`、`output_compression`；`frame_count`、单帧 `size` 与生成数 `n` 共同受模型单帧尺寸上限与请求总像素预算（~8.29M px）制约，超限会触发 `type: "image_generation_user_error"`（此时应调小 `frame_count`、单帧分辨率或 `n`，或改传 `size: "auto"`；代码应以 `error.type` / `error.code` 为稳定判据，切勿耦合 `error.message` 文本）。 |
| **R6** | `edits` JSON 图像引用对象 | `images[]` 中每项以及 `mask`、`markup` 对象内，`image_url`（字符串 `maxLength: 20,971,520`，约 20 MiB）与 `file_id` **必须二选一互斥**，不可同时传入或同时为空。 |
| **R7** | `gpt-image-*` 传 `response_format` | 官方 GPT Image 全系（1 / 1.5 / 2 / 2.5 / 2.6）固定返回 `b64_json`，**不支持 `response_format` 参数**（亦不支持 `style`）。 |
| **R8** | `input_fidelity` 代际边界 | 仅历史 1 代模型支持（`gpt-image-1` / `1.5` 支持 `low` / `high`，`gpt-image-1-mini` 仅允许 `low`）；`gpt-image-2` 移除该参数并永久高保真，**显式传入会报错**；官方指南亦明确声明该字段不适用于 `2.5` / `2.6`（Sunburst / Flare），现役集成一律省略。 |
| **R9** | `safety_identifier` 与 `user` 同传 | 非空 `safety_identifier`（≤128 字符）**覆盖 `user`**；`user` 已标记弃用。 |
| **R10** | `partial_images`（0–3） | 仅在 `stream: true` 时生效（`0` 仅流式返回最终完成事件，`1`–`3` 每张实际产出的预览帧额外消耗 `+100 image output tokens`；若最终图像渲染提前完成，实际发射的预览帧数可能少于 `partial_images`）；光栅格式支持，SVG/GIF 禁用。 |

---

## 1.5 响应格式（非流式 JSON & 流式 SSE）

### 1.5.1 非流式响应（`stream: false`）

```json
{
  "created": 1765705200,
  "model": "gpt-image-2.6-sunburst",
  "data": [
    {
      "b64_json": "iVBORw0KGgoAAAANSUhEUgAA..."
    }
  ],
  "background": "opaque",
  "output_format": "png",
  "size": "1024x1024",
  "quality": "high",
  "usage": {
    "total_tokens": 1150,
    "input_tokens": 100,
    "output_tokens": 1050,
    "input_tokens_details": {
      "text_tokens": 50,
      "image_tokens": 50
    },
    "output_tokens_details": {
      "image_tokens": 1050,
      "text_tokens": 0
    }
  }
}
```

- **字段说明**：
  - `created` (`integer`)：Unix 秒级时间戳（**注意字段名差异**：非流式 JSON 顶层为 **`created`**，而 `1.5.2` 流式 SSE 事件负载中字段名变为 **`created_at`**）。
  - `data[]` (`array`)：结果数组；GPT Image 全系固定仅返回 `b64_json`（当 `output_format: "svg"` 时为 UTF-8 SVG 文本的 Base64 载荷，**不返回 `url` 与 `revised_prompt`**；注：官方 API Reference 自动生成的 `200 — Example` 机械混拼了互斥字段，切勿照搬；若需主控模型改写后的 `revised_prompt`，仅见于第 4 章 Responses API 的 `image_generation_call` 项）。历史已退役的 **`dall-e-3` 才返回 `data[].revised_prompt`**（`url` 模式下同时返回 60 分钟有效的临时签名链接 `url`）。
  - `background`、`output_format`、`size`、`quality`（及可选回显 `model`、`safety_identifier`）：GPT Image 响应顶层回显实际采用的渲染属性与安全标识（注意非流式 `ImagesResponse.background` 仅返回解析后的 `"transparent" | "opaque"`，而流式事件 Schema 定义为 `"transparent" | "opaque" | "auto"`）。
  - `usage`（GPT Image 专属）：包含 `total_tokens`、`input_tokens`、`output_tokens`、`input_tokens_details`（`text_tokens`, `image_tokens`）以及可选 `output_tokens_details`（`image_tokens`, `text_tokens`）。
  - `svg_usage`（**仅 `output_format: "svg"` 时返回**）：独立统计矢量作者模型的 token 消耗，结构为 `{ "input_tokens": integer, "output_tokens": integer, "reasoning_tokens": integer, "total_tokens": integer, "model": string }`。

### 1.5.2 流式 SSE 响应（`stream: true` + `partial_images: 0..3`）

响应头为 `Content-Type: text/event-stream`，按端点触发不同事件命名空间（`partial_images: 0` 时仅推送单条 `*.completed` 事件；若最终图像渲染较快完成，实际推送的 `*.partial_image` 预览帧数量**可能少于** `partial_images` 请求值）：

- **与非流式 `ImagesResponse` 的三处关键 Schema 差异**：
  1. 时间戳字段名由非流式的 `created` 变为 **`created_at`**；
  2. `background` 枚举类型定义为 `"transparent" | "opaque" | "auto"`（非流式仅为 `"transparent" | "opaque"`）；
  3. `*.completed` 事件（另可选携带 `model` 与 `safety_identifier`）的 `usage` 对象**不含 `output_tokens_details`**（该子对象仅存在于非流式 `ImagesResponse.usage`）。

| 端点 | 渐进预览事件 | 最终完成事件 |
| :--- | :--- | :--- |
| `POST /v1/images/generations` | `image_generation.partial_image` | `image_generation.completed` |
| `POST /v1/images/edits` | `image_edit.partial_image` | `image_edit.completed` |

```text
event: image_generation.partial_image
data: {"type":"image_generation.partial_image","b64_json":"...","created_at":1765705201,"size":"1024x1024","quality":"high","background":"opaque","output_format":"png","partial_image_index":0}

event: image_generation.completed
data: {"type":"image_generation.completed","b64_json":"...","created_at":1765705208,"size":"1024x1024","quality":"high","background":"opaque","output_format":"png","usage":{"total_tokens":1150,"input_tokens":100,"output_tokens":1050,"input_tokens_details":{"text_tokens":50,"image_tokens":50}}}
```

- **客户端流式接收完整示例（Python）**：官方 Image Generation Guide 的流式示例代码仅监听了 `partial_image` 而漏存了最终成图，生产代码**必须同时监听 `*.completed` 事件**（`edits` 端点将下方事件前缀替换为 `image_edit.` 即可）：

```python
import base64
from openai import OpenAI

client = OpenAI()

stream = client.images.generate(
    model="gpt-image-2.6-sunburst",
    prompt="Draw a river made of white owl feathers winding through a serene winter forest",
    stream=True,
    partial_images=2,
)

for event in stream:
    if event.type == "image_generation.partial_image":
        idx = event.partial_image_index
        with open(f"river-partial-{idx}.png", "wb") as f:
            f.write(base64.b64decode(event.b64_json))
    elif event.type == "image_generation.completed":
        with open("river-final.png", "wb") as f:
            f.write(base64.b64decode(event.b64_json))
```

### 1.5.3 标准错误响应格式

OpenAI Images API（及 NewAPI 兼容网关）在校验失败、模型下线、安全策略拦截或限流时统一返回标准错误 JSON 结构：

```json
{
  "error": {
    "message": "Your request was rejected as a result of our safety system.",
    "type": "image_generation_user_error",
    "param": null,
    "code": "moderation_blocked",
    "moderation_details": {
      "moderation_stage": "input",
      "categories": [
        "violence"
      ]
    }
  }
}
```

- **高频错误类型与错误码速查**：
  - `400 Bad Request` + `type: "image_generation_user_error"`（或请求 Schema 校验层的 `type: "invalid_request_error"` + `code: "invalid_value"`）：GIF `frame_count > 16`、精灵图总像素超限、非 16 倍数 `size`、`transparent` 配非 `png`/`webp` 格式（如 `jpeg`/`gif`/`svg`）、或违反 R1–R10 互斥规则（注：生图管线用户侧错误将 `"image_generation_user_error"` 置于 `error.type` 而非 `error.code`）。
  - `400 Bad Request` + `type: "image_generation_user_error"` + `code: "moderation_blocked"`（旧模型兼容 `"content_policy_violation"`）：提示词、参考图或生成结果触发安全审核拦截；GPT Image 2.x 响应中额外返回 `error.moderation_details`（含 `moderation_stage: "input" | "output" | "unknown"` 与命中的 `categories` 数组）。
  - `403 Forbidden` / `404 Not Found` + `code: "model_not_found"`：组织未完成 API Organization Verification、项目未开通 SVG / GIF 预览权限、无模型权限，或调用了已关停的历史模型（如 `dall-e-3`、`gpt-image-1.5`、`chatgpt-image-latest`）。
  - `429 Too Many Requests` + `code: "rate_limit_exceeded"`：触发 IPM/TPM 限流，应结合 `Retry-After` 退避重试（**程序判据建议**：统一以 HTTP 状态码、`error.type` 及稳定的 **`error.code`** 进行分支判断，切勿硬编码匹配 `error.message` 文案；遇到 `image_generation_user_error` 或配额错误时，在修改请求前切勿自动重试）。

### 1.5.4 异步批处理（Batch API：`POST /v1/batches`）

针对非实时的大批量文生图与图像编辑任务，OpenAI 提供异步 Batch API（**50% 价格折扣**，`completion_window: "24h"`；注意端点为复数 **`POST /v1/batches`**，请求 `/v1/batch` 会返回 `404`；`/v1/files` 与 `/v1/batches` **不适用 ZDR**）：

- **模型支持范围**：生图批处理目前**仅现役 `gpt-image-2.5-sunburst`（含 `-2026-09-08` 快照）与 `gpt-image-2.5-flare`（含 `-2026-09-08` 快照）支持**；已弃用的 `gpt-image-2`（含 `-2026-04-21`）与现役旗舰 `gpt-image-2.6-sunburst` / `gpt-image-2.6-flare` **均不支持 Batch API**。
- **标准四步工作流与配额约束**：
  1. **上传输入 JSONL（`POST /v1/files`）**：以 `multipart/form-data` 上传 `.jsonl` 文件并指定 `purpose: "batch"`。**单文件必须锁定单一 `model`**，最多 **`50,000` 行** 且大小 **`≤ 200 MB`**；单组织创建速率上限为 **`2,000` batches/hour**（排队输入 token 与 Background `2h`/`8h` 任务共享组织的 Batch/Background Rate Limit，不占用实时 IPM/TPM 配额）。每行 `body` **禁止传入 `stream: true`**；当 `url` 为 `"/v1/images/edits"` 时，`body` 采用 JSON 编辑格式，通过 `images: [{"image_url": "..."} | {"file_id": "file-..."}]`（及可选 `mask` / `markup` 对象）引用图像。
  2. **创建批处理任务（`POST /v1/batches`）**：指定 `input_file_id`、`endpoint`（`"/v1/images/generations"` 或 `"/v1/images/edits"`）与 `completion_window: "24h"`。输出与错误文件默认自**文件生成时起保留 30 天**，可通过 `output_expires_after: { "anchor": "created_at", "seconds": 3600..2592000 }` 自定义保留时长（1 小时至 30 天；**注意**：`anchor` 唯一合法字面量为 `"created_at"`，但其计时起点是**输出/错误文件自身的创建时间［`measured from file creation`］**，而非 Batch 作业提交时间）。
  3. **轮询、列表与取消**：调用 `GET /v1/batches/{batch_id}` 轮询状态（共 **8 种生命周期状态**：`validating` \| `failed` \| `in_progress` \| `finalizing` \| `completed` \| `expired` \| `cancelling` \| `cancelled`）；列表查询调用 `GET /v1/batches`；中途取消调用 `POST /v1/batches/{batch_id}/cancel`（在途请求最长需 10 分钟收尾）。
  4. **下载结果文件并按 `custom_id` 映射（`GET /v1/files/{output_file_id}/content`）**：每行成功结果的 `response.body` 与 `1.5.1` 非流式 `ImagesResponse` 一致，失败或超时（`code: "batch_expired"`）行写入 `error_file_id`。**高频必踩警告：输出 JSONL 的行顺序可能与输入文件不一致（`output line order may not match the input line order`）**，严禁按行号顺序对齐，**必须通过每行唯一的 `custom_id` 关联输入与输出**（取消或过期任务重试前，同样须先按 `custom_id` 剔除 `output_file_id` 中已完成计费的请求）。

```jsonl
{"custom_id":"gen-001","method":"POST","url":"/v1/images/generations","body":{"model":"gpt-image-2.5-sunburst","prompt":"Minimalist ceramic tea set on linen cloth","size":"1536x1024","quality":"high","output_format":"webp"}}
{"custom_id":"edit-002","method":"POST","url":"/v1/images/edits","body":{"model":"gpt-image-2.5-sunburst","prompt":"Replace background with warm autumn studio backdrop","images":[{"file_id":"file-abc123teaset"}],"output_format":"png"}}
```

```json
{
  "input_file_id": "file-batchinput987xyz",
  "endpoint": "/v1/images/generations",
  "completion_window": "24h",
  "output_expires_after": {
    "anchor": "created_at",
    "seconds": 604800
  }
}
```

---

## 1.6 NewAPI / OneAPI 标准 Images 兼容与透传规范

综合 `docs.newapi.ai` 官方接口规范、`QuantumNous/new-api` 仓库源码实现与 Google AI Studio OpenAI 兼容层文档，工程对接须重点防范以下五类协议陷阱：

### 1.6.1 标准端点路由、DTO 扩展字段透传与合成 SSE 陷阱

1. **标准端点与渠道转换范围**：
   - 对外暴露 OpenAI 图像端点 `POST /v1/images/generations`（`application/json`）与 `POST /v1/images/edits`（`multipart/form-data` 及 `application/json`；切勿使用已随 OpenAI 早期文本编辑模型退役的 `/v1/edits`）；`POST /v1/images/variations` 在新版路由中已固定返回 `Not Implemented`。
   - 后台渠道适配器（`ConvertImageRequest`）可将标准 OpenAI `ImageRequest` 转换至 OpenAI、Google Imagen（**注意**：`relay/channel/gemini` 的图像转换器严格校验模型名须以 `imagen` 开头，**拒绝** `gemini-*` 原生多模态生图模型；并将 `quality: "hd" | "high" | "2K"` 映射为上游 `imageSize: "2K"`）、字节豆包（`Seedream`）、xAI（`Grok Imagine`）等上游渠道。注意阿里云百炼 `qwen-image` 系列在官方文档中另行定义了混合桥接请求体（详见 `1.6.2`），而部分国内渠道在请求 `response_format: "b64_json"` 时存在未自动将上游临时 URL 下载转码为 Base64 的版本差异，客户端应同时兼容读取 `data[].b64_json` 与 `data[].url`。
2. **合成流式 SSE 缺陷（据 `QuantumNous/new-api` 源码实现）**：
   - 当下游客户端传 `stream: true` 而上游渠道仅返回同步 JSON 时，NewAPI 的合成流处理器（`openaiImageJSONAsStreamHandler`）会将其包装为单帧完成 SSE 流，但**即使在 `POST /v1/images/edits` 端点上也固定硬编码输出 `type: "image_generation.completed"`**（而非 OpenAI 官方的 `"image_edit.completed"`），且可能缺失强类型 OpenAI Python/TS SDK 流式事件 Schema 要求的 `background`、`output_format`、`quality`、`size` 属性，客户端解析 `edits` 流式回包时需做好宽松兼容。
3. **DTO 重编码与扩展字段丢弃陷阱（`relaykit/dto/openai_image.go` & Issue #7340）**：
   - `relaykit/dto.ImageRequest` 在反序列化时会将结构体未显式声明的未知键收入内部 `Extra` 映射，但重序列化转发时默认不合并 `ExtraFields`。尽管新版主干已显式声明 GPT-Image-2.6 的核心字段（`background`, `moderation`, `output_format`, `output_compression`, `partial_images`, `stream`, `images`, `mask`, `input_fidelity`, `complexity`, `markup`, `svg`, `frame_count`, `frame_duration_ms`, `watermark` 等，内部校验上限 `MaxImageN = 128`），**非 OpenAI 厂商私有顶层键（如 `aspect_ratio`、`resolution`、`image_size`）以及未在渠道开启 `safety_identifier` 透传开关（或 `PassThroughRequestEnabled` / `PassThroughBodyEnabled`）时的扩展字段仍会在重编码时被静默丢弃**（需终端用户追踪时建议同时携带 `user` 作为兼容回退，或在渠道后台显式开启字段透传）。

### 1.6.2 通义千问百炼 `qwen-image` 混合桥接格式（NewAPI 必看排雷）

在 NewAPI 官方文档（`qwen_createimage.openapi.json` 与 `qwen_editimage.openapi.json`，分类标签为“图像（Images）/通义千问OpenAI格式”）中，调用阿里云百炼 **`qwen-image` / `qwen-image-edit`** 系列采用**“OpenAI 路径与响应体 + 百炼原生请求体”的混合桥接契约**：

- **挂载端点**：`POST /v1/images/generations`（文生图）与 `POST /v1/images/edits`（图编辑，Content-Type 均为 `application/json`）。
- **请求体（百炼原生结构）**：顶层强制 `required: ["model", "input"]`，通过 `input.messages[].content[]` 传递文本 `{ "text": "..." }` 与输入图 `{ "image": "https://..." }`，并在可选 `parameters` 对象中传 `size`（**注意宽高分隔符为星号 `*`**，如 `"1024*1024"`，而非 OpenAI 的 `x`）、`n`、`negative_prompt`、`prompt_extend`、`watermark`。若直接按标准 OpenAI `{ "prompt": "...", "size": "1024x1024" }` 发往该桥接契约会导致参数缺失或校验失败。
- **响应体（OpenAI Images 结构）**：返回标准 `{ "created": integer, "data": [{ "url": string, "b64_json": string, "revised_prompt": string }] }`。

```json
{
  "model": "qwen-image-edit",
  "input": {
    "messages": [
      {
        "role": "user",
        "content": [
          { "image": "https://example.com/input.png" },
          { "text": "将画面背景替换为夜晚霓虹街道，保持主体不变" }
        ]
      }
    ]
  },
  "parameters": {
    "n": 1,
    "negative_prompt": "模糊，畸变，低画质",
    "prompt_extend": true,
    "watermark": false,
    "size": "1024*1024"
  }
}
```

### 1.6.3 NewAPI 调用 Gemini 原生多模态生图双路径与 `contents` 清洗规范

对接 Gemini 原生多模态生图模型（如 `gemini-2.5-flash-image`、`gemini-3-pro-image`、`gemini-3.1-flash-image` / `gemini-nano-banana-3`）时，不可走仅限 `imagen*` 的 NewAPI `/v1/images/generations`，应选用以下两条纯净路径之一：

1. **Gemini 原生透传格式（`POST /v1beta/models/{model}:generateContent`）**：请求体传 `contents` + `generationConfig`（含 `responseModalities: ["TEXT", "IMAGE"]` 或 `["IMAGE"]`、`imageConfig: { "aspectRatio", "imageSize" }` 及可选 `thinkingConfig: { "includeThoughts" }`）；响应从 `candidates[0].content.parts[]` 解析文本与 `inlineData`（Base64 图像数据）。
2. **OpenAI 聊天兼容格式（`POST /v1/chat/completions`）**：归入标准 OpenAI 聊天协议（详见第 3 章），请求体**仅传 `model`、`messages`、`stream` 及 `extra_body.google.image_config.{aspect_ratio, image_size}`**——**严禁按 NewAPI 导出的脏 OpenAPI 示例混入 `contents` 字段**。

### 1.6.4 Google AI Studio 官方 OpenAI 兼容层 `/images/generations` 边界与 `extra_body.google` 规范

- **Base URL（务必锁死 `/openai/` 后缀）**：`https://generativelanguage.googleapis.com/v1beta/openai/`（注意 Google 官方 `aistudio.google.com/docs/openai` 的 `extra_body` Python 示例存在漏写 `openai/` 后缀的笔误，生产配置切勿照搬 `.../v1beta/`）。
- **鉴权头**：`Authorization: Bearer <GEMINI_API_KEY>`
- **端点、模型与标准参数白名单**：
  - Google `/v1beta/openai/` **仅实现了 `POST /v1beta/openai/images/generations`，未实现 `/images/edits` 与 `/images/variations`**（其兼容层 Batch API 亦仅开放给 `/v1/chat/completions` 与 `/v1/embeddings`，且文件上传/下载必须改用原生 `google-genai` SDK 的 `genai.Client().files`）。
  - `aistudio.google.com/docs/openai` 文档字面列举的兼容层生图模型为 **`gemini-2.5-flash-image`** 与 **`gemini-3-pro-image-preview`**（注：结合 AI Studio 模型与弃用总表，预览版已演进出稳定版 `gemini-3-pro-image`、`gemini-3.1-flash-image`、`gemini-nano-banana-3`，而 Imagen 3/4 在 Gemini Dev API 已停服，详见第 5 章）。
  - 该端点仅识别 5 个标准 OpenAI 字段：**`prompt`、`model`、`n`、`size`、`response_format`**（官方所有示例均显式传 `response_format: "b64_json"`；因 Gemini API 不托管临时图片 URL，工程接入建议固定显式传 `"b64_json"`）；其余未在此处或 `extra_body` 声明的标准 OpenAI 字段均会被兼容层**静默忽略**。
- **裸 HTTP、Python SDK 与 JS/TS SDK 的 `extra_body.google` 嵌套层级**：所有 Gemini 专属扩展键**必须统一包裹在 `google` 对象命名空间内部**（切勿将 `aspect_ratio` 等键直接平铺在 `extra_body` 顶层与 `google` 并列）：
  - **REST `curl` 与 OpenAI JS/TS SDK**：JS/TS SDK 会将未知顶层属性原样序列化至请求体，故与裸 HTTP 一致，在请求体顶层传**单层** `"extra_body": { "google": { ... } }`；
  - **OpenAI Python SDK**：因 SDK 发包时会将 `extra_body=` 关键字参数解包拍平合并至顶层 JSON，**必须双层包裹**为 `extra_body={"extra_body": {"google": { ... }}}`。
- **Images 端点官方支持的 4 个 `extra_body.google.*` 扩展字段**：
  - `aspect_ratio`（`string`）：输出宽高比，如 `"16:9"`, `"1:1"`, `"9:16"`, `"4:3"`, `"3:4"` 等
  - `generation_config`（`object`）：Gemini 生成配置对象，官方示例为 `{"responseModalities": ["IMAGE"], "candidateCount": 2}`
  - `safety_settings`（`array`）：自定义安全过滤阈值列表，如 `[{"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE"}]`
  - `tools`（`array`）：启用 Google Search 联网搜索接地生图，如 `[{"google_search": {}}]`——**模型硬约束：`openai.md` 参数表明确限定 `Only for gemini-3-pro-image-preview`**（引言提示仅限 Gemini 3 及更新模型，**给 `gemini-2.5-flash-image` 传入不受支持**）

### 1.6.5 官方导出 OpenAPI 规范（NewAPI `.openapi.json` & OpenAI `manual_spec/openapi.yaml`）代码生成排雷

> **工程强警告**：切勿直接将 NewAPI 文档站导出的 `.openapi.json` 或 OpenAI 仓库的 `manual_spec/openapi.yaml` 原样喂给 OpenAPI 代码生成器（如 `openapi-generator`、`oapi-codegen`、`Orval`），二者均存在严重结构污染，使用前必须清洗打补丁：

1. **NewAPI 导出 `.openapi.json`（Apifox 示例反推与机翻污染）**：
   - `/v1/images/generations`：参数描述中的英文枚举被机翻为中文（`自动`、`透明`、`不透明`、`低，`），缺失 `output_format` 字段，`stream` 被误标为 `type: "string"`，且 `200` 响应 `data[]` 强制 `required: ["url"]`（与 GPT Image 仅返回 `b64_json` 直接冲突）；
   - `/v1/images/edits`：`n` 被误标为 `type: "string"`，`mask` 声明为 `type: "string"` 但 `examples` 为非法二维数组 `[[]]`，且仅收录了旧版 `dall-e-2` 时代的 Multipart 描述；
   - `/v1/chat/completions` Gemini 生图：误打上“原生Gemini格式”标签，且 `required` 同时强制要求互斥的 `messages` 与 `contents`；原生 `geminirelayv1beta` 接口的 `200` 响应 `parts.items` 则被省略为空对象 `{}`。
2. **OpenAI `openai-openapi` 仓库 `manual_spec/openapi.yaml`（v2.3.0 版本滞后与语法硬伤）**：
   - **版本严重滞后**：图像接口仅收录到 `dall-e-2`、`dall-e-3`、`gpt-image-1`，完全不含 `gpt-image-2.x`、JSON `edits`、`complexity`、`markup`、`svg` / `gif` 及 Batch `output_expires_after` 等现役特性；
   - **违反 OpenAPI 3.0 规范的结构错误**：含 **9 处** `required` 引用了 `properties` 未定义的字段（`UsageCodeInterpreterSessionsResult` 误写 `sessions` 而属性为 `num_sessions`；8 个 `ResponseAudio*` / `ResponseCodeInterpreterCall*` 流式事件 Schema 在 `required` 中列了 `response_id` 却漏定义属性）、**5 处** `type` 与 `default` 类型不兼容（如数组 `Eval.testing_criteria` 默认值为字符串 `"eval"`、字符串 `TranscriptionInclude` 默认值为 `[]`、3 个 Realtime Session Schema 把数组默认值 `["text", "audio"]` 误写在 `string` 类型的 `modalities.items` 上），以及 **6 个** 组织/项目证书接口漏声明或错写路径模板参数（`cert_id` vs `certificate_id`、漏声明 `project_id`）；
   - **图像 Schema 默认值跨模型互斥**：`CreateImageRequest` 同时给互斥模型专属字段设置了非空 `default`（`model: "dall-e-2"`、`size: "auto"`、`style: "vivid"`、`output_format: "png"`、`response_format: "url"`），且 `CreateImageEditRequest.size` 的 `default: "1024x1024"` 与其描述自相矛盾——代码生成器若自动注入默认值会导致请求直接报 400。

---

## 1.7 官方文档参考链接

- **OpenAI 官方开发者文档**
  - [Image Generation Guide](https://developers.openai.com/api/docs/guides/image-generation)（Images API & Responses API 选型、最新 GPT-Image-2.6/2.5 能力；[镜像入口](https://platform.openai.com/docs/guides/image-generation)）
  - [Images API Reference](https://developers.openai.com/api/reference/resources/images)（`generations` / `edits` / `variations`；[镜像入口](https://platform.openai.com/docs/api-reference/images)）
  - [Batch API Guide](https://developers.openai.com/api/docs/guides/batch)（`POST /v1/batches` 异步批处理、`output_expires_after` 与 `custom_id` 乱序对齐规范；[镜像入口](https://platform.openai.com/docs/guides/batch)）
  - [Data Residency Guide](https://developers.openai.com/api/docs/guides/data-residency)（区域端点 `{region}.api.openai.com/v1`、非美区图像销售审批与 EU Project Key 约束；[镜像入口](https://platform.openai.com/docs/guides/data-residency)）
  - [Data Controls & Zero Data Retention](https://developers.openai.com/api/docs/guides/your-data)（ZDR 适用端点边界与数据留存合规策略；[镜像入口](https://platform.openai.com/docs/guides/your-data)）
  - [API Pricing](https://developers.openai.com/api/docs/pricing#image-generation) & [Rate Limits Guide](https://developers.openai.com/api/docs/guides/rate-limits) & [Models Reference](https://developers.openai.com/api/docs/models)（标准/Batch 50% 折扣费率、Usage Tiers 与各生图模型 IPM/TPM 配额；[定价镜像](https://platform.openai.com/docs/pricing)）
  - [Model Deprecations & Shutdown Schedule](https://developers.openai.com/api/docs/deprecations)（`dall-e-2`/`3`、`gpt-image-1`/`1.5`/`1-mini`/`2` 停服时间表；[镜像入口](https://platform.openai.com/docs/deprecations)）
  - [Safety Identifiers Guide](https://developers.openai.com/api/docs/guides/safety-best-practices#implement-safety-identifiers)（`safety_identifier` 替代 `user`；[镜像入口](https://platform.openai.com/docs/guides/safety-best-practices)）
  - *OpenAI Responses API 生图工具文档请参阅 [第 4 章 Responses 图片工具](./04-responses-tool.md)*
- **NewAPI / OneAPI 官方文档与源码**
  - [NewAPI 官方文档](https://docs.newapi.ai/)（AI 模型接口 -> 图像 / 聊天 / Gemini 原生格式 / 通义千问混合桥接格式；[历史域名](https://docs.newapi.pro/)）
  - [NewAPI GitHub 官方仓库](https://github.com/QuantumNous/new-api)（现役唯一主仓，README 旧徽章残留的 `Calcium-Ion/new-api` 已迁移至此；官方 Docker Hub 镜像保留 `calciumion/new-api:latest`）
- **Google Gemini OpenAI 兼容层官方文档**
  - [Google AI Studio OpenAI Compatibility](https://aistudio.google.com/docs/openai)（规范主入口；[ai.google.dev 镜像](https://ai.google.dev/gemini-api/docs/openai)，含 `/v1beta/openai/images/generations` & `/chat/completions`、`extra_body.google` 扩展）

---

> [← 返回总目录](./README.md) · 上一章：[0. 全局速查总表与 2026 关键避坑预警](./00-overview.md) · 下一章：[2. OpenRouter 图片接口](./02-openrouter.md)
