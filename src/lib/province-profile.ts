/**
 * The "What stands out" lead on province pages. Every sentence is a fixed
 * template filled with figures already on the site: the Mid-year population
 * estimates 2026 for size, and the Census 2022 Provinces at a glance province
 * rows for growth and household services. Nothing here gives a reason or a verdict.
 */

import type { MunicipalityRecord, ProvinceData } from '@/types'
import { getMunicipalitiesByProvince, getProvinceData } from '@/data/mock'
import provinceRows from '@/data/census-provinces.json'
import { CHANGE_MEASURES } from '@/lib/census-change'
import { formatDecimal, formatPercent } from '@/lib/format'
import { percentChange } from '@/lib/municipality-profile'
import { getProvinceCodeFromSlug } from '@/lib/utils'

/** Where the 2026 provincial population estimates come from (src/data/datasets/provinces.json, _meta). */
export const MYPE_SOURCE = {
  publisher: 'Stats SA',
  title: 'Mid-year population estimates 2026',
  code: 'P0302',
  location: 'Appendix 1',
  releasedOn: '2026-07-30',
  checkedOn: '2026-10-19',
}

interface PersonRow {
  name: string
  person: { printedPage: number; values: number[] }
}

const rows = provinceRows as unknown as PersonRow[]

/** Column positions in the person table: total population in 2011 and 2022. */
const POP_2011 = 2
const POP_2022 = 7

/** Below this gap, in points, a share is "close to" the national figure. */
const SERVICE_GAP_MIN = 2
/** Below this gap, in points of growth, two growth rates are "about the same". */
const GROWTH_GAP_MIN = 1

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function national(id: string): number {
  const m = CHANGE_MEASURES.find((c) => c.id === id)
  if (!m) throw new Error(`No national figure for ${id}`)
  return m.national.value2022
}

export interface ProvinceStandout {
  facts: string[]
  /** Printed page of the province's person table, for the source line. */
  personPage: number
  largest?: MunicipalityRecord
  fastest?: MunicipalityRecord
  fastestGrowth?: number
}

export function provinceStandout(p: ProvinceData): ProvinceStandout {
  const facts: string[] = []

  // 1. Size among the nine, from the 2026 estimates.
  const byPopulation = [...getProvinceData()].sort((a, b) => b.population - a.population)
  const rank = byPopulation.findIndex((x) => x.id === p.id) + 1
  const position = rank === 1 ? 'the most populous' : rank === 9 ? 'the least populous' : `the ${ordinal(rank)} most populous`
  facts.push(
    `With an estimated ${formatDecimal(p.population / 1_000_000, 2)} million people in mid-2026, ${formatPercent(p.populationShare)} of the country, ${p.name} is ${position} of the nine provinces.`,
  )

  // 2. Census growth, against South Africa as a whole.
  const row = rows.find((r) => r.name === p.name)
  if (!row) throw new Error(`No Provinces at a glance row for ${p.name}`)
  const own = percentChange(row.person.values[POP_2011], row.person.values[POP_2022])
  const sum = (col: number) => rows.reduce((a, r) => a + r.person.values[col], 0)
  const sa = percentChange(sum(POP_2011), sum(POP_2022))
  const verb = own >= 0 ? 'grew' : 'fell'
  const ownText = `${formatDecimal(Math.abs(own))}%`
  const saText = `${formatDecimal(Math.abs(sa))}%`
  if (Math.abs(own - sa) < GROWTH_GAP_MIN) {
    facts.push(`Between Census 2011 and Census 2022 its population ${verb} by ${ownText}, about the same as South Africa as a whole (${saText}).`)
  } else {
    facts.push(
      `Between Census 2011 and Census 2022 its population ${verb} by ${ownText}, ${own > sa ? 'faster' : 'more slowly'} than South Africa as a whole (${saText}).`,
    )
  }

  // 3. The household service furthest from the national share.
  const h = p.stats.housing
  const services = [
    { said: 'lived in a formal dwelling', own: h.formal[1], sa: national('formal-dwellings') },
    { said: 'had a flush toilet', own: h.flushToilet[1], sa: national('flush-toilet') },
    { said: 'got water from a regional or local scheme', own: h.waterScheme[1], sa: national('water-scheme') },
    { said: 'cooked with electricity', own: h.electricityCooking[1], sa: national('cooking-electricity') },
  ].map((s) => ({ ...s, gap: s.own - s.sa }))
  const [widest] = [...services].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
  if (Math.abs(widest.gap) < SERVICE_GAP_MIN) {
    facts.push(`Its household services are close to the national figures: none of the ${services.length} shares on this page is more than ${SERVICE_GAP_MIN} pts away.`)
  } else {
    facts.push(
      `In 2022, ${formatPercent(widest.own)} of its households ${widest.said}, ${formatDecimal(Math.abs(widest.gap))} pts ${widest.gap > 0 ? 'above' : 'below'} the national ${formatPercent(widest.sa)}. Of the ${services.length} household shares on this page, that is the furthest from the national figure.`,
    )
  }

  // 4. Its largest and fastest-growing municipalities, for the links that follow.
  const code = getProvinceCodeFromSlug(p.id)
  const munis = code ? getMunicipalitiesByProvince(code) : []
  const largest = [...munis].sort((a, b) => b.population2022 - a.population2022)[0]
  const growth = (m: MunicipalityRecord) => percentChange(m.population2011, m.population2022)
  const fastest = [...munis].sort((a, b) => growth(b) - growth(a) || a.id.localeCompare(b.id))[0]

  return { facts, personPage: row.person.printedPage, largest, fastest, fastestGrowth: fastest ? growth(fastest) : undefined }
}
