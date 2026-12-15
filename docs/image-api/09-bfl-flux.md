> [← 返回总目录](./README.md) · 上一章：[8. xAI / Grok 原生](./08-xai-grok.md) · 下一章：[10. fal.ai 原生](./10-fal-ai.md)

# 9. Black Forest Labs / FLUX 原生

## 本章目录

- [9.1 厂商概览](#91-厂商概览)
- [9.2 模型与端点总表](#92-模型与端点总表)
- [9.3 逐模型/端点接口与全量参数表](#93-逐模型端点接口与全量参数表)
- [9.4 结果轮询、状态枚举与 Webhook 机制](#94-结果轮询状态枚举与-webhook-机制)
- [9.5 官方文档链接](#95-官方文档链接)

---

## 9.1 厂商概览

- **官方文档与 OpenAPI**：
  - 官方文档站：`https://docs.bfl.ai`（完整索引 `https://docs.bfl.ai/llms.txt`；注：Mintlify 导出的纯 Markdown 页眉、`llms.txt` 内链仍残留内部域名 `docs.bfl.ml`，对外集成与引用统一以 `https://docs.bfl.ai` 为准）
  - 实时主推理 OpenAPI 3.1.0 规范：`https://api.bfl.ai/openapi.json`
  - 自托管商业授权（Licenses API）OpenAPI 3.1.0 规范：`https://api.bfl.ai/v1/licenses/docs/openapi.json`
  - 官方托管 MCP Server：`https://mcp.bfl.ai`（支持 OAuth 登录免管 API Key，图像/视频默认分别调用 FLUX 3.1 Image / Video，直接按所选 BFL 组织余额计费；⚠️ **注意 MCP 工具层做了二次封装与默认值覆盖，切勿与下方 REST API 参数混用**，详见 9.4.5 节）
  - 官方 Agent Skills 套件：`https://github.com/black-forest-labs/skills`（遵循 `agentskills.io` 规范，最新版共含 **10 个技能**：`flux-image-best-practices`、`bfl-api` 及含 8 个子技能的 `flux-3-video` 套件；部分早期文档仍写视频套件为 6 个）
- **Base URL 与区域节点**：
  - **主全局多集群入口（推荐默认）**：`https://api.bfl.ai` — 跨全球集群自动负载均衡与故障转移。
  - **欧洲多集群入口（GDPR 合规）**：`https://api.eu.bfl.ai` — 仅限 EU 区域内多集群路由。
    - **重要例外**：官方警告 **FLUX 3.1 Image (`/v1/flux-3.1-image`) 与 FLUX 3.1 Video 暂未部署于 EU/EEA 区域**，调用 FLUX 3.1 必须使用 `api.bfl.ai` 或 `api.us.bfl.ai`；需要严格 EU/EEA 数据驻留请使用 FLUX 3 或 FLUX.2。
  - **美国多集群入口**：`https://api.us.bfl.ai` — 仅限 US 区域内多集群路由（就近接入对 VTO 等低延迟端点可减少最高 ~1 秒延迟）。
  - **历史旧节点与弃用域名规避**：早期单集群节点 `api.us1.bfl.ai`、`api.eu1.bfl.ai` 以及旧后缀 `*.bfl.ml` **不应在业务代码中直接调用**（注：`api.us2.bfl.ai` 域名实际不存在，DNS 解析返回 `ENOTFOUND`）；官方迁移规范要求统一提交至 `api.bfl.ai` / `api.eu.bfl.ai` / `api.us.bfl.ai`，仅按响应原样请求服务端返回的 `polling_url`。此外，实时 `openapi.json` 将 4 个历史微调相关端点（`/v1/my_finetunes`、`/v1/finetune_details`、`/v1/delete_finetune`、`/v1/flux-pro-1.1-ultra-finetuned`）的 `servers` 固定绑定在全局 `https://api.bfl.ai`。
- **鉴权方式**：
  ```http
  x-key: $BFL_API_KEY
  Content-Type: application/json
  accept: application/json
  ```
  - 初始提交（`POST`）与结果轮询（`GET polling_url`）均必须携带 `x-key`（注：`openapi.json` 中 `GET /v1/get_result` 漏标了 `security` 字段，但运行时仍强制校验 `x-key`）；**下载 `result.sample` 签名图像 URL 时不要发送 `x-key`，也切勿附带全局 HTTP 客户端拦截器的 `Authorization: Bearer ...` 头（否则底层 Azure Blob SAS 会因鉴权头冲突直接报 `400`/`403`）**。
- **异步任务架构**：所有生成与编辑端点均采用 **提交（POST）→ 轮询（GET `polling_url`）或 Webhook 回调** 的异步模式；**单次 REST `POST` 请求均固定生成 1 张图像**（无 `n` / `num_images` 批量参数，并发批量生成按请求次数线性累加计费）。
- **计费体系**：积分制（**1 credit = \$0.01 USD**，API 与 Playground 同价，无月费门槛），`GET /v1/credits` 查询余额（完整实时费率见 `https://bfl.ai/pricing`）。
  - **⚠️ 全站 `MP`（百万像素）进制混用警告**：BFL 官方文档在不同代际混用了两种 `MP` 口径——**计费页（`quick_start/pricing`）、FLUX.2 全系、FLUX Outpainting 及 Video Upscale 采用二进制 MiP（`1 MP = 1024 × 1024 = 1,048,576 px`，故 `4 MP` 硬上限为 `4,194,304 px`，Video Upscale 单帧上限 `13.75 MP` 实为 `13.75 × 1024² = 14,417,920 px ≈ 14.42 × 10⁶ px`）**；而 **FLUX 3 / FLUX 3.1 文档正文常按十进制 `10⁶ px` 表述**（如将 `250,000`–`16,822,272 px` 称为 `0.25`–`16.82 MP`）。校验自定义 `width × height` 时务必以各端点精确像素上限（`4,194,304` 或 `16,822,272`）为准！
  - **FLUX 3.1 Image 与 FLUX 3 Image（注意两代档位取整规则相反！）**：二者均仅按输出像素面积档位计费（输入参考图不额外收费），但取整方向不同：
    - **FLUX 3.1 Image（就近档位计费）**：自定义 `width`×`height`、`match_first_image` 及 `hd`/`fhd`/`qhd`/`uhd` 按**距离最近的 MP 档位**（`1 / 2 / 4 / 8 / 12 / 16 MP`）计费（例如 `5 MP` 就近按 `4 MP` / `2k` 价格计费）；
    - **FLUX 3 Image（向上进档计费）**：自定义 `width`×`height` 与 `match_input` **向上取整**至像素数不少于目标面积的最小档位（`768sq / 1k / 1.5k / 2k / 4k`，例如 `> 4 MP` 一律向上按 `4k` 档 **\$0.607** 计费）；
  - **FLUX.2 与新一代 FLUX Image Tools**：按 **“首输出 MP 固定价 + 每新增输出 MP 递增价 + 每张输入参考图按输入 MP 计费（`outpainting-v1` 输入参考图免费）”** 双向阶梯计费。其中 `1 MP = 1024 × 1024 = 1,048,576 px`，每张输入参考图与输出图像**分别独立向上取整至下一个整数 MP**；单张参考图 `≤ 4 MP` 按原尺寸处理并计费（`> 4 MP` 自动降采样至 `4 MP` 并按 `4 MP` 计），传入**多张参考图**时每张 `> 1 MP` 的图像自动降采样至 `1 MP` 且**每张参考图固定按 `1 MP` 计费**；
  - **FLUX.1 / 1.1**：按张固定计费；
  - 失败或被内容审核拦截的请求不扣费。
- **并发与限流**：
  - 绝大多数图像端点上限 **24 并发活跃任务**；`flux-kontext-max` 上限 **6 并发活跃任务**（视频生成端点通常起始上限为 5 并发）；
  - 超限返回 HTTP `429 Too Many Requests`，限流响应头包含 `Retry-After`、`X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`；
  - **`429` 提交 vs 轮询重试铁律**：若初始 **`POST` 提交**返回 `429`，说明任务**尚未创建**（未扣费），退避后可安全重发 `POST`；若 **`GET polling_url` 轮询**返回 `429`，说明任务**已创建正在执行**，必须退避后继续轮询**同一个 `polling_url`**，**严禁重新发起 `POST`，否则会创建重复任务导致双倍扣费**！
- **结果交付与有效期（注意分代差异！）**：
  - 交付域名涵盖 `delivery.*.bfl.ai` 及底层 Azure Blob 存储域名 **`bfldeliveryprod.blob.core.windows.net`**（出口防火墙白名单须同时放行 `delivery.*.bfl.ai` / `*.bfl.ai` 与 `bfldeliveryprod.blob.core.windows.net`）；**API 主站（`api.*.bfl.ai`）与结果交付域名均未开启浏览器 CORS 支持**（且前端暴露 `x-key` 会导致额度被盗刷），一切提交、轮询与图像拉取均须经由服务端或 Serverless Worker 代理转存分发。
  - **签名 URL 有效期与权威过期参数**：
    - **FLUX.1 / FLUX 1.1 / FLUX.2 / FLUX Tools（Erase、Deblur、Outpainting、VTO）**：约 **10 分钟**。
    - **FLUX 3 Image / FLUX 3.1 Image / FLUX 3 Image Klein**：约 **1 小时**。
    - **权威过期判定**：签名 URL 查询串中的 **`se=` 参数**（Azure SAS `SignedExpiry` UTC 时间戳）为该链接的精确权威过期时刻，建议收到 `Ready` 后立即下载转存。
- **`safety_tolerance` 分代上限与企业豁免规则**（默认均为 `2`，`0` 最严格；常规账号超过所在端点上限将直接返回 HTTP `422`）：
  - **`0–4`**（常规账号上限 `4`）：FLUX 3.1 Image、FLUX 3 Image、FLUX 3 Image Klein（以及同代视频端点 `flux-3.1-video`、`flux-3-video`、`video-upscale-v1`、`video-edit-v1`）。
  - **`0–5`**（常规账号上限 `5`）：FLUX.2 全系端点 + 新一代图像 FLUX Tools（`outpainting-v1`、`erase-v1`、`deblur-v1`、`vto-v1`、`vto-v2`）。
  - **`0–6`**（常规账号上限 `6`）：FLUX.1 / FLUX 1.1 全系端点。
  - **企业策略豁免注记**：实时 `openapi.json` 中所有模型的 `safety_tolerance.maximum` 均定义为 `6`，并在 `description` 中注明 *`Without an approved organization moderation policy the maximum is 4`（或 `5`）*——即**已获批组织审核策略（Approved Organization Moderation Policy）的企业账号在全部端点最高均可设至 `6`**，未获批的常规账号必须按上表分代封顶。

---

## 9.2 模型与端点总表

> 以下完整涵盖 2025–2026 年 BFL 全部图像生成、图像编辑、工具、微调与实用端点（明确区分当前 OpenAPI 3.1.0 **在役端点** 与 **2025-10-31 已弃用端点**）。*注：同 API 下还存在视频端点 `/v1/flux-3.1-video`、`/v1/flux-3-video`、`/v1/flux-tools/video-edit-v1`、`/v1/flux-tools/video-upscale-v1`，此处仅列出全部图像相关端点。*

### 9.2.1 FLUX 3.1 & FLUX 3 图像系列（2026 年 Q4 最新代际，在役）

| 系列 | 端点 | OpenAPI Schema | 状态 | 定位与核心特性 | 参考定价（USD） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FLUX 3.1 Image** | `POST /v1/flux-3.1-image` | `Flux31ImageInputs` | **在役（最新旗舰，2026-12-03 GA）** | 文生图 + 局部/全局编辑 + 最多 10 参考图 + 涂抹 `mask`（最多 9 图+1 掩码）+ 结构化 `bounding_boxes`（1–32 框，`0`–`1` 归一化）+ `mode` (`quality`/`fast`) + `grounding` (`off`/`auto`/`force`) + 4K（16.82MP）无 16 倍数限制 | **标准牌价** — `quality`: 1MP \$0.030 / 2MP \$0.042 / 4MP \$0.060 / 8MP \$0.130 / 12MP \$0.203 / 16MP \$0.280；`fast`: 1MP \$0.015 / 2MP \$0.024 / 4MP \$0.040 / 8MP \$0.066 / 12MP \$0.089 / 16MP \$0.110<br>*(自定义宽高 / `match_first_image` / `hd`–`uhd` 按**就近** MP 档位计费，如 5MP 按 4MP 计；首发促销：2026-12-03 至 12-17 自动 5 折；12-17 至 12-31 自动 75 折)* |
| **FLUX 3 Image** | `POST /v1/flux-3-image` | `Flux3ImageInputs` | **在役（2026-10-01 发布）** | 文生图 + 编辑 + 最多 10 参考图（`>4MP` 自动缩至 `4MP`）+ prompt 内嵌 JSON 边界框（`0`–`1000` 整数网格）+ 4K（16.82MP；带参考图时自定义宽高上限 4MP；输出固定 `PNG` 且宽高对齐 16 倍数）+ `grounding`（bool）+ `resolution: "match_input"` | 768sq \$0.041 / 1k \$0.048 / **1.5k \$0.070** / 2k \$0.100 / 4k \$0.607<br>*(官网计算器核实 `1.5k` 为 \$0.070，首发日志表曾漏列该档；自定义宽高 / `match_input` **向上进档**计费，`>4MP` 按 `4k` \$0.607 计)* |
| **FLUX 3 Image Klein** | `POST /v1/flux-3-image-klein` | `Flux3ImageKleinInputs` | **在役（2026-10-15 发布）** | 5.6B 开源权重托管版（Distilled 16 步，**FLUX Kommunity License**），专注快速编辑与生成，最多 10 参考图 + prompt 内嵌 JSON 边界框（`0`–`1000` 网格）+ 4K + 支持 `seed`/`steps`/`output_format`（Base 版供 Hugging Face 本地 LoRA 训练） | 768sq \$0.008 / 1k \$0.009 / 1.5k \$0.011 / 2k \$0.014 / 4k \$0.036 |

### 9.2.2 FLUX.2 系列（2025.11–2026.04，主流生产在役）

| 模型 | 端点 | OpenAPI Schema | 状态 | 定位与核心特性 | 参考定价（首输出 MP / 新增输出 MP / 参考图每 MP） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FLUX.2 [max]** | `POST /v1/flux-2-max` | `Flux2Inputs` | **在役（2025-12-16）** | FLUX.2 最高画质 + 内置实时 Web Grounding Search + 最多 **8 参考图**（API；Playground 为 10 图）+ 4MP | 首 MP **\$0.07** / 新增 MP **+\$0.03** / 参考图 **+\$0.03/MP** |
| **FLUX.2 [pro]** | `POST /v1/flux-2-pro` | `Flux2Inputs` | **在役（固定快照）** | 生产级默认推荐（固定权重快照，适合需可复现输出的生产链路），最多 8 参考图 + 4MP | 首 MP **\$0.03** / 新增 MP **+\$0.015** / 参考图 **+\$0.015/MP** |
| **FLUX.2 [pro] (preview)** | `POST /v1/flux-2-pro-preview` | `Flux2Inputs` | **在役（2026-03-03，滚动优化）** | 最新 FLUX.2 [pro] 加速与画质升级首发通道（提速 ~2x，同价同契约） | 同 `flux-2-pro`（\$0.03 / +\$0.015 / +\$0.015/MP） |
| **FLUX.2 [flex]** | `POST /v1/flux-2-flex` | `Flux2FlexInputs` | **在役（2025-11-25；2026-01 提速 3x）** | 专攻文字排版与微小细节保留；暴露 `steps` (1–50)、`guidance` (1.5–10.0) 与 `prompt_upsampling`，最多 8 参考图 + 4MP | 首 MP **\$0.05** / 新增 MP **+\$0.05** / 参考图 **+\$0.05/MP**<br>*(即 1MP 文生图 \$0.05、单图编辑 \$0.10；注：`black-forest-labs/skills` README 曾记为 `from $0.06/MP`，以官网 `bfl.ai/pricing` 为准)* |
| **FLUX.2 [klein] 9B** | `POST /v1/flux-2-klein-9b` | `Flux2KleinInputs` | **在役（固定快照，2026-01-15）** | 亚秒级 4 步蒸馏开源模型（FLUX NCL），最多 **4 参考图**，无 prompt upsampling | 首 MP **\$0.015** / 新增 MP **+\$0.002** / 参考图 **+\$0.002/MP** |
| **FLUX.2 [klein] 9B (preview)** | `POST /v1/flux-2-klein-9b-preview` | `Flux2KleinInputs` | **在役（KV-cache 加速版）** | 最新 FLUX.2 [klein] 9B，集成 KV 缓存优化，契约与 `flux-2-klein-9b` 完全一致 | 同 `flux-2-klein-9b`（\$0.015 / +\$0.002 / +\$0.002/MP） |
| **FLUX.2 [klein] 4B** | `POST /v1/flux-2-klein-4b` | `Flux2KleinInputs` | **在役（2026-01-15）** | 最轻最快的亚秒级模型（Apache 2.0 开源权重），最多 **4 参考图**，无 prompt upsampling | 首 MP **\$0.014** / 新增 MP **+\$0.001** / 参考图 **+\$0.001/MP** |
| **FLUX.2 [dev]** / **Klein Base 4B & 9B** | **无托管 API 端点** | — | **仅开源权重（本地部署）** | 官方文档明确标注 `FLUX.2 [dev]` 与 `Klein Base 4B/9B` 仅通过 Hugging Face 提供本地推理/训练，**不提供公共托管 API**（但自训 LoRA 可上传到下方 Klein Base `-finetuned` 端点托管推理） | 免费开源（非商业 / Apache 2.0；商业自托管需订阅授权并上报用量） |

> **选型与官方口径差异说明**：
> 1. **`-preview` vs 固定快照端点**：`flux2_overview` 及各篇教程代码默认使用 `flux-2-pro-preview` / `flux-2-klein-9b-preview`（优先承载 ~2x 提速、KV-cache 与最新画质优化）；而 `openapi.json` 描述与 `llms.txt` 则标注稳定生产推荐无后缀的 `/v1/flux-2-pro` 与 `/v1/flux-2-klein-9b`（权重永久冻结，保障跨批次强可复现与模型合规审计）。两者入参/响应与价格完全一致，按业务对“最新效果 vs 固定快照”的诉求二选一即可。
> 2. **Playground 支持范围**：Playground 现已全面支持 FLUX.2 `[max]`、`[pro]`、`[flex]`、`[klein]` 以及用户上传的 LoRA Finetunes（`flux2_overview` 中“Playground 仅含 max/pro/flex”系早期遗留文案）。

### 9.2.3 FLUX.2 LoRA 托管推理端点（Public Beta，2026 年 4 月 23 日上线，在役）

> 通过 BFL Dashboard（Customization → Finetunes）上传本地训练的 `.safetensors` LoRA 权重后调用；在对应基础端点 Schema 上仅新增 `finetune_id` 与 `finetune_strength`（Beta 期与基础端点同价）。**注意**：Public Beta 期间这 6 个 `-finetuned` 端点暂未写入 `https://api.bfl.ai/openapi.json` 的 `paths` 中，基于 OpenAPI 自动生成客户端时需手动注册路径。

| 端点 | 对应基座模型 | 推理精度 | 状态 |
| :--- | :--- | :--- | :--- |
| `POST /v1/flux-2-klein-4b-finetuned` | FLUX.2 [klein] 4B | FP8 | **Public Beta** |
| `POST /v1/flux-2-klein-9b-finetuned` | FLUX.2 [klein] 9B | FP8 | **Public Beta** |
| `POST /v1/flux-2-klein-9b-kv-finetuned` | FLUX.2 [klein] 9B (KV-cached) | FP8 | **Public Beta** |
| `POST /v1/flux-2-klein-9b-kv-bf16-finetuned` | FLUX.2 [klein] 9B (KV-cached) | BF16 | **Public Beta** |
| `POST /v1/flux-2-klein-base-4b-finetuned` | FLUX.2 [klein] Base 4B | FP8 | **Public Beta** |
| `POST /v1/flux-2-klein-base-9b-finetuned` | FLUX.2 [klein] Base 9B | FP8 | **Public Beta** |

### 9.2.4 FLUX Tools 新一代专用图像工具（2026 年 5–7 月发布，在役）

| 工具名 | 端点 | OpenAPI Schema | 状态 | 核心能力 | 参考定价（USD） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FLUX Outpainting** | `POST /v1/flux-tools/outpainting-v1` | `FluxOutpaintingInputs` | **在役（2026-05-14；06-09 增 `fast` 模式）** | 无需 prompt 的画布扩图（最高 4MP），支持自定义偏移量 `reference_offset_x/y`、`auto_crop` 与 `mode` (`high`/`fast`) | `high`: 首 MP \$0.10 / 新增 MP +\$0.10（参考图免费）<br>`fast`: 首 MP \$0.045 / 新增 MP +\$0.006（参考图免费） |
| **FLUX Erase** | `POST /v1/flux-tools/erase-v1` | `Flux2EraseInputs` | **在役（2026-05-21）** | 基于 FLUX.2 Klein 9B 的无 prompt 掩码物体消除，支持 `dilate_pixels`（0–25）边缘膨胀 | 首 MP \$0.03 / 新增 MP +\$0.004 / 输入图 +\$0.004/MP |
| **FLUX Deblur** | `POST /v1/flux-tools/deblur-v1` | `Flux2DeblurInputs` | **在役（2026-06-25）** | 基于 FLUX.2 Klein 9B 的无 prompt/无掩码整图去模糊锐化（最高 4MP） | 首 MP \$0.03 / 新增 MP +\$0.004 / 输入图 +\$0.004/MP |
| **FLUX Virtual Try-On v2** | `POST /v1/flux-tools/vto-v2` | `Flux2KleinTryonInputs` | **在役（推荐，2026-07-17）** | 虚拟试衣 v2，显著提升人脸一致性与服装纹理，输入/输出最高 **4MP**（与 v1 契约完全一致） | 首 MP \$0.0375 / 新增 MP +\$0.005 / 参考图 +\$0.005/MP |
| **FLUX Virtual Try-On v1** | `POST /v1/flux-tools/vto-v1` | `Flux2KleinTryonInputs` | **在役（已被 v2 取代）** | 虚拟试衣 v1，输入上限 **2MP** | 同 `vto-v2`（\$0.0375 / +\$0.005 / +\$0.005/MP） |

### 9.2.5 FLUX.1 Kontext、FLUX 1.1 / 1.0 基础及传统工具系列

| 系列 / 模型 | 端点 | OpenAPI Schema | 状态 | 说明与迁移建议 | 参考定价（USD） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FLUX.1 Kontext [pro]** | `POST /v1/flux-kontext-pro` | `FluxKontextProInputs` | **在役（上一代）** | 统一文生图与上下文编辑（~1MP），支持彩框标注局部编辑与实验性 4 图参考；新项目建议用 FLUX.2 或 FLUX 3 | **\$0.04** / 张（4 credits） |
| **FLUX.1 Kontext [max]** | `POST /v1/flux-kontext-max` | `FluxKontextProInputs` | **在役（上一代）** | Kontext 最高品质版（排版/一致性更强），最大并发 6；新项目建议用 FLUX.2 或 FLUX 3 | **\$0.08** / 张（8 credits） |
| **FLUX.1 Kontext [dev]** | **无托管 API 端点** | — | **仅开源权重（本地部署）** | Hugging Face `black-forest-labs/FLUX.1-Kontext-dev`，仅支持图像编辑模式（非商业许可，可通过 `bfl.ai/licensing` 商业授权） | 免费开源（非商业） |
| **FLUX1.1 [pro]** | `POST /v1/flux-pro-1.1` | `FluxPro11Inputs` | **在役** | 经典高速文生图模型，支持 `image_prompt`（Flux Redux） | **\$0.04** / 张（4 credits） |
| **FLUX1.1 [pro] Ultra / Raw** | `POST /v1/flux-pro-1.1-ultra` | `FluxUltraInput` | **在役** | 4MP 超高分辨率 + `"raw": true` 纪实自然摄影布尔开关（**非独立端点，亦非 `/v1/flux-pro-1.1` 参数**）+ `image_prompt` 混图 | **\$0.06** / 张（6 credits，Ultra 与 Raw 同价） |
| **FLUX.1 [dev]** | `POST /v1/flux-dev` | `FluxDevInputs` | **在役** | FLUX.1 开源架构托管版，暴露 `steps` (1–50) 与 `guidance` (1.5–5.0) | **\$0.025** / 张（2.5 credits，以响应 `cost` 为准） |
| **FLUX.1 Fill [pro]** | `POST /v1/flux-pro-1.0-fill` | `FluxProFillInputs` | **在役** | 掩码/Alpha 通道 Inpainting & Outpainting | **\$0.05** / 张（5 credits） |
| **FLUX.1 Expand [pro]** | `POST /v1/flux-pro-1.0-expand` | `FluxProExpandInputs` | **在役** | 四边像素扩展 Outpainting（`top`/`bottom`/`left`/`right`） | **\$0.05** / 张（5 credits，以响应 `cost` 为准） |
| **FLUX.1 [pro] (1.0)** | `POST /v1/flux-pro` | *(已移除)* | **已弃用（2025-10-31）** | 官方已于 2025-10-31 正式停用，迁移至 `/v1/flux-pro-1.1` 或 `/v1/flux-kontext-pro` | — |
| **FLUX.1 Canny [pro]** | `POST /v1/flux-pro-1.0-canny` | *(已移除)* | **已弃用（2025-10-31）** | 官方已于 2025-10-31 正式停用，建议迁移至 FLUX.2 / FLUX 3 参考图或上下文编辑工作流 | — |
| **FLUX.1 Depth [pro]** | `POST /v1/flux-pro-1.0-depth` | *(已移除)* | **已弃用（2025-10-31）** | 官方已于 2025-10-31 正式停用，建议迁移至 FLUX.2 / FLUX 3 参考图或上下文编辑工作流 | — |

### 9.2.6 旧版 FLUX.1 Finetuning API 与现存管理/实用端点

| 端点 | 方法 | OpenAPI Schema | 状态（截至 2026-12） | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `/v1/get_result` | `GET` | Query `id` → `ResultResponse \| SettledCostResultResponse` | **在役** | 任务结果查询（**必须直接 GET 初始响应返回的 `polling_url`**；⚠️ `openapi.json` 全站 32 个路径中唯独该接口漏标了 `security`，但运行时仍须携带 `x-key` 请求头） |
| `/v1/credits` | `GET` | `CreditsResponse` | **在役** | 查询当前账户积分余额（`credits`） |
| `/v1/licenses/models/{model_slug}/usage` | `POST` | `Usage` *(Licenses OpenAPI)* | **在役** | 自托管开源权重商业授权（Open Weights Licensing）生成次数上报端点（见 9.3.11.D） |
| `/v1/my_finetunes` | `GET` | `MyFinetunesResponse` | **公告弃用但仍在 OpenAPI 保留** | 列出用户旧版 `finetune_id`（2025-10-31 公告宣称废弃全部旧版 Finetuning 相关接口，但 2026-12 `openapi.json` 与 `llms.txt` 仍保留，且操作级 `servers` 锁定 `https://api.bfl.ai`；新 FLUX.2 LoRA 改在 Dashboard 管理） |
| `/v1/finetune_details` | `GET` | Query `finetune_id` → `FinetuneDetailResponse` | **公告弃用但仍在 OpenAPI 保留** | 查询旧版 `finetune_id` 训练元数据（同上，操作级 `servers` 锁定 `https://api.bfl.ai`） |
| `/v1/delete_finetune` | `POST` | `DeleteFinetuneInputs` | **公告弃用但仍在 OpenAPI 保留** | 删除旧版 `finetune_id`（同上，操作级 `servers` 锁定 `https://api.bfl.ai`） |
| `/v1/flux-pro-1.1-ultra-finetuned` | `POST` | `FinetuneFluxUltraInput` | **公告弃用但仍在 OpenAPI 保留** | 2025-10-31 弃用公告明确列出该端点，但 2026-12 实时 `openapi.json` 仍保留完整 Schema（操作级 `servers` 锁定 `https://api.bfl.ai`） |
| `/v1/finetune` | `POST` | *(已移除)* | **已弃用下线（2025-10-31）** | 旧版云端训练提交接口已停用；新路径改为本地训练 LoRA 后上传至 Dashboard + FLUX.2 `-finetuned` 推理 |
| `/v1/flux-pro-finetuned` / `1.0-fill-finetuned` / `1.0-canny-finetuned` / `1.0-depth-finetuned` | `POST` | *(已移除)* | **已弃用下线（2025-10-31）** | 全部随 2025-10-31 Finetuning API 退役移除 |

---

## 9.3 逐模型/端点接口与全量参数表

> **通用字段与全局契约提示**：
> - `user`（`string | null`，长度 1–256，正则 `^[^\x00]*$`）：所有实时 OpenAPI 生成/编辑端点均支持，用于调用平台透传终端用户不透明标识。
> - **`additionalProperties: false` 未知字段严格校验**：`Flux31ImageInputs`（及子对象 `Flux31BoundingBox`）、`Flux3ImageInputs`、`Flux3ImageKleinInputs`、`FluxOutpaintingInputs`（以及全部视频端点 Schema）均开启了 `additionalProperties: false`，传入任何非本端点定义的字段（如跨代残留的 `seed`、`input_image`、`negative_prompt` 等）会立即触发 HTTP `422`；其余 FLUX.2 / FLUX.1 Schema 未显式声明 `additionalProperties: false`。
> - `webhook_url`（`string<uri> | null`，长度 1–2083，运行时仅支持 `HTTPS`）与 `webhook_secret`（`string | null`，通过 `X-Webhook-Secret` 回调请求头原样回传）：大多数端点支持，但**`/v1/flux-3-image`、`/v1/flux-3-image-klein`、`/v1/flux-tools/outpainting-v1`（以及视频端点 `/v1/flux-3-video`、`/v1/flux-tools/video-edit-v1`）均不支持传入 `webhook_url` / `webhook_secret`**——尤其注意 `outpainting-v1`、`flux-3-video`、`video-edit-v1` 在 `openapi.json` 的 `200` 响应中虽误列了 `AsyncWebhookResponse`，但请求体 Schema 设了 `additionalProperties: false` 且无 Webhook 字段，传参会直接报 HTTP `422`，必须统一走 `polling_url` 轮询！
> - **无 `negative_prompt` 与无批量 `n` 参数**：FLUX 全系模型均不支持反向提示词参数（且不建议在 `prompt` 内堆砌否定词，应直接正向描述期望画面），单次请求固定生成 1 张图像。
> - 公共枚举 `OutputFormat` = `"jpeg" | "png" | "webp"`（`flux-3.1-image` 与 `flux-3-image-klein` 仅支持 `"jpeg" | "png"`，`flux-3-image` 无该字段且固定输出 PNG）。

---

### 9.3.1 FLUX 3.1 Image：`POST /v1/flux-3.1-image`（`Flux31ImageInputs`）

> **注意**：该端点开启 `additionalProperties: false`，**不支持 `seed`、`steps`、`input_image` 等字段**（传入即报 HTTP `422`）；且当前暂未部署于 EU/EEA 区域，调用须走 `api.bfl.ai` 或 `api.us.bfl.ai`。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空自由文本 | 图像生成或编辑指令；多图时在 prompt 中用 `image 1`、`image 2` 等指代，配合 `bounding_boxes` 时用 `<id>` 与 `<ref_image_0>` 对应 |
| `images` | `string \| string[] \| null` | 否 | `null` | 最多 **10 张**（传入 `mask` 时最多 **9 张**），单张 ≤ 20 MB | 参考图 HTTP(S) URL 或 Base64（支持 `data:image/...;base64,` Data URI）；第一张为编辑目标图 |
| `mask` | `string \| null` | 否 | `null` | HTTP(S) URL 或 Base64 PNG，需与 `images[0]` 纵横比一致 | 局部编辑涂抹掩码（独立传 `mask` 时占第 10 个图槽，也可作为 `images` 元素传入）：**白色 (255)** 允许修改，**黑色 (0)** 像素级严格锁定保留 `images[0]` 原像素，**灰色**线性 Alpha 混合 |
| `aspect_ratio` | `string` | 否 | `"auto"` | `"21:9"`, `"2:1"`, `"16:9"`, `"3:2"`, `"7:5"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"5:7"`, `"2:3"`, `"9:16"`, `"1:2"`, `"9:21"`, `"match_first_image"`, `"auto"` | 17 项枚举。当同时传入 `width` 和 `height` 时被忽略 |
| `resolution` | `string` | 否 | `"auto"` | `"1MP"`, `"2MP"`, `"4MP"`, `"8MP"`, `"12MP"`, `"16MP"`, `"1k"`, `"2k"`, `"4k"`, `"hd"`, `"fhd"`, `"qhd"`, `"uhd"`, `"match_first_image"`, `"auto"` | 15 项枚举。`1k`/`2k`/`4k` 对应 1024²/2048²/4096² 等面积像素；`hd`/`fhd`/`qhd`/`uhd` 默认设定 `16:9` 横屏帧（1280×720 / 1920×1080 / 2560×1440 / 3840×2160），显式搭配 `aspect_ratio: "9:16"` 可输出对应竖屏视频帧。传入 `width`+`height` 时被忽略 |
| `width` | `integer \| null` | 否 | `null` | 与 `height` 成对传入；最小边 ≥ 177px，总面积 `250,000`–`16,822,272` px（0.25–16.82 MP），宽高比 ≤ 8:1 | **无 16 倍数限制**，可传任意精确像素；覆盖 `aspect_ratio` 和 `resolution` |
| `height` | `integer \| null` | 否 | `null` | 同 `width` 约束 | 必须与 `width` 同时传入 |
| `mode` | `string` | 否 | `"quality"` | `"fast"`, `"quality"` | `quality` 追求极致细节/文字/4K；`fast` 低延迟高吞吐且更低价 |
| `grounding` | `string` | 否 | `"off"` | `"auto"`, `"force"`, `"off"` | 联网检索真实世界参考图与事实：`off` 禁用、`auto` 模型自判、`force` 强制检索（失败时优雅回退） |
| `bounding_boxes` | `Flux31BoundingBox[] \| null` | 否 | `null` | 1 – **32** 个对象 | 结构化布局与局部元素移动/替换/删除控制，详见下方子结构 |
| `output_format` | `string` | 否 | `"jpeg"` | `"jpeg"`, `"png"` | **仅支持 `jpeg` 和 `png`**（不支持 `webp`） |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `4`（Schema 声明 `0`–`6`，无组织审批策略时最大 **`4`**） | 内容审核容忍度，`0` 最严格 |
| `version` | `string` | 否 | `"latest"` | 常量 `"latest"` | 端点行为版本 |
| `webhook_url` | `string<uri> \| null` | 否 | `null` | 合法 URI（1–2083 字符） | 异步回调 URL |
| `webhook_secret` | `string \| null` | 否 | `null` | 任意字符串 | 回调校验密钥（通过 `X-Webhook-Secret` 返回） |
| `user` | `string \| null` | 否 | `null` | 长度 1–256（无 NUL 字符） | 终端用户标识 |

**`Flux31BoundingBox` 子对象结构**（坐标均为 `[y_min, x_min, y_max, x_max]`，归一化浮点数 `0.0`–`1.0`，左上角为原点）：
- `id` (`string | null`, max 64)：对象标识符，默认 `obj_N`；自定义时须**以字母开头，仅含字母、数字与下划线**（`[A-Za-z][A-Za-z0-9_]*`），在 `prompt` 中以 `<id>` 引用。
- `desc` (`string | null`, max 1000)：对象视觉描述（排版文字建议在 `desc` 中用引号精确包裹目标文本）。
- `bbox` (`number[] | null`)：**仅文生图布局模式**（未传 `images`）下对象在输出图中的位置框。
- `from` (`string | null`)：**编辑模式**（传入 `images`）下指定来源，**0 基索引** `"ref_image_N"`（如 `"ref_image_0"` 对应 `images[0]`，`"ref_image_1"` 对应 `images[1]`）或 `"target"`（新增/替换对象）；与 `src_bbox` / `tgt_bbox` 配合替代 `bbox`。
- `src_bbox` (`number[] | null`)：编辑模式下对象在输入参考图中的源框（⚠️ **校验避坑**：当 `from` 为 `"target"` 时**必须省略 `src_bbox`**，同时传入 `from: "target"` 与 `src_bbox` 会直接返回 HTTP `422`！）。
- `tgt_bbox` (`number[] | null`)：编辑模式下对象在输出图中的目标框；设为 `null` 表示从画面中消除该对象并补全背景。

| 编辑动作 | `from` | `src_bbox` | `tgt_bbox` | 行为效果 |
| :--- | :--- | :--- | :--- | :--- |
| **保留锚定 (Keep)** | `"ref_image_0"` | 源位置框 | 与 `src_bbox` 相同 | 将该对象锚定在原位不动 |
| **移动 / 缩放 (Move / Resize)** | `"ref_image_0"` | 源位置框 | 新目标框 | 将对象迁移或缩放至新位置 |
| **新增 / 替换 (New / Replace)** | `"target"` | **必须省略**（传值报 `422`） | 目标生成框 | 在 `tgt_bbox` 内生成 `desc` 描述的新内容 |
| **消除对象 (Remove)** | `"ref_image_0"` | 源位置框 | `null` | 擦除该对象并自然补全后方背景 |

```json
{
  "prompt": "In <ref_image_0>, move the ceramic vase <vase_1> to the right, replace the top headline with \"MONOLITH\" <title_1>, remove the stray cup <cup_1>, and keep the wooden table <table_1> unchanged.",
  "images": ["https://example.com/poster.jpg"],
  "aspect_ratio": "match_first_image",
  "resolution": "match_first_image",
  "bounding_boxes": [
    {"id": "table_1", "from": "ref_image_0", "src_bbox": [0.70, 0.05, 0.98, 0.95], "tgt_bbox": [0.70, 0.05, 0.98, 0.95], "desc": "Warm oak table surface."},
    {"id": "vase_1", "from": "ref_image_0", "src_bbox": [0.35, 0.15, 0.75, 0.40], "tgt_bbox": [0.35, 0.60, 0.75, 0.85], "desc": "Matte terracotta ceramic vase."},
    {"id": "title_1", "from": "target", "tgt_bbox": [0.06, 0.08, 0.20, 0.92], "desc": "Bold charcoal sans-serif headline reading \"MONOLITH\"."},
    {"id": "cup_1", "from": "ref_image_0", "src_bbox": [0.62, 0.44, 0.74, 0.54], "tgt_bbox": null, "desc": "Small white coffee cup."}
  ]
}
```

---

### 9.3.2 FLUX 3 Image：`POST /v1/flux-3-image`（`Flux3ImageInputs`）

> **注意**：该端点严格拒绝未知字段（HTTP `422`），**不支持** `seed`、`input_image`、`output_format`、`webhook_url`、`bounding_boxes` 独立字段；**交付输出图像格式固定为 `PNG`**，且**实际交付输出尺寸自动对齐为 `16` 的倍数**。计费采用**向上进档**规则（自定义 `width`×`height` 与 `match_input` 按像素数不少于目标面积的最小档位计费，故 `> 4 MP` 直接按 `4k` 档 **\$0.607** 计费，区别于 FLUX 3.1 的就近档位计费）。边界框通过 JSON 数组字符串直接拼接在 `prompt` 末尾（详见表后格式说明）。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空自由文本 | 生成或编辑提示词（自动判定模式，无 `mode` 字段） |
| `images` | `string \| string[] \| null` | 否 | `null` | 1 – **10 张** HTTP(S) URL 或 Base64（单图 `≥ 256×256` 且 `≤ 16 MP`） | 参考或待编辑图像列表：**`> 4 MP`（至 `16 MP`）的参考图会在推理前自动等比降采样至 `4 MP`**；`> 16 MP` 返回 HTTP **`400`**，`< 256×256` 返回 HTTP **`422`** |
| `aspect_ratio` | `string` | 否 | `"auto"` | `"21:9"`, `"2:1"`, `"16:9"`, `"3:2"`, `"7:5"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"5:7"`, `"2:3"`, `"9:16"`, `"1:2"`, `"9:21"`, `"auto"` | 16 项枚举。`auto` 下优先遵从 prompt，其次保持首张参考图构图，无参考图默认 `1:1`。传入 `width`+`height` 时忽略 |
| `resolution` | `string` | 否 | `"1k"` | `"768sq"`, `"1k"`, `"1.5k"`, `"2k"`, `"4k"`, `"match_input"` | 等像素面积档位。`match_input` 仅用于编辑（保持首张参考图尺寸，超过 4MP 时缩至 4MP，计费向上取整至覆盖该像素数的最小档位）。传入 `width`+`height` 时忽略 |
| `width` | `integer \| null` | 否 | `null` | `[256, 6256]`，宽高比 ≤ 8:1 | 须与 `height` 成对传入，覆盖 `resolution` 与 `aspect_ratio`；最终交付尺寸取整为 **`16` 的倍数**，计费**向上进档**（`> 4 MP` 按 `4k` \$0.607 计） |
| `height` | `integer \| null` | 否 | `null` | `[256, 6256]`；总面积 ≤ `16,822,272` px（纯文生图），**带参考图时总面积 ≤ `4,194,304` px (4MP)** | 须与 `width` 成对传入；最终交付尺寸取整为 **`16` 的倍数** |
| `grounding` | `boolean` | 否 | `true` | `true`, `false` | 开启时允许联网网页搜索与搜图增强（**注意与 FLUX 3.1 的三态字符串不同，且默认开启**） |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `4`（无组织审批策略上限 **`4`**） | 内容审核容忍度 |
| `version` | `string` | 否 | `"latest"` | 常量 `"latest"` | 端点版本标识 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

**FLUX 3 Image & FLUX 3 Image Klein Prompt 内嵌 JSON 边界框契约（⚠️ 注意与 FLUX 3.1 的破坏性差异与踩坑点！）**：
1. **坐标系为 `0`–`1000` 整数网格**（左上角 `[0, 0]`，右下角 `[1000, 1000]`），顺序为 **`[top, left, bottom, right]`**（而 FLUX 3.1 `bounding_boxes` 字段为 `0.0`–`1.0` 浮点数）。
2. **拼接方式与编辑字段差异**：在自然语言描述中用 `<id>` 标记对象，空一格后直接将 JSON 数组序列化拼入 `prompt` 字符串末尾：
   - **文生图布局**：每项含 `id`、`bbox` (`[top, left, bottom, right]`)、`desc`。
   - **图像编辑**：使用 `from`、`src_bbox`、`tgt_bbox`、`desc`——保留锚定传 `"from": "ref_image_0"` 且 `src_bbox == tgt_bbox`；移动/缩放传新 `tgt_bbox`；**新增/替换对象必须传 `"from": null, "src_bbox": null, "tgt_bbox": [...]`**（区别于 FLUX 3.1 的 `"from": "target"` 且省略 `src_bbox`！）；**删除对象**传 `"from": "ref_image_0", "src_bbox": [...], "tgt_bbox": null`。
3. **标签对齐与最小框体避坑**：JSON 数组中的每个 `id` 均应在前半段自然语言指令中以 `<id>` 显式提及（注：官方教程 `flux3_image_bounding_boxes`“Move an element”示例中 `rows` 定义了 `needle_1` 却在指令文本中漏写了 `<needle_1>`，完整正确写法见 API 参考 `generate-an-image-with-flux-3`）；此外**新增元素的框体切勿过小**（官方实测约 `40×25 px` 的微框常导致新元素不出现）。

```json
{
  "prompt": "In <ref_image_0>, move the knight <knight_1> up the cliff, add a golden bird <bird_1>, and remove the orange cat <cat_1>. [{\"id\": \"knight_1\", \"from\": \"ref_image_0\", \"src_bbox\": [500, 150, 850, 350], \"tgt_bbox\": [194, 55, 544, 255], \"desc\": \"Miniature grey woolen knight.\"}, {\"id\": \"bird_1\", \"from\": null, \"src_bbox\": null, \"tgt_bbox\": [450, 500, 480, 530], \"desc\": \"Small mechanical golden bird.\"}, {\"id\": \"cat_1\", \"from\": \"ref_image_0\", \"src_bbox\": [265, 40, 855, 400], \"tgt_bbox\": null, \"desc\": \"Orange tabby cat.\"}]",
  "images": ["https://example.com/scene.webp"],
  "aspect_ratio": "auto"
}
```

---

### 9.3.3 FLUX 3 Image Klein：`POST /v1/flux-3-image-klein`（`Flux3ImageKleinInputs`）

> 托管版运行 5.6B Distilled 模型（**FLUX Kommunity License**）且服务端自动执行 Prompt Upsampling；**完整支持与 9.3.2 节完全相同的 `0`–`1000` 整数网格 Prompt 内嵌 JSON 边界框**。
> ⚠️ **官方“仅切端点即可兼容”说法纠偏**：官方 Release Notes 曾宣称 *“A FLUX 3 Image request runs on Klein by switching the endpoint”*，**实测并不成立**——`Flux3ImageKleinInputs` 同样开启了 `additionalProperties: false`，但**没有 `grounding` 与 `version` 字段**，且 `resolution` **无 `"match_input"` 枚举**（编辑默认自动保持首图尺寸）；原样将带有 `grounding`、`version` 或 `"match_input"` 的 FLUX 3 Image 请求发给 `/v1/flux-3-image-klein` 会直接报 **HTTP `422`**！

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空自由文本 | 生成或编辑提示词 |
| `images` | `string \| string[] \| null` | 否 | `null` | 1 – **10 张** HTTP(S) URL 或 Base64 | 参考图列表，首图为编辑主图并决定默认输出尺寸 |
| `aspect_ratio` | `string` | 否 | `"auto"` | 同 `flux-3-image` 16 项枚举（`21:9`..`9:21`, `auto`） | 编辑默认继承首图比例；**文生图 `auto` 缺省回退 `16:9`**（区别于 `flux-3-image` 的 `1:1`！）。传入 `width`+`height` 时忽略 |
| `resolution` | `string \| null` | 否 | `null` | `"768sq"`, `"1k"`, `"1.5k"`, `"2k"`, `"4k"` | **不含 `"match_input"`**；省略时文生图默认 `1k`，编辑默认保持首图尺寸（显式设 `aspect_ratio` 时取首图最近档位） |
| `width` | `integer \| null` | 否 | `null` | `[64, 6256]` | 须与 `height` 成对传入，下限比 FLUX 3 Image 更低（64px 起） |
| `height` | `integer \| null` | 否 | `null` | `[64, 6256]`；`width × height ≤ 16,822,272` px (16.8 MP) | 须与 `width` 成对传入（未设带参考图 4MP 上限） |
| `seed` | `integer \| null` | 否 | `null`（随机） | `0` – `4,294,967,295`（uint32） | 复现随机种子（**FLUX 3 系唯一支持 `seed` 的图像端点**） |
| `steps` | `integer \| null` | 否 | `16` | `1` – `16` | 去噪推理步数（**FLUX 3 系唯一支持 `steps` 的图像端点**） |
| `output_format` | `string` | 否 | `"jpeg"` | `"jpeg"`, `"png"` | **默认 `jpeg`**，仅支持 `jpeg` 和 `png`（不支持 `webp`） |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `4`（无组织审批策略上限 **`4`**） | 内容审核容忍度 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### 附：FLUX 3.1 Image vs FLUX 3 Image vs FLUX 3 Image Klein 跨端点迁移差异对照表

> 三个端点均设 `additionalProperties: false`，跨端点切换时必须按此表裁剪/转换字段，否则必触发 HTTP `422`：

| 对比维度 | `POST /v1/flux-3.1-image` | `POST /v1/flux-3-image` | `POST /v1/flux-3-image-klein` |
| :--- | :--- | :--- | :--- |
| **`mode`** | `"quality"`（默认）\| `"fast"` | **不支持**（传参报 `422`） | **不支持**（传参报 `422`） |
| **`grounding`** | 三态字符串 `"off"`（默认）\| `"auto"` \| `"force"` | 布尔值 `true`（默认）\| `false` | **不支持**（传参报 `422`） |
| **`version`** | `"latest"`（默认） | `"latest"`（默认） | **不支持**（传参报 `422`） |
| **`seed` & `steps`** | **不支持**（传参报 `422`） | **不支持**（传参报 `422`） | **支持**（`seed`: uint32；`steps`: `1`–`16` 默认 `16`） |
| **涂抹掩码 `mask`** | **支持**（最多 9 图 + 1 掩码） | **不支持**（传参报 `422`） | **不支持**（传参报 `422`） |
| **边界框传参与语法** | 独立 `bounding_boxes` 数组（`0.0`–`1.0` 浮点；新增传 `"from": "target"` 且**必须省略 `src_bbox`**） | 拼入 `prompt` 末尾 JSON 字符串（`0`–`1000` 整数；新增传 `"from": null, "src_bbox": null`） | 同 `flux-3-image`（`0`–`1000` 整数内嵌 `prompt`） |
| **文生图 `aspect_ratio: "auto"` 缺省回退** | 由模型按提示词自决 | 无比例暗示时回退 **`1:1`** | 无比例暗示时回退 **`16:9`** |
| **保持首图尺寸写法** | `aspect_ratio` 与 `resolution` 设 `"match_first_image"` | `resolution` 设 `"match_input"`（上限 4MP） | 省略 `resolution`（默认跟随首图，**传 `"match_input"` 报 `422`**） |
| **自定义 `width × height` 约束** | 单边 `≥ 177px`，总面积 `0.25`–`16.82 MP`，**无 16 倍数限制** | 单边 `[256, 6256]`，文生图 `≤ 16.82 MP`、**带参考图 `≤ 4 MP`**，交付取整 16 倍数 | 单边 `[64, 6256]`，总面积 `≤ 16.82 MP` |
| **`output_format`** | `"jpeg"`（默认）\| `"png"` | **无此字段**（固定输出 `PNG`，传参报 `422`） | `"jpeg"`（默认）\| `"png"` |
| **`webhook_url` / `webhook_secret`** | **支持** | **不支持**（传参报 `422`） | **不支持**（传参报 `422`） |
| **自定义尺寸计费取整** | 按**就近** MP 档位（`1/2/4/8/12/16 MP`）计费 | **向上进档**计费（`> 4 MP` 一律按 `4k` \$0.607 计） | 按 `768sq`–`4k` 档位（\$0.008–\$0.036）计费 |

---

### 9.3.4 FLUX.2 [max] / [pro] / [pro] (preview)：`POST /v1/flux-2-max`、`/v1/flux-2-pro`、`/v1/flux-2-pro-preview`（`Flux2Inputs`）

> 三个端点共享完全一致的 `Flux2Inputs` Schema。输出尺寸须为 **16 的倍数**，最小 `64×64`，最大 **`4 MP = 4,194,304 px`**（如 `2048×2048`，定义 `1 MP = 1024×1024 = 1,048,576 px`）；`width`/`height` **省略或传 `null`** 时，**纯文生图默认输出 `1024×1024`（`1 MP`）**，带参考图编辑时默认匹配首张输入参考图尺寸。API 最多支持 **8 张**输入参考图（Playground 支持 10 张），**单张参考图输入上限为 `≤ 20 MB` 且 `≤ 20 MP`**（超过 `4 MP` 或多图超过 `1 MP` 时服务端按 9.1 节规则自动内部降采样）。
> ⚠️ **OpenAPI `default: 0` 哨兵值泄漏避坑**：`openapi.json` 中 `Flux2Inputs`、`Flux2FlexInputs`、`Flux2KleinInputs` 的 `width` 与 `height` 一方面定义了 `{"type": "integer", "minimum": 64}`，另一方面却泄漏了后端内部表示自动尺寸的哨兵值 `"default": 0`。**客户端与 OpenAPI Codegen 工具严禁在请求体中发送 `"width": 0` 或 `"height": 0`（因 `0 < 64` 无法通过自身 Schema 校验，会直接返回 HTTP `422`），使用自动尺寸时必须省略该字段或传 `null`！**

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空文本（支持纯文本、HEX 精准色号如 `#02eb3c` 及 JSON 结构化 Prompt） | 生成或编辑指令；`flux-2-max` 会按需自动触发实时 Web Grounding Search |
| `disable_pup` | `boolean` | 否 | `false` | `true`, `false` | 禁用自动 Prompt Upsampling。FLUX.2 [pro] 和 [max] **默认开启**提示词扩写；设为 `true` 则严格按原始字面 prompt 生成 |
| `input_image` | `string \| null` | 否 | `null` | HTTP(S) URL 或 Base64 字符串（单图 **≤ 20 MB / ≤ 20 MP**） | 第 1 张输入/参考图像 |
| `input_image_2` .. `input_image_8` | `string \| null` | 否 | `null` | HTTP(S) URL 或 Base64 字符串（每张 **≤ 20 MB / ≤ 20 MP**） | 第 2 至第 8 张参考图像（共 7 个独立具名字段：`input_image_2`, `input_image_3`, `input_image_4`, `input_image_5`, `input_image_6`, `input_image_7`, `input_image_8`） |
| `width` | `integer \| null` | 否 | `null`（文生图默认 `1024`，编辑跟随首图） | `>= 64`，须为 **16 的倍数**，`width × height ≤ 4,194,304` (`4 MP`) | 输出宽度（px）；省略或传 `null` 时按自动尺寸处理（**切勿传 `0`**） |
| `height` | `integer \| null` | 否 | `null`（文生图默认 `1024`，编辑跟随首图） | `>= 64`，须为 **16 的倍数**，`width × height ≤ 4,194,304` (`4 MP`) | 输出高度（px）；省略或传 `null` 时按自动尺寸处理（**切勿传 `0`**） |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**，Schema 声明最大 `6`） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出图像格式 |
| `webhook_url` | `string<uri> \| null` | 否 | `null` | 合法 URI（1–2083 字符） | 异步完成回调 URL |
| `webhook_secret` | `string \| null` | 否 | `null` | 任意字符串 | Webhook 校验密钥（`X-Webhook-Secret`） |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

---

### 9.3.5 FLUX.2 [flex]：`POST /v1/flux-2-flex`（`Flux2FlexInputs`）

> 在 `Flux2Inputs` 基础上，将 `disable_pup` 替换为正向布尔 `prompt_upsampling`（默认 `true`），并新增 `steps`、`guidance`、`input_image_blob_path`。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空文本 | 生成或编辑指令（擅长排版与微小细节保留） |
| `prompt_upsampling` | `boolean \| null` | 否 | **`true`** | `true`, `false` | 是否启用提示词扩写（**注意默认值为 `true`**，区别于 FLUX.1 系列的 `false`） |
| `input_image` .. `input_image_8` | `string \| null` | 否 | `null` | HTTP(S) URL 或 Base64 字符串 | 最多 **8 张**参考图（同 `Flux2Inputs`） |
| `input_image_blob_path` | `string \| null` | 否 | `null` | 字符串 | 输入图像的 Blob 存储路径（OpenAPI 专有字段） |
| `width` | `integer \| null` | 否 | `null`（自动尺寸） | `>= 64`（16 倍数，`width × height ≤ 4,194,304` `4MP`） | 输出宽度（px）；省略或 `null` 时自动取 `1024` 或跟随首图（**禁传 `0`**） |
| `height` | `integer \| null` | 否 | `null`（自动尺寸） | `>= 64`（16 倍数，`width × height ≤ 4,194,304` `4MP`） | 输出高度（px）；省略或 `null` 时自动取 `1024` 或跟随首图（**禁传 `0`**） |
| `steps` | `integer \| null` | 否 | **`50`** | `1` – `50` | 推理步数，越高细节与真实感越强 |
| `guidance` | `number \| null` | 否 | **`5.0`** | `1.5` – `10.0` | 提示词引导系数（高值提升遵循度但可能降低自然真实感） |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出图像格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

---

### 9.3.6 FLUX.2 [klein] 4B / 9B / 9B (preview) 及 LoRA `-finetuned` 变体（`Flux2KleinInputs`）

- **基础端点**：`POST /v1/flux-2-klein-4b`、`POST /v1/flux-2-klein-9b`、`POST /v1/flux-2-klein-9b-preview`
- **LoRA 推理端点（Public Beta，未收录于 `openapi.json`）**：`POST /v1/flux-2-klein-4b-finetuned`、`POST /v1/flux-2-klein-9b-finetuned`、`POST /v1/flux-2-klein-9b-kv-finetuned`、`POST /v1/flux-2-klein-9b-kv-bf16-finetuned`、`POST /v1/flux-2-klein-base-4b-finetuned`、`POST /v1/flux-2-klein-base-9b-finetuned`
- **训练基座与托管端点映射说明**：LoRA 权重在本地统一基于未蒸馏的 `FLUX.2 [klein] Base`（4B 或 9B）训练并导出 `.safetensors`；但在 Dashboard（**Customization → Finetunes**）上传或编辑详情页时，用户选择的 **`Base Model`（可选 `Base` 原版或同参数量的蒸馏版 `4B / 9B / 9B KV`，上传后仍可随时切换）+ `Precision`（默认 `FP8`，`BF16` 仅支持 `9b-kv`）** 决定实际承载推理的 `-finetuned` 端点，调用方请求路径必须与 Dashboard 当前所选配置严格一致。跨组织共享 LoRA 的推理扣费**始终计入发起请求方 API Key 所属组织**。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空文本 | **无内置 Prompt Upsampling**，建议编写完整详尽描述；使用 LoRA 时需包含配置的触发词 |
| `input_image` .. `input_image_4` | `string \| null` | 否 | `null` | HTTP(S) URL 或 Base64 字符串 | 最多 **4 张**参考图（`input_image`, `input_image_2`, `input_image_3`, `input_image_4`） |
| `width` | `integer \| null` | 否 | `null`（自动尺寸） | `>= 64`（16 倍数，`width × height ≤ 4,194,304` `4MP`） | 输出宽度（px）；省略或 `null` 时自动取 `1024` 或跟随首图（**禁传 `0`**） |
| `height` | `integer \| null` | 否 | `null`（自动尺寸） | `>= 64`（16 倍数，`width × height ≤ 4,194,304` `4MP`） | 输出高度（px）；省略或 `null` 时自动取 `1024` 或跟随首图（**禁传 `0`**） |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出图像格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |
| **`finetune_id`** *(仅 `-finetuned` 端点)* | `string` | **`-finetuned` 必填** | — | 自有 LoRA 填名称（Dashboard 上传命名校验仅允许**小写字母、数字、连字符和下划线** `[a-z0-9_-]`，如 `my-lora`）；跨组织共享填 `{owner_org_id}/{lora_name}` | 单次请求仅支持挂载 1 个 LoRA，且端点须严格匹配上传时选定的基座模型与精度（FP8/BF16） |
| **`finetune_strength`** *(仅 `-finetuned` 端点)* | `number` | 否 | **`1.0`** | 浮点数（沿用 BFL 微调通用范围 `0.0` – `2.0`）；过拟合压制提示词时建议在 `0.7`–`0.9` 固定 `seed` 扫描调优 | LoRA 推理融合权重强度（`0.0` 无影响，`1.0` 满额融合；若上传时设置了触发词须写入 `prompt`） |

---

### 9.3.7 FLUX.1 Kontext [pro] & [max]：`POST /v1/flux-kontext-pro`、`/v1/flux-kontext-max`（`FluxKontextProInputs`）

> 注意：实时 OpenAPI `FluxKontextProInputs` 中 `output_format` 默认值为 **`"png"`**、枚举为 `"jpeg" | "png" | "webp"`（部分早期指南正文仍沿袭旧文案写默认 `"jpeg"`，需固定格式时建议显式传参）；且 **不暴露** `width`/`height`/`steps`/`guidance`（由 `aspect_ratio` 控制或自动匹配输入图尺寸并取整至 32 倍数）。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 非空文本 | 不传 `input_image` 时为文生图；传入 `input_image` 时为上下文编辑指令（改字推荐用引号如 `Replace 'joy' with 'BFL'`） |
| `input_image` | `string \| null` | 否 | `null` | Base64 或 HTTP(S) URL（单图 **≤ 20 MB 或 ≤ 20 MP**） | 主参考/待编辑图像；原生支持 **Annotation Boxes**（在输入图上直接绘制亮色标注框配合 prompt 做局部/文字重排编辑，生成结果自动去除标注框） |
| `input_image_2` .. `input_image_4` | `string \| null` | 否 | `null` | Base64 或 HTTP(S) URL | 实验性多图参考槽位（OpenAPI 标注 `*Experimental Multiref*`） |
| `aspect_ratio` | `string \| null` | 否 | `null`（文生图默认 **`1:1` `1024×1024`**；编辑跟随输入图） | `"21:9"` 到 `"9:21"`（等价 `7:3` 到 `3:7`）之间的任意合法比例字符串（如 `"16:9"`, `"1:1"`） | 目标纵横比，输出总像素约 **`~1MP`**（编辑取整至 32 倍数） |
| `prompt_upsampling` | `boolean` | 否 | `false` | `true`, `false` | 是否启用提示词扩写 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6`（现行 OpenAPI 与官方文档统一标注 `0`–`6`；历史早期上线时编辑模式曾收紧至 `≤ 2`） | 内容审核容忍度（`0` 最严格） |
| `output_format` | `string \| null` | 否 | **`"png"`** *(OpenAPI)* | `"jpeg"`, `"png"`, `"webp"` | 输出格式（实时 OpenAPI 默认 `"png"` 并支持 `webp`，部分旧版指南正文写默认 `"jpeg"`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

---

### 9.3.8 FLUX 1.1 & FLUX.1 基础系列

#### A. FLUX1.1 [pro]：`POST /v1/flux-pro-1.1`（`FluxPro11Inputs`）

> **契约差异注记**：官方 Markdown 指南（`flux_1_1_pro`）参数表与实时 `openapi.json` 存在 4 处差异——① 默认 `height` 在 `openapi.json` 中为 **`768`**（默认 `1024×768`），指南表误写为 `1024`（**强烈建议调用方显式传入 `width` 与 `height`**）；② `openapi.json` 包含可选 `image_prompt`（仅限纯 Base64，不支持 URL），指南表漏列；③ `output_format` 在 `openapi.json` 中支持 `"webp"`，指南表仅列 `"jpeg"`/`"png"`；④ `prompt` 在 `openapi.json` 中默认 `""`（允许仅靠 `image_prompt` 生成）。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string \| null` | 否（常规文生图必填） | `""` | 文本字符串 | 文生图提示词（配合 `image_prompt` 时可留空） |
| `image_prompt` | `string \| null` | 否 | `null` | **仅纯 Base64 编码图像**（不支持 URL） | 可选 Flux Redux 视觉提示图 |
| `width` | `integer` | 否 | **`1024`** | `256` – `1440`，须为 **32 的倍数** | 输出宽度（px） |
| `height` | `integer` | 否 | **`768`** *(OpenAPI)* | `256` – `1440`，须为 **32 的倍数** | 输出高度（px）（OpenAPI 默认 `768`，文档参数表误写 `1024`，建议显式传参） |
| `prompt_upsampling` | `boolean` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式（OpenAPI 完整支持 `webp`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### B. FLUX1.1 [pro] Ultra / Raw：`POST /v1/flux-pro-1.1-ultra`（`FluxUltraInput`）

> 输出最高 **4MP**，不支持直接传 `width`/`height`，通过 `aspect_ratio` 控制比例。**注意**：Raw 模式并非独立端点，也不是标准版 `/v1/flux-pro-1.1` 的参数（官方指南正文曾漏写 `Ultra` 且代码注释误称 `RAW endpoint`），而是本端点上的 `"raw": true` 布尔开关。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string \| null` | 否（常规文生图必填） | `""` | 文本字符串 | 文生图提示词（配合 `image_prompt` 混图时可为空字符串） |
| `aspect_ratio` | `string` | 否 | **`"16:9"`** | `"21:9"` 到 `"9:21"` 之间 | 纵横比字符串 |
| `raw` | `boolean` | 否 | `false` | `true`, `false` | 开启 Raw 纪实模式，生成更自然、少后期感、接近真实抓拍的摄影效果 |
| `image_prompt` | `string \| null` | 否 | `null` | **仅纯 Base64 编码图像**（不支持 URL） | 可选视觉混图（Remix）参考图 |
| `image_prompt_strength` | `number` | 否 | **`0.1`** | `0.0` – `1.0` | 文本提示词与 `image_prompt` 之间的融合强度 |
| `prompt_upsampling` | `boolean` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式（OpenAPI 完整支持 `webp`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### C. FLUX.1 [dev]：`POST /v1/flux-dev`（`FluxDevInputs`）

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 否 | `""` | 文本字符串 | 文生图提示词 |
| `image_prompt` | `string \| null` | 否 | `null` | **仅纯 Base64 编码图像**（不支持 URL） | 可选图像提示 |
| `width` | `integer` | 否 | **`1024`** | `256` – `1440`，**32 的倍数** | 输出宽度（px） |
| `height` | `integer` | 否 | **`768`** | `256` – `1440`，**32 的倍数** | 输出高度（px） |
| `steps` | `integer \| null` | 否 | **`28`** | `1` – `50` | 推理步数 |
| `guidance` | `number \| null` | 否 | **`3.0`** | `1.5` – `5.0` | 提示词引导系数 |
| `prompt_upsampling` | `boolean` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### D. 【已弃用 2025-10-31】FLUX.1 [pro]：`POST /v1/flux-pro`（历史兼容参考）

> 该端点已于 **2025 年 10 月 31 日** 停用并从 `openapi.json` 移除，官方推荐迁移至 `/v1/flux-pro-1.1`。历史参数特征如下：
> - `prompt` (`string`)、`width` (`256`–`1440`, 32 倍数, 默认 `1024`)、`height` (`256`–`1440`, 32 倍数, 默认 `768`)、`steps` (`1`–`50`, 默认 `40`)、`guidance` (`1.5`–`5.0`, 默认 `2.5`)、**`interval`** (`1.0`–`4.0`, 默认 `2.0`，Guidance Interval 参数，仅 1.0 Pro 独有)、`prompt_upsampling` (`false`)、`seed`、`safety_tolerance` (`0`–`6`, 默认 `2`)、`output_format`、`webhook_url`/`webhook_secret`。

---

### 9.3.9 FLUX.1 编辑与控制工具（在役 + 已弃用对照）

#### A. FLUX.1 Fill [pro]（Inpainting，在役）：`POST /v1/flux-pro-1.0-fill`（`FluxProFillInputs`）

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `image` | `string` | **是** | — | **仅纯 Base64 编码图像**（不支持 URL） | 待修改原图；若使用 PNG/WebP Alpha 透明通道（透明=重绘，不透明=保留），则可省略 `mask` |
| `mask` | `string \| null` | 否 | `null` | **仅纯 Base64** 黑白掩码图，**尺寸必须与 `image` 完全一致** | **白色 (100%) = 重绘区域，黑色 (0%) = 保持原样**；若 `image` 已带 Alpha 掩码可不传 |
| `prompt` | `string \| null` | 否 | `""` | 文本字符串 | 描述掩码区域内期望生成/修改的内容 |
| `steps` | `integer \| null` | 否 | **`50`** | **`15` – `50`** | 推理步数 |
| `guidance` | `number \| null` | 否 | **`60`** | **`1.5` – `100.0`** | 引导强度（Schema 默认 **`60`**，上限 `100.0`；官方 `flux_1_fill` 示例常显式传 `30`） |
| `prompt_upsampling` | `boolean \| null` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### B. FLUX.1 Expand [pro]（Outpainting，在役）：`POST /v1/flux-pro-1.0-expand`（`FluxProExpandInputs`）

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `image` | `string` | **是** | — | **仅纯 Base64 编码图像**（不支持 URL） | 待扩图的原始图像 |
| `top` | `integer \| null` | 否 | `0` | `0` – `2048` | 顶部向外扩展像素数 |
| `bottom` | `integer \| null` | 否 | `0` | `0` – `2048` | 底部向外扩展像素数 |
| `left` | `integer \| null` | 否 | `0` | `0` – `2048` | 左侧向外扩展像素数 |
| `right` | `integer \| null` | 否 | `0` | `0` – `2048` | 右侧向外扩展像素数 |
| `prompt` | `string \| null` | 否 | `""` | 文本字符串 | 指导扩展区域内容的描述 |
| `steps` | `integer \| null` | 否 | **`50`** | **`15` – `50`** | 推理步数 |
| `guidance` | `number \| null` | 否 | **`60`** | **`1.5` – `100.0`** | 引导强度 |
| `prompt_upsampling` | `boolean \| null` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### C. 【已弃用 2025-10-31】FLUX.1 Canny & Depth：`POST /v1/flux-pro-1.0-canny`、`POST /v1/flux-pro-1.0-depth`（历史参考）

> 二者均已于 **2025 年 10 月 31 日** 正式停用下线并从实时 `openapi.json` 移除，以下记录历史核心控制参数以便老系统排查与迁移：
> - **共同结构输入（二选一互斥）**：`control_image`（原始参考图 Base64，由服务端自动提取边缘/深度图）或 `preprocessed_image`（调用方已预先提取好的 Canny 边缘图或深度图 Base64，跳过服务端预处理）。
> - **`flux-pro-1.0-canny` 专有参数**：`canny_low_threshold`（低阈值，整数，典型范围 `0`–`500`，历史默认 `50`）、`canny_high_threshold`（高阈值，整数，典型范围 `0`–`500`，历史默认 `200`）；`steps`（`15`–`50`，默认 `50`）、`guidance`（`1`–`100`，默认 `30`）。
> - **`flux-pro-1.0-depth` 专有参数**：无 Canny 阈值字段；`steps`（`15`–`50`，默认 `50`）、`guidance`（`1`–`100`，默认 `15`）。
> - **其他通用参数**：`prompt`、`prompt_upsampling`、`seed`、`safety_tolerance` (`0`–`6`)、`output_format`、`webhook_url`/`webhook_secret`。

---

### 9.3.10 FLUX Tools 新一代专用图像工具（2026 年在役）

#### A. FLUX Outpainting：`POST /v1/flux-tools/outpainting-v1`（`FluxOutpaintingInputs`）

> **契约纠偏与校验提示**：
> - 请求体开启了 `additionalProperties: false`，**不支持 `seed`、`webhook_url`、`webhook_secret`**（⚠️ 注意：`openapi.json` 的 `200` 响应虽误列了 `AsyncWebhookResponse`，但请求体传入 `webhook_url` 或旧版 `bbox_x1`/`bbox_y1` 均会直接触发 HTTP `422`，必须走 `polling_url` 轮询）。
> - 官方 Markdown 指南（`flux_outpainting`）参数表漏列了 `prompt`、`disable_pup`、`safety_tolerance`、`user` 与 `"webp"`，且前后对“是否支持 `prompt` 及图片 URL”表述自相矛盾；经核对 `openapi.json` 权威 Schema，真实契约如下表所示。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `input_image` | `string` | **是** | — | **`mode: "high"` 支持 Base64 或 HTTP(S) URL；`mode: "fast"` 仅限 Base64（传 URL 报 `422`）** | 待扩图的参考图像 |
| `width` | `integer` | **是** | — | `>= 64`，`width × height ≤ 4,194,304` (4MP) | 目标画布宽度（px） |
| `height` | `integer` | **是** | — | `>= 64`，`width × height ≤ 4,194,304` (4MP) | 目标画布高度（px）；`fast` 模式含内部潜空间对齐 padding，满 4MP 边界可能报 `422`，须略留余量 |
| `reference_offset_x` | `integer \| null` | 否 | `null`（水平居中） | 任意整数（允许负值） | 参考图左上角在目标画布上的 X 偏移（px） |
| `reference_offset_y` | `integer \| null` | 否 | `null`（垂直居中） | 任意整数（允许负值） | 参考图左上角在目标画布上的 Y 偏移（px） |
| `auto_crop` | `boolean` | 否 | `false` | `true`, `false` | 参考图超出目标画布边界时：`true` 自动裁剪，`false` 返回 HTTP `422` |
| `mode` | `string` | 否 | `"high"` | `"high"`, `"fast"` | `high` 最高保真；`fast` 低延迟低成本（额外要求放置后的参考图每边 ≥ 64px 且宽高比 ≤ 8:1） |
| `prompt` | `string \| null` | 否 | `null` | 文本字符串 | 实验性可选扩展区文本引导（默认不传即可由模型自动延展画面；需强提示词遵循时建议用 `high` 模式） |
| `disable_pup` | `boolean` | 否 | `false` | `true`, `false` | 跳过图像感知提示词扩写以降低延迟（对 `high`/`fast` 均生效） |
| `output_format` | `string \| null` | 否 | **`"png"`** | `"jpeg"`, `"png"`, `"webp"` | 输出格式（默认 `png`；OpenAPI Schema 支持 `webp`） |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### B. FLUX Erase：`POST /v1/flux-tools/erase-v1`（`Flux2EraseInputs`）

> 无 `prompt` 参数（服务端内置固定擦除指令），训练最佳分辨率约 1MP（9 种宽高比 1:2 至 2:1）。注：官方 `flux_erase` 指南参数表仅列了 4 个字段且将输入写死为 `base64 string`，实时 `openapi.json` 实际完整支持 **HTTP(S) URL**、`seed`、`safety_tolerance`、`webhook_url`/`webhook_secret`、`user` 及 `"webp"`。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `image` | `string` | **是** | — | Base64 或 HTTP(S) URL | 原始图像 |
| `mask` | `string` | **是** | — | Base64 或 HTTP(S) URL 黑白掩码，**须与 `image` 尺寸完全相同** | **白色 (255) = 擦除，黑色 (0) = 保留** |
| `dilate_pixels` | `integer` | 否 | **`10`** | `0` – `25` | 擦除前对掩码向外膨胀的像素数（毛发/阴影等软边缘建议 `15`–`20`） |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | **`"png"`** | `"jpeg"`, `"png"`, `"webp"` | 输出格式（默认 `png`；OpenAPI Schema 允许 `webp`，官方指南正文仅列 `png`/`jpeg`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### C. FLUX Deblur：`POST /v1/flux-tools/deblur-v1`（`Flux2DeblurInputs`）

> 整图去模糊锐化，不接受 `prompt` 或 `mask`。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `image` | `string` | **是** | — | Base64 或 HTTP(S) URL，**最大面积 4MP** | 模糊输入图像 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | **`"png"`** | `"jpeg"`, `"png"`, `"webp"` | 输出格式（默认 `png`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### D. FLUX Virtual Try-On：`POST /v1/flux-tools/vto-v2`（推荐）& `/v1/flux-tools/vto-v1`（`Flux2KleinTryonInputs`）

> **两版本请求契约完全一致，但务必规避官方文档的 3 处误导与分辨率悬崖**：
> 1. **三大必填字段缺一不可**：官方 `flux_vto` 指南正文曾误写 *“Use `person` + `garment` as the minimum payload”*，与下方参数表及 `openapi.json` 冲突——实际上 **`prompt`、`person`、`garment` 三者均为 `required` 必填项**（不可为 `null` 且无默认值，漏传 `prompt` 直接报 HTTP `422`；无具体服装描述时可传静态默认句 `"The person of image 1, maintaining exactly their face and pose, wearing the garments of image 2."`）。
> 2. **单服装槽位拼图要求**：接口仅提供单数字符串字段 `garment`（内部映射至 `input_image_2`），**不支持传入图片数组或多个服装字段**；若需同时试穿多件单品（如帽+衣+裤+鞋），**调用方必须在客户端本地预先把多件服装拼接合并到同一张画布图上**再作为单张 `garment` 传入。
> 3. **超限直降 `~1MP` 悬崖警告**：`vto-v2` 对 `≤ 4MP`（`vto-v1` 对 `≤ 2MP`）的输入按人物原图尺寸原样输出；但**一旦输入超过 `4MP`（如 12MP 手机原图），服务端不会将其缩至 4MP，而是自动大幅降采样至 `~1MP` 目标分辨率**！若期望获得最高 4MP 高清试衣结果，**必须在提交前于客户端将超限原图自行缩至 `≤ 4MP`**。

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **是** | — | 推荐公式：`"The person of image 1, maintaining exactly their face and pose, wearing the {garment} of image 2."` | 穿戴指令（**必填**；`vto-v2` 会基于人物和服装图自动生成编辑指令并将此 `prompt` 作为回退；参考图也是模特实拍图时只描述要试穿的服装部位） |
| `person` | `string` | **是** | — | Base64 或 HTTP(S) URL | 人物图（单张，内部映射至 `input_image`，决定输出图尺寸） |
| `garment` | `string` | **是** | — | Base64 或 HTTP(S) URL（**仅单张字符串，不支持数组**） | 服装参考图（平铺白底图效果最佳，也支持模特上身图；多件穿搭须预先拼合为单张画布图，内部映射至 `input_image_2`） |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `5`（无组织审批策略上限 **`5`**） | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | **`"jpeg"`** | `"jpeg"`, `"png"`, `"webp"` | 输出格式（默认 `jpeg`） |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

---

### 9.3.11 Finetune 管理与 FLUX 1.1 Ultra 微调推理端点

#### A. 仍在实时 OpenAPI 中的微调推理：`POST /v1/flux-pro-1.1-ultra-finetuned`（`FinetuneFluxUltraInput`）

> 注：该端点被列入 2025-10-31 弃用清单，但截至 2026-12 仍在 `https://api.bfl.ai/openapi.json` 中保留（**注意：OpenAPI 将该端点及下方 B 节 3 个微调管理端点的操作级 `servers` 均固定锁定至全局 `https://api.bfl.ai`，不可走 `api.eu.bfl.ai` / `api.us.bfl.ai`**）；相比 `FluxUltraInput` 移除了 `raw` 字段，新增 `finetune_id` 与 `finetune_strength`：

| 参数名 | 类型 | 必填 | 默认值 | 取值范围 / 合法枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `finetune_id` | `string` | **是** | — | 自有 LoRA 名称，或跨组织共享格式 `org-id/lora-name` | 目标微调权重 ID |
| `finetune_strength` | `number` | 否 | **`1.2`** | **`0.0` – `2.0`** | 微调影响强度（`0.0` 无影响，`1.0` 满额，允许最高 `2.0`） |
| `prompt` | `string \| null` | 否 | `""` | 文本字符串 | 生成提示词（需包含触发词） |
| `aspect_ratio` | `string` | 否 | `"16:9"` | `"21:9"` – `"9:21"` | 纵横比 |
| `image_prompt` | `string \| null` | 否 | `null` | **仅纯 Base64 编码图像**（不支持 URL） | 可选混图参考 |
| `image_prompt_strength` | `number` | 否 | `0.1` | `0.0` – `1.0` | 图像提示融合强度 |
| `prompt_upsampling` | `boolean` | 否 | `false` | `true`, `false` | 自动扩写提示词 |
| `seed` | `integer \| null` | 否 | `null` | 任意整数 | 随机种子 |
| `safety_tolerance` | `integer` | 否 | `2` | `0` – `6` | 内容审核容忍度 |
| `output_format` | `string \| null` | 否 | `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` | 输出格式 |
| `webhook_url` / `webhook_secret` | `string \| null` | 否 | `null` | URI / string | 异步回调配置 |
| `user` | `string \| null` | 否 | `null` | 长度 1–256 | 终端用户标识 |

#### B. 微调管理 Utility 端点（均在实时 OpenAPI 中，操作级 `servers` 固定为 `https://api.bfl.ai`）

- **`GET /v1/my_finetunes`**：无入参，返回 `{ "finetunes": [...] }`。
- **`GET /v1/finetune_details?finetune_id=<ID>`**：Query 必填 `finetune_id`，返回 `{ "finetune_details": { ... } }`。
- **`POST /v1/delete_finetune`**：JSON 请求体 `{ "finetune_id": "<ID>" }`，返回 `{ "status", "message", "deleted_finetune_id", "timestamp" }`。

#### C. 【已下线 2025-10-31】旧版训练提交 `POST /v1/finetune`（历史参数参考）

> 已彻底停用下线（新工作流为使用 AI-Toolkit / Diffusers 本地训练 `.safetensors` LoRA 并上传至 Dashboard 后调用 FLUX.2 `-finetuned` 端点）。历史字段包括：`file_data`（Base64 ZIP 训练集）、`finetune_comment`、`trigger_word`（如 `"TOK"`）、`mode`（`"character" | "product" | "style" | "general"`）、`iterations`、`learning_rate`、`captioning`（bool）、`priority`（`"speed" | "quality" | "high_res_only"`）、`finetune_type`（`"full" | "lora"`）、`lora_rank`（如 `16`/`32`）。

#### D. 自托管商业授权用量上报：`POST /v1/licenses/models/{model_slug}/usage`（`BFL Licenses API`）

> 面向购买 BFL 自托管开源权重商业许可（Open Weights Licensing：Builder / Platform / Professional / Enterprise，涵盖自托管 FLUX 3 Image Klein、FLUX.2 [klein]、FLUX.2 [dev]、FLUX.1 Kontext [dev] 等）的客户，用于按商业许可协议上报本地推理生成张数（独立 OpenAPI 规范：`https://api.bfl.ai/v1/licenses/docs/openapi.json`）。

- **请求头**：`x-key: $BFL_API_KEY`、`Content-Type: application/json`
- **Path 参数**：`model_slug`（`string`，**必填**）— 已获商业授权的自托管模型标识。
- **JSON 请求体（`Usage`）**：
  - `number_of_generations`（`integer`，可选，默认 `1`，约束 `> 0` 即正整数）：本次上报的生成图像张数。
- **请求与响应示例**：
  ```json
  {
    "number_of_generations": 100
  }
  ```
  - `200 OK`：`{"message": "Usage recorded successfully"}`
  - `400 Bad Request`：`{"detail": "Model slug <slug> is not supported for usage reporting"}`
  - `403 Forbidden`：当前组织尚未获得该模型的商业许可（刚变更订阅后最长需等待 **15 分钟**同步生效）
  - `422 Unprocessable Entity`：请求体校验失败（如 `number_of_generations <= 0`）

---

## 9.4 结果轮询、状态枚举与 Webhook 机制

### 9.4.1 初始提交响应（HTTP `200`）

1. **普通轮询模式（未传 `webhook_url`，`AsyncResponse`）**：
   ```json
   {
     "id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
     "polling_url": "https://api.us.bfl.ai/v1/get_result?id=e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
     "cost": 3.0,
     "input_mp": 1.0,
     "output_mp": 1.0
   }
   ```
   - **强烈要求**：使用全局入口 `api.bfl.ai` 或多集群区域入口（`api.eu.bfl.ai` / `api.us.bfl.ai`）时，**必须直接 GET 响应中的 `polling_url`**。因为 `polling_url` 指向实际承接该任务的区域集群节点，自行向 `https://api.bfl.ai/v1/get_result?id=...` 拼接请求会因跨区路由导致 `Task not found` / 404！
   - `cost`（credits）、`input_mp`、`output_mp` 为可选数值字段（小数点后两位）。

2. **Webhook 回调模式（传入 `webhook_url`，`AsyncWebhookResponse`）**：
   ```json
   {
     "id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
     "status": "processing",
     "webhook_url": "https://your-service.example.com/bfl-webhook",
     "cost": 3.0,
     "input_mp": 1.0,
     "output_mp": 1.0
   }
   ```
   - **投递协议、超时与重试策略**：传入 `webhook_url` 时初始响应**不返回 `polling_url`**；**`webhook_url` 仅支持 `HTTPS`**，单次 POST 回调超时为 **30 秒**，非 `2xx` 或超时最多重试 **3 次**（退避间隔依次为 **`1s`、`5s`、`30s`**）。
   - **回调验签请求头**：实时 `openapi.json` 与官方文档规定传入 `webhook_secret` 时，回调请求头携带 **`X-Webhook-Secret: <webhook_secret>`** 供校验（*注：官方 `black-forest-labs/skills` 仓库示例中曾出现 `X-BFL-Signature` 签名头写法，服务端实现与规范文档均以 `X-Webhook-Secret` 为准*）。
   - **状态字大小写区分**：此处 `AsyncWebhookResponse` 初始受理回执返回小写 **`"processing"`**（表示已入队受理），区别于下文 9.4.3 节 `StatusResponse` 轮询与最终 Webhook 回调中使用的 9 个 Title-Case 状态枚举（如 `"Pending"`、`"Ready"`）。
   - **2026 年 2 月 17 日破坏性对齐变更**：Webhook 回调 JSON 现与轮询响应完全统一，成功状态由历史值 `SUCCESS` 变更为 **`Ready`**。

### 9.4.2 结果轮询端点：`GET {polling_url}`（原型 `GET /v1/get_result?id=<TASK_ID>`）

**成功响应示例（`ResultResponse` / `SettledCostResultResponse`）**：
```json
{
  "id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
  "status": "Ready",
  "result": {
    "sample": "https://bfldeliveryprod.blob.core.windows.net/results/...?se=2026-12-14T14%3A10%3A00Z&sp=r&sv=...",
    "prompt": "A serene mountain landscape at golden hour...",
    "upsampled_prompt": "A serene mountain landscape at golden hour, soft diffused golden light...",
    "seed": 42,
    "duration": 3.12
  },
  "progress": null,
  "details": null,
  "preview": null,
  "cost": 4.8
}
```
- `result.sample`：临时签名下载 URL（主机可能为 `delivery.*.bfl.ai` 或底层 Azure Blob `bfldeliveryprod.blob.core.windows.net`；**FLUX.1 / FLUX 1.1 / FLUX.2 / FLUX Tools 有效期约 10 分钟，FLUX 3 Image / FLUX 3.1 Image / FLUX 3 Image Klein 有效期约 1 小时**，精确权威过期时间以 URL 查询参数 **`se=`** 为准；下载时**不要**带 `x-key` Header）。
- `result.upsampled_prompt`：OpenAPI 规范约定所有含 `sample`/`samples` 的成功媒体结果均包含 `upsampled_prompt`（`string | null`，Cards 端点除外）；各端点原有 `prompt` 字段保留（FLUX 3 Image 还附带 `duration` 耗时秒数）。
- `cost`：结算型响应（`SettledCostResultResponse`，如 FLUX 3/3.1 动态结算场景）在最终轮询体中返回实际扣费 credits。

#### 异步提交与“进行中白名单”安全轮询完整示例（cURL & Python）

> ⚠️ **严禁照搬官方旧文档的黑名单轮询条件**：BFL 早期文档（`integration_guidelines`、FLUX.1、FLUX.2 全系教程）中的示例代码均写成 `elif result['status'] in ['Error', 'Failed']: break`。但 **`"Failed"` 根本不在 `StatusResponse` 枚举中**！一旦请求触发 `"Request Moderated"`、`"Content Moderated"` 或 `"Task not found"`，黑名单写法会陷入**无限死循环**直至耗尽限流配额。**生产代码必须效仿 FLUX 3/3.1 规范与社区 SDK，采用 `("Pending", "Reasoning", "Generating")` 进行中白名单判定**！

```bash
# 1. 提交异步生图任务并提取区域绑定的 polling_url
POLLING_URL=$(curl -sS --fail-with-body -X POST "https://api.bfl.ai/v1/flux-3.1-image" \
  -H "x-key: $BFL_API_KEY" \
  -H "Content-Type: application/json" \
  -H "accept: application/json" \
  -d '{
    "prompt": "A minimalist architectural concrete pavilion at dawn, soft golden mist",
    "aspect_ratio": "16:9",
    "resolution": "2k",
    "mode": "quality",
    "output_format": "png"
  }' | jq -er '.polling_url')

# 2. 使用“进行中白名单”直接轮询 polling_url（切勿手动拼接 api.bfl.ai/v1/get_result）
while true; do
  sleep 1
  RESULT=$(curl -sS "$POLLING_URL" -H "x-key: $BFL_API_KEY" -H "accept: application/json")
  STATUS=$(echo "$RESULT" | jq -er '.status')
  [[ "$STATUS" =~ ^(Pending|Reasoning|Generating)$ ]] || break
done

# 3. 校验终态并立即下载转存（注意：请求签名 URL 时不要带 x-key 或全局 Authorization 头）
if [ "$STATUS" = "Ready" ]; then
  curl -sSL --fail-with-body "$(echo "$RESULT" | jq -er '.result.sample')" -o output.png
else
  echo "Task ended with non-Ready status ($STATUS): $RESULT" >&2
  exit 1
fi
```

```python
import os, time, requests

API_KEY = os.environ["BFL_API_KEY"]
IN_PROGRESS = {"Pending", "Reasoning", "Generating"}

submit = requests.post(
    "https://api.bfl.ai/v1/flux-3.1-image",
    headers={"x-key": API_KEY, "Content-Type": "application/json"},
    json={"prompt": "A minimalist architectural concrete pavilion at dawn", "aspect_ratio": "16:9"},
    timeout=60,
)
submit.raise_for_status()
polling_url = submit.json()["polling_url"]

# 4K / 多参考图 / Flex 50步任务可能耗时 2~4 分钟，建议总轮询超时 >= 240s
deadline = time.monotonic() + 240
while time.monotonic() < deadline:
    time.sleep(1.0)  # 首次轮询前先等待 0.5~1.0s，避免跨节点状态同步延迟导致瞬时 Task not found
    poll = requests.get(polling_url, headers={"x-key": API_KEY, "accept": "application/json"}, timeout=60)
    if poll.status_code == 429:
        time.sleep(int(poll.headers.get("Retry-After", 2)))
        continue  # 轮询 429 仅退避重试同一 polling_url，严禁重发 POST！
    # 注：FLUX 3/3.1 任务执行失败时可能返回 HTTP 503 且携带有效 JSON status，须先尝试解析 JSON
    data = poll.json() if "application/json" in poll.headers.get("content-type", "") else {}
    if data.get("status") not in IN_PROGRESS:
        break
else:
    raise TimeoutError(f"Polling timed out: {polling_url}")

if data.get("status") != "Ready":
    raise RuntimeError(f"Generation failed ({data.get('status')}): {data}")

# 使用干净请求下载 Azure Blob / delivery 签名链接（严禁透传 x-key 或 Bearer Authorization）
img_bytes = requests.get(data["result"]["sample"], timeout=120).content
```

**审核拦截响应示例（2026 年 6 月 15 日上线 `Moderation Reasons`）**：
```json
{
  "id": "e5b1b4d4-7b6a-4a0e-9c0d-7f3c7d8a1b2c",
  "status": "Request Moderated",
  "result": null,
  "progress": null,
  "details": {
    "Moderation Reasons": [
      "Violence",
      "Sexual Content",
      "Self Harm"
    ]
  },
  "preview": null
}
```

### 9.4.3 全量 `StatusResponse` 状态枚举（OpenAPI 3.1.0 完整 9 项）

> **说明**：以下 9 项 Title-Case 枚举用于 `GET {polling_url}` 轮询响应与最终 Webhook 回调体；而初始 Webhook 提交回执（`AsyncWebhookResponse`）仅返回小写 `"status": "processing"`。

| 状态值 | 阶段分类 | 含义与客户端处理建议 |
| :--- | :--- | :--- |
| **`Pending`** | 进行中 | 任务排队或等待处理，继续间隔轮询（建议 0.5–1.5 秒） |
| **`Reasoning`** | 进行中 | FLUX 3 / 3.1 提示词规划/推理阶段，继续轮询 |
| **`Generating`** | 进行中 | FLUX 3 / 3.1 图像扩散渲染阶段，继续轮询 |
| **`Ready`** | 终态（成功） | 生成完成，立即下载 `result.sample`（注意 10 分钟 / 1 小时过期窗口） |
| **`Error`** | 终态（失败） | 内部执行错误，查看响应体详情；若是瞬态故障可重试（注：FLUX 3 失败时可能伴随 HTTP `503` 及标准 JSON 体，需先读 `status`） |
| **`Request Moderated`** | 终态（拒绝） | 输入提示词或参考图触发审核拦截，`result` 为 `null`，`details["Moderation Reasons"]` 给出触发类别；不扣费，不可原样重试 |
| **`Content Moderated`** | 终态（拒绝） | 生成结果触发输出审核拦截，`result` 为 `null`，`details["Moderation Reasons"]` 给出触发类别；不扣费，需调整提示词或适当放宽 `safety_tolerance` |
| **`Task not found`** | 终态（异常） | 任务 ID 不存在、已过期，或误向错误区域节点轮询（未使用 `polling_url`） |
| **`No Card Generated`** | 终态（特殊） | OpenAPI 通用枚举中专为 **BFL Cards** 端点保留的状态（常规文生图/编辑/工具端点不返回） |

### 9.4.4 通用 HTTP 状态码

| HTTP 状态码 | 含义 | 处理建议 |
| :--- | :--- | :--- |
| `200` | 请求/查询成功 | 解析 `polling_url` 或轮询 `status` |
| `400` | Bad Request | 检查参数格式或输入图体积限制（如 FLUX 3 Image 参考图 > 16MP） |
| `401` | Unauthorized | `x-key` 缺失、格式错误或已失效；核对 `x-key: $BFL_API_KEY`（下载 `result.sample` 时不要携带 `x-key`） |
| `402` | Payment Required | 账户 credits 余额不足，需在 Dashboard 充值 |
| `403` | Forbidden | API Key 权限不足或项目无权访问该端点/区域 |
| `404` | Not Found | 端点路径错误、任务已过期，或**跨区手动拼接 `/v1/get_result` 常见 `Task not found`**；轮询必须直接使用初始响应返回的 `polling_url` |
| `422` | Unprocessable Entity | 字段校验失败（参数超限、未知字段、`safety_tolerance` 超过该代际上限、FLUX 3 Image 参考图 `< 256×256`、尺寸非 16/32 倍数或掩码尺寸不匹配等），查看 `detail[].loc` 与 `msg` |
| `429` | Too Many Requests | 触发并发上限（常规 24 / `flux-kontext-max` 6）或速率限制，响应携带 `Retry-After`、`X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`。**严格区分发生阶段**：1) **`POST` 提交返回 `429`** → 任务未创建，退避后可安全重试 `POST`；2) **`GET polling_url` 轮询返回 `429`** → 任务已存在，退避后继续轮询**同一 `polling_url`**，**绝不可重新提交 `POST`（否则重复计费）** |
| `500` / `503` | Server Error / Unavailable | 服务端异常或短暂维护；⚠️ **FLUX 3 / 3.1 排错特例**：任务失败终态有时会伴随 HTTP `503` 返回标准 JSON 体（如 `"status": "Error"`），收到 `503` 时须先尝试解析响应 JSON 中的 `status`，确认非终态失败后再做退避重试 |

### 9.4.5 开源社区 SDK 参考与开发者高频踩坑核对

结合主流开源集成项目（Vercel AI SDK `@ai-sdk/black-forest-labs`、官方/社区 ComfyUI 节点 `black-forest-labs/bfl-comfy-nodes` & `comfy_api_nodes/nodes_bfl.py`、`LiteLLM`、`black-forest-labs/skills`、`flux-mcp`）以及 GitHub Issues / Reddit 开发者社区实测反馈，实际工程落地最易踩中的 6 类问题汇总如下：

1. **客户端默认 60s 轮询超时在高分辨率 / 多图任务下频繁误判失败**
   - **社区现象**：Vercel AI SDK（`@ai-sdk/black-forest-labs`）默认 `pollIntervalMillis: 500`、`pollTimeoutMillis: 60000`（60 秒）。在调用 FLUX 3 / 3.1 `4k`（经历 `Reasoning` 提示词规划 + 16.8MP 渲染常需 **2–4 分钟**，官方 `mcp_integration` 亦确认 *“`4k` output can take several minutes”*）或 FLUX.2 `[max]` / `[flex]` 50 步 8 参考图合成时，60 秒客户端超时会导致任务仍在后台扣费生成、前端却已抛出超时异常甚至触发重发双倍扣费。
   - **修正规范**：对 `4k`、多图参考编辑及 `flex` 高步数任务，务必将客户端 `pollTimeoutMillis` / 总轮询超时调至 **`180s`–`300s`**；提交成功后先 `sleep 0.5s–1.0s` 再发起首次 `GET polling_url`，避免集群极短状态同步窗口引发瞬时 `Task not found`。
2. **多代际统一网关中的 `safety_tolerance` 硬编码 `422` 故障**
   - **社区现象**：由于 BFL 内容审核对人像、时尚服饰、艺术插画较为敏感，许多开发者在 FLUX.1 时期习惯全局硬编码 `safety_tolerance: 6` 以降低 `Content Moderated` 误杀率；但在切换模型 ID 至 FLUX.2 / FLUX Tools（常规上限 `5`）或 FLUX 3 / 3.1（常规上限 `4`）后，直接收到 HTTP `422` 拒绝。
   - **修正规范**：在多模型 Adapter（如 LiteLLM / 自建 NewAPI 渠道转换层）中，若未申请企业组织审核豁免，必须按目标端点代际对用户传入的 `safety_tolerance` 做上限截断：`FLUX 3/3.1 → min(v, 4)`、`FLUX.2 & Tools → min(v, 5)`、`FLUX.1 → min(v, 6)`。
3. **图像输入格式（URL vs 纯 Base64 vs Data URI）跨代分裂**
   - **各代端点兼容性速查**：
     - **仅限纯 Base64（禁传 HTTP URL，且建议剥离 `data:image/...;base64,` 前缀与换行符）**：FLUX.1 / 1.1 全系（`flux-pro-1.0-fill`、`flux-pro-1.0-expand` 及 `flux-pro-1.1` / `ultra` / `dev` / `ultra-finetuned` 的 `image_prompt`），以及 **FLUX Outpainting 的 `mode: "fast"`**。向这些接口传图片 URL 会直接报 `422`。
     - **同时支持 HTTP(S) URL 与 Base64**：FLUX.1 Kontext、FLUX.2 全系、FLUX Outpainting `mode: "high"`、Erase、Deblur、VTO v1/v2、FLUX 3 / 3.1 全系（其中 FLUX 3.1 官方示例亦显式支持 `data:image/png;base64,...` Data URI）。
   - **统一编码最佳实践**：像 `bfl-comfy-nodes` 一样，本地图片统一编码为**不带换行符的纯 Base64 字符串**（`base64.b64encode(raw_bytes).decode("ascii")`），可在 FLUX.1 至 FLUX 3.1 全系所有端点无差别通用。
4. **基于 `https://api.bfl.ai/openapi.json` 自动生成 SDK（Codegen）的五大补丁项**
   - ① 移除 `Flux2Inputs` / `Flux2FlexInputs` / `Flux2KleinInputs` 中 `width`、`height` 的 `"default": 0`（防止客户端默认序列化 `0` 触发 `minimum: 64` 的 `422` 校验错误）；
   - ② 为 `GET /v1/get_result` 补齐 `"security": [{"APIKeyHeader": []}]`（防止生成的轮询方法漏发 `x-key` 头触发 `401`/`403`）；
   - ③ 忽略 `/v1/flux-tools/outpainting-v1`（及视频 `/v1/flux-3-video`、`/v1/flux-tools/video-edit-v1`）响应中的 `AsyncWebhookResponse` 分支，不要向其请求体注入 `webhook_url`（`additionalProperties: false` 会报 `422`）；
   - ④ 手动补充 6 个 Public Beta 的 `/v1/flux-2-klein-*-finetuned` 路径定义（尚未合入 `openapi.json`）；
   - ⑤ 注意 `openapi.json` 中残留的 4 个旧版微调接口（`my_finetunes`、`finetune_details`、`delete_finetune`、`flux-pro-1.1-ultra-finetuned`）属 2025-10-31 弃用历史接口且操作级 `servers` 锁死在 `https://api.bfl.ai`。
5. **Axios / Fetch 全局拦截器导致 `result.sample` 下载 `403` 与双层无 CORS 报错**
   - `api.*.bfl.ai` 与 `delivery.*.bfl.ai` / `bfldeliveryprod.blob.core.windows.net` 均未配置浏览器 CORS 头，前端直连必报跨域错误；且后端若复用挂载了全局 `Authorization: Bearer ...` 请求拦截器的 HTTP 实例去拉取 `result.sample`，Azure Blob 存储会因 SAS 查询串签名与 `Authorization` 头冲突而拒绝请求（返回 `400`/`403 AuthenticationFailed`），下载媒体时务必使用无鉴权头的纯净 HTTP 请求。
6. **切勿将官方 MCP Server（`https://mcp.bfl.ai`）的工具参数混入 REST API**
   - 官方 MCP Server 在工具层做了二次抽象与默认值改写：例如 MCP `generate_image` 支持单次 `requests` 数组并发 8 张、默认 `grounding: "auto"` 与 `resolution: "1k"`，且允许对 FLUX.2 传 `aspect_ratio` 与 `resolution`（最高 `2k`），MCP `upscale_video` 默认 `creativity: 0`（Precise）；而 **REST API** 单次只能生成 1 张、FLUX 3.1 默认 `grounding: "off"` 与 `resolution: "auto"`、**FLUX.2 仅接受像素 `width` / `height`（无 `aspect_ratio` / `resolution` 参数）**、Video Upscale 默认 `creativity: 1`（Creative）。

---

## 9.5 官方文档链接

- 官方文档首页与索引：https://docs.bfl.ai 、https://docs.bfl.ai/llms.txt
- 实时 OpenAPI 3.1.0 规范（推理 API / 商业授权 API）：https://api.bfl.ai/openapi.json 、https://api.bfl.ai/v1/licenses/docs/openapi.json
- API 集成指南、官方 MCP Server、Agent Skills 与 ComfyUI 节点仓库：https://docs.bfl.ai/api_integration/integration_guidelines 、https://docs.bfl.ai/api_integration/mcp_integration 、https://github.com/black-forest-labs/flux-mcp 、https://github.com/black-forest-labs/skills 、https://github.com/black-forest-labs/bfl-comfy-nodes
- 错误码与审核响应参考：https://docs.bfl.ai/api_integration/errors
- 定价总览与实时费率计算器（含 FLUX Tools / MP 取整规则 FAQ）：https://bfl.ai/pricing 、https://docs.bfl.ai/quick_start/pricing
- 官方更新日志与弃用公告：https://docs.bfl.ai/release-notes
- FLUX 3.1 Image 总览 / 编辑控制 / 边界框 / API 参考：https://docs.bfl.ai/flux_3_1/flux31_image_overview 、https://docs.bfl.ai/flux_3_1/flux31_image_edit 、https://docs.bfl.ai/flux_3_1/flux31_image_bounding_boxes 、https://docs.bfl.ai/api-reference/utility/generate-an-image-with-flux-3-1
- FLUX 3 Image 总览 / 文生图 / 编辑布局 / 边界框 / Klein / API 参考：https://docs.bfl.ai/flux_3/flux3_image_overview 、https://docs.bfl.ai/flux_3/flux3_image_generate 、https://docs.bfl.ai/flux_3/flux3_image_layout 、https://docs.bfl.ai/flux_3/flux3_image_bounding_boxes 、https://docs.bfl.ai/flux_3/flux3_image_klein 、https://docs.bfl.ai/api-reference/utility/generate-an-image-with-flux-3 、https://docs.bfl.ai/api-reference/utility/generate-an-image-with-flux-3-klein
- FLUX.2 总览 / 文生图 / 编辑 / LoRA 托管推理：https://docs.bfl.ai/flux_2/flux2_overview 、https://docs.bfl.ai/flux_2/flux2_text_to_image 、https://docs.bfl.ai/flux_2/flux2_image_editing 、https://docs.bfl.ai/flux_2/flux2_lora_inference
- FLUX Tools（Outpainting / Erase / Deblur / VTO）：https://docs.bfl.ai/flux_tools/flux_outpainting 、https://docs.bfl.ai/flux_tools/flux_erase 、https://docs.bfl.ai/flux_tools/flux_deblur 、https://docs.bfl.ai/flux_tools/flux_vto
- FLUX.1 Kontext / FLUX 1.1 Pro / Ultra / Fill：https://docs.bfl.ai/kontext/kontext_overview 、https://docs.bfl.ai/flux_models/flux_1_1_pro 、https://docs.bfl.ai/flux_models/flux_1_1_pro_ultra_raw 、https://docs.bfl.ai/flux_1_fill
- 实用与授权接口参考（Get Result / Credits / Report Model Usage）：https://docs.bfl.ai/api-reference/utility/get-result 、https://docs.bfl.ai/api-reference/get-the-users-credits 、https://docs.bfl.ai/api-reference/models/report-model-usage

---

> [← 返回总目录](./README.md) · 上一章：[8. xAI / Grok 原生](./08-xai-grok.md) · 下一章：[10. fal.ai 原生](./10-fal-ai.md)
