import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, ShoppingCart, Package, RefreshCw, Sparkles, Star, WifiOff } from 'lucide-react'
import api from '@/lib/axios'
import BuyActions, { type BuyItemType } from '@/components/BuyActions'
import { StockBadge } from '@/components/CatalogueCard'
import RatingWidget from '@/components/RatingWidget'
import { useLanguage } from '@/contexts/LanguageContext'
import { useWishlist } from '@/hooks/useWishlist'
import { itemDescription, usePageMeta } from '@/lib/pageMeta'
import { formatDate, formatPriceRange } from '@/lib/utils'
import type { Clothes, Handbag, Product } from '@/lib/types'

export type CatalogueKind = 'products' | 'handbags' | 'clothes'
type Item = Product | Handbag | Clothes

const KINDS: Record<CatalogueKind, { buyType: BuyItemType; listHref: string; labelKey: string; seoSection: string }> = {
  products: { buyType: 'product', listHref: '/beauty/products', labelKey: 'search.beautyProducts', seoSection: 'Beauty Products' },
  handbags: { buyType: 'handbag', listHref: '/handbags', labelKey: 'nav.handbags', seoSection: 'Handbags' },
  clothes: { buyType: 'clothes', listHref: '/clothes', labelKey: 'nav.clothes', seoSection: 'Clothing' },
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; item: Item }
  | { status: 'notFound' }
  | { status: 'error' }

/**
 * The one product page used by beauty products, handbags and clothes, so all
 * three look and behave the same: breadcrumb, photo, price, stock, buy
 * buttons, wishlist, rating. A network failure offers a retry instead of
 * claiming the item does not exist.
 */
export default function CatalogueDetail({ kind }: { kind: CatalogueKind }) {
  const { id } = useParams<{ id: string }>()
  const { t } = useLanguage()
  const meta = KINDS[kind]
  const { isInWishlist, toggle } = useWishlist()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    api.get<Item>(`/${kind}/${id}/`)
      .then(r => { if (alive) setState({ status: 'ready', item: r.data }) })
      .catch((err: { response?: { status?: number } }) => {
        if (alive) setState({ status: err.response?.status === 404 ? 'notFound' : 'error' })
      })
    return () => { alive = false }
  }, [kind, id, attempt])

  const item = state.status === 'ready' ? state.item : null
  usePageMeta(
    item ? { title: `${item.name} | ${meta.seoSection}`, description: itemDescription(formatPriceRange(item.price, item.max_price), item.description), image: item.image }
      : state.status === 'notFound' ? { title: 'Not found', noindex: true }
        : null,
  )

  const sectionLabel = t(meta.labelKey)
  const backLink = (
    <Link to={meta.listHref} className="inline-flex items-center gap-1.5 h-11 px-5 rounded-full border border-border text-sm font-semibold hover:bg-secondary">
      <ChevronLeft size={16} /> {t('detail.backTo', { section: sectionLabel })}
    </Link>
  )

  if (state.status === 'loading') return (
    <div className="flex items-center justify-center h-72" role="status" aria-label={t('common.loading')}>
      <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
    </div>
  )

  if (state.status === 'notFound') return (
    <div className="px-4 py-16 text-center">
      <Package size={44} className="text-muted-foreground mx-auto mb-3" />
      <h1 className="text-lg font-semibold mb-1">{t('detail.notFound')}</h1>
      <p className="text-sm text-muted-foreground mb-6">{t('detail.notFoundBody')}</p>
      {backLink}
    </div>
  )

  if (state.status === 'error') return (
    <div className="px-4 py-16 text-center" role="alert">
      <WifiOff size={40} className="text-muted-foreground mx-auto mb-3" />
      <h1 className="text-lg font-semibold mb-1">{t('detail.loadFailed')}</h1>
      <p className="text-sm text-muted-foreground mb-6">{t('detail.loadFailedBody')}</p>
      <div className="flex flex-wrap justify-center gap-2.5">
        <button
          onClick={() => { setState({ status: 'loading' }); setAttempt(a => a + 1) }}
          className="inline-flex items-center gap-1.5 h-11 px-5 rounded-full bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90"
        >
          <RefreshCw size={15} /> {t('detail.retry')}
        </button>
        {backLink}
      </div>
    </div>
  )

  const it = state.item
  const clothes = kind === 'clothes' ? (it as Clothes) : null
  const saved = isInWishlist(kind, it.id)

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-10">
      <nav aria-label={t('detail.breadcrumb')} className="hidden sm:flex items-center gap-1.5 text-sm text-muted-foreground mb-6 min-w-0">
        <Link to="/" className="hover:text-foreground shrink-0">{t('detail.home')}</Link>
        <span aria-hidden="true">/</span>
        <Link to={meta.listHref} className="hover:text-foreground shrink-0">{sectionLabel}</Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground truncate" aria-current="page">{it.name}</span>
      </nav>
      <Link to={meta.listHref} className="sm:hidden inline-flex items-center gap-1 h-10 -ml-1 mb-3 text-sm text-muted-foreground">
        <ChevronLeft size={18} /> {sectionLabel}
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-10 lg:gap-12">
        <div className="aspect-square bg-muted rounded-3xl overflow-hidden">
          {it.image
            ? <img src={it.image} alt={it.name} fetchPriority="high" className={`w-full h-full object-cover ${it.stock_quantity <= 0 ? 'opacity-70 grayscale-[30%]' : ''}`} />
            : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Sparkles size={40} className="text-gold-ink/30" />
                <span className="text-xs">{t('common.noImage')}</span>
              </div>
            )}
        </div>

        <div className="flex flex-col">
          {clothes?.category_name && (
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-1.5">{clothes.category_name}</p>
          )}
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold leading-tight">{it.name}</h1>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="product-price text-2xl">{formatPriceRange(it.price, it.max_price)}</p>
            {it.average_rating > 0 && (
              <span className="inline-flex items-center gap-1 bg-muted px-2.5 py-1 rounded-full" aria-label={t('detail.ratedOutOf5', { n: it.average_rating.toFixed(1) })}>
                <Star size={12} className="text-gold" fill="currentColor" />
                <span className="text-xs font-semibold">{it.average_rating.toFixed(1)}</span>
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <StockBadge stock={it.stock_quantity} />
            {clothes?.size && <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-muted text-[11px] font-bold">{t('detail.size', { v: clothes.size })}</span>}
            {clothes?.color && <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-muted text-[11px] font-bold">{t('detail.color', { v: clothes.color })}</span>}
          </div>

          {it.description && <p className="mt-5 text-muted-foreground text-sm leading-relaxed whitespace-pre-line">{it.description}</p>}

          <BuyActions type={meta.buyType} item={it} />

          <button
            onClick={() => toggle(kind, it.id)}
            aria-pressed={saved}
            className={`mt-2.5 h-12 rounded-full border flex items-center justify-center gap-2 text-sm font-semibold transition-colors ${
              saved ? 'border-primary bg-gold-tint text-gold-ink' : 'border-border hover:bg-secondary'}`}
          >
            <ShoppingCart size={16} strokeWidth={saved ? 2.5 : 2} />
            {saved ? t('detail.savedWishlist') : t('detail.saveWishlist')}
          </button>

          <div className="mt-6 p-4 bg-muted/50 rounded-2xl">
            <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wider">{t('detail.rateThis')}</p>
            <RatingWidget
              type={kind}
              itemId={it.id}
              currentRating={it.average_rating}
              onRated={avg => setState(s => s.status === 'ready' ? { status: 'ready', item: { ...s.item, average_rating: avg } } : s)}
            />
          </div>

          {it.created_at && <p className="text-xs text-muted-foreground mt-4">{t('detail.added', { date: formatDate(it.created_at) })}</p>}
        </div>
      </div>
    </div>
  )
}
