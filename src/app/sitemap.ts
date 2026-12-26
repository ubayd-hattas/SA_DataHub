import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/seo'
import { categories, getAllMunicipalities, getProvinceData, statistics } from '@/data/mock'
import provincesData from '@/data/datasets/provinces.json'
import { STORIES } from '@/data/stories'
import { EXPLAINERS } from '@/data/explainers'
import { ANSWERS, ANSWERS_PATH } from '@/data/answers'
import { fuelCheckedOn } from '@/lib/fuel'
import { FUEL_PATH } from '@/lib/fuel-page'
import { FUEL_HISTORY_PATH } from '@/lib/fuel-history'
import { allSeries, SERIES_PATH, seriesHref } from '@/lib/series'
import { pageLastModified } from '@/lib/sitemap-dates'

/** Static routes with approximate change frequency for sitemap hints. */
const STATIC_ROUTES: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[0]['changeFrequency']; lastModified: Date }[] = [
  // New inflation, jobs, GDP, repo rate and fuel figures on 25 Dec 2026.
  { path: '/',              priority: 1,   changeFrequency: 'weekly',  lastModified: new Date('2026-12-25') },
  // Only the canonical URL; ?product=&zone= variants are not listed.
  { path: '/api', priority: 0.5, changeFrequency: 'monthly', lastModified: new Date('2026-11-19') },
  { path: FUEL_PATH, priority: 0.9, changeFrequency: 'monthly', lastModified: new Date(fuelCheckedOn()) },
  { path: FUEL_HISTORY_PATH, priority: 0.8, changeFrequency: 'monthly', lastModified: new Date(fuelCheckedOn()) },
  { path: '/municipalities', priority: 0.9, changeFrequency: 'monthly', lastModified: new Date('2026-12-26') },
  // Only the canonical URL; ?layer=&place= variants are not listed.
  { path: '/map', priority: 0.9, changeFrequency: 'monthly', lastModified: new Date('2026-12-22') },
  { path: '/provinces',    priority: 0.9, changeFrequency: 'monthly', lastModified: new Date(provincesData._meta.last_verified) },
  { path: '/insights',     priority: 0.8, changeFrequency: 'weekly',  lastModified: new Date('2026-12-25') },
  { path: '/insights/census-2011-to-2022', priority: 0.8, changeFrequency: 'monthly', lastModified: new Date('2026-10-28') },
  { path: '/elections-2026', priority: 0.9, changeFrequency: 'weekly', lastModified: new Date('2026-11-07') },
  { path: '/calendar', priority: 0.8, changeFrequency: 'weekly', lastModified: new Date('2026-12-25') },
  { path: '/support', priority: 0.4, changeFrequency: 'yearly', lastModified: new Date('2026-11-08') },
  { path: '/how-it-works', priority: 0.6, changeFrequency: 'monthly', lastModified: new Date('2026-12-22') },
  { path: '/glossary', priority: 0.7, changeFrequency: 'monthly', lastModified: new Date('2026-11-09') },
  { path: '/why-numbers-differ', priority: 0.8, changeFrequency: 'monthly', lastModified: new Date('2026-12-25') },
  { path: '/downloads',    priority: 0.8, changeFrequency: 'weekly',  lastModified: new Date('2026-12-25') },
  { path: '/methodology',  priority: 0.7, changeFrequency: 'monthly', lastModified: new Date('2026-12-25') },
  { path: '/about',        priority: 0.6, changeFrequency: 'monthly', lastModified: new Date('2026-07-29') },
  { path: '/updates',      priority: 0.7, changeFrequency: 'weekly',  lastModified: new Date('2026-12-25') },
  { path: '/changelog',    priority: 0.5, changeFrequency: 'monthly', lastModified: new Date('2026-04-01') },
  // Only the canonical URL; ?year=&amount= variants are not listed.
  { path: '/tools/money-value', priority: 0.7, changeFrequency: 'monthly', lastModified: new Date('2026-12-25') },
  // Only the canonical URL; ?places= variants are not listed.
  { path: '/tools/compare', priority: 0.7, changeFrequency: 'monthly', lastModified: new Date('2026-10-28') },
]

/**
 * lastModified must reflect real content changes, not the build time: stamping
 * every URL with `new Date()` makes the whole sitemap look freshly modified on
 * each deploy, which teaches crawlers to ignore the field.
 */
const FALLBACK_LAST_MODIFIED = new Date('2026-10-19')

function latestDate(values: (string | undefined)[], fallback: Date): Date {
  const times = values
    .map((v) => (v ? new Date(v).getTime() : NaN))
    .filter((t) => Number.isFinite(t))
  return times.length ? new Date(Math.max(...times)) : fallback
}

export default function sitemap(): MetadataRoute.Sitemap {
  const provinceLastModified = pageLastModified('province', [provincesData._meta.last_verified])

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map(({ path, priority, changeFrequency, lastModified }) => ({
    url: `${SITE_URL}${path}`,
    lastModified,
    changeFrequency,
    priority,
  }))

  const categoryEntries: MetadataRoute.Sitemap = categories.map((c) => ({
    url: `${SITE_URL}/category/${c.id}`,
    lastModified: pageLastModified(
      'category',
      statistics.filter((st) => st.categoryId === c.id).flatMap((st) => [st.lastUpdated, st.checkedOn]),
    ),
    changeFrequency: 'weekly',
    priority: 0.85,
  }))

  const provinceEntries: MetadataRoute.Sitemap = getProvinceData().map(({ id }) => ({
    url: `${SITE_URL}/provinces/${id}`,
    lastModified: provinceLastModified,
    changeFrequency: 'monthly',
    priority: 0.75,
  }))

  const answerEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}${ANSWERS_PATH}`, lastModified: pageLastModified('answer', ANSWERS.flatMap((a) => a.sources.map((s) => s.checkedOn))), changeFrequency: 'monthly', priority: 0.7 },
    ...ANSWERS.map((a) => ({
      url: `${SITE_URL}${ANSWERS_PATH}/${a.slug}`,
      lastModified: pageLastModified('answer', a.sources.map((s) => s.checkedOn)),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ]

  const storyEntries: MetadataRoute.Sitemap = STORIES.map((s) => ({
    url: `${SITE_URL}/insights/${s.slug}`,
    lastModified: pageLastModified('insight', [s.lastUpdated]),
    changeFrequency: 'monthly',
    priority: 0.7,
  }))

  const explainerEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/explainers`,
      lastModified: latestDate(EXPLAINERS.map((e) => e.publishedOn), FALLBACK_LAST_MODIFIED),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    ...EXPLAINERS.map((e) => ({
      url: `${SITE_URL}/explainers/${e.slug}`,
      lastModified: new Date(e.publishedOn),
      changeFrequency: 'yearly' as const,
      priority: 0.75,
    })),
  ]

  const seriesEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}${SERIES_PATH}`,
      lastModified: pageLastModified('series', allSeries().flatMap((st) => [st.lastUpdated, st.checkedOn])),
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    ...allSeries().map((st) => ({
      url: `${SITE_URL}${seriesHref(st.id)}`,
      lastModified: pageLastModified('series', [st.lastUpdated, st.checkedOn]),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ]

  const municipalityEntries: MetadataRoute.Sitemap = getAllMunicipalities().map((m) => ({
    url: `${SITE_URL}/municipalities/${m.id}`,
    lastModified: pageLastModified('municipality', [m.lastUpdated]),
    changeFrequency: 'yearly',
    priority: 0.6,
  }))

  return [
    ...staticEntries,
    ...categoryEntries,
    ...provinceEntries,
    ...explainerEntries,
    ...storyEntries,
    ...answerEntries,
    ...seriesEntries,
    ...municipalityEntries,
  ]
}
