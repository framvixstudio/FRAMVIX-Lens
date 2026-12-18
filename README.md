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
- Event-level transparent PNG/WebP logo watermark: upload to Google Drive, enable/disable, position, opacity, logo width, Original/Compressed download quality and JPEG output controls.
- Google Drive source-folder connection with read-only OAuth, recursive new/changed file import and missing-source detection (local copies are retained).
- Google Picker parent-folder selection with automatic event-specific subfolder creation; new original photos/videos upload directly to Google Drive using `drive.file` and resumable chunks.

### Supabase connection
- Supabase Auth email/password sign-in and first studio account creation.
- Owner profile initialization on sign-in.
- Cloud persistence for event details/settings, event folders, guest permission records and event activity.
- Original photos/videos and gallery media are served directly from Google Drive through a private authenticated Edge Function proxy. Supabase stores event/settings, Drive file IDs, permissions, consent, activity and face-index metadata only. No photo/video bytes or thumbnails are uploaded to Supabase Storage.
- Generated Supabase Database types in src/lib/database.types.ts.
- RLS-protected studio data and private Vault-backed Google Drive OAuth refresh-token references. The legacy `lens-previews` bucket is not used by the Drive-native gallery.

### Drive-native delivery architecture

- Google Drive is the source of truth for original media and browser gallery previews. The `drive-media` Edge Function validates the share token or studio user, refreshes the owner's Drive access token and streams the selected file through a private proxy. Raw Drive URLs are not sent to client/guest pages.
- The new `gallery-access-drive` Edge Function is additive; the existing `gallery-access` endpoint remains intact for currently deployed clients.
- The `drive-connect` Edge Function runs server-side Google OAuth. Refresh tokens are encrypted in Supabase Vault; only the studio owner and service-role Edge Functions can use them.
- The uploaded transparent watermark logo is kept in the event's Google Drive destination folder. Studio exports can use the original file. For public downloads with watermarking enabled, the media proxy intentionally serves a private Drive thumbnail rendition instead of the original, then the browser applies the watermark. This blocks direct retrieval of the unwatermarked original through the public download route, but can reduce delivered resolution. Screenshots remain possible.
- Supabase stores metadata, permissions, consent, activity and face-index records only. Do not create or upload image derivatives to the Supabase Storage `lens-previews` bucket.
- Production media audit (16 Dec 2026): 383 media rows are Drive-backed, 0 rows point to preview objects and the `lens-previews` bucket contains 0 objects.
- The Drive-native database migrations and additive `gallery-access-drive`, `drive-media` and `drive-connect` Edge Functions are deployed to the dedicated FRAMVIX Lens Supabase project. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_REDIRECT_ORIGINS` before connecting a studio Drive account. The callback is derived from the requesting app origin, so a production Cloudflare session returns to `https://framvix-lens.pages.dev` rather than localhost. See `docs/GOOGLE-DRIVE.md`.
- Video playback/streaming, adaptive video delivery and selected-folder guest permissions remain separate follow-up work. Current guest CatEye search and shared photo galleries are Drive-backed; download delivery does not alter Drive originals.

## Cloudflare Pages deployment

FRAMVIX Lens is a static React/Vite single-page app. Cloudflare hosts the frontend; Supabase Auth, Postgres and Edge Functions remain on the dedicated Lens Supabase project, and Google Drive remains the media source of truth.

### Git-connected project settings

Create a Cloudflare Pages project connected to this repository with these settings:

- Repository: `framvixstudio/FRAMVIX-Lens`
- Production branch: `main`
- Root directory: `/` (repository root)
- Build command: `npm run build`
- Build output directory: `dist`
- Node.js version: `22` (also pinned by `.nvmrc`)

Cloudflare Pages Git integration can build and deploy new commits pushed to the connected production branch. Other branches can be used for preview deployments.

### Build-time environment variables

Add these variables under the Pages project's **Settings → Variables and Secrets** for the Production environment (and Preview only when you intend to test against a configured preview origin):

```env
NODE_VERSION=22
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<the Lens project's publishable key>
VITE_GOOGLE_CLIENT_ID=<Google OAuth Web Client ID>
VITE_GOOGLE_API_KEY=<restricted Google Picker API key>
VITE_GOOGLE_APP_ID=<numeric Google Cloud project number>
```

Every `VITE_*` value is delivered to the browser bundle. Only use the Supabase publishable key and public Google browser identifiers here. **Never** add a Supabase service-role/secret key, Google OAuth client secret, database password or refresh token to Cloudflare build variables. Keep `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_REDIRECT_ORIGINS` as server-side Supabase Edge Function secrets, as described in [Google Drive setup](docs/GOOGLE-DRIVE.md).

### Custom domain

Use `framvix-lens.pages.dev` as the Lens app hostname and keep the apex `framvix.in` available for the public FRAMVIX website.

You can attach `framvix-lens.pages.dev` without deploying the main `framvix.in` website and without moving the apex domain to Cloudflare. A subdomain can use an external DNS provider.

1. In the Lens Pages project, open **Custom domains** → **Set up a domain** and add `framvix-lens.pages.dev`.
2. If `framvix.in` DNS is managed outside Cloudflare, add this record at the current DNS provider:

   | Type | Name | Target |
   | --- | --- | --- |
   | CNAME | `lens` | `<your-pages-project>.pages.dev` |

3. If DNS is already managed in the same Cloudflare zone as the Pages project, complete the DNS activation in the Cloudflare dashboard instead.
4. Leave the apex `@` and any existing `www` records unchanged.

The exact `pages.dev` target is shown in the Pages project overview. Add the custom domain in Pages before adding only the DNS CNAME; the hostname will not serve the app until a production deployment exists.3. If DNS is managed by Cloudflare, approve the CNAME record it proposes. If DNS is managed elsewhere, create the CNAME for `lens` pointing to the Pages project's `<project>.pages.dev` hostname, after associating the custom domain in the Pages dashboard.

Do not point the root `framvix.in` record at the Lens app. For an apex domain, Cloudflare requires the domain's zone and nameservers to be configured on Cloudflare; the Lens subdomain avoids taking over the portfolio hostname.

### OAuth and Supabase URL allowlists

After the custom hostname is active, update the Google OAuth Web Client:

- Authorized JavaScript origin: `https://framvix-lens.pages.dev`
- Authorized redirect URI: `https://framvix-lens.pages.dev/drive/callback`

Set the Lens project's Supabase Auth Site URL to `https://framvix-lens.pages.dev` and add `https://framvix-lens.pages.dev/**` plus `http://localhost:5173/**` to allowed redirect URLs so email-confirmation links return to the app host that initiated signup.

Cloudflare's Pages-specific `public/_headers` file sets the production Google popup-compatible COOP header and baseline browser security headers. CI verifies that Vite copies it into `dist/_headers`.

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
