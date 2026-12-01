import { unzipSync, zipSync, type Zippable } from 'fflate'
import { byPageName, imageExtension, imageType } from './images'

export type ArchiveResult = { pages: Blob[]; sha256?: string } | { packed: ArrayBuffer; sha256: string } | { error: string }

async function digest(bytes: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('')
}

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/tiff': 'tiff', 'image/x-icon': 'ico',
}

// shortcut: extraction holds the archive and its image bytes, stream to IndexedDB for larger volumes
const maxArchiveBytes = 256 * 1024 * 1024
const archiveLimit = new Error('Архив превышает лимит импорта в 256 МБ.')

self.onmessage = async ({ data }: MessageEvent<Blob | { pack: Blob[] }>) => {
  let result: ArchiveResult
  if ('pack' in data) {
    try {
      const entries: Zippable = {}
      for (const [index, page] of data.pack.entries()) {
        const bytes = new Uint8Array(await page.arrayBuffer())
        const extension = extensions[imageType(bytes.subarray(0, 4096)) ?? '']
        if (!extension) throw new Error('В CBZ нельзя упаковать страницу этого формата.')
        entries[`${String(index + 1).padStart(6, '0')}.${extension}`] = bytes
      }
      const zip = zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) })
      const packed = zip.slice().buffer as ArrayBuffer
      self.postMessage({ packed, sha256: await digest(packed) } satisfies ArchiveResult, { transfer: [packed] })
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : 'Не удалось создать CBZ.' } satisfies ArchiveResult)
    }
    return
  }
  const file = data
  try {
    if (file.size > maxArchiveBytes) throw archiveLimit

    let totalSize = 0
    const bytes = await file.arrayBuffer()
    const entries = unzipSync(new Uint8Array(bytes), {
      filter: ({ name, originalSize }) => {
        if (!imageExtension.test(name) || name.split(/[/\\]/).some(part => (
          part.startsWith('.') || part.toUpperCase() === '__MACOSX'
        ))) return false

        totalSize += originalSize
        if (totalSize > maxArchiveBytes) throw archiveLimit
        return true
      },
    })

    const pages: Blob[] = []
    for (const name of Object.keys(entries).sort(byPageName)) {
      const bytes = entries[name]
      delete entries[name]
      const type = imageType(bytes.subarray(0, 4096))
      if (type) pages.push(new Blob([bytes], { type }))
    }

    result = pages.length ? { pages, sha256: await digest(bytes) } : { error: 'В архиве нет поддерживаемых изображений.' }
  } catch (error) {
    result = { error: error === archiveLimit ? archiveLimit.message : 'Не удалось распаковать архив.' }
  }
  self.postMessage(result)
}
