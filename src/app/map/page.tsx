/**
 * The map page (docs/plan-map.md). The server renders a province outline and
 * the full table; MapExplorer then draws the municipal shapes, and the table
 * follows the layer it shows. It is noindex and linked from nowhere until
 * launch (M12). It reads no search parameters, so it stays a static page.
 *
 * Only the province outlines from map-index.json reach the HTML. The municipal
 * shapes are fetched by the browser from their own hashed file, and the index
 * is never passed to a client component.
 */
import Link from 'next/link'
import type { Metadata } from 'next'
import { Column, PageHeader, Section, linkClass } from '@/components/editorial/Section'
import { SourceLine } from '@/components/editorial/SourceLine'
import { ElectionSource } from '@/components/elections/ElectionResults'
import mapIndex from '@/data/geo/map-index.json'
import shapesFile from '@/data/geo/municipalities.svg'
import { getAllMunicipalities } from '@/data/mock'
import { ELECTION_SOURCE, ELECTIONS_PATH } from '@/lib/elections'
import { formatLongDate } from '@/lib/explainers'
import { DEFAULT_LAYER, rankNote, tableCaption, tableLocation, tableValue } from '@/lib/map-explore'
import { CENSUS_TABLE_NAMES } from '@/lib/municipality-profile'
import { censusLayers, toClientData } from '@/lib/map-layers'
import { mapCompass, mapProvinces } from '@/lib/map-provinces'
import { buildPageMetadata } from '@/lib/seo'
import { MapExplorer } from './MapExplorer'

/** Next gives an image object, Vite (the tests) a plain address. */
const SHAPES_URL: string = typeof shapesFile === 'string' ? shapesFile : shapesFile.src

export const metadata: Metadata = buildPageMetadata({
  title: "Map of South Africa's municipalities",
  description:
    'Census 2022 measures and 2026 local election results for each of the 213 municipalities, on a map and in a table, each with its source.',
  path: '/map',
  noIndex: true,
})

/** The default layer's rows, highest value first, then by name. */
function tableRows(layers: ReturnType<typeof censusLayers>) {
  const layer = layers.find((l) => l.id === DEFAULT_LAYER)!
  const rows = getAllMunicipalities()
    .map((m) => ({ id: m.id, name: m.name, province: m.provinceName, ...layer.places[m.id] }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'en'))
  return { layer, rows }
}

function Day({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="whitespace-nowrap">
      {formatLongDate(iso)}
    </time>
  )
}

/** A margin in map units, so outlines on the frame's edge are not cut in half. */
const PREVIEW_MARGIN = 4
const [MAP_X, MAP_Y, MAP_W, MAP_H] = mapIndex.viewBox
const FRAME = { x: MAP_X - PREVIEW_MARGIN, y: MAP_Y - PREVIEW_MARGIN, width: MAP_W + 2 * PREVIEW_MARGIN, height: MAP_H + 2 * PREVIEW_MARGIN }
/** The preview and the municipal shapes share this frame, so nothing moves when one replaces the other. */
const VIEW_BOX = `${FRAME.x} ${FRAME.y} ${FRAME.width} ${FRAME.height}`

function ProvincePreview() {
  return (
    // width and height set the shape before any style loads, so nothing shifts.
    <svg viewBox={VIEW_BOX} width={FRAME.width} height={FRAME.height} role="img" aria-labelledby="map-preview-title" className="block h-full w-full">
      <title id="map-preview-title">Outline of South Africa&apos;s nine provinces</title>
      <g fill="var(--subtle)" stroke="var(--map-border)" strokeWidth="1" strokeLinejoin="round">
        {Object.entries(mapIndex.provinces).map(([code, province]) => (
          <path key={code} d={province.outline} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  )
}

const ELECTIONS_URL = '/map/elections.json'

const cell = 'py-2 align-top'
const TABLE_ID = 'map-table'

export default function MapPage() {
  const layers = censusLayers()
  const { layer, rows } = tableRows(layers)
  const boundaries = mapIndex.source
  const client = toClientData(layers)

  return (
    <>
      <Column>
        <PageHeader
          title="South Africa's municipalities"
          lede={`Eight Census 2022 measures, plus turnout and the party with the most list votes in the 2026 local election, for all ${rows.length} municipalities. On a map and in a table, each with its source.`}
        />
        <noscript>
          <p className="mb-6 text-small text-ink">
            Without JavaScript this page shows one census measure only. The other layers, including the two 2026 election
            ones, are not here. See the{' '}
            <a href={ELECTIONS_PATH} className={linkClass}>
              2026 election results
            </a>
            .
          </p>
        </noscript>
      </Column>

      {/* Wider than the text, so the key and the panel can sit beside the map on large screens. */}
      <Column wide>
        <MapExplorer
          data={client}
          shapesUrl={SHAPES_URL}
          electionsUrl={ELECTIONS_URL}
          viewBox={VIEW_BOX}
          provinces={mapProvinces()}
          compass={mapCompass(client.ids.split(','))}
          tableId={TABLE_ID}
          preview={<ProvincePreview />}
        />
      </Column>

      <Column className="pb-16">
        {/* While the table is far off screen the browser skips its layout and paint.
            That cut the paint work in the frame that recolours the map (measured 29
            November 2026). auto keeps its real height once it has been shown. */}
        <Section id="table" className="[content-visibility:auto] [contain-intrinsic-size:auto_12000px]" title={<span data-map-text="label">{layer.label}</span>}>
          <p id="rank-note" className="mb-4 text-small text-muted">
            <span data-map-text="rank-note">{rankNote(layer)}</span>{' '}
            <span data-map-ranked="">
              Municipalities that show the same figure, to one decimal, share a rank and are marked &ldquo;joint&rdquo;. The
              ranks they take up are then skipped. For example, if two places share rank 5, the next rank is 7.
            </span>
          </p>
          <div className="overflow-x-auto">
            <table id={TABLE_ID} aria-describedby="rank-note" className="w-full text-left text-small">
              <caption data-map-text="caption" className="sr-only">
                {tableCaption(layer, rows.length)}
              </caption>
              <thead>
                <tr className="border-b border-ink text-caption text-muted">
                  <th scope="col" data-map-ranked="" className="py-2 pr-1 font-medium sm:pr-2">Rank</th>
                  <th scope="col" className="px-1 py-2 font-medium sm:px-2">Municipality</th>
                  <th scope="col" className="px-1 py-2 font-medium sm:px-2">Province</th>
                  <th scope="col" data-map-text="column" className="py-2 pl-1 text-right font-medium sm:pl-2">
                    {layer.column}
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {rows.map((r) => (
                  <tr key={r.id} data-id={r.id} className="border-t border-rule data-[selected]:bg-subtle">
                    <td data-cell="rank" className={`${cell} pr-1 text-muted sm:pr-2`}>
                      {r.rank}
                      {r.joint && <span className="block text-caption">joint</span>}
                    </td>
                    <th scope="row" className={`${cell} break-words px-1 font-normal sm:px-2`}>
                      <Link href={`/municipalities/${r.id}`} prefetch={false} className={linkClass}>
                        {r.name}
                      </Link>
                    </th>
                    <td data-cell="province" className={`${cell} px-1 text-muted sm:px-2`}>
                      {r.province}
                    </td>
                    <td data-cell="value" className={`${cell} whitespace-nowrap pl-1 text-right text-ink sm:pl-2`}>
                      {tableValue(layer, r.printed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="sources" title="Sources">
          <div className="space-y-4">
            <div>
              <h3 className="mb-1 text-small font-semibold text-ink">Figures</h3>
              {/* The table's source: this one for a census layer, the next for an election layer. */}
              <div data-map-source="census">
                <SourceLine
                  publisher={layer.source.publisher}
                  title={layer.source.title}
                  code={layer.source.code}
                  location={<span data-map-text="location">{tableLocation(layer.tableName, rows)}</span>}
                  releasedOn={layer.source.releasedOn}
                  edition={layer.source.edition}
                  downloadedOn={layer.source.downloadedOn}
                  checkedOn={layer.source.checkedOn}
                />
                <p className="mt-1 text-caption text-muted">
                  The people counted, shown when you pick a place on the map, are from the table &ldquo;
                  {CENSUS_TABLE_NAMES.person}&rdquo; in the same publication.
                </p>
              </div>
              <div data-map-source="election" hidden>
                <ElectionSource />
                <p className="mt-1 text-caption text-muted">
                  {ELECTION_SOURCE.notes[0]} {ELECTION_SOURCE.notes[ELECTION_SOURCE.notes.length - 1]}{' '}
                  <Link href={ELECTIONS_PATH} className={linkClass}>
                    2026 election results and how they were counted
                  </Link>
                </p>
              </div>
            </div>
            <div>
              <h3 className="mb-1 text-small font-semibold text-ink">Boundaries</h3>
              <p className="text-caption text-muted">
                Boundaries: Municipal Demarcation Board (producer and custodian), simplified by SA Data Hub, not the MDB&apos;s
                original.
              </p>
              <p className="mt-1 text-caption text-muted">
                The province outlines are made from the municipal shapes in the board&apos;s layer titled{' '}
                <a href={boundaries.url} className={linkClass}>
                  {boundaries.title}
                </a>
                . The service layer behind it is named <span className="break-all">{boundaries.layerName}</span>.
              </p>
              {/* The evidence is from source.vintage in map-index.json. Change the two together. */}
              <p className="mt-1 text-caption text-muted">
                In the board&apos;s data, before we simplified it, the areas recorded for all {rows.length} shapes match those in
                its separate layer titled &ldquo;MDB Local Municipalities 2019&rdquo;, to within one part in a billion. This
                suggests these are the 2018 or 2019 boundaries, but the board has not said so. The board has not confirmed that
                this is the 2021 set of boundaries that the census figures use.
              </p>
              <p className="mt-1 text-caption text-muted">
                Added to the MDB&rsquo;s data portal on <Day iso={boundaries.publishedOn} /> (the day the portal item was
                created). The layer reports that its data was last edited on <Day iso={boundaries.layerDataLastEdited} />.
                Checked on SA Data Hub <Day iso={boundaries.lastChecked} />.
              </p>
            </div>
            <p className="text-small">
              <Link href="/methodology" className={linkClass}>
                How SA Data Hub sources and checks its figures
              </Link>
            </p>
          </div>
        </Section>
      </Column>
    </>
  )
}
