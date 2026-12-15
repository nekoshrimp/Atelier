<a id="zh"></a>

# Atelier · 本地 AI 生图工作台

**[中文](#zh) · [English](#en)**

纯本地运行的多模态 AI 生图工作台。所有 API Key 与图片数据仅保存在本地浏览器，请求由浏览器直连配置的接口地址，不经过任何中间服务器；打开网页填入 Key 即可使用，也可纯静态托管至 Cloudflare Pages、GitHub Pages 或 Vercel。

在线体验：<https://image.nekoapis.com>（不是中转站！和中转站一点关系都没有！）

## 功能特性

- **分层迭代工作流**：同一份提示词与参考图可在同一层同时勾选多个模型并排出图；原地修改提示词或参考图自动在下一层生成新结果，保留上游历史，可随时回看或一键退回初始提示词。
- **独立会话工作区**：左侧每个会话拥有独立的参考图、成品、收藏与对比队列，内置 SHA-256 去重；会话、参考图与模型顺序均支持按住拖拽排序。
- **右侧对比台**：将成品或参考图拖入右侧即可进行 A/B 滑块卷帘、同框切换或并排审图，点击画面直达全屏大图，向最右侧拖出即可移除。
- **逐模型专属参数适配**：OpenAI GPT Image 2.6（SVG / GIF 动图 / `markup` 涂鸦 / 复杂度）、Google Nano Banana 3（8K / 透明底 / 超分 / SVG 分层 / 图层拆解 / 联网检索）、火山方舟 Seedream 5.5（图层拆解 + 内置 OCR）、阿里百炼千问 & 万相、xAI Grok Imagine 2.0、BFL FLUX 3.1 / 2、Recraft V4.1、微软 MAI-Image、MiniMax H3，以及 OpenRouter / fal.ai / Replicate 等均按官方接口独立提供参数面板与前置校验；未收录模型支持直接填写原始 JSON。
- **纯本地存储与备份**：
  - 本站仅开启 CF Web 分析，其余 100% 本地。
  - API Key 仅保存在本地浏览器 `localStorage`，原图与缩略图保存在浏览器 `IndexedDB`，支持一键清空本地所有密钥或导出自动剥离密钥的 `.zip` 整库备份包。
  - 支持中 / EN 双语及亮暗主题（黑曜石暗色 / 暖纸亮色）。

## 渠道与浏览器直连（CORS）速查

请求由浏览器直接发出，内置零计费「测试连接」按钮可预先校验跨域与连通性：

| 渠道协议 | 浏览器官方直连 | 说明 |
| :--- | :--- | :--- |
| **OpenRouter** (`/api/v1/images` & Chat) | 可直连 | 自动拉取模型实时能力与安全透传，支持 SSE 流式与异步作业 |
| **OpenAI** (`Images` & `Responses`) | 可直连 | 含全球及区域数据驻留端点、Azure OpenAI、Google OpenAI 兼容层与 NewAPI 中转 |
| **Google Gemini / Vertex AI** | 可直连 | AI Studio (`generativelanguage`) 与 Vertex AI（`generateContent` / `Interactions` / `predict`） |
| **火山方舟 / BytePlus Seedream** | 可直连 | 国内火山方舟 (`volces.com`) 与海外 BytePlus (`bytepluses.com`)，含按量与 Agent Plan |
| **xAI Grok** | 可直连 | `/v1/images/generations`、纯 JSON `/v1/images/edits`、`deferred` 异步轮询与 `/v1/responses` |
| **阿里百炼 DashScope** | 基本直连 | 原生 `/api/v1` 与专属 MaaS 域名均支持 CORS；仅深圳/乌兰察布结果 OSS 桶未开跨域，同步千问建议选 `b64_json` |
| **fal.ai / Together / DeepInfra** | 可直连 | fal 支持队列轮询与大图自动走 CDN v3 上传 |
| **MiniMax** (`api.minimax.io` / `minimax.cn`) | 建议实测探测 | 国际站与中国站双站隔离，自动分流 H3 `/v1/images/*`（SSE 流式）与旧版 `image-01` |
| **BFL FLUX / Replicate / Recraft / Microsoft MAI** | **需自备反代** | 官方域名未返回 `Access-Control-Allow-Origin` 头，需填入自建反代地址 |

## 说明

本项目由 Gemini 4 生成。仓库内针对各生图厂商的协议适配、参数面板与前置校验均对照各厂商官方文档、线上 OpenAPI 规范与官方 SDK 源码整理生成，配套的 14 家生图协议技术参考手册见 [`docs/image-api/`](./docs/image-api/README.md)（抓取所用的官方原始文档快照因体积过于庞大且涉及第三方文档版权，未随本仓库上传）。由于本人 API Key 有限且日常生图需求有限，项目内存在大量未核验的接口分支与参数组合，未能实测到大部分情况，与线上实际行为可能存在出入。

## 本地运行与部署

环境要求：Node.js 20+

```bash
npm install
npm run dev        # 本地开发预览
npm test           # 运行协议与存储单元测试
npm run build      # TypeScript 类型检查 + 生产构建（输出至 dist/）
```

部署到 Cloudflare Pages：

```bash
npx wrangler pages deploy dist --project-name image --branch main
```

---

<a id="en"></a>

# Atelier · Local AI Image Studio

**[中文](#zh) · [English](#en)**

A pure-local multimodal AI image generation and comparison studio. All API keys and image assets stay strictly in your local browser, and requests connect directly from your browser to your configured API endpoints without passing through any intermediate server. Open the page and enter your key to start, or deploy it as a static site on Cloudflare Pages, GitHub Pages, or Vercel.

Live Demo: <https://image.nekoapis.com> (NOT an API relay! Nothing to do with any API proxy or reseller service!)

## Features

- **Layered Iterative Workflow**: Run the same prompt and reference images across multiple models side-by-side in a single layer. Modifying the prompt or reference images automatically creates a new downstream layer while keeping upstream history intact for review or one-click rollback.
- **Isolated Session Workspaces**: Each session in the left sidebar maintains its own reference images, generated outputs, favorites, and comparison queue with built-in SHA-256 deduplication. Sessions, reference images, and selected models all support press-and-drag reordering.
- **Side-by-Side Comparison Stage**: Drag any generated or reference image into the right stage for A/B split-curtain, overlay toggle, or side-by-side inspection. Click any image to open the full-screen lightbox; drag off the right edge to remove.
- **Per-Model Native Parameter Controls**: Dedicated parameter panels and pre-flight validations aligned with official endpoints for OpenAI GPT Image 2.6 (SVG / animated GIF / `markup` sketch / complexity), Google Nano Banana 3 (8K / transparent background / upscale / layered SVG / layer decomposition / web grounding), Volcengine Seedream 5.5 (layer decomposition + built-in OCR), Alibaba DashScope Qwen & Wan, xAI Grok Imagine 2.0, BFL FLUX 3.1 / 2, Recraft V4.1, Microsoft MAI-Image, MiniMax H3, as well as OpenRouter, fal.ai, and Replicate — plus raw JSON input for unlisted models.
- **Local-Only Storage & Backup**:
  - The hosted demo enables Cloudflare Web Analytics only; everything else runs 100% locally.
  - API keys are stored exclusively in browser `localStorage`, while originals and thumbnails are stored in `IndexedDB`. Supports one-click local key wipe and `.zip` full-library backup exports with API keys automatically stripped.
  - Built-in `中文 / EN` bilingual UI and dark / warm-paper light themes.

## Channels & Browser Direct Connection (CORS)

Requests are issued directly from the browser. Use the built-in zero-cost **Test Connection** button to verify CORS and connectivity beforehand:

| Channel / Protocol | Official Browser CORS | Notes |
| :--- | :--- | :--- |
| **OpenRouter** (`/api/v1/images` & Chat) | Direct | Auto-fetches live model capabilities with safe parameter passthrough, SSE streaming, and async jobs |
| **OpenAI** (`Images` & `Responses`) | Direct | Covers global & regional data-residency endpoints, Azure OpenAI, Google OpenAI-compat, and NewAPI gateways |
| **Google Gemini / Vertex AI** | Direct | AI Studio (`generativelanguage`) and Vertex AI (`generateContent` / `Interactions` / `predict`) |
| **Volcengine / BytePlus Seedream** | Direct | Mainland Volcengine (`volces.com`) and global BytePlus (`bytepluses.com`), pay-as-you-go & Agent Plan |
| **xAI Grok** | Direct | `/v1/images/generations`, pure-JSON `/v1/images/edits`, `deferred` polling, and `/v1/responses` |
| **Alibaba DashScope** | Mostly Direct | Native `/api/v1` and MaaS hosts pass CORS; Shenzhen/Ulanqab result OSS buckets lack CORS (`b64_json` recommended for sync Qwen) |
| **fal.ai / Together / DeepInfra** | Direct | fal queue polling and automatic CDN v3 upload for large reference images |
| **MiniMax** (`api.minimax.io` / `minimax.cn`) | Test Recommended | Isolated global & mainland endpoints; auto-routes H3 `/v1/images/*` (SSE streaming) vs legacy `image-01` |
| **BFL FLUX / Replicate / Recraft / Microsoft MAI** | **Reverse Proxy Required** | Official domains omit `Access-Control-Allow-Origin`; configure your own reverse proxy URL |

## Notes

This project was generated by Gemini 4. Protocol adapters, parameter panels, and pre-flight validations were compiled against each vendor's official documentation, live OpenAPI specifications, and official SDK sources; the accompanying 14-vendor technical protocol reference manual (in Chinese) is available in [`docs/image-api/`](./docs/image-api/README.md) (raw scraped vendor documentation snapshots are excluded from this repository due to file size and third-party documentation copyright). Because I hold only a limited set of API keys and have limited day-to-day image generation needs, many protocol branches and parameter combinations remain unverified against live endpoints and have not been tested across most scenarios, so actual upstream behavior may differ.

## Local Development & Deployment

Requires Node.js 20+:

```bash
npm install
npm run dev        # Start local dev server
npm test           # Run protocol & storage unit tests
npm run build      # TypeScript typecheck + production bundle (outputs to dist/)
```

Deploy to Cloudflare Pages:

```bash
npx wrangler pages deploy dist --project-name image --branch main
```

## License

[Apache-2.0](./LICENSE)
