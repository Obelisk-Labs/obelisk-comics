import { useState } from 'react'
import type { Comic } from '../db'
import { downloadLibrary, retryCloud, uploadLocalLibrary } from './library'
import { cloudCapacity, cloudError } from './storage'

export function CloudSettings({ comics, ownerId, usedBytes, error }: {
  comics: Comic[]
  ownerId: string
  usedBytes?: number
  error?: string
}) {
  const [downloading, setDownloading] = useState<number>()
  const [processing, setProcessing] = useState(false)
  const [actionError, setActionError] = useState('')
  const owned = comics.filter(comic => !comic.sharedFor && comic.ownerId === ownerId)
  const queued = owned.filter(comic => comic.syncStatus === 'queued' || comic.syncStatus === 'uploading').length
  const failures = owned.filter(comic => !!comic.syncError).length
  const canUpload = comics.some(comic => !comic.sharedFor && (!comic.ownerId || comic.ownerId === ownerId) &&
    comic.syncStatus === 'local' && comic.fileDownloaded)
  const canDownload = owned.some(comic => comic.cloudId && !comic.fileDownloaded && !comic.deletePending)

  async function upload() {
    setProcessing(true)
    setActionError('')
    try {
      await uploadLocalLibrary()
    } catch (error) {
      setActionError(cloudError(error))
    } finally {
      setProcessing(false)
    }
  }

  async function download() {
    setDownloading(0)
    setActionError('')
    try {
      await downloadLibrary(comics, setDownloading)
    } catch (error) {
      setActionError(cloudError(error))
    } finally {
      setDownloading(undefined)
    }
  }

  return <section className="settings-card cloud-settings" aria-labelledby="cloud-heading">
    <h2 id="cloud-heading">Облачная библиотека</h2>
    <p className="settings-detail">{usedBytes === undefined ? 'Ожидаем данные хранилища.' :
      `${new Intl.NumberFormat('ru', { maximumFractionDigits: 1 }).format(usedBytes / 1024 ** 2)} МБ из 1 ГБ`}</p>
    <progress aria-label="Занято в облаке" value={usedBytes === undefined ? undefined : Math.min(usedBytes, cloudCapacity)} max={cloudCapacity} />
    <p className="settings-detail" role="status">{queued ? `В очереди загрузки: ${queued}` : 'Очередь загрузки пуста.'}</p>
    {!!failures && <p className="settings-detail">Операций с ошибками: {failures}</p>}
    {canUpload && <button className="pill" type="button" disabled={processing} onClick={() => void upload()}>
      Загрузить локальные комиксы в облако
    </button>}
    <button className="pill" type="button" disabled={!canDownload || downloading !== undefined} onClick={() => void download()}>
      Скачать всю библиотеку
    </button>
    {downloading !== undefined && <progress aria-label="Загрузка библиотеки" value={downloading} max={1} />}
    {(error || actionError) && <p role="alert">{actionError || error}</p>}
    {(failures > 0 || error) && <button className="pill" type="button" onClick={() => { setActionError(''); retryCloud() }}>
      Повторить синхронизацию
    </button>}
  </section>
}
