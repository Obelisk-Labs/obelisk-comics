import { useCallback, useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { loadCover, type Comic } from './db'
import { Icon } from './Icon'
import { useStoredImage } from './useStoredImage'

export function Cover({ comic, lazy = false }: { comic: Comic; lazy?: boolean }) {
  const { id, title } = comic
  const load = useCallback(() => loadCover(id), [id])
  const { url, failed, onError } = useStoredImage(load)
  if (failed) return <span className="cover-fallback" aria-hidden="true">{title}</span>
  return url ? <img key={url} src={url} alt="" loading={lazy ? 'lazy' : 'eager'} decoding="async" draggable={false} onError={onError} /> : null
}

export function ComicProgress({ comic }: { comic: Comic }) {
  const value = comic.lastReadAt === null ? 0 : comic.currentPage + 1
  return <progress className="comic-progress" aria-label="Прогресс чтения" value={value} max={comic.pageCount} />
}

interface TileProps {
  comic: Comic
  onOpen: (comic: Comic, triggerId: string) => void
  onMenu: (comic: Comic) => void
}

export function ComicButton({ comic, onOpen, onMenu, id, className, children }: TileProps & {
  id: string
  className: string
  children: ReactNode
}) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)
  const held = useRef(false)

  useEffect(() => () => window.clearTimeout(press.current?.timer), [])

  function cancelPress() {
    window.clearTimeout(press.current?.timer)
    press.current = null
  }

  function startPress(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return
    held.current = false
    const timer = window.setTimeout(() => {
      press.current = null
      held.current = true
      onMenu(comic)
    }, 500)
    press.current = { timer, x: event.clientX, y: event.clientY }
  }

  function movePress(event: PointerEvent<HTMLButtonElement>) {
    if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10) {
      cancelPress()
    }
  }

  return (
    <button id={id} className={className} type="button"
      onPointerDown={startPress}
      onPointerMove={movePress}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onContextMenu={event => {
        event.preventDefault()
        cancelPress()
        held.current = true
        onMenu(comic)
      }}
      onClick={event => {
        if (!held.current || event.detail === 0) onOpen(comic, id)
      }}
    >
      {children}
    </button>
  )
}

export function ComicTile({ comic, onOpen, onMenu }: TileProps) {
  return (
    <li className="comic-tile">
      <ComicButton id={`comic-${comic.id}`} className="comic-open" comic={comic} onOpen={onOpen} onMenu={onMenu}>
        <span className="comic-cover">
          <Cover comic={comic} lazy />
          <span className="format-badge">{comic.format}</span>
          <ComicProgress comic={comic} />
        </span>
        <span className="comic-title">{comic.title}</span>
        <span className="comic-meta">{comic.pageCount} стр.</span>
      </ComicButton>
      <button className="icon-button comic-more" type="button" aria-label={`Действия: ${comic.title}`} aria-haspopup="dialog" onClick={() => onMenu(comic)}>
        <Icon name="more" />
      </button>
    </li>
  )
}
