import { Fragment, useEffect, useLayoutEffect, useRef, useState, type Key, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'
import { pageList } from '@/lib/pageList'

/** Items per page, by breakpoint: sm >= 640px, md >= 768px, lg >= 1024px. */
export type PageSize = number | { base: number; sm?: number; md?: number; lg?: number }

interface Props<T> {
  items: T[]
  getKey: (item: T) => Key
  renderItem: (item: T, index: number) => ReactNode
  pageSize: PageSize
  /** Layout of the items inside one page, e.g. "grid grid-cols-2 gap-4". */
  slideClassName: string
  /** Change this (a filter, a search) to jump back to page 1. */
  resetKey?: unknown
  /** Query-string key that keeps the page across reloads and the back button; false to keep it in memory only. */
  urlParam?: string | false
  label?: string
}

const QUERIES = { sm: '(min-width: 640px)', md: '(min-width: 768px)', lg: '(min-width: 1024px)' } as const

function resolvePageSize(size: PageSize): number {
  if (typeof size === 'number') return size
  const mq = (q: string) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches
  if (size.lg && mq(QUERIES.lg)) return size.lg
  if (size.md && mq(QUERIES.md)) return size.md
  if (size.sm && mq(QUERIES.sm)) return size.sm
  // Fall back through the smaller sizes the caller gave.
  if (mq(QUERIES.lg)) return size.md ?? size.sm ?? size.base
  if (mq(QUERIES.md)) return size.sm ?? size.base
  return size.base
}

function useResponsivePageSize(size: PageSize): number {
  const [value, setValue] = useState(() => resolvePageSize(size))
  const key = JSON.stringify(size)
  useEffect(() => {
    const update = () => setValue(resolvePageSize(size))
    update()
    if (typeof window === 'undefined' || !window.matchMedia) return
    const lists = Object.values(QUERIES).map(q => window.matchMedia(q))
    lists.forEach(l => l.addEventListener?.('change', update))
    return () => lists.forEach(l => l.removeEventListener?.('change', update))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return value
}

/**
 * Shows a long list one page at a time. Each page is a slide: swipe between
 * pages on a phone, or use the arrows and page numbers on a computer.
 */
export default function PagedSlider<T>({
  items, getKey, renderItem, pageSize, slideClassName, resetKey, urlParam = 'page', label,
}: Props<T>) {
  const { t } = useLanguage()
  const [params, setParams] = useSearchParams()
  const size = useResponsivePageSize(pageSize)
  const pageCount = Math.max(1, Math.ceil(items.length / size))

  const [page, setPage] = useState(() => {
    const fromUrl = urlParam ? parseInt(params.get(urlParam) || '1', 10) - 1 : 0
    return Number.isFinite(fromUrl) && fromUrl > 0 ? fromUrl : 0
  })
  const current = Math.min(page, pageCount - 1)

  const rootRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const fromSwipe = useRef(false)
  const settle = useRef<number | undefined>(undefined)
  const firstScroll = useRef(true)

  // A new filter or search starts again at page 1 (not on first render, so a
  // page from the URL survives the initial load).
  const lastReset = useRef(resetKey)
  useEffect(() => {
    if (Object.is(lastReset.current, resetKey)) return
    lastReset.current = resetKey
    setPage(0)
  }, [resetKey])

  // When the screen size changes, stay on the page holding the first item seen.
  const lastSize = useRef(size)
  useEffect(() => {
    if (lastSize.current === size) return
    setPage(p => Math.floor((p * lastSize.current) / size))
    lastSize.current = size
  }, [size])

  // Keep the page in the URL, replacing the history entry so Back leaves the page.
  useEffect(() => {
    if (!urlParam) return
    const want = current > 0 ? String(current + 1) : null
    if (params.get(urlParam) === want) return
    setParams(prev => {
      const next = new URLSearchParams(prev)
      if (want) next.set(urlParam, want)
      else next.delete(urlParam)
      return next
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, urlParam])

  // Move the track to the current page unless the user just swiped there.
  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return
    if (fromSwipe.current) { fromSwipe.current = false; return }
    const left = current * track.clientWidth
    if (Math.abs(track.scrollLeft - left) < 2) return
    const instant = firstScroll.current
    firstScroll.current = false
    if (track.scrollTo) track.scrollTo({ left, behavior: instant ? 'auto' : 'smooth' })
    else track.scrollLeft = left
  }, [current, pageCount, size])

  useEffect(() => () => window.clearTimeout(settle.current), [])

  function onScroll() {
    const track = trackRef.current
    if (!track || !track.clientWidth) return
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const idx = Math.round(track.scrollLeft / track.clientWidth)
      if (idx !== current && idx >= 0 && idx < pageCount) {
        fromSwipe.current = true
        setPage(idx)
      }
    }, 90)
  }

  function goTo(p: number) {
    const target = Math.max(0, Math.min(pageCount - 1, p))
    if (target === current) return
    setPage(target)
    // Pressing a button below a page: bring the top of the new page into view.
    const root = rootRef.current
    if (root && root.getBoundingClientRect().top < 0) root.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  const pages = Array.from({ length: pageCount }, (_, i) => items.slice(i * size, (i + 1) * size))

  if (pageCount <= 1) {
    return (
      <div className={slideClassName}>
        {items.map((item, i) => <Fragment key={getKey(item)}>{renderItem(item, i)}</Fragment>)}
      </div>
    )
  }

  const from = current * size + 1
  const to = Math.min(items.length, (current + 1) * size)

  return (
    <div
      ref={rootRef}
      className="relative scroll-mt-24"
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
    >
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={onScroll}
          tabIndex={0}
          onKeyDown={e => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1) }
            if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(current - 1) }
          }}
          className="paged-slider-track flex items-start overflow-x-auto snap-x snap-mandatory overscroll-x-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-2xl"
        >
          {pages.map((pageItems, i) => (
            <div
              key={i}
              role="group"
              aria-roledescription="slide"
              aria-label={t('slider.pageOf', { n: i + 1, total: pageCount })}
              className="w-full shrink-0 snap-start snap-always px-px py-1"
            >
              <div className={slideClassName}>
                {pageItems.map((item, j) => (
                  <Fragment key={getKey(item)}>{renderItem(item, i * size + j)}</Fragment>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Edge arrows for mouse users; phones swipe. */}
        <EdgeArrow side="left" disabled={current === 0} onClick={() => goTo(current - 1)} label={t('slider.prev')} />
        <EdgeArrow side="right" disabled={current === pageCount - 1} onClick={() => goTo(current + 1)} label={t('slider.next')} />
      </div>

      <nav className="mt-8 flex flex-col items-center gap-3" aria-label={t('slider.pagination')}>
        <div className="flex items-center gap-1">
          <PageButton onClick={() => goTo(current - 1)} disabled={current === 0} label={t('slider.prev')}>
            <ChevronLeft size={16} />
          </PageButton>
          {pageList(pageCount, current).map((p, i) => p === 'gap'
            ? <span key={`gap-${i}`} className="w-6 text-center text-muted-foreground select-none" aria-hidden>…</span>
            : (
              <PageButton
                key={p}
                onClick={() => goTo(p)}
                active={p === current}
                label={t('slider.goToPage', { n: p + 1 })}
              >
                {p + 1}
              </PageButton>
            ))}
          <PageButton onClick={() => goTo(current + 1)} disabled={current === pageCount - 1} label={t('slider.next')}>
            <ChevronRight size={16} />
          </PageButton>
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {t('slider.showing', { from, to, total: items.length })}
          <span className="md:hidden"> · {t('slider.swipeHint')}</span>
        </p>
      </nav>
    </div>
  )
}

function PageButton({ children, onClick, disabled, active, label }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; active?: boolean; label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={`min-w-9 h-9 px-2 rounded-full text-sm font-semibold tabular-nums inline-flex items-center justify-center transition-colors disabled:opacity-35 disabled:pointer-events-none ${
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
      }`}
    >
      {children}
    </button>
  )
}

function EdgeArrow({ side, disabled, onClick, label }: {
  side: 'left' | 'right'; disabled: boolean; onClick: () => void; label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      tabIndex={-1}
      className={`hidden md:flex absolute top-1/2 -translate-y-1/2 ${side === 'left' ? 'left-0 -translate-x-1/2' : 'right-0 translate-x-1/2'}
        z-20 w-11 h-11 rounded-full items-center justify-center bg-card border border-border shadow-lg
        text-foreground hover:bg-secondary transition-opacity disabled:opacity-0 disabled:pointer-events-none`}
    >
      {side === 'left' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
    </button>
  )
}
