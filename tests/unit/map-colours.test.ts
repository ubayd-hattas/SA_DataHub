// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { BIN_COUNT } from '@/lib/map-layers'

const CSS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')

/** The hex variables in the first `selector {` block of globals.css. */
function readTheme(selector: ':root' | '.dark'): Record<string, string> {
  const start = CSS.indexOf(`${selector} {`)
  const block = CSS.slice(start, CSS.indexOf('}', start))
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]))
}

const RAMPS = {
  seq: ['s1', 's2', 's3', 's4', 's5'],
  div: ['d1', 'd2', 'd3', 'd4', 'd5'],
  cat: ['p1', 'p2', 'p3', 'p4', 'p-other', 'p-tied'],
} as const
type Ramp = keyof typeof RAMPS

// ─── Colour maths ────────────────────────────────────────────────────────────

type Triple = [number, number, number]

/** sRGB hex to linear RGB, 0 to 1 (IEC 61966-2-1). */
function linearRgb(hex: string): Triple {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Triple
}

/**
 * Machado, Oliveira and Fernandes (2009), "A Physiologically-based Model for
 * Simulation of Color Vision Deficiency", severity 1.0 (their Table 1):
 * https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html
 * Applied here to linear RGB.
 */
const VISION: Record<'normal' | 'protanopia' | 'deuteranopia' | 'tritanopia', Triple[]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
type Vision = keyof typeof VISION
const VISIONS = Object.keys(VISION) as Vision[]

/** CIELAB (D65 white) of a colour as seen with the given vision. */
function lab(hex: string, vision: Vision): Triple {
  const rgb = linearRgb(hex)
  const [r, g, b] = VISION[vision].map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])))
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))]
}

/**
 * CIEDE2000, following Sharma, Wu and Dalal (2005), Color Research and
 * Application 30(1): https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/
 * It is used rather than CIE76 because CIE76 overstates differences between
 * saturated colours, so a limit of 10 would be much easier to pass.
 */
function deltaE2000([L1, a1, b1]: Triple, [L2, a2, b2]: Triple): number {
  const rad = Math.PI / 180
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const G = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)))
  const ap1 = (1 + G) * a1
  const ap2 = (1 + G) * a2
  const C1 = Math.hypot(ap1, b1)
  const C2 = Math.hypot(ap2, b2)
  const hue = (b: number, a: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360)
  const h1 = hue(b1, ap1)
  const h2 = hue(b2, ap2)
  let dh = 0
  if (C1 * C2 !== 0) {
    dh = h2 - h1
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
  }
  const dL = L2 - L1
  const dC = C2 - C1
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh * rad) / 2)
  const L = (L1 + L2) / 2
  const C = (C1 + C2) / 2
  let h = h1 + h2
  if (C1 * C2 !== 0) h = Math.abs(h1 - h2) <= 180 ? h / 2 : (h < 360 ? h + 360 : h - 360) / 2
  const T = 1 - 0.17 * Math.cos((h - 30) * rad) + 0.24 * Math.cos(2 * h * rad) + 0.32 * Math.cos((3 * h + 6) * rad) - 0.2 * Math.cos((4 * h - 63) * rad)
  const dTheta = 30 * Math.exp(-(((h - 275) / 25) ** 2))
  const RT = -Math.sin(2 * dTheta * rad) * 2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7))
  const SL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2)
  const SC = 1 + 0.045 * C
  const SH = 1 + 0.015 * C * T
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))
}

/** The smallest difference between two colours under any of the four visions. */
function worst(a: string, b: string): { delta: number; vision: Vision } {
  return VISIONS.map((vision) => ({ delta: deltaE2000(lab(a, vision), lab(b, vision)), vision })).sort((x, y) => x.delta - y.delta)[0]
}

const MIN_DELTA = 10
const tooClose = (a: string, b: string) => worst(a, b).delta < MIN_DELTA

/** WCAG 2.x contrast ratio. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = linearRgb(hex)
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** CIELAB hue angle and chroma under normal vision. */
function hueChroma(hex: string): { hue: number; chroma: number } {
  const [, a, b] = lab(hex, 'normal')
  return { hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(a, b) }
}

// ─── Checks on the checks ────────────────────────────────────────────────────

describe('colour maths', () => {
  it.each<[Triple, Triple, number]>([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ])('CIEDE2000 matches the published reference pair %j and %j', (a, b, expected) => {
    expect(deltaE2000(a, b)).toBeCloseTo(expected, 4)
  })

  it('rejects a red and green pair that only normal vision can tell apart', () => {
    const [red, green] = ['#d73027', '#5a7d1a']
    expect(deltaE2000(lab(red, 'normal'), lab(green, 'normal'))).toBeGreaterThan(40)
    expect(worst(red, green).vision).toBe('deuteranopia')
    expect(worst(red, green).delta).toBeLessThan(MIN_DELTA)
    expect(tooClose(red, green)).toBe(true)
  })

  it('rejects two shades that are close to each other', () => {
    expect(tooClose('#598cb6', '#5e90b8')).toBe(true)
  })

  it('gives black on white a contrast of 21:1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })
})

// ─── The tokens ──────────────────────────────────────────────────────────────

describe.each([':root', '.dark'] as const)('map colours in %s', (selector) => {
  const t = readTheme(selector)
  const colours = (ramp: Ramp) => RAMPS[ramp].map((name) => t[`map-${name}`])
  const fills = (Object.keys(RAMPS) as Ramp[]).flatMap((ramp) => RAMPS[ramp].map((name) => ({ name, hex: t[`map-${name}`] })))

  it('defines every token', () => {
    const names = [...Object.values(RAMPS).flat(), 'border', 'selected', 'hatch'].map((n) => `map-${n}`)
    expect(names.filter((n) => !t[n])).toEqual([])
  })

  // Every pair, which is stricter than only the adjacent classes of a ramp.
  it.each(Object.keys(RAMPS) as Ramp[])('keeps every pair of %s classes apart under all four kinds of vision', (ramp) => {
    const list = colours(ramp)
    const failures: string[] = []
    list.forEach((a, i) =>
      list.slice(i + 1).forEach((b, j) => {
        const { delta, vision } = worst(a, b)
        if (delta < MIN_DELTA) failures.push(`${RAMPS[ramp][i]} and ${RAMPS[ramp][i + 1 + j]}: ${delta.toFixed(2)} (${vision})`)
      }),
    )
    expect(failures).toEqual([])
  })

  // Light theme runs light to dark, dark theme runs dark to light, so more
  // always stands out more from the page. Class 1 of 'div' is the fall, so only
  // its four rises are ordered.
  it.each<[string, readonly string[]]>([
    ['sequential ramp', RAMPS.seq],
    ['four rising classes', RAMPS.div.slice(1)],
  ])('steps the lightness of the %s one way, by at least 5, under all four kinds of vision', (_, names) => {
    const direction = selector === ':root' ? -1 : 1
    for (const vision of VISIONS) {
      const lightness = names.map((n) => lab(t[`map-${n}`], vision)[0])
      for (let i = 1; i < lightness.length; i++) {
        expect((lightness[i] - lightness[i - 1]) * direction, `${vision}, ${names[i]}`).toBeGreaterThanOrEqual(5)
      }
    }
  })

  it('gives the falling class a hue at least 90 degrees from every rising class', () => {
    const [fell, ...rises] = colours('div').map((hex) => hueChroma(hex))
    for (const rise of rises) {
      const gap = Math.abs(fell.hue - rise.hue)
      expect(Math.min(gap, 360 - gap)).toBeGreaterThanOrEqual(90)
    }
    expect(fell.chroma).toBeGreaterThanOrEqual(25)
  })

  it('keeps the party colours muted', () => {
    for (const hex of colours('cat')) expect(hueChroma(hex).chroma, hex).toBeLessThanOrEqual(45)
  })

  it.each(fills)('shows the selected outline at 3:1 or more against $name', ({ hex }) => {
    expect(contrast(t['map-selected'], hex)).toBeGreaterThanOrEqual(3)
  })

  // There is no room for the pale or dim end of a ramp to reach 3:1 against the
  // page while the selected outline reaches 3:1 on every fill and the classes
  // stay apart, so the border stroke carries the edge of the map.
  it('draws the border at 3:1 or more against the page', () => {
    expect(contrast(t['map-border'], t.paper)).toBeGreaterThanOrEqual(3)
  })

  it('shows the selected outline at 3:1 or more against the page', () => {
    expect(contrast(t['map-selected'], t.paper)).toBeGreaterThanOrEqual(3)
  })

  it('keeps every fill visibly different from the page', () => {
    for (const { name, hex } of fills) expect(worst(hex, t.paper).delta, name).toBeGreaterThanOrEqual(7)
  })

  it('shows the Tied hatch at 3:1 or more against its ground', () => {
    expect(contrast(t['map-hatch'], t['map-p-tied'])).toBeGreaterThanOrEqual(3)
  })
})

// ─── The fill rules ──────────────────────────────────────────────────────────

describe('map fill rules', () => {
  const rules = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|\})\s*(\[data-ramp[^{}]*?)\s*\{([^}]*)/g)].map((m) => ({
    selector: m[1],
    body: m[2],
  }))
  const { document } = new JSDOM('<svg><path/></svg>').window

  /** Every fill declared by a rule that matches a path with this bin. */
  function fillsFor(ramp: Ramp, bin: number): string[] {
    const root = document.querySelector('svg')!
    const path = document.querySelector('path')!
    root.setAttribute('data-ramp', ramp)
    path.setAttribute('data-b', String(bin))
    return rules.filter((r) => path.matches(r.selector)).flatMap((r) => [...r.body.matchAll(/fill:\s*([^;]+);/g)].map((m) => m[1].trim()))
  }

  const cases = (Object.keys(RAMPS) as Ramp[]).flatMap((ramp) => RAMPS[ramp].map((name, bin) => ({ ramp, name, bin })))

  it.each(cases)('fills bin $bin of $ramp with --map-$name and nothing else', ({ ramp, name, bin }) => {
    const expected = name === 'p-tied' ? 'url(#map-tied-hatch) var(--map-p-tied)' : `var(--map-${name})`
    expect(fillsFor(ramp, bin)).toEqual([expected])
  })

  it('has one class for each census bin', () => {
    expect(RAMPS.seq).toHaveLength(BIN_COUNT)
    expect(RAMPS.div).toHaveLength(BIN_COUNT)
  })

  it('leaves a path with no bin unfilled, so province outlines keep their own style', () => {
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    document.querySelector('svg')!.appendChild(outline)
    expect(rules.filter((r) => outline.matches(r.selector))).toEqual([])
    outline.remove()
  })
})
