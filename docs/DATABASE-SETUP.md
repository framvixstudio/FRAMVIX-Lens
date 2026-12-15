# FRAMVIX Lens — Database and Client Portal Setup

## Do not reuse the FRAMVIX website project

FRAMVIX Lens needs its own Supabase project. The connected FRAMVIX Studio account currently exposes an existing project named \`framvix-production\`; that is the public website's project and must not be used for Lens.

The only Supabase organization currently visible in the FRAMVIX Studio connection is **FRAMVIX Studio**. A new project should be created there only after the owner confirms the organization and the quoted creation cost.

## What the database will store

### Public studio tables (authenticated studio owner only)
- \`studio_profiles\`: studio account metadata.
- \`events\`: event details, client information, gallery settings, event status and cover image.
- \`media_assets\`: file metadata and private object references (not the file bytes).
- \`client_selections\`: photographs selected by the client for final delivery.
- \`client_favorites\`: photographs favourited by the client.
- \`audit_events\`: important studio-side actions.

### Private schema (server-side only)
- \`private.gallery_access_tokens\`: SHA-256 digests of client and guest bearer tokens, event scope, expiry and revocation state.
- \`private.guest_search_consents\`: event-specific consent version and timestamp; no selfie is stored.

The first schema draft is at \`supabase/schema-draft.sql\`. It is a reviewable schema draft, not yet a CLI-generated migration and has not been applied to any project.

## Event URL model

Each event can have two different links:

- Client: \`/g/<event-slug>/<random-token>\` — event gallery, favourites and final selections.
- Guest: \`/guest/<event-slug>/<random-token>\` — event-scoped CatEye discovery and permitted downloads.

The raw token is only returned when a link is created. Production stores its SHA-256 digest, never the original token. Revoke/rotate invalidates the previous token. Optional expiry can be added per event.

Client/guest routes must never query private tables directly. Token validation and media authorization go through server-side Edge Functions.

## Media storage

Use private buckets; do not make event originals public. The draft defines:

- \`lens-originals\`: private original photo/video objects.
- \`lens-previews\`: private, optimized gallery previews.

Full-resolution originals are stored in the FRAMVIX-owned Google Drive account. OAuth refresh tokens remain server-side only. Supabase stores private, optimized gallery previews in `lens-previews`; its object paths begin with the authenticated owner UUID and include event/media IDs. Client and guest pages receive short-lived signed preview URLs only after server-side token validation. The `storage_provider` field keeps the media model flexible if an alternative originals provider is needed later.

## Edge Functions required before real online sharing

1. \`create-gallery-link\`: authenticated studio owner creates/rotates/revokes a client or guest link. Generates random token, stores only SHA-256 hash, returns raw token once.
2. \`resolve-gallery\`: public bearer token is verified, expiry/revocation checked, then safe event metadata and short-lived signed media URLs are returned.
3. \`update-client-selection\`: validates client token and event scope before adding/removing a photo selection or favourite.
4. \`guest-photo-search\`: validates guest link and affirmative consent, performs event-scoped search, applies rate limits, and returns possible matches only.

The Edge Functions use the service-role/secret key only on the server. It must never be put in \`VITE_*\` variables or browser code.

## Frontend environment values

Once the new Lens project is created, the frontend will need:

~~~env
VITE_SUPABASE_URL=https://YOUR_LENS_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
VITE_APP_URL=http://localhost:5173
~~~

Use the project's publishable key (or legacy anon key if that project still exposes it). Never supply the service-role/secret key. Put local values in \`.env.local\`; do not commit that file.

## Owner setup checklist

- [ ] Confirm creating a separate project in the FRAMVIX Studio Supabase organization.
- [ ] Create the new project in the Mumbai region (\`ap-south-1\`).
- [ ] Obtain the project URL and publishable key.
- [ ] Set up the first owner login (email/password or email OTP).
- [ ] Apply the reviewed schema as a CLI-generated migration.
- [ ] Confirm RLS and Storage policies with test queries/advisors.
- [ ] Deploy the token and media Edge Functions.
- [ ] Add \`lens.framvix.in\` DNS/custom domain after the hosted app is ready.
- [ ] Test from a second browser/device before sending real client links.

## Important local-preview limitation

The current \`/g/:token\` and \`/guest/:token\` routes use the browser's IndexedDB. They are useful for testing the page design and selection interactions in the same browser profile only. They do not yet share media over the internet or across devices. Production links become real only after the separate Lens backend, private media storage and Edge Functions are connected.

## Current Supabase platform considerations

- New public-schema tables are no longer automatically exposed through the Data API on newer Supabase projects; schema grants must be explicit. This draft grants authenticated studio access and intentionally does not grant \`anon\` direct access.
- RLS is enabled on all public and private application tables.
- Private Storage objects require RLS or time-limited signed URLs; never use a public bucket for private client event photographs.
