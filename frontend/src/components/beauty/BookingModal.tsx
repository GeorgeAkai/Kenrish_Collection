import { nairobiDateKey } from '@/lib/utils'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, CalendarDays } from 'lucide-react'
import api from '@/lib/axios'
import Alert from '@/components/notifications/Alert'
import { useAuth } from '@/contexts/AuthContext'
import { useReturnState } from '@/lib/loginRedirect'
import type { Service } from '@/lib/types'
import { useLanguage } from '@/contexts/LanguageContext'
import DateInput from '@/components/DateInput'

interface FormSlot {
  time: string
  available: boolean
  remaining?: number
}

function formatSlotTime(t: string) {
  const [h, m] = t.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${m.toString().padStart(2, '0')} ${suffix}`
}

/**
 * Beauty storefront's booking flow: service -> date -> slot -> confirm.
 * Wired to the existing, unchanged reservation endpoints (same ones
 * ReservationPage.tsx uses) -- only the shell is new.
 */
export default function BookingModal({
  services,
  initialServiceId,
  initialDate,
  initialTime,
  onClose,
  onBooked,
}: {
  services: Service[]
  initialServiceId?: number
  /** YYYY-MM-DD: preset from "Today's openings". */
  initialDate?: string
  /** HH:MM: preset from "Today's openings". */
  initialTime?: string
  onClose: () => void
  onBooked?: () => void
}) {
  const { isAuthenticated } = useAuth()
  const { t } = useLanguage()
  const navigate = useNavigate()
  const back = useReturnState()

  const [form, setForm] = useState({
    service: initialServiceId ? String(initialServiceId) : '',
    reservation_date: initialDate ?? '',
    reservation_time: initialTime ?? '',
    notes: '',
  })
  const [slots, setSlots] = useState<FormSlot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // A slot someone else booked between loading the times and pressing Confirm.
  const [taken, setTaken] = useState<string | null>(null)
  const [slotsVersion, setSlotsVersion] = useState(0)
  const [success, setSuccess] = useState(false)

  useEffect(() => {
    if (!isAuthenticated) { navigate('/login', { state: back }); onClose() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!form.reservation_date) { setSlots([]); return }
    setSlotsLoading(true)
    const params = new URLSearchParams({ date: form.reservation_date })
    if (form.service) params.set('service', form.service)
    api.get<FormSlot[]>(`/reservations/available-slots/?${params}`)
      .then(r => setSlots(r.data))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false))
  }, [form.service, form.reservation_date, slotsVersion])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!form.reservation_time) { setError(t('booking.pickTime')); return }
    setSaving(true); setError(''); setTaken(null)
    try {
      await api.post('/reservations/', form)
      setSuccess(true)
      onBooked?.()
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? ''
      if (/fully booked|taken|no longer available/i.test(detail)) {
        setTaken(form.reservation_time)
        setForm(f => ({ ...f, reservation_time: '' }))
        setSlotsVersion(v => v + 1)
      } else {
        setError(detail || t('booking.failed'))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-[70] sm:p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="booking-title">
      <div className="bg-card rounded-t-3xl sm:rounded-2xl shadow-pop w-full sm:max-w-md max-h-[92vh] flex flex-col pb-safe">
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <h3 id="booking-title" className="text-base font-semibold" style={{ fontFamily: 'var(--font-display, inherit)' }}>
            {success ? t('booking.requested') : t('common.bookAppointment')}
          </h3>
          <button onClick={onClose} aria-label={t('order.close')} className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-muted transition-colors">
            <X size={16} />
          </button>
        </div>

        {success ? (
          <div className="p-6 text-center">
            <CalendarDays size={32} className="mx-auto mb-3 text-primary" />
            <p className="text-sm text-foreground mb-1">{t('booking.sent')}</p>
            <p className="text-xs text-muted-foreground mb-5">{t('booking.sentBody')}</p>
            <button onClick={onClose} className="btn-primary w-full">{t('booking.done')}</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
            <div>
              <label htmlFor="booking-service" className="block text-sm font-medium mb-1">{t('booking.service')} <span className="font-normal text-muted-foreground">{t('profile.optional')}</span></label>
              <select
                id="booking-service"
                className="input-field"
                value={form.service}
                onChange={e => setForm(f => ({ ...f, service: e.target.value, reservation_time: '' }))}
              >
                <option value="">{t('booking.anyService')}</option>
                {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="booking-date" className="block text-sm font-medium mb-1">{t('booking.date')} <span className="text-danger" aria-hidden="true">*</span></label>
              <DateInput
                id="booking-date"
                required
                min={nairobiDateKey()}
                className="input-field"
                value={form.reservation_date}
                onChange={e => setForm(f => ({ ...f, reservation_date: e.target.value, reservation_time: '' }))}
              />
            </div>

            <div>
              <p id="booking-time-label" className="block text-sm font-medium mb-2">{t('booking.time')} <span className="text-danger" aria-hidden="true">*</span></p>
              {!form.reservation_date ? (
                <p className="text-sm text-muted-foreground py-2">{t('booking.dateFirst')}</p>
              ) : slotsLoading ? (
                <p className="text-sm text-muted-foreground py-2">{t('common.loading')}</p>
              ) : slots.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">{t('booking.noSlots')}</p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5" role="group" aria-labelledby="booking-time-label">
                  {slots.map(slot => {
                    const isSelected = form.reservation_time === slot.time
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        disabled={!slot.available}
                        onClick={() => setForm(f => ({ ...f, reservation_time: slot.time }))}
                        aria-pressed={isSelected}
                        aria-label={slot.available ? formatSlotTime(slot.time) : t('booking.slotTaken', { time: formatSlotTime(slot.time) })}
                        className={`h-10 px-1 rounded-md text-xs font-medium transition-all border
                          ${isSelected
                            ? 'bg-primary text-primary-foreground border-primary shadow-md'
                            : slot.available
                              ? 'bg-[var(--success-tint,theme(colors.green.50))] border-border text-[var(--success,theme(colors.green.700))] hover:opacity-80'
                              : 'bg-muted/40 border-border text-muted-foreground line-through cursor-not-allowed opacity-50'
                          }`}
                      >
                        {formatSlotTime(slot.time)}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="booking-notes" className="block text-sm font-medium mb-1">{t('booking.notes')} <span className="font-normal text-muted-foreground">{t('profile.optional')}</span></label>
              <textarea
                id="booking-notes"
                rows={2}
                className="input-field resize-none"
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              />
            </div>

            {taken && (() => {
              const free = slots.filter(sl => sl.available)
              const next = [...free.filter(sl => sl.time > taken), ...free.filter(sl => sl.time < taken)].slice(0, 3)
              return (
                <Alert tone="warning" title={t('booking.justTaken')}
                  actions={next.map(sl => (
                    <button key={sl.time} type="button"
                      onClick={() => { setForm(f => ({ ...f, reservation_time: sl.time })); setTaken(null) }}
                      className="h-9 px-4 rounded-full border border-border-control bg-card text-[13px] font-semibold hover:bg-secondary">
                      {formatSlotTime(sl.time)}
                    </button>
                  ))}>
                  {t('booking.slotTakenBody', { time: formatSlotTime(taken) })}{' '}
                  {next.length ? t('booking.nextFree') : t('booking.noOtherFree')}
                </Alert>
              )
            })()}

            {error && <p role="alert" className="text-sm text-danger">{error}</p>}

            <button type="submit" disabled={saving} className="btn-primary w-full disabled:opacity-60">
              {saving ? t('booking.booking') : t('booking.confirm')}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
