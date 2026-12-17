# Google Drive setup — Drive-native gallery

Google Drive is the source of truth for FRAMVIX Lens media. Original photos, videos, gallery thumbnails/previews and watermark logos are fetched from Drive. Supabase Storage is not used for media bytes. Supabase keeps only the event/media metadata, permissions, activity, face-search records and the encrypted OAuth refresh-token reference.

FRAMVIX Lens uses two Google access paths:

1. **Browser upload / folder import:** Google Identity Services + Google Picker. The studio explicitly selects a folder or starts an import/upload.
2. **Server gallery delivery:** a separate OAuth authorization-code flow grants read-only Drive access to the Lens backend. The refresh token is encrypted in Supabase Vault; an Edge Function refreshes short-lived access tokens and proxies private Drive media to client/guest browsers.

## 1. Configure Google Cloud

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and select the project used by FRAMVIX Lens.
2. Under **APIs & Services → Library**, enable **Google Drive API** and **Google Picker API**.
3. Configure the OAuth consent screen. During development, use the testing audience and add the studio Google account as a test user.
4. Create an OAuth Client ID with application type **Web application**.
5. Add the local Vite origin under **Authorized JavaScript origins**:
   - `http://localhost:5173`
6. Add the production web origin only when the production app is ready.
7. Copy the OAuth Client ID and client secret. The ID is used by the browser; the secret is server-only.

The browser upload/import flow uses:
- `https://www.googleapis.com/auth/drive.file` for user-selected/uploaded files.
- `https://www.googleapis.com/auth/drive.readonly` for listing and importing from a studio-selected Drive source folder.

The server-side gallery connection also requests `drive.readonly`. Google may require OAuth consent-screen verification before this broader scope can be used by external production users. Keep the app in testing with approved test users while validating; complete Google's verification requirements before public rollout.

## 2. Create a restricted Google Picker API key

1. In **APIs & Services → Credentials**, create an API key.
2. Restrict its website referrers. For local testing include:
   - `http://localhost:5173/*`
   - `https://docs.google.com/*` (Google Picker iframe)
3. Under API restrictions, allow only **Google Picker API** and **Google Drive API**.
4. Copy the numeric Google Cloud **Project number**. This is the Picker App ID, not the textual project ID.

## 3. Configure browser variables

Add these values to the root `.env.local` file. Keep it out of Git.

```dotenv
VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
```

Keep the existing Supabase browser variables:

```dotenv
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

Never put a Google client secret, Supabase secret/service-role key, database password or refresh token in a `VITE_*` variable. Restart Vite after editing environment variables.

## 4. Configure server-side Google OAuth secrets

The OAuth redirect is a route in the signed-in Lens web app (not the public Supabase function endpoint). The Edge Function now builds the callback from the **requesting browser origin** and checks it against `GOOGLE_ALLOWED_REDIRECT_ORIGINS`. This prevents a production Cloudflare session from being redirected to localhost, while still supporting local development.

Register both exact callback URIs in the Google OAuth Web Client's **Authorized redirect URIs**:

```text
https://lens.framvix.in/drive/callback
http://localhost:5173/drive/callback
```

Also add these under **Authorized JavaScript origins**:

```text
https://lens.framvix.in
http://localhost:5173
```

Create a private env file outside Git, for example `supabase/.env.drive.local`:

```dotenv
GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
GOOGLE_ALLOWED_REDIRECT_ORIGINS=http://localhost:5173
```

For the hosted Supabase Edge Function, set `GOOGLE_ALLOWED_REDIRECT_ORIGINS` to the comma-separated production and local origins:

```text
https://lens.framvix.in,http://localhost:5173
```

Add any Cloudflare Pages preview origin explicitly if you intend to test OAuth from that preview. Unlisted domains are rejected. The callback route returns to the same Lens host that started OAuth, then sends the authorization code to the Edge Function using the still-authenticated Lens session; the server verifies that the same user who started OAuth is completing it. The old `GOOGLE_REDIRECT_URI` secret is no longer used by the updated function.

For Supabase email/password confirmation links, open **Authentication → URL Configuration** in the Lens project:
- Set **Site URL** to `https://lens.framvix.in` for production.
- Add `https://lens.framvix.in/**` and `http://localhost:5173/**` to **Redirect URLs**.
- The Lens signup screen passes its current browser origin as `emailRedirectTo`; Supabase must allow that origin or it may fall back to the configured Site URL.

Use the project-scoped Supabase CLI v3 through `npx` on Windows (run from the repository root):

```powershell
npx supabase login
npx supabase secrets list --remote=phxlwsiapmyyotvgnvrb
npx supabase secrets set --env-file supabase/.env.drive.local --remote=phxlwsiapmyyotvgnvrb --yes
npx supabase secrets list --remote=phxlwsiapmyyotvgnvrb
```

The list command shows secret names only, never their values. Confirm that `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_REDIRECT_ORIGINS` appear after setting them. Do not paste the `.env.drive.local` contents into chat or commit this file. The Edge Function uses the Supabase server secret supplied by the Edge runtime. The one-time OAuth state is bound to the signed-in Lens user who starts the flow; the callback exchange also requires that same authenticated user. Google refresh tokens are stored encrypted with Supabase Vault and never returned to the browser.

## 5. Apply the Drive-native migrations and deploy additive functions

The Drive-native rollout consists of six additive migrations:

- `20261216050000_drive_native_gallery_and_watermark.sql` — private Drive OAuth metadata/state, Vault-backed refresh-token RPCs, safe gallery event metadata and guest match validation.
- `20261216050001_drive_native_guest_search.sql` — new Drive-native CatEye search RPC; the original guest-search RPC is left intact.
- `20261216050002_drive_media_access_rpc.sql` — studio access checks, service-role grants and guest download audit.
- `20261216050003_drive_native_delivery_actions.sql` — Drive-backed client/guest actions and activity recording.
- `20261216050004_harden_private_guest_data_rls.sql` — enables RLS and revokes client grants on private biometric/session tables.
- `20261216050005_index_drive_oauth_state_foreign_keys.sql` — indexes OAuth state owner/actor foreign keys.

After reviewing the branch and confirming the target is the dedicated FRAMVIX Lens project, apply the migrations:

```powershell
npx supabase link --project-ref phxlwsiapmyyotvgnvrb
npx supabase db push --yes --remote
```

Deploy the additive endpoints one at a time:

```powershell
npx supabase functions deploy gallery-access-drive --project-ref phxlwsiapmyyotvgnvrb --yes
npx supabase functions deploy drive-media --project-ref phxlwsiapmyyotvgnvrb --yes
npx supabase functions deploy drive-connect --project-ref phxlwsiapmyyotvgnvrb --yes
```

The older `gallery-access` endpoint is retained for compatibility. The current Lens frontend calls `gallery-access-drive`. Run the CI suite and complete authenticated studio/browser QA after configuring Google secrets before promoting the frontend to production.

## 6. Connect the studio Drive account

1. Sign in to the FRAMVIX Lens owner account.
2. Open an event and go to **Watermark** or **Google Drive**.
3. Select **Connect Google Drive**.
4. Choose the studio's Drive account and approve the read-only access request.
5. Google returns to the `drive-connect` callback. The server stores the refresh token encrypted in Vault.
6. Connect an event source folder (optional) for imports, and choose an event destination folder for new originals and watermark logo uploads.

The server uses the stored refresh token to fetch gallery media. The original Drive links are not sent to clients or guests; they receive media through the authenticated Drive proxy. Google Drive's thumbnail links can expire. If a private thumbnail is unavailable, the public watermark-enabled download fails safely instead of falling back to the unwatermarked original.

## 7. Import existing media and upload new originals

**Import an existing source folder**

1. Open the event's **Google Drive** tab.
2. Paste the source folder URL and choose **Connect source folder**.
3. Select **Sync changes** to import supported media from the folder and its subfolders into this browser's IndexedDB working cache.
4. Lens stores the Drive file ID, file metadata, modification time and event/media ID in Supabase. It does not upload a second copy to Supabase.

**Upload new originals**

1. Choose an event destination folder using Google Picker.
2. Select **Upload Photos** or **Add videos**.
3. The browser uploads the original to Google Drive using resumable transfers, then records the Drive file ID and metadata in Supabase.
4. Public client and guest gallery previews are fetched directly through the Drive proxy. There is no preview-generation or thumbnail-upload step to Supabase.

Supported file types: JPG/JPEG, PNG, WebP, AVIF, MP4, MOV and WebM. The existing browser import is capped at 512 MiB per file. Larger originals remain in Drive and may be previewed through the server proxy subject to Edge Function and Google Drive response limits.

## 8. Watermark logo and delivery quality

1. Open the event's **Watermark** tab.
2. Upload a transparent **PNG or WebP** logo (maximum 5 MB). The logo is stored in the event's Google Drive destination folder.
3. Enable/disable logo watermarking and choose position, opacity and logo width.
4. Choose **Original quality** or **Compressed delivery**. Compressed delivery exposes a maximum dimension and JPEG quality control.
5. Save the watermark settings.

Studio exports can generate a delivery copy from the original and transparent logo. For public client/guest downloads, when watermarking is enabled, the media proxy returns a private Drive thumbnail rendition instead of the full original; the browser applies the logo to that smaller source. This prevents the public download endpoint from returning the unwatermarked original, but can reduce the delivered resolution below the selected Original setting. The Drive source file is never modified. Screen capture remains possible.

## 9. Storage boundaries and recovery

- **Google Drive:** original photos/videos, Drive-native previews/thumbnails, watermark logos.
- **Supabase Postgres/Auth:** event/media metadata, Drive file IDs, access tokens (hashed), permissions, activity, consent and face-index descriptors.
- **Supabase Vault:** encrypted Google Drive refresh token; the application database stores only the Vault secret ID.
- **Supabase Storage:** no photo, video, thumbnail or watermark-logo uploads. The old `lens-previews` bucket is not used by the Drive-native gallery.
- **Browser IndexedDB:** local working copies used by studio tools and offline organisation. This is a cache, not the archive of record.

A production audit on 16 Dec 2026 found 383 Drive-backed media rows, zero rows with preview paths and zero objects in `lens-previews`. Do not run a legacy preview backfill. To restore the studio working cache on another browser, import the event's Drive folder again.

## 10. Current limitations

This connector is on-demand, not a background Drive watcher. Selected-folder guest permissions and playable/adaptive video streaming remain separate follow-up work. Client galleries and all-photo guest galleries render photos from Drive; selfie-only CatEye matches are constrained to recent, consented event matches. The studio must reconnect Drive if Google revokes the refresh token.
