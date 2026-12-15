> [← 返回总目录](./README.md) · 上一章：[10. fal.ai 原生](./10-fal-ai.md) · 下一章：[12. Recraft 原生](./12-recraft.md)

# 11. Replicate 原生

## 本章目录

- [11.1 Replicate 平台协议层（通用 REST API 规范）](#111-replicate-平台协议层通用-rest-api-规范)
- [11.2 全局模型速查总表（Master Index）](#112-全局模型速查总表master-index)
- [11.3 官方主流生图模型逐模型 `input` 全量参数详解](#113-官方主流生图模型逐模型-input-全量参数详解)
- [11.4 多模型统一封装工程避坑指南](#114-多模型统一封装工程避坑指南)
- [11.5 Replicate 官方文档参考链接](#115-replicate-官方文档参考链接)

---

## 11.1 Replicate 平台协议层（通用 REST API 规范）

Replicate 采用 **两层分离协议设计**：
1. **平台协议层（Envelope）**：统一的 REST 端点、鉴权、同步/异步控制头、Webhook 与预测生命周期状态机。
2. **模型载荷层（`input` / `output`）**：每个模型版本各自独立的 OpenAPI Schema，嵌套在请求体 `input` 对象与响应体 `output` 字段中。

### 11.1.1 基础信息与鉴权

| 项目 | 规范值 |
| :--- | :--- |
| **Base URL** | `https://api.replicate.com/v1` |
| **平台完整 OpenAPI 规范** | `https://api.replicate.com/openapi.json` |
| **鉴权 Header** | `Authorization: Bearer $REPLICATE_API_TOKEN`（Token 前缀通常为 `r8_`，在 `https://replicate.com/account/api-tokens` 创建与管理） |
| **内容格式** | 除文件上传（`multipart/form-data`）外，请求与响应均为 `Content-Type: application/json` |

> **说明**：早期文档中的 `Authorization: Token ...` 已被官方统一替换为标准的 `Authorization: Bearer $REPLICATE_API_TOKEN`。

---

### 11.1.2 全部核心端点总览

| 操作 | Method & Path | 适用场景与核心说明 |
| :--- | :--- | :--- |
| **官方模型预测（推荐）** | `POST /v1/models/{model_owner}/{model_name}/predictions` | **仅限 `is_official: true` 的官方认证模型**（Official Models），**无需传递 `version` hash**，自动路由至最新稳定部署版本。⚠️ 对 `is_official: false` 的模型（如 `replicate/flux-3-klein-image-lora`、`replicate/qwen-image-2.1-lora`、`prunaai/hidream-l1-full` / `dev`、`prunaai/z-image` 等）调用此端点会直接失败，必须改用下方 `POST /v1/predictions`。 |
| **指定版本/通用预测** | `POST /v1/predictions` | 通用预测创建端点；请求体**必填 `version`**，官方 OpenAPI 支持 **3 种格式**：`"{owner}/{name}"`（**仅限 `is_official: true` 模型免 hash**）、`"{owner}/{name}:{64位version_id}"` 或纯 `"{64位version_id}"`（**所有 `is_official: false` 社区/版本锁定模型必填 64 位 hash**，可通过 `GET /v1/models/{owner}/{name}` 的 `latest_version.id` 动态获取）。 |
| **专属部署预测** | `POST /v1/deployments/{deployment_owner}/{deployment_name}/predictions` | 调用用户在 Replicate 上配置的私有固定扩缩容 Deployment（避免冷启动、自定义 GPU 硬件配额）。无需 `version`。 |
| **查询预测状态与结果** | `GET /v1/predictions/{prediction_id}` | 轮询异步预测的最新 `status`、`logs`、`output`、`error`、`deadline` 与 `metrics`。 |
| **取消预测** | `POST /v1/predictions/{prediction_id}/cancel` | 中止尚未进入终态的预测任务；响应返回更新后的 Prediction 对象。 |
| **列出预测记录** | `GET /v1/predictions` | 返回当前账户/组织下的游标分页预测列表（每页 100 条；支持 `?created_after=<ISO8601>`、`?created_before=<ISO8601>` 及 `?source=web` 过滤——⚠️ `source` **仅接受 `"web"`**，不支持 `"api"`，且启用 `source=web` 时最长仅回溯近 **14 天**记录）。 |
| **上传输入文件** | `POST /v1/files` | 通过 `multipart/form-data`（字段名 `content`）上传参考图/遮罩/多媒体文件（最大 **100 MB**，24 小时自动过期），返回 `urls.get` 供 `input` 引用。 |
| **查询 / 下载 / 主动删除文件** | `GET /v1/files`<br>`GET /v1/files/{file_id}`（及 `/download`）<br>`DELETE /v1/files/{file_id}` | 游标分页列出已上传文件、读取单个文件元数据、下载二进制流（⚠️ `GET /v1/files/{file_id}/download` 通过预签名查询参数 **`owner`、`expiry`、`signature`** 免 `Bearer` 头下载；传给模型 `input` 时务必使用 `urls.get` 即 `/v1/files/{file_id}`），或调用 **`DELETE /v1/files/{file_id}`**（返回 `204 No Content`）在 24h 到期前立即物理销毁敏感输入图像。 |
| **搜索公共模型与合集（Beta）** | `GET /v1/search?query={q}&limit={1..50}`<br>`QUERY /v1/models`（`text/plain` 请求体） | `GET /v1/search` 免鉴权（`security: []`，亦可带 Token）全文检索模型、合集与文档（`limit` 默认 `20`，范围 `1`–`50`；⚠️ 模型项为 **`models[].{ model, metadata }`** 嵌套结构而非平铺）；另支持 HTTP `QUERY /v1/models` 以 `Content-Type: text/plain` 发送查询词检索最多 50 个公共模型。 |
| **查询模型信息与 Schema** | `GET /v1/models/{model_owner}/{model_name}` | 返回模型元数据（含 **`is_official` 布尔标识**、`latest_version.id` 64 位版本 hash）及其 `latest_version.openapi_schema`，用于动态发现路由方式与 `input`/`output` 定义（公开模型亦可免 Token 访问 `https://replicate.com/{owner}/{name}/llms.txt`）。 |
| **查询指定版本 Schema** | `GET /v1/models/{model_owner}/{model_name}/versions/{version_id}` | 精确获取特定版本的 `openapi_schema`。 |
| **获取 Webhook 签名密钥** | `GET /v1/webhooks/default/secret` | 返回账号默认 Webhook HMAC 验签密钥（`{"key": "whsec_..."}`），建议服务端缓存。 |

---

### 11.1.3 创建预测：请求头与外层（Envelope）参数

#### 核心 HTTP 请求头

| Header | 格式与范围 | 行为详解 |
| :--- | :--- | :--- |
| `Authorization` | `Bearer $REPLICATE_API_TOKEN` | **必填**。身份鉴权令牌。 |
| `Content-Type` | `application/json` | **必填**。JSON 请求体声明。 |
| `Prefer` | `wait` 或 `wait=N`（`N` 为 `1`–`60` 的整数秒） | **同步等待模式（Sync Mode）**。不传时默认异步立即返回（**HTTP `201 Created`**，响应头含 `Location`，状态通常为 `starting`）。传入 `Prefer: wait`（默认最长等 60s）或 `Prefer: wait=30` 时，服务端保持连接等待结果：<br>• **⚠️ `201` vs `202` 状态码双态约定**：若在等待窗口内全部输出文件已产出（或预测已终态），返回 **HTTP `201 Created`**；若 **`Prefer: wait` 等待超时仍未产齐全部输出**，服务端不会报错断开，而是返回 **HTTP `202 Accepted`**（`Prediction has been created but does not yet have all outputs`）及当前异步 Prediction 对象——客户端必须同时接受 **`201 \| 202`**，且收到 **`202` 时必须继续轮询 `urls.get` 至终态**（防止多图/多图层模型仅产出部分元素即提前截断）；<br>• **⚠️ 生图模型 `201` 文件提前返回关键特性**：对产生文件（URI）的模型（所有生图模型），Replicate 会在**全部输出文件**上传就绪瞬间**立即返回 `201` 响应**——此时 **`output` 已包含完整生成图 URL，但 `status` 可能仍处于 `"processing"`**（收尾阶段的 `completed_at` 与 `metrics` 尚未写入）！因此收到 **`HTTP 201` 且 `output` 非空**时可直接取图返回，切勿仅凭 `status === "processing"` 误判为超时而发起冗余轮询。 |
| `Cancel-After` | `5s` 至 `24h`（支持纯整数秒如 `30`、单单位 `30s`/`5m`/`2h` 或**复合单位如 `1m30s` / `1h30m45s`**） | **硬超时自动取消（Deadline）**（注：不传 `Cancel-After` 时，平台默认最大硬执行超时为 **30 分钟**），响应体同步返回计算出的 `deadline` 时间戳：<br>• 若到达截止时间前预测**尚未开始运行**，状态变为 **`aborted`（完全不计费）**；<br>• 若到达截止时间时预测**正在运行中**（或运行中被手动 `cancel`），状态变为 **`canceled`（按已消耗的 GPU 推理时长计费）**。 |

#### 外层请求体（Envelope Body）参数

| 字段 | 类型 | 必填性 | 说明 |
| :--- | :--- | :--- | :--- |
| `version` | `string` | 仅 `POST /v1/predictions` 必填 | 支持 **3 种格式**：`"{owner}/{name}"`（仅限 `is_official: true`）、`"{owner}/{name}:{64位version_id}"` 或纯 `"{64位version_id}"`（`is_official: false` 必填后两种带 hash 格式）。调用 `/v1/models/{owner}/{name}/predictions` 或 `/v1/deployments/.../predictions` 时**不可传/无需传**。 |
| `input` | `object` | **必填** | 模型专属输入参数对象，键值严格遵循该模型的 OpenAPI `Input` Schema（详见 11.3 节）。 |
| `webhook` | `string` (HTTPS URL) | 可选 | 接收预测生命周期回调通知的 HTTPS 地址（⚠️ **服务端绝不跟随 HTTP `3xx` 重定向**，必须填最终直达 URL）。 |
| `webhook_events_filter` | `string[]` | 可选 | 过滤要推送的 Webhook 事件类型，可选值：<br>• `"start"`：预测开始执行时触发（必达）；<br>• `"output"`：每当产生新输出时触发（节流至每 **500ms** 至多一次）；<br>• `"logs"`：产生新日志时触发（节流至每 **500ms** 至多一次）；<br>• `"completed"`：进入终态（`succeeded` / `failed` / `canceled` / `aborted`）时触发（必达）。<br>不指定时按官方 OpenAPI 默认在产生新 `output` 及预测结束时推送回调；生图场景建议显式传 `["completed"]` 或 `["start", "completed"]`。 |
| `stream` | `boolean` | **已弃用（Deprecated）** | 历史上需显式传 `"stream": true` 才会返回 SSE 流地址。现已弃用：只要底层模型支持流式输出，API 会自动在响应的 `urls.stream` 中返回 SSE URL（主流生图模型一般无文本 token 流，无需传递此字段）。 |

#### 完整请求示例（官方模型 + 同步等待 + 超时保护 + Webhook 兜底）

```bash
curl -s -X POST \
  -H "Authorization: Bearer $REPLICATE_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Prefer: wait=60" \
  -H "Cancel-After: 5m" \
  -d '{
    "input": {
      "prompt": "A serene cyberpunk tea house in Kyoto during light rain, 35mm film photography",
      "aspect_ratio": "16:9",
      "output_format": "webp"
    },
    "webhook": "https://api.example.com/webhooks/replicate",
    "webhook_events_filter": ["start", "completed"]
  }' \
  https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro/predictions
```

---

### 11.1.4 预测对象（Prediction Object）响应结构

创建、查询、取消及 Webhook 回调均返回统一的 Prediction JSON 对象：

```json
{
  "id": "ufawqhfynnddngldkgtspeeprk",
  "model": "black-forest-labs/flux-2-pro",
  "version": "hidden",
  "input": {
    "prompt": "A serene cyberpunk tea house in Kyoto during light rain",
    "aspect_ratio": "16:9",
    "output_format": "webp"
  },
  "logs": "",
  "output": "https://replicate.delivery/xezq/abc123.../output.webp",
  "data_removed": false,
  "error": null,
  "status": "succeeded",
  "created_at": "2026-06-15T08:12:00.123Z",
  "started_at": "2026-06-15T08:12:00.456Z",
  "completed_at": "2026-06-15T08:12:04.789Z",
  "urls": {
    "get": "https://api.replicate.com/v1/predictions/ufawqhfynnddngldkgtspeeprk",
    "cancel": "https://api.replicate.com/v1/predictions/ufawqhfynnddngldkgtspeeprk/cancel",
    "web": "https://replicate.com/p/ufawqhfynnddngldkgtspeeprk"
  },
  "metrics": {
    "predict_time": 4.333
  }
}
```

#### 字段全解

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `string` | 预测任务全局唯一 ID（创建预测返回 `201 Created` 或 `Prefer: wait` 超时回退返回 `202 Accepted` 时，均同步写入 `Location` 响应头）。 |
| `model` | `string` | 模型 slug（`owner/name`）。 |
| `version` | `string` | 模型版本 hash（部分闭源官方代理模型为 `"hidden"`）。 |
| `deployment` | `string` *(可选)* | 当通过 `/v1/deployments/{owner}/{name}/predictions` 创建时返回对应的 Deployment 标识。 |
| `source` | `"api" \| "web"` *(可选)* | 标识该预测由 REST API 创建还是由 Web Playground 创建。 |
| `status` | `string` | **6 态生命周期枚举**（平台默认单次执行硬超时上限为 **30 分钟**）：<br>• `starting`：排队或冷启动初始化中；<br>• `processing`：模型推理执行中（⚠️ `Prefer: wait` 模式下全部文件一上传完即提前返回 `201`，此时 `output` 可能已有值但 `status` 仍为 `processing`）；<br>• `succeeded`：执行彻底完成（⚠️ **官方 `create-a-prediction` 手写文档示例曾误写为 `"successful"`**，真实 API 枚举**仅有 `"succeeded"`**，切勿写错！）；<br>• `failed`：执行失败，查看 `error`（含模型级安全拦截 `E005` / `NSFW content detected`）；<br>• `canceled`：运行中被用户取消或触发 `Cancel-After`（**按已运行的算力耗时计费**）；<br>• `aborted`：尚未开始运行即触发 `Cancel-After` 截止时间而被中止（**不计费**）。<br>⚠️ **轮询终止条件必须完整覆盖 `succeeded \| failed \| canceled \| aborted` 四个终态**（官方文档 Polling 小节漏写了后两者，照搬会导致取消或超时任务死循环）。 |
| `output` | `string \| string[] \| object \| null` | **核心差异点**：不同生图模型 Schema 定义的 `output` 类型不同——有的返回 **单图 URI 字符串**（`"https://replicate.delivery/..."`），有的返回 **URI 字符串数组**（`["https://replicate.delivery/..."]`），少数模型（如 `recraft-v4-styles*`）返回对象 `{ image, style_id }`。**切勿写死下标 `[0]`**，11.2 与 11.3 节已为每个模型精确标注。⚠️ 生成图托管在 `replicate.delivery` 及其子域名公网 CDN 上，**下载时无需且切勿携带 `Authorization: Bearer` 头**（官方 `http` 文档 `predictions.get` 正文声称下载输出 URL 需带 `Authorization` 头系历史陈旧笔误，向外部 CDN 透传 `r8_` Token 反而存在泄露风险）。 |
| `error` | `string \| null` | 失败时的错误描述字符串（常附带 `E####` 4 位运行错误码，成功时为 `null`）。 |
| `logs` | `string` | 容器标准输出日志。 |
| `data_removed` | `boolean` | 为 `true` 表示该预测的 `input`/`output`/文件已因 1 小时过期策略被永久清除（此时 `output` 为 `null`）。 |
| `deadline` | `string \| null` | 当请求传入 `Cancel-After` 头时，服务端计算出的绝对超时取消 ISO 8601 UTC 时间戳。 |
| `webhook` / `webhook_events_filter` | `string` / `string[]` *(可选)* | 当创建预测时传入了 `webhook` 或 `webhook_events_filter`，响应对象与 Webhook 回调载荷会原样回显这两个字段。 |
| `urls.get` | `string` | 轮询本预测状态的完整 GET URL。 |
| `urls.cancel` | `string` | 取消本预测的完整 POST URL。 |
| `urls.web` | `string` | Replicate Web 控制台查看该次预测详情的页面链接。 |
| `urls.stream` | `string` *(可选)* | 若模型支持流式输出，自动附带的 SSE 订阅地址。 |
| `metrics` / `metrics.predict_time` / `metrics.total_time` | `object` / `number` *(均可选)* | `predict_time` 为实际 GPU 推理耗时（秒，不含排队冷启动，用于按秒计费核算）；`total_time` 为从创建到完成的端到端总耗时（秒）。⚠️ 在 `Prefer: wait` 文件提前返回（`status: "processing"`）或部分快速终态快照中，`metrics` 或 `total_time` 可能缺失，解析时均须按可选字段处理。 |
| `created_at` / `started_at` / `completed_at` | `string \| null` | ISO 8601 UTC 时间戳。 |

---

### 11.1.5 文件传入方式：Data URI vs Files API（`POST / DELETE /v1/files`）

当生图/编辑模型需要传入参考图、原图、Mask 或控制图时，Replicate 支持三种方式：

1. **公网可访问 HTTP/HTTPS URL**（推荐用于已有对象存储如 S3 / R2 / OSS 的场景）。
2. **Inline Data URI**（`data:image/png;base64,...`）：
   - **推荐体积上限**：官方 `openapi.json` 建议 **≤ 256 KB**（官方文档 `input-files` 指南建议 **< 1 MB**；体积更大或多张高分参考图内联会显著拖慢请求甚至触发网关 `413` 限制，应改用下方 Files API）。
   - **隐私与保留**：不单独在 Files 服务落盘，仅随本次预测请求体传输（受预测 1 小时数据保留规则管辖）。
3. **Replicate Files API（`POST /v1/files`）**（推荐用于本地大图、高分辨率多参考图上传）：
   - **大小与文件名上限**：支持最大 **100 MB** 文件上传；`filename` 必须为合法 UTF-8 且长度 **≤ 255 bytes**。
   - **有效期与主动销毁**：上传后自动托管，**24 小时后自动过期删除**（以响应中的 `expires_at` 为准）；对隐私合规敏感的业务，可在预测完成后立即调用 **`DELETE /v1/files/{file_id}`**（返回 `204 No Content`）提前物理销毁文件。

#### 上传文件请求示例

```bash
curl -s -X POST \
  -H "Authorization: Bearer $REPLICATE_API_TOKEN" \
  -F "content=@/path/to/reference.png;type=image/png;filename=reference.png" \
  -F 'metadata={"purpose":"img2img_ref"}' \
  https://api.replicate.com/v1/files
```

> **⚠️ 协议细节**：`POST /v1/files` 的 Multipart 文件字段名**必须为 `content`**（而非 `file`，传 `file` 会直接触发 `400` 校验错误），建议同时显式声明 `type` 与 `filename`。

#### 上传文件响应结构

```json
{
  "id": "MTQzODcyMDct0YjZkLWE1ZGYtMmRjZTViNWIwOGEyNjNhNS0",
  "name": "reference.png",
  "content_type": "image/png",
  "size": 96936,
  "etag": "f211779ff7502705bbf42e9874a17ab3",
  "checksums": {
    "sha256": "7282eb6991fa4f38d80c312dc207d938c156d714c94681623aedac846488e7d3",
    "md5": "f211779ff7502705bbf42e9874a17ab3"
  },
  "metadata": {
    "purpose": "img2img_ref"
  },
  "created_at": "2026-06-28T10:16:04.062Z",
  "expires_at": "2026-06-29T10:16:04.062Z",
  "urls": {
    "get": "https://api.replicate.com/v1/files/MTQzODcyMDct0YjZkLWE1ZGYtMmRjZTViNWIwOGEyNjNhNS0"
  }
}
```

将返回的 **`urls.get`**（形如 `https://api.replicate.com/v1/files/{file_id}`）直接作为 URL 字符串填入预测请求 `input` 的图像字段即可（如 `image`、`input_image`、`input_images[0]`、`image_input[0]` 等；注：线上实测响应比 `openapi.json` 的精简 `schemas_file_response` 多返回 `name`、`etag` 与 `checksums.md5` 字段，且 `expires_at` 固定为创建后 **24 小时**）。⚠️ **切勿手工拼接 `/v1/files/{file_id}/download` 传入 `input`**：`/download` 端点强制校验 `owner`、`expiry`、`signature` 三个预签名查询参数（免 `Bearer` 头），未签名直接访问会被拒绝。

---

### 11.1.6 动态获取模型 Schema（OpenAPI 自省）

对于需要动态渲染表单或自动校验参数的网关/应用，可通过以下端点实时拉取任意模型的 JSON Schema：

```bash
# 获取官方模型最新版本 Schema
curl -s -H "Authorization: Bearer $REPLICATE_API_TOKEN" \
  https://api.replicate.com/v1/models/black-forest-labs/flux-2-pro
```

在返回的 JSON 对象中：
- 输入参数定义位于：`latest_version.openapi_schema.components.schemas.Input`（包含 `properties`、`required`、`default`、`enum`、`minimum`、`maximum`、`x-order`）
- 输出结构定义位于：`latest_version.openapi_schema.components.schemas.Output`（明确指明 `"type": "string", "format": "uri"`、`"type": "array"` 还是 `"type": "object"`）
- **免 Token 快速查阅技巧**：对于任意公开模型，亦可直接请求 `GET https://replicate.com/{model_owner}/{model_name}/llms.txt`，无需携带 `REPLICATE_API_TOKEN` 即可获取最新人类/LLM 可读的 `Model inputs`、`Model output schema` 与调用示例。

---

### 11.1.7 列表查询与游标分页（`GET /v1/predictions`）

```bash
# 支持可选过滤参数：created_after、created_before（ISO 8601 时间）与 source=web
curl -s -H "Authorization: Bearer $REPLICATE_API_TOKEN" \
  "https://api.replicate.com/v1/predictions?created_after=2026-12-01T00:00:00Z"
```

> **⚠️ `?source=web` 过滤约束**：查询参数 `source` **仅支持唯一枚举值 `"web"`**（用于筛选在网页端 Playground 发起的预测，不支持传 `source=api`），且附加 `source=web` 时服务端强制限制**最多回溯最近 14 天**内的记录。

响应采用 **游标分页（Cursor Pagination）**，默认每页 100 条：

```json
{
  "next": "https://api.replicate.com/v1/predictions?cursor=cD0yMDI2LTA2LTI4KzEwJTNBMTYlM0EwNC4wNjIlMkIwMCUzQTAw",
  "previous": null,
  "results": [
    { "id": "...", "status": "succeeded", "output": "..." }
  ]
}
```
持续请求 `next` URL 直至 `next === null` 即可遍历全部未过期记录。

---

### 11.1.8 Webhook 事件与 Standard Webhooks 验签规范

Replicate 遵循 **Standard Webhooks** 规范对每次回调请求签名，防止伪造与重放攻击：

1. **获取密钥**：调用 `GET https://api.replicate.com/v1/webhooks/default/secret` 获取形如 `whsec_<base64_secret>` 的密钥并缓存。
2. **读取三个请求头**：
   - `webhook-id`：消息唯一 ID（重试时保持不变，可用于幂等去重）
   - `webhook-timestamp`：发送时的 Unix 秒级时间戳（建议校验与当前时间偏差不超过 5 分钟以防重放）
   - `webhook-signature`：空格分隔的签名列表，格式为 `v1,<base64_sig>`
3. **计算并常量时间比对签名**：
   - 必须读取**未经解析重序列化的原始请求体（Raw Body）**；
   - 构造待签名串：`signed_content = "${webhook-id}.${webhook-timestamp}.${raw_body}"`；
   - 去掉密钥的 `whsec_` 前缀后做 Base64 解码得到原始字节密钥；
   - 使用 **HMAC-SHA256** 计算摘要并 Base64 编码；
   - 将 `webhook-signature` 按空格拆分为多个签名项，**先剥离每项开头的 `v1,` 版本前缀**得到纯 Base64 签名值，再与上述 Base64 摘要进行**常量时间比对（Constant-time comparison）**，任一匹配即通过。
4. **回调投递、重试与乱序约束**：
   - **绝不跟随重定向**：**Replicate Webhook 投递器绝不跟随 HTTP `3xx` 重定向**（如 HTTP 跳 HTTPS 或末尾斜杠重定向会直接导致回调失败），务必注册最终直达 HTTPS 地址并尽快返回 `2xx`；
   - **仅终态事件重试**：仅当终态事件（`completed`）投递失败或非 `2xx` 时，平台才会按指数退避策略重试（总重试窗口约 **1 分钟**）；中间态事件（`start`、`output`、`logs`）投递失败**不重试**；
   - **可能乱序到达 & 字段回显**：并发网络抖动下 Webhook **可能乱序到达**（例如延迟的 `output` 晚于 `completed` 抵达），消费端状态机必须做单向终态保护（已入终态的记录不可被 `starting`/`processing` 覆盖）；此外回调 JSON 载荷为完整 Prediction 对象，会原样回显请求时的 `webhook` 与 `webhook_events_filter`。

---

### 11.1.9 速率限制、错误码与数据保留策略

| 维度 | 官方规则 |
| :--- | :--- |
| **速率限制（已绑卡常规账号）** | 创建预测（`POST .../predictions`）：**600 req/min**；其余读写端点：**3,000 req/min**。 |
| **速率限制（未绑卡 / `< $20` 低余额节流）** | 未绑卡免费试用账号大幅受限（通常为 **1 req/s** / **6 req/min**）；此外，**账户可用预付点数余额低于 `$20`（`< $20` low-credit）** 或尚无历史账单的新绑卡账号也会触发平台的低余额动态限流保护，充值或累计账单达 `$20` 后恢复全速配额。 |
| **超限响应** | HTTP `429 Too Many Requests`，JSON body 核心字段为 `detail` 重置提示（如 `{"detail": "Request was throttled. Your rate limit resets in ~30s."}`，部分网关层同时附带 `title` 与 `status`）。 |
| **RFC 7807 错误体结构与常见 HTTP 状态码** | 平台 REST API 错误响应遵循 **RFC 7807 Problem Details**（`Content-Type` 为 `application/problem+json` 或 `application/json`），结构为 **`{ "detail": string, "title"?: string, "status"?: number }`**（⚠️ **`detail` 为核心必读错误消息**，`title` 与 `status` 在 `413`/`429` 等部分端点可能省略；`422` 校验错误有时另附字段级明细）：`400` 请求格式错（如 `/v1/files` 未用 `content` 字段） / `401` Token 无效 / `402` 余额不足或未绑卡 / `404` 模型已下架或预测不存在 / `413` 请求体过大（Data URI 建议 ≤ 256KB / < 1MB；Files API 上限 100MB） / `422` `input` 传入未声明字段（`Additional property`）、缺必填项或类型/枚举越界 / `429` 限流。 |
| **`E####` 运行时错误码与 `E005` 安全拦截** | ⚠️ **安全审核不走 HTTP `4xx`**：模型推理失败或触发内容安全拦截时，HTTP 状态码仍为 `200`/`201`，通过响应体 `status: "failed"` + `error` 字符串报错：<br>• **模型级高频安全码 `E005`**：`"The input or output was flagged as sensitive. Please try again with different inputs. (E005)"`（或开源 Cog FLUX 常见的 `"NSFW content detected. Try running it again, or try a different prompt."`）；<br>• **平台基础设施 4 位诊断码**：`E1000` 未知运行异常 / `E1001` 容器内存或显存溢出（OOM，常见于分辨率超限） / **`E4875` 内部 Webhook 地址为空（`Internal Webhook URL Empty`）** / `E6716` 冷启动超时 / `E8367` 非终态意外中断 / `E8765` 容器健康检查失败 / `E9243` 模型初始化启动失败 / `E9825` 输出文件上传失败。 |
| **API 预测数据保留（关键！）** | 通过 API 创建的预测，其 `input`、`output`、日志及 `replicate.delivery` 生成图 URL 默认仅保留 **1 小时**（默认单次运行硬超时上限为 **30 分钟**），到期后自动清除且 `data_removed` 变为 `true`。**生产系统必须在收到结果后立即下载并转存至自有对象存储**。 |
| **Files API 文件保留与清理** | `POST /v1/files` 上传的输入文件默认保留 **24 小时**后自动清除；亦可通过 `DELETE /v1/files/{file_id}`（返回 `204`）随时提前物理销毁。 |

---

## 11.2 全局模型速查总表（Master Index）

> **⚠️ 调用端点路由铁律（`is_official: true` vs `is_official: false`）**：
> - **`is_official: true` 官方模型（下表未标 `⚠️ is_official: false` 的全部模型）**：直接调用免版本端点 `POST https://api.replicate.com/v1/models/{slug}/predictions`（请求体无需传 `version`）。
> - **`is_official: false` 版本锁定模型（下表显式标注 `⚠️ is_official: false`）**：包含 `replicate/flux-3-klein-image-lora`、`replicate/qwen-image-2.1-lora`、`prunaai/hidream-l1-full`、`prunaai/hidream-l1-dev`（仅 `hidream-l1-fast` 为 `is_official: true`），以及 `prunaai/z-image` 与 `prunaai/z-image-turbo-{img2img,inpaint,controlnet,lora}`（仅 `prunaai/z-image-turbo` 为 `is_official: true`）。此类模型若请求 `/v1/models/{slug}/predictions` 会直接报错，**必须调用 `POST https://api.replicate.com/v1/predictions` 并显式传入 `"version": "{owner}/{name}:{64位version_id}"`**（可通过 `GET /v1/models/{owner}/{name}` 读取 `latest_version.id` 动态解析缓存）。

| 厂商 | 模型 Slug | 核心能力定位 | 参考图字段名 & 上限 | `output` 返回类型 |
| :--- | :--- | :--- | :--- | :--- |
| **BFL** | `black-forest-labs/flux-schnell` *(含 `flux-schnell-lora`)* | 4步极速蒸馏文生图（`-lora` 支持外部 `lora_weights`） | 无 | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-dev` *(含 `flux-dev-lora`、`flux-krea-dev`)* | 开源权重高质量 T2I / I2I（`-lora` 双 LoRA；`krea-dev` 美学微调） | `image`（1张） | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-1.1-pro` | 旗舰高速商业文生图 + Redux | `image_prompt`（1张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-1.1-pro-ultra` *(含 `flux-1.1-pro-ultra-finetuned`)* | 4MP 超高分 / Raw 写实（`-finetuned` 必填 `finetune_id`） | `image_prompt`（1张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-kontext-pro` / `flux-kontext-max` | 指令式单图精准编辑 / 文生图（均衡 / 顶级排版保真） | `input_image`（1张，可选） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-kontext-dev` *(含 `flux-kontext-dev-lora`)* | 开源权重指令编辑（`dev` 必填 `input_image`；`-lora` 可选 + `lora_weights`） | `input_image`（1张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-2-pro` / `flux-2-max` | FLUX.2 商业主力 / 旗舰最高画质多图参考生成与编辑 | `input_images`（最多8张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-2-flex` | FLUX.2 精细可控版（可调步数/CFG/润色） | `input_images`（最多10张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-2-dev` | FLUX.2 开源权重版 | `input_images`（最多5张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-2-klein-4b` / `9b` | FLUX.2 4B/9B 蒸馏轻量生成/编辑（不含 LoRA 字段） | **`images`**（最多5张） | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-2-klein-4b-base` / `9b-base` / `4b-base-lora` / `9b-base-lora` | FLUX.2 Klein 未蒸馏基座（暴露 `guidance`/`go_fast`）与 `-base-lora` 外部 LoRA 版 | **`images`**（最多5张）+ `lora_weights` | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-3-image` | FLUX.3 4K 生图/编辑（Prompt 内嵌 JSON 框 + 布尔 `grounding`，无 `width`/`height`） | **`images`**（最多10张） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-3.1-image` | FLUX.3.1（`mode`、独立 `mask`、JSON 字符串 `bounding_boxes`、三态 `grounding`、`width`/`height`） | **`images`**（最多10张；带 `mask` 最多9张）+ `mask` | **`string` (uri)** |
| **BFL/Replicate** | `replicate/flux-3-klein-image-lora` **`[⚠️ is_official: false]`** | FLUX.3 Klein 开源权重蒸馏（16步）/基座 + LoRA（**须走 `/v1/predictions` + `version` hash**） | 无（支持 `lora_url`） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-fill-pro` | 商业级局部重绘（Inpaint）/ 8档快捷扩图 | `image` + `mask`（白改黑保，可选） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-fill-dev` | 开源权重 Inpaint + LoRA | `image` + `mask`（白改黑保，可选） | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-canny-pro` / `flux-depth-pro` | 商业 Canny 边缘 / Depth 深度控制（`guidance` 均默认 `30`；⚠️ BFL 原生已退役） | `control_image`（1张，必填） | **`string` (uri)** |
| **BFL** | `black-forest-labs/flux-canny-dev` / `flux-depth-dev` | 开源权重 Canny / Depth 结构控制生图（多张输出） | `control_image`（1张，必填） | **`string[]` (uri[])** |
| **BFL** | `black-forest-labs/flux-redux-dev` / `flux-redux-schnell` | 纯图像变体与重塑（`dev` 28步 / `schnell` 4步；⚠️ **无 `prompt` 字段**） | `redux_image`（1张，必填） | **`string[]` (uri[])** |
| **Google** | `google/gemini-2.5-flash-image` / `google/nano-banana` | Gemini 2.5 Flash 原生多模态生图与编辑（11种画幅） | `image_input`（多图） | **`string` (uri)** |
| **Google** | `google/nano-banana-pro` | Gemini 3 Pro Image（1K–4K + `safety_filter_level`） | `image_input`（最多14张） | **`string` (uri)** |
| **Google** | `google/nano-banana-2` | Gemini 3.1 Flash Image（**严格 1K–4K**，无 `512px` + 双搜索增强） | `image_input`（最多14张） | **`string` (uri)** |
| **Google** | `google/nano-banana-2-lite` | Nano Banana 2 极速低成本轻量版（覆盖全部 15 种超宽/超长比例） | `image_input`（最多14张） | **`string` (uri)** |
| **Google** | `google/nano-banana-2.1` | Nano Banana 2.1 升级版（1K–4K + 15种比例 + 双搜索增强） | `image_input`（最多14张） | **`string` (uri)** |
| **Google** | `google/nano-banana-3` | 原生透明背景/抠图/两档思考深度（`high`/`minimal`）/8K（11种画幅） | `image_input`（多图） | **`string` (uri)** |
| **ByteDance** | `bytedance/seedream-3` | 2K 中英双语文生图（默认 `"16:9"`） | 无 | **`string` (uri)** |
| **ByteDance** | `bytedance/dreamina-3.1` | 即梦 Dreamina 3.1 高美感中英文生图（1K/2K + `use_pre_llm`） | 无 | **`string` (uri)** |
| **ByteDance** | `bytedance/seedream-4` | 4K 统一文生图/单句编辑/组图 | `image_input`（多图） | **`string[]` (uri[])** |
| **ByteDance** | `bytedance/seedream-4.5` | 2K–4K 强化空间理解与多图编辑（12种比例） | `image_input`（1–14张） | **`string[]` (uri[])** |
| **ByteDance** | `bytedance/seedream-5-lite` | 2K/3K 内置推理轻量多图编辑（9种比例） | `image_input`（1–14张） | **`string[]` (uri[])** |
| **ByteDance** | `bytedance/seedream-5-pro` | 旗舰编辑 + **16层图像分层拆解**（9种比例） | `image_input`（1–10张） | **`string[]` (uri[])** |
| **Ideogram** | `ideogram-ai/ideogram-v3-turbo` / `v3-balanced` / `v3-quality` | V3 三档速度/画质（顶级排版/60+预设风格） | `image`+`mask`（黑改白保）、`style_reference_images` | **`string` (uri)** |
| **Ideogram** | `ideogram-ai/ideogram-v4-turbo` / `v4-balanced` / `v4-quality` | V4 三档文生图（自然语言 `prompt` 或结构化 `json_prompt`） | 无 | **`string` (uri)** |
| **Ideogram** | `ideogram-ai/ideogram-4-5` / `ideogram-4-6` | 统一生图与编辑（**`4-5` 仅 1K 默认 `"source"`**；**`4-6` 最高 4K 默认 `"auto"`**；`1–8` 张） | **`images`**（最多5张）+ `mask`（黑改白保） | **`string[]` (uri[])** |
| **Ideogram** | `ideogram-ai/ideogram-4-5-precise-edit` / `ideogram-4-6-precise-edit` | 局部无损高清精修（4.6 支持 `8192×8192` 原图，`context_window` 默认 `"auto"`） | `image`（必填）+ `mask`（黑改白保）+ `reference_images`（最多4张） | **`string[]` (uri[])** |
| **Ideogram** | `ideogram-ai/ideogram-character` | 单图角色面部/服饰跨场景一致性生图与局部重绘 | **`character_reference_image`**（1张，必填）+ 可选 `image`/`mask` | **`string` (uri)** |
| **Ideogram** | `ideogram-ai/layerize` | 平面设计图去文字与结构化图层拆解 | **`flat_graphic_image`**（1张，必填） | **`string[]` (uri[])** |
| **Recraft** | `recraft-ai/recraft-20b` / `recraft-20b-svg` | 20B 开源基础栅格与精细矢量图标/插画 SVG（丰富 `style`/`icon/*` 子类） | 无 | **`string` (uri)** |
| **Recraft** | `recraft-ai/recraft-v3` / `recraft-v3-svg` | V3 专业设计栅格 / 原生可编辑矢量 SVG | 无 | **`string` (uri)** |
| **Recraft** | `recraft-ai/recraft-v4` / `v4-pro` / `v4-svg` / `v4-pro-svg` | V4 设计品味栅格（1K/2K）与原生干净路径 SVG（`v4-pro-svg` 默认 `2048x2048`） | 无 | **`string` (uri)** |
| **Recraft** | `recraft-ai/recraft-v4-styles` / `v4-styles-pro` / `v4-styles-svg` / `v4-styles-pro-svg` | V4 品牌风格一致化栅格与 SVG（⚠️ `v4-styles` 用字符串；其余 3 款用数组！） | `v4-styles`: **`style_reference_urls`** (`string`)<br>其余3款: **`style_reference_images`** (`string[]`，`pro` 必填) | **`{ image: string, style_id: string \| null }`** |
| **Recraft** | `recraft-ai/recraft-v4.1` / `v4.1-pro` / `v4.1-utility` / `v4.1-utility-pro` / `v4.1-svg` / `v4.1-pro-svg` | V4.1 全系 6 变体（商业旗舰栅格 / **高吞吐低成本轻量加速 Utility** / 原生 SVG） | 无 | **`string` (uri)** |
| **Qwen** | `qwen/qwen-image` / `qwen-image-2512` | 一代中英复杂排版 T2I/I2I（`2512` 移除 LoRA 字段，支持自定义 `width`/`height`） | `image`（1张） | **`string[]` (uri[])** |
| **Qwen** | `qwen/qwen-image-edit` / `edit-plus` / `edit-2511` *(含 `edit-plus-lora`、`qwen-edit-multiangle`)* | 单图编辑（`edit`）与多图融合/多视角编辑（`edit-plus`/`2511` 支持数组） | `image`（`edit` 为单图 `string`；`plus`/`2511` 为 `string[]`） | **`string[]` (uri[])** |
| **Qwen** | `qwen/qwen-image-layered` | 单图拆解为前景、背景与阴影独立透明图层（`2–8` 层，默认 `4`） | `image`（1张，**必填**） | **`string[]` (uri[])** |
| **Qwen** | `qwen/qwen-image-2` / `qwen-image-2-pro` | 二代统一 T2I 与单图编辑 MMDiT（⚠️ **返回单 URI**） | `image`（1张 `string`，不支持数组） | **`string` (uri)** |
| **Alibaba/Replicate** | `replicate/qwen-image-2.1-lora` **`[⚠️ is_official: false]`** | Qwen Image 2.1 双 LoRA 推理（**须走 `/v1/predictions` + `version` hash**） | `image`（1张）+ **`reference_images`**（数组，合计≤10张） | **`string[]` (uri[])** |
| **Alibaba** | `alibaba/qwen-image-3` / `qwen-image-3-pro` | **⚠️ `alibaba/` 命名空间**：Qwen Image 3.0 / 3.0-Pro（⚠️ **返回单 URI**） | `image`（1张 `string`） | **`string` (uri)** |
| **Alibaba Wan** | `wan-video/wan-2.7-image` / `wan-2.7-image-pro` | 万相 2.7 图像（最多9图参考 / 12或18项封闭 `size` 枚举 / OpenAPI `num_outputs` ≤4） | **`images`**（最多9张） | **`string[]` (uri[])** |
| **Kuaishou** | `kwaivgi/kling-v4-image` | 可灵 Kling V4 图像生成、多图参考（`@image_1..10`）与连贯组图（2k/4k/8k） | **`reference_images`**（最多10张） | **`string[]` (uri[])** |
| **Tencent** | `tencent/hunyuan-image-3` | 腾讯混元 Image 3 高质量中英文生图 | 无 | **`string[]` (uri[])** |
| **MiniMax** | `minimax/image-01` | MiniMax Image-01 文生图与人像主体一致性生图（`1–9` 张） | **`subject_reference`**（1张人像参考） | **`string[]` (uri[])** |
| **OpenAI** | `openai/gpt-image-2` | OpenAI 二代原生图像与多图编辑（⚠️ 计划于 `2027-02-10` 停服，不支持透明底） | `input_images`（数组） | **`string[]` (uri[])** |
| **OpenAI** | `openai/gpt-image-2.5-flare` / `2.5-sunburst` | 2.5 双轨版（Flare 极速 / Sunburst 高精度编辑，支持透明底与显式像素比例） | `input_images`（数组） | **`string[]` (uri[])** |
| **OpenAI** | `openai/gpt-image-2.6-flare` / `2.6-sunburst` | 2.6（提速50% + `complexity` + **原生 GIF 动图［含图生动图］ / SVG 矢量**） | `input_images`（数组） | **`string[]` (uri[])** |
| **xAI** | `xai/grok-imagine-image` / `grok-imagine-image-quality` | Grok Imagine v1 极速版 & Quality 兼容路由（⚠️ **现底层切为 Grok 2.0 `low` 档**，`resolution` 默认 `"2k"`） | `image`（1张） | **`string` (uri)** *(v1 兼容 `string[]`)* |
| **xAI** | `xai/grok-imagine-image-2` | Grok Imagine v2（`1k`/`2k` 默认 `"2k"` + `low`/`medium`［真高画质］两档） | `image`（1张） | **`string` (uri)** |
| **Krea** | `krea/krea-3` *(另有 `krea/krea-2-large` / `krea-2-medium`)* | Krea 3 高审美多图参考生图与局部编辑（1k/2k + `thinking_mode`） | **`images`**（最多8张；`krea-2-*` 用 `style_reference_images`） | **`string` (uri)** |
| **Sourceful** | `sourceful/riverflow-v2.5-pro` / `riverflow-v2.5-fast` | Riverflow 2.5 商业设计/自定义字体/透明底（⚠️ **必填 `instruction` 而非 `prompt`**；Fast 最高 2K 无 4K） | **`init_images`**（Pro 最多10张 / Fast 最多4张） | **`string` (uri)** |
| **QuiverAI** | `quiverai/arrow-1.1` / `arrow-1.1-max` | Arrow 1.1 原生可编辑矢量 **SVG** 生成与视觉参考矢量化 | **`references`**（`1.1` 最多4张 / `max` 最多16张） | **`string` (`.svg` uri)** |
| **Runway** | `runwayml/gen4-image` / `gen4-image-turbo` | Runway Gen-4 多主体标签（`@tag`）一致性生图（720p/1080p） | **`reference_images`**（最多3张；⚠️ **`turbo` 必须 ≥1 张**）+ `reference_tags` | **`string` (uri)** |
| **LeonardoAI** | `leonardoai/lucid-origin` | Lucid Origin 多预设商业摄影/创意高清文生图（`standard`/`ultra`，`1–8` 张） | 无 | **`string[]` (uri[])** |
| **Stability** | `stability-ai/stable-diffusion-3.5-large` / `large-turbo` / `medium` | SD 3.5 三档文生图/图生图（Large/Medium `cfg` 默认 `5`） | `image`（1张） | **`string` (uri)** *(历史快照为 `string[]`)* |
| **PrunaAI** | `prunaai/p-image` / `p-image-lora` | Pruna 编译加速文生图与 LoRA 挂载（默认 `"16:9"`） | 无（支持 `lora_weights`） | **`string` (uri)** |
| **PrunaAI** | `prunaai/p-image-edit` / `p-image-edit-lora` | Pruna 极速多图指令编辑与 LoRA 编辑 | **`images`**（`p-image-edit` **必填**） | **`string` (uri)** |
| **PrunaAI** | `prunaai/p-image-ideogram` | Pruna 加速版排版生图（5档 `thinking` 默认 `"high"`，1K/2K） | 无 | **`string` (uri)** |
| **PrunaAI** | `prunaai/p-image-try-on` | Pruna 电商虚拟试穿官方模型 | **`person_image`**（必填）+ **`garment_images`**（数组必填）+ `reference_pose` | **`string` (uri)** |
| **PrunaAI** | `prunaai/flux-fast` / `flux-kontext-fast` | Pruna 极致加速版 FLUX 文生图与 Kontext 编辑 | `flux-kontext-fast` 必填 **`img_cond_path`**（1张） | **`string` (uri)** |
| **PrunaAI** | `prunaai/z-image-turbo` *(衍生 `z-image` 及 `turbo-{img2img,inpaint,controlnet,lora}` 为 **`[⚠️ is_official: false]`**)* | Tongyi-MAI 6B 8步极速生图（**仅 `z-image-turbo` 为 `is_official: true`**） | 无（衍生版支持 `image` / `mask_image` / `control_image`） | **`string` (uri)** *(⚠️ `turbo-lora` 为 **`string[]`**)* |
| **PrunaAI** | `prunaai/hidream-l1-fast` *(另有 `hidream-l1-full` / `dev` 为 **`[⚠️ is_official: false]`**)* | Pruna 加速版 **HiDream-I1**（**仅 `fast` 为 `is_official: true`**；`speed_mode` 含必选 Emoji！） | 无 | **`string` (uri)** |
| **Bria** | `bria/image-3.2` | 100% 商用合规授权文生图（`guidance_scale` 严格 `3–5`） | 无 | **`string[]` (uri[])** |
| **Bria** | `bria/fibo` / `bria/fibo-edit` *(另有 `expand-image`、`remove-background`、`eraser`、`product-packshot`、`genfill`)* | 100% 商用合规 JSON 结构化可控生图与局部编辑（`guidance_scale` 严格 `3–5`） | **`image`**（1张 `string`，`fibo-edit`/`eraser`/`genfill` 另含 `mask`） | **`string` (uri)** *(⚠️ `genfill` 为 **`string[]`**)* |

> **⚠️ 已下架 / 404 历史模型避坑注记**：
> - **Google Imagen 全系已下架（404）**：`google/imagen-4`、`google/imagen-4-ultra`、`google/imagen-4-fast`、`google/imagen-3`、`google/imagen-3-fast` 已随 Google 上游停服从 Replicate 官方仓库移除，请求直接返回 `HTTP 404`，请全面迁移至 `google/nano-banana-3` / `2.1` / `2-lite`。
> - **OpenAI 一代模型已下架（404）**：`openai/gpt-image-1` 与 `openai/gpt-image-1.5` 已随 OpenAI 上游于 2026 年 10–12 月关停而从 Replicate 下架（返回 `HTTP 404`），请直接切换至 `openai/gpt-image-2.6-flare` 或 `openai/gpt-image-2.6-sunburst`。

---

## 11.3 官方主流生图模型逐模型 `input` 全量参数详解

### 11.3.1 Black Forest Labs（FLUX 系列）

#### 11.3.1.1 `black-forest-labs/flux-schnell`
- **定位**：Apache 2.0 极速 4 步蒸馏文生图模型，延迟最低。
- **`output` 类型**：**`string[]`（URI 字符串数组）**，长度等于 `num_outputs`。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 生成图像的文本提示词。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"21:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"3:4"`, `"4:3"`, `"9:16"`, `"9:21"` | 输出画幅比例。 |
| `megapixels` | `string` | 默认 `"1"` | `"1"`, `"0.25"` | 近似输出像素量（百万像素）。 |
| `num_outputs` | `integer` | 默认 `1` | `1` – `4` | 单次生成张数。 |
| `num_inference_steps` | `integer` | 默认 `4` | `1` – `4` | 去噪步数（推荐保持 `4`）。 |
| `go_fast` | `boolean` | 默认 `true` | `true` / `false` | 开启 fp8 量化加速推理；关闭则以原始 bf16 精度运行。⚠️ **开启 `go_fast=true` 时即使固定 `seed`，输出结果也不具备严格确定性复现**。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子，用于复现结果。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出图片格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 有损压缩质量（对 `png` 无效）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 是否关闭安全内容检测。 |

---

#### 11.3.1.2 `black-forest-labs/flux-dev`
- **定位**：12B 开源权重高质量模型，支持文生图与图生图（img2img）。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `image` | `string` (URI) | 可选（`null`） | URL / Data URI | 图生图输入参考图；传入时输出画幅比例自动匹配该图。 |
| `prompt_strength` | `number` | 默认 `0.8` | `0` – `1` | 图生图重绘强度（`1.0` 表示完全重绘、丢弃原图信息）。 |
| `guidance` | `number` | 默认 `3.5` | `0` – `10` | 引导系数；较低值（`2`–`3.5`）画面更自然写实。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | 同 `flux-schnell` | 输出画幅比例（传入 `image` 时被忽略）。 |
| `megapixels` | `string` | 默认 `"1"` | `"1"`, `"0.25"` | 近似输出百万像素。 |
| `num_outputs` | `integer` | 默认 `1` | `1` – `4` | 单次生成张数。 |
| `num_inference_steps` | `integer` | 默认 `28` | `1` – `50` | 去噪步数（推荐 `28`–`50`）。 |
| `go_fast` | `boolean` | 默认 `true` | `true` / `false` | 开启 `flux-dev` 自身的 fp8/编译加速推理（仍按 28 步执行，并非官方 README 误粘的切换至 `flux-schnell`）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量（对 `png` 无效）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 关闭安全过滤器。 |

---

#### 11.3.1.3 `black-forest-labs/flux-1.1-pro`
- **定位**：BFL 闭源商业高速主力文生图模型，支持 Flux Redux 参考图引导与自定义分辨率。
- **`output` 类型**：**`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"3:4"`, `"4:3"`, `"custom"` | 输出比例；设为 `"custom"` 时启用 `width`/`height`。 |
| `width` | `integer` | 可选 | `256` – `1440`（32 的倍数） | 仅 `aspect_ratio="custom"` 时生效，非 32 倍数自动四舍五入。 |
| `height` | `integer` | 可选 | `256` – `1440`（32 的倍数） | 仅 `aspect_ratio="custom"` 时生效，非 32 倍数自动四舍五入。 |
| `image_prompt` | `string` (URI) | 可选（`null`） | JPEG / PNG / GIF / WebP | Flux Redux 构图/风格参考图，结合 `prompt` 共同引导生成。 |
| `prompt_upsampling` | `boolean` | 默认 `false` | `true` / `false` | 开启后由服务端自动扩展润色提示词以增强细节与创意。 |
| `safety_tolerance` | `integer` | 默认 `2` | `1` – `6` | 安全审查宽松度（`1` 最严格，`6` 最宽松）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出图片格式（⚠️ 实测临时文件 URL 后缀偶发与请求格式不一致，如传 `"webp"` 返回 `.jpg` 后缀链接，转存时应以 HTTP `Content-Type` 或图片魔数为准）。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 压缩质量（对 `png` 无效）。 |

---

#### 11.3.1.4 `black-forest-labs/flux-1.1-pro-ultra`
- **定位**：最高 **400 万像素（4MP）** 超高分辨率版本，提供 Raw 模式消除“AI 塑料感”。
- **`output` 类型**：**`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"21:9"`, `"16:9"`, `"3:2"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"2:3"`, `"9:16"`, `"9:21"` | 输出画幅比例（不支持 `custom` 像素宽高）。 |
| `raw` | `boolean` | 默认 `false` | `true` / `false` | 开启 Ultra Raw 模式，生成更自然、少后期修饰的真实摄影质感。 |
| `image_prompt` | `string` (URI) | 可选（`null`） | URL / Data URI / Base64 | Flux Redux 参考图，引导画面构图或色调。 |
| `image_prompt_strength` | `number` | 默认 `0.1` | `0` – `1` | 文本提示词与 `image_prompt` 之间的融合权重。 |
| `safety_tolerance` | `integer` | 默认 `2` | `1` – `6` | 安全过滤宽松度（`1` 最严格，`6` 最宽松）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出格式（注意默认是 `"jpg"` 而非 `webp`）。 |

> **官方微调变体 `black-forest-labs/flux-1.1-pro-ultra-finetuned`（`is_official: true`，`output: string`）**：在 `flux-1.1-pro-ultra` 全部字段基础上将 **`finetune_id`（`string`）列为必填（`required: ["prompt", "finetune_id"]`）**，并新增 `finetune_strength`（`number`，默认 `1`，范围 `0`–`2`），用于加载用户在 BFL 训练的商业微调权重。

---

#### 11.3.1.5 FLUX.1 Kontext 指令式编辑系列（`flux-kontext-pro` / `flux-kontext-max` / `flux-kontext-dev` / `flux-kontext-dev-lora`）

- **定位**：基于自然语言指令进行上下文一致的精准修图、角色/物体保持与局部修改（其中商业版 `pro`/`max` 及 `flux-kontext-dev-lora` 的 `input_image` 为可选，兼容纯文生图；开源基础版 `flux-kontext-dev` 的 `input_image` **必填**，仅用于图像编辑）。
- **`output` 类型**：四者均为 **`string`（单个 URI 字符串）**。

##### A. `black-forest-labs/flux-kontext-pro` 与 `black-forest-labs/flux-kontext-max`（商业闭源，共用 Schema）
- `flux-kontext-pro`：速度与编辑保真度均衡的主力版。
- `flux-kontext-max`：顶级画质、最高指令遵循度与文字排版编辑能力。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 自然语言编辑指令或文生图描述。 |
| `input_image` | `string` (URI) | 可选（`null`） | JPEG / PNG / GIF / WebP | 待编辑的源图像（注意字段名为单数 `input_image`）。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | `"match_input_image"`, `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"21:9"`, `"9:21"`, **`"2:1"`**, **`"1:2"`**（共 14 项） | 输出画幅；默认自动匹配输入图比例。 |
| `prompt_upsampling` | `boolean` | 默认 `false` | `true` / `false` | 开启内部 LLM 自动改写与丰富提示词。 |
| `safety_tolerance` | `integer` | 默认 `2` | `0` – `6`（含输入图时上限通常为 `2`） | 安全过滤宽松度（`0` 最严，`6` 最宽）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"png"` | `"png"`, `"jpg"` | 输出格式（默认 `"png"`）。 |

##### B. `black-forest-labs/flux-kontext-dev` 与 `black-forest-labs/flux-kontext-dev-lora`（开源权重编辑与 LoRA 版）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 图像编辑（或 `-lora` 文生图）指令。 |
| `input_image` | `string` (URI) | `dev` **必填**<br>`dev-lora` 可选 | JPEG / PNG / GIF / WebP | 待编辑源图像 URL / Data URI（⚠️ `flux-kontext-dev` 严格必填；`flux-kontext-dev-lora` 为可选）。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | `"match_input_image"`, `"1:1"`, `"16:9"`, `"21:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"3:4"`, `"4:3"`, `"9:16"`, `"9:21"`（12 项，无 `"2:1"`/`"1:2"`） | 输出画幅比例。 |
| `guidance` | `number` | 默认 `2.5` | `0` – `10` | 引导系数。 |
| `num_inference_steps` | `integer` | **`dev` 默认 `28`**<br>`dev-lora` 默认 `30` | **`4` – `50`** | 去噪推理步数。 |
| `megapixels` *(仅 `dev-lora`)* | `string` | 默认 `"1"` | `"1"`, `"0.25"` | 输出近似百万像素。 |
| `lora_weights` / `lora_strength` *(仅 `dev-lora`)* | `string` / `number` | 可选 / 默认 `1` | `.safetensors` URL / 浮点数 | 外部 Kontext LoRA 权重链接与融合强度（注意字段名为 `lora_strength`）。 |
| `go_fast` | `boolean` | 默认 `true` | `true` / `false` | 开启推理加速优化。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量（对 `png` 无效）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 是否关闭 NSFW 安全过滤器。 |

---

#### 11.3.1.6 FLUX.2 全家桶（Replicate 全系官方 Slug 与 Schema）

Replicate 上已完整托管 BFL 新一代 **FLUX.2** 全系列，原生统一了 **文生图 + 多图参考编辑**：

| 官方 Slug | 定位 | 参考图字段与上限 | `output` 类型 |
| :--- | :--- | :--- | :--- |
| `black-forest-labs/flux-2-pro` | 生产级主力商业模型 | `input_images`（最多 **8** 张） | **`string` (uri)** |
| `black-forest-labs/flux-2-max` | 旗舰最高画质与提示词遵循 | `input_images`（最多 **8** 张） | **`string` (uri)** |
| `black-forest-labs/flux-2-flex` | 暴露 `steps`/`guidance` 的精细可控商业版 | `input_images`（最多 **10** 张） | **`string` (uri)** |
| `black-forest-labs/flux-2-dev` | 开源权重版（支持 `go_fast`） | `input_images`（最多 **5** 张） | **`string` (uri)** |
| `black-forest-labs/flux-2-klein-4b` | 4B 4 步蒸馏亚秒级模型（⚠️ 蒸馏标准版无 LoRA 字段） | **`images`**（最多 **5** 张） | **`string[]` (uri[])** |
| `black-forest-labs/flux-2-klein-9b` | 9B 蒸馏高保真轻量模型（⚠️ 蒸馏标准版无 LoRA 字段） | **`images`**（最多 **5** 张） | **`string[]` (uri[])** |
| `flux-2-klein-4b-base-lora` / `9b-base-lora` *(及 `4b-base` / `9b-base`)* | 未蒸馏基座及支持外部 `lora_weights` 挂载的专用变体 | **`images`**（最多 **5** 张） | **`string[]` (uri[])** |

##### A. `black-forest-labs/flux-2-pro` 与 `black-forest-labs/flux-2-max`（共用 Schema）
- **`output` 类型**：**`string`（单个 URI 字符串）**（⚠️ 两者均**不暴露** `prompt_upsampling`，仅 `flux-2-flex` 提供该开关——切勿照搬 Replicate 网页上 `flux-2-pro` 历史示例残留的 `"prompt_upsampling": false`，否则触发 `HTTP 422`）。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图或多图参考编辑提示词（可用 `"image 1"` / `"image 2"` 指代参考图）。 |
| `input_images` | `string[]` (URI[]) | 默认 `[]` | 最多 **8 张**（JPEG/PNG/GIF/WebP） | 多图参考/风格迁移/角色一致性输入列表。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"match_input_image"`, `"1:1"`, `"16:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"3:4"`, `"4:3"`, `"custom"` | 输出比例；`"match_input_image"` 匹配首张参考图；`"custom"` 启用 `width`/`height`。 |
| `resolution` | `string` | 默认 `"1 MP"` | `"match_input_image"`, `"0.5 MP"`, `"1 MP"`, `"2 MP"`, `"4 MP"` | 像素分辨率（推荐 ≤2 MP，最大尺寸 2048×2048；`aspect_ratio="custom"` 时忽略）。 |
| `width` | `integer` | 可选 | `256` – `2048`（**16 的倍数**） | 仅 `aspect_ratio="custom"` 时生效，非 16 倍数自动取整。 |
| `height` | `integer` | 可选 | `256` – `2048`（**16 的倍数**） | 仅 `aspect_ratio="custom"` 时生效，非 16 倍数自动取整。 |
| `safety_tolerance` | `integer` | 默认 `2` | `1` – `5` | 安全审查宽松度（`1` 最严，`5` 最宽）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量（对 `png` 无效）。 |

##### B. `black-forest-labs/flux-2-flex`
- **`output` 类型**：**`string`（单个 URI 字符串）**。
- 与 `flux-2-pro` Schema 基本一致，差异如下：
  - `input_images` 上限扩大至 **最多 10 张**；
  - 新增 **`steps`**（`integer`，默认 `30`，范围 `1`–`50`）：推理步数；
  - 新增 **`guidance`**（`number`，默认 `4.5`，范围 `1.5`–`10`）：引导系数；
  - 新增 **`prompt_upsampling`**（`boolean`，默认值为 **`true`**）：自动润色提示词（默认开启）。

##### C. `black-forest-labs/flux-2-dev`
- **`output` 类型**：**`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `input_images` | `string[]` (URI[]) | 默认 `[]` | 最多 **5 张**（JPEG/PNG/GIF/WebP） | 参考图列表（⚠️ Replicate 封装上限为 **5 张**，忽略官方 README 照搬上游的 10 张文案）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"match_input_image"`, `"1:1"`, `"16:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"3:4"`, `"4:3"`, `"custom"` | 输出比例。 |
| `width` / `height` | `integer` | 可选 | `256` – `1440`（**32 的倍数**） | 仅 `aspect_ratio="custom"` 时生效。 |
| `go_fast` | `boolean` | 默认 `true` | `true` / `false` | 开启加速推理优化。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出质量（对 `png` 无效）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 关闭安全过滤器。 |

##### D. `black-forest-labs/flux-2-klein-4b` 与 `black-forest-labs/flux-2-klein-9b`
- **特别注意差异**：参考图字段名为 **`images`**（而非 `input_images`），分辨率字段名为 **`output_megapixels`**，且 **`output` 为数组 `string[]`**！
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图或编辑指令。 |
| `images` | `string[]` (URI[]) | 默认 `[]` | 最多 **5 张**（JPEG/PNG/GIF/WebP） | 多图参考/编辑输入（注意不是 `input_images`）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"match_input_image"` 及标准比例 | 画幅比例。 |
| `output_megapixels` | `string` | 默认 `"1"` | `"0.25"`, `"0.5"`, `"1"`, `"2"`, `"4"` | 输出分辨率（百万像素；⚠️ 勿照搬 `flux-2-klein-9b` 旧示例残留的 `"megapixels"` 键名，否则报 `422`）。 |
| `go_fast` | `boolean` | 默认 `false`（**仅 `4b`/`9b` 与 `4b-base`/`9b-base` 含此项**） | `true` / `false` | 开启额外加速优化（⚠️ **`-base-lora` 无此字段**）。 |
| `guidance` | `number` | **仅纯基座 `4b-base` / `9b-base` 支持，默认 `4`** | **`1` – `10`** | 未蒸馏基座模型的 CFG 引导系数（⚠️ **蒸馏版 `4b`/`9b` 与 LoRA 版 `-base-lora` 均无此字段**，向 `-base-lora` 传 `guidance` 会直接报 `HTTP 422`！）。 |
| `lora_weights` | `string[]` | **仅 `-base-lora` 变体支持** | URL 数组 | ⚠️ 蒸馏版 `flux-2-klein-4b`/`9b` 与纯基座 `4b-base`/`9b-base` 无此字段；挂载外部 LoRA 必须调用 `black-forest-labs/flux-2-klein-4b-base-lora` 或 `9b-base-lora`。 |
| `lora_scales` | `number[]` | **仅 `-base-lora` 变体支持** | 浮点数数组（默认每项 `1.0`） | 对应每个 LoRA 的融合强度。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"`, `"webp"` | 输出格式（默认 `"jpg"`）。 |
| `output_quality` | `integer` | 默认 `95` | `0` – `100` | 输出压缩质量（默认 `95`，对 `png` 无效）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 是否关闭安全过滤。 |

---

#### 11.3.1.7 FLUX.1 Tools（局部重绘 / 边缘控制 / 深度控制 / 图像变体）

##### A. `black-forest-labs/flux-fill-pro`（商业级 Inpainting / Outpainting）与 `flux-fill-dev`
- **`output` 类型**：`flux-fill-pro` 为 **`string`（单个 URI 字符串）**；`flux-fill-dev` 为 **`string[]`（URI 数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 描述遮罩区域要填充/重绘的内容。 |
| `image` | `string` (URI) | **必填** | JPEG / PNG / GIF / WebP | 源图像（可自带透明 Alpha 通道作为遮罩）。 |
| `mask` | `string` (URI) | 可选（`null`） | 黑白遮罩图 | **白色 = 重绘区域，黑色 = 保留区域**。使用 `outpaint` 或 PNG Alpha 透明通道时可留空。 |
| `outpaint` | `string` | 默认 `"None"` | **完整 8 项枚举**：`"None"`, `"Zoom out 1.5x"`, `"Zoom out 2x"`, `"Make square"`, `"Left outpaint"`, `"Right outpaint"`, `"Top outpaint"`, `"Bottom outpaint"` | 一键扩图模式；启用非 `"None"` 时忽略 `mask`。 |
| `steps` | `integer` | 默认 `50` | `15` – `50` | 扩散步数。 |
| `guidance` | `number` | 默认 `60` | `1.5` – `100` | 提示词遵循度与图像质量权衡。 |
| `prompt_upsampling` | `boolean` | 默认 `false` | `true` / `false` | 自动改写扩展提示词。 |
| `safety_tolerance` | `integer` | 默认 `2` | `1` – `6` | 安全审查宽松度。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出格式。 |

> **开源变体 `black-forest-labs/flux-fill-dev`（`is_official: true`，`output: string[]`）**：**仅 `prompt` 与 `image` 必填（`mask` 在 Schema 中同样为可选，可由带 Alpha 通道的 `image` 提供遮罩）**；`megapixels` 默认 `"1"` 且枚举扩展包含 **`"match_input"`**（`["1", "0.25", "match_input"]`）；其余参数含 `num_outputs`（`1`–`4`，默认 `1`）、`num_inference_steps`（`1`–`50`，默认 `28`）、`guidance`（`0`–`100`，默认 `30`）、`lora_weights` / `lora_scale`（默认 `1`，`-1`–`3`；注：该端点**无 `go_fast` 参数**，忽略参数描述中复制残留的 `1.5x` 乘数说明）、`output_format`（默认 `"webp"`）、`output_quality`（默认 `80`）、`disable_safety_checker`（默认 `false`）。

##### B. `black-forest-labs/flux-canny-pro` / `flux-depth-pro` 及开源版 `flux-canny-dev` / `flux-depth-dev`
- **⚠️ 上游生命周期警示**：BFL 官方原生 API 已于 **`2025-10-31`** 正式停用商业版 `flux-pro-1.0-canny` 与 `flux-pro-1.0-depth`，调用前请核查实时可用性；开源官方版 `black-forest-labs/flux-canny-dev` 与 `black-forest-labs/flux-depth-dev`（均 `is_official: true`）持续由 Replicate 托管，新项目亦推荐迁移至 FLUX.2 / FLUX.3 多图编辑工作流。
- **`output` 类型**：`flux-canny-pro` / `flux-depth-pro` 为 **`string`（单 URI）**；`flux-canny-dev` / `flux-depth-dev` 为 **`string[]`（URI 数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `control_image` | `string` (URI) | **必填** | JPEG / PNG / GIF / WebP | 用于提取 Canny 边缘或 Depth 深度图的结构参考图（**只需传单张普通 RGB 原图，服务端自动计算提取边缘/深度图**，忽略 `flux-depth-dev` README“同时传原图与深度图”的错误文案）。 |
| `steps` | `integer` | 默认 `50` | `15` – `50` | 商业版 `pro` 扩散步数（开源版 `-dev` 字段名为 `num_inference_steps`，默认 `28`，`1`–`50`）。 |
| `guidance` | `number` | **`flux-canny-pro` & `flux-depth-pro` 均默认 `30`** | `1` – `100` | 结构与提示词引导系数（注：开源版 `flux-canny-dev` 默认 `30`，`flux-depth-dev` 默认 `10`，范围 `0`–`100`）。 |
| `prompt_upsampling` | `boolean` | 默认 `false` | `true` / `false` | 自动扩展提示词（仅商业版 `pro`）。 |
| `safety_tolerance` | `integer` | 默认 `2` | `1` – `6` | 安全过滤宽松度（开源版 `-dev` 改用 `disable_safety_checker` + `megapixels` `["1","0.25","match_input"]` + `num_outputs` `1–4`）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | `pro`: 默认 `"jpg"`<br>`dev`: 默认 `"webp"` | `pro`: `"jpg"`, `"png"`<br>`dev`: `"webp"`, `"jpg"`, `"png"` | 输出格式。 |

##### C. `black-forest-labs/flux-redux-dev` 与 `black-forest-labs/flux-redux-schnell`（图像变体与风格重塑）
- **`output` 类型**：两者均为 **`string[]`（URI 字符串数组）**（均 `is_official: true`；`flux-redux-schnell` 为 4 步极速版，无 `guidance` 字段）。
- **⚠️ HTTP 422 避坑（无 `prompt` 参数！）**：这两款纯图像变体模型**完全不支持文本 `prompt` 字段**（由 `redux_image` 彻底替代提示词，官方 README 声称“传入图片和修改描述”系错误文案，传入 `prompt` 会直接报 `422`；若需图文联合引导请改用 `flux-1.1-pro` 的 `image_prompt` 或 FLUX.2 / FLUX.3）。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `redux_image` | `string` (URI) | **必填** | URL / Data URI | 用于生成视觉变体的源参考图（注意字段名为 `redux_image`）。 |
| `aspect_ratio` | `string` | **默认 `"1:1"`** | `"1:1"`, `"16:9"`, `"21:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"3:4"`, `"4:3"`, `"9:16"`, `"9:21"` | 输出画幅比例（`dev` 与 `schnell` 默认均为 `"1:1"`）。 |
| `guidance` *(仅 `redux-dev`)* | `number` | 默认 `3` | `0` – `10` | 引导系数（`redux-schnell` 无此字段）。 |
| `num_inference_steps` | `integer` | `dev`: 默认 `28`（`1`–`50`）<br>`schnell`: 默认 `4`（`1`–`4`） | 整数 | 去噪步数。 |
| `num_outputs` | `integer` | 默认 `1` | `1` – `4` | 单次生成张数。 |
| `megapixels` | `string` | 默认 `"1"` | `"1"`, `"0.25"` | 近似百万像素。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 关闭安全过滤器。 |

---

#### 11.3.1.8 FLUX.3 图像系列（2026 下半年最新上线：`flux-3-image` / `flux-3.1-image` / FLUX.3 Klein）

> **⚠️ 区分音视频与图像 Slug**：`black-forest-labs/flux-3` 是 BFL 基于统一 Self-Flow 架构的**音视频多模态生成模型**（输出 `.mp4`），`black-forest-labs/flux-video-upscale` 是视频超分工具；**纯图像生成与编辑**须使用下方带 `-image` 的官方 slug。

##### A. `black-forest-labs/flux-3-image` 与 `black-forest-labs/flux-3.1-image`（核心参数差异分列）
- **定位与版本差异（⚠️ 勿混为一谈）**：
  - **`black-forest-labs/flux-3-image`**（2026-10）：BFL 3.0 旗舰文生图与编辑模型，支持最多 10 张 `images` 参考图与最高 4K（16.82MP），在 Replicate 上**已暴露 `output_format` 与 `output_quality`**，但**无独立的 `mask`、`bounding_boxes`、`mode`、`width`/`height`、`seed` 字段**（边界框需以 JSON 数组内嵌于 `prompt` 末尾，`grounding` 为布尔开关）。
  - **`black-forest-labs/flux-3.1-image`**（2026-12 GA）：全面增强版，新增 **`mode`**（`quality` / `fast`）、独立 **`mask`** 涂抹重绘、独立 **`bounding_boxes`（⚠️ 在 Replicate 上类型为 JSON 序列化 `string`）**、无 16 倍数限制的自定义 **`width`/`height`**（`177`–`16384`，覆盖 `aspect_ratio`/`resolution`），并将 **`grounding`** 升级为三态字符串（`off` / `auto` / `force`）。
- **`output` 类型**：两者 Schema 均为 **`string`（单个 URI 字符串）**（注：`flux-3.1-image` 早期预览快照曾返回单元素数组 `string[]`，现役 GA 版本已统一返回单 `string`，解析层统一走 `extractImageUrls` 双态兼容最稳妥）。

| 参数名 | 类型 | 适用模型 | 必填 / 默认值 | 取值范围 / 枚举与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 3.0 & 3.1 | **必填** | 文生图或编辑指令；`flux-3-image` 通过在 Prompt 末尾嵌入 JSON 数组（`[{"id": "apple_1", "bbox": [0.3, 0.35, 0.6, 0.65], "desc": "..."}]`）实现定位，`flux-3.1-image` 可搭配 `bounding_boxes` 字段与 `<id>` 占位符。 |
| `images` | `string[]` (URI[]) | 3.0 & 3.1 | 默认 `[]` | 最多 **10 张**参考图（`flux-3.1-image` 传入 `mask` 时最多 **9 张**；注意字段名为 `images`，与 FLUX.2 Pro 的 `input_images` 不同）。 |
| `mask` | `string` (URI) | **仅 `flux-3.1-image`** | 可选（`null`） | 局部编辑涂抹遮罩：**白色 = 编辑重绘区域，黑色 = 锁定保留区域**（⚠️ `flux-3-image` 不支持此字段）。 |
| `mode` | `string` | **仅 `flux-3.1-image`** | 默认 `"quality"` | `"quality"`（精绘 4K 与多图一致性）或 `"fast"`（低延迟高频批量与预览）；`flux-3-image` 无此字段。 |
| `resolution` | `string` | 3.0 & 3.1 | `3.0`: `"1k"`<br>`3.1`: `"auto"` | • **`flux-3-image`（严格 5 项，⚠️ 不含 `"match_input"`）**：`"768sq"`, `"1k"`, `"1.5k"`, `"2k"`, `"4k"`<br>• **`flux-3.1-image`（完整 15 项，不含 `"1.5k"`）**：`"auto"`, `"match_first_image"`, `"1MP"`, `"2MP"`, `"4MP"`, `"8MP"`, `"12MP"`, `"16MP"`, `"1k"`, `"2k"`, `"4k"`, `"hd"`, `"fhd"`, `"qhd"`, `"uhd"` |
| `aspect_ratio` | `string` | 3.0 & 3.1 | 默认 `"auto"` | `"auto"`, `"21:9"`, **`"2:1"`**, `"16:9"`, `"3:2"`, **`"7:5"`**, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"5:7"`, `"2:3"`, `"9:16"`, **`"1:2"`**, `"9:21"`（`3.0` 共 16 项；`3.1` 另含 `"match_first_image"` 共 17 项，`3.1` 传入 `width`/`height` 时忽略）。 |
| `width` / `height` | `integer` | **仅 `flux-3.1-image`**（成对传入） | 可选（`null`） | 自定义精确像素尺寸（**`177` – `16384`**，覆盖 `resolution` 与 `aspect_ratio`；⚠️ `flux-3-image` 无 `width`/`height`）：面积 `0.25–16.82MP`，宽高比 ≤ 8:1，**无 16 倍数限制**。 |
| `bounding_boxes` | **`string`（JSON 数组字符串）** | **仅 `flux-3.1-image`** | 可选（`null`） | ⚠️ **高危类型避坑**：在 Replicate 的 `flux-3.1-image` Schema 中，该字段类型为 **`string`（经 `JSON.stringify` 序列化的 JSON 数组字符串，而非原生 JSON 数组！）**，直接传 `[{...}]` 数组会触发 HTTP `422`！示例：`"[{\"id\": \"bg_1\", \"bbox\": [0.0, 0.0, 1.0, 1.0], \"desc\": \"studio backdrop\"}]"`（最多 **32 框**，`[y_min, x_min, y_max, x_max]` 归一化 `0.0–1.0`）。 |
| `grounding` | `boolean` (3.0)<br>`string` (3.1) | 3.0 & 3.1（类型不同！） | `3.0`: `true`<br>`3.1`: `"off"` | 联网搜索增强：<br>• **`flux-3-image` 为布尔 `true` / `false`**<br>• **`flux-3.1-image` 为三态字符串 `"off"` / `"auto"` / `"force"`** |
| `safety_tolerance` | `integer` | 3.0 & 3.1 | 默认 `2` | `0` – `4`（上限收窄为 **`4`**，区别于 FLUX.2 的 `5` 和 FLUX.1 的 `6`，传 5/6 会报 `422`）。 |
| `output_format` | `string` | **3.0 & 3.1 均支持** | **两者均默认 `"webp"`** | 严格 3 项枚举 **`"webp"`, `"jpg"`, `"png"`**（⚠️ **均不含 `"jpeg"`**，传 `"jpeg"` 会报 `422`！）。 |
| `output_quality` | `integer` | **3.0 & 3.1 均支持** | 默认 `80` | `0` – `100`（有损压缩质量，对 `png` 无效；注意两者均不暴露 `seed`）。 |

##### B. FLUX.3 Klein Image：`replicate/flux-3-klein-image-lora`（⚠️ `is_official: false`）
- **⚠️ 端点路由避坑**：`replicate/flux-3-klein-image-lora` 在 Replicate 元数据中为 **`is_official: false`**，**不能调用免版本 `/v1/models/replicate/flux-3-klein-image-lora/predictions`**！必须调用 **`POST https://api.replicate.com/v1/predictions`** 并显式携带 **`"version": "replicate/flux-3-klein-image-lora:{64位version_id}"`**（可通过 `GET /v1/models/replicate/flux-3-klein-image-lora` 读取 `latest_version.id`）。
- **`output` 类型**：**`string`（单个 URI 字符串，通常为 PNG）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `width` / `height` | `integer` | 默认 `1024` | `64` – `4096` | 输出像素宽高。 |
| `distilled` | `boolean` | 默认 `true` | `true` / `false` | `true` 启用 16 步 flow-map 蒸馏采样；`false` 切换为 50 步 CFG 基座模型。 |
| `num_inference_steps` | `integer` | 默认 `0` | **`0` – `100`** | 设为 `0` 时自动应用推荐步数（蒸馏 `16` 步 / 基座 `50` 步）。 |
| `guidance` | `number` | 默认 `3.5` | `1` – `10` | 基座模型 CFG 引导系数（`distilled=true` 时忽略）。 |
| `upsample_prompt` | `boolean` | 默认 `true` | `true` / `false` | 自动扩写构图与光影细节（⚠️ **挂载含触发词的 `lora_url` 时务必显式设为 `false`**，否则自动重写提示词会破坏/丢失 LoRA 触发词！）。 |
| `lora_url` | `string` | 可选（`null`） | 单 URL / JSON 列表 / 逗号或换行分隔多 URL | 自定义 FLUX.3 Klein LoRA `.safetensors` 链接。 |
| `lora_scale` / `lora_scales` | `number` / `string` | **`lora_scale` 默认 `1`** | `-3` – `3` / 逗号或 JSON 列表 | 单 LoRA 权重系数（默认 `1`）或多 LoRA 权重列表字符串。 |
| `seed` | `integer` | 默认 `-1` | `-1`（随机）或正整数 | 随机种子。 |

---

#### 11.3.1.9 BFL 官方认证 LoRA 与美学微调路由（`flux-dev-lora` / `flux-schnell-lora` / `flux-krea-dev`）
- **定位**：以下 3 个路由均为 **`is_official: true`** 官方模型（可直接调用 `/v1/models/{slug}/predictions`），**`output` 全部为 `string[]`（URI 数组）**：
  - **`black-forest-labs/flux-dev-lora`**：在 `flux-dev` 全部字段（`guidance` 默认改为 `3`）基础上新增 **`lora_weights`**（`string`，支持 Replicate / HuggingFace / CivitAI 权重链接）、**`lora_scale`**（默认 `1`，`-1`–`3`）、**`extra_lora`** / **`extra_lora_scale`**（第二路叠加 LoRA，默认 `1`，`-1`–`3`）以及私有权重鉴权令牌 `hf_api_token`、`civitai_api_token`。⚠️ **开启 `go_fast=true`（默认）时跑本模型的 fp8 量化加速（非 README 误写的 `flux-schnell`），服务端会自动对 `lora_scale` 与 `extra_lora_scale` 乘以 `1.5x` 放大系数，且固定 `seed` 不再严格确定性复现**！
  - **`black-forest-labs/flux-schnell-lora`**：在 `flux-schnell` 4 步极速生图基础上新增 **`lora_weights`**（`string`）与 **`lora_scale`**（默认 `1`，`-1`–`3`；同样在 `go_fast=true` 时自动应用 **`1.5x`** 权重乘数且 `seed` 非确定性）。
  - **`black-forest-labs/flux-krea-dev`**：BFL 与 Krea 联合开源的高摄影审美去“AI 感”微调权重版，Schema 与 `flux-dev` 一致（支持 `image` + `prompt_strength` 默认 `0.8`、`num_inference_steps` 默认 `28` `1`–`50`、**`guidance` 默认 `4.5`**、`num_outputs` `1`–`4`）。

---

### 11.3.2 Google（Imagen & Nano Banana 系列）

#### 11.3.2.1 Google Imagen 系列下架避坑注记（HTTP 404）

> **⚠️ 已彻底下架警示（HTTP 404）**：随着 Google 上游关停 Imagen 3 / 4 API，Replicate 此前托管的 `google/imagen-4`、`google/imagen-4-ultra`、`google/imagen-4-fast`、`google/imagen-3`、`google/imagen-3-fast` **已全部从 `replicate.com/google` 官方仓库移除，任何预测请求均直接返回 `HTTP 404`**。存量或新增 Google 图像业务请统一使用下方 **Google Nano Banana** 全系模型。

---

#### 11.3.2.2 Google Nano Banana 与 Gemini 2.5 Flash Image 系列

Replicate 完整托管了 Google Gemini 原生图像生成/编辑全系官方模型（含 **`google/gemini-2.5-flash-image`**、`google/nano-banana`、`google/nano-banana-pro`、`google/nano-banana-2`、`google/nano-banana-2-lite`、`google/nano-banana-2.1` 及 `google/nano-banana-3`），均支持多图输入（`image_input`）、角色/物体一致性保持与精确文字渲染，**`output` 全部为 `string`（单个 URI 字符串）**。

##### A. 版本演进与核心参数差异速查

| 特性 / 参数 | `gemini-2.5-flash-image` / `nano-banana` | `nano-banana-2-lite` | `google/nano-banana-pro` | `google/nano-banana-2` & `2.1` | `google/nano-banana-3` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **定位** | Gemini 2.5 Flash Image / 初代 | 2 代极速低成本轻量版 | Gemini 3 Pro Image | Gemini 3.1 Flash Image / 2.1 | 新一代 Nano Banana 3 旗舰 |
| **`image_input` 多图上限** | 支持多图输入 | 最多 **14 张** | 最多 **14 张** | 最多 **14 张** | 支持多图融合/编辑 |
| **`aspect_ratio` 枚举数量** | **11 项**（常规画幅） | **全部 15 项**（含 `1:4`,`4:1`,`1:8`,`8:1`） | **11 项**（常规画幅） | **全部 15 项**（含 `1:4`,`4:1`,`1:8`,`8:1`） | **11 项**（常规画幅） |
| **`resolution` 分辨率档位** | **不支持** | **不支持** | `"1K"`, `"2K"`（默认）, `"4K"` | **严格 `"1K"`（默认）, `"2K"`, `"4K"`**（⚠️ 无 `512px`/`0.5K`！） | `"1K"`（默认）, `"2K"`, `"4K"`, **`"8K"`** |
| **实时搜索增强** | 无 | 无 | 无显式开关 | **`google_search`**, **`image_search`** | — |
| **安全等级 `safety_filter_level`** | 无 | 无 | **支持** | **无**（不暴露） | **无**（不暴露） |
| **原生透明背景 / 抠图** | 无 | 无 | 无 | 无 | **`transparent_background`** |
| **推理思考深度 `thinking_level`** | 无 | 无 | 无 | 无 | **`"high"`（默认） / `"minimal"`**（⚠️ 无 `"medium"`） |
| **`output` 类型** | `string` (uri) | `string` (uri) | `string` (uri) | `string` (uri) | `string` (uri) |

##### B. `google/gemini-2.5-flash-image`、`google/nano-banana` 与 `google/nano-banana-2-lite`（共用 4 字段极简 Schema）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图描述或自然语言编辑指令。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | URL / Data URI 数组（`2-lite` 支持最多 **14 张**） | 待编辑或作为参考的输入图列表。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | • **`gemini-2.5-flash-image` & `nano-banana`（11 项）**：`"match_input_image"`, `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`, `"21:9"`<br>• **`nano-banana-2-lite`（全部 15 项）**：在上述 11 项基础上新增 **`"1:4"`, `"4:1"`, `"1:8"`, `"8:1"`** | 输出比例。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出格式。 |

##### C. `google/nano-banana-pro`（Gemini 3 Pro Image）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 生成或编辑提示词。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | 最多 **14 张**图像 | 多参考图融合、多主体一致性编辑。 |
| `resolution` | `string` | 默认 `"2K"` | `"1K"`, `"2K"`, `"4K"` | 输出分辨率档位（分辨率越高耗时与计费越高）。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | `"match_input_image"`, `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`, `"21:9"`（11 项） | 输出画幅比例。 |
| `safety_filter_level` | `string` | 默认 `"block_only_high"` | `"block_low_and_above"`, `"block_medium_and_above"`, `"block_only_high"` | 安全过滤等级（仅 `pro` 暴露此参数）。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出图片格式。 |
| `allow_fallback_model` | `boolean` | **已废弃忽略** | `true` / `false` | Schema 明确标注 `Deprecated and ignored. There is no fallback model.`（忽略官方 README 中旧版满载回退计费文案，无需传递）。 |

##### D. `google/nano-banana-2`（Gemini 3.1 Flash Image，支持实时搜索 Grounding）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 生成或编辑提示词。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | 最多 **14 张**图像 | 多参考图输入列表。 |
| `resolution` | `string` | 默认 `"1K"` | **严格 3 项：`["1K", "2K", "4K"]`** | ⚠️ **HTTP 422 避坑**：Replicate 上的 `google/nano-banana-2` **不存在 `"512px"` 或 `"0.5K"` 枚举值**，传入会直接触发 `422`！ |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | `"match_input_image"`, `"1:1"`, `"1:4"`, `"1:8"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:1"`, `"4:3"`, `"4:5"`, `"5:4"`, `"8:1"`, `"9:16"`, `"16:9"`, `"21:9"`（15 项） | 支持超宽/超长特殊画幅（`4:1`, `1:4`, `8:1`, `1:8`）。 |
| `google_search` | `boolean` | 默认 `false` | `true` / `false` | 开启 Google 网页搜索增强，引入实时天气、赛事、新闻等现实世界信息。 |
| `image_search` | `boolean` | 默认 `false` | `true` / `false` | 开启 Google 图片搜索作为视觉参考上下文（开启时自动联动网页搜索）。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出格式（注：`nano-banana-2` 不含 `safety_filter_level`）。 |

##### E. `google/nano-banana-2.1`（已上线，2.0 升级迭代版）
- **核查说明**：与 `nano-banana-2` 共享相同的 7 字段 Schema（最多 14 图参考、15 种比例、`resolution` 严格 `["1K", "2K", "4K"]` 默认 `"1K"`、双搜索增强，不暴露 `safety_filter_level`），**`output` 为 `string`（单 URI）**。

##### F. `google/nano-banana-3`（8K + 原生透明背景 + 可控思考深度）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 生成或编辑描述。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | URL / Data URI 数组 | 待编辑或参考的输入图像列表。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | `"match_input_image"`, `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`, `"21:9"`（**严格 11 项**，不含 `1:4`/`1:8`） | 输出画幅比例。 |
| `resolution` | `string` | 默认 `"1K"` | `"1K"`, `"2K"`, `"4K"`, `"8K"` | 支持最高 **8K** 超清输出。 |
| `transparent_background` | `boolean` | 默认 `false` | `true` / `false` | 生成带原生 Alpha 透明背景的 PNG（传入参考图时也可直接用于精准抠图去背景）。 |
| `thinking_level` | `string` | 默认 **`"high"`** | **`"high"`, `"minimal"`** | ⚠️ **跨平台枚举差异**：Replicate 上的 `google/nano-banana-3` 严格仅支持 **`"high"`** 与 **`"minimal"`** 两档（**不含 `"medium"`**，传 `"medium"` 会触发 `422`，区别于 fal 封装）。 |
| `output_format` | `string` | 默认 `"jpg"` | `"jpg"`, `"png"` | 输出格式（当 `transparent_background=true` 时强制输出 PNG）。 |

---

### 11.3.3 ByteDance（Seedream & Dreamina 系列）

字节跳动在 Replicate 上已覆盖 `seedream-3` 至最新的 `seedream-5-lite` / `seedream-5-pro` 以及即梦 **`bytedance/dreamina-3.1`**。**重点注意 `output` 类型变化**：`seedream-3` 与 `dreamina-3.1` 返回单个 `string` URI，而 `seedream-4` / `4.5` / `5-lite` / `5-pro` 因支持组图或分层，均返回 **`string[]`（URI 数组）**！

#### 11.3.3.1 `bytedance/seedream-3`
- **定位**：原生 2K 中英双语文生图模型，排版与中文渲染能力强。
- **`output` 类型**：**`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 中/英文文本提示词。 |
| `aspect_ratio` | `string` | **默认 `"16:9"`** | `"1:1"`, `"3:4"`, `"4:3"`, `"16:9"`, `"9:16"`, `"2:3"`, `"3:2"`, `"21:9"`, `"custom"` | 画幅比例（注意默认值为 `"16:9"`）；设为 `"custom"` 时使用 `width`/`height` 并忽略 `size`。 |
| `size` | `string` | 默认 `"regular"` | `"small"`（短边 512px）<br>`"regular"`（约 1MP）<br>`"big"`（长边 2048px） | 分辨率档位（`aspect_ratio="custom"` 时忽略）。 |
| `width` / `height` | `integer` | **默认 `2048`** | **`512` – `2048`** | 仅 `aspect_ratio="custom"` 时生效。 |
| `guidance_scale` | `number` | 默认 `2.5` | `1` – `10` | 提示词遵循系数（越高越贴合字面描述）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |

---

#### 11.3.3.2 `bytedance/seedream-4`
- **定位**：统一架构 4K 文生图、单句精准编辑与连续故事组图模型。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图或单句编辑提示词。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | **1–10 张**参考图 | 多图参考/编辑输入（且 `输入图数 + 输出图数 ≤ 15`）。 |
| `size` | `string` | 默认 `"2K"` | `"1K"`, `"2K"`, `"4K"`, `"custom"` | 分辨率档位（`"1K"`≈1024px，`"2K"`≈2048px，`"4K"`≈4096px）。 |
| `width` / `height` | `integer` | 可选 | `1024` – `4096` | 仅 `size="custom"` 时生效。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` / `"1:1"` | `"match_input_image"`, `"1:1"`, `"4:3"`, `"3:4"`, `"16:9"`, `"9:16"`, `"3:2"`, `"2:3"`, `"21:9"` | 输出画幅（`size="custom"` 时忽略）。 |
| `sequential_image_generation` | `string` | 默认 `"disabled"` | `"disabled"`, `"auto"` | 连续组图模式：`"auto"` 时由模型决定是否生成多张关联分镜/角色变体。 |
| `max_images` | `integer` | 默认 `1` | `1` – `15` | 当 `sequential_image_generation="auto"` 时单次最多生成的图片张数。 |
| `enhance_prompt` | `boolean` | 默认 `true` | `true` / `false` | 服务端提示词增强开关（注：`seedream-4` 不含 `seed` 与 `disable_safety_checker` 字段）。 |

---

#### 11.3.3.3 `bytedance/seedream-4.5`
- **定位**：升级版空间理解、世界知识与多图一致性编辑模型，支持最高 14 张参考图与 2K/4K 输出。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 最多 **4,000 字符** | 生成或编辑提示词。 |
| `size` | `string` | 默认 `"2K"` | `"2K"`, `"4K"`, `"custom"` | **注意：4.5 不再支持 `"1K"`**。 |
| `width` / `height` | `integer` | 默认 `2048` | `1024` – `4096` | 仅 `size="custom"` 时生效。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | **完整 12 项**：`"match_input_image"`, `"1:1"`, `"4:3"`, `"3:4"`, `"4:5"`, `"5:4"`, `"16:9"`, `"9:16"`, `"3:2"`, `"2:3"`, `"21:9"`, `"9:21"` | 非 `custom` 时生效（比 `5-lite`/`5-pro` 多 `"4:5"`, `"5:4"`, `"9:21"` 三项）。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | 1–**14 张**参考图 | 多图融合与一致性编辑输入。 |
| `sequential_image_generation` | `string` | 默认 `"disabled"` | `"disabled"`, `"auto"` | 连续关联组图模式。 |
| `max_images` | `integer` | 默认 `1` | `1` – `15` | 组图最大生成张数（`输入图数 + 输出图数 ≤ 15`）。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 开启后仅拦截非法内容（CSAM）。 |

---

#### 11.3.3.4 `bytedance/seedream-5-lite`
- **定位**：具备内置推理能力与深层领域知识的高效模型，支持 `2K` / `3K` 分辨率及 BytePlus 信任链接透传（方便对接 Seedance 视频模型免人脸重审）。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 最多 **4,000 字符** | 文本提示词。 |
| `size` | `string` | 默认 `"2K"` | `"2K"` (2048px), `"3K"` (3072px) | 分辨率档位。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | **严格 9 项**：`"match_input_image"`, `"1:1"`, `"4:3"`, `"3:4"`, `"16:9"`, `"9:16"`, `"3:2"`, `"2:3"`, `"21:9"` | 画幅比例（⚠️ 不含 `"4:5"`, `"5:4"`, `"9:21"`）。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | 1–**14 张**参考图 | 多图参考/示例驱动编辑输入。 |
| `sequential_image_generation` | `string` | 默认 `"disabled"` | `"disabled"`, `"auto"` | 组图模式。 |
| `max_images` | `integer` | 默认 `1` | `1` – `15` | `auto` 模式下最多输出张数。 |
| `output_format` | `string` | 默认 `"png"` | `"png"`, `"jpeg"` | 输出格式。 |
| `return_byteplus_urls` | `boolean` | 默认 `false` | `true` / `false` | 返回原始 BytePlus 托管 URL（24 小时有效），可直接作为 Seedance 等下游模型的受信任输入以绕过二次人脸审查。 |

---

#### 11.3.3.5 `bytedance/seedream-5-pro`
- **定位**：字节最新旗舰多图生成/编辑模型，独有 **原生图层拆解（Layer Decomposition）** 能力（可将单张输入图拆解为基础底图 + 多达 16 个独立透明 PNG 元素图层）。
- **`output` 类型**：**`string[]`（URI 字符串数组）**（分层模式下返回底图及各元素图层）。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 标准模式**必填**（分层模式可选） | 最多 **4,000 字符** | 标准生图/编辑提示词；分层模式下可描述要拆分的元素或留空自动识别。 |
| `size` | `string` | 默认 `"2K"` | 标准模式：`"1K"`, `"2K"`<br>分层模式：`"1K"`, `"1.5K"`, `"2K"`, `"auto"` | 输出分辨率。 |
| `image_input` | `string[]` (URI[]) | 默认 `[]` | 标准模式：1–**10 张**<br>分层模式：**严格 1 张** | 输入参考图或待拆解单图。 |
| `aspect_ratio` | `string` | 默认 `"match_input_image"` | **严格 9 项**：`"match_input_image"`, `"1:1"`, `"4:3"`, `"3:4"`, `"16:9"`, `"9:16"`, `"3:2"`, `"2:3"`, `"21:9"` | 画幅比例（分层模式下忽略；不含 `"4:5"`/`"5:4"`/`"9:21"`）。 |
| `output_format` | `string` | 默认 `"png"` | `"png"`, `"jpeg"` | 分层模式下仅控制底图格式，各拆解元素图层固定返回 PNG。 |
| `layer_decomposition` | `boolean` | 默认 `false` | `true` / `false` | 开启后将单张输入图拆分为底图 + 最多 16 个独立透明 PNG 元素图层（⚠️ **官方 Schema 自相矛盾注意**：该字段文字描述称每层附带堆叠顺序/边界框/名称描述，但当前端点的 `Model output schema` 定义仅为纯 `string[]` URI 数组，接入分层能力前请实测返回项结构）。 |

#### 11.3.3.6 `bytedance/dreamina-3.1`（即梦 Dreamina 3.1 高美感官方文生图，`is_official: true`）
- **定位**：字节跳动即梦 3.1 影视级高美感与中英艺术排版文生图官方模型，内置前置 LLM 提示词重构。
- **`output` 类型**：**`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 中/英文文生图提示词。 |
| `resolution` | `string` | 默认 `"2K"` | `"1K"`, `"2K"` | 输出分辨率档位。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:9"`, `"9:16"`, `"21:9"`, `"9:21"`, `"custom"` | 画幅比例；设为 `"custom"` 时启用 `width`/`height`。 |
| `width` / `height` | `integer` | 默认 `1328` | `512` – `3024` | 仅 `aspect_ratio="custom"` 时生效。 |
| `use_pre_llm` | `boolean` | 默认 `true` | `true` / `false` | 是否启用前置 LLM 提示词扩写与美学优化（⚠️ 切勿照搬官方网页历史示例残留的 `"enhance_prompt"` 旧字段名，否则报 `HTTP 422`）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |

> **2026 下半年上架核查备注（`seedream-5.5` / `seedream-5-flash`）**：经核查 `replicate.com/bytedance`，虽然字节跳动已在 BytePlus Ark 直连 API 及部分第三方聚合平台陆续推出 **Seedream 5.5** 与 **Seedream 5 Flash**，但截至本次核查，**`bytedance/seedream-5.5` 与 `bytedance/seedream-5-flash` 尚未上架 Replicate 官方模型注册表**；Replicate 上当前官方最新 Seedream 模型仍为 `bytedance/seedream-5-pro` 与 `bytedance/seedream-5-lite`。

---

### 11.3.4 Ideogram（V3 & V4 / 4.5 / 4.6 / Layerize 全系列）

Replicate 现已完整托管 Ideogram 从经典 **V3** 到 2026 主力 **V4 / 4.5 / 4.6 统一生图编辑** 与 **Layerize 图层拆解** 全套官方模型。**重点注意 `output` 类型演进**：V3 与 V4 返回单个 `string` URI，而 **4.5 / 4.6（含 `-precise-edit`）与 `layerize` 因原生支持 `num_images` 或多图层，均返回 `string[]`（URI 数组）**！

#### 11.3.4.1 Ideogram V3 系列（`ideogram-v3-turbo` / `ideogram-v3-balanced` / `ideogram-v3-quality`）

三个速度/质量档位**共享完全相同的 Input & Output Schema**：
- `ideogram-ai/ideogram-v3-turbo`：最快、成本最低，适合高频迭代与批量草图；
- `ideogram-ai/ideogram-v3-balanced`：速度与画质均衡的主力版；
- `ideogram-ai/ideogram-v3-quality`：最高视觉细节、最佳海报排版与长文字准确度。
- **`output` 类型**：三者均为 **`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词（英文海报、Logo、多行排版极强）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:10"`, `"10:16"`, `"3:1"`, `"1:3"` 等 | 画幅比例。**注意：若同时传入 `resolution` 或局部重绘 `image`，则 `aspect_ratio` 被忽略**。 |
| `resolution` | `string` | 默认 `"None"` | `"None"` 或数十种官方精确像素枚举（如 `"1024x1024"`, `"1280x800"`, `"800x1280"`, `"1344x768"`, `"768x1344"`, `"1536x512"`, `"512x1536"` 等） | 指定精确像素尺寸（**优先级高于 `aspect_ratio`**；使用局部重绘 `image` 时被忽略）。 |
| `magic_prompt_option` | `string` | 默认 `"Auto"` | `"Auto"`, `"On"`, `"Off"` | Magic Prompt 自动改写扩展开关（支持多语言提示词自动翻译优化）。 |
| `style_type` | `string` | 默认 `"None"` | `"None"`, `"Auto"`, `"General"`, `"Realistic"`, `"Design"` | 宏观视觉风格大类。 |
| `style_preset` | `string` | 默认 `"None"` | `"None"` 及 **60+ 种预设风格**（如 `"Art Deco"`, `"Bauhaus"`, `"Pop Art"`, `"Watercolor"`, `"Travel Poster"`, `"Vintage Poster"`, `"Woodblock Print"`, `"80s Illustration"`, `"90s Nostalgia"` 等） | V3 专属精细艺术风格预设。 |
| `style_reference_images` | `string[]` (URI[]) | 可选（`null`） | URI 数组 | 风格参考图列表，用于统一视觉美学与品牌调性。 |
| `image` | `string` (URI) | 可选（`null`） | URL / Data URI | 局部重绘（Inpainting）原图，必须与 `mask` 配合使用。 |
| `mask` | `string` (URI) | 可选（`null`） | 黑白遮罩图 | **⚠️ 极易踩坑**：Ideogram 全系的 Mask 语义与 FLUX Fill **完全相反**——**黑色像素 = 要编辑重绘区域，白色像素 = 保留原图区域**！自动缩放匹配 `image` 尺寸。 |
| `seed` | `integer` | 可选（`null`） | `0` – `2147483647` | 随机种子。 |

#### 11.3.4.2 Ideogram V4 / 4.5 / 4.6 与 Layerize 系列（2026 现役主力）

##### A. `ideogram-ai/ideogram-v4-turbo` / `ideogram-v4-balanced` / `ideogram-v4-quality`
- **`output` 类型**：**`string`（单个 URI 字符串）**。
- **核心参数**：`prompt`（自然语言描述，自动启用 Magic Prompt）与 **`json_prompt`**（结构化 JSON 字符串，**二者严格二选一，不可同传**）、`resolution`（可选精确像素尺寸，不传自动推断比例）、`enable_copyright_detection`（可选版权检测开关）。

##### B. `ideogram-ai/ideogram-4-5` vs `ideogram-ai/ideogram-4-6`（及 `-precise-edit`）
- **定位与 `HTTP 422` 版本差异（⚠️ 切勿混用 `4-5` 与 `4-6` 的 `size` 及 `"source"` 语义！）**：
  - **`ideogram-ai/ideogram-4-5`**：**仅支持 1K 分辨率**，`size` 默认值为 **`"source"`** 且严格仅接受 8 个 1K 级枚举（不含 `"auto"`、`"auto_2k"`、`"auto_4k"` 及 2K/4K，传 `"auto"` 报 `422`）；⚠️ **无源图纯文生图额外限制**：当未传入 `images` 时，**`ideogram-4-5` 仅支持 `"source"` 与 `"1024x1024"` 两项**（其余 6 项非方图尺寸仅在传入 `images` 时可用）！
  - **`ideogram-ai/ideogram-4-6`**：统一文生图与多图编辑旗舰版（最多 5 张 `images`），`size` 默认值为 **`"auto"`**，最高原生 **4K**；⚠️ **`"source"` 行为与 `4-5` 反转**：在 `ideogram-4-6` 中 **`size="source"` 必须传入 `images` 源图才合法**（纯文生图请用 `"auto"` / `"auto_2k"` / `"auto_4k"` 或精确像素枚举，切勿在无源图时传 `"source"`）！
  - **`ideogram-ai/ideogram-4-6-precise-edit`**（及 `4-5-precise-edit`）：局部无损精修专用模型，4.6 支持高达 **`8192×8192`（8K）** 原图配合 `context_window`（**默认 `"auto"`**）仅重绘目标窗口、其余像素零损原样返回。
- **`output` 类型**：全部为 **`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 适用模型 | 必填 / 默认值 | 取值范围 / 枚举与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 4.5 / 4.6 模型 | **必填** | 生成描述或局部编辑指令。 |
| `images` | `string[]` (URI[]) | **`ideogram-4-5` / `4-6`** | 可选（不传即文生图） | 最多 **5 张**源图（画幅比例须在 `1:6`–`6:1` 之间；同时传 `mask` 时首张图被编辑，其余作为参考图）。 |
| `image` | `string` (URI) | **`4-5-precise-edit` / `4-6-precise-edit`** | **必填** | 单张待精修原图（`4-6-precise-edit` 最高支持 **`8192×8192`** 像素）。 |
| `reference_images` | `string[]` (URI[]) | **`4-5-precise-edit` / `4-6-precise-edit`** | 可选 | 引导编辑的辅助参考图列表（无 `mask` 时最多 **4 张**，有 `mask` 时最多 **3 张**）。 |
| `mask` | `string` (URI) | 全部 4.5 / 4.6 模型 | 可选 | 黑白编辑遮罩（⚠️ 延续 Ideogram 规范：**黑色像素 = 编辑区域，白色像素 = 保留原图**；传 `mask` 时输出尺寸锁定首张源图，忽略 `size`）。 |
| `context_window` | `string` | **`ideogram-4-6-precise-edit`** | **默认 `"auto"`** | 高清局部重绘窗口：**`"auto"`**（默认，自动围绕 `mask` 提取局部窗口无损回贴，保持 8K 原图分辨率）、`"none"`（整图编辑，超 4K 会缩放至 4K 内），或显式传像素框字符串 **`"y_min,x_min,y_max,x_max"`**（行坐标 `y` 在前，单边 `256`–`4096` px）。 |
| `size` | `string` | `ideogram-4-5` vs `4-6` | **`4-5` 默认 `"source"`**<br>**`4-6` 默认 `"auto"`** | • **`ideogram-4-5`（严格 8 项 1K 枚举）**：`["source", "1024x1024", "1280x896", "896x1280", "1344x768", "768x1344", "1536x640", "640x1536"]`（⚠️ **无 `images` 纯文生图时仅支持 `"source"` 与 `"1024x1024"`**！）<br>• **`ideogram-4-6`**：`"auto"`（默认，自动选 2K 比例）、`"auto_2k"`、`"auto_4k"`、`"source"`（⚠️ **在 4.6 中 `"source"` 必须配合 `images` 使用**）或精确 1K/2K/4K 尺寸枚举（最高 `4096x4096` / `6656x2496`；传 `mask` 时忽略）。 |
| `quality` | `string` | 全部 4.5 / 4.6 模型 | 默认 `"medium"` | `"very_low"`（最高 2K）、`"low"`、`"medium"`、`"high"`（多次采样择优返回）。 |
| `num_images` | `integer` | 全部 4.5 / 4.6 模型 | 默认 `1` | **`1` – `8`**（单次批量生成张数）。 |
| `seed` | `integer` | 全部 4.5 / 4.6 模型 | 可选 | `0` – `2147483647`。 |

##### C. `ideogram-ai/layerize`（平面图去文字与图层拆解）与 `ideogram-ai/ideogram-character`（角色一致性）
- **`ideogram-ai/layerize`（`output: string[]`）**：必填 **`flat_graphic_image`**（`string` URI，JPEG/PNG/WebP ≤ 10MB），可选 `prompt`、`seed` 以及四级标题/正文字体名称 `font_name_h1`、`font_name_h2`、`font_name_body`、`font_name_small`（自动剥离原图文字并返回干净底图与结构化图层；注：Replicate 封装未开放自定义字体文件上传字段，仅支持传字体名字符串）。
- **`ideogram-ai/ideogram-character`（`output: string` 单 URI）**：**必填 `prompt` 与 `character_reference_image`（`required: ["prompt", "character_reference_image"]`，`string` URI 单张角色参考图）**；可选 `rendering_speed`（`"Default"`［默认］ / `"Turbo"` / `"Quality"`）、`style_type`（`"Auto"`［默认］ / `"Fiction"` / `"Realistic"`）、`aspect_ratio`（15 项默认 `"1:1"`）、`resolution`（默认 `"None"`，非 `"None"` 时覆写 `aspect_ratio`）、`magic_prompt_option`（`"Auto"` / `"On"` / `"Off"`）、局部重绘 `image` + `mask`（黑改白保）及 `seed`。

---

### 11.3.5 Recraft（20B / V3 / V4 / V4.1 栅格/矢量与 V4 Styles 系列）

Recraft 专注商业设计美学、品牌插画与行业罕见的 **原生可编辑路径 SVG（非位图描边）** 生成。
- **`output` 类型（⚠️ 重点区分 Styles 系列）**：
  - 20B / V3 / V4 / V4.1 标准栅格与 SVG 模型均为 **`string`（单个 URI 字符串）**；
  - **`recraft-v4-styles*` 全系 4 个模型返回 `object` 对象：`{ "image": "https://replicate.delivery/...", "style_id": "..." | null }`**（需读取 `output.image` 或使用 11.4.1 节的 `extractImageUrls`）。
- **核心尺寸优先级规则（极易踩坑）**：在 Recraft 全系中，**只要显式设置了 `aspect_ratio`（非 `"Not set"`），`size` 参数就会被完全忽略**！

#### 11.3.5.1 V3 与 20B 系列：`recraft-ai/recraft-v3` / `recraft-v3-svg` 及 `recraft-20b` / `recraft-20b-svg`

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本描述（支持长文本排版与精确文字渲染）。 |
| `aspect_ratio` | `string` | 默认 `"Not set"` | `"Not set"`, `"1:1"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:9"`, `"9:16"`, `"1:2"`, `"2:1"`, `"7:5"`, `"5:7"`, `"4:5"`, `"5:4"`, `"3:5"`, `"5:3"` | 输出比例（设值后将覆写 `size`）。 |
| `size` | `string` | 默认 `"1024x1024"` | `"1024x1024"`, `"1365x1024"`, `"1024x1365"`, `"1536x1024"`, `"1024x1536"`, `"1820x1024"`, `"1024x1820"`, `"1024x2048"`, `"2048x1024"`, `"1434x1024"`, `"1024x1434"`, `"1024x1280"`, `"1280x1024"`, `"1024x1707"`, `"1707x1024"` | 精确像素尺寸（当 `aspect_ratio != "Not set"` 时忽略）。 |
| `style` | `string` | `v3`/`v3-svg`: `"any"`<br>`20b`: `"realistic_image"`<br>`20b-svg`: `"vector_illustration"` | **栅格（`v3` / `20b`）**：`"any"`（仅 V3）、`"realistic_image"`（含 `b_and_w`, `studio_portrait`, `hard_flash`, `hdr`, `natural_light`, `enterprise`, `motion_blur`）、`"digital_illustration"`（含 `pixel_art`, `hand_drawn`, `grain`, `2d_art_poster`, `handmade_3d`, `engraving_color`, `kawaii`, `voxel`, `watercolor` 等）<br>**矢量 SVG（`v3-svg` / `20b-svg`）**：`"any"`（仅 V3-SVG）、`"vector_illustration"`（含 `engraving`, `line_art`, `line_circuit`, `linocut`, `cartoon`, `flat_2`, `doodle_line_art`, `seamless` 等），`recraft-20b-svg` 另专享 11 种 **`"icon/*"` 图标子风格**（如 `icon/outline`, `icon/colored_shapes_gradient`, `icon/doodle_fill` 等） | 视觉设计风格约束。 |

---

#### 11.3.5.2 V4 系列：`recraft-v4` / `recraft-v4-pro` / `recraft-v4-svg` / `recraft-v4-pro-svg`

Recraft V4 大幅升级了原生设计审美与指令理解，**移除了显式 `style` 下拉菜单**，改为通过长达 **10,000 字符**的自然语言 Prompt 自由定义任何设计风格与布局系统。

| 模型 Slug | 输出类型 | 分辨率 / 矢量精细度定位 | `size` 默认值与预设枚举 |
| :--- | :--- | :--- | :--- |
| `recraft-ai/recraft-v4` | `string` (栅格 URI) | 1K 级标准商业设计栅格 | 默认 `"1024x1024"`；枚举含 `"1024x1024"`, `"1536x768"`, `"768x1536"`, `"1280x832"`, `"832x1280"`, `"1216x896"`, `"896x1216"`, `"1152x896"`, `"896x1152"`, `"832x1344"`, `"1280x896"`, `"896x1280"`, `"1344x768"`, `"768x1344"` |
| `recraft-ai/recraft-v4-pro` | `string` (栅格 URI) | **2048px 级印刷/大屏高清栅格** | 默认 **`"2048x2048"`**；枚举含 `"2048x2048"`, `"3072x1536"`, `"1536x3072"`, `"2560x1664"`, `"1664x2560"`, `"2432x1792"`, `"1792x2432"`, `"2304x1792"`, `"1792x2304"`, `"1664x2688"`, `"2560x1792"`, `"1792x2560"`, `"2688x1536"`, `"1536x2688"` |
| `recraft-ai/recraft-v4-svg` | `string` (`.svg` URI) | 原生干净图层与路径 SVG 矢量图 | 同 `recraft-v4`（默认 `"1024x1024"` 及 1K 级 14 档枚举） |
| `recraft-ai/recraft-v4-pro-svg` | `string` (`.svg` URI) | **高精细几何结构与复杂路径 SVG** | **同 `recraft-v4-pro`（默认 `"2048x2048"` 及 2048 Pro 级 14 档枚举）** |

##### V4 全系共用 Input 参数表

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 最长 **10,000 字符** | 详细设计说明、风格美学、色彩体系与文字排版描述。 |
| `aspect_ratio` | `string` | 默认 `"Not set"` | `"Not set"`, `"1:1"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:9"`, `"9:16"`, `"1:2"`, `"2:1"`, `"14:10"`, `"10:14"`, `"4:5"`, `"5:4"`, `"6:10"` | 输出画幅（设为非 `"Not set"` 时自动忽略 `size`）。 |
| `size` | `string` | `v4` / `v4-svg`: `"1024x1024"`<br>**`v4-pro` / `v4-pro-svg`: `"2048x2048"`** | 见上表对应版本枚举 | 精确输出尺寸（设置 `aspect_ratio` 时忽略）。 |

---

#### 11.3.5.3 V4.1 系列（2026 下半年最新上线：`recraft-v4.1` 全系 6 变体）

Recraft 已在 Replicate 全面上线 **V4.1** 系列（注：`recraft-v5` 尚未上线），在 V4 基础上新增面向大批量生产流水线、高吞吐低延迟低成本的轻量加速 **`-utility` / `-utility-pro`** 档位（保持与 V4.1 一致的设计审美与指令遵循度；注：在 Recraft 原生 API 中另提供 `_flash` 档，详见第 12 章），输入 Schema 延续 V4 的极简三字段规范（支持最长 10,000 字符 Prompt，同样遵循 `aspect_ratio` 覆写 `size` 规则）。

| 官方 Slug | 定位 | `size` 默认值与预设级别 | `output` 类型 |
| :--- | :--- | :--- | :--- |
| `recraft-ai/recraft-v4.1` | V4.1 标准分辨率商业设计旗舰栅格（最高画质） | 默认 `"1024x1024"`（1K 级 14 档预设） | **`string` (栅格 URI)** |
| `recraft-ai/recraft-v4.1-pro` | V4.1 Pro 印刷级 2048px 高清旗舰栅格 | 默认 **`"2048x2048"`**（含 `3072x1536`, `2688x1536` 等 14 档 2K–3K 预设） | **`string` (栅格 URI)** |
| `recraft-ai/recraft-v4.1-utility` | **V4.1 轻量高速高吞吐栅格**（针对批量生产流水线与成本敏感工作流优化，保持 V4.1 设计审美） | 默认 `"1024x1024"`（1K 级 14 档预设） | **`string` (栅格 URI)** |
| `recraft-ai/recraft-v4.1-utility-pro` | **V4.1 2048px 级轻量高速高吞吐高清栅格**（比 `v4.1-pro` 更快更省的印刷级批量生产档） | 默认 **`"2048x2048"`**（同 Pro 14 档 2K–3K 预设） | **`string` (栅格 URI)** |
| `recraft-ai/recraft-v4.1-svg` | V4.1 原生干净路径 SVG 矢量生成 | 1K 级基准画布 | **`string` (`.svg` URI)** |
| `recraft-ai/recraft-v4.1-pro-svg` | V4.1 Pro 高精细几何路径 SVG 矢量生成 | 2K 级基准画布 | **`string` (`.svg` URI)** |

##### V4.1 全系共用 Input 参数表

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 最长 **10,000 字符** | 详细视觉设计说明、版式文字与美学描述。 |
| `aspect_ratio` | `string` | 默认 `"Not set"` | `"Not set"`, `"1:1"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:9"`, `"9:16"`, `"1:2"`, `"2:1"`, `"4:5"`, `"5:4"`, `"6:10"`, `"14:10"`, `"10:14"` | 预设画幅比例（非 `"Not set"` 时自动忽略 `size`）。 |
| `size` | `string` | `"1024x1024"`（Pro/Utility-Pro 为 `"2048x2048"`） | 1K 档 14 项（同 11.3.5.2 `recraft-v4`）/ 2K Pro 档 14 项（同 `recraft-v4-pro`），完整像素对照表见第 12 章 [12.3.3](./12-recraft.md#1233-全系-size-尺寸与比例完整枚举表) | 精确输出尺寸（仅 `aspect_ratio="Not set"` 时生效）。 |

---

#### 11.3.5.4 V4 Styles 品牌风格一致化系列（`recraft-v4-styles` / `styles-pro` / `styles-svg` / `styles-pro-svg`）

面向营销活动、品牌视觉资产与系列插画的一致性生成套件，共 4 个官方 Slug：`recraft-ai/recraft-v4-styles`（1K 栅格）、`recraft-ai/recraft-v4-styles-pro`（2K 栅格）、`recraft-ai/recraft-v4-styles-svg`（1K SVG）、`recraft-ai/recraft-v4-styles-pro-svg`（2K 高精 SVG）。
- **`output` 类型**：**`object` —— `{ "image": string (uri), "style_id": string | null }`**（⚠️ **不是纯字符串**！）。
- **⚠️ HTTP 422 高危字段分裂与 `styles-pro` 互斥必填自锁避坑**：
  - **仅 `recraft-ai/recraft-v4-styles`** 使用逗号分隔字符串 **`style_reference_urls: string`**（`required: ["prompt"]`）；
  - **`recraft-ai/recraft-v4-styles-pro`、`recraft-v4-styles-svg` 与 `recraft-v4-styles-pro-svg`** 三款模型全部改用 **URI 数组 `style_reference_images: string[]`（1–10 张）**（⚠️ 切勿轻信 `styles-pro` 与 `styles-pro-svg` 官方 README 误拷的 `style_reference_urls`，传入必报 `422`！）；
  - **`recraft-v4-styles-pro` Schema 自锁绕过技巧**：该端点的 OpenAPI Schema 将与 `style_id` 互斥的 `style_reference_images` 误标为了 `required`（`["prompt", "style_reference_images"]`）——因此当仅复用已有 `style_id` 时，必须**同时传空数组 `"style_reference_images": []`** 以通过 Schema 必填校验（如同系列 `styles-pro-svg` 官方示例做法）；反之传参考图数组时省略 `style_id` 或传 `""`。

| 参数名 | 类型 | 适用模型 | 必填 / 默认值 | 取值范围 / 枚举与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 4 款 | **必填** | 最长 **10,000 字符**的图像或矢量设计描述。 |
| `aspect_ratio` | `string` | 全部 4 款 | 默认 `"Not set"` | 同 V4 / V4.1 枚举（非 `"Not set"` 时忽略 `size`）。 |
| `size` | `string` | 全部 4 款 | `styles` / `styles-svg`: `"1024x1024"`<br>`styles-pro` / `styles-pro-svg`: **`"2048x2048"`** | 同 V4（1K 14 项）或 V4 Pro（2K 14 项）枚举。 |
| `style_id` | `string` | 全部 4 款 | 可选（默认 `""`） | Recraft Style UUID，与风格参考图参数**严格互斥**。 |
| `style_reference_urls` | **`string`** | **仅 `recraft-v4-styles`** | 可选（与 `style_id` 互斥） | **逗号分隔**的 1–10 张 PNG/JPG/WEBP URL 字符串。 |
| `style_reference_images` | **`string[]` (URI[])** | **`styles-pro` / `styles-svg` / `styles-pro-svg`** | **`styles-pro` 必填**<br>SVG 两款默认 `[]` | **1–10 张**参考图 URI 数组（与 `style_id` 互斥）。 |
| `style_match` | `string` | 全部 4 款 | **默认 `"precise"`** | **严格两项枚举：`["precise", "flexible"]`**（对参考风格的贴合程度）。 |

---

### 11.3.6 Alibaba（Qwen-Image & Wan 2.7 图像系列）

阿里巴巴图像模型在 Replicate 上分布于三个官方命名空间，**接入时务必核对前缀与 `output` 返回类型**：
- **`qwen/`**：Qwen-Image 1 代、编辑系列与图层拆解 `qwen/qwen-image-layered`（返回 **`string[]` 数组**），以及 Qwen-Image 2 代 `qwen/qwen-image-2` / `2-pro`（⚠️ 返回**单个 `string` URI**）；
- **`alibaba/`**（及 **`replicate/`**）：新一代 **Qwen-Image 3.0 / 3.0-Pro**（`alibaba/qwen-image-3*`，⚠️ 返回**单个 `string` URI**）与 Qwen-Image 2.1 LoRA（`replicate/qwen-image-2.1-lora`，返回 **`string[]` 数组**）；
- **`wan-video/`**：通义万相 **Wan 2.7 Image / Image Pro**（支持多图编辑、12 张连贯组图与 4K `thinking_mode`，返回 **`string[]` 数组**）。

#### 11.3.6.1 `qwen/qwen-image`（一代基础文生图/图生图 + LoRA）
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 中/英文文生图提示词。 |
| `negative_prompt` | `string` | 默认 `" "` | — | 负向提示词。 |
| `image` | `string` (URI) | 可选（`null`） | URL / Data URI | 图生图参考图。 |
| `strength` | `number` | 默认 `0.9` | `0` – `1` | 图生图去噪重绘强度。 |
| `aspect_ratio` | `string` | 默认 `"16:9"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"` | 输出比例。 |
| `image_size` | `string` | 默认 `"optimize_for_quality"` | 质量/速度预设枚举 | 分辨率优化档位。 |
| `guidance` | `number` | 默认 `3` | `0` – `10` | 引导系数。 |
| `num_inference_steps` | `integer` | 默认 `30` / `50` | `1` – `50` | 去噪推理步数。 |
| `go_fast` | `boolean` | 默认 `true` | `true` / `false` | 推理加速优化。 |
| `enhance_prompt` | `boolean` | 可选 | `true` / `false` | 自动扩展增强提示词。 |
| `lora_weights` | `string` | 可选（`null`） | `.safetensors` / `.tar` / `.zip` URL | 主 LoRA 权重链接（仅文生图模式有效）。 |
| `lora_scale` | `number` | 默认 `1` | 浮点数 | 主 LoRA 权重强度。 |
| `extra_lora_weights` / `extra_lora_scale` | `string[]` / `number[]` | 可选 | 长度须一一对应 | 额外叠加的多个 LoRA 权重与对应强度。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"png"`, `"jpg"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量。 |
| `disable_safety_checker` | `boolean` | 默认 `false` | `true` / `false` | 关闭安全过滤。 |

---

#### 11.3.6.2 `qwen/qwen-image-2512`（写实人像与自然纹理升级版）
- **`output` 类型**：**`string[]`（URI 字符串数组）**。
- 与 `qwen/qwen-image` 的核心 Schema 差异：
  - **移除了全部 LoRA 字段**（`qwen-image-2512` 不支持 `lora_weights` / `extra_lora_weights`）；
  - 新增 **`aspect_ratio="custom"`**（默认 `"16:9"`），配合 **`width` / `height`**（`256`–`2048`，**须为 16 的倍数**）；
  - 默认推理参数调整：**`guidance` 默认 `4`**（范围 `0`–`10`）、**`num_inference_steps` 默认 `40`**（范围 `20`–`50`）、`strength` 默认 `0.8`、`output_quality` 默认 `95`。

---

#### 11.3.6.3 图像编辑与分层系列：`qwen/qwen-image-edit*` 与 `qwen/qwen-image-layered`
- **`output` 类型**：全部为 **`string[]`（URI 字符串数组）**（另提供 LoRA 扩展版 `qwen/qwen-image-edit-plus-lora` 及多视角生成版 `qwen/qwen-edit-multiangle`）。

| 参数名 | `qwen-image-edit` | `qwen-image-edit-plus` | `qwen-image-edit-2511` | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | **必填** (`string`) | **必填** (`string`) | **必填** (`string`) | 自然语言编辑/多图合成指令。 |
| `image` | **必填**（单图 `string` URI） | **必填**（多图 **`string[]`**，1–3+ 张） | **必填**（多图 **`string[]`**，20B 多图合成） | 待编辑源图或参考图列表。 |
| `aspect_ratio` | 跟随输入 | 默认 `"match_input_image"` | **默认 `"match_input_image"`**（枚举 `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"match_input_image"`） | 输出画幅比例。 |
| `lora_weights` / `lora_scale` | 不支持 | 见 `qwen-image-edit-plus-lora` | **可选支持**（`lora_scale` 默认 `1`，`0`–`4`） | 自定义编辑风格或主体 LoRA 挂载。 |
| `go_fast` | 可选 | 默认 `true` | 默认 `true` | 开启加速推理。 |
| `output_format` | `"webp"` / `"png"` / `"jpg"` | 默认 `"webp"` | 默认 `"webp"` | 输出格式。 |
| `output_quality` | `0` – `100` | 默认 `95` | 默认 `95` | 压缩质量。 |
| `seed` | 可选 (`integer`) | 可选 (`integer`) | 可选 (`integer`) | 随机种子。 |
| `disable_safety_checker` | 可选 | 默认 `false` | 默认 `false` | 关闭安全检测（⚠️ `qwen-image-edit` 无 `enhance_prompt` 字段，勿照搬旧示例）。 |

- **`qwen/qwen-image-edit-plus-lora`（多图参考编辑 + 外部 LoRA，`is_official: true`，`output: string[]`）**：
  - **必填字段**：`prompt`（`string`）+ `image`（**`string[]` 参考图数组**，`jpeg`/`png`/`gif`/`webp`）；可选 `aspect_ratio`（默认 `"match_input_image"`）、**`lora_weights`**（`string`）+ `lora_scale`（`number`）、`go_fast`（默认 `true`）、`output_format`（默认 `"webp"`）、`output_quality`（默认 `95`）、`disable_safety_checker`、`seed`。
  - **⚠️ LoRA 格式冲突避坑**：虽然 `Model inputs` 文字写了 `.safetensors/zip/tar`，但底层 `/tmp/lora_cache` 加载器（见官方 README）**严禁 `.zip`/`.tar` 压缩包，仅支持直接传 `.safetensors` 权重直链或 HuggingFace `owner/model` 仓库 slug**！
- **`qwen/qwen-edit-multiangle`（多视角相机运镜编辑，`is_official: true`，`output: string[]`）**：
  - **核心参数**：**`image`**（`string` 单图 URI，**必填**——切勿照搬 README 示例 3 漏传 `image`）、`prompt`（可选补充指令）、**`rotate_degrees`**（`integer`，相机水平旋转角度，正数左转/负数右转）、**`move_forward`**（`integer`，推进变焦特写程度）、**`vertical_tilt`**（`integer`，`-1` 俯视鸟瞰 / `0` 平视 / `1` 仰视虫瞰）、**`use_wide_angle`**（`boolean`，广角镜头开关）、`aspect_ratio`、`go_fast`（默认 `true` 跑 **4 步**快预设，`false` 跑 **40 步**精绘预设，忽略 README 旧写的 8 步）、`num_inference_steps`（`1`–`40`）、`lora_weights` / `lora_scale`、`true_guidance_scale`、`output_format`（默认 `"webp"`）、`output_quality`（默认 `95`）、`disable_safety_checker`、`seed`。
  - **⚠️ 废弃字段避坑**：线上 Schema 已彻底移除旧版 `use_multiple_angles` 与 `multiple_angles_strength`（尽管官方 3 个历史示例与 README 仍在传这两个字段），调用时严禁传入否则触发 `HTTP 422`！
- **`qwen/qwen-image-layered`（图层拆解专用模型，`is_official: true`，`output: string[]`）**：
  - 将单张图像拆解为独立的前景、背景与阴影图层以便二次排版合成；**`output` 为 `string[]`（各图层 URI 数组）**。
  - **核心参数**：**`image`**（`string` URI，**必填**，`jpeg`/`png`/`gif`/`webp`）、**`num_layers`**（`integer`，**范围 `2`–`8`，默认 `4`**）、`description`（`string`，默认 `"auto"` 自动识别画面内容）、`go_fast`（`boolean`，默认 `true`）、`seed`（`integer`）、`output_format`（默认 `"webp"`，`["webp","jpg","png"]`）、`output_quality`（默认 `95`，`0`–`100`）、`disable_safety_checker`（默认 `false`）。

---

#### 11.3.6.4 新一代统一架构：`qwen/qwen-image-2` 与 `qwen/qwen-image-2-pro`
- **定位**：新一代统一文生图与单图编辑 MMDiT 架构，双编码（语义 + 重建 VAE），对中英混排复杂海报与高保真写实优化显著；`qwen-image-2-pro` 为专业旗舰档。
- **`output` 类型**：⚠️ 两者均为 **`string`（单个 URI 字符串，非数组！）**。

##### `qwen/qwen-image-2` 与 `qwen/qwen-image-2-pro` 共用完整参数表

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图或图像编辑提示词。 |
| `image` | **`string` (URI)** | 可选（`null`） | URL / Data URI | ⚠️ **严格仅支持单张参考图字符串**（`qwen-image-2` 与 `2-pro` 均不支持传入数组 `string[]`）。 |
| `match_input_image` | `boolean` | 默认 `false` | `true` / `false` | 当提供 `image` 且为 `true` 时，输出自动匹配输入图比例与分辨率（忽略 `aspect_ratio`）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"2:1"`, `"1:2"` | 输出画幅比例。 |
| `enable_prompt_expansion` | `boolean` | 默认 `true` | `true` / `false` | 自动扩展优化提示词（默认开启）。 |
| `negative_prompt` | `string` | 默认 `""` | — | 负向排除提示词。 |
| `seed` | `integer` | 可选（`null`） | `0` – `2147483647` | 随机种子。 |

---

#### 11.3.6.5 最新一代 Qwen-Image 3.0 与 2.1 LoRA（2026 下半年核查更新）

##### A. `alibaba/qwen-image-3` 与 `alibaba/qwen-image-3-pro`（⚠️ 注意命名空间切换为 `alibaba/`）
- **核查说明**：Qwen-Image-3.0 与 Qwen-Image-3.0-Pro 官方 slug 位于 **`alibaba/`** 命名空间（而非 `qwen/`），即 `alibaba/qwen-image-3` 与 `alibaba/qwen-image-3-pro`。
- **`output` 类型**：⚠️ 实测 Schema 为 **`string`（单个 URI 字符串，非数组！）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 约 **4,500 tokens**（部分封装按字符上限校验，建议控制在 4,500 字符以内） | 文生图或图像编辑提示词。 |
| `image` | `string` (URI) | 可选（`null`） | URL / Data URI | 单张可选参考图，用于编辑、风格迁移或图生图。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"2:1"`, `"1:2"` | 输出画幅比例。 |
| `match_input_image` | `boolean` | 默认 `false` | `true` / `false` | 当传入 `image` 且设为 `true` 时，自动采用输入图画幅与分辨率并忽略 `aspect_ratio`。 |
| `enable_prompt_expansion` | `boolean` | 默认 `true` | `true` / `false` | 自动扩展优化提示词，增强文字排版与画面构图。 |
| `negative_prompt` | `string` | 默认 `""` | — | 负向排除提示词。 |
| `seed` | `integer` | 可选（`null`） | `0` – `2147483647` | 随机种子。 |

##### B. `replicate/qwen-image-2.1-lora`（⚠️ `is_official: false`，双 LoRA 与多图参考推理）
- **⚠️ 端点路由避坑**：`replicate/qwen-image-2.1-lora` 在 Replicate 元数据中为 **`is_official: false`**，**不能调用免版本 `/v1/models/replicate/qwen-image-2.1-lora/predictions`**！必须调用 **`POST https://api.replicate.com/v1/predictions`** 并显式传入 **`"version": "replicate/qwen-image-2.1-lora:{64位version_id}"`**（通过 `GET /v1/models/replicate/qwen-image-2.1-lora` 读取 `latest_version.id`）。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图或编辑提示词。 |
| `negative_prompt` | `string` | 可选（`""`） | — | 负向排除提示词。 |
| `image` | **`string` (URI)** | 可选 | 单张 URI | ⚠️ 主输入图像（严格为单图 `string`；多参考图须通过下方 `reference_images` 传入）。 |
| `reference_images` | **`string[]` (URI[])** | 可选 | URI 数组（与 `image` 合计最多 **10 张**） | 多图参考编辑与风格/主体融合参考图数组。 |
| `lora` / `lora_scale` | `string` / `number` | 可选 / 默认 `1` | `.safetensors` URL / `-3`–`3` | 第一路 SimpleTuner LoRA 权重链接与强度。 |
| `lora_2` / `lora_2_scale` | `string` / `number` | 可选 / 默认 `1` | `.safetensors` URL / `-3`–`3` | 第二路叠加 LoRA 权重链接与强度。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | 标准比例枚举 | 输出画幅预设。 |
| `width` / `height` | `integer` | 可选 | **32 的倍数** | 自定义输出像素宽高。 |
| `num_outputs` | `integer` | 默认 `1` | 整数 | 单次生成张数。 |
| `num_inference_steps` | `integer` | 默认 `40` | `1` – `100` | 去噪步数。 |
| `guidance_scale` | `number` | 默认 `1` | `1` – `10` | True CFG 引导系数（⚠️ **默认 `1` 即关闭 CFG 引导**，此时 `negative_prompt` 完全不生效；需启用负向提示词必须设 `guidance_scale > 1`）。 |
| `use_kv_cache` | `boolean` | 可选 | `true` / `false` | 多参考图时启用 KV Cache 加速注意力计算。 |
| `seed` | `integer` | 随机 | `0` – `2147483647` | 随机种子。 |
| `output_format` | `string` | 默认 `"png"` | `"png"`, `"webp"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `95` | `1` – `100` | 压缩质量（对 WebP 生效）。 |

---

#### 11.3.6.6 通义万相图像系列：`wan-video/wan-2.7-image` 与 `wan-video/wan-2.7-image-pro`（已上线）
- **定位**：阿里万相 2.7 统一文生图、多图参考编辑（最多 9 图）与连贯故事板组图模型。
  - `wan-video/wan-2.7-image`：标准高速版，支持最高 **2K**（`2048*2048`）封闭尺寸枚举；
  - `wan-video/wan-2.7-image-pro`：专业旗舰版，纯文生图额外扩展 **4K**（`4096*4096` 等 6 项）封闭尺寸枚举；
- **`output` 类型**：两者均为 **`string[]`（URI 字符串数组，固定输出 PNG 格式）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 最长 **5,000 字符** | 文生图或图像编辑指令。 |
| `images` | `string[]` (URI[]) | 默认 `[]` | 最多 **9 张**（`jpg`/`png`/`bmp`/`webp`） | 传入后自动进入编辑、风格迁移或多图融合模式（注意字段名为 `images`）。 |
| `size` | `string` | 默认 `"2K"` | • **`wan-2.7-image`（严格 12 项封闭枚举）**：`"1K"`, `"2K"`, `"1024*1024"`, `"2048*2048"`, `"1280*720"`, `"720*1280"`, `"2048*1152"`, `"1152*2048"`, `"1024*768"`, `"768*1024"`, `"2048*1536"`, `"1536*2048"`<br>• **`wan-2.7-image-pro`（严格 18 项封闭枚举）**：在上述 12 项外新增 `"4K"`, `"4096*4096"`, `"4096*2304"`, `"2304*4096"`, `"4096*3072"`, `"3072*4096"` | **唯一生效的尺寸参数**。⚠️ **两处官方文档自相矛盾避坑**：① 虽然 README 声称支持 `"1920*1080"` 等自由尺寸，但 Replicate OpenAPI 为**严格封闭枚举**，传 **`"1920*1080"` 直接报 `HTTP 422`**（16:9 须用 `"1280*720"`、`"2048*1152"` 或 Pro `"4096*2304"`）；② 仅 `"1K"` 与 `"2K"` 在编辑模式下按输入图自动定比例，**Pro 版的 `"4K"` 及 `4096*...` 仅限纯文生图**（无 `images` 且 `image_set_mode=false`，忽略 `Model inputs` 前半句称 `4K` 按输入图自动定尺寸的笔误）。 |
| `num_outputs` | `integer` | 默认 `1` | **OpenAPI 严格上限：`1` – `4`** | ⚠️ 尽管描述文本与 README 均写组图模式支持 `1–12` 张，但 Replicate 封装的 OpenAPI Schema 硬性校验 `maximum: 4`（传 `> 4` 直接触发 `422`，区别于阿里云百炼直连的 12 张上限）。 |
| `image_set_mode` | `boolean` | 默认 `false` | `true` / `false` | 开启连贯套图生成模式（角色多视图、分镜故事板，单次输出张数仍受 Replicate OpenAPI `num_outputs ≤ 4` 约束）。 |
| `thinking_mode` | `boolean` | 默认 `true` | `true` / `false` | 开启增强视觉推理以提升构图与语义准确度（**标准版 `wan-2.7-image` 与 Pro 版均支持且默认开启**，忽略标准版 README 首段暗示仅 Pro 支持的误导；**仅纯文生图模式——无 `images` 且 `image_set_mode=false`——生效**）。 |
| `seed` | `integer` | 可选（`null`） | `0` – `2147483647` | 随机种子。 |

> **⚠️ 无效占位字段避坑提示**：`wan-video/wan-2.7-image*` 的 OpenAPI Schema 中虽保留了 `width`、`height`、`aspect_ratio`、`resolution`、`output_format`、`guidance_scale`、`negative_prompt` 兼容键名，但官方描述明确标注为 **`Unused — this model uses the 'size' parameter instead`**（传入后完全不生效，输出格式固定为 PNG），请统一使用 `size` 参数控制分辨率与画幅。

---

### 11.3.7 OpenAI（GPT Image 系列：2 / 2.5 / 2.6 现役全系）

Replicate 完整托管 OpenAI 现役第 2 代至最新 2.6 的全部官方原生图像模型，支持文生图、多图参考编辑、透明背景（2.5/2.6）、批量多张生成，以及 2.6 新增的 **循环动图 GIF（含静态参考图驱动动图）** 与 **可编辑矢量 SVG** 输出。

- **`output` 类型**：全系均为 **`string[]`（URI 字符串数组）**，数组长度由 `number_of_images` 控制。

#### 11.3.7.1 全系模型 Slug 与历史 1.x 下架避坑注记

> **⚠️ 已下架与生命周期警示**：
> - **`openai/gpt-image-1` 与 `openai/gpt-image-1.5` 已从 Replicate 下架删除（HTTP 404）**：随 OpenAI 上游分别于 `2026-10-23` 与 `2026-12-01` 关停一代模型，`replicate.com/openai` 已彻底移除这两个旧 Slug，请勿继续调用；
> - `openai/gpt-image-2` 计划于 **`2027-02-10`** 停服（且**不支持透明背景**），新老业务请直接选用 **2.5 / 2.6**。

| 官方 Slug | 定位与核心差异 | `openai_api_key` | 专属能力 / 新增字段 |
| :--- | :--- | :--- | :--- |
| `openai/gpt-image-2` | 二代统一图像生成与多图编辑（⚠️ 计划于 `2027-02-10` 停服） | **可选**（留空走平台代理） | 多图编辑保真（⚠️ 不支持 `background: "transparent"`） |
| `openai/gpt-image-2.5-flare` | 2.5 **速度优先轨（Flare）**，支持 32K 长 Prompt、透明底与多轮编辑 | **可选**（平台代理） | 低延迟交互与快速迭代 |
| `openai/gpt-image-2.5-sunburst` | 2.5 **高精度轨（Sunburst）**，同 Token 定价 | **可选**（平台代理） | 复杂版式、密集文字、严格多轮编辑防漂移 |
| `openai/gpt-image-2.6-flare` | 2.6 速度优先轨（整体提速 ~50%） | **可选**（平台代理） | **`complexity`**, `quality` 扩至 `xhigh`/`max`, **原生 `gif` 动图 & `svg` 矢量** |
| `openai/gpt-image-2.6-sunburst` | 2.6 旗舰精度轨（复杂构图/多步规划） | **可选**（平台代理） | 同上，优先排版准确度与细粒度编辑一致性 |

#### 11.3.7.2 全量 Input 参数表（`openai/gpt-image-2` / `2.5` / `2.6` 实时 Schema）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 2.5+ 支持最长 **32,000 字符** | 生成或编辑指令（生成 GIF 时描述循环动作）。 |
| `openai_api_key` | `string` | **全部可选** | `sk-...` | 个人 OpenAI API Key（留空则由 Replicate 平台代理执行并统一计费）。 |
| `input_images` | `string[]` (URI[]) | 可选（`null`） | URI 数组 | 用于图生图、多参考图编辑或 **2.6 静态图转 GIF 动图**（传入 `input_images` 并设 `output_format="gif"` 即可驱动参考图生成动图；仅 `output_format="svg"` 限纯文生图）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | • **命名比例（`2` / `2.5` / `2.6` 通用）**：`"auto"`, `"1:1"`, `"3:2"`, `"2:3"`, `"4:3"`, `"3:4"`, `"16:9"`, `"9:16"`<br>• **显式像素比例（`2` / `2.5-*` / `2.6-*` 全系均支持）**：`"1024x1024"`, `"1536x1024"`, `"1024x1536"`, `"1536x1152"`, `"1152x1536"`, `"2048x2048"`, `"2048x1152"`, `"1152x2048"`, `"3840x2160"`, `"2160x3840"` | 输出画幅或精确尺寸（大于 `2560x1440` 为高分档位；2.6 GIF 模式命名比例自动缩至如 `512x512` 显存上限）。 |
| `quality` | `string` | 默认 `"auto"` | `2`：`"auto"`, `"low"`, `"medium"`, `"high"`<br>**`2.5` / `2.6` 扩展**：`"low"`, `"medium"`, `"high"`, **`"xhigh"`**, **`"max"`**, `"auto"` | 生成精细度与算力计费档位。 |
| `complexity` *(2.6 专属)* | `string` | 默认 `"high"` | `"low"`, `"medium"`, `"high"` | 控制渲染前构图与布局规划深度（注：Replicate 字段名为 `complexity`，对应 fal 封装的 `reasoning_effort`）。 |
| `background` | `string` | 默认 `"auto"` | `"auto"`, `"transparent"`, `"opaque"` | 背景处理模式；⚠️ **`gpt-image-2` 不支持 `"transparent"`**，仅 **2.5 / 2.6** 支持透明背景（须配合 `png` 或 `webp` 格式）。 |
| `number_of_images` | `integer` | 默认 `1` | `1` – `10` | 单次批量生成张数（`output_format="svg"` 时仅支持单张 `1`）。 |
| `output_format` | `string` | 默认 `"webp"` | `2` / `2.5`：`"webp"`, `"png"`, `"jpeg"`<br>**`2.6` 新增**：`"webp"`, `"png"`, `"jpeg"`, **`"gif"`**, **`"svg"`** | 输出媒体格式；2.6 原生支持循环动图 GIF（支持文生 GIF 与图生 GIF）及 1K 可编辑矢量 SVG（仅纯文生图）。 |
| `output_compression` | `integer` | 默认 `90` | `0` – `100` | 输出压缩质量百分比（对 `webp`/`jpeg` 生效）。 |
| `frame_count` *(2.6 GIF 专属)* | `integer` | 默认 `9` | `2` – `16` | 当 `output_format="gif"` 时生成的动图总帧数（文生 GIF 与 `input_images` 图生 GIF 均生效）。 |
| `frame_duration_ms` *(2.6 GIF 专属)* | `integer` | 默认 `200` | `20` – `2000`（按 `10 ms` 取整） | 当 `output_format="gif"` 时每帧停留时长（毫秒）。 |
| `svg_model` *(2.6 SVG 专属)* | `string` | 默认 **`"gpt-5.6-terra"`** | **`"gpt-5.6-terra"`**（默认）, `"gpt-6-astra"`, `"gpt-5.5"`, `"gpt-5.4"`, `"gpt-6-luna"` | 当 `output_format="svg"` 时用于将渲染图追踪转换为干净矢量路径的模型（仅单张纯文生图生效）。 |
| `moderation` | `string` | 默认 `"auto"` | `"auto"`, `"low"` | 内容审核严格度。 |

> **⚠️ OpenAI 直连字段裁剪避坑**：Replicate 托管的 `openai/gpt-image-2` / `2.5-*` / `2.6-*` 全系 Schema **均不存在 `user_id` 与 `input_fidelity` 参数**（尽管 `gpt-image-2` 官方 README 误列了 `user_id`），转发请求时务必剔除这两个字段以免触发 `HTTP 422`。

---

### 11.3.8 xAI（Grok Imagine 系列）

**官方核实确认**：xAI 在 Replicate 官方共上线三个生图/编辑路由——**`xai/grok-imagine-image`**（v1 极速低价版）、**`xai/grok-imagine-image-quality`**（⚠️ **旧版兼容路由**：xAI 已于 `2026-11-02` 退役原版 v1 Quality 模型，**该路由现由 Grok Imagine 2.0 以 `low` 质量档驱动**，并非最高画质！）与 **`xai/grok-imagine-image-2`**（v2 完整旗舰版，支持 `quality="medium"` 真高画质档），均原生支持文生图与单图编辑。
- **`output` 类型**：三者 Schema 均为 **`string`（单个 URI 字符串）**（⚠️ `xai/grok-imagine-image` v1 历史示例快照曾返回单元素数组 `string[]`，客户端建议统一通过 `extractImageUrls` 双态解析）。

#### 11.3.8.1 `xai/grok-imagine-image`（v1）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文生图描述或图像编辑指令。 |
| `image` | `string` (URI) | 可选（`null`） | `jpg`, `jpeg`, `png`, `webp` | 传入即进入单图编辑模式（此时自动忽略 `aspect_ratio`，锁定原图比例）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"2:1"`, `"1:2"`, `"19.5:9"`, `"9:19.5"`, `"20:9"`, `"9:20"`, `"auto"` | 仅文生图模式生效（原生覆盖手机全屏比例 `19.5:9` / `20:9`）。 |

#### 11.3.8.2 `xai/grok-imagine-image-2`（v2）与 `xai/grok-imagine-image-quality`
- **`xai/grok-imagine-image-2`**：在 v1 全部 3 个字段基础上新增 `resolution` 与 `quality`（默认 `"medium"` 最高画质）两个控制字段，**新项目追求高画质应直接调用此 Slug**；
- **`xai/grok-imagine-image-quality`**：在 v1 基础上仅新增 `resolution`（`1k` / `2k`）字段（**底层固定锁定在 Grok 2.0 的 `low` 质量档**以兼容存量调用，无 `quality` 字段）。

| 新增参数名 | 类型 | 适用模型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `resolution` | `string` | `image-2` & `image-quality` | **两者均默认 `"2k"`** | `"1k"`, `"2k"` | 目标输出分辨率密度（小写 `k`，`grok-imagine-image-quality` 与 `grok-imagine-image-2` 默认均为 `"2k"`）。 |
| `quality` | `string` | **仅 `grok-imagine-image-2`** | 默认 `"medium"` | `"low"`, `"medium"` | 速度/成本与细节精细度权衡（`"low"` 更快更便宜，`"medium"` 细节最佳）。 |

---

### 11.3.9 Stability AI、PrunaAI（`p-image` / `z-image` / `hidream`）与 Bria 合规系列

#### 11.3.9.1 Stability AI：`stable-diffusion-3.5-large` / `large-turbo` / `medium`
- **官方 Slug**（全部 `is_official: true`）：
  - `stability-ai/stable-diffusion-3.5-large`（8B 旗舰版，**`cfg` 默认 `5`**）
  - `stability-ai/stable-diffusion-3.5-large-turbo`（4 步极速蒸馏版，**`cfg` 默认 `1`**）
  - `stability-ai/stable-diffusion-3.5-medium`（2.5B 轻量均衡版，**`cfg` 默认 `5`**）
- **`output` 类型**：三者当前 OpenAPI Schema 均标为 **`string`（单个 URI 字符串）**，但 ⚠️ **官方存量全部 12 个示例快照均返回单元素数组 `string[]`（`["https://...webp"]`）**——客户端解析必须兼容 `string | string[]`（使用 `extractImageUrls`），且**切勿照搬官方示例输入中已从 Schema 移除的 `steps` 与 `output_quality` 旧字段**（传入会触发 `HTTP 422`）！

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `negative_prompt` | `string` | 默认 `""` | — | 负向提示词（不想在画面中出现的元素）。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"16:9"`, `"21:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"9:21"` | 输出比例（传入 `image` 时忽略）。 |
| `cfg` | `number` | **Large / Medium 默认 `5`**<br>Turbo 默认 `1` | `1` – `10` | Classifier-Free Guidance 引导系数。 |
| `image` | `string` (URI) | 可选（`null`） | URL / Data URI | 图生图源图（输出比例自动匹配该图）。 |
| `prompt_strength` | `number` | 默认 `0.85` | `0` – `1` | 图生图去噪强度（`1.0` 为完全重绘）。 |
| `seed` | `integer` | 随机 | 整数 | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"jpg"`, `"png"` | 输出格式。 |

---

#### 11.3.9.2 `prunaai/z-image-turbo`（Tongyi-MAI 6B 极速蒸馏文生图及衍生套件）
- **定位与 `is_official` 路由分化（⚠️ 必读）**：
  - **`prunaai/z-image-turbo` 为 `is_official: true`**，可直接调用 `POST /v1/models/prunaai/z-image-turbo/predictions`；
  - **衍生未蒸馏基座 `prunaai/z-image` 以及 `prunaai/z-image-turbo-img2img`、`prunaai/z-image-turbo-inpaint`、`prunaai/z-image-turbo-controlnet`、`prunaai/z-image-turbo-lora` 全部为 `is_official: false`**——必须调用 **`POST https://api.replicate.com/v1/predictions`** 并传 **`"version": "{owner}/{name}:{64位version_id}"`**（通过 `GET /v1/models/{owner}/{name}` 读取 `latest_version.id`）！
- **`output` 类型**：`z-image-turbo`、`z-image`、`z-image-turbo-{img2img,inpaint,controlnet}` 为 **`string`（单个 URI 字符串）**；⚠️ **`prunaai/z-image-turbo-lora` 返回 `string[]`（URI 数组）**！

##### A. `prunaai/z-image-turbo`（`is_official: true`，`output: string`）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `width` / `height` | `integer` | 默认 `1024` | `64` – `2048` | 输出像素宽高（唯一生效尺寸控制，`aspect_ratio`/`megapixels` 为无效兼容字段）。 |
| `num_inference_steps` | `integer` | 默认 `8` | `1` – `50` | 推理步数（实际执行 `steps - 1` 次 DiT 前向；传 `8` 或 `9`［完整 8 次前向］均为推荐值）。 |
| `guidance_scale` | `number` | 默认 `0` | `0` – `20` | 引导系数（**Turbo 蒸馏模型须保持 `0`**，`negative_prompt` 不生效）。 |
| `num_outputs` | `integer` | 默认 `1` | **当前仅支持 `1`** | 官方描述明确注明 `currently only 1 is supported`（批量生图请并发请求）。 |
| `enable_safety_filter` / `enable_copyright_filter` | `boolean` | **两者均默认 `false`** | `true` / `false` | Pruna 提示词级安全过滤与版权过滤开关（无后置图像 NSFW 分类器；注：`go_fast`［固定跑 `bf16`］、`safety_tolerance`、`disable_safety_checker` 等 8 个跨模型兼容字段均为 `Unused` 忽略项）。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |
| `output_format` | `string` | 默认 `"jpg"` | **`"png"`, `"jpg"`, `"webp"`** | 输出格式（支持 `"webp"`）。 |
| `output_quality` | `integer` | 默认 `80` | `0` – `100` | 输出压缩质量（对 `png` 无效）。 |

##### B. `prunaai/z-image` 家族 5 款衍生路由速查（全部 `⚠️ is_official: false`，须走 `/v1/predictions` + `version`）

| 衍生模型 Slug | `output` 类型 | 必填字段 (`required`) | 关键差异与 Schema 类型避坑 |
| :--- | :--- | :--- | :--- |
| `prunaai/z-image` | `string` | `["prompt"]` | 未蒸馏基座：支持 `negative_prompt`、`width`/`height`、`num_inference_steps`（推荐 `28`–`50`）、`guidance_scale`（推荐 `3.0`–`5.0`）。 |
| `prunaai/z-image-turbo-lora` | **`string[]`** | `["prompt"]` | ⚠️ **唯一返回数组 `string[]` 的变体**：支持 `width`/`height`、`lora_weights`（**`string[]` 数组**）与 `lora_scales`（**`number[]` 数组**）。 |
| `prunaai/z-image-turbo-img2img` | `string` | `["prompt", "image"]` | 图生图 + LoRA：`strength`（`0`–`1`）、`lora_weights`（`string[]`）+ `lora_scales`（`number[]`）；⚠️ **无 `width`/`height` 字段**（勿照搬官方 Example 1 残留的 `width`/`height`）。 |
| `prunaai/z-image-turbo-inpaint` | `string` | **`["prompt", "image", "mask_image"]`** | 局部重绘 + LoRA：⚠️ 遮罩字段名为 **`mask_image`（非 `mask`）**，含 `controlnet_conditioning_scale`；⚠️ **Cog Schema 类型缺陷**：`lora_weights` 类型被声明为 **`string`**（非 `array`）、`lora_scales` 为 **`number`**，传原生 JSON 数组会报 `422`！ |
| `prunaai/z-image-turbo-controlnet` | `string` | **`["prompt", "control_image"]`** | 结构控制 + LoRA：含 `controlnet_conditioning_scale`；⚠️ **同 `inpaint` 存在 Cog Schema 类型缺陷**：`lora_weights` 类型为 **`string`**、`lora_scales` 类型为 **`number`**！ |

---

#### 11.3.9.3 `prunaai/hidream-l1-fast` / `full` / `dev`（HiDream-I1 架构加速版，⚠️ Emoji 枚举与 `is_official` 陷阱）
- **定位与命名**：开源 17B 稀疏 DiT 高美感 **HiDream-I1** 模型的 PrunaAI 加速三档版本（Replicate slug 拼作小写字母 `l` 的 `hidream-l1-*`）：
  - **⚠️ `is_official` 路由分化**：**仅 `prunaai/hidream-l1-fast` 为 `is_official: true`**（可走 `/v1/models/prunaai/hidream-l1-fast/predictions`）；**`prunaai/hidream-l1-full` 与 `prunaai/hidream-l1-dev` 均为 `is_official: false`**，必须调用 **`POST https://api.replicate.com/v1/predictions`** 并显式携带 **`"version": "prunaai/hidream-l1-{full|dev}:{64位version_id}"`**（通过 `GET /v1/models/...` -> `latest_version.id` 解析）！
- **`output` 类型**：三者均为 **`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词。 |
| `negative_prompt` | `string` | **仅 `hidream-l1-fast` 支持**（默认 `""`） | — | ⚠️ **`full` 与 `dev` 均不含此字段**，仅 `fast` 暴露 `negative_prompt`。 |
| `model_type` | `string` | 对应 `"fast"` / `"full"` / `"dev"` | 单值枚举 | 模型变体标识（通常无需手改）。 |
| `speed_mode` | `string` | `full` / `dev` 默认：<br>`"Lightly Juiced 🍊 (more consistent)"`<br>`fast` 默认：<br>`"Extra Juiced 🚀 (even more speed)"` | **⚠️ 必含原样 Emoji 的 4 项严格枚举**：<br>• `"Unsqueezed 🍋 (highest quality)"`<br>• `"Lightly Juiced 🍊 (more consistent)"`<br>• `"Juiced 🔥 (more speed)"`<br>• `"Extra Juiced 🚀 (even more speed)"` | **HTTP 422 高危陷阱**：枚举字符串中**字面包含 Emoji 字符**（`🍋`/`🍊`/`🔥`/`🚀`），漏写 Emoji 会直接报 `HTTP 422`！ |
| `resolution` | `string` | 默认 `"1024 × 1024 (Square)"` | **完整 7 项枚举**（注意含 `×` U+00D7 乘号）：<br>• `"1024 × 1024 (Square)"`<br>• `"768 × 1360 (Portrait)"`<br>• `"1360 × 768 (Landscape)"`<br>• `"880 × 1168 (Portrait)"`<br>• `"1168 × 880 (Landscape)"`<br>• `"1248 × 832 (Landscape)"`<br>• `"832 × 1248 (Portrait)"` | 输出分辨率预设。 |
| `seed` | `integer` | 默认 `-1` | `-1`（随机）或正整数 | 随机种子。 |
| `output_format` | `string` | 默认 `"webp"` | `"png"`, `"jpg"`, `"webp"` | 输出格式。 |
| `output_quality` | `integer` | 默认 `100` | `1` – `100` | 输出压缩质量。 |

---

#### 11.3.9.4 Bria 商业合规生图、编辑与视觉工具全系（`bria/image-3.2` / `fibo*` / 5 款后期工具）
- **定位**：100% 基于合法授权数据集训练的商业免版权风险生图与后期套件；`bria/fibo` 与 `bria/fibo-edit` 支持结构化 JSON（VGL）指令实现企业级可控复现与局部精修。
  - **画布扩图路由提醒**：`bria/fibo` 与 `bria/image-3.2` 的 `aspect_ratio` 描述虽误拷了扩图模型的 `'none'` 画布说明，但实际 Schema **无任何画布坐标参数（切勿传 `"none"`！）**，扩图需求请调用专用官方模型 **`bria/expand-image`**。
- **`output` 类型**：**`bria/image-3.2` 与 `bria/genfill` 为 `string[]`（URI 数组）**；**`bria/fibo`、`bria/fibo-edit`、`bria/expand-image`、`bria/remove-background`、`bria/eraser`、`bria/product-packshot` 均为 `string`（单个 URI 字符串）**。

##### A. `bria/image-3.2` 核心参数表（`output: string[]`）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 文本提示词（⚠️ 无 `num_results` 参数，勿照搬旧示例；未指定时输出数组可能含 1 张或 4 张图，不可假定长度恒为 1）。 |
| `negative_prompt` | `string` | 可选 | — | 负向排除内容。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`（⚠️ **勿传 `"none"`**） | 输出画幅比例（Schema 枚举虽残留 `"none"`，但本模型无画布坐标参数）。 |
| `guidance_scale` | `number` | 可选 | **严格 `3` – `5`** | ⚠️ **HTTP 422 高危陷阱**：尽管 `llms.txt` 文字描述误写 `(1-10)`，但 OpenAPI Schema 硬性约束 `minimum: 3, maximum: 5`，传 `1`–`2` 或 `6`–`10` 直接返回 `422`！ |
| `prompt_enhancement` | `boolean` | 默认 `false` | `true` / `false` | 自动创意增强提示词。 |
| `enhance_image` | `boolean` | 默认 `false` | `true` / `false` | 增强输出图像细节与清晰度。 |
| `seed` | `integer` | 可选（`null`） | — | 随机种子。 |

##### B. `bria/fibo` 核心参数表（`output: string`）

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | ⚠️ Schema 强制 **`required`（必填）**（忽略 README Inspire 小节“仅传图不传文本”文案；且勿传旧示例残留的 `steps_num`）。 |
| `structured_prompt` | `string` (JSON) | 可选（默认 `""`） | VGL 结构化 JSON 字符串 | 显式控制光照、镜头、景别与构图的结构化描述（⚠️ **Replicate 封装仅返回单张 `.png` 图片 URI 字符串，不会像官方 README 声称的那样在响应中一并返回扩展后的 JSON prompt**）。 |
| `image` | **`string` (URI)** | 可选（`null`） | 单张图像 URL / Data URI | ⚠️ **字段名为单数 `image`（非 `images` 数组）**，用于基于单张视觉参考迭代生图。 |
| `negative_prompt` | `string` | 可选 | — | 负向排除内容。 |
| `aspect_ratio` | `string` | 默认 `"1:1"` | `"1:1"`, `"2:3"`, `"3:2"`, `"3:4"`, `"4:3"`, `"4:5"`, `"5:4"`, `"9:16"`, `"16:9"`（⚠️ **勿传 `"none"`**） | 输出画幅比例（无 `canvas_size` 等扩图字段，扩图请调 `bria/expand-image`）。 |
| `guidance_scale` | `integer` | 可选 | **严格 `3` – `5`** | ⚠️ OpenAPI 硬性校验 `minimum: 3, maximum: 5`（忽略 `llms.txt` 误写的 `1-10`，越界即报 `422`）。 |
| `seed` | `integer` | 可选（`null`） | 整数 | 随机种子（注：`bria/fibo` 无 `output_format` 字段）。 |

##### C. `bria/fibo-edit`（`output: string`）与 Bria 5 款官方后期工具模型速查
- **`bria/fibo-edit`（`output: string`）**：Schema 层面全部字段均标为 `optional`（以便自然语言 `instruction` 与 JSON `structured_instruction` 二选一），实际编辑须传 `image`（`string` URI）+ 二者之一；可选 `mask`（白改黑保）、`negative_prompt`、**`guidance_scale`（`integer`，OpenAPI 严格 `3`–`5`，勿信描述文本 `1-10`）**、`seed`。
- **Bria 其余 5 款 `is_official: true` 商业合规后期模型**：
  - **`bria/expand-image`（`output: string`）**：`image` 或 `image_url`（二选一），`aspect_ratio`（预设比例，或设 **`"none"`** 配合 `canvas_size` `[w,h]`［最大 `5000×5000`］+ `original_image_size` `[w,h]` + `original_image_location` `[x,y]` 自定义扩图）、可选 `prompt`/`negative_prompt`/`preserve_alpha`/`content_moderation`/`seed`。
  - **`bria/genfill`（⚠️ `output: string[]` 数组）**：局部生成填充，Schema 将 **`image`、`mask`（白改黑保）、`prompt`、`negative_prompt` 全部列为 `required` 必填**（无负向词时请显式传 `"negative_prompt": ""`，且勿传旧示例残留的 `num_results`）；可选 `preserve_alpha`、`content_moderation`、`seed`（`mask_type` 已废弃）。
  - **`bria/eraser`（`output: string`）**：静态图像物体擦除，传 `image`/`image_url` + `mask`/`mask_url`（白改黑保；⚠️ `mask_url` 描述误写为“mask video file”，实际必须传**静态遮罩图片 URL**）、`preserve_alpha`、`content_moderation`（`mask_type` 已废弃）。
  - **`bria/remove-background`（`output: string`）**：智能抠图去背景，传 `image` 或 `image_url`、可选 `preserve_alpha`、`content_moderation`（旧字段 `preserve_partial_alpha` 已废弃）。
  - **`bria/product-packshot`（`output: string`）**：电商商品白底/纯色底标准图（固定输出 `2000×2000`），**必填 `image`**，可选 `background_color`（Hex 如 `"#FFFFFF"` 或 `"transparent"`）、`content_moderation`（`force_rmbg` 已废弃）。

---

#### 11.3.9.5 PrunaAI `p-image` 家族与 `flux-fast` / `flux-kontext-fast`（全部 `is_official: true`）
- **定位**：PrunaAI 在 Replicate 官方认证的极速编译生图、多图编辑、排版、电商虚拟试穿与 FLUX 加速矩阵，**全部 `is_official: true`（直接调用 `/v1/models/{slug}/predictions`）**，且 **`output` 统一为 `string`（单个 URI 字符串）**。

| 官方 Slug | 必填字段 (`required`) | 核心专属参数与默认值 / 枚举 |
| :--- | :--- | :--- |
| `prunaai/p-image` | `["prompt"]` | `aspect_ratio` 默认 **`"16:9"`**（`"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"custom"`）；`width` / `height` `256`–`1440`（**16 的倍数**，`custom` 时生效）；`lora_weights` (`string`)、`lora_scale` 默认 **`0.5`**（`-1`–`3`）、`hf_api_token`；`prompt_upsampling`（默认 `false`）、`disable_safety_checker`（默认 `false`）、`enable_copyright_filter`（默认 `false`）、`seed`。 |
| `prunaai/p-image-edit` | **`["prompt", "images"]`** | **`images`** (`string[]` URI[]，**必填**）；`turbo`（`boolean`，默认 **`true`**）；`aspect_ratio` 默认 **`"match_input_image"`**（含 7 种常规比例）；`no_op`（默认 `false`）、`disable_safety_checker`（默认 `false`）、`enable_copyright_filter`（默认 `false`）、`seed`。 |
| `prunaai/p-image-lora` | `["prompt"]` | 与 `prunaai/p-image` 字段一致（`aspect_ratio` 默认 `"16:9"`，`width`/`height` `256`–`1440`，`lora_weights` + `lora_scale` 默认 `0.5` `[-1..3]`，`hf_api_token`，`prompt_upsampling`，`disable_safety_checker`，`seed`）。 |
| `prunaai/p-image-edit-lora` | **`["prompt", "lora_weights"]`** | **`lora_weights`**（`string`，**必填**）、`lora_scale` 默认 **`1`**（`-1`–`3`）、`hf_api_token`；`images`（`string[]`，默认 `[]`）；`turbo`（默认 `true`）；`aspect_ratio` 默认 `"match_input_image"`；`disable_safety_checker`（默认 `false`）、`seed`。 |
| `prunaai/p-image-ideogram` | `["prompt"]` | **`thinking`** 5 档推理深度：`["very low", "low", "medium", "high", "very high"]`（默认 **`"high"`**）；**`image_size`**：`["1K", "2K"]`（默认 `"1K"`）；`aspect_ratio` 默认 `"1:1"`（含 `"custom"` 配合 `width`/`height` `0`–`2560` 默认 `1024`）；`prompt_upsampling`（默认 `true`）；`output_format` 默认 **`"jpg"`**（`["png","jpg","webp"]`）、`output_quality` 默认 `80`；`enable_safety_filter` / `enable_copyright_filter` 默认 `false`、`seed`。 |
| `prunaai/p-image-try-on` | **`["person_image", "garment_images"]`** | 电商虚拟试穿：**`person_image`**（`string` URI，**必填**模特/人物图）+ **`garment_images`**（`string[]` URI[]，**必填**服装单品图数组）；可选 `reference_pose`（`string` URI 姿态参考图）、`prompt`（默认 `""`）、`turbo`（默认 `false`）、`preserve_input_size`（默认 `true`）、`output_format` 默认 `"jpg"`（`["webp","jpg","png"]`）、`output_quality` 默认 `95`、`seed`。 |
| `prunaai/flux-fast` | `["prompt"]` | Pruna 加速版 FLUX 文生图：`aspect_ratio` 默认 `"1:1"`（11 项）、`image_size` 默认 `1024`、`guidance` 默认 `3.5`、`num_inference_steps` 默认 `28`、`speed_mode` 含 Emoji 4 档（默认 `"Extra Juiced 🔥 (more speed)"`，最快档 `"Blink of an eye 👁️"`）、`output_format` 默认 `"jpg"`、`enable_safety_filter` 默认 `false`、`seed`。 |
| `prunaai/flux-kontext-fast` | **`["prompt", "img_cond_path"]`** | Pruna 加速版 Kontext 单图编辑：**`img_cond_path`**（`string` URI，**必填**待编辑源图）；`aspect_ratio` 默认 `"match_input_image"`（12 项）、`num_inference_steps` 默认 `30`、`speed_mode` 5 档（在 `flux-fast` 基础上新增无 Emoji 的 `"Real Time"`）、`output_format` 默认 `"jpg"`、`seed`。 |

---

### 11.3.10 2026 现役多厂商官方旗舰生图与矢量模型（全部 `is_official: true`）

以下模型均为 Replicate 现役 **`is_official: true`** 官方认证模型，统一使用免版本端点 `POST /v1/models/{slug}/predictions`。

#### 11.3.10.1 快手可灵 V4 图像：`kwaivgi/kling-v4-image`
- **定位**：快手可灵 V4 旗舰图像生成、多图参考融合（通过 `@image_1`..`@image_10` 精准绑定主体/风格）与连贯系列组图模型，支持最高 **8K** 输出。
- **`output` 类型**：**`string[]`（URI 字符串数组）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 英文最多 **50,000** 字符 / 非英文 **21,000** 字符（参考图 **`≥ 8` 张时收窄为 `10,000` / `4,200` 字符**） | 文生图或编辑描述；传入参考图时在文本中用 `@image_1` ～ `@image_10` 按序引用对应图像。 |
| `reference_images` | `string[]` (URI[]) | 默认 `[]` | 最多 **10 张**（`.jpg`/`.jpeg`/`.png`/`.webp`，单图 **≤ 30MB**，单边 **≥ 300px**，宽高比 **`2:5`–`5:2`**） | 主体、场景或风格参考图 URI 数组。 |
| `resolution` | `string` | 默认 `"2k"` | `"2k"`, `"4k"`, `"8k"` | 输出分辨率档位（注意小写 `k`）。 |
| `aspect_ratio` | `string` | 默认 `"auto"` | `"auto"`, `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"21:9"` | 输出画幅比例。 |
| `result_type` | `string` | 默认 `"single"` | `"single"`, `"series"` | `"single"` 为常规单次/批量出图；`"series"` 为故事板/多视图连贯套图。 |
| `num_images` | `integer` | 默认 `1` | `1` – `9` | `result_type="single"` 时的批量生成张数。 |
| `series_amount` | `integer` | 默认 `4` | **`0` 或 `2` – `10`**（⚠️ **不含 `1`**） | `result_type="series"` 时的套图张数（设为 `0` 由模型根据提示词自动决定 `2`–`10` 张）。 |

---

#### 11.3.10.2 Krea 3 与 Krea 2 美学系列：`krea/krea-3`（及 `krea/krea-2-large` / `krea-2-medium`）
- **定位**：Krea 自研高摄影质感与视觉设计美学生成/多图编辑旗舰，支持思考增强与局部区域编辑。
- **`output` 类型**：全系均为 **`string`（单个 URI 字符串）**。

| 参数名（`krea/krea-3`） | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 生成或编辑提示词。 |
| `images` | `string[]` (URI[]) | 默认 `[]` | 最多 **8 张** | 多图参考融合或待编辑输入图列表。 |
| `resolution` | `string` | 默认 **`"2k"`** | `"1k"`, `"2k"` | 输出分辨率档位（小写 `k`）。 |
| `aspect_ratio` | `string` | 默认 `"auto"` | **11 项枚举**：`"auto"`, `"1:1"`, `"4:5"`, `"3:4"`, `"2:3"`, `"9:16"`, `"5:4"`, `"4:3"`, `"3:2"`, `"16:9"`, `"21:9"` | 输出画幅比例。 |
| `thinking_mode` | `string` | 默认 **`"fast"`** | `"fast"`, `"high"` | 构图与语义推理模式（`"high"` 增强复杂空间与多主体交互质量）。 |
| `regional_edit` | `boolean` | 默认 `false` | `true` / `false` | 传入 `images` 时开启局部区域锁定精修。 |
| `negative_prompt` | `string` | 可选 | — | 负向排除提示词。 |
| `seed` | `integer` | 可选 | 整数 | 随机种子。 |

> **上一代官方路由 `krea/krea-2-large` 与 `krea/krea-2-medium`（`output: string`）**：`required: ["prompt"]`，提供 `aspect_ratio`（默认 `"1:1"`，含宽银幕 `"2.35:1"` 共 8 项）、`creativity`（`["raw", "low", "medium", "high"]` 默认 `"medium"`）、**`style_reference_images`**（`string[]`）+ `style_reference_strength`（默认 `0.5`，`0`–`1`）、`moodboard_id` + `moodboard_strength`（默认 `0.35`）及 `seed`。

---

#### 11.3.10.3 Sourceful Riverflow 2.5：`sourceful/riverflow-v2.5-pro` 与 `riverflow-v2.5-fast`
- **定位**：面向品牌平面设计、商业包装与自定义字体精准渲染的生产级多步推理生图/编辑模型（Pro 版在高 `thinking_level` 下包含内部多轮候选打分，**官方建议单次超时上限留足至 `10 分钟`**，切勿设过短的 `Cancel-After`；且请求体总大小上限为 **4.5 MB**，输入图优先传 URL 而非 Base64）。
- **⚠️ 独有 HTTP 422 致命陷阱**：该系列**没有 `prompt` 字段**！文本指令必填字段名为 **`instruction`**（`required: ["instruction"]`，至少 2 个字符），参考图字段名为 **`init_images`**！通用网关转发前必须将 `prompt` 映射为 `instruction`，否则 100% 触发 `HTTP 422`！
- **`output` 类型**：两者均为 **`string`（单个 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **`instruction`** | `string` | **必填** | **最少 2 个字符** | ⚠️ **唯一文本输入字段**（严禁传 `prompt`！）。 |
| `init_images` | `string[]` (URI[]) | 可选 | **Pro 最多 10 张**<br>**Fast 最多 4 张** | 输入参考图或待编辑源图数组。 |
| `resolution` | `string` | 默认 `"1K"` | • **Pro**：`"1K"`, `"2K"`, **`"4K"`**<br>• **Fast**：**仅 `"1K"`, `"2K"`（⚠️ 不支持 `"4K"`！）** | 输出分辨率（大写 `K`；注意 Fast 版 `Model inputs` 虽误拷了 Pro 的 `4K` 字样，但官方 Differences 表确认 **Fast 无 `4K`**）。 |
| `aspect_ratio` | `string` | 默认 `"auto"` | `"auto"`, `"21:9"`, `"16:9"`, `"3:2"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"2:3"`, `"9:16"`（11 项） | 输出画幅比例。 |
| `thinking_level` | `string` | 默认 **`"medium"`** | • **Pro**：`"low"`, `"medium"`, `"high"`, **`"xhigh"`**<br>• **Fast**：`"low"`, `"medium"`, `"high"`（⚠️ **Fast 不含 `"xhigh"`**） | 视觉规划与文字校验推理深度。 |
| `background` / `background_color` | `string` / `string` | 默认 `"original"` / `"#ffffff"` | `"original"`, `"transparent"`, `"solid"` | 原生透明背景抠图或纯色底填充（`solid` 时由 6 位 Hex `background_color` 指定底色）。 |
| `font_urls` / `font_texts` | `string[]` / `string[]` | 可选 | **最多 2 个** `.ttf`/`.otf`/`.woff2` HTTPS URL 数组与对应目标文字数组 | 加载品牌自定义字体文件以像素级还原特定字形。 |
| `enhance_prompt` / `safety_checker` | `boolean` | 默认 `false` / `true` | `true` / `false` | 指令扩写开关与安全审核开关（另可选候选评判 `scoring_prompt`、JSON 数组字符串 `scoring_rubric`［1–8 维度］、`idempotency_key`）。 |
| `output_format` | `string` | 默认 `"webp"` | `"webp"`, `"png"`, `"jpg"` | 输出格式（`background="transparent"` 时建议配合 `png` 或 `webp`）。 |

---

#### 11.3.10.4 QuiverAI Arrow 1.1 原生矢量 SVG：`quiverai/arrow-1.1` 与 `quiverai/arrow-1.1-max`
- **定位**：直接自回归生成干净、分层、可无限缩放编辑的 **原生 SVG 代码文件**（Logo、图标系统、UI 插画），支持传入多张视觉参考图提取几何与配色规范；`arrow-1.1-max` 为复杂构图增强版。
- **`output` 类型**：两者均为 **`string`（指向 `.svg` 矢量文件的 URI 字符串）**。

| 参数名 | 类型 | 必填 / 默认值 | 取值范围 / 枚举 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | — | 要生成的矢量图形内容描述。 |
| `references` | `string[]` (URI[]) | 默认 `[]` | **`arrow-1.1` 最多 4 张**<br>**`arrow-1.1-max` 最多 16 张**（PNG/JPEG/WebP） | 视觉风格、造型或配色参考图列表（注意字段名为 `references`）。 |
| `instructions` | `string` | 默认 `""` | — | 附加设计规范或 SVG 结构约束指令（如线宽一致性、单色扁平约束）。 |
| `temperature` | `number` | 默认 `1` | `0` – `2` | 采样温度（越低几何越规整稳定，越高创意变体越丰富）。 |
| `top_p` | `number` | 默认 `1` | `0` – `1` | 核采样概率阈值。 |
| `presence_penalty` | `number` | 默认 `0` | `-2` – `2` | 路径元素重复惩罚系数。 |

---

#### 11.3.10.5 其他主流现役官方模型速查（Hunyuan / MiniMax / Lucid Origin / Runway Gen-4）

| 官方 Slug | `output` 类型 | 必填字段 | 核心参数、枚举与参考图规范 |
| :--- | :--- | :--- | :--- |
| `tencent/hunyuan-image-3` | **`string[]` (uri[])** | `["prompt"]` | 腾讯混元 Image 3 中英双语文生图（Pruna 压缩加速版，仅通过 `aspect_ratio` 控制画幅，无 `resolution` 参数）：`aspect_ratio` 默认 `"1:1"`（11 项常规比例，含 `"21:9"`/`"9:21"`）；`go_fast`（默认 `true`）；`output_format` 默认 `"webp"`（`["webp","jpg","png"]`）、`output_quality` 默认 `95`；`disable_safety_checker`（默认 `false`）、`seed`。 |
| `minimax/image-01` | **`string[]` (uri[])** | `["prompt"]` | MiniMax 文生图与人像一致性：**`subject_reference`**（`string` URI，可选单张人像主体参考图，锁定人物五官特征）；**`number_of_images`**（**`1`–`9`**，默认 `1`）；`aspect_ratio` 默认 `"1:1"`（8 项：`"1:1","16:9","4:3","3:2","2:3","3:4","9:16","21:9"`）；`prompt_optimizer`（默认 `true`）。 |
| `leonardoai/lucid-origin` | **`string[]` (uri[])** | `["prompt"]` | Leonardo 高清商业摄影与创意生图：**`generation_mode`** `["standard", "ultra"]`（默认 `"standard"`）；**`num_images`**（**`1`–`8`**，默认 `1`）；`aspect_ratio` 默认 `"16:9"`（13 项，含 `"2:1","1:2","3:1","1:3"`）；`style` 21 种摄影/设计预设（默认 `"none"`，含 `cinematic`, `fashion`, `hdr`, `stock_photo`, `vibrant` 等）；`contrast` `["low","medium","high"]`（默认 `"medium"`）；`prompt_enhance`（默认 `true`）。 |
| `runwayml/gen4-image` & `runwayml/gen4-image-turbo` | **`string` (uri)** | `["prompt"]`（⚠️ **`turbo` 另强制要求 ≥1 张 `reference_images`**） | Runway Gen-4 多主体标签一致性生图：**`reference_images`**（`string[]` URI[]，**最多 3 张**，输入图宽高比须在 **`0.5`–`2`** 之间；⚠️ 标准版 `gen4-image` 可传 `0`–`3` 张支持纯文生图，**`gen4-image-turbo` 必须传 `1`–`3` 张参考图，无参考图调用会直接报错**！）配合一一对应的 **`reference_tags`**（`string[]`，字母开头字母数字组合、长度 **`3`–`15` 字符**，在 `prompt` 中用 `@tag` 精准指代）；`resolution` `["720p", "1080p"]`（默认 `"1080p"`）；`aspect_ratio` 默认 `"16:9"`（`["16:9","9:16","4:3","3:4","1:1","21:9"]`）；`seed`。 |

---

## 11.4 多模型统一封装工程避坑指南

在构建面向多个 Replicate 生图模型的统一网关或 Adapter 时，以下 **8 类**规范差异与社区高频踩坑点是线上主要故障源，务必在适配层做显式归一化：

### 11.4.1 `output` 返回结构归一化（单 URI vs 数组 vs 对象 vs Schema/历史快照分裂）
同一厂商的不同代次模型返回类型截然不同（例如 `ideogram-v3/v4` 返回 `string`，而 `ideogram-4-5/4-6` 返回 `string[]`；`qwen-image` / `edit*` 返回 `string[]`，而 `qwen-image-2*` 与 `alibaba/qwen-image-3*` 返回单 `string`；`prunaai/z-image-turbo` 返回 `string`，而 `z-image-turbo-lora` 返回 `string[]`；普通 Recraft 返回 `string`，而 **`recraft-v4-styles*` 返回 `{ image, style_id }` 对象**）；更有 `stability-ai/stable-diffusion-3.5-*`、`xai/grok-imagine-image` 与 `black-forest-labs/flux-3.1-image` 存在 **Schema 标 `string` 但历史示例快照为 `string[]`** 的双态现象。统一解析函数必须无条件兼容全部形态：

```typescript
export function extractImageUrls(output: unknown): string[] {
  if (typeof output === "string") return [output];
  if (Array.isArray(output)) {
    return output.filter((item): item is string => typeof item === "string");
  }
  if (output && typeof output === "object") {
    const obj = output as Record<string, unknown>;
    if (typeof obj.image === "string") return [obj.image];
    if (typeof obj.url === "string") return [obj.url];
    if (Array.isArray(obj.images)) {
      return obj.images.filter((item): item is string => typeof item === "string");
    }
  }
  return [];
}
```

### 11.4.2 参考图（与特殊指令）字段名碎片化对照表
不要假设所有模型都叫 `image`（甚至不要假设文本字段都叫 `prompt`）！不同系列的参考图键名与类型完全不同：

| 字段名 | 类型 | 使用该字段名的代表模型 |
| :--- | :--- | :--- |
| `image` | `string` (URI) | `flux-dev`, `flux-dev-lora`, `flux-krea-dev`, `flux-fill-pro/dev`, `ideogram-v3-*`, `ideogram-character`（重绘底图）, `ideogram-4-5/4-6-precise-edit`（主图）, `qwen-image`, `qwen-image-2512`, `qwen-image-edit`, `qwen-image-layered`, **`qwen-image-2` / `2-pro`**, `replicate/qwen-image-2.1-lora`（主图）, **`alibaba/qwen-image-3*`**, `grok-imagine-image*`, `sd-3.5-*`, **`bria/fibo`**, **`bria/fibo-edit`** |
| `image` | `string[]` (URI[]) | `qwen-image-edit-plus`, `qwen-image-edit-2511`, `qwen-image-edit-plus-lora` |
| `input_image` | `string` (URI) | `flux-kontext-pro`, `flux-kontext-max`, `flux-kontext-dev`（必填）, `flux-kontext-dev-lora` |
| `input_images` | `string[]` (URI[]) | `flux-2-pro`, `flux-2-max`, `flux-2-flex`, `flux-2-dev`, `openai/gpt-image-2`, `gpt-image-2.5-*`, `gpt-image-2.6-*` |
| `images` | `string[]` (URI[]) | `flux-2-klein-*`, **`flux-3-image`**, **`flux-3.1-image`**, **`ideogram-4-5`**, **`ideogram-4-6`**, **`wan-video/wan-2.7-image*`**, **`prunaai/p-image-edit`**（必填）, **`prunaai/p-image-edit-lora`**, **`krea/krea-3`**（最多8张） |
| `image_input` | `string[]` (URI[]) | **`google/gemini-2.5-flash-image`**, `google/nano-banana*`（含 `2-lite` / `2.1` / `3`）, `bytedance/seedream-4`, `seedream-4.5`, `seedream-5-lite`, `seedream-5-pro` |
| `reference_images` | `string[]` (URI[]) | `replicate/qwen-image-2.1-lora`（多图参考）, `ideogram-4-5/4-6-precise-edit`, **`kwaivgi/kling-v4-image`**（最多10张，配合 `@image_1..10`）, **`runwayml/gen4-image`**（0–3张）与 **`runwayml/gen4-image-turbo`**（**强制 1–3 张**，配合 `reference_tags`） |
| `init_images` | `string[]` (URI[]) | **`sourceful/riverflow-v2.5-pro`**（最多10张）, **`sourceful/riverflow-v2.5-fast`**（最多4张，无4K）——⚠️ 该系列必填文本指令字段名为 **`instruction`**（**无 `prompt` 字段**！） |
| `references` | `string[]` (URI[]) | **`quiverai/arrow-1.1`**（最多4张）, **`quiverai/arrow-1.1-max`**（最多16张，原生 SVG 视觉参考图数组） |
| `style_reference_images` vs `style_reference_urls` | `string[]` / `string` | `ideogram-v3-*`、`krea/krea-2-*`、**`recraft-v4-styles-pro`（必填，仅传 `style_id` 时须传 `[]`）**、**`recraft-v4-styles-svg`**、**`recraft-v4-styles-pro-svg`** 均用数组 **`style_reference_images: string[]`**；**仅 `recraft-v4-styles`** 用逗号分隔字符串 **`style_reference_urls: string`**！ |
| `character_reference_image` / `subject_reference` | `string` (URI) | **`ideogram-ai/ideogram-character`** 用 `character_reference_image`（**必填**）；**`minimax/image-01`** 用 `subject_reference` |
| `img_cond_path` / `person_image` + `garment_images` | `string` / `string[]` | **`prunaai/flux-kontext-fast`** 必填 `img_cond_path`；**`prunaai/p-image-try-on`** 必填 `person_image` (`string`) + `garment_images` (`string[]`) 及可选 `reference_pose` |
| `image_prompt` / `control_image` / `redux_image` / `flat_graphic_image` / `mask_image` | `string` (URI) | `flux-1.1-pro*` 用 `image_prompt`；`flux-canny/depth-*` 与 `z-image-turbo-controlnet` 用 `control_image`；`flux-redux-dev/schnell` 用 `redux_image`（**无 `prompt`**）；`ideogram-ai/layerize` 用 `flat_graphic_image`；`prunaai/z-image-turbo-inpaint` 必填 **`mask_image`**（非 `mask`） |

### 11.4.3 Inpainting Mask 黑白语义反转陷阱
- **白改黑保（白色 = 重绘区域，黑色 = 保留原图）**：`flux-fill-pro` / `flux-fill-dev` / `flux-3.1-image`（`flux-3-image` 无独立 `mask`）、`bria/fibo-edit` / `bria/eraser` / `bria/genfill`。
- **黑改白保（黑色 = 重绘区域，白色 = 保留原图）**：**Ideogram 全系**（`ideogram-v3-*`、`ideogram-character`、`ideogram-4-5*`、`ideogram-4-6*`）。
在统一重绘接口中，若前端画板统一以白色涂抹表示编辑区，转发给任何 Ideogram 模型前**必须先对 Mask 图像做像素反色（Invert）**。

### 11.4.4 画幅、封闭枚举、Emoji 字符串与 `HTTP 422` 校验陷阱
- **Recraft V3 / 20B / V4 / V4.1 / V4 Styles**：`aspect_ratio`（只要不是 `"Not set"`）优先级高于 `size`；若需指定精确像素 `size`，必须省略 `aspect_ratio` 或传 `"Not set"`。
- **Ideogram V3 & `4-5` vs `4-6`（无源图行为反转！）**：V3 中 `resolution`（非 `"None"`）优先级高于 `aspect_ratio`；**`ideogram-4-5` 仅支持 8 个 1K 级 `size`（无 `"auto"`/2K/4K），且无 `images` 纯文生图时仅支持 `"source"` 与 `"1024x1024"`**；反之在 **`ideogram-4-6` 中 `size="source"` 必须提供 `images` 源图**（纯文生图须用 `"auto"` / `"auto_2k"` / `"auto_4k"` 或像素枚举）。
- **Wan 2.7 (`wan-video/wan-2.7-image*`)**：`size` 为**封闭星号分隔枚举**（标准版 12 项 / Pro 18 项，如 `"2048*1152"` 合法，但传 README 误写的 **`"1920*1080"` 会报 `422`**！Pro 版 `"4K"` 仅限纯文生图），`num_outputs` OpenAPI 上限为 **`4`**，且 `width`/`height`/`aspect_ratio`/`output_format` 均为无效 `Unused` 占位符。
- **FLUX.3.1 `bounding_boxes` 与 Pruna `z-image-turbo-{controlnet,inpaint}` 字符串序列化陷阱**：在 Replicate 上 `black-forest-labs/flux-3.1-image` 的 `bounding_boxes` 字段类型为 **`string`**（必须 `JSON.stringify(boxes)`，直接传数组报 `422`），且 `flux-3*` 的 `output_format` 仅接受 `["webp", "jpg", "png"]`（不含 `"jpeg"`）；同理 `prunaai/z-image-turbo-controlnet` 与 `inpaint` 的 `lora_weights` / `lora_scales` 被 Cog 误标为 `string` / `number`（非 `array`）。
- **高频 Schema 严格校验坑**：`sourceful/riverflow-v2.5-*` 必填 **`instruction`（传 `prompt` 报 `422`；且 Fast 版不支持 `"4K"`）**；`black-forest-labs/flux-redux-*` **无 `prompt` 字段**；`black-forest-labs/flux-2-klein-*-base-lora` **无 `guidance` 字段**；`prunaai/hidream-l1-*` 的 `speed_mode` **必须原样携带 Emoji 字符**（如 `"Extra Juiced 🚀 (even more speed)"`）；`google/nano-banana-2` 的 `resolution` 严格为 `["1K", "2K", "4K"]`（无 `"512px"`/`"0.5K"`）；`bria/image-3.2`、`bria/fibo`、`bria/fibo-edit` 的 `guidance_scale` 严格限制在 **`3`–`5`** 且 `image-3.2`/`fibo` 切勿传 `aspect_ratio="none"`。
- **FLUX.1.1 Pro / FLUX.2 / Seedream / Pruna `p-image`**：`flux-1.1-pro`、`flux-2-*`、`seedream-3`、`bytedance/dreamina-3.1`、`prunaai/p-image*` 仅当 `aspect_ratio="custom"` 时 `width`/`height` 才生效；`seedream-4`/`4.5` 仅当 `size="custom"` 时生效（`flux-3-image` 无 `width`/`height`，`flux-3.1-image` 成对传入 `177`–`16384` 直接生效且无 16 倍数限制）。

### 11.4.5 `is_official: false` 版本路由分化、跨命名空间与音视频同名陷阱
- **`is_official: false` 模型严禁走免版本端点**：`replicate/flux-3-klein-image-lora`、`replicate/qwen-image-2.1-lora`、`prunaai/hidream-l1-full`、`prunaai/hidream-l1-dev`（仅 `hidream-l1-fast` 为 `true`），以及 `prunaai/z-image` 与 `prunaai/z-image-turbo-{img2img,inpaint,controlnet,lora}`（仅 `prunaai/z-image-turbo` 为 `true`）的 `is_official` 均为 **`false`**，必须调用 `POST https://api.replicate.com/v1/predictions` 并携带 `"version": "{owner}/{name}:{64位version_id}"`（通过 `GET /v1/models/{owner}/{name}` -> `latest_version.id` 动态获取缓存）。
- **切勿混淆 `flux-3` 与 `flux-3-image`**：`black-forest-labs/flux-3` 是**音视频模型**（输出 `.mp4`），生图必须调 `black-forest-labs/flux-3-image` 或 `black-forest-labs/flux-3.1-image`。
- **同厂模型跨命名空间**：Qwen Image 1/2 代与 `qwen-image-layered` 在 `qwen/` 下，但 **Qwen Image 3.0 / 3.0-Pro 迁移到了 `alibaba/`**（`alibaba/qwen-image-3` / `alibaba/qwen-image-3-pro`）；开源权重 LoRA 封装版如 `replicate/flux-3-klein-image-lora` 与 `replicate/qwen-image-2.1-lora` 托管在 `replicate/` 下；万相生图则在 `wan-video/` 下（`wan-video/wan-2.7-image*`）。

### 11.4.6 `Prefer: wait=60` 双状态码（`201 | 202`）+ 文件提前返回 + 4 终态轮询最佳实践
生图请求耗时通常在 2–25 秒，但高分辨率（4K/8K）或深度思考模型（如 `riverflow-v2.5-pro` 高思考档建议 10 分钟超时）可能超过 60 秒。**特别注意三个协议边界**：
1. **严格区分 `HTTP 201` 与 `HTTP 202`**：在等待窗口内**产齐全部输出文件**或进入终态时返回 `201 Created`；若 **`Prefer: wait` 到期仍未产齐全部输出，API 返回 `202 Accepted`**——收到 `202` 时即便多图生成器已写入部分 `output`，也**必须继续轮询至终态**，不可提前截断返回！
2. **`201` 文件提前返回**：当 HTTP 状态码为 **`201`** 且 `extractImageUrls(prediction.output).length > 0` 时，表示全部输出图片已上传至 `replicate.delivery` 就绪（此时 `prediction.status` 可能仍为 `"processing"`，`metrics` 尚未落盘），可直接返回结果而无需多余轮询；
3. **轮询必须覆盖全部 4 个终态**：终态集合严格为 `new Set(["succeeded", "failed", "canceled", "aborted"])`（切勿写官方文档笔误的 `"successful"`，也切勿漏判 `canceled` / `aborted` 导致死循环）：

```typescript
// 创建预测时附加 Prefer: wait=60 与合理的 Cancel-After（常规 5m，riverflow-v2.5-pro 建议 10m），同时接受 HTTP 201 | 202
const urls = extractImageUrls(prediction.output);
if (httpStatus === 201 && (urls.length > 0 || prediction.status === "succeeded")) {
  // HTTP 201：全部文件已就绪（兼容 status 仍为 "processing" 的文件提前返回优化）
  if (urls.length === 0) throw new Error(`Prediction ${prediction.id} succeeded with empty output`);
  return urls;
}
if (httpStatus === 202 || prediction.status === "starting" || prediction.status === "processing") {
  // HTTP 202（超过 60s 尚未产齐全部输出），降级为指数退避轮询 prediction.urls.get 直至进入 4 终态之一
  return await pollPredictionUntilDone(prediction.urls.get);
}
throw new Error(`Prediction ${prediction.id} ended with ${prediction.status}: ${prediction.error ?? ""}`);
```

### 11.4.7 1 小时输出过期、CDN 免鉴权下载与大图上传/清理规范
- 任何 API 生成的图片 URL（`replicate.delivery/...`）均在 **1 小时**后失效，业务侧务必在拿到 `output` 后第一时间拉取二进制流并持久化至 S3 / R2 / OSS 等自有存储（⚠️ **拉取 `replicate.delivery` 链接时无需且严禁附加 `Authorization: Bearer` 头**，并以响应 `Content-Type` 或文件头魔数识别真实图片格式）；
- 传入编辑参考图时，若单图体积超过 **`256 KB`**（OpenAPI 推荐上限；文档上限建议 `< 1 MB`）且不在公网对象存储上，应先通过 `POST /v1/files`（Multipart 字段名 `content`）上传获取 `urls.get`（`/v1/files/{file_id}`，切勿传需预签名参数的 `/download` 路径）后再发起预测；涉密参考图可在预测结束后立即调用 `DELETE /v1/files/{file_id}` 提前销毁。

### 11.4.8 官方 SDK 与社区开源项目高频踩坑实录
结合 `replicate-javascript`、`replicate-python`、`@ai-sdk/replicate`、`litellm` 等主流开源项目 Issues 与开发者社区实测反馈，接入时需额外规避以下 5 个工程坑：
1. **官方 JS/Python SDK v1.0+ 的 `FileOutput`（`ReadableStream`）JSON 序列化变 `{}` 巨坑**：`replicate.run()` 在新版官方 SDK 中默认不再返回 URL 字符串，而是将文件输出包装为 `FileOutput` 流对象（Web `ReadableStream` 子类）。在 Next.js Route Handler、Cloudflare Workers 或 Express 中直接执行 `Response.json({ output })` 会被序列化为空对象 `{}` 或 `[{}]`！**解法**：初始化客户端时显式传入 `new Replicate({ useFileOutput: false })`、或调用 `fileOutput.url()`（Python 侧取 `item.url` / `str(item)`），或在网关层直接调用本章原生 REST API。
2. **前端浏览器严禁直连 `api.replicate.com`（零 CORS 支持）**：Replicate 核心 API 故意不下发 `Access-Control-Allow-Origin` 响应头，浏览器端直接 `fetch("https://api.replicate.com/v1/...")` 会 100% 触发 CORS 拦截并暴露 `r8_` 密钥；所有 API 请求必须经由后端或 Serverless Worker 转发（仅产出后的 `replicate.delivery` 图片 CDN 链接允许前端 `<img>` / `fetch` 在 1 小时有效期内直接加载）。
3. **`input` 未知字段严格拦截（`HTTP 422 Additional property`）与官方网页旧示例污染**：Replicate 按模型版本的 OpenAPI `Input` Schema 对未声明字段做严格拒绝——无论是客户端封装不小心把 `signal` 等控制项混入 `input`，还是直接复制官方 Playground 历史示例快照中残留的废弃字段（如 SD 3.5 的 `steps`/`output_quality`、`flux-2-pro` 的 `prompt_upsampling`、`flux-2-klein-9b` 的 `megapixels`、`dreamina-3.1` 与 `qwen-image-edit` 的 `enhance_prompt`、`qwen-edit-multiangle` 的 `use_multiple_angles`、`gpt-image-2` README 的 `user_id`、`bria/*` 的 `steps_num`/`num_results`），都会报错拒绝，统一网关必须按模型 Schema 白名单裁剪入参。
4. **内容安全拦截返回 `HTTP 200/201` + `status: "failed"`（`E005`），而非 `HTTP 4xx`**：当输入提示词、参考图或生成结果触发模型安全护栏时，API 创建与查询均返回正常 HTTP `2xx`，而在预测对象中置 `status: "failed"`、`output: null`，并在 `error` 中返回 **`(E005)`**（`"The input or output was flagged as sensitive..."`）或 `"NSFW content detected..."`；此外托管公有端点（如部分官方 FLUX 路由）在平台合规层面对高危类别强制拦截，不能依赖 `disable_safety_checker: true` 绕过平台底线策略。
5. **`go_fast=true` 导致固定 `seed` 失效与 LoRA 权重 `1.5x` 过曝**：在 `flux-schnell`、`flux-dev-lora`、`flux-schnell-lora` 等模型中，默认开启的 `go_fast: true`（fp8 量化加速）不仅会使相同 `seed` 失去跨次确定性复现能力，还会自动对 `lora_scale` / `extra_lora_scale` 乘以 **`1.5x`**（常导致社区反馈人物/风格 LoRA“过拟合炸裂”）；需要精确复现 `seed` 或按原始权重测试 LoRA 时应设 `go_fast: false`，而在 `replicate/flux-3-klein-image-lora` 中使用带触发词的 LoRA 时则必须设 `upsample_prompt: false`。

---

## 11.5 Replicate 官方文档参考链接

- Replicate HTTP API Reference：[https://replicate.com/docs/reference/http](https://replicate.com/docs/reference/http)
- LLM 机器可读文档总索引：[https://replicate.com/docs/llms.txt](https://replicate.com/docs/llms.txt)（公开单模型实时 Schema 约定：`https://replicate.com/{model_owner}/{model_name}/llms.txt`）
- 官方平台 OpenAPI Schema（仅支持 `GET`）：[https://api.replicate.com/openapi.json](https://api.replicate.com/openapi.json)
- 创建预测与同步等待（`Prefer: wait` 文件提前返回机制）：[https://replicate.com/docs/topics/predictions/create-a-prediction](https://replicate.com/docs/topics/predictions/create-a-prediction)
- 预测生命周期与超时取消机制（Prediction Lifecycle）：[https://replicate.com/docs/topics/predictions/lifecycle](https://replicate.com/docs/topics/predictions/lifecycle)
- 输入文件上传与删除（Files API & Data URI）：[https://replicate.com/docs/topics/predictions/input-files](https://replicate.com/docs/topics/predictions/input-files)
- 预测与文件数据保留策略（Data Retention）：[https://replicate.com/docs/topics/predictions/data-retention](https://replicate.com/docs/topics/predictions/data-retention)
- 速率限制与低余额节流说明（Rate Limits）：[https://replicate.com/docs/topics/predictions/rate-limits](https://replicate.com/docs/topics/predictions/rate-limits)
- Webhooks 事件机制总览：[https://replicate.com/docs/topics/webhooks](https://replicate.com/docs/topics/webhooks)
- Webhook Standard Webhooks 验签指南（Verify Webhooks）：[https://replicate.com/docs/topics/webhooks/verify-webhook](https://replicate.com/docs/topics/webhooks/verify-webhook)
- Official Models 官方模型机制说明：[https://replicate.com/docs/topics/models/official-models](https://replicate.com/docs/topics/models/official-models)
- `E####` 运行错误码参考手册：[https://replicate.com/docs/reference/error-codes](https://replicate.com/docs/reference/error-codes)
- 官方认证模型总合集（Official Models Collection）：[https://replicate.com/collections/official](https://replicate.com/collections/official)
- 文生图官方模型合集（Text-to-Image Collection）：[https://replicate.com/collections/text-to-image](https://replicate.com/collections/text-to-image)
- 图像编辑官方模型合集（Image Editing Collection）：[https://replicate.com/collections/image-editing](https://replicate.com/collections/image-editing)

---

> [← 返回总目录](./README.md) · 上一章：[10. fal.ai 原生](./10-fal-ai.md) · 下一章：[12. Recraft 原生](./12-recraft.md)
