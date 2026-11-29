/**
 * The maths of the map's zoom (docs/plan-map.md, M6): province views, the
 * small-target rule, pan and pinch, the limits, and the CSS transform that
 * animates one view into another. Pure functions on numbers, so the tests can
 * check every rule without a browser. A view is a viewBox in map units.
 */

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** [minX, minY, maxX, maxY] in map units, as map-index.json writes a bbox. */
export type Bounds = [number, number, number, number]

/** A province as the page passes it to the map. */
export interface MapProvince {
  code: string
  name: string
  bounds: Bounds
}

export interface Point {
  x: number
  y: number
}

/** A place whose box is narrower or shorter than this on screen is too small to tap reliably. */
export const MIN_TARGET_PX = 24
/** Space round a province when zoomed to it, as a share of its longer side, on each side. */
export const PROVINCE_PADDING = 0.05
/** The closest view is this many times the national one. */
export const MAX_ZOOM = 16
/** A view released within this factor of the national one goes back to national. */
export const SNAP_HOME = 1.1
/** The zoom buttons change the scale by this factor. */
export const BUTTON_STEP = 2

export function parseBox(viewBox: string): Box {
  const [x, y, w, h] = viewBox.trim().split(/[\s,]+/).map(Number)
  return { x, y, w, h }
}

/** A viewBox attribute, rounded to 0.01 of a map unit. */
export function boxText(b: Box): string {
  return [b.x, b.y, b.w, b.h].map((n) => String(Math.round(n * 100) / 100)).join(' ')
}

/**
 * The bounds of an SVG path. The map's paths use only M, l and z; the other
 * straight-line commands are read too. Curves throw, because their bounds are
 * not their points.
 */
export function pathBounds(d: string): Bounds {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let command = ''
  const visit = () => {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  for (let i = 0; i < tokens.length; ) {
    const t = tokens[i]
    if (/[a-zA-Z]/.test(t)) {
      command = t
      i++
      if (t === 'z' || t === 'Z') {
        x = startX
        y = startY
      } else if (!'MmLlHhVv'.includes(t)) {
        throw new Error(`The map paths use a command this reader does not handle: ${t}`)
      }
      continue
    }
    const n = Number(t)
    switch (command) {
      case 'M':
      case 'L':
      case 'm':
      case 'l': {
        const relative = command === 'm' || command === 'l'
        const ny = Number(tokens[i + 1])
        x = relative ? x + n : n
        y = relative ? y + ny : ny
        i += 2
        if (command === 'M' || command === 'm') {
          startX = x
          startY = y
          // Pairs after a moveto are linetos.
          command = command === 'M' ? 'L' : 'l'
        }
        break
      }
      case 'H':
      case 'h':
        x = command === 'h' ? x + n : n
        i++
        break
      case 'V':
      case 'v':
        y = command === 'v' ? y + n : n
        i++
        break
      default:
        throw new Error(`A number in a map path has no command: ${t}`)
    }
    visit()
  }
  if (minX === Infinity) throw new Error('A map path has no points')
  return [minX, minY, maxX, maxY]
}

/** Screen pixels per map unit when `view` fills a frame `frameWidth` px wide. */
export function pxPerUnit(view: Box, frameWidth: number): number {
  return frameWidth / view.w
}

/**
 * True when a place is too small to tap at this scale: its box is under
 * MIN_TARGET_PX wide or tall. An unmeasured frame (width 0) calls nothing small.
 */
export function isSmallTarget(bounds: Bounds, view: Box, frameWidth: number): boolean {
  if (!(frameWidth > 0)) return false
  const k = pxPerUnit(view, frameWidth)
  return Math.min(bounds[2] - bounds[0], bounds[3] - bounds[1]) * k < MIN_TARGET_PX
}

/** Grows the shorter side of a box, about its centre, to the frame's shape. */
export function fitAspect(b: Box, aspect: number): Box {
  let { w, h } = b
  if (w / h < aspect) w = h * aspect
  else h = w / aspect
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h }
}

const clampNumber = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/**
 * Keeps a view inside the limits: no wider than national, no narrower than
 * national / MAX_ZOOM, in the frame's shape, and never past the edge of the
 * national view, so the country cannot be moved out of sight. The scale is
 * kept about the view's centre.
 */
export function clampView(view: Box, home: Box): Box {
  const aspect = home.w / home.h
  const w = clampNumber(view.w, home.w / MAX_ZOOM, home.w)
  const h = w / aspect
  const cx = view.x + view.w / 2
  const cy = view.y + view.h / 2
  return {
    x: clampNumber(cx - w / 2, home.x, home.x + home.w - w),
    y: clampNumber(cy - h / 2, home.y, home.y + home.h - h),
    w,
    h,
  }
}

/** The view of a province: its bounds, PROVINCE_PADDING on each side, in the frame's shape, within the limits. */
export function provinceView(bounds: Bounds, home: Box): Box {
  const [x0, y0, x1, y1] = bounds
  const pad = Math.max(x1 - x0, y1 - y0) * PROVINCE_PADDING
  const padded = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad }
  return clampView(fitAspect(padded, home.w / home.h), home)
}

/** True when a view is closer than national. */
export function isZoomed(view: Box, home: Box): boolean {
  return view.w < home.w * 0.999
}

/** True when a released view is close enough to national to go back to it. */
export function nearHome(view: Box, home: Box): boolean {
  return view.w * SNAP_HOME >= home.w
}

/**
 * Scales a view by `factor` (2 is twice as close) and moves it so that the map
 * point under `from` (px in the frame) ends up under `to`. One finger is a pan
 * (factor 1); two fingers pinch about their midpoint.
 */
export function moveView(view: Box, frameWidth: number, factor: number, from: Point, to: Point, home: Box): Box {
  const k = pxPerUnit(view, frameWidth)
  const anchor = { x: view.x + from.x / k, y: view.y + from.y / k }
  const aspect = home.w / home.h
  const w = clampNumber(view.w / factor, home.w / MAX_ZOOM, home.w)
  const k2 = frameWidth / w
  const moved = { x: anchor.x - to.x / k2, y: anchor.y - to.y / k2, w, h: w / aspect }
  // clampView keeps the centre, and the scale is already in range, so only the position changes.
  return clampView(moved, home)
}

/** The button zoom: `factor` about the middle of the frame. */
export function zoomAtCentre(view: Box, frameWidth: number, factor: number, home: Box): Box {
  const mid = { x: frameWidth / 2, y: (frameWidth / 2) * (view.h / view.w) }
  return moveView(view, frameWidth, factor, mid, mid, home)
}

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * The view during a pan (one finger) or a pinch (two), from the view when the
 * gesture started and where the fingers started and are now, in frame px.
 */
export function gestureView(start: Box, frameWidth: number, from: Point[], to: Point[], home: Box): Box {
  if (from.length >= 2 && to.length >= 2) {
    const d0 = distance(from[0], from[1])
    const factor = d0 > 0 ? distance(to[0], to[1]) / d0 : 1
    return moveView(start, frameWidth, factor, midpoint(from[0], from[1]), midpoint(to[0], to[1]), home)
  }
  return moveView(start, frameWidth, 1, from[0], to[0], home)
}

/**
 * The CSS transform (origin at the frame's top left) that makes a map drawn
 * with viewBox `from` look like `to`, so a gesture or an animation can move the
 * drawn map without redrawing it. `s` is the scale, `tx` and `ty` px.
 */
export function transformBetween(from: Box, to: Box, frameWidth: number): { s: number; tx: number; ty: number } {
  const k = frameWidth / to.w
  return { s: from.w / to.w, tx: (from.x - to.x) * k, ty: (from.y - to.y) * k }
}

export function transformText(t: { s: number; tx: number; ty: number }): string {
  return `translate(${t.tx.toFixed(2)}px, ${t.ty.toFixed(2)}px) scale(${t.s.toFixed(5)})`
}

/**
 * Which place a tap means. The shape under the finger, unless that is missing
 * or large and the tap falls within reach of a small place: each small place
 * can be hit anywhere in a MIN_TARGET_PX square round its centre (or its own
 * box, if larger), and the nearest centre wins. `at` is in frame px.
 */
export function tapTarget(
  at: Point,
  hit: string | null,
  bounds: Map<string, Bounds>,
  view: Box,
  frameWidth: number,
): string | null {
  const hitBounds = hit ? bounds.get(hit) : undefined
  if (hitBounds && isSmallTarget(hitBounds, view, frameWidth)) return hit
  if (!(frameWidth > 0)) return hit
  const k = pxPerUnit(view, frameWidth)
  const p = { x: view.x + at.x / k, y: view.y + at.y / k }
  const reach = MIN_TARGET_PX / 2 / k
  let best: string | null = null
  let bestDistance = Infinity
  for (const [code, b] of bounds) {
    if (!isSmallTarget(b, view, frameWidth)) continue
    const cx = (b[0] + b[2]) / 2
    const cy = (b[1] + b[3]) / 2
    const dx = Math.abs(p.x - cx)
    const dy = Math.abs(p.y - cy)
    if (dx > Math.max(reach, (b[2] - b[0]) / 2) || dy > Math.max(reach, (b[3] - b[1]) / 2)) continue
    const d = Math.hypot(dx, dy)
    if (d < bestDistance) {
      best = code
      bestDistance = d
    }
  }
  return best ?? hit
}

/** True when a place lies wholly inside a view and is big enough there to see and tap. */
export function showsPlace(place: Bounds, view: Box, frameWidth: number): boolean {
  const inside = place[0] >= view.x && place[1] >= view.y && place[2] <= view.x + view.w && place[3] <= view.y + view.h
  return inside && !isSmallTarget(place, view, frameWidth)
}

/**
 * The view to move to so that a place chosen by search or the arrow keys can
 * be seen (M7), or null when the current view already shows it. In order: the
 * current view, the same zoom moved to centre the place, its province, the
 * national view, and last a closer view centred on it. `province` says
 * whether the result is the province's own view, so the map can name it.
 */
export function revealView(
  place: Bounds,
  provinceBounds: Bounds | undefined,
  view: Box,
  home: Box,
  frameWidth: number,
): { box: Box; province: boolean } | null {
  if (showsPlace(place, view, frameWidth)) return null
  // A new view must clear the size rule by a little, so that a viewBox rounded to 0.01 cannot tip the place under it.
  const fits = (box: Box) => showsPlace(place, box, frameWidth * 0.98)
  const cx = (place[0] + place[2]) / 2
  const cy = (place[1] + place[3]) / 2
  const centred = (w: number) => {
    const h = (w * home.h) / home.w
    return clampView({ x: cx - w / 2, y: cy - h / 2, w, h }, home)
  }
  if (isZoomed(view, home)) {
    const panned = centred(view.w)
    if (fits(panned)) return { box: panned, province: false }
  }
  if (provinceBounds) {
    const own = provinceView(provinceBounds, home)
    if (fits(own)) return { box: own, province: true }
  }
  if (fits(home)) return { box: home, province: false }
  // Twice the smallest target across its shorter side.
  const side = Math.max(1e-6, Math.min(place[2] - place[0], place[3] - place[1]))
  return { box: centred((frameWidth * side) / (2 * MIN_TARGET_PX)), province: false }
}

/** A province code from ?zoom=, in any case, or null if it is not one of `codes`. */
export function zoomFromParam(param: string, codes: string[]): string | null {
  const code = param.trim().toUpperCase()
  return codes.includes(code) ? code : null
}
