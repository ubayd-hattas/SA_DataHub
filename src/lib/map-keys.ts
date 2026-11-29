/**
 * The map's keyboard and search, as pure functions (docs/plan-map.md, M7).
 * Safe for the browser: no data imports. The compass comes packed from the
 * server (map-compass.ts), and the names from the page's own table.
 */
import { normalise, searchEntries, type SearchEntry } from '@/lib/search-match'
import type { Bounds, Box } from '@/lib/map-zoom'

export const DIRECTION_WORDS = ['north', 'east', 'south', 'west'] as const

/** The direction index (0 north, 1 east, 2 south, 3 west) of an arrow key, or -1. */
export function arrowDirection(key: string): number {
  return ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(key)
}

/**
 * The place an arrow leads to from `from`, as a position in the ids, or null
 * at the edge. `packed` is packCompass's text: four slots of two base-36
 * digits per place, "zz" for none.
 */
export function nextPlace(packed: string, from: number, direction: number): number | null {
  const slot = packed.slice((from * 4 + direction) * 2, (from * 4 + direction) * 2 + 2)
  return slot.length === 2 && slot !== 'zz' ? parseInt(slot, 36) : null
}

/** Where the first arrow press starts: the place whose box centre is nearest the middle of the view. */
export function startPlace(bounds: Map<string, Bounds>, view: Box): string | null {
  const cx = view.x + view.w / 2
  const cy = view.y + view.h / 2
  let best: string | null = null
  let bestDistance = Infinity
  for (const [code, b] of bounds) {
    const d = Math.hypot((b[0] + b[2]) / 2 - cx, (b[1] + b[3]) / 2 - cy)
    if (d < bestDistance) {
      best = code
      bestDistance = d
    }
  }
  return best
}

export interface PlaceName {
  code: string
  name: string
  province: string
}

/** Search entries for the 213 places, from the names the table already holds. */
export function placeEntries(places: PlaceName[]): SearchEntry[] {
  return [...places]
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .map((p) => ({ group: 'Places', title: p.name, detail: p.province, href: p.code, terms: normalise(`${p.name} ${p.code} ${p.province}`) }))
}

/** The most results the search box lists at once. */
export const MAX_RESULTS = 8

/** Places matching every word of the query, accent-insensitive, by name or code, best first. */
export function findPlaces(entries: SearchEntry[], query: string): SearchEntry[] {
  return searchEntries(entries, query, MAX_RESULTS)
}
