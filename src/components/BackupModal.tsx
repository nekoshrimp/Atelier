import { useEffect, useRef, useState } from 'react'
import {
  Download,
  HardDrive,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useStudioStore } from '@/store/useStudioStore'
import { useI18n } from '@/lib/useI18n'
import { formatBytes } from '@/storage/imageMeta'
import { downloadBlob } from '@/lib/layers'
import { revokeAllAssetUrls } from '@/lib/objectUrlCache'

interface BackupModalProps {
  onClose: () => void
}

export function BackupModal({ onClose }: BackupModalProps) {
  const usage = useStudioStore((s) => s.usage)
  const refreshFromDB = useStudioStore((s) => s.refreshFromDB)
  const clearKeys = useStudioStore((s) => s.clearKeys)
  const clearAllData = useStudioStore((s) => s.clearAllData)
  const showToast = useStudioStore((s) => s.showToast)
  const { t } = useI18n()

  const [busy, setBusy] = useState('')
  const [confirmClearData, setConfirmClearData] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const handlePersist = async () => {
    if (!navigator.storage?.persist) {
      showToast(t('当前浏览器不支持持久化存储 API', 'Persistent Storage API is not supported in this browser'), 'warn')
      return
    }
    const ok = await navigator.storage.persist()
    await refreshFromDB()
    showToast(
      ok
        ? t('已获得浏览器持久化存储保护', 'Browser persistent storage protection enabled')
        : t(
            '浏览器未立即授权持久化，可加入书签后再试',
            'Browser did not grant persistence yet. Try bookmarking the site first.',
          ),
      ok ? 'success' : 'info',
    )
  }

  const handleExport = async () => {
    setBusy(t('正在打包本地原图与历史…', 'Packaging local originals and history…'))
    try {
      const { exportLibraryZip } = await import('@/storage/backup')
      const { blob, filename } = await exportLibraryZip()
      downloadBlob(blob, filename)
      showToast(
        t(
          '整库备份已导出（已自动剥离 API Key）',
          'Full backup ZIP exported (API keys stripped automatically)',
        ),
        'success',
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('导出失败', 'Export failed'), 'error')
    } finally {
      setBusy('')
    }
  }

  const handleImport = async (file: File) => {
    setBusy(t('正在解析备份包…', 'Parsing backup archive…'))
    try {
      const { importLibraryZip } = await import('@/storage/backup')
      const res = await importLibraryZip(file, (p) => {
        if (p.phase === 'read' && p.total > 0) {
          setBusy(t(`正在读取原图 ${p.done}/${p.total}…`, `Reading originals ${p.done}/${p.total}…`))
        } else if (p.phase === 'write') {
          setBusy(t('正在写入本地数据库…', 'Writing to local database…'))
        }
      })
      revokeAllAssetUrls()
      await refreshFromDB()
      showToast(
        t(
          `导入完成：${res.sessionCount} 个会话、${res.layerCount} 层、${res.assetCount} 张图片`,
          `Imported ${res.sessionCount} sessions, ${res.layerCount} layers, ${res.assetCount} images`,
        ),
        'success',
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('导入失败', 'Import failed'), 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!busy) onClose()
      }}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-pop)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--fg)]">
              {t('本地存储与整库备份', 'Local Storage & Full Backup')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* 存储统计 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="text-[11px] text-[var(--fg-subtle)]">
                {t('本地已存原图', 'Stored Originals')}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--fg)]">
                {formatBytes(usage?.businessBytes)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                {t(
                  `共 ${usage?.assetCount ?? 0} 张图片（IndexedDB）`,
                  `${usage?.assetCount ?? 0} images (IndexedDB)`,
                )}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="text-[11px] text-[var(--fg-subtle)]">
                {t('浏览器站点配额', 'Browser Quota')}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--fg)]">
                {formatBytes(usage?.browserQuota)}
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px]">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    usage?.persisted ? 'text-emerald-400' : 'text-[var(--fg-subtle)]'
                  }`}
                />
                <span className={usage?.persisted ? 'text-emerald-400' : 'text-[var(--fg-muted)]'}>
                  {usage?.persisted
                    ? t('已开启持久化保护', 'Persistent Storage Active')
                    : t('未锁定持久化', 'Not Persisted')}
                </span>
              </div>
            </div>
          </div>

          {!usage?.persisted && (
            <button
              type="button"
              onClick={() => void handlePersist()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-[var(--success-soft)] px-3 py-2 text-xs font-medium text-[var(--success)] hover:brightness-110 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              {t(
                '向浏览器申请长期持久化存储（防自动清理）',
                'Request Browser Persistent Storage (prevent auto-eviction)',
              )}
            </button>
          )}

          {/* 导出与导入 */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void handleExport()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 py-2.5 text-xs font-semibold text-[var(--primary-fg)] shadow-2xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              {t('导出整库 ZIP', 'Export Library ZIP')}
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-2)] px-3 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              {t('导入 ZIP 备份', 'Import Backup ZIP')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void handleImport(file)
              }}
            />
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--fg-subtle)]">
            {t(
              '备份包完整包含所有会话、分层记录、无损原图与通道结构；导出时自动剥离全部 API Key，导入时绝不覆盖本机已有 Key。本站仅开启 CF Web 分析，其余数据与密钥 100% 本地存储。',
              'Backups include all sessions, layers, lossless originals, and channel configs. API keys are stripped on export and never overwrite existing local keys on import. Only CF Web Analytics is enabled; everything else stays 100% local.',
            )}
          </p>

          {busy && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{busy}</span>
            </div>
          )}

          {/* 危险区 */}
          <div className="border-t border-[var(--border)] pt-3.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={clearKeys}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--fg-muted)] hover:border-amber-500/40 hover:text-[var(--amber-fg)] cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {t('仅抹除所有 API Key', 'Wipe API Keys Only')}
            </button>

            {confirmClearData ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await clearAllData()
                    setConfirmClearData(false)
                  }}
                  className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {t('确认清空全部图库', 'Confirm Wipe All')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearData(false)}
                  className="rounded-xl bg-[var(--surface-2)] px-2.5 py-1.5 text-xs text-[var(--fg-muted)] cursor-pointer"
                >
                  {t('取消', 'Cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearData(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-[var(--danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('清空本地图片与历史', 'Clear Local Images & History')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
