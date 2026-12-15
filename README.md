# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a standalone, mobile-first studio workspace for FRAMVIX Studio. It is developed separately from the FRAMVIX public portfolio website and does not reuse that website's database or deployment.

## Current application

The current milestone is a **local-first studio webapp**:

- Dashboard with live counts, recent events and recent media.
- Event management: create, edit, search, filter by status, update status, archive and delete.
- Event workspace: client details, shoot notes, date, venue and media collection.
- Media library: upload photos/videos, preview, favourite, download and delete.
- Smart Galleries: event collections, filename search, photo/video/favourite filters.
- Event export: ZIP archive with event details and original uploaded files.
- CatEye AI: consent-gated event indexing and selfie search using an in-browser face model.
- Settings: workspace backup, restore, clear and browser storage usage.

**Live Connect is intentionally parked** for a later milestone. Camera Wi-Fi/FTP and USB/OTG integration is not active in this build.

## Brand system

The interface uses the FRAMVIX Studio identity: near-black surfaces, ivory typography, and orange/copper accents. The official horizontal studio logo is used in the application shell.

## Local development

Requirements: Node.js 22+ and npm.

~~~bash
git clone -b feature/studio-web-shell --single-branch https://github.com/framvixstudio/FRAMVIX-Lens.git
cd FRAMVIX-Lens
npm install
npm run dev
~~~

Open http://localhost:5173.

Verify before pushing:

~~~bash
npm run lint
npm run build
~~~

No environment file is required for this local-first milestone.

## Local data model

Events, media records, uploaded media Blobs and face descriptors are stored in the current browser profile using IndexedDB. Data is not synchronized to another device or to a server. Clearing browser site data or changing browser profiles can remove access to the workspace.

Use **Settings → Download workspace backup** regularly. The ZIP contains event records and media files; face descriptors are deliberately excluded and must be re-indexed after restore.

## CatEye AI — experimental

CatEye AI uses an in-browser face model to detect faces and derive recognition descriptors. Model assets are downloaded from the configured model CDN when needed. Processing is local to the browser after the model is loaded.

Before indexing:
- Confirm guests have received appropriate notice and agreed to face indexing.
- Only index an event when you have authority and a lawful basis to do so.
- Guests must actively opt in before selfie search.
- Selfies are processed in memory and are not saved to the local database.
- Search is limited to the selected event.
- Matches are possible matches, not proof of identity. Review results before delivery.
- The face index can be cleared per event.

This is an experimental studio feature. Thresholds and model behaviour need evaluation against real FRAMVIX event photography before operational use. Do not treat it as an access-control, identity-verification or attendance system.

## Current limitations

- No hosted backend, studio login or cross-device synchronization.
- No cloud media storage or Google Drive connection yet.
- No public guest links, online client access or WhatsApp automation yet.
- Live Connect and native Android camera receiver are deferred.
- Browser storage quotas vary by device/browser. Large wedding RAW/video libraries should not be treated as backed up just because they appear in the app.
- Face model assets are loaded from a third-party CDN; offline first-time setup is not yet supported.

## Security

- Do not commit client photographs, guest selfies, face embeddings, environment files, API keys, OAuth secrets or service-role keys.
- Real event files belong in the local browser workspace during this milestone, not in Git.
- Before real guest data or biometrics are used, configure the repository as private and complete the production privacy/security review.
- Do not claim legal compliance without a current legal review.

## Planned architecture

- Web workspace: React, Vite, TypeScript, Tailwind CSS.
- Local persistence: IndexedDB for this milestone.
- Face pipeline: browser-based face detection and descriptor matching, isolated by event.
- Later backend: separate Lens Supabase project with strict RLS.
- Later originals: FRAMVIX-owned Google Drive account.
- Later camera companion: Android / Kotlin.
- Deferred: Wi-Fi/FTP and USB/OTG ingestion.

See docs/PRODUCT.md, docs/ARCHITECTURE.md, docs/CAMERA-COMPATIBILITY.md, docs/SECURITY-PRIVACY.md and docs/ROADMAP.md.
