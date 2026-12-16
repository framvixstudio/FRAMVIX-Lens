# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a standalone photography studio workspace for FRAMVIX Studio. It is separate from the FRAMVIX public portfolio website and does not reuse that website's database or deployment.

## Current application

### Studio dashboard and event management
- Gallero-inspired All Galleries dashboard with totals, Ready/Completed/Uploading/In Selection filters, search, sorting, table and grid views.
- Event create/edit/search/status/update/delete.
- Multi-tab Event Studio: Basic Settings, Photos & Folders, Access Details, Cover Page & Themes, Face Search, Videos, Selections, Share QR & Links, Activity & Analytics, Watermark and Google Drive.
- Settings for publishing, selection maximum/deadline/lock, archive retention, download modes and guest registration policy.
- Guest registry with per-event roles and individual access flags.

### Client and guest gallery preview
- Client page at /g/:event-slug/:token with cover design, folders, photos/films, favourites, final selection and download controls.
- Guest discovery at /guest/:event-slug/:token with registration preview and event-scoped CatEye selfie matching.
- Separate client/guest share links, QR, pause/regenerate and preview controls.
- CatEye AI is experimental, event-scoped and requires guest opt-in. Matches are candidates, not identity verification.
- Event-level delivery watermark editor with text, position, opacity, size and colour controls.
- Google Drive source-folder connection with read-only OAuth, recursive new/changed file import and missing-source detection (local copies are retained).
- Google Picker parent-folder selection with automatic event-specific subfolder creation; new original photos/videos upload directly to Google Drive using `drive.file` and resumable chunks.

### Supabase connection
- Supabase Auth email/password sign-in and first studio account creation.
- Owner profile initialization on sign-in.
- Cloud persistence for event details/settings, event folders, guest permission records and event activity.
- Original photo/video files are uploaded to the event-specific Google Drive folder. Supabase stores event/settings and media metadata/Drive references plus compressed private JPEG preview derivatives and thumbnails for secure web gallery delivery; it does not store original photo/video files.
- Generated Supabase Database types in src/lib/database.types.ts.
- RLS-protected studio data and a private lens-previews Storage bucket.

### Deployment caveats and remaining work
- Original photos/videos are stored in event-specific Google Drive folders. IndexedDB keeps a browser working cache. Compressed private JPEG preview derivatives and thumbnails are stored in Supabase's non-public `lens-previews` bucket for secure gallery delivery; original photo/video files remain in Drive.
- Secure client and guest event links, individual guest tokens, consent-based CatEye, client selections/favourites, guest favourites/downloads and studio-side activity sync are deployed through `gallery-access` Edge Function v3.
- New Drive photo uploads and Drive-folder imports now generate a private max-1920px JPEG preview plus a 520px thumbnail. Original files remain in Google Drive; private derivatives are stored in the non-public `lens-previews` bucket. The Event Studio Photos tab has a **Sync gallery previews** action to repair missing derivatives from files already imported into the current browser.
- The production audit on 16 Dec 2026 found 383 existing Drive-backed photos without private previews. Those older files need to be imported into the local browser from Google Drive, then processed with **Sync gallery previews**. They are not automatically downloaded from Drive in the background.
- Videos currently get a private still-frame poster only; playable video previews/streaming and selected-folder guest sharing are not implemented yet.
- Some cover-image references and media-ID mapping still use local-only fields.
- Google Drive source imports are on-demand and detect changed/missing files without deleting local copies. New originals upload directly to the event-specific Drive folder. To restore another browser, reconnect the same Drive source and run manual sync. No background watcher, scheduled sync or server-side refresh-token vault exists yet.
- Complete the second-browser/mobile end-to-end smoke tests, biometric privacy review and CatEye threshold/accuracy calibration before sending real event links.
- Live Connect (Wi-Fi/FTP, USB/OTG and Android companion) is deferred.

## Database project

Dedicated Supabase project:
- Organization: framvix-lens
- Project: FRAMVIX Lens
- Project ref: phxlwsiapmyyotvgnvrb
- Region: Mumbai / ap-south-1
- URL: https://phxlwsiapmyyotvgnvrb.supabase.co

Do not use the FRAMVIX website's framvix-production project.

Applied migrations:
- supabase/migrations/20261215213152_initial_lens_schema.sql
- supabase/migrations/20261215213351_harden_rls_and_api.sql
- supabase/migrations/20261216034253_secure_gallery_access.sql
- supabase/migrations/20261216040000_guest_cateye_and_client_actions.sql (recorded by Supabase as version `20261216042020`)
- supabase/migrations/20261216043000_foreign_key_indexes.sql (recorded by Supabase as version `20261216042510`)
- supabase/migrations/20261216044000_latest_guest_search_session.sql (recorded by Supabase as version `20261216042807`)

All six migrations are recorded in the Lens database; the Drive preview pipeline required no schema migration. RLS is enabled on the application tables. Private RPCs are executable only by `service_role`. The current Supabase security advisor has one actionable warning: leaked-password protection is disabled; enable it in Authentication settings. Performance advisor's 42 uncovered foreign-key index findings are resolved by the applied migration; 57 unused-index INFO notices remain because the project has low traffic. Leaked-password protection remains a manual Supabase Auth setting.

## Local development

Requirements: Node.js 22+ and npm.

~~~bash
git clone https://github.com/framvixstudio/FRAMVIX-Lens.git
cd FRAMVIX-Lens
npm install
~~~

Create a local environment file from the template:

~~~powershell
Copy-Item .env.example .env.local
~~~

Set the following in .env.local:

~~~env
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
~~~

Get the project's publishable key from Supabase Dashboard > Project Settings > API Keys. Do not use a service-role/secret key or put any secret in a VITE_* variable. The Google OAuth Client ID and restricted Picker API key are public browser identifiers; never add a Google client secret. `VITE_GOOGLE_APP_ID` is the numeric Google Cloud project number. Follow [Google Drive setup](docs/GOOGLE-DRIVE.md) to enable Drive API + Picker API, restrict the API key and configure the OAuth origin. Keep .env.local out of Git.

Then run:

~~~bash
npm run dev
~~~

Open http://localhost:5173.

Preview routes:
- / — studio overview (requires sign-in when Supabase env vars are configured)
- /events — All Galleries
- /events/<event-id> — event workspace
- /g/<event-slug>/<token> — secure client gallery (43-character server-issued token); legacy local-preview tokens work only in their original browser profile
- /guest/<event-slug>/<token> — server-backed guest registration, individual access token, consent-based CatEye matching, favourites and permission-checked watermarked downloads
- /cateye — studio CatEye AI

Verification:

~~~bash
npm run lint
npm run build
~~~

## First studio account

1. Start the app with .env.local configured.
2. Choose Create owner account on the FRAMVIX Lens sign-in screen.
3. Register the studio email and password.
4. If Supabase email confirmation is enabled, confirm the email first.
5. Sign in. The app creates the FRAMVIX Studio profile for that authenticated owner.

The owner account is distinct from the GitHub organization and the FRAMVIX public website login.

## Security and privacy

- Never commit client photos, guest selfies, face embeddings, .env.local, service-role keys, Google OAuth refresh tokens or database passwords.
- The private schema holds hashed gallery tokens, guest search consent, studio face-index acknowledgements, rate-limit records and face embeddings. It is not exposed through the browser Data API.
- Client/guest writes are routed through `gallery-access`; database RPCs deny direct execution to `anon` and `authenticated` roles.
- Keep face embeddings event-scoped, record studio notice and guest opt-in, provide withdrawal/deletion, and do not treat matches as identity proof. Guest selfie files remain in the browser; only a transient descriptor is sent for matching.
- Before real client media/biometrics are used, complete second-browser/mobile QA and the privacy/security review. Make the GitHub repository private before storing production client data or biometric descriptors in it.
- Google Drive is the source of truth for original media. IndexedDB is only a local working cache, not a backup. Keep workspace ZIP backups for event settings and metadata until a tested cloud restore workflow is available.

See [docs/LOCAL-TESTING.md](docs/LOCAL-TESTING.md) for VS Code/localhost setup and the end-to-end smoke-test checklist. Also see [docs/DATABASE-SETUP.md](docs/DATABASE-SETUP.md), [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
