/**
 * The rules of the map game (docs/plan-map.md, M9), as pure functions so the
 * tests can check them without a browser: the day's seed, the rounds, the
 * scoring, the pairs and the words. Safe for the browser: no data imports.
 * The game reads nothing from storage and sends nothing anywhere.
 */
import { clampView, fitAspect, isSmallTarget, type Bounds, type Box } from '@/lib/map-zoom'

export type GameMode = 'find' | 'higher'

export const ROUNDS = 10
/** Find it: an exact tap scores 2, a neighbour of the place 1. */
export const MAX_SCORE: Record<GameMode, number> = { find: 2 * ROUNDS, higher: ROUNDS }
export const MODE_NAMES: Record<GameMode, string> = { find: 'Find it', higher: 'Higher or lower' }

/** ?game=find or ?game=higher, or null for anything else. */
export function gameFromParam(param: string): GameMode | null {
  return param === 'find' || param === 'higher' ? param : null
}

// ─── The day and its seed ───────────────────────────────────────────────────

/** South African Standard Time is UTC+2 all year (no daylight saving), the Africa/Johannesburg zone. */
const SAST_MS = 2 * 60 * 60 * 1000

/** The date in South Africa, "2026-11-29", so everyone there plays the same set on the same day. */
export function sastDate(now: Date): string {
  return new Date(now.getTime() + SAST_MS).toISOString().slice(0, 10)
}

/** Days since 1 January 1970 for a date "YYYY-MM-DD". */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}

/** FNV-1a: a short text to a 32-bit seed. */
export function hashText(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Mulberry32: a small, fast generator. The same seed always gives the same numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "29 Nov 2026" from "2026-11-29". */
export function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

// ─── Find it ────────────────────────────────────────────────────────────────

/**
 * The map's frame on a 375 px phone: 343 px, for the national view's 1008
 * map units. That is a little smaller than the 375 px for 1000 units that
 * map-index.json's screenPx uses, so every place the index calls too small
 * to tap is too small here as well.
 */
export const PHONE_FRAME_PX = 343

export interface FindPlace {
  code: string
  /** Province code, such as "GP". */
  province: string
  bounds: Bounds
}

export interface FindRound {
  code: string
  /** True: asked as "Find X in <province>", with the province already zoomed. */
  zoomed: boolean
}

/** Rounds asked at national view, out of ROUNDS. The rest are asked zoomed to a province. */
export const NATIONAL_ROUNDS = 4
/** At most this many zoomed rounds from one province, so a day visits several. */
const PER_PROVINCE = 2

/** True when a place must be asked with its province zoomed: too small to tap at national view on a phone, or in Gauteng. */
export function askedZoomed(place: FindPlace, home: Box): boolean {
  return place.province === 'GP' || isSmallTarget(place.bounds, home, PHONE_FRAME_PX)
}

/** The day's 10 places, the same for everyone: NATIONAL_ROUNDS large places and the rest asked zoomed. */
export function findRounds(date: string, places: FindPlace[], home: Box): FindRound[] {
  const random = seededRandom(hashText(`find ${date}`))
  const sorted = [...places].sort((a, b) => (a.code < b.code ? -1 : 1))
  const national: FindRound[] = []
  const zoomed: FindRound[] = []
  const perProvince = new Map<string, number>()
  for (const place of shuffle(sorted, random)) {
    if (!askedZoomed(place, home)) {
      if (national.length < NATIONAL_ROUNDS) national.push({ code: place.code, zoomed: false })
    } else if (zoomed.length < ROUNDS - NATIONAL_ROUNDS && (perProvince.get(place.province) ?? 0) < PER_PROVINCE) {
      perProvince.set(place.province, (perProvince.get(place.province) ?? 0) + 1)
      zoomed.push({ code: place.code, zoomed: true })
    }
  }
  return shuffle([...national, ...zoomed], random)
}

/**
 * Every place's neighbours, from the packed text in map-game-neighbours.ts:
 * one entry per place in `sortedIds` order, separated by commas, each the
 * places after it that it shares a border with, as two base-36 digits each.
 */
export function unpackNeighbours(packed: string, sortedIds: string[]): Map<string, Set<string>> {
  const out = new Map(sortedIds.map((id) => [id, new Set<string>()]))
  packed.split(',').forEach((entry, i) => {
    for (let k = 0; k < entry.length; k += 2) {
      const j = parseInt(entry.slice(k, k + 2), 36)
      out.get(sortedIds[i])!.add(sortedIds[j])
      out.get(sortedIds[j])!.add(sortedIds[i])
    }
  })
  return out
}

/** 2 for the place itself, 1 for a place that shares a border with it, 0 otherwise or for a skip (null). */
export function findScore(guess: string | null, target: string, neighbours: Map<string, Set<string>>): number {
  if (guess === target) return 2
  return guess && neighbours.get(target)?.has(guess) ? 1 : 0
}

const AREAS = ['north-west', 'north', 'north-east', 'west', 'centre', 'east', 'south-west', 'south', 'south-east']

/** Where a place lies in an area, in thirds: "the north-east", "the centre". For the keyboard marker. */
export function positionWords(place: Bounds, area: Bounds): string {
  const third = (v: number, lo: number, hi: number) => Math.min(2, Math.max(0, Math.floor(((v - lo) / (hi - lo || 1)) * 3)))
  const col = third((place[0] + place[2]) / 2, area[0], area[2])
  const row = third((place[1] + place[3]) / 2, area[1], area[3])
  return `the ${AREAS[row * 3 + col]}`
}

// ─── Higher or lower ────────────────────────────────────────────────────────

/** The question for each census layer. Neutral: a higher share, never a better one. */
const QUESTIONS: Record<string, string> = {
  'pop-change': 'Which grew more from 2011 to 2022? A fall counts as less than any rise.',
  'household-size': 'Which had more people per household?',
  'age-15-34': 'Which had a higher share of people aged 15 to 34?',
  'age-60-plus': 'Which had a higher share of people aged 60 and over?',
  'formal-dwelling': 'Which had a higher share of households in a formal dwelling?',
  'flush-toilet': 'Which had a higher share of households with a flush toilet?',
  'water-scheme': 'Which had a higher share of households with water from a regional or local scheme?',
  'electric-cooking': 'Which had a higher share of households cooking with electricity?',
}

export function higherQuestion(layer: { id: string; label: string }): string {
  return QUESTIONS[layer.id] ?? `Which had the higher figure for ${layer.label.toLowerCase()}?`
}

/** The day's census layer: they take turns, one a day. */
export function higherLayer(date: string, layerIds: string[]): string {
  return layerIds[dayNumber(date) % layerIds.length]
}

/** A pair's values differ by at least this share of the layer's range, so no pair is a near tie... */
export const PAIR_MIN = 0.05
/** ...and by at most this share, so no pair is obvious. */
export const PAIR_MAX = 0.3

/**
 * The day's 10 pairs, as positions in the layer's values. No place is used
 * twice. The two values never print the same, and differ by between PAIR_MIN
 * and PAIR_MAX of the layer's range.
 */
export function higherPairs(date: string, layerId: string, printed: string[]): [number, number][] {
  const random = seededRandom(hashText(`higher ${date} ${layerId}`))
  const values = printed.map(Number)
  const range = Math.max(...values) - Math.min(...values)
  const order = shuffle(
    values.map((_, i) => i),
    random,
  )
  const used = new Set<number>()
  const pairs: [number, number][] = []
  for (const a of order) {
    if (pairs.length === ROUNDS) break
    if (used.has(a)) continue
    const b = order.find((b) => {
      if (b === a || used.has(b) || printed[a] === printed[b]) return false
      const gap = Math.abs(values[a] - values[b])
      return gap >= range * PAIR_MIN && gap <= range * PAIR_MAX
    })
    if (b === undefined) continue
    used.add(a).add(b)
    pairs.push(random() < 0.5 ? [a, b] : [b, a])
  }
  return pairs
}

/** A view that shows both places of a pair, with room round them. */
export function pairView(a: Bounds, b: Bounds, home: Box): Box {
  const x0 = Math.min(a[0], b[0])
  const y0 = Math.min(a[1], b[1])
  const x1 = Math.max(a[2], b[2])
  const y1 = Math.max(a[3], b[3])
  const pad = Math.max(x1 - x0, y1 - y0) * 0.25 + 40
  return clampView(fitAspect({ x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad }, home.w / home.h), home)
}

/** The position of the higher of a pair. Never equal: higherPairs leaves those out. */
export function higherOf(pair: [number, number], printed: string[]): number {
  return Number(printed[pair[0]]) > Number(printed[pair[1]]) ? pair[0] : pair[1]
}

// ─── The end ────────────────────────────────────────────────────────────────

/** Neutral words about how the rounds went. */
export function summary(mode: GameMode, scores: number[]): string {
  const count = (n: number) => scores.filter((s) => s === n).length
  if (mode === 'higher') return `You picked the higher figure in ${count(1)} of ${scores.length} pairs.`
  return `Exact: ${count(2)}. A neighbour: ${count(1)}. Missed or skipped: ${count(0)}.`
}

/** The text to share. It names no place, so it gives nothing away. */
export function shareText(mode: GameMode, date: string, score: number): string {
  return `SA Data Hub map game, ${shortDate(date)}, ${MODE_NAMES[mode]}: ${score} of ${MAX_SCORE[mode]}`
}
