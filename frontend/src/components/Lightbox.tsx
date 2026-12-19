import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react'
import { api } from '../api'
import { cleanFilename } from '../utils'

export type LightboxScope = 'photo_video' | 'sticker' | 'all'

export interface LightboxImageItem {
  id?: number
  mediaType?: 'image' | 'video'
  md5?: string | null
  seqIdx: number
  filename?: string | null
  coverFilename?: string | null
  width?: number
  height?: number
  duration?: number
  isSticker?: boolean
  dateStr?: string
}

interface LightboxProps {
  convId: string | null
  image: LightboxImageItem | null
  onClose: () => void
  onJump: (seqIdx: number) => void
}

const SCOPE_OPTIONS: { key: LightboxScope; label: string }[] = [
  { key: 'photo_video', label: '图片/视频' },
  { key: 'sticker', label: '表情包' },
  { key: 'all', label: '全部' },
]

function mapApiItem(it: {
  id: number
  msg_seq_idx: number
  date_str: string
  media_type: 'image' | 'video'
  md5: string | null
  filename: string | null
  width: number
  height: number
  duration: number
  is_sticker: number
}): LightboxImageItem {
  return {
    id: it.id,
    mediaType: it.media_type,
    md5: it.md5,
    seqIdx: it.msg_seq_idx,
    filename: it.filename,
    width: it.width,
    height: it.height,
    duration: it.duration,
    isSticker: Boolean(it.is_sticker),
    dateStr: it.date_str,
  }
}

export function Lightbox({ convId, image, onClose, onJump }: LightboxProps) {
  const [items, setItems] = useState<LightboxImageItem[]>([])
  const [curIdx, setCurIdx] = useState(0)
  const [scope, setScope] = useState<LightboxScope>('photo_video')
  const [hasPrev, setHasPrev] = useState(false)
  const [hasNext, setHasNext] = useState(false)
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [rotate, setRotate] = useState(0)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [panning, setPanning] = useState(false)
  const [animating, setAnimating] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const activeImgRef = useRef<HTMLImageElement | null>(null)
  const slideTimerRef = useRef<number | null>(null)
  const pagingRef = useRef(false)
  const touchStartRef = useRef<{ x: number; y: number; time: number; locked: 'h' | 'v' | null } | null>(null)
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const pinchStartRef = useRef<{ dist: number; scale: number; panX: number; panY: number; fx: number; fy: number } | null>(null)

  const current = items[curIdx] || image
  const prevItem = curIdx > 0 ? items[curIdx - 1] : null
  const nextItem = curIdx < items.length - 1 ? items[curIdx + 1] : null
  const isVideo = (current?.mediaType || 'image') === 'video'

  // Initialize queue and fetch nearby media matching the clicked item's category (auto)
  useEffect(() => {
    if (!image) {
      setItems([])
      setCurIdx(0)
      setHasPrev(false)
      setHasNext(false)
      return
    }

    setItems([image])
    setCurIdx(0)
    setScope(image.isSticker ? 'sticker' : 'photo_video')
    setHasPrev(false)
    setHasNext(false)
    setScale(1)
    setPan({ x: 0, y: 0 })
    setRotate(0)
    setDragX(0)

    if (!convId) return

    let cancelled = false
    api
      .getMediaAround(convId, {
        seqIdx: image.seqIdx,
        md5: image.md5 || undefined,
        filename: image.filename || undefined,
        direction: 'around',
        scope: 'auto',
        limit: 30,
      })
      .then((res) => {
        if (cancelled) return
        setScope(res.effective_scope)
        if (!res.items.length) return
        const mapped = res.items.map(mapApiItem)
        setItems(mapped)
        setCurIdx(res.current_index >= 0 && res.current_index < mapped.length ? res.current_index : 0)
        setHasPrev(res.has_prev)
        setHasNext(res.has_next)
      })
      .catch(() => {
        // Fallback to single item
      })

    return () => {
      cancelled = true
    }
  }, [convId, image])

  // Manually switch scope (photo_video / sticker / all) anchored around current item's position
  const handleChangeScope = useCallback(
    (nextScope: LightboxScope) => {
      if (!convId || !current || nextScope === scope) return
      setScope(nextScope)
      pagingRef.current = true
      api
        .getMediaAround(convId, {
          seqIdx: current.seqIdx,
          md5: current.md5 || undefined,
          filename: current.filename || undefined,
          direction: 'around',
          scope: nextScope,
          limit: 30,
        })
        .then((res) => {
          if (!res.items.length) return
          const mapped = res.items.map(mapApiItem)
          setItems(mapped)
          setCurIdx(res.current_index >= 0 && res.current_index < mapped.length ? res.current_index : 0)
          setHasPrev(res.has_prev)
          setHasNext(res.has_next)
        })
        .catch(() => {})
        .finally(() => {
          pagingRef.current = false
        })
    },
    [convId, current, scope]
  )

  // Reset zoom/pan/rotate whenever active item changes
  useEffect(() => {
    setScale(1)
    setPan({ x: 0, y: 0 })
    setRotate(0)
  }, [current?.md5, current?.filename, current?.seqIdx])

  const clampPan = useCallback((x: number, y: number, s: number) => {
    if (s <= 1) return { x: 0, y: 0 }
    const stage = stageRef.current
    const img = activeImgRef.current
    const sw = stage?.clientWidth || window.innerWidth
    const sh = stage?.clientHeight || window.innerHeight
    const baseW = img?.offsetWidth || sw * 0.85
    const baseH = img?.offsetHeight || sh * 0.85
    const rotated = rotate % 180 !== 0
    const effW = (rotated ? baseH : baseW) * s
    const effH = (rotated ? baseW : baseH) * s
    const maxX = Math.max(0, (effW - sw) / 2 + 24)
    const maxY = Math.max(0, (effH - sh) / 2 + 24)
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    }
  }, [rotate])

  const zoomAt = useCallback(
    (nextScaleRaw: number, clientX?: number, clientY?: number) => {
      const nextScale = Math.max(1, Math.min(5, nextScaleRaw))
      if (nextScale <= 1.01) {
        setScale(1)
        setPan({ x: 0, y: 0 })
        return
      }
      const stage = stageRef.current
      if (stage && clientX !== undefined && clientY !== undefined) {
        const rect = stage.getBoundingClientRect()
        const fx = clientX - (rect.left + rect.width / 2)
        const fy = clientY - (rect.top + rect.height / 2)
        const ratio = nextScale / scale
        const nx = fx - ratio * (fx - pan.x)
        const ny = fy - ratio * (fy - pan.y)
        setScale(nextScale)
        setPan(clampPan(nx, ny, nextScale))
      } else {
        setScale(nextScale)
        setPan((p) => clampPan(p.x * (nextScale / scale), p.y * (nextScale / scale), nextScale))
      }
    },
    [scale, pan, clampPan]
  )

  // Preload neighbor images for instant switching
  useEffect(() => {
    if (!items.length) return
    for (const offset of [-1, 1]) {
      const nb = items[curIdx + offset]
      if (nb && (nb.mediaType || 'image') === 'image' && nb.md5) {
        const preload = new Image()
        preload.src = api.imageUrl(nb.md5)
      }
    }
  }, [items, curIdx])

  // Silently fetch more items when approaching either edge
  useEffect(() => {
    if (!convId || !items.length || pagingRef.current) return

    if (curIdx <= 5 && hasPrev && items[0]?.id != null) {
      const anchorId = items[0].id
      pagingRef.current = true
      api
        .getMediaAround(convId, { anchorId, direction: 'prev', scope, limit: 30 })
        .then((res) => {
          if (res.items.length) {
            const older = res.items.map(mapApiItem)
            setItems((prev) => [...older, ...prev])
            setCurIdx((idx) => idx + older.length)
          }
          setHasPrev(res.has_prev)
        })
        .catch(() => {})
        .finally(() => {
          pagingRef.current = false
        })
    } else if (curIdx >= items.length - 6 && hasNext && items[items.length - 1]?.id != null) {
      const anchorId = items[items.length - 1].id
      pagingRef.current = true
      api
        .getMediaAround(convId, { anchorId, direction: 'next', scope, limit: 30 })
        .then((res) => {
          if (res.items.length) {
            const newer = res.items.map(mapApiItem)
            setItems((prev) => [...prev, ...newer])
          }
          setHasNext(res.has_next)
        })
        .catch(() => {})
        .finally(() => {
          pagingRef.current = false
        })
    }
  }, [convId, curIdx, items, hasPrev, hasNext, scope])

  const canPrev = curIdx > 0
  const canNext = curIdx < items.length - 1

  const SLIDE_GAP = 24
  const SLIDE_MS = 230

  const commitSlide = useCallback(
    (dir: -1 | 1) => {
      if (animating) return
      if (dir === -1 && !canPrev) return
      if (dir === 1 && !canNext) return
      const width = stageRef.current?.clientWidth || window.innerWidth
      setAnimating(true)
      setDragX(dir === 1 ? -(width + SLIDE_GAP) : width + SLIDE_GAP)
      if (slideTimerRef.current) window.clearTimeout(slideTimerRef.current)
      slideTimerRef.current = window.setTimeout(() => {
        slideTimerRef.current = null
        setAnimating(false)
        setDragX(0)
        setCurIdx((i) => Math.max(0, Math.min(items.length - 1, i + dir)))
      }, SLIDE_MS)
    },
    [animating, canPrev, canNext, items.length]
  )

  useEffect(() => {
    return () => {
      if (slideTimerRef.current) window.clearTimeout(slideTimerRef.current)
    }
  }, [])

  const goPrev = useCallback(() => commitSlide(-1), [commitSlide])
  const goNext = useCallback(() => commitSlide(1), [commitSlide])

  // Keyboard shortcuts
  useEffect(() => {
    if (!image) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') goPrev()
      else if (e.key === 'ArrowRight') goNext()
      else if (!isVideo && (e.key === '+' || e.key === '=')) zoomAt(scale + 0.4)
      else if (!isVideo && e.key === '-') zoomAt(scale - 0.4)
      else if (!isVideo && e.key === '0') {
        setScale(1)
        setPan({ x: 0, y: 0 })
        setRotate(0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [image, isVideo, scale, zoomAt, onClose, goPrev, goNext])

  if (!image || !current) return null

  const readable = cleanFilename(current.filename)

  // Touch gestures: 2-finger pinch-to-zoom, 1-finger pan when zoomed, 1-finger carousel swipe at 1x
  const handleTouchStart = (e: React.TouchEvent) => {
    if (animating) return
    if (e.touches.length === 2 && !isVideo) {
      touchStartRef.current = null
      panStartRef.current = null
      setDragging(false)
      setPanning(true)
      const [t1, t2] = [e.touches[0], e.touches[1]]
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
      const stage = stageRef.current
      const rect = stage?.getBoundingClientRect()
      const cx = (t1.clientX + t2.clientX) / 2
      const cy = (t1.clientY + t2.clientY) / 2
      const fx = rect ? cx - (rect.left + rect.width / 2) : 0
      const fy = rect ? cy - (rect.top + rect.height / 2) : 0
      pinchStartRef.current = { dist: Math.max(10, dist), scale, panX: pan.x, panY: pan.y, fx, fy }
      return
    }
    if (e.touches.length === 1) {
      pinchStartRef.current = null
      const t = e.touches[0]
      if (scale > 1 && !isVideo) {
        touchStartRef.current = null
        panStartRef.current = { x: t.clientX, y: t.clientY, panX: pan.x, panY: pan.y }
        setPanning(true)
      } else {
        panStartRef.current = null
        touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), locked: null }
        setDragging(true)
      }
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartRef.current && !isVideo) {
      const p0 = pinchStartRef.current
      const [t1, t2] = [e.touches[0], e.touches[1]]
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
      const nextScale = Math.max(1, Math.min(5, p0.scale * (dist / p0.dist)))
      const ratio = nextScale / p0.scale
      const stage = stageRef.current
      const rect = stage?.getBoundingClientRect()
      const curFx = rect ? (t1.clientX + t2.clientX) / 2 - (rect.left + rect.width / 2) : p0.fx
      const curFy = rect ? (t1.clientY + t2.clientY) / 2 - (rect.top + rect.height / 2) : p0.fy
      const nx = curFx - ratio * (p0.fx - p0.panX)
      const ny = curFy - ratio * (p0.fy - p0.panY)
      setScale(nextScale)
      setPan(clampPan(nx, ny, nextScale))
      return
    }
    if (e.touches.length === 1 && panStartRef.current && scale > 1) {
      const p0 = panStartRef.current
      const t = e.touches[0]
      setPan(clampPan(p0.panX + (t.clientX - p0.x), p0.panY + (t.clientY - p0.y), scale))
      return
    }
    const start = touchStartRef.current
    if (!start || e.touches.length !== 1) return
    const t = e.touches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (!start.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      start.locked = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v'
    }
    if (start.locked === 'h') {
      const atEdge = (dx > 0 && !canPrev) || (dx < 0 && !canNext)
      setDragX(atEdge ? dx * 0.28 : dx)
    }
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pinchStartRef.current && e.touches.length < 2) {
      pinchStartRef.current = null
      setPanning(false)
      if (scale <= 1.02) {
        setScale(1)
        setPan({ x: 0, y: 0 })
      }
      return
    }
    if (panStartRef.current) {
      panStartRef.current = null
      setPanning(false)
      return
    }
    const start = touchStartRef.current
    touchStartRef.current = null
    setDragging(false)
    if (!start || start.locked !== 'h') {
      setDragX(0)
      return
    }
    const width = stageRef.current?.clientWidth || window.innerWidth
    const elapsed = Math.max(1, Date.now() - start.time)
    const velocity = Math.abs(dragX) / elapsed
    const threshold = velocity > 0.35 ? 32 : Math.min(90, width * 0.2)
    if (dragX < -threshold && canNext) {
      commitSlide(1)
    } else if (dragX > threshold && canPrev) {
      commitSlide(-1)
    } else {
      setAnimating(true)
      setDragX(0)
      if (slideTimerRef.current) window.clearTimeout(slideTimerRef.current)
      slideTimerRef.current = window.setTimeout(() => {
        slideTimerRef.current = null
        setAnimating(false)
      }, SLIDE_MS)
    }
  }

  // Desktop mouse pan & wheel zoom at cursor
  const handleMouseDown = (e: React.MouseEvent) => {
    if (isVideo || scale <= 1 || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
    setPanning(true)
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!panStartRef.current || scale <= 1) return
    const p0 = panStartRef.current
    setPan(clampPan(p0.panX + (e.clientX - p0.x), p0.panY + (e.clientY - p0.y), scale))
  }

  const handleMouseUp = () => {
    if (!panStartRef.current) return
    panStartRef.current = null
    setPanning(false)
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (isVideo) return
    e.stopPropagation()
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18
    zoomAt(scale * factor, e.clientX, e.clientY)
  }

  const renderSlideMedia = (item: LightboxImageItem, isActive: boolean) => {
    const itemIsVideo = (item.mediaType || 'image') === 'video'
    if (itemIsVideo) {
      return (
        <video
          key={`vid-${item.filename || item.id}-${item.seqIdx}`}
          src={api.videoUrl(item.filename, item.coverFilename, false)}
          poster={api.videoUrl(item.filename, item.coverFilename, true)}
          controls={isActive}
          playsInline
          preload={isActive ? 'metadata' : 'none'}
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-full rounded-lg bg-black shadow-2xl"
        />
      )
    }
    return (
      <img
        key={`img-${item.md5}-${item.seqIdx}`}
        ref={isActive ? activeImgRef : undefined}
        src={item.md5 ? api.imageUrl(item.md5) : ''}
        alt=""
        draggable={false}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={isActive ? handleMouseDown : undefined}
        onDoubleClick={
          isActive
            ? (e) => {
                e.stopPropagation()
                if (scale > 1.05) {
                  zoomAt(1)
                } else {
                  zoomAt(2.4, e.clientX, e.clientY)
                }
              }
            : undefined
        }
        style={
          isActive
            ? {
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale}) rotate(${rotate}deg)`,
              }
            : undefined
        }
        className={`max-w-full max-h-full object-contain select-none ${
          isActive && scale > 1 ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''
        } ${panning ? '' : 'transition-transform duration-200 ease-out'}`}
      />
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-xs text-white select-none"
      onClick={onClose}
    >
      {/* Top toolbar */}
      <div
        className="flex items-center justify-between px-3 md:px-5 py-2.5 md:py-3 gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-[12.5px] md:text-[13px] text-white/80 flex items-center gap-2 min-w-0">
          {isVideo && (
            <span className="px-1.5 py-0.5 rounded bg-white/15 text-[11px] text-white/90 shrink-0">视频</span>
          )}
          {readable && <span className="truncate max-w-[120px] md:max-w-[280px]">{readable}</span>}
          {current.width && current.height ? (
            <span className="hidden sm:inline text-white/55 tabular-nums">
              {current.width} × {current.height}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 md:gap-1.5 shrink-0">
          {!isVideo && (
            <>
              <button
                type="button"
                onClick={() => zoomAt(scale - 0.4)}
                className="hidden sm:inline-flex p-2 rounded-lg hover:bg-white/10"
                title="缩小 (-)"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="hidden sm:inline text-[12px] w-11 text-center tabular-nums">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => zoomAt(scale + 0.4)}
                className="hidden sm:inline-flex p-2 rounded-lg hover:bg-white/10"
                title="放大 (+)"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotate((r) => (r + 90) % 360)}
                className="p-2 rounded-lg hover:bg-white/10"
                title="旋转"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              onJump(current.seqIdx)
              onClose()
            }}
            className="inline-flex items-center gap-1 px-2.5 md:px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-[12px] ml-0.5"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>定位到聊天</span>
          </button>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Media stage with 3-slot smooth carousel track */}
      <div
        ref={stageRef}
        className="relative flex-1 overflow-hidden touch-none"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        {canPrev && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              goPrev()
            }}
            aria-label="上一个"
            title="上一个 (←)"
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 items-center justify-center text-white/90 transition cursor-pointer backdrop-blur-xs"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div
          className="relative w-full h-full will-change-transform"
          style={{
            transform: `translate3d(${dragX}px, 0, 0)`,
            transition: animating && !dragging ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none',
          }}
        >
          {/* Previous slide */}
          {prevItem && (
            <div
              className="absolute inset-0 flex items-center justify-center px-3 py-4 md:p-6"
              style={{ transform: `translate3d(calc(-100% - ${SLIDE_GAP}px), 0, 0)` }}
            >
              {renderSlideMedia(prevItem, false)}
            </div>
          )}

          {/* Current slide */}
          <div className="absolute inset-0 flex items-center justify-center px-3 py-4 md:p-6">
            {renderSlideMedia(current, true)}
          </div>

          {/* Next slide */}
          {nextItem && (
            <div
              className="absolute inset-0 flex items-center justify-center px-3 py-4 md:p-6"
              style={{ transform: `translate3d(calc(100% + ${SLIDE_GAP}px), 0, 0)` }}
            >
              {renderSlideMedia(nextItem, false)}
            </div>
          )}
        </div>

        {canNext && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              goNext()
            }}
            aria-label="下一个"
            title="下一个 (→)"
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 items-center justify-center text-white/90 transition cursor-pointer backdrop-blur-xs"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom indicator & scope switcher */}
      <div
        className="pb-4 pt-1 px-3 flex flex-col items-center gap-2 text-[12px] text-white/80"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={goPrev}
            className="md:hidden p-1.5 rounded-full bg-white/10 disabled:opacity-30"
            aria-label="上一个"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="px-3 py-1 rounded-full bg-white/10 backdrop-blur-xs flex items-center gap-2 tabular-nums">
            {current.dateStr && <span className="text-white/65">{current.dateStr}</span>}
            <span>
              {hasPrev ? '… ' : ''}
              {curIdx + 1} / {items.length}
              {hasNext ? ' +' : ''}
            </span>
          </div>
          <button
            type="button"
            disabled={!canNext}
            onClick={goNext}
            className="md:hidden p-1.5 rounded-full bg-white/10 disabled:opacity-30"
            aria-label="下一个"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Scope switcher pills */}
        {convId && (
          <div className="inline-flex items-center p-0.5 rounded-full bg-white/10 border border-white/10 text-[11.5px]">
            {SCOPE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleChangeScope(opt.key)}
                className={`px-2.5 py-0.5 rounded-full transition cursor-pointer ${
                  scope === opt.key ? 'bg-white text-black font-medium' : 'text-white/75 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
