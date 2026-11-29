import { unzipSync } from 'fflate'
import { byPageName, imageExtension, imageType } from './images'

export type ArchiveResult = { pages: Blob[] } | { error: string }

// shortcut: extraction holds the archive and its image bytes, stream to IndexedDB for larger volumes
const maxArchiveBytes = 256 * 1024 * 1024
const archiveLimit = new Error('Архив превышает лимит импорта в 256 МБ.')

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  let result: ArchiveResult
  try {
    if (file.size > maxArchiveBytes) throw archiveLimit

    let totalSize = 0
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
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

    result = pages.length ? { pages } : { error: 'В архиве нет поддерживаемых изображений.' }
  } catch (error) {
    result = { error: error === archiveLimit ? archiveLimit.message : 'Не удалось распаковать архив.' }
  }
  self.postMessage(result)
}
