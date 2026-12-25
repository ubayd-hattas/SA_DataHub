import type { CpiExplainer, SourcedFigure } from '@/lib/explainers'

/**
 * CPI explainer for November 2026.
 *
 * Every value below was read from Stats SA P0141 November 2026
 * (sources/releases/P0141November2026.pdf) on 2026-12-25. Page numbers are
 * the printed page numbers in the release. The release writes decimals with
 * a comma (5,4%); the site writes 5.4%.
 */

const CHECKED = '2026-12-25'
const REL = 'statssa-p0141-2026-11'

function fig(value: number, unit: SourcedFigure['unit'], location: string, sourceId = REL): SourcedFigure {
  return { value, unit, sourceId, location, checkedOn: CHECKED }
}

const TABLE_C = 'Table C, page 5'
const contribution = (group: string, oct: number, nov: number) => ({
  group,
  previous: fig(oct, 'pp', TABLE_C),
  current: fig(nov, 'pp', TABLE_C),
})

export const cpi202611: CpiExplainer = {
  slug: 'cpi-2026-11',
  kind: 'cpi',
  period: 'November 2026',
  previousPeriod: 'October 2026',
  title: 'Inflation in November 2026',
  summary:
    'Consumer prices were 5.4% higher in November 2026 than a year earlier, up from 5.2% in October and 4.5% in September. Transport added the most to the rate.',
  publishedOn: CHECKED,
  sources: [
    {
      id: REL,
      publisher: 'Statistics South Africa (Stats SA)',
      title: 'Consumer Price Index, November 2026',
      shortName: 'Stats SA P0141 November 2026',
      code: 'P0141',
      releasedOn: '2026-12-15',
      url: 'https://www.statssa.gov.za',
      file: 'P0141November2026.pdf',
    },
    {
      id: 'statssa-cpi-history',
      publisher: 'Statistics South Africa (Stats SA)',
      title: 'CPI headline index numbers and year-on-year rates (Tables B1 and B2)',
      shortName: 'the Stats SA CPI history file',
      releasedOn: '2026-12-15',
      releasedOnNote:
        'The history file has no release date. Its latest values are for November 2026, which Stats SA released on 15 December 2026.',
      file: 'CPIHistory.pdf',
    },
  ],
  headline: {
    annual: fig(5.4, '%', 'Key findings, page 2; Table A, page 3'),
    previousAnnual: fig(5.2, '%', 'Key findings, page 2'),
    monthly: fig(0.1, '%', 'Key findings, page 2; Table A, page 3'),
  },
  contributions: [
    contribution('Transport', 2.1, 2.1),
    contribution('Housing and utilities', 1.3, 1.3),
    contribution('Insurance and financial services', 0.6, 0.6),
    contribution('Restaurants and accommodation services', 0.3, 0.4),
    contribution('Food and non-alcoholic beverages', 0.3, 0.2),
    contribution('Alcoholic beverages and tobacco', 0.2, 0.2),
    contribution('Furnishings, household equipment and routine maintenance', 0.1, 0.1),
    contribution('Health', 0.1, 0.1),
    contribution('Information and communication', 0.1, 0.1),
    contribution('Recreation, sport and culture', 0.1, 0.1),
    contribution('Education services', 0.1, 0.1),
    contribution('Personal care and miscellaneous services', 0.1, 0.1),
    contribution('Residual', -0.2, 0),
  ],
  contributionsTotal: contribution('All items', 5.2, 5.4),
  detail: [
    { label: 'Transport prices, change over the year', figure: fig(15.6, '%', 'Table E, page 7') },
    { label: 'Fuel prices, change over the year', figure: fig(45.2, '%', 'Table E, page 7') },
    { label: 'Housing and utilities prices, change over the year', figure: fig(5.3, '%', 'Table E, page 6') },
    { label: 'Insurance and financial services prices, change over the year', figure: fig(5.3, '%', 'Table E, page 7') },
  ],
  quote: {
    text: 'Annual consumer price inflation was 5,4% in November 2026, up from 5,2% in October 2026.',
    sourceId: REL,
    location: 'Key findings, page 2',
    checkedOn: CHECKED,
  },
  examples: [
    {
      label: 'A typical basket of goods and services',
      amount: 1000,
      thenLabel: 'November 2025',
      nowLabel: 'November 2026',
      indexThen: fig(103.4, 'index', 'Table A, page 3 (all items, Dec 2024 = 100)'),
      indexNow: fig(109.0, 'index', 'Table A, page 3 (all items, Dec 2024 = 100)'),
      rate: fig(5.4, '%', 'Table A, page 3'),
    },
    {
      label: 'Transport costs',
      amount: 1000,
      thenLabel: 'November 2025',
      nowLabel: 'November 2026',
      indexThen: fig(100.3, 'index', 'Table E, page 7 (transport, Dec 2024 = 100)'),
      indexNow: fig(115.9, 'index', 'Table E, page 7 (transport, Dec 2024 = 100)'),
      rate: fig(15.6, '%', 'Table E, page 7'),
    },
  ],
  coverage: [
    {
      text: 'The headline rate measures prices in urban areas. Stats SA publishes a separate rate for rural areas.',
      figures: [{ label: 'Rural areas, change over the year', figure: fig(3.8, '%', 'Table A, page 3') }],
      sourceId: REL,
      location: 'Key findings, page 2; Table A, page 3 and footnote 1',
    },
    {
      text:
        'It is an average. Stats SA also publishes a rate for each of ten expenditure deciles, and the rate differs between them. The glossary gives each decile as a band of expenditure in rand. It does not say whose expenditure is measured or over what period; for full definitions it refers to Stats SA\'s sources and methods document.',
      figures: [
        { label: 'Decile 1, change over the year', figure: fig(3.6, '%', 'Table A, page 3') },
        { label: 'Decile 1, expenditure up to', figure: fig(35864, 'R', 'Glossary, page 9') },
        { label: 'Decile 10, change over the year', figure: fig(5.9, '%', 'Table A, page 3') },
        { label: 'Decile 10, expenditure from', figure: fig(307886, 'R', 'Glossary, page 9') },
      ],
      sourceId: REL,
      location: 'Table A, page 3; Glossary, page 9 and footnote 1',
    },
    {
      text: 'Not every item is priced every month. Some, such as rents, school fees and municipal charges, are surveyed quarterly or once a year.',
      sourceId: REL,
      location: 'Key findings note, page 2; Table F, page 8',
    },
    {
      text: 'It describes prices that have already been measured. It is not a forecast.',
      sourceId: REL,
      location: 'Glossary, page 9 (definition of the annual inflation rate)',
    },
  ],
  history: {
    sourceId: 'statssa-cpi-history',
    checkedOn: CHECKED,
    location: 'Table B1, page 1; Table B2, pages 2 and 3',
  },
  nextRelease: {
    period: 'December 2026',
    date: '2027-01-20',
    sourceId: REL,
    location: 'Cover page; General information, page 10',
  },
}
