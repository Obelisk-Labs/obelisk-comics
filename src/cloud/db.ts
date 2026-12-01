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
}

export interface CloudProgress {
  user_id: string
  comic_id: string
  current_page: number
  finished: boolean
  updated_at: string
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
    async list() {
      const rows: CloudComic[] = []
      const batch = 500
      for (let from = 0; ; from += batch) {
        const { data, error } = await comics().select('*').eq('user_id', userId).order('id')
          .range(from, from + batch - 1).returns<CloudComic[]>()
        if (error) throw error
        rows.push(...data)
        if (data.length < batch) return rows
      }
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
