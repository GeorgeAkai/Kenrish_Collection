import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import api from '@/lib/axios'
import { formatDateTime, formatKES, toNairobiInput } from '@/lib/utils'
import { PAYMENT_METHOD_LABELS, type SalePayment } from '@/lib/types'
import InlineConfirm from '@/components/InlineConfirm'
import { apiErrorMessage } from './ExpenseFormModal'
import ModalShell from './ModalShell'
import { PaymentForm } from './SalePaymentsModal'

export interface ServiceSaleWithPayments {
  id: number
  service_name: string
  amount: string
  amount_paid: string
  balance: string
  customer_name: string
  customer_phone: string
  payments: SalePayment[]
}

/** The deposit and installments for one salon service: each payment can be corrected or removed,
 *  and the rest of the balance added as it comes in. Each payment counts as income on the day it was paid. */
export default function ServicePaymentsModal<T extends ServiceSaleWithPayments>({ sale: initial, onClose, onChanged }: {
  sale: T
  onClose: () => void
  onChanged: (sale: T) => void
}) {
  const [sale, setSale] = useState(initial)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const balance = Number(sale.balance)

  async function run(request: () => Promise<{ data: T }>, fallback: string) {
    setError('')
    setBusy(true)
    try {
      const { data } = await request()
      setSale(data)
      onChanged(data)
      setEditingId(null)
      setDeletingId(null)
    } catch (err) {
      setError(apiErrorMessage(err, fallback))
    } finally {
      setBusy(false)
    }
  }

  const base = `/admin/service-sales/${sale.id}`
  const who = [sale.customer_name, sale.customer_phone].filter(Boolean).join(' · ')

  return (
    <ModalShell title="Payments" subtitle={`${sale.service_name}${who ? ` · ${who}` : ''}`} onClose={onClose}>
      <div className="space-y-6 max-w-xl">
        <section aria-label="Summary" className="grid grid-cols-3 gap-3 text-center">
          <div className="border rounded-lg p-3"><p className="text-xs text-muted-foreground">Price</p><p className="font-semibold">{formatKES(sale.amount)}</p></div>
          <div className="border rounded-lg p-3"><p className="text-xs text-muted-foreground">Paid</p><p className="font-semibold">{formatKES(sale.amount_paid)}</p></div>
          <div className={`border rounded-lg p-3 ${balance > 0 ? 'border-red-300 bg-red-50 dark:bg-red-950/30' : ''}`}>
            <p className="text-xs text-muted-foreground">Balance</p><p className="font-semibold">{formatKES(balance)}</p>
          </div>
        </section>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <section aria-label="Payments made">
          <h4 className="text-sm font-semibold mb-2">Payments</h4>
          {sale.payments.length === 0 && <p className="text-sm text-muted-foreground">Nothing paid yet.</p>}
          <ul className="space-y-2">
            {sale.payments.map(p => (
              <li key={p.id} className="border rounded-lg p-3 text-sm">
                {editingId === p.id ? (
                  <PaymentForm submitLabel="Save payment" maxAmount={Number(p.amount) + balance}
                    initial={{ amount: p.amount, method: p.method, paid_at: toNairobiInput(p.paid_at), note: p.note }}
                    onSubmit={body => run(() => api.patch(`${base}/payments/${p.id}/`, body), 'Could not save the payment.')}
                    onCancel={() => setEditingId(null)} />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold">{formatKES(p.amount)}</span>
                    <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
                    <span className="text-muted-foreground">{formatDateTime(p.paid_at)}</span>
                    {p.note && <span className="text-muted-foreground">· {p.note}</span>}
                    <span className="ml-auto flex items-center gap-1.5">
                      {deletingId === p.id ? (
                        <InlineConfirm label="Remove" loading={busy}
                          onConfirm={() => run(() => api.delete(`${base}/payments/${p.id}/`), 'Could not remove the payment.')}
                          onCancel={() => setDeletingId(null)} />
                      ) : (
                        <>
                          <button type="button" onClick={() => setEditingId(p.id)} aria-label={`Edit payment of ${p.amount}`}
                            className="w-8 h-8 flex items-center justify-center rounded-lg border hover:bg-muted"><Pencil size={13} /></button>
                          <button type="button" onClick={() => setDeletingId(p.id)} aria-label={`Remove payment of ${p.amount}`}
                            className="w-8 h-8 flex items-center justify-center rounded-lg border text-red-600 hover:bg-red-50"><Trash2 size={13} /></button>
                        </>
                      )}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {balance > 0 && editingId === null && (
          <section aria-label="Add a payment" className="border rounded-lg p-4 bg-muted/30">
            <h4 className="text-sm font-semibold mb-3">Add a payment</h4>
            <PaymentForm key={sale.payments.length} submitLabel="Record payment" maxAmount={balance}
              initial={{ amount: String(balance), method: 'mpesa', paid_at: toNairobiInput(), note: '' }}
              onSubmit={body => run(() => api.post(`${base}/payments/`, body), 'Could not record the payment.')} />
          </section>
        )}
      </div>
    </ModalShell>
  )
}
