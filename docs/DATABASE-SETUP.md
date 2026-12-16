# FRAMVIX Lens — Database and Production Setup

## 1. Dedicated Supabase project

The separate FRAMVIX Lens project is created and healthy.

- Organization: framvix-lens
- Project: FRAMVIX Lens
- Project ref: phxlwsiapmyyotvgnvrb
- Region: South Asia (Mumbai), ap-south-1
- Project URL: https://phxlwsiapmyyotvgnvrb.supabase.co
- Plan: Free

The FRAMVIX public website project framvix-production is separate and must never receive Lens migrations.

## 2. Applied migrations

Both migrations have been applied successfully to the new Lens project and verified in Supabase migration history:

1. supabase/migrations/20261215213152_initial_lens_schema.sql
2. supabase/migrations/20261215213351_harden_rls_and_api.sql
3. supabase/migrations/20261216034253_secure_gallery_access.sql

Use these exact timestamps in future CLI migration history. They match the version values recorded by Supabase.

### Application tables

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

All 14 application tables have RLS enabled. The helper functions used by RLS are in the non-exposed private schema. Studio viewers have read-only access; editor, photographer and admin roles can manage event data. Team administration remains owner-controlled.

The latest warning-level Supabase advisor check returned no findings. This is a useful check, not a replacement for end-to-end security testing.

## 3. Supabase Auth and frontend environment

The frontend now uses Supabase Auth email/password sign-in and first studio account creation. After sign-in it creates or updates the studio_profiles row for the authenticated owner.

Create .env.local from .env.example:

~~~powershell
Copy-Item .env.example .env.local
~~~

Set:

~~~env
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
~~~

Get the project's publishable key from Supabase Dashboard > Project Settings > API Keys. Never put a service-role/secret key, database password or Google OAuth refresh token into a VITE_* variable, source file, or Git commit.

If email confirmation is enabled in Supabase Auth, confirm the first owner email before signing in.

## 4. Current cloud persistence

Already connected:
- Supabase Auth session persistence and refresh.
- Studio owner profile.
- Event details and event settings.
- Event folders.
- Guest access/permission records.
- Event activity records.
- Generated TypeScript database types.

Still local-only / not production-ready:
- Original photo/video files and face descriptors. Compressed photo previews and thumbnails are in the private lens-previews bucket; video previews are not uploaded yet.
- Client favourites and final selections.
- Frontend share-link controls and gallery pages still use local browser state.
- Cover media file references and preview rendering.
- Guest selfie registration/search persistence.
- Public client/guest view/download analytics.
- Guest registration, individual guest-link resolution, consent persistence and server-side CatEye search.

Older local event IDs created before the UUID change cannot be automatically synced until migrated. New events use UUID IDs and are compatible with the cloud event schema.

## 5. Media storage architecture

Current first stage:
- Original photos/videos: local IndexedDB in the browser that performed the upload.
- Compressed photo previews (max 1920px) and 520px thumbnails: private Supabase Storage bucket lens-previews.
- Metadata: public.media_assets, with event/owner scoping and private object paths.
- Signed-in studio devices hydrate private previews using the authenticated Storage API; guest/client access is not enabled.

Next stage:
- Originals: private FRAMVIX-owned Google Drive folders.
- Guest/client preview delivery: short-lived signed URLs after server-side token validation.
- Durable upload queue, retry, checksum validation and retention workflow.

The private lens-previews bucket is non-public, limited to 20 MiB per object, and allows JPEG/PNG/WebP/AVIF. The current browser uploader emits compressed JPEG previews and thumbnails. Videos remain local.

Drive OAuth refresh tokens and the Supabase service-role key must remain server-side. Do not store originals using permanently public Drive URLs.

## 6. Production Edge Functions and rollout status

The deployed `gallery-access` Edge Function supports authenticated owner/admin client-link creation and revocation, hashed bearer-token resolution, and short-lived signed URLs for private client photo previews. The raw token is returned only at creation time and kept in the studio browser's local workspace; Postgres stores its SHA-256 digest. The Share Access UI now uses this endpoint for cloud-backed client events, and the Client Gallery resolves secure tokens across devices. Guest discovery is intentionally excluded from full-gallery delivery and remains local-only until registration, per-guest permissions, explicit consent and CatEye search APIs are implemented.

**Production backend status:** migration `20261216034253_secure_gallery_access` is applied to the Lens database and the `gallery-access` Edge Function is deployed (ACTIVE). The function's platform JWT gate is disabled so `@supabase/server` can validate both user JWT and publishable-key calls inside the handler. Studio create/revoke actions still require a verified signed-in user; public resolution requires the Lens publishable key plus a valid bearer token. The frontend Share Access and Client Gallery components now call this endpoint for cloud-backed client events. Existing local preview tokens are not valid secure tokens and must be replaced from Share Access before use. Cross-device QA and a privacy/security review remain mandatory before real client delivery.

Remaining production functions/workflows:

1. register-guest — validates guest event token and registration settings; records minimum required details and individual event access.
4. update-client-selection — validates token, event scope, selection phase/deadline/maximum count before saving shortlist or final choices.
5. update-guest-favorite — validates guest token and event scope.
6. guest-photo-search — validates guest token and consent; rate-limits the request; searches only that event's face index and returns possible matches.
7. record-gallery-activity — records views, downloads and search activity after token validation.
8. create-media-upload / complete-media-upload — authorizes original uploads to Drive and preview uploads to private Storage; verifies checksum before marking media ready.

Never trust owner_id, event_id or guest_access_id submitted by a browser without deriving them from the authenticated studio user or verified bearer token.

## 7. Local development

~~~bash
npm install
npm run dev
~~~

Open http://localhost:5173.

The studio route requires Supabase sign-in when the environment variables are configured. Client links with secure 43-character tokens resolve through the Edge Function and signed private previews. Legacy local tokens still resolve only in the browser profile that created them. Guest routes remain local preview only.

## 8. Security validation

After schema changes, run Supabase project issues/advisors and review RLS policies. Test at least:
- Owner can create and manage events.
- An invited editor can manage only its studio's events.
- A viewer can read but cannot write.
- A user from another studio cannot read or modify the first studio's rows.
- An unauthenticated caller cannot use the application tables.
- Private Storage cannot be read by arbitrary public/anon callers.
- Invalid, expired, revoked and unpublished client links must be rejected by the Edge Function.
- Guest routes must remain disabled for real delivery until registration, consent and per-guest permission APIs are deployed.

Face embeddings are sensitive biometric-related data. Keep them event-scoped, record notice/consent, support opt-out/deletion and retention limits, and never treat matches as identity proof.
