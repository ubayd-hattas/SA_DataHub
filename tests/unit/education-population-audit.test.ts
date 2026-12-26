/**
 * Education and population values, pinned to the page each was read from on
 * 26 December 2026.
 */
import { describe, expect, it } from 'vitest'
import { getStatById, provinces } from '@/data/mock'
import { describeChange, formatStatistic } from '@/lib/stat-summary'

const points = (id: string) => Object.fromEntries(getStatById(id)!.series![0].data.map((p) => [p.label, p.value]))

describe('education', () => {
  it('has the matric pass rates from the 2021 NSC Examination Report, page 7, and the 2025 report, page 6', () => {
    expect(points('matric-pass-rate')).toEqual({
      2015: 70.7, 2016: 72.5, 2017: 75.1, 2018: 78.2, 2019: 81.3, 2020: 76.2,
      2021: 76.4, 2022: 80.1, 2023: 82.9, 2024: 87.3, 2025: 88.0,
    })
  })

  it('has the university head counts from Government Gazette 53729, Table 5', () => {
    expect(points('higher-education-enrolment')).toEqual({
      2018: 1085568, 2019: 1074912, 2020: 1094808, 2021: 1068046, 2022: 1077768, 2023: 1071715,
    })
    expect(getStatById('higher-education-enrolment')).toMatchObject({ change: -0.6, trend: 'down' })
    expect(describeChange(getStatById('higher-education-enrolment')!)?.text).toMatch(/^Down from 1\s077\s768 in 2022/)
    expect(formatStatistic(getStatById('higher-education-enrolment')!)).toMatch(/^1\s071\s715 students$/)
  })

  it('has functional literacy from P0301.4, page 46', () => {
    expect(getStatById('education-literacy')).toMatchObject({ rawValue: 85, change: 6.2, changeLabel: 'since Census 2011 (78.8%)' })
    expect(formatStatistic(getStatById('education-literacy')!)).toBe('85%')
  })
})

describe('population', () => {
  it('has the median age from P0301.4, pages x and 17', () => {
    expect(getStatById('population-median-age')).toMatchObject({ rawValue: 28, change: 3, changeLabel: 'from Census 2011 (25)' })
  })

  it('has no urban share for any province', () => {
    for (const p of provinces) expect(p.stats.population, p.id).not.toHaveProperty('urban')
  })
})
