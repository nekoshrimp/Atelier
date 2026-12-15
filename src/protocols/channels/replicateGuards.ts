import { tr } from '@/lib/i18n'
import { ApiError } from '../http'

/**
 * 11 §11.2 & §11.3 & §11.4.5：Replicate 已下架 404 模型、音视频同名陷阱与非阻塞迁移提示守卫
 * 独立轻量文件：供 `testProviderConnection` 与 `executeReplicate` 共同引用，避免首屏拉入重型执行器。
 */
export function checkReplicateModelGuard(model: string): { warning?: string } {
  const clean = model.trim().toLowerCase().replace(/^\/+/, '').split(':')[0]
  if (/^google\/imagen-(?:3|4)(?:-(?:ultra|fast))?$/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `Replicate 官方仓库已随 Google 上游停服下架 ${model}（必返 HTTP 404），请切换至 google/nano-banana-3 / google/nano-banana-2.1 / google/nano-banana-2-lite`,
        `${model} has been removed from Replicate (HTTP 404). Migrate to google/nano-banana-3, google/nano-banana-2.1, or google/nano-banana-2-lite.`,
      ),
    )
  }
  if (/^openai\/gpt-image-1(?:\.5)?$/i.test(clean)) {
    throw new ApiError(
      'configuration',
      tr(
        `Replicate 已随 OpenAI 上游关停下架 ${model}（必返 HTTP 404），请直接切换至 openai/gpt-image-2.6-sunburst 或 openai/gpt-image-2.6-flare`,
        `${model} has been removed from Replicate (HTTP 404). Switch to openai/gpt-image-2.6-sunburst or openai/gpt-image-2.6-flare.`,
      ),
    )
  }
  if (clean === 'black-forest-labs/flux-3' || clean === 'black-forest-labs/flux-video-upscale') {
    throw new ApiError(
      'configuration',
      tr(
        `${model} 是 BFL 音视频模型（输出 .mp4）而非纯生图模型，请改用 black-forest-labs/flux-3.1-image 或 black-forest-labs/flux-3-image`,
        `${model} is a BFL audio-video model (.mp4), not an image model. Use black-forest-labs/flux-3.1-image or black-forest-labs/flux-3-image.`,
      ),
    )
  }
  if (clean === 'openai/gpt-image-2') {
    return {
      warning: tr(
        '提示：openai/gpt-image-2 计划于 2027-02-10 停服且不支持透明背景，建议优先使用 openai/gpt-image-2.6-sunburst 或 2.6-flare',
        'Note: openai/gpt-image-2 is scheduled for sunset on 2027-02-10 and does not support transparent backgrounds; prefer 2.6-sunburst or 2.6-flare.',
      ),
    }
  }
  if (clean === 'black-forest-labs/flux-canny-pro' || clean === 'black-forest-labs/flux-depth-pro') {
    return {
      warning: tr(
        `提示：BFL 原生已于 2025-10-31 停用 ${model} 商业上游，如调用失败请改用开源官方版 -dev 或迁移至 FLUX.2 / FLUX.3`,
        `Note: BFL retired upstream ${model} on 2025-10-31. Use the official -dev variant or migrate to FLUX.2 / FLUX.3 if unavailable.`,
      ),
    }
  }
  if (clean === 'xai/grok-imagine-image-quality') {
    return {
      warning: tr(
        '提示：xai/grok-imagine-image-quality 现为兼容路由，底层固定运行 Grok 2.0 low 质量档（非最高画质）；追求最佳画质请直接选用 xai/grok-imagine-image-2（quality="medium"）',
        'Note: xai/grok-imagine-image-quality is now a legacy alias backed by Grok 2.0 low quality; use xai/grok-imagine-image-2 (quality="medium") for highest detail.',
      ),
    }
  }
  if (clean === 'bytedance/seedream-5.5' || clean === 'bytedance/seedream-5-flash') {
    return {
      warning: tr(
        `提示：Replicate 官方注册表当前最新 Seedream 型号为 bytedance/seedream-5-pro 与 bytedance/seedream-5-lite，${model} 可能尚未上架`,
        `Note: latest official Seedream slugs on Replicate are bytedance/seedream-5-pro and bytedance/seedream-5-lite; ${model} may not be listed yet.`,
      ),
    }
  }
  return {}
}
