> [← 返回总目录](./README.md) · 上一章：[9. Black Forest Labs / FLUX 原生](./09-bfl-flux.md) · 下一章：[11. Replicate 原生](./11-replicate.md)

# 10. fal.ai 原生

## 本章目录

- [10.1 fal.ai 平台协议层（通用接口规范）](#101-falai-平台协议层通用接口规范)
- [10.2 fal.ai 主流生图模型目录与逐模型端点/全量参数](#102-falai-主流生图模型目录与逐模型端点全量参数)
- [10.3 工程对接跨模型差异速查表（高频避坑）](#103-工程对接跨模型差异速查表高频避坑)
- [10.4 fal.ai 官方文档参考链接](#104-falai-官方文档参考链接)

---

## 10.1 fal.ai 平台协议层（通用接口规范）

fal.ai 将所有托管模型统一抽象为 `{owner}/{app}` 或带子路径的 `{owner}/{app}/{subpath}` 端点，提供**同步直连（含多模型回退链 `/execute` 与直连 SSE `/stream`）**、**双向实时 WebSocket（`/realtime`）**与**异步队列（Queue API）**三套核心推理协议入口。

### 10.1.1 鉴权规范、API Key 权限预设与浏览器跨域（CORS 实测）

所有 HTTP 请求（同步、回退链、队列提交、查状态、取结果、取消、文件上传初始化与 Platform API）均使用统一的 `Authorization` 请求头，采用 `Key` 前缀（**非** `Bearer`）：

```http
Authorization: Key $FAL_KEY
Content-Type: application/json
```

- **细粒度权限与 7 档官方 Preset**：
  - 推理 API 三项基础权限：**提交/直连运行** `models:requests:submit`、**查询状态/拉取结果** `models:requests:read`、**取消任务** `models:requests:cancel`。
  - 创建密钥时可选 **7 档官方权限预设（Preset）**：**`API`**（调用托管模型推荐默认，含上述三项请求权限、模型目录/分析读取、工作流执行、CDN 上传下载与短期 Token 签发）、`SERVERLESS`、`DEPLOY`、`COMPUTE`、`BILLING`、`READONLY`、`FULL`（除创建新 Key 外的账号全权限；历史遗留 `ADMIN` / `API` Scope 密钥仍向后兼容，`ADMIN` 等效于 `FULL`）。亦可在创建时通过 **Allowed models** 锁定允许调用的模型白名单（创建后不可更改，且密钥会转为静态快照策略）。
- **请求体安全溯源元数据 `user`**：平台支持在推理请求 JSON 载荷中可选传入通用元数据字段 **`user`**（`string`，最长 **`256` 字符**），用于透传经哈希或假名化脱敏后的终端用户/会话标识以关联内容安全审计报告（严禁直接传邮箱/姓名等 PII；该字段不改变模型生成行为或安全阈值）。即使调用支持上游第三方密钥的模型，请求头仍须携带有效 `$FAL_KEY`。
- **浏览器跨域（CORS）全域名 `OPTIONS` 预检实测与纯前端 BYOK vs SaaS 代理选型**：
  - **纯前端 BYOK（用户自带 `$FAL_KEY` 工作台）可 100% 零反代直连**：与 BFL（`api.bfl.ai`）和 Replicate（`api.replicate.com`）故意关闭 CORS 不同，**fal.ai 推理、存储与 CDN 全链路网关均原生开启了浏览器 CORS 放行**（2026-12 全域名实测）：
    1. **`queue.fal.run` / `queue.falrun.com`（异步队列）**：动态反射任意请求 `Origin`（`Access-Control-Allow-Origin: <Origin>` + `Allow-Credentials: true`）并**全量反射 `Access-Control-Request-Headers`**（含 `authorization`、`content-type` 及 `x-fal-store-io`、`x-fal-object-lifecycle-preference`、`x-fal-request-start-timeout` 等所有自定义控制头），`POST` 提交、`GET` 状态/SSE 流/结果与 `PUT` 取消全部直通（注：队列网关未下发 `Access-Control-Expose-Headers`，前端 JS 无法读取 `x-fal-*` 响应头，但核心字段均位于 JSON Body 内）。
    2. **`fal.run` / `falrun.com`（同步直连、`/execute` 回退链、`/stream`）**：同样动态反射任意 `Origin` 与自定义请求头，且额外下发 **`Access-Control-Expose-Headers: *`**，浏览器 `fetch()` 可直接读取 `x-fal-request-id`、`X-Fal-Billable-Units`、`X-Fal-Error-Type` 等响应头。
    3. **`rest.fal.ai`（`/storage/upload/initiate`、`/tokens/realtime`、`/storage/auth/token`、`/storage/files/delete`）**：动态反射任意 `Origin` 与自定义头（含 `x-fal-object-lifecycle-preference`），`max-age: 600`，纯前端可直接初始化文件上传与换取短期 Token。
    4. **`v3b.fal.media` / `v3.fal.media`（CDN 二进制上传 `PUT` 与结果图读取 `GET`）**：全通配放行（`Access-Control-Allow-Origin: *`、`Allow-Methods: *`、`Allow-Headers: *`、`max-age: 86400`），前端不仅可直传本地参考图，更可直接 `fetch()` 结果图转 `Blob` 存入 IndexedDB，或以 `<img crossOrigin="anonymous">` 绘入 `<canvas>` 做局部重绘涂抹（**零 Tainted Canvas 污染**）。
    5. **`api.fal.ai`（Platform API v1） vs `fal.ai` 主站（⚠️ 唯一无 CORS 禁区）**：`api.fal.ai/v1/*` 开启 `Access-Control-Allow-Origin: *`，但 **`Access-Control-Allow-Headers` 固定写死为 `Content-Type,Authorization,Idempotency-Key`**（前端请求 `api.fal.ai` 时切勿附加其他自定义头）；而 **`https://fal.ai/api/openapi/queue/openapi.json` 主站接口未配置任何 CORS 响应头**，纯前端动态自省模型 Schema 时请勿调用 `fal.ai/api/openapi/...`，应改调支持跨域的 `GET https://api.fal.ai/v1/models?endpoint_id={id}&expand=openapi-3.0`。
  - **多租户 SaaS（平台方统一托管 `$FAL_KEY`）代理方案**：若由你方统一买单、不能向终端浏览器暴露平台 `$FAL_KEY`，则前端 `@fal-ai/client` 应配置 `fal.config({ proxyUrl: "/api/fal/proxy" })`（SDK 会将真实目标 URL 放入 **`x-fal-target-url`** 请求头发往你的后端，由 `@fal-ai/server-proxy` 校验端点白名单并注入 `Authorization: Key $FAL_KEY` 转发）。

---

### 10.1.2 同步调用、回退链（Fallback Chains）、直连 SSE 与实时 WebSocket 协议

适合耗时极短（亚秒级～数秒级，如 `flux/schnell`、`flux-2/klein/*`、`z-image/turbo`）或低延迟交互式的实时推理场景：

#### (1) 同步 HTTP 直连与直连 SSE 流式

- **同步 Endpoint**：`POST https://fal.run/{endpoint_id}`（官方高可用容灾备用域名：`https://falrun.com/{endpoint_id}`）
- **直连 SSE 流式 Endpoint**：`POST https://fal.run/{endpoint_id}/stream`（仅限支持流式输出的端点；响应 `Content-Type: text/event-stream`，直接推送增量帧/事件流，同样绕过队列且无自动重试）
- **行为特征与限制**：
  - 请求体即为模型的 JSON Input Payload（**单次 HTTP 请求体上限为 `64 MiB`**，超限直接返回 `413 Payload Too Large`），成功时直接返回模型的 Output JSON，并在响应头附带 `x-fal-request-id` 与计费单元头 `X-Fal-Billable-Units`。
  - **纯 HTTP 无自动重试 vs SDK 客户端有限重试**：原生 HTTP 直连 `fal.run` 触发账号或单端点并发上限时立即返回 HTTP **`429`**（附带 `X-Fal-Needs-Retry: 1`，**不会**像队列那样挂起排队！注：官方 `concurrency-limits` 文档开篇“请求绝不因并发限制被拒绝”仅指 Queue API）。使用官方 SDK `fal_client.run()` / `fal.run()` 时，客户端虽内置了针对 `429` 与 `502`/`503`/`504` 的指数退避重试，但**客户端最多仅重试 `10` 次**，耗尽后即便未设 `start_timeout` 也会抛错退出；此外 **JavaScript 版 `fal.run()` 不支持 `headers`、`hint` 与客户端 `timeout` 参数**（仅支持 `startTimeout`），需传平台请求头时请改用 `fal.subscribe()` 或 `fal.queue.submit()`。生产环境常规生图任务强烈推荐使用 **Queue API**。

```bash
curl --request POST \
  --url https://fal.run/fal-ai/flux/schnell \
  --header "Authorization: Key $FAL_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "prompt": "A minimalist studio photo of a ceramic coffee mug on oak wood",
    "image_size": "square_hd"
  }'
```

#### (2) 同步多模型回退链（Synchronous Fallback Chains：`POST https://fal.run/execute`）

在单次同步 HTTP 请求中串联 **1 个主模型 + 最多 2 个 `fallback` 备选模型**（单链总计最多 3 个端点），当上游繁忙排队超时或发生指定临时错误时由网关自动切至下一备选模型：

- **Endpoint**：`POST https://fal.run/execute`（可选测试 Query 参数 **`?fal_fallback_test_candidate=1`** 或 **`2`**，用于在联调时跳过主模型直接验证第 1 或第 2 个 `fallback` 候选分支）
- **请求体结构**：
  - 顶层定义主模型：`endpoint`（完整 `endpoint_id`，允许带子路径）、`input`（主模型入参对象）、可选 `config: { start_timeout?: float, fallback_errors?: string[] }` 以及 `fallback` 数组（最多 2 项，每项各自拥有独立的 `endpoint`、`input` 与可选 `config`，**不继承**主模型 `config`）。
  - `config.start_timeout`：模型开始执行的截止秒数（须 **`> 0.1`**，覆盖该次尝试请求头中的 `X-Fal-Request-Start-Timeout`，超时未启动记为 `"queue_timeout"`）；`config.fallback_errors` 默认开启 **`["queue_timeout", "internal_error", "rate_limited"]`**，另可按需显式加入默认关闭的 **`"bad_request"`**（`422` 入参校验不兼容时回退）与 **`"safety_rejected"`**（`422` `content_policy_violation` 内容拦截时回退）；传 `[]` 则遇到任何错误立即停止回退。
  - **主输入动态引用（`"$input"` / `"$input.<key>"`）**：备选模型的 `input` 字段值可写为完整引用字符串 `"$input"`（复用整个主输入对象）或点分对象路径如 `"$input.prompt"`、`"$input.image.url"`（始终解析自**主模型** `input` 并保留原 JSON 值类型；**必须作为独立完整字符串值**，不支持字符串内插拼接或数组下标如 `$input.images.0`；若引用键不存在则请求直接返回 `422` 且不执行任何模型，若替换引用后单模型载荷超限则返回 `413`）。
- **响应结构与 `attempts` 记录规则**：返回 `{ "status": "OK" | "ERROR", "endpoint": "<实际命中或末次尝试端点>", "request_id": "...", "output": { ... }, "attempts": [...] }`（全部失败时 `status` 为 `"ERROR"`，HTTP 状态码取末次尝试状态码，附带 `reason`: `"fallback_not_allowed" | "fallback_exhausted" | "test_candidate_failed"`、`message`、`error: { status, body }`）。
  - **⚠️ `attempts` 数量避坑**：官方文档表格虽简写为“链中每个模型一条记录”，但**常规模式下若主模型已成功或因不可回退错误（`fallback_not_allowed`）提前终止，`attempts` 仅包含实际执行过的模型记录**；仅在 `?fal_fallback_test_candidate=1|2` 测试模式下，未执行的前后模型才会以 `{"endpoint": "...", "outcome": "skipped"}` 出现在 `attempts` 中（注意：测试模式会真实运行所选候选模型并正常计费）。每次尝试独立生成 `request_id` 并按各自计费规则独立结算（5xx 失败尝试不计费）。
- **协议边界与熔断限制**：**仅支持同步 HTTP 直连**（不支持 Queue，且拒绝任何以 `stream`、`ws`、`realtime` 结尾的端点以及 `workflows/...`、`comfy/...` 工作流端点；官方 SDK 无专用封装方法，直接发送 HTTP `POST` 即可）。当触发**账号级全局并发上限**（因下一模型共享同一账号配额），或遇到 **`400` / `404`** 等无回退分类的错误时，**回退链立即终止**。（注：此机制独立于单端点内置自动回退，后者仍会在单次尝试内部生效，可通过请求头 `x-app-fal-disable-fallback: true` 关闭。）

```bash
curl --request POST \
  --url https://fal.run/execute \
  --header "Authorization: Key $FAL_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "endpoint": "fal-ai/flux-2/klein/9b",
    "input": { "prompt": "A neon cyberpunk street in rain" },
    "config": { "start_timeout": 8 },
    "fallback": [
      {
        "endpoint": "fal-ai/flux/schnell",
        "input": { "prompt": "$input.prompt", "num_inference_steps": 4 },
        "config": { "start_timeout": 15, "fallback_errors": ["queue_timeout", "internal_error"] }
      }
    ]
  }'
```

#### (3) 双向实时流推理协议（Real-Time WebSocket：`wss://fal.run/{owner}/{app}/realtime`）

面向显式开放实时流端点的模型（如 `fal-ai/flux-2/klein/realtime`、`krea/v3/realtime`、`fal-ai/fast-lcm-diffusion`），建立持久双向 WebSocket 连接绕过队列直连热态 Runner，实现亚 100ms 级交互式连续生图：

- **WebSocket Endpoint**：`wss://fal.run/{owner}/{app}/realtime`（自定义路径可通过 SDK `path` 选项覆盖；连接保持期间 Runner 持续驻留热态，后续帧免排队、免冷启动；⚠️ 队列专有控制项如 `start_timeout`、`priority`、`webhook_url`、自动重试、`X-Fal-No-Retry`、`X-Fal-Tags` 以及备用域名 `falrun.com` 对 WebSocket 连接**均不生效**）
- **帧序列化与 SDK 调用差异避坑**：底层默认采用二进制 **MessagePack（`msgpack`）** 编码收发载荷（JS `fal.realtime.connect()` 可通过 `encodeMessage` / `decodeMessage` 切换为 JSON 文本帧，并使用 `onResult` / `onError` 回调）。⚠️ **Python SDK 语法勘误**：Python `fal_client.realtime()` / `realtime_async()` 是**上下文管理器**，通过 `with fal_client.realtime("fal-ai/my-app", path="/my-custom-ws") as conn:` 配合 `conn.send(...)` / `conn.recv()` 收发，**不支持 `on_result` 回调参数**（官方 `real-time.md` 自定义路径小节的 `on_result=handle_result` 系混入 JS 风格的文档笔误）。
- **客户端短期令牌签发（免暴露 `$FAL_KEY`）**：浏览器或移动端直连 WebSocket（或 `connectionMode: "client"` 流式连接）时，由业务后端验证自身用户登录态后调用 **`POST https://rest.fal.ai/tokens/realtime`**（请求头 `Authorization: Key $FAL_KEY`，请求体如 `{"allowed_apps": ["fal-ai/fast-lcm-diffusion/realtime"], "duration": 120}`，`allowed_apps` 可填完整端点路径或 App 名，有效期单位为秒）签发短期 JWT，并在前端配合 `tokenProvider` + `tokenExpirationSeconds: 120` 自动续期，或通过服务端 `proxyUrl` 代理。

---

### 10.1.3 队列异步调用协议（Queue API — 官方生产推荐）

队列系统提供持久化排队、自动扩缩容、并发限流缓冲、基础设施故障自动重试（默认最多 10 次总尝试）、实时状态流与 Webhook 回调。

#### 关键规则：`endpoint_id` 与 `base_endpoint_id`（Subpath 剥离规则）

> **⚠️ 核心避坑规则**：fal.ai 端点标识格式为 `{owner}/{app}` 或 `{owner}/{app}/{subpath...}`。
> - **提交任务（Submit）**：必须使用**完整** `{endpoint_id}`（包含所有子路径）。
> - **查询状态 / 获取结果 / 取消任务**：URL 路径中的 `{base_endpoint_id}` **必须只保留前两段 `{owner}/{app}`，剥离后面的所有子路径**！若未剥离子路径直接拼接 `/requests/{request_id}/status` 等路径，网关将直接返回 **HTTP `405 Method Not Allowed`**！
>
> **示例对照**：
> | 完整 `endpoint_id`（用于 Submit） | `base_endpoint_id`（用于 Status / Result / Cancel） |
> | :--- | :--- |
> | `fal-ai/flux/dev` | `fal-ai/flux` |
> | `fal-ai/flux-pro/v1.1` | `fal-ai/flux-pro` |
> | `fal-ai/flux-pro/kontext/max` | `fal-ai/flux-pro` |
> | `fal-ai/bytedance/seedream/v5/lite/text-to-image` | `fal-ai/bytedance` |
> | `fal-ai/recraft/v4/pro/text-to-vector` | `fal-ai/recraft` |
> | `xai/grok-imagine-image/v2.0/text-to-image` | `xai/grok-imagine-image` |
> | `blackforestlabs/flux-3.1/fast/text-to-image` | `blackforestlabs/flux-3.1` |
> | `openai/gpt-image-2.6/sunburst/edit` | `openai/gpt-image-2.6` |
> | `google/nano-banana-3/svg-layering` | `google/nano-banana-3` |
> | `bytedance/seedream/v5.5/layerize` | `bytedance/seedream` |
> | `alibaba/qwen-image-3/edit` | `alibaba/qwen-image-3` |
> | `ideogram/v4.6/edit` | `ideogram/v4.6` |
> | `recraft/v4/style/pro/text-to-vector` | `recraft/v4` |
> | `microsoft/mai-image-2.7/flash/edit` | `microsoft/mai-image-2.7` |
> | `luma/agent/uni-1/v1/max/edit` | `luma/agent` |
>
> **官方最佳实践与社区 HTTP 客户端避坑**：
> 1. 提交任务后，服务端会在 JSON 中直接返回绝对地址 `status_url`、`response_url`、`cancel_url`（若通过容灾备用域名 `queue.falrun.com` 提交，注意将返回 URL 中的主机名同步替换为备用域名）。**生产代码应直接使用这三个返回的 URL，无需手动截断拼接。**
> 2. **工作流与 HTTP 客户端 `GET` 带 Body 触发 `405` / `422` 坑**（n8n / Make / Postman 等社区高频问题）：对 `status_url` 或 `response_url` 发起 `GET` 请求时，**必须确保完全剥离请求体（Empty Body）**；部分自动化工具复用上一节点的 JSON Body 发送 `GET` 会被边缘网关直接拦截返回 `405` 或 `422`。
> 3. **Python / JS 官方 SDK 响应包装与参数签名差异**：
>    - **JS `@fal-ai/client` v1.x 外层 `.data` 包装**：`await fal.subscribe(...)` / `fal.run(...)` / `fal.queue.result(...)` 返回结构均为 **`{ data: <模型输出 JSON>, requestId: "..." }`**（读取图片须用 **`result.data.images[0].url`**）；而 Python `fal_client`、原生 REST `GET response_url`（及已废弃旧包 `@fal-ai/serverless-client`）直接返回模型输出顶层对象 `result["images"][0]["url"]`。
>    - **`subscribe()` 参数单位与具名选项不对等**：Python 客户端总等待超时叫 `client_timeout`（单位**秒**，未设 `start_timeout` 时会自动同步设置服务端 `start_timeout = client_timeout`），JS 端叫 `timeout`（单位**毫秒**，`startTimeout` 仍为秒）；此外 **JS 版 `fal.subscribe()` 不接受具名参数 `hint`**（需传 `X-Fal-Runner-Hint` 到 `headers` 或改调 `fal.queue.submit()`；官方 `queue.md` 中“接受所有 `submit()` 参数”与下文 JS 说明存在自相矛盾，以实际 SDK 签名为准）。

---

#### (1) 提交任务（Enqueue）

- **Endpoint**：`POST https://queue.fal.run/{endpoint_id}`（官方高可用容灾备用域名：`https://queue.falrun.com/{endpoint_id}`；请求体上限同样为 **`64 MiB`**）
- **可选 Query 参数**：
  - `?fal_webhook=<url_encoded_webhook_url>`：任务完成时由 fal 主动回调的 URL（强烈建议使用直达最终路径的 HTTPS 地址）。
  - `?fal_max_queue_length=<integer>`：全局队列深度熔断保护；若该端点当前等待中的请求总数（**跨平台所有调用方合计**）达到/超过该阈值，立即返回 HTTP `429` 快速失败，避免实时业务积压。⚠️ **官方原文勘误**：该参数在 Queue OpenAPI 规范中**严格仅作为 URL Query 参数生效**，SDK 暂未暴露具名参数，请直接拼接到提交 URL 上（切勿按官方 `common-parameters.md` 备注后半句笔误塞入 HTTP `headers`）。
- **响应示例**（HTTP `200`，除全局 `queue_position` 外还可能附带当前账号维度的排队计数 `user_queued_count` 与 `user_queue_position`）：

```json
{
  "status": "IN_QUEUE",
  "request_id": "764cabcf-b745-4b3e-ae38-1200304cf45b",
  "response_url": "https://queue.fal.run/fal-ai/flux-pro/requests/764cabcf-b745-4b3e-ae38-1200304cf45b",
  "status_url": "https://queue.fal.run/fal-ai/flux-pro/requests/764cabcf-b745-4b3e-ae38-1200304cf45b/status",
  "cancel_url": "https://queue.fal.run/fal-ai/flux-pro/requests/764cabcf-b745-4b3e-ae38-1200304cf45b/cancel",
  "logs": null,
  "metrics": {},
  "queue_position": 0
}
```

#### (2) 查询任务状态（Status Polling & SSE Streaming）

- **轮询 Endpoint**：`GET https://queue.fal.run/{base_endpoint_id}/requests/{request_id}/status`
- **HTTP 状态码区分**：任务处于 `IN_QUEUE` 或 `IN_PROGRESS` 时返回 HTTP **`202 Accepted`**；进入 `COMPLETED` 终态时返回 HTTP **`200 OK`**（注：即使模型执行报错或已被取消，队列状态仍为 `COMPLETED`，此时状态体可附带 `error` 与 `error_type`）。
- **Query 参数**：
  - `logs=1`：在响应中附带 Runner 实时执行日志数组 `logs: [{ message, timestamp, labels }]`（官方 `LogEntry` Schema 含 `labels` 对象，**无 `level` 字段**；⚠️ **权限限制**：仅当调用方是该 Serverless App 的所有者时才返回真实日志，调用公共/第三方托管模型时 `?logs=1` 始终返回空数组 **`[]`**）。
- **SSE 流式状态（免轮询）**：`GET https://queue.fal.run/{base_endpoint_id}/requests/{request_id}/status/stream`（同样支持 `?logs=1`，通过 Server-Sent Events 持续推送状态变化直到 `COMPLETED`，空闲期间每 **15 秒**发送一次 `: keep-alive` 注释帧防代理断连）。
- **队列状态枚举（`status`）**：

| 状态值 | HTTP 状态码 | 含义 | 附加字段 |
| :--- | :--- | :--- | :--- |
| `IN_QUEUE` | `202` | 任务已入队，正在等待可用 GPU Runner 或账号并发槽位 | `queue_position`、`user_queued_count` / `user_queue_position`（可选）、`response_url`、`status_url`、`cancel_url` |
| `IN_PROGRESS` | `202` | Runner 已接单并正在执行模型推理 | `logs`（传入 `logs=1` 时返回 `LogEntry[]`，非 App 所有者为 `[]`） |
| `COMPLETED` | `200` | 推理执行已结束（成功、应用层报错或已取消），可拉取最终结果 | `metrics`（如 `inference_time`）、`logs`、`error` / `error_type`（失败时） |

#### (3) 获取最终结果（Result）

- **Endpoint**：`GET https://queue.fal.run/{base_endpoint_id}/requests/{request_id}`
- **行为说明**：
  - 仅在状态为 `COMPLETED` 后调用，成功时返回模型最终 Output JSON（若推理失败则返回对应错误状态码如 `422`/`500` 与错误体；**若任务已被取消则返回 HTTP `499`**；若结果缓存已过期或 `request_id` 不属于当前账号则统一返回 **`404`** 以防泄露请求存在性）。
  - 若任务尚未完成即调用该接口，服务端返回 `400 Bad Request`。
  - **队列短期缓存 TTL 与 90 天历史存储边界**：队列层结果默认缓存 **1 小时**，但当**序列化结果体积 `≥ 10 KB` 时队列层缓存 TTL 缩短为约 `6 分钟`**！若开启 `X-Fal-Store-IO: 1`（默认开启），结果在队列短期缓存过期后仍可通过 90 天请求历史读取，但**体积 `> 1 MB` 的超大响应载荷不会被写入 90 天历史存储**。因此生产环境（尤其开启 `X-Fal-Store-IO: 0` 或返回大载荷/内联 Base64 时）必须在 `COMPLETED` 后立即拉取结果或挂载 Webhook。

#### (4) 取消任务（Cancel）

- **Endpoint**：`PUT https://queue.fal.run/{base_endpoint_id}/requests/{request_id}/cancel`
- **精确状态码与响应体枚举**：
  - `200 OK` — `{"status": "OK"}`：任务仍在 `IN_QUEUE`，已直接从队列移除（不计费）。
  - `202 Accepted` — `{"status": "CANCELLATION_REQUESTED"}`：任务已处于 `IN_PROGRESS`，已向 Runner 下发异步中止信号。
  - `400 Bad Request` — `{"status": "ALREADY_COMPLETED"}`：任务已执行完毕，无法取消。
  - `404 Not Found` — `{"status": "NOT_FOUND"}`：`request_id` 不存在或不属于当前鉴权账号。

#### (5) Webhook 回调与 Ed25519 验签规范

提交时通过 `?fal_webhook=https://your.domain/callback` 挂载回调地址后，任务完成时 fal 会向该地址发送 HTTP `POST`：

- **回调 Payload**：
  - 成功：`{ "request_id": "...", "gateway_request_id": "...", "status": "OK", "payload": { ...模型输出... }, "error": null }`
  - 失败：`{ "request_id": "...", "gateway_request_id": "...", "status": "ERROR", "payload": { "detail": [...] }, "error": "..." }`
  - 非 JSON 序列化失败：`payload` 为 `null`，并附带 `payload_error` 说明字段。
  - *注*：`gateway_request_id` 标识网关最后一次重试事务 ID；发生系统自动重试时与初始 `request_id` 可能不同。
- **投递与重试铁律（极易踩坑）**：
  - **严禁 `3xx` 重定向**：fal Webhook 投递器**绝不跟随任何 HTTP `301`/`302`/`307`/`308` 重定向**（例如 `http -> https` 或末尾斜杠跳转），收到 `3xx` 会直接判定为永久投递失败且**不再重试**！
  - **网络与重试策略**：拒绝解析到私有/回环网段（SSRF 防护）的目标域名；首次投递超时为 **15 秒**，遇到 **HTTP `4xx`、`5xx`** 或网络超时均会按指数退避持续重试（最多 **31 次**，单次重试请求超时 **120 秒**），**直至队列结果缓存过期为止**。可通过 `GET https://api.fal.ai/v1/meta` 动态拉取官方 `webhook_ip_ranges` 白名单。
- **Webhook 验签请求头**：
  - `X-Fal-Webhook-Request-Id`
  - `X-Fal-Webhook-User-Id`
  - `X-Fal-Webhook-Timestamp`（Unix 秒级时间戳，防重放校验建议窗口 ±5 分钟）
  - `X-Fal-Webhook-Signature`（Ed25519 签名，Hex 编码）
- **公钥获取地址（JWKS）**：**`https://rest.fal.ai/.well-known/jwks.json`**（旧测试域名 `https://rest.alpha.fal.ai/.well-known/jwks.json` 仅作历史兼容，新接入统一使用 `rest.fal.ai`；**本地公钥缓存 TTL 不得超过 24 小时**，以兼容密钥轮换）。使用其中的 Ed25519 公钥对拼接字符串 `request_id + "\n" + user_id + "\n" + timestamp + "\n" + sha256_hex(raw_body)` 进行验签。
  - **⚠️ 验签关键细节**：`request_id`、`user_id`、`timestamp` 三项**必须严格从上述 `X-Fal-Webhook-*` HTTP 请求头读取（切勿从 JSON 回调体中读取 `request_id`）**；`sha256_hex(raw_body)` 须对**原始未解析字节流（Raw Body）**计算并格式化为**小写十六进制（lowercase hex）**。

---

### 10.1.4 平台级可选 HTTP 请求头与响应头

#### (1) 平台级请求头（Request Headers）

| 请求头名称 | 取值类型 / 示例 | 作用与行为说明 |
| :--- | :--- | :--- |
| `X-Fal-Object-Lifecycle-Preference` | JSON 字符串，如 `{"expiration_duration_seconds": 3600, "initial_acl": {"default": "forbid", "rules": [{"user": "<fal_nickname>", "decision": "allow"}]}}` | 控制 fal CDN v3（`https://v3b.fal.media/...`）媒体文件的过期秒数与初始 ACL，覆盖账号默认设置（通过 **`GET` / `PUT https://api.fal.ai/v1/storage/settings`** 查询或更新账号默认值，需 `account:settings:read` / `write` 权限；旧 `rest.fal.ai/storage/settings` 返回 `404`）。<br>• **`initial_acl` 结构警告**：**必须是 JSON 对象**，`default` 与 `rules[].decision` 枚举严格为 **`"allow" \| "forbid" \| "hide"`**（**严禁传字符串 `"private"`**；多凭证同时出现时按最宽权限 `allow > forbid > hide` 求值）。<br>• **作用范围**：在推理请求上携带此头**仅作用于本次推理产出的输出 CDN v3 文件**；输入参考图必须在调用 `/storage/upload/initiate` 上传初始化时传入此头才受保护。未配置时默认不过期且公开可读。 |
| `X-Fal-Request-Start-Timeout` *(旧别名 `X-Fal-Request-Timeout`)* | 浮点数（秒，**`> 0.1`**），如 `15` 或 `2.5` | 设置服务端**开始执行截止时间**（从入队起算，涵盖排队等待、Runner 分配与失败重试耗时；一旦 Runner 开始执行即停止计时，不截断正常推理）。超时前未启动则返回 HTTP **`504`**，附带 `X-Fal-Error-Type: startup_timeout` 与 `X-Fal-Request-Timeout-Type: user`。SDK 对应 `start_timeout`。 |
| `X-Fal-Queue-Priority` | `"normal"` \| `"low"` | 队列调度优先级（默认 `"normal"`）。严格作用于**单用户单端点队列（per-user per-endpoint queue）**：设 `"low"` 仅使该请求让渡给**当前账号自身**在同一端点的 `"normal"` 请求，不同用户之间仍保持公平调度。SDK 对应 `priority`。 |
| `X-Fal-No-Retry` | `"1"` \| `"true"` \| `"yes"` | 禁用队列模式的自动重试机制（默认队列遇到 `503`/`504`/连接异常等临时故障最多执行 10 次总尝试）。 |
| `X-Fal-Retry-Config` | JSON 字符串，如 `{"timeout": {"retries": 0}, "server_error": {"retries": 3}}` | 按故障类别设置独立重试上限：**仅对调用自有部署的 Serverless App 生效**（公共/共享模型 API 会忽略此头）。键名支持 **`timeout`**、**`connection_error`**、**`server_error`**，对应 `{"retries": 0..10}`（首次执行之外的**额外**重试次数）。 |
| `X-Fal-Store-IO` | `"0"` 或 `"1"` | 控制是否将请求输入/输出 JSON 载荷存入控制台历史（默认 `"1"` 保留 **90 天**，单次载荷 `> 1 MB` 自动排除）。设为 `"0"` 用于零数据留存（ZDR）场景（事后擦除可调 `DELETE /v1/models/requests/{id}/payloads`，需 `FULL` 权限 Key）。 |
| `X-Fal-Runner-Hint` | 字符串 | Runner 路由亲和性提示（SDK 对应 `hint`，用于将连续请求导向已热加载特定 LoRA 或会话状态的相同 Runner 实例；目标不可用时自动回退常规调度）。 |
| `x-app-fal-disable-fallback` | `true` / `false` | 设为 `true` 时禁用平台内置的单模型自动备用端点回退机制，确保严格命中指定模型。 |
| `X-Fal-Tags` | 逗号分隔 `k=v`，如 `env=prod,team=design` | 自定义成本归因与审计标签（**单次最多 `10` 个标签**，总长度 `≤ 1 KB`；Key 限 `[A-Za-z0-9._-]` 且 `≤ 64` 字符、自动转小写，**`fal.` 前缀为系统保留**；Value 限无逗号可打印 ASCII 且 `≤ 256` 字符，**`*` 与 `(...)` 括号包裹值为系统保留**；重复 Key 取末次值，任何违规或保留标签会被静默丢弃并在响应头返回 **`X-Fal-Tags-Dropped: 1`**，绝不导致请求失败）。<br>• **启用前提与覆盖边界**：需联系官方支持为账号开启标签报表并激活指定 Key/Value（支持 Value 级激活或高基数 `customer_id` 等 Key 级激活）；仅覆盖按次计费的 HTTP/SSE Model API 调用，**WebSocket 实时连接不采集标签**。 |
| `X-Fal-Workflow-Envelope` | `"true"` / `"false"` | 仅在调用 `workflows/<user>/<workflow>` 端点时生效：设为 `"true"` 后最终响应（及 Webhook `payload`）包装为 **`{"output": ..., "nodes": ...}`**，附带每个工作流步骤的端点与子 `request_id`。 |

#### (2) 平台标准响应头（Response Headers）

> **响应头总体积上限**：平台标准响应头与应用自定义响应头合计不得超过 **`16 KB`**，超限会导致响应失败。

| 响应头名称 | 含义与工程用途 |
| :--- | :--- |
| `x-fal-request-id` | 平台全局唯一请求 ID（排查故障或联系官方支持必传）。 |
| `X-Fal-Error-Type` | 基础设施或请求管线失败时的机器可读错误类别（与响应体 `error_type` 一致，共 13 类，详见 `10.1.7`）。 |
| `X-Fal-Request-Timeout-Type` | 当触发 `X-Fal-Request-Start-Timeout` 截止时间导致 `504` 时返回 **`user`**。 |
| `X-Fal-Needs-Retry` / `X-Fal-Needs-Retry-Type` | `X-Fal-Needs-Retry` 为 **`1`** 表示临时故障可安全重试，**`0`** 表示不可重试；并发超限 `429` 时附带 `X-Fal-Needs-Retry-Type: concurrent_requests_limit`。 |
| `X-Fal-Served-From` | 实际处理本次推理请求的底层 Runner 实例标识。 |
| `x-fal-runner-hints` | Runner 返回的粘性会话路由提示信息（配合后续请求头 `X-Fal-Runner-Hint` 实现亲和路由）。 |
| `X-Fal-Billable-Units` | 本次请求产生的计费单元数量（当模型上报计费单元时返回）。 |
| `X-Fal-Tags-Dropped` | 当请求头 `X-Fal-Tags` 存在超限、保留前缀或非法格式标签被网关丢弃时返回 **`1`**（全部保留时不返回此头）。 |

---

### 10.1.5 输入图片/文件传递与纯 REST 存储 / ACL 协议

对于图生图、编辑、重绘等需要传入 `image_url` / `image_urls` / `mask_url` 的端点，fal.ai 支持两种媒体输入格式及一套免 SDK 的纯 HTTP 存储与 ACL 管理接口：

1. **公网可访问 URL / fal CDN v3 URL（官方推荐）**：
   - 使用官方 SDK 时可直接调用 `fal.storage.upload(file)` / `fal_client.upload_file(path)`（大文件自动按 10 MB 分片上传：Python 阈值 100 MB / 10 并发分片，JS 阈值 90 MB / 顺序分片；`fal_client.upload_image(pil_img)` 会自动转 JPEG 后上传）获取 `https://v3b.fal.media/files/b/...` 链接，或传入稳定可访问的公开 HTTP(S) 链接 / S3·GCS·R2 预签名 URL（⚠️ 不支持需额外携带 `Authorization` 头或 Cookie 的私有链接，外部图床切勿开启防盗链或人机验证拦截）。
   - **CDN 域名白名单与容灾边界**：平台现役媒体实际分发自 **`v3b.fal.media`** 与 **`v3.fal.media`**（`v3.fal.media` CNAME 指向 `v3b.fal.media`，两者均带 `Access-Control-Allow-Origin: *`；注：官方 `queue.md` 示例中的裸根域名 `fal.media` 无 A/AAAA 解析记录，仅作占位示意），配置企业防火墙出口、Next.js `images.remotePatterns` 或前端 CSP `img-src` / `connect-src` 时请统一放行 **`*.fal.media`**（`rest.fal.ai` 与 `*.fal.media` 无 `falrun.com` 备用容灾域名，且文件过期后永久物理清除，业务侧收到结果后应及时转存）。
   - **非 SDK 纯 HTTP 两步法直传 fal CDN v3**：
     1. **初始化上传句柄**：`POST https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3`
        - 请求头：`Authorization: Key $FAL_KEY`、`Content-Type: application/json`（**输入文件若需设置过期时间或非公开 `initial_acl`，必须在此步传入 `X-Fal-Object-Lifecycle-Preference`**）
        - 请求体：`{"file_name": "reference.png", "content_type": "image/png"}`
        - 响应体：返回预签名上传地址 `upload_url` 与最终媒体引用地址 `file_url`。
     2. **上传二进制流**：`PUT {upload_url}`（请求头 `Content-Type: image/png`，请求体直接发送文件原始二进制字节，无需再次附带 `$FAL_KEY`），成功后将 `file_url` 填入模型入参。
   - **账号存储策略、单文件 ACL 管理、物理删除与受限文件读取**：
     - **查询 / 更新账号级默认存储生命周期**：`GET https://api.fal.ai/v1/storage/settings`（需 `account:settings:read`）与 `PUT https://api.fal.ai/v1/storage/settings`（需 `account:settings:write`；⚠️ `PUT` 为全量替换，未传或 `null` 字段会重置为系统默认，传空对象 `{}` 清空所有自定义配置；注：`file-access-controls.md` 旧文仍写“暂不支持自助配置账号级默认值”，实际 Platform API v1 已正式开放该端点）。
     - **查询 / 修改已有 CDN v3 文件的 ACL**：`GET` / `PUT https://api.fal.ai/v1/storage/files/acl?url=<url_encoded_file_url>`（必填 Query 参数 **`?url=`**，Body 传 `{"default": "allow"|"forbid"|"hide", "rules": [{"user": "<fal_nickname>", "decision": "allow"}]}`；旧端点 `GET` / `PUT https://rest.fal.ai/storage/files/acl?url=<file_url>` 同样兼容；注意未知 `user` 昵称会被静默丢弃，且文件创建者本人始终保留访问权）。
     - **签发临时访问 URL（免 fal 账号绕过 ACL 分享，最长 7 天）**：
       - **Platform API v1 方式（推荐，直接用 `$FAL_KEY`）**：`POST https://api.fal.ai/v1/storage/files/sign?url=<url_encoded_file_url>`，请求体 **`{"expiration_seconds": 3600}`**（必填整数，范围 `1`–`604800` 秒即最长 7 天）。
       - **CDN 直签方式（使用下方短期 CDN Bearer Token）**：`POST https://v3b.fal.media/files/b/{store}/{filename}/sign`，携带 `Authorization: Bearer <cdn_token>`，请求体 `{"duration": 3600, "scope": ["read"]}`（默认 24h，最长 7 天），返回带 `?identity=...` 的签名下载链接。
     - **以短期令牌读取受 ACL 保护的文件**：受限 CDN 文件**不能直接携带 `$FAL_KEY` 读取**；须先调 `POST https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3`（Body 传 `{}` 或 `{"expiration_seconds": ...}`，默认有效期最长 30 天，返回 `{"token": "...", "expires_at": "..."}`）换取短期 CDN 令牌，随后携带 `Authorization: Bearer <cdn_token>` 请求媒体 URL。
     - **物理删除 CDN 文件**：`POST https://rest.fal.ai/storage/files/delete`（需具备 `assets:write` 权限的 API Key，Body 传 `{"file_url": "https://v3b.fal.media/..."}`）。
2. **Base64 Data URI**：
   - 支持直接传入 `data:image/png;base64,...` 格式字符串。
   - **体积上限与性能提示**：整个推理 JSON 请求体严格受 **`64 MiB`** 网关上限约束（超限报 `413`）；大图或多图参考走 Data URI 会显著膨胀请求体积并拉高网关序列化延迟，生产环境建议统一走 fal CDN v3 URL 或自有对象存储 URL。

---

### 10.1.6 通用响应结构、安全开关策略与 `image_size` 类型定义

#### 标准生图输出结构（Common Image Output）

绝大多数生图与编辑模型返回统一的顶层 JSON 结构（部分厂商封装模型仅返回其中子集，如不含 `timings` 或 `has_nsfw_concepts`）：

```json
{
  "images": [
    {
      "url": "https://v3b.fal.media/files/b/.../output.jpeg",
      "width": 1024,
      "height": 768,
      "content_type": "image/jpeg",
      "file_name": "output.jpeg",
      "file_size": 184320
    }
  ],
  "timings": {
    "inference": 1.42
  },
  "seed": 42195823,
  "has_nsfw_concepts": [false],
  "prompt": "The actual (or expanded) prompt used for generation"
}
```

> **注**：
> - **`enable_safety_checker: false` 账号授权限制**：众多端点在 Schema 中暴露布尔参数 `enable_safety_checker`（默认 `true`），但**除非调用方账号已获 fal 官方支持团队显式授权豁免，否则传入 `enable_safety_checker: false` 仍会在服务端静默保持内容安全过滤开启**（不会报错，但违规内容仍会被拦截或置黑）。
> - **`enable_prompt_expansion`（部分模型名为 `expand_prompt`）附加计费提示**：开启后 fal 会在生图前调用内置 LLM 扩写提示词，会增加少量单次请求附加推理费用与微小的首包延迟。
> - 当请求中开启 `sync_mode: true` 时（支持的端点），`images[].url` 会直接返回 `data:image/...;base64,...` 内联 Data URI，且媒体与输出不写入请求历史。
> - 矢量生图端点（如 Recraft / Ideogram `text-to-vector`）返回相同 `images[]` 结构（部分单图矢量化工具如 `baidu/unlimited-svg`、`recraft/vectorize/pro` 返回单数 `image`），`url` 指向 `.svg` 文件且 `content_type` 为 `"image/svg+xml"`。

#### 通用 `image_size` 类型定义（`ImageSize | Enum`）

fal.ai 自研/托管框架（FLUX、Qwen Image、Wan、Z-Image、Seedream、Ideogram、Recraft、MAI-Image、Krea、MiniMax H3、HiDream、SD3.5 等）广泛使用统一的 `image_size` 联合类型，接受以下两类输入：

1. **标准 6 档预设枚举字符串**：

| 枚举值 | 对应像素尺寸（宽 × 高） | 宽高比 |
| :--- | :--- | :--- |
| `"square_hd"` | `1024 × 1024` | 1:1（高清方图） |
| `"square"` | `512 × 512` | 1:1（标准方图） |
| `"portrait_4_3"` | `768 × 1024` | 3:4（竖版） |
| `"portrait_16_9"` | `576 × 1024` | 9:16（竖屏） |
| `"landscape_4_3"` | `1024 × 768` | 4:3（横版） |
| `"landscape_16_9"` | `1024 × 576` | 16:9（宽屏） |

2. **自定义尺寸对象**：`{ "width": integer, "height": integer }`（例如 `{"width": 1280, "height": 720}`，各模型对单边最小/最大值、总像素范围及对齐倍数如 16/32 的限制略有差异）。
3. **扩展预设与比例/清晰度分离模式（特定模型专有）**：
   - **编辑类 `"auto"` 预设**：商业版 `fal-ai/flux-2-{pro,flex,max}/edit`、`ideogram/v4.5*` & `v4.6*`、`krea/v3/*`、`minimax/h3-image/edit`、`openai/gpt-image-2*` 等支持 `"auto"`（⚠️ 开源权重 `fal-ai/flux-2/edit`、`turbo/edit`、`flash/edit`、`lora/edit`、`klein/*/edit` 及 `blackforestlabs/flux-3/klein/edit-image` **不支持 `"auto"`**，传 `"auto"` 会报 `422`，应省略或传 `null`）。`microsoft/mai-image-2.7/*` 支持扩展预设 `portrait_3_2` / `landscape_3_2`，但**不支持 `"square"`**。
   - **ByteDance Seedream**：v4/v4.5/v5 Lite 支持 `"auto_2K"`、`"auto_4K"`（v5 Lite 另含 `"auto_3K"`）；`bytedance/seedream/v5/pro*`（含 `/us/*`）、`v5/flash*`、`v5.5*`（含 `/layerize`）支持 `"auto_1K"`、`"auto_1.5K"`、`"auto_2K"`。
   - **OpenAI GPT Image 2 / 2.5 / 2.6**（`openai/gpt-image-2*`）：支持标准 6 档预设、`"auto"` 或自定义 `{ "width": int, "height": int }`（宽高须为 `16` 的倍数，总像素范围 `655,360`–`8,294,400` px，单边最高 `3840px`）。
   - **`aspect_ratio` + `resolution` 分离体系**：Google Nano Banana（Pro / 2 / 2.1 / 3）与 Kling V4（`kling/v4/*`）使用 `aspect_ratio` + **大写** `resolution`（如 `"0.5K"` / `"1K"` / `"2K"` / `"4K"` / `"8K"`）；xAI Grok Imagine 1 / 2.0 使用 `aspect_ratio` + **小写** `resolution`（1.x 与 Quality 为 `"1k"` / `"2k"`，2.0 为 `"1k"` / `"1.5k"` / `"2k"`）；FLUX 3 / 3.1 使用 `aspect_ratio` + **小写** `resolution`（`flux-3` 为 `"768sq"`..`"4k"`，`flux-3.1` 严格为 `"1k"` / `"2k"` / `"4k"`，而 `flux-3/klein` 用 `image_size`）；FLUX 1.1 Pro Ultra、`fal-ai/bria/text-to-image/hd`、`meta/muse-image/*`、`luma/agent/uni-1/*` 与 `ideogram/vector/text-to-vector` 则使用 `aspect_ratio`（无 `resolution`）。

---

### 10.1.7 HTTP 错误码、13 类 `X-Fal-Error-Type`、并发配额与计费规则

fal.ai 按**响应体结构**将错误划分为三类：① **请求管线/基础设施错误**（扁平对象 `{"detail": "...", "error_type": "..."}`，同步写入 `X-Fal-Error-Type` 响应头，共 13 类）；② **模型应用层结构化错误**（**顶层固定为对象 `{"detail": [{ loc, msg, type, url, ctx?, input?, categories? }]}`**——⚠️ 切勿被官方 `errors.md` 示例中漏掉外层 `{"detail": ...}` 的裸数组 `[...]` 误导；且遵循 FastAPI/Pydantic 规范 **`loc[0]` 固定为请求位置 `"body"`，`loc[1]` 才是具体报错字段名**如 `["body", "prompt"]`，而非官方表格文字误写的“`loc` 首元素为字段名”；除 `422` 校验/审核错误外，部分模型应用层抛出的 `500`/`504` 如 `internal_server_error`、`generation_timeout`、`downstream_service_error`、`downstream_service_unavailable` 也采用此 `detail` 数组格式）；③ **鉴权与同步并发限流错误**：

| HTTP 状态码 | 响应头 / JSON 错误结构与触发原因 | 队列是否自动重试 | 是否可能计费 | 处理建议 |
| :--- | :--- | :--- | :--- | :--- |
| `400` | • 管线格式错误：`{"detail": "...", "error_type": "bad_request"}`（如非法超时头）<br>• 任务未完成就调 Result URL / 删除载荷，或取消已完成任务（`{"status": "ALREADY_COMPLETED"}`） | 否 | 否 | 校验请求头格式；确认状态为 `COMPLETED` 后再拉取结果或清理载荷 |
| `401` / `403` | 扁平 `DetailError`：**`{"detail": "..."}`**（Key 无效/已过期、缺少 `Key ` 前缀、API Key 权限或 Allowed models 白名单不符、余额耗尽锁账户） | 否 | 否 | 检查 `Authorization: Key $FAL_KEY`、Key 权限范围与账户余额 |
| `404` | 端点不存在/已下架，或队列结果缓存已过期，或 `request_id` 不属于当前账号（队列状态/取消返回 `{"status": "NOT_FOUND"}`，防跨账号探测不返回 `403`） | 否 | 否 | 核对实时 `endpoint_id` 并在缓存 TTL 内及时拉取结果 |
| `405` | • 调用队列 Status / Result / Cancel 时未剥离 `{owner}/{app}` 之后的子路径（Subpath）<br>• 对 `status_url` / `response_url` 发 `GET` 时错误携带了非空请求体 | 否 | 否 | 直接复用提交响应返回的 URL，并确保 `GET` 轮询不携带 Body |
| `413` | 单次请求体超过 **`64 MiB`** 上限（常见于内联多张大图 Base64 Data URI） | 否 | 否 | 改用 `10.1.5` 的 fal CDN v3 上传传 URL |
| `422` | 模型入参校验或内容审核拒绝：`{"detail": [{ loc, msg, type, url, ctx?, input?, categories? }]}`。当触发内容安全策略（**`type: "content_policy_violation"`**）时，`categories` 可返回 `harassment`、`hate`、`illicit`、`self-harm`、`sexual`、`violence`，若由合作厂商模型自有审核层拦截则追加 **`model_moderated`** | 否 | 若已消耗 GPU 推理时间后才在输出端触发拦截，可能计费 | 基于机器可读的 `detail[].type`（如 `image_too_small`、`one_of`、`no_media_generated` 及 `ctx`/`categories`）做分支处理，切勿正则匹配 `msg` 文本 |
| `429` | 同步接口并发超限：返回 `{"detail": "Reached concurrent requests limit of N", "type": "concurrent_requests_limit", "data": {"limit": N, "notify": true\|false}}` 及响应头 **`X-Fal-Needs-Retry: 1`**、`X-Fal-Needs-Retry-Type: concurrent_requests_limit`（**`data.notify: true` 表示触发账号级全局并发上限，`false` 表示触发单端点并发上限**；并发配额**仅统计 `IN_PROGRESS` 执行中请求**，`IN_QUEUE` 排队与调用自有 Serverless App 不占用配额；新账号默认从 **`2`** 起步，按**过去 4 周已付充值账单总额自动扩容至最高 `40`**，超 40 需联系销售）；或队列触发 `?fal_max_queue_length` 限长 | **队列默认无限次排队重调度**（不计入 10 次异常重试配额，除非 `start_timeout` 到期）；同步原生 HTTP 直接抛错（SDK `run()` 客户端最多重试 10 次） | 否 | 生产流量切至 `queue.fal.run`；高频业务随近 4 周充值自动提额或联系销售扩容 |
| `499` | `client_cancelled`（调用方通过 `PUT .../cancel` 取消后请求 Result）或 `client_disconnected`（同步连接客户端提前断开） | 否 | 若 `IN_PROGRESS` 中途取消/断连可能按已执行算力计费 | 区分主动取消与服务端异常，勿盲目重试 |
| `500` | `X-Fal-Error-Type`: **`runner_server_error`** 或 **`internal_error`** | 视健康检查策略而定 | **永不计费** | 业务层结合 `X-Fal-Needs-Retry` 执行指数退避重试 |
| `502` | `X-Fal-Error-Type`: **`runner_incomplete_response`**（Runner 返回了不完整的响应载荷） | **是**（队列默认重试） | **永不计费** | 临时 Runner 异常，队列自动重试或客户端重试 |
| `503` | `X-Fal-Error-Type`: **`runner_scheduling_failure`** / **`runner_connection_timeout`** / **`runner_disconnected`** / **`runner_connection_refused`** / **`runner_connection_error`** | **是**（队列默认最多 10 次总尝试，除非传 `X-Fal-No-Retry`） | **永不计费** | 使用队列模式缓冲 GPU 调度与连接抖动 |
| `504` | `X-Fal-Error-Type`: **`startup_timeout`**（超过 `X-Fal-Request-Start-Timeout`，伴随 `X-Fal-Request-Timeout-Type: user`）或 **`request_timeout`**（单次推理执行超时） | **是**（未超过 `start_timeout` 时队列自动重试） | **永不计费** | 适当放宽 `X-Fal-Request-Start-Timeout` 或改用队列 + Webhook |

> **13 类官方 `X-Fal-Error-Type`（`error_type`）全集速查**：`bad_request` (`400`)、`client_disconnected` (`499`)、`client_cancelled` (`499`)、`internal_error` (`500`)、`runner_server_error` (`500`)、`runner_incomplete_response` (`502`)、`runner_scheduling_failure` (`503`)、`runner_connection_timeout` (`503`)、`runner_disconnected` (`503`)、`runner_connection_refused` (`503`)、`runner_connection_error` (`503`)、`startup_timeout` (`504`)、`request_timeout` (`504`)。

---

### 10.1.8 Platform API v1（模型检索、OpenAPI 自省、计费分析、存储 ACL 与载荷清理）

除 `fal.run` / `queue.fal.run` 推理数据面外，fal.ai 提供 **`https://api.fal.ai/v1`** 平台控制面 REST API，用于动态发现模型目录、自省实时 OpenAPI Schema、预估与审计账单、管理 CDN 存储 ACL 及擦除敏感载荷：

| 操作 | Method & Endpoint | 鉴权与核心参数说明 |
| :--- | :--- | :--- |
| **搜索与批量查询模型（含 OpenAPI & 企业状态自省）** | `GET https://api.fal.ai/v1/models` | 公开检索可免鉴权（高频调用建议带 `Authorization: Key $FAL_KEY` 防限流）。支持查询参数：<br>• `q=<keyword>`、`category=text-to-image\|image-to-image`、`status=active\|deprecated`<br>• `endpoint_id=<id>`（逗号分隔或重复传参批量查询，单次最多 `50` 个）<br>• **`expand=openapi-3.0`**：内联返回该端点的完整实时 OpenAPI 3.0 Schema<br>• **`expand=enterprise_status`**：内联返回模型的企业级就绪与 ZDR 合规覆盖状态 |
| **单端点免限流直取队列 OpenAPI Schema** | `GET https://fal.ai/api/openapi/queue/openapi.json?endpoint_id={endpoint_id}` | 免鉴权直接返回指定 `endpoint_id` 的完整 OpenAPI JSON（含 `components.schemas` 全量字段、默认值与枚举），适合**服务端**网关做契约自省；⚠️ **注意 `fal.ai` 主站未开启浏览器 CORS**，纯前端浏览器内自省 Schema 请改调上方开启了 `Access-Control-Allow-Origin: *` 的 `GET https://api.fal.ai/v1/models?endpoint_id={id}&expand=openapi-3.0`。 |
| **查询模型实时单价 / 执行前费用预估** | `GET https://api.fal.ai/v1/models/pricing`<br>`POST https://api.fal.ai/v1/models/pricing/estimate` | 需 `Authorization: Key $FAL_KEY`；`pricing` 按 `endpoint_id` 查询计费单价与币种；`pricing/estimate` 支持 **3 种严格互斥（`additionalProperties: false`，切勿混传！）的请求体模式**：<br>① **按真实入参预估**：`{"items": [{"endpoint_id": "...", "input": {...}}]}`（`1`–`20` 项，**不含 `estimate_type`**）<br>② **按计费单元数预估**：`{"estimate_type": "unit_price", "endpoints": {"<id>": {"unit_quantity": 4}}}`<br>③ **按历史单次均价预估**：`{"estimate_type": "historical_api_price", "endpoints": {"<id>": {"call_quantity": 10}}}` |
| **用量汇总 / 性能分析 / 逐笔计费事件** | `GET https://api.fal.ai/v1/models/usage`<br>`GET https://api.fal.ai/v1/models/analytics`<br>`GET https://api.fal.ai/v1/models/billing-events` | 需 `Authorization: Key $FAL_KEY`：<br>• `usage`：按端点/用户/时间范围分页统计计费单元、折前单价 `cost_subtotal`、折扣与实付 `cost_total`<br>• `analytics`：时间分桶请求量、成功率/错误率、排队准备耗时 `prepare_duration` 与执行耗时 `duration` 延迟分位数<br>• `billing-events`：逐 `request_id` 计费流水明细（含美元金额与纳美元 `cost_estimate_nano_usd`；已开启标签归因时支持 `?source=tagged-billed` 与 `?tag=k=v`） |
| **账号存储默认策略 & 单文件 ACL / 临时签名** | `GET` / `PUT https://api.fal.ai/v1/storage/settings`<br>`GET` / `PUT https://api.fal.ai/v1/storage/files/acl?url=...`<br>`POST https://api.fal.ai/v1/storage/files/sign?url=...` | • `storage/settings`：需 `account:settings:read` / `write` 权限，读取或全量替换账号默认 CDN 过期秒数与 `initial_acl`<br>• `storage/files/acl`：必填 Query 参数 **`?url=<file_url>`**，查询或替换单个 fal CDN v3 文件的 ACL 规则对象<br>• `storage/files/sign`：必填 Query 参数 **`?url=<file_url>`**，Body 传 **`{"expiration_seconds": 1..604800}`**（最长 7 天），签发绕过 ACL 的临时分享 URL |
| **主动擦除历史请求输入/输出载荷** | `DELETE https://api.fal.ai/v1/models/requests/{request_id}/payloads` | 需具备 **`FULL`（或旧 `ADMIN`）权限** 的 `$FAL_KEY`（可选传 `Idempotency-Key` 头）；**仅限已进入 `COMPLETED` 终态的请求**（未完成时调用返回 `400`），立即删除持久化 I/O JSON 载荷及**关联的 CDN 输出文件**（独立上传的输入参考图需另调 `POST https://rest.fal.ai/storage/files/delete` 删除）。 |
| **获取平台元数据（Webhook IP 白名单）** | `GET https://api.fal.ai/v1/meta` | 返回官方基础设施元数据（含 `webhook_ip_ranges` CIDR 列表，供防火墙放行回调流量）。 |

---

## 10.2 fal.ai 主流生图模型目录与逐模型端点/全量参数

### 端点速查总览（按厂商命名空间快速定位）

| 小节 | 厂商 / 模型家族 | 命名空间（Owner） | 主力文生图端点示例 | 主力编辑 / 专项工具端点示例 |
| :--- | :--- | :--- | :--- | :--- |
| [10.2.1](#1021-flux-系列black-forest-labs) | **BFL FLUX（1 / 1.1 / Kontext / 2 / 3 / 3.1）** | `fal-ai/`（1–2 代）、`blackforestlabs/`（3/3.1） | `blackforestlabs/flux-3.1/text-to-image`、`fal-ai/flux-2-pro`、`fal-ai/flux-2/klein/9b` | `blackforestlabs/flux-3.1/edit-image`、`fal-ai/flux-2-pro/edit`、`fal-ai/flux-2-pro/outpaint` |
| [10.2.2](#1022-google-系列imagen-4--nano-banana) | **Google Nano Banana（1–3 & Lite）** *(含 Gemini 别名 / Virtual Try-On / Imagen 4 退役)* | `fal-ai/`（NB 1–2 / Gemini）、`google/`（NB 2.1 / Lite / 3 / Try-On） | `google/nano-banana-3`、`google/nano-banana-2.1`、`google/nano-banana-lite` | `google/nano-banana-3/edit`、`/svg-layering`、`/layer-decomposition`、`google/virtual-try-on` |
| [10.2.3](#1023-openai-gpt-image-系列) | **OpenAI GPT Image（2 / 2.5 / 2.6）** *(含 1.x 下架说明)* | `openai/` | `openai/gpt-image-2.6/sunburst/text-to-image`、`openai/gpt-image-2.6/flare/text-to-image` | `openai/gpt-image-2.6/sunburst/edit`、`openai/gpt-image-2.6/flare/edit` |
| [10.2.4](#1024-bytedance-seedream-系列字节跳动即梦) | **ByteDance Seedream（4–5.5 & 5.0 Pro/Flash/US）** | `fal-ai/bytedance/`（4–5 Lite）、`bytedance/`（5 Lite/Flash/Pro/US & 5.5） | `bytedance/seedream/v5.5/text-to-image`、`bytedance/seedream/v5/pro/text-to-image`、`bytedance/seedream/v5/pro/us/text-to-image` | `bytedance/seedream/v5.5/edit`、`bytedance/seedream/v5.5/layerize`、`bytedance/seedream/v5/pro/edit` |
| [10.2.5](#1025-alibaba-qwen-imagewan-27-与-z-image-系列阿里通义) | **Alibaba（Qwen Image / Wan 2.6–2.7 / Z-Image）** | `fal-ai/`（1.x / Edit-2511 / Layered / Wan 2.7 / Z-Image）、`alibaba/`（Qwen 3）、`wan/`（Wan 2.6） | `alibaba/qwen-image-3/text-to-image`、`fal-ai/wan/v2.7/pro/text-to-image`、`fal-ai/z-image/turbo` | `alibaba/qwen-image-3/edit`、`fal-ai/qwen-image-edit-2511`、`fal-ai/qwen-image-layered` |
| [10.2.6](#1026-ideogram-系列v3--v4--v45--v46--vector) | **Ideogram（V3 & V4 / V4.5 / V4.6 / Vector）** | `fal-ai/`（V3）、`ideogram/`（V4–V4.6 / Vector） | `ideogram/v4.6`、`ideogram/vector/text-to-vector`、`fal-ai/ideogram/v3` | `ideogram/v4.6/edit`、`ideogram/vector/image-to-vector`、`fal-ai/ideogram/v3/edit`（⚠️ 黑改白保） |
| [10.2.7](#1027-recraft-系列v3--v4--v41-位图矢量-svgflash-与-style) | **Recraft（V3 / V4 / V4.1 / Style / 工具链）** | `fal-ai/`（V3–V4.1 / Crisp 超分）、`recraft/`（Flash / Style / 矢量化 / 抠图） | `fal-ai/recraft/v4.1/text-to-image`、`fal-ai/recraft/v4.1/text-to-vector`、`recraft/v4.1/flash/v2/text-to-image` | `recraft/v4/style/text-to-image`、`recraft/vectorize/pro`、`recraft/remove-background` |
| [10.2.8](#1028-xai-grok--其他热门模型) | **xAI Grok / HiDream / SD 3.5 / Bria** *(含 Reve 下架说明)* | `xai/`、`bria/`、`fal-ai/` | `xai/grok-imagine-image/v2.0/text-to-image`、`bria/fibo-2/generate`、`fal-ai/hidream-o1-image` | `xai/grok-imagine-image/v2.0/edit`、`bria/fibo-2/edit`、`bria/genfill/v2`、`bria/rmbg-3` |
| [10.2.9](#1029-2026-新增主力厂商模型族microsoft-mai--krea-3--kling-v4--minimax-h3-等) | **MAI 2.7 / Krea 3 / Kling V4 / MiniMax H3 / Muse / Luma Uni-1 / 混元 V3 / 百度 ERNIE & SVG** | `microsoft/`、`krea/`、`kling/`、`minimax/`、`meta/`、`luma/`、`baidu/`、`fal-ai/` | `microsoft/mai-image-2.7/text-to-image`、`krea/v3/text-to-image`、`kling/v4/text-to-image`、`minimax/h3-image/text-to-image` | `microsoft/mai-image-2.7/edit`、`krea/v3/edit`、`kling/v4/long-image`、`baidu/unlimited-svg` |

---

### 10.2.1 FLUX 系列（Black Forest Labs）

#### A. FLUX.1 开源权重与 LoRA 系列

##### 1) `fal-ai/flux/schnell`
- **功能**：FLUX.1 [schnell] 极速文生图（1–4 步蒸馏，Apache 2.0）。
- **核心输入参数**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 图像描述提示词 |
| `image_size` | `ImageSize \| object` | 可选，默认 `"landscape_4_3"` | 6 档预设枚举或 `{ width, height }` |
| `num_inference_steps` | `integer` | 可选，默认 `4` | 推理步数（针对 1–4 步蒸馏优化，范围通常 1–12） |
| `guidance_scale` | `float` | 可选，默认 `3.5` | CFG 引导强度（Schema 暴露但蒸馏模型通常保持默认即可） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `num_images` | `integer` | 可选，默认 `1` | 单次生成张数（1–4） |
| `acceleration` | `string` | 可选，默认 `"none"` | 加速档位：`"none"`, `"regular"`, `"high"` |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 是否开启安全检查 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | `true` 时直接返回 Data URI 且不存历史 |

- **输出格式**：标准结构（`images[]`, `timings`, `seed`, `has_nsfw_concepts`, `prompt`）。

##### 2) `fal-ai/flux/dev`
- **功能**：FLUX.1 [dev] 12B 高质量开源文生图。
- **核心输入参数**：在 `flux/schnell` 基础上差异与新增字段如下：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 图像描述提示词 |
| `image_size` | `ImageSize \| object` | 可选，默认 `"landscape_4_3"` | 6 档预设枚举或 `{ width, height }` |
| `num_inference_steps` | `integer` | 可选，默认 `28` | 推理步数（常用 20–50） |
| `guidance_scale` | `float` | 可选，默认 `3.5` | CFG 提示词遵循度（推荐 1.0–20.0，FLUX 体系典型值 3.5） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `acceleration` | `string` | 可选，默认 `"none"` | 加速档位：`"none"`, `"regular"`, `"high"` |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：标准结构。

##### 3) `fal-ai/flux/dev/image-to-image`
- **功能**：基于 FLUX.1 [dev] 的图生图（风格迁移、重绘与结构变换）。
- **核心输入参数**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 变换/风格修改描述 |
| `image_url` | `string` | **必填** | 源图公网 URL 或 Base64 Data URI |
| `strength` | `float` | 可选，默认 `0.95` | 重绘/去噪强度（`0.01`–`1.0`，值越高变化越大，越低越贴近原图） |
| `num_inference_steps` | `integer` | 可选，默认 `40` | 推理步数（受 `strength` 影响实际执行步数） |
| `guidance_scale` | `float` | 可选，默认 `3.5` | CFG 提示词遵循度 |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `acceleration` | `string` | 可选，默认 `"none"` | `"none"`, `"regular"`, `"high"` |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：标准结构。

##### 4) `fal-ai/flux-lora` 与 `fal-ai/flux-lora/image-to-image`
- **功能**：支持动态挂载多个自定义 `.safetensors` LoRA 权重的 FLUX.1 [dev] 高速文生图（及图生图子端点 `fal-ai/flux-lora/image-to-image`，后者额外必填 `image_url`、支持 `strength` 默认 **`0.85`** 且保留可选 `image_size`）。
- **核心输入参数**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 提示词（需包含 LoRA 触发词） |
| `image_url` / `strength` | `string` / `float` | 仅 `flux-lora/image-to-image`（`image_url` **必填**，`strength` 默认 **`0.85`**） | 源图 URL/Data URI 与重绘强度（`0.01`–`1.0`，注意默认值 `0.85` 低于 `flux/dev/image-to-image` 的 `0.95`） |
| `loras` | `array<LoraWeight>` | 可选，默认 `[]` | LoRA 列表，每项为 `{ "path": "<.safetensors URL 或 HF/Civitai 路径>", "scale": float }`（`scale` 默认 `1.0`） |
| `image_size` | `ImageSize \| object` | 可选（文生图默认 `"landscape_4_3"`，图生图默认跟随原图） | 6 档预设枚举或 `{ width, height }` |
| `num_inference_steps` | `integer` | 可选，默认 `28` | 推理步数（`1`–`50`） |
| `guidance_scale` | `float` | 可选，默认 `3.5` | CFG 引导强度（`0.0`–`35.0`） |
| `acceleration` | `string` | 可选，默认 `"none"` | ⚠️ 仅支持 **`"none"`, `"regular"`** 两档（**不含 `"high"`**，传 `"high"` 会报 `422`） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：标准结构。

---

#### B. FLUX.1 / 1.1 Pro 闭源商业系列

##### 5) `fal-ai/flux-pro/v1.1`（及初代 `fal-ai/flux-pro`）
- **功能**：FLUX 1.1 [pro] 商业级高速高质量文生图（零步数/CFG 调参）；初代 `fal-ai/flux-pro` 仍保持在线兼容，在 `v1.1` 字段基础上额外暴露 `num_inference_steps`（`1`–`50`，默认 `28`）与 `guidance_scale`（`1.0`–`20.0`，默认 `3.5`）。
- **核心输入参数（`fal-ai/flux-pro/v1.1`）**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 图像描述提示词 |
| `image_size` | `ImageSize \| object` | 可选，默认 `"landscape_4_3"` | 6 档预设或自定义 `{ width, height }` |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `safety_tolerance` | `string` | 可选，默认 `"2"` | API 专属内容安全容忍度：`"1"`（最严）至 `"6"`（最宽）（注：`v1.1` 与 `v1.1-ultra` 不含 `enable_safety_checker` 布尔字段） |
| `enhance_prompt` | `boolean` | 可选，默认 `false` | 自动扩写优化提示词 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：`{ images[], timings, seed, has_nsfw_concepts, prompt }`。

##### 6) `fal-ai/flux-pro/v1.1-ultra`
- **功能**：FLUX 1.1 [pro] Ultra 超高分辨率文生图（最高 2K / 400 万像素），支持 `raw` 纪实摄影模式与参考图条件引导。
- **核心输入参数**（⚠️ **注意：使用 `aspect_ratio` 而非 `image_size`**）：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 图像描述提示词 |
| `aspect_ratio` | `string` | 可选，默认 `"16:9"` | `"21:9"`, `"16:9"`, `"4:3"`, `"3:2"`, `"1:1"`, `"2:3"`, `"3:4"`, `"9:16"`, `"9:21"` |
| `raw` | `boolean` | 可选，默认 `false` | `true` 时生成更自然、少后期修饰的真实纪实摄影质感 |
| `safety_tolerance` | `string` | 可选，默认 `"2"` | `"1"`（最严）至 `"6"`（最宽）（无 `enable_safety_checker` 字段） |
| `enhance_prompt` | `boolean` | 可选，默认 `false` | 自动提示词扩写 |
| `image_url` | `string` | 可选 | 参考图 URL / Data URI（用于风格/构图条件引导，常见于 `/finetuned` 或 Ultra Redux 扩展） |
| `image_prompt_strength` | `float` | 可选，默认 `0.1` | 参考图引导权重（`0.0`–`1.0`） |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：`{ images[], timings, seed, has_nsfw_concepts, prompt }`。

---

#### C. FLUX.1 Kontext 上下文指令编辑系列

##### 7) `fal-ai/flux-pro/kontext` 与 `fal-ai/flux-pro/kontext/max`
- **功能**：BFL 闭源上下文自然语言图像编辑（局部修改、角色一致性保持、场景迁移）。`kontext/max` 为旗舰版，具备更强复杂指令遵循与文字编辑精度。
- **核心输入参数**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 自然语言编辑指令（如 `"Change the red car to blue"`） |
| `image_url` | `string` | **必填** | 待编辑原图 URL 或 Data URI |
| `aspect_ratio` | `string` | 可选（默认跟随原图） | `"21:9"`, `"16:9"`, `"4:3"`, `"3:2"`, `"1:1"`, `"2:3"`, `"3:4"`, `"9:16"`, `"9:21"` |
| `guidance_scale` | `float` | 可选，默认 `3.5` | 提示词遵循度 |
| `safety_tolerance` | `string` | 可选，默认 `"2"` | `"1"`–`"6"` |
| `enhance_prompt` | `boolean` | 可选，默认 `false` | 自动扩写指令 |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

##### 8) `fal-ai/flux-pro/kontext/multi` 与 `fal-ai/flux-pro/kontext/max/multi`
- **功能**：多图上下文编辑与主体融合（实验性多参考图版本）。
- **核心参数差异**：将单图 `image_url` 替换为 **`image_urls`**（`array<string>`，**必填**，支持多张参考图，通常最多 4 张），其余参数（`prompt`, `aspect_ratio`, `guidance_scale`, `safety_tolerance`, `enhance_prompt`, `num_images`, `seed`, `output_format`, `sync_mode`）与单图 Kontext Pro/Max 完全一致。

##### 9) `fal-ai/flux-kontext/dev` 与 `fal-ai/flux-kontext-lora`
- **功能**：FLUX.1 Kontext [dev] 开源权重指令编辑端点；`flux-kontext-lora` 在此基础上支持动态加载自定义 LoRA 权重。
- **核心输入参数**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 编辑指令（使用 LoRA 时包含触发词） |
| `image_url` | `string` | **必填** | 待编辑原图 URL 或 Data URI |
| `loras` | `array<LoraWeight>` | 仅 `flux-kontext-lora` 支持，可选 | `[{ "path": "<URL>", "scale": float }]`（`scale` 通常 `-2.0`–`2.0`，默认 `1.0`） |
| `resolution_mode` | `string` | 可选，默认 `"match_input"` | 输出尺寸策略：`"match_input"`（匹配输入图尺寸并对齐 16 倍数）、`"auto"`（从预设桶自动匹配宽高比）或 11 种显式比例（`"1:1"`, `"16:9"`, `"21:9"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"3:4"`, `"4:3"`, `"9:16"`, `"9:21"`） |
| `num_inference_steps` | `integer` | 可选，默认 `28`（LoRA 常为 `30`） | 推理步数 |
| `guidance_scale` | `float` | 可选，默认 `2.5` | CFG 引导强度（Kontext Dev 推荐较低默认值 `2.5` 以防偏离原图） |
| `acceleration` | `string` | 可选，默认 `"none"` | `"none"`, `"regular"`, `"high"` |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，`dev` 默认 `"jpeg"` / `lora` 默认 `"png"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：标准结构（`images[]`, `timings`, `seed`, `has_nsfw_concepts`, `prompt`）。

---

#### D. FLUX.2 新一代系列（2025–2026 最新）

FLUX.2 全面升级排版文字渲染、多图参考编辑与写实细节，覆盖开源权重（Dev / Turbo / Flash / LoRA / Klein 9B & 4B & Realtime）与商业托管（Pro / Outpaint / Flex / Max）完整矩阵：

| 模型档位 | 文生图 Endpoint ID | 编辑 / 扩图 / 实时流 Endpoint ID | 定位与特性 |
| :--- | :--- | :--- | :--- |
| **FLUX.2 [dev]** | `fal-ai/flux-2` | `fal-ai/flux-2/edit` | 开源基础版，支持步数/CFG/加速与提示词扩写 |
| **FLUX.2 Turbo** | `fal-ai/flux-2/turbo` | `fal-ai/flux-2/turbo/edit` | 极速蒸馏版，低延迟快速迭代 |
| **FLUX.2 Flash** | `fal-ai/flux-2/flash` | `fal-ai/flux-2/flash/edit` | 轻量低成本极速版（无 `num_inference_steps`，默认 `guidance_scale: 2.5`） |
| **FLUX.2 LoRA** | `fal-ai/flux-2/lora` | `fal-ai/flux-2/lora/edit` | 基于 FLUX.2 Dev 动态挂载自定义 `loras[]`（⚠️ 文生图与 `/edit` 的 `loras` 上限均为最多 **3 个**，且 `lora/edit` 的 `image_urls` 最多 **4 张**） |
| **FLUX.2 Klein（9B / 4B & Realtime）** | `fal-ai/flux-2/klein/9b`、`fal-ai/flux-2/klein/4b`<br>*(未蒸馏基座：`fal-ai/flux-2/klein/9b/base`、`.../9b/base/lora`)* | `fal-ai/flux-2/klein/9b/edit`（含 `/edit/lora`）、`fal-ai/flux-2/klein/4b/edit`<br>`fal-ai/flux-2/klein/{9b,4b}/base/edit`（`9b` 含 `/lora`）<br>**实时流**：`fal-ai/flux-2/klein/realtime` | 9B/4B 4 步极速蒸馏家族；⚠️ **`klein/realtime` 为纯 WebSocket 端点**（`wss://fal.run/fal-ai/flux-2/klein/realtime`，Queue OpenAPI 的 `paths` 为空 `{}`，**不可走 Queue API**！必填 `image_url` 且**不支持 CDN URL、须传 Base64 Data URI**，`image_size`: `"square" \| "square_hd"` 默认 `"square"`，另含 `output_feedback_strength`、`enable_interpolation`、`schedule_mu`） |
| **FLUX.2 [pro] & Outpaint** | `fal-ai/flux-2-pro` | `fal-ai/flux-2-pro/edit`<br>**扩图**：`fal-ai/flux-2-pro/outpaint` | 零调参商业生产版（`/edit` 支持最多 9 张参考图）；`/outpaint` 按像素外扩上下左右画布（每边 `0`–`2048` px） |
| **FLUX.2 [flex]** | `fal-ai/flux-2-flex` | `fal-ai/flux-2-flex/edit` | 高可控商业专业版，开放步数/CFG 调优（默认 `3.5`）、强排版与 UI 布局，支持最多 10 张参考图（总计最高 14MP） |
| **FLUX.2 [max]** | `fal-ai/flux-2-max` | `fal-ai/flux-2-max/edit` | 顶级商业旗舰版，最高真实感、空间构图控制与编辑一致性 |

- **FLUX.2 全系列参数对照表**：

| 参数名 | 类型 | 适用子端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 除 `flux-2-pro/outpaint` 外全部 | **必填**（`klein/realtime` 有默认示例词） | 文生图描述或自然语言编辑指令（`flux-2-pro/outpaint` 无 `prompt` 字段） |
| `image_urls` | `array<string>` | 全部 `/edit*` 端点 | **`/edit*` 必填** | 参考图 URL / Data URI 列表（`flux-2/lora/edit` 最多 **4 张**，Pro 最多 **9 张**，Flex/Max 最多 **10 张**） |
| `image_url` + 外扩/实时参数 | `string` / `int` | `fal-ai/flux-2-pro/outpaint`、`fal-ai/flux-2/klein/realtime` | **`image_url` 必填** | • `/outpaint`：`expand_top` / `expand_bottom` / `expand_left` / `expand_right`（`0`–`2048`，默认 `0`）、`auto_crop`（默认 `false`）、`mode`（`"high" \| "fast"`，默认 `"high"`）<br>• `klein/realtime`：`image_url` 须传 Base64 Data URI（不支持 CDN URL），专属字段 `output_feedback_strength`（`0`–`1`，默认 `1`）、`enable_interpolation`（默认 `false`）、`schedule_mu`（`0.3`–`2.5`，默认 `2.3`） |
| `image_size` | `ImageSize \| object` | 除 `outpaint` 外全部 | 文生图默认 `"landscape_4_3"`（`klein/realtime` 默认 `"square"`）；商业 `/edit` 默认 `"auto"`；**`turbo/edit` 与 `flash/edit` 默认 `"square_hd"`**；其余开源 `/edit` 默认 `null` | ⚠️ **两处高危避坑**：<br>1. **仅商业版 `flux-2-{pro,flex,max}/edit` 接受字符串 `"auto"`**！向开源权重 `flux-2/edit`、`turbo/edit`、`flash/edit`、`lora/edit`、`klein/*/edit` 传入 `"auto"` 会直接报 **`HTTP 422`**！<br>2. `flux-2/{turbo,flash}/edit` 在 Schema 中默认值为 `"square_hd"`，若需跟随原图尺寸**必须显式传入 `image_size: null`**（`flux-2/edit`、`lora/edit`、`klein/*/edit` 省略或传 `null` 均可）。商业版文生图自定义尺寸限 `256`–`2560` px、`16` 倍数、最大 `4,194,304` px |
| `num_inference_steps` | `integer` | `flux-2`, `flux-2/lora`, `flux-2/klein/*`, `flux-2-flex` (& `/edit`) | 可选（蒸馏 `klein/{9b,4b}` 默认 `4` `4..8`；`klein/realtime` 默认 `3` `1..8`；Dev/LoRA/Klein-Base/Flex 默认 `28` 最高 `50`） | 去噪推理步数（`flux-2/turbo*`、`flux-2/flash*`、Pro 与 Max 不暴露此项） |
| `guidance_scale` | `float` | `flux-2`, `turbo`, `flash`, `lora`, `klein/*/base*`, `flux-2-flex` | 可选（Dev/Turbo/Flash/LoRA 默认 **`2.5`**；**`flux-2-flex` 默认 `3.5`** `1.5..10`；**`klein/9b/base` 默认 `5.0`**） | CFG 引导强度（蒸馏版 `klein/{9b,4b}`、`klein/realtime`、Pro 与 Max 不暴露） |
| `negative_prompt` | `string` | **仅未蒸馏基座 `flux-2/klein/*/base*`** | 可选，默认 `""` | 负向提示词（其余 FLUX.2 端点无此字段） |
| `acceleration` | `string` | `flux-2` (& `/edit`), **`flux-2/lora` (& `/edit`)**, **`flux-2/klein/9b/base`** | 可选，默认 `"regular"` | 加速档位：`"none"`, `"regular"`, `"high"` |
| `enable_prompt_expansion` | `boolean` | `flux-2`, `turbo`, `flash`, `lora`（⚠️ `flux-2-flex` 与 `klein*` 无此字段） | 可选，默认 `false` | 启用内置提示词扩写增强细节 |
| `loras` | `array<LoraWeight>` | `flux-2/lora*`, `flux-2/klein/*/lora` | 可选，默认 `[]` | `[{ "path": "<URL>", "scale": float }]`（`flux-2/lora` 与 `flux-2/lora/edit` 均最多 **3 个**） |
| `safety_tolerance` | `string` | **仅商业版 `flux-2-pro`, `flux-2-flex`, `flux-2-max` (& `/edit`)** | 可选，默认 `"2"` | ⚠️ 严格为**字符串枚举 `"1"`（最严）至 `"5"`（最宽）**（非整数；`flux-2-pro/outpaint` 无此字段） |
| `enable_safety_checker` | `boolean` | 除 `klein/realtime` 外全部 | 可选，默认 `true` | 安全过滤器开关 |
| `num_images` | `integer` | **仅开源系列**（`flux-2`, `turbo`, `flash`, `lora`, `klein/*`，不含 `realtime`） | 可选，默认 `1` | 生成张数（1–4；⚠️ **商业版 `flux-2-{pro,flex,max}` 无 `num_images` 字段**，单次固定 1 张） |
| `seed` | `integer \| null` | 除 `outpaint` 外全部 | 可选，默认 `null`（`klein/realtime` 默认 `35`） | 随机种子 |
| `output_format` | `string` | 除 `klein/realtime` 外全部 | 可选（**商业版 `flux-2-{pro,flex,max}*` 默认 `"jpeg"`**；**开源系列 `flux-2` / `turbo` / `flash` / `lora` / `klein` 全部默认 `"png"`**） | `"jpeg"`, `"png"`（`flux-2-max*` 及开源全系列 `flux-2*`、`turbo*`、`flash*`、`lora*`、`klein/*` 均另支持 **`"webp"`**；仅 `flux-2-pro*` / `outpaint` / `flux-2-flex*` 不支持 `"webp"`） |
| `sync_mode` | `boolean` | 除 `klein/realtime` 外全部 | 可选，默认 `false` | 同步返回 Data URI |

- **输出格式**：开源系列（`flux-2`, `turbo`, `flash`, `lora`, `klein/*`）返回标准结构 `{ images, timings, seed, has_nsfw_concepts, prompt }`；**商业版 `flux-2-{pro,flex,max}`（及 `/edit`）仅返回精简结构 `{ images, seed }`**（`flux-2-pro/outpaint` 仅返回 `{ images }`）。

---

#### E. FLUX 3 & FLUX 3.1 新一代旗舰系列（2026 最新，独立命名空间 `blackforestlabs/`）

> **⚠️ 命名空间与 fal 封装 Schema 核心差异警告（切勿照搬第 9 章 BFL 原生 API）**：
> 1. FLUX 3 / 3.1 全系在 fal.ai 上使用独立厂商 Owner **`blackforestlabs/`**（不再使用 `fal-ai/`）。
> 2. **fal 托管封装的 Schema 与 BFL 官方直连 API 有重大差异**：在 fal 上，`flux-3`、`flux-3/klein` 与 `flux-3.1`（含 `/fast/`）**全系均原生支持 `bounding_boxes` 数组**，且结构为 `{ label?, description, box: { x_min, y_min, x_max, y_max } }`（非 BFL 原生的 `[y_min, x_min, y_max, x_max]` 四元组）；同时 fal 上的商业版 `flux-3` 与 `flux-3.1` **均未暴露 `mask_url`、`mode`、`grounding`、`num_images` 与 `seed` 字段**（Fast 模式拆分为独立的 `/fast/` 路由；而开源蒸馏架构 `flux-3/klein/*` 则开放了 `num_images` 与 `seed`）。

| 模型档位 | 文生图 (& LoRA) Endpoint ID | 编辑 (& LoRA) Endpoint ID | 核心特性与定位 |
| :--- | :--- | :--- | :--- |
| **FLUX 3 Image** | `blackforestlabs/flux-3/text-to-image` | `blackforestlabs/flux-3/edit-image` | 旗舰文生图与多图编辑（最多 10 张 `image_urls`，支持 `768sq`–`4k` 分辨率与最多 32 框 `bounding_boxes`） |
| **FLUX 3 Image Klein** | `blackforestlabs/flux-3/klein/text-to-image`<br>`blackforestlabs/flux-3/klein/text-to-image/lora` | `blackforestlabs/flux-3/klein/edit-image`<br>`blackforestlabs/flux-3/klein/edit-image/lora` | 5.6B 极速蒸馏 flow-map 架构，使用标准 `image_size`、支持 `num_images`（1–4）、`bounding_boxes`、`seed`、`webp` 输出与最多 3 个自定义 `loras`（另提供未蒸馏基座 LoRA 路由 `blackforestlabs/flux-3/klein/base/{text-to-image,edit-image}/lora`） |
| **FLUX 3.1 Image** | `blackforestlabs/flux-3.1/text-to-image` | `blackforestlabs/flux-3.1/edit-image` | 2026 旗舰升级：原生 `1k`/`2k`/`4k` 清晰度、顶级文字排版渲染、最多 10 张参考图编辑与 32 框 `bounding_boxes` 精准布局控制 |
| **FLUX 3.1 Fast** | `blackforestlabs/flux-3.1/fast/text-to-image` | `blackforestlabs/flux-3.1/fast/edit-image` | 高吞吐、低成本快速推理独立路由（对应 BFL 原生 `mode: "fast"`，Schema 与 `flux-3.1` 主路由完全一致） |

- **FLUX 3 / 3.1 / Klein（fal.ai 实时 OpenAPI 规范）核心输入参数表**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 文生图描述或自然语言编辑指令（可通过 `<label>` 引用下方 `bounding_boxes` 中的区域标签） |
| `image_urls` | `array<string>` | 全部 `/edit-image*` 端点 | **编辑必填** | 参考/源图 URL 列表（最多 **10 张**参考图） |
| `bounding_boxes` | `array<BoundingBox>` | **`flux-3` / `flux-3/klein` / `flux-3.1` 全系支持** | 可选 | 精准空间区域布局控制（单次最多 **32 个**边界框）。⚠️ **fal 专属对象结构**：<br>• `label` (`string`, 可选, ≤64 字符, 正则 **`^[A-Za-z][A-Za-z0-9_]*$`**)：区域标签标识，可在 `prompt` 中以 **`<label>`** 引用<br>• `description` (`string`, **必填**, ≤500 字符)：该区域细粒度内容描述<br>• `box` (`object`, **必填**)：`{ "x_min": float, "y_min": float, "x_max": float, "y_max": float }`（归一化坐标 `0.0`–`1.0`） |
| `aspect_ratio` | `string` | `flux-3` / `flux-3.1`（含 `/fast/`） | 可选，默认 `"auto"` | 全量 15 项枚举严格为：**`"auto"`, `"21:9"`, `"2:1"`, `"16:9"`, `"3:2"`, `"7:5"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"5:7"`, `"2:3"`, `"9:16"`, `"1:2"`**（⚠️ **不含 `"9:21"`**，传 `"9:21"` 会直接触发 HTTP `422`；`klein` 不使用此字段，改用 `image_size`） |
| `resolution` | `string` | `flux-3` / `flux-3.1`（`klein` 不支持） | 可选，**均默认 `"1k"`** | ⚠️ 严格使用小写 `k`：<br>• `flux-3`：`"768sq"`, `"1k"`, `"1.5k"`, `"2k"`, `"4k"`<br>• **`flux-3.1`（含 `/fast/`）**：严格仅 **`"1k"`, `"2k"`, `"4k"`** 三档（不含 `"1.5k"`、`"auto"` 或 `"1MP".."16MP"`） |
| `image_size` | `ImageSize \| object \| null` | **仅 `flux-3/klein/*`** | 可选（文生图默认 `"square_hd"`；**`/edit-image*` 默认 `null`**） | 6 档标准预设枚举或自定义 `{ "width": int, "height": int }`（单边 `256`–`4096` px、`16` 倍数、最大面积 `16,777,216` px；`/edit-image*` 省略或传 `null` 即匹配输入图比例，不支持 `"auto"`） |
| `num_images` | `integer` | **仅 `flux-3/klein/*`** | 可选，默认 `1` | 批量生成张数（范围 **`1`–`4`**；`flux-3` 与 `flux-3.1` 无此字段） |
| `loras` | `array<LoraWeight>` | `flux-3/klein/*/lora`（含 `base/*/lora`） | 可选，默认 `[]` | 自定义 LoRA 权重列表 `[{ "path": "<URL>", "scale": float }]`（最多 **3 个**） |
| `num_inference_steps` / `guidance_scale` / `negative_prompt` | `int` / `float` / `string` | **仅未蒸馏基座 `flux-3/klein/base/*/lora`** | 可选（步数默认 `50` `4..50`；CFG 默认 `3.5` `0..20`；负向词默认 `""`） | 仅未蒸馏 Klein Base LoRA 路由暴露这三项扩散调优参数（蒸馏版 `flux-3/klein/*` 与商业版 `flux-3` / `3.1` 均无） |
| `enable_prompt_expansion` | `boolean` | 全部 | 可选（`flux-3`/`3.1` 默认 `false`；`klein` 默认 `true`） | 是否开启服务端自动提示词扩写增强 |
| `safety_tolerance` | `integer` | `flux-3` / `flux-3.1`（`klein` 不支持） | 可选，默认 `2` | 安全容忍度等级：**`0`（最严）至 `4`（最宽）**（⚠️ 上限严格为 **`4`**，传 `5` 或 `6` 会触发 HTTP `422`） |
| `enable_safety_checker` | `boolean` | **仅 `flux-3/klein/*`** | 可选，默认 `true` | 安全过滤器开关（替代 `safety_tolerance`） |
| `seed` | `integer \| null` | **仅 `flux-3/klein/*`** | 可选，默认 `null` | 随机种子（`flux-3` 与 `flux-3.1` 在 fal 上未暴露 `seed`） |
| `output_format` | `string` | 全部 | 可选（`flux-3`/`3.1` 默认 `"jpeg"`；`klein` 默认 `"png"`） | • `flux-3` & `flux-3.1`：`"jpeg"`, `"png"`<br>• `flux-3/klein/*`：`"jpeg"`, `"png"`, `"webp"` |
| `version` | `string` | `flux-3` / `flux-3.1` | 可选，默认 `"latest"` | 模型子版本锁定标识（通常保持 `"latest"`） |
| `sync_mode` | `boolean` | 全部 | 可选，默认 `false` | 同步返回内联 Data URI 且不落盘历史记录 |

- **输出格式**：`flux-3` / `flux-3.1` 返回 `{ images: [{ url, content_type, file_name, file_size, width, height }] }`；`flux-3/klein` 返回 `{ images, seed, has_nsfw_concepts, timings, prompt }`。

---

### 10.2.2 Google 系列（Imagen 4 & Nano Banana）

#### A. Google Imagen 4 退役与下架避坑注记

> **⚠️ 已下架 / 退役警告（HTTP 404）**：
> - 随着 Google 上游于 2026 年关停 Imagen 3 / 4 API，fal.ai 上的 `fal-ai/imagen4/preview`、`fal-ai/imagen4/preview/fast`、`fal-ai/imagen4/preview/ultra` 在 `/v1/models` 中均已标记为 **`status: "deprecated"`** 且队列 OpenAPI 已返回 `404`（无后缀的 `fal-ai/imagen4` 从未上线，直调同样返回 `404`）。
> - **迁移替代方案**：所有存量或新建 Google 写实文生图与图像编辑业务，请全面切换至下方 **`google/nano-banana-3`**、**`google/nano-banana-2.1`** 或低成本极速版 **`google/nano-banana-lite`**。

---

#### B. Google Nano Banana 系列（Gemini 原生多模态生图、编辑与视觉拆解）

Nano Banana 是 Google Gemini 原生图像生成/推理模型在 fal.ai 上的官方命名系列。2025–2026 年间由初代/`pro`/`2`（`fal-ai/` 命名空间）演进至 **`2.1`、`lite` 与第 3 代模块化旗舰套件（独立厂商命名空间 `google/`）**。此外平台同步保留了 Gemini 直命名的同源路由别名（如 `fal-ai/gemini-25-flash-image` [& `/edit`]、`fal-ai/gemini-3.1-flash-image-preview` [& `/edit`]）以及电商虚拟试穿专用端点 **`google/virtual-try-on`**（必填 `person_image_url` + `product_image_url`，可选 `num_images` 默认 `1`、`enable_safety_checker`，返回 `{ images }`）：

| 代次 / 功能模块 | 文生图 / 主端点 Endpoint ID | 编辑 / 衍生 Endpoint ID | 核心能力演进 |
| :--- | :--- | :--- | :--- |
| **初代** *(同源别名 `fal-ai/gemini-25-flash-image`)* | `fal-ai/nano-banana` | `fal-ai/nano-banana/edit` | 轻量极速原生生图与指令编辑 |
| **Pro** | `fal-ai/nano-banana-pro` | `fal-ai/nano-banana-pro/edit` | 支持 `1K`/`2K`/`4K`、`enable_web_search`、`system_prompt`、`safety_tolerance`、`limit_generations` |
| **第 2 代** *(同源别名 `fal-ai/gemini-3.1-flash-image-preview`)* | `fal-ai/nano-banana-2` | `fal-ai/nano-banana-2/edit` | 新增 `"0.5K"` 档、超宽/超长比例（`4:1`/`1:4`/`8:1`/`1:8`）、`thinking_level`、`enable_image_search`、`/edit` 多模态 `video_url`/`pdf_url`/`audio_url` |
| **Lite 极速版（2026）** | `google/nano-banana-lite` | `google/nano-banana-lite/edit` | `google/` 命名空间轻量低成本版，支持 `system_prompt`、`thinking_level`、最多 14 张参考图快速迭代 |
| **2.1 升级版（2026）** | `google/nano-banana-2.1` | `google/nano-banana-2.1/edit` | 迁移至 `google/` 独立命名空间，高速 `1K`–`4K` 生成、三档 `thinking_level`、`enable_web_search`（无 `enable_image_search`）与 14 图 + 视频/PDF 编辑 |
| **第 3 代（文生图/编辑）** | `google/nano-banana-3` | `google/nano-banana-3/edit` | 最高 **8K（~67MP）**、原生 RGBA 透明底（**`background: "transparent"`**）、无损二值 `mask_url` 局部重绘、`/edit` 支持 `video_url` / `pdf_url` 多模态上下文 |
| **第 3 代（SVG 分层）** | `google/nano-banana-3/svg-layering` | — | 直接生成结构化可编辑矢量 SVG（含 `<g>` 分组与实时 `<text>` 文字元素，可选传入 1–14 张 `image_urls` 参考） |
| **第 3 代（图层拆解）** | `google/nano-banana-3/layer-decomposition` | — | 将平面图拆解为 3–6 层完整重绘背景 + 透明前景 PNG 叠层（默认 `2K`、支持 `8K`，默认 `thinking_level: "high"`） |
| **第 3 代（超分）** | `google/nano-banana-3/upsample` | — | 批量上下文感知超分辨率增强（1–14 张图，默认 `2K`，输出 `2K`/`4K`/`8K`） |
| **第 3 代（分割/感知/视频抽帧生图）** | `google/nano-banana-3/segment` | `google/nano-banana-3/dense-perception`<br>`google/nano-banana-3/video-to-image` | `segment` 按文本/标记图语义抠图；`dense-perception` 按 `task` 输出实例分割/度量深度/表面法线；`video-to-image` 从视频语义合成高清静帧 |
| **Google 虚拟试穿** | — | `google/virtual-try-on` | 电商服装试穿合成（必填 `person_image_url` 与 `product_image_url`） |

- **全量输入参数对照表（涵盖 1 / Pro / 2 / Lite / 2.1 / 3 全系列）**：

| 参数名 | 类型 | 适用版本 / 端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 文生图 / `/edit` / `/svg-layering`（`/segment` 等可选） | **文生图 & `/edit` & `/svg-layering` 必填** | 生成描述、编辑/合成指令或矢量设计版式说明 |
| `image_urls` | `array<string>` | 全部 `/edit`、`nano-banana-3/{upsample, svg-layering, video-to-image}` | **仅 `nano-banana/edit`、`nano-banana-lite/edit` 与 `nano-banana-3/upsample` 必填**；`pro/edit`、`2/edit`、`2.1/edit`、`3/edit`、`/svg-layering` 与 `/video-to-image` 均为**可选** | 参考/源图列表（Pro / 2 / Lite / 2.1 / 3 均支持 **1–14 张**；`pro/edit`、`2/edit`、`2.1/edit`、`3/edit` 允许仅传多模态 `video_url`/`pdf_url` 或纯文本跑通，不传 `image_urls` 不会报 422） |
| `image_url` | `string` | `nano-banana-3/layer-decomposition`, `segment`, `dense-perception` | **这 3 个端点必填** | 单张待拆解/分割/稠密感知的源图 URL 或 Data URI |
| `mask_url` | `string` | `google/nano-banana-3/edit` | 可选 | 无损二值 PNG 蒙版（**白色 = 允许编辑区域，黑色 = 保持原图不动**） |
| `video_url` / `pdf_url` / `audio_url` | `string` | `nano-banana-2/edit`（含 `audio_url`）、`nano-banana-2.1/edit`、`nano-banana-3/edit`、`nano-banana-3/video-to-image` | 可选（仅 `/video-to-image` 必填 `video_url` + `prompt`） | 多模态上下文输入（⚠️ **纯文生图 `google/nano-banana-3` 无 `video_url`/`pdf_url` 字段**；`audio_url` 仅 `fal-ai/nano-banana-2/edit` 支持） |
| `task` | `string` | **`google/nano-banana-3/dense-perception`** | **`dense-perception` 必填** | 稠密视觉感知任务类型：**`"instance_segmentation"`**（实例分割）、**`"metric_depth"`**（度量深度图）、**`"surface_normals"`**（表面法线图）；可搭配可选 `target` (`string`, ≤5000 字符) 指定目标物体 |
| `aspect_ratio` | `string` | 文生图 / `/edit` / `/svg-layering` / `/layer-decomposition` / `/segment` / `/dense-perception` / `/video-to-image` | 可选（初代 & Pro 文生图默认 `"1:1"`；2 / Lite / 2.1 / 3 及全部编辑/工具端点默认 **`"auto"`**） | 常规：`"auto"`, `"21:9"`, `"16:9"`, `"3:2"`, `"4:3"`, `"5:4"`, `"1:1"`, `"4:5"`, `"3:4"`, `"2:3"`, `"9:16"`；Pro / Nano 2 / Lite / 2.1 / 3 另扩展 `"4:1"`, `"1:4"`, `"8:1"`, `"1:8"`（`nano-banana-3/upsample` 无此字段） |
| `resolution` | `string` | Pro / 2 / 2.1 / 3 全系（初代 & Lite 无此字段） | 文生图、`/edit`、`/svg-layering`、`/video-to-image` 默认 `"1K"`；**`/layer-decomposition`、`/upsample`、`/segment`、`/dense-perception` 默认 `"2K"`** | • Pro / 2.1：`"1K"`, `"2K"`, `"4K"`<br>• Nano 2：`"0.5K"`, `"1K"`, `"2K"`, `"4K"`<br>• Nano 3 文生图、`/edit`、`/svg-layering`、`/layer-decomposition`、`/segment`、`/dense-perception`、`/video-to-image`：**`"1K"`, `"2K"`, `"4K"`, `"8K"`**（最高 ~67MP）<br>• **仅 `nano-banana-3/upsample`**：严格为 **`"2K"`, `"4K"`, `"8K"`** 三档（不含 `"1K"`） |
| `background` | `string` | **`google/nano-banana-3` (& `/edit`)** | 可选，默认 `"auto"` | ⚠️ 注意字段名为 **`background`**（非 `background_transparency`）：`"auto"`, **`"transparent"`**（需搭配 `output_format: "png"` 输出原生 RGBA 透明底；传 `"webp"` 或 `"jpeg"` 会报错）, `"opaque"` |
| `num_layers` / `layers` | `integer` / `array` | `google/nano-banana-3/layer-decomposition` | 可选（`num_layers` 默认 `4`） | `num_layers` 指定拆解图层总数（范围 **`3`–`6`**，含底层补全背景 + 透明前景叠层）；或传 `layers` 数组（最多 6 项）显式引导各层语义 |
| `objects` / `marked_image_url` / `placement` | `array` / `string` | `google/nano-banana-3/segment` | 可选 | `objects` 指定待抠取对象列表（最多 10 项）；`marked_image_url` 传入涂鸦标记图引导分割；`placement` 控制抠图主体位置（`"original"` 默认保持原位，或 `"centered"` 居中裁剪） |
| `thinking_level` | `string` | `pro` / `nano-banana-2` / `lite` / **`2.1`** / `3`（不含 `/upsample`） | 可选（`2.1` & `3` 生图/编辑/`segment`/`svg-layering`/`video-to-image` 默认 `"medium"`；**`/layer-decomposition` 与 `/dense-perception` 默认 `"high"`**） | 控制出图前内部推理深度：**Nano 2 与 Nano Lite 仅两档 `"minimal"`, `"high"`**；**Nano 2.1 与 Nano 3 支持三档 `"minimal"`, `"medium"`, `"high"`**（Pro 为 `string \| null`） |
| `temperature` / `top_p` / `max_output_tokens` / `include_thoughts` / `history` / `context` / `return_history` | 混合 | **仅 `fal-ai/nano-banana-pro*`、`fal-ai/nano-banana-2*` 与 `fal-ai/gemini-3.1-flash-image-preview`** | 可选（`return_history` 默认 `false`） | Gemini 原生多轮会话与采样参数（`temperature` `0..2`、`top_p` `0..1`、`max_output_tokens` `1..32768`）；开启 `return_history: true` 后响应附带 `conversations` 与 `grounding_metadata`。⚠️ **上游 Schema 避坑**：`nano-banana-pro*` 输出 `conversations[].messages` 为含 `video`/`audio` 分片的 `GeminiVideoMessage`，但输入 `history` Schema 仅声明了 4 类分片（`text`/`image`/`document`/`signature`）的 `GeminiMessage`，回放历史前需过滤不支持的分片类型；`google/nano-banana-{2.1,lite,3}*` 已移除这组多轮对话字段 |
| `enable_web_search` / `enable_image_search` | `boolean` | `enable_web_search`：`pro`, `2`, `2.1`, `3` (& `/edit`, `/video-to-image`)<br>`enable_image_search`：**仅 `2` 与 `3` (& `/edit`)** | 可选，默认 `false` | 开启 Google 实时网页搜索 / Google 图片搜索视觉参考 Grounding（⚠️ **`google/nano-banana-2.1*` 无 `enable_image_search` 字段**） |
| `system_prompt` | `string` | **Pro / 2 / Lite / 2.1 / 3**（文生图、`/edit`、`/svg-layering`、`/video-to-image`） | 可选，默认 `""` | 全局系统级角色或视觉风格规范指令（最长 50,000 字符） |
| `safety_tolerance` | `string` | 全系列 Nano Banana 端点（`google/virtual-try-on` 改用 `enable_safety_checker`） | 可选，默认 `"4"` | 安全审核宽松度：`"1"`（最严）至 `"6"`（最宽） |
| `limit_generations` | `boolean` | **初代 / Pro / 2 / Lite / 2.1 / 3 文生图、`/edit` 与 `/video-to-image`** | 可选，默认 **`true`** | 强制单轮提示词最多生成 1 张图，忽略提示词中隐含的多图请求 |
| `num_images` | `integer` | 文生图 / `/edit` / `/video-to-image` / `virtual-try-on` | 可选，默认 `1` | 批量生成张数（1–4） |
| `seed` | `integer \| null` | **Nano Banana 全系支持**（仅 `/upsample` 与 `google/virtual-try-on` 不含） | 可选，默认 `null` | 随机种子（fal OpenAPI 实时 Schema 中 `nano-banana-2.1` 与 `nano-banana-3` 全系均显式开放 `seed`） |
| `output_format` | `string` | 文生图 / `/edit` / `/upsample` / `/video-to-image` | 可选，默认 `"png"` | **`"jpeg"`, `"png"`, `"webp"`**（⚠️ **上游描述勘误**：`/layer-decomposition`、`/segment`、`/dense-perception` 与 `/svg-layering` 四个专用端点的 `resolution.description` 虽误粘贴了对比 `png` 与 `jpeg` 体积的通用文案，但**实际 Schema 中均无 `output_format` 字段**，输出格式固定为 PNG 或 SVG+PNG，切勿传 `output_format`！） |
| `sync_mode` | `boolean` | Nano Banana 全系（⚠️ **`google/virtual-try-on` 无此字段**） | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式（⚠️ 不同专项子端点顶层键名不同，解析时切勿硬编码 `images[]`）**：
  - 常规生图 / `/edit` / `/segment` / `/upsample`：`{ images: [{ url, width, height, content_type, file_name, file_size }], description: string, usage?: { input_tokens, output_text_tokens, output_image_tokens, cost } }`。
  - `/svg-layering`：**`{ svg: File, preview_image: ImageFile, description: string, usage: NanoBananaUsage }`**（矢量文件位于顶层 `svg.url`，`content_type: "image/svg+xml"`，同时附带光栅预览图 `preview_image.url`）。
  - `/layer-decomposition`：**`{ layers: ImageFile[], description: string, usage: NanoBananaUsage }`**（拆解出的多层全画布 RGBA PNG 位于顶层 **`layers[]`** 数组）。
  - `/dense-perception`：**`{ image: ImageFile, task: string, description: string, usage: NanoBananaUsage }`**（感知结果图位于顶层单数对象 **`image.url`**）。

---

### 10.2.3 OpenAI GPT Image 系列

#### 现役双档位架构与历史 1.x 下架避坑注记

> **⚠️ 2026 命名空间与双档位架构**：现役 OpenAI GPT Image 全系位于独立厂商命名空间 **`openai/`**，全部走 fal 平台托管统一结算（Schema 中无 `openai_api_key` 字段）；GPT Image 2.5 / 2.6 拆分为两大档位：
> - **Flare**：极速迭代档（低质量下约 6 秒出图，适合交互式海报、布局与快速探索）。
> - **Sunburst**：精绘旗舰档（最高细节精度、复杂场景与多轮编辑强一致性）。

> **⚠️ 已下架 / 退役避坑注记（HTTP 404）**：
> - OpenAI 上游已于 `2026-10-23` 关停 `gpt-image-1`，并于 `2026-12-01` 关停 `gpt-image-1-mini` 与 `gpt-image-1.5`。fal.ai 已同步**彻底下架**所有 `fal-ai/gpt-image-1*`（含 `/byok`）、`fal-ai/gpt-image-1-mini*`、`fal-ai/gpt-image-1.5*` 端点（以及从未存在的 `fal-ai/gpt-image-2` 路径），请求均直接返回 `HTTP 404`。
> - `openai/gpt-image-2` 计划于 **`2027-02-10`** 停服，所有新老业务请直接使用 **`openai/gpt-image-2.6/{flare,sunburst}/*`**（或 `2.5`）。

| 模型版本 | 文生图 Endpoint ID | 编辑 / 局部重绘 Endpoint ID | 定位与核心演进 |
| :--- | :--- | :--- | :--- |
| **GPT Image 2** *(2027-02-10 停服)* | `openai/gpt-image-2` | `openai/gpt-image-2/edit` | 支持最高 16 张参考图与自定义尺寸对象 |
| **GPT Image 2.5 Flare** | `openai/gpt-image-2.5/flare/text-to-image` | `openai/gpt-image-2.5/flare/edit` | 2.5 代极速迭代版 |
| **GPT Image 2.5 Sunburst** | `openai/gpt-image-2.5/sunburst/text-to-image` | `openai/gpt-image-2.5/sunburst/edit` | 2.5 代高精度旗舰版 |
| **GPT Image 2.6 Flare（最新）** | `openai/gpt-image-2.6/flare/text-to-image` | `openai/gpt-image-2.6/flare/edit` | 2026 最新极速版，支持 `reasoning_effort`、手绘 `markup_image_url` 编辑、原生 `svg`（文生图）与 `gif`（文生图 & 编辑） |
| **GPT Image 2.6 Sunburst（最新）** | `openai/gpt-image-2.6/sunburst/text-to-image` | `openai/gpt-image-2.6/sunburst/edit` | 2026 最新顶级精绘版，支持 32K 字符提示词、`xhigh`/`max` 质量、最高 3840px 边长 |

#### 核心输入参数表（`openai/gpt-image-2` / `2.5` / `2.6` 实时 Schema）

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 文生图描述或编辑/动图动作指令（GPT Image 2 / 2.5 / 2.6 全系最长支持 **32,000 字符**） |
| `image_urls` | `array<string>` | 全部 `/edit` 端点 | **编辑必填** | 源图/参考图列表（支持最多 **16 张**参考图；2.6 `/edit` 搭配 `output_format: "gif"` 可直接将静态参考图驱动为循环动图） |
| `mask_url` | `string` | 全部 `/edit` 端点 | 可选 | 传统像素二值蒙版图 URL / Data URI（**白色/透明区 = 待重绘，黑色区 = 锁定原图**；在 2.6 `/edit` 中**与 `markup_image_url` 严格互斥**） |
| `markup_image_url` *(OpenAI 原生对应 `markup`)* | `string` | **仅 GPT Image 2.6 `/edit`**（Flare & Sunburst） | 可选 | **手绘标注引导编辑**：传入含圈选、箭头或文字批注的视觉标注图精准指导修改（⚠️ **与 `mask_url` 互斥，不可同传**） |
| `image_size` | `string \| object` | 全部 | 可选（**全部文生图默认 `"landscape_4_3"`**，**全部 `/edit` 默认 `"auto"`**） | 支持标准 6 档预设（`square_hd`, `square`, `portrait_4_3`, `portrait_16_9`, `landscape_4_3`, `landscape_16_9`）、`"auto"` 或自定义 `{ "width": int, "height": int }`（宽高须为 **`16` 的倍数**，总像素面积严格在 **`655,360`–`8,294,400` px** 之间，单边最高 `3840px`；⚠️ 输出 `gif` 时**所有帧共享该总像素上限预算**） |
| `quality` | `string` | 全部 | 可选，**全系默认 `"high"`** | • 2：`"auto"`, `"low"`, `"medium"`, `"high"`<br>• **2.5 / 2.6 扩展**：**`"auto"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`** |
| `reasoning_effort` | `string` | **仅 GPT Image 2.6**（Flare & Sunburst；2 / 2.5 不含此字段） | 可选，默认 **`"high"`** | **独立于 `quality` 的渲染前规划强度**（⚠️ 注意 fal 字段名为 **`reasoning_effort`**，Replicate 封装才叫 `complexity`）：`"low"`, `"medium"`, `"high"`；控制复杂布局追踪、多对象空间关系与高密度排版推理 |
| `background` | `string` | 全部 | 可选，默认 `"auto"` | 背景透明度控制：`"auto"`, **`"transparent"`**（原生透明底，须配合 `output_format: "png"` 或 `"webp"`，不可配 `"jpeg"`）, `"opaque"` |
| `num_images` | `integer` | 全部 | 可选，默认 `1` | 单次生成张数：**`1`–`10`**（当 `output_format: "svg"` 时仅支持单张 `1`） |
| `output_format` | `string` | 全部 | 可选，默认 `"png"` | • 2 / 2.5：`"png"`, `"jpeg"`, `"webp"`<br>• **2.6 文生图**：`"png"`, `"jpeg"`, `"webp"`, **`"svg"`**, **`"gif"`**<br>• **2.6 `/edit`**：`"png"`, `"jpeg"`, `"webp"`, **`"gif"`**（⚠️ `2.6/*/edit` 上游 OpenAPI 的 `num_images`/`quality` 描述虽残留 `"for SVG output"` 文案，但实际 `output_format.enum` **不含 `"svg"`**，仅文生图支持 `"svg"`，`/edit` 原生支持 `"gif"`） |
| `output_compression` | `integer` | 全部 | 可选（`0`–`100`） | 输出有损压缩比例（对 `"jpeg"` / `"webp"` 生效） |
| `frame_count` | `integer` | **GPT Image 2.6 文生图 & `/edit`**（`output_format: "gif"`） | 可选，默认 **`9`** | GIF 循环动图总帧数，严格范围 **`2`–`16`** |
| `frame_duration_ms` | `integer` | **GPT Image 2.6 文生图 & `/edit`**（`output_format: "gif"`） | 可选，默认 **`200`** | GIF 每帧停留时长（毫秒），范围 **`20`–`2000`** |
| `svg_model` | `string` | **仅 GPT Image 2.6 文生图**（`output_format: "svg"`） | 可选，默认 **`"gpt-6-astra"`** | 目标矢量化模型枚举：**`"gpt-6-astra"`**（默认）、`"gpt-5.5"`、`"gpt-5.4"`、`"gpt-5.6-terra"`、`"gpt-6-luna"`、`"gpt-6-sol"`（仅单张文生图生效） |
| `enable_safety_checker` | `boolean` | 全部 | 可选，默认 `true` | fal 平台安全检查开关 |
| `sync_mode` | `boolean` | 全部 | 可选，默认 `false` | 同步返回 Data URI 且不存历史 |

- **输出格式**：`{ images: [{ url, width, height, content_type, file_name, file_size }] }`（输出 `svg` 时 `content_type` 为 `image/svg+xml`，输出 `gif` 时为 `image/gif`）。

---

### 10.2.4 ByteDance Seedream 系列（字节跳动即梦）

#### Endpoint 目录

> **⚠️ 命名空间与退役提示**：
> - Seedream v4–v5 Lite 传统路由位于 `fal-ai/bytedance/seedream/...`，而 2026 年上线的 **Seedream 5.0 Lite 新路由、5.0 Flash、5.0 Pro（含美国区 `/us/` 合规路由）与 Seedream 5.5 全套端点**均位于独立厂商命名空间 **`bytedance/seedream/...`**（无 `fal-ai/` 前缀）。
> - **退役注记**：初代 `fal-ai/bytedance/seedream/v3/text-to-image` 在 `/v1/models` 中已标记为 **`status: "deprecated"`**，新老业务请统一使用 `v5` / `v5.5` 系列。

| 版本 | 文生图 Endpoint ID | 多图编辑 / 图层拆解 Endpoint ID | 核心升级 |
| :--- | :--- | :--- | :--- |
| **Seedream 4.0** | `fal-ai/bytedance/seedream/v4/text-to-image` | `fal-ai/bytedance/seedream/v4/edit` | 统一架构，原生支持最高 4K、多图参考编辑与组图生成 |
| **Seedream 4.5** | `fal-ai/bytedance/seedream/v4.5/text-to-image` | `fal-ai/bytedance/seedream/v4.5/edit` | 强化多图一致性、小字排版与商业海报质量 |
| **Seedream 5.0 Lite** | `bytedance/seedream/v5/lite/text-to-image`<br>*(兼容旧路由 `fal-ai/bytedance/seedream/v5/lite/text-to-image`)* | `bytedance/seedream/v5/lite/edit`<br>*(兼容旧路由 `fal-ai/bytedance/seedream/v5/lite/edit`)* | 增强深度语义推理、2K/3K/4K 轻量高画质生成、连贯组图 `sequential_image_generation` 与 `return_byteplus_urls` |
| **Seedream 5.0 Flash（2026）** | `bytedance/seedream/v5/flash/text-to-image` | `bytedance/seedream/v5/flash/edit`<br>`bytedance/seedream/v5/flash/layerize` | 低延迟高性价比快速版；`/edit` 支持透明背景 `background: "transparent"`，同步提供极速 `/layerize` |
| **Seedream 5.0 Pro & US（2026）** | `bytedance/seedream/v5/pro/text-to-image`<br>**美国区**：`bytedance/seedream/v5/pro/us/text-to-image` | `bytedance/seedream/v5/pro/edit`<br>**美国区**：`bytedance/seedream/v5/pro/us/edit`<br>`bytedance/seedream/v5/pro/layerize` | 旗舰深度思考架构：复杂场景、高密度信息图、多语言排版、10 图精准编辑（`/edit` 支持透明背景 `background`）、`enhance_prompt_mode` 与 `/layerize`；`/us/*` 提供美区数据驻留合规路由 |
| **Seedream 5.5（2026 最新）** | `bytedance/seedream/v5.5/text-to-image` | `bytedance/seedream/v5.5/edit`<br>`bytedance/seedream/v5.5/layerize` | 文生图与 `/edit` 均原生支持透明底 `background: "transparent"`；多轮编辑零色彩漂移（最多 10 图）；`v5.5/layerize` 独占高达 100 层 `max_images` 自动拆解与 `enable_text_recognition` OCR 富文本识别 |

> **Queue Subpath 提醒**：调用 `fal-ai/bytedance/seedream/v5/lite/text-to-image` 查询状态时 `base_endpoint_id` 为 `fal-ai/bytedance`；调用 `bytedance/seedream/v5.5/layerize` 或 `bytedance/seedream/v5/pro/us/edit` 时 `base_endpoint_id` 为 `bytedance/seedream`（强烈建议直接复用提交响应返回的 `status_url`/`response_url`）。

#### A. 文生图与编辑核心输入参数表（v4 / v4.5 / v5 Lite / v5 Flash / v5 Pro & US / v5.5）

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 中/英/多语言提示词或编辑指令 |
| `image_urls` | `array<string>` | 全部 `/edit` 端点 | **`/edit` 必填** | 参考图 URL / Data URI 列表（支持最多 **10 张**参考图） |
| `image_size` | `string \| object` | 全部 | 可选（**`v4` 与 `v4.5` 默认 `{"width": 2048, "height": 2048}`**；**`v5*` 与 `v5.5*` 默认 `"auto_2K"`**） | ⚠️ **代次预设分化与上游 `ImageSize` `512×512` / `"square"` 下限陷阱**：<br>• `v4`：6 档标准预设 + **`"auto"`**, `"auto_2K"`, **`"auto_4K"`**；`v4.5`：6 档标准预设 + `"auto_2K"`, **`"auto_4K"`**（**无 `"auto"`**）；`v5 Lite`：6 档标准预设 + `"auto_2K"`, `"auto_3K"`, `"auto_4K"`<br>• **`v5 Flash` / `v5 Pro`（含 `/us/*`）/ `v5.5`**：6 档标准预设 + **`"auto_1K"`**, **`"auto_1.5K"`**, **`"auto_2K"`**（**不含 `"auto_4K"`**）<br>• **最低像素硬下限警告**：`v4.5` 要求宽高 `1920`–`4096` 或总像素 **`3,686,400`（`2560×1440`）–`16,777,216`（`4096×4096`）**；`v5/pro*`、`v5/flash*` 要求总像素 **`921,600`–`4,624,220`**（宽高比 `1/16`–`16`）；`v5.5*` 要求总像素 **`921,600`–`8,294,400`**。上游 OpenAPI 虽未剔除 `"square"`（`512×512 = 262,144` px，`v4.5` 连 `"square_hd"` `1024×1024` 也低于下限）且 `ImageSize` 子模板默认宽高仍残留 `512×512`，**切勿传 `"square"` 或依赖 `ImageSize` 子字段 `512` 默认值**，自定义尺寸须显式传满足 `min_area` 的宽高！ |
| `background` | `string` | `v5.5`（文生图 & `/edit`）、**`v5/pro/edit`（含 `/us/edit`）**、`v5/flash/edit` | 可选（`v5.5` 默认 `"auto"`；`v5/pro/edit` 与 `v5/flash/edit` 默认 `"opaque"`） | 透明背景模式：`v5.5` 支持 `"auto"`, **`"transparent"`**, `"opaque"`；`v5/pro/edit` 与 `v5/flash/edit` 支持 `"opaque"`, **`"transparent"`**（设 `"transparent"` 时须搭配 `output_format: "png"`） |
| `output_format` | `string` | `v5` / `v5.5` 系列 | 可选（`v5.5` 默认 `"png"`；`v5/lite`、`v5/flash`、`v5/pro*` 默认 `"jpeg"`） | `"png"`, `"jpeg"`（使用 `background: "transparent"` 时必须设为 `"png"`；`v4`/`v4.5` 无此字段） |
| `num_images` | `integer` | 全部 | 可选，默认 `1` | 独立运行生成的次数（范围 `1`–`6`） |
| `max_images` / `sequential_image_generation` / `return_byteplus_urls` | `integer` / `string` / `boolean` | **仅支持连贯组图的 `v4` / `v4.5` / `v5 Lite`** | `max_images` 默认 `1` | `max_images` 控制单次运行生成的**连贯多图/组图**上限（**`v4`/`v4.5` 范围 `1`–`6`**；**`v5 Lite` 范围 `1`–`15`**，且输入参考图数 + 输出总张数 ≤ 15）；`v5/lite/*` 另暴露组图开关 `sequential_image_generation`（`"auto" \| "disabled"`）；**仅 `v5/lite/text-to-image` 暴露 `return_byteplus_urls`**（默认 `false`，直接返回 BytePlus 原始链接，`v5/lite/edit` 无此字段）。⚠️ **`v5 Flash`、`v5 Pro` 与 `v5.5` 常规生成端点不支持这些组图字段** |
| `enhance_prompt_mode` | `string` | **`v4` 与 `v5/pro*`（含 `/us/*` 与 `v5/pro/layerize`）** | 可选，默认 `"standard"` | 内置提示词优化模式：`"standard"` 或 `"fast"`（⚠️ **`v4.5`、`v5/lite`、`v5/flash` 与 `v5.5` 均不含此字段**） |
| `watermark` | `boolean` | `v5*` & `v5.5*` | 可选，默认 `false` | 是否在输出图像右下角添加 AI 生成水印 |
| `seed` | `integer \| null` | **仅 `v4*` 与 `v4.5*`** | 可选，默认 `null` | 随机种子（`v5 Lite` / `v5 Flash` / `v5 Pro` / `v5.5` 实时入参 Schema 均不含 `seed`，请勿盲目透传；输出中仅 `v4*`、`v4.5/text-to-image` 与 `v5/lite*` 返回 `seed`） |
| `enable_safety_checker` | `boolean` | 全部 | 可选，默认 `true` | 安全检查开关 |
| `sync_mode` | `boolean` | 全部 | 可选，默认 `false` | 同步 Data URI 模式 |

#### B. `/layerize` 图层拆解专用端点（`v5.5/layerize` / `v5/pro/layerize` / `v5/flash/layerize`）专属参数表

将平面海报、设计稿或照片自动拆解为 1 张补全背景底图 + 一组保持位置/堆叠顺序与精准 Alpha 边缘的独立透明 PNG 图层，`v5.5/layerize` 额外支持上限调控与 OCR 富文本识别。

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `image_url` | `string` | 全部 `/layerize` | **必填** | 待拆解源图公网 URL 或 Data URI（像素尺寸需满足 `512×512` 至 `6000×6000` 约束） |
| `prompt` | `string` | 全部 `/layerize` | 可选 | 文本指令，用于指定希望重点提取或分离的特定元素/图层 |
| `image_size` | `string` | 全部 `/layerize` | 可选，默认 **`"auto"`** | ⚠️ **注意字段名为 `image_size`（无 `resolution` 字段）**，枚举严格为：**`"auto"`**, **`"auto_1K"`**, **`"auto_1.5K"`**, **`"auto_2K"`** |
| `max_images` | `integer` | **仅 `bytedance/seedream/v5.5/layerize`** | 可选，默认 **`30`** | 允许输出的最大图层总数（含底层背景画布，范围 **`2`–`100`**；⚠️ **`v5/pro/layerize` 与 `v5/flash/layerize` 不支持此字段**） |
| `enable_text_recognition` | `boolean` | **仅 `bytedance/seedream/v5.5/layerize`** | 可选，默认 `false` | 设为 `true` 时开启 OCR 文本识别，同步提取文字层并在输出中返回结构化富文本数据（⚠️ **`v5/pro/layerize` 与 `v5/flash/layerize` 不支持此字段**） |
| `enhance_prompt_mode` | `string` | **仅 `bytedance/seedream/v5/pro/layerize`** | 可选，默认 `"standard"` | `"standard"` 或 `"fast"` |
| `output_format` | `string` | 全部 `/layerize` | 可选，默认 `"png"` | **底层背景画布**格式：`"png"` 或 `"jpeg"`（所有拆解出的前景叠加层均固定输出带 Alpha 通道的 PNG） |
| `watermark` | `boolean` | 全部 `/layerize` | 可选，默认 `false` | 是否添加水印 |
| `enable_safety_checker` / `sync_mode` | `boolean` | 全部 `/layerize` | 可选（`true` / `false`） | 安全检查开关与同步 Data URI 模式 |

- **输出格式**：
  - 常规文生图/编辑：`{ images: [{ url, width, height, content_type, file_name, file_size }], seed? }`。
  - `/layerize`：**`{ images: Image[], layers: Layer[] }`**（同时返回扁平图像列表与带元数据/OCR `text_recognition` 的结构化 `layers` 数组）。

---

### 10.2.5 Alibaba Qwen Image、Wan 2.7 与 Z-Image 系列（阿里通义）

#### A. Qwen Image 系列（1.x / Edit-2511 / Layered / 3，含 5 个已弃用路由注记）

> **⚠️ 命名空间与 5 个已弃用（`deprecated`）路由迁移警告**：
> - **现役主力路由**：2026 新一代 **Qwen Image 3** 位于独立厂商命名空间 **`alibaba/`**（仅 **`alibaba/qwen-image-3/text-to-image`** 与 **`alibaba/qwen-image-3/edit`** 两个端点；不存在 `fal-ai/qwen-image-3/*` 或 `alibaba/qwen-image-2.1`）。`fal-ai/` 命名空间下的现役编辑路由包括 **`fal-ai/qwen-image-edit-2511`**（及 **`fal-ai/qwen-image-edit-2511/lora`**）、子路由 **`fal-ai/qwen-image-edit/image-to-image`**、**`fal-ai/qwen-image-edit/inpaint`**、多图版 **`fal-ai/qwen-image-edit-plus`** 以及分层端点 **`fal-ai/qwen-image-layered`**。
> - **已弃用路由（`status: "deprecated"`）**：**`fal-ai/qwen-image-2/text-to-image`**、**`fal-ai/qwen-image-2/edit`**、**`fal-ai/qwen-image-2/pro/text-to-image`**、**`fal-ai/qwen-image-2/pro/edit`** 四条 Qwen 2.0 路由以及根编辑路由 **`fal-ai/qwen-image-edit`** 在 `/v1/models` 中均已标记为 **`deprecated`**，新接入与存量调用请立即迁移至 `alibaba/qwen-image-3/*`、`fal-ai/qwen-image-edit-2511` 或 `fal-ai/qwen-image-edit/{image-to-image,inpaint}`。

| 模型版本 | Endpoint ID | 状态与功能定位 |
| :--- | :--- | :--- |
| **Qwen Image 3（2026 旗舰主力）** | `alibaba/qwen-image-3/text-to-image`<br>`alibaba/qwen-image-3/edit` | **现役 `active`**：新一代旗舰生图与多参考编辑，`prompt` 最长 **5,000 字符**（`negative_prompt` ≤ **500 字符**），精细文字渲染，支持 **1–3 张** `image_urls` 高保真编辑与 **1–6 张** `num_images` 批量出图 |
| **Qwen Image Edit 2511 & 子路由** | `fal-ai/qwen-image-edit-2511`、`fal-ai/qwen-image-edit-2511/lora`<br>`fal-ai/qwen-image-edit/image-to-image`、`fal-ai/qwen-image-edit/inpaint`<br>`fal-ai/qwen-image-edit-plus` | **现役 `active`**：`edit-2511`（及 `/lora`）与 `edit-plus` 接受多图 `image_urls` 指令编辑；`edit/image-to-image` 接受单图 `image_url` + `strength`；`edit/inpaint` 接受 `image_url` + `mask_url` 局部重绘 |
| **Qwen Image Layered（2026）** | `fal-ai/qwen-image-layered` | **现役 `active`**：将单张输入图像（`image_url`）拆解为 **1–10 层**（`num_layers` 默认 `4`）前景、背景与阴影独立透明 RGBA 图层（输出 `png`/`webp`） |
| **Qwen Image 1.x** | `fal-ai/qwen-image`、`fal-ai/qwen-image-2512` | **现役 `active`**：强中/英文排版渲染的开源 DiT 文生图（`2512` 为人像与质感增强版） |
| ~~Qwen Image 2.0 / 根 Edit~~ *(已弃用)* | ~~`fal-ai/qwen-image-2/{text-to-image,edit,pro/text-to-image,pro/edit}`~~<br>~~`fal-ai/qwen-image-edit`~~ | **⚠️ 已弃用 `deprecated`**：请迁移至上方 `alibaba/qwen-image-3/*` 或 `fal-ai/qwen-image-edit-2511` / `fal-ai/qwen-image-edit/{image-to-image,inpaint}` |

- **核心输入参数表**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 文生图 / 编辑全部必填（`qwen-image-layered` 可选） | 必填（`layered` 可选） | 中/英文生成描述或编辑指令（**Qwen 3 上限 `5,000` 字符**） |
| `image_urls` | `array<string>` | `alibaba/qwen-image-3/edit`、`fal-ai/qwen-image-edit-2511*`、`fal-ai/qwen-image-edit-plus` | **多图编辑必填** | 参考/待编辑源图列表（Qwen 3 `/edit` 支持 **1–3 张**） |
| `image_url` / `mask_url` | `string` | `fal-ai/qwen-image-layered`、`fal-ai/qwen-image-edit/{image-to-image,inpaint}` | `image_url` **必填**；`inpaint` 另必填 `mask_url` | 单张源图与局部重绘蒙版（`image-to-image` 与 `inpaint` 另支持 `strength` 默认 `0.93`–`0.94`） |
| `num_layers` | `integer` | `fal-ai/qwen-image-layered` | 可选，默认 `4` | 图层拆解输出层数（范围 **`1`–`10`**） |
| `loras` / `use_turbo` | `array` / `boolean` | `loras`: **`fal-ai/qwen-image`** 与 **`fal-ai/qwen-image-edit-2511/lora`**<br>`use_turbo`: **仅 `fal-ai/qwen-image`** | 可选（`[]` / `false`） | 自定义 LoRA 权重列表与初代 `qwen-image` Turbo 开关 |
| `enable_prompt_expansion` | `boolean` | `alibaba/qwen-image-3/*` | 可选，默认 `true` | 开启自动提示词重写/扩写优化（Qwen 3 输出 `{ images, seed }`） |
| `negative_prompt` | `string` | `qwen-image*`, `qwen-image-edit*`, `qwen-image-layered`, `alibaba/qwen-image-3/*` | 可选，默认 `""` | 负向提示词（**Qwen 3 上限 `500` 字符**） |
| `image_size` | `ImageSize \| object` | 文生图 / 编辑端点 | 可选（Qwen 3 文生图默认 `"square_hd"`，`/edit` 默认 `null`） | 6 档标准预设或自定义 `{ width, height }`（Qwen 3 支持原生 2K 档位） |
| `num_inference_steps` | `integer` | `qwen-image*`, `qwen-image-edit*`, `qwen-image-layered` | 可选（`2512`/`edit-2511*`/`layered` 默认 `28`；`qwen-image`/`edit/*` 默认 `30`；`edit-plus` 默认 `50`） | 去噪推理步数（托管版 `alibaba/qwen-image-3/*` 不暴露） |
| `guidance_scale` | `float` | `qwen-image*`, `qwen-image-edit*`, `qwen-image-layered` | 可选（**`qwen-image` 默认 `2.5`**；`2512`/`edit*`/`edit-plus` 默认 `4.0`；`edit-2511*` 默认 `4.5`；**`layered` 默认 `5.0`**） | CFG 引导强度（Qwen 3 不暴露） |
| `acceleration` | `string` | `qwen-image*`, `qwen-image-edit*`, `qwen-image-layered` | 可选（**`qwen-image` 默认 `"none"`**，其余默认 `"regular"`） | `"none"`、`"regular"`、`"high"`（⚠️ **`fal-ai/qwen-image-edit-plus` 仅支持 `"none"` 与 `"regular"`**，不含 `"high"`） |
| `num_images` | `integer` | 文生图 / 编辑端点 | 可选，默认 `1` | 批量生成张数：**Qwen 3 支持 `1`–`6` 张**；`fal-ai/qwen-*` 开源端点为 `1`–`4` 张（`layered` 无此字段） |
| `seed` | `integer \| null` | 全部 | 可选，默认 `null` | 随机种子 |
| `enable_safety_checker` | `boolean` | 全部 | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 全部 | 可选，默认 `"png"` | • `alibaba/qwen-image-3/*`、`fal-ai/qwen-image-2512`、`fal-ai/qwen-image-edit-2511*`：`["jpeg", "png", "webp"]`<br>• `fal-ai/qwen-image-layered`：`["png", "webp"]`<br>• **`fal-ai/qwen-image`、`qwen-image-edit`、`qwen-image-edit-plus`、`qwen-image-edit/{image-to-image,inpaint}`**：仅 **`["jpeg", "png"]`**（**不支持 `"webp"`**） |
| `sync_mode` | `boolean` | 全部 | 可选，默认 `false` | 同步 Data URI 模式 |

#### B. Wan 2.7 & Wan 2.6 图像生成与编辑系列（通义万相，2026 最新）

通义万相除视频套件外，在 fal.ai 上同时提供 `fal-ai/wan/v2.7/*` 旗舰生图/编辑端点与独立 `wan/` 命名空间的 `wan/v2.6/*` 端点：

- **Endpoint 目录**：
  - **Wan 2.7 文生图**：`fal-ai/wan/v2.7/text-to-image`、`fal-ai/wan/v2.7/pro/text-to-image`
  - **Wan 2.7 图像编辑**：`fal-ai/wan/v2.7/edit`、`fal-ai/wan/v2.7/pro/edit`
  - **Wan 2.6 图像系列** *(⚠️ 独立 `wan/` 前缀，无 `output_format` 与 `sync_mode` 字段)*：`wan/v2.6/text-to-image`（`prompt` 必填、可选单张参考 `image_url`、组图参数名为 **`max_images`** `1`–`5` 无 `num_images`）、`wan/v2.6/image-to-image`（必填 `prompt` + `image_urls`，批量参数名为 **`num_images`** `1`–`4` + `enable_prompt_expansion` 默认 `true`；⚠️ **上游描述勘误**：其 `image_size.description` 误写为 `'portrait_9_16'`，真实枚举必须传 **`'portrait_16_9'`**，且总像素要求 `768×768` 至 `1280×1280`，不可传 `512×512` 的 `"square"`）
- **Wan 2.7 核心输入参数表（fal.ai 实时 OpenAPI 规范）**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 文生图描述或自然语言图像编辑指令（长度 **`1`–`2,000` 字符**） |
| `image_urls` | `array<string>` | `/edit`, `/pro/edit` | **编辑必填** | 待修改的源图/参考图 URL 列表（⚠️ 仅接受复数数组 `image_urls`，不支持单数 `image_url`） |
| `negative_prompt` | `string` | 全部 | 可选，默认 `""` | 负向提示词（上限 **`500` 字符**） |
| `image_size` | `ImageSize \| object` | 全部 | 可选，默认 `"square_hd"` | 6 档标准预设（`square_hd`, `square`, `portrait_4_3`, `portrait_16_9`, `landscape_4_3`, `landscape_16_9`）或自定义 `{ width, height }` |
| `enable_prompt_expansion` | `boolean` | `/edit`, `/pro/edit` | 可选，默认 `true` | 开启服务端编辑指令扩展优化（文生图无此字段） |
| `num_images` | `integer` | 全部 | 可选，默认 `1` | 批量生成张数：**文生图（`text-to-image`, `pro/text-to-image`）为 `1`–`5`**；**编辑（`edit`, `pro/edit`）为 `1`–`4`** |
| `output_format` | `string` | 全部 | 可选，默认 **`"jpeg"`** | **`"jpeg"`, `"png"`, `"webp"`** |
| `seed` | `integer \| null` | 全部 | 可选，默认 `null` | 随机种子 |
| `enable_safety_checker` | `boolean` | 全部 | 可选，默认 `true` | 安全检查开关（⚠️ **`fal-ai/wan/v2.7/*` 实时 Schema 无 `sync_mode` 字段**，切勿传入） |

- **输出格式**：文生图返回 `{ images, seed, generated_text?: string }`；编辑返回 `{ images, seed }`。
- **跨平台参数差异提示**：相较阿里百炼原生（第 6 章）与 Replicate `wan-video/wan-2.7-image*`（第 11 章）提供星号分隔 `size` 字符串（如 `"2048*1152"`）、`thinking_mode` 与组图模式，**fal.ai 托管的 `fal-ai/wan/v2.7/*` 封装为精简标准 Schema（使用 `image_size` + `num_images` + `output_format`，未暴露 `thinking_mode`、`guidance_scale` 与 `sync_mode` 字段）**，切勿直接透传百炼原生字段名。

#### C. Z-Image 系列（通义 MAI 6B 极速模型）

- **Endpoint 目录**：
  - `fal-ai/z-image/turbo`（1–8 步亚秒级蒸馏文生图，支持高达 4MP 与中英双语文字；另提供 LoRA/ControlNet 扩展端点如 `fal-ai/z-image/turbo/lora`）
  - `fal-ai/z-image/base`（标准未蒸馏基座模型，支持 `negative_prompt` 与 `guidance_scale`）
- **核心输入参数表（以 `fal-ai/z-image/turbo` 为主）**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 中/英文场景与文字描述（Turbo 无 `negative_prompt`，**所有排除项必须写在正向 `prompt` 中**） |
| `image_size` | `ImageSize \| object` | 可选，默认 `"landscape_4_3"` | 6 档预设或自定义 `{ width, height }`（最高支持 4MP） |
| `num_inference_steps` | `integer` | 可选，Turbo 默认 `8`（`1`–`8`；Base 默认 `28`，`1`–`50`） | 推理步数（⚠️ Turbo / `turbo/lora` 上限严格为 **`8`**，传 `>8` 会报 `422`） |
| `enable_prompt_expansion` | `boolean` | 可选，默认 `false` | 开启内置提示词自动扩写优化（`z-image/base` 无此字段） |
| `acceleration` | `string` | 可选，默认 **`"regular"`** | 推理加速档位：`"none"`, `"regular"`, `"high"`（Turbo / LoRA / Base 全部默认 `"regular"`） |
| `guidance_scale` / `negative_prompt` | `float` / `string` | **仅 `z-image/base` 支持**（默认 `4.0` `1..20` / `""`） | ⚠️ **`fal-ai/z-image/turbo`（及 `/lora`）实时 Schema 无 `guidance_scale` 与 `negative_prompt` 字段** |
| `num_images` | `integer` | 可选，默认 `1` | 批量生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，默认 `"png"` | `"png"`, `"jpeg"`, `"webp"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

- **输出格式**：标准结构（`images[]`, `timings`, `seed`, `has_nsfw_concepts`, `prompt`）。

---

### 10.2.6 Ideogram 系列（V3 / V4 / V4.5 / V4.6 / Vector）

Ideogram 在 fal.ai 上同时在线两代产品线：位于 `fal-ai/ideogram/v3*` 的经典多工作流 **V3 系列**，以及 2026 年迁移至独立厂商命名空间 **`ideogram/`** 的新一代 **V4 / V4.5 / V4.6 与原生 Vector（SVG）旗舰套件**。

#### A. Ideogram V3 系列（`fal-ai/ideogram/v3*`）

| 功能 | Endpoint ID | 核心说明 |
| :--- | :--- | :--- |
| **文生图（主端点）** | `fal-ai/ideogram/v3` | 支持 62 种 `style_preset`、风格参考图/风格码、自定义调色板、Magic Prompt |
| **原生透明底生图** | `fal-ai/ideogram/v3/generate-transparent` | 直接生成免抠图高精度 RGBA 透明背景主体/贴纸/Logo 素材（⚠️ 使用 **`aspect_ratio`** 而非 `image_size`） |
| **蒙版局部编辑** | `fal-ai/ideogram/v3/edit` | 基于 `image_url` + `mask_url` 的精准 Inpainting（⚠️ **黑色 = 编辑区，白色 = 保留区**） |
| **全局风格/构图重混** | `fal-ai/ideogram/v3/remix` | 保留原图构图与色彩 DNA 进行全局重绘（**`strength`** 控制偏离强度，支持 `image_size`） |
| **智能扩图 / 重构图** | `fal-ai/ideogram/v3/reframe` | 将已有图像 Outpainting 延伸至目标画布尺寸（仅需 `image_url` + `image_size`，**无 `prompt` 字段**） |
| **免蒙版替换背景** | `fal-ai/ideogram/v3/replace-background` | 自动抠出前景主体并按文本生成全新光影融合背景 |
| **平面文字分层提取** | `fal-ai/ideogram/v3/layerize-text` | 从平面设计图中剥离文字并返回无字干净底图 `image`、图层 `image_layers` 与结构化文字容器 `text_containers` / `text_html` |

- **Ideogram V3 逐端点专属参数表（严格按实时 OpenAPI 矩阵对齐）**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | `v3`, `generate-transparent`, `edit`, `remix`, `replace-background`（`layerize-text` 可选；⚠️ **`reframe` 无此字段**） | **前 5 个端点必填** | 描述词或编辑指令 |
| `image_url` | `string` | `edit`, `remix`, `reframe`, `replace-background`, `layerize-text` | **这 5 个端点必填** | 源图 URL / Data URI（`replace-background` 要求原图长边 ≤ 3× 短边） |
| `mask_url` | `string` | `edit` | **`edit` 必填** | 蒙版图 URL / Data URI，**必须与 `image_url` 像素尺寸完全一致**。**⚠️ Mask 极性反转高危警告：黑色像素 = 编辑重绘区域，白色像素 = 保留原图（与 OpenAI / Nano Banana 3 / Bria 完全相反！前端白底涂抹须先反色再传入）** |
| `strength` | `float` | **`remix`** | 可选，默认 **`0.8`** | ⚠️ 注意字段名为 **`strength`**（非 `image_weight`）：重绘强度，范围 **`0.01`–`1.0`**（值越高重绘变化越大，越低越贴近原图） |
| `image_size` | `ImageSize \| object` | **`v3`, `remix`, `reframe`** | **`reframe` 必填**；`v3` 与 `remix` 可选（默认 `"square_hd"`） | 6 档标准预设枚举或自定义 `{ width, height }`（`generate-transparent` 不含此字段） |
| `aspect_ratio` | `string` | **仅 `generate-transparent`** | 可选，默认 `"1:1"` | `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"4:5"`, `"5:4"`, `"16:10"`, `"10:16"`, `"2:1"`, `"1:2"`, `"3:1"`, `"1:3"` 共 15 项比例 |
| `rendering_speed` | `string` | 除 `layerize-text` 外全部 | 可选，默认 `"BALANCED"` | `"TURBO"`, `"BALANCED"`, `"QUALITY"` |
| `enable_prompt_expansion` | `boolean` | `v3`, `generate-transparent`, `edit`, `remix`, `replace-background` | 可选，默认 **`true`** | ⚠️ 注意字段名为 **`enable_prompt_expansion`**（非 `expand_prompt`）：Ideogram Magic Prompt 自动扩写开关 |
| `style` | `string` | **`v3`, `remix`, `reframe`, `replace-background`**（⚠️ **`edit` 不含此字段**） | 可选（默认 `null` / `"AUTO"`） | `"AUTO"`, `"GENERAL"`, `"REALISTIC"`, `"DESIGN"`（⚠️ **不可与 `style_codes` 同时传入**） |
| `style_preset` | `string` | **`v3`, `edit`, `reframe`, `replace-background`**（⚠️ **`remix` 不含此字段**） | 可选 | 62 种精细艺术预设枚举（如 `"ART_DECO"`, `"BAUHAUS"`, `"POP_ART"`, `"TRAVEL_POSTER"`, `"WATERCOLOR"` 等） |
| `style_codes` | `array<string>` | **`v3`, `edit`, `remix`, `reframe`, `replace-background`** | 可选 | 8 位十六进制风格代码列表（⚠️ **不可与 `style` 或风格参考图 `image_urls` 同时使用**；上游描述误写作不存在的 `style_reference_images`，真实字段名为 `image_urls`） |
| `image_urls` | `array<string>` | **`v3`, `edit`, `remix`, `reframe`, `replace-background`** | 可选 | 风格参考图列表（Style Reference，不可与 `style_codes` 混用） |
| `color_palette` | `object` | **`v3`, `edit`, `remix`, `reframe`, `replace-background`** | 可选 | 调色板配置：传 **8 种官方预设名** `{ "name": "EMBER" \| "FRESH" \| "JUNGLE" \| "MAGIC" \| "MELON" \| "MOSAIC" \| "PASTEL" \| "ULTRAMARINE" }` 或自定义权重色值 **`{ "members": [{ "rgb": { "r": 0..255, "g": 0..255, "b": 0..255 }, "color_weight": 0.05..1.0 }] }`**（⚠️ **上游描述勘误**：`color_palette.description` 虽误称传十六进制颜色，但 Schema `ColorPaletteMember` 严格要求整数 `rgb` 对象，**传 `#RRGGBB` 字符串会直接报 `422`**！） |
| `negative_prompt` | `string` | **`v3`, `generate-transparent`, `remix`**（⚠️ **`edit` 不含此字段**） | 可选，默认 `""` | 负向提示词 |
| `font_name_*` / `font_file_*_url` | `string` | **仅 `layerize-text`** | 可选 | 文字图层字体替换配置（支持 `h1` / `h2` / `body` / `small` 四级字体名称或自定义字体文件 URL） |
| `num_images` | `integer` | 除 `layerize-text` 外全部 | 可选，默认 `1` | 生成张数（1–8） |
| `seed` | `integer \| null` | 全部 | 可选，默认 `null` | 随机种子（范围 `0`–`2147483647`） |
| `enable_safety_checker` / `sync_mode` | `boolean` | 全部 | 可选（`true` / `false`） | 安全检查开关与同步 Data URI 模式 |

- **Ideogram V3 输出格式**：
  - 常规生成/编辑端点：`{ images: [{ url, ... }], seed }`。
  - **`fal-ai/ideogram/v3/layerize-text`（⚠️ 非标输出结构）**：返回 **`{ image, image_layers, text_containers, text_html, prompt, seed }`**（无顶层 `images[]`，剥离文字后的干净底图位于单数 `image.url`，分层图层位于 `image_layers[]`，排版文字框与 HTML 位于 `text_containers` / `text_html`）。

#### B. Ideogram V4 / V4.5 / V4.6 与原生 Vector 系列（2026 最新，独立命名空间 `ideogram/`）

> **⚠️ 命名空间注意**：Ideogram 4.x 与 Vector 全系列使用独立厂商前缀 **`ideogram/`**（无 `fal-ai/`）。

| 系列与档位 | 文生图 / 主端点 Endpoint ID | 编辑 / 衍生 Endpoint ID | 核心能力与定位 |
| :--- | :--- | :--- | :--- |
| **Ideogram V4** | `ideogram/v4`<br>`ideogram/v4/fast`、`ideogram/v4/instant` | `ideogram/v4/image-to-image`<br>`ideogram/v4/tiling`、`ideogram/v4/lora` | 4.0 基础架构，开放 `rendering_speed`、`expansion_model`（`None`/`Medium`/`Large`）、无缝贴图 `tiling` 与自定义 LoRA |
| **Ideogram V4.5** | `ideogram/v4.5` | `ideogram/v4.5/edit` | 强化精细排版、版权检测开关 `enable_copyright_detection` 与原生透明背景 `background`；`v4.5/edit` 同样支持四档 `quality`、`context_window` 与 `edit_precision` |
| **Ideogram V4.6（旗舰主力）** | `ideogram/v4.6` | `ideogram/v4.6/edit` | 2026 旗舰最高 4K/8K 上下文窗口精修：支持四档 `quality`（`very_low`..`high`）、透明背景、最多 4 张 `reference_image_urls`、`context_window` 局部无损高清编辑 |
| **Ideogram Vector（原生 SVG）** | `ideogram/vector/text-to-vector` | `ideogram/vector/image-to-vector` | 原生干净路径 SVG 矢量生成（支持参考图 `image_urls`）与一键位图转矢量 SVG（`mode`: `"default"` / `"simple"`） |

- **Ideogram V4.5 / V4.6 & Vector 核心输入参数表（`ideogram/v4.5*` / `v4.6*` / `vector/*`）**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | `v4.5*`, `v4.6*`, `vector/text-to-vector` | **必填**（`image-to-vector` 无需） | 生成描述、局部精修指令或矢量图形设计要求 |
| `image_url` | `string` | `v4.5/edit`, `v4.6/edit`, `vector/image-to-vector` | **这三个端点必填** | 待编辑的高清源图或待矢量化位图 URL / Data URI |
| `reference_image_urls` | `array<string>` | `v4.5/edit`, `v4.6/edit`（`vector/text-to-vector` 用 `image_urls`） | 可选 | 引导编辑的参考图列表（最多 **4 张**） |
| `mask_url` | `string` | `v4.5/edit`, `v4.6/edit` | 可选 | 局部编辑黑白蒙版（⚠️ 延续 Ideogram 规范：**黑色像素 = 编辑区域，白色像素 = 保留原图**） |
| `context_window` / `context_window_box` | `string` / `object` | **`v4.5/edit`, `v4.6/edit`** | 可选，默认 `"none"` | 局部高分辨率编辑窗口：`"none"`（整图编辑）或 `"auto"`（自动围绕蒙版裁剪窗口保真回贴，保持 4K/8K 原图其余区域像素零损）；亦可通过 `context_window_box: { x_min, y_min, x_max, y_max }` 显式指定像素框 |
| `edit_precision` | `string` | **`v4.5/edit`, `v4.6/edit`** | 可选，默认 `"regular"` | 编辑精度档位：`"regular"`, `"high"` |
| `image_size` | `ImageSize \| string \| object` | `v4.5*`, `v4.6*` | 可选（**`v4.5` 文生图默认 `"square_hd"`**；**`v4.5/edit`、`v4.6` 与 `v4.6/edit` 默认 `"auto"`**） | `"auto"`（`v4.5/edit` 另含 `"provider_auto"`）、6 档标准预设或自定义 `{ width, height }` |
| `aspect_ratio` | `string` | `vector/text-to-vector` | 可选，默认 `"auto"` | `"auto"`, `"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"16:10"`, `"10:16"`, `"4:1"`, `"1:4"` 等 18 项比例（`prompt` ≤ 9,500 字符） |
| `quality` | `string` | `v4.5*`, `v4.6*`, `vector/text-to-vector` | 可选，默认 `"medium"` | • `v4.5`（文生图）& `vector/text-to-vector`：`"low"`, `"medium"`, `"high"`<br>• **`v4.5/edit`、`v4.6` & `v4.6/edit`**：**`"very_low"`**, `"low"`, `"medium"`, `"high"`（⚠️ **上游描述勘误**：`v4.5/edit` 的 `info.description` 虽提及高精度下支持 `very_high`，但实际 `quality.enum` **不含 `"very_high"`**，切勿传入） |
| `background` | `string` | `v4.5*`, `v4.6*` | 可选 | 原生背景透明度：`v4.5` 与 `v4.5/edit` 支持 **`"transparent"`, `"opaque"`, `"auto"`**；`v4.6` 与 `v4.6/edit` 支持 **`"transparent"`, `"opaque"`** |
| `enable_copyright_detection` / `magic_prompt` | `boolean` / `string` | `enable_copyright_detection`: `v4.5`, `v4.5/edit`<br>`magic_prompt`: **仅 `v4.5` 文生图** | 可选 | 版权元素合规检测开关；`v4.5` 文生图另暴露 `magic_prompt`（`"auto" \| "on" \| "off"`） |
| `mode` | `string` | `vector/image-to-vector` | 可选，默认 `"default"` | 位图转矢量复杂度：`"default"`（完整细节）或 `"simple"`（极简扁平图标路径） |
| `enable_prompt_expansion` | `boolean` | `v4.5`, `v4.6` | 可选，默认 `true` | Magic Prompt 自动扩写开关 |
| `num_images` / `seed` | `integer` | `v4.5*`, `v4.6*`, `vector/text-to-vector` | 可选（`1` / `null`） | 批量生成张数（**`1`–`8`**；注：`ideogram/v4*` 基础系列为 `1`–`4` 且支持 `output_format: "jpeg"\|"png"`）与随机种子 |
| `enable_safety_checker` / `sync_mode` | `boolean` | **仅 `v4.5*`, `v4.6*`** | 可选（`true` / `false`） | 安全检查与同步 Data URI 模式（⚠️ **`ideogram/vector/*` 两个端点均无 `enable_safety_checker` 与 `sync_mode` 字段**） |

- **输出格式**：`{ images: [{ url, content_type, file_name, file_size, width?, height? }], seed }`（`ideogram/vector/*` 输出 `.svg` 文件，`content_type: "image/svg+xml"`）。

---

### 10.2.7 Recraft 系列（V3 / V4 / V4.1 位图、矢量 SVG、Flash 与 Style）

Recraft 专注于品牌视觉设计系统、长文本排版与**原生可编辑 SVG 矢量图**生成。2026 年升级至 **V4.1 全系列**，其中 Flash、Style、位图矢量化与去背景等新端点已启用精简独立命名空间 **`recraft/`**（去掉了传统 `fal-ai/` 前缀，且注意路径中为**单数 `style`** 而非 `styles`）。

#### Endpoint 目录

| 版本与档位 | Endpoint ID | 功能与输出格式 |
| :--- | :--- | :--- |
| **Recraft V3 系列** | `fal-ai/recraft/v3/text-to-image`<br>`fal-ai/recraft/v3/image-to-image`<br>`fal-ai/recraft/v3/create-style` | 经典多风格预设文生图、图生图（`strength`）与基于 ZIP 图包（`images_data_url`）的品牌 `style_id` 创建 |
| **Recraft V4 系列** | `fal-ai/recraft/v4/text-to-image`、`fal-ai/recraft/v4/pro/text-to-image`<br>`fal-ai/recraft/v4/text-to-vector`、`fal-ai/recraft/v4/pro/text-to-vector` | V4 位图与原生几何路径 **SVG 矢量图**（`image/svg+xml`）标准版 & Pro 旗舰版 |
| **Recraft V4.1 标准 & Pro（2026）** | `fal-ai/recraft/v4.1/text-to-image`<br>`fal-ai/recraft/v4.1/pro/text-to-image` | V4.1 全面升级美学、高精商业视觉与长达 10,000 字符提示词支持（Pro 支持 2K 级高清画布） |
| **Recraft V4.1 矢量（2026）** | `fal-ai/recraft/v4.1/text-to-vector`<br>`fal-ai/recraft/v4.1/pro/text-to-vector` | V4.1 旗舰级 Logo / Icon / 复杂品牌插画 **原生 SVG** 生成 |
| **Recraft V4.1 Utility（2026）** | `fal-ai/recraft/v4.1/utility/text-to-image`<br>`fal-ai/recraft/v4.1/utility/pro/text-to-image` | 面向电商商品图、Mockup 与工程批量管线优化的平光正面构图低随机性版本 |
| **Recraft V4.1 Flash / V2（2026）** | `recraft/v4.1/flash/v2/text-to-image`<br>`recraft/v4.1/flash/text-to-image` *(⚠️ 独立 `recraft/` 前缀)* | 极速生成版（约 **1.1 秒/图**，`flash/v2` 为最新升级路由），兼顾摄影、UI 元素与清晰文字渲染 |
| **Recraft V4 Style & Create-Style（2026）** | `recraft/v4/style/text-to-image`、`recraft/v4/style/pro/text-to-image`<br>`recraft/v4/style/text-to-vector`、`recraft/v4/style/pro/text-to-vector`<br>`recraft/v4/create-style`、`recraft/v4/pro/create-style` | ⚠️ **注意路径为单数 `style`**：免微调传入 1–10 张风格参考图 `image_urls` 或复用 `style_id`，严格保持批量品牌位图与 SVG 矢量视觉/色板一致 |
| **Recraft 矢量化 / 抠图 / 超分工具链** | `recraft/vectorize/pro` *(独立 `recraft/`)*<br>`recraft/remove-background` *(独立 `recraft/`)*<br>`fal-ai/recraft/upscale/crisp` *(`fal-ai/`)* | • `vectorize/pro`：位图转分层 SVG（`image_url` 必填，`shape_stacking`: `"hierarchical"` \| `"cut_out"`）<br>• `remove-background`：去背景抠图（`image_url` 必填，`output_format`: `"webp"` \| `"png"`）<br>• `upscale/crisp`：高清锐化超分（`image_url` 必填）<br>⚠️ **这 3 个工具端点顶层均返回单数 `{ image }`（非 `images[]`）** |

#### 核心输入参数表

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部生成端点（`create-style` 及矢量化/抠图/超分无需） | **生成端点必填** | 图像或矢量图形设计描述（**V3 上限 `1,000` 字符**；**V4 / V4.1 支持长达 `10,000` 字符**；`v3/image-to-image` 另支持可选 `negative_prompt` ≤ 1,000 字符） |
| `image_size` | `ImageSize \| object` | 位图、Flash、Utility、Style & 矢量生成端点 | 可选，默认 `"square_hd"` | 6 档标准预设枚举或自定义 `{ width, height }`（Pro 端点支持更高分辨率） |
| `style` | `string` | **仅 V3 生成端点**（V4 / V4.1 已移除此下拉枚举） | 可选，默认 `"realistic_image"` | V3 风格预设，如 `"realistic_image"`, `"digital_illustration"`, `"vector_illustration"`, `"any"` 及各子风格 |
| `style_id` | `string` (UUID) | **仅 V3 生成端点 & `recraft/v4/style/*` 四个端点** | 可选 | 由 `create-style` 创建的自定义品牌风格 UUID（⚠️ **`fal-ai/recraft/v4/*`、`v4.1/*` 与 `recraft/v4.1/flash*` 标准端点均不支持 `style_id`**，V4 传风格必须走 `recraft/v4/style/*` 路由） |
| `image_urls` | `array<string>` | **`recraft/v4/create-style`**、**`recraft/v4/pro/create-style`**、**`recraft/v4/style/*`** | `v4/*create-style` **必填**；`v4/style/*` 可选（与 `style_id` 二选一） | ⚠️ **注意字段名为 `image_urls`（非 `images`）**：`1`–`10` 张风格参考图 URL 数组。在 `v4/style/*` 中可直接内联传入即时提取风格，无需先调 `create-style` |
| `match` / `style_match` | `string` | `v4/*create-style` 用 **`match`**；`v4/style/*` 用 **`style_match`** | 可选，默认 `"precise"` | 风格贴合严格度：`"precise"`（严格复刻笔触与构图质感）或 `"flexible"`（保留自由度） |
| `image_weights` | `array<number>` | `recraft/v4/create-style`、`recraft/v4/pro/create-style` | 可选 | 与 `image_urls` 一一对应的单图风格权重数组（最多 10 项） |
| `base_style` | `string` | `fal-ai/recraft/v3/create-style`、`recraft/v4/*create-style` | **V3 / V4 均为可选**（V3 默认 `"digital_illustration"`；V4 默认 `"any"`） | V3 支持全系基座与子风格枚举；V4 枚举为 `"any"` 或 `"vector_illustration"` |
| `images_data_url` | `string` | **`fal-ai/recraft/v3/create-style`** | **`v3/create-style` 唯一必填** | ⚠️ V3 专用：包含多张风格参考图的 **`.zip` 压缩包公网 URL / Data URI**（区别于 V4 的 `image_urls` 数组） |
| `colors` | `array<RGBColor>` | V3 / V4 / V4.1 全部生成端点 | 可选，默认 `[]` | 品牌主色调约束数组，元素为 `{ "r": 0..255, "g": 0..255, "b": 0..255 }` |
| `background_color` | `RGBColor` | **仅 V4 / V4.1 生成端点**（V3 不含此字段） | 可选 | 画布首选背景色 `{ "r": 0..255, "g": 0..255, "b": 0..255 }` |
| `image_url` | `string` | `v3/image-to-image`、`recraft/vectorize/pro`、`recraft/remove-background`、`fal-ai/recraft/upscale/crisp` | **这 4 个端点必填** | 源图 URL（`v3/image-to-image` 另配 `strength` 默认 `0.5`；`vectorize/pro` 另配 `shape_stacking` 默认 `"hierarchical"`；`remove-background` 另配 `output_format`: `"webp" \| "png"` 默认 `"webp"`） |
| `enable_safety_checker` | `boolean` | 全系列（注：全系无 `num_images` 字段；**仅 `v3/image-to-image`、`recraft/remove-background` 与 `upscale/crisp` 三个端点含 `sync_mode` 字段**，`v3/text-to-image`、`vectorize/pro` 及全部 V4 / V4.1 端点均无 `sync_mode`） | 可选，默认 `true`（**`v3/text-to-image` 与 `upscale/crisp` 默认 `false`**） | fal 平台层安全过滤开关（⚠️ Recraft 上游服务端对生成端点强制执行内容审核且无法关闭） |

- **输出格式**：
  - 标准位图 / 矢量生成端点：`{ images: [{ url, content_type: "image/webp" | "image/png" | "image/svg+xml", file_name, file_size }] }`
  - `recraft/v4/style/*` 端点：`{ images: [...], style_id?: string }`
  - `create-style` 端点：`{ style_id: "uuid-..." }`
  - `recraft/vectorize/pro`、`recraft/remove-background`、`fal-ai/recraft/upscale/crisp`：**单数 `{ image: { url, content_type, file_name, file_size } }`**

---

### 10.2.8 xAI Grok & 其他热门模型

#### A. xAI Grok Imagine Image 系列

> **⚠️ 命名空间注意**：xAI 模型在 fal.ai 上的 `owner` 为 **`xai`**（**不是** `fal-ai`），提交与队列状态查询 `base_endpoint_id` 均为 `xai/grok-imagine-image`。

##### 1) Grok Imagine Image 1.x & Quality 路由
- **端点目录**：
  - 标准 v1：`xai/grok-imagine-image`（文生图）、`xai/grok-imagine-image/edit`（多图编辑）
  - 高画质独立路由：`xai/grok-imagine-image/quality/text-to-image`、`xai/grok-imagine-image/quality/edit`
- **核心输入参数表**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 文生图描述或编辑指令（最长 **`8,000` 字符**） |
| `image_urls` | `array<string>` | `/edit`, `/quality/edit` | 编辑业务必传（OpenAPI `required` 仅标了 `prompt`） | 待编辑/参考源图数组（最多 **3 张**；⚠️ 仅接受复数 `image_urls`，无单数 `image_url`） |
| `aspect_ratio` | `string` | 全部 | 可选（文生图默认 `"1:1"`，`/edit` 默认 `"auto"`） | 常规比例（`"1:1"`, `"16:9"`, `"9:16"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"2:1"`, `"1:2"`）、手机全屏比例（`"19.5:9"`, `"9:19.5"`, `"20:9"`, `"9:20"`）及 **`"auto"`**（⚠️ `grok-imagine-image`、`/edit`、`/quality/edit` 均支持 `"auto"`，唯独 **`quality/text-to-image` 的枚举不含 `"auto"`**，传 `"auto"` 会报 `422`！） |
| `resolution` | `string` | 全部 | 可选，默认 `"1k"` | 输出清晰度：`"1k"`, `"2k"`（⚠️ 小写 `k`） |
| `num_images` | `integer` | 全部 | 可选，默认 `1` | 生成张数（v1 为 `1`–`4`） |
| `output_format` | `string` | 全部 | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` |
| `enable_safety_checker` / `sync_mode` | `boolean` | 全部 | 可选（`true` / `false`） | 安全检查开关与同步 Data URI 模式 |

##### 2) Grok Imagine Image 2.0（2026 最新）：`xai/grok-imagine-image/v2.0/text-to-image` & `xai/grok-imagine-image/v2.0/edit`
- **功能**：xAI 2026 新一代双端点架构，显著增强图内字体排版渲染与免蒙版自然语言多图编辑，新增三档 `quality` 与 `"1.5k"` 清晰度，单次批量上限提升至 10 张。
- **核心输入参数表**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 图像描述或免蒙版编辑指令（最长 **`8,000` 字符**；显式拼出文字可获极高排版准确率） |
| `image_urls` | `array<string>` | `/v2.0/edit` | 编辑业务必传（OpenAPI `required` 仅标了 `prompt`） | **1–3 张**源图/参考图 URL 或 Base64 Data URI |
| `quality` | `string` | 全部 | 可选，默认 `"medium"` | 生成质量档位：**`"low"`**, **`"medium"`**, **`"auto"`** |
| `resolution` | `string` | 全部 | 可选，默认 `"1k"` | 输出清晰度档位：**`"1k"`**, **`"1.5k"`**, **`"2k"`**（⚠️ 小写 `k`） |
| `aspect_ratio` | `string` | 全部 | 可选（文生图默认 **`"1:1"`**，`/edit` 默认 **`"auto"`**） | `"auto"`, `"1:1"`, `"16:9"`, `"9:16"`, `"21:9"`, `"5:2"`, `"2:1"`, `"1:2"`, `"3:2"`, `"2:3"`, `"4:3"`, `"3:4"`, `"19.5:9"`, `"9:19.5"`, `"20:9"`, `"9:20"`（共 16 项，含超宽 **`"21:9"`** 与 **`"5:2"`**） |
| `num_images` | `integer` | 全部 | 可选，默认 `1` | 单次批量生成张数（范围 **`1`–`10`**） |
| `output_format` | `string` | 全部 | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"`, `"webp"` |
| `enable_safety_checker` / `sync_mode` | `boolean` | 全部 | 可选（`true` / `false`） | 安全检查开关与同步 Data URI 模式 |

- **输出格式**：`{ images: [{ url, width, height, content_type, file_name, file_size }], revised_prompt?: string }`。

---

#### B. HiDream-I1 与 HiDream-O1 开源多模态/稀疏 DiT 系列

- **现役 Endpoint 目录**：
  - **HiDream-O1 全能生成与多参考编辑（2026 最新）**：`fal-ai/hidream-o1-image`（统一文生图 + 可选 `reference_image_urls`）、**`fal-ai/hidream-o1-image/edit`**（自然语言指令编辑，⚠️ 必填 `reference_image_urls`）、**`fal-ai/hidream-o1-image/dev`**（O1 开源开发版）
  - **HiDream-I1 17B 稀疏 DiT 文生图**：`fal-ai/hidream-i1-full`（默认 `50` 步，最高细节）、`fal-ai/hidream-i1-fast`（默认 `16` 步高速蒸馏版，**无 `guidance_scale` 字段**）
  - *退役避坑注记*：中间档 `fal-ai/hidream-i1-dev` 已标记为 `deprecated` 且队列 OpenAPI 返回 `404`，请改用 `hidream-i1-fast` 或 `hidream-o1-image*`。
- **核心输入参数表**：

| 参数名 | 类型 | 适用端点 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `prompt` | `string` | 全部 | **必填** | 详细文生图提示词或编辑指令 |
| `reference_image_urls` / `keep_original_aspect` | `array<string>` / `boolean` | `fal-ai/hidream-o1-image*`（含 `/edit` 与 `/dev`） | **`hidream-o1-image/edit` 必填 `reference_image_urls`**；主端点与 `/dev` 可选 | ⚠️ **高危 422 警告**：**`fal-ai/hidream-o1-image/edit` 必填数组字段名严格为 `reference_image_urls`（Schema 中完全没有 `image_urls` 字段，传 `image_urls` 直接报 HTTP `422`）**；`keep_original_aspect` 默认 `false` |
| `negative_prompt` | `string` | `hidream-i1-full`, `hidream-i1-fast` | 可选，默认 `""` | 负向提示词（`hidream-o1-image*` 不含此字段） |
| `image_size` | `ImageSize \| object` | 全部 | 可选（I1 / O1 主端点与 `/dev` 默认 `1024×1024`；**`hidream-o1-image/edit` 默认 `2048×2048`**） | 6 档标准预设枚举或自定义 `{ width, height }` |
| `num_inference_steps` | `integer` | 全部 | 可选（**O1 主端点 / Edit / I1-Full 默认 `50` `1..50`**；**`hidream-o1-image/dev` 默认 `28` `1..28`**；**I1-Fast 默认 `16` `1..50`**） | ⚠️ **`fal-ai/hidream-o1-image/dev` 步数硬上限为 `28`**（向 `/dev` 透传 `50` 步会直接触发 HTTP `422`） |
| `guidance_scale` | `float` | `hidream-i1-full`, `hidream-o1-image*` | 可选（O1 主端点 / Edit / I1-Full 默认 **`5.0`**；**`hidream-o1-image/dev` 默认 `0`**） | CFG 引导强度（`hidream-o1-image/dev` 为免 CFG 蒸馏模型默认 `0`；⚠️ **`fal-ai/hidream-i1-fast` 无 `guidance_scale` 字段**） |
| `loras` | `array<LoraWeight>` | **仅 `fal-ai/hidream-i1-full`** | 可选，默认 `[]` | 自定义 LoRA 权重列表 |
| `num_images` / `seed` | `integer` | 全部 | 可选（`1` / `null`） | 批量生成张数（1–4）与随机种子 |
| `output_format` | `string` | 全部 | 可选（I1 默认 `"jpeg"`；O1 默认 `"png"`） | I1 支持 `"jpeg"`, `"png"`；O1 另支持 `"webp"` |
| `enable_safety_checker` / `sync_mode` | `boolean` | 全部 | 可选（`true` / `false`） | 安全检查开关与同步 Data URI 模式 |

---

#### C. Reve 系列下架避坑注记

> **⚠️ 已下架 / 404 避坑注记**：
> - 原托管于 fal.ai 的 `fal-ai/reve/{text-to-image,edit,remix}` 及 `fal-ai/reve/2.1/*`（含 `reve/2.1/*`）全系端点已于 2026 年从 fal 平台目录移除，`GET /v1/models` 与推理请求均返回 `404 not_found`。
> - **迁移替代方案**：需要复杂长文本排版、多图参考布局或海报设计能力的业务，请迁移至 **`ideogram/v4.6`**、**`fal-ai/recraft/v4.1/*`** 或 **`openai/gpt-image-2.6/sunburst/*`**。

---

#### D. Stable Diffusion 3.5 Large（Stability AI）

- **现役 Endpoint ID**：`fal-ai/stable-diffusion-v35-large` 与极速蒸馏版 `fal-ai/stable-diffusion-v35-large/turbo`（⚠️ 注：旧中等版 `fal-ai/stable-diffusion-v35-medium` 已从 fal 下架返回 `404`，请勿调用）
- **功能**：8B MMDiT 架构开源文生图，支持 LoRA 挂载。
- **核心输入参数表**：

| 参数名 | 类型 | 必填 / 默认值 | 枚举 / 范围与说明 |
| :--- | :--- | :--- | :--- |
| `prompt` | `string` | **必填** | 图像描述提示词 |
| `negative_prompt` | `string` | 可选，默认 `""` | 负向提示词 |
| `image_size` | `ImageSize \| object \| null` | 可选（Schema 默认 `null`，运行时按 `"landscape_4_3"` 出图） | 6 档标准预设或自定义 `{ width, height }`（典型 1MP 级） |
| `num_inference_steps` | `integer` | 可选，Large 默认 `28` `1..50`（Turbo 默认 `4` `1..12`） | 去噪步数 |
| `guidance_scale` | `float` | 可选，Large 默认 `3.5`（**Turbo 默认 `0`**） | CFG 引导强度（Turbo 为无 CFG 蒸馏模型，默认值为 `0`） |
| `loras` / `controlnet` / `ip_adapter` | `array` / `object` | 可选（**仅 `stable-diffusion-v35-large` 支持**，Turbo 不含） | Large 支持动态挂载 `loras[]`、`controlnet`（`ControlNet`）与 `ip_adapter`（`IPAdapter`） |
| `num_images` | `integer` | 可选，默认 `1` | 生成张数（1–4） |
| `seed` | `integer \| null` | 可选，默认 `null` | 随机种子 |
| `enable_safety_checker` | `boolean` | 可选，默认 `true` | 安全检查开关 |
| `output_format` | `string` | 可选，默认 `"jpeg"` | `"jpeg"`, `"png"` |
| `sync_mode` | `boolean` | 可选，默认 `false` | 同步 Data URI 模式 |

---

#### E. Bria 版权安全商用模型族（100% 授权数据集训练）

Bria 在 fal.ai 上拥有企业级无版权纠纷生图、VGL（Visual GenAI Language）JSON 结构化可控生图/编辑（**FIBO & FIBO 2**）以及完整电商后期工具链（注：早期 `fal-ai/bria/text-to-image/3.2` 已下架 404，由 `bria/fibo-2/generate` 与 `fal-ai/bria/text-to-image/hd` 替代）：

| 模型 / 工具 | Endpoint ID | 功能定位 | 核心入参 & 返回结构注意 |
| :--- | :--- | :--- | :--- |
| **Bria FIBO 2 生图（2026 主力）** | `bria/fibo-2/generate` *(⚠️ owner 为 `bria`)* | 新一代 VGL JSON 解耦控制光照/镜头/构图/文字的商业合规生图 | `prompt` / `vgl` / `image_url`（三者至少传一），`aspect_ratio` (21 项比例，默认 `"1:1"`), `resolution` (⚠️ 严格仅 **`"1K" \| "2K"`**，上游描述虽称兼容 `1MP`/`4MP` 但 OpenAPI `enum` 不含！), `style` (`"Kodak Film" \| "Hard Flash" \| "Hazy Dreamy" \| "Rough Realism"`，仅配合 `prompt` 且无 `negative_prompt` 字段), `seed` (默认 `5555`)；⚠️ **主输出位于单数 `image.url`**（`images` 默认空数组 `[]`，另含 `vgl`） |
| **Bria FIBO 2 编辑（2026 主力）** | `bria/fibo-2/edit`<br>*(另有 `bria/fibo-edit-1.5/{edit,expand,virtual-try-on}`)* | 结构化 VGL 精准局部/多图商业编辑与虚拟试穿/扩图 | **`image_urls`** (`array<string>`, **必填**，`1`–`4` 张), **`instruction`** (文本编辑指令；上游描述称 `'prompt'` 为别名，但 Schema 仅声明了 `instruction`，强类型客户端请统一传 `instruction`), `vgl`, `mask_url` (可选), `aspect_ratio`, `seed` (`5555`)；主输出为单数 **`image`** + `vgl` |
| **Bria FIBO 1 代生图** | `bria/fibo/generate` | 初代 VGL JSON 结构化可控生图 | `prompt` (可选), **`structured_prompt`** (**JSON 对象 `TailoredStructuredPrompt`**，非字符串), **`image_url`** (`string`, 单张参考图), `resolution` (`"1MP" \| "4MP"`, 默认 `"1MP"`), `aspect_ratio` (9 项，默认 `"1:1"`), `steps_num` (`20`–`50`, 默认 `50`), `negative_prompt`, `seed` (`5555`)；主输出为单数 **`image`** + `structured_prompt` |
| **Bria HD 文生图** | `fal-ai/bria/text-to-image/hd` | 高清商用合规文生图 | `prompt` (**必填**), **`aspect_ratio`** (9 项，默认 `"1:1"`, **无 `image_size`**), `medium` (`"photography" \| "art"`), `negative_prompt`, `num_images` (默认 `4`), `prompt_enhancement`, `num_inference_steps` (`30`), `guidance_scale` (`5`), `guidance` (`[{ image_url, method, scale }]`，忽略上游描述中不存在的 `guidance_method_1`), `seed`；输出 `{ images, seed }` |
| **Bria Reimagine** | `fal-ai/bria/reimagine` | 结构参考重绘（保持构图轮廓换材质/风格） | `prompt` (**必填**), **`structure_image_url`** (**可选**，默认 `""`，注意非 `image_url`), `structure_ref_influence` (默认 `0.75`), **`fast`** (`boolean`, 默认 `true`), **`num_inference_steps`** (`20`–`50`, 默认 `30`), `num_results` (`1`–`4`), `seed` |
| **Bria Product Shot** | `fal-ai/bria/product-shot` | 电商商品棚拍场景自动光影合成 | `image_url` (**必填**，白底/透明商品图；忽略上游遗留描述中的 `*_file` 幽灵字段), **`scene_description`** (目标场景文本，**无 `prompt` 与 `seed`**) 或 `ref_image_url`, `placement_type`, **`manual_placement_selection`** (⚠️ **Schema 为单个 `string` 枚举**，非数组，切勿按上游错误描述传多选列表！), `shot_size` (默认 `[1000, 1000]`), `fast` (`true`), `optimize_description` (`true`), `original_quality` (`false`), `num_results` (`1`–`4`) |
| **Bria RMBG 3.0 / 2.0** | `bria/rmbg-3`（最新）<br>`fal-ai/bria/background/remove`（RMBG 2.0） | 业界标杆高精度一键抠图去背景 | `image_url` (**必填**), `prompt`（**`rmbg-3` 与 `background/remove` 均支持可选 `prompt` 指定抠图主体**）, `sync_mode`；⚠️ **输出顶层为单对象 `{ image: { url, ... } }`（非 `images[]`）** |
| **Bria GenFill v2（2026 主力）** | `bria/genfill/v2` *(⚠️ owner 为 `bria`)* | VGL 驱动高精度蒙版生成式填充 | ⚠️ **高危 422 警告**：必填三项严格为 **`["image_url", "mask_url", "instruction"]`**（**Schema 中完全没有 `prompt` 字段**，传 `prompt` 直接报 `422`！**白 = 填充区，黑 = 保留区**）；另支持 `steps_num`（`20`–`50`，默认 `30`）、`seed`（默认 `5555`）；返回 **`{ image, images, vgl, structured_instruction }`**（主图读取 `image.url`） |
| **Bria Eraser / 旧版 GenFill** | `fal-ai/bria/eraser`<br>`fal-ai/bria/genfill` | 蒙版智能消除 / 传统蒙版填充 | `image_url` (**必填**), `mask_url` (**必填**，白改黑保)；`eraser` 另含 `mask_type` (`"manual" \| "automatic"`, 默认 `"manual"`), `preserve_alpha` (`false`) 且**输出单对象 `{ image }`**；**仅旧版 `fal-ai/bria/genfill` 使用 `prompt` 字段**并输出 `{ images, seed }` |

---

### 10.2.9 2026 新增主力厂商模型族（Microsoft MAI / Krea 3 / Kling V4 / MiniMax H3 等）

2026 年多家海内外头部厂商在 fal.ai 上线了独立厂商命名空间的旗舰原生生图与编辑模型，汇总如下：

#### A. Microsoft MAI-Image 2.7 & 2.5 系列（微软自研生图，独立命名空间 `microsoft/`）

- **现役 Endpoint 目录**：
  - **MAI-Image 2.7 标准 & Flash（2026 主力）**：`microsoft/mai-image-2.7/text-to-image`、`microsoft/mai-image-2.7/edit`、`microsoft/mai-image-2.7/flash/text-to-image`、`microsoft/mai-image-2.7/flash/edit`
  - *旧版注记*：`microsoft/mai-image-2.5*`（含 `-pro`）虽仍残留在 `/v1/models` 目录，但其 Queue OpenAPI 已返回 `404`，请统一接入 `mai-image-2.7/*`。
- **核心输入参数（`microsoft/mai-image-2.7/*` 实时 Schema，⚠️ 无 `num_images`、`seed`、`enable_safety_checker` 字段）**：
  - `prompt`（`string`，**必填**，`1`–`20,000` 字符）；`image_urls`（`array<string>`，**`/edit` 必填**，支持 **`1`–`5` 张**参考图）。
  - `image_size`（文生图默认 `"square_hd"`，`/edit` 默认 `null` 匹配输入）：支持 `"square_hd"`、`"portrait_4_3"`、**`"portrait_3_2"`**、`"portrait_16_9"`、`"landscape_4_3"`、**`"landscape_3_2"`**、`"landscape_16_9"` 或自定义 `{ width, height }`（⚠️ **不支持 `"square"` 枚举**！）。
  - `resolution`：**`"1K" | "2K"`**（默认 `"1K"`）；`background`：**`"opaque" | "transparent"`**（默认 `"opaque"`，原生支持透明底）；`output_format`：**`"jpeg" | "png" | "webp"`**（默认 **`"png"`**）；`sync_mode`（默认 `false`）。
  - **输出格式**：`{ images: ImageFile[] }`。

#### B. Krea 3 & V2 系列（高美学推理与局部区域精修，独立命名空间 `krea/`）

- **现役 Endpoint 目录**：
  - **Krea 3（2026 主力）**：`krea/v3/text-to-image`、`krea/v3/edit`、`krea/v3/text-to-image/lora`、`krea/v3/edit/lora`（及纯 WebSocket 实时流 `krea/v3/realtime`，无 HTTP Queue OpenAPI）
  - **Krea V2**：`krea/v2/large/text-to-image`、`krea/v2/medium/text-to-image`、`krea/v2/medium/turbo/text-to-image`
- **核心输入参数（`krea/v3/*` 实时 Schema，⚠️ 无 `num_images` 字段）**：
  - `prompt`（`string`，≤ `5,000` 字符；文生图**必填**，**`/edit*` 为可选**默认 `""`）；`image_urls`（`array<string>`，**`/edit*` 必填**，支持 **`1`–`8` 张**）。
  - `reasoning_level`：美学与空间推理档位——文生图支持 **`"medium" | "high"`**，**`/edit*` 扩展支持三档 `"medium" | "high" | "ultra"`**（默认 `"medium"`）。
  - **局部区域编辑（仅 `/edit*`）**：支持 `regions` 数组（单次最多 **`24` 个区域**）与 `regional_edit`（`boolean`）配置；**LoRA 挂载（`/*/lora`）**：`loras` 数组最多 **`3` 个**。
  - 通用参数：`image_size`（默认 **`"auto"`**，自定义尺寸限 `256`–`3200` px、`16` 倍数、最大面积 `4,220,160` px）、`negative_prompt`（默认 `""`，≤ `1,024` 字符）、`output_format`（**`"png" | "jpeg"`**，默认 `"png"`）、`seed`、`enable_safety_checker`、`sync_mode`。
  - **输出格式**：标准结构 `{ images, timings, seed, has_nsfw_concepts, prompt }`。

#### C. Kling Image V4（快手可灵 V4 超高清生图与电商/网页长图，独立命名空间 `kling/`）

- **现役 Endpoint 目录与各自 Schema（⚠️ 全系无 `seed`、`output_format`、`enable_safety_checker` 字段）**：
  1. **主力最高 8K 生图与多主体融合**：`kling/v4/text-to-image`、`kling/v4/image-to-image`
     - `prompt`（**必填**，最长 **`50,000` 字符**）；`image_urls`（`image-to-image` **必填**，支持 **`1`–`10` 张**，单图 `≤30 MB`、宽高 `≥300px`、比例 `0.4`–`2.5`）+ 可选 `elements`（主体/角色元素绑定数组，最多 **`7` 项**）。
     - `resolution`：**`"2K" | "4K" | "8K"`**（默认 **`"2K"`**，大写 `K`）；`aspect_ratio`：`"auto"`（默认）, `"16:9"`, `"9:16"`, `"1:1"`, `"4:3"`, `"3:4"`, `"3:2"`, `"2:3"`, `"21:9"`。
     - 组图与批量：`result_type`（**`"single" | "series"`**，默认 `"single"`）+ `series_amount`（连贯组图张数，`2`–`10` 整数或 `"auto"`，默认 `4`）；`num_images`（**`1`–`9`**，默认 `1`）；`sync_mode`（默认 `false`）。返回 `{ images }`。
  2. **电商详情页 / 网页长图专用端点**：**`kling/v4/long-image`**
     - `prompt`（**必填**，最长 **`166,000` 字符**）、`skill`（**`"ecommerce" | "webpage"`**，默认 `"webpage"`）、`length`（`"short" | "medium" | "long"`，默认 `"medium"`）、`resolution`（**`"1K" | "2K"`**，默认 `"1K"`）、可选 `image_urls`（最多 **3 张**）/ `subject_image_url` / `style_image_url`、`sync_mode`。
     - ⚠️ **输出格式注意**：`kling/v4/long-image` 顶层返回**单数 `{ image }`**（非 `images[]`）！

#### D. MiniMax H3 Image（海螺 H3 图像系列，独立命名空间 `minimax/`）

- **现役 Endpoint 目录**：`minimax/h3-image/text-to-image`、`minimax/h3-image/edit`、`minimax/h3-image/highspeed/text-to-image`、`minimax/h3-image/highspeed/edit`
- **核心输入参数（⚠️ 全系无 `seed` 与 `enable_safety_checker` 字段）**：
  - `prompt`（**必填**，最长 **`32,000` 字符**）；`image_urls`（`/edit` **必填**，支持高达 **`1`–`16` 张**参考图）；`loras`（**仅标准版 `h3-image/{text-to-image,edit}` 支持**，最多 **`4` 个**；⚠️ **`highspeed/*` 两个端点无 `loras` 字段**，传入会报 `422`）。
  - `image_size`（文生图默认 `{"width": 2048, "height": 2048}`，`/edit` 默认 `"auto"`；⚠️ `x-fal` 要求单边 `468`–`7745` px、总面积 **`655,360`–`20,000,000` px**、比例 `1/3`–`3`，故不可传 `512×512` 的 `"square"`！）、`num_images`（**`1`–`10`**，默认 `1`）、`enable_prompt_expansion`（仅文生图支持，默认 `true`）、`output_format`（`"png" | "jpeg" | "webp" | "jpg"`，默认 `"png"`）、`sync_mode`（默认 `false`）。
  - **输出格式**：`{ images, actual_prompt, usage, timings, has_nsfw_concepts }`。

#### E. Meta Muse Image / Luma Uni-1 / 腾讯混元 V3 / 百度 ERNIE & Unlimited SVG 速查表

| 厂商与模型系列 | 现役 Endpoint ID | 必填参数 & 核心专属字段 | 返回结构注意 |
| :--- | :--- | :--- | :--- |
| **Meta Muse Image**<br>*(独立 `meta/`)* | `meta/muse-image/text-to-image`<br>`meta/muse-image/edit` | `prompt` (**必填**), `image_urls` (`/edit` **必填**，`1`–`10` 张), `aspect_ratio` (匹配正则 `^[1-9][0-9]{0,4}:[1-9][0-9]{0,4}$` 的任意比例字符串), `num_images` (`1`–`10`, 默认 `1`), `output_format` (`"jpeg"\|"png"\|"webp"`, 默认 **`"webp"`**), `sync_mode`（无 `seed` / `enable_safety_checker`） | `{ images }` |
| **Luma Uni-1 Agent**<br>*(独立 `luma/`，队列 `base_endpoint_id` 为 `luma/agent`)* | `luma/agent/uni-1/v1/text-to-image`、`.../v1/max`<br>`luma/agent/uni-1/v1/edit`、`.../v1/max/edit` | `prompt` (**必填**, ≤6000 字符), **`image_url`** (`/edit` & `/max/edit` **必填**主图), **`reference_image_urls`** (全端点可选，文生图/`max` 最多 **9 张**，编辑最多 **8 张**), `aspect_ratio` (仅文生图/`max`，9 项 `3:1`..`1:3`), `style` (`"auto"\|"manga"`, 默认 `"auto"`), `enable_web_search` (仅文生图/`max`, 默认 `false`), `output_format` (`"png"\|"jpeg"`), `enable_safety_checker`（⚠️ **无 `sync_mode`、`num_images`、`seed`**） | `{ images }` |
| **腾讯混元 Hunyuan Image V3**<br>*(`fal-ai/`)* | `fal-ai/hunyuan-image/v3/text-to-image`<br>`fal-ai/hunyuan-image/v3/instruct/text-to-image`<br>`fal-ai/hunyuan-image/v3/instruct/edit` | `prompt` (**必填**), `image_urls` (`instruct/edit` **必填**), `image_size` (仅 `v3/text-to-image` 默认 `"square_hd"`；**`instruct/text-to-image` 与 `instruct/edit` 均默认 `"auto"`**), `negative_prompt` 与 `num_inference_steps` (`28`) **仅 `v3/text-to-image` 支持**（⚠️ `instruct/*` 两个端点均无这两项！）, `guidance_scale` (`v3` 默认 `7.5` / `instruct/*` 默认 `3.5`), `enable_prompt_expansion` (`v3` 默认 `false` / `instruct/*` 默认 `true`), `num_images` (`1`–`4`), `output_format` (`"png"\|"jpeg"`, 默认 `"png"`), `seed`, `sync_mode` | `{ images, seed }` |
| **百度 ERNIE Image（文心生图）**<br>*(`fal-ai/`)* | `fal-ai/ernie-image`、`fal-ai/ernie-image/turbo`<br>`fal-ai/ernie-image/lora`、`fal-ai/ernie-image/lora/turbo` | `prompt` (**必填**), `negative_prompt`, `image_size` (默认 `"square_hd"`，除标准 6 档外另扩展 **`"square_uhd"`, `"portrait_3_2"`, `"landscape_3_2"`, `"portrait_hd"`, `"landscape_hd"`**), `num_inference_steps` (**标准版默认 `50` `1..100`；⚠️ `*/turbo` 默认 `8` 且硬上限 `20`，传 `50` 会报 `422`！**), `guidance_scale` (**标准版默认 `5` / `*/turbo` 默认 `1`**), `acceleration` (`"none"\|"regular"\|"high"`, 默认 `"regular"`), `enable_prompt_expansion` (`true`), `loras` (`*/lora*` 最多 3 个), `num_images` (`1`–`4`), `output_format` (`"jpeg"\|"png"`, 默认 `"jpeg"`), `seed`, `sync_mode` | `{ images, seed, prompt, timings }` |
| **百度 Unlimited SVG**<br>*(独立 `baidu/`)* | `baidu/unlimited-svg` | 高精度位图转无限分辨率 SVG 代码模型：**`image_url`** (**必填**), `max_tokens` (`64`–`30720`, 默认 `30720`), `temperature` (`0`–`2`, 默认 `0.5`), `seed`, `sync_mode`（无 `prompt` / `enable_safety_checker`） | ⚠️ 顶层单数 **`{ image, seed, output_tokens }`**（`image/svg+xml`） |

---

## 10.3 工程对接跨模型差异速查表（高频避坑）

在构建统一生图网关或适配层对接多个 fal.ai 模型时，以下 **7 类参数差异**最容易引发 `422` 校验报错或语义反转故障：

| 差异维度 | 分化模式 | 代表模型 | 网关适配建议 |
| :--- | :--- | :--- | :--- |
| **1. 尺寸、清晰度与最低像素下限** | A. `image_size`: 6 档枚举 / `"auto*"` / `{width, height}`<br>B. `aspect_ratio` + `resolution` 分离<br>C. 仅 `aspect_ratio`（无 `resolution`） | A: FLUX.1/2, FLUX 3 Klein, GPT Image 2–2.6, Seedream 4–5.5（含 `/layerize`）, Qwen, Wan 2.6/2.7, Z-Image, Ideogram V3（除透明底）/V4–V4.6, Recraft, MAI-Image 2.7（另带 `resolution` 且无 `"square"`）, Krea 3, MiniMax H3, 混元 V3, ERNIE Image（另含 `square_uhd` 等 5 项）, HiDream, SD3.5<br>B: FLUX 3/3.1, Nano Banana Pro/2/2.1/3, Kling V4, Grok Imagine 1/2.0, Bria FIBO 1/2<br>C: FLUX 1.1 Pro Ultra, Bria HD, Nano Banana 初代/Lite, `fal-ai/ideogram/v3/generate-transparent`, Ideogram Vector `text-to-vector`, Meta Muse Image, Luma Uni-1 | • **严防 `resolution` 大小写与非法枚举**：Nano Banana、Kling V4（`"2K".."8K"`）、MAI 2.7 与 Bria FIBO 2（严格 `"1K"\|"2K"`，拒收 `1MP`/`4MP`）用**大写 `K`**；**FLUX 3.1 严格仅小写 `"1k"`/`"2k"`/`"4k"` 且 `aspect_ratio` 不含 `"9:21"`**；Grok `quality/text-to-image` 的 `aspect_ratio` **不含 `"auto"`**；Wan 2.6 竖屏枚举为 **`"portrait_16_9"`**（切勿写上游描述笔误 `'portrait_9_16'`）。<br>• **严防 `"auto"` 与 `"square"`（`512×512`）下限坑**：FLUX.2 仅商业版 `/edit` 支持 `"auto"`（开源 `flux-2/{turbo,flash}/edit` 默认 `"square_hd"`，匹配原图须显式传 `null`）；**Seedream v4.5（`min_area: 3.68MP`）、v5 Pro/Flash & v5.5（`min_area: 921,600`）、MiniMax H3（`min_area: 655,360`）与 Wan 2.6（`≥589,824`）虽在 Schema 中残留了 `"square"` 与 `ImageSize` `512×512` 默认模板，但传 `512×512` 均低于最低像素下限**！ |
| **2. 参考图字段名** | A. 单图 `image_url` (`string`)<br>B. 多图 `image_urls` (`string[]`)<br>C. 专用命名：`reference_image_urls` / `structure_image_url` / `images_data_url` / 双图试穿 | A: FLUX Dev/LoRA i2i, Kontext 单图, `flux-2-pro/outpaint`, `flux-2/klein/realtime`（⚠️ 禁传 CDN URL，须传 Base64 Data URI）, Ideogram V3/V4.5/V4.6 编辑与 Luma Uni-1 编辑（主图）, Recraft V3 i2i & 矢量化/抠图/超分, Nano 3 拆解/分割/感知, Seedream `/layerize`, Qwen Layered & `edit/{image-to-image,inpaint}`, `baidu/unlimited-svg`, Bria FIBO 生图 & RMBG/GenFill/Eraser<br>B: FLUX.2/3/3.1 编辑, Kontext `/multi`, Nano Banana `/edit`（仅初代与 Lite 必填）& `/upsample`, GPT Image 2.x `/edit`, Seedream `/edit`, Grok `/edit`, Qwen 3 & `edit-2511` `/edit`, Wan 2.6/2.7 编辑, MAI 2.7 `/edit`, Krea 3 `/edit`, Kling V4 `image-to-image`, MiniMax H3 `/edit`, Muse `/edit`, 混元 V3 `instruct/edit`, `bria/fibo-2/edit`, `recraft/v4/create-style` & `recraft/v4/style/*`<br>C: **`fal-ai/hidream-o1-image*`**（无 `image_urls`！）、`ideogram/v4.5/edit` & `v4.6/edit`、`luma/agent/uni-1/*` 用 **`reference_image_urls`**；**`fal-ai/bria/reimagine`** 用 **`structure_image_url`**；**`fal-ai/recraft/v3/create-style`** 用 **`images_data_url`**（ZIP）；`google/virtual-try-on` 用 `person_image_url` + `product_image_url` | 严禁对所有编辑端点硬编码 `image_url` 或 `image_urls`；严格遵守各模型张数上限（Grok/Qwen 3/Kling `long-image` ≤3 张，`flux-2/lora/edit` & Bria FIBO 2 Edit & Ideogram 4.6 辅图 ≤4 张，MAI 2.7 ≤5 张，Krea 3 & Luma Edit 辅图 ≤8 张，FLUX 3/Seedream/Recraft Style/Kling V4/Muse ≤10 张，Nano Banana ≤14 张，GPT Image 2.x & MiniMax H3 ≤16 张）。 |
| **3. 队列 Subpath 截断、GET Body 与 SDK `.data`** | Submit 用全路径，Status/Result/Cancel 仅保留前两段 `{owner}/{app}`（未剥离或 `GET` 带非空 Body 均报 **`405`**）；纯实时端点无队列路径 | 所有 3 段及以上路径（如 `blackforestlabs/flux-3.1/fast/text-to-image`、`openai/gpt-image-2.6/sunburst/edit`、`bytedance/seedream/v5.5/layerize`、`luma/agent/uni-1/v1/max/edit`）；`fal-ai/flux-2/klein/realtime`（`paths: {}`）与 `krea/v3/realtime` 仅支持 `wss://fal.run/...` | **直接持久化 Submit 返回的 `status_url` / `response_url` / `cancel_url`**，确保轮询 `GET` 无请求体；注意 JS `@fal-ai/client` v1.x 返回外层 **`result.data`**（区别于 Python/REST 的顶层返回），且 `?fal_max_queue_length` 仅能作 URL Query 参数。 |
| **4. 2026 独立厂商命名空间** | 2026 年新一代旗舰模型大规模脱离 `fal-ai/`，改用厂商直属 owner | • `google/nano-banana-{3,2.1,lite}*`、`google/virtual-try-on`<br>• `openai/gpt-image-{2,2.5,2.6}*`<br>• `blackforestlabs/flux-{3,3.1}*`<br>• `ideogram/v4*` / `v4.5*` / `v4.6*` / `vector/*`<br>• `xai/grok-imagine-image*`<br>• `alibaba/qwen-image-3/*`、`wan/v2.6/*`<br>• `bytedance/seedream/v5/*` & `v5.5/*`<br>• `recraft/v4.1/flash*`、`recraft/v4/style*`（单数 `style`）、`recraft/vectorize/pro`、`recraft/remove-background`<br>• `bria/fibo*` / `rmbg-3` / `genfill/v2`<br>• **`microsoft/mai-image-{2.7,2.5}*`**<br>• **`krea/v3/*`**、`krea/v2/*`<br>• **`kling/v4/*`**<br>• **`minimax/h3-image/*`**<br>• **`meta/muse-image/*`**<br>• **`luma/agent/uni-1/*`**<br>• **`baidu/unlimited-svg`** | 路由配置必须将 `endpoint_id` 当作完整不透明字符串存储，**切勿自动拼接 `fal-ai/` 前缀**。 |
| **5. 2026 高阶视觉控制参数与非标输出分化** | 透明底、思考深度、图层拆解、矢量/动图、空间框与顶层返回键名各异 | • **透明底**：GPT Image 2.x（`png`/`webp`）、Seedream 5.5 / `v5/pro/edit` / `v5/flash/edit`（仅 `png`）、Nano Banana 3（仅 `png`）、Ideogram 4.5（含 `"auto"`）/ 4.6、MAI-Image 2.7 均用 **`background: "transparent"`**<br>• **规划强度**：GPT Image 2.6 用 **`reasoning_effort`**；Nano Pro/2/Lite/2.1/3 用 `thinking_level`；Krea 3 用 `reasoning_level`（`medium\|high\|ultra`）<br>• **空间引导**：FLUX 3 / Klein / 3.1 用 `bounding_boxes`（`label` 正则 `^[A-Za-z][A-Za-z0-9_]*$`）；Krea 3 `/edit` 用 `regions`（≤24）；GPT Image 2.6 `/edit` 用 `markup_image_url`<br>• **非标输出顶层键**：**`fal-ai/ideogram/v3/layerize-text` 返回 `{ image, image_layers, text_containers, text_html, prompt, seed }`**；Nano 3 `/svg-layering` 返回 `{ svg, preview_image }`、`/layer-decomposition` 返回 `{ layers }`；**Bria `fibo/generate`、`fibo-2/*`、`genfill/v2` 主图位于单数 `image`（`images` 默认为空数组 `[]`！）**；**Nano 3 `/dense-perception`、`kling/v4/long-image`、`baidu/unlimited-svg`（`{ image, seed, output_tokens }`）、`recraft/vectorize/pro`、`recraft/remove-background`、`fal-ai/recraft/upscale/crisp` 与 Bria `rmbg-3`/`background/remove`/`eraser` 均仅返回单数 `{ image }`** | 网关暴露高阶能力时需做能力矩阵声明（Capability Matrix）并分别适配入参映射与响应解析器，解析图像优先兼容 `output.images?.[0] ?? output.image`，切勿硬编码读取 `output.images[0].url`。 |
| **6. 封闭 Schema、蒸馏步数封顶与上游文档陷阱** | 传未知参数或越界枚举/步数直接 `422`；部分上游 OpenAPI 文字描述与 Schema 自身冲突 | • **特殊指令/色彩类型**：**`bria/genfill/v2` 与 `bria/fibo-2/edit` 用 `instruction`（`genfill/v2` 传 `prompt` 直接 `422`）**；`fal-ai/bria/product-shot` 用 `scene_description` 且 `manual_placement_selection` 为单 `string`（非数组）；Ideogram V3 `color_palette.members` 必须传整数 `{ rgb: {r,g,b} }`（**传 Hex 字符串报 `422`**）；`bria/fibo/generate` 的 `structured_prompt` 为 JSON 对象（非字符串）<br>• **蒸馏步数硬上限 `422`**：`fal-ai/z-image/turbo*`（`≤8`）、`fal-ai/flux-2/klein/{4b,9b}*`（`4..8`）、`fal-ai/stable-diffusion-v35-large/turbo`（`≤12`）、**`fal-ai/ernie-image/*turbo`（`≤20`）**、**`fal-ai/hidream-o1-image/dev`（`≤28`）** 均不可透传常规 `50` 步！<br>• **缺失通用字段**：`wan/v2.6*`、`fal-ai/wan/v2.7/*`、`ideogram/vector/*`、`luma/agent/uni-1/*`、`google/virtual-try-on` 及除 `v3/image-to-image`、`remove-background`、`upscale/crisp` 外的全部 Recraft 端点**无 `sync_mode`**；Nano 3 `layer-decomposition`/`segment`/`dense-perception`/`svg-layering` **无 `output_format`**；混元 V3 `instruct/*` **无 `num_inference_steps`/`negative_prompt`**；MiniMax H3 `highspeed/*` **无 `loras`** | 仅透传目标端点实时 OpenAPI（`/v1/models?expand=openapi-3.0`）声明支持的字段与步数区间，**以 JSON Schema 强类型/枚举约束为准、忽略上游残留描述文案**；普通账号传 `enable_safety_checker: false` 仍会静默保持安全过滤。 |
| **7. Inpainting Mask 黑白极性反转** | 不同厂商蒙版编辑区与保留区的黑白定义相反 | • **黑改白保**：`fal-ai/ideogram/v3/edit`、**`ideogram/v4.5/edit`**、**`ideogram/v4.6/edit`**（**黑色像素 = 编辑重绘区域，白色像素 = 保留原图**）<br>• **白改黑保**：`google/nano-banana-3/edit`、`openai/gpt-image-*/edit`、`fal-ai/bria/eraser`、`bria/genfill/v2`、`bria/fibo-2/edit` | 统一前端涂抹层若默认以白色表示编辑区，转发给 Ideogram V3 / V4.5 / V4.6 编辑端点前**必须对 Mask 图像做像素反色处理**。 |

---

## 10.4 fal.ai 官方文档参考链接

- fal.ai 官方文档首页：[https://fal.ai/docs/documentation](https://fal.ai/docs/documentation)
- LLM 机器可读文档全集索引：[https://fal.ai/docs/llms.txt](https://fal.ai/docs/llms.txt)
- Model APIs 总览、推理方式与同步/订阅调用规范：[https://fal.ai/docs/documentation/model-apis/overview](https://fal.ai/docs/documentation/model-apis/overview) · [https://fal.ai/docs/documentation/model-apis/inference](https://fal.ai/docs/documentation/model-apis/inference) · [https://fal.ai/docs/documentation/model-apis/inference/synchronous](https://fal.ai/docs/documentation/model-apis/inference/synchronous)
- Queue API 队列规范、纯 HTTP Inference API 与官方 OpenAPI 定义：[https://fal.ai/docs/documentation/model-apis/inference/queue](https://fal.ai/docs/documentation/model-apis/inference/queue) · [https://fal.ai/docs/api-reference/inference-api](https://fal.ai/docs/api-reference/inference-api) · [https://fal.ai/docs/api-reference/inference-api/openapi/queue.json](https://fal.ai/docs/api-reference/inference-api/openapi/queue.json) · [https://fal.ai/docs/api-reference/inference-api/openapi/sync.json](https://fal.ai/docs/api-reference/inference-api/openapi/sync.json)
- API Key 鉴权与 7 档权限预设（Key-Based Authentication）：[https://fal.ai/docs/documentation/model-apis/authentication/key-based](https://fal.ai/docs/documentation/model-apis/authentication/key-based)
- Synchronous Fallback Chains（同步多模型回退链 `/execute`）：[https://fal.ai/docs/documentation/model-apis/inference/fallback-chains](https://fal.ai/docs/documentation/model-apis/inference/fallback-chains)
- Real-Time WebSocket 实时推理规范：[https://fal.ai/docs/documentation/model-apis/inference/real-time](https://fal.ai/docs/documentation/model-apis/inference/real-time)
- Webhooks 与 Ed25519 验签（含正式 JWKS 端点）：[https://fal.ai/docs/documentation/model-apis/inference/webhooks](https://fal.ai/docs/documentation/model-apis/inference/webhooks) · [https://rest.fal.ai/.well-known/jwks.json](https://rest.fal.ai/.well-known/jwks.json)
- 平台级 HTTP 请求头、通用模型参数与请求标签（Platform Headers / Common Arguments / Tags）：[https://fal.ai/docs/documentation/model-apis/common-parameters](https://fal.ai/docs/documentation/model-apis/common-parameters) · [https://fal.ai/docs/documentation/model-apis/model-arguments](https://fal.ai/docs/documentation/model-apis/model-arguments) · [https://fal.ai/docs/documentation/model-apis/request-tags](https://fal.ai/docs/documentation/model-apis/request-tags)
- fal CDN 上传、数据留存（ZDR）与 CDN v3 文件访问控制（File ACL）：[https://fal.ai/docs/documentation/model-apis/fal-cdn](https://fal.ai/docs/documentation/model-apis/fal-cdn) · [https://fal.ai/docs/documentation/model-apis/media-expiration](https://fal.ai/docs/documentation/model-apis/media-expiration) · [https://fal.ai/docs/documentation/model-apis/file-access-controls](https://fal.ai/docs/documentation/model-apis/file-access-controls)
- 并发限额、自动重试与 13 类管线错误 / 422 模型错误码：[https://fal.ai/docs/documentation/model-apis/concurrency-limits](https://fal.ai/docs/documentation/model-apis/concurrency-limits) · [https://fal.ai/docs/documentation/model-apis/inference/reliability](https://fal.ai/docs/documentation/model-apis/inference/reliability) · [https://fal.ai/docs/documentation/model-apis/request-errors](https://fal.ai/docs/documentation/model-apis/request-errors) · [https://fal.ai/docs/documentation/model-apis/errors](https://fal.ai/docs/documentation/model-apis/errors)
- Platform APIs v1（模型检索、计费预估、用量分析、存储设置与载荷清理）：[https://fal.ai/docs/api-reference/platform-apis](https://fal.ai/docs/api-reference/platform-apis) · [https://fal.ai/docs/api-reference/platform-apis/openapi/v1.json](https://fal.ai/docs/api-reference/platform-apis/openapi/v1.json) · [https://api.fal.ai/v1/models](https://api.fal.ai/v1/models)
- 官方模型探索目录与 API Keys 管理台：[https://fal.ai/explore](https://fal.ai/explore) · [https://fal.ai/dashboard/keys](https://fal.ai/dashboard/keys)

---

> [← 返回总目录](./README.md) · 上一章：[9. Black Forest Labs / FLUX 原生](./09-bfl-flux.md) · 下一章：[11. Replicate 原生](./11-replicate.md)
