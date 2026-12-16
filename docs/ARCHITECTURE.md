# FRAMVIX Lens — Architecture

## Current application

FRAMVIX Lens is a standalone React + Vite + TypeScript studio workspace. It uses a dedicated FRAMVIX Lens Supabase project, separate from the public FRAMVIX website database.

```text
FRAMVIX Lens Studio
  |-- Auth / Dashboard / Events / Event Studio
  |-- Photo & Video manager / Folders / Guest controls
  |-- Watermark editor / Event Google Drive connector
  |-- CatEye AI (browser-side preview)
  |
  +--> Supabase Auth + Postgres
  |      |-- Owner-scoped event metadata, folders, guests and activity
  |      |-- Event settings in custom_settings JSON
  |
  +--> Supabase Auth + Postgres
  |      |-- Owner-scoped event/settings/guest/activity metadata
  |      |-- Media metadata and Google Drive file references only
  |
  +--> IndexedDB (current browser profile)
  |      |-- Local working copies/cache of imported and uploaded media
  |      |-- Local face descriptors and preview state
  |
  +--> Google Drive (user's own account)
         |-- Original photos/videos in event-specific folders
         |-- Read-only, on-demand source import and direct original uploads
```

## Frontend and local media

The application uses React, Vite, TypeScript, Tailwind CSS and IndexedDB. Event metadata and selected event settings sync to the dedicated Lens Supabase project when a studio owner signs in. Original photo/video Blobs continue to be stored in the current browser's IndexedDB; browser storage quotas vary, so a browser profile is not a permanent archive.

New photo and video uploads are sent directly to the event-specific folder in the owner's Google Drive using the resumable upload API. Source-folder imports download a local working copy from Drive. The original media bytes are not uploaded to Supabase Storage; Supabase stores event/media metadata and Drive file references only. IndexedDB retains a local working copy for the current browser so the studio UI can preview and process media.

## Event watermarking

Each event can store a watermark configuration in the `events.custom_settings` JSON field. The delivery renderer creates a new JPEG copy for image downloads and event ZIP exports, applying the configured text, position, opacity, size and colour. It does not mutate the source Blob, indexed original or cloud preview. Videos are not watermarked by this image renderer. Browser screenshot overlays are a separate deterrence feature and cannot fully prevent screenshots.

## Google Drive

Each event can have two independent Drive connections:

- **Source folder:** the operator pastes an existing Drive folder URL. The connector uses Google Identity Services with the `drive.readonly` scope, recursively lists supported media, imports new/changed files on demand and records imported Drive file IDs. Changed files update the matching Lens media record. Missing remote files are flagged in the import manifest but their local copies are retained.
- **Event upload destination:** the operator chooses a parent folder through Google Picker. Lens creates or reuses an event-specific child folder under that parent. New photo/video uploads are sent directly to this child folder with the narrower `drive.file` scope and resumable 8 MiB chunks. Existing remote objects are not overwritten.

The integration uses the Drive API and Google Picker API from the browser:

- `VITE_GOOGLE_CLIENT_ID` is the OAuth Web Client ID.
- `VITE_GOOGLE_API_KEY` is a referrer/API-restricted Picker API key.
- `VITE_GOOGLE_APP_ID` is the numeric Google Cloud project number.
- The source scope `drive.readonly` is broad/restricted and may require Google OAuth verification for public production use. The destination scope `drive.file` limits write access to user-selected/app-used files.
- Short-lived access tokens and resumable upload session URLs remain in memory. No Google password, client secret or refresh token is stored in IndexedDB or Supabase.
- Drive folder references are saved in event `custom_settings`; media Drive file IDs and original links are saved in `media_assets`.
- Source imports are capped at 512 MiB per file in the browser. Large originals remain in Drive and are skipped.
- Source sync is manual/on-demand. New uploads are sent to Drive when the operator adds media after configuring an event folder. Background folder watching, scheduled source sync, unattended retries and server-side credential storage are not implemented yet.
- To restore media on another browser, connect the same parent source folder and run **Sync changes**; the browser will download a local working copy from Drive.

See [Google Drive setup](./GOOGLE-DRIVE.md) for the Cloud Console configuration and workflow.

## Client and guest delivery status

The client and guest gallery pages currently remain local preview workflows. Their existing share tokens are not yet validated by production server-side APIs, and the browser does not yet have a secure public-gallery delivery endpoint for private cloud previews. Do not publish these preview URLs as production client delivery links. Production delivery requires token create/resolve/revoke functions, signed or authenticated private media URLs, event/guest permissions, server-side selection/favourite writes and access expiry.

## CatEye AI

The current face model runs in the browser. The operator selects one event and confirms appropriate notice/consent before indexing; guest selfies are processed in memory and are not saved. Descriptors remain local to the browser and are not synchronized to other studio devices. Matches are suggestions for manual review, never identity verification or an access-control factor.

## Camera ingestion

Live Connect remains deferred. Each camera transport should be implemented as a separate adapter with a common ingestion queue. FTP, Wi-Fi import and USB/OTG need real-device compatibility testing; a browser tab is not a reliable universal background camera receiver.

## Privacy and security

- Keep all Supabase secret/service-role keys on trusted servers, never in browser environment variables.
- Keep event records and storage objects owner-scoped with RLS.
- Do not commit OAuth client secrets, user media, face descriptors or access tokens.
- Request explicit guest opt-in for selfie search; retain no selfie.
- Add public-gallery token validation, signed preview URLs, access expiry, audit trails and retention controls before external event delivery.
- Provide deletion and backup/restore workflows before production rollout.

## Free-tier operating model

Supabase, Google Drive and browser storage all have limits and quotas. Do not promise unlimited storage, bandwidth, unattended transfer or background camera ingestion.
