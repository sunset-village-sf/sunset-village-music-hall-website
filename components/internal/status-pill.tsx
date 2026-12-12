import { Badge } from '@/components/ui/badge'

const TONES = {
  new: 'warning',
  replied: 'teal',
  booked: 'success',
  declined: 'muted',
  toured: 'sun',
  applied: 'pink',
  signed: 'success',
  passed: 'muted',
  paid: 'success',
  refunded: 'danger',
  'checked-in': 'success',
  subscribed: 'success',
  unsubscribed: 'muted',
  open: 'success',
  'coming-soon': 'yellow',
  scheduled: 'teal',
  draft: 'yellow',
  skipped: 'muted',
  posted: 'success',
  failed: 'danger',
  manual: 'warning',
} as const

/** Status label for internal lists. Unknown statuses render neutral. */
export function StatusPill({ status, children }: { status: string; children?: React.ReactNode }) {
  const tone = TONES[status as keyof typeof TONES] ?? 'paper'
  return (
    <Badge tone={tone} size="sm">
      {children ?? status.replace('-', ' ')}
    </Badge>
  )
}
