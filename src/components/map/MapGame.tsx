'use client'

/**
 * The map game (docs/plan-map.md, M9). MapExplorer loads this file only when
 * the reader presses "Play a game" or opens a ?game= link, so exploring never
 * downloads or runs it. The rules are in src/lib/map-game.ts.
 *
 * It borrows the explorer's map: taps and the map's keys come here through
 * `onHooks` while it is open, and it draws its outlines in a group of its own,
 * removed when it closes. It changes nothing the explorer owns (layer,
 * selection), and the explorer puts its view back on leaving.
 *
 * Nothing is stored and nothing is fetched: no storage, cookies or requests.
 *
 * The arrow keys move a marker between places, but its name is never read
 * out, or Find it would be a word game for screen reader users. They hear the
 * province and a rough position instead, and can skip a round.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ExploreData } from '@/lib/map-explore'
import { longDate, panelValue } from '@/lib/map-explore'
import type { Shapes, TableRow } from '@/lib/map-dom'
import { DIRECTION_WORDS, arrowDirection, nextPlace, startPlace } from '@/lib/map-keys'
import { nearHome, provinceView, showsPlace, type Bounds, type Box, type MapProvince } from '@/lib/map-zoom'
import {
  MAX_SCORE,
  MODE_NAMES,
  ROUNDS,
  findRounds,
  findScore,
  higherLayer,
  higherOf,
  higherPairs,
  higherQuestion,
  pairView,
  positionWords,
  sastDate,
  shareText,
  summary,
  unpackNeighbours,
  type GameMode,
} from '@/lib/map-game'
import { NEIGHBOURS } from '@/lib/map-game-neighbours'

export interface GameHooks {
  /** A tap the explorer read as a place, at a view where it can be picked. */
  tap: (code: string) => void
  /** A key on the map. True when the game used it. */
  key: (e: KeyboardEvent<HTMLDivElement>) => boolean
}

export interface MapGameProps {
  mode: GameMode | null
  data: ExploreData
  compass: string
  provinces: MapProvince[]
  home: Box
  shapes: Shapes
  rows: Map<string, TableRow>
  bounds: () => Map<string, Bounds>
  frameWidth: () => number
  zoom: { zoomTo: (box: Box, province: string | null, animate?: boolean) => void; goHome: () => void; target: () => Box }
  reveal: (code: string) => void
  /** Called after each render with the handlers for taps and keys, and with null on closing. */
  onHooks: (hooks: GameHooks | null) => void
  onLeave: () => void
}

type Phase = 'ask' | 'answered' | 'end'

const SVG_NS = 'http://www.w3.org/2000/svg'
const ring = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper'
const quiet = `inline-flex h-11 shrink-0 items-center rounded-sm border border-rule px-3 text-small text-ink hover:bg-subtle ${ring}`
const main = `inline-flex h-11 items-center rounded-sm bg-accent px-4 text-small font-semibold text-paper hover:opacity-90 ${ring}`
const choice = `flex min-h-11 w-full items-center gap-3 rounded-sm border border-rule px-3 py-2 text-left text-small text-ink hover:bg-subtle ${ring}`
const link = 'text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent'
const title = 'font-display text-h3 font-semibold leading-snug text-ink focus:outline-none'

/** A short line, solid or dashed, matching a place's outline on the map. */
function Line({ dashed }: { dashed: boolean }) {
  return (
    <svg viewBox="0 0 28 8" width="28" height="8" aria-hidden="true" focusable="false" className="shrink-0">
      <path d="M2 4h24" stroke="currentColor" strokeWidth="3" strokeDasharray={dashed ? '5 3' : undefined} />
    </svg>
  )
}

function Day({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="whitespace-nowrap">
      {longDate(iso)}
    </time>
  )
}

export function MapGame({ mode: firstMode, data, compass, provinces, home, shapes, rows, bounds, frameWidth, zoom, reveal, onHooks, onLeave }: MapGameProps) {
  const [mode, setMode] = useState(firstMode)
  // Fixed when the game opens, so a game that runs past midnight keeps its set.
  const [date] = useState(() => sastDate(new Date()))
  const [round, setRound] = useState(0)
  const [phase, setPhase] = useState<Phase>('ask')
  const [scores, setScores] = useState<number[]>([])
  /** Find it: the place picked (null for a skip). Higher or lower: the position picked. */
  const [pick, setPick] = useState<string | number | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const moves = useRef(0)
  const [note, setNote] = useState('')
  const [shared, setShared] = useState<{ ok: boolean; text: string } | null>(null)
  const box = useRef<HTMLElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const end = useRef<HTMLHeadingElement>(null)

  const nameOf = (code: string) => rows.get(code)?.name ?? code
  const provinceOf = (code: string) => provinces.find((p) => p.name === rows.get(code)?.province)!
  const sorted = useMemo(() => [...data.ids].sort(), [data])
  const neighbours = useMemo(() => unpackNeighbours(NEIGHBOURS, sorted), [sorted])
  const findSet = useMemo(
    () => findRounds(date, data.ids.map((code) => ({ code, province: provinceOf(code).code, bounds: bounds().get(code)! })), home),
    // The places and their shapes do not change while the game is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [date],
  )
  const layer = data.layers.find((l) => l.id === higherLayer(date, data.layers.map((l) => l.id)))!
  const pairs = useMemo(() => higherPairs(date, layer.id, layer.values), [date, layer])

  const target = mode === 'find' && phase !== 'end' ? findSet[round] : null
  const pair = mode === 'higher' && phase !== 'end' ? pairs[round] : null
  const score = scores.reduce((a, b) => a + b, 0)
  const country: Bounds = [home.x, home.y, home.x + home.w, home.y + home.h]

  // The game's own outlines, drawn after the explorer's.
  const marks = useMemo(() => document.createElementNS(SVG_NS, 'g'), [])
  useEffect(() => {
    shapes.svg.append(marks)
    return () => marks.remove()
  }, [shapes, marks])
  const drawn: [string, string][] = target
    ? phase === 'answered'
      ? [[target.code, 'answer'], ...(typeof pick === 'string' && pick !== target.code ? [[pick, 'guess'] as [string, string]] : [])]
      : cursor
        ? [[cursor, 'cursor']]
        : []
    : pair
      ? [
          [data.ids[pair[0]], 'a'],
          [data.ids[pair[1]], 'b'],
        ]
      : []
  const drawnKey = drawn.join(' ')
  useEffect(() => {
    marks.replaceChildren(
      ...drawn.map(([code, kind]) => {
        const path = document.createElementNS(SVG_NS, 'path')
        path.setAttribute('d', shapes.paths[data.index.get(code)!].getAttribute('d')!)
        path.setAttribute('data-mark', kind)
        return path
      }),
    )
    // drawnKey says when the list changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawnKey, marks, shapes, data])

  // Each round: show its view and move focus to where the answer is given.
  // The map and the answer buttons are described by the question, so focus
  // there reads it; nothing else announces it.
  useEffect(() => {
    if (!mode) {
      first.current?.focus({ preventScroll: true })
      return
    }
    if (phase === 'end') {
      zoom.goHome()
      end.current?.focus({ preventScroll: true })
      return
    }
    if (phase !== 'ask') return
    box.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    if (target) {
      const province = provinceOf(target.code)
      if (target.zoomed) zoom.zoomTo(provinceView(province.bounds, home), province.code)
      else zoom.goHome()
      ;(shapes.svg.parentElement as HTMLElement | null)?.focus({ preventScroll: true })
    } else if (pair) {
      const view = pairView(bounds().get(data.ids[pair[0]])!, bounds().get(data.ids[pair[1]])!, home)
      if (nearHome(view, home)) zoom.goHome()
      else zoom.zoomTo(view, null)
      first.current?.focus({ preventScroll: true })
    }
    // A new round, a new mode or a replay. The rest follows from those.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, round, phase])

  useEffect(() => {
    if (phase === 'answered') next.current?.focus({ preventScroll: true })
  }, [phase])

  const begin = (m: GameMode) => {
    setMode(m)
    setRound(0)
    setPhase('ask')
    setScores([])
    setPick(null)
    setCursor(null)
    setShared(null)
  }

  const answer = (picked: string | number | null) => {
    if (phase !== 'ask' || !mode) return
    let points: number
    let words: string
    if (target) {
      const code = picked as string | null
      points = findScore(code, target.code, neighbours)
      const name = nameOf(target.code)
      words =
        points === 2
          ? `Right: ${name}. 2 points.`
          : points === 1
            ? `Close: ${nameOf(code!)} is next to ${name}. 1 point.`
            : `${code ? `Not this time: you picked ${nameOf(code)}.` : 'Skipped.'} ${name} is outlined on the map. 0 points.`
      if (!showsPlace(bounds().get(target.code)!, zoom.target(), frameWidth())) reveal(target.code)
    } else {
      const higher = higherOf(pair!, layer.values)
      points = picked === higher ? 1 : 0
      const [a, b] = pair!.map((i) => `${nameOf(data.ids[i])}, ${panelValue(layer, layer.values[i])}`)
      words = `${points ? 'Right.' : 'Not this time.'} Higher: ${nameOf(data.ids[higher])}. ${a}. ${b}.`
    }
    setScores([...scores, points])
    setPick(picked)
    setCursor(null)
    setPhase('answered')
    setNote(words)
  }

  const onNext = () => {
    setPick(null)
    if (round + 1 < ROUNDS) {
      setRound(round + 1)
      setPhase('ask')
    } else {
      setPhase('end')
      // Focus moves to the score heading, which reads the score; this adds the rest.
      setNote(summary(mode!, scores))
    }
  }

  const leave = () => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('game')) {
      url.searchParams.delete('game')
      window.history.replaceState(window.history.state, '', url)
    }
    onLeave()
  }

  // Escape leaves from anywhere on the page.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) leave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** The arrow keys move the marker. Its name is not said: only its province and rough position. */
  const moveMarker = (direction: number) => {
    const from = cursor === null ? undefined : data.index.get(cursor)
    const to = from === undefined ? startPlace(bounds(), zoom.target()) : nextPlace(compass, from, direction)
    const code = typeof to === 'number' ? data.ids[to] : to
    if (!code) {
      setNote(`Nothing further ${DIRECTION_WORDS[direction]}.`)
      return
    }
    setCursor(code)
    reveal(code)
    moves.current += 1
    const province = provinceOf(code)
    const area = target?.zoomed ? provinceOf(target.code) : null
    const where = `${positionWords(bounds().get(code)!, area ? area.bounds : country)} of ${area ? area.name : 'the country'}`
    const step = from === undefined ? 'Marker placed' : `Moved ${DIRECTION_WORDS[direction]}`
    setNote(`${step}, move ${moves.current}: a place in ${province.name}, in ${where}. Enter picks it.`)
  }

  // After every render, so the explorer always calls this render's handlers, and none after closing.
  useEffect(() => {
    onHooks({
      tap: (code) => {
        if (target && phase === 'ask') answer(code)
      },
      key: (e) => {
        const direction = arrowDirection(e.key)
        const used = direction >= 0 || e.key === 'Enter' || e.key === ' '
        if (!used) return false
        e.preventDefault()
        if (!target || phase !== 'ask') return true
        if (direction >= 0) moveMarker(direction)
        else if (cursor) answer(cursor)
        else setNote('Use the arrow keys to place the marker first.')
        return true
      },
    })
    return () => onHooks(null)
  })

  const onShare = async () => {
    const text = shareText(mode!, date, score)
    const url = `${window.location.origin}/map?game=${mode}`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'SA Data Hub map game', text, url })
        setShared({ ok: true, text: 'Shared.' })
        return
      } catch (e) {
        // Closing the share sheet is not a failure.
        if ((e as Error).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`)
      setShared({ ok: true, text: 'Copied your score and the link.' })
    } catch {
      setShared({ ok: false, text: `Could not copy. Copy this instead: ${text} ${url}` })
    }
  }

  const other: GameMode = mode === 'find' ? 'higher' : 'find'
  const status = mode
    ? `${MODE_NAMES[mode]}, ${phase === 'end' ? 'finished' : `round ${round + 1} of ${ROUNDS}`}, ${score} ${score === 1 ? 'point' : 'points'}`
    : 'Map game'

  let body
  if (!mode) {
    body = (
      <>
        <h2 id="map-game-title" className={title}>
          Play a game
        </h2>
        <p className="text-small text-muted">A new set each day, the same for everyone. Nothing is saved or sent.</p>
        <div className="mt-3 grid gap-2">
          {(['find', 'higher'] as GameMode[]).map((m, i) => (
            <button key={m} ref={i === 0 ? first : undefined} type="button" onClick={() => begin(m)} className={choice}>
              <span>
                <span className="block font-semibold">{MODE_NAMES[m]}</span>
                <span className="block text-caption text-muted">
                  {m === 'find' ? 'We name a municipality. Find it on the map.' : 'Two places, one census figure. Pick the higher.'}
                </span>
              </span>
            </button>
          ))}
        </div>
      </>
    )
  } else if (phase === 'end') {
    body = (
      <>
        <h2 id="map-game-title" ref={end} tabIndex={-1} className={title}>
          {MODE_NAMES[mode]}: {score} of {MAX_SCORE[mode]}
        </h2>
        <p className="text-small text-ink">{summary(mode, scores)}</p>
        <p className="mt-1 text-caption text-muted">Today&apos;s set is the same for everyone. A new one starts at midnight, South African time.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onShare} className={main}>
            Share your score
          </button>
          <button type="button" onClick={() => begin(mode)} className={quiet}>
            Play today&apos;s set again
          </button>
          <button type="button" onClick={() => begin(other)} className={quiet}>
            Try {MODE_NAMES[other]}
          </button>
        </div>
        <p role="status" data-share={shared ? (shared.ok ? 'ok' : 'failed') : ''} className={`mt-2 text-small ${shared?.ok ? 'text-ink' : 'break-words font-semibold text-ink'}`}>
          {shared?.text}
        </p>
      </>
    )
  } else if (target) {
    const name = nameOf(target.code)
    const province = provinceOf(target.code).name
    const points = scores[round]
    body =
      phase === 'ask' ? (
        <>
          <h2 id="map-game-title" className={title}>
            Find {name}
            {target.zoomed && ` in ${province}`}
          </h2>
          <div className="flex items-center justify-between gap-3">
            <p className="text-small text-muted">Tap it on the map, or use the arrow keys and Enter. A neighbour scores 1.</p>
            <button type="button" onClick={() => answer(null)} className={quiet}>
              Skip
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="map-game-title" className={title}>
            {points === 2 ? 'Right' : points === 1 ? 'Close' : pick ? 'Not this time' : 'Skipped'}: {points} {points === 1 ? 'point' : 'points'}
          </h2>
          <p className="text-small text-ink">
            {points === 2 ? `You found ${name}. ` : points === 1 ? `${nameOf(pick as string)} is next to ${name}. ` : ''}
            {name} is filled and outlined{points < 2 && pick ? '; your pick has a dashed outline' : ''}.{' '}
            <a href={`/municipalities/${target.code}`} className={link}>
              {name}: profile
            </a>
          </p>
          <button ref={next} type="button" onClick={onNext} className={`mt-2 ${main}`}>
            {round + 1 < ROUNDS ? 'Next place' : 'See your score'}
          </button>
        </>
      )
  } else if (pair) {
    const higher = higherOf(pair, layer.values)
    const table = data.tables[layer.table!]
    const pages = [...new Set(pair.map((i) => table.pages[i]))]
    const { source } = layer
    body =
      phase === 'ask' ? (
        <>
          <h2 id="map-game-title" className={title}>
            {higherQuestion(layer)}
          </h2>
          <div className="mt-2 grid gap-2">
            {pair.map((i, k) => (
              <button key={i} ref={k === 0 ? first : undefined} type="button" onClick={() => answer(i)} aria-describedby="map-game-title" className={choice}>
                <Line dashed={k === 1} />
                <span>
                  <span className="block font-semibold">{nameOf(data.ids[i])}</span>
                  <span className="block text-caption text-muted">{rows.get(data.ids[i])?.province}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h2 id="map-game-title" className={title}>
            {pick === higher ? 'Right' : 'Not this time'}: {pick === higher ? '1 point' : '0 points'}
          </h2>
          <ul className="text-small text-ink">
            {pair.map((i, k) => (
              <li key={i} className="mt-1 flex items-start gap-2">
                <span className="mt-2">
                  <Line dashed={k === 1} />
                </span>
                <span>
                  <strong className="font-semibold">{nameOf(data.ids[i])}</strong>: <span className="tabular-nums">{panelValue(layer, layer.values[i])}</span>
                  {i === higher && <strong className="font-semibold"> (higher)</strong>}
                  {i === pick && ', your pick'}.{' '}
                  <a href={`/municipalities/${data.ids[i]}`} className={link}>
                    Profile
                    <span className="sr-only"> of {nameOf(data.ids[i])}</span>
                  </a>
                </span>
              </li>
            ))}
          </ul>
          <button ref={next} type="button" onClick={onNext} className={`mt-2 ${main}`}>
            {round + 1 < ROUNDS ? 'Next pair' : 'See your score'}
          </button>
          <p data-game-source="" className="mt-3 text-caption text-muted">
            {layer.measures} Source: {source.publisher}, {source.title}
            {source.code ? ` (${source.code})` : ''}, table &ldquo;{table.name}&rdquo;, {pages.length > 1 ? 'pages' : 'page'} {pages.join(' and ')}.{' '}
            {source.edition ? 'Originally released ' : 'Source released '}
            <Day iso={source.releasedOn} />
            {source.edition ? `, ${source.edition}` : ''}. Checked on SA Data Hub <Day iso={source.checkedOn} />.
          </p>
        </>
      )
  }

  return (
    <section ref={box} aria-labelledby="map-game-title" data-game={mode ?? 'choose'} data-phase={phase} className="scroll-mt-[8.5rem] border-t-2 border-accent pt-2 md:scroll-mt-20">
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="text-caption text-muted" data-game-status="">
          {status}
        </p>
        <button type="button" onClick={leave} className={quiet}>
          Leave the game
        </button>
      </div>
      {body}
      <p id="map-game-keys" className="sr-only">
        {mode === 'higher'
          ? 'The two places are outlined on the map: the first with a solid line, the second dashed. Pick one with the buttons. Escape leaves the game.'
          : 'The arrow keys move a marker between places. Its name is not read out, because that would give the answer away: you hear its province and rough position. Enter picks the marked place. Plus and minus zoom. Escape leaves the game.'}
      </p>
      <p aria-live="polite" className="sr-only" data-game-note="">
        {note}
      </p>
    </section>
  )
}
