# FRAMVIX Lens — Cloudflare Pages production checklist

## Pages project

Cloudflare Pages project: `framvix-lens` (manual Wrangler deployment; Git auto-deploy remains paused).

- Production branch: `main`
- Framework preset: Vite
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: repository root
- Node.js: 22
- Automatic deployments are intentionally paused to control build usage. After validation, deploy manually from the repository root with `npm run build` followed by `npx wrangler pages deploy dist --project-name framvix-lens --branch main`.

The repository includes `public/_redirects` with a Vite/React SPA fallback. Keep it in the `dist` output so direct paths such as `/drive/callback`, `/guest/...`, and `/client/...` resolve to the app entry point.

## Required Pages build environment variables

Add these under Pages → Settings → Variables and Secrets → Build:

- `VITE_SUPABASE_URL` — `https://phxlwsiapmyyotvgnvrb.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — the Supabase publishable key for FRAMVIX Lens
- `VITE_GOOGLE_CLIENT_ID` — the Google OAuth Web Client ID used by Lens
- `VITE_GOOGLE_API_KEY` — Google Picker API key
- `VITE_GOOGLE_APP_ID` — numeric Google Cloud project number used by Google Picker

Use the real values from the local `.env.local` or Google Cloud Console. Do not commit secret values to GitHub. Redeploy after setting or changing build variables because Vite embeds `VITE_*` values at build time.

## Google Drive OAuth

The Supabase `drive-connect` Edge Function builds its callback from the trusted Origin of the browser that starts the flow. The production callback is:

`https://framvix-lens.pages.dev/drive/callback`

The function keeps `https://framvix-lens.pages.dev` and `http://localhost:5173` in its built-in allow-list; `GOOGLE_ALLOWED_REDIRECT_ORIGINS` may add other trusted origins but cannot remove production or local development.

In Google Cloud Console → APIs & Services → Credentials → the Lens OAuth Web Client:
- Authorized JavaScript origins: `https://framvix-lens.pages.dev`
- Authorized redirect URIs: `https://framvix-lens.pages.dev/drive/callback`
- Keep `http://localhost:5173` and `http://localhost:5173/drive/callback` only for local development when needed.

In Supabase → Authentication → URL Configuration:
- Site URL: `https://framvix-lens.pages.dev`
- Additional Redirect URLs: `https://framvix-lens.pages.dev/**` and `http://localhost:5173/**`

## Custom domain — isolate Lens only

In Cloudflare Pages → FRAMVIX Lens project → Custom domains, add only:

`framvix-lens.pages.dev`

Use the DNS target Cloudflare Pages displays for that project. Do not modify the existing apex `framvix.in` or `www.framvix.in` DNS records or their current hosting destination.

Wait for Pages to report the custom domain as active and for HTTPS to be provisioned, then verify:
- `https://framvix-lens.pages.dev/`
- `https://framvix-lens.pages.dev/drive/callback` (route should render the Lens callback view, not a Cloudflare 404)
- a real Guest link and Client link
- Google Drive connect from the production origin

## Release gates

Before calling production complete:
1. GitHub Actions frontend lint, typecheck/build and Edge Function tests are green.
2. Supabase has the latest `drive-connect` and `drive-media` function versions.
3. The production OAuth Web Client contains the production callback URI.
4. Pages build variables are configured and the production deployment succeeds.
5. `framvix-lens.pages.dev` is active on Pages and smoke tests pass.
6. Existing `framvix.in` and `www` site remain unchanged.
