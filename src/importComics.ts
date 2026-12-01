import type { ArchiveResult } from './archive.worker'
import { cloudFileLimit, saveComic, type ComicFormat } from './db'
import { byPageName, imageType } from './images'

async function detectFileType(file: File) {
  const header = await file.slice(0, 4096).arrayBuffer().catch(() => {
    throw new Error('Не удалось прочитать файл.')
  })
  const signature = header.byteLength >= 4 ? new DataView(header).getUint32(0) : 0
  if (signature === 0x504b0304) return 'zip'
  if (signature === 0x52617221) return 'rar'
  return imageType(new Uint8Array(header)) ?? (header.byteLength && file.type.startsWith('image/') ? file.type : undefined)
}

function archiveJob(input: Blob | { pack: Blob[] }) {
  return new Promise<Exclude<ArchiveResult, { error: string }>>((resolve, reject) => {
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
      else resolve(data)
    }
    try {
      worker.postMessage(input)
    } catch {
      handleError()
    }
  })
}

export async function extractArchive(file: Blob) {
  const result = await archiveJob(file)
  if (!('pages' in result)) throw new Error('Не удалось распаковать архив.')
  return result
}

export async function packArchive(pages: Blob[]) {
  const result = await archiveJob({ pack: pages })
  if (!('packed' in result)) throw new Error('Не удалось создать CBZ.')
  return { buffer: result.packed, sha256: result.sha256 }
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

async function save(title: string, format: ComicFormat, pages: Blob[], ownerId?: string,
  source?: { buffer?: ArrayBuffer; sha256?: string; size: number }) {
  const cover = await createCover(pages[0])
  try {
    await saveComic(title, format, pages, cover, source, ownerId)
  } catch (error) {
    throw new Error(error instanceof Error && error.name === 'QuotaExceededError'
      ? 'На устройстве не хватает места.'
      : 'Не удалось сохранить комикс в библиотеке.')
  }
}

export async function importComics(files: File[], onProgress: (done: number, total: number) => void, ownerId?: string) {
  const images: { name: string; blob: Blob }[] = []
  const errors: string[] = []
  let imported = 0
  let done = 0
  const total = files.length
  onProgress(done, total)

  for (const file of files) {
    try {
      const type = await detectFileType(file)
      if (!type) throw new Error('Формат не поддерживается')
      if (type === 'rar') throw new Error('CBR (RAR) пока не поддерживается — сконвертируйте в CBZ')
      if (type !== 'zip') {
        images.push({ name: file.name, blob: file.type === type ? file : file.slice(0, file.size, type) })
        continue
      }

      const { pages, sha256 } = await extractArchive(file)
      // CBZ and ZIP share a signature. The suffix only sets the library badge.
      await save(titleFrom(file.name), /\.cbz$/i.test(file.name) ? 'CBZ' : 'ZIP', pages, ownerId, {
        sha256, size: file.size, buffer: file.size <= cloudFileLimit ? await file.arrayBuffer() : undefined,
      })
      imported++
    } catch (error) {
      errors.push(`${file.name} — ${error instanceof Error ? error.message : 'Не удалось импортировать файл.'}`)
    }
    onProgress(++done, total)
  }

  if (images.length) {
    images.sort((a, b) => byPageName(a.name, b.name))
    const title = titleFrom(images[0].name)
    try {
      await save(title, 'IMG', images.map(image => image.blob), ownerId)
      imported++
    } catch (error) {
      errors.push(`${title} — ${error instanceof Error ? error.message : 'Не удалось импортировать изображения.'}`)
    }
    onProgress(total, total)
  }

  return { imported, errors }
}
