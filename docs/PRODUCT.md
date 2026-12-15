# FRAMVIX Lens — Product Brief

## 1. Product identity

**Name:** FRAMVIX Lens  
**Tagline:** Every frame. Found in seconds.  
**Owner:** FRAMVIX Studio  
**Product type:** Standalone, single-studio photography workflow application.

FRAMVIX Lens is separate from the FRAMVIX public portfolio website. It has its own repository, release lifecycle, and planned backend. The portfolio website may link to Lens later, but Lens must not reuse the website's production database or credentials.

## 2. Current delivery mode

The first usable milestone is a local-first web application:
- React + Vite + TypeScript + Tailwind
- IndexedDB stores event records and original uploaded media in the current browser profile
- Events, event-specific media collections and ZIP export/backup
- Experimental, consent-gated CatEye AI in the browser
- Live Connect is parked and not active

Local-first mode is suitable for UI workflow validation and small test libraries. It is not a cloud gallery, cross-device backup, or production studio account system.

## 3. Primary outcomes

1. Organise event photography and client details in an event workspace.
2. Let guests discover possible event photographs through an opt-in selfie workflow.
3. Deliver private, organised galleries to clients in a later hosted milestone.
4. Keep original media in storage controlled by FRAMVIX Studio.
5. Make everyday event operations manageable from a phone.

## 4. Core modules

### Studio Workspace
- Overview dashboard with event and media metrics.
- Event create/edit/search/status/sort/delete.
- Client name, contact, date, venue and shoot notes.
- Local event media library.

### CatEye AI
- Event-scoped face detection and face descriptor generation.
- Explicit studio confirmation of guest notice/consent before indexing.
- Guest opt-in before each selfie search.
- Selfie processed in memory and not persisted.
- Similarity search only within the selected event.
- Possible matches, not identity verification.
- Face index deletion per event.
- Experimental until accuracy and threshold checks pass on consented real-world test data.

### Smart Galleries
- Event collections, grid preview and full-screen media viewer.
- Filename search and photo/video/favourite filters.
- Favourite, download and delete operations.
- Event ZIP export.
- Online client/guest access is a later backend milestone, not active in local mode.

### Local Data Safety
- IndexedDB storage in the current browser profile.
- Full workspace ZIP backup and restore.
- Backup excludes face descriptors; restored events must be re-indexed for CatEye.
- Clear workspace action with two-step confirmation.

### Google Drive Storage (planned)
- Connect the FRAMVIX-owned Google account using least-privilege OAuth.
- Keep original photo/video storage private.
- Store authorized media references and application metadata separately.
- Never expose credentials or unrestricted Drive folders.

### Live Connect (deferred)
- Camera-to-gallery ingestion over validated Wi-Fi/FTP and USB/OTG paths.
- Android companion app for reliable transfer queue and retry.
- Camera body and connection support must be tested separately.

## 5. Explicitly out of scope initially

- Multi-studio subscriptions or SaaS tenancy.
- Public marketing website.
- Rebuilding the existing FRAMVIX portfolio/admin application.
- Complex accounting, payroll or equipment marketplace.
- Native iOS application.
- Paid AI API or paid messaging gateway.
- Automated production deployment on every Git push.

## 6. MVP acceptance criteria

- Responsive on narrow mobile screens and desktop.
- Visible local features work; unavailable integrations are clearly marked as planned.
- Events and uploaded media persist across page reloads in the same browser profile.
- Original media is never overwritten automatically.
- Event ZIP and workspace backup work.
- Face indexing and selfie search are event-scoped and require affirmative consent.
- Selfies are not stored; face indexes can be cleared.
- Face matches are never presented as definitive identity proof.
- Real camera compatibility is reported only after testing.
