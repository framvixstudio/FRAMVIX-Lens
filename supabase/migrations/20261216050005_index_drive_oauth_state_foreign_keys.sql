-- Index OAuth state foreign keys used for owner and actor cleanup/authorization checks.
create index if not exists drive_oauth_states_owner_id_idx
  on private.drive_oauth_states(owner_id);

create index if not exists drive_oauth_states_actor_id_idx
  on private.drive_oauth_states(actor_id);
