import { useState } from 'react'
import { Icon } from '../Icon'
import type { CollectionCatalog } from './db'
import { cancelCollectionRequest, requestCollection } from './library'
import { cloudError } from './storage'

export function CollectionInvite({ ownerId, catalog, onDismiss }: {
  ownerId: string
  catalog: CollectionCatalog
  onDismiss: () => void
}) {
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = (id: string) => 'obelisk-comics:collection-invite:' + ownerId + ':' + id
  const invite = catalog.foreign.find(item => item.access?.status === 'pending') ??
    catalog.foreign.find(({ collection, access }) => {
      if (access || dismissed.includes(collection.id)) return false
      try { return localStorage.getItem(key(collection.id)) !== '1' } catch { return true }
    })
  if (!invite) return null
  const { collection, access } = invite

  async function sendOrCancel() {
    setBusy(true)
    setError('')
    try {
      if (access) await cancelCollectionRequest(collection.id)
      else await requestCollection(collection.id)
    } catch (error) {
      setError(cloudError(error, 'коллекции'))
    } finally {
      setBusy(false)
    }
  }

  return <aside className="app-notice collection-invite" aria-label="Доступ к коллекции">
    <p className="notice-title" aria-live="polite">{access ? 'Запрос отправлен, ждём одобрения' :
      'Хотите получить коллекцию комиксов «' + collection.title + '»?'}</p>
    {!access && <button className="icon-button" type="button" aria-label="Скрыть предложение" disabled={busy} onClick={() => {
      try { localStorage.setItem(key(collection.id), '1') } catch { /* Хранилище недоступно. */ }
      setDismissed(ids => [...ids, collection.id])
      setError('')
      onDismiss()
    }}><Icon name="close" /></button>}
    <button className="pill collection-invite-action" type="button" disabled={busy} onClick={() => void sendOrCancel()}>
      {access ? 'Отменить запрос' : 'Отправить запрос'}
    </button>
    {error && <p className="notice-detail" role="alert">{error}</p>}
  </aside>
}
