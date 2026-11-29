import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { UpdateNotice, type AppUpdate } from './AppUpdate'
import { loadPageImage, saveComicReadingSettings, type Comic } from './db'
import { Icon } from './Icon'
import { feedOffset, useFeedProximity, visibleFeedPage } from './readerFeed'
import { ReadingSettingsSheet } from './ReadingSettingsSheet'
import { readSettings, storeSettings } from './readingSettings'
import { trimPage } from './trimPage'
import { useReaderGestures } from './useReaderGestures'
import { useReadingProgress } from './useReadingProgress'
import { useReadingWakeLock } from './useReadingWakeLock'
import { useStoredImage } from './useStoredImage'

const nearbyPages = 2
const scrollIdleMs = 120
const alignedTolerance = 0.5

function clampPage(page: number, pageCount: number) {
  return Math.max(0, Math.min(page, pageCount - 1))
}

function visualIndex(index: number, count: number, rtl: boolean) {
  return rtl ? count - 1 - index : index
}

function ReaderPage({ comic, page, active, trim, thumbnail, onMeasure, onSelect }: {
  comic: Comic
  page: number
  active: boolean
  trim: boolean
  thumbnail: Element | null
  onMeasure?: (page: number, ratio: number) => void
  onSelect: (page: number, animate: boolean) => void
}) {
  const { id, title } = comic
  const load = useCallback(async () => {
    const image = await loadPageImage(id, page)
    return trim ? trimPage(image) : image
  }, [id, page, trim])
  const { url, failed, onError } = useStoredImage(load)

  return (
    <>
      <div className="reader-image-frame">
        <div className="reader-photo">
          {url ? <img key={url} src={url} alt={`Страница ${page + 1}`} onError={onError} draggable={false} decoding="async"
            onLoad={onMeasure ? event => {
              const { naturalWidth, naturalHeight } = event.currentTarget
              if (naturalWidth && naturalHeight) onMeasure(page, naturalWidth / naturalHeight)
            } : undefined} /> :
            failed ? <p role="alert">«{title}» — не удалось открыть страницу {page + 1}.</p> :
            active && <p role="status">Открываем страницу…</p>}
        </div>
      </div>
      {thumbnail && createPortal(
        <button className="reader-thumbnail" type="button" aria-label={`Перейти к странице ${page + 1}`}
          aria-current={active ? 'page' : undefined} onClick={event => onSelect(page, event.detail > 0)}>
          {url ? <img src={url} alt="" decoding="async" draggable={false} onError={onError} /> : page + 1}
        </button>,
        thumbnail,
      )}
    </>
  )
}

export function Reader({ comic, onBack, update, updatesBlocked }: {
  comic: Comic
  onBack: () => void
  update: AppUpdate
  updatesBlocked: boolean
}) {
  const { id, title, pageCount } = comic
  const [settings, setSettings] = useState(readSettings)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [settingsError, setSettingsError] = useState(false)
  const [landscape, setLandscape] = useState(() => window.innerWidth > window.innerHeight)
  const overrides = comic.readingSettings ?? {}
  const mode = overrides.mode ?? settings.mode
  const direction = overrides.direction ?? settings.direction
  const feed = mode === 'feed'
  const spread = mode === 'spread' && landscape
  const rtl = direction === 'rtl'
  const groupSize = spread ? 2 : 1
  const slotCount = Math.ceil(pageCount / groupSize)
  const initialPage = useRef(clampPage(comic.currentPage, pageCount)).current
  const currentPage = useRef(initialPage)
  const targetIndex = useRef(initialPage)
  const [index, setIndex] = useState(initialPage)
  const [panelsVisible, setPanelsVisible] = useState(true)
  const [thumbnailStrip, setThumbnailStrip] = useState<HTMLDivElement | null>(null)
  const reader = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLElement>(null)
  const pageWidth = useRef(0)
  const feedTarget = useRef<number | null>(null)
  const [ratios, setRatios] = useState<Record<number, number>>({})
  const feedAnchor = useRef<{ page: number; offset: number } | null>(null)
  const near = useFeedProximity(viewport, feed, pageCount)
  const mouse = useRef<{ x: number; y: number; lastX: number; lastY: number; moved: boolean } | null>(null)
  const programmaticScroll = useRef(false)
  const hasScrollEnd = useRef(false)
  const scrollTimer = useRef<number | undefined>(undefined)
  const touching = useRef(false)
  const leaving = useRef(false)
  const { schedule, flush, failed } = useReadingProgress(id, initialPage)
  const wakeStatus = useReadingWakeLock(settings.wakeLock)
  const first = Math.max(0, index - nearbyPages)
  const last = Math.min(pageCount - 1, index + nearbyPages)

  useEffect(() => {
    try { storeSettings(settings); setSettingsError(false) } catch { setSettingsError(true) }
  }, [settings])

  function measurePage(page: number, ratio: number) {
    if (ratios[page] === ratio) return
    if (viewport.current && !feedAnchor.current) {
      const anchor = currentPage.current
      feedAnchor.current = { page: anchor, offset: feedOffset(viewport.current, anchor) }
    }
    setRatios(previous => ({ ...previous, [page]: ratio }))
  }

  useLayoutEffect(() => {
    const strip = viewport.current
    const anchor = feedAnchor.current
    feedAnchor.current = null
    if (!feed || !strip || !anchor || anchor.page !== currentPage.current) return
    const delta = feedOffset(strip, anchor.page) - anchor.offset
    if (delta) {
      strip.scrollTop += delta
      if (feedTarget.current !== null) feedTarget.current += delta
    }
  }, [feed, ratios])

  const selectPage = useCallback((page: number) => {
    if (page === currentPage.current) return
    currentPage.current = page
    setIndex(page)
    schedule(page)
  }, [schedule])

  const pageLeft = useCallback((page: number, width: number) => (
    visualIndex(Math.floor(page / groupSize), slotCount, rtl) * width
  ), [groupSize, rtl, slotCount])

  const pageForScroll = useCallback((strip: HTMLElement) => {
    if (feed) return visibleFeedPage(strip, currentPage.current)
    const slot = clampPage(Math.round(strip.scrollLeft / pageWidth.current), slotCount)
    const group = visualIndex(slot, slotCount, rtl)
    return Math.floor(currentPage.current / groupSize) === group ? currentPage.current : group * groupSize
  }, [feed, groupSize, rtl, slotCount])

  const finishScroll = useCallback((strip: HTMLElement) => {
    if (touching.current && !programmaticScroll.current) return
    if (feed) {
      window.clearTimeout(scrollTimer.current)
      const goal = feedTarget.current
      feedTarget.current = null
      programmaticScroll.current = false
      if (goal !== null && Math.abs(strip.scrollTop - goal) > alignedTolerance) {
        strip.scrollTo({ top: goal, behavior: 'instant' })
      }
      targetIndex.current = pageForScroll(strip)
      selectPage(targetIndex.current)
      return
    }
    const width = pageWidth.current
    if (!width || strip.clientWidth !== width || strip.hasAttribute('data-zoom-locked')) return

    window.clearTimeout(scrollTimer.current)
    const page = programmaticScroll.current ? targetIndex.current : pageForScroll(strip)
    const left = pageLeft(page, width)
    if (Math.abs(strip.scrollLeft - left) > alignedTolerance) {
      strip.style.scrollSnapType = 'none'
      strip.scrollTo({ left, behavior: 'instant' })
    }
    strip.style.removeProperty('scroll-snap-type')
    programmaticScroll.current = false
    targetIndex.current = page
    selectPage(page)
  }, [feed, pageForScroll, pageLeft, selectPage])

  const gestures = useReaderGestures(reader, viewport, {
    feed,
    spread,
    edgeTaps: settings.edgeTaps,
    currentPage: () => currentPage.current,
    alignPage: () => {
      const strip = viewport.current
      if (!strip?.clientWidth) return
      pageWidth.current = strip.clientWidth
      programmaticScroll.current = true
      finishScroll(strip)
    },
    turnPage: offset => turnPage(offset, true),
    togglePanels: () => setPanelsVisible(visible => !visible),
    nativeDrag: () => { if (viewport.current) handScrollToGesture(viewport.current) },
    touchChanged: active => {
      touching.current = active
      if (!active && !hasScrollEnd.current && viewport.current) waitForScrollEnd(viewport.current)
    },
  })

  useLayoutEffect(() => {
    const strip = viewport.current
    if (!strip) return
    const fitPage = (force = false) => {
      if (strip.clientWidth && strip.clientHeight) setLandscape(strip.clientWidth > strip.clientHeight)
      if (!force && (!strip.clientWidth || strip.clientWidth === pageWidth.current)) return
      const page = !feed && programmaticScroll.current ? targetIndex.current : currentPage.current
      if (gestures.isLocked()) gestures.reset()
      delete strip.dataset.feedScale
      pageWidth.current = strip.clientWidth
      targetIndex.current = page
      feedTarget.current = null
      if (feed) {
        window.clearTimeout(scrollTimer.current)
        programmaticScroll.current = false
        strip.style.removeProperty('scroll-snap-type')
        strip.scrollLeft = 0
        strip.scrollTop = feedOffset(strip, currentPage.current)
        return
      }
      strip.scrollTop = 0
      programmaticScroll.current = true
      finishScroll(strip)
    }
    const onScrollEnd = () => finishScroll(strip)
    hasScrollEnd.current = 'onscrollend' in strip
    if (hasScrollEnd.current) strip.addEventListener('scrollend', onScrollEnd)
    fitPage(true)
    const resize = new ResizeObserver(() => fitPage())
    resize.observe(strip)
    return () => {
      strip.removeEventListener('scrollend', onScrollEnd)
      resize.disconnect()
      window.clearTimeout(scrollTimer.current)
    }
  }, [feed, finishScroll, settings.fit])

  function waitForScrollEnd(strip: HTMLElement, delay = scrollIdleMs) {
    window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => finishScroll(strip), delay)
  }

  function handScrollToGesture(strip: HTMLElement) {
    if (!programmaticScroll.current) return
    window.clearTimeout(scrollTimer.current)
    programmaticScroll.current = false
    feedTarget.current = null
    strip.style.removeProperty('scroll-snap-type')
    targetIndex.current = pageForScroll(strip)
    selectPage(targetIndex.current)
    if (!hasScrollEnd.current) waitForScrollEnd(strip)
  }

  function scrollFeedTo(strip: HTMLElement, requested: number, animate: boolean) {
    const top = Math.max(0, Math.min(requested, strip.scrollHeight - strip.clientHeight))
    const from = strip.scrollTop
    const smooth = animate && !programmaticScroll.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    feedTarget.current = top
    programmaticScroll.current = true
    waitForScrollEnd(strip, hasScrollEnd.current ? 700 : scrollIdleMs)
    strip.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
    if (!smooth || Math.abs(from - top) <= alignedTolerance) finishScroll(strip)
  }

  function goToPage(requested: number, animate: boolean) {
    const page = clampPage(requested, pageCount)
    const strip = viewport.current
    if (!strip || (!feed && page === targetIndex.current)) return

    if (gestures.isLocked()) gestures.reset()
    else gestures.clearTap()
    if (feed) {
      scrollFeedTo(strip, feedOffset(strip, page), animate)
      return
    }
    targetIndex.current = page
    const width = strip.clientWidth
    const left = pageLeft(page, width)
    const distance = Math.abs(strip.scrollLeft - left)
    const smooth = animate && !programmaticScroll.current && distance <= width &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!width) {
      selectPage(page)
      return
    }

    pageWidth.current = width
    programmaticScroll.current = true
    strip.style.scrollSnapType = 'none'
    // A watchdog also covers Safari versions that advertise scrollend but miss an interrupted scroll.
    waitForScrollEnd(strip, hasScrollEnd.current ? 700 : scrollIdleMs)
    strip.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' })
    if (!smooth) selectPage(page)
    if (distance <= alignedTolerance) finishScroll(strip)
  }

  function turnPage(offset: number, animate: boolean) {
    if (feed && viewport.current) {
      const strip = viewport.current
      scrollFeedTo(strip, (feedTarget.current ?? strip.scrollTop) + offset * strip.clientHeight, animate)
    } else if (!gestures.isLocked()) {
      const current = Math.floor(targetIndex.current / groupSize)
      const next = clampPage(current + (rtl ? -offset : offset), slotCount)
      if (next !== current) goToPage(next * groupSize, animate)
    }
  }

  async function backToLibrary() {
    if (leaving.current) return
    leaving.current = true
    await flush()
    onBack()
  }

  const group = Math.floor(index / groupSize)
  const slides = Array.from({ length: slotCount }, (_, slot) => {
    const logicalSlot = visualIndex(slot, slotCount, rtl)
    const pageStart = logicalSlot * groupSize
    const pages = Array.from({ length: Math.min(groupSize, pageCount - pageStart) }, (_, offset) => pageStart + offset)
    if (spread && rtl) pages.reverse()
    const active = logicalSlot === group
    const contents = pages.map(page => {
      const visible = page >= first && page <= last && (!feed || !near || near.has(page) || page === index)
      return <div key={page} className="reader-page-content" data-reader-page={page}>
        {visible && <ReaderPage comic={comic} page={page} active={active} trim={settings.trim}
          thumbnail={thumbnailStrip?.children.item(page - first) ?? null} onMeasure={feed ? measurePage : undefined}
          onSelect={goToPage} />}
      </div>
    })

    return <div key={pageStart} className="reader-page" data-slide-page={pageStart} aria-hidden={!feed && !active}
      style={feed ? { '--feed-ratio': ratios[pageStart] ?? 2 / 3 } as CSSProperties : undefined}>
      {spread ? <div className="reader-image-frame reader-spread-frame">
        <div className="reader-photo reader-spread-photo">{contents}</div>
      </div> : contents}
      {active && <div className="reader-tap-zones">
        <button type="button" aria-label={rtl ? 'Следующая страница' : 'Предыдущая страница'}
          disabled={!settings.edgeTaps || (!feed && (gestures.zoomed || (rtl ? group + 1 === slotCount : group === 0)))}
          onClick={() => turnPage(-1, false)} />
        <button type="button" aria-label={panelsVisible ? 'Скрыть панели чтения' : 'Показать панели чтения'}
          aria-controls="reader-header reader-controls" aria-expanded={panelsVisible}
          onClick={() => setPanelsVisible(visible => !visible)} />
        <button type="button" aria-label={rtl ? 'Предыдущая страница' : 'Следующая страница'}
          disabled={!settings.edgeTaps || (!feed && (gestures.zoomed || (rtl ? group === 0 : group + 1 === slotCount)))}
          onClick={() => turnPage(1, false)} />
      </div>}
    </div>
  })

  return (
    <div ref={reader} className="reader" data-feed={feed ? '' : undefined} data-fit={settings.fit}>
      <header id="reader-header" className="reader-header" hidden={!panelsVisible}>
        <button type="button" className="icon-button" aria-label="Вернуться в библиотеку" onClick={backToLibrary} autoFocus>
          <Icon name="back" />
        </button>
        <h1>{title}</h1>
        <button type="button" className="icon-button" aria-label="Закладка" disabled><Icon name="bookmark" /></button>
        <button type="button" className="icon-button" aria-label="Настройки чтения" aria-haspopup="dialog"
          aria-expanded={sheetOpen} onClick={() => { gestures.clearTap(); setSheetOpen(true) }}><Icon name="settings" /></button>
      </header>

      <div className="reader-update" data-panels={panelsVisible}>
        <UpdateNotice update={update} blocked={updatesBlocked} beforeRestart={flush} />
      </div>

      <main ref={viewport} className="reader-viewport" data-feed={feed ? '' : undefined} aria-label={`Чтение — ${title}`} tabIndex={0}
        onScroll={event => {
          const strip = event.currentTarget
          if (!pageWidth.current || strip.clientWidth !== pageWidth.current || (!feed && gestures.isLocked())) return
          if (!programmaticScroll.current) {
            targetIndex.current = pageForScroll(strip)
            selectPage(targetIndex.current)
          }
          if (!hasScrollEnd.current) waitForScrollEnd(strip)
        }}
        onPointerDown={event => {
          if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0 ||
            !event.currentTarget.contains(event.target as Node)) return
          const { clientX: x, clientY: y } = event
          mouse.current = { x, y, lastX: x, lastY: y, moved: false }
        }}
        onPointerMove={event => {
          const start = mouse.current
          if (event.pointerType === 'touch' || !event.isPrimary || !start) return
          if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
            start.moved = true
            gestures.clearTap()
          }
          if (!start.moved) return
          gestures.panBy(event.clientX - start.lastX, event.clientY - start.lastY)
          start.lastX = event.clientX
          start.lastY = event.clientY
        }}
        onPointerCancel={event => {
          if (event.pointerType === 'touch' || !event.currentTarget.contains(event.target as Node)) return
          mouse.current = null
          if (!gestures.isLocked()) handScrollToGesture(event.currentTarget)
        }}
        onWheel={event => {
          if ((feed ? event.deltaY : event.deltaX) && event.currentTarget.contains(event.target as Node) && !gestures.isLocked()) {
            handScrollToGesture(event.currentTarget)
          }
        }}
        onPointerUp={event => {
          if (event.pointerType === 'touch' || !event.isPrimary || !event.currentTarget.contains(event.target as Node)) return
          const start = mouse.current
          mouse.current = null
          if (start && !start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 10) {
            gestures.tap({ x: event.clientX, y: event.clientY })
          }
        }}
        onKeyDown={event => {
          if (event.key === '+' || event.key === '=') {
            event.preventDefault()
            if (!gestures.isLocked()) {
              const rect = event.currentTarget.getBoundingClientRect()
              gestures.zoomAt({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
            }
            return
          }
          if (event.key === '0' && gestures.isLocked()) {
            event.preventDefault()
            gestures.reset()
            return
          }
          if (gestures.zoomed && event.key.startsWith('Arrow')) {
            event.preventDefault()
            if (event.key === 'ArrowLeft') gestures.panBy(48, 0)
            if (event.key === 'ArrowRight') gestures.panBy(-48, 0)
            if (event.key === 'ArrowUp') gestures.panBy(0, 48)
            if (event.key === 'ArrowDown') gestures.panBy(0, -48)
            return
          }
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          turnPage(event.key === 'ArrowLeft' ? -1 : 1, false)
        }}
      >
        {feed ? <div className="reader-feed-track">{slides}</div> : slides}
      </main>

      <div className="reader-dimmer" aria-hidden="true" style={{ opacity: 1 - settings.brightness / 100 }} />
      <nav id="reader-controls" className="reader-controls" aria-label="Листание" hidden={!panelsVisible}>
        <div ref={setThumbnailStrip} className="reader-thumbnails" dir={direction}>
          {Array.from({ length: nearbyPages * 2 + 1 }, (_, slot) => <div key={slot} />)}
        </div>
        <input className="reader-range" dir={direction} type="range" min={1} max={pageCount} value={index + 1}
          aria-label="Страница тома" aria-valuetext={`Страница ${index + 1} из ${pageCount}`}
          disabled={pageCount < 2} onChange={event => goToPage(event.currentTarget.valueAsNumber - 1, false)} />
        <span className="reader-counter" aria-live="polite">Стр. {index + 1} из {pageCount}</span>
        {failed && <span role="status">Не удалось сохранить прогресс.</span>}
      </nav>
      {sheetOpen && <ReadingSettingsSheet settings={settings} overrides={overrides} wakeStatus={wakeStatus}
        storageError={settingsError} onChange={patch => setSettings(previous => ({ ...previous, ...patch }))}
        onOverride={(key, value) => saveComicReadingSettings(id, key, value)} onClose={() => setSheetOpen(false)} />}
    </div>
  )
}
