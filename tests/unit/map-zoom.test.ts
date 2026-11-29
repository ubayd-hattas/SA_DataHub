/**
 * The zoom maths of the map (docs/plan-map.md, M6): the 24 px rule, province
 * views, the limits, pan and pinch, the transform that animates a view, near
 * misses and the ?zoom= link.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import mapIndex from '@/data/geo/map-index.json'
import { searchFor, DEFAULT_LAYER } from '@/lib/map-explore'
import { mapProvinces } from '@/lib/map-provinces'
import {
  MAX_ZOOM,
  MIN_TARGET_PX,
  PROVINCE_PADDING,
  clampView,
  fitAspect,
  gestureView,
  isSmallTarget,
  isZoomed,
  moveView,
  nearHome,
  parseBox,
  pathBounds,
  provinceView,
  tapTarget,
  transformBetween,
  zoomAtCentre,
  zoomFromParam,
  type Bounds,
  type Box,
} from '@/lib/map-zoom'

const SVG = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
const HOME = parseBox('-4 -4 1008 879')
const places = mapIndex.places as Record<string, { province: string; bbox: number[] }>
const bounds = new Map<string, Bounds>(
  [...SVG.matchAll(/<path id="m-([^"]+)" d="([^"]+)"/g)].map((m) => [m[1], pathBounds(m[2])]),
)
/** The map on a 375 px phone: the page has a 16 px gutter on each side. */
const PHONE = 343
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6)

describe('reading the shapes', () => {
  it('reads a box from every path that matches the map index', () => {
    expect(bounds.size).toBe(213)
    for (const [code, b] of bounds) expect(b, code).toEqual(places[code].bbox)
  })

  it('reads relative and absolute straight lines, and refuses curves', () => {
    expect(pathBounds('M10 10l5 0 0 5-10 0zM0 0h3v-2')).toEqual([0, -2, 15, 15])
    expect(pathBounds('M1 1L4 5H0V-1')).toEqual([0, -1, 4, 5])
    expect(() => pathBounds('M0 0c1 1 2 2 3 3')).toThrow(/command/)
    expect(() => pathBounds('')).toThrow(/no points/)
  })
})

describe('the 24 px rule', () => {
  it('calls a place small when its box is under 24 px wide or tall at the rendered scale', () => {
    // 1 map unit is 1 px when the frame is as wide as the view.
    const view: Box = { x: 0, y: 0, w: 500, h: 500 }
    expect(MIN_TARGET_PX).toBe(24)
    expect(isSmallTarget([0, 0, 24, 100], view, 500)).toBe(false)
    expect(isSmallTarget([0, 0, 23.9, 100], view, 500)).toBe(true)
    expect(isSmallTarget([0, 0, 100, 23.9], view, 500)).toBe(true)
    // The same box is not small on a frame twice as wide.
    expect(isSmallTarget([0, 0, 23.9, 100], view, 1000)).toBe(false)
    // An unmeasured frame calls nothing small.
    expect(isSmallTarget([0, 0, 1, 1], view, 0)).toBe(false)
  })

  it('makes every Gauteng place small on a phone, and each one big enough once zoomed to Gauteng', () => {
    const gp = provinceView(mapIndex.provinces.GP.bbox as Bounds, HOME)
    const gauteng = [...bounds].filter(([code]) => places[code].province === 'GP')
    expect(gauteng).toHaveLength(9)
    // Tshwane is the largest and is still under 24 px tall at national view on a phone.
    for (const [code, b] of gauteng) expect(isSmallTarget(b, HOME, PHONE), code).toBe(true)
    for (const [code, b] of gauteng) expect(isSmallTarget(b, gp, PHONE), code).toBe(false)
  })

  it('leaves the largest places selectable at national view on a phone, and fewer small ones on a wide screen', () => {
    for (const code of ['NC065', 'EC101', 'NC087']) expect(isSmallTarget(bounds.get(code)!, HOME, PHONE), code).toBe(false)
    const small = (width: number) => [...bounds.values()].filter((b) => isSmallTarget(b, HOME, width)).length
    expect(small(PHONE)).toBeGreaterThan(100)
    expect(small(771)).toBeLessThan(small(PHONE))
  })
})

describe('province views', () => {
  const aspect = HOME.w / HOME.h

  it('shows the province box with its padding, centred, in the frame shape and inside the country', () => {
    for (const p of mapProvinces()) {
      const [x0, y0, x1, y1] = p.bounds
      const pad = Math.max(x1 - x0, y1 - y0) * PROVINCE_PADDING
      const v = provinceView(p.bounds, HOME)
      close(v.w / v.h, aspect)
      // The padded box fits, and fills the view in one direction.
      expect(v.w).toBeGreaterThanOrEqual(x1 - x0 + 2 * pad - 1e-6)
      expect(v.h).toBeGreaterThanOrEqual(y1 - y0 + 2 * pad - 1e-6)
      const fills = Math.abs(v.w - (x1 - x0 + 2 * pad)) < 1e-6 || Math.abs(v.h - (y1 - y0 + 2 * pad)) < 1e-6
      expect(fills, p.code).toBe(true)
      // Inside the country frame, and the province is in view.
      expect(v.x).toBeGreaterThanOrEqual(HOME.x)
      expect(v.y).toBeGreaterThanOrEqual(HOME.y)
      expect(v.x + v.w).toBeLessThanOrEqual(HOME.x + HOME.w + 1e-6)
      expect(v.y + v.h).toBeLessThanOrEqual(HOME.y + HOME.h + 1e-6)
      expect(v.x <= x0 && v.y <= y0 && v.x + v.w >= x1 && v.y + v.h >= y1, p.code).toBe(true)
      expect(isZoomed(v, HOME), p.code).toBe(true)
    }
  })

  it('centres Gauteng exactly, since it is far from the edges', () => {
    const [x0, y0, x1, y1] = mapIndex.provinces.GP.bbox
    const v = provinceView([x0, y0, x1, y1], HOME)
    close(v.x + v.w / 2, (x0 + x1) / 2)
    close(v.y + v.h / 2, (y0 + y1) / 2)
    const pad = (y1 - y0) * PROVINCE_PADDING
    close(v.h, y1 - y0 + 2 * pad)
  })

  it('grows the short side about the centre', () => {
    expect(fitAspect({ x: 0, y: 0, w: 10, h: 10 }, 2)).toEqual({ x: -5, y: 0, w: 20, h: 10 })
    expect(fitAspect({ x: 0, y: 0, w: 10, h: 10 }, 0.5)).toEqual({ x: 0, y: -5, w: 10, h: 20 })
  })
})

describe('limits', () => {
  it('never shows more than the country, closer than MAX_ZOOM, or past an edge', () => {
    expect(clampView({ x: -500, y: -500, w: 5000, h: 5000 }, HOME)).toEqual(HOME)
    const tiny = clampView({ x: 500, y: 400, w: 1, h: 1 }, HOME)
    close(tiny.w, HOME.w / MAX_ZOOM)
    close(tiny.w / tiny.h, HOME.w / HOME.h)
    const off = clampView({ x: 2000, y: -900, w: 100, h: 100 / (HOME.w / HOME.h) }, HOME)
    close(off.x, HOME.x + HOME.w - 100)
    close(off.y, HOME.y)
  })

  it('goes home when a view is released within 10% of national', () => {
    expect(nearHome(HOME, HOME)).toBe(true)
    expect(nearHome({ ...HOME, w: HOME.w / 1.05 }, HOME)).toBe(true)
    expect(nearHome({ ...HOME, w: HOME.w / 1.2 }, HOME)).toBe(false)
  })
})

describe('pan and pinch', () => {
  const gp = provinceView(mapIndex.provinces.GP.bbox as Bounds, HOME)
  const k = PHONE / gp.w

  it('pans by the finger, in map units', () => {
    const v = gestureView(gp, PHONE, [{ x: 100, y: 100 }], [{ x: 150, y: 80 }], HOME)
    close(v.w, gp.w)
    close(v.x, gp.x - 50 / k)
    close(v.y, gp.y + 20 / k)
  })

  it('cannot pan the country out of view', () => {
    const v = gestureView(gp, PHONE, [{ x: 0, y: 0 }], [{ x: 100000, y: 100000 }], HOME)
    close(v.x, HOME.x)
    close(v.y, HOME.y)
  })

  it('pinches about the fingers: twice the spread is twice as close, and the point between them stays put', () => {
    const from = [{ x: 120, y: 150 }, { x: 220, y: 150 }]
    const to = [{ x: 70, y: 150 }, { x: 270, y: 150 }]
    const v = gestureView(gp, PHONE, from, to, HOME)
    close(v.w, gp.w / 2)
    // The map point under the midpoint (170, 150) before is under it after.
    close(gp.x + 170 / k, v.x + 170 / (PHONE / v.w))
    close(gp.y + 150 / k, v.y + 150 / (PHONE / v.w))
  })

  it('stops a pinch at the closest zoom and at national', () => {
    const apart = gestureView(gp, PHONE, [{ x: 160, y: 150 }, { x: 170, y: 150 }], [{ x: 0, y: 150 }, { x: 340, y: 150 }], HOME)
    close(apart.w, HOME.w / MAX_ZOOM)
    const together = gestureView(gp, PHONE, [{ x: 0, y: 150 }, { x: 340, y: 150 }], [{ x: 160, y: 150 }, { x: 170, y: 150 }], HOME)
    expect(together).toEqual(HOME)
  })

  it('zooms about the middle with the buttons', () => {
    const v = zoomAtCentre(HOME, PHONE, 2, HOME)
    close(v.w, HOME.w / 2)
    close(v.x + v.w / 2, HOME.x + HOME.w / 2)
    close(v.y + v.h / 2, HOME.y + HOME.h / 2)
    expect(moveView(v, PHONE, 0.25, { x: 0, y: 0 }, { x: 0, y: 0 }, HOME)).toEqual(HOME)
  })

  it('animates with a transform that puts every map point where the new view draws it', () => {
    const t = transformBetween(HOME, gp, PHONE)
    const kHome = PHONE / HOME.w
    for (const p of [{ x: 700, y: 260 }, { x: 0, y: 0 }, { x: 900, y: 800 }]) {
      const before = { x: (p.x - HOME.x) * kHome, y: (p.y - HOME.y) * kHome }
      close(before.x * t.s + t.tx, (p.x - gp.x) * k)
      close(before.y * t.s + t.ty, (p.y - gp.y) * k)
    }
  })
})

describe('which place a tap means', () => {
  const gp = provinceView(mapIndex.provinces.GP.bbox as Bounds, HOME)
  const toPx = (view: Box, x: number, y: number) => ({ x: (x - view.x) * (PHONE / view.w), y: (y - view.y) * (PHONE / view.w) })

  it('takes the shape under the finger when it is small', () => {
    const [x0, y0, x1, y1] = bounds.get('JHB')!
    expect(tapTarget(toPx(HOME, (x0 + x1) / 2, (y0 + y1) / 2), 'JHB', bounds, HOME, PHONE)).toBe('JHB')
  })

  it('counts a near miss on a small place, and leaves a tap on a large place far from small ones alone', () => {
    // Just off the middle of Johannesburg, on its neighbour, at national view.
    const [x0, y0, x1, y1] = bounds.get('JHB')!
    const near = toPx(HOME, (x0 + x1) / 2 + 2, (y0 + y1) / 2)
    expect(tapTarget(near, null, bounds, HOME, PHONE)).not.toBeNull()
    const [a, b, c, d] = bounds.get('NC065')!
    const middle = toPx(HOME, (a + c) / 2, (b + d) / 2)
    expect(tapTarget(middle, 'NC065', bounds, HOME, PHONE)).toBe('NC065')
    // Zoomed to Gauteng nothing there is small, so the shape under the finger is the answer.
    expect(tapTarget(toPx(gp, (x0 + x1) / 2, (y0 + y1) / 2), 'JHB', bounds, gp, PHONE)).toBe('JHB')
    expect(tapTarget({ x: 1, y: 1 }, null, bounds, gp, PHONE)).toBeNull()
  })
})

describe('the ?zoom= link', () => {
  const codes = mapProvinces().map((p) => p.code)

  it('takes a province code in any case and ignores junk', () => {
    expect(zoomFromParam('gp', codes)).toBe('GP')
    expect(zoomFromParam(' KZN ', codes)).toBe('KZN')
    for (const junk of ['', 'XX', 'GP,WC', '<b>', 'Gauteng', '../GP']) expect(zoomFromParam(junk, codes)).toBeNull()
  })

  it('is written when a province is shown and dropped at national view', () => {
    expect(searchFor('?place=JHB', DEFAULT_LAYER, 'JHB', 'GP')).toBe('?place=JHB&zoom=GP')
    expect(searchFor('?zoom=GP&x=1', DEFAULT_LAYER, null, null)).toBe('?x=1')
    expect(searchFor('?zoom=junk', DEFAULT_LAYER, null)).toBe('')
  })

  it('lists nine provinces by name with their boxes from the map index', () => {
    const list = mapProvinces()
    expect(list.map((p) => p.code).sort()).toEqual(Object.keys(mapIndex.provinces).sort())
    expect(list.map((p) => p.name)).toEqual([...list.map((p) => p.name)].sort((a, b) => a.localeCompare(b, 'en')))
    expect(list.find((p) => p.code === 'GP')!.name).toBe('Gauteng')
  })
})
