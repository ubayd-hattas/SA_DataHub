'use client'

/**
 * The interactive map (docs/plan-map.md, M5). It fetches the shapes once,
 * inserts them where React never re-renders, and colours them by setting one
 * attribute per shape. The server's table below is updated in place for the
 * chosen layer. Without JavaScript the page keeps its province outline and
 * the full table.
 *
 * M6 adds zoom: a tap on a place too small to hit zooms to its province, and
 * when zoomed one finger pans and two pinch (src/components/map/useMapZoom.ts).
 *
 * It takes everything as props. It must not import map-layers.ts, the map
 * index or any dataset at runtime (tests/unit/bundles.test.ts).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import type { ClientMapData } from '@/lib/map-layers'
import {
  DEFAULT_LAYER,
  codeOfShape,
  findLayer,
  layerFromParam,
  placeFacts,
  placeFromParam,
  searchFor,
  unpack,
} from '@/lib/map-explore'
import { markRow, prepareShapes, readTable, recolour, showSelection, updateTable, type Shapes, type TableRow } from '@/lib/map-dom'
import { useUrlParam } from '@/lib/use-url-param'
import { MapLegend } from '@/components/map/MapLegend'
import { MapPanel, announcement, type PanelPlace } from '@/components/map/MapPanel'
import { MapZoomControls, ZoomToProvince } from '@/components/map/MapZoomControls'
import { useMapZoom } from '@/components/map/useMapZoom'
import {
  BUTTON_STEP,
  isSmallTarget,
  isZoomed,
  parseBox,
  pathBounds,
  provinceView,
  tapTarget,
  zoomFromParam,
  type Bounds,
  type MapProvince,
  type Point,
} from '@/lib/map-zoom'

type Status = 'loading' | 'ready' | 'error'

const subscribeNothing = () => () => {}
/** False on the server and during hydration, true after. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
}

/**
 * Runs `work` after the next frame has been painted (a timer set from a frame
 * callback), so it never delays the frame that shows the new colours.
 * Returns a cancel function for an effect's cleanup.
 */
function afterPaint(work: () => void): () => void {
  let timer = 0
  const frame = requestAnimationFrame(() => {
    timer = window.setTimeout(work)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/**
 * `value`, but only once the next frame has been painted. The words about a
 * layer (legend, panel, announcement) follow the colours one frame later, so
 * re-rendering them does not hold up the frame that recolours the map.
 */
function useAfterPaint<T>(value: T): T {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    if (shown === value) return
    return afterPaint(() => setShown(value))
  }, [value, shown])
  return shown
}

interface ServerTable {
  element: HTMLTableElement
  rows: Map<string, TableRow>
}

let tableCache: ServerTable | null = null

/**
 * The table the server rendered, read once in the browser for the names and
 * provinces and to update in place. Null on the server and during hydration.
 * After a client-side navigation the table is not in the document on the
 * first render; the render that follows the shapes loading finds it.
 */
function useServerTable(id: string): ServerTable | null {
  return useSyncExternalStore(
    subscribeNothing,
    () => {
      const element = document.getElementById(id)
      if (!(element instanceof HTMLTableElement)) return null
      if (tableCache?.element !== element) tableCache = { element, rows: readTable(element) }
      return tableCache
    },
    () => null,
  )
}

export function MapExplorer({
  data: packed,
  shapesUrl,
  viewBox,
  provinces,
  tableId,
  preview,
}: {
  data: ClientMapData
  /** The hashed address of municipalities.svg. */
  shapesUrl: string
  /** "x y width height", the same frame as the preview. */
  viewBox: string
  /** The nine provinces, by name, with the box each one zooms to. */
  provinces: MapProvince[]
  /** id of the server-rendered table that follows the chosen layer. */
  tableId: string
  /** The province outline, shown until the shapes arrive and when they fail. */
  preview: ReactNode
}) {
  const data = useMemo(() => unpack(packed), [packed])
  const hydrated = useHydrated()

  // The link's ?layer= and ?place= apply until the reader chooses otherwise.
  const urlLayer = useUrlParam('layer')
  const urlPlace = useUrlParam('place')
  const urlZoom = useUrlParam('zoom')
  const [layerChoice, setLayerChoice] = useState<string | null>(null)
  const [placeChoice, setPlaceChoice] = useState<string | null | undefined>(undefined)
  const layerId = layerChoice ?? layerFromParam(urlLayer, data) ?? DEFAULT_LAYER
  const place = placeChoice !== undefined ? placeChoice : placeFromParam(urlPlace, data)
  const layer = findLayer(data, layerId)
  const wordsLayer = useAfterPaint(layer)

  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)
  const host = useRef<HTMLDivElement>(null)
  // State, not a ref: each new copy of the shapes has to be coloured again.
  const [shapes, setShapes] = useState<Shapes | null>(null)
  const layerMenu = useRef<HTMLSelectElement>(null)
  const zoomInButton = useRef<HTMLButtonElement>(null)
  const table = useServerTable(tableId)
  const home = useMemo(() => parseBox(viewBox), [viewBox])

  // Fetch and insert the shapes once (again only after a retry).
  useEffect(() => {
    const controller = new AbortController()
    fetch(shapesUrl, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`The map file returned ${response.status}`)
        return response.text()
      })
      .then((text) => {
        const prepared = prepareShapes(text, document, data.ids, viewBox)
        host.current!.replaceChildren(prepared.svg)
        setShapes(prepared)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [shapesUrl, viewBox, data, attempt])

  // Colour the shapes in one frame. React does not touch them.
  useEffect(() => {
    if (!host.current || !shapes) return
    const root = host.current
    const frame = requestAnimationFrame(() => recolour(root, shapes, layer))
    return () => cancelAnimationFrame(frame)
  }, [layer, shapes])

  useEffect(() => {
    if (shapes) showSelection(shapes, place, data)
  }, [place, shapes, data])

  // The table follows the layer. The server already rendered the default one.
  // Rewriting and re-laying out 213 rows costs far more than recolouring the
  // map, so it waits until the map and then the legend have been painted.
  const tableLayer = useRef(DEFAULT_LAYER)
  useEffect(() => {
    if (!table || tableLayer.current === wordsLayer.id) return
    return afterPaint(() => {
      // The whole document: the source line is in another section than the table.
      updateTable(table.element.ownerDocument, table.element, table.rows, data, wordsLayer)
      tableLayer.current = wordsLayer.id
    })
  }, [wordsLayer, data, table])

  useEffect(() => {
    if (table) markRow(table.rows, place)
  }, [place, table])

  // Each shape's box, read from its path the first time a tap needs it.
  const boundsCache = useRef<{ shapes: Shapes; bounds: Map<string, Bounds> } | null>(null)
  const boundsOf = (): Map<string, Bounds> => {
    if (!shapes) return new Map()
    if (boundsCache.current?.shapes !== shapes) {
      const bounds = new Map(shapes.paths.map((p, i) => [data.ids[i], pathBounds(p.getAttribute('d') ?? '')]))
      boundsCache.current = { shapes, bounds }
    }
    return boundsCache.current.bounds
  }
  const provinceOf = (code: string): MapProvince | undefined => {
    const name = table?.rows.get(code)?.province
    return provinces.find((p) => p.name === name)
  }

  // What the zoom last did, announced politely. Empty until the reader acts.
  const [zoomNote, setZoomNote] = useState('')
  const [zoomChosen, setZoomChosen] = useState(false)

  // A tap that did not move. A place too small to hit at national view zooms
  // to its province instead of being selected; when zoomed, a tap selects, and
  // a near miss on a still-small place counts as a hit (tapTarget).
  const onTap = (at: Point, target: Element | null) => {
    const hit = codeOfShape(target?.closest?.('path[id]')?.id)
    const bounds = boundsOf()
    const frameWidth = host.current?.clientWidth ?? 0
    const view = zoom.current()
    const code = tapTarget(at, hit && data.index.has(hit) ? hit : null, bounds, view, frameWidth)
    if (!code) return
    const box = bounds.get(code)
    const province = provinceOf(code)
    // The committed view, not React's last render: a tap can land just as a zoom ends.
    if (!isZoomed(view, home) && box && province && isSmallTarget(box, view, frameWidth)) {
      showProvince(province)
      return
    }
    setPlaceChoice(code)
  }

  const zoom = useMapZoom({ host, shapes, home, onTap, onMoved: () => setZoomChosen(true) })

  // A pinch back to national removes the Back button. If it had focus, focus
  // moves to Zoom in rather than being lost to the page.
  const lastFocus = useRef<Element | null>(null)
  useEffect(() => {
    const last = lastFocus.current
    if (!zoom.zoomed && last?.hasAttribute('data-zoom-back') && !last.isConnected) zoomInButton.current?.focus()
  }, [zoom.zoomed])

  /** Zooms to a province. M9 (the game) can use it to ask about small places. */
  const showProvince = (province: MapProvince) => {
    zoom.zoomTo(provinceView(province.bounds, home), province.code)
    setZoomChosen(true)
    setZoomNote(`Showing ${province.name}. Tap a municipality to see its figures. Drag to move the map.`)
  }

  const showCountry = () => {
    // The Back button goes away at national view, so focus moves to Zoom in.
    if (document.activeElement?.closest('[data-zoom-back]')) zoomInButton.current?.focus()
    zoom.goHome()
    setZoomChosen(true)
    setZoomNote('Showing all of South Africa.')
  }

  const zoomBy = (factor: number) => {
    zoom.zoomBy(factor)
    setZoomChosen(true)
    setZoomNote(factor > 1 ? 'Zoomed in.' : 'Zoomed out.')
  }

  // A link's ?zoom= names a province to show. A link's ?place= that is too
  // small to see at national view shows its province. Once, when the shapes
  // first arrive, and without animation.
  const restored = useRef(false)
  useEffect(() => {
    if (!shapes || restored.current) return
    restored.current = true
    const code = zoomFromParam(urlZoom, provinces.map((p) => p.code))
    let province = provinces.find((p) => p.code === code)
    if (!province && place) {
      const box = boundsOf().get(place)
      if (box && isSmallTarget(box, home, host.current?.clientWidth ?? 0)) province = provinceOf(place)
    }
    if (province) zoom.zoomTo(provinceView(province.bounds, home), province.code, false)
    // Only the first copy of the shapes, with the link as it was.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes])

  // Escape returns to national view from anywhere in the explorer.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && zoom.zoomed) {
      e.preventDefault()
      showCountry()
    }
  }

  // Keep the address shareable once the reader has chosen something. Next
  // handles replaceState with a render of its own, so this also waits for the
  // map to be painted.
  const zoomProvince = zoom.zoomed ? zoom.province : null
  useEffect(() => {
    if (layerChoice === null && placeChoice === undefined && !zoomChosen) return
    const timer = afterPaint(() => {
      const { pathname, search, hash } = window.location
      const next = searchFor(search, layerId, place, zoomProvince)
      if (next !== search) window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`)
    })
    return timer
  }, [layerChoice, placeChoice, zoomChosen, layerId, place, zoomProvince])

  // The Clear button goes away with the panel, so focus moves to the layer menu.
  const clearPlace = () => {
    layerMenu.current?.focus()
    setPlaceChoice(null)
  }

  const row = place ? table?.rows.get(place) : undefined
  const facts = place ? placeFacts(data, wordsLayer, place) : null
  const panelPlace: PanelPlace | null = facts && row ? { facts, name: row.name, province: row.province } : null

  const empty = !hydrated
    ? 'Every figure is in the table below.'
    : status === 'error'
      ? 'The map could not load. Every figure is still in the table below.'
      : 'Tap or click a municipality on the map to see its figures here. The table below has every figure.'

  const [, , w, h] = viewBox.split(' ').map(Number)
  const caption =
    status === 'ready'
      ? zoom.zoomed
        ? 'Drag to move the map. Pinch, or use the plus and minus buttons, to zoom. To scroll the page, swipe outside the map.'
        : 'Each shape is one of the 213 municipalities. Tapping a small one zooms to its province first. The table below lists them all.'
      : hydrated && status === 'loading'
        ? 'Province outlines, while the municipal shapes load.'
        : 'Province outlines only. The figures are in the table below.'

  // Phones: menu, map, panel, key. Wide screens: the map on the left, and the
  // menu, key and panel beside it. The DOM order is the phone order, which is
  // also the order of everything that takes focus.
  return (
    <div className="mb-10 lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_auto_1fr] lg:gap-x-10">
      <div className="mb-4 lg:col-start-2 lg:row-start-1">
        <label htmlFor="map-layer" className="mb-1 block text-small font-semibold text-ink">
          Show on the map
        </label>
        <select
          ref={layerMenu}
          id="map-layer"
          value={layerId}
          disabled={!hydrated}
          onChange={(e) => setLayerChoice(e.target.value)}
          className="w-full rounded-sm border border-rule bg-paper px-3 py-2 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-70 sm:max-w-md lg:max-w-none"
        >
          {data.layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>

      <div className="lg:col-start-1 lg:row-span-3 lg:row-start-1" onKeyDown={onKeyDown} onFocus={(e) => (lastFocus.current = e.target)}>
        {/* The frame keeps the map's shape from the first paint, so nothing moves when the shapes arrive or
            the view zooms. It is never taller than the window less 8rem, so even a zoomed map, which takes
            every touch, leaves room to scroll past it on a short or turned phone. */}
        <div
          className="relative w-full overflow-hidden"
          style={{ aspectRatio: `${w} / ${h}`, maxWidth: `calc((100svh - 8rem) * ${(w / h).toFixed(4)})` }}
          data-status={status}
          data-zoomed={zoom.zoomed ? zoom.province ?? '' : undefined}
        >
          <div className={`absolute inset-0 ${status === 'ready' ? 'invisible' : ''}`}>{preview}</div>
          {/* National view: the browser scrolls and zooms the page as usual. Zoomed: every touch moves the map. */}
          <div
            ref={host}
            data-map-root=""
            data-map-zoomed={zoom.zoomed ? '' : undefined}
            className={`absolute inset-0 select-none ${zoom.zoomed ? '[touch-action:none] cursor-grab active:cursor-grabbing' : '[touch-action:manipulation]'}`}
            {...zoom.handlers}
          />
          {status === 'ready' && (
            <MapZoomControls
              zoomed={zoom.zoomed}
              closest={zoom.closest}
              zoomInRef={zoomInButton}
              onBack={showCountry}
              onZoomIn={() => zoomBy(BUTTON_STEP)}
              onZoomOut={() => zoomBy(1 / BUTTON_STEP)}
            />
          )}
          {status === 'error' && (
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-3 bg-paper/90 py-2 text-small text-ink">
              <p role="alert">The map could not load.</p>
              <button
                type="button"
                onClick={() => {
                  setStatus('loading')
                  setAttempt((n) => n + 1)
                }}
                className="rounded-sm border border-rule px-3 py-1 text-small text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Try again
              </button>
            </div>
          )}
        </div>
        <ZoomToProvince
          provinces={provinces}
          current={zoom.zoomed ? zoom.province : null}
          disabled={status !== 'ready'}
          onChoose={(code) => {
            const province = provinces.find((p) => p.code === code)
            if (province) showProvince(province)
          }}
        />
        <p className="mt-2 text-caption text-muted">{caption}</p>
      </div>

      <div className="mt-6 lg:col-start-2 lg:row-start-3 lg:mt-6">
        <MapPanel layer={wordsLayer} place={panelPlace} empty={empty} onClear={clearPlace} />
      </div>

      <div className="mt-8 lg:col-start-2 lg:row-start-2 lg:mt-2">
        <MapLegend layer={wordsLayer} />
      </div>

      <p aria-live="polite" className="sr-only">
        {announcement(wordsLayer, panelPlace)}
      </p>
      <p aria-live="polite" className="sr-only" data-zoom-note="">
        {zoomNote}
      </p>
    </div>
  )
}
