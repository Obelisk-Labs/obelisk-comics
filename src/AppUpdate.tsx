import { useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

export function useAppUpdate() {
  const [available, setAvailable] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [failed, setFailed] = useState(false)
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const requestUpdate = useRef<ReturnType<typeof registerSW> | undefined>(undefined)
  const preparing = useRef(false)
  const shouldReload = useRef(false)
  const activated = useRef(false)
  const timeout = useRef<number | undefined>(undefined)

  useEffect(() => {
    let active = true
    requestUpdate.current = registerSW({
      onNeedRefresh() { if (active) setAvailable(true) },
      onNeedReload() {
        if (!active) return
        activated.current = true
        if (shouldReload.current) window.location.reload()
        else setAvailable(true)
      },
      onRegisteredSW(_url, worker) { if (active) registration.current = worker },
    })

    function checkForUpdate() {
      if (!document.hidden && navigator.onLine) void registration.current?.update().catch(() => {})
    }

    document.addEventListener('visibilitychange', checkForUpdate)
    window.addEventListener('online', checkForUpdate)
    return () => {
      active = false
      window.clearTimeout(timeout.current)
      document.removeEventListener('visibilitychange', checkForUpdate)
      window.removeEventListener('online', checkForUpdate)
    }
  }, [])

  function retry() {
    preparing.current = false
    shouldReload.current = false
    setRestarting(false)
    setFailed(true)
  }

  async function restart(beforeRestart?: () => Promise<void>) {
    if (preparing.current) return
    preparing.current = true
    setRestarting(true)
    setFailed(false)
    try {
      await beforeRestart?.()
      const worker = registration.current
      if (activated.current || (!worker?.waiting && worker?.active?.state === 'activated' &&
        navigator.serviceWorker.controller === worker.active)) {
        window.location.reload()
        return
      }
      shouldReload.current = true
      timeout.current = window.setTimeout(retry, 8000)
      await requestUpdate.current?.()
    } catch {
      window.clearTimeout(timeout.current)
      retry()
    }
  }

  return { available, restarting, failed, restart }
}

export type AppUpdate = ReturnType<typeof useAppUpdate>

export function UpdateNotice({ update, blocked = false, beforeRestart }: {
  update: AppUpdate
  blocked?: boolean
  beforeRestart?: () => Promise<void>
}) {
  const message = update.failed ? 'Не удалось перезапустить приложение.' : 'Доступно обновление'
  return <>
    <p className="visually-hidden" role="status">{update.available ? message : ''}</p>
    {update.available && <div className="app-notice update-notice">
      <p>{message}</p>
      <button className="pill add-button" type="button" aria-label="Перезапустить приложение"
        disabled={blocked || update.restarting} onClick={() => void update.restart(beforeRestart)}>
        {update.restarting ? 'Перезапускаем…' : 'Перезапустить'}
      </button>
      {blocked && <p className="notice-detail">Перезапуск доступен после завершения операции.</p>}
    </div>}
  </>
}
