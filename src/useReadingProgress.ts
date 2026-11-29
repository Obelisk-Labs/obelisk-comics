import { useCallback, useEffect, useRef, useState } from 'react'
import { saveReadingProgress } from './db'

export function useReadingProgress(comicId: string, initialPage: number) {
  const pending = useRef<{ page: number; time: number } | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)
  const writing = useRef(Promise.resolve())
  const [failed, setFailed] = useState(false)

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const next = pending.current
    if (next) {
      pending.current = undefined
      writing.current = saveReadingProgress(comicId, next.page, next.time)
        .then(() => setFailed(false))
        .catch(() => {
          pending.current ??= next
          setFailed(true)
        })
    }
    return writing.current
  }, [comicId])

  const schedule = useCallback((page: number) => {
    pending.current = { page, time: Date.now() }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 300)
  }, [flush])

  useEffect(() => {
    schedule(initialPage)
    const saveWhenHidden = () => { if (document.hidden) void flush() }
    document.addEventListener('visibilitychange', saveWhenHidden)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden)
      window.removeEventListener('pagehide', flush)
      void flush()
    }
  }, [initialPage, schedule, flush])

  return { schedule, flush, failed }
}
