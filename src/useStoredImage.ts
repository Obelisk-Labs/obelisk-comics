import { useEffect, useState } from 'react'
import { useObjectUrl } from './useObjectUrl'

type ImageLoader = () => Promise<Blob>

interface ImageLoad {
  load: ImageLoader
  retried: boolean
  blob?: Blob
  failed?: boolean
}

export function useStoredImage(load: ImageLoader, reload: ImageLoader = load) {
  const [entry, setEntry] = useState<ImageLoad>()
  const current = entry?.load === load ? entry : undefined
  const retried = current?.retried ?? false
  const blob = current?.blob
  const url = useObjectUrl(blob)

  useEffect(() => {
    let active = true
    const source = retried ? reload : load
    source().then(blob => {
      if (active) setEntry({ load, retried, blob })
    }).catch(() => {
      if (active) setEntry({ load, retried: true, failed: retried })
    })
    return () => { active = false }
  }, [load, reload, retried])

  function onError() {
    setEntry(previous => previous?.load === load && blob && previous.blob === blob
      ? { load, retried: true, failed: previous.retried }
      : previous)
  }

  return { url, failed: current?.failed ?? false, onError }
}
