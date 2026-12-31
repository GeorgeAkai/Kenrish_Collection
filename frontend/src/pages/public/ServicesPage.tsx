import { useEffect, useState } from 'react'
import PagedSlider from '@/components/PagedSlider'
import { Link } from 'react-router-dom'
import api from '@/lib/axios'
import { formatKES } from '@/lib/utils'
import { Sparkles, ChevronRight, CalendarDays } from 'lucide-react'
import type { Service } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'

export default function ServicesPage() {
  const { t } = useLanguage()
  const [services, setServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/services/').then(r => setServices(r.data)).catch(console.error).finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Sparkles size={24} className="text-primary animate-pulse" />
      </div>
    )
  }

  return (
    <div>
      {/* Page header */}
      <section className="py-16 px-5 text-center bg-secondary/40">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-semibold text-primary mb-2.5 tracking-[0.18em] uppercase">{t('services.label')}</p>
          <h1
            className="text-4xl font-bold mb-4"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            {t('services.title')}
          </h1>
          <p className="text-muted-foreground leading-relaxed">
            {t('services.subtitle')}
          </p>
        </div>
      </section>

      {/* Services grid */}
      <section className="max-w-6xl mx-auto px-5 py-14">
        {services.length === 0 ? (
          <p className="text-center text-muted-foreground py-20">{t('services.noServices')}</p>
        ) : (
          <PagedSlider
            items={services}
            getKey={s => s.id}
            pageSize={{ base: 3, sm: 4, lg: 6 }}
            slideClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
            label={t('services.title')}
            renderItem={s => (
              <div
                className="group rounded-2xl overflow-hidden border border-border bg-card transition-all duration-300 hover:shadow-2xl hover:shadow-primary/10 hover:-translate-y-1"
              >
                {s.image ? (
                  <div className="relative h-52 overflow-hidden bg-muted">
                    <img loading="lazy" decoding="async"
                      src={s.image}
                      alt={s.name}
                      className="w-full h-full object-contain"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-primary/60 via-primary/20 to-transparent" />
                    <div className="absolute bottom-4 left-4">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-white/15 backdrop-blur-md text-white border border-white/25">
                        <Sparkles size={10} />
                        {t('common.professionalService')}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="h-52 bg-secondary flex items-center justify-center">
                    <Sparkles size={32} className="text-primary/30" />
                  </div>
                )}

                <div className="p-6">
                  <h2
                    className="text-xl font-semibold mb-1"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    {s.name}
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed mb-4">{s.short_description}</p>
                  {s.full_description && s.full_description !== s.short_description && (
                    <details className="mb-4">
                      <summary className="text-xs text-primary cursor-pointer hover:underline underline-offset-2 flex items-center gap-1">
                        {t('common.readMore')} <ChevronRight size={11} />
                      </summary>
                      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{s.full_description}</p>
                    </details>
                  )}
                  <div className="flex items-center justify-between">
                    <div>
                      {s.price_from ? (
                        <p className="product-price font-bold text-base">
                          {s.price_to
                            ? <>{formatKES(s.price_from)} <span className="text-muted-foreground font-normal text-sm">–</span> {formatKES(s.price_to)}</>
                            : <>From {formatKES(s.price_from)}</>}
                        </p>
                      ) : (
                        <p className="text-sm text-muted-foreground italic">{t('bservices.priceOnRequest')}</p>
                      )}
                      <p className="text-xs text-muted-foreground mt-0.5">{t('services.rangeNote')}</p>
                    </div>
                    <Link
                      to="/reservation"
                      className="inline-flex items-center gap-1.5 text-xs bg-primary text-primary-foreground px-4 py-2 rounded-full font-semibold hover:opacity-90 transition-opacity shadow-md"
                    >
                      <CalendarDays size={11} />
                      {t('common.bookNow')}
                    </Link>
                  </div>
                </div>
              </div>
            )}
          />
        )}
      </section>

      {/* CTA */}
      <section className="px-5 pb-16">
        <div
          className="max-w-2xl mx-auto rounded-3xl p-12 text-center relative overflow-hidden bg-primary text-primary-foreground"
          style={{ background: 'linear-gradient(135deg, var(--primary) 0%, var(--accent) 100%)' }}
        >
          <Sparkles size={28} className="mx-auto mb-4 text-primary-foreground/80" />
          <h2
            className="text-2xl font-bold mb-3 text-primary-foreground"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            {t('services.ctaTitle')}
          </h2>
          <p className="text-primary-foreground/75 mb-8 text-sm leading-relaxed">
            {t('services.ctaDesc')}
          </p>
          <a
            href="tel:+254708440390"
            className="inline-flex items-center gap-2 bg-primary-foreground text-primary px-8 py-3.5 rounded-full font-semibold text-sm hover:opacity-90 transition-opacity shadow-xl"
          >
            📞 0708 440390
          </a>
        </div>
      </section>
    </div>
  )
}
