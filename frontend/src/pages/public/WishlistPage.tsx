import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Minus, Plus, ShoppingBag, X, CheckCircle, Scissors, Shirt, ShoppingCart } from 'lucide-react'
import api from '@/lib/axios'
import { formatKES } from '@/lib/utils'
import { useToast } from '@/contexts/ToastContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { orderErrorMessage } from '@/lib/orderErrors'
import type { Order, Wishlist } from '@/lib/types'
import SendOrderOnWhatsApp from '@/components/SendOrderOnWhatsApp'

type ItemType = 'products' | 'handbags' | 'clothes'
type ApiType = 'product' | 'handbag' | 'clothes'
type Shop = 'beauty' | 'fashion'

const API_TYPE: Record<ItemType, ApiType> = {
  products: 'product',
  handbags: 'handbag',
  clothes: 'clothes',
}

const SHOP_TYPES: Record<Shop, ItemType[]> = {
  beauty: ['products'],
  fashion: ['handbags', 'clothes'],
}

// Shop names are the brand, the same in both languages.
const SHOP_META: Record<Shop, { label: string; icon: typeof Scissors; browseHref: string; browseKey: string }> = {
  beauty: { label: 'Kenrish Beauty', icon: Scissors, browseHref: '/beauty/products', browseKey: 'wish.browseBeauty' },
  fashion: { label: 'Kenrish Fashion', icon: Shirt, browseHref: '/fashion', browseKey: 'wish.browseFashion' },
}

interface LineItem {
  type: ItemType
  id: number
  name: string
  price: string
  stock: number
  image: string | null
}

/**
 * Kenrish Beauty and Kenrish Fashion are run as separate departments (see
 * api/views.py::create_order, which rejects a mixed-shop order outright) --
 * so each shop gets its own wishlist section and its own independent
 * "Place Order" action. An order can never span both.
 *
 * Sold-out items stay on the list but are left out of the order, and
 * quantities never go above the stock the shop has (the server refuses both).
 */
function ShopWishlistSection({
  shop,
  wishlist,
  onChanged,
}: {
  shop: Shop
  wishlist: Wishlist
  onChanged: () => void
}) {
  const navigate = useNavigate()
  const toast = useToast()
  const { t } = useLanguage()
  const meta = SHOP_META[shop]
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [removing, setRemoving] = useState<string | null>(null)
  const [showOrder, setShowOrder] = useState(false)
  const [notes, setNotes] = useState('')
  const [placing, setPlacing] = useState(false)
  const [orderError, setOrderError] = useState('')
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null)

  const lineItems: LineItem[] = SHOP_TYPES[shop].flatMap(type =>
    (wishlist[type] ?? []).map(item => ({ type, id: item.id, name: item.name, price: item.price, stock: item.stock_quantity, image: item.image }))
  )
  const orderable = lineItems.filter(li => li.stock > 0)

  function qty(li: LineItem) {
    const wanted = quantities[`${li.type}-${li.id}`] ?? 1
    return Math.max(1, Math.min(wanted, li.stock))
  }
  function setQty(li: LineItem, val: number) {
    setQuantities(q => ({ ...q, [`${li.type}-${li.id}`]: Math.max(1, Math.min(val, li.stock)) }))
  }
  const lineTotal = (li: LineItem) => formatKES((qty(li) * parseFloat(li.price)).toFixed(2))

  async function remove(li: LineItem) {
    setRemoving(`${li.type}-${li.id}`)
    try {
      await api.delete(`/wishlist/${li.type}/${li.id}/`)
      onChanged()
      toast.success(t('wish.removed', { name: li.name }), {
        label: t('wish.undo'),
        onClick: async () => {
          try { await api.post(`/wishlist/${li.type}/${li.id}/`); onChanged() }
          catch { toast.error(t('wish.undoFailed')) }
        },
      })
    } catch {
      toast.error(t('wish.removeFailed'))
    } finally {
      setRemoving(null)
    }
  }

  const grandTotal = orderable.reduce((sum, li) => sum + qty(li) * parseFloat(li.price), 0)

  async function placeOrder() {
    setPlacing(true)
    setOrderError('')
    try {
      const items = orderable.map(li => ({
        item_type: API_TYPE[li.type],
        item_id: li.id,
        quantity: qty(li),
      }))
      const { data } = await api.post<Order>('/orders/', { items, notes })
      setPlacedOrder(data)
      setShowOrder(false)
      setNotes('')
    } catch (err: unknown) {
      setOrderError(orderErrorMessage(err, t))
      onChanged() // stock may have changed: refresh the list
    } finally {
      setPlacing(false)
    }
  }

  if (lineItems.length === 0) {
    return (
      <div className="border border-border rounded-2xl p-8 text-center">
        <meta.icon size={28} className="mx-auto mb-3 text-primary/30" />
        <p className="text-muted-foreground mb-4 text-sm">{t('wish.emptyShop', { shop: meta.label })}</p>
        <Link to={meta.browseHref} className="text-primary hover:underline text-sm">{t(meta.browseKey)}</Link>
      </div>
    )
  }

  const stepBtn = 'w-10 h-10 flex items-center justify-center rounded-full border border-border hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div>
      {placedOrder && (
        <div role="status" className="p-4 mb-4 bg-success-tint border border-success/20 rounded-xl text-success text-sm">
          <div className="flex items-center gap-3">
            <CheckCircle size={16} className="shrink-0" />
            <div className="flex-1">
              <p className="font-medium">{t('wish.orderPlaced', { shop: meta.label })}</p>
              <p className="text-xs mt-0.5">{t('wish.orderPlacedBody')}</p>
            </div>
            <button onClick={() => navigate('/orders')} className="shrink-0 text-xs font-medium underline underline-offset-2">
              {t('order.viewOrders')}
            </button>
          </div>
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <SendOrderOnWhatsApp order={placedOrder} className="sm:px-6 h-11" />
            <p className="text-xs text-foreground/70">{t('order.sendWhatsappHint')}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5 items-start">
        <div className="space-y-3">
          {lineItems.map(li => {
            const soldOut = li.stock <= 0
            return (
            <div key={`${li.type}-${li.id}`} className={`p-4 border border-border rounded-2xl bg-card ${soldOut ? 'opacity-75' : ''}`}>
              <div className="flex items-start gap-3">
                <Link to={`/${li.type}/${li.id}`} className="shrink-0 w-16 h-16 rounded-xl bg-muted overflow-hidden">
                  {li.image
                    ? <img loading="lazy" decoding="async" src={li.image} alt={li.name} className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-muted-foreground text-[10px] text-center px-1">{t('common.noImage')}</div>
                  }
                </Link>
                <div className="flex-1 min-w-0">
                  <Link to={`/${li.type}/${li.id}`} className="font-medium text-sm hover:text-primary transition-colors block leading-snug line-clamp-2">
                    {li.name}
                  </Link>
                  <p className="text-xs text-muted-foreground mt-0.5">{t(`wish.type.${li.type}`)}</p>
                  <p className="text-sm font-semibold text-primary mt-1">{formatKES(li.price)}</p>
                  {soldOut && <p className="text-xs text-danger mt-0.5">{t('common.soldOut')}</p>}
                  {li.stock > 0 && li.stock <= 5 && <p className="text-xs text-warning mt-0.5">{t('common.onlyLeft', { n: li.stock })}</p>}
                </div>
                <button
                  onClick={() => remove(li)}
                  disabled={removing === `${li.type}-${li.id}`}
                  aria-label={t('wish.remove', { name: li.name })}
                  className="shrink-0 w-10 h-10 -mr-2 -mt-2 flex items-center justify-center rounded-full text-muted-foreground hover:text-danger hover:bg-danger-tint transition-colors disabled:opacity-40"
                >
                  <X size={16} />
                </button>
              </div>
              {!soldOut && (
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-border/60">
                  <div className="flex items-center gap-1" role="group" aria-label={t('order.quantity')}>
                    <button onClick={() => setQty(li, qty(li) - 1)} disabled={qty(li) <= 1} aria-label={t('order.decrease')} className={stepBtn}>
                      <Minus size={14} />
                    </button>
                    <span className="w-9 text-center text-sm font-medium tabular-nums" aria-live="polite">{qty(li)}</span>
                    <button onClick={() => setQty(li, qty(li) + 1)} disabled={qty(li) >= li.stock} aria-label={t('order.increase')} className={stepBtn}>
                      <Plus size={14} />
                    </button>
                  </div>
                  <p className="text-sm font-semibold">{lineTotal(li)}</p>
                </div>
              )}
            </div>
          )})}
        </div>

        <div className="border border-border rounded-2xl bg-card p-5 space-y-4 lg:sticky lg:top-36">
          <h3 className="font-semibold text-sm flex items-center gap-2"><meta.icon size={14} className="text-primary" /> {t('wish.summary', { shop: meta.label })}</h3>
          <div className="space-y-2">
            {orderable.map(li => (
              <div key={`${li.type}-${li.id}`} className="flex justify-between text-xs text-muted-foreground">
                <span className="truncate mr-2">{li.name} × {qty(li)}</span>
                <span className="shrink-0">{lineTotal(li)}</span>
              </div>
            ))}
          </div>
          <div className="border-t border-border pt-3 flex justify-between items-center">
            <span className="font-semibold text-sm">{t('order.total')}</span>
            <span className="font-bold text-lg text-primary">{formatKES(grandTotal.toFixed(2))}</span>
          </div>
          {orderable.length < lineItems.length && (
            <p className="text-xs text-warning">{t('wish.soldOutLeftOut')}</p>
          )}
          <button
            onClick={() => { setOrderError(''); setShowOrder(true) }}
            disabled={orderable.length === 0}
            className="w-full h-12 flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-full font-semibold text-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ShoppingBag size={15} /> {t('wish.placeOrder', { shop: meta.label })}
          </button>
        </div>
      </div>

      {showOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[70] sm:p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby={`confirm-${shop}`}>
          <div className="bg-background rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92vh] overflow-y-auto pb-safe">
            <div className="flex items-center justify-between p-5 border-b border-border">
              <h3 id={`confirm-${shop}`} className="font-semibold">{t('wish.confirmOrder', { shop: meta.label })}</h3>
              <button onClick={() => setShowOrder(false)} aria-label={t('order.close')} className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-muted">
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-muted/40 rounded-xl p-4 space-y-1.5">
                {orderable.map(li => (
                  <div key={`${li.type}-${li.id}`} className="flex justify-between text-sm">
                    <span className="text-muted-foreground truncate mr-2">{li.name} × {qty(li)}</span>
                    <span className="shrink-0 font-medium">{lineTotal(li)}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 flex justify-between font-semibold text-sm mt-1">
                  <span>{t('order.total')}</span>
                  <span className="text-primary">{formatKES(grandTotal.toFixed(2))}</span>
                </div>
              </div>
              <div>
                <label htmlFor={`notes-${shop}`} className="block text-sm font-medium mb-1">{t('order.notes')}</label>
                <textarea
                  id={`notes-${shop}`}
                  rows={3}
                  maxLength={500}
                  placeholder={t('wish.notesPlaceholder')}
                  className="w-full border border-border rounded-xl px-3 py-2.5 text-base sm:text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('order.howItWorks')}</p>
              {orderError && <p role="alert" className="text-sm text-danger">{orderError}</p>}
              <div className="grid grid-cols-2 gap-3">
                <button onClick={() => setShowOrder(false)} className="h-12 border border-border rounded-full text-sm font-semibold hover:bg-muted transition-colors">
                  {t('order.cancel')}
                </button>
                <button onClick={placeOrder} disabled={placing} className="h-12 bg-primary text-primary-foreground rounded-full text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-all">
                  {placing ? t('order.placing') : t('order.confirm')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function WishlistPage() {
  const toast = useToast()
  const { t } = useLanguage()
  const [wishlist, setWishlist] = useState<Wishlist | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchWishlist = () => {
    api.get('/wishlist/').then(r => setWishlist(r.data)).catch(() => {
      toast.error(t('wish.loadFailed'))
    }).finally(() => setLoading(false))
  }

  useEffect(() => { fetchWishlist() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="flex items-center justify-center h-64 text-muted-foreground">{t('common.loading')}</div>

  const totalItems = wishlist ? (wishlist.products.length + wishlist.handbags.length + wishlist.clothes.length) : 0

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold mb-1">
        {t('nav.wishlist')}{totalItems > 0 && <span className="text-muted-foreground font-normal text-lg ml-2">{t('wish.count', { n: totalItems })}</span>}
      </h1>
      <p className="text-sm text-muted-foreground mb-6">{t('wish.separateShops')}</p>

      {totalItems === 0 ? (
        <div className="text-center py-20">
          <ShoppingCart size={44} strokeWidth={1.25} className="mx-auto mb-4 text-muted-foreground/40" />
          <p className="text-muted-foreground mb-4">{t('wish.empty')}</p>
          <Link to="/beauty/products" className="text-primary hover:underline">{t('wish.browseBeauty')}</Link>
          <span className="text-muted-foreground mx-2">·</span>
          <Link to="/fashion" className="text-primary hover:underline">{t('wish.browseFashion')}</Link>
        </div>
      ) : wishlist && (
        <div className="space-y-10">
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3 flex items-center gap-2">
              <Scissors size={13} /> Kenrish Beauty
            </h2>
            <ShopWishlistSection shop="beauty" wishlist={wishlist} onChanged={fetchWishlist} />
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3 flex items-center gap-2">
              <Shirt size={13} /> Kenrish Fashion
            </h2>
            <ShopWishlistSection shop="fashion" wishlist={wishlist} onChanged={fetchWishlist} />
          </section>
        </div>
      )}
    </div>
  )
}
