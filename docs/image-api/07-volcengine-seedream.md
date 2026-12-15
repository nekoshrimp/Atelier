> [← 返回总目录](./README.md) · 上一章：[6. 阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md) · 下一章：[8. xAI / Grok 原生](./08-xai-grok.md)

# 7. 火山方舟 / ByteDance Seedream

## 本章目录

- [7.1 厂商概览：端点、鉴权与品牌命名演进](#71-厂商概览端点鉴权与品牌命名演进)
- [7.2 火山方舟 / BytePlus Seedream 全系列模型总表（3.0 → 5.5）](#72-火山方舟--byteplus-seedream-全系列模型总表30--55)
- [7.3 火山方舟 / BytePlus 逐参数精确差异与全量参数表](#73-火山方舟--byteplus-逐参数精确差异与全量参数表)
- [7.4 火山方舟 / BytePlus 响应与流式格式](#74-火山方舟--byteplus-响应与流式格式)
- [7.5 火山方舟 / BytePlus 官方参考链接](#75-火山方舟--byteplus-官方参考链接)

---

## 7.1 厂商概览：端点、鉴权与品牌命名演进

### 7.1.1 端点与地域

火山引擎方舟（中国区）与 BytePlus ModelArk（海外区）按量付费标准接口共享 REST 路径 `/api/v3/images/generations`（兼容 OpenAI Images API 风格，使用 `POST` + JSON Body），同时为 **Agent Plan（AFP 订阅套餐）** 提供独立专属路径 `/api/plan/v3/images/generations`：

| 服务区域与计费通道 | 平台名称 | 完整接口地址（Endpoint） | 现役生图模型覆盖说明（2026.12） |
| :--- | :--- | :--- | :--- |
| **中国大陆·按量付费（北京 `cn-beijing`）** | 火山引擎·火山方舟（Volcengine Ark） | `POST https://ark.cn-beijing.volces.com/api/v3/images/generations` | 国内现役 4 款带日期后缀型号：`5.5`、`5.0-flash`、`5.0-pro`、`4.0-260415` |
| **海外亚太·按量付费（马来西亚柔佛 `ap-southeast-1`）** | BytePlus ModelArk | `POST https://ark.ap-southeast.bytepluses.com/api/v3/images/generations` | 海外生图主力节点，覆盖全部海外现役 6 款：`5.5`、`5.0-flash`、`5.0-pro`、`5.0-lite`、`4.5`、`4.0` |
| **中国大陆·Agent Plan 订阅专属（北京）** | 火山引擎·火山方舟 | `POST https://ark.cn-beijing.volces.com/api/plan/v3/images/generations` | 仅限**无日期后缀订阅别名**（如 `doubao-seedream-5.5` / `5.0-flash` / `5.0-pro`，具体以订阅控制台列表为准；须配 Agent Plan 专属 API Key。**注意**：纯代码套餐 `/api/coding/v3` **不支持**任何生图模型） |
| **海外亚太·Agent Plan 订阅专属（柔佛）** | BytePlus ModelArk | `POST https://ark.ap-southeast.bytepluses.com/api/plan/v3/images/generations` | 仅限**无日期后缀订阅别名**（如 `dola-seedream-5.5` / `5.0-flash` / `5.0-pro`，须配 Agent Plan 专属 API Key；`/api/coding/v3` **不支持**生图模型） |
| **海外·欧洲（爱尔兰都柏林 `eu-west-1`）** | BytePlus ModelArk | `POST https://ark.eu-west.bytepluses.com/api/v3/images/generations` | **注**：`seedream-5-0-lite-260128` 已于 `2026-09-10` 在欧洲区停服，当前 `eu-west-1` **无任何现役生图模型**（BytePlus 官方 `model-list` 与 `region-availability` 页仍残留未清理的欧洲区生图文案及跨区错误示例，请勿采信，海外生图统一调用 `ap-southeast` 端点） |

### 7.1.2 鉴权方式与 `model` 参数规则
- **API Key 鉴权请求头（推荐）**：
  ```http
  Content-Type: application/json
  Authorization: Bearer $ARK_API_KEY
  ```
- **`model` 传值与 AK/SK 鉴权约束**：
  - 使用 **API Key** 鉴权时，`model` 既可直接填写官方 **Model ID**（如 `doubao-seedream-5-5-261028`），也可填写用户在控制台创建的推理接入点 **Endpoint ID**（形如 `ep-2026xxxx-xxxxx`）。
  - 数据面同样支持 **IAM Access Key（AK/SK V4 签名）** 鉴权，但采用 AK/SK 签名调用时，**`model` 参数必须传入推理接入点 `Endpoint ID`（`ep-...`），不支持直接传 `Model ID`**。
  - **Agent Plan（AFP）与 Coding Plan 订阅端点隔离及防误扣规则**：Agent Plan 订阅用户必须使用 **Agent Plan 专属 API Key** 调用专属路径 `/api/plan/v3/images/generations`（注意末尾不要多余斜杠），且 `model` 传入订阅控制台指定的**无日期后缀家族别名**。若未订阅/套餐过期或混用普通 API Key 会报 `400 InvalidSubscription`（注意其 `error.type` 固定为 `"Forbidden"` 而非 `"BadRequest"`）；若传入不支持该订阅通道的模型名（例如带日期快照 ID，或拿生图模型误调纯代码套餐 `/api/coding/v3`）会报 **`404 UnsupportedModel`**；套餐 AFP 额度耗尽报 `429 QuotaExceeded.AgentPlanQuotaExceeded`。**反之若拿账号普通按量地址 `/api/v3/images/generations` 调用，系统将直接按后付费单价扣费，不会抵扣 Agent Plan 套餐额度**！
- **海内外命名映射三阶段演进（重要！）**：
  - **初代 3.0 文生图（已退役）**：国内为 `doubao-seedream-3-0-t2i-250415`，海外带 `bytedance-` 前缀为 `bytedance-seedream-3-0-t2i-250415`。
  - **SeedEdit 3.0 / 4.0 / 4.5 / 5.0 Lite 阶段**：国内前缀 `doubao-seedream-*`（或 `doubao-seededit-*`），海外去掉品牌前缀直接使用 `seedream-*` / `seededit-*`（如 `seedream-4-0-250828`、`seedream-4-5-251128`、`seedream-5-0-260128`）。
  - **5.0 Pro / 5.0 Flash / 5.5（2026 年中后期起）**：海外 BytePlus 统一启用 `dola-` 品牌前缀（按量带日期快照如 `dola-seedream-5-0-pro-260628`、`dola-seedream-5-0-flash-260915`、`dola-seedream-5-5-261028`，Agent Plan 别名去掉日期后缀），国内仍沿用 `doubao-seedream-*`。
- **图片有效期**：`response_format="url"` 返回的 TOS 签名链接有效期为 **24 小时**，生产环境请及时转存（或配置 TOS 数据订阅自动备份）。
- **数据隐私、海外 180 天安全审计留存与中国区 GB 45438-2025 隐式标识（Beta）**：
  - **数据不用于模型训练与海外安全留存**：方舟与 BytePlus 默认不将 API 客户输入/输出图像用于基础模型训练；但在 **BytePlus 海外区（马来西亚 `ap-southeast-1`）**，内容安全过滤（Safety Filter）审计链路会将安全审核相关记录与命中样本在**马来西亚境内保留最长 180 天**用于违规滥用追溯（建议配合请求体 `safety_identifier` 隔离终端用户）。
  - **中国区 GB 45438-2025 文件头隐式元数据水印（Beta）**：在中国大陆火山方舟通过**自定义推理接入点（`ep-...`）**调用生图模型时，支持在接入点级别开启符合国家强制标准 **GB 45438-2025** 的**文件头隐式元数据标识（Invisible File-Header Metadata Watermark，Beta）**，将 AIGC 合成溯源信息写入图像二进制文件头元数据，与请求参数 `watermark` 控制的右下角显式可见水印相互独立。

---

## 7.2 火山方舟 / BytePlus Seedream 全系列模型总表（3.0 → 5.5）

| 版本名称 | 国内 Model ID（火山方舟 `cn-beijing`） | 海外 Model ID（BytePlus `ap-southeast-1`） | 核心能力与 2026.12 状态 | 参考图上限 | 分辨率档位 / 像素范围 | 组图 / 流式 | 联网生图 (`tools`) | 输出格式 / 透明底 / 图层拆分 |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: | :---: | :--- |
| **Seedream 5.5**（2026.10 旗舰） | `doubao-seedream-5-5-261028`<br>（**现役**，默认 50 IPM） | `dola-seedream-5-5-261028`<br>（**现役**，默认 50 IPM） | T2I + 多轮高一致编辑 + `<point>`/`<bbox>` 交互编辑 + 全任务原生 RGBA + **99 层拆解 & 富文本 OCR** | 最多 **10 张** | 生图：`1K`/`1.5K`/`2K` 或 **`[921600, 8294400]` px**（`1280×720`–`2880×2880`，`16:9` 达 `3840×2160` 4K UHD；注：国内《模型列表》顶部卡片写 `≤261 万` 系误标最低计费档阈值），比例 `1:16~16:1`；<br>拆层：仅档位 `auto`（默认）/`1K`/`1.5K`/`2K` | **不支持**（传则 400） | **不支持** | `png`（默认）/ `jpeg`；**`background`: `auto`（默认）/`opaque`/`transparent`**（拆层禁传）；**`layer_decomposition`（1 底图 + 最多 99 层 + `layer_decomposition_options` 控量与 `text_recognition` OCR；默认 `50 IPM` 预扣减下 `max_images` 单次实限 `≤ 50`，设 `51–100` 须先提额）** |
| **Seedream 5.0 Flash**（2026.09 高速版） | `doubao-seedream-5-0-flash-260915`<br>（**现役**，默认 500 IPM） | `dola-seedream-5-0-flash-260915`<br>（**现役**，默认 500 IPM） | 高速低成本 T2I + `<point>`/`<bbox>` 交互编辑 + 单图 RGBA + 16 层拆解 | 最多 **10 张** | 生图：`1K`/`1.5K`/`2K` 或 `[921600, 4624220]` px，比例 `1:16~16:1`；<br>拆层：仅档位 `auto`（默认）/`1K`/`1.5K`/`2K` | **不支持**（传则 400） | **不支持** | `jpeg`（默认）/ `png`；**`background`: `opaque`（默认）/`transparent`（仅限单张 RGBA PNG 参考图输入，拆层禁传）**；`layer_decomposition`（1 底图 + 最多 16 层，不支持 `layer_decomposition_options`） |
| **Seedream 5.0 Pro**（2026.06 专业版） | `doubao-seedream-5-0-pro-260628`<br>（**现役**，默认 500 IPM） | `dola-seedream-5-0-pro-260628`<br>（**现役**，默认 500 IPM） | 高精度单图生成 + `<point>`/`<bbox>` 交互编辑 + 单图 RGBA + 16 层拆解 | 最多 **10 张** | 同 `5.0 Flash` | **不支持**（传则 400） | **不支持** | 同 `5.0 Flash`（`jpeg` 默认 / `png`；单张 RGBA PNG 参考图支持 `background: transparent`；1 底图 + 最多 16 层，不支持 `layer_decomposition_options`） |
| **Seedream 5.0 Lite**（2026.01） | `doubao-seedream-5-0-260128`（别名 `doubao-seedream-5-0-lite-260128`）<br>（**国内已于 `2026-11-24` 直接关停 EOS**） | `seedream-5-0-260128`（别名 `seedream-5-0-lite-260128`）<br>（**海外 `ap-southeast-1` 现役**，500 IPM） | **仅海外现役**：T2I + 多图融合 + **组图 + 流式 + 联网搜索生图**（注：国内下线公告建议迁往 `5.0-pro`，但组图/流式业务国内须迁往 `4-0-260415`） | 最多 **14 张** | **`2K`/`3K`/`4K`**；自定义 **`[3686400, 16777216]` px**（即 `1920×1920` / `2560×1440` 起至 `4096×4096`，**传 `1024x1024` 报 400**），比例 `1:16~16:1` | **支持**（`max_images` 1–15，输入+输出 ≤15） | **仅海外现役版支持** `[{"type":"web_search"}]` | `jpeg`（默认）/ `png`（注：响应 `data[]` 不回传 `output_format` 字段）；不支持图层拆分与 `background` |
| **Seedream 4.5**（2025.11） | `doubao-seedream-4-5-251128`<br>（**国内已于 `2026-11-24` 直接关停 EOS**） | `seedream-4-5-251128`<br>（**海外 `ap-southeast-1` 现役**，500 IPM） | **仅海外现役**：高一致性多图融合 + 密集排版 + 4K + 组图 + 流式（国内组图/流式迁移须改用 `4-0-260415`） | 最多 **14 张** | `2K`/`4K`；自定义 `[3686400, 16777216]` px（`1920×1920` / `2560×1440` 起，**传 `1024x1024` 报 400**），比例 `1:16~16:1` | **支持**（`max_images` 1–15，输入+输出 ≤15） | 不支持 | 固定 `jpeg`；无图层/透明底 |
| **Seedream 4.0**（2025.08 / 2026.04） | **`doubao-seedream-4-0-260415`**（同时支持别名 `doubao-seedream-4-0-20260415`，**国内现役**；旧版 `250828` 已于 `2026-11-24` EOS，存量自定义接入点已自动切换至 `20260415`） | `seedream-4-0-250828`<br>（**海外 `ap-southeast-1` 现役**，500 IPM） | **国内外均现役**（国内唯一支持组图/流式的现役型号）：T2I/I2I/多图参考 + 4K + 组图 + 流式 | 最多 **14 张** | `1K`/`2K`/`4K`；自定义 `[921600, 16777216]` px，比例 `1:16~16:1` | **支持**（`max_images` 1–15，输入+输出 ≤15） | 不支持 | 固定 `jpeg`；无图层/透明底 |
| **SeedEdit 3.0**（2025.06） | `doubao-seededit-3-0-i2i-250628`<br>（**已于 `2026-03-31` 下线 EOS**） | `seededit-3-0-i2i-250628`<br>（**已于 `2026-01-22` 下线 EOS**） | **国内外均已停服**（历史单图指令编辑，仅供迁移审计） | **仅 1 张**（字符串） | 固定 **`"adaptive"`** | 不支持 | 不支持 | 固定 `jpeg`；历史支持 `seed` 与 `guidance_scale`（默认 `5.5`） |
| **Seedream 3.0**（2025.04） | `doubao-seedream-3-0-t2i-250415`<br>（**已于 `2026-05-11` 下线 EOS**） | **`bytedance-seedream-3-0-t2i-250415`**<br>（**已于 `2026-05-13` 下线 EOS**） | **国内外均已停服**（历史纯文生图，仅供迁移审计） | **不支持** | 自定义单边宽高各 `[512, 2048]`（即 `512x512`–`2048x2048`） | 不支持 | 不支持 | 固定 `jpeg`；历史支持 `seed` 与 `guidance_scale`（默认 `2.5`） |

---

## 7.3 火山方舟 / BytePlus 逐参数精确差异与全量参数表

### 7.3.1 通用核心参数

| 参数名 | 类型 | 必填 | 默认值 | 全版本精确规则与差异 |
| :--- | :--- | :---: | :--- | :--- |
| `model` | `string` | **是** | — | Model ID 或 Endpoint ID（`ep-...`；采用 IAM AK/SK 签名鉴权时必须传 `ep-...`） |
| `prompt` | `string` | **条件必填** | — | • **必填性**：图像生成/编辑模式**必填**；开启 `layer_decomposition=true` 图层拆分模式时**可选**（省略时模型自动识别并拆分画面全部主要元素）。<br>• **多语种与长度建议**：全系列支持中英文（官方建议 ≤300 汉字或 ≤600 英文词）；**`5.5`、`5.0-pro`、`5.0-flash` 额外原生支持俄、阿、菲律宾、泰、土、韩、马来、西、葡、印尼、法、德、越、日共 16 种语言**。<br>• **交互式空间坐标标签（`5.0-pro` / `5.0-flash` / `5.5`，图像编辑与 `layer_decomposition=true` 精准指定拆分元素均支持）**：支持在 `prompt` 中嵌入 **`<point>x y</point>`**（单点定位）或 **`<bbox>x1 y1 x2 y2</bbox>`**（矩形框定位；注意左标签后不要带空格，多图输入时按 `image` 数组 1-based 顺序加前缀如 `图1<bbox>...</bbox>` / `Image 1 <bbox>...</bbox>`），采用 **`[0, 999]` 横纵归一化坐标系**（**横坐标 `x` 在前、纵坐标 `y` 在后**，左上角 `(0, 0)`，右下角 `(999, 999)`）。**边缘防越界换算公式**：**`x = min(999, max(0, round(x_px / width * 1000)))`**、**`y = min(999, max(0, round(y_px / height * 1000)))`**（官方交互编辑文档正文漏写了 `clamp` 截断，点击右/下边缘 `x_px = width` 时裸算 `round` 会得出越界值 `1000`；此外中文交互编辑文档示例代码存在 `/图\\d+/g` 双重反斜杠转义损坏，切勿原样照搬）；亦支持直接在参考图上绘制选框/箭头/涂鸦触发视觉定位编辑 |
| `image` | `string` 或 `array[string]` | 条件必填 | — | 参考图像公网可访问 URL 或 Base64 Data URI（**注**：方舟无 `/images/edits` 端点，所有图生图/多图融合/局部编辑/拆层均通过本字段在 `/images/generations` JSON 体中提交）：<br>• **Base64 格式硬性要求**：必须为 `data:image/<IMAGE_FORMAT>;base64,<BASE64_ENCODING>`，其中 **`<IMAGE_FORMAT>` 必须全部使用小写字母**（如 `data:image/png;base64,...`；传大写 `PNG` 会报 `InvalidImageURL.InvalidFormat`）<br>• **各版本张数约束**：`3.0 t2i`（已停服）不支持；`seededit 3.0`（已停服）必填单张字符串；`4.0` / `4.5` / `5.0-lite` 可选单图字符串或最多 **14 张**数组；`5.0-pro` / `5.0-flash` / `5.5` 常规生图/编辑可选最多 **10 张**数组<br>• **常规图像生成/编辑输入限制**：支持 **`jpeg, png, webp, bmp, tiff, gif, heic, heif`** 共 8 种格式；宽高比 **`[1/16, 16]`**，单文件大小 **`≤ 30 MB`**。**最小像素边界注意**：官方文档同时写明“单边宽高均 `> 14` px”与“总像素 `[196, 36000000 (6000×6000)]`”（二者数学互斥：正整数 `> 14` 即 `≥ 15` 最小乘积为 `225`，而 `196 = 14×14` 对应 `≥ 14`），**客户端前置校验建议按单边 `≥ 15` px 且总像素 `∈ [225, 36000000]` 执行**以兼容服务端双侧校验<br>• **图层拆解（`layer_decomposition=true`）输入限制**：**必填且仅限 1 张**（传多图直接报错），格式仅限 **`png` 或 `jpeg`**，总像素 **`[262144 (512×512), 36000000 (6000×6000)]`**，宽高比 **`[1/16, 16]`**（短边自然 `≥ 128` px），单文件大小 **`≤ 30 MB`** |
| `size` | `string` | 否 | 常规 `2048x2048` 或 `2K`；拆层 `auto` | 支持**两种互斥方式（不可混用，且接口无独立 `aspect_ratio` 字段）**：**大写档位预设**（此时需在 `prompt` 中用自然语言描述比例，或由参考图比例决定）或精确像素 `"宽x高"`（**必须用半角小写字母 `x`**，不可用百炼的 `*` 或中文流式文档误印的乘号 `×`，亦不可传小写 `"2k"`）：<br>• **`5.5`（图像生成）**：档位 `"1K"` / `"1.5K"` / `"2K"`（默认 `"2K"`），或自定义总像素乘积 **`[921600 (1280×720), 8294400 (2880×2880)]`**（`16:9` 下最高 `3840x2160` 即 4K UHD；**不可传 `4096x4096`**），比例 `[1/16, 16]`<br>• **`5.0-pro` / `5.0-flash`（图像生成）**：档位 `"1K"` / `"1.5K"` / `"2K"`（默认 `"2K"`），或自定义总像素乘积 **`[921600 (1280×720), 4624220]`**（即 `2048² × 1.05²`，如 `2816x1584`、`3136x1344`），比例 `[1/16, 16]`<br>• **`5.5` / `5.0-pro` / `5.0-flash`（`layer_decomposition=true` 图层拆解）**：**仅支持枚举 `"auto"`（默认）、`"1K"`、`"1.5K"`、`"2K"`，不支持自定义 `"宽x高"`**。其中 `"auto"` 按源像素面积 `P` 分三段适配（注：官方文档将 `[921600, 4624220]` 与 `< 1K`/`> 2K` 混写且误将底图与局部图层条件捆绑；实测规则为 `P < 921600` 等比放大至 `1K` 档、`921600 ≤ P ≤ 4624220` 原尺寸输出、`P > 4624220` 等比缩放至 `2K` 档——即使 `5.5` 在拆层 `auto` 下亦以 `2K` / `4624220` 封顶；**子图层差异详见 7.3.5**）<br>• **`5.0-lite`（海外现役 `seedream-5-0-260128`）**：档位 **`"2K"` / `"3K"` / `"4K"`**，或自定义总像素乘积 **`[3686400, 16777216]`**（默认 `"2048x2048"`；下界 `3,686,400 = 1920×1920 = 2560×1440`，**OpenAI 生态默认 `"1024x1024"` 会直接报 `400`**），比例 `[1/16, 16]`<br>• **`4.5`（海外现役 `seedream-4-5-251128`）**：档位 `"2K"` / `"4K"`，或自定义总像素乘积 **`[3686400, 16777216]`**（默认 `"2048x2048"`；**传 `"1024x1024"` 报 `400`**），比例 `[1/16, 16]`<br>• **`4.0`（国内 `260415` / 海外 `250828`）**：档位 `"1K"` / `"2K"` / `"4K"`，或自定义总像素乘积 **`[921600 (1280×720), 16777216 (4096×4096)]`**（默认 `"2048x2048"`），比例 `[1/16, 16]`<br>• **`seededit 3.0` / `3.0 t2i`（均已停服）**：`seededit 3.0` 固定 `"adaptive"`；`3.0 t2i` 单边宽高各 `[512, 2048]` |
| `response_format` | `string` | 否 | `"url"` | `"url"`（返回 24 小时有效 TOS 签名 URL）或 `"b64_json"`（返回 Base64 编码字符串） |
| `watermark` | `boolean` | 否 | **`true`** | 是否在生成图右下角添加显式可见“AI生成”像素水印（官方默认开启；生产去显式水印需显式传 `"watermark": false`。注：中国区自定义推理接入点 `ep-...` 另支持独立配置符合 **GB 45438-2025** 标准的文件头隐式元数据水印 Beta，不受此布尔值影响） |
| `safety_identifier` | `string` | 否 | — | **适用 `5.5`、`5.0-pro`、`5.0-flash`**：终端用户唯一稳定标识符（英文字符串，长度 **`≤ 64` 字符**，官方建议对用户名/UID/邮箱做 Hash 处理），用于协助平台识别违规用户；传入后响应体顶层将原样回传该字段 |

> **档位预设（方式 1）× 常见宽高比官方标准像素映射表**（注意 `5.0-pro / 5.0-flash / 5.5` 与 `4.0 / 4.5 / 5.0-lite` 在 `4:3`、`16:9`、`21:9` 上的精确像素存在代际差异；前端若提供独立宽高比选择器，可直接查表映射为方式 2 的 `"宽x高"` 传入）：
>
> | 宽高比 | `5.5 / 5.0-pro / 5.0-flash`<br>`1K` | `5.5 / 5.0-pro / 5.0-flash`<br>`1.5K` | `5.5 / 5.0-pro / 5.0-flash`<br>`2K` | `4.0`<br>`1K` | `4.0 / 4.5 / 5.0-lite`<br>`2K` | `5.0-lite`<br>`3K` | `4.0 / 4.5 / 5.0-lite`<br>`4K` |
> | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
> | **1:1** | `1024x1024` | `1536x1536` | `2048x2048` | `1024x1024` | `2048x2048` | `3072x3072` | `4096x4096` |
> | **4:3** | `1152x864` | `1792x1344` | **`2368x1776`** | `1152x864` | **`2304x1728`** | `3456x2592` | `4704x3520` |
> | **3:4** | `864x1152` | `1344x1792` | **`1776x2368`** | `864x1152` | **`1728x2304`** | `2592x3456` | `3520x4704` |
> | **16:9** | **`1424x800`** | `2048x1152` | **`2816x1584`** | **`1280x720`** | **`2848x1600`** | `4096x2304` | `5504x3040` |
> | **9:16** | **`800x1424`** | `1152x2048` | **`1584x2816`** | **`720x1280`** | **`1600x2848`** | `2304x4096` | `3040x5504` |
> | **3:2** | `1248x832` | `1872x1248` | `2496x1664` | `1248x832` | `2496x1664` | `3744x2496` | `4992x3328` |
> | **2:3** | `832x1248` | `1248x1872` | `1664x2496` | `832x1248` | `1664x2496` | `2496x3744` | `3328x4992` |
> | **21:9** | **`1568x672`** | `2352x1008` | `3136x1344` | **`1512x648`** | `3136x1344` | `4704x2016` | `6240x2656` |
>
> **OpenAI 兼容网关（New-API / LiteLLM / Dify / Cherry Studio / LobeChat）严格白名单避坑**：火山方舟 `/api/v3/images/generations` 采用严格字段白名单校验，**严禁透传 OpenAI 标准字段 `n`、`quality`、`style`、`user`、`moderation`、`output_compression`**（传入任何未列出的字段均直接返回 `400 InvalidParameter`）。

### 7.3.2 仅 3.0 历史退役系列支持的经典采样参数（4.0 / 4.5 / 5.0 / 5.5 均不支持！）

> 注：`seededit 3.0` 与 `3.0 t2i` 在国内外均已于 **2026 年 1–5 月**陆续停服（EOS：海外 `seededit-3-0-i2i-250628` 为 `2026-01-22`，国内 `doubao-seededit-3-0-i2i-250628` 为 `2026-03-31`；`3.0-t2i-250415` 国内 `2026-05-11`、海外 `2026-05-13`），现役 4.x 与 5.x 全系列模型均**不接受** `seed` 与 `guidance_scale` 参数。

| 参数名 | 类型 | 适用版本（历史已下线） | 默认值 | 合法范围与说明 |
| :--- | :--- | :--- | :--- | :--- |
| `seed` | `integer` | **仅 `3.0 t2i`、`seededit 3.0`** | `-1`（随机） | 取值 `[-1, 2147483647]`；**4.x 与 5.x 系列传入会报错** |
| `guidance_scale` | `number` | **仅 `3.0 t2i`、`seededit 3.0`** | `3.0 t2i` 为 **`2.5`**；`seededit 3.0` 为 **`5.5`** | CFG 提示词引导系数，范围 **`[1, 10]`**；**4.x 与 5.x 系列传入会报错** |

### 7.3.3 组图生成与 SSE 流式参数（仅 4.0 / 4.5 / 5.0-lite 支持！）

> **避坑预警**：`5.0-pro`、`5.0-flash` 与 `5.5` **完全不支持**组图与流式（注：官方 `5.0-pro` 文档 `size` 小节中残留的“生成一组共 4 张连贯插画”示例系从 4.0 复制未清理的文档错误）。对这三款模型传入 `sequential_image_generation`（**哪怕显式传 `"disabled"`**）或传入 `stream`（**哪怕传 `false`**）均可能触发严格白名单校验直接返回 **`400 Bad Request`**，调用时必须**从请求 JSON 中彻底省略这些键**！此外因国内火山方舟已于 `2026-11-24` 直接关停 `4.5` 与 `5.0-lite`，**中国大陆区当前仅 `doubao-seedream-4-0-260415` 支持组图与 SSE 流式**（海外 BytePlus `ap-southeast-1` 则 `4.0`、`4.5`、`5.0-lite` 三款均现役支持）。

| 参数名 | 类型 | 适用版本 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :--- | :--- |
| `sequential_image_generation` | `string` | `4.0`、`4.5`、`5.0-lite` | `"disabled"` | • `"disabled"`：关闭组图，强制仅生成单张图<br>• `"auto"`：开启自动组图，模型按提示词语义自主决定是否输出连贯多图及具体张数（**注意**：`prompt` 正文中也必须明确写出“生成一组 N 张…”意图，仅设 `"auto"` + `max_images` 而提示词只描述单张画面时模型仍可能只输出 1 张） |
| `sequential_image_generation_options` | `object` | `4.0`、`4.5`、`5.0-lite` | — | 仅当 `sequential_image_generation="auto"` 时生效 |
| `sequential_image_generation_options.max_images` | `integer` | `4.0`、`4.5`、`5.0-lite` | `15` | 组图最大生成数量，范围 **`1`–`15`**。<br>**联合上限约束**：**`输入参考图数量 + 生成图数量 ≤ 15`**（例如传入 4 张参考图时，最多再生成 11 张）。按 `max_images` 预扣 IPM 额度，实际少生成自动退还 |
| `stream` | `boolean` | `4.0`、`4.5`、`5.0-lite` | `false` | 设为 `true` 开启 SSE 流式输出，每完成一张即实时推送（适用于单图与组图） |

### 7.3.4 提示词优化与联网搜索工具参数

| 参数名 | 类型 | 适用版本 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :--- | :--- |
| `optimize_prompt_options` | `object` | `4.0`、`4.5`、`5.0-lite`、`5.0-pro`、`5.0-flash`、`5.5` | `{"mode": "standard"}` | 服务端提示词自动改写优化对象 |
| `optimize_prompt_options.mode` | `string` | 见右侧精确矩阵 | `"standard"` | • **支持 `standard` + `fast`**：`Seedream-4.0`、`Seedream-5.0-pro`<br>• **仅支持 `standard`**：`Seedream-4.5`、`Seedream-5.0-lite`、`Seedream-5.0-flash`、`Seedream-5.5`<br>（`standard` 质量更高耗时稍长；`fast` 速度更快） |
| `tools` | `array[object]` | **仅海外 BytePlus `seedream-5-0-260128`（`seedream-5-0-lite-260128`）** | — | 联网生图工具配置，传 **`[{"type": "web_search"}]`**，允许模型先联网检索实时信息再绘制图像。<br>• **海内外下线差异**：国内 `doubao-seedream-5-0-260128` 已于 **`2026-11-24` 正式停服下线**，中国区方舟官方文档已同步下架该参数；`5.5` / `5.0-pro` / `5.0-flash` / `4.x` 均不支持联网搜索，传入会报 `400`<br>• **海外 BytePlus `2026-12-11` 文档漂移与 SDK 透传注意**：BytePlus 在 `2026-12-11` 更新的正式《Image Generation API》参数表中已移除 `tools` 行，**但《Model List》目录页仍明确标注 `seedream-5-0-260128` 支持 Web Search**；若所用 SDK（如 `arkruntime`、旧版 `byteplus-python-sdk-v2` 或 `openai`）的 `images.generate()` 签名未暴露 `tools` 形参，**须通过 `extra_body={"tools": [{"type": "web_search"}]}` 透传** |

### 7.3.5 输出格式、原生 RGBA 透明底与图层拆解参数（5.0 / 5.5 专属演进）

| 参数名 | 类型 | 适用版本 | 默认值 | 详细规范 |
| :--- | :--- | :--- | :--- | :--- |
| `output_format` | `string` | `5.0-lite`、`5.0-pro`、`5.0-flash`、`5.5` | `5.5` 默认 **`"png"`**；`5.0-pro` / `5.0-flash` / `5.0-lite` 默认 **`"jpeg"`**（注：`background="transparent"` 时服务端自动切为默认 `"png"`） | 枚举：`"png"` 或 `"jpeg"`（不支持 `"webp"` 输出）。<br>• **与 `background="transparent"` 交互规则**：当 `background="transparent"` 且未传 `output_format` 时，服务端会自动以 `"png"` 输出；**仅当同时显式传入 `"output_format": "jpeg"` 与 `"background": "transparent"` 时触发 `400` 报错**。工程接入时仍**强烈建议显式传 `"output_format": "png"`**，防止客户端封装层自动注入模型常规默认值 `"jpeg"` 导致报错<br>• **图层拆解行为**：当 `layer_decomposition=true` 时，`output_format` **仅控制 `z_index: 0` 不透明底图的输出格式**（可设为 `"jpeg"` 或 `"png"`），所有拆出的独立图层（`z_index ≥ 1`）恒定返回带透明通道的 `"png"`（注：官方 `5.5` 指南 `background` 小节笼统写“图层拆分自动输出透明 PNG”系表述不严谨，底图本身不含透明通道且受 `output_format` 控制） |
| `background` | `string` | **`5.5`、`5.0-pro`、`5.0-flash`** | `5.5` 默认 **`"auto"`**；`5.0-pro` / `5.0-flash` 默认 **`"opaque"`** | 控制输出图像是否包含 Alpha 透明通道：<br>• **`Seedream-5.5`**：可选 `"auto"`（由模型根据提示词与 `output_format` 自动判断，`jpeg` 下恒不透明）、`"transparent"`（原生输出 RGBA 透明底）、`"opaque"`（不透明 RGB）；**文生图（T2I）、单图 I2I、多图（2–10 张）I2I 全场景均支持直接输出 RGBA**，不要求参考图带透明通道。**多轮连续编辑建议**：在多轮对话式修改的**中间轮次官方建议显式固定 `background="opaque"`**（防止 `"auto"` 在中间轮意外抠除背景破坏场景一致性），仅在最终定稿轮按需设为 `"transparent"`<br>• **`Seedream-5.0-pro` / `5.0-flash`**：仅可选 `"transparent"` 或 `"opaque"`（**不支持 `"auto"`**）；且设为 `"transparent"` 时**仅支持单图生图（1 张参考图），同时该输入参考图必须是带 Alpha 透明通道的 PNG 图像**（纯文生图、多图输入或输入不透明图均会报错）<br>• **强互斥禁忌**：**`layer_decomposition=true` 图层拆分场景严禁传入 `background` 参数（传入任何值均直接报错）！** |
| `layer_decomposition` | `boolean` | **`5.0-pro`、`5.0-flash`、`5.5`** | `false` | 开启图层拆分：将单张输入图（`png`/`jpeg`，`[512×512, 6000×6000]` px）自动拆分为 **1 张不透明底图（`z_index: 0`）+ 多个独立透明 PNG 图层**。<br>• `5.0-pro` / `5.0-flash`：1 底图 + 最多 **16 个**独立图层（系统固定按 17 张预扣 IPM，完成后按实退还）<br>• `5.5`：1 底图 + 最多 **99 个**独立图层（共最多 100 张）<br>• **原子性规则**：图层拆解不支持部分成功，**若任意单个图层生成失败，整次请求直接失败** |
| `layer_decomposition_options` | `object` | **仅 `5.5`** | — | 仅当 `layer_decomposition=true` 时生效（`5.0-pro` 与 `5.0-flash` 不支持该配置对象） |
| `layer_decomposition_options.max_images` | `integer` | **仅 `5.5`** | `30` | 限制返回的**最大总图数（含 1 张底图 + 所有透明图层）**，协议取值范围 **`2`–`100`**（默认 `30`，即默认最多 1 底图 + 29 个图层）。<br>• **按设定值预扣 IPM 与默认 `50 IPM` 锁死陷阱（极易踩坑！）**：请求发起时即按 `max_images` 设定值**全额预扣 IPM**，完成后再按实际生成张数退还差额。因 `2026-12-05` 起 `Seedream-5.5` 默认限流统一为 **`50 IPM`**，**未提额账户单次传入 `max_images ∈ [51, 100]` 会因预扣超 `50` 而 100% 立即报 `429 ModelAccountIpmRateLimitExceeded`**（即使默认 `30` 亦无法在同一分钟内并发发起 2 次请求！如需传 `51–100` 须先在控制台提工单将 IPM 提额至 `≥ 100`；常规中等复杂度海报建议按需显式调低至 `15–25` 以提升并发余量）<br>• 当 `prompt` 未指定拆分粒度时，`max_images` 越大拆分越细粒度 |
| `layer_decomposition_options.text_recognition` | `boolean` | **仅 `5.5`** | `false` | 设为 `true` 时，对拆分出的**常规文字图层**自动执行**富文本 OCR**，通过 `data[].text_recognition` 返回全文、逐行坐标/旋转角以及 `runs[].style` 下的近似字体、字号、字距、颜色、粗体、斜体、下划线、删除线、阴影、半透明共 10 项视觉样式元数据（非文字层及艺术字/手写体等非常规文字层不返回该字段） |

> **`layer_decomposition: true` 下的两代图层尺寸差异、拼装还原公式与客户端超时/SDK 避坑（重要！）**：
> 1. **禁止同时传 `background`**，且 `size` 仅支持档位 `"auto"`（默认）、`"1K"`、`"1.5K"`、`"2K"`（不支持 `"宽x高"`）；`prompt` 为可选参数（支持嵌入 `<bbox>x1 y1 x2 y2</bbox>` 精准指定待拆分元素位置）。
> 2. **两代模型的独立子图层（`z_index ≥ 1`）实际输出尺寸存在显著差异**：
>    - 仅 `z_index: 0` 底图保持输入原图的完整画布宽高比，并按 `size`（或 `"auto"` 三段阈值）输出。
>    - **`Seedream-5.5` 子图层**：每个拆出的独立图层按其在原图对应局部区域的宽高比，**独立放大至接近目标档位的高分辨率输出**（例如官方 `size="auto"` 实测响应中，底图框仅 `869×396` px `< 921,600` 的文字层被独立放大至 `1K` 档 `"1517x691"` 输出；若传 `size="2K"` 则每个子图层均放大至 `2K` 像素级——**注意这会直接使每个子图层落入 `5.5` 的第二档 `¥0.23/$0.035` 计费区间，故 `5.5` 拆层强烈推荐优先用 `size="auto"` 或 `"1K"` 控制成本**）。
>    - **`Seedream-5.0-pro` / `5.0-flash` 子图层**：尽管官方文字描述同样写了“接近 `size` 指定分辨率”，但**官方实测响应 JSON（请求 `size="2K"`，底图 `"2048x2048"`）中，子图层实际按其在输出底图坐标系下的局部裁剪框像素尺寸直接输出**（如 `absolute: [383, 120, 1655, 384]` 返回 `"size": "1273x265"`，`[140, 451, 631, 548]` 返回 `"size": "492x98"`，未做独立高分放大）。
> 3. **精确拼装还原步骤与闭区间 `1 px` 修正**：
>    - 在返回底图坐标系中还原时，读取该层 `bounding_box.absolute = [left, top, right, bottom]`。官方公式写作 `w = right - left`、`h = bottom - top`，但核对 `5.0-pro` 真实响应（`1655 - 383 = 1272` 而返回图宽 `1273`；`384 - 120 = 264` 而返回图高 `265`）可知服务端 `absolute` 采用了**闭区间首尾像素索引**（精确像素跨度为 `w_inclusive = right - left + 1`、`h_inclusive = bottom - top + 1`）。工程还原建议：若下载到的图层实际宽高恰好等于 `(right - left + 1, bottom - top + 1)`，直接原尺寸贴到底图 `(x = left, y = top)` 处即可避免 `1 px` 重采样模糊；若为 `Seedream-5.5` 独立放大的图层，则将其缩放至目标框尺寸后放置到 `(left, top)`，最后按 `z_index` 升序依次叠放。
>    - 若还原至任意自定义 `W × H` 目标画布，则使用 `bounding_box.normalized`（`[0, 1000]` 千分位离散整数）：`x = left / 1000 × W`、`y = top / 1000 × H`、`w = (right - left) / 1000 × W`、`h = (bottom - top) / 1000 × H`。
> 4. **同步长耗时超时设置（`≥ 300s`）**：方舟 `/api/v3/images/generations` 为纯同步阻塞 HTTP 接口（无 `/async` 异步任务端点，且拆层不支持 `stream`），拆分 20–99 层并执行富文本 OCR 常耗时 **60–180 秒以上**；客户端及反向代理（Nginx `proxy_read_timeout` 等）务必将超时放宽至 **`≥ 300 秒`**，避免连接中途断开触发 `499 RequestCanceled`。
> 5. **最新统一 `arkruntime` SDK 与标准 `openai` 库 `extra_body` 透传规范**：
>    - **官方最新跨区统一 SDK**：火山方舟（中国区）与 BytePlus（海外区）现已合并推出统一独立包 — Python **`pip install --upgrade arkruntime`**（`from arkruntime import Ark, AsyncArk`，支持 `Ark.volc()` / `Ark.byteplus()` 或显式指定 `base_url`）、Go `github.com/volcengine/ark-runtime-go/arkruntime`、Java `com.volcengine:ark-runtime`（**须 `≥ 0.6.0`** 才支持 `CreateImageGenerationRequestImage` 与 5.0/5.5 拆层/OCR 类型），原生完整支持 `image`、`background`、`output_format`、`layer_decomposition*`、`safety_identifier` 及响应 `data[].text_recognition`、`usage.input_images`。
>    - **旧版分立 SDK 与标准 `openai` 客户端库注意**：早期的 `volcengine-python-sdk[ark]`（`volcenginesdkarkruntime`）与 `byteplus-python-sdk-v2`（`byteplussdkarkruntime`）属旧版分立包；而若直接使用标准 **`openai` Python SDK** 的 `client.images.generate(...)`，除 `output_format` 与 `background` 已被新版 OpenAI SDK 原生收录外，**连参考图 `"image"` 本身以及 `"watermark"`、`"layer_decomposition"`、`"layer_decomposition_options"`、`"optimize_prompt_options"`、`"sequential_image_generation*"`、`"safety_identifier"`、`"tools"` 均必须放入 `extra_body={...}` 字典中透传**（若自动全拆省略 `prompt`，则需改用 `client.post("/images/generations", ...)`）。

---

### 7.3.6 典型场景请求示例

#### 示例 A：海外 BytePlus Seedream 5.0 Lite 联网生图 + 组图 + 流式（国内组图+流式请换用 `doubao-seedream-4-0-260415` 并去掉 `tools` / `output_format`）
```json
{
  "model": "seedream-5-0-260128",
  "prompt": "结合 2026 年最新太空望远镜深空观测新闻，生成一组 3 张信息图风格科普海报",
  "tools": [
    { "type": "web_search" }
  ],
  "sequential_image_generation": "auto",
  "sequential_image_generation_options": {
    "max_images": 3
  },
  "size": "2K",
  "output_format": "png",
  "stream": true,
  "response_format": "url",
  "watermark": false
}
```

#### 示例 B：Seedream 5.0 Pro 交互式坐标编辑（`<point>x y</point>` 与 `<bbox>x1 y1 x2 y2</bbox>` 横纵序）
```json
{
  "model": "doubao-seedream-5-0-pro-260628",
  "image": "https://example.com/room.png",
  "prompt": "在 <bbox>100 150 400 500</bbox> 区域（x1=100, y1=150, x2=400, y2=500）添加一摞精装艺术画册，将 <point>750 680</point> 处的摆件替换为一杯陶瓷拿铁咖啡，其余构图保持不变并自然融合光影。",
  "size": "2K",
  "output_format": "png",
  "optimize_prompt_options": { "mode": "fast" },
  "response_format": "url",
  "watermark": false
}
```

#### 示例 C：Seedream 5.5 图层拆解 + 富文本 OCR（注意：严禁传 `background`；默认 `50 IPM` 下 `max_images` 单次勿超 `50`）
```json
{
  "model": "doubao-seedream-5-5-261028",
  "prompt": "将海报拆解为独立可编辑的主体、装饰与文字图层",
  "image": "https://example.com/poster.png",
  "layer_decomposition": true,
  "layer_decomposition_options": {
    "max_images": 20,
    "text_recognition": true
  },
  "size": "auto",
  "output_format": "png",
  "response_format": "url",
  "watermark": false
}
```

#### 示例 D：Seedream 5.5 原生 RGBA 透明底图像生成
```json
{
  "model": "doubao-seedream-5-5-261028",
  "prompt": "一只戴着复古飞行员护目镜的赛博机械橘猫半身贴纸插画，边缘干净利落",
  "size": "2K",
  "output_format": "png",
  "background": "transparent",
  "response_format": "url",
  "safety_identifier": "usr_9f86d081884c7d659a2feaa0c55ad015",
  "watermark": false
}
```

---

## 7.4 火山方舟 / BytePlus 响应与流式格式

### 7.4.1 标准非流式响应

```json
{
  "model": "doubao-seedream-5-5-261028",
  "created": 1794000000,
  "data": [
    {
      "url": "https://ark-content-generation-xxx.tos-cn-beijing.volces.com/...",
      "size": "2048x2048",
      "output_format": "png",
      "background": "transparent"
    }
  ],
  "usage": {
    "input_images": 0,
    "generated_images": 1,
    "output_tokens": 16384,
    "total_tokens": 16384
  },
  "safety_identifier": "usr_9f86d081884c7d659a2feaa0c55ad015"
}
```
> **响应字段与全系列现役模型计费规范**：
> - **各模型返回字段范围差异（切勿误当全模型公共字段）**：虽然官方 API 文档在 `data` 概述句中笼统将 `output_format` 与 `background` 列为公共返回字段，但实际**仅 `url`（或 `b64_json`）与 `size` 为全系列模型必返公共字段**：
>   - `data[].output_format`：**仅 `5.5`、`5.0-pro`、`5.0-flash` 返回** `"png"` 或 `"jpeg"`（`4.0`、`4.5` 以及支持请求端传 `output_format` 的海外 `5.0-lite` 在响应端均**不返回**该字段）。
>   - `data[].background`：**仅 `5.5` 返回**生成图的**实际透明类型** `"transparent"` 或 `"opaque"`（当请求传 `"auto"` 时由此字段获知最终是否含有透明/半透明像素；`5.0-pro` 与 `5.0-flash` 即使请求传了 `background="transparent"`，响应 `data[]` 中也**不返回** `background` 字段）。
> - `data[].error`：非流式组图生成（`sequential_image_generation="auto"`）中若单张子图因审核拦截失败，该位置返回 `{"error": {"code": "...", "message": "..."}}`，不影响同批次其他成功生成的图片，且 `usage.generated_images` 仅统计并计费成功生成的图片数。
> - `usage.input_images`、`output_tokens` 与**全系列现役 Seedream 模型官方计费速查**：
>   - `5.5` / `5.0-pro` / `5.0-flash` 在 `usage.input_images` 中返回本次实际输入的参考图张数；`usage.output_tokens` 按 **`floor(sum(image_width * image_height) / 256)`** 向下取整计算（不计输入文本 Token，`total_tokens` 恒等于 `output_tokens`；Prompt 文本与富文本 OCR 均不额外收费，安全审核拦截失败的图片不计费）。
>   - **`Seedream 5.5`（两段式“逐张输入图 + 三档输出像素”计费）**：① **输入参考图**（含拆层原图）：**每张均计费**，国内 `¥0.05/张`、海外 BytePlus `$0.008/张`；② **输出图像**（按单张实际像素面积 `P = width × height` 分 3 档，图层拆解时底图与各图层按各自实际输出像素面积逐张归档计费）：`P ≤ 2,601,123`（`1536² × 1.05² ≈ 2.60M` px，覆盖 `1K`/`1.5K` 全比例档）为 **`¥0.13/张` / `$0.020/张`**；`2,601,123 < P ≤ 4,624,220`（`2048² × 1.05² ≈ 4.62M` px，覆盖 `2K` 全比例档）为 **`¥0.23/张` / `$0.035/张`**；`4,624,220 < P ≤ 8,294,400`（最高 `2880×2880` 或 `3840×2160` 4K UHD）为 **`¥0.52/张` / `$0.079/张`**。
>   - **`Seedream 5.0 Pro`（“首张输入免费 + 两档输出像素 + 拆层半价”计费）**：① **输入参考图**：**第 1 张免费**，第 2 张起每张计费 `¥0.02/张` / `$0.003/张`；② **输出图像两档**（`P ≤ 2,601,123` vs `2,601,123 < P ≤ 4,624,220`）：常规生图/编辑为 **`¥0.30/张`、`¥0.60/张`**（海外 **`$0.045/张`、`$0.090/张`**）；**开启 `layer_decomposition=true` 图层拆解时按常规输出单价的 50% 折算**，即每张底图/图层为 **`¥0.15/张`、`¥0.30/张`**（海外 **`$0.0225/张`、`$0.045/张`**）。
>   - **`Seedream 5.0 Flash`（一口价高速计费）**：输入参考图**免费**；成功输出图像（含底图与图层）统一 **`¥0.12/张`**（国内）/ **`$0.018/张`**（海外 BytePlus），不按分辨率分档。
>   - **`Seedream 4.0` / `4.5` / `5.0 Lite`（按成功输出张数一口价，输入参考图均免费）**：`Seedream 4.0` 国内 **`¥0.20/张`**、海外 **`$0.030/张`**；海外现役 `Seedream 5.0 Lite`（`seedream-5-0-260128`）为 **`$0.035/张`**；海外现役 `Seedream 4.5`（`seedream-4-5-251128`）为 **`$0.040/张`**。
>   - **SDK 解析提示**：读取 `usage.input_images` 与 `data[].text_recognition` 请使用最新统一 `arkruntime` SDK（若用标准 `openai` 客户端或旧版 SDK，扩展字段需从 `item.model_extra` 或原始 JSON 读取）。
> - 海外 BytePlus `seedream-5-0-260128` 启用联网生图时，历史/部分通道响应在 `usage.tool_usage.web_search` 中返回检索次数（受 `2026-12-11` BytePlus `image-generation-api` 文档移除 `tools` 字段但 `model-list` 仍保留 Web Search 标注的文档漂移影响，客户端解析层请按可选字段做兼容读取）。

### 7.4.2 SSE 流式响应事件规范（`stream: true`，仅 4.0 / 4.5 / 5.0-lite）

服务端以标准 SSE 帧（`event: <事件类型>\ndata: <JSON>\n\n`）按顺序推送如下事件，末尾以 `data: [DONE]` 结束：

1. **单图生成成功 (`image_generation.partial_succeeded`)**（若 `response_format="b64_json"`，则以 `b64_json` 字段替代 `url`）：
```json
{
  "type": "image_generation.partial_succeeded",
  "model": "doubao-seedream-4-0-260415",
  "created": 1794000000,
  "image_index": 0,
  "url": "https://...",
  "size": "2048x2048"
}
```

2. **单图生成失败 (`image_generation.partial_failed`)**：
   > **中断与继续规则区分**：若单张图因**内容安全审核拦截（`400 *SensitiveContentDetected*`）**失败，模型将继续生成同请求中的剩余图片；但若发生**内部服务错误（`500 InternalServiceError`）**，模型将终止后续图片生成。
```json
{
  "type": "image_generation.partial_failed",
  "model": "doubao-seedream-4-0-260415",
  "created": 1794000000,
  "image_index": 2,
  "error": {
    "code": "OutputImageSensitiveContentDetected",
    "message": "The request failed because the output image may contain sensitive information."
  }
}
```

3. **流式任务完成汇总 (`image_generation.completed`)**：
```json
{
  "type": "image_generation.completed",
  "model": "doubao-seedream-4-0-260415",
  "created": 1794000000,
  "usage": {
    "generated_images": 2,
    "output_tokens": 32768,
    "total_tokens": 32768
  }
}
```

4. **流级异常事件 (`error`)**：当流式通道自身发生请求级异常时推送 `{"error": {"code": "...", "message": "..."}}`。

> **官方流式文档与 Python 示例代码勘误提醒**：
> - 中英文官方《图片生成教程》中的 `arkruntime` Python 流式示例代码存在两处硬伤：① 误写了 Java 方法 `event.error.code.equal("InternalServiceError")`（Python 运行直接抛 `AttributeError`，应改为 `== "InternalServiceError"`）；② 在 `response_format="url"` 下多余监听了方舟并不存在的 OpenAI 事件名 `image_generation.partial_image` 并读取 `len(event.b64_json)`。实际 SSE 仅推送上方 **4 类事件**。
> - 中文《流式响应事件》文档（`1824137`）示例将 `size` 误印为 Unicode 乘号 `"2048×2048"`，服务端真实返回恒为半角小写字母 `"2048x2048"`。

#### 顶层 HTTP 错误响应与高频错误码 / IPM 限流速查
当鉴权失败、缺参、或传入当前模型不支持的字段（例如对 `5.0-pro` / `5.5` 传 `stream: true`、`sequential_image_generation`、`tools`，或图层拆解时传 `background`）时，网关直接返回 HTTP 4xx/5xx 状态码与顶层 JSON 错误体：

```json
{
  "error": {
    "code": "InvalidParameter",
    "message": "The parameter `stream` is not supported by model doubao-seedream-5-5-261028.",
    "param": "stream",
    "type": "BadRequest"
  }
}
```

| HTTP 状态码 | 典型 `error.code` | 触发原因与排查要点 |
| :---: | :--- | :--- |
| `400` | `InvalidParameter` / `InvalidParameter.UnsupportedParameter` / `MissingParameter` | 参数超出模型阈值（如 `5.5` 自定义像素超 `8,294,400`，或对 `4.5`/`5.0-lite` 传 `1024x1024`）、传入不支持的参数（如拆层传 `background`、对 `5.5`/`5.0-pro`/`5.0-flash` 传 `stream` 或 `sequential_image_generation`、透传了 OpenAI 的 `n`/`quality`/`style`）或缺少必填项 |
| `400` | `InvalidImageURL.EmptyURL` / `InvalidImageURL.InvalidFormat` | 参考图 URL 不可达、格式不受支持，或 **Base64 Data URI 中 `<IMAGE_FORMAT>` 未用小写字母**（如写了 `data:image/PNG;base64,...`） |
| `400` | `InputTextSensitiveContentDetected` / `InputImageSensitiveContentDetected` / `OutputImageSensitiveContentDetected`（含 `.PolicyViolation` / `.PrivacyInformation` / `.DeepFake` 子码） | 输入提示词、参考图或输出图像触发平台内容安全护栏拦截（中国区接入风险识别链路时亦可能返回 `*RiskDetection`） |
| `400` | `InvalidSubscription` | 调用订阅专属端点（`/api/plan/v3` 或 `/api/coding/v3`）时账号未订阅生效套餐、套餐已过期，或混用了非套餐专属 API Key（**注意**：该码 HTTP 状态为 `400`，但返回体 `error.type` 固定为 **`"Forbidden"`** 而非 `"BadRequest"`！） |
| `401` | `AuthenticationError` / `InvalidAccountStatus` | API Key 缺失、格式错误、已吊销、跨区混用（国内 `volces.com` 与海外 `bytepluses.com`、海外 `ap-southeast` 与 `eu-west` Key 严格隔离），或账户状态异常（**注意**：`InvalidAccountStatus` 的 HTTP 状态为 `401`，但 `error.type` 同样为 **`"Forbidden"`**，客户端切勿仅凭 `error.type` 映射 HTTP 状态码） |
| `403` | `AccountOverdueError` / `OperationDenied.ServiceOverdue` / `OperationDenied.ServiceNotOpen` | 账户欠费停服，或模型服务不可用/未激活 |
| `404` | `ModelNotOpen` / `InvalidEndpointOrModel.NotFound` / `InvalidEndpointOrModel.ModelIDAccessDisabled` / `UnsupportedModel` / `PathNotFound` | 模型未在控制台开通、推理接入点不存在、调用了已关停下线（EOS）型号、AK/SK 鉴权误传了 Model ID、**向订阅端点传入了不支持套餐的模型名 / 误拿生图模型调 `/api/coding/v3`（`UnsupportedModel`）**，或**误调了不存在的 `/api/v3/images/edits` 路径（`PathNotFound`）** |
| `429` | `ModelAccountIpmRateLimitExceeded` / `QuotaExceeded.AgentPlanQuotaExceeded` / `SetLimitExceeded` | 超出账号每分钟生成图片数（IPM）上限、**Agent Plan 订阅周期/窗口 AFP 配额耗尽**，或触达控制台设置的“安心体验模式/用量上限”（`SetLimitExceeded`）。**注意最新限流约束**：自 **2026-12-05** 起，**Seedream 5.5** 国内外默认限流统一为 **`50 IPM`**（其余现役 Seedream 模型默认 **`500 IPM`**）；组图与图层拆解按 `max_images`（`5.0-pro`/`5.0-flash` 拆层固定按 `17`）在请求开始时**全额预扣 IPM**，故默认 `50 IPM` 账户单次传 `max_images > 50` 会直接报 `429` |
| `499` | `RequestCanceled` | 客户端或中间网关（如 Nginx/Cloudflare）在服务端完成生图前超时主动断开连接（多图层拆解 + OCR 常需 60–180s+，建议客户端超时设为 `≥ 300s`） |
| `500` | `InternalServiceError` | 服务端内部异常（组图流式下遇 `500` 会终止后续子图生成），建议指数退避重试 |

### 7.4.3 图层拆解与富文本 OCR 响应（Seedream 5.0 Pro / Flash / 5.5）

`data[0]` 恒为 `z_index: 0` 的底图（不返回 `bounding_box` 与 `text_recognition`），后续按 `z_index` 递增返回各独立透明 PNG 图层、在输出底图坐标系中的绝对/归一化边界框，以及（**仅 `Seedream-5.5`** 开启 `text_recognition: true` 且当前层被判定为规整文字时）富文本 OCR 结构（**注**：`5.0-pro` 与 `5.0-flash` 的拆层响应不返回 `data[].background` 与 `data[].text_recognition`，且子图层 `size` 直接为底图局部裁剪框像素尺寸）：

```json
{
  "created": 1794000000,
  "model": "doubao-seedream-5-5-261028",
  "data": [
    {
      "url": "https://.../base_image.png",
      "size": "2048x2048",
      "output_format": "png",
      "background": "opaque",
      "z_index": 0
    },
    {
      "url": "https://.../layer_1.png",
      "size": "2248x468",
      "output_format": "png",
      "background": "transparent",
      "z_index": 1,
      "name": "主标题与倾斜副标题文字",
      "description": "黄色无衬线粗体大标题与略微逆时针倾斜的白色副标题文字图层",
      "bounding_box": {
        "absolute": [383, 120, 1655, 384],
        "normalized": [187, 59, 808, 188]
      },
      "text_recognition": {
        "text": "Seedream Title\nSubtitle Here",
        "lines": [
          {
            "bounding_box": {
              "absolute": [383, 120, 1000, 248],
              "normalized": [187, 59, 488, 121]
            },
            "unrotated_bounding_box": {
              "absolute": [383, 120, 1000, 248],
              "normalized": [187, 59, 488, 121]
            },
            "rotation_angle": 0.0,
            "runs": [
              {
                "text": "Seedream Title",
                "style": {
                  "similar_font_family": "Barlow",
                  "font_size": 112.5,
                  "letter_spacing": 0,
                  "foreground_color": "#FFCC00",
                  "bold": true,
                  "italic": false,
                  "underline": false,
                  "strikethrough": false,
                  "shadow": false,
                  "translucent": false
                }
              }
            ]
          },
          {
            "bounding_box": {
              "absolute": [383, 252, 1655, 384],
              "normalized": [187, 123, 808, 188]
            },
            "unrotated_bounding_box": {
              "absolute": [385, 274, 1653, 362],
              "normalized": [188, 134, 807, 177]
            },
            "rotation_angle": -2.0,
            "runs": [
              {
                "text": "Subtitle Here",
                "style": {
                  "similar_font_family": "Inter",
                  "font_size": 64.0,
                  "letter_spacing": 1.5,
                  "foreground_color": "#FFFFFF",
                  "bold": false,
                  "italic": false,
                  "underline": false,
                  "strikethrough": false,
                  "shadow": true,
                  "translucent": false
                }
              }
            ]
          }
        ]
      }
    }
  ],
  "usage": {
    "input_images": 1,
    "generated_images": 2,
    "output_tokens": 20493,
    "total_tokens": 20493
  }
}
```
> **富文本 OCR 与坐标系关键规范**：
> 1. **`runs[].style` 字段细节与倾斜文本几何重建**：所有 10 项视觉属性均嵌套在 `runs[].style` 对象内（`lines[]` 对象自身无 `text` 字段，需按序拼接 `runs[].text` 得到单行文本）：
>    - `similar_font_family`：匹配的近似字体族名，官方字库覆盖 **`101` 种常用中文字体**（如思源黑体、思源宋体、阿里巴巴普惠体、苹方、微软雅黑、HarmonyOS Sans、华文楷体等）与 **`127` 种常用非中文字体**；无法识别或置信度不足时返回 `"unknown"`；
>    - `foreground_color`：大写十六进制 `#RRGGBB`（不含 Alpha 通道）；
>    - `font_size`（`> 0`，最多 1 位小数）与 `letter_spacing`（`≥ 0`，附加字间距，负字距统一返回 `0`，最多 1 位小数）：**与 `absolute` 坐标一样，均以返回底图（`z_index: 0`）的像素尺寸为统一参考基准**（与单张输出图层图片自身的放大 `size` 无关；若在缩放后的目标画布上重建文字，`font_size` 与 `letter_spacing` 须随坐标同倍率缩放；无法估算时该字段不返回）；
>    - `rotation_angle` 与 `unrotated_bounding_box`：`rotation_angle` 为整行相对底图水平轴的旋转角，范围 `[-90, 90]` 度（顺时针为正，逆时针为负，最多 1 位小数；斜体字形倾斜不计入此旋转角）。**倾斜文字重建方式**：当 `rotation_angle ≠ 0` 时，应以 `unrotated_bounding_box` 作为未旋转前的排版框位置与尺寸基准，并以 `unrotated_bounding_box.absolute` 的中心 **`((left + right) / 2, (top + bottom) / 2)`** 为旋转中心按 `rotation_angle` 旋转整行文本；当模型无法识别有效文字排版几何时，`rotation_angle` 与 `unrotated_bounding_box` 均不返回。
> 2. **坐标系一致性**：响应中所有 `bounding_box.absolute`（像素值）与 `bounding_box.normalized`（`[0, 1000]` 千分位离散整数）均为 **`[left, top, right, bottom]`（即 `[x1, y1, x2, y2]` 横纵序）**；请求 `prompt` 交互编辑标签 `<point>x y</point>` 与 `<bbox>x1 y1 x2 y2</bbox>` **同样为 `[x1, y1, x2, y2]` 横纵序**（仅归一化网格上限为 `0–999`）。

---

## 7.5 火山方舟 / BytePlus 官方参考链接

- **火山引擎·火山方舟（中国区 Volcengine Ark）**：
  - 图片生成 API 参考（`POST /api/v3/images/generations`）：https://www.volcengine.com/docs/82379/1541523
  - 图片生成教程总览：https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=zh
  - 图片生成流式响应事件规范（SSE）：https://www.volcengine.com/docs/82379/1824137
  - Seedream 5.5 使用指南（图层拆分 & 富文本 OCR）：https://www.volcengine.com/docs/82379/2833740
  - Seedream 5.5 富文本 OCR 支持字体清单（101 中文 + 127 非中文字体）：https://docs.volcengine.com/docs/ark/ocr-supported-fonts?lang=zh
  - Seedream 5.0 Pro / Flash 使用指南：https://docs.volcengine.com/docs/ark/seedream-5-0-pro?lang=zh
  - Seedream 5.0 Pro / Flash 交互式编辑指南（`<point>` & `<bbox>`）：https://www.volcengine.com/docs/82379/2582775
  - 方舟模型列表与计费价格说明：https://www.volcengine.com/docs/82379/1330310 · https://www.volcengine.com/docs/82379/1544106
  - 方舟模型下线公告（EOS 时间表）：https://www.volcengine.com/docs/82379/1350667
  - 方舟错误码参考（HTTP 状态码与 `error.code`）：https://docs.volcengine.com/docs/ark/error-codes?lang=zh
  - 基础 URL 与鉴权方式（API Key / AK-SK）及统一 Python SDK：https://www.volcengine.com/docs/82379/1298459 · https://docs.volcengine.com/docs/ark/base-url-and-authentication?lang=zh · https://pypi.org/project/arkruntime/
- **BytePlus ModelArk（海外区）**：
  - Image Generation API Reference：https://docs.byteplus.com/en/docs/modelark/image-generation-api
  - Image Generation Tutorial Overview：https://docs.byteplus.com/en/docs/modelark/image-generation-tutorial
  - Image Generation Streaming Responses：https://docs.byteplus.com/en/docs/modelark/image-generation-streaming-responses
  - Dola-Seedream-5.5 Tutorial（Layer Decomposition & Rich-Text OCR）：https://docs.byteplus.com/en/docs/modelark/seedream-5-5
  - Rich-Text OCR Supported Fonts（101 Chinese + 127 Non-Chinese）：https://docs.byteplus.com/en/docs/modelark/ocr-supported-fonts
  - Dola-Seedream-5.0-pro / flash Tutorial：https://docs.byteplus.com/en/docs/modelark/seedream-5-0-pro
  - Interactive Editing Guide（`<point>` & `<bbox>`）：https://docs.byteplus.com/en/docs/modelark/seedream-5-0-pro-editing-guide
  - Model Catalog & Region Availability：https://docs.byteplus.com/en/docs/modelark/model-list · https://docs.byteplus.com/en/docs/modelark/region-availability
  - Model Deprecation Notice & Error Codes：https://docs.byteplus.com/en/docs/modelark/model-deprecation-notice · https://docs.byteplus.com/en/docs/modelark/error-codes
  - Base URL and Authentication：https://docs.byteplus.com/en/docs/modelark/base-url-and-authentication

---

> [← 返回总目录](./README.md) · 上一章：[6. 阿里百炼 / Qwen Images JSON](./06-aliyun-dashscope.md) · 下一章：[8. xAI / Grok 原生](./08-xai-grok.md)
