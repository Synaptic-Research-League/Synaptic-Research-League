-- Cargos de la liga. Ejecutar al final: después de setup.sql, admins.sql y panel.sql (y otra vez si los repites)
alter table public.profiles add column if not exists es_general boolean not null default false;
alter table public.profiles add column if not exists especialidad text;
alter table public.profiles add column if not exists cargo text;
-- Las cuentas que ya existen quedan aprobadas; las nuevas, pendientes
alter table public.profiles add column if not exists aprobado boolean not null default true;
alter table public.profiles alter column aprobado set default false;
alter table public.profiles drop constraint if exists profiles_rol_check;
alter table public.profiles add constraint profiles_rol_check
  check (rol in ('estudiante','especialidad','coordinador','admin'));
-- Los cargos solo se cambian con las funciones de abajo
drop policy if exists "admin actualiza perfiles" on public.profiles;

create or replace function public.nivel() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select case when rol='admin' and es_general then 4 when rol='admin' then 3
    when rol='coordinador' then 2 when rol='especialidad' then 1 else 0 end
    from public.profiles where id = auth.uid()), 0)
$$;

create or replace function public.admin_set_cargo(target uuid, nuevo_rol text, esp text default null)
returns void language plpgsql security definer set search_path = public as $$
declare yo int := public.nivel(); actual text; general boolean;
begin
  select rol, es_general into actual, general from public.profiles where id = target;
  if not found then raise exception 'Cuenta no encontrada'; end if;
  if yo < 2 or target = auth.uid() or general then raise exception 'No autorizado'; end if;
  -- Solo el General cambia administradores y coordinadores de plancha
  if yo < 4 and (actual in ('admin','coordinador') or nuevo_rol not in ('estudiante','especialidad'))
    then raise exception 'No autorizado'; end if;
  if nuevo_rol = 'especialidad' and coalesce(esp,'') = '' then raise exception 'Falta la especialidad'; end if;
  if nuevo_rol = 'coordinador' and coalesce(esp,'') not in ('Coordinador de Finanzas','Coordinadora Académica',
    'Coordinadora de Subgrupos','Coordinadora de Documentación y Redacción Científica','Coordinadora de Relaciones Públicas')
    then raise exception 'Cargo no válido'; end if;
  update public.profiles set rol = nuevo_rol, aprobado = aprobado or nuevo_rol <> 'estudiante',
    especialidad = case when nuevo_rol='especialidad' then esp end,
    cargo = case when nuevo_rol='coordinador' then esp end where id = target;
end $$;

-- La usan portal.html e investigacion.html: no pisa cargos de coordinación
create or replace function public.admin_set_role(target uuid, nuevo_rol text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles where id = target and rol in ('coordinador','especialidad'))
    then raise exception 'Tiene un cargo: cámbialo en especialidad.html'; end if;
  perform public.admin_set_cargo(target, nuevo_rol, null);
end $$;

drop function if exists public.listar_cargos();
create function public.listar_cargos()
returns table (id uuid, nombre text, email text, rol text, especialidad text, cargo text)
language plpgsql security definer set search_path = public as $$
begin
  if public.nivel() < 2 then raise exception 'No autorizado'; end if;
  return query select p.id, p.nombre, u.email::text, p.rol, p.especialidad, p.cargo
    from public.profiles p join auth.users u on u.id = p.id
    where not p.es_general order by p.nombre;
end $$;

create or replace function public.pendientes()
returns table (id uuid, nombre text, email text)
language plpgsql security definer set search_path = public as $$
begin
  if public.nivel() < 1 then raise exception 'No autorizado'; end if;
  return query select p.id, p.nombre, u.email::text
    from public.profiles p join auth.users u on u.id = p.id where not p.aprobado;
end $$;

create or replace function public.aprobar(target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.nivel() < 1 then raise exception 'No autorizado'; end if;
  update public.profiles set aprobado = true where id = target;
end $$;

create or replace function public.edita_especialidad(s text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.nivel() >= 2 or exists (select 1 from public.profiles
    where id = auth.uid() and rol='especialidad' and especialidad = s)
$$;

create table if not exists public.especialidad_paginas (
  slug text primary key, contenido text not null default '');
create table if not exists public.congresos (
  id uuid primary key default gen_random_uuid(),
  slug text not null, fecha date not null, nombre text not null, lugar text not null default '');
alter table public.especialidad_paginas enable row level security;
alter table public.congresos enable row level security;
drop policy if exists "leer" on public.especialidad_paginas;
drop policy if exists "editar" on public.especialidad_paginas;
drop policy if exists "leer" on public.congresos;
drop policy if exists "editar" on public.congresos;
create policy "leer" on public.especialidad_paginas for select using (true);
create policy "editar" on public.especialidad_paginas for all to authenticated
  using (public.edita_especialidad(slug)) with check (public.edita_especialidad(slug));
create policy "leer" on public.congresos for select using (true);
create policy "editar" on public.congresos for all to authenticated
  using (public.edita_especialidad(slug)) with check (public.edita_especialidad(slug));
grant select on public.especialidad_paginas, public.congresos to anon, authenticated;
grant insert, update, delete on public.especialidad_paginas, public.congresos to authenticated;

-- Publicaciones por especialidad
alter table public.publicaciones add column if not exists especialidad text;
drop policy if exists "especialidad publica" on public.publicaciones;
create policy "especialidad publica" on public.publicaciones for all to authenticated
  using (public.edita_especialidad(especialidad)) with check (public.edita_especialidad(especialidad));

-- Manuscritos, documentos y fechas personales (privados de cada especialidad)
create table if not exists public.esp_documentos (
  id uuid primary key default gen_random_uuid(), slug text not null, titulo text not null, path text not null);
create table if not exists public.esp_fechas (
  id uuid primary key default gen_random_uuid(), slug text not null, fecha date not null, nombre text not null);
alter table public.esp_documentos enable row level security;
alter table public.esp_fechas enable row level security;
drop policy if exists "editor" on public.esp_documentos;
drop policy if exists "editor" on public.esp_fechas;
create policy "editor" on public.esp_documentos for all to authenticated
  using (public.edita_especialidad(slug)) with check (public.edita_especialidad(slug));
create policy "editor" on public.esp_fechas for all to authenticated
  using (public.edita_especialidad(slug)) with check (public.edita_especialidad(slug));
grant select, insert, update, delete on public.esp_documentos, public.esp_fechas to authenticated;

create or replace function public.edita_carpeta(f text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.nivel() >= 2 or exists (select 1 from public.profiles
    where id = auth.uid() and rol='especialidad'
    and translate(lower(especialidad),'áéíóú ','aeiou-') = f)
$$;
insert into storage.buckets (id, name, public, file_size_limit)
values ('especialidades','especialidades',false,26214400) on conflict (id) do nothing;
drop policy if exists "editor especialidad" on storage.objects;
create policy "editor especialidad" on storage.objects for all to authenticated
  using (bucket_id='especialidades' and public.edita_carpeta((storage.foldername(name))[1]))
  with check (bucket_id='especialidades' and public.edita_carpeta((storage.foldername(name))[1]));

revoke all on function public.admin_set_cargo(uuid,text,text), public.admin_set_role(uuid,text), public.listar_cargos(), public.pendientes(), public.aprobar(uuid) from public, anon;
grant execute on function public.admin_set_cargo(uuid,text,text), public.admin_set_role(uuid,text), public.listar_cargos(), public.pendientes(), public.aprobar(uuid) to authenticated;

-- Nombra al Coordinador General (cambia el correo)
update public.profiles set rol='admin', es_general=true
where id = (select id from auth.users where lower(email)=lower('TU_CORREO@gmail.com'));
