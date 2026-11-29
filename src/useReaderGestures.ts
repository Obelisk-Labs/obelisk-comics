import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

type Point = { x: number; y: number }
type Pose = Point & { scale: number }
type Single = {
  kind: 'native' | 'edge' | 'pan'
  id: number
  start: Point
  pose: Pose
  moved: boolean
}
type Pinch = {
  kind: 'pinch'
  ids: [number, number]
  distance: number
  scale: number
  anchor: Point
}

const resting: Pose = { scale: 1, x: 0, y: 0 }
const tapSlop = 10
const doubleTapMs = 280
const edgeGuard = 20

function point(touch: Touch): Point {
  return { x: touch.clientX, y: touch.clientY }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function midpoint(a: Touch, b: Touch): Point {
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
}

function preventDefault(event: Event) {
  if (event.cancelable) event.preventDefault()
}

interface GestureActions {
  feed: boolean
  spread: boolean
  edgeTaps: boolean
  currentPage: () => number
  alignPage: () => void
  turnPage: (offset: number) => void
  togglePanels: () => void
  nativeDrag: () => void
  touchChanged: (touching: boolean) => void
}

export function useReaderGestures(
  reader: RefObject<HTMLDivElement | null>,
  viewport: RefObject<HTMLElement | null>,
  actions: GestureActions,
) {
  const [zoomed, setZoomed] = useState(false)
  const callbacks = useRef(actions)
  const pose = useRef(resting)
  const photo = useRef<HTMLElement | null>(null)
  const gesture = useRef<Single | Pinch | null>(null)
  const pendingTap = useRef<{ at: Point; time: number; timer: number; center: boolean } | null>(null)

  useLayoutEffect(() => { callbacks.current = actions })

  function clearTap() {
    window.clearTimeout(pendingTap.current?.timer)
    pendingTap.current = null
  }

  function lock(locked: boolean) {
    const strip = viewport.current
    if (!strip || strip.hasAttribute('data-zoom-locked') === locked) return
    const left = strip.scrollLeft
    const top = strip.scrollTop
    strip.toggleAttribute('data-zoom-locked', locked)
    if (strip.scrollLeft !== left) strip.scrollLeft = left
    if (strip.scrollTop !== top) strip.scrollTop = top
  }

  function isLocked() {
    return viewport.current?.hasAttribute('data-zoom-locked') ?? false
  }

  function frame() {
    const item = viewport.current?.querySelector(`[data-reader-page="${callbacks.current.currentPage()}"]`)
    if (callbacks.current.spread) return item?.closest<HTMLElement>('.reader-spread-frame')
    return item?.querySelector<HTMLElement>('.reader-image-frame')
  }

  function livePose(): Pose {
    return callbacks.current.feed ? { ...pose.current, y: -(viewport.current?.scrollTop ?? 0) } : pose.current
  }

  function local(at: Point): Point {
    const feed = callbacks.current.feed
    const rect = (feed ? viewport.current : frame() ?? viewport.current)?.getBoundingClientRect()
    return rect ? { x: at.x - rect.left - rect.width / 2, y: at.y - rect.top - (feed ? 0 : rect.height / 2) } : at
  }

  function paint(next: Pose) {
    const previous = pose.current
    const scale = Math.max(1, Math.min(4, next.scale))
    const strip = viewport.current
    if (callbacks.current.feed && strip) {
      const track = strip.querySelector<HTMLElement>('.reader-feed-track')
      if (photo.current !== track) photo.current?.style.removeProperty('transform')
      photo.current = track
      const maxX = strip.clientWidth * (scale - 1) / 2
      const x = Math.max(-maxX, Math.min(maxX, next.x))
      if (scale > 1) {
        if (track) track.style.transform = `translate3d(${x}px, 0, 0) scale(${scale})`
        strip.dataset.feedScale = String(scale)
      } else {
        track?.style.removeProperty('transform')
        delete strip.dataset.feedScale
      }
      strip.scrollTop = -next.y
      pose.current = { scale, x, y: -strip.scrollTop }
      if ((previous.scale > 1) !== (scale > 1)) setZoomed(scale > 1)
      return
    }
    const surface = frame()
    const layer = surface?.querySelector<HTMLElement>('.reader-photo') ?? null
    const image = callbacks.current.spread ? null : layer?.querySelector('img')
    const width = surface?.clientWidth ?? 0
    const height = surface?.clientHeight ?? 0
    const fit = image?.naturalWidth && image.naturalHeight
      ? Math.min((image.clientWidth || width) / image.naturalWidth, (image.clientHeight || height) / image.naturalHeight)
      : 0
    const fittedWidth = fit && image ? image.naturalWidth * fit : width
    const fittedHeight = fit && image ? image.naturalHeight * fit : height
    const maxX = Math.max(0, (fittedWidth * scale - width) / 2)
    const maxY = Math.max(0, (fittedHeight * scale - height) / 2)

    pose.current = scale === 1 ? resting : {
      scale,
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    }
    if (photo.current !== layer) photo.current?.style.removeProperty('transform')
    photo.current = layer
    if (scale > 1) {
      const { x, y } = pose.current
      if (layer) layer.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`
    } else {
      layer?.style.removeProperty('transform')
    }
    if ((previous.scale > 1) !== (scale > 1)) setZoomed(scale > 1)
  }

  function reset(at?: Point) {
    clearTap()
    const wasTouching = !!gesture.current
    gesture.current = null
    const previous = livePose()
    const pivot = at ? local(at).y : (viewport.current?.clientHeight ?? 0) / 2
    paint(callbacks.current.feed ? { ...resting, y: pivot - (pivot - previous.y) / previous.scale } : resting)
    lock(false)
    if (wasTouching) callbacks.current.touchChanged(false)
  }

  function zoomAt(at: Point) {
    if (pose.current.scale > 1) {
      reset(at)
      return
    }
    callbacks.current.alignPage()
    const origin = local(at)
    const { x, y } = livePose()
    lock(true)
    paint({ scale: 2, x: 2 * x - origin.x, y: 2 * y - origin.y })
  }

  function tap(at: Point) {
    const rect = viewport.current?.getBoundingClientRect()
    if (!rect?.width) return
    const position = (at.x - rect.left) / rect.width
    const edge = position < 0.25 ? -1 : position >= 0.75 ? 1 : 0
    if (edge && (!isLocked() || callbacks.current.feed)) {
      clearTap()
      if (callbacks.current.edgeTaps) callbacks.current.turnPage(edge)
      return
    }

    const now = performance.now()
    const previous = pendingTap.current
    clearTap()
    if (previous && now - previous.time <= doubleTapMs && distance(previous.at, at) <= 30) {
      zoomAt(at)
      return
    }
    if (previous?.center) callbacks.current.togglePanels()
    const timer = window.setTimeout(() => {
      pendingTap.current = null
      if (!edge) callbacks.current.togglePanels()
    }, doubleTapMs)
    pendingTap.current = { at, time: now, timer, center: !edge }
  }

  function panBy(x: number, y: number) {
    const current = livePose()
    if (current.scale > 1) paint({ scale: current.scale, x: current.x + x, y: current.y + y })
  }

  useLayoutEffect(() => {
    const root = reader.current
    const strip = viewport.current
    if (!root || !strip) return

    const inViewport = (target: EventTarget | null) => strip.contains(target as Node)
    const viewportTouches = (event: TouchEvent) => Array.from(event.touches).filter(touch => inViewport(touch.target))
    const nearEdge = (touch: Touch) => touch.clientX <= edgeGuard || touch.clientX >= window.innerWidth - edgeGuard

    function beginPinch(a: Touch, b: Touch) {
      clearTap()
      if (!isLocked()) callbacks.current.alignPage()
      lock(true)
      const center = local(midpoint(a, b))
      const { scale, x, y } = livePose()
      gesture.current = {
        kind: 'pinch', ids: [a.identifier, b.identifier],
        distance: Math.max(1, distance(point(a), point(b))), scale,
        anchor: { x: (center.x - x) / scale, y: (center.y - y) / scale },
      }
    }

    function start(event: TouchEvent) {
      if ((event.target as Element | null)?.closest('dialog')) return
      if (event.touches.length > 1 || Array.from(event.changedTouches).some(nearEdge)) preventDefault(event)
      const touches = viewportTouches(event)
      if (!touches.length) return
      callbacks.current.touchChanged(true)
      if (touches.length >= 2) {
        if (gesture.current?.kind !== 'pinch') beginPinch(touches[0], touches[1])
      } else if (!gesture.current) {
        const touch = touches[0]
        const kind = isLocked() ? 'pan' : nearEdge(touch) ? 'edge' : 'native'
        if (kind !== 'native') preventDefault(event)
        gesture.current = { kind, id: touch.identifier, start: point(touch), pose: livePose(), moved: false }
      }
    }

    function move(event: TouchEvent) {
      const current = gesture.current
      if (!current) return
      const touches = viewportTouches(event)
      if (touches.length >= 2) {
        preventDefault(event)
        const a = current.kind === 'pinch' ? touches.find(touch => touch.identifier === current.ids[0]) : undefined
        const b = current.kind === 'pinch' ? touches.find(touch => touch.identifier === current.ids[1]) : undefined
        if (current.kind !== 'pinch' || !a || !b) {
          beginPinch(touches[0], touches[1])
          return
        }
        const center = local(midpoint(a, b))
        const scale = Math.max(1, Math.min(4, current.scale * distance(point(a), point(b)) / current.distance))
        paint({ scale, x: center.x - current.anchor.x * scale, y: center.y - current.anchor.y * scale })
        return
      }
      const touch = touches[0]
      if (!touch || current.kind === 'pinch' || touch.identifier !== current.id) return
      const at = point(touch)
      if (!current.moved && distance(current.start, at) > tapSlop) {
        current.moved = true
        clearTap()
        if (current.kind === 'native') callbacks.current.nativeDrag()
      }
      if (current.kind !== 'native') preventDefault(event)
      if (current.kind === 'pan') paint({
        scale: current.pose.scale,
        x: current.pose.x + at.x - current.start.x,
        y: current.pose.y + at.y - current.start.y,
      })
    }

    function end(event: TouchEvent) {
      const current = gesture.current
      if (!current) return
      const touches = viewportTouches(event)
      if (touches.length) {
        if (current.kind === 'pinch' && touches.length === 1) {
          gesture.current = { kind: 'pan', id: touches[0].identifier, start: point(touches[0]), pose: livePose(), moved: true }
        }
        return
      }

      gesture.current = null
      callbacks.current.touchChanged(false)
      lock(pose.current.scale > 1)
      if (current.kind !== 'native') preventDefault(event)
      if (current.kind === 'pinch') return
      const touch = Array.from(event.changedTouches).find(touch => touch.identifier === current.id)
      if (!touch) return
      const at = point(touch)
      const dx = at.x - current.start.x
      const dy = at.y - current.start.y
      const major = callbacks.current.feed ? dy : dx
      const minor = callbacks.current.feed ? dx : dy
      if (current.kind === 'edge' && Math.abs(major) >= 45 && Math.abs(major) > Math.abs(minor)) {
        callbacks.current.turnPage(major < 0 ? 1 : -1)
      } else if (!current.moved && distance(current.start, at) <= tapSlop) {
        tap(at)
      }
    }

    function cancel() {
      const current = gesture.current
      if (!current) return
      gesture.current = null
      clearTap()
      lock(pose.current.scale > 1)
      if (current.kind === 'native' && current.moved) callbacks.current.nativeDrag()
      callbacks.current.touchChanged(false)
    }

    root.addEventListener('touchstart', start, { passive: false })
    root.addEventListener('touchmove', move, { passive: false })
    root.addEventListener('touchend', end, { passive: false })
    root.addEventListener('touchcancel', cancel)
    root.addEventListener('gesturestart', preventDefault, { passive: false })
    root.addEventListener('gesturechange', preventDefault, { passive: false })
    return () => {
      root.removeEventListener('touchstart', start)
      root.removeEventListener('touchmove', move)
      root.removeEventListener('touchend', end)
      root.removeEventListener('touchcancel', cancel)
      root.removeEventListener('gesturestart', preventDefault)
      root.removeEventListener('gesturechange', preventDefault)
      clearTap()
    }
  }, [reader, viewport])

  return { zoomed, isLocked, reset, tap, panBy, zoomAt, clearTap }
}
