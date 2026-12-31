import WhatsAppIcon from '@/components/WhatsAppIcon'
import { useLanguage } from '@/contexts/LanguageContext'
import { orderWhatsappLink } from '@/lib/orderWhatsapp'
import type { Order } from '@/lib/types'

/**
 * Opens WhatsApp with the placed order already typed out to the shop. A link
 * the customer taps, not an automatic pop-up: browsers block windows opened
 * after the order request finishes.
 */
export default function SendOrderOnWhatsApp({ order, className = '' }: { order: Order; className?: string }) {
  const { t } = useLanguage()
  return (
    <a
      href={orderWhatsappLink(order, t)}
      target="_blank"
      rel="noopener noreferrer"
      className={`h-12 rounded-full bg-[#25D366] text-[#0b3d1f] flex items-center justify-center gap-2 text-sm font-semibold hover:brightness-95 transition ${className}`}
    >
      <WhatsAppIcon /> {t('order.sendWhatsapp')}
    </a>
  )
}
