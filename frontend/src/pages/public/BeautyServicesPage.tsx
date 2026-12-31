import { useEffect, useState } from 'react'
import PagedSlider from '@/components/PagedSlider'
import { Scissors } from 'lucide-react'
import api from '@/lib/axios'
import { formatKES } from '@/lib/utils'
import BookingModal from '@/components/beauty/BookingModal'
import type { Service } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'

export default function BeautyServicesPage() {
  const [services, setServices] = useState<Service[]>([])
  const { t } = useLanguage()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [booking, setBooking] = useState<{ open: boolean; serviceId?: number }>({ open: false })

  useEffect(() => {
    api.get<Service[]>('/services/')
      .then(r => { setServices(r.data); setFailed(false) })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [attempt])

  return (
    <div className="max-w-6xl mx-auto px-5 py-12">
      <div className="mb-8">
        <h1 className="section-heading mb-2">{t('store.beauty')}</h1>
        <p className="text-muted-foreground max-w-lg">{t('bservices.subtitle')}</p>
      </div>

      {loading ? (
        <p className="text-center text-muted-foreground py-20">{t('common.loading')}</p>
      ) : failed ? (
        <div className="text-center py-20" role="alert">
          <p className="text-muted-foreground mb-4">{t('bservices.loadFailed')}</p>
          <button onClick={() => { setLoading(true); setAttempt(a => a + 1) }} className="h-11 px-5 rounded-full bg-primary text-primary-foreground text-sm font-semibold">
            {t('detail.retry')}
          </button>
        </div>
      ) : services.length === 0 ? (
        <p className="text-center text-muted-foreground py-20">{t('bservices.none')}</p>
      ) : (
        <PagedSlider
          items={services}
          getKey={s => s.id}
          pageSize={{ base: 3, sm: 4, lg: 8 }}
          slideClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
          label={t('store.beauty')}
          renderItem={s => (
            <div className="rounded-xl border border-border bg-card overflow-hidden card-hover shadow-card">
              <div className="aspect-[4/5] bg-muted overflow-hidden">
                {s.image ? (
                  <img loading="lazy" decoding="async" src={s.image} alt={s.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Scissors size={28} className="text-primary/30" />
                  </div>
                )}
              </div>
              <div className="p-4">
                <h3 className="text-base font-semibold mb-1 font-heading">{s.name}</h3>
                <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{s.short_description}</p>
                <div className="flex items-center justify-between">
                  {s.price_from ? (
                    <p className="text-sm font-semibold" style={{ color: 'var(--gold-ink)' }}>
                      {s.price_to ? <>{formatKES(s.price_from)} – {formatKES(s.price_to)}</> : <>{t('common.from')} {formatKES(s.price_from)}</>}
                    </p>
                  ) : s.price ? (
                    <p className="text-sm font-semibold" style={{ color: 'var(--gold-ink)' }}>{formatKES(s.price)}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">{t('bservices.priceOnRequest')}</p>
                  )}
                  <button
                    onClick={() => setBooking({ open: true, serviceId: s.id })}
                    aria-label={t('bservices.bookService', { name: s.name })}
                    className="text-xs font-semibold h-9 px-4 rounded-full bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
                  >
                    {t('bservices.book')}
                  </button>
                </div>
              </div>
            </div>
          )}
        />
      )}

      {booking.open && (
        <BookingModal
          services={services}
          initialServiceId={booking.serviceId}
          onClose={() => setBooking({ open: false })}
        />
      )}
    </div>
  )
}
