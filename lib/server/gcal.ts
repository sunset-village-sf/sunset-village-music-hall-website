// One-way sync of the events calendar into a Google Calendar (site → Google).
// Saving an event in /admin creates or updates it there; deleting removes it.
// Edits made in Google are overwritten by the next save from the site.
//
// Auth: a Google Cloud service account (no SDK — REST + a self-signed JWT).
// The calendar's owner shares the calendar with the service account's email
// and gives it "Make changes to events".
//
// Env:
//   GOOGLE_SERVICE_ACCOUNT_KEY  the service account's JSON key file, pasted whole
//   GOOGLE_CALENDAR_ID          the calendar's ID (Settings → Integrate calendar)
//
// Each site event maps to a calendar event with a fixed ID derived from the
// site's event ID, so saves are idempotent and retries never duplicate.

import { createHash, createSign } from 'node:crypto'
import { SITE_URL } from './email'
import { ordinal } from '@/lib/data/events'
import {
  calendarDescription,
  calendarLocation,
  calendarTimes,
  eventPageUrl,
  type CalendarSource,
} from '@/lib/event-calendar'

export type { CalendarSource }
export { calendarTimes }

const API = 'https://www.googleapis.com/calendar/v3'

interface ServiceAccount {
  client_email: string
  private_key: string
}

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY
  if (!raw) return null
  try {
    // Accept the JSON as-is, or base64-encoded (handy for some env editors).
    const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
    const key = JSON.parse(json) as ServiceAccount
    return key.client_email && key.private_key ? key : null
  } catch {
    return null
  }
}

export const hasCalendar = () => Boolean(serviceAccount() && process.env.GOOGLE_CALENDAR_ID)

// ── Access token (cached until shortly before it expires) ───────────────

let cached: { token: string; exp: number } | null = null

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url')

async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const sa = serviceAccount()
  if (!sa) throw new Error('Google service account key is missing or invalid')
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/calendar.events',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(sa.private_key.replace(/\\n/g, '\n'))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${b64url(signature)}`,
    }),
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok || !data.access_token) throw new Error(`Google token: ${data.error_description ?? data.error ?? res.status}`)
  cached = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 }
  return cached.token
}

async function gcal(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${API}/calendars/${encodeURIComponent(process.env.GOOGLE_CALENDAR_ID!)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

// ── Mapping a site event to a calendar event ───────────────────────────

/** Calendar event IDs allow a–v and 0–9 only; a hex hash fits. */
export const calendarEventId = (siteId: string) => `sv${createHash('sha1').update(siteId).digest('hex')}`

/** "HOLD 1st (DB)", the way bookers wrote holds by hand. */
const holdTag = (e: CalendarSource) =>
  ['HOLD', e.holdRank ? ordinal(e.holdRank) : '', e.bookerInitials ? `(${e.bookerInitials})` : ''].filter(Boolean).join(' ')

/** Google's "Graphite": holds read as tentative next to confirmed shows. */
const HOLD_COLOR = '8'

/**
 * A hold is "HOLD 1st (DB): name" in gray, with no link to a page that doesn't exist
 * yet. Updates replace the whole entry (PUT), so once it's confirmed the
 * label, color and anything else from the hold are gone.
 */
export function calendarEvent(e: CalendarSource) {
  const page = e.hold ? null : eventPageUrl(SITE_URL, e.id)
  return {
    id: calendarEventId(e.id),
    status: 'confirmed',
    summary: e.hold ? `${holdTag(e)}: ${e.title}` : e.title,
    description: calendarDescription(e, page),
    location: calendarLocation(e),
    ...calendarTimes(e),
    ...(e.hold ? { colorId: HOLD_COLOR } : {}),
    ...(page ? { source: { title: 'Sunset Village Music Hall', url: page } } : {}),
  }
}

// ── Sync ───────────────────────────────────────────────────────────────

/** Create or update the event in Google Calendar. Resolves false (and logs) on failure. */
export async function upsertCalendarEvent(e: CalendarSource): Promise<boolean> {
  if (!hasCalendar()) return false
  try {
    const body = calendarEvent(e)
    let res = await gcal('PUT', `/events/${body.id}`, body)
    if (res.status === 404) res = await gcal('POST', '/events', body)
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
    return true
  } catch (err) {
    console.error('calendar: upsert failed', e.id, err)
    return false
  }
}

/** Remove the event from Google Calendar (by site id, or by entry id when `entryId`). Already gone counts as success. */
export async function deleteCalendarEvent(siteId: string, entryId = false): Promise<boolean> {
  if (!hasCalendar()) return false
  try {
    const res = await gcal('DELETE', `/events/${entryId ? siteId : calendarEventId(siteId)}`)
    if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
    return true
  } catch (err) {
    console.error('calendar: delete failed', siteId, err)
    return false
  }
}

/** An entry this sync made: "sv" + a sha1. Anything else on the calendar was added by hand and is never touched. */
const OURS = /^sv[0-9a-f]{40}$/

/** Ids of this sync's entries from `fromDate` (yyyy-mm-dd) on, or null if Google couldn't be asked. */
export async function listCalendarEntryIds(fromDate: string): Promise<string[] | null> {
  if (!hasCalendar()) return null
  try {
    const ids: string[] = []
    let page = ''
    do {
      const q = new URLSearchParams({
        timeMin: `${fromDate}T00:00:00Z`,
        maxResults: '2500',
        fields: 'items(id),nextPageToken',
        ...(page && { pageToken: page }),
      })
      const res = await gcal('GET', `/events?${q}`)
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
      const data: { items?: { id: string }[]; nextPageToken?: string } = await res.json()
      for (const item of data.items ?? []) if (OURS.test(item.id)) ids.push(item.id)
      page = data.nextPageToken ?? ''
    } while (page)
    return ids
  } catch (err) {
    console.error('calendar: list failed', err)
    return null
  }
}
