-- Ejecutar en Supabase (SQL Editor) después de setup.sql
drop function if exists public.admin_list_users();
drop function if exists public.admin_set_role(uuid, text);

create function public.admin_list_users()
returns table (id uuid, nombre text, email text, rol text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  return query
    select p.id, p.nombre, u.email::text, p.rol
    from public.profiles p join auth.users u on u.id = p.id
    order by p.nombre;
end $$;

create function public.admin_set_role(target uuid, nuevo_rol text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if target = auth.uid() then
    raise exception 'No puedes cambiar tu propio rol';
  end if;
  if nuevo_rol not in ('estudiante','admin') then
    raise exception 'Rol no válido';
  end if;
  update public.profiles set rol = nuevo_rol where profiles.id = target;
end $$;

revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.admin_set_role(uuid, text) from public, anon;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
