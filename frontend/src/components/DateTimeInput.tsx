import { useState } from 'react'
import DateInput, { type DateInputProps } from '@/components/DateInput'
import { cn } from '@/lib/utils'

type Props = Omit<DateInputProps, 'value' | 'onChange' | 'min' | 'max'> & {
  /** YYYY-MM-DDTHH:mm, or '': the same value an <input type="datetime-local"> holds. */
  value: string
  onChange: (e: { target: { value: string } }) => void
  /** YYYY-MM-DDTHH:mm; only the date part limits the calendar. */
  min?: string
  max?: string
  /** Accessible name for the time box, e.g. "Time of sale". */
  timeLabel?: string
}

/** A dd/mm/yyyy date field and a time box side by side, holding one datetime-local style value. */
export default function DateTimeInput({ value, onChange, min, max, timeLabel, className, wrapperClassName, required, disabled, ...rest }: Props) {
  const [date, time = ''] = value ? value.split('T') : ['', '']
  // What is in the time box, which may be half typed or cleared for retyping; only a full time is saved.
  const [timeText, setTimeText] = useState(time.slice(0, 5))
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    setTimeText(time.slice(0, 5))  // changed from outside (an edit form loading): show it
  }
  const emit = (d: string, t: string) => {
    const next = d ? `${d}T${(t || time || '09:00').slice(0, 5)}` : ''
    setShown(next)
    onChange({ target: { value: next } })
  }
  return (
    // flex-wrap: in a narrow column (half a phone screen) the time drops under the date instead of crushing it.
    <span className={cn('flex flex-wrap gap-2', wrapperClassName)}>
      <DateInput {...rest} className={className} wrapperClassName="flex-[1_1_10.5rem] min-w-0" required={required} disabled={disabled}
        value={date} min={min?.slice(0, 10)} max={max?.slice(0, 10)} onChange={e => emit(e.target.value, time)} />
      {/* Its own box with a set starting width: shared field classes such as input-field are full width and would crowd out the date. */}
      <span className="block flex-[0_0_9rem]">
      <input type="time" aria-label={timeLabel ?? 'Time'} className={cn(className, 'w-full')} required={required} disabled={disabled}
        value={timeText} onChange={e => {
          setTimeText(e.target.value)
          if (/^\d{2}:\d{2}/.test(e.target.value) && date) emit(date, e.target.value)
        }} />
      </span>
    </span>
  )
}
