import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadPageImage, type Comic } from './db'
import { Icon } from './Icon'
import { useReadingProgress } from './useReadingProgress'
import { useStoredImage } from './useStoredImage'

const nearbyPages = 2
const scrollIdleMs = 120
const alignedTolerance = 0.5

function clampPage(page: number, pageCount: number) {
  return Math.max(0, Math.min(page, pageCount - 1))
}

function ReaderPage({ comic, page, active, thumbnail, onSelect }: {
  comic: Comic
  page: number
  active: boolean
  thumbnail: Element | null
  onSelect: (page: number, animate: boolean) => void
}) {
  const { id, title } = comic
  const load = useCallback(() => loadPageImage(id, page), [id, page])
  const { url, failed, onError } = useStoredImage(load)

  return (
    <>
      {url ? <img key={url} src={url} alt={`Страница ${page + 1}`} onError={onError} draggable={false} decoding="async" /> :
        failed ? <p role="alert">«{title}» — не удалось открыть страницу {page + 1}.</p> :
        active && <p role="status">Открываем страницу…</p>}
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

export function Reader({ comic, onBack }: { comic: Comic; onBack: () => void }) {
  const { id, title, pageCount } = comic
  const initialPage = useRef(clampPage(comic.currentPage, pageCount)).current
  const currentPage = useRef(initialPage)
  const targetIndex = useRef(initialPage)
  const [index, setIndex] = useState(initialPage)
  const [panelsVisible, setPanelsVisible] = useState(true)
  const [thumbnailStrip, setThumbnailStrip] = useState<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLElement>(null)
  const pageWidth = useRef(0)
  const tap = useRef<{ x: number; y: number } | null>(null)
  const programmaticScroll = useRef(false)
  const hasScrollEnd = useRef(false)
  const scrollTimer = useRef<number | undefined>(undefined)
  const touching = useRef(false)
  const leaving = useRef(false)
  const { schedule, flush, failed } = useReadingProgress(id, initialPage)
  const first = Math.max(0, index - nearbyPages)
  const last = Math.min(pageCount - 1, index + nearbyPages)

  const selectPage = useCallback((page: number) => {
    if (page === currentPage.current) return
    currentPage.current = page
    setIndex(page)
    schedule(page)
  }, [schedule])

  const finishScroll = useCallback((strip: HTMLElement) => {
    if (touching.current && !programmaticScroll.current) return
    const width = pageWidth.current
    if (!width || strip.clientWidth !== width) return

    window.clearTimeout(scrollTimer.current)
    const page = programmaticScroll.current ? targetIndex.current : clampPage(Math.round(strip.scrollLeft / width), pageCount)
    const left = page * width
    if (Math.abs(strip.scrollLeft - left) > alignedTolerance) {
      strip.style.scrollSnapType = 'none'
      strip.scrollTo({ left, behavior: 'instant' })
    }
    strip.style.removeProperty('scroll-snap-type')
    programmaticScroll.current = false
    targetIndex.current = page
    selectPage(page)
  }, [pageCount, selectPage])

  useLayoutEffect(() => {
    const strip = viewport.current
    if (!strip) return
    const fitPage = () => {
      if (!strip.clientWidth || strip.clientWidth === pageWidth.current) return
      pageWidth.current = strip.clientWidth
      programmaticScroll.current = true
      finishScroll(strip)
    }
    const onScrollEnd = () => finishScroll(strip)
    hasScrollEnd.current = 'onscrollend' in strip
    if (hasScrollEnd.current) strip.addEventListener('scrollend', onScrollEnd)
    fitPage()
    const resize = new ResizeObserver(fitPage)
    resize.observe(strip)
    return () => {
      strip.removeEventListener('scrollend', onScrollEnd)
      resize.disconnect()
      window.clearTimeout(scrollTimer.current)
    }
  }, [finishScroll])

  function waitForScrollEnd(strip: HTMLElement, delay = scrollIdleMs) {
    window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => finishScroll(strip), delay)
  }

  function handScrollToGesture(strip: HTMLElement) {
    if (!programmaticScroll.current) return
    window.clearTimeout(scrollTimer.current)
    programmaticScroll.current = false
    strip.style.removeProperty('scroll-snap-type')
    targetIndex.current = clampPage(Math.round(strip.scrollLeft / pageWidth.current), pageCount)
    selectPage(targetIndex.current)
    if (!hasScrollEnd.current) waitForScrollEnd(strip)
  }

  function goToPage(requested: number, animate: boolean) {
    const page = clampPage(requested, pageCount)
    const strip = viewport.current
    if (!strip || page === targetIndex.current) return

    targetIndex.current = page
    const width = strip.clientWidth
    const distance = Math.abs(strip.scrollLeft - page * width)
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
    strip.scrollTo({ left: page * width, behavior: smooth ? 'smooth' : 'instant' })
    if (!smooth) selectPage(page)
    if (distance <= alignedTolerance) finishScroll(strip)
  }

  function turnPage(offset: number, animate: boolean) {
    goToPage(targetIndex.current + offset, animate)
  }

  async function backToLibrary() {
    if (leaving.current) return
    leaving.current = true
    await flush()
    onBack()
  }

  return (
    <div className="reader">
      <header id="reader-header" className="reader-header" hidden={!panelsVisible}>
        <button type="button" className="icon-button" aria-label="Вернуться в библиотеку" onClick={backToLibrary} autoFocus>
          <Icon name="back" />
        </button>
        <h1>{title}</h1>
        <button type="button" className="icon-button" aria-label="Закладка" disabled><Icon name="bookmark" /></button>
        <button type="button" className="icon-button" aria-label="Настройки чтения" disabled><Icon name="settings" /></button>
      </header>

      <main ref={viewport} className="reader-viewport" aria-label={`Чтение — ${title}`} tabIndex={0}
        onScroll={event => {
          const strip = event.currentTarget
          if (!pageWidth.current || strip.clientWidth !== pageWidth.current) return
          if (!programmaticScroll.current) {
            targetIndex.current = clampPage(Math.round(strip.scrollLeft / pageWidth.current), pageCount)
            selectPage(targetIndex.current)
          }
          if (!hasScrollEnd.current) waitForScrollEnd(strip)
        }}
        onPointerDown={event => {
          if (event.isPrimary && event.button === 0 && event.currentTarget.contains(event.target as Node)) {
            tap.current = { x: event.clientX, y: event.clientY }
          }
        }}
        onPointerMove={event => {
          const start = tap.current
          if (event.isPrimary && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) tap.current = null
        }}
        onPointerCancel={event => {
          if (!event.currentTarget.contains(event.target as Node)) return
          tap.current = null
          handScrollToGesture(event.currentTarget)
        }}
        onWheel={event => {
          if (event.deltaX && event.currentTarget.contains(event.target as Node)) handScrollToGesture(event.currentTarget)
        }}
        onTouchStart={event => {
          if (event.currentTarget.contains(event.target as Node)) touching.current = true
        }}
        onTouchEnd={event => {
          if (!event.currentTarget.contains(event.target as Node) || event.touches.length) return
          touching.current = false
          if (!hasScrollEnd.current) waitForScrollEnd(event.currentTarget)
        }}
        onTouchCancel={event => {
          if (!event.currentTarget.contains(event.target as Node)) return
          touching.current = false
          tap.current = null
          handScrollToGesture(event.currentTarget)
          if (!hasScrollEnd.current) waitForScrollEnd(event.currentTarget)
        }}
        onPointerUp={event => {
          if (!event.isPrimary || !event.currentTarget.contains(event.target as Node)) return
          const start = tap.current
          tap.current = null
          if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) return
          const { left, width } = event.currentTarget.getBoundingClientRect()
          if (!width) return
          const position = (event.clientX - left) / width
          if (position < 0.25) turnPage(-1, true)
          else if (position >= 0.75) turnPage(1, true)
          else setPanelsVisible(visible => !visible)
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          turnPage(event.key === 'ArrowLeft' ? -1 : 1, false)
        }}
      >
        {Array.from({ length: pageCount }, (_, page) => (
          <div key={page} className="reader-page" aria-hidden={page !== index}>
            {page >= first && page <= last && <ReaderPage comic={comic} page={page} active={page === index}
              thumbnail={thumbnailStrip?.children.item(page - first) ?? null} onSelect={goToPage} />}
            {page === index && <div className="reader-tap-zones">
              <button type="button" aria-label="Предыдущая страница" disabled={index === 0}
                onClick={() => turnPage(-1, false)} />
              <button type="button" aria-label={panelsVisible ? 'Скрыть панели чтения' : 'Показать панели чтения'}
                aria-controls="reader-header reader-controls" aria-expanded={panelsVisible}
                onClick={() => setPanelsVisible(visible => !visible)} />
              <button type="button" aria-label="Следующая страница" disabled={index + 1 === pageCount}
                onClick={() => turnPage(1, false)} />
            </div>}
          </div>
        ))}
      </main>

      <nav id="reader-controls" className="reader-controls" aria-label="Листание" hidden={!panelsVisible}>
        <div ref={setThumbnailStrip} className="reader-thumbnails">
          {Array.from({ length: nearbyPages * 2 + 1 }, (_, slot) => <div key={slot} />)}
        </div>
        <input className="reader-range" type="range" min={1} max={pageCount} value={index + 1}
          aria-label="Страница тома" aria-valuetext={`Страница ${index + 1} из ${pageCount}`}
          disabled={pageCount < 2} onChange={event => goToPage(event.currentTarget.valueAsNumber - 1, false)} />
        <span className="reader-counter" aria-live="polite">Стр. {index + 1} из {pageCount}</span>
        {failed && <span role="status">Не удалось сохранить прогресс.</span>}
      </nav>
    </div>
  )
}
