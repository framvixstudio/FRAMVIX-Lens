-- Edge Functions use the Supabase service role to authorize and read
-- Drive-backed gallery metadata. Keep these grants read-only and restricted
-- to service_role; anon/authenticated must continue using the public RPCs.
grant select on table
  public.events,
  public.media_assets,
  public.event_folders,
  public.client_selections,
  public.client_favorites
to service_role;
