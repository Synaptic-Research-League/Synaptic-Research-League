-- Ejecutar COMPLETO en Supabase (SQL Editor), después de setup.sql, panel.sql y cargos.sql.
-- Jerarquía: Coordinador General > Coordinadores > Coordinadores de subgrupo > Miembros
-- Si vuelves a ejecutar setup.sql, admins.sql o cargos.sql, ejecuta este archivo otra vez.

alter table public.profiles add column if not exists cargo text;
alter table public.profiles add column if not exists especialidad text;
alter table public.profiles add column if not exists es_general boolean not null default false;
alter table public.profiles drop constraint if exists profiles_rol_check;
alter table public.profiles add constraint profiles_rol_check
  check (rol in ('estudiante','especialidad','coordinador','admin'));

-- Administrador = Coordinador General o cualquier coordinador
create or replace function public.is_admin()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.profiles
    where id = auth.uid() and (es_general or rol in ('admin','coordinador')));
$$;

-- Un coordinador de subgrupo edita solo el suyo; los de arriba, todos
create or replace function public.edita_especialidad(s text)
returns boolean language sql security definer set search_path = public stable as $$
  select public.is_admin() or exists (select 1 from public.profiles
    where id = auth.uid() and rol = 'especialidad' and especialidad = s);
$$;

-- Nadie modifica perfiles directamente (si no, un coordinador podría hacerse General).
-- Los cargos solo cambian con admin_set_cargo.
drop policy if exists "admin actualiza perfiles" on public.profiles;
revoke update on public.profiles from authenticated, anon;
drop function if exists public.admin_set_role(uuid, text);

drop function if exists public.admin_set_cargo(uuid, text, text);
create function public.admin_set_cargo(target uuid, nuevo_rol text, esp text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  general boolean;
  t public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Solo los coordinadores pueden cambiar cargos' using errcode = '42501';
  end if;
  if target = auth.uid() then raise exception 'No puedes cambiar tu propio cargo'; end if;
  select * into t from public.profiles where id = target;
  if not found then raise exception 'Cuenta no encontrada'; end if;
  if t.es_general then raise exception 'El Coordinador General no se puede cambiar'; end if;
  if nuevo_rol is null or nuevo_rol not in ('estudiante','especialidad','coordinador','admin') then
    raise exception 'Rol no válido';
  end if;
  if nuevo_rol in ('especialidad','coordinador') and coalesce(esp,'') = '' then
    raise exception 'Falta el cargo o el subgrupo';
  end if;

  select es_general into general from public.profiles where id = auth.uid();
  if not general and (t.rol in ('coordinador','admin') or nuevo_rol in ('coordinador','admin')) then
    raise exception 'Solo el Coordinador General puede cambiar coordinadores' using errcode = '42501';
  end if;

  update public.profiles set
    rol          = nuevo_rol,
    cargo        = case when nuevo_rol = 'coordinador'  then esp end,
    especialidad = case when nuevo_rol = 'especialidad' then esp end
  where id = target;
end $$;

drop function if exists public.listar_cargos();
create function public.listar_cargos()
returns table (id uuid, nombre text, email text, rol text, especialidad text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo coordinadores' using errcode = '42501';
  end if;
  return query
    select p.id, p.nombre, u.email::text, p.rol, p.especialidad
    from public.profiles p join auth.users u on u.id = p.id
    order by p.nombre;
end $$;

revoke all on function public.admin_set_cargo(uuid, text, text) from public, anon;
revoke all on function public.listar_cargos() from public, anon;
grant execute on function public.admin_set_cargo(uuid, text, text) to authenticated;
grant execute on function public.listar_cargos() to authenticated;
grant execute on function public.edita_especialidad(text) to authenticated;

-- Revisa que cada persona tenga el rol correcto y que exista UN Coordinador General
select p.nombre, u.email, p.rol, p.cargo, p.especialidad, p.es_general
from public.profiles p join auth.users u on u.id = p.id
order by p.es_general desc, p.rol, p.nombre;

-- Si nadie tiene es_general = true, quita los guiones, pon el correo y ejecuta:
-- update public.profiles set es_general = true, rol = 'admin'
--   where id = (select id from auth.users where email = 'CORREO_DEL_GENERAL');
