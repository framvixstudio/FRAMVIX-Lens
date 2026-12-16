# FRAMVIX Lens — Development Roadmap

## Milestone 0 — Repository foundation
- [x] Establish product identity and boundaries
- [x] Document architecture and camera targets
- [x] Establish security/privacy baseline
- [x] Bootstrap web application
- [x] Add lint, typecheck and production build checks

## Milestone 1 — Studio workspace
- [x] FRAMVIX brand system and Gallero-inspired admin layout
- [x] Dashboard overview and All Galleries table/grid
- [x] Status filters, search, sort, event counts and inline status updates
- [x] Event create/edit/search/status/delete
- [x] Multi-tab Event Studio workspace
- [x] Basic settings: publishing, selection limits/deadline/lock, downloads and guest registration policy
- [x] Photos & Folders: local upload, folders, filters, multi-select and bulk actions
- [x] Access Details: guest registry, roles and individual permission controls
- [x] Cover Page & Themes: presets, cover image, copy, logo, colours and preview
- [x] Videos manager
- [x] Shortlist/final selection workflow and lock/reopen controls
- [x] Event activity and analytics preview
- [x] Local face indexing and event-scoped CatEye AI preview
- [x] Local IndexedDB backup/restore, event ZIP export
- [x] Live Connect marked as deferred

## Milestone 2 — Client and guest portal preview
- [x] Client wedding gallery with event cover design and folder filters
- [x] Guest discovery page with registration preview and selfie opt-in
- [x] Client favourites and final photo selection (local preview)
- [x] Selection limit, deadline and locked state enforcement in local preview
- [x] Download and screenshot-watermark display settings
- [x] Per-event delivery watermark controls (text, position, opacity, size and colour)
- [x] Permanent image watermark for client/guest downloads and event ZIP exports (originals untouched)
- [x] Event-specific client and guest link previews with QR
- [x] Local activity counts for gallery views, downloads and searches
- [ ] Validate event links in a second browser after token APIs and cloud media are connected

## Milestone 3 — Separate Lens backend
- [x] Create the dedicated FRAMVIX Lens Supabase project in Mumbai
- [x] Apply initial schema migration (events, folders, media, guests, permissions and activity)
- [x] Apply RLS hardening migration and private preview bucket policy
- [x] Verify RLS enabled on all 13 application tables
- [x] Run Supabase advisor checks (no warning-level findings at last check)
- [x] Add Supabase Auth email/password owner sign-in and sign-up UI
- [x] Initialize owner studio profile after authentication
- [x] Add generated Supabase TypeScript database types
- [x] Add cloud persistence for event metadata/settings, folders, guest access records and activity
- [ ] Test owner/editor/viewer permissions with separate Auth users
- [x] Add secure gallery-access Edge Function source for authenticated create/revoke and token resolution
- [x] Add service-role-only token RPC migration; store only SHA-256 digests
- [x] Add private client-preview signed URL delivery (5-minute expiry) in Edge Function source
- [x] Add Deno typecheck and helper tests to GitHub Actions
- [x] Apply secure gallery-access migration to the Lens production database
- [x] Deploy gallery-access Edge Function v3
- [ ] Verify owner/admin/public token flows with authenticated and anonymous-key smoke tests
- [x] Connect Share Access UI to create, rotate and revoke secure client links
- [x] Connect Client Gallery to resolve tokens and render private cross-device previews
- [ ] Complete owner/public token smoke tests in a second browser and on mobile
- [ ] Enable Supabase Auth leaked-password protection in Authentication settings
- [x] Implement guest event-link registration and individual bearer tokens
- [x] Implement explicit guest selfie-search consent, withdrawal and event-scoped search rate limits
- [x] Implement private event face-index sync with studio notice acknowledgement
- [x] Implement client selection/favourite and guest favourite token APIs
- [x] Sync client/guest favourites and selections into the studio event workspace
- [x] Record client gallery views and authorized downloads server-side
- [x] Apply guest/CatEye/client-actions migration to the Lens production database
- [x] Deploy `gallery-access` Edge Function v3
- [x] Regenerate Supabase TypeScript database types after schema rollout
- [x] Add indexes for uncovered foreign-key columns across public/private schemas
- [ ] Complete authenticated guest/public client smoke tests in a second browser and mobile

## Milestone 4 — Private media storage
- [x] Private photo preview (1920px JPEG) and 520px thumbnail upload to Supabase Storage
- [x] Automatically prepare private derivatives after new Drive uploads and Drive-folder imports
- [x] Add an Event Studio action to repair missing previews for locally imported Drive originals
- [x] Preserve private preview derivatives when Drive source folders are synced
- [x] Paginated cross-device preview hydration with bounded concurrency
- [x] Private preview deletion and media metadata cleanup
- [x] Google OAuth read-only connection to a pasted event folder link
- [x] On-demand recursive Drive folder import for supported photos/videos
- [x] Persist Drive source folder, destination folder and imported file manifest with event metadata
- [x] Detect new/changed/missing source files without deleting local copies
- [x] Google Picker destination selection with least-privilege `drive.file` OAuth scope
- [x] Resumable 8 MiB chunk upload of local original media to a selected Drive folder
- [x] Store Drive file IDs/original links with media metadata, including video references
- [ ] Background Drive watching and server-side credential vault for unattended sync
- [ ] Move imported source originals out of browser storage after a resumable transfer is verified
- [x] JPEG poster generation and private upload for Drive-backed videos
- [ ] Playable video preview generation, streaming and delivery
- [x] Signed URL delivery for secure client gallery previews (5-minute expiry)
- [x] Implement guest registration, consent and signed match-photo delivery
- [x] Deploy guest registration, consent, CatEye and signed match-photo APIs
- [ ] Verify with real guest/public token flows
- [ ] Server-managed resumable upload jobs, checksum verification, background retry and retention workflow
- [ ] Replace/update remote Drive originals when local files change
- [ ] Migrate local media metadata and blobs safely

## Milestone 5 — CatEye AI production pathway
- [x] Local browser model preview
- [x] Event-scoped local indexing and selfie search
- [x] Guest opt-in gate in the local portal preview
- [ ] Select/validate final model, license and thresholds
- [x] Implement server-side studio notice acknowledgement, guest opt-in/withdrawal and face-index deletion
- [x] Implement production event-scoped face search and per-session rate limits
- [x] Invalidate prior CatEye results on each new guest search
- [x] Deploy event-scoped face search, studio indexing consent and deletion path
- [ ] Complete accuracy/privacy review and threshold calibration
- [ ] Match-review and low-confidence workflow

## Milestone 6 — Future studio modules
- [ ] Team invitations and fine-grained role management
- [ ] Guest upload and moderation
- [ ] WhatsApp notifications
- [ ] Payment-enabled photo selling
- [ ] Reels and personalized video delivery
- [ ] CRM, enquiries, quotations and invoices

## Milestone 7 — Live Connect (deferred)
- [ ] Nikon Z5II FTP prototype
- [ ] Android companion / native upload service
- [ ] Durable queue and retry
- [ ] USB/OTG import
- [ ] Z50, LUMIX S5 and D7200 adapters
- [ ] Real-device compatibility test matrix

## Milestone 8 — Production readiness
- [ ] Security and privacy review
- [ ] Second-browser and mobile browser QA
- [ ] Face-model accuracy review and threshold calibration
- [ ] Backup and restore rehearsal
- [ ] Event delivery rehearsal
- [ ] Manual production deployment
