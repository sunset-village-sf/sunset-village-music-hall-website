'use client'

// Instagram and Facebook posts made from the calendar (lib/server/social):
// the automatic Monday What's up and 48-hour flyer posts, drafts made with an
// event's Promote button, and a What's up made by hand. Edit a caption, skip
// an automatic post, post now, or download the image to post by hand.

import { useEffect, useState } from 'react'
import { getJson, postJson } from '@/lib/admin/api'
import { useLoad } from '@/lib/admin/use-load'
import { useAdmin } from '@/components/internal/admin-shell'
import { EmptyState, ErrorNote, FormField, PageHeader, Panel } from '@/components/internal/internal-ui'
import { StatusPill } from '@/components/internal/status-pill'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

interface Post {
  id: number
  kind: 'whats_up' | 'event'
  event_id: string | null
  event_title: string | null
  window_start: string | null
  auto: boolean
  run_at: string | null
  status: string
  image_url: string | null
  caption: string
  error: string | null
  posted_at: string | null
  updated_by: string | null
}
interface State {
  posts: Post[]
  connected: boolean
  auto: boolean
  nextMonday: string
}

const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Posts automatically',
  draft: 'Draft',
  skipped: 'Skipped',
  posted: 'Posted',
  failed: 'Didn’t post',
  manual: 'Sent to the team to post by hand',
}

const niceDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function PostCard({ p, connected, focus, onChanged }: { p: Post; connected: boolean; focus: boolean; onChanged: () => void }) {
  const [caption, setCaption] = useState(p.caption)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => setCaption(p.caption), [p.caption])
  const changed = caption !== p.caption
  const done = p.status === 'posted'

  async function act(what: string, action: string, body: Record<string, unknown>, ok: string) {
    setBusy(what)
    setErr('')
    setNote('')
    try {
      await postJson(action, { id: p.id, ...body })
      setNote(ok)
      onChanged()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const title = p.kind === 'whats_up' ? `What’s up from ${p.window_start ? niceDay(p.window_start) : '?'}` : `Flyer: ${p.event_title ?? 'deleted event'}`
  return (
    <li
      id={`post-${p.id}`}
      className={`flex flex-wrap gap-5 py-5 ${focus ? 'rounded-xl bg-paper px-4' : ''}`}
      ref={(el) => {
        if (focus && el) el.scrollIntoView({ block: 'start' })
      }}
    >
      {p.image_url ? (
        <a href={p.image_url} target="_blank" rel="noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.image_url} alt="" width={216} height={270} className="h-auto w-54 rounded-md border-2 border-ink" />
        </a>
      ) : (
        <div className="w-54 shrink-0" />
      )}
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{title}</span>
          <StatusPill status={p.status}>{STATUS_LABEL[p.status] ?? p.status}</StatusPill>
          <span className="text-meta text-ink-2">
            {done && p.posted_at
              ? `Posted ${whenText(p.posted_at)}`
              : p.auto && p.run_at
                ? `${p.status === 'scheduled' ? 'Goes out' : 'Was due'} ${whenText(p.run_at)}`
                : p.auto
                  ? ''
                  : 'Made by hand: goes out only when you press Post'}
          </span>
        </div>
        {p.error && <p className="text-meta text-ink-2">{p.error}</p>}
        <FormField label="Caption" htmlFor={`cap-${p.id}`} hint={`${caption.length} / 2,200 characters`}>
          <Textarea
            density="compact"
            id={`cap-${p.id}`}
            rows={8}
            value={caption}
            disabled={done}
            onChange={(e) => setCaption(e.target.value)}
          />
        </FormField>
        <ErrorNote>{err}</ErrorNote>
        {note && (
          <Alert variant="info" className="font-normal">
            {note}
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          {changed && (
            <Button size="sm" disabled={!!busy} onClick={() => act('save', 'social-save', { caption }, 'Saved the caption.')}>
              {busy === 'save' ? 'Saving…' : 'Save caption'}
            </Button>
          )}
          {!done && connected && (
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy || changed}
              title={changed ? 'Save the caption first' : undefined}
              onClick={() =>
                confirm('Post this to Instagram and Facebook now?') &&
                act('post', 'social-publish', {}, 'Posted to Instagram and Facebook.')
              }
            >
              {busy === 'post' ? 'Posting…' : 'Post now'}
            </Button>
          )}
          {p.auto && (p.status === 'scheduled' || p.status === 'skipped') && (
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={() =>
                act('skip', 'social-save', { skip: p.status !== 'skipped' }, p.status === 'skipped' ? 'It will go out after all.' : 'Skipped. It won’t go out.')
              }
            >
              {p.status === 'skipped' ? 'Don’t skip' : 'Skip it'}
            </Button>
          )}
          {!done && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              title="Make the image again from the calendar as it is now (and the caption, unless it was edited)"
              onClick={() => act('rebuild', 'social-rebuild', {}, 'Rebuilt from the calendar.')}
            >
              {busy === 'rebuild' ? 'Rebuilding…' : 'Rebuild from calendar'}
            </Button>
          )}
          {p.image_url && (
            <Button size="sm" variant="ghost" asChild>
              <a href={p.image_url} download>
                Download image
              </a>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigator.clipboard.writeText(caption).then(() => setNote('Caption copied.'))}
          >
            Copy caption
          </Button>
        </div>
      </div>
    </li>
  )
}

export default function SocialPage() {
  const { signedOut } = useAdmin()
  const { data, error, reload } = useLoad(() => getJson<State>('social'), signedOut)
  const [focus, setFocus] = useState<number | null>(null)
  const [start, setStart] = useState('')
  const [preview, setPreview] = useState<{ image: string | null; caption: string; shows: number } | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('post'))
    if (id) setFocus(id)
  }, [])
  useEffect(() => {
    if (data && !start) setStart(data.nextMonday)
  }, [data, start])

  async function run(what: string, fn: () => Promise<void>) {
    setBusy(what)
    setErr('')
    try {
      await fn()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  if (!data) return <ErrorNote>{error}</ErrorNote>
  const open = data.posts.filter((p) => ['scheduled', 'draft', 'manual', 'failed'].includes(p.status))
  const rest = data.posts.filter((p) => !open.includes(p))

  return (
    <>
      <PageHeader
        title="Social"
        description="Instagram and Facebook posts made from the calendar. Edit a caption, skip a post, or post now."
      />
      <div className="flex flex-col gap-5">
        <Panel title="Automatic posts">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Switch
                id="social-auto"
                checked={data.auto}
                disabled={!!busy}
                onCheckedChange={(on) => run('auto', async () => (await postJson('social-auto', { on }), reload()))}
              />
              <Label htmlFor="social-auto" className="font-normal">
                Every Monday at 10am, the What’s up of the next two weeks; about 48 hours before each show, its flyer
              </Label>
            </div>
            <p className="text-ink-2">
              Each one shows up here a day ahead, and the team gets a preview by email (choose who under Team → “Instagram
              &amp; Facebook post previews”). It goes out at its time unless someone skips it.
            </p>
            {!data.connected && (
              <Alert variant="warning" className="font-normal">
                Facebook and Instagram aren’t connected to the site yet. Until they are, nothing is posted: when a post is
                due, the team gets the image and caption by email to post by hand.
              </Alert>
            )}
          </div>
        </Panel>

        <Panel title="What’s up by hand">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-2">
              <FormField label="Two weeks from" htmlFor="wu-start" className="w-48">
                <Input density="compact" id="wu-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </FormField>
              <Button
                size="sm"
                variant="outline"
                className="mb-0.5"
                disabled={!!busy || !start}
                onClick={() =>
                  run('preview', async () => setPreview(await postJson<{ image: string | null; caption: string; shows: number }>('social-preview', { start })))
                }
              >
                {busy === 'preview' ? 'Building…' : 'Preview'}
              </Button>
              <Button
                size="sm"
                className="mb-0.5"
                disabled={!!busy || !start}
                onClick={() =>
                  run('draft', async () => {
                    const r = await postJson<{ id: number }>('social-draft', { start })
                    setFocus(r.id)
                    setPreview(null)
                    reload()
                  })
                }
              >
                {busy === 'draft' ? 'Making…' : 'Make a draft'}
              </Button>
            </div>
            <ErrorNote>{err}</ErrorNote>
            {preview &&
              (preview.image ? (
                <div className="flex flex-wrap gap-5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview.image} alt="What’s up preview" width={324} height={405} className="h-auto w-81 rounded-md border-2 border-ink" />
                  <pre className="min-w-0 flex-1 basis-64 text-ui whitespace-pre-wrap">{preview.caption}</pre>
                </div>
              ) : (
                <EmptyState>No shows on the website in those two weeks.</EmptyState>
              ))}
          </div>
        </Panel>

        <Panel title={`Coming up and drafts (${open.length})`}>
          {open.length === 0 ? (
            <EmptyState>Nothing waiting. Automatic posts show up here a day before they go out.</EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {open.map((p) => (
                <PostCard key={p.id} p={p} connected={data.connected} focus={focus === p.id} onChanged={reload} />
              ))}
            </ul>
          )}
        </Panel>

        {rest.length > 0 && (
          <Panel title="Recent">
            <ul className="divide-y divide-border">
              {rest.map((p) => (
                <PostCard key={p.id} p={p} connected={data.connected} focus={focus === p.id} onChanged={reload} />
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  )
}
