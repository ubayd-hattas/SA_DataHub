import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MunicipalitiesPage from '@/app/municipalities/page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))

describe('link to the ward population project', () => {
  const html = renderToStaticMarkup(createElement(MunicipalitiesPage))
  const section = html.slice(html.indexOf('id="ward-population"'))

  it('links once and says the estimates are not official', () => {
    expect(html.split('href="https://sa-ward-population.vercel.app"')).toHaveLength(2)
    expect(section).toContain('model estimates, not official statistics')
    expect(section).toContain('2020 ward boundaries')
  })
})
