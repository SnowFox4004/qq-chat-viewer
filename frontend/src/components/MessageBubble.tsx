import { useRef, useState } from 'react'
import {
  Download,
  ExternalLink,
  FileText,
  Layers,
  MapPin,
  Pause,
  Phone,
  Play,
  Reply,
  Zap,
} from 'lucide-react'
import { api } from '../api'
import type { ChatMessage, MessageElement } from '../types'
import { cleanFilename, formatBytes, formatDuration, formatTimeShort } from '../utils'
import { Avatar } from './Avatar'
import {
  MissingFilePlaceholder,
  MissingImagePlaceholder,
  MissingVideoPlaceholder,
  MissingVoicePlaceholder,
} from './MissingPlaceholder'

export interface QuoteJumpPayload {
  msgId?: string | null
  msgSeq?: number | null
  quotedTs?: number | null
  quotedText?: string | null
  quotedSenderQq?: string | null
  beforeSeqIdx: number
}

interface MessageBubbleProps {
  message: ChatMessage
  isGroup: boolean
  highlighted?: boolean
  onImageClick: (
    md5: string,
    seqIdx: number,
    meta?: { filename?: string | null; width?: number; height?: number; isSticker?: boolean }
  ) => void
  onJumpToQuote: (payload: QuoteJumpPayload) => void
  onOpenForward: (title: string, messages: any[]) => void
}

function cleanEmojiLabel(raw?: string | null): string {
  if (!raw) return '表情'
  return raw.replace(/^\/+/, '').trim() || '表情'
}

function SysFaceView({
  content,
  isSelf,
  large = false,
}: {
  content: Record<string, any>
  isSelf: boolean
  large?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const emojiId = content.emoji_id
  const hasNumericId = emojiId !== null && emojiId !== undefined && /^\d+$/.test(String(emojiId))
  const label = cleanEmojiLabel(content.text || content.raw_text)

  if (hasNumericId && !failed) {
    return (
      <img
        src={api.sysfaceUrl(emojiId)}
        alt={`[${label}]`}
        title={label}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`inline-block align-text-bottom object-contain select-none ${
          large ? 'w-8 h-8 mx-0.5' : 'w-[22px] h-[22px] mx-0.5'
        }`}
      />
    )
  }

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[13px] mx-0.5 ${
        isSelf ? 'bg-white/15' : 'bg-black/5 dark:bg-white/10'
      }`}
    >
      {content.unicode_glyph || `[${label}]`}
    </span>
  )
}

function ReactionEmoji({ emojiId }: { emojiId: string | number }) {
  const [failed, setFailed] = useState(false)
  const isNum = /^\d+$/.test(String(emojiId))
  if (isNum && !failed) {
    return (
      <img
        src={api.sysfaceUrl(emojiId)}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-4 h-4 object-contain"
      />
    )
  }
  return <span>😀</span>
}

function renderTextWithLinks(text: string, isSelf: boolean) {
  const urlRegex = /(https?:\/\/[^\s<>'"]+)/g
  const parts = text.split(urlRegex)
  return parts.map((part, i) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className={`underline underline-offset-2 break-all ${
            isSelf ? 'text-white hover:text-white/80' : 'text-[var(--qq-accent)] hover:opacity-80'
          }`}
        >
          {part}
        </a>
      )
    }
    return <span key={i}>{part}</span>
  })
}

function ImageElementView({
  content,
  isSelf,
  seqIdx,
  onImageClick,
}: {
  content: Record<string, any>
  isSelf: boolean
  seqIdx: number
  onImageClick: MessageBubbleProps['onImageClick']
}) {
  const [failed, setFailed] = useState(false)
  const md5 = (content.md5 || '').trim()
  const isSticker =
    content.sub_type === 1 ||
    content.sub_type === 2 ||
    content.sub_type === 7 ||
    (content.width > 0 && content.width <= 320 && content.height > 0 && content.height <= 320 && !!content.text)

  if (!md5 || failed) {
    return (
      <MissingImagePlaceholder
        width={content.width}
        height={content.height}
        size={content.size}
        summary={content.text}
        isSticker={isSticker}
        isFlash={!!content.is_flash}
        filename={content.filename}
        isSelf={isSelf}
      />
    )
  }

  // Pre-compute aspect-ratio-preserving box so prepended images never cause layout shift before load
  const rawW = Number(content.width) || 0
  const rawH = Number(content.height) || 0
  let boxStyle: React.CSSProperties | undefined
  if (rawW > 0 && rawH > 0) {
    const maxW = isSticker ? 140 : 220
    const maxH = isSticker ? 160 : 340
    const ratio = Math.min(maxW / rawW, maxH / rawH, 1)
    boxStyle = {
      width: Math.max(48, Math.round(rawW * ratio)),
      aspectRatio: `${rawW} / ${rawH}`,
    }
  }

  return (
    <div className="relative group inline-block max-w-full">
      <img
        src={api.imageUrl(md5)}
        alt={content.text || '图片'}
        loading="lazy"
        onError={() => setFailed(true)}
        onClick={() =>
          onImageClick(md5, seqIdx, {
            filename: content.filename,
            width: content.width,
            height: content.height,
            isSticker,
          })
        }
        style={boxStyle}
        className={`rounded-xl cursor-zoom-in object-contain bg-black/5 transition-transform hover:brightness-95 max-w-full ${
          boxStyle
            ? ''
            : isSticker
              ? 'max-w-[140px] sm:max-w-[160px] max-h-[160px]'
              : 'max-w-[220px] sm:max-w-[280px] max-h-[340px]'
        }`}
      />
      {content.is_flash === 1 && (
        <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/90 text-white text-[10px] font-medium shadow-sm">
          <Zap className="w-2.5 h-2.5" /> 闪照
        </span>
      )}
    </div>
  )
}

function VoiceElementView({ content, isSelf }: { content: Record<string, any>; isSelf: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const src = api.voiceUrl({
    md5: content.md5,
    filename: content.filename,
    content_hash: content.content_hash,
  })
  const dur = content.duration || 0

  if (failed) {
    return <MissingVoicePlaceholder duration={dur} text={content.text} isSelf={isSelf} />
  }

  const toggle = () => {
    const el = audioRef.current
    if (!el) return
    if (playing) {
      el.pause()
    } else {
      el.play().catch(() => setFailed(true))
    }
  }

  return (
    <div className="space-y-1">
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
      />
      <button
        type="button"
        onClick={toggle}
        className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg transition min-w-[110px] ${
          isSelf ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-black/5 dark:bg-white/8 hover:bg-black/10'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 shrink-0" /> : <Play className="w-4 h-4 shrink-0" />}
        <div className="flex items-center gap-0.5 flex-1">
          {[3, 6, 4, 8, 5, 7, 4, 6].map((h, i) => (
            <span
              key={i}
              style={{ height: h * 2 }}
              className={`w-0.5 rounded-full transition-all ${
                playing ? 'animate-pulse opacity-100' : 'opacity-65'
              } ${isSelf ? 'bg-white' : 'bg-[var(--qq-accent)]'}`}
            />
          ))}
        </div>
        <span className="text-[12px] font-medium tabular-nums">{formatDuration(dur)}</span>
      </button>
      {content.text && (
        <div className={`text-[12px] leading-relaxed ${isSelf ? 'text-white/90' : 'text-[var(--qq-text-secondary)]'}`}>
          {content.text}
        </div>
      )}
    </div>
  )
}

function VideoElementView({ content, isSelf }: { content: Record<string, any>; isSelf: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [coverFailed, setCoverFailed] = useState(false)
  const videoSrc = api.videoUrl(content.filename, content.cover_filename, false)
  const coverSrc = api.videoUrl(content.filename, content.cover_filename, true)

  if (failed) {
    return (
      <MissingVideoPlaceholder
        duration={content.duration}
        width={content.width}
        height={content.height}
        size={content.size}
        isSelf={isSelf}
      />
    )
  }

  if (expanded) {
    return (
      <video
        src={videoSrc}
        controls
        autoPlay
        onError={() => setFailed(true)}
        className="max-w-[300px] max-h-[340px] rounded-xl bg-black"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => setExpanded(true)}
      className="relative group block rounded-xl overflow-hidden bg-black/80 min-w-[180px] min-h-[120px] max-w-[260px]"
    >
      {!coverFailed ? (
        <img
          src={coverSrc}
          alt="视频封面"
          loading="lazy"
          onError={() => setCoverFailed(true)}
          className="w-full max-h-[240px] object-cover opacity-90 group-hover:opacity-100 transition"
        />
      ) : (
        <div className="w-[200px] h-[120px] flex items-center justify-center text-white/60 text-xs">
          视频预览
        </div>
      )}
      <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition">
        <div className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center text-white">
          <Play className="w-5 h-5 ml-0.5" />
        </div>
      </div>
      {content.duration ? (
        <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[11px] tabular-nums">
          {formatDuration(content.duration)}
        </span>
      ) : null}
    </button>
  )
}

function FileElementView({ content, isSelf }: { content: Record<string, any>; isSelf: boolean }) {
  const [missing, setMissing] = useState(false)
  const rawName = content.filename || content.name || ''
  const readable = cleanFilename(rawName) || '未命名文件'
  const sizeStr = formatBytes(content.size)

  if (!rawName || missing) {
    return <MissingFilePlaceholder filename={rawName} size={content.size} isSelf={isSelf} />
  }

  const handleDownload = async () => {
    const url = api.fileUrl(rawName)
    try {
      const res = await fetch(url, { method: 'HEAD' })
      if (!res.ok) {
        setMissing(true)
        return
      }
      window.open(url, '_blank')
    } catch {
      setMissing(true)
    }
  }

  return (
    <button
      type="button"
      onClick={handleDownload}
      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border min-w-0 max-w-full sm:min-w-[210px] sm:max-w-[300px] text-left transition ${
        isSelf
          ? 'bg-white/15 border-white/25 hover:bg-white/22 text-white'
          : 'bg-[var(--qq-surface)] border-[var(--qq-border)] hover:border-[var(--qq-accent)] text-[var(--qq-text)]'
      }`}
    >
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isSelf ? 'bg-white/20' : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'}`}>
        <FileText className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium truncate" title={readable}>
          {readable}
        </div>
        <div className={`text-[11px] mt-0.5 flex items-center gap-1.5 ${isSelf ? 'text-white/75' : 'text-[var(--qq-text-muted)]'}`}>
          {sizeStr && <span>{sizeStr}</span>}
          <Download className="w-3 h-3" />
          <span>点击下载</span>
        </div>
      </div>
    </button>
  )
}

function QuoteBar({
  content,
  isSelf,
  beforeSeqIdx,
  onJumpToQuote,
}: {
  content: Record<string, any>
  isSelf: boolean
  beforeSeqIdx: number
  onJumpToQuote: MessageBubbleProps['onJumpToQuote']
}) {
  const quotedEls: MessageElement[] = content.quoted_elements || []
  let snippet = content.summary || ''
  if (!snippet && quotedEls.length > 0) {
    snippet = quotedEls
      .map((el) => {
        if (el.type === 'text') return el.content.text || ''
        if (el.type === 'image') return '[图片]'
        if (el.type === 'voice') return '[语音]'
        if (el.type === 'video') return '[视频]'
        if (el.type === 'file') return `[文件] ${cleanFilename(el.content.filename) || ''}`
        if (el.type === 'emoji') return `[${cleanEmojiLabel(el.content.text || el.content.raw_text)}]`
        return `[${el.type}]`
      })
      .join(' ')
      .trim()
  }
  const plainQuotedText = quotedEls
    .filter((el) => el.type === 'text')
    .map((el) => el.content.text || '')
    .join('')
    .trim()
  const thumbMd5 = quotedEls.find((el) => el.type === 'image')?.content?.md5

  return (
    <button
      type="button"
      onClick={() =>
        onJumpToQuote({
          msgId: content.orig_msg_id_ref || content.orig_msg_id,
          msgSeq: content.orig_msg_seq,
          quotedTs: content.quoted_timestamp,
          quotedText: plainQuotedText || content.summary || null,
          quotedSenderQq: content.sender_num ? String(content.sender_num) : null,
          beforeSeqIdx,
        })
      }
      className={`w-full max-w-full overflow-hidden flex items-center gap-2 text-left text-[12px] px-2.5 py-1.5 rounded-lg mb-1.5 border-l-2 transition cursor-pointer ${
        isSelf
          ? 'bg-black/15 border-white/60 text-white/90 hover:bg-black/22'
          : 'bg-black/4 dark:bg-white/6 border-[var(--qq-accent)] text-[var(--qq-text-secondary)] hover:bg-black/8 dark:hover:bg-white/10'
      }`}
      title="点击定位到被引用的消息"
    >
      <Reply className="w-3.5 h-3.5 shrink-0 opacity-70" />
      <span className="truncate flex-1 min-w-0">{snippet || '引用消息（点击跳转）'}</span>
      {thumbMd5 && (
        <img
          src={api.imageUrl(thumbMd5)}
          alt=""
          className="w-7 h-7 rounded object-cover shrink-0 bg-black/10"
          onError={(e) => {
            ;(e.currentTarget as HTMLImageElement).style.display = 'none'
          }}
        />
      )}
    </button>
  )
}

export function MessageBubble({
  message,
  isGroup,
  highlighted,
  onImageClick,
  onJumpToQuote,
  onOpenForward,
}: MessageBubbleProps) {
  // System notice grey bar
  if (message.primary_type === 'notice') {
    const noticeText =
      message.elements.find((e) => e.type === 'notice')?.content?.text ||
      message.preview_text ||
      '系统提示'
    return (
      <div className="flex justify-center py-2 px-4">
        <span className="px-3 py-1 rounded-full text-[12px] bg-[var(--qq-notice-bg)] text-[var(--qq-text-muted)] max-w-[85%] text-center leading-snug break-words [overflow-wrap:anywhere]">
          {noticeText}
        </span>
      </div>
    )
  }

  const isSelf = message.is_self
  const hasOnlyImageOrVideo =
    message.elements.length > 0 &&
    message.elements.every((e) => e.type === 'image' || e.type === 'video' || e.type === 'file')
  const isPureEmojiMsg =
    message.elements.length > 0 &&
    message.elements.length <= 3 &&
    message.elements.every((e) => e.type === 'emoji')

  const renderElement = (el: MessageElement, idx: number) => {
    const c = el.content || {}
    switch (el.type) {
      case 'text': {
        const txt = c.text || ''
        if (!txt) return null
        return (
          <span
            key={idx}
            className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed text-[14px] ${
              c.is_at ? 'font-medium' : ''
            }`}
          >
            {renderTextWithLinks(txt, isSelf)}
          </span>
        )
      }
      case 'emoji':
        return <SysFaceView key={idx} content={c} isSelf={isSelf} large={isPureEmojiMsg} />
      case 'market_face':
      case 'bubble_face':
        return (
          <span
            key={idx}
            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[13px] mx-0.5 ${
              isSelf ? 'bg-white/15' : 'bg-black/5 dark:bg-white/10'
            }`}
          >
            {c.unicode_glyph || cleanEmojiLabel(c.text) || '[表情]'}
          </span>
        )
      case 'image':
        return (
          <div key={idx} className="my-0.5">
            <ImageElementView content={c} isSelf={isSelf} seqIdx={message.seq_idx} onImageClick={onImageClick} />
          </div>
        )
      case 'voice':
        return (
          <div key={idx}>
            <VoiceElementView content={c} isSelf={isSelf} />
          </div>
        )
      case 'video':
        return (
          <div key={idx}>
            <VideoElementView content={c} isSelf={isSelf} />
          </div>
        )
      case 'file':
      case 'online_file':
      case 'online_folder':
        return (
          <div key={idx}>
            <FileElementView content={c} isSelf={isSelf} />
          </div>
        )
      case 'quote':
        return <QuoteBar key={idx} content={c} isSelf={isSelf} beforeSeqIdx={message.seq_idx} onJumpToQuote={onJumpToQuote} />
      case 'multi_msg': {
        const title = c.title || '合并转发的聊天记录'
        const msgs = c.messages || []
        const summary = c.summary || (msgs.length ? `共 ${msgs.length} 条记录` : '点击查看详情')
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onOpenForward(title, msgs)}
            className={`w-[260px] max-w-full text-left rounded-xl border p-3 transition ${
              isSelf
                ? 'bg-white/14 border-white/25 hover:bg-white/20 text-white'
                : 'bg-[var(--qq-surface)] border-[var(--qq-border)] hover:border-[var(--qq-accent)] text-[var(--qq-text)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[13px] font-semibold">
              <Layers className="w-4 h-4 shrink-0" />
              <span className="truncate">{title}</span>
            </div>
            <div className={`text-[12px] mt-1.5 space-y-0.5 line-clamp-3 ${isSelf ? 'text-white/80' : 'text-[var(--qq-text-secondary)]'}`}>
              {msgs.slice(0, 3).map((m: any, i: number) => (
                <div key={i} className="truncate">
                  {m.sender_name}: {m.elements?.map((e: any) => (e.type === 'text' ? e.content.text : `[${e.type}]`)).join(' ')}
                </div>
              ))}
              {!msgs.length && <div>{summary}</div>}
            </div>
            <div className={`text-[11px] mt-2 pt-1.5 border-t ${isSelf ? 'border-white/20 text-white/70' : 'border-[var(--qq-border)] text-[var(--qq-text-muted)]'}`}>
              聊天记录 · {msgs.length ? `${msgs.length} 条` : '摘要'}
            </div>
          </button>
        )
      }
      case 'application':
      case 'red_packet': {
        const title = c.title || c.prompt || (el.type === 'red_packet' ? '红包消息' : '卡片消息')
        const desc = c.desc || ''
        const url = c.url || c.jump_url
        return (
          <div
            key={idx}
            className={`rounded-xl border p-3 max-w-full sm:max-w-[270px] break-words [overflow-wrap:anywhere] ${
              isSelf
                ? 'bg-white/14 border-white/25 text-white'
                : 'bg-[var(--qq-surface)] border-[var(--qq-border)] text-[var(--qq-text)]'
            }`}
          >
            <div className="text-[13px] font-semibold leading-snug">{title}</div>
            {desc && <div className={`text-[12px] mt-1 line-clamp-2 ${isSelf ? 'text-white/80' : 'text-[var(--qq-text-secondary)]'}`}>{desc}</div>}
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 text-[11px] mt-2 underline ${isSelf ? 'text-white/90' : 'text-[var(--qq-accent)]'}`}
              >
                打开链接 <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )
      }
      case 'call':
        return (
          <div key={idx} className="inline-flex items-center gap-1.5 text-[13px]">
            <Phone className="w-4 h-4 opacity-80" />
            <span>{c.text || c.desc || '通话消息'}</span>
          </div>
        )
      case 'location':
        return (
          <div key={idx} className="inline-flex items-center gap-1.5 text-[13px]">
            <MapPin className="w-4 h-4 opacity-80" />
            <span>{c.name || c.address || '位置共享'}</span>
          </div>
        )
      case 'markdown':
        return (
          <div key={idx} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[14px] leading-relaxed">
            {c.text || c.content || ''}
          </div>
        )
      default:
        return (
          <span key={idx} className="text-[12px] opacity-70 italic">
            {message.preview_text || '[暂不支持展示的消息]'}
          </span>
        )
    }
  }

  return (
    <div
      className={`group flex items-start gap-2 md:gap-2.5 px-3 md:px-5 py-1.5 transition-colors ${
        isSelf ? 'flex-row-reverse' : 'flex-row'
      } ${highlighted ? 'flash-highlight' : ''}`}
    >
      <Avatar
        name={message.sender_name || message.sender_qq || '?'}
        uid={message.sender_id}
        qq={message.sender_qq}
        size={36}
      />

      <div className={`flex flex-col min-w-0 max-w-[82%] md:max-w-[70%] ${isSelf ? 'items-end' : 'items-start'}`}>
        {/* Sender name in group chat + hover timestamp */}
        <div className={`flex items-center gap-2 mb-0.5 px-0.5 max-w-full ${isSelf ? 'flex-row-reverse' : ''}`}>
          {(isGroup || !isSelf) && message.sender_name && (
            <span className="text-[11px] text-[var(--qq-text-muted)] font-medium truncate">
              {message.sender_name}
            </span>
          )}
          <span className="text-[11px] text-[var(--qq-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity tabular-nums shrink-0">
            {formatTimeShort(message.timestamp)}
          </span>
        </div>

        {/* Bubble */}
        <div
          className={
            hasOnlyImageOrVideo
              ? 'max-w-full'
              : `max-w-full break-words [overflow-wrap:anywhere] px-3.5 py-2 rounded-2xl shadow-xs ${
                  isSelf
                    ? 'bg-[var(--qq-bubble-self)] text-[var(--qq-bubble-self-text)] rounded-tr-sm'
                    : 'bg-[var(--qq-bubble-other)] text-[var(--qq-bubble-other-text)] border border-[var(--qq-border)] rounded-tl-sm'
                }`
          }
        >
          {message.elements.map((el, i) => renderElement(el, i))}
        </div>

        {/* Reactions (only show valid reactions with count > 0) */}
        {(() => {
          const validReactions = (message.reactions || []).filter((r) => r.count > 0 && r.emoji_id)
          if (!validReactions.length) return null
          return (
            <div className="flex flex-wrap gap-1 mt-1">
              {validReactions.map((r, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] bg-[var(--qq-surface)] border border-[var(--qq-border)] text-[var(--qq-text-secondary)]"
                >
                  <span>
                    <ReactionEmoji emojiId={r.emoji_id} />
                  </span>
                  <span>{r.count}</span>
                </span>
              ))}
            </div>
          )
        })()}
      </div>
    </div>
  )
}
