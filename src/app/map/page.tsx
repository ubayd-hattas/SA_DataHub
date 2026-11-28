/**
 * The map page, before the interactive map (docs/plan-map.md, M4). A province
 * outline and the full table, all rendered on the server. It is noindex and
 * linked from nowhere until launch (M12).
 *
 * Only the province outlines from map-index.json reach the HTML. The municipal
 * shapes stay out, and the index is never passed to a client component.
 */
import Link from 'next/link'
import type { Metadata } from 'next'
import { Column, PageHeader, Section, linkClass } from '@/components/editorial/Section'
import { SourceLine } from '@/components/editorial/SourceLine'
import mapIndex from '@/data/geo/map-index.json'
import { getAllMunicipalities } from '@/data/mock'
import { formatLongDate } from '@/lib/explainers'
import { censusLayers } from '@/lib/map-layers'
import { buildPageMetadata } from '@/lib/seo'

export const metadata: Metadata = buildPageMetadata({
  title: "South Africa's municipalities: formal dwellings",
  description:
    'The share of households in a formal dwelling in each of the 213 municipalities in Census 2022, in a ranked table with its source.',
  path: '/map',
  noIndex: true,
})

const DEFAULT_LAYER = 'formal-dwelling'

/** The default layer's rows, highest value first, then by name. */
function tableRows() {
  const layer = censusLayers().find((l) => l.id === DEFAULT_LAYER)!
  const rows = getAllMunicipalities()
    .map((m) => ({ id: m.id, name: m.name, province: m.provinceName, ...layer.places[m.id] }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'en'))
  return { layer, rows }
}

/** "Eastern Cape 13 and 14; Free State 22; ...": where each province's rows are printed. */
function pagesByProvince(rows: { province: string; page: number }[]): string {
  const pages = new Map<string, Set<number>>()
  for (const r of rows) pages.set(r.province, (pages.get(r.province) ?? new Set()).add(r.page))
  return [...pages]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([province, set]) => `${province} ${[...set].sort((a, b) => a - b).join(' and ')}`)
    .join('; ')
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

function ProvincePreview() {
  const [x, y, w, h] = mapIndex.viewBox
  const width = w + 2 * PREVIEW_MARGIN
  const height = h + 2 * PREVIEW_MARGIN
  return (
    <figure className="m-0 mb-10">
      {/* width and height set the shape before any style loads, so nothing shifts. */}
      <svg
        viewBox={`${x - PREVIEW_MARGIN} ${y - PREVIEW_MARGIN} ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-labelledby="map-preview-title"
        className="mx-auto h-auto w-full max-w-[24rem]"
      >
        <title id="map-preview-title">Outline of South Africa&apos;s nine provinces</title>
        <g fill="var(--subtle)" stroke="var(--map-border)" strokeWidth="1" strokeLinejoin="round">
          {Object.entries(mapIndex.provinces).map(([code, province]) => (
            <path key={code} d={province.outline} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      </svg>
      <figcaption className="mt-3 text-caption text-muted">
        Province outlines only. This drawing shows no figures. The figures are in the table below.
      </figcaption>
    </figure>
  )
}

const cell = 'py-2 align-top'

export default function MapPage() {
  const { layer, rows } = tableRows()
  const boundaries = mapIndex.source

  return (
    <Column className="pb-16">
      <PageHeader
        title="South Africa's municipalities"
        lede={`The share of households that lived in a formal dwelling in Census 2022, for all ${rows.length} municipalities.`}
      />

      <ProvincePreview />

      <Section id="table" title={layer.label}>
        <p id="rank-note" className="mb-4 text-small text-muted">
          Rank 1 is the highest share. Municipalities that show the same figure, to one decimal, share a rank and are marked
          &ldquo;joint&rdquo;. The ranks they take up are then skipped. For example, if two places share rank 5, the next
          rank is 7.
        </p>
        <div className="overflow-x-auto">
          <table aria-describedby="rank-note" className="w-full text-left text-small">
            <caption className="sr-only">
              {layer.label} in Census 2022: all {rows.length} municipalities, from rank 1, the highest share, downwards
            </caption>
            <thead>
              <tr className="border-b border-ink text-caption text-muted">
                <th scope="col" className="py-2 pr-1 font-medium sm:pr-2">Rank</th>
                <th scope="col" className="px-1 py-2 font-medium sm:px-2">Municipality</th>
                <th scope="col" className="px-1 py-2 font-medium sm:px-2">Province</th>
                <th scope="col" className="py-2 pl-1 text-right font-medium sm:pl-2">Formal dwelling</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-rule">
                  <td className={`${cell} pr-1 text-muted sm:pr-2`}>
                    {r.rank}
                    {r.joint && <span className="block text-caption">joint</span>}
                  </td>
                  <th scope="row" className={`${cell} break-words px-1 font-normal sm:px-2`}>
                    <Link href={`/municipalities/${r.id}`} prefetch={false} className={linkClass}>
                      {r.name}
                    </Link>
                  </th>
                  <td className={`${cell} px-1 text-muted sm:px-2`}>{r.province}</td>
                  <td className={`${cell} whitespace-nowrap pl-1 text-right text-ink sm:pl-2`}>{r.printed}%</td>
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
            <SourceLine
              publisher={layer.source.publisher}
              title={layer.source.title}
              code={layer.source.code}
              location={`table "${layer.tableName}", printed pages by province: ${pagesByProvince(rows)}`}
              releasedOn={layer.source.releasedOn}
              edition={layer.source.edition}
              downloadedOn={layer.source.downloadedOn}
              checkedOn={layer.source.checkedOn}
            />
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
  )
}
