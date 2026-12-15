import { tr } from '@/lib/i18n'
import { modelTargetKey, type ModelTarget } from '@/types/studio'

const ACRONYM_MAP: Record<string, string> = {
  gpt: 'GPT',
  chatgpt: 'ChatGPT',
  flux: 'FLUX',
  glm: 'GLM',
  sd: 'SD',
  sd3: 'SD3',
  sdxl: 'SDXL',
  xl: 'XL',
  hd: 'HD',
  uhd: 'UHD',
  hq: 'HQ',
  svg: 'SVG',
  rgb: 'RGB',
  rgba: 'RGBA',
  t2i: 'T2I',
  i2i: 'I2I',
  mai: 'MAI',
  ai: 'AI',
  cogview: 'CogView',
  seededit: 'SeedEdit',
}

function formatSingleToken(token: string): string {
  if (!token) return ''
  const lower = token.toLowerCase()

  if (ACRONYM_MAP[lower]) return ACRONYM_MAP[lower]

  // 处理带点号的前缀词，如 `flux.2` → `FLUX.2`、`flux.1.1` → `FLUX.1.1`、`sd3.5` → `SD3.5`
  const dotIdx = token.indexOf('.')
  if (dotIdx > 0) {
    const head = token.slice(0, dotIdx)
    const rest = token.slice(dotIdx)
    const headLow = head.toLowerCase()
    if (ACRONYM_MAP[headLow]) return `${ACRONYM_MAP[headLow]}${rest}`
    if (/^v\d+$/i.test(head)) return `V${head.slice(1)}${rest}`
  }

  // 版本号 `v3` / `v4` → `V3` / `V4`
  if (/^v\d+(?:\.\d+)*$/i.test(token)) {
    return `V${token.slice(1)}`
  }

  // `wan2.7` / `wanx2.1` → `Wan 2.7` / `Wanx 2.1`
  const attachedVer = lower.match(/^(wanx?)(\d+(?:\.\d+)*)$/)
  if (attachedVer) {
    const brand = attachedVer[1][0].toUpperCase() + attachedVer[1].slice(1)
    return `${brand} ${attachedVer[2]}`
  }

  // 纯数字或小数版本号原样保留
  if (/^\d+(?:\.\d+)*$/.test(token)) return token

  return token[0].toUpperCase() + token.slice(1)
}

/**
 * 模型简称提炼规则（零词义丢失）：
 * 1. 若带 `公司/` 命名空间前缀（如 `openai/`、`bytedance-seed/`、`fal-ai/`），仅剥离第一段厂商目录与末尾 `:tag`；无 `/` 的纯裸模型名保留原样。
 * 2. 仅剥离末尾的纯数字构建号/日期后缀（3-8 位纯数字如 `-001`、`-1212`、`-250415`、`-20261201`，以及 `-05-20` 月日后缀），绝不误删 `1`/`2`/`3`/`01`/`2.6`/`5-0` 等真实版本号。
 * 3. 其余所有词汇（包括 `Sunburst`、`Flare`、`Flash`、`Lite`、`Pro`、`Ultra`、`Preview` 等）100% 完整保留，仅做横杠双数字版本号（`5-0` → `5.0`）与首字母规范化。
 */
export function formatAutoModelShortName(rawModel: string): string {
  const trimmed = String(rawModel || '').trim()
  if (!trimmed) return tr('未指定模型', 'Unspecified Model')

  // 1. 剥离 `:free` / `@latest` 标签与首段 `company/` 厂商前缀
  let s = trimmed.replace(/[:@][a-z0-9._-]+$/i, '')
  if (s.includes('/')) {
    s = s.replace(/^[^/]+\//, '')
  }

  // 2. 循环剥离末尾纯数字构建/日期后缀（如 `-250415`、`-20261201`、`-1212`、`-001`、`-05-20`）
  const trailingNumericNoise =
    /[-_](?:\d{3,8}|(?:0[1-9]|1[0-2])[-_](?:0[1-9]|[12]\d|3[01]))$/
  while (trailingNumericNoise.test(s)) {
    s = s.replace(trailingNumericNoise, '')
  }

  // 保护 `dall-e` 连写词不被拆成 `Dall E`
  s = s.replace(/\bdall[-_]e\b/gi, 'DALL·E')

  // 3. 按分隔符拆词，合并相邻单数字版本号（如 `5-0` → `5.0`、`1-5` → `1.5`），其余全部保留
  const rawTokens = s.split(/[-_/\s]+/).filter(Boolean)
  const mergedTokens: string[] = []
  for (let i = 0; i < rawTokens.length; i++) {
    const cur = rawTokens[i]
    const next = rawTokens[i + 1]
    if (/^\d$/.test(cur) && next !== undefined && /^\d$/.test(next)) {
      mergedTokens.push(`${cur}.${next}`)
      i += 1
    } else {
      mergedTokens.push(cur)
    }
  }

  const formatted = mergedTokens
    .map((tok) => (tok === 'DALL·E' ? tok : formatSingleToken(tok)))
    .join(' ')
    .trim()

  return formatted || trimmed
}

/**
 * 优先读取用户自定义简称（`${providerId}::${model}`），否则回退到自动提炼的简称。
 */
export function resolveModelDisplayName(
  aliases: Record<string, string>,
  model: string,
  providerId?: string,
): string {
  if (!model) return tr('未指定模型', 'Unspecified Model')
  if (providerId) {
    const exact = aliases[modelTargetKey({ providerId, model })]?.trim()
    if (exact) return exact
  }
  const byModel = aliases[model]?.trim()
  if (byModel) return byModel
  if (!providerId) {
    const suffix = `::${model}`
    for (const [k, v] of Object.entries(aliases)) {
      if (k.endsWith(suffix) && v?.trim()) return v.trim()
    }
  }
  return formatAutoModelShortName(model)
}

export function resolveTargetDisplayName(
  aliases: Record<string, string>,
  target: ModelTarget,
): string {
  return resolveModelDisplayName(aliases, target.model, target.providerId)
}

/**
 * 将对比台历史条目里的冗长原始模型名（如 `L1 · google/gemini-nano-banana-3`）实时替换为当前简称。
 */
export function formatCompareItemLabel(
  label: string,
  model: string | undefined,
  aliases: Record<string, string>,
): string {
  if (!model) return label
  const short = resolveModelDisplayName(aliases, model)
  if (short && label.includes(model)) {
    return label.replace(model, short)
  }
  return label
}
