/**
 * Pure logic for the map explorer (docs/plan-map.md, M5): unpacking the
 * compact layer data, ranks, the words for values and ranks, the legend, the
 * tap rule and the shareable link. Safe for the browser: it imports types
 * only from map-layers.ts, and nothing from the datasets.
 */
import type { CensusTable, ClientLayer, ClientMapData, MapSource } from '@/lib/map-layers'
import { formatCount } from '@/lib/format'

export const DEFAULT_LAYER = 'formal-dwelling'

/** A pointer that moves this far or more between down and up is a scroll or drag, not a tap. */
export const TAP_SLOP_PX = 8

// ─── The election layers (M8) ───────────────────────────────────────────────

/** In the layer menu from the start. Their data arrives only when one is chosen. */
export const ELECTION_OPTIONS = [
  { id: 'turnout', label: 'Turnout in the 2026 local election' },
  { id: 'pr-leader', label: 'Party with the most PR votes, 2026' },
]

export const isElectionLayer = (id: string) => ELECTION_OPTIONS.some((o) => o.id === id)

/** One election layer as /map/elections.json sends it (map-elections.ts writes it). */
export interface WireElectionLayer {
  id: string
  /** 'cat' is the party layer: named groups with no order, so no ranks. */
  kind: 'seq' | 'cat'
  label: string
  column: string
  /** What rank 1 means. Empty for 'cat'. */
  top: string
  measures: string
  caveat: string
  binLabels: string[]
  bins: string
  /** What the table prints for each place, in the order of the codes. */
  values: string[]
  /** 'cat' only: a second line for the table, and the panel's headline. */
  notes?: string[]
  panel?: string[]
  /** The panel's other figures: a label and its value for each place. */
  facts: [string, string[]][]
}

export interface ElectionPayload {
  /** Municipality codes in sorted order, separated by commas. */
  ids: string
  source: MapSource
  resultsPath: string
  boundaryNote: string
  boundaryUrl: string
  /** The day SA Data Hub read the board's 2026 data, in words. */
  boundaryChecked: string
  layers: WireElectionLayer[]
}

export interface ElectionInfo extends Pick<ElectionPayload, 'resultsPath' | 'boundaryNote' | 'boundaryUrl' | 'boundaryChecked'> {
  caveat: string
  notes?: string[]
  panel?: string[]
  facts: [string, string[]][]
}

export interface ExploreLayer {
  id: string
  kind: ClientLayer['kind'] | 'cat'
  label: string
  column: string
  top: string
  measures: string
  unit: ClientLayer['unit']
  /** The census table the values come from. null for an election layer. */
  table: CensusTable | null
  /** Set for the two election layers only. */
  election?: ElectionInfo
  source: MapSource
  binLabels: string[]
  /** One digit per place, in the order of ExploreData.ids. */
  bins: string
  values: string[]
  ranks: number[]
  joint: boolean[]
  /** Places in each bin, lowest bin first. They add up to the number of places. */
  counts: number[]
}

export interface ExploreData {
  ids: string[]
  /** Position of each code in `ids`. */
  index: Map<string, number>
  population: number[]
  tables: Record<CensusTable, { name: string; pages: number[] }>
  layers: ExploreLayer[]
}

/**
 * Rank 1 is the highest printed value. Places that print the same value share
 * the rank, and the ranks they take up are skipped (the rule in rankAmong).
 */
export function ranksOf(values: number[]): { ranks: number[]; joint: boolean[] } {
  const sorted = [...values].sort((a, b) => b - a)
  const firstAt = new Map<number, number>()
  const seen = new Map<number, number>()
  sorted.forEach((v, i) => {
    if (!firstAt.has(v)) firstAt.set(v, i + 1)
    seen.set(v, (seen.get(v) ?? 0) + 1)
  })
  return { ranks: values.map((v) => firstAt.get(v)!), joint: values.map((v) => seen.get(v)! > 1) }
}

export function unpack(data: ClientMapData): ExploreData {
  const ids = data.ids.split(',')
  const numbers = (list: string) => list.split(',').map(Number)
  const tables = {} as ExploreData['tables']
  for (const [table, t] of Object.entries(data.tables) as [CensusTable, { name: string; pages: string }][]) {
    tables[table] = { name: t.name, pages: numbers(t.pages) }
  }
  const layers = data.layers.map((layer): ExploreLayer => {
    const values = layer.values.split(',')
    const { ranks, joint } = ranksOf(values.map(Number))
    return { ...layer, values, ranks, joint, counts: countBins(layer) }
  })
  return { ids, index: new Map(ids.map((id, i) => [id, i])), population: numbers(data.population), tables, layers }
}

function countBins(layer: { binLabels: string[]; bins: string }): number[] {
  const counts = layer.binLabels.map(() => 0)
  for (const b of layer.bins) counts[Number(b)] += 1
  return counts
}

/**
 * The election layers, ready to colour. Throws if the file does not list the
 * places in the page's order, as it might between two versions of the site.
 */
export function unpackElections(payload: ElectionPayload, ids: string[]): ExploreLayer[] {
  if (payload.ids !== ids.join(',')) throw new Error('The election file does not match the page')
  const { source, resultsPath, boundaryNote, boundaryUrl, boundaryChecked } = payload
  return payload.layers.map(({ caveat, notes, panel, facts, ...layer }): ExploreLayer => {
    const ranked = layer.kind === 'cat' ? { ranks: [], joint: [] } : ranksOf(layer.values.map(Number))
    const election = { resultsPath, boundaryNote, boundaryUrl, boundaryChecked, caveat, notes, panel, facts }
    return { ...layer, ...ranked, unit: '%', table: null, source, counts: countBins(layer), election }
  })
}

export function findLayer(data: ExploreData, id: string): ExploreLayer {
  return data.layers.find((l) => l.id === id) ?? data.layers.find((l) => l.id === DEFAULT_LAYER) ?? data.layers[0]
}

// ─── Links ──────────────────────────────────────────────────────────────────

/** A layer id from ?layer=, or null if it is missing or not a known layer. */
export function layerFromParam(param: string, data: ExploreData): string | null {
  return isElectionLayer(param) || data.layers.some((l) => l.id === param) ? param : null
}

/** A municipality code from ?place=, in any case, or null if it is not one of the 213. */
export function placeFromParam(param: string, data: ExploreData): string | null {
  const code = param.trim().toUpperCase()
  return data.index.has(code) ? code : null
}

/**
 * The query string for a shareable link. It keeps any other parameters, leaves
 * out the default layer, drops ?place= when nothing is selected and ?zoom=
 * when the map shows no province.
 */
export function searchFor(current: string, layer: string, place: string | null, zoom: string | null = null): string {
  const params = new URLSearchParams(current)
  if (layer === DEFAULT_LAYER) params.delete('layer')
  else params.set('layer', layer)
  if (place) params.set('place', place)
  else params.delete('place')
  if (zoom) params.set('zoom', zoom)
  else params.delete('zoom')
  const text = params.toString()
  return text ? `?${text}` : ''
}

// ─── Tap ────────────────────────────────────────────────────────────────────

export interface PointerMark {
  id: number
  x: number
  y: number
}

/** True when the pointer went up where it went down, give or take less than TAP_SLOP_PX. */
export function isTap(down: PointerMark | null, up: PointerMark): boolean {
  if (!down || down.id !== up.id) return false
  return Math.hypot(up.x - down.x, up.y - down.y) < TAP_SLOP_PX
}

/** The municipality code of a shape's element id ("m-CPT" to "CPT"), or null. */
export function codeOfShape(elementId: string | null | undefined): string | null {
  return elementId && elementId.startsWith('m-') ? elementId.slice(2) : null
}

// ─── Words ──────────────────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "10 October 2023" from "2023-10-10", the same in every browser. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

const isFall = (printed: string) => printed.startsWith('-')
const magnitude = (printed: string) => printed.replace(/^-/, '')

/** A value as the table prints it: "88.6%", "3.4", "Fell 2.1%", "Rose 12.0%". */
export function tableValue(layer: Pick<ExploreLayer, 'kind' | 'unit'>, printed: string): string {
  if (layer.kind === 'cat') return printed
  if (layer.kind === 'div') return `${isFall(printed) ? 'Fell' : 'Rose'} ${magnitude(printed)}%`
  return layer.unit === '%' ? `${printed}%` : printed
}

/** A value as the panel says it: "88.6%", "3.4 people per household", "Fell by 2.1%". */
export function panelValue(layer: Pick<ExploreLayer, 'kind' | 'unit'>, printed: string): string {
  if (layer.kind === 'div') return `${isFall(printed) ? 'Fell by' : 'Rose by'} ${magnitude(printed)}%`
  return layer.unit === '%' ? `${printed}%` : `${printed} people per household`
}

/** "12 of 213" or "12 of 213, joint". */
export function rankWords(rank: number, joint: boolean, of: number): string {
  return `${rank} of ${of}${joint ? ', joint' : ''}`
}

/** "Rank 1 is the highest share." An election layer adds its caveat, so it sits with the table too. */
export function rankNote(layer: Pick<ExploreLayer, 'top'> & Partial<Pick<ExploreLayer, 'kind' | 'election'>>): string {
  const first = layer.kind === 'cat' ? 'No ranks: the rows are in order of name.' : `Rank 1 is ${layer.top}.`
  return layer.election ? `${first} ${layer.election.caveat}` : first
}

/** The table caption for a layer. */
export function tableCaption(layer: Pick<ExploreLayer, 'label' | 'top'> & { kind?: ExploreLayer['kind'] }, of: number): string {
  if (layer.kind === 'cat') return `${layer.label}: all ${of} municipalities, in order of name`
  return `${layer.label}: all ${of} municipalities, from rank 1, ${layer.top}, downwards`
}

/** "Eastern Cape 13 and 14; Free State 22; ...": where each province's rows are printed. */
export function pagesByProvince(rows: { province: string; page: number }[]): string {
  const pages = new Map<string, Set<number>>()
  for (const r of rows) pages.set(r.province, (pages.get(r.province) ?? new Set()).add(r.page))
  return [...pages]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([province, set]) => `${province} ${[...set].sort((a, b) => a - b).join(' and ')}`)
    .join('; ')
}

/** Where the table's figures are printed, for the source line under it. */
export function tableLocation(tableName: string, rows: { province: string; page: number }[]): string {
  return `table "${tableName}", printed pages by province: ${pagesByProvince(rows)}`
}

export interface LegendRow {
  bin: number
  label: string
  count: number
  /** True for the bins of a fall in a diverging layer. */
  fell: boolean
}

export function legendRows(layer: Pick<ExploreLayer, 'kind' | 'binLabels' | 'counts'>): LegendRow[] {
  return layer.binLabels.map((label, bin) => ({
    bin,
    label,
    count: layer.counts[bin],
    fell: layer.kind === 'div' && label.startsWith('Fell'),
  }))
}

export interface PlaceFacts {
  code: string
  value: string
  rank: string
  population: string
  /** Printed page of the layer's table, and of the person table for the population. */
  page: number
  populationPage: number
  tableName: string
  populationTableName: string
  /** An election layer's other figures, as label and value. Empty on a census layer. */
  more: [string, string][]
}

/** Everything the panel says about one place on one layer. Null for an unknown code. */
export function placeFacts(data: ExploreData, layer: ExploreLayer, code: string): PlaceFacts | null {
  const i = data.index.get(code)
  if (i === undefined) return null
  const table = layer.table ? data.tables[layer.table] : null
  return {
    code,
    value: layer.election?.panel?.[i] ?? panelValue(layer, layer.values[i]),
    rank: layer.kind === 'cat' ? '' : rankWords(layer.ranks[i], layer.joint[i], data.ids.length),
    population: formatCount(data.population[i]),
    page: table ? table.pages[i] : 0,
    populationPage: data.tables.person.pages[i],
    tableName: table ? table.name : '',
    more: (layer.election?.facts ?? []).map(([label, values]): [string, string] => [label, values[i]]),
    populationTableName: data.tables.person.name,
  }
}
