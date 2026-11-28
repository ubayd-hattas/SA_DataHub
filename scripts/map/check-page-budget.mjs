// Checks the built /map page against its budget (docs/plan-map.md). npm runs it
// after every `npm run build` (the postbuild script), so a page that breaks the
// budget fails the build. Do not raise the limit: make the page smaller.
import { readFileSync } from 'node:fs'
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
