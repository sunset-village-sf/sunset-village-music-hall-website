'use client'

// The note for the next Village Voice: one note, kept on the server, saved as
// you type. The automatic Monday send and a send by hand both use it, and it's
// cleared once it goes out.
//
// Each save carries the version this page last saw. If the note went out or
// someone else changed it meanwhile, the server refuses and the editor shows
// both versions instead of quietly overwriting.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ConflictError, postJson } from '@/lib/admin/api'

export type NoteStatus = 'saved' | 'saving' | 'error' | 'conflict'

const SAVE_AFTER_MS = 800

/** Where the old by-hand composer kept its note, in this browser only. */
const OLD_LOCAL_KEY = 'sv-admin-voice-note'

export function useVoiceNote(saved: string | undefined, onSaved: () => void) {
  const [draft, setDraftState] = useState<string | null>(null)
  const [status, setStatus] = useState<NoteStatus>('saved')
  const [error, setError] = useState('')
  /** What's on the server now, when a save was refused. */
  const [theirs, setTheirs] = useState<string | null>(null)
  const [leftover, setLeftover] = useState('')

  const base = useRef<string | null>(null) // the server's version this page last saw
  const latest = useRef('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const inFlight = useRef(false)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  // First load, and later reloads while nothing is unsaved: take the server's note.
  useEffect(() => {
    if (saved === undefined) return
    if (base.current === null || (latest.current === base.current && !inFlight.current)) {
      base.current = saved
      latest.current = saved
      setDraftState(saved)
    }
  }, [saved])

  // A note typed into the old by-hand composer lives only in this browser. Offer it back once.
  useEffect(() => {
    try {
      const old = localStorage.getItem(OLD_LOCAL_KEY)?.trim()
      if (old) setLeftover(old)
    } catch {
      /* storage off */
    }
  }, [])
  const dropLeftover = useCallback(() => {
    setLeftover('')
    try {
      localStorage.removeItem(OLD_LOCAL_KEY)
    } catch {
      /* storage off */
    }
  }, [])

  const save = useCallback(async () => {
    clearTimeout(timer.current)
    if (inFlight.current || base.current === null) return
    const text = latest.current
    if (text === base.current) {
      setStatus('saved')
      return
    }
    inFlight.current = true
    setStatus('saving')
    try {
      await postJson('voice-schedule', { note: text, base: base.current })
      base.current = text
      setError('')
      onSavedRef.current()
      inFlight.current = false
      if (latest.current !== text) void save()
      else setStatus('saved')
    } catch (e) {
      inFlight.current = false
      if (e instanceof ConflictError) {
        setTheirs(String((e.data as { current?: string }).current ?? ''))
        setStatus('conflict')
      } else {
        setError((e as Error).message)
        setStatus('error')
      }
    }
  }, [])

  const setDraft = useCallback(
    (v: string) => {
      latest.current = v
      setDraftState(v)
      if (theirs !== null) return // waiting for a choice between versions
      setStatus('saving')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS)
    },
    [save, theirs],
  )

  /** After a refused save: keep what's typed here (over theirs), or take theirs. */
  const resolve = useCallback(
    (keep: 'mine' | 'theirs') => {
      if (theirs === null) return
      base.current = theirs
      setTheirs(null)
      if (keep === 'theirs') {
        latest.current = theirs
        setDraftState(theirs)
        setStatus('saved')
        onSavedRef.current()
      } else void save()
    },
    [save, theirs],
  )

  // Don't let the page close with a note that hasn't reached the server.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (base.current !== null && latest.current !== base.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  return { draft, setDraft, flush: save, status, error, theirs, resolve, leftover, dropLeftover }
}
