import { FileWarning, ImageOff, MicOff, Smile, VideoOff } from 'lucide-react'
import { cleanFilename, formatBytes, formatDuration } from '../utils'

interface MissingImageProps {
  width?: number
  height?: number
  size?: number
  summary?: string
  isSticker?: boolean
  isFlash?: boolean
  filename?: string | null
  isSelf?: boolean
}

export function MissingImagePlaceholder({
  width,
  height,
  size,
  summary,
  isSticker,
  isFlash,
  filename,
  isSelf,
}: MissingImageProps) {
  const dims = width && height ? `${width} × ${height}` : null
  const sizeStr = formatBytes(size)
  const readableName = cleanFilename(filename)
  const title = isFlash
    ? '闪照已过期或未缓存'
    : isSticker
      ? '表情包未在本地找到'
      : '图片未在本地缓存'

  return (
    <div
      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-dashed max-w-[280px] ${
        isSelf
          ? 'bg-white/12 border-white/35 text-white/90'
          : 'bg-[var(--qq-missing-bg)] border-[var(--qq-missing-border)] text-[var(--qq-text-secondary)]'
      }`}
    >
      <div
        className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
          isSelf ? 'bg-white/15' : 'bg-black/5 dark:bg-white/5'
        }`}
      >
        {isSticker ? <Smile className="w-5 h-5 opacity-80" /> : <ImageOff className="w-5 h-5 opacity-80" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium leading-snug">{title}</div>
        <div className={`text-[11px] mt-0.5 flex flex-wrap gap-x-2 ${isSelf ? 'text-white/75' : 'text-[var(--qq-text-muted)]'}`}>
          {dims && <span>{dims}</span>}
          {sizeStr && <span>{sizeStr}</span>}
          {readableName && <span className="truncate max-w-[160px]">{readableName}</span>}
          {!dims && !sizeStr && !readableName && summary && <span className="truncate">{summary}</span>}
        </div>
      </div>
    </div>
  )
}

export function MissingFilePlaceholder({
  filename,
  size,
  isSelf,
}: {
  filename?: string | null
  size?: number
  isSelf?: boolean
}) {
  const readable = cleanFilename(filename) || '未命名文件'
  const sizeStr = formatBytes(size)
  return (
    <div
      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-dashed min-w-[210px] max-w-[300px] ${
        isSelf
          ? 'bg-white/12 border-white/35 text-white/90'
          : 'bg-[var(--qq-missing-bg)] border-[var(--qq-missing-border)] text-[var(--qq-text)]'
      }`}
    >
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isSelf ? 'bg-white/15' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>
        <FileWarning className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium truncate" title={readable}>
          {readable}
        </div>
        <div className={`text-[11px] mt-0.5 flex items-center gap-2 ${isSelf ? 'text-white/75' : 'text-[var(--qq-text-muted)]'}`}>
          {sizeStr && <span>{sizeStr}</span>}
          <span>本地未找到该文件</span>
        </div>
      </div>
    </div>
  )
}

export function MissingVoicePlaceholder({
  duration,
  text,
  isSelf,
}: {
  duration?: number
  text?: string
  isSelf?: boolean
}) {
  return (
    <div className="space-y-1">
      <div
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dashed text-[13px] ${
          isSelf
            ? 'bg-white/12 border-white/35 text-white/85'
            : 'bg-[var(--qq-missing-bg)] border-[var(--qq-missing-border)] text-[var(--qq-text-secondary)]'
        }`}
      >
        <MicOff className="w-4 h-4 opacity-80" />
        <span>{formatDuration(duration)}</span>
        <span className="text-[11px] opacity-75">语音缓存缺失</span>
      </div>
      {text && (
        <div className={`text-[12px] leading-relaxed ${isSelf ? 'text-white/90' : 'text-[var(--qq-text-secondary)]'}`}>
          转文字：{text}
        </div>
      )}
    </div>
  )
}

export function MissingVideoPlaceholder({
  duration,
  width,
  height,
  size,
  isSelf,
}: {
  duration?: number
  width?: number
  height?: number
  size?: number
  isSelf?: boolean
}) {
  const dims = width && height ? `${width} × ${height}` : null
  const sizeStr = formatBytes(size)
  return (
    <div
      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-dashed max-w-[260px] ${
        isSelf
          ? 'bg-white/12 border-white/35 text-white/90'
          : 'bg-[var(--qq-missing-bg)] border-[var(--qq-missing-border)] text-[var(--qq-text-secondary)]'
      }`}
    >
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isSelf ? 'bg-white/15' : 'bg-black/5 dark:bg-white/5'}`}>
        <VideoOff className="w-5 h-5 opacity-80" />
      </div>
      <div className="min-w-0">
        <div className="text-[13px] font-medium">视频未在本地缓存</div>
        <div className={`text-[11px] mt-0.5 flex flex-wrap gap-x-2 ${isSelf ? 'text-white/75' : 'text-[var(--qq-text-muted)]'}`}>
          {duration ? <span>时长 {formatDuration(duration)}</span> : null}
          {dims && <span>{dims}</span>}
          {sizeStr && <span>{sizeStr}</span>}
        </div>
      </div>
    </div>
  )
}
