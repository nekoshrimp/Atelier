> [← 返回总目录](./README.md) · 上一章：[4. Responses 图片工具](./04-responses-tool.md) · 下一章：[6. 阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md)

# 5. Google Gemini / Imagen 原生

## 本章目录

- [5.1 厂商概览](#51-厂商概览)
- [5.2 模型总表](#52-模型总表)
- [5.3 Google Gemini 原生生图接口与全量参数详解](#53-google-gemini-原生生图接口与全量参数详解)
- [5.4 Google Imagen 原生接口与全量参数详解](#54-google-imagen-原生接口与全量参数详解)
- [5.5 响应格式详解](#55-响应格式详解)
- [5.6 官方文档链接索引](#56-官方文档链接索引)

---

## 5.1 厂商概览

Google 原生图像生成 API 体系包含两条演进路线：

1. **Gemini 原生多模态生图（Nano Banana 系列）—— 当前绝对主力**
   - 通过标准 `generateContent` / `streamGenerateContent` 端点调用；同时支持有状态/异步的 **Interactions API**（Gemini Developer API：`POST /{v1|v1beta}/interactions`，覆盖全部 6 款在役 Nano Banana 模型——其中 `/v1` 仅限 `1K`–`4K` JPEG 基础出图，NB3 全部高阶能力须走 **`/v1beta/interactions`** 并建议携带 `Api-Revision: 2026-05-20`；Vertex AI：`POST /v1beta1/projects/{PROJECT_ID}/locations/global/interactions`，支持 `gemini-nano-banana-3`）以及 **5 折异步批处理 Batch API**（`:batchGenerateContent` + `WebhookService` / 云端 `batchPredictionJobs`）。
   - 支持**文生图、图生图/局部编辑、多轮对话式连续编辑、图文混排输出（Interleaved Text & Image）、多图融合（最多 14 张参考图）、视频生图、Google 网页与图片搜索 Grounding、内置视觉思维链（Thinking）**。
   - **2026 年 12 月最新旗舰 `gemini-nano-banana-3`（Nano Banana 3）** 新增：**8K（~67 MP）与自定义 `WIDTHxHEIGHT` 像素分辨率（仅 Vertex AI / Cloud Gemini Platform 支持）、原生 RGBA Alpha 透明通道（`imageConfig.background`）、单次请求 3–6 层全画布图层分解、单/多目标透明抠图分割、可提示致密视觉感知（实例分割/深度图/法线图）、原生直接超分（`imageConfig.task = "UPSCALE"`）、可编辑分层 SVG 生成（`imageConfig.task = "SVG_LAYERING"`）以及硬二值 PNG 掩码编辑（`Part.imageMetadata`）**。
   - 所有生成图像默认嵌入 **SynthID 不可见数字水印**（且支持 C2PA Content Credentials）。

2. **Imagen 专用图像扩散模型系列（Imagen 3 / Imagen 4 / 专有视觉模型）—— 已全面进入退役/停服阶段**
   - 通过 `:predict` 端点调用，采用 `instances[]` + `parameters` 请求结构，侧重纯图像文生图、掩码精修/扩图/定制（`imagen-3.0-capability-001`）、独立超分（`imagen-4.0-upscale-preview`）、电商商品重构（`imagen-product-recontext-preview-06-30`）与虚拟试穿（`virtual-try-on-001`）。
   - **重要生命周期变更（2026 最新）**：
     - **Gemini Developer API**：所有 Imagen 模型均已**正式停服（Shut Down）**——`imagen-3.0-generate-002` 已于 **2025-11-10** 下线；Imagen 4 预览版已于 **2026-02-17** 下线；`imagen-4.0-generate-001`、`imagen-4.0-ultra-generate-001`、`imagen-4.0-fast-generate-001` 已于 **2026-08-17** 全面下线，官方指引统一迁移至 Nano Banana（推荐 `gemini-nano-banana-3` 或低延迟 `gemini-3.1-flash-lite-image`）。
     - **Google Cloud Vertex AI**：官方模型退役清单将 `imagen-3.0-*`（含 `capability-001`/`002`）及 `imagen-4.0-generate/fast/ultra-generate-001` 的退役日期标注为 **2026-06-30**（截至 2026-12 已退役），请迁移至 Gemini 原生生图模型；专用模型 `virtual-try-on-001`（2026-01-20 GA）计划服役至 **2027-01-20**，`imagen-4.0-upscale-preview` 与 `imagen-product-recontext-preview-06-30` 保持 Preview 文档参考（后者亦已宣布逐步弃用并向统一生图能力迁移）。

### 5.1.1 两大平台（Gemini Developer API vs Vertex AI / Gemini Platform）核心差异速览

| 对比维度 | Gemini Developer API (`ai.google.dev`) | Vertex AI / Gemini Platform (`cloud.google.com`) |
| :--- | :--- | :--- |
| **域名与端点** | `https://generativelanguage.googleapis.com/{v1\|v1beta}/models/{model}:generateContent`<br>流式：`:streamGenerateContent?alt=sse` | 全球端点：`https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/global/publishers/google/models/{model}:generateContent`<br>区域端点：`https://{LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/{LOCATION}/publishers/google/models/{model}:generateContent`<br>Imagen 端点：将 `:generateContent` 换为 `:predict` |
| **鉴权方式** | Header `x-goog-api-key: $GEMINI_API_KEY`（REST 亦兼容 Query 参数 `?key=$GEMINI_API_KEY`，生产推荐 Header） | Header `Authorization: Bearer $(gcloud auth print-access-token)`（OAuth 2.0 / ADC / Service Account） |
| **计费准入与速率配额** | **强制要求 Paid Tier（全部 6 款 Nano Banana 均无 Free Tier，免费层全部 `Not supported`；官方部分模型卡在“免费层是否用于改进产品”误填 `Yes` 系模板残留，实为 `N/A`）**。<br>以 `gemini-nano-banana-3` 标准交互限流为例：Tier 1 为 `100 RPM / 500K TPM / 1,000 RPD`（10 分钟消费上限 `$10`），Tier 2 为 `1,000 RPM / 1M TPM / 15,000 RPD`（10 分钟 `$200`），Tier 3 为 `5,000 RPM / 10M TPM / Unlimited RPD`（10 分钟 `$200`）；Batch 独立上限 100 并发作业 + 按模型/Tier 限制入队总 Token（如 NB3 为 `2M / 400M / 1B`） | 须绑定已启用结算的 GCP 项目并授予 `roles/aiplatform.user`（按项目 Dynamic Shared Quota / PayGo 或 Provisioned Throughput 配额管控；无项目绑定的 Express Mode API Key 不支持 Interactions API） |
| **API 版本要求与全球端点合规边界** | - **`generateContent`**：`v1` 已支持 `1K`–`8K`（`imageConfig.imageSize`）、全局 `mediaResolution` / 单 part `Part.mediaResolution` 及 `responseFormat.image`（仅 `IMAGE_JPEG`）；但 **`responseFormat.image.mimeType = "IMAGE_PNG"`、`imageConfig.background`、`imageConfig.task`、`Part.imageMetadata` 必须使用 `v1beta`**。<br>- **`Interactions API`**：`/v1/interactions` 仅限 `image_size: "512"\|"1K"\|"2K"\|"4K"`（无 `"8K"`）与 `mime_type: "image/jpeg"`（无 `"image/png"`），且无 `background`、`task`、掩码 `annotations`；**所有 NB3 高阶能力必须调用 `/v1beta/interactions`**（裸调 REST 建议加请求头 `Api-Revision: 2026-05-20`）。<br>- **全端点均不支持自定义 `"WIDTHxHEIGHT"`** | `generateContent` / `streamGenerateContent` 的全部特性（含 NB3 `"8K"`、自定义 `WIDTHxHEIGHT`、`background`、`task`、`Part.imageMetadata`、`outputConfig`）**在稳定版 `v1` 即可调用**；仅 **Interactions API** 必须使用 **`v1beta1`**。<br>- **端点区域与合规硬约束**：`gemini-nano-banana-3` / `2.1` / `3-pro-image` / `3.1-flash-lite-image` **仅支持 `locations/global`**（区域/多区域返回 HTTP 404；**`global` 端点不支持区域数据驻留 Data Residency 与 CMEK**，勿被部分云端模型卡底部的模板复选框误导，仅 GCS 直写落盘对象本身可继承目标桶 CMEK）；`gemini-3.1-flash-image` 与弃用过渡期的 `gemini-2.5-flash-image` 另支持 `us` / `eu` 多区域 |
| **`imageConfig` 专属字段** | `generateContent` 支持 `aspectRatio`、`imageSize`（预设档位含 NB3 `"8K"`，**不支持自定义 `"WIDTHxHEIGHT"`**）、`background`（`v1beta`）、`task`（`v1beta`）；输出格式亦可通过 `generationConfig.responseFormat.image`（`v1` 仅 `IMAGE_JPEG`，`IMAGE_PNG` 需 `v1beta`）或 `/v1beta/interactions` `response_format` 指定（双端 `response_format.image_size` 均仅接受预设枚举 `"512"\|"1K"\|"2K"\|"4K"\|"8K"`） | 完整支持 `aspectRatio`、`imageSize`（含 `"8K"` 与**平台独占的自定义 `"WIDTHxHEIGHT"`**，约 `512x512`–`2048x2048` / ~0.26–4.2 MP / 比例 `1:8`–`8:1`，仅限 `generateContent` `v1` `generationConfig.imageConfig.imageSize` 与 Cloud Interactions `v1beta1` `generation_config.image_config.image_size`）、`background`、`task`，并额外支持企业级字段：`imageOutputOptions`（`mimeType`, `compressionQuality`）、`personGeneration`（`ALLOW_ALL`/`ALLOW_ADULT`/`ALLOW_NONE`，**`gemini-2.5-flash-image` 不支持**）、`prominentPeople`（`ALLOW_PROMINENT_PEOPLE`/`BLOCK_PROMINENT_PEOPLE`） |
| **大文件直写与输入 IAM 校验主体** | `inlineData`（base64）或 Files API `fileData`（单文件 ≤ 2 GB，项目总存储 ≤ 20 GB，48h TTL） | Gemini 3 / NB 2–3 模型支持 `inlineData`（单 part 最大 256 MB，`generateContent` 压缩总请求 ≤ 500 MiB、Interactions ≤ 256 MiB）、GCS `gs://`（单文件最大 `2 GiB - 500 KiB`；Interactions 整条会话链累计限 100 个不同 `gs://` URI）、公开 HTTP(S) URL（最大 15 MiB）；**`gemini-2.5-flash-image` 限 7 MB inline / 30 MB GCS**。另支持顶层 **`outputConfig.outputUriPrefix`** 将 4K/8K 输出直写 GCS。<br>**GCS 三类操作 IAM 校验主体严格区分**：① `generateContent` 读输入桶仅校验**平台服务代理（Service Agent）** `roles/storage.objectViewer`；② `Interactions API` 读输入桶同时校验**调用方 + 平台服务代理双主体** `objectViewer`；③ 直写输出桶**仅校验调用方主体** `roles/storage.objectCreator`（绝不经由服务代理） |
| **安全设置字段** | `safetySettings[]`: `category`（含 `HARM_CATEGORY_JAILBREAK`；`HARM_CATEGORY_CIVIC_INTEGRITY` 已弃用）, `threshold` | 额外支持 `method`（`PROBABILITY` / `SEVERITY`）、图像专属有害类别 **`HARM_CATEGORY_IMAGE_{HATE,DANGEROUS_CONTENT,HARASSMENT,SEXUALLY_EXPLICIT}`**（与 `HARM_CATEGORY_JAILBREAK`），以及与 `safetySettings` **互斥**的顶层 **`modelArmorConfig`** |
| **消费、吞吐与缓存** | **仅支持 Standard 实时推理 + Batch API（全部 6 款在役 Nano Banana 统一 5 折，支持 `1K`–`8K`，24h SLO）** + `WebhookService`。<br>**重要提示**：虽然 Dev API 请求协议包含 `serviceTier` / `service_tier`，但 **AI Studio 全部 6 款 Nano Banana 模型卡及官方支持清单均将 `Flex inference` 与 `Priority inference` 标为 `Not supported`**（`2.5-flash-image` 定价区残留的 Flex/Priority 页签系模板错误；生图同步 Flex/Priority 仅在右侧 Vertex AI 开放） | - **预置吞吐与批处理**：**全部 6 款在役 Nano Banana 均支持 Provisioned Throughput**（如 NB3 每 GSU 提供 `685 tokens/s`、输出图按 20× 折算，`1 GSU` 在 `1,045s` 窗口含 `715,825` burndown tokens，单窗口最多可容纳 3 张纯 8K 图，官方注文写仅 1 张系套用旧模板失误）与 **Batch Inference（5 折，注意云端 `batchPredictionJobs` 官方文档限定生图仅支持默认 `1K` 输出）**。<br>- **上下文缓存**：**5 款 Gemini 3 / NB 2–3 模型均支持 Implicit Context Caching（内存隐式缓存，命中享 90% 折扣，叠加 Batch 可达 95% 总折扣）**（不支持显式 `cachedContent`；`2.5-flash-image` 不支持任何缓存）。<br>- **PayGo 差异**：`NB3` / `NB2.1` 支持 Standard + **Priority PayGo**；`3.1-flash-image` / `3.1-flash-lite-image` / `3-pro-image` 支持 Standard + **Flex（5 折，仅 `global` + `X-Vertex-AI-LLM-Shared-Request-Type` 头）** + **Priority PayGo**；`2.5-flash-image` 仅支持 Standard PayGo |

---

## 5.2 模型总表

### 5.2.1 Google Gemini 原生生图模型总表（Nano Banana 全系列）

| 模型 ID | 官方代号 | 状态（2026-12） | 发布日期 | 停服/退役日期 | 输入模态 / Token 上限 | 输出模态 / Token 上限 | 支持分辨率 (`imageSize`) | 合法比例数 (`aspectRatio`) | 最大参考图数（人物/物体） | Thinking 支持与默认 | Grounding 搜索支持 | 采样参数 (`temp`/`topP`/`topK`/`seed`) | 单图标准输出 Token（定价参考） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`gemini-nano-banana-3`** | **Nano Banana 3** | **GA（最新旗舰）** | 2026-12-08 | 未宣布 | 文本/图/视频（云端另明确支持 PDF）<br>131,072 | 图+文<br>65,536 | `1K`(默认), `2K`, `4K`, **`8K`**, **自定义 `WxH`**(~512²–2048² / ~0.26–4.2 MP，比例 1:8–8:1，**仅 Vertex AI `v1` 与 Cloud Interactions `v1beta1` 支持**；Gemini Dev API 不支持) | **14 种**（含 `1:4`, `4:1`, `1:8`, `8:1`, `21:9`） | 建议最多 **14 张**（最多 4 人物 + 10 物体；`UPSCALE` 硬限 14 张） | **支持**：`MINIMAL`, **`MEDIUM`(默认)**, `HIGH`（不可关闭；`includeThoughts` 默认 `false`） | **Web + Image Search** | **不支持**（传入 `temperature`/`topP`/`topK`/`seed`/`logprobs` 报 **HTTP 400**） | 图像 `$30/1M`（Batch `$15/1M`）：<br>1K: 1,120 (USD 0.0336；Batch 0.0168)<br>2K: 1,680 (USD 0.0504；Batch 0.0252)<br>4K: 3,780 (**USD 0.1134**，官方表舍入标 `0.113`；Batch `0.0567`)<br>8K: 11,340 (USD 0.3402；Batch 0.1701) |
| **`gemini-nano-banana-2.1`** | **Nano Banana 2.1** | **GA（稳定）** | 2026-10-06 | 未宣布 | 文本/图/视频/PDF<br>131,072 | 图+文<br>32,768 | `1K`(默认), `2K`, `4K`（修复超宽图平铺伪影） | **14 种**（含 `1:4`, `4:1`, `1:8`, `8:1`, `21:9`） | 最多 **14 张**（最多 4 人物 + 10 物体） | **支持**：`MINIMAL`, **`MEDIUM`(默认)**, `HIGH` | **Web + Image Search**（云端含企业搜索） | **不支持**（传入 `temperature`/`topP`/`topK`/`seed`/`logprobs` 报 **HTTP 400**） | 图像 `$30/1M`（Batch `$15/1M`）：<br>1K: 1,120 (USD 0.0336；Batch 0.0168)<br>2K: 1,680 (USD 0.0504；Batch 0.0252)<br>4K: 3,780 (**USD 0.1134**，官方表舍入标 `0.113`；Batch `0.0567`)* |
| **`gemini-3.1-flash-lite-image`** | **Nano Banana 2 Lite** | **GA（超低延迟）** | Cloud: 2026-06-23<br>Gemini API: 2026-06-30 | Cloud: **2027-06-28**（或更晚）<br>Gemini API: 未宣布 | 文本/图/视频/PDF<br>65,536 | 图+文<br>4,096（注：云端模型卡首行误标 `Text Input only`，实际支持图文混排输出） | **仅 `1K`**（`1024px`；不支持 `512`/`2K`/`4K`） | **14 种**（含 `1:4`, `4:1`, `1:8`, `8:1`, `21:9`；AI Studio 摘要漏列 4 超宽比例） | 最多 14 张（官方提示非多图/多轮优化） | **支持**：**`MINIMAL`(默认)**, `HIGH` | **不支持** | 支持 `temperature`(默认 1.0), `topP`(默认 0.95)（及 `topK`/`seed`） | 图像 `$30/1M`（Batch `$15/1M`）：<br>1K: 1,120 (USD 0.0336；Batch 0.0168) |
| **`gemini-3.1-flash-image`** | **Nano Banana 2** | **GA（稳定，新项目推荐 NB3）** | 2026-05-28 | Cloud: **2027-05-28**（或更晚）<br>Gemini API: 未宣布 | 文本/图/视频/PDF<br>131,072 | 图+文<br>32,768 | **`512` (0.5K)**, `1K`(默认), `2K`, `4K` | **14 种**（含 `1:4`, `4:1`, `1:8`, `8:1`, `21:9`） | 最多 **14 张**（最多 4 人物 + 10 物体） | **支持**：**`MINIMAL`(默认)**, `HIGH` | **Web + Image Search** | 支持 `temperature`(默认 1.0), `topP`(默认 0.95)（及 `topK`/`seed`） | 图像 `$60/1M`（Batch `$30/1M`）：<br>0.5K: 747 (USD 0.04482，表显 `0.045`；Batch `0.02241`)<br>1K: 1,120 (USD 0.0672，表显 `0.067`；Batch `0.0336`)<br>2K: 1,680 (USD 0.1008，表显 `0.101`；Batch `0.0504`)<br>4K: 2,520 (USD 0.1512，表显 `0.151`；Batch `0.0756`) |
| **`gemini-3-pro-image`** | **Nano Banana Pro** | **GA（高端推理）** | 2026-05-28 | Cloud: **2027-05-28**（或更晚）<br>Gemini API: 未宣布 | 文本/图（云端文本规格含 PDF；**不支持视频输入**，云端模型卡 Capabilities 误印视频生图系模板笔误）<br>65,536 | 图+文<br>32,768 | `1K`(默认), `2K`, `4K`（不支持 `512`/`8K`） | **10 种**（AI Studio 像素表；云端 GA 规格卡标注已扩展至 14 种） | 最多 **14 张**（最多 6 物体 + 5 人物 + 3 风格；HTTP/HTTPS URL 限 10 张） | **始终开启 `HIGH`（不可关闭/不可降级）**；`includeThoughts` 默认 `true` | **仅 Web Search**（不支持 Image Search；云端含企业搜索） | 支持 `temperature`(0–2), `topP`(0.95), `topK`(固定 64), `seed` | 图像 `$120/1M`（Batch `$60/1M`）：<br>1K/2K: 1,120 (USD 0.1344，表显 `0.134`；Batch `0.0672`)<br>4K: 2,000 (USD 0.24；Batch 0.12)<br>（输入图 560 tokens = USD 0.00112） |
| **`gemini-2.5-flash-image`** | **Nano Banana** | **Gemini API & Vertex AI: Legacy / 已弃用（在役）** | 2025-10-02 | Gemini API & Vertex AI: **2027-03-15**（推荐迁移至 `gemini-3.1-flash-lite-image`） | 文本/图<br>Gemini API: 65,536<br>Vertex AI: 32,768（输入单图限 **7 MB inline / 30 MB GCS**） | 图+文<br>32,768（最多 10 张） | **仅 `1K`**（无 `imageSize` 档位切换；Vertex 不支持 `personGeneration`） | **10 种**（`1:1`, `2:3`, `3:2`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`, `21:9`） | 最佳最多 **3 张** | **不支持** | **不支持** | 支持 `temperature`(默认 1.0), `topP`(默认 0.95), `topK`(固定 64), `seed` | 图像 `$30/1M`（Batch `$15/1M`）：<br>1K: 1,290 (USD 0.0387，表显 `0.039`；Batch `0.0195`；注：Dev API 定价区残留 Flex/Priority 页签系模板错误，实为 `Not supported`) |
| `gemini-3.1-flash-image-preview` | Nano Banana 2 Preview | **已下线（Gemini API）** | 2026-02-26 | Gemini API: **2026-06-25** | 同 `gemini-3.1-flash-image` | 同上 | 同上 | 14 种 | 14 张 | 同上 | Web + Image Search | 同上 | 请迁移至 `gemini-nano-banana-3` 或 `gemini-3.1-flash-image` |
| `gemini-3-pro-image-preview` | Nano Banana Pro Preview | **已下线（Gemini API）** | 2025-11-20 | Gemini API: **2026-06-25** | 同 `gemini-3-pro-image` | 同上 | `1K`, `2K`, `4K` | 10 种 | 14 张 | 固定 `HIGH` | Web Search | 同上 | 请迁移至 `gemini-3-pro-image` |
| `gemini-2.5-flash-image-preview` | Nano Banana Preview | **已下线** | 2025-05-07（2025-08-26 公开更新） | **2026-01-15** | 文本/图 | 图+文 | 仅 `1K` | 10 种 | 3 张 | 不支持 | 不支持 | 支持 | 请迁移至 `gemini-nano-banana-3` / `gemini-3.1-flash-lite-image` |
| `gemini-2.0-flash-preview-image-generation`<br>`gemini-2.0-flash-exp-image-generation` | Gemini 2.0 Flash Image | **已下线** | 2025-05-07 | **2025-11-14** | 文本/图 | 图+文（强制需 `["TEXT", "IMAGE"]`） | 仅默认 1K | 无 `imageConfig` 控制 | 基础编辑 | 不支持 | 不支持 | 支持 | 请迁移至 `gemini-nano-banana-3` |

> **\*注（Nano Banana 2.1 的 4K Token 计费勘误说明）**：在 Google AI Studio 的 [模型定价页](https://aistudio.google.com/docs/models/gemini-nano-banana-2.1) 与 Google Cloud [模型规格卡](https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-2-1) 中均明确标明 `gemini-nano-banana-2.1` 的 4K 输出为 **3,780 tokens（精确值 USD 0.1134，官方表舍入标 USD 0.113 / 张；Batch 精确折半 USD 0.0567）**；而 `aistudio.google.com/docs/image-generation` 中的比例像素表沿用旧值写作 2,520，实际计费请以模型定价页 **3,780 tokens** 为准。
>
> **补充 — Paid-Tier 强制要求与 Vertex AI 预置吞吐 / 隐式缓存全系矩阵**：
> - **无免费层（No Free Tier）**：全部 6 款在役 Nano Banana 生图模型在 Gemini Developer API 中均不开放 Free Tier，必须绑定活跃结算账户进入 **Paid Tier（Tier 1–3）** 方可发起请求。
> - **预置吞吐与隐式缓存（Vertex AI）**：全部 6 款在役 Nano Banana 模型均支持 **Provisioned Throughput**；其中 5 款 Gemini 3 / NB 2–3 模型（`gemini-nano-banana-3`、`gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`、`gemini-3-pro-image`）均默认支持 **Implicit Context Caching（内存级隐式上下文缓存）**（不支持显式 `cachedContent`；`gemini-2.5-flash-image` 不支持上下文缓存与 `personGeneration`）。

---

### 5.2.2 Google Imagen 原生模型总表（含 Vertex AI 专用视觉模型）

| 模型 ID | 定位与核心能力 | 平台与当前状态（2026-12） | 发布日期 | 停服/退役日期 | 支持比例 (`aspectRatio`) | 支持分辨率 (`imageSize` / `sampleImageSize`) | 单次最多出图 (`sampleCount`) | `enhancePrompt` | `negativePrompt` | `personGeneration` 默认值（Vertex AI） |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`imagen-4.0-generate-001`** | Imagen 4 标准文生图（旗舰质量/均衡速度） | Gemini API: **已停服**<br>Vertex AI: **已弃用/退役** | Gemini: 2025-06-24<br>Vertex: 2025-08-14 | Gemini: **2026-08-17**<br>Vertex: **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | **`1K`**, **`2K`**（如 1024²–2816×1536） | 1–4（默认 4） | 支持（Preview 特性，默认 `true`） | **不支持** | `allow_all` |
| **`imagen-4.0-ultra-generate-001`** | Imagen 4 Ultra（最高画质与提示词遵循度） | Gemini API: **已停服**<br>Vertex AI: **已弃用/退役** | Gemini: 2025-06-24<br>Vertex: 2025-08-14 | Gemini: **2026-08-17**<br>Vertex: **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | **`1K`**, **`2K`**（注：云端模型卡漏标 `Set output resolution` 词条，但规格表实列 1K/2K 全 10 尺寸） | 1–4（注：早期部分通道/Preview 限制为 1） | 支持（默认 `true`） | **不支持** | `allow_all` |
| **`imagen-4.0-fast-generate-001`** | Imagen 4 Fast（低延迟、高吞吐文生图） | Gemini API: **已停服**<br>Vertex AI: **已弃用/退役** | Gemini: 2025-06-24<br>Vertex: 2025-08-14 | Gemini: **2026-08-17**<br>Vertex: **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | **仅 `1K`**（最高 1408×768；云端模型卡误标支持切换分辨率） | 1–4（默认 4） | 支持（复杂提示词官方建议设 `false`） | **不支持** | `allow_all` |
| `imagen-4.0-{generate\|ultra-generate\|fast-generate}-preview-06-06`<br>`imagen-4.0-generate-preview-05-20` | Imagen 4 预览版 | **均已停服** | 2025-05 / 06 | Vertex: **2025-11-30**<br>Gemini: **2026-02-17** | 同上 | `1K` / `2K` | 1–4 | 支持 | 不支持 | 同上 |
| **`imagen-3.0-generate-002`** | Imagen 3 第二代文生图（内置提示词增强） | Gemini API: **已停服**<br>Vertex AI: **已弃用/退役** | Vertex: 2025-01-29<br>Gemini: 2025-02-06 | Gemini: **2025-11-10**<br>Vertex: **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | 仅 `1K`（1024² 等） | 1–4（默认 4） | **支持** | **不支持** | `allow_adult` |
| **`imagen-3.0-generate-001`** | Imagen 3 第一代文生图（保留负向提示词） | 仅 Vertex AI：**已弃用/退役** | 2024-12-10 | **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | 仅 `1K` | 1–4（默认 4） | **不支持** | **支持** | `allow_adult` |
| **`imagen-3.0-fast-generate-001`** | Imagen 3 Fast 快速文生图 | 仅 Vertex AI：**已弃用/退役** | 2024-12-10 | **2026-06-30** | `1:1`, `3:4`, `4:3`, `9:16`, `16:9` | 仅 `1K` | 1–4（默认 4） | **不支持** | **支持** | `allow_adult` |
| **`imagen-3.0-capability-001`**<br>（含已停用 `imagen-3.0-capability-002`） | Imagen 3 **编辑与定制专用模型**（局部重绘/消除/扩图/换背景/主体&风格&控制图定制） | 仅 Vertex AI：**已弃用/退役** | 2024-12-10 | **2026-06-30** | 同原图或标准 5 比例 | 同原图 / `1K`（输入 ≤ 10MB，解码 PNG ≤ 20MB） | 1–4（默认 4） | **不支持** | **支持** | `allow_all`（文档说明编辑场景默认 `allow_adult`） |
| **`imagen-4.0-upscale-preview`** | Vertex AI 专用**无损图像超分模型** | 仅 Vertex AI：**Preview** | 2025 | 未宣布 | 保持与输入图一致 | 倍率 `x2` / `x3` / `x4`（输出总像素 ≤ **17 MP**） | **固定 1** | 不适用 | 不适用 | 支持（Preview） |
| **`imagen-product-recontext-preview-06-30`** | Vertex AI 专用**电商商品场景重构**（最多 3 张多角度商品图） | 仅 Vertex AI：**Preview（官方已宣布弃用，建议迁移）** | 2025-06-30 | 逐步退役 | 按场景生成 | 1K 级（PNG/JPEG） | 1–4（默认 1） | 支持（默认 `true`） | 不支持 | `allow_adult`（禁止生成名人） |
| **`virtual-try-on-001`**<br>（前身 `virtual-try-on-preview-08-04`） | Vertex AI 专用**服饰虚拟试穿**（1 张人物图 + 1 张单件服装图） | 仅 Vertex AI：**GA（在役）** | 2026-01-20 | **2027-01-20** | 匹配人物原图 | 同人物原图（PNG / JPEG） | 1–4（默认 1） | 不适用 | 不适用 | `allow_adult` |
| `imagegeneration@006` / `@005` / `@004` / `@003` / `@002`<br>`imagetext@001` | Imagen 2 / Imagen 1 历史早期生成与编辑端点 | 仅 Vertex AI：**均已退役** | 2023-06 至 2024-03 | `@002`–`@006`: **2026-06-30**<br>`imagetext`: **2025-09-24** | 早期标准比例 | 仅 1K 及以下 | 1–4 | 不支持 | 支持 | `allow_adult` |

---

## 5.3 Google Gemini 原生生图接口与全量参数详解

### 5.3.1 端点与鉴权

#### 1. Gemini Developer API（REST）
- **非流式**：
  ```http
  POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
  ```
  > 注：在 Gemini Developer API `v1` Discovery 中，`1K`–`8K`（`imageConfig.imageSize`）、全局 `mediaResolution` / 单 part `Part.mediaResolution` 以及 `generationConfig.responseFormat.image`（仅 `IMAGE_JPEG`）已可在 `v1` 调用；但凡涉及 **`responseFormat.image.mimeType = "IMAGE_PNG"`、`imageConfig.background`、`imageConfig.task`、`Part.imageMetadata`（硬掩码编辑）**，**必须使用 `v1beta`**。注意：**Gemini Developer API 全端点（含 `generateContent` 与 Interactions API）均不支持自定义 `"WIDTHxHEIGHT"` 像素尺寸**（仅 Vertex AI / Cloud Gemini Platform 支持）。
- **流式（SSE，4K/8K 强烈推荐以防 503 超时）**：
  ```http
  POST https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse
  ```
- **请求头**：
  ```http
  x-goog-api-key: $GEMINI_API_KEY
  Content-Type: application/json
  ```
  > 注：Gemini Developer API 亦兼容查询参数鉴权 `?key=$GEMINI_API_KEY`（例如 `:generateContent?key=$GEMINI_API_KEY`），但生产环境建议统一通过 `x-goog-api-key` 请求头传递，避免密钥泄露至代理/网关访问日志。

#### 2. Vertex AI / Google Cloud Gemini Platform（REST）
- **全球端点（`locations/global` — Nano Banana 3 / 2.1 / 3 Pro / 3.1 Flash Lite 强制要求；`v1` 直接支持全部 `generateContent` 新特性）**：
  ```http
  POST https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/global/publishers/google/models/{model}:generateContent
  POST https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/global/publishers/google/models/{model}:streamGenerateContent?alt=sse
  ```
- **区域/多区域端点（现役模型中 `gemini-3.1-flash-image` 支持 `us`/`eu`；处于弃用过渡期的 `gemini-2.5-flash-image` 亦继续支持 US/EU 多区域直至 `2027-03-15` 退役）**：
  ```http
  POST https://{LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/{LOCATION}/publishers/google/models/{model}:generateContent
  ```
- **请求头**：
  ```http
  Authorization: Bearer $(gcloud auth print-access-token)
  Content-Type: application/json; charset=utf-8
  ```

#### 3. 补充：Interactions API（有状态多轮会话、流式 SSE 与异步后台生图）
- **双平台全生命周期端点与版本能力鸿沟**：
  - **Gemini Developer API**（`model` 覆盖**全部 6 款在役 Nano Banana 模型**）：
    - 创建：`POST https://generativelanguage.googleapis.com/{v1|v1beta}/interactions`
    - 查询 / 断点续传 SSE 流：`GET https://generativelanguage.googleapis.com/{v1|v1beta}/interactions/{id}`（支持 `?stream=true&last_event_id=<event_id>` 从指定事件断点恢复 SSE 流）
    - 取消后台任务：`POST https://generativelanguage.googleapis.com/{v1|v1beta}/interactions/{id}/cancel`
    - 删除会话记录：`DELETE https://generativelanguage.googleapis.com/{v1|v1beta}/interactions/{id}`
    - **`/v1` vs `/v1beta` 重大能力差异**：在 Dev API **`/v1/interactions`** 中，`ImageResponseFormat.image_size` 被限制为 `"512" | "1K" | "2K" | "4K"`（**无 `"8K"`**），`mime_type` 仅允许 `"image/jpeg"`（**无 `"image/png"`**），且**不存在** `background`、`generation_config.image_config.task`（`"upscale"|"svg_layering"`）及硬掩码 `annotations`。**所有 Nano Banana 3 高阶生图特性（`"8K"`、`"image/png"`、`background`、`task`、掩码 `annotations`）均必须调用 `/v1beta/interactions`**；直接裸调 REST 的客户端应额外携带请求头 **`Api-Revision: 2026-05-20`** 以锁定现代 `steps[]` + `annotations` 协议结构（`google-genai` SDK 自动注入）。
  - **Vertex AI / Cloud Gemini Platform**（**仅支持 `gemini-nano-banana-3`**，且**强制要求 `v1beta1` + `locations/global`**；单区域端点返回 HTTP `400 invalid_request`，无项目绑定的 Express Mode API Key 不支持）：
    - 创建：`POST https://aiplatform.googleapis.com/v1beta1/projects/{PROJECT_ID}/locations/global/interactions`
    - 列表分页：`GET https://aiplatform.googleapis.com/v1beta1/projects/{PROJECT_ID}/locations/global/interactions?page_size=10&page_token=...`（`page_size` 上限 `500`）
    - 查询/轮询：`GET https://aiplatform.googleapis.com/v1beta1/projects/{PROJECT_ID}/locations/global/interactions/{INTERACTION_ID}`
    - 取消后台任务：`POST https://aiplatform.googleapis.com/v1beta1/projects/{PROJECT_ID}/locations/global/interactions/{INTERACTION_ID}/cancel`
    - 删除会话记录：`DELETE https://aiplatform.googleapis.com/v1beta1/projects/{PROJECT_ID}/locations/global/interactions/{INTERACTION_ID}`（**仅允许删除已进入终态 `completed`/`failed`/`cancelled`/`incomplete` 的会话**）
- **会话状态、流式与服务层级请求参数**：
  - `store`（`boolean`，默认 `true`）：服务端默认持久化会话状态 **7 天**，可通过 `previous_interaction_id` 续接多轮编辑，或通过 `background: true` 提交异步后台任务（适合 8K / 多图层分解 / 分层 SVG）。设为 `store: false` 进入无状态/零数据留存模式（多轮须手动将完整 `steps[]` 含 `thought.signature` 原样回传至下一轮 `input`；**`background: true` 与 `previous_interaction_id` 均强制要求 `store: true`**，与 `store: false` 同传报 HTTP 400）。
  - **单轮作用域（Turn-scoped）必知陷阱**：使用 `previous_interaction_id` 续聊时，**`response_format`、`generation_config`、`system_instruction`、`tools` 均不会从上一轮自动继承**，每一轮请求都必须重新显式传入。
  - `stream`（`boolean`，默认 `false`）：开启分步强类型 SSE 事件流（`text/event-stream`），完整 `Interaction` 响应体、`step.start` 初始块与 `step.delta` 组装规则详见 **§5.5.4**。
  - `response_modalities`（`string[]`，**仅 Cloud `v1beta1` Schema 定义**）：小写输出模态列表（枚举含 `text`, `image`, `audio`, `video`, `document`），如 `["text", "image"]` 或 `["image"]`（注意：Gemini Developer API `create-interaction` REST Schema **未定义顶层 `response_modalities`**，官方个别示例误传该字段，Dev API 请统一通过下方 `response_format` 控制输出模态）。
  - `service_tier`（`string`）：协议枚举在 Dev API 定义 `"standard"`（默认）| `"flex"` | `"priority"`（**注：当前 Dev API 全部 6 款 Nano Banana 模型均不支持 `flex`/`priority`，仅支持 `standard` 与独立 Batch API**）；Cloud `v1beta1` 另定义 `"deferred"`（要求同时显式传 `background: true` + `store: true`，未压缩请求体上限 `9.75 MiB`；注：NB3 模型卡当前未开放 Deferred 层）。
  - `webhook_config`（仅 Dev API，Preview）：动态单请求 Webhook 通知配置 `{"uris": ["https://..."], "user_metadata": {...}}`，**强制要求 `background: true`**（RS256 JWT 验签机制见下文 §5.3.1.4）。
  - `cache_control`（仅 Cloud `v1beta1`）：传 `{"mode": "off"}` 可为当前请求显式关闭内存隐式上下文缓存。
  - 输入单图分辨率 `ImageContent.resolution`：在 `input` 的 `{"type": "image", ...}` 内容块上逐图设置 `"low" | "medium" | "high" | "ultra_high"`。
- **图像参数与硬掩码 JSON 路径区别**：
  - **顶层 `response_format`**（可传单个对象或对象数组；**切勿被官方 API 参考页顶层残留旧文案误导而直接传入裸 JSON Schema**，结构化文本 JSON Schema 位于 `{"type": "text", "mime_type": "application/json", "schema": {...}}`）：图像项结构为 `{"type": "image", "mime_type": "image/png"|"image/jpeg", "background": "auto"|"opaque"|"transparent", "aspect_ratio": "16:9", "image_size": "512"|"1K"|"2K"|"4K"|"8K", "delivery": "inline"|"uri", "gcs_uri": "gs://BUCKET/PREFIX/"}`（`gcs_uri` 为 Cloud 专属直写字段；**双平台的 `response_format.image_size` 均仅接受预设档位枚举 `"512"|"1K"|"2K"|"4K"|"8K"`，绝不支持 `"WIDTHxHEIGHT"`**）。<br>**单对象 vs 数组模态行为陷阱**：省略 `response_format` 默认图文双出；**仅传单个图像对象 `response_format: {"type": "image", ...}` 会省略伴随对话文本、仅返回纯图像**；若需同时配置图像参数并保留图文混排输出，**必须传对象数组 `response_format: [{"type": "text"}, {"type": "image", ...}]`**！
  - **`generation_config.image_config`**：`task` 为小写 `"upscale"` / `"svg_layering"`（Dev API 需 `/v1beta`）；**仅 Cloud `v1beta1` 支持在此字段传入自定义像素尺寸 `"image_size": "WIDTHxHEIGHT"`**（如 `"1920x1080"`，~512×512 至 ~2048×2048 / ~0.26–4.2 MP / 比例 1:8–8:1，此时 `response_format` 省略 `aspect_ratio` 与预设 `image_size`；**Gemini Developer API Interactions API 不支持自定义 `"WIDTHxHEIGHT"`**）；Cloud 端另支持**小写枚举** `"person_generation": "allow_all"|"allow_adult"|"allow_none"` 与 `"prominent_people": "allow"|"block"`（注意与 `generateContent` 的大写枚举不同）。
  - **硬二值掩码标记路径**（Dev API 需 `/v1beta` + `Api-Revision: 2026-05-20`）：嵌套在 `input[].content[]`（或 `input[]`）图像块的 **`annotations` 数组**中（而非图像块顶层）：
    ```json
    {
      "type": "image",
      "uri": "gs://my-bucket/base.png",
      "mime_type": "image/png",
      "annotations": [{ "type": "image_metadata", "reference_type": "base_image" }]
    }
    ```
    （掩码图像块同理传 `"annotations": [{ "type": "image_metadata", "reference_type": "mask" }]`）。
- **运行约束、双主体 IAM 与企业组织策略（Org Policy）**：
  - **请求体积与 URI 链路上限**：同步/流式压缩请求体上限为 **256 MiB**；Cloud 端单次请求及整条 `previous_interaction_id` 多轮会话链累计引用的**不同 `gs://` URI 总数不得超过 100 个**（超出报 `400 INVALID_ARGUMENT`）。
  - **Cloud 输入桶双主体 IAM 权限**：Cloud Interactions API 读取 `gs://` 输入图像（含参考图与硬掩码 PNG）时，**调用方主体（Caller Principal）与 Gemini 平台服务代理（Service Agent）双方均必须在输入桶上持有 `roles/storage.objectViewer`**（使用 `gcs_uri` 直写输出桶另需 `roles/storage.objectCreator`）。
  - **GCP 组织策略 `constraints/vertexai.disableAPIStorage`**：当组织/项目强制启用该约束时，服务端禁止存储任何会话数据——请求**必须显式设置 `"store": false`**，且传 `"background": true`（或 `previous_interaction_id`）会直接报错 **HTTP `400`**。

#### 4. 补充：Batch API 异步批处理生图（5 折计费）与 Webhooks 事件推送（`WebhookService`）
- **覆盖范围与折扣**：**全部 6 款在役 Nano Banana 生图模型**在双平台均支持异步批处理（目标 24 小时交付 SLO），输入/输出/思考/图像 Token **统一享受标准价 50% 折扣（5 折）**。
- **Gemini Developer API Batch API 详解**：
  - **全套生命周期端点**：
    - 创建作业：`POST https://generativelanguage.googleapis.com/{v1|v1beta}/models/{model}:batchGenerateContent`
    - 查询单个作业：`GET https://generativelanguage.googleapis.com/{v1|v1beta}/{batch_name}`（如 `batches/123456789`）
    - 列表分页查询：`GET https://generativelanguage.googleapis.com/{v1|v1beta}/batches?pageSize=20&pageToken=...`
    - 取消作业：`POST https://generativelanguage.googleapis.com/{v1|v1beta}/{batch_name}:cancel`
    - 删除作业记录：`DELETE https://generativelanguage.googleapis.com/{v1|v1beta}/{batch_name}`
  - **两种输入/输出载荷模式对比**：
    1. **JSONL 文件模式（大规模推荐）**：先通过 Files API 上传 JSONL 文件（单文件 ≤ **2 GB**，项目 Files API 总存储上限 **20 GB**，文件默认 **48 小时 TTL**），传入 `batch.input_config.file_name: "files/..."`。**每行必须包裹 `key` 与 `request`**：`{"key": "req-001", "request": {"contents": [...], "generation_config": {"response_modalities": ["IMAGE"], "image_config": {"aspect_ratio": "16:9", "image_size": "2K"}}}}`（切勿照抄官方局部 REST 示例写成裸 `{"contents": ...}`）。作业成功后通过 `response.responsesFile` 获取输出文件名，并调用媒体下载端点拉取结果 JSONL：
       ```http
       GET https://generativelanguage.googleapis.com/download/{v1|v1beta}/{responses_file_name}:download?alt=media
       ```
    2. **内联请求数组模式（轻量小批量）**：直接传入 `batch.input_config.requests.requests[]`（整包请求体上限 **20 MB**），每项结构为 `{"request": { ... }, "metadata": {"key": "req-001"}}`；完成后响应直接内联在作业对象的 **`response.inlinedResponses.inlinedResponses[]`** 中返回。
    > **裸调 REST 轮询 JSON 路径避坑**：`GET /{v1|v1beta}/{batch_name}` 返回标准 LRO（Long-Running Operation）JSON，作业状态位于 **`metadata.state`**，结果位于 **`response.responsesFile`** 或 **`response.inlinedResponses`**；官方批处理文档末尾图像章节的 `curl` + `jq` 示例误写成了 SDK 封装属性 `.state` / `.dest.fileName` / `.dest.inlinedResponses`，裸调 REST 切勿照抄。
  - **配额、过期与 `JobState` 状态机**：单项目最多 **100 个并发活跃 Batch 作业**，且受按模型与付费 Tier 划分的 **`Batch enqueued tokens`（入队总 Token 上限）** 约束（例如 `gemini-nano-banana-3` 在 Tier 1 / Tier 2 / Tier 3 下分别为 `2M / 400M / 1B` tokens）；作业最长存活执行窗口 **48 小时**（超时转入 `JOB_STATE_EXPIRED`）。全量状态枚举：`JOB_STATE_PENDING`、`JOB_STATE_RUNNING`、`JOB_STATE_SUCCEEDED`、`JOB_STATE_FAILED`、`JOB_STATE_CANCELLED`、`JOB_STATE_EXPIRED`（Vertex AI `batchPredictionJobs` 另含 `JOB_STATE_PAUSED`、`JOB_STATE_UPDATING`）。
- **Vertex AI / Cloud Gemini Platform Batch Inference**：通过 `batchPredictionJobs` 提交 Cloud Storage JSONL（**单文件上限 1 GB，单作业最多 200,000 条请求**；排队最长 **72 小时** + 开始执行后运行窗口 **24 小时**）或 BigQuery 批量推理任务，按 Standard PayGo **5 折**计费；在 5 款支持隐式缓存的 Gemini 3 / NB 2–3 模型上，**缓存命中（90% 折扣）与 Batch（50% 折扣）可叠加实现缓存输入 Token 95% 总折扣（0.5 折）**。**重大平台差异警告**：Google Cloud `batch-inference` 官方文档明确规定**云端批量推理的图像输出仅限默认 `1K` 分辨率（不支持 `2K` / `4K` / `8K` 输出）**，高分辨率批量任务请走 Cloud Interactions `background: true` 或 Gemini Developer API `:batchGenerateContent`。
- **Gemini Developer API Webhooks（`WebhookService`，Preview — 覆盖 Batch 与后台 Interactions）**：
  - **静态注册 Webhook（Static Webhooks）**：
    - 端点：`POST / GET https://generativelanguage.googleapis.com/{v1|v1beta}/webhooks`（创建/列表，注意签名密钥仅在创建或轮换响应的 **`new_signing_secret`** 字段单次返回）、`GET / PATCH / DELETE .../{v1|v1beta}/webhooks/{webhook_id}`（查询/更新/删除）、`POST .../webhooks/{webhook_id}:rotateSigningSecret`（轮换签名密钥，支持 `revocation_behavior: "revoke_previous_secrets_after_h24"` 24h 平滑过渡）、`POST .../webhooks/{webhook_id}:ping`（发送 `webhook.ping` 探测）。
    - **验签（Standard Webhooks 规范）**：推送请求携带头 `webhook-id`、`webhook-timestamp`（建议校验 **5 分钟防重放时间窗**）与 `webhook-signature`（`v1,<base64>`）；使用剥离 **`whsec_` 前缀**并 Base64 解码后的密钥字节，对 `"{webhook-id}.{webhook-timestamp}.{raw_body}"` 计算 **HMAC-SHA256** 校验。
  - **动态单请求 Webhook（Dynamic `webhook_config`）**：在单次 Batch 或 `background: true` 的 Interaction 请求中直接传 `webhook_config: {"uris": ["https://..."], "user_metadata": {...}}`；推送头携带 **`Webhook-Signature`（RS256 JWT）**，接收端须通过 Gemini API 专用公钥集 **`https://generativelanguage.googleapis.com/.well-known/jwks.json`** 验签（注：官方文档正文曾误写为 OAuth2 端点 `googleapis.com/oauth2/v3/certs`，请以各语言 SDK 示例代码使用的 `generativelanguage.googleapis.com/.well-known/jwks.json` 为准）。
  - **事件枚举与重试机制**：支持 `batch.succeeded`、`batch.cancelled`、`batch.expired`、`batch.failed`、`interaction.requires_action`、`interaction.completed`、`interaction.failed`、`interaction.cancelled` 及 `webhook.ping`；投递非 `2xx` 时按**指数退避自动重试最长 24 小时**。

---

### 5.3.2 `generateContent` 完整请求体 JSON 结构

> **跨平台字段差异与互斥拆分提示**：
> 1. 以下字段为 **Vertex AI / Gemini Platform 专属**，若发送至 Gemini Developer API（`generativelanguage.googleapis.com`）将返回 **HTTP 400**：`fileData.fileUri` 中的 `gs://` 路径、`safetySettings[].method`（及 `HARM_CATEGORY_IMAGE_*`）、顶层 `modelArmorConfig`、`generationConfig.imageConfig.imageOutputOptions`、`generationConfig.imageConfig.personGeneration`、`generationConfig.imageConfig.prominentPeople`、自定义 `imageSize: "WIDTHxHEIGHT"` 以及顶层 `outputConfig`（反之，顶层 `serviceTier` 与 `store` 为 Gemini Developer API `generateContent` 请求体字段）。
> 2. **重要互斥拆分**：硬二值掩码编辑（`BASE_IMAGE` + `MASK`）**禁止与 `systemInstruction`、视频/PDF 或 `imageSize: "4K"|"8K"` 同传**（报 HTTP 400），且输出尺寸强制锁定为 `BASE_IMAGE` 原始尺寸（忽略 `1K`/`2K`/`aspectRatio`）；因此下方拆分为 **示例 A（多轮多图参考 + Search Grounding + `systemInstruction`）** 与 **示例 B（硬二值掩码局部编辑）** 两份可直接执行的标准载荷。

#### 示例 A：Vertex AI 多轮多图参考编辑 + Search Grounding + GCS 直写
```json
{
  "systemInstruction": {
    "parts": [{ "text": "You are a professional commercial product photographer..." }]
  },
  "contents": [
    {
      "role": "user",
      "parts": [
        { "text": "Generate a cracked blue ceramic mug on a warm oak tabletop in soft morning light." }
      ]
    },
    {
      "role": "model",
      "parts": [
        {
          "inlineData": {
            "mimeType": "image/png",
            "data": "<PREV_TURN_IMG_B64>"
          },
          "thoughtSignature": "<ENCRYPTED_THOUGHT_SIGNATURE_RETURNED_BY_MODEL>"
        }
      ]
    },
    {
      "role": "user",
      "parts": [
        { "text": "Replace the cracked blue mug with a matte terracotta ceramic mug matching the reference texture, and add fresh morning espresso crema." },
        {
          "inlineData": {
            "mimeType": "image/png",
            "data": "<OBJECT_REF_IMAGE_BYTES>",
            "displayName": "terracotta_mug_ref.png"
          },
          "mediaResolution": { "level": "MEDIA_RESOLUTION_HIGH" }
        },
        {
          "fileData": {
            "mimeType": "image/jpeg",
            "fileUri": "gs://my-bucket/lighting-reference.jpg"
          }
        }
      ]
    }
  ],
  "tools": [
    {
      "googleSearch": {
        "searchTypes": {
          "webSearch": {},
          "imageSearch": {}
        },
        "timeRangeFilter": {
          "startTime": "2026-01-01T00:00:00Z",
          "endTime": "2026-12-31T23:59:59Z"
        }
      }
    }
  ],
  "safetySettings": [
    {
      "category": "HARM_CATEGORY_DANGEROUS_CONTENT",
      "threshold": "BLOCK_MEDIUM_AND_ABOVE",
      "method": "PROBABILITY"
    }
  ],
  "generationConfig": {
    "responseModalities": ["TEXT", "IMAGE"],
    "candidateCount": 1,
    "mediaResolution": "MEDIA_RESOLUTION_HIGH",
    "imageConfig": {
      "aspectRatio": "16:9",
      "imageSize": "2K",
      "background": "OPAQUE",
      "task": "TASK_UNSPECIFIED",
      "imageOutputOptions": {
        "mimeType": "image/jpeg",
        "compressionQuality": 90
      },
      "personGeneration": "ALLOW_ADULT",
      "prominentPeople": "ALLOW_PROMINENT_PEOPLE"
    },
    "thinkingConfig": {
      "thinkingLevel": "MEDIUM",
      "includeThoughts": false
    }
  },
  "outputConfig": {
    "outputUriPrefix": "gs://my-output-bucket/generated/"
  }
}
```

#### 示例 B：Nano Banana 3 硬二值掩码局部编辑（`BASE_IMAGE` + `MASK`）
> 硬掩码编辑不可传 `systemInstruction`、不可设 `imageSize: "4K"|"8K"`，输出像素宽高自动严格等于 `BASE_IMAGE`（若需 2K 细节请直接传入 2K 分辨率的 `BASE_IMAGE` 与同尺寸无损二值 PNG `MASK`；同轮附带额外参考图时必须显式标记 `BASE_IMAGE`）。

```json
{
  "contents": [
    {
      "role": "user",
      "parts": [
        {
          "inlineData": {
            "mimeType": "image/png",
            "data": "<OPAQUE_BASE_IMAGE_PNG_B64>"
          },
          "imageMetadata": {
            "referenceType": "BASE_IMAGE"
          }
        },
        {
          "inlineData": {
            "mimeType": "image/png",
            "data": "<LOSSLESS_BINARY_MASK_PNG_B64>"
          },
          "imageMetadata": {
            "referenceType": "MASK"
          }
        },
        {
          "fileData": {
            "mimeType": "image/jpeg",
            "fileUri": "gs://my-bucket/terracotta-texture-ref.jpg"
          }
        },
        {
          "text": "Replace the cracked blue mug inside the white masked region with a matte terracotta ceramic mug matching the reference texture."
        }
      ]
    }
  ],
  "generationConfig": {
    "responseModalities": ["TEXT", "IMAGE"],
    "thinkingConfig": {
      "thinkingLevel": "MEDIUM",
      "includeThoughts": false
    },
    "imageConfig": {
      "imageOutputOptions": {
        "mimeType": "image/png"
      }
    }
  }
}
```

---

### 5.3.3 全量请求参数逐层明细

#### A. 顶层字段与 `contents` / `Part` 结构

| 参数路径 | 类型 | 必填 | 默认值 | 说明与逐模型差异 |
| :--- | :--- | :--- | :--- | :--- |
| `contents[]` | `Content[]` | 是 | - | 对话历史数组，每项含 `role`（`"user"` / `"model"`，单轮可省略）与 `parts[]`。 |
| `contents[].parts[].text` | `string` | 条件 | - | 文本提示词或编辑指令。<br>**特殊规则**：Nano Banana 3 执行 `imageConfig.task = "UPSCALE"` 直接超分时**禁止传入非空文本**（传文本报 HTTP 400）。 |
| `contents[].parts[].inlineData` | `Blob` | 条件 | - | 内联多模态输入对象：`mimeType`（`string`）、`data`（Base64 字符串）、可选 `displayName`（`string`）。<br>支持输入图像 MIME：`image/png`、`image/jpeg`、`image/webp`、`image/heic`、`image/heif`（Gemini API 另含 `gif`/`avif`）。<br>支持输入视频（**`gemini-nano-banana-3` / `2.1` / `3.1-flash-image` / `3.1-flash-lite-image`** 明确支持，最多 10 个视频或 1 个 YouTube URL；注：`gemini-3-pro-image` 在两平台官方模型规格卡均标注 `Video: Not supported`，视频生图请使用上述 4 款模型）：`video/mp4`, `video/webm`, `video/quicktime`, `video/mpeg`, `video/x-flv`, `video/wmv`, `video/3gpp` 等。<br>单 inline part 上限：云端 Gemini 3 / NB 2–3 模型为 **256 MB**（`generateContent` 压缩总请求上限 **500 MiB**，控制台直传内联上限 7 MiB）；**Vertex AI `gemini-2.5-flash-image` 单图 inline 上限严格为 7 MB**。 |
| `contents[].parts[].fileData` | `FileData` | 条件 | - | URI 媒体引用：`mimeType`（`string`）、`fileUri`（Gemini API Files API URI；云端 Gemini 3 / NB 2–3 模型 `gs://` 单文件最大 **`2 GiB - 500 KiB`**、公开 HTTP(S) URL 最大 **15 MiB**；**Vertex AI `gemini-2.5-flash-image` 的 `gs://` 单图上限为 30 MB**）。<br>注意：`gemini-3-pro-image` 通过 HTTP(S) URL 传图限 10 张，14 张需用 `gs://` 或 `inlineData`。 |
| `contents[].parts[].mediaResolution` | `PartMediaResolution` | 否 | 继承全局 `generationConfig.mediaResolution` | 单 part 级输入媒体采样分辨率覆写对象，格式 `{"level": "MEDIA_RESOLUTION_LOW" \| "MEDIA_RESOLUTION_MEDIUM" \| "MEDIA_RESOLUTION_HIGH" \| "MEDIA_RESOLUTION_ULTRA_HIGH", "numTokens": <可选 integer>}`（Gemini 3+ / Nano Banana 2–3 支持；在 Gemini Developer API **稳定版 `v1` 与 `v1beta`** 以及 Vertex AI `v1` 均已开放）。<br>**关键作用域限制**：**`MEDIA_RESOLUTION_ULTRA_HIGH`（NB3 单图 2,240 tokens）在双平台均严格仅限此单 part 级字段设置**，顶层 `generationConfig.mediaResolution` 不接受 `ULTRA_HIGH`！可在同一请求中为关键底图设 `HIGH`/`ULTRA_HIGH`、为辅助参考图设 `LOW`/`MEDIUM` 以精细控制输入 token 成本。 |
| `contents[].parts[].thought` | `boolean` | 否 | `false` | 响应输出标记该 part 为内部思考内容（文本摘要或中间构思草图）；多轮历史回传时思考 part 无签名。 |
| `contents[].parts[].thoughtSignature` | `string` (bytes) | 多轮必填 | - | **多轮编辑核心机制（Thought Signature）**：模型思考链加密上下文签名。<br>1. 响应中**所有非思考的图像 `inlineData` / `fileData` part** 均带有 `thoughtSignature`；思考之后首个文本 part 亦带签名；`thought: true` 的草图不带签名。<br>2. 手动维护 REST 多轮编辑历史时，**必须原样把模型响应中的 `thoughtSignature` 回传**，缺失会导致报错（`MISSING_THOUGHT_SIGNATURE` 或 400）或丢失编辑一致性（使用官方 `google-genai` SDK `chats` 会自动透传）。<br>3. **跨模型不兼容**：`gemini-nano-banana-3` 的 `thoughtSignature` 不可传给早期 Gemini 图像模型，反之亦然。 |
| `contents[].parts[].imageMetadata` | `ImageMetadata` | 否 | - | **仅 `gemini-nano-banana-3` 支持（Gemini API 需 `v1beta`，Vertex AI `v1` 直接支持）**。用于硬二值掩码编辑，仅对图像 part 有效：<br>- `referenceType`: 枚举 `REFERENCE_TYPE_UNSPECIFIED`（默认，无掩码角色）、`BASE_IMAGE`（待编辑底图，每轮最多 1 张，必须**完全不透明**——含透明像素报 400，面积约 512×512 ~ 0.26 MP 至 2K ~ 4.2 MP，比例 1:8–8:1）、`MASK`（二值掩码 PNG，每轮仅 1 张，**必须无损 `image/png`**，JPEG 或纯 Alpha 掩码报 400；必须与 EXIF 校正后的 `BASE_IMAGE` 像素宽高严格一致；白色像素 `>127` 可编辑、黑色像素 `<=127` 强烈保留原区域并在边界做自然柔化过渡，且至少包含 1 个白像素，全黑掩码报 400）。<br>- **标记与尺寸锁定规则**：仅传 1 张未标记图像 + `MASK` 时自动将其识别为底图，但当随 `MASK` 传入 **≥ 2 张非掩码图**时**必须显式标记 `BASE_IMAGE`**（否则报 400）；单独传 `BASE_IMAGE` 而不传 `MASK` 报 400。输出尺寸始终锁定为 `BASE_IMAGE` 原始尺寸（传 `imageSize: "4K"\|"8K"` 报 HTTP 400，传 `"1K"`/`"2K"`/自定义 `WxH`/`aspectRatio` 被忽略）。<br>- **互斥禁令（HTTP 400）**：不可与 **`systemInstruction`**、`task = "UPSCALE"` / `"SVG_LAYERING"` 或非图像媒体（视频、PDF）同传。 |
| `contents[].parts[].videoMetadata` | `VideoMetadata` | 否 | - | 视频截断与抽帧控制：`startOffset`、`endOffset`、`fps`（范围 `(0.0, 24.0]`，默认 1.0）、`contentLayers`（`FRAMES`/`AUDIO`/`TRANSCRIPT`）。注：生图模型不使用视频音轨。 |
| `systemInstruction` | `Content` | 否 | - | 系统级指令（结构同 `Content`，支持设定固定风格/角色规范/品牌调性）。<br>**注意**：Nano Banana 3 执行 `task = "UPSCALE"` **或硬二值掩码编辑（`BASE_IMAGE` / `MASK`）**时均禁止传 `systemInstruction`（报 HTTP 400）。 |
| `outputConfig.outputUriPrefix` | `string` | 否 | - | **仅 Vertex AI / Gemini Platform 支持**（SDK：`generation_output_config=GenerationOutputConfig(output_uri_prefix=...)`，要求 `google-genai >= 2.32.0`）。格式 `gs://BUCKET/PREFIX/`。支持 NB3、NB2.1、3.1 Flash、3.1 Flash Lite、3 Pro。<br>**IAM 主体区分**：直写输出桶**仅校验调用方主体**的 `roles/storage.objectCreator`（绝不通过平台服务代理写入）；而后续多轮会话通过 `fileData.fileUri` 回读该图像（或读取任意输入桶图像）时，`generateContent` **仅校验调用项目 Gemini 平台服务代理（Service Agent）**的 `roles/storage.objectViewer`。<br>**强烈建议 4K/8K 生产任务开启**，避免 8K RGBA PNG（80–155 MB）走 inline base64 导致 503 超时。 |
| `serviceTier`（REST 亦兼容 `service_tier`） | `string` enum | 否 | `"unspecified"`（等效 `"standard"`） | **仅 Gemini Developer API 请求体定义的协议字段**：枚举含 `"unspecified"`、`"standard"`、`"flex"`、`"priority"`。**注意：当前 Dev API 全部 6 款 Nano Banana 生图模型卡均将 `Flex` 与 `Priority` 标为 `Not supported`（仅纯文本/多模态语言模型开放）**，生图在 Dev API 请保持默认 `"standard"` 或改用 5 折异步 Batch API。<br>注：Vertex AI 的生图 Flex（3.1 Flash / 3.1 Flash Lite / 3 Pro，5 折，仅 `global` 端点）/ Priority（5 款 Gemini 3 / NB 2–3 模型）PayGo 不传此 JSON 字段，而是通过 HTTP 请求头 **`X-Vertex-AI-LLM-Shared-Request-Type`** 控制（实际流量类型反映在响应 `usageMetadata.trafficType`）。 |
| `store` | `boolean` | 否 | 项目策略相关 | **仅 Gemini Developer API 请求体支持**：单请求级日志持久化开关（设为 `false` 可不为当前 `generateContent` 请求留存项目日志；注意若启用了 `googleSearch` Grounding 则仍受 30 天合规留存条款约束，见 §5.3.3.F）。 |
| `labels` | `map<string, string>` | 否 | - | **双平台通用自定义计费与审计标签**：用户自定义键值元数据（键须以字母开头，键/值最长 63 字符，仅限小写字母、数字、`_`、`-` 及国际字符），用于成本归集与账单报表。 |
| `modelArmorConfig` | `ModelArmorConfig` | 否 | - | **仅 Vertex AI / Gemini Platform 支持**：配置 Google Cloud Model Armor 模板（`promptTemplateName` / `responseTemplateName`）清洗和拦截提示词与响应。**严格互斥：传入 `modelArmorConfig` 时禁止同时传入 `safetySettings`（同传返回 HTTP 400）**。 |

##### 参考图数量与角色/物体上限逐模型对比

| 模型 | 单次最大参考图总数 | 人物一致性参考图上限 | 高保真物体参考图上限 | 风格参考图上限 |
| :--- | :--- | :--- | :--- | :--- |
| `gemini-nano-banana-3` | 建议最多 **14 张**（`UPSCALE` 与 Studio 硬限 14） | 最多 **4 张** | 最多 **10 张** | 不单独区分（计入总参考图） |
| `gemini-nano-banana-2.1` | 最多 **14 张** | 最多 **4 张** | 最多 **10 张** | 不单独区分 |
| `gemini-3.1-flash-image` | 最多 **14 张** | 最多 **4 张** | 最多 **10 张** | 不单独区分 |
| `gemini-3.1-flash-lite-image` | 最多 **14 张**（非多图融合优化模型） | 基础对齐 | 基础对齐 | 不单独区分 |
| `gemini-3-pro-image` | 最多 **14 张**（HTTP/HTTPS URL 方式限 10 张） | 最多 **5 张** | 最多 **6 张** | 最多 **3 张** |
| `gemini-2.5-flash-image` | 最佳最多 **3 张** | 合计 ≤ 3 张 | 合计 ≤ 3 张 | 合计 ≤ 3 张 |

> **官方原文档参考图张数勘误提示**：① AI Studio 生图指南文末 Limitations 曾误写 `gemini-3-pro-image supports 5 images with high fidelity`，系将“最多 5 张角色图”误写为高保真总上限，实际应以同页细分表 **6 张高保真物体 + 5 张角色 + 3 张风格 = 14 张** 为准；② 官方文档中 `gemini-nano-banana-3` 的人物合照示例代码误传了 5 张人物图（`person1`–`person5`），系从 `3-pro-image` 迁移代码时漏改，NB3 / NB2.1 / 3.1 Flash 角色一致性上限严格为 **4 张**（搭配最多 10 张高保真物体图 = 14 张）。

---

#### B. `generationConfig` 核心参数

| 参数路径 | 类型 | 必填 | 默认值 | 说明与逐模型差异 |
| :--- | :--- | :--- | :--- | :--- |
| `responseModalities[]` | `string[]` | 否 | `["TEXT", "IMAGE"]` | 合法值：`["TEXT", "IMAGE"]`（图文混排或伴随文字说明）或 `["IMAGE"]`（纯出图，无文字）。<br>必须包含 `"IMAGE"`；仅传 `["TEXT"]` 在生图模型上会返回 HTTP 400（历史已下线的 `gemini-2.0-flash-*-image-generation` 强制必须同时传 `["TEXT", "IMAGE"]`）。 |
| `candidateCount` | `integer` | 否 | `1` | 返回候选数量。所有当前生图模型默认并通常固定为 `1`。 |
| `mediaResolution` | `string` (enum) | 否 | 模型相关 | 全局默认输入媒体采样 token 分辨率（双平台 `v1` 均已支持）：**顶层仅接受 `MEDIA_RESOLUTION_UNSPECIFIED`、`MEDIA_RESOLUTION_LOW`、`MEDIA_RESOLUTION_MEDIUM`、`MEDIA_RESOLUTION_HIGH` 四种枚举**；**`MEDIA_RESOLUTION_ULTRA_HIGH`（2,240 tokens）在双平台均不支持在顶层设置，必须通过单 part 级 `contents[].parts[].mediaResolution.level` 指定**。<br>- **单图输入默认 Token 逐模型差异**：`NB3 / NB2.1 / 3.1 Flash / 3.1 Flash Lite` 默认每张输入图 **1,120 tokens**（NB3 各档：`LOW`=70、`MEDIUM`=280、`HIGH`=1,120、单 part `ULTRA_HIGH`=2,240；注：通用 Gemini 3/4 文档中图像 `LOW`/`MEDIUM` 为 280/560，NB3 按其模型卡专属档位计费）；**`gemini-3-pro-image` 默认每张输入图仅 560 tokens（USD 0.00112）**。<br>- **视频与 PDF**：视频每秒 1 帧（NB3 与通用 Gemini 3 均为 `LOW/MEDIUM`=70 默认、`HIGH`/单 part `ULTRA_HIGH`=280）；PDF 在 **NB3 上按图像输入模态每页固定计 1,120 tokens**（通用 Gemini 3 模型在 `UNSPECIFIED` 下为 560，显式设 `LOW/MEDIUM/HIGH` 为 `280/560/1,120 + Native Text`）。 |
| `temperature` | `number` | 否 | `1.0` | 范围 `[0.0, 2.0]`。<br>**重大模型差异**：`gemini-nano-banana-3` 与 `gemini-nano-banana-2.1` **在 `generateContent`（及 Cloud 全端点）不支持此参数，传入直接返回 HTTP 400 `INVALID_ARGUMENT`**（Dev API Interactions 指南亦将其列为已弃用、不影响扩散采样）——使用通用 LLM 框架/网关时**务必显式剔除默认注入的 `temperature`**！仅 `gemini-2.5-flash-image`、`gemini-3-pro-image`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image` 支持。 |
| `topP` | `number` | 否 | `0.95` | 范围 `[0.0, 1.0]`。**`gemini-nano-banana-3` 与 `gemini-nano-banana-2.1` 传入报 HTTP 400**。 |
| `topK` | `integer` | 否 | 模型相关 | `gemini-2.5-flash-image` / `gemini-3-pro-image` 固定为 64；**`gemini-nano-banana-3` 与 `gemini-nano-banana-2.1` 传入报 HTTP 400**。 |
| `seed` | `integer` | 否 | 随机 | 采样随机种子。**`gemini-nano-banana-3` 与 `gemini-nano-banana-2.1` 传入报 HTTP 400**。 |
| `maxOutputTokens` | `integer` | 否 | 省略 | **官方严正警示**：所有 Nano Banana 生图模型**均不支持 `maxOutputTokens`**！该参数不会限制图像 token 计费，强行设置会导致请求失败或生成截断，请始终省略。 |
| `responseMimeType` / `responseSchema` / `responseJsonSchema` / `logprobs` / `responseLogprobs` | - | - | - | 均不支持（NB3 传入直接返回 HTTP 400）。 |

---

#### C. `generationConfig.imageConfig` 全量字段详解

| 参数名 | REST JSON 路径 | 适用平台 | 类型 / 合法枚举值 | 逐模型支持与行为细则 |
| :--- | :--- | :--- | :--- | :--- |
| **`aspectRatio`** | `generationConfig.imageConfig.aspectRatio` | Gemini API & Vertex AI | `string`：<br>**标准 10 比例**：`"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`, `"21:9"`<br>**扩展超宽/超长 4 比例**：`"1:4"`, `"4:1"`, `"1:8"`, `"8:1"` | - **14 比例全支持**：`gemini-nano-banana-3`、`gemini-nano-banana-2.1`、`gemini-3.1-flash-image`、`gemini-3.1-flash-lite-image`（以及云端 GA `gemini-3-pro-image` 规格卡）。<br>- **10 比例**：`gemini-2.5-flash-image`（以及 Gemini API `gemini-3-pro-image` 像素表）。<br>- **省略行为**：文生图时，早期模型默认 `1:1` 或匹配输入图；NB3 会从提示词推断（未指定则回退 `16:9`），小幅局部编辑保留原图比例。<br>- **互斥与错误**：传未列举比例（如 `"2:1"`）报 HTTP 400（可在 prompt 文本描述 `1:8`–`8:1` 间任意比例）；NB3 中与自定义 `WIDTHxHEIGHT` 及 `task = "UPSCALE"` **互斥**（同传报 400）；硬掩码编辑时忽略调用方 `aspectRatio` 并锁定 `BASE_IMAGE` 尺寸。 |
| **`imageSize`** | `generationConfig.imageConfig.imageSize` | Gemini API & Vertex AI | `string`（**严格区分大小写，`K` 必须大写，`512` 无后缀**）：<br>- `"512"`（即 0.5K，不可写 `"512px"` 或 `"0.5k"`）<br>- `"1K"`（默认；`UPSCALE`/`SVG_LAYERING` 默认 `"2K"`）<br>- `"2K"`<br>- `"4K"`<br>- `"8K"`<br>- 自定义 `"WIDTHxHEIGHT"`（如 `"1920x1080"`，**仅 Vertex AI / Cloud Gemini Platform 支持**） | - **`gemini-nano-banana-3`**：`"1K"`(默认)、`"2K"`、`"4K"`、`"8K"`（~67 MP，面积等效 8192×8192）、**自定义 `"WIDTHxHEIGHT"`**（**仅 Vertex AI / Cloud Gemini Platform 支持**——即 `generateContent` `v1` 的 `generationConfig.imageConfig.imageSize` 与 Cloud Interactions `v1beta1` 的 `generation_config.image_config.image_size`；**Gemini Developer API 含 Interactions API 在内均不支持自定义 `"WIDTHxHEIGHT"`**，且双端 `response_format.image_size` 仅接受预设档位枚举 `"512"\|"1K"\|"2K"\|"4K"\|"8K"`；合法面积约 512×512 ~ 0.26 MP 至 2048×2048 ~ 4.2 MP，比例 1:8–8:1；与 `aspectRatio` 互斥；≤1 MP 计 1,120 tokens，>1 MP 至 4.2 MP 计 1,680 tokens）。**不支持 `"512"`**。硬掩码编辑下传 `"4K"`/`"8K"` 报 HTTP 400，传 `"1K"`/`"2K"`/`WxH` 被忽略。<br>- **`gemini-nano-banana-2.1`**：`"1K"`(默认)、`"2K"`、`"4K"`（不支持 `"512"`/`"8K"`）。<br>- **`gemini-3.1-flash-image`**：**`"512"`**、`"1K"`(默认)、`"2K"`、`"4K"`（唯一支持 `512` / 0.5K 的模型）。<br>- **`gemini-3.1-flash-lite-image`**：**仅 `"1K"`**（`2K`/`4K` 不支持）。<br>- **`gemini-3-pro-image`**：`"1K"`(默认)、`"2K"`、`"4K"`。<br>- **`gemini-2.5-flash-image`**：固定 1K，不支持切换 `imageSize`。 |
| **`background`** | `generationConfig.imageConfig.background` | Gemini API (`v1beta`) & Vertex AI (`v1`) | `string` enum：<br>- `"BACKGROUND_UNSPECIFIED"`（同 `AUTO`）<br>- `"AUTO"`（默认）<br>- `"TRANSPARENT"`（强制原生 RGBA PNG 透明底）<br>- `"OPAQUE"`（强制不透明底，即使输入是 RGBA） | **仅 `gemini-nano-banana-3` 支持**。<br>- 当输出 MIME 未指定时：`"TRANSPARENT"`（或 `"AUTO"` 判定透明）自动输出 `image/png`；不透明输出自动返回 `image/jpeg`。<br>- **`"TRANSPARENT"` 搭配 `image/jpeg` 直接返回 HTTP 400 `INVALID_ARGUMENT`**。<br>- 图层分解任务（3–6 层）时务必省略或设 `"AUTO"`，切勿设 `"TRANSPARENT"`（否则连底图 Layer 0 也会被强制镂空）。<br>- **安全过滤特性**：官方提示透明背景 RGBA 输出相比不透明图像可能触发更高的 `IMAGE_SAFETY` 与 `IMAGE_RECITATION` 拦截率；提示词中切勿出现 `checkerboard` / `white background`（含否定词 `no white background`），以免模型把棋盘格画入背景。 |
| **`task`** | `generationConfig.imageConfig.task` | Gemini API (`v1beta`) & Vertex AI (`v1`) | `string` enum：<br>- `"TASK_UNSPECIFIED"`（默认，自动决策）<br>- `"UPSCALE"`（原生直接超分）<br>- `"SVG_LAYERING"`（可编辑分层 SVG 生成） | **仅 `gemini-nano-banana-3` 支持**。<br>**`UPSCALE` 规则**：<br>1. 仅支持 1–14 张纯图像输入，或**多轮免重传直超上一轮生成图**（让 `contents` 直接以上一轮带 `thoughtSignature` 的 `role: "model"` 消息结尾、省略末尾 `user` turn 或仅传空白文本 part，最多回溯 1 轮；注意传空数组 `parts: []` 会报 400）。禁用任何非空文本、`aspectRatio`、`systemInstruction`、Tools、视频/PDF、`BASE_IMAGE`/`MASK` 掩码，否则报 400。<br>2. `imageSize` 仅接受 `"2K"`(默认)、`"4K"`、`"8K"`（`"1K"`/`"512"`/自定义 `WxH` 报 400）。<br>3. 输入边长 16–16,384 px，总面积 ≤ 67.1 MP，比例 1:8–8:1；**直超 `8K` 要求输入 ≥ 2K 级（>2.1 MP / >2,048 个 32×32 patch 或长边 ≥ 4,096 px）**，小图（含 `1920x1080`）须先超 `2K` 再超 `8K`。<br>4. **小图缩放与按实计费**：请求 `"4K"` 时对 `≤2,048` patch 的小图执行 4× 放大（如 `512x512` 输出 `2048x2048` 并**按实际 `2K` 档 1,680 tokens 计费**），对 `>2,048` patch 的图执行 2× 放大至 `4096x4096`（计 4K 3,780 tokens）；另加每张输入图 1,120 input tokens；忽略 `thinkingLevel` 且思考 0 计费。<br>**`SVG_LAYERING` 规则**：<br>1. 仅单轮请求（建议超时 ≥ 300 秒），不支持多轮对话、Tools、硬掩码；默认 `2K`，支持 `1K`/`2K`/自定义 `WxH`（自定义 `WxH` 仅限 Vertex AI；嵌入式光栅层上限 2K，请求 4K/8K 仅超分扁平 PNG 预览图）。<br>2. **I2SVG 格式与回退**：图转 SVG（I2SVG）输入仅接受 `PNG / JPEG / WebP`，传 `GIF` 等其他格式或 SVG 组装失败时会**省略 `image/svg+xml` part、仅回退返回扁平 PNG 预览图**；正常按 **`[image/svg+xml, image/png]`** 严格顺序返回。<br>3. **分层计费**：SVG 内每个**当前轮新生成的嵌入式光栅层**按其分辨率档位计输出图像 token；**扁平合成 `image/png` 预览图始终免费（0 image tokens，含回退场景）**；未修改输入图与纯矢量 SVG 计 0 image tokens；SVG XML 代码按文本/思考 token 计费。 |
| **`imageOutputOptions`**<br>（SDK 别名：`output_mime_type` / `output_compression_quality` 或 `image_output_options`） | `generationConfig.imageConfig.imageOutputOptions.mimeType`<br>`generationConfig.imageConfig.imageOutputOptions.compressionQuality` | **仅 Vertex AI / Gemini Platform REST**（注：Gemini API 用 `responseFormat.image.mimeType` 或 Interactions API `response_format.mime_type`） | - `mimeType`: `"image/png"` \| `"image/jpeg"`（`image/webp` 报 HTTP 400）<br>- `compressionQuality`: `integer` (`0`–`100`)，仅 JPEG 有效 | 在 `google-genai` SDK 中既可传扁平字段 `output_mime_type` / `output_compression_quality`，亦可在新版 SDK 传嵌套对象 `image_output_options=ImageConfigImageOutputOptions(mime_type=..., compression_quality=...)`；二者均仅对 Vertex AI 后端生效，在 Gemini Developer API `imageConfig` 下不受支持。 |
| **`personGeneration`** | `generationConfig.imageConfig.personGeneration` | **仅 Vertex AI / Gemini Platform** | `string` enum：<br>- `"PERSON_GENERATION_UNSPECIFIED"`<br>- `"ALLOW_ALL"`（允许成人与儿童）<br>- `"ALLOW_ADULT"`（仅允许成人）<br>- `"ALLOW_NONE"`（禁止生成人物） | Gemini Developer API `generateContent` 不支持该字段；Vertex AI 上 **`gemini-2.5-flash-image` 亦不支持 `personGeneration`**（仅 5 款 Gemini 3 / NB 2–3 生图模型支持）。<br>Python SDK 注意：在 `types.ImageConfig` 中设置禁止人物时，官方建议传字符串字面量 `person_generation="ALLOW_NONE"`。 |
| **`prominentPeople`** | `generationConfig.imageConfig.prominentPeople` | **仅 Vertex AI / Gemini Platform** | `string` enum：<br>- `"PROMINENT_PEOPLE_UNSPECIFIED"`（默认允许）<br>- `"ALLOW_PROMINENT_PEOPLE"`<br>- `"BLOCK_PROMINENT_PEOPLE"` | 控制是否允许生成公众人物/名人。与 `personGeneration` 同用时，**`personGeneration` 优先级更高**（例如设 `ALLOW_NONE` 会覆盖 `ALLOW_PROMINENT_PEOPLE`）。Gemini Developer API 不支持。 |

> **补充 — Gemini Developer API `v1` vs `v1beta` 的 `generationConfig.responseFormat.image` 边界**：  
> 在 Gemini Developer API REST Discovery 中，`generationConfig.responseFormat.image`（`ImageResponseFormat`）自 **`v1`** 起已存在，但存在版本枚举差异：
> - `mimeType`：**`v1` 仅支持 `MIME_TYPE_UNSPECIFIED` | `IMAGE_JPEG`**；若需指定 **`IMAGE_PNG` 则必须调用 `v1beta`**！
> - `delivery`：`DELIVERY_UNSPECIFIED` | `INLINE` | `URI`
> - `aspectRatio`：`ASPECT_RATIO_ONE_BY_ONE` / `TWO_BY_THREE` / `THREE_BY_TWO` / `THREE_BY_FOUR` / `FOUR_BY_THREE` / `FOUR_BY_FIVE` / `FIVE_BY_FOUR` / `NINE_BY_SIXTEEN` / `SIXTEEN_BY_NINE` / `TWENTY_ONE_BY_NINE` / `ONE_BY_EIGHT` / `EIGHT_BY_ONE` / `ONE_BY_FOUR` / `FOUR_BY_ONE`
> - `imageSize`：仅接受预设档位枚举 `IMAGE_SIZE_FIVE_TWELVE` | `IMAGE_SIZE_ONE_K` | `IMAGE_SIZE_TWO_K` | `IMAGE_SIZE_FOUR_K`（**不支持自定义 `"WIDTHxHEIGHT"`**，且枚举上限为 `FOUR_K`；请求 `8K` 请使用 `imageConfig.imageSize: "8K"` 或 `/v1beta/interactions` 的 `response_format.image_size: "8K"`）

---

#### D. 各模型精确输出分辨率与 Token 消耗对照表

##### 1. `gemini-nano-banana-3`（Nano Banana 3 — 14 比例 × 1K/2K/4K/8K）
> 1K = 1,120 tokens | 2K = 1,680 tokens | 4K = 3,780 tokens | 8K = 11,340 tokens（按像素面积而非 UHD 定义，8K ≈ 63.4–67.1 MP）

| 比例 | 1K (WxH) | 2K (WxH) | 4K (WxH) | 8K (WxH) |
| :--- | :--- | :--- | :--- | :--- |
| `1:1` | `1024x1024` | `2048x2048` | `4096x4096` | `8192x8192` |
| `1:4` / `4:1` | `512x2048` / `2048x512` | `1024x4096` / `4096x1024` | `2048x8192` / `8192x2048` | `4096x16384` / `16384x4096` |
| `1:8` / `8:1` | `352x2816` / `2816x352` | `704x5632` / `5632x704` | `1408x11264` / `11264x1408` | `2816x22528` / `22528x2816` |
| `2:3` / `3:2` | `832x1248` / `1248x832` | `1664x2496` / `2496x1664` | `3328x4992` / `4992x3328` | `6656x9984` / `9984x6656` |
| `3:4` / `4:3` | `864x1152` / `1152x864` | `1752x2336` / `2336x1752` | `3504x4672` / `4672x3504` | `7008x9344` / `9344x7008` |
| `4:5` / `5:4` | `895x1120` / `1120x895` | `1817x2272` / `2272x1817` | `3634x4544` / `4544x3634` | `7268x9088` / `9088x7268` |
| `9:16` / `16:9` | `756x1344` / `1344x756` | `1530x2720` / `2720x1530` | `3060x5440` / `5440x3060` | `6120x10880` / `10880x6120` |
| `21:9` | `1493x640` | `3061x1312` | `6122x2624` | `12244x5248` |

> **注（官方离散网格实测值）**：表中 `4:5` / `5:4` 1K 的 `895x1120` / `1120x895`（及 `21:9` 1K `1493x640` 等非整偶数边长）均为 Google 官方规格文档公布的实际离散网格像素值，并非笔误，客户端做输出尺寸校验时请勿强行按偶数或理想整比拦截。

##### 2. `gemini-nano-banana-2.1` & `gemini-3.1-flash-image`（14 比例；仅 3.1 Flash 支持 512/0.5K）
> 0.5K（仅 `3.1-flash-image`）= 747 tokens | 1K = 1,120 tokens | 2K = 1,680 tokens | 4K = `3.1-flash-image`: 2,520 tokens，`NB2.1`: 3,780 tokens

| 比例 | 512 / 0.5K（仅 3.1 Flash） | 1K (WxH) | 2K (WxH) | 4K (WxH) |
| :--- | :--- | :--- | :--- | :--- |
| `1:1` | `512x512` | `1024x1024` | `2048x2048` | `4096x4096` |
| `1:4` / `4:1` | `256x1024` / `1024x256` | `512x2048` / `2048x512` | `1024x4096` / `4096x1024` | `2048x8192` / `8192x2048` |
| `1:8` / `8:1` | `192x1536` / `1536x192` | `384x3072` / `3072x384` | `768x6144` / `6144x768` | `1536x12288` / `12288x1536` |
| `2:3` / `3:2` | `424x632` / `632x424` | `848x1264` / `1264x848` | `1696x2528` / `2528x1696` | `3392x5056` / `5056x3392` |
| `3:4` / `4:3` | `448x600` / `600x448` | `896x1200` / `1200x896` | `1792x2400` / `2400x1792` | `3584x4800` / `4800x3584` |
| `4:5` / `5:4` | `464x576` / `576x464` | `928x1152` / `1152x928` | `1856x2304` / `2304x1856` | `3712x4608` / `4608x3712` |
| `9:16` / `16:9` | `384x688` / `688x384` | `768x1376` / `1376x768` | `1536x2752` / `2752x1536` | `3072x5504` / `5504x3072` |
| `21:9` | `792x336`* | `1584x672` | `3168x1344` | `6336x2688` |

> **\*注（`21:9` 在 `512`/0.5K 档位的官方原表笔误勘误）**：该表全部 14 种比例在 `512`、`1K`、`2K`、`4K` 四档间严格遵循精确 2 倍缩放规律（`512` 档面积统一为 ~0.26–0.29 MP），同行 `21:9` 的 `1K` 为 `1584x672`，折半应为 **`792x336`**（`2.357:1 ≈ 21:9`，`0.266 MP`）。AI Studio 网页原表误将高度 `672` 除以 4 印作 `792x168`（比例畸变为 `4.71:1`、面积仅 `0.133 MP`），客户端切勿按 `792x168` 硬编码校验输出宽高。

##### 3. `gemini-3-pro-image`（Nano Banana Pro）与 `gemini-2.5-flash-image`（Nano Banana 初代）
- **`gemini-3-pro-image`**：像素尺寸与上表 `1:1`–`21:9` 的 1K/2K/4K 一致；Token 消耗为 **1K = 1,120 tokens、2K = 1,120 tokens（1K 与 2K 同价！）、4K = 2,000 tokens**。
- **`gemini-3.1-flash-lite-image`**：仅 1K（1,120 tokens），支持上述 14 种比例。
- **`gemini-2.5-flash-image`（仅 1K，统一 1,290 tokens/张）**：`1:1` (`1024x1024`)、`2:3` (`832x1248`)、`3:2` (`1248x832`)、`3:4` (`864x1184`)、`4:3` (`1184x864`)、`4:5` (`896x1152`)、`5:4` (`1152x896`)、`9:16` (`768x1344`)、`16:9` (`1344x768`)、`21:9` (`1536x672`)。

---

#### E. `generationConfig.thinkingConfig`（视觉思考生图）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `thinkingLevel` | `string` enum | 合法枚举（REST 大写，SDK 大小写兼容）：`THINKING_LEVEL_UNSPECIFIED`、`MINIMAL`、`LOW`、`MEDIUM`、`HIGH`、`XHIGH`（各生图模型仅支持特定子集，见下表）。推荐用于所有 Gemini 3 / Nano Banana 思考生图模型。 |
| `includeThoughts` | `boolean` | 是否在 `candidates[].content.parts[]` 中返回带 `"thought": true` 的中间思考过程（文本思路或若干张中间构图测试草图——注：AI Studio 文档正文字面写“最多 2 张”，但同页多图教程 JSON 响应示例实含 **3 张** `"thought": true` 图像，且最终成图为独立的非 `thought` 图像 part，切勿按固定张数或“取最后一张 thought 图”解析）。**计费规则**：中间构图草图本身不重复按最终输出图像档位收图像费，但无论 `includeThoughts` 设为 `true` 还是 `false`，思考过程都会执行且全程产生的 `thoughtsTokenCount` 一律按思考/文本输出费率计费。NB3 仅返回文本思考摘要（不生成中间思考图），且默认 `false`；`gemini-3-pro-image` 默认 `true` 并会输出中间思考草图。 |
| `thinkingBudget` | `integer` | Gemini 2.5 遗留的 Token 预算控制字段；在 Gemini 3+ 图像模型中已弃用，请改用 `thinkingLevel`，**不可与 `thinkingLevel` 同时传入**（否则报 HTTP 400）。 |

**逐模型 Thinking 能力矩阵**：

| 模型 | 是否支持 Thinking | 可配置 `thinkingLevel` 合法值 | 默认级别 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| `gemini-nano-banana-3` | 是（不可彻底关闭） | `MINIMAL`, `MEDIUM`, `HIGH` | **`MEDIUM`** | `includeThoughts` 默认 `false`；`task="UPSCALE"` 忽略该项且 0 思考计费 |
| `gemini-nano-banana-2.1` | 是（不可彻底关闭） | `MINIMAL`, `MEDIUM`, `HIGH` | **`MEDIUM`** | 复杂版面建议 `HIGH` |
| `gemini-3.1-flash-image` | 是 | `MINIMAL`, `HIGH` | **`MINIMAL`** | 设 `MINIMAL` 最低延迟但并非彻底关闭 |
| `gemini-3.1-flash-lite-image` | 是 | `MINIMAL`, `HIGH` | **`MINIMAL`** | 默认亚 2 秒响应 |
| `gemini-3-pro-image` | 是（**固定 `HIGH`，不可关闭或降级**） | 不可下调（仅可切换 `includeThoughts`） | **`HIGH`** | 默认返回 `thought: true` 中间构图草图 |
| `gemini-2.5-flash-image` | **不支持** | 传入 `thinkingConfig` 报错 | - | - |

---

#### F. `tools`（Google Search 网页与搜图 Grounding）

| 字段路径 | 类型 | 说明 |
| :--- | :--- | :--- |
| `tools[].googleSearch`（REST 亦接受 `google_search`） | `GoogleSearch` | 启用实时 Google 搜索增强生图（如实时天气图表、真实物种/地标外观、近期事件）。 |
| `tools[].googleSearch.searchTypes` | `SearchTypes` | 不传时默认仅开启 Web Search。包含：<br>- `webSearch`: `{}` — 启用网页文本搜索；<br>- `imageSearch`: `{}` — 启用 **Google 图片搜索 Grounding**，将检索到的网络图像作为视觉上下文喂给生图模型（可单独使用或与 `webSearch` 并用）。 |
| `tools[].googleSearch.timeRangeFilter` | `Interval` | 可选，限定搜索结果时间范围：`startTime`（含）、`endTime`（不含），RFC 3339 时间戳，二者必须成对设置。 |

**逐模型 Grounding 支持与合规约束**：
- **Web + Image Search 均支持**：`gemini-nano-banana-3`、`gemini-nano-banana-2.1`、`gemini-3.1-flash-image`（`3.1-flash-image-preview`）。
- **仅支持 Web Search（不支持 Image Search）**：`gemini-3-pro-image`（`3-pro-image-preview`）。
- **完全不支持 Search Grounding**：`gemini-3.1-flash-lite-image`、`gemini-2.5-flash-image`。
- **关键限制**：
  1. **禁止使用 Image Search 搜索人物**（不支持从网络检索真实人物照片进行生图）。
  2. NB3 在 `task = "UPSCALE"` 或 `task = "SVG_LAYERING"` 时不支持启用 Tools（报 HTTP 400）。
  3. **合规展示要求**：使用 Image Search Grounding 必须在界面显著展示包含原图的来源网页链接（landing page `sourceUri`/`uri`，非直链图片），若展示参考图须支持单击直达来源网页，且须按条款渲染 `searchEntryPoint.renderedContent` 搜索建议组件。
  4. **计费与日配额**：Gemini 3 及更新模型在 Paid Tier 共享每月 5,000 次免费 prompts，超出后按 **USD 14 / 1,000 条实际执行的搜索查询（search queries）** 计费——注意**单次 API 请求若在后台并发触发了多条独立搜索词（见 `webSearchQueries[]` / `imageSearchQueries[]`），每一条执行的 query 均独立计费**（检索返回的上下文不额外计输入 token）；Paid Tier 默认每日上限为 **1,500 次 Grounding 请求 / 天**。
  5. **ZDR（零数据留存）强制留存例外警告**：启用 `googleSearch`（Web 或 Image Search Grounding）后，即便处于 Paid Tier、传了 `store: false` 或配置了企业零数据留存，Google 仍会按服务特定条款强制存储提示词、检索结果与生成输出以构建接地响应及用于系统调试——**Gemini Developer API 留存最长 30 天（30 days），Vertex AI / Cloud Gemini Platform 留存最长 3 天（3 days）**，且使用该工具期间无法关闭此存储（此外，通过 Interactions API 调用托管 `Deep Research agent` 亦会强制落盘存储会话及生成图像 **7 天**且不可关闭）。若业务受严格 Zero Data Retention (ZDR) 合规约束，**切勿启用 `googleSearch` 或 `Deep Research agent`**（Cloud 端官方建议改用支持 ZDR 的 **Web Grounding for Enterprise**）。

---

#### G. `safetySettings`（安全过滤配置）

数组 `safetySettings[]`（注：在 Vertex AI 上与顶层 **`modelArmorConfig` 严格互斥**，不可同时传入），每项包含：
- `category`（必填）：
  - **双平台通用类别**：`HARM_CATEGORY_HARASSMENT`、`HARM_CATEGORY_HATE_SPEECH`、`HARM_CATEGORY_SEXUALLY_EXPLICIT`、`HARM_CATEGORY_DANGEROUS_CONTENT` 以及越狱提示词防护 **`HARM_CATEGORY_JAILBREAK`**（双端现均已支持）。
  - **Vertex AI / Gemini Platform 图像专属类别**：额外支持针对生成图像细粒度拦截的 4 个枚举——**`HARM_CATEGORY_IMAGE_HATE`**、**`HARM_CATEGORY_IMAGE_DANGEROUS_CONTENT`**、**`HARM_CATEGORY_IMAGE_HARASSMENT`**、**`HARM_CATEGORY_IMAGE_SEXUALLY_EXPLICIT`**。
  - **弃用提示**：`HARM_CATEGORY_CIVIC_INTEGRITY` 已正式**弃用（Deprecated）**，新集成请勿使用（核心红线如儿童安全 CSAM 始终强制拦截、不可关闭）。
- `threshold`（必填）：`HARM_BLOCK_THRESHOLD_UNSPECIFIED`、`BLOCK_LOW_AND_ABOVE`（最严格）、`BLOCK_MEDIUM_AND_ABOVE`、`BLOCK_ONLY_HIGH`、`BLOCK_NONE`、`OFF`（Gemini 2.5+ 默认各项附加可配置过滤器为 `OFF`）。
- `method`（**仅 Vertex AI 支持**）：`PROBABILITY`（默认，按有害概率拦截）或 `SEVERITY`（同时评估概率与严重度拦截）。

---

## 5.4 Google Imagen 原生接口与全量参数详解

> **停服与迁移提示**：在 Gemini Developer API 中，所有 Imagen 3/4 端点均已于 2025-11 至 2026-08 期间停服；在 Vertex AI 中，Imagen 3/4 常规生成与编辑模型亦已于 **2026-06-30 退役（历史/存量参考）**，仅 `virtual-try-on-001`（GA 至 2027-01-20）与预览版专用接口仍留存文档参考。以下完整记录全部原生 REST 协议与参数规范，便于存量系统维护、协议兼容或迁移映射。

### 5.4.1 端点与鉴权

- **Vertex AI（主力原生平台）**：
  ```http
  POST https://{LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/{LOCATION}/publishers/google/models/{model}:predict
  Authorization: Bearer $(gcloud auth print-access-token)
  Content-Type: application/json; charset=utf-8
  ```
  > 注：`imagen-4.0-upscale-preview` 官方 REST 示例亦使用全局主机名 `https://aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/{REGION}/publishers/google/models/imagen-4.0-upscale-preview:predict`。
- **Gemini Developer API（历史停服前协议）**：
  ```http
  POST https://generativelanguage.googleapis.com/v1beta/models/{model}:predict
  x-goog-api-key: $GEMINI_API_KEY
  Content-Type: application/json
  ```

---

### 5.4.2 文生图接口（Imagen 4 / Imagen 3 Generate）

适用于：`imagen-4.0-generate-001`、`imagen-4.0-ultra-generate-001`、`imagen-4.0-fast-generate-001`、`imagen-3.0-generate-002`、`imagen-3.0-generate-001`、`imagen-3.0-fast-generate-001`。

#### 请求体 JSON 示例（Vertex AI）
```json
{
  "instances": [
    {
      "prompt": "A scenic mountain landscape at sunrise, cinematic 35mm photography"
    }
  ],
  "parameters": {
    "sampleCount": 2,
    "aspectRatio": "16:9",
    "sampleImageSize": "2K",
    "personGeneration": "allow_adult",
    "safetySetting": "block_medium_and_above",
    "addWatermark": true,
    "enhancePrompt": true,
    "language": "en",
    "includeRaiReason": true,
    "includeSafetyAttributes": false,
    "outputOptions": {
      "mimeType": "image/jpeg",
      "compressionQuality": 90
    },
    "storageUri": "gs://my-image-bucket/output/"
  }
}
```

#### 全量参数表（区分 Vertex AI 与 Gemini Developer API 差异）

| 位置 | 参数名 | 类型 | 必填 | 默认值 | 合法值与逐模型/跨平台差异 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `instances[]` | **`prompt`** | `string` | 是 | - | 文本提示词（Imagen 4 最大输入 480 tokens）。 |
| `parameters` | **`sampleCount`** | `integer` | 否（REST 可省；部分 SDK 封装要求显式传入） | `4`（REST）/`1`（SDK） | 生成图片张数，范围 **`1`–`4`**。（SDK 字段名：`number_of_images`）。 |
| `parameters` | **`aspectRatio`** | `string` | 否 | `"1:1"` | Imagen 3 / 4 官方标准 5 比例：`"1:1"`, `"3:4"`, `"4:3"`, `"9:16"`, `"16:9"`。<br>（`VisionGenerativeModelParams` 底层 Proto 曾包含旧版 `5:4`, `3:2`, `7:4` 标注）。 |
| `parameters` | **`sampleImageSize`**（Vertex AI）<br>**`imageSize`**（Gemini Dev API） | `string` | 否 | `"1K"` | **关键跨平台字段名差异**：Vertex AI REST 用 **`sampleImageSize`**；Gemini Developer API REST 及 `google-genai` SDK 用 **`imageSize`**。<br>合法值：`"1K"`、`"2K"`（大小写不敏感）。<br>**逐模型差异**：`imagen-4.0-generate-001` 与 `imagen-4.0-ultra-generate-001` 支持 `1K` 与 `2K`（`1:1` 2048×2048、`3:4` 1792×2560、`4:3` 2560×1792、`9:16` 1536×2816、`16:9` 2816×1536）；`imagen-4.0-fast-generate-001` 与所有 Imagen 3 仅支持 `1K`（`1:1` 1024×1024、`3:4` 896×1280、`4:3` 1280×896、`9:16` 768×1408、`16:9` 1408×768）。 |
| `parameters` | **`personGeneration`** | `string` | 否 | 模型相关 | **Vertex AI 合法值（小写蛇形）**：`"dont_allow"`（Proto 另定义 `"allow_none"`）、`"allow_adult"`、`"allow_all"`。<br>默认值差异：Vertex AI 上 **Imagen 4 三款模型**默认为 **`"allow_all"`**；`imagen-3.0-capability-001` 通用生成默认为 **`"allow_all"`**，编辑场景文档默认为 **`"allow_adult"`**；其余 Imagen 3 生成模型默认为 **`"allow_adult"`**（部分地区/未白名单项目传 `allow_all` 会报 HTTP 400）。<br>**Gemini Developer API（停服前）**：REST 接受 `"dont_allow"` / `"allow_adult"` / `"allow_all"`（SDK 枚举亦兼容大写 `DONT_ALLOW` / `ALLOW_ADULT` / `ALLOW_ALL`）。 |
| `parameters` | **`negativePrompt`** | `string` | 否 | - | 负向提示词（排除不希望出现的元素）。<br>**重要模型限制**：**仅 `imagen-3.0-generate-001`、`imagen-3.0-fast-generate-001`、`imagen-3.0-capability-001` 支持**；`imagen-3.0-generate-002` 及所有 **Imagen 4 系列均不支持**！ |
| `parameters` | **`seed`** | `uint32` | 否 | 随机 | 范围 `1`–`2147483647`。**双重互斥限制**：1) 必须设置 **`"addWatermark": false`** 才能生效；2) 当 **`"enhancePrompt": true`** 时 `seed` 失效（因为 LLM 改写会产生不同提示词）。 |
| `parameters` | **`addWatermark`** | `boolean` | 否 | `true` | 是否嵌入不可见 SynthID 数字水印。使用 `seed` 时必须显式设为 `false`。 |
| `parameters` | **`enhancePrompt`** | `boolean` | 否 | `true` | 启用内置 LLM 提示词改写以提升画质。<br>**逐模型差异**：`imagen-4.0-*`、`imagen-3.0-generate-002` 支持；`imagen-3.0-generate-001` / `fast-001` / `capability-001` 不支持。<br>官方警示：`imagen-4.0-fast-generate-001` 处理复杂提示词时开启该项可能效果变差，建议设 `false`。 |
| `parameters` | **`language`** | `string` | 否 | `"en"`（REST）/`"auto"`（Python） | 提示词语言码（共 **8 个明确语种 + `"auto"`**）：`"auto"`（自动检测并译为英文）、`"en"`、`"zh"` / `"zh-CN"`（简中，同语种别名）、`"zh-TW"`（繁中）、`"hi"`、`"ja"`、`"ko"`、`"pt"`、`"es"`。 |
| `parameters` | **`outputOptions`** | `object` | 否 | PNG | 输出格式对象（仅 Vertex AI；旧字段 `imageOutputOptions` 已弃用）：<br>- `mimeType`: `"image/png"`（默认）或 `"image/jpeg"`（底层共享类型文档亦列出 `gif`/`webp`/`bmp`/`tiff`/`ico` 兼容值）；<br>- `compressionQuality`: `integer` (`0`–`100`，默认 `75`，仅 JPEG 生效）。 |
| `parameters` | **`safetySetting`** | `string` | 否 | `"block_medium_and_above"` | 安全过滤阈值（大小写不敏感）：<br>- `"block_low_and_above"`（最严格，旧弃用值 `"block_most"`）<br>- `"block_medium_and_above"`（默认，旧弃用值 `"block_some"`）<br>- `"block_only_high"`（宽松，旧弃用值 `"block_few"`）<br>- `"block_none"`（需受限白名单，旧弃用值 `"block_fewest"`） |
| `parameters` | **`storageUri`** | `string` | 否 | - | 仅 Vertex AI：输出写入指定 Cloud Storage 目录（如 `"gs://image-bucket/output/"`），不传则在响应中返回 base64。 |
| `parameters` | **`includeRaiReason`** | `boolean` | 否 | `true`（生图）/`false`（编辑） | 仅 Vertex AI：是否在被 RAI 拦截的 `predictions[]` 项中返回 `raiFilteredReason` 错误码/原因。 |
| `parameters` | **`includeSafetyAttributes`** | `boolean` | 否 | `false` | 仅 Vertex AI：是否对通过审核的图片返回 12 类安全属性分数（`Death, Harm & Tragedy`, `Firearms & Weapons`, `Hate`, `Health`, `Illicit Drugs`, `Politics`, `Porn`, `Religion & Belief`, `Toxic`, `Violence`, `Vulgarity`, `War & Conflict`）。 |
| `parameters` | **`showRaiErrorCodes`** | `boolean` | 否 | `false` | 仅 Vertex AI Proto：返回 RAI 错误码替代可读文本消息。 |
| `parameters` | **`sampleImageStyle`** | `string` | 否 | - | 仅 Vertex AI Proto（历史预设风格）：`photograph`, `digital_art`, `landscape`, `sketch`, `watercolor`, `cyberpunk`, `pop_art`。 |

---

### 5.4.3 编辑、重绘、扩图与定制接口（`imagen-3.0-capability-001`）

仅 Vertex AI 支持。通过 `instances[].referenceImages[]` 与 `parameters.editMode` / `parameters.editConfig` 组合，覆盖**掩码插入、掩码消除、扩图、换背景、控制图生图（Canny/Scribble/Face Mesh/Superpixel）、主体定制（人物/宠物/商品）、风格迁移、指令编辑**全场景。

#### 请求体 JSON 示例（掩码编辑 vs 主体+控制图定制）

**示例 A：掩码局部重绘（`EDIT_MODE_INPAINT_INSERTION`）**
```json
{
  "instances": [
    {
      "prompt": "a cute corgi sitting on the wooden bench",
      "referenceImages": [
        {
          "referenceType": "REFERENCE_TYPE_RAW",
          "referenceId": 1,
          "referenceImage": { "bytesBase64Encoded": "<B64_BASE_IMAGE>" }
        },
        {
          "referenceType": "REFERENCE_TYPE_MASK",
          "referenceId": 2,
          "referenceImage": { "bytesBase64Encoded": "<B64_MASK_IMAGE>" },
          "maskImageConfig": {
            "maskMode": "MASK_MODE_USER_PROVIDED",
            "dilation": 0.01
          }
        }
      ]
    }
  ],
  "parameters": {
    "editMode": "EDIT_MODE_INPAINT_INSERTION",
    "editConfig": { "baseSteps": 35 },
    "guidanceScale": 60,
    "negativePrompt": "blurry, distorted",
    "sampleCount": 4,
    "personGeneration": "allow_adult",
    "safetySetting": "block_medium_and_above",
    "addWatermark": true,
    "outputOptions": { "mimeType": "image/png" }
  }
}
```

**示例 B：多图主体定制 + Face Mesh 控制图（Customization）**
```json
{
  "instances": [
    {
      "prompt": "A pencil sketch portrait of a man with short hair [1] in the pose of control image [2]",
      "referenceImages": [
        {
          "referenceType": "REFERENCE_TYPE_SUBJECT",
          "referenceId": 1,
          "referenceImage": { "bytesBase64Encoded": "<SUBJECT_IMG_1>" },
          "subjectImageConfig": {
            "subjectDescription": "a man with short hair",
            "subjectType": "SUBJECT_TYPE_PERSON"
          }
        },
        {
          "referenceType": "REFERENCE_TYPE_CONTROL",
          "referenceId": 2,
          "referenceImage": { "bytesBase64Encoded": "<POSE_IMG>" },
          "controlImageConfig": {
            "controlType": "CONTROL_TYPE_FACE_MESH",
            "enableControlImageComputation": true
          }
        }
      ]
    }
  ],
  "parameters": {
    "editMode": "EDIT_MODE_CONTROLLED_EDITING",
    "negativePrompt": "low res, multi face, text",
    "seed": 1,
    "addWatermark": false,
    "language": "en",
    "sampleCount": 4
  }
}
```

#### 1. `instances[].referenceImages[]` 全量字段与枚举

> 定制模式单次最多提供 **4 张参考图**；在 `prompt` 中用 `[1]`、`[2]` 语法引用对应的 `referenceId`（同一主体的多角度参考图可共享同一个 `referenceId`）。图像转码为 PNG 后单张上限 20 MB（推荐输入 ≤ 10 MB，支持 PNG/JPEG/GIF/BMP，或使用 `gcsUri`）。

| 字段 | 类型 | 说明与合法枚举 |
| :--- | :--- | :--- |
| **`referenceType`** | `enum` (必填) | 全部 7 种官方枚举：<br>- `REFERENCE_TYPE_RAW`：原始待编辑底图（编辑模式必填，每请求最多 1 张，输出与底图同尺寸）<br>- `REFERENCE_TYPE_MASK`：掩码图（非零/白色像素为编辑区，尺寸必须与 `RAW` 相同；若采用自动分割模式则可不传图片字节）<br>- `REFERENCE_TYPE_SUBJECT`：主体参考图（同一主体可多图共用同一 `referenceId`）<br>- `REFERENCE_TYPE_STYLE`：风格参考图<br>- `REFERENCE_TYPE_CONTROL`：结构控制图（若存在 `RAW` 图须同尺寸；若不传图则可由 `RAW` 图自动提取）<br>- `REFERENCE_TYPE_CONTENT`：R2I 内容参考图（Shared.Types 定义）<br>- `REFERENCE_TYPE_DEFAULT`：默认类型 |
| **`referenceId`** | `integer` | 参考图 ID（在 `prompt` 中以 `[referenceId]` 引用；掩码编辑时虽不参与文本引用仍建议填唯一整数）。 |
| **`referenceImage`** | `Image` | `bytesBase64Encoded`（Base64 字符串）或 `gcsUri`（二选一 Union），可选 `mimeType`。 |
| **`maskImageConfig`** | `object` | 仅当 `referenceType = "REFERENCE_TYPE_MASK"` 时设置：<br>- `maskMode`（必填）：`MASK_MODE_USER_PROVIDED`（用户上传黑白掩码）、`MASK_MODE_BACKGROUND`（自动背景分割）、`MASK_MODE_FOREGROUND`（自动前景分割）、`MASK_MODE_SEMANTIC`（按类别 ID 语义分割）<br>- `dilation`（`float`，`[0, 1]`）：按图像宽度比例膨胀掩码边缘。官方推荐值：`INPAINT_INSERTION` = `0.01`，`INPAINT_REMOVAL` = `0.01`，`BGSWAP` = `0.0`，`OUTPAINT` = `0.01`–`0.03`<br>- `maskClasses`（`integer[]`）：`MASK_MODE_SEMANTIC` 专用，官方提供 **194 个标准类别 ID（`0`–`193`）**，例如 `0`=backpack、`7`=cat、`8`=dog、`62`=couch、`67`=table、`125`=person、`142`=sky、`165`=apparel、`176`=car、`191`=wall、`192`=window 等。 |
| **`subjectImageConfig`** | `object` | 仅当 `referenceType = "REFERENCE_TYPE_SUBJECT"` 时设置：<br>- `subjectDescription`（`string`，必填）：主体简短描述（如 `"a woman with short brown hair"`）<br>- `subjectType`（`enum`，必填）：`SUBJECT_TYPE_PERSON`、`SUBJECT_TYPE_ANIMAL`、`SUBJECT_TYPE_PRODUCT`、`SUBJECT_TYPE_DEFAULT`。 |
| **`styleImageConfig`** | `object` | 仅当 `referenceType = "REFERENCE_TYPE_STYLE"` 时设置：<br>- `styleDescription`（`string`，可选）：风格描述（如 `"glowing style"`）。 |
| **`controlImageConfig`** | `object` | 仅当 `referenceType = "REFERENCE_TYPE_CONTROL"` 时设置：<br>- `controlType`（`enum`，必填）：`CONTROL_TYPE_CANNY`（Canny 边缘线稿，黑底白线）、`CONTROL_TYPE_SCRIBBLE`（HED 涂鸦草图，黑底白线）、`CONTROL_TYPE_FACE_MESH`（人脸网格，用于人物姿态定制）、`CONTROL_TYPE_COLOR_SUPERPIXEL`（色彩超像素）、`CONTROL_TYPE_DEFAULT`<br>- `enableControlImageComputation`（`boolean`，默认 `false`）：`false` 表示用户已自行提供控制图；`true` 表示由模型从参考图自动提取控制信号<br>- `superpixelRegionSize`（`integer`）& `superpixelRuler`（`number`）：超像素控制专用参数。 |

#### 2. 编辑/定制专属 `parameters` 字段

| 参数名 | 类型 | 默认值 | 说明与合法枚举 |
| :--- | :--- | :--- | :--- |
| **`editMode`** | `enum` | - | 全部 8 种官方 `EditMode` 枚举：<br>- `EDIT_MODE_INPAINT_INSERTION`：向掩码区域插入新对象<br>- `EDIT_MODE_INPAINT_REMOVAL`：消除掩码区域对象并用背景自然填补<br>- `EDIT_MODE_OUTPAINT`：向掩码区域外扩画面并补全边界残缺物体<br>- `EDIT_MODE_BGSWAP`：保留非掩码主体并替换背景（适合电商商品换背景）<br>- `EDIT_MODE_CONTROLLED_EDITING`：结合草图/Canny/Face Mesh 控制图编辑或生成<br>- `EDIT_MODE_STYLE`：结合风格参考图进行风格定制<br>- `EDIT_MODE_PRODUCT_IMAGE`：商品图编辑模式<br>- `EDIT_MODE_DEFAULT`：默认编辑模式（掩码无关或指令定制） |
| **`baseSteps`** / **`editConfig.baseSteps`** | `integer` | `75` | 扩散采样步数（越高画质越佳、延迟越高）。官方建议小掩码/插入/消除使用 `16`–`35` 步，起手尝试 `35` 步，最高至 `75`。<br>注：REST 参考表中顶级 `parameters.baseSteps` 与嵌套 `parameters.editConfig.baseSteps` 均有示例。 |
| **`guidanceScale`** | `integer` / `number` | Insert: `60`<br>Remove/BgSwap/Outpaint: `75` | 文本引导强度（`imagen-3.0-capability-001` 接受 `0`–`500`；值过大可能劣化画质）。 |
| **`editConfig`** | `object` | - | 进阶扩散编辑配置对象（`Shared.Types/EditConfig`）：<br>- `baseSteps`（`integer`）：采样步数<br>- `enableClamping`（`boolean`）：开启像素钳位保护非掩码区并跳过内部自动膨胀<br>- `bufferZones[]`：`{pixels: int, diffusionT: number}`（长度须为 2，控制扩散阶段掩码缓冲带）<br>- `baseGuidanceScale[]`：4 阶段引导强度整型数组 `[fine,...,coarse]`<br>- `baseGamma`（`number`）：采样噪声系数<br>- `sr1Steps` / `sr2Steps`（`integer`）：超分阶段步数<br>- `embeddingScale`（`number`，`[0, 1]`，默认 `0.6`）<br>- `outpaintingConfig` / `bgswapConfig` / `semanticFilterConfig`（防幻觉语义过滤实验配置） |
| 其他通用字段 | - | - | 同文生图支持：`sampleCount`(1–4)、`negativePrompt`、`seed`、`addWatermark`、`language`（支持 8 语种 + `auto`，简中兼容 `zh`/`zh-CN`）、`personGeneration`（通用默认 `allow_all`，编辑场景默认 `allow_adult`）、`safetySetting`、`outputOptions`、`storageUri`、`includeRaiReason`、`includeSafetyAttributes`。 |

---

### 5.4.4 超分接口（`imagen-4.0-upscale-preview` — Vertex AI 专用）

- **硬性约束**：输入图最大 10 MB，仅支持 PNG/JPEG；**输出总像素（输入宽×倍率 × 输入高×倍率）不得超过 17 MP（17,000,000 像素）**；每次固定返回 1 张图像；不支持 C2PA。

#### 请求体 JSON 示例
```json
{
  "instances": [
    {
      "prompt": "Upscale the image",
      "image": {
        "bytesBase64Encoded": "<BASE64_INPUT_IMAGE>"
      }
    }
  ],
  "parameters": {
    "mode": "upscale",
    "upscaleConfig": {
      "upscaleFactor": "x2",
      "enhanceInputImage": false
    },
    "addWatermark": true,
    "storageUri": "gs://my-bucket/upscaled/",
    "outputOptions": {
      "mimeType": "image/jpeg",
      "compressionQuality": 90
    }
  }
}
```

#### 全量参数表
- `instances[].prompt`：`string`，常规传 `"Upscale the image"`。
- `instances[].image`：`bytesBase64Encoded` 或 `gcsUri`（二选一）。
- `parameters.mode`：**必填固定为 `"upscale"`**。
- `parameters.upscaleConfig`：
  - `upscaleFactor`：`string`，官方 `imagen-4.0-upscale-preview` 合法值为 **`"x2"`、`"x3"`、`"x4"`**（注：底层旧 `UpscaleConfig` Proto 文档列为 `x2`/`x4`；如省略则由输入长边与 `sampleImageSize` 推断）。
  - `enhanceInputImage`：`boolean`（默认 `false`），超分前是否先去噪与去 JPEG 伪影。
  - `enableFasterUpscaling`：`boolean`（实验性，不适用于高 QPS）。
  - `imagePreservationFactor`：`number` (`[0, 1.0]`，默认 `0.5`，仅旧版 `imagegeneration@003` 生效)。
- 另支持 `addWatermark`（默认 `true`）、`storageUri`（传入后响应返回 `predictions[].gcsUri` 而非内联 `bytesBase64Encoded`；官方指南响应示例在传 `storageUri` 后仍展示 `bytesBase64Encoded` 系文档笔误）、`outputOptions{mimeType, compressionQuality}`（`compressionQuality` 范围 `0`–`100`，默认 `75`，**数值越高保留细节越多、压缩率越低**——官方超分文档写“数值越高压缩级别越高”系方向笔误）、`personGeneration`、`safetySetting`。

---

### 5.4.5 商品场景重构与虚拟试穿接口（Vertex AI 专用）

#### 1. Product Recontext（`imagen-product-recontext-preview-06-30`）
- **请求体**：
  ```json
  {
    "instances": [
      {
        "prompt": "On a minimalist wooden kitchen countertop in warm morning sunlight",
        "productImages": [
          { "image": { "bytesBase64Encoded": "<VIEW_1_B64>" } },
          { "image": { "gcsUri": "gs://my-bucket/product-side-view.png" } }
        ]
      }
    ],
    "parameters": {
      "sampleCount": 2,
      "enhancePrompt": false,
      "addWatermark": false,
      "personGeneration": "allow_adult",
      "safetySetting": "block_medium_and_above",
      "seed": 42,
      "storageUri": "gs://my-bucket/recontext/",
      "outputOptions": { "mimeType": "image/jpeg", "compressionQuality": 90 }
    }
  }
  ```
- **关键参数**：`instances[].productImages[]` 最多传 **3 张**同一商品的不同视角图（`bytesBase64Encoded` 或 `gcsUri`；部分 SDK 封装另支持可选 `productDescription`）；`parameters.sampleCount` 范围 `1`–`4`（默认 `1`）；任何 `personGeneration` 设置下均禁止生成名人。**互斥提示**：使用 `seed` 时须同时将 `addWatermark` 与 `enhancePrompt` 设为 `false`（否则 `addWatermark: true` 报 400、`enhancePrompt: true` 会令 `seed` 失效）；若 `outputOptions.mimeType` 改为 `"image/png"`，请省略仅对 JPEG 有效的 `compressionQuality`。

#### 2. Virtual Try-On（`virtual-try-on-001`，GA 在役至 2027-01-20）
- **区域端点硬性规则（不支持 `locations/global`）**：`virtual-try-on-001` **仅限单区域端点部署（不支持 `locations/global` 全球端点）**——注意官方部分通用 Python 环境变量模板误写 `GOOGLE_CLOUD_LOCATION=global`，实际调用必须指定受支持的单区域端点 `https://{LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT_ID}/locations/{LOCATION}/publishers/google/models/virtual-try-on-001:predict`（开放区域含北美 `us-central1`, `us-east1`, `us-east4`, `us-east5`, `us-south1`, `us-west1`, `us-west4`, `northamerica-northeast1`；欧洲 `europe-west1`, `europe-west4`, `europe-west8`, `europe-west9`, `europe-southwest1`, `europe-north1`；亚太与中东 `asia-northeast1`, `asia-southeast1`, `me-central1`）。
- **请求体**：
  ```json
  {
    "instances": [
      {
        "prompt": "Keep natural studio lighting",
        "personImage": { "image": { "bytesBase64Encoded": "<PERSON_B64>" } },
        "productImages": [
          {
            "image": { "bytesBase64Encoded": "<GARMENT_B64>" },
            "maskImage": { "gcsUri": "gs://my-bucket/optional-garment-mask.png" },
            "productImageConfig": {
              "dilation": 0,
              "productDescription": "knitted crew-neck wool sweater"
            }
          }
        ]
      }
    ],
    "parameters": {
      "sampleCount": 1,
      "baseSteps": 32,
      "addWatermark": false,
      "personGeneration": "allow_adult",
      "safetySetting": "block_medium_and_above",
      "seed": 12345,
      "storageUri": "gs://my-bucket/vto/",
      "outputOptions": { "mimeType": "image/png" }
    }
  }
  ```
- **关键参数与体积限制**：
  - **端点协议与单图大小限制**：虽然云端模型卡表格误印了 `GenerateContent API Supported`，实际调用严格走区域 **`:predict`** 端点；内联 `bytesBase64Encoded`（或控制台直传）单文件上限为 **7 MB**（更大原图请通过 `gcsUri` 传入）；官方 `VirtualTryOnModelInstance.Image` REST Schema 定义输入与输出 MIME 为 **`image/jpeg` 或 `image/png`**（若请求传了 `storageUri`，响应返回 `gcsUri` 而非内联 base64）。
  - `instances[].personImage.image`（必填，`bytesBase64Encoded` 或 `gcsUri`，注意字段名严格为 `bytesBase64Encoded` 而非部分文档正文缩写的 `bytesBase64`）与可选 `instances[].prompt`（`string`）。
  - `instances[].productImages[]`（必填，尽管参数名为复数且模型卡导言写 `product photos`，单次请求**严格仅限传 1 张单件服饰图**，总输入图上限为 2 张，覆盖上装、下装、连体衣与鞋履）：除必填 `image` 外，官方 `VirtualTryOnModelInstance.ProductImage` Schema 另支持可选 **`maskImage`**（`bytesBase64Encoded` 或 `gcsUri`，用于显式引导服饰分割/编辑区域）与可选 **`productImageConfig`**（含分割模式 `maskMode`、边缘膨胀 `dilation` 默认 `0`、文本描述 `productDescription`）。
  - `parameters`：`baseSteps`（正整数，REST 可选、**默认 `32`**，越高画质越佳但延迟增加）；`sampleCount`（REST 可选、**默认 `1`**，范围 `1`–`4`）；`personGeneration` 支持 `"allow_adult"`（默认）、`"allow_all"`、`"dont_allow"`；`outputOptions.compressionQuality` 默认 `75`（仅 JPEG 有效，输出 PNG 时请省略）；使用 `seed` 必须设置 `"addWatermark": false`。
  - **`google-genai` SDK 方法映射**：统一 SDK 中虚拟试穿（与上节商品重构）均通过 **`client.models.recontext_image(...)`** 调用，例如 `client.models.recontext_image(model="virtual-try-on-001", source=RecontextImageSource(person_image=..., product_images=[ProductImage(product_image=...)]), config=RecontextImageConfig(...))`。

---

## 5.5 响应格式详解

### 5.5.1 Gemini `generateContent` 响应格式（`GenerateContentResponse`）

#### 典型完整 JSON 响应（含思考、图/SVG/GCS 输出、Thought Signature、Search Grounding 与 Token 计费明细）
```json
{
  "candidates": [
    {
      "index": 0,
      "content": {
        "role": "model",
        "parts": [
          {
            "text": "Planning composition: warm morning sunlight on ceramic surface...",
            "thought": true
          },
          {
            "text": "Here is your generated poster:",
            "thoughtSignature": "<SIGNATURE_A>"
          },
          {
            "inlineData": {
              "mimeType": "image/png",
              "data": "<BASE64_OUTPUT_IMAGE_OR_SVG>"
            },
            "thoughtSignature": "<SIGNATURE_B>"
          }
        ]
      },
      "finishReason": "STOP",
      "safetyRatings": [
        { "category": "HARM_CATEGORY_DANGEROUS_CONTENT", "probability": "NEGLIGIBLE", "blocked": false }
      ],
      "groundingMetadata": {
        "webSearchQueries": ["Timareta butterfly"],
        "imageSearchQueries": ["Timareta butterfly resting on flower"],
        "searchEntryPoint": {
          "renderedContent": "<style>...</style><div class=\"container\">...</div>"
        },
        "groundingChunks": [
          { "web": { "uri": "https://...", "title": "Timareta - Wikipedia" } },
          {
            "image": {
              "sourceUri": "https://example.com/butterflies",
              "imageUri": "https://example.com/img/timareta.jpg",
              "title": "Timareta Butterfly Guide",
              "domain": "example.com"
            }
          }
        ],
        "groundingSupports": []
      }
    }
  ],
  "promptFeedback": {
    "blockReason": "BLOCKED_REASON_UNSPECIFIED",
    "safetyRatings": []
  },
  "usageMetadata": {
    "promptTokenCount": 1142,
    "candidatesTokenCount": 1688,
    "thoughtsTokenCount": 542,
    "cachedContentTokenCount": 0,
    "totalTokenCount": 3372,
    "promptTokensDetails": [
      { "modality": "TEXT", "tokenCount": 22 },
      { "modality": "IMAGE", "tokenCount": 1120 }
    ],
    "candidatesTokensDetails": [
      { "modality": "TEXT", "tokenCount": 8 },
      { "modality": "IMAGE", "tokenCount": 1680 }
    ],
    "trafficType": "ON_DEMAND"
  },
  "modelVersion": "gemini-nano-banana-3",
  "responseId": "resp_abc123"
}
```
**Vertex AI GCS 直写输出形态**：当请求配置了 `outputConfig.outputUriPrefix` 时，上述图像 part 不再返回 `inlineData`，而是替换为 `fileData`（并同样携带 `thoughtSignature`）：

```json
{
  "fileData": {
    "mimeType": "image/jpeg",
    "fileUri": "gs://my-output-bucket/outputs/image_1234567890.jpeg"
  },
  "thoughtSignature": "<SIGNATURE_C>"
}
```

#### 关键响应字段与图像专属状态码
- **解析输出图像的黄金法则**：遍历 `candidates[0].content.parts[]` 时，**务必跳过 `part.thought == true` 的思考片段**（否则可能误把中间构图草图当成最终成图保存！）；若配置了 Vertex AI `outputConfig.outputUriPrefix`，图像将以 `part.fileData.fileUri` 返回而非 `part.inlineData.data`（文件命名模式 `gs://BUCKET/PREFIX/image_{GENERATION_ID}[_{CANDIDATE_IDX}][_{IMG_IDX}].{ext}`；思考草图前缀为 `thoughtimage`）。
- **Layered SVG（`task = "SVG_LAYERING"`）**：正常按 **`[image/svg+xml, image/png]` 严格顺序**在同一 `parts[]` 数组中返回自包含分层 SVG（`inlineData`/`fileData`，含可编辑 `<text>` 与 base64 内嵌光栅层）和扁平合成预览 PNG。**务必先校验 `image/svg+xml` part 是否存在**（若 I2SVG 传入了非 PNG/JPEG/WebP 图像或 SVG 组装失败，服务端会省略 SVG part 仅回退返回 `image/png` 预览图），且切勿在 Python SDK 中对 `image/svg+xml` part 调用 `part.as_image()`（Pillow 会抛 `PIL.UnidentifiedImageError`）。
- **图像生成与安全专属 `finishReason` 枚举（注意跨平台差异）**：
  - `STOP`：正常完成（注意：纯文本安全拒答也可能返回 `STOP` 且无图像 part，务必检查是否实际存在非思考图像 part）。
  - `IMAGE_SAFETY`：生成图像触发安全策略拦截。
  - `IMAGE_PROHIBITED_CONTENT`：生成图像含禁止内容。
  - `IMAGE_RECITATION`：生成图像触发版权复现拦截。
  - `NO_IMAGE`：预期生成图像但模型未输出任何图像。
  - `IMAGE_OTHER`：其他未单列的图像生成中止原因。
  - `MISSING_THOUGHT_SIGNATURE`（**仅 Gemini Developer API 定义**）：多轮请求缺失必需的 `thoughtSignature`（Vertex AI 缺失签名时通常返回 HTTP `400 INVALID_ARGUMENT`）。
  - `MODEL_ARMOR`（**仅 Vertex AI / Gemini Platform 定义**）：模型响应被 Google Cloud Model Armor 模板策略拦截。
- **`promptFeedback.blockReason` 与 `blockReasonMessage`（提示词级拦截，此时 `candidates` 为空）**：
  - **未拦截默认枚举的跨平台差异**：**Gemini Developer API** 定义为 **`BLOCK_REASON_UNSPECIFIED`**（无 `ED`，且未拦截时通常直接省略 `blockReason` 字段）；**Vertex AI / Gemini Platform** 定义为 **`BLOCKED_REASON_UNSPECIFIED`**（带 `ED`，如上方 Vertex 示例所示）——强类型网关反序列化时务必兼容双端前缀！
  - 双平台通用拦截原因：`SAFETY`、`BLOCKLIST`、`PROHIBITED_CONTENT`、`IMAGE_SAFETY`、**`JAILBREAK`**（越狱攻击拦截）、`OTHER`。
  - **仅 Vertex AI / Gemini Platform 扩展**：`blockReason = "MODEL_ARMOR"`（提示词被 Model Armor 拦截），并额外提供可读说明字段 **`promptFeedback.blockReasonMessage`**（`string`）。
- **实际执行服务层级校验（`x-gemini-service-tier` / `usageMetadata.serviceTier` vs `usageMetadata.trafficType`）**：
  - **Gemini Developer API**：通过 HTTP 响应头 **`x-gemini-service-tier`** 及响应体 **`usageMetadata.serviceTier`**（`"unspecified"` / `"standard"` / `"flex"` / `"priority"`）返回实际计费层级（注：当前 Dev API 全部 6 款 Nano Banana 生图模型仅支持 `"standard"` 与独立 Batch API；对支持 `priority` 的文本模型而言，超配额时会自动无缝降级至 `"standard"` 而非报错，生产监控须校验该字段或响应头）。
  - **Vertex AI / Gemini Platform**：通过响应体 **`usageMetadata.trafficType`** 返回实际流量计费类型（如 `TRAFFIC_TYPE_UNSPECIFIED`、`ON_DEMAND`、`ON_DEMAND_PRIORITY`、`ON_DEMAND_FLEX`、`PROVISIONED_THROUGHPUT`）。

---

### 5.5.2 Imagen `:predict` 响应格式（`VisionGenerativeModelResult`）

```json
{
  "predictions": [
    {
      "bytesBase64Encoded": "<BASE64_IMAGE_BYTES>",
      "mimeType": "image/png",
      "prompt": "A breathtaking wide-angle sunrise photograph over alpine mountain peaks...",
      "safetyAttributes": {
        "categories": ["Violence", "Porn"],
        "scores": [0.01, 0.0]
      }
    },
    {
      "raiFilteredReason": "Image was filtered because it violated safety policies (Code: ...)."
    }
  ]
}
```

| 响应字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `predictions[]` | `object[]` | 长度对应请求 `sampleCount`；若部分图像被 RAI 过滤且 `includeRaiReason` 为 `false`，被过滤项将不出现在数组中。 |
| `predictions[].bytesBase64Encoded` | `string` | Base64 编码的图像字节（未传 `storageUri` 且通过安全审核时返回）。 |
| `predictions[].gcsUri` | `string` | 当请求指定 `storageUri` 时返回写入后的 Cloud Storage 对象路径。 |
| `predictions[].mimeType` | `string` | 输出 MIME 类型（如 `"image/png"`、`"image/jpeg"`）。 |
| `predictions[].prompt` | `string` | 仅当模型开启 `enhancePrompt: true` 时返回 LLM 改写后的实际出图提示词。 |
| `predictions[].raiFilteredReason` | `string` | 仅当 `includeRaiReason: true` 且该图被 RAI 过滤时返回（此时无 `bytesBase64Encoded` 与 `mimeType`）。 |
| `predictions[].safetyAttributes` | `object` | 仅当 `includeSafetyAttributes: true` 且图像通过审核时返回：`categories[]`（属性名数组）与 `scores[]`（对应浮点分值数组）。 |
| `predictions[].semanticFilterResponse` | `object` | 仅在编辑请求启用实验性 `editConfig.semanticFilterConfig` 时返回。 |

---

### 5.5.3 流式响应（`:streamGenerateContent?alt=sse`）与标准 HTTP 错误格式

- **SSE 流式帧结构（`:streamGenerateContent?alt=sse`）**：
  - 服务端按标准 SSE 事件流逐帧推送 `data: <GenerateContentResponse JSON>\n\n`（不发送 OpenAI 风格的 `data: [DONE]` 终止符，HTTP 流正常关闭即结束）。
  - 前序帧依次增量返回 `candidates[0].content.parts[]` 中的思考文本（`thought: true`）、说明文字及最终图像 `inlineData`/`fileData`（携带 `thoughtSignature`）；尾帧附带完整的 `finishReason`、`groundingMetadata` 与汇总 `usageMetadata`。
- **标准 Google API HTTP 错误响应体（Gemini Developer API & Vertex AI 通用）**：
  ```json
  {
    "error": {
      "code": 400,
      "message": "Invalid value at 'generation_config.temperature': temperature is not supported by gemini-nano-banana-3.",
      "status": "INVALID_ARGUMENT"
    }
  }
  ```
  - **高频排错状态码**：`400 INVALID_ARGUMENT`（非法字段/互斥组合，如 NB3 传 `temperature`/`seed`、透明底配 JPEG、对 Dev API 传 Vertex 专属字段或自定义 `WIDTHxHEIGHT`、开启 `disableAPIStorage` 组织策略时未设 `store: false`）、`401 UNAUTHENTICATED` / `403 PERMISSION_DENIED`（密钥未升级 Paid Tier 或 IAM 权限不足，含 GCS 直写缺 `roles/storage.objectCreator` 或 Cloud Interactions 输入桶缺双主体 `roles/storage.objectViewer`）、`404 NOT_FOUND`（如对仅支持 `locations/global` 的 NB3/NB2.1 使用区域端点，或对仅支持区域端点的 `virtual-try-on-001` 使用 `global`）、`429 RESOURCE_EXHAUSTED`（配额或速率受限）、`503 UNAVAILABLE`（高分辨率 4K/8K 同步超时或 Flex 容量繁忙，建议切流式或开启 Vertex `outputConfig` 直写 GCS）。

---

### 5.5.4 Interactions API 响应结构（`Interaction`）与分步 SSE 事件流

#### 1. 同步创建 / 后台轮询完整响应体（`Interaction` 资源）

```json
{
  "id": "inter_01JXYZ987654321ABCDEF",
  "object": "interaction",
  "model": "gemini-nano-banana-3",
  "status": "completed",
  "created": "2026-12-10T09:15:00Z",
  "updated": "2026-12-10T09:15:18Z",
  "steps": [
    {
      "id": "step_thought_01",
      "type": "thought",
      "signature": "<ENCRYPTED_THOUGHT_SIGNATURE>",
      "summary": [
        {
          "type": "text",
          "text": "Composing transparent isometric glass icon with balanced specular highlights..."
        }
      ]
    },
    {
      "id": "step_out_01",
      "type": "model_output",
      "role": "model",
      "content": [
        {
          "type": "text",
          "text": "Here is your transparent PNG icon:"
        },
        {
          "type": "image",
          "mime_type": "image/png",
          "data": "<BASE64_IMAGE_BYTES>"
        }
      ]
    }
  ],
  "usage": {
    "total_tokens": 2196,
    "total_input_tokens": 36,
    "input_tokens_by_modality": [
      { "modality": "text", "tokens": 36 }
    ],
    "total_output_tokens": 1688,
    "output_tokens_by_modality": [
      { "modality": "text", "tokens": 8 },
      { "modality": "image", "tokens": 1680 }
    ],
    "total_thought_tokens": 472,
    "total_cached_tokens": 0
  },
  "errors": []
}
```
> 注：若请求指定了 `response_format.delivery = "uri"`（或 Cloud 端配置了 `response_format.gcs_uri`），上述图像内容块中的 `"data"` 将替换为 `"uri": "gs://my-output-bucket/..."`（或 Files API URI）。

| 字段路径 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` / `object` / `model` | `string` | 会话唯一 ID、`object` 固定为 `"interaction"`（部分官方 Schema 字段表漏列但所有实际响应均返回）、实际执行模型 ID。 |
| `created` / `updated` | `string` | 会话创建与最后更新的 ISO 8601 UTC 时间戳（`YYYY-MM-DDThh:mm:ssZ`；流式首帧 `interaction.created` 中可能省略）。 |
| `status` | `string` enum | 跨双平台全量 **8 种**生命周期状态：`"queued"`（Cloud 后台排队中）、`"in_progress"`（生成中）、`"requires_action"`（等待客户端提交函数调用结果等外部动作）、**`"requires_continuation"`**（Dev API 单跳达输出上限需凭 `continuation_token` 发起下一跳续传）、`"completed"`（成功终态）、`"failed"`（失败终态）、`"cancelled"`（已取消终态）、`"incomplete"`（未完整结束终态，如触及 token 上限）。<br>**后台轮询注意**：串联下一轮 `previous_interaction_id` 前必须严格断言 `status == "completed"`（切勿仅判断 `status not in ("queued", "in_progress")` 即放行）。 |
| `continuation_token` | `string` | 可选不透明长解码续传令牌。非流式资源在 `status == "requires_continuation"` 时返回，而 SSE 事件 Schema 标注在 `status == "incomplete"` 时也可能填充——客户端续传判断建议同时兼容 `status in ("requires_continuation", "incomplete")` 且存在非空 `continuation_token`。 |
| `steps[]` | `Step[]` | 按执行顺序排列的分步数组：<br>- `type: "thought"`：携带加密上下文签名 **`signature`** 与可读摘要 `summary[]`。**无状态模式（`store: false`）多轮续编时，必须将包含 `thought` 步（及 `signature`）在内的完整 `steps[]` 原样拼入下一轮 `input`**。<br>- `type: "model_output"`：最终输出步，`content[]` 包含 `{"type": "image", "mime_type": "...", "data": "..." \| "uri": "..."}` 与伴随 `{"type": "text", "text": "..."}`（已天然与 `thought` 步分离，不会混淆草图与成图）。 |
| `usage` | `object` | 全 snake_case 计费统计：`total_tokens`、`total_input_tokens`、`input_tokens_by_modality`、`total_output_tokens`、`output_tokens_by_modality`、`total_thought_tokens`、`total_cached_tokens`（及命中时的 `cached_tokens_by_modality` / `total_tool_use_tokens`）。 |
| `errors[]` | `object[]` | 当 `status` 为 `"failed"` 或 `"incomplete"` 时返回结构化错误详情列表。 |

#### 2. 分步强类型 SSE 事件流协议（`stream: true`）与断点续传

当 `POST .../interactions` 传入 `"stream": true`（或在 Dev API 调用 `GET .../{v1|v1beta}/interactions/{id}?stream=true&last_event_id=<event_id>` 断点续传）时，服务端按以下严格生命周期推送带 `event_type` 与可恢复 `event_id` 的 SSE 事件帧（切勿引用 Cloud 参考文档正文中误写的旧名 `ContentDelta`，实际事件均为 `step.delta`）：

1. **`interaction.created`**：返回初始 `interaction` 元数据（`id`、`status`、`model`）。
2. **`interaction.status_update`**：状态变更通知（如从 `queued` 进入 `in_progress`，或断流检查点携带 `continuation_token`）。
3. **`step.start`**：宣告新步骤开始（声明 `index` 及 `step.type` 为 `"thought"` 或 `"model_output"`；**注意：`step.start` 事件内的 `step.summary[]` 或 `step.content[]` 有时已预填充首段思考摘要或回答开头文本**，解析器不可忽略 `step.start` 的初始内容！）。
4. **`step.delta`**：增量内容帧，`delta.type` 枚举包括：
   - `"thought_summary"`：思考摘要文本增量；
   - `"thought_signature"`：加密思考签名字符串；
   - `"text"`：模型输出正文增量；
   - `"image"`：生成的图像载荷（含 `mime_type` 与 `data` base64 或 `uri`）。
5. **`step.stop`**：当前步骤输出完毕（托管 Agent 场景下还可能附带 `usage` 与 `step_usage`）。
6. **`interaction.completed`**（异常时为 **`error`** 事件）：流式收尾事件，携带终态 `status: "completed"` 与完整 **`usage`** 汇总。
7. **流结束哨兵帧**：最终发送 `event: done` 与 `data: [DONE]` 显式关闭流（注意：这与 `:streamGenerateContent?alt=sse` 不发 `[DONE]` 的协议不同）。

> **客户端流式图像与思考组装两大必知陷阱**：
> 1. **`interaction.completed` 不含 `steps` 载荷**：收尾事件仅携带汇总 `usage` 与状态，其 `steps` 为空，切勿等到 `interaction.completed` 再读取成图。
> 2. **必须同时消费 `step.start` 初始块与 `step.delta` 增量块**：在官方 SSE 输出流中（参见 AI Studio `thinking` 文档），部分模型的全部思考摘要 `step.summary` 或输出文本首段会直接放在 `step.start` 中下发（甚至出现 `0` 条 `thought_summary` delta 的情况）；裸写 SSE 解析器时务必先读取 `step.start` 中的初始 `step.summary` / `step.content`，再持续累加同 `index` 下的 `step.delta`（`delta.type == "image" | "text" | "thought_summary" | "thought_signature"`）。

---

### 5.5.5 开源网关与社区 SDK 实测高频踩坑速查（LiteLLM / New-API / `google-genai`）

结合 Google AI 开发者论坛（`discuss.ai.google.dev`）及主流开源聚合网关/SDK（`BerriAI/litellm`、`QuantumNous/new-api`、`googleapis/python-genai`、`googleapis/js-genai`）的真实 Issue 与排障记录，工程接入时需重点防范以下 5 类高频故障：

1. **通用对话框架自动注入默认 `temperature` 与 `maxOutputTokens` 引发 `400` 或 `0` 图空回包**：
   - LangChain、Vercel AI SDK、Dify、LobeChat 及各类 OpenAI 兼容网关常默认附带 `temperature: 0.7` / `1.0` 与 `max_tokens: 2048` / `4096`。
   - 对 **`gemini-nano-banana-3` / `2.1`** 而言，携带任何 `temperature` / `topP` / `topK` / `seed` 会直接触发 **HTTP `400 INVALID_ARGUMENT`**；对 **`gemini-3-pro-image` / `3.1-flash-image`** 而言，设置 `maxOutputTokens` 会令内部 `HIGH` 级别思考链（`thoughtsTokenCount`）在进入图像扩散渲染前提前耗尽配额，导致返回 HTTP `200`、`finishReason: "MAX_TOKENS"` 且 **`parts` 中无任何图像**。网关适配生图模型时应**一律剥离 `maxOutputTokens`**，并对 NB3 / NB2.1 **剥离全部采样参数**。
2. **输入/输出 MIME 声明与文件头魔数（Magic Bytes）不匹配触发静默 `IMAGE_OTHER` 或后缀错乱**：
   - **输入侧嗅探报错**：社区大量反馈将实际为 JPEG（文件头 `FF D8 FF`）的图片按扩展名硬编码为 `inlineData.mimeType: "image/png"`（或反之；甚至官方多处多语言示例代码也存在把 `.png` 误标 `image/jpeg` 的笔误）。Gemini 后端严格校验二进制魔数与声明 MIME，不匹配时常不报具体字段名，而是直接返回无详情的 `400 INVALID_ARGUMENT` 或静默中止并返回 **`finishReason: "IMAGE_OTHER"`**。上传前务必基于文件头魔数（PNG `89 50 4E 47`、JPEG `FF D8`、WebP `RIFF....WEBP`）动态嗅探或用图像库重编码归一化。
   - **输出侧默认 JPEG 落盘陷阱**：`gemini-nano-banana-3` 在不透明场景且未显式指定输出格式时**默认返回 `image/jpeg`**（而非早期生图示例惯用的 PNG）；保存文件或拼装 `data:` URI 时必须动态读取 `inlineData.mimeType` / `delta.mime_type`，切勿硬编码 `.png` 扩展名。
3. **OpenAI 兼容转换层丢失 `thoughtSignature` 的跨轮次崩溃与兜底方案**：
   - 纯 OpenAI Chat Completions 结构的客户端或历史库在回传 `assistant` 消息时极易丢弃扩展字段 `thoughtSignature`，导致 Gemini 3 / NB 系列第二轮改图报 `400 INVALID_ARGUMENT` 或 `finishReason: "MISSING_THOUGHT_SIGNATURE"`。
   - **首选修复**：升级网关（如新版 `New-API` / `LiteLLM`）与 `google-genai` SDK，完整持久化并回传上一轮 `role: "model"` 的全部 `parts[]` 与 `thoughtSignature`（或改用服务端托管状态的 Interactions API `previous_interaction_id`）。
   - **无签名历史 / 跨模型切换兜底**：当跨模型切换或历史签名已不可恢复时，图像编辑管线最稳妥的做法是**开启全新单轮 `role: "user"` 请求，将上一轮生成的成图作为普通输入参考图重新传入**（Google Cloud NB3 迁移指南官方推荐做法）；而在必须回放合成/迁移的 Gemini 3 `model` 历史块（如 LiteLLM 路由层）时，Google 官方文档亦提供应急跳过校验哨兵值 `"skip_thought_signature_validator"`（双平台支持；Dev API 另兼容 `"context_engineering_is_the_way_to_go"`，REST `bytes` 字段需按对应编码封装，仅作最后兜底，跳过加密推理校验会损失多轮一致性）。
4. **旧版 SDK 或网关映射静默丢弃 `imageConfig`（锁定 `1K`）**：
   - 早期版本的 `@google/genai`、`python-genai` 及部分中转网关在序列化请求时未映射嵌套的 `generationConfig.imageConfig`（或将 `"1K"` 误写为小写 `"1k"`、将 `"512"` 误写为 `"512px"` / `"0.5K"`），导致请求 `2K` / `4K` 时不报错却始终静默回退输出 `1K` 图像（或报 400）。接入 NB3 全套新字段请确保 Python `google-genai >= 3.8.0`（使用 Vertex AI `outputConfig` 直写 GCS 需 `>= 2.32.0`）。
5. **第三方前端硬编码 `personGeneration: "allow_all"` / `"ALLOW_ALL"` 触发权限拦截**：
   - 部分社区前端（如 SillyTavern 等）默认向 Vertex AI 发送 `personGeneration: "allow_all"`（Imagen `:predict`）或 `"ALLOW_ALL"`（Gemini `generateContent`）；未申请儿童人物生成白名单的常规 GCP 项目会直接报错 `400 INVALID_ARGUMENT`，通用生产环境默认应设为 **`"ALLOW_ADULT"`** / **`"allow_adult"`**（且注意 `gemini-2.5-flash-image` 在 Vertex AI 上完全不支持 `personGeneration` 字段）。

---

## 5.6 官方文档链接索引

### 5.6.1 Gemini Developer API（`aistudio.google.com`）
- **Nano Banana 生图完整指南**：
  - Interactions API 版（默认页）：https://aistudio.google.com/docs/image-generation
  - `generateContent` 版 Markdown：https://aistudio.google.com/docs/image-generation.md?generate-content=true
- **REST API 参考与异步/流式指南**：
  - `generateContent` REST API 参考：https://aistudio.google.com/api-reference/generate-content
  - Interactions API 总览指南：https://aistudio.google.com/docs/interactions-overview
  - Interactions API 流式 SSE 与后台执行：https://aistudio.google.com/docs/streaming 、https://aistudio.google.com/docs/background-execution
  - Interactions API（`create-interaction`）REST 参考：https://aistudio.google.com/api-reference/interactions-api/create-interaction
  - Batch API 异步批处理指南（5 折生图）：https://aistudio.google.com/docs/batch-api
  - Webhooks 事件推送指南与 REST 参考（`WebhookService`）：https://aistudio.google.com/docs/webhooks 、https://aistudio.google.com/api-reference/webhooks
- **模型目录与生命周期/下线时间表**：
  - 模型总览：https://aistudio.google.com/docs/models
  - 官方弃用与停服日程：https://aistudio.google.com/docs/deprecations
  - Gemini Nano Banana 3：https://aistudio.google.com/docs/models/gemini-nano-banana-3
  - Gemini Nano Banana 2.1：https://aistudio.google.com/docs/models/gemini-nano-banana-2.1
  - Gemini 3.1 Flash Lite Image (Nano Banana 2 Lite)：https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image
  - Gemini 3.1 Flash Image (Nano Banana 2)：https://aistudio.google.com/docs/models/gemini-3.1-flash-image
  - Gemini 3 Pro Image (Nano Banana Pro)：https://aistudio.google.com/docs/models/gemini-3-pro-image
  - Gemini 2.5 Flash Image (Nano Banana)：https://aistudio.google.com/docs/models/gemini-2.5-flash-image
  - Imagen 停服与迁移说明：https://aistudio.google.com/docs/imagen
- **配套能力、吞吐层级与合规配额参考**：
  - Thinking 与 Thought Signatures：https://aistudio.google.com/docs/thinking
  - Media Resolution 媒体采样分辨率：https://aistudio.google.com/docs/media-resolution
  - Flex / Priority 推理服务层级：https://aistudio.google.com/docs/flex-inference 、https://aistudio.google.com/docs/priority-inference
  - Rate Limits 速率限制与 Paid Tier 分级：https://aistudio.google.com/docs/rate-limits
  - Google Search Grounding：https://aistudio.google.com/docs/google-search
  - 安全设置：https://aistudio.google.com/docs/safety-settings
  - 数据日志策略与服务条款（含 Grounding 30 天留存说明）：https://aistudio.google.com/docs/logs-policy 、https://aistudio.google.com/docs/terms

### 5.6.2 Vertex AI / Google Cloud Gemini Platform（`docs.cloud.google.com`）
- **Gemini 原生生图文档（云端最新版）**：
  - Gemini 平台所有模型清单：https://docs.cloud.google.com/gemini/platform/models/google-models
  - 模型版本与生命周期/退役日期表：https://docs.cloud.google.com/gemini/platform/models/model-versions
  - Nano Banana 3 开发者指南：https://docs.cloud.google.com/gemini/platform/models/guides/gemini-nano-banana-3
  - Nano Banana 3 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-3
  - Nano Banana 2.1 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-2-1
  - Gemini 3.1 Flash Image 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/3-1-flash-image
  - Gemini 3.1 Flash-Lite Image 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/3-1-flash-lite-image
  - Gemini 3 Pro Image 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/3-pro-image
  - Gemini 2.5 Flash Image 模型卡：https://docs.cloud.google.com/gemini/platform/models/gemini/2-5-flash-image
  - 生图与 GCS 直写输出指南：https://docs.cloud.google.com/gemini/platform/models/capabilities/image-generation
  - 直接超分（`task = UPSCALE`）：https://docs.cloud.google.com/gemini/platform/models/capabilities/upscale-images
  - 硬二值掩码编辑：https://docs.cloud.google.com/gemini/platform/models/capabilities/mask-edit-images
  - 原生透明背景与图层分解：https://docs.cloud.google.com/gemini/platform/models/capabilities/transparent-images
  - 可编辑分层 SVG：https://docs.cloud.google.com/gemini/platform/models/capabilities/svg-layering
  - 视频生图（Video-to-Image）：https://docs.cloud.google.com/gemini/platform/models/capabilities/video-to-image-generation
  - Interactions API 总览与开发者指南（`v1beta1` 图像生成）：https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions 、https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions/developer-guide
  - Cloud Interactions API REST 与模型字段参考（`v1beta1`）：https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1beta1/projects.locations.interactions 、https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/interactions-api
  - Batch Inference 批量推理指南（5 折计费）：https://docs.cloud.google.com/gemini/platform/models/consumption-options/batch-inference
  - Flex / Priority PayGo 与 Nano Banana 预置吞吐量（Provisioned Throughput）：https://docs.cloud.google.com/gemini/platform/models/consumption-options/paygo/flex 、https://docs.cloud.google.com/gemini/platform/models/consumption-options/paygo/priority 、https://docs.cloud.google.com/gemini/platform/models/consumption-options/provisioned-throughput/gemini-3-nano-banana-models
  - 云端配额与限流（Quotas）：https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/quotas
  - Zero Data Retention（零数据留存与 Grounding 3 天留存规范）：https://docs.cloud.google.com/gemini/platform/resources/zero-data-retention
  - 生图限制与操作约束：https://docs.cloud.google.com/gemini/platform/models/capabilities/gemini-image-generation-limitations
  - Cloud `generateContent` / `ImageConfig` REST 参考：[endpoints/generateContent](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/projects.locations.endpoints/generateContent) 、[ImageConfig.PersonGeneration](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/Shared.Types/ImageConfig.PersonGeneration)
- **Virtual Try-On（现役 GA）与 Imagen 历史存量参考**：
  - Virtual Try-On（`virtual-try-on-001`）模型卡：https://docs.cloud.google.com/gemini/platform/models/vto/virtual-try-on-001
  - Virtual Try-On 使用指南与参数参考：https://docs.cloud.google.com/gemini/platform/models/capabilities/generate-virtual-try-on-images
  - Virtual Try-On REST Schema（`VirtualTryOnModelInstance`）：https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/Shared.Types/VirtualTryOnModelInstance
  - Imagen 概览与迁移公告：https://docs.cloud.google.com/vertex-ai/generative-ai/docs/image/overview
  - Imagen 4 模型卡（历史归档）：https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/imagen/4-0-generate
  - Imagen 3 模型卡（历史归档）：https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/imagen/3-0-generate
  - Imagen 超分（`imagen-4.0-upscale-preview`）指南：https://docs.cloud.google.com/vertex-ai/generative-ai/docs/image/upscale-image
  - 通用 `:predict` 端点 REST 参考（注：原 `model-reference/imagen-api*` 与 `imagen-product-recontext-api` 独立页已随模型退役归档并统一重定向至此）：https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1/projects.locations.endpoints/predict

---

> [← 返回总目录](./README.md) · 上一章：[4. Responses 图片工具](./04-responses-tool.md) · 下一章：[6. 阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md)
