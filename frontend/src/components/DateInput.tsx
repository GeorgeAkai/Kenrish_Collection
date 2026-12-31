import { useRef, useState, type InputHTMLAttributes } from 'react'
import { CalendarDays } from 'lucide-react'
import { useOptionalLanguage } from '@/contexts/LanguageContext'
import { cn } from '@/lib/utils'
import { formatDMY, parseDMY } from '@/lib/dateInput'

type Base = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'defaultValue'>

export type DateInputProps = Base & {
  /** The date as YYYY-MM-DD, or '' for none: the same value an <input type="date"> holds. */
  value: string
  /** Called with YYYY-MM-DD once the typed date is complete and real, or '' when cleared. */
  onChange: (e: { target: { value: string } }) => void
  /** YYYY-MM-DD */
  min?: string
  /** YYYY-MM-DD */
  max?: string
  /** Classes for the wrapper, e.g. a fixed width in a filter bar. */
  wrapperClassName?: string
}

/**
 * A date field that always reads and accepts dd/mm/yyyy, whatever language the browser is set to
 * (a plain <input type="date"> follows the computer's locale, so US-English machines show mm/dd/yyyy).
 * Typing 31122026 fills in the slashes; the calendar button opens the browser's own date picker.
 */
export default function DateInput({ value, onChange, min, max, className, wrapperClassName, disabled, ...rest }: DateInputProps) {
  const i18n = useOptionalLanguage()
  const say = (key: string, fallback: string, vars?: Record<string, string>) => {
    const text = i18n?.t(key, vars)
    return text && text !== key ? text : fallback.replace(/\{(\w+)\}/g, (_, k) => vars?.[k] ?? '')
  }
  const [text, setText] = useState(() => formatDMY(value))
  const [shown, setShown] = useState(value)
  const picker = useRef<HTMLInputElement>(null)

  // The value changed from outside (form reset, the calendar, an edit form loading): show it.
  if (value !== shown) {
    setShown(value)
    if (parseDMY(text) !== value) setText(formatDMY(value))
  }

  function problem(raw: string): string {
    if (!raw) return ''
    const iso = parseDMY(raw)
    if (!iso) return say('date.invalid', 'Enter the date as dd/mm/yyyy, e.g. 31/12/2026.')
    if (min && iso < min) return say('date.tooEarly', 'Pick {date} or later.', { date: formatDMY(min) })
    if (max && iso > max) return say('date.tooLate', 'Pick {date} or earlier.', { date: formatDMY(max) })
    return ''
  }

  function type(raw: string) {
    // Typing the slash yourself right after one was filled in doesn't double it.
    let next = raw.replace(/[^\d/.-]/g, '').replace(/\/{2,}/g, '/').slice(0, 10)
    // Typing forwards fills in the slashes: 31 -> 31/, 31/12 -> 31/12/.
    if (next.length > text.length && /^(\d{2}|\d{1,2}\/\d{2})$/.test(next)) next += '/'
    setText(next)
    const iso = parseDMY(next)
    if (iso !== null && iso !== value) { setShown(iso); onChange({ target: { value: iso } }) }
    if (!next && value) { setShown(''); onChange({ target: { value: '' } }) }
  }

  function openCalendar() {
    const el = picker.current
    if (!el) return
    try { el.showPicker() } catch { el.focus(); el.click() }
  }

  const error = problem(text)
  return (
    <span className={cn('relative block', wrapperClassName)}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={rest.placeholder ?? 'dd/mm/yyyy'}
        disabled={disabled}
        className={className}
        // Room for the calendar button; inline so shared field classes (input-field's px-4) can't override it.
        style={{ ...rest.style, paddingRight: '2.5rem' }}
        value={text}
        onChange={e => type(e.target.value)}
        aria-invalid={error ? true : rest['aria-invalid']}
        ref={el => el?.setCustomValidity(error)}
      />
      <button type="button" tabIndex={-1} disabled={disabled} onClick={openCalendar}
        aria-label={say('date.openCalendar', 'Open calendar')}
        className="absolute right-1 top-1/2 -translate-y-1/2 grid place-items-center h-8 w-8 rounded text-muted-foreground hover:text-foreground disabled:opacity-50">
        <CalendarDays size={16} aria-hidden />
      </button>
      {/* The browser's own picker, kept invisible under the field so it opens in the right place. */}
      <input ref={picker} type="date" tabIndex={-1} aria-hidden className="absolute inset-0 opacity-0 pointer-events-none"
        value={value} min={min} max={max} disabled={disabled}
        onChange={e => { setShown(e.target.value); setText(formatDMY(e.target.value)); onChange({ target: { value: e.target.value } }) }} />
    </span>
  )
}
