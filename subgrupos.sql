-- Ejecutar DESPUÉS de jerarquia.sql. Limita a cada coordinador de subgrupo a su especialidad.
alter table public.publicaciones add column if not exists especialidad text;
update public.publicaciones set especialidad = line where especialidad is null and line <> '';

create or replace function public.mi_especialidad()
returns text language sql security definer set search_path = public stable as $$
  select especialidad from public.profiles where id = auth.uid() and rol = 'especialidad';
$$;
grant execute on function public.mi_especialidad() to authenticated;

drop policy if exists "subgrupo panel" on public.panel_articulos;
create policy "subgrupo panel" on public.panel_articulos for all to authenticated
  using (data->>'esp' = public.mi_especialidad())
  with check (data->>'esp' = public.mi_especialidad());

drop policy if exists "subgrupo publicaciones" on public.publicaciones;
create policy "subgrupo publicaciones" on public.publicaciones for all to authenticated
  using (especialidad = public.mi_especialidad())
  with check (especialidad = public.mi_especialidad());

drop policy if exists "subgrupo manuscritos" on storage.objects;
create policy "subgrupo manuscritos" on storage.objects for all to authenticated
  using (bucket_id = 'manuscritos' and exists (select 1 from public.panel_articulos p
    where p.data->>'esp' = public.mi_especialidad()
      and (p.id::text = (storage.foldername(objects.name))[1]
        or p.data->'x' @> jsonb_build_array(jsonb_build_object('path', objects.name)))))
  with check (bucket_id = 'manuscritos' and exists (select 1 from public.panel_articulos p
    where p.data->>'esp' = public.mi_especialidad()
      and p.id::text = (storage.foldername(objects.name))[1]));
