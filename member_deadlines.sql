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

drop function if exists public.portal_member_projects();

create function public.portal_member_projects()
returns table (
  project text,
  active_manuscripts integer,
  progress integer,
  mentor text,
  study_types text[],
  next_deadline text,
  next_deadline_title text
)
language sql
stable
security definer
set search_path = public
as $$
  with member_profile as (
    select profile.id, profile.nombre, profile.especialidad
    from public.profiles as profile
    where profile.id = (select auth.uid())
      and coalesce(profile.aprobado, true)
      and nullif(trim(profile.nombre), '') is not null
  ),
  assigned_articles as (
    select
      article.id,
      article.data,
      coalesce(nullif(trim(article.data->>'esp'), ''), 'Proyecto sin especialidad') as project,
      case coalesce(article.data->>'st', '')
        when 'borr' then 1
        when 'revint' then 2
        when 'env' then 3
        when 'pares' then 4
        when 'rmen' then 4
        when 'rmay' then 4
        when 'reenv' then 4
        when 'acep' then 5
        when 'prensa' then 5
        else 0
      end as progress_rank
    from public.panel_articulos as article
    cross join member_profile as member
    where coalesce(article.data->>'st', '') not in ('publ', 'rech', 'ret')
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
  ),
  project_summary as (
    select
      assigned_articles.project,
      count(*)::integer as active_manuscripts,
      round((max(assigned_articles.progress_rank) + 1) * 100.0 / 7)::integer as progress,
      array_agg(
        distinct coalesce(nullif(trim(assigned_articles.data->>'researchType'), ''), 'other')
        order by coalesce(nullif(trim(assigned_articles.data->>'researchType'), ''), 'other')
      ) as study_types
    from assigned_articles
    group by assigned_articles.project
  )
  select
    summary.project,
    summary.active_manuscripts,
    summary.progress,
    (
      select nullif(trim(mentor_profile.nombre), '')
      from public.profiles as mentor_profile
      where mentor_profile.rol = 'mentor'
        and coalesce(mentor_profile.aprobado, true)
        and lower(trim(coalesce(mentor_profile.especialidad, ''))) = lower(trim(summary.project))
      order by mentor_profile.nombre
      limit 1
    ),
    summary.study_types,
    next_deadline.due_date,
    next_deadline.title
  from project_summary as summary
  left join lateral (
    select deadline->>'d' as due_date, nullif(trim(deadline->>'title'), '') as title
    from assigned_articles as article
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(article.data->'deadlines') = 'array' then article.data->'deadlines'
        else '[]'::jsonb
      end
    ) with ordinality as item(deadline, position)
    where article.project = summary.project
      and nullif(trim(deadline->>'title'), '') is not null
      and deadline->>'d' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and deadline->>'d' >= to_char(current_date, 'YYYY-MM-DD')
    order by deadline->>'d', article.id, item.position
    limit 1
  ) as next_deadline on true
  order by summary.project;
$$;

revoke all on function public.portal_member_projects() from public, anon;
grant execute on function public.portal_member_projects() to authenticated;
