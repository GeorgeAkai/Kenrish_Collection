import { useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil, ScanLine } from 'lucide-react'
import api from '@/lib/axios'
import { useAdminQuery, useInvalidateAdmin } from '@/lib/adminQuery'
import { formatKES, formatPriceRange, formatDateTime, toNairobiInput, fromNairobiInput } from '@/lib/utils'
import ItemPicker from '@/components/admin/ItemPicker'
import EditSaleModal from '@/components/admin/EditSaleModal'
import SalePaymentsModal, { SaleStatusBadges } from '@/components/admin/SalePaymentsModal'
import InventoryDashboard from '@/components/admin/InventoryDashboard'
import PriceRangeHint from '@/components/admin/PriceRangeHint'
import { PAYMENT_METHOD_LABELS, type InventoryItem, type PaymentMethod, type Sale, type SaleBalances } from '@/lib/types'
import DateTimeInput from '@/components/DateTimeInput'

// A function, so the date starts at "now" each time the form is opened or reset.
const emptySaleForm = () => ({
  item_type: 'product', item_id: '', quantity: '1', unit_price: '', customer_name: '', customer_phone: '',
  payment_method: 'cash' as PaymentMethod, sold_at: toNairobiInput(),
  // 'later' = credit or installments: the customer pays part (or nothing) now and owes the rest.
  pay_mode: 'full' as 'full' | 'later', amount_paid: '', collected: true,
})

type Tab = 'stock' | 'add-stock' | 'record-sale' | 'sales' | 'balances' | 'scan-receipt' | 'low-stock'
const SECTION_TITLES: Record<Tab, string> = {
  stock: 'Stock Overview', 'add-stock': 'Add Stock', 'record-sale': 'Record Sale',
  sales: 'Sales History', balances: 'Credit & Installments', 'scan-receipt': 'Scan Receipt', 'low-stock': 'Low Stock Alerts',
}
type ScanStage = 'upload' | 'review' | 'done'

interface ScannedItem {
  receiptName: string
  quantity: number
  unit_cost: number
  price: string
  linkedKey: string
  newItemType: 'product' | 'handbag' | 'clothes'
  skip: boolean
}

function ScanReceiptPanel({ inventory }: { inventory: InventoryItem[] }) {
  const navigate = useNavigate()
  const refresh = useInvalidateAdmin()
  const [stage, setStage] = useState<ScanStage>('upload')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [items, setItems] = useState<ScannedItem[]>([])
  const [addedCount, setAddedCount] = useState(0)
  const [createdCount, setCreatedCount] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function pickFile(f: File) {
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setError('')
  }

  async function handleScan() {
    if (!file) return
    setScanning(true)
    setError('')
    try {
      const form = new FormData()
      form.append('image', file)
      const res = await api.post('/admin/receipt/parse/', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const parsed: ScannedItem[] = (res.data.items ?? []).map(
        (i: { name: string; quantity: number; unit_cost: number }) => ({
          receiptName: i.name,
          quantity: i.quantity,
          unit_cost: i.unit_cost,
          price: '',
          linkedKey: '',
          newItemType: 'product' as const,
          skip: false,
        })
      )
      setItems(parsed)
      setStage('review')
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error
      setError(msg ?? 'Failed to scan receipt. Please try again.')
    } finally {
      setScanning(false)
    }
  }

  function updateItem<K extends keyof ScannedItem>(index: number, field: K, value: ScannedItem[K]) {
    setItems(prev => prev.map((it, i) => (i === index ? { ...it, [field]: value } : it)))
  }

  async function handleConfirm() {
    const active = items.filter(it => !it.skip)
    if (active.length === 0) {
      setError('All items are skipped. Uncheck at least one.')
      return
    }
    const toSend = active.map(it => {
      if (it.linkedKey) {
        const [item_type, id] = it.linkedKey.split(':')
        return { action: 'link', item_type, product_id: Number(id), quantity: it.quantity, unit_cost: it.unit_cost, price: parseFloat(it.price) || 0 }
      }
      return { action: 'create', name: it.receiptName, item_type: it.newItemType, quantity: it.quantity, unit_cost: it.unit_cost, price: parseFloat(it.price) || 0 }
    })
    setConfirming(true)
    setError('')
    try {
      const res = await api.post('/admin/receipt/confirm/', { items: toSend })
      setAddedCount(res.data.added ?? 0)
      setCreatedCount(res.data.created ?? 0)
      setStage('done')
      refresh()  // stock and draft products changed
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error
      setError(msg ?? 'Confirm failed. Please try again.')
    } finally {
      setConfirming(false)
    }
  }

  function reset() {
    setStage('upload')
    setFile(null)
    setPreview(null)
    setError('')
    setItems([])
    setAddedCount(0)
    setCreatedCount(0)
  }

  if (stage === 'done') {
    return (
      <div className="space-y-4 max-w-lg">
        <div className="rounded-xl border border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-900 p-5 space-y-1">
          <p className="font-semibold text-green-800 dark:text-green-300">Receipt confirmed</p>
          {addedCount > 0 && (
            <p className="text-sm text-green-700 dark:text-green-400">
              {addedCount} existing product{addedCount !== 1 ? 's' : ''} restocked.
            </p>
          )}
          {createdCount > 0 && (
            <p className="text-sm text-green-700 dark:text-green-400">
              {createdCount} new draft product{createdCount !== 1 ? 's' : ''} created, complete their details before publishing.
            </p>
          )}
        </div>
        <div className="flex gap-3 flex-wrap">
          {createdCount > 0 && (
            <button onClick={() => navigate('/admin/staging')} className="btn-modern btn-modern--primary">
              Complete Draft Products →
            </button>
          )}
          <button onClick={reset} className="btn-modern flex items-center gap-2 border border-border px-4 py-2 rounded-lg text-sm hover:bg-muted transition-colors">
            <ScanLine size={14} />
            Scan Another
          </button>
        </div>
      </div>
    )
  }

  if (stage === 'review') {
    return (
      <div className="space-y-5">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h3 className="font-semibold">Review Extracted Items</h3>
            <p className="text-sm text-muted-foreground">
              Link each row to an existing product and optionally set the selling price.
            </p>
          </div>
          <button
            onClick={reset}
            className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2"
          >
            ← Rescan
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border rounded-lg overflow-hidden">
            <thead className="bg-muted">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Receipt Item</th>
                <th className="text-left px-3 py-2 font-medium">Qty</th>
                <th className="text-left px-3 py-2 font-medium">Cost (KES)</th>
                <th className="text-left px-3 py-2 font-medium">Selling (KES)</th>
                <th className="text-left px-3 py-2 font-medium">Link to Existing Product</th>
                <th className="text-left px-3 py-2 font-medium">Type (if new)</th>
                <th className="px-3 py-2 font-medium text-center">Skip</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i} className={`border-t transition-opacity ${it.skip ? 'opacity-40' : ''}`}>
                  <td className="px-3 py-2 font-medium">{it.receiptName}</td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min="1"
                      value={it.quantity}
                      onChange={e => updateItem(i, 'quantity', parseInt(e.target.value) || 1)}
                      className="w-16 border rounded px-2 py-1 text-sm bg-background"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      step="any"
                      value={it.unit_cost}
                      onChange={e => updateItem(i, 'unit_cost', parseFloat(e.target.value) || 0)}
                      className="w-24 border rounded px-2 py-1 text-sm bg-background"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      step="any"
                      value={it.price}
                      placeholder="-"
                      onChange={e => updateItem(i, 'price', e.target.value)}
                      className="w-24 border rounded px-2 py-1 text-sm bg-background"
                    />
                  </td>
                  <td className="px-3 py-2 min-w-52">
                    <select
                      value={it.linkedKey}
                      onChange={e => updateItem(i, 'linkedKey', e.target.value)}
                      className="w-full border rounded px-2 py-1 text-sm bg-background"
                    >
                      <option value="">Create new draft</option>
                      {inventory.map(inv => (
                        <option
                          key={`${inv.item_type}:${inv.id}`}
                          value={`${inv.item_type}:${inv.id}`}
                        >
                          [{inv.item_type}] {inv.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={it.linkedKey ? '' : it.newItemType}
                      disabled={!!it.linkedKey}
                      onChange={e => updateItem(i, 'newItemType', e.target.value as ScannedItem['newItemType'])}
                      className="border rounded px-2 py-1 text-sm bg-background disabled:opacity-40 w-24"
                    >
                      <option value="product">Product</option>
                      <option value="handbag">Handbag</option>
                      <option value="clothes">Clothes</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={it.skip}
                      onChange={e => updateItem(i, 'skip', e.target.checked)}
                      className="w-4 h-4 cursor-pointer"
                    />
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    No items extracted. Try rescanning with a clearer image.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          onClick={handleConfirm}
          disabled={confirming}
          className="btn-modern btn-modern--primary"
        >
          {confirming ? 'Saving…' : 'Confirm & Add Stock'}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-5 max-w-lg">
      <p className="text-sm text-muted-foreground">
        Upload a photo of a supplier receipt. AI will extract product names, quantities, and unit
        prices automatically.
      </p>

      <div
        className="flex flex-col items-center justify-center w-full h-52 border-2 border-dashed border-border rounded-xl cursor-pointer hover:border-primary/50 transition-colors bg-muted/20"
        onClick={() => fileInputRef.current?.click()}
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault()
          const f = e.dataTransfer.files?.[0]
          if (f) pickFile(f)
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.heic,.heif"
          className="hidden"
          onChange={e => {
            const f = e.target.files?.[0]
            if (f) pickFile(f)
          }}
        />
        {preview ? (
          <img src={preview} alt="Receipt preview" className="max-h-48 object-contain rounded-lg" />
        ) : (
          <div className="text-center space-y-2 pointer-events-none">
            <ScanLine size={32} className="mx-auto text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Click to upload or drag & drop</p>
            <p className="text-xs text-muted-foreground">JPG, PNG, WEBP</p>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        onClick={handleScan}
        disabled={!file || scanning}
        className="btn-modern btn-modern--primary flex items-center gap-2"
      >
        {scanning ? (
          <>
            <span className="inline-block w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
            Scanning…
          </>
        ) : (
          <>
            <ScanLine size={14} />
            Scan Receipt
          </>
        )}
      </button>
    </div>
  )
}

type Shop = 'beauty' | 'fashion'

function matchesShop(itemType: string, shop?: Shop) {
  if (!shop) return true
  return shop === 'beauty' ? itemType === 'product' : itemType === 'handbag' || itemType === 'clothes'
}

export default function AdminInventoryPage({ shop }: { shop?: Shop } = {}) {
  // The address decides what is shown: no section = the card dashboard, otherwise that card's own page.
  const { section } = useParams()
  const tab = (section && section in SECTION_TITLES ? section : null) as Tab | null
  const basePath = shop ? `/admin/${shop}/inventory` : '/admin/inventory'
  const [editingSale, setEditingSale] = useState<Sale | null>(null)
  const [paymentsSale, setPaymentsSale] = useState<Sale | null>(null)

  // Add stock form
  const [stockForm, setStockForm] = useState({ item_type: 'product', item_id: '', quantity: '', cost_price: '' })
  const [stockSaving, setStockSaving] = useState(false)
  const [stockMsg, setStockMsg] = useState('')
  const [stockSearch, setStockSearch] = useState('')
  const [stockSelected, setStockSelected] = useState<InventoryItem | null>(null)
  const [showStockDropdown, setShowStockDropdown] = useState(false)
  const stockSearchRef = useRef<HTMLDivElement>(null)

  // Record sale form
  const [saleForm, setSaleForm] = useState(emptySaleForm)
  const [saleSaving, setSaleSaving] = useState(false)
  const [saleMsg, setSaleMsg] = useState('')
  const [saleSelected, setSaleSelected] = useState<InventoryItem | null>(null)

  // The stock list serves every page except the sales history; each is remembered between visits and refreshed
  // after anything that changes stock or sales (below).
  const inventoryQuery = useAdminQuery<{ results?: InventoryItem[] } & InventoryItem[], InventoryItem[]>('/admin/inventory/', {
    enabled: tab !== null && tab !== 'sales' && tab !== 'balances', select: r => r.results ?? r,
  })
  const balancesQuery = useAdminQuery<SaleBalances>('/admin/inventory/balances/', {
    enabled: tab === 'balances', params: shop ? { shop } : {},
  })
  const salesQuery = useAdminQuery<{ results?: Sale[] } & Sale[], Sale[]>('/admin/inventory/sales/', {
    enabled: tab === 'sales', select: r => r.results ?? r,
  })
  const inventoryRaw = inventoryQuery.data ?? []
  const salesRaw = salesQuery.data ?? []
  const loading = tab === 'sales' ? salesQuery.isPending : tab === 'balances' ? balancesQuery.isPending : inventoryQuery.isPending
  const refresh = useInvalidateAdmin()
  const inventory = inventoryRaw.filter(i => matchesShop(i.item_type, shop))
  const sales = salesRaw.filter(s => matchesShop(s.item_type, shop))

  async function handleAddStock(e: FormEvent) {
    e.preventDefault()
    if (!stockSelected) { setStockMsg('Please select an item from the list.'); return }
    setStockSaving(true)
    setStockMsg('')
    try {
      await api.post('/admin/inventory/add-stock/', {
        item_type: stockSelected.item_type,
        item_id: stockSelected.id,
        quantity: parseInt(stockForm.quantity),
        unit_cost: parseFloat(stockForm.cost_price),
      })
      setStockMsg('Stock added successfully!')
      setStockForm({ item_type: 'product', item_id: '', quantity: '', cost_price: '' })
      setStockSearch('')
      setStockSelected(null)
      refresh()
    } catch (err: unknown) {
      const response = (err as { response?: { data?: Record<string, string[]> } }).response
      setStockMsg(response?.data ? JSON.stringify(response.data) : 'Failed to add stock.')
    } finally {
      setStockSaving(false)
    }
  }

  async function handleRecordSale(e: FormEvent) {
    e.preventDefault()
    if (!saleSelected) { setSaleMsg('Please select an item from the list.'); return }
    setSaleSaving(true)
    setSaleMsg('')
    try {
      await api.post('/admin/inventory/record-sale/', {
        item_type: saleSelected.item_type,
        item_id: saleSelected.id,
        quantity: parseInt(saleForm.quantity),
        unit_price: parseFloat(saleForm.unit_price),
        customer_name: saleForm.customer_name,
        customer_phone: saleForm.customer_phone,
        payment_method: saleForm.payment_method,
        sold_at: fromNairobiInput(saleForm.sold_at),
        ...(saleForm.pay_mode === 'later' ? { amount_paid: saleForm.amount_paid || '0', collected: saleForm.collected } : {}),
      })
      setSaleMsg('Sale recorded successfully!')
      setSaleForm(emptySaleForm())
      setSaleSelected(null)
      refresh()
    } catch (err: unknown) {
      const response = (err as { response?: { data?: { detail?: string } } }).response
      setSaleMsg(response?.data?.detail ?? (response?.data ? JSON.stringify(response.data) : 'Failed to record sale.'))
    } finally {
      setSaleSaving(false)
    }
  }

  return (
    <div>
      {section && !tab && <Navigate to={basePath} replace />}

      {tab ? (
        <div className="mb-6">
          <Link to={basePath} className="text-sm text-primary inline-flex items-center gap-1"><ArrowLeft size={14} /> Inventory</Link>
          <h2 className="text-xl font-semibold mt-1">{SECTION_TITLES[tab]}</h2>
        </div>
      ) : (
        <h2 className="text-xl font-semibold mb-6">Inventory Management</h2>
      )}

      {tab === null && !section && <InventoryDashboard shop={shop} basePath={basePath} />}

      {tab === 'stock' && (
        loading ? <div className="text-center py-10 text-muted-foreground">Loading…</div> : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden space-y-3">
              {inventory.length === 0 && <p className="py-10 text-center text-muted-foreground text-sm">No inventory data.</p>}
              {inventory.map(item => (
                <div key={`${item.item_type}-${item.id}`} className="border border-border rounded-xl p-4 space-y-2 bg-card">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-sm">{item.name}</p>
                      <p className="text-xs text-muted-foreground capitalize">{item.item_type}</p>
                    </div>
                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium ${item.is_low_stock ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                      {item.stock_quantity}{item.is_low_stock ? ' ⚠' : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Buying: {formatKES(item.cost_price)}</span>
                    <span>Selling: {formatKES(item.price)}</span>
                    <span className="font-medium text-foreground" title="Stock Value = units in stock × buying price">Stock Value: {formatKES(item.inventory_value)}</span>
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden sm:block border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Name</th>
                    <th className="text-left px-4 py-3 font-medium">Type</th>
                    <th className="text-left px-4 py-3 font-medium">Stock</th>
                    <th className="text-left px-4 py-3 font-medium">Buying Price</th>
                    <th className="text-left px-4 py-3 font-medium">Selling Price</th>
                    <th className="text-left px-4 py-3 font-medium" title="Stock Value = units in stock × buying price">Stock Value ⓘ</th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.map(item => (
                    <tr key={`${item.item_type}-${item.id}`} className="border-t hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{item.name}</td>
                      <td className="px-4 py-3 capitalize text-muted-foreground">{item.item_type}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs ${item.is_low_stock ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                          {item.stock_quantity} {item.is_low_stock && '⚠'}
                        </span>
                      </td>
                      <td className="px-4 py-3">{formatKES(item.cost_price)}</td>
                      <td className="px-4 py-3">{formatKES(item.price)}</td>
                      <td className="px-4 py-3 font-medium">{formatKES(item.inventory_value)}</td>
                    </tr>
                  ))}
                  {inventory.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">No inventory data.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )
      )}

      {tab === 'add-stock' && (
        <div className="max-w-md">
          <form onSubmit={handleAddStock} className="space-y-4">
            <div ref={stockSearchRef} className="relative">
              <label className="block text-sm font-medium mb-1">Item Name <span className="text-danger" aria-hidden="true">*</span></label>
              <input
                type="text"
                className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder="Search by name…"
                value={stockSearch}
                autoComplete="off"
                onChange={e => {
                  setStockSearch(e.target.value)
                  setStockSelected(null)
                  setShowStockDropdown(true)
                }}
                onFocus={() => setShowStockDropdown(true)}
                onBlur={() => setTimeout(() => setShowStockDropdown(false), 150)}
              />
              {showStockDropdown && stockSearch.length > 0 && (() => {
                const q = stockSearch.toLowerCase()
                const hits = inventory.filter(i => i.name.toLowerCase().includes(q)).slice(0, 8)
                return hits.length > 0 ? (
                  <ul className="absolute z-20 left-0 right-0 mt-1 bg-background border rounded-md shadow-lg max-h-52 overflow-y-auto">
                    {hits.map(item => (
                      <li
                        key={`${item.item_type}-${item.id}`}
                        className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-muted text-sm"
                        onMouseDown={() => {
                          setStockSelected(item)
                          setStockSearch(item.name)
                          setShowStockDropdown(false)
                        }}
                      >
                        <span className="font-medium truncate">{item.name}</span>
                        <span className="ml-2 shrink-0 text-xs text-muted-foreground capitalize px-1.5 py-0.5 bg-muted rounded">{item.item_type}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="absolute z-20 left-0 right-0 mt-1 bg-background border rounded-md shadow px-3 py-2 text-sm text-muted-foreground">No items found</div>
                )
              })()}
              {stockSelected && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {stockSelected.item_type} · {stockSelected.stock_quantity} in stock
                </p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Quantity <span className="text-danger" aria-hidden="true">*</span></label>
              <input type="number" required min="1" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={stockForm.quantity} onChange={e => setStockForm(f => ({ ...f, quantity: e.target.value }))} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Buying Price per Unit (KES) <span className="text-danger" aria-hidden="true">*</span></label>
              <input type="number" required step="any" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={stockForm.cost_price} onChange={e => setStockForm(f => ({ ...f, cost_price: e.target.value }))} />
            </div>
            {stockMsg && <p className={`text-sm ${stockMsg.includes('success') ? 'text-green-600' : 'text-red-600'}`}>{stockMsg}</p>}
            <button type="submit" disabled={stockSaving} className="btn-modern btn-modern--primary">
              {stockSaving ? 'Adding…' : 'Add Stock'}
            </button>
          </form>
        </div>
      )}

      {tab === 'record-sale' && (
        <div className="max-w-md">
          <form onSubmit={handleRecordSale} className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Item <span className="text-danger" aria-hidden="true">*</span></label>
              <ItemPicker
                items={inventory}
                selected={saleSelected}
                onSelect={item => {
                  setSaleSelected(item)
                  if (item) setSaleForm(f => ({ ...f, unit_price: item.price ?? '' }))
                }}
              />
              {saleSelected && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {saleSelected.item_type} · {saleSelected.stock_quantity} in stock · selling at {formatPriceRange(saleSelected.price, saleSelected.max_price)}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="sale-qty" className="block text-sm font-medium mb-1">Quantity <span className="text-danger" aria-hidden="true">*</span></label>
              <input id="sale-qty" type="number" required min="1" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={saleForm.quantity} onChange={e => setSaleForm(f => ({ ...f, quantity: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="sale-price" className="block text-sm font-medium mb-1">Unit Price (KES) <span className="text-danger" aria-hidden="true">*</span></label>
              <input id="sale-price" type="number" required step="any" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={saleForm.unit_price} onChange={e => setSaleForm(f => ({ ...f, unit_price: e.target.value }))} />
              {saleSelected && <PriceRangeHint price={saleSelected.price} maxPrice={saleSelected.max_price} unitPrice={saleForm.unit_price} />}
            </div>
            <div>
              <label htmlFor="sale-customer" className="block text-sm font-medium mb-1">Customer Name <span className="font-normal text-muted-foreground">(optional)</span></label>
              <input id="sale-customer" type="text" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={saleForm.customer_name} onChange={e => setSaleForm(f => ({ ...f, customer_name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="sale-phone" className="block text-sm font-medium mb-1">Customer Phone (+254…) <span className="font-normal text-muted-foreground">(optional)</span></label>
              <input id="sale-phone" type="tel" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                value={saleForm.customer_phone} onChange={e => setSaleForm(f => ({ ...f, customer_phone: e.target.value }))} placeholder="+254700000000" />
            </div>
            <fieldset className="border rounded-md p-3 space-y-3">
              <legend className="px-1 text-sm font-medium">How is the customer paying?</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" name="pay-mode" checked={saleForm.pay_mode === 'full'}
                    onChange={() => setSaleForm(f => ({ ...f, pay_mode: 'full', collected: true }))} /> Paid in full
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="pay-mode" checked={saleForm.pay_mode === 'later'}
                    onChange={() => setSaleForm(f => ({ ...f, pay_mode: 'later' }))} /> Credit or installments
                </label>
              </div>
              {saleForm.pay_mode === 'later' && (() => {
                const total = (parseInt(saleForm.quantity) || 0) * (parseFloat(saleForm.unit_price) || 0)
                const owed = Math.max(0, total - (parseFloat(saleForm.amount_paid) || 0))
                return (
                  <div className="space-y-2">
                    <div>
                      <label htmlFor="sale-paid-now" className="block text-sm font-medium mb-1">Paid now (KES)</label>
                      <input id="sale-paid-now" type="number" min="0" max={total || undefined} step="any" placeholder="0 if nothing yet"
                        className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                        value={saleForm.amount_paid} onChange={e => setSaleForm(f => ({ ...f, amount_paid: e.target.value }))} />
                      <p className="text-xs text-muted-foreground mt-1" aria-live="polite">Balance owed: <span className="font-semibold">{formatKES(owed)}</span></p>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={saleForm.collected} onChange={e => setSaleForm(f => ({ ...f, collected: e.target.checked }))} />
                      The customer has taken the item
                    </label>
                    {!saleForm.collected && <p className="text-xs text-muted-foreground">It will be set aside for them: it leaves the stock now, so it cannot be sold to someone else.</p>}
                    <p className="text-xs text-muted-foreground">Enter the customer's name or phone above, so you know who owes the balance.</p>
                  </div>
                )
              })()}
            </fieldset>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="sale-payment" className="block text-sm font-medium mb-1">{saleForm.pay_mode === 'later' ? 'Paid now by' : 'Payment'}</label>
                <select id="sale-payment" className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  value={saleForm.payment_method} onChange={e => setSaleForm(f => ({ ...f, payment_method: e.target.value as PaymentMethod }))}>
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="sale-when" className="block text-sm font-medium mb-1">Date and time</label>
                <DateTimeInput id="sale-when" required max={toNairobiInput()}
                  className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  value={saleForm.sold_at} onChange={e => setSaleForm(f => ({ ...f, sold_at: e.target.value }))} />
              </div>
            </div>
            {saleMsg && <p className={`text-sm ${saleMsg.includes('success') ? 'text-green-600' : 'text-red-600'}`}>{saleMsg}</p>}
            <button type="submit" disabled={saleSaving} className="btn-modern btn-modern--primary">
              {saleSaving ? 'Recording…' : 'Record Sale'}
            </button>
          </form>
        </div>
      )}

      {tab === 'sales' && (
        loading ? <div className="text-center py-10 text-muted-foreground">Loading…</div> : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden space-y-3">
              {sales.length === 0 && <p className="py-10 text-center text-muted-foreground text-sm">No sales recorded.</p>}
              {sales.map(s => (
                <div key={s.id} className="border border-border rounded-xl p-4 space-y-1.5 bg-card">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-sm">{s.item_name}</p>
                      <p className="text-xs text-muted-foreground capitalize">{s.item_type}</p>
                    </div>
                    <p className="shrink-0 font-semibold text-sm">{formatKES(s.total_amount)}</p>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Qty: {s.quantity} @ {formatKES(s.unit_price)}</span>
                    <span>{PAYMENT_METHOD_LABELS[s.payment_method]}</span>
                    {s.customer_name && <span>{s.customer_name}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5">
                      {formatDateTime(s.created_at)}
                      {s.edited && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">Edited</span>}
                      <SaleStatusBadges sale={s} />
                    </p>
                    <span className="flex items-center gap-3">
                      <button type="button" onClick={() => setPaymentsSale(s)} className="text-xs text-primary" aria-label={`Payments for ${s.item_name}`}>Payments</button>
                      {!s.cancelled_at && (
                        <button type="button" onClick={() => setEditingSale(s)} className="text-xs flex items-center gap-1 text-primary" aria-label={`Edit sale of ${s.item_name}`}>
                          <Pencil size={12} /> Edit
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden sm:block border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Item</th>
                    <th className="text-left px-4 py-3 font-medium">Qty</th>
                    <th className="text-left px-4 py-3 font-medium">Unit Price</th>
                    <th className="text-left px-4 py-3 font-medium">Total</th>
                    <th className="text-left px-4 py-3 font-medium">Payment</th>
                    <th className="text-left px-4 py-3 font-medium">Customer</th>
                    <th className="text-left px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map(s => (
                    <tr key={s.id} className="border-t hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">{s.item_name}<span className="text-muted-foreground ml-1 text-xs capitalize">({s.item_type})</span></td>
                      <td className="px-4 py-3">{s.quantity}</td>
                      <td className="px-4 py-3">{formatKES(s.unit_price)}</td>
                      <td className="px-4 py-3 font-semibold">{formatKES(s.total_amount)}</td>
                      <td className="px-4 py-3">{PAYMENT_METHOD_LABELS[s.payment_method]}</td>
                      <td className="px-4 py-3">{s.customer_name || '-'}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {formatDateTime(s.created_at)}
                          {s.edited && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">Edited</span>}
                          <SaleStatusBadges sale={s} />
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => setPaymentsSale(s)} className="text-xs text-primary hover:underline mr-3" aria-label={`Payments for ${s.item_name}`}>
                          Payments
                        </button>
                        {!s.cancelled_at && (
                          <button type="button" onClick={() => setEditingSale(s)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline" aria-label={`Edit sale of ${s.item_name}`}>
                            <Pencil size={12} /> Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {sales.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">No sales recorded.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )
      )}

      {tab === 'balances' && (
        loading ? <div className="text-center py-10 text-muted-foreground">Loading…</div> : (() => {
          const b = balancesQuery.data
          const rows = b?.results ?? []
          return (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="border rounded-xl p-4 bg-card">
                  <p className="text-xs text-muted-foreground">Owed to you</p>
                  <p className="text-2xl font-semibold">{formatKES(b?.total_owed ?? 0)}</p>
                </div>
                <div className="border rounded-xl p-4 bg-card">
                  <p className="text-xs text-muted-foreground">Customers owing</p>
                  <p className="text-2xl font-semibold">{b?.owing_count ?? 0}</p>
                </div>
                <div className="border rounded-xl p-4 bg-card">
                  <p className="text-xs text-muted-foreground">Set aside, not collected</p>
                  <p className="text-2xl font-semibold">{b?.uncollected_count ?? 0}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                To sell on credit or installments, choose <Link to={`${basePath}/record-sale`} className="text-primary underline">Record Sale</Link> → "Credit or installments". Oldest first.
              </p>
              {rows.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground border rounded-xl">Nobody owes anything and nothing is waiting to be collected.</p>
              ) : (
                <ul className="space-y-2">
                  {rows.map(s => (
                    <li key={s.id} className="border rounded-xl p-4 bg-card flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex-1 min-w-[14rem]">
                        <p className="font-medium text-sm">{s.customer_name || s.customer_phone || 'Customer'}
                          {s.customer_name && s.customer_phone && <span className="text-muted-foreground font-normal"> · {s.customer_phone}</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">{s.item_name} × {s.quantity} · sold {formatDateTime(s.created_at)}</p>
                        <p className="text-xs text-muted-foreground">Paid {formatKES(s.amount_paid)} of {formatKES(s.total_amount)}
                          {s.payments.length > 0 && ` in ${s.payments.length} payment${s.payments.length === 1 ? '' : 's'}`}</p>
                        <div className="flex flex-wrap gap-1.5 mt-1"><SaleStatusBadges sale={s} /></div>
                      </div>
                      <p className="text-lg font-semibold tabular-nums">{Number(s.balance) > 0 ? formatKES(s.balance) : 'Paid up'}</p>
                      <button type="button" onClick={() => setPaymentsSale(s)} className="btn-modern btn-modern--primary text-sm"
                        aria-label={`Payments for ${s.item_name} by ${s.customer_name || s.customer_phone}`}>
                        {Number(s.balance) > 0 ? 'Add payment' : 'Mark collected'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })()
      )}

      {tab === 'scan-receipt' && <ScanReceiptPanel inventory={inventory} />}

      {tab === 'low-stock' && (() => {
        // Emptiest first: what you can't sell at all comes before what is merely running low.
        const low = inventory.filter(i => i.is_low_stock).sort((a, b) => a.stock_quantity - b.stock_quantity || a.name.localeCompare(b.name))
        return loading ? <div className="text-center py-10 text-muted-foreground">Loading…</div> : (
          <ul aria-label="Low stock items" className="space-y-2">
            {low.length === 0 && <li className="py-10 text-center text-sm text-muted-foreground">Nothing needs reordering. Every item is above its reorder level.</li>}
            {low.map(i => (
              <li key={`${i.item_type}-${i.id}`} className="border rounded-xl p-3 bg-card flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 min-w-[12rem]">
                  <p className="font-medium text-sm">{i.name}</p>
                  <p className="text-xs text-muted-foreground capitalize">{i.item_type}</p>
                </div>
                <p className={`text-sm font-semibold ${i.stock_quantity === 0 ? 'text-red-600' : 'text-amber-700'}`}>
                  {i.stock_quantity === 0 ? 'Out of stock' : `${i.stock_quantity} left`}
                </p>
                <p className="text-xs text-muted-foreground">reorder at {i.reorder_level}</p>
                <Link to={`${basePath}/add-stock`} aria-label={`Add stock for ${i.name}`} className="text-xs text-primary hover:underline">Add stock</Link>
              </li>
            ))}
          </ul>
        )
      })()}

      {paymentsSale && (
        <SalePaymentsModal
          sale={paymentsSale}
          onClose={() => setPaymentsSale(null)}
          onChanged={() => refresh()}  // balances, stock, revenue and the dashboard numbers may all have moved
        />
      )}

      {editingSale && (
        <EditSaleModal
          sale={editingSale}
          onClose={() => setEditingSale(null)}
          onSaved={() => {
            setEditingSale(null)
            refresh()  // the sale, the stock and the customer figures all changed
          }}
        />
      )}
    </div>
  )
}
