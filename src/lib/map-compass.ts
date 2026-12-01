/**
 * Where each arrow key goes on the map (docs/plan-map.md, M7). The build
 * (scripts/geo/build_map.mjs) gives every place up to four compass neighbours,
 * chosen within 60 degrees from the places it shares a border with. That
 * alone leaves 57 arrow presses that go nowhere, 20 places that use one
 * neighbour for two directions, and one place, Moretele (NW371), that no
 * arrow leads to. This fills some of the gaps with three rules, in order:
 *
 * 1. A neighbour used for two directions keeps the one it lies closer to. The
 *    other direction moves to an unused bordering place within 75 degrees, if
 *    there is one. If not, both arrows still lead to the same place.
 * 2. A direction with no neighbour takes the bordering place closest to that
 *    direction, within 75 degrees, preferring one no other arrow uses.
 * 3. A place no arrow leads to takes over the arrow of a bordering place that
 *    points most nearly at it, if the place that arrow used to reach still
 *    has another way in.
 *
 * What the rules do not promise, counted in tests/unit/map-keys.test.ts: 32
 * places still have two arrows that lead to the same place, and the opposite
 * arrow does not always undo a move (198 of the 820 moves). A direction with
 * no bordering place within 75 degrees stays empty (32 of them): the edge of
 * the country, the coast, or a neighbour that lies too far to the side to
 * call it that way. The search box and the table reach every place. The test
 * also checks that from every place the arrows reach all 213.
 *
 * No imports, so it can run anywhere. Only the server calls it, from the map
 * index; the browser gets the packed result.
 */

export const DIRECTIONS = ['n', 'e', 's', 'w'] as const
export type Direction = (typeof DIRECTIONS)[number]

/** One place as map-index.json describes it. */
export interface CompassPlace {
  label: number[]
  neighbours: string[]
  compass: Record<Direction, string | null>
}

/** Unit steps in map units. The map's y axis points down, so north is -y. */
const STEP: Record<Direction, [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }

/** Below this angle a bordering place counts as lying in a direction. */
export const FALLBACK_DEGREES = 75

/** Degrees between `direction` and the line from one label point to another. */
export function angleTo(from: number[], to: number[], direction: Direction): number {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length = Math.hypot(dx, dy)
  if (length === 0) return 180
  const [ux, uy] = STEP[direction]
  return (Math.acos(Math.max(-1, Math.min(1, (dx * ux + dy * uy) / length))) * 180) / Math.PI
}

export type Compass = Record<string, Record<Direction, string | null>>

export function keyboardCompass(places: Record<string, CompassPlace>): Compass {
  const angle = (from: string, to: string, d: Direction) => angleTo(places[from].label, places[to].label, d)
  const result: Compass = {}

  for (const [id, place] of Object.entries(places)) {
    const keys = { ...place.compass }
    const used = new Set(Object.values(keys).filter((v): v is string => !!v))
    const nearest = (d: Direction) =>
      place.neighbours
        .map((n) => ({ n, a: angle(id, n, d), free: !used.has(n) }))
        .filter((c) => c.a < FALLBACK_DEGREES)
        .sort((x, y) => Number(y.free) - Number(x.free) || x.a - y.a)[0]

    // Rule 1.
    for (const d of DIRECTIONS) {
      const target = keys[d]
      if (!target) continue
      const other = DIRECTIONS.find((d2) => d2 !== d && keys[d2] === target)
      if (!other || angle(id, target, d) <= angle(id, target, other)) continue
      const alternative = nearest(d)
      if (alternative?.free) {
        keys[d] = alternative.n
        used.add(alternative.n)
      }
    }
    // Rule 2.
    for (const d of DIRECTIONS) {
      if (keys[d]) continue
      const fallback = nearest(d)
      keys[d] = fallback?.n ?? null
      if (fallback) used.add(fallback.n)
    }
    result[id] = keys
  }

  // Rule 3.
  const waysIn = () => {
    const count = new Map(Object.keys(places).map((id) => [id, 0]))
    for (const keys of Object.values(result)) for (const d of DIRECTIONS) if (keys[d]) count.set(keys[d]!, count.get(keys[d]!)! + 1)
    return count
  }
  let count = waysIn()
  for (const id of Object.keys(places)) {
    if (count.get(id)! > 0) continue
    const options = places[id].neighbours
      .flatMap((n) => DIRECTIONS.map((d) => ({ n, d, a: angle(n, id, d), old: result[n][d] })))
      .filter((o) => o.a < FALLBACK_DEGREES && (!o.old || count.get(o.old)! >= 2))
      .sort((x, y) => x.a - y.a)
    if (!options.length) continue
    result[options[0].n][options[0].d] = id
    count = waysIn()
  }
  return result
}

/** No place in that direction. */
const NONE = 'zz'

/**
 * The compass for the browser: for each place in `ids` order, its n, e, s and
 * w targets as two base-36 digits of their position in `ids`, or "zz".
 */
export function packCompass(compass: Compass, ids: string[]): string {
  const position = new Map(ids.map((id, i) => [id, i]))
  return ids
    .map((id) =>
      DIRECTIONS.map((d) => {
        const target = compass[id][d]
        return target ? position.get(target)!.toString(36).padStart(2, '0') : NONE
      }).join(''),
    )
    .join('')
}
