import { useEffect, useState } from 'react'
import PagedSlider from '@/components/PagedSlider'
import api from '@/lib/axios'
import CatalogueCard from '@/components/CatalogueCard'
import { useWishlist } from '@/hooks/useWishlist'
import type { Handbag, Clothes, ClothesCategory, PaginatedResponse } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'

/** 'all', 'handbags', or a clothes category slug (men, women, kids, ...). */
type ChipKey = string
type WishlistType = 'handbags' | 'clothes'

interface FashionItem {
  id: number
  name: string
  price: string
  image: string | null
  average_rating: number
  stock_quantity: number
  type: WishlistType
  href: string
  categorySlug?: string | null
  categoryName?: string | null
}

export default function FashionPage() {
  const [items, setItems] = useState<FashionItem[]>([])
  const { t } = useLanguage()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [chip, setChip] = useState<ChipKey>('all')
  const [categories, setCategories] = useState<ClothesCategory[]>([])
  const { isInWishlist, toggle } = useWishlist()

  useEffect(() => {
    Promise.all([
      api.get<PaginatedResponse<Handbag>>('/handbags/?page_size=100'),
      api.get<PaginatedResponse<Clothes>>('/clothes/?page_size=100'),
      api.get<ClothesCategory[]>('/clothes/categories/'),
    ]).then(([handbags, clothes, cats]) => {
      setCategories(cats.data)
      const merged: FashionItem[] = [
        ...handbags.data.results.map(h => ({ ...h, type: 'handbags' as const, href: `/handbags/${h.id}` })),
        ...clothes.data.results.map(c => ({
          ...c, type: 'clothes' as const, href: `/clothes/${c.id}`,
          categorySlug: c.category_slug, categoryName: c.category_name,
        })),
      ]
      setItems(merged)
      setFailed(false)
    }).catch(() => setFailed(true)).finally(() => setLoading(false))
  }, [attempt])

  const chips: { key: ChipKey; label: string }[] = [
    { key: 'all', label: t('fashion.all') },
    { key: 'handbags', label: t('nav.handbags') },
    ...categories.map(c => ({ key: c.slug, label: c.name })),
  ]
  const filtered = chip === 'all' ? items
    : chip === 'handbags' ? items.filter(i => i.type === 'handbags')
    : items.filter(i => i.type === 'clothes' && i.categorySlug === chip)

  return (
    <div className="max-w-6xl mx-auto px-5 py-12">
      <div className="mb-8">
        <h1 className="text-4xl font-semibold mb-3 font-heading" style={{ letterSpacing: '-0.01em' }}>
          {t('store.fashion')}
        </h1>
        <p className="text-muted-foreground max-w-lg">{t('fashion.subtitle')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-8" role="group" aria-label={t('fashion.filter')}>
        {chips.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setChip(key)}
            aria-pressed={chip === key}
            className={`h-10 px-4 rounded-full text-sm font-medium border transition-colors ${
              chip === key
                ? 'bg-primary text-primary-foreground border-primary'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">{t('fashion.count', { n: filtered.length })}</span>
      </div>

      {loading ? (
        <p className="text-center text-muted-foreground py-20">{t('common.loading')}</p>
      ) : failed ? (
        <div className="text-center py-20" role="alert">
          <p className="text-muted-foreground mb-4">{t('common.loadError')}</p>
          <button onClick={() => { setLoading(true); setAttempt(a => a + 1) }} className="h-11 px-5 rounded-full bg-primary text-primary-foreground text-sm font-semibold">
            {t('detail.retry')}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-center text-muted-foreground py-20">{t('fashion.empty')}</p>
      ) : (
        <PagedSlider
          items={filtered}
          getKey={item => `${item.type}-${item.id}`}
          pageSize={{ base: 4, sm: 6, lg: 8 }}
          slideClassName="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-5"
          resetKey={chip}
          label={t('store.fashion')}
          renderItem={item => (
            <CatalogueCard
              item={item}
              href={item.href}
              category={item.categoryName ?? undefined}
              onWishlist={id => toggle(item.type, id)}
              inWishlist={isInWishlist(item.type, item.id)}
            />
          )}
        />
      )}
    </div>
  )
}
