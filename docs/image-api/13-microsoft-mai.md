> [← 返回总目录](./README.md) · 上一章：[12. Recraft 原生](./12-recraft.md) · 下一章：[14. MiniMax 原生](./14-minimax.md)

# 13. Microsoft Foundry / MAI-Image 原生

## 本章目录

- [13.1 厂商概览](#131-厂商概览)
- [13.2 模型总表与全谱系定价（含 2025–2026 全代际演进）](#132-模型总表与全谱系定价含-20252026-全代际演进)
- [13.3 原生接口端点与全量参数详表](#133-原生接口端点与全量参数详表)
- [13.4 响应格式、Token 用量结构与错误处理](#134-响应格式token-用量结构与错误处理)
- [13.5 三方分发平台、开源网关 SDK 适配与社区实测](#135-三方分发平台开源网关-sdk-适配与社区实测)
- [13.6 Microsoft MAI-Image 官方与生态参考链接](#136-microsoft-mai-image-官方与生态参考链接)

---

## 13.1 厂商概览

| 项目 | 官方规格与工程实测结论 |
| - | - |
| **Base URL（资源根域名）** | `https://<your-foundry-resource-name>.services.ai.azure.com`<br>⚠️ **Project URL 剥离避坑**：若环境变量中配置的是 Microsoft Foundry 项目端点（`https://<resource>.services.ai.azure.com/api/projects/<project-name>`）或 Azure OpenAI 兼容端点（`.../openai/v1/`），拼接 MAI 路由前**必须剥离全部路径仅保留 `https://<host>`**（否则请求 `/api/projects/.../mai/v1/...` 会直接返回 `404`）。<br>*注：Azure APIM 网关同时兼容裸路径（官方教程、`microsoft-ai-samples` 与 `@ai-sdk/azure` 默认不带查询串）与附加 `?api-version=preview`（`LiteLLM` 采用）* |
| **协议隔离与生态边界** | **独立的 `/mai/v1/images/*` 专用 REST 协议**，与以下三套微软接口**完全隔离、不可混用**：<br>① **非 Azure OpenAI 图像端点**：不可发往 `/openai/v1/images/*` 或 `/openai/deployments/<id>/images/*`（后者仅服务 `gpt-image-1.5`、`gpt-image-1`、`gpt-image-1-mini` 及已弃用的 `dall-e-3`）；标准 `openai` Python/JS SDK 与 .NET `Azure.AI.OpenAI` 的 `ImageClient` 均无法原生直连（`ImageClient` 硬编码 `size`/`response_format` 且固定请求 `/openai/...` 路径）；<br>② **不支持 Foundry Agent Service `ImageGenTool` 与 `/openai/v1/responses` 内置生图工具**：Agent `ImageGenTool` 通过 `x-ms-oai-image-generation-deployment` 头强绑定 Azure OpenAI `gpt-image-*`，而 `MAI-Image-*` 全系目录属性为 `Tool calling: No`，在 Agent 工作流中只能封装为自定义 HTTP Function / MCP Tool 调用 |
| **鉴权方式与 RBAC 角色陷阱** | 二选一（均须加在每次 HTTP 请求头中）：<br>1. **API Key**：`api-key: <FOUNDRY_API_KEY>`（当 Foundry 资源设置 `disableLocalAuth: true` 时被网关拒绝。⚠️ *官方 `configure-entra-id.md` 的 Bicep 示例存在反写 Bug `disableLocalAuth: allowKeys`，生产禁用本地密钥请显式硬编码 `disableLocalAuth: true`*）；<br>2. **Microsoft Entra ID（生产强烈推荐）**：`Authorization: Bearer <ENTRA_ACCESS_TOKEN>`，签发 Token 的 OAuth Scope **必须固定为 `https://cognitiveservices.azure.com/.default`**（不可使用 `https://ai.azure.com/.default`）。<br>⚠️ **高频 RBAC `401`/`403` 避坑**：<br>- 控制面创建模型部署需 **`Cognitive Services Contributor`**（或 `Owner` / `Contributor`）；<br>- 数据面推理调用 `/mai/v1/images/*` 必须分配 **`Cognitive Services User`**（角色 ID `a97b65f3-24c7-4388-baec-2e87135dc908`）或 **`Foundry User`**（原 `Azure AI User`，角色 ID `53ca6127-db72-4b80-b1b0-d745d6d5456d`，官方 `microsoft-ai-samples` 基础设施模板采用）；<br>- **严禁仅赋权 `Cognitive Services OpenAI User`**（其 `dataActions` 仅覆盖 `OpenAI/*`，调用 MAI 会报 `401 PermissionDenied` 或 `403 Forbidden`）；ARM 管理角色 **`Owner` 与 `Contributor` 不含 `dataActions`**，单独持有同样无法通过 Entra ID 调用生图！新绑定的 RBAC 角色约需 **2–5 分钟** 传播生效 |
| **调用架构与实测延迟** | **纯同步阻塞 HTTP 架构**：共 **2 个端点**（文生图 `POST /mai/v1/images/generations` 与编辑/多参考图融合 `POST /mai/v1/images/edits`），无异步 Job ID、无轮询端点、无 SSE 流式 `partial_images`、无 Webhook。<br>**官方工作坊与社区实测中位耗时**：<br>- 标准旗舰 `MAI-Image-2.6` / `MAI-Image-2.7`：**`28s–38s` / 张**（开启 `web_grounding: true` 联网搜索增强时约 **`45.1s`**）；<br>- 极速模型 `MAI-Image-2.6-Flash` / `MAI-Image-2.7-Flash`：**`11.6s–14.6s` / 张**。<br>工程上**必须将 HTTP 客户端超时显式调大至 `≥ 180s`（官方示例统一设为 `180s–300s`）**，且必须由服务端代理调用（前端浏览器直连会触发 CORS 拦截并暴露凭证；服务端发起请求时应配置 `allow_redirects=False` / `redirect: "error"` 防止 `api-key` 或 Bearer Token 随 `3xx` 重定向跨域泄露） |
| **请求与输出图像约束** | - **文生图（`generations`）**：仅支持 `application/json`；<br>- **图像编辑/多图参考（`edits`）**：**仅支持 `multipart/form-data`**，通过重复同名表单字段 `image` 传入 **`1–5` 张** 参考图（仅限 **`PNG` 或 `JPEG`**，不支持 `WebP` / `GIF` / `SVG`，不支持 JSON `images[]` 或 URL 直传）；<br>- **单次生成张数**：原生两个端点单次调用**固定仅输出 1 张无损 `PNG` 的 Base64 字符串**（`data[0].b64_json`），无托管图片 URL 返回、不支持请求 JPEG/WebP 输出；需要多张变体时必须在客户端并发扇出多次请求；<br>- **分辨率规则**：单边 `width` / `height` 最小 **`768 px`**，需为 **`16` 的整数倍**（非 16 倍数会被服务端自动向下取整至最近 16 倍数），`width × height` 不得超过各代模型的总像素上限（`2.7*` 为 **`4,194,304 px`** 即等效 `2048×2048`；`2.6*` 为 **`2,359,296 px`** 即等效 `1536×1536`） |
| **Token 计费公式与 2K 成本倍增** | 按 **Text Input + Image Input + Image Output** 三类 Token 加上可选 **Web Grounding 调用次数** 复合计费：<br>- **输出图像 Token 精确公式**：**`num_output_tokens = floor((width × height) / 1024)`**（即每 `1,024` 个像素 = 1 个 `32×32` 视觉 Patch = `1 Output Token`）：<br>  · `1024×1024`（`1,048,576 px`）= **`1,024` Output Tokens**（`1.0×` 基准价，官方博客宣发的“单张价格”均按此折算）；<br>  · `1536×1536`（`2,359,296 px`）= **`2,304` Output Tokens**（**`2.25×`** 基准价）；<br>  · `2048×2048`（`4,194,304 px`）= **`4,096` Output Tokens**（**`4.0×`** 基准价！`MAI-Image-2.7` 在 2K 满血分辨率下单张实付约 **`$0.1394`**，而非博客标题的 `$0.035`）；<br>- **输入参考图 Token**：每张 1K 参考图约折算 **`1,024–1,100` Image Input Tokens**；<br>- **联网增强附加费（`web_grounding: true`）**：触发 `Web Grounding Calls` 独立计费项，全球商用区 **`$14.00 / 1,000 次`（即每次附加 `$0.014`）** |
| **速率限制（RPM）与双部署扩容技巧** | Global Standard 部署按企业消费层级（Tier 0–Tier 6）限制每分钟请求数（`quotas-limits.md` 公布 `MAI-Image-2.6` / `2.6-Flash` 为：Tier 0 `0`、Tier 1 **`6 RPM`**、Tier 2 **`12 RPM`**、Tier 3 **`18 RPM`**、Tier 4 **`24 RPM`**、Tier 5 **`30 RPM`**、Tier 6 **`36 RPM`**；免费试用订阅 `Tier 0` 默认无配额，`2.7*` 尚未补入文档表但沿用同一层级体系）。<br>💡 **独立配额桶扩容技巧**：同一模型在跨区域间共享订阅级配额上限，但**不同模型 ID（如同时部署 `MAI-Image-2.7` 与 `MAI-Image-2.7-Flash`）拥有相互独立的 RPM 配额桶**，生产高并发网关可按任务复杂度分流至双部署使总吞吐翻倍 |
| **可用区域与部署类型** | 官方 `region-availability.md` 列出 **Global Standard** 开放 **7 个区域**：美国 `eastus`、`westcentralus`、`westus`（⚠️ 注意 **`westus3` 无任何 MAI 图像模型**，仅部署了 `MAI-DS-R1`）、欧洲 `swedencentral`、`westeurope`、亚太与中东 `southindia`、`uaenorth`。Azure Retail Prices 底层计费表另已铺设 **US / EU Data Zone Standard**（`+10%` / `+20%` 溢价）及 **Provisioned Managed（PTU）** 预留吞吐计费项（注：Azure Government 虽有账单条目，但官方明确声明 **US Gov 不支持 Global Standard 部署**） |
| **数据隐私、滥用监控与溯源水印** | - **零基础模型训练**：Microsoft Direct Models 承诺绝不使用客户输入 Prompt、上传参考图及生成结果训练任何基础模型；<br>- ⚠️ **`2026-11-01` 隐私分水岭（`MAI-Image-2.7*` 关键合规预警）**：根据官方 `data-privacy.md`，`2026-11-01` 前发布的模型（`MAI-Image-2.6` / `2.6-Flash`）继续保留既有 **Modified Abuse Monitoring**（滥用监控豁免，`ContentLogging: "false"` 即零内容落盘）；而 **`2026-11-01` 及之后发布的模型（含 `MAI-Image-2.7` 与 `MAI-Image-2.7-Flash`，版本号 `2026-11-02`）将在微软提前 ≥30 天通知的生效日起不再提供 Modified Abuse Monitoring**！严苛零留存（ZDR）企业工作负载需密切跟踪生效通知或优先通过签署 ZDR 协议的网关策略管控；<br>- **C2PA 内容凭证与隐形水印**：输出 PNG 内嵌微软签名 **C2PA Provenance Manifest** 与像素级隐形数字水印，可在 `https://ai.azure.com/nextgen/validate` 验真（注：`provenance-disclosure.md` 文档名单暂滞后至 `2e`/`2.5*`，未及时补入 `2.6*`/`2.7*`） |

---

## 13.2 模型总表与全谱系定价（含 2025–2026 全代际演进）

> **生命周期文档冲突裁定（截至 `2026-12-15`）**：
> Microsoft Learn 的使用指南（`use-foundry-models-mai-image.md`）与模型目录页（`models-sold-directly-by-azure.md`）存在明显更新滞后——仍将 `MAI-Image-2.6*` 标为 `(Preview)`，且仍将 `MAI-Image-2.5*` 列为可用模型（同时漏列了 `2.5-Pro`）。经交叉核验权威退役日程表 `model-retirement-schedule.md`、`retired-models.md`、各代官方 PDF Model Card 及微软官方 `AI-For-Beginners` 仓库 `2026-12-11` 实测提交：
> 1. **`MAI-Image-2.7` / `2.7-Flash`（版本 `2026-11-02`）**：当前主力 **Public Preview** 旗舰（2K 分辨率 + 原生透明背景直出）；
> 2. **`MAI-Image-2.6` / `2.6-Flash`（版本 `2026-07-31`）**：已于 **`2026-10-27` 正式 GA**，官方排期退役日为 **`2027-05-01`**（当前唯一处于正式 GA 支持窗口内的版本）；
> 3. **`MAI-Image-2.5` / `2.5-Flash` / `2.5-Pro`**：已于 **`2026-11-24` 全线退役下线**，新项目严禁接入；
> 4. **`MAI-Image-2e` / `MAI-Image-2`**：已分别于 **`2026-08-28`** 与 **`2026-08-15`** 退役下线。

### 13.2.1 MAI-Image 全家族模型规格与演进总表

| 模型 ID（即推荐部署名） | Foundry 版本号 | 发布 / GA 时间 | 当前生命周期状态 | 架构与参数规模 | Prompt 上下文上限 | 最小边长 / 最大总像素 | 支持端点与核心代际特性 |
| - | - | - | - | - | - | - | - |
| `MAI-Image-2.7` | `2026-11-02` | `2026-10-23` 编辑预览<br>`2026-11-17` Ignite 全量 | **Public Preview** *(当前旗舰)* | **20B**（`2×10¹⁰` 非嵌入参数）Flow-Matching 扩散 + 前置提示词增强模型 | **32,000 tokens** | `768 px` / **`4,194,304 px`**<br>*(等效 `2048×2048`)* | `generations` + `edits`（1–5 图）、**原生透明背景 `background`**（双端点均支持）、`auto_aspect_ratio`、`web_grounding` |
| `MAI-Image-2.7-Flash` | `2026-11-02` | `2026-11-17` Ignite 发布 | **Public Preview** *(高性价比主力)* | **20B** Flow-Matching 扩散蒸馏加速 + 前置提示词增强模型 | **32,000 tokens** | `768 px` / **`4,194,304 px`**<br>*(等效 `2048×2048`)* | 与 `2.7` 能力完全对齐（含 2K 与透明背景），驱动 MAI Labs `Canvas` 实时画布；盲测综合良品率反超非 Flash 版 |
| `MAI-Image-2.6` | `2026-07-31` | `2026-08-13` 发布<br>`2026-10-27` **GA** | **GA（正式版）**<br>计划 `2027-05-01` 退役 | **20B** Flow-Matching 扩散 + 提示词增强模型 | **32,000 tokens** | `768 px` / **`2,359,296 px`**<br>*(等效 `1536×1536`)* | `generations` + `edits`（1–5 图）、`auto_aspect_ratio`、`web_grounding`；**不支持 `background`**；保留 Modified Abuse Monitoring |
| `MAI-Image-2.6-Flash` | `2026-07-31` | `2026-08-13` 发布<br>`2026-10-27` **GA** | **GA（正式版）**<br>计划 `2027-05-01` 退役 | **20B** Flow-Matching 扩散加速版 | **32,000 tokens** | `768 px` / **`2,359,296 px`**<br>*(等效 `1536×1536`)* | 与 `2.6` 能力一致（1.5K 上限，无 `background`），延迟约 `12–15s` |
| `MAI-Image-2.5-Pro` | `2026-06-19` | `2026-07-23` 发布 | **已退役**（`2026-11-24`） | Flow-Matching 扩散高精版 | 32,000 tokens | `768 px` / `1,048,576 px`<br>*(等效 `1024×1024`)* | `generations` + `edits`（1–5 图）；最高昂的初代 1K 精细版（输出 `$106/1M`），已由 `2.6` / `2.7` 替代 |
| `MAI-Image-2.5` | `2026-06-02` | `2026-06-15` 发布 | **已退役**（`2026-11-24`） | Flow-Matching 扩散 | 32,000 tokens | `768 px` / `1,048,576 px` | 首次引入 `/mai/v1/images/edits` 多图编辑（1–5 图）与角色一致性保持 |
| `MAI-Image-2.5-Flash` | `2026-06-02` | `2026-06-15` 发布 | **已退役**（`2026-11-24`） | Flow-Matching 扩散加速版 | 32,000 tokens | `768 px` / `1,048,576 px` | 初代低延迟多图编辑模型 |
| `MAI-Image-2e` | `2026-04-09` | `2026-04-14` 发布 | **已退役**（`2026-08-28`） | 效率优化扩散架构 | 32,000 tokens | `768 px` / `1,048,576 px` | **仅支持 `generations` 文生图**，不支持 `edits` |
| `MAI-Image-2` | `2026-04-02` | `2026-03-19` 发布<br>`2026-04-02` 上架 Foundry | **已退役**（`2026-08-15`） | 初代 Foundry 商用扩散模型 | 32,000 tokens | `768 px` / `1,048,576 px` | **仅支持 `generations` 文生图**，不支持 `edits` |
| `MAI-Image-1` | *(未上架 Foundry)* | `2025-10-13` LMArena<br>`2025-11-04` Bing/Copilot | **仅消费端产品内部使用** | 初代自研图像扩散模型 | — | 固定 `1024×1024` | 仅服务 Bing Image Creator 与 Copilot 消费端，从未开放 Foundry 企业 API 部署 |

### 13.2.2 Azure Retail Prices 全量官方 Token 费率表（`USD / 1M Tokens`）

以下价格直接提取自 Azure 官方零售价格接口 `prices.azure.com/api/retail/prices?$filter=productName eq 'MAI Models'`（生效周期 `2026-04` 至 `2026-12`）：

| 模型 | 部署范围（Scope） | 文本输入（Text Input） | 参考图输入（Image Input） | 图像输出（Image Output） | 区域溢价规律与上游价格表勘误 |
| - | - | - | - | - | - |
| **`MAI-Image-2.7`** | **Global**（全球标准）<br>**US Data Zone**（美国数据区）<br>**EU Data Zone**（欧盟数据区） | **`$5.00`**<br>`$5.50`<br>`$6.00` | **`$8.00`**<br>`$8.80`<br>`$9.60` | **`$34.00`**<br>`$37.40`<br>`$40.80` | 标准 `Global` 基准；`US DZ` 统一 **`+10%`**；`EU DZ` 统一 **`+20%`**。相比 `2.6` 输出单价下调 `10.5%` |
| **`MAI-Image-2.7-Flash`** | **Global**（全球标准）<br>**US Data Zone**（美国数据区）<br>**EU Data Zone**（欧盟数据区） | **`$1.75`**<br>`$1.925`<br>`$2.10` | **`$2.50`**<br>`$2.75`<br>`$3.00` | **`$10.00`**<br>`$11.00`<br>`$12.00` | 输出单价较 `2.6-Flash`（`$19.00`）大幅暴降 **`47.4%`**！<br>*注：Azure 价格表 `MAI-Image-2.7-Flash Image Output Data Zone` 目前漏录了 `centralus`（仅 8 个美国区，输入项为 9 个区）* |
| **`MAI-Image-2.6`** | **Global**（全球标准）<br>**US Data Zone**（美国数据区）<br>**EU Data Zone**（欧盟数据区） | **`$5.00`**<br>`$5.50`<br>`$6.00` | **`$8.00`**<br>`$8.80`<br>`$9.60` | **`$38.00`**<br>`$41.80`<br>`$45.60` | 另有 `US Gov` Global 账单记录（`$6.25 / $10.00 / $47.50`，`+25%`），但 US Gov 实际未开放 Global Standard 部署 |
| **`MAI-Image-2.6-Flash`** | **Global**（全球标准）<br>**US Data Zone**（美国数据区）<br>**EU Data Zone**（欧盟数据区） | **`$1.75`**<br>`$1.925`<br>`$2.10` | **`$2.50`**<br>`$2.75`<br>`$3.00` | **`$19.00`**<br>`$20.90`<br>`$22.80` | ⚠️ *价格 API 过滤避坑：`2.6-Flash` 文本输入 SKU 在 Azure 底层被简写命名为 `Img 2.6 Flash Text In Glbl` / `DZ`（不含 `Image` 完整单词），按 `contains(skuName,'Image')` 过滤会漏掉文本输入价格* |
| `MAI-Image-2.5-Pro` *(已退役)* | Global / US DZ / EU DZ | `$5.00` / `$5.50` / `$6.00` | `$8.00` / `$8.80` / `$9.60` | `$106.00` / `$116.60` / `$127.20` | 历史 1K 单张约 `$0.109` |
| `MAI-Image-2.5` *(已退役)* | Global / US DZ / EU DZ | `$5.00` / `$5.50` / `$6.00` | `$8.00` / `$8.80` / `$9.60` | `$47.00` / `$51.70` / `$56.40` | *上游录入 Bug：`northcentralus` 参考图输入被误录为 US Gov 价 `$10.00`，而 `usgovarizona` 被反录为商用价 `$8.00`* |
| `MAI-Image-2.5-Flash` *(已退役)* | Global / US DZ / EU DZ | `$1.75` / `$1.925` / `$2.10` | `$1.75` / `$1.925` / `$2.10` | `$19.50` / `$21.45` / `$23.40` | 历史 1K 单张约 `$0.020` |
| `MAI-Image-2e` *(已退役)* | 仅 Global | `$5.00` | — *(无编辑端点)* | `$19.50` | 无 Data Zone 计费项 |
| `MAI-Image-2` *(已退役)* | Global / US DZ / EU DZ | `$5.00` / `$5.50` / `$6.00` | — *(无编辑端点)* | `$33.00` / `$36.30` / `$39.60` | 初代文生图定价 |

**附加功能与预留吞吐（PTU）官方计费项（`productName: "MAI Models"`）**：

- **`Web Grounding Calls`（开启 `web_grounding: true` 时叠加）**：全球商用区统一 **`$14.00 / 1K Calls`（`$0.014 / 次`）**；US Gov 区 `$17.50 / 1K Calls`。
- **`Provisioned Managed`（PTU 预留吞吐，按 `1 Hour` 计费）**：Global **`$1.00 / PTU / 小时`**；US Data Zone **`$1.10 / PTU / 小时`**；EU Data Zone **`$1.20 / PTU / 小时`**；单区域 Regional 视区域资源水位为 **`$2.00–$2.72 / PTU / 小时`**。

### 13.2.3 常见分辨率单张生成实付成本速查（Global Standard）

> 按典型 **100 Text Input Tokens** 提示词计算（单图编辑额外计入 **1 张 1K 参考图 ≈ `1,024` Image Input Tokens**；若开启 `web_grounding: true`，每张需再加 **`+$0.0140`**）：

| 模型 | 1K 文生图<br>`1024×1024`（`1,024` Out） | 1K 单图编辑<br>+1 张参考图 | 1.5K 文生图<br>`1536×1536`（`2,304` Out） | 2K 16:9 文生图<br>`2720×1520`（`4,037` Out） | 2K 满血文生图<br>`2048×2048`（`4,096` Out） | 2K 单图编辑<br>`2048×2048` + 1 参考图 |
| - | - | - | - | - | - | - |
| **`MAI-Image-2.7`** | **`$0.0353`** *(裸输出 `$0.0348`)* | **`$0.0435`** | **`$0.0788`** | **`$0.1378`** | **`$0.1398`** | **`$0.1480`** |
| **`MAI-Image-2.7-Flash`** | **`$0.0104`** *(裸输出 `$0.0102`)* | **`$0.0130`** | **`$0.0232`** | **`$0.0405`** | **`$0.0411`** | **`$0.0437`** |
| **`MAI-Image-2.6`** | **`$0.0394`** *(裸输出 `$0.0389`)* | **`$0.0476`** | **`$0.0881`** | *不支持（超像素上限）* | *不支持（超像素上限）* | *不支持（超像素上限）* |
| **`MAI-Image-2.6-Flash`** | **`$0.0196`** *(裸输出 `$0.0195`)* | **`$0.0222`** | **`$0.0440`** | *不支持（超像素上限）* | *不支持（超像素上限）* | *不支持（超像素上限）* |

---

## 13.3 原生接口端点与全量参数详表

### 13.3.1 端点总览与严禁透传的 OpenAI 不兼容参数

| 操作场景 | HTTP 方法与路径 | `Content-Type` | 支持模型 | 核心边界 |
| - | - | - | - | - |
| **文生图（Text-to-Image）** | `POST /mai/v1/images/generations` | `application/json` | 在役全系（`2.7`、`2.7-Flash`、`2.6`、`2.6-Flash`） | 单次固定返回 1 张 Base64 PNG；传 `n` 会被**静默忽略** |
| **图像编辑 / 多图融合（Image Edits）** | `POST /mai/v1/images/edits` | `multipart/form-data` | 在役全系（`2.7`、`2.7-Flash`、`2.6`、`2.6-Flash`；早期 `2`/`2e` 不支持） | 必传 `1–5` 个同名 `image` 文件（仅 PNG/JPEG）；**传 `n`（哪怕 `n=1`）会直接触发 `HTTP 400`** |

> ⚠️ **统一网关适配黑名单（切勿把 OpenAI `gpt-image-*` / `dall-e-3` 参数原样透传给 `/mai/v1/images/*`！）**
> 原生 MAI 接口**不支持**以下任何参数，透传会导致参数校验 `400 Bad Request` 或语义失效：
> - 尺寸与批量：`size`（如 `"1024x1024"`，必须拆为整数 `width` + `height`）、`n`（`edits` 传 `n=1` 必报 `400`！）；
> - 输出封装：`response_format`（固定返回 `b64_json`，无 `url` 模式）、`output_format`（固定 `PNG`）、`output_compression`；
> - 风格与质量：`quality`（`hd` / `high` / `medium` / `low`）、`style`（`vivid` / `natural`）、`moderation`、`seed`、`user`；
> - 局部蒙版与流式：`mask`（无局部蒙版字段，靠自然语言指令指定修改部位，无 `markup` 涂鸦图层参数）、`stream`、`partial_images`；
> - 背景枚举差异：`background` **仅接受 `"transparent"` 与 `"opaque"`**，**严禁传 OpenAI 的 `"auto"`**（`@ai-sdk/azure` 已专门拦截丢弃 `"auto"`）。

---

### 13.3.2 文生图：`POST /mai/v1/images/generations`

- **完整 URL**：`https://<your-foundry-resource-name>.services.ai.azure.com/mai/v1/images/generations`
- **请求头**：`Content-Type: application/json` + `api-key: <KEY>`（或 `Authorization: Bearer <ENTRA_TOKEN>`）

#### 请求 Body 参数表（`application/json`）

| 参数名 | 类型 | 必填 | 默认值 | 取值约束与工程细节说明 |
| - | - | - | - | - |
| `model` | `string` | **是** | — | Foundry 资源中创建的**部署名称（Deployment Name）**（工程最佳实践是将部署名设得与模型 ID 完全一致，如 `"MAI-Image-2.7"`、`"MAI-Image-2.7-Flash"`、`"MAI-Image-2.6"`、`"MAI-Image-2.6-Flash"`） |
| `prompt` | `string` | **是** | — | 自然语言画面描述。全系上下文窗口高达 **`32,000 tokens`**（三方网关如 fal.ai 前端限制为 `20,000` 字符）。支持多行精细排版指令、多语种文本渲染描述及复杂空间构图，内置前置提示词增强模型 |
| `width` | `integer` | 否 | `1024` | 输出图像宽度（像素）。约束：**`width >= 768`**，且 **`width × height <= 模型总像素上限`**；推荐传 **`16` 的整数倍**（非 16 倍数会被服务端向下取整至 16 的倍数）。通常与 `height` 成对传入 |
| `height` | `integer` | 否 | `1024` | 输出图像高度（像素）。约束：**`height >= 768`**，且 **`width × height <= 模型总像素上限`**，规则同 `width` |
| `background` | `string` | 否 | `"opaque"` | **仅 `MAI-Image-2.7` 与 `MAI-Image-2.7-Flash` 支持**（`2.6*` 传入会报 `400`）。枚举值：<br>- `"opaque"`：标准不透明 RGB 背景；<br>- `"transparent"`：**原生 Alpha 透明通道直出**（非生成后再做抠图后处理，毛发、半透明玻璃与贴纸边缘干净自然，输出带 RGBA 通道的 PNG）。**不支持 `"auto"`** |
| `auto_aspect_ratio` | `boolean` | 否 | `false` | 设为 `true` 时由模型根据 `prompt` 语义自动推断画幅比例，并**覆盖/忽略调用方传入的 `width` 与 `height`**。<br>⚠️ **官方实测踩坑预警**：在 `microsoft-ai-samples` 工作坊（`99-learner-guide.ipynb`）实测中，对全景横幅、竖版瀑布与方形商品三类提示词开启 `auto_aspect_ratio: true` 时，`MAI-Image-2.6` **全部返回了正方形上限 `1536×1536`**（消耗 `2,304` 输出 Token，即 `2.25×` 成本）！只要业务对横竖画幅或单张预算有明确预期，**强烈建议保持 `false` 并显式传入 `width` 与 `height`** |
| `web_grounding` | `boolean` | 否 | `false` | 设为 `true` 时在生图前联网检索实时网页知识（适合新发布地标、特定公众事件概念、专业科学图示或时效性视觉元素）。<br>⚠️ **成本与延迟代价**：每次调用额外计收 **`$0.014`（`$14 / 1K Calls`）**，且端到端总耗时增至约 **`40s–45s`** |

#### 各画幅比例 16 倍数合规像素预设速查表

> 所有预设均满足 **`单边 >= 768`**、**`16 的整数倍`** 且 **`总像素 <= 模型上限`**，可直接写入网关 `aspect_ratio` 映射表：

| 目标画幅 | 1K 标准档（`~1 MP`，全系兼容） | 1.5K 增强档（`<= 2,359,296 px`，`2.6*` / `2.7*` 兼容） | 2K 满血档（`<= 4,194,304 px`，**仅 `2.7` / `2.7-Flash`**） |
| - | - | - | - |
| **`1:1`（正方形）** | `1024 × 1024`（`1,024` Out Tokens） | `1536 × 1536`（`2,304` Out Tokens） | `2048 × 2048`（`4,096` Out Tokens） |
| **`16:9`（宽屏横版）** | `1344 × 768`（`1,008` Out Tokens） | `2048 × 1152`（`2,304` Out Tokens） | `2720 × 1520`（`4,037` Out Tokens） |
| **`9:16`（竖屏海报）** | `768 × 1344`（`1,008` Out Tokens） | `1152 × 2048`（`2,304` Out Tokens） | `1520 × 2720`（`4,037` Out Tokens） |
| **`4:3`（经典横版）** | `1152 × 864`（`972` Out Tokens） | `1760 × 1328`（`2,282` Out Tokens） | `2368 × 1776`（`4,106` Out Tokens → ⚠️ *超上限！请用 **`2352 × 1760`** = `4,042` Tokens*） |
| **`3:4`（经典竖版）** | `864 × 1152`（`972` Out Tokens） | `1328 × 1760`（`2,282` Out Tokens） | `1760 × 2352`（`4,042` Out Tokens） |
| **`3:2`（摄影横版）** | `1248 × 832`（`1,014` Out Tokens） | `1872 × 1248`（`2,281` Out Tokens） | `2496 × 1664`（`4,056` Out Tokens） |
| **`2:3`（摄影竖版）** | `832 × 1248`（`1,014` Out Tokens） | `1248 × 1872`（`2,281` Out Tokens） | `1664 × 2496`（`4,056` Out Tokens） |
| **`21:9`（超宽电影感）** | *(受限于最短边 `768`：`1792 × 768` = `1,344` Tokens，需 `2.6+`)* | `2304 × 1024`（`2,304` Out Tokens，约 `2.25:1`） | `3200 × 1312`（`4,100` Out Tokens → ⚠️ *超 `4,194,304`！请用 **`3168 × 1312`** = `4,059` Tokens*） |

*(注：上表特意标出了 `2368×1776 = 4,205,568 > 4,194,304` 与 `3200×1312 = 4,198,400 > 4,194,304` 两个极易算超 `0.2%` 触发 `400` 的临界陷阱，生产请直接采用表中校准后的 `2352×1760` 与 `3168×1312`！)*

#### 文生图生产级调用示例（Python · Entra ID 鉴权 + 2K 透明贴纸直出）

```python
import base64
from pathlib import Path
from urllib.parse import urlparse
import requests
from azure.identity import DefaultAzureCredential

def normalize_foundry_root(raw_endpoint: str) -> str:
    """安全剥离 /api/projects/... 或 /openai/v1 等后缀，仅保留 https://<host>"""
    parsed = urlparse(raw_endpoint.strip())
    return f"{parsed.scheme}://{parsed.netloc}"

FOUNDRY_ROOT = normalize_foundry_root("https://my-foundry-res.services.ai.azure.com")
credential = DefaultAzureCredential()
token = credential.get_token("https://cognitiveservices.azure.com/.default").token

resp = requests.post(
    f"{FOUNDRY_ROOT}/mai/v1/images/generations",
    headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    },
    json={
        "model": "MAI-Image-2.7-Flash",
        "prompt": "Die-cut holographic vinyl sticker of a cybernetic calico cat wearing tiny aviator goggles, crisp white kiss-cut border, studio lighting",
        "width": 2048,
        "height": 2048,
        "background": "transparent",
    },
    timeout=240,
    allow_redirects=False,  # 防止 Bearer Token / api-key 随异常 3xx 重定向泄露
)
resp.raise_for_status()

result = resp.json()
print("实际输出尺寸:", result.get("size"), "Token 用量:", result.get("usage"))
Path("cat_sticker_2k.png").write_bytes(base64.b64decode(result["data"][0]["b64_json"]))
```

---

### 13.3.3 图像编辑与多参考图融合：`POST /mai/v1/images/edits`

- **完整 URL**：`https://<your-foundry-resource-name>.services.ai.azure.com/mai/v1/images/edits`
- **请求编码**：**必须且只能是 `multipart/form-data`**（严禁传 `application/json`）

#### 请求 Form-Data 字段详表（`multipart/form-data`）

| 字段名 | 表单类型 | 必填 | 默认值 | 取值约束与工程避坑说明 |
| - | - | - | - | - |
| `model` | Text Field | **是** | — | Foundry 部署名称（如 `"MAI-Image-2.7"`、`"MAI-Image-2.7-Flash"`、`"MAI-Image-2.6"`、`"MAI-Image-2.6-Flash"`） |
| `prompt` | Text Field | **是** | — | 编辑或融合指令（最高 `32,000 tokens`）。上传多张图时可在自然语言中按上传顺序引用（如 `"Place the dog from the first image onto the sofa from the second image, matching the warm afternoon lighting of the third image"`） |
| `image` | File Part *(可重复)* | **是** | — | **`1–5` 张输入参考图**。传入多张图时**必须重复使用同一个字段名 `image`**（切勿命名为 `image[]`、`images` 或 `image_1`）。<br>- **允许格式**：仅 **`image/png`** 与 **`image/jpeg`**（传 `WebP` 等需在客户端预转为 PNG）；<br>- **参考顺序**：服务端严格按 Multipart 流中的出现顺序对应第 1～第 5 张参考图 |
| `width` | Text Field *(整数字符串)* | 否 | 自适应 `~1 MP` | 目标输出宽度字符串（如 `"1536"` 或 `"2048"`，由 `@ai-sdk/azure` 源码验证支持）。<br>⚠️ **省略时的自动缩放行为**：不同于常见修图 API“保持原图像素尺寸不变”，省略 `width`/`height` 时 MAI 会按约 **1 MP 量级**自动挑选长宽（官方实测：传入 `768×768` 输出 `1024×1024`；传入 `1536×1024` 在 `2.6` 上输出 `1248×832`）。若后续需做像素级对齐叠加，请显式传 `width`/`height` 或始终解析返回 JSON 的 `size` / PNG 文件头 |
| `height` | Text Field *(整数字符串)* | 否 | 自适应 `~1 MP` | 目标输出高度字符串，需与 `width` 成对使用且满足 `>= 768`、16 倍数及模型总像素上限 |
| `background` | Text Field | 否 | `"opaque"` | **仅 `MAI-Image-2.7` 与 `MAI-Image-2.7-Flash` 支持**（`@ai-sdk/azure` PR `#25168` 已验证 `edits` 端点同样支持 `"transparent"` 与 `"opaque"`），可用于把已有实拍商品图一键重构为透明背景素材 |
| `auto_aspect_ratio` | Text Field | 否 | `"false"` | Multipart 表单布尔值请序列化为小写字符串 **`"true"`** 或 **`"false"`** |
| `web_grounding` | Text Field | 否 | `"false"` | 小写字符串 **`"true"`** 或 **`"false"`**（开启后附加 `$0.014 / 次`） |

#### 三个必踩的生产级 `edits` 高危陷阱

1. **官方教程 Entra ID `Content-Type` 覆盖 Bug（直接导致请求报错）**：
   Microsoft Learn 官方文档 `use-foundry-models-mai-image.md` 在 Entra ID 章节先定义了 `headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}`，随后在 `edits` 示例中教开发者原样传入 `requests.post(url, headers=headers, data=payload, files=files)`。在 Python `requests` / `httpx` / Node `fetch` 中，手动指定 `Content-Type` 会覆盖掉 HTTP 库自动生成的 `multipart/form-data; boundary=...` 分隔符，导致服务端解析表单直接失败！**调用 `edits` 时请求头只准放 `api-key` 或 `Authorization`，绝不可手动设置 `Content-Type`**。
2. **`n=1` 不对称 `400` 拒绝陷阱（`LiteLLM #55896` / `PR #56148` 血泪教训）**：
   OpenAI 标准 SDK 与早期 `LiteLLM` 在调用 `image_edit` 时即使只生 1 张图也会默认附带表单字段 `n="1"`。`/mai/v1/images/generations` 会宽容忽略 `n`，但 **`/mai/v1/images/edits` 只要在 Multipart 表单中见到 `n` 字段（哪怕值是 `1`），立即返回 `HTTP 400 Bad Request`！** 网关转换层在构造 `edits` 请求时必须彻底删除 `n`。
3. **文件句柄泄漏与 `ExitStack` 管理**：
   上传 2–5 张本地参考图时，若在列表推导式中裸写 `open(p, "rb")`，一旦网络超时抛异常会留下未关闭的文件描述符；生产代码应统一使用 `contextlib.ExitStack` 或直接传入内存字节元组 `(filename, bytes_data, mime_type)`。

#### 多参考图融合生产级示例（Python `ExitStack` + cURL）

```python
import base64
from contextlib import ExitStack
import mimetypes
from pathlib import Path
import requests
from azure.identity import DefaultAzureCredential

FOUNDRY_ROOT = "https://my-foundry-res.services.ai.azure.com"
token = DefaultAzureCredential().get_token("https://cognitiveservices.azure.com/.default").token

# 注意：headers 中严禁包含 Content-Type！由 requests 自动注入 multipart boundary
headers = {"Authorization": f"Bearer {token}"}

# 严禁在 data 中传 "n": "1"！布尔值统一转为小写字符串 "true" / "false"
form_data = {
    "model": "MAI-Image-2.7",
    "prompt": "Combine the espresso machine from image 1 onto the marble counter of image 2, transparent background behind the counter",
    "width": "1536",
    "height": "1536",
    "background": "transparent",
}

ref_paths = [Path("machine.png"), Path("marble_counter.jpg")]

with ExitStack() as stack:
    files = []
    for p in ref_paths:
        mime = mimetypes.guess_type(p.name)[0] or "image/png"
        if mime not in ("image/png", "image/jpeg"):
            raise ValueError(f"MAI edits 仅接受 PNG 或 JPEG，当前文件 {p.name} 为 {mime}")
        files.append(("image", (p.name, stack.enter_context(open(p, "rb")), mime)))

    resp = requests.post(
        f"{FOUNDRY_ROOT}/mai/v1/images/edits",
        headers=headers,
        data=form_data,
        files=files,
        timeout=240,
        allow_redirects=False,
    )

resp.raise_for_status()
body = resp.json()
Path("edited_output.png").write_bytes(base64.b64decode(body["data"][0]["b64_json"]))
```

**等效 `curl` 命令（API Key 鉴权，双图输入）**：

```bash
curl -sS --max-time 240 -X POST \
  "https://<your-resource>.services.ai.azure.com/mai/v1/images/edits" \
  -H "api-key: $FOUNDRY_API_KEY" \
  -F "model=MAI-Image-2.7" \
  -F "prompt=Transfer the lighting and color palette of the second image onto the portrait in the first image" \
  -F "image=@portrait.png;type=image/png" \
  -F "image=@lighting_ref.jpg;type=image/jpeg" \
  -F "background=opaque" \
  | jq -r '.data[0].b64_json' | base64 -d > result.png
```

---

### 13.3.4 在役与历史代际参数能力对照矩阵

| 特性 / 参数 | `MAI-Image-2.7` / `2.7-Flash` | `MAI-Image-2.6` / `2.6-Flash` | `MAI-Image-2.5*` *(已退役)* | `MAI-Image-2` / `2e` *(已退役)* |
| - | - | - | - | - |
| `POST /mai/v1/images/generations` | 支持 | 支持 | 支持 *(已下线)* | 支持 *(已下线)* |
| `POST /mai/v1/images/edits`（1–5 参考图） | 支持 | 支持 | 支持 *(已下线)* | **不支持** |
| 最大总像素（`width × height`） | **`4,194,304 px`**（2K） | **`2,359,296 px`**（1.5K） | `1,048,576 px`（1K） | `1,048,576 px`（1K） |
| 最小单边像素 | `768 px` | `768 px` | `768 px` | `768 px` |
| `background`（`"transparent"` / `"opaque"`） | **支持（`generations` 与 `edits` 均支持）** | **不支持** | **不支持** | **不支持** |
| `auto_aspect_ratio` | 支持 | 支持 | 支持 | 支持 |
| `web_grounding` | 支持 | 支持 | 部分后期支持 | 不支持 |
| Modified Abuse Monitoring 零留存豁免 | ⚠️ **将按 ≥30 天通知期取消** | **继续保留** | — | — |

---

## 13.4 响应格式、Token 用量结构与错误处理

### 13.4.1 真实完整成功响应 JSON Schema（补齐官方文档缺失字段）

> 📌 **官方文档勘误**：Microsoft Learn 的 `use-foundry-models-mai-image.md` 仅展示了被严重裁剪的 `{"data": [{"b64_json": "..."}]}`。经核对 `@ai-sdk/azure` 的 `maiImageResponseSchema`、`LiteLLM` 源码及 `microsoft-ai-samples` 真实运行抓包，**文生图与图像编辑两个端点实际均返回包含 `created`、`size` 与精细 `usage` 的完整 JSON**：

```json
{
  "created": 1780897477,
  "size": "2048x2048",
  "data": [
    {
      "b64_json": "iVBORw0KGgoAAAANSUhEUgAABAAAAAQACAYAAAB/HSuD..."
    }
  ],
  "usage": {
    "num_input_text_tokens": 96,
    "num_input_image_tokens": 1024,
    "num_output_tokens": 4096
  }
}
```

#### 响应字段逐项说明与 OpenAI 网关转换映射

| 字段路径 | 类型 | 说明与网关协议转换逻辑 |
| - | - | - |
| `created` | `integer` | 生成完成时的 Unix 秒级时间戳 |
| `size` | `string` | **服务端实际产出的 `"<width>x<height>"` 像素字符串**（如 `"1024x1024"`、`"1248x832"`、`"2720x1520"`）。当传入了非 16 倍数边长、开启了 `auto_aspect_ratio: true` 或在 `edits` 中省略了宽高时，可直接读取该字段获取真实分辨率而无需解码完整 PNG |
| `data` | `array<object>` | 长度固定为 `1` 的数组；`data[0].b64_json` 为无 `data:image/png;base64,` 前缀的纯 Base64 编码 PNG 字节流（不含 `url` 与 `revised_prompt`） |
| `usage.num_input_text_tokens` | `integer` | 输入 `prompt` 消耗的文本 Token 数 |
| `usage.num_input_image_tokens` | `integer` | 输入参考图消耗的图像 Token 数（文生图恒为 `0`；编辑接口按 `1–5` 张参考图像素折算，每张 1K 图约 `1,024`） |
| `usage.num_output_tokens` | `integer` | 输出图像消耗的 Token 数，严格等于 `floor((actual_width * actual_height) / 1024)` *(注：早期 2.5 部分编辑响应还曾并存同值字段 `output_image_tokens`，现统一读 `num_output_tokens`)* |

**向 OpenAI 标准 `ImagesResponse.usage` 的无损映射公式（供自建网关 / OneAPI / NewAPI / Worker 使用）**：

```python
in_text = usage.get("num_input_text_tokens", 0)
in_img = usage.get("num_input_image_tokens", 0)
out_img = usage.get("num_output_tokens", usage.get("output_image_tokens", 0))

openai_compatible_usage = {
    "input_tokens": in_text + in_img,
    "output_tokens": out_img,
    "total_tokens": in_text + in_img + out_img,
    "input_tokens_details": {
        "text_tokens": in_text,
        "image_tokens": in_img,
    },
}
```

---

### 13.4.2 HTTP 错误状态码、限流响应头与未成年人编辑豁免

非 `200` 响应由 Azure API Management（APIM）或 MAI 推理后端返回标准 Azure 错误包（`{"error": {"code": "...", "message": "..."}}`），每次响应头均携带 **`apim-request-id`**（或 `x-ms-request-id`），排查故障或提工单时务必记录该 ID。

| HTTP 状态 | 典型 `error.code` / 触发场景 | 工程排查与重试策略 |
| - | - | - |
| `400 Bad Request` | **参数违规**：`width`/`height < 768`、`width × height` 超出该模型总像素上限、在 `2.6*` 上传了 `background`、传了 `"background": "auto"`、在 `edits` 表单中传了 `n`（含 `n=1`）或传了非 PNG/JPEG 图片、手动写了 `Content-Type: application/json` 破坏 Multipart boundary | **不可重试**；修正请求参数序列化逻辑 |
| `400 Bad Request` | **内容安全拦截 / 未成年人写实编辑默认阻断**：触发 Azure AI Content Safety 策略，或在 `edits` 中上传了包含**儿童/未成年人写实人像（Photorealistic Minors）**的照片。<br>💡 **企业豁免机制**：根据 `MAI-Image-2.5/2.6/2.7` 官方 Model Card，为防止深度伪造滥用，未成年人写实照片编辑默认拦截；正当商用场景（如家庭摄影修图、教育出版）可提交微软未成年人图像编辑豁免申请表（企业客户享 **自动审批开通**） | **不可直接重试**；拦截异常并向前端透传合规提示，或确认订阅已完成企业豁免备案 |
| `401 Unauthorized` | `api-key` 错误、资源已开启 `disableLocalAuth: true` 却仍用 Key、Entra Token 过期或 **OAuth Scope 误用为 `https://ai.azure.com/.default`**（而非 `https://cognitiveservices.azure.com/.default`） | 刷新 Entra Token 或核对 `disableLocalAuth` 与 Scope |
| `403 Forbidden` | `PermissionDenied`：Entra 主体未获授 **`Cognitive Services User`** 或 **`Foundry User`**（例如误授了 `Cognitive Services OpenAI User` 或仅持有 ARM `Contributor`/`Owner`），或触发 VNet / Private Endpoint IP 防火墙拦截 | 补授 `Cognitive Services User` 并等待 **2–5 分钟** RBAC 传播 |
| `404 Not Found` | `DeploymentNotFound` / `ResourceNotFound`：`model` 字段填的模型尚未在该 Foundry 资源中创建部署、部署已被退役下线（如 `MAI-Image-2.5*`），或 **Base URL 未剥离 `/api/projects/<project>` 后缀** | 核查 Foundry 门户 `Deployments` 列表与根域名拼接 |
| `429 Too Many Requests` | `RateLimitReached`：超出当前订阅层级的 RPM 限额（如 Tier 1 为 `6 RPM`）或后端瞬时算力拥塞。<br>📌 **双限流头解析优先级**：Azure APIM 常优先返回毫秒级 **`retry-after-ms`**，其次返回秒级标准头 **`Retry-After`** | **可重试**：优先解析 `int(headers["retry-after-ms"]) / 1000.0`，不存在时回退读取 `float(headers["Retry-After"])`，再叠加随机 Jitter 退避；高并发可跨 `2.7` + `2.7-Flash` 双部署负载均衡 |
| `500` / `502` / `503` / `504` | 后端扩散推理节点瞬时异常或网关超时（尤其在 2K + `web_grounding: true` 长耗时请求中） | **可重试**：指数退避重试最多 2 次，保留 `apim-request-id` |

---

## 13.5 三方分发平台、开源网关 SDK 适配与社区实测

### 13.5.1 三方托管平台协议差异与上游 Schema 缺陷对照

不想处理 Azure 订阅层级配额（Tier 1 仅 `6 RPM`）或 Entra RBAC 的团队，可通过 **OpenRouter**、**fal.ai** 或 **Vercel AI Gateway** 调用同款 MAI 模型；但三家封装协议与原生 Foundry 差异显著，且各自上游元数据均存在实测验证过的 Schema 瑕疵：

| 平台 | 上架模型 ID | 调用端点与核心参数映射 | 计费方式与⚠️上游 Schema 实测避坑 |
| - | - | - | - |
| **OpenRouter** | `microsoft/mai-image-2.7`<br>`microsoft/mai-image-2.7-flash`<br>`microsoft/mai-image-2.6`<br>`microsoft/mai-image-2.6-flash` | **专用图像端点 `POST https://openrouter.ai/api/v1/images`**（**不可**用 `/api/v1/chat/completions`，因为 `output_modalities` 仅为 `["image"]` 不含 `"text"`）：<br>- 画幅：`aspect_ratio`（枚举 `1:1`、`4:3`、`3:4`、`16:9`、`9:16`、`3:2`、`2:3`、`auto`）；<br>- 参考图：统一端点传 `0–5` 张参考图（`input_references`），单次固定 `n: 1`；<br>- 透明背景：`background: "opaque" \| "transparent"`（仅 `2.7*`）；<br>- 联网搜索：透传 `provider.options.azure.web_grounding: true` | 与 Azure Global 官方 Token 费率 **1:1 完全对齐**（`2.7`: `$5/$8/$34` per 1M；`2.7-Flash`: `$1.75/$2.50/$10` per 1M），无需受限于新 Azure 账号低 RPM 配额 |
| **fal.ai** | `microsoft/mai-image-2.7/text-to-image`<br>`microsoft/mai-image-2.7/edit`<br>`microsoft/mai-image-2.7-flash/text-to-image`<br>`microsoft/mai-image-2.7-flash/edit` | Queue 异步队列（`queue.fal.run`）或同步网关（`fal.run`），统一 JSON 请求：<br>- `prompt`：前端 Schema 限制 **`1–20,000` 字符**；<br>- `edit` 端点传公网 URL 数组 **`image_urls`（必填 `1–5` 个 URL）**，免去自己组 Multipart；<br>- `image_size`：支持 **7 个预设字符串**（`square_hd`、`portrait_4_3`、`portrait_3_2`、`portrait_16_9`、`landscape_4_3`、`landscape_3_2`、`landscape_16_9`）或自定义对象 `{width, height}`（上限 `4096`，乘积 `<= 4,194,304`）；<br>- `resolution`：`"1K"`（默认）或 `"2K"`；<br>- `background`：`"opaque"` 或 `"transparent"`；<br>- `output_format`：fal 包装层额外支持转码为 `"png"` / `"jpeg"` / `"webp"`（⚠️ **用透明背景时必须显式保持 `"png"` 或 `"webp"`，选 `"jpeg"` 会丢失透明通道**） | 按响应头 `x-fal-billable-units` 美元单价扣费。<br>⚠️ **fal OpenAPI Schema 两处避坑**：<br>① 预设枚举**不含裸 `"square"`**（只有 `"square_hd"`，而 fal 其他模型常用 `"square"`，套通用模板会报 `422`），但比常规 fal 模型多了 `portrait_3_2` / `landscape_3_2`；<br>② 自定义宽高组件 `ImageSize` 的 Schema 写了 `minimum: 768, maximum: 4096, default: 512`——**默认值 `512` 自相矛盾小于最小值 `768`**！若只传 `{width: 1024}` 漏传 `height` 会填充默认 `512` 直接触发 `422`，传自定义尺寸务必同时传齐 `width` 与 `height` |
| **Vercel AI Gateway** | `microsoft/mai-image-2.7`<br>`microsoft/mai-image-2.7-flash`<br>`microsoft/mai-image-2.6`<br>`microsoft/mai-image-2.6-flash` | 通过 Vercel AI SDK `generateImage({ model: 'microsoft/mai-image-2.7-flash', ... })` 统一调用，网关侧承诺 **`zdr: "all"`**（全链路零数据留存）与 `no_training: "all"` | ⚠️ **官方模型目录 JSON 元数据漏标 Bug**：`ai-gateway.vercel.sh/v1/models` 返回的 `mai-image-*` 条目中 `modalities.input` 仅标了 `["text"]`（漏标了 `"image"`），且 `context_window` 与 `max_tokens` 均被填成了 `0`。网关代码中若按目录元数据做动态能力路由，切勿据此误判其不支持参考图编辑或空上下文 |

---

### 13.5.2 开源网关与主流 SDK 源码级适配指南

1. **Vercel AI SDK 直连 Foundry（`@ai-sdk/azure` v3+，`packages/azure/src/azure-mai-image-model.ts`）**：
   - 使用 `azure.image('MAI-Image-2.7')` 时，SDK 通过正则 `/^mai-image-/i` 自动识别并切往 `/mai/v1/images/*` 处理器（`AzureMaiImageModel`）；
   - ⚠️ **自定义部署名必挂参数**：若你在 Foundry 门户把部署起名为自定义业务名（如 `prod-poster-gen`，不以 `mai-image-` 开头），SDK 默认会误走 `/openai/deployments/...` 导致 `404`！此时**必须显式传入 `providerOptions: { azure: { api: 'mai' } }`**；
   - **内置容错行为**：单次 `maxImagesPerCall = 1`（传 `n > 1` 时 AI SDK 自动在客户端并发扇出 `n` 个请求）；传 `aspectRatio`（无像素 `size`）时自动映射为 `auto_aspect_ratio: true`；传 `providerOptions.azure.background = 'auto'` 时会打印 `unsupported-setting` 警告并自动剔除该字段，仅透传 `'transparent'` 或 `'opaque'`。

2. **LiteLLM / LiteLLM Proxy（`BerriAI/litellm`，`azure_ai/MAI-Image-*`）**：
   - 模型前缀写为 `azure_ai/MAI-Image-2.7` 或 `azure_ai/MAI-Image-2.7-Flash`，`api_base` 填 `https://<resource>.services.ai.azure.com`；
   - ⚠️ **版本依赖与未合入 PR 重大避坑（截至 `2026-12-15`）**：
     - **修图 `n=1` 报错（Issue `#55896` / PR `#56148`）**：旧版 LiteLLM 调用 `litellm.image_edit` 会因透传 `n=1` 必报 `HTTP 400`，必须升级至合入 PR `#56148`（`2026-10-16`）之后的版本；
     - **2K / 1.5K 分辨率被本地硬编码拦截（PR `#52354` 尚未合入！）**：截至 `2026-12-15`，LiteLLM `main` 分支的 `azure_ai/image_generation/mai_transformation.py` 仍硬编码着初代 2.5 的 **`MAX_TOTAL_PX = 1_056_768`**！只要调用方传 OpenAI 风格的 `size="2048x2048"` 或 `size="1536x1536"`，就会在发往 Azure 前被 LiteLLM 本地 `_map_size_param()` 直接抛错拒绝！
     - **绕过技巧**：在 PR `#52354` 正式合并发版前，调用 LiteLLM 生成 1.5K / 2K 图像时**不要传 `size` 参数**，改为通过 `optional_params` / `extra_body` 直接传整数 **`width=2048, height=2048`**（源码中显式 `width`/`height` 分支直接透传，完美绕过 `_map_size_param` 的 `1_056_768` 检查）。

3. **NewAPI / OneAPI 聚合网关接入方案**：
   - 主线 NewAPI 的 Azure 渠道目前仅适配 `/openai/deployments/...` 路径，尚无原生 `/mai/v1/images/*` 协议转换器（直填 Foundry 地址会报 `404` 且无法处理 `edits` 的无 `n` Multipart 约束与 `num_*` Token 统计）。
   - **生产落地方案**：① 上游挂接 **OpenRouter** `/api/v1/images` 渠道；② 前置一层已升级的 **LiteLLM Proxy**；③ 使用 **Cloudflare Worker** 编写约 60 行轻量转换层（将标准 OpenAI `size="WxH"` 拆为整数 `width`/`height`、剔除 `n`/`response_format`/`quality`、将 `edits` 重组为无 `n` 的 `multipart/form-data`，并按 `13.4.1` 公式回写 `usage`）。

---

### 13.5.3 社区真实项目评测与生产调优经验

综合 GitHub 开源生产项目在 2026 年下半年接入 `MAI-Image-2.6` / `2.7` 的实测报告，提炼以下四条一线工程经验：

1. **45 轮盲测反直觉结论：`MAI-Image-2.7-Flash` 综合表现优于非 Flash 版 `2.7` 与 `2.6`（`zoonk/zoonk#2816`）**
   在线教育平台 Zoonk 对 15 道横跨 UI 界面、历史纪实、几何图形与科学信息图的题目（共 45 张产物）使用前沿多模态裁判模型（GPT-6 Astra）做盲评打分：
   - **`MAI-Image-2.7-Flash` 夺冠**：在保持或超越 `2.6` 构图与教学准确度的同时，**单张成本降低 `~73%`**（1K `$0.010` vs `2.6` `$0.039`）、**中位延迟缩短 `~55%`**（`14.6s` vs `32.4s`）；
   - 非 Flash 版 `MAI-Image-2.7` 在简单扁平图标或带文字标签任务中偶尔会“过度发挥”（出现多余的删除线伪影或杂乱装饰细节），而 `2.7-Flash` 画面更干净克制。**工程建议：默认主力首选 `MAI-Image-2.7-Flash`，仅在超写实复杂光影商业摄影或极限多图材质融合时切回 `MAI-Image-2.7`**。
2. **字号与文本渲染边界（`zoonk#2816` & `youtube-to-docs#97`）**：
   大标题、海报主文案、霓虹灯牌与最多 3–4 个短标签的拼写准确率极高；但当单张信息图内塞入 **8 处以上高密度小字号批注** 时，小字仍易出现笔画粘连或拼写乱码。生产流程图/幻灯片插图应在 Prompt 中明确限制文字密度（如 `"Include at most 3 large bold labels; leave clean negative space without small body text"`），或用 `background: "transparent"` 生成纯视觉主体后由前端 Canvas/SVG 叠字。
3. **写实街景/广告背景的随机招牌文字幻觉与二阶段清洗（`microsoft-foundry/microsoft-ai-samples` `marketing-campaign-generator#13`）**：
   生成城市街景或店铺背景的商品营销图时，模型偶发在背景虚化橱窗上自己“脑补”出无意义的伪英文招牌。官方示例工程验证的成熟解法是：**先用视觉模型/OCR 做一次自动质检门禁，若检出非预期的背景乱码文字，立即将原图送入 `/mai/v1/images/edits` 执行一次定向擦除指令**（如 `"Remove all text and lettering from the background shop windows while keeping the foreground subject identical"`），成功率极高。
4. **再次强调慎开 `auto_aspect_ratio: true`**：
   除非是完全无画幅预期的自由探索聊天框，否则不要开启 `auto_aspect_ratio: true`（实测极易塌缩锁死在正方形高像素档位导致账单翻倍），由业务层提供明确的画幅选择器并映射为 `13.3.2` 中的 16 倍数宽高整数是最稳妥的方案。

---

## 13.6 Microsoft MAI-Image 官方与生态参考链接

- **Foundry 核心开发文档**：
  - [How to use MAI-Image models in Microsoft Foundry (`use-foundry-models-mai-image`)](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-mai-image)
  - [Foundry Models Sold Directly by Azure（目录与模型属性）](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure)
  - [Region Availability for Models Sold Directly by Azure](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability)
  - [Authentication and Authorization in Microsoft Foundry](https://learn.microsoft.com/en-us/azure/foundry/concepts/authentication-authorization-foundry) | [Configure Microsoft Entra ID for Foundry Models](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/configure-entra-id)
  - [Foundry Models Quotas and Limits（Tier 0–6 RPM 限额表）](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/quotas-limits)
- **生命周期、合规隐私、C2PA 溯源与实时价格**：
  - [Model Retirement Schedule（`2.6` 退役排期与 `2.5` 退役记录）](https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/model-retirement-schedule) | [Retired Models History（`2` / `2e` 退役归档）](https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/retired-models)
  - [Data, Privacy, and Security for Microsoft Direct Models（含 `2026-11-01` Modified Abuse Monitoring 政策变更）](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/foundry-models/data-privacy)
  - [Provenance & C2PA Disclosure](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/foundry-models/provenance-disclosure) | [Azure Content Credentials 验真门户](https://ai.azure.com/nextgen/validate)
  - [Azure Retail Prices REST API (`productName eq 'MAI Models'`)](https://prices.azure.com/api/retail/prices?%24filter=productName%20eq%20'MAI%20Models')
- **Microsoft AI 官方发布公告与技术模型卡（PDF）**：
  - [MAI-Image-2.7 发布公告](https://microsoft.ai/news/announcing-mai-image-2-7/) | [MAI-Image-2.7 Model Card (PDF)](https://microsoft.ai/wp-content/uploads/2026/11/MAI-Image-2.7-Model-Card.pdf) | [MAI-Image-2.7 Data Summary (PDF)](https://microsoft.ai/wp-content/uploads/2026/11/MAI-Image-2.7-Data-Summary.pdf)
  - [MAI-Image-2.6 发布公告](https://microsoft.ai/news/introducing-mai-image-2-6/) | [MAI-Image-2.6 Model Card (PDF)](https://microsoft.ai/wp-content/uploads/2026/08/MAI-Image-2.6-Model-Card.pdf) | [MAI-Image-2.6 Data Summary (PDF)](https://microsoft.ai/wp-content/uploads/2026/08/MAI-Image-2.6-Data-Summary.pdf)
  - [MAI-Image-2.5 发布公告](https://microsoft.ai/news/mai-image-2-5/) | [MAI-Image-2e Model Card (PDF)](https://microsoft.ai/wp-content/uploads/2026/04/MAI-Image-2e-Model-Card.pdf) | [MAI-Image-2 Model Card (PDF)](https://microsoft.ai/wp-content/uploads/2026/03/MAI-Image-2-Model-Card.pdf)
- **官方示例仓库与开源网关 SDK 实现**：
  - [microsoft-foundry/microsoft-ai-samples（官方多模态工作坊与营销生成实战仓库）](https://github.com/microsoft-foundry/microsoft-ai-samples)
  - [microsoft/AI-For-Beginners — `mai_image_client.py`](https://github.com/microsoft/AI-For-Beginners)
  - [Vercel AI SDK `@ai-sdk/azure` — `azure-mai-image-model.ts`（PR `#25168` 适配 `2.7` 透明背景）](https://github.com/vercel/ai/pull/25168)
  - [BerriAI/litellm — `mai_transformation.py`（PR `#56148` 修复 `edits` `n=1` `400` 报错）](https://github.com/BerriAI/litellm/pull/56148)

---

> [← 返回总目录](./README.md) · 上一章：[12. Recraft 原生](./12-recraft.md) · 下一章：[14. MiniMax 原生](./14-minimax.md)
