import { useState, type FormEvent } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import api from '@/lib/axios'
import { formatDateTime, formatKES, fromNairobiInput, toNairobiInput } from '@/lib/utils'
import { PAYMENT_METHOD_LABELS, type PaymentMethod, type Sale, type SalePayment } from '@/lib/types'
import InlineConfirm from '@/components/InlineConfirm'
import { apiErrorMessage } from './ExpenseFormModal'
import ModalShell from './ModalShell'
import DateTimeInput from '@/components/DateTimeInput'

const inputCls = 'w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring'
const METHODS = Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]

/** Status badges for a sale: what is owed, whether the item is still set aside, cancelled. */
export function SaleStatusBadges({ sale }: { sale: Sale }) {
  const badge = 'px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap'
  if (sale.cancelled_at) return <span className={`${badge} bg-muted text-muted-foreground`}>Cancelled</span>
  return (
    <>
      {Number(sale.balance) > 0 && <span className={`${badge} bg-red-100 text-red-800`}>Owes {formatKES(sale.balance)}</span>}
      {!sale.collected && <span className={`${badge} bg-sky-100 text-sky-800`}>Not collected</span>}
    </>
  )
}

export function PaymentForm({ initial, maxAmount, submitLabel, onSubmit, onCancel }: {
  initial: { amount: string; method: PaymentMethod; paid_at: string; note: string }
  maxAmount: number
  submitLabel: string
  onSubmit: (body: Record<string, string>) => Promise<void>
  onCancel?: () => void
}) {
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await onSubmit({ amount: form.amount, method: form.method, paid_at: fromNairobiInput(form.paid_at), note: form.note })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor="pay-amount" className="block text-sm font-medium mb-1">Amount (KES)</label>
        <input id="pay-amount" type="number" required min="1" max={maxAmount} step="any" className={inputCls}
          value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
      </div>
      <div>
        <label htmlFor="pay-method" className="block text-sm font-medium mb-1">Paid by</label>
        <select id="pay-method" className={inputCls} value={form.method}
          onChange={e => setForm(f => ({ ...f, method: e.target.value as PaymentMethod }))}>
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="pay-when" className="block text-sm font-medium mb-1">Date and time</label>
        <DateTimeInput id="pay-when" required max={toNairobiInput()} className={inputCls}
          value={form.paid_at} onChange={e => setForm(f => ({ ...f, paid_at: e.target.value }))} />
      </div>
      <div>
        <label htmlFor="pay-note" className="block text-sm font-medium mb-1">Note <span className="font-normal text-muted-foreground">(optional)</span></label>
        <input id="pay-note" className={inputCls} placeholder="e.g. M-Pesa code" value={form.note}
          onChange={e => setForm(f => ({ ...f, note: e.target.value }))} />
      </div>
      <div className="sm:col-span-2 flex gap-2">
        <button type="submit" disabled={saving} className="btn-modern btn-modern--primary">{saving ? 'Saving…' : submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel} className="btn-modern btn-modern--secondary">Cancel</button>}
      </div>
    </form>
  )
}

/**
 * Everything about getting paid for one sale: the payments so far (each can be corrected or removed),
 * adding an installment, marking the item collected, and cancelling (the item goes back into stock).
 */
export default function SalePaymentsModal({ sale: initial, onClose, onChanged }: {
  sale: Sale
  onClose: () => void
  onChanged: (sale: Sale) => void
}) {
  const [sale, setSale] = useState(initial)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [refund, setRefund] = useState(false)
  const [busy, setBusy] = useState(false)

  const balance = Number(sale.balance)
  const paid = Number(sale.amount_paid)
  const open = !sale.cancelled_at

  async function run(request: () => Promise<{ data: Sale }>, fallback: string) {
    setError('')
    setBusy(true)
    try {
      const { data } = await request()
      setSale(data)
      onChanged(data)
      setEditingId(null)
      setDeletingId(null)
      return true
    } catch (err) {
      setError(apiErrorMessage(err, fallback))
      return false
    } finally {
      setBusy(false)
    }
  }

  const base = `/admin/inventory/sales/${sale.id}`
  const addPayment = (body: Record<string, string>) => run(() => api.post(`${base}/payments/`, body), 'Could not record the payment.').then(() => undefined)
  const editPayment = (p: SalePayment, body: Record<string, string>) =>
    run(() => api.patch(`${base}/payments/${p.id}/`, body), 'Could not save the payment.').then(() => undefined)

  return (
    <ModalShell title="Payments" subtitle={`${sale.item_name} × ${sale.quantity}${sale.customer_name ? ` · ${sale.customer_name}` : ''}`} onClose={onClose}>
      <div className="space-y-6 max-w-xl">
        <section aria-label="Summary" className="grid grid-cols-3 gap-3 text-center">
          <div className="border rounded-lg p-3"><p className="text-xs text-muted-foreground">Total</p><p className="font-semibold">{formatKES(sale.total_amount)}</p></div>
          <div className="border rounded-lg p-3"><p className="text-xs text-muted-foreground">Paid</p><p className="font-semibold">{formatKES(paid)}</p></div>
          <div className={`border rounded-lg p-3 ${balance > 0 ? 'border-red-300 bg-red-50 dark:bg-red-950/30' : ''}`}>
            <p className="text-xs text-muted-foreground">Balance</p><p className="font-semibold">{formatKES(balance)}</p>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <SaleStatusBadges sale={sale} />
          {sale.customer_phone && <span className="text-xs text-muted-foreground">{sale.customer_phone}</span>}
          {sale.collected && sale.collected_at && <span className="text-xs text-muted-foreground">Collected {formatDateTime(sale.collected_at)}</span>}
        </div>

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
                    onSubmit={body => editPayment(p, body)} onCancel={() => setEditingId(null)} />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold">{formatKES(p.amount)}</span>
                    <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
                    <span className="text-muted-foreground">{formatDateTime(p.paid_at)}</span>
                    {p.note && <span className="text-muted-foreground">· {p.note}</span>}
                    {open && (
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
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {open && balance > 0 && editingId === null && (
          <section aria-label="Add a payment" className="border rounded-lg p-4 bg-muted/30">
            <h4 className="text-sm font-semibold mb-3">Add a payment</h4>
            <PaymentForm key={sale.payments.length} submitLabel="Record payment" maxAmount={balance}
              initial={{ amount: String(balance), method: 'mpesa', paid_at: toNairobiInput(), note: '' }}
              onSubmit={addPayment} />
          </section>
        )}

        {open && (
          <section aria-label="Collection" className="flex flex-wrap items-center gap-3">
            {sale.collected ? (
              <button type="button" disabled={busy} className="text-xs text-muted-foreground underline underline-offset-2"
                onClick={() => run(() => api.post(`${base}/collect/`, { collected: false }), 'Could not update the sale.')}>
                Not collected yet? Undo
              </button>
            ) : (
              <button type="button" disabled={busy} className="btn-modern btn-modern--primary"
                onClick={() => run(() => api.post(`${base}/collect/`, { collected: true }), 'Could not update the sale.')}>
                Customer has collected the item
              </button>
            )}
          </section>
        )}

        {open && (
          <section aria-label="Cancel sale" className="border-t pt-4">
            {!cancelling ? (
              <button type="button" onClick={() => setCancelling(true)} className="text-sm text-red-600 hover:underline">
                Cancel this sale…
              </button>
            ) : (
              <div className="space-y-3 text-sm">
                <p>The customer backed out. {sale.quantity > 1 ? `The ${sale.quantity} items go` : 'The item goes'} back into stock.</p>
                {paid > 0 && (
                  <fieldset className="space-y-1.5">
                    <legend className="font-medium mb-1">What happens to the {formatKES(paid)} they paid?</legend>
                    <label className="flex items-center gap-2"><input type="radio" name="refund" checked={!refund} onChange={() => setRefund(false)} /> The shop keeps it</label>
                    <label className="flex items-center gap-2"><input type="radio" name="refund" checked={refund} onChange={() => setRefund(true)} /> It was refunded to the customer</label>
                  </fieldset>
                )}
                <div className="flex gap-2">
                  <button type="button" disabled={busy} className="btn-modern bg-red-600 text-white hover:bg-red-700"
                    onClick={() => run(() => api.post(`${base}/cancel/`, { refund }), 'Could not cancel the sale.').then(ok => ok && setCancelling(false))}>
                    {busy ? 'Cancelling…' : 'Cancel sale'}
                  </button>
                  <button type="button" onClick={() => setCancelling(false)} className="btn-modern btn-modern--secondary">Keep the sale</button>
                </div>
              </div>
            )}
          </section>
        )}
        {sale.cancelled_at && <p className="text-sm text-muted-foreground">Cancelled {formatDateTime(sale.cancelled_at)}. The stock was returned.</p>}
      </div>
    </ModalShell>
  )
}
