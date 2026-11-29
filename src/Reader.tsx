import { useCallback, useState } from 'react'
import { loadPageImage, readPage, type Comic } from './db'
import { Icon } from './Icon'
import { useStoredImage } from './useStoredImage'

export function Reader({ comic, onBack }: { comic: Comic; onBack: () => void }) {
  const [index, setIndex] = useState(comic.currentPage)
  const { id, title, pageCount } = comic
  const load = useCallback(() => readPage(id, index), [id, index])
  const reload = useCallback(() => loadPageImage(id, index), [id, index])
  const { url, failed, onError } = useStoredImage(load, reload)
  const loading = !url && !failed

  return (
    <div className="reader">
      <header className="reader-header">
        <button type="button" className="icon-button" aria-label="Вернуться в библиотеку" onClick={onBack} autoFocus>
          <Icon name="back" />
        </button>
        <h1>{title}</h1>
      </header>
      <main className="reader-page" aria-label="Страница комикса">
        {failed ? <p role="alert">«{title}» — не удалось открыть страницу {index + 1}.</p> : url ? (
          <img key={url} src={url} alt={`Страница ${index + 1}`} onError={onError} />
        ) : <p role="status">Открываем страницу…</p>}
      </main>
      <nav className="reader-controls" aria-label="Листание">
        <button type="button" className="icon-button" aria-label="Предыдущая страница" disabled={index === 0 || loading} onClick={() => setIndex(index - 1)}>
          <Icon name="back" />
        </button>
        <span aria-live="polite">Стр. {index + 1} из {pageCount}</span>
        <button type="button" className="icon-button" aria-label="Следующая страница" disabled={index + 1 === pageCount || loading} onClick={() => setIndex(index + 1)}>
          <Icon name="next" />
        </button>
      </nav>
    </div>
  )
}
