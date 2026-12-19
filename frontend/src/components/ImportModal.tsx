import { useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Video,
  X,
} from 'lucide-react'
import { api } from '../api'
import type { ConfigValidation, ImportOverview, ViewerConfig } from '../types'
import { formatBytes } from '../utils'

interface ImportModalProps {
  open: boolean
  overview: ImportOverview | null
  onClose: () => void
  onRefresh: () => void
  onImportComplete: () => void
}

export function ImportModal({ open, overview, onClose, onRefresh, onImportComplete }: ImportModalProps) {
  const [draft, setDraft] = useState<ViewerConfig | null>(null)
  const [validation, setValidation] = useState<ConfigValidation | null>(null)
  const [validating, setValidating] = useState(false)
  const [browsingKey, setBrowsingKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [actionErr, setActionErr] = useState<string | null>(null)
  const [showLogs, setShowLogs] = useState(true)
  const [showConfigEdit, setShowConfigEdit] = useState(false)

  useEffect(() => {
    if (overview?.config && !draft) {
      setDraft(overview.config)
      setValidation(overview.validation || null)
      if (!overview.sources.ready_to_import) {
        setShowConfigEdit(true)
      }
    }
  }, [overview?.config, overview?.validation, overview?.sources?.ready_to_import, draft])

  // Debounced live validation whenever the user edits any path in the config panel
  useEffect(() => {
    if (!showConfigEdit || !draft) return
    let cancelled = false
    setValidating(true)
    const timer = setTimeout(async () => {
      try {
        const res = await api.validateConfig(draft)
        if (!cancelled) setValidation(res)
      } catch {
        // ignore transient errors
      } finally {
        if (!cancelled) setValidating(false)
      }
    }, 280)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [showConfigEdit, draft])

  if (!open || !overview) return null

  const { sources, index, job, defaults } = overview
  const isRunning = job.state === 'running'
  const isDone = job.state === 'completed'
  const isFailed = job.state === 'failed'
  const canClose = !isRunning

  const runImmediateValidate = async (nextDraft: ViewerConfig) => {
    setValidating(true)
    try {
      const res = await api.validateConfig(nextDraft)
      setValidation(res)
    } finally {
      setValidating(false)
    }
  }

  const handleBrowse = async (key: keyof ViewerConfig, label: string) => {
    if (!draft || browsingKey) return
    setBrowsingKey(key)
    setActionErr(null)
    try {
      const res = await api.browseFolder(draft[key], `选择${label}`)
      if (!res.cancelled && res.path) {
        const next = { ...draft, [key]: res.path }
        setDraft(next)
        await runImmediateValidate(next)
      }
    } catch (e: any) {
      setActionErr(e.message || '打开目录选择框失败')
    } finally {
      setBrowsingKey(null)
    }
  }

  const handleResetField = async (key: keyof ViewerConfig) => {
    if (!draft || !defaults) return
    const next = { ...draft, [key]: defaults[key] }
    setDraft(next)
    await runImmediateValidate(next)
  }

  const handleResetAll = async () => {
    if (!defaults) return
    const next = { ...defaults }
    setDraft(next)
    await runImmediateValidate(next)
  }

  const handleSaveConfig = async () => {
    if (!draft || validating || (validation && !validation.can_save)) return
    setSaving(true)
    setActionErr(null)
    try {
      const res = await api.saveConfig(draft)
      setValidation(res.validation)
      onRefresh()
      setShowConfigEdit(false)
    } catch (e: any) {
      setActionErr(e.message || '保存配置失败')
    } finally {
      setSaving(false)
    }
  }

  const handleStart = async () => {
    setActionErr(null)
    try {
      if (draft && showConfigEdit) {
        if (validation && !validation.can_save) {
          setActionErr('路径配置存在错误，请先修正后再开始导入')
          return
        }
        await api.saveConfig(draft)
      }
      await api.startImport()
      onRefresh()
    } catch (e: any) {
      setActionErr(e.message || '启动导入失败')
    }
  }

  const handleCancel = async () => {
    try {
      await api.cancelImport()
      onRefresh()
    } catch (e: any) {
      setActionErr(e.message || '取消失败')
    }
  }

  const hitRate =
    job.stats.media_total > 0
      ? Math.round((job.stats.media_found * 1000) / job.stats.media_total) / 10
      : null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-[680px] max-h-[88vh] flex flex-col rounded-2xl bg-[var(--qq-surface)] border border-[var(--qq-border)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--qq-border)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--qq-accent)]/12 text-[var(--qq-accent)] flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold">数据源与聊天记录导入</h2>
              <p className="text-[12px] text-[var(--qq-text-muted)] flex items-center gap-1 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                全程只读访问原始数据库，不会修改你的任何备份文件
              </p>
            </div>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Source diagnostics */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-[13px] font-semibold text-[var(--qq-text-secondary)]">本地数据源检测</span>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setShowConfigEdit((v) => !v)}
                className="text-[12px] text-[var(--qq-accent)] hover:underline disabled:opacity-40"
              >
                {showConfigEdit ? '收起路径配置' : '修改路径配置'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <SourceCard
                icon={<Database className="w-4 h-4" />}
                label="聊天数据库"
                ok={sources.db_dir.files['nt_msg.db']?.exists}
                detail={
                  sources.db_dir.files['nt_msg.db']?.exists
                    ? formatBytes(sources.db_dir.files['nt_msg.db'].size_bytes)
                    : '缺少 nt_msg.db'
                }
              />
              <SourceCard
                icon={<ImageIcon className="w-4 h-4" />}
                label="图片/表情包"
                ok={sources.pic_dir.exists && sources.pic_dir.total_files > 0}
                detail={`${sources.pic_dir.total_files.toLocaleString()} 个缓存`}
              />
              <SourceCard
                icon={<Mic className="w-4 h-4" />}
                label="语音与视频"
                ok={sources.ptt_dir.exists || sources.video_dir.exists}
                detail={`${sources.ptt_dir.total_files} 语音 / ${sources.video_dir.total_files} 视频`}
              />
              <SourceCard
                icon={<FileText className="w-4 h-4" />}
                label="接收文件"
                ok={sources.file_dir.exists}
                detail={`${sources.file_dir.total_files} 个文件`}
              />
            </div>

            {/* Editable paths with native folder picker, live validation, and per-field reset */}
            {showConfigEdit && draft && (
              <div className="mt-3 p-4 rounded-xl bg-[var(--qq-bg)] border border-[var(--qq-border)] space-y-3">
                <div className="flex items-center justify-between text-[11.5px] text-[var(--qq-text-muted)]">
                  <span>支持直接手写路径，或点击「选择目录」打开系统文件夹选择框</span>
                  {validating && (
                    <span className="inline-flex items-center gap-1 text-[var(--qq-accent)]">
                      <Loader2 className="w-3 h-3 animate-spin" /> 正在校验…
                    </span>
                  )}
                </div>

                {(
                  [
                    { key: 'db_path', label: '明文数据库目录（含 nt_msg.db）', required: true },
                    { key: 'qqnt_export_path', label: 'QQNT_Export 解析库目录（留空自动探测）', required: false },
                    { key: 'pic_path', label: 'chatpic 图片缓存目录', required: false },
                    { key: 'ptt_path', label: '语音 PTT 目录', required: false },
                    { key: 'video_path', label: '短视频 shortvideo 目录', required: false },
                    { key: 'file_path', label: '接收文件 QQfile_recv 目录', required: false },
                    { key: 'avatar_path', label: '本地头像目录', required: false },
                  ] as const
                ).map(({ key, label, required }) => {
                  const fv = validation?.fields?.[key]
                  const isDefault = defaults ? draft[key] === defaults[key] : true
                  const isBrowsingThis = browsingKey === key
                  const borderTone =
                    fv?.status === 'error'
                      ? 'border-rose-500/70 focus:border-rose-500'
                      : fv?.status === 'ok'
                        ? 'border-emerald-500/45 focus:border-[var(--qq-accent)]'
                        : 'border-[var(--qq-border)] focus:border-[var(--qq-accent)]'

                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-[var(--qq-text-secondary)]">
                          {label}
                          {required && <span className="text-rose-500 ml-0.5">*</span>}
                        </span>
                        <button
                          type="button"
                          disabled={isDefault || isRunning}
                          onClick={() => handleResetField(key)}
                          title={isDefault ? '当前已是默认路径' : `重置为默认：${defaults?.[key] || ''}`}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--qq-text-muted)] hover:text-[var(--qq-accent)] disabled:opacity-35 disabled:hover:text-[var(--qq-text-muted)] transition"
                        >
                          <RotateCcw className="w-3 h-3" />
                          重置默认
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={draft[key] || ''}
                          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                          placeholder="留空或填写/选择目录路径"
                          className={`flex-1 min-w-0 px-3 py-1.5 rounded-lg text-[12px] bg-[var(--qq-surface)] border focus:outline-none transition ${borderTone}`}
                        />
                        <button
                          type="button"
                          disabled={!!browsingKey || isRunning}
                          onClick={() => handleBrowse(key, label)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] bg-[var(--qq-surface)] border border-[var(--qq-border)] hover:border-[var(--qq-accent)] hover:text-[var(--qq-accent)] disabled:opacity-50 shrink-0 transition"
                        >
                          {isBrowsingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FolderOpen className="w-3.5 h-3.5" />
                          )}
                          <span>选择目录</span>
                        </button>
                      </div>

                      {fv && (
                        <div
                          className={`flex items-center gap-1.5 text-[11px] ${
                            fv.status === 'error'
                              ? 'text-rose-500'
                              : fv.status === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                          title={fv.resolved || undefined}
                        >
                          {fv.status === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : fv.status === 'warn' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">{fv.message}</span>
                        </div>
                      )}
                    </div>
                  )
                })}

                <div className="flex items-center justify-between pt-2 border-t border-[var(--qq-border)]">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={handleResetAll}
                    className="inline-flex items-center gap-1 text-[12px] text-[var(--qq-text-muted)] hover:text-[var(--qq-accent)]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    全部恢复默认
                  </button>
                  <div className="flex items-center gap-2">
                    {validation && !validation.can_save && (
                      <span className="text-[11px] text-rose-500">请先修正标红路径</span>
                    )}
                    <button
                      type="button"
                      disabled={saving || validating || (validation ? !validation.can_save : false)}
                      onClick={handleSaveConfig}
                      className="px-3.5 py-1.5 rounded-lg text-[12px] font-medium bg-[var(--qq-accent)] text-white hover:bg-[var(--qq-accent-hover)] disabled:opacity-40 transition"
                    >
                      {saving ? '保存中…' : validating ? '校验中…' : '保存配置'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Current index summary */}
          {index.indexed && !isRunning && job.state === 'idle' && (
            <div className="p-3.5 rounded-xl bg-emerald-500/8 border border-emerald-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[13px]">
                <CheckCircle2 className="w-4.5 h-4.5 text-emerald-500 shrink-0" />
                <span>
                  当前已建立索引：<strong>{index.stats?.total_messages?.toLocaleString() || 0}</strong> 条消息
                  {index.imported_at ? `（更新于 ${index.imported_at.replace('T', ' ')}）` : ''}
                </span>
              </div>
              {index.db_size_bytes && (
                <span className="text-[11px] text-[var(--qq-text-muted)] shrink-0">
                  索引大小 {formatBytes(index.db_size_bytes)}
                </span>
              )}
            </div>
          )}

          {/* Live progress stepper & bar */}
          {(isRunning || isDone || isFailed || job.state === 'cancelled') && (
            <div className="p-4 rounded-xl bg-[var(--qq-bg)] border border-[var(--qq-border)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isRunning && <Loader2 className="w-4 h-4 text-[var(--qq-accent)] animate-spin" />}
                  {isDone && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                  {isFailed && <AlertCircle className="w-4 h-4 text-rose-500" />}
                  <span className="text-[14px] font-semibold">{job.stage_label}</span>
                </div>
                <span className="text-[13px] font-semibold tabular-nums text-[var(--qq-accent)]">
                  {Math.round(job.progress)}%
                </span>
              </div>

              {/* Progress bar */}
              <div className="h-2.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isFailed ? 'bg-rose-500' : isDone ? 'bg-emerald-500' : 'bg-[var(--qq-accent)]'
                  }`}
                  style={{ width: `${Math.max(2, Math.min(100, job.progress))}%` }}
                />
              </div>

              {/* Sub-status line */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--qq-text-secondary)]">
                <span className="truncate">{job.message}</span>
                <div className="flex items-center gap-3 tabular-nums shrink-0">
                  {job.speed > 0 && isRunning && <span>{Math.round(job.speed).toLocaleString()} 条/秒</span>}
                  {job.eta_sec !== null && isRunning && job.eta_sec > 0 && <span>预计剩余 {Math.ceil(job.eta_sec)}s</span>}
                  <span>已耗时 {job.elapsed_sec.toFixed(1)}s</span>
                </div>
              </div>

              {/* Stage pills */}
              <div className="grid grid-cols-4 gap-1.5">
                {job.stages.map((st, idx) => {
                  const stepNum = idx + 1
                  const active = isRunning && job.stage === st.key
                  const done = isDone || (job.stage_index > stepNum && !isFailed)
                  return (
                    <div
                      key={st.key}
                      className={`px-2 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 truncate border ${
                        active
                          ? 'bg-[var(--qq-accent)]/12 border-[var(--qq-accent)]/40 text-[var(--qq-accent)] font-medium'
                          : done
                            ? 'bg-emerald-500/8 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                            : 'bg-[var(--qq-surface)] border-[var(--qq-border)] text-[var(--qq-text-muted)]'
                      }`}
                    >
                      <span className="font-mono text-[10px] opacity-75">{stepNum}</span>
                      <span className="truncate">{st.label}</span>
                    </div>
                  )
                })}
              </div>

              {/* Live metrics */}
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div className="px-3 py-2 rounded-lg bg-[var(--qq-surface)] border border-[var(--qq-border)]">
                  <div className="text-[11px] text-[var(--qq-text-muted)]">已解析消息</div>
                  <div className="text-[15px] font-semibold tabular-nums mt-0.5">
                    {(job.stats.total_messages || job.current).toLocaleString()}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-[var(--qq-surface)] border border-[var(--qq-border)]">
                  <div className="text-[11px] text-[var(--qq-text-muted)]">会话数量</div>
                  <div className="text-[15px] font-semibold tabular-nums mt-0.5">
                    {job.stats.conversations}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-[var(--qq-surface)] border border-[var(--qq-border)]">
                  <div className="text-[11px] text-[var(--qq-text-muted)]">本地媒体命中率</div>
                  <div className="text-[15px] font-semibold tabular-nums mt-0.5">
                    {hitRate !== null ? `${hitRate}%` : '—'}
                  </div>
                </div>
              </div>

              {/* Collapsible log console */}
              {job.logs.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="flex items-center gap-1 text-[11px] text-[var(--qq-text-muted)] hover:text-[var(--qq-text)] mb-1.5"
                  >
                    {showLogs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    详细进度日志 ({job.logs.length})
                  </button>
                  {showLogs && (
                    <div className="max-h-[140px] overflow-y-auto rounded-lg bg-black/5 dark:bg-black/30 p-2.5 font-mono text-[11px] space-y-1">
                      {job.logs.map((log, i) => (
                        <div key={i} className="flex gap-2">
                          <span className="text-[var(--qq-text-muted)] shrink-0">{log.time}</span>
                          <span
                            className={
                              log.level === 'error'
                                ? 'text-rose-500'
                                : log.level === 'warn'
                                  ? 'text-amber-500'
                                  : 'text-[var(--qq-text-secondary)]'
                            }
                          >
                            {log.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {actionErr && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[13px] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionErr}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-[var(--qq-border)] bg-[var(--qq-bg)]/50">
          <div className="text-[12px] text-[var(--qq-text-muted)]">
            {isDone
              ? '索引已就绪，现在可以开始浏览聊天记录'
              : sources.ready_to_import
                ? '数据源检测通过，点击右侧按钮开始导入'
                : '请先修正缺失的数据库路径'}
          </div>
          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-medium border border-[var(--qq-border)] hover:bg-[var(--qq-surface-hover)]"
              >
                <Square className="w-3.5 h-3.5" />
                取消导入
              </button>
            ) : isDone ? (
              <>
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-medium border border-[var(--qq-border)] hover:bg-[var(--qq-surface-hover)]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  重新导入
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onImportComplete()
                    onClose()
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-medium bg-[var(--qq-accent)] text-white hover:bg-[var(--qq-accent-hover)]"
                >
                  进入聊天记录
                </button>
              </>
            ) : (
              <>
                {index.indexed && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 rounded-xl text-[13px] font-medium border border-[var(--qq-border)] hover:bg-[var(--qq-surface-hover)]"
                  >
                    关闭
                  </button>
                )}
                <button
                  type="button"
                  disabled={!sources.ready_to_import}
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-medium bg-[var(--qq-accent)] text-white hover:bg-[var(--qq-accent-hover)] disabled:opacity-40"
                >
                  <Play className="w-3.5 h-3.5" />
                  {index.indexed ? '重新构建索引' : '开始导入'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function SourceCard({
  icon,
  label,
  ok,
  detail,
}: {
  icon: React.ReactNode
  label: string
  ok: boolean
  detail: string
}) {
  return (
    <div className="p-3 rounded-xl border border-[var(--qq-border)] bg-[var(--qq-bg)]/60">
      <div className="flex items-center justify-between">
        <span className="text-[var(--qq-text-secondary)]">{icon}</span>
        <span className={`w-2 h-2 rounded-full ${ok ? 'bg-emerald-500' : 'bg-amber-400'}`} />
      </div>
      <div className="text-[12px] font-semibold mt-2">{label}</div>
      <div className="text-[11px] text-[var(--qq-text-muted)] truncate mt-0.5">{detail}</div>
    </div>
  )
}
