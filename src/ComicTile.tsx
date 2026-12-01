import { useCallback, useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { loadCover, type Comic } from './db'
import { Icon } from './Icon'
import { useStoredImage } from './useStoredImage'

export function Cover({ comic, lazy = false }: { comic: Comic; lazy?: boolean }) {
  const { id, title, coverReady } = comic
  const load = useCallback(() => {
    if (coverReady === false) return Promise.reject(new Error('Обложка загружается.'))
    return loadCover(id)
  }, [id, coverReady])
  const { url, failed, onError } = useStoredImage(load)
  if (failed) return <span className="cover-fallback" aria-hidden="true">{title}</span>
  return url ? <img key={url} src={url} alt="" loading={lazy ? 'lazy' : 'eager'} decoding="async" draggable={false} onError={onError} /> : null
}

export function SyncBadge({ comic, progress }: { comic: Comic; progress?: number }) {
  const status = comic.syncStatus ?? 'local'
  const uploading = status === 'uploading' && progress !== undefined
  const label = uploading ? (progress ? `Загрузка в облако: ${Math.round(progress * 100)}%` : 'Загружаем в облако') :
    status === 'synced' ? 'В облаке' : status === 'too_large' ? 'Только на этом устройстве' :
      status === 'queued' || status === 'uploading' ? 'Ожидает отправки' :
        status === 'error' ? comic.syncError ?? 'Ошибка синхронизации' : 'На устройстве'
  return <span className="cloud-badge" role="img" aria-label={label} title={label}>
    {uploading ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="8" opacity=".3" strokeWidth="2" />
      <circle cx="12" cy="12" r="8" pathLength="100" strokeDasharray={`${progress ? progress * 100 : 20} 100`}
        strokeWidth="2" transform="rotate(-90 12 12)" />
    </svg> : <Icon name={status === 'synced' ? 'cloud' : 'cloudOff'} />}
  </span>
}

export function OwnedCollectionBadge() {
  return <span className="owned-collection-badge" role="img" aria-label="В коллекции" title="В коллекции">
    <Icon name="people" />
  </span>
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

export function ComicTile({ comic, onOpen, onMenu, uploadProgress, showCollectionBadge, selection }: TileProps & {
  uploadProgress?: number
  showCollectionBadge: boolean
  selection?: { checked: boolean; disabled: boolean; onChange: () => void }
}) {
  const content = <>
    <span className="comic-cover">
      <Cover comic={comic} lazy />
      <span className="format-badge">{comic.format}</span>
      {comic.sharedFor && <span className="collection-badge">Из коллекции</span>}
      {showCollectionBadge && <OwnedCollectionBadge />}
      <SyncBadge comic={comic} progress={uploadProgress} />
      <ComicProgress comic={comic} />
    </span>
    <span className="comic-title">{comic.title}</span>
    <span className="comic-meta">{comic.pageCount} стр.</span>
    {comic.syncStatus === 'too_large' && <span className="comic-meta">Только на этом устройстве</span>}
  </>
  return (
    <li className="comic-tile">
      {selection ? <div className="comic-open comic-select">
        {content}
        <label className="comic-select-target" htmlFor={`select-${comic.id}`} aria-hidden="true" />
        <input type="checkbox" className="comic-select-box" id={`select-${comic.id}`} aria-label={`Выбрать: ${comic.title}`}
          checked={selection.checked} disabled={selection.disabled} onChange={selection.onChange} />
      </div> : <>
        <ComicButton id={`comic-${comic.id}`} className="comic-open" comic={comic} onOpen={onOpen} onMenu={onMenu}>
          {content}
        </ComicButton>
        <button className="icon-button comic-more" type="button" aria-label={`Действия: ${comic.title}`} aria-haspopup="dialog" onClick={() => onMenu(comic)}>
          <Icon name="more" />
        </button>
      </>}
    </li>
  )
}
