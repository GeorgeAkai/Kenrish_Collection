import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { Sparkles, Scissors, Image, CalendarDays } from 'lucide-react'
import PageSpinner from '@/components/PageSpinner'
import { useLanguage } from '@/contexts/LanguageContext'

const SUBNAV = [
  { to: '/beauty/products', labelKey: 'search.beautyProducts', icon: Sparkles },
  { to: '/beauty/services', labelKey: 'store.beauty', icon: Scissors },
  { to: '/beauty/gallery', labelKey: 'nav.gallery', icon: Image },
  { to: '/beauty/reservations', labelKey: 'profile.bookings', icon: CalendarDays },
]

export default function BeautyLayout() {
  const { t } = useLanguage()
  return (
    <div>
      <div className="border-b border-border bg-card/60">
        <nav aria-label={t('store.beauty')} className="max-w-6xl mx-auto px-5 flex gap-1 overflow-x-auto no-scrollbar">
          {SUBNAV.map(({ to, labelKey, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  isActive
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`
              }
            >
              <Icon size={14} /> {t(labelKey)}
            </NavLink>
          ))}
        </nav>
      </div>
      <Suspense fallback={<PageSpinner />}><Outlet /></Suspense>
    </div>
  )
}
