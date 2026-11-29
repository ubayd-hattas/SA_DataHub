/**
 * The census layers of the map (docs/plan-map.md, M2).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { getAllMunicipalities } from '@/data/mock'
import { formatDecimal } from '@/lib/format'
import { CENSUS_SOURCE, CENSUS_TABLE_NAMES, censusPage, percentChange } from '@/lib/municipality-profile'
import { BIN_COUNT, binBreaks, binIndex, buildBins, censusLayers, toClientData, type CensusLayer } from '@/lib/map-layers'
import { unpack } from '@/lib/map-explore'

const municipalities = getAllMunicipalities()
const layers = censusLayers()
const layer = (id: string) => layers.find((l) => l.id === id)!
const printedNumber = (text: string) => Number(text.replace(/\s/g, ''))

const EXPECTED: Record<string, (m: (typeof municipalities)[number]) => number> = {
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
 * Reads a legend label as a reader would, and says whether a value is in the
 * range its words describe. It uses only the words, not the bin's numbers.
 */
function fitsLabel(label: string, value: number): boolean {
  const text = label.replace(/\s+/g, ' ').replace(/%| people/g, '')
  const rules: [RegExp, (a: number, b: number) => boolean][] = [
    [/^Less than ([\d.]+)$/, (a) => value < a],
    [/^([\d.]+) to less than ([\d.]+)$/, (a, b) => value >= a && value < b],
    [/^([\d.]+) or more$/, (a) => value >= a],
    [/^Fell$/, () => value < 0],
    [/^Fell by more than ([\d.]+)$/, (a) => -value > a],
    [/^Fell by more than ([\d.]+), up to ([\d.]+)$/, (a, b) => -value > a && -value <= b],
    [/^Fell by ([\d.]+) or less$/, (a) => value < 0 && -value <= a],
    [/^Rose$/, () => value > 0],
    [/^Rose by less than ([\d.]+)$/, (a) => value > 0 && value < a],
    [/^Rose by ([\d.]+) to less than ([\d.]+)$/, (a, b) => value >= a && value < b],
    [/^Rose by ([\d.]+) or more$/, (a) => value >= a],
  ]
  for (const [pattern, test] of rules) {
    const found = pattern.exec(text)
    if (found) return test(Number(found[1]), Number(found[2]))
  }
  throw new Error(`Unreadable legend label: ${label}`)
}

describe('census map layers', () => {
  it('has the eight layers, with short URL-safe ids', () => {
    expect(layers.map((l) => l.id)).toEqual(Object.keys(EXPECTED))
    for (const l of layers) expect(l.id).toMatch(/^[a-z0-9-]{1,20}$/)
  })

  it('names and describes each layer in plain words', () => {
    for (const l of layers) {
      for (const text of [l.label, l.measures]) expect(text, l.id).not.toContain('—')
      expect(l.measures.endsWith('.'), l.id).toBe(true)
      expect(l.measures.match(/\.(\s|$)/g), l.id).toHaveLength(1)
    }
    expect(layer('electric-cooking').measures).toContain('households that named a cooking fuel')
    expect(layer('pop-change').measures).toContain('rose or fell')
  })

  it('diverges only for population change', () => {
    expect(layers.filter((l) => l.kind === 'div').map((l) => l.id)).toEqual(['pop-change'])
  })

  it('gives all 213 municipalities the value from the record, its table and its page', () => {
    for (const l of layers) {
      expect(Object.keys(l.places), l.id).toHaveLength(213)
      expect(l.tableName, l.id).toBe(CENSUS_TABLE_NAMES[l.table])
      for (const m of municipalities) {
        const place = l.places[m.id]
        expect(place.printed, `${l.id} ${m.id}`).toBe(formatDecimal(EXPECTED[l.id](m)))
        expect(place.page, `${l.id} ${m.id}`).toBe(censusPage(m.id, l.table))
        expect(place.page, `${l.id} ${m.id}`).toBeGreaterThan(0)
      }
    }
    expect(layers.map((l) => l.table)).toEqual(['person', 'housing1', 'age', 'age', 'housing1', 'housing2', 'housing2', 'housing2'])
  })

  it('carries the publisher, publication, release date and checked date on each layer', () => {
    for (const l of layers) {
      expect(l.source, l.id).toEqual(CENSUS_SOURCE)
      expect(l.source.publisher, l.id).toBeTruthy()
      expect(l.source.title, l.id).toBeTruthy()
      expect(l.source.releasedOn, l.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(l.source.checkedOn, l.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('never names the fields that cannot be traced to a held release', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/map-layers.ts'), 'utf8')
    for (const field of ['areaKm2', 'populationDensity2022', 'governmentTransfersPct', 'populationGrowthRate']) {
      expect(source).not.toContain(field)
    }
  })

  it('is not imported at runtime by any client component', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f)
        return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : []
      })
    const offenders = files(join(process.cwd(), 'src')).filter((f) => {
      const source = readFileSync(f, 'utf8')
      if (!/^['"]use client['"]/.test(source.trimStart())) return false
      return /^import (?!type )[^'"]*?['"](@\/lib|\.{1,2})\/map-layers['"]/m.test(source)
    })
    expect(offenders).toEqual([])
  })
})

describe('bins', () => {
  it('has five bins on every layer, none empty, adding to 213', () => {
    for (const l of layers) {
      expect(l.bins, l.id).toHaveLength(BIN_COUNT)
      for (const [i, bin] of l.bins.entries()) {
        const members = Object.values(l.places).filter((p) => p.bin === i)
        expect(members.length, `${l.id} bin ${i}`).toBeGreaterThan(0)
        expect(bin.count, `${l.id} bin ${i}`).toBe(members.length)
      }
      expect(l.bins.reduce((sum, b) => sum + b.count, 0), l.id).toBe(213)
    }
  })

  it('has edges that join up, from one open end to the other', () => {
    for (const l of layers) {
      expect(l.bins[0].from, l.id).toBeNull()
      expect(l.bins[BIN_COUNT - 1].below, l.id).toBeNull()
      for (let i = 1; i < BIN_COUNT; i++) {
        expect(l.bins[i].from, l.id).toBe(l.bins[i - 1].below)
        if (i < BIN_COUNT - 1) expect(l.bins[i].below!, l.id).toBeGreaterThan(l.bins[i].from!)
      }
    }
  })

  it('puts every printed value inside the range its legend label states, and in no other', () => {
    for (const l of layers) {
      for (const [code, place] of Object.entries(l.places)) {
        const value = printedNumber(place.printed)
        const matches = l.bins.flatMap((bin, i) => (fitsLabel(bin.label, value) ? [i] : []))
        expect(matches, `${l.id} ${code} ${place.printed}`).toEqual([place.bin])
      }
    }
  })

  it('keeps the lowest and highest value of each bin inside its edges', () => {
    for (const l of layers) {
      for (const [i, bin] of l.bins.entries()) {
        const values = Object.values(l.places)
          .filter((p) => p.bin === i)
          .map((p) => printedNumber(p.printed))
        if (bin.from !== null) expect(Math.min(...values), `${l.id} ${bin.label}`).toBeGreaterThanOrEqual(bin.from)
        if (bin.below !== null) expect(Math.max(...values), `${l.id} ${bin.label}`).toBeLessThan(bin.below)
      }
    }
  })

  it('gives places that print the same figure the same bin and the same rank', () => {
    for (const l of layers) {
      const seen = new Map<string, { bin: number; rank: number }>()
      for (const place of Object.values(l.places)) {
        const first = seen.get(place.printed) ?? place
        seen.set(place.printed, first)
        expect([place.bin, place.rank], `${l.id} ${place.printed}`).toEqual([first.bin, first.rank])
      }
    }
  })

  it('ranks from the highest value, with ties shared and marked', () => {
    for (const l of layers) {
      const values = Object.values(l.places).map((p) => printedNumber(p.printed))
      for (const place of Object.values(l.places)) {
        const own = printedNumber(place.printed)
        expect(place.rank, l.id).toBe(values.filter((v) => v > own).length + 1)
        expect(place.joint, l.id).toBe(values.filter((v) => v === own).length > 1)
      }
    }
  })

  it('never mixes rises and falls in a bin of the diverging layer', () => {
    const change = layer('pop-change')
    expect(change.bins.some((b) => b.from === 0)).toBe(true)
    for (const [i, bin] of change.bins.entries()) {
      const signs = new Set(
        Object.values(change.places)
          .filter((p) => p.bin === i)
          .map((p) => Math.sign(printedNumber(p.printed))),
      )
      expect(signs.size, bin.label).toBe(1)
      expect(bin.label, bin.label).toMatch(signs.has(1) ? /^Rose/ : /^Fell/)
    }
  })

  // The diverging colour ramp (globals.css) has one colour for falls and four for rises.
  it('has exactly one bin of falls on the population change layer', () => {
    expect(layer('pop-change').bins.filter((b) => b.label.startsWith('Fell'))).toHaveLength(1)
  })

  it('puts a value on an edge in the upper bin, judged as printed', () => {
    const breaks = [10, 20, 30, 40]
    expect(binIndex(20, breaks)).toBe(2)
    expect(binIndex(19.96, breaks)).toBe(2) // prints as 20.0
    expect(binIndex(19.94, breaks)).toBe(1) // prints as 19.9
  })

  it('fails loudly on an empty bin, repeated edges or a value that is neither rise nor fall', () => {
    expect(() => buildBins([1, 2, 3, 4], [2, 3, 4, 5], 'seq', '%', 0)).toThrow(/Empty map bin/)
    expect(() => buildBins([1, 2, 3, 4, 5], [2, 3, 3, 5], 'seq', '%', 0)).toThrow(/rising breaks/)
    expect(() => binBreaks([-1, 0.02, 3], 'div', 1)).toThrow(/prints as zero/)
    expect(() => binBreaks([1, 2, 3], 'div', 1)).toThrow(/both rises and falls/)
  })

  it('words the edges correctly when falls fill more than one bin', () => {
    const values = [-30, -20, -10, -5, -2, -1, 1, 5, 10, 20]
    const breaks = [-10, -2, 0, 5]
    const bins = buildBins(values, breaks, 'div', '%', 0)
    for (const value of [...values, ...breaks.filter((b) => b !== 0)]) {
      const matches = bins.flatMap((bin, i) => (fitsLabel(bin.label, value) ? [i] : []))
      expect(matches, String(value)).toEqual([binIndex(value, breaks)])
    }
  })
})

describe('compact form for the browser', () => {
  const data = toClientData(layers)
  const ids = data.ids.split(',')

  it('lists the 213 codes once each, in sorted order', () => {
    expect(ids).toEqual(municipalities.map((m) => m.id).sort())
    expect(new Set(ids).size).toBe(213)
  })

  // The browser works the ranks out from the printed values (map-explore.ts).
  it('round-trips every bin, printed value, rank and tie', () => {
    expect(data.layers.map((l) => l.id)).toEqual(layers.map((l) => l.id))
    const unpacked = unpack(data)
    for (const packed of data.layers) {
      const full: CensusLayer = layer(packed.id)
      expect(packed.kind).toBe(full.kind)
      expect(packed.bins).toMatch(/^[0-4]{213}$/)
      const values = packed.values.split(',')
      const { ranks, joint: joints } = unpacked.layers.find((l) => l.id === packed.id)!
      expect(values).toHaveLength(213)
      expect(ranks).toHaveLength(213)
      ids.forEach((code, i) => {
        const joint = joints[i]
        expect({ bin: Number(packed.bins[i]), printed: values[i], rank: ranks[i], joint }, `${packed.id} ${code}`).toEqual({
          bin: full.places[code].bin,
          printed: full.places[code].printed,
          rank: full.places[code].rank,
          joint: full.places[code].joint,
        })
      })
    }
  })

  // The whole /map page has 45 KB gzip (docs/plan-map.md). This holds the
  // eight census layers to a small part of it.
  it('stays under 8 KB gzipped', () => {
    expect(gzipSync(JSON.stringify(data)).length).toBeLessThan(8 * 1024)
  })
})
