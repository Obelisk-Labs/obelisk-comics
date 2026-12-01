import { useEffect, useSyncExternalStore } from 'react'
import type { Session } from '@supabase/supabase-js'
import { allPages, cacheCover, cachePages, cloudFileLimit, db, deleteComic, loadCover, type Comic } from '../db'
import { extractArchive, packArchive } from '../importComics'
import { createCloudClient, supabase } from '../lib/supabase'
import { cloudDatabase, type CloudComic, type CloudProgress } from './db'
import { cloudCapacity, cloudError, supabaseStorage } from './storage'

interface CloudState {
  ownerId?: string
  ready: boolean
  usedBytes?: number
  uploadId?: string
  uploadProgress?: number
  error?: string
}

interface DownloadTask {
  progress: number
  listeners: Set<(value: number) => void>
  done: Promise<void>
}

let state: CloudState = { ready: !supabase }
const listeners = new Set<() => void>()

function setState(patch: Partial<CloudState>) {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function createContext(session: Session) {
  const ownerId = session.user.id
  const controller = new AbortController()
  const credentials = { session }
  const token = () => {
    controller.signal.throwIfAborted()
    return credentials.session.access_token
  }
  const { url, client } = createCloudClient(token, controller.signal)
  return {
    credentials, ownerId, controller,
    remote: cloudDatabase(client, ownerId),
    storage: supabaseStorage(client, url, token, controller.signal),
    running: false, pending: false, refresh: true, retry: true,
    progressRunning: false, progressPending: false,
    timer: 0, bytes: 0,
    failedProgress: new Map<string, number>(),
    flushIds: new Set<string>(),
    downloads: new Map<string, DownloadTask>(),
  }
}

type Context = ReturnType<typeof createContext>
let active: Context | undefined

function assertActive(context: Context) {
  context.controller.signal.throwIfAborted()
}

function account(comic: Comic) {
  if (!active || active.ownerId !== comic.ownerId || !comic.cloudId) throw new Error('Войдите в аккаунт, которому принадлежит комикс.')
  if (!navigator.onLine) throw new Error('Нет сети. Проверьте подключение.')
  return active
}

export function useCloudLibrary() {
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session?.user.id === active.ownerId) {
        active.credentials.session = session
        return
      }
      active?.controller.abort()
      window.clearTimeout(active?.timer)
      active = session ? createContext(session) : undefined
      setState({ ready: true, ownerId: active?.ownerId, usedBytes: undefined, uploadId: undefined, uploadProgress: undefined, error: undefined })
      if (active) queueMicrotask(wakeCloud)
    })
    window.addEventListener('online', retryCloud)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('online', retryCloud)
      active?.controller.abort()
      window.clearTimeout(active?.timer)
      active = undefined
    }
  }, [])

  return useSyncExternalStore(subscribe, () => state)
}

const invalidPaths = 'Пути файлов облачного комикса не совпадают с его владельцем и идентификатором.'

function objectPaths(ownerId: string, cloudId: string) {
  const directory = ownerId + '/' + cloudId
  return { file: directory + '/file.cbz', cover: directory + '/cover.jpg' }
}

function pathsMatch(ownerId: string, cloudId: string, file?: string, cover?: string | null) {
  const expected = objectPaths(ownerId, cloudId)
  return file === expected.file && (cover == null || cover === expected.cover)
}

function comicLink(row: CloudComic): Partial<Comic> {
  return {
    cloudId: row.id, ownerId: row.user_id, sha256: row.sha256, sizeBytes: Number(row.size_bytes),
    filePath: row.file_path, coverPath: row.cover_path, syncStatus: 'synced', uploadUrl: undefined, syncError: undefined,
  }
}

async function linkComic(context: Context, id: string, cloud: CloudComic) {
  if (cloud.user_id !== context.ownerId) throw new Error('Нет доступа к облачному комиксу.')
  if (!pathsMatch(cloud.user_id, cloud.id, cloud.file_path, cloud.cover_path)) throw new Error(invalidPaths)
  await db.transaction('rw', db.comics, db.sources, async () => {
    assertActive(context)
    const comic = await db.comics.get(id)
    if (!comic || comic.ownerId !== context.ownerId || comic.deletePending) return
    await db.comics.update(id, comicLink(cloud))
    await db.sources.delete(id)
  })
}

async function cacheRemoteCover(context: Context, id: string, path: string) {
  const url = await context.storage.getCoverUrl(path)
  const response = await fetch(url, { signal: context.controller.signal })
  if (!response.ok) throw Object.assign(new Error(), { status: response.status })
  const blob = await response.blob()
  assertActive(context)
  await cacheCover(id, blob)
}

async function refreshLibrary(context: Context) {
  const rows = await context.remote.list()
  assertActive(context)
  context.bytes = rows.reduce((total, row) => total + Number(row.size_bytes), 0)
  setState({ usedBytes: context.bytes })
  const covers: { id: string; path: string }[] = []
  const remoteIds = new Set(rows.map(row => row.id))
  let invalidRow = false
  await db.transaction('rw', db.comics, db.sources, async () => {
    assertActive(context)
    const local = await db.comics.toArray()
    for (const comic of local) {
      if (comic.ownerId !== context.ownerId || !comic.cloudId || comic.deletePending || remoteIds.has(comic.cloudId)) continue
      // An absent row must not erase a downloaded book, even if a policy temporarily hides it.
      if (comic.fileDownloaded) {
        await db.comics.update(comic.id, { cloudId: undefined, filePath: undefined, coverPath: undefined, syncStatus: 'local' })
      } else if (!comic.progressDirty) {
        await db.comics.delete(comic.id)
      }
    }
    for (const row of rows) {
      if (row.user_id !== context.ownerId || !pathsMatch(row.user_id, row.id, row.file_path, row.cover_path)) {
        invalidRow = true
        continue
      }
      const linked = local.filter(comic => comic.ownerId === context.ownerId && comic.cloudId === row.id)
      if (linked.length) {
        for (const comic of linked) {
          if (!comic.coverReady && !comic.coverBlob && !comic.deletePending && row.cover_path) covers.push({ id: comic.id, path: row.cover_path })
        }
        continue
      }
      // A completed upload may have reached Supabase before the previous app session recorded its result.
      const uploading = local.find(comic => comic.id === row.id && comic.ownerId === context.ownerId)
      if (uploading?.deletePending) continue
      if (uploading) {
        await db.comics.update(uploading.id, comicLink(row))
        await db.sources.delete(uploading.id)
        continue
      }
      const id = local.some(comic => comic.id === row.id) ? crypto.randomUUID() : row.id
      const format = row.format?.toUpperCase()
      await db.comics.add({
        ...comicLink(row),
        id, title: row.title, format: format === 'IMG' || format === 'ZIP' ? format : 'CBZ',
        pageCount: row.page_count, addedAt: Date.parse(row.created_at), lastReadAt: null, currentPage: 0,
        fileDownloaded: false, coverReady: false, syncStatus: 'synced',
      })
      if (row.cover_path) covers.push({ id, path: row.cover_path })
    }
  })
  assertActive(context)
  if (invalidRow) setState({ error: invalidPaths })
  for (const { id, path } of covers) {
    try {
      await cacheRemoteCover(context, id, path)
    } catch (error) {
      assertActive(context)
      setState({ error: cloudError(error) })
    }
  }
}

async function prepareSource(comic: Comic) {
  const source = await db.sources.get(comic.id)
  if (source && comic.sha256) return { buffer: source.buffer, sha256: comic.sha256 }
  if (source) {
    const { sha256 } = await extractArchive(new Blob([source.buffer]))
    if (sha256) return { buffer: source.buffer, sha256 }
  }
  return packArchive(await allPages(comic.id))
}

async function upload(context: Context, comic: Comic) {
  assertActive(context)
  if (!await db.comics.update(comic.id, { syncStatus: 'uploading', syncError: undefined })) return
  setState({ uploadId: comic.id, uploadProgress: 0 })
  try {
    const { buffer, sha256 } = await prepareSource(comic)
    assertActive(context)
    if (buffer.byteLength > cloudFileLimit) {
      await db.comics.update(comic.id, { syncStatus: 'too_large', sizeBytes: buffer.byteLength })
      return
    }
    const existing = await context.remote.find(sha256)
    if (existing) {
      await linkComic(context, comic.id, existing)
      return
    }
    if (context.bytes + buffer.byteLength > cloudCapacity) throw new Error('Превышен лимит облачного хранилища.')
    const file = new Blob([buffer], { type: 'application/zip' })
    const paths = objectPaths(context.ownerId, comic.id)
    const row: CloudComic = {
      id: comic.id, user_id: context.ownerId, title: comic.title, format: comic.format,
      page_count: comic.pageCount, size_bytes: buffer.byteLength, sha256,
      file_path: paths.file, cover_path: paths.cover,
      created_at: new Date(comic.addedAt).toISOString(),
    }
    assertActive(context)
    await context.storage.uploadCover(row.cover_path!, await loadCover(comic.id))
    await context.storage.uploadFile(row.file_path, file, {
      resumeUrl: comic.uploadUrl,
      saveResumeUrl: async url => { await db.comics.update(comic.id, { uploadUrl: url }) },
      onProgress: sent => { if (active === context) setState({ uploadProgress: sent / file.size }) },
    })
    try {
      await context.remote.insert(row)
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error
      const winner = await context.remote.find(sha256)
      if (!winner) throw error
      if (winner.id !== comic.id) await context.storage.deleteFile([row.file_path, row.cover_path!])
      await linkComic(context, comic.id, winner)
      return
    }
    await linkComic(context, comic.id, row)
    assertActive(context)
    context.bytes += buffer.byteLength
    setState({ usedBytes: context.bytes })
  } catch (error) {
    const interrupted = context.controller.signal.aborted || !navigator.onLine
    await db.comics.update(comic.id, {
      syncStatus: interrupted ? 'queued' : 'error', syncError: interrupted ? undefined : cloudError(error),
    })
  } finally {
    if (active === context) setState({ uploadId: undefined, uploadProgress: undefined })
  }
}

async function applyProgress(context: Context, id: string, remote: CloudProgress, sentAt?: number) {
  const time = Date.parse(remote.updated_at)
  await db.transaction('rw', db.comics, async () => {
    assertActive(context)
    const comic = await db.comics.get(id)
    if (!comic || comic.ownerId !== context.ownerId || !Number.isFinite(time)) return
    if (time > (comic.lastReadAt ?? 0)) {
      await db.comics.update(id, {
        currentPage: Math.max(0, Math.min(remote.current_page, comic.pageCount - 1)),
        finished: remote.finished, lastReadAt: time, progressDirty: false,
      })
    } else if (comic.lastReadAt === sentAt) {
      await db.comics.update(id, { progressDirty: false })
    }
  })
}

async function syncProgress(context: Context, comic: Comic) {
  if (!comic.cloudId || comic.lastReadAt === null) return
  const result = await context.remote.upsertProgress({
    comic_id: comic.cloudId, current_page: comic.currentPage,
    finished: comic.finished ?? comic.currentPage + 1 >= comic.pageCount,
    updated_at: new Date(comic.lastReadAt).toISOString(),
  })
  if (result) await applyProgress(context, comic.id, result, comic.lastReadAt)
}

export function flushCloudProgress(id: string) {
  const context = active
  if (!context) return
  void db.comics.get(id).then(comic => {
    if (context !== active || !comic?.cloudId || comic.ownerId !== context.ownerId) return
    context.flushIds.add(id)
    wakeCloud()
  }).catch(() => {})
}

async function drainProgress(context: Context) {
  context.progressRunning = true
  try {
    while (context.progressPending && active === context && navigator.onLine) {
      context.progressPending = false
      const owned = await db.comics.where('ownerId').equals(context.ownerId).toArray()
      assertActive(context)
      let nextProgress = Infinity
      for (const comic of owned) {
        const flush = context.flushIds.delete(comic.id)
        if (comic.deletePending || !comic.cloudId || !comic.progressDirty || comic.lastReadAt === null) continue
        if (!flush && context.failedProgress.get(comic.id) === comic.lastReadAt) continue
        const due = comic.lastReadAt + 2000
        if (!flush && due > Date.now()) {
          nextProgress = Math.min(nextProgress, due)
          continue
        }
        try {
          await syncProgress(context, comic)
        } catch (error) {
          assertActive(context)
          context.failedProgress.set(comic.id, comic.lastReadAt)
          setState({ error: cloudError(error) })
        }
      }
      window.clearTimeout(context.timer)
      if (Number.isFinite(nextProgress)) context.timer = window.setTimeout(wakeCloud, Math.max(0, nextProgress - Date.now()))
    }
  } catch (error) {
    if (active === context) setState({ error: cloudError(error) })
  } finally {
    context.progressRunning = false
  }
}

async function drain(context: Context) {
  context.running = true
  try {
    while (context.pending && active === context && navigator.onLine) {
      context.pending = false
      if (context.refresh) {
        await refreshLibrary(context)
        context.refresh = false
      }
      if (context.retry) {
        context.retry = false
        await db.comics.filter(comic => comic.ownerId === context.ownerId && comic.syncStatus === 'error')
          .modify({ syncStatus: 'queued', syncError: undefined })
        await db.comics.filter(comic => comic.ownerId === context.ownerId && !!comic.deletePending && !!comic.syncError)
          .modify({ syncError: undefined })
      }
      const owned = await db.comics.where('ownerId').equals(context.ownerId).toArray()
      assertActive(context)
      const next = owned.find(comic => comic.deletePending && !comic.syncError)
        ?? owned.find(comic => comic.fileDownloaded && !comic.deletePending && (comic.syncStatus === 'queued' || comic.syncStatus === 'uploading'))
      if (!next) continue
      if (next.deletePending) {
        try {
          await removeCloudComic(context, next)
        } catch (error) {
          assertActive(context)
          const message = cloudError(error)
          await db.comics.update(next.id, { syncError: message })
          setState({ error: message })
        }
      } else {
        await upload(context, next)
      }
      context.pending = true
    }
  } catch (error) {
    if (active === context) {
      context.pending = false
      setState({ error: cloudError(error) })
    }
  } finally {
    context.running = false
  }
}

export function wakeCloud() {
  const context = active
  if (!context || !navigator.onLine) return
  context.progressPending = true
  if (!context.progressRunning) void drainProgress(context)
  context.pending = true
  if (context.running) return
  context.running = true
  if (navigator.locks) {
    void navigator.locks.request('obelisk-cloud-' + context.ownerId, () => drain(context))
      .catch(() => { context.running = false })
  } else void drain(context)
}

export function retryCloud() {
  if (active) {
    active.refresh = true
    active.retry = true
    active.failedProgress.clear()
    setState({ error: navigator.onLine ? undefined : 'Нет сети. Очередь продолжится после подключения.' })
    wakeCloud()
  }
}

export async function uploadLocalLibrary() {
  const ownerId = active?.ownerId
  if (!ownerId) return
  await db.comics.filter(comic => comic.fileDownloaded && !comic.cloudId && !comic.deletePending &&
    (!comic.ownerId || comic.ownerId === ownerId) && comic.syncStatus === 'local')
    .modify({ ownerId, syncStatus: 'queued' })
  wakeCloud()
}

export async function downloadComic(comic: Comic, onProgress: (progress: number) => void = () => {}) {
  const fresh = await db.comics.get(comic.id)
  if (!fresh || fresh.deletePending) throw new Error('Комикс был удалён.')
  if (fresh.fileDownloaded) return
  const context = account(fresh)
  if (!fresh.cloudId || !fresh.filePath || !pathsMatch(context.ownerId, fresh.cloudId, fresh.filePath, fresh.coverPath)) {
    throw new Error(invalidPaths)
  }
  let task = context.downloads.get(fresh.id)
  if (!task) {
    const listeners = new Set<(value: number) => void>()
    const started: DownloadTask = { progress: 0, listeners, done: Promise.resolve() }
    const path = fresh.filePath
    started.done = (async () => {
      const file = await context.storage.downloadFile(path, bytes => {
        started.progress = fresh.sizeBytes ? Math.min(1, bytes / fresh.sizeBytes) : 0
        for (const notify of listeners) notify(started.progress)
      })
      if (fresh.sizeBytes && file.size !== fresh.sizeBytes) throw new Error('Размер облачного файла не совпадает.')
      const { pages, sha256 } = await extractArchive(file)
      if (fresh.sha256 && sha256 !== fresh.sha256) throw new Error('Контрольная сумма облачного файла не совпадает.')
      assertActive(context)
      await cachePages(fresh.id, pages)
    })().finally(() => context.downloads.delete(fresh.id))
    context.downloads.set(fresh.id, started)
    task = started
  }
  task.listeners.add(onProgress)
  onProgress(task.progress)
  try {
    await task.done
  } finally {
    task.listeners.delete(onProgress)
  }
}

export async function prepareCloudReading(comic: Comic, onProgress: (progress: number) => void) {
  if (!comic.fileDownloaded) await downloadComic(comic, onProgress)
  if (!comic.cloudId || active?.ownerId !== comic.ownerId || !active || !navigator.onLine) return
  const context = active
  let timer = 0
  try {
    const progress = await Promise.race([
      context.remote.getProgress(comic.cloudId),
      new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), 2000) }),
    ])
    if (progress && active === context) await applyProgress(context, comic.id, progress)
  } catch {
    // A cached book is readable even when its cloud progress cannot be fetched.
  } finally {
    window.clearTimeout(timer)
  }
}

export async function queueCloudDeletion(comic: Comic) {
  if (active?.ownerId !== comic.ownerId || !active || !comic.cloudId) throw new Error('Нет доступа к удалению из облака.')
  await db.comics.update(comic.id, { deletePending: true, syncError: undefined })
  wakeCloud()
}

async function removeCloudComic(context: Context, comic: Comic) {
  if (!comic.cloudId) return
  if (comic.ownerId !== context.ownerId) throw new Error('Нет доступа к удалению из облака.')
  if (!pathsMatch(context.ownerId, comic.cloudId, comic.filePath, comic.coverPath)) throw new Error(invalidPaths)
  const paths = objectPaths(context.ownerId, comic.cloudId)
  await context.storage.deleteFile(comic.coverPath ? [paths.file, paths.cover] : [paths.file])
  await context.remote.remove(comic.cloudId)
  assertActive(context)
  const linked = await db.comics.filter(item => item.ownerId === context.ownerId && item.cloudId === comic.cloudId).primaryKeys()
  for (const id of linked) await deleteComic(id)
  context.bytes = Math.max(0, context.bytes - (comic.sizeBytes ?? 0))
  setState({ usedBytes: context.bytes })
}

export async function downloadLibrary(comics: Comic[], onProgress: (progress: number) => void) {
  const tasks = comics.filter(comic => comic.ownerId === active?.ownerId && !!comic.cloudId && !comic.fileDownloaded && !comic.deletePending)
  for (const [index, comic] of tasks.entries()) {
    await downloadComic(comic, fraction => onProgress((index + fraction) / tasks.length))
    onProgress((index + 1) / tasks.length)
  }
}
