import { useEffect, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { api } from '../api'
import type { SearchHit } from '../types'
import { formatDateTime } from '../utils'

interface SearchPanelProps {
  open: boolean
  convId: string | null
  onClose: () => void
  onJump: (convId: string, seqIdx: number) => void
}

function highlight(text: string, term: string) {
  if (!term.trim()) return text
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.map((p, i) =>
    p.toLowerCase() === term.toLowerCase() ? (
      <mark key={i} className="bg-amber-300/60 dark:bg-amber-500/40 text-inherit rounded px-0.5">
        {p}
      </mark>
    ) : (
      <span key={i}>{p}</span>
    )
  )
}

export function SearchPanel({ open, convId, onClose, onJump }: SearchPanelProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'current' | 'all'>('current')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState<SearchHit[]>([])

  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (!q) {
      setItems([])
      setTotal(0)
      return
    }
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.search({
          q,
          conv_id: scope === 'current' ? convId || undefined : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          limit: 80,
        })
        setTotal(res.total)
        setItems(res.items)
      } catch {
        setItems([])
        setTotal(0)
      } finally {
        setLoading(false)
      }
    }, 240)
    return () => clearTimeout(timer)
  }, [open, query, scope, convId, dateFrom, dateTo])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 md:static md:z-auto w-full md:w-[340px] shrink-0 h-full flex flex-col bg-[var(--qq-surface)] md:border-l border-[var(--qq-border)]">
      <div className="px-4 py-3.5 border-b border-[var(--qq-border)] flex items-center justify-between">
        <span className="text-[14px] font-semibold">搜索消息</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-2.5 border-b border-[var(--qq-border)]">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--qq-text-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入关键词搜索原文…"
            className="w-full pl-9 pr-3 py-2 rounded-xl text-[13px] bg-[var(--qq-bg)] border border-transparent focus:border-[var(--qq-accent)] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[12px]">
          <div className="flex gap-1 bg-[var(--qq-bg)] p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setScope('current')}
              className={`px-2.5 py-1 rounded-md transition ${
                scope === 'current' ? 'bg-[var(--qq-surface)] text-[var(--qq-accent)] font-medium shadow-xs' : 'text-[var(--qq-text-secondary)]'
              }`}
            >
              当前会话
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 rounded-md transition ${
                scope === 'all' ? 'bg-[var(--qq-surface)] text-[var(--qq-accent)] font-medium shadow-xs' : 'text-[var(--qq-text-secondary)]'
              }`}
            >
              全部会话
            </button>
          </div>
          {query.trim() && (
            <span className="text-[var(--qq-text-muted)] tabular-nums">
              {loading ? '搜索中…' : `共 ${total} 条`}
            </span>
          )}
        </div>

        {/* Date range */}
        <div className="flex items-center gap-1.5 text-[11px]">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="flex-1 px-2 py-1 rounded-lg bg-[var(--qq-bg)] border border-[var(--qq-border)]"
          />
          <span className="text-[var(--qq-text-muted)]">至</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="flex-1 px-2 py-1 rounded-lg bg-[var(--qq-bg)] border border-[var(--qq-border)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loading && (
          <div className="py-10 flex justify-center text-[var(--qq-text-muted)]">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}
        {!loading && query.trim() && items.length === 0 && (
          <div className="py-12 text-center text-[13px] text-[var(--qq-text-muted)]">
            未找到包含「{query.trim()}」的消息
          </div>
        )}
        {!loading && !query.trim() && (
          <div className="py-12 text-center text-[12px] text-[var(--qq-text-muted)] px-6 leading-relaxed">
            支持中文/英文关键词搜索，点击任意结果即可直接定位到聊天上下文位置。
          </div>
        )}
        {!loading &&
          items.map((hit) => (
            <button
              key={hit.seq_idx}
              type="button"
              onClick={() => onJump(hit.conv_id, hit.seq_idx)}
              className="w-full text-left p-2.5 rounded-xl hover:bg-[var(--qq-surface-hover)] transition space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--qq-text-muted)]">
                <span className="font-medium text-[var(--qq-text-secondary)] truncate">
                  {scope === 'all' && hit.conv_title ? `${hit.conv_title} · ` : ''}
                  {hit.sender_name || (hit.is_self ? '我' : '对方')}
                </span>
                <span className="shrink-0 tabular-nums">{formatDateTime(hit.timestamp).slice(0, 16)}</span>
              </div>
              <div className="text-[13px] leading-snug line-clamp-2 break-words">
                {highlight(hit.search_text || hit.preview_text, query.trim())}
              </div>
            </button>
          ))}
      </div>
    </div>
  )
}
