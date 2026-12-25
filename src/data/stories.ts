/**
 * src/data/stories.ts
 *
 * SA Data Hub — Insights Hub story content.
 *
 * Stories are long-form narratives that explain what the data means.
 * They are authored manually and updated when major data releases warrant it.
 *
 * To add a story:
 *   1. Add a Story object to the STORIES array below.
 *   2. Reference Statistic IDs in relatedStatIds and section.statCallouts.
 *   3. The story is automatically indexed by the search engine.
 */

import { Story } from '@/types'

export const STORIES: Story[] = [
  // ── Story 1: Unemployment ──────────────────────────────────────────────────
  {
    slug: 'south-africa-unemployment-crisis',
    title: 'Unemployment in South Africa: what the latest survey shows',
    subtitle: 'A third of the labour force had no work from July to September 2026. The official figures, by measure and age.',
    category: 'unemployment',
    categoryLabel: 'Unemployment',
    readingTimeMinutes: 4,
    publishedDate: '2026-01-15',
    lastUpdated: '2026-12-25',
    featured: true,
    coverEmoji: '📉',
    summary: 'The official unemployment rate was 33.7% from July to September 2026, or 8.6 million people. For people aged 15 to 24 it was 63.6%. The figures here are from Stats SA\'s Quarterly Labour Force Survey.',
    relatedStatIds: ['unemployment-national', 'youth-unemployment-narrow', 'lfpr-overall'],
    relatedSlugs: ['inflation-what-it-means', 'gdp-growth-slowdown'],
    tags: ['unemployment', 'labour market', 'youth', 'QLFS'],
    dataAsOf: { note: 'The figures here are from the labour force survey for July to September 2026 (Q3), released on 10 November 2026.', topicPath: '/category/unemployment', topicLabel: 'Unemployment' },
    sections: [
      {
        id: 'scale',
        heading: 'One in three in the labour force',
        body: 'Stats SA\'s Quarterly Labour Force Survey for July to September 2026 put the official unemployment rate at 33.7%, up from 33.6% in the second quarter and 31.9% a year earlier. That is 8 578 000 unemployed people in a labour force of 25 418 000 (Table A, page 1).\n\nStats SA gives the reason in one sentence: "An increase in employment and unemployment resulted in an increase of 0,1 of a percentage point in the unemployment rate to 33,7% in the third quarter of 2026." (Highlights of the results, page 2)',
        statCallouts: ['unemployment-national'],
        highlight: '8 578 000 people were unemployed from July to September 2026.',
      },
      {
        id: 'wider-measures',
        heading: 'The wider measures',
        body: 'The official rate only counts people who looked for work and could start. Adding the 4 640 000 people in the potential labour force, who want work but did not look or could not start yet, gives the LU3 rate: 44.0% (Table E, page 7). Among them were 3 735 000 discouraged job-seekers, people who stopped looking because they believe there is no work for them (Table A, page 1).\n\nStats SA publishes four of these rates and says they should be read together. The page on why the numbers disagree sets them side by side.',
        highlight: 'With the potential labour force included, the rate was 44.0%.',
      },
      {
        id: 'youth',
        heading: 'Young people',
        body: 'For people aged 15 to 24, the unemployment rate was 63.6%, up from 62.8% in the second quarter (Table 2.2, page 26). For ages 15 to 34 it was 47.3%, which SA Data Hub calculated from the 15 to 24 and 25 to 34 rows of the same table (pages 26 and 27).\n\nA second measure looks beyond the labour force: the share of young people not in employment, education or training. It was 35.7% of people aged 15 to 24, against 33.9% a year earlier (section 4.2, page 8, and Table 7b, page 82).',
        statCallouts: ['youth-unemployment-narrow'],
        highlight: 'For people aged 15 to 24, the rate was 63.6%.',
      },
      {
        id: 'provinces',
        heading: 'Provinces',
        body: 'The official rate ranged from 19.4% in the Western Cape to 44.3% in the Eastern Cape (Table E, page 7). The Northern Cape (30.0%), Limpopo (30.2%) and KwaZulu-Natal (33.3%) were also below the national 33.7%. Gauteng (35.7%), Mpumalanga (37.8%), North West (38.1%) and the Free State (39.1%) were above it.\n\nThe largest change in the quarter was in the Eastern Cape, down 3.2 percentage points. The Free State rose the most, by 1.8 points.',
      },
      {
        id: 'jobs',
        heading: 'Jobs',
        body: 'The number of employed people rose by 101 000 in the quarter, to 16 840 000 (Table A, page 1). Compared with a year earlier, the working-age population grew by 478 000 while employment fell by 215 000 (Table A, page 1).',
        statCallouts: ['lfpr-overall'],
      },
    ],
  },

  // ── Story 2: Inflation ─────────────────────────────────────────────────────
  {
    slug: 'inflation-what-it-means',
    title: 'Inflation in South Africa: what the numbers mean',
    subtitle: 'Consumer prices rose 5.4% in the year to November 2026, after the lowest yearly average in 21 years in 2025.',
    category: 'inflation',
    categoryLabel: 'Inflation and prices',
    readingTimeMinutes: 4,
    publishedDate: '2026-02-10',
    lastUpdated: '2026-12-25',
    featured: true,
    coverEmoji: '🛒',
    summary: 'Inflation averaged 3.2% in 2025, the lowest since 2004. By November 2026 it was 5.4%, with fuel the biggest single push. Food and non-alcoholic beverages rose only 1.3%. Every figure here names its source.',
    relatedStatIds: ['cpi-headline', 'food-inflation', 'repo-rate-sarb', 'annual-cpi-avg'],
    relatedSlugs: ['south-africa-unemployment-crisis', 'gdp-growth-slowdown'],
    tags: ['inflation', 'CPI', 'SARB', 'interest rates', 'food prices'],
    dataAsOf: { note: 'Monthly figures here run to November 2026, released on 15 December 2026.', topicPath: '/category/inflation', topicLabel: 'Inflation and prices' },
    sections: [
      {
        id: 'what-is-cpi',
        heading: 'What CPI measures',
        body: 'The Consumer Price Index (CPI) follows the prices of a fixed basket of goods and services in urban areas. In the November 2026 release, housing and utilities make up 24.1% of the basket, food and non-alcoholic beverages 18.2%, transport 13.9% and insurance and financial services 10.4% (Table E, pages 6 and 7).\n\nThe headline rate is an average, and Stats SA also publishes it by how much people spend. For the lowest of its ten spending groups, prices rose 3.6% in the year to November 2026. For the highest group they rose 5.9% (Table A, page 3).',
        highlight: 'Prices rose 3.6% for the lowest-spending tenth and 5.9% for the highest.',
      },
      {
        id: '2025-story',
        heading: '2025 was a low-inflation year',
        body: 'Average inflation for the whole of 2025 was 3.2%, down from 4.4% in 2024. It was the lowest yearly average since 2004, when it was 1.4%. In 2022 it was 6.9% (Stats SA CPI history, Table B2).\n\nLower inflation does not mean lower prices. In 2025 prices went on rising, but more slowly.',
        statCallouts: ['annual-cpi-avg'],
        highlight: 'Lower inflation means prices are rising more slowly. It does not mean prices have fallen.',
      },
      {
        id: 'mid-2026-rebound',
        heading: 'Inflation in 2026: fuel pushed it past 5%',
        body: 'Inflation was 3.0% in February 2026. It reached 5.0% in June, eased to 4.3% in July, then rose to 5.2% in October and 5.4% in November. That is the highest rate since February 2024, when it was 5.6%.\n\nThe Reserve Bank said on 19 November that inflation above 5% was mainly because of fuel costs. In November, fuel prices were 45.2% higher than a year earlier, and transport as a whole added 2.1 of the 5.4 percentage points. Housing and utilities added 1.3 points (Table C, page 5; Table E, pages 6 and 7).\n\nPetrol 95 inland fell by R3.52 a litre on 2 December (Department of Mineral and Petroleum Resources). That cut is not in the November figure.',
        statCallouts: ['cpi-headline'],
        highlight: 'Fuel prices were 45.2% higher in November 2026 than a year earlier.',
      },
      {
        id: 'food-prices',
        heading: 'Food prices are rising slowly',
        body: 'Food and non-alcoholic beverages cost 1.3% more in November 2026 than a year earlier. Meat was 0.1% cheaper and cereal products 0.8% cheaper (Table E, page 6). Food added 0.2 percentage points to the headline rate.',
        statCallouts: ['food-inflation'],
      },
      {
        id: 'interest-rates',
        heading: 'What the Reserve Bank did',
        body: 'The South African Reserve Bank aims for inflation of 3%. It raised the repo rate to 7.00% in May 2026 and to 7.25% in September.\n\nOn 19 November it left the rate at 7.25%. Four members of the Monetary Policy Committee wanted no change and three wanted a rise of 0.25 percentage points. The next statement is due on 28 January 2027.',
        statCallouts: ['repo-rate-sarb'],
      },
    ],
  },

  // ── Story 3: GDP ────────────────────────────────────────────────────────────
  {
    slug: 'gdp-growth-slowdown',
    title: 'GDP growth in South Africa: what the latest figures show',
    subtitle: 'The economy grew 0.4% in the third quarter of 2026 and 0.9% in the whole of 2025. Which industries grew, and why the older numbers changed.',
    category: 'economy',
    categoryLabel: 'GDP and economy',
    readingTimeMinutes: 4,
    publishedDate: '2026-03-15',
    lastUpdated: '2026-12-25',
    featured: false,
    coverEmoji: '📊',
    summary: 'South Africa\'s GDP grew 0.4% from July to September 2026, after shrinking 0.1% in the quarter before. In 2025 it grew 0.9%. The GDP figures are from the series Stats SA rebased to 2022 prices and published on 1 December 2026.',
    relatedStatIds: ['gdp-growth', 'gdp-annual-growth', 'gdp-nominal', 'gdp-per-capita'],
    relatedSlugs: ['south-africa-unemployment-crisis', 'inflation-what-it-means'],
    tags: ['GDP', 'economic growth', 'Stats SA'],
    dataAsOf: { note: 'The GDP figures here are from Stats SA\'s release for the third quarter of 2026, published on 1 December 2026. The population figures are from its mid-year estimates for 2026.', topicPath: '/category/gdp', topicLabel: 'GDP and economy' },
    sections: [
      {
        id: 'recent-gdp',
        heading: 'The third quarter of 2026',
        body: 'Real GDP, which takes out price changes, grew 0.4% from the second quarter to the third. In the second quarter it had shrunk by 0.1% (Key findings, page 2; Table 2, page 9).\n\nFinance, real estate and business services grew 1.1% and added 0.3 percentage points, the most of any industry. Trade grew 2.0%, agriculture 2.9%, manufacturing 1.0% and personal services 0.9%.\n\nMining went the other way. It shrank 5.9% and took 0.4 percentage points off growth, after shrinking 2.8% in the second quarter. Construction, down 0.8%, and transport, down 0.6%, also shrank.',
        statCallouts: ['gdp-growth'],
        highlight: 'Mining shrank 5.9% in the quarter and took 0.4 percentage points off growth.',
      },
      {
        id: 'the-year',
        heading: 'The year 2025',
        body: 'Over the whole of 2025, GDP grew 0.9%, after 0.5% in 2024 and 0.6% in 2023. Agriculture grew 16.6%, following falls in 2023 and 2024. Finance, real estate and business services grew 2.0%.\n\nManufacturing shrank 1.5%, its second yearly fall in a row, and construction shrank 4.8% (Stats SA GDP time series, annual growth at constant 2022 prices).',
        statCallouts: ['gdp-annual-growth'],
      },
      {
        id: 'per-person',
        heading: 'Growth and population',
        body: 'The population is growing too. Stats SA\'s mid-year estimates put it at 63 522 380 in 2026, 759 980 more than in 2025, or about 1.2%. When the economy grows more slowly than the population, output per person falls.\n\nAt current prices, GDP was R8.04 trillion in 2025. Divided by the number of people, that is about R128 200 each. SA Data Hub worked that out; Stats SA does not publish it in this release, and it is an average for the economy, not a wage.',
        statCallouts: ['gdp-nominal'],
      },
      {
        id: 'why-the-numbers-changed',
        heading: 'Why older GDP numbers are different',
        body: 'Stats SA now measures real GDP in 2022 prices instead of 2015 prices, and it revised earlier years at the same time. Growth in 2025 is now 0.9%; SA Data Hub showed 1.1% before the change. The second quarter of 2026 went from a fall of 0.2% to a fall of 0.1%.\n\nSA Data Hub replaced its whole GDP series on 25 December 2026, so every point on the GDP page comes from the same release.',
        highlight: 'A GDP figure from before the rebasing cannot be compared with one from after.',
      },
    ],
  },

  // ── Story 4: Crime ─────────────────────────────────────────────────────────
  {
    slug: 'understanding-crime-statistics',
    title: 'Understanding South Africa\'s crime statistics',
    subtitle: 'What the SAPS annual figures show for April 2025 to March 2026, and what they leave out.',
    category: 'crime',
    categoryLabel: 'Crime',
    readingTimeMinutes: 4,
    publishedDate: '2025-11-01',
    lastUpdated: '2026-12-25',
    featured: false,
    coverEmoji: '🔍',
    summary: 'SAPS recorded 23 235 murders from April 2025 to March 2026, down 5.9% from the year before. These are crimes reported to the police. This story gives the ten-year figures and explains why the same report prints two different totals.',
    relatedStatIds: ['murder-rate', 'crime-contact', 'crime-robbery'],
    relatedSlugs: ['south-africa-unemployment-crisis'],
    tags: ['crime', 'SAPS', 'murder', 'contact crime'],
    dataAsOf: { note: 'This story uses the ten-year table in the SAPS Annual Report 2025/26. We corrected it on 25 December 2026: earlier versions gave annual figures that did not match SAPS.', topicPath: '/category/crime', topicLabel: 'Crime' },
    sections: [
      {
        id: 'what-saps-publishes',
        heading: 'What the figures count',
        body: 'The South African Police Service (SAPS) counts crimes from April to March and prints the totals in its annual report. The figures cover crimes reported to the police. A crime nobody reports is not in them, so a change can come from more or less reporting as well as from more or less crime.\n\nSAPS also publishes figures for each quarter. Our crime page shows January to March for five years. One quarter cannot be compared with a full year.',
        highlight: 'Crime statistics count crimes reported to the police, not all crimes committed.',
      },
      {
        id: 'murder',
        heading: 'Murder',
        body: 'SAPS recorded 23 235 murders in 2025/26. That is 1 457 fewer than the 24 692 of 2024/25, a fall of 5.9%.\n\nThe number rose from 19 016 in 2016/17 to 21 325 in 2019/20, dipped to 19 972 in 2020/21, then climbed to 27 621 in 2023/24, the highest of the ten years in the table. It has fallen in both years since, but is still above every year from 2016/17 to 2020/21 (Annual Report 2025/26, page 133).',
        statCallouts: ['murder-rate'],
        highlight: '23 235 murders in 2025/26, down from 27 621 two years earlier.',
      },
      {
        id: 'contact-crime',
        heading: 'Contact crime and robbery',
        body: 'Contact crimes are crimes against the person: murder, sexual offences, attempted murder, two kinds of assault, common robbery and robbery with aggravating circumstances. The total was 631 021 in 2025/26, down 3.7% from 655 416.\n\nRobbery with aggravating circumstances fell further, by 10.8%, from 135 840 to 121 210. Two of the categories rose: attempted murder by 3.6%, to 28 630, and sexual offences by 0.4%, to 51 233 (page 133).',
        statCallouts: ['crime-contact', 'crime-robbery'],
      },
      {
        id: 'two-counts',
        heading: 'Two totals in one report',
        body: 'The 2025/26 report gives a second set of figures two pages earlier. On page 131 it counts 23 171 murders, down 9.4% from 25 573, and 630 259 contact crimes, down 5.2% from 664 758.\n\nThe two sets agree closely for 2025/26 but not for 2024/25, which is why the changes look different. On page 131, attempted murder and sexual offences both fell, by 0.5% and 2.6%, while the ten-year table shows them rising. We use the ten-year table on page 133 because it gives every year on one basis, and its earlier years match the same table in the 2023/24 and 2024/25 annual reports.',
        highlight: 'The same report puts the fall in murders at 5.9% in one table and 9.4% in another.',
      },
    ],
  },

  // ── Story 5: Education ─────────────────────────────────────────────────────
  {
    slug: 'matric-results-2025',
    title: 'Matric 2025: 88.0% passed, and 345 857 qualified for a degree',
    subtitle: 'What the Department of Basic Education\'s 2025 report shows about passes, provinces and mathematics.',
    category: 'education',
    categoryLabel: 'Education',
    readingTimeMinutes: 4,
    publishedDate: '2026-11-07',
    lastUpdated: '2026-11-07',
    featured: false,
    coverEmoji: '🎓',
    summary: '746 110 full-time candidates wrote the 2025 National Senior Certificate and 87.98% passed, up from 87.26% in 2024. KwaZulu-Natal had the highest provincial pass rate. Fewer candidates reached 30% in Mathematics than in 2024.',
    relatedStatIds: ['matric-pass-rate', 'higher-education-enrolment'],
    relatedSlugs: ['south-africa-unemployment-crisis'],
    tags: ['education', 'matric', 'DBE', 'NSC', 'provinces', 'mathematics'],
    dataAsOf: { note: "This story is about the November 2025 NSC exams, from the Department of Basic Education's 2025 NSC Examination Report. The 2026 results are due in January 2027.", topicPath: '/category/education', topicLabel: 'Education' },
    sections: [
      {
        id: 'the-result',
        heading: 'What the 88.0% counts',
        body: '901 790 candidates registered for the November 2025 exams: 764 014 full-time and 137 776 part-time. The pass rate is worked out on the full-time candidates who wrote, 746 110 of them.\n\nThe Department of Basic Education (DBE) reports that 656 415 passed, a rate of 87.98%, up from 87.26% in 2024 (2025 NSC Examination Report, Executive summary and Table 1, page 6). Its chart of earlier years puts the rate at 81.3% in 2019 and 76.2% in 2020 (Figure 1, page 6).',
        statCallouts: ['matric-pass-rate'],
        highlight: '87.98% of the 746 110 full-time candidates who wrote passed.',
      },
      {
        id: 'pass-types',
        heading: 'Which kind of pass',
        body: 'A pass comes in levels. The highest, a Bachelor pass, is the minimum for admission to a university degree. In 2025, 345 857 candidates achieved one, 46.4% of those who wrote. The DBE says this is the most since 1996, when the first national exam was written (page 7).\n\nAnother 209 292 (28.1%) achieved a Diploma pass and 100 729 (13.5%) a Higher Certificate pass (Table 2, page 8).',
        highlight: '345 857 Bachelor passes, 46.4% of those who wrote.',
      },
      {
        id: 'provinces',
        heading: 'Provinces',
        body: 'KwaZulu-Natal had the highest pass rate, 90.60%, and the highest share of Bachelor passes, 52.0%. Free State (89.17%) and Gauteng (89.00%) came next. Eastern Cape had the lowest pass rate, 84.17%, and Northern Cape the lowest share of Bachelor passes, 39.3% (Table 2, page 8).\n\nThe other provinces: North West 88.49%, Western Cape 88.14%, Northern Cape 87.77%, Mpumalanga 86.55% and Limpopo 86.15%.',
      },
      {
        id: 'mathematics',
        heading: 'Mathematics went the other way',
        body: 'The report lists ten high-enrolment subjects. In seven, a higher share of candidates reached 30% than in 2024. Mathematics fell: 64.0% of the 254 415 who wrote it reached 30%, down from 69.1% in 2024. Accounting (77.9%, from 81.2%) and Agricultural Science (81.2%, from 86.9%) also fell (Table 3, page 8).\n\nNearly twice as many candidates wrote Mathematical Literacy (477 160) as Mathematics, and 86.2% of them reached 30%.',
        highlight: 'Mathematics: 64.0% reached 30% in 2025, down from 69.1% in 2024.',
      },
      {
        id: 'two-totals',
        heading: 'A note on the totals',
        body: 'The report gives two slightly different national totals. The executive summary and Table 1 give 656 415 passes (87.98%). Table 2, which breaks passes down by type, gives 656 221 (87.95%), and its provincial rows add up to that figure. The provincial numbers in this story are from Table 2. The headline rate is the 87.98% the DBE announced.',
      },
    ],
  },
]

export function getStoryBySlug(slug: string): Story | undefined {
  return STORIES.find((s) => s.slug === slug)
}

export function getFeaturedStories(): Story[] {
  return STORIES.filter((s) => s.featured)
}

export function getStoriesByCategory(category: string): Story[] {
  return STORIES.filter((s) => s.category === category || category === 'all')
}

export function getRelatedStories(slug: string): Story[] {
  const story = getStoryBySlug(slug)
  if (!story?.relatedSlugs) return []
  return story.relatedSlugs
    .map((s) => getStoryBySlug(s))
    .filter((s): s is Story => s !== undefined)
}
