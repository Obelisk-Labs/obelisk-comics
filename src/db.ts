import Dexie, { type EntityTable, type Table } from 'dexie'
import type { ComicReadingSettings } from './readingSettings'

export type ComicFormat = 'CBZ' | 'ZIP' | 'IMG'

export interface Comic {
  id: string
  title: string
  format: ComicFormat
  pageCount: number
  addedAt: number
  lastReadAt: number | null
  currentPage: number
  readingSettings?: ComicReadingSettings
}

interface ImageBytes {
  buffer: ArrayBuffer
  mimeType: string
}

// Keep unreadable legacy values so an unsuccessful conversion does not destroy them.
type StoredImage = ImageBytes | Blob

interface StoredComic extends Comic {
  coverBlob: StoredImage
}

interface Page {
  comicId: string
  index: number
  blob: StoredImage
}

export const db = new Dexie('obelisk-comics') as Dexie & {
  comics: EntityTable<StoredComic, 'id'>
  pages: Table<Page, [string, number]>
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
  if (!comic) throw new Error('Обложка не найдена.')
  return decodeImage(comic.coverBlob)
}

export async function saveComic(title: string, format: ComicFormat, pages: Blob[], coverBlob: Blob) {
  const id = crypto.randomUUID()
  const cover = await encodeImage(coverBlob)

  await db.transaction('rw', db.comics, db.pages, async () => {
    await db.comics.add({
      id, title, format, pageCount: pages.length, coverBlob: cover,
      addedAt: Date.now(), lastReadAt: null, currentPage: 0,
    })
    for (const [index, page] of pages.entries()) {
      const blob = await Dexie.waitFor(encodeImage(page))
      await db.pages.add({ comicId: id, index, blob })
    }
  })
}

export async function deleteComic(id: string) {
  await db.transaction('rw', db.comics, db.pages, async () => {
    await db.pages.where('comicId').equals(id).delete()
    await db.comics.delete(id)
  })
}

export async function clearLibrary() {
  await db.transaction('rw', db.comics, db.pages, async () => {
    await db.pages.clear()
    await db.comics.clear()
  })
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
      await db.comics.update(comicId, { currentPage, lastReadAt })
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
