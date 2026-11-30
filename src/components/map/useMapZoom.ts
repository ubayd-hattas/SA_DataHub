/**
 * Zoom, pan and pinch for the map (docs/plan-map.md, M6). The maths is in
 * src/lib/map-zoom.ts; this hook applies it to the drawn SVG.
 *
 * A move is shown first with a CSS transform on the <svg>, which the browser
 * can do without redrawing the shapes, and then committed to the viewBox, so
 * the shapes are redrawn sharp and the strokes keep their width. With reduced
 * motion a zoom is committed at once. React only hears whether the map is
 * zoomed and to which province, so the controls can follow.
 *
 * At national view nothing here moves the map: one finger scrolls the page and
 * two fingers zoom the page, as the browser does (touch-action in MapExplorer).
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { applyView, moveDrawn, type Shapes } from '@/lib/map-dom'
import { isTap, TAP_SLOP_PX, type PointerMark } from '@/lib/map-explore'
import {
  boxText,
  gestureView,
  MAX_ZOOM,
  isZoomed,
  nearHome,
  transformBetween,
  transformText,
  zoomAtCentre,
  type Box,
  type Point,
} from '@/lib/map-zoom'

/** How long a zoom animates. */
export const ZOOM_MS = 250

export function prefersReducedMotion(): boolean {
  // No matchMedia (an old browser or a test): no animation.
  return typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface Gesture {
  /** The view when the gesture (re)started. */
  start: Box
  ids: number[]
  from: Point[]
}

interface Press {
  down: PointerMark
  /** The shape under the pointer when it went down. */
  hit: Element | null
  at: Point
  /** A second finger came down, or the pointer moved TAP_SLOP_PX: not a tap. */
  moved: boolean
}

export function useMapZoom({
  host,
  shapes,
  home,
  onTap,
  onMoved,
}: {
  host: React.RefObject<HTMLDivElement | null>
  shapes: Shapes | null
  home: Box
  /** A tap that did not move: where (px in the frame) and the element it went down on. */
  onTap: (at: Point, target: Element | null) => void
  /** A pan or pinch moved the map. */
  onMoved?: () => void
}) {
  const view = useRef<Box>(home)
  const [zoomed, setZoomed] = useState(false)
  const [closest, setClosest] = useState(false)
  const [province, setProvinceState] = useState<string | null>(null)
  // The same, for a caller that needs it before React renders again.
  const provinceNow = useRef<string | null>(null)
  const setProvince = (name: string | null) => {
    provinceNow.current = name
    setProvinceState(name)
  }
  const animation = useRef<{ target: Box; timer: number; stop: () => void } | null>(null)
  const pointers = useRef(new Map<number, Point>())
  const press = useRef<Press | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const candidate = useRef<Box | null>(null)
  const frame = useRef(0)

  const width = () => host.current?.clientWidth ?? 0

  const commit = useCallback(
    (box: Box) => {
      view.current = box
      setZoomed(isZoomed(box, home))
      setClosest(box.w <= (home.w / MAX_ZOOM) * 1.001)
      if (shapes) applyView(shapes, boxText(box), box.w / home.w)
    },
    [shapes, home],
  )

  /** Ends a running animation at its target. */
  const settle = useCallback(() => {
    const running = animation.current
    if (!running) return
    animation.current = null
    running.stop()
    commit(running.target)
  }, [commit])

  /** Forgets any pan or pinch in progress, so a later finger up cannot commit it. */
  const dropGesture = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    candidate.current = null
    gesture.current = null
    pointers.current.clear()
    press.current = null
  }

  /** Moves to `box`, animated unless the reader asked for reduced motion. */
  const show = useCallback(
    (box: Box, animate = true) => {
      settle()
      const w = width()
      if (!shapes || !animate || !w || prefersReducedMotion() || boxText(box) === boxText(view.current)) {
        commit(box)
        return
      }
      moveDrawn(shapes, transformText(transformBetween(view.current, box, w)), ZOOM_MS)
      const done = () => {
        if (animation.current?.target === box) settle()
      }
      const { svg } = shapes
      svg.addEventListener('transitionend', done, { once: true })
      // transitionend does not fire if the tab is hidden or the style is overridden.
      const timer = window.setTimeout(done, ZOOM_MS + 100)
      const stop = () => {
        clearTimeout(timer)
        svg.removeEventListener('transitionend', done)
      }
      animation.current = { target: box, timer, stop }
    },
    // host is a ref: reading it at call time is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shapes, commit, settle],
  )

  /** Zooms to a view and names the province it shows, or null. */
  const zoomTo = useCallback(
    (box: Box, name: string | null, animate = true) => {
      // A zoom chosen with a button or a key ends any drag (Escape during a drag goes home and stays there).
      dropGesture()
      setProvince(name)
      show(box, animate)
    },
    [show],
  )

  const goHome = useCallback(() => zoomTo(home, null), [zoomTo, home])

  /** The buttons: closer (factor above 1) or further, about the middle. Near national goes home. */
  const zoomBy = useCallback(
    (factor: number) => {
      settle()
      const w = width()
      // A frame with no width yet has no middle to zoom about.
      if (!w) return
      const next = zoomAtCentre(view.current, w, factor, home)
      if (nearHome(next, home)) {
        goHome()
        return
      }
      // A free zoom no longer shows one province.
      dropGesture()
      setProvince(null)
      show(next)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settle, show, goHome, home],
  )

  // A new copy of the shapes takes the current view.
  useEffect(() => {
    if (shapes) commit(view.current)
  }, [shapes, commit])

  // A resize or a turn of the phone ends any move where it is. The view is in
  // map units and the frame keeps its shape, so it needs no other change.
  useEffect(() => {
    const onResize = () => {
      settle()
      if (candidate.current) commit(candidate.current)
      candidate.current = null
      gesture.current = null
      pointers.current.clear()
      press.current = null
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [settle, commit])

  // On unmount, stop a running animation and a pending frame.
  useEffect(
    () => () => {
      animation.current?.stop()
      animation.current = null
      cancelAnimationFrame(frame.current)
    },
    [],
  )

  const local = (e: PointerEvent<HTMLElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const restartGesture = () => {
    const ids = [...pointers.current.keys()].slice(0, 2)
    gesture.current = { start: candidate.current ?? view.current, ids, from: ids.map((id) => pointers.current.get(id)!) }
  }

  const paint = () => {
    frame.current = 0
    if (!shapes || !candidate.current) return
    moveDrawn(shapes, transformText(transformBetween(view.current, candidate.current, width())))
  }

  /** The last finger is up: keep the moved view, or go home if it is close to national. */
  const release = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const moved = candidate.current
    candidate.current = null
    gesture.current = null
    if (!moved) return
    onMoved?.()
    if (nearHome(moved, home)) {
      commit(moved)
      goHome()
      return
    }
    commit(moved)
    // A pan or pinch leaves the province it started from.
    setProvince(null)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // Button 0 is the left mouse button, a finger or a pen tip.
    if (e.button !== 0) return
    const at = local(e)
    pointers.current.set(e.pointerId, at)
    if (pointers.current.size === 1) {
      press.current = { down: { id: e.pointerId, x: e.clientX, y: e.clientY }, hit: e.target as Element, at, moved: !e.isPrimary }
    } else if (press.current) press.current.moved = true
    // A finger during a zoom ends it first, so the tap or drag is read against
    // the map as it will stay, and a zoom out cannot leave a dead gesture.
    settle()
    if (!isZoomed(view.current, home)) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A pointer the browser has already let go of.
    }
    restartGesture()
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    const at = local(e)
    pointers.current.set(e.pointerId, at)
    const p = press.current
    if (p && !p.moved && Math.hypot(e.clientX - p.down.x, e.clientY - p.down.y) >= TAP_SLOP_PX) p.moved = true
    const g = gesture.current
    if (!g || !p?.moved || !isZoomed(view.current, home)) return
    const to = g.ids.map((id) => pointers.current.get(id)).filter((pt): pt is Point => !!pt)
    if (to.length !== g.from.length) return
    candidate.current = gestureView(g.start, width(), g.from, to, home)
    if (!frame.current) frame.current = requestAnimationFrame(paint)
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return
    if (pointers.current.size > 0) {
      if (gesture.current) restartGesture()
      return
    }
    const p = press.current
    press.current = null
    const wasGesture = candidate.current !== null
    release()
    if (!wasGesture && p && !p.moved && isTap(p.down, { id: e.pointerId, x: e.clientX, y: e.clientY })) onTap(p.at, p.hit)
  }

  // The browser took the pointer (a page scroll or pinch at national view). Nothing is selected.
  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    press.current = null
    if (pointers.current.size === 0) release()
    else if (gesture.current) restartGesture()
  }

  return {
    zoomed,
    /** True at the closest zoom allowed. */
    closest,
    province,
    /** The province shown, as of now rather than as of the last render. */
    provinceNow: () => provinceNow.current,
    /** The committed view. */
    current: () => view.current,
    /** Where the map is going: a running zoom's end, or else the committed view. */
    target: () => animation.current?.target ?? view.current,
    zoomTo,
    goHome,
    zoomBy,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  }
}
