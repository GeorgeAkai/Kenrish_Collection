import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { useAdminQuery } from '@/lib/adminQuery'
import { formatDate, formatKESWhole } from '@/lib/utils'

export interface CreditSummary {
  sold: string
  paid: string
  unpaid: string
  unpaid_sales: number
  unpaid_nothing_paid: number
  total_owed: string
  debtors: Debtor[]
}

interface Debtor {
  /** 'customer:12', or null for a sale with no customer record */
  ref: string | null
  name: string
  phone: string
  owed: string
  sales: number
  /** YYYY-MM-DD of their oldest unpaid sale */
  oldest: string
  items: string[]
}

const SHOWN = 8

function daysAgo(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const today = new Date()
  const days = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(y, m - 1, d)) / 86400000)
  return days <= 0 ? 'today' : days === 1 ? '1 day' : `${days} days`
}

/**
 * Product sales paid in full vs still owed (credit and installments): totals for the period, and everyone
 * who still owes money, oldest debt first, whenever they bought.
 */
export default function CreditTracker({ period, shop, panel, heading }: {
  period: string
  shop?: 'beauty' | 'fashion'
  panel: string
  heading: string
}) {
  const q = useAdminQuery<CreditSummary>('/admin/analytics/credit/', { params: shop ? { period, shop } : { period } })
  const c = q.data
  const balancesLink = shop ? `/admin/${shop}/inventory/balances` : '/admin/inventory/balances'

  if (!c) return (
    <section aria-label="Paid vs unpaid" className={panel}>
      <h3 className={heading}>Paid vs unpaid</h3>
      <p className="text-sm text-muted-foreground">{q.isError ? 'Couldn’t load payment figures.' : 'Loading…'}</p>
    </section>
  )

  const sold = Number(c.sold), paid = Number(c.paid), unpaid = Number(c.unpaid)
  const paidPct = sold > 0 ? Math.round((paid / sold) * 100) : 100

  return (
    <section aria-label="Paid vs unpaid" className={panel}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 className={heading.replace('mb-4', '')}>Paid vs unpaid</h3>
        <Link to={balancesLink} className="text-sm text-primary hover:underline">Credit &amp; Installments →</Link>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Figure label="Sold" value={formatKESWhole(sold)} sub="product sales this period" />
        <Figure label="Paid" value={formatKESWhole(paid)} sub={`${paidPct}% of sales`} tone="up" />
        <Figure label="Unpaid" value={formatKESWhole(unpaid)}
          sub={c.unpaid_sales ? `${c.unpaid_sales} sale${c.unpaid_sales === 1 ? '' : 's'}${c.unpaid_nothing_paid ? `, ${c.unpaid_nothing_paid} with nothing paid` : ''}` : 'none'}
          tone={unpaid > 0 ? 'down' : undefined} />
      </div>

      {sold > 0 && (
        <div className="mt-4" role="img" aria-label={`${paidPct}% paid, ${100 - paidPct}% unpaid`}>
          <div className="h-2.5 rounded-full bg-danger/25 overflow-hidden">
            <div className="h-full bg-success rounded-full" style={{ width: `${paidPct}%` }} />
          </div>
        </div>
      )}

      <div className="mt-6">
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <h4 className="font-semibold text-sm">Who still owes</h4>
          {c.debtors.length > 0 && (
            <p className="text-sm tabular-nums"><span className="text-muted-foreground">Total owed </span><strong>{formatKESWhole(c.total_owed)}</strong></p>
          )}
        </div>
        {c.debtors.length === 0 ? (
          <p className="text-sm text-success flex items-center gap-1.5"><CheckCircle2 size={15} /> Everyone has paid in full.</p>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {c.debtors.slice(0, SHOWN).map((d, i) => {
                const who = (
                  <>
                    <span className="font-medium">{d.name}</span>
                    <span className="block text-xs text-muted-foreground truncate">
                      {d.items.slice(0, 2).join(', ')}{d.items.length > 2 ? ` +${d.items.length - 2} more` : ''}
                      {' · '}oldest {formatDate(d.oldest)} ({daysAgo(d.oldest)})
                    </span>
                  </>
                )
                return (
                  <li key={d.ref ?? `${d.name}-${i}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                    {d.ref
                      ? <Link to={`/admin/customers/${d.ref.replace(':', '/')}`} className="min-w-0 hover:underline">{who}</Link>
                      : <span className="min-w-0">{who}</span>}
                    <span className="shrink-0 text-right">
                      <span className="font-semibold tabular-nums text-danger">{formatKESWhole(d.owed)}</span>
                      {d.phone && <a href={`tel:${d.phone}`} className="block text-xs text-primary hover:underline">{d.phone}</a>}
                    </span>
                  </li>
                )
              })}
            </ul>
            {c.debtors.length > SHOWN && (
              <Link to={balancesLink} className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">
                <AlertCircle size={14} /> {c.debtors.length - SHOWN} more owe money. See them all
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'up' | 'down' }) {
  return (
    <div className="rounded-xl border border-border p-3 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg lg:text-xl font-semibold tabular-nums truncate ${tone === 'up' ? 'text-success' : tone === 'down' ? 'text-danger' : ''}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground leading-snug">{sub}</p>
    </div>
  )
}
