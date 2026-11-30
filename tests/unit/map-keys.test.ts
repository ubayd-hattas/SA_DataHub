/**
 * The map's keyboard and search rules (docs/plan-map.md, M7), over the real
 * neighbour data: where each arrow goes, that every place can be reached,
 * the view that follows the selection, and the place search.
 */
import { describe, it, expect } from 'vitest'
import mapIndex from '@/data/geo/map-index.json'
import { getAllMunicipalities } from '@/data/mock'
import { DIRECTIONS, FALLBACK_DEGREES, angleTo, keyboardCompass, packCompass, type CompassPlace, type Compass } from '@/lib/map-compass'
import { arrowDirection, findPlaces, nextPlace, placeEntries, startPlace } from '@/lib/map-keys'
import { mapCompass } from '@/lib/map-provinces'
import { isSmallTarget, parseBox, provinceView, revealView, showsPlace, type Bounds } from '@/lib/map-zoom'

const places = mapIndex.places as Record<string, CompassPlace>
const ids = Object.keys(places).sort()
const compass = keyboardCompass(places)
const packed = mapCompass(ids)
const home = parseBox('-4 -4 1008 879')

/** Every place reachable from `start` by arrow presses, with the fewest presses to each. */
function presses(next: (from: string, d: number) => string | null, start: string): Map<string, number> {
  const seen = new Map([[start, 0]])
  const queue = [start]
  while (queue.length) {
    const at = queue.shift()!
    for (let d = 0; d < 4; d++) {
      const to = next(at, d)
      if (to && !seen.has(to)) {
        seen.set(to, seen.get(at)! + 1)
        queue.push(to)
      }
    }
  }
  return seen
}

const byPacked = (from: string, d: number) => {
  const to = nextPlace(packed, ids.indexOf(from), d)
  return to === null ? null : ids[to]
}
const byBuild = (from: string, d: number) => places[from].compass[DIRECTIONS[d]]

describe('where the arrow keys go', () => {
  it('reaches all 213 places from every place, through the packed data the browser gets', () => {
    let most = 0
    for (const start of ids) {
      const reached = presses(byPacked, start)
      expect(reached.size, `from ${start}`).toBe(213)
      most = Math.max(most, ...reached.values())
    }
    // The longest trip, so a change that makes the map much harder to walk shows here.
    expect(most).toBeLessThanOrEqual(25)
  })

  it('needs the fill-in rules: the build compass alone never reaches Moretele (NW371)', () => {
    for (const start of ['JHB', 'CPT', 'NC065']) {
      const reached = presses(byBuild, start)
      expect([...ids].filter((id) => !reached.has(id)), start).toEqual(['NW371'])
    }
    // Tshwane's up arrow now leads there: Moretele lies north-west of Tshwane.
    expect(compass.TSH.n).toBe('NW371')
  })

  it('only ever moves to a place that shares a border, roughly in the direction pressed', () => {
    for (const id of ids) {
      for (const d of DIRECTIONS) {
        const to = compass[id][d]
        if (!to) continue
        expect(places[id].neighbours, `${id} ${d}`).toContain(to)
        expect(angleTo(places[id].label, places[to].label, d), `${id} ${d} ${to}`).toBeLessThan(FALLBACK_DEGREES)
      }
    }
  })

  it('keeps every compass neighbour the build chose, except the ones the rules replace', () => {
    const changed = ids.flatMap((id) => DIRECTIONS.filter((d) => places[id].compass[d] && compass[id][d] !== places[id].compass[d]).map((d) => `${id} ${d}`))
    // Rule 1 (a neighbour used twice) and rule 3 (Tshwane north), listed so a change to the data shows up.
    for (const slot of changed) {
      const [id, d] = slot.split(' ') as [string, (typeof DIRECTIONS)[number]]
      const old = places[id].compass[d]!
      const usedTwice = DIRECTIONS.filter((d2) => places[id].compass[d2] === old).length > 1
      expect(usedTwice || slot === 'TSH n', slot).toBe(true)
    }
  })

  it('leaves a direction empty only where no bordering place lies that way: the coast and the borders', () => {
    const empty = ids.flatMap((id) => DIRECTIONS.filter((d) => !compass[id][d]).map((d) => ({ id, d })))
    for (const { id, d } of empty) {
      for (const n of places[id].neighbours) expect(angleTo(places[id].label, places[n].label, d), `${id} ${d} ${n}`).toBeGreaterThanOrEqual(FALLBACK_DEGREES)
    }
    // 57 before the rules, and 18 when the rules looked as far as 90 degrees to the side (M7). 75 degrees
    // leaves more empty, but no arrow moves nearly sideways (M10). Cape Town has nothing to the west,
    // Nelson Mandela Bay nothing to the east.
    expect(FALLBACK_DEGREES).toBe(75)
    expect(empty.length).toBe(32)
    expect(empty).toContainEqual({ id: 'CPT', d: 'w' })
    expect(empty).toContainEqual({ id: 'NMA', d: 'e' })
  })

  it('counts what the rules do not promise, as the header of map-compass.ts says', () => {
    const opposite = { n: 's', e: 'w', s: 'n', w: 'e' } as const
    const twoArrowsOneTarget = ids.filter((id) => {
      const targets = DIRECTIONS.map((d) => compass[id][d]).filter(Boolean)
      return new Set(targets).size < targets.length
    })
    const moves = ids.flatMap((id) => DIRECTIONS.filter((d) => compass[id][d]).map((d) => ({ id, d, to: compass[id][d]! })))
    const notUndone = moves.filter(({ id, d, to }) => compass[to][opposite[d]] !== id)
    expect(twoArrowsOneTarget).toHaveLength(32)
    expect(moves).toHaveLength(820)
    expect(notUndone).toHaveLength(198)
  })

  it('packs and unpacks every slot without change', () => {
    expect(packed).toHaveLength(213 * 8)
    for (const id of ids) {
      DIRECTIONS.forEach((d, i) => expect(byPacked(id, i), `${id} ${d}`).toBe(compass[id][d]))
    }
    const tiny: Compass = { A: { n: 'B', e: null, s: null, w: null }, B: { n: null, e: null, s: 'A', w: null } }
    expect(packCompass(tiny, ['A', 'B'])).toBe('01zzzzzzzzzz00zz')
    expect(nextPlace('01zzzzzzzzzz00zz', 0, 0)).toBe(1)
    expect(nextPlace('01zzzzzzzzzz00zz', 0, 1)).toBeNull()
    expect(nextPlace('01zzzzzzzzzz00zz', 5, 0)).toBeNull()
  })

  it('reads the four arrow keys and nothing else', () => {
    expect(['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].map(arrowDirection)).toEqual([0, 1, 2, 3])
    for (const key of ['Up', 'Enter', 'a', ' ', 'Home']) expect(arrowDirection(key)).toBe(-1)
  })

  it('starts from the place nearest the middle of the view', () => {
    const bounds = new Map<string, Bounds>([
      ['A', [0, 0, 10, 10]],
      ['B', [45, 45, 55, 55]],
      ['C', [90, 90, 100, 100]],
    ])
    expect(startPlace(bounds, { x: 0, y: 0, w: 100, h: 100 })).toBe('B')
    expect(startPlace(bounds, { x: 80, y: 80, w: 20, h: 20 })).toBe('C')
    expect(startPlace(new Map(), home)).toBeNull()
  })
})

describe('the view that follows the selection', () => {
  const FRAME = 343
  const gauteng = mapIndex.provinces.GP.bbox as Bounds
  const jhb = mapIndex.places.JHB.bbox as Bounds
  const nc065 = mapIndex.places.NC065.bbox as Bounds

  it('stays put when the place is already in view and big enough to see', () => {
    expect(revealView(nc065, mapIndex.provinces.NC.bbox as Bounds, home, home, FRAME)).toBeNull()
  })

  it('zooms to the province of a place too small to see at national view', () => {
    expect(isSmallTarget(jhb, home, FRAME)).toBe(true)
    expect(revealView(jhb, gauteng, home, home, FRAME)).toEqual({ box: provinceView(gauteng, home), province: true })
  })

  it('keeps the zoom and moves the map when the next place fits at that zoom', () => {
    const view = provinceView(gauteng, home)
    // Moved off to the side: Johannesburg is out of view, but fits at this zoom.
    const aside = { ...view, x: view.x + view.w * 0.9 }
    const next = revealView(jhb, gauteng, aside, home, FRAME)!
    expect(next.province).toBe(false)
    expect(next.box.w).toBeCloseTo(view.w, 6)
    expect(showsPlace(jhb, next.box, FRAME)).toBe(true)
  })

  it('goes back to national view for a large place that does not fit the zoom', () => {
    const view = provinceView(gauteng, home)
    expect(revealView(nc065, mapIndex.provinces.NC.bbox as Bounds, view, home, FRAME)!.box).toEqual(provinceView(mapIndex.provinces.NC.bbox as Bounds, home))
  })

  it('shows every one of the 213 places big enough to see, from national view and from Gauteng', () => {
    const provinceOf = new Map(getAllMunicipalities().map((m) => [m.id, m.province as string]))
    for (const start of [home, provinceView(gauteng, home)]) {
      for (const id of ids) {
        const box = mapIndex.places[id as keyof typeof mapIndex.places].bbox as Bounds
        const province = mapIndex.provinces[provinceOf.get(id) as keyof typeof mapIndex.provinces].bbox as Bounds
        const next = revealView(box, province, start, home, FRAME)
        expect(showsPlace(box, next?.box ?? start, FRAME), id).toBe(true)
      }
    }
  })
})

describe('finding a place by name or code', () => {
  const entries = placeEntries(getAllMunicipalities().map((m) => ({ code: m.id, name: m.name, province: m.provinceName })))
  const codes = (q: string) => findPlaces(entries, q).map((e) => e.href)

  it('ignores accents, case and punctuation', () => {
    expect(codes('khai ma')[0]).toBe('NC067')
    expect(codes('KHAI-MA')[0]).toBe('NC067')
    expect(codes('khâi')[0]).toBe('NC067')
    expect(codes('kheis')[0]).toBe('NC084')
  })

  it('finds a code, and puts an exact code first', () => {
    expect(codes('cpt')[0]).toBe('CPT')
    expect(codes('ec101')[0]).toBe('EC101')
  })

  it('lists both Emalahleni with their provinces to tell them apart', () => {
    const found = findPlaces(entries, 'emalahleni')
    expect(found.map((e) => [e.href, e.detail]).sort()).toEqual([
      ['EC136', 'Eastern Cape'],
      ['MP312', 'Mpumalanga'],
    ])
  })

  it('puts a match in the name before a match only in the province, and lists at most eight', () => {
    const found = findPlaces(entries, 'cape')
    expect(found.length).toBeLessThanOrEqual(8)
    expect(found[0].title).toMatch(/cape/i)
    expect(codes('zzzz')).toEqual([])
    expect(codes('   ')).toEqual([])
  })
})
