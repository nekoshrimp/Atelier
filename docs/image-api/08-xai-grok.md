> [← 返回总目录](./README.md) · 上一章：[7. 火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md) · 下一章：[9. Black Forest Labs / FLUX 原生](./09-bfl-flux.md)

# 8. xAI / Grok 原生

## 本章目录

- [8.1 厂商概览](#81-厂商概览)
- [8.2 模型与端点总表](#82-模型与端点总表)
- [8.3 逐端点接口与全量参数表](#83-逐端点接口与全量参数表)
- [8.4 逐模型支持矩阵与明确不支持项](#84-逐模型支持矩阵与明确不支持项)
- [8.5 响应、延迟轮询与错误格式](#85-响应延迟轮询与错误格式)
- [8.6 官方文档链接](#86-官方文档链接)

---

## 8.1 厂商概览

- **平台品牌与文档入口**：官方开发者门户由原 `docs.x.ai` 迁移/重定向至 `https://docs.grok.com`（文档主体标注为 SpaceXSI / xAI），但生产 API 域名保持不变。
- **Base URL**：
  - **全局端点（图像 API 唯一入口）**：`https://api.x.ai/v1`（当前图像模型部署于 `us-east-1`、`us-west-2`）
  - **美国区域端点**：`https://us.api.x.ai/v1` — **注意**：官方明确标注该区域端点当前仅服务文本模型（`grok-4.7`、`grok-4.6`），**不提供图像生成与视频生成 API**（请求将返回 `404 Not Found`）。
- **鉴权方式**：标准 Bearer Token 请求头（官方 SDK 默认优先读取环境变量 `XAI_API_KEY`，TypeScript `@grok/sdk` 亦兼容回退读取 `GROK_API_KEY`）：
  ```http
  Authorization: Bearer $XAI_API_KEY
  Content-Type: application/json
  ```
- **协议与 SDK 兼容性（基于官方 SDK 与社区源码实测核对）**：
  - `POST /v1/images/generations` 支持 REST JSON、xAI 官方 SDK（TypeScript `@grok/sdk`、Python `xai_sdk`）、Vercel AI SDK（`@ai-sdk/xai`）及 OpenAI SDK（通过 `extra_body` 传入 `aspect_ratio`、`resolution`、`quality` 等非 OpenAI 标准字段）。
  - `POST /v1/images/edits` **强制要求 `Content-Type: application/json`**，官方警告 **不支持 OpenAI SDK 的 `images.edit()`**（因其内部发送 `multipart/form-data`，直接触发 `415 Unsupported Media Type`）。
  - **TypeScript `@grok/sdk`（`v0.2.15`）兼容注意**：底层走 REST JSON（默认单次响应体上限 **32 MiB**，高分辨率批量 `b64_json` 可在请求第二参数传 `{ maxResponseBodyBytes: 128 * 1024 * 1024 }` 放宽；写操作默认仅对 HTTP `429` 按 `Retry-After` 自动退避重试）。原生支持 `output.upload_urls`、`storage_options`，且 `images.edit` 的 `image` / `images` 除 `{ url }`、`{ file_id }` 外还支持直接传入本地 `Blob` / `File`（SDK 自动按魔数嗅探 JPEG/PNG/WebP 并内联为 Data URL）。**注意**：`@grok/sdk` 当前在类型与方法上显式剔除了 `deferred`（未提供 `images.get/wait`，延迟轮询须直接调 REST），且 `BatchRequest` 的 `image_generation` / `image_edit` 类型因直接复用漏列 `quality` 的 `openapi.json` Schema 而缺少 `quality` 字段声明。
  - **Python `xai_sdk`（gRPC，`v1.21.0`）兼容注意**：底层基于 gRPC（收发单消息默认上限均为 **20 MiB**，默认 RPC 超时 27 分钟），**已原生支持 `storage_options` 与 `image_file_id` / `image_file_ids`**（并在响应对象顶层暴露 `file_output`、`public_url`、`public_url_error`、`storage_error` 快捷属性），**不支持** `deferred` 与 `output.upload_urls`。**三大源码级避坑**：① 客户端本地字典与 `v6/image_pb2` 当前仍**拒绝** `aspect_ratio` 中的 `"21:9"`、`"5:2"`、`"auto"`，`resolution` 中的 `"1.5k"`，以及 `quality` 中的 `"auto"`（抛 `ValueError`）；② 多图编辑同时传入 `image_file_ids` 与 `image_urls` 时，SDK 内部固定**先追加全部 `image_file_ids` 再追加 `image_urls`**，Prompt 中 `<IMAGE_N>` 下标必须按此拼接顺序编写；③ `v1.21.0` 已知缺陷：服务端返回不含 `base64,` 前缀的裸 Base64 时读取 `response.image` 会因 `split("base64,", 1)` 抛 `ValueError`（Issue `#251` / PR `#253`，建议直接读取 `response.base64` 自行兼容解码），且 `AsyncClient` 在 `image_format="url"` 下 `await response.image` 下载图片未设超时（Issue `#250` / PR `#252`，同步版为 5 秒超时）。
  - **Vercel `@ai-sdk/xai`（`v5.0.62`）兼容注意**：官方旧版文档（`cost-tracking.md`、`tools/image-generation.md`）称其未暴露生图工具与计费字段**均已过时**——当前 `@ai-sdk/xai` **已完整支持** Responses API 服务端工具 `xai.tools.imageGeneration({ action })`，并通过 `providerMetadata.xai.costInUsdTicks`（及 `providerMetadata.xai.images[i].{url, fileOutput, storageError, revisedPrompt}`）透传计费与存储元数据，`providerOptions.xai` 亦已支持 `resolution`、`quality`、`responseFormat` 与 `storageOptions`（PR `#25646`，注：Batch 图像模式暂不支持后两项）。**实测避坑**：① 默认强制请求 `b64_json`，即使显式设 `responseFormat: "url"` 也会在客户端二次下载图像字节；② 内置模型目录硬编码 `maxImagesPerCall: 3`（低于 API 实际 `n <= 10`，传 `n > 3` 会被 AI SDK 自动拆成多次并发请求）；③ 仍未暴露 `deferred` 与 `output.upload_urls`。
- **计费与速率限制**：
  - 采用按张固定计费（与 prompt 长度无关）；编辑请求按「输入参考图费用 + 输出图费用」叠加计费。
  - 每次响应在 `usage.cost_in_usd_ticks` 中返回精确费用（换算：`1 USD = 10,000,000,000 ticks`，`1 USD cent = 100,000,000 ticks`）。
  - **Files API 持久化附加计费**：通过 `storage_options` 将输出图持久化至 Files API（或预上传编辑参考图）会产生独立的文件存储费（**\$0.025 / GiB / 天**）与下载流量费（**\$0.20 / GiB**，含私有下载与 `public_url` CDN 下载）。
  - **内容审核违规（Moderation）两阶段行为与扣费规则**：① **前置拦截**：Prompt 或输入图直接触发策略拦截时，图像接口同步返回 `400`；调用 `/v1/responses` 若在生成开始前即触发前置安全拦截，则收取 **\$0.05 / 次** 的固定违规处理费。② **生成后过滤（Post-generation moderation）**：请求返回 HTTP `200`，但被过滤图像项标记 `respect_moderation: false` 且不返回可用 URL / Base64（`@ai-sdk/xai` 会直接抛出内容策略违规异常，Python `xai_sdk` 访问 `.url` / `.base64` 抛 `ValueError`；注意官方 `openapi.json` 的 `GeneratedImage` 漏声明了该字段）；按官方计费规范，生成阶段触发使用准则违规的请求**仍按标准单价照常计费**（区别于参数或 `storage_options` 格式错误的同步免费拒单）。
  - **速率限制（单页文档内部矛盾预警：表格列出 `T0–T4` 阶梯，但提示框声明图像模型不随消费自动升级）**：官方 `rate-limits.md` 表格虽为 `grok-imagine-image-2.0` 与 `grok-imagine-image` 列出了 `T0–T4` 档位（无 TPM 限制）——**`T0 ($0)`：6 RPS**（默认起始档）、**`T1 ($50)`：12 RPS**、**`T2 ($250)`：25 RPS**、**`T3 ($1,000)`：50 RPS**、**`T4 ($5,000)`：100 RPS**；**但同页上方提示框明确注明消费额自动晋升仅适用于文本与语音模型，图像与视频提额需联系 `sales@x.ai`**。工程上应按默认固定 **`6 RPS`** 规划并发，如需提额须在 Grok Console 提交申请或联系销售。
  - **Batch API 支持**：2026 年 3 月起支持对 `/v1/images/generations` 与 `/v1/images/edits` 提交异步批处理，但**无 20% 折扣**（按标准单价计费）；批处理结果中的签名图片 URL 有效期为 **1 小时**，批次整体过期时间以批次对象的 **`expire_time`** 字段为准（注：官方指南正文曾误写为 `expires_at`）。
  - **Priority Processing**：仅支持 Chat Completions 与 Responses 文本接口，不支持图像、视频与 Batch API。
  - **水印（Watermarking）**：官方文档中的不可见水印功能（文本 SynthID Text / 语音 AudioSeal 及 `x-watermark` 响应头）仅适用于文本和语音 API，未覆盖图像端点。
- **零数据留存（Zero Data Retention, ZDR）模式约束**：
  - ZDR 为团队级开关（自助开启前**必须先在 Console 删空团队下全部存量 Files 与 Collections**，否则控制台会拦截开启操作），所有 HTTP 响应均携带 **`x-zero-data-retention: "true" | "false"`** 响应头标识状态。
  - **禁止 `imgen.x.ai` 临时托管**：ZDR 开启后，直接调用 `/v1/images/generations` 或 `/v1/images/edits` 时服务端不会在 xAI 暂存输出图——同步请求**必须**传 `response_format: "b64_json"` 或 `output.upload_urls`；**异步延迟请求（`deferred: true`）在 ZDR 下强制必须传入 `output.upload_urls`**。
  - **ZDR 下明确禁用的功能**：**Files API**（编辑输入 `file_id` 与生成/编辑输出 `storage_options`）、**Batch API（`/v1/batches`）**、有状态 `previous_response_id` 以及 **Responses API 内置 `image_generation` 工具**（Agentic Image Generation）在 ZDR 模式下均不可用。

---

## 8.2 模型与端点总表

### 8.2.1 图像生成与编辑模型全生命周期清单（截至 2026 年 12 月）

| 模型 ID | 别名 / 路由目标 | 当前状态 | 能力范围 | 默认定价（USD） | 关键特性与说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`grok-imagine-image-2.0`** | —（gRPC 走 low 档时回报 `grok-imagine-image-2.0-low`） | **在役（旗舰主力）** | 文生图 + 单图/多图编辑（最多 **5 张**参考图） | 1K: `low` \$0.04 / `medium` \$0.06<br>1.5K: `low` \$0.05 / `medium` \$0.07<br>2K: `low` \$0.06 / `medium` \$0.08<br>编辑输入图: \$0.01/张 | 2026 年 8 月更新为当前旗舰；**唯一支持 `quality` 参数**；支持 15 种明确比例 + `"auto"`（共 16 个枚举值，含新增 `21:9`、`5:2`）；支持 `1k`/`1.5k`/`2k`；支持 Batch API |
| **`grok-imagine-image`** | `grok-imagine-image-2026-03-02` | **在役（经济版 1.0）** | 文生图 + 图像编辑 | \$0.02 / 输出图<br>（编辑输入图 \$0.002/张） | 1.0 世代经济型模型，不受 2026 年 11 月 2 日退役计划影响；**不支持 `quality` 参数**；支持 Batch API |
| **`grok-imagine-image-quality`** | 含 `-20260403` / `-latest`；自动重定向至 `grok-imagine-image-2.0` (`quality: "low"`) | **已退役（2026-11-02）** | 同 `grok-imagine-image-2.0` (`low`) | 按 2.0 `low` 计费（1K \$0.04 / 1.5K \$0.05 / 2K \$0.06 + 输入 \$0.01/张） | 2026-09-02 发布 60 天退役公告，2026-11-02 起静默路由不报错，价格比原价低 \$0.01/张 |
| **`grok-imagine-image-pro`** | 2026-05-15 重定向至 `grok-imagine-image-quality` → 2026-11-02 级联重定向至 `grok-imagine-image-2.0` (`low`) | **已退役（2026-05-15）** | 同 `grok-imagine-image-2.0` (`low`) | 按 2.0 `low` 计费 | 2026 年 5 月 15 日 12:00 PM PT 退役，旧调用仍可解析不会中断，但建议显式迁移至 `grok-imagine-image-2.0` |
| **`grok-2-image-1212`** | `grok-2-image` | **已弃用 / 下线** | 仅文生图（不支持编辑） | 历史价 \$0.07 / 图 | 2024 年 12 月发布、2025 年 3 月开放 API 的初代图像模型；2026 年初已从在役模型目录移除，全面由 `grok-imagine-image*` 替代 |

> **2026 年更新核实结论**：截至 2026 年 12 月，xAI 最新图像模型为 **`grok-imagine-image-2.0`**（无 3.0 版本）。此外同系列视频模型已演进至 `grok-imagine-video-1.5` / `grok-imagine-video-1.5-lite`（本文聚焦生图 API）。

### 8.2.2 完整图像相关端点清单

| 端点 | HTTP 方法 | Content-Type | 用途与说明 |
| :--- | :--- | :--- | :--- |
| `/v1/images/generations` | `POST` | `application/json` | 文本生成图像（支持同步直出、`deferred: true` 异步提交、Files API 持久化、预签名 PUT 直传） |
| `/v1/images/edits` | `POST` | `application/json` | 单图编辑（`image`）与多图参考编辑（`images`，最多 5 张）；**不支持 `multipart/form-data`** |
| `/v1/images/{request_id}` | `GET` | — | 查询 `deferred: true` 延迟生图/编辑任务的异步结果（保留 24 小时） |
| `/v1/responses` | `POST` | `application/json` | **Responses API 服务端工具**：在 `tools` 中启用 `{"type": "image_generation"}`，由 Grok 对话模型（如 `grok-4.7`）自主编排生成/多轮编辑（底层调用 `grok-imagine-image-2.0`） |
| `/v1/batches` | `POST` / `GET` | `application/json` | 创建异步批次（空批次供后续追加，或传 `input_file_id` 提交 JSONL 封口批次）及列出批次 |
| `/v1/batches/{batch_id}/requests` | `POST` / `GET` | `application/json` | 向未封口批次分批追加强类型 `image_generation` / `image_edit` 请求，或查询批次内请求状态元数据 |
| `/v1/batches/{batch_id}` / `/v1/batches/{batch_id}/results` / `/v1/batches/{batch_id}:cancel` | `GET` / `POST` | — | 查询单个批次进度、分页拉取批处理生成结果（`results[].batch_result.response.image_generation.data[]`）或取消批次 |
| `/v1/files` | `POST` | `multipart/form-data` | 上传文件供编辑输入 `file_id` 或 Batch JSONL 使用：单次直传上限 **50 MB**（更大文件如 ≤200 MB 的 Batch JSONL 需改走分片上传 `/v1/files:initialize` + `/v1/files:uploadChunks`；图像编辑单图上限仍为 **25 MiB**）。**字段顺序强约束**：若传入可选 `expires_after`（支持纯整数秒或 OpenAI SDK 的 `expires_after[anchor]=created_at` + `expires_after[seconds]=N` 展开字段），**`expires_after` 必须在 `multipart/form-data` 请求体中排在 `file` 字段之前**，否则流式上传处理器无法回退读取并直接返回 `400` 拒单 |
| `/v1/files/{file_id}/content` / `/v1/files/{file_id}` | `GET` / `DELETE` | — | 下载已上传或 `storage_options` 持久化图像的私有二进制内容，或删除指定存储文件（删除文件会自动吊销其关联的 `public_url`） |
| `/v1/files/{file_id}/public-url` / `/v1/files/{file_id}/public-url/revoke` | `POST` | `application/json` | 为已存在于 Files API 中的图像文件创建/续期 `files-cdn.x.ai` 公开链接（要求文件 **≤ 50 MiB**，合格图像 MIME 类型为 `image/png`、`image/jpeg`、`image/gif`、`image/webp`，Files API 全局另支持 `video/mp4`、`video/webm`、`application/pdf`），或主动吊销公开链接（吊销后 CDN 边缘缓存副本可能仍短暂可达） |
| `/v1/image-generation-models` | `GET` | — | 列出当前 API Key 可用的全部生图模型完整元数据（含 `aliases`、`max_prompt_length`、`image_price`、`pricing[]` 分级定价矩阵）。**官方文档双重防坑**：① Schema 文字将 `image_price` 单位误写为“USD cents”，**实测服务端返回的 `image_price` 与 `pricing[].price_per_image` 统一均为 USD ticks（`10^-10` USD，如 `200000000` = \$0.02）**；② 官方 Reference 与 `openapi.json` 的 `200` 响应示例残留了废弃的 `prompt_text_token_price` / `generated_image_token_price` 字段且漏掉了必填的 `image_price` 与模态字段，解析器请以实际 Schema 为准 |
| `/v1/image-generation-models/{model_id}` | `GET` | — | 查询指定生图模型的完整元数据与价格矩阵 |
| `/v1/models` / `/v1/models/{model_id}` | `GET` | — | 通用模型列表与详情查询（亦包含图像模型条目及 `pricing[]` 字段） |

---

## 8.3 逐端点接口与全量参数表

### 8.3.1 文生图：`POST https://api.x.ai/v1/images/generations`

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 详细说明与限制 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `model` | `string` | 否（生产强烈建议显式必填） | 服务端默认模型（可能随版本演进漂移） | `"grok-imagine-image-2.0"`, `"grok-imagine-image"`, `"grok-imagine-image-2026-03-02"`（已退役别名仍自动重定向） | 指定生图模型 ID；省略时由服务端按默认图像模型路由，生产务必显式指定以锁定计费与行为 |
| `prompt` | `string` | **是** | — | 非空文本字符串（模型元数据含 `max_prompt_length` 限制） | 图像生成提示词。*注：官方 `openapi.json` 的 `GenerateImageRequest` 漏声明了 `"required": ["prompt"]`（仅 `EditImageRequest` 声明了必填），使用 OpenAPI 自动生成客户端时需注意非空校验* |
| `n` | `integer \| null` | 否 | `1` | `1` – `10` | 单次请求生成的变体张数；不同 prompt 并发建议走异步客户端并行（*注：官方参考页未传 `n` 的响应示例误展示了 2 个 `data` 项，真实默认严格为 `1`*） |
| `aspect_ratio` | `string \| null` | 否 | `"auto"` | **完整 16 项枚举**：<br>`"1:1"`, `"3:4"`, `"4:3"`, `"9:16"`, `"16:9"`, `"2:3"`, `"3:2"`, `"9:19.5"`, `"19.5:9"`, `"9:20"`, `"20:9"`, `"1:2"`, `"2:1"`, `"21:9"`, `"5:2"`, `"auto"` | 控制画面比例。`auto` 由模型按 prompt 自动选择；`19.5:9`/`9:19.5` 对应 iPhone 屏幕，`20:9`/`9:20` 对应 Android 屏幕，`21:9`（电影宽屏）与 `5:2`（超宽横幅）为 2026 年 8 月新增。*注：Python gRPC `xai_sdk`（`v1.21.0`）客户端校验器当前尚未放行 `"21:9"`、`"5:2"` 与 `"auto"`，使用这三项请走 REST、`@grok/sdk` 或 `@ai-sdk/xai`* |
| `resolution` | `string \| null` | 否 | `"1k"` | `"1k"`, `"1.5k"`, `"2k"` | 输出分辨率档位。`docs.grok.com/openapi.json`（`ImageResolution`）、REST API Reference 与 `pricing[]` 均明确枚举 `"1k" \| "2k" \| "1.5k"`；指南页（`images/generation`）目前仅列举了 `1k`（默认）与 `2k`。*注：Python gRPC `xai_sdk`（`v1.21.0`）客户端校验器与 `v6/image_pb2` 当前仅放行 `"1k"` 与 `"2k"`，传 `"1.5k"` 会抛 `ValueError`* |
| `quality` | `string \| null` | 否 | `"auto"` | `"low"`, `"medium"`, `"auto"` | **仅 `grok-imagine-image-2.0` 支持**。2026 年 8 月起默认值由 `medium` 改为 `auto`：当前 `auto` 在文生图时自动选用 `low`、在图像编辑时自动选用 `medium`，并按实际服务档位计费。注：1) `/v1/image-generation-models` 价格矩阵 schema 预留了 `"high"` 枚举，但当前生成接口仅开放 `low`/`medium`/`auto`（传 `"high"` 会被拒单）；2) 官方 `openapi.json` 与 `inference/images` 请求体 Schema 漏列了 `quality`（但在同页 `output.upload_urls` 描述中又引用了 `quality`，`@grok/sdk` 已在 TS 类型中手动补回），且 `inference/models` 残留“默认 `medium`”旧文案；3) Python gRPC `xai_sdk`（`v1.21.0`）客户端校验器当前会拒绝显式传入 `"auto"` |
| `response_format` | `string \| null` | 否 | `"url"` | `"url"`, `"b64_json"` | `url` 返回临时托管链接（需尽快下载；**ZDR 模式下不可用纯 `url` 托管，须改用 `b64_json` 或配合 `output.upload_urls`**）；`b64_json` 返回裸 Base64 字符串（**不含** `data:image/...;base64,` 前缀）。高分辨率批量请求（如 `n=10, 2k, b64_json`）可能超过客户端默认消息体上限（Python gRPC `xai_sdk` 默认 **20 MiB**，TypeScript `@grok/sdk` 默认 **32 MiB** 可通过 `maxResponseBodyBytes` 调大） |
| `deferred` | `boolean \| null` | 否 | `false` | `true`, `false` | **仅原生 REST 支持**（Python gRPC `xai_sdk` 与 TypeScript `@grok/sdk@0.2.15` 均未暴露）。设为 `true` 时立即返回 `{"request_id": "..."}` 并在后台生成，通过 `GET /v1/images/{request_id}` 轮询。**延迟模式仅支持 `response_format: "url"`**（**ZDR 模式下开启 `deferred: true` 强制必须同时传入 `output.upload_urls`**），结果保留 24 小时 |
| `output` | `object` | 否 | — | `{ "upload_urls": string[] }` | **REST 与 TypeScript `@grok/sdk` 支持**（Python gRPC `xai_sdk` 与 `@ai-sdk/xai` 未暴露）。直传自定义对象存储（亦用于 ZDR 零数据留存模式，**ZDR + `deferred: true` 时必填**）。`upload_urls`（必填数组）为预签名 HTTP `PUT` URL 列表，**数组长度必须严格等于 `n`**（默认 1）。服务端跳过 `imgen.x.ai` 临时托管，直接将第 `i` 张生成图二进制通过 HTTP `PUT` 推送至 `upload_urls[i]` 并附带与 `mime_type` 一致的 `Content-Type`（默认 `image/jpeg`，视质量档位可能为 `image/png`；Azure Blob SAS URL 自动附加 `x-ms-blob-type: BlockBlob`），**同时在同步/延迟完成响应中将 `data[i].url` 设为该匹配的 `upload_urls[i]` 字符串**（而非 `null`/空），并正常返回 `data[i].mime_type` 与 `usage`。仅适用于默认 `response_format: "url"` |
| `storage_options` | `object` | 否 | — | 见下方子字段 | **REST、`@grok/sdk`、Python `xai_sdk` 与 `@ai-sdk/xai` 均支持**。将生成结果同步持久化至 xAI Files API（无论 `response_format` 为 `url` 或 `b64_json` 均生效；参数校验为同步执行，配置非法会直接拒单不扣费；**ZDR 模式下不可用**；持久化文件另计存储与下载流量费） |
| `storage_options.filename` | `string` | 使用 `storage_options` 时**必填** | — | 文件名（如 `"garden.jpg"`） | 存储文件名；生成的公开链接路径后缀将继承此文件扩展名（但实际 MIME 类型仍由生成结果决定） |
| `storage_options.expires_after` | `integer \| null` | 否 | `null`（永久） | `3600`（1 小时）– `2592000`（30 天） | Files API 存储文件的自动过期秒数（Python `xai_sdk` 亦接受 `datetime.timedelta`）；省略或传 `null` 则文件永久保存 |
| `storage_options.public_url` | `boolean \| object` | 否 | `false` | `true`, `false`, 或 `{ "expires_after": integer }` | 为持久化文件创建无需鉴权的公开 CDN 链接（`https://files-cdn.x.ai/...`），**要求文件体积 ≤ 50 MiB 且图像 MIME 类型为 `image/png`、`image/jpeg`、`image/gif` 或 `image/webp`**。传 `true` 时继承文件有效期；传对象时 `expires_after` 范围为 `3600`–`2592000`（1 小时–30 天），**仅当同时显式设置了非空的 `storage_options.expires_after` 时要求 `public_url.expires_after ≤ storage_options.expires_after`**（当 `storage_options.expires_after` 省略/为 `null` 即文件永久保存时，仍可独立设置限时过期的 `public_url`）。单团队上限 1,000 个活跃公开 URL |
| `user` | `string \| null` | 否 | `null` | 任意非空字符串 | 调用方终端用户唯一标识符，用于滥用监测与归因。*注：2026 年 9 月新增的 `safety_identifier` 目前仅在 Chat Completions、Responses、Deferred Chat 与 Batch 接口开放，直接调用 `/v1/images/*` 仍使用 `user`* |

### 8.3.2 图像编辑（单图 & 多图）：`POST https://api.x.ai/v1/images/edits`

> **关键协议差异**：与 OpenAI 的 `multipart/form-data` 不同，xAI 的 `/v1/images/edits` **只接受 `application/json`**！

除**完全继承** `/v1/images/generations` 的全部参数（`model`, `prompt`, `n`, `aspect_ratio`, `resolution`, `quality`, `response_format`, `deferred`, `output`, `storage_options`, `user`）外，新增以下输入图像字段（注：**单图 `image` 与多图 `images` 两种编辑模式**在未传 `aspect_ratio` 时均默认跟随**首张/输入原图比例**而非 `auto`，且 `grok-imagine-image-2.0` 在编辑模式下 `quality: "auto"` 默认采用 **`medium`** 档位）：

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法结构 | 详细说明与限制 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `image` | `object` | 与 `images` 二选一 | — | `{ "url": string, "type"?: "image_url" }` 或 `{ "file_id": string }` | **单图编辑**输入对象，与 `images` **互斥**；对象内 `url` 与 `file_id` **互斥**。省略 `aspect_ratio` 时默认保持该输入原图比例，运行时亦支持显式传入 `aspect_ratio` 覆写（*注：官方 `openapi.json` 的 `EditImageRequest.aspect_ratio` 描述写有“单图 `image` 请求请勿设置 `aspect_ratio`”的警告；若需覆盖单图比例且希望避免严格 OpenAPI 校验器告警，可改传单元素数组 `images: [image]`*） |
| `image.url` | `string` | `file_id` 未填时必填 | — | 公网 `https://` 图片 URL，或 Base64 Data URI（`data:image/jpeg;base64,...` / `png` / `webp`） | 支持格式：**JPEG、PNG、WebP**（非上述 MIME 类型的 Data URI 会被拒单；URL 需公网可达且在 5 秒内下载完成；单图最大 25 MiB，宽高均 ≥ 8px 且总像素 ≥ 512px）。为兼容性，键名也接受 `image_url` |
| `image.type` | `string` | 否（官方示例常显式传入） | `"image_url"` | `"image_url"` | 官方 cURL/JS/Python 示例与 `@ai-sdk/xai` 中常与 `url` 同传的兼容类型标记（`openapi.json` 的 `ImageUrl` Schema 未声明该属性，但服务端对传或省略均完全兼容） |
| `image.file_id` | `string \| null` | `url` 未填时必填 | `null` | xAI Files API 返回的 `file_...` ID | 服务端直接从私有 Files 存储拉取（`POST /v1/files` 单次 `multipart/form-data` 上传上限为 **50 MB**，更大文件如 ≤200 MB 的 Batch JSONL 走 `/v1/files:initialize` + `/v1/files:uploadChunks` 分片上传，**但图像编辑单张输入图体积上限仍为 25 MiB**；注意上传 `/v1/files` 时若带 `expires_after`，**`expires_after` 必须在 `multipart/form-data` 中位于 `file` 字段之前**，否则返回 `400`。可规避 `image.url` 的 5 秒公网拉取超时与重复上传大体积 Base64 的开销；**ZDR 模式下不可用**），文件必须已完整上传且为 JPEG/PNG/WebP |
| `images` | `array<object>` | 与 `image` 二选一 | — | 长度 `1` – `5` 的对象数组，每项结构同 `image`（`{ "url": ... }` 或 `{ "file_id": ... }`） | **多图参考编辑**（2026 年 8 月起上限由 3 张提升至 **5 张**），与 `image` **互斥**。同一数组中可自由混用 `url`（公网/Data URI）与 `file_id`（*注：Python `xai_sdk` 同时传 `image_file_ids` 与 `image_urls` 时会固定把全部 `file_id` 排在全部 `url` 之前*）。<br>- **提示词引用语法**：在 `prompt` 中按 0 起始顺序使用 **`<IMAGE_0>`、`<IMAGE_1>`、`<IMAGE_2>`、`<IMAGE_3>`、`<IMAGE_4>`** 指代各图。<br>- **默认比例**：当未指定 `aspect_ratio` 时，默认跟随**首张输入图（`<IMAGE_0>`）**的比例（而非 `auto`）；显式传入 `aspect_ratio` 可覆盖。<br>- **默认质量**：当 `model="grok-imagine-image-2.0"` 且未传 `quality`（即 `auto`）时，编辑接口当前默认采用 **`medium`** 档位 |

#### 单图编辑 JSON 请求示例
```json
{
  "model": "grok-imagine-image-2.0",
  "prompt": "Render this as a pencil sketch with detailed shading",
  "image": {
    "url": "https://docs.x.ai/assets/api-examples/images/style-realistic.png",
    "type": "image_url"
  },
  "aspect_ratio": "19.5:9",
  "resolution": "2k",
  "quality": "medium",
  "response_format": "url"
}
```

#### 多图参考编辑 JSON 请求示例（混用 URL 与 Files API `file_id`）
```json
{
  "model": "grok-imagine-image-2.0",
  "prompt": "Place the cat from <IMAGE_0> on the sofa from <IMAGE_1>",
  "images": [
    { "url": "https://example.com/cat.png" },
    { "file_id": "file_7de029f4-eb66-42ee-87f8-b2a9d9e7466a" }
  ],
  "aspect_ratio": "16:9",
  "resolution": "1k"
}
```

### 8.3.3 Responses API 内置图像生成工具：`POST https://api.x.ai/v1/responses`

xAI **支持**在 Responses API（以及 `@grok/sdk` 的 `imageGeneration()`、Python `xai_sdk` 的 gRPC `chat.create(tools=[image_generation()])` 和 Vercel `@ai-sdk/xai` 的 `xai.tools.imageGeneration()`）中通过服务端内置工具 `image_generation` 生成与多轮编辑图像（底层固定调用最新 `grok-imagine-image-2.0`，按 Image API 标准费率计费 + 对话 Token 费用；**注：ZDR 零数据留存模式下不可用**）。

- **请求 `tools` 配置**：
  ```json
  {
    "model": "grok-4.7",
    "input": "Generate an image of a corgi surfing a big wave in a 9:16 vertical aspect ratio",
    "tools": [
      {
        "type": "image_generation",
        "action": "auto"
      }
    ]
  }
  ```
- **工具参数表**：

| 参数名 | 类型 | 必填 | 默认值 | 可选值 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `type` | `string` | **是** | — | `"image_generation"` | 启用服务端生图/编辑工具 |
| `action` | `string` | 否 | `"auto"` | `"auto"`, `"generate"`, `"edit"` | `auto` 允许生成与编辑；`generate` 仅允许文生图；`edit` 仅允许编辑对话中已有图像（用户附带或前序轮次生成） |

- **重要限制与行为**：
  - 该工具**不接受 `size`、`format`、`aspect_ratio` 或 `resolution` 等参数**；由对话模型自行决定比例，若需控制比例只能在自然语言 `input` 中说明（如 `"in a 9:16 vertical aspect ratio"`）。
  - **输出格式**：响应 `output[]` 中出现 `type: "image_generation_call"` 对象：
    ```json
    {
      "type": "image_generation_call",
      "id": "ig_d817cfd0-4f39-9cb3-bda2-44e538841ef2_call-a1b4dd05",
      "status": "completed",
      "prompt": "A corgi surfing a big wave, Japanese woodblock print style",
      "result": "/9j/4AAQSkZJRgABAQAAAQABAAD..."
    }
    ```
    - `id` 前缀：文生图为 `ig_`，图像编辑为 `ie_`。
    - `status`：完整枚举为 **`"in_progress" | "generating" | "completed" | "failed"`**。
    - `prompt`：对话模型实际编写并下发给图像模型的提示词。
    - `result`：`status` 为 `"completed"` 时返回裸 Base64 图像字节（无 data-URL 前缀）；**处于进行中（`"in_progress"` / `"generating"`）或生成失败（`"failed"`）时为 `null`**。
  - **多轮编辑**：传入 `previous_response_id` 或将前序 `output`（包含 `image_generation_call` 项）原样放回 `input`，即可对之前生成的图像持续迭代修改。
  - **流式事件（`stream: true`）**：依次发送 `response.image_generation_call.in_progress` → `response.image_generation_call.generating` → `response.image_generation_call.completed`（失败时对应 `failed` 状态，`result: null`），最后在 `response.output_item.done`（`item.type === "image_generation_call"`）携带最终项（**不支持** partial image 渐进预览图）。
  - **调用计数**：`usage.server_side_tool_usage_details.image_generation_calls`。

### 8.3.4 Batch API 异步批量生图与编辑：`/v1/batches`

Batch API 支持在后台批量执行图像生成与编辑（通常 24 小时内完成，按标准单价计费**无 20% 折扣**，**ZDR 模式下不可用**），提供以下两种提交模式：

1. **模式 A：编程式分批追加请求（`POST /v1/batches/{batch_id}/requests`）**
   - 先调用 `POST /v1/batches`（请求体 `{"name": "product_renders"}`）创建未封口批次并获取 `batch_id`；
   - 再调用 `POST /v1/batches/{batch_id}/requests` 追加请求（单次调用请求体上限 **25 MB**，限流 **1,000 次追加 / 30 秒**）。注意此模式下 `batch_requests[].batch_request` 使用**强类型专属字段 `image_generation` 与 `image_edit`**（而非 URL 路径）：
     ```json
     {
       "batch_requests": [
         {
           "batch_request_id": "gen_001",
           "batch_request": {
             "image_generation": {
               "model": "grok-imagine-image-2.0",
               "prompt": "Minimalist espresso cup on a travertine plinth, soft morning light",
               "aspect_ratio": "16:9",
               "resolution": "2k",
               "quality": "medium"
             }
           }
         },
         {
           "batch_request_id": "edit_001",
           "batch_request": {
             "image_edit": {
               "model": "grok-imagine-image-2.0",
               "prompt": "Swap the background to a warm walnut studio table",
               "image": { "url": "https://example.com/cup.png" }
             }
           }
         }
       ]
     }
     ```
2. **模式 B：JSONL 文件一次性封口提交（`input_file_id`）**
   - 先上传 JSONL 批次文件（单文件最大 **200 MB**、最多 **50,000 行**：≤50 MB 可直接单次 `POST /v1/files` 上传，>50 MB 须通过 `/v1/files:initialize` + `/v1/files:uploadChunks` 分片上传；若附带 `expires_after` 须在 multipart 中置于 `file` 之前），每行结构为：
     ```json
     {"custom_id": "img_001", "method": "POST", "url": "/v1/images/generations", "body": {"model": "grok-imagine-image-2.0", "prompt": "...", "resolution": "1k"}}
     ```
     （编辑请求将 `"url"` 设为 `"/v1/images/edits"` 并在 `"body"` 中传 `image` / `images`）。
   - 再调用 `POST /v1/batches`（请求体 `{"name": "jsonl_image_batch", "input_file_id": "file_..."}`），该批次创建后即自动封口不可再追加请求。
3. **轮询、分页取结果与取消**：
   - 进度查询：`GET /v1/batches/{batch_id}`（以及 `GET /v1/batches/{batch_id}/requests`）。注意 `state` 含 `num_requests`、`num_pending`、`num_success`、`num_error`、`num_cancelled` 五项计数器，判定完成应检查 `num_pending === 0`（若批次曾被取消，已完成总数为 `num_success + num_error + num_cancelled`）。
   - 结果拉取：`GET /v1/batches/{batch_id}/results?limit=100&pagination_token=...`——REST 与 gRPC 分页参数均为 **`limit`**（范围 `1`–`1000`，默认 `100`），REST JSON 响应顶层结构为 **`{"results": [...], "pagination_token": "..."}`**（`@grok/sdk` 的 `client.batches.results()` 同时支持 `for await` 自动翻页与单次 `await` 解构 `{ results }`；`.succeeded` / `.failed` 仅为 Python gRPC `xai_sdk` 封装属性）。**非对称输出联合体注意**：请求侧支持 6 种载荷键（`responses`、`chat_get_completion`、`image_generation`、`image_edit`、`video_generation`、`video_extension`），但响应侧 `batch_result.response` 仅有 3 种输出键（`chat_get_completion`、`image_generation`、`video_generation`）——**无论提交的是 `image_generation` 还是 `image_edit`**，成功项均统一归入 **`results[].batch_result.response.image_generation.data[]`**（同理 `responses` 请求的结果统一归入 `chat_get_completion`）；失败项在 REST JSON 中位于 **`results[].batch_result.error`**（注意官方 `batch-api.md` 的原生 `fetch` 示例误写成了不存在的顶层 `result.error_message`，后者仅为 Python `xai_sdk` 属性）。结果中的签名图片 URL 有效期为 **1 小时**；批次过期时间请读取批次对象的 **`expire_time`** 字段（官方指南正文曾误写为 `expires_at`）。
   - 取消批次：`POST /v1/batches/{batch_id}:cancel`。

---

## 8.4 逐模型支持矩阵与明确不支持项

| 参数 / 能力 | `grok-imagine-image-2.0`（旗舰） | `grok-imagine-image`（1.0） | `grok-imagine-image-pro` / `-quality`（已退役，重定向至 2.0 `low`） | `grok-2-image-1212` / `grok-2-image`（已弃用） |
| :--- | :---: | :---: | :---: | :---: |
| `/v1/images/generations` | 支持 | 支持 | 支持（重定向至 2.0 `low`） | 历史支持（已下线） |
| `/v1/images/edits` | 支持（单图 & 多图） | 支持 | 支持（重定向至 2.0 `low`） | 不支持 |
| 多图编辑最大数量（`images`） | **5 张** | 支持（端点上限 5 张；旧版指南曾以 3 张为主，多图复杂融合建议用 2.0） | **5 张**（由 2.0 服务） | 不支持 |
| `n`（1–10） | 支持 | 支持 | 支持 | 支持（1–10） |
| `aspect_ratio`（15 种明确比例 + `auto`，共 16 项） | 支持全部 16 项 | 支持常用比例（`21:9` / `5:2` 为 2026-08 针对 2.0 新增重点特性，1.0 边界以实时目录/实测为准） | 支持全部 16 项（由 2.0 服务） | 不支持 |
| `resolution`（`1k`, `1.5k`, `2k`） | 支持（按档位分级计费） | 支持 `1k` / `2k`（统一 \$0.02/图；`1.5k` 主要针对 2.0 分级档位，1.0 未单独定价） | 支持（由 2.0 服务，按 2.0 `low` 计费） | 不支持 |
| `quality`（`low`, `medium`, `auto`） | **支持**（唯一支持模型） | **不支持**（调用 1.0 请勿传入） | 重定向至 2.0 后默认按 `low` 服务与计费（建议迁移至 2.0 显式指定） | **不支持** |
| `response_format`（`url`, `b64_json`） | 支持 | 支持 | 支持 | 支持 |
| `deferred: true` + `GET /v1/images/{id}` | 支持 | 支持 | 支持 | 不适用 |
| `output.upload_urls` / `storage_options` | 支持 | 支持 | 支持 | 不适用 |
| `size`（如 `"1024x1024"`） | **明确不支持**（报 400） | **明确不支持**（报 400） | **明确不支持**（报 400） | **明确不支持**（报 400） |
| `style`（如 `"vivid"`/`"natural"`） | **明确不支持**（报 400） | **明确不支持**（报 400） | **明确不支持**（报 400） | **明确不支持**（报 400） |
| `background`（透明背景，如 `"transparent"`） / `mask` / `seed` | **不支持**（`openapi.json` 虽残留未引用的孤儿 Schema `ImageBackground`，但生成与编辑端点均未开放透明底、局部遮罩或固定随机种子参数） | **不支持** | **不支持** | **不支持** |
| `multipart/form-data` 编辑请求 | **明确不支持**（报 415） | **明确不支持**（报 415） | **明确不支持**（报 415） | 不支持 |

> **社区网关与聚合项目实测排坑提醒**：
> 1. **OpenAI SDK / Open WebUI 直连**：务必**禁止客户端自动注入 `size`、`style` 参数**，否则直接触发 `400 Bad Request`（`Argument not supported: size`）；调用 `/v1/images/edits` 必须走原始 JSON HTTP 请求、`@grok/sdk`、`xai_sdk` 或 `@ai-sdk/xai`，切勿调用发送 `multipart/form-data` 的 OpenAI SDK `client.images.edit()`。
> 2. **NewAPI（`QuantumNous/new-api`）渠道透传陷阱**：NewAPI 的 `relay/channel/xai` 在 `ConvertImageRequest` 中将生图请求硬编码裁剪为仅保留 **`model`、`prompt`、`n`、`response_format` 四个字段**——虽然顺带过滤了会导致报错的 `size` / `style`，但**也会将 `aspect_ratio`、`resolution`、`quality`、`storage_options`、`output`、`deferred`、`user` 全部静默丢弃**（且预置模型表尚未内置 `grok-imagine-image-2.0`，需手动录入模型 ID）。若需完整比例、2K 分辨率与质量档位控制，请绕过该裁剪逻辑直连 xAI 或使用透传适配器。
> 3. **LiteLLM（`BerriAI/litellm`）路由与探活扣费陷阱**：旧版 LiteLLM 未将 `xai/grok-imagine-image*` 标记为 `image_generation` 模式会导致 `/v1/images/*` 报 `no healthy deployments` 或误转发至 `/v1/chat/completions`（Issue `#26184` / PR `#38560`）；`/v1/images/edits` 传 URL / Data URI 需确认包含 Imagine 专用路由补丁（PR `#40238`）；同时**严禁对生图模型开启 LiteLLM 后台定时主动探活（background health checks）**，否则探活请求会触发真实商业生图扣费（Issue `#49089`）。

---

## 8.5 响应、延迟轮询与错误格式

### 8.5.1 同步响应体（`POST /v1/images/generations` & `POST /v1/images/edits`，`deferred=false`）

```json
{
  "data": [
    {
      "url": "https://imgen.x.ai/xai-imgen/xai-tmp-imgen-abc123.jpg",
      "b64_json": null,
      "mime_type": "image/jpeg",
      "file_output": {
        "file_id": "file_7de029f4-eb66-42ee-87f8-b2a9d9e7466a",
        "filename": "garden.jpg",
        "expires_at": 1797241200,
        "public_url": "https://files-cdn.x.ai/ZsqeMtdcSYWPPHTQdxXDKQ/file_7de029f4-eb66-42ee-87f8-b2a9d9e7466a.jpg",
        "public_url_expires_at": 1797241200,
        "public_url_error": null
      },
      "storage_error": null
    }
  ],
  "usage": {
    "cost_in_usd_ticks": 400000000,
    "input_tokens": 18,
    "input_tokens_details": {
      "cached_tokens": 0,
      "image_tokens": 0,
      "text_tokens": 18
    },
    "output_tokens": 256,
    "output_tokens_details": {
      "image_tokens": 256,
      "reasoning_tokens": 0,
      "text_tokens": 0
    },
    "total_tokens": 274
  }
}
```

- **字段说明**：
  - `data[].url`：**仅当 `response_format` 为 `"url"`（或省略）且图像通过内容审核时返回**（注意官方 `imagine/files/outputs` 文档称“无论是否配置 `storage_options` 始终返回 `data[i].url`”仅在默认 `response_format: "url"` 前提下成立；若请求 `response_format: "b64_json"`，则返回 `b64_json` 而非 `url`）。未使用 `output.upload_urls` 时，**始终为短期有效的 `imgen.x.ai` 临时链接，需立即下载**（即使配置了 `storage_options`，`data[].url` 本身也**不会**变成持久链接——持久化访问请改用 `data[].file_output.file_id` 或 `data[].file_output.public_url`）；若传入 `output.upload_urls` 直传调用方对象存储，服务端跳过 `imgen.x.ai` 托管并将第 `i` 张图像二进制通过 HTTP `PUT` 上传至 `upload_urls[i]`，**此时响应中 `data[i].url` 直接设为对应的 `upload_urls[i]` 字符串**（而非 `null` 或空字符串）。
  - `data[].b64_json`：当 `response_format` 为 `"b64_json"` 时返回，为**不含 data-URI 前缀**的纯 Base64 字符串。
  - `data[].mime_type`：生成图像的 MIME 类型（如 `"image/jpeg"`、`"image/png"`、`"image/webp"`）。
  - `data[].file_output` / `data[].storage_error`：仅当请求包含 `storage_options` 时出现。私有存储成功后可通过 `GET /v1/files/{file_id}/content` 下载或 `DELETE /v1/files/{file_id}` 删除；若公开链接生成失败（如达到单团队 1,000 个活跃公开 URL 上限，或超出 `public_url` 的 **50 MiB** 大小上限及 `image/png`、`image/jpeg`、`image/gif`、`image/webp` 图像 MIME 类型白名单），请求不会整体失败，仅返回 `file_output.public_url_error`；后续可通过 `POST /v1/files/{file_id}/public-url` 幂等创建/续期公开链接，或通过 `POST /v1/files/{file_id}/public-url/revoke` 主动吊销公开链接（与 `data[].url` 临时链接生命周期互不影响，但底层存储文件一旦删除或到期会自动吊销 `public_url`）。
  - `data[].respect_moderation`（未写入 `openapi.json` 的运行态字段）：当生成后审核拦截发生时返回 `false`（此时 `url` / `b64_json` 不可用，`@ai-sdk/xai` 与 Python `xai_sdk` 均据此判定内容策略拦截）；Python `xai_sdk` 的 gRPC 响应对象另额外暴露实际解析后的 `model` 字段（如重定向或 low 档时回报 `grok-imagine-image-2.0-low`）。
  - **关于 `revised_prompt` 的核实**：早期初代模型 `grok-2-image-1212` 在 `data[]` 中曾返回 `revised_prompt`（Python `xai_sdk` 中的 `response.prompt` 亦已标记 `DeprecationWarning` 并固定返回空字符串 `""`）；在当前（2026 年）官方 REST API Reference（`images.md`）中，`data[]` 响应契约已**不再填充 `revised_prompt` 字段**（但系统内部仍运行 prompt-rewriting upsampler LLM，其 Token 消耗反映于 `usage.input_tokens_details.text_tokens` 与 `usage.output_tokens_details.{text_tokens,reasoning_tokens}` 中；若通过 Responses API `image_generation` 工具调用，则会在 `image_generation_call.prompt` 字段返回对话模型实际编写并下发的提示词）。

### 8.5.2 延迟异步提交与轮询（`deferred: true`）

1. **提交响应**（HTTP `202` / `200`）：
   ```json
   { "request_id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c" }
   ```
2. **轮询接口**：`GET https://api.x.ai/v1/images/{request_id}`
   - **HTTP `202`**（处理中）：
     ```json
     {
       "request_id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
       "status": "pending"
     }
     ```
   - **HTTP `200`**（已完成 `status: "done"`）：顶层包含 `request_id`、`status: "done"`，以及与同步响应一致的 `data[]` 和 `usage` 字段（若提交时传入了 `output.upload_urls`，服务端跳过 `imgen.x.ai` 托管并将图片直接 HTTP `PUT` 至 `upload_urls[i]`，**同时将响应中的 `data[i].url` 设为该匹配的 `upload_urls[i]` 字符串**，而非 `null`；*注：官方 `inference/images` 与 `openapi.json` 的响应示例残留了旧版 `"usage": {"total_tokens": 0, "image_cost": 2000000}`，真实 Schema 与线上回包均为下方标准 `cost_in_usd_ticks` 结构*）：
     ```json
     {
       "request_id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
       "status": "done",
       "data": [
         {
           "url": "https://imgen.x.ai/xai-imgen/xai-tmp-imgen-abc123.jpg",
           "b64_json": null,
           "mime_type": "image/jpeg"
         }
       ],
       "usage": {
         "cost_in_usd_ticks": 400000000,
         "input_tokens": 18,
         "output_tokens": 256,
         "total_tokens": 274
       }
     }
     ```
   - **HTTP `200`**（生成失败 `status: "failed"`，故意返回 HTTP 200 而非 4xx/5xx 以避免轮询器重试风暴）：
     ```json
     {
       "request_id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
       "status": "failed",
       "error": {
         "code": "invalid_argument",
         "message": "Human-readable failure description"
       }
     }
     ```
   - **`error.code` 完整枚举**：`"invalid_argument"`, `"permission_denied"`, `"failed_precondition"`, `"service_unavailable"`, `"internal_error"`。

### 8.5.3 同步请求 HTTP 错误响应格式（4xx / 5xx）

同步调用（`deferred=false`）或在 `deferred=true` 提交阶段发生鉴权失败、非法参数、端点不存在或限流时，直接返回对应的 HTTP 4xx/5xx 状态码及如下 JSON 错误体：

```json
{
  "code": "Client specified an invalid argument",
  "error": "Argument not supported: size"
}
```

- **常见 HTTP 错误状态码速查**：
  - **`400 Bad Request`**：传入明确不支持的参数（如 `size`、`style`、在 1.0 模型上传 `quality`、传 `quality: "high"`）、同时传 `image` 与 `images`、`upload_urls.length !== n`、ZDR 模式下使用被禁用的 `storage_options`/`file_id`、`storage_options` 校验失败（同步拒单不扣费）、前置内容策略拒绝，或调用 `POST /v1/files` 时未将 `expires_after` 置于 `multipart/form-data` 的 `file` 字段之前（*注：官方 `debugging.md` 将部分格式非法的错误 API Key 亦归入 `400`，鉴权容错需同时识别 `400` 与 `401`*）。
  - **`401 Unauthorized` / `403 Forbidden`**：`XAI_API_KEY` 无效、无权限或团队配额受限。
  - **`404 Not Found`**：向仅服务文本模型的区域端点 `https://us.api.x.ai/v1` 调用图像接口，或轮询已过 24 小时保留期的 `request_id`。
  - **`415 Unsupported Media Type`**：缺失 `Content-Type: application/json` 请求头、请求体为空，或**误对 `/v1/images/edits` 发送 `multipart/form-data`**（如调用 OpenAI SDK `images.edit()`）。
  - **`422 Unprocessable Entity`**：JSON 语法合法，但请求字段格式或类型结构无法被服务端解析处理。
  - **`429 Too Many Requests`**：触发图像端点速率限制（参考表列出 `T0–T4` 分别为 `6 / 12 / 25 / 50 / 100 RPS`，但**消费额自动升档仅适用于文本与语音模型**；图像模型默认固定 **`6 RPS`**，更高配额须在 xAI Console 申请或联系 `sales@x.ai`），建议指数退避或改用 Batch API。
  - **`500 Internal Server Error` / `502 Bad Gateway` / `503 Service Unavailable`**：服务端或网关瞬时故障/过载，可带指数退避安全重试。

---

## 8.6 官方文档链接

- OpenAPI 规范与文档全量索引：https://docs.grok.com/openapi.json 、https://docs.grok.com/llms.txt
- 模型总览与专属模型卡：https://docs.grok.com/developers/models （原 `https://docs.x.ai/docs/models` 重定向至此）、https://docs.grok.com/developers/models/grok-imagine-image-2.0 、https://docs.grok.com/developers/models/grok-imagine-image
- 价格与费用追踪说明：https://docs.grok.com/developers/pricing 、https://docs.grok.com/developers/cost-tracking
- 速率限制与消费分层（`T0–T4`）：https://docs.grok.com/developers/rate-limits
- 图像与视频总览：https://docs.grok.com/developers/model-capabilities/imagine
- 图像生成指南：https://docs.grok.com/developers/model-capabilities/images/generation
- 单图编辑指南：https://docs.grok.com/developers/model-capabilities/images/editing
- 多图编辑指南：https://docs.grok.com/developers/model-capabilities/images/multi-image-editing
- 图像提示词结构与生成/编辑选型指南：https://docs.grok.com/developers/model-capabilities/images/prompting-guide
- 官方 TypeScript SDK（`@grok/sdk`）图像、视频、文件与批处理指南：https://docs.grok.com/developers/sdk/typescript/images-and-video 、https://docs.grok.com/developers/sdk/typescript/files-and-batch 、https://docs.grok.com/developers/sdk/typescript/configuration
- REST API 参考（Images）：https://docs.grok.com/developers/rest-api-reference/inference/images
- REST API 参考（Models / Image Models）：https://docs.grok.com/developers/rest-api-reference/inference/models
- REST API 参考（Batches）：https://docs.grok.com/developers/rest-api-reference/inference/batches
- REST API 参考（Files）：https://docs.grok.com/developers/rest-api-reference/files 、https://docs.grok.com/developers/rest-api-reference/files/upload
- Responses API 图像生成工具：https://docs.grok.com/developers/tools/image-generation
- Files API 管理、图像输入、持久化输出与公开 URL：https://docs.grok.com/developers/files/managing-files 、https://docs.grok.com/developers/model-capabilities/imagine/files 、https://docs.grok.com/developers/model-capabilities/imagine/files/inputs 、https://docs.grok.com/developers/model-capabilities/imagine/files/outputs 、https://docs.grok.com/developers/files/public-urls
- 区域端点说明：https://docs.grok.com/developers/advanced-api-usage/regions
- Batch API 指南：https://docs.grok.com/developers/advanced-api-usage/batch-api
- 零数据留存（ZDR）与数据安全 FAQ：https://docs.grok.com/developers/faq/security
- HTTP 错误状态码与排错指南：https://docs.grok.com/developers/debugging
- 模型退役迁移指南（2026-05-15 & 2026-11-02）：https://docs.grok.com/developers/migration/may-15-retirement 、https://docs.grok.com/developers/migration/imagine-image-quality-nov-2
- 官方更新日志：https://docs.grok.com/developers/release-notes

---

> [← 返回总目录](./README.md) · 上一章：[7. 火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md) · 下一章：[9. Black Forest Labs / FLUX 原生](./09-bfl-flux.md)
