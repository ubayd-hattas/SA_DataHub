import Link from 'next/link'
import type { ExploreLayer, PlaceFacts } from '@/lib/map-explore'
import { longDate } from '@/lib/map-explore'

const link =
  'text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

function Day({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="whitespace-nowrap">
      {longDate(iso)}
    </time>
  )
}

export interface PanelPlace {
  facts: PlaceFacts
  name: string
  province: string
}

/** The short sentence read out when a place is selected. */
export function announcement(layer: ExploreLayer, place: PanelPlace | null): string {
  if (!place) return ''
  const { facts } = place
  return `${place.name}, ${place.province}. ${layer.label}: ${facts.value}. Rank ${facts.rank}, where rank 1 is ${layer.top}. ${facts.population} people counted.`
}

/**
 * What the map says about the selected place, below the map. Not a dialog: it
 * takes no focus and traps nothing. `empty` is the instruction shown before a
 * place is picked.
 */
export function MapPanel({
  layer,
  place,
  empty,
  onClear,
}: {
  layer: ExploreLayer
  place: PanelPlace | null
  empty: string
  onClear: () => void
}) {
  if (!place) {
    return (
      <div data-panel="empty" className="border-t border-rule pt-4">
        <p className="text-small text-muted">{empty}</p>
      </div>
    )
  }
  const { facts, name, province } = place
  const { source } = layer
  return (
    <div data-panel={facts.code} className="border-t border-rule pt-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-h3 font-semibold leading-snug text-ink">{name}</h2>
          <p className="text-small text-muted">{province}</p>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="shrink-0 rounded-sm px-2 py-1 text-small text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Clear
        </button>
      </div>

      <dl className="mt-3">
        <dt className="text-caption text-muted">{layer.label}</dt>
        <dd data-fact="value" className="text-h3 font-semibold tabular-nums leading-snug text-ink">
          {facts.value}
        </dd>
      </dl>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-1">
        <div>
          <dt className="text-caption text-muted">Rank</dt>
          <dd data-fact="rank" className="text-small tabular-nums text-ink">
            {facts.rank}
            <span className="block text-caption text-muted">Rank 1 is {layer.top}.</span>
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted">People counted in 2022</dt>
          <dd data-fact="population" className="text-small tabular-nums text-ink">
            {facts.population}
          </dd>
        </div>
      </dl>

      <p data-fact="source" className="mt-4 text-caption text-muted">
        Source: {source.publisher}, {source.title}
        {source.code ? ` (${source.code})` : ''}, table &ldquo;{facts.tableName}&rdquo;, {province}, page {facts.page}
        {layer.table === 'person' ? '' : `; people counted from table “${facts.populationTableName}”, page ${facts.populationPage}`}.{' '}
        {source.edition ? 'Originally released ' : 'Source released '}
        <Day iso={source.releasedOn} />
        {source.edition ? `, ${source.edition}` : ''}. Checked on SA Data Hub <Day iso={source.checkedOn} />.
      </p>

      <p className="mt-3 flex flex-col items-start gap-y-2 text-small">
        <Link href={`/municipalities/${facts.code}`} prefetch={false} data-profile="" className={link}>
          {name}: full profile
        </Link>
        <Link href="/methodology" prefetch={false} className={link}>
          How we source and check figures
        </Link>
      </p>
    </div>
  )
}
