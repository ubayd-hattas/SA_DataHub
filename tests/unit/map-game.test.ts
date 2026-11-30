// @vitest-environment jsdom
/**
 * The map game (docs/plan-map.md, M9): its rules as pure functions, and the
 * game played through the real explorer in jsdom, mounted over the server's
 * own page as tests/unit/map-explorer.test.ts does, with the same scope.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import axe from 'axe-core'
import mapIndex from '@/data/geo/map-index.json'
import MapPage from '@/app/map/page'
import { MapExplorer } from '@/app/map/MapExplorer'
import { getAllMunicipalities } from '@/data/mock'
import { unpack } from '@/lib/map-explore'
import { censusLayers, toClientData } from '@/lib/map-layers'
import { boxText, isSmallTarget, parseBox, pathBounds, provinceView, showsPlace, type Bounds } from '@/lib/map-zoom'
import { mapCompass, mapProvinces } from '@/lib/map-provinces'
import { CENSUS_SOURCE, percentChange } from '@/lib/municipality-profile'
import {
  MAX_SCORE,
  NATIONAL_ROUNDS,
  PAIR_MAX,
  PAIR_MIN,
  PHONE_FRAME_PX,
  ROUNDS,
  answerWords,
  findPlan,
  findRounds,
  findScore,
  gameFromParam,
  higherLayer,
  higherOf,
  higherPairs,
  higherQuestion,
  placeLabeller,
  positionWords,
  sastDate,
  shareText,
  summary,
  unpackNeighbours,
  type FindPlace,
} from '@/lib/map-game'
import { NEIGHBOURS } from '@/lib/map-game-neighbours'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
    createElement('a', { href, ...rest }, children),
}))

const SVG = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
const packed = toClientData(censusLayers())
const data = unpack(packed)
const municipalities = getAllMunicipalities()
const VIEW_BOX = '-4 -4 1008 879'
const home = parseBox(VIEW_BOX)
const provinces = mapProvinces()
const compass = mapCompass(data.ids)
const names = new Map(municipalities.map((m) => [m.id, m.name]))

/** Each place's box, read from the shapes file as the game reads it from the drawn paths. */
const boxes = new Map([...SVG.matchAll(/<path id="m-([^"]+)" d="([^"]+)"/g)].map((m) => [m[1], pathBounds(m[2])]))
const places: FindPlace[] = data.ids.map((code) => {
  const province = provinces.find((p) => p.name === municipalities.find((m) => m.id === code)!.provinceName)!
  return { code, province: province.code, bounds: boxes.get(code)!, provinceBounds: province.bounds }
})

/** Every day of 2027, as "YYYY-MM-DD". */
const YEAR = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))

/** The unrounded figure for each census layer, as map-layers.ts works it out before printing. */
const RAW: Record<string, (m: (typeof municipalities)[number]) => number> = {
  'pop-change': (m) => percentChange(m.population2011, m.population2022),
  'household-size': (m) => m.avgHouseholdSize2022,
  'age-15-34': (m) => m.pctAge15to34_2022,
  'age-60-plus': (m) => m.pctAge60plus_2022,
  'formal-dwelling': (m) => m.pctFormalDwelling2022,
  'flush-toilet': (m) => m.pctFlushToilet2022,
  'water-scheme': (m) => m.pctWaterScheme2022,
  'electric-cooking': (m) => m.pctElectricityCooking2022,
}

/**
 * Places that cannot be asked: under 24 px on a 375 px phone even with their
 * province zoomed (worked out on 30 November 2026 from the shapes then in the
 * repo). If the shapes change, check the new list and update this one.
 */
const NOT_ASKED = [
  'EC105', 'EC123', 'EC154', 'EC155', 'EC444', 'KZN213', 'KZN214', 'KZN225', 'KZN226', 'KZN291',
  'KZN292', 'NC086', 'NC091', 'NC093', 'NC094', 'NC453', 'WC023', 'WC024', 'WC047', 'WC048',
]

describe('the day', () => {
  it('follows the South African date, which turns at 22:00 UTC', () => {
    expect(sastDate(new Date('2026-11-29T21:59:59Z'))).toBe('2026-11-29')
    expect(sastDate(new Date('2026-11-29T22:00:00Z'))).toBe('2026-11-30')
    expect(sastDate(new Date('2026-11-29T22:30:00Z'))).toBe('2026-11-30')
    expect(sastDate(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01')
  })

  it('gives the same rounds for the same date and different rounds on different dates', () => {
    expect(findRounds('2026-11-30', places, home)).toEqual(findRounds('2026-11-30', [...places].reverse(), home))
    const layer = data.layers[0]
    expect(higherPairs('2026-11-30', layer.id, layer.values)).toEqual(higherPairs('2026-11-30', layer.id, layer.values))
    const finds = new Set(YEAR.map((d) => findRounds(d, places, home).map((r) => r.code).join()))
    expect(finds.size).toBe(YEAR.length)
    const pairs = new Set(YEAR.map((d) => JSON.stringify(higherPairs(d, layer.id, layer.values))))
    expect(pairs.size).toBe(YEAR.length)
    // The layer changes each day, so a week covers all eight.
    expect(new Set(YEAR.slice(0, 8).map((d) => higherLayer(d, data.layers.map((l) => l.id)))).size).toBe(8)
  })

  it('takes only the two modes from ?game=', () => {
    expect(gameFromParam('find')).toBe('find')
    expect(gameFromParam('higher')).toBe('higher')
    for (const junk of ['', 'FIND', 'find ', '<b>', 'higher,find']) expect(gameFromParam(junk)).toBeNull()
  })
})

describe('Find it', () => {
  it('asks every place it can at a view where it is at least 24 px on a 375 px phone, and lists the rest', () => {
    const excluded: string[] = []
    for (const place of places) {
      const plan = findPlan(place, home)
      if (plan === 'national') {
        expect(place.province, place.code).not.toBe('GP')
        expect(isSmallTarget(place.bounds, home, PHONE_FRAME_PX), place.code).toBe(false)
        expect(showsPlace(place.bounds, home, PHONE_FRAME_PX), place.code).toBe(true)
      } else if (plan === 'zoomed') {
        // The view as the map draws it: the viewBox attribute is rounded to 0.01.
        const view = parseBox(boxText(provinceView(place.provinceBounds, home)))
        expect(showsPlace(place.bounds, view, PHONE_FRAME_PX), place.code).toBe(true)
      } else excluded.push(place.code)
    }
    expect(places).toHaveLength(213)
    // Every place in Gauteng is asked zoomed, and only places that are small at national view are.
    expect(places.filter((p) => p.province === 'GP').every((p) => findPlan(p, home) === 'zoomed')).toBe(true)
    expect(places.filter((p) => findPlan(p, home) === 'zoomed').every((p) => p.province === 'GP' || isSmallTarget(p.bounds, home, PHONE_FRAME_PX))).toBe(true)
    expect(excluded.sort()).toEqual(NOT_ASKED)
  })

  it('has 10 different, playable places every day: 4 at national view and 6 zoomed, at most 2 from a province', () => {
    const asked = new Set<string>()
    for (const date of YEAR) {
      const rounds = findRounds(date, places, home)
      expect(rounds, date).toHaveLength(ROUNDS)
      expect(new Set(rounds.map((r) => r.code)).size, date).toBe(ROUNDS)
      expect(rounds.filter((r) => !r.zoomed), date).toHaveLength(NATIONAL_ROUNDS)
      const perProvince = new Map<string, number>()
      for (const r of rounds) {
        const place = places.find((p) => p.code === r.code)!
        expect(findPlan(place, home), `${date} ${r.code}`).toBe(r.zoomed ? 'zoomed' : 'national')
        if (r.zoomed) perProvince.set(place.province, (perProvince.get(place.province) ?? 0) + 1)
        asked.add(r.code)
      }
      expect(Math.max(...perProvince.values()), date).toBeLessThanOrEqual(2)
    }
    for (const code of NOT_ASKED) expect(asked.has(code), code).toBe(false)
  })

  it('has the same neighbours as map-index.json', () => {
    const neighbours = unpackNeighbours(NEIGHBOURS, [...data.ids].sort())
    const index = mapIndex.places as Record<string, { neighbours: string[] }>
    expect([...neighbours.keys()].sort()).toEqual(Object.keys(index).sort())
    for (const [code, set] of neighbours) expect([...set].sort(), code).toEqual([...index[code].neighbours].sort())
  })

  it('scores 2 for the place, 1 for a neighbour and 0 for anything else or a skip', () => {
    const neighbours = unpackNeighbours(NEIGHBOURS, [...data.ids].sort())
    const next = [...neighbours.get('JHB')!][0]
    expect(findScore('JHB', 'JHB', neighbours)).toBe(2)
    expect(findScore(next, 'JHB', neighbours)).toBe(1)
    expect(findScore('CPT', 'JHB', neighbours)).toBe(0)
    expect(findScore(null, 'JHB', neighbours)).toBe(0)
    expect(MAX_SCORE.find).toBe(20)
    expect(summary('find', [2, 1, 0, 0, 2, 2, 1, 0, 0, 0])).toBe('Exact: 3. Next door: 2. Missed or skipped: 5.')
  })

  it('says where the marker is in thirds of its province', () => {
    const area: Bounds = [0, 0, 90, 90]
    expect(positionWords([0, 0, 10, 10], area)).toBe('the north-west')
    expect(positionWords([40, 40, 50, 50], area)).toBe('the middle')
    expect(positionWords([80, 80, 90, 90], area)).toBe('the south-east')
  })
})

describe('Higher or lower', () => {
  it('never pairs equal printed values, never reuses a place, keeps the gap fair, and its printed order is the true order', () => {
    for (const layer of data.layers) {
      const values = layer.values.map(Number)
      const range = Math.max(...values) - Math.min(...values)
      const raw = new Map(municipalities.map((m) => [m.id, RAW[layer.id](m)]))
      for (const date of YEAR) {
        const pairs = higherPairs(date, layer.id, layer.values)
        expect(pairs, `${layer.id} ${date}`).toHaveLength(ROUNDS)
        expect(new Set(pairs.flat()).size).toBe(2 * ROUNDS)
        for (const pair of pairs) {
          const [a, b] = pair.map((i) => layer.values[i])
          expect(a, `${layer.id} ${date}`).not.toBe(b)
          const gap = Math.abs(Number(a) - Number(b))
          expect(gap).toBeGreaterThanOrEqual(range * PAIR_MIN)
          expect(gap).toBeLessThanOrEqual(range * PAIR_MAX)
          const high = higherOf(pair, layer.values)
          const low = pair[0] === high ? pair[1] : pair[0]
          expect(raw.get(data.ids[high])!, `${layer.id} ${data.ids[high]} ${data.ids[low]}`).toBeGreaterThan(raw.get(data.ids[low])!)
        }
      }
    }
  })

  it('asks in neutral words, and asks which fell by less when both fell', () => {
    for (const layer of data.layers) {
      const words = `${higherQuestion(layer, '1', '2')} ${higherQuestion(layer, '-1', '-2')}`
      expect(words).not.toMatch(/better|worse|good|bad|poor|rich/i)
    }
    const change = data.layers.find((l) => l.id === 'pop-change')!
    expect(higherQuestion(change, '-1.0', '-5.0')).toBe('Both populations fell from 2011 to 2022. Which fell by less?')
    expect(answerWords(change, '-1.0', '-5.0')).toBe('fell by less')
    expect(higherQuestion(change, '-1.0', '5.0')).toBe('Which population grew more from 2011 to 2022?')
    expect(answerWords(change, '1.0', '5.0')).toBe('grew more')
    // A fall of 1% is "fell by less" than a fall of 5%, and higher as printed.
    expect(higherOf([0, 1], ['-1.0', '-5.0'])).toBe(0)
    expect(summary('higher', [1, 0, 1, 1, 0, 0, 0, 1, 1, 1])).toBe('You picked the answer in 6 of 10 pairs.')
  })

  it('shares a score with no place, no figure and no answer in it', () => {
    const text = shareText('find', '2026-11-30', 14)
    expect(text).toBe('SA Data Hub map game, 30 Nov 2026, Find it: 14 of 20')
    expect(shareText('higher', '2026-11-30', 7)).toBe('SA Data Hub map game, 30 Nov 2026, Higher or lower: 7 of 10')
    for (const name of names.values()) expect(text.includes(name)).toBe(false)
  })
})

describe('the game code', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('uses no storage, cookies or requests of any kind', () => {
    for (const file of ['src/components/map/MapGame.tsx', 'src/lib/map-game.ts', 'src/lib/map-game-neighbours.ts']) {
      const src = read(file)
      expect(src, file).not.toMatch(/localStorage|sessionStorage|indexedDB|caches\.|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\(|geolocation/)
    }
  })

  it('keeps its styles out of globals.css and scoped to the map root', async () => {
    const { GAME_CSS } = await import('@/components/map/MapGame')
    expect(read('src/app/globals.css')).not.toMatch(/data-mark|data-game/)
    const selectors = GAME_CSS.replace(/\{[^}]*\}/g, ',').split(',').map((s) => s.trim()).filter(Boolean)
    expect(selectors.length).toBeGreaterThan(5)
    for (const s of selectors) expect(s).toMatch(/^\[data-map-root\]/)
  })

  it('is loaded only on demand: the explorer imports its types, and the component only through import()', () => {
    const explorer = read('src/app/map/MapExplorer.tsx')
    const lines = explorer.split('\n').filter((l) => /map-game|MapGame'/.test(l) && l.startsWith('import '))
    expect(lines.every((l) => l.startsWith('import type '))).toBe(true)
    expect(explorer).toContain("import('@/components/map/MapGame')")
  })
})

// ─── The game in the explorer ───────────────────────────────────────────────

describe('the game in the explorer', () => {
  let root: Root | null = null
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const FRAME_PX = PHONE_FRAME_PX
  const fetchSpy = vi.fn(async () => new Response(SVG, { status: 200 }))

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-map-root') ? FRAME_PX : 0
      },
    })
  })
  afterAll(() => {
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = null
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/map')
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function mount(search = '', at = '2026-11-30T08:00:00Z') {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(at))
    fetchSpy.mockClear()
    vi.stubGlobal('fetch', fetchSpy)
    window.history.replaceState(null, '', `/map${search}`)
    document.body.innerHTML = renderToStaticMarkup(createElement(MapPage))
    const slot = document.createElement('div')
    document.body.prepend(slot)
    document.getElementById('map-layer')!.closest('.mb-10')!.remove()
    root = createRoot(slot)
    await act(async () => {
      root!.render(createElement(MapExplorer, { data: packed, shapesUrl: '/shapes.svg', electionsUrl: '/elections.json', viewBox: VIEW_BOX, provinces, compass, tableId: 'map-table', preview: null }))
    })
    await wait(50)
    return slot
  }
  const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

  const buttonNamed = (name: string | RegExp) =>
    [...document.querySelectorAll('button')].find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? '')))
  async function click(name: string | RegExp) {
    const b = buttonNamed(name)
    expect(b, `no button "${name}"`).toBeDefined()
    await act(async () => b!.click())
    await wait(10)
  }
  const game = () => document.querySelector('section[data-game]') as HTMLElement
  const titleText = () => document.getElementById('map-game-title')!.textContent!
  const svg = () => document.querySelector('[data-map-root] svg')!
  const mapRoot = () => document.querySelector('[data-map-root]') as HTMLElement
  const viewBox = () => svg().getAttribute('viewBox')!

  async function open(mode: 'find' | 'higher') {
    await click('Play a game')
    await wait(50)
    await act(async () => (document.querySelector(`[data-choose="${mode}"]`) as HTMLButtonElement).click())
    await wait(20)
  }

  /** A tap at the middle of a place's box, as frame pixels at the current view. */
  async function tapPlace(code: string, move = 0) {
    const view = parseBox(viewBox())
    const k = FRAME_PX / view.w
    const [x0, y0, x1, y1] = boxes.get(code)!
    const x = ((x0 + x1) / 2 - view.x) * k
    const y = ((y0 + y1) / 2 - view.y) * k
    const shape = document.getElementById(`m-${code}`)!
    const fire = (type: string, px: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: px, clientY: y, button: type === 'pointermove' ? -1 : 0 })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      Object.defineProperty(event, 'isPrimary', { value: true })
      shape.dispatchEvent(event)
    }
    await act(async () => {
      fire('pointerdown', x)
      if (move) fire('pointermove', x + move)
      fire('pointerup', x + move)
    })
    await wait(10)
  }

  async function press(target: Element, key: string) {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
    await wait(5)
  }

  /** Plays a whole Find it set by skipping, and returns the ten questions. */
  async function skipAll(): Promise<string[]> {
    const asked: string[] = []
    for (let i = 0; i < ROUNDS; i++) {
      asked.push(titleText())
      await click('Skip')
      await click(i + 1 < ROUNDS ? 'Next place' : 'See your score')
    }
    return asked
  }

  const question = (r: { code: string; zoomed: boolean }) => {
    const place = places.find((p) => p.code === r.code)!
    const twin = [...names.values()].filter((n) => n === names.get(r.code)).length > 1
    return `Find ${names.get(r.code)}${r.zoomed || twin ? ` in ${provinces.find((p) => p.code === place.province)!.name}` : ''}`
  }

  it('asks the day’s set, the same on every play, and another set on another day, with 22:30 UTC already the next day', async () => {
    await mount()
    await open('find')
    const today = await skipAll()
    expect(today).toEqual(findRounds('2026-11-30', places, home).map(question))
    await click('Play this set again')
    expect(await skipAll()).toEqual(today)
    act(() => root?.unmount())

    await mount('', '2026-11-29T22:30:00Z')
    await open('find')
    expect(await skipAll()).toEqual(today)
    act(() => root?.unmount())

    await mount('', '2026-11-29T21:30:00Z')
    await open('find')
    const yesterday = await skipAll()
    expect(yesterday).toEqual(findRounds('2026-11-29', places, home).map(question))
    expect(yesterday).not.toEqual(today)
  }, 60000)

  /** A date whose first round is asked at national view, and one whose first is zoomed. */
  const dateWhere = (zoomed: boolean) => YEAR.find((d) => findRounds(d, places, home)[0].zoomed === zoomed)!

  it('zooms instead of answering when a small place is tapped at national view, ignores a pan, and scores an exact tap 2', async () => {
    const date = dateWhere(false)
    await mount('', `${date}T08:00:00Z`)
    await open('find')
    const target = findRounds(date, places, home)[0].code
    expect(viewBox()).toBe(VIEW_BOX)
    await tapPlace('JHB')
    expect(viewBox()).toBe(boxText(provinceView(provinces.find((p) => p.code === 'GP')!.bounds, home)))
    expect(game().getAttribute('data-phase')).toBe('ask')
    // A drag on the zoomed map is a pan, not an answer.
    await tapPlace('JHB', 40)
    expect(game().getAttribute('data-phase')).toBe('ask')
    const back = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes('Back to South Africa'))!
    await act(async () => back.click())
    await wait(400)
    expect(viewBox()).toBe(VIEW_BOX)
    await tapPlace(target)
    expect(game().getAttribute('data-phase')).toBe('answered')
    expect(titleText()).toBe('Right: 2 points')
    expect(document.querySelector('[data-game-status]')!.textContent).toBe('Find it, round 1 of 10, 2 points')
    expect(document.querySelector(`[data-mark="answer"]`)!.getAttribute('d')).toBe(document.getElementById(`m-${target}`)!.getAttribute('d'))
    expect(document.querySelector('[data-game-note]')!.textContent).toBe(`Right: ${names.get(target)}. 2 points.`)
    // Focus moves to the next step.
    expect(document.activeElement?.textContent).toBe('Next place')
  })

  it('asks a small place with its province zoomed, scores a neighbour 1 and shows the answer', async () => {
    const date = dateWhere(true)
    await mount('', `${date}T08:00:00Z`)
    await open('find')
    const round = findRounds(date, places, home)[0]
    const place = places.find((p) => p.code === round.code)!
    await wait(400)
    expect(viewBox()).toBe(boxText(provinceView(place.provinceBounds, home)))
    expect(document.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe(place.province)
    const next = [...unpackNeighbours(NEIGHBOURS, [...data.ids].sort()).get(round.code)!].find((n) => places.find((p) => p.code === n)!.province === place.province)!
    await tapPlace(next)
    expect(titleText()).toBe('Close: 1 point')
    expect(document.querySelector('[data-mark="guess"]')).not.toBeNull()
    expect(document.querySelector('[data-mark="answer"]')).not.toBeNull()
    expect(game().textContent).toContain(`${names.get(next)} is next door to ${names.get(round.code)}.`)
  })

  it('moves a marker with the arrow keys without saying its name, gives nothing away while asking, and picks with Enter', async () => {
    await mount('?place=CPT')
    const tableBefore = [...document.querySelectorAll('#map-table tr[data-selected]')].map((r) => (r as HTMLElement).dataset.id)
    const panelLive = [...document.querySelectorAll('[aria-live]')].map((el) => el.textContent)
    await open('find')
    const target = findRounds('2026-11-30', places, home)[0].code
    expect(document.activeElement).toBe(mapRoot())
    expect(mapRoot().getAttribute('aria-describedby')).toBe('map-game-title map-game-keys')
    const visited: string[] = []
    for (const key of ['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) {
      await press(mapRoot(), key)
      const cursor = document.querySelector('[data-mark="cursor"]')!.getAttribute('d')
      const code = data.ids.find((id) => document.getElementById(`m-${id}`)!.getAttribute('d') === cursor)!
      visited.push(code)
      const note = document.querySelector('[data-game-note]')!.textContent!
      expect(note).toMatch(/^(Marker placed|Moved (north|east|south|west)), move \d+: a place in the [a-z-]+ of [A-Za-z -]+\. Enter picks it\.$/)
      // No live region names the marked place, or any place but the one the reader chose before the game.
      for (const live of document.querySelectorAll('[aria-live]')) {
        expect(live.textContent!.includes(names.get(code)!), `${key}: ${live.textContent}`).toBe(names.get(code) === 'City of Cape Town' && panelLive.includes(live.textContent))
      }
      // The panel, the search box, the legend and the address stay out of it.
      expect((document.querySelector('[data-panel]')!.closest('[hidden]') as HTMLElement | null)?.hidden).toBe(true)
      expect((document.getElementById('map-search')!.closest('[hidden]') as HTMLElement | null)?.hidden).toBe(true)
      expect(window.location.search).toBe('?place=CPT')
      expect([...document.querySelectorAll('#map-table tr[data-selected]')].map((r) => (r as HTMLElement).dataset.id)).toEqual(tableBefore)
      expect(getComputedStyle(document.getElementById('map-selection')!).display).toBe('none')
    }
    await press(mapRoot(), 'Enter')
    expect(game().getAttribute('data-phase')).toBe('answered')
    const picked = visited[visited.length - 1]
    const points = findScore(picked, target, unpackNeighbours(NEIGHBOURS, [...data.ids].sort()))
    expect(document.querySelector('[data-game-status]')!.textContent).toBe(`Find it, round 1 of 10, ${points} ${points === 1 ? 'point' : 'points'}`)
  })

  it('shows both values, the census source with its release and checked dates, and both profiles after every Higher or lower answer', async () => {
    await mount()
    await open('higher')
    const layer = data.layers.find((l) => l.id === higherLayer('2026-11-30', data.layers.map((l) => l.id)))!
    const pairs = higherPairs('2026-11-30', layer.id, layer.values)
    for (let i = 0; i < ROUNDS; i++) {
      const pair = pairs[i]
      expect(titleText()).toBe(higherQuestion(layer, layer.values[pair[0]], layer.values[pair[1]]))
      expect([...document.querySelectorAll('[data-pick]')].map((b) => b.getAttribute('data-pick'))).toEqual(pair.map((p) => data.ids[p]))
      expect([...document.querySelectorAll('[data-mark-label]')].map((t) => t.textContent)).toEqual(['A', 'B'])
      expect(document.activeElement?.getAttribute('data-pick')).toBe(data.ids[pair[0]])
      // Alternate right and wrong answers.
      const pick = i % 2 ? higherOf(pair, layer.values) : pair.find((p) => p !== higherOf(pair, layer.values))!
      await act(async () => (document.querySelector(`[data-pick="${data.ids[pick]}"]`) as HTMLButtonElement).click())
      await wait(5)
      expect(titleText()).toBe(i % 2 ? 'Right: 1 point' : 'Not this time: 0 points')
      const values = [...document.querySelectorAll('[data-value]')].map((v) => v.textContent)
      expect(values).toHaveLength(2)
      const source = document.querySelector('[data-game-source]')!
      expect(source.textContent).toContain(`Source: ${CENSUS_SOURCE.publisher}, ${CENSUS_SOURCE.title}`)
      expect([...source.querySelectorAll('time')].map((t) => t.getAttribute('datetime') ?? t.getAttribute('dateTime'))).toEqual([CENSUS_SOURCE.releasedOn, CENSUS_SOURCE.checkedOn])
      expect(source.textContent).toMatch(/Checked on SA Data Hub \d+ \w+ \d{4}\./)
      const links = [...game().querySelectorAll('a')].map((a) => a.getAttribute('href'))
      expect(links).toEqual(pair.map((p) => `/municipalities/${data.ids[p]}`))
      expect(document.activeElement?.textContent).toBe(i + 1 < ROUNDS ? 'Next pair' : 'See your score')
      await click(i + 1 < ROUNDS ? 'Next pair' : 'See your score')
    }
    expect(titleText()).toBe('Higher or lower: 5 of 10')
    expect(document.activeElement).toBe(document.getElementById('map-game-title'))
    expect(document.querySelector('[data-game-note]')!.textContent).toBe('You picked the answer in 5 of 10 pairs.')
  }, 30000)

  it('shares through the share menu, falls back to copying, and says when neither worked', async () => {
    await mount()
    await open('find')
    await skipAll()
    expect(titleText()).toBe('Find it: 0 of 20')
    expect(game().textContent).toContain('The set for 30 November 2026, the same for everyone.')
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    await click('Share your score')
    expect(share).toHaveBeenCalledWith({ title: 'SA Data Hub map game', text: 'SA Data Hub map game, 30 Nov 2026, Find it: 0 of 20', url: `${window.location.origin}/map?game=find` })
    expect(document.querySelector('[data-share]')!.getAttribute('data-share')).toBe('ok')

    delete (navigator as { share?: unknown }).share
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await click('Share your score')
    expect(writeText).toHaveBeenCalledWith(`SA Data Hub map game, 30 Nov 2026, Find it: 0 of 20 ${window.location.origin}/map?game=find`)
    expect(document.querySelector('[data-share]')!.textContent).toBe('Copied your score and the link.')

    writeText.mockRejectedValueOnce(new Error('denied'))
    await click('Share your score')
    expect(document.querySelector('[data-share]')!.getAttribute('data-share')).toBe('failed')
    expect(document.querySelector('[data-share]')!.textContent).toContain('Could not copy. Copy this instead: SA Data Hub map game')
    delete (navigator as { clipboard?: unknown }).clipboard
  }, 30000)

  it('opens from ?game=find and ?game=higher, and ignores any other value', async () => {
    await mount('?game=higher')
    await wait(50)
    expect(game().getAttribute('data-game')).toBe('higher')
    act(() => root?.unmount())
    await mount('?game=find')
    await wait(50)
    expect(game().getAttribute('data-game')).toBe('find')
    act(() => root?.unmount())
    await mount('?game=%3Cb%3E')
    await wait(50)
    expect(document.querySelector('section[data-game]')).toBeNull()
  })

  for (const how of ['the Leave button', 'Escape'] as const) {
    it(`puts the layer, selection, zoom and address back on leaving with ${how}`, async () => {
      const search = '?layer=pop-change&place=CPT&zoom=WC'
      await mount(search)
      const before = { view: viewBox(), layer: mapRoot().getAttribute('data-layer'), panel: document.querySelector('[data-panel]')!.getAttribute('data-panel') }
      expect(before.view).toBe(boxText(provinceView(provinces.find((p) => p.code === 'WC')!.bounds, home)))
      await open('higher')
      await act(async () => (document.querySelector('[data-pick]') as HTMLButtonElement).click())
      await click('Next pair')
      await wait(400)
      expect(mapRoot().hasAttribute('data-game')).toBe(true)
      if (how === 'Escape') await press(document.activeElement ?? document.body, 'Escape')
      else await click('Leave the game')
      await wait(100)
      expect(document.querySelector('section[data-game]')).toBeNull()
      expect(mapRoot().hasAttribute('data-game')).toBe(false)
      expect(document.querySelectorAll('[data-mark], [data-mark-label]')).toHaveLength(0)
      expect({ view: viewBox(), layer: mapRoot().getAttribute('data-layer'), panel: document.querySelector('[data-panel]')!.getAttribute('data-panel') }).toEqual(before)
      expect(document.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('WC')
      expect((document.getElementById('map-layer') as HTMLSelectElement).value).toBe('pop-change')
      expect(document.querySelector('#map-selection path[data-code="CPT"]')).not.toBeNull()
      expect(window.location.search).toBe(search)
      expect(document.activeElement?.textContent).toBe('Play a game')
    })
  }

  it('makes no request and touches no storage while playing', async () => {
    await mount()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const cookie = vi.spyOn(document, 'cookie', 'set')
    const requests = fetchSpy.mock.calls.length
    await open('find')
    await skipAll()
    await click('Try Higher or lower')
    for (let i = 0; i < ROUNDS; i++) {
      await act(async () => (document.querySelector('[data-pick]') as HTMLButtonElement).click())
      await click(i + 1 < ROUNDS ? 'Next pair' : 'See your score')
    }
    expect(fetchSpy.mock.calls.length).toBe(requests)
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  }, 30000)

  it('names the province of each Emalahleni in a pair: the answers, the profile links and the note (2043-08-18, round 1)', async () => {
    // The only day from 30 November 2026 to 2056 whose first pair is the two Emalahleni (found by search, M10).
    const date = '2043-08-18'
    const layer = data.layers.find((l) => l.id === higherLayer(date, data.layers.map((l) => l.id)))!
    const pair = higherPairs(date, layer.id, layer.values)[0]
    expect(pair.map((i) => data.ids[i]).sort()).toEqual(['EC136', 'MP312'])
    await mount('', `${date}T08:00:00Z`)
    await open('higher')
    await act(async () => (document.querySelector('[data-pick]') as HTMLButtonElement).click())
    await wait(5)
    const labelOf = { EC136: 'Emalahleni (Eastern Cape)', MP312: 'Emalahleni (Mpumalanga)' } as Record<string, string>
    const shown = pair.map((i) => labelOf[data.ids[i]])
    expect([...game().querySelectorAll('li strong:first-child')].map((s) => s.textContent)).toEqual(shown)
    expect([...game().querySelectorAll('li a')].map((a) => a.textContent)).toEqual(shown.map((s) => `Profile of ${s}`))
    const note = document.querySelector('[data-game-note]')!.textContent!
    for (const s of shown) expect(note).toContain(`${s}, `)
  })

  it('names the province of an Emalahleni it asks for in every Find it answer', async () => {
    const date = YEAR.find((d) => findRounds(d, places, home).some((r) => r.code === 'EC136' || r.code === 'MP312'))!
    const rounds = findRounds(date, places, home)
    const at = rounds.findIndex((r) => r.code === 'EC136' || r.code === 'MP312')
    const code = rounds[at].code
    const label = `Emalahleni (${code === 'EC136' ? 'Eastern Cape' : 'Mpumalanga'})`
    await mount('', `${date}T08:00:00Z`)
    await open('find')
    for (let i = 0; i < at; i++) {
      await click('Skip')
      await click('Next place')
    }
    expect(titleText()).toBe(question(rounds[at]))
    await click('Skip')
    expect(document.querySelector('[data-game-note]')!.textContent).toBe(`Skipped. ${label} is now shown on the map. 0 points.`)
    expect(game().textContent).toContain(`${label} is filled and outlined.`)
    expect([...game().querySelectorAll('a')].map((a) => a.textContent)).toEqual([`Profile of ${label}`])
  })

  it('labels a shared name with its province and leaves every other name alone', () => {
    const rows = new Map(municipalities.map((m) => [m.id, { name: m.name, province: m.provinceName }]))
    const label = placeLabeller(rows)
    const changed = data.ids.filter((id) => label(id) !== names.get(id))
    expect(changed.sort()).toEqual(['EC136', 'MP312'])
    expect(label('EC136')).toBe('Emalahleni (Eastern Cape)')
    expect(label('MP312')).toBe('Emalahleni (Mpumalanga)')
    expect(label('CPT')).toBe('City of Cape Town')
  })

  it('names the set by its date on the end screen, even when the game ends after midnight', async () => {
    // 23:50 in South Africa on 30 November.
    await mount('', '2026-11-30T21:50:00Z')
    await open('find')
    vi.setSystemTime(new Date('2026-11-30T22:10:00Z'))
    await skipAll()
    expect(game().textContent).toContain('The set for 30 November 2026, the same for everyone. A new set starts each midnight, South African time.')
    expect(game().textContent).not.toMatch(/today/i)
    expect(buttonNamed('Play this set again')).toBeDefined()
  }, 30000)

  it('puts no button on the map while a game is open, so no place it asks for or letter it draws is ever under one', async () => {
    const frame = () => document.querySelector('[data-status]')!
    const date = dateWhere(true)
    await mount('', `${date}T08:00:00Z`)
    // Exploring, the zoom buttons sit on the map.
    expect(frame().querySelectorAll('button').length).toBeGreaterThan(0)
    await open('find')
    await wait(400)
    // Zoomed to a province: Back to South Africa is there, under the map with the zoom buttons.
    expect(document.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).not.toBe('')
    for (const phase of ['asking', 'answered']) {
      expect(frame().querySelectorAll('button'), phase).toHaveLength(0)
      for (const name of ['Zoom in', 'Zoom out', 'Back to South Africa']) {
        const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent ?? '').includes(name))
        expect(b, `${phase}: ${name}`).toBeDefined()
      }
      if (phase === 'asking') await click('Skip')
    }
    await click('Leave the game')
    await open('higher')
    expect(frame().querySelectorAll('button')).toHaveLength(0)
    await click('Leave the game')
    expect(frame().querySelectorAll('button').length).toBeGreaterThan(0)
  })

  it('asks every place at a view where it lies wholly inside the frame, which then holds no button', () => {
    for (const place of places) {
      const plan = findPlan(place, home)
      if (!plan) continue
      const view = plan === 'national' ? home : parseBox(boxText(provinceView(place.provinceBounds, home)))
      const [x0, y0, x1, y1] = place.bounds
      expect(x0 >= view.x && y0 >= view.y && x1 <= view.x + view.w && y1 <= view.y + view.h, place.code).toBe(true)
    }
  })

  it('leaves the game on Escape inside the explorer, but not on Escape elsewhere on the page', async () => {
    const slot = await mount()
    const header = document.createElement('input')
    document.body.prepend(header)
    await open('higher')
    header.focus()
    await press(header, 'Escape')
    expect(game()).not.toBeNull()
    await press(document.body, 'Escape')
    expect(game()).not.toBeNull()
    await press(slot.querySelector('[data-pick]')!, 'Escape')
    await wait(50)
    expect(document.querySelector('section[data-game]')).toBeNull()
  })

  it('passes axe on every game screen', async () => {
    await mount()
    const check = async (when: string) => {
      const off = ['color-contrast', 'document-title', 'html-has-lang', 'region'].map((id) => [id, { enabled: false }])
      const results = await axe.run(document, { rules: Object.fromEntries(off) })
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), when).toEqual([])
    }
    await click('Play a game')
    await wait(50)
    await check('choosing')
    await act(async () => (document.querySelector('[data-choose="find"]') as HTMLButtonElement).click())
    await press(mapRoot(), 'ArrowUp')
    await check('Find it, asking, with the marker placed')
    await click('Skip')
    await check('Find it, answered')
    await click('Leave the game')
    await open('higher')
    await check('Higher or lower, asking')
    await act(async () => (document.querySelector('[data-pick]') as HTMLButtonElement).click())
    await check('Higher or lower, answered')
    for (let i = 0; i < ROUNDS; i++) {
      if (i > 0) await act(async () => (document.querySelector('[data-pick]') as HTMLButtonElement).click())
      await click(i + 1 < ROUNDS ? 'Next pair' : 'See your score')
    }
    await check('the end')
  }, 30000)
})
