import { Database, Laptop, MessageCircle, Moon, Search, Sun, Users } from 'lucide-react'
import type { Conversation } from '../types'
import { formatConvDate } from '../utils'
import { Avatar } from './Avatar'

interface SidebarProps {
  conversations: Conversation[]
  activeId: string | null
  convTypeFilter: string
  searchQuery: string
  dark: boolean
  hiddenOnMobile?: boolean
  onSelect: (conv: Conversation) => void
  onTypeChange: (t: string) => void
  onSearchChange: (q: string) => void
  onToggleTheme: () => void
  onOpenImport: () => void
}

const TABS = [
  { key: 'all', label: '全部' },
  { key: 'c2c', label: '私聊' },
  { key: 'group', label: '群聊' },
  { key: 'dataline', label: '设备' },
]

export function Sidebar({
  conversations,
  activeId,
  convTypeFilter,
  searchQuery,
  dark,
  hiddenOnMobile = false,
  onSelect,
  onTypeChange,
  onSearchChange,
  onToggleTheme,
  onOpenImport,
}: SidebarProps) {
  return (
    <aside
      className={`${
        hiddenOnMobile ? 'hidden md:flex' : 'flex'
      } w-full md:w-[300px] shrink-0 h-full flex-col bg-[var(--qq-sidebar)] border-r border-[var(--qq-border)]`}
    >
      {/* Top brand + search */}
      <div className="p-3.5 space-y-3 border-b border-[var(--qq-border)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[var(--qq-accent)] text-white flex items-center justify-center shadow-xs">
              <MessageCircle className="w-4 h-4" />
            </div>
            <span className="text-[14px] font-semibold tracking-tight">QQ 聊天记录</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenImport}
              title="数据源与导入"
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <Database className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              title={dark ? '切换浅色模式' : '切换深色模式'}
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--qq-text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索联系人 / 群名 / QQ号"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg text-[13px] bg-[var(--qq-bg)] border border-transparent focus:border-[var(--qq-accent)] focus:outline-none transition"
          />
        </div>

        {/* Category tabs */}
        <div className="flex gap-1 bg-[var(--qq-bg)] p-0.5 rounded-lg">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onTypeChange(t.key)}
              className={`flex-1 py-1 rounded-md text-[12px] font-medium transition ${
                convTypeFilter === t.key
                  ? 'bg-[var(--qq-surface)] text-[var(--qq-accent)] shadow-xs'
                  : 'text-[var(--qq-text-secondary)] hover:text-[var(--qq-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto py-1.5 px-1.5 space-y-0.5">
        {conversations.length === 0 ? (
          <div className="py-12 text-center text-[12px] text-[var(--qq-text-muted)]">
            没有匹配的会话
          </div>
        ) : (
          conversations.map((conv) => {
            const active = conv.id === activeId
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv)}
                className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-left transition ${
                  active
                    ? 'bg-[var(--qq-surface-active)]'
                    : 'hover:bg-[var(--qq-surface-hover)]'
                }`}
              >
                <div className="relative shrink-0">
                  <Avatar
                    name={conv.title}
                    uid={conv.peer_uid}
                    qq={conv.peer_qq}
                    isGroup={conv.conv_type === 'group'}
                    size={42}
                  />
                  {conv.conv_type === 'group' && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--qq-surface)] border border-[var(--qq-border)] flex items-center justify-center text-[var(--qq-text-muted)]">
                      <Users className="w-2.5 h-2.5" />
                    </span>
                  )}
                  {conv.conv_type === 'dataline' && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--qq-surface)] border border-[var(--qq-border)] flex items-center justify-center text-[var(--qq-text-muted)]">
                      <Laptop className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[13.5px] font-medium truncate ${active ? 'text-[var(--qq-accent)]' : ''}`}>
                      {conv.title}
                    </span>
                    <span className="text-[11px] text-[var(--qq-text-muted)] shrink-0 tabular-nums">
                      {formatConvDate(conv.last_ts)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[12px] text-[var(--qq-text-muted)] truncate">
                      {conv.last_preview || '暂无预览'}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/5 dark:bg-white/8 text-[var(--qq-text-muted)] shrink-0 tabular-nums">
                      {conv.message_count.toLocaleString()}
                    </span>
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </aside>
  )
}
