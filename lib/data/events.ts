// The events calendar. Events are now managed in /admin and stored in the
// database; the list below is only the initial seed (npm run db:setup) and
// the fallback for local dev. Editing it does NOT change the live site.
//
// Upcoming vs past is computed from the date. `ticketPrice` (cents) sells
// tickets on the site through Stripe; `ticketUrl` links out to another
// ticket seller instead; `price` is shown exactly as typed. `admission` says
// explicitly how people get in when there's no online sale or link ("free" or
// "door"); unset means not decided yet, and the site says nothing about it.
// `sample: true` renders an "example listing" label.

import type { Artist } from '../artists'

export type EventCategory = 'music' | 'dj' | 'community' | 'workshop'

/** Explicit admission when there are no advance tickets. Order is the admin dropdown's. */
export const ADMISSIONS = [
  { id: 'free', label: 'Free', line: 'Free. No advance tickets for this one.' },
  { id: 'door', label: 'Pay at the door', line: 'Pay at the door. No advance tickets for this one.' },
] as const
export type Admission = (typeof ADMISSIONS)[number]['id']
export const admissionOf = (id?: string) => ADMISSIONS.find((a) => a.id === id)

/** Places an event can show. Add a new one here and it gets a checkbox in the admin form and a badge in the events list. */
export const DISPLAY_PLACES = [
  { id: 'website', label: 'Website', off: 'Not on website' },
  { id: 'calendar', label: 'Google Calendar', off: 'Not on Google Calendar' },
] as const
export type DisplayPlace = (typeof DISPLAY_PLACES)[number]['id']
export const ALL_PLACES: DisplayPlace[] = DISPLAY_PLACES.map((p) => p.id)

/**
 * Where the event shows. Missing (seed data, older rows) means everywhere.
 * A hold never shows on the website, whatever its boxes say: they apply once it's confirmed.
 */
export const showsOn = (e: Pick<VillageEvent, 'display' | 'hold'>, place: DisplayPlace) =>
  !(e.hold && place === 'website') && (!e.display || e.display.includes(place))

export interface VillageEvent {
  id: string
  title: string
  /** Drives the fill color and the Events page filter. */
  category?: EventCategory
  /** Mono "kind" line, e.g. "Live music · Indie rock". */
  kind?: string
  /** One line under the title, e.g. "with Low Tide Choir". */
  subtitle?: string
  /** Button label, e.g. "Get tickets" or "RSVP". */
  cta?: string
  /** Structured start/end, 24h "HH:MM" Pacific, for calendar sync. `time` stays the display text. */
  startTime?: string
  endTime?: string
  /** Set on purpose in the admin: a Google Calendar entry with no times. Otherwise a start time is required. */
  allDay?: boolean
  /** Repeating events: each date is its own event, linked by this id. See lib/recurrence.ts. */
  seriesId?: string
  /** The series' rule, e.g. 'weekly' or 'monthly:4'. */
  seriesRule?: string
  date: string // yyyy-mm-dd
  time?: string
  venue: string
  summary: string
  /** Longer text for the event's own page. Falls back to summary. */
  details?: string
  price?: string
  /** How people get in without advance tickets, set in the admin. Unset: not decided, nothing shows. */
  admission?: Admission
  ticketUrl?: string
  /** Flyer image path under public/, shown on the event's page. */
  flyer?: string
  /** Online ticket price in cents (sold on this site via Stripe). */
  ticketPrice?: number
  /** Tickets available online. Admin only; the public site gets ticketsLeft. */
  capacity?: number
  ticketsLeft?: number
  /**
   * A date held for a show that isn't confirmed yet: on Google Calendar as
   * "HOLD: …", never on the website. Confirming it (unticking) updates the same
   * calendar entry; releasing it deletes the event and its calendar entry.
   */
  hold?: boolean
  /** A hold's place in line for its date: 1 = first call on the date. Kept 1, 2, 3… with no gaps. */
  holdRank?: number
  /** The team member (admin id) who booked it. Defaults to whoever added it. */
  bookedBy?: number
  /** Where it shows: website, Google Calendar… Empty means nowhere (a draft). */
  display?: DisplayPlace[]
  /** Who's playing, in billing order, with their socials. */
  artists?: Artist[]
  /** Extra photos for the event's page (promo before, the night after), in order. */
  gallery?: GalleryPhoto[]
  sample?: boolean
}

export interface GalleryPhoto {
  /** An uploaded image (the show's files in the asset library). */
  url: string
  /** One optional line, e.g. "Sal and I live, Nov 20" or "Photo: Jane Doe". Also the image's description. */
  caption?: string
}

export const MAX_GALLERY = 30

export const events: VillageEvent[] = [
  {
    id: 'the-sunset-is-dead',
    title: 'The Sunset is Dead',
    category: 'music',
    kind: 'Live music · Grateful Dead tribute',
    subtitle: 'Tangled & Free',
    date: '2026-09-05',
    time: 'Doors 7pm',
    venue: 'Music Hall',
    summary:
      'A night of Dead music from Outer Sunset band Tangled & Free, in honor of the Forever Grateful shows happening across SF.',
    details:
      'In honor of the Forever Grateful exhibitions and shows happening across San Francisco, a special night of Dead music from Outer Sunset band Tangled & Free. 7 to 10pm.',
    price: '$10',
    flyer: '/photos/flyer-sunset-is-dead.webp',
  },
  {
    id: 'olas-perdidas-sep-9',
    title: 'Olas Perdidas',
    category: 'music',
    kind: 'Live music',
    date: '2026-09-09',
    time: '6:00 to 9:00pm',
    venue: 'Music Hall',
    summary: 'Olas Perdidas return to the hall.',
    ticketUrl: 'https://www.tickettailor.com/events/toddhanniganmusicllc/2361891',
  },
  {
    id: 'first-show-aug-7',
    title: 'Olas Perdidas with PEÑA (solo)',
    category: 'music',
    kind: 'Live music',
    date: '2026-08-07',
    time: 'Doors 7pm',
    venue: 'Music Hall',
    summary: 'The first official show at the Music Hall.',
    details:
      'The first official show at Sunset Village Music Hall, the Outer Sunset’s newest live music venue. Olas Perdidas, with a solo set from PEÑA.',
    flyer: '/photos/flyer-olas-pena-aug-7.webp',
  },
  {
    id: 'open-house-july-4',
    title: 'Music Hall Open House',
    category: 'community',
    kind: 'Community · All ages',
    date: '2026-07-04',
    time: 'Doors 2:30pm',
    venue: 'Music Hall',
    summary: 'First look at the hall. Sadie Applegate, Sunset Taxi Service, and Zoo. All ages.',
    details:
      'The Music Hall opened its doors for a first listen. Sadie Applegate at 3pm, Sunset Taxi Service at 4:30pm, and Zoo at 7pm. Doors at 2:30pm, all ages.',
  },
]

const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Online sales are open: a price is set and the event hasn't happened. */
export const sellsOnline = (e: VillageEvent) => Boolean(e.ticketPrice) && e.date >= todayISO()

export const upcomingEvents = (events: VillageEvent[]) =>
  events.filter((e) => e.date >= todayISO()).sort((a, b) => a.date.localeCompare(b.date))

export const pastEvents = (events: VillageEvent[]) =>
  events.filter((e) => e.date < todayISO()).sort((a, b) => b.date.localeCompare(a.date))

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function fmtDateLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`

/** 1 → "1st", 2 → "2nd", 11 → "11th". */
export const ordinal = (n: number) => {
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'
  return `${n}${suffix}`
}

/** The tag a hold wears in the admin: "Hold · 1st priority". */
export const holdLabel = (e: Pick<VillageEvent, 'holdRank'>) =>
  e.holdRank ? `Hold · ${ordinal(e.holdRank)} priority` : 'Hold'

/** "Danny Brown" → "DB". For calendar titles, where a full name is too long. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 3)
