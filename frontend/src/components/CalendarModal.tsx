import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react'
import type { DailyStat } from '../types'

interface CalendarModalProps {
  open: boolean
  stats: DailyStat[]
  onClose: () => void
  onSelectDate: (stat: DailyStat) => void
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export function CalendarModal({ open, stats, onClose, onSelectDate }: CalendarModalProps) {
  const byDate = useMemo(() => {
    const m = new Map<string, DailyStat>()
    for (const s of stats) m.set(s.date_str, s)
    return m
  }, [stats])

  const { years, monthsByYear, firstStat, lastStat } = useMemo(() => {
    const ySet = new Set<number>()
    const mByY = new Map<number, Set<number>>()
    for (const s of stats) {
      const [yy, mm] = s.date_str.split('-').map(Number)
      ySet.add(yy)
      if (!mByY.has(yy)) mByY.set(yy, new Set())
      mByY.get(yy)!.add(mm - 1)
    }
    const sortedYears = Array.from(ySet).sort((a, b) => a - b)
    return {
      years: sortedYears,
      monthsByYear: mByY,
      firstStat: stats[0] || null,
      lastStat: stats[stats.length - 1] || null,
    }
  }, [stats])

  const [cursor, setCursor] = useState<{ y: number; m: number }>(() => ({
    y: new Date().getFullYear(),
    m: new Date().getMonth(),
  }))

  // Sync to latest active month when stats change or modal opens
  useEffect(() => {
    if (!open || !lastStat) return
    const [yy, mm] = lastStat.date_str.split('-').map(Number)
    setCursor({ y: yy, m: mm - 1 })
  }, [open, lastStat?.date_str])

  if (!open) return null

  const { y, m } = cursor
  const firstDay = new Date(y, m, 1).getDay()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  // Always pad to 42 cells (6 fixed rows) so modal height & button positions NEVER shift!
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length < 42) cells.push(null)

  const prevMonth = () => setCursor(m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 })
  const nextMonth = () => setCursor(m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 })
  const prevYear = () => setCursor({ y: y - 1, m })
  const nextYear = () => setCursor({ y: y + 1, m })

  const activeMonths = monthsByYear.get(y)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[400px] rounded-2xl bg-[var(--qq-surface)] border border-[var(--qq-border)] shadow-2xl p-5 select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed-position navigation header */}
        <div className="flex items-center justify-between gap-1 mb-3">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={prevYear}
              title="上一年"
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={prevMonth}
              title="上一月"
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Direct Year + Month dropdowns */}
          <div className="flex items-center gap-1.5">
            <select
              value={y}
              onChange={(e) => setCursor({ y: Number(e.target.value), m })}
              className="px-2 py-1 rounded-lg text-[13px] font-semibold bg-[var(--qq-bg)] border border-[var(--qq-border)] focus:outline-none focus:border-[var(--qq-accent)] cursor-pointer"
            >
              {(years.includes(y) ? years : [...years, y].sort((a, b) => a - b)).map((yr) => (
                <option key={yr} value={yr}>
                  {yr} 年
                </option>
              ))}
            </select>
            <select
              value={m}
              onChange={(e) => setCursor({ y, m: Number(e.target.value) })}
              className="px-2 py-1 rounded-lg text-[13px] font-semibold bg-[var(--qq-bg)] border border-[var(--qq-border)] focus:outline-none focus:border-[var(--qq-accent)] cursor-pointer"
            >
              {Array.from({ length: 12 }, (_, idx) => (
                <option key={idx} value={idx}>
                  {idx + 1} 月{activeMonths?.has(idx) ? ' ●' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={nextMonth}
              title="下一月"
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={nextYear}
              title="下一年"
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)]"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--qq-surface-hover)] text-[var(--qq-text-secondary)] ml-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quick year pills */}
        {years.length > 1 && (
          <div className="flex items-center gap-1 mb-3 overflow-x-auto pb-0.5">
            {years.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  const months = monthsByYear.get(yr)
                  const targetM = months && !months.has(m) ? Math.min(...Array.from(months)) : m
                  setCursor({ y: yr, m: targetM })
                }}
                className={`px-2.5 py-0.5 rounded-full text-[11.5px] transition shrink-0 ${
                  yr === y
                    ? 'bg-[var(--qq-accent)] text-white font-medium'
                    : 'bg-[var(--qq-bg)] text-[var(--qq-text-secondary)] hover:bg-[var(--qq-surface-hover)]'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--qq-text-muted)] mb-1.5">
          {WEEKDAYS.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        {/* Fixed 6-row grid (42 cells) so height is always identical */}
        <div className="grid grid-cols-7 grid-rows-6 gap-1">
          {cells.map((day, idx) => {
            if (day === null) return <div key={idx} className="h-11" />
            const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            const st = byDate.get(key)
            if (!st) {
              return (
                <div
                  key={idx}
                  className="h-11 rounded-lg flex flex-col items-center justify-center text-[12px] text-[var(--qq-text-muted)] opacity-40"
                >
                  {day}
                </div>
              )
            }
            const intensity =
              st.msg_count >= 200
                ? 'bg-[var(--qq-accent)] text-white'
                : st.msg_count >= 50
                  ? 'bg-[var(--qq-accent)]/25 text-[var(--qq-accent)] font-semibold'
                  : 'bg-[var(--qq-accent)]/12 text-[var(--qq-accent)]'
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  onSelectDate(st)
                  onClose()
                }}
                title={`${key}：${st.msg_count} 条消息`}
                className={`h-11 rounded-lg flex flex-col items-center justify-center transition hover:scale-105 cursor-pointer ${intensity}`}
              >
                <span className="text-[12px] leading-none font-medium">{day}</span>
                <span className="text-[9px] leading-none mt-1 opacity-85 tabular-nums">{st.msg_count}</span>
              </button>
            )
          })}
        </div>

        <div className="mt-4 pt-3 border-t border-[var(--qq-border)] flex items-center justify-between text-[11px] text-[var(--qq-text-muted)]">
          <span>共 {stats.length} 天有记录</span>
          <div className="flex items-center gap-2">
            {firstStat && (
              <button
                type="button"
                onClick={() => {
                  onSelectDate(firstStat)
                  onClose()
                }}
                className="text-[var(--qq-accent)] hover:underline"
              >
                最早 ({firstStat.date_str})
              </button>
            )}
            {lastStat && (
              <button
                type="button"
                onClick={() => {
                  onSelectDate(lastStat)
                  onClose()
                }}
                className="text-[var(--qq-accent)] hover:underline"
              >
                最新 ({lastStat.date_str})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
