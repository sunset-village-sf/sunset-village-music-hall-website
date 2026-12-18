'use client'

// Events: list upcoming and past, add / edit / duplicate / delete, upload a
// flyer. Saved changes show on the public site within about a minute.

import Link from 'next/link'
import { useState } from 'react'
import { getJson, postJson, type AdminUser } from '@/lib/admin/api'
import type { Artist } from '@/lib/artists'
import { useLoad } from '@/lib/admin/use-load'
import { dollars, eventHref, past as pastEvents, upcoming as upcomingEvents } from '@/lib/events'
import { DISPLAY_PLACES, holdLabel, showsOn, type VillageEvent } from '@/lib/data/events'
import { categoryLabel } from '@/components/brand/categories'
import { useAdmin } from '@/components/internal/admin-shell'
import { EmptyState, ErrorNote, Mono, PageHeader, Panel } from '@/components/internal/internal-ui'
import { EventForm, toDraft, type EventDraft } from '@/components/internal/admin/event-form'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { isRepeatRule, ruleLabel } from '@/lib/recurrence'

const TONE = { music: 'sun', dj: 'yellow', community: 'teal', workshop: 'pink' } as const

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

function Row({
  e,
  booker,
  onEdit,
  onCopy,
  onConfirm,
}: {
  e: VillageEvent
  booker?: string
  onEdit: () => void
  onCopy: () => void
  onConfirm: () => void
}) {
  const cat = e.category ?? 'music'
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <Mono className="w-28 shrink-0 font-medium">{shortDate(e.date)}</Mono>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          {e.hold && (
            <Badge tone="ink" size="sm">
              {holdLabel(e)}
            </Badge>
          )}
          <span className="font-semibold">{e.title}</span>
          <Badge tone={TONE[cat]} size="sm">
            {categoryLabel[cat]}
          </Badge>
          {e.seriesId && isRepeatRule(e.seriesRule) && (
            <Badge tone="paper" size="sm">
              {ruleLabel(e.seriesRule, e.date)}
            </Badge>
          )}
          {/* A hold is never on the website; the Hold badge already says so. */}
          {DISPLAY_PLACES.filter((p) => !showsOn(e, p.id) && !(e.hold && p.id === 'website')).map((p) => (
            <Badge key={p.id} tone="paper" size="sm">
              {p.off}
            </Badge>
          ))}
        </div>
        <div className="truncate text-meta text-ink-2">
          {[
            e.time,
            e.venue,
            e.ticketPrice ? `Online tickets ${dollars(e.ticketPrice)}` : e.ticketUrl ? 'Tickets link' : e.price,
            booker && `Booked by ${booker}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onEdit}>
          Edit
        </Button>
        {e.hold ? (
          <Button variant="ghost" size="sm" onClick={onConfirm} title="The show is on: check the date and time, then save">
            Confirm
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onCopy} title="Start a new event with these details">
            Duplicate
          </Button>
        )}
      </div>
    </li>
  )
}

export default function EventsPage() {
  const { me, signedOut } = useAdmin()
  const { data, error, reload } = useLoad(() => getJson<VillageEvent[]>('events'), signedOut)
  // Artist records, newest first: name suggestions in the lineup editor.
  const artists = useLoad(() => getJson<Artist[]>('artists'), signedOut)
  // The team: "Booked by" choices and names.
  const team = useLoad(() => getJson<AdminUser[]>('admins'), signedOut)
  const bookerName = (e: VillageEvent) => team.data?.find((t) => t.id === e.bookedBy)?.name
  const [editing, setEditing] = useState<EventDraft | null>(null)
  // Opened with "Confirm" on a hold.
  const [confirmingHold, setConfirmingHold] = useState(false)
  const [saved, setSaved] = useState<
    | (VillageEvent & {
        calendar?: 'synced' | 'failed' | 'off'
        keptFrom?: { by: string | null; fields: string[] }
        seriesCount?: number
        laterCount?: number
      })
    | null
  >(null)
  const [syncNote, setSyncNote] = useState('')
  const [syncing, setSyncing] = useState(false)

  async function syncCalendar() {
    setSyncing(true)
    setSyncNote('')
    try {
      const r = await postJson<{ synced: number; total: number; removed?: number }>('calendar-sync', {})
      const removed = r.removed ? ` Removed ${r.removed} leftover ${r.removed === 1 ? 'entry' : 'entries'}.` : ''
      setSyncNote(
        r.synced === r.total
          ? `Google Calendar is up to date (${r.total} upcoming ${r.total === 1 ? 'event' : 'events'}).${removed}`
          : `Updated ${r.synced} of ${r.total} events in Google Calendar. Try again in a minute.${removed}`,
      )
    } catch (e) {
      setSyncNote((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }
  const [showPast, setShowPast] = useState(false)

  if (editing) {
    return (
      <>
        <PageHeader
          title={
            editing.id
              ? editing.hold
                ? 'Edit hold'
                : 'Edit event'
              : editing.hold
                ? 'Hold a date'
                : 'New event'
          }
        />
        <EventForm
          initial={editing}
          setup={me}
          knownArtists={artists.data ?? []}
          others={data ?? []}
          team={team.data ?? []}
          confirmHold={confirmingHold}
          onDone={(ev) => {
            setEditing(null)
            artists.reload()
            setSaved(ev ?? null)
            reload()
            window.scrollTo(0, 0)
          }}
        />
      </>
    )
  }

  const upcoming = data ? upcomingEvents(data) : []
  const past = data ? pastEvents(data) : []
  // Open the latest saved version, not the copy this page loaded (which can be
  // days old in a tab left open). The save still merges if it changes later.
  const edit = async (e: VillageEvent, confirming = false) => {
    setSaved(null)
    const fresh = await getJson<VillageEvent[]>('events')
      .then((all) => all.find((x) => x.id === e.id))
      .catch(() => undefined)
    setConfirmingHold(confirming)
    setEditing(toDraft(fresh ?? e))
  }
  // A new event (or a copy) is booked by whoever adds it.
  const start = (draft: EventDraft) => {
    setSaved(null)
    setConfirmingHold(false)
    setEditing({ venue: 'Music Hall', category: 'music', startTime: '18:00', endTime: '22:00', ...draft, bookedBy: me.admin.id })
  }
  const copy = (e: VillageEvent) => {
    // A duplicate is a new event: no id, no date, so nothing is overwritten.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id: _id, date: _date, sample: _s, seriesId: _sid, seriesRule: _sr, hold: _h, ...rest } = e
    start(toDraft(rest))
  }

  return (
    <>
      <PageHeader
        title="Events"
        description="The calendar on the website, plus held dates (staff only). Changes show up on the site within a minute."
        actions={
          <>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/admin/events/booked">Shows by booker</Link>
            </Button>
            {me.calendar && (
              <Button size="sm" variant="outline" onClick={syncCalendar} disabled={syncing}>
                {syncing ? 'Syncing…' : 'Sync Google Calendar'}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => start({ hold: true })}
            >
              + Hold a date
            </Button>
            <Button size="sm" onClick={() => start({})}>
              + Add event
            </Button>
          </>
        }
      />
      {saved && (
        <Alert variant="info" className="mb-5 font-normal">
          {saved.hold ? 'Holding' : 'Saved'} “{saved.title}”
          {saved.seriesCount ? `: ${saved.seriesCount} dates` : ''}
          {saved.laterCount ? `, and ${saved.laterCount} later ${saved.laterCount === 1 ? 'date' : 'dates'} in the series` : ''}.{' '}
          {saved.hold ? (
            'It stays off the website until you confirm it.'
          ) : showsOn(saved, 'website') ? (
            <a href={eventHref(saved)} target="_blank" rel="noreferrer" className="font-semibold">
              See it on the site ↗
            </a>
          ) : null}
          {saved.calendar === 'synced' && (saved.hold ? ' It’s on Google Calendar as a hold.' : ' Google Calendar is updated too.')}
          {saved.keptFrom &&
            ` ${saved.keptFrom.by ?? 'Someone else'} had also changed ${saved.keptFrom.fields.join(', ')} while you were editing; those changes were kept.`}
        </Alert>
      )}
      {saved?.calendar === 'failed' && (
        <Alert variant="warning" className="mb-5 font-normal">
          The event is saved, but Google Calendar didn’t update. It catches up overnight, or use “Sync Google Calendar” to try now.
        </Alert>
      )}
      {syncNote && (
        <Alert variant="info" className="mb-5 font-normal">
          {syncNote}
        </Alert>
      )}
      <ErrorNote>{error}</ErrorNote>
      {data && (
        <div className="flex flex-col gap-5">
          <Panel title={`Coming up (${upcoming.length})`}>
            {upcoming.length === 0 ? (
              <EmptyState>Nothing on the calendar yet. Add an event to get started.</EmptyState>
            ) : (
              <ul className="divide-y divide-border">
                {upcoming.map((e) => (
                  <Row key={e.id} e={e} booker={bookerName(e)} onEdit={() => edit(e)} onCopy={() => copy(e)} onConfirm={() => edit(e, true)} />
                ))}
              </ul>
            )}
          </Panel>
          {past.length > 0 && (
            <Panel
              title={`Past events (${past.length})`}
              action={
                <Button variant="ghost" size="sm" onClick={() => setShowPast(!showPast)} aria-expanded={showPast}>
                  {showPast ? 'Hide' : 'Show'}
                </Button>
              }
            >
              {showPast ? (
                <ul className="divide-y divide-border text-ink-2">
                  {past.map((e) => (
                    <Row key={e.id} e={e} booker={bookerName(e)} onEdit={() => edit(e)} onCopy={() => copy(e)} onConfirm={() => edit(e, true)} />
                  ))}
                </ul>
              ) : (
                <p className="text-ink-2">Hidden. Open to edit or duplicate a past event.</p>
              )}
            </Panel>
          )}
        </div>
      )}
    </>
  )
}
