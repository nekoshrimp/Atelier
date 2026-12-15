> [← 返回总目录](./README.md) · 上一章：[11. Replicate 原生](./11-replicate.md) · 下一章：[13. Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md)

# 12. Recraft 原生

## 本章目录

- [12.1 厂商概览](#121-厂商概览)
- [12.2 模型总表（含 2024–2026 全代际演进）](#122-模型总表含-20242026-全代际演进)
- [12.3 全量接口端点与参数详表](#123-全量接口端点与参数详表)
- [12.4 Recraft 响应格式与错误处理](#124-recraft-响应格式与错误处理)
- [12.5 Recraft 官方参考链接](#125-recraft-官方参考链接)

---

## 12.1 厂商概览

| 项目 | 官方规格 |
| - | - |
| **Base URL** | `https://external.api.recraft.ai/v1` |
| **鉴权方式** | HTTP Header：`Authorization: Bearer <RECRAFT_API_TOKEN>`（在 `https://www.recraft.ai/app/api/api-keys` 创建，完整明文仅创建时展示一次；**前置门槛：账户必须已具备正数的 API Units 余额**方可签发可用 Token。<br>**API Portal 角色权限边界**：`Personal account` 与团队 `Workspace admin` 可管理 Token 与余额；`Workspace billing admin` 仅可管理余额/自动充值/账单发票，**无权访问 Token**；`Workspace member` 仅可查看近 90 天用量与请求日志。*注：API Portal 首页 Playground 的 `Run` 按钮仅展示静态预置结果，不发送真实请求也不扣费*） |
| **调用架构与超时** | **纯同步阻塞 HTTP 架构**：全部 22 个端点均保持连接打开直至生成完毕并在同一响应返回，**无异步 Job ID、无轮询端点、无 Webhook 回调**。客户端必须显式调大 HTTP 超时时间（尤其针对 2K Pro、Creative Upscale 及 `n=6` 批量请求），不可依赖 HTTP 库默认超时；需服务端/后端代理调用（浏览器前端直连 `external.api.recraft.ai` 会触发 **CORS 拦截**且暴露 Bearer Token） |
| **请求格式** | **全部 16 个接收图像/遮罩或创建风格的 `POST` 端点**（15 个 `/v1/images/*` + `POST /v1/styles`）均同时支持 `application/json`（**强烈推荐**：以公网 URL 或 `data:image/...;base64,...` 传图，完整支持 `controls`、`text_layout`、带权重的 `palette` 等嵌套复合结构）与 `multipart/form-data`（仅适合直接上传本地文件与扁平字段；ComfyUI 等社区源码实测表明，Multipart 下传 `controls` 需自行展开为无下标重复键如 `controls[colors][][rgb][]`，常规 HTTP 库直接传嵌套字典会序列化失败）。此外 `POST /v1/prompts/enhance` **仅支持 `application/json`**，其余 5 个 `GET`/`DELETE` 端点无请求体 |
| **双 OpenAPI 规范差异与 Codegen 避坑** | **推荐优先使用文档站规范** `https://www.recraft.ai/docs/api-reference/openapi.json`（OpenAPI `3.0.3`，完整收录 **20 个路径 / 22 个操作端点**、**32** 个 `TransformModel` 枚举值及非 200 错误响应 `ErrorBody`，仅 `/v1/images/vectorize` 的 JSON 请求 Schema 漏挂了服务端实际支持的 `version` 字段，且未单列 `404` 仅由 `4XX` 兜底）；后端规范 `https://external.api.recraft.ai/doc/spec/external-api.yaml`（OpenAPI `3.1.0`）线上已补齐 `*JSONRequest` Schema（含 `GenerateImageJSONRequest.style_reference_urls` 与 `VectorizeImageJSONRequest.version`，尽管官方 `swagger.md` 说明页文字仍滞后称其仅含 Multipart），目前相对 `openapi.json` 实际缺失 `POST /v1/prompts/enhance`（**19 vs 20 个路径 / 21 vs 22 个操作端点**）、`recraftv4_1_flash_v2*`（**30 vs 32** 个模型枚举值）及一切非 200 错误响应定义，且 `ImageSize` 重复声明了两次 `'1024x1024'`（违反 JSON Schema `enum` 唯一性）、`OutpaintImageJSONRequest` 存在菱形双重继承。<br>**⚠️ OpenAPI 代码生成四大 Schema 缺陷**：<br>① **`requestBody.required` 漏标**：`openapi.json`（`3.0.3` 默认 `false`）在 17 个 `POST` 端点中有 **16 个漏标了 `"required": true`**（仅 `/v1/prompts/enhance` 标注）；<br>② **12 个单图输入端点的必填项不对称漏标**：7 个编辑/变体端点 + 5 个后处理端点在 `openapi.json` 的 JSON 内联 `allOf` Schema 中均漏标了 `image_url`、`mask_url`（3 个蒙版端点）及 `imageToImage.strength` 的 `required`；而在**两份规范的 `multipart/form-data` Schema 中，这 12 个端点的 `image` 与 `mask` 同样均未列入 `required`**；<br>③ **`POST /v1/styles` 参考图约束失真**：两份规范的 Multipart `CreateStyleRequest` 均无条件强制 `required: ["images"]`，`external-api.yaml` 的 `CreateStyleJSONRequest` 亦无条件强制 `required: ["image_urls"]`（导致 V2/V3 仅传 `source_styles` 创建混合风格或按文档传 `files`/`file1` 时客户端校验报错），而 `openapi.json` 的 JSON 请求体继承 `CreateStyleRequestBase` 却完全未设必填项（漏了 V4/V4.1 必传 `image_urls` 的约束）；<br>④ **子端点未收窄 Schema**：`/generations/raster` 与 `/generations/vector` 直接复用通用生图 Schema，未在类型层拦截跨类型模型与矢量端点的 `WxH` 像素尺寸 |
| **OpenAI SDK 兼容性** | 兼容 OpenAI Python SDK（设置 `base_url="https://external.api.recraft.ai/v1"`）：`client.images.generate` 仅原生透传 **`prompt`、`model`、`n`、`size`、`response_format`** 共 5 个参数，其余参数（`image_format`、`random_seed`、`zdr`、`style*`、`controls`、`negative_prompt`、`text_layout` 等）必须放入 `extra_body={...}`；非 OpenAI 标准端点（如 `/styles`、`/images/vectorize`、`/images/inpaint`）通过 `client.post(path="/...", cast_to=object, body={...})` 调用；不支持 `multipart` 响应。官方更推荐使用原生 HTTP 客户端（`curl` / `requests` / `fetch`） |
| **官方 MCP Server** | `https://mcp.recraft.ai/mcp`（早期开源本地包 `recraft-ai/mcp-recraft-server` 已归档废弃，现统一走托管远程 OAuth 鉴权；**计费隔离提醒**：MCP Server 消耗的是用户 Recraft Studio 订阅计划积分，而非预购的 API Units，且不记入 API Portal 日志） |
| **计费模式** | 预购 API Units（无订阅制），**`$1 USD = 1,000 API units`**，永不过期，**不可取消、不可退款**，新账号初始余额为 0；图像生成、图像处理及创建风格等计费端点均在响应中返回 `credits` 字段记录本次扣费单位数（附带 `style_reference_urls`/`style_references` 生图时 `credits` 为生图费 + `5` 建风格费之和；辅助端点 `POST /v1/prompts/enhance` 仅返回 `{"enhanced_prompt": "..."}`，不返回 `credits`）。生成资产归属调用方、可商用（禁止用于训练 AI 模型） |
| **速率限制** | **100 张生成图像 / 分钟 / 用户**，**5 请求 / 秒 / 用户**（跨该账号全部 API Token 共享）。超限返回 `HTTP 429`（`code: "rate_limit_exceeded"`，响应**不带** `Retry-After` 头，需自行指数退避重试） |
| **产物留存期与沙箱下载** | URL 链接约保留 **24 小时**，为公开签名链接（下载无需鉴权），丢失不可找回；建议业务侧及时转存。**受限容器/Web Agent 沙箱提醒**：若环境启用了出站域名白名单（如 Claude Code Web 等），须放行结果图 CDN 域名（如 `img.recraft.ai`），否则建议改用 `response_format: "b64_json"` 或 `"multipart"` 直接在内联响应中获取字节 |
| **输入图像通用限制** | 格式：`PNG`、`JPG`、`WEBP`（部分编辑/抠图端点额外支持 `SVG`；注意 **`JPG` 仅支持作为输入，API 光栅输出仅支持 `webp` 与 `png`**）；单文件 `< 20 MB`；像素总量 `≤ 16 MP`；最长边 `≤ 4096 px`；最短边 `≥ 256 px`（`crispUpscale` 放宽至 `≥ 32 px`） |
| **Mask 蒙版规范** | 灰度图（文档允许 `PNG` / `JPG` / `WEBP`，**工程强烈建议仅用无损 `PNG` 或无损 `WEBP`**），尺寸必须与原图**完全一致**；每个像素只能是纯黑 `0`（保留原图）或纯白 `255`（重绘/擦除区域），**严禁含 `1–254` 灰阶过渡值**（画布抗锯齿、羽化笔刷、缩放插值或有损 JPG 边缘压缩噪点均会触发 `400` 报错，上传前务必像 `ComfyUI-RecraftAI` 一样做 `>= 128 ? 255 : 0` 硬阈值二值化） |
| **风格参考图限制** | `1–10` 张，仅 `PNG` / `JPG` / `WEBP`，总大小 `≤ 64 MB`（单张 `< 20 MB`） |
| **零数据留存（ZDR）** | 传 `zdr: true` 开启（**省略时沿用账号级默认设置**：未开启全局 ZDR 时默认关闭；若账号已开启全局默认 ZDR，省略即生效，此时欲传 `style_references` / `style_reference_urls` **必须显式传 `zdr: false`** 单次关闭，否则直接被拒）。开启后 `prompt`/`negative_prompt` 与输入输出图像字节均不落盘、不记日志，但**请求级元数据仍会记录**（操作名、模型名、结果图 `Content-Type`、尺寸与字节大小）。若 `response_format` 为 `url` 仍需临时上传文件供下载，严格无存储需配合 `b64_json` 或 `multipart`。共 **16 个端点**（全部 15 个 `/v1/images/*` + `/v1/prompts/enhance`）支持 `zdr`；`/v1/styles*`（5 个）与 `/v1/users/me` **不支持** `zdr`。`zdr: true` 可与已有 `style_id` 共用 |

---

## 12.2 模型总表（含 2024–2026 全代际演进）

> **命名规则与别名机制**：
> - 后缀 `_vector` 表示原生可编辑 **SVG 矢量**输出；无该后缀为**光栅**输出（默认无损 WebP，可选 PNG）。
> - 所有光栅模型均存在等效 `_raster` 别名（如 `recraftv4_1_raster` 等价于 `recraftv4_1`，文档站 `openapi.json` 的 `TransformModel` 枚举共 **32** 个值；后端 `external-api.yaml` 暂滞后为 30 个值，缺 `recraftv4_1_flash_v2*`），官方推荐优先使用无 `_raster` 的基础名。
> - 后缀 `_pro` 表示 2K 高分辨精细版；`_utility`（仅 V4.1）表示平光、正面构图、低随机性的商品图/Mockup 专用版；`_styles` 表示强制基于参考图风格的专职风格一致性系列；`_flash` 表示极致速度与低价光栅版。
> - **默认模型路由与错位避坑**：调用 `POST /v1/images/generations` 省略 `model` 时，默认路由至 `recraftv4_1`；若附带了 `style_reference_urls`/`style_references` 且省略 `model`，默认路由至 `recraftv4_styles`；若指定了 V2/V3 预置 `style` 名称且省略 `model`，优先路由至 **V3 家族对应模型**（光栅预置路由至 `recraftv3`，矢量预置如 `Vector art` 路由至 `recraftv3_vector`；若 V3 不支持该风格则回退至 **V2 家族对应模型**，如 `3D render` / `Watercolor` 路由至 `recraftv2`，`Cartoon` / `Icon` / `Pictogram` 路由至 `recraftv2_vector`）。<br>  ⚠️ **高频 `400` 避坑**：`POST /v1/styles` 省略 `model` 时默认绑定为 **`recraftv4_styles`**，但 `POST /v1/images/generations` 传 `style_id` 且省略 `model` 时**仍默认路由至 `recraftv4_1`**（不会自动切到 `recraftv4_styles`），两步均省略 `model` 会直接因模型与风格不匹配报 `400`！工程上请始终在所有请求中**显式传入 `model`**。

### 12.2.1 全量官方模型清单

| 模型 ID（`model`） | 等效 `_raster` 别名 | 发布时间 | 所属代际 | 输出类型 / 分辨率 | 单价（USD / Units） | Prompt 上限 | 定位与典型场景 |
| - | - | - | - | - | - | - | - |
| `recraftv4_1_flash_v2` | `recraftv4_1_flash_v2_raster` | 2026-11 | V4.1 Flash | Raster 1K | `$0.007`（7） | 10,000 字符 | 最快最便宜（约 1.1s），已全面替代并下线 2026-09 的初代 `recraftv4_1_flash`；不支持任何风格与图生图 |
| `recraftv4_1` *(默认)* | `recraftv4_1_raster` | 2026-05 | V4.1 | Raster 1K | `$0.035`（35） | 10,000 字符 | 当前 API 默认旗舰，写实感与短提示词遵循强 |
| `recraftv4_1_vector` | — | 2026-05 | V4.1 | Vector SVG | `$0.08`（80） | 10,000 字符 | 生产级可编辑 SVG 矢量图、Logo 与插画 |
| `recraftv4_1_pro` | `recraftv4_1_pro_raster` | 2026-05 | V4.1 Pro | Raster 2K | `$0.21`（210） | 10,000 字符 | 2K 印刷级超清光栅细节与复杂人物/场景 |
| `recraftv4_1_pro_vector` | — | 2026-05 | V4.1 Pro | Vector SVG | `$0.30`（300） | 10,000 字符 | 高精细度复杂矢量图（SVG） |
| `recraftv4_1_utility` | `recraftv4_1_utility_raster` | 2026-05 | V4.1 Utility | Raster 1K | `$0.035`（35） | 10,000 字符 | 平光、正面视角、可控构图，适合电商商品图与 Mockup |
| `recraftv4_1_utility_vector` | — | 2026-05 | V4.1 Utility | Vector SVG | `$0.08`（80） | 10,000 字符 | 简洁规整的实用型矢量图形 |
| `recraftv4_1_utility_pro` | `recraftv4_1_utility_pro_raster` | 2026-05 | V4.1 Utility Pro | Raster 2K | `$0.21`（210） | 10,000 字符 | 2K 印刷/电商级平光商品与样机图 |
| `recraftv4_1_utility_pro_vector` | — | 2026-05 | V4.1 Utility Pro | Vector SVG | `$0.30`（300） | 10,000 字符 | 2K 级实用型精细矢量 |
| `recraftv4_styles` | `recraftv4_styles_raster` | 2026-08 | V4 Styles | Raster 1K | `$0.035`（35） | 10,000 字符 | **必传风格**（1–10 参考图无训练直出），品牌视觉高度一致 |
| `recraftv4_styles_vector` | — | 2026-08 | V4 Styles | Vector SVG | `$0.05`（50） | 10,000 字符 | 低价风格一致性 SVG 矢量系列 |
| `recraftv4_styles_pro` | `recraftv4_styles_pro_raster` | 2026-08 | V4 Styles Pro | Raster 2K | `$0.10`（100） | 10,000 字符 | 2K 风格一致性光栅输出 |
| `recraftv4_styles_pro_vector` | — | 2026-08 | V4 Styles Pro | Vector SVG | `$0.12`（120） | 10,000 字符 | 2K 级高精风格一致性 SVG |
| `recraftv4` | `recraftv4_raster` | 2026-02 | V4 | Raster 1K | `$0.04`（40） | 10,000 字符 | 底层重构初代 V4，强调设计品味与非“AI 塑料感”构图 |
| `recraftv4_vector` | — | 2026-02 | V4 | Vector SVG | `$0.08`（80） | 10,000 字符 | V4 矢量版 |
| `recraftv4_pro` | `recraftv4_pro_raster` | 2026-02 | V4 Pro | Raster 2K | `$0.25`（250） | 10,000 字符 | V4 2K 专业版 |
| `recraftv4_pro_vector` | — | 2026-02 | V4 Pro | Vector SVG | `$0.30`（300） | 10,000 字符 | V4 2K 专业矢量版 |
| `recraftv3` | `recraftv3_raster` | 2024-10 | V3 *(前代)* | Raster 1K | `$0.04`（40） | 1,000 字符 | **V3 系列唯一支持** `inpaint`/`outpaint`/`replaceBackground`/`generateBackground`、`text_layout` 与完整 `controls` |
| `recraftv3_vector` | — | 2024-10 | V3 *(前代)* | Vector SVG | `$0.08`（80） | 1,000 字符 | 支持 V3 全部编辑/文本定位能力的 SVG 版本 |
| `recraftv2` | `recraftv2_raster` | 2024-02 | V2 *(前代)* | Raster 1K | `$0.022`（22） | 1,000 字符 | 低成本经典风格模型（⚠️ **官方警告：V2 文字渲染不可靠，含文字画面须用 V3+**；早期别名 `recraft20b` 已移除） |
| `recraftv2_vector` | — | 2024-02 | V2 *(前代)* | Vector SVG | `$0.044`（44） | 1,000 字符 | 最便宜的 SVG 与 **Icon 图标专长**模型（`Icon` 预置风格仅 V2 Vector 支持；**同样不适合渲染文字**） |

### 12.2.2 V4 / V4.1 系列与 V3 / V2 重大参数差异矩阵

> **核心变更结论（务必注意！）**：
> 1. **预置 `style` 参数在 V4 / V4.1 全系被移除**（注：官方 `endpoints.md` 参数表第 138 行将 `style` 兼容范围误标为 `All models except V4.1 Flash V2`，实为笔误）：V4 / V4.1 / V4 Styles 均不接受预置命名风格（如 `"Photorealism"` / `"Illustration"`），风格控制改为 **纯自然语言提示词** 或 **基于 1–10 张参考图的自定义风格（`style_id` / `style_reference_urls` / `style_references` + `style_match`）**。
> 2. **旧版 `substyle` 参数已从公开规范废弃**：早期 V2/V3 采用蛇形底类 `style`（`realistic_image` / `digital_illustration` / `vector_illustration` / `logo_raster`）+ `substyle`（如 `hdr`、`pixel_art`）双层结构（目前后端仍为 ComfyUI V3 节点等旧插件保留了未公开兼容，`logo_raster` 即对应现行 V3 的 5 种 *Emblem* 徽章风格），2026 现行文档与 OpenAPI 已统一合并为单一扁平化的 `style` 预置名称字符串（如直接传 `"style": "Pixel art"`、`"style": "HDR"`），不再公开 `substyle` 字段；V4 / V4.1 全系严禁传 `style`、`substyle` 与 `negative_prompt`。
> 3. **编辑端点代际隔离**：`inpaint`、`outpaint`、`replaceBackground`、`generateBackground` 目前**仅支持 `recraftv3` / `recraftv3_vector`**；`imageToImage` 支持 V3、V4、V4.1（不含 Flash V2、V4 Styles 与 V2），且所有编辑端点均不支持直传 `style_reference_urls` / `style_references`。

| 参数 / 能力 | V4.1 Flash V2 | V4.1 / V4.1 Utility / V4 | V4 Styles | V3 (`recraftv3*`) | V2 (`recraftv2*`) |
| - | - | - | - | - | - |
| `prompt` 长度上限 | 10,000 字符 | 10,000 字符 | 10,000 字符 | 1,000 字符 | 1,000 字符 |
| `n` / `size` / `random_seed` / `response_format` / `image_format` / `zdr` | 支持 | 支持 | 支持 | 支持 | 支持 |
| `controls.colors` / `controls.background_color` | 支持 | 支持 | 支持 | 支持 | 支持 |
| `style_id` / `style_reference_urls` / `style_references` | **不支持** | 支持（可选） | **支持（二选一必填）** | 支持（可选） | 支持（可选） |
| `style_match` | **不支持** | `flexible`（默认）/ `precise` | `flexible`（默认）/ `precise` | 仅 `regular` | 仅 `regular` |
| 预置命名 `style`（如 `Photorealism` / `Icon`） | **不支持** | **不支持（改用纯提示词）** | **不支持** | 支持 | 支持（`Icon` 仅 V2 Vector） |
| `negative_prompt` | **不支持** | **不支持** | **不支持** | 支持 | 支持 |
| `text_layout`（文字坐标精确排版） | **不支持** | **不支持** | **不支持** | **仅 V3 支持** | **不支持** |
| `controls.artistic_level`（0–5）/ `controls.no_text` | **不支持** | **不支持** | **不支持** | **仅 V3 支持** | **不支持** |
| `POST /v1/images/imageToImage` | 不支持 | 支持（默认 `recraftv4_1`，图生图不支持 V4 风格） | 不支持 | 支持（支持 V3 风格与负向词） | 不支持 |
| `inpaint` / `outpaint` / `replaceBackground` / `generateBackground` | 不支持 | 不支持 | 不支持 | **仅 V3 支持** | 不支持 |

---

## 12.3 全量接口端点与参数详表

### 12.3.1 全部 22 个官方 API 端点总览

| 分类 | HTTP Method & Path | Content-Type | 适用模型 | 响应结构 | 官方定价（USD / Units） |
| - | - | - | - | - | - |
| **文生图** | `POST /v1/images/generations` | JSON / Multipart | 全部 21 款模型（默认 `recraftv4_1`；带风格参考默认 `recraftv4_styles`；带 V2/V3 预置 `style` 回退至 V3/V2） | `GenerateImageResponse`（`data[]`） | 按模型（`$0.007`–`$0.30`） |
| **文生图（限光栅）** | `POST /v1/images/generations/raster` | JSON / Multipart | 仅光栅模型（服务端拒绝 `_vector` 模型及矢量风格） | `GenerateImageResponse`（`data[]`） | 同上 |
| **文生图（限矢量）** | `POST /v1/images/generations/vector` | JSON / Multipart | 仅 `_vector` 模型（服务端拒绝光栅模型、光栅风格**及 `WxH` 像素尺寸**） | `GenerateImageResponse`（`data[]`） | 同上 |
| **图生图** | `POST /v1/images/imageToImage` | JSON / Multipart | V3 / V4 / V4.1（不含 Flash V2、V4 Styles、V2；默认 `recraftv4_1`） | `GenerateImageResponse`（`data[]`） | 按模型（官方 `pricing.md` 仅列 V3 `$0.04`/`$0.08`，`endpoints.md` 标明 `per model`：默认 `recraftv4_1` `$0.035`，其余见 12.2.1） |
| **局部重绘** | `POST /v1/images/inpaint` | JSON / Multipart | 仅 `recraftv3`、`recraftv3_vector`（默认 `recraftv3`） | `GenerateImageResponse`（`data[]`） | `$0.04` / `$0.08` |
| **扩图外绘** | `POST /v1/images/outpaint` | JSON / Multipart | 仅 `recraftv3`、`recraftv3_vector`（默认 `recraftv3`） | `GenerateImageResponse`（`data[]`） | `$0.04` / `$0.08` |
| **自动换背景** | `POST /v1/images/replaceBackground` | JSON / Multipart | 仅 `recraftv3`、`recraftv3_vector`（默认 `recraftv3`） | `GenerateImageResponse`（`data[]`） | `$0.04` / `$0.08` |
| **蒙版生成背景** | `POST /v1/images/generateBackground` | JSON / Multipart | 仅 `recraftv3`、`recraftv3_vector`（默认 `recraftv3`） | `GenerateImageResponse`（`data[]`） | `$0.04` / `$0.08` |
| **图像变体（Remix）** | `POST /v1/images/variateImage` | JSON / Multipart | 可选 `model`（控制输出光栅或 SVG 矢量，默认光栅） | `GenerateImageResponse`（`data[]`） | 官方统一标价 `$0.04`（40；`n>1` 或指定特定 `model` 以响应 `credits` 实扣为准） |
| **区域擦除** | `POST /v1/images/eraseRegion` | JSON / Multipart | 无 `model` 参数 | **`ProcessImageResponse`（单图 `image`）** | `$0.002`（2） |
| **位图转 SVG 矢量** | `POST /v1/images/vectorize` | JSON / Multipart | 无 `model` 参数（`version: v1 \| v1_pro`） | **`ProcessImageResponse`（单图 `image`）** | `$0.01`（`v1`） / `$0.04`（`v1_pro`） |
| **智能抠图去背景** | `POST /v1/images/removeBackground` | JSON / Multipart | 无 `model` 参数（支持 SVG 输入输出 SVG） | **`ProcessImageResponse`（单图 `image`）** | `$0.01`（10） |
| **清晰超分** | `POST /v1/images/crispUpscale` | JSON / Multipart | 无 `model` 参数（最小边放宽至 32 px） | **`ProcessImageResponse`（单图 `image`）** | `$0.004`（4） |
| **创意超分** | `POST /v1/images/creativeUpscale` | JSON / Multipart | 无 `model` 参数（重绘细节与人脸） | **`ProcessImageResponse`（单图 `image`）** | `$0.25`（250） |
| **V4.1 Pro 细节增强** | `POST /v1/images/enhance` | JSON / Multipart | 固定内部使用 Recraft V4.1 Pro 重渲染（无 `model`） | **`ProcessImageResponse`（单图 `image`）** | `$0.21`（210） |
| **创建自定义风格** | `POST /v1/styles` | JSON / Multipart | 除 Flash V2 外全模型（默认 `recraftv4_styles`） | `CreateStyleResponse`（`{"id", "style", "creation_time", "is_private", "credits"}`） | `$0.005`（5） |
| **列出自定义风格** | `GET /v1/styles` | — | — | `{"styles": [Style...]}` | 免费 |
| **查询单个风格** | `GET /v1/styles/{style_id}` | — | — | `Style` | 免费 |
| **删除自定义风格** | `DELETE /v1/styles/{style_id}` | — | — | `{}` | 免费 |
| **列出基础内置风格** | `GET /v1/styles/basic` | — | — | `{"styles": [BasicStyle...]}` | 免费 |
| **提示词扩写增强** | `POST /v1/prompts/enhance` | JSON | 无 `model` 参数（输入上限 2,000 字符） | `{"enhanced_prompt": "..."}` *(不含 `credits`)* | `$0.01`（10） |
| **查询当前用户与余额** | `GET /v1/users/me` | — | — | `User`（`id`、`credits` 必填；`email`、`name` 可选） | 免费 |

> **Multipart 文件字段名对照（文档 vs OpenAPI vs 开源生态实证）**：
> - `imageToImage` / `inpaint` / `outpaint` / `replaceBackground` / `generateBackground` / `eraseRegion` / `variateImage`：JSON 用 `image_url`（及 `mask_url`），Multipart 统一用 `image`（及 `mask`）。
> - `vectorize` / `removeBackground` / `crispUpscale` / `creativeUpscale` / `enhance`：JSON 用 `image_url`；官方文档与 cURL/Python 示例统一写为 **`file`**，而 `openapi.json` 与 `external-api.yaml` 两套规范及官方/社区开源组件（`ComfyUI` 内置节点、`ComfyUI-RecraftAI`、归档版 `mcp-recraft-server`）均传 **`image`**（服务端单图 Multipart 解析兼容两者；手写 Multipart 建议按现行文档用 `file`，或优先走 JSON `image_url` 彻底规避分歧）。
> - `POST /v1/styles`：JSON 用 `image_urls[]`，官方文档 Multipart 表名写 `files`、示例用 `file1`（服务端兼容任意文件 part 字段名；两份 OpenAPI Schema 均定义为 `images`）。
> - `POST /v1/images/generations` 附带风格参考：JSON 用 `style_reference_urls[]`，Multipart 用 `style_references`（可重复传多个同名字段，服务端同样兼容任意文件 part 字段名）。

---

### 12.3.2 文生图端点全量参数：`POST /v1/images/generations`（含 `/raster`、`/vector`）

| 参数名 | 类型 | 必填 | 默认值 | 兼容模型 | 详细说明与约束 |
| - | - | - | - | - | - |
| `prompt` | string | **是** | — | 全部 | 生成提示词。V4/V4.1 全系最长 **10,000** 字符；V2/V3 最长 **1,000** 字符 |
| `model` | string | 否 | `recraftv4_1`（带风格参考图时默认 `recraftv4_styles`；带 V2/V3 预置 `style` 时回退 V3/V2） | 全部 | 见 12.2.1 节 21 个主模型及 11 个 `_raster` 别名。**注意**：仅传 `style_id` 时**不会**自动改为 `recraftv4_styles`，建议始终显式传 `model` |
| `n` | integer | 否 | `1` | 全部 | 单次生成张数，范围 **`1`–`6`** |
| `size` | string | 否 | 自动（依提示词推断） | 全部 | 支持 `w:h` 宽高比（推荐，通用 14 种）或精确 `WxH`（必须精确命中模型专属像素表，见 12.3.3 节；否则返回 `400`）。矢量模型**仅接受 `w:h`** |
| `style` | string | 否 | 当 `style`、`style_id` 与风格参考图**均未提供**时：V3 默认 `Recraft V3 Raw`；V2 默认 `Photorealism`；矢量默认 `Vector art` | **仅 V2 / V3** | 预置精选风格名（完整列表见 12.3.4 节）。不可与 `style_id` 或风格参考图同时传；V4 / V4.1 / V4 Styles 均不支持（`endpoints.md` 参数表误标兼容范围） |
| `style_id` | UUID | 否 | `null` | 除 Flash V2 外全系 | 复用已有自定义风格（来自 `POST /v1/styles` 或 Web 端自有/公开/受邀共享风格）。**必须与创建该风格时绑定的 `model` 一致**；V4 Styles 必传 `style_id` 或风格参考图之一。*社区避坑：若引用 Web 端公开库中的矢量风格 ID 调用通用 `/generations`，将返回 SVG 数据，纯位图管线请调 `/generations/raster` 或先检查响应 `Content-Type`* |
| `style_reference_urls` | string[] | 否 | `null` | 除 Flash V2 外全系（JSON） | 1–10 个参考图 URL 或 `data:image/...;base64,...`（PNG/JPG/WEBP，总 ≤ 64 MB）。服务端自动创建私有风格并应用，响应返回 `style_id` 供复用；额外收取 `$0.005`（5 units）。不可与 `style_id` 或 `zdr: true` 同传 |
| `style_references` | binary[] | 否 | `null` | 除 Flash V2 外全系（Multipart） | `style_reference_urls` 的 Multipart 文件上传版（服务端亦兼容任意文件 part 字段名） |
| `style_match` | string | 否 | 沿用风格存储值（V4/V4.1 默认 `flexible`；V2/V3 为 `regular`） | 除 Flash V2 外全系 | 覆盖本次请求的风格贴合度。V4/V4.1 允许 `flexible`（保留氛围与创作自由度）或 `precise`（严格复刻技法、构图、色彩与光影）；V2/V3 仅允许 `regular`（⚠️ **字段名避坑**：生成端点使用 **`style_match`**，而创建风格端点 `POST /v1/styles` 中对应字段名为 **`match`**） |
| `negative_prompt` | string | 否 | `null` | **仅 V2 / V3** | 负向提示词（描述不希望出现的元素） |
| `text_layout` | object[] | 否 | `null` | **仅 V3** | 精确文字排版数组：`[{"text": "WORD", "bbox": [[x1,y1],[x2,y2],[x3,y3],[x4,y4]]}]`。详见 12.3.5 节 |
| `controls` | object | 否 | `null` | 全部（部分字段仅 V3） | 包含 `colors`、`background_color`（全系支持）及 `artistic_level`、`no_text`（仅 V3）。详见 12.3.5 节 |
| `random_seed` | integer (uint32) | 否 | 随机 | 全部 | 随机种子，用于复现结果 |
| `response_format` | string | 否 | `url` | 全部 | `url`（临时签名下载链接，约 24h）、`b64_json`（JSON 内联 Base64）、`multipart`（`multipart/form-data` 原生二进制流，延迟最低） |
| `image_format` | string | 否 | `webp` | 全部光栅模型 | 光栅输出格式：**仅限 `webp`（默认，无损 WebP）或 `png`**（⚠️ **不支持输出 `jpg`/`jpeg`**，传 `jpg` 会报 `400`；官方 `styles.md` 称可生成 JPG 系与输入格式混写的笔误）。矢量模型始终输出 SVG，忽略此字段 |
| `zdr` | boolean | 否 | 沿用账号默认（未开启全局 ZDR 时为 `false`） | 全部 | 开启零数据留存（不可与 `style_reference_urls`/`style_references` 并用；若账号开启了全局默认 ZDR，传风格参考图时须显式传 `zdr: false`） |
| `upscale` *(OpenAPI 级)* | string | 否 | `null` | OpenAPI `GenerateImageRequestBase` | 枚举：`upscale4mp`、`upscale16mp`（官方两套 OpenAPI 规范 `openapi.json` 与 `external-api.yaml` 均定义的可选直出超分模式） |

---

### 12.3.3 全系 `size` 尺寸与比例完整枚举表

> 当不传 `size` 时，Recraft 根据 `prompt` 自动选型。官方推荐优先传 `w:h` 比例字符串；若传精确像素 `WxH`，**必须严格匹配对应模型档位**，跨档位传值会被服务端以 `400` 拒绝。

| 通用比例 `w:h`（全模型支持；`_vector` 仅支持此列） | 1K 模型（`recraftv4_1`, `v4_1_utility`, `v4_1_flash_v2`, `v4`, `v4_styles`） | 2K Pro 模型（`v4_1_pro`, `v4_1_utility_pro`, `v4_pro`, `v4_styles_pro`） | V2 / V3 模型（`recraftv2`, `recraftv3`） |
| - | - | - | - |
| `1:1` | `1024x1024` | `2048x2048` | `1024x1024` |
| `2:1` | `1536x768` | `3072x1536` | `2048x1024` |
| `1:2` | `768x1536` | `1536x3072` | `1024x2048` |
| `3:2` | `1280x832` | `2560x1664` | `1536x1024` |
| `2:3` | `832x1280` | `1664x2560` | `1024x1536` |
| `4:3` | `1216x896` | `2432x1792` | `1365x1024` |
| `3:4` | `896x1216` | `1792x2432` | `1024x1365` |
| `5:4` | `1152x896` | `2304x1792` | `1280x1024` |
| `4:5` | `896x1152` | `1792x2304` | `1024x1280` |
| `6:10` | `832x1344` | `1664x2688` | `1024x1707` *(OpenAPI 亦列有横向 `1707x1024`)* |
| `14:10` | `1280x896` | `2560x1792` | `1434x1024` |
| `10:14` | `896x1280` | `1792x2560` | `1024x1434` |
| `16:9` | `1344x768` | `2688x1536` | `1820x1024` |
| `9:16` | `768x1344` | `1536x2688` | `1024x1820` |

---

### 12.3.4 预置精选风格枚举（`style`，仅 V2 / V3）

> V4 / V4.1 不支持以下预置风格名，请改为在 `prompt` 中直接描述视觉风格或使用自定义 `style_id`。以下全部为当前官方 `styles.md` 发布的完整名称（区分大小写/空格）：

- **Recraft V3（共 66 个，默认：`Recraft V3 Raw`）**：
  - *Raw（默认，1 个）*：`Recraft V3 Raw` *(注：官方 `styles.md` 正文第 69/109 行点名支持，但底部汇总列表漏列，构建下拉框/白名单时切勿遗漏)*
  - *Photorealistic*（21 个）：`Photorealism`, `Enterprise`, `Natural light`, `Studio photo`, `HDR`, `Hard flash`, `Motion blur`, `Black & white`, `Evening light`, `Faded Nostalgia`, `Forest life`, `Mystic Naturalism`, `Natural Tones`, `Organic Calm`, `Real-Life Glow`, `Retro Realism`, `Retro Snapshot`, `Urban Drama`, `Village Realism`, `Warm Folk`, `Product photo`
  - *Illustration*（39 个）：`Illustration`, `Hand-drawn`, `Grain`, `Bold Sketch`, `Pencil sketch`, `Retro Pop`, `Clay`, `Risograph`, `Color engraving`, `Pixel art`, `Antiquarian`, `Bold fantasy`, `Child book`, `Cover`, `Crosshatch`, `Digital engraving`, `Expressionism`, `Freehand details`, `Grain 2.0`, `Graphic intensity`, `Hard Comics`, `Long shadow`, `Modern Folk`, `Multicolor`, `Neon Calm`, `Noir`, `Nostalgic pastel`, `Outline details`, `Pastel gradient`, `Pastel sketch`, `Pop art`, `Pop renaissance`, `Street art`, `Tablet sketch`, `Urban Glow`, `Urban sketching`, `Young adult book`, `Young adult book 2`, `Seamless Digital`
  - *Emblem*（5 个）：`Prestige Emblem`, `Pop Graphic`, `Stamp`, `Punk Graphic`, `Vintage Emblem`
- **Recraft V3 Vector（默认：`Vector art`）**：
  - *Vector*（23 个）：`Vector art`, `Line art`, `Linocut`, `Color blobs`, `Engraving`, `Bold stroke`, `Chemistry`, `Colored stencil`, `Cosmics`, `Cutout`, `Depressive`, `Editorial`, `Emotional flat`, `Marker outline`, `Mosaic`, `Naivector`, `Roundish flat`, `Segmented Colors`, `Sharp contrast`, `Thin`, `Vector Photo`, `Vivid shapes`, `Seamless Vector`
- **Recraft V2（默认：`Photorealism`）**：
  - *Photorealistic*（9 个）：`Photorealism`, `Enterprise`, `Natural light`, `Studio photo`, `HDR`, `Hard flash`, `Motion blur`, `Black & white`, `Product photo`
  - *Illustration*（18 个）：`Illustration`, `3D render`, `Glow`, `Watercolor`, `Hand-drawn`, `Kawaii`, `Grain`, `Bold Sketch`, `Pencil sketch`, `Retro Pop`, `Clay`, `Risograph`, `Psychedelic`, `Seamless Digital`, `Color engraving`, `Pixel art`, `80's`, `Voxel art`
- **Recraft V2 Vector（默认：`Vector art`）**：
  - *Vector*（10 个）：`Vector art`, `Line art`, `Linocut`, `Cartoon`, `Flat 2.0`, `Color blobs`, `Vector Kawaii`, `Doodle Line art`, `Seamless Vector`, `Engraving`
  - *Icon*（11 个，**仅 V2 Vector 支持**）：`Icon`, `Outline`, `Pictogram`, `Colored outline`, `Doodle`, `Colored shape`, `Gradient outline`, `Offset doodle`, `Gradient shape`, `Broken line`, `Offset fill`

---

### 12.3.5 `controls` 与 `text_layout` 复合结构详表

#### `controls`（`UserControls`）

| 子字段 | 类型 | 兼容模型 | 说明 |
| - | - | - | - |
| `colors` | `ImageColor[]`（最多 10 项） | 全部模型 | 偏好调色板。每项结构：`{"rgb": [R, G, B], "weight": 0.0–1.0, "std": [number...]}`。`rgb` 必填（0–255 整数三元组）；`weight` 可选，但要么**全部元素都设置**、要么**全都不设置**，且总和 `≤ 1.0`；`std` 为 OpenAPI `ImageColor` 可选标准差数组 |
| `background_color` | `ImageColor` | 全部模型 | 期望背景色，如 `{"rgb": [255, 255, 255]}` |
| `artistic_level` | integer (`0`–`5`) | **仅 V3** | 艺术表现力等级：`0` 静态克制、直视镜头；`5` 高度动感与创意夸张 |
| `no_text` | boolean | **仅 V3** | `true` 时避免自动嵌入文字排版（*注：官方建议排除文字等不需要元素时在 V2/V3 优先配合 `negative_prompt`*） |

#### `text_layout`（`TextLayoutItem[]`，仅 V3 / V3 Vector）

| 子字段 | 类型 | 必填 | 说明 |
| - | - | - | - |
| `text` | string | **是** | **单个词，严禁含空格或任何小写拉丁字母 `a`–`z`**（多词需拆成多个 item）。仅允许以下字符集，传入其他字符将触发 `400` 校验报错：<br>标点数字：`! " # $ % & ' ( ) * + , - . / 0-9 : ; < > ? @ _ { }`<br>拉丁大写：`A-Z`、`Ø Đ Ħ Ł Ŋ Ŧ`、`ß ẞ`<br>希腊/西里尔部分大写：`Α Β Ε Ζ Η Ι Κ Μ Ν Ο Ρ Τ Υ Χ`、`І`、`А В Е К М Н О Р С Т У Х`<br>⚠️ **官方示例勘误**：官方 `endpoints.md` 底部示例误写含小写的 `"text": "Recraft"` 且未传 `"model"`，直接照抄会因非法小写字符报错；须如 `models/recraft-v3.md` 改为全大写 `"RECRAFT"` 并显式传 `"model": "recraftv3"` |
| `bbox` | `[[x,y], [x,y], [x,y], [x,y]]` | **是** | 严格 4 个顶点的四边形坐标，相对画布归一化：`(0,0)` 为左上角，`(1,1)` 为右下角；允许超出 `[0,1]` 表示裁切出画 |

---

### 12.3.6 图像编辑与变体端点逐个参数表

> **OpenAPI Codegen `required` 与编辑端点通用限制提醒**：
> 1. 在文档站 `openapi.json` 中，全部 **12 个单图输入端点**（本节 7 个编辑/变体端点 + 12.3.7 节 5 个后处理端点）的内联 `allOf` `application/json` 请求 Schema 均**漏标**了 `image_url`、`mask_url` 及 `imageToImage.strength` 的 `required` 属性；而在 `openapi.json` 与 `external-api.yaml` **两套规范的 `multipart/form-data` Schema 中，这 12 个端点的 `image` 与 `mask` 同样均漏标了 `required`**，服务端运行时均严格校验必填。
> 2. **风格参考图不支持直传编辑端点**：本节全部图像编辑端点**均不支持 `style_reference_urls` / `style_references`**；在 V3 编辑端点中如需应用自定义风格，必须先调用 `POST /v1/styles` 创建 V3 风格后传入 `style_id`（`imageToImage` 在 V4 / V4.1 模型下不支持任何风格参数）。

#### ① `POST /v1/images/imageToImage`（图生图）
- **适用模型**：Recraft V3 / V4 / V4.1（含 `_vector` / `_pro` / `_utility`；**不支持** V4.1 Flash V2、V4 Styles 与 V2）；默认 `recraftv4_1`。
- **支持输入格式**：PNG / JPG / WEBP / SVG。

| 参数 | 类型 / 必填 | 默认值 | 说明 |
| - | - | - | - |
| `image_url` / `image` | string / file（**必填**） | — | JSON 用 `image_url`（URL 或 data URL），Multipart 用 `image`（注：`openapi.json` 的 JSON `allOf` Schema 漏标 `required`） |
| `prompt` | string（**必填**） | — | 修改指令（V4/V4.1 上限 10,000 字符，V3 上限 1,000 字符） |
| `strength` | number（**必填**） | — | 变化强度 `0`–`1`：`0` 几乎与原图一致，`1` 与原图差异最大（注：`openapi.json` 的 JSON `allOf` Schema 漏标 `required`） |
| `model` | string | `recraftv4_1` | V3 / V4 / V4.1 模型名 |
| `n` | integer | `1` | 生成张数 `1`–`6` |
| `random_seed` | integer (uint32) | 随机 | 随机种子 |
| `controls` | object | `null` | `colors`、`background_color`（V3 另支持 `artistic_level`、`no_text`） |
| `response_format` / `image_format` / `zdr` | 同文生图 | `url` / `webp` / `false` | 输出传输格式、文件格式与零数据留存 |
| `style` / `style_id` / `style_match` / `negative_prompt` / `text_layout` | 仅 **V3** 支持 | `null` | **注意**：图生图不支持 V4/V4.1 风格，`style_match` 在此端点仅可为 `regular` |

#### ② `POST /v1/images/inpaint`（局部重绘）
- **适用模型**：仅 `recraftv3`（默认，`$0.04`）、`recraftv3_vector`（`$0.08`）。
- **必填**：`image_url`（或 Multipart `image`，支持 PNG/JPG/WEBP/SVG）、`mask_url`（或 Multipart `mask`，灰度 PNG/JPG/WEBP，白=重绘、黑=保留）、`prompt`（≤ 1,000 字符）。
- **可选**：`model`, `n`（1–6）, `style`（V3 预置）, `style_id`（V3 自定义）, `style_match`（仅 `regular`）, `negative_prompt`, `text_layout`, `controls`, `random_seed`, `response_format`, `image_format`, `zdr`。

#### ③ `POST /v1/images/outpaint`（扩图外绘）
- **适用模型**：仅 `recraftv3`（默认，`$0.04`）、`recraftv3_vector`（`$0.08`）。
- **必填**：`image_url`/`image`、`prompt`（≤ 1,000 字符），且**至少指定以下扩展参数之一**：
  - `size`（string）：目标画布比例或精确 `WxH`，原图置于其中（**不可**与 `expand_*` 同时传）
  - `expand_left` / `expand_right` / `expand_top` / `expand_bottom`（uint32，0–4096）：各边扩展像素数（**不可**与 `size` 同时传）
  - `zoom_out_percentage`（number，默认 `0`，范围 `[0, 100)`）：先将原图缩小再向外补全，可单独使用或与 `size` / `expand_*` 组合；最终输出任一边不得超过 `4096 px`
- **可选**：`model`, `n`（1–6）, `style`, `style_id`, `style_match`, `negative_prompt`, `text_layout`, `controls`, `random_seed`, `response_format`, `image_format`, `zdr`。

#### ④ `POST /v1/images/replaceBackground`（自动检测前景并换背景）
- **适用模型**：仅 `recraftv3`（默认，`$0.04`）、`recraftv3_vector`（`$0.08`）。
- **必填**：`image_url`/`image`（PNG/JPG/WEBP/SVG）、`prompt`（新背景描述，≤ 1,000 字符）。
- **可选**：`model`, `n`（1–6）, `style`, `style_id`, `style_match`, `negative_prompt`, `text_layout`, `controls`, `random_seed`, `response_format`, `image_format`, `zdr`。

#### ⑤ `POST /v1/images/generateBackground`（按蒙版生成背景）
- **适用模型**：仅 `recraftv3`（默认，`$0.04`）、`recraftv3_vector`（`$0.08`）。
- **必填**：`image_url`/`image`、`mask_url`/`mask`（白=需要生成的新背景，黑=保留的主体）、`prompt`（≤ 1,000 字符）。
- **可选**：与 `replaceBackground` 完全一致。

#### ⑥ `POST /v1/images/variateImage`（图像变体 / Remix，无需提示词）
- **适用模型与定价**：可选 `model`（用于决定输出光栅或 SVG 矢量，默认光栅；官方 `pricing.md`、`endpoints.md`、`agents.md` 与 `remix.md` 统一标价 **`$0.04`［40 units］**，传入 `n > 1` 或特定 `model` 时以响应 `credits` 实际扣费值为准）。
- **必填**：`image_url`/`image`（PNG/JPG/WEBP/SVG）、`size`（支持跨比例变体；光栅模型支持 `w:h` 或匹配档位的精确 `WxH`，**`_vector` 矢量模型仅支持 `w:h` 宽高比，传精确 `WxH` 会返回 `400`**）。
- **可选**：`model`, `n`（1–6）, `random_seed`, `response_format`, `image_format`（矢量模型忽略）, `zdr`。

#### ⑦ `POST /v1/images/eraseRegion`（无提示词区域擦除）
- **适用模型**：无 `model` 字段；定价 `$0.002`（2 units）/ 次。
- **响应结构特殊点**：返回 **`ProcessImageResponse`**（单图 `image` 对象，而非 `data[]`）！
- **必填**：`image_url`/`image`（支持 PNG/JPG/WEBP/SVG）、`mask_url`/`mask`（仅光栅灰度 PNG/JPG/WEBP，白=擦除、黑=保留）。
- **可选**：`response_format`, `image_format`（光栅输出默认 `webp` / 可选 `png`；**注意**：输入为 SVG 时输出是否保持矢量或按 `image_format` 栅格化，请以响应头 `Content-Type` 与实测结果为准）, `zdr`。

---

### 12.3.7 图像后处理与转换端点逐个参数表（均返回单图 `image` 对象，无 `model` 字段）

#### ⑧ `POST /v1/images/vectorize`（位图转 SVG 矢量）
- **输入**：PNG / JPG / WEBP（JSON `image_url`，Multipart 示例用 `file`；`openapi.json` 与 `external-api.yaml` 的 Multipart Schema 均定义字段名为 `image`）。
- **输出**：始终为 SVG（忽略 `image_format`）。

| 参数 | 类型 | 默认值 | 说明 |
| - | - | - | - |
| `image_url` / `file` | string / file | **必填** | 输入光栅图（256–4096 px，≤ 16 MP，< 20 MB） |
| `version` | string | `v1` | `v1`（标准矢量化，`$0.01`）或 `v1_pro`（Vectorizer Pro，平滑曲线与锐利转角，`$0.04`）。*注：文档站 `openapi.json` 的 `/v1/images/vectorize` JSON 请求 Schema 漏挂了此字段，但服务端 JSON 接口与 `external-api.yaml` 的 `VectorizeImageJSONRequest` 均原生支持* |
| `shape_stacking` | string | `hierarchical` | `hierarchical`（分层堆叠）或 `cut_out`（互不重叠裁切，适合刻字机/丝网印刷） |
| `response_format` / `zdr` | string / bool | `url` / `false` | 传输格式（`url`/`b64_json`/`multipart`）与 ZDR |
| **OpenAPI 高级控制字段** *(见 `external-api.yaml`)* | — | — | `color_reduction` (`"on"\|"off"`), `max_num_colors` (uint32), `strict_color_palette` (`[[r,g,b],...]`), `limit_num_shapes` (`"on"\|"off"`), `max_num_shapes` (uint32), `small_shape_filter` (`"on"\|"off"`), `return_gradients` (`"on"\|"off"`), `svg_compression` (`"on"\|"off"`), `upscale`（继承自 OpenAPI 基类 Schema 的通用字段，对 SVG 矢量输出无实际效果） |

#### ⑨ `POST /v1/images/removeBackground`（抠图去背景）
- **定价**：`$0.01`（10 units）。**支持 PNG / JPG / WEBP / SVG**（SVG 输入自动返回保持可编辑路径的去背 SVG；小于 256 px 的 SVG 自动放大预处理，超出尺寸上限或含不安全元素的 SVG 会被拒绝）。
- **参数**：`image_url` / `file`（必填）、`response_format`（默认 `url`）、`image_format`（`webp`/`png`，SVG 输出忽略）、`zdr`、`upscale`（继承自 OpenAPI 基类 Schema，SVG 输出无实际效果）。

#### ⑩ `POST /v1/images/crispUpscale`（清晰超分，忠实保真）
- **定价**：`$0.004`（4 units）。输入：PNG / JPG / WEBP，最短边放宽至 **`32 px`**（32–4096 px）。
- **参数**：`image_url` / `file`（必填）、`response_format`、`image_format`、`zdr`、`upscale`（继承自 OpenAPI 基类 Schema，该端点本身即执行清晰超分）。

#### ⑪ `POST /v1/images/creativeUpscale`（创意超分，重绘纹理与人脸）
- **定价**：`$0.25`（250 units）。输入：PNG / JPG / WEBP，256–4096 px。
- **参数**：`image_url` / `file`（必填）、`response_format`、`image_format`、`zdr`、`upscale`（继承自 OpenAPI 基类 Schema，该端点本身即执行创意超分）。

#### ⑫ `POST /v1/images/enhance`（细节精修，基于 V4.1 Pro 重渲染）
- **定价**：`$0.21`（210 units）。输入：PNG / JPG / WEBP，256–4096 px（最长边超过 2048 px 会先下采样再增强），按原图纵横比输出 V4.1 Pro 2K 级分辨率。
- **参数**：`image_url` / `file`（必填）、`refinement`（枚举：`moderate` 默认，增加更多生成纹理细节；`subtle` 尽量忠于原图仅锐化）、`response_format`、`image_format`、`zdr`。

---

### 12.3.8 风格管理与辅助端点参数表

#### ⑬ `POST /v1/styles`（创建可复用自定义风格，`$0.005` / 5 units）

| 参数 | 类型 | 默认值 | 兼容模型 | 说明 |
| - | - | - | - | - |
| `image_urls` / `files` *(OpenAPI 标注 `images`)* | string[] / file[] | 必填其一* | 除 Flash V2 外全系 | 1–10 张参考图（PNG/JPG/WEBP，总 ≤ 64 MB，单 < 20 MB）；JSON 用 `image_urls`，官方文档 Multipart 表名写 `files`、示例用 `file1`（服务端兼容任意文件 part 字段名；两份 OpenAPI Schema 均定义为 `images`） |
| `model` | string | `recraftv4_styles` | 除 Flash V2 外全系 | 该风格绑定的目标模型；**后续仅能用于同款模型**（⚠️ 若后续用于 `recraftv4_1` 等模型，创建时必须显式传对应 `model`，不可留空使用默认值） |
| `match` | string | V4/V4.1 默认 `flexible`；V2/V3 为 `regular` | 除 Flash V2 外全系（见 12.2.2 节） | 存入风格的默认匹配度：`flexible` / `precise`（V4/V4.1/V4 Styles）或 `regular`（V2/V3）。**⚠️ 字段名避坑**：`POST /v1/styles` 使用 **`match`**，而 `POST /v1/images/generations` 覆盖匹配度时使用 **`style_match`**，切勿混写！ |
| `image_weights` | number[] | `null` | 除 Flash V2 外全系 | 每张参考图的权重，长度必须与参考图数量一致（注：`endpoints.md` 表内误标 `All models`） |
| `source_styles` | UUID[] | `null` | **仅 V2 / V3** | 混入已有风格 ID（可替代或搭配参考图；所有源风格须为同模型） |
| `source_style_weights` | number[] | `null` | **仅 V2 / V3** | 每个源风格的权重，长度须与 `source_styles` 一致 |
| `prompt` | string | `null` | 除 Flash V2 外全系 | 绑定在风格上的辅助文本提示词（长度上限随 `model`：V4 / V4.1 / V4 Styles 最长 **10,000** 字符；V2 / V3 最长 **1,000** 字符） |
| `palette` | `PaletteSuggest` | `null` | 除 Flash V2 外全系 | 绑定在风格上的调色板：`{"colors": [{"rgb":[r,g,b], "weight":...}], "background_color": {"rgb":[r,g,b]}}`（Multipart 传重复字段 `palette[colors][][rgb][]` 与 **`palette[background_color][rgb][]`**，颜色权重 `weight` 仅 JSON 支持） |
| `style` | `ImageStyle` | 矢量默认 `vector_illustration`；V2/V3 光栅默认 `realistic_image`；V4/V4.1 光栅默认 `any` | 见右侧精确映射 | 基础风格底类（修正 `endpoints.md` 表内 `vector_illustration — All models` 误标）：<br>• `any`：仅 V4 / V4.1 / V4 Styles **光栅**模型<br>• `vector_illustration`：除 Flash V2 外各代 **`*_vector` 矢量**模型（与光栅模型互斥）<br>• `realistic_image` / `digital_illustration`：仅 V2 / V3 **光栅**模型<br>• `icon`：**仅 `recraftv2_vector`**<br>• `logo_raster`：OpenAPI 遗留 V3 徽章光栅底类枚举 |
| `mix_policy` | string | `null` | **仅 V2 / V3** | 多源混合策略：`PaletteMatch` 或 `MaxWeight` |
| `private` *(OpenAPI 级)* | boolean | `true` | 除 Flash V2 外全系 | 是否设为私有风格（文档响应示例固定返回 `is_private: true`） |

*\*注 1（必填与持久化机制）：`files`、`image_urls`、`source_styles`（仅 V2/V3）三者至少提供其一（V4 / V4.1 不支持 `source_styles`，故必传参考图）。风格创建属**无训练/无微调**一次性持久化操作（服务端保存参考风格对象并返回 `id`，不支持 `zdr`；官方 `v4-styles-creation-guide.md` 同一章节内既称“不再触碰原参考图”又称“每次请求后台针对原图跑微调”系文案矛盾，技术实现以 `styles.md` 与 `zero-data-retention.md` 为准），后续生图仅传 `style_id` 即可复用并可正常开启 `zdr: true`。*
*\*注 2（Codegen 避坑）：两份 OpenAPI 的 Multipart `CreateStyleRequest` 均无条件强制 `required: ["images"]`，且 `external-api.yaml` 的 `CreateStyleJSONRequest` 无条件强制 `required: ["image_urls"]`（导致 V2/V3 仅凭 `source_styles` 无图混合创建风格或按文档传 `files` 时生成客户端报错）；而 `openapi.json` 的 JSON 请求体直接继承 `CreateStyleRequestBase`，未将 `image_urls` 列为 `required`。自动生成强类型客户端时需按上述三选一规则手动校准。*

#### ⑭ 风格查询/删除与辅助端点
- `GET /v1/styles`：列出当前账号创建的全部自定义风格，返回 `{"styles": [{"id", "style", "creation_time", "is_private"}]}`。
- `GET /v1/styles/{style_id}`：按 UUID 查询单个风格详情（返回同上 `Style` 对象）。
- `DELETE /v1/styles/{style_id}`：按 UUID 删除自定义风格（返回 `200 OK` `{}`）。
- `GET /v1/styles/basic`：列出基础内置风格及对应 UUID：`{"styles": [{"style_id", "style", "model"}]}`。
- `POST /v1/prompts/enhance`：JSON `{"prompt": "...", "zdr": false}`（输入 ≤ 2,000 字符），返回 `{"enhanced_prompt": "..."}`（**不返回 `credits` 字段**），固定扣费 `$0.01`（10 units）。
- `GET /v1/users/me`：返回当前账号与剩余 API Units（`User` Schema：`id` [UUID] 与 `credits` [integer] 为**必填**字段；`email` 与 `name` 为**可选**字段）。注意团队工作区（Team Workspaces）下仅 **`Workspace admin`** 可管理 API Token，`Workspace billing admin` 仅可管理余额与账单。

---

### 12.3.9 历史 / 开源社区常见遗留参数与组件核实说明

针对社区项目（如 `ComfyUI` 内置节点、`recraft-ai/ComfyUI-RecraftAI`、早期 `recraft-ai/mcp-recraft-server` 等）中常见但已在 2026 年 Recraft 官方文档与 OpenAPI 规范中**移除、归档或变更**的参数与组件：

| 参数 / 组件名称 | 2026 官方最新状态与社区兼容核实 |
| - | - |
| `recraftv4_1_flash` | **已于 2026-11 退役并替换为 `recraftv4_1_flash_v2`**（ComfyUI V4 节点下拉框虽仍展示旧名 `recraftv4_1_flash`，但其底层源码已硬编码映射为 `recraftv4_1_flash_v2`；直调原生 API 必须传 `recraftv4_1_flash_v2`） |
| `recraft20b` | **已统一替换为 `recraftv2`**（旧版 `recraft-ai/ComfyUI-RecraftAI` 仓库仍残留 `recraft20b` 选项，现行 `TransformModel` 枚举已移除） |
| `substyle`（及 `logo_raster`） | **已从公开文档与 OpenAPI 移除，并入扁平化 `style`**。早期 V3 传蛇形底类 `style`（含 `logo_raster`）+ `substyle`（如 `hdr`、`emblem_vintage`），服务端虽仍对 ComfyUI V3 旧节点保留未公开向后兼容，但新接入统一传 Title Case 预置名（如 `"style": "HDR"`、`"style": "Vintage Emblem"`），且 V4/V4.1 全系彻底不支持 |
| `expire` / `block_nsfw` / `calculate_features` | **官方现行 OpenAPI 与文档均不提供这三个字段**（早期归档版 `mcp-recraft-server` 源码曾传 `expire` 布尔值，现已废弃）。URL 过期时间固定由服务端管理（约 24 小时）；安全审核由服务端强制执行（触发返回 `400` `prompt_is_improper`），不提供关闭开关；无特征提取开关 |
| `recraft-ai/mcp-recraft-server` | **本地 npm/TS 开源包已归档弃用**，官方已全面迁移至远程托管 OAuth MCP 端点 `https://mcp.recraft.ai/mcp`（扣减订阅套餐积分而非 API Units） |

---

## 12.4 Recraft 响应格式与错误处理

### 12.4.1 批量生成类响应（`GenerateImageResponse`）
适用于 `generations*`、`imageToImage`、`inpaint`、`outpaint`、`replaceBackground`、`generateBackground`、`variateImage`：

#### 最小请求示例（`POST /v1/images/generations` cURL）

```bash
curl -sS -X POST "https://external.api.recraft.ai/v1/images/generations" \
  -H "Authorization: Bearer $RECRAFT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "recraftv4_1",
    "prompt": "Minimalist Scandinavian ceramic teapot on warm linen table, editorial studio lighting",
    "size": "16:9",
    "image_format": "png",
    "response_format": "url"
  }'
```

#### 响应体示例（标准返回）

```json
{
  "created": 1759140000,
  "credits": 35,
  "data": [
    {
      "image_id": "0e6a1b8c-5b1f-4a8e-9f3a-2c7d4e8b9a10",
      "url": "https://..."
    }
  ]
}
```
- **输出字段切换**：`response_format: "url"`（默认）在 `data[]` 每项返回 `url`；`"b64_json"` 返回 `b64_json`（纯 Base64 字符串，无 `data:` 前缀）。`Image` Schema 中仅 `image_id` 为必填字段；OpenAPI 另声明了兼容可选字段 `revised_prompt`（常规响应不返回，反序列化切勿设为必填）。
- **条件返回顶层 `style_id`**：仅当请求附带 `style_reference_urls` / `style_references` 动态新建风格时，顶层额外返回 `"style_id": "<uuid>"`（此时顶层 `credits` 为图像生成费与建风格费 `5` units 之和，例如 `recraftv4_styles` 单张返回 `credits: 40`）。

### 12.4.2 单图处理类响应（`ProcessImageResponse`）
适用于 **`vectorize`、`removeBackground`、`crispUpscale`、`creativeUpscale`、`enhance` 以及 `eraseRegion`**：

```json
{
  "created": 1759140000,
  "credits": 10,
  "image": {
    "image_id": "0e6a1b8c-5b1f-4a8e-9f3a-2c7d4e8b9a10",
    "url": "https://..."
  }
}
```
> **避坑提示**：读取结果须取 `response["image"]["url"]`（或 `["b64_json"]`），**不是** `response["data"][0]`！

#### 创建风格响应（`CreateStyleResponse`）与辅助端点响应差异
- **`POST /v1/styles`**（返回 `CreateStyleResponse`，继承 `Style` 全部 4 个必填字段并附加必填 `credits`，共 **5 个必填字段**）：
```json
{
  "id": "229b2a75-05e4-4580-85f9-b47ee521a00d",
  "style": "any",
  "creation_time": "2024-01-01T00:00:00Z",
  "is_private": true,
  "credits": 5
}
```
- **`POST /v1/prompts/enhance`**（辅助端点，**不返回 `credits`**）：
```json
{
  "enhanced_prompt": "Minimalist Scandinavian ceramic teapot on a warm natural linen table, soft diffused daylight..."
}
```

### 12.4.3 `response_format: "multipart"` 低延迟响应
- 响应 `Content-Type` 为 `multipart/form-data`：
  1. 名为 `response` 的 JSON part（不含 `Content-ID` 头），顶层结构同上，其中 `data[]`（或 `image`）每项**仅包含 `{"image_id": "<uuid>"}`**（不含 `url` 或 `b64_json`）；
  2. 随后每张图对应一个二进制 part，其名称及 `Content-ID` 头为 `<image_id>`，`Content-Type` 为 `image/webp`、`image/png` 或 `image/svg+xml`。
- 免去二次下载 URL 的往返耗时，是 V4.1 Flash V2 等低延迟场景官方推荐模式。

### 12.4.4 已知错误码（注意混用 `text/plain` 与 `application/json`！）

> 解析非 2xx 响应前**必须先检查 `Content-Type`**，不可直接无条件 `JSON.parse`。

| HTTP 状态 | 触发场景 | 响应格式与 Body 示例 | 是否可重试 |
| - | - | - | - |
| `400` | 参数/尺寸/模型不合法 | `application/json`: `{"code": "invalid_request_parameter", "message": "..."}`（JSON 语法无法解析时返回 `text/plain`） | 否 |
| `400` | API Units 余额不足 | `application/json`: `{"code": "not_enough_credits", "message": ""}` | 否 |
| `400` | 触发内容安全审查 | `application/json`: `{"code": "prompt_is_improper", "message": "..."}` | 否 |
| `401` | Token 缺失或无效 | `text/plain`: `request unauthorized` | 否 |
| `404` | 路径错误（如端点拼写错误） | `text/plain`: `404 page not found` *(注：`openapi.json` 未单列 `404`，仅由 `4XX` 通配兜底)* | 否 |
| `429` | 超过 100图/分 或 5请求/秒 | `application/json`: `{"code": "rate_limit_exceeded", "message": "too many requests, try again later"}`（无 `Retry-After` 头） | **是（指数退避）** |
| `500` | 服务端临时故障 | `text/plain`: `internal error, error_id: <id>` | **是（指数退避）** |

## 12.5 Recraft 官方参考链接
- 总览、快速开始、API 控制台与 AI Agent 速查：[Recraft API Introduction](https://www.recraft.ai/docs/api-reference/introduction) | [Quickstart (`getting-started`)](https://www.recraft.ai/docs/api-reference/getting-started) | [API Portal（Token / 用量 / 工作区权限）](https://www.recraft.ai/docs/api-reference/api-portal) | [Docs Index (`llms.txt`)](https://www.recraft.ai/docs/llms.txt) | [Agents Reference (Markdown)](https://www.recraft.ai/docs/api-reference/agents.md)
- OpenAPI 规范（优先使用 JSON 规范）：[OpenAPI Specification 说明](https://www.recraft.ai/docs/api-reference/swagger) | [Recraft OpenAPI JSON（推荐，20 路径 / 22 操作端点 / 32 模型值 / 含 `ErrorBody`）](https://www.recraft.ai/docs/api-reference/openapi.json) | [Backend OpenAPI YAML（已含 `*JSONRequest`，19 路径 / 21 操作端点 / 30 模型值）](https://external.api.recraft.ai/doc/spec/external-api.yaml) | [Swagger UI](https://external.api.recraft.ai/doc/)
- 端点、风格、输入输出与 ZDR：[Endpoints](https://www.recraft.ai/docs/api-reference/endpoints) | [Styles](https://www.recraft.ai/docs/api-reference/styles) | [V4 Styles Creation Guide](https://www.recraft.ai/docs/v4-styles-creation-guide) | [Image Inputs & Results](https://www.recraft.ai/docs/api-reference/image-inputs-and-results) | [Zero Data Retention](https://www.recraft.ai/docs/api-reference/zero-data-retention) | [Clients & OpenAI SDK](https://www.recraft.ai/docs/api-reference/clients)
- 模型、限流、价格与错误处理：[Models Overview](https://www.recraft.ai/docs/api-reference/models/overview) | [Limits & Sizes](https://www.recraft.ai/docs/api-reference/appendix) | [Pricing](https://www.recraft.ai/docs/api-reference/pricing) | [Error Handling](https://www.recraft.ai/docs/api-reference/error-handling)

---

> [← 返回总目录](./README.md) · 上一章：[11. Replicate 原生](./11-replicate.md) · 下一章：[13. Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md)
