// Vercel cron, hourly: GET /api/social-cron (see vercel.json). Makes the
// Monday What's up draft on Sunday and each show's flyer-post draft a day
// before it's due, emails the team previews, and posts what's due (or, until
// Facebook/Instagram is connected, sends it to the team to post by hand).
// See lib/server/social/posts.ts. Vercel signs cron calls with CRON_SECRET.

import { hasDb } from '../db'
import { header, type VercelReq, type VercelRes } from '../http'
import { runSchedule } from '../social/posts'

export default async function handler(req: VercelReq, res: VercelRes) {
  const secret = process.env.CRON_SECRET
  if (!secret || header(req, 'authorization') !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  if (!hasDb()) return res.status(200).json({ ok: true, skipped: 'Not configured' })
  try {
    return res.status(200).json({ ok: true, ...(await runSchedule()) })
  } catch (e) {
    console.error('social-cron failed', e)
    return res.status(500).json({ ok: false, error: (e as Error).message })
  }
}
