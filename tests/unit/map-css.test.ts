/**
 * The map's global CSS must not reach other pages (docs/plan-map.md). Ids
 * such as "provinces" are also used by story sections on /insights, so every
 * rule in the map part of globals.css must start from a selector that only
 * the map has: its root ([data-map-root] or [data-ramp], set on the root) or
 * a class named map-*.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const CSS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
const MAP_START = '/* ── Map fills'

/** Every selector of every rule from the map heading to the end of the file, at the top level. */
function mapSelectors(): string[] {
  const start = CSS.indexOf(MAP_START)
  expect(start, 'the map section heading moved').toBeGreaterThan(-1)
  const text = CSS.slice(start).replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors: string[] = []
  let buffer = ''
  for (const ch of text) {
    if (ch === '{') {
      // A rule's selectors, or an at-rule such as @media, whose inner rules are read too.
      const head = buffer.trim()
      if (head && !head.startsWith('@')) selectors.push(...head.split(',').map((s) => s.trim()))
      buffer = ''
    } else if (ch === '}') {
      buffer = ''
    } else if (ch === ';') {
      buffer = ''
    } else buffer += ch
  }
  return selectors.filter(Boolean)
}

const MAP_ONLY = /^(\[data-map-root\]|\[data-ramp(="[a-z]+")?\]|\.map-[a-z-]+)(?=[\s[:.>#]|$)/

describe('the map CSS', () => {
  it('finds the map rules', () => {
    const selectors = mapSelectors()
    expect(selectors.length).toBeGreaterThan(20)
    expect(selectors.some((s) => s.includes('provinces'))).toBe(true)
  })

  it('starts every map rule from a selector only the map has', () => {
    const loose = mapSelectors().filter((s) => !MAP_ONLY.test(s))
    expect(loose).toEqual([])
  })
})
