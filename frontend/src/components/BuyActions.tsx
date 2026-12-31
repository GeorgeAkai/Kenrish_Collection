import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Minus, Plus, ShoppingBag, X } from 'lucide-react'
import api from '@/lib/axios'
import { useAuth } from '@/contexts/AuthContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { useGoToLogin } from '@/lib/loginRedirect'
import { whatsappLink } from '@/lib/stores'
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

/** WhatsApp glyph (lucide has no brand icons). */
function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.27.49 1.7.63.71.23 1.36.2 1.88.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.5h-.01a9.4 9.4 0 0 1-4.8-1.32l-.34-.2-3.57.94.95-3.48-.22-.36a9.4 9.4 0 0 1-1.44-5.01c0-5.2 4.23-9.43 9.44-9.43 2.52 0 4.89.98 6.67 2.77a9.37 9.37 0 0 1 2.76 6.67c0 5.2-4.24 9.43-9.44 9.43m8.03-17.46A11.27 11.27 0 0 0 12.05.72C5.8.72.7 5.81.7 12.07c0 2 .52 3.95 1.52 5.67L.6 23.6l6.02-1.58a11.33 11.33 0 0 0 5.42 1.38h.01c6.25 0 11.34-5.09 11.35-11.35 0-3.03-1.18-5.88-3.33-8.02" />
    </svg>
  )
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
  const [orderId, setOrderId] = useState<number | null>(null)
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
      const { data } = await api.post('/orders/', {
        items: [{ item_type: type, item_id: item.id, quantity: qty }],
        notes: notes.trim(),
      })
      setOrderId(data.id)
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
            <p className="text-sm text-muted-foreground mb-6">{t('order.successBody', { id: orderId })}</p>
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
