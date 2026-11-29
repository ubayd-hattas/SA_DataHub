/**
 * The DOM work of the map explorer, kept out of React so that a layer change
 * never re-renders 213 shapes or 213 table rows. Each function takes the
 * elements it changes, so the tests can run it in jsdom.
 */
import type { ExploreData, ExploreLayer } from '@/lib/map-explore'
import { rankNote, tableCaption, tableLocation, tableValue } from '@/lib/map-explore'

const SVG_NS = 'http://www.w3.org/2000/svg'

export interface Shapes {
  svg: SVGSVGElement
  /** The shape of each place, in the order of ExploreData.ids. */
  paths: SVGPathElement[]
  /** The group around each shape, which carries its bin (data-b). Same order. */
  bins: SVGGElement[]
  /** Drawn after every shape, so the selected outline is never covered. */
  selection: SVGGElement
  /** The "Tied" hatch, scaled with the zoom so it keeps its size on screen. */
  pattern: SVGPatternElement
}

/**
 * Turns the text of municipalities.svg into an element ready to insert. It
 * takes the same viewBox as the province preview, so nothing moves when the
 * shapes replace it. Throws if a place has no shape.
 */
export function prepareShapes(text: string, doc: Document, ids: string[], viewBox: string): Shapes {
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml')
  const source = parsed.documentElement
  if (source.nodeName !== 'svg') throw new Error('The map file is not an SVG')
  const svg = doc.importNode(source, true) as unknown as SVGSVGElement
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('class', 'block h-full w-full')
  // The table and the panel give every figure in words, and the layer menu
  // names what the colours show.
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')

  const byId = new Map<string, SVGPathElement>()
  for (const path of svg.querySelectorAll<SVGPathElement>('path[id^="m-"]')) byId.set(path.id.slice(2), path)
  const paths = ids.map((id) => {
    const path = byId.get(id)
    if (!path) throw new Error(`The map file has no shape for ${id}`)
    return path
  })
  // Each shape sits in its own <g>, which carries the bin. In Chrome, changing
  // an attribute on a <path> restyles its long `d` geometry and made a layer
  // change take 80 to 100 ms with a 6x slower processor; changing it on the
  // <g> took 20 to 30 ms (measured 29 November 2026). globals.css colours
  // `[data-b] > path` as well as `path[data-b]`.
  const bins = paths.map((path) => {
    const g = doc.createElementNS(SVG_NS, 'g') as SVGGElement
    path.replaceWith(g)
    g.append(path)
    return g
  })

  // The "Tied" hatch for categorical layers (docs/DESIGN.md, Map colours).
  const defs = doc.createElementNS(SVG_NS, 'defs')
  const pattern = doc.createElementNS(SVG_NS, 'pattern') as SVGPatternElement
  for (const [k, v] of Object.entries({ id: 'map-tied-hatch', patternUnits: 'userSpaceOnUse', width: '6', height: '6', patternTransform: 'rotate(45)' })) {
    pattern.setAttribute(k, v)
  }
  const ground = doc.createElementNS(SVG_NS, 'rect')
  ground.setAttribute('class', 'map-hatch-ground')
  ground.setAttribute('width', '6')
  ground.setAttribute('height', '6')
  const line = doc.createElementNS(SVG_NS, 'line')
  line.setAttribute('class', 'map-hatch-line')
  for (const [k, v] of Object.entries({ x1: '3', y1: '0', x2: '3', y2: '6' })) line.setAttribute(k, v)
  pattern.append(ground, line)
  defs.append(pattern)
  svg.prepend(defs)

  const selection = doc.createElementNS(SVG_NS, 'g') as SVGGElement
  selection.setAttribute('id', 'map-selection')
  svg.append(selection)
  return { svg, paths, bins, selection, pattern }
}

/** Colours every shape for a layer: one attribute on the root and one on each shape's group. */
export function recolour(root: Element, shapes: Shapes, layer: Pick<ExploreLayer, 'id' | 'kind' | 'bins'>): void {
  root.setAttribute('data-ramp', layer.kind)
  const { bins } = shapes
  for (let i = 0; i < bins.length; i++) bins[i].setAttribute('data-b', layer.bins[i])
  root.setAttribute('data-layer', layer.id)
}

/** Outlines one shape (or none) with a copy drawn last. The shapes themselves are not touched. */
export function showSelection(shapes: Shapes, code: string | null, data: ExploreData): void {
  const i = code === null ? undefined : data.index.get(code)
  const path = i === undefined ? null : shapes.paths[i]
  if (!path) {
    shapes.selection.replaceChildren()
    return
  }
  const copy = path.ownerDocument.createElementNS(SVG_NS, 'path')
  copy.setAttribute('d', path.getAttribute('d')!)
  copy.setAttribute('data-selected', '')
  copy.setAttribute('data-code', code!)
  shapes.selection.replaceChildren(copy)
}

// ─── The table ──────────────────────────────────────────────────────────────

export interface TableRow {
  row: HTMLTableRowElement
  name: string
  province: string
  rank: HTMLTableCellElement
  value: HTMLTableCellElement
}

/**
 * The rows the server rendered, by municipality code. The names and provinces
 * are read from here, so the page sends them once.
 */
export function readTable(table: HTMLTableElement): Map<string, TableRow> {
  const rows = new Map<string, TableRow>()
  for (const row of table.tBodies[0].rows) {
    const code = row.dataset.id
    const rank = row.querySelector<HTMLTableCellElement>('[data-cell="rank"]')
    const value = row.querySelector<HTMLTableCellElement>('[data-cell="value"]')
    const name = row.querySelector('th')?.textContent?.trim()
    const province = row.querySelector('[data-cell="province"]')?.textContent?.trim()
    if (code && rank && value && name && province) rows.set(code, { row, name, province, rank, value })
  }
  return rows
}

/** Throws if nothing is marked for `key`, so old words are never left behind without a sound. */
function setText(root: ParentNode, key: string, text: string) {
  const targets = root.querySelectorAll(`[data-map-text="${key}"]`)
  if (targets.length === 0) throw new Error(`No element is marked data-map-text="${key}"`)
  for (const el of targets) el.textContent = text
}

/**
 * Rewrites the table for a layer: each row's rank and value, the order (rank
 * 1 first, then by name), the caption, the column heading and the rank note.
 * The party layer has no ranks: its rank column is hidden and its rows go by
 * name. `scope` holds every element marked with data-map-text, including the
 * source line, which is outside the table's section. The census source and the
 * election one are both in the page; only the layer's own is shown.
 */
export function updateTable(scope: ParentNode, table: HTMLTableElement, rows: Map<string, TableRow>, data: ExploreData, layer: ExploreLayer): void {
  const doc = table.ownerDocument
  const order: { rank: number; name: string; row: HTMLTableRowElement }[] = []
  const pages: { province: string; page: number }[] = []
  const census = layer.table ? data.tables[layer.table] : null
  const ranked = layer.kind !== 'cat'
  const small = (text: string) => {
    const span = doc.createElement('span')
    span.className = 'block text-caption'
    span.textContent = text
    return span
  }
  data.ids.forEach((code, i) => {
    const r = rows.get(code)
    if (!r) return
    if (census) pages.push({ province: r.province, page: census.pages[i] })
    r.rank.hidden = !ranked
    r.rank.textContent = ranked ? String(layer.ranks[i]) : ''
    if (layer.joint[i]) r.rank.append(small('joint'))
    r.value.textContent = tableValue(layer, layer.values[i])
    // A party's name and share may need more than one line; a number must not break.
    r.value.classList.toggle('whitespace-nowrap', ranked)
    const note = layer.election?.notes?.[i]
    if (note) r.value.append(small(note))
    order.push({ rank: ranked ? layer.ranks[i] : 0, name: r.name, row: r.row })
  })
  order.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'en'))
  table.tBodies[0].append(...order.map((o) => o.row))
  setText(scope, 'label', layer.label)
  setText(scope, 'column', layer.column)
  setText(scope, 'caption', tableCaption(layer, data.ids.length))
  setText(scope, 'rank-note', rankNote(layer))
  if (census) setText(scope, 'location', tableLocation(census.name, pages))
  const kind = census ? 'census' : 'election'
  setHidden(scope, '[data-map-source]', (el) => el.getAttribute('data-map-source') !== kind)
  setHidden(scope, '[data-map-ranked]', () => !ranked)
}

/** Like setText, it throws if nothing is marked. */
function setHidden(root: ParentNode, selector: string, hidden: (el: Element) => boolean) {
  const targets = root.querySelectorAll<HTMLElement>(selector)
  if (targets.length === 0) throw new Error(`No element matches ${selector}`)
  for (const el of targets) el.hidden = hidden(el)
}

/** Marks the selected row, so it stands out when the reader scrolls to the table. */
export function markRow(rows: Map<string, TableRow>, code: string | null): void {
  for (const [id, r] of rows) {
    if (id === code) r.row.setAttribute('data-selected', '')
    else r.row.removeAttribute('data-selected')
  }
}

// ─── Zoom ───────────────────────────────────────────────────────────────────

/**
 * Shows a committed view (docs/plan-map.md, M6): the viewBox, no transform,
 * and the hatch scaled by `hatchScale` (the view's width over the national
 * width) so its stripes keep their size on screen.
 */
export function applyView(shapes: Shapes, viewBox: string, hatchScale: number): void {
  const { style } = shapes.svg
  style.transition = ''
  style.transform = ''
  style.willChange = ''
  shapes.svg.setAttribute('viewBox', viewBox)
  shapes.pattern.setAttribute('patternTransform', `rotate(45) scale(${hatchScale.toFixed(4)})`)
}

/** Moves the drawn map with a CSS transform, without redrawing it. `ms` animates the move. */
export function moveDrawn(shapes: Shapes, transform: string, ms = 0): void {
  const { style } = shapes.svg
  style.transformOrigin = '0 0'
  style.willChange = 'transform'
  style.transition = ms > 0 ? `transform ${ms}ms ease-out` : ''
  style.transform = transform
}
