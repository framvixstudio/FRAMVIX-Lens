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
- Four independent sharing profiles — Client Photo Selection, Guest Discovery (selfie-only), Full Guest (registered all-photo access) and VIP (direct all-photo access) — each with its own secure URL, QR, pause/revoke and regenerate controls. Raw bearer URLs stay in the studio browser's IndexedDB; Supabase stores only token hashes, so use the same browser profile to manage previously generated links.
- CatEye AI is experimental, event-scoped and requires guest opt-in. Matches are candidates, not identity verification.
- Studio-wide transparent PNG/WebP watermark: upload once to private Supabase Storage, then reuse across all events, Client/Guest previews and generated photo downloads; configure position, opacity, logo width and Original/Compressed delivery.
- Google Drive source-folder connection with read-only OAuth, recursive new/changed file import and missing-source detection (local copies are retained).
- Google Picker parent-folder selection with automatic event-specific subfolder creation; new original photos/videos upload directly to Google Drive using `drive.file` and resumable chunks.

### Supabase connection
- Supabase Auth email/password sign-in and first studio account creation.
- Owner profile initialization on sign-in.
- Cloud persistence for event details/settings, event folders, guest permission records and event activity.
- Original photos/videos and gallery media are served directly from Google Drive through a private authenticated Edge Function proxy. Supabase stores event/settings, Drive file IDs, permissions, consent, activity and face-index metadata only. No photo/video bytes or thumbnails are uploaded to Supabase Storage.
- Generated Supabase Database types in src/lib/database.types.ts.
- RLS-protected studio data, a private `studio-brand-assets` bucket for the single studio watermark logo, and private Vault-backed Google Drive OAuth refresh-token references. The legacy `lens-previews` bucket is not used by the Drive-native gallery.

### Drive-native delivery architecture

- Google Drive is the source of truth for original media and browser gallery previews. The `drive-media` Edge Function validates the share token or studio user, refreshes the owner's Drive access token and streams the selected file through a private proxy. Raw Drive URLs are not sent to client/guest pages.
- The new `gallery-access-drive` Edge Function is additive; the existing `gallery-access` endpoint remains intact for currently deployed clients.
- The `drive-connect` Edge Function runs server-side Google OAuth. Refresh tokens are encrypted in Supabase Vault; only the studio owner and service-role Edge Functions can use them.
- The transparent watermark logo is stored once in the private Supabase Storage `studio-brand-assets` bucket and reused across every event. It is delivered only through the authenticated studio or token-authorized media proxy. For public downloads with watermarking enabled, the media proxy uses a private Drive preview rendition rather than exposing an unwatermarked original; the browser applies the watermark. This can reduce delivery resolution. Drive originals remain untouched, and screenshots remain possible.
- Supabase Postgres stores metadata, permissions, consent, activity and face-index records. Supabase Storage contains only the small studio watermark brand asset in `studio-brand-assets`; do not upload photos, videos, thumbnails or preview derivatives to `lens-previews`.
- Production media audit (16 Dec 2026): 383 media rows are Drive-backed, 0 rows point to preview objects and the `lens-previews` bucket contains 0 objects.
- The Drive-native database migrations and additive `gallery-access-drive`, `drive-media` and `drive-connect` Edge Functions are deployed to the dedicated FRAMVIX Lens Supabase project. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_REDIRECT_ORIGINS` before connecting a studio Drive account. The callback is derived from the requesting app origin, so a production Cloudflare session returns to `https://framvix-lens.pages.dev` rather than localhost. See `docs/GOOGLE-DRIVE.md`.
- Video playback/streaming, adaptive video delivery and selected-folder guest permissions remain separate follow-up work. Current guest CatEye search and shared photo galleries are Drive-backed; download delivery does not alter Drive originals.

## Cloudflare Pages deployment

FRAMVIX Lens is a static React/Vite single-page app. Cloudflare serves the frontend; Supabase Auth, Postgres and Edge Functions provide the backend. Google Drive stores original photos and videos, while the studio-wide transparent watermark logo is stored separately in the private Supabase Storage bucket `studio-brand-assets`.

### Manual-only Pages project

Cloudflare Pages project: `framvix-lens`

- Production branch: `main`
- Pages hostname: `https://framvix-lens.pages.dev`
- Node.js: 22 (pinned by `.nvmrc`)
- Build output: `dist`
- Git automatic deployments: intentionally paused. Use manual Wrangler direct uploads only.

Run the checked-in PowerShell release script after updating the local `main` branch:

```powershell
cd C:\Users\kaush\FRAMVIX-Lens
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy-cloudflare.ps1
```

The script validates the local browser environment, Node 22, lint, production build and Cloudflare Pages headers/SPA fallback before running `npx wrangler pages deploy dist --project-name framvix-lens --branch main`. It does not turn on Git auto-deploy. See [the production release runbook](docs/CLOUDFLARE-PRODUCTION.md).

### Browser environment

The manual local build reads these from the repository-root `.env.local`:

```env
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<the Lens project's publishable key>
VITE_GOOGLE_CLIENT_ID=<Google OAuth Web Client ID>
VITE_GOOGLE_API_KEY=<restricted Google Picker API key>
VITE_GOOGLE_APP_ID=<numeric Google Cloud project number>
```

Only publishable Supabase and public Google browser identifiers belong in `VITE_*` variables. Never add a Supabase service-role/secret key, Google OAuth client secret, database password or refresh token to a browser variable or commit `.env.local`.

### Custom domain

After the Pages deployment succeeds, add `lens.framvix.in` under **Workers & Pages → framvix-lens → Custom domains → Set up a domain**. Complete the Cloudflare-provided CNAME activation, or add `lens` → `framvix-lens.pages.dev` at the active DNS provider after associating the hostname with Pages. Do not change the existing apex `framvix.in` or `www` records. Cloudflare requires the domain to be associated in Pages before a manual CNAME is added; see the [official custom-domain guide](https://developers.cloudflare.com/pages/configuration/custom-domains/).

Once `lens.framvix.in` is active, add both production origins and their `/drive/callback` redirect URIs in Google Cloud OAuth, and set Supabase Auth Site URL to `https://lens.framvix.in`. Keep the Pages hostname and localhost in the allowed redirect URLs. The Drive Edge Function defaults to the exact Pages host and `lens.framvix.in` custom host while rejecting arbitrary origins.

Cloudflare's Pages-specific `public/_headers` file sets the production Google popup-compatible COOP header and baseline browser security headers. The Vite SPA fallback `public/_redirects` keeps deep links such as `/guest/... `, `/g/... ` and `/drive/callback` working after refresh.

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

The six baseline migrations and six Drive-native/hardening migrations are recorded in the Lens database. RLS is enabled on the application tables and private biometric/token tables. Private RPCs are executable only by `service_role`. Enable Supabase Auth leaked-password protection in Authentication settings; this Auth dashboard setting cannot be changed through the connected database tooling.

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
- /client — client entry page; paste the private gallery link shared by the studio to open the secure event gallery without a studio-owner login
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
- Client/guest writes are routed through `gallery-access-drive`; the legacy `gallery-access` endpoint remains deployed for compatibility. Database RPCs deny direct execution to `anon` and `authenticated` roles.
- Keep face embeddings event-scoped, record studio notice and guest opt-in, provide withdrawal/deletion, and do not treat matches as identity proof. Guest selfie files remain in the browser; only a transient descriptor is sent for matching.
- Before real client media/biometrics are used, complete second-browser/mobile QA and the privacy/security review. Make the GitHub repository private before storing production client data or biometric descriptors in it.
- Google Drive is the source of truth for original media. IndexedDB is only a local working cache, not a backup. Keep workspace ZIP backups for event settings and metadata until a tested cloud restore workflow is available.

See [docs/LOCAL-TESTING.md](docs/LOCAL-TESTING.md) for VS Code/localhost setup and the end-to-end smoke-test checklist. Also see [docs/DATABASE-SETUP.md](docs/DATABASE-SETUP.md), [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
