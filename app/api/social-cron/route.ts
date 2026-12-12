import handler from '@/lib/server/handlers/social-cron'
import { route } from '@/lib/server/adapter'

export const dynamic = 'force-dynamic'
// Builds images and may post several things to Instagram/Facebook in one run.
export const maxDuration = 120

const h = route(handler)
export { h as GET }
