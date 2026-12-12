// Instagram/Facebook posts: drafts, the automatic schedule, publishing.
//
//   What's up   every Monday at 10am Pacific: the image of the next two weeks'
//               shows (whats-up-image.tsx) and its caption. The draft appears
//               Sunday morning and the team gets a preview to edit or skip it.
//   Flyer post  about 48 hours before each show (on the website, "Post the
//               flyer" on, with a flyer): the flyer and a caption. The draft
//               appears a day earlier with a preview to the team.
//   Promote     a button on each event: the same flyer post as a draft that
//               goes out only when someone presses Post.
//
// Automatic posts go out on their own at their time unless someone skips them
// (settings key social_auto 'off' stops them all). Until Facebook/Instagram is
// connected (meta.ts), a due post isn't posted: the team gets an email with
// the image and caption to post by hand.
//
// Statuses: scheduled (automatic, waiting for its time) · draft (Promote;
// waits for Post) · skipped · posted · failed · manual (due, not connected;
// the team was sent it to post by hand).

import 'server-only'
import sharp from 'sharp'
import { put } from '@vercel/blob'
import { query, getSettings } from '../db'
import { loadContent } from '../content'
import { alertRecipients } from '../alerts'
import { sendEmail, SITE_URL } from '../email'
import { hasMeta, publishPhoto } from './meta'
import { renderWhatsUp, W, H } from './whats-up-image'
import { flyerCaption, whatsUpCaption, whatsUpEvents } from '@/lib/social'
import { showsOn, type VillageEvent } from '@/lib/data/events'
import { todayISO } from '@/lib/events'
import tokens from '@/lib/tokens.json'

export interface SocialPost {
  id: number
  kind: 'whats_up' | 'event'
  event_id: string | null
  window_start: string | null
  auto: boolean
  run_at: string | null
  status: 'scheduled' | 'draft' | 'skipped' | 'posted' | 'failed' | 'manual'
  image_url: string | null
  caption: string
  caption_edited: boolean
  fb_id: string | null
  ig_id: string | null
  error: string | null
  posted_at: string | null
  updated_by: string | null
}

/** What's up posts go out at this hour (Pacific) on Mondays. */
export const WHATS_UP_HOUR = 10
const FLYER_HOURS_BEFORE = 48
/** A show added late still gets a flyer post if it's at least this far off. */
const LATEST_HOURS_BEFORE = 6

export const socialAutoOn = async () => (await getSettings()).social_auto !== 'off'

// ── Images ──────────────────────────────────────────────────────────────

async function store(name: string, jpeg: Buffer) {
  const blob = await put(`social/${name}.jpg`, jpeg, { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true })
  return blob.url
}

const toJpeg = (img: Buffer) => sharp(img).flatten({ background: tokens.color.fog.value }).jpeg({ quality: 90 }).toBuffer()

/** The flyer as a 1080×1350 JPEG (Instagram takes JPEG only): shown whole over a blurred copy of itself, as on the site. */
async function flyerJpeg(flyer: string) {
  const res = await fetch(flyer.startsWith('/') ? `${SITE_URL}${flyer}` : flyer)
  if (!res.ok) throw new Error('Couldn’t load the flyer')
  const src = Buffer.from(await res.arrayBuffer())
  const back = await sharp(src).resize(W, H, { fit: 'cover' }).blur(40).modulate({ brightness: 0.8 }).toBuffer()
  const front = await sharp(src).resize(W, H, { fit: 'inside' }).toBuffer()
  return sharp(back).composite([{ input: front, gravity: 'centre' }]).jpeg({ quality: 90 }).toBuffer()
}

// ── Building posts from the calendar ───────────────────────────────────

async function upcomingEvents() {
  return (await loadContent()).events.filter((e) => e.date >= todayISO())
}

export async function buildWhatsUp(start: string) {
  const events = whatsUpEvents(await upcomingEvents(), start)
  if (!events.length) return null
  return {
    events,
    caption: whatsUpCaption(events),
    image: await store(`whats-up-${start}`, await toJpeg(await renderWhatsUp(events))),
  }
}

export async function buildFlyerPost(e: VillageEvent) {
  if (!e.flyer) return null
  return { caption: flyerCaption(e), image: await store(`flyer-${e.id}`, await flyerJpeg(e.flyer)) }
}

/** A preview PNG of the What's up image, for the admin (not stored). */
export async function whatsUpPreview(start: string) {
  const events = whatsUpEvents(await upcomingEvents(), start)
  return { events, caption: whatsUpCaption(events), png: events.length ? await renderWhatsUp(events) : null }
}

// ── Drafts ──────────────────────────────────────────────────────────────

export async function listPosts() {
  return query<SocialPost & { event_title: string | null; event_date: string | null }>(
    `select p.*, p.run_at::text as run_at, p.posted_at::text as posted_at, e.title as event_title, e.date as event_date
     from social_posts p left join events e on e.id = p.event_id
     where p.status in ('scheduled', 'draft', 'manual', 'failed') or p.updated_at > now() - interval '21 days'
     order by coalesce(p.run_at, p.created_at) desc limit 100`,
  )
}

/** A What's up draft by hand (from any date), posted only when someone presses Post. */
export async function whatsUpDraft(start: string, by: string) {
  const built = await buildWhatsUp(start)
  if (!built) throw new Error('No shows on the website in the two weeks from that date')
  const [row] = await query<{ id: number }>(
    `insert into social_posts (kind, window_start, auto, status, image_url, caption, updated_by)
     values ('whats_up', $1, false, 'draft', $2, $3, $4) returning id`,
    [start, built.image, built.caption, by],
  )
  return row.id
}

/** The next Monday on or after a date. */
export function nextMonday(iso: string) {
  const dow = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return addDays(iso, (8 - dow) % 7)
}

/** Promote: a hand-posted draft of an event's flyer post. */
export async function promoteEvent(eventId: string, by: string) {
  const e = (await loadContent()).events.find((x) => x.id === eventId)
  if (!e) throw new Error('That event no longer exists')
  const built = await buildFlyerPost(e)
  if (!built) throw new Error('Add a flyer to the event first: the post is the flyer.')
  const [row] = await query<{ id: number }>(
    `insert into social_posts (kind, event_id, auto, status, image_url, caption, updated_by)
     values ('event', $1, false, 'draft', $2, $3, $4) returning id`,
    [e.id, built.image, built.caption, by],
  )
  return row.id
}

export async function editPost(id: number, b: { caption?: string; skip?: boolean }, by: string) {
  const [p] = await query<SocialPost>(`select * from social_posts where id = $1`, [id])
  if (!p) throw new Error('That post no longer exists')
  if (p.status === 'posted') throw new Error('Already posted. Edit it on Instagram or Facebook.')
  if (typeof b.caption === 'string') {
    await query(`update social_posts set caption = $2, caption_edited = true, updated_at = now(), updated_by = $3 where id = $1`, [
      id,
      b.caption.slice(0, 2200),
      by,
    ])
  }
  if (typeof b.skip === 'boolean' && p.auto) {
    const status = b.skip ? 'skipped' : 'scheduled'
    await query(`update social_posts set status = $2, updated_at = now(), updated_by = $3 where id = $1`, [id, status, by])
  }
}

/** Rebuild the image (and the caption, unless someone edited it) from the calendar as it is now. */
export async function rebuildPost(id: number) {
  const [p] = await query<SocialPost>(`select * from social_posts where id = $1`, [id])
  if (!p) throw new Error('That post no longer exists')
  const built =
    p.kind === 'whats_up'
      ? await buildWhatsUp(p.window_start!)
      : await (async () => {
          const e = (await loadContent()).events.find((x) => x.id === p.event_id)
          return e ? buildFlyerPost(e) : null
        })()
  if (!built) throw new Error(p.kind === 'whats_up' ? 'No shows in these two weeks' : 'The event has no flyer, or is gone')
  await query(
    `update social_posts set image_url = $2, caption = case when caption_edited then caption else $3 end, updated_at = now() where id = $1`,
    [id, built.image, built.caption],
  )
}

/** Post it now (or try): to Facebook and Instagram when connected. */
export async function publishPost(id: number, by: string) {
  const [p] = await query<SocialPost>(`select * from social_posts where id = $1`, [id])
  if (!p) throw new Error('That post no longer exists')
  if (p.status === 'posted') throw new Error('Already posted')
  if (!hasMeta()) throw new Error('Facebook and Instagram aren’t connected yet. Download the image and copy the caption to post by hand.')
  if (!p.image_url) throw new Error('This post has no image')
  // Claim it so a double click or the scheduler can't post it twice.
  const claimed = await query(
    `update social_posts set status = 'posted', updated_at = now(), updated_by = $2 where id = $1 and status <> 'posted' returning id`,
    [id, by],
  )
  if (!claimed.length) throw new Error('Already posted')
  const r = await publishPhoto(p.image_url, p.caption)
  const ok = Boolean(r.instagram || r.facebook)
  await query(
    `update social_posts set status = $2, ig_id = $3, fb_id = $4, error = $5, posted_at = case when $6 then now() else posted_at end where id = $1`,
    [id, ok ? 'posted' : 'failed', r.instagram ?? null, r.facebook ?? null, r.errors.join(' · ') || null, ok],
  )
  return r
}

// ── The schedule (run hourly by /api/social-cron) ──────────────────────

const pacific = (d = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  )
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), dow: p.weekday }
}
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

async function tellTeam(subject: string, text: string, html: string) {
  const to = await alertRecipients('social')
  if (to.length) await sendEmail({ to, subject, text, html })
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const card = (intro: string, image: string | null, caption: string) =>
  `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;max-width:560px">
<p>${intro}</p>
${image ? `<p><a href="${esc(image)}"><img src="${esc(image)}" width="432" style="width:432px;max-width:100%;height:auto;border:1px solid #ccc"></a></p>` : ''}
<pre style="white-space:pre-wrap;font-family:inherit;background:#f4f2ee;padding:12px;border-radius:8px">${esc(caption)}</pre></div>`

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Sunday: Monday's What's up draft and its preview. */
async function planWhatsUp(now: Date) {
  const { date, dow, hour } = pacific(now)
  if (dow !== 'Sun' || hour < 9) return null
  const monday = addDays(date, 1)
  const [have] = await query(`select id from social_posts where kind = 'whats_up' and auto and window_start = $1`, [monday])
  if (have) return null
  const built = await buildWhatsUp(monday)
  const manage = `${SITE_URL}/admin/social`
  if (!built) {
    await query(
      `insert into social_posts (kind, window_start, auto, status, caption, error) values ('whats_up', $1, true, 'skipped', '', 'No shows in these two weeks')
       on conflict do nothing`,
      [monday],
    )
    await tellTeam('No What’s up post tomorrow: no shows', `There are no shows on the website in the two weeks from tomorrow, so no What’s up post goes out.\n\n${manage}`, `<p>There are no shows on the website in the two weeks from tomorrow, so no What’s up post goes out. <a href="${manage}">Social tab</a></p>`)
    return 'No shows: skipped'
  }
  const rows = await query<{ id: number; run_at: string }>(
    `insert into social_posts (kind, window_start, auto, status, run_at, image_url, caption)
     values ('whats_up', $1, true, 'scheduled', ($1 || ' ${String(WHATS_UP_HOUR).padStart(2, '0')}:00')::timestamp at time zone 'America/Los_Angeles', $2, $3)
     on conflict do nothing returning id, run_at::text`,
    [monday, built.image, built.caption],
  )
  if (!rows.length) return null
  const intro = `Tomorrow (${when(rows[0].run_at)}) this What’s up goes to Instagram and Facebook. To edit the caption or skip it, open <a href="${manage}">the Social tab</a> before then. Shows come from the calendar: edit the events to change them.`
  await tellTeam(`Preview: What’s up post going out tomorrow at ${WHATS_UP_HOUR}am`, `${intro.replace(/<[^>]+>/g, '')}\n\n${manage}\n\n${built.caption}`, card(intro, built.image, built.caption))
  return 'Made the What’s up draft'
}

/** Flyer posts: a draft a day before each one is due (48 hours before the show). */
async function planFlyers(now: Date) {
  const soon = (await upcomingEvents()).filter(
    (e) => e.flyer && showsOn(e, 'website') && e.flyerPost !== false && e.date <= addDays(pacific(now).date, 4),
  )
  const made: string[] = []
  for (const e of soon) {
    const [due] = await query<{ run_at: string; show: string }>(
      `select ((($1 || ' ' || $2)::timestamp at time zone 'America/Los_Angeles') - interval '${FLYER_HOURS_BEFORE} hours')::text as run_at,
              (($1 || ' ' || $2)::timestamp at time zone 'America/Los_Angeles')::text as show`,
      [e.date, e.startTime ?? '19:00'],
    )
    const show = Date.parse(due.show)
    let runAt = Date.parse(due.run_at)
    if (now.getTime() < runAt - 24 * 3600e3) continue // too early to make the draft
    if (show - now.getTime() < LATEST_HOURS_BEFORE * 3600e3) continue // too late to bother
    const [have] = await query(`select id from social_posts where kind = 'event' and auto and event_id = $1`, [e.id])
    if (have) continue
    // Added late: give the team an hour to look before it goes out.
    if (runAt < now.getTime() + 3600e3) runAt = now.getTime() + 3600e3
    const built = await buildFlyerPost(e)
    if (!built) continue
    const rows = await query<{ run_at: string }>(
      `insert into social_posts (kind, event_id, auto, status, run_at, image_url, caption)
       values ('event', $1, true, 'scheduled', $2, $3, $4) on conflict do nothing returning run_at::text`,
      [e.id, new Date(runAt).toISOString(), built.image, built.caption],
    )
    if (!rows.length) continue
    const manage = `${SITE_URL}/admin/social`
    const intro = `${when(rows[0].run_at)}, this post for “${esc(e.title)}” goes to Instagram and Facebook. To edit the caption or skip it, open <a href="${manage}">the Social tab</a> before then.`
    await tellTeam(`Preview: flyer post for ${e.title}`, `${intro.replace(/<[^>]+>/g, '')}\n\n${manage}\n\n${built.caption}`, card(intro, built.image, built.caption))
    made.push(e.title)
  }
  return made
}

/** Post what's due. Not connected: send it to the team to post by hand, once. */
async function publishDue(now: Date) {
  const due = await query<SocialPost>(
    `select * from social_posts where auto and status = 'scheduled' and run_at <= $1 order by run_at`,
    [now.toISOString()],
  )
  const done: string[] = []
  for (const p of due) {
    // The calendar may have changed since the draft: rebuild unless the post is gone stale.
    await rebuildPost(p.id).catch(() => {})
    if (!hasMeta()) {
      const [fresh] = await query<SocialPost>(`update social_posts set status = 'manual', updated_at = now() where id = $1 returning *`, [p.id])
      const intro = `It’s time for this ${p.kind === 'whats_up' ? 'What’s up' : 'flyer'} post, but Facebook and Instagram aren’t connected to the site yet. Please post it by hand: save the image and copy the caption.`
      await tellTeam(`Post this now: ${p.kind === 'whats_up' ? 'What’s up' : 'flyer post'}`, `${intro}\n\n${fresh.image_url}\n\n${fresh.caption}`, card(intro, fresh.image_url, fresh.caption))
      done.push(`#${p.id} sent to the team`)
      continue
    }
    const r = await publishPost(p.id, 'automatic').catch((e) => ({ errors: [(e as Error).message] }) as { errors: string[]; instagram?: string })
    if (r.errors.length) {
      await tellTeam('A social post didn’t fully go out', `Post #${p.id}: ${r.errors.join('; ')}. See ${SITE_URL}/admin/social`, `<p>Post #${p.id}: ${esc(r.errors.join('; '))}. See <a href="${SITE_URL}/admin/social">the Social tab</a>.</p>`)
    }
    done.push(`#${p.id} ${r.errors.length ? 'had errors' : 'posted'}`)
  }
  return done
}

export async function runSchedule(now = new Date()) {
  if (!(await socialAutoOn())) return { off: true }
  return { whatsUp: await planWhatsUp(now), flyers: await planFlyers(now), published: await publishDue(now) }
}
