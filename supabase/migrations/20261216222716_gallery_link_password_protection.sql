-- Secure optional password gates for client and guest gallery links.
alter table private.gallery_access_tokens
  add column if not exists password_salt text,
  add column if not exists password_hash text,
  add column if not exists password_iterations integer;

alter table private.gallery_access_tokens
  drop constraint if exists gallery_access_tokens_password_fields_check;

alter table private.gallery_access_tokens
  add constraint gallery_access_tokens_password_fields_check
  check (
    (password_salt is null and password_hash is null and password_iterations is null)
    or (
      password_salt ~ '^[0-9a-f]{32}$'
      and password_hash ~ '^[0-9a-f]{64}$'
      and password_iterations between 100000 and 300000
    )
  );

create table if not exists private.gallery_access_password_sessions (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  session_hash text not null check (session_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  unique (token_id, session_hash)
);

create index if not exists gallery_access_password_sessions_active_idx
  on private.gallery_access_password_sessions (token_id, expires_at)
  where revoked_at is null;

alter table private.gallery_access_password_sessions enable row level security;
revoke all on table private.gallery_access_password_sessions from anon, authenticated, service_role;

create or replace function public.lens_set_gallery_access_password(
  p_token_id uuid,
  p_actor_id uuid,
  p_password_salt text,
  p_password_hash text,
  p_password_iterations integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if p_password_salt !~ '^[0-9a-f]{32}$'
     or p_password_hash !~ '^[0-9a-f]{64}$'
     or p_password_iterations not between 100000 and 300000 then
    raise exception using errcode = '22023', message = 'Invalid gallery password proof.';
  end if;

  update private.gallery_access_tokens
  set password_salt = p_password_salt,
      password_hash = p_password_hash,
      password_iterations = p_password_iterations
  where id = p_token_id
    and created_by = p_actor_id
    and revoked_at is null;

  if not found then
    raise exception using errcode = '42501', message = 'The gallery link cannot be password-protected by this user.';
  end if;
end;
$$;

create or replace function public.lens_get_gallery_access_password(p_token_hash text)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'protected', t.password_hash is not null,
    'salt', t.password_salt,
    'hash', t.password_hash,
    'iterations', t.password_iterations
  )
  from private.gallery_access_tokens t
  where t.token_hash = p_token_hash
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
  limit 1;
$$;

create or replace function public.lens_issue_gallery_access_password_session(
  p_token_hash text,
  p_session_hash text,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_token_id uuid;
begin
  if p_session_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at <= now()
     or p_expires_at > now() + interval '8 hours' then
    raise exception using errcode = '22023', message = 'Invalid gallery password session.';
  end if;

  select t.id into v_token_id
  from private.gallery_access_tokens t
  where t.token_hash = p_token_hash
    and t.password_hash is not null
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
  limit 1;

  if v_token_id is null then
    raise exception using errcode = 'P0002', message = 'The protected gallery link is unavailable.';
  end if;

  insert into private.gallery_access_password_sessions (token_id, session_hash, expires_at)
  values (v_token_id, p_session_hash, p_expires_at)
  on conflict (token_id, session_hash)
  do update set expires_at = excluded.expires_at, revoked_at = null;

  return true;
end;
$$;

create or replace function public.lens_validate_gallery_access_password_session(
  p_token_hash text,
  p_session_hash text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from private.gallery_access_tokens t
    join private.gallery_access_password_sessions s on s.token_id = t.id
    where t.token_hash = p_token_hash
      and t.password_hash is not null
      and t.revoked_at is null
      and (t.expires_at is null or t.expires_at > now())
      and s.session_hash = p_session_hash
      and s.revoked_at is null
      and s.expires_at > now()
  );
$$;

create or replace function public.lens_copy_gallery_access_password(
  p_source_token_hash text,
  p_target_token_hash text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  update private.gallery_access_tokens target
  set password_salt = source.password_salt,
      password_hash = source.password_hash,
      password_iterations = source.password_iterations
  from private.gallery_access_tokens source
  where source.token_hash = p_source_token_hash
    and source.password_hash is not null
    and source.revoked_at is null
    and target.token_hash = p_target_token_hash
    and target.access_type = 'individual'
    and target.event_id = source.event_id
    and target.owner_id = source.owner_id
    and target.revoked_at is null;

  if not found then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.lens_copy_gallery_access_password_session(
  p_source_token_hash text,
  p_target_token_hash text,
  p_session_hash text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  insert into private.gallery_access_password_sessions (token_id, session_hash, expires_at)
  select target.id, session.session_hash, session.expires_at
  from private.gallery_access_tokens source
  join private.gallery_access_password_sessions session on session.token_id = source.id
  join private.gallery_access_tokens target
    on target.token_hash = p_target_token_hash
   and target.event_id = source.event_id
   and target.owner_id = source.owner_id
   and target.access_type = 'individual'
   and target.password_hash is not null
   and target.revoked_at is null
  where source.token_hash = p_source_token_hash
    and source.password_hash is not null
    and source.revoked_at is null
    and session.session_hash = p_session_hash
    and session.revoked_at is null
    and session.expires_at > now()
  on conflict (token_id, session_hash)
  do update set expires_at = excluded.expires_at, revoked_at = null;

  return found;
end;
$$;

revoke all on function public.lens_set_gallery_access_password(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.lens_get_gallery_access_password(text) from public, anon, authenticated;
revoke all on function public.lens_issue_gallery_access_password_session(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.lens_validate_gallery_access_password_session(text, text) from public, anon, authenticated;
revoke all on function public.lens_copy_gallery_access_password(text, text) from public, anon, authenticated;
revoke all on function public.lens_copy_gallery_access_password_session(text, text, text) from public, anon, authenticated;

grant execute on function public.lens_set_gallery_access_password(uuid, uuid, text, text, integer) to service_role;
grant execute on function public.lens_get_gallery_access_password(text) to service_role;
grant execute on function public.lens_issue_gallery_access_password_session(text, text, timestamptz) to service_role;
grant execute on function public.lens_validate_gallery_access_password_session(text, text) to service_role;
grant execute on function public.lens_copy_gallery_access_password(text, text) to service_role;
grant execute on function public.lens_copy_gallery_access_password_session(text, text, text) to service_role;
