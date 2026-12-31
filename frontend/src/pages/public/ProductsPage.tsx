import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import CatalogueCard from '@/components/CatalogueCard'
import PagedSlider from '@/components/PagedSlider'
import { fetchAll } from '@/lib/fetchAll'
import { useWishlist } from '@/hooks/useWishlist'
import { useToast } from '@/contexts/ToastContext'
import type { Product } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'

export default function ProductsPage() {
  const { t } = useLanguage()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const search = params.get('search') || ''
  const [searchInput, setSearchInput] = useState(search)
  const [items, setItems] = useState<Product[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const { isInWishlist, toggle } = useWishlist()

  useEffect(() => {
    setLoading(true)
    setError(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    const query: Record<string, string> = {}
    if (search) query.search = search
    fetchAll<Product>('/products/', query)
      .then(setItems)
      .catch(() => {
        setError(true)
        toast.error(t('common.loadErrorToast'))
      })
      .finally(() => setLoading(false))
  }, [search])

  function submitSearch(e: React.FormEvent) {
    e.preventDefault()
    setParams(searchInput ? { search: searchInput } : {})
  }

  function clearSearch() {
    setSearchInput('')
    setParams({})
  }

  return (
    <div>
      {/* Page hero */}
      <section className="py-14 px-5 text-center bg-secondary/40">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-semibold text-primary mb-2.5 tracking-[0.18em] uppercase">{t('products.label')}</p>
          <h1
            className="text-4xl font-bold mb-3"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            {t('products.title')}
          </h1>
          <p className="text-muted-foreground text-sm leading-relaxed">
            {t('products.subtitle')}
          </p>
          {items && <p className="text-xs text-muted-foreground mt-3">{items.length} {t('products.available')}</p>}

          <form onSubmit={submitSearch} className="relative max-w-sm mx-auto mt-6">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder={t('common.searchProducts')}
              className="w-full pl-10 pr-9 py-2.5 rounded-full border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            {searchInput && (
              <button type="button" onClick={clearSearch} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X size={14} />
              </button>
            )}
          </form>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="product-grid">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="product-card animate-pulse">
                <div className="aspect-[4/5] bg-muted" />
                <div className="p-3 space-y-2">
                  <div className="h-3 bg-muted rounded-full w-3/4" />
                  <div className="h-3 bg-muted rounded-full w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <PagedSlider
              items={items ?? []}
              getKey={p => p.id}
              pageSize={{ base: 4, sm: 6, lg: 8 }}
              slideClassName="product-grid"
              resetKey={search}
              label={t('products.title')}
              renderItem={p => (
                <CatalogueCard
                  item={p}
                  href={`/products/${p.id}`}
                  inWishlist={isInWishlist('products', p.id)}
                  onWishlist={() => toggle('products', p.id)}
                />
              )}
            />

            {error && (
              <div className="text-center py-20 text-muted-foreground">{t('common.loadError')}</div>
            )}

            {!error && items?.length === 0 && (
              <div className="text-center py-20 text-muted-foreground">
                {search ? t('common.noSearchResults') : t('products.noProducts')}
              </div>
            )}

          </>
        )}
      </div>
    </div>
  )
}
