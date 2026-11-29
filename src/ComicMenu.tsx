import { useEffect, useRef, useState } from 'react'
import { deleteComic, type Comic } from './db'

export function ComicMenu({ comic, onClose }: { comic: Comic; onClose: (deleted?: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const deleted = useRef(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    dialog.current?.showModal()
    cancel.current?.focus()
  }, [])
  useEffect(() => { if (confirm) cancel.current?.focus() }, [confirm])

  async function remove() {
    if (!confirm) {
      setConfirm(true)
      return
    }

    setBusy(true)
    setError(false)
    try {
      await deleteComic(comic.id)
      deleted.current = true
      dialog.current?.close()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="comic-menu" aria-labelledby="menu-title" aria-busy={busy}
      onCancel={event => {
        event.preventDefault()
        if (!busy) dialog.current?.close()
      }}
      onClose={() => onClose(deleted.current)}
    >
      <h2 id="menu-title">{confirm ? 'Удалить комикс?' : comic.title}</h2>
      {confirm && <p>«{comic.title}» и его прогресс чтения будут удалены с этого устройства.</p>}
      {error && <p role="alert">Не удалось удалить комикс. Попробуйте ещё раз.</p>}
      <div className="menu-actions">
        <button ref={cancel} className="pill" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Отмена</button>
        <button className={confirm ? 'pill delete-confirm' : 'pill delete-action'} type="button" disabled={busy} onClick={remove}>
          {busy ? 'Удаляем…' : 'Удалить'}
        </button>
      </div>
    </dialog>
  )
}
