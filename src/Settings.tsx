import { useEffect, useRef, useState, type ReactNode } from 'react'
import { version } from '../package.json'
import { AccountSettings } from './AccountSettings'
import { supabase } from './lib/supabase'

const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ']
const formatSize = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 })

function formatBytes(bytes: number) {
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024
    unit++
  }
  return `${formatSize.format(bytes)} ${units[unit]}`
}

export function Settings({ notices, cloudPanel, comicCount, importing, clearing, restarting, onClear }: {
  notices: ReactNode
  cloudPanel?: ReactNode
  comicCount: number | undefined
  importing: boolean
  clearing: boolean
  restarting: boolean
  onClear: () => Promise<void>
}) {
  const [usage, setUsage] = useState<number | 'loading' | 'unknown'>('loading')
  const [confirming, setConfirming] = useState(false)
  const [cleared, setCleared] = useState(false)
  const [error, setError] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const storageHeading = useRef<HTMLHeadingElement>(null)
  const deleted = useRef(false)

  useEffect(() => {
    let active = true
    const storage = navigator.storage
    if (!storage?.estimate) setUsage('unknown')
    else {
      setUsage('loading')
      storage.estimate().then(({ usage }) => {
        if (active) setUsage(typeof usage === 'number' && Number.isFinite(usage) && usage >= 0 ? usage : 'unknown')
      }).catch(() => { if (active) setUsage('unknown') })
    }
    return () => { active = false }
  }, [comicCount])

  useEffect(() => {
    if (!confirming) return
    dialog.current?.showModal()
    cancel.current?.focus()
  }, [confirming])

  async function erase() {
    if (clearing || importing || restarting) return
    setError(false)
    try {
      await onClear()
      deleted.current = true
      setCleared(true)
      dialog.current?.close()
    } catch {
      setError(true)
    }
  }

  return <main className="library settings-view" aria-labelledby="settings-title">
    {notices}
    {supabase && <AccountSettings auth={supabase.auth} />}
    <section className="settings-card" aria-labelledby="storage-heading">
      <h2 id="storage-heading" ref={storageHeading} tabIndex={-1}>Хранилище</h2>
      <dl className="settings-metrics">
        <div><dt>Занято сайтом</dt>
          <dd aria-live="polite">{typeof usage === 'number' ? formatBytes(usage) : usage === 'loading' ? 'Считаем…' : 'Нет оценки'}</dd>
        </div>
      </dl>
      <p className="settings-detail">Оценка браузера включает данные и кеш сайта.</p>
      <button ref={clearButton} className="pill delete-action" type="button" aria-haspopup="dialog"
        disabled={!comicCount || importing || clearing || restarting} onClick={() => {
          deleted.current = false
          setError(false)
          setConfirming(true)
        }}>Очистить библиотеку</button>
      {importing && <p className="settings-detail">Загрузка ещё идёт.</p>}
      {cleared && !comicCount && <p role="status">Библиотека очищена.</p>}
    </section>
    {cloudPanel}
    <section className="settings-card" aria-labelledby="about-heading">
      <h2 id="about-heading">О приложении</h2>
      <dl className="settings-metrics"><div><dt>Версия</dt><dd>{version}</dd></div></dl>
      <a className="settings-link" href="https://obelisk-labs.github.io/" target="_blank" rel="noopener noreferrer">Obelisk Labs</a>
    </section>

    {confirming && <dialog ref={dialog} className="comic-menu" aria-labelledby="clear-title" aria-describedby="clear-description"
      aria-busy={clearing} onCancel={event => { if (clearing) event.preventDefault() }} onClose={() => {
        setConfirming(false)
        if (deleted.current) storageHeading.current?.focus()
        else clearButton.current?.focus()
      }}>
      <h2 id="clear-title">Очистить библиотеку?</h2>
      <p id="clear-description">Все комиксы, страницы и прогресс чтения будут удалены с этого устройства.</p>
      {error && <p role="alert">Не удалось очистить библиотеку. Попробуйте ещё раз.</p>}
      <div className="menu-actions">
        <button ref={cancel} className="pill" type="button" disabled={clearing} onClick={() => dialog.current?.close()}>Отмена</button>
        <button className="pill delete-confirm" type="button" disabled={clearing || importing || restarting} onClick={() => void erase()}>
          {clearing ? 'Удаляем…' : 'Удалить всё'}
        </button>
      </div>
    </dialog>}
  </main>
}
