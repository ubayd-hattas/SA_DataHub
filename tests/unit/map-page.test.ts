/**
 * The /map page (docs/plan-map.md, M4 and M12): the table, its sources, its
 * size, and that it is indexable and linked.
 */
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { JSDOM } from 'jsdom'
import MapPage, { metadata } from '@/app/map/page'
import HomePage from '@/app/page'
import sitemap from '@/app/sitemap'
import { GET as llmsTxt } from '@/app/llms.txt/route'
import { GET as searchIndex } from '@/app/search-index.json/route'
import { NAV_SECTIONS, isCurrentSection } from '@/components/layout/nav-items'
import mapIndex from '@/data/geo/map-index.json'
import { getAllMunicipalities } from '@/data/mock'
import { UPDATE_HISTORY } from '@/data/update-history'
import { formatLongDate } from '@/lib/explainers'
import { censusLayers } from '@/lib/map-layers'
import { CENSUS_SOURCE } from '@/lib/municipality-profile'

// The home page's municipality finder needs a router, which a plain render does not have.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))

const html = renderToStaticMarkup(createElement(MapPage))
const document = new JSDOM(html).window.document
const rows = [...document.querySelectorAll('#map-table tbody tr')]
const text = document.body.textContent!.replace(/\s+/g, ' ')
const municipalities = getAllMunicipalities()
const layer = censusLayers().find((l) => l.id === 'formal-dwelling')!

describe('the map page lede', () => {
  it('names the two election layers instead of calling them "two election results"', () => {
    expect(text).toContain(
      'Eight Census 2022 measures, plus turnout and the party with the most list votes in the 2026 local election, for all 213 municipalities.',
    )
    expect(text).not.toContain('two 2026 election results')
  })
})

describe('the map page table', () => {
  it('has a caption, column headers and a row header on every row', () => {
    expect(document.querySelector('#map-table caption')?.textContent).toContain('213 municipalities')
    expect([...document.querySelectorAll('#map-table thead th')].map((th) => th.getAttribute('scope'))).toEqual(['col', 'col', 'col', 'col'])
    for (const row of rows) expect(row.querySelectorAll('th[scope="row"]')).toHaveLength(1)
    expect(document.querySelector('#map-table tbody')!.className).toContain('tabular-nums')
  })

  it('lists all 213 municipalities once, each with its profile link, province, value and rank', () => {
    expect(rows).toHaveLength(213)
    const seen = new Set<string>()
    for (const row of rows) {
      const link = row.querySelector('th a')!
      const code = link.getAttribute('href')!.replace('/municipalities/', '')
      seen.add(code)
      const m = municipalities.find((x) => x.id === code)!
      const place = layer.places[code]
      const [rank, province, value] = [...row.querySelectorAll('td')].map((td) => td.textContent)
      expect(link.textContent, code).toBe(m.name)
      expect(province, code).toBe(m.provinceName)
      expect(value, code).toBe(`${place.printed}%`)
      expect(rank, code).toBe(`${place.rank}${place.joint ? 'joint' : ''}`)
    }
    expect(seen.size).toBe(213)
  })

  it('runs from rank 1 downwards and says what rank and joint rank mean', () => {
    const ranks = rows.map((row) => parseInt(row.querySelector('td')!.textContent!, 10))
    expect(ranks[0]).toBe(1)
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    expect(text).toContain('Rank 1 is the highest share')
    expect(text).toContain('share a rank and are marked “joint”')
  })

  it('sits in a wrapper that scrolls sideways instead of widening the page', () => {
    expect(document.querySelector('#map-table')!.parentElement!.className).toContain('overflow-x-auto')
  })
})

describe('the map page sources', () => {
  const dates = (heading: string) => {
    const block = [...document.querySelectorAll('h3')].find((h) => h.textContent === heading)!.parentElement!
    return { text: block.textContent!.replace(/\s+/g, ' '), times: [...block.querySelectorAll('time')].map((t) => t.getAttribute('datetime')) }
  }

  it('shows the census publisher, title, release date and checked date', () => {
    const figures = dates('Figures')
    expect(figures.text).toContain(`Source: Stats SA, ${CENSUS_SOURCE.title}`)
    expect(figures.text).toContain(layer.tableName)
    expect(figures.text).toContain(`Originally released ${formatLongDate(CENSUS_SOURCE.releasedOn)}`)
    expect(figures.text).toContain(`Checked on SA Data Hub ${formatLongDate(CENSUS_SOURCE.checkedOn)}`)
    expect(figures.text).toContain("Any calculation shown is SA Data Hub's own processing.")
    expect(figures.times).toEqual(expect.arrayContaining([CENSUS_SOURCE.releasedOn, CENSUS_SOURCE.checkedOn]))
  })

  it('cites the printed page of every row', () => {
    const figures = dates('Figures').text
    for (const m of municipalities) {
      const cited = new RegExp(`${m.provinceName} (\\d+ and )?${layer.places[m.id].page}\\b|${m.provinceName} ${layer.places[m.id].page} and`)
      expect(figures, m.id).toMatch(cited)
    }
  })

  it('shows a release date and a checked date for both sources', () => {
    expect(dates('Figures').text).toMatch(/released \d{1,2} \w+ \d{4}.*Checked on SA Data Hub \d{1,2} \w+ \d{4}/i)
    expect(dates('Boundaries').text).toMatch(/Added to the MDB’s data portal on \d{1,2} \w+ \d{4}.*Checked on SA Data Hub \d{1,2} \w+ \d{4}/)
  })

  it('says once that the calculations are SA Data Hub’s own', () => {
    expect(text.match(/SA Data Hub's own/g)).toHaveLength(1)
  })

  it('credits the boundaries, with the publication, last edit and checked dates', () => {
    const boundary = dates('Boundaries')
    expect(boundary.text).toContain(
      "Boundaries: Municipal Demarcation Board (producer and custodian), simplified by SA Data Hub, not the MDB's original",
    )
    expect(boundary.text).toContain(mapIndex.source.title)
    expect(boundary.text).toContain(mapIndex.source.layerName)
    expect(boundary.text).toContain('The board has not confirmed that this is the 2021 set of boundaries that the census figures use.')
    expect(boundary.text).toContain('Added to the MDB’s data portal on 2 October 2019 (the day the portal item was created).')
    expect(boundary.text).toContain('data was last edited on 12 December 2023.')
    expect(boundary.text).toContain('Checked on SA Data Hub 28 November 2026.')
    const { publishedOn, layerDataLastEdited, lastChecked } = mapIndex.source
    expect(boundary.times).toEqual([publishedOn, layerDataLastEdited, lastChecked])
  })

  // If the recorded evidence changes, the page's sentence about it has to change too.
  it('gives the area evidence no further than the vintage record does', () => {
    const { verified, notVerified } = mapIndex.source.vintage
    expect(verified.join(' ')).toMatch(/Shape__Area of all 213 features matches .*"MDB Local Municipalities 2019" layer .* one part in a billion/)
    expect(notVerified.join(' ')).toContain('suggests the geometry is the 2018/2019 demarcation, but the MDB has not said so')
    const boundary = dates('Boundaries').text
    expect(boundary).toContain('the areas recorded for all 213 shapes match')
    expect(boundary).toContain('“MDB Local Municipalities 2019”, to within one part in a billion.')
    expect(boundary).toContain('This suggests these are the 2018 or 2019 boundaries, but the board has not said so.')
  })

  it('links to the methodology page and quotes no undercount figure', () => {
    expect(document.querySelector('a[href="/methodology"]')).not.toBeNull()
    expect(text).not.toMatch(/under-?count/i)
  })
})

describe('the map page preview', () => {
  const svg = document.querySelector('svg[role="img"]')!

  it('is a titled image with a fixed shape', () => {
    expect(svg.querySelector('title')?.textContent).toMatch(/nine provinces/)
    expect(svg.getAttribute('aria-labelledby')).toBe(svg.querySelector('title')!.id)
    const [x, y, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    expect([Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))]).toEqual([width, height])
    // The frame holds the whole map, with room for the outline on its edge.
    const [mapX, mapY, mapWidth, mapHeight] = mapIndex.viewBox
    expect(x).toBeLessThan(mapX)
    expect(y).toBeLessThan(mapY)
    expect(x + width).toBeGreaterThan(mapX + mapWidth)
    expect(y + height).toBeGreaterThan(mapY + mapHeight)
  })

  it('draws the nine province outlines and no municipal shape', () => {
    const outlines = Object.values(mapIndex.provinces).map((p) => p.outline)
    expect([...document.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(outlines)
    const shapes = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
    const municipal = [...shapes.matchAll(/<path id="m-[^"]+" d="([^"]+)"/g)].map((m) => m[1])
    expect(municipal).toHaveLength(213)
    expect(municipal.filter((d) => html.includes(d))).toEqual([])
    expect(html).not.toContain('id="m-')
  })
})

describe('the launched map page', () => {
  // The built page also carries the layout and Next's embedded copy of the page
  // data, so this markup limit is half the 45 KB budget. The built file itself
  // is checked after every build by scripts/map/check-page-budget.mjs.
  it('has markup under half of the 45 KB gzip page budget', () => {
    expect(gzipSync(html).length).toBeLessThan((45 * 1024) / 2)
  })

  it('has the built page checked after every build', () => {
    const { scripts } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'))
    expect(scripts.postbuild).toBe('node scripts/map/check-page-budget.mjs')
  })

  it('is indexable and declares its own canonical', () => {
    expect(metadata.robots).toBeUndefined()
    expect(metadata.alternates?.canonical).toBe('https://sadatahub.tech/map')
  })

  it('is in the menu, the sitemap, the search index and llms.txt', async () => {
    const area = NAV_SECTIONS.find((s) => s.id === 'your-area')!
    expect(area.links!.map((l) => l.href)).toContain('/map')
    expect(isCurrentSection(area, '/map')).toBe(true)
    expect(sitemap().filter((e) => e.url === 'https://sadatahub.tech/map')).toHaveLength(1)
    const entries: { href: string }[] = await (await searchIndex()).json()
    expect(entries.filter((e) => e.href === '/map')).toHaveLength(1)
    expect(await (await llmsTxt()).text()).toContain('](https://sadatahub.tech/map)')
  })

  it('is linked from the home page and announced on /updates', () => {
    expect(renderToStaticMarkup(createElement(HomePage))).toContain('href="/map"')
    expect(UPDATE_HISTORY[0]).toMatchObject({ datasetId: 'municipalities', type: 'new-page' })
    expect(UPDATE_HISTORY[0].summary).toContain('/map')
  })

  it('keeps the election data file out of the sitemap', () => {
    expect(sitemap().filter((e) => e.url.includes('elections.json'))).toEqual([])
  })

  it('keeps the map index on the server', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/map/page.tsx'), 'utf8')
    expect(page).not.toMatch(/^\s*['"]use client['"]/)
  })
})
