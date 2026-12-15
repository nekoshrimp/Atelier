import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { newId } from '@/storage/db'
import { ModelAliasInput } from './ModelAliasInput'
import {
  CURATED_MODELS,
  fetchProviderModels,
  getProtocolMeta,
  isKnownCorsBlockedOfficialUrl,
  PROTOCOLS,
  resolveImageEndpoint,
  resolveProtocol,
  testProviderConnection,
} from '@/protocols'
import {
  DEFAULT_TIMEOUT_MS,
  PROVIDER_QUICK_TEMPLATES,
  type ProviderQuickTemplate,
} from '@/storage/providers'
import type { AuthMode, EndpointMode, ProtocolId, ProviderConfig } from '@/types/studio'

interface ProviderModalProps {
  onClose: () => void
}

function emptyProvider(): ProviderConfig {
  return {
    id: newId('provider'),
    name: '',
    baseURL: '',
    apiKey: '',
    protocol: 'auto',
    authMode: 'auto',
    endpointMode: 'auto',
    editEndpoint: '',
    modelsEndpoint: '',
    requestTimeoutMs: DEFAULT_TIMEOUT_MS,
    extraOptions: '',
    models: [],
  }
}

export function ProviderModal({ onClose }: ProviderModalProps) {
  const providers = useStudioStore((s) => s.providers)
  const saveProvider = useStudioStore((s) => s.saveProvider)
  const deleteProvider = useStudioStore((s) => s.deleteProvider)
  const showToast = useStudioStore((s) => s.showToast)
  const { isEn, t } = useI18n()

  const [selectedId, setSelectedId] = useState<string | 'new'>(providers[0]?.id || 'new')
  const [form, setForm] = useState<ProviderConfig>(() =>
    providers[0] ? { ...providers[0], models: [...providers[0].models] } : emptyProvider(),
  )
  const [showKey, setShowKey] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [newModelInput, setNewModelInput] = useState('')
  const [remoteModels, setRemoteModels] = useState<string[]>([])
  const [modelSearch, setModelSearch] = useState('')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const effectiveProtocol = resolveProtocol(form)
  const effectiveMeta = getProtocolMeta(effectiveProtocol)
  const usingBlockedOfficialHost =
    effectiveMeta.corsStatus === 'blocked' &&
    (!form.baseURL.trim() || isKnownCorsBlockedOfficialUrl(form.baseURL))
  const curated = CURATED_MODELS[effectiveProtocol] || []
  const previewEndpoint = useMemo(
    () => resolveImageEndpoint(form, form.models[0] || 'model-id', false),
    [form],
  )

  const pickProvider = (p: ProviderConfig) => {
    setSelectedId(p.id)
    setForm({ ...p, models: [...p.models] })
    setRemoteModels([])
    setTestResult(null)
    setShowKey(false)
  }

  const startNew = () => {
    setSelectedId('new')
    setForm(emptyProvider())
    setRemoteModels([])
    setTestResult(null)
    setShowKey(false)
  }

  const applyTemplate = (tpl: ProviderQuickTemplate) => {
    setSelectedId('new')
    setForm({
      ...emptyProvider(),
      name: isEn ? tpl.nameEn : tpl.name,
      protocol: tpl.protocol,
      baseURL: tpl.baseURL,
      models: [...tpl.defaultModels],
    })
    setRemoteModels([])
    setTestResult(null)
  }

  const addModel = (m: string) => {
    const clean = m.trim()
    if (!clean) return
    setForm((prev) =>
      prev.models.includes(clean) ? prev : { ...prev, models: [...prev.models, clean] },
    )
  }

  const removeModel = (m: string) => {
    setForm((prev) => ({ ...prev, models: prev.models.filter((x) => x !== m) }))
  }

  const handleFetchModels = async () => {
    if (!form.baseURL.trim()) {
      showToast(t('请先填写接口地址', 'Please enter the Base URL first'), 'warn')
      return
    }
    setFetchingModels(true)
    setTestResult(null)
    try {
      const res = await fetchProviderModels(form)
      setRemoteModels(res.models.map((m) => m.id))
      showToast(
        t(
          `拉取到 ${res.models.length} 个模型，点击下方即可加入通道`,
          `Fetched ${res.models.length} models. Click below to add to this channel.`,
        ),
        'success',
      )
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : String(err) })
    } finally {
      setFetchingModels(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await testProviderConnection(form)
      setTestResult(res)
    } finally {
      setTesting(false)
    }
  }

  const handleSave = () => {
    if (!form.baseURL.trim()) {
      showToast(t('请填写接口地址', 'Please enter the Base URL'), 'warn')
      return
    }
    if (form.extraOptions.trim()) {
      try {
        const parsed = JSON.parse(form.extraOptions)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          showToast(t('默认额外参数必须是 JSON 对象', 'Default extra options must be a JSON object'), 'error')
          return
        }
      } catch {
        showToast(t('默认额外参数 JSON 语法错误', 'Invalid JSON syntax in extra options'), 'error')
        return
      }
    }
    const name =
      form.name.trim() ||
      (() => {
        try {
          return new URL(form.baseURL).hostname
        } catch {
          return t('自定义通道', 'Custom Channel')
        }
      })()
    saveProvider({ ...form, name })
    showToast(t(`已保存通道「${name}」`, `Saved channel "${name}"`), 'success')
    if (selectedId === 'new') {
      const latest = useStudioStore.getState().providers
      const last = latest[latest.length - 1]
      if (last) pickProvider(last)
    }
  }

  const handleDelete = () => {
    if (selectedId === 'new' || !form.id) return
    deleteProvider(form.id)
    const remaining = useStudioStore.getState().providers
    if (remaining[0]) pickProvider(remaining[0])
    else startNew()
  }

  const handleDuplicate = () => {
    const baseName = form.name.trim() || t('自定义通道', 'Custom Channel')
    const clonedName = isEn ? `${baseName} (Copy)` : `${baseName} (副本)`
    const freshId = newId('provider')
    saveProvider({
      ...form,
      id: freshId,
      name: clonedName,
      models: [...form.models],
    })
    const latest = useStudioStore.getState().providers
    const created = latest.find((p) => p.id === freshId) || latest[latest.length - 1]
    if (created) pickProvider(created)
    showToast(t(`已复制为新通道「${clonedName}」`, `Duplicated as "${clonedName}"`), 'success')
  }

  const filteredRemote = useMemo(() => {
    const q = modelSearch.trim().toLowerCase()
    const list = q ? remoteModels.filter((m) => m.toLowerCase().includes(q)) : remoteModels
    return list.slice(0, 80)
  }, [remoteModels, modelSearch])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="flex h-[min(88vh,740px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-pop)]"
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--fg)]">
              {t('接口通道与模型管理', 'API Channels & Models')}
            </h2>
            <p className="text-[11px] text-[var(--fg-subtle)]">
              {t(
                '一个通道只存一份 Key（仅保存在本机浏览器），底下可挂多个模型参与同层并发出图',
                'Each channel stores one API key locally in your browser and mounts multiple models for parallel generation',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体：左通道列表 + 右表单 */}
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          <div className="flex w-full md:w-56 shrink-0 flex-col border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--surface-2)]/40 p-2.5">
            <button
              type="button"
              onClick={startNew}
              className={`mb-2 flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition cursor-pointer ${
                selectedId === 'new'
                  ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                  : 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-2)]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('新建接口通道', 'New API Channel')}
            </button>
            <div className="flex-1 overflow-y-auto space-y-1">
              {providers.map((p) => {
                const protoMeta = PROTOCOLS.find((x) => x.id === resolveProtocol(p))
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pickProvider(p)}
                    className={`w-full rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                      selectedId === p.id
                        ? 'bg-[var(--surface-card)] text-[var(--fg)] shadow-2xs ring-1 ring-[var(--border-strong)]'
                        : 'text-[var(--fg-muted)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold">{p.name}</div>
                    <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[var(--fg-subtle)]">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="truncate">
                          {isEn ? protoMeta?.shortLabelEn : protoMeta?.shortLabel}
                        </span>
                        {isKnownCorsBlockedOfficialUrl(p.baseURL) && (
                          <span className="shrink-0 rounded bg-[var(--amber-soft)] px-1 text-[9px] font-medium text-[var(--amber-fg)]">
                            {t('需反代', 'No CORS')}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0">
                        {isEn
                          ? `${p.models.length} ${p.models.length === 1 ? 'model' : 'models'}`
                          : `${p.models.length} 模型`}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 右侧表单 */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 新建时的一键通道模板 */}
            {selectedId === 'new' && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-note)] p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {t(
                    '一键填入常用厂商模板（只需补充 API Key 即可保存）：',
                    'Quick-fill popular provider templates (just add your API Key and save):',
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PROVIDER_QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                        (form.name === tpl.name || form.name === tpl.nameEn) &&
                        form.protocol === tpl.protocol
                          ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                          : 'bg-[var(--surface-card)] text-[var(--fg-muted)] hover:text-[var(--fg)] border border-[var(--border)]'
                      }`}
                    >
                      {isEn ? tpl.labelEn : tpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
                  {t('通道名称', 'Channel Name')}
                </span>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={t('例如：OpenRouter / 我的 NewAPI', 'e.g. OpenRouter / My NewAPI')}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
                  {t('协议格式', 'Protocol')}
                </span>
                <select
                  value={form.protocol}
                  onChange={(e) => {
                    const protocol = e.target.value as ProtocolId
                    const meta = PROTOCOLS.find((x) => x.id === protocol)
                    setForm((prev) => ({
                      ...prev,
                      protocol,
                      baseURL: prev.baseURL || meta?.defaultBaseUrl || '',
                    }))
                  }}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                >
                  {PROTOCOLS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {isEn ? p.labelEn : p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
                {t('基础地址或完整端点', 'Base URL or Full Endpoint')}{' '}
                <span className="text-rose-400">*</span>
              </span>
              <input
                value={form.baseURL}
                onChange={(e) => setForm({ ...form, baseURL: e.target.value })}
                placeholder={t(
                  'https://openrouter.ai/api/v1 或 https://你的中转/v1',
                  'https://openrouter.ai/api/v1 or https://your-relay.com/v1',
                )}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
              />
              {previewEndpoint && (
                <div className="mt-1 truncate font-mono text-[10px] text-[var(--fg-subtle)]">
                  {t('实际请求预览：', 'Resolved endpoint: ')}POST {previewEndpoint}
                </div>
              )}
            </label>

            {/* 渠道跨域（CORS）预检兼容提示 */}
            {effectiveMeta.corsStatus === 'blocked' && (
              <div
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  usingBlockedOfficialHost
                    ? 'border-amber-500/40 bg-[var(--amber-soft)] text-[var(--amber-fg)]'
                    : 'border-[var(--border)] bg-[var(--surface-note)] text-[var(--fg-muted)]'
                }`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--amber-fg)]" />
                <div>
                  <div className="font-semibold">
                    {t(
                      '该渠道官方直连不支持 CORS，请自行解决跨域',
                      'Official direct endpoint does not support browser CORS — please handle CORS yourself',
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] opacity-90">
                    {usingBlockedOfficialHost
                      ? isEn
                        ? effectiveMeta.corsWarningEn
                        : effectiveMeta.corsWarning
                      : t(
                          '当前已填写自定义地址，请确保该反代网关已放行浏览器跨域（Access-Control-Allow-Origin）。',
                          'Using a custom URL — make sure your proxy returns Access-Control-Allow-Origin headers.',
                        )}
                  </div>
                </div>
              </div>
            )}

            {effectiveMeta.corsStatus === 'limited' && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-[var(--amber-soft)]/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--amber-fg)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{isEn ? effectiveMeta.corsWarningEn : effectiveMeta.corsWarning}</span>
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">API Key</span>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={form.apiKey}
                  onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 pr-10 font-mono text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--fg-subtle)] hover:text-[var(--fg)] cursor-pointer"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {/* 模型列表管理 */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--fg)]">
                  {t(
                    `本通道挂载的模型（${form.models.length}）`,
                    `Mounted Models (${form.models.length})`,
                  )}
                </span>
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={() => void handleFetchModels()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
                >
                  {fetchingModels ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {t('从接口拉取模型列表', 'Fetch Models from API')}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {form.models.length === 0 ? (
                  <span className="text-[11px] text-[var(--fg-subtle)]">
                    {t(
                      '尚未添加模型，可手动输入或点击下方推荐/拉取列表添加',
                      'No models added yet. Type a model ID or click curated / fetched models below.',
                    )}
                  </span>
                ) : (
                  form.models.map((m) => (
                    <div
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs"
                    >
                      <ModelAliasInput
                        providerId={form.id}
                        model={m}
                        widthClassName="w-36"
                      />
                      <span
                        className="max-w-[165px] truncate font-mono text-[10px] text-[var(--fg-subtle)] select-all"
                        title={t(`原始接口模型 ID：${m}`, `Raw API model ID: ${m}`)}
                      >
                        {m}
                      </span>
                      <button
                        type="button"
                        title={t('从通道移除此模型', 'Remove model from channel')}
                        onClick={() => removeModel(m)}
                        className="rounded hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] text-[var(--fg-subtle)] p-0.5 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex gap-2">
                <input
                  value={newModelInput}
                  onChange={(e) => setNewModelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addModel(newModelInput)
                      setNewModelInput('')
                    }
                  }}
                  placeholder={t(
                    '手填模型 ID 后回车，例如 gpt-image-2.6-sunburst',
                    'Enter model ID and press Enter, e.g. gpt-image-2.6-sunburst',
                  )}
                  className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-mono text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    addModel(newModelInput)
                    setNewModelInput('')
                  }}
                  className="rounded-xl bg-[var(--surface)] border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] cursor-pointer"
                >
                  {t('添加', 'Add')}
                </button>
              </div>

              {curated.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] text-[var(--fg-subtle)]">
                    {t('常用型号快捷添加：', 'Quick-add popular models:')}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {curated.map((m) => {
                      const added = form.models.includes(m)
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => (added ? removeModel(m) : addModel(m))}
                          className={`rounded-md px-2 py-0.5 text-[11px] transition cursor-pointer ${
                            added
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-[var(--surface)] text-[var(--fg-muted)] border border-[var(--border)] hover:border-[var(--accent)]'
                          }`}
                        >
                          {added ? '✓ ' : '+ '}
                          {m}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {remoteModels.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
                  <input
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder={t(
                      `筛选远程模型（共 ${remoteModels.length} 个）…`,
                      `Filter remote models (${remoteModels.length} total)…`,
                    )}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--fg)] outline-none"
                  />
                  <div className="flex max-h-36 flex-wrap gap-1 overflow-y-auto">
                    {filteredRemote.map((m) => {
                      const added = form.models.includes(m)
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => (added ? removeModel(m) : addModel(m))}
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                            added
                              ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                              : 'bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {m}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 折叠的高级连接配置 */}
            <div className="rounded-xl border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
              >
                <span>
                  {t(
                    '高级连接设置（鉴权头 / 自定义端点 / 超时 / 额外 JSON）',
                    'Advanced Connection (Auth Header / Custom Endpoints / Timeout / Extra JSON)',
                  )}
                </span>
                {advancedOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>

              {advancedOpen && (
                <div className="space-y-3 border-t border-[var(--border)] p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                        {t('地址模式', 'Endpoint Mode')}
                      </span>
                      <select
                        value={form.endpointMode}
                        onChange={(e) =>
                          setForm({ ...form, endpointMode: e.target.value as EndpointMode })
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
                      >
                        <option value="auto">{t('自动判断', 'Auto Detect')}</option>
                        <option value="base">
                          {t('基础地址（自动补路径）', 'Base URL (Auto-append path)')}
                        </option>
                        <option value="full">
                          {t('完整端点（原样发送）', 'Full Endpoint (Send as-is)')}
                        </option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                        {t('鉴权头方式', 'Auth Header')}
                      </span>
                      <select
                        value={form.authMode}
                        onChange={(e) => setForm({ ...form, authMode: e.target.value as AuthMode })}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
                      >
                        <option value="auto">{t('自动', 'Auto')}</option>
                        <option value="bearer">Authorization: Bearer</option>
                        <option value="key">Authorization: Key</option>
                        <option value="api-key">api-key (Azure)</option>
                        <option value="x-api-key">x-api-key</option>
                        <option value="x-key">x-key (BFL)</option>
                        <option value="x-goog-api-key">x-goog-api-key (Gemini)</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                        {t('超时（秒）', 'Timeout (sec)')}
                      </span>
                      <input
                        type="number"
                        min={30}
                        max={1800}
                        value={Math.round(form.requestTimeoutMs / 1000)}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            requestTimeoutMs: Math.max(30, Number(e.target.value) || 180) * 1000,
                          })
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                        {t('自定义参考图改图端点（可选）', 'Custom Edit Endpoint (optional)')}
                      </span>
                      <input
                        value={form.editEndpoint}
                        onChange={(e) => setForm({ ...form, editEndpoint: e.target.value })}
                        placeholder={t('留空则按协议自动拼接', 'Leave blank for protocol default')}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--fg)]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                        {t('自定义模型列表 GET 地址（可选）', 'Custom Models GET URL (optional)')}
                      </span>
                      <input
                        value={form.modelsEndpoint}
                        onChange={(e) => setForm({ ...form, modelsEndpoint: e.target.value })}
                        placeholder={t('留空则自动推导 /models', 'Leave blank to infer /models')}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--fg)]"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-[11px] text-[var(--fg-subtle)]">
                      {t('通道默认额外 JSON 参数（可选）', 'Channel Default Extra JSON (optional)')}
                    </span>
                    <input
                      value={form.extraOptions}
                      onChange={(e) => setForm({ ...form, extraOptions: e.target.value })}
                      placeholder='{"watermark": false}'
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--fg)]"
                    />
                  </label>
                </div>
              )}
            </div>

            {testResult && (
              <div
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                  testResult.ok
                    ? 'bg-[var(--success-soft)] text-[var(--success)]'
                    : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            {/* 底部按钮 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
                >
                  {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('测试连接与跨域（零计费）', 'Test Connection & CORS')}
                </button>
                {selectedId !== 'new' && form.id && (
                  <>
                    <button
                      type="button"
                      title={t(
                        '用当前配置与 Key 一键克隆出第二个通道（方便拆分模型分组或测试多渠道并发）',
                        'Clone this channel & API key in 1 click (handy for splitting model groups or multi-channel runs)',
                      )}
                      onClick={handleDuplicate}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {t('复制为新通道', 'Duplicate Channel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-[var(--danger-soft)] px-3 py-2 text-xs font-medium text-[var(--danger)] hover:brightness-110 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('删除通道', 'Delete Channel')}
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleSave}
                className="rounded-xl bg-[var(--primary)] px-5 py-2 text-xs font-semibold text-[var(--primary-fg)] shadow-2xs hover:opacity-90 cursor-pointer"
              >
                {t('保存通道', 'Save Channel')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
