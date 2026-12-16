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


### Pending Drive-native migrations (feature branch)

These files are committed but not yet applied to production:

1. `20261216050000_drive_native_gallery_and_watermark.sql`
2. `20261216050001_drive_native_guest_search.sql`
3. `20261216050002_drive_media_access_rpc.sql`
4. `20261216050003_drive_native_delivery_actions.sql`

They add only private metadata/Vault references and new RPCs; they do not create or upload media objects. The new `gallery-access-drive` endpoint calls the new `lens_search_guest_faces_drive_native` RPC, leaving the original guest-search RPC intact.

### Application tables

| Table | Purpose |
|---|---|
| studio_profiles | Studio identity, brand and contact details |
| team_members | Owner-invited studio roles |
| events | Event details, publishing, settings, design and gallery counts |
| event_folders | Event albums/folders |
| media_assets | Photo/video metadata and Google Drive file IDs |
| guest_profiles | Guest contact details |
| event_guest_access | Per-event guest permissions |
| client_selections | Shortlist/final choices |
| guest_favorites | Guest favourites |
| media_jobs | Metadata, import and AI-index job records |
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

Current implementation limits:
- Original photos/videos and gallery previews are sourced from Google Drive. Supabase Storage is not used for media bytes. The studio IndexedDB cache is populated by explicit Drive import/sync.
- The currently deployed `gallery-access` v3 endpoint remains in place for the already-deployed frontend. The feature branch adds a separate `gallery-access-drive` endpoint plus `drive-media` and `drive-connect`; these new functions are not yet deployed to production.
- The feature branch adds Vault-backed Google OAuth refresh-token storage and private Drive media proxying. The four Drive-native migrations are pending; do not mark them applied until they have been pushed to the dedicated Lens project.
- Video thumbnails can be fetched from Drive, but playable/adaptive video streaming remains unimplemented.
- Selected-folder guest access is still disabled until server-side folder permissions are completed.
- WhatsApp, paid photo sales and background Drive watching remain separate work.

Older local event IDs created before the UUID change cannot be automatically synced until migrated. New events use UUID IDs and are compatible with the cloud event schema.

## 5. Media storage architecture

Drive-native architecture:

- **Google Drive:** original photos/videos, files used for gallery thumbnails/previews and uploaded transparent watermark logos. Drive is the media source of truth.
- **Browser IndexedDB:** working copies used by studio tools after an explicit Drive import/sync. It is not the archive of record.
- **Supabase Auth/Postgres:** event/media metadata, Drive file IDs, folders, access tokens (SHA-256 digests), permissions, selections, favorites, consent, activity and face-index metadata.
- **Supabase Vault:** encrypted Google Drive OAuth refresh token. The private `drive_connections` table stores only the Vault secret UUID and connection metadata.
- **Supabase Storage:** no image, video, thumbnail or watermark-logo bytes are written. The legacy `lens-previews` bucket is unused by the new Drive-native gallery.

Client/guest gallery pages call the additive `gallery-access-drive` endpoint to resolve permission-scoped media IDs. The `drive-media` endpoint checks the share token/guest session or signed-in studio owner/team membership, refreshes the Drive access token and streams the file. Raw Drive URLs and refresh tokens are not returned to the browser.

The production audit on 16 Dec 2026 found 383 Drive-backed media rows, zero rows with preview/thumbnail paths and zero objects in `lens-previews`. No preview backfill is required or desired.


## 6. Production Edge Functions and rollout status

The deployed `gallery-access` Edge Function v3 remains the compatibility endpoint for the currently deployed frontend. The feature branch adds three new Edge Functions: `gallery-access-drive` (Drive metadata + client/guest actions), `drive-media` (permission-checked Google Drive proxy) and `drive-connect` (server-side Google OAuth callback). The legacy endpoint is retained so the existing Vercel frontend is not broken by a backend-only rollout.

**Production backend status at the time this document was updated:** the original six migrations remain applied and `gallery-access` v3 remains ACTIVE. The four new Drive-native migrations and additive Edge Functions are present on the feature branch but have not been applied/deployed here. After review, push the migrations and deploy the three additive functions using the steps in [GOOGLE-DRIVE.md](GOOGLE-DRIVE.md). The Vercel frontend should remain unchanged until the new local build has passed browser QA.

Remaining work:

1. Apply the four Drive-native migrations to the dedicated Lens project and deploy the additive Edge Functions after CI passes.
2. Configure the Google OAuth server secrets, authorize the studio account and test encrypted refresh-token storage.
3. Run [local end-to-end smoke tests](LOCAL-TESTING.md) for Drive import/upload, client/guest photos, CatEye, logo watermark and quality-controlled downloads.
4. Build playable/adaptive video streaming while keeping video originals in Google Drive.
5. Implement selected-folder guest permissions with server-side folder authorization.
6. Add durable media jobs, checksum verification, background retry and retention policy.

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
