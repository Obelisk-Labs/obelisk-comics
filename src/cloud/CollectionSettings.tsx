import { useRef, useState, type FormEvent } from 'react'
import type { CollectionAccess, CollectionCatalog } from './db'
import { decideCollectionRequest, refreshCollectionAccess, saveCollection } from './library'
import { cloudError } from './storage'

const requestDate = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' })

export function CollectionSettings({ catalog, error, comicCount, onSelect }: {
  catalog?: CollectionCatalog
  error?: string
  comicCount: number
  onSelect: () => void
}) {
  const [draft, setDraft] = useState<{ title: string; description: string }>()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [revoking, setRevoking] = useState<CollectionAccess>()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { title, description } = draft ?? { title: catalog?.mine?.title ?? '', description: catalog?.mine?.description ?? '' }
  const pending = catalog?.incoming.filter(request => request.status === 'pending') ?? []
  const approved = catalog?.incoming.filter(request => request.status === 'approved') ?? []

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setActionError('')
    try {
      await action()
    } catch (error) {
      setActionError(cloudError(error, 'коллекции'))
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || busy) return
    void run(async () => {
      await saveCollection(title.trim(), description.trim())
      setDraft(undefined)
    })
  }

  function decide(request: CollectionAccess, decision: 'approved' | 'declined' | 'revoke') {
    void run(async () => {
      await decideCollectionRequest(request.collection_id, request.user_id, decision)
      if (decision === 'revoke') dialog.current?.close()
      heading.current?.focus()
    })
  }

  return <section className="settings-card collection-settings" aria-labelledby="collection-heading">
    <h2 id="collection-heading" ref={heading} tabIndex={-1}>Моя коллекция</h2>
    {!catalog && !error && <p className="settings-detail" role="status">Загружаем коллекции…</p>}
    {error && <>
      <p role="alert">{error}</p>
      <button className="pill" type="button" disabled={busy} onClick={refreshCollectionAccess}>Обновить коллекции</button>
    </>}
    {catalog && <form className="collection-form" onSubmit={save}>
      <label className="account-field">Название
        <input required value={title} disabled={busy} onChange={event => setDraft({ title: event.target.value, description })} />
      </label>
      <label className="account-field">Описание
        <textarea rows={2} value={description} disabled={busy} onChange={event => setDraft({ title, description: event.target.value })} />
      </label>
      <button className="pill" type="submit" disabled={!title.trim() || busy || (!!catalog.mine && !draft)}>
        {catalog.mine ? 'Сохранить изменения' : 'Создать коллекцию'}
      </button>
    </form>}
    {actionError && !revoking && <p role="alert">{actionError}</p>}
    <p className="settings-detail">В коллекции: {comicCount} комиксов</p>
    <button className="pill" type="button" onClick={onSelect}>Выбрать комиксы</button>
    {catalog?.mine && <>
      <h3>Запросы на доступ</h3>
      {!pending.length ? <p className="settings-detail">Новых запросов нет.</p> :
        <ul className="collection-requests">{pending.map(request => <li key={request.user_id}>
          <strong>{request.user_email ?? 'Email недоступен'}</strong>
          <time className="settings-detail" dateTime={request.requested_at}>{requestDate.format(new Date(request.requested_at))}</time>
          <div className="collection-actions">
            <button type="button" className="pill" disabled={busy} onClick={() => decide(request, 'approved')}>Одобрить</button>
            <button type="button" className="pill" disabled={busy} onClick={() => decide(request, 'declined')}>Отклонить</button>
          </div>
        </li>)}</ul>}
      <h3>Одобренный доступ</h3>
      {!approved.length ? <p className="settings-detail">Пока никому не предоставлен.</p> :
        <ul className="collection-requests">{approved.map(request => <li key={request.user_id}>
          <strong>{request.user_email ?? 'Email недоступен'}</strong>
          <button type="button" className="pill delete-action" disabled={busy} aria-haspopup="dialog" onClick={() => {
            setActionError('')
            setRevoking(request)
            dialog.current?.showModal()
          }}>Отозвать доступ</button>
        </li>)}</ul>}
    </>}
    <dialog ref={dialog} className="comic-menu" aria-labelledby="collection-revoke-title" aria-describedby="collection-revoke-description"
      aria-busy={busy} onCancel={event => { if (busy) event.preventDefault() }} onClose={() => {
        setRevoking(undefined)
        setActionError('')
      }}>
      <h2 id="collection-revoke-title">Отозвать доступ?</h2>
      <p id="collection-revoke-description">{revoking?.user_email ? revoking.user_email + ' потеряет доступ к вашей коллекции.' :
        'Читатель потеряет доступ к вашей коллекции.'}</p>
      {actionError && revoking && <p role="alert">{actionError}</p>}
      <div className="menu-actions">
        <button type="button" className="pill" disabled={busy} onClick={() => dialog.current?.close()}>Отмена</button>
        <button type="button" className="pill delete-confirm" disabled={busy || !revoking}
          onClick={() => { if (revoking) decide(revoking, 'revoke') }}>Отозвать доступ</button>
      </div>
    </dialog>
  </section>
}
