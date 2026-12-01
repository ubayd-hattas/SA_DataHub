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
 * M7 adds a search box (src/components/map/MapSearch.tsx) and the keyboard:
 * the map is one tab stop, the arrow keys move the selection to the next
 * place in that direction (src/lib/map-compass.ts), plus and minus zoom,
 * Escape shows the whole country and Enter opens the profile. The view
 * follows the selection, so it can always be seen.
 *
 * M8 adds the two election layers. Their data is one more static file,
 * fetched the first time one is chosen (or named in the link). Until it
 * arrives, and if it fails, the map keeps the census layer it had and says so.
 *
 * M9 adds the game (src/components/map/MapGame.tsx), downloaded only when the
 * reader presses "Play a game" or opens a ?game= link. While it is open, taps
 * and the map's keys go to it, the explorer's words are hidden, and leaving
 * puts the explorer's view back. It never changes the layer or the selection.
 *
 * It takes everything as props. It must not import map-layers.ts, the map
 * index or any dataset at runtime (tests/unit/bundles.test.ts).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { GameHooks, MapGameProps } from '@/components/map/MapGame'
import type { GameMode } from '@/lib/map-game'
import type { ClientMapData } from '@/lib/map-layers'
import {
  DEFAULT_LAYER,
  ELECTION_OPTIONS,
  isElectionLayer,
  unpackElections,
  type ExploreLayer,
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
import { MapSearch } from '@/components/map/MapSearch'
import { MapZoomControls, ZoomToProvince } from '@/components/map/MapZoomControls'
import { useMapZoom } from '@/components/map/useMapZoom'
import { DIRECTION_WORDS, arrowDirection, nextPlace, startPlace } from '@/lib/map-keys'
import {
  BUTTON_STEP,
  isSmallTarget,
  isZoomed,
  parseBox,
  pathBounds,
  provinceView,
  revealView,
  tapTarget,
  zoomFromParam,
  type Bounds,
  type Box,
  type MapProvince,
  type Point,
} from '@/lib/map-zoom'

type Status = 'loading' | 'ready' | 'error'

const gameButton = 'h-11 rounded-sm border px-4 text-small hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-70'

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

/**
 * True when the browser would show a focus ring: focus from the keyboard, not
 * from a tap or a click on the map. A browser that cannot tell says true.
 */
function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible')
  } catch {
    return true
  }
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

/**
 * The election layers, fetched once, the first time they are wanted. `failed`
 * stays true until retry() is called.
 */
function useElectionLayers(url: string, ids: string[], wanted: boolean) {
  const [layers, setLayers] = useState<ExploreLayer[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!wanted || layers || failed) return
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`The election file returned ${response.status}`)
        return response.json()
      })
      .then((payload) => setLayers(unpackElections(payload, ids)))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [url, ids, wanted, layers, failed])
  return { layers, failed, retry: () => setFailed(false) }
}

export function MapExplorer({
  data: packed,
  shapesUrl,
  electionsUrl,
  viewBox,
  provinces,
  compass,
  tableId,
  preview,
}: {
  data: ClientMapData
  /** The hashed address of municipalities.svg. */
  shapesUrl: string
  /** The address of the election layers' data. */
  electionsUrl: string
  /** "x y width height", the same frame as the preview. */
  viewBox: string
  /** The nine provinces, by name, with the box each one zooms to. */
  provinces: MapProvince[]
  /** Where each arrow key goes from each place, packed by map-compass.ts in the order of data.ids. */
  compass: string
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
  const wantsElection = isElectionLayer(layerId)
  const elections = useElectionLayers(electionsUrl, data.ids, wantsElection)
  const chosen = wantsElection ? elections.layers?.find((l) => l.id === layerId) : findLayer(data, layerId)
  // What stays on the map while an election layer is on its way: the last census layer.
  const [lastCensus, setLastCensus] = useState(DEFAULT_LAYER)
  const layer = chosen ?? findLayer(data, lastCensus)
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

  // The game: open or not, and its code once downloaded.
  // A ?game=find or ?game=higher link opens that game once the shapes are drawn, until the reader leaves it.
  // Only the two known modes. Not map-game.ts's gameFromParam: importing it would put the game's rules in this chunk.
  const urlGame = useUrlParam('game')
  const linkMode: GameMode | null = urlGame === 'find' || urlGame === 'higher' ? urlGame : null
  const [gameChoice, setGame] = useState<{ mode: GameMode | null } | null | undefined>(undefined)
  const linkGame = useMemo(() => (linkMode ? { mode: linkMode } : null), [linkMode])
  const game = gameChoice !== undefined ? gameChoice : status === 'ready' ? linkGame : null
  const [Game, setGameView] = useState<ComponentType<MapGameProps> | null>(null)
  const [gameFailed, setGameFailed] = useState(false)
  const gameHooks = useRef<GameHooks | null>(null)
  // The view to go back to on leaving.
  const gameStart = useRef<{ view: Box; province: string | null } | null>(null)
  const playButton = useRef<HTMLButtonElement>(null)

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
  // The game's views are not the reader's: they never reach the address.
  const chooseZoom = () => {
    if (!game) setZoomChosen(true)
  }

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
    if (game) gameHooks.current?.tap(code)
    else setPlaceChoice(code)
  }

  const zoom = useMapZoom({ host, shapes, home, onTap, onMoved: chooseZoom })

  // A pinch back to national removes the Back button. If it had focus, focus
  // moves to Zoom in rather than being lost to the page. Only if focus really
  // was lost: the reader may have moved on to something else since.
  const lastFocus = useRef<Element | null>(null)
  useEffect(() => {
    const last = lastFocus.current
    const lost = document.activeElement === null || document.activeElement === document.body
    if (!zoom.zoomed && lost && last?.hasAttribute('data-zoom-back') && !last.isConnected) zoomInButton.current?.focus()
  }, [zoom.zoomed])
  // Focus that leaves for another part of the page is forgotten. A removed
  // element's blur has no next target, so it does not count.
  const onBlurOut = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget instanceof Element && !e.currentTarget.contains(e.relatedTarget)) lastFocus.current = null
  }

  /** Zooms to a province. M9 (the game) can use it to ask about small places. */
  const showProvince = (province: MapProvince) => {
    zoom.zoomTo(provinceView(province.bounds, home), province.code)
    chooseZoom()
    setZoomNote(`Showing ${province.name}.${game ? '' : ' Pick a municipality to see its figures.'}`)
  }

  const showCountry = () => {
    // The Back button goes away at national view, so focus moves to Zoom in.
    if (document.activeElement?.closest('[data-zoom-back]')) zoomInButton.current?.focus()
    zoom.goHome()
    chooseZoom()
    setZoomNote('Showing all of South Africa.')
  }

  const zoomBy = (factor: number) => {
    zoom.zoomBy(factor)
    chooseZoom()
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

  // The game's own chunk, requested only here (scripts/map/check-page-budget.mjs keeps it out of the entry chunks).
  const gameWanted = !!game && !Game && !gameFailed
  useEffect(() => {
    if (!gameWanted) return
    let live = true
    import('@/components/map/MapGame').then(
      (m) => live && setGameView(() => m.MapGame),
      () => live && setGameFailed(true),
    )
    return () => {
      live = false
    }
  }, [gameWanted])
  const startGame = (mode: GameMode | null) => {
    gameStart.current = { view: zoom.target(), province: zoom.provinceNow() }
    setGame({ mode })
  }
  const leaveGame = () => {
    setGame(null)
    if (gameStart.current) zoom.zoomTo(gameStart.current.view, gameStart.current.province, false)
  }
  useEffect(() => {
    // A game opened by a link starts from the view the link set.
    if (game && !gameStart.current) gameStart.current = { view: zoom.target(), province: zoom.provinceNow() }
    // Leaving removes the game's controls, so focus goes back to the button that opened it.
    if (game || !gameStart.current) return
    gameStart.current = null
    playButton.current?.focus()
    // zoom is read when the game opens, not followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  // Moves the view, if it has to, so that a place chosen by search or the
  // arrow keys can be seen. No words of its own: the selection is announced.
  const reveal = (code: string) => {
    const box = boundsOf().get(code)
    if (!box) return
    const province = provinceOf(code)
    const next = revealView(box, province?.bounds, zoom.target(), home, host.current?.clientWidth ?? 0)
    if (!next) return
    zoom.zoomTo(next.box, next.province && province ? province.code : null)
    chooseZoom()
  }

  const choosePlace = (code: string) => {
    setPlaceChoice(code)
    reveal(code)
  }

  const panel = useRef<HTMLDivElement>(null)
  const [mapFocused, setMapFocused] = useState(false)
  // "No municipality further north of X", after an arrow that leads nowhere. It is about one selection:
  // dropped as soon as another place is selected, the selection is cleared or a game starts.
  const [edgeNote, setEdgeNote] = useState<{ at: string | null; text: string }>({ at: null, text: '' })
  if (edgeNote.text && (edgeNote.at !== place || game)) setEdgeNote({ at: null, text: '' })
  const edge = edgeNote.at === place ? edgeNote.text : ''

  // The map's own keys, only while the map has focus. Escape is below, for the whole explorer.
  const onMapKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Ctrl or Cmd with plus and minus zoom the page, as the browser does.
    if (e.altKey || e.ctrlKey || e.metaKey) return
    // A key after a click: the browser now shows the focus ring, so show the instructions with it.
    if (!mapFocused) setMapFocused(true)
    // In the game the arrows move its marker, without names. Plus and minus still zoom.
    if (game && (gameHooks.current?.key(e) ?? true)) return
    const direction = arrowDirection(e.key)
    if (direction >= 0) {
      e.preventDefault()
      const from = place === null ? undefined : data.index.get(place)
      if (from === undefined) {
        const start = startPlace(boundsOf(), zoom.target())
        if (start) choosePlace(start)
        return
      }
      const to = nextPlace(compass, from, direction)
      const note = `No municipality further ${DIRECTION_WORDS[direction]} of ${table?.rows.get(place!)?.name ?? place}.`
      // The same note again gets a space added or taken off, so the live region reads it every time.
      if (to === null) setEdgeNote((last) => ({ at: place, text: last.text === note ? `${note} ` : note }))
      else choosePlace(data.ids[to])
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      if (!zoom.closest) zoomBy(BUTTON_STEP)
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault()
      if (zoom.zoomed) zoomBy(1 / BUTTON_STEP)
    } else if (e.key === 'Enter' && place) {
      // The same link the panel shows, so Enter and the link always agree.
      const link = panel.current?.querySelector<HTMLAnchorElement>('a[data-profile]')
      if (link) {
        e.preventDefault()
        link.click()
      }
    }
  }

  // Escape returns to national view from anywhere in the explorer, unless the search list took it first.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // In the game, Escape leaves it (MapGame).
    if (e.key === 'Escape' && zoom.zoomed && !e.defaultPrevented && !game) {
      e.preventDefault()
      showCountry()
    }
  }

  // Keep the address shareable once the reader has chosen something. Next
  // handles replaceState with a render of its own, so this also waits for the
  // map to be painted.
  const zoomProvince = zoom.zoomed ? zoom.province : null
  useEffect(() => {
    // The game's views are not the reader's: the address catches up after it.
    if (game || (layerChoice === null && placeChoice === undefined && !zoomChosen)) return
    const timer = afterPaint(() => {
      const { pathname, search, hash } = window.location
      const next = searchFor(search, layerId, place, zoomProvince)
      if (next !== search) window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`)
    })
    return timer
  }, [layerChoice, placeChoice, zoomChosen, layerId, place, zoomProvince, game])

  // The Clear button goes away with the panel, so focus moves to the layer menu.
  // A new key gives a new, empty search box, so it no longer shows the name.
  const [clears, setClears] = useState(0)
  const clearPlace = () => {
    layerMenu.current?.focus()
    setPlaceChoice(null)
    setClears(clears + 1)
  }

  // The names for the search box, from the table the page already holds.
  const places = useMemo(() => (table ? [...table.rows].map(([code, r]) => ({ code, name: r.name, province: r.province })) : null), [table])

  const row = place ? table?.rows.get(place) : undefined
  const facts = place ? placeFacts(data, wordsLayer, place) : null
  const panelPlace: PanelPlace | null = facts && row ? { facts, name: row.name, province: row.province } : null

  const chooseLayer = (id: string) => {
    if (!wantsElection) setLastCensus(layerId)
    if (elections.failed) elections.retry()
    setLayerChoice(id)
  }

  const empty = !hydrated
    ? "The table below has each municipality's figure for the chosen layer."
    : status === 'error'
      ? "The map could not load. The table below still has each municipality's figure for the chosen layer."
      : "Pick a municipality on the map, or find one by name, to see its figures here. The table below has each municipality's figure for the chosen layer."

  const controls = status === 'ready' && (
    <MapZoomControls
      zoomed={zoom.zoomed}
      closest={zoom.closest}
      below={!!game}
      zoomInRef={zoomInButton}
      onBack={showCountry}
      onZoomIn={() => zoomBy(BUTTON_STEP)}
      onZoomOut={() => zoomBy(1 / BUTTON_STEP)}
    />
  )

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
      {game && (
        <div className="mb-4 lg:col-start-2 lg:row-start-1">
          {Game && shapes && table ? (
            <Game
              mode={game.mode}
              data={data}
              compass={compass}
              provinces={provinces}
              home={home}
              shapes={shapes}
              rows={table.rows}
              bounds={boundsOf}
              frameWidth={() => host.current?.clientWidth ?? 0}
              zoom={zoom}
              reveal={reveal}
              onHooks={(hooks) => (gameHooks.current = hooks)}
              onLeave={leaveGame}
            />
          ) : (
            <div role="status" className="flex flex-wrap items-center gap-3 text-small text-ink">
              {gameFailed ? 'The game could not load.' : 'Loading the game.'}
              {gameFailed && (
                <button type="button" onClick={() => setGameFailed(false)} className={`border-rule text-ink ${gameButton}`}>
                  Try again
                </button>
              )}
              <button type="button" onClick={leaveGame} className={`border-rule text-ink ${gameButton}`}>
                Leave the game
              </button>
            </div>
          )}
        </div>
      )}
      <div className="mb-4 lg:col-start-2 lg:row-start-1" onKeyDown={onKeyDown} hidden={!!game}>
        <MapSearch key={clears} places={places} onChoose={choosePlace} />
        <label htmlFor="map-layer" className="mb-1 block text-small font-semibold text-ink">
          Show on the map
        </label>
        <select
          ref={layerMenu}
          id="map-layer"
          value={layerId}
          disabled={!hydrated}
          onChange={(e) => chooseLayer(e.target.value)}
          className="w-full rounded-sm border border-rule bg-paper px-3 py-2 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-70 sm:max-w-md lg:max-w-none"
        >
          <optgroup label="Census 2022">
            {data.layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="2026 local government election">
            {ELECTION_OPTIONS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </optgroup>
        </select>
        {/* One live region, so the loading and error words are read out. */}
        <div role="status">
          {wantsElection && !chosen && (
            <div data-elections={elections.failed ? 'error' : 'loading'} className="mt-2 text-small text-ink">
              <p>
                {elections.failed ? 'The 2026 election results could not load.' : 'Loading the 2026 election results.'} The map
                still shows: {layer.label}.
              </p>
              {elections.failed && (
                <p className="mt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      // The button goes away, so focus moves to the layer menu.
                      layerMenu.current?.focus()
                      elections.retry()
                    }}
                    className="rounded-sm border border-rule px-3 py-1 text-small text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Load the results again
                  </button>
                  <a href="/elections-2026" className="text-accent underline decoration-accent/40 underline-offset-4">
                    2026 election results page
                  </a>
                </p>
              )}
            </div>
          )}
        </div>
        {wordsLayer.election && (
          <p data-boundary-note="" className="mt-2 border-l-4 border-rule pl-3 text-caption text-ink">
            {wordsLayer.kind === 'cat' && <strong className="block font-semibold">Not council control. No seats shown.</strong>}
            <strong className="font-semibold">Some 2026 boundaries differ.</strong> {wordsLayer.election.boundaryNote}{' '}
            <a href={wordsLayer.election.boundaryUrl} className="text-accent underline decoration-accent/40 underline-offset-4">
              Board&apos;s 2026 data, read {wordsLayer.election.boundaryChecked}
            </a>
          </p>
        )}
        <button ref={playButton} type="button" disabled={status !== 'ready'} onClick={() => startGame(null)} className={`mt-3 border-accent font-semibold text-accent ${gameButton}`}>
          Play a game
        </button>
      </div>

      <div className="lg:col-start-1 lg:row-span-3 lg:row-start-1" onKeyDown={onKeyDown} onFocus={(e) => (lastFocus.current = e.target)} onBlur={onBlurOut}>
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
          {/* One tab stop. A group, not an application: a screen reader stays in its
              normal reading mode, and everything the arrows reach is also in the search
              box and the table. The shapes themselves are hidden from assistive technology. */}
          <div
            ref={host}
            data-map-root=""
            data-map-zoomed={zoom.zoomed ? '' : undefined}
            data-game={game ? '' : undefined}
            role="group"
            aria-label="Map of the 213 municipalities"
            aria-describedby={game ? 'map-game-title map-game-keys' : 'map-keys'}
            tabIndex={status === 'ready' ? 0 : undefined}
            onKeyDown={onMapKey}
            onFocus={(e) => e.target === e.currentTarget && setMapFocused(focusVisible(e.currentTarget))}
            onBlur={() => setMapFocused(false)}
            className={`peer absolute inset-0 scroll-mt-[8.5rem] select-none outline-none md:scroll-mt-20 ${zoom.zoomed ? '[touch-action:none] cursor-grab active:cursor-grabbing' : '[touch-action:manipulation]'}`}
            {...zoom.handlers}
            onPointerDown={(e) => {
              // In the game a tap answers and moves focus to the next step. A finger's
              // mousedown, which browsers send after the tap, would pull focus back here.
              if (game && e.pointerType === 'touch') e.preventDefault()
              zoom.handlers.onPointerDown(e)
            }}
          />
          {/* The focus ring, drawn over the shapes, which would otherwise hide an outline or an inset ring. */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden rounded-sm ring-[3px] ring-inset ring-accent peer-focus-visible:block" />
          {!game && controls}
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
        {/* In the game the zoom buttons sit under the map, so no place it asks for is ever under one. */}
        {game && controls}
        <p id="map-keys" className={mapFocused && !game ? 'mt-2 text-small text-ink' : 'sr-only'}>
          Arrow keys move to the next municipality that way, where there is one. Plus and minus zoom. Escape shows all of South
          Africa. Enter opens the selected municipality&apos;s profile. A screen reader may need focus mode for these keys. The
          search box and the table below reach every municipality.
        </p>
        {/* Seen as well as heard: a sighted keyboard user also needs to know the arrow did nothing. */}
        <p aria-live="polite" data-edge-note="" className={mapFocused && edge && !game ? 'mt-2 text-small font-semibold text-ink' : 'sr-only'}>
          {edge}
        </p>
        {!game && (
          <ZoomToProvince
            provinces={provinces}
            current={zoom.zoomed ? zoom.province : null}
            disabled={status !== 'ready'}
            onChoose={(code) => {
              const province = provinces.find((p) => p.code === code)
              if (province) showProvince(province)
            }}
          />
        )}
        <p className="mt-2 text-caption text-muted">{caption}</p>
      </div>

      <div ref={panel} className="mt-6 lg:col-start-2 lg:row-start-3 lg:mt-6" hidden={!!game}>
        <MapPanel layer={wordsLayer} place={panelPlace} empty={empty} onClear={clearPlace} />
      </div>

      <div className="mt-8 lg:col-start-2 lg:row-start-2 lg:mt-2" hidden={!!game}>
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
