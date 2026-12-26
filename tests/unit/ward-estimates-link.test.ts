import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MunicipalitiesPage from '@/app/municipalities/page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))

describe('link to the ward population project', () => {
  const html = renderToStaticMarkup(createElement(MunicipalitiesPage))
  const section = html.slice(html.indexOf('id="ward-population"'))

  it('has a jump link above the municipality list', () => {
    const jump = html.indexOf('href="#ward-population"')
    expect(jump).toBeGreaterThan(-1)
    expect(html).toContain('id="ward-population"')
    expect(jump).toBeLessThan(html.indexOf('id="find"'))
  })

  it('links once and says the estimates are not official', () => {
    expect(html.split('href="https://sa-ward-population.vercel.app"')).toHaveLength(2)
    expect(section).toContain('href="https://sa-ward-population.vercel.app"')
    expect(section).toMatch(/trained on Stats SA(&#x27;|')s ward estimates, so it is not a separate count/)
    expect(section).toMatch(/not official\s+statistics/)
    expect(section).toContain('2020 ward boundaries, not the 2026 ones')
  })
})
