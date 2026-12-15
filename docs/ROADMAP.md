# FRAMVIX Lens — Development Roadmap

## Milestone 0 — Repository foundation
- [x] Establish product identity and boundaries
- [x] Document architecture and camera targets
- [x] Establish security/privacy baseline
- [x] Bootstrap web application
- [x] Add lint, typecheck and production build checks

## Milestone 1 — Local-first studio workspace
- [x] FRAMVIX black, ivory and orange/copper visual system
- [x] Responsive desktop sidebar and mobile navigation
- [x] Dashboard with event/media counts and recent activity
- [x] Event create, edit, search, status filter, sort and delete
- [x] Event workspace with client details and studio notes
- [x] Local image/video upload and persistent IndexedDB media records
- [x] Gallery grid, preview, favourites, download and delete
- [x] Event ZIP export and full workspace backup/restore
- [x] Local storage usage information and destructive clear flow
- [x] Park Live Connect controls for a later milestone

## Milestone 2 — CatEye AI preview
- [x] Browser-side face model loading
- [x] Consent-gated, event-scoped photo indexing
- [x] Guest opt-in before selfie search
- [x] Selfie descriptors processed in memory and not saved
- [x] Event-only candidate matching
- [x] Clear face index for a selected event
- [ ] Validate model and thresholds with a consented test dataset
- [ ] Add match-review workflow and low-confidence fallback
- [ ] Review model maintenance, licensing and browser compatibility

## Milestone 3 — Separate Lens backend
- [ ] Create a separate Supabase project for Lens
- [ ] Owner authentication and session handling
- [ ] Events, media assets and audit-event schema
- [ ] RLS policies and automated policy tests
- [ ] Secure backup/export and restore testing
- [ ] Cross-device synchronization
- [ ] Migrate local workspace data safely

## Milestone 4 — Private media storage
- [ ] Least-privilege Google OAuth flow
- [ ] Server-side credential vault
- [ ] Private event folder creation
- [ ] Resumable original upload and checksum verification
- [ ] Authorized preview delivery
- [ ] Retention and deletion workflow

## Milestone 5 — Smart Galleries / client delivery
- [ ] Authenticated client access and event-scoped guest access
- [ ] Revocable private QR/share links
- [ ] Favourites and client selections
- [ ] Authorized downloads and delivery status
- [ ] Video delivery
- [ ] WhatsApp share handoff
- [ ] Online photo discovery page with privacy notice

## Milestone 6 — Live Connect (deferred)
- [ ] Nikon Z5II FTP prototype
- [ ] Android companion / native upload service
- [ ] Durable queue and retry
- [ ] USB/OTG import
- [ ] Z50, LUMIX S5 and D7200 adapters
- [ ] Real-device compatibility test matrix

## Milestone 7 — Production readiness
- [ ] Security and privacy review
- [ ] Mobile browser and Android QA
- [ ] Face-model accuracy review and threshold calibration
- [ ] Backup and restore rehearsal
- [ ] Camera event rehearsal
- [ ] Manual production deployment
