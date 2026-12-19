import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  Calendar,
  ChevronUp,
  Database,
  Filter,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
} from 'lucide-react'
import { api } from './api'
import { CalendarModal } from './components/CalendarModal'
import { ForwardModal } from './components/ForwardModal'
import { GalleryPanel } from './components/GalleryPanel'
import { ImportModal } from './components/ImportModal'
import { Lightbox, type LightboxImageItem } from './components/Lightbox'
import { MessageBubble, type QuoteJumpPayload } from './components/MessageBubble'
import { SearchPanel } from './components/SearchPanel'
import { Sidebar } from './components/Sidebar'
import type { ChatMessage, Conversation, DailyStat, ImportOverview } from './types'
import { formatDivider, MSG_TYPE_OPTIONS } from './utils'

export default function App() {
  const [dark, setDark] = useState(() => localStorage.getItem('qq-viewer-theme') === 'dark')
  const [overview, setOverview] = useState<ImportOverview | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const [conversations, setConversations] = useState<Conversation[]>([])
  const [convTypeFilter, setConvTypeFilter] = useState('all')
  const [convSearch, setConvSearch] = useState('')
  const [activeConv, setActiveConv] = useState<Conversation | null>(null)
  const [mobileShowChat, setMobileShowChat] = useState(false)

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasOlder, setHasOlder] = useState(false)
  const [hasNewer, setHasNewer] = useState(false)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const [msgTypeFilter, setMsgTypeFilter] = useState('all')
  const [showFilters, setShowFilters] = useState(false)
  const [senderFilter, setSenderFilter] = useState<'all' | 'self' | 'other'>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [searchOpen, setSearchOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [dailyStats, setDailyStats] = useState<DailyStat[]>([])

  const [highlightSeq, setHighlightSeq] = useState<number | null>(null)
  const [lightboxImg, setLightboxImg] = useState<LightboxImageItem | null>(null)
  const [forwardData, setForwardData] = useState<{ title: string; messages: any[] } | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const listInnerRef = useRef<HTMLDivElement | null>(null)
  const msgRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  const loadingMoreRef = useRef(false)
  const lastScrollTopRef = useRef(0)
  const cooldownUntilRef = useRef(0)
  const touchingRef = useRef(false)
  const skipNextLatestLoadRef = useRef(false)
  const pendingJumpSeqRef = useRef<number | null>(null)
  const pendingAnchorRef = useRef<{ seqIdx: number; bottom: number; prevScrollHeight: number; prevScrollTop: number } | null>(null)

  const showToast = useCallback((text: string) => {
    setToast(text)
    setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 2600)
  }, [])

  // Theme class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('qq-viewer-theme', dark ? 'dark' : 'light')
  }, [dark])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setGalleryOpen(false)
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Load overview
  const refreshOverview = useCallback(async () => {
    try {
      const ov = await api.getOverview()
      setOverview(ov)
      if (!ov.index.indexed && ov.job.state !== 'running') {
        setImportOpen(true)
      }
    } catch {
      // backend might still be starting
    }
  }, [])

  useEffect(() => {
    refreshOverview()
  }, [refreshOverview])

  // Poll live status while import is running
  useEffect(() => {
    if (overview?.job.state !== 'running') return
    const timer = setInterval(refreshOverview, 650)
    return () => clearInterval(timer)
  }, [overview?.job.state, refreshOverview])

  // Load conversations when indexed
  const loadConversations = useCallback(async () => {
    if (!overview?.index.indexed) return
    try {
      const res = await api.listConversations(convTypeFilter, convSearch)
      setConversations(res.items)
      setActiveConv((cur) => {
        if (cur && res.items.some((c) => c.id === cur.id)) return cur
        return res.items[0] || null
      })
    } catch {
      setConversations([])
    }
  }, [overview?.index.indexed, convTypeFilter, convSearch])

  useEffect(() => {
    loadConversations()
  }, [loadConversations])

  // Load daily stats for active conversation
  useEffect(() => {
    if (!activeConv) {
      setDailyStats([])
      return
    }
    api.getDailyStats(activeConv.id).then((r) => setDailyStats(r.items)).catch(() => setDailyStats([]))
  }, [activeConv?.id])

  // Load latest messages for active conversation & filters
  const loadLatestMessages = useCallback(
    async (convId: string) => {
      setLoadingMsgs(true)
      try {
        const res = await api.getMessages({
          conv_id: convId,
          msg_type: msgTypeFilter,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          limit: 80,
        })
        setMessages(res.items)
        setHasOlder(res.has_older)
        setHasNewer(false)
        cooldownUntilRef.current = Date.now() + 450
        requestAnimationFrame(() => {
          const el = scrollRef.current
          if (el) {
            el.scrollTop = el.scrollHeight
            lastScrollTopRef.current = el.scrollTop
          }
        })
      } finally {
        setLoadingMsgs(false)
      }
    },
    [msgTypeFilter, dateFrom, dateTo]
  )

  useEffect(() => {
    if (skipNextLatestLoadRef.current) {
      skipNextLatestLoadRef.current = false
      return
    }
    if (activeConv) {
      loadLatestMessages(activeConv.id)
    } else {
      setMessages([])
    }
  }, [activeConv?.id, msgTypeFilter, dateFrom, dateTo, loadLatestMessages])

  // Pick the topmost visible message and record its bottom edge (immune to top divider disappearing after prepend)
  const captureTopAnchor = useCallback((): {
    seqIdx: number
    bottom: number
    prevScrollHeight: number
    prevScrollTop: number
  } | null => {
    const el = scrollRef.current
    if (!el || !messages.length) return null
    const containerTop = el.getBoundingClientRect().top
    for (const m of messages) {
      const node = msgRefs.current.get(m.seq_idx) || el.querySelector<HTMLDivElement>(`[data-seq-idx="${m.seq_idx}"]`)
      if (!node) continue
      const rect = node.getBoundingClientRect()
      if (rect.bottom > containerTop + 4) {
        return {
          seqIdx: m.seq_idx,
          bottom: rect.bottom,
          prevScrollHeight: el.scrollHeight,
          prevScrollTop: el.scrollTop,
        }
      }
    }
    const first = msgRefs.current.get(messages[0].seq_idx) || el.querySelector<HTMLDivElement>(`[data-seq-idx="${messages[0].seq_idx}"]`)
    return first
      ? {
          seqIdx: messages[0].seq_idx,
          bottom: first.getBoundingClientRect().bottom,
          prevScrollHeight: el.scrollHeight,
          prevScrollTop: el.scrollTop,
        }
      : null
  }, [messages])

  // Synchronously restore anchor pixel position before browser paint, and brake mobile momentum scroll
  // so WebKit/Blink compositor cannot snap scrollTop back to 0 (top of newly prepended batch).
  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current
    if (!anchor) return
    pendingAnchorRef.current = null
    const el = scrollRef.current
    if (!el) return

    const getAnchorNode = () =>
      msgRefs.current.get(anchor.seqIdx) || el.querySelector<HTMLDivElement>(`[data-seq-idx="${anchor.seqIdx}"]`)

    const applyCorrection = (brakeMomentum: boolean) => {
      const node = getAnchorNode()
      let targetTop: number
      if (node) {
        const delta = node.getBoundingClientRect().bottom - anchor.bottom
        if (Math.abs(delta) <= 0.5) return
        targetTop = el.scrollTop + delta
      } else {
        const heightDelta = el.scrollHeight - anchor.prevScrollHeight
        if (heightDelta <= 0) return
        targetTop = anchor.prevScrollTop + heightDelta
      }

      if (brakeMomentum) {
        // Briefly toggle overflow-y to cancel active compositor momentum fling on iOS/Android
        const prevOverflow = el.style.overflowY
        el.style.overflowY = 'hidden'
        el.scrollTop = targetTop
        void el.offsetHeight
        el.style.overflowY = prevOverflow || ''
      } else {
        el.scrollTop = targetTop
      }
      lastScrollTopRef.current = el.scrollTop
    }

    applyCorrection(true)
    cooldownUntilRef.current = Date.now() + 650

    // Guard against async compositor overwrite on the next 1-2 frames if user is not actively dragging
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      if (!touchingRef.current) {
        const node = getAnchorNode()
        if (node && Math.abs(node.getBoundingClientRect().bottom - anchor.bottom) > 12) {
          applyCorrection(true)
        }
      }
      raf2 = requestAnimationFrame(() => {
        if (!touchingRef.current) {
          const node = getAnchorNode()
          if (node && Math.abs(node.getBoundingClientRect().bottom - anchor.bottom) > 12) {
            applyCorrection(false)
          }
        }
      })
    })

    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [messages])

  // Synchronously center target message after jumpToMessage, and keep it locked during ~500ms
  // while above-the-fold images/video covers settle (cancels immediately on user touch/wheel).
  useLayoutEffect(() => {
    const seqIdx = pendingJumpSeqRef.current
    if (seqIdx === null) return
    pendingJumpSeqRef.current = null
    const el = scrollRef.current
    if (!el) return

    const centerTarget = () => {
      const node =
        msgRefs.current.get(seqIdx) || el.querySelector<HTMLDivElement>(`[data-seq-idx="${seqIdx}"]`)
      if (!node) return false
      const cRect = el.getBoundingClientRect()
      const nRect = node.getBoundingClientRect()
      const targetDelta = nRect.top + nRect.height / 2 - (cRect.top + cRect.height / 2)
      if (Math.abs(targetDelta) > 1) {
        el.scrollTop += targetDelta
      }
      lastScrollTopRef.current = el.scrollTop
      return true
    }

    centerTarget()
    cooldownUntilRef.current = Date.now() + 650

    let stopped = false
    const stopLock = () => {
      stopped = true
      ro?.disconnect()
    }
    el.addEventListener('touchstart', stopLock, { passive: true, once: true })
    el.addEventListener('wheel', stopLock, { passive: true, once: true })
    el.addEventListener('pointerdown', stopLock, { passive: true, once: true })

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && listInnerRef.current) {
      ro = new ResizeObserver(() => {
        if (!stopped) centerTarget()
      })
      ro.observe(listInnerRef.current)
    }

    const timer = window.setTimeout(stopLock, 550)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      ro?.disconnect()
      el.removeEventListener('touchstart', stopLock)
      el.removeEventListener('wheel', stopLock)
      el.removeEventListener('pointerdown', stopLock)
    }
  }, [messages])

  // Load older messages while preserving exact visual position
  const handleLoadOlder = useCallback(async () => {
    if (!activeConv || !hasOlder || loadingMoreRef.current || !messages.length) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const oldest = messages[0].seq_idx
      const res = await api.getMessages({
        conv_id: activeConv.id,
        before: oldest,
        msg_type: msgTypeFilter,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        limit: 80,
      })
      if (res.items.length > 0) {
        // Capture anchor AFTER network await and RIGHT BEFORE state update
        // so any user momentum scroll during the fetch is preserved accurately.
        pendingAnchorRef.current = captureTopAnchor()
        setMessages((cur) => [...res.items, ...cur])
      }
      setHasOlder(res.has_older)
      cooldownUntilRef.current = Date.now() + 600
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [activeConv, hasOlder, messages, msgTypeFilter, dateFrom, dateTo, captureTopAnchor])

  // Load newer messages
  const handleLoadNewer = useCallback(async () => {
    if (!activeConv || !hasNewer || loadingMoreRef.current || !messages.length) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const newest = messages[messages.length - 1].seq_idx
      const res = await api.getMessages({
        conv_id: activeConv.id,
        after: newest,
        msg_type: msgTypeFilter,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        limit: 80,
      })
      if (res.items.length > 0) {
        setMessages((cur) => [...cur, ...res.items])
      }
      setHasNewer(res.has_newer)
      cooldownUntilRef.current = Date.now() + 600
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [activeConv, hasNewer, messages, msgTypeFilter, dateFrom, dateTo])

  // Auto-load older/newer with direction check + cooldown to prevent rapid multi-triggering on fast fling
  const handleStreamScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const curTop = el.scrollTop
    const prevTop = lastScrollTopRef.current
    lastScrollTopRef.current = curTop

    if (loadingMsgs || loadingMoreRef.current) return
    if (Date.now() < cooldownUntilRef.current) return

    const scrollingUp = curTop < prevTop
    const scrollingDown = curTop > prevTop

    if (scrollingUp && curTop < 80 && hasOlder) {
      handleLoadOlder()
    } else if (scrollingDown && el.scrollHeight - curTop - el.clientHeight < 80 && hasNewer) {
      handleLoadNewer()
    }
  }, [loadingMsgs, hasOlder, hasNewer, handleLoadOlder, handleLoadNewer])

  // Jump directly to a specific seq_idx (relative smooth scroll if already loaded; seamless anchor swap otherwise)
  const jumpToMessage = useCallback(
    async (convId: string, seqIdx: number) => {
      const sameConv = activeConv?.id === convId
      const alreadyLoaded = sameConv && messages.some((m) => m.seq_idx === seqIdx)
      const filtersActive = msgTypeFilter !== 'all' || senderFilter !== 'all' || !!dateFrom || !!dateTo

      if (alreadyLoaded && !filtersActive) {
        cooldownUntilRef.current = Date.now() + 650
        const node = msgRefs.current.get(seqIdx)
        if (node) {
          node.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
        setHighlightSeq(seqIdx)
        setTimeout(() => setHighlightSeq((cur) => (cur === seqIdx ? null : cur)), 2200)
        return
      }

      if (!sameConv) {
        const found = conversations.find((c) => c.id === convId)
        if (found) {
          skipNextLatestLoadRef.current = true
          setActiveConv(found)
        }
      }
      if (filtersActive) {
        skipNextLatestLoadRef.current = true
        setMsgTypeFilter('all')
        setSenderFilter('all')
        setDateFrom('')
        setDateTo('')
      }

      // Fetch quietly without unmounting the current message list (no full-page reload flash)
      try {
        const res = await api.getMessages({ conv_id: convId, around: seqIdx, limit: 80 })
        pendingJumpSeqRef.current = seqIdx
        setMessages(res.items)
        setHasOlder(res.has_older)
        setHasNewer(res.has_newer)
        setHighlightSeq(seqIdx)
        cooldownUntilRef.current = Date.now() + 650
        setTimeout(() => setHighlightSeq((cur) => (cur === seqIdx ? null : cur)), 2200)
      } catch {
        showToast('跳转失败，请重试')
      }
    },
    [activeConv, conversations, messages, msgTypeFilter, senderFilter, dateFrom, dateTo, showToast]
  )

  const handleJumpToQuote = async (payload: QuoteJumpPayload) => {
    if (!activeConv) return
    const res = await api.locateQuote(activeConv.id, payload)
    if (res.found && res.seq_idx != null) {
      jumpToMessage(activeConv.id, res.seq_idx)
    } else {
      showToast('未能定位到被引用的原始消息')
    }
  }

  // Filter displayed messages by sender (client-side quick toggle)
  const displayedMessages = useMemo(() => {
    if (senderFilter === 'all') return messages
    return messages.filter((m) => (senderFilter === 'self' ? m.is_self : !m.is_self))
  }, [messages, senderFilter])

  const activeFilterCount =
    (msgTypeFilter !== 'all' ? 1 : 0) +
    (senderFilter !== 'all' ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0)

  return (
    <div className="h-dvh w-screen flex overflow-hidden bg-[var(--qq-bg)] text-[var(--qq-text)]">
      {/* Left sidebar (full-screen list on mobile when no chat opened) */}
      <Sidebar
        conversations={conversations}
        activeId={activeConv?.id || null}
        convTypeFilter={convTypeFilter}
        searchQuery={convSearch}
        dark={dark}
        hiddenOnMobile={mobileShowChat && !!activeConv}
        onSelect={(conv) => {
          setActiveConv(conv)
          setMobileShowChat(true)
          setMsgTypeFilter('all')
          setSenderFilter('all')
        }}
        onTypeChange={setConvTypeFilter}
        onSearchChange={setConvSearch}
        onToggleTheme={() => setDark((d) => !d)}
        onOpenImport={() => setImportOpen(true)}
      />

      {/* Main chat area */}
      <main
        className={`${
          !mobileShowChat && overview?.index.indexed ? 'hidden md:flex' : 'flex'
        } flex-1 min-w-0 flex-col h-full bg-[var(--qq-chat-bg)] relative`}
      >
        {!overview?.index.indexed ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-[var(--qq-accent)]/12 text-[var(--qq-accent)] flex items-center justify-center mb-4">
              <Sparkles className="w-8 h-8" />
            </div>
            <h1 className="text-[20px] font-semibold">欢迎使用 QQ 聊天记录展示器</h1>
            <p className="text-[13px] text-[var(--qq-text-secondary)] mt-2 max-w-[420px] leading-relaxed">
              首次使用请导入本地已解密的 QQNT 数据库。导入全程只读，不会修改你的任何原始备份。
            </p>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--qq-accent)] text-white text-[14px] font-medium hover:bg-[var(--qq-accent-hover)] shadow-sm"
            >
              <Database className="w-4 h-4" />
              配置并导入聊天记录
            </button>
          </div>
        ) : !activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center text-[var(--qq-text-muted)]">
            <MessageSquareText className="w-12 h-12 opacity-30 mb-3" />
            <span className="text-[14px]">请从左侧选择一个会话开始浏览</span>
          </div>
        ) : (
          <>
            {/* Chat header */}
            <header className="h-[56px] md:h-[60px] shrink-0 px-3 md:px-5 flex items-center justify-between gap-2 bg-[var(--qq-surface)] border-b border-[var(--qq-border)]">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowChat(false)}
                  title="返回会话列表"
                  className="md:hidden p-1.5 -ml-1 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)] shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[15px] md:text-[15.5px] font-semibold truncate">{activeConv.title}</h2>
                    {activeConv.peer_qq && (
                      <span className="hidden sm:inline text-[11px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/8 text-[var(--qq-text-muted)] tabular-nums">
                        {activeConv.peer_qq}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] md:text-[11.5px] text-[var(--qq-text-muted)] mt-0.5 flex items-center gap-2.5 tabular-nums truncate">
                    <span>共 {activeConv.message_count.toLocaleString()} 条</span>
                    {activeConv.image_count > 0 && <span>{activeConv.image_count.toLocaleString()} 图</span>}
                    {activeConv.voice_count > 0 && <span className="hidden sm:inline">{activeConv.voice_count} 语音</span>}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  title="筛选消息类型 / 发送者 / 日期"
                  className={`inline-flex items-center gap-1 px-2 md:px-2.5 py-1.5 rounded-lg text-[12px] transition ${
                    showFilters || activeFilterCount > 0
                      ? 'bg-[var(--qq-accent)]/12 text-[var(--qq-accent)] font-medium'
                      : 'hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]'
                  }`}
                >
                  <Filter className="w-4 h-4" />
                  <span className="hidden sm:inline">筛选</span>
                  {activeFilterCount > 0 && (
                    <span className="px-1.5 rounded-full bg-[var(--qq-accent)] text-white text-[10px]">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setCalendarOpen(true)}
                  title="按日期日历跳转"
                  className="p-2 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
                >
                  <Calendar className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false)
                    setGalleryOpen((v) => !v)
                  }}
                  title="媒体相册与文件"
                  className={`p-2 rounded-lg transition ${
                    galleryOpen
                      ? 'bg-[var(--qq-accent)]/12 text-[var(--qq-accent)]'
                      : 'hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]'
                  }`}
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setGalleryOpen(false)
                    setSearchOpen((v) => !v)
                  }}
                  title="搜索聊天记录 (Ctrl+K)"
                  className={`p-2 rounded-lg transition ${
                    searchOpen
                      ? 'bg-[var(--qq-accent)]/12 text-[var(--qq-accent)]'
                      : 'hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Filter strip */}
            {showFilters && (
              <div className="px-5 py-2.5 bg-[var(--qq-surface)] border-b border-[var(--qq-border)] space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {MSG_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setMsgTypeFilter(opt.key)}
                      className={`px-2.5 py-1 rounded-full text-[12px] transition ${
                        msgTypeFilter === opt.key
                          ? 'bg-[var(--qq-accent)] text-white font-medium'
                          : 'bg-[var(--qq-bg)] text-[var(--qq-text-secondary)] hover:bg-[var(--qq-surface-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[12px]">
                  <div className="flex items-center gap-1">
                    <span className="text-[var(--qq-text-muted)]">发送者：</span>
                    {(
                      [
                        { k: 'all', l: '全部' },
                        { k: 'self', l: '仅看我' },
                        { k: 'other', l: '仅看对方' },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.k}
                        type="button"
                        onClick={() => setSenderFilter(o.k)}
                        className={`px-2 py-0.5 rounded-md transition ${
                          senderFilter === o.k
                            ? 'bg-[var(--qq-accent)]/15 text-[var(--qq-accent)] font-medium'
                            : 'text-[var(--qq-text-secondary)] hover:bg-[var(--qq-surface-hover)]'
                        }`}
                      >
                        {o.l}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--qq-text-muted)]">日期：</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="px-2 py-0.5 rounded-md bg-[var(--qq-bg)] border border-[var(--qq-border)]"
                    />
                    <span className="text-[var(--qq-text-muted)]">至</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="px-2 py-0.5 rounded-md bg-[var(--qq-bg)] border border-[var(--qq-border)]"
                    />
                  </div>

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMsgTypeFilter('all')
                        setSenderFilter('all')
                        setDateFrom('')
                        setDateTo('')
                      }}
                      className="text-[var(--qq-accent)] hover:underline ml-auto"
                    >
                      重置筛选
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Message stream */}
            <div
              ref={scrollRef}
              onScroll={handleStreamScroll}
              onTouchStart={() => {
                touchingRef.current = true
              }}
              onTouchEnd={() => {
                touchingRef.current = false
              }}
              onTouchCancel={() => {
                touchingRef.current = false
              }}
              className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain py-4 [overflow-anchor:none]"
            >
              {loadingMsgs ? (
                <div className="h-full flex items-center justify-center text-[var(--qq-text-muted)] gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="text-[13px]">加载消息中…</span>
                </div>
              ) : displayedMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[13px] text-[var(--qq-text-muted)]">
                  当前筛选条件下没有消息
                </div>
              ) : (
                <div ref={listInnerRef} className="max-w-[960px] mx-auto">
                  {hasOlder && (
                    <div className="flex justify-center pb-3">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={handleLoadOlder}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] bg-[var(--qq-surface)] border border-[var(--qq-border)] text-[var(--qq-text-secondary)] hover:border-[var(--qq-accent)] hover:text-[var(--qq-accent)] transition disabled:opacity-50"
                      >
                        {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ChevronUp className="w-3.5 h-3.5" />}
                        加载更早的消息
                      </button>
                    </div>
                  )}

                  {displayedMessages.map((msg, i) => {
                    const prev = i > 0 ? displayedMessages[i - 1] : null
                    const showDivider =
                      !prev || msg.date_str !== prev.date_str || msg.timestamp - prev.timestamp > 300
                    return (
                      <div
                        key={msg.seq_idx}
                        data-seq-idx={msg.seq_idx}
                        ref={(el) => {
                          if (el) msgRefs.current.set(msg.seq_idx, el)
                          else msgRefs.current.delete(msg.seq_idx)
                        }}
                      >
                        {showDivider && (
                          <div className="flex justify-center my-3">
                            <span className="px-3 py-0.5 rounded-full text-[11px] text-[var(--qq-text-muted)] bg-[var(--qq-notice-bg)] tabular-nums">
                              {formatDivider(msg.timestamp)}
                            </span>
                          </div>
                        )}
                        <MessageBubble
                          message={msg}
                          isGroup={activeConv.conv_type === 'group'}
                          highlighted={highlightSeq === msg.seq_idx}
                          onImageClick={(md5, seqIdx, meta) =>
                            setLightboxImg({
                              mediaType: 'image',
                              md5,
                              seqIdx,
                              filename: meta?.filename,
                              width: meta?.width,
                              height: meta?.height,
                              isSticker: meta?.isSticker,
                            })
                          }
                          onJumpToQuote={handleJumpToQuote}
                          onOpenForward={(title, msgs) => setForwardData({ title, messages: msgs })}
                        />
                      </div>
                    )
                  })}

                  {hasNewer && (
                    <div className="flex justify-center gap-2 pt-4 pb-2">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={handleLoadNewer}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[12px] bg-[var(--qq-surface)] border border-[var(--qq-border)] text-[var(--qq-text-secondary)] hover:border-[var(--qq-accent)] hover:text-[var(--qq-accent)] transition"
                      >
                        加载更多消息
                      </button>
                      <button
                        type="button"
                        onClick={() => activeConv && loadLatestMessages(activeConv.id)}
                        className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full text-[12px] bg-[var(--qq-accent)] text-white hover:bg-[var(--qq-accent-hover)] transition"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                        回到最新
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Toast */}
        {toast && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-black/75 text-white text-[12.5px] shadow-lg backdrop-blur-xs">
            {toast}
          </div>
        )}
      </main>

      {/* Right drawers */}
      <SearchPanel
        open={searchOpen}
        convId={activeConv?.id || null}
        onClose={() => setSearchOpen(false)}
        onJump={(convId, seqIdx) => {
          setMobileShowChat(true)
          setSearchOpen(false)
          jumpToMessage(convId, seqIdx)
        }}
      />

      <GalleryPanel
        open={galleryOpen}
        convId={activeConv?.id || null}
        onClose={() => setGalleryOpen(false)}
        onJump={(seqIdx) => {
          if (activeConv) {
            setMobileShowChat(true)
            setGalleryOpen(false)
            jumpToMessage(activeConv.id, seqIdx)
          }
        }}
        onPreviewImage={(md5, seqIdx, meta) =>
          setLightboxImg({
            mediaType: 'image',
            md5,
            seqIdx,
            filename: meta?.filename,
            width: meta?.width,
            height: meta?.height,
          })
        }
      />

      {/* Modals */}
      <CalendarModal
        open={calendarOpen}
        stats={dailyStats}
        onClose={() => setCalendarOpen(false)}
        onSelectDate={(st) => activeConv && jumpToMessage(activeConv.id, st.first_seq_idx)}
      />

      <Lightbox
        convId={activeConv?.id || null}
        image={lightboxImg}
        onClose={() => setLightboxImg(null)}
        onJump={(seqIdx) => activeConv && jumpToMessage(activeConv.id, seqIdx)}
      />

      <ForwardModal data={forwardData} onClose={() => setForwardData(null)} />

      <ImportModal
        open={importOpen}
        overview={overview}
        onClose={() => setImportOpen(false)}
        onRefresh={refreshOverview}
        onImportComplete={() => {
          refreshOverview()
          loadConversations()
        }}
      />
    </div>
  )
}
