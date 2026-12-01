import Dexie, { type EntityTable, type Table } from 'dexie'
import type { ComicReadingSettings } from './readingSettings'

export type ComicFormat = 'CBZ' | 'ZIP' | 'IMG'
export type SyncStatus = 'local' | 'queued' | 'uploading' | 'synced' | 'too_large' | 'error'
export const cloudFileLimit = 50 * 1024 * 1024

export interface Comic {
  id: string
  title: string
  format: ComicFormat
  pageCount: number
  addedAt: number
  lastReadAt: number | null
  currentPage: number
  readingSettings?: ComicReadingSettings
  cloudId?: string
  cloudTitle?: string
  titleDirty?: boolean
  ownerId?: string
  sharedFor?: string
  collectionId?: string
  collectionTitle?: string
  inCollection?: boolean
  syncStatus: SyncStatus
  fileDownloaded: boolean
  sha256?: string
  sizeBytes?: number
  filePath?: string
  coverPath?: string | null
  coverReady?: boolean
  syncError?: string
  uploadUrl?: string
  deletePending?: boolean
  progressDirty?: boolean
  finished?: boolean
}

interface ImageBytes {
  buffer: ArrayBuffer
  mimeType: string
}

// Keep unreadable legacy values so an unsuccessful conversion does not destroy them.
type StoredImage = ImageBytes | Blob

interface StoredComic extends Comic {
  coverBlob?: StoredImage
}

interface Page {
  comicId: string
  index: number
  blob: StoredImage
}

export const db = new Dexie('obelisk-comics') as Dexie & {
  comics: EntityTable<StoredComic, 'id'>
  pages: Table<Page, [string, number]>
  sources: Table<{ comicId: string; buffer: ArrayBuffer }, string>
}

db.version(1).stores({
  comics: 'id, addedAt',
  pages: '[comicId+index], comicId',
})

db.version(2).upgrade(async tx => {
  const comics = tx.table<StoredComic, string>('comics')
  const pages = tx.table<Page, [string, number]>('pages')

  for (const id of await comics.toCollection().primaryKeys()) {
    const cover = (await comics.get(id))?.coverBlob
    if (!(cover instanceof Blob)) continue
    const bytes = await Dexie.waitFor(encodeImage(cover)).catch(() => undefined)
    if (bytes) await comics.update(id, { coverBlob: bytes })
  }

  for (const key of await pages.toCollection().primaryKeys()) {
    const page = (await pages.get(key))?.blob
    if (!(page instanceof Blob)) continue
    const bytes = await Dexie.waitFor(encodeImage(page)).catch(() => undefined)
    if (bytes) await pages.update(key, { blob: bytes })
  }
})

db.version(3).stores({ comics: 'id, addedAt, ownerId', sources: 'comicId' }).upgrade(tx =>
  tx.table<StoredComic>('comics').toCollection().modify(comic => {
    comic.fileDownloaded = true
    comic.syncStatus = 'local'
  }),
)
db.version(4).stores({ comics: 'id, addedAt, ownerId, sharedFor' })

async function encodeImage(blob: Blob): Promise<ImageBytes> {
  return { buffer: await blob.arrayBuffer(), mimeType: blob.type }
}

async function decodeImage(image: StoredImage) {
  const { buffer, mimeType } = image instanceof Blob ? await encodeImage(image) : image
  return new Blob([buffer], { type: mimeType })
}

export async function listComics(): Promise<Comic[]> {
  const comics = await db.comics.toArray()
  return comics.sort((a, b) => b.addedAt - a.addedAt).map(({ coverBlob, ...comic }) => comic)
}

export async function loadCover(comicId: string) {
  const comic = await db.comics.get(comicId)
  if (!comic?.coverBlob) throw new Error('Обложка не найдена.')
  return decodeImage(comic.coverBlob)
}

export async function saveComic(title: string, format: ComicFormat, pages: Blob[], coverBlob: Blob,
  source?: { buffer?: ArrayBuffer; sha256?: string; size: number }, ownerId?: string) {
  const id = crypto.randomUUID()
  const cover = await encodeImage(coverBlob)

  const sizeBytes = source?.size ?? pages.reduce((total, page) => total + page.size, 0)
  await db.transaction('rw', db.comics, db.pages, db.sources, async () => {
    await db.comics.add({
      id, title, format, pageCount: pages.length, coverBlob: cover,
      addedAt: Date.now(), lastReadAt: null, currentPage: 0,
      sizeBytes, sha256: source?.sha256, ownerId, fileDownloaded: true, coverReady: true,
      syncStatus: sizeBytes > cloudFileLimit ? 'too_large' : ownerId ? 'queued' : 'local',
    })
    for (const [index, page] of pages.entries()) {
      const blob = await Dexie.waitFor(encodeImage(page))
      await db.pages.add({ comicId: id, index, blob })
    }
    if (source?.buffer) await db.sources.add({ comicId: id, buffer: source.buffer })
  })
}

export async function deleteComic(id: string) {
  await db.transaction('rw', db.comics, db.pages, db.sources, async () => {
    await db.pages.where('comicId').equals(id).delete()
    await db.sources.delete(id)
    await db.comics.delete(id)
  })
}

export async function clearLibrary() {
  await db.transaction('rw', db.comics, db.pages, db.sources, async () => {
    await db.pages.clear()
    await db.sources.clear()
    await db.comics.clear()
  })
}

export async function evictComic(id: string) {
  await db.transaction('rw', db.comics, db.pages, db.sources, async () => {
    const comic = await db.comics.get(id)
    if (!comic?.cloudId) throw new Error('Сначала загрузите комикс в облако.')
    await db.pages.where('comicId').equals(id).delete()
    await db.sources.delete(id)
    await db.comics.update(id, { fileDownloaded: false })
  })
}

export async function cacheCover(id: string, image: Blob) {
  await db.comics.update(id, { coverBlob: await encodeImage(image), coverReady: true })
}

export async function cachePages(id: string, pages: Blob[]) {
  await db.transaction('rw', db.comics, db.pages, async () => {
    const comic = await db.comics.get(id)
    if (!comic || comic.deletePending) throw new Error('Комикс был удалён.')
    if (pages.length !== comic.pageCount) throw new Error('Число страниц в облачном файле не совпадает.')
    await db.pages.where('comicId').equals(id).delete()
    for (const [index, page] of pages.entries()) {
      await db.pages.add({ comicId: id, index, blob: await Dexie.waitFor(encodeImage(page)) })
    }
    await db.comics.update(id, { fileDownloaded: true })
  })
}

export async function allPages(id: string) {
  const pages = await db.pages.where('comicId').equals(id).sortBy('index')
  return Promise.all(pages.map(page => decodeImage(page.blob)))
}

async function getPageImage(comicId: string, index: number) {
  const page = await db.pages.get([comicId, index])
  if (!page) throw new Error('Страница не найдена.')
  return page.blob
}

export async function loadPageImage(comicId: string, index: number) {
  return decodeImage(await getPageImage(comicId, index))
}

export async function saveReadingProgress(comicId: string, currentPage: number, lastReadAt: number) {
  await db.transaction('rw', db.comics, async () => {
    const comic = await db.comics.get(comicId)
    if (comic && lastReadAt >= (comic.lastReadAt ?? 0)) {
      await db.comics.update(comicId, {
        currentPage, lastReadAt, finished: currentPage + 1 >= comic.pageCount, progressDirty: true,
      })
    }
  })
}

export async function saveComicReadingSettings<K extends keyof ComicReadingSettings>(
  comicId: string, key: K, value: ComicReadingSettings[K],
) {
  await db.transaction('rw', db.comics, async () => {
    const comic = await db.comics.get(comicId)
    if (!comic) throw new Error('Комикс не найден.')
    const readingSettings = { ...comic.readingSettings }
    if (value === undefined) delete readingSettings[key]
    else readingSettings[key] = value
    await db.comics.update(comicId, { readingSettings })
  })
}
