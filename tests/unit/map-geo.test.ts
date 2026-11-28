/**
 * The map's boundary files, built by scripts/geo/build_map.mjs from the
 * Municipal Demarcation Board layer. These checks hold the size budgets and
 * the shape of the index that later map tasks rely on.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { execSync } from 'node:child_process'
import municipalities from '@/data/datasets/municipalities.json'
import mapIndex from '@/data/geo/map-index.json'

type Place = {
  province: string
  label: [number, number]
  bbox: [number, number, number, number]
  screenPx: { w: number; h: number; side: number }
  neighbours: string[]
  compass: Record<'n' | 'e' | 's' | 'w', string | null>
}

const svg = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
const places = mapIndex.places as unknown as Record<string, Place>
const siteIds = municipalities.municipalities.map((m) => m.id).sort()
const gzipBytes = (text: string) => gzipSync(Buffer.from(text, 'utf8')).length

/** Rings from a path written as `M x y l dx dy ... z`, repeated. */
function decodePath(d: string): [number, number][][] {
  return d
    .split('z')
    .filter(Boolean)
    .map((sub) => {
      const [head, tail = ''] = sub.slice(1).split('l')
      const nums = (s: string) => (s.match(/-?\d+/g) ?? []).map(Number)
      let [x, y] = nums(head)
      const ring: [number, number][] = [[x, y]]
      const steps = nums(tail)
      for (let i = 0; i < steps.length; i += 2) {
        x += steps[i]
        y += steps[i + 1]
        ring.push([x, y])
      }
      return ring
    })
}

/** Even-odd point-in-polygon test across all rings. */
function insideEvenOdd([px, py]: [number, number], rings: [number, number][][]): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

describe('municipal shapes', () => {
  it('has one path per municipality, with ids equal to the 213 dataset ids', () => {
    const pathIds = [...svg.matchAll(/<path id="m-([^"]+)"/g)].map((m) => m[1]).sort()
    expect(siteIds).toHaveLength(213)
    expect(pathIds).toEqual(siteIds)
    expect(Object.keys(places).sort()).toEqual(siteIds)
  })

  it('draws province outlines in their own group', () => {
    const group = svg.split('<g id="provinces"')[1] ?? ''
    const provinceIds = [...group.matchAll(/<path id="p-([^"]+)"/g)].map((m) => m[1]).sort()
    const expected = [...new Set(municipalities.municipalities.map((m) => m.province))].sort()
    expect(provinceIds).toEqual(expected)
    expect(Object.keys(mapIndex.provinces).sort()).toEqual(expected)
  })

  it('is at most 60 KB gzip', () => {
    expect(gzipBytes(svg)).toBeLessThanOrEqual(60 * 1024)
  })

  it('uses whole-number coordinates and relative path commands', () => {
    for (const [, d] of svg.matchAll(/ d="([^"]+)"/g)) {
      expect(d).toMatch(/^[Mlz0-9 -]+$/)
    }
  })
})

describe('province preview outlines', () => {
  it('are at most 6 KB gzip together', () => {
    const outlines = Object.values(mapIndex.provinces).map((p) => p.outline)
    expect(outlines.every((d) => d.length > 0)).toBe(true)
    expect(gzipBytes(outlines.join(''))).toBeLessThanOrEqual(6 * 1024)
  })
})

describe('map index', () => {
  it('documents the neighbour rule', () => {
    expect(mapIndex.neighbourRule).toMatch(/non-zero length/)
    expect(mapIndex.neighbourRule).toMatch(/corner/)
  })

  it('has symmetric neighbour lists', () => {
    for (const [id, place] of Object.entries(places)) {
      expect(place.neighbours.length, id).toBeGreaterThan(0)
      expect(place.neighbours, id).not.toContain(id)
      for (const other of place.neighbours) {
        expect(places[other]?.neighbours, `${id} -> ${other}`).toContain(id)
      }
    }
  })

  it('takes compass neighbours only from the neighbour list', () => {
    for (const [id, place] of Object.entries(places)) {
      for (const other of Object.values(place.compass)) {
        if (other !== null) expect(place.neighbours, id).toContain(other)
      }
    }
  })

  it('puts each label point inside its place box and inside the drawn shape', () => {
    const paths = new Map([...svg.matchAll(/<path id="m-([^"]+)" d="([^"]+)"/g)].map((m) => [m[1], m[2]]))
    for (const [id, { label, bbox }] of Object.entries(places)) {
      expect(label[0] >= bbox[0] && label[0] <= bbox[2] && label[1] >= bbox[1] && label[1] <= bbox[3], id).toBe(true)
      expect(insideEvenOdd(label, decodePath(paths.get(id) ?? '')), id).toBe(true)
    }
  })

  // Neighbours come from shared borders in the full-resolution MDB layer, not
  // from the simplified drawing (see neighbourRule in map-index.json). These
  // pairs were checked against that layer on 28 November 2026.
  it('counts short real borders and ignores corner-only contacts', () => {
    const isPair = (a: string, b: string) => places[a].neighbours.includes(b)
    // A 166 m shared border that simplification reduces to a single point.
    expect(isPair('EC141', 'EC157')).toBe(true)
    // These meet only at a corner in the full-resolution layer.
    for (const [a, b] of [
      ['EC131', 'NC073'],
      ['LIM331', 'LIM333'],
      ['LIM332', 'LIM334'],
      ['NC071', 'NC072'],
      ['EC101', 'WC045'],
      ['WC044', 'WC052'],
    ]) {
      expect(isPair(a, b), `${a}-${b}`).toBe(false)
    }
    // These touch or nearly touch only after simplification and rounding.
    expect(isPair('EC137', 'EC156')).toBe(false)
    expect(isPair('KZN291', 'KZN294')).toBe(false)
  })

  it('records a clean topology check', () => {
    const t = mapIndex.topologyCheck
    // No border segment may belong to three shapes: that would mean overlaps.
    expect(t.rawSegmentsInThreeOrMoreShapes).toBe(0)
    expect(t.drawnSegmentsInThreeOrMoreShapes).toBe(0)
    // Border used by one shape only: the national border, coast and Lesotho.
    // Broad bounds: far more would mean neighbours no longer share vertices
    // (gaps), far less would mean missing shapes. Measured 9330 km and 4941
    // units (about 8000 km) on 28 November 2026.
    expect(t.rawUnsharedKm).toBeGreaterThan(8000)
    expect(t.rawUnsharedKm).toBeLessThan(11000)
    expect(t.drawnUnsharedUnits).toBeGreaterThan(4000)
    expect(t.drawnUnsharedUnits).toBeLessThan(6000)
  })

  it('matches each place to its province in the dataset', () => {
    for (const m of municipalities.municipalities) expect(places[m.id].province, m.id).toBe(m.province)
  })

  it('lists the dropped geometry parts', () => {
    // On 28 November 2026 the MDB layer had no far offshore parts (it does not
    // include the Prince Edward Islands), so nothing was dropped.
    expect(mapIndex.dropped).toEqual([])
  })

  it('records where the shapes came from', () => {
    const s = mapIndex.source
    expect(s.publisher).toBe('Municipal Demarcation Board')
    expect(s.title).toBe('MDB Local Municipalities 2021')
    expect(s.layerName).toBe('LocalMunicipalities2018_Final')
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/)
    // The ArcGIS item's "created" field, read on 29 November 2026.
    expect(s.publishedOn).toBe('2019-10-02')
    expect(s.publishedOnNote).toContain('created')
    expect(s.fetched).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(s.lastChecked >= s.fetched).toBe(true)
    expect(s.acknowledgement).toContain('producer and custodian')
    expect(s.credit).toContain('Municipal Demarcation Board')
    expect(s.credit).toContain('not the MDB')
  })
})

describe('raw boundary files', () => {
  it('are not tracked by git', () => {
    const tracked = execSync('git ls-files', { encoding: 'utf8' }).split('\n')
    const raw = tracked.filter(
      (f) => f.startsWith('scripts/geo/.cache/') || /\.(geojson|topojson|shp|shx|dbf|prj|gpkg|kml|kmz)$/i.test(f),
    )
    expect(raw).toEqual([])
    expect(tracked.filter((f) => f.startsWith('src/data/geo/')).sort()).toEqual([
      'src/data/geo/map-index.json',
      'src/data/geo/municipalities.svg',
    ])
  })
})
