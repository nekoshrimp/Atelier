import { tr } from '@/lib/i18n'
import {
  getPngJpegFormats,
  makeCustomPixelSizeControl,
  makeDisableSafetyCheckerControl,
  makeNegativePromptControl,
  makeSeedControl,
  type IsolatedModelSpec,
  type OptionItem,
} from '../../shared'

export const ideogramV4Spec: IsolatedModelSpec = {
  id: 'ideogram:v4',
  matches: ({ lower }) =>
    lower.includes('ideogram') &&
    !lower.includes('p-image') &&
    (/ideogram[-_./]?v?4(?=$|[-_./:@])/i.test(lower) || /ideogram\/vector\//i.test(lower)),
  buildSchema: ({ protocol, lower }) => {
    if (protocol === 'replicate') {
      const isV4Base = /ideogram-v4-(?:turbo|balanced|quality)/i.test(lower)
      const is45 = /ideogram-4-5(?=$|[-:@])/i.test(lower) && !/precise-edit/i.test(lower)
      const is46 = /ideogram-4-6(?=$|[-:@])/i.test(lower) && !/precise-edit/i.test(lower)
      const isPreciseEdit = /ideogram-4-[56]-precise-edit/i.test(lower)
      const is46Precise = /ideogram-4-6-precise-edit/i.test(lower)
      const qualityOpts: OptionItem[] = [
        { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
        { value: 'very_low', label: 'Very Low (≤2K)' },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ]
      if (isV4Base) {
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: 'Ideogram V4 (Replicate)',
          sizeMode: 'none',
          ratios: [],
          resolutions: [],
          fixedSizes: [],
          qualities: [],
          formats: [],
          maxCount: 1,
          supportsImage26Extras: false,
          controls: [
            makeCustomPixelSizeControl('1024x1024', tr('可选精确像素尺寸 (resolution)', 'Optional Pixel Resolution')),
          ],
          defaults: { n: 1 },
        }
      }
      if (isPreciseEdit) {
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: is46Precise
            ? tr('Ideogram 4.6 Precise Edit（8K 局部精修 · Replicate）', 'Ideogram 4.6 Precise Edit (Replicate)')
            : 'Ideogram 4.5 Precise Edit (Replicate)',
          sizeMode: 'none',
          ratios: [],
          resolutions: [],
          fixedSizes: [],
          qualities: qualityOpts,
          formats: [],
          maxCount: 8,
          supportsImage26Extras: false,
          controls: [
            ...(is46Precise
              ? [
                  {
                    kind: 'text' as const,
                    key: 'bboxList' as const,
                    label: tr(
                      '局部精修窗口 (context_window：auto / none / y_min,x_min,y_max,x_max)',
                      'Context Window (auto / none / y_min,x_min,y_max,x_max)',
                    ),
                    placeholder: 'auto',
                    fullWidth: true,
                  },
                ]
              : []),
            makeSeedControl(),
          ],
          defaults: { n: 1 },
        }
      }
      if (is45) {
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: tr('Ideogram 4.5（1K 严格 8 项 · Replicate）', 'Ideogram 4.5 (1K · Replicate)'),
          sizeMode: 'fixed-sizes',
          ratios: [],
          resolutions: [],
          fixedSizes: [
            { value: 'source', label: tr('source 默认 (匹配源图/1K)', 'source (Default)') },
            { value: '1024x1024', label: '1:1 (1024×1024)' },
            { value: '1280x896', label: tr('1280×896 (须带源图)', '1280×896 (images required)') },
            { value: '896x1280', label: tr('896×1280 (须带源图)', '896×1280 (images required)') },
            { value: '1344x768', label: tr('1344×768 (须带源图)', '1344×768 (images required)') },
            { value: '768x1344', label: tr('768×1344 (须带源图)', '768×1344 (images required)') },
            { value: '1536x640', label: tr('1536×640 (须带源图)', '1536×640 (images required)') },
            { value: '640x1536', label: tr('640×1536 (须带源图)', '640×1536 (images required)') },
          ],
          qualities: qualityOpts,
          formats: [],
          maxCount: 8,
          supportsImage26Extras: false,
          controls: [makeSeedControl()],
          defaults: { size: 'source', n: 1 },
        }
      }
      if (is46) {
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: tr('Ideogram 4.6（最高 4K · 5图编辑 · Replicate）', 'Ideogram 4.6 (Up to 4K · Replicate)'),
          sizeMode: 'fixed-sizes',
          ratios: [],
          resolutions: [],
          fixedSizes: [
            { value: 'auto', label: tr('auto 默认 (自动 2K)', 'auto (Default 2K)') },
            { value: 'auto_2k', label: 'auto_2k (2K)' },
            { value: 'auto_4k', label: 'auto_4k (4K)' },
            { value: 'source', label: tr('source (须带参考图)', 'source (images required)') },
            { value: '1024x1024', label: '1:1 1K (1024×1024)' },
            { value: '2048x2048', label: '1:1 2K (2048×2048)' },
            { value: '4096x4096', label: '1:1 4K (4096×4096)' },
            { value: '2560x1440', label: '16:9 2K (2560×1440)' },
            { value: '1440x2560', label: '9:16 2K (1440×2560)' },
            { value: '3840x2160', label: '16:9 4K (3840×2160)' },
            { value: '2160x3840', label: '9:16 4K (2160×3840)' },
          ],
          qualities: qualityOpts,
          formats: [],
          maxCount: 8,
          supportsImage26Extras: false,
          controls: [makeSeedControl()],
          defaults: { size: 'auto', n: 1 },
        }
      }
    }
    if (protocol === 'fal') {
      const isVector = /ideogram\/vector\//i.test(lower)
      const isI2V = /image-to-vector$/i.test(lower)
      const isV46 = /v4\.6/i.test(lower)
      const isV45 = /v4\.5/i.test(lower)
      const isEdit = /\/edit$/i.test(lower)
      if (isVector) {
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: isI2V ? 'Ideogram Vector Image-to-Vector (fal)' : 'Ideogram Vector SVG (fal)',
          sizeMode: isI2V ? 'none' : 'ratio-only',
          ratios: isI2V
            ? []
            : [
                'auto',
                '1:1',
                '16:9',
                '9:16',
                '4:3',
                '3:4',
                '3:2',
                '2:3',
                '16:10',
                '10:16',
                '4:1',
                '1:4',
              ],
          resolutions: [],
          fixedSizes: [],
          qualities: isI2V
            ? []
            : [
                { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ],
          formats: [{ value: 'svg', label: tr('SVG 矢量', 'SVG') }],
          maxCount: isI2V ? 1 : 8,
          supportsImage26Extras: false,
          controls: [makeSeedControl()],
          defaults: { ratio: isI2V ? '' : 'auto', outputFormat: 'svg', n: 1 },
        }
      }
      if (isV45 || isV46) {
        const allowVeryLow = isV46 || isEdit
        return {
          specId: 'ideogram:v4',
          adapted: true,
          familyLabel: isV46
            ? isEdit
              ? 'Ideogram V4.6 Edit (fal)'
              : 'Ideogram V4.6 (fal)'
            : isEdit
              ? 'Ideogram V4.5 Edit (fal)'
              : 'Ideogram V4.5 (fal)',
          sizeMode: 'ratio-only',
          ratios: ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
          resolutions: [],
          fixedSizes: [],
          qualities: [
            { value: '', label: tr('默认 (Medium)', 'Default (Medium)') },
            ...(allowVeryLow ? [{ value: 'very_low', label: 'Very Low' }] : []),
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ],
          formats: [],
          maxCount: 8,
          supportsImage26Extras: false,
          controls: [
            {
              kind: 'pills',
              key: 'background',
              label: tr('背景透明 (background)', 'Background'),
              options: [
                { value: '', label: tr('默认', 'Default') },
                ...(isV45 ? [{ value: 'auto', label: 'Auto' }] : []),
                { value: 'opaque', label: tr('不透明', 'Opaque') },
                { value: 'transparent', label: tr('透明底 RGBA', 'Transparent') },
              ],
            },
            ...(!isEdit
              ? [
                  {
                    kind: 'boolean' as const,
                    key: 'promptExtend' as const,
                    label: tr('Magic Prompt 扩写 (enable_prompt_expansion)', 'Magic Prompt'),
                    allowDefault: true,
                    trueLabel: tr('开启', 'On'),
                    falseLabel: tr('关闭', 'Off'),
                  },
                ]
              : []),
            makeCustomPixelSizeControl('1024x1024'),
            makeDisableSafetyCheckerControl(),
            makeSeedControl(),
          ],
          defaults: { ratio: 'auto', n: 1 },
        }
      }
      return {
        specId: 'ideogram:v4',
        adapted: true,
        familyLabel: 'Ideogram V4 (fal)',
        sizeMode: 'ratio-only',
        ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: getPngJpegFormats(),
        maxCount: 4,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'renderingSpeed',
            label: tr('渲染速度档位 (rendering_speed)', 'Rendering Speed'),
            options: [
              { value: 'BALANCED', label: tr('Balanced 均衡', 'Balanced') },
              { value: 'TURBO', label: tr('Turbo 快速', 'Turbo') },
              { value: 'QUALITY', label: tr('Quality 精绘', 'Quality') },
            ],
          },
          makeCustomPixelSizeControl('1024x1024'),
          makeDisableSafetyCheckerControl(),
          makeSeedControl(),
        ],
        defaults: { ratio: '1:1', renderingSpeed: 'BALANCED', n: 1 },
      }
    }
    return {
      specId: 'ideogram:v4',
      adapted: true,
      familyLabel: 'Ideogram V4',
      sizeMode: 'fixed-sizes',
      ratios: [],
      resolutions: [],
      fixedSizes: [
        { value: '2048x2048', label: '1:1 (2048×2048)' },
        { value: '2560x1440', label: '16:9 (2560×1440)' },
        { value: '1440x2560', label: '9:16 (1440×2560)' },
        { value: '2304x1728', label: '4:3 (2304×1728)' },
        { value: '1728x2304', label: '3:4 (1728×2304)' },
        { value: '2496x1664', label: '3:2 (2496×1664)' },
        { value: '1664x2496', label: '2:3 (1664×2496)' },
      ],
      qualities: [],
      formats: [],
      maxCount: 1,
      supportsImage26Extras: false,
      controls: [
        {
          kind: 'pills',
          key: 'renderingSpeed',
          label: tr('渲染速度档位 (rendering_speed)', 'Rendering Speed'),
          options: [
            { value: 'DEFAULT', label: tr('Default 标准', 'Default') },
            { value: 'FLASH', label: tr('Flash 闪电', 'Flash') },
            { value: 'TURBO', label: tr('Turbo 快速', 'Turbo') },
            { value: 'QUALITY', label: tr('Quality 精绘', 'Quality') },
          ],
        },
        makeSeedControl(),
      ],
      defaults: { size: '2048x2048', renderingSpeed: 'DEFAULT', n: 1 },
    }
  },
}

export const ideogramV3Spec: IsolatedModelSpec = {
  id: 'ideogram:v3',
  matches: ({ lower }) =>
    lower.includes('ideogram') && !lower.includes('p-image') && !/ideogram[-_./]?v?4(?=$|[-_./:@])/i.test(lower),
  buildSchema: ({ protocol, lower }) => {
    const isFal = protocol === 'fal'
    const isReplicate = protocol === 'replicate'
    if (isReplicate && /\/layerize$/i.test(lower)) {
      return {
        specId: 'ideogram:v3',
        adapted: true,
        familyLabel: tr('Ideogram Layerize（去文字与图层拆解）', 'Ideogram Layerize (Replicate)'),
        sizeMode: 'none',
        ratios: [],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [makeSeedControl()],
        defaults: { n: 1 },
      }
    }
    if (isReplicate && /ideogram-character/i.test(lower)) {
      return {
        specId: 'ideogram:v3',
        adapted: true,
        familyLabel: tr('Ideogram Character（角色一致性 · 必填参考图）', 'Ideogram Character (Replicate)'),
        sizeMode: 'ratio-only',
        ratios: [
          '1:1',
          '16:9',
          '9:16',
          '4:3',
          '3:4',
          '3:2',
          '2:3',
          '4:5',
          '5:4',
          '16:10',
          '10:16',
          '2:1',
          '1:2',
          '3:1',
          '1:3',
        ],
        resolutions: [],
        fixedSizes: [],
        qualities: [],
        formats: [],
        maxCount: 1,
        supportsImage26Extras: false,
        controls: [
          {
            kind: 'pills',
            key: 'renderingSpeed',
            label: tr('渲染速度 (rendering_speed)', 'Rendering Speed'),
            options: [
              { value: 'Default', label: 'Default' },
              { value: 'Turbo', label: 'Turbo' },
              { value: 'Quality', label: 'Quality' },
            ],
          },
          {
            kind: 'pills',
            key: 'style',
            label: tr('风格类型 (style_type)', 'Style Type'),
            options: [
              { value: 'Auto', label: 'Auto' },
              { value: 'Fiction', label: 'Fiction' },
              { value: 'Realistic', label: 'Realistic' },
            ],
          },
          {
            kind: 'boolean',
            key: 'promptExtend',
            label: tr('Magic Prompt 扩写 (magic_prompt_option)', 'Magic Prompt'),
            allowDefault: true,
            trueLabel: tr('开启 On', 'On'),
            falseLabel: tr('关闭 Off', 'Off'),
          },
          makeCustomPixelSizeControl('1024x1024', tr('精确像素尺寸 (resolution，覆写比例)', 'Resolution (overrides ratio)')),
          makeSeedControl(),
        ],
        defaults: { ratio: '1:1', renderingSpeed: 'Default', style: 'Auto', n: 1 },
      }
    }
    const speedOptions: OptionItem[] = isFal
      ? [
          { value: 'BALANCED', label: tr('Balanced 均衡', 'Balanced') },
          { value: 'TURBO', label: tr('Turbo 快速', 'Turbo') },
          { value: 'QUALITY', label: tr('Quality 精绘', 'Quality') },
        ]
      : [
          { value: 'DEFAULT', label: tr('Default 标准', 'Default') },
          { value: 'FLASH', label: tr('Flash 闪电', 'Flash') },
          { value: 'TURBO', label: tr('Turbo 快速', 'Turbo') },
          { value: 'QUALITY', label: tr('Quality 精绘', 'Quality') },
        ]
    const styleOptions: OptionItem[] = isReplicate
      ? [
          { value: 'Auto', label: 'Auto' },
          { value: 'None', label: 'None' },
          { value: 'General', label: tr('General 通用', 'General') },
          { value: 'Realistic', label: tr('Realistic 写实', 'Realistic') },
          { value: 'Design', label: tr('Design 海报排版', 'Design') },
        ]
      : [
          { value: 'AUTO', label: 'Auto' },
          { value: 'GENERAL', label: tr('General 通用', 'General') },
          { value: 'REALISTIC', label: tr('Realistic 写实', 'Realistic') },
          { value: 'DESIGN', label: tr('Design 海报排版', 'Design') },
          ...(!isFal ? [{ value: 'FICTION', label: tr('Fiction 幻想', 'Fiction') }] : []),
        ]

    return {
      specId: 'ideogram:v3',
      adapted: true,
      familyLabel: 'Ideogram V3',
      sizeMode: 'ratio-only',
      ratios: [
        '1:1',
        '16:9',
        '9:16',
        '4:3',
        '3:4',
        '3:2',
        '2:3',
        '4:5',
        '5:4',
        '16:10',
        '10:16',
        '2:1',
        '1:2',
        '3:1',
        '1:3',
      ],
      resolutions: [],
      fixedSizes: [],
      qualities: [],
      formats: [],
      maxCount: isReplicate ? 1 : isFal ? 8 : 4,
      supportsImage26Extras: false,
      controls: [
        ...(!isReplicate
          ? [
              {
                kind: 'pills' as const,
                key: 'renderingSpeed' as const,
                label: tr('渲染速度档位 (rendering_speed)', 'Rendering Speed'),
                options: speedOptions,
              },
            ]
          : []),
        {
          kind: 'pills',
          key: 'style',
          label: tr('风格类型 (style_type)', 'Style Type'),
          options: styleOptions,
        },
        {
          kind: 'boolean',
          key: 'promptExtend',
          label: isFal
            ? tr('Magic Prompt 扩写 (enable_prompt_expansion)', 'Magic Prompt')
            : tr('Magic Prompt 扩写', 'Magic Prompt'),
          allowDefault: true,
          trueLabel: tr('开启 On', 'On'),
          falseLabel: tr('关闭 Off', 'Off'),
        },
        ...(isFal
          ? [
              {
                kind: 'number' as const,
                key: 'strength' as const,
                label: tr('Remix 重绘强度 (strength, 0.01-1.0)', 'Remix Strength (0.01-1.0)'),
                min: 0.01,
                max: 1,
                step: 0.05,
                placeholder: '0.8',
              },
              {
                kind: 'text' as const,
                key: 'paletteColors' as const,
                label: tr(
                  '调色板 (预设名如 EMBER/MAGIC 或 HEX 自动转 RGB)',
                  'Color Palette (preset e.g. EMBER or HEX -> RGB)',
                ),
                placeholder: 'EMBER 或 #FF6600:0.6, #112233:0.4',
              },
              makeDisableSafetyCheckerControl(),
            ]
          : []),
        ...(isReplicate
          ? [
              {
                kind: 'text' as const,
                key: 'substyle' as const,
                label: tr('V3 艺术风格预设 (style_preset，如 Art Deco / Bauhaus)', 'Style Preset (style_preset)'),
                placeholder: 'None / Art Deco / Watercolor / Vintage Poster',
              },
              makeCustomPixelSizeControl('1024x1024', tr('精确像素尺寸 (resolution，覆写比例)', 'Resolution (overrides ratio)')),
            ]
          : []),
        ...(!isReplicate ? [makeNegativePromptControl()] : []),
        makeSeedControl(),
      ],
      defaults: { ratio: '1:1',
        style: isReplicate ? 'Auto' : 'AUTO',
        renderingSpeed: isReplicate ? '' : isFal ? 'BALANCED' : 'DEFAULT',
        n: 1,
      },
    }
  },
}
