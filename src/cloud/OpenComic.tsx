import { useEffect, useState } from 'react'
import { Reader } from '../Reader'
import { db, type Comic } from '../db'
import { prepareCloudReading } from './library'
import { cloudError } from './storage'

export function OpenComic({ comic, ownerId, ready, ...props }: Omit<Parameters<typeof Reader>[0], 'comic'> & {
  comic: Comic
  ownerId?: string
  ready: boolean
}) {
  const [book, setBook] = useState<Comic | undefined>(() =>
    !comic.cloudId && comic.fileDownloaded !== false ? comic : undefined)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const needsCloud = !!comic.cloudId || comic.fileDownloaded === false

  useEffect(() => {
    if (!needsCloud || book || !ready) return
    let current = true
    setError('')
    setProgress(0)
    void prepareCloudReading(comic, value => { if (current) setProgress(value) })
      .then(() => db.comics.get(comic.id))
      .then(fresh => {
        if (!fresh) throw new Error('Комикс был удалён.')
        if (current) setBook(fresh)
      })
      .catch(error => { if (current) setError(cloudError(error)) })
    return () => { current = false }
  }, [comic.id, ownerId, ready, needsCloud, book, attempt])

  if (!needsCloud || book) {
    return <Reader {...props} comic={book ? { ...comic, currentPage: book.currentPage } : comic} />
  }

  return <main className="reader reader-route-message">
    {error ? <p role="alert">{error}</p> : comic.fileDownloaded ?
      <p role="status">Открываем комикс…</p> :
      <div className="cloud-download">
        <p role="status">Скачиваем «{comic.title}»…</p>
        <progress value={progress} max={1} aria-label="Загрузка комикса" />
      </div>}
    {error && <button className="pill" type="button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>}
    <button className="pill" type="button" onClick={props.onBack}>В библиотеку</button>
  </main>
}
