import { useEffect, useMemo, useState } from 'react'
import { FileText, ImageOff, Loader2, MapPin, Mic, Video, X } from 'lucide-react'
import { api } from '../api'
import type { MediaItem } from '../types'
import { cleanFilename, formatBytes, formatDuration } from '../utils'

interface GalleryPanelProps {
  open: boolean
  convId: string | null
  onClose: () => void
  onJump: (seqIdx: number) => void
  onPreviewImage: (md5: string, seqIdx: number, meta?: { filename?: string | null; width?: number; height?: number }) => void
}

const TABS: { key: 'image' | 'video' | 'file' | 'voice'; label: string }[] = [
  { key: 'image', label: '图片/表情' },
  { key: 'video', label: '视频' },
  { key: 'file', label: '文件' },
  { key: 'voice', label: '语音' },
]

export function GalleryPanel({ open, convId, onClose, onJump, onPreviewImage }: GalleryPanelProps) {
  const [tab, setTab] = useState<'image' | 'video' | 'file' | 'voice'>('image')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [items, setItems] = useState<MediaItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !convId) return
    setLoading(true)
    api
      .getMedia(convId, tab, availableOnly, 0, 240)
      .then((res) => {
        setTotal(res.total)
        setItems(res.items)
      })
      .finally(() => setLoading(false))
  }, [open, convId, tab, availableOnly])

  const grouped = useMemo(() => {
    const map = new Map<string, MediaItem[]>()
    for (const item of items) {
      const list = map.get(item.month_str) || []
      list.push(item)
      map.set(item.month_str, list)
    }
    return Array.from(map.entries())
  }, [items])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 md:static md:z-auto w-full md:w-[380px] shrink-0 h-full flex flex-col bg-[var(--qq-surface)] md:border-l border-[var(--qq-border)]">
      <div className="px-4 py-3.5 border-b border-[var(--qq-border)] flex items-center justify-between">
        <span className="text-[14px] font-semibold">媒体相册与文件</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-2.5 border-b border-[var(--qq-border)] space-y-2">
        <div className="flex gap-1 bg-[var(--qq-bg)] p-0.5 rounded-lg">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`flex-1 py-1 rounded-md text-[12px] font-medium transition ${
                tab === t.key ? 'bg-[var(--qq-surface)] text-[var(--qq-accent)] shadow-xs' : 'text-[var(--qq-text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--qq-text-muted)]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(e) => setAvailableOnly(e.target.checked)}
              className="accent-[var(--qq-accent)]"
            />
            <span>仅显示本地已缓存</span>
          </label>
          <span className="tabular-nums">共 {total} 项</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {loading && (
          <div className="py-12 flex justify-center text-[var(--qq-text-muted)]">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}
        {!loading && grouped.length === 0 && (
          <div className="py-12 text-center text-[13px] text-[var(--qq-text-muted)]">暂无此类媒体记录</div>
        )}
        {!loading &&
          grouped.map(([month, list]) => (
            <div key={month}>
              <div className="text-[12px] font-semibold text-[var(--qq-text-secondary)] mb-2">{month}</div>
              {tab === 'image' ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {list.map((it) => (
                    <div
                      key={it.id}
                      className="relative group aspect-square rounded-lg overflow-hidden bg-black/5 dark:bg-white/5 border border-[var(--qq-border)]"
                    >
                      {it.available && it.md5 ? (
                        <img
                          src={api.imageUrl(it.md5)}
                          alt=""
                          loading="lazy"
                          onClick={() =>
                            onPreviewImage(it.md5!, it.msg_seq_idx, {
                              filename: it.filename,
                              width: it.width,
                              height: it.height,
                            })
                          }
                          className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-[var(--qq-text-muted)] text-[10px] p-1 text-center">
                          <ImageOff className="w-4 h-4 mb-1 opacity-60" />
                          <span>未缓存</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onJump(it.msg_seq_idx)}
                        title="定位到聊天位置"
                        className="absolute bottom-1 right-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition"
                      >
                        <MapPin className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {list.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => onJump(it.msg_seq_idx)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--qq-surface-hover)] border border-[var(--qq-border)] text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-black/5 dark:bg-white/8 flex items-center justify-center shrink-0 text-[var(--qq-text-secondary)]">
                        {tab === 'video' ? <Video className="w-4 h-4" /> : tab === 'voice' ? <Mic className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium truncate">
                          {cleanFilename(it.filename) || (tab === 'voice' ? `语音 ${formatDuration(it.duration)}` : `${it.date_str}`)}
                        </div>
                        <div className="text-[11px] text-[var(--qq-text-muted)] flex gap-2">
                          <span>{it.date_str}</span>
                          {it.size_bytes > 0 && <span>{formatBytes(it.size_bytes)}</span>}
                          {!it.available && <span className="text-amber-500">未缓存</span>}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  )
}
