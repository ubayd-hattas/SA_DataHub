'use client'

/**
 * The map game (docs/plan-map.md, M9). MapExplorer loads this file only when
 * the reader presses "Play a game" or opens a ?game= link, so exploring never
 * downloads or runs it. The rules are in src/lib/map-game.ts.
 *
 * It borrows the explorer's map: taps and the map's keys come here through
 * `onHooks` while it is open, and it draws its outlines in a group of its own,
 * removed when it closes. It changes nothing the explorer owns (layer,
 * selection, address), and the explorer puts its view back on leaving.
 *
 * Nothing is stored and nothing is fetched: no storage, cookies or requests.
 *
 * The arrow keys move a marker between places, but its name is never read
 * out, or Find it would be a word game for screen reader users. They hear the
 * marker's province and where in the province it is instead, and can skip a
 * round. That makes Find it harder by ear than by eye; it is the honest
 * trade-off, and Higher or lower is fully playable either way.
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
  answerWords,
  findRounds,
  findScore,
  higherLayer,
  higherOf,
  higherPairs,
  higherQuestion,
  pairView,
  placeLabeller,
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
  /** Moves the view so a place can be seen, without changing the explorer's address. */
  reveal: (code: string) => void
  /** Called after each render with the handlers for taps and keys, and with null on closing. */
  onHooks: (hooks: GameHooks | null) => void
  onLeave: () => void
}

type Phase = 'ask' | 'answered' | 'end'

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * The game's map styles, on the page only while the game is open, so that
 * exploring never matches them (they are not in globals.css, where every
 * layer change would test them on all 213 shapes). While the game is open the
 * map is one quiet fill, so no layer's colours hint at an answer, and the
 * explorer's selection is hidden. The game draws its own outlines last: the
 * answer (and place A of a pair) solid, a wrong pick (and place B) dashed, the
 * keyboard marker dotted, and the province a zoomed question names tinted.
 * Line style and the letters A and B, not only colour, tell them apart.
 */
export const GAME_CSS = `
[data-map-root][data-game] [data-b] > path { fill: var(--subtle); }
[data-map-root][data-game] #map-selection { display: none; }
[data-map-root] path[data-mark] { fill: var(--map-s4); stroke: var(--map-selected); stroke-width: 3px; stroke-linejoin: round; vector-effect: non-scaling-stroke; pointer-events: none; }
[data-map-root] path[data-mark="guess"], [data-map-root] path[data-mark="b"] { stroke-dasharray: 6 4; }
[data-map-root] path[data-mark="guess"] { fill: none; }
[data-map-root] path[data-mark="cursor"] { fill: none; stroke-dasharray: 2 3; }
[data-map-root] path[data-mark="province"] { fill: var(--accent); fill-opacity: 0.12; stroke: var(--accent); stroke-width: 2.5px; stroke-dasharray: none; }
[data-map-root] text[data-mark-label] { fill: var(--ink); stroke: var(--paper); paint-order: stroke; font-weight: 700; text-anchor: middle; dominant-baseline: central; pointer-events: none; }
`
const LETTERS = ['A', 'B']
const ring = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper'
const quiet = `inline-flex min-h-11 shrink-0 items-center rounded-sm border border-rule px-3 text-small text-ink hover:bg-subtle ${ring}`
const main = `inline-flex min-h-11 items-center rounded-sm bg-accent px-4 text-small font-semibold text-paper hover:opacity-90 ${ring}`
const choice = `flex min-h-11 w-full items-center gap-3 rounded-sm border border-rule px-3 py-2 text-left text-small text-ink hover:bg-subtle ${ring}`
const link = 'text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent'
const title = 'font-display text-h3 font-semibold leading-snug text-ink focus:outline-none'

/** A pair's letter with a short line, solid for A and dashed for B, matching its outline on the map. */
function Mark({ k }: { k: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
      <span className="w-4 text-center font-semibold">{LETTERS[k]}</span>
      <svg viewBox="0 0 20 8" width="20" height="8" focusable="false">
        <path d="M1 4h18" stroke="currentColor" strokeWidth="3" strokeDasharray={k === 1 ? '4 3' : undefined} />
      </svg>
    </span>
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
  /** The name, with the province when two places share it. For everything but the Find it question, which names the province itself. */
  const label = useMemo(() => placeLabeller(rows), [rows])
  const provinceOf = (code: string) => provinces.find((p) => p.name === rows.get(code)?.province)!
  const sorted = useMemo(() => [...data.ids].sort(), [data])
  const neighbours = useMemo(() => unpackNeighbours(NEIGHBOURS, sorted), [sorted])
  const findSet = useMemo(
    () =>
      findRounds(
        date,
        data.ids.map((code) => {
          const province = provinceOf(code)
          return { code, province: province.code, bounds: bounds().get(code)!, provinceBounds: province.bounds }
        }),
        home,
      ),
    // The places and their shapes do not change while the game is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [date],
  )
  const layer = data.layers.find((l) => l.id === higherLayer(date, data.layers.map((l) => l.id)))!
  const pairs = useMemo(() => higherPairs(date, layer.id, layer.values), [date, layer])

  const target = mode === 'find' && phase !== 'end' ? findSet[round] : null
  const pair = mode === 'higher' && phase !== 'end' ? pairs[round] : null
  const score = scores.reduce((a, b) => a + b, 0)

  // The view each round starts from: the province for a zoomed place, both places of a pair, or the country.
  const view = useMemo((): { box: Box; province: string | null } => {
    if (target?.zoomed) {
      const province = provinceOf(target.code)
      return { box: provinceView(province.bounds, home), province: province.code }
    }
    if (pair) {
      const box = pairView(bounds().get(data.ids[pair[0]])!, bounds().get(data.ids[pair[1]])!, home)
      if (!nearHome(box, home)) return { box, province: null }
    }
    return { box: home, province: null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, pair, home])

  // The game's own outlines, drawn after the explorer's, and a letter on each place of a pair.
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
  // A zoomed question names a province: it is tinted, so the reader can see where it ends.
  const tinted = target?.zoomed && phase === 'ask' ? provinceOf(target.code).code : null
  const drawnKey = `${tinted} ${drawn.join(' ')}`
  useEffect(() => {
    const outline = tinted ? shapes.svg.querySelector(`#p-${tinted}`) : null
    const tint = outline ? [outline.cloneNode() as SVGPathElement] : []
    for (const path of tint) {
      path.removeAttribute('id')
      path.setAttribute('data-mark', 'province')
    }
    const paths = drawn.map(([code, kind]) => {
      const path = document.createElementNS(SVG_NS, 'path')
      path.setAttribute('d', shapes.paths[data.index.get(code)!].getAttribute('d')!)
      path.setAttribute('data-mark', kind)
      return path
    })
    // About 14 px letters at the round's view, whatever the screen. A place
    // too small to hold its letter has it just above (or below, at the top edge).
    const size = (14 * view.box.w) / (frameWidth() || 343)
    const letters = pair
      ? pair.map((i, k) => {
          const [x0, y0, x1, y1] = bounds().get(data.ids[i])!
          const roomy = Math.min(x1 - x0, y1 - y0) >= 2.5 * size
          const above = y0 - 0.9 * size >= view.box.y + 0.6 * size
          const y = roomy ? (y0 + y1) / 2 : above ? y0 - 0.9 * size : y1 + 0.9 * size
          const text = document.createElementNS(SVG_NS, 'text')
          text.setAttribute('x', String((x0 + x1) / 2))
          text.setAttribute('y', String(y))
          text.setAttribute('font-size', size.toFixed(2))
          text.setAttribute('stroke-width', (size / 4).toFixed(2))
          text.setAttribute('data-mark-label', LETTERS[k])
          text.textContent = LETTERS[k]
          return text
        })
      : []
    marks.replaceChildren(...tint, ...paths, ...letters)
    // drawnKey says when the list changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawnKey, marks, shapes, data])

  // Each round: show its view, bring the question and the map into sight, and
  // move focus to where the answer is given. The map and the answer buttons
  // are described by the question, so focus there reads it; nothing else
  // announces it.
  useEffect(() => {
    // scrollIntoView is not in every engine (nor in jsdom).
    if (phase !== 'answered') box.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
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
    zoom.zoomTo(view.box, view.province)
    if (target) (shapes.svg.parentElement as HTMLElement | null)?.focus({ preventScroll: true })
    else first.current?.focus({ preventScroll: true })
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
    setNote('')
    moves.current = 0
  }

  const answer = (picked: string | number | null) => {
    if (phase !== 'ask' || !mode) return
    let points: number
    let words: string
    if (target) {
      const code = picked as string | null
      points = findScore(code, target.code, neighbours)
      const name = label(target.code)
      words =
        points === 2
          ? `Right: ${name}. 2 points.`
          : points === 1
            ? `Close: you picked ${label(code!)}, next door to ${name}. 1 point.`
            : `${code ? `Not this time: you picked ${label(code)}.` : 'Skipped.'} ${name} is now shown on the map. 0 points.`
      if (!showsPlace(bounds().get(target.code)!, zoom.target(), frameWidth())) reveal(target.code)
    } else {
      const higher = higherOf(pair!, layer.values)
      points = picked === higher ? 1 : 0
      const [a, b] = pair!.map((i) => `${label(data.ids[i])}, ${panelValue(layer, layer.values[i])}`)
      words = `${points ? 'Right: 1 point.' : 'Not this time: 0 points.'} ${a}. ${b}.`
    }
    setScores([...scores, points])
    setPick(picked)
    setCursor(null)
    setPhase('answered')
    setNote(words)
  }

  const onNext = () => {
    setPick(null)
    moves.current = 0
    if (round + 1 < ROUNDS) {
      setRound(round + 1)
      setPhase('ask')
      setNote('')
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

  // Escape leaves from anywhere in the explorer (the game, the map and its
  // buttons), but not from the rest of the page: closing the site's menu or
  // clearing its search must not end a game. The explorer is the element
  // that holds the game's slot (MapExplorer).
  useEffect(() => {
    const scope = box.current?.parentElement?.parentElement
    if (!scope) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        leave()
      }
    }
    scope.addEventListener('keydown', onKey)
    return () => scope.removeEventListener('keydown', onKey)
  })

  /** The arrow keys move the marker. Its name is not said: only its province and where in it. */
  const moveMarker = (direction: number) => {
    const from = cursor === null ? undefined : data.index.get(cursor)
    const to = from === undefined ? startPlace(bounds(), zoom.target()) : nextPlace(compass, from, direction)
    const code = typeof to === 'number' ? data.ids[to] : to
    moves.current += 1
    if (!code) {
      setNote(`Move ${moves.current}: nothing further ${DIRECTION_WORDS[direction]}.`)
      return
    }
    setCursor(code)
    reveal(code)
    const province = provinceOf(code)
    const where = positionWords(bounds().get(code)!, province.bounds)
    const step = from === undefined ? 'Marker placed' : `Moved ${DIRECTION_WORDS[direction]}`
    setNote(`${step}, move ${moves.current}: a place in ${where} of ${province.name}. Enter picks it.`)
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
    if (typeof navigator.share === 'function') {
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
        <p className="text-small text-muted">Ten rounds. A new set each day, the same for everyone. Nothing is saved or sent.</p>
        <div className="mt-3 grid gap-2">
          {(['find', 'higher'] as GameMode[]).map((m, i) => (
            <button key={m} ref={i === 0 ? first : undefined} type="button" onClick={() => begin(m)} className={choice} data-choose={m}>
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
        {/* The date, not "today": a game that runs past midnight keeps the set it started with. */}
        <p className="mt-1 text-caption text-muted">
          The set for <Day iso={date} />, the same for everyone. A new set starts each midnight, South African time.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onShare} className={main}>
            Share your score
          </button>
          <button type="button" onClick={() => begin(mode)} className={quiet}>
            Play this set again
          </button>
          <button type="button" onClick={() => begin(other)} className={quiet}>
            Try {MODE_NAMES[other]}
          </button>
        </div>
        <p role="status" data-share={shared ? (shared.ok ? 'ok' : 'failed') : ''} className={`mt-2 select-all break-words text-small text-ink ${shared?.ok ? '' : 'font-semibold'}`}>
          {shared?.text}
        </p>
      </>
    )
  } else if (target) {
    const name = label(target.code)
    const province = provinceOf(target.code).name
    const points = scores[round]
    // Two places share a name (Emalahleni), so a name alone could mean either.
    const twin = name !== nameOf(target.code)
    body =
      phase === 'ask' ? (
        <>
          <h2 id="map-game-title" className={title} data-question="">
            Find {nameOf(target.code)}
            {(target.zoomed || twin) && <span className="font-normal"> in {province}</span>}
          </h2>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="text-caption text-muted">Tap it on the map, or use the arrow keys and Enter. Next door scores 1.</p>
            <button type="button" onClick={() => answer(null)} className={quiet}>
              Skip
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="map-game-title" className={title} data-result={points}>
            {points === 2 ? 'Right' : points === 1 ? 'Close' : pick ? 'Not this time' : 'Skipped'}: {points} {points === 1 ? 'point' : 'points'}
          </h2>
          <p className="text-small text-ink">
            {points === 2
              ? `You found ${name}.`
              : `${points === 1 ? `${label(pick as string)} is next door to ${name}.` : pick ? `You picked ${label(pick as string)}.` : ''} ${name} is filled and outlined${pick ? '; your pick has a dashed outline' : ''}.`}{' '}
            <a href={`/municipalities/${target.code}`} className={link}>
              Profile of {name}
            </a>
          </p>
          <button ref={next} type="button" onClick={onNext} className={`mt-2 ${main}`}>
            {round + 1 < ROUNDS ? 'Next place' : 'See your score'}
          </button>
        </>
      )
  } else if (pair) {
    const higher = higherOf(pair, layer.values)
    const [va, vb] = pair.map((i) => layer.values[i])
    const table = data.tables[layer.table!]
    const pages = [...new Set(pair.map((i) => table.pages[i]))].sort((a, b) => a - b)
    const { source } = layer
    body =
      phase === 'ask' ? (
        <>
          <h2 id="map-game-title" className={title} data-question="">
            {higherQuestion(layer, va, vb)}
          </h2>
          <div className="mt-2 grid gap-2">
            {pair.map((i, k) => (
              <button key={i} ref={k === 0 ? first : undefined} type="button" onClick={() => answer(i)} aria-describedby="map-game-title" className={choice} data-pick={data.ids[i]}>
                <Mark k={k} />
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
          <h2 id="map-game-title" className={title} data-result={pick === higher ? 1 : 0}>
            {pick === higher ? 'Right: 1 point' : 'Not this time: 0 points'}
          </h2>
          <ul className="text-small text-ink">
            {pair.map((i, k) => (
              <li key={i} className="mt-1 flex items-start gap-2">
                <span className="mt-0.5">
                  <Mark k={k} />
                </span>
                <span>
                  <strong className="font-semibold">{label(data.ids[i])}</strong>: <span className="tabular-nums" data-value="">{panelValue(layer, layer.values[i])}</span>
                  {i === higher && <strong className="font-semibold"> ({answerWords(layer, va, vb)})</strong>}
                  {i === pick && ', your pick'}.{' '}
                  <a href={`/municipalities/${data.ids[i]}`} className={link}>
                    Profile
                    <span className="sr-only"> of {label(data.ids[i])}</span>
                  </a>
                </span>
              </li>
            ))}
          </ul>
          <button ref={next} type="button" onClick={onNext} className={`mt-2 ${main}`}>
            {round + 1 < ROUNDS ? 'Next pair' : 'See your score'}
          </button>
          <p data-game-source="" className="mt-3 text-caption text-muted">
            {layer.label}. Source: {source.publisher}, {source.title}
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
      <style>{GAME_CSS}</style>
      {body}
      <p id="map-game-keys" className="sr-only">
        {mode === 'higher'
          ? 'The two places are marked A and B on the map. Pick one with the buttons. Escape leaves the game.'
          : 'The arrow keys move a marker between places. Its name is not read out, because that would give the answer away: you hear its province and where in the province it is. Enter picks the marked place. Plus and minus zoom. Escape leaves the game.'}
      </p>
      <p aria-live="polite" className="sr-only" data-game-note="">
        {note}
      </p>
    </section>
  )
}
