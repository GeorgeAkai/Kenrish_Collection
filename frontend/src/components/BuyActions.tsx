import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Minus, Plus, ShoppingBag, X } from 'lucide-react'
import api from '@/lib/axios'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { useGoToLogin } from '@/lib/loginRedirect'
import { whatsappLink } from '@/lib/stores'
import WhatsAppIcon from '@/components/WhatsAppIcon'
import SendOrderOnWhatsApp from '@/components/SendOrderOnWhatsApp'
import type { Order } from '@/lib/types'
import { formatKESWhole, formatPriceRange } from '@/lib/utils'
import { orderErrorMessage } from '@/lib/orderErrors'

export type BuyItemType = 'product' | 'handbag' | 'clothes'

interface BuyItem {
  id: number
  name: string
  price: string
  max_price?: string | null
  stock_quantity: number
}

/**
 * The buying block on a product page: "Order now" (a one-item order, same
 * endpoint the wishlist checkout uses) and "Ask on WhatsApp" (a chat with
 * the item's name, price and link already typed in).
 */
export default function BuyActions({ type, item }: { type: BuyItemType; item: BuyItem }) {
  const { t } = useLanguage()
  const { isAuthenticated } = useAuth()
  const goToLogin = useGoToLogin()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const soldOut = item.stock_quantity <= 0
  const priceText = formatPriceRange(item.price, item.max_price)

  const message = t('order.whatsappMessage', {
    name: item.name,
    price: priceText,
    url: window.location.origin + pathname,
  })

  function orderNow() {
    if (!isAuthenticated) { goToLogin(); return }
    setOpen(true)
  }

  return (
    <>
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={orderNow}
          disabled={soldOut}
          className="h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center gap-2 text-sm font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
        >
          <ShoppingBag size={17} /> {soldOut ? t('order.soldOut') : t('order.orderNow')}
        </button>
        <a
          href={whatsappLink(message)}
          target="_blank"
          rel="noopener noreferrer"
          className="h-12 rounded-full bg-[#25D366] text-[#0b3d1f] flex items-center justify-center gap-2 text-sm font-semibold hover:brightness-95 transition"
        >
          <WhatsAppIcon /> {t('order.whatsapp')}
        </a>
      </div>
      {open && <OrderNowModal type={type} item={item} onClose={() => setOpen(false)} />}
    </>
  )
}

function OrderNowModal({ type, item, onClose }: { type: BuyItemType; item: BuyItem; onClose: () => void }) {
  const { t } = useLanguage()
  const [qty, setQty] = useState(1)
  const [notes, setNotes] = useState('')
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<Order | null>(null)
  const orderId = order?.id ?? null
  const firstFocus = useRef<HTMLButtonElement>(null)
  const max = Math.max(1, item.stock_quantity)
  const ranged = !!item.max_price && Number(item.max_price) > Number(item.price)

  useEffect(() => {
    firstFocus.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  async function place() {
    setPlacing(true)
    setError('')
    try {
      const { data } = await api.post<Order>('/orders/', {
        items: [{ item_type: type, item_id: item.id, quantity: qty }],
        notes: notes.trim(),
      })
      setOrder(data)
    } catch (err: unknown) {
      setError(orderErrorMessage(err, t))
    } finally {
      setPlacing(false)
    }
  }

  const stepBtn = 'w-11 h-11 rounded-full border border-border flex items-center justify-center hover:bg-secondary disabled:opacity-40 disabled:cursor-not-allowed'

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="order-now-title">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-card rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] overflow-y-auto pb-safe">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h2 id="order-now-title" className="text-lg font-semibold">{orderId ? t('order.success') : t('order.title')}</h2>
          <button onClick={onClose} aria-label={t('order.close')} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-secondary">
            <X size={18} />
          </button>
        </div>

        {orderId ? (
          <div className="px-5 pb-6 text-center" role="status">
            <CheckCircle2 size={40} className="mx-auto text-success mb-3" />
            <p className="text-sm text-muted-foreground mb-5">{t('order.successBody', { id: orderId })}</p>
            {order && (
              <>
                <SendOrderOnWhatsApp order={order} className="w-full mb-2" />
                <p className="text-xs text-muted-foreground mb-5">{t('order.sendWhatsappHint')}</p>
              </>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button onClick={onClose} className="h-11 rounded-full border border-border text-sm font-semibold hover:bg-secondary">{t('order.close')}</button>
              <Link to="/orders" className="h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-semibold hover:opacity-90">
                {t('order.viewOrders')}
              </Link>
            </div>
          </div>
        ) : (
          <div className="px-5 pb-5 space-y-5">
            <div>
              <p className="font-medium leading-snug">{item.name}</p>
              <p className="text-sm text-muted-foreground mt-0.5">{formatPriceRange(item.price, item.max_price)}</p>
            </div>

            <div>
              <p className="text-sm font-medium mb-2" id="order-qty-label">{t('order.quantity')}</p>
              <div className="flex items-center gap-3" role="group" aria-labelledby="order-qty-label">
                <button ref={firstFocus} type="button" className={stepBtn} onClick={() => setQty(q => Math.max(1, q - 1))} disabled={qty <= 1} aria-label={t('order.decrease')}>
                  <Minus size={16} />
                </button>
                <span className="w-10 text-center text-lg font-semibold tabular-nums" aria-live="polite">{qty}</span>
                <button type="button" className={stepBtn} onClick={() => setQty(q => Math.min(max, q + 1))} disabled={qty >= max} aria-label={t('order.increase')}>
                  <Plus size={16} />
                </button>
                {qty >= max && <span className="text-xs text-muted-foreground">{t('order.maxStock', { n: max })}</span>}
              </div>
            </div>

            <div>
              <label htmlFor="order-notes" className="block text-sm font-medium mb-1.5">{t('order.notes')}</label>
              <textarea
                id="order-notes"
                rows={2}
                maxLength={500}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder={t('order.notesPlaceholder')}
                className="w-full border border-border rounded-xl px-3 py-2.5 text-base sm:text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
              />
            </div>

            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{t('order.total')}</span>
                <span className="text-lg font-bold">{formatKESWhole(Number(item.price) * qty)}{ranged ? '+' : ''}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">{ranged ? t('order.rangeNote') : t('order.howItWorks')}</p>
            </div>

            {error && <p role="alert" className="text-sm text-danger">{error}</p>}

            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={onClose} className="h-12 rounded-full border border-border text-sm font-semibold hover:bg-secondary">{t('order.cancel')}</button>
              <button type="button" onClick={place} disabled={placing} className="h-12 rounded-full bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-60">
                {placing ? t('order.placing') : t('order.confirm')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
