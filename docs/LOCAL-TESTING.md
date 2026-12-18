# FRAMVIX Lens — Drive-native local test runbook

Use this runbook to test the Google Drive-only gallery and transparent logo watermark from VS Code on localhost. Start with a dedicated test event and non-client sample photos. Do not share a live client/guest link until the checks pass.

## 1. Pull the feature branch in VS Code (Windows / PowerShell)

Open the repository folder in VS Code. Keep any uncommitted work safe before switching branches. The Client/Guest portal redesign, four-tier link flow and Tinder-style Client photo selection are merged into `main`; use the current `main` branch for release validation.

For the first checkout:

```powershell
git status
git fetch origin
git switch main
git pull --ff-only origin main
```

If the branch already exists locally:

```powershell
git status
git switch main
git pull --ff-only origin main
```

Check the exact revision:

```powershell
git log -1 --oneline
git status --short --branch
```

## 2. Install packages and configure browser variables

Use Node.js 22 or newer:

```powershell
node --version
npm --version
npm install
```

Create the root `.env.local` only if it does not already exist. This avoids overwriting existing credentials:

```powershell
if (-not (Test-Path .env.local)) {
  Copy-Item .env.example .env.local
}
notepad .env.local
```

The browser variables for local testing are set in Step 3 below. Keep `.env.local` out of Git.

```dotenv
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME

VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
```

Use the FRAMVIX Lens **publishable** key only. Do not put a Supabase secret/service-role key, Google client secret or refresh token in this file. The numeric `VITE_GOOGLE_APP_ID` is the Google Cloud project number.

## 3. Start a local Supabase backend (recommended)

**Do not run \`supabase db push\` or deploy functions to the hosted FRAMVIX Lens project just to test localhost.** This branch adds `20261217090000_guest_portal_metadata.sql` and `20261217100000_four_tier_gallery_access.sql`, and updates `gallery-access-drive` plus `drive-media`. Use the local Supabase stack so your test stays isolated; keep hosted migration/function changes for after local QA.

Docker Desktop must be running. From the repository root:

\`\`\`powershell
supabase --version
supabase start
supabase status
supabase db reset
\`\`\`

\`supabase db reset\` applies the repository migrations to the local database only. It clears the local Supabase database; it does not touch the hosted project. Create a fresh test account from the local FRAMVIX Lens sign-up screen.

Now create \`supabase/.env.drive.local\` (never commit it) with the Google server credentials:

\`\`\`dotenv
GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
GOOGLE_ALLOWED_REDIRECT_ORIGINS=https://framvix-lens.pages.dev,https://lens.framvix.in,http://localhost:5173
\`\`\`

Register the exact redirect URI above in Google Cloud Console → APIs & Services → Credentials → your Web OAuth Client → Authorized redirect URIs. Add \`http://localhost:5173\` under Authorized JavaScript origins.

In a second PowerShell terminal, serve all Edge Functions locally:

\`\`\`powershell
supabase functions serve --env-file supabase/.env.drive.local
\`\`\`

In the root \`.env.local\`, use the local Supabase API URL and publishable/anon key printed by \`supabase status\` (do not use the hosted project URL for this isolated test):

\`\`\`dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=your-local-supabase-publishable-or-anon-key
VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
\`\`\`

The local frontend will call the local Supabase Edge Functions at the local project URL. The OAuth callback origin is derived from the browser request and restricted to the local allowlist. The \`drive-connect\` OAuth redirect returns to the Vite SPA and then exchanges the code with the local \`drive-connect\` function using the authenticated local Lens session.

**Alternative: hosted FRAMVIX Lens backend (production).** The production database already has both guest portal migrations applied. Production Edge Functions are managed independently from the frontend. Verify their current active versions in Supabase Dashboard before testing; do not pin to old version numbers in this runbook. You can point a local frontend at the hosted URL/publishable key to perform an intentional live smoke test, but this uses real hosted events and Google Drive. Do not use client/guest production links for destructive tests. Google Drive OAuth derives its callback from the signed-in Lens app URL. The built-in trusted app origins are `https://framvix-lens.pages.dev`, `https://lens.framvix.in` and `http://localhost:5173`; callbacks use the exact `/drive/callback` path.


## 4. Run static checks and start localhost

```powershell
npm run lint
if ($LASTEXITCODE -ne 0) { throw "Lint failed. Fix errors before testing." }

npm run build
if ($LASTEXITCODE -ne 0) { throw "Production build failed. Fix errors before testing." }

npm run dev
```

Open http://localhost:5173 and sign in with the FRAMVIX Lens owner account.

## 5. Connect Google Drive

1. Open a test event → **Watermark** tab or **Google Drive** tab.
2. Click **Connect Google Drive** and authorize the studio Google account.
3. Verify that the callback returns to FRAMVIX Lens with a successful connection message.
4. Connect the event's source folder (if importing existing media).
5. Choose the event's upload destination folder with Google Picker. The source folder is for import/read access; the destination folder grants the separate write permission used for uploads and watermark logos.

The server stores the refresh token encrypted in Supabase Vault. The browser never receives that token.

## 6. Verify sharing links and the public portals

With the local Supabase URL/key active and the local Edge Functions running, open a published test event that has a Drive folder and synced photos.

1. Create a **Guest Discovery** link. Confirm the success message appears only after the server returns a token and the URL appears on the card.
2. Verify that the generated card exposes Copy link, QR, WhatsApp, Preview, Download QR, Downloads, Pause and Regenerate controls.
3. Repeat for **Client Photo Selection**, **Full Guest**, and **VIP**.
4. Open Client, Guest, Full Guest and VIP URLs in an incognito/second browser. Confirm each visitor portal loads the correct event-specific landing page and mobile layout.
5. Verify that Guest Discovery requires registration and consented selfie matching, Full Guest requires registration then opens all event photos, VIP opens directly, and Client shows the selection/favourites experience.
6. Check password protection and expiry on a fresh link, then pause/revoke and regenerate the same profile.
7. Confirm a failed backend call displays an error and never a false “link created” success message.

> The hosted FRAMVIX Lens Supabase project has the four-tier gallery migration and the Drive-native `gallery-access-drive` API deployed. Verify the currently active function versions in Supabase before debugging a local test; do not rely on historical version numbers in this runbook.

## 7. Verify Drive-native photo gallery

1. Use a test event and a small number of sample JPG/PNG/WebP photos.
2. Upload one new photo. Verify that the original appears in the event's Google Drive destination folder.
3. Open **Google Drive → Sync changes** to import an existing source-folder photo.
4. Open the event's client link in an incognito/second browser and verify the cover, thumbnails and full-screen photo viewer load from Drive.
5. Before guest registration, open the Guest Discovery entry page and verify only the selected cover thumbnail loads; the root Guest token must not open any other media.
6. Open the **Client Photo Selection** link in an incognito/second browser. Verify the client gallery, favourites, final selections and the event's download policy.
7. Open the **Guest Discovery** link. Register a test guest and confirm the guest sees only selfie-matched photos after explicit consent — not the full event gallery.
8. Open the **Full Guest** link. Register a second test guest and verify that the resulting individual guest session can browse the all-photo gallery and permitted event folders.
9. Open the **VIP** link directly. Verify that it enters the all-photo gallery without the guest-registration form; any configured password, expiry and Instagram gate must still be enforced.
10. Pause/revoke and regenerate each profile separately. Confirm that a Client action does not revoke Guest/Full Guest/VIP, and that revoking a Guest or Full Guest parent link blocks the registrations created from that same parent link.
11. Disable downloads and verify the Download control is hidden or the server rejects the request. Also check paid/disabled download mode.
12. Test an expired link and a password-protected link (wrong password, then correct password) for each profile where those options are enabled.

The browser gallery calls the private `drive-media` proxy. The Drive file ID remains in Supabase metadata; raw Drive file URLs are not returned to the guest or client page. The studio-wide watermark logo is retrieved separately from private `studio-brand-assets` storage through the same authenticated/token-authorized proxy.

**Share-token storage note:** The raw Client, Guest, Full Guest and VIP bearer URLs are retained in the studio browser's IndexedDB only; Supabase stores only token hashes. Keep and use the same studio browser profile for link management. When moving to another workstation/browser profile, generate a fresh link there rather than expecting the raw URL to sync from the cloud.

## 8. Verify watermark and quality controls

Prepare a transparent PNG/WebP logo (under 5 MB) with a checkerboard/transparent background.

1. Open the test event → **Watermark**.
2. Upload the logo. Confirm that it saves once to private Studio Storage and appears in the watermark preview.
3. Enable watermarking; test bottom-right, bottom-left, top-right, top-left and centre positions.
4. Adjust logo width and opacity. Save.
5. Test a client download and a registered guest download. Confirm the delivered photo contains the uploaded logo.
6. Set **Original quality** and verify the delivered output retains the source pixel dimensions.
7. Set **Compressed delivery** and test the maximum dimension and JPEG quality sliders.
8. Confirm the source file in Drive is unchanged. Only the downloaded copy is transformed.

Watermarking cannot be enabled until a studio-wide PNG/WebP logo has been uploaded to private Studio Storage. It is shared across all events and never requires a Drive destination or popup. Legacy Drive-stored logos remain supported.

## 9. Verify Supabase is metadata-only for media

In Supabase Dashboard → Storage, the legacy `lens-previews` bucket should not receive new photo, thumbnail, video or watermark-logo objects.

The production audit on 16 Dec 2026 found:
- 383 Drive-backed media records.
- 0 rows with preview/thumbnail paths.
- 0 objects in the `lens-previews` bucket.

Do not run a legacy preview backfill. Drive is the media source.

## 10. Current limitations and QA notes

- Google Drive is the archive of record. The studio's IndexedDB working cache is populated by explicit Drive import/sync; it is not a second server media store.
- Client/guest galleries fetch photos on demand through the Drive proxy. Google Drive thumbnails may be unavailable for some file types; the proxy falls back to the original photo.
- Video poster/preview artwork is not the same as playable adaptive video streaming. Full video streaming and CDN delivery are not yet implemented.
- Selected-folder guest permissions remain a separate follow-up; do not use selected-folder mode for real guests until that feature is completed and tested.
- A watermark is baked into generated download copies. It cannot prevent screenshots or a photograph of the screen.
- Check GitHub Actions CI on `main`. The Client/Guest portal and photo-selection redesign is already merged. Do not call production QA complete until the latest manual Pages deployment and browser checks pass.


## Manual Cloudflare Pages release

Automatic Git deployments are intentionally paused. Update `main`, then run `powershell -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\deploy-cloudflare.ps1` from the repository root. The checked-in script validates `.env.local`, runs lint/build, checks `dist/_redirects` and `dist/_headers`, then performs the manual Wrangler production upload. Confirm the deployment is marked Production before smoke-testing `https://framvix-lens.pages.dev`.
