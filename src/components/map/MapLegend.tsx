import type { ExploreLayer } from '@/lib/map-explore'
import { legendRows } from '@/lib/map-explore'

const CAT_SWATCHES = ['p1', 'p2', 'p3', 'p4', 'p-other', 'p-tied']

/** The CSS colour of a bin, the same variable the map uses for it (globals.css). */
export function swatchColour(kind: ExploreLayer['kind'], bin: number): string {
  if (kind === 'seq') return `var(--map-s${bin + 1})`
  if (kind === 'div') return `var(--map-d${bin + 1})`
  return `var(--map-${CAT_SWATCHES[bin]})`
}

/**
 * The key to the colours, in words, with how many municipalities each colour
 * covers. For population change the falls come first, in bold and set apart,
 * so they cannot be read as a small rise.
 */
export function MapLegend({ layer }: { layer: ExploreLayer }) {
  const rows = legendRows(layer)
  return (
    <figure data-legend={layer.id} className="m-0">
      <figcaption className="mb-2 text-caption text-muted">{layer.measures}</figcaption>
      <table className="w-full max-w-sm text-small">
        <thead>
          <tr className="text-caption text-muted">
            <th scope="col" className="pb-1 text-left font-normal">
              Colour and group
            </th>
            <th scope="col" className="pb-1 pl-3 text-right font-normal">
              Municipalities
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.bin} data-bin={r.bin} className={r.fell && rows[r.bin + 1]?.fell === false ? 'border-b border-rule' : ''}>
              <td className={`py-1 ${r.fell ? 'font-semibold' : ''} text-ink`}>
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-5 shrink-0 rounded-[2px] border border-[var(--map-border)]"
                    style={{ background: swatchColour(layer.kind, r.bin) }}
                  />
                  {r.label}
                </span>
              </td>
              <td data-count="" className="py-1 pl-3 text-right tabular-nums text-muted">
                {r.count}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
