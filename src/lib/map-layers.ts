/**
 * The census layers of the map: each municipality's printed value, bin, rank
 * and source page, worked out on the server when the site is built.
 *
 * Server only. A client component may import the types, never the code: it
 * would pull the whole municipality dataset into the browser. It gets the
 * compact form from toClientData() as props.
 */

import type { MunicipalityRecord } from '@/types'
import { getAllMunicipalities } from '@/data/mock'
import { formatDecimal } from '@/lib/format'
import {
  CENSUS_SOURCE,
  CENSUS_TABLE_NAMES,
  censusPage,
  percentChange,
  rankAmong,
  type CensusTable,
} from '@/lib/municipality-profile'

export type { CensusTable }

export const BIN_COUNT = 5

/**
 * How a layer is coloured. 'seq' runs from low to high, 'div' splits at zero,
 * and 'cat' is for named groups with no order (the election layers will use it).
 */
export type RampKind = 'seq' | 'div' | 'cat'

export interface MapSource {
  publisher: string
  /** Title of the publication. */
  title: string
  code?: string
  edition?: string
  releasedOn: string
  downloadedOn?: string
  checkedOn: string
}

export interface MapBin {
  /** Legend text. It says which side of each edge a value falls on. */
  label: string
  /** Lowest printed value that belongs here, included. null: no lower edge. */
  from: number | null
  /** The bin stops short of this value. null: no upper edge. */
  below: number | null
  count: number
}

export interface MapPlace {
  /** The value as shown, without its unit. Binning and ranking use this figure. */
  printed: string
  /** Index into the layer's bins, lowest first. */
  bin: number
  /** 1 is the highest value. Places that print the same figure share a rank. */
  rank: number
  joint: boolean
  /** Printed page of the census table that holds this municipality. */
  page: number
}

export interface CensusLayer {
  /** Used in /map?layer=, so it must not change once the page is public. */
  id: string
  label: string
  /** Short heading for the table's value column. */
  column: string
  /** What rank 1 means: "the highest share". */
  top: string
  /** What the layer measures, in one sentence. */
  measures: string
  kind: Exclude<RampKind, 'cat'>
  unit: '%' | 'people per household'
  table: CensusTable
  tableName: string
  source: MapSource
  bins: MapBin[]
  /** Keyed by municipality code. */
  places: Record<string, MapPlace>
}

interface LayerDefinition {
  id: string
  label: string
  column: string
  top: string
  measures: string
  kind: CensusLayer['kind']
  unit: CensusLayer['unit']
  table: CensusTable
  /** Quintile breaks are rounded to a multiple of this. */
  step: number
  value: (m: MunicipalityRecord) => number
}

const DEFINITIONS: LayerDefinition[] = [
  {
    id: 'pop-change',
    label: 'Population change, 2011 to 2022',
    column: 'Change',
    top: 'the largest rise',
    measures:
      'How much the number of people counted rose or fell from Census 2011 to Census 2022, as a percentage of the 2011 count, worked out by SA Data Hub from the two counts.',
    kind: 'div',
    unit: '%',
    table: 'person',
    step: 5,
    value: (m) => percentChange(m.population2011, m.population2022),
  },
  {
    id: 'household-size',
    label: 'People per household',
    column: 'People per household',
    top: 'the most people per household',
    measures: 'The average number of people in each household in Census 2022.',
    kind: 'seq',
    unit: 'people per household',
    table: 'housing1',
    step: 0.5,
    value: (m) => m.avgHouseholdSize2022,
  },
  {
    id: 'age-15-34',
    label: 'Aged 15 to 34',
    column: 'Aged 15 to 34',
    top: 'the highest share',
    measures: 'The share of people counted in Census 2022 who were aged 15 to 34.',
    kind: 'seq',
    unit: '%',
    table: 'age',
    step: 0.5,
    value: (m) => m.pctAge15to34_2022,
  },
  {
    id: 'age-60-plus',
    label: 'Aged 60 and over',
    column: 'Aged 60 and over',
    top: 'the highest share',
    measures: 'The share of people counted in Census 2022 who were aged 60 and over.',
    kind: 'seq',
    unit: '%',
    table: 'age',
    step: 0.5,
    value: (m) => m.pctAge60plus_2022,
  },
  {
    id: 'formal-dwelling',
    label: 'Households in a formal dwelling',
    column: 'Formal dwelling',
    top: 'the highest share',
    measures: 'The share of households that lived in a formal dwelling in Census 2022.',
    kind: 'seq',
    unit: '%',
    table: 'housing1',
    step: 0.5,
    value: (m) => m.pctFormalDwelling2022,
  },
  {
    id: 'flush-toilet',
    label: 'Households with a flush toilet',
    column: 'Flush toilet',
    top: 'the highest share',
    measures: 'The share of households that had a flush toilet in Census 2022.',
    kind: 'seq',
    unit: '%',
    table: 'housing2',
    step: 5,
    value: (m) => m.pctFlushToilet2022,
  },
  {
    id: 'water-scheme',
    label: 'Households with water from a regional or local scheme',
    column: 'Water from a scheme',
    top: 'the highest share',
    measures: 'The share of households whose water came from a regional or local scheme in Census 2022.',
    kind: 'seq',
    unit: '%',
    table: 'housing2',
    step: 2,
    value: (m) => m.pctWaterScheme2022,
  },
  {
    id: 'electric-cooking',
    label: 'Households cooking with electricity',
    column: 'Cooks with electricity',
    top: 'the highest share',
    measures:
      'Of the households that named a cooking fuel (Stats SA leaves out "none"), the share that cooked with electricity in Census 2022.',
    kind: 'seq',
    unit: '%',
    table: 'housing2',
    step: 2,
    value: (m) => m.pctElectricityCooking2022,
  },
]

/** The number a reader sees: one decimal, and no minus sign on zero. */
function asPrinted(value: number): number {
  return Number(value.toFixed(1)) || 0
}

/** The value a fraction `q` of the way up a sorted list, between neighbours if need be. */
function quantile(sorted: number[], q: number): number {
  const position = q * (sorted.length - 1)
  const low = Math.floor(position)
  const high = Math.min(low + 1, sorted.length - 1)
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low)
}

/** The breaks that cut `values` into `parts` groups of about equal size, rounded to `step`. */
function quantileBreaks(values: number[], parts: number, step: number): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  return Array.from({ length: parts - 1 }, (_, i) => asPrinted(Math.round(quantile(sorted, (i + 1) / parts) / step) * step))
}

/**
 * The four edges between five bins. A diverging layer has an edge at zero, so
 * rises and falls never share a bin. Falls get a number of bins in proportion
 * to how many places fell (at least one), and each side is cut into quantiles
 * of its own.
 */
export function binBreaks(values: number[], kind: CensusLayer['kind'], step: number): number[] {
  const printed = values.map(asPrinted)
  if (kind === 'seq') return quantileBreaks(printed, BIN_COUNT, step)

  const falls = printed.filter((v) => v < 0)
  const rises = printed.filter((v) => v > 0)
  if (falls.length + rises.length !== printed.length) throw new Error('A value prints as zero, so it is neither a rise nor a fall')
  if (falls.length === 0 || rises.length === 0) throw new Error('A diverging layer needs both rises and falls')
  const share = Math.round((BIN_COUNT * falls.length) / printed.length)
  const fallBins = Math.min(BIN_COUNT - 1, Math.max(1, share))
  return [...quantileBreaks(falls, fallBins, step), 0, ...quantileBreaks(rises, BIN_COUNT - fallBins, step)]
}

/** A value equal to an edge goes in the bin above it. */
export function binIndex(value: number, breaks: number[]): number {
  const printed = asPrinted(value)
  return breaks.filter((b) => printed >= b).length
}

function binLabel(from: number | null, below: number | null, kind: CensusLayer['kind'], unit: CensusLayer['unit'], decimals: number): string {
  const n = (v: number) => `${formatDecimal(Math.abs(v), decimals)}${unit === '%' ? '%' : ''}`
  const noun = unit === '%' ? '' : ' people'
  if (kind === 'seq') {
    if (from === null) return `Less than ${n(below!)}${noun}`
    if (below === null) return `${n(from)}${noun} or more`
    return `${n(from)} to less than ${n(below)}${noun}`
  }
  if (below !== null && below <= 0) {
    // A fall. `below` is the smaller fall, which belongs to the bin above.
    if (from === null) return below === 0 ? 'Fell' : `Fell by more than ${n(below)}`
    return below === 0 ? `Fell by ${n(from)} or less` : `Fell by more than ${n(below)}, up to ${n(from)}`
  }
  if (below === null) return from === 0 ? 'Rose' : `Rose by ${n(from!)} or more`
  return from === 0 ? `Rose by less than ${n(below)}` : `Rose by ${n(from!)} to less than ${n(below)}`
}

/** Bins with their legend text and counts. Throws if the edges are out of order or a bin is empty. */
export function buildBins(
  values: number[],
  breaks: number[],
  kind: CensusLayer['kind'],
  unit: CensusLayer['unit'],
  decimals: number,
): MapBin[] {
  if (breaks.length !== BIN_COUNT - 1 || breaks.some((b, i) => i > 0 && b <= breaks[i - 1])) {
    throw new Error(`Map bins need ${BIN_COUNT - 1} rising breaks, got ${breaks.join(', ')}`)
  }
  const counts = new Array<number>(BIN_COUNT).fill(0)
  for (const v of values) counts[binIndex(v, breaks)] += 1
  return counts.map((count, i) => {
    const from = i === 0 ? null : breaks[i - 1]
    const below = i === breaks.length ? null : breaks[i]
    const label = binLabel(from, below, kind, unit, decimals)
    if (count === 0) throw new Error(`Empty map bin: ${label} (breaks ${breaks.join(', ')})`)
    return { label, from, below, count }
  })
}

function buildLayer(definition: LayerDefinition, municipalities: MunicipalityRecord[]): CensusLayer {
  const { id, label, column, top, measures, kind, unit, table, step, value } = definition
  const values = municipalities.map((m) => {
    const v = value(m)
    if (!Number.isFinite(v)) throw new Error(`Map layer ${id}: no value for ${m.id}`)
    return asPrinted(v)
  })
  const breaks = binBreaks(values, kind, step)
  const places: Record<string, MapPlace> = {}
  municipalities.forEach((m, i) => {
    const page = censusPage(m.id, table)
    if (!page) throw new Error(`Map layer ${id}: no ${table} table page for ${m.id}`)
    places[m.id] = {
      printed: formatDecimal(values[i]),
      bin: binIndex(values[i], breaks),
      ...rankAmong(values[i], values),
      page,
    }
  })
  return {
    id,
    label,
    column,
    top,
    measures,
    kind,
    unit,
    table,
    tableName: CENSUS_TABLE_NAMES[table],
    source: { ...CENSUS_SOURCE },
    bins: buildBins(values, breaks, kind, unit, Number.isInteger(step) ? 0 : 1),
    places,
  }
}

/** The eight census layers, in menu order. */
export function censusLayers(): CensusLayer[] {
  const municipalities = getAllMunicipalities()
  return DEFINITIONS.map((definition) => buildLayer(definition, municipalities))
}

// ─── Compact form for the browser ───────────────────────────────────────────

/**
 * One layer, packed. Every list follows the order of ClientMapData.ids.
 * A categorical layer will be a second shape with kind 'cat' and no ranks,
 * joined to this one in ClientLayer.
 */
export interface ClientNumericLayer {
  id: string
  kind: Exclude<RampKind, 'cat'>
  label: string
  column: string
  top: string
  measures: string
  unit: CensusLayer['unit']
  table: CensusTable
  source: MapSource
  /** Legend text of each bin, lowest first. The counts come from `bins`. */
  binLabels: string[]
  /** One digit per place: its bin, 0 to 4. */
  bins: string
  /**
   * Printed values, separated by commas. Ranks are not sent: the browser works
   * them out from these with the same rule as rankAmong (map-explore.ts), and
   * a test checks that the two agree for every place.
   */
  values: string
}

export type ClientLayer = ClientNumericLayer

export interface ClientCensusTable {
  name: string
  /** Printed page of the table for each place, separated by commas. */
  pages: string
}

export interface ClientMapData {
  /** Municipality codes in sorted order, separated by commas. */
  ids: string
  /** People counted in Census 2022 (the person table), separated by commas. */
  population: string
  tables: Record<CensusTable, ClientCensusTable>
  layers: ClientLayer[]
}

/**
 * Names and provinces are left out on purpose: the page's table already
 * carries them, and the browser reads them from there.
 */
export function toClientData(layers: CensusLayer[]): ClientMapData {
  const municipalities = [...getAllMunicipalities()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const ids = municipalities.map((m) => m.id)
  const tables = Object.fromEntries(
    (Object.keys(CENSUS_TABLE_NAMES) as CensusTable[]).map((table) => [
      table,
      { name: CENSUS_TABLE_NAMES[table], pages: ids.map((code) => censusPage(code, table)).join(',') },
    ]),
  ) as Record<CensusTable, ClientCensusTable>
  return {
    ids: ids.join(','),
    population: municipalities.map((m) => m.population2022).join(','),
    tables,
    layers: layers.map(({ id, kind, label, column, top, measures, unit, table, source, bins, places }) => ({
      id,
      kind,
      label,
      column,
      top,
      measures,
      unit,
      table,
      source,
      binLabels: bins.map((b) => b.label),
      bins: ids.map((code) => places[code].bin).join(''),
      values: ids.map((code) => places[code].printed).join(','),
    })),
  }
}
