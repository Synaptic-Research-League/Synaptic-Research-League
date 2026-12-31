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
    concat_ws(
      ' · ',
      nullif(trim(deadline->>'researchStageLabel'), ''),
      nullif(trim(deadline->>'note'), '')
    )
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
  next_deadline_title text,
  next_deadline_stage text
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
      round(method_progress.stage_index * 100.0 / array_length(methodology.steps, 1))::integer as progress_rank
    from public.panel_articulos as article
    cross join member_profile as member
    cross join lateral (
      select case coalesce(article.data->>'researchType', 'other')
        when 'systematic_review' then array['topic', 'prospero', 'protocol', 'search', 'screening', 'extraction', 'risk_of_bias', 'synthesis', 'manuscript', 'internal_review']
        when 'case_report' then array['case_selection', 'consent', 'clinical_data', 'images', 'manuscript', 'internal_review']
        when 'retrospective_cohort' then array['question', 'protocol', 'ethics', 'cohort', 'extraction', 'cleaning', 'analysis', 'manuscript', 'internal_review']
        when 'prospective_cohort' then array['question', 'protocol', 'ethics', 'registration', 'recruitment', 'followup', 'analysis', 'manuscript', 'internal_review']
        when 'cross_sectional' then array['question', 'protocol', 'ethics', 'instrument', 'collection', 'analysis', 'manuscript', 'internal_review']
        when 'case_control' then array['question', 'ethics', 'selection', 'extraction', 'analysis', 'manuscript', 'internal_review']
        when 'clinical_trial' then array['protocol', 'ethics', 'registration', 'recruitment', 'intervention', 'analysis', 'manuscript', 'internal_review']
        else array['question', 'protocol', 'data_collection', 'analysis', 'manuscript', 'internal_review']
      end as steps
    ) as methodology
    cross join lateral (
      select coalesce(
        array_position(methodology.steps, article.data->>'researchStage'),
        case article.data->>'st'
          when 'borr' then array_position(methodology.steps, 'manuscript')
          when 'revint' then array_position(methodology.steps, 'internal_review')
          else 1
        end
      ) as stage_index
    ) as method_progress
    where coalesce(article.data->>'st', '') not in ('rech', 'ret')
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
      count(*) filter (where coalesce(assigned_articles.data->>'st', '') <> 'publ')::integer as active_manuscripts,
      round(avg(assigned_articles.progress_rank))::integer as progress,
      array_agg(
        distinct coalesce(nullif(trim(assigned_articles.data->>'researchType'), ''), 'other')
        order by coalesce(nullif(trim(assigned_articles.data->>'researchType'), ''), 'other')
      ) as study_types
    from assigned_articles
    group by assigned_articles.project
      having count(*) filter (where coalesce(assigned_articles.data->>'st', '') <> 'publ') > 0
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
    next_deadline.title,
    next_deadline.research_stage
  from project_summary as summary
  left join lateral (
    select
      deadline->>'d' as due_date,
      nullif(trim(deadline->>'title'), '') as title,
      nullif(trim(deadline->>'researchStageLabel'), '') as research_stage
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
