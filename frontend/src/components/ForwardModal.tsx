import { X } from 'lucide-react'
import { api } from '../api'
import { formatDateTime } from '../utils'
import { Avatar } from './Avatar'

interface ForwardModalProps {
  data: { title: string; messages: any[] } | null
  onClose: () => void
}

export function ForwardModal({ data, onClose }: ForwardModalProps) {
  if (!data) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4" onClick={onClose}>
      <div
        className="w-full max-w-[520px] max-h-[80vh] flex flex-col rounded-2xl bg-[var(--qq-surface)] border border-[var(--qq-border)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--qq-border)] flex items-center justify-between">
          <h3 className="text-[15px] font-semibold truncate">{data.title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {data.messages.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--qq-text-muted)]">
              此合并转发记录未包含本地缓存详情
            </div>
          ) : (
            data.messages.map((m, i) => (
              <div key={i} className="flex gap-2.5">
                <Avatar name={m.sender_name || '?'} uid={m.sender_uid} qq={m.sender_num ? String(m.sender_num) : undefined} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px] text-[var(--qq-text-muted)]">
                    <span className="font-medium text-[var(--qq-text-secondary)]">{m.sender_name || '成员'}</span>
                    {m.timestamp ? <span className="tabular-nums">{formatDateTime(m.timestamp)}</span> : null}
                  </div>
                  <div className="mt-1 text-[13px] space-y-1 break-words whitespace-pre-wrap">
                    {(m.elements || []).map((el: any, j: number) => {
                      if (el.type === 'text') return <span key={j}>{el.content?.text}</span>
                      if (el.type === 'image' && el.content?.md5) {
                        return (
                          <img
                            key={j}
                            src={api.imageUrl(el.content.md5)}
                            alt=""
                            className="max-w-[200px] max-h-[200px] rounded-lg mt-1"
                            onError={(e) => {
                              ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                            }}
                          />
                        )
                      }
                      return (
                        <span key={j} className="text-[12px] text-[var(--qq-text-muted)]">
                          [{el.type}]
                        </span>
                      )
                    })}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
