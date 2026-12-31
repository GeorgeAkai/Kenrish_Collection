/**
 * Holiday banner templates: Kenyan public holidays plus global days worth celebrating in a salon.
 * Every date here is a plain "YYYY-MM-DD" calendar day; arithmetic runs in UTC so no timezone can shift it.
 */
import type { BannerThemeKey } from '@/lib/bannerThemes'

export type HolidayRegion = 'kenya' | 'global'

export interface HolidayTemplate {
  key: string
  name: string
  region: HolidayRegion
  theme: BannerThemeKey
  title: string
  message: string
  linkLabel: string
  linkUrl: string
  /** Extra context for the admin, e.g. which days are public holidays. */
  note?: string
  /** Moon-based: the date is the expected one and may move by a day once announced. */
  estimated?: boolean
  /** The holiday's date(s) falling in `year`. */
  dates: (year: number) => string[]
}

/** A template's banner runs the week around the holiday: 3 days before to 3 days after. */
export const RUN_DAYS_BEFORE = 3
export const RUN_DAYS_AFTER = 3

// ── date helpers ────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0')
export const isoDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDate(y, m, d + days)
}

/** Western (Gregorian) Easter Sunday: the anonymous Gregorian algorithm. */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return isoDate(year, month, day)
}

/** The n-th `weekday` (0 = Sunday) of `month` (1-12). */
export function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  return isoDate(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7)
}

const fixed = (month: number, day: number) => (year: number) => [isoDate(year, month, day)]
/** Moon-based holidays have no formula; these are the expected dates. */
const table = (list: string[]) => (year: number) => list.filter(d => d.startsWith(`${year}-`))

const EID_AL_FITR = ['2026-03-20', '2027-03-10', '2028-02-27', '2029-02-14', '2030-02-05', '2031-01-25']
const EID_AL_ADHA = ['2026-05-27', '2027-05-16', '2028-05-05', '2029-04-24', '2030-04-13', '2031-04-02']
const RAMADAN_START = ['2026-02-18', '2027-02-08', '2028-01-28', '2029-01-16', '2030-01-06', '2030-12-26']
const DIWALI = ['2026-11-08', '2027-10-29', '2028-10-17', '2029-11-05', '2030-10-26']
const LUNAR_NEW_YEAR = ['2026-02-17', '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03', '2031-01-23']

const OFFERS = { linkLabel: 'See offers', linkUrl: '/offers' }
const BOOK = { linkLabel: 'Book a session', linkUrl: '/reservation' }

export const HOLIDAY_TEMPLATES: HolidayTemplate[] = [
  // ── Kenya ──
  { key: 'new-year', name: "New Year's Day", region: 'kenya', theme: 'newyear', dates: fixed(1, 1),
    title: 'Happy New Year', message: 'Heri ya Mwaka Mpya! Start the year looking and feeling your best.', ...BOOK,
    note: "Covers New Year's Eve too." },
  { key: 'easter', name: 'Easter', region: 'kenya', theme: 'easter', dates: y => [easterSunday(y)],
    title: 'Happy Easter', message: 'Pasaka Njema! Fresh looks for the long weekend.', ...BOOK,
    note: 'Good Friday and Easter Monday are public holidays.' },
  { key: 'labour-day', name: 'Labour Day', region: 'kenya', theme: 'celebration', dates: fixed(5, 1),
    title: 'Happy Labour Day', message: "You've earned some pampering. Treat yourself today.", ...BOOK },
  { key: 'madaraka-day', name: 'Madaraka Day', region: 'kenya', theme: 'kenya', dates: fixed(6, 1),
    title: 'Happy Madaraka Day', message: 'Heri ya Sikukuu ya Madaraka! Celebrating Kenya, proudly.', ...OFFERS },
  { key: 'mazingira-day', name: 'Mazingira Day', region: 'kenya', theme: 'mazingira', dates: fixed(10, 10),
    title: 'Happy Mazingira Day', message: "Celebrating Kenya's environment: naturally beautiful.", ...OFFERS },
  { key: 'mashujaa-day', name: 'Mashujaa Day', region: 'kenya', theme: 'kenya', dates: fixed(10, 20),
    title: 'Happy Mashujaa Day', message: "Heri ya Sikukuu ya Mashujaa! Honouring Kenya's heroes.", ...OFFERS },
  { key: 'jamhuri-day', name: 'Jamhuri Day', region: 'kenya', theme: 'kenya', dates: fixed(12, 12),
    title: 'Happy Jamhuri Day', message: 'Heri ya Sikukuu ya Jamhuri! Proudly Kenyan, proudly beautiful.', ...OFFERS },
  { key: 'christmas', name: 'Christmas', region: 'kenya', theme: 'christmas', dates: fixed(12, 25),
    title: 'Merry Christmas', message: 'Krismasi Njema! Festive glam and gifts for the season.', ...OFFERS },
  { key: 'boxing-day', name: 'Boxing Day', region: 'kenya', theme: 'christmas', dates: fixed(12, 26),
    title: 'Boxing Day Deals', message: 'Treat yourself to something special this holiday.', ...OFFERS },
  { key: 'eid-al-fitr', name: 'Eid al-Fitr', region: 'kenya', theme: 'eid', dates: table(EID_AL_FITR), estimated: true,
    title: 'Eid Mubarak', message: 'Wishing you joy and blessings this Eid al-Fitr. Look your best for the celebrations.', ...BOOK },
  { key: 'eid-al-adha', name: 'Eid al-Adha', region: 'kenya', theme: 'eid', dates: table(EID_AL_ADHA), estimated: true,
    title: 'Eid al-Adha Mubarak', message: 'Blessings to you and your family this Eid.', ...BOOK },

  // ── Global ──
  { key: 'valentines', name: "Valentine's Day", region: 'global', theme: 'valentine', dates: fixed(2, 14),
    title: "Happy Valentine's Day", message: 'Gifts, glam and date-night looks for someone special.', ...OFFERS },
  { key: 'womens-day', name: "International Women's Day", region: 'global', theme: 'women', dates: fixed(3, 8),
    title: "Happy Women's Day", message: 'Celebrating every woman who walks through our doors.', ...BOOK },
  { key: 'mothers-day', name: "Mother's Day", region: 'global', theme: 'mothers', dates: y => [nthWeekday(y, 5, 0, 2)],
    title: "Happy Mother's Day", message: "Spoil Mum with a pampering session or a gift she'll love.", ...BOOK,
    note: 'Second Sunday of May.' },
  { key: 'fathers-day', name: "Father's Day", region: 'global', theme: 'fathers', dates: y => [nthWeekday(y, 6, 0, 3)],
    title: "Happy Father's Day", message: 'Grooming and gifts for the special man in your life.', ...OFFERS,
    note: 'Third Sunday of June.' },
  { key: 'halloween', name: 'Halloween', region: 'global', theme: 'halloween', dates: fixed(10, 31),
    title: 'Happy Halloween', message: 'Bold looks and spooky glam, if you dare.', ...BOOK },
  { key: 'black-friday', name: 'Black Friday', region: 'global', theme: 'blackfriday', dates: y => [addDays(nthWeekday(y, 11, 4, 4), 1)],
    title: 'Black Friday Deals', message: 'Our biggest savings of the year. Shop before they are gone.', ...OFFERS,
    note: 'The Friday after the fourth Thursday of November.' },
  { key: 'ramadan', name: 'Ramadan begins', region: 'global', theme: 'eid', dates: table(RAMADAN_START), estimated: true,
    title: 'Ramadan Kareem', message: 'Wishing you a peaceful and blessed Ramadan.', ...BOOK },
  { key: 'diwali', name: 'Diwali', region: 'global', theme: 'diwali', dates: table(DIWALI), estimated: true,
    title: 'Happy Diwali', message: 'May the festival of lights brighten your home and heart.', ...OFFERS },
  { key: 'lunar-new-year', name: 'Lunar New Year', region: 'global', theme: 'lunar', dates: table(LUNAR_NEW_YEAR), estimated: true,
    title: 'Happy Lunar New Year', message: 'Wishing you luck and prosperity in the new year.', ...OFFERS },
]

export interface Occurrence { date: string; start: string; end: string }

/** The next time the template's week runs: the first holiday whose week has not finished by `today`. */
export function nextOccurrence(tpl: HolidayTemplate, today: string): Occurrence | null {
  const year = Number(today.slice(0, 4))
  const date = [year - 1, year, year + 1, year + 2]
    .flatMap(y => tpl.dates(y))
    .sort()
    .find(d => addDays(d, RUN_DAYS_AFTER) >= today)
  return date ? { date, start: addDays(date, -RUN_DAYS_BEFORE), end: addDays(date, RUN_DAYS_AFTER) } : null
}

/** "Fri 1 Jan 2027" */
export function formatDay(iso: string, opts: { year?: boolean; weekday?: boolean } = {}): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: 'short',
    ...(opts.weekday !== false && { weekday: 'short' }),
    ...(opts.year !== false && { year: 'numeric' }),
  })
}

/** "29 Dec – 4 Jan" */
export const formatRange = (start: string, end: string) =>
  `${formatDay(start, { year: false, weekday: false })} – ${formatDay(end, { year: false, weekday: false })}`
