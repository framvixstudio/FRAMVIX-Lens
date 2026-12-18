-- The watermark media and gallery Edge Functions read these two columns
-- when resolving a studio-wide watermark. Keep this server-only and narrow:
-- anonymous users receive no access, and authenticated owner policies remain
-- unchanged.
grant select (owner_id, brand_settings)
on table public.studio_profiles
to service_role;
