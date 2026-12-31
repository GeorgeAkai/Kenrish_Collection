import { useState, useRef } from 'react'
import api from '@/lib/axios'
import { useAdminQuery, useInvalidateAdmin } from '@/lib/adminQuery'
import { formatKES, formatDateTime, formatDate } from '@/lib/utils'
import { LOGO_URL } from '@/lib/brand'
import { SHOP_PHONE } from '@/lib/stores'
import type { Invoice, Service } from '@/lib/types'

type ItemType = 'product' | 'handbag' | 'clothes' | 'service'

const ITEM_TYPES: { value: ItemType; label: string }[] = [
  { value: 'product', label: 'Beauty product' },
  { value: 'service', label: 'Salon service' },
  { value: 'clothes', label: 'Clothes' },
  { value: 'handbag', label: 'Handbag' },
]

interface LineItem {
  item_type: ItemType
  item_id: string
  quantity: string
  unit_price: string
}

interface CatalogItem {
  id: number
  name: string
  price: string
}

// The invoice is printed from a bare window without the app's stylesheet, so it carries its own inline styles.
const ink = '#1f1f1f'
const muted = '#6b6b6b'
const gold = '#b08d57'
const cell = { padding: '8px 6px', borderBottom: '1px solid #e5e5e5' } as const

function PrintableInvoice({ invoice }: { invoice: Invoice }) {
  return (
    <div style={{ padding: '32px', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '13px', color: ink }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', borderBottom: `2px solid ${gold}`, paddingBottom: '16px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <img src={LOGO_URL} alt="Kenrish Collection" width={72} height={72}
            style={{ width: '72px', height: '72px', objectFit: 'cover', borderRadius: '8px', background: '#000' }} />
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700 }}>Kenrish Collection</h1>
            <p style={{ margin: '2px 0 0', color: gold, fontWeight: 600 }}>Beauty Services · Fashion</p>
            <p style={{ margin: '4px 0 0', color: muted }}>Shabaab, Nakuru, Kenya</p>
            <p style={{ margin: 0, color: muted }}>Tel: {SHOP_PHONE}</p>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p style={{ margin: 0, fontSize: '12px', letterSpacing: '2px', color: muted }}>INVOICE</p>
          <p style={{ margin: '2px 0 0', fontSize: '16px', fontWeight: 700 }}>{invoice.invoice_number}</p>
          <p style={{ margin: '2px 0 0', color: muted }}>{formatDate(invoice.created_at)}</p>
        </div>
      </div>

      <div style={{ marginBottom: '24px', padding: '12px 14px', background: '#f7f5f1', borderRadius: '6px' }}>
        <p style={{ margin: '0 0 4px', fontSize: '11px', letterSpacing: '1px', color: muted }}>BILL TO</p>
        <p style={{ margin: 0, fontWeight: 600 }}>{invoice.customer_name}</p>
        {invoice.customer_phone && <p style={{ margin: 0, color: muted }}>{invoice.customer_phone}</p>}
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '24px' }}>
        <thead>
          <tr style={{ borderBottom: `2px solid ${ink}` }}>
            <th style={{ ...cell, textAlign: 'left' }}>Description</th>
            <th style={{ ...cell, textAlign: 'center' }}>Qty</th>
            <th style={{ ...cell, textAlign: 'right' }}>Unit price</th>
            <th style={{ ...cell, textAlign: 'right' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items?.map((item, i) => (
            <tr key={i}>
              <td style={{ ...cell, textAlign: 'left' }}>
                <span style={{ fontWeight: 600 }}>{item.item_name ?? 'Item'}</span>
                <span style={{ display: 'block', fontSize: '11px', color: muted }}>{item.category}</span>
              </td>
              <td style={{ ...cell, textAlign: 'center' }}>{item.quantity}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{formatKES(item.unit_price)}</td>
              <td style={{ ...cell, textAlign: 'right' }}>{formatKES(item.subtotal)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3} style={{ padding: '12px 6px', textAlign: 'right', fontWeight: 700, borderTop: `2px solid ${ink}` }}>TOTAL</td>
            <td style={{ padding: '12px 6px', textAlign: 'right', fontWeight: 700, fontSize: '15px', borderTop: `2px solid ${ink}` }}>{formatKES(invoice.grand_total)}</td>
          </tr>
        </tfoot>
      </table>

      <div style={{ marginTop: '32px', textAlign: 'center', color: muted, fontSize: '11px', borderTop: '1px solid #e5e5e5', paddingTop: '12px' }}>
        <p style={{ margin: 0 }}>Thank you for choosing Kenrish Collection!</p>
        <p style={{ margin: '2px 0 0' }}>Mon–Sat 7:30AM–7PM · Shabaab, Nakuru, Kenya · {SHOP_PHONE}</p>
      </div>
    </div>
  )
}

function useCatalog(path: string, enabled: boolean): CatalogItem[] {
  return useAdminQuery<{ results?: CatalogItem[] } & CatalogItem[], CatalogItem[]>(path, { enabled, select: r => r.results ?? r }).data ?? []
}

export default function AdminInvoicesPage() {
  const [showCreate, setShowCreate] = useState(false)
  const [viewId, setViewId] = useState<number | null>(null)
  const printRef = useRef<HTMLDivElement>(null)

  // Create form state
  const [customer, setCustomer] = useState({ name: '', phone: '' })
  const [lines, setLines] = useState<LineItem[]>([{ item_type: 'product', item_id: '', quantity: '1', unit_price: '' }])
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const list = useAdminQuery<{ results?: Invoice[] } & Invoice[], Invoice[]>('/admin/invoices/', { select: r => r.results ?? r })
  const invoices = list.data ?? []
  const loading = list.isPending
  const fetchInvoices = useInvalidateAdmin()

  // The product, handbag and clothes lists for the create dialog: fetched when it first opens, then remembered.
  const catalog: Record<string, CatalogItem[]> = {
    product: useCatalog('/products/', showCreate),
    handbag: useCatalog('/handbags/', showCreate),
    clothes: useCatalog('/clothes/', showCreate),
    // Services list a fixed price or a starting price; either pre-fills the line.
    service: (useAdminQuery<{ results?: Service[] } & Service[], Service[]>('/admin/services/', { enabled: showCreate, select: r => r.results ?? r }).data ?? [])
      .map(s => ({ id: s.id, name: s.name, price: s.price ?? s.price_from ?? '' })),
  }

  // An invoice you have opened once opens instantly the next time.
  const detailQuery = useAdminQuery<Invoice>(`/admin/invoices/${viewId ?? 0}/`, { enabled: viewId !== null })
  const viewInvoice = viewId !== null ? (detailQuery.data ?? null) : null
  const loadingDetail = viewId !== null && detailQuery.isPending
  function viewDetail(id: number) { setViewId(id) }

  function addLine() {
    setLines(prev => [...prev, { item_type: 'product', item_id: '', quantity: '1', unit_price: '' }])
  }

  function removeLine(i: number) {
    setLines(prev => prev.filter((_, idx) => idx !== i))
  }

  function updateLine(i: number, key: keyof LineItem, value: string) {
    setLines(prev => prev.map((l, idx) => {
      if (idx !== i) return l
      // Changing type resets the selected item and price
      if (key === 'item_type') {
        return { ...l, item_type: value as ItemType, item_id: '', unit_price: '' }
      }
      // Selecting an item auto-fills its price
      if (key === 'item_id') {
        const found = catalog[l.item_type]?.find(p => String(p.id) === value)
        return { ...l, item_id: value, unit_price: found ? found.price : l.unit_price }
      }
      return { ...l, [key]: value }
    }))
  }

  async function handleCreate() {
    if (!customer.name.trim()) { setCreateError('Customer name is required.'); return }
    const items = lines.map(l => ({
      item_type: l.item_type,
      item_id: parseInt(l.item_id),
      quantity: parseInt(l.quantity),
      unit_price: parseFloat(l.unit_price),
    }))
    if (items.some(i => !i.item_id || !i.quantity || isNaN(i.unit_price))) {
      setCreateError('Please fill all line items correctly.')
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      await api.post('/admin/invoices/', {
        customer_name: customer.name,
        customer_phone: customer.phone,
        items,
      })
      setShowCreate(false)
      setCustomer({ name: '', phone: '' })
      setLines([{ item_type: 'product', item_id: '', quantity: '1', unit_price: '' }])
      fetchInvoices()
    } catch (err: unknown) {
      const response = (err as { response?: { data?: Record<string, string[]> } }).response
      setCreateError(response?.data ? JSON.stringify(response.data) : 'Failed to create invoice.')
    } finally {
      setCreating(false)
    }
  }

  function handlePrint() {
    if (!printRef.current) return
    const html = printRef.current.innerHTML
    const win = window.open('', '_blank')
    if (!win) return
    win.document.write(`
      <!DOCTYPE html><html><head>
      <title>Invoice ${viewInvoice?.invoice_number}</title>
      <style>@page { margin: 12mm; } body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }</style>
      </head><body>${html}</body></html>
    `)
    win.document.close()
    // Wait for the logo, or it prints as an empty box.
    const images = Array.from(win.document.images)
    Promise.all(images.map(img => img.complete ? null : new Promise(done => { img.onload = img.onerror = done })))
      .then(() => win.print())
  }

  const grandTotal = lines.reduce((sum, l) => {
    const qty = parseInt(l.quantity) || 0
    const price = parseFloat(l.unit_price) || 0
    return sum + qty * price
  }, 0)

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold">Invoices</h2>
        <button onClick={() => { setShowCreate(true); setCreateError('') }}
          className="bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90">
          + Create Invoice
        </button>
      </div>

      {loading ? (
        <div className="text-center py-10 text-muted-foreground">Loading…</div>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="sm:hidden space-y-3">
            {invoices.length === 0 && <p className="py-10 text-center text-muted-foreground text-sm">No invoices yet.</p>}
            {invoices.map(inv => (
              <div key={inv.id} className="border border-border rounded-xl p-4 space-y-2 bg-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-medium">{inv.invoice_number}</p>
                    <p className="text-sm">{inv.customer_name}</p>
                  </div>
                  <p className="shrink-0 font-semibold text-sm">{formatKES(inv.grand_total)}</p>
                </div>
                <p className="text-xs text-muted-foreground">{formatDateTime(inv.created_at)} · {inv.created_by_username}</p>
                <button onClick={() => viewDetail(inv.id)}
                  className="w-full text-xs px-3 py-2 border rounded-lg hover:bg-muted transition-colors">
                  View / Print
                </button>
              </div>
            ))}
          </div>
          {/* Desktop table */}
          <div className="hidden sm:block border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Invoice #</th>
                  <th className="text-left px-4 py-3 font-medium">Customer</th>
                  <th className="text-left px-4 py-3 font-medium">Date</th>
                  <th className="text-left px-4 py-3 font-medium">Total</th>
                  <th className="text-left px-4 py-3 font-medium">Created By</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => (
                  <tr key={inv.id} className="border-t hover:bg-muted/30">
                    <td className="px-4 py-3 font-mono text-sm font-medium">{inv.invoice_number}</td>
                    <td className="px-4 py-3">{inv.customer_name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDateTime(inv.created_at)}</td>
                    <td className="px-4 py-3 font-semibold">{formatKES(inv.grand_total)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{inv.created_by_username}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => viewDetail(inv.id)}
                        className="text-xs px-3 py-1.5 border rounded hover:bg-muted">
                        View / Print
                      </button>
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">No invoices yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Create Invoice Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b">
              <h3 className="text-lg font-semibold">Create Invoice</h3>
              <button onClick={() => setShowCreate(false)} className="text-muted-foreground text-xl">✕</button>
            </div>
            <div className="p-6 space-y-6">
              {/* Customer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Customer Name <span className="text-danger" aria-hidden="true">*</span></label>
                  <input type="text" required className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                    value={customer.name} onChange={e => setCustomer(c => ({ ...c, name: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Phone (+254…) <span className="font-normal text-muted-foreground">(optional)</span></label>
                  <input type="tel" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                    value={customer.phone} onChange={e => setCustomer(c => ({ ...c, phone: e.target.value }))} placeholder="+254700000000" />
                </div>
              </div>

              {/* Line Items */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-medium text-sm">Line Items</h4>
                  <button type="button" onClick={addLine} className="text-xs text-primary hover:underline">+ Add Item</button>
                </div>
                <div className="space-y-3">
                  {lines.map((line, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-12 sm:gap-2 items-end">
                      <div className="col-span-1 sm:col-span-3">
                        <label className="block text-xs text-muted-foreground mb-1">Type <span className="text-danger" aria-hidden="true">*</span></label>
                        <select value={line.item_type} aria-label={`Line ${i + 1} type`} onChange={e => updateLine(i, 'item_type', e.target.value)}
                          className="w-full border rounded-md px-2 py-1.5 text-xs bg-background focus:outline-none focus:ring-2 focus:ring-ring">
                          {ITEM_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-4">
                        <label className="block text-xs text-muted-foreground mb-1">{line.item_type === 'service' ? 'Service' : 'Item Name'} <span className="text-danger" aria-hidden="true">*</span></label>
                        <select value={line.item_id} aria-label={`Line ${i + 1} item`} onChange={e => updateLine(i, 'item_id', e.target.value)}
                          className="w-full border rounded-md px-2 py-1.5 text-xs bg-background focus:outline-none focus:ring-2 focus:ring-ring">
                          <option value="">Select {ITEM_TYPES.find(t => t.value === line.item_type)?.label.toLowerCase()}…</option>
                          {catalog[line.item_type]?.map(item => (
                            <option key={item.id} value={item.id}>{item.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label className="block text-xs text-muted-foreground mb-1">No. of Items <span className="text-danger" aria-hidden="true">*</span></label>
                        <input type="number" min="1"
                          className="w-full border rounded-md px-2 py-1.5 text-xs bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                          value={line.quantity} onChange={e => updateLine(i, 'quantity', e.target.value)} />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label className="block text-xs text-muted-foreground mb-1">Price (KES) <span className="text-danger" aria-hidden="true">*</span></label>
                        <input type="number" step="any"
                          className="w-full border rounded-md px-2 py-1.5 text-xs bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                          value={line.unit_price} onChange={e => updateLine(i, 'unit_price', e.target.value)} />
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex items-end justify-end pb-0.5">
                        {lines.length > 1 && (
                          <button onClick={() => removeLine(i)} className="text-red-400 hover:text-red-600 text-sm">✕</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 text-right">
                  <span className="text-sm text-muted-foreground">Estimated total: </span>
                  <span className="font-bold">{formatKES(grandTotal)}</span>
                </div>
              </div>

              {createError && <p className="text-sm text-red-600">{createError}</p>}
              <div className="flex gap-3">
                <button onClick={handleCreate} disabled={creating}
                  className="flex-1 bg-primary text-primary-foreground rounded-md py-2 text-sm font-medium hover:bg-primary/90 disabled:opacity-60">
                  {creating ? 'Creating…' : 'Create Invoice'}
                </button>
                <button onClick={() => setShowCreate(false)} className="flex-1 border rounded-md py-2 text-sm hover:bg-muted">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View / Print Invoice Modal */}
      {(viewInvoice || loadingDetail) && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b no-print">
              <h3 className="font-semibold">{viewInvoice?.invoice_number}</h3>
              <div className="flex gap-2">
                <button onClick={handlePrint} className="bg-primary text-primary-foreground px-4 py-1.5 rounded-md text-sm font-medium hover:bg-primary/90">
                  🖨 Print
                </button>
                <button onClick={() => setViewId(null)} className="text-muted-foreground text-xl px-2">✕</button>
              </div>
            </div>
            {loadingDetail ? (
              <div className="text-center py-10 text-muted-foreground">Loading…</div>
            ) : viewInvoice && (
              <div ref={printRef}>
                <PrintableInvoice invoice={viewInvoice} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
