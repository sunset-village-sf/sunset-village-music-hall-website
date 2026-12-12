import handler from '@/lib/server/handlers/admin'
import { route } from '@/lib/server/adapter'

export const dynamic = 'force-dynamic'
// A repeating event can save up to 52 events and update each on Google Calendar.
export const maxDuration = 60

const h = route(handler)
export { h as GET, h as POST }
