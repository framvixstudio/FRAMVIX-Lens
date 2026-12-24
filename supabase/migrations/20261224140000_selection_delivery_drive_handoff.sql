-- Private, idempotent record for locked client-selection delivery folders.
create table if not exists public.selection_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  selection_hash text not null check (selection_hash ~ '^[a-f0-9]{64}$'),
  designer_email text not null,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  drive_folder_id text,
  drive_folder_url text,
  file_count integer not null default 0 check (file_count >= 0),
  manifest jsonb not null default '[]'::jsonb check (jsonb_typeof(manifest) = 'array'),
  share_permission_id text,
  shared_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, event_id, selection_hash)
);

create index if not exists selection_deliveries_event_created_idx
  on public.selection_deliveries (owner_id, event_id, created_at desc);

alter table public.selection_deliveries enable row level security;
-- No anon/authenticated policies: the authenticated Edge Function uses the service role
-- after checking the caller's active owner/admin/editor membership and the event lock.
revoke all on table public.selection_deliveries from anon, authenticated;
grant all on table public.selection_deliveries to service_role;

comment on table public.selection_deliveries is
  'Idempotent Drive handoff manifest for locked client photo selections; service-role Edge Function only.';
