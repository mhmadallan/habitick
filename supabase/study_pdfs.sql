-- Habitick: Study tab PDFs
-- Run once in the Supabase SQL Editor (safe to run again).
-- Creates a private storage bucket for the PDF files and a table for
-- their details and reading progress. Each user only sees their own PDFs.

-- 1) Private bucket. Files are stored as <user id>/<pdf id>.pdf
--    (50 MB per file is the Supabase free-plan maximum).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-pdfs', 'study-pdfs', false, 52428800, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Users may only touch files inside their own folder.
drop policy if exists "study_pdfs_files_select_own" on storage.objects;
create policy "study_pdfs_files_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'study-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "study_pdfs_files_insert_own" on storage.objects;
create policy "study_pdfs_files_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'study-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "study_pdfs_files_delete_own" on storage.objects;
create policy "study_pdfs_files_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'study-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

-- 2) One row per PDF: name, where the file is, and where you stopped reading.
create table if not exists public.study_pdfs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  storage_path text not null unique,
  size_bytes bigint not null default 0,
  page_count integer,
  last_page integer not null default 1,
  zoom real,
  last_opened_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists study_pdfs_user_id_idx on public.study_pdfs (user_id);

alter table public.study_pdfs enable row level security;

drop policy if exists "study_pdfs_select_own" on public.study_pdfs;
create policy "study_pdfs_select_own" on public.study_pdfs
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "study_pdfs_insert_own" on public.study_pdfs;
create policy "study_pdfs_insert_own" on public.study_pdfs
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "study_pdfs_update_own" on public.study_pdfs;
create policy "study_pdfs_update_own" on public.study_pdfs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "study_pdfs_delete_own" on public.study_pdfs;
create policy "study_pdfs_delete_own" on public.study_pdfs
  for delete to authenticated using (user_id = auth.uid());
