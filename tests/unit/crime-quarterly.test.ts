/**
 * SAPS quarterly crime figures (January to March 2022 to 2026), released on
 * 22 May 2026, sit beside the annual 2023/24 figures and never replace them.
 */
import { describe, it, expect } from 'vitest'
import { getStatById, statistics } from '@/data/mock'
import { statDates } from '@/lib/stat-summary'
import crimeData from '@/data/datasets/crime.json'

const series = (id: string) => getStatById(id)!.series![0].data.map((p) => [p.label, p.value])

describe('quarterly crime series', () => {
  it('matches the SAPS fourth-quarter 2025/26 workbook, national rows', () => {
    expect(series('murder-q4')).toEqual([
      ['Jan-Mar 2022', 6083], ['Jan-Mar 2023', 6289], ['Jan-Mar 2024', 6536], ['Jan-Mar 2025', 5727], ['Jan-Mar 2026', 5181],
    ])
    expect(series('crime-contact-q4').at(-1)).toEqual(['Jan-Mar 2026', 154267])
    expect(series('crime-robbery-q4').at(-1)).toEqual(['Jan-Mar 2026', 26796])
    expect(getStatById('murder-q4')!.change).toBe(-9.5)
  })

  it('is shown with the 22 May 2026 release date and its own checked date', () => {
    for (const id of ['murder-q4', 'crime-contact-q4', 'crime-robbery-q4']) {
      expect(statDates(getStatById(id)!), id).toEqual({ releasedOn: '2026-05-22', checkedOn: '2026-10-28' })
      expect(getStatById(id)!.source.release, id).toContain('POLICE magazine special edition')
    }
    expect('pending_statistics' in crimeData._meta).toBe(false)
  })

  // SAPS Annual Report 2025/26, table "April to March: 2016/17 to 2025/26", page 133.
  it('matches the annual ten-year table in the SAPS Annual Report 2025/26', () => {
    const values = (id: string) => series(id).map(([, v]) => v)
    expect(series('murder-rate').map(([label]) => label)).toEqual([
      '2016/17', '2017/18', '2018/19', '2019/20', '2020/21', '2021/22', '2022/23', '2023/24', '2024/25', '2025/26',
    ])
    expect(values('murder-rate')).toEqual([19016, 20336, 21022, 21325, 19972, 25181, 27494, 27621, 24692, 23235])
    expect(values('crime-contact')).toEqual([608321, 601366, 617210, 621282, 535217, 607163, 654053, 678701, 655416, 631021])
    expect(values('crime-robbery')).toEqual([140956, 138364, 140032, 143990, 119841, 132788, 146125, 150317, 135840, 121210])
    expect(getStatById('murder-rate')!.change).toBe(-5.9)
    expect(getStatById('crime-contact')!.change).toBe(-3.7)
    expect(getStatById('crime-robbery')!.change).toBe(-10.8)
    expect(statistics.filter((s) => s.categoryId === 'crime')).toHaveLength(6)
  })

  it('labels the quarter and says it is not a full year', () => {
    for (const id of ['murder-q4', 'crime-contact-q4', 'crime-robbery-q4']) {
      const s = getStatById(id)!
      expect(s.title, id).toContain('January to March')
      expect(s.description, id).toMatch(/not a full year/)
    }
    expect(crimeData._meta.public_notes).toContain('cannot be compared with the annual totals')
  })
})
