export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let i = 0
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024
    i++
  }
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '0:00'
  const s = Math.round(seconds)
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${rem.toString().padStart(2, '0')}`
}

export function formatTimeShort(ts: number): string {
  const d = new Date(ts * 1000)
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function formatConvDate(ts: number | null): string {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return formatTimeShort(ts)
  }
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}/${d.getDate()}`
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export function formatDivider(ts: number): string {
  const d = new Date(ts * 1000)
  const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weeks[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Hide raw MD5 / hash filenames that aren't meaningful to humans. */
export function cleanFilename(name: string | null | undefined): string | null {
  if (!name) return null
  const base = name.replace(/\\/g, '/').split('/').pop() || name
  // Skip classic QQ image cache names like "01234567890-123456-0123456789ABCDEF0123456789ABCDEF.jpg"
  if (/^\d{6,}-\d+-[0-9A-Fa-f]{32}\.[a-zA-Z0-9]+$/.test(base)) return null
  if (/^[0-9A-Fa-f]{32}(\.[a-zA-Z0-9]+)?$/.test(base)) return null
  return base
}

export const MSG_TYPE_OPTIONS = [
  { key: 'all', label: '全部' },
  { key: 'image', label: '图片/表情' },
  { key: 'text', label: '文本' },
  { key: 'quote', label: '引用' },
  { key: 'voice', label: '语音' },
  { key: 'video', label: '视频' },
  { key: 'file', label: '文件' },
  { key: 'forward', label: '合并转发' },
  { key: 'card', label: '卡片' },
  { key: 'notice', label: '系统提示' },
  { key: 'call', label: '通话' },
] as const

export function avatarColor(seed: string): string {
  const colors = ['#3b82f6', '#06b6d4', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#6366f1', '#14b8a6']
  let h = 0
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0
  }
  return colors[Math.abs(h) % colors.length]
}

export function avatarInitial(name: string): string {
  const trimmed = (name || '?').trim()
  return trimmed.slice(0, 1).toUpperCase()
}
