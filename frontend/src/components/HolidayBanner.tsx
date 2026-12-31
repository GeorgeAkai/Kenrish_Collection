import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import api from '@/lib/axios'
import { themeFor } from '@/lib/bannerThemes'
import { useLanguage } from '@/contexts/LanguageContext'
import type { HolidayBanner } from '@/lib/types'

export type BannerContent = Pick<HolidayBanner, 'theme' | 'title' | 'message' | 'link_url' | 'link_label' | 'image'>

/** Where the decorations sit on each side; `wide` ones only show on larger screens. */
const SPOTS: { top?: string; bottom?: string; x: string; size: number; tilt: number; wide?: boolean }[] = [
  { top: '14%', x: '3%', size: 2.1, tilt: -12 },
  { bottom: '12%', x: '9%', size: 1.5, tilt: 10 },
  { top: '20%', x: '16%', size: 1.1, tilt: 18, wide: true },
]

/**
 * A festive strip in the chosen theme: script headline, message, optional button.
 * `variant="card"` is the smaller version the admin sees in the template gallery.
 */
export function HolidayBannerView({ banner, variant = 'full', onDismiss, label = 'Holiday message', dismissLabel = 'Hide this message' }: {
  banner: BannerContent
  variant?: 'full' | 'card'
  onDismiss?: () => void
  label?: string
  dismissLabel?: string
}) {
  const theme = themeFor(banner.theme)
  const card = variant === 'card'
  const scale = card ? 0.7 : 1
  const hasImage = !!banner.image
  const titleColor = hasImage ? '#ffffff' : theme.title
  const textColor = hasImage ? 'rgba(255,255,255,0.92)' : theme.text
  const link = banner.link_url && banner.link_label ? banner.link_url : ''

  const button = link && (() => {
    const cls = `inline-flex items-center rounded-full font-semibold shadow-md transition-transform hover:scale-[1.03] active:scale-95 ${card ? 'px-3 py-1 text-[10px] mt-1.5' : 'px-5 py-1.5 text-xs sm:text-sm mt-2.5'}`
    const style: CSSProperties = { background: theme.accent, color: theme.buttonText }
    if (card) return <span className={cls} style={style}>{banner.link_label}</span>
    return link.startsWith('/')
      ? <Link to={link} className={cls} style={style}>{banner.link_label}</Link>
      : <a href={link} target="_blank" rel="noopener noreferrer" className={cls} style={style}>{banner.link_label}</a>
  })()

  const ornaments = (side: 'left' | 'right') => SPOTS.map((spot, i) => {
    const glyph = theme.ornaments[(side === 'left' ? i : i + 3) % theme.ornaments.length]
    if (card && spot.wide) return null
    return (
      <span key={`${side}${i}`} aria-hidden="true"
        className={`holiday-ornament absolute select-none pointer-events-none leading-none drop-shadow ${spot.wide ? 'hidden md:block' : ''}`}
        style={{
          top: spot.top, bottom: spot.bottom, [side]: spot.x,
          fontSize: `${spot.size * scale}rem`, animationDelay: `${i * 0.7 + (side === 'right' ? 0.35 : 0)}s`,
          ['--tilt' as string]: `${side === 'left' ? spot.tilt : -spot.tilt}deg`,
        }}>
        {glyph}
      </span>
    )
  })

  const stripes = (edge: 'top' | 'bottom') => theme.stripes && !hasImage && (
    <div aria-hidden="true" className={`absolute inset-x-0 flex flex-col ${edge === 'top' ? 'top-0' : 'bottom-0'}`} style={{ height: card ? 5 : 8 }}>
      {theme.stripes.map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}
    </div>
  )

  return (
    <section aria-label={label} data-testid="holiday-banner"
      className={`relative overflow-hidden isolate ${card ? 'rounded-xl' : ''}`}
      style={{ background: theme.background }}>
      {hasImage && <>
        <img src={banner.image!} alt="" className="absolute inset-0 -z-10 w-full h-full object-cover" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-black/45" />
      </>}
      {stripes('top')}
      {stripes('bottom')}

      {/* inset frame, like a greeting card */}
      <div aria-hidden="true" className={`absolute pointer-events-none border ${card ? 'inset-1.5 rounded-lg' : 'inset-2 sm:inset-3 rounded-xl'}`}
        style={{ borderColor: hasImage ? 'rgba(255,255,255,0.5)' : theme.accent, opacity: 0.55 }} />

      {ornaments('left')}
      {ornaments('right')}

      <div className={`relative mx-auto text-center flex flex-col items-center ${card ? 'px-12 py-3.5 min-h-[118px] justify-center' : 'max-w-3xl px-14 sm:px-24 py-5 sm:py-7'}`}>
        <p className={theme.script
            ? `font-script leading-[1.05] ${card ? 'text-[1.9rem]' : 'text-[2.6rem] sm:text-6xl'}`
            : `font-sans font-black uppercase tracking-wider ${card ? 'text-lg' : 'text-2xl sm:text-4xl'}`}
          style={{ color: titleColor, textShadow: '0 2px 12px rgba(0,0,0,0.18)' }}>
          {banner.title}
        </p>
        {banner.message && (
          <p className={card ? 'text-[10.5px] leading-snug mt-0.5 line-clamp-2' : 'text-sm sm:text-base mt-1 max-w-xl'}
            style={{ color: textColor }}>
            {banner.message}
          </p>
        )}
        {button}
      </div>

      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={dismissLabel}
          className="absolute top-3 right-3 sm:top-4 sm:right-4 w-7 h-7 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/35 transition-colors"
          style={{ color: textColor }}>
          <X size={14} />
        </button>
      )}
    </section>
  )
}

const dismissKey = (id: number) => `kenrish-banner-hidden-${id}`

/** The home page's banner: whatever the admin scheduled for today. A visitor can hide it for the rest of their visit. */
export default function HomeHolidayBanner() {
  const { t } = useLanguage()
  const [banner, setBanner] = useState<HolidayBanner | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    api.get<{ banner: HolidayBanner | null }>('/holiday-banner/')
      .then(r => {
        const b = r.data?.banner ?? null
        setBanner(b)
        if (b) setHidden(sessionStorage.getItem(dismissKey(b.id)) === '1')
      })
      .catch(() => {})
  }, [])

  if (!banner || hidden) return null
  return (
    <HolidayBannerView banner={banner} label={t('banner.label')} dismissLabel={t('banner.dismiss')} onDismiss={() => {
      sessionStorage.setItem(dismissKey(banner.id), '1')
      setHidden(true)
    }} />
  )
}
