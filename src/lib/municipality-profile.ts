/**
 * Municipality profile content built from fixed templates and the record's
 * own figures. Nothing here is written by AI; every sentence is a template
 * filled with numbers from municipalities.json.
 */

import type { MunicipalityRecord } from '@/types'
import { getAllMunicipalities, getMunicipalitiesByProvince } from '@/data/mock'
import { formatCount, formatDecimal, formatPercent, formatSigned } from '@/lib/format'
import censusPages from '@/data/census-pages.json'

/**
 * Where every 2011 and 2022 figure on the profiles comes from. Each record
 * was checked against the publication's tables on the checked date
 * (scripts/census/apply_provinces_at_a_glance.py).
 */
export const CENSUS_SOURCE = {
  publisher: 'Stats SA',
  title: 'Census 2022 Provinces at a glance',
  code: 'Report no. 03-01-43',
  /** First release of the publication (10 October 2023); the file used is the revised edition. */
  releasedOn: '2023-10-10',
  edition: 'revised edition',
  /** When the maintainer downloaded the revised file (sources/releases/Provinces_at_a_Glance.pdf). */
  downloadedOn: '2026-10-27',
  checkedOn: '2026-10-28',
}

/**
 * Why 2011 and 2022 can be compared for every municipality, in Stats SA's words.
 * Quoted from the Census 2022 Municipal fact sheet (Report no. 03-01-82, revised),
 * printed page 1, checked against sources/releases/Census_2022_Municipal_factsheet-Web.pdf.
 */
export const BOUNDARY_QUOTE = {
  text: 'Census 2011 indicators were generated based on aligned census data to current municipal boundaries (2021)',
  publisher: 'Stats SA',
  title: 'Census 2022 Municipal fact sheet',
  code: 'Report no. 03-01-82, revised',
  page: 1,
  checkedOn: '2026-10-28',
}

export type CensusTable = 'person' | 'age' | 'housing1' | 'housing2'

export const CENSUS_TABLE_NAMES: Record<CensusTable, string> = {
  person: 'Person indicators per municipality',
  age: 'Distribution of population by broad age groups',
  housing1: 'General housing information per municipality (1)',
  housing2: 'General housing information per municipality (2)',
}

/** Printed page of each Provinces at a glance table that holds this municipality. */
export function censusPage(code: string, table: CensusTable): number | undefined {
  return (censusPages as Record<string, Record<CensusTable, number>>)[code]?.[table]
}

/** "Person indicators per municipality, Western Cape, page 6; ..." for a source line. */
export function censusLocation(m: MunicipalityRecord, tables: CensusTable[]): string {
  return tables
    .map((t) => `${CENSUS_TABLE_NAMES[t]}, ${m.provinceName}, page ${censusPage(m.id, t) ?? '?'}`)
    .join('; ')
}

const TYPE_LABELS: Record<string, string> = {
  A: 'metropolitan municipality',
  B: 'local municipality',
  C: 'district municipality',
}

export function typeLabel(m: MunicipalityRecord): string {
  return TYPE_LABELS[m.category] ?? 'municipality'
}

/** Kept for existing callers: the site's one count format. */
export function fmtCount(n: number): string {
  return formatCount(n)
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

/** Percentage change between two counts, worked out by SA Data Hub. */
export function percentChange(from: number, to: number): number {
  return ((to - from) / from) * 100
}

export function signed(n: number, decimals = 1): string {
  return formatSigned(n, decimals)
}

export function populationRank(m: MunicipalityRecord): { rank: number; of: number } {
  const peers = [...getMunicipalitiesByProvince(m.province)].sort((a, b) => b.population2022 - a.population2022)
  return { rank: peers.findIndex((p) => p.id === m.id) + 1, of: peers.length }
}

/** "up 12.6% from 155 728 people in Census 2011" */
export function populationChangeText(m: MunicipalityRecord): string {
  const change = percentChange(m.population2011, m.population2022)
  const dir = change >= 0 ? 'up' : 'down'
  return `${dir} ${formatDecimal(Math.abs(change))}% from ${formatCount(m.population2011)} people in Census 2011`
}

/**
 * The plain-language summary at the top of a profile. Fixed template:
 * type and province; Census 2022 people and households; the change since
 * Census 2011; formal dwellings and flush toilets; population rank in the province.
 */
export function municipalitySummary(m: MunicipalityRecord): string {
  const parts: string[] = []
  parts.push(`${m.name} is a ${typeLabel(m)} in ${m.provinceName}.`)
  parts.push(
    `Census 2022 counted ${formatCount(m.population2022)} people in ${formatCount(m.households2022)} households, about ${formatDecimal(m.avgHouseholdSize2022)} people per household.`,
  )
  parts.push(`That is ${populationChangeText(m)}.`)
  parts.push(
    `${formatPercent(m.pctFormalDwelling2022)} of households lived in a formal dwelling and ${formatPercent(m.pctFlushToilet2022)} had a flush toilet.`,
  )
  const { rank, of } = populationRank(m)
  if (rank > 0 && of > 1) {
    parts.push(
      rank === 1
        ? `It has the largest population of the ${of} municipalities in ${m.provinceName}.`
        : `It has the ${ordinal(rank)} largest population of the ${of} municipalities in ${m.provinceName}.`,
    )
  }
  return parts.join(' ')
}

export interface CensusRow {
  label: string
  value2011: number
  value2022: number
  kind: 'count' | 'percent' | 'number'
  /** Change as shown: percent change for counts, points for percentages, plain difference otherwise. */
  change: number
}

/** Rows for the Census 2011 vs 2022 block. */
export function census2011vs2022(m: MunicipalityRecord): CensusRow[] {
  const rows: Omit<CensusRow, 'change'>[] = [
    { label: 'Population', value2011: m.population2011, value2022: m.population2022, kind: 'count' },
    { label: 'Households', value2011: m.households2011, value2022: m.households2022, kind: 'count' },
    { label: 'People per household', value2011: m.avgHouseholdSize2011, value2022: m.avgHouseholdSize2022, kind: 'number' },
    { label: 'Males per 100 females', value2011: m.sexRatio2011, value2022: m.sexRatio2022, kind: 'number' },
    { label: 'Aged 0 to 14', value2011: m.pctAge0to14_2011, value2022: m.pctAge0to14_2022, kind: 'percent' },
    { label: 'Aged 15 to 34', value2011: m.pctAge15to34_2011, value2022: m.pctAge15to34_2022, kind: 'percent' },
    { label: 'Aged 60 and over', value2011: m.pctAge60plus_2011, value2022: m.pctAge60plus_2022, kind: 'percent' },
    { label: 'Households in a formal dwelling', value2011: m.pctFormalDwelling2011, value2022: m.pctFormalDwelling2022, kind: 'percent' },
    { label: 'Households in an informal dwelling', value2011: m.pctInformalDwelling2011, value2022: m.pctInformalDwelling2022, kind: 'percent' },
    { label: 'Households with water from a regional or local scheme', value2011: m.pctWaterScheme2011, value2022: m.pctWaterScheme2022, kind: 'percent' },
    { label: 'Households with a flush toilet', value2011: m.pctFlushToilet2011, value2022: m.pctFlushToilet2022, kind: 'percent' },
    { label: 'Households with no toilet', value2011: m.pctNoToilet2011, value2022: m.pctNoToilet2022, kind: 'percent' },
    { label: 'Households cooking with electricity', value2011: m.pctElectricityCooking2011, value2022: m.pctElectricityCooking2022, kind: 'percent' },
    { label: 'Households cooking with gas', value2011: m.pctGasCooking2011, value2022: m.pctGasCooking2022, kind: 'percent' },
    {
      label: 'Attending school (ages 5 to 24)',
      value2011: m.populationDetail.schoolAttendance2011,
      value2022: m.populationDetail.schoolAttendance2022,
      kind: 'count',
    },
  ]
  return rows
    .filter((r) => Number.isFinite(r.value2011) && Number.isFinite(r.value2022) && !(r.kind === 'count' && r.value2011 <= 0))
    .map((r) => ({
      ...r,
      change: r.kind === 'count' ? percentChange(r.value2011, r.value2022) : r.value2022 - r.value2011,
    }))
}

/** "+12.6%" for counts, "+3.2 pts" for shares, "+0.1" otherwise. */
export function formatCensusChange(r: Pick<CensusRow, 'kind' | 'change'>): string {
  if (r.kind === 'count') return `${formatSigned(r.change)}%`
  if (r.kind === 'percent') return `${formatSigned(r.change)} pts`
  return formatSigned(r.change)
}

export function formatCensusValue(v: number, kind: CensusRow['kind']): string {
  if (kind === 'count') return formatCount(v)
  if (kind === 'percent') return formatPercent(v)
  return formatDecimal(v)
}

// ─── Comparisons ─────────────────────────────────────────────────────────────

export interface ComparisonMeasure {
  label: string
  kind: 'count' | 'percent' | 'number'
  /** What a count or number measures, for gap sentences: "people", "people per household". */
  noun?: string
  value: (m: MunicipalityRecord) => number
}

export const COMPARISON_MEASURES: ComparisonMeasure[] = [
  { label: 'Population, 2022', kind: 'count', noun: 'people', value: (m) => m.population2022 },
  { label: 'People per household', kind: 'number', noun: 'people per household', value: (m) => m.avgHouseholdSize2022 },
  { label: 'Households in a formal dwelling', kind: 'percent', value: (m) => m.pctFormalDwelling2022 },
  { label: 'Water from a regional or local scheme', kind: 'percent', value: (m) => m.pctWaterScheme2022 },
  { label: 'Households with a flush toilet', kind: 'percent', value: (m) => m.pctFlushToilet2022 },
  { label: 'Electricity for cooking', kind: 'percent', value: (m) => m.pctElectricityCooking2022 },
]

export interface ComparisonGroup {
  /** Column heading, e.g. "Average per municipality in Western Cape". */
  label: string
  /** How many municipalities the average covers. */
  count: number
  members: MunicipalityRecord[]
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length
}

/**
 * What a municipality is compared with. A metro is compared with the other
 * 7 metros; a local municipality with the average per municipality in its
 * province and in the country. Averages are simple means of the municipal
 * figures, not totals for the area.
 */
export function comparisonGroups(m: MunicipalityRecord): ComparisonGroup[] {
  const all = getAllMunicipalities()
  if (m.category === 'A') {
    const metros = all.filter((p) => p.category === 'A' && p.id !== m.id)
    return [{ label: `Average of the other ${metros.length} metros`, count: metros.length, members: metros }]
  }
  const province = all.filter((p) => p.province === m.province)
  return [
    { label: `Average per municipality in ${m.provinceName}`, count: province.length, members: province },
    { label: 'Average per municipality in South Africa', count: all.length, members: all },
  ]
}

export function groupAverage(group: ComparisonGroup, measure: ComparisonMeasure): number {
  return mean(group.members.map(measure.value))
}

/**
 * The gap to an average, as the end of a sentence that starts with the place's
 * name: "is 6.2 pts higher", "has 0.3 more people per household",
 * "has 20.2% more people", "is about the same".
 */
export function gapText(value: number, average: number, measure: Pick<ComparisonMeasure, 'kind' | 'noun'>): string {
  const gap = value - average
  if (measure.kind === 'percent') {
    if (Math.abs(gap) < 0.05) return 'is about the same'
    return `is ${formatDecimal(Math.abs(gap))} pts ${gap > 0 ? 'higher' : 'lower'}`
  }
  const noun = measure.noun ?? ''
  if (measure.kind === 'count') {
    const pct = (gap / average) * 100
    if (Math.abs(pct) < 0.05) return `has about the same number of ${noun}`.trim()
    return `has ${formatDecimal(Math.abs(pct))}% ${pct > 0 ? 'more' : 'fewer'} ${noun}`.trim()
  }
  if (Math.abs(gap) < 0.05) return 'is about the same'
  return `has ${formatDecimal(Math.abs(gap))} ${gap > 0 ? 'more' : 'fewer'} ${noun}`.trim()
}

/**
 * Short factual notes for the profile. Each one is a fixed template filled
 * with the record's figures; none gives a reason or a verdict.
 */
export function municipalityNotes(m: MunicipalityRecord): string[] {
  const notes: string[] = []
  const [group] = comparisonGroups(m)
  const against = m.category === 'A' ? `the average of the other ${group.count} metros` : `the average per municipality in ${m.provinceName}`
  const formalAvg = mean(group.members.map((p) => p.pctFormalDwelling2022))
  const formalGap = m.pctFormalDwelling2022 - formalAvg
  if (Math.abs(formalGap) >= 2) {
    notes.push(
      `${formatPercent(m.pctFormalDwelling2022)} of households lived in a formal dwelling, ${formatDecimal(Math.abs(formalGap))} pts ${formalGap > 0 ? 'above' : 'below'} ${against}.`,
    )
  }
  const flushAvg = mean(group.members.map((p) => p.pctFlushToilet2022))
  const flushGap = m.pctFlushToilet2022 - flushAvg
  if (Math.abs(flushGap) >= 5) {
    notes.push(
      `${formatPercent(m.pctFlushToilet2022)} of households had a flush toilet, ${formatDecimal(Math.abs(flushGap))} pts ${flushGap > 0 ? 'above' : 'below'} ${against}.`,
    )
  }
  if (m.pctAge15to34_2022 > 38) {
    notes.push(`${formatPercent(m.pctAge15to34_2022)} of people were aged 15 to 34.`)
  }
  if (m.pctNoToilet2022 > 5) {
    notes.push(`${formatPercent(m.pctNoToilet2022)} of households had no toilet.`)
  }
  return notes
}

export const SIMILAR_COUNT = 4

/**
 * The 4 other municipalities in the same province whose Census 2022
 * population is closest to this one's. Ties go to the lower code.
 */
export function similarMunicipalities(m: MunicipalityRecord, count = SIMILAR_COUNT): MunicipalityRecord[] {
  return getMunicipalitiesByProvince(m.province)
    .filter((p) => p.id !== m.id)
    .sort((a, b) => {
      const d = Math.abs(a.population2022 - m.population2022) - Math.abs(b.population2022 - m.population2022)
      return d !== 0 ? d : a.id.localeCompare(b.id)
    })
    .slice(0, count)
}

// ─── National ranks ──────────────────────────────────────────────────────────

/**
 * Position of `value` among `values`, largest first, with equal values sharing
 * a position. Values are compared as printed (one decimal), so two places that
 * show the same figure are never ranked apart.
 */
export function rankAmong(value: number, values: number[]): { rank: number; joint: boolean } {
  const printed = (v: number) => Math.round(v * 10) / 10
  const own = printed(value)
  const all = values.map(printed)
  return { rank: all.filter((v) => v > own).length + 1, joint: all.filter((v) => v === own).length > 1 }
}

/** "the largest", "the 5th largest", "the joint 5th largest", or "the smallest" for the last of `of`. */
function placed({ rank, joint }: { rank: number; joint: boolean }, of: number, noun = ''): string {
  const tie = joint ? 'joint ' : ''
  const last = rank > 1 && !joint && rank === of
  const position = last ? 'smallest' : `${rank === 1 ? '' : `${ordinal(rank)} `}largest`
  return `the ${tie}${position}${noun ? ` ${noun}` : ''}`
}

/** Shares compared between the two censuses when looking for the change that sets a place apart. */
const RANKED_SHARES: { name: string; table: CensusTable; change: (m: MunicipalityRecord) => number }[] = [
  { name: 'households in a formal dwelling', table: 'housing1', change: (m) => m.pctFormalDwelling2022 - m.pctFormalDwelling2011 },
  { name: 'households with a flush toilet', table: 'housing2', change: (m) => m.pctFlushToilet2022 - m.pctFlushToilet2011 },
  { name: 'households with water from a regional or local scheme', table: 'housing2', change: (m) => m.pctWaterScheme2022 - m.pctWaterScheme2011 },
  { name: 'households using electricity for cooking', table: 'housing2', change: (m) => m.pctElectricityCooking2022 - m.pctElectricityCooking2011 },
]

/**
 * Three sentences that place one municipality among all of them: its size, how
 * its population changed, and the share whose change ranks nearest the top.
 * They state positions only, with no reason and no verdict.
 */
export function nationalRanks(m: MunicipalityRecord): { facts: string[]; tables: CensusTable[] } {
  const all = getAllMunicipalities()
  const facts: string[] = []

  const size = rankAmong(m.population2022, all.map((p) => p.population2022))
  facts.push(`By Census 2022 population, ${m.name} was ${placed(size, all.length)} of the ${all.length} municipalities.`)

  const growth = (p: MunicipalityRecord) => percentChange(p.population2011, p.population2022)
  const own = growth(m)
  // Rises are ranked among rises and falls among falls, so "3rd largest fall" means what it says.
  const grew = own >= 0
  const peers = all.map(growth).filter((g) => g >= 0 === grew)
  const place = rankAmong(Math.abs(own), peers.map(Math.abs))
  const direction = grew ? 'rise' : 'fall'
  facts.push(
    `Between 2011 and 2022 its population ${grew ? 'rose' : 'fell'} by ${formatDecimal(Math.abs(own))}%. Of the ${peers.length} municipalities where it ${grew ? 'rose' : 'fell'}, this was ${placed(place, peers.length, `percentage ${direction}`)}.`,
  )

  const candidates = RANKED_SHARES.flatMap(({ name, table, change }) => {
    const value = change(m)
    // A change that prints as 0.0 is neither a rise nor a fall.
    if (Math.abs(value) < 0.05) return []
    const rose = value > 0
    const same = all.map(change).filter((c) => Math.abs(c) >= 0.05 && c > 0 === rose)
    return [{ name, table, value, rose, of: same.length, place: rankAmong(Math.abs(value), same.map(Math.abs)) }]
  })
  // Nearest the top of its group, as a fraction, so a small group does not win by being small.
  const [standout] = candidates.sort((a, b) => a.place.rank / a.of - b.place.rank / b.of)
  if (standout) {
    const word = standout.rose ? 'rose' : 'fell'
    facts.push(
      `The share of ${standout.name} ${word} by ${formatDecimal(Math.abs(standout.value))} percentage points. Of the ${standout.of} municipalities where that share ${word}, this was ${placed(standout.place, standout.of, standout.rose ? 'rise' : 'fall')}.`,
    )
  }
  return { facts, tables: ['person', ...(standout ? [standout.table] : [])] }
}

// ─── What stands out ─────────────────────────────────────────────────────────

/** "a", "a and b", "a, b and c". */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** Clauses that may hold their own "and": "a; b; and c", or "a, and b" for two. */
function joinClauses(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  if (parts.length === 2) return `${parts[0]}, and ${parts[1]}`
  return `${parts.slice(0, -1).join('; ')}; and ${parts[parts.length - 1]}`
}

/** Census 2011 to 2022 change for a group of municipalities taken as one area, in percent. */
function areaGrowth(members: MunicipalityRecord[]): number {
  const sum = (f: (p: MunicipalityRecord) => number) => members.reduce((a, p) => a + f(p), 0)
  return percentChange(sum((p) => p.population2011), sum((p) => p.population2022))
}

/**
 * The household services the lead compares, each with a sentence fragment that
 * follows a share: "92.1% of households had a flush toilet".
 */
const STANDOUT_SERVICES: { said: string; table: CensusTable; value: (m: MunicipalityRecord) => number }[] = [
  { said: 'lived in a formal dwelling', table: 'housing1', value: (m) => m.pctFormalDwelling2022 },
  { said: 'had a flush toilet', table: 'housing2', value: (m) => m.pctFlushToilet2022 },
  { said: 'had no toilet', table: 'housing2', value: (m) => m.pctNoToilet2022 },
  { said: 'got water from a regional or local scheme', table: 'housing2', value: (m) => m.pctWaterScheme2022 },
  { said: 'cooked with electricity', table: 'housing2', value: (m) => m.pctElectricityCooking2022 },
]

/** Below this gap, in points, a service is "close to" the average. */
const SERVICE_GAP_MIN = 2
/** Below this gap, in points of growth, two growth rates are "about the same". */
const GROWTH_GAP_MIN = 1

/**
 * Three sentences for the top of a profile, built only from the record and the
 * other records: where the place ranks by size in its province and the country,
 * how its growth since 2011 compares with its province as a whole, and which
 * household service is furthest from the average it is compared with. The
 * wording changes with the figures; none gives a reason or a verdict.
 */
export function municipalityStandout(m: MunicipalityRecord): { facts: string[]; tables: CensusTable[] } {
  const all = getAllMunicipalities()
  const inProvince = all.filter((p) => p.province === m.province)
  const facts: string[] = []

  // 1. Size, in the province and nationally.
  const provPlace = placed(rankAmong(m.population2022, inProvince.map((p) => p.population2022)), inProvince.length)
  const natPlace = placed(rankAmong(m.population2022, all.map((p) => p.population2022)), all.length)
  facts.push(
    `By Census 2022 population, ${m.name} was ${provPlace} of the ${inProvince.length} municipalities in ${m.provinceName} and ${natPlace} of the ${all.length} in South Africa.`,
  )

  // 2. Growth since 2011, against the province taken as a whole.
  const own = percentChange(m.population2011, m.population2022)
  const prov = areaGrowth(inProvince)
  const ownText = formatDecimal(Math.abs(own))
  const provText = `${formatDecimal(Math.abs(prov))}%`
  const area = `${m.provinceName} as a whole`
  if (own < 0 && prov >= 0) {
    facts.push(`Its population fell by ${ownText}% between 2011 and 2022, while ${area} grew by ${provText}.`)
  } else if (own >= 0 && prov < 0) {
    facts.push(`Its population grew by ${ownText}% between 2011 and 2022, while ${area} shrank by ${provText}.`)
  } else if (Math.abs(own - prov) < GROWTH_GAP_MIN) {
    facts.push(
      `Its population ${own >= 0 ? 'grew' : 'fell'} by ${ownText}% between 2011 and 2022, about the same as ${area} (${provText}).`,
    )
  } else if (own >= 0) {
    const pace = own > prov ? 'faster than' : 'more slowly than'
    facts.push(`Its population grew by ${ownText}% between 2011 and 2022, ${pace} ${area} (${provText}).`)
  } else {
    const steeper = own < prov ? 'a steeper fall than' : 'a smaller fall than'
    facts.push(`Its population fell by ${ownText}% between 2011 and 2022, ${steeper} in ${area} (${provText}).`)
  }

  // 3. The household service furthest from the average the page compares it with.
  const [group] = comparisonGroups(m)
  const against = m.category === 'A' ? `the average of the other ${group.count} metros` : `the average per municipality in ${m.provinceName}`
  const gaps = STANDOUT_SERVICES.map((s) => ({ ...s, own: s.value(m), gap: s.value(m) - mean(group.members.map(s.value)) }))
  const [widest] = [...gaps].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
  if (Math.abs(widest.gap) < SERVICE_GAP_MIN) {
    facts.push(
      `Its household services are close to ${against}: none of the ${STANDOUT_SERVICES.length} shares compared on this page is more than ${SERVICE_GAP_MIN} pts away from it.`,
    )
  } else {
    facts.push(
      `${formatPercent(widest.own)} of households ${widest.said}, ${formatDecimal(Math.abs(widest.gap))} pts ${widest.gap > 0 ? 'above' : 'below'} ${against}. Of the ${STANDOUT_SERVICES.length} household shares compared on this page, that is the furthest from the average.`,
    )
  }
  const tables: CensusTable[] = ['person', ...(Math.abs(widest.gap) < SERVICE_GAP_MIN ? (['housing1', 'housing2'] as const) : [widest.table])]
  return { facts, tables: [...new Set(tables)] }
}

/** Short names for the comparison measures, for the summary sentence. */
const MEASURE_SHORT: Record<string, string> = {
  'Population, 2022': 'population',
  'People per household': 'people per household',
  'Households in a formal dwelling': 'formal dwellings',
  'Water from a regional or local scheme': 'water from a scheme',
  'Households with a flush toilet': 'flush toilets',
  'Electricity for cooking': 'cooking with electricity',
}

type Side = 'above' | 'below' | 'same'

/** Which side of an average a value is on, with the same "about the same" rule as gapText. */
function sideOf(value: number, average: number, kind: ComparisonMeasure['kind']): Side {
  const gap = value - average
  const size = kind === 'count' ? Math.abs((gap / average) * 100) : Math.abs(gap)
  if (size < 0.05) return 'same'
  return gap > 0 ? 'above' : 'below'
}

/**
 * One sentence, in words, saying on which measures the place is above or below
 * the averages in "How it compares": both the provincial and national averages
 * for a local municipality, the other metros' average for a metro.
 */
export function comparisonSummary(m: MunicipalityRecord): string {
  const groups = comparisonGroups(m)
  const sides = COMPARISON_MEASURES.map((measure) => ({
    name: MEASURE_SHORT[measure.label] ?? measure.label.toLowerCase(),
    sides: groups.map((g) => sideOf(measure.value(m), groupAverage(g, measure), measure.kind)),
  }))
  const where = (want: Side) => sides.filter((s) => s.sides.every((x) => x === want)).map((s) => s.name)
  const above = where('above')
  const below = where('below')
  const split = (first: Side, second: Side) =>
    sides.filter((s) => s.sides[0] === first && s.sides[1] === second).map((s) => s.name)

  const parts: string[] = []
  if (m.category === 'A') {
    const target = `the average of the other ${groups[0].count} metros`
    if (above.length) parts.push(`above ${target} for ${joinList(above)}`)
    if (below.length) parts.push(`below it for ${joinList(below)}`)
    if (!parts.length) return `${m.name} is about the same as ${target} on every measure here.`
    return `${m.name} is ${joinClauses(parts)}.`
  }
  const target = `both the ${m.provinceName} and the national averages`
  if (above.length) parts.push(`above ${target} for ${joinList(above)}`)
  if (below.length) parts.push(`below ${above.length ? 'both' : target} for ${joinList(below)}`)
  const aboveProvince = split('above', 'below')
  const belowProvince = split('below', 'above')
  if (aboveProvince.length) parts.push(`above the ${m.provinceName} average but below the national one for ${joinList(aboveProvince)}`)
  if (belowProvince.length) parts.push(`below the ${m.provinceName} average but above the national one for ${joinList(belowProvince)}`)
  if (!parts.length) return `${m.name} is about the same as the ${m.provinceName} and national averages on every measure here.`
  return `${m.name} is ${joinClauses(parts)}.`
}
