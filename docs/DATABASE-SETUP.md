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

All six migrations have been applied successfully to the new Lens project and verified in Supabase migration history:

1. supabase/migrations/20261215213152_initial_lens_schema.sql
2. supabase/migrations/20261215213351_harden_rls_and_api.sql
3. supabase/migrations/20261216034253_secure_gallery_access.sql
4. supabase/migrations/20261216040000_guest_cateye_and_client_actions.sql (version 20261216042020)
5. supabase/migrations/20261216043000_foreign_key_indexes.sql (version 20261216042510)
6. supabase/migrations/20261216044000_latest_guest_search_session.sql (version 20261216042807)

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
| private.event_face_index_consents | Studio notice/consent acknowledgement before face-index sync |
| private.guest_search_attempts | Per-session and per-guest search rate limits |
| private.guest_face_search_matches | Short-lived match list used to constrain guest favourites/downloads |

All application tables in the applied schema have RLS enabled. The guest/CatEye/client-actions migration added a studio-only `client_favorites` table and private consent, rate-limit and match-session tables. RPCs for public/client/guest actions are revoked from `anon` and `authenticated`; only the service role used inside the Edge Function can execute them. Studio viewers have read-only access; editor, photographer and admin roles can manage event data. Team administration remains owner-controlled.

Supabase security audit currently reports the Auth leaked-password protection setting disabled; enable it in Authentication settings. Performance audit's 42 uncovered foreign-key index findings are resolved by migration `20261216042510_foreign_key_indexes`. The remaining 57 unused-index notices are informational on a low-traffic project and should be reviewed after real workload data accumulates. Private schemas intentionally have RLS enabled and no user policies; all private RPCs are service-role only.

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

Remaining limitations:
- Original photos/videos are stored in Google Drive; IndexedDB holds a local working cache. New Drive uploads and imports generate private JPEG photo previews and thumbnails in the non-public `lens-previews` bucket. Older Drive originals need to be imported into the current browser and backfilled using Event Studio → Photos & Folders → Sync gallery previews.
- The deployed `gallery-access` v3 function supports client/guest bearer links, individual guest sessions, event-scoped consent, server-side CatEye search/rate limits, client selection/favourites, guest favourites/downloads and studio activity sync.
- Video assets currently receive a private JPEG poster only; playable video previews, transcoding, streaming and adaptive delivery remain unimplemented.
- Cover-image media ID mapping and some cross-device media metadata fields remain incomplete.
- Selected-folder guest access is intentionally disabled until server-side folder permissions are implemented.
- WhatsApp, paid photo sales, background Drive watching and a server-side Google OAuth refresh-token vault are not implemented.

Older local event IDs created before the UUID change cannot be automatically synced until migrated. New events use UUID IDs and are compatible with the cloud event schema.

## 5. Media storage architecture

Current architecture:
- Original photos/videos: the event-specific Google Drive folder. IndexedDB is a working cache for the browser that imported/uploaded them.
- Compressed photo previews (max 1920px JPEG) and 520px thumbnails: private Supabase Storage bucket `lens-previews`; these are derivatives only, not the original files. Videos have a private still-frame poster, not a playable stream.
- Metadata and Drive references: `public.media_assets`, scoped by event and owner.
- Studio devices hydrate private previews through authenticated Storage. Client and guest links resolve only private preview objects with 5-minute signed URLs; raw Drive URLs are never returned.
- The Event Studio can repair missing derivatives from Drive originals currently imported into that browser. It does not run background Drive downloads.

Next stage:
- Complete client/guest end-to-end smoke tests in a second browser and mobile browser.
- Generate secure preview derivatives for Drive-only photos and videos, while keeping original media in Drive.
- Durable upload queue, retry, checksum validation and retention workflow.

The private lens-previews bucket is non-public, limited to 20 MiB per object, and allows JPEG/PNG/WebP/AVIF. The current browser uploader emits compressed JPEG previews and thumbnails. Videos remain local.

Drive OAuth refresh tokens and the Supabase service-role key must remain server-side. Do not store originals using permanently public Drive URLs.

## 6. Production Edge Functions and rollout status

The deployed `gallery-access` Edge Function currently supports authenticated owner/admin client-link creation/revocation, hashed token resolution and signed private client previews. The raw event token is returned at creation and kept in the studio browser's local workspace; Postgres stores only SHA-256. The branch `feature/guest-cateye-selections` extends this same function with guest registration/individual tokens, event-scoped consent, server-side event-only CatEye search, rate limiting, guest favourites/downloads, client selections/favourites, studio activity sync and studio face-index consent.

**Production backend status:** all six migrations are applied, the generated database types are current, and `gallery-access` Edge Function v3 is ACTIVE. The function's platform JWT gate is disabled so `@supabase/server` validates user JWT and publishable-key calls inside the handler. Studio create/index actions require a verified signed-in user; public client/guest actions require the Lens publishable key and valid bearer token. New Drive uploads/Drive-folder imports can create private photo derivatives, and the frontend exposes a manual repair action for already-imported files. Existing local preview tokens are not secure tokens and must be replaced from Share Access before use. Second-browser/mobile QA and a privacy/security review remain mandatory before real event delivery.

Remaining work:

1. Run the [local end-to-end smoke test](LOCAL-TESTING.md) for original uploads, private derivatives, client links, guest consent/CatEye, downloads and revocation.
2. Import older Drive originals into the local browser and run the preview repair action for any media missing derivatives.
3. Build playable video previews/streaming while keeping original media in Google Drive.
4. Add selected-folder guest access only after per-folder authorization is implemented server-side.
5. Add durable media jobs, checksum verification, background retry and retention policy.

Never trust owner_id, event_id or guest_access_id submitted by a browser without deriving them from the authenticated studio user or verified bearer token.

## 7. Local development

~~~bash
npm install
npm run dev
~~~

Open http://localhost:5173.

The studio route requires Supabase sign-in when configured. Secure client and guest links resolve through the deployed Edge Function v3. Guest registration creates an individual token; CatEye search requires recorded studio notice acknowledgement and guest opt-in. Drive-backed public delivery uses private derivatives, not raw Drive URLs.

## 8. Security validation

After schema changes, run Supabase project issues/advisors and review RLS policies. Test at least:
- Owner can create and manage events.
- An invited editor can manage only its studio's events.
- A viewer can read but cannot write.
- A user from another studio cannot read or modify the first studio's rows.
- An unauthenticated caller cannot use the application tables.
- Private Storage cannot be read by arbitrary public/anon callers.
- Invalid, expired, revoked and unpublished client links must be rejected by the Edge Function.
- Guest registration and consent APIs are deployed; verify each guest receives an individual token and blocked/expired/revoked links fail closed in a second browser.
- Confirm studio notice/consent is recorded before face descriptors can be indexed; withdraw consent and verify descriptors and recent match favourites are deleted.
- Confirm the guest search selfie file is never uploaded or retained; only one 128-dimension descriptor is sent transiently for event-scoped matching.

Face embeddings are sensitive biometric-related data. Keep them event-scoped, record notice/consent, support opt-out/deletion and retention limits, and never treat matches as identity proof.
