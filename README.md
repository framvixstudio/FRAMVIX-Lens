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
- Supabase stores event/settings and media metadata/Drive file references only. New photo/video bytes are not uploaded to Supabase Storage.
- Generated Supabase Database types in src/lib/database.types.ts.
- RLS-protected studio data and a private lens-previews Storage bucket.

### Still local-only
- Original photos/videos are stored in the event-specific Google Drive folder. IndexedDB keeps a local working copy/cache for previews and editing. Supabase stores metadata and Drive references only; it does not receive photo/video bytes.
- Client favourites and final selections remain local until token-validating Edge Functions are deployed.
- Cover-image references and some gallery metadata still have local-only fields pending full cloud media ID mapping.
- Client links now resolve through the deployed `gallery-access` Edge Function. Tokens are SHA-256 hashed in Postgres and private client photo previews are served through 5-minute signed URLs. The raw token stays in the studio browser's local workspace.
- Guest discovery remains a local preview only; guest registration, per-guest bearer access, server-side consent and CatEye search are not deployed.
- Only media with private `lens-previews` objects is currently delivered cross-device. Drive-only originals without a private preview, video previews, favourites and final selections are not yet included.
- Google Drive source imports are read-only and on-demand; they detect changed/missing source files without deleting local copies. New media uploads go directly to an event-specific Drive folder. To restore media in another browser, connect the same parent source folder and run a manual sync. OAuth tokens and upload session URLs stay in memory. No background watcher, scheduled sync or server-side refresh-token vault exists yet.
- Public signed URL delivery, gallery-token validation Edge Functions, background retry workers and video preview upload are not deployed.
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

Both migration versions are recorded in the new Lens database. All 14 application tables have RLS enabled. The latest Supabase warning-level advisor check returned no findings.

## Local development

Requirements: Node.js 22+ and npm.

~~~bash
git clone -b feature/studio-web-shell --single-branch https://github.com/framvixstudio/FRAMVIX-Lens.git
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
- /g/<event-slug>/<token> — local client gallery preview
- /guest/<event-slug>/<token> — local guest discovery preview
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
- The private schema holds hashed gallery tokens, guest search consents and face embeddings. It is not exposed through the browser Data API.
- Client gallery tokens and preview delivery now use the token-validating `gallery-access` Edge Function. Complete manual second-browser/mobile QA and a privacy/security review before using real client media. Guest discovery still requires its own registration, consent and search APIs.
- Keep face embeddings event-scoped, record consent/notice, provide opt-out/deletion and do not treat matches as identity proof.
- Before real client media/biometrics are used, make the GitHub repository private and complete the privacy/security review.
- Browser storage is not a cloud backup; continue maintaining workspace ZIP backups until private media sync is live.

See [docs/DATABASE-SETUP.md](docs/DATABASE-SETUP.md), [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
