import type {
  ChatMessage,
  ConfigValidation,
  Conversation,
  DailyStat,
  ImportJobStatus,
  ImportOverview,
  MediaItem,
  Member,
  SearchHit,
  ViewerConfig,
} from './types'

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const data = await res.json()
      if (data?.detail) detail = data.detail
    } catch {
      // ignore
    }
    throw new Error(detail)
  }
  return res.json()
}

export const api = {
  getOverview: () => req<ImportOverview>('/api/import/overview'),
  validateConfig: (cfg: ViewerConfig) =>
    req<ConfigValidation>('/api/import/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  browseFolder: (initial_dir?: string, title?: string) =>
    req<{ cancelled: boolean; path: string | null }>('/api/import/browse-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initial_dir: initial_dir || '', title: title || '选择目录' }),
    }),
  saveConfig: (cfg: ViewerConfig) =>
    req<{ config: ViewerConfig; sources: ImportOverview['sources']; validation: ConfigValidation }>(
      '/api/import/config',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      }
    ),
  startImport: () => req<{ ok: boolean; job: ImportJobStatus }>('/api/import/start', { method: 'POST' }),
  getImportStatus: () => req<ImportJobStatus>('/api/import/status'),
  cancelImport: () => req<{ ok: boolean; job: ImportJobStatus }>('/api/import/cancel', { method: 'POST' }),

  listConversations: (convType?: string, q?: string) => {
    const p = new URLSearchParams()
    if (convType && convType !== 'all') p.set('conv_type', convType)
    if (q) p.set('q', q)
    return req<{ items: Conversation[] }>(`/api/conversations?${p.toString()}`)
  },
  getMembers: (convId: string) =>
    req<{ items: Member[] }>(`/api/conversations/${encodeURIComponent(convId)}/members`),
  getDailyStats: (convId: string) =>
    req<{ items: DailyStat[] }>(`/api/conversations/${encodeURIComponent(convId)}/daily-stats`),
  getTypeCounts: (convId: string) =>
    req<{ counts: Record<string, number> }>(`/api/conversations/${encodeURIComponent(convId)}/type-counts`),
  getMedia: (convId: string, mediaType = 'image', availableOnly = false, offset = 0, limit = 120) => {
    const p = new URLSearchParams({
      media_type: mediaType,
      available_only: String(availableOnly),
      offset: String(offset),
      limit: String(limit),
    })
    return req<{ total: number; items: MediaItem[] }>(
      `/api/conversations/${encodeURIComponent(convId)}/media?${p.toString()}`
    )
  },
  getMediaAround: (
    convId: string,
    opts: {
      seqIdx?: number
      md5?: string
      filename?: string
      anchorId?: number
      direction?: 'around' | 'prev' | 'next'
      scope?: 'auto' | 'photo_video' | 'sticker' | 'all'
      limit?: number
    }
  ) => {
    const p = new URLSearchParams()
    if (opts.seqIdx !== undefined) p.set('seq_idx', String(opts.seqIdx))
    if (opts.md5) p.set('md5', opts.md5)
    if (opts.filename) p.set('filename', opts.filename)
    if (opts.anchorId !== undefined) p.set('anchor_id', String(opts.anchorId))
    if (opts.direction) p.set('direction', opts.direction)
    if (opts.scope) p.set('scope', opts.scope)
    if (opts.limit !== undefined) p.set('limit', String(opts.limit))
    return req<{
      items: Array<{
        id: number
        msg_seq_idx: number
        timestamp: number
        date_str: string
        media_type: 'image' | 'video'
        md5: string | null
        filename: string | null
        width: number
        height: number
        duration: number
        is_sticker: number
      }>
      current_index: number
      has_prev: boolean
      has_next: boolean
      effective_scope: 'photo_video' | 'sticker' | 'all'
    }>(`/api/conversations/${encodeURIComponent(convId)}/media/around?${p.toString()}`)
  },

  getMessages: (params: {
    conv_id: string
    before?: number
    after?: number
    around?: number
    msg_type?: string
    sender_id?: string
    date_from?: string
    date_to?: string
    limit?: number
  }) => {
    const p = new URLSearchParams({ conv_id: params.conv_id })
    if (params.before !== undefined) p.set('before', String(params.before))
    if (params.after !== undefined) p.set('after', String(params.after))
    if (params.around !== undefined) p.set('around', String(params.around))
    if (params.msg_type && params.msg_type !== 'all') p.set('msg_type', params.msg_type)
    if (params.sender_id) p.set('sender_id', params.sender_id)
    if (params.date_from) p.set('date_from', params.date_from)
    if (params.date_to) p.set('date_to', params.date_to)
    if (params.limit) p.set('limit', String(params.limit))
    return req<{ items: ChatMessage[]; has_older: boolean; has_newer: boolean }>(
      `/api/messages?${p.toString()}`
    )
  },

  locateQuote: (
    convId: string,
    opts: {
      msgId?: string | null
      msgSeq?: number | null
      quotedTs?: number | null
      quotedText?: string | null
      quotedSenderQq?: string | null
      beforeSeqIdx?: number | null
    }
  ) => {
    const p = new URLSearchParams({ conv_id: convId })
    if (opts.msgId) p.set('msg_id', opts.msgId)
    if (opts.msgSeq != null) p.set('msg_seq', String(opts.msgSeq))
    if (opts.quotedTs != null && opts.quotedTs > 0) p.set('quoted_ts', String(opts.quotedTs))
    if (opts.quotedText) p.set('quoted_text', opts.quotedText)
    if (opts.quotedSenderQq) p.set('quoted_sender_qq', opts.quotedSenderQq)
    if (opts.beforeSeqIdx != null) p.set('before_seq_idx', String(opts.beforeSeqIdx))
    return req<{ found: boolean; seq_idx: number | null; method?: string | null }>(
      `/api/messages/locate-quote?${p.toString()}`
    )
  },

  search: (params: {
    q: string
    conv_id?: string
    msg_type?: string
    date_from?: string
    date_to?: string
    limit?: number
    offset?: number
  }) => {
    const p = new URLSearchParams({ q: params.q })
    if (params.conv_id) p.set('conv_id', params.conv_id)
    if (params.msg_type && params.msg_type !== 'all') p.set('msg_type', params.msg_type)
    if (params.date_from) p.set('date_from', params.date_from)
    if (params.date_to) p.set('date_to', params.date_to)
    if (params.limit) p.set('limit', String(params.limit))
    if (params.offset) p.set('offset', String(params.offset))
    return req<{ total: number; items: SearchHit[] }>(`/api/search?${p.toString()}`)
  },

  imageUrl: (md5: string) => `/api/media/image/${encodeURIComponent(md5.toUpperCase())}`,
  voiceUrl: (opts: { md5?: string | null; filename?: string | null; content_hash?: string | null }) => {
    const p = new URLSearchParams()
    if (opts.md5) p.set('md5', opts.md5)
    if (opts.filename) p.set('filename', opts.filename)
    if (opts.content_hash) p.set('content_hash', opts.content_hash)
    return `/api/media/voice?${p.toString()}`
  },
  videoUrl: (filename?: string | null, coverFilename?: string | null, cover = false) => {
    const p = new URLSearchParams()
    if (filename) p.set('filename', filename)
    if (coverFilename) p.set('cover_filename', coverFilename)
    if (cover) p.set('cover', 'true')
    return `/api/media/video?${p.toString()}`
  },
  fileUrl: (filename: string) => `/api/media/file?filename=${encodeURIComponent(filename)}`,
  avatarUrl: (uid?: string | null, qq?: string | null, isGroup = false) => {
    const p = new URLSearchParams()
    if (uid) p.set('uid', uid)
    if (qq) p.set('qq', qq)
    if (isGroup) p.set('group', 'true')
    return `/api/media/avatar?${p.toString()}`
  },
  sysfaceUrl: (emojiId: number | string) => `/api/media/sysface/${encodeURIComponent(String(emojiId))}`,
}
