-- Ejecutar en Supabase (SQL Editor) después de setup.sql
-- Manuscritos y documentos del panel: solo administradores
create table if not exists public.panel_articulos (
  id         bigint primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.panel_articulos enable row level security;
drop policy if exists "admin panel" on public.panel_articulos;
create policy "admin panel" on public.panel_articulos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.panel_articulos from anon;
grant select, insert, update, delete on public.panel_articulos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('manuscritos', 'manuscritos', false, 26214400, array[
  'application/pdf','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv','application/zip','image/png','image/jpeg'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admin manuscritos" on storage.objects;
create policy "admin manuscritos" on storage.objects
  for all to authenticated
  using (bucket_id = 'manuscritos' and public.is_admin())
  with check (bucket_id = 'manuscritos' and public.is_admin());
