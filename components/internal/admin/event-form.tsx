'use client'

// Add / edit one event. The form edits the online price in dollars; the API
// stores cents.

import { useState, type FormEvent } from 'react'
import { ConflictError, postJson, type AdminUser, type Setup } from '@/lib/admin/api'
import {
  ADMISSIONS,
  ALL_PLACES,
  DISPLAY_PLACES,
  holdLabel,
  type Admission,
  type DisplayPlace,
  type EventCategory,
  type VillageEvent,
} from '@/lib/data/events'
import { CATEGORIES, categoryLabel } from '@/components/brand/categories'
import { ErrorNote, FormField, Panel } from '@/components/internal/internal-ui'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ImagePicker } from './image-picker'
import { ArtistsField, firstBadSocial, tidyArtists, toArtistDrafts, type ArtistDraft } from './artists-field'
import type { Artist } from '@/lib/artists'
import { EditConflict, type EventConflict, type Pick } from './edit-conflict'
import { ArtistLinksPanel } from './artist-links-panel'
import { ShowFilesPanel } from './show-files-panel'
import { SameDate, THIS, byRank } from './hold-priority'
import { Badge } from '@/components/ui/badge'
import { GalleryPanel } from './gallery-panel'
import { getJson } from '@/lib/admin/api'
import { useLoad } from '@/lib/admin/use-load'
import { isPreviewable, type Asset } from '@/lib/assets'
import { MAX_SERIES_DATES, isRepeatRule, ruleLabel, rulesFor, seriesDates, type RepeatRule } from '@/lib/recurrence'

export type EventDraft = Omit<Partial<VillageEvent>, 'ticketPrice' | 'capacity' | 'artists' | 'bookedBy'> & {
  /** null: "Not set" picked on purpose (a new event otherwise defaults to whoever adds it). */
  bookedBy?: number | null
  ticketPrice?: string
  capacity?: string
  artists?: ArtistDraft[]
  /** New events only: how it repeats ('none' or a RepeatRule) and the last date. */
  repeat?: string
  until?: string
}

export const toDraft = (e: Partial<VillageEvent>): EventDraft => ({
  ...e,
  ticketPrice: e.ticketPrice ? String(e.ticketPrice / 100) : '',
  capacity: e.capacity ? String(e.capacity) : '',
  artists: toArtistDrafts(e.artists),
})

export function EventForm({
  initial,
  setup,
  knownArtists = [],
  others = [],
  team = [],
  confirmHold = false,
  onDone,
}: {
  initial: EventDraft
  setup: Setup
  /** Artists from other events, for name suggestions. */
  knownArtists?: Artist[]
  /** Every saved event, to flag others on the same date. */
  others?: VillageEvent[]
  /** The team, for "Booked by". */
  team?: AdminUser[]
  /** Opened with "Confirm" on a hold: start with Hold unticked and Website ticked (the saved hold stays the merge base). */
  confirmHold?: boolean
  onDone: (saved?: VillageEvent) => void
}) {
  const [d, setD] = useState<EventDraft>(() =>
    confirmHold && initial.hold
      ? { ...initial, hold: false, display: [...new Set([...(initial.display ?? ALL_PLACES), 'website' as const])] }
      : initial,
  )
  // Holds released from this form (other holds on the date), hidden straight away.
  const [released, setReleased] = useState<string[]>([])
  // A priority order picked in the dialog, if any.
  const [pickedOrder, setPickedOrder] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showArtistErrors, setShowArtistErrors] = useState(false)
  // What the form started from. The server merges against it, so fields you
  // didn't touch keep anyone else's newer changes.
  const [base] = useState(() => (initial.id ? { ...initial, artists: tidyArtists(initial.artists ?? []) } : undefined))
  const [conflict, setConflict] = useState<EventConflict | null>(null)
  // The show's files in the asset library (saved events only).
  const files = useLoad<Asset[]>(
    () => (base ? getJson<Asset[]>(`assets&event=${encodeURIComponent(base.id!)}`) : Promise.resolve([])),
    () => {},
  )
  const flyerChoices = (files.data ?? [])
    .filter((f) => (f.kind === 'flyer' || f.kind === 'photo') && isPreviewable(f.content_type))
    .sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'flyer' ? -1 : 1))
    .map((f) => ({ url: f.url, label: `${f.kind === 'flyer' ? 'Flyer' : 'Photo'} from ${f.artist_name ?? 'the show'}: ${f.filename}` }))
  const [picks, setPicks] = useState<Record<string, Pick>>({})
  // An event in a series: do saves and deletes touch only this date, or this and later ones?
  const [scope, setScope] = useState<'this' | 'later'>('this')
  const inSeries = Boolean(d.id && d.seriesId)
  const repeat = d.repeat ?? 'none'
  const rules = d.date ? rulesFor(d.date) : []
  const repeatChoice = repeat === 'none' || rules.includes(repeat as RepeatRule) ? repeat : 'none'
  const count =
    repeatChoice !== 'none' && d.date && d.until && d.until > d.date
      ? seriesDates(d.date, repeatChoice as RepeatRule, d.until).length
      : 0
  const set = (k: keyof EventDraft) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value })
  const display = d.display ?? ALL_PLACES
  const toggle = (place: DisplayPlace, on: boolean) =>
    setD({ ...d, display: ALL_PLACES.filter((p) => (p === place ? on : display.includes(p))) })

  async function save(e?: FormEvent) {
    e?.preventDefault()
    const bad = firstBadSocial(d.artists ?? [])
    if (bad) {
      setShowArtistErrors(true)
      setError('One of the artist links needs fixing. It’s marked below.')
      document.getElementById(bad)?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const resolve = conflict ? { ...picks, version: conflict.version } : undefined
      const holdOrder = d.hold && pickedOrder ? order : undefined
      onDone(
        await postJson<VillageEvent>('event-save', {
          ...d,
          repeat: base ? undefined : repeatChoice,
          artists: tidyArtists(d.artists ?? []),
          base,
          resolve,
          scope: inSeries ? scope : undefined,
          holdOrder,
        }),
      )
    } catch (err) {
      if (err instanceof ConflictError) {
        const next = err.data as EventConflict
        // Keep choices for fields that still clash; anything new needs a fresh pick.
        setPicks((p) => Object.fromEntries(next.conflicts.filter((c) => p[c.key]).map((c) => [c.key, p[c.key]])))
        setConflict(next)
        window.scrollTo(0, 0)
      } else {
        setError((err as Error).message)
      }
      setBusy(false)
    }
  }

  // Was saved as a hold: deleting it is "releasing" the date.
  const wasHold = Boolean(initial.id && initial.hold)
  const confirming = wasHold && !d.hold

  // Everything else on this date, and the holds' priority order with this one in it.
  const sameDay = d.date ? others.filter((o) => o.date === d.date && o.id !== d.id && !released.includes(o.id)) : []
  const standing = sameDay.filter((o) => o.hold).sort(byRank).map((o) => o.id)
  // Where this hold stands before anyone reorders: its saved place if it stays on its date, else the back.
  if (wasHold && initial.date === d.date && initial.holdRank) standing.splice(initial.holdRank - 1, 0, THIS)
  else standing.push(THIS)
  // A picked order only counts while it's about the same holds (not after a date change).
  const order =
    pickedOrder && pickedOrder.length === standing.length && standing.every((id) => pickedOrder.includes(id))
      ? pickedOrder
      : standing
  const rank = order.indexOf(THIS) + 1

  async function release(e: VillageEvent) {
    if (!confirm(`Release the hold on “${e.title}”? It comes off Google Calendar and out of the admin.`)) return
    setBusy(true)
    try {
      await postJson('event-delete', { id: e.id })
      setReleased([...released, e.id])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const what = inSeries && scope === 'later' ? `“${d.title}” on this date and every later date in the series` : `“${d.title}”`
    const ask = wasHold
      ? `Release the hold on ${what}? It comes off Google Calendar and out of the admin.`
      : `Delete ${what}? This removes it from the site.`
    if (!d.id || !confirm(ask)) return
    setBusy(true)
    try {
      await postJson('event-delete', { id: d.id, scope: inSeries ? scope : undefined })
      onDone()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      {conflict && (
        <EditConflict
          conflict={conflict}
          mine={d}
          picks={picks}
          onPick={(key, pick) => setPicks({ ...picks, [key]: pick })}
          onSave={() => save()}
          busy={busy}
        />
      )}
      {confirming && (
        <Alert variant="info" className="font-normal">
          Confirming this hold. Check the date and times, add a short description, then save. Google Calendar’s entry is
          updated in place (no more “HOLD”), and it goes on the website if Website is ticked below.
        </Alert>
      )}
      <Panel title="The event">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <Checkbox id="ev-hold" checked={d.hold === true} onCheckedChange={(v) => setD({ ...d, hold: v === true })} />
              <Label htmlFor="ev-hold" className="font-normal">
                Hold: the date is held, the show isn’t confirmed yet
              </Label>
              {d.hold && d.date && (
                <Badge tone="ink" size="sm">
                  {holdLabel({ holdRank: rank })}
                </Badge>
              )}
            </span>
            <p className="text-meta text-ink-2">
              {d.hold
                ? 'Staff only: on Google Calendar as “HOLD 1st (DB): name”, never on the website. Untick when the show is confirmed.'
                : wasHold
                  ? 'Confirmed. Saving takes “HOLD” off Google Calendar.'
                  : 'Tick to keep a date for a show that isn’t confirmed. It stays off the website.'}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={d.hold ? 'Who or what is it' : 'Event name'} htmlFor="ev-title">
              <Input density="compact" id="ev-title" required value={d.title ?? ''} onChange={set('title')} />
            </FormField>
            <FormField label="Booked by" htmlFor="ev-bookedBy" hint="For the Shows by booker report.">
              <Select
                value={d.bookedBy ? String(d.bookedBy) : 'none'}
                onValueChange={(v) => setD({ ...d, bookedBy: v === 'none' ? null : Number(v) })}
              >
                <SelectTrigger id="ev-bookedBy" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not set</SelectItem>
                  {team.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Category" htmlFor="ev-category" hint="Sets the color and the filter on the Events page.">
              <Select value={d.category ?? 'music'} onValueChange={(v) => setD({ ...d, category: v as EventCategory })}>
                <SelectTrigger id="ev-category" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {categoryLabel[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Kind line (optional)" htmlFor="ev-kind" hint="Small line above the title, e.g. “Live music · Indie rock”.">
              <Input density="compact" id="ev-kind" value={d.kind ?? ''} onChange={set('kind')} />
            </FormField>
          </div>
          <FormField label="Subtitle (optional)" htmlFor="ev-subtitle" hint="One line under the title, e.g. “with Low Tide Choir”.">
            <Input density="compact" id="ev-subtitle" value={d.subtitle ?? ''} onChange={set('subtitle')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Date" htmlFor="ev-date">
              <Input density="compact" id="ev-date" required type="date" value={d.date ?? ''} onChange={set('date')} />
            </FormField>
            <FormField label="Time" htmlFor="ev-time" hint="Written however you like, e.g. “Doors 7pm” or “6 to 9pm”.">
              <Input density="compact" id="ev-time" value={d.time ?? ''} onChange={set('time')} />
            </FormField>
          </div>
          {d.date && (
            <SameDate
              key={d.date}
              date={d.date}
              title={d.title ?? ''}
              hold={d.hold === true}
              confirming={confirming}
              sameDay={sameDay}
              order={order}
              onOrder={setPickedOrder}
              team={team}
              onRelease={release}
              busy={busy}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Start time"
              htmlFor="ev-startTime"
              hint={d.allDay ? 'All day: no times on Google Calendar.' : 'For Google Calendar. Required unless it’s all day.'}
            >
              <Input
                density="compact"
                id="ev-startTime"
                type="time"
                required={!d.allDay}
                disabled={d.allDay}
                value={d.allDay ? '' : (d.startTime ?? '')}
                onChange={set('startTime')}
              />
            </FormField>
            <FormField
              label="End time (optional)"
              htmlFor="ev-endTime"
              hint="Blank means three hours after the start. Past midnight is fine."
            >
              <Input
                density="compact"
                id="ev-endTime"
                type="time"
                disabled={d.allDay}
                value={d.allDay ? '' : (d.endTime ?? '')}
                onChange={set('endTime')}
              />
            </FormField>
          </div>
          {!d.id && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Repeats"
                htmlFor="ev-repeat"
                hint={
                  repeatChoice === 'none'
                    ? 'Makes one event per date. Each can be edited on its own afterwards.'
                    : count
                      ? `Makes ${count} events, one per date. Each can be edited on its own afterwards.`
                      : 'Pick the last date.'
                }
              >
                <Select value={repeatChoice} onValueChange={(v) => setD({ ...d, repeat: v })}>
                  <SelectTrigger id="ev-repeat" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Doesn’t repeat</SelectItem>
                    {d.date &&
                      rules.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ruleLabel(r, d.date!)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>
              {repeatChoice !== 'none' && (
                <FormField
                  label="Last date"
                  htmlFor="ev-until"
                  hint={`Up to ${MAX_SERIES_DATES} dates. Add more later by starting a new series.`}
                >
                  <Input
                    density="compact"
                    id="ev-until"
                    type="date"
                    required
                    min={d.date}
                    value={d.until ?? ''}
                    onChange={set('until')}
                  />
                </FormField>
              )}
            </div>
          )}
          <span className="flex items-center gap-2">
            <Checkbox
              id="ev-allDay"
              checked={d.allDay === true}
              onCheckedChange={(v) => setD({ ...d, allDay: v === true })}
            />
            <Label htmlFor="ev-allDay" className="font-normal">
              All day (a Google Calendar entry with no times)
            </Label>
          </span>
          <FormField
            label="Where"
            htmlFor="ev-venue"
            hint="Usually the Music Hall."
          >
            <Input density="compact" id="ev-venue" list="venues" value={d.venue ?? ''} onChange={set('venue')} />
            <datalist id="venues">
              <option value="Music Hall" />
            </datalist>
          </FormField>
          <FormField
            label={d.hold ? 'Short description (optional for a hold)' : 'Short description'}
            htmlFor="ev-summary"
            hint={d.hold ? 'Needed when you confirm it. Shown in the calendar lists.' : 'One or two sentences. Shown in the calendar lists.'}
          >
            <Textarea density="compact" id="ev-summary" required={!d.hold} rows={2} value={d.summary ?? ''} onChange={set('summary')} />
          </FormField>
          <FormField
            label="Full description (optional)"
            htmlFor="ev-details"
            hint="Shown on the event’s own page. Leave blank to reuse the short description."
          >
            <Textarea density="compact" id="ev-details" rows={5} value={d.details ?? ''} onChange={set('details')} />
          </FormField>
        </div>
      </Panel>

      <Panel title="Artists">
        <ArtistsField
          value={d.artists ?? []}
          onChange={(artists) => setD({ ...d, artists })}
          known={knownArtists}
          showErrors={showArtistErrors}
          uploads={setup.uploads}
        />
      </Panel>

      {base && (
        <ShowFilesPanel
          eventId={base.id!}
          title={base.title ?? 'show'}
          lineup={base.artists ?? []}
          assets={files.data ?? []}
          reload={files.reload}
          uploads={setup.uploads}
        />
      )}

      {base && (
        <ArtistLinksPanel
          eventId={base.id!}
          saved={base.artists ?? []}
          unsaved={
            tidyArtists(d.artists ?? [])
              .map((a) => a.name.toLowerCase())
              .join('\n') !== (base.artists ?? []).map((a) => a.name.toLowerCase()).join('\n')
          }
        />
      )}

      <Panel title="Where it shows">
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Where it shows</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {DISPLAY_PLACES.map((p) => (
              <span key={p.id} className="flex items-center gap-2">
                <Checkbox
                  id={`ev-display-${p.id}`}
                  checked={display.includes(p.id) && !(d.hold && p.id === 'website')}
                  disabled={d.hold && p.id === 'website'}
                  onCheckedChange={(v) => toggle(p.id, v === true)}
                />
                <Label htmlFor={`ev-display-${p.id}`} className="font-normal">
                  {p.label}
                </Label>
              </span>
            ))}
          </div>
          <p className="text-meta text-ink-2">
            {d.hold
              ? 'A hold stays off the website. Untick Hold above when the show is confirmed.'
              : display.length === 0
              ? 'Not shown anywhere. Handy for a draft.'
              : !display.includes('website')
                ? 'Hidden from the website, e.g. a private rental.'
                : 'Untick a place to keep the event off it.'}
          </p>
        </fieldset>
      </Panel>

      <Panel title="Tickets">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Sell tickets on this site: price ($)"
              htmlFor="ev-ticketPrice"
              hint={
                setup.payments
                  ? 'e.g. 15. Shows a Buy tickets button; buyers pay by card through Stripe. Leave blank for none.'
                  : 'Works once Stripe is connected. Until then this event uses the link or door price below.'
              }
            >
              <Input
                density="compact"
                id="ev-ticketPrice"
                inputMode="decimal"
                value={d.ticketPrice ?? ''}
                onChange={set('ticketPrice')}
                placeholder="15"
              />
            </FormField>
            <FormField
              label="Tickets available online"
              htmlFor="ev-capacity"
              hint="Stops sales at this number. Leave blank for no limit."
            >
              <Input
                density="compact"
                id="ev-capacity"
                inputMode="numeric"
                value={d.capacity ?? ''}
                onChange={set('capacity')}
                placeholder="70"
              />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Price shown (optional)"
              htmlFor="ev-price"
              hint="Shown exactly as typed, e.g. “$10” or “$10 / $15 at the door”. Leave blank if it isn’t settled yet."
            >
              <Input density="compact" id="ev-price" value={d.price ?? ''} onChange={set('price')} />
            </FormField>
            <FormField
              label="Outside ticket link (optional)"
              htmlFor="ev-ticketUrl"
              hint="Only if selling somewhere else (Ticket Tailor, Eventbrite)."
            >
              <Input
                density="compact"
                id="ev-ticketUrl"
                type="url"
                value={d.ticketUrl ?? ''}
                onChange={set('ticketUrl')}
                placeholder="https://"
              />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Admission"
              htmlFor="ev-admission"
              hint="Only shows when there’s no online sale or ticket link. Leave “Not set yet” until it’s decided; the site then says nothing about it."
            >
              <Select
                value={d.admission ?? 'unset'}
                onValueChange={(v) => setD({ ...d, admission: v === 'unset' ? undefined : (v as Admission) })}
              >
                <SelectTrigger id="ev-admission" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unset">Not set yet</SelectItem>
                  {ADMISSIONS.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.label}, no advance tickets
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label="Button label (optional)"
              htmlFor="ev-cta"
              hint="e.g. “Get tickets” or “RSVP”. Leave blank for “Get tickets”."
            >
              <Input density="compact" id="ev-cta" value={d.cta ?? ''} onChange={set('cta')} />
            </FormField>
          </div>
        </div>
      </Panel>

      <Panel>
        <ImagePicker
          label="Flyer"
          noun="flyer"
          value={d.flyer}
          onChange={(flyer) => setD({ ...d, flyer })}
          enabled={setup.uploads}
          name={d.title ?? ''}
          hint="Use the same 4:5 image you post on Instagram (1080×1350 is ideal). It’s shown whole on the event card, the event’s page and the home page."
          poster
          choices={flyerChoices}
        />
      </Panel>

      <GalleryPanel
        value={d.gallery ?? []}
        onChange={(gallery) => setD({ ...d, gallery })}
        eventId={base?.id}
        files={files.data ?? []}
        onUploaded={files.reload}
        uploads={setup.uploads}
      />

      {inSeries && (
        <FormField
          label="This event repeats. Save or delete:"
          htmlFor="ev-scope"
          hint={
            scope === 'later'
              ? `Saving copies what you changed here (not the date) to every later date in the series${isRepeatRule(d.seriesRule) && d.date ? ` (${ruleLabel(d.seriesRule, d.date).toLowerCase()})` : ''}.`
              : 'Only this date changes. The rest of the series stays as it is.'
          }
          className="max-w-110"
        >
          <Select value={scope} onValueChange={(v) => setScope(v as 'this' | 'later')}>
            <SelectTrigger id="ev-scope" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="this">This date only</SelectItem>
              <SelectItem value="later">This and later dates</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? 'Saving…' : confirming ? 'Confirm show' : d.id ? 'Save changes' : d.hold ? 'Hold the date' : 'Add to calendar'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onDone()} disabled={busy}>
          Cancel
        </Button>
        {d.id && (
          <Button type="button" variant="destructive" size="sm" onClick={remove} disabled={busy} className="ml-auto">
            {wasHold ? 'Release hold' : 'Delete event'}
          </Button>
        )}
      </div>
    </form>
  )
}
