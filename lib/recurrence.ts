// Repeating events. A series is made once, as one real event per date (each
// can then get its own flyer, lineup, tickets and photos), linked by
// series_id. The rule is stored on each event as text so the admin can say
// what the series is:
//   'weekly'     every week on the first date's weekday
//   'monthly:N'  the Nth (1–4) of that weekday every month, e.g. 4th Thursday

export type RepeatRule = 'weekly' | `monthly:${1 | 2 | 3 | 4}`

/** Most dates one series makes (a year of weeks). */
export const MAX_SERIES_DATES = 52

const DAY = 864e5
const toUTC = (iso: string) => Date.parse(`${iso}T12:00:00Z`)
const fromUTC = (t: number) => new Date(t).toISOString().slice(0, 10)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const ORDINALS = ['', '1st', '2nd', '3rd', '4th']

export const weekdayOf = (iso: string) => new Date(toUTC(iso)).getUTCDay()
/** Which of its weekday in the month a date is: the 22nd is the 4th. */
export const nthInMonth = (iso: string) => Math.ceil(Number(iso.slice(8, 10)) / 7)

export function isRepeatRule(v: unknown): v is RepeatRule {
  return v === 'weekly' || (typeof v === 'string' && /^monthly:[1-4]$/.test(v))
}

/** The rules a first date allows: weekly, and monthly when it's the 1st–4th of its weekday. */
export function rulesFor(start: string): RepeatRule[] {
  const n = nthInMonth(start)
  return n <= 4 ? ['weekly', `monthly:${n as 1 | 2 | 3 | 4}`] : ['weekly']
}

export function ruleLabel(rule: RepeatRule, start: string) {
  const day = WEEKDAYS[weekdayOf(start)]
  return rule === 'weekly' ? `Every ${day}` : `${ORDINALS[Number(rule.slice(8))]} ${day} of every month`
}

/** The Nth `weekday` of a month (yyyy-mm), or null if the month hasn't one. */
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  const first = Date.UTC(year, month, 1, 12)
  const offset = (weekday - new Date(first).getUTCDay() + 7) % 7
  const t = first + (offset + (n - 1) * 7) * DAY
  return new Date(t).getUTCMonth() === month ? fromUTC(t) : null
}

/** Every date of the series from `start` through `until`, start included. At most MAX_SERIES_DATES. */
export function seriesDates(start: string, rule: RepeatRule, until: string): string[] {
  const out: string[] = []
  if (rule === 'weekly') {
    for (let t = toUTC(start); fromUTC(t) <= until && out.length < MAX_SERIES_DATES; t += 7 * DAY) out.push(fromUTC(t))
    return out
  }
  const n = Number(rule.slice(8))
  const weekday = weekdayOf(start)
  let y = Number(start.slice(0, 4))
  let m = Number(start.slice(5, 7)) - 1
  while (out.length < MAX_SERIES_DATES) {
    const d = nthWeekday(y, m, weekday, n)
    if (d && d > until) break
    if (d && d >= start) out.push(d)
    m += 1
    if (m === 12) (m = 0), (y += 1)
  }
  return out
}
