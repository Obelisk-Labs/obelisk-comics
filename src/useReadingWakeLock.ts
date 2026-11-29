import { useEffect, useState } from 'react'

export function useReadingWakeLock(enabled: boolean) {
  const [failed, setFailed] = useState(false)
  const supported = 'wakeLock' in navigator

  useEffect(() => {
    setFailed(false)
    if (!enabled || !supported) return
    let active = true
    let pending = false
    let lock: WakeLockSentinel | undefined

    async function request() {
      if (!active || pending || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      pending = true
      try {
        const next = await navigator.wakeLock.request('screen')
        if (!active || document.visibilityState !== 'visible') await next.release()
        else {
          lock = next
          setFailed(false)
        }
      } catch {
        if (active && document.visibilityState === 'visible') setFailed(true)
      } finally {
        pending = false
      }
    }

    function onVisibility() {
      if (document.visibilityState === 'visible') void request()
      else if (lock && !lock.released) void lock.release().then(request).catch(() => {})
    }

    document.addEventListener('visibilitychange', onVisibility)
    void request()
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisibility)
      if (lock && !lock.released) void lock.release().catch(() => {})
    }
  }, [enabled, supported])

  return !supported ? 'unavailable' : enabled && failed ? 'failed' : 'ready'
}
