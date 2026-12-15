> [← 返回总目录](./README.md) · 上一章：[5. Google Gemini / Imagen 原生](./05-google-gemini-imagen.md) · 下一章：[7. 火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md)

# 6. 阿里百炼 / Qwen Images JSON

## 本章目录

- [6.1 厂商概览：地域、域名架构与协议矩阵](#61-厂商概览地域域名架构与协议矩阵)
- [6.2 阿里百炼生图 / 编辑模型总表](#62-阿里百炼生图--编辑模型总表)
- [6.3 阿里百炼逐模型接口与全量参数表](#63-阿里百炼逐模型接口与全量参数表)
- [6.4 阿里百炼响应、异步轮询与流式格式](#64-阿里百炼响应异步轮询与流式格式)
- [6.5 阿里百炼官方参考链接](#65-阿里百炼官方参考链接)

---

## 6.1 厂商概览：地域、域名架构与协议矩阵

### 6.1.1 鉴权方式与地域隔离原则
- **鉴权头**：`Authorization: Bearer <DASHSCOPE_API_KEY>`，`Content-Type: application/json`。
- **地域、工作空间与付费方案三重隔离绑定**：
  - API Key、工作空间（Workspace）、**付费方案**（按量付费 Pay-As-You-Go vs 订阅制 Token Plan / Coding Plan）与调用域名**必须完全一致且处于同一地域**；跨地域或跨付费方案混用直接返回 `401 Unauthorized`（注：`https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` 与 `https://coding.dashscope.aliyuncs.com/v1` 仅限北京地域交互式 AI 编程工具使用，不支持图像原生 `/api/v1` 端点，且严禁用于后端服务自动化调用）。
  - **业务空间专属域名**（`https://{WorkspaceId}.{region}.maas.aliyuncs.com`）**仅接受归属该业务空间的 API Key**；传统共享域名（`dashscope*.aliyuncs.com`）与试用域名支持同地域跨业务空间 API Key（若使用 RAM 子账号 API Key 或需路由至非默认子业务空间，须携带 `X-DashScope-WorkSpace` 请求头，详见 6.1.4）。
- **图片有效期、动态 OSS 桶域名与浏览器跨域（CORS 实测勘误）**：
  - **临时 URL 有效期**：常规接口（千问、万相、Vidu、图像翻译）返回的 OSS 图片下载 URL 均带临时签名，有效期为 **24 小时**（**特例**：百炼托管可灵 `kling/*` 图像模型返回快手 CDN `https://p4-fdl.klingai.com/...` PNG 地址，有效期为 **30 天**），长期持久化场景需及时转存；所有异步任务状态记录（`/api/v1/tasks*`）统一保留 **24 小时**（超时查询返回 `UNKNOWN`，且轮询须使用提交任务时的**同一地域域名、工作空间与 API Key**）。
  - **动态结果桶域名**：结果图片 URL 会动态轮换多个阿里云 OSS 桶域名（如 `dashscope-result-bj`、`dashscope-result-sh`、`dashscope-result-hz`、`dashscope-result-sz`、`dashscope-result-wlcb*` 及全球加速哈希桶 `dashscope-{id}.oss-accelerate.aliyuncs.com`，可灵走 `p4-fdl.klingai.com`），官方不承诺固定 IP 或单一 Bucket 白名单，服务端出网防火墙须放行 `*.aliyuncs.com`（及 `*.klingai.com`）。
  - **浏览器纯前端跨域（CORS）网关实测勘误**（官方问答常以“防前端泄露 API Key”为由声称不支持浏览器直连，**2026.12 全端点 `OPTIONS` 预检实测真实策略如下**）：
    1. **推理与轮询网关全放行**：`istio-envoy` 网关对全部原生 `/api/v1` 生图/编辑端点（`multimodal-generation`、`image-generation`、`text2image`、`image2image`）、异步轮询端点 `/api/v1/tasks*` 以及专属 MaaS 域名上的 `/compatible-mode/v1/images/generations` 均开启了 **`Origin` + `Access-Control-Request-Headers` 全反射放行**（包括 `x-dashscope-async`、`x-dashscope-sse`、`x-dashscope-ossresourceresolve`、`x-dashscope-workspace` 等自定义扩展头全部 `200 OK`，`max-age: 86400`），纯前端 BYOK（用户自带 Key）应用可 **100% 零反代直连调用与轮询**。
    2. **结果图片桶 CORS 分化（90% 直通 + 2 个漏配地域桶兜底）**：主力结果桶 **`dashscope-result-bj`、`dashscope-result-sh`、`dashscope-result-hz`、`dashscope-{id}.oss-accelerate.aliyuncs.com` 及可灵 `p4-fdl.klingai.com` 均已配置 `Access-Control-Allow-Origin: *`**，前端可直接 `fetch` 拉取字节流落盘 IndexedDB 或绘入 `<canvas>` 二次蒙版编辑（无 Tainted Canvas 污染）；**唯独深圳桶 `dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com` 与乌兰察布桶 `dashscope-result-wlcb*.oss-cn-wulanchabu*.aliyuncs.com` 运维漏配了 Bucket CORS 规则（预检返回 `403 CORS is not enabled for this bucket`）**——纯前端应用对 `qwen-image-3.0*` / `2.1*` 同步调用推荐传 `response_format: "b64_json"` 彻底绕开 OSS，对 URL 模式若偶发命中 `sz`/`wlcb` 桶（普通 `<img>` 展示不受影响，`fetch`/`<canvas>` 读取会被拦）按域名做轻量代理兜底即可。
    3. **两处前端直连禁区与 Mixed Content 细节**：① 临时上传接口 `GET /api/v1/uploads` 与 `dashscope-instant` 上传桶**未配置 CORS（`OPTIONS` 预检直接 `403`）**，纯前端切勿走 `oss://` 上传，本地参考图/遮罩图请直接传 **Base64 Data URL**；② 图像翻译等个别接口偶发返回 `http://` 开头的 `.aliyuncs.com` 链接，在 `https://` 页面 `fetch` 前须执行 `.replace(/^http:\/\//i, 'https://')` 强升 HTTPS，防止浏览器 Mixed Content 拦截。

### 6.1.2 地域与域名体系（2026 业务空间专属域名 vs 传统共享域名）

2026 年阿里云百炼全面推行**业务空间专属 MaaS 域名**（生产推荐，提供业务空间级流量隔离、更高吞吐与更低延迟），同时在部分老地域继续兼容传统 DashScope 共享域名（**注意：无论使用专属域名还是传统共享域名，自研模型的默认限流配额均按阿里云主账号维度跨所有工作空间与 API Key 汇总计算**，除非为指定业务空间单独申请配置了空间级配额；托管第三方可灵/Vidu 按单 API Key 统计并发，详见 6.1.5）：

| 地域名称 | Region ID | 业务空间专属域名（**生产推荐**） | 传统 DashScope 共享域名（兼容） | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| **华北2（北京）** | `cn-beijing` | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com` | `https://dashscope.aliyuncs.com` | 国内主力节点，全系列模型与垂直编辑专模首发 |
| **新加坡（国际）** | `ap-southeast-1` | `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` | `https://dashscope-intl.aliyuncs.com` | 国际主力节点 |
| **美国（弗吉尼亚）** | `us-east-1` | `https://{WorkspaceId}.us-east-1.maas.aliyuncs.com` | `https://dashscope-us.aliyuncs.com` | 北美节点 |
| **德国（法兰克福）** | `eu-central-1` | `https://{WorkspaceId}.eu-central-1.maas.aliyuncs.com` | *不支持传统共享域名* | `wan2.6-image` / `wan2.6-t2i` 在法兰克福仅支持异步调用（**`wan2.7-image*` 未部署法兰克福**，仅限北京与新加坡）；`qwen-image-3.0*` / `2.1*` 支持全协议 |
| **日本（东京）** | `ap-northeast-1` | `https://{WorkspaceId}.ap-northeast-1.maas.aliyuncs.com` | *不支持传统共享域名* | 亚太东北节点，支持 `qwen-image-3.0*` / `2.1*` 全协议（OpenAI 兼容、同步与异步） |
| **中国香港** | `cn-hongkong` | `https://{WorkspaceId}.cn-hongkong.maas.aliyuncs.com` | `https://cn-hongkong.dashscope.aliyuncs.com` | 港澳亚太节点，支持 DashScope 原生同步/异步；**OpenAI 兼容端点存在中英文文档差异**：中文文档仍列 5 地域（不含香港），国际站英文文档（`2026-12-11` 版）已将香港专属 MaaS 域名列入支持 |
| **试用域名** | 仅限 `cn-beijing` / `ap-southeast-1` / `cn-hongkong` | `https://trial.{region}.maas.aliyuncs.com` | — | 弗吉尼亚、法兰克福、东京不支持试用域名；官方文档仅列出 `/compatible-mode/v1` 与 `/apps/anthropic` 兼容路径，限流严格，仅用于快速测试（同地域跨空间 Key 可用） |

### 6.1.3 图像 API 协议与任务管理端点总览

| 协议类别 | HTTP 方法与路径 | 同步 / 异步 | 必需附加请求头 | 典型输入结构 | 适用模型 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **多模态统一生成（同步/流式）** | `POST /api/v1/services/aigc/multimodal-generation/generation` | 同步（仅 `wan2.6-image` 混排强制 SSE） | 混排流式必带 `X-DashScope-Sse: enable`（且 `parameters.stream: true`） | `input.messages[].content[]`（`text` / `image`） | `qwen-image-3.0*`、`qwen-image-2.1*`、`qwen-image-2.0*`（京/新）、`z-image-turbo`（京/新）、`wan2.7-image*`（推荐同步，仅京/新）、`wan2.6-t2i`、`wan2.6-image`、`qwen-image-max`（已下线）、`qwen-image-edit*`（已下线） |
| **新版统一图像异步生成** | `POST /api/v1/services/aigc/image-generation/generation` | **异步** | `X-DashScope-Async: enable` | `input.messages[].content[]`（可灵支持附加 `element_list`） | `qwen-image-3.0*`、`qwen-image-2.1*`（6 地域）、`wan2.7-image*`（仅北京/新加坡）、`wan2.6-image`、`wan2.6-t2i`（京/新/美/德，法兰克福仅异步）、**`kling/*`（4 款，仅北京）**、**`vidu/*`（9 款北京，其中 `vidu-image_reference2image` 含新加坡）** |
| **经典文生图异步合成** | `POST /api/v1/services/aigc/text2image/image-synthesis` | **异步** | `X-DashScope-Async: enable` | `input.prompt`、`input.negative_prompt`（`wanx-v1` 含 `ref_img`） | `wan2.5-t2i-preview`、`wan2.2-t2i-*`、`wanx2.1-t2i-*`（新加坡为 `wan2.1-t2i-*`）、`wanx2.0-t2i-turbo`、`wanx-v1`、`qwen-image` / `qwen-image-plus`（已下线） |
| **经典图生图/编辑与图像翻译合成** | `POST /api/v1/services/aigc/image2image/image-synthesis` | **异步**（**仅 `qwen-mt-image-2.0` 支持同步/异步双模**） | 异步必带 `X-DashScope-Async: enable`（`qwen-mt-image-2.0` 省略该头走同步） | `input.prompt` + `images`；或 `function`/`base_image_url`/`mask_image_url`；或 `image_url` + `source_lang`/`target_lang` | **`qwen-mt-image-2.0`（该端点唯一支持同步的模型，亦支持异步）**、`wan2.5-i2i-preview`、`wanx2.1-imageedit`、`qwen-mt-image`（仅异步，退市过渡期） |
| **异步任务结果查询 / 列表 / 取消** | `GET /api/v1/tasks/{task_id}`<br>`GET /api/v1/tasks`<br>`POST /api/v1/tasks/{task_id}/cancel` | 同步管理 | 仅 `Authorization`（主账号共享 **20 QPS** 限流） | 无 Body（列表查询用 Query 参数） | 查询单任务状态、分页检索 24h 内任务列表、取消处于 `PENDING` 排队态的任务（生产推荐改用 EventBridge 回调免轮询） |
| **OpenAI 兼容生图端点** | `POST /compatible-mode/v1/images/generations` | 同步（非流式） | 标准 Bearer Auth | 顶层平铺 `model`、`prompt`、`image`、`size`（`WxH`）、`n`、`response_format` 及百炼扩展字段 | `qwen-image-3.0-pro`、`qwen-image-3.0`、`qwen-image-2.1-pro`、`qwen-image-2.1-turbo`（**仅挂载于 `{WorkspaceId}.{region}.maas.aliyuncs.com` 专属域名与 `trial` 试用域名，传统 `dashscope*.aliyuncs.com` 调此路径直接返回 `404`！** `qwen-image-2.0*` 不支持；国际站英文文档 `2026-12-11` 已列香港 `cn-hongkong` MaaS 域名支持，中文文档仍列 5 地域；无 `/images/edits` 端点） |

### 6.1.4 百炼专用扩展 HTTP 请求头与临时 OSS 上传机制

| 请求头名称 | 示例取值 | 生效范围与核心规则 |
| :--- | :--- | :--- |
| `X-DashScope-Async` | `enable` | 所有异步图像生成端点（`image-generation/generation`、`text2image/image-synthesis` 及除 `qwen-mt-image-2.0` 外的 `image2image/image-synthesis`）**必带**，缺失将报错 `"current user api does not support synchronous calls"`。**唯一特例**：`image2image/image-synthesis` 端点上的 **`qwen-mt-image-2.0` 省略此头时执行同步调用**，携带 `X-DashScope-Async: enable` 时切换为异步任务调用。 |
| `X-DashScope-Sse` | `enable` | 开启 SSE 流式推送。对 `wan2.6-image` 在同步端点开启 `enable_interleave: true` 时**必带**，且必须同时设置请求体 `"parameters": {"stream": true}`。 |
| `X-DashScope-OssResourceResolve` | `enable` | **解析 `oss://` 临时文件地址必带（仅限服务端调用，不支持浏览器 CORS 直传）**。裸 HTTP 上传本地私有图流程：① 调用 `GET {BaseURL}/api/v1/uploads?action=getPolicy&model={model_name}`（需带 `Authorization` 与 `Content-Type: application/json`；**严格仅支持华北2（北京 `dashscope.aliyuncs.com`）与新加坡（`dashscope-intl.aliyuncs.com`）两地域**，弗吉尼亚/法兰克福/东京/香港均不支持，且 `OPTIONS` 跨域预检返回 `403`，纯前端浏览器请改传 Base64 Data URL；**按“主账号 + `model`”维度限流 `100 QPS` 且不支持扩容**，官方不建议用于生产高并发，生产推荐自建阿里云 OSS）；② 在凭证有效期内（`expire_in_seconds` 默认 **`300` 秒**，过期报 `403 AccessDenied`）向 `upload_host` 发起 `multipart/form-data` `POST` 上传（单文件上限由响应 `max_file_size_mb` 按模型动态下发，平台硬上限 `≤ 1 GB`；**注意 `file` 字段必须排在表单所有字段的最后一项**），拼接 `oss://{upload_dir}/{filename}` 获得临时地址（有效期 **48 小时**，与主账号及指定 `model` 强绑定，切勿与微调文件接口 `/api/v1/files` 混淆）；③ 调用推理接口传入该 `oss://` URL 时**必须携带此请求头**（OpenAI SDK 需通过 `extra_headers` 注入），漏带将报 `400 invalid_parameter_error` / `InvalidParameter.DataInspection`。 |
| `X-DashScope-WorkSpace` | `llm-xxxx` | 指定目标业务空间 ID。调用传统共享域名时，主账号默认空间可省略，**RAM 子账号 API Key 或路由至非默认子业务空间计费/权限隔离时必带**（专属 MaaS 域名已在 Host 中内嵌 `{WorkspaceId}`）。 |
| `X-DashScope-DataInspection` | `'{"input":"cip","output":"cip"}'` | 百炼平台可选的 **AI 安全护栏（AI Guardrails）** 扩展审查头（图像 API 常规调用无需携带）。**注意**：百炼底层基础内容安全审核始终强制开启且无法关闭；若账号未在百炼控制台开通并授权 AI 安全护栏服务，携带此请求头将直接返回 **`403 Header.AccessDenied`**。 |

### 6.1.5 数据留存、ZDR（零数据保留）与模型推理限流速查

- **国际站企业级零数据保留（ZDR, Zero Data Retention）硬性边界**：
  - **地域与开启方式**：仅适用于**国际站 5 个非中国大陆地域**（`ap-southeast-1`、`us-east-1`、`eu-central-1`、`ap-northeast-1`、`cn-hongkong`），需联系客户经理为默认业务空间、子业务空间、吞吐量预留或专属部署申请启用。
  - **严格模型白名单**：图像生成类别**仅支持 `qwen-image-pro` 系列（自 `qwen-image-3.0-pro` 起）与 `qwen-image` 系列（自 `qwen-image-3.0` 起）及其后续新版本**（不含任何第三方托管模型）；调用其他图像模型（如 `qwen-image-2.1*`、`2.0*`、`z-image-turbo`、`wan2.7-*`、`vidu/*` 等）时网关**不会报错拒绝，而是静默回退至平台默认留存策略**（默认加密缓存不超过 **24 小时**即销毁且不用于训练或人工审阅；标准留存上限 `≤ 30 天`，法律法规或服务安全需要时可延长；非 ZDR 有状态特性保留至用户主动删除）。
  - **不适用链路与安全例外**：**应用调用（Application Calling）、知识库/RAG、批量推理与异步任务管理 API（`image-generation/generation` + `/api/v1/tasks*`）、模型体验中心** 4 类链路均不适用 ZDR；ZDR 下有状态特性的文件/图片若未主动删除将在 **48 小时**后自动清理；**安全合规例外**：凡触发底层内容安全拦截的违规内容，即使启用 ZDR 仍可依法留存最长 **2 年**。工程实践上，严格零落盘链路应调用同步端点并显式设置 **`response_format: "b64_json"`**，避免生成临时 OSS 结果文件。
- **限流统计粒度与秒级突发折算规则**：
  - **自研模型（`qwen-image*`、`z-image-turbo`、`qwen-mt-image*`、`wan*` / `wanx*`）**：按**阿里云主账号维度**汇总限流（主账号下所有 RAM 子账号、业务空间与 API Key 共享配额），且**各模型之间独立统计**；以 `RPM` 限流的模型可能同时按 **`RPS = RPM / 60`** 触发秒级突发平滑限流（如 `120 RPM` 瞬时超过 `2 RPS` 仍可能触发 `429`）。
  - **托管第三方模型（按单百炼 API Key 统计 + 跨模型共享并发池）**：**可灵 `kling/*`** 在单个百炼 API Key 下**跨全部 9 款模型（4 款生图 + 5 款视频）共享 `10` 个并发运行任务上限**；**生数 `vidu/*`** 在单个百炼 API Key 下**跨全部 Vidu 生图模型（北京 9 款 / 新加坡 1 款）共享 `5` 个并发运行任务上限**（与 Vidu 视频生成的 5 并发池独立）。

| 模型系列 / 具体型号 | 默认请求频率限制（RPM / RPS） | 同时处理中任务上限（并发数） | 部署地域范围与备注 |
| :--- | :--- | :---: | :--- |
| `qwen-image-3.0-pro` | **`5 RPM`** | 同步不限 / 异步 `10` | 全 6 地域；国际站支持 ZDR 的旗舰系列（需同步调用，工程推荐 `b64_json`） |
| `qwen-image-3.0`、`qwen-image-2.1-pro` | **`20 RPM`** | 同步不限 / 异步 `10` | 全 6 地域（`qwen-image-3.0` 系列支持 ZDR；`2.1-pro` 不支持 ZDR） |
| `qwen-image-2.1-turbo` | **`120 RPM`** | 同步不限 / 异步 `10` | 全 6 地域；高频低延迟主力（注意秒级突发折算约 `2 RPS`） |
| `qwen-image-2.0-pro`（含日期快照） | **`2 RPM`** | 同步不限（不支持异步） | 仅限 `cn-beijing`、`ap-southeast-1`（纯同步） |
| `qwen-image-2.0`（含快照）、`z-image-turbo` | **`2 RPS`** | 同步不限（不支持异步） | **两者均仅限 `cn-beijing`、`ap-southeast-1`**（纯同步） |
| `qwen-mt-image-2.0` | **`60 RPM`** | **同步不限 / 异步 `2`** | 仅限 `cn-beijing`、`ap-southeast-1`（退市初代 `qwen-mt-image` 仅北京，`1 RPS` / 异步 `2`） |
| `wan2.7-image-pro`、`wan2.7-image` | **`5 RPS`** | `5` | **仅限 `cn-beijing`、`ap-southeast-1`**（同步/异步均支持） |
| `wan2.6-image` | 北京/新加坡/法兰克福 **`5 RPS`**；**弗吉尼亚 `100 RPS`** | `5` | 京/新/美支持同步+异步；**法兰克福（`eu-central-1`）仅支持异步** |
| `wan2.6-t2i` | 北京/法兰克福 **`1 RPS`**；新加坡 **`5 RPS`**；**弗吉尼亚 `100 RPS`** | `5` | 京/新/美支持同步+异步；**法兰克福（`eu-central-1`）仅支持异步** |
| `wan2.5-t2i-preview`、`wan2.5-i2i-preview` | **`5 RPS`** | `5` | **仅限 `cn-beijing`、`ap-southeast-1`**（纯异步，预览版退市过渡期） |
| `wan2.2-t2i-*`、`wanx2.1-t2i-*`（新 `wan2.1-t2i-*`） | **`2 RPS`** | `2` | 覆盖 `cn-beijing`、`ap-southeast-1`（2.1 文生图在新加坡 ID 无 `x`） |
| `wanx2.0-t2i-turbo`、`wanx2.1-imageedit`、`wanx-style-repaint-v1` | **`2 RPS`** | `2` | **仅限 `cn-beijing`**（纯异步） |
| `wanx-v1` 及其他北京退市垂直专模 | **`2 RPS`** | `1` | **仅限 `cn-beijing`**（含 `wanx-x-painting`、`wanx-sketch-to-image-lite`、`wanx-poster-generation-v1`、`wanx-virtualmodel`、`virtualmodel-v2`、`shoemodel-v1`、`image-erase-completion`、`image-instance-segmentation`；另 `facechain-facedetect` 为 `5 RPS` / 同步不限，`facechain-finetune` 为 `1 RPS` / `1`） |
| `kling/*`（4 款百炼托管可灵生图） | **`300 RPM`** | **`10`（单 Key 跨图+视频 9 模型共享）** | 仅限 `cn-beijing`（纯异步，结果图片 URL 有效期 **30 天**） |
| `vidu/*`（9 款百炼托管 Vidu 生图） | **`300 RPM`** | **`5`（单 Key 全系生图共享）** | 9 款全覆盖 `cn-beijing`，仅 `vidu/vidu-image_reference2image` 同步覆盖 `ap-southeast-1`（纯异步，24h URL） |

---

## 6.2 阿里百炼生图 / 编辑模型总表

### 6.2.1 通义千问图像系列（Qwen-Image）

| 模型 ID | 已知具名日期快照 / 变体 | 生命周期状态（2026.12） | 能力定位 | 支持协议端点 | 参考图上限 | 核心特性 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `qwen-image-3.0-pro` | 动态最新别名 | **现役旗舰** | 文生图 + 图生图/编辑 | `multimodal-generation/generation`（同步）、`image-generation/generation`（异步）及 OpenAI 兼容端点 | 1–3 张 | 最大 **4.5k token** 长指令、10px 极小文字与复杂排版、微距写实质感；支持 `negative_prompt`、`prompt_extend_mode`（`direct`/`agent`）、`enable_thinking` |
| `qwen-image-3.0` | 动态最新别名 | **现役主力** | 文生图 + 图生图/编辑 | 同上（同步 + 异步 + OpenAI 兼容端点） | 1–3 张 | 均衡质量/速度/成本，适合海报、网页、UI 高频迭代；支持 `negative_prompt`、`prompt_extend_mode`、`enable_thinking` |
| `qwen-image-2.1-pro` | 动态最新别名 | **现役推荐** | 文生图 + 多图编辑 + 透明通道 | 同上（同步 + 异步 + OpenAI 兼容端点） | **1–10 张** | 7B 视觉单流 DiT（32 层）架构、**原生 RGBA 透明背景（按提示词自动输出 Alpha 通道）**、多主体/多视角编辑；不支持独立 `negative_prompt` |
| `qwen-image-2.1-turbo` | 动态最新别名 | **现役推荐** | 极速文生图 + 多图编辑 + 透明通道 | 同上（同步 + 异步 + OpenAI 兼容端点） | **1–10 张** | Qwen-Image 系列综合性价比最优，**原生支持 RGBA 透明背景**与最多 10 图参考；不支持独立 `negative_prompt` |
| `qwen-image-2.0-pro` | `qwen-image-2.0-pro-2026-06-22`、`qwen-image-2.0-pro-2026-04-22`（当前默认对齐）、`qwen-image-2.0-pro-2026-03-03`（*仅该快照定于 2027-03-01 EoS*） | **现役稳定**（仅北京/新加坡） | 满血文生图 + 编辑融合 | **仅限** `multimodal-generation/generation`（原生同步） | 1–3 张 | **1300 token** 长文本与多语种海报排版，写实纹理细腻，支持 `negative_prompt`；仅部署于 `cn-beijing` 与 `ap-southeast-1`，不支持异步、OpenAI 兼容与 `b64_json` |
| `qwen-image-2.0` | `qwen-image-2.0-2026-03-03`（当前默认对齐） | **现役稳定**（仅北京/新加坡） | 加速版生图 + 编辑融合 | **仅限** `multimodal-generation/generation`（原生同步） | 1–3 张 | 生成与编辑一体化融合，响应更快；仅部署于 `cn-beijing` 与 `ap-southeast-1`，不支持异步、OpenAI 兼容与 `b64_json` |
| `qwen-image-max` | `qwen-image-max-2025-12-30` | **已正式下线（2026-10-10 EoS）** | 早期旗舰文生图 | `multimodal-generation/generation`（历史） | 无 | 已停服；官方建议迁移至 `qwen-image-3.0-pro` / `2.0-pro` |
| `qwen-image-plus` | `qwen-image-plus-2026-01-09` | **已正式下线（2026-10-10 EoS）** | 早期增强文生图 | `text2image/image-synthesis`（历史异步） | 无 | 固定 5 组分辨率（1328 基准）；已停服，建议迁移至 `3.0` / `2.1` |
| `qwen-image` | 初代版本 | **已正式下线（2026-10-10 EoS）** | 初代文生图 | `text2image/image-synthesis`（历史异步） | 无 | 固定 5 组分辨率（1328 基准）；已停服 |
| `qwen-image-edit-max` | `qwen-image-edit-max-2026-01-16` | **已正式下线（2026-10-10 EoS）** | 历史旗舰指令编辑 | `multimodal-generation/generation`（历史） | 1–3 张 | 能力已融合进 `qwen-image-3.0` / `2.1` / `2.0` |
| `qwen-image-edit-plus` | `qwen-image-edit-plus-2025-12-15`、`qwen-image-edit-plus-2025-10-30` | **已正式下线（2026-10-10 EoS）** | 历史多图编辑 | `multimodal-generation/generation`（历史） | 1–3 张 | 历史支持 `n=1~6`；已由 `3.0` / `2.1` / `2.0` 替代 |
| `qwen-image-edit` | 初代编辑版 | **已正式下线（2026-10-10 EoS）** | 历史基础编辑 | `multimodal-generation/generation`（历史） | 1–3 张 | 历史仅支持 `n=1`；已由 `3.0` / `2.1` / `2.0` 替代 |

### 6.2.2 造相（Z-Image）系列

| 模型 ID | 生命周期状态 | 能力定位 | 协议端点 | 核心特性 |
| :--- | :--- | :--- | :--- | :--- |
| `z-image-turbo` | **现役主力（仅北京/新加坡）** | 轻量化亚秒级极速文生图 | `multimodal-generation/generation`（纯同步） | **仅部署于 `cn-beijing` 与 `ap-southeast-1`**；基于 S3-DiT 架构的 8 步蒸馏推理，中英双语文字渲染极佳（`text ≤ 800` 字符）；仅支持 `size`、`prompt_extend`、`seed` 三个 `parameters`；`content[]` 始终同时返回 `image` 与 `text`（`prompt_extend=false` 时 `reasoning_content` 为 `""`；开启 `true` 时返回完整思考链与改写后 `text`，计费更高）；固定单次输出 1 张 PNG URL |

### 6.2.3 通义万相图像系列（Wan / Wanx）

| 模型 ID | 生命周期状态（2026.12） | 能力定位 | 协议端点 | 同步 / 异步 | 核心特性 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `wan2.7-image-pro` | **2026 旗舰（现役推荐，仅北京/新加坡）** | 旗舰图像生成、编辑、组图与品牌控色 | `multimodal-generation/generation`（**同步推荐**） / `image-generation/generation`（异步） | 同步 / 异步 | **仅部署于 `cn-beijing` 与 `ap-southeast-1`**；**纯文生图非组图支持 4K**；支持 `thinking_mode`、`enable_sequential`（最多 12 张连贯组图）、`color_palette`（3–10 种品牌色）、`bbox_list` 交互式框选编辑、最多 9 张多主体参考 |
| `wan2.7-image` | **2026 标准版（现役推荐，仅北京/新加坡）** | 标准版图像生成、编辑、组图与品牌控色 | 同上 | 同步 / 异步 | **仅部署于 `cn-beijing` 与 `ap-southeast-1`**；**完整支持 0–9 图编辑、`bbox_list`、`color_palette` 与组图**（非仅文生图），最高分辨率为 **2K**（不支持 4K） |
| `wan2.6-image` | **退市过渡期**（京/新/美/德，`2026-12-30` EoM / `2027-03-01` EoS） | 多图融合编辑 + 图文混排 | 同步 `multimodal-generation/generation`（混排必开 SSE）；异步 `image-generation/generation`（法兰克福仅异步） | **双模（同步/异步/SSE）** | `enable_interleave` 切换编辑（1–4 输入图，`1K`/`2K` 或 `768²~2048²`）与图文混排（0–1 输入图，`max_images` 1–5 默认 `5`，`768²~1280²`，同步必带 SSE 头 + `stream: true`） |
| `wan2.6-t2i` | **退市过渡期**（京/新/美/德，`2026-12-30` EoM / `2027-03-01` EoS） | 文生图 V2 升级版 | 同步 `multimodal-generation/generation`；异步 `image-generation/generation`（法兰克福仅异步） | **同步 / 异步** | 单轮 `input.messages`（≤2100 字符），**默认 `n=4`（按张计费）**，推荐总像素约 1.62M–2.07M px（标称 `1280²~1440²` 基准），宽高比 `1:4~4:1` |
| `wan2.5-t2i-preview` | **退市过渡期**（仅京/新，预览版无 EoM，`2027-03-01` EoS） | 文生图 2.5 预览版 | `text2image/image-synthesis` | 异步 | 支持总像素约 1.62M–2.07M px（标称 `1280²~1440²` 基准）且比例 `1:4~4:1`（如 `768*2700` 长图），`prompt ≤ 2000` 字符 |
| `wan2.5-i2i-preview` | **退市过渡期**（仅京/新，预览版无 EoM，`2027-03-01` EoS） | 通用多图编辑 2.5 预览版 | `image2image/image-synthesis` | 异步 | 多图指令编辑与融合，`images` 数组输入（**1–3 张**），**默认 `n=4`（按张计费）**，总像素 `768²~1280²`，比例 `1:4~4:1` |
| `wan2.2-t2i-flash` | **现役经典（仅北京/新加坡）** | 极速性价比文生图 | `text2image/image-synthesis` | 异步 | 宽高各 `[512, 1440]`，最大 `1440*1440`（约 207 万像素），`prompt ≤ 500` 字符 |
| `wan2.2-t2i-plus` | **退市过渡期**（仅京/新，`2026-12-30` EoM / `2027-03-01` EoS） | 高品质文生图 | `text2image/image-synthesis` | 异步 | 宽高各 `[512, 1440]`，最大 `1440*1440`，`prompt ≤ 500` 字符 |
| `wanx2.1-t2i-plus`（北京）<br>`wan2.1-t2i-plus`（新加坡） | **退市过渡期**（仅京/新，`2026-12-30` EoM / `2027-03-01` EoS） | 精细文生图 2.1 | `text2image/image-synthesis` | 异步 | **注意跨区 Model ID 差异**：新加坡地域去掉字母 `x` 为 `wan2.1-t2i-plus`；尺寸单边 `[512, 1440]`，`prompt ≤ 500` 字符 |
| `wanx2.1-t2i-turbo`（北京）<br>`wan2.1-t2i-turbo`（新加坡） | **退市过渡期**（仅京/新，`2026-12-30` EoM / `2027-03-01` EoS） | 极速文生图 2.1 | `text2image/image-synthesis` | 异步 | 新加坡地域去掉字母 `x` 为 `wan2.1-t2i-turbo`；其余参数同上 |
| `wanx2.1-imageedit` | **现役经典（仅北京地域）** | 10 合 1 功能化图像编辑 | `image2image/image-synthesis` | 异步 | 通过 `input.function` 切换 10 种编辑能力（全局/局部风格化、指令编辑、Mask 局部重绘、去水印、扩图、1–4 倍超分、老照片上色、线稿生图、卡通参考） |
| `wanx2.0-t2i-turbo` | **退市过渡期**（**仅北京**，`2026-12-30` EoM / `2027-03-01` EoS） | 轻量文生图 2.0 | `text2image/image-synthesis` | 异步 | **仅限 `cn-beijing`**；单边 `[512, 1440]`，`prompt ≤ 800` 字符 |
| `wanx-v1` | **退市过渡期**（**仅北京**，`2026-12-30` EoM / `2027-03-01` EoS） | 初代风格化/垫图文生图 | `text2image/image-synthesis` | 异步 | 固定 4 种分辨率，`prompt ≤ 800` 字符；支持 `style`（10 种尖括号标签）及 `ref_img`/`ref_strength`/`ref_mode` 垫图控制 |

### 6.2.4 图像翻译专模与百炼托管第三方商业图像模型（Kling 可灵 / Vidu 生数）

| 模型家族 | 模型 ID | 可用地域 | 协议端点与调用模式 | 限流 / 并发 | 核心特性与输出有效期 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **千问图像翻译** | `qwen-mt-image-2.0`（**现役主力**，替代退市 `qwen-mt-image`） | `cn-beijing`、`ap-southeast-1` | `image2image/image-synthesis`（**同步直返 / 异步双模**） | `60 RPM` / 同步不限、异步 `2` 并发 | **55 个语种任意互译**（无中/英中转限制）并保留原图版式；支持 `domainHint`、`sensitives[]`、`terminologies[]`、`config.imageSegment` 主体跳过；原尺寸输出 JPG（24h URL；**无文字图片仍正常成功并按 1 张计费**） |
| **可灵 Kling**（4 款） | `kling/kling-v4-image-generation` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 9 模型共享 `10` 并发 | 支持 `2k`/`4k`/`8k`（默认 `2k`），9 种 `aspect_ratio`（默认 `"auto"`），单图 `n: 1–9` 或组图 `series`（`2–10` / `"auto"`），参考图 + `element_list` 共 ≤10（`<<<image_1>>>` / `<<<element_1>>>` 引用）；**结果 URL 有效期 30 天** |
| **可灵 Kling** | `kling/kling-v4-long-image-generation` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 9 模型共享 `10` 并发 | 电商详情页与网页长图专模：必填 `skill`（`"ecommerce"` 必传 1–3 图且禁传 `image_type`；`"webpage"` 可选 0–2 图且必传 `image_type`），支持 `length`（仅电商生效）与 `resolution`（`"1k"`/`"2k"`）；**结果 URL 有效期 30 天** |
| **可灵 Kling** | `kling/kling-v3-omni-image-generation`<br>`kling/kling-v3-image-generation` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 9 模型共享 `10` 并发 | `v3-omni` 支持 `1k`/`2k`/`4k`、多图+`element_list` ≤10 及 `single`（`1–9`）/`series`（`2–9`）；`v3` 支持 `1k`/`2k`、0–1 张参考图及 `n: 1–9`；画幅均为 `16:9`/`9:16`/`1:1`；**结果 URL 有效期 30 天** |
| **生数 Vidu**（9 款） | `vidu/vidu-i2.5-fos_reference2image`<br>`vidu/vidu-i2.5-solis_reference2image` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 生图共享 `5` 并发 | 新一代旗舰多参生图/编辑：**0–16 张**参考图，`text ≤ 32000` 字符，`size: "auto"` 或 16 倍数自定义（`655,360–8,294,400` px，最长边 ≤3840），`n: 1–10`，`quality` 6 档，原生 `background: transparent`，`png`/`jpeg`/`webp`，支持 `mask.image` 局部遮罩（24h URL） |
| **生数 Vidu** | `vidu/viduq3.1-fast_reference2image` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 生图共享 `5` 并发 | 0–14 张参考图，`text ≤ 5000` 字符，**必传 `resolution`（`"1K"`/`"2K"`/`"4K"` + 15 档 `aspect_ratio` 最高 `1:8~8:1`）或白名单 `size` 二选一**，固定 `n: 1`（24h URL） |
| **生数 Vidu** | `vidu/vidu-image_reference2image` | `cn-beijing`、**`ap-southeast-1`** | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 生图共享 `5` 并发 | **唯一同步上线新加坡国际站的 Vidu 生图模型**；0–14 张参考图，33 种 1K/2K/4K 白名单 `size`，固定 `n: 1`（24h URL） |
| **生数 Vidu** | `vidu/viduq3-fast_reference2image`<br>`vidu/vidu-image-pro_reference2image`<br>`vidu/vidu-image-lite_reference2image`<br>`vidu/viduq2-pro_reference2image`<br>`vidu/viduq2-fast_reference2image` | 仅 `cn-beijing` | `image-generation/generation`（**纯异步**） | `300 RPM` / 单 Key 生图共享 `5` 并发 | 0–14 张参考图，`text ≤ 5000` 字符，固定 `n: 1`（24h URL）；**注意 `viduq2-fast` 仅支持 `1K` 档（10 种尺寸）**，其余 4 款支持 `1K`/`2K`/`4K` 白名单尺寸 |

### 6.2.5 第三方开源模型（FLUX / SD）与垂直图像专模下线机制与清单

根据阿里云百炼《模型下线机制与清单》（基线 `2026-12-14`），模型退市严格经历三个阶段：① **启动下线（T 日，下线公告发布当日）**：**立即停止新用户接入**，并对存量已接入用户**阶梯式逐步下调默认限流配额**（**若曾申请过限流扩容，会先重置回默认限流值再逐步调降**）；② **停止新购 EoM（T+30 天）**：停止节省计划与资源包新购及续费（**仅正式版模型设 EoM 阶段，预览版模型无 EoM 阶段**）；③ **停止服务 EoS**：正式关停推理 API：
- **已于 `2025-07-02` / `2026-03-30` 正式下线（EoS）**：`2025-07-02` 批次（`wanx-style-cosplay-v1`、`wanx-ast`、`wanx-anytext-v1`、`wordart-surnames`）；`2026-03-30` 批次（百炼托管 FLUX 全系列 `flux-schnell`、`flux-dev`、`flux-merged` 及 `stable-diffusion-xl`、`stable-diffusion-3.5-large`、`stable-diffusion-3.5-large-turbo`）。
- **已于 `2026-10-10` 正式下线（EoS）**：6.2.1 所列 `qwen-image` / `plus` / `max` 与 `qwen-image-edit*` 1.x 全系，以及 `image-out-painting`（画面扩展）、`aitryon` / `aitryon-plus` / `aitryon-parsing-v1` / `aitryon-refiner`（AI 试衣）、`wanx-background-generation-v2`（电商背景生成）、`wordart-semantic` / `wordart-texture`（创意文字）、`facechain-generation`、`emoji-v1` / `emoji-detect-v1`。
- **已进入退市过渡期（已启动下线停止新客接入并逐步降配额；正式版 `2026-12-30` EoM，预览版无 EoM；统一于 `2027-03-01` 正式停服 EoS）**：除 6.2.1 / 6.2.3 已标注的 `qwen-image-2.0-pro-2026-03-03`、`wan2.6-image`、`wan2.6-t2i`、`wan2.5-t2i-preview`、`wan2.5-i2i-preview`、`wan2.2-t2i-plus`、`wanx2.1-t2i-*`（`wan2.1-t2i-*`）、`wanx2.0-t2i-turbo`、`wanx-v1` 外，还包含 `stable-diffusion-v1.5`、`wan2.7-image-realtime`、`wanx-x-painting`（局部重绘/创意作画）、`wanx-poster-generation-v1`（创意海报）、`wanx-sketch-to-image-lite`（涂鸦作画）、`wanx-style-repaint-v1`（人像风格重绘）、`wanx-virtualmodel` / `virtualmodel-v2`（虚拟模特）、`shoemodel-v1`（鞋靴模特）、`facechain-facedetect` / `facechain-finetune`（FaceChain 检测与微调）、`image-erase-completion`（图像擦除补全）、`image-instance-segmentation`（实例分割）、`wanx-image-processing`、`wanx-lite`、`qwen-mt-image`（初代图像翻译，**请迁移至现役 `qwen-mt-image-2.0`**）。通用生图与编辑新业务请统一迁移至 `qwen-image-3.0*`、`qwen-image-2.1*` 或 `wan2.7-image*`。

---

## 6.3 阿里百炼逐模型接口与全量参数表

### 6.3.1 Qwen-Image-3.0 / 2.1 / 2.0 系列（现役主力）

- **原生同步端点（推荐）**：`POST {BaseURL}/api/v1/services/aigc/multimodal-generation/generation`（`3.0*`、`2.1*` 覆盖北京、新加坡、弗吉尼亚、法兰克福、东京、香港全部 6 地域；**`qwen-image-2.0*` 仅限北京 `cn-beijing` 与新加坡 `ap-southeast-1` 两地域，且仅支持此同步端点**）。
- **原生异步端点**：`POST {BaseURL}/api/v1/services/aigc/image-generation/generation`（Header 必带 `X-DashScope-Async: enable`；**仅 `qwen-image-3.0*` 与 `qwen-image-2.1*` 支持**，覆盖全部 6 地域；**`qwen-image-2.0*` 不支持异步**）。
- **OpenAI 兼容端点**：`POST https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1/images/generations`（**注意：该路径仅在业务空间专属 MaaS 域名与 `trial` 试用域名上挂载，传统共享域名 `dashscope*.aliyuncs.com` 调此路径直接返回 `404 Not Found`！** 仅 `qwen-image-3.0*` 与 `qwen-image-2.1*` 支持，`qwen-image-2.0*` 不支持；地域覆盖上，中文文档列北京、新加坡、弗吉尼亚、法兰克福、东京 5 地域，**国际站英文文档 `2026-12-11` 版已额外列入中国香港 `cn-hongkong` 专属 MaaS 域名支持**）。

#### `input` 字段（原生 DashScope 同步与异步共用）

| 字段路径 | 类型 | 必填 | 说明与约束 |
| :--- | :--- | :---: | :--- |
| `input.messages` | `array[object]` | 是 | 单轮消息列表，数组内**有且仅有 1 个对象**，`role` 固定 `"user"` |
| `input.messages[].role` | `string` | 是 | 固定 `"user"` |
| `input.messages[].content` | `array[object]` | 是 | 多模态内容数组，包含**有且仅有 1 个** `{"text": "..."}`（不传或传多个均报错）与可选的 `{"image": "..."}` |
| `content[].text` | `string` | 是 | 正向提示词（中英文皆可，不可为空字符串）。`qwen-image-3.0*` / `2.1*` 推荐不超过 **4500 tokens**；`qwen-image-2.0*` **硬上限 1300 tokens（超长自动截断）**。<br>如需生成 **RGBA 透明背景图**（**仅 `qwen-image-2.1-pro` / `2.1-turbo` 原生支持**），直接在 `text` 中描述（如“透明背景、贴纸、抠图、Alpha 通道”），模型自动决定输出带透明通道的 PNG，无需额外开关参数 |
| `content[].image` | `string` | 否 | 输入参考图（公网 HTTP/HTTPS URL、仅北京/新加坡可用的 `oss://` 临时地址配合 `X-DashScope-OssResourceResolve: enable`、或 Base64 `data:{MIME_type};base64,{base64_data}`）。不传为文生图（T2I），传入即进入图生图/编辑（I2I，多图按数组顺序编号）：<br>• `qwen-image-3.0` / `3.0-pro` / `2.0` / `2.0-pro`：支持 **1–3 张**<br>• `qwen-image-2.1-pro` / `2.1-turbo`：支持 **1–10 张**<br>• **图像格式与尺寸要求**：均支持 `JPG, JPEG, PNG, BMP, TIFF, WEBP, GIF`（**动图 `GIF` 仅提取第 1 帧参与推理**），单文件 **`≤ 10 MB`**；其中 **`qwen-image-3.0*` / `2.1*`** 要求宽高均在 **`[1, 8000]` px** 之间（超 `8000` px 报 `400`，官方推荐 `384–2048` px / 编辑指南建议 `384–3072` px）且长短边之比 **`≤ 10:1`**；**`qwen-image-2.0*`** 官方推荐宽高 **`384–3072` px** |

#### `parameters` 字段

| 参数名 | 类型 | 默认值 | 合法取值与模型差异 |
| :--- | :--- | :--- | :--- |
| `response_format` | `string` | `"url"` | 输出图像返回格式：`"url"`（返回 24h 临时签名 PNG URL）或 `"b64_json"`。<br>• **适用限制**：**`"b64_json"` 仅支持 `qwen-image-3.0*` 与 `2.1*` 的同步调用**（`qwen-image-2.0*` 不支持；异步接口设置 `response_format="b64_json"` 会导致任务失败并返回 `InvalidParameter`）<br>• **两套协议格式差异**：DashScope 原生同步在 `output.choices[].message.content[].image` 中返回带 MIME 前缀的 **Data URL**（`data:image/png;base64,...`）；OpenAI 兼容端点在 `data[].b64_json` 中返回**不含 `data:image/...;base64,` 前缀的纯 Base64 字符串** |
| `size` | `string` | 见右侧分代规则 | 原生协议用星号 `"宽*高"`（如 `"2048*2048"`；**OpenAI 兼容协议必须用小写字母 `x`** 如 `"2048x2048"`，或传字面量 `"auto"`——注意原生协议不支持 `"auto"` 字符串，欲自动推荐须直接省略 `size`）。<br>• **不传 `size` 时的默认行为差异**：`qwen-image-3.0*` / `2.1*` 由模型根据提示词（及参考图）**自动推荐最佳分辨率**；**`qwen-image-2.0*` 不支持自动语义推荐——纯文生图（T2I）固定默认 `"2048*2048"`，图生图/编辑（I2I）默认按最后一张输入图的宽高比缩放至约 `1024*1024`（100 万像素）等面积输出**<br>• **总像素范围**：T2I 与 I2I 均为 **`[512*512, 2048*2048]`**（即 262,144 至 4,194,304 px，原生 2K）<br>• **宽高比与 16 倍数对齐**：`3.0*` / `2.1*` 明确要求宽高比 **`[1:8, 8:1]`**；非 16 倍数会自动四舍五入至最接近的 16 倍数（如 `1033*1032` 实际输出 `1040*1024`）<br>• **常见推荐**：1:1 `2048*2048`/`1536*1536`/`1024*1024`；近似 16:9 `2688*1536`（精确 `7:4`）/`1280*720`；近似 9:16 `1536*2688`/`720*1280`；近似 4:3 `2368*1728`（精确 `37:27`）/`1280*960`；近似 3:4 `1728*2368`/`960*1280`；3:2 `1152*768`；2:3 `768*1152`；21:9 `1344*576` |
| `n` | `integer` | `1` | 输出图像数量，取值 **`1`–`6`**（必须传整型，传字符串如 `"1"` 会直接返回 `400` 错误） |
| `negative_prompt` | `string` | 空 | 反向提示词（中英文；`qwen-image-2.0*` 硬上限 **500 字符，超长自动截断**，`3.0*` 未设 500 字符截断上限）。<br>• **适用**：`qwen-image-3.0*`、`qwen-image-2.0*` 支持；**`qwen-image-2.1` 系列不支持独立 `negative_prompt` 参数**（需在正向提示词中描述排除项） |
| `prompt_extend` | `boolean` | `true` | 是否开启大模型智能提示词润色与扩写；严格字面控制时设为 `false` |
| `prompt_extend_mode` | `string` | `"direct"` | 提示词改写方式（适用 `qwen-image-3.0*`、`2.1*`）：<br>• `"direct"`：直接提示词增强（DPE），适用于大多数场景，T2I 与 I2I 均支持<br>• `"agent"`：智能体提示词增强（APE），改写更精细，**仅支持文生图（T2I）**，图生图（I2I）场景传入 `"agent"` 将直接返回 `400` 错误 |
| `enable_thinking` | `boolean` | `true` | 是否开启思考增强推理模式（适用 `qwen-image-3.0*`、`2.1*`）。**仅当 `prompt_extend=true` 时生效**，开启后提升构图与细节质量但增加耗时；适用于 Direct T2I、Direct I2I 与 Agent T2I（I2I Agent 不支持） |
| `seed` | `integer` | 随机 | 随机数种子，范围 `[0, 2147483647]` |
| `watermark` | `boolean` | `false` | 是否在右下角添加 AI 生成标识水印 |

> **OpenAI 兼容端点（`/compatible-mode/v1/images/generations`）关键差异**：
> 1. **参数全部顶层平铺**：无 `input` / `parameters` 嵌套；**直接发送裸 HTTP JSON 请求时**，`image`（单图字符串或多图字符串数组，**不可传 `null` 或空数组 `[]`**，否则报 `400`）、`negative_prompt`、`seed`、`prompt_extend`、`prompt_extend_mode`、`enable_thinking`、`watermark` **直接平铺在请求体顶层**；仅使用 OpenAI 官方 SDK（如 Python `client.images.generate(...)`）时才通过 `extra_body={...}` 传入扩展字段（若在北京/新加坡传入 `oss://` 临时地址，还须通过 `extra_headers={"X-DashScope-OssResourceResolve": "enable"}` 注入请求头）。
> 2. **不支持的端点与 OpenAI 字段**：图生图与编辑统一走 `/images/generations` 的 `image` 字段，**不存在 `/compatible-mode/v1/images/edits` 端点**；不支持 `multipart/form-data`、`mask`、异步调用、流式输出及 partial image；同时 **OpenAI 标准生图字段 `background`（如 `"transparent"` / `"opaque"`）、`quality`、`style`、`output_format` 在该兼容端点上均不受支持**（`qwen-image-2.1*` 透明背景仍须在 `prompt` 文本中直接描述，输出格式恒定为 PNG）。
> 3. **客户端超时与 `request_id` 位置**：官方建议在多图生成（`n > 1`）或高并发调用兼容端点时显式配置客户端 **`timeout ≥ 600s`**；输出格式固定为 **PNG**，响应体 JSON 内**不返回 `request_id`**，请求唯一标识通过 HTTP 响应头 **`x-request-id`** 返回（错误响应格式为 `{"error": {"message": "...", "type": "invalid_request_error", "param": null, "code": "InvalidParameter"}}`）。

#### 完整请求体 JSON 示例（`qwen-image-3.0-pro` 同步编辑/生图）
```json
{
  "model": "qwen-image-3.0-pro",
  "input": {
    "messages": [
      {
        "role": "user",
        "content": [
          { "image": "https://example.com/product.png" },
          { "text": "将产品置于极简白色大理石台面，完美保留瓶身中英文标签小字，午后暖调侧逆光商业静物摄影海报" }
        ]
      }
    ]
  },
  "parameters": {
    "response_format": "url",
    "size": "2048*2048",
    "n": 1,
    "negative_prompt": "模糊, 水印, 畸变文字",
    "prompt_extend": true,
    "prompt_extend_mode": "direct",
    "enable_thinking": true,
    "watermark": false
  }
}
```
> 注：若需直接生成**原生 RGBA 透明底贴纸 PNG**，请将 `"model"` 切换为 `"qwen-image-2.1-pro"` 或 `"qwen-image-2.1-turbo"`（同时移除 `2.1` 不支持的 `"negative_prompt"`），并在 `text` 中注明“输出透明背景贴纸风格”。

---

### 6.3.2 Qwen-Image 1.x 与 Qwen-Image-Edit 历史系列（迁移参考）

> **停服状态（2026-10-10 已正式下线 EoS）**：`qwen-image`、`qwen-image-plus`（`qwen-image-plus-2026-01-09`）、`qwen-image-max`（`qwen-image-max-2025-12-30`）、`qwen-image-edit`、`qwen-image-edit-plus`（`qwen-image-edit-plus-2025-12-15`、`qwen-image-edit-plus-2025-10-30`）、`qwen-image-edit-max`（`qwen-image-edit-max-2026-01-16`）均已于 **2026 年 10 月 10 日**正式停止推理服务。以下参数仅供存量代码审计与迁移至 `qwen-image-3.0*` / `2.1*` 参考：

| 模型 | 历史接口路径 | 历史 `input` 结构 | 历史 `size` 约束 | 历史 `n` | 其余 `parameters` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `qwen-image` / `qwen-image-plus` | `POST /api/v1/services/aigc/text2image/image-synthesis`（异步） | `prompt`、`negative_prompt` | 固定 5 档：`1328*1328` (1:1)、`1664*928` (16:9)、`928*1664` (9:16)、`1472*1140`/`1472*1104` (4:3)、`1140*1472`/`1104*1472` (3:4) | `1` | `prompt_extend` (`true`)、`watermark` (`false`)、`seed` |
| `qwen-image-max` | `POST /api/v1/services/aigc/multimodal-generation/generation`（同步） | `messages[].content[]` (`text`) | 同上固定 5 档（1328 基准） | `1` | `negative_prompt`、`prompt_extend`、`watermark`、`seed` |
| `qwen-image-edit` / `edit-plus` / `edit-max` | `POST /api/v1/services/aigc/multimodal-generation/generation`（同步） | `messages[].content[]`（1–3 张 `image` + 1 段 `text`） | `"宽*高"`，不填默认匹配输入图（多图以最后一张为准）比例 | `edit` 固定 `1`；`edit-plus`/`edit-max` 支持 `1`–`6` | `negative_prompt`、`prompt_extend`、`watermark`、`seed` |

---

### 6.3.3 造相 Z-Image：`z-image-turbo`

- **部署地域限制**：**仅支持华北2（北京 `cn-beijing`）与新加坡（`ap-southeast-1`）两地域**（注：国际站英文版原始文档误将北京专属域名印刷为 `ap-southeast-1`，实际北京地域必须使用 `cn-beijing` 域名；不支持 OpenAI 兼容 `/images/generations` 与异步接口，网关路由切勿回退至 `/v1/chat/completions`）。
- **接口路径**：`POST /api/v1/services/aigc/multimodal-generation/generation`（**纯同步**）
- **输入结构**：单轮 `input.messages`（`role: "user"`，`content: [{"text": "..."}]`，纯文生图）。

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `model` | 根 | `string` | 是 | — | 固定 `"z-image-turbo"` |
| `messages` | `input` | `array` | 是 | — | 仅支持单轮单条 `text` 提示词（中英双语，长度上限 **800 字符**，每个汉字/字母/数字/符号计 1 字符，超长自动截断） |
| `size` | `parameters` | `string` | 否 | `"1024*1536"` | 格式 `"宽*高"`，硬性总像素限制 **`[512*512, 2048*2048]`**（`262,144–4,194,304` px）。<br>• **官方三档推荐预设**：① `1024` 基准档：`1024*1024` (1:1)、`832*1248` (2:3)、`1248*832` (3:2)、`864*1152` (3:4)、`1152*864` (4:3)、`896*1152` (7:9)、`1152*896` (9:7)、`720*1280` (9:16)、`1280*720` (16:9)、`576*1344` (9:21)、`1344*576` (21:9)；② `1280` 基准档：`1280*1280` (1:1)、`1024*1536` (2:3 默认)、`1536*1024` (3:2)、`1104*1472` (3:4)、`1472*1104` (4:3)、`1120*1440` (7:9)、`1440*1120` (9:7)、`864*1536` (9:16)、`1536*864` (16:9)、`720*1680` (9:21)、`1680*720` (21:9)；③ `1536` 基准档：`1536*1536` (1:1)、`1296*1728` (3:4)、`1728*1296` (4:3)、`1152*2048` (9:16)、`2048*1152` (16:9)<br>• **校验防坑提示**：官方文档虽标称推荐区间 `[1024*1024, 1536*1536]`，但上述 `1024` 档非方形官方预设（最低 `576*1344` = `774,144` px）总像素低于 `1,048,576` px，客户端校验**切勿按 `≥ 1,048,576` px 拦截** |
| `prompt_extend` | `parameters` | `boolean` | 否 | **`false`** | **注意默认值、返回结构与计费差异！**<br>• `false`（默认）：不改写提示词，单价更低；**注意 `output.choices[0].message.content[]` 依然同时返回 `{"image": "..."}` 与原始 `{"text": "..."}` 两个元素**，且 **`message.reasoning_content` 仍返回为空字符串 `""`**（`usage` 中 Token 字段全为 `0`，无 `output_tokens_details`）<br>• `true`：大模型改写并执行深度思考，`content[]` 返回 `image` 与改写后的 `text`，响应额外填充非空 `message.reasoning_content` 与 `usage.output_tokens_details.reasoning_tokens`，**计费高于 `false`** |
| `seed` | `parameters` | `integer` | 否 | 随机 | 范围 `[0, 2147483647]` |

> 注：`z-image-turbo` 的 `parameters` **仅支持 `size`、`prompt_extend`、`seed` 三个参数**（不支持 `n`、`watermark`、`negative_prompt`、`response_format`、`thinking_mode`，推理思考链由 `prompt_extend: true` 触发）；固定单次生成 `1` 张 PNG 图像临时签名 URL。

---

### 6.3.4 通义万相 2.7 系列：`wan2.7-image-pro`、`wan2.7-image`

- **部署地域限制**：**仅支持华北2（北京 `cn-beijing`）与新加坡（`ap-southeast-1`）两地域**（两地域均同时支持同步与异步调用；**未在弗吉尼亚、法兰克福、东京、香港部署**）。
- **推荐同步接口**：`POST /api/v1/services/aigc/multimodal-generation/generation`（一次请求直接返回结果，官方推荐大多数场景使用）
- **异步接口**：`POST /api/v1/services/aigc/image-generation/generation`（Header 必带 `X-DashScope-Async: enable`，适用于长耗时或大批量任务）
- **输入结构**：单轮 `input.messages`（`role: "user"`，`content` 包含 `{"text": "..."}` 及可选最多 **9 张** `{"image": "..."}` 用于多图参考、编辑或组图）。
- **重要差异**：**不支持 `prompt_extend`**（由 `thinking_mode` 替代），且**不设独立 `negative_prompt` 参数**（需排除的元素请直接写入正向提示词并通过 `thinking_mode` 加强约束）；**标准版 `wan2.7-image` 除不支持纯文生图 `4K` 外，完整支持 0–9 张多图编辑、`bbox_list`、`color_palette` 与 `enable_sequential` 组图**（部分第三方中转站文档误标标准版仅支持文生图，属社区误传）。

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范与互斥约束 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `model` | 根 | `string` | 是 | — | `"wan2.7-image-pro"` 或 `"wan2.7-image"` |
| `messages` | `input` | `array` | 是 | — | 单轮多模态消息：<br>• `content[].text`：支持中英文，上限 **5000 字符**（每个汉字/字母/数字/符号计 1 字符，超长自动截断）<br>• `content[].image`：可选 **0–9 张**（公网 URL、北京/新加坡 `oss://` 临时地址配合 `X-DashScope-OssResourceResolve: enable`、或 Base64）；支持格式 `JPEG, JPG, PNG（不支持透明通道！）, BMP, WEBP`；宽高均在 **`[240, 8000]` px**，宽高比 `[1:8, 8:1]`，单文件 **`≤ 20 MB`** |
| `size` | `parameters` | `string` | 否 | `"2K"` | 支持档位预设或自定义 `"宽*高"`（**两者不可混用**，宽高比 **`[1:8, 8:1]`**）：<br>1. **档位预设（推荐）**：`wan2.7-image-pro` 支持 `"1K"`、`"2K"`（默认）、**`"4K"`**（**`"4K"` 仅限无输入图且 `enable_sequential=false` 的纯文生图**）；`wan2.7-image` 仅支持 `"1K"`、`"2K"`（不支持 `"4K"`）。**档位输出比例与跨代差异**：无输入图时默认输出 `1:1` 正方形（**注意 `wan2.7` 的 `"1K"` 基准约为 `1024*1024`，有别于 `wan2.6-image` `"1K"` 的 `1280*1280`**；`"2K"` / `"4K"` 约为 `2048*2048` / `4096*4096`）；有输入图时输出宽高比跟随输入图（多图取最后一张）并缩放至所选档位<br>2. **自定义 `"宽*高"`**：`wan2.7-image-pro` 纯文生图总像素范围为 **`[768*768, 4096*4096]`**（589,824 至 16,777,216 px）；编辑/多图/组图及 `wan2.7-image` 全场景总像素范围为 **`[768*768, 2048*2048]`**（589,824 至 4,194,304 px）<br>3. **输出像素非严格 16 倍数**：`wan2.7` 实际生成宽高允许在目标总像素与比例附近有轻微偏差，**不保证严格为 16 的倍数**（如实测返回 `"2985*1405"`） |
| `enable_sequential` | `parameters` | `boolean` | 否 | `false` | 组图/序列连贯生成开关（如绘本、分镜、系列海报）。<br>**互斥约束**：设为 `true` 时，**`color_palette` 不可用**（`thinking_mode` 自动忽略不生效），且最高仅支持 `2K` |
| `thinking_mode` | `parameters` | `boolean` | 否 | `true` | 开启前向深度思考推理，显著提升复杂构图、文字渲染与指令遵循（增加少量耗时）。<br>**生效条件**：仅当 `enable_sequential=false` **且** 无输入图片（纯文生图）时生效；传入输入图片或开启 `enable_sequential=true` 时**服务端自动静默忽略该参数**（无需手动改传 `false`，不抛互斥错误） |
| `n` | `parameters` | `integer` | 否 | 非组图 `1`；组图 `12` | • `enable_sequential=false`：单次生成候选数量，取值范围 **`1`–`4`**（按成功张数计费）<br>• `enable_sequential=true`：最大组图张数，取值范围 **`1`–`12`**（默认 `12`，模型自主决定实际张数且不超过 `n`） |
| `color_palette` | `parameters` | `array[object]` | 否 | — | 品牌色 / 自定义配色方案（**仅 `enable_sequential=false` 可用，纯文生图与带参考图的图像编辑均支持**）。<br>• 数组长度：**3–10 种颜色**（官方推荐 8 种）<br>• 单项字段：`{"hex": "#1F3A5F", "ratio": "50.00%"}`（`ratio` 精确到小数点后两位，所有颜色百分比总和**必须严格等于 `100.00%`**） |
| `bbox_list` | `parameters` | `array[array[array[int]]]` | 否 | — | 交互式局部框选编辑坐标（3 维整型数组）。<br>• 外层长度**必须与输入图片数量一一对应**；无需框选的图传空数组 `[]`<br>• 单张图最多传入 **2 个边界框**<br>• 坐标格式：`[x1, y1, x2, y2]`（**原图绝对像素坐标**，左上角原点 `(0, 0)`；若串联 `qwen3.6-plus` 等 VLM 自动检测框，须先将 VLM 输出的 `[0, 999]` 归一化坐标按 `int(v / 1000 * 原图宽或高)` 换算为绝对像素）<br>• 示例（3 张输入图）：`[[[0,0,12,12],[25,25,100,100]], [], [[10,10,50,50]]]` |
| `seed` | `parameters` | `integer` | 否 | 随机 | 范围 `[0, 2147483647]` |
| `watermark` | `parameters` | `boolean` | 否 | `false` | 是否在图片右下角添加“AI 生成”标识水印 |

#### 完整请求体 JSON 示例（`wan2.7-image-pro` 异步 `image-generation/generation`，需带头 `X-DashScope-Async: enable`）
```json
{
  "model": "wan2.7-image-pro",
  "input": {
    "messages": [
      {
        "role": "user",
        "content": [
          { "text": "科技发布会主视觉海报，中央醒目标题“2026 AI SUMMIT”，建筑几何构图与深蓝金色光影" }
        ]
      }
    ]
  },
  "parameters": {
    "size": "4K",
    "n": 1,
    "thinking_mode": true,
    "color_palette": [
      { "hex": "#0B1D3A", "ratio": "55.00%" },
      { "hex": "#D4AF37", "ratio": "25.00%" },
      { "hex": "#F5F7FA", "ratio": "20.00%" }
    ],
    "watermark": false
  }
}
```

---

### 6.3.5 通义万相 2.6 系列：`wan2.6-image`、`wan2.6-t2i`

> **退市过渡期提示**：`wan2.6-image` 与 `wan2.6-t2i` 已列入百炼计划下线清单（启动下线公告起即停止新客开通并阶梯下调默认限流；`2026-12-30` 停止新购 EoM；`2027-03-01` 正式停止服务 EoS），新接入业务建议优先采用 `wan2.7-image` / `wan2.7-image-pro`（注意 `wan2.7` 仅部署于北京与新加坡）。

- **同步接口**：`POST /api/v1/services/aigc/multimodal-generation/generation`（支持北京、新加坡、弗吉尼亚；**注意：`wan2.6-image` 开启 `enable_interleave: true` 图文混排走同步端点时，仅支持流式输出，必须同时传入请求头 `X-DashScope-Sse: enable` 与请求体 `"parameters": {"stream": true}`**，缺一报错！）
- **异步接口**：`POST /api/v1/services/aigc/image-generation/generation`（Header 必带 `X-DashScope-Async: enable`；**`wan2.6-image` 与 `wan2.6-t2i` 均支持异步调用**，覆盖北京、新加坡、弗吉尼亚、法兰克福，其中**法兰克福 `eu-central-1` 仅支持异步**）

#### ① `wan2.6-image` 全量参数

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `model` | 根 | `string` | 是 | — | `"wan2.6-image"` |
| `messages` | `input` | `array` | 是 | — | `role: "user"`，`content` 含 `text`（中英文，**上限 `2000` 字符**）与 `image`（公网 URL、Base64，或仅北京/新加坡可用的 `oss://` 临时地址配合 `X-DashScope-OssResourceResolve: enable`）：<br>• `enable_interleave=false`（编辑模式）：**必填 1–4 张**输入图<br>• `enable_interleave=true`（图文混排）：**0 张（纯文）或最多 1 张**输入图<br>• **输入图像硬性要求**：支持 `JPEG, JPG, PNG（不支持透明通道！）, BMP, WEBP`；宽高均在 **`[240, 8000]` px**，单文件 **`≤ 10 MB`** |
| `enable_interleave` | `parameters` | `boolean` | 否 | `false` | 模式切换开关：<br>• `false`：图像编辑 / 多图创意融合 / 主体一致性模式<br>• `true`：图文混排输出模式 |
| `stream` | `parameters` | `boolean` | 条件必填 | `false` | **同步端点 + `enable_interleave=true` 时必须显式设为 `true`**，且请求头必须同时携带 `X-DashScope-Sse: enable`；`enable_interleave=false` 或调用异步端点时不支持流式（不传或设 `false`） |
| `n` | `parameters` | `integer` | 否 | 编辑模式 **`4`**；混排模式 `1` | • `enable_interleave=false`：取值 **`1`–`4`**（**默认为 `4`，按张计费，测试建议显式设 `1`**）<br>• `enable_interleave=true`：**必须固定为 `1`**，传其他值会报错 |
| `max_images` | `parameters` | `integer` | 否 | `5` | 仅 `enable_interleave=true` 时生效，限制单次图文混排输出的最大插图数，取值 **`1`–`5`**（默认 `5`） |
| `size` | `parameters` | `string` | 否 | 编辑 `"1K"`；混排见右 | 随 `enable_interleave` 严格区分上限（两种模式的输出宽高均自动四舍五入对齐至 **16 的整数倍**）：<br>• **`enable_interleave=false`（编辑模式）**：支持档位 `"1K"`（默认，约 `1280*1280`）或 `"2K"`（约 `2048*2048`，比例跟随最后一张输入图），或自定义 `"宽*高"` 总像素 **`[768*768, 2048*2048]`**，宽高比 **`[1:4, 4:1]`**<br>• **`enable_interleave=true`（图文混排）**：**不支持 `"1K"` / `"2K"` 字符串档位**！仅支持省略 `size` 或传自定义 `"宽*高"`（总像素严格限制为 **`[768*768, 1280*1280]`**，宽高比 **`[1:4, 4:1]`**）；不传时若无输入图默认 `1280*1280`，若有输入图且 `≤ 1280*1280` 保持原图尺寸，超过则等比缩放至接近 `1280*1280` |
| `negative_prompt` | `parameters` | `string` | 否 | 空 | 反向提示词（**上限 `500` 字符**） |
| `prompt_extend` | `parameters` | `boolean` | 否 | `true` | 是否开启提示词智能改写（**仅 `enable_interleave=false` 图像编辑模式生效**） |
| `seed` | `parameters` | `integer` | 否 | 随机 | `[0, 2147483647]` |
| `watermark` | `parameters` | `boolean` | 否 | `false` | 是否添加右下角“AI生成”水印 |

#### ② `wan2.6-t2i` 全量参数

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `model` | 根 | `string` | 是 | — | `"wan2.6-t2i"` |
| `messages` | `input` | `array` | 是 | — | 仅单轮，`role: "user"`，`content` 含且仅含 1 个 `{"text": "..."}`（支持中英文，上限 **2100 字符**） |
| `size` | `parameters` | `string` | 否 | `"1280*1280"` | `"宽*高"`，标称 1:1 基准为 `1280*1280`、上限 `1440*1440`（约 207 万像素），宽高比 **`[1:4, 4:1]`**；非方形官方推荐尺寸如 `1696*960`（1,628,160 px）、`960*1696`、`1104*1472`（1,625,088 px）落在约 **1.62M–2.07M px** 区间（客户端校验切勿按严格 `≥ 1280*1280` 机械拦截官方推荐尺寸） |
| `n` | `parameters` | `integer` | 否 | **`4`** | 生成图像张数，取值范围 **`1`–`4`**（**注意：官方默认值为 `4` 且按实际成功张数计费，单图调用务必显式传 `"n": 1`！**） |
| `negative_prompt` | `parameters` | `string` | 否 | 空 | 反向提示词（上限 500 字符） |
| `prompt_extend` | `parameters` | `boolean` | 否 | `true` | 是否开启智能提示词改写 |
| `seed` | `parameters` | `integer` | 否 | 随机 | `[0, 2147483647]` |
| `watermark` | `parameters` | `boolean` | 否 | `false` | 是否添加右下角“AI生成”水印 |

---

### 6.3.6 通义万相 2.5 / 2.2 / 2.1 / 2.0 经典异步文生图与图生图

> **生命周期提示**：除 `wan2.2-t2i-flash` 外，`wan2.5-t2i-preview`、`wan2.5-i2i-preview`、`wan2.2-t2i-plus`、`wanx2.1-t2i-*`（新加坡为 `wan2.1-t2i-*`）、`wanx2.0-t2i-turbo` 均定于 **`2027-03-01` 正式停服（EoS）**（其中正式版模型设 `2026-12-30` EoM；**`wan2.5-t2i-preview` 与 `wan2.5-i2i-preview` 为预览版，无 EoM 阶段**）。

#### ① 经典异步文生图（`wan2.5-t2i-preview`、`wan2.2-t2i-flash`、`wan2.2-t2i-plus`、北京 `wanx2.1-t2i-turbo` / `wanx2.1-t2i-plus`、新加坡 `wan2.1-t2i-turbo` / `wan2.1-t2i-plus`、`wanx2.0-t2i-turbo`）
- **接口路径与地域**：`POST /api/v1/services/aigc/text2image/image-synthesis`（Header 必带 `X-DashScope-Async: enable`；`2.5`、`2.2`、`2.1` 支持北京与新加坡，**`wanx2.0-t2i-turbo` 仅支持北京 `cn-beijing`**；**注意 2.1 系列在新加坡 `ap-southeast-1` 的 Model ID 去掉字母 `x`，必须传 `wan2.1-t2i-plus` / `wan2.1-t2i-turbo`**）

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `prompt` | `input` | `string` | 是 | — | 正向提示词（中英文）：`wan2.5-t2i-preview` 上限 **2000 字符**；`wan2.2-*` / `wanx2.1-*`（`wan2.1-*`）上限 **500 字符**；`wanx2.0-t2i-turbo` 上限 **800 字符** |
| `negative_prompt` | `input` | `string` | 否 | 空 | 反向提示词（上限 **500 字符**） |
| `size` | `parameters` | `string` | 否 | 2.5 默认 `1280*1280`；≤2.2 默认 `1024*1024` | • **`wan2.5-t2i-preview`**：标称 1:1 基准 `1280*1280` 至上限 `1440*1440`（约 207 万像素），宽高比 **`[1:4, 4:1]`**（支持超长/超宽如 `768*2700`）；官方推荐 `1280*1280`、`1104*1472`（1.625 MP）、`1472*1104`、`960*1696`（1.628 MP）、`1696*960`（实际常用范围约 **1.62M–2.07M px**，勿机械按严格 `≥ 1,638,400` 拦截）<br>• **`wan2.2-t2i-*` / `wanx2.1-t2i-*`（`wan2.1-t2i-*`）/ `wanx2.0-t2i-turbo`**：宽和高单边均需在 **`[512, 1440]`** 之间，最大总像素 **`1440*1440`**（约 207 万像素，单边超 1440 报错） |
| `n` | `parameters` | `integer` | 否 | `4` | 单次生成数量，取值 **`1`–`4`**（按张计费，测试建议设 `1`） |
| `prompt_extend` | `parameters` | `boolean` | 否 | `true` | 开启 LLM 提示词自动扩写（会增加数秒耗时，结果中返回 `orig_prompt` 与 `actual_prompt`；若扩写词意外触发 `IPInfringementSuspect` 版权拦截，可设为 `false` 重试） |
| `watermark` | `parameters` | `boolean` | 否 | `false` | 是否添加右下角 AI 标识水印 |
| `seed` | `parameters` | `integer` | 否 | 随机 | `[0, 2147483647]` |

#### ② 异步多图编辑：`wan2.5-i2i-preview`
- **接口路径与地域**：`POST /api/v1/services/aigc/image2image/image-synthesis`（Header 必带 `X-DashScope-Async: enable`；仅支持北京 `cn-beijing` 与新加坡 `ap-southeast-1`）

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `prompt` | `input` | `string` | 是 | — | 编辑/融合指令提示词（上限 **2000 字符**） |
| `negative_prompt` | `input` | `string` | 否 | 空 | 反向提示词（上限 **500 字符**） |
| `images` | `input` | `array[string]` | 是 | — | 参考图像公网 URL、`oss://` 临时地址（需带 `X-DashScope-OssResourceResolve: enable`）或 Base64 字符串数组，支持 **`1`–`3` 张**；支持格式 `JPEG, JPG, PNG（不支持透明通道）, BMP, WEBP`，宽高 **`[384, 5000]` px**，宽高比 **`[1:4, 4:1]`**，单文件 **`≤ 10 MB`** |
| `size` | `parameters` | `string` | 否 | 约 `1280*1280`（跟随输入图比例） | 总像素 **`[768*768, 1280*1280]`**，宽高比 **`[1:4, 4:1]`**。<br>不传时：单图跟随输入图比例，多图跟随**最后一张**输入图比例。<br>推荐：`1280*1280`、`1024*1024`、`800*1200`、`1200*800`、`960*1280`、`1280*960`、`720*1280`、`1280*720`、`1344*576` |
| `n` | `parameters` | `integer` | 否 | **`4`** | 生成张数，取值范围 **`1`–`4`**（**4 倍计费预警：官方默认值为 `4` 且按实际成功张数计费，单图编辑务必显式传 `"n": 1`！**） |
| `prompt_extend` | `parameters` | `boolean` | 否 | `true` | 是否开启智能提示词改写 |
| `watermark` | `parameters` | `boolean` | 否 | `false` | 是否添加水印 |
| `seed` | `parameters` | `integer` | 否 | 随机 | `[0, 2147483647]`（当指定 `seed` 且 `n > 1` 时，各张子图依次使用递增序列 `seed, seed+1, ..., seed+n-1`） |

---

### 6.3.7 通用功能化图像编辑：`wanx2.1-imageedit`

- **接口路径**：`POST /api/v1/services/aigc/image2image/image-synthesis`（Header 必带 `X-DashScope-Async: enable`；**仅支持华北2（北京 `cn-beijing`）地域**）

#### `input` 字段

| 参数名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `function` | `string` | 是 | 10 种编辑功能枚举（详见下表） |
| `prompt` | `string` | 是 | 编辑指令或风格描述（上限 **800 字符**；**注意在全部 10 种 `function` 模式下均为无条件必填**，包括 `remove_watermark`、`super_resolution`、`colorization`、`expand` 等模式亦须传入非空描述） |
| `base_image_url` | `string` | 是 | 原图地址：支持公网 HTTP/HTTPS URL（**URL 中不能包含中文字符**）、`oss://` 临时地址（需带头 `X-DashScope-OssResourceResolve: enable`）或 Base64 `data:image/...`；支持格式 **`JPG, JPEG, PNG, BMP, TIFF, WEBP`**，宽高均需在 **`[512, 4096]` px**、单文件 **`≤ 10 MB`**（本地 `file://` 路径仅限官方 DashScope SDK 自动转传临时 OSS） |
| `mask_image_url` | `string` | 条件必填 | **仅 `function="description_edit_with_mask"` 时必填**，黑白遮罩图地址（格式同上支持 `JPG, JPEG, PNG, BMP, TIFF, WEBP`，**分辨率须与 `base_image_url` 完全一致**，`≤ 10 MB`，URL 禁含中文；待重绘区必须为纯白 `RGB(255,255,255)`，保留区为纯黑 `RGB(0,0,0)`） |

#### `input.function` 全部 10 个枚举值

| 枚举值 | 中文功能名 | 核心说明与专属 `parameters` |
| :--- | :--- | :--- |
| `stylization_all` | 全局风格化 | 整图风格迁移（**仅内置 2 种风格：法国绘本风格、金箔艺术风格**）；配合 `strength` |
| `stylization_local` | 局部风格化 | 局部区域迁移（内置冰雕、云朵、花灯、木板、青花瓷、毛茸茸、毛线、气球 8 种风格） |
| `description_edit` | 指令编辑 | 纯文本指令修改整图属性（如换衣、改色调、增删物体）；配合 `strength` |
| `description_edit_with_mask` | 局部重绘 | 必须配合 `mask_image_url` 对遮罩区精准增删改 |
| `remove_watermark` | 去文字水印 | 自动去除画面中的中英文文字及水印 |
| `expand` | 扩图（Outpainting） | 四方向外扩画面；配合 `top_scale`、`bottom_scale`、`left_scale`、`right_scale` |
| `super_resolution` | 图像超分 | 清晰度增强与 1–4 倍分辨率放大；配合 `upscale_factor` |
| `colorization` | 图像上色 | 黑白/灰度图及老照片智能上色 |
| `doodle` | 线稿生图 | 线稿提取或直接按涂鸦/线稿上色成图；配合 `is_sketch` |
| `control_cartoon_feature` | 参考卡通形象生图 | 保持输入卡通角色特征并按提示词生成新动作/场景 |

#### `parameters` 字段

| 参数名 | 类型 | 默认值 | 合法范围与适用 `function` |
| :--- | :--- | :--- | :--- |
| `n` | `integer` | `1` | `1`–`4`（通用） |
| `seed` | `integer` | 随机 | `[0, 2147483647]`（通用） |
| `watermark` | `boolean` | `false` | 是否加水印（通用） |
| `strength` | `float` | `0.5` | `[0.0, 1.0]`，适用于 **`stylization_all` 与 `description_edit`**；越接近 `0` 越保留原图，越接近 `1` 改动幅度越大 |
| `top_scale` / `bottom_scale` / `left_scale` / `right_scale` | `float` | `1.0` | 各方向扩图倍率，范围 **`[1.0, 2.0]`**，适用于 `expand`（`1.0` 为不外扩；超出 `1.0` 的部分为该侧相对原边长增加的比例，例如 `top_scale=1.5` 且 `bottom_scale=1.5` 时，上下各外扩 `0.5×` 原高，最终总高度为原图的 **`2.0` 倍**而非 1.5 倍） |
| `upscale_factor` | `integer` | `1` | 范围 **`1`–`4`**，适用于 `super_resolution`（`1` 为原分辨率画质增强，`2`–`4` 为倍率放大） |
| `is_sketch` | `boolean` | `false` | 适用于 `doodle`：`false` 表示输入普通 RGB 图先提取线稿再生成；`true` 表示输入本身即为线稿/涂鸦直接成图 |

> **注**：`sketch_weight`（整型 `0`–`10`，默认 `10`）不属于 `wanx2.1-imageedit`，而是**独立的旧版涂鸦作画专模 `wanx-sketch-to-image-lite`**（定于 `2027-03-01` EoS）在 `/api/v1/services/aigc/image2image/image-synthesis` 下的线稿约束权重参数。

---

### 6.3.8 通义万相初代：`wanx-v1`

- **接口路径**：`POST /api/v1/services/aigc/text2image/image-synthesis`（Header 必带 `X-DashScope-Async: enable`；**仅支持北京地域，定于 `2027-03-01` 正式下线 EoS**，官方建议迁移至 `wan2.7-image*`）

| 参数名 | 层级 | 类型 | 必填 | 默认值 | 合法取值与说明 |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `prompt` | `input` | `string` | 是 | — | 正向提示词（中英文，上限 **800 字符**） |
| `negative_prompt` | `input` | `string` | 否 | 空 | 反向提示词（上限 500 字符） |
| `ref_img` | `input` | `string` | 否 | — | 垫图/参考图 URL（支持 JPG/JPEG/PNG/BMP/TIFF/WEBP，尺寸 `[256*256, 4096*4096]`，`≤ 10 MB`，URL 禁含中文；注：官方 curl 示例曾误写为 `ref_image`，真实生效字段名为 **`ref_img`**） |
| `style` | `parameters` | `string` | 否 | `"<auto>"` | 10 种预设风格标签：`"<auto>"`、`"<photography>"`、`"<portrait>"`、`"<3d cartoon>"`、`"<anime>"`、`"<oil painting>"`、`"<watercolor>"`、`"<sketch>"`、`"<chinese painting>"`、`"<flat illustration>"` |
| `size` | `parameters` | `string` | 否 | `"1024*1024"` | 固定 4 种合法值：`"1024*1024"`、`"720*1280"`、`"1280*720"`、`"768*1152"` |
| `n` | `parameters` | `integer` | 否 | `4` | `1`–`4` |
| `seed` | `parameters` | `integer` | 否 | 随机 | `[0, 2147483647]`（当指定 `seed` 且 `n > 1` 时，各张子图依次使用 `seed, seed+1, ..., seed+n-1`） |
| `ref_strength` | `parameters` | `float` | 否 | —（官方未注明） | 参考图相似度，范围 **`[0.0, 1.0]`**（越大越接近 `ref_img`） |
| `ref_mode` | `parameters` | `string` | 否 | `"repaint"` | 枚举：`"repaint"`（按内容重绘）或 `"refonly"`（仅参考风格） |

> 注：`wanx-v1` 不支持 `prompt_extend` 与 `watermark` 参数，其异步结果 `output.results[]` 单项仅返回 `{"url": "..."}`。

---

### 6.3.9 千问图像翻译专模：`qwen-mt-image-2.0`

- **接口路径**：`POST {BaseURL}/api/v1/services/aigc/image2image/image-synthesis`（覆盖 `cn-beijing` 与 `ap-southeast-1`，限流 **`60 RPM`**，同步并发不限 / 异步并发上限 `2`；接替定于 `2027-03-01` 停服且仅限北京/仅支持中英中转/仅支持异步/`1 RPS` 的初代 `qwen-mt-image`）。
- **同步 / 异步双模唯一特例**：**不传 `X-DashScope-Async` 请求头时执行同步调用**（直接返回翻译后的原尺寸 JPG URL）；传入 `X-DashScope-Async: enable` 时切换为异步任务调用（通过 `GET /api/v1/tasks/{task_id}` 轮询）。

| 字段路径 | 类型 | 必填 | 默认值 | 详细规范 |
| :--- | :--- | :---: | :--- | :--- |
| `model` | `string` | 是 | — | `"qwen-mt-image-2.0"` |
| `input.image_url` | `string` | 是 | — | 待翻译图片公网 HTTP/HTTPS URL（**不支持 Base64 直传**；**URL 禁含中文字符**；本地文件可经北京/新加坡临时上传接口获取 `oss://` 地址，并**必须配合请求头 `X-DashScope-OssResourceResolve: enable`**）。支持 `JPG, JPEG, PNG, BMP, PNM, PPM, TIFF, WEBP`；宽高均在 **`[15, 8192]` px**，宽高比 **`[1:10, 10:1]`**，单文件 **`≤ 100 MB`** |
| `input.source_lang` | `string` | 是 | — | 源语种（支持中、英、日、韩、法、西、德、俄、阿、泰、越等 **55 个语种任意互译**，传语种全称、语种编码或 `"auto"` 自动检测，大小写不敏感；不可与 `target_lang` 相同；**注意 `2.0` 语种表中将中文全称细分为 `"Simplified Chinese"`/`"zh"` 与 `"Traditional Chinese"`/`"zh-tw"`**） |
| `input.target_lang` | `string` | 是 | — | 目标语种（55 语种全称或编码，大小写不敏感，**不支持 `"auto"`**，不可与 `source_lang` 相同） |
| `input.ext.domainHint` | `string` | 否 | — | 领域与译文风格提示（**当前仅支持英文描述**，建议不超过 200 个英文单词，如电商详情、客服对话语气等） |
| `input.ext.sensitives` | `array[string]` | 否 | — | 敏感词/免译词列表（**大小写敏感、完全匹配**，支持源语种或目标语种词汇，命中文本在翻译前过滤保留，建议单次 `≤ 50` 个） |
| `input.ext.terminologies` | `array[object]` | 否 | — | 术语干预词表，单项结构 `{"src": "源语种术语", "tgt": "目标语种译文"}`（`src` 与 `tgt` 均为必填，且语种须分别与 `source_lang`、`target_lang` 一致） |
| `input.ext.config.imageSegment` | `boolean` | 否 | `false` | 图像主体分割开关：设为 `true` 时自动识别并**跳过人物、商品、Logo 等前景主体上的文字**不予翻译；`false` 翻译全图文字（兼容旧参数名 `skipImgSegment`，新接入统一用 `imageSegment`；注意官方 FAQ 曾误写为 `imgSegment`，勿照搬） |

- **返回结构与无文字图片照常计费陷阱**：
  - 正常翻译响应（同步直返与异步轮询 `SUCCEEDED` 均返回 `output.image_url`）：`{"output": {"image_url": "https://...jpg?Expires=..."}, "usage": {"image_count": 1}, "request_id": "..."}`（输出固定为与原图等宽高的 **JPG**，URL 有效期 24 小时，部分返回 `http://` 协议头）。
  - **无文字图片计费警示**：当输入图片中**未检测到任何可翻译文字**（或开启 `imageSegment=true` 后除前景主体外无背景文字）时，任务**不会报错失败，依然返回 `SUCCEEDED` 并正常按 `image_count: 1` 扣费**，同时在 `output` 内额外返回 `"message": "No text detected for translation"`（`output.image_url` 返回未翻译结果图）。批量流水线建议前置轻量文字检测以规避空跑计费。

---

### 6.3.10 百炼托管第三方商业图像模型（可灵 `kling/*` 与生数 `vidu/*`）

百炼在新版统一图像异步端点 `POST {BaseURL}/api/v1/services/aigc/image-generation/generation`（**必须携带请求头 `X-DashScope-Async: enable`**，通过 `GET /api/v1/tasks/{task_id}` 轮询，结果均位于 `output.choices[0].message.content[]`）上托管了 **13 款**现役第三方商业图像模型（限流按**单百炼 API Key** 独立统计）：

#### ① 可灵（Kling，`kling/*` 共 4 款，仅限 `cn-beijing`，单模型 `300 RPM`，**单 API Key 下跨 4 款生图 + 5 款视频共 9 模型共享 `10` 并发**，结果返回快手 CDN `https://p4-fdl.klingai.com/...` PNG，**有效期 30 天**）

| 模型 ID | `content[].text` 上限 | 参考图 `content[].image` 与主体库 `input.element_list` | `parameters` 核心参数与约束（**注意 `resolution` 的 `k` 必须小写！**） |
| :--- | :--- | :--- | :--- |
| `kling/kling-v4-image-generation` | 纯英文 `≤ 50,000` 字符；非英文 `≤ 21,000` 字符（混排满足 `en/50000 + non_en/21000 ≤ 1`） | 参考图（公网 HTTP/HTTPS URL，`JPG/JPEG/PNG`，宽高 `≥ 300` px，比例 `2:5~5:2`，**`≤ 30 MB`**）+ 官方预设多图主体 `element_list: [{"element_id": 123}]`（不支持视频主体）**总数 `≤ 10`**；提示词内用 **`<<<image_1>>>`** / **`<<<element_1>>>`** 指代；**严禁传 `content[].image_type`** | • `resolution`：**`"2k"`**（默认）\| `"4k"` \| `"8k"`<br>• `aspect_ratio`：9 档——**`"auto"`（默认）**、`"9:16"`、`"2:3"`、`"3:4"`、`"1:1"`、`"4:3"`、`"3:2"`、`"16:9"`、`"21:9"`<br>• `result_type`：`"single"`（默认，配合 `n: 1–9` 默认 `1`）\| `"series"`（连贯组图，配合 `series_amount` 默认 `4`，支持 **`2–10`** 或 **`"auto"`** 自动选 2–9 张）<br>• `watermark`：默认 `false`（**设为 `true` 时不覆盖 `image`，而是在同一 `content[]` 对象内额外返回 `"watermark_image"` URL**） |
| `kling/kling-v3-omni-image-generation` | `≤ 2500` 字符 | 参考图（公网 URL，`JPG/JPEG/PNG` **无透明通道**，宽高 `[300, 8000]` px，比例 `1:2.5~2.5:1`，**`≤ 10 MB`**）+ `element_list` **总数 `≤ 10`**（`<<<image_1>>>` / `<<<element_1>>>` 指代；禁传 `image_type`） | • `resolution`：**`"1k"`**（默认）\| `"2k"` \| `"4k"`<br>• `aspect_ratio`：仅 3 档——**`"16:9"`（默认）**、`"9:16"`、`"1:1"`（不支持 `"auto"`）<br>• `result_type`：`"single"`（默认，`n: 1–9`）\| `"series"`（配合 `series_amount` 默认 `4`，仅支持整型 **`2–9`**，不支持 `10` 与 `"auto"`）<br>• `watermark`：默认 `false`（`true` 时额外返回 `watermark_image`） |
| `kling/kling-v3-image-generation` | `≤ 2500` 字符 | **仅支持 `0–1` 张**参考图（不支持多图与 `element_list`；`JPG/JPEG/PNG` 无透明通道，`[300, 8000]` px，`1:2.5~2.5:1`，`≤ 10 MB`；禁传 `image_type`） | • `resolution`：**`"1k"`**（默认）\| `"2k"`<br>• `aspect_ratio`：仅 3 档——`"16:9"`（默认）、`"9:16"`、`"1:1"`<br>• 不支持 `result_type` / `series_amount`；`n`：`1–9`（默认 `1`）；`watermark`：默认 `false`（`true` 时额外返回 `watermark_image`） |
| `kling/kling-v4-long-image-generation` | 纯英文 `≤ 166,000` 字符；非英文 `≤ 71,000` 字符（混排 `en/166000 + non_en/71000 ≤ 1`） | **严禁传 `input.element_list`（报 `InvalidParameter`）**；参考图支持公网 URL **或 Base64**（`JPG/JPEG/PNG`，宽高 `≥ 300` px，`2:5~5:2`，`≤ 30 MB`），**随 `skill` 执行强互斥约束**：<br>• `skill="ecommerce"`：**必传 `1–3` 张**商品图，且**严禁传 `content[].image_type`**<br>• `skill="webpage"`：可选 **`0–2` 张**参考图（至多 1 张 `"style"` + 1 张 `"subject"`），**凡传图必为每项指定 `image_type`（`"style"` 或 `"subject"`）** | `parameters` 必填对象（单次输出 1 张完整长图，`n` 仅允许 `1`，`aspect_ratio` / `result_type` 不生效）：<br>• **`skill`（必填）**：`"ecommerce"`（电商商品详情长图）\| `"webpage"`（网页 UI 设计长图）<br>• `length`：`"short"`（约 2–5 模块）\| `"medium"`（默认，约 6–10 模块）\| `"long"`（约 11–18 模块）——**仅 `skill="ecommerce"` 时生效**<br>• `resolution`：`"1k"`（默认）\| `"2k"`；`watermark`：默认 `false`（`true` 时额外返回 `watermark_image`） |

#### ② 生数（Vidu，`vidu/*` 共 9 款，全量覆盖 `cn-beijing`，单模型 `300 RPM`，**单 API Key 下全系 Vidu 生图共享 `5` 并发**，结果图片 URL 有效期 24 小时）

> **Vidu 全系输入参考图通用要求**：`content[].image` 接收公网 HTTP/HTTPS URL，格式 `PNG, JPG, WEBP`，单图宽高比 `1:4~4:1`，单次请求**所有输入参考图总大小 `≤ 50 MB`**。

- **`vidu/vidu-i2.5-fos_reference2image` & `vidu/vidu-i2.5-solis_reference2image`（Vidu i2.5 双旗舰，两款 API 参数完全一致）**：
  - `input.messages[0].content[]`：`text` 上限 **`32,000` 字符**；`image` 可选 **`0–16` 张**参考图。
  - `parameters`：
    - `size`：不传或传 `"auto"` 由模型自动决定；自定义 `"W*H"`（分隔符 `*`/`x`/`×` 等价）须同时满足**宽高均为 16 的倍数、最长边 `≤ 3840` px、宽高比 `1:3~3:1`、总像素 `[655360, 8294400]` px**（如 `1088*720`～`3840*2160`）。
    - `n`：**`1`–`10`**（不传或传 `0` 均按 `1` 处理）；`quality`（大小写不敏感）：`"auto"`（默认）| `"Lite"` | `"Std"` | `"Pro"` | `"Prime"` | `"Ultra"`。
    - `background`：`"auto"`（默认）| `"opaque"` | `"transparent"`（原生透明底，需配合 `png` 或 `webp`）；`output_format`：`"png"`（默认）| `"jpeg"` | `"webp"`。
    - `mask`：`{"image": "https://..."}`（局部重绘遮罩图 URL，仅在带参考图的编辑任务中生效）；`seed`（`[0, 2147483647]`，`0` 表示随机）；`watermark`（默认 `false`，最终是否加水印还受租户级合规策略约束）。
- **`vidu/viduq3.1-fast_reference2image`**：支持 `0–14` 张参考图（`text ≤ 5000` 字符），固定 `n: 1`（建议显式传 `"n": 1`），`seed` 不生效；**尺寸二选一必填约束**：**必须在 `resolution`（注意大写 `K`：`"1K"` | `"2K"` | `"4K"`）与 42 种白名单 `size` 之间至少传入其一，两者同时省略直接报参数错误**！同时传入时以 `resolution` 为准并忽略 `size`；传 `resolution` 时可配合 `aspect_ratio`（共 **15 个枚举值**：默认 `"auto"` + 14 种比例 `1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1`；未传 `resolution` 时勿单传 `aspect_ratio`）。
- **其余 6 款白名单尺寸模型**（均支持 `0–14` 张参考图、`text ≤ 5000` 字符、固定 `n: 1` 建议显式传入、默认 `size: "1024*1024"`、支持 `seed` 与 `watermark`，按 `size` 白名单分 4 档）：
  1. `vidu/vidu-image_reference2image`（**唯一同时支持北京 `cn-beijing` 与新加坡 `ap-southeast-1` 的 Vidu 图像模型**）、`vidu/vidu-image-pro_reference2image`、`vidu/vidu-image-lite_reference2image`：支持 **33 种** 1K/2K/4K 尺寸（比例至 `21:9`，注意其 4K `1:1` 为 `2880*2880`）；
  2. `vidu/viduq3-fast_reference2image`：支持 **42 种** 1K/2K/4K 尺寸（含 `1:4`、`4:1`、`1:8`、`8:1` 超长宽幅，4K `1:1` 为 `4096*4096`）；
  3. `vidu/viduq2-pro_reference2image`：支持 **30 种** 1K/2K/4K 尺寸（不含 `3:2`/`2:3` 的 2K/4K 及 `4:5`/`5:4`）；
  4. **`vidu/viduq2-fast_reference2image`**：**仅支持 `1K` 档共 10 种尺寸**（`1024*1024, 1152*864, 864*1152, 1280*720, 720*1280, 1248*832, 832*1248, 1152*896, 896*1152, 1568*672`，**不支持任何 2K/4K 分辨率**）。

---

## 6.4 阿里百炼响应、异步轮询与流式格式

### 6.4.1 同步多模态生成响应（`multimodal-generation/generation`）、五类 `usage` 结构与多图数组布局差异

适用于 `qwen-image-3.0*`、`2.1*`、`2.0*`、`wan2.7-image*`（同步调用）、`wan2.6-t2i`、`wan2.6-image`（同步）及 `z-image-turbo`：

#### ① `qwen-image-3.0-pro` / `qwen-image-3.0` 同步响应（全新 `qima_*` 分档计量 `usage`）
```json
{
  "output": {
    "choices": [
      {
        "finish_reason": "stop",
        "message": {
          "role": "assistant",
          "content": [
            {
              "image": "https://dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com/xxx.png?Expires=..."
            }
          ]
        }
      }
    ]
  },
  "usage": {
    "output_height": 1024,
    "output_width": 1024,
    "input_image_count": 0,
    "input_image_type": "qima_input_1k",
    "output_image_count": 1,
    "output_image_type": "qima_output_1k"
  },
  "request_id": "571ae02f-5c9d-436c-83c2-f221e6df0xxx"
}
```
> **注**：部分网关版本在 `qwen-image-3.0*` / `2.1*` 的 `output` 中还会附带可选的 `rewrite_status` 字段，其真实返回枚举值为 **`"success"`**（改写成功）或 **`"not_use"`**（未启用改写），**并非 `"succeeded"`**，且同步响应可能直接省略该字段。
>
> **`usage` 五类模型间显著差异（解析层切勿硬编码单一结构！）**：
> 1. **`qwen-image-3.0` 系列**（原生同步、异步与 OpenAI 兼容端点均一致）：返回上述图片输入/输出分档计量字段（**不含 Token 字段**；按输出像素面积分档：`≤ 2,250,000` px 为 `qima_input_1k` / `qima_output_1k`，`> 2,250,000` px 为 `qima_input_2k` / `qima_output_2k`）。
> 2. **`qwen-image-2.1*` 与 `qwen-image-2.0*`**：返回整型宽高图片统计 `{"image_count": N, "width": 1024, "height": 1024}`（不含 Token 字段）。
> 3. **`wan2.7-image*`、`wan2.6-image` 与 `wan2.6-t2i`**：均在 `output` 内额外返回 `"finished": true`，且 `usage` 为字符串尺寸 + Token 结构 `{"image_count": N, "size": "W*H", "input_tokens": ..., "output_tokens": ..., "total_tokens": ...}`（`wan2.7` 恒返回非零 Token；`wan2.6` 仅在 `enable_interleave=true` 图文混排模式下返回非零实际输入/输出 Token 数，纯生图/编辑模式下 Token 为 `0` 且按 `image_count` 计费）。
> 4. **`z-image-turbo`**：`output` 内**不含 `finished` 字段**，`usage` 返回**整型 `width` / `height`** + Token 字段 `{"width": 1120, "height": 1440, "image_count": 1, "input_tokens": ..., "output_tokens": ..., "total_tokens": ...}`（`prompt_extend=false` 时 Token 全为 `0` 且 `message.reasoning_content` 为 `""`；`prompt_extend=true` 时返回非零 Token、`usage.output_tokens_details.reasoning_tokens` 与非空 `reasoning_content`）。
> 5. **托管第三方可灵 `kling/*` 与生数 `vidu/*`（异步轮询 `SUCCEEDED` 响应）**：
>    - **可灵**：`v3` / `v3-omni` 为 `{"size": "W*H", "image_count": N, "SR": "1080"}`；`v4` 增加 `"SR": "2k"|"4k"|"8k"`、`"input_image_count"`、`"credits_consumed"`；`v4-long-image` 增加 `"skill"`、`"length"`（电商模式）、`"credits_consumed"`。
>    - **Vidu**：7 款常规模型为 `{"SR": "2K", "size": "W*H", "image_count": 1}`；`vidu-i2.5`（`fos` / `solis`）返回 `SR`（`< 2,359,296` px 为 `"1080"`、`2,359,296–4,194,304` px 为 `"2K"`、`> 4,194,304` px 为 `"4K"`；未指定 `size` 时 `usage.size` 为 `"auto"`）及 `input_tokens`、`input_tokens_details`（`image_tokens`/`text_tokens`）、`output_tokens`、`output_tokens_details`、`total_tokens`、`credits_consumed`。
>
> **多图生成（`n > 1`）数组布局分裂与 `content[]` 解析铁律（New-API / One-API 等开源网关高频漏图根因！）**：
> - **`choices[]` vs `content[]` 布局分裂**：**`qwen-image-3.0*` / `2.1*` / `2.0*`、`wan2.7-image*`、`wan2.6-image`（图文混排模式）、`kling/*`、`vidu/*`** 在生成多张图时，`output.choices` **始终只有 1 个元素（`choices[0]`）**，多张图片作为多个子对象平铺在 **`choices[0].message.content[]`** 内；而 **`wan2.6-t2i` 与 `wan2.6-image`（`enable_interleave=false` 编辑模式）** 在 `n > 1` 时会将多张图片拆分到 **`output.choices[]` 的多个元素**（`choices[0]`、`choices[1]`……）中，每个 `choice.message.content[]` 仅含 1 张图！**网关与客户端必须编写双重循环（同时遍历 `output.choices[]` 与 `choice.message.content[]`）**，否则只读 `choices[0]` 或只读 `content[0]` 必导致多图丢失。
> - **`item.type` 省略与附加水印字段**：`wan2.7-image*`、`wan2.6-image` 混排以及 `qwen-image-3.0*`/`2.1*` **异步响应**通常带 `"type": "image"`，但 `qwen-image-*` **同步响应**与 `z-image-turbo` 直接返回省略 `type` 的紧凑对象 `{"image": "..."}`（可灵开启 `watermark=true` 时同一对象内还额外包含 `"watermark_image": "https://..."`）。解析代码请直接按 `"image" in item` / `"text" in item` 判定，切勿强依赖 `item.type`。

### 6.4.2 异步任务提交、轮询、取消与列表查询（`X-DashScope-Async: enable` + `/api/v1/tasks*`）

**① 提交任务响应**：
```json
{
  "request_id": "d8258b42-4221-4f1b-b183-12345678abcd",
  "output": {
    "task_id": "98765432-1fed-cba9-8765-0123456789ab",
    "task_status": "PENDING"
  }
}
```

**② 轮询状态枚举 (`output.task_status`)**：
- `PENDING`（排队中）→ `RUNNING`（执行中）→ 终态：`SUCCEEDED`（成功）/ `FAILED`（全部失败，附 `code` 与 `message`）/ `CANCELED`（已取消）/ `UNKNOWN`（不存在或超过 24 小时保留期）。

**③ 轮询成功响应——两类结构差异（务必注意！）**：
- **新版 `image-generation/generation` 异步接口（`qwen-image-3.0*` / `2.1*`、`wan2.7-image*`、`wan2.6-image`、`wan2.6-t2i`、`kling/*`、`vidu/*`）**：返回 `output.choices[].message.content[]`（与多模态同步响应结构一致，外层带有 `output.task_status: "SUCCEEDED"`；其中 `qwen-image-3.0*` 的 `usage` 为 `qima_*` 结构，可灵 `kling/*` 的结果图片 URL 有效期为 **30 天**）：

```json
{
  "request_id": "b7e92c10-...",
  "output": {
    "task_id": "98765432-1fed-cba9-8765-0123456789ab",
    "task_status": "SUCCEEDED",
    "submit_time": "2026-11-10 10:00:00.123",
    "scheduled_time": "2026-11-10 10:00:01.200",
    "end_time": "2026-11-10 10:00:18.450",
    "choices": [
      {
        "finish_reason": "stop",
        "message": {
          "role": "assistant",
          "content": [
            {
              "type": "image",
              "image": "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/wan27_out.png?Expires=..."
            }
          ]
        }
      }
    ],
    "finished": true
  },
  "usage": {
    "image_count": 1,
    "size": "4096*4096",
    "input_tokens": 11015,
    "output_tokens": 2,
    "total_tokens": 11017
  }
}
```

- **经典 `text2image/image-synthesis` 与 `image2image/image-synthesis` 异步接口（`wan2.5-*`、`wan2.2-*`、`wanx2.1-*` / `wan2.1-*`、`wanx2.0-*`、`wanx-v1`）**：返回 `output.results[]`（其中 `wanx2.1-imageedit` 与 `wanx-v1` 不支持 `prompt_extend`，`results[]` 单项仅含 `{"url": "..."}` 而无 `orig_prompt` / `actual_prompt`；图像翻译 `qwen-mt-image-2.0` / `qwen-mt-image` 在 `image2image/image-synthesis` 异步轮询下返回单字段 `output.image_url` 而非 `results[]`）。
  > **多图生成（`n > 1`）部分成功容错警示**：当请求 `n > 1` 时，**只要至少有 1 张子图生成成功，顶层 `output.task_status` 依然为 `"SUCCEEDED"`**（`task_metrics` 显示 `SUCCEEDED` 与 `FAILED` 具体计数），失败的子图会在 `output.results[]` 数组中直接混入 `{"code": "DataInspectionFailed", "message": "..."}` 对象（**不含 `url` 字段**），`usage.image_count` 仅统计并计费成功张数。客户端遍历 `results[]` 时**必须先检查 `"url" in item`**！

```json
{
  "request_id": "a1b2c3d4-...",
  "output": {
    "task_id": "98765432-...",
    "task_status": "SUCCEEDED",
    "submit_time": "2026-06-01 10:00:00.123",
    "scheduled_time": "2026-06-01 10:00:01.456",
    "end_time": "2026-06-01 10:00:12.789",
    "results": [
      {
        "orig_prompt": "一只橘猫",
        "actual_prompt": "一只毛发蓬松、神态悠闲的橘猫坐在窗台阳光下...",
        "url": "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/xxx.png?Expires=..."
      }
    ],
    "task_metrics": {
      "TOTAL": 1,
      "SUCCEEDED": 1,
      "FAILED": 0
    }
  },
  "usage": {
    "image_count": 1
  }
}
```

**④ 异步任务全部执行失败响应（`output.task_status: "FAILED"`）**：
轮询接口本身返回 HTTP `200`，由 `output.task_status` 标识失败，并在 `output.code` / `output.message` 中给出具体原因（如内容审核拦截或图像下载超时）：

```json
{
  "request_id": "e4f5a6b7-...",
  "output": {
    "task_id": "98765432-1fed-cba9-8765-0123456789ab",
    "task_status": "FAILED",
    "code": "DataInspectionFailed",
    "message": "Input or output data may contain inappropriate content."
  }
}
```

**⑤ 异步任务同源查询、取消、列表批量查询、EventBridge 回调通知与轮询 QPS 限流**：
- **同源查询与管理硬约束**：调用 `GET /api/v1/tasks/{task_id}` 或 `/cancel` 时，**必须使用与提交任务时完全一致的地域域名、业务空间（Workspace）及 API Key**（尤其在 `{WorkspaceId}.{region}.maas.aliyuncs.com` 专属域名下跨空间无法互查）。
- **取消任务**：`POST {BaseURL}/api/v1/tasks/{task_id}/cancel`（仅需 `Authorization` 头）。**仅支持取消尚处于 `PENDING` 排队态的任务**；若任务已进入 `RUNNING` / `SUCCEEDED` / `FAILED`，接口返回 HTTP `400`、`code: "UnsupportedOperation"`。
- **批量列表查询与四套时间格式差异**：`GET {BaseURL}/api/v1/tasks`，支持 Query 参数 `task_id`、`start_time` / `end_time`（格式 `YYYYMMDDhhmmss`，查询跨度不超过 24 小时）、`model_name`、`status`（`PENDING`、`RUNNING`、`SUCCEEDED`、`FAILED`、`CANCELED`、`UNKNOWN`）、`page_no`（默认 `1`）、`page_size`（默认 `10`；另官方 Python SDK `jobs.list` 注明支持 `api_key_id` 与 `region` 过滤）。**解析注意字段名与时间格式差异**：列表响应 `data[]` 中状态字段名为 **`status`**（单任务详情为 `output.task_status`），且 `gmt_create`/`start_time`/`end_time` 为 **毫秒级 Unix 时间戳（Long）**（单任务详情为 `YYYY-MM-DD HH:mm:ss.SSS`，EventBridge 事件体为秒级 `YYYY-MM-DD HH:mm:ss`）。
- **EventBridge 自动回调通知（生产高并发推荐）**：在**与百炼调用相同地域**的阿里云事件总线 **EventBridge** `default` 默认事件总线上配置规则，匹配事件源 **`"source": ["acs.dashscope"]`** 与事件类型 **`"type": ["dashscope:System:AsyncTaskFinish"]`**（遵循 **CloudEvents 1.0** 规范），可在异步任务到达终态时自动推送至 **HTTP/HTTPS Webhook** 或 **RocketMQ**。**重要机制**：事件负载中 **`data.contain_result` 默认为 `false`**（仅含 `task_id`、`status`、耗时与 `usage`，不含结果图片 URL），业务收到回调后仍须按 `task_id` 发起 **1 次** `GET /api/v1/tasks/{task_id}` 拉取最终图片地址，将高频轮询收敛为单次确定性拉取。
- **限流约束**：所有 `/api/v1/tasks*` 查询与管理端点共享主账号级 **`20 QPS`** 限流（注：`qwen-mt-image` 旧注曾误标 `1 RPS`，实以平台异步任务管理 `20 QPS` 为准）；未接入 EventBridge 回调时，建议客户端采用 `2s–5s` 退避轮询，避免并发轮询触发 `429 Throttling`。

### 6.4.3 流式输出（SSE）
- 仅 `wan2.6-image` 在 `enable_interleave=true` 且调用同步端点 `multimodal-generation/generation` 时使用（**该场景强制仅支持流式，必须同时携带请求头 `X-DashScope-Sse: enable` 与请求体 `"parameters": {"stream": true}`**）。
- **SSE 帧格式**：服务端推送标准 SSE 事件帧（`id: <n>\nevent: result\n:HTTP_STATUS/200\ndata: <JSON>\n\n`），每帧 `data` 的 JSON 结构与 6.4.1 多模态响应一致，通过 `output.choices[0].message.content[]` 逐步交付图文混排的 `text` 增量片段与 `image` URL；**注意中间帧的 `output.choices[0].finish_reason` 为字面量字符串 `"null"`**（非 JSON `null`），直至末帧变为 `"stop"` 并附带汇总 `usage`。

### 6.4.4 标准 HTTP 错误响应格式（4xx / 5xx）
同步请求失败、鉴权错误、跨地域/跨业务空间混用 Key 与域名、或异步提交参数校验不通过时，接口直接返回对应 HTTP 4xx/5xx 状态码与如下 JSON 体：

```json
{
  "code": "InvalidParameter",
  "message": "The parameter size is invalid for model wan2.7-image.",
  "request_id": "3f821c90-4e56-4b12-98ab-cdef01234567"
}
```
- **常见错误码**：`InvalidApiKey`（HTTP 401，含 API Key 与地域、付费方案或专属业务空间域名不匹配）、`AccessDenied` / `Header.AccessDenied`（HTTP 403，如临时上传 Policy 超过 `300s` 过期、开启“免费额度用完即停”后额度耗尽、或未开通 AI 安全护栏却携带 `X-DashScope-DataInspection` 请求头）、`InvalidParameter`（HTTP 400，如 `n` 传字符串、`color_palette` 比例之和不等于 `100.00%`、异步传 `b64_json`、图生图传 `prompt_extend_mode="agent"`、可灵长图违反 `skill` 与 `image_type` 互斥规则、或对法兰克福同步调用仅支持异步的 `wan2.6-*` 模型）、`InvalidParameter.DataInspection` / `invalid_parameter_error`（HTTP 400，传入 `oss://` 临时地址但漏带 `X-DashScope-OssResourceResolve: enable` 请求头）、`DataInspectionFailed`（HTTP 400，输入/输出触发内容安全审核）、`IPInfringementSuspect`（HTTP 400，提示词或 `prompt_extend=true` 扩写结果疑似涉及版权 IP 侵权，可设 `prompt_extend=false` 重试）、`UnsupportedOperation`（HTTP 400，如取消非 `PENDING` 状态的异步任务）、`Throttling.RateQuota` / `Throttling.ResourceExhausted` / `Throttling.ServiceOverloaded`（HTTP 429，账户配额/并发超限，或后两者代表百炼集群大盘算力紧张触发的动态弹性限流，需指数退避重试）。

---

## 6.5 阿里百炼官方参考链接

- 千问图像生成与编辑（Qwen-Image 3.0 / 2.1）API 参考（中文）：https://help.aliyun.com/zh/model-studio/qwen-image-generation-and-editing-api-reference
- Qwen-Image 3.0 / 2.1 Generation and Editing API Reference（英文）：https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
- 千问文生图（Qwen-Image 2.0，含历史 1.x 文生图）API 参考（中文）：https://help.aliyun.com/zh/model-studio/qwen-image-api
- 千问图像编辑（Qwen-Image 2.0，含历史 `qwen-image-edit*`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/qwen-image-edit-api
- 千问图像编辑调用指南（Qwen-Image 3.0 / 2.1，中文）：https://help.aliyun.com/zh/model-studio/qwen-image-edit-guide
- 文生图 Z-Image（`z-image-turbo`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/z-image-api-reference
- Z-Image API Reference（英文）：https://www.alibabacloud.com/help/en/model-studio/z-image-api-reference
- 万相图像生成与编辑 2.7 API 参考（中文）：https://help.aliyun.com/zh/model-studio/wan-image-generation-and-editing-api-reference
- Wan 2.7 Image Generation and Editing API Reference（英文）：https://www.alibabacloud.com/help/en/model-studio/wan-image-generation-and-editing-api-reference
- 万相图像生成与编辑 2.6（`wan2.6-image`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/wan-image-generation-api-reference
- Wan 2.6 Image Generation and Editing API Reference（英文）：https://www.alibabacloud.com/help/en/model-studio/wan-image-generation-api-reference
- 万相文生图 V2（`wan2.6-t2i` / `2.5` / `2.2` / `2.1` / `2.0`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/text-to-image-v2-api-reference
- 万相通用图像编辑 2.5（`wan2.5-i2i-preview`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/wan2-5-image-edit-api-reference
- 万相图像编辑调用指南（中文）：https://help.aliyun.com/zh/model-studio/wan-image-edit
- 万相通用图像编辑 2.1（`wanx2.1-imageedit`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/wanx-image-edit-api-reference
- Wanx 2.1 General Image Editing API Reference（英文）：https://www.alibabacloud.com/help/en/model-studio/wanx-image-edit-api-reference
- 地域与域名（Base URL）总览（中文）：https://help.aliyun.com/zh/model-studio/base-url
- 管理异步任务（查询 / 列表 / 取消）（中文）：https://help.aliyun.com/zh/model-studio/manage-asynchronous-tasks
- 异步任务完成回调通知（EventBridge HTTP Webhook / RocketMQ）（中文）：https://help.aliyun.com/zh/model-studio/async-task-api
- 上传本地文件至临时存储空间获取 `oss://` URL（中文）：https://help.aliyun.com/zh/model-studio/get-temporary-file-url
- 模型调用限流（RPM / RPS / 并发数）（中文 / 英文）：https://help.aliyun.com/zh/model-studio/rate-limit · https://www.alibabacloud.com/help/en/model-studio/rate-limit
- 国际站数据留存与零数据保留策略（Data Retention Policy & ZDR，英文）：https://www.alibabacloud.com/help/en/model-studio/data-retention-policy
- 千问图像翻译（`qwen-mt-image-2.0` / `qwen-mt-image`）API 参考（中文 / 英文）：https://help.aliyun.com/zh/model-studio/qwen-mt-image-api · https://www.alibabacloud.com/help/en/model-studio/qwen-mt-image-api
- 百炼托管可灵（Kling `kling/*`）图像生成与长图生成 API 参考（中文）：https://help.aliyun.com/zh/model-studio/kling-image-generation-api-reference · https://help.aliyun.com/zh/model-studio/kling-long-image-generation-api-reference · https://help.aliyun.com/zh/model-studio/kling-api-reference
- 百炼托管生数（Vidu `vidu/*`）图像生成 API 参考（中文 / 英文）：https://help.aliyun.com/zh/model-studio/vidu-image-generation-api-reference · https://www.alibabacloud.com/help/en/model-studio/vidu-image-generation-api-reference · https://help.aliyun.com/zh/model-studio/vidu-api-reference
- 万相文本生成图像 V1（`wanx-v1`）API 参考（中文）：https://help.aliyun.com/zh/model-studio/text-to-image-api-reference
- 模型下线机制与清单（中文）：https://help.aliyun.com/zh/model-studio/model-depreciation

---

> [← 返回总目录](./README.md) · 上一章：[5. Google Gemini / Imagen 原生](./05-google-gemini-imagen.md) · 下一章：[7. 火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md)
