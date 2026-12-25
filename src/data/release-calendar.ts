/**
 * Upcoming official releases that SA Data Hub covers.
 *
 * A date goes here only when a document SA Data Hub holds prints it (see
 * docs/RUNBOOK.md). When a release names only the month, `month` is set and
 * `date` is left out. Every entry says which document gave the date, where.
 */

export interface ReleaseSource {
  /** The document that announced the date. */
  document: string
  /** Where in the document. */
  location: string
  /** The date SA Data Hub read it. */
  checkedOn: string
}

export interface ScheduledRelease {
  id: string
  /** The release's own name, e.g. "Consumer Price Index". */
  title: string
  publisher: string
  /** Publication code, e.g. "P0141". */
  code?: string
  /** The period the release covers, e.g. "October 2026". */
  period: string
  /** ISO date, when announced. */
  date?: string
  /** "YYYY-MM", when only the month is announced. */
  month?: string
  source: ReleaseSource
  /** The page on SA Data Hub that will carry the figures. */
  href: string
}

const STATS_SA = 'Statistics South Africa (Stats SA)'
const CPI_NOV_2026: Omit<ReleaseSource, 'location'> = {
  document: 'Stats SA, Consumer Price Index November 2026 (P0141)',
  checkedOn: '2026-12-25',
}

const GDP_Q3_2026: Omit<ReleaseSource, 'location'> = {
  document: 'Stats SA, Gross domestic product, third quarter 2026 (P0441)',
  checkedOn: '2026-12-25',
}

export const RELEASE_CALENDAR: ScheduledRelease[] = [
  {
    id: 'fuel-2027-01',
    title: 'Fuel price adjustment (prices take effect)',
    publisher: 'Department of Mineral and Petroleum Resources (DMPR)',
    period: 'January 2027',
    date: '2027-01-06',
    source: {
      document: 'the DMPR Fuel Prices page, which says adjustments take effect on the first Wednesday of the month',
      location: 'applied to January 2027. The date is not confirmed',
      checkedOn: '2026-12-25',
    },
    href: '/fuel',
  },
  {
    id: 'cpi-2026-12',
    title: 'Consumer Price Index',
    publisher: STATS_SA,
    code: 'P0141',
    period: 'December 2026',
    date: '2027-01-20',
    source: { ...CPI_NOV_2026, location: 'page 10, "Forthcoming issues"' },
    href: '/category/inflation',
  },
  {
    id: 'mpc-2027-01',
    title: 'Monetary Policy Committee decision (repo rate)',
    publisher: 'South African Reserve Bank (SARB)',
    period: 'January 2027',
    date: '2027-01-28',
    source: {
      document: 'the SARB Monetary Policy Committee statement of 19 November 2026',
      location: 'last page',
      checkedOn: '2026-12-25',
    },
    href: '/category/inflation',
  },
  {
    id: 'qlfs-2026-q4',
    title: 'Quarterly Labour Force Survey',
    publisher: STATS_SA,
    code: 'P0211',
    period: 'Q4 2026',
    month: '2027-02',
    source: {
      document: 'Stats SA, Quarterly Labour Force Survey Q3 2026 (P0211)',
      location: 'cover page',
      checkedOn: '2026-12-25',
    },
    href: '/category/unemployment',
  },
  {
    id: 'cpi-2027-01',
    title: 'Consumer Price Index',
    publisher: STATS_SA,
    code: 'P0141',
    period: 'January 2027',
    date: '2027-02-17',
    source: { ...CPI_NOV_2026, location: 'page 10, "Forthcoming issues"' },
    href: '/category/inflation',
  },
  {
    id: 'gdp-2026-q4',
    title: 'Gross domestic product',
    publisher: STATS_SA,
    code: 'P0441',
    period: 'Q4 2026',
    date: '2027-03-09',
    source: { ...GDP_Q3_2026, location: 'general information page, "Forthcoming issues"' },
    href: '/category/gdp',
  },
  {
    id: 'cpi-2027-02',
    title: 'Consumer Price Index',
    publisher: STATS_SA,
    code: 'P0141',
    period: 'February 2027',
    date: '2027-03-24',
    source: { ...CPI_NOV_2026, location: 'page 10, "Forthcoming issues"' },
    href: '/category/inflation',
  },
  {
    id: 'mye-2027',
    title: 'Mid-year population estimates',
    publisher: STATS_SA,
    code: 'P0302',
    period: '2027',
    date: '2027-07-31',
    source: {
      document: 'Stats SA, Mid-year population estimates 2026 (P0302)',
      location: 'page ii, "Forthcoming issue"',
      checkedOn: '2026-11-07',
    },
    href: '/category/population',
  },
]

export interface UnscheduledRelease {
  title: string
  publisher: string
  code: string
  period: string
  /** Why no date is shown. */
  reason: string
  href: string
}

/** Releases SA Data Hub covers whose next date is not printed in any document it holds. Empty when every one is dated. */
export const UNSCHEDULED_RELEASES: UnscheduledRelease[] = []

/** Sort key: the date, or the first of the month when only the month is known. */
export function releaseSortKey(r: Pick<ScheduledRelease, 'date' | 'month'>): string {
  return r.date ?? `${r.month}-01`
}

export function sortedReleases(releases: ScheduledRelease[] = RELEASE_CALENDAR): ScheduledRelease[] {
  return [...releases].sort((a, b) => releaseSortKey(a).localeCompare(releaseSortKey(b)) || a.id.localeCompare(b.id))
}
