# FRAMVIX Lens — Local Development & Smoke Test

This is the local validation runbook for the current production-backed Lens build. Use a development event and a small set of test photos first. Do not share real client/guest links until the end-to-end checks below pass.

## 1. Pull the latest code in VS Code (Windows / PowerShell)

Open the existing FRAMVIX Lens repository folder in VS Code. In the integrated terminal:

~~~powershell
git status
git switch main
git pull --ff-only origin main
~~~

If this is a fresh machine and the repository is not cloned yet:

~~~powershell
git clone https://github.com/framvixstudio/FRAMVIX-Lens.git
cd FRAMVIX-Lens
code .
~~~

Check the pulled revision:

~~~powershell
git log -1 --oneline
git status --short --branch
~~~

The working tree should be clean before testing.

## 2. Install packages and prepare .env.local

Use Node.js 22 or newer and npm.

~~~powershell
node --version
npm --version
npm install
~~~

Create .env.local only when it does not already exist. This preserves any existing local credentials:

~~~powershell
if (-not (Test-Path .env.local)) {
  Copy-Item .env.example .env.local
}
notepad .env.local
~~~

Set the project values:

~~~dotenv
VITE_SUPABASE_URL=https://phxlwsiapmyyotvgnvrb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME

VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
~~~

Get the Supabase publishable key from the FRAMVIX Lens project's Dashboard → Project Settings → API Keys. Do not use a service-role/secret key. Never put a Supabase secret, Google client secret, refresh token or database password into a VITE_* variable.

For Google Cloud, enable Google Drive API and Google Picker API. Add http://localhost:5173 to the OAuth Web Client's Authorized JavaScript origins. Restrict the Picker API key to the local referrer http://localhost:5173/* and the required Google APIs. VITE_GOOGLE_APP_ID is the numeric Google Cloud project number, not the textual project ID. Full instructions: GOOGLE-DRIVE.md.

After editing .env.local, restart Vite so the new values load.

## 3. Run local checks and start Vite

~~~powershell
npm run lint
if ($LASTEXITCODE -ne 0) { throw "Lint failed. Fix errors before testing." }

npm run build
if ($LASTEXITCODE -ne 0) { throw "Production build failed. Fix errors before testing." }

npm run dev
~~~

Open http://localhost:5173.

Sign in with the FRAMVIX Lens Supabase owner account. A first-time account can be registered on the sign-in screen if the project's Auth settings allow it.

## 4. Prepare a safe test event

Create a new test event rather than changing a live client event. Use a few sample JPG/PNG photos and one short MP4/MOV clip. Connect a Google Drive destination folder for the event.

Recommended first pass: one small JPEG, then three to five photos. This confirms the complete original/derivative flow without pushing a large library before storage and permissions are verified.

## 5. Verify original + private preview storage

1. Open the event's Photos & Folders tab.
2. Upload the test JPEG.
3. Complete Google's OAuth prompt. Confirm that the original file appears in the event-specific child folder in Google Drive.
4. Wait for the upload result. A successful photo should report that its private gallery preview is ready.
5. In the Supabase Dashboard, open Storage → lens-previews. Confirm a private preview and thumbnail object exist under the owner/event/media path.
6. In Table Editor → media_assets, locate the media row. Confirm:
   - storage_provider = google_drive
   - drive_file_id is populated
   - preview_bucket = lens-previews
   - preview_path and thumbnail_path are populated
   - processing_status = ready

The original image must remain in Google Drive. Supabase Storage receives only compressed JPEG derivatives, not the original photo/video file. The lens-previews bucket must remain non-public.

Try importing the same test photo from the event's Google Drive source folder. It should reuse the existing media identity instead of creating a duplicate. Run source sync again and confirm that existing private preview objects are preserved.

## 6. Repair older Drive photos

Existing Drive-backed photos may have metadata but no shareable private preview. The production audit on 16 December 2026 found 383 such photo rows.

To backfill them:

1. Open the event → Google Drive tab.
2. Connect the parent source folder (or the destination folder that contains the event's child folder).
3. Choose Sync changes to download/import those originals into the current browser's IndexedDB cache.
4. Open Photos & Folders.
5. Click Sync gallery previews.
6. Keep the browser tab open while the previews are generated and uploaded. Review the final success/failure counts.

The repair action only processes files currently available in this browser. It does not run unattended on the server or download Drive originals in the background. Reconnect/import the source folder first if the current browser has no local copy.

For a large wedding, start with a small subset, verify storage usage and the resulting private gallery, then process the remaining files in batches.

## 7. Verify client gallery

1. Publish the test event.
2. Open Share QR & Links and generate a fresh secure client link.
3. Open it in an Incognito/InPrivate window.
4. Confirm the page displays the photo preview and that the browser does not receive a raw Google Drive URL.
5. Add a favourite. Confirm it appears in Event Studio → Selections.
6. Set the workflow to Final selection open. Select a photo and confirm it appears in the studio's final selections.
7. Set a maximum selection count and verify the limit. Lock the final selection and verify further selection changes are rejected.
8. Test permitted watermarked download and verify the activity counter updates.
9. Revoke/rotate the client link. The old link must stop resolving.

The signed preview URLs are short-lived. Refresh the gallery if an old preview URL expires.

## 8. Verify guest registration and CatEye

1. In Event Studio → Face Search, review the studio notice/consent statement and index the test event photos.
2. Confirm the studio acknowledgement is recorded before face descriptors are synced to the private event index.
3. In Share QR & Links, enable guest discovery and generate a fresh guest event link.
4. Open the guest link in a separate Incognito/InPrivate window.
5. Complete the configured registration fields. Confirm a separate individual guest token is created.
6. Choose a single-person selfie and read/accept the selfie-search notice.
7. Confirm possible matches are returned from this event only.
8. Favourite one matched photo and verify it appears in Event Studio → Selections → Guest CatEye favourites.
9. Start a second search. The previous result set should no longer be eligible for favourites/downloads.
10. Test an allowed watermarked download, then withdraw selfie-search consent and verify the search stops.
11. Block the guest or revoke/rotate the event guest link. Confirm that access fails closed.

The guest selfie file is processed in the browser and is not uploaded. Only its one-time numeric face descriptor is sent for event-scoped matching. CatEye results are possible matches, not identity verification. Current server rate limits apply.

## 9. Video limitation

A Drive-backed video currently gets a private JPEG poster for the studio UI. Playable client/guest video preview, transcoding, streaming and adaptive delivery are not implemented yet. Do not treat a poster as a playable video or promise public video playback.

## 10. Record test results

Before considering the release ready, record:

- [ ] Studio sign-in and owner-only event isolation
- [ ] Google OAuth and event Drive destination
- [ ] Original upload reaches the correct Drive event folder
- [ ] Private JPEG preview + thumbnail appear in lens-previews
- [ ] Drive source import does not create duplicate media rows
- [ ] Re-running Drive source sync preserves existing preview paths/objects
- [ ] Existing Drive photos can be backfilled with Sync gallery previews
- [ ] Client gallery works in another browser
- [ ] Client favourites/final selection sync to Event Studio
- [ ] Guest registration and separate individual token
- [ ] Guest consent, CatEye search, latest-search-only rule and withdrawal
- [ ] Guest favourites/download permission and activity logging
- [ ] Guest/client link revocation and blocked guest denial
- [ ] Private bucket remains non-public and raw Drive URLs are never sent to guests
- [ ] Mobile browser layout and image downloads

Do not enable public sharing for real events until the second-browser/mobile checks and privacy review are complete.
