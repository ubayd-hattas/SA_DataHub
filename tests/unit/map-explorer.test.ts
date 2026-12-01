// @vitest-environment jsdom
/**
 * The map explorer (docs/plan-map.md, M5): the pure rules, the DOM work, the
 * panel and the legend, and the explorer itself rendered in jsdom against the
 * server's own table and the real shapes file.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import axe from 'axe-core'
import MapPage from '@/app/map/page'
import { MapExplorer } from '@/app/map/MapExplorer'
import { MapLegend } from '@/components/map/MapLegend'
import { MapPanel } from '@/components/map/MapPanel'
import { getAllMunicipalities } from '@/data/mock'
import { markRow, prepareShapes, readTable, recolour, showSelection, updateTable } from '@/lib/map-dom'
import {
  DEFAULT_LAYER,
  TAP_SLOP_PX,
  findLayer,
  isTap,
  layerFromParam,
  legendRows,
  placeFacts,
  placeFromParam,
  searchFor,
  tableLocation,
  tableValue,
  unpack,
} from '@/lib/map-explore'
import { censusLayers, toClientData } from '@/lib/map-layers'
import { boxText, parseBox, pathBounds, provinceView, showsPlace } from '@/lib/map-zoom'
import { nextPlace, startPlace } from '@/lib/map-keys'
import { mapCompass, mapProvinces } from '@/lib/map-provinces'
import { CENSUS_SOURCE, CENSUS_TABLE_NAMES } from '@/lib/municipality-profile'

// The panel's links need no router here.
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
    createElement('a', { href, ...rest }, children),
}))

const SVG = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
const packed = toClientData(censusLayers())
const data = unpack(packed)
const municipalities = getAllMunicipalities()
const VIEW_BOX = '-4 -4 1008 879'
const provinces = mapProvinces()
const compass = mapCompass(data.ids)

/** The words the source line under the table must show for a layer: its census table and printed pages. */
function sourceLocation(layerId: string): string {
  const full = censusLayers().find((l) => l.id === layerId)!
  const rows = municipalities.map((m) => ({ province: m.provinceName, page: full.places[m.id].page }))
  return tableLocation(CENSUS_TABLE_NAMES[full.table], rows)
}

describe('rules', () => {
  it('counts a tap only when the pointer moved less than 8 px', () => {
    const down = { id: 1, x: 100, y: 100 }
    expect(TAP_SLOP_PX).toBe(8)
    expect(isTap(down, { id: 1, x: 100, y: 100 })).toBe(true)
    expect(isTap(down, { id: 1, x: 105, y: 105 })).toBe(true) // 7.1 px
    expect(isTap(down, { id: 1, x: 108, y: 100 })).toBe(false)
    expect(isTap(down, { id: 1, x: 100, y: 160 })).toBe(false) // a scroll
    expect(isTap(down, { id: 2, x: 100, y: 100 })).toBe(false) // another finger
    expect(isTap(null, { id: 1, x: 100, y: 100 })).toBe(false) // cancelled
  })

  it('takes only known layers and places from a link, in any case, and ignores junk', () => {
    expect(layerFromParam('pop-change', data)).toBe('pop-change')
    for (const junk of ['', 'POP-CHANGE', 'nonsense', '<script>', 'pop-change ']) expect(layerFromParam(junk, data)).toBeNull()
    expect(placeFromParam('cpt', data)).toBe('CPT')
    expect(placeFromParam(' EC101 ', data)).toBe('EC101')
    for (const junk of ['', 'XYZ', '<b>x</b>', 'CPT,JHB', '../CPT']) expect(placeFromParam(junk, data)).toBeNull()
  })

  it('writes a link that keeps other parameters and leaves out the default layer', () => {
    expect(searchFor('', DEFAULT_LAYER, null)).toBe('')
    expect(searchFor('?layer=nonsense', DEFAULT_LAYER, 'CPT')).toBe('?place=CPT')
    expect(searchFor('?utm=x&place=JHB', 'pop-change', null)).toBe('?utm=x&layer=pop-change')
    expect(searchFor('', 'pop-change', 'CPT')).toBe('?layer=pop-change&place=CPT')
  })

  it('has legend counts that add up to 213 for every layer, with the falls marked', () => {
    for (const layer of data.layers) {
      const rows = legendRows(layer)
      expect(rows.reduce((sum, r) => sum + r.count, 0), layer.id).toBe(213)
      expect(rows.map((r) => r.label), layer.id).toEqual(layer.binLabels)
      expect(rows.some((r) => r.fell), layer.id).toBe(layer.kind === 'div')
    }
  })

  it('says a fall and a rise in words', () => {
    const change = findLayer(data, 'pop-change')
    expect(tableValue(change, '-2.1')).toBe('Fell 2.1%')
    expect(tableValue(change, '12.0')).toBe('Rose 12.0%')
    expect(tableValue(findLayer(data, 'household-size'), '3.4')).toBe('3.4')
  })

  it('gives each place its population and the printed page of its table', () => {
    const full = censusLayers()
    for (const m of municipalities) {
      for (const layer of data.layers) {
        const facts = placeFacts(data, layer, m.id)!
        const place = full.find((l) => l.id === layer.id)!.places[m.id]
        expect(facts.page, `${layer.id} ${m.id}`).toBe(place.page)
      }
      expect(placeFacts(data, data.layers[0], m.id)!.population.replace(/\s/g, '')).toBe(String(m.population2022))
    }
    expect(placeFacts(data, data.layers[0], 'XYZ')).toBeNull()
  })
})

describe('the shapes', () => {
  const shapes = prepareShapes(SVG, document, data.ids, VIEW_BOX)
  const root = document.createElement('div')
  root.append(shapes.svg)

  it('finds a shape for each of the 213 places, each in its own group', () => {
    expect(shapes.paths).toHaveLength(213)
    expect(shapes.paths.map((p) => p.id.slice(2))).toEqual(data.ids)
    shapes.paths.forEach((p, i) => expect(p.parentElement).toBe(shapes.bins[i]))
    expect(shapes.svg.getAttribute('viewBox')).toBe(VIEW_BOX)
    expect(shapes.svg.querySelector('pattern#map-tied-hatch')).not.toBeNull()
  })

  it('sets 213 bins and the ramp for every layer', () => {
    for (const layer of data.layers) {
      recolour(root, shapes, layer)
      expect(root.getAttribute('data-ramp')).toBe(layer.kind)
      expect(root.getAttribute('data-layer')).toBe(layer.id)
      const bins = shapes.bins.map((g) => g.getAttribute('data-b'))
      expect(bins.filter((b) => /^[0-4]$/.test(b ?? ''))).toHaveLength(213)
      expect(bins.join('')).toBe(layer.bins)
    }
  })

  it('draws the selection as a copy after every shape, with no bin, and clears it', () => {
    showSelection(shapes, 'CPT', data)
    const copy = shapes.selection.querySelector('path')!
    expect(copy.getAttribute('d')).toBe(shapes.paths[data.index.get('CPT')!].getAttribute('d'))
    expect(copy.hasAttribute('data-b')).toBe(false)
    expect(copy.hasAttribute('data-selected')).toBe(true)
    expect(shapes.svg.lastElementChild).toBe(shapes.selection)
    // A layer change does not touch it.
    recolour(root, shapes, findLayer(data, 'pop-change'))
    expect(shapes.selection.querySelector('path')).toBe(copy)
    showSelection(shapes, null, data)
    expect(shapes.selection.childElementCount).toBe(0)
  })

  it('refuses a file with a missing shape', () => {
    expect(() => prepareShapes(SVG.replace('id="m-CPT"', 'id="m-NOPE"'), document, data.ids, VIEW_BOX)).toThrow(/CPT/)
  })
})

describe('the table following the layer', () => {
  function serverPage() {
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(createElement(MapPage))
    return host
  }

  it('reads all 213 names and provinces from the server table', () => {
    const rows = readTable(serverPage().querySelector('table#map-table') as HTMLTableElement)
    expect(rows.size).toBe(213)
    for (const m of municipalities) expect({ name: rows.get(m.id)!.name, province: rows.get(m.id)!.province }).toEqual({ name: m.name, province: m.provinceName })
  })

  it('rewrites values, ranks, order and headings in place for another layer', () => {
    const page = serverPage()
    const table = page.querySelector('table#map-table') as HTMLTableElement
    const rows = readTable(table)
    const firstRow = rows.get('CPT')!.row
    const layer = findLayer(data, 'pop-change')
    updateTable(page, table, rows, data, layer)

    const trs = [...table.tBodies[0].rows]
    expect(trs).toHaveLength(213)
    expect(rows.get('CPT')!.row).toBe(firstRow) // the same rows, moved, not new ones
    const ranks = trs.map((tr) => Number(tr.querySelector('[data-cell="rank"]')!.firstChild!.textContent))
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    const full = censusLayers().find((l) => l.id === 'pop-change')!
    for (const tr of trs) {
      const code = tr.dataset.id!
      const place = full.places[code]
      expect(tr.querySelector('[data-cell="rank"]')!.textContent, code).toBe(`${place.rank}${place.joint ? 'joint' : ''}`)
      expect(tr.querySelector('[data-cell="value"]')!.textContent, code).toBe(tableValue(layer, place.printed))
    }
    expect(page.querySelector('[data-map-text="column"]')!.textContent).toBe('Change')
    expect(page.querySelector('[data-map-text="label"]')!.textContent).toBe(layer.label)
    expect(page.querySelector('[data-map-text="rank-note"]')!.textContent).toBe('Rank 1 is the largest rise.')
    expect(page.querySelector('[data-map-text="caption"]')!.textContent).toContain('213 municipalities')
    expect(page.querySelector('[data-map-text="location"]')!.textContent).toContain('Person indicators per municipality')
  })

  it('refuses a scope that misses one of the words it has to rewrite', () => {
    const page = serverPage()
    const table = page.querySelector('table#map-table') as HTMLTableElement
    expect(() => updateTable(table.closest('section')!, table, readTable(table), data, findLayer(data, 'pop-change'))).toThrow(/location/)
  })

  it('marks one selected row', () => {
    const rows = readTable(serverPage().querySelector('table#map-table') as HTMLTableElement)
    markRow(rows, 'JHB')
    expect([...rows.values()].filter((r) => r.row.hasAttribute('data-selected')).map((r) => r.row.dataset.id)).toEqual(['JHB'])
    markRow(rows, null)
    expect([...rows.values()].some((r) => r.row.hasAttribute('data-selected'))).toBe(false)
  })
})

describe('the panel and the legend', () => {
  const layer = findLayer(data, DEFAULT_LAYER)
  const place = { facts: placeFacts(data, layer, 'CPT')!, name: 'City of Cape Town', province: 'Western Cape' }
  const html = renderToStaticMarkup(createElement(MapPanel, { layer, place, empty: 'Tap a place.', onClear: () => {} }))
  const panel = new DOMParser().parseFromString(html, 'text/html')
  const text = panel.body.textContent!.replace(/\s+/g, ' ')

  it('shows the source with its publication, page, release date and checked date', () => {
    const source = panel.querySelector('[data-fact="source"]')!
    expect(source.textContent).toContain(`Source: ${CENSUS_SOURCE.publisher}, ${CENSUS_SOURCE.title}`)
    expect(source.textContent).toContain(`Western Cape, page ${place.facts.page}`)
    expect(source.textContent).toContain(`people counted from table “Person indicators per municipality”, page ${place.facts.populationPage}`)
    expect([...source.querySelectorAll('time')].map((t) => t.getAttribute('dateTime') ?? t.getAttribute('datetime'))).toEqual([
      CENSUS_SOURCE.releasedOn,
      CENSUS_SOURCE.checkedOn,
    ])
    expect(source.textContent).toContain('Originally released 10 October 2023')
    expect(source.textContent).toContain('Checked on SA Data Hub 28 October 2026')
  })

  it('gives the value, the rank and which way it runs, the population, and both links', () => {
    expect(panel.querySelector('[data-fact="value"]')!.textContent).toMatch(/^\d+\.\d%$/)
    expect(panel.querySelector('[data-fact="rank"]')!.textContent).toMatch(/^\d+ of 213(, joint)?Rank 1 is the highest share\.$/)
    expect(panel.querySelector('[data-fact="population"]')!.textContent!.replace(/\s/g, '')).toBe(
      String(municipalities.find((m) => m.id === 'CPT')!.population2022),
    )
    expect(panel.querySelector('a[href="/municipalities/CPT"]')).not.toBeNull()
    expect(panel.querySelector('a[href="/methodology"]')).not.toBeNull()
    expect(text).toContain('City of Cape Town')
  })

  it('shows a short instruction when nothing is selected', () => {
    const empty = renderToStaticMarkup(createElement(MapPanel, { layer, place: null, empty: 'Tap a place.', onClear: () => {} }))
    expect(empty).toContain('Tap a place.')
    expect(empty).not.toContain('Source:')
  })

  it('has a legend with a word label and a count for every bin', () => {
    for (const l of data.layers) {
      const legend = new DOMParser().parseFromString(renderToStaticMarkup(createElement(MapLegend, { layer: l })), 'text/html')
      const counts = [...legend.querySelectorAll('[data-count]')].map((td) => Number(td.textContent))
      expect(counts.reduce((a, b) => a + b, 0), l.id).toBe(213)
      expect([...legend.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent), l.id).toEqual(l.binLabels)
    }
  })
})

describe('the explorer in a browser', () => {
  let root: Root | null = null
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  beforeAll(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(SVG, { status: 200 })),
    )
  })

  afterEach(() => {
    act(() => root?.unmount())
    root = null
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/map')
  })

  /** The server page, then the explorer mounted over its slot, as hydration would leave it. */
  async function mount(search = '') {
    window.history.replaceState(null, '', `/map${search}`)
    document.body.innerHTML = renderToStaticMarkup(createElement(MapPage))
    const slot = document.createElement('div')
    document.body.prepend(slot)
    // The explorer's own server copy is replaced by the live one, so the page keeps one table.
    const serverExplorer = document.getElementById('map-layer')!.closest('.mb-10')!
    serverExplorer.remove()
    root = createRoot(slot)
    await act(async () => {
      root!.render(createElement(MapExplorer, { data: packed, shapesUrl: '/shapes.svg', electionsUrl: '/elections.json', viewBox: VIEW_BOX, provinces, compass, tableId: 'map-table', preview: null }))
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    return slot
  }

  const frames = () => act(async () => new Promise((r) => setTimeout(r, 60)))

  function pointer(target: Element, type: string, x: number, y: number, button = 0) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    Object.defineProperty(event, 'isPrimary', { value: true })
    target.dispatchEvent(event)
  }

  it('draws 213 coloured shapes for the default layer', async () => {
    const slot = await mount()
    await frames()
    const mapRoot = slot.querySelector('[data-map-root]')!
    expect(slot.querySelector('[data-status]')!.getAttribute('data-status')).toBe('ready')
    expect(mapRoot.getAttribute('data-layer')).toBe(DEFAULT_LAYER)
    expect(mapRoot.querySelectorAll('g[data-b] > path[id^="m-"]')).toHaveLength(213)
  })

  it('selects a place on a tap that moves less than 8 px, and not on a drag', async () => {
    const slot = await mount()
    await frames()
    const shape = slot.querySelector('#m-JHB')!
    await act(async () => {
      pointer(shape, 'pointerdown', 50, 50)
      pointer(shape, 'pointerup', 120, 50)
    })
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('empty')
    await act(async () => {
      pointer(shape, 'pointerdown', 50, 50)
      pointer(shape, 'pointercancel', 50, 90)
      pointer(shape, 'pointerup', 50, 52)
    })
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('empty')
    await act(async () => {
      pointer(shape, 'pointerdown', 50, 50)
      pointer(shape, 'pointerup', 55, 53)
    })
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('JHB')
    expect(slot.querySelector('[data-panel] h2')!.textContent).toBe('City of Johannesburg')
    expect(slot.querySelector('[aria-live="polite"]:not([data-edge-note])')!.textContent).toMatch(/^City of Johannesburg, Gauteng\. Households in a formal dwelling: /)
    await frames()
    expect(window.location.search).toBe('?place=JHB')
    expect(document.querySelector('#map-table tr[data-id="JHB"]')!.hasAttribute('data-selected')).toBe(true)
  })

  it('switches every layer: 213 bins, the legend and then the table', async () => {
    const slot = await mount()
    await frames()
    const select = slot.querySelector('select')!
    for (const layer of data.layers) {
      await act(async () => {
        select.value = layer.id
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await frames()
      const mapRoot = slot.querySelector('[data-map-root]')!
      expect(mapRoot.getAttribute('data-layer')).toBe(layer.id)
      expect([...mapRoot.querySelectorAll('g[data-b]')].map((g) => g.getAttribute('data-b')).join('')).toBe(layer.bins)
      expect(slot.querySelector('[data-legend]')!.getAttribute('data-legend')).toBe(layer.id)
      // The table follows once the legend has been painted.
      await frames()
      expect(document.querySelector('[data-map-text="column"]')!.textContent).toBe(layer.column)
      expect(document.querySelector('[data-map-text="location"]')!.textContent, layer.id).toBe(sourceLocation(layer.id))
    }
  })

  it('opens the layer and place of a shared link', async () => {
    const slot = await mount('?layer=pop-change&place=cpt')
    await frames()
    expect(slot.querySelector('select')!.value).toBe('pop-change')
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('pop-change')
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('CPT')
    expect(slot.querySelector('[data-fact="value"]')!.textContent).toMatch(/^(Rose|Fell) by \d/)
    expect(document.querySelector('[data-map-text="column"]')!.textContent).toBe('Change')
    await frames()
    const location = document.querySelector('[data-map-text="location"]')!.textContent
    expect(location).toContain('table "Person indicators per municipality"')
    expect(location).toBe(sourceLocation('pop-change'))
  })

  it('moves focus to the layer menu when Clear removes the panel', async () => {
    const slot = await mount('?place=CPT')
    await frames()
    const clear = [...slot.querySelectorAll('button')].find((b) => b.textContent === 'Clear')!
    clear.focus()
    await act(async () => clear.click())
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('empty')
    expect(document.activeElement).toBe(slot.querySelector('select'))
    expect(slot.querySelector('[data-panel]')!.textContent).toContain("The table below has each municipality's figure for the chosen layer.")
  })

  it('selects nothing with a button other than the primary one', async () => {
    const slot = await mount()
    await frames()
    const shape = slot.querySelector('#m-JHB')!
    for (const button of [1, 2]) {
      await act(async () => {
        pointer(shape, 'pointerdown', 50, 50, button)
        pointer(shape, 'pointerup', 50, 50, button)
      })
      expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel'), `button ${button}`).toBe('empty')
    }
  })

  it('colours and outlines the shapes again when new data brings a new copy of them', async () => {
    const slot = await mount('?place=CPT')
    await frames()
    const first = slot.querySelector('[data-map-root] svg')!
    // Slower than a frame, as a network is, so nothing coloured on the data change can reach the new shapes.
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(new Response(SVG, { status: 200 })), 80)))
    await act(async () => {
      root!.render(createElement(MapExplorer, { data: { ...packed }, shapesUrl: '/shapes.svg', electionsUrl: '/elections.json', viewBox: VIEW_BOX, provinces, compass, tableId: 'map-table', preview: null }))
    })
    await act(async () => new Promise((r) => setTimeout(r, 200)))
    await frames()
    const svg = slot.querySelector('[data-map-root] svg')!
    expect(svg).not.toBe(first)
    expect([...svg.querySelectorAll('g[data-b]')].map((g) => g.getAttribute('data-b')).join('')).toBe(findLayer(data, DEFAULT_LAYER).bins)
    expect(svg.querySelector('#map-selection path[data-code="CPT"]')).not.toBeNull()
  })

  it('ignores junk in a link and leaves the address alone until the reader chooses', async () => {
    const slot = await mount('?layer=nonsense&place=%3Cb%3E')
    await frames()
    expect(slot.querySelector('select')!.value).toBe(DEFAULT_LAYER)
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('empty')
    expect(window.location.search).toBe('?layer=nonsense&place=%3Cb%3E')
  })

  it('shows an error and a retry when the shapes fail, and keeps the table', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 500 }))
    const slot = await mount()
    expect(slot.querySelector('[data-status]')!.getAttribute('data-status')).toBe('error')
    expect(slot.querySelector('[role="alert"]')!.textContent).toBe('The map could not load.')
    expect(document.querySelectorAll('#map-table tbody tr')).toHaveLength(213)
    const retry = [...slot.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!
    await act(async () => retry.click())
    await frames()
    expect(slot.querySelector('[data-status]')!.getAttribute('data-status')).toBe('ready')
  })

  describe('zoom (M6)', () => {
    /** The map's frame on a 375 px phone. jsdom lays nothing out, so the frame is given its width. */
    const FRAME_PX = 343
    const home = parseBox(VIEW_BOX)
    const viewOf = (code: string) => boxText(provinceView(provinces.find((p) => p.code === code)!.bounds, home))

    beforeAll(() => {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get(this: HTMLElement) {
          return this.hasAttribute('data-map-root') ? FRAME_PX : 0
        },
      })
    })
    afterAll(() => {
      // Back to the one jsdom defines on Element.
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.stubGlobal('fetch', vi.fn(async () => new Response(SVG, { status: 200 })))
    })

    function finger(target: Element, type: string, x: number, y: number, id = 1) {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0 })
      Object.defineProperty(event, 'pointerId', { value: id })
      Object.defineProperty(event, 'isPrimary', { value: id === 1 })
      target.dispatchEvent(event)
    }
    const tap = (target: Element) =>
      act(async () => {
        finger(target, 'pointerdown', 50, 50)
        finger(target, 'pointerup', 51, 50)
      })
    const svgOf = (slot: Element) => slot.querySelector('[data-map-root] svg')!
    const panelOf = (slot: Element) => slot.querySelector('[data-panel]')!.getAttribute('data-panel')
    const button = (slot: Element, name: string) =>
      [...slot.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(name))

    it('zooms to the province, and selects nothing, when a tapped place is under 24 px; then a tap selects it', async () => {
      const slot = await mount()
      await frames()
      await tap(slot.querySelector('#m-JHB')!)
      expect(panelOf(slot)).toBe('empty')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      expect(slot.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('GP')
      expect(button(slot, 'Back to South Africa')).toBeDefined()
      expect(slot.querySelector('[data-zoom-note]')!.textContent).toMatch(/^Showing Gauteng\./)
      expect((slot.querySelector('#map-zoom') as HTMLSelectElement).value).toBe('GP')
      await frames()
      expect(window.location.search).toBe('?zoom=GP')

      await tap(slot.querySelector('#m-JHB')!)
      expect(panelOf(slot)).toBe('JHB')
      await frames()
      expect(window.location.search).toBe('?zoom=GP&place=JHB')
    })

    it('selects a large place at national view without zooming', async () => {
      const slot = await mount()
      await frames()
      await tap(slot.querySelector('#m-NC065')!)
      expect(panelOf(slot)).toBe('NC065')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(slot.querySelector('[data-zoomed]')).toBeNull()
    })

    it('zooms with the Gauteng button and the province menu, and goes home with Escape and Back', async () => {
      const slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      // The hatch shrinks in map units by as much as the map grew, so it keeps its size on screen.
      const scale = parseBox(viewOf('GP')).w / home.w
      expect(svgOf(slot).querySelector('#map-tied-hatch')!.getAttribute('patternTransform')).toBe(`rotate(45) scale(${scale.toFixed(4)})`)

      const back = button(slot, 'Back to South Africa')!
      await act(async () => back.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(button(slot, 'Back to South Africa')).toBeUndefined()
      expect(slot.querySelector('[data-zoom-note]')!.textContent).toBe('Showing all of South Africa.')

      const menu = slot.querySelector('#map-zoom') as HTMLSelectElement
      await act(async () => {
        menu.value = 'WC'
        menu.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('WC'))
      const backAgain = button(slot, 'Back to South Africa')!
      backAgain.focus()
      await act(async () => backAgain.click())
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      // The Back button is gone, so focus moved to Zoom in.
      expect(document.activeElement).toBe(button(slot, 'Zoom in'))
      expect(button(slot, 'Zoom out')!.getAttribute('aria-disabled')).toBe('true')
      await frames()
      expect(window.location.search).toBe('')
    })

    it('zooms in and out with the buttons, and Zoom out at the end goes home', async () => {
      const slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom in')!.click())
      const v = parseBox(svgOf(slot).getAttribute('viewBox')!)
      expect(v.w).toBeCloseTo(home.w / 2, 1)
      expect(slot.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('')
      await act(async () => button(slot, 'Zoom out')!.click())
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
    })

    it('shows the province of a small place from a shared link, takes ?zoom=, and ignores a junk ?zoom=', async () => {
      let slot = await mount('?place=jhb')
      await frames()
      expect(panelOf(slot)).toBe('JHB')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      act(() => root?.unmount())

      slot = await mount('?zoom=wc')
      await frames()
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('WC'))
      expect(panelOf(slot)).toBe('empty')
      act(() => root?.unmount())

      slot = await mount('?zoom=%3Cb%3E&place=NC065')
      await frames()
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(panelOf(slot)).toBe('NC065')
    })

    it('pans with one finger and pinches with two when zoomed, and neither selects', async () => {
      const slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      const start = parseBox(svgOf(slot).getAttribute('viewBox')!)
      const shape = slot.querySelector('#m-JHB')!

      await act(async () => {
        finger(shape, 'pointerdown', 100, 100)
        finger(shape, 'pointermove', 120, 100)
        finger(shape, 'pointermove', 140, 110)
        finger(shape, 'pointerup', 140, 110)
      })
      expect(panelOf(slot)).toBe('empty')
      const panned = parseBox(svgOf(slot).getAttribute('viewBox')!)
      const k = FRAME_PX / start.w
      expect(panned.w).toBeCloseTo(start.w, 2)
      expect(panned.x).toBeCloseTo(start.x - 40 / k, 1)
      expect(panned.y).toBeCloseTo(start.y - 10 / k, 1)

      await act(async () => {
        finger(shape, 'pointerdown', 120, 100, 1)
        finger(shape, 'pointerdown', 220, 100, 2)
        finger(shape, 'pointermove', 95, 100, 1)
        finger(shape, 'pointermove', 245, 100, 2)
        finger(shape, 'pointermove', 70, 100, 1)
        finger(shape, 'pointermove', 270, 100, 2)
        finger(shape, 'pointerup', 70, 100, 1)
        finger(shape, 'pointerup', 270, 100, 2)
      })
      expect(panelOf(slot)).toBe('empty')
      const pinched = parseBox(svgOf(slot).getAttribute('viewBox')!)
      expect(pinched.w).toBeCloseTo(panned.w / 2, 1)

      // A drag that comes back to where it started is still a drag.
      await act(async () => {
        finger(shape, 'pointerdown', 100, 100)
        finger(shape, 'pointermove', 160, 100)
        finger(shape, 'pointermove', 101, 100)
        finger(shape, 'pointerup', 101, 100)
      })
      expect(panelOf(slot)).toBe('empty')
    })

    it('forgets the province after a pan or a button zoom, in the frame, the address and the menu', async () => {
      const slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      await frames()
      expect(window.location.search).toBe('?zoom=GP')
      const shape = slot.querySelector('#m-JHB')!
      await act(async () => {
        finger(shape, 'pointerdown', 100, 100)
        finger(shape, 'pointermove', 140, 110)
        finger(shape, 'pointerup', 140, 110)
      })
      await frames()
      expect(slot.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('')
      expect(window.location.search).toBe('')
      expect((slot.querySelector('#map-zoom') as HTMLSelectElement).value).toBe('')
      // Choosing Gauteng again goes back to it.
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      expect(slot.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('GP')
      await act(async () => button(slot, 'Zoom in')!.click())
      await frames()
      expect(slot.querySelector('[data-zoomed]')!.getAttribute('data-zoomed')).toBe('')
      expect(window.location.search).toBe('')
    })

    it('reads a second quick tap on Johannesburg, during the zoom, against the zoomed map', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }))
      const slot = await mount()
      await frames()
      await tap(slot.querySelector('#m-JHB')!)
      // The zoom is still animating.
      expect((svgOf(slot) as SVGSVGElement).style.transform).not.toBe('')
      await tap(slot.querySelector('#m-JHB')!)
      expect(panelOf(slot)).toBe('JHB')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      expect((svgOf(slot) as SVGSVGElement).style.transform).toBe('')
    })

    it('leaves the map at national view when a finger lands during the zoom out', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }))
      // jsdom has no pointer capture. The map takes it only for a pan or pinch, so this shows whether one began.
      const capture = vi.fn()
      Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: capture })
      try {
        const slot = await mount('?zoom=GP')
        await frames()
        expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
        const shape = slot.querySelector('#m-JHB')!
        // Zoomed, a finger is taken for a pan: the spy can see it.
        await act(async () => {
          finger(shape, 'pointerdown', 100, 100)
          finger(shape, 'pointercancel', 100, 100)
        })
        expect(capture).toHaveBeenCalledTimes(1)
        capture.mockClear()

        await act(async () => button(slot, 'Back to South Africa')!.click())
        // The zoom out is still animating when the finger lands.
        expect((svgOf(slot) as SVGSVGElement).style.transform).not.toBe('')
        await act(async () => {
          finger(shape, 'pointerdown', 100, 100)
          finger(shape, 'pointermove', 160, 120)
          finger(shape, 'pointerup', 160, 120)
        })
        // The zoom out was settled first, so the finger met the national map and no pan began.
        expect(capture).not.toHaveBeenCalled()
        await act(async () => new Promise((r) => setTimeout(r, 400)))
        expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
        expect((svgOf(slot) as SVGSVGElement).style.transform).toBe('')
        expect(slot.querySelector('[data-zoomed]')).toBeNull()
        expect(panelOf(slot)).toBe('empty')
      } finally {
        delete (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture
      }
    })

    it('stays at national view when Escape is pressed during a drag', async () => {
      const slot = await mount('?zoom=GP')
      await frames()
      const shape = slot.querySelector('#m-JHB')!
      await act(async () => {
        finger(shape, 'pointerdown', 100, 100)
        finger(shape, 'pointermove', 140, 110)
      })
      await act(async () => shape.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
      await act(async () => finger(shape, 'pointerup', 140, 110))
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(slot.querySelector('[data-zoomed]')).toBeNull()
    })

    it('moves focus to Zoom in when a pinch back to national removes the focused Back button', async () => {
      const slot = await mount('?zoom=GP')
      await frames()
      button(slot, 'Back to South Africa')!.focus()
      const shape = slot.querySelector('#m-JHB')!
      await act(async () => {
        finger(shape, 'pointerdown', 20, 100, 1)
        finger(shape, 'pointerdown', 320, 100, 2)
        finger(shape, 'pointermove', 150, 100, 1)
        finger(shape, 'pointermove', 170, 100, 2)
        finger(shape, 'pointerup', 150, 100, 1)
        finger(shape, 'pointerup', 170, 100, 2)
      })
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(document.activeElement).toBe(button(slot, 'Zoom in'))
    })

    it('leaves focus where the reader put it when a later pinch home removes a Back button they left', async () => {
      const slot = await mount('?zoom=GP')
      await frames()
      button(slot, 'Back to South Africa')!.focus()
      // The reader moves on to a link in the table, outside the explorer.
      const link = document.querySelector<HTMLAnchorElement>('#map-table a')!
      link.focus()
      const shape = slot.querySelector('#m-JHB')!
      await act(async () => {
        finger(shape, 'pointerdown', 20, 100, 1)
        finger(shape, 'pointerdown', 320, 100, 2)
        finger(shape, 'pointermove', 150, 100, 1)
        finger(shape, 'pointermove', 170, 100, 2)
        finger(shape, 'pointerup', 150, 100, 1)
        finger(shape, 'pointerup', 170, 100, 2)
      })
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(document.activeElement).toBe(link)
    })

    it('leaves a one-finger drag at national view to the page: no pan and no selection', async () => {
      const slot = await mount()
      await frames()
      const shape = slot.querySelector('#m-NC065')!
      await act(async () => {
        finger(shape, 'pointerdown', 100, 100)
        finger(shape, 'pointermove', 100, 160)
        finger(shape, 'pointerup', 100, 160)
      })
      expect(panelOf(slot)).toBe('empty')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(svgOf(slot).getAttribute('style') ?? '').not.toMatch(/scale/)
    })

    it('animates a zoom with a transform and then commits the viewBox, unless motion is reduced', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }))
      let slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      const svg = svgOf(slot) as SVGSVGElement
      expect(svg.style.transform).toMatch(/^translate\(.+\) scale\(.+\)$/)
      expect(svg.style.transition).toMatch(/transform 250ms/)
      expect(svg.getAttribute('viewBox')).toBe(VIEW_BOX)
      await act(async () => new Promise((r) => setTimeout(r, 400)))
      expect(svg.getAttribute('viewBox')).toBe(viewOf('GP'))
      expect(svg.style.transform).toBe('')
      act(() => root?.unmount())

      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
      slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      expect((svgOf(slot) as SVGSVGElement).style.transform).toBe('')
    })
  })

  describe('search and keyboard (M7)', () => {
    const FRAME_PX = 343
    const home = parseBox(VIEW_BOX)
    const viewOf = (code: string) => boxText(provinceView(provinces.find((p) => p.code === code)!.bounds, home))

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
      vi.unstubAllGlobals()
      vi.stubGlobal('fetch', vi.fn(async () => new Response(SVG, { status: 200 })))
    })

    const field = () => document.getElementById('map-search') as HTMLInputElement
    const list = () => document.getElementById('map-search-list')!
    const options = () => [...list().querySelectorAll('[role="option"]')]
    const mapOf = (slot: Element) => slot.querySelector('[data-map-root]') as HTMLElement
    const svgOf = (slot: Element) => slot.querySelector('[data-map-root] svg')!
    const panelOf = (slot: Element) => slot.querySelector('[data-panel]')!.getAttribute('data-panel')
    const zoomedTo = (slot: Element) => slot.querySelector('[data-zoomed]')?.getAttribute('data-zoomed') ?? null
    const button = (slot: Element, name: string) =>
      [...slot.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(name))

    async function type(text: string) {
      const input = field()
      input.focus()
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    /** Presses a key on `target` and says whether the page's default action was stopped. */
    async function press(target: Element, key: string, init: KeyboardEventInit = {}): Promise<boolean> {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
      await act(async () => {
        target.dispatchEvent(event)
      })
      return event.defaultPrevented
    }

    it('is a combobox that controls a listbox, named apart from the site search', async () => {
      await mount()
      await frames()
      const input = field()
      expect(input.getAttribute('role')).toBe('combobox')
      expect(input.getAttribute('aria-autocomplete')).toBe('list')
      expect(input.getAttribute('aria-expanded')).toBe('false')
      expect(input.getAttribute('aria-controls')).toBe('map-search-list')
      expect(list().getAttribute('role')).toBe('listbox')
      expect(list().hidden).toBe(true)
      expect(document.querySelector('label[for="map-search"]')!.textContent).toBe('Find a municipality')
      expect(input.disabled).toBe(false)
    })

    it('highlights the best match as you type, moves with the arrows, and chooses with Enter', async () => {
      const slot = await mount()
      await frames()
      await type('cape')
      const input = field()
      expect(input.getAttribute('aria-expanded')).toBe('true')
      expect(list().hidden).toBe(false)
      const found = options()
      expect(found.length).toBeGreaterThan(1)
      expect(found.length).toBeLessThanOrEqual(8)
      expect(input.getAttribute('aria-activedescendant')).toBe(found[0].id)
      expect(found[0].getAttribute('aria-selected')).toBe('true')

      expect(await press(input, 'ArrowDown')).toBe(true)
      expect(input.getAttribute('aria-activedescendant')).toBe(options()[1].id)
      expect(options()[1].getAttribute('aria-selected')).toBe('true')
      expect(options()[0].getAttribute('aria-selected')).toBe('false')
      await press(input, 'ArrowUp')
      await press(input, 'ArrowUp')
      // Up from the first wraps to the last.
      expect(input.getAttribute('aria-activedescendant')).toBe(options()[options().length - 1].id)
      // Home and End belong to the text: the highlight goes back to the field.
      expect(await press(input, 'Home')).toBe(false)
      expect(input.hasAttribute('aria-activedescendant')).toBe(false)
      await press(input, 'ArrowDown')
      expect(input.getAttribute('aria-activedescendant')).toBe(options()[0].id)
      await press(input, 'ArrowDown')
      const chosen = options()[1].getAttribute('data-code')!

      expect(await press(input, 'Enter')).toBe(true)
      expect(panelOf(slot)).toBe(chosen)
      expect(input.getAttribute('aria-expanded')).toBe('false')
      expect(input.value).toBe(slot.querySelector('[data-panel] h2')!.textContent)
      expect(document.activeElement).toBe(input)
      await frames()
      expect(window.location.search).toContain(`place=${chosen}`)
      // Once, in the panel's polite region.
      expect(slot.querySelector('[aria-live="polite"]:not([data-edge-note])')!.textContent).toMatch(new RegExp(`^${input.value}, `))
    })

    it('lets Enter finish an input method’s word without choosing, and empties the box when Clear removes the place', async () => {
      const slot = await mount()
      await frames()
      await type('polok')
      expect(field().getAttribute('aria-expanded')).toBe('true')
      // Enter while composing (Japanese, Chinese or Korean input, for one) belongs to the input method.
      expect(await press(field(), 'Enter', { isComposing: true })).toBe(false)
      expect(panelOf(slot)).toBe('empty')
      expect(field().getAttribute('aria-expanded')).toBe('true')
      expect(await press(field(), 'Enter')).toBe(true)
      expect(panelOf(slot)).toBe('LIM354')
      expect(field().value).toBe('Polokwane')
      await act(async () => button(slot, 'Clear')!.click())
      expect(panelOf(slot)).toBe('empty')
      expect(field().value).toBe('')
    })

    it('matches without accents, finds a code, and gives each Emalahleni its province', async () => {
      await mount()
      await frames()
      await type('khai ma')
      expect(options()[0].getAttribute('data-code')).toBe('NC067')
      expect(options()[0].textContent).toBe('Khâi-MaNorthern Cape')
      await type('cpt')
      expect(options()[0].getAttribute('data-code')).toBe('CPT')
      await type('emalahleni')
      expect(options().map((o) => o.textContent).sort()).toEqual(['EmalahleniEastern Cape', 'EmalahleniMpumalanga'])
    })

    it('says so when nothing matches, with the list closed', async () => {
      await mount()
      await frames()
      await type('zzzz')
      expect(field().getAttribute('aria-expanded')).toBe('false')
      expect(options()).toHaveLength(0)
      const status = document.getElementById('map-search-status')!
      expect(status.getAttribute('role')).toBe('status')
      expect(status.textContent).toBe('No municipality matches “zzzz”. Try part of a name, or a code such as CPT.')
      expect(field().getAttribute('aria-describedby')).toBe('map-search-status')
    })

    it('chooses with a tap, keeps focus in the field, and zooms to the province of a small place', async () => {
      const slot = await mount()
      await frames()
      await type('johannesburg')
      const option = options().find((o) => o.getAttribute('data-code') === 'JHB')!
      await act(async () => {
        option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        option.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(panelOf(slot)).toBe('JHB')
      expect(document.activeElement).toBe(field())
      expect(zoomedTo(slot)).toBe('GP')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(viewOf('GP'))
      // A large place needs no zoom: back to national view.
      await type('NC065')
      await press(field(), 'Enter')
      expect(panelOf(slot)).toBe('NC065')
      expect(svgOf(slot).getAttribute('viewBox')).not.toBe(viewOf('GP'))
    })

    it('closes the list with Escape first, and only the next Escape zooms the map out', async () => {
      const slot = await mount('?zoom=GP')
      await frames()
      expect(zoomedTo(slot)).toBe('GP')
      await type('cape')
      expect(field().getAttribute('aria-expanded')).toBe('true')
      expect(await press(field(), 'Escape')).toBe(true)
      expect(field().getAttribute('aria-expanded')).toBe('false')
      expect(zoomedTo(slot)).toBe('GP')
      expect(field().value).toBe('cape')
      await press(field(), 'Escape')
      expect(zoomedTo(slot)).toBeNull()
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
    })

    it('makes the map one tab stop, named and described, with its shapes hidden from assistive technology', async () => {
      const slot = await mount()
      await frames()
      const map = mapOf(slot)
      expect(map.tabIndex).toBe(0)
      expect(map.getAttribute('role')).toBe('group')
      expect(map.getAttribute('aria-label')).toBe('Map of the 213 municipalities')
      const keys = document.getElementById(map.getAttribute('aria-describedby')!)!
      expect(keys.textContent).toMatch(/^Arrow keys move to the next municipality/)
      expect(keys.textContent).toMatch(/Enter opens the selected municipality's profile/)
      // Honest in a screen reader's browse mode, where the arrows read the page instead (M10).
      expect(keys.textContent).toMatch(/A screen reader may need focus mode for these keys\./)
      expect(keys.textContent).toMatch(/The search box and the table below reach every municipality\./)
      expect(svgOf(slot).getAttribute('aria-hidden')).toBe('true')
      expect(slot.querySelectorAll('[data-map-root] [tabindex]')).toHaveLength(0)
      // The instructions are read out always, and shown while the map has focus.
      expect(keys.className).toBe('sr-only')
      await act(async () => map.focus())
      expect(keys.className).not.toContain('sr-only')
      await act(async () => field().focus())
      expect(keys.className).toBe('sr-only')
    })

    it('starts at the middle of the map on the first arrow, then follows the compass, and says when there is nothing that way', async () => {
      const slot = await mount()
      await frames()
      const map = mapOf(slot)
      map.focus()
      expect(await press(map, 'ArrowRight')).toBe(true)
      // The first press only picks the start: the place nearest the middle of the national view.
      const start = panelOf(slot)!
      expect(data.index.has(start)).toBe(true)
      const bounds = new Map(data.ids.map((id, i) => [id, pathBounds(slot.querySelectorAll('[data-map-root] path[id^="m-"]')[i].getAttribute('d')!)]))
      expect(start).toBe(startPlace(bounds, home))

      await press(map, 'ArrowRight')
      const east = data.ids[nextPlace(compass, data.index.get(start)!, 1)!]
      expect(panelOf(slot)).toBe(east)

      act(() => root?.unmount())
      const again = await mount('?place=CPT')
      await frames()
      const note = again.querySelector('[data-edge-note]')!
      expect(note.getAttribute('aria-live')).toBe('polite')
      await act(async () => mapOf(again).focus())
      await press(mapOf(again), 'ArrowLeft')
      expect(panelOf(again)).toBe('CPT')
      const said = note.textContent
      expect(said!.trim()).toBe('No municipality further west of City of Cape Town.')
      // Shown, not only read out, while the map has focus.
      expect(note.className).not.toContain('sr-only')
      // Pressed again, the live region's text changes, so it is read out again; it still says the same.
      await press(mapOf(again), 'ArrowLeft')
      expect(note.textContent).not.toBe(said)
      expect(note.textContent!.trim()).toBe(said!.trim())
      await press(mapOf(again), 'ArrowLeft')
      expect(note.textContent).toBe(said)
      await press(mapOf(again), 'ArrowUp')
      expect(panelOf(again)).toBe(data.ids[nextPlace(compass, data.index.get('CPT')!, 0)!])
      expect(note.textContent).toBe('')
      expect(note.className).toBe('sr-only')
    })

    it('drops the nothing-that-way note once the selection changes, and does not bring it back', async () => {
      const slot = await mount('?place=CPT')
      await frames()
      const note = slot.querySelector('[data-edge-note]')!
      await act(async () => mapOf(slot).focus())
      await press(mapOf(slot), 'ArrowLeft')
      expect(note.textContent!.trim()).toBe('No municipality further west of City of Cape Town.')
      // Clear removes the selection, so the note about it must go too.
      const clear = [...slot.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Clear')!
      await act(async () => clear.click())
      await frames()
      expect(panelOf(slot)).toBe('empty')
      expect(note.textContent).toBe('')
      // Selecting the same place again must not bring the old note back.
      await act(async () => field().focus())
      await type('City of Cape Town')
      await press(field(), 'ArrowDown')
      await press(field(), 'Enter')
      await frames()
      expect(panelOf(slot)).toBe('CPT')
      expect(note.textContent).toBe('')
    })

    it('reaches all 213 places with the arrow keys alone, and keeps each one in view', async () => {
      const slot = await mount()
      await frames()
      const map = mapOf(slot)
      map.focus()
      await press(map, 'ArrowUp')
      let at = panelOf(slot)!
      const visited = new Set([at])
      // A walk: the fewest presses to the nearest place not yet visited, again and again.
      while (visited.size < 213) {
        const from = new Map<number, number[]>([[data.index.get(at)!, []]])
        const queue = [data.index.get(at)!]
        let path: number[] | null = null
        while (queue.length && !path) {
          const i = queue.shift()!
          for (let d = 0; d < 4; d++) {
            const j = nextPlace(compass, i, d)
            if (j === null || from.has(j)) continue
            from.set(j, [...from.get(i)!, d])
            if (!visited.has(data.ids[j])) {
              path = from.get(j)!
              break
            }
            queue.push(j)
          }
        }
        expect(path, `nothing new can be reached from ${at}`).not.toBeNull()
        for (const d of path!) {
          await press(map, ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][d])
          at = panelOf(slot)!
          visited.add(at)
          const box = pathBounds(slot.querySelector(`#m-${at}`)!.getAttribute('d')!)
          // The viewBox attribute is rounded to 0.01 of a map unit, so allow a thousandth for a place right at 24 px.
          expect(showsPlace(box, parseBox(svgOf(slot).getAttribute('viewBox')!), FRAME_PX * 1.001), `${at} in ${svgOf(slot).getAttribute('viewBox')}`).toBe(true)
        }
      }
      expect(visited.size).toBe(213)
      expect(document.activeElement).toBe(map)
    }, 60000)

    it('leaves the arrow keys alone when the map does not have focus, and leaves Ctrl or Cmd with plus to the browser', async () => {
      const slot = await mount()
      await frames()
      const layerMenu = slot.querySelector('#map-layer')!
      expect(await press(layerMenu, 'ArrowDown')).toBe(false)
      expect(await press(document.body, 'ArrowDown')).toBe(false)
      expect(panelOf(slot)).toBe('empty')
      const map = mapOf(slot)
      expect(await press(map, '+', { ctrlKey: true })).toBe(false)
      expect(await press(map, '-', { metaKey: true })).toBe(false)
      expect(await press(map, 'ArrowUp', { altKey: true })).toBe(false)
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(panelOf(slot)).toBe('empty')
    })

    it('zooms with plus and minus, and Escape goes back to national view', async () => {
      const slot = await mount()
      await frames()
      const map = mapOf(slot)
      map.focus()
      expect(await press(map, '+')).toBe(true)
      expect(parseBox(svgOf(slot).getAttribute('viewBox')!).w).toBeCloseTo(home.w / 2, 1)
      await press(map, '=')
      expect(parseBox(svgOf(slot).getAttribute('viewBox')!).w).toBeCloseTo(home.w / 4, 1)
      await press(map, '-')
      expect(parseBox(svgOf(slot).getAttribute('viewBox')!).w).toBeCloseTo(home.w / 2, 1)
      expect(slot.querySelector('[data-zoom-note]')!.textContent).toBe('Zoomed out.')
      await press(map, 'Escape')
      expect(svgOf(slot).getAttribute('viewBox')).toBe(VIEW_BOX)
      expect(document.activeElement).toBe(map)
    })

    it('opens the selected place’s profile with Enter, through the link the panel shows', async () => {
      const slot = await mount('?place=EC101')
      await frames()
      const map = mapOf(slot)
      const followed: string[] = []
      const onClick = (e: MouseEvent) => {
        const link = (e.target as Element).closest('a')
        if (link) followed.push(link.getAttribute('href')!)
        e.preventDefault()
      }
      document.addEventListener('click', onClick)
      try {
        expect(await press(map, 'Enter')).toBe(true)
        expect(followed).toEqual(['/municipalities/EC101'])
        expect(slot.querySelector('[data-panel] a[data-profile]')!.getAttribute('href')).toBe('/municipalities/EC101')
        // Nothing selected: Enter does nothing.
        await act(async () => [...slot.querySelectorAll('button')].find((b) => b.textContent === 'Clear')!.click())
        expect(await press(map, 'Enter')).toBe(false)
        expect(followed).toHaveLength(1)
      } finally {
        document.removeEventListener('click', onClick)
      }
    })

    it('says nothing extra when the view follows a keyboard choice: the selection is announced once', async () => {
      const slot = await mount()
      await frames()
      await type('tshwane')
      await press(field(), 'Enter')
      expect(zoomedTo(slot)).toBe('GP')
      expect(slot.querySelector('[data-zoom-note]')!.textContent).toBe('')
      const live = [...slot.querySelectorAll('[aria-live]')].map((el) => el.textContent).filter(Boolean)
      expect(live).toHaveLength(1)
      expect(live[0]).toMatch(/^City of Tshwane, Gauteng\./)
    })

    it('passes axe with the list open, the map focused and a place selected', async () => {
      const slot = await mount()
      await frames()
      const check = async (when: string) => {
        // Contrast needs real styles. The title, lang and landmarks belong to the page around this test
        // mount, and tests/unit/accessibility.test.ts checks them on the real page.
        const off = ['color-contrast', 'document-title', 'html-has-lang', 'region'].map((id) => [id, { enabled: false }])
        const results = await axe.run(document, { rules: Object.fromEntries(off) })
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), when).toEqual([])
      }
      await type('emalahleni')
      expect(field().getAttribute('aria-expanded')).toBe('true')
      await check('list open')
      await type('zzzz')
      await check('no match')
      await act(async () => mapOf(slot).focus())
      await press(mapOf(slot), 'ArrowUp')
      expect(panelOf(slot)).not.toBe('empty')
      await check('map focused with a place selected')
    })

    it('does not say "tap" when a province is shown', async () => {
      const slot = await mount()
      await frames()
      await act(async () => button(slot, 'Zoom to Gauteng')!.click())
      expect(slot.querySelector('[data-zoom-note]')!.textContent).toBe('Showing Gauteng. Pick a municipality to see its figures.')
    })
  })
})
