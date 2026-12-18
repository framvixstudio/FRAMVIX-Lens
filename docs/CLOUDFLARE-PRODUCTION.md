# FRAMVIX Lens — Cloudflare Pages production release

## Pages project

Cloudflare Pages project: `framvix-lens` (manual Wrangler direct upload; Git auto-deploy remains paused).

- Production branch: `main`
- Project hostname: `https://framvix-lens.pages.dev`
- Build output: `dist`
- Node.js: 22 (pinned by `.nvmrc`)
- Do not enable Git-triggered production deployments.

The repository includes `public/_redirects` for React SPA routes and `public/_headers` for the Google popup-compatible COOP header and browser security headers. The release script verifies both files are present in `dist`.

## One-command manual release

From the local repository, use the PowerShell block below. It checks for local changes, updates `main` with a safe fast-forward pull, checks browser configuration without printing credentials, installs dependencies, runs lint/build and uploads the finished `dist` directory to the existing Pages project:

```powershell
cd C:\Users\kaush\FRAMVIX-Lens
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy-cloudflare.ps1
```

The script stops if the working tree has uncommitted changes, Node.js is not 22, the local `.env.local` has missing/placeholder browser values, lint/build fails, the SPA/security files are absent, or Wrangler deployment fails. It does not enable automatic deployments.

Required local `.env.local` browser values:

- `VITE_SUPABASE_URL` — `https://phxlwsiapmyyotvgnvrb.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the Lens project's publishable key
- `VITE_GOOGLE_CLIENT_ID` — Google OAuth Web Client ID
- `VITE_GOOGLE_API_KEY` — restricted Google Picker API key
- `VITE_GOOGLE_APP_ID` — numeric Google Cloud project number

These are Vite browser configuration values. Never put a Supabase service-role/secret key, Google OAuth client secret, database password or refresh token in `.env.local` or any `VITE_*` variable. Keep the file out of Git. The local manual build reads these values from `.env.local`; Cloudflare Pages build variables are not used for this direct upload.

## Custom domain — Lens only

After the first successful production deployment, associate the custom hostname:

1. In Cloudflare Dashboard, open **Workers & Pages → framvix-lens → Custom domains → Set up a domain**.
2. Enter `lens.framvix.in` and complete the domain association.
3. If Cloudflare manages the `framvix.in` zone in the same account, approve the CNAME record it offers. Otherwise, create this record at the active DNS provider after the domain has been associated in Pages:

   | Type | Name | Target |
   | --- | --- | --- |
   | CNAME | `lens` | `framvix-lens.pages.dev` |

4. Wait until Pages reports the custom domain as active and HTTPS is provisioned.
5. Keep the existing apex `framvix.in` and `www.framvix.in` records unchanged. Do not point the root domain at Lens.

Cloudflare requires the hostname to be associated with the Pages project before manually creating its CNAME; an unassociated CNAME can return a 522 error. See the [Cloudflare Pages custom-domain guide](https://developers.cloudflare.com/pages/configuration/custom-domains/).

## Google OAuth and Supabase Auth allowlists

The Edge Function uses `GOOGLE_ALLOWED_REDIRECT_ORIGINS` as an optional comma-separated origin allowlist. The function itself always allows these exact app origins:

- `https://framvix-lens.pages.dev`
- `https://lens.framvix.in`
- `http://localhost:5173` (development only)

No callback is built from an arbitrary browser origin. Both Pages and custom-domain callbacks are tested in CI.

In Google Cloud Console → APIs & Services → Credentials → the Lens OAuth Web Client, register both production origins and callback URIs:

- Authorized JavaScript origins: `https://framvix-lens.pages.dev`, `https://lens.framvix.in`
- Authorized redirect URIs: `https://framvix-lens.pages.dev/drive/callback`, `https://lens.framvix.in/drive/callback`

Keep `http://localhost:5173` and `http://localhost:5173/drive/callback` only for local development when needed.

In Supabase → Authentication → URL Configuration, after the custom domain is active:

- Set Site URL to `https://lens.framvix.in`.
- Add `https://lens.framvix.in/**` and `https://framvix-lens.pages.dev/**` to Redirect URLs.
- Keep `http://localhost:5173/**` for local development.

The server-only Google credentials remain Supabase Edge Function secrets. See [Google Drive setup](GOOGLE-DRIVE.md) for the exact secret name and configuration.

## Release gates

Before calling production complete:

1. GitHub Actions frontend lint, typecheck/build and Edge Function tests are green.
2. Supabase has the current `drive-connect`, `drive-media` and `gallery-access-drive` functions active.
3. The local build includes all required `VITE_*` browser values and `dist/_redirects` / `dist/_headers`.
4. The manual Wrangler deployment succeeds and is marked Production.
5. The Pages hostname and `lens.framvix.in` both load the SPA.
6. Drive connect, watermark upload, photo previews, Client gallery, Guest Discovery and Tinder-style Client selection pass mobile smoke tests.
7. Existing `framvix.in` and `www` website records remain unchanged.
