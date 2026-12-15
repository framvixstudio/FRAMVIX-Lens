# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a standalone photography studio workspace for FRAMVIX Studio. It is separate from the FRAMVIX public portfolio website and does not reuse that website's database or deployment.

## Current application

### Studio dashboard and event management
- Gallero-inspired All Galleries dashboard with totals, Ready/Completed/Uploading/In Selection filters, search, sorting, table and grid views.
- Event create/edit/search/status/update/delete.
- Multi-tab Event Studio: Basic Settings, Photos & Folders, Access Details, Cover Page & Themes, Face Search, Videos, Selections, Share QR & Links, Activity & Analytics.
- Settings for publishing, selection maximum/deadline/lock, archive retention, download modes and guest registration policy.
- Guest registry with per-event roles and individual access flags.

### Client and guest gallery preview
- Client page at /g/:event-slug/:token with cover design, folders, photos/films, favourites, final selection and download controls.
- Guest discovery at /guest/:event-slug/:token with registration preview and event-scoped CatEye selfie matching.
- Separate client/guest share links, QR, pause/regenerate and preview controls.
- CatEye AI is experimental, event-scoped and requires guest opt-in. Matches are candidates, not identity verification.

### Supabase connection
- Supabase Auth email/password sign-in and first studio account creation.
- Owner profile initialization on sign-in.
- Cloud persistence for event details/settings, event folders, guest permission records and event activity.
- Private photo preview + thumbnail upload to Supabase Storage; cloud photo metadata is stored per event and synced to signed-in studio devices.
- Generated Supabase Database types in src/lib/database.types.ts.
- RLS-protected studio data and a private lens-previews Storage bucket.

### Still local-only
- Original photos/videos and their Blobs remain in this browser's IndexedDB; only compressed photo previews and thumbnails are uploaded to private Supabase Storage.
- Client favourites and final selections remain local until token-validating Edge Functions are deployed.
- Cover image/media references remain local until private preview upload is implemented.
- Client and guest links still resolve against same-browser local data; they are not yet cross-device production galleries.
- No Drive OAuth original upload, background retry worker, public signed URL delivery or token-validation Edge Functions are deployed. Videos remain local for now.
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
~~~

Get the project's publishable key from Supabase Dashboard > Project Settings > API Keys. Do not use a service-role/secret key or put any secret in a VITE_* variable. Keep .env.local out of Git.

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
- Client/guest production access must be implemented through token-validating Edge Functions before sending real event links.
- Keep face embeddings event-scoped, record consent/notice, provide opt-out/deletion and do not treat matches as identity proof.
- Before real client media/biometrics are used, make the GitHub repository private and complete the privacy/security review.
- Browser storage is not a cloud backup; continue maintaining workspace ZIP backups until private media sync is live.

See docs/DATABASE-SETUP.md and docs/ROADMAP.md.
