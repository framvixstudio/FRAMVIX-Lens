# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a standalone photography studio workspace for FRAMVIX Studio. It is separate from the FRAMVIX public portfolio website and does not reuse that website's database or deployment.

## Current local-first application

### Studio dashboard and event management
- Gallero-inspired light admin dashboard with FRAMVIX identity.
- All Galleries: totals, Ready/Completed/Uploading/In Selection filters, search, sorting, list/table and grid views.
- Event create/edit/search/status/update/delete.
- Event workspace with tabs for Basic Settings, Photos & Folders, Access Details, Cover Page & Themes, Face Search, Videos, Selections, Share QR & Links, and Activity & Analytics.
- Event settings: publish, selection maximum/deadline/lock, archive retention, download mode, screenshot watermark setting and guest registration rules.

### Media and guests
- Local photo/video upload, persistent IndexedDB media, previews, studio favourites, download/delete and event ZIP export.
- Event folders, filename search, multi-select, bulk move and bulk favourite.
- Guest registry with roles, per-event admin/screenshot/download/all-photo/blocked flags and Selfie Only / All Photos / Selected Folders access modes.
- Guest CSV export.
- Video-only manager.

### Gallery and client delivery
- Visual cover/theme editor with five layout presets, cover selection, typography, welcome message, brand visibility, colour controls and preview.
- Client gallery at /g/:event-slug/:token: wedding cover, event folders, photos/films, favourites, final selection, watermark overlays and downloads.
- Guest discovery at /guest/:event-slug/:token: registration preview, event-scoped CatEye selfie search and consent prompt.
- Separate client/guest links, copy, QR, pause/enable, regenerate, preview, download permissions and cover selection.
- Local event activity counts for views, downloads and AI searches.

### CatEye AI
- In-browser face indexing and event-only selfie matching preview.
- Guest opt-in before selfie processing; selfie is not saved.
- Candidate matches only; not identity verification.
- Clearable event face index.

**Live Connect is parked** for a later milestone. Camera Wi-Fi/FTP, USB/OTG and Android companion integration are not active.

## Important: local preview vs production sharing

The current app stores event records and media Blobs in IndexedDB in the browser profile. Client and guest links resolve against that same local browser data; they are for UX testing only. They are not internet-shareable and cannot be sent to actual clients yet.

A separate Lens Supabase project, server-side token verification, Edge Functions, private media previews and Drive originals are required for cross-device production galleries. Do not reuse the FRAMVIX website's framvix-production Supabase project.

## Database

- Active schema migration: supabase/migrations/20261216000100_initial_lens_schema.sql
- Setup and Edge Function contracts: docs/DATABASE-SETUP.md
- The old supabase/schema-draft.sql points to the active migration.
- The migration has not been applied to a database.

## Brand system

Studio admin: soft lavender/ivory surfaces with FRAMVIX orange/copper accents. Client wedding galleries: warm ivory, editorial typography and event-specific cover design. The official FRAMVIX logo is used in app and client layouts.

## Local development

Requirements: Node.js 22+ and npm.

~~~bash
git clone -b feature/studio-web-shell --single-branch https://github.com/framvixstudio/FRAMVIX-Lens.git
cd FRAMVIX-Lens
npm install
npm run dev
~~~

Open http://localhost:5173.

Preview routes:
- / — studio overview
- /events — All Galleries
- /events/<event-id> — event workspace and management tabs
- /g/<event-slug>/<token> — client gallery (same browser profile only)
- /guest/<event-slug>/<token> — guest discovery (same browser profile only)
- /cateye — studio CatEye AI index/search workspace

Verify before pushing:

~~~bash
npm run lint
npm run build
~~~

No Supabase environment file is required for the local-first preview.

## Local data and backups

Events, media Blobs, folders, guest records, settings, gallery design and face descriptors are stored in IndexedDB in the current browser profile. Client favourites and final selections are separate from studio favourites. Data does not sync across devices.

Use Settings → Download workspace backup regularly. The backup includes event/media metadata and files but deliberately excludes face descriptors; re-index after restore if permitted.

## Security and current limitations

- No hosted authentication or cross-device sync yet.
- Client/guest routes are local previews, not production access links.
- No private Drive originals or Supabase preview upload is active yet.
- No token-validation Edge Functions deployed yet.
- Face matching is experimental and requires consent, human review and a deletion/retention policy.
- Do not commit client photos, guest selfies, face embeddings, environment files, OAuth credentials or service-role keys.
- Before real guest biometrics or client media are used, make the GitHub repository private and complete the privacy/security review.
- Browser storage quotas vary; a ZIP backup is not an offsite backup.

Live Connect and camera integration remain deferred.
