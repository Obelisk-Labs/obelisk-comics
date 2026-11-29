import type { ArchiveResult } from './archive.worker'
import { saveComic, type ComicFormat } from './db'
import { byPageName, imageType } from './images'

const archiveExtension = /\.(cbz|zip)$/i

function extractArchive(file: File) {
  return new Promise<Blob[]>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      reject(new Error('Не удалось запустить распаковку.'))
      return
    }
    const handleError = () => {
      worker.terminate()
      reject(new Error('Не удалось распаковать архив.'))
    }
    worker.onerror = handleError
    worker.onmessageerror = handleError
    worker.onmessage = ({ data }: MessageEvent<ArchiveResult>) => {
      worker.terminate()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.pages)
    }
    try {
      worker.postMessage(file)
    } catch {
      handleError()
    }
  })
}

function drawCover(image: ImageBitmap | HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(300, width)
  canvas.height = Math.max(1, Math.round(height * canvas.width / width))
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Не удалось подготовить обложку.')

  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('Не удалось сохранить обложку.'))
    }, 'image/jpeg', 0.85)
  })
}

async function createCover(page: Blob) {
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(page).catch(() => null) : null
  if (bitmap) {
    try {
      return await drawCover(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close()
    }
  }

  const image = new Image()
  const url = URL.createObjectURL(page)
  try {
    image.src = url
    await image.decode().catch(() => { throw new Error('Не удалось открыть первую страницу.') })
    return await drawCover(image, image.naturalWidth, image.naturalHeight)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function titleFrom(name: string) {
  return name.replace(/\.[^.]+$/, '').trim() || 'Без названия'
}

async function save(title: string, format: ComicFormat, pages: Blob[]) {
  const cover = await createCover(pages[0])
  try {
    await saveComic(title, format, pages, cover)
  } catch (error) {
    throw new Error(error instanceof Error && error.name === 'QuotaExceededError'
      ? 'На устройстве не хватает места.'
      : 'Не удалось сохранить комикс в библиотеке.')
  }
}

export async function importComics(files: File[], onProgress: (done: number, total: number) => void) {
  const archives = files.filter(file => archiveExtension.test(file.name))
  const images = files.filter(file => !archiveExtension.test(file.name)).sort((a, b) => byPageName(a.name, b.name))
  const errors: string[] = []
  let imported = 0
  let done = 0
  const total = archives.length + Number(images.length > 0)
  onProgress(done, total)

  for (const file of archives) {
    try {
      const pages = await extractArchive(file)
      await save(titleFrom(file.name), /\.cbz$/i.test(file.name) ? 'CBZ' : 'ZIP', pages)
      imported++
    } catch (error) {
      errors.push(`${file.name} — ${error instanceof Error ? error.message : 'Не удалось импортировать архив.'}`)
    }
    onProgress(++done, total)
  }

  if (images.length) {
    const pages: Blob[] = []
    let title = ''
    for (const file of images) {
      const type = await file.slice(0, 4096).arrayBuffer().then(bytes => imageType(new Uint8Array(bytes))).catch(() => undefined)
      if (type) {
        if (!pages.length) title = titleFrom(file.name)
        pages.push(file.slice(0, file.size, type))
      } else {
        errors.push(`${file.name} — изображение не распознано.`)
      }
    }

    if (pages.length) {
      try {
        await save(title, 'IMG', pages)
        imported++
      } catch (error) {
        errors.push(`${title} — ${error instanceof Error ? error.message : 'Не удалось импортировать изображения.'}`)
      }
    }
    onProgress(++done, total)
  }

  return { imported, errors }
}
