-- Apply after the base schema that creates profiles and panel_articulos.
-- Members receive only deadlines from manuscripts they are assigned to.
create or replace function public.portal_member_deadlines()
returns table (
  deadline_id text,
  title text,
  due_date text,
  project text,
  note text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(nullif(deadline->>'id', ''), article.id::text || '-' || item.position::text),
    nullif(trim(deadline->>'title'), ''),
    deadline->>'d',
    coalesce(nullif(trim(article.data->>'esp'), ''), 'Proyecto sin especialidad'),
    coalesce(nullif(trim(deadline->>'note'), ''), '')
  from public.panel_articulos as article
  join public.profiles as member
    on member.id = (select auth.uid())
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(article.data->'deadlines') = 'array' then article.data->'deadlines'
      else '[]'::jsonb
    end
  ) with ordinality as item(deadline, position)
  where coalesce(member.aprobado, true)
    and nullif(trim(member.nombre), '') is not null
    and nullif(trim(deadline->>'title'), '') is not null
    and deadline->>'d' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and (
      (
        nullif(trim(member.especialidad), '') is not null
        and lower(trim(member.especialidad)) = lower(trim(coalesce(article.data->>'esp', '')))
      )
      or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(article.data->'au') = 'array' then article.data->'au'
            else '[]'::jsonb
          end
        ) as authors(author_name)
        where lower(trim(coalesce(authors.author_name #>> '{}', ''))) = lower(trim(member.nombre))
      )
    )
  order by deadline->>'d', article.id, item.position;
$$;

revoke all on function public.portal_member_deadlines() from public, anon;
grant execute on function public.portal_member_deadlines() to authenticated;
