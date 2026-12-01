import type { SupabaseClient } from '@supabase/supabase-js'

interface UploadOptions {
  resumeUrl?: string
  saveResumeUrl: (url?: string) => Promise<void>
  onProgress: (sent: number) => void
}

export interface CloudStorage {
  uploadFile(path: string, file: Blob, options: UploadOptions): Promise<void>
  downloadFile(path: string, onProgress?: (received: number) => void): Promise<Blob>
  deleteFile(paths: string[]): Promise<void>
  uploadCover(path: string, image: Blob): Promise<void>
  getCoverUrl(path: string): Promise<string>
}

export const cloudCapacity = 1024 * 1024 * 1024
const chunkSize = 6 * 1024 * 1024
const bucketName = 'comics'
const archiveMime = 'application/zip'
const signedSeconds = 600

export function cloudError(error: unknown, subject = 'облачному комиксу') {
  const problem = error as { status?: number | string; statusCode?: number | string; code?: string; message?: string } | null
  const status = Number(problem?.statusCode ?? problem?.status)
  if ([401, 403, 404].includes(status) || problem?.code === '42501' ||
    /row.level security|permission denied|unauthorized|access denied/i.test(problem?.message ?? '')) {
    return 'Нет доступа к ' + subject + '.'
  }
  if (status === 413) return 'Файл слишком большой для облака.'
  if (status === 507 || /quota|storage limit/i.test(problem?.message ?? '')) return 'Превышен лимит облачного хранилища.'
  if (!navigator.onLine || /failed to fetch|fetch failed|network error|load failed/i.test(problem?.message ?? '')) {
    return 'Нет сети. Проверьте подключение.'
  }
  if (problem?.message && /^[А-Яа-яЁё]/.test(problem.message)) return problem.message
  return 'Не удалось выполнить облачную операцию. Попробуйте ещё раз.'
}

function check(response: Response) {
  if (!response.ok) throw Object.assign(new Error('Ошибка облачного хранилища.'), { status: response.status })
  return response
}

export function supabaseStorage(client: SupabaseClient, projectUrl: string, token: () => string, signal: AbortSignal): CloudStorage {
  const bucket = client.storage.from(bucketName)
  const signedUrls = new Map<string, { url: string; expires: number }>()
  const endpoint = new URL('storage/v1/upload/resumable', projectUrl.endsWith('/') ? projectUrl : projectUrl + '/')
  if (/^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname)) {
    endpoint.hostname = endpoint.hostname.replace('.supabase.co', '.storage.supabase.co')
  }

  async function signedUrl(path: string) {
    signal.throwIfAborted()
    const previous = signedUrls.get(path)
    if (previous && previous.expires > Date.now()) return previous.url
    const { data, error } = await bucket.createSignedUrl(path, signedSeconds)
    if (error) throw error
    signedUrls.set(path, { url: data.signedUrl, expires: Date.now() + (signedSeconds - 15) * 1000 })
    return data.signedUrl
  }

  function resumableRequest(url: URL, init: RequestInit) {
    if (url.origin !== endpoint.origin || (url.pathname !== endpoint.pathname && !url.pathname.startsWith(endpoint.pathname + '/'))) {
      throw new Error('Недопустимый адрес возобновления выгрузки.')
    }
    return fetch(url, {
      ...init, signal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + token(), 'Tus-Resumable': '1.0.0', ...init.headers },
    })
  }

  async function resumableUpload(path: string, file: Blob, options: UploadOptions) {
    let url = options.resumeUrl ? new URL(options.resumeUrl, endpoint) : undefined
    const delays = [500, 1500, 3000]
    for (let attempt = 0; ; attempt++) {
      try {
        signal.throwIfAborted()
        let offset = 0
        if (url) {
          const head = await resumableRequest(url, { method: 'HEAD' })
          if (head.status === 404 || head.status === 410) {
            url = undefined
            await options.saveResumeUrl()
          } else {
            const header = check(head).headers.get('Upload-Offset')
            if (header === null || !/^\d+$/.test(header)) throw new Error('Хранилище не вернуло позицию загрузки.')
            offset = Number(header)
            if (offset > file.size) throw new Error('Неверная позиция возобновления загрузки.')
          }
        }
        if (!url) {
          const metadata = { bucketName, objectName: path, contentType: archiveMime }
          const created = check(await resumableRequest(endpoint, {
            method: 'POST',
            headers: {
              'x-upsert': 'true',
              'Upload-Length': String(file.size),
              'Upload-Metadata': Object.entries(metadata).map(([key, value]) => key + ' ' + btoa(value)).join(','),
            },
          }))
          const location = created.headers.get('Location')
          if (!location) throw new Error('Хранилище не вернуло адрес загрузки.')
          url = new URL(location, endpoint)
          await options.saveResumeUrl(url.href)
        }
        options.onProgress(offset)
        while (offset < file.size) {
          const end = Math.min(file.size, offset + chunkSize)
          const response = check(await resumableRequest(url, {
            method: 'PATCH', body: file.slice(offset, end),
            headers: { 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(offset) },
          }))
          if (Number(response.headers.get('Upload-Offset')) !== end) throw new Error('Хранилище вернуло неверную позицию загрузки.')
          offset = end
          options.onProgress(offset)
        }
        return
      } catch (error) {
        const status = (error as { status?: number }).status
        if (attempt === delays.length || signal.aborted || !navigator.onLine ||
          (!(error instanceof TypeError) && status !== 409 && status !== 429 && !(status && status >= 500))) throw error
        await new Promise(resolve => setTimeout(resolve, delays[attempt]))
      }
    }
  }

  return {
    async uploadFile(path, file, options) {
      if (file.size > chunkSize) return resumableUpload(path, file, options)
      const { error } = await bucket.upload(path, file, { contentType: archiveMime, upsert: true })
      if (error) throw error
      options.onProgress(file.size)
    },
    async downloadFile(path, onProgress) {
      const request = bucket.download(path, {}, { cache: 'no-store', signal })
      if (!onProgress) {
        const { data, error } = await request
        if (error) throw error
        return data
      }
      const { data, error } = await request.asStream()
      if (error) throw error
      const stream = data.getReader()
      const chunks: BlobPart[] = []
      let received = 0
      try {
        while (true) {
          const { value, done } = await stream.read()
          if (done) break
          received += value.byteLength
          chunks.push(value as Uint8Array<ArrayBuffer>)
          onProgress(received)
        }
      } catch (error) {
        void stream.cancel().catch(() => {})
        throw error
      } finally {
        stream.releaseLock()
      }
      return new Blob(chunks, { type: archiveMime })
    },
    async deleteFile(paths) {
      const { error } = await bucket.remove(paths)
      if (error) throw error
      for (const path of paths) signedUrls.delete(path)
    },
    async uploadCover(path, image) {
      const { error } = await bucket.upload(path, image, { contentType: 'image/jpeg', upsert: true })
      if (error) throw error
      signedUrls.delete(path)
    },
    getCoverUrl: signedUrl,
  }
}
