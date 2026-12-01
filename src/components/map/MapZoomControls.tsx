/**
 * The map's zoom controls (docs/plan-map.md, M6): Back to South Africa, zoom
 * in and zoom out on the map, and a Gauteng button and a province menu under
 * it, so no one has to hit a tiny shape to get closer. Every target is at
 * least 44 px. The buttons that can do nothing say so with aria-disabled and
 * keep their focus.
 */
import type { RefObject } from 'react'
import type { MapProvince } from '@/lib/map-zoom'

const control =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-sm border border-rule bg-paper text-small text-ink shadow-sm hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-paper'

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function MapZoomControls({
  zoomed,
  closest,
  below,
  zoomInRef,
  onBack,
  onZoomIn,
  onZoomOut,
}: {
  zoomed: boolean
  closest: boolean
  /** In a row under the map instead of on it: the game's places must never sit under a button (M10). */
  below?: boolean
  zoomInRef: RefObject<HTMLButtonElement>
  onBack: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}) {
  const back = zoomed && (
    <button type="button" data-zoom-back="" onClick={onBack} className={`${control} gap-1 px-3 font-semibold ${below ? '' : 'absolute left-2 top-2'}`}>
      <span aria-hidden="true">&larr;</span> Back to South Africa
    </button>
  )
  const zoom = (
    <>
      <button
        type="button"
        aria-label="Zoom out"
        aria-disabled={!zoomed || undefined}
        onClick={() => zoomed && onZoomOut()}
        className={control}
      >
        <Icon d="M3 10h14" />
      </button>
      <button
        ref={zoomInRef}
        type="button"
        aria-label="Zoom in"
        aria-disabled={closest || undefined}
        onClick={() => !closest && onZoomIn()}
        className={control}
      >
        <Icon d="M10 3v14M3 10h14" />
      </button>
    </>
  )
  // Below the map the zoom buttons come first, so Back appearing does not move them.
  return below ? (
    <div className="mt-2 flex flex-wrap gap-2">
      {zoom}
      {back}
    </div>
  ) : (
    <>
      {back}
      {/* Side by side in the bottom corner, which is sea at national view, so they hide no place. */}
      <div className="absolute bottom-2 right-2 flex gap-2">{zoom}</div>
    </>
  )
}

export function ZoomToProvince({
  provinces,
  current,
  disabled,
  onChoose,
}: {
  provinces: MapProvince[]
  /** The province the map shows, or null at national view or after a free zoom. */
  current: string | null
  disabled: boolean
  onChoose: (code: string) => void
}) {
  return (
    <div className="mt-3 flex flex-wrap items-end gap-x-3 gap-y-2">
      <button type="button" disabled={disabled} onClick={() => onChoose('GP')} className={`${control} px-4 disabled:opacity-70`}>
        Zoom to Gauteng
      </button>
      <div className="min-w-0 flex-1 sm:flex-none">
        <label htmlFor="map-zoom" className="mb-1 block text-caption text-muted">
          Or zoom to a province
        </label>
        <select
          id="map-zoom"
          value={current ?? ''}
          disabled={disabled}
          onChange={(e) => onChoose(e.target.value)}
          className="h-11 w-full rounded-sm border border-rule bg-paper px-3 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-70 sm:w-56"
        >
          <option value="" disabled>
            Choose one
          </option>
          {provinces.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
