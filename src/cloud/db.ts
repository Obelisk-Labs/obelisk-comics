import type { SupabaseClient } from '@supabase/supabase-js'

export interface CloudComic {
  id: string
  user_id: string
  title: string
  format: string
  page_count: number
  size_bytes: number
  sha256: string
  file_path: string
  cover_path: string | null
  created_at: string
  in_collection: boolean | null
}

export interface CloudProgress {
  user_id: string
  comic_id: string
  current_page: number
  finished: boolean
  updated_at: string
}

export interface Collection {
  id: string
  owner_id: string
  title: string
  description: string | null
}

export interface CollectionAccess {
  collection_id: string
  user_id: string
  user_email: string | null
  status: 'pending' | 'approved' | 'declined'
  requested_at: string
  decided_at: string | null
}

export interface CollectionCatalog {
  mine: Collection | undefined
  incoming: CollectionAccess[]
  foreign: { collection: Collection; access?: CollectionAccess }[]
}

async function listRows<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = []
  const batch = 500
  for (let from = 0; ; from += batch) {
    const { data, error } = await read(from, from + batch - 1)
    if (error) throw error
    if (!data) return rows
    rows.push(...data)
    if (data.length < batch) return rows
  }
}

export function collectionDatabase(client: SupabaseClient, userId: string) {
  const collections = () => client.from('collections')
  const access = () => client.from('collection_access')
  return {
    async load(): Promise<CollectionCatalog> {
      const [rows, outgoing] = await Promise.all([
        listRows<Collection>((from, to) => collections().select('id,owner_id,title,description')
          .order('created_at').order('id').range(from, to)),
        listRows<CollectionAccess>((from, to) => access().select('*').eq('user_id', userId)
          .order('collection_id').range(from, to)),
      ])
      const mine = rows.find(row => row.owner_id === userId)
      const incoming = mine ? await listRows<CollectionAccess>((from, to) => access().select('*')
        .eq('collection_id', mine.id).in('status', ['pending', 'approved'])
        .order('requested_at').order('user_id').range(from, to)) : []
      const requests = new Map(outgoing.map(request => [request.collection_id, request]))
      return {
        mine, incoming,
        foreign: rows.filter(row => row.owner_id !== userId).map(collection => ({ collection, access: requests.get(collection.id) })),
      }
    },
    async save(title: string, description: string | null) {
      const { error } = await collections().upsert({ owner_id: userId, title, description }, { onConflict: 'owner_id' })
      if (error) throw error
    },
    async request(collectionId: string, email: string) {
      const { error } = await access().insert({
        collection_id: collectionId, user_id: userId, user_email: email, status: 'pending',
      })
      if (error && error.code !== '23505') throw error
    },
    async decide(collectionId: string, friendId: string, status: 'approved' | 'declined') {
      const { error } = await access().update({ status, decided_at: new Date().toISOString() })
        .eq('collection_id', collectionId).eq('user_id', friendId).eq('status', 'pending')
      if (error) throw error
    },
    async remove(collectionId: string, friendId?: string) {
      const { error } = await access().delete().eq('collection_id', collectionId)
        .eq('user_id', friendId ?? userId).eq('status', friendId ? 'approved' : 'pending')
      if (error) throw error
    },
  }
}

export function cloudDatabase(client: SupabaseClient, userId: string) {
  const comics = () => client.from('comics')
  const progress = () => client.from('reading_progress')

  async function getProgress(id: string) {
    const { data, error } = await progress().select('*').eq('user_id', userId).eq('comic_id', id).maybeSingle<CloudProgress>()
    if (error) throw error
    return data
  }

  return {
    list(ownerId = userId) {
      return listRows<CloudComic>((from, to) => comics().select('*').eq('user_id', ownerId)
        .order('id').range(from, to))
    },
    async find(sha256: string) {
      const { data, error } = await comics().select('*').eq('user_id', userId).eq('sha256', sha256).maybeSingle<CloudComic>()
      if (error) throw error
      return data
    },
    async insert(comic: Omit<CloudComic, 'user_id'>) {
      const { error } = await comics().insert({ ...comic, user_id: userId })
      if (error) throw error
    },
    async rename(id: string, title: string) {
      const { data, error } = await comics().update({ title }).eq('user_id', userId).eq('id', id)
        .select('id').maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Облачный комикс больше недоступен.')
    },
    async setInCollection(ids: string[], inCollection: boolean) {
      const { data, error } = await comics().update({ in_collection: inCollection }).eq('user_id', userId).in('id', ids)
        .select('id').returns<{ id: string }[]>()
      if (error) throw error
      return data.map(row => row.id)
    },
    async remove(id: string) {
      const { error } = await comics().delete().eq('user_id', userId).eq('id', id)
      if (error) throw error
    },
    getProgress,
    async upsertProgress(value: Omit<CloudProgress, 'user_id'>) {
      const { data: inserted, error: insertError } = await progress()
        .upsert({ ...value, user_id: userId }, { onConflict: 'user_id,comic_id', ignoreDuplicates: true }).select().maybeSingle<CloudProgress>()
      if (insertError) throw insertError
      if (inserted) return inserted
      const { data, error } = await progress()
        .update({ current_page: value.current_page, finished: value.finished, updated_at: value.updated_at })
        .eq('user_id', userId).eq('comic_id', value.comic_id).lt('updated_at', value.updated_at)
        .select().maybeSingle<CloudProgress>()
      if (error) throw error
      return data ?? await getProgress(value.comic_id)
    },
  }
}
