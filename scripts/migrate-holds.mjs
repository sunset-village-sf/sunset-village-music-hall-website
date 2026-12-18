// One-off: turn upcoming events that were marked as holds by hand ("HOLD - Band",
// "[Hold] Band", "Band (hold)") into real holds: tick Hold, take the word out
// of the title. Only looks at "hold" as a tag at the start or end of the
// title, so a name like "The Hold Steady" is left alone.
//
//   DATABASE_URL=… node scripts/migrate-holds.mjs          # preview, changes nothing
//   DATABASE_URL=… node scripts/migrate-holds.mjs --apply  # make the changes
//
// Afterwards press "Sync Google Calendar" in /admin/events so the calendar
// shows them as "HOLD: name". Safe to re-run: holds already ticked are skipped.

import { neon } from '@neondatabase/serverless'

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL first.')
  process.exit(1)
}
const apply = process.argv.includes('--apply')
const sql = neon(process.env.DATABASE_URL)

const SEP = String.raw`[-–—:|·/,]`
const PATTERNS = [
  new RegExp(String.raw`^\s*[\[(]\s*hold\s*[\])]\s*${SEP}*\s*`, 'i'), // [Hold] Band, (HOLD) Band
  new RegExp(String.raw`^\s*hold\s*\??\s*${SEP}+\s*`, 'i'), // HOLD - Band, Hold: Band
  /^\s*HOLD\??\s+/, // HOLD Band (capitals only: "Hold Steady" stays)
  new RegExp(String.raw`\s*[\[(]\s*hold\s*\??\s*[\])]\s*$`, 'i'), // Band (hold)
  new RegExp(String.raw`\s*${SEP}+\s*hold\s*\??\s*$`, 'i'), // Band - HOLD
]

/** The title without its hold tag, or null if it has none. */
function untag(title) {
  let out = title
  for (const re of PATTERNS) out = out.replace(re, '')
  if (out === title) return null
  return out.replace(new RegExp(String.raw`^\s*${SEP}+\s*|\s*${SEP}+\s*$`, 'g'), '').trim() || 'TBD'
}

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
const rows = await sql.query(`select id, title, date from events where date >= $1 and not hold order by date`, [today])
const found = rows.map((r) => ({ ...r, clean: untag(r.title) })).filter((r) => r.clean)

if (!found.length) {
  console.log(`No upcoming events with "hold" in the title (checked ${rows.length}).`)
  process.exit(0)
}
for (const r of found) console.log(`${r.date}  ${JSON.stringify(r.title)}  →  hold: ${JSON.stringify(r.clean)}`)
if (!apply) {
  console.log(`\n${found.length} to change. Nothing changed yet: run again with --apply.`)
  process.exit(0)
}
for (const r of found) {
  await sql.query(
    `update events set hold = true, title = $2, updated_at = now(), updated_by = 'Hold migration' where id = $1 and not hold`,
    [r.id, r.clean],
  )
}
console.log(`\nMarked ${found.length} as holds. Now press "Sync Google Calendar" in /admin/events.`)
