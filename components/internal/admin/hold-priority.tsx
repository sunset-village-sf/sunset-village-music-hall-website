'use client'

// What else is on an event's date, and for holds, their priority. Shown in
// the event form as soon as a date is picked, so nobody has to check the
// calendar first. The order picked here is saved with the event.

import { useState } from 'react'
import { holdLabel, ordinal, type VillageEvent } from '@/lib/data/events'
import type { AdminUser } from '@/lib/admin/api'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** 'this' stands for the event being edited (it may not have an id yet). */
export const THIS = 'this'

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

/** Holds first, by priority; then confirmed shows. */
export const byRank = (a: VillageEvent, b: VillageEvent) =>
  Number(!a.hold) - Number(!b.hold) || (a.holdRank ?? 99) - (b.holdRank ?? 99) || a.title.localeCompare(b.title)

export function SameDate({
  date,
  title,
  hold,
  confirming,
  sameDay,
  order,
  onOrder,
  team,
  onRelease,
  busy,
}: {
  date: string
  title: string
  /** The event being edited is a hold. */
  hold: boolean
  /** A hold being confirmed: the other holds on its date may need releasing. */
  confirming: boolean
  /** Other events on this date. */
  sameDay: VillageEvent[]
  /** The holds on this date in priority order, THIS included when it's a hold. */
  order: string[]
  onOrder: (order: string[]) => void
  team: AdminUser[]
  onRelease: (e: VillageEvent) => void
  busy: boolean
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>(order)
  if (!sameDay.length) return null

  const byId = new Map(sameDay.map((e) => [e.id, e]))
  const otherHolds = sameDay.filter((e) => e.hold)
  const label = (id: string) => (id === THIS ? title || 'This hold' : (byId.get(id)?.title ?? ''))
  const details = (e: VillageEvent) => {
    const booker = team.find((t) => t.id === e.bookedBy)?.name
    return [e.time, booker && `booked by ${booker}`].filter(Boolean).join(' · ')
  }
  const move = (i: number, by: number) => {
    const next = [...draft]
    ;[next[i], next[i + by]] = [next[i + by]!, next[i]!]
    setDraft(next)
  }

  return (
    <Alert variant="warning" className="flex flex-col gap-3 font-normal">
      <p>
        <strong>
          {longDate(date)} already has {sameDay.length === 1 ? 'something' : `${sameDay.length} things`} on it.
        </strong>{' '}
        {hold && otherHolds.length
          ? 'Holds go in priority order: first call gets the date if they confirm.'
          : otherHolds.length
            ? 'If this show takes the date, release the holds below.'
            : 'Check it doesn’t clash.'}
      </p>
      <ul className="flex flex-col gap-1.5">
        {[...sameDay].sort(byRank).map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2">
            <Badge tone={e.hold ? 'ink' : 'paper'} size="sm">
              {e.hold ? holdLabel(e) : 'Confirmed'}
            </Badge>
            <span className="font-semibold">{e.title}</span>
            {details(e) && <span className="text-ink-2">{details(e)}</span>}
            {e.hold && (confirming || !hold) && (
              <Button type="button" variant="outline" size="sm" onClick={() => onRelease(e)} disabled={busy}>
                Release
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hold && otherHolds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>
            This hold will be <strong>{ordinal(order.indexOf(THIS) + 1)} priority</strong>.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDraft(order)
              setOpen(true)
            }}
          >
            Change priority…
          </Button>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Priority on {longDate(date)}</DialogTitle>
            <DialogDescription>
              First call gets the date if they confirm. Saved when you save this hold; the other holds’ calendar entries
              update too.
            </DialogDescription>
          </DialogHeader>
          <ol className="flex flex-col gap-2">
            {draft.map((id, i) => (
              <li key={id} className="flex items-center gap-3 rounded-lg border-2 border-ink bg-card px-3 py-2">
                <span className="w-10 shrink-0 font-semibold">{ordinal(i + 1)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {label(id)}
                  {id === THIS && <span className="text-ink-2"> (this hold)</span>}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${label(id)} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${label(id)} down`}
                  disabled={i === draft.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </Button>
              </li>
            ))}
          </ol>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onOrder(draft)
                setOpen(false)
              }}
            >
              Use this order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Alert>
  )
}
