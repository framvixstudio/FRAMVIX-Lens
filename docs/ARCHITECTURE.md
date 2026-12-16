# FRAMVIX Lens — Architecture

## Production architecture

FRAMVIX Lens is a standalone React + Vite + TypeScript workspace for photography studios. Its dedicated Supabase project is separate from the public FRAMVIX website database.

```text
Studio browser
  |-- React/Vite workspace, gallery UI, CatEye face detection
  |-- IndexedDB: optional working/recovery cache
  |
  +--> Supabase Auth + Postgres
  |      |-- Owner/team-scoped events, folders, settings and activity
  |      |-- Media metadata + Google Drive file IDs
  |      |-- Hashed gallery tokens, permissions and consent records
  |      |-- Event-scoped face descriptors and recent match records
  |
  +--> Supabase Edge Functions
  |      |-- gallery-access-drive: share-token resolve, client/guest actions
  |      |-- drive-media: authorization + private Drive media proxy
  |      |-- drive-connect: authenticated server-side Google OAuth
  |
  +--> Supabase Vault
  |      |-- Encrypted per-studio Google Drive refresh token
  |
  +--> Studio Google Drive
         |-- Original photos/videos and watermark logos
         |-- Event-specific folders
         |-- Drive thumbnail renditions for gallery previews
```

## Media source of truth

Google Drive is the archive of record for original photos and videos. Supabase stores metadata and references; it does not store photo/video bytes or generated preview derivatives. IndexedDB may keep local recovery/working copies for editing and offline organisation, but it is not a backup.

New uploads use the browser's resumable Drive upload flow. Existing Drive folders can be imported on demand; the sync stores metadata and Drive file IDs so another browser can reconnect and rebuild its local working cache.

## Access and delivery

- Studio media requests require a valid signed-in Lens user and an owner/team authorization check.
- Client and guest links are high-entropy bearer tokens. Only SHA-256 token digests are stored in Postgres.
- Public event metadata and gallery actions are resolved through `gallery-access-drive`; raw Drive file URLs are not returned to public gallery pages.
- `drive-media` checks the share token, event, guest session/match or studio membership before retrieving a Drive file with the owner's Vault-backed refresh token.
- Downloads are audited and counted in the media proxy before bytes are returned. The browser does not control whether a download is recorded.
- Public gallery downloads are currently photo-only. Guest video streaming/adaptive playback and selected-folder guest access are follow-up work.

## Google OAuth

The browser upload/import path uses Google Identity Services and Google Picker. A separate server-side authorization-code flow connects the studio Drive account. The OAuth state is stored as a digest, expires after ten minutes, is single-use, and must be consumed by the same authenticated actor who started it.

The server refresh token is encrypted in Supabase Vault. The application database stores only the Vault secret ID. Required Edge Function secrets are `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`. The redirect URI must exactly match the HTTPS app callback ending in `/drive/callback` (localhost is allowed for development).

## CatEye AI

Face detection and query-selfie processing run in the browser. The guest selfie file is not uploaded; only a transient 128-number descriptor is sent for matching. Event face descriptors are stored in private, event-scoped tables. Search requires a recorded studio event-index acknowledgement and an affirmative guest opt-in tied to the session and notice version. Search matches expire and are suggestions, never identity verification or a standalone access credential.

The feature still needs a documented retention schedule, age/guardian rules, deletion/opt-out workflow and legal/privacy review before broad public use. Do not claim legal compliance from the engineering controls alone.

## Watermark and delivery quality

Watermark settings and the transparent logo are stored with event metadata/Drive media. Studio exports can fetch the original and create a client-side delivery copy. For public client/guest downloads, when watermarking is enabled, `drive-media` deliberately serves a private Drive thumbnail rendition rather than the original file, so the browser cannot bypass the watermark by directly saving the original from the download endpoint. That may reduce delivered resolution to the Drive thumbnail size; this is an intentional protection/quality trade-off. Without watermarking, downloads are permission checked and return the original photo. Screen capture remains possible.

## Operational boundaries

- Source-folder sync is manual/on-demand, not a background Drive watcher.
- Google OAuth `drive.readonly` may require Google verification for external public users.
- Videos are preserved in Drive and can be managed by the studio, but guest/client video streaming is not complete.
- Gallery resolution currently caps each response at 500 photos; pagination is still required for larger galleries.
- Supabase, Google Drive and browser storage have quotas; do not promise unlimited storage or bandwidth.
- Workspace ZIP backup is not a substitute for a tested cloud backup/restore process.
