# 14 家主流生图 API 厂商与协议技术参考手册（分册索引）

> [← 返回项目首页](../../README.md)  
> **文档核对截至时间**：**`2026-12-15 11:58 UTC`**  
> **覆盖范围**：整理汇总 **14 家主流生图 API 厂商与通用协议（1–14）** + 全局速查与工程避坑参考（各分册末尾均附官方公开文档直达链接）。  
> **说明**：本手册由 **Gemini 4** 对照各厂商官方文档、线上 OpenAPI / Discovery 规范及官方 SDK 源码整理生成，与 `src/protocols/` 内的章节注释一一对应（抓取所用的官方原始文档快照因体积过于庞大且涉及第三方文档版权，未随本仓库上传；各分册末尾已附齐对应的官方原文链接）。由于本人 API Key 有限且日常生图需求有限，大量接口分支与参数组合未经真机核验，未能实测到大部分情况，与线上实际行为可能存在出入。

## 分册总览

| # | 分册文档 | 分类 | 2026-12 关键状态 | 主要小节 | 行数 |
| :---: | :--- | :--- | :--- | :---: | :---: |
| **0** | [0. 全局速查总表与 2026 关键避坑预警](./00-overview.md) | 全局总览 | 14 家协议速查与避坑参考 | 2 节 | 46 |
| **1** | [1. OpenAI / NewAPI 标准 Images](./01-openai-newapi.md) | OpenAI / 聚合标准 | 现役主力（GPT-Image-2.6） | 7 节 | 508 |
| **2** | [2. OpenRouter 图片接口](./02-openrouter.md) | 聚合网关 | 现役主力（`/images` 统一 + Batch） | 5 节 | 484 |
| **3** | [3. Chat Completions 对话出图](./03-chat-completions.md) | 聚合 / 对话协议 | 兼容协议（4 种回包格式） | 5 节 | 247 |
| **4** | [4. Responses 图片工具](./04-responses-tool.md) | OpenAI / 工具协议 | 现役主力（双层架构 + 三层用量） | 7 节 | 533 |
| **5** | [5. Google Gemini / Imagen 原生](./05-google-gemini-imagen.md) | 头部原生厂商 | 现役主力（Nano Banana 3） | 6 节 | 1171 |
| **6** | [6. 阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md) | 国内大厂原生 | 现役主力（Qwen 3.0 / Wan 2.7） | 5 节 | 706 |
| **7** | [7. 火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md) | 国内大厂原生 | 现役主力（Seedream 5.5） | 5 节 | 473 |
| **8** | [8. xAI / Grok 原生](./08-xai-grok.md) | 头部原生厂商 | 现役主力（Grok Imagine 2.0） | 6 节 | 412 |
| **9** | [9. Black Forest Labs / FLUX 原生](./09-bfl-flux.md) | 头部原生厂商 | 现役主力（FLUX 3.1） | 5 节 | 825 |
| **10** | [10. fal.ai 原生](./10-fal-ai.md) | 多模型推理平台 | 现役主力（Queue + 多命名空间） | 4 节 | 1222 |
| **11** | [11. Replicate 原生](./11-replicate.md) | 多模型推理平台 | 现役主力（`Prefer: wait=60`） | 5 节 | 1530 |
| **12** | [12. Recraft 原生](./12-recraft.md) | 设计 / 矢量原生 | 现役主力（V4.1 + 22 端点） | 5 节 | 450 |
| **13** | [13. Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md) | 头部原生厂商 | 现役主力（MAI-Image-2.7 / Flash） | 6 节 | 439 |
| **14** | [14. MiniMax 原生](./14-minimax.md) | 国内大厂原生 | 现役主力（H3-Image 4K 16MP） | 6 节 | 431 |

## 各分册详细大纲

### 0. [全局速查总表与 2026 关键避坑预警](./00-overview.md)

- [0.1 14 家主流生图 API 厂商 / 协议速查总表](./00-overview.md#01-14-家主流生图-api-厂商--协议速查总表)
- [0.2 跨厂商工程对接 Top 8 高频避坑速查](./00-overview.md#02-跨厂商工程对接-top-8-高频避坑速查)

### 1. [OpenAI / NewAPI 标准 Images](./01-openai-newapi.md)

- [1.1 协议概览](./01-openai-newapi.md#11-协议概览)
- [1.2 OpenAI 官方生图模型总表（含 2025–2026 生命周期状态）](./01-openai-newapi.md#12-openai-官方生图模型总表含-20252026-生命周期状态)
- [1.3 按模型拆分的接口清单与全量参数表](./01-openai-newapi.md#13-按模型拆分的接口清单与全量参数表)
- [1.4 跨参数互斥规则与校验约束矩阵](./01-openai-newapi.md#14-跨参数互斥规则与校验约束矩阵)
- [1.5 响应格式（非流式 JSON & 流式 SSE）](./01-openai-newapi.md#15-响应格式非流式-json--流式-sse)
- [1.6 NewAPI / OneAPI 标准 Images 兼容与透传规范](./01-openai-newapi.md#16-newapi--oneapi-标准-images-兼容与透传规范)
- [1.7 官方文档参考链接](./01-openai-newapi.md#17-官方文档参考链接)

### 2. [OpenRouter 图片接口](./02-openrouter.md)

- [2.1 厂商概览与 2026 双接口架构](./02-openrouter.md#21-厂商概览与-2026-双接口架构)
- [2.2 OpenRouter 官方主流生图模型总表（实时 API 核实）](./02-openrouter.md#22-openrouter-官方主流生图模型总表实时-api-核实)
- [2.3 逐接口请求协议与全量参数表](./02-openrouter.md#23-逐接口请求协议与全量参数表)
- [2.4 OpenRouter 响应格式与计费错误处理](./02-openrouter.md#24-openrouter-响应格式与计费错误处理)
- [2.5 OpenRouter 官方参考链接](./02-openrouter.md#25-openrouter-官方参考链接)

### 3. [Chat Completions 对话出图](./03-chat-completions.md)

- [3.1 协议概览](./03-chat-completions.md#31-协议概览)
- [3.2 主流平台与模型模式总表](./03-chat-completions.md#32-主流平台与模型模式总表)
- [3.3 接口与全量参数表（标准字段 & 厂商扩展）](./03-chat-completions.md#33-接口与全量参数表标准字段--厂商扩展)
- [3.4 响应格式与图像提取规范（4 种主流格式）](./03-chat-completions.md#34-响应格式与图像提取规范4-种主流格式)
- [3.5 官方文档参考链接](./03-chat-completions.md#35-官方文档参考链接)

### 4. [Responses 图片工具](./04-responses-tool.md)

- [4.1 协议概览](./04-responses-tool.md#41-协议概览)
- [4.2 双层模型支持总表（主控模型 × 生图工具模型）](./04-responses-tool.md#42-双层模型支持总表主控模型--生图工具模型)
- [4.3 接口与全量参数表（顶层参数 & `image_generation` 工具对象）](./04-responses-tool.md#43-接口与全量参数表顶层参数--image_generation-工具对象)
- [4.4 多轮编辑、参考图输入与无状态重放机制](./04-responses-tool.md#44-多轮编辑参考图输入与无状态重放机制)
- [4.5 响应对象、三层用量核算、SSE 流式与异步后台规范](./04-responses-tool.md#45-响应对象三层用量核算sse-流式与异步后台规范)
- [4.6 NewAPI 兼容网关与开源社区生态适配指南](./04-responses-tool.md#46-newapi-兼容网关与开源社区生态适配指南)
- [4.7 官方文档与社区实证参考链接](./04-responses-tool.md#47-官方文档与社区实证参考链接)

### 5. [Google Gemini / Imagen 原生](./05-google-gemini-imagen.md)

- [5.1 厂商概览](./05-google-gemini-imagen.md#51-厂商概览)
- [5.2 模型总表](./05-google-gemini-imagen.md#52-模型总表)
- [5.3 Google Gemini 原生生图接口与全量参数详解](./05-google-gemini-imagen.md#53-google-gemini-原生生图接口与全量参数详解)
- [5.4 Google Imagen 原生接口与全量参数详解](./05-google-gemini-imagen.md#54-google-imagen-原生接口与全量参数详解)
- [5.5 响应格式详解](./05-google-gemini-imagen.md#55-响应格式详解)
- [5.6 官方文档链接索引](./05-google-gemini-imagen.md#56-官方文档链接索引)

### 6. [阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md)

- [6.1 厂商概览：地域、域名架构与协议矩阵](./06-aliyun-dashscope.md#61-厂商概览地域域名架构与协议矩阵)
- [6.2 阿里百炼生图 / 编辑模型总表](./06-aliyun-dashscope.md#62-阿里百炼生图--编辑模型总表)
- [6.3 阿里百炼逐模型接口与全量参数表](./06-aliyun-dashscope.md#63-阿里百炼逐模型接口与全量参数表)
- [6.4 阿里百炼响应、异步轮询与流式格式](./06-aliyun-dashscope.md#64-阿里百炼响应异步轮询与流式格式)
- [6.5 阿里百炼官方参考链接](./06-aliyun-dashscope.md#65-阿里百炼官方参考链接)

### 7. [火山方舟 / ByteDance Seedream](./07-volcengine-seedream.md)

- [7.1 厂商概览：端点、鉴权与品牌命名演进](./07-volcengine-seedream.md#71-厂商概览端点鉴权与品牌命名演进)
- [7.2 火山方舟 / BytePlus Seedream 全系列模型总表（3.0 → 5.5）](./07-volcengine-seedream.md#72-火山方舟--byteplus-seedream-全系列模型总表30--55)
- [7.3 火山方舟 / BytePlus 逐参数精确差异与全量参数表](./07-volcengine-seedream.md#73-火山方舟--byteplus-逐参数精确差异与全量参数表)
- [7.4 火山方舟 / BytePlus 响应与流式格式](./07-volcengine-seedream.md#74-火山方舟--byteplus-响应与流式格式)
- [7.5 火山方舟 / BytePlus 官方参考链接](./07-volcengine-seedream.md#75-火山方舟--byteplus-官方参考链接)

### 8. [xAI / Grok 原生](./08-xai-grok.md)

- [8.1 厂商概览](./08-xai-grok.md#81-厂商概览)
- [8.2 模型与端点总表](./08-xai-grok.md#82-模型与端点总表)
- [8.3 逐端点接口与全量参数表](./08-xai-grok.md#83-逐端点接口与全量参数表)
- [8.4 逐模型支持矩阵与明确不支持项](./08-xai-grok.md#84-逐模型支持矩阵与明确不支持项)
- [8.5 响应、延迟轮询与错误格式](./08-xai-grok.md#85-响应延迟轮询与错误格式)
- [8.6 官方文档链接](./08-xai-grok.md#86-官方文档链接)

### 9. [Black Forest Labs / FLUX 原生](./09-bfl-flux.md)

- [9.1 厂商概览](./09-bfl-flux.md#91-厂商概览)
- [9.2 模型与端点总表](./09-bfl-flux.md#92-模型与端点总表)
- [9.3 逐模型/端点接口与全量参数表](./09-bfl-flux.md#93-逐模型端点接口与全量参数表)
- [9.4 结果轮询、状态枚举与 Webhook 机制](./09-bfl-flux.md#94-结果轮询状态枚举与-webhook-机制)
- [9.5 官方文档链接](./09-bfl-flux.md#95-官方文档链接)

### 10. [fal.ai 原生](./10-fal-ai.md)

- [10.1 fal.ai 平台协议层（通用接口规范）](./10-fal-ai.md#101-falai-平台协议层通用接口规范)
- [10.2 fal.ai 主流生图模型目录与逐模型端点/全量参数](./10-fal-ai.md#102-falai-主流生图模型目录与逐模型端点全量参数)
- [10.3 工程对接跨模型差异速查表（高频避坑）](./10-fal-ai.md#103-工程对接跨模型差异速查表高频避坑)
- [10.4 fal.ai 官方文档参考链接](./10-fal-ai.md#104-falai-官方文档参考链接)

### 11. [Replicate 原生](./11-replicate.md)

- [11.1 Replicate 平台协议层（通用 REST API 规范）](./11-replicate.md#111-replicate-平台协议层通用-rest-api-规范)
- [11.2 全局模型速查总表（Master Index）](./11-replicate.md#112-全局模型速查总表master-index)
- [11.3 官方主流生图模型逐模型 `input` 全量参数详解](./11-replicate.md#113-官方主流生图模型逐模型-input-全量参数详解)
- [11.4 多模型统一封装工程避坑指南](./11-replicate.md#114-多模型统一封装工程避坑指南)
- [11.5 Replicate 官方文档参考链接](./11-replicate.md#115-replicate-官方文档参考链接)

### 12. [Recraft 原生](./12-recraft.md)

- [12.1 厂商概览](./12-recraft.md#121-厂商概览)
- [12.2 模型总表（含 2024–2026 全代际演进）](./12-recraft.md#122-模型总表含-20242026-全代际演进)
- [12.3 全量接口端点与参数详表](./12-recraft.md#123-全量接口端点与参数详表)
- [12.4 Recraft 响应格式与错误处理](./12-recraft.md#124-recraft-响应格式与错误处理)
- [12.5 Recraft 官方参考链接](./12-recraft.md#125-recraft-官方参考链接)

### 13. [Microsoft Foundry / MAI-Image 原生](./13-microsoft-mai.md)

- [13.1 厂商概览](./13-microsoft-mai.md#131-厂商概览)
- [13.2 模型总表与全谱系定价（含 2025–2026 全代际演进）](./13-microsoft-mai.md#132-模型总表与全谱系定价含-20252026-全代际演进)
- [13.3 原生接口端点与全量参数详表](./13-microsoft-mai.md#133-原生接口端点与全量参数详表)
- [13.4 响应格式、Token 用量结构与错误处理](./13-microsoft-mai.md#134-响应格式token-用量结构与错误处理)
- [13.5 三方分发平台、开源网关 SDK 适配与社区实测](./13-microsoft-mai.md#135-三方分发平台开源网关-sdk-适配与社区实测)
- [13.6 Microsoft MAI-Image 官方与生态参考链接](./13-microsoft-mai.md#136-microsoft-mai-image-官方与生态参考链接)

### 14. [MiniMax 原生](./14-minimax.md)

- [14.1 厂商概览：海内外双站隔离、双代协议与非幂等架构](./14-minimax.md#141-厂商概览海内外双站隔离双代协议与非幂等架构)
- [14.2 模型总表、全谱系定价与 M Plan 订阅配额（海内外双站对照）](./14-minimax.md#142-模型总表全谱系定价与-m-plan-订阅配额海内外双站对照)
- [14.3 H3 主力与 Legacy 历史接口全量参数详表](./14-minimax.md#143-h3-主力与-legacy-历史接口全量参数详表)
- [14.4 响应格式、部分失败语义、SSE 流式事件与双代错误处理](./14-minimax.md#144-响应格式部分失败语义sse-流式事件与双代错误处理)
- [14.5 本地自托管（SGLang / vLLM-Omni）、三方平台与开源网关适配避坑](./14-minimax.md#145-本地自托管sglang--vllm-omni三方平台与开源网关适配避坑)
- [14.6 MiniMax 官方与开源生态参考链接](./14-minimax.md#146-minimax-官方与开源生态参考链接)

---

> 提示：如需跨厂商对比鉴权头、分辨率写法（`x` vs `*`、`1K` vs `1k`）、多图字段命名、Mask 黑白语义反转、透明背景约束或 2026 停服清单，请优先查阅 [0. 全局速查总表与 2026 关键避坑预警](./00-overview.md)。
