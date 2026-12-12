// The weekly "What's up" image: 1080×1350 PNG from the calendar, matching the
// hand-made Instagram posts (handoff spec in the PR). Rendered with Satori
// (next/og); text is measured with the real fonts so titles shrink before they
// wrap and nothing overflows.

import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import opentype from 'opentype.js'
import tokens from '@/lib/tokens.json'
import { categoryOf, dateParts } from '@/lib/events'
import type { VillageEvent } from '@/lib/data/events'
import { rangeLabel, secondLine, WHATS_UP_MAX_ROWS } from '@/lib/social'
import { site } from '@/lib/data/site'

export const W = 1080
export const H = 1350

const C = Object.fromEntries(Object.entries(tokens.color).map(([k, v]) => [k, (v as { value: string }).value])) as Record<
  string,
  string
>
const FILL = { music: C.sun, dj: C.yellow, community: C.teal, workshop: C.pink } as const

const ROOT = process.cwd()
// Read at run time; next.config.ts includes these folders in the deployed function.
const file = (...p: string[]) => readFileSync(path.join(/*turbopackIgnore: true*/ ROOT, ...p))
const font = (name: string) => file('lib/server/social/fonts', name)
const dataUrl = (buf: Buffer, type: string) => `data:${type};base64,${buf.toString('base64')}`

let assets: ReturnType<typeof loadAssets> | null = null
function loadAssets() {
  const f = {
    b500: font('bricolage-grotesque-latin-500-normal.woff'),
    b800: font('bricolage-grotesque-latin-800-normal.woff'),
    b500x: font('bricolage-grotesque-latin-ext-500-normal.woff'),
    b800x: font('bricolage-grotesque-latin-ext-800-normal.woff'),
    m700: font('montserrat-latin-700-normal.woff'),
    m700x: font('montserrat-latin-ext-700-normal.woff'),
    d500: font('dm-mono-latin-500-normal.woff'),
    d500x: font('dm-mono-latin-ext-500-normal.woff'),
  }
  const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  return {
    fonts: [
      { name: 'Bricolage', data: f.b500, weight: 500 as const },
      { name: 'Bricolage', data: f.b800, weight: 800 as const },
      { name: 'Bricolage', data: f.b500x, weight: 500 as const },
      { name: 'Bricolage', data: f.b800x, weight: 800 as const },
      { name: 'Montserrat', data: f.m700, weight: 700 as const },
      { name: 'Montserrat', data: f.m700x, weight: 700 as const },
      { name: 'DM Mono', data: f.d500, weight: 500 as const },
      { name: 'DM Mono', data: f.d500x, weight: 500 as const },
    ].map((x) => ({ ...x, data: ab(x.data), style: 'normal' as const })),
    measure: { b500: opentype.parse(ab(f.b500)), b800: opentype.parse(ab(f.b800)) },
    hero: dataUrl(file('lib/server/social/art/hero.jpg'), 'image/jpeg'),
    wordmark: dataUrl(file('public/brand/downloads/wordmark-on-dark.svg'), 'image/svg+xml'),
    sparkle: dataUrl(file('public/brand/downloads/sparkle-yellow.svg'), 'image/svg+xml'),
  }
}
const getAssets = () => (assets ??= loadAssets())

/** Sizes step down as the list grows (from the spec's table). */
function sizes(rows: number) {
  if (rows <= 6) return { stubW: 128, stubH: 100, title: 58, sub: 32, logo: 110, head: 150 }
  if (rows <= 8) return { stubW: 116, stubH: 88, title: 52, sub: 29, logo: 110, head: 150 }
  if (rows <= 9) return { stubW: 108, stubH: 80, title: 47, sub: 26, logo: 110, head: 150 }
  if (rows <= 10) return { stubW: 104, stubH: 76, title: 44, sub: 24, logo: 98, head: 132 }
  return { stubW: 98, stubH: 70, title: 41, sub: 22.5, logo: 92, head: 124 }
}

const PAD = 60
const GAP = 26
const TITLE_TRACK = -0.03 // × font size
const FOOTER = 106
const WAVE = 34
/** Smallest a title shrinks to (share of its size) before it wraps instead. */
const MIN_TITLE = 0.72

function width(f: opentype.Font, text: string, size: number, track = 0) {
  return f.getAdvanceWidth(text, size, { kerning: true }) + track * size * Math.max(0, text.length - 1)
}

/** Fit a title on one line by shrinking it, down to MIN_TITLE; past that it wraps at that size. */
function fitTitle(f: opentype.Font, text: string, size: number, max: number) {
  const w = width(f, text, size, TITLE_TRACK)
  return w <= max ? size : Math.max(size * MIN_TITLE, (size * max) / w)
}

/** Break into at most two lines; the second ends in "…" if the text doesn't fit. */
function twoLines(f: opentype.Font, text: string, size: number, max: number) {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i]
    if (width(f, next, size) <= max || !cur) {
      cur = next
      continue
    }
    lines.push(cur)
    cur = words[i]
    if (lines.length === 1) continue
  }
  if (cur) lines.push(cur)
  if (lines.length <= 2) return lines
  let last = lines.slice(1).join(' ')
  while (last && width(f, `${last}…`, size) > max) last = last.replace(/\s*\S+$/, '')
  return [lines[0], `${last}…`]
}

/** The date badge: a category-colored ticket stub with a notch on each side. */
function Stub({ e, w, h }: { e: VillageEvent; w: number; h: number }) {
  const { dow, day, month } = dateParts(e.date)
  const notch = Math.round(h * 0.1)
  const ls = Math.round(h * 0.2)
  const label = { fontFamily: 'Montserrat', fontWeight: 700, fontSize: ls, letterSpacing: ls * 0.12, lineHeight: 1 }
  return (
    <div style={{ display: 'flex', position: 'relative', width: w, height: h, flexShrink: 0 }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          width: w,
          height: h,
          borderRadius: 14,
          background: FILL[categoryOf(e)],
          color: C.ink,
        }}
      >
        <div style={{ ...label, display: 'flex', paddingLeft: ls * 0.12 }}>{dow}</div>
        <div
          style={{
            display: 'flex',
            fontFamily: 'Bricolage',
            fontWeight: 800,
            fontSize: Math.round(h * 0.46),
            lineHeight: 0.95,
            letterSpacing: -0.03 * h * 0.46,
            margin: `${Math.round(h * 0.03)}px 0`,
          }}
        >
          {String(day)}
        </div>
        <div style={{ ...label, display: 'flex', paddingLeft: ls * 0.12 }}>{month}</div>
      </div>
      {[-notch, w - notch].map((left) => (
        <div
          key={left}
          style={{
            position: 'absolute',
            left,
            top: h / 2 - notch,
            width: notch * 2,
            height: notch * 2,
            borderRadius: notch,
            background: C.fog,
          }}
        />
      ))}
    </div>
  )
}

/** Fog scallops cut into the bottom of the hero (the site's wave, inverted). */
const WAVE_PATH = `M1440 14 q-45 26 -90 0 ${'t-90 0 '.repeat(15)}V40 H1440 Z`

export async function renderWhatsUp(events: VillageEvent[]): Promise<Buffer> {
  const a = getAssets()
  const more = events.length > WHATS_UP_MAX_ROWS ? events.length - (WHATS_UP_MAX_ROWS - 1) : 0
  const shown = more ? events.slice(0, WHATS_UP_MAX_ROWS - 1) : events
  const rows = shown.length + (more ? 1 : 0)
  const s = sizes(rows)
  const textW = W - PAD * 2 - s.stubW - GAP
  const range = events.length ? rangeLabel(events[0].date, events[events.length - 1].date).toUpperCase() : ''
  const heroH = 34 + s.logo + Math.round(s.head * 0.84) + 22
  const label = { fontFamily: 'Montserrat', fontWeight: 700, fontSize: 22, letterSpacing: 22 * 0.22, lineHeight: 1.25 }

  const img = new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: W, height: H, background: C.fog, color: C.ink }}>
        {/* Hero */}
        <div style={{ display: 'flex', position: 'relative', width: W, height: heroH + WAVE, flexShrink: 0 }}>
          <img src={a.hero} width={W} height={heroH + WAVE} style={{ position: 'absolute', top: 0, left: 0, objectFit: 'cover' }} />
          <div style={{ position: 'absolute', left: PAD, top: 34, display: 'flex', flexDirection: 'column' }}>
            <img src={a.wordmark} height={s.logo} width={Math.round((s.logo * 1606) / 695)} />
            <div
              style={{
                display: 'flex',
                fontFamily: 'Bricolage',
                fontWeight: 800,
                fontSize: s.head,
                letterSpacing: -0.045 * s.head,
                lineHeight: 0.84,
                color: C.fog,
                marginTop: 2,
              }}
            >
              What’s<span style={{ color: C.yellow, marginLeft: 0.2 * s.head }}>up</span>
            </div>
          </div>
          <div style={{ position: 'absolute', right: PAD, top: 30, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ ...label, display: 'flex', alignItems: 'center', color: C.fog }}>
              <img src={a.sparkle} width={22} height={22} style={{ marginRight: 14 }} />
              ON THE CALENDAR
            </div>
            <div style={{ display: 'flex', fontFamily: 'DM Mono', fontWeight: 500, fontSize: 38, color: C.yellow, marginTop: 8 }}>
              {range}
            </div>
          </div>
          <svg
            width={W}
            height={WAVE}
            viewBox="0 0 1440 40"
            preserveAspectRatio="none"
            style={{ position: 'absolute', left: 0, bottom: 0 }}
          >
            <path d={WAVE_PATH} fill={C.fog} />
          </svg>
        </div>

        {/* The list */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-around',
            flexGrow: 1,
            padding: `6px ${PAD}px 10px`,
          }}
        >
          {shown.map((e) => {
            const title = fitTitle(a.measure.b800, e.title, s.title, textW)
            const sub = secondLine(e)
            const subLines = sub ? twoLines(a.measure.b500, sub, s.sub, textW) : []
            return (
              <div key={e.id} style={{ display: 'flex', alignItems: 'center' }}>
                <Stub e={e} w={s.stubW} h={s.stubH} />
                <div style={{ display: 'flex', flexDirection: 'column', marginLeft: GAP, width: textW }}>
                  <div
                    style={{
                      display: 'flex',
                      fontFamily: 'Bricolage',
                      fontWeight: 800,
                      fontSize: title,
                      lineHeight: 1.02,
                      letterSpacing: TITLE_TRACK * title,
                    }}
                  >
                    {e.title}
                  </div>
                  {subLines.map((line, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        fontFamily: 'Bricolage',
                        fontWeight: 500,
                        fontSize: s.sub,
                        lineHeight: 1.22,
                        color: C['ink-2'],
                        marginTop: i ? 0 : 4,
                      }}
                    >
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          {more > 0 && (
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{ width: s.stubW, flexShrink: 0 }} />
              <div style={{ display: 'flex', marginLeft: GAP, fontFamily: 'Bricolage', fontWeight: 800, fontSize: s.sub * 1.2 }}>
                {`+ ${more} more at ${new URL(site.url).host}`}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            height: FOOTER,
            padding: `0 ${PAD}px`,
            background: C.yellow,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ ...label, display: 'flex', fontSize: 20, letterSpacing: 20 * 0.22 }}>TICKETS & INFO</div>
            <div style={{ display: 'flex', fontFamily: 'Bricolage', fontWeight: 800, fontSize: 44, letterSpacing: -0.03 * 44, lineHeight: 1.05 }}>
              {new URL(site.url).host}
            </div>
          </div>
          <div style={{ ...label, letterSpacing: 22 * 0.12, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ display: 'flex' }}>{site.address.street.toUpperCase()}</div>
            <div style={{ display: 'flex' }}>{`${site.address.city}, ${site.address.state} ${site.address.zip}`.toUpperCase()}</div>
          </div>
        </div>
      </div>
    ),
    { width: W, height: H, fonts: a.fonts },
  )
  return Buffer.from(await img.arrayBuffer())
}
