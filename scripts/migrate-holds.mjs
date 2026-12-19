// One-off: turn upcoming events that were marked as holds by hand into real
// holds. Bookers wrote them as "<show> <initials> [1st|2nd] hold", e.g.
// "Weep Wave DB 1st HOLD" or "Good Friends - TK HOLD". For each one this
// ticks Hold, sets Booked by, sets the priority ("1st" → first call), and
// leaves just the show's name as the title. Only titles ending in the word
// hold (any case) with one of the given bookers' initials before it count.
//
// Say whose initials are whose, by their email on the Team page:
//
//   DATABASE_URL=… node scripts/migrate-holds.mjs --booker DB=danny@… --booker TK=tom@…           # preview
//   DATABASE_URL=… node scripts/migrate-holds.mjs --booker DB=danny@… --booker TK=tom@… --apply   # change
//
// If an email isn't on the Team page, it stops: add the person first.
// Afterwards press "Sync Google Calendar" in /admin/events. Safe to re-run:
// events that are already holds are skipped.

import { neon } from '@neondatabase/serverless'
import { ordinal } from '../lib/data/events.ts'

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const args = process.argv.slice(2)
const apply = args.includes('--apply')
const sql = neon(process.env.DATABASE_URL)

// --booker DB=email: initials → email on the Team page.
const emails = new Map()
args.forEach((a, i) => {
  if (a !== '--booker') return
  const [initials, email] = String(args[i + 1] ?? '').split('=')
  if (!/^[A-Z]{2,3}$/.test(initials ?? '') || !email?.includes('@')) {
    console.error(`--booker needs INITIALS=email, e.g. --booker DB=danny@example.com (got "${args[i + 1] ?? ''}")`)
    process.exit(1)
  }
  emails.set(initials, email.trim().toLowerCase())
})
if (!emails.size) {
  console.error('Say whose initials are whose: --booker DB=email --booker TK=email')
  process.exit(1)
}

const team = await sql.query(`select id, name, lower(email) as email from admins`)
const bookers = new Map()
for (const [initials, email] of emails) {
  const person = team.find((t) => t.email === email)
  if (!person) {
    console.error(`${email} (${initials}) isn't on the Team page. Add them there first. Nothing changed.`)
    process.exit(1)
  }
  bookers.set(initials, person)
}
console.log([...bookers].map(([i, p]) => `${i} = ${p.name}`).join(', ') + '\n')

// <name> [-] INITIALS [1st|2nd] hold
const INITIALS = [...bookers.keys()].join('|')
const HOLD_TITLE = new RegExp(String.raw`^(.*?)\s+-?\s*(${INITIALS})(?:\s+(1st|2nd))?\s+hold$`, 'i')

/** The parts of a hand-written hold title, or null if it isn't one. */
function parse(title) {
  const m = title.trim().match(HOLD_TITLE)
  if (!m) return null
  const name = m[1].replace(/\s*[-–—:|·/,]+$/, '').trim()
  return name ? { name, initials: m[2].toUpperCase(), rank: m[3] ? Number.parseInt(m[3]) : null } : null
}

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
const rows = await sql.query(`select id, title, date from events where date >= $1 and not hold order by date`, [today])
const found = rows.map((r) => ({ ...r, ...parse(r.title) })).filter((r) => r.name)
// Titles that end in "hold" but don't fit the pattern: shown so nothing is missed silently.
const skipped = rows.filter((r) => /\bhold$/i.test(r.title.trim()) && !parse(r.title))

if (!found.length) {
  console.log(`No upcoming events like "<show> ${[...bookers.keys()][0]} 1st HOLD" (checked ${rows.length}).`)
}
for (const r of found) {
  const rank = r.rank ? `, ${ordinal(r.rank)} priority` : ''
  console.log(`${r.date}  ${JSON.stringify(r.title)}\n            → hold "${r.name}", booked by ${bookers.get(r.initials).name}${rank}`)
}
for (const r of skipped) console.log(`${r.date}  ${JSON.stringify(r.title)}\n            → left alone: ends in hold but has no booker's initials`)
if (!found.length) process.exit(0)

if (!apply) {
  console.log(`\n${found.length} to change. Nothing changed yet: run again with --apply.`)
  process.exit(0)
}

for (const r of found) {
  const booker = bookers.get(r.initials).id
  await sql.query(
    `update events set hold = true, title = $2, booked_by = $3, hold_rank = $4,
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
