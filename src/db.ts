import Dexie, { type EntityTable, type Table } from 'dexie'

export type ComicFormat = 'CBZ' | 'ZIP' | 'IMG'

export interface Comic {
  id: string
  title: string
  format: ComicFormat
  pageCount: number
  addedAt: number
  lastReadAt: number | null
  currentPage: number
  coverBlob: Blob
}

interface Page {
  comicId: string
  index: number
  blob: Blob
}

export const db = new Dexie('obelisk-comics') as Dexie & {
  comics: EntityTable<Comic, 'id'>
  pages: Table<Page, [string, number]>
}

db.version(1).stores({
  comics: 'id, addedAt',
  pages: '[comicId+index], comicId',
})

export async function saveComic(title: string, format: ComicFormat, pages: Blob[], coverBlob: Blob) {
  const id = crypto.randomUUID()

  await db.transaction('rw', db.comics, db.pages, async () => {
    await db.comics.add({
      id, title, format, pageCount: pages.length, coverBlob,
      addedAt: Date.now(), lastReadAt: null, currentPage: 0,
    })
    await db.pages.bulkAdd(pages.map((blob, index) => ({ comicId: id, index, blob })))
  })
}

export async function deleteComic(id: string) {
  await db.transaction('rw', db.comics, db.pages, async () => {
    await db.pages.where('comicId').equals(id).delete()
    await db.comics.delete(id)
  })
}

export async function readPage(comicId: string, index: number) {
  return db.transaction('rw', db.comics, db.pages, async () => {
    const page = await db.pages.get([comicId, index])
    if (!page) throw new Error('Страница не найдена.')
    const updated = await db.comics.update(comicId, { currentPage: index, lastReadAt: Date.now() })
    if (!updated) throw new Error('Комикс не найден.')
    return page.blob
  })
}
