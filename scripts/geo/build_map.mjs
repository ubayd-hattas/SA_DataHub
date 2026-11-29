// Builds the map shapes from the Municipal Demarcation Board's local
// municipality layer. Run by hand, not in CI:
//
//   node scripts/geo/build_map.mjs            use the cached download if present
//   node scripts/geo/build_map.mjs --refresh  download again first
//   node scripts/geo/build_map.mjs --accept-hash
//                                           accept a download whose SHA-256 differs
//                                           from the one recorded in map-index.json
//
// It writes two files:
//   src/data/geo/municipalities.svg  one <path id="m-CODE"> per municipality and
//                                    province outlines in <g id="provinces">
//   src/data/geo/map-index.json      boxes, label points, sizes, neighbours,
//                                    dropped parts and source details
//
// The raw download is cached in scripts/geo/.cache/, which git ignores. It is
// never committed. The site does not offer the geometry as a dataset download
// or API. The simplified files are public in this repository and are sent to
// browsers to draw the map; they carry the MDB credit and are not the MDB's
// original data.
//
// Hash check: the SHA-256 of the cached GeoJSON (as this script writes it) must
// equal source.sha256 in map-index.json. If the MDB changes the layer, the hash
// changes and the build stops. To accept the new data, look at what changed
// (feature count, codes, the layer's dataLastEditDate), then run again with
// --accept-hash. The new hash and fetch date are written to map-index.json, and
// the change shows up in the git diff for review.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mapshaper from 'mapshaper'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CACHE_DIR = join(ROOT, 'scripts', 'geo', '.cache')
const RAW_FILE = join(CACHE_DIR, 'mdb-local-municipalities.geojson')
const RAW_META = join(CACHE_DIR, 'mdb-local-municipalities.meta.json')
const OUT_DIR = join(ROOT, 'src', 'data', 'geo')
const SVG_FILE = join(OUT_DIR, 'municipalities.svg')
const INDEX_FILE = join(OUT_DIR, 'map-index.json')
const SITE_FILE = join(ROOT, 'src', 'data', 'datasets', 'municipalities.json')

const SERVICE = 'https://services7.arcgis.com/oeoyTUJC8HEeYsRB/arcgis/rest/services/LocalMunicipalities2018_Final/FeatureServer'
const LAYER_URL = `${SERVICE}/0`
const ITEM_ID = '27bbdd5b041b4ba6b5707dfed5aa3923'
const PAGE_SIZE = 50
const UA = 'SADataHubBot/1.0 (+https://sadatahub.tech/methodology)'

// Albers equal-area conic with the standard parallels usually used for South Africa.
const PROJECTION = '+proj=aea +lat_1=-24 +lat_2=-33 +lat_0=0 +lon_0=25 +x_0=0 +y_0=0 +datum=WGS84 +units=m'
// Width of the output frame in SVG units. Coordinates are whole numbers in it.
const FRAME_WIDTH = 1000
// Simplification for the municipal shapes and for the small province preview.
// The interval is in projected metres; one frame unit is about 1.6 km. A finer
// setting (such as 4%) keeps points closer together than one unit, and rounding
// then turns smooth lines into small stair steps without adding real detail.
const SIMPLIFY = 'interval=700'
const PREVIEW_SIMPLIFY = '1%'
// The national view is drawn this wide on a phone; on-screen sizes use it.
const PHONE_WIDTH_PX = 375
// Parts whose centre lies outside this box (degrees) are far offshore and are
// dropped, so they do not stretch the map. Mainland South Africa fits inside it.
const MAINLAND = { west: 16, east: 33.5, south: -35.5, north: -22 }

const args = new Set(process.argv.slice(2))

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return res.json()
}

// Downloads every feature at full resolution, a page at a time, in a stable order.
async function download() {
  const layer = await getJson(`${LAYER_URL}?f=json`)
  const item = await getJson(`https://www.arcgis.com/sharing/rest/content/items/${ITEM_ID}?f=json`)
  if (!item.created) throw new Error(`Item ${ITEM_ID} has no created date`)
  const features = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const params = new URLSearchParams({
      where: '1=1',
      outFields: 'CAT_B,PROVINCE,MUNICNAME',
      orderByFields: 'FID ASC',
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
      outSR: '4326',
      returnGeometry: 'true',
      f: 'geojson',
    })
    const page = await getJson(`${LAYER_URL}/query?${params}`)
    if (!Array.isArray(page.features)) throw new Error(`Unexpected reply at offset ${offset}`)
    features.push(...page.features)
    const more = page.exceededTransferLimit || page.properties?.exceededTransferLimit
    if (!more && page.features.length < PAGE_SIZE) break
    if (page.features.length === 0) break
  }
  const text = JSON.stringify({ type: 'FeatureCollection', features })
  mkdirSync(CACHE_DIR, { recursive: true })
  writeFileSync(RAW_FILE, text)
  const meta = {
    fetched: new Date().toISOString().slice(0, 10),
    layerName: layer.name,
    itemCreated: new Date(item.created).toISOString().slice(0, 10),
    dataLastEditDate: layer.editingInfo?.dataLastEditDate
      ? new Date(layer.editingInfo.dataLastEditDate).toISOString().slice(0, 10)
      : null,
  }
  writeFileSync(RAW_META, JSON.stringify(meta, null, 2))
  console.log(`Downloaded ${features.length} features.`)
}

// ---- geometry helpers ----

function ringArea(ring) {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1])
  }
  return a / 2
}

function ringCentre(ring) {
  let x = 0
  let y = 0
  for (const p of ring) {
    x += p[0]
    y += p[1]
  }
  return [x / ring.length, y / ring.length]
}

function polygonsOf(geometry) {
  if (!geometry) return []
  if (geometry.type === 'Polygon') return [geometry.coordinates]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates
  throw new Error(`Unexpected geometry type ${geometry.type}`)
}

function asGeometry(polygons) {
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons }
}

const round1 = (n) => Math.round(n * 10) / 10

// Drops parts that lie far offshore and records them.
function dropOffshore(features) {
  const dropped = []
  for (const f of features) {
    const kept = []
    for (const poly of polygonsOf(f.geometry)) {
      const [lon, lat] = ringCentre(poly[0])
      const inside = lon >= MAINLAND.west && lon <= MAINLAND.east && lat >= MAINLAND.south && lat <= MAINLAND.north
      if (inside) kept.push(poly)
      else {
        dropped.push({
          id: f.properties.CAT_B,
          centre: [round1(lon), round1(lat)],
          vertices: poly.reduce((n, r) => n + r.length, 0),
          reason: 'Far offshore; drawing it would stretch the national map.',
        })
      }
    }
    f.geometry = asGeometry(kept)
  }
  return dropped
}

// ---- SVG path encoding ----

// Encodes rings of integer points as compact relative path commands.
function pathData(polygons) {
  let d = ''
  for (const poly of polygons) {
    for (const ring of poly) {
      const pts = []
      for (const p of ring) {
        const last = pts[pts.length - 1]
        if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p)
      }
      if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop()
      // A point on the straight line between its neighbours draws nothing, so it
      // is left out of the path. This happens after neighbours are found, and the
      // drawn outline is the same, so shared borders still meet.
      for (let i = pts.length - 2; i >= 1; i--) {
        const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]
        const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
        const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])
        if (cross === 0 && dot > 0) pts.splice(i, 1)
      }
      if (pts.length < 3) continue
      let s = `M${pts[0][0]} ${pts[0][1]}l`
      let prev = pts[0]
      let first = true
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - prev[0]
        const dy = pts[i][1] - prev[1]
        // A minus sign separates numbers on its own.
        if (!first && dx >= 0) s += ' '
        s += String(dx)
        if (dy >= 0) s += ' '
        s += String(dy)
        prev = pts[i]
        first = false
      }
      d += `${s}z`
    }
  }
  return d
}

// Rounding to whole units can fold a stretch of border back on itself, leaving
// a zero-width spike (a point where the line turns straight back). Neighbours
// share the same points, so removing spikes the same way keeps them matched.
function removeSpikes(ring) {
  const r = ring.slice()
  let changed = true
  while (changed && r.length >= 3) {
    changed = false
    for (let i = 0; i < r.length && r.length >= 3; i++) {
      const a = r[(i - 1 + r.length) % r.length]
      const b = r[i]
      const c = r[(i + 1) % r.length]
      const cross = (a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0])
      const dot = (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])
      if (cross === 0 && dot > 0) {
        r.splice(i, 1)
        // The two neighbours of the removed point may now be equal.
        const j = (i - 1 + r.length) % r.length
        const k = i % r.length
        if (r.length > 1 && r[j][0] === r[k][0] && r[j][1] === r[k][1]) r.splice(k, 1)
        changed = true
        i = Math.max(-1, i - 3)
      }
    }
  }
  return r
}

// Turns projected polygons into the integer frame, dropping repeated points.
function toFrame(polygons, frame) {
  const out = []
  for (const poly of polygons) {
    const rings = []
    for (const ring of poly) {
      let r = []
      for (const [x, y] of ring) {
        const p = [Math.round((x - frame.minX) * frame.k), Math.round((frame.maxY - y) * frame.k)]
        const last = r[r.length - 1]
        if (!last || last[0] !== p[0] || last[1] !== p[1]) r.push(p)
      }
      if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop()
      r = removeSpikes(r)
      if (r.length >= 3 && ringArea(r) !== 0) rings.push(r)
    }
    if (rings.length) out.push(rings)
  }
  return out
}

function bboxOf(polygons) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const poly of polygons) {
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  return [minX, minY, maxX, maxY]
}

function polygonArea(polygons) {
  let a = 0
  for (const poly of polygons) {
    a += Math.abs(ringArea(poly[0]))
    for (const hole of poly.slice(1)) a -= Math.abs(ringArea(hole))
  }
  return a
}

function pointInRing([x, y], ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// Even-odd test over every ring of the shape, the same rule the tests use.
function pointInPolygons(p, polygons) {
  let inside = false
  for (const poly of polygons) for (const ring of poly) if (pointInRing(p, ring)) inside = !inside
  return inside
}

// Undirected segments of every ring, for finding shared borders.
function segmentsOf(polygons) {
  const segs = []
  for (const poly of polygons) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        const ka = `${a[0]},${a[1]}`
        const kb = `${b[0]},${b[1]}`
        segs.push({ key: ka < kb ? `${ka};${kb}` : `${kb};${ka}`, len: Math.hypot(b[0] - a[0], b[1] - a[1]) })
      }
    }
  }
  return segs
}

// Shared border length in metres between each pair of municipalities, from the
// full-resolution download. The MDB layer is topologically clean: neighbours
// use identical vertices along a shared border, so a segment that appears in two
// shapes is shared border. Pairs that meet only at a corner share no segment and
// are not neighbours. Short borders that simplification or rounding hides are
// still counted, because this runs before either.
function rawTopology(features) {
  const EARTH_RADIUS_M = 6371008.8
  const rad = Math.PI / 180
  const metres = (a, b) => {
    const dx = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad) * EARTH_RADIUS_M
    const dy = (b[1] - a[1]) * rad * EARTH_RADIUS_M
    return Math.hypot(dx, dy)
  }
  const owners = new Map()
  for (const f of features) {
    for (const poly of polygonsOf(f.geometry)) {
      for (const ring of poly) {
        for (let i = 0; i < ring.length - 1; i++) {
          const ka = `${ring[i][0]},${ring[i][1]}`
          const kb = `${ring[i + 1][0]},${ring[i + 1][1]}`
          if (ka === kb) continue
          const key = ka < kb ? `${ka};${kb}` : `${kb};${ka}`
          const entry = owners.get(key) ?? { ids: new Set(), len: metres(ring[i], ring[i + 1]) }
          entry.ids.add(f.properties.id)
          owners.set(key, entry)
        }
      }
    }
  }
  const shared = new Map()
  let unsharedMetres = 0
  let segmentsInThreeOrMore = 0
  for (const { ids, len } of owners.values()) {
    const list = [...ids]
    if (list.length === 1) unsharedMetres += len
    if (list.length > 2) segmentsInThreeOrMore++
    for (const a of list) {
      for (const b of list) {
        if (a !== b) shared.set(`${a}|${b}`, (shared.get(`${a}|${b}`) ?? 0) + len)
      }
    }
  }
  return { shared, unsharedKm: Math.round(unsharedMetres / 1000), segmentsInThreeOrMore }
}

// A label point that lies inside the drawn shape. Tries mapshaper's inner
// point, then the centre of the box, then the inside grid point nearest the
// inner point. Throws if none is inside.
function labelPoint(id, inner, polys, bbox) {
  const candidates = []
  if (inner) candidates.push(inner)
  candidates.push([Math.round((bbox[0] + bbox[2]) / 2), Math.round((bbox[1] + bbox[3]) / 2)])
  for (const p of candidates) if (pointInPolygons(p, polys)) return p
  const target = candidates[0]
  let best = null
  for (let x = bbox[0]; x <= bbox[2]; x++) {
    for (let y = bbox[1]; y <= bbox[3]; y++) {
      if (!pointInPolygons([x, y], polys)) continue
      const d = Math.hypot(x - target[0], y - target[1])
      if (!best || d < best.d) best = { p: [x, y], d }
    }
  }
  if (!best) throw new Error(`No label point inside ${id}`)
  return best.p
}

// Picks the neighbour in each compass direction from the label points. A
// candidate must lie within 60 degrees of the direction; the closest angle
// wins, and a longer shared border (in km) breaks near ties.
function compassOf(id, places, shared) {
  const here = places[id].label
  const dirs = { n: -Math.PI / 2, e: 0, s: Math.PI / 2, w: Math.PI }
  const out = {}
  for (const [dir, target] of Object.entries(dirs)) {
    let best = null
    for (const other of places[id].neighbours) {
      const there = places[other].label
      const angle = Math.atan2(there[1] - here[1], there[0] - here[0])
      let diff = Math.abs(angle - target)
      if (diff > Math.PI) diff = 2 * Math.PI - diff
      if (diff > Math.PI / 3) continue
      const score = diff - 0.15 * Math.log1p((shared.get(`${id}|${other}`) ?? 0) / 1000)
      if (!best || score < best.score) best = { other, score }
    }
    out[dir] = best ? best.other : null
  }
  return out
}

// ---- main ----

if (args.has('--refresh') || !existsSync(RAW_FILE)) await download()

const rawText = readFileSync(RAW_FILE, 'utf8')
const rawMeta = JSON.parse(readFileSync(RAW_META, 'utf8'))
const hash = sha256(rawText)
const previous = existsSync(INDEX_FILE) ? JSON.parse(readFileSync(INDEX_FILE, 'utf8')) : null
const expected = previous?.source?.sha256
if (expected !== hash && !args.has('--accept-hash')) {
  console.error(`The download's SHA-256 is ${hash}.`)
  console.error(expected ? `map-index.json records ${expected}.` : 'map-index.json records no hash yet.')
  console.error('Check what changed in the MDB layer, then run again with --accept-hash to accept it.')
  process.exit(1)
}
const fetched = expected === hash && previous?.source?.fetched ? previous.source.fetched : rawMeta.fetched
// The last date a download was compared with the recorded hash. A --refresh
// that returns the same data moves this forward and leaves `fetched` alone.
// It is never before `fetched`: --accept-hash on an older cache would otherwise
// keep a check date from before the data now recorded was downloaded.
const checkedBefore = args.has('--refresh') ? rawMeta.fetched : (previous?.source?.lastChecked ?? fetched)
const lastChecked = checkedBefore < fetched ? fetched : checkedBefore

// A cache made before the script read this date keeps the one already recorded.
const publishedOn = rawMeta.itemCreated ?? previous?.source?.publishedOn
if (!publishedOn) throw new Error('No publication date for the item. Run again with --refresh.')

const site = JSON.parse(readFileSync(SITE_FILE, 'utf8')).municipalities
const siteById = new Map(site.map((m) => [m.id, m]))
const raw = JSON.parse(rawText)
const codes = raw.features.map((f) => f.properties.CAT_B)
const missing = site.filter((m) => !codes.includes(m.id)).map((m) => m.id)
const extra = codes.filter((c) => !siteById.has(c))
if (missing.length || extra.length || codes.length !== site.length) {
  throw new Error(`Codes differ from the site. Missing: ${missing.join(' ')}; extra: ${extra.join(' ')}`)
}
// The site's province codes (GP, LP) differ from the layer's (GT, LIM); the site's are used.
for (const f of raw.features) f.properties = { id: f.properties.CAT_B, province: siteById.get(f.properties.CAT_B).province }

const dropped = dropOffshore(raw.features)
const topology = rawTopology(raw.features)

const simplify = `-simplify ${SIMPLIFY} keep-shapes`
const result = await mapshaper.applyCommands(
  [
    '-i raw.json name=munis',
    `-proj ${PROJECTION}`,
    simplify,
    '-o munis.json format=geojson',
    '-dissolve province target=munis + name=provinces',
    '-o provinces.json format=geojson target=provinces',
    `-simplify ${PREVIEW_SIMPLIFY} keep-shapes target=provinces`,
    '-o preview.json format=geojson target=provinces',
  ].join(' '),
  { 'raw.json': raw },
)
const parse = (name) => JSON.parse(result[name].toString())
const munis = parse('munis.json').features
const provinces = parse('provinces.json').features
const preview = parse('preview.json').features

// Frame: scale the projected extent to FRAME_WIDTH units, y pointing down.
let ext = [Infinity, Infinity, -Infinity, -Infinity]
for (const f of munis) {
  const b = bboxOf(polygonsOf(f.geometry))
  ext = [Math.min(ext[0], b[0]), Math.min(ext[1], b[1]), Math.max(ext[2], b[2]), Math.max(ext[3], b[3])]
}
const frame = { minX: ext[0], maxY: ext[3], k: FRAME_WIDTH / (ext[2] - ext[0]) }
const viewBox = [0, 0, FRAME_WIDTH, Math.round((ext[3] - ext[1]) * frame.k)]
const pxPerUnit = PHONE_WIDTH_PX / FRAME_WIDTH

const framed = new Map(munis.map((f) => [f.properties.id, toFrame(polygonsOf(f.geometry), frame)]))

// Label points: mapshaper's inner point on the simplified projected shapes.
const labels = await mapshaper.applyCommands('-i munis.json -points inner -o labels.json format=geojson', {
  'munis.json': result['munis.json'],
})
const labelById = new Map(
  JSON.parse(labels['labels.json'].toString()).features.map((f) => {
    const [x, y] = f.geometry.coordinates
    return [f.properties.id, [Math.round((x - frame.minX) * frame.k), Math.round((frame.maxY - y) * frame.k)]]
  }),
)

// A check on the simplified, rounded shapes: segments used by one shape only
// (the outer border, coast and Lesotho), and segments used by three or more,
// which would mean shapes overlap.
const owners = new Map()
for (const [id, polys] of framed) {
  for (const s of segmentsOf(polys)) {
    const list = owners.get(s.key) ?? []
    list.push({ id, len: s.len })
    owners.set(s.key, list)
  }
}
let unsharedLength = 0
let overShared = 0
for (const list of owners.values()) {
  const ownerIds = new Set(list.map((o) => o.id))
  if (ownerIds.size === 1) unsharedLength += list[0].len
  if (ownerIds.size > 2) overShared++
}

const ids = [...site.map((m) => m.id)].sort()
const places = {}
for (const id of ids) {
  const polys = framed.get(id)
  const bbox = bboxOf(polys)
  const label = labelPoint(id, labelById.get(id), polys, bbox)
  const neighbours = ids.filter((o) => o !== id && topology.shared.has(`${id}|${o}`))
  places[id] = {
    province: siteById.get(id).province,
    label,
    bbox,
    screenPx: {
      w: round1((bbox[2] - bbox[0]) * pxPerUnit),
      h: round1((bbox[3] - bbox[1]) * pxPerUnit),
      side: round1(Math.sqrt(polygonArea(polys)) * pxPerUnit),
    },
    neighbours,
  }
}
for (const id of ids) places[id].compass = compassOf(id, places, topology.shared)

const provincePaths = provinces
  .map((f) => ({ id: f.properties.province, polys: toFrame(polygonsOf(f.geometry), frame) }))
  .sort((a, b) => a.id.localeCompare(b.id))
const previewById = new Map(preview.map((f) => [f.properties.province, pathData(toFrame(polygonsOf(f.geometry), frame))]))

const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}">` +
  `<g id="municipalities">` +
  ids.map((id) => `<path id="m-${id}" d="${pathData(framed.get(id))}"/>`).join('') +
  `</g><g id="provinces" fill="none">` +
  provincePaths.map((p) => `<path id="p-${p.id}" d="${pathData(p.polys)}"/>`).join('') +
  `</g></svg>\n`

const index = {
  note: 'Generated by scripts/geo/build_map.mjs. Do not edit by hand. Geometry is not under the MIT licence: see LICENSE-boundaries.md.',
  viewBox,
  projection: PROJECTION,
  phoneWidthPx: PHONE_WIDTH_PX,
  provinces: Object.fromEntries(
    provincePaths.map((p) => [p.id, { bbox: bboxOf(p.polys), outline: previewById.get(p.id) }]),
  ),
  neighbourRule:
    'Two places are neighbours when they share a border of non-zero length in the full-resolution MDB layer (at least one identical segment, found before simplification). Places that meet only at a corner are not neighbours. The lists are symmetric. Compass neighbours (n, e, s, w) are chosen from that list by the direction between label points, within 60 degrees, and may be null.',
  topologyCheck: {
    rawUnsharedKm: topology.unsharedKm,
    rawSegmentsInThreeOrMoreShapes: topology.segmentsInThreeOrMore,
    drawnUnsharedUnits: Math.round(unsharedLength),
    drawnSegmentsInThreeOrMoreShapes: overShared,
    note: 'Unshared means border used by one shape only: the national border, the coast and the border with Lesotho. Segments in three or more shapes would mean overlapping shapes. Drawn figures are measured before collinear points are left out of the paths.',
  },
  places,
  dropped,
  source: {
    publisher: 'Municipal Demarcation Board',
    title: 'MDB Local Municipalities 2021',
    itemId: ITEM_ID,
    url: `https://dataportal-mdb-sa.opendata.arcgis.com/datasets/${ITEM_ID}_0/about`,
    serviceUrl: LAYER_URL,
    layerName: rawMeta.layerName,
    publishedOn,
    publishedOnNote:
      'The date the item was created on the MDB’s ArcGIS portal (the item’s "created" field). It is not the date the boundaries were set or took effect.',
    layerDataLastEdited: rawMeta.dataLastEditDate,
    sha256: hash,
    hashOf: 'The GeoJSON written by build_map.mjs from all pages of the layer query (outSR 4326, ordered by FID).',
    fetched,
    lastChecked,
    licence:
      'Public use allowed, including in research, publications and applications, with the MDB credited as producer and custodian. The data may not be sold or appropriated for commercial use, and a changed version may not be passed on as the MDB’s product. See LICENSE-boundaries.md.',
    credit: 'Boundaries: Municipal Demarcation Board, simplified by SA Data Hub, not the MDB’s original',
    acknowledgement: 'The Municipal Demarcation Board is the producer and custodian of the municipal boundary data.',
    // Checked on 28 November 2026 from the item and layer metadata. Update by hand if the layer changes.
    vintage: {
      checked: '2026-11-28',
      verified: [
        'The ArcGIS item is titled "MDB Local Municipalities 2021". Its summary says the 2021 boundaries came into effect in 2021 after minor technical adjustments.',
        'The service layer it points to is named LocalMunicipalities2018_Final. The item description still speaks of the "Local Municipalities 2018 shapefile", and its credits read "Municipal Demarcation Board, 2018".',
        'Every feature has DATE 2019-06-25. The layer reports its data last edited on 2023-12-12.',
        'The Shape__Area of all 213 features matches the MDB’s separate "MDB Local Municipalities 2019" layer (item 8367d9bf24e24bd1b1c10f7bc8385e32) to within one part in a billion.',
        'The MDB also publishes "MDB Local Municipalities 2026" (item 82c7a6d178454ddcb4dc1ef6bf2a4303), described as coming into effect on the day of the 2026 local government elections (4 November 2026). It has the same 213 codes, but 115 of the 213 Shape__Area values differ from this layer: 57 by under 0.1%, 38 by over 1%, and some by a lot (FS204 Metsimaholo about 202%, FS203 Ngwathe about 49%, LIM345 about 25%).',
      ],
      notVerified: [
        'Whether the shapes in this layer include the 2021 technical adjustments. The area match with the 2019 layer suggests the geometry is the 2018/2019 demarcation, but the MDB has not said so.',
        'Which boundaries Stats SA used for Census 2022 figures beyond its own note (municipalities.json records "2021 local government election boundaries").',
        'Which boundaries the 2026 election results on this site are reported on. If they use the 2026 demarcation, some places (FS203, FS204, LIM345 among them) are drawn here with clearly different shapes.',
      ],
    },
  },
}

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(SVG_FILE, svg)
writeFileSync(INDEX_FILE, `${JSON.stringify(index, null, 2)}\n`)

console.log(`viewBox ${viewBox.join(' ')}; one unit is ${(1 / frame.k / 1000).toFixed(2)} km`)
console.log(`SVG ${svg.length} bytes`)
console.log(`Dropped parts: ${dropped.length}`)
console.log(`Raw layer: unshared border ${topology.unsharedKm} km; segments in 3+ shapes: ${topology.segmentsInThreeOrMore}`)
console.log(`Drawn shapes: unshared border ${Math.round(unsharedLength)} units; segments in 3+ shapes: ${overShared}`)
console.log(`Neighbour pairs: ${topology.shared.size / 2}`)
