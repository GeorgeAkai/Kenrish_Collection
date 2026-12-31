import { useEffect, useState } from 'react'
import PagedSlider from '@/components/PagedSlider'
import { Navigate } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import api from '@/lib/axios'
import { formatKES } from '@/lib/utils'
import type { Offer } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'

export default function OffersPage() {
  const { t } = useLanguage()
  const [offers, setOffers] = useState<Offer[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/offers/').then(r => setOffers(r.data)).catch(console.error).finally(() => setLoading(false))
  }, [])

  // /offers/ already returns only active (non-expired) offers, no active
  // offers means the section is disabled, not just empty.
  if (!loading && offers.length === 0) {
    return <Navigate to="/" replace />
  }

  return (
    <div>
      {/* Page hero */}
      <section className="py-14 px-5 text-center bg-secondary/40">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-semibold text-primary mb-2.5 tracking-[0.18em] uppercase">{t('offers.label')}</p>
          <h1
            className="text-4xl font-bold mb-3"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            {t('offers.title')}
          </h1>
          <p className="text-muted-foreground text-sm leading-relaxed">
            {t('offers.subtitle')}
          </p>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-10">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="product-card animate-pulse">
                <div className="aspect-video bg-muted" />
                <div className="p-5 space-y-3">
                  <div className="h-4 bg-muted rounded-full w-3/4" />
                  <div className="h-3 bg-muted rounded-full w-full" />
                  <div className="h-3 bg-muted rounded-full w-2/3" />
                </div>
              </div>
            ))}
          </div>
        ) : offers.length === 0 ? (
          <div className="text-center py-20">
            <Sparkles size={40} className="text-primary/30 mx-auto mb-4" />
            <p className="text-muted-foreground">{t('offers.noOffers')}</p>
          </div>
        ) : (
          <PagedSlider
            items={offers}
            getKey={offer => offer.id}
            pageSize={{ base: 2, sm: 4 }}
            slideClassName="grid grid-cols-1 sm:grid-cols-2 gap-6"
            label={t('offers.title')}
            renderItem={offer => (
              <div className="product-card group overflow-hidden">
                {offer.image && (
                  <div className="relative aspect-video overflow-hidden">
                    <img loading="lazy" decoding="async"
                      src={offer.image}
                      alt={offer.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <div className="absolute top-3 right-3">
                      <span className="bg-primary text-primary-foreground text-sm font-bold px-3 py-1.5 rounded-full shadow-lg">
                        {formatKES(offer.offer_price)}
                      </span>
                    </div>
                  </div>
                )}
                <div className="p-5">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <h2
                      className="text-lg font-semibold"
                      style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                    >
                      {offer.name}
                    </h2>
                    {!offer.image && (
                      <span className="shrink-0 text-xl font-bold product-price">{formatKES(offer.offer_price)}</span>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">{offer.description}</p>
                  <div className="mt-4 bg-primary/8 border border-primary/20 rounded-xl p-3 text-center">
                    <p className="text-sm font-semibold text-primary">
                      {t('offers.visitStore')}
                    </p>
                    <a href="tel:+254708440390" className="text-xs text-muted-foreground hover:text-primary transition-colors mt-1 block">
                      📞 0708 440390
                    </a>
                  </div>
                </div>
              </div>
            )}
          />
        )}
      </div>
    </div>
  )
}
