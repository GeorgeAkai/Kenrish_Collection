import { useState, type FormEvent } from 'react'
import { Plus, Pencil, Trash2, X, Wallet } from 'lucide-react'
import api from '@/lib/axios'
import { useAdminQuery, useInvalidateAdmin } from '@/lib/adminQuery'
import { formatKES, NAIROBI_TZ, toNairobiInput, fromNairobiInput } from '@/lib/utils'
import type { Employee, Service, PaginatedResponse, SalePayment } from '@/lib/types'
import InlineConfirm from '@/components/InlineConfirm'
import { useConfirm } from '@/hooks/useConfirm'
import { useToast } from '@/contexts/ToastContext'
import DateInput from '@/components/DateInput'
import DateTimeInput from '@/components/DateTimeInput'
import ServicePaymentsModal from '@/components/admin/ServicePaymentsModal'

interface ServiceSale {
  id: number
  service: number | null
  service_name: string
  amount: string
  payment_method: string
  payment_method_display: string
  customer_name: string
  customer_phone: string
  notes: string
  served_at: string
  created_by_username: string
  worker: number | null
  worker_name: string
  commission_rate: string | null
  commission_amount: string
  amount_paid: string
  balance: string
  payments: SalePayment[]
}

interface CommissionRow { worker: number; name: string; services: number; sales_total: string; commission_total: string }

interface SalesPage extends PaginatedResponse<ServiceSale> { total_amount: number | string }

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'mpesa', label: 'M-Pesa' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
]

const emptyForm = () => ({
  service: '', service_name: '', amount: '', payment_method: 'cash',
  customer_name: '', customer_phone: '', notes: '', served_at: toNairobiInput(), worker: '',
  // 'full' = paid the whole price today; 'deposit' = paid paid_now today, the rest is owed.
  paying: 'full' as 'full' | 'deposit', paid_now: '',
})

const owes = (s: ServiceSale) => Number(s.balance) > 0

const suggestedPrice = (s: Service) => s.price ?? s.price_from ?? ''

export default function AdminServiceSalesPage() {
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [editing, setEditing] = useState<ServiceSale | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [paying, setPaying] = useState<ServiceSale | null>(null)
  // ?owing=1 (from a customer's profile) opens the list on the services with a balance.
  const [owingOnly, setOwingOnly] = useState(() => new URLSearchParams(window.location.search).get('owing') === '1')
  const del = useConfirm<number>()
  const toast = useToast()

  const params: Record<string, string> = { page_size: '100' }
  if (dateFrom) params.date_from = dateFrom
  if (dateTo) params.date_to = dateTo
  const listParams = owingOnly ? { ...params, owing: '1' } : params
  // Each date range is remembered, so changing it back (or leaving and returning) is instant.
  const list = useAdminQuery<SalesPage>('/admin/service-sales/', { params: listParams })
  const sales = list.data?.results ?? []
  const count = list.data?.count ?? 0
  const total = Number(list.data?.total_amount ?? 0)
  const loading = list.isPending
  const load = useInvalidateAdmin()
  // The admin list carries each service's commission rate.
  const services = useAdminQuery<{ results?: Service[] } & Service[], Service[]>('/admin/services/', { select: r => r.results ?? r }).data ?? []
  const employees = useAdminQuery<Employee[]>('/admin/employees/').data ?? []
  const commissions = useAdminQuery<CommissionRow[]>('/admin/commissions/', { params }).data ?? []
  const commissionTotal = commissions.reduce((t, r) => t + Number(r.commission_total), 0)

  function openCreate() {
    setEditing(null)
    setForm(emptyForm())
    setError('')
    setShowForm(true)
  }

  function openEdit(s: ServiceSale) {
    setEditing(s)
    setForm({
      service: s.service ? String(s.service) : '', service_name: s.service_name, amount: s.amount,
      payment_method: s.payment_method, customer_name: s.customer_name, customer_phone: s.customer_phone,
      notes: s.notes, served_at: toNairobiInput(s.served_at), worker: s.worker ? String(s.worker) : '',
      paying: 'full', paid_now: '',
    })
    setError('')
    setShowForm(true)
  }

  function pickService(id: string) {
    const svc = services.find(s => String(s.id) === id)
    setForm(f => ({
      ...f,
      service: id,
      service_name: svc ? svc.name : f.service_name,
      // Pre-fill the listed price, but only while the amount is still untouched.
      amount: svc && (!f.amount || !editing) ? String(suggestedPrice(svc)) : f.amount,
      // Someone who doesn't do the new service can't be credited with it.
      worker: svc && f.worker && !doesService(employees.find(e => String(e.id) === f.worker), svc.id) ? '' : f.worker,
    }))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const deposit = !editing && form.paying === 'deposit'
    if (deposit && Number(form.paid_now || 0) >= Number(form.amount || 0)) {
      setError('The deposit is the whole price. Choose "Paid in full" instead, or enter less.')
      setSaving(false)
      return
    }
    if (deposit && !form.customer_name.trim() && !form.customer_phone.trim()) {
      setError("Add the customer's name or phone so you know who owes the balance.")
      setSaving(false)
      return
    }
    const body: Record<string, unknown> = {
      service: form.service ? Number(form.service) : null,
      service_name: form.service_name,
      amount: form.amount,
      payment_method: form.payment_method,
      customer_name: form.customer_name,
      customer_phone: form.customer_phone,
      notes: form.notes,
      served_at: fromNairobiInput(form.served_at),
      worker: form.worker ? Number(form.worker) : null,
    }
    if (deposit) body.paid_now = form.paid_now || '0'
    try {
      if (editing) await api.patch(`/admin/service-sales/${editing.id}/`, body)
      else await api.post('/admin/service-sales/', body)
      toast.success(editing ? 'Sale updated.' : 'Sale recorded.')
      setShowForm(false)
      load()
    } catch (err: unknown) {
      const data = (err as { response?: { data?: unknown } }).response?.data
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        setError(Object.entries(data as Record<string, unknown>)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v[0] : v}`).join('; '))
      } else {
        setError('Save failed. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: number) {
    setDeletingId(id)
    del.cancel()
    try {
      await api.delete(`/admin/service-sales/${id}/`)
      toast.success('Sale deleted.')
      load()
    } catch {
      toast.error('Could not delete this sale.')
    } finally {
      setDeletingId(null)
    }
  }

  const chosenService = services.find(s => String(s.id) === form.service)
  // Beauty staff still working who do the chosen service, plus whoever did the sale being edited (they may have left since).
  const workers = employees.filter(e =>
    (e.is_active && e.shop !== 'fashion' && (!chosenService || doesService(e, chosenService.id))) || String(e.id) === form.worker)
  const chosenWorker = employees.find(e => String(e.id) === form.worker)
  // A preview only: the server works out and keeps the real figure. Their own rate for the service wins over the standard one.
  const previewRate = chosenWorker?.pay_type === 'commission'
    ? (editing && editing.commission_rate && editing.service === chosenService?.id && editing.worker === chosenWorker.id
      ? editing.commission_rate
      : (chosenWorker.services?.find(l => l.service === chosenService?.id)?.commission_rate ?? chosenService?.commission_rate))
    : null

  const fmtDate = (iso: string) => new Date(iso).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: NAIROBI_TZ })

  const rowActions = (s: ServiceSale) => (
    <div className="flex justify-end items-center gap-2">
      <button onClick={() => setPaying(s)} aria-label="Payments"
        className={`h-8 px-2.5 flex items-center gap-1.5 rounded-lg border text-xs transition-colors ${owes(s) ? 'border-danger/50 text-danger hover:bg-danger/10' : 'hover:bg-muted'}`}>
        <Wallet size={13} /> {owes(s) ? 'Add payment' : 'Payments'}
      </button>
      <button onClick={() => openEdit(s)} aria-label="Edit sale"
        className="w-8 h-8 flex items-center justify-center rounded-lg border hover:bg-muted transition-colors">
        <Pencil size={13} />
      </button>
      {del.isAsking(s.id) ? (
        <InlineConfirm onConfirm={() => handleDelete(s.id)} onCancel={del.cancel} loading={deletingId === s.id} />
      ) : (
        <button onClick={() => del.ask(s.id)} aria-label="Delete sale"
          className="w-8 h-8 flex items-center justify-center rounded-lg border text-destructive hover:bg-destructive/10 transition-colors">
          <Trash2 size={13} />
        </button>
      )}
    </div>
  )

  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-6">
        <div>
          <h2 className="text-xl font-bold">Service Sales</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Record salon services, paid in full or with a deposit. What is paid counts as Kenrish Beauty income on the day it is paid.
          </p>
        </div>
        <button onClick={openCreate} className="btn-modern btn-modern--primary flex items-center gap-2 text-sm font-medium shrink-0">
          <Plus size={16} /> Record Sale
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end gap-3 mb-5">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1" htmlFor="ss-from">From</label>
          <DateInput id="ss-from" className="input-field" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1" htmlFor="ss-to">To</label>
          <DateInput id="ss-to" className="input-field" value={dateTo} onChange={e => setDateTo(e.target.value)} />
        </div>
        {(dateFrom || dateTo) && (
          <button onClick={() => { setDateFrom(''); setDateTo('') }} className="text-sm text-muted-foreground underline underline-offset-2 pb-2.5">Clear</button>
        )}
        <label className="flex items-center gap-2 text-sm pb-2.5 cursor-pointer">
          <input type="checkbox" checked={owingOnly} onChange={e => setOwingOnly(e.target.checked)} />
          Only those still owing
        </label>
        <div className="sm:ml-auto rounded-2xl border border-border bg-card px-4 py-2.5 shadow-card">
          <p className="text-xs text-muted-foreground">{count} sale{count === 1 ? '' : 's'}{dateFrom || dateTo ? ' in range' : ''}</p>
          <p className="text-lg font-bold tabular-nums">{formatKES(total)}</p>
        </div>
      </div>

      {commissions.length > 0 && (
        <section aria-label="Commission owed" className="mb-5 border rounded-2xl p-4 bg-card">
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <h3 className="text-sm font-semibold">Commission{dateFrom || dateTo ? ' in range' : ''}</h3>
            <p className="text-sm font-bold tabular-nums">{formatKES(commissionTotal)}</p>
          </div>
          <ul className="divide-y">
            {commissions.map(r => (
              <li key={r.worker} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span>{r.name} <span className="text-xs text-muted-foreground">· {r.services} service{r.services === 1 ? '' : 's'} worth {formatKES(r.sales_total)}</span></span>
                <span className="font-semibold tabular-nums">{formatKES(r.commission_total)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {loading ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 bg-muted animate-pulse rounded-xl" />)}</div>
      ) : sales.length === 0 ? (
        <div className="text-center py-14 text-muted-foreground border rounded-2xl">
          {owingOnly ? 'Nobody owes money for a service.' : 'No service sales recorded yet.'}
        </div>
      ) : (
        <>
          <div className="hidden sm:block border rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/60">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Service</th>
                  <th className="text-left px-4 py-3 font-medium">Done by</th>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Date</th>
                  <th className="text-left px-4 py-3 font-medium">Payment</th>
                  <th className="text-right px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {sales.map(s => (
                  <tr key={s.id} className="border-t hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-medium">{s.service_name}</td>
                    <td className="px-4 py-3">
                      {s.worker_name || '-'}
                      {Number(s.commission_amount) > 0 && <span className="block text-xs text-muted-foreground">Commission {formatKES(s.commission_amount)}</span>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {s.customer_name || '-'}{s.customer_phone && <span className="block text-xs">{s.customer_phone}</span>}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{fmtDate(s.served_at)}</td>
                    <td className="px-4 py-3">{s.payment_method_display}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatKES(s.amount)}
                      {owes(s) && <span className="block text-xs font-medium text-danger">Owes {formatKES(s.balance)}</span>}
                    </td>
                    <td className="px-4 py-3">{rowActions(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sm:hidden space-y-3">
            {sales.map(s => (
              <div key={s.id} className="product-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{s.service_name}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(s.served_at)} · {s.payment_method_display}</p>
                    {s.worker_name && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        By {s.worker_name}{Number(s.commission_amount) > 0 && ` · commission ${formatKES(s.commission_amount)}`}
                      </p>
                    )}
                    {(s.customer_name || s.customer_phone) && (
                      <p className="text-xs text-muted-foreground mt-0.5">{[s.customer_name, s.customer_phone].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold tabular-nums">{formatKES(s.amount)}</p>
                    {owes(s) && <p className="text-xs font-medium text-danger">Owes {formatKES(s.balance)}</p>}
                  </div>
                </div>
                <div className="mt-3">{rowActions(s)}</div>
              </div>
            ))}
          </div>
        </>
      )}

      {paying && (
        <ServicePaymentsModal sale={paying} onClose={() => setPaying(null)} onChanged={() => load()} />
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4 backdrop-blur-sm">
          <div className="bg-background rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b sticky top-0 bg-background">
              <h3 className="text-lg font-bold">{editing ? 'Edit' : 'Record'} service sale</h3>
              <button onClick={() => setShowForm(false)} aria-label="Close" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-muted transition-colors">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="ss-service">Service <span className="text-danger" aria-hidden="true">*</span></label>
                <select id="ss-service" className="input-field" value={form.service} onChange={e => pickService(e.target.value)}>
                  <option value="">Other / not listed…</option>
                  {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              {!form.service && (
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="ss-name">Service name <span className="text-danger" aria-hidden="true">*</span></label>
                  <input id="ss-name" className="input-field" value={form.service_name} required
                    onChange={e => setForm(f => ({ ...f, service_name: e.target.value }))} />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="ss-amount">Amount (KES) <span className="text-danger" aria-hidden="true">*</span></label>
                  <input id="ss-amount" type="number" min="1" step="any" className="input-field" value={form.amount} required
                    onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="ss-pay">Payment <span className="text-danger" aria-hidden="true">*</span></label>
                  <select id="ss-pay" className="input-field" value={form.payment_method}
                    onChange={e => setForm(f => ({ ...f, payment_method: e.target.value }))}>
                    {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </div>
              </div>
              {editing ? (
                owes(editing) && (
                  <p className="text-sm text-muted-foreground">
                    Paid {formatKES(editing.amount_paid)} so far, {formatKES(editing.balance)} still owed.
                    Record the rest with the Payments button on the sale.
                  </p>
                )
              ) : (
                <fieldset>
                  <legend className="block text-sm font-medium mb-1.5">How is the customer paying?</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="ss-paying" checked={form.paying === 'full'}
                        onChange={() => setForm(f => ({ ...f, paying: 'full' }))} /> Paid in full
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="ss-paying" checked={form.paying === 'deposit'}
                        onChange={() => setForm(f => ({ ...f, paying: 'deposit' }))} /> Deposit, the rest later
                    </label>
                  </div>
                  {form.paying === 'deposit' && (
                    <div className="mt-3">
                      <label className="block text-sm font-medium mb-1.5" htmlFor="ss-paid-now">Paid now (KES)</label>
                      <input id="ss-paid-now" type="number" min="0" step="any" className="input-field" value={form.paid_now}
                        onChange={e => setForm(f => ({ ...f, paid_now: e.target.value }))} />
                      <p className="text-xs text-muted-foreground mt-1" aria-live="polite">
                        Still owed: {formatKES(Math.max(0, Number(form.amount || 0) - Number(form.paid_now || 0)))}.
                        Only what is paid counts as income, on the day it is paid. Add the customer below.
                      </p>
                    </div>
                  )}
                </fieldset>
              )}
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="ss-when">Date &amp; time served <span className="text-danger" aria-hidden="true">*</span></label>
                <DateTimeInput id="ss-when" className="input-field" value={form.served_at} required
                  onChange={e => setForm(f => ({ ...f, served_at: e.target.value }))} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="ss-worker">Done by (optional)</label>
                <select id="ss-worker" className="input-field" value={form.worker}
                  onChange={e => setForm(f => ({ ...f, worker: e.target.value }))}>
                  <option value="">Not recorded</option>
                  {workers.map(w => <option key={w.id} value={w.id}>{w.name}{w.pay_type === 'commission' ? ' (commission)' : ''}</option>)}
                </select>
                {chosenWorker?.pay_type === 'commission' && (
                  <p className="text-xs text-muted-foreground mt-1" aria-live="polite">
                    {previewRate
                      ? `Commission: ${formatKES(Number(form.amount || 0) * Number(previewRate) / 100)} (${Number(previewRate)}%)`
                      : 'No commission rate for this service. Set their rate on the Employees page or a standard rate on the Services page.'}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="ss-cname">Customer{!editing && form.paying === 'deposit' ? '' : ' (optional)'}</label>
                  <input id="ss-cname" className="input-field" value={form.customer_name}
                    onChange={e => setForm(f => ({ ...f, customer_name: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1.5" htmlFor="ss-cphone">Phone (optional)</label>
                  <input id="ss-cphone" type="tel" className="input-field" value={form.customer_phone}
                    onChange={e => setForm(f => ({ ...f, customer_phone: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" htmlFor="ss-notes">Notes (optional)</label>
                <textarea id="ss-notes" className="input-field min-h-[70px]" value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
              </div>
              {error && <div className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-sm text-destructive">{error}</div>}
              <div className="flex gap-3 pt-2 pb-2">
                <button type="submit" disabled={saving} className="btn-modern btn-modern--primary flex-1 text-sm font-semibold">
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => setShowForm(false)} className="btn-modern btn-modern--secondary flex-1 text-sm">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

/** Whether they can be credited with this service. Nobody's services set yet means any service. */
function doesService(e: Employee | undefined, serviceId: number) {
  return !e?.services?.length || e.services.some(l => l.service === serviceId)
}
