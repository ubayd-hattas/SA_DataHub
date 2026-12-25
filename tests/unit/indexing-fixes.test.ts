/**
 * Fixes for the Search Console indexing report of 14 December 2026: sitemap
 * dates that move with template changes, a data-driven lead on municipality
 * and province pages, related series, homepage links to the most-searched
 * series, and a self canonical on every indexable page.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Metadata } from 'next'
import { renderToStaticMarkup } from 'react-dom/server'
import sitemap from '@/app/sitemap'
import { SITE_URL } from '@/lib/seo'
import { getAllMunicipalities, getMunicipalityByCode, getProvinceData } from '@/data/mock'
import { STORIES } from '@/data/stories'
import { comparisonSummary, municipalityStandout } from '@/lib/municipality-profile'
import { provinceStandout } from '@/lib/province-profile'
import { pageLastModified, TEMPLATE_CHANGED_ON } from '@/lib/sitemap-dates'
import { allSeries, relatedSeries, seriesHref } from '@/lib/series'
import { getPopularSeries } from '@/lib/headline-numbers'

// Client components ask for the router and the address, which a plain render does not have.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error('notFound')
  },
}))

const EM_DASH = '\u2014'
const all = getAllMunicipalities()
const byCode = (code: string) => getMunicipalityByCode(code)!

describe('sitemap dates', () => {
  const entries = sitemap()
  const at = (path: string) => new Date(entries.find((e) => e.url === `${SITE_URL}${path}`)!.lastModified as Date)

  it('takes the later of the data date and the template date', () => {
    expect(pageLastModified('municipality', ['2026-06-04']).toISOString().slice(0, 10)).toBe(TEMPLATE_CHANGED_ON.municipality)
    expect(pageLastModified('answer', ['2027-01-05']).toISOString().slice(0, 10)).toBe('2027-01-05')
    expect(pageLastModified('insight', [undefined, 'not a date']).toISOString().slice(0, 10)).toBe(TEMPLATE_CHANGED_ON.insight)
  })

  it('dates no municipality page before the municipality template change', () => {
    const template = new Date(TEMPLATE_CHANGED_ON.municipality).getTime()
    for (const m of all) expect(at(`/municipalities/${m.id}`).getTime(), m.id).toBeGreaterThanOrEqual(template)
  })

  it('dates province, series, answer and story pages no earlier than their templates', () => {
    for (const p of getProvinceData()) expect(at(`/provinces/${p.id}`).getTime()).toBeGreaterThanOrEqual(new Date(TEMPLATE_CHANGED_ON.province).getTime())
    for (const s of allSeries()) expect(at(seriesHref(s.id)).getTime()).toBeGreaterThanOrEqual(new Date(TEMPLATE_CHANGED_ON.series).getTime())
    expect(at('/answers').getTime()).toBeGreaterThanOrEqual(new Date(TEMPLATE_CHANGED_ON.answer).getTime())
    // An answer takes the date its own sources were checked, so a CPI update does not re-date the census answers.
    expect(at('/answers/what-is-the-inflation-rate-in-south-africa').toISOString().slice(0, 10)).toBe('2026-12-25')
    expect(at('/answers/how-many-households-are-there-in-south-africa').toISOString().slice(0, 10)).toBe(TEMPLATE_CHANGED_ON.answer)
    for (const s of STORIES) {
      const expected = Math.max(new Date(s.lastUpdated).getTime(), new Date(TEMPLATE_CHANGED_ON.insight).getTime())
      expect(at(`/insights/${s.slug}`).getTime(), s.slug).toBe(expected)
    }
  })

  it('does not give every URL the same date', () => {
    const days = new Set(entries.map((e) => new Date(e.lastModified as Date).toISOString().slice(0, 10)))
    expect(days.size).toBeGreaterThan(5)
  })
})

describe('what stands out on a municipality page', () => {
  it('gives every municipality three clean sentences', () => {
    for (const m of all) {
      const { facts } = municipalityStandout(m)
      expect(facts, m.id).toHaveLength(3)
      for (const f of facts) {
        expect(f, m.id).not.toMatch(/NaN|undefined|Infinity/)
        expect(f, m.id).not.toContain(EM_DASH)
        expect(f.endsWith('.'), m.id).toBe(true)
      }
    }
  })

  it('ranks by size in the province and the country', () => {
    expect(municipalityStandout(byCode('JHB')).facts[0]).toBe(
      'By Census 2022 population, City of Johannesburg was the largest of the 9 municipalities in Gauteng and the largest of the 213 in South Africa.',
    )
    expect(municipalityStandout(byCode('CPT')).facts[0]).toContain('the largest of the 25 municipalities in Western Cape and the 2nd largest of the 213')
  })

  it('words growth by what the figures show', () => {
    expect(municipalityStandout(byCode('NC067')).facts[1]).toMatch(/^Its population fell by 31\.6% between 2011 and 2022, while Northern Cape as a whole grew by/)
    expect(municipalityStandout(byCode('JHB')).facts[1]).toContain('more slowly than Gauteng as a whole (23.0%)')
    expect(municipalityStandout(byCode('CPT')).facts[1]).toContain('about the same as Western Cape as a whole')
    const openings = new Set(all.map((m) => municipalityStandout(m).facts[1].replace(/[\d.]+%.*?(,|$)/, '').split(' ').slice(0, 9).join(' ')))
    expect(openings.size).toBeGreaterThan(2)
  })

  it('names the household share furthest from the average the page compares with', () => {
    expect(municipalityStandout(byCode('ETH')).facts[2]).toContain('the average of the other 7 metros')
    expect(municipalityStandout(byCode('WC011')).facts[2]).toContain('the average per municipality in Western Cape')
  })

  it('is on the rendered page with its source', async () => {
    const { default: Page } = await import('@/app/municipalities/[code]/page')
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ code: 'WC024' }) }))
    expect(html).toContain('What stands out')
    expect(html).toContain(municipalityStandout(byCode('WC024')).facts[0])
    expect(html).toContain(comparisonSummary(byCode('WC024')).replace(/&/g, '&amp;'))
  })
})

describe('how it compares, in words', () => {
  it('says above or below for every municipality', () => {
    for (const m of all) {
      const s = comparisonSummary(m)
      expect(s, m.id).toMatch(/above|below|about the same/)
      expect(s, m.id).not.toMatch(/NaN|undefined/)
    }
  })

  it('names both averages for a local municipality and the metros for a metro', () => {
    expect(comparisonSummary(byCode('NC067'))).toBe(
      'Khâi-Ma is above both the Northern Cape and the national averages for people per household, formal dwellings, water from a scheme, flush toilets and cooking with electricity, and below both for population.',
    )
    expect(comparisonSummary(byCode('JHB'))).toMatch(/^City of Johannesburg is above the average of the other 7 metros for /)
  })
})

describe('what stands out on a province page', () => {
  it('gives each province sourced sentences and its largest and fastest-growing municipalities', () => {
    for (const p of getProvinceData()) {
      const s = provinceStandout(p)
      expect(s.facts, p.id).toHaveLength(3)
      for (const f of s.facts) expect(f, p.id).not.toMatch(/NaN|undefined/)
      expect(s.largest, p.id).toBeDefined()
      expect(s.fastest, p.id).toBeDefined()
    }
    const gauteng = provinceStandout(getProvinceData().find((p) => p.id === 'gauteng')!)
    expect(gauteng.facts[0]).toContain('Gauteng is the most populous of the nine provinces')
  })

  it('is on the rendered page, with links to the municipalities it names', async () => {
    const { default: Page } = await import('@/app/provinces/[id]/page')
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 'western-cape' }) }))
    expect(html).toContain('What stands out')
    expect(html).toContain('Mid-year population estimates 2026 (P0302), Appendix 1')
    expect(html).toContain('href="/municipalities/CPT"')
  })

  it('links every municipality in the province', async () => {
    const { default: Page } = await import('@/app/provinces/[id]/page')
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 'kwazulu-natal' }) }))
    const kzn = all.filter((m) => m.provinceName === 'KwaZulu-Natal')
    expect(kzn.length).toBe(44)
    for (const m of kzn) expect(html, m.id).toContain(`href="/municipalities/${m.id}"`)
  })
})

describe('related series', () => {
  it('lists up to five other series from the same topic', () => {
    for (const s of allSeries()) {
      const related = relatedSeries(s)
      const peers = allSeries().filter((x) => x.categoryId === s.categoryId && x.id !== s.id)
      expect(related.length, s.id).toBe(Math.min(5, peers.length))
      for (const r of related) {
        expect(r.categoryId, s.id).toBe(s.categoryId)
        expect(r.id, s.id).not.toBe(s.id)
      }
    }
  })

  it('renders on the series page, with stories that cite the series', async () => {
    const { default: SeriesPage } = await import('@/app/series/[id]/page')
    const html = renderToStaticMarkup(await SeriesPage({ params: Promise.resolve({ id: 'murder-rate' }) }))
    expect(html).toContain('Related series')
    for (const r of relatedSeries(allSeries().find((s) => s.id === 'murder-rate')!)) expect(html).toContain(`href="${seriesHref(r.id)}"`)
    expect(html).toContain('href="/insights/understanding-crime-statistics"')
  })
})

describe('homepage', () => {
  it('links the most-searched series directly', async () => {
    const popular = getPopularSeries()
    expect(popular.length).toBeGreaterThanOrEqual(5)
    expect(popular.length).toBeLessThanOrEqual(8)
    const { default: HomePage } = await import('@/app/page')
    const html = renderToStaticMarkup(HomePage())
    for (const id of ['unemployment-national', 'population-total', 'repo-rate-sarb', 'gdp-growth']) {
      expect(html, id).toContain(`href="${seriesHref(id)}"`)
    }
  })
})

describe('series index', () => {
  it('lists every series as a plain link in server HTML', async () => {
    const { default: SeriesIndexPage } = await import('@/app/series/page')
    const html = renderToStaticMarkup(SeriesIndexPage())
    for (const s of allSeries()) expect(html, s.id).toContain(`href="${seriesHref(s.id)}"`)
  })
})

describe('canonical on indexable pages', () => {
  type MetaModule = { generateMetadata: (a: { params: Promise<Record<string, string>> }) => Promise<Metadata> }
  // Each page types its own params; the cast lets one table hold them all.
  const meta = (load: Promise<unknown>) => load as Promise<MetaModule>
  const dynamic: [string, () => Promise<MetaModule>, Record<string, string>][] = [
    ['/municipalities/CPT', () => meta(import('@/app/municipalities/[code]/page')), { code: 'CPT' }],
    ['/provinces/gauteng', () => meta(import('@/app/provinces/[id]/page')), { id: 'gauteng' }],
    ['/series/gdp-growth', () => meta(import('@/app/series/[id]/page')), { id: 'gdp-growth' }],
    ['/insights/understanding-crime-statistics', () => meta(import('@/app/insights/[slug]/page')), { slug: 'understanding-crime-statistics' }],
    ['/category/crime', () => meta(import('@/app/category/[slug]/page')), { slug: 'crime' }],
  ]

  it('/fuel declares a self canonical without query parameters', async () => {
    const { generateMetadata } = await import('@/app/fuel/page')
    const md = await generateMetadata()
    expect(md.alternates?.canonical).toBe(`${SITE_URL}/fuel`)
  })

  it.each(dynamic)('%s declares a self canonical', async (path, load, params) => {
    const { generateMetadata } = await load()
    const md = await generateMetadata({ params: Promise.resolve(params) })
    expect(md.alternates?.canonical).toBe(`${SITE_URL}${path}`)
  })

  it('every static page in the sitemap declares its own canonical', async () => {
    const pages: [string, () => Promise<{ metadata?: Metadata }>][] = [
      ['/', () => import('@/app/page')],
      ['/series', () => import('@/app/series/page')],
      ['/calendar', () => import('@/app/calendar/page')],
      ['/api', () => import('@/app/api/page')],
      ['/map', () => import('@/app/map/page')],
    ]
    for (const [path, load] of pages) {
      const { metadata } = await load()
      const expected = path === '/' ? [SITE_URL, `${SITE_URL}/`] : [`${SITE_URL}${path}`]
      expect(expected, path).toContain(metadata?.alternates?.canonical)
    }
  })
})
