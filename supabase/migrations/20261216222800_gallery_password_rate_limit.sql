-- Rate-limit password attempts per hashed client address and gallery token.
create table if not exists private.gallery_access_password_attempts (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  client_hash text not null check (client_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  attempt_count integer not null default 1 check (attempt_count between 1 and 10000),
  unique (token_id, client_hash)
);

create index if not exists gallery_access_password_attempts_window_idx
  on private.gallery_access_password_attempts (window_started_at);

alter table private.gallery_access_password_attempts enable row level security;
revoke all on table private.gallery_access_password_attempts from anon, authenticated, service_role;

create or replace function public.lens_consume_gallery_password_attempt(
  p_token_hash text,
  p_client_hash text,
  p_max_attempts integer default 10,
  p_window_seconds integer default 900
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_token_id uuid;
  v_attempt_count integer;
  v_window_expired boolean;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$'
     or p_client_hash !~ '^[0-9a-f]{64}$'
     or p_max_attempts not between 1 and 25
     or p_window_seconds not between 60 and 3600 then
    raise exception using errcode = '22023', message = 'Invalid gallery password rate-limit request.';
  end if;

  select t.id into v_token_id
  from private.gallery_access_tokens t
  where t.token_hash = p_token_hash
    and t.password_hash is not null
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
  limit 1;

  if v_token_id is null then
    return false;
  end if;

  insert into private.gallery_access_password_attempts (token_id, client_hash, window_started_at, attempt_count)
  values (v_token_id, p_client_hash, now(), 1)
  on conflict (token_id, client_hash) do update
    set window_started_at = case
          when private.gallery_access_password_attempts.window_started_at
            + make_interval(secs => p_window_seconds) <= now()
          then now()
          else private.gallery_access_password_attempts.window_started_at
        end,
        attempt_count = case
          when private.gallery_access_password_attempts.window_started_at
            + make_interval(secs => p_window_seconds) <= now()
          then 1
          else private.gallery_access_password_attempts.attempt_count + 1
        end
  returning attempt_count into v_attempt_count;

  return v_attempt_count <= p_max_attempts;
end;
$$;

revoke all on function public.lens_consume_gallery_password_attempt(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.lens_consume_gallery_password_attempt(text, text, integer, integer) to service_role;
