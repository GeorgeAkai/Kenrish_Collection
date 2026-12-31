import { whatsappLink } from '@/lib/stores'
import { formatKESWhole } from '@/lib/utils'
import type { Order } from '@/lib/types'

type T = (key: string, vars?: Record<string, string | number>) => string

/**
 * The chat text a customer sends the shop after placing an order: order
 * number, each line with quantity and subtotal, the total, and their note.
 * Uses the order as the server saved it, so prices are the real ones.
 */
export function orderWhatsappMessage(order: Order, t: T): string {
  const lines = [
    t('order.waIntro', { id: order.id }),
    '',
    ...(order.items ?? []).map(i => `• ${i.item_name} × ${i.quantity}: ${formatKESWhole(Number(i.subtotal))}`),
    '',
    t('order.waTotal', { total: formatKESWhole(Number(order.total_amount)) }),
  ]
  if (order.notes?.trim()) lines.push(t('order.waNote', { note: order.notes.trim() }))
  if (order.customer_username) lines.push(t('order.waName', { name: order.customer_username }))
  return lines.join('\n')
}

export function orderWhatsappLink(order: Order, t: T): string {
  return whatsappLink(orderWhatsappMessage(order, t))
}
