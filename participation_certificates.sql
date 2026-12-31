-- Apply after database_unificado.sql creates profiles and panel_articulos.
-- Certificates are issued once per published manuscript and member account.

create table if not exists public.member_certificate_signatures (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  signature_data text not null check (
    length(signature_data) <= 200000
    and signature_data ~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$'
  ),
  updated_at timestamptz not null default now()
);

alter table public.member_certificate_signatures enable row level security;
revoke all on public.member_certificate_signatures from public, anon, authenticated;

create or replace function public.get_my_certificate_signature()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select signature.signature_data
  from public.member_certificate_signatures as signature
  where signature.member_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as member
      where member.id = (select auth.uid())
        and member.rol in ('mentor', 'especialidad')
        and coalesce(member.aprobado, true)
    );
$$;

create or replace function public.save_my_certificate_signature(p_signature_data text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para guardar tu firma.';
  end if;

  if not exists (
    select 1
    from public.profiles as member
    where member.id = auth.uid()
      and member.rol in ('mentor', 'especialidad')
      and coalesce(member.aprobado, true)
  ) then
    raise exception 'Solo mentores y coordinadores de especialidad aprobados pueden guardar su firma.';
  end if;

  if p_signature_data is null
     or length(p_signature_data) > 200000
     or p_signature_data !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'La firma debe ser una imagen PNG válida de hasta 200 KB.';
  end if;

  insert into public.member_certificate_signatures (member_id, signature_data, updated_at)
  values (auth.uid(), p_signature_data, now())
  on conflict (member_id) do update
    set signature_data = excluded.signature_data,
        updated_at = excluded.updated_at;
end;
$$;

create or replace function public.delete_my_certificate_signature()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para eliminar tu firma.';
  end if;

  if not exists (
    select 1
    from public.profiles as member
    where member.id = auth.uid()
      and member.rol in ('mentor', 'especialidad')
      and coalesce(member.aprobado, true)
  ) then
    raise exception 'Solo mentores y coordinadores de especialidad aprobados pueden eliminar su firma.';
  end if;

  delete from public.member_certificate_signatures
  where member_id = auth.uid();
end;
$$;

revoke all on function public.get_my_certificate_signature() from public, anon;
revoke all on function public.save_my_certificate_signature(text) from public, anon;
revoke all on function public.delete_my_certificate_signature() from public, anon;
grant execute on function public.get_my_certificate_signature() to authenticated;
grant execute on function public.save_my_certificate_signature(text) to authenticated;
grant execute on function public.delete_my_certificate_signature() to authenticated;

create table if not exists public.participation_certificates (
  id uuid primary key default gen_random_uuid(),
  article_id bigint not null references public.panel_articulos(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  participant_name text not null,
  article_title text not null,
  project text not null default '',
  mentor_profile_id uuid references public.profiles(id) on delete set null,
  mentor_name text,
  coordinator_profile_id uuid references public.profiles(id) on delete set null,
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
  add column if not exists mentor_profile_id uuid references public.profiles(id) on delete set null;
alter table public.participation_certificates
  add column if not exists coordinator_profile_id uuid references public.profiles(id) on delete set null;
alter table public.participation_certificates
  add column if not exists coordinator_name text;

create index if not exists participation_certificates_member_issued_idx
  on public.participation_certificates (member_id, issued_at desc);

alter table public.participation_certificates enable row level security;
revoke all on public.participation_certificates from public, anon, authenticated;

update public.participation_certificates as certificate
set mentor_profile_id = signatory.id
from public.panel_articulos as article, public.profiles as signatory
where article.id = certificate.article_id
  and signatory.rol = 'mentor'
  and coalesce(signatory.aprobado, true)
  and nullif(trim(signatory.nombre), '') is not null
  and lower(trim(signatory.nombre)) = lower(trim(coalesce(certificate.mentor_name, '')))
  and lower(trim(coalesce(signatory.especialidad, ''))) =
      lower(trim(coalesce(article.data->>'esp', '')))
  and certificate.mentor_profile_id is null
  and exists (
    select 1
    from jsonb_array_elements_text(
      case
        when jsonb_typeof(article.data->'au') = 'array' then article.data->'au'
        else '[]'::jsonb
      end
    ) as author(name)
    where lower(trim(author.name)) = lower(trim(signatory.nombre))
  );

update public.participation_certificates as certificate
set coordinator_profile_id = signatory.id
from public.panel_articulos as article, public.profiles as signatory
where article.id = certificate.article_id
  and signatory.rol = 'especialidad'
  and coalesce(signatory.aprobado, true)
  and nullif(trim(signatory.nombre), '') is not null
  and lower(trim(signatory.nombre)) = lower(trim(coalesce(certificate.coordinator_name, '')))
  and lower(trim(coalesce(signatory.especialidad, ''))) =
      lower(trim(coalesce(article.data->>'esp', '')))
  and certificate.coordinator_profile_id is null
  and (
    select count(*)
    from public.profiles as candidate
    where candidate.rol = 'especialidad'
      and coalesce(candidate.aprobado, true)
      and nullif(trim(candidate.nombre), '') is not null
      and lower(trim(coalesce(candidate.especialidad, ''))) =
          lower(trim(coalesce(article.data->>'esp', '')))
  ) = 1;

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
  assigned_mentor_id uuid;
  assigned_mentor_name text;
  assigned_coordinator_id uuid;
  assigned_coordinator_name text;
  recipient_count integer := 0;
  issued_count integer := 0;
  updated_count integer := 0;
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

  select signatory.id, nullif(trim(signatory.nombre), '')
    into assigned_mentor_id, assigned_mentor_name
  from public.profiles as signatory
  join unnest(author_names) as author(name)
    on lower(trim(coalesce(author.name, ''))) =
       lower(trim(coalesce(signatory.nombre, '')))
  where signatory.rol = 'mentor'
    and nullif(trim(article_data->>'esp'), '') is not null
    and coalesce(signatory.aprobado, true)
    and lower(trim(coalesce(signatory.especialidad, ''))) =
        lower(trim(coalesce(article_data->>'esp', '')))
  order by signatory.nombre
  limit 1;

  select
    case when count(*) = 1 then (array_agg(signatory.id))[1] end,
    case when count(*) = 1 then min(nullif(trim(signatory.nombre), '')) end
    into assigned_coordinator_id, assigned_coordinator_name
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
      mentor_profile_id,
      mentor_name,
      coordinator_profile_id,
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
      assigned_mentor_id,
      assigned_mentor_name,
      assigned_coordinator_id,
      assigned_coordinator_name,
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

  update public.participation_certificates as certificate
  set mentor_profile_id = assigned_mentor_id,
      mentor_name = assigned_mentor_name,
      coordinator_profile_id = assigned_coordinator_id,
      coordinator_name = assigned_coordinator_name
  where certificate.article_id = target_article_id
    and certificate.member_id in (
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
    )
    and (
      certificate.mentor_profile_id is distinct from assigned_mentor_id
      or certificate.mentor_name is distinct from assigned_mentor_name
      or certificate.coordinator_profile_id is distinct from assigned_coordinator_id
      or certificate.coordinator_name is distinct from assigned_coordinator_name
    );
  get diagnostics updated_count = row_count;

  return jsonb_build_object(
    'issued', issued_count,
    'already_issued', recipient_count - issued_count,
    'updated_existing', updated_count,
    'unmatched_names', to_jsonb(unmatched_names),
    'mentor_assigned', assigned_mentor_id is not null,
    'coordinator_assigned', assigned_coordinator_id is not null,
    'mentor_signature_saved', assigned_mentor_id is not null and exists (
      select 1
      from public.member_certificate_signatures as signature
      where signature.member_id = assigned_mentor_id
    ),
    'coordinator_signature_saved', assigned_coordinator_id is not null and exists (
      select 1
      from public.member_certificate_signatures as signature
      where signature.member_id = assigned_coordinator_id
    )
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

create or replace function public.portal_member_certificate(target_certificate_id uuid)
returns table (
  certificate_id uuid,
  participant_name text,
  article_title text,
  project text,
  mentor_name text,
  mentor_signature text,
  coordinator_name text,
  coordinator_signature text,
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
    mentor_signature.signature_data,
    certificate.coordinator_name,
    coordinator_signature.signature_data,
    certificate.journal,
    certificate.doi,
    certificate.publication_date,
    certificate.issued_at
  from public.participation_certificates as certificate
  left join public.member_certificate_signatures as mentor_signature
    on mentor_signature.member_id = certificate.mentor_profile_id
  left join public.member_certificate_signatures as coordinator_signature
    on coordinator_signature.member_id = certificate.coordinator_profile_id
  where certificate.id = target_certificate_id
    and certificate.member_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as member
      where member.id = (select auth.uid())
        and coalesce(member.aprobado, true)
    );
$$;

revoke all on function public.issue_participation_certificates(bigint) from public, anon;
revoke all on function public.portal_member_certificates() from public, anon;
revoke all on function public.portal_member_certificate(uuid) from public, anon;
grant execute on function public.issue_participation_certificates(bigint) to authenticated;
grant execute on function public.portal_member_certificates() to authenticated;
grant execute on function public.portal_member_certificate(uuid) to authenticated;

notify pgrst, 'reload schema';
