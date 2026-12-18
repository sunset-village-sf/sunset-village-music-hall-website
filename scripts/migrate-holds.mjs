// One-off: turn upcoming events that were marked as holds by hand, with "Hold"
// or "HOLD" as the title's last word ("Low Tide Choir HOLD"), into real holds:
// tick Hold and take the word off the title. Nothing else counts, so a name
// like "The Hold Steady" or "Hold Me Closer" is left alone.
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

// "Band Hold", "Band HOLD", "Band - HOLD": the last word, exactly "Hold" or "HOLD".
const LAST_WORD = /^(.*\S)\s+(?:Hold|HOLD)$/

/** The title without its last-word "Hold", or null if it doesn't end that way. */
function untag(title) {
  const m = title.trim().match(LAST_WORD)
  if (!m) return null
  // Drop a separator left dangling before it: "Band - HOLD" → "Band".
  return m[1].replace(/\s*[-–—:|·/,]+$/, '').trim() || null
}

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
const rows = await sql.query(`select id, title, date from events where date >= $1 and not hold order by date`, [today])
const found = rows.map((r) => ({ ...r, clean: untag(r.title) })).filter((r) => r.clean)

if (!found.length) {
  console.log(`No upcoming events with "Hold" or "HOLD" as the title's last word (checked ${rows.length}).`)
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
