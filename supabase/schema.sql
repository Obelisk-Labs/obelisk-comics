-- ===== Комиксы и прогресс =====
create table if not exists public.comics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  format text not null,
  page_count int not null,
  size_bytes bigint not null,
  sha256 text not null,
  file_path text not null,
  cover_path text,
  created_at timestamptz not null default now(),
  unique (user_id, sha256)
);
alter table public.comics add column if not exists in_collection boolean default false;

create table if not exists public.reading_progress (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  comic_id uuid not null references public.comics on delete cascade,
  current_page int not null default 0,
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, comic_id)
);

-- ===== Коллекции и доступ =====
-- Одна коллекция на владельца. Одобрение открывает выбранные им комиксы.
-- Прогресс хранится по (user_id, comic_id) читателя.
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users on delete cascade,
  title text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.collection_access (
  collection_id uuid not null references public.collections on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  user_email text,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (collection_id, user_id)
);

alter table public.comics enable row level security;
alter table public.reading_progress enable row level security;
alter table public.collections enable row level security;
alter table public.collection_access enable row level security;

-- ===== Функция доступа =====
create or replace function public.can_read_library(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner = (select auth.uid())
    or exists (
      select 1 from public.collection_access a
      join public.collections c on c.id = a.collection_id
      where c.owner_id = p_owner and a.user_id = (select auth.uid()) and a.status = 'approved'
    );
$$;

create or replace function public.can_read_comic(p_object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.comics c
    where c.id = substring(p_object_name from '/([[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12})/')::uuid
      and c.in_collection is true
      and p_object_name in (
        c.user_id::text || '/' || c.id::text || '/file.cbz',
        c.user_id::text || '/' || c.id::text || '/cover.jpg'
      )
      and public.can_read_library(c.user_id)
  );
$$;

-- ===== Правила: комиксы =====
drop policy if exists "own comics" on public.comics;
drop policy if exists "comics read" on public.comics;
drop policy if exists "comics insert" on public.comics;
drop policy if exists "comics update" on public.comics;
drop policy if exists "comics delete" on public.comics;
create policy "comics read" on public.comics for select using (
  user_id = (select auth.uid())
  or (in_collection is true and public.can_read_library(user_id))
);
create policy "comics insert" on public.comics for insert with check ((select auth.uid()) = user_id);
create policy "comics update" on public.comics for update using ((select auth.uid()) = user_id);
create policy "comics delete" on public.comics for delete using ((select auth.uid()) = user_id);

-- ===== Правила: прогресс =====
drop policy if exists "own progress" on public.reading_progress;
create policy "own progress" on public.reading_progress for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ===== Правила: коллекции =====
drop policy if exists "collections read" on public.collections;
drop policy if exists "collections own write" on public.collections;
create policy "collections read" on public.collections for select to authenticated using (true);
create policy "collections own write" on public.collections for all
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

-- ===== Правила: запросы доступа =====
-- Запрос создаёт читатель со своим email из JWT, решение принимает владелец.
drop policy if exists "access request" on public.collection_access;
drop policy if exists "access read" on public.collection_access;
drop policy if exists "access decide" on public.collection_access;
drop policy if exists "access delete" on public.collection_access;
create policy "access request" on public.collection_access for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and user_email = (select auth.jwt() ->> 'email')
    and not exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))
  );
create policy "access read" on public.collection_access for select using (
  user_id = (select auth.uid())
  or exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))
);
create policy "access decide" on public.collection_access for update using (
  exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))
);
create policy "access delete" on public.collection_access for delete using (
  user_id = (select auth.uid())
  or exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid()))
);

-- ===== Хранилище файлов =====
insert into storage.buckets (id, name, public, file_size_limit)
values ('comics', 'comics', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "own files read" on storage.objects;
drop policy if exists "library files read" on storage.objects;
drop policy if exists "own files insert" on storage.objects;
drop policy if exists "own files update" on storage.objects;
drop policy if exists "own files delete" on storage.objects;
create policy "library files read" on storage.objects for select using (
  bucket_id = 'comics' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.can_read_comic(name)
  )
);
create policy "own files insert" on storage.objects for insert
  with check (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files update" on storage.objects for update
  using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files delete" on storage.objects for delete
  using (bucket_id = 'comics' and (storage.foldername(name))[1] = (select auth.uid())::text);
