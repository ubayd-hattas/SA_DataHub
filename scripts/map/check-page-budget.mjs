// Checks the built /map page against its budget (docs/plan-map.md). npm runs it
// after every `npm run build` (the postbuild script), so a page that breaks the
// budget fails the build. Do not raise the limit: make the page smaller.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

// The built HTML includes Next's embedded copy of the page data.
const LIMIT = 45 * 1024
const PAGE = '.next/server/app/map.html'

function fail(message) {
  console.error(`Map page check failed: ${message}`)
  process.exit(1)
}

let html
try {
  html = readFileSync(PAGE, 'utf8')
} catch {
  // On Vercel the built page is not at this path when postbuild runs (seen on a
  // preview, 29 November 2026). CI runs the same build and does check it, so
  // only Vercel may skip. A page that is there is checked everywhere.
  if (process.env.VERCEL) {
    console.log(`Map page check skipped on Vercel: ${PAGE} is not there. CI checks it.`)
    process.exit(0)
  }
  fail(`${PAGE} was not built. /map must be a static page.`)
}

const bytes = gzipSync(html).length
if (bytes > LIMIT) fail(`${PAGE} is ${bytes} bytes gzip. The limit is ${LIMIT}.`)

const shapes = readFileSync('src/data/geo/municipalities.svg', 'utf8')
const paths = [...shapes.matchAll(/<path id="m-[^"]+" d="([^"]+)"/g)].map((m) => m[1])
if (paths.length === 0) fail('no municipal shapes were found to compare against.')
const found = paths.filter((d) => html.includes(d)).length
if (found > 0) fail(`${PAGE} contains ${found} municipal shapes. They must stay out of the HTML.`)

console.log(`Map page check passed: ${PAGE} is ${bytes} bytes gzip (limit ${LIMIT}), with no municipal shapes.`)

// The map's own JavaScript: the chunks the /map page loads that the root
// layout does not, read from Next's client reference manifest. Shared chunks
// (React, Next, the layout) are not counted. Chunks a page loads only on
// demand (the game, later) are not entry chunks and have their own limit.
const JS_LIMIT = 15 * 1024
const MANIFEST = '.next/server/app/map/page_client-reference-manifest.js'
const sandbox = {}
try {
  new Function('self', 'globalThis', readFileSync(MANIFEST, 'utf8'))(sandbox, sandbox)
} catch {
  // As for the page above: only Vercel may skip, because CI runs this check.
  if (process.env.VERCEL) {
    console.log(`Map JavaScript check skipped on Vercel: ${MANIFEST} is not there. CI checks it.`)
    process.exit(0)
  }
  fail(`${MANIFEST} could not be read, so the map's JavaScript was not measured.`)
}
const entries = sandbox.__RSC_MANIFEST?.['/map/page']?.entryJSFiles ?? {}
const entry = (suffix) => Object.entries(entries).find(([key]) => key.endsWith(suffix))?.[1]
const pageFiles = entry('/src/app/map/page')
const layoutFiles = entry('/src/app/layout')
if (!pageFiles || !layoutFiles) fail(`${MANIFEST} lists no entry chunks for the /map page or the root layout.`)
const own = pageFiles.filter((file) => !layoutFiles.includes(file))
if (own.length === 0) fail('the /map page has no chunks of its own. Did the map stop loading MapExplorer?')
const sizes = own.map((file) => ({ file, bytes: gzipSync(readFileSync(`.next/${file}`)).length }))
const jsBytes = sizes.reduce((sum, s) => sum + s.bytes, 0)
const detail = sizes.map((s) => `${s.file} ${s.bytes}`).join(', ')
if (jsBytes > JS_LIMIT) fail(`the map's own JavaScript is ${jsBytes} bytes gzip (${detail}). The limit is ${JS_LIMIT}.`)
console.log(`Map JavaScript check passed: ${jsBytes} bytes gzip in ${own.length} chunk(s) beyond the layout's (limit ${JS_LIMIT}): ${detail}.`)

// The game (M9): one chunk the page downloads only when the reader presses
// "Play a game" or opens a ?game= link. It is found by words that only the
// game's three files contain. It must not be an entry chunk of /map or the
// layout, and it has its own limit.
const GAME_LIMIT = 10 * 1024
const GAME_FILES = {
  'src/components/map/MapGame.tsx': 'Everyone gets the same set today',
  'src/lib/map-game.ts': 'Which fell by less?',
  'src/lib/map-game-neighbours.ts': readFileSync('src/lib/map-game-neighbours.ts', 'utf8').match(/NEIGHBOURS = '([^']{24})/)?.[1],
}
const CHUNKS = '.next/static/chunks'
let chunkFiles
try {
  chunkFiles = readdirSync(CHUNKS, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join(CHUNKS, f).replace(/\\/g, '/'))
} catch {
  if (process.env.VERCEL) {
    console.log(`Map game check skipped on Vercel: ${CHUNKS} is not there. CI checks it.`)
    process.exit(0)
  }
  fail(`${CHUNKS} could not be read, so the game's chunk was not measured.`)
}
const entryFiles = new Set(Object.values(entries).flat().map((f) => `.next/${f}`.replace(/\\/g, '/')))
const gameChunks = new Map()
for (const [source, words] of Object.entries(GAME_FILES)) {
  if (!words) fail(`no words were found to recognise ${source} by.`)
  const found = chunkFiles.filter((f) => readFileSync(f, 'utf8').includes(words))
  if (found.length === 0) fail(`no chunk contains ${source}. Did the game stop loading, or did its words change?`)
  for (const f of found) {
    if (entryFiles.has(f)) fail(`${source} is in ${f}, an entry chunk of /map, so the game would load before the reader asks for it.`)
    gameChunks.set(f, gzipSync(readFileSync(f)).length)
  }
}
const gameBytes = [...gameChunks.values()].reduce((a, b) => a + b, 0)
const gameDetail = [...gameChunks].map(([f, b]) => `${f.replace('.next/', '')} ${b}`).join(', ')
if (gameBytes > GAME_LIMIT) fail(`the game is ${gameBytes} bytes gzip (${gameDetail}). The limit is ${GAME_LIMIT}.`)
console.log(`Map game check passed: ${gameBytes} bytes gzip in ${gameChunks.size} chunk(s) loaded on demand, none of them an entry chunk (limit ${GAME_LIMIT}): ${gameDetail}.`)
