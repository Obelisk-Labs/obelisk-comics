import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadPageImage, type Comic } from './db'
import { Icon } from './Icon'
import { useReadingProgress } from './useReadingProgress'
import { useStoredImage } from './useStoredImage'

const nearbyPages = 2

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
  const initialPage = useRef(Math.max(0, Math.min(comic.currentPage, pageCount - 1))).current
  const currentPage = useRef(initialPage)
  const [index, setIndex] = useState(initialPage)
  const [panelsVisible, setPanelsVisible] = useState(true)
  const [thumbnailStrip, setThumbnailStrip] = useState<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLElement>(null)
  const pageWidth = useRef(0)
  const tap = useRef<{ x: number; y: number; scrollLeft: number } | null>(null)
  const leaving = useRef(false)
  const { schedule, flush, failed } = useReadingProgress(id, initialPage)
  const first = Math.max(0, index - nearbyPages)
  const last = Math.min(pageCount - 1, index + nearbyPages)

  useLayoutEffect(() => {
    const strip = viewport.current
    if (!strip) return
    const fitPage = () => {
      if (strip.clientWidth === pageWidth.current) return
      pageWidth.current = strip.clientWidth
      strip.scrollLeft = currentPage.current * pageWidth.current
    }
    fitPage()
    const resize = new ResizeObserver(fitPage)
    resize.observe(strip)
    return () => resize.disconnect()
  }, [])

  function selectPage(page: number) {
    if (page === currentPage.current) return
    currentPage.current = page
    setIndex(page)
    schedule(page)
  }

  function goToPage(requested: number, animate: boolean) {
    const page = Math.max(0, Math.min(requested, pageCount - 1))
    const strip = viewport.current
    if (!strip || page === currentPage.current) return

    const width = strip.clientWidth
    const distance = Math.abs(strip.scrollLeft - page * width)
    if (animate && width && distance <= width && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      strip.scrollTo({ left: page * width, behavior: 'smooth' })
    } else {
      strip.scrollLeft = page * width
      selectPage(page)
    }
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
          const page = Math.round(strip.scrollLeft / pageWidth.current)
          selectPage(Math.max(0, Math.min(page, pageCount - 1)))
        }}
        onPointerDown={event => {
          if (event.isPrimary && event.currentTarget.contains(event.target as Node)) {
            tap.current = { x: event.clientX, y: event.clientY, scrollLeft: event.currentTarget.scrollLeft }
          }
        }}
        onPointerCancel={() => { tap.current = null }}
        onClickCapture={event => {
          if (!event.currentTarget.contains(event.target as Node)) return
          const start = tap.current
          tap.current = null
          if (event.detail > 0 && (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10 ||
            Math.abs(event.currentTarget.scrollLeft - start.scrollLeft) > 10)) event.stopPropagation()
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          goToPage(index + (event.key === 'ArrowLeft' ? -1 : 1), false)
        }}
      >
        {Array.from({ length: pageCount }, (_, page) => (
          <div key={page} className="reader-page" aria-hidden={page !== index}>
            {page >= first && page <= last && <ReaderPage comic={comic} page={page} active={page === index}
              thumbnail={thumbnailStrip?.children.item(page - first) ?? null} onSelect={goToPage} />}
            {page === index && <div className="reader-tap-zones">
              <button type="button" aria-label="Предыдущая страница" disabled={index === 0}
                onClick={event => goToPage(index - 1, event.detail > 0)} />
              <button type="button" aria-label={panelsVisible ? 'Скрыть панели чтения' : 'Показать панели чтения'}
                aria-controls="reader-header reader-controls" aria-expanded={panelsVisible}
                onClick={() => setPanelsVisible(visible => !visible)} />
              <button type="button" aria-label="Следующая страница" disabled={index + 1 === pageCount}
                onClick={event => goToPage(index + 1, event.detail > 0)} />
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
