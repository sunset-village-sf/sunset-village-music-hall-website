// One-off: turn upcoming events that were marked as holds by hand into real
// holds. Bookers wrote them as "<show> <initials> [1st] HOLD", e.g.
// "Weep Wave DB 1st HOLD" or "Good Friends - TK HOLD". For each one this
// ticks Hold, sets Booked by to the team member with those initials, sets the
// priority ("1st" → first call), and leaves just the show's name as the title.
// Only titles whose last word is exactly "Hold" or "HOLD" count.
//
//   DATABASE_URL=… node scripts/migrate-holds.mjs          # preview, changes nothing
//   DATABASE_URL=… node scripts/migrate-holds.mjs --apply  # make the changes
//
// Initials are matched against names on the Team page ("Danny Berliner" → DB).
// If any don't match, --apply stops: add the person or fix their name on the
// Team page first (or pass --skip-unmatched to leave Booked by blank for them).
// Afterwards press "Sync Google Calendar" in /admin/events. Safe to re-run:
// events that are already holds are skipped.

import { neon } from '@neondatabase/serverless'
import { initialsOf, ordinal } from '../lib/data/events.ts'

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const apply = process.argv.includes('--apply')
const skipUnmatched = process.argv.includes('--skip-unmatched')
const sql = neon(process.env.DATABASE_URL)

// <name> [-] [INITIALS] [1st|2nd|3rd|Nth] Hold|HOLD
const HOLD_TITLE = /^(.*?)(?:\s+-?\s*([A-Z]{2,3}))?(?:\s+(\d+)(?:st|nd|rd|th))?\s+(?:Hold|HOLD)$/

/** The parts of a hand-written hold title, or null if it isn't one. */
function parse(title) {
  const m = title.trim().match(HOLD_TITLE)
  if (!m) return null
  const name = m[1].replace(/\s*[-–—:|·/,]+$/, '').trim()
  return name ? { name, initials: m[2] ?? null, rank: m[3] ? Number(m[3]) : null } : null
}

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
const [rows, team] = await Promise.all([
  sql.query(`select id, title, date from events where date >= $1 and not hold order by date`, [today]),
  sql.query(`select id, name from admins order by id`),
])
const byInitials = new Map()
for (const t of team) {
  const key = initialsOf(t.name)
  byInitials.set(key, byInitials.has(key) ? 'ambiguous' : t)
}

const found = rows
  .map((r) => ({ ...r, ...parse(r.title) }))
  .filter((r) => r.name)
  .map((r) => ({ ...r, booker: r.initials ? (byInitials.get(r.initials) ?? null) : null }))

console.log(`Team initials: ${team.map((t) => `${initialsOf(t.name)} = ${t.name}`).join(', ')}\n`)
if (!found.length) {
  console.log(`No upcoming events with "Hold" or "HOLD" as the title's last word (checked ${rows.length}).`)
  process.exit(0)
}

let unmatched = 0
for (const r of found) {
  const who = !r.initials
    ? 'no initials'
    : r.booker === 'ambiguous'
      ? `${r.initials}: two people on the team have these initials`
      : r.booker
        ? `booked by ${r.booker.name}`
        : `${r.initials}: nobody on the team with these initials`
  if (r.initials && (!r.booker || r.booker === 'ambiguous')) unmatched++
  const rank = r.rank ? `, ${ordinal(r.rank)} priority` : ''
  console.log(`${r.date}  ${JSON.stringify(r.title)}\n            → hold "${r.name}", ${who}${rank}`)
}

if (!apply) {
  console.log(`\n${found.length} to change${unmatched ? `, ${unmatched} with initials that don't match the team` : ''}. Nothing changed yet: run again with --apply.`)
  process.exit(0)
}
if (unmatched && !skipUnmatched) {
  console.error(
    `\n${unmatched} hold(s) have initials that don't match anyone on the team. Nothing changed.\n` +
      'Add the person (or fix their name) on the Team page and preview again, or pass --skip-unmatched to leave Booked by blank for those.',
  )
  process.exit(1)
}

for (const r of found) {
  const booker = r.booker && r.booker !== 'ambiguous' ? r.booker.id : null
  await sql.query(
    `update events set hold = true, title = $2, booked_by = coalesce($3, booked_by), hold_rank = $4,
       updated_at = now(), updated_by = 'Hold migration'
     where id = $1 and not hold`,
    [r.id, r.name, booker, r.rank],
  )
}
// Number each date's holds 1, 2, 3…: the ranks written in the titles first, then the rest by when they were added.
await sql.query(
  `update events e set hold_rank = r.n
   from (select id, row_number() over (partition by date order by hold_rank nulls last, created_at) as n
         from events where hold and date >= $1) r
   where e.id = r.id and e.hold_rank is distinct from r.n`,
  [today],
)
console.log(`\nMarked ${found.length} as holds. Now press "Sync Google Calendar" in /admin/events.`)
