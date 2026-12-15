# FRAMVIX Lens — Product Brief

## 1. Product identity

**Name:** FRAMVIX Lens  
**Tagline:** Every frame. Found in seconds.  
**Owner:** FRAMVIX Studio  
**Product type:** Private, single-studio event photo workflow application.

FRAMVIX Lens is separate from the FRAMVIX public portfolio website. The two products may link to each other later, but have separate repositories, deployment and release lifecycles.

## 2. Primary outcomes

1. Get event photographs from supported cameras into an event gallery with minimal manual work.
2. Let guests discover their photographs through consent-based selfie search.
3. Deliver private, organized galleries to clients.
4. Keep original photo/video files in the studio's own Google Drive account.
5. Make daily event operations manageable from a phone.

## 3. Core modules

### CatEye AI
- Event-scoped face detection and face embedding generation.
- Guest selfie capture/upload with clear notice and affirmative consent.
- Similarity search only within the selected event.
- Results presented as possible matches with safe confidence thresholds.
- Guest opt-out, selfie deletion and face-index deletion.
- Manual fallback when no reliable match is available.

### Live Connect
- Receive images from supported camera transfer paths.
- Camera/device connection status and event selection.
- Persistent upload queue with progress, retry and duplicate detection.
- Resume/retry after network interruptions.
- Optimized gallery preview generation and asynchronous original sync to Drive.
- Explicit status for each camera body and each supported connection type.

### Smart Galleries
- Private event galleries, QR/link access and mobile-friendly viewing.
- Favourites and client selection.
- Authorized downloads and delivery status.
- Preview/original distinction.

### Drive Storage
- Connect the FRAMVIX-owned Google account with least-privilege OAuth.
- Use Drive as primary original-media storage.
- Keep Drive file IDs and metadata in the database, not the image/video bytes.
- Do not make full event folders public.

### Studio Workspace
- Event creation and camera assignment.
- Active upload monitoring.
- Gallery status, guest access, selection status and delivery tracking.
- Simple client/event metadata, without attempting to become a full generic CRM.

## 4. Explicitly out of scope initially

- Multi-studio subscriptions or SaaS tenancy.
- Equipment marketplace, rentals or freelancer marketplace.
- Complex accounting and payroll.
- Native iOS application.
- Paid AI API, paid notification platform or paid messaging gateway.
- A full public marketing website.
- Rebuilding the existing FRAMVIX portfolio/admin application.

## 5. MVP acceptance criteria

- Works comfortably on narrow mobile screens and desktop.
- No fake controls: all visible actions must work or be clearly marked as coming soon.
- Admin-only operations are protected at the backend with RLS or server-side authorization.
- Original media is never overwritten or automatically deleted.
- Uploads are deduplicated and have retry/error states.
- Guest selfie and face embeddings are event-scoped and deletable.
- Real camera compatibility is reported only after testing.

## 6. First delivery milestone

Create the app shell, navigation, dashboard, event workspace, Live Connect overview and CatEye AI overview using clearly labelled setup states. Do not pretend camera, AI or Drive integration is live before credentials and real-device testing are complete.
