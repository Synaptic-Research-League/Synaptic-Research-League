-- Apply after the base schema that creates profiles and panel_articulos.
-- Certificates are issued once per published manuscript and member account.

create table if not exists public.participation_certificates (
  id uuid primary key default gen_random_uuid(),
  article_id bigint not null references public.panel_articulos(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  participant_name text not null,
  article_title text not null,
  project text not null default '',
  mentor_name text,
  coordinator_name text,
  journal text not null default '',
  doi text not null default '',
  publication_date date,
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz not null default now(),
  unique (article_id, member_id)
);

alter table public.participation_certificates
  add column if not exists mentor_name text;
alter table public.participation_certificates
  add column if not exists coordinator_name text;

create index if not exists participation_certificates_member_issued_idx
  on public.participation_certificates (member_id, issued_at desc);

alter table public.participation_certificates enable row level security;
revoke all on public.participation_certificates from public, anon, authenticated;

create or replace function public.issue_participation_certificates(target_article_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  article_data jsonb;
  author_names text[];
  unmatched_names text[];
  publication_day date;
  mentor_name text;
  coordinator_name text;
  recipient_count integer := 0;
  issued_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para emitir certificados.';
  end if;

  select article.data
    into article_data
  from public.panel_articulos as article
  where article.id = target_article_id
  for update;

  if not found then
    raise exception 'No se encontró el manuscrito solicitado.';
  end if;

  if article_data->>'st' is distinct from 'publ' then
    raise exception 'Solo se pueden emitir certificados para manuscritos publicados.';
  end if;

  if not public.is_admin() and not exists (
    select 1
    from public.profiles as issuer
    where issuer.id = auth.uid()
      and issuer.rol in ('especialidad', 'mentor')
      and lower(trim(coalesce(issuer.especialidad, ''))) =
          lower(trim(coalesce(article_data->>'esp', '')))
  ) then
    raise exception 'No tienes permiso para emitir certificados para este proyecto.';
  end if;

  if nullif(trim(article_data->>'t'), '') is null then
    raise exception 'El manuscrito debe tener un título antes de emitir certificados.';
  end if;

  if jsonb_typeof(article_data->'au') = 'array' then
    select array_agg(distinct trim(author.name))
      into author_names
    from jsonb_array_elements_text(article_data->'au') as author(name)
    where nullif(trim(author.name), '') is not null;
  end if;

  if coalesce(array_length(author_names, 1), 0) = 0 then
    raise exception 'Agrega los participantes en «Autores y colaboradores» antes de emitir certificados.';
  end if;

  select (history.entry->>'d')::date
    into publication_day
  from jsonb_array_elements(
    case
      when jsonb_typeof(article_data->'h') = 'array' then article_data->'h'
      else '[]'::jsonb
    end
  ) as history(entry)
  where history.entry->>'s' = 'publ'
    and history.entry->>'d' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  order by history.entry->>'d' desc
  limit 1;

  select nullif(trim(signatory.nombre), '')
    into mentor_name
  from public.profiles as signatory
  where signatory.rol = 'mentor'
    and nullif(trim(article_data->>'esp'), '') is not null
    and coalesce(signatory.aprobado, true)
    and lower(trim(coalesce(signatory.especialidad, ''))) =
        lower(trim(coalesce(article_data->>'esp', '')))
  order by signatory.nombre
  limit 1;

  select case when count(*) = 1 then min(nullif(trim(signatory.nombre), '')) end
    into coordinator_name
  from public.profiles as signatory
  where signatory.rol = 'especialidad'
    and nullif(trim(article_data->>'esp'), '') is not null
    and nullif(trim(signatory.nombre), '') is not null
    and coalesce(signatory.aprobado, true)
    and lower(trim(coalesce(signatory.especialidad, ''))) =
        lower(trim(coalesce(article_data->>'esp', '')));

  select count(*)::integer
    into recipient_count
  from (
    select distinct member.id
    from unnest(author_names) as author(name)
    join public.profiles as member
      on lower(trim(coalesce(member.nombre, ''))) = lower(trim(author.name))
     and coalesce(member.aprobado, true)
    where (
      select count(*)
      from public.profiles as same_name
      where lower(trim(coalesce(same_name.nombre, ''))) = lower(trim(author.name))
        and coalesce(same_name.aprobado, true)
    ) = 1
  ) as recipients;

  select coalesce(array_agg(author.name order by author.name), array[]::text[])
    into unmatched_names
  from unnest(author_names) as author(name)
  where (
    select count(*)
    from public.profiles as member
    where lower(trim(coalesce(member.nombre, ''))) = lower(trim(author.name))
      and coalesce(member.aprobado, true)
  ) <> 1;

  with recipients as (
    select distinct member.id, member.nombre
    from unnest(author_names) as author(name)
    join public.profiles as member
      on lower(trim(coalesce(member.nombre, ''))) = lower(trim(author.name))
     and coalesce(member.aprobado, true)
    where (
      select count(*)
      from public.profiles as same_name
      where lower(trim(coalesce(same_name.nombre, ''))) = lower(trim(author.name))
        and coalesce(same_name.aprobado, true)
    ) = 1
  ),
  inserted as (
    insert into public.participation_certificates (
      article_id,
      member_id,
      participant_name,
      article_title,
      project,
      mentor_name,
      coordinator_name,
      journal,
      doi,
      publication_date,
      issued_by
    )
    select
      target_article_id,
      recipient.id,
      recipient.nombre,
      trim(article_data->>'t'),
      coalesce(nullif(trim(article_data->>'esp'), ''), 'Proyecto sin especialidad'),
      mentor_name,
      coordinator_name,
      coalesce(nullif(trim(article_data->>'j'), ''), 'Revista por definir'),
      case
        when trim(coalesce(article_data->>'doi', '')) ~* '^(https?://(dx[.])?doi[.]org/)?10[.]5555/.*$' then ''
        when trim(coalesce(article_data->>'doi', '')) ~* '^(https?://(dx[.])?doi[.]org/)?10[.][0-9]{4,9}/[^[:space:]]+$'
          then regexp_replace(trim(article_data->>'doi'), '^https?://(dx[.])?doi[.]org/', '', 'i')
        else ''
      end,
      publication_day,
      auth.uid()
    from recipients as recipient
    on conflict (article_id, member_id) do nothing
    returning 1
  )
  select count(*)::integer
    into issued_count
  from inserted;

  return jsonb_build_object(
    'issued', issued_count,
    'already_issued', recipient_count - issued_count,
    'unmatched_names', to_jsonb(unmatched_names)
  );
end;
$$;

drop function if exists public.portal_member_certificates();

create function public.portal_member_certificates()
returns table (
  certificate_id uuid,
  participant_name text,
  article_title text,
  project text,
  mentor_name text,
  coordinator_name text,
  journal text,
  doi text,
  publication_date date,
  issued_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    certificate.id,
    certificate.participant_name,
    certificate.article_title,
    certificate.project,
    certificate.mentor_name,
    certificate.coordinator_name,
    certificate.journal,
    certificate.doi,
    certificate.publication_date,
    certificate.issued_at
  from public.participation_certificates as certificate
  where certificate.member_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as member
      where member.id = (select auth.uid())
        and coalesce(member.aprobado, true)
    )
  order by certificate.issued_at desc, certificate.article_title;
$$;

revoke all on function public.issue_participation_certificates(bigint) from public, anon;
revoke all on function public.portal_member_certificates() from public, anon;
grant execute on function public.issue_participation_certificates(bigint) to authenticated;
grant execute on function public.portal_member_certificates() to authenticated;
