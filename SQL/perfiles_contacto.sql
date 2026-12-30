-- Migración: datos de contacto en public.profiles
-- Añade columnas opcionales de contacto y la función de actualización
-- propia (solo la fila del usuario autenticado).

alter table public.profiles add column if not exists afiliacion text;
alter table public.profiles add column if not exists orcid text;
alter table public.profiles add column if not exists linkedin text;
alter table public.profiles add column if not exists scholar text;
alter table public.profiles add column if not exists researchgate text;
alter table public.profiles add column if not exists social text;
alter table public.profiles add column if not exists email_publico text;
alter table public.profiles add column if not exists bio text;

create or replace function public.actualizar_mi_perfil(
  p_nombre text default null,
  p_afiliacion text default null,
  p_orcid text default null,
  p_linkedin text default null,
  p_scholar text default null,
  p_researchgate text default null,
  p_social text default null,
  p_email_publico text default null,
  p_bio text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cambios text;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  cambios := 'nombre = coalesce(nullif(p_nombre, null), nombre), ' ||
    'afiliacion = coalesce(nullif(p_afiliacion, null), afiliacion), ' ||
    'orcid = coalesce(nullif(p_orcid, null), orcid), ' ||
    'linkedin = coalesce(nullif(p_linkedin, null), linkedin), ' ||
    'scholar = coalesce(nullif(p_scholar, null), scholar), ' ||
    'researchgate = coalesce(nullif(p_researchgate, null), researchgate), ' ||
    'social = coalesce(nullif(p_social, null), social), ' ||
    'email_publico = coalesce(nullif(p_email_publico, null), email_publico), ' ||
    'bio = coalesce(nullif(p_bio, null), bio)';
  execute format('update public.profiles set %s where id = auth.uid()', cambios);
end;
$$;

revoke all on function public.actualizar_mi_perfil() from public, anon;
grant execute on function public.actualizar_mi_perfil() to authenticated;
