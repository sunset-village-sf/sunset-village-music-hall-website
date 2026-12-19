'use client'

// Shows by booker: everything one person booked (holds, upcoming and played
// shows) with tickets sold, for a period. Opens on your own shows. Who booked
// an event is set by "Booked by" in the event form.

import Link from 'next/link'
import { useState } from 'react'
import { getJson, type AdminUser } from '@/lib/admin/api'
import { useLoad } from '@/lib/admin/use-load'
import { dollars, todayISO } from '@/lib/events'
import { holdLabel, type VillageEvent } from '@/lib/data/events'
import { useAdmin } from '@/components/internal/admin-shell'
import { EmptyState, ErrorNote, FormField, Mono, PageHeader, Panel, Stat } from '@/components/internal/internal-ui'
import { downloadCsv } from '@/components/internal/admin/csv'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

type Booked = VillageEvent & { sold: number; revenue: number }

const year = Number(todayISO().slice(0, 4))
/** Each period as a [from, to] date range, inclusive; null means open-ended. */
const PERIODS = [
  { id: 'upcoming', label: 'Coming up', range: () => [todayISO(), null] },
  { id: 'this-year', label: String(year), range: () => [`${year}-01-01`, `${year}-12-31`] },
  { id: 'last-year', label: String(year - 1), range: () => [`${year - 1}-01-01`, `${year - 1}-12-31`] },
  { id: 'all', label: 'All time', range: () => [null, null] },
] as const satisfies readonly { id: string; label: string; range: () => [string | null, string | null] }[]
type Period = (typeof PERIODS)[number]['id']

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

const status = (e: Booked) => (e.hold ? holdLabel(e) : e.date < todayISO() ? 'Played' : 'Confirmed')

export default function BookedPage() {
  const { me, signedOut } = useAdmin()
  const { data, error } = useLoad(() => getJson<Booked[]>('booked-report'), signedOut)
  const team = useLoad(() => getJson<AdminUser[]>('admins'), signedOut)
  // A team member's id, or 'none' for shows nobody's recorded as booking.
  const [who, setWho] = useState<string>(String(me.admin.id))
  const [period, setPeriod] = useState<Period>('upcoming')

  const [from, to] = PERIODS.find((p) => p.id === period)!.range()
  const rows = (data ?? []).filter(
    (e) =>
      (who === 'none' ? !e.bookedBy : String(e.bookedBy) === who) &&
      (!from || e.date >= from) &&
      (!to || e.date <= to),
  )
  const name = who === 'none' ? 'Not set' : (team.data?.find((t) => String(t.id) === who)?.name ?? '')
  const holds = rows.filter((e) => e.hold).length
  const sold = rows.reduce((s, e) => s + e.sold, 0)
  const revenue = rows.reduce((s, e) => s + e.revenue, 0)

  const csv = () =>
    downloadCsv(`shows-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'booker'}-${period}.csv`, [
      ['Date', 'Show', 'Status', 'Tickets sold online', 'Online revenue'],
      ...rows.map((e) => [e.date, e.title, status(e), String(e.sold), (e.revenue / 100).toFixed(2)]),
    ])

  return (
    <>
      <PageHeader
        title="Shows by booker"
        description="Everything someone booked: holds, shows coming up and shows played, with online ticket sales."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={csv} disabled={!rows.length}>
              Download CSV
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link href="/admin/events">Back to events</Link>
            </Button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="mb-5 flex flex-wrap items-end gap-x-6 gap-y-4">
        <FormField label="Booked by" htmlFor="report-who" className="w-60">
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger id="report-who" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(team.data ?? []).map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
              <SelectItem value="none">Not set</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <ToggleGroup
          type="single"
          size="sm"
          spacing={2}
          value={period}
          onValueChange={(v) => v && setPeriod(v as Period)}
          aria-label="Period"
        >
          {PERIODS.map((p) => (
            <ToggleGroupItem key={p.id} value={p.id}>
              {p.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {data && (
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat label="Shows" value={rows.length - holds} />
            <Stat label="Holds" value={holds} />
            <Stat label="Tickets sold online" value={sold} />
            <Stat label="Online revenue" value={dollars(revenue)} />
          </div>
          <Panel title={name ? `${name}: ${PERIODS.find((p) => p.id === period)!.label.toLowerCase()}` : 'Shows'}>
            {rows.length === 0 ? (
              <EmptyState>
                {who === 'none' ? 'Every show in this period has a booker.' : 'Nothing booked in this period.'}
              </EmptyState>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Show</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Tickets</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell>
                        <Mono>{shortDate(e.date)}</Mono>
                      </TableCell>
                      <TableCell className="font-semibold">{e.title}</TableCell>
                      <TableCell>
                        <Badge tone={e.hold ? 'ink' : 'paper'} size="sm">
                          {status(e)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">{e.sold || '–'}</TableCell>
                      <TableCell className="text-right">{e.revenue ? dollars(e.revenue) : '–'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>
        </div>
      )}
    </>
  )
}
