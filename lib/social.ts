// Instagram/Facebook posts built from the calendar: the Monday "What's up"
// image and caption, and each show's flyer post about 48 hours before.
// Everything here is filled in from event fields; nothing is written by AI.

import { showsOn, type VillageEvent } from '@/lib/data/events'
import { categoryOf, priceLine } from '@/lib/events'
import { site } from '@/lib/data/site'

const DOMAIN = new URL(site.url).host

export const WHATS_UP_DAYS = 14
/** Rows the image holds. With more events, the last row says "+ N more". */
export const WHATS_UP_MAX_ROWS = 11

const parse = (iso: string) => new Date(`${iso}T12:00:00Z`)
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => parse(iso).toLocaleDateString('en-US', { timeZone: 'UTC', ...o })
export const addDays = (iso: string, n: number) => new Date(parse(iso).getTime() + n * 864e5).toISOString().slice(0, 10)

/** "DEC 3 – DEC 19" (image) / "Dec 3 – Dec 19" (caption). */
export const rangeLabel = (from: string, to: string) =>
  from === to ? fmt(from, { month: 'short', day: 'numeric' }) : `${fmt(from, { month: 'short', day: 'numeric' })} – ${fmt(to, { month: 'short', day: 'numeric' })}`

/** Events in a "What's up" from `start` for two weeks: on the website and not switched off, by date then start time. */
export function whatsUpEvents(events: VillageEvent[], start: string) {
  const end = addDays(start, WHATS_UP_DAYS - 1)
  return events
    .filter((e) => e.date >= start && e.date <= end && showsOn(e, 'website') && e.whatsUp !== false)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99'))
}

/** The line under a title: the subtitle, else the lineup. */
export const secondLine = (e: VillageEvent) =>
  e.subtitle?.trim() || (e.artists ?? []).map((a) => a.name).filter(Boolean).join(' · ')

const handles = (events: VillageEvent[]) => [
  ...new Set(events.flatMap((e) => (e.artists ?? []).map((a) => a.instagram).filter(Boolean) as string[]).map((h) => `@${h.replace(/^@/, '')}`)),
]

const shortDay = (iso: string) => `${fmt(iso, { weekday: 'short' })} ${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`

export function whatsUpCaption(events: VillageEvent[]) {
  if (!events.length) return ''
  const tags = handles(events)
  return [
    `What's up at the hall, ${rangeLabel(events[0].date, events[events.length - 1].date)}`,
    events.map((e) => `${shortDay(e.date)} · ${e.title}`).join('\n'),
    `Tickets and info: link in bio, or ${DOMAIN}\n${site.address.street}, Outer Sunset`,
    tags.join(' '),
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Where tickets are: the outside link, the event page when sold here, or the admission set on the event. */
function ticketsLine(e: VillageEvent) {
  if (e.ticketUrl) return `Tickets: link in bio, or ${e.ticketUrl}`
  if (e.ticketPrice) return `Tickets: link in bio, or ${DOMAIN}/events/${e.id}`
  if (e.admission === 'door') return 'Pay at the door.'
  if (e.admission === 'free') return 'Free.'
  return `Info: link in bio, or ${DOMAIN}/events/${e.id}`
}

/** The flyer post: date, time, price, lineup with Instagram tags, where to get tickets. */
export function flyerCaption(e: VillageEvent) {
  const lineup = (e.artists ?? [])
    .filter((a) => a.name)
    .map((a) => (a.instagram ? `${a.name} (@${a.instagram.replace(/^@/, '')})` : a.name))
  return [
    [e.title, e.subtitle].filter(Boolean).join(': '),
    [fmt(e.date, { weekday: 'long', month: 'long', day: 'numeric' }), e.time, priceLine(e)].filter(Boolean).join(' · '),
    lineup.length ? `Lineup: ${lineup.join(', ')}` : '',
    ticketsLine(e),
    `${site.name}, ${site.address.street}, Outer Sunset`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Category → stub fill, as on the site. */
export const stubFill = (e: VillageEvent) => categoryOf(e)
