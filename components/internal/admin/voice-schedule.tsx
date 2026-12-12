'use client'

// The automatic Village Voice: every other Monday at 6am Pacific, covering the
// next two weeks. The team gets a preview the Sunday before. Here: turn it
// on or off, skip the next issue, see it, and write the note for the next
// issue (the only note: a send by hand uses it too; see use-voice-note.ts).

import { useEffect, useState } from 'react'
import { getJson, postJson } from '@/lib/admin/api'
import { useLoad } from '@/lib/admin/use-load'
import { useAdmin } from '@/components/internal/admin-shell'
import { useVoiceNote } from '@/lib/admin/use-voice-note'
import { ErrorNote, FormField, Panel } from '@/components/internal/internal-ui'
import { EmailPreview } from '@/components/internal/admin/email-preview'
import { NoteEditor, noteHint } from '@/components/internal/admin/note-editor'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

interface VoiceState {
  auto: boolean
  next: string
  end: string
  skipped: boolean
  note: string
  previewSent: boolean
}

const nice = (iso: string, weekday = true) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', {
    ...(weekday && { weekday: 'long' }),
    month: 'long',
    day: 'numeric',
  })

const saveLabel = { saved: 'Saved', saving: 'Saving…', error: 'Not saved', conflict: 'Not saved' } as const

export function VoiceSchedule({ noteVersion, onNoteSaved }: { noteVersion: number; onNoteSaved: () => void }) {
  const { me, signedOut } = useAdmin()
  const { data, error, reload } = useLoad(() => getJson<VoiceState>('voice-schedule'), signedOut)
  const note = useVoiceNote(data?.note, onNoteSaved)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [preview, setPreview] = useState<{ html: string; defaultSubject: string; shows: number } | null>(null)
  const [showPreview, setShowPreview] = useState(false)


  // The note was saved or sent elsewhere on the page: pick up the server's state.
  useEffect(() => {
    if (noteVersion) reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteVersion])

  useEffect(() => {
    if (!showPreview || !data) return
    let live = true
    const t = setTimeout(() => {
      // Built with the saved note, so the preview is exactly what will go out.
      postJson<{ html: string; defaultSubject: string; shows: number }>('voice-preview', {
        start: data.next,
        days: 14,
      })
        .then((p) => live && setPreview(p))
        .catch((e) => live && setErr((e as Error).message))
    }, 350)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [showPreview, data, noteVersion])

  async function save(patch: Record<string, unknown>, done: string) {
    setBusy(true)
    setErr('')
    setMsg('')
    try {
      await postJson('voice-schedule', patch)
      setMsg(done)
      reload()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!data) return <ErrorNote>{error}</ErrorNote>
  const when = `${nice(data.next)} at 6am`

  return (
    <Panel title="Automatic Village Voice">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            id="voice-auto"
            checked={data.auto}
            disabled={busy}
            onCheckedChange={(on) =>
              save({ auto: on }, on ? 'The Village Voice will go out automatically again.' : 'Automatic sending is off.')
            }
          />
          <Label htmlFor="voice-auto" className="font-normal">
            Send it automatically every other Monday at 6am (Pacific), covering the next two weeks
          </Label>
        </div>

        {data.auto ? (
          <p>
            {data.skipped ? (
              <>
                <b>The {nice(data.next, false)} issue is skipped.</b> The next one after that is two weeks later.
              </>
            ) : (
              <>
                <b>Next issue: {when}</b>, covering {nice(data.next, false)} to {nice(data.end, false)}. The team gets a
                preview the day before
                {data.previewSent ? ' (it’s been sent)' : ''}. Issues with no shows are skipped.
              </>
            )}
          </p>
        ) : (
          <p className="text-ink-2">Off. Send issues by hand below.</p>
        )}

        {data.auto && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                save(
                  { skip: !data.skipped },
                  data.skipped ? `The ${nice(data.next, false)} issue will go out.` : `Skipped the ${nice(data.next, false)} issue.`,
                )
              }
            >
              {data.skipped ? 'Don’t skip it' : `Skip the ${nice(data.next, false)} issue`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowPreview(!showPreview)} aria-expanded={showPreview}>
              {showPreview ? 'Hide preview' : 'Preview it'}
            </Button>
          </div>
        )}

        <FormField
          label="Note for the next issue (optional)"
          htmlFor="voice-auto-note"
          hint={`${
            data.auto && !data.skipped
              ? `Goes in the ${nice(data.next, false)} issue, or in one you send by hand below if that goes first.`
              : 'Goes in the next issue that goes out, including one you send by hand below.'
          } Shown in a card above the shows, saved as you type, and cleared once it’s sent. ${noteHint}`}
        >
          {note.leftover && (
            <Alert variant="warning" className="mb-2 flex flex-col gap-2 font-normal">
              <p>
                This browser has a note that was typed into the old by-hand box and never sent. It isn’t in any issue.
              </p>
              <p className="whitespace-pre-line text-ink-2">{note.leftover}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    note.setDraft(note.draft ? `${note.draft}\n\n${note.leftover}` : note.leftover)
                    note.dropLeftover()
                  }}
                >
                  Use it in this note
                </Button>
                <Button size="sm" variant="ghost" onClick={note.dropLeftover}>
                  Discard it
                </Button>
              </div>
            </Alert>
          )}
          <NoteEditor
            id="voice-auto-note"
            value={note.draft ?? ''}
            onChange={note.setDraft}
            onBlur={() => void note.flush()}
            uploads={me.uploads}
            rows={5}
          />
          <p className="mt-1 meta text-ink-2" aria-live="polite">
            {saveLabel[note.status]}
            {note.status === 'error' && `: ${note.error}`}
          </p>
        </FormField>
        {note.theirs !== null && (
          <Alert variant="warning" className="flex flex-col gap-2 font-normal">
            <p>
              <b>The saved note changed since you opened this page:</b> it went out in an issue, or someone else edited
              it. What’s saved now:
            </p>
            <p className="whitespace-pre-line text-ink-2">{note.theirs || '(empty)'}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => note.resolve('mine')}>
                Save mine instead
              </Button>
              <Button size="sm" variant="ghost" onClick={() => note.resolve('theirs')}>
                Use what’s saved
              </Button>
            </div>
          </Alert>
        )}

        {msg && (
          <Alert variant="info" className="font-normal">
            {msg}
          </Alert>
        )}
        <ErrorNote>{err}</ErrorNote>
        {showPreview && preview && (
          <EmailPreview
            title="Next automatic issue"
            html={preview.html}
            subject={preview.shows ? preview.defaultSubject : 'No shows in these two weeks: this issue will be skipped'}
          />
        )}
      </div>
    </Panel>
  )
}
