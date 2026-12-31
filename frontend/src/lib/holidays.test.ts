import { describe, expect, it } from 'vitest'
import { HOLIDAY_TEMPLATES, easterSunday, nextOccurrence, nthWeekday, formatRange } from './holidays'
import { BANNER_THEMES } from './bannerThemes'

const tpl = (key: string) => HOLIDAY_TEMPLATES.find(t => t.key === key)!

describe('holiday dates', () => {
  it('computes Western Easter Sunday', () => {
    expect(easterSunday(2026)).toBe('2026-04-05')
    expect(easterSunday(2027)).toBe('2027-03-28')
    expect(easterSunday(2028)).toBe('2028-04-16')
  })

  it('finds the n-th weekday of a month (Mother\'s Day, Father\'s Day, Black Friday)', () => {
    expect(nthWeekday(2027, 5, 0, 2)).toBe('2027-05-09')
    expect(nthWeekday(2027, 6, 0, 3)).toBe('2027-06-20')
    expect(nextOccurrence(tpl('black-friday'), '2027-01-01')!.date).toBe('2027-11-26')
  })

  it('sets a template to run the week around the holiday, 3 days either side', () => {
    expect(nextOccurrence(tpl('jamhuri-day'), '2027-06-01')).toEqual({ date: '2027-12-12', start: '2027-12-09', end: '2027-12-15' })
  })

  it('crosses the year for New Year and keeps a running week until it ends', () => {
    // 30 Dec 2026: the coming New Year, not the one just past
    expect(nextOccurrence(tpl('new-year'), '2026-12-30')).toEqual({ date: '2027-01-01', start: '2026-12-29', end: '2027-01-04' })
    // 27 Dec: Christmas week (22-28 Dec) is still running, so it is still the one offered
    expect(nextOccurrence(tpl('christmas'), '2026-12-27')!.date).toBe('2026-12-25')
    expect(nextOccurrence(tpl('christmas'), '2026-12-29')!.date).toBe('2027-12-25')
  })

  it('uses the expected dates for moon-based holidays', () => {
    expect(nextOccurrence(tpl('eid-al-fitr'), '2026-12-30')!.date).toBe('2027-03-10')
    expect(tpl('eid-al-fitr').estimated).toBe(true)
  })

  it('covers every Kenyan public holiday and the main global ones, each with a real theme', () => {
    const keys = HOLIDAY_TEMPLATES.map(t => t.key)
    for (const k of ['new-year', 'easter', 'labour-day', 'madaraka-day', 'mazingira-day', 'mashujaa-day', 'jamhuri-day',
      'christmas', 'boxing-day', 'eid-al-fitr', 'valentines', 'mothers-day', 'black-friday']) expect(keys).toContain(k)
    expect(new Set(keys).size).toBe(keys.length)
    for (const t of HOLIDAY_TEMPLATES) expect(BANNER_THEMES[t.theme]).toBeDefined()
  })

  it('formats a run as "29 Dec – 4 Jan"', () => {
    expect(formatRange('2026-12-29', '2027-01-04')).toBe('29 Dec – 4 Jan')
  })
})
