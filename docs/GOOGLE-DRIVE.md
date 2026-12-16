# Google Drive setup

FRAMVIX Lens supports two separate Drive operations for each event:

1. **Source folder import** — connect an existing parent folder URL with read-only access, then import new/changed media and its subfolders on demand.
2. **Event media destination** — choose a parent folder with Google Picker. Lens creates a dedicated child folder named after the event and sends new original photos/videos directly there.

The two connections are independent. Source import never edits or deletes the original Drive files. New uploads never overwrite existing files. Media already linked to a Drive file is not uploaded again. After each successful original upload, the app prepares private photo preview derivatives; a failure in this separate step does not remove the Drive original.

## 1. Configure Google Cloud

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and select or create a project for FRAMVIX Lens.
2. Open **APIs & Services → Library** and enable both **Google Drive API** and **Google Picker API**.
3. Configure the OAuth consent screen. During local testing, keep the audience restricted and add the Google account you'll use under **Test users**.
4. Create an OAuth Client ID with application type **Web application**.
5. Add this development origin under **Authorized JavaScript origins**:
   - `http://localhost:5173`
6. Add the exact HTTPS Lens origin when a production host is configured.

The browser app uses Google Identity Services' token model. The app does not need an OAuth client secret or redirect URI. Never put a Google client secret in `.env.local` or any `VITE_*` variable.

## 2. Create a Picker API key

1. In the same Google Cloud project, open **APIs & Services → Credentials**.
2. Create an **API key**.
3. Restrict the key to your approved website referrers. For local development add:
   - `http://localhost:5173/*`
   - `https://docs.google.com/*` (Google Picker iframe)
4. Under API restrictions, restrict it to both **Google Picker API** and **Google Drive API**.
5. Find the numeric **Project number** on the Google Cloud project dashboard. This number is the Picker App ID; do not use the textual project ID.

## 3. Set environment variables

Keep the existing Supabase variables. Add the three Google values to the root `.env.local` file:

```dotenv
VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-google-api-key
VITE_GOOGLE_APP_ID=123456789012
```

The OAuth Client ID and API key are browser identifiers, not passwords. Never add a client secret. Keep `.env.local` out of Git.

Restart Vite after changing environment variables:

```powershell
npm run dev
```

## 4. Connect an existing source folder

1. Open a FRAMVIX Lens event.
2. Open **Google Drive**.
3. Paste the source folder URL, such as `https://drive.google.com/drive/folders/FOLDER_ID`.
4. Select **Connect source folder** and sign in with a Google account that can view the folder.
5. Select **Sync changes** to import new or changed media from the folder and its subfolders.

My Drive and Shared Drive folders are supported when the signed-in account has permission to view/download their media. Lens records the source Drive file ID, original link, modification time and associated FRAMVIX Lens media ID. When the same Drive file is modified, the existing event media record is refreshed instead of creating a duplicate. If an imported source file is later missing from Drive, Lens marks it as missing; the local copy is retained and is not deleted.

Supported media types: JPG/JPEG, PNG, WebP, AVIF, MP4, MOV and WebM. The Google account must be able to view and download the source files. Browser imports are capped at **512 MiB per file**; larger files remain safe in the source Drive folder and are skipped.

## 5. Choose a destination and upload original files

1. In the same event's **Google Drive** tab, select **Choose Drive folder**.
2. Google Picker opens with My Drive and Shared Drives available. Select the folder where this event's original files should be backed up.
3. Lens saves that folder as the event's original-upload destination.
4. Select **Upload originals**. Lens uploads local files which do not already have a Drive original reference.

Uploads use resumable 8 MiB chunks, so interrupted transfers can check the server-acknowledged byte range and resume from that point while the upload session remains valid. Each new Drive object gets event/media identifiers in its app properties. Lens stores the returned Drive file ID and web link against the existing media record.

Files already linked to a Drive file are not uploaded again. The current version does not replace or overwrite an existing Drive object when a local file is changed; use a separate file/version workflow for that case.

## 6. What is stored where?

- **Google Drive:** original photos and videos. Newly added files are uploaded to the event-specific child folder. The Drive account's available quota is used.
- **Supabase Auth + Postgres:** sign-in, event details/settings, folders, guest permissions, activity, media metadata/Drive references and private derivative paths. Original photo/video files are never uploaded to Supabase Storage.
- **Supabase private Storage (`lens-previews`):** compressed JPEG photo previews (max 1920px), 520px thumbnails and JPEG video posters. The bucket is non-public; client/guest delivery uses short-lived signed URLs.
- **Browser IndexedDB:** a local working copy/cache of imported and newly uploaded originals so the studio can preview, organise and process them. Browser storage quotas vary; this is not the archive of record.
- Drive source-folder sync preserves existing private derivative objects. It does not delete the client/guest gallery previews.
- Google OAuth access tokens and resumable upload session URLs remain in memory and are not written to IndexedDB or Supabase.

To restore media in another browser, connect the same source parent folder and choose **Sync changes**. For new uploads to be included in that refresh, keep the event destination folder inside the connected source parent (or connect the destination folder as a source). To generate/repair delivery derivatives for already imported originals, open the event's **Photos & Folders** tab and choose **Sync gallery previews**. That repair action can only process files currently available in the browser; import the Drive source folder first when necessary.

## 7. OAuth scope and production requirements

The source-folder connector requests `https://www.googleapis.com/auth/drive.readonly` so it can list and download media from a user-supplied folder and its subfolders. Google classifies this as a broad/restricted Drive scope; public/external production use may require Google OAuth verification and a security assessment.

The Picker destination flow requests the narrower `https://www.googleapis.com/auth/drive.file` scope, and the user explicitly selects the destination folder through Google Picker. This avoids requesting broad Drive write access. Keep the OAuth consent screen in testing while validating the connector and complete Google's applicable verification before public release.

This is a manual/on-demand connector. It does not watch folders in the background, run scheduled sync, store refresh tokens, perform unattended retry jobs or automatically overwrite remote files. Those capabilities need a trusted backend and a separate consent/security design.
