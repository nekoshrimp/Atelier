> [← 返回总目录](./README.md) · 上一章：[13. Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md)

# 14. MiniMax 原生

## 本章目录

- [14.1 厂商概览：海内外双站隔离、双代协议与非幂等架构](#141-厂商概览海内外双站隔离双代协议与非幂等架构)
- [14.2 模型总表、全谱系定价与 M Plan 订阅配额（海内外双站对照）](#142-模型总表全谱系定价与-m-plan-订阅配额海内外双站对照)
- [14.3 H3 主力与 Legacy 历史接口全量参数详表](#143-h3-主力与-legacy-历史接口全量参数详表)
- [14.4 响应格式、部分失败语义、SSE 流式事件与双代错误处理](#144-响应格式部分失败语义sse-流式事件与双代错误处理)
- [14.5 本地自托管（SGLang / vLLM-Omni）、三方平台与开源网关适配避坑](#145-本地自托管sglang--vllm-omni三方平台与开源网关适配避坑)
- [14.6 MiniMax 官方与开源生态参考链接](#146-minimax-官方与开源生态参考链接)

---

## 14.1 厂商概览：海内外双站隔离、双代协议与非幂等架构

| 项目 | 官方规格与工程实测结论 |
| - | - |
| **Base URL（海内外物理隔离）** | - **国际站（Global）**：`https://api.minimax.io`<br>- **中国站（Mainland China）**：规范主域名 **`https://api.minimax.cn`**，同时 **`https://api.minimaxi.com` 为线上等效互通的官方活跃双域名别名**（官方 `MiniMax-MCP`、`mmx-cli` README 及 `New-API` 仍广泛采用，中国站 OAuth 亦走 `https://account.minimaxi.com`；真正废弃淘汰的早期旧域名是 `api.minimax.chat`）。<br>⚠️ **路径后缀剥离避坑**：若客户端复用了 Anthropic 兼容对话配置 `https://api.minimax.io/anthropic`（或 `.../anthropic/v1/messages`），调用生图接口前**必须剥离末尾 `/anthropic` 后缀**；使用标准 OpenAI SDK 直连 H3 接口时，`base_url` 填 `https://api.minimax.io/v1`（或 `https://api.minimax.cn/v1`） |
| **鉴权头与两类 Key 隔离红线** | 标准请求头：**`Authorization: Bearer <API_KEY>`**（底层网关亦兼容 `x-api-key: <API_KEY>`）。<br>⚠️ **三重凭证隔离约束**：<br>1. **海内外双站物理隔离**：国际站（`platform.minimax.io`）与中国站（`platform.minimax.cn` / `platform.minimaxi.com`）账号体系、余额与 API Key 完全不通，跨站混用必报 `401 (1004 / 2049)`；<br>2. **按量付费 Key vs M Plan 订阅 Key 严格隔离**：按量付费密钥（通常以 `sk-api-` 开头，扣开放平台账户余额）与个人订阅 **M Plan / Token Plan API Key** 不可混用——M Plan `Go` 档**不支持 `MiniMax-H3-Image-Highspeed`**（调用返 `HTTP 402`，内部码 `2068`），且 M Plan 全档位均**不支持 Legacy `image-01` / `image-01-live`**；反之拿按量付费 Key 调订阅余量接口返 `2057` |
| **两代并存的协议与路由架构** | 平台同时运行两套**请求参数、响应结构与错误语义彻底割裂**的生图协议：<br>1. **现役主力 H3 OpenAI 兼容协议**（`MiniMax-H3-Image` / `MiniMax-H3-Image-Highspeed`）：<br>   - 文生图：`POST /v1/images/generations`（`application/json`）<br>   - 图像编辑（1–16 图）：`POST /v1/images/edits`（同时支持 `application/json` 与 `multipart/form-data`）<br>   - 独立同步 Prompt 扩写：`POST /v1/h3_image_context_ir`（⚠️ 注意路径是顶层 `/v1/h3_image_context_ir`，**不是** `/v1/images/context_ir`，且仅支持 `MiniMax-H3-Image`）<br>   - 参考图预上传：`POST /v1/files/upload`（`purpose="image_generation_input"` → 引用 URI `mm_file://{file_id}`，有效期 **7 天**）<br>2. **历史 Legacy 自有协议**（`image-01` / `image-01-live`）：<br>   - 文生图与人像主体参考合一：`POST /v1/image_generation`（`application/json`，响应携带 `base_resp`，业务错误常返 `HTTP 200`） |
| **调用模式、`600s` 超时与非幂等重试禁令** | 全系接口均为**同步 HTTP 连接**（无异步 Task ID 轮询端点、无 Webhook）；H3 文生图与编辑在 `response_format: "url"` 下支持 **`stream: true` SSE 流式逐张推送**（排队/推理等待期间每 **15 秒** 推送一行 `: keepalive` SSE 注释保活，响应头最迟随首个 keepalive 在约 15 秒内返回）。<br>⚠️ **非幂等重复扣费头号红线**：服务端单次最长等待 **`600 秒`**，客户端超时或主动断开连接后，**服务端仍会继续完成生图并正常扣费**！使用 OpenAI Python/JS SDK 或配置网关上游时，**必须显式设置 `timeout=600`（官方 `MiniMax-MCP` 设为 `610s`）且强制设置 `max_retries=0`**（关闭 OpenAI SDK 默认的 2 次自动重试，否则一次耗时较长的 4K 多图请求超时重放会造成最高 3 倍重复生图与扣费！） |
| **核心能力边界与官方 `README` 勘误** | - **H3 云端 API 明确不支持**：`seed`（随机种子）、`mask`（局部涂抹蒙版）、`background`（透明背景直出）、`negative_prompt`、生成过程预览草稿图（`partial_images`）以及独立整数 `width`/`height` 参数。<br>- 📌 **GitHub 官方仓库 `README` 云端规格表 3 处硬伤勘误**：`MiniMax-AI/MiniMax-H3-Image` 仓库中英 `README` 的云端规格表写错了 3 项核心契约，切勿照搬——① 云端默认输出格式实为 **`jpeg`**（压缩质量默认 `95`，**不是** `PNG`；仅本地 SGLang/vLLM-Omni 默认出 `PNG`）；② 云端自定义尺寸字段实为字符串 **`size: "WIDTHxHEIGHT"`**（**不是** `width` + `height`；`width`/`height` 仅存在于旧版 `image-01`）；③ 云端默认开启扩写时完整读取 **`<= 32,000` Unicode 字符**，**仅在文生图显式传 `disable_prompt_enhanced: true` 关闭扩写时**才受约前 `4,096 tokens` 截断 |
| **`GET /v1/models` 盲区与官方 MCP 真值** | - **切勿用 `/v1/models` 探测生图模型**：线上真实 `GET /v1/models` **仅返回文本 LLM ID（不含任何图像、视频或语音模型）**，且仍残留 `MiniMax-M2` / `M2.1*` 等调用必返 `404 (2069)` 的已下线僵尸 ID。<br>- **官方 MCP 生图能力勘误**：中英 `api-overview.md` 仍停留在“支持语音/视频/音乐”的过时描述；核查 `MiniMax-AI/MiniMax-MCP` 源码（PR `#104`、`#110`）与中国站 `llms.txt` 确认，官方 MCP **早已内置默认调用 `MiniMax-H3-Image` 的 `text_to_image` 与 `image_edit` 工具**（音乐工具反而已被移除；而 M Plan 专属的 `token-plan-mcp` 仅含 `web_search` 与图片理解识图） |
| **速率限制（IPM / RPM）与双模型扩容** | - **`MiniMax-H3-Image`**：文生图 + 编辑共享 **`1,000 IPM`**（Images Per Minute，每次请求按 `n` 计入张数）；<br>- **`MiniMax-H3-Image-Highspeed`**：拥有**独立的 `1,000 IPM` 配额池**（高并发网关双模型分流合计可达 `2,000 IPM`）；<br>- **`POST /v1/h3_image_context_ir`**：独立 **`200 RPM`**；<br>- **Legacy `image-01` / `image-01-live`**：**`10 RPM`** + **每分钟最多 `60` 张**（注：官方限流表因历史遗留将该 `60` 错填在 `TPM` 列，`IPM` 列留空，实为 60 张/分钟配额） |
| **结果 URL 有效期与海内外区域差异** | - **临时 URL 必须立即转存**：中国站返回阿里云乌兰察布 OSS 签名链接（`hailuo-image-algeng-data.oss-cn-wulanchabu.aliyuncs.com`，文档明确标注 **24 小时过期**）；国际站返回 `video-product.cdn.minimax.io/h3_image/...`（`image-01` 标 24 小时，H3 标为不保证长期有效的临时链接），生产环境统一按 **≤ 24 小时临时链接**由服务端立即下载落盘；<br>- **中国站独占参数 `aigc_watermark`**：仅中国站全部生图接口（H3 与 `image-01*`）文档化了布尔参数 `aigc_watermark`（默认 `false`），国际站 Schema 无此字段，跨站统一适配器仅应在直连中国站或显式开启时下发该字段 |

---

## 14.2 模型总表、全谱系定价与 M Plan 订阅配额（海内外双站对照）

### 14.2.1 MiniMax 全系图像模型与组件规格总表

| 模型 ID / 组件名 | 发布时间与开源状态 | 调用端点 | 底层架构与核心参数 | 输入 / 输出规模上限 | 关键状态与工程选型定位 |
| - | - | - | - | - | - |
| **`MiniMax-H3-Image`** | `2026-11-10` 发布<br>**开源权重**（`MiniMax-H3-Image Community License`） | `POST /v1/images/generations`<br>`POST /v1/images/edits`<br>`POST /v1/h3_image_context_ir` | **33.1B** 单流密集 DiT（50 层，3D 多模态 RoPE）+ 共享 Qwen3-VL 文本编码器 + 16×/2×2 Patch VAE（每 Token 覆盖 `32×32 px`），**6 步 PDD 无 CFG（`guidance_scale=1`）蒸馏** | Prompt `<= 32,000` 字符；参考图 `1–16` 张（单文件及总包 `<= 64 MiB`）；单次 `n: 1–10`；单图面积 **`655,360`～`20,000,000 px`**（原生 **16 MP `4K` 直出**无超分） | **现役旗舰主力**：文生图与多图编辑同一 Checkpoint 统一建模，指令遵循、中英文字推理排版与 4K 写实细节均处开源第一梯队 |
| **`MiniMax-H3-Image-Highspeed`** | `2026-11` 上线<br>**云端闭源极速版** *(注：`faq_models.md` 与发版日志漏列，但在售且真机可用)* | `POST /v1/images/generations`<br>`POST /v1/images/edits`<br>*(不支持 `/v1/h3_image_context_ir`)* | 云端低延迟加速推理集群（生成参数、尺寸与参考图限制同标准版） | 同 `MiniMax-H3-Image`（`n: 1–10`、`1–16` 图、最高 `20 MP`），拥有独立 `1,000 IPM` 配额桶 | **现役低延迟主力**：图片输入/输出 Token 单价为标准版 **2 倍**；⚠️ **不支持独立 Context-IR 端点（返 `400`），M Plan `Go` 档不可用（返 `402/2068`），官方 `mmx-cli`/`MiniMax-MCP` 暂漏加其白名单** |
| `H3-Image-Context-IR` *(计费 SKU，非 `model` 值)* | `2026-11-10` 上线 | `POST /v1/h3_image_context_ir`（请求体 `model` 必须传 **`"MiniMax-H3-Image"`**） | 云端多模态提示词增强与比例决策模型（输出完整英文画面长描述 + 自动 `X:Y` 比例） | Prompt `<= 32,000` 字符；可选 `1–16` 张参考图；独立限流 `200 RPM` | 供预览/人工精修扩写词，或为本地 SGLang / vLLM-Omni 推理提供官方同源前置扩写。⚠️ **切勿与视频 V2 异步计费项 `MiniMax-H3-Context-IR` 混淆** |
| `MiniMax-H3-Image-PE` *(本地开源扩写模型)* | `2026-11` 开源（HuggingFace NVFP4 `17.9 GB`） | 本地离线脚本 `scripts/expand_prompt.py` 或 `diffusers` | 针对 H3-Image 训练的本地提示词扩写模型 | **仅发布了文生图（T2I）权重** | ⚠️ **图像编辑（Edit）PE 权重尚未发布**（仓库仅提供 `prompt/edit/task_prompt.txt` 模板供外接自有 VLM 使用） |
| `image-01` | 国际站记 `2025-02-15` / 中国站记 `2025-04-02`<br>闭源 Legacy | `POST /v1/image_generation` | 初代自研图像生成模型（按张固定计费） | Prompt `<= 1,500` 字符；仅单张 `character` 人像主体参考（`< 10 MB` JPG/PNG）；`n: 1–9`；输出最高 `2048 px` | **历史兼容模型**（仅限按量付费，不在 M Plan 内）：保留 `seed`、自定义 `width`/`height`（`[512, 2048]` 且 8 倍数）及 `21:9`（`1344×576`）支持 |
| `image-01-live` | `2025` 上线<br>闭源 Legacy 风格版 | `POST /v1/image_generation` | 二次元 / 手绘插画风格化分支模型 | Prompt `<= 1,500` 字符；`n: 1–9`；固定预设比例（**不支持 `21:9` 与自定义 `width`/`height`**） | **历史兼容风格模型**（仅按量付费）：中国站文生图/图生图均开放 `style`（`漫画`/`元气`/`中世纪`/`水彩`）；国际站文档仅在 `i2i` 枚举保留该模型且移除了 `style` |

---

### 14.2.2 官方全量 Token 费率、双站单张参考价与三大计费陷阱

#### 1) 基础单价表（国际站 USD vs 中国站 CNY）

| 模型 / 计费项 | 计费模式 | 国际站（`api.minimax.io`） | 中国站（`api.minimax.cn` / `api.minimaxi.com`） | 计费口径与折扣规则说明 |
| - | - | - | - | - |
| **`MiniMax-H3-Image`**（标准版） | Token 复合计费 | 文本输入：**`$2.30` / 1M**<br>图片输入：**`$1.50` / 1M**<br>图片输出：**`$3.80` / 1M** | 文本输入：**`¥15` / 1M**<br>图片输入：**`¥10` / 1M**<br>图片输出：**`¥25` / 1M** | `input_tokens_details.text_tokens` 包含原始 Prompt + 内置 Context-IR 扩写折算的等效输入文本 Token；**最终交付图 `宽 × 高 >= 16,600,000 px` 时整单总费用享限时 5 折** |
| **`MiniMax-H3-Image-Highspeed`**（极速版） | Token 复合计费 | 文本输入：**`$2.30` / 1M**<br>图片输入：**`$3.00` / 1M**<br>图片输出：**`$7.60` / 1M** | 文本输入：**`¥15` / 1M**<br>图片输入：**`¥20` / 1M**<br>图片输出：**`¥50` / 1M** | 文本输入单价与标准版一致，图片输入与图片输出单价为标准版 **2 倍**；同样享受 **`>= 16,600,000 px` 整单限时 5 折** |
| **`H3-Image-Context-IR`**（`/v1/h3_image_context_ir`） | 等效输入 Token | 输入：**`$2.30` / 1M**<br>*(无独立输出列)* | 输入：**`¥15` / 1M**<br>*(无独立输出列)* | 扩写模型消耗的文本/参考图输入、思考链与输出 Token 按各自单价折算合并计入 `usage.input_tokens`（`total_tokens == input_tokens`）；失败或安全拦截请求不计费 |
| `image-01` / `image-01-live` *(Legacy)* | 按成功生成张数 | **`$0.0035` / 张** | **`¥0.025` / 张** | 仅对成功生成的图片（`metadata.success_count`）计费，仅支持开放平台余额按量扣费 |

#### 2) 官方典型场景单张总费用参考表（含内置扩写 Token 估算）

| 任务场景 | 参考图规格 | 输出档位（`1:1`） | 输出图片 Tokens | `MiniMax-H3-Image`<br>国际站（USD） / 中国站（CNY） | `MiniMax-H3-Image-Highspeed`<br>国际站（USD） / 中国站（CNY） |
| - | - | - | - | - | - |
| **文生图（T2I）** | 无 | `1K`（`1024×1024`） | **`4,096`** *(与 2K 相同!)* | **`$0.02179`** / **`¥0.1430`** | **`$0.03529`** / **`¥0.2319`** |
| **文生图（T2I）** | 无 | `2K`（`2048×2048`） | **`4,096`** | **`$0.02333`** / **`¥0.1531`** | **`$0.03622`** / **`¥0.2380`** |
| **文生图（T2I）** | 无 | **`4K`（`4096×4096`，`16.78 MP`）** | **`16,384`** *(触发整单 5 折)* | **`$0.03439`** *(原 `$0.06879`)* / **`¥0.2261`** *(原 `¥0.4522`)* | **`$0.06501`** *(原 `$0.13001`)* / **`¥0.4275`** *(原 `¥0.8550`)* |
| **图像编辑（1 张参考图）** | `1 × 1K`（`~2,050` In Img） | `1K`（`1024×1024`） | **`4,096`** | **`$0.02654`** / **`¥0.1744`** | **`$0.04525`** / **`¥0.2978`** |
| **图像编辑（1 张参考图）** | `1 × 1K`（`~2,050` In Img） | `2K`（`2048×2048`） | **`4,096`** | **`$0.02658`** / **`¥0.1747`** | **`$0.04576`** / **`¥0.3011`** |
| **图像编辑（1 张参考图）** | `1 × 1K`（`~2,050` In Img） | **`4K`（`4096×4096`）** | **`16,384`** *(触发整单 5 折)* | **`$0.03656`** *(原 `$0.07312`)* / **`¥0.2404`** *(原 `¥0.4809`)* | **`$0.06837`** *(原 `$0.13673`)* / **`¥0.4499`** *(原 `¥0.8998`)* |
| **图像编辑（3 张参考图）** | `3 × 1K`（`~6,150` In Img） | `1K`（`1024×1024`） | **`4,096`** | **`$0.03563`** / **`¥0.2346`** | **`$0.06037`** / **`¥0.3982`** |
| **图像编辑（3 张参考图）** | `3 × 1K`（`~6,150` In Img） | `2K`（`2048×2048`） | **`4,096`** | **`$0.04177`** / **`¥0.2746`** | **`$0.06069`** / **`¥0.4003`** |
| **图像编辑（3 张参考图）** | `3 × 1K`（`~6,150` In Img） | **`4K`（`4096×4096`）** | **`16,384`** *(触发整单 5 折)* | **`$0.03957`** *(原 `$0.07914`)* / **`¥0.2605`** *(原 `¥0.5211`)* | **`$0.07703`** *(原 `$0.15407`)* / **`¥0.5073`** *(原 `¥1.0146`)* |

#### 3) 两个极易踩空的线上计费铁律

1. **云端传 `area: "1K"` 并不会减少输出图片 Token（`1K == 2K` 画布下采样机制）**：
   H3-Image 的 VAE + 2×2 Patch 决定每个视觉输出 Token 覆盖 `32×32 = 1,024 px`，但云端推理集群与开源 SGLang/vLLM-Omni 一样，默认最小生成画布面积固定为 **`2048×2048`（`4,194,304 px`）**——请求 `1K`（`1024×1024`）时，服务端依然在 `2K` 画布上完成 6 步扩散推理再下采样输出。经 `LiteLLM`（`#50881`）线上真实账单 `usage` 抓包验证：**`area: "1K"`（`1024×1024`）与 `area: "2K"`（`2048×2048`）计收的 `output_tokens` 完全一致，均为 `4,096`**（`16:9` `1360×768` 与 `2720×1536` 均为 `4,080`）！上表中 `1K` 与 `2K` 微小的美分差额仅源于采样测算时随机扩写文本长度浮动。除非为了节省前端下载带宽（或做网关低流量健康检查），**生产出图直接选 `2K` 或享 5 折的 `4K` 性价比远高于 `1K`**。
2. **4K 限时 5 折的硬像素门槛 `16,600,000 px`（切勿手写贴边略小的自定义尺寸！）**：
   官方促销规则按**最终交付图片的 `width × height >= 16,600,000` 像素**判定是否给予**整次请求总费用（含输入扩写文本 + 参考图输入 + 输出图片 Token）5 折**。使用官方 `area: "4K"` 时所有预设比例均 `>= 16,777,216 px`（必享 5 折，以至于 3 参考图编辑出 `4K` 的 `$0.03957` 甚至比出 `2K` 的 `$0.04177` **更便宜**！）；但若你手写自定义 `size: "4064x4064"`（`16,516,096 px < 16,600,000 px`），将因差 `0.5%` 像素错失整单 5 折，实付账单反而比 `4096x4096` 贵出近一倍！

---

### 14.2.3 M Plan 个人订阅档位权限与配额查询接口

| M Plan 档位 | 可用生图模型 | 国际站总配额倍率（相对 Go） | 中国站总配额倍率（相对 Go） | 配额消耗窗口规则（重要） |
| - | - | - | - | - |
| **Go** | **仅 `MiniMax-H3-Image`** *(调 Highspeed 返 `402/2068`)* | `1×` | `1×`（文档标 `-`） | **仅消耗 7 天周额度**（不消耗 5 小时窗口额度） |
| **Explore** | `MiniMax-H3-Image` + `MiniMax-H3-Image-Highspeed` | `3×` | `3 倍` | **仅消耗 7 天周额度**（5 小时窗口耗尽后仍可继续生图） |
| **Build** | `MiniMax-H3-Image` + `MiniMax-H3-Image-Highspeed` | `7.5×` | `12 倍` | **仅消耗 7 天周额度** |
| **Scale** | `MiniMax-H3-Image` + `MiniMax-H3-Image-Highspeed` | `11.5×` | `33 倍` | 全站所有模型均**仅受 7 天周额度限制**（无 5 小时窗口） |

- **M Plan 实时余量百分比查询接口**：
  使用 M Plan API Key 请求 `GET https://api.minimax.io/backend/account/token_plan/remains_percent`（中国站换 `https://api.minimax.cn/...`），读取 `model_remains[0]`（`model_name: "general"`）中的 `current_weekly_used_percent`（如 `"19%"`）、`current_weekly_status`（`1` 正常 / `2` 耗尽 / `3` 无限制）及毫秒级重置时间戳 `weekly_end_time`（`base_resp.status_code`：`0` 成功、`1016` 无效 Key、`1003` 非允许 Key 或 `GroupId` 不匹配；非 M Plan Key 调相关订阅接口返 `2057`）。

---

## 14.3 H3 主力与 Legacy 历史接口全量参数详表

### 14.3.1 H3 文生图：`POST /v1/images/generations`

- **完整 URL**：`https://api.minimax.io/v1/images/generations`（中国站：`https://api.minimax.cn/v1/images/generations` 或 `https://api.minimaxi.com/v1/images/generations`）
- **请求头**：`Content-Type: application/json` + `Authorization: Bearer <API_KEY>`

#### 请求 Body 全量参数表（`application/json`）

| 参数名 | 类型 | 必填 | 默认值 | 枚举 / 范围与跨参数互斥约束 |
| - | - | - | - | - |
| `model` | `string` | **是** | — | 枚举：`MiniMax-H3-Image`、`MiniMax-H3-Image-Highspeed` |
| `prompt` | `string` | **是** | — | 画面文本描述，长度 **`1..32,000` Unicode 字符**（去除首尾空白后计数；空串或纯空白返 `400 / 2014`）。<br>- 默认开启扩写时完整读取最多 `32,000` 字符并译写为英文全图描述；<br>- 当 `disable_prompt_enhanced: true` 时原样送入生图模型，仅约前 **`4,096 tokens`** 生效（超出部分静默失效，建议传入详细英文长段落） |
| `disable_prompt_enhanced` | `boolean` | 否 | `false` | 是否关闭内置 H3-Image-Context-IR 提示词增强。<br>⚠️ **强耦合校验规则**：设为 `true` 时，因不再运行自动决定比例的扩写模型，**请求中必须显式指定画幅**——① 传具体 `size: "WIDTHxHEIGHT"`，或 ② `size` 省略/`"auto"` 且显式传具体 `aspect_ratio: "X:Y"`（此时 `aspect_ratio` **不可**省略或为 `"auto"`，否则必返 **`HTTP 400`**！） |
| `n` | `integer` | 否 | `1` | 单次生成图片张数，范围 **`[1, 10]`**。当开启扩写且 `n > 1` 时，服务端会**为每张图独立运行一次扩写**，返回的 `data[i].revised_prompt` 逐张不同 |
| `size` | `string` | 否 | `"auto"` | 输出尺寸模式（二选一，与 `aspect_ratio` / `area` 严格互斥）：<br>1. **`"auto"`（或省略）**：由 `aspect_ratio` + `area` 决定输出宽高；<br>2. **`"WIDTHxHEIGHT"`**（如 `"2720x1536"`、`"4096x4096"`）：两个正整数，必须同时满足总面积 **`655,360 <= W × H <= 20,000,000`** 且宽高比 **`1:3 <= W:H <= 3:1`**（含边界），服务端**绝不自动缩放或向 32 取整**，越界直接返 `400`。<br>⚠️ **互斥红线**：当 `size` 为 `"WIDTHxHEIGHT"` 时，**严禁同时传 `aspect_ratio` 或 `area`（哪怕传 `"auto"` 也会报 `400`）**！ |
| `aspect_ratio` | `string` | 否 | `"auto"` | 目标宽高比（仅当 `size` 省略或为 `"auto"` 时允许传入）：<br>- `"auto"`：由内置扩写模型根据提示词语义自动挑选 `1:3..3:1` 间的比例（`disable_prompt_enhanced: true` 时禁用）；<br>- `"X:Y"`：`X` 与 `Y` 必须为 **`1..300` 的正整数**（⚠️ **不支持小数比值**，如不可传 OpenRouter 枚举里的 `"2.35:1"` 或 `"19.5:9"`，需化为整数比 `"47:20"` 或 `"39:18"`），且比值落在 **`[1:3, 3:1]`** 闭区间内（如 `"16:9"`、`"3:4"`、`"21:9"`、`"3:1"`） |
| `area` | `string` | 否 | **`"4K"`** | 目标像素面积档位（仅当 `size` 省略或为 `"auto"` 时允许传入）。枚举：**`"1K"`**（目标 `1024²`）、**`"2K"`**（目标 `2048²`）、**`"4K"`**（默认，目标 `4096²` ≈ `16.8 MP`，自动触发整单 5 折） |
| `output_format` | `string` | 否 | **`"jpeg"`** | 输出图像编码格式。枚举：`"jpeg"`（默认）、`"jpg"`（与 `"jpeg"` 等价，响应顶层 `output_format` 统一回写为 `"jpeg"`）、`"png"`、`"webp"` |
| `output_compression` | `integer` | 否 | `95` | 有损压缩质量，范围 **`[0, 100]`**（数值越高质量越好、体积越大；越界返 `400`）。仅对 `jpeg` / `jpg` / `webp` 生效；当 `output_format: "png"` 时**云端自动忽略该字段**（不会像 OpenAI 那样报错） |
| `response_format` | `string` | 否 | **`"url"`** | 返回载体格式。枚举：<br>- `"url"`（默认）：返回临时 CDN 签名下载链接；<br>- `"b64_json"`：返回纯 Base64 字符串。⚠️ **`b64_json` 两大硬限制**：① **不支持 `stream: true`**（同传返 `400`）；② 受单次请求**总输出像素面积（`n × W × H`）上限**约束——`output_format: "png"` 时总面积 **`<= 20,000,000 px`**（即 `4K` 最多 `n=1`！`n=2` 出 `4K PNG` 传 `b64_json` 必报 `400`）；`jpeg` / `webp` 时总面积 **`<= 80,000,000 px`**（即 `4K` 最多 `n=4`，`2K` 可满配 `n=10`） |
| `stream` | `boolean` | 否 | `false` | 设为 `true` 时切换为 `text/event-stream`（SSE），每完成一张图立即推送事件，仅支持搭配 `response_format: "url"` |
| `aigc_watermark` | `boolean` | 否 | `false` | **仅中国站（`api.minimax.cn` / `api.minimaxi.com`）文档化支持**：是否在生成图上叠加显式 AIGC 标识水印；国际站 Schema 无此字段 |

---

### 14.3.2 H3 `area` 档位精确像素换算公式与全比例尺寸速查表

当使用 `aspect_ratio: "X:Y"` + `area` 时，服务端与官方 `examples/context_ir.py` 采用同一独立取整公式计算输出宽高（设目标基准面积 $A \in \{1024^2, 2048^2, 4096^2\}$）：

$$W = \mathrm{round}\!\left(\frac{\sqrt{A \cdot X / Y}}{32}\right) \times 32, \qquad H = \mathrm{round}\!\left(\frac{\sqrt{A \cdot Y / X}}{32}\right) \times 32$$

| 常用宽高比 `X:Y` | `area: "1K"`（`output_tokens`） | `area: "2K"`（`output_tokens`） | `area: "4K"`（默认，均 `>= 16.6M px` 享整单 5 折） | 工程尺寸换算避坑提示 |
| - | - | - | - | - |
| **`1:1`** | `1024x1024`（`4,096`） | `2048x2048`（`4,096`） | **`4096x4096`**（`16,777,216 px` / `16,384` Tokens） | `1K` 与 `2K` 输出计费 Token 完全相同 |
| **`4:3` / `3:4`** | `1184x896` / `896x1184` | `2368x1760` / `1760x2368` | **`4736x3552`** / **`3552x4736`**（`16,822,272 px`） | ⚠️ **`2K` 不是 `4K ÷ 2`**（`3552 ÷ 2 = 1776 != 1760`，各档独立向 32 四舍五入） |
| **`3:2` / `2:3`** | `1248x832` / `832x1248` | `2496x1664` / `1664x2496` | **`5024x3360`** / **`3360x5024`**（`16,880,640 px`） | 摄影标准画幅，4K 高达 `16.88 MP` |
| **`16:9` / `9:16`** | `1360x768` / `768x1360`（`4,080`） | `2720x1536` / `1536x2720`（`4,080`） | **`5472x3072`** / **`3072x5472`**（`16,809,984 px`） | *注：若 `aspect_ratio: "auto"` 选出 `85:48` 等近似比，会出现 `5440x3072`* |
| **`21:9` / `9:21`** | `1568x672` / `672x1568` | `3136x1344` / `1344x3136` | **`6272x2688`** / **`2688x6272`**（`16,859,136 px`） | 超宽电影画幅直出，无需后期裁切 |
| **`3:1` / `1:3`** *(极值)* | `1792x608` / `608x1792` | `3552x1184` / `1184x3552` | **`7104x2368`** / **`2368x7104`**（`16,822,272 px`） | 原生支持的最大长宽比边界（超 `3:1` 报 `400`） |

---

### 14.3.3 H3 图像编辑与多图参考：`POST /v1/images/edits`（附 `/v1/files/upload` 预上传）

- **完整 URL**：`https://api.minimax.io/v1/images/edits`（中国站：`https://api.minimax.cn/v1/images/edits`）
- **双编码模式全支持**：
  1. **`application/json`（生产多图首选）**：通过 `images: [{"image_url": "..."}]` 传入 **`1–16` 张**参考图，支持三种 URI 形态——① 公网 `http(s)://` URL；② 预上传文件句柄 **`mm_file://{file_id}`**；③ `data:image/<format>;base64,<Base64>`（`<format>` 须小写，如 `jpeg`、`png`、`webp`）；
  2. **`multipart/form-data`（直传本地文件 / OpenAI SDK `client.images.edit`）**：通过重复表单文件字段传入 `1–16` 张图。📌 **Schema 勘误**：官方 OpenAPI 的 `H3ImageEditMultipartReq` 虽在 `properties` 中只写了 `image`，但服务端线上**同时接受字段名 `image` 与 `image[]`**（完美兼容 OpenAI Python SDK 多图默认发送的 `image[]`），数组/上传顺序即对应提示词中的第 1～第 16 张参考图（`<Picture 1>`..`<Picture 16>`）。

#### 参考图硬性约束与 `edits` 专属参数差异

| 维度 | 官方硬限制与工程避坑要点 |
| - | - |
| **参考图数量与格式** | **`1–16` 张**；支持 **`JPG`、`JPEG`、`PNG`、`WEBP`、`HEIC`、`HEIF`** 共 6 种格式 |
| **参考图尺寸与比例** | 单张宽高均须在 **`[128, 8192] px`** 闭区间内，且单张长短边比 **`<= 4:1`**（注意输入参考图放宽到 `4:1`，而输出图像仍限 `3:1`） |
| **请求体 `64 MiB` 上限** | 单张文件 **`<= 64 MiB`（`67,108,864` 字节）**，且**单次 HTTP 请求总包体（JSON 或 Multipart 合计）`<= 64 MiB`**（超限返 `HTTP 413`）。因 Base64 Data URI 体积膨胀约 `4/3` 倍，多张高清参考图严禁拼 Data URI，应改用公网 URL 或先走 `/v1/files/upload` 拿 `mm_file://{file_id}` |
| **强制扩写不可关闭** | **`POST /v1/images/edits` 没有 `disable_prompt_enhanced` 参数**——所有编辑请求强制经过多模态 Context-IR 扩写（其他参数 `model`、`prompt`、`n`、`size`、`aspect_ratio`、`area`、`output_format`、`output_compression`、`response_format`、`stream`、`aigc_watermark`［仅中国站］均与 `14.3.1` 文生图完全一致） |

#### 配套大文件预上传：`POST /v1/files/upload`（获取 `mm_file://{file_id}`）

当单次传入多张大图或需在多次编辑请求间复用同一套角色设定图时，先调用文件上传接口可彻底规避 `64 MiB` 总请求体限制与重复上传耗时：

- **请求**：`POST /v1/files/upload`（`multipart/form-data`），表单传 `purpose="image_generation_input"` + `file=@local_ref.png`（单文件 `<= 64 MiB`）；
- **响应**：`{"file": {"file_id": 298765432109876, "bytes": 4192304, "created_at": 1794020000, "filename": "local_ref.png", "purpose": "image_generation_input"}, "base_resp": {"status_code": 0, "status_msg": "success"}}`（⚠️ 注意 `file_id` 真实 JSON 类型为 **`int64` 整数**，拼入 H3 参考图时格式化为字符串 `"mm_file://298765432109876"`；上传的输入文件有效期为 **7 天**；若需主动清理，调 `POST /v1/files/delete` 须发 **`application/json`** `{"file_id": 298765432109876, "purpose": "image_generation_input"}`——中国站文件 OpenAPI 曾误把 `delete` 请求头写成 `multipart/form-datan`，切勿采信）。

#### 生产级多参考图编辑示例（Python · 预上传 `mm_file://` + 非幂等防重放 + 部分失败容错）

```python
import os
from pathlib import Path
import requests

API_BASE = os.environ.get("MINIMAX_API_BASE", "https://api.minimax.io")
API_KEY = os.environ["MINIMAX_API_KEY"]
HEADERS = {"Authorization": f"Bearer {API_KEY}"}

def upload_ref_image(file_path: Path) -> str:
    """预上传参考图获取 7 天有效期的 mm_file://{file_id}，规避 64 MiB 总包体上限"""
    with file_path.open("rb") as f:
        resp = requests.post(
            f"{API_BASE}/v1/files/upload",
            headers=HEADERS,
            data={"purpose": "image_generation_input"},
            files={"file": (file_path.name, f)},
            timeout=120,
        )
    resp.raise_for_status()
    body = resp.json()
    if body.get("base_resp", {}).get("status_code", 0) != 0:
        raise RuntimeError(f"文件上传业务失败: {body.get('base_resp')}")
    return f"mm_file://{body['file']['file_id']}"

# 1. 上传两张高清参考图（顺序对应图 1、图 2）
character_uri = upload_ref_image(Path("hero_sheet.png"))
scene_uri = upload_ref_image(Path("cyber_alley.webp"))

# 2. 调用 H3 图像编辑（默认 area="4K" 自动满 16.6MP 触发整单 5 折；严禁自动重试！）
session = requests.Session()
edit_resp = session.post(
    f"{API_BASE}/v1/images/edits",
    headers=HEADERS,
    json={
        "model": "MiniMax-H3-Image",
        "prompt": "让图 1 中的角色站在图 2 的霓虹雨夜小巷中央，保持角色服装与面部特征完全一致，电影级冷暖对比光",
        "images": [
            {"image_url": character_uri},
            {"image_url": scene_uri},
        ],
        "aspect_ratio": "16:9",
        "area": "4K",
        "n": 2,
        "output_format": "webp",
        "output_compression": 95,
        "response_format": "url",
    },
    timeout=600,
)
edit_resp.raise_for_status()
result = edit_resp.json()

print("计费用量:", result["usage"], "Trace ID:", result.get("request_id"))
ext = result["output_format"]
for idx, item in enumerate(result["data"]):
    if "error" in item:
        print(f"槽位 {idx} 未出图 ({item['error']['code']}): {item['error']['message']}")
        continue
    img_bytes = requests.get(item["url"], timeout=120).content
    Path(f"edit_4k_{idx}.{ext}").write_bytes(img_bytes)
```

---

### 14.3.4 独立同步提示词增强：`POST /v1/h3_image_context_ir`

在不生成图片的前提下，单独运行云端内置的同款多模态扩写模型，用于前端“提示词预览与人工微调”两步工作流，或作为本地自托管 SGLang / vLLM-Omni 的官方前置扩写器。

- **完整 URL**：`https://api.minimax.io/v1/h3_image_context_ir`（中国站：`https://api.minimax.cn/v1/h3_image_context_ir`）
- **超时建议**：通常数秒内返回，服务端上限 `600s`，客户端 `timeout` 仍建议设 `>= 600s`。

| 参数名 | 方向 | 类型 | 必填 | 取值约束与两步法省钱边界 |
| - | - | - | - | - |
| `model` | 请求 | `string` | **是** | **固定只能传 `"MiniMax-H3-Image"`**（传 `"MiniMax-H3-Image-Highspeed"` 或计费名 `"H3-Image-Context-IR"` 均直接返回 **`HTTP 400`**） |
| `prompt` | 请求 | `string` | **是** | 待增强的任意语种描述，`1..32,000` Unicode 字符 |
| `images` | 请求 | `array<object>` | 否 | 省略时按**文生图**扩写；传入 `1–16` 个 `{"image_url": "..."}`（支持公网 URL / `mm_file://` / Data URI）时按**多图编辑**模式扩写，自动生成含 `<Picture 1>`、`<Subject 1> is fully preserved.` 等锚点的结构化英文描述 |
| `size` / `aspect_ratio` / `area` | 请求 | `string` | 否 | 校验与互斥规则同 `14.3.1`（任何非法组合均在网关层返 `400`）。*注：文生图扩写的英文正文不随尺寸改变构图措辞，图像编辑扩写则会按目标宽高比描述画面构图* |
| `revised_prompt` | 响应 | `string` | — | **恒为详细的英文全图描述段落**（仅要求渲染在画面内部的引号文字保留原语种） |
| `aspect_ratio` | 响应 | `string` | — | **仅当请求未锁定比例**（`size` 省略/`"auto"` 且 `aspect_ratio` 省略/`"auto"`）时返回模型自动决定的 `"X:Y"` 字符串（如 `"3:2"`）；若请求已显式传入具体尺寸或比例，响应中**不包含**该字段 |
| `usage` | 响应 | `object` | — | `{"total_tokens": 3489, "input_tokens": 3489}`（全部折算为等效输入文本 Token，按 `$2.30/1M` 或 `¥15/1M` 计费） |

> 💡 **两步法免二次扩写扣费的适用边界**：
> - **文生图（T2I）可免二次扣费**：拿到 `revised_prompt`（及可选 `aspect_ratio`）并在前端人工微调后，发往 `POST /v1/images/generations` 并设置 **`disable_prompt_enhanced: true` + 具体 `size` 或 `aspect_ratio`**，生图阶段不再运行扩写、不重复计收扩写 Token；
> - **云端图像编辑（Edit）无法免二次扩写**：因为云端 `POST /v1/images/edits` 强制开启扩写且无关闭开关，把 `POST /v1/h3_image_context_ir` 的编辑扩写结果再发给**云端** `/v1/images/edits` 会触发**二次改写与双倍扩写计费**（编辑独立扩写主要供**本地自托管 SGLang / vLLM-Omni** 的 `/v1/images/edits` 使用）。

---

### 14.3.5 Legacy 历史接口：`POST /v1/image_generation`（`image-01` / `image-01-live`）

> ⚠️ **上游聚合 OpenAPI 废弃声明**：切勿使用官方目录下的聚合文件 `image_generation_api_openapi.json`（国际站为 `paths: {}` 空壳；中国站版本存在把 `style_type`/`style_weight` 错写成 `type`/`weight`、虚构请求 `metadata`、漏掉响应 `base_resp` 等 5 处严重失修错误）。维护存量 `image-01` 渠道须以下表单接口实测协议为准：

| 参数名 | 类型 | 必填 | 默认值 | 取值约束与中英双站 Schema 差异 |
| - | - | - | - | - |
| `model` | `string` | **是** | — | 枚举：`image-01`、`image-01-live` *(注：国际站 `t2i` 文档仅列 `image-01`，`i2i` 枚举含两者)* |
| `prompt` | `string` | **是** | — | 文本描述，上限 **`1,500` 字符**（远小于 H3 的 `32,000` 字符） |
| `subject_reference` | `array<object>` | 否 | — | 传入即切换为人像主体参考图生图（建议单人正面清晰照，JPG/JPEG/PNG，`< 10 MB`）：<br>`[{"type": "character", "image_file": "<公网 HTTP URL 或 data:image/jpeg;base64,...>"}]`<br>⚠️ **高频字段名陷阱**：无论传入的是 Base64 Data URI 还是公网 `https://` 链接，字段名**固定为 `image_file`**，严禁写成 `image_url`（官方 `mmx-cli` 早期在此处写错成 `image_url` 会导致参考失效或报错）！ |
| `aspect_ratio` | `string` | 否 | `"1:1"` | 8 种预设比例：`1:1`（`1024x1024`）、`16:9`（`1280x720`）、`4:3`（`1152x864`）、`3:2`（`1248x832`）、`2:3`（`832x1248`）、`3:4`（`864x1152`）、`9:16`（`720x1280`）、**`21:9`（`1344x576`，仅 `image-01` 支持）**。若与 `width`/`height` 同传，**`aspect_ratio` 优先级更高** |
| `width` / `height` | `integer` | 否 | — | **仅 `model: "image-01"` 生效**（且不可同时传 `aspect_ratio`）：须成对设置，范围 **`[512, 2048]`** 且必须为 **`8` 的整数倍** |
| `style` | `object` | 否 | — | **仅中国站 `model: "image-01-live"` 文档化支持**：`{"style_type": "漫画" \| "元气" \| "中世纪" \| "水彩", "style_weight": 0.8}`（权重范围 `(0, 1]`，传 `style` 时 `style_type` 必填） |
| `n` | `integer` | 否 | `1` | 单次生成张数，范围 **`[1, 9]`**（注意上限是 `9`，不同于 H3 的 `10`） |
| `response_format` | `string` | 否 | `"url"` | 枚举：`"url"`（返回 `data.image_urls` 字符串数组，24h 有效）或 **`"base64"`**（注意枚举值是 `"base64"` **而非** H3 的 `"b64_json"`，返回 `data.image_base64` 字符串数组！） |
| `seed` | `integer` | 否 | 随机 | 随机种子（未传时对 `n` 张图分别独立生成随机种子） |
| `prompt_optimizer` | `boolean` | 否 | `false` | 是否开启旧版提示词自动优化（注意默认是 `false`，与 H3 默认开启扩写相反） |
| `aigc_watermark` | `boolean` | 否 | `false` | 仅中国站文档化：是否添加显式水印 |

---

## 14.4 响应格式、部分失败语义、SSE 流式事件与双代错误处理

### 14.4.1 H3 非流式 JSON 响应与 `n > 1` 部分成功（Partial Failure）解析规范

当 `n > 1` 时，**只要至少有 1 张图片生成成功，HTTP 状态码即返回 `200 OK`**（且**绝不包含 `base_resp` 字段**）。`data` 数组长度恒等于请求的 `n`，按槽位 `0..n-1` 排列；被内容安全拦截（`1027`）或单张失败的槽位不含 `url` / `b64_json`，仅含 `error` 子对象，而 `usage.generated_images` 准确记录实际成功并计费的张数：

```json
{
  "created": 1792308695,
  "output_format": "jpeg",
  "data": [
    {
      "url": "https://video-product.cdn.minimax.io/h3_image/output-0.jpg?...",
      "size": "2720x1536",
      "revised_prompt": "Warm afternoon light streams through a wooden window frame onto the sill, where an orange cat lies on its side basking in the sun, eyes half-closed, film grain."
    },
    {
      "error": {
        "code": "1027",
        "message": "output image failed content safety check"
      }
    }
  ],
  "usage": {
    "generated_images": 1,
    "total_tokens": 8942,
    "input_tokens": 4862,
    "output_tokens": 4080,
    "input_tokens_details": {
      "text_tokens": 4862,
      "image_tokens": 0
    },
    "output_tokens_details": {
      "image_tokens": 4080
    }
  },
  "request_id": "021792308678142a2c883cf675b9804d"
}
```

> 📌 **中国站文档响应示例本地化误译勘误**：中国站全部 7 份 H3 接口参考文档把响应示例中的 `"revised_prompt"` 误翻译成了中文短句。线上真机无论输入中文还是其他语言，开启增强时的 `revised_prompt` **始终为英文长段落**，且 `n > 1` 时每个成功槽位各自拥有独立扩写的 `revised_prompt`；使用 OpenAI Python SDK 解析部分失败响应时，失败槽位的 `item.url` / `item.b64_json` 为 `None`，遍历时必须做判空防护。
> 若 `n` 张图**全部失败**，则直接返回非 `200` HTTP 错误状态码（全部因安全拦截失败返 `422`、全部因余额不足返 `402`、其他返 `500`）。

---

### 14.4.2 H3 流式 SSE 事件协议（`stream: true`，仅限 `response_format: "url"`）

开启 `stream: true` 后，服务端在等待期间每 **15 秒**发送 `: keepalive` 注释行；各张图片**按实际推理完成先后顺序乱序推送**（例如 `image_index: 1` 可能先于 `image_index: 0` 到达，客户端必须按 `image_index` 归位！），最后以单条 `completed`（至少 1 张成功）或 `error`（0 张成功，零扣费）收尾。

| 事件角色 | 文生图 `event` / `data.type` | 图像编辑 `event` / `data.type` | 核心载荷字段与计费注意事项 |
| - | - | - | - |
| **单张成功** | `image_generation.partial_succeeded` | `image_edit.partial_succeeded` | `created`、`model`、**`image_index`**（`0..n-1`）、**`url`**、`size`（`"WxH"`）、`output_format`、`revised_prompt` |
| **单张失败** | `image_generation.partial_failed` | `image_edit.partial_failed` | `created`、`model`、**`image_index`**、**`code`**（如 `"1027"`）、**`message`**（不影响其余图片继续推送） |
| **整单汇总完成** | `image_generation.completed` | `image_edit.completed` | `created`、`model`、**`usage`**（整单汇总 Token 与 `generated_images`）、**`request_id`**。<br>⚠️ **网关计费避坑**：此事件不含图片 URL，是**整单唯一一次汇总账单**，切勿在流式代理中把每个 `partial_succeeded` 再和 `completed` 重复累加计费！ |
| **整单全败终止** | `error` | `error` | `type: "error"`、**`error: {type, message, http_code}`**、`usage`（所有字段全为 `0`，**不扣费**）、`request_id` *(注：若在响应头发出前就发生 `400/401/402/429`，则直接返普通 HTTP JSON 错误而非 SSE 流)* |

---

### 14.4.3 双代错误处理协议割裂对照与全量内部错误码速查

> ⚠️ **`New-API` / `LiteLLM` 聚合网关头号线上事故源**：MiniMax 两代生图接口的错误信封完全相反，网关渠道层必须按端点路径分流判定，绝不可共用同一套状态解析器！

| 对比维度 | 现役 H3 协议（`/v1/images/*` & `/v1/h3_image_context_ir`） | 历史 Legacy 协议（`POST /v1/image_generation`） |
| - | - | - |
| **成功判定条件** | HTTP `200 OK`（响应 JSON **无 `base_resp` 字段**；`n > 1` 时进一步检查 `data[i].error`） | HTTP `200 OK` **且必须同时满足 `base_resp.status_code === 0`** |
| **业务报错 HTTP 状态码** | 返回标准语义 HTTP 状态码：`400`、`401`、`402`、`413`、`422`、`429`、`500` | **无效 Key（`1004`/`2049`）、余额不足（`1008`）、限流（`1002`）等常仍返回 `HTTP 200 OK`**！只看 HTTP 200 会导致渠道测活“假绿灯” |
| **错误包 JSON 结构与内部码提取** | `{"type": "error", "error": {"type": "...", "message": "... (2013)", "http_code": "400"}, "request_id": "..."}`<br>📌 **内部数字码位于 `error.message` 末尾圆括号内**，推荐用正则 `/\((\d+)\)\s*$/` 提取 | `{"id": "...", "data": null, "metadata": {"failed_count": "0", "success_count": "0"}, "base_resp": {"status_code": 1004, "status_msg": "..."}}`<br>📌 `id` 仅为同步 Trace ID；`metadata.*_count` 解析须**同时兼容整数与数字字符串**（如 `3` 与 `"3"`） |

#### 图像接口高频内部错误码排查与重试策略表

| 内部错误码 | H3 对应 HTTP 状态与 `error.type` | 真实触发原因（含官方 `errorcode.md` 漏收与勘误修正） | 工程处置与重试建议 |
| - | - | - | - |
| `0` | `200` *(仅 Legacy / Files / M Plan `base_resp`)* | 请求成功 *(注：文件管理 OpenAPI 状态码枚举表漏列了 `0`)* | 正常解析结果 |
| `1000` / `1013` / `1024` / `1033` | `500` `server_error` | 服务端内部异常或扩写子服务故障（`1013` 见文件管理接口，`errorcode.md` 漏收） | 仅在确认未进入长耗时重复计费窗口时小幅退避重试，记录 `request_id` |
| `1001` / `2066` | `500` / `504` `server_error` | 服务端处理或 Prompt 改写超时 | **谨慎重试**（确认客户端 `timeout >= 600s`，防止客户端过早断连误判超时） |
| `1002` / `1045` / `2045` | `429` `rate_limit_error` | 触发模型 `1,000 IPM`、`Context-IR` `200 RPM`、Legacy `10 RPM` 或突发流量增长限流 | **可重试**（指数退避；H3 可跨标准版与 `Highspeed` 双配额桶分流） |
| `1039` / `2046` | `429` `rate_limit_error` | 触发账号级 TPM / Token 突发增长限流 *(勘误：中国站 `errorcode.md` 误将 `1039` 解法写成“调整 `max_tokens`”，实为速率退避)* | **可重试**（降低并发退避后重发） |
| `1003` / `1004` / `1016` / `2049` | `401` `authorized_error` | API Key 无效、未带 `Bearer`、**海内外双站 Key 混用**，或 `GroupId` 不匹配（`1003`/`1016` 见订阅余量接口） | **不可重试**；核对 `api.minimax.io` vs `api.minimax.cn` 站点与 Key 归属 |
| `1008` / `2053` | `402` `insufficient_balance_error` | 开放平台账户余额不足（`1008`）或 Credits 点数不足（`2053`） | **不可重试**；触发告警充值或切换备用渠道 |
| `2056` / `2062` / `2067` | `429` 或 `402` | M Plan 订阅额度耗尽（`2056`/`2067`）或触发订阅动态限流（`2062`）。*(勘误：国际站 `errorcode.md` 写死等待 `5-hour window`，但**图像模型仅受 7 天周额度窗口限制**，周额度耗尽须等 `weekly_end_time` 重置或开启 Credits 自动抵扣)* | `2062` 可降频退避重试；`2056`/`2067` 需切按量付费 Key 或充值 Credits |
| `2057` / `2061` / `2068` | `402` `insufficient_balance_error` | 凭证/套餐类型不匹配：拿按量 Key 调订阅接口（`2057`），或 **M Plan `Go` 档调用了 `MiniMax-H3-Image-Highspeed`（`2068`）** / 调用了套餐外模型（`2061`） | **不可重试**；`Go` 档锁死路由至 `MiniMax-H3-Image` 或升级 `Explore+` |
| `1026` / `1046` | `422` `unprocessable_entity_error` | **输入拦截**：原始 `prompt`、扩写后 `revised_prompt` 或输入参考图触发内容安全策略（`1026`）或身份策略拒绝（`1046`），整单不计费 | **不可重试**；向前端提示修改提示词或参考图 |
| `1027` | `422`（全败）或 `200` `data[i].error` | **输出拦截**：生成后的图片未通过内容安全审查（部分成功时仅在失败槽位标记 `1027` 且该张不计入 `generated_images`） | **不可原样盲目重试**；调整描述降低敏感歧义 |
| `1042` / `2013` / `2014` | `400` `bad_request_error` | 参数校验失败（`2013`，如 `size` 与 `area` 同传、`disable_prompt_enhanced: true` 未传具体比例、`Context-IR` 传了 `Highspeed`）、空输入（`2014`）或隐形非法字符占比过高（`1042`） | **不可重试**；修正请求参数序列化 |
| `2022` / `2069` | `400` / `404` | 模型名不存在（`2022`）或模型已退役下线（`2069`） | **不可重试**；核对大小写精确模型名 `MiniMax-H3-Image` |

---

## 14.5 本地自托管（SGLang / vLLM-Omni）、三方平台与开源网关适配避坑

### 14.5.1 同路径 `/v1/images/*` 三套服务端契约对照（云端 API vs 本地 SGLang vs 本地 vLLM-Omni）

开源 `MiniMaxAI/MiniMax-H3-Image` 推荐使用 **SGLang** 或 **vLLM-Omni** 部署本地 HTTP 服务，虽然路由同样叫 `/v1/images/generations` 与 `/v1/images/edits`，但**请求参数契约与云端 API 截然不同**，直接把云端 Payload 发给本地服务（或反之）会立即触发 `400`：

| 协议维度 | MiniMax 官方云端 API | 本地 SGLang（`sglang serve`） | 本地 vLLM-Omni（`vllm serve --omni`） |
| - | - | - | - |
| **`model` 参数** | **必填**（`MiniMax-H3-Image` / `-Highspeed`） | 无需填写 | 无需填写 |
| **尺寸参数与必填性** | `size` 可选（默认 `"auto"`），支持 `aspect_ratio` + `area`（默认 `"4K"`），自定义 `WxH` 绝不缩放 | **`size: "WIDTHxHEIGHT"` 必填**（**不支持** `"auto"`、`aspect_ratio`、`area`） | `size` **非必填**（默认 `"1024x1024"`，同样不支持 `"auto"`、`aspect_ratio`、`area`） |
| **最小推理画布控制** | 云端内部固定最小 `2048×2048` 画布（不可配置） | 顶层字段 **`min_generation_area`**（`1024..16777216`，默认 `4194304` 即 `2048²`；传 `1024` 可关闭小图放大重采样；若配置设 `null` 则请求宽高必须为 32 倍数） | 嵌套字段 **`extra_args.min_generation_area`**（`32²..4096²`，位置与 SGLang 顶层不同！） |
| **内置 Prompt 扩写** | 默认开启（支持任意语言短句）；`edits` 强制开启 | **无内置扩写**（直读前 `4,096 tokens`；**必须预先扩写为完整英文全图长描述**） | **无内置扩写**（同 SGLang，未扩写直传中文短句画质会严重劣化） |
| **`/v1/images/edits` 编码** | 同时支持 **JSON `images[]`** 与 **Multipart `image`/`image[]`** | **仅支持 `multipart/form-data`**（重复 `image` 字段保序对应 `<Picture 1..N>`） | **仅支持 `multipart/form-data`**（重复 `image` 字段） |
| **单次张数 `n` 与流式** | `n: 1..10`，支持 `stream: true` | 固定单张 `n=1`，无流式 | 固定单张 `n=1`，无流式 |
| **采样与随机种子参数** | **不支持 `seed`**、步数或 CFG 参数 | 推荐传 **`seed` + `generator_device: "cpu"`**；`num_inference_steps` 仅限省略或 **`6`**，`guidance_scale` 仅限省略或 **`1`**（传其他值必返 `400`；`negative_prompt` 拒绝） | 采样步数（`6`）与无 CFG（`1`）约束同 SGLang |
| **默认返回格式** | **`response_format: "url"` + `jpeg`**（质量 `95`） | **`b64_json` + `PNG`**（支持 `output_compression=0` 关 PNG 压缩；启动加 `--output-path` 可切 File URL） | **`b64_json` + `PNG`** |

#### 本地部署三大高频实操避坑

1. **切勿误入 `guides/local-deploy-h3.md` 视频教程 & 留足 `135 GB` 磁盘 / Offload 显存**：
   官方文档站的 `local-deploy-h3.md` 讲的是 **50 步推理的多模态视频+音频模型 `MiniMax-H3`（`/v1/videos`）**！部署图像模型请以 HuggingFace `MiniMaxAI/MiniMax-H3-Image` 为准：本仓库含 BF16 DiT（`66.28 GB`）+ FP32 VAE（`2.34 GB`），另需从 `MiniMaxAI/MiniMax-H3` 拉取共享 Qwen3-VL `text_encoder/`（`66.7 GB`），**合计磁盘占用约 `135 GB`（常驻显存约 `126 GiB`）**。单张 80GB A100/H100 无法全量常驻，须启用 `diffusers` `enable_auto_cpu_offload` 或 SGLang/vLLM-Omni 的 Layerwise Offload + AdaLN 预计算（省 `~24.6 GiB`）；多卡低延迟可开 Ulysses 序列并行（`--ulysses-degree 4` / `--usp 4`）。
2. **本地编辑扩写缺口（`MiniMax-H3-Image-PE` 仅含文生图权重）**：
   本地跑 T2I 可额外部署 `MiniMaxAI/MiniMax-H3-Image-PE`（`17.9 GB` NVFP4）；但该仓库**尚未发布图像编辑 PE 权重**（仅提供 `prompt/edit/task_prompt.txt` 模板）。本地图像编辑要么先调云端 `POST /v1/h3_image_context_ir`（约 `$0.008`/次），要么用自有视觉大模型套用该模板生成带 `<Picture N>` 与 `<Subject N> is fully preserved.` 的英文扩写稿。
3. **开源权重许可证（`Community License`）地域限制与免费商业豁免申请**：
   本地自托管开源权重默认**排除了美国（US）、欧盟（EU）、英国（UK）与韩国（South Korea）司法管辖区**，且商业使用门槛为 **`$1M ARR`**（与 H3 视频模型的 `$20M` 授权不互通）。根据官方维护者在 HuggingFace Discussion `#3` 的正式答复，ARR `< $1M` 的开发者与中小团队可通过 **`https://platform.minimax.io/console/license`** 免费申请全球商业豁免（⚠️ *`MiniMax-H3-Image-PE` README 中残留的旧链接 `.../license` 已 `404`，必须走 `/console/license`；直接调用 MiniMax 云端付费 API 则不受开源权重地域条款限制*）。

---

### 14.5.2 三方托管平台协议差异与上游 Schema 缺陷对照

| 三方平台 | 上架模型 ID | 与官方原生 API 的核心协议差异及⚠️上游 Schema 避坑 |
| - | - | - |
| **fal.ai** | `minimax/h3-image/text-to-image`<br>`minimax/h3-image/edit`<br>`minimax/h3-image/highspeed/text-to-image`<br>`minimax/h3-image/highspeed/edit` | ① 走 `queue.fal.run` 异步队列（支持 `/cancel` 取消，原生同步不可取消）；<br>② **默认分辨率降为 `2K`（`2048x2048`，面积仅为官方默认 `4K` 的 1/4）**，无 `area`/`aspect_ratio` 字段，改用 `image_size` 且默认输出 **`png`**；<br>③ 标准版**独有 `loras` 支持**（最多挂载 4 个 LoRA 权重，额外加价；`highspeed` 不支持 LoRA）；<br>④ 参数改名为 `num_images`、`enable_prompt_expansion`（`edit` 无此开关）、`image_urls`（提示词用 `Image 1` 引用），且**单次多图 `num_images > 1` 共用同一条扩写 `actual_prompt`**（官方原生为逐张独立扩写）；<br>⚠️ **Schema 自相矛盾陷阱**：4 份 fal OpenAPI 的子组件 `ImageSize` 默认值写成了 `512×512 = 262,144 px`，小于自身声明的 `min_area: 655360`（单边有效范围 `468..7745`）！传自定义宽高对象时必须同时传齐合法的 `width` 与 `height` |
| **OpenRouter** | `minimax/minimax-h3-image`<br>`minimax/minimax-h3-image-highspeed` | **必须走 `POST https://openrouter.ai/api/v1/images`**（不支持 `/chat/completions`，且 `supports_streaming: false` 无流式）：<br>① 将官方 `area` 改名为 **`resolution`**（`"1K"` / `"2K"` / `"4K"`）；<br>② `aspect_ratio` 固化为 24 个枚举值（含 `"2.35:1"`、`"19.5:9"` 等小数比，由 OpenRouter 转换）；<br>⚠️ **元数据探测 Bug**：端点 JSON 把 `size` 类型错标为 `"boolean"` / `"unknown"`，且合并 T2I/Edit 后仍暴露了 `disable_prompt_enhanced`（带 `input_references` 参考图时切勿设为 `true`） |
| **Vercel AI Gateway** | `minimax/minimax-h3-image`<br>`minimax/minimax-h3-image-highspeed` | ⚠️ **官方目录 `/v1/models` 三处元数据错误**：① `pricing` 仅列了文本输入（`$2.30/M`）与图片输出（`$3.80/M` / `$7.60/M`），**漏标了参考图输入单价（`$1.50/M` / `$3.00/M`）与 4K 5 折规则**；② 误将闭源的 `minimax-h3-image-highspeed` 标上 `"open-weights"` 标签；③ 误给 `context_window: 0` 的 H3 图像模型批量挂上了 `"reasoning_options": [{"type": "budget_tokens"}]`（生图调用严禁透传 `budget_tokens`） |
| **Replicate** | `minimax/image-01` | **仅托管旧版 Legacy `image-01`**（未上架 H3 系列与 `image-01-live`）；参数被裁剪重命名为 `number_of_images`、单字符串 `subject_reference`（非数组），不暴露 `width`/`height` 与 `seed`，且示例默认开启 `prompt_optimizer: true` |

---

### 14.5.3 官方工具与主流开源网关（`LiteLLM` / `New-API`）源码级避坑指南

1. **官方 `mmx-cli`、`MiniMax-MCP` 与仓库 Skill 脚本的现存代码局限（截至 `2026-12-15`）**：
   - **`Highspeed` 被官方 CLI / MCP 漏出白名单**：`MiniMax-AI/cli`（`src/image/h3.ts`）与 `MiniMax-AI/MiniMax-MCP`（`const.py` / `server.py`）均硬编码 `model == "MiniMax-H3-Image"` 才路由至 `/v1/images/*`，传入 `MiniMax-H3-Image-Highspeed` 会被误导向旧版 `/v1/image_generation` 或报本地参数错误（直调 REST API 则完全正常）；
   - **`mmx-cli` 旧版 `image-01` 分支 Bug**：`--subject-ref` 传 HTTP URL 时误构造了不存在的 `image_url` 字段（应为 `image_file`），且 `--output json` 误读不存在的 `data.task_id` / `data.success_count`（应在顶层 `id` 与 `metadata.success_count`）；
   - **仓库 `skills/h3-image-prompt-writing/scripts/generate.py` 三处反默认行为**：① 默认设 `disable_prompt_enhanced: True` 且写死 `output_format: "png"`；② `image_ref()` 仅放行 `http(s)://` 与 `data:`，**传入合法的 `mm_file://{file_id}` 会被误判为本地文件不存在而崩溃**；③ 用该脚本向云端 `/v1/images/edits` 发已扩写长文会被强制二次扩写计费。
2. **LiteLLM / LiteLLM Proxy（`BerriAI/litellm`，PR `#50881` / `#53986` 已合入主干）**：
   - 模型名写 `minimax/MiniMax-H3-Image` 或 `minimax/MiniMax-H3-Image-Highspeed`，自动剥离 `api_base` 末尾 `/anthropic` 并按真实返回文本+图片 Token 核算账单；
   - ⚠️ **三处运行限制**：① **不支持 `stream: true`**（需配 `drop_params: true` 剥离，否则返 `400`）；② `image_edit` **仅支持 Multipart 文件上传**，拒绝 JSON `images[]`；③ **`/health` 健康检查会真实生图扣费**（默认跑 `4K`！务必在配置中显式指定 `health_check_params: {"area": "1K"}` 或改用静态探针；旧版 `minimax/image-01` 适配器 `#35737` 尚未合入）。
3. **NewAPI / OneAPI 聚合网关接入**：
   - 旧版主干 `relay/channel/minimax/image.go` 仅对接 Legacy `/v1/image_generation`（调用 `/v1/images/edits` 会报 `unsupported relay mode: 6`，见 Issue `#8300`）；接入 H3 需合入 PR `#8283` / `#8293` / `#8370`（或将 H3 独立配置为 OpenAI 兼容上游渠道 `https://api.minimax.cn` / `https://api.minimax.io`，并将网关上游超时调至 `>= 600s`、禁用失败自动重试）。

---

## 14.6 MiniMax 官方与开源生态参考链接

- **国际站（`platform.minimax.io`）核心开发文档与 OpenAPI 3.1 规范**：
  - [Image Generation Guide（H3 综合指南）](https://platform.minimax.io/docs/guides/image-generation) | [Full Docs Index (`llms.txt`)](https://platform.minimax.io/docs/llms.txt)
  - [H3 Text-to-Image API](https://platform.minimax.io/docs/api-reference/image-generation-h3-generations)（[OpenAPI JSON](https://platform.minimax.io/docs/api-reference/image/generation/api/h3-image-generations.json)）
  - [H3 Image Edit API](https://platform.minimax.io/docs/api-reference/image-generation-h3-edits)（[OpenAPI JSON](https://platform.minimax.io/docs/api-reference/image/generation/api/h3-image-edits.json)）
  - [H3-Image-Context-IR Prompt Enhancement API](https://platform.minimax.io/docs/api-reference/image-generation-h3-context-ir)（[OpenAPI JSON](https://platform.minimax.io/docs/api-reference/image/generation/api/h3-image-context-ir.json)）
  - [H3 Streaming Events（SSE 流式事件规范）](https://platform.minimax.io/docs/api-reference/image-generation-h3-streaming)
  - [File Upload API（`image_generation_input` / `mm_file://`）](https://platform.minimax.io/docs/api-reference/file-management-upload) | [Pricing Overview](https://platform.minimax.io/docs/pricing/overview) | [Rate Limits](https://platform.minimax.io/docs/guides/rate-limits) | [Error Codes](https://platform.minimax.io/docs/api-reference/errorcode) | [M Plan Usage Rules](https://platform.minimax.io/docs/m-plan/usage-rules)
  - [Legacy `image-01` Text-to-Image](https://platform.minimax.io/docs/api-reference/image-generation-t2i) | [Legacy `image-01` Image-to-Image](https://platform.minimax.io/docs/api-reference/image-generation-i2i)
- **中国站（`platform.minimax.cn` / `platform.minimaxi.com`）对应文档**：
  - [图片生成指南](https://platform.minimax.cn/docs/guides/image-generation) | [H3 文生图接口](https://platform.minimax.cn/docs/api-reference/image-generation-h3-generations) | [H3 图片编辑接口](https://platform.minimax.cn/docs/api-reference/image-generation-h3-edits) | [H3-Image-Context-IR 扩写接口](https://platform.minimax.cn/docs/api-reference/image-generation-h3-context-ir) | [流式事件说明](https://platform.minimax.cn/docs/api-reference/image-generation-h3-streaming) | [定价总览（人民币 & 4K 限时 5 折）](https://platform.minimax.cn/docs/pricing/overview)
- **开源权重、商业授权豁免与官方/社区周边仓库**：
  - [HuggingFace — `MiniMaxAI/MiniMax-H3-Image`（33.1B 6 步蒸馏权重）](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image) | [`MiniMaxAI/MiniMax-H3-Image-PE`（本地文生图扩写权重）](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image-PE) | [GitHub — `MiniMax-AI/MiniMax-H3-Image`](https://github.com/MiniMax-AI/MiniMax-H3-Image)
  - [MiniMax 开源权重免费商业授权豁免申请入口（`< $1M ARR`）](https://platform.minimax.io/console/license)
  - [官方 `MiniMax-AI/cli` (`mmx-cli`)](https://github.com/MiniMax-AI/cli) | [官方 `MiniMax-AI/MiniMax-MCP`](https://github.com/MiniMax-AI/MiniMax-MCP)
  - [SGLang H3-Image 部署手册](https://docs.sglang.io/cookbook/diffusion/MiniMax/MiniMax-H3-Image) | [vLLM-Omni H3-Image Recipe](https://recipes.vllm.ai/MiniMaxAI/MiniMax-H3-Image) | [LiteLLM H3-Image 适配 PR `#50881`](https://github.com/BerriAI/litellm/pull/50881)

---

> [← 返回总目录](./README.md) · 上一章：[13. Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md)
