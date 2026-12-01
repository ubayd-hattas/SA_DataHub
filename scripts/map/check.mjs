// The real-browser check for /map (docs/plan-map.md). It drives the installed
// Microsoft Edge through playwright-core, so nothing is downloaded. It runs
// locally, not in CI.
//
//   npm run build
//   npm start -- -p 3210                # in another terminal
//   node scripts/map/check.mjs --out <folder outside the repo>
//
// Options (or environment variables):
//   --url  MAP_CHECK_URL   the running site, default http://localhost:3210
//   --out  MAP_CHECK_OUT   where screenshots go. Required, and must be outside the repo.
//   --only MAP_CHECK_ONLY  run only the checks whose names contain this text, with no timings
//                          or extra views. For trying one check; a full run is the real check.
//                          "--only timing" runs the layer-change timings alone. A filter that
//                          matches nothing fails, and a partial run never ends "Map check passed."
//
// It loads /map at 375 x 812 (a touch phone) and 1280 x 800, in the light and
// dark themes, and fails on the first broken rule. M6 adds zoom: real touch
// through CDP (taps, a pan, a pinch), the keyboard, and a landscape phone. M7 adds the search box,
// the map's arrow keys and axe on the live page, and finds, selects and opens a profile by keyboard
// only. M8 adds the two 2026 election layers, a made-up tie to see the hatch, and a failed
// election file. Each check is one entry in CHECKS, run once per view; later tasks add theirs there.

import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function option(name, env) {
  const i = process.argv.indexOf(name)
  return i > -1 ? process.argv[i + 1] : process.env[env]
}

const BASE = (option('--url', 'MAP_CHECK_URL') ?? 'http://localhost:3210').replace(/\/$/, '')
const OUT_ARG = option('--out', 'MAP_CHECK_OUT')
if (!OUT_ARG) {
  console.error('Give a folder for the screenshots: --out <folder> or MAP_CHECK_OUT. It must be outside the repo.')
  process.exit(2)
}
const ONLY = option('--only', 'MAP_CHECK_ONLY')
const OUT = resolve(OUT_ARG)
const inside = relative(REPO, OUT)
if (!inside.startsWith('..') && !isAbsolute(inside)) {
  console.error(`${OUT} is inside the repo. Screenshots must not land in git: pick a folder outside ${REPO}.`)
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })

/** axe-core, a development package already used by the unit tests, injected into the page for M7's check. */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

const PLACES = 213
/** The source line for population change: its census table, and the printed pages from Census 2022 Provinces at a glance. */
const POP_CHANGE_LOCATION =
  'table "Person indicators per municipality", printed pages by province: Eastern Cape 10 and 11; Free State 20; ' +
  'Gauteng 36; KwaZulu-Natal 24 and 25; Limpopo 44; Mpumalanga 40; North West 32; Northern Cape 16; Western Cape 6'
/**
 * Fail if the median layer change under a 6x slower processor takes longer.
 * The owner moved this from 50 to 100 ms, then to 125 ms, on 29 November 2026 (docs/plan-map.md).
 */
const LAYER_CHANGE_LIMIT_MS = 125
const THROTTLE = 6
const RUNS = 9

const VIEWS = [
  { name: '375-light', theme: 'light', options: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  { name: '375-dark', theme: 'dark', options: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  { name: '1280-light', theme: 'light', options: { viewport: { width: 1280, height: 800 } } },
  { name: '1280-dark', theme: 'dark', options: { viewport: { width: 1280, height: 800 } } },
]

// ─── Helpers ────────────────────────────────────────────────────────────────

class CheckFailure extends Error {}
function expect(condition, message) {
  if (!condition) throw new CheckFailure(message)
}

/**
 * Console errors fail the check, with one exception: `next start` does not
 * serve Vercel's analytics script, so the server answers 404 for exactly
 * /_vercel/insights/script.js on this site, and the browser reports that 404
 * and refuses to run the error page as a script (nosniff). On Vercel that
 * file exists. Any other URL, status or message still fails.
 */
const ANALYTICS = `${new URL(BASE).origin}/_vercel/insights/script.js`
function isAllowedConsoleError(message) {
  const text = message.text()
  const refused = text.match(/^Refused to execute script from '([^']+)' because its MIME type \('[^']*'\) is not executable/)
  if (refused) return refused[1] === ANALYTICS
  return /^Failed to load resource: the server responded with a status of 404 \(Not Found\)$/.test(text) && message.location()?.url === ANALYTICS
}

function watchErrors(page) {
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error' && !isAllowedConsoleError(m)) errors.push(`console: ${m.text()} (${m.location()?.url ?? ''})`)
  })
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`))
  return errors
}

/** Sets the theme the way the navbar toggle does: next-themes keeps it in localStorage "theme". */
async function applyTheme(context, theme) {
  await context.addInitScript((t) => localStorage.setItem('theme', t), theme)
}

async function openMap(page, query = '') {
  await page.goto(`${BASE}/map${query}`, { waitUntil: 'load' })
  await page.waitForSelector('[data-status="ready"] [data-map-root][data-layer]', { timeout: 15000 })
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

/** A point well inside the largest shape on screen, checked with elementFromPoint. */
async function pointInLargestShape(page) {
  return page.evaluate(() => {
    const paths = [...document.querySelectorAll('[data-map-root] path[id^="m-"]')]
    const ranked = paths.map((p) => ({ p, r: p.getBoundingClientRect() })).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
    for (const { p, r } of ranked.slice(0, 5)) {
      for (let fy = 0.3; fy <= 0.7; fy += 0.1) {
        for (let fx = 0.3; fx <= 0.7; fx += 0.1) {
          const x = r.left + r.width * fx
          const y = r.top + r.height * fy
          if (document.elementFromPoint(x, y) === p) return { code: p.id.slice(2), x, y }
        }
      }
    }
    return null
  })
}

async function fills(page) {
  return page.$$eval('[data-map-root] path[id^="m-"]', (paths) => paths.map((p) => getComputedStyle(p).fill))
}

async function chooseLayer(page, id) {
  await page.selectOption('#map-layer', id)
  await page.waitForSelector(`[data-map-root][data-layer="${id}"]`)
  // The legend and the panel follow one frame after the colours.
  await page.waitForSelector(`[data-legend="${id}"]`)
}

/** Scrolls the layer menu to just below the site's sticky navigation bar. */
async function scrollToMap(page) {
  await page.evaluate(() => {
    // The site scrolls smoothly; a check must not tap while the page is still moving.
    window.scrollTo({ top: 0, behavior: 'instant' })
    const nav = [...document.querySelectorAll('body > *, body > * > *')].find((el) => getComputedStyle(el).position === 'sticky' || getComputedStyle(el).position === 'fixed')
    const navBottom = nav ? nav.getBoundingClientRect().bottom : 0
    const select = document.getElementById('map-layer')
    window.scrollTo({ top: select.getBoundingClientRect().top + window.scrollY - navBottom - 12, behavior: 'instant' })
  })
}

// ─── Zoom helpers (M6) ──────────────────────────────────────────────────────

/** The national view, as MapExplorer gets it from the page. */
const HOME_VIEW_BOX = '-4 -4 1008 879'

/** The committed viewBox once any zoom animation or gesture has finished. */
async function settledView(page) {
  await page.waitForFunction(() => {
    const svg = document.querySelector('[data-map-root] svg')
    return svg && svg.style.transform === ''
  })
  return page.$eval('[data-map-root] svg', (svg) => svg.getAttribute('viewBox'))
}

const viewWidth = (viewBox) => Number(viewBox.split(' ')[2])

/** A point inside a shape on screen, nearest the middle of its box, checked with elementFromPoint. */
async function pointInShape(page, id) {
  return page.evaluate((id) => {
    const path = document.getElementById(id)
    const r = path.getBoundingClientRect()
    let best = null
    for (let fy = 0.1; fy <= 0.9; fy += 0.05) {
      for (let fx = 0.1; fx <= 0.9; fx += 0.05) {
        const x = r.left + r.width * fx
        const y = r.top + r.height * fy
        if (document.elementFromPoint(x, y) !== path) continue
        const d = Math.hypot(fx - 0.5, fy - 0.5)
        if (!best || d < best.d) best = { x, y, d }
      }
    }
    return best && { x: best.x, y: best.y, w: r.width, h: r.height }
  }, id)
}

/** Taps with a finger on a touch view, clicks with a mouse on the others. */
async function press(page, view, point) {
  if (view.options.hasTouch) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
}

/** One or two fingers moving in steps, through CDP, as a phone sends them. */
async function touchGesture(client, from, to, steps = 10) {
  const at = (t) => from.map((p, i) => ({ x: Math.round(p.x + (to[i].x - p.x) * t), y: Math.round(p.y + (to[i].y - p.y) * t), id: i + 1 }))
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let s = 1; s <= steps; s++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(s / steps) })
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

const panelState = (page) => page.$eval('[data-panel]', (el) => el.getAttribute('data-panel'))

// ─── Checks, each run once per view ─────────────────────────────────────────

const CHECKS = [
  {
    name: 'theme is applied',
    async run({ page, view }) {
      await openMap(page)
      const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
      expect(dark === (view.theme === 'dark'), `expected the ${view.theme} theme`)
      await page.screenshot({ path: join(OUT, `map-${view.name}-top.png`) })
    },
  },
  {
    name: 'no sideways scrolling',
    async run({ page }) {
      const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }))
      expect(scroll <= width, `the page is ${scroll} px wide in a ${width} px window`)
    },
  },
  {
    name: '213 shapes drawn and coloured',
    async run({ page }) {
      const shapes = await page.$$eval('[data-map-root] path[id^="m-"]', (paths) =>
        paths.map((p) => {
          const r = p.getBoundingClientRect()
          return { b: p.parentElement.getAttribute('data-b'), fill: getComputedStyle(p).fill, w: r.width, h: r.height }
        }),
      )
      expect(shapes.length === PLACES, `${shapes.length} shapes, expected ${PLACES}`)
      expect(shapes.every((s) => /^[0-4]$/.test(s.b ?? '')), 'a shape has no bin')
      expect(shapes.every((s) => s.fill.startsWith('rgb') && s.fill !== 'rgb(0, 0, 0)'), 'a shape has no ramp colour')
      expect(shapes.every((s) => s.w > 0 && s.h > 0), 'a shape has no size on screen')
      const distinct = new Set(shapes.map((s) => s.fill)).size
      expect(distinct === 5, `${distinct} fill colours, expected 5`)
      const preview = await page.$eval('[data-status] > div:first-child', (el) => getComputedStyle(el).visibility)
      expect(preview === 'hidden', 'the province preview is still showing')
    },
  },
  {
    name: 'every layer recolours the map, the legend and the table',
    async run({ page }) {
      const ids = await page.$$eval('#map-layer option', (o) => o.map((x) => x.value))
      expect(ids.length >= 8, `${ids.length} layers in the menu`)
      let before = await fills(page)
      // The source line the server wrote for the default layer.
      const serverLocation = await page.textContent('[data-map-text="location"]')
      for (const id of [...ids.slice(1), ids[0]]) {
        await chooseLayer(page, id)
        const after = await fills(page)
        const changed = after.filter((f, i) => f !== before[i]).length
        expect(changed > 0, `choosing ${id} changed no colour`)
        const legend = await page.$eval('[data-legend]', (el) => ({
          id: el.getAttribute('data-legend'),
          total: [...el.querySelectorAll('[data-count]')].reduce((sum, td) => sum + Number(td.textContent), 0),
        }))
        expect(legend.id === id && legend.total === PLACES, `the legend for ${id} counts ${legend.total}`)
        before = after
      }
      // The table follows: its column heading, first row and source line match the layer.
      const location = () => page.textContent('[data-map-text="location"]')
      const locationFollows = (text) =>
        page.waitForFunction((t) => document.querySelector('[data-map-text="location"]').textContent === t, text, { timeout: 5000 }).catch(() => {})
      await chooseLayer(page, 'pop-change')
      await locationFollows(POP_CHANGE_LOCATION)
      const popLocation = await location()
      expect(popLocation === POP_CHANGE_LOCATION, `the source line did not follow to population change: ${popLocation}`)
      const table = await page.evaluate(() => ({
        column: document.querySelector('[data-map-text="column"]').textContent,
        rank: document.querySelector('#map-table tbody tr [data-cell="rank"]').firstChild.textContent,
        value: document.querySelector('#map-table tbody tr [data-cell="value"]').textContent,
      }))
      expect(table.column === 'Change' && table.rank === '1' && /^Rose \d/.test(table.value), `the table did not follow: ${JSON.stringify(table)}`)
      await chooseLayer(page, 'formal-dwelling')
      await locationFollows(serverLocation)
      const backLocation = await location()
      expect(backLocation === serverLocation, `the source line did not follow back to the default layer: ${backLocation}`)
    },
  },
  {
    name: 'a tap on a large municipality fills the panel',
    async run({ page, view }) {
      await scrollToMap(page)
      const target = await pointInLargestShape(page)
      expect(target, 'no shape found to tap')
      if (view.options.hasTouch) await page.touchscreen.tap(target.x, target.y)
      else await page.mouse.click(target.x, target.y)
      await page.waitForSelector(`[data-panel="${target.code}"]`, { timeout: 5000 })
      // The address is written just after the frame that shows the selection.
      await page.waitForFunction((code) => location.search.includes(`place=${code}`), target.code, { timeout: 5000 }).catch(() => {})
      const panel = await page.evaluate((code) => {
        const p = document.querySelector(`[data-panel="${code}"]`)
        const row = document.querySelector(`#map-table tr[data-id="${code}"]`)
        return {
          text: p.textContent.replace(/\s+/g, ' '),
          name: p.querySelector('h2').textContent,
          value: p.querySelector('[data-fact="value"]').textContent,
          population: p.querySelector('[data-fact="population"]').textContent,
          rank: p.querySelector('[data-fact="rank"]').textContent,
          rowName: row.querySelector('th').textContent,
          rowValue: row.querySelector('[data-cell="value"]').textContent,
          rowSelected: row.hasAttribute('data-selected'),
          profile: p.querySelector(`a[href="/municipalities/${code}"]`) !== null,
          methodology: p.querySelector('a[href="/methodology"]') !== null,
          outline: document.querySelector(`#map-selection path[data-code="${code}"]`) !== null,
          announced: document.querySelector('[aria-live="polite"]:not([data-edge-note])').textContent,
          url: location.search,
        }
      }, target.code)
      expect(panel.name === panel.rowName, `panel says ${panel.name}, table row says ${panel.rowName}`)
      expect(panel.value === panel.rowValue, `panel value ${panel.value}, table ${panel.rowValue}`)
      expect(/^\d+ of 213(, joint)?Rank 1 is the highest share\.$/.test(panel.rank), `the rank reads "${panel.rank}"`)
      expect(/^\d{1,3}(\s\d{3})*$/.test(panel.population), `the population reads "${panel.population}"`)
      expect(/page \d+/.test(panel.text), 'the printed page is missing')
      expect(panel.text.includes('Originally released 10 October 2023') && /Checked on SA Data Hub \d{1,2} \w+ \d{4}/.test(panel.text), 'a source date is missing')
      expect(panel.profile && panel.methodology, 'a link is missing')
      expect(panel.outline && panel.rowSelected, 'the selection is not drawn on the map and in the table')
      expect(panel.announced.startsWith(panel.name), 'the selection was not announced')
      expect(panel.url.includes(`place=${target.code}`), `the address does not share the place: ${panel.url}`)
      // A tap or click is not the keyboard: no keyboard instructions pushing the page down (M7).
      const keys = await page.$eval('#map-keys', (p) => p.className)
      expect(keys === 'sr-only', 'a tap on the map showed the keyboard instructions')
      await page.screenshot({ path: join(OUT, `map-${view.name}-selected.png`) })
      await page.locator('[data-panel]').screenshot({ path: join(OUT, `map-${view.name}-panel.png`) })
      await page.getByRole('button', { name: 'Clear' }).click()
      await page.waitForSelector('[data-panel="empty"]')
    },
  },
  {
    name: 'a drag across the map selects nothing',
    async run({ page, view, client }) {
      await scrollToMap(page)
      const start = await pointInLargestShape(page)
      const where = await page.evaluate(() => ({ y: window.scrollY, map: document.querySelector('[data-status]').getBoundingClientRect().top }))
      expect(start, `no shape found to drag on (scrolled to ${where.y}, map top at ${where.map})`)
      const scrollBefore = await page.evaluate(() => window.scrollY)
      if (view.options.hasTouch) {
        // A one-finger swipe up, as a reader scrolling past the map.
        const point = (dy) => [{ x: Math.round(start.x), y: Math.round(start.y - dy), id: 1 }]
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
        for (let dy = 10; dy <= 120; dy += 10) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(dy) })
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else {
        await page.mouse.move(start.x, start.y)
        await page.mouse.down()
        await page.mouse.move(start.x + 30, start.y + 20, { steps: 5 })
        await page.mouse.up()
      }
      await page.waitForTimeout(400)
      const panel = await page.$eval('[data-panel]', (el) => el.getAttribute('data-panel'))
      expect(panel === 'empty', `a drag selected ${panel}`)
      if (view.options.hasTouch) {
        const scrollAfter = await page.evaluate(() => window.scrollY)
        expect(Math.abs(scrollAfter - scrollBefore) >= 50, `a one-finger swipe on the map did not scroll the page (${scrollBefore} to ${scrollAfter})`)
      }
    },
  },
  {
    name: 'a shared link opens the layer and the place',
    async run({ page, view }) {
      await openMap(page, '?layer=pop-change&place=cpt')
      const state = await page.evaluate(() => ({
        layer: document.getElementById('map-layer').value,
        panel: document.querySelector('[data-panel]').getAttribute('data-panel'),
        value: document.querySelector('[data-fact="value"]')?.textContent ?? '',
        column: document.querySelector('[data-map-text="column"]').textContent,
      }))
      expect(state.layer === 'pop-change' && state.panel === 'CPT', `the link opened ${JSON.stringify(state)}`)
      expect(/^(Rose|Fell) by \d/.test(state.value) && state.column === 'Change', `the link did not set the layer everywhere: ${JSON.stringify(state)}`)
      await scrollToMap(page)
      await page.screenshot({ path: join(OUT, `map-${view.name}-shared-link.png`) })

      await openMap(page, '?layer=nonsense&place=<b>x</b>')
      const junk = await page.evaluate(() => ({
        layer: document.getElementById('map-layer').value,
        panel: document.querySelector('[data-panel]').getAttribute('data-panel'),
      }))
      expect(junk.layer === 'formal-dwelling' && junk.panel === 'empty', `junk in the link was not ignored: ${JSON.stringify(junk)}`)
    },
  },
  // ─── Zoom (M6) ────────────────────────────────────────────────────────────
  {
    name: 'a tap in Gauteng zooms to Gauteng, and then a tap selects',
    async run({ page, view }) {
      await openMap(page)
      await scrollToMap(page)
      const small = await pointInShape(page, 'm-JHB')
      expect(small, 'no point found in Johannesburg')
      expect(Math.min(small.w, small.h) < 24, `Johannesburg is ${small.w} x ${small.h} px at national view, so this check proves nothing`)
      await press(page, view, small)
      await page.waitForSelector('[data-zoomed]', { timeout: 5000 })
      const where = await page.$eval('[data-zoomed]', (el) => el.getAttribute('data-zoomed'))
      expect(where === 'GP', `a tap in Johannesburg zoomed to "${where}"`)
      const zoomed = await settledView(page)
      expect(zoomed !== HOME_VIEW_BOX, 'the map did not zoom')
      expect((await panelState(page)) === 'empty', 'a tap on a small place selected it instead of zooming')
      const note = await page.textContent('[data-zoom-note]')
      expect(/^Showing Gauteng\./.test(note), `the zoom was not announced: "${note}"`)
      await page.waitForFunction(() => location.search.includes('zoom=GP'), null, { timeout: 5000 })

      const big = await pointInShape(page, 'm-JHB')
      expect(big && Math.min(big.w, big.h) >= 24, `Johannesburg is still small when zoomed: ${JSON.stringify(big)}`)
      await press(page, view, big)
      await page.waitForSelector('[data-panel="JHB"]', { timeout: 5000 })
      expect((await settledView(page)) === zoomed, 'selecting a place moved the map')
      await page.screenshot({ path: join(OUT, `map-${view.name}-zoomed-selected.png`) })
      await page.getByRole('button', { name: 'Clear' }).click()
      await page.waitForSelector('[data-panel="empty"]')
    },
  },
  {
    name: 'pan and pinch when zoomed change the view and select nothing',
    async run({ page, view, client }) {
      // Carries on from the check above: zoomed to Gauteng, nothing selected.
      await page.waitForSelector('[data-zoomed="GP"]')
      const before = await settledView(page)
      const frame = await page.$eval('[data-status]', (el) => {
        const r = el.getBoundingClientRect()
        return { x: r.left, y: r.top, w: r.width, h: r.height }
      })
      const mid = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }
      const scrollBefore = await page.evaluate(() => window.scrollY)
      if (view.options.hasTouch) {
        await touchGesture(client, [mid], [{ x: mid.x - 80, y: mid.y - 40 }])
      } else {
        await page.mouse.move(mid.x, mid.y)
        await page.mouse.down()
        await page.mouse.move(mid.x - 80, mid.y - 40, { steps: 8 })
        await page.mouse.up()
      }
      const panned = await settledView(page)
      expect(panned !== before && viewWidth(panned) === viewWidth(before), `a drag did not pan the map: ${before} to ${panned}`)
      expect((await panelState(page)) === 'empty', 'a pan selected a place')
      expect((await page.evaluate(() => window.scrollY)) === scrollBefore, 'a drag on the zoomed map scrolled the page')

      if (view.options.hasTouch) {
        const d = 40
        await touchGesture(client, [{ x: mid.x - d, y: mid.y }, { x: mid.x + d, y: mid.y }], [{ x: mid.x - 2 * d, y: mid.y }, { x: mid.x + 2 * d, y: mid.y }])
        const pinched = await settledView(page)
        const ratio = viewWidth(panned) / viewWidth(pinched)
        expect(ratio > 1.8 && ratio < 2.2, `a pinch to twice the spread zoomed by ${ratio.toFixed(2)}`)
        expect((await panelState(page)) === 'empty', 'a pinch selected a place')
        await page.screenshot({ path: join(OUT, `map-${view.name}-pinched.png`) })
      } else {
        await page.getByRole('button', { name: 'Zoom in' }).click()
        const closer = await settledView(page)
        expect(viewWidth(closer) < viewWidth(panned), 'Zoom in did not zoom')
        await page.screenshot({ path: join(OUT, `map-${view.name}-zoomed-in.png`) })
      }
    },
  },
  {
    name: 'Back to South Africa restores the national view',
    async run({ page, view }) {
      const back = page.getByRole('button', { name: 'Back to South Africa' })
      const box = await back.boundingBox()
      expect(box && box.height >= 44 && box.width >= 44, `the Back button is ${JSON.stringify(box)}`)
      for (const name of ['Zoom in', 'Zoom out']) {
        const b = await page.getByRole('button', { name }).boundingBox()
        expect(b && b.height >= 44 && b.width >= 44, `${name} is ${JSON.stringify(b)}`)
      }
      if (view.options.hasTouch) await back.tap()
      else await back.click()
      await page.waitForSelector('[data-status]:not([data-zoomed])')
      expect((await settledView(page)) === HOME_VIEW_BOX, 'Back did not restore the national view')
      await page.waitForFunction(() => !location.search.includes('zoom='), null, { timeout: 5000 })
      const focus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
      expect(view.options.hasTouch || focus === 'Zoom in', `focus went to ${focus} after Back`)
      // Back at national view, touch-action lets the page scroll and zoom again.
      const touchAction = await page.$eval('[data-map-root]', (el) => getComputedStyle(el).touchAction)
      expect(touchAction === 'manipulation', `the national map has touch-action ${touchAction}`)
    },
  },
  {
    name: 'the Gauteng button and the keyboard zoom, and Escape returns',
    async run({ page, view }) {
      await scrollToMap(page)
      const gauteng = page.getByRole('button', { name: 'Zoom to Gauteng' })
      const box = await gauteng.boundingBox()
      expect(box && box.height >= 44, `the Gauteng button is ${JSON.stringify(box)}`)
      if (view.options.hasTouch) await gauteng.tap()
      else await gauteng.click()
      await page.waitForSelector('[data-zoomed="GP"]')
      await settledView(page)
      expect((await page.$eval('#map-zoom', (s) => s.value)) === 'GP', 'the province menu does not show Gauteng')
      await page.screenshot({ path: join(OUT, `map-${view.name}-gauteng.png`) })
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-status]:not([data-zoomed])')
      expect((await settledView(page)) === HOME_VIEW_BOX, 'Escape did not return to national view')

      if (!view.options.hasTouch) {
        // Keyboard only: the province menu, then Zoom in with Enter.
        await page.focus('#map-zoom')
        await page.selectOption('#map-zoom', 'KZN')
        await page.waitForSelector('[data-zoomed="KZN"]')
        await page.keyboard.press('Escape')
        await page.waitForSelector('[data-status]:not([data-zoomed])')
        await page.getByRole('button', { name: 'Zoom in' }).focus()
        await page.keyboard.press('Enter')
        const closer = await settledView(page)
        expect(viewWidth(closer) < viewWidth(HOME_VIEW_BOX), 'Enter on Zoom in did not zoom')
        await page.keyboard.press('Escape')
        await page.waitForSelector('[data-status]:not([data-zoomed])')
      }
      // A wheel over the national map scrolls the page; the map does not take it.
      if (!view.options.hasTouch) {
        const frame = await page.$eval('[data-status]', (el) => el.getBoundingClientRect().toJSON())
        const y0 = await page.evaluate(() => window.scrollY)
        await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
        await page.mouse.wheel(0, 200)
        await page.waitForFunction((y) => window.scrollY !== y, y0, { timeout: 3000 }).catch(() => {})
        expect((await page.evaluate(() => window.scrollY)) > y0, 'the mouse wheel over the map did not scroll the page')
        expect((await settledView(page)) === HOME_VIEW_BOX, 'the mouse wheel zoomed the map')
      }
    },
  },
  {
    name: 'a shared link to a small place shows its province, and ?zoom= opens a province',
    async run({ page, view }) {
      await openMap(page, '?place=GT421')
      await page.waitForSelector('[data-zoomed="GP"]', { timeout: 5000 })
      expect((await panelState(page)) === 'GT421', 'the shared place is not selected')
      const outline = await page.$eval('#map-selection path', (p) => {
        const r = p.getBoundingClientRect()
        return { w: r.width, h: r.height }
      })
      expect(Math.min(outline.w, outline.h) >= 24, `the shared place is ${JSON.stringify(outline)} on screen`)
      await openMap(page, '?zoom=wc')
      await page.waitForSelector('[data-zoomed="WC"]', { timeout: 5000 })
      await openMap(page, '?zoom=nonsense')
      expect((await settledView(page)) === HOME_VIEW_BOX, 'a junk ?zoom= moved the map')
      await scrollToMap(page)
      await page.screenshot({ path: join(OUT, `map-${view.name}-national.png`) })
    },
  },
  {
    name: 'axe finds nothing on the live map, with the search list open and a place selected (M7)',
    async run({ page }) {
      await openMap(page, '?place=EC101')
      await page.addScriptTag({ path: AXE })
      await page.focus('#map-search')
      await page.keyboard.type('emalahleni')
      await page.waitForSelector('#map-search-list:not([hidden]) [role="option"]')
      // The whole page, with real layout and styles, so colour contrast and target sizes count too.
      const found = await page.evaluate(async () => {
        const results = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
        return results.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
      })
      expect(found.length === 0, `axe: ${found.join('\n')}`)
      await page.keyboard.press('Escape')
    },
  },
  {
    name: 'find, select and open a profile by keyboard only (M7)',
    async run({ page, view }) {
      await openMap(page)
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      // From the top of the page, Tab to the search box, as someone without a pointer would.
      async function tabTo(test, what) {
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press('Tab')
          if (await page.evaluate(test)) return
        }
        throw new CheckFailure(`Tab never reached ${what}`)
      }
      await tabTo(() => document.activeElement?.id === 'map-search', 'the search box')
      const field = await page.$eval('#map-search', (el) => ({ h: el.getBoundingClientRect().height, name: el.labels[0]?.textContent }))
      expect(field.h >= 44, `the search box is ${field.h} px tall`)
      expect(field.name === 'Find a municipality', `the search box is labelled "${field.name}"`)
      await page.keyboard.type('emalahleni', { delay: 20 })
      await page.waitForSelector('#map-search-list:not([hidden]) [role="option"]')
      const options = await page.$$eval('#map-search-list [role="option"]', (els) =>
        els.map((el) => ({ code: el.getAttribute('data-code'), text: el.textContent, h: el.getBoundingClientRect().height, selected: el.getAttribute('aria-selected') })),
      )
      expect(options.length === 2, `"emalahleni" lists ${options.length} places`)
      expect(options.every((o) => o.h >= 44), `an option is shorter than 44 px: ${JSON.stringify(options)}`)
      expect(options.some((o) => o.text.endsWith('Mpumalanga')) && options.some((o) => o.text.endsWith('Eastern Cape')), 'the two Emalahleni are not told apart by province')
      expect(options[0].selected === 'true', 'the best match is not highlighted')
      const active = await page.$eval('#map-search', (el) => el.getAttribute('aria-activedescendant'))
      expect(active === 'map-search-option-0', `aria-activedescendant is ${active}`)
      // Not hidden under the site's sticky header: the field and its label are the top thing where they are.
      await page.waitForTimeout(600)
      const covered = await page.evaluate(() => {
        const hit = (el) => {
          const r = el.getBoundingClientRect()
          const top = document.elementFromPoint(r.left + 8, r.top + r.height / 2)
          return top === el || el.contains(top)
        }
        return { field: hit(document.getElementById('map-search')), label: hit(document.querySelector('label[for="map-search"]')) }
      })
      expect(covered.field && covered.label, `the search box is under the header: ${JSON.stringify(covered)}`)
      await page.screenshot({ path: join(OUT, `map-${view.name}-search-list.png`) })
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      const chosen = options[1].code
      await page.waitForSelector(`[data-panel="${chosen}"]`, { timeout: 5000 })
      expect((await page.$eval('#map-search', (el) => el.getAttribute('aria-expanded'))) === 'false', 'the list stayed open after choosing')
      await page.waitForFunction((code) => location.search.includes(`place=${code}`), chosen, { timeout: 5000 })

      // A small place: the map zooms so it can be seen, with the outline at least 24 px.
      await page.keyboard.press('Control+A')
      await page.keyboard.type('johannesburg', { delay: 20 })
      await page.waitForSelector('#map-search-list:not([hidden]) [data-code="JHB"]')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-panel="JHB"]')
      await page.waitForSelector('[data-zoomed="GP"]', { timeout: 5000 })
      await settledView(page)
      const outline = await page.$eval('#map-selection path', (p) => Math.min(p.getBoundingClientRect().width, p.getBoundingClientRect().height))
      expect(outline >= 24, `Johannesburg is ${outline} px across after the search zoomed`)
      // Escape with the list closed goes on to the map, which shows the whole country again.
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-status]:not([data-zoomed])')

      // On to the map: one tab stop after the layer menu, with a visible ring and its instructions shown.
      await tabTo(() => document.activeElement?.hasAttribute('data-map-root'), 'the map')
      const ring = await page.evaluate(() => {
        const host = document.activeElement
        const overlay = host.nextElementSibling
        return { display: getComputedStyle(overlay).display, shadow: getComputedStyle(overlay).boxShadow, keys: document.getElementById('map-keys').className }
      })
      expect(ring.display === 'block' && ring.shadow !== 'none', `no focus ring on the map: ${JSON.stringify(ring)}`)
      expect(!ring.keys.includes('sr-only'), 'the keyboard instructions are not shown while the map has focus')
      const before = await panelState(page)
      // Focus scrolls the map into view, smoothly on this site: wait for the page to stop first.
      await page.waitForFunction(
        () => new Promise((done) => {
          const y = window.scrollY
          setTimeout(() => done(window.scrollY === y), 300)
        }),
        null,
        { timeout: 5000 },
      )
      const scrolled = await page.evaluate(() => window.scrollY)
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction((b) => document.querySelector('[data-panel]').getAttribute('data-panel') !== b, before, { timeout: 5000 })
      const moved = await panelState(page)
      await settledView(page)
      const seen = await page.evaluate((code) => {
        const frame = document.querySelector('[data-status]').getBoundingClientRect()
        const r = document.querySelector('#map-selection path').getBoundingClientRect()
        return { inside: r.left >= frame.left - 1 && r.right <= frame.right + 1 && r.top >= frame.top - 1 && r.bottom <= frame.bottom + 1, code: document.querySelector('#map-selection path').getAttribute('data-code') === code }
      }, moved)
      expect(seen.inside && seen.code, `the place the arrow chose (${moved}) is not wholly on the map: ${JSON.stringify(seen)}`)
      const scrolledAfter = await page.evaluate(() => window.scrollY)
      expect(scrolledAfter === scrolled, `the arrow key scrolled the page from ${scrolled} to ${scrolledAfter}`)
      await page.screenshot({ path: join(OUT, `map-${view.name}-keyboard-map.png`) })
      const name = await page.$eval('[data-panel] h2', (h) => h.textContent)

      if (view.options.hasTouch) {
        // Through the panel's link, by Tab and Enter.
        await tabTo(() => document.activeElement?.hasAttribute('data-profile'), "the panel's profile link")
        await page.screenshot({ path: join(OUT, `map-${view.name}-keyboard-link.png`) })
      }
      await Promise.all([page.waitForURL(`**/municipalities/${moved}`, { timeout: 15000 }), page.keyboard.press('Enter')])
      const heading = await page.textContent('h1')
      expect(heading?.includes(name), `the profile of ${moved} is headed "${heading}", not "${name}"`)
    },
  },
]

// ─── Election layers (M8) ───────────────────────────────────────────────────

const ELECTION_LAYERS = [
  // 5 turnout classes; four named parties and "Other" (no municipality is tied in the real data).
  { id: 'turnout', fills: 5, column: 'Turnout 2026' },
  { id: 'pr-leader', fills: 5, column: 'Most PR votes, and share' },
]
const IEC_DATES = 'Source released 7 November 2026.'
const IEC_CHECKED = 'Checked on SA Data Hub 7 November 2026.'

async function checkElectionLayer({ page, view }, layer) {
  await openMap(page)
  await scrollToMap(page)
  const before = await fills(page)
  await chooseLayer(page, layer.id)
  await page.waitForFunction((column) => document.querySelector('[data-map-text="column"]').textContent === column, layer.column, { timeout: 5000 })
  const after = await fills(page)
  expect(after.length === PLACES && after.every((f) => f !== 'rgb(0, 0, 0)' && f !== 'none'), `a shape is not coloured on ${layer.id}`)
  expect(after.some((f, i) => f !== before[i]), `${layer.id} changed no colour`)
  expect(new Set(after).size === layer.fills, `${new Set(after).size} fill colours on ${layer.id}, expected ${layer.fills}`)
  const legend = await page.$eval('[data-legend]', (el) => ({
    total: [...el.querySelectorAll('[data-count]')].reduce((sum, td) => sum + Number(td.textContent), 0),
    text: el.textContent.replace(/\s+/g, ' '),
  }))
  expect(legend.total === PLACES, `the ${layer.id} legend counts ${legend.total}`)
  expect(legend.text.includes('not checked against final declared results'), 'the legend has no caveat')

  // The boundary note: visible, between the layer menu and the map, and on screen with the map.
  const note = await page.evaluate(() => {
    const el = document.querySelector('[data-boundary-note]')
    const r = el.getBoundingClientRect()
    const map = document.querySelector('[data-status]').getBoundingClientRect()
    return { text: el.textContent.replace(/\s+/g, ' '), top: r.top, bottom: r.bottom, height: r.height, mapTop: map.top, window: window.innerHeight, wide: window.innerWidth >= 1024 }
  })
  expect(/115 recorded areas differ, 38 by over 1%/.test(note.text), `the boundary note reads "${note.text}"`)
  expect(/not checked which set the results follow/.test(note.text), 'the note does not say what was not checked')
  expect(note.wide || note.height <= 300, `the note is ${note.height} px tall on a phone, which is not short`)
  expect(note.height > 0 && note.top >= 0 && note.bottom <= note.window, `the note is not wholly on screen: ${JSON.stringify(note)}`)
  expect(note.wide || (note.bottom <= note.mapTop && note.mapTop < note.window - 150), `the map is not in sight under the note: ${JSON.stringify(note)}`)
  if (layer.id === 'pr-leader') expect(/^Not council control\. No seats shown\./.test(note.text), 'the note does not say this is not council control')
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(sideways <= 0, `${layer.id} makes the page ${sideways} px too wide`)
  await page.screenshot({ path: join(OUT, `map-${view.name}-${layer.id}.png`) })
  await page.$eval('[data-legend]', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: join(OUT, `map-${view.name}-${layer.id}-legend.png`) })

  // The panel, from a tap on a large municipality.
  await scrollToMap(page)
  const target = await pointInLargestShape(page)
  expect(target, 'no shape found to tap')
  await press(page, view, target)
  await page.waitForSelector(`[data-panel="${target.code}"]`, { timeout: 5000 })
  const panel = await page.$eval('[data-panel]', (el) => ({
    text: el.textContent.replace(/\s+/g, ' '),
    value: el.querySelector('[data-fact="value"]').textContent,
    rank: el.querySelector('[data-fact="rank"]')?.textContent ?? '',
    source: el.querySelector('[data-fact="source"]').textContent,
    links: [...el.querySelectorAll('a')].map((a) => a.getAttribute('href')),
  }))
  expect(panel.source.includes('Electoral Commission of South Africa (IEC), 2026 Local Government Elections'), `the panel source reads "${panel.source}"`)
  expect(panel.source.includes(IEC_DATES) && panel.source.includes(IEC_CHECKED), 'a source date is missing from the panel')
  expect(panel.links.includes(`/municipalities/${target.code}`) && panel.links.includes('/elections-2026'), `panel links: ${panel.links}`)
  if (layer.id === 'turnout') expect(/^\d+\.\d%$/.test(panel.value) && / of 213/.test(panel.rank), `turnout panel: ${panel.value}, rank "${panel.rank}"`)
  else expect(panel.rank === '' && panel.text.includes('Runner-up') && panel.text.includes('This is not who controls the council'), `party panel: ${panel.text}`)
  await page.waitForFunction((q) => location.search.includes(q), `layer=${layer.id}`, { timeout: 5000 })
  await page.$eval('[data-panel]', (el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }))
  await page.screenshot({ path: join(OUT, `map-${view.name}-${layer.id}-panel.png`) })

  // The table and the source under it.
  await page.$eval('#table', (el) => el.closest('section').scrollIntoView({ block: 'start', behavior: 'instant' }))
  await page.waitForTimeout(400)
  const table = await page.evaluate(() => {
    const cells = [...document.querySelector('#map-table tbody tr').cells].filter((c) => c.offsetParent !== null)
    const widest = document.querySelector('#map-table').parentElement
    return { shown: cells.length, first: cells.map((c) => c.textContent), overflow: widest.scrollWidth - widest.clientWidth }
  })
  expect(table.shown === (layer.id === 'turnout' ? 4 : 3), `the table shows ${table.shown} columns: ${table.first}`)
  expect(table.overflow <= 0, `the ${layer.id} table is ${table.overflow} px too wide for its space`)
  await page.screenshot({ path: join(OUT, `map-${view.name}-${layer.id}-table.png`) })
  await page.$eval('#sources', (el) => el.closest('section').scrollIntoView({ block: 'start', behavior: 'instant' }))
  await page.waitForTimeout(400)
  const sources = await page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('[data-map-source]')].map((el) => [el.dataset.mapSource, { shown: el.offsetParent !== null, text: el.textContent.replace(/\s+/g, ' ') }])),
  )
  expect(sources.election.shown && !sources.census.shown, 'the source under the table did not change to the IEC')
  expect(sources.election.text.includes(IEC_DATES) && sources.election.text.includes(IEC_CHECKED), 'a date is missing under the table')
  await page.screenshot({ path: join(OUT, `map-${view.name}-${layer.id}-source.png`) })

  // axe on the live election layer.
  await page.addScriptTag({ path: AXE })
  const found = await page.evaluate(async () => {
    const results = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
    return results.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
  })
  expect(found.length === 0, `axe on ${layer.id}: ${found.join('\n')}`)

  // Back to a census layer: its source returns.
  await chooseLayer(page, 'formal-dwelling')
  await page.waitForFunction(() => !document.querySelector('[data-map-source="census"]').hidden, null, { timeout: 5000 })
  expect(await page.$eval('[data-map-source="election"]', (el) => el.offsetParent === null), 'the IEC source stayed under a census table')
  expect((await page.$('[data-boundary-note]')) === null, 'the boundary note stayed on a census layer')
}

CHECKS.push(
  ...ELECTION_LAYERS.map((layer) => ({ name: `the ${layer.id} layer: 213 coloured, legend, note, panel, table, source and axe (M8)`, run: (ctx) => checkElectionLayer(ctx, layer) })),
  {
    name: 'search, the arrow keys and zoom work on an election layer, from a shared link (M8)',
    async run({ page, view }) {
      await openMap(page)
      await page.goto(`${BASE}/map?layer=pr-leader&place=JHB`, { waitUntil: 'load' })
      await page.waitForSelector('[data-map-root][data-layer="pr-leader"]', { timeout: 15000 })
      await page.waitForSelector('[data-zoomed="GP"]', { timeout: 5000 })
      await page.waitForSelector('[data-panel="JHB"]')
      await settledView(page)
      await scrollToMap(page)
      await page.screenshot({ path: join(OUT, `map-${view.name}-pr-leader-zoomed.png`) })
      await page.fill('#map-search', 'polokwane')
      await page.keyboard.press('Enter')
      await page.waitForSelector('[data-panel="LIM354"]', { timeout: 5000 })
      await page.focus('[data-map-root]')
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => document.querySelector('[data-panel]').getAttribute('data-panel') !== 'LIM354', null, { timeout: 5000 })
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-status]:not([data-zoomed])')
      expect((await settledView(page)) === HOME_VIEW_BOX, 'Escape did not return to the national view')
    },
  },
  {
    name: 'a made-up tie is hatched, at national view and zoomed (M8)',
    async run({ page, view }) {
      // The real data has no tied municipality, so the file is altered on its way to the page.
      const route = '**/map/elections.json'
      await page.route(route, async (r) => {
        const response = await r.fetch()
        const payload = await response.json()
        const ids = payload.ids.split(',')
        const party = payload.layers[1]
        // Large places in three provinces, and a small one in Gauteng.
        for (const code of ['NC086', 'EC101', 'LIM362', 'GT421']) {
          const i = ids.indexOf(code)
          party.bins = party.bins.slice(0, i) + '5' + party.bins.slice(i + 1)
        }
        await r.fulfill({ response, json: payload })
      })
      try {
        await openMap(page)
        await scrollToMap(page)
        await chooseLayer(page, 'pr-leader')
        const fill = await page.$eval('#m-NC086', (p) => getComputedStyle(p).fill)
        expect(fill.includes('map-tied-hatch'), `a tied place is filled with ${fill}`)
        await page.screenshot({ path: join(OUT, `map-${view.name}-tie-national.png`) })
        for (const [zoom, name] of [['NC', 'tie-zoomed-NC'], ['GP', 'tie-zoomed-GP']]) {
          await page.selectOption('#map-zoom', zoom)
          await page.waitForSelector(`[data-zoomed="${zoom}"]`)
          await settledView(page)
          await page.$eval('[data-status]', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.screenshot({ path: join(OUT, `map-${view.name}-${name}.png`) })
        }
        await page.$eval('[data-legend]', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await page.screenshot({ path: join(OUT, `map-${view.name}-tie-legend.png`) })
      } finally {
        await page.unroute(route)
      }
    },
  },
)

// ─── The game (M9) ──────────────────────────────────────────────────────────

/** Words only the game's chunk contains (scripts/map/check-page-budget.mjs finds it the same way). */
const GAME_WORDS = 'A new set starts each midnight'

/**
 * Watches every request and keeps the text of each script, so a check can say
 * which requests came when and whether a script was the game.
 */
function watchRequests(page) {
  const seen = []
  const onResponse = async (response) => {
    const url = response.url()
    const entry = { url, game: false }
    seen.push(entry)
    if (/\.js(\?|$)/.test(url)) entry.game = (await response.text().catch(() => '')).includes(GAME_WORDS)
  }
  const onRequestFailed = (request) => seen.push({ url: request.url(), game: false, failed: true })
  page.on('response', onResponse)
  page.on('requestfailed', onRequestFailed)
  return {
    seen,
    mark: () => seen.length,
    since: (n) => seen.slice(n),
    stop: () => {
      page.off('response', onResponse)
      page.off('requestfailed', onRequestFailed)
    },
  }
}

/** The game's state as the page shows it. */
const gameState = (page) =>
  page.evaluate(() => {
    const section = document.querySelector('section[data-game]')
    return section && { mode: section.getAttribute('data-game'), phase: section.getAttribute('data-phase'), title: document.getElementById('map-game-title')?.textContent ?? '', status: section.querySelector('[data-game-status]')?.textContent ?? '' }
  })

/** The code of the place a Find it question names, from the page's own table ("Find X" or "Find X in Province"). */
async function placeAsked(page) {
  return page.evaluate(() => {
    const words = document.getElementById('map-game-title').textContent
    const rows = [...document.querySelectorAll('#map-table tbody tr')].map((tr) => ({ code: tr.dataset.id, name: tr.querySelector('th').textContent, province: tr.querySelector('[data-cell="province"]')?.textContent ?? '' }))
    const exact = rows.filter((r) => words === `Find ${r.name}` || words === `Find ${r.name} in ${r.province}`)
    if (exact.length === 1) return exact[0].code
    // The province cell may be hidden or named differently: fall back to the name alone, if it is unique.
    const byName = rows.filter((r) => words.startsWith(`Find ${r.name}`) && (words === `Find ${r.name}` || words.startsWith(`Find ${r.name} in `)))
    return byName.length === 1 ? byName[0].code : null
  })
}

/**
 * The question and the map are both wholly on screen, under the site's sticky
 * header, with no scrolling: the reader can read and answer at once.
 */
async function questionAndMapInSight(page) {
  return page.evaluate(() => {
    const title = document.getElementById('map-game-title').getBoundingClientRect()
    const map = document.querySelector('[data-status]').getBoundingClientRect()
    const nav = [...document.querySelectorAll('body > *, body > * > *')].find((el) => getComputedStyle(el).position === 'sticky' || getComputedStyle(el).position === 'fixed')
    const navBottom = nav ? nav.getBoundingClientRect().bottom : 0
    const top = document.elementFromPoint(title.left + 4, title.top + title.height / 2)
    return {
      ok: title.top >= navBottom - 1 && map.bottom <= window.innerHeight + 1 && map.top >= navBottom - 1 && (top === document.getElementById('map-game-title') || document.getElementById('map-game-title').contains(top)),
      title: Math.round(title.top),
      mapBottom: Math.round(map.bottom),
      navBottom: Math.round(navBottom),
      window: window.innerHeight,
    }
  })
}

/**
 * Buttons drawn over the map's frame. In a game there must be none, so no
 * place asked for and no letter A or B is ever under one (M10).
 */
const buttonsOnMap = (page) =>
  page.evaluate(() => {
    const f = document.querySelector('[data-status]').getBoundingClientRect()
    return [...document.querySelectorAll('button')]
      .filter((b) => {
        const r = b.getBoundingClientRect()
        return r.width > 0 && r.left < f.right && r.right > f.left && r.top < f.bottom && r.bottom > f.top
      })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
  })

async function clickButton(page, view, name) {
  const button = page.getByRole('button', { name, exact: true })
  if (view.options.hasTouch) await button.tap()
  else await button.click()
}

async function waitPhase(page, phase) {
  await page.waitForFunction((p) => document.querySelector('section[data-game]')?.getAttribute('data-phase') === p, phase, { timeout: 5000 })
}

/** The view the explorer shows: layer, selection, zoom and address. */
const explorerState = (page) =>
  page.evaluate(() => ({
    layer: document.querySelector('[data-map-root]').getAttribute('data-layer'),
    menu: document.getElementById('map-layer').value,
    panel: document.querySelector('[data-panel]').getAttribute('data-panel'),
    zoomed: document.querySelector('[data-status]').getAttribute('data-zoomed'),
    view: document.querySelector('[data-map-root] svg').getAttribute('viewBox'),
    search: location.search,
  }))

CHECKS.push(
  {
    name: 'Find it: a full set, loaded only on demand, with no request while playing, an end screen and the share fallback (M9)',
    async run({ page, view, context }) {
      const requests = watchRequests(page)
      try {
        await openMap(page, '?layer=age-60-plus&place=EC101')
        await page.waitForSelector('[data-panel="EC101"]')
        // Exploring first: a layer change and a tap. The game must not load for either.
        await chooseLayer(page, 'flush-toilet')
        await scrollToMap(page)
        const before = await explorerState(page)
        await page.waitForTimeout(500)
        expect(!requests.seen.some((r) => r.game), 'the game was downloaded before Play a game was pressed')
        expect((await page.$('section[data-game]')) === null, 'the game is open before Play a game was pressed')

        const play = page.getByRole('button', { name: 'Play a game', exact: true })
        const playBox = await play.boundingBox()
        expect(playBox && playBox.height >= 44, `Play a game is ${JSON.stringify(playBox)}`)
        const atPress = requests.mark()
        await clickButton(page, view, 'Play a game')
        await page.waitForSelector('section[data-game="choose"]', { timeout: 15000 })
        await page.waitForTimeout(300)
        const loaded = requests.since(atPress)
        expect(loaded.length === 1 && loaded[0].game, `pressing Play a game requested ${JSON.stringify(loaded)}, expected only the game's chunk`)
        await page.screenshot({ path: join(OUT, `map-${view.name}-game-choose.png`) })
        if (view.options.hasTouch) await page.locator('[data-choose="find"]').tap()
        else await page.locator('[data-choose="find"]').click()
        await waitPhase(page, 'ask')
        const playing = requests.mark()
        const first = []
        let zoomedSeen = false
        for (let round = 0; round < 10; round++) {
          await waitPhase(page, 'ask')
          await settledView(page)
          const state = await gameState(page)
          first.push(state.title)
          expect(state.status.startsWith(`Find it, round ${round + 1} of 10`), `the status reads "${state.status}"`)
          const code = await placeAsked(page)
          expect(code, `no single place matches the question "${state.title}"`)
          const zoomed = / in [A-Z]/.test(state.title)
          const province = await page.$eval('[data-status]', (el) => el.getAttribute('data-zoomed'))
          // Physically playable: the place is wholly in the frame and at least 24 px each way.
          const shape = await page.$eval(`#m-${code}`, (p) => {
            const r = p.getBoundingClientRect()
            const f = document.querySelector('[data-status]').getBoundingClientRect()
            return { w: r.width, h: r.height, inside: r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1 }
          })
          expect(shape.inside && shape.w >= 24 && shape.h >= 24, `round ${round + 1}: ${code} is ${shape.w.toFixed(1)} x ${shape.h.toFixed(1)} px, inside ${shape.inside}, at the view the game shows`)
          const covering = await buttonsOnMap(page)
          expect(covering.length === 0, `round ${round + 1}: buttons on the map during the game: ${covering.join(', ')}`)
          const firstZoomed = zoomed && !!province && !zoomedSeen
          if (firstZoomed) zoomedSeen = true
          const sight = await questionAndMapInSight(page)
          if (round === 0 || firstZoomed) {
            expect(sight.ok, `round ${round + 1}: the question and the map are not both in sight: ${JSON.stringify(sight)}`)
            await page.screenshot({ path: join(OUT, `map-${view.name}-find-ask-${round + 1}${zoomed ? '-zoomed' : ''}.png`) })
          }
          if (round === 2 && !view.options.hasTouch) {
            // Keyboard: the arrows move a marker whose name is never said, and Enter picks it.
            await page.focus('[data-map-root]')
            const live = () => page.$$eval('[aria-live]', (els) => els.map((e) => e.textContent).join(' | '))
            const name = () => page.evaluate(() => {
              const d = document.querySelector('[data-mark="cursor"]')?.getAttribute('d')
              const path = [...document.querySelectorAll('[data-map-root] path[id^="m-"]')].find((p) => p.getAttribute('d') === d)
              return path ? document.querySelector(`#map-table tr[data-id="${path.id.slice(2)}"] th`).textContent : null
            })
            for (const key of ['ArrowUp', 'ArrowRight', 'ArrowDown']) {
              await page.keyboard.press(key)
              await page.waitForTimeout(150)
              const marked = await name()
              const words = await live()
              expect(marked && !words.includes(marked), `the arrow key said the marked place's name: ${words}`)
            }
            await page.screenshot({ path: join(OUT, `map-${view.name}-find-keyboard.png`) })
            await page.keyboard.press('Enter')
          } else if (round === 3) {
            await clickButton(page, view, 'Skip')
          } else if (round === 5) {
            // A wrong place: the largest shape on screen that is not the one asked.
            const wrong = await page.evaluate((code) => {
              const paths = [...document.querySelectorAll('[data-map-root] path[id^="m-"]')].filter((p) => p.id !== `m-${code}`)
              const f = document.querySelector('[data-status]').getBoundingClientRect()
              const ranked = paths.map((p) => ({ p, r: p.getBoundingClientRect() })).filter(({ r }) => r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
              for (const { p, r } of ranked.slice(0, 5)) {
                for (let fy = 0.3; fy <= 0.7; fy += 0.1) for (let fx = 0.3; fx <= 0.7; fx += 0.1) {
                  const x = r.left + r.width * fx
                  const y = r.top + r.height * fy
                  if (document.elementFromPoint(x, y) === p) return { x, y }
                }
              }
              return null
            }, code)
            expect(wrong, 'no wrong place found to tap')
            await press(page, view, wrong)
          } else {
            const at = await pointInShape(page, `m-${code}`)
            expect(at, `no point found in ${code}`)
            await press(page, view, at)
          }
          await waitPhase(page, 'answered')
          const result = await gameState(page)
          if (![2, 3, 5].includes(round)) expect(/^Right: 2 points$/.test(result.title), `round ${round + 1}: a tap on ${code} gave "${result.title}"`)
          if (round === 3) expect(result.title === 'Skipped: 0 points', `a skip gave "${result.title}"`)
          if (round === 5) {
            expect(/^(Close: 1 point|Not this time: 0 points)$/.test(result.title), `a wrong tap gave "${result.title}"`)
            expect((await page.$('[data-mark="guess"]')) !== null && (await page.$('[data-mark="answer"]')) !== null, 'the pick and the answer are not both drawn')
            await settledView(page)
            await page.screenshot({ path: join(OUT, `map-${view.name}-find-wrong.png`) })
          }
          if (round === 0) await page.screenshot({ path: join(OUT, `map-${view.name}-find-right.png`) })
          const focused = await page.evaluate(() => document.activeElement?.textContent)
          expect(focused === (round < 9 ? 'Next place' : 'See your score'), `focus is on "${focused}" after answering`)
          await clickButton(page, view, round < 9 ? 'Next place' : 'See your score')
        }
        await waitPhase(page, 'end')
        expect(zoomedSeen, 'no round was asked with its province zoomed')
        const end = await gameState(page)
        expect(/^Find it: \d+ of 20$/.test(end.title), `the end reads "${end.title}"`)
        await settledView(page)
        await page.screenshot({ path: join(OUT, `map-${view.name}-find-end.png`) })

        // Share: no share menu here, so it copies. Then a copy that fails says so and shows the text.
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
        await page.evaluate(() => {
          Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
        })
        await clickButton(page, view, 'Share your score')
        await page.waitForSelector('[data-share="ok"]', { timeout: 5000 })
        const copied = await page.evaluate(() => navigator.clipboard.readText())
        expect(/^SA Data Hub map game, \d+ \w{3} \d{4}, Find it: \d+ of 20 http.+\/map\?game=find$/.test(copied), `copied "${copied}"`)
        const names = await page.$$eval('#map-table tbody th', (ths) => ths.map((th) => th.textContent))
        expect(!names.some((n) => copied.includes(n)), 'the shared text names a place')
        await page.evaluate(() => {
          navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'))
        })
        await clickButton(page, view, 'Share your score')
        await page.waitForSelector('[data-share="failed"]', { timeout: 5000 })
        const failed = await page.$eval('[data-share]', (el) => ({ text: el.textContent, shown: el.getBoundingClientRect().height > 0 }))
        expect(failed.shown && failed.text.startsWith('Could not copy. Copy this instead: SA Data Hub map game'), `the failed share reads "${failed.text}"`)
        await page.screenshot({ path: join(OUT, `map-${view.name}-find-share-failed.png`) })
        const during = requests.since(playing).filter((r) => !r.url.startsWith('data:'))
        expect(during.length === 0, `requests while playing: ${during.map((r) => r.url).join(', ')}`)

        // Again: the same set.
        await clickButton(page, view, 'Play this set again')
        await waitPhase(page, 'ask')
        expect((await gameState(page)).title === first[0], 'playing again asked a different first place')
        // Leaving puts the explorer back as it was.
        if (view.options.hasTouch) await clickButton(page, view, 'Leave the game')
        else await page.keyboard.press('Escape')
        await page.waitForSelector('section[data-game]', { state: 'detached' })
        await settledView(page)
        const after = await explorerState(page)
        expect(JSON.stringify(after) === JSON.stringify(before), `leaving changed the explorer: ${JSON.stringify(before)} to ${JSON.stringify(after)}`)
        expect((await page.evaluate(() => document.activeElement?.textContent)) === 'Play a game', 'focus did not go back to Play a game')
      } finally {
        requests.stop()
      }
    },
  },
  {
    name: 'Higher or lower: a full set from a ?game= link, sources with both dates and both profiles after each answer (M9)',
    async run({ page, view }) {
      const requests = watchRequests(page)
      try {
        await openMap(page, '?zoom=wc&game=higher')
        await page.waitForSelector('section[data-game="higher"][data-phase="ask"]', { timeout: 15000 })
        const playing = requests.mark()
        for (let round = 0; round < 10; round++) {
          await waitPhase(page, 'ask')
          await settledView(page)
          const state = await gameState(page)
          expect(/^Which /.test(state.title) || /^Both populations fell/.test(state.title), `the question reads "${state.title}"`)
          expect(!/better|worse/i.test(state.title), `the question is not neutral: "${state.title}"`)
          const letters = await page.$$eval('[data-mark-label]', (els) => {
            const f = document.querySelector('[data-status]').getBoundingClientRect()
            return els.map((t) => {
              const r = t.getBoundingClientRect()
              return { text: t.textContent, inside: r.left >= f.left - 2 && r.right <= f.right + 2 && r.top >= f.top - 2 && r.bottom <= f.bottom + 2, h: r.height }
            })
          })
          expect(letters.length === 2 && letters.every((l) => l.inside && l.h >= 10), `the letters A and B are not on the map: ${JSON.stringify(letters)}`)
          const covering = await buttonsOnMap(page)
          expect(covering.length === 0, `round ${round + 1}: buttons on the map during the game: ${covering.join(', ')}`)
          const picks = await page.$$eval('[data-pick]', (els) => els.map((b) => ({ code: b.getAttribute('data-pick'), h: b.getBoundingClientRect().height })))
          expect(picks.length === 2 && picks.every((p) => p.h >= 44), `the answer buttons: ${JSON.stringify(picks)}`)
          if (round === 0) {
            const sight = await questionAndMapInSight(page)
            expect(sight.ok, `the question and the map are not both in sight: ${JSON.stringify(sight)}`)
            await page.screenshot({ path: join(OUT, `map-${view.name}-higher-ask.png`) })
          }
          const pick = page.locator(`[data-pick="${picks[round % 2].code}"]`)
          if (view.options.hasTouch) await pick.tap()
          else if (round === 1) {
            await pick.focus()
            await page.keyboard.press('Enter')
          } else await pick.click()
          await waitPhase(page, 'answered')
          const answered = await page.evaluate(() => {
            const section = document.querySelector('section[data-game]')
            return {
              title: document.getElementById('map-game-title').textContent,
              values: [...section.querySelectorAll('[data-value]')].map((v) => v.textContent),
              links: [...section.querySelectorAll('a')].map((a) => a.getAttribute('href')),
              source: section.querySelector('[data-game-source]')?.textContent.replace(/\s+/g, ' ') ?? '',
              dates: [...(section.querySelector('[data-game-source]')?.querySelectorAll('time') ?? [])].map((t) => t.getAttribute('datetime')),
            }
          })
          expect(/^(Right: 1 point|Not this time: 0 points)$/.test(answered.title), `the result reads "${answered.title}"`)
          expect(answered.values.length === 2 && answered.values[0] !== answered.values[1], `the values: ${answered.values}`)
          expect(answered.links.length === 2 && answered.links.every((l, i) => l === `/municipalities/${picks[i].code}`), `the profile links: ${answered.links}`)
          expect(answered.source.includes('Source: Stats SA, Census 2022 Provinces at a glance') && answered.source.includes('Originally released 10 October 2023') && /Checked on SA Data Hub \d+ \w+ \d{4}\./.test(answered.source), `the source reads "${answered.source}"`)
          expect(answered.dates.length === 2, `the source has ${answered.dates.length} dates`)
          if (round === 0) await page.screenshot({ path: join(OUT, `map-${view.name}-higher-answered.png`) })
          await clickButton(page, view, round < 9 ? 'Next pair' : 'See your score')
        }
        await waitPhase(page, 'end')
        const end = await gameState(page)
        expect(end.title === 'Higher or lower: 5 of 10' || /^Higher or lower: \d+ of 10$/.test(end.title), `the end reads "${end.title}"`)
        await settledView(page)
        await page.screenshot({ path: join(OUT, `map-${view.name}-higher-end.png`) })
        const during = requests.since(playing).filter((r) => !r.url.startsWith('data:'))
        expect(during.length === 0, `requests while playing: ${during.map((r) => r.url).join(', ')}`)
        // axe on the end screen, with real styles.
        await page.addScriptTag({ path: AXE })
        const found = await page.evaluate(async () => {
          const results = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
          return results.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
        })
        expect(found.length === 0, `axe on the game's end: ${found.join('\n')}`)
        await clickButton(page, view, 'Leave the game')
        await page.waitForSelector('section[data-game]', { state: 'detached' })
        const after = await explorerState(page)
        expect(after.zoomed === 'WC' && after.search === '?zoom=wc' && after.layer === 'formal-dwelling', `leaving did not restore the linked view: ${JSON.stringify(after)}`)
      } finally {
        requests.stop()
      }
    },
  },
)

/** The election file fails, then works: the map keeps the census layer, says so and recovers. */
async function checkElectionFailure(browser) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  const errors = watchErrors(page)
  let block = true
  await page.route('**/map/elections.json', (route) => (block ? route.abort() : route.continue()))
  try {
    await page.goto(`${BASE}/map?layer=turnout`)
    await page.waitForSelector('[data-elections="error"]', { timeout: 15000 })
    expect((await page.$eval('[data-map-root]', (el) => el.getAttribute('data-layer'))) === 'formal-dwelling', 'the map did not keep the census layer')
    expect((await page.$eval('#map-layer', (s) => s.value)) === 'turnout', 'the menu lost the chosen layer')
    await scrollToMap(page)
    await page.screenshot({ path: join(OUT, 'map-375-election-error.png') })
    block = false
    await page.getByRole('button', { name: 'Load the results again' }).tap()
    await page.waitForSelector('[data-map-root][data-layer="turnout"]', { timeout: 15000 })
    const other = errors.filter((e) => !/ERR_FAILED/.test(e))
    expect(other.length === 0, other.join('\n'))
  } finally {
    // A route still handling a request can hold up closing; drop the handlers first.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await context.close()
  }
}

/**
 * Once per screen size: a layer change timed with a slower processor, from the
 * change event to the end of the frame that shows the new colours (a timer set
 * from that frame runs once it has been rendered). The legend and panel follow
 * one frame later, then the table and the address, on purpose: those are timed
 * and reported too, but do not count against the limit.
 */
async function timeLayerChange(page, client, query = '', pair = ['pop-change', 'flush-toilet']) {
  await openMap(page, query)
  // The election file is fetched once. It is in before the timed changes start.
  if (pair.includes('turnout') || pair.includes('pr-leader')) {
    await chooseLayer(page, 'turnout')
    await chooseLayer(page, 'formal-dwelling')
    await page.waitForTimeout(600)
  }
  // A ?zoom= link is applied once the shapes are in: time only the zoomed map.
  const zoom = new URLSearchParams(query).get('zoom')
  if (zoom) {
    await page.waitForSelector(`[data-zoomed="${zoom.toUpperCase()}"]`, { timeout: 5000 })
    await settledView(page)
  }
  await scrollToMap(page)
  await client.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  const shown = []
  const legend = []
  const table = []
  try {
    for (let i = 0; i < RUNS; i++) {
      const id = pair[i % 2]
      const t = await page.evaluate(async (layer) => {
        const select = document.getElementById('map-layer')
        const root = document.querySelector('[data-map-root]')
        const column = document.querySelector('[data-map-text="column"]')
        const columnBefore = column.textContent
        const legend = () => document.querySelector('[data-legend]')?.getAttribute('data-legend')
        const t0 = performance.now()
        // Registered before the change, so it runs first in the frame that recolours.
        const frameDone = () =>
          new Promise((done) => requestAnimationFrame(() => setTimeout(() => done(performance.now() - t0))))
        const first = frameDone()
        select.value = layer
        select.dispatchEvent(new Event('change', { bubbles: true }))
        let shownAt = await first
        while (root.getAttribute('data-layer') !== layer) shownAt = await frameDone()
        const legendAt = await new Promise((done) => {
          const poll = () => (legend() === layer ? done(performance.now() - t0) : setTimeout(poll, 2))
          poll()
        })
        const tableAt = await new Promise((done) => {
          const poll = () => (column.textContent !== columnBefore ? done(performance.now() - t0) : setTimeout(poll, 5))
          poll()
        })
        return { shownAt, legendAt, tableAt }
      }, id)
      shown.push(t.shownAt)
      legend.push(t.legendAt)
      table.push(t.tableAt)
      await page.waitForTimeout(300)
    }
  } finally {
    await client.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
  return { shown: median(shown), legend: median(legend), table: median(table), all: shown.map((x) => Math.round(x)) }
}

/** One first choice of an election layer, file and all, with the slower processor. Reported, with no limit. */
async function timeFirstElectionChoice(page, client) {
  await openMap(page)
  await scrollToMap(page)
  await client.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  try {
    return await page.evaluate(async () => {
      const root = document.querySelector('[data-map-root]')
      const select = document.getElementById('map-layer')
      const t0 = performance.now()
      select.value = 'turnout'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((done) => {
        const poll = () => (root.getAttribute('data-layer') === 'turnout' ? requestAnimationFrame(() => setTimeout(done)) : setTimeout(poll, 2))
        poll()
      })
      return performance.now() - t0
    })
  } finally {
    await client.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
}

// ─── Extra views ────────────────────────────────────────────────────────────
/**
 * A phone turned on its side (812 x 375), zoomed to Gauteng. A zoomed map
 * takes every touch, so the page must leave room beside or below it: a
 * one-finger swipe off the map scrolls the page until the map is gone.
 */
/**
 * The map's CSS must not reach other pages. The matric story on /insights has a
 * section with id="provinces", the same id as the map's province layer.
 */
async function checkOtherPagesUntouched(browser) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  try {
    await page.goto(`${BASE}/insights/matric-results-2025`, { waitUntil: 'load' })
    const events = await page.$eval('#provinces', (el) => getComputedStyle(el).pointerEvents)
    expect(events === 'auto', `the story section #provinces has pointer-events ${events}`)
  } finally {
    await context.close()
  }
}

async function checkLandscape(browser) {
  const context = await browser.newContext({ viewport: { width: 812, height: 375 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const errors = watchErrors(page)
  const client = await context.newCDPSession(page)
  try {
    await openMap(page, '?zoom=GP')
    await page.waitForSelector('[data-zoomed="GP"]')
    await scrollToMap(page)
    const frameBox = () => page.$eval('[data-status]', (el) => el.getBoundingClientRect().toJSON())
    const frame = await frameBox()
    const height = await page.evaluate(() => window.innerHeight)
    expect(frame.height <= height - 128 + 1, `the zoomed map is ${frame.height} px tall in a ${height} px window`)
    await page.screenshot({ path: join(OUT, 'map-812x375-zoomed.png') })
    const viewBefore = await settledView(page)
    const scrollBefore = await page.evaluate(() => window.scrollY)
    // Beside the map, where the page is not the map.
    const x = Math.round(Math.min(frame.right + 60, 812 - 20))
    for (let i = 0; i < 8 && (await frameBox()).bottom > 0; i++) {
      await touchGesture(client, [{ x, y: 300 }], [{ x, y: 60 }], 8)
      await page.waitForTimeout(250)
    }
    const after = await frameBox()
    const scrollAfter = await page.evaluate(() => window.scrollY)
    await page.screenshot({ path: join(OUT, 'map-812x375-scrolled-past.png') })
    expect(scrollAfter - scrollBefore >= 100, `swiping beside the zoomed map scrolled ${scrollAfter - scrollBefore} px`)
    expect(after.bottom <= 0, `the map is still on screen after scrolling (bottom ${after.bottom})`)
    expect((await settledView(page)) === viewBefore, 'swiping beside the map moved it')
    expect(errors.length === 0, errors.join('\n'))
  } finally {
    await context.close()
  }
}


async function checkWithoutJavaScript(browser) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(`${BASE}/map`)
  const state = await page.evaluate(() => ({
    rows: document.querySelectorAll('#map-table tbody tr').length,
    preview: document.querySelector('svg[role="img"] title')?.textContent ?? '',
    scroll: document.documentElement.scrollWidth,
    width: window.innerWidth,
  }))
  await page.screenshot({ path: join(OUT, 'map-375-no-javascript.png') })
  await context.close()
  expect(state.rows === PLACES, `${state.rows} table rows without JavaScript`)
  expect(/provinces/.test(state.preview), 'no province outline without JavaScript')
  expect(state.scroll <= state.width, 'the page scrolls sideways without JavaScript')
}

async function checkFetchFailure(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const errors = watchErrors(page)
  let block = true
  let message
  let rows
  try {
    await page.route('**/*.svg', (route) => (block && /municipalities/.test(route.request().url()) ? route.abort() : route.continue()))
    await page.goto(`${BASE}/map`)
    await page.waitForSelector('[data-status="error"]', { timeout: 15000 })
    message = await page.textContent('[data-status="error"] [role="alert"]')
    rows = await page.$$eval('#map-table tbody tr', (r) => r.length)
    await page.screenshot({ path: join(OUT, 'map-1280-fetch-error.png') })
    block = false
    await page.getByRole('button', { name: 'Try again' }).click({ timeout: 15000 })
    await page.waitForSelector('[data-status="ready"] [data-map-root][data-layer]', { timeout: 15000 })
  } finally {
    // A route still handling a request can hold up closing; drop the handlers first.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await context.close()
  }
  expect(/could not load/.test(message ?? ''), 'no error message when the shapes fail to load')
  expect(rows === PLACES, 'the table is not complete when the shapes fail')
  // The blocked request itself is the only error allowed here.
  const other = errors.filter((e) => !/ERR_FAILED/.test(e))
  expect(other.length === 0, other.join('\n'))
}

// ─── Run ────────────────────────────────────────────────────────────────────

// A filter that matches no check would run nothing and look like a pass.
if (ONLY && ONLY !== 'timing' && !CHECKS.some((check) => check.name.includes(ONLY))) {
  console.error(`--only "${ONLY}" matches no check, so nothing was run. Map check failed.`)
  process.exit(1)
}

/**
 * Fails after `ms` instead of waiting forever. Closing a browser or context
 * and a check as a whole have no timeout of their own; a full run once hung
 * for an hour after its last screenshot, with nothing printed (M10).
 */
function withTimeout(promise, ms, what) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new CheckFailure(`${what} took more than ${ms / 1000} s`)), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}
/** The longest one check may take in one view. The longest, a full game, takes about a minute. */
const CHECK_LIMIT_MS = 4 * 60 * 1000
const CLOSE_LIMIT_MS = 30 * 1000

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const results = []
// Printed as they come, so a run that stops shows how far it got.
results.push = (...lines) => {
  for (const line of lines) console.log(line)
  return Array.prototype.push.apply(results, lines)
}
let failed = false
try {
  for (const view of VIEWS) {
    const context = await browser.newContext(view.options)
    await applyTheme(context, view.theme)
    const page = await context.newPage()
    const client = await context.newCDPSession(page)
    const errors = watchErrors(page)
    for (const check of CHECKS) {
      if (ONLY && !check.name.includes(ONLY)) continue
      try {
        await withTimeout(check.run({ page, view, client, context }), CHECK_LIMIT_MS, `${view.name}: ${check.name}`)
        expect(errors.length === 0, errors.join('\n'))
        results.push(`pass  ${view.name}  ${check.name}`)
      } catch (e) {
        failed = true
        results.push(`FAIL  ${view.name}  ${check.name}: ${e instanceof CheckFailure ? e.message : e.stack}`)
        errors.length = 0
      }
    }
    if (view.theme === 'light' && (!ONLY || ONLY === 'timing')) {
      const width = view.options.viewport.width
      // At national view, and zoomed to Gauteng (M6), where more of each shape is drawn.
      const elections = ['turnout', 'pr-leader']
      for (const [where, query, pair] of [
        ['national', ''],
        ['zoomed to Gauteng', '?zoom=GP'],
        ['between the election layers, national', '', elections],
        ['between a census and the party layer, national', '', ['pr-leader', 'flush-toilet']],
      ]) {
        try {
          const t = await withTimeout(timeLayerChange(page, client, query, pair), CHECK_LIMIT_MS, `${width}: layer change timing ${where}`)
          const ok = t.shown <= LAYER_CHANGE_LIMIT_MS
          if (!ok) failed = true
          results.push(
            `${ok ? 'pass' : 'FAIL'}  ${width}  layer change ${where} at ${THROTTLE}x slower processor, median of ${RUNS}: ` +
              `${t.shown.toFixed(1)} ms to the frame with the new colours (limit ${LAYER_CHANGE_LIMIT_MS}; runs ${t.all.join(', ')}). ` +
              `The legend and panel followed after ${t.legend.toFixed(0)} ms, the table after ${t.table.toFixed(0)} ms.`,
          )
        } catch (e) {
          failed = true
          results.push(`FAIL  ${width}  layer change timing ${where}: ${e.stack}`)
        }
      }
      try {
        const first = await withTimeout(timeFirstElectionChoice(page, client), CHECK_LIMIT_MS, `${width}: first election choice timing`)
        results.push(`info  ${width}  first choice of an election layer at ${THROTTLE}x, its file included (local server): ${first.toFixed(0)} ms`)
      } catch (e) {
        failed = true
        results.push(`FAIL  ${width}  first election choice timing: ${e.stack}`)
      }
    }
    await withTimeout(context.close(), CLOSE_LIMIT_MS, `closing the ${view.name} view`)
  }
  for (const [name, run] of ONLY ? [] : [
    ['the election file fails on a phone, the map says so, and a retry works (M8)', checkElectionFailure],
    ['works without JavaScript', checkWithoutJavaScript],
    ['a landscape phone can scroll past the zoomed map', checkLandscape],
    ["the map's CSS leaves a story's #provinces section alone", checkOtherPagesUntouched],
    ['shows an error and retries when the shapes fail', checkFetchFailure],
  ]) {
    try {
      await withTimeout(run(browser), CHECK_LIMIT_MS, name)
      results.push(`pass  ${name}`)
    } catch (e) {
      failed = true
      results.push(`FAIL  ${name}: ${e instanceof CheckFailure ? e.message : e.stack}`)
    }
  }
} finally {
  try {
    await withTimeout(browser.close(), CLOSE_LIMIT_MS, 'closing the browser')
  } catch (e) {
    // Every check has finished by now, so a slow close says nothing about the page. On the
    // development laptop, Edge showing a blank page once took 15 s to close. It is reported,
    // not failed, and the exit below still ends the run.
    results.push(`warn  ${e.message}, after every check had finished. Check for a leftover headless Edge.`)
  }
}

console.log(`Screenshots: ${OUT}`)
if (failed) {
  console.error('Map check failed.')
  process.exit(1)
}
// Only a full run may say the map passed.
if (ONLY) console.log(`Partial run only (--only "${ONLY}"): ${results.length} result(s), none failed. This is not the map check: run it without --only.`)
else console.log('Map check passed.')
// A browser that did not close would otherwise keep the process alive.
process.exit(0)
