import { liveQuery } from 'dexie'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { ComicMenu } from './ComicMenu'
import { ComicButton, ComicProgress, ComicTile, Cover } from './ComicTile'
import { listComics, type Comic } from './db'
import { Icon } from './Icon'
import { importComics } from './importComics'
import { Reader } from './Reader'

const filters = [
  { id: 'all', label: 'Все' },
  { id: 'reading', label: 'Читаю' },
  { id: 'new', label: 'Новые' },
  { id: 'finished', label: 'Прочитано' },
] as const

function comicStatus(comic: Comic) {
  if (comic.lastReadAt === null) return 'new'
  return comic.currentPage + 1 === comic.pageCount ? 'finished' : 'reading'
}

function readRoute() {
  const match = /^#\/read\/([^/]+)$/.exec(window.location.hash)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

function subscribeToRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

function EmptyLibrary() {
  return (
    <div className="empty-library">
      <svg className="comic-mark" aria-hidden="true" viewBox="0 0 128 128" fill="none">
        <rect x="18" y="14" width="92" height="100" rx="12" />
        <path d="M28 24h72L28 63V24Z" fill="currentColor" stroke="none" />
        <path d="M100 35v38H30l70-38ZM28 83h72v21H28z" />
      </svg>
      <p>В библиотеке пока нет комиксов. Нажмите «+», чтобы добавить.</p>
    </div>
  )
}

export function App() {
  const input = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const importing = useRef(false)
  const visit = useRef<{ triggerId: string; scrollY: number } | null>(null)
  const [comics, setComics] = useState<Comic[]>()
  const [databaseError, setDatabaseError] = useState(false)
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('all')
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [report, setReport] = useState<Awaited<ReturnType<typeof importComics>>>()
  const readingId = useSyncExternalStore(subscribeToRoute, readRoute)
  const [menu, setMenu] = useState<Comic>()

  useEffect(() => {
    const subscription = liveQuery(listComics).subscribe({
      next: setComics,
      error: () => setDatabaseError(true),
    })
    return () => subscription.unsubscribe()
  }, [])

  useLayoutEffect(() => {
    if (!readingId && visit.current) {
      const { triggerId, scrollY } = visit.current
      visit.current = null
      const trigger = document.getElementById(triggerId) ?? addButton.current
      trigger?.focus({ preventScroll: true })
      window.scrollTo(0, scrollY)
    }
  }, [readingId])

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length || importing.current) return

    importing.current = true
    setReport(undefined)
    try {
      setReport(await importComics(files, (done, total) => setProgress({ done, total })))
    } catch {
      setReport({ imported: 0, errors: ['Не удалось импортировать файлы.'] })
    } finally {
      importing.current = false
      setProgress(undefined)
    }
  }

  function openComic(comic: Comic, triggerId: string) {
    visit.current = { triggerId, scrollY: window.scrollY }
    window.location.hash = `/read/${encodeURIComponent(comic.id)}`
    window.history.replaceState({ fromLibrary: true }, '')
  }

  function backToLibrary() {
    if (readRoute() !== readingId) return
    if (window.history.state?.fromLibrary) window.history.back()
    else window.location.replace('#/')
  }

  if (readingId) {
    const comic = comics?.find(item => item.id === readingId)
    if (comic) return <Reader key={comic.id} comic={comic} onBack={backToLibrary} />

    const error = databaseError || !!comics
    return <main className="reader reader-route-message">
      <p role={error ? 'alert' : 'status'}>{databaseError ? 'Не удалось открыть библиотеку.' :
        comics ? 'Комикс не найден.' : 'Открываем комикс…'}</p>
      <button className="pill" type="button" onClick={backToLibrary}>В библиотеку</button>
    </main>
  }

  const visibleComics = comics?.filter(comic => filter === 'all' || comicStatus(comic) === filter)
  const latest = comics?.reduce<Comic | undefined>((last, comic) => (
    comic.lastReadAt !== null && comic.lastReadAt > (last?.lastReadAt ?? -1) ? comic : last
  ), undefined)

  return (
    <div className="app">
      <header className="library-header">
        <h1 id="library-title">Библиотека</h1>
        <div className="library-actions">
          <button className="icon-button" type="button" aria-label="Поиск" disabled>
            <Icon name="search" />
          </button>
          <button ref={addButton} className="icon-button add-button" type="button" aria-label="Импорт комиксов"
            disabled={!!progress || databaseError} onClick={() => input.current?.click()}>
            <Icon name="plus" />
          </button>
          <input ref={input} type="file" multiple hidden onChange={chooseFiles} />
        </div>
      </header>

      <main className="library" aria-labelledby="library-title">
        <div className="filters" role="group" aria-label="Фильтр библиотеки">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" className="pill" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>

        <div className="import-status" aria-live="polite">
          {progress && (
            <div className="import-progress">
              <label htmlFor="import-progress">Импортируем файлы · {progress.done} из {progress.total}</label>
              <progress id="import-progress" value={progress.done} max={progress.total} />
            </div>
          )}
          {report && (
            <div className="import-report">
              {report.imported > 0 && <p>Комиксов добавлено — {report.imported}.</p>}
              {report.errors.length > 0 && <ul>{report.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
            </div>
          )}
        </div>

        {latest && (
          <section className="continue-section" aria-labelledby="continue-title">
            <h2 id="continue-title">Продолжить</h2>
            <ComicButton id="continue-comic" className="continue-card" comic={latest} onOpen={openComic} onMenu={setMenu}>
              <span className="continue-cover"><Cover comic={latest} /></span>
              <span className="continue-details">
                <span className="comic-title">{latest.title}</span>
                <span className="comic-meta">Стр. {latest.currentPage + 1} из {latest.pageCount}</span>
                <ComicProgress comic={latest} />
              </span>
              <Icon name="next" />
            </ComicButton>
          </section>
        )}

        {databaseError ? <p className="library-message" role="alert">Не удалось открыть библиотеку.</p> :
          !comics ? <p className="library-message" role="status">Открываем библиотеку…</p> :
          !comics.length ? <EmptyLibrary /> : !visibleComics?.length ? (
            <p className="library-message" role="status">В этом разделе пока нет комиксов.</p>
          ) : (
            <ul className="comic-grid" aria-label="Комиксы">
              {visibleComics.map(comic => <ComicTile key={comic.id} comic={comic} onOpen={openComic} onMenu={setMenu} />)}
            </ul>
          )}
      </main>

      <nav className="tab-bar" aria-label="Разделы приложения">
        <span className="tab" aria-current="page">
          <Icon name="library" />
          Библиотека
        </span>
        <button className="tab" type="button" disabled>
          <Icon name="folder" />
          Папки
        </button>
        <button className="tab" type="button" disabled>
          <Icon name="settings" />
          Настройки
        </button>
      </nav>

      {menu && <ComicMenu comic={menu} onClose={deleted => {
        setMenu(undefined)
        if (deleted) addButton.current?.focus()
      }} />}
    </div>
  )
}
