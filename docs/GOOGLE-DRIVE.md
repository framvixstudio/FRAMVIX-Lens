# Google Drive setup

FRAMVIX Lens currently supports an **on-demand, read-only import** from a Google Drive event folder. It does not upload to Drive, monitor the folder in the background or modify/delete source files.

## 1. Configure Google Cloud

1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a Google Cloud project for FRAMVIX Lens.
3. Open **APIs & Services → Library** and enable **Google Drive API**.
4. Configure the OAuth consent screen. During local testing, keep the audience restricted and add your own Google account under **Test users**.
5. Create an OAuth client with application type **Web application**.
6. Add the development origin under **Authorized JavaScript origins**:
   - `http://localhost:5173`
7. When a production Lens hostname exists, add that exact HTTPS origin too.

The connector uses the Google Identity Services token model, so it does not use an OAuth client secret or redirect URI in the browser app. Do not put a client secret in `.env.local` or any `VITE_*` variable.

## 2. Set the client ID locally

Copy the OAuth **Client ID** (not a client secret) and add it to the root `.env.local` file:

```dotenv
VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id.apps.googleusercontent.com
```

Keep the existing Supabase variables in the same file. Restart Vite after changing environment variables:

```powershell
npm run dev
```

## 3. Connect an event folder

1. Open a FRAMVIX Lens event.
2. Open **Google Drive**.
3. Paste the folder URL copied from Google Drive, for example `https://drive.google.com/drive/folders/FOLDER_ID`.
4. Select **Connect Google Drive**, choose the Google account that can access the folder and approve read-only access.
5. Select **Sync new files** to import supported photos and videos from that folder and its nested folders.

Supported file types: JPG/JPEG, PNG, WebP, AVIF, MP4, MOV and WebM. The Google account must already have permission to view and download the selected folder and its files.

## 4. What is stored where?

- Google Drive retains the source originals. Lens does not write to or delete Drive files.
- The current browser stores imported file copies in IndexedDB. Browser storage can be limited; large video files may use substantial local storage.
- Lens uploads compressed photo previews and thumbnails to its private Supabase bucket. It does not upload original media files to Supabase.
- The event stores the folder reference, connection time and imported file IDs. The short-lived OAuth access token stays in memory and is not written to the database or browser storage.

## 5. Scope and production requirements

The browser connector requests `https://www.googleapis.com/auth/drive.readonly` so it can list and download existing folders selected through a pasted URL. This is a broad Google Drive read-only scope. Keep the OAuth consent screen in testing while validating the integration; public/external production use may require Google's OAuth verification and policy review.

This version is manual/on-demand. It does not perform automatic folder watching, scheduled refresh, Drive-to-Lens background sync, uploads into Drive, resumable background jobs or server-side refresh-token storage. Those features require a trusted backend and an additional consent/security design.
