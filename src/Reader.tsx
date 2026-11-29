import { useEffect, useState } from 'react'
import { readPage, type Comic } from './db'
import { Icon } from './Icon'
import { useObjectUrl } from './useObjectUrl'

export function Reader({ comic, onBack }: { comic: Comic; onBack: () => void }) {
  const [index, setIndex] = useState(comic.currentPage)
  const [page, setPage] = useState<Blob>()
  const [error, setError] = useState(false)
  const url = useObjectUrl(page)

  useEffect(() => {
    let active = true
    readPage(comic.id, index).then(blob => {
      if (active) setPage(blob)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [comic.id, index])

  function goTo(next: number) {
    setPage(undefined)
    setError(false)
    setIndex(next)
  }

  return (
    <div className="reader">
      <header className="reader-header">
        <button type="button" className="icon-button" aria-label="Вернуться в библиотеку" onClick={onBack} autoFocus>
          <Icon name="back" />
        </button>
        <h1>{comic.title}</h1>
      </header>
      <main className="reader-page" aria-label="Страница комикса">
        {error ? <p role="alert">Не удалось открыть страницу.</p> : page && url ? (
          <img key={index} src={url} alt={`Страница ${index + 1}`} onError={() => setError(true)} />
        ) : <p role="status">Открываем страницу…</p>}
      </main>
      <nav className="reader-controls" aria-label="Листание">
        <button type="button" className="icon-button" aria-label="Предыдущая страница" disabled={index === 0 || (!page && !error)} onClick={() => goTo(index - 1)}>
          <Icon name="back" />
        </button>
        <span aria-live="polite">Стр. {index + 1} из {comic.pageCount}</span>
        <button type="button" className="icon-button" aria-label="Следующая страница" disabled={index + 1 === comic.pageCount || (!page && !error)} onClick={() => goTo(index + 1)}>
          <Icon name="next" />
        </button>
      </nav>
    </div>
  )
}
