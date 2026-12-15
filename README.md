# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a standalone studio workspace for FRAMVIX Studio. It is separate from the FRAMVIX public portfolio website and does not reuse that website's database or deployment.

## Current local-first application

- Gallero-inspired studio admin dashboard using FRAMVIX brand styling.
- Event management: create, edit, search, filter, sort and delete.
- Event workspace with client details, shoot notes, date, venue and media collection.
- Media library: upload photos/videos, preview, studio favourites, download and delete.
- Smart Galleries: event collections and media filters.
- Client Gallery portal at /g/:token: wedding cover, photos/films, client favourites, final selections and downloads.
- Guest Discovery portal at /guest/:token: event-scoped CatEye selfie search with explicit opt-in.
- Event sharing controls: separate client and guest links, copy, WhatsApp handoff, QR code, pause, regenerate, download permissions and cover selection.
- Event ZIP export and full workspace backup/restore.
- Settings: local storage usage, backup, restore and clear.

**Live Connect is intentionally parked** for a later milestone. Camera Wi-Fi/FTP and USB/OTG integration is not active.

## Important: local preview vs production links

The client and guest routes currently resolve tokens against IndexedDB in the browser that owns the event. They are for local UX testing only. A second phone/browser cannot access those local files.

Real online sharing requires the separate Lens Supabase project, server-side token validation, Edge Functions, private media storage and short-lived signed URLs. No existing FRAMVIX website database is reused.

The backend design draft is in:
- supabase/schema-draft.sql — reviewable SQL schema draft (not yet an applied migration)
- docs/DATABASE-SETUP.md — project, permissions, Edge Functions and credentials checklist

## Brand system

FRAMVIX identity: near-black/orange/copper for the studio workspace, and warm ivory/editorial styling for the client wedding gallery. The official FRAMVIX logo is used in the app shell and share pages.

## Local development

Requirements: Node.js 22+ and npm.

~~~bash
git clone -b feature/studio-web-shell --single-branch https://github.com/framvixstudio/FRAMVIX-Lens.git
cd FRAMVIX-Lens
npm install
npm run dev
~~~

Open http://localhost:5173.

Useful preview routes:
- / — studio admin
- /events — event list
- /events/<event-id> — event workspace and share controls
- /g/<event-slug>/<client-token> — client gallery (same browser profile only)
- /guest/<event-slug>/<guest-token> — guest selfie discovery (same browser profile only)

Verify before pushing:

~~~bash
npm run lint
npm run build
~~~

No Supabase environment file is required for the local-first preview.

## Local data model

Events, media records, uploaded media Blobs and face descriptors are stored in IndexedDB in the current browser profile. Client selection and favourites are separate from studio favourites. Data is not synchronized across devices or to a server.

Use **Settings → Download workspace backup** regularly. The ZIP contains event records and media files; face descriptors are deliberately excluded and must be re-indexed after restore.

## CatEye AI — experimental

CatEye AI uses an in-browser face model to detect faces and derive recognition descriptors. Guest selfies are processed in memory and are not saved.

Before indexing:
- Confirm guests have received clear notice and agreed to face indexing.
- Guests must actively opt in before selfie search.
- Search is limited to the selected event.
- Matches are possible matches, not proof of identity. Review results before delivery.
- The face index can be cleared per event.

This is experimental and must be validated against consented real event photography before operational use. Do not treat it as identity verification or an access-control system.

## Database and production setup

See docs/DATABASE-SETUP.md. The current SQL file is a draft for review, not an applied database migration. A new, separate Supabase project is needed. Do not use the existing framvix-production website project.

Frontend keys required after project creation:

~~~env
VITE_SUPABASE_URL=https://YOUR_LENS_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
VITE_APP_URL=http://localhost:5173
~~~

Never put a service-role/secret key in browser environment variables or Git.

## Current limitations

- No hosted authentication or cross-device synchronization yet.
- Client/guest URLs are browser-local previews, not internet-shareable production links.
- No cloud media upload or Google Drive connection yet.
- No public/private token-validation Edge Functions deployed yet.
- Live Connect and Android camera receiver are deferred.
- Browser storage quotas vary; maintain ZIP backups.
- First-time face model loading requires internet.

## Security

- Do not commit client photographs, guest selfies, face embeddings, environment files, API keys or OAuth secrets.
- Before using real guest media or biometrics, make the repository private and complete the privacy/security review.
- Never make client originals public in Storage or Drive.
- Do not claim legal compliance without a current legal review.

See docs/PRODUCT.md, docs/ARCHITECTURE.md, docs/CAMERA-COMPATIBILITY.md, docs/SECURITY-PRIVACY.md, docs/DATABASE-SETUP.md and docs/ROADMAP.md.
