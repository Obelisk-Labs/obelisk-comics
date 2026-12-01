import { useEffect, useRef, useState } from 'react'
import { db, deleteComic, evictComic, type Comic } from './db'
import { canSelectForCollection, downloadComic, queueCloudDeletion, setCollectionComics } from './cloud/library'
import { cloudError } from './cloud/storage'

type Removal = 'local' | 'device' | 'everywhere'

export function ComicMenu({ comic, ownerId, onClose }: {
  comic: Comic
  ownerId?: string
  onClose: (deleted?: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const deleted = useRef(false)
  const [confirm, setConfirm] = useState<Removal>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<number>()
  const cloud = !!comic.cloudId
  const owns = cloud && !comic.sharedFor && !!ownerId && ownerId === comic.ownerId
  const canDownload = owns || (!!comic.sharedFor && comic.sharedFor === ownerId)
  const canShowCollection = !!ownerId && !comic.sharedFor && (!comic.ownerId || comic.ownerId === ownerId)
  const canSetCollection = canSelectForCollection(comic, ownerId)

  useEffect(() => {
    dialog.current?.showModal()
    cancel.current?.focus()
  }, [])
  useEffect(() => { if (confirm) cancel.current?.focus() }, [confirm])

  async function remove() {
    setBusy(true)
    setError('')
    try {
      const current = await db.comics.get(comic.id)
      if (current?.syncStatus === 'uploading' && ownerId === current.ownerId) throw new Error('Дождитесь окончания загрузки в облако.')
      if (confirm === 'device') await evictComic(comic.id)
      else if (confirm === 'everywhere') await queueCloudDeletion(comic)
      else await deleteComic(comic.id)
      deleted.current = confirm !== 'device'
      dialog.current?.close()
    } catch (error) {
      setError(cloudError(error))
      setBusy(false)
    }
  }

  async function download() {
    setBusy(true)
    setProgress(0)
    setError('')
    try {
      await downloadComic(comic, setProgress)
      dialog.current?.close()
    } catch (error) {
      setError(cloudError(error))
      setBusy(false)
      setProgress(undefined)
    }
  }

  async function toggleCollection(checked: boolean) {
    setBusy(true)
    setError('')
    try {
      await setCollectionComics([comic.id], checked)
    } catch (error) {
      setError(cloudError(error, 'коллекции'))
    } finally {
      setBusy(false)
    }
  }

  const description = confirm === 'device' ? 'Страницы будут удалены с этого устройства. Комикс останется в облаке.' :
    confirm === 'everywhere' ? 'Комикс будет удалён из облачной библиотеки и с этого устройства.' :
      'Комикс и его прогресс чтения будут удалены с этого устройства.'

  return <dialog ref={dialog} className="comic-menu" aria-labelledby="menu-title" aria-busy={busy}
    onCancel={event => {
      event.preventDefault()
      if (!busy) dialog.current?.close()
    }}
    onClose={() => onClose(deleted.current)}
  >
    <h2 id="menu-title">{confirm ? 'Удалить комикс?' : comic.title}</h2>
    {confirm && <p>{description}</p>}
    {!confirm && canShowCollection && <>
      <label className="collection-switch">В коллекции
        <input type="checkbox" role="switch" checked={comic.inCollection === true} disabled={!canSetCollection || busy}
          aria-describedby={!canSetCollection ? 'collection-menu-hint' : undefined}
          onChange={event => void toggleCollection(event.currentTarget.checked)} />
      </label>
      {!canSetCollection && <p className="settings-detail" id="collection-menu-hint">Сначала загрузите в облако</p>}
    </>}
    {(error || comic.syncError) && <p role="alert">{error || comic.syncError}</p>}
    {progress !== undefined && <progress aria-label="Загрузка комикса" value={progress} max={1} />}
    <div className="menu-actions">
      <button ref={cancel} className="pill" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Отмена</button>
      {confirm ? <button className="pill delete-confirm" type="button" disabled={busy} onClick={remove}>
        {busy ? 'Удаляем…' : confirm === 'device' ? 'Удалить с устройства' : 'Удалить всё'}
      </button> : cloud ? <>
        {canDownload && !comic.fileDownloaded && !comic.deletePending && <button className="pill" type="button" disabled={busy} onClick={download}>Скачать для офлайна</button>}
        {comic.fileDownloaded && <button className="pill" type="button" disabled={busy} onClick={() => setConfirm('device')}>Удалить с устройства</button>}
        {owns && <button className="pill delete-action" type="button" disabled={busy} onClick={() => setConfirm('everywhere')}>Удалить везде</button>}
      </> : <button className="pill delete-action" type="button" disabled={busy} onClick={() => setConfirm('local')}>Удалить</button>}
    </div>
  </dialog>
}
