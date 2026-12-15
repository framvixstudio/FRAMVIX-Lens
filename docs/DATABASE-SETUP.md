# FRAMVIX Lens — Database and Production Setup

## 1. Separate Supabase project only

FRAMVIX Lens must have its own Supabase project. The existing FRAMVIX website project framvix-production is not part of this app and must never receive Lens tables or migrations.

The currently connected Supabase organization is **FRAMVIX Studio**. The separate Lens project has not yet been created. The checked project-creation quote was **US$0/month for project creation**; this does not mean unlimited ongoing usage. Supabase free-plan quotas and storage/egress limits still apply.

Preferred region: Mumbai (ap-south-1).

## 2. Active migration

The complete first schema is:

supabase/migrations/20261216000100_initial_lens_schema.sql

The older supabase/schema-draft.sql is retained as a pointer to the migration. Review the migration before applying it to the new Lens project.

### Public tables

| Table | Purpose |
|---|---|
| studio_profiles | Studio identity, brand and contact details |
| team_members | Owner-invited studio roles |
| events | Event details, publishing, settings, design and gallery counts |
| event_folders | Event albums/folders |
| media_assets | Photo/video metadata and storage references |
| guest_profiles | Guest contact details |
| event_guest_access | Per-event guest permissions |
| client_selections | Shortlist/final choices |
| guest_favorites | Guest favourites |
| media_jobs | Upload, preview and AI-index jobs |
| activity_events | Studio event activity and audit trail |

### Private-schema tables

| Table | Purpose |
|---|---|
| private.gallery_access_tokens | SHA-256 token hashes, type, event scope, expiry and revoke state |
| private.guest_search_consents | Event-scoped guest consent version and timestamp |
| private.face_embeddings | Event-scoped biometric descriptors for server-side search |

The private schema is not granted to anon or authenticated. Edge Functions use server-side service credentials only.

## 3. Event link model

Each event can have separate links:

- Client: /g/<event-slug>/<random-token>
- Guest: /guest/<event-slug>/<random-token>

The production token must be random and high entropy. Only the SHA-256 digest is stored in Postgres. The raw token is returned once when the link is created. Revoke/rotate invalidates the previous token; optional expiry is supported by the token model.

Do not grant direct PostgREST table access to anon. All client/guest access goes through Edge Functions that validate token hash, event scope, publish status, expiry and revocation.

## 4. Media storage design

- **Originals:** private FRAMVIX-owned Google Drive folders.
- **Previews/thumbnails:** private Supabase Storage bucket lens-previews.
- **Metadata:** public.media_assets.
- **Access:** signed preview URLs issued only after token validation.

Drive OAuth refresh tokens and the Supabase service-role key must remain server-side. Never expose either in VITE frontend variables.

Suggested object path for a preview:

<owner_uuid>/<event_uuid>/<media_uuid>/preview.webp

Original RAW/JPEG/video content remains in Drive. A gallery view must not depend on a permanently public Drive link.

## 5. Required Edge Functions

1. create-gallery-link — authenticated owner/team admin creates, rotates and revokes client/guest links; generates random token and stores only its SHA-256 digest.
2. resolve-gallery — validates the bearer token, event publish state, expiry and revocation, then returns safe metadata and short-lived signed preview URLs.
3. register-guest — validates the guest event token and registration rules; records minimum required details and event-specific access.
4. update-client-selection — validates client token, event scope, selection phase/deadline/maximum count before saving shortlist or final choices.
5. update-guest-favorite — validates guest session/token and event scope before changing favourites.
6. guest-photo-search — validates guest token and recorded consent, rate-limits the request, searches only that event's face index and returns possible matches.
7. record-gallery-activity — records views, downloads and search activity after token validation.
8. create-media-upload / complete-media-upload — authorizes original upload to Drive and preview upload to private Storage; verifies checksum before marking media ready.

Edge Functions must not trust owner_id, event_id or guest_access_id supplied by the browser without deriving/validating them from the signed-in user or verified token.

## 6. First owner setup

1. Create a new Supabase project named framvix-lens inside the FRAMVIX Studio organization, Mumbai region.
2. Configure the first studio owner login.
3. Apply the migration using Supabase CLI after reviewing it.
4. Confirm RLS and Storage policies with Supabase advisors and test users.
5. Obtain the project URL and publishable key.
6. Add local environment variables in .env.local.
7. Deploy Edge Functions and server-side secrets.
8. Only then test client/guest URLs in a second browser/device.

## 7. Frontend environment

~~~env
VITE_SUPABASE_URL=https://YOUR_LENS_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
VITE_APP_URL=http://localhost:5173
~~~

Use the project's publishable key (or legacy anon key if that project still exposes it). Never add service-role/secret keys or Drive OAuth refresh tokens to the browser.

## 8. CLI migration steps

After the separate project exists and the Supabase CLI is linked to that project:

~~~bash
supabase login
supabase link --project-ref YOUR_LENS_PROJECT_REF
supabase db push
~~~

Before applying this migration to a real project, inspect the SQL and run a dry-run/CI database test. The migration has not been applied anywhere yet.

## 9. Current limitations

The existing client and guest pages still use local IndexedDB. They are a design and workflow preview, not internet-shareable galleries. A second phone/browser cannot read another browser's IndexedDB. Real online sharing needs the new project, Edge Functions and private preview delivery.

Face embeddings are sensitive biometric-related data. Keep them event-scoped, retain only as long as justified, record notice/consent, support opt-out/deletion and never treat matches as identity proof.
