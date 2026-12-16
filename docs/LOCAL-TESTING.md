# FRAMVIX Lens — Drive-native local test runbook

Use this runbook to test the Google Drive-only gallery and transparent logo watermark from VS Code on localhost. Start with a dedicated test event and non-client sample photos. Do not share a live client/guest link until the checks pass.

## 1. Pull the feature branch in VS Code (Windows / PowerShell)

Open the repository folder in VS Code. Keep any uncommitted work safe before switching branches.

For the first checkout:

```powershell
git status
git fetch origin
git switch --track origin/feature/google-drive-native-gallery-watermark
```

If the branch already exists locally:

```powershell
git status
git switch feature/google-drive-native-gallery-watermark
git pull --ff-only origin feature/google-drive-native-gallery-watermark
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

The browser variables should look like this:

```dotenv
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME

VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
```

Use the FRAMVIX Lens **publishable** key only. Do not put a Supabase secret/service-role key, Google client secret or refresh token in this file. The numeric `VITE_GOOGLE_APP_ID` is the Google Cloud project number.

## 3. Prepare the Supabase backend (one-time, dedicated Lens project)

The new frontend expects three additive Edge Functions and four new migrations. It intentionally does not replace the existing `gallery-access` endpoint used by the currently deployed frontend.

Confirm that your Supabase CLI is installed and linked to the dedicated FRAMVIX Lens project, not the FRAMVIX production website project:

```powershell
supabase --version
supabase link --project-ref phxlwsiapmyyotvgnvrb
supabase migration list
```

Apply the pending feature-branch migrations:

```powershell
supabase db push
```

Set the server-side Google OAuth secrets. Create a private local file `supabase/.env.drive.local` (keep it out of Git) with:

```dotenv
GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
GOOGLE_REDIRECT_URI=http://localhost:5173/drive/callback
```

Register `http://localhost:5173/drive/callback` in Google Cloud Console → APIs & Services → Credentials → your Web OAuth Client → Authorized redirect URIs. Add `http://localhost:5173` under Authorized JavaScript origins. For production, change the server `GOOGLE_REDIRECT_URI` to the HTTPS Lens app's `/drive/callback` route and register the exact same URL in Google Cloud. For Google Cloud setup details, read `docs/GOOGLE-DRIVE.md`.

Upload the secrets to the dedicated Supabase project:

```powershell
supabase secrets set --env-file supabase/.env.drive.local --project-ref phxlwsiapmyyotvgnvrb
```

Deploy the additive Drive-native functions:

```powershell
supabase functions deploy gallery-access-drive --project-ref phxlwsiapmyyotvgnvrb
supabase functions deploy drive-media --project-ref phxlwsiapmyyotvgnvrb
supabase functions deploy drive-connect --project-ref phxlwsiapmyyotvgnvrb
```

The older `gallery-access` function remains intact for the existing Vercel frontend. The new local branch calls `gallery-access-drive` for client/guest actions. Do not deploy the Vercel frontend as part of this smoke test.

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
5. Choose the event's upload destination folder with Google Picker.

The server stores the refresh token encrypted in Supabase Vault. The browser never receives that token.

## 6. Verify Drive-native photo gallery

1. Use a test event and a small number of sample JPG/PNG/WebP photos.
2. Upload one new photo. Verify that the original appears in the event's Google Drive destination folder.
3. Open **Google Drive → Sync changes** to import an existing source-folder photo.
4. Open the event's client link in an incognito/second browser and verify the cover, thumbnails and full-screen photo viewer load from Drive.
5. Register a test guest and verify the shared all-photo gallery or consent-based CatEye selfie matches.
6. Revoke the gallery token and verify the existing client/guest link stops resolving.
7. Disable downloads and verify the Download button is hidden or the server rejects the request. Check paid/disabled download mode too.

The browser gallery calls the private `drive-media` proxy. The Drive file ID remains in Supabase metadata; raw Drive file URLs are not returned to the guest or client page.

## 7. Verify watermark and quality controls

Prepare a transparent PNG/WebP logo (under 5 MB) with a checkerboard/transparent background.

1. Open the test event → **Watermark**.
2. Upload the logo. Confirm that the logo file appears in the event's Google Drive destination folder.
3. Enable watermarking; test bottom-right, bottom-left, top-right, top-left and centre positions.
4. Adjust logo width and opacity. Save.
5. Test a client download and a registered guest download. Confirm the delivered photo contains the uploaded logo.
6. Set **Original quality** and verify the delivered output retains the source pixel dimensions.
7. Set **Compressed delivery** and test the maximum dimension and JPEG quality sliders.
8. Confirm the source file in Drive is unchanged. Only the downloaded copy is transformed.

If watermarking is enabled without a configured logo file, the download should stop with a clear error rather than silently delivering an unwatermarked file.

## 8. Verify Supabase is metadata-only for media

In Supabase Dashboard → Storage, the legacy `lens-previews` bucket should not receive new photo, thumbnail, video or watermark-logo objects.

The production audit on 16 Dec 2026 found:
- 383 Drive-backed media records.
- 0 rows with preview/thumbnail paths.
- 0 objects in the `lens-previews` bucket.

Do not run a legacy preview backfill. Drive is the media source.

## 9. Current limitations and QA notes

- Google Drive is the archive of record. The studio's IndexedDB working cache is populated by explicit Drive import/sync; it is not a second server media store.
- Client/guest galleries fetch photos on demand through the Drive proxy. Google Drive thumbnails may be unavailable for some file types; the proxy falls back to the original photo.
- Video poster/preview artwork is not the same as playable adaptive video streaming. Full video streaming and CDN delivery are not yet implemented.
- Selected-folder guest permissions remain a separate follow-up; do not use selected-folder mode for real guests until that feature is completed and tested.
- A watermark is baked into generated download copies. It cannot prevent screenshots or a photograph of the screen.
- Check GitHub Actions CI on the feature branch. Do not merge or publish until CI and the browser checks pass.
