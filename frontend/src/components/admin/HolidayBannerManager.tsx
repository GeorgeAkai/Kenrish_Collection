import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { CalendarDays, Moon, Plus, Sparkles } from 'lucide-react'
import api from '@/lib/axios'
import { useAdminQuery, useInvalidateAdmin } from '@/lib/adminQuery'
import { nairobiDateKey } from '@/lib/utils'
import { BANNER_THEMES, BANNER_THEME_KEYS } from '@/lib/bannerThemes'
import { HOLIDAY_TEMPLATES, nextOccurrence, formatDay, formatRange, type HolidayRegion } from '@/lib/holidays'
import type { HolidayBanner } from '@/lib/types'
import { HolidayBannerView } from '@/components/HolidayBanner'
import ModalShell from '@/components/admin/ModalShell'
import FileDropZone from '@/components/admin/FileDropZone'
import InlineConfirm from '@/components/InlineConfirm'
import { useConfirm } from '@/hooks/useConfirm'
import DateInput from '@/components/DateInput'

interface Form {
  template: string
  theme: string
  title: string
  message: string
  link_label: string
  link_url: string
  start_date: string
  end_date: string
  is_active: boolean
}

interface Editing { id?: number; form: Form; image: string | null; templateName?: string; estimated?: boolean }

type Status = 'live' | 'scheduled' | 'ended' | 'off'
function statusOf(b: Pick<HolidayBanner, 'is_active' | 'start_date' | 'end_date'>, today: string): Status {
  if (!b.is_active) return 'off'
  if (b.end_date < today) return 'ended'
  return b.start_date > today ? 'scheduled' : 'live'
}
const STATUS_STYLE: Record<Status, { label: string; cls: string }> = {
  live: { label: 'Showing now', cls: 'bg-success/15 text-success' },
  scheduled: { label: 'Scheduled', cls: 'bg-primary/10 text-primary' },
  ended: { label: 'Ended', cls: 'bg-muted text-muted-foreground' },
  off: { label: 'Turned off', cls: 'bg-muted text-muted-foreground' },
}

const inputCls = 'w-full border border-border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring'

/** Admin → Offers: schedule the festive banner shown above the home-page hero. */
export default function HolidayBannerManager() {
  const today = nairobiDateKey()
  const list = useAdminQuery<HolidayBanner[]>('/admin/holiday-banners/')
  const banners = list.data ?? []
  const refresh = useInvalidateAdmin()
  const del = useConfirm<number>()
  const [region, setRegion] = useState<'all' | HolidayRegion>('all')
  const [editing, setEditing] = useState<Editing | null>(null)

  // Upcoming holidays first, so the next one to prepare for is always top-left.
  const templates = useMemo(() => HOLIDAY_TEMPLATES
    .map(tpl => ({ tpl, next: nextOccurrence(tpl, today) }))
    .filter(x => region === 'all' || x.tpl.region === region)
    .sort((a, b) => (a.next?.date ?? '9999').localeCompare(b.next?.date ?? '9999')),
  [today, region])

  // Banners still to come or running, then the past ones.
  const shown = [...banners].sort((a, b) => {
    const rank = (x: HolidayBanner) => (x.end_date < today ? 1 : 0)
    return rank(a) - rank(b) || (rank(a) ? b.start_date.localeCompare(a.start_date) : a.start_date.localeCompare(b.start_date))
  })

  function openTemplate(key: string) {
    const tpl = HOLIDAY_TEMPLATES.find(x => x.key === key)!
    const next = nextOccurrence(tpl, today)
    setEditing({
      templateName: tpl.name, estimated: tpl.estimated, image: null,
      form: {
        template: tpl.key, theme: tpl.theme, title: tpl.title, message: tpl.message,
        link_label: tpl.linkLabel, link_url: tpl.linkUrl,
        start_date: next?.start ?? today, end_date: next?.end ?? today, is_active: true,
      },
    })
  }

  function openCustom() {
    setEditing({
      image: null,
      form: { template: '', theme: 'celebration', title: '', message: '', link_label: '', link_url: '',
        start_date: today, end_date: today, is_active: true },
    })
  }

  function openExisting(b: HolidayBanner) {
    const tpl = HOLIDAY_TEMPLATES.find(x => x.key === b.template)
    setEditing({
      id: b.id, image: b.image, templateName: tpl?.name, estimated: tpl?.estimated,
      form: { template: b.template, theme: b.theme, title: b.title, message: b.message, link_label: b.link_label,
        link_url: b.link_url, start_date: b.start_date, end_date: b.end_date, is_active: b.is_active },
    })
  }

  async function toggle(b: HolidayBanner) {
    await api.patch(`/admin/holiday-banners/${b.id}/`, { is_active: !b.is_active })
    refresh()
  }

  async function remove(id: number) {
    del.cancel()
    await api.delete(`/admin/holiday-banners/${id}/`)
    refresh()
  }

  return (
    <section className="mb-10">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-semibold">Holiday banner</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Shows just above the hero on the home page for the dates you choose. Pick a holiday below and it is set for that week.
          </p>
        </div>
        <button onClick={openCustom}
          className="inline-flex items-center gap-1.5 border border-border px-4 py-2 rounded-md text-sm font-medium hover:bg-muted">
          <Plus size={15} /> Custom banner
        </button>
      </div>

      {/* ── Scheduled banners ── */}
      {list.isPending ? (
        <p className="text-sm text-muted-foreground py-4">Loading…</p>
      ) : shown.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
          {shown.map(b => {
            const st = STATUS_STYLE[statusOf(b, today)]
            return (
              <div key={b.id} className="border border-border rounded-xl p-3 bg-card">
                <HolidayBannerView banner={b} variant="card" />
                <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                  <div className="flex items-center gap-2 text-sm">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${st.cls}`}>{st.label}</span>
                    <span className="text-muted-foreground inline-flex items-center gap-1">
                      <CalendarDays size={13} /> {formatDay(b.start_date)} to {formatDay(b.end_date)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {del.isAsking(b.id) ? (
                      <InlineConfirm onConfirm={() => remove(b.id)} onCancel={del.cancel} />
                    ) : <>
                      <button onClick={() => openExisting(b)} className="text-xs px-3 py-1.5 border border-border rounded hover:bg-muted">Edit</button>
                      <button onClick={() => toggle(b)} className="text-xs px-3 py-1.5 border border-border rounded hover:bg-muted">
                        {b.is_active ? 'Turn off' : 'Turn on'}
                      </button>
                      <button onClick={() => del.ask(b.id)} className="text-xs px-3 py-1.5 border border-border rounded text-red-500 hover:bg-red-50">Delete</button>
                    </>}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Templates ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="font-semibold inline-flex items-center gap-1.5"><Sparkles size={16} className="text-primary" /> Holiday templates</h3>
        <div className="flex gap-1.5" role="group" aria-label="Filter templates">
          {(['all', 'kenya', 'global'] as const).map(r => (
            <button key={r} onClick={() => setRegion(r)} aria-pressed={region === r}
              className={`px-3 py-1 rounded-full text-xs font-medium border ${region === r ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'}`}>
              {r === 'all' ? 'All' : r === 'kenya' ? 'Kenya' : 'Global'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {templates.map(({ tpl, next }) => {
          const booked = next && banners.some(b => b.template === tpl.key && b.end_date >= next.start && b.start_date <= next.end)
          return (
            <button key={tpl.key} type="button" onClick={() => openTemplate(tpl.key)}
              className="group text-left border border-border rounded-xl p-2.5 bg-card hover:border-primary hover:shadow-md transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <HolidayBannerView variant="card" banner={{
                theme: tpl.theme, title: tpl.title, message: tpl.message, link_label: tpl.linkLabel, link_url: tpl.linkUrl, image: null,
              }} />
              <div className="px-1 pt-2.5 pb-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{tpl.name}</span>
                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{tpl.region === 'kenya' ? 'Kenya' : 'Global'}</span>
                </div>
                {next ? (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {formatDay(next.date)}{tpl.estimated && <span title="Moon-based: confirm the date once it is announced"> (expected)</span>}
                    {' · '}runs {formatRange(next.start, next.end)}
                  </p>
                ) : <p className="text-xs text-muted-foreground mt-0.5">Choose the dates yourself</p>}
                <p className={`text-xs font-medium mt-1.5 ${booked ? 'text-success' : 'text-primary group-hover:underline'}`}>
                  {booked ? '✓ Already scheduled' : 'Use this banner →'}
                </p>
              </div>
            </button>
          )
        })}
      </div>

      {editing && (
        <BannerEditor editing={editing} banners={banners} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh() }} />
      )}
    </section>
  )
}

function BannerEditor({ editing, banners, onClose, onSaved }: {
  editing: Editing
  banners: HolidayBanner[]
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(editing.form)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [keptImage, setKeptImage] = useState(editing.image)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }))

  const fileUrl = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : null), [imageFile])
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl) }, [fileUrl])
  const preview = fileUrl ?? keptImage

  const overlaps = banners.filter(b => b.id !== editing.id && b.is_active && form.is_active
    && b.start_date <= form.end_date && b.end_date >= form.start_date)

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setErrors({})
    const fd = new FormData()
    Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)))
    if (imageFile) fd.append('image', imageFile)
    else if (editing.image && !keptImage) fd.append('remove_image', 'true')
    try {
      const opts = { headers: { 'Content-Type': 'multipart/form-data' } }
      if (editing.id) await api.patch(`/admin/holiday-banners/${editing.id}/`, fd, opts)
      else await api.post('/admin/holiday-banners/', fd, opts)
      onSaved()
    } catch (err) {
      const data = isAxiosError(err) ? err.response?.data : null
      if (data && typeof data === 'object') {
        setErrors(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)])))
      } else setErrors({ non_field_errors: 'Could not save the banner. Check your connection and try again.' })
    } finally {
      setSaving(false)
    }
  }

  const err = (k: string) => errors[k] && <p className="text-xs text-red-600 mt-1">{errors[k]}</p>
  const validRange = form.start_date && form.end_date && form.end_date >= form.start_date

  return (
    <ModalShell onClose={onClose}
      title={editing.id ? 'Edit holiday banner' : editing.templateName ? `${editing.templateName} banner` : 'Custom banner'}
      subtitle="This is exactly how it will look above the home-page hero.">
      <form onSubmit={save} className="space-y-4">
        <div className="rounded-xl overflow-hidden border border-border">
          <HolidayBannerView banner={{ ...form, image: preview ?? null }} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium mb-1" htmlFor="hb-title">Headline <span className="text-danger" aria-hidden="true">*</span></label>
            <input id="hb-title" required maxLength={80} className={inputCls} value={form.title} onChange={e => set('title', e.target.value)} placeholder="Happy New Year" />
            {err('title')}
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium mb-1" htmlFor="hb-message">Message</label>
            <textarea id="hb-message" rows={2} maxLength={200} className={inputCls} value={form.message} onChange={e => set('message', e.target.value)} />
            {err('message')}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1" htmlFor="hb-start">Show from <span className="text-danger" aria-hidden="true">*</span></label>
            <DateInput id="hb-start" required className={inputCls} value={form.start_date} onChange={e => set('start_date', e.target.value)} />
            {err('start_date')}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1" htmlFor="hb-end">Until (last day) <span className="text-danger" aria-hidden="true">*</span></label>
            <DateInput id="hb-end" required min={form.start_date} className={inputCls} value={form.end_date} onChange={e => set('end_date', e.target.value)} />
            {err('end_date')}
          </div>
          {editing.estimated && (
            <p className="sm:col-span-2 text-xs text-muted-foreground inline-flex items-start gap-1.5 -mt-2">
              <Moon size={13} className="mt-0.5 shrink-0" /> This holiday follows the moon. The date is the expected one; adjust it if the official date differs.
            </p>
          )}
          <div>
            <label className="block text-sm font-medium mb-1" htmlFor="hb-theme">Style</label>
            <select id="hb-theme" className={inputCls} value={form.theme} onChange={e => set('theme', e.target.value)}>
              {BANNER_THEME_KEYS.map(k => <option key={k} value={k}>{BANNER_THEMES[k].label}</option>)}
            </select>
            {err('theme')}
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm font-medium pb-2">
              <input type="checkbox" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} className="w-4 h-4 accent-primary" />
              Banner is on
            </label>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1" htmlFor="hb-link-label">Button text</label>
            <input id="hb-link-label" maxLength={40} className={inputCls} value={form.link_label} onChange={e => set('link_label', e.target.value)} placeholder="See offers" />
            {err('link_label')}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1" htmlFor="hb-link-url">Button goes to</label>
            <input id="hb-link-url" maxLength={200} className={inputCls} value={form.link_url} onChange={e => set('link_url', e.target.value)} placeholder="/offers" />
            {err('link_url')}
          </div>
          <p className="sm:col-span-2 text-xs text-muted-foreground -mt-2">Leave the button text empty for no button. Use a page here, like /offers or /reservation.</p>

          <div className="sm:col-span-2">
            <span className="block text-sm font-medium mb-1.5">Background photo (optional)</span>
            {keptImage && !imageFile ? (
              <div className="flex items-center gap-3">
                <img src={keptImage} alt="" className="h-14 w-24 object-cover rounded-md border border-border" />
                <button type="button" onClick={() => setKeptImage(null)} className="text-xs px-3 py-1.5 border border-border rounded text-red-500 hover:bg-red-50">Remove photo</button>
              </div>
            ) : <FileDropZone file={imageFile} onFileChange={setImageFile} />}
            <p className="text-xs text-muted-foreground mt-1">A photo replaces the themed background; the text turns white so it stays readable.</p>
            {err('image')}
          </div>
        </div>

        {overlaps.length > 0 && (
          <p className="text-sm rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3 py-2">
            These dates overlap “{overlaps[0].title}” ({formatRange(overlaps[0].start_date, overlaps[0].end_date)}). Only one banner shows at a time: the one that starts later.
          </p>
        )}
        {errors.non_field_errors && <p className="text-sm text-red-600">{errors.non_field_errors}</p>}

        <div className="flex gap-3 pt-1">
          <button type="submit" disabled={saving}
            className="flex-1 bg-primary text-primary-foreground rounded-md py-2.5 text-sm font-semibold hover:bg-primary/90 disabled:opacity-60">
            {saving ? 'Saving…' : validRange ? `Save · shows ${formatRange(form.start_date, form.end_date)}` : 'Save banner'}
          </button>
          <button type="button" onClick={onClose} className="px-5 border border-border rounded-md text-sm hover:bg-muted">Cancel</button>
        </div>
      </form>
    </ModalShell>
  )
}
