-- Keep internal consent, rate-limit and match tables inaccessible through client roles.
-- Trusted Edge Functions use service_role and SECURITY DEFINER RPCs; no client policies are required.
alter table private.event_face_index_consents enable row level security;
alter table private.guest_search_attempts enable row level security;
alter table private.guest_face_search_matches enable row level security;

revoke all on private.event_face_index_consents from public, anon, authenticated;
revoke all on private.guest_search_attempts from public, anon, authenticated;
revoke all on private.guest_face_search_matches from public, anon, authenticated;
