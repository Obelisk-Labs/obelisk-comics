import { liveQuery } from 'dexie'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { AccountPage } from './AccountPage'
import { UpdateNotice, useAppUpdate } from './AppUpdate'
import { ComicMenu } from './ComicMenu'
import { ComicButton, ComicProgress, ComicTile, Cover, OwnedCollectionBadge, SyncBadge } from './ComicTile'
import { CloudSettings } from './cloud/CloudSettings'
import { CollectionInvite } from './cloud/CollectionInvite'
import { CollectionSettings } from './cloud/CollectionSettings'
import { OpenComic } from './cloud/OpenComic'
import { canSelectForCollection, retryCloud, setCollectionComics, useCloudLibrary, wakeCloud } from './cloud/library'
import { cloudError } from './cloud/storage'
import { clearLibrary, listComics, type Comic } from './db'
import { Icon } from './Icon'
import { importComics } from './importComics'
import { supabase } from './lib/supabase'
import { readRoute } from './readRoute'
import { Settings } from './Settings'

const filters = [
  { id: 'all', label: 'Все' },
  { id: 'reading', label: 'Читаю' },
  { id: 'new', label: 'Новые' },
  { id: 'finished', label: 'Прочитано' },
] as const

function comicStatus(comic: Comic) {
  if (comic.lastReadAt === null) return 'new'
  return (comic.finished ?? comic.currentPage + 1 === comic.pageCount) ? 'finished' : 'reading'
}

function subscribeToRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

function isSafariTab() {
  const { userAgent, maxTouchPoints, standalone } = navigator as Navigator & { standalone?: boolean }
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  return ios && /Safari\//.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA/.test(userAgent) &&
    !standalone && !window.matchMedia('(display-mode: standalone)').matches
}

function normalizeTitle(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim()
}

function EmptyLibrary({ disabled, onImport }: { disabled: boolean; onImport: () => void }) {
  return (
    <div className="empty-library">
      <svg className="comic-mark" aria-hidden="true" viewBox="0 0 128 128" fill="none">
        <rect x="18" y="14" width="92" height="100" rx="12" />
        <path d="M28 24h72L28 63V24Z" fill="currentColor" stroke="none" />
        <path d="M100 35v38H30l70-38ZM28 83h72v21H28z" />
      </svg>
      <p>В библиотеке пока нет комиксов.</p>
      <button className="pill add-button" type="button" disabled={disabled} onClick={onImport}>Импортировать комиксы</button>
    </div>
  )
}

export function App() {
  const input = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const scrollRegion = useRef<HTMLDivElement>(null)
  const importing = useRef(false)
  const clearingRef = useRef(false)
  const [clearing, setClearing] = useState(false)
  const visit = useRef<{ triggerId: string; scrollTop: number } | null>(null)
  const [allComics, setComics] = useState<Comic[]>()
  const hash = useSyncExternalStore(subscribeToRoute, () => window.location.hash)
  const readingId = readRoute(hash)
  const cloud = useCloudLibrary()
  const comics = allComics?.filter(comic => !comic.deletePending && !cloud.unavailableShared?.has(comic.id) &&
    (comic.sharedFor ? comic.sharedFor === cloud.ownerId &&
      (comic.inCollection !== false || (readingId === comic.id && cloud.finishingSharedId === comic.id)) :
      comic.fileDownloaded !== false || comic.ownerId === cloud.ownerId))
  const [databaseError, setDatabaseError] = useState(false)
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('all')
  const [collectionFilter, setCollectionFilter] = useState<string>()
  const [selection, setSelection] = useState<string[]>()
  const [collectionBusy, setCollectionBusy] = useState(false)
  const [collectionError, setCollectionError] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [report, setReport] = useState<Awaited<ReturnType<typeof importComics>>>()
  const settingsPage = hash === '#/settings'
  const accountPage = supabase && hash === '#/account'
  const [menu, setMenu] = useState<Comic>()
  const [safariNotice, setSafariNotice] = useState(isSafariTab)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const composing = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const selectButton = useRef<HTMLButtonElement>(null)
  const page = accountPage ? 'account' : settingsPage ? 'settings' : 'library'
  const selecting = !!selection && !!cloud.ownerId && page === 'library' && !readingId
  const previousPage = useRef(page)
  const update = useAppUpdate()
  const updatesBlocked = !!progress || clearing || collectionBusy
  const libraryReady = comics !== undefined || databaseError

  useEffect(() => {
    const subscription = liveQuery(listComics).subscribe({
      next: items => { setComics(items); wakeCloud() },
      error: () => setDatabaseError(true),
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (menu?.sharedFor && (menu.sharedFor !== cloud.ownerId || cloud.unavailableShared?.has(menu.id))) {
      setMenu(undefined)
    }
  }, [menu, cloud.ownerId, cloud.unavailableShared])

  useEffect(() => {
    setSelection(undefined)
    setCollectionError('')
  }, [cloud.ownerId])

  useEffect(() => {
    if (libraryReady) document.getElementById('startup-splash')?.dispatchEvent(new window.Event('app-ready'))
  }, [libraryReady])

  useLayoutEffect(() => {
    if (readingId) return
    if (page === 'account') {
      previousPage.current = page
      return
    }
    if (visit.current && page === 'library') {
      const { triggerId, scrollTop } = visit.current
      visit.current = null
      const trigger = document.getElementById(triggerId) ?? addButton.current
      trigger?.focus({ preventScroll: true })
      if (scrollRegion.current) scrollRegion.current.scrollTop = scrollTop
    } else if (page !== previousPage.current) {
      visit.current = null
      heading.current?.focus({ preventScroll: true })
      if (scrollRegion.current) scrollRegion.current.scrollTop = 0
    }
    previousPage.current = page
  }, [readingId, page])

  useLayoutEffect(() => {
    if (searchOpen) searchInput.current?.focus()
  }, [searchOpen])

  function clearSearch() {
    composing.current = false
    setSearchText('')
    setQuery('')
  }

  function closeSearch() {
    clearSearch()
    setSearchOpen(false)
    searchButton.current?.focus()
  }

  async function eraseLibrary() {
    if (importing.current || clearingRef.current || update.restarting || cloud.uploadId) throw new Error('Другая операция ещё выполняется.')
    clearingRef.current = true
    setClearing(true)
    try {
      await clearLibrary()
      clearSearch()
      setSearchOpen(false)
      setFilter('all')
      setCollectionFilter(undefined)
      setReport(undefined)
      retryCloud()
    } finally {
      clearingRef.current = false
      setClearing(false)
    }
  }

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length || importing.current || clearingRef.current || update.restarting) return

    importing.current = true
    setReport(undefined)
    try {
      setReport(await importComics(files, (done, total) => setProgress({ done, total }), cloud.ownerId))
    } catch {
      setReport({ imported: 0, errors: ['Не удалось импортировать файлы.'] })
    } finally {
      importing.current = false
      setProgress(undefined)
    }
  }

  function openComic(comic: Comic, triggerId: string) {
    visit.current = { triggerId, scrollTop: scrollRegion.current?.scrollTop ?? 0 }
    window.location.hash = `/read/${encodeURIComponent(comic.id)}`
    window.history.replaceState({ fromLibrary: true }, '')
  }

  function beginSelection() {
    setCollectionFilter(undefined)
    setFilter('all')
    setCollectionError('')
    setSelection([])
    if (settingsPage) window.location.hash = '/'
  }

  function endSelection() {
    setSelection(undefined)
    setCollectionError('')
    requestAnimationFrame(() => selectButton.current?.focus())
  }

  function toggleSelected(id: string) {
    setSelection(ids => ids?.includes(id) ? ids.filter(item => item !== id) : [...(ids ?? []), id])
  }

  async function changeSelection(ids: string[], inCollection: boolean) {
    setCollectionBusy(true)
    setCollectionError('')
    try {
      await setCollectionComics(ids, inCollection)
      endSelection()
    } catch (error) {
      setCollectionError(cloudError(error, 'коллекции'))
    } finally {
      setCollectionBusy(false)
    }
  }

  function backToLibrary() {
    if (readRoute() !== readingId) return
    if (window.history.state?.fromLibrary) window.history.back()
    else window.location.replace('#/')
  }

  if (readingId) {
    const comic = comics?.find(item => item.id === readingId)
    if (comic) return <OpenComic key={comic.id} comic={comic} ownerId={cloud.ownerId} ready={cloud.ready}
      onBack={backToLibrary} update={update} updatesBlocked={updatesBlocked} />

    const unavailable = cloud.unavailableShared?.get(readingId)
    const error = databaseError || (!unavailable && !!comics && cloud.ready)
    return <main className="reader reader-route-message">
      <p role={error ? 'alert' : 'status'}>{databaseError ? 'Не удалось открыть библиотеку.' :
        unavailable ?? (error ? 'Комикс не найден.' : 'Открываем комикс…')}</p>
      <button className="pill" type="button" onClick={backToLibrary}>В библиотеку</button>
    </main>
  }

  if (accountPage && supabase) return <AccountPage auth={supabase.auth} />

  const normalizedQuery = normalizeTitle(query)
  const collectionFilters = new Map<string, string>()
  if (cloud.collections) {
    for (const { collection, access } of cloud.collections.foreign) {
      if (access?.status === 'approved') collectionFilters.set(collection.id, collection.title)
    }
  } else {
    for (const comic of comics ?? []) {
      if (comic.collectionId && comic.collectionTitle) collectionFilters.set(comic.collectionId, comic.collectionTitle)
    }
  }
  const selectedCollection = collectionFilter && collectionFilters.has(collectionFilter) ? collectionFilter : undefined
  const scopedComics = selecting ? comics?.filter(comic => !comic.sharedFor && (!comic.ownerId || comic.ownerId === cloud.ownerId)) :
    selectedCollection ? comics?.filter(comic => comic.collectionId === selectedCollection) : comics
  const ownedInCollection = new Set(comics?.filter(comic => comic.inCollection && canSelectForCollection(comic, cloud.ownerId))
    .map(comic => comic.cloudId)).size
  const selectedIds = comics?.filter(comic => selection?.includes(comic.id) && canSelectForCollection(comic, cloud.ownerId))
    .map(comic => comic.id) ?? []
  const pendingRequests = cloud.collections?.incoming.filter(request => request.status === 'pending').length ?? 0
  const visibleComics = scopedComics?.filter(comic => (
    (filter === 'all' || comicStatus(comic) === filter) && (!normalizedQuery || normalizeTitle(comic.title).includes(normalizedQuery))
  ))
  const latest = scopedComics?.reduce<Comic | undefined>((last, comic) => (
    comic.lastReadAt !== null && comic.lastReadAt > (last?.lastReadAt ?? -1) ? comic : last
  ), undefined)
  const importDisabled = !!progress || clearing || databaseError || update.restarting
  const openPicker = () => input.current?.click()
  const notices = <>
    <UpdateNotice update={update} blocked={updatesBlocked} />
    {safariNotice && <aside className="app-notice safari-notice" aria-label="Открыто в Safari">
      <div>
        <p className="notice-title">Открыто в Safari</p>
        <p className="notice-detail">Safari может очистить данные библиотеки. Добавьте «Комиксы» на экран «Домой» через меню «Поделиться» и запускайте с иконки.</p>
      </div>
      <button className="icon-button" type="button" aria-label="Скрыть предупреждение" onClick={() => {
        setSafariNotice(false)
        heading.current?.focus()
      }}><Icon name="close" /></button>
    </aside>}
  </>

  return <>
    <div className={selecting ? 'app tabbed-app selecting' : 'app tabbed-app'} ref={scrollRegion}>
      <header className="library-header">
        <h1 ref={heading} tabIndex={-1} id={settingsPage ? 'settings-title' : 'library-title'}>{settingsPage ? 'Настройки' : 'Библиотека'}</h1>
        {!settingsPage && <div className="library-actions">
          {cloud.ownerId && <button ref={selectButton} className="pill" type="button" aria-pressed={selecting}
            onClick={beginSelection} disabled={selecting || databaseError}>Выбрать</button>}
          <button ref={searchButton} className="icon-button" type="button" aria-label={searchOpen ? 'Закрыть поиск' : 'Поиск'}
            aria-expanded={searchOpen} aria-controls="library-search" onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)}>
            <Icon name={searchOpen ? 'close' : 'search'} />
          </button>
          <button ref={addButton} className="icon-button add-button" type="button" aria-label="Импорт комиксов"
            disabled={importDisabled} onClick={openPicker}>
            <Icon name="plus" />
          </button>
          <input ref={input} type="file" multiple hidden onChange={chooseFiles} />
        </div>}
      </header>

      {settingsPage ? <Settings notices={notices} comicCount={comics?.length} importing={!!progress || !!cloud.uploadId}
        cloudPanel={cloud.ownerId && <>
          <CollectionSettings key={cloud.ownerId} catalog={cloud.collections} error={cloud.collectionError}
            comicCount={ownedInCollection} onSelect={beginSelection} />
          <CloudSettings key={'cloud-' + cloud.ownerId} comics={allComics ?? []} ownerId={cloud.ownerId}
            usedBytes={cloud.usedBytes} error={cloud.error} />
        </>}
        clearing={clearing} restarting={update.restarting} onClear={eraseLibrary} /> : <main className="library" aria-labelledby="library-title">
        {notices}
        {!selecting && cloud.ownerId && cloud.collections && <CollectionInvite key={cloud.ownerId} ownerId={cloud.ownerId}
          catalog={cloud.collections} onDismiss={() => heading.current?.focus()} />}
        <div className="library-search" id="library-search" role="search" hidden={!searchOpen}>
          <input ref={searchInput} type="search" aria-label="Поиск по названию" placeholder="Название комикса"
            value={searchText} onCompositionStart={() => { composing.current = true }} onCompositionEnd={event => {
              composing.current = false
              setSearchText(event.currentTarget.value)
              setQuery(event.currentTarget.value)
            }} onChange={event => {
              const value = event.currentTarget.value
              setSearchText(value)
              if (!composing.current) setQuery(value)
            }} onKeyDown={event => {
              if (event.key === 'Escape' && !composing.current && !event.nativeEvent.isComposing) {
                event.preventDefault()
                closeSearch()
              }
            }} />
          {searchText && <button className="icon-button" type="button" aria-label="Очистить поиск" onClick={() => {
            clearSearch()
            searchInput.current?.focus()
          }}><Icon name="close" /></button>}
        </div>
        <p className="visually-hidden" role="status">{normalizedQuery && comics?.length ?
          visibleComics?.length ? `Найдено комиксов — ${visibleComics.length}.` : 'По этому запросу ничего не найдено.' : ''}</p>
        <div className="filters" role="group" aria-label="Фильтр библиотеки">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" className="pill" aria-pressed={!selectedCollection && filter === id} onClick={() => {
              setCollectionFilter(undefined)
              setFilter(id)
            }}>
              {label}
            </button>
          ))}
          {!selecting && Array.from(collectionFilters, ([id, title]) =>
            <button key={id} type="button" className="pill collection-filter" aria-pressed={selectedCollection === id}
              onClick={() => { setCollectionFilter(id); setFilter('all') }}>{title}</button>
          )}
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

        {!selecting && latest && !normalizedQuery && (
          <section className="continue-section" aria-labelledby="continue-title">
            <h2 id="continue-title">Продолжить</h2>
            <ComicButton id="continue-comic" className="continue-card" comic={latest} onOpen={openComic} onMenu={setMenu}>
              <span className="continue-cover">
                <Cover comic={latest} />
                {latest.inCollection && canSelectForCollection(latest, cloud.ownerId) && <OwnedCollectionBadge />}
                <SyncBadge comic={latest} progress={cloud.uploadId === latest.id ? cloud.uploadProgress : undefined} />
              </span>
              <span className="continue-details">
                <span className="comic-title">{latest.title}</span>
                <span className="comic-meta">Стр. {latest.currentPage + 1} из {latest.pageCount}</span>
                {latest.sharedFor && <span className="comic-meta">Из коллекции</span>}
                <ComicProgress comic={latest} />
              </span>
              <Icon name="next" />
            </ComicButton>
          </section>
        )}

        {databaseError ? <p className="library-message" role="alert">Не удалось открыть библиотеку.</p> :
          !comics ? <p className="library-message" role="status">Открываем библиотеку…</p> :
          !comics.length ? <EmptyLibrary disabled={importDisabled} onImport={openPicker} /> : !visibleComics?.length ? (
            <p className="library-message" role={normalizedQuery ? undefined : 'status'}>{normalizedQuery ? 'По этому запросу ничего не найдено.' : 'В этом разделе пока нет комиксов.'}</p>
          ) : (
            <ul className="comic-grid" aria-label={normalizedQuery ? 'Результаты поиска' : 'Комиксы'}>
              {visibleComics.map(comic => <ComicTile key={comic.id} comic={comic} onOpen={openComic} onMenu={setMenu}
                showCollectionBadge={comic.inCollection === true && canSelectForCollection(comic, cloud.ownerId)}
                selection={selecting ? { checked: selectedIds.includes(comic.id),
                  disabled: collectionBusy || !canSelectForCollection(comic, cloud.ownerId), onChange: () => toggleSelected(comic.id) } : undefined}
                uploadProgress={cloud.uploadId === comic.id ? cloud.uploadProgress : undefined} />)}
            </ul>
          )}
      </main>}
    </div>

    {selecting ? <section className="collection-selection-bar" aria-label="Действия с выбранными комиксами" aria-busy={collectionBusy}>
      <div className="collection-selection-status">
        <p role="status">Выбрано: {selectedIds.length}</p>
        <button className="pill" type="button" onClick={endSelection} disabled={collectionBusy}>Отмена</button>
      </div>
      {collectionError && <p className="settings-detail" role="alert">{collectionError}</p>}
      <div className="collection-selection-actions">
        <button className="pill" type="button" disabled={!selectedIds.length || collectionBusy}
          onClick={() => void changeSelection(selectedIds, true)}>Добавить в коллекцию</button>
        <button className="pill" type="button" disabled={!selectedIds.length || collectionBusy}
          onClick={() => void changeSelection(selectedIds, false)}>Убрать из коллекции</button>
      </div>
    </section> : <nav className="tab-bar" aria-label="Разделы приложения">
      <div className="tab-bar-items">
        <a className="tab" href="#/" aria-current={!settingsPage ? 'page' : undefined}>
          <Icon name="library" />
          Библиотека
        </a>
        <button className="tab" type="button" disabled>
          <Icon name="folder" />
          Папки
        </button>
        <a className="tab" href="#/settings" aria-current={settingsPage ? 'page' : undefined}>
          <Icon name="settings" />
          Настройки
          {pendingRequests > 0 && <>
            <span className="settings-request-count" aria-hidden="true">{pendingRequests}</span>
            <span className="visually-hidden">Новых запросов на доступ: {pendingRequests}</span>
          </>}
        </a>
      </div>
    </nav>}

    {menu && !settingsPage && (!menu.sharedFor || comics?.some(comic => comic.id === menu.id)) &&
      <ComicMenu comic={allComics?.find(comic => comic.id === menu.id) ?? menu}
      ownerId={cloud.ownerId} onClose={deleted => {
      setMenu(undefined)
      if (deleted) addButton.current?.focus()
    }} />}
  </>
}
