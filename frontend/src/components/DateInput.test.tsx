import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import DateInput from './DateInput'
import DateTimeInput from './DateTimeInput'
import { formatDMY, parseDMY } from '@/lib/dateInput'

function Harness({ initial = '', min, max }: { initial?: string; min?: string; max?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <label htmlFor="d">Day</label>
      <DateInput id="d" value={value} min={min} max={max} onChange={e => setValue(e.target.value)} />
      <output data-testid="value">{value}</output>
    </>
  )
}

describe('dd/mm/yyyy helpers', () => {
  it('reads day first and rejects dates that do not exist', () => {
    expect(parseDMY('31/12/2026')).toBe('2026-12-31')
    expect(parseDMY('1/2/2026')).toBe('2026-02-01')
    expect(parseDMY('2026-02-01')).toBe('2026-02-01')
    expect(parseDMY('31/02/2026')).toBeNull()
    expect(parseDMY('12/31/2026')).toBeNull() // month 31: an American order typed by mistake
    expect(parseDMY('31/12')).toBeNull()
    expect(formatDMY('2026-12-31')).toBe('31/12/2026')
    expect(formatDMY('2026-12-31T09:30')).toBe('31/12/2026')
  })
})

describe('DateInput', () => {
  it('shows the stored date day first and saves what is typed as YYYY-MM-DD', async () => {
    render(<Harness initial="2026-03-05" />)
    const day = screen.getByLabelText('Day')
    expect(day).toHaveValue('05/03/2026')
    await userEvent.clear(day)
    expect(screen.getByTestId('value')).toHaveTextContent('')
    await userEvent.type(day, '31122026')            // the slashes fill themselves in
    expect(day).toHaveValue('31/12/2026')
    expect(screen.getByTestId('value')).toHaveTextContent('2026-12-31')
  })

  it('typing the slashes yourself works too', async () => {
    render(<Harness />)
    await userEvent.type(screen.getByLabelText('Day'), '01/10/2026')
    expect(screen.getByLabelText('Day')).toHaveValue('01/10/2026')
    expect(screen.getByTestId('value')).toHaveTextContent('2026-10-01')
  })

  it('an unfinished or impossible date blocks the form, and so does one outside the limits', async () => {
    render(<Harness min="2026-10-01" max="2026-12-31" />)
    const day = screen.getByLabelText('Day')
    await userEvent.type(day, '31/02/2026')
    expect(day).toBeInvalid()
    expect(screen.getByTestId('value')).toHaveTextContent('')
    await userEvent.clear(day)
    await userEvent.type(day, '30/09/2026')
    expect(day).toBeInvalid()
    expect((day as HTMLInputElement).validationMessage).toMatch(/01\/10\/2026 or later/)
    await userEvent.clear(day)
    await userEvent.type(day, '15/11/2026')
    expect(day).toBeValid()
  })

  it('has a calendar button', () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: /open calendar/i })).toBeInTheDocument()
  })
})

describe('DateTimeInput', () => {
  function TimeHarness() {
    const [value, setValue] = useState('2026-10-01T12:00')
    return (
      <>
        <label htmlFor="w">When</label>
        <DateTimeInput id="w" value={value} onChange={e => setValue(e.target.value)} />
        <output data-testid="value">{value}</output>
      </>
    )
  }

  it('keeps a cleared time box empty while a new time is typed', async () => {
    render(<TimeHarness />)
    expect(screen.getByLabelText('When')).toHaveValue('01/10/2026')
    const time = screen.getByLabelText(/^time$/i)
    await userEvent.clear(time)
    expect(time).toHaveValue('')
    await userEvent.type(time, '15:30')
    expect(screen.getByTestId('value')).toHaveTextContent('2026-10-01T15:30')
  })
})
