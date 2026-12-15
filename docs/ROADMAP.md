# FRAMVIX Lens — Development Roadmap

## Milestone 0 — Repository foundation
- [x] Establish product identity and boundaries
- [x] Document architecture and camera targets
- [x] Establish security/privacy baseline
- [ ] Bootstrap web application
- [ ] Add baseline lint/build checks

## Milestone 1 — Mobile-first studio shell
- [ ] Responsive navigation and dashboard
- [ ] Event list and event workspace
- [ ] Live Connect status/queue UI
- [ ] CatEye AI overview and guest-search preview
- [ ] Loading, empty, error and offline states

## Milestone 2 — Authentication and data model
- [ ] Separate Supabase project for Lens
- [ ] Owner-only authentication initially
- [ ] Events, media assets, upload jobs and audit events
- [ ] RLS tests and backup/export workflow

## Milestone 3 — Google Drive storage
- [ ] Least-privilege OAuth flow
- [ ] Server-side credential vault
- [ ] Event folder creation
- [ ] Resumable upload and checksum verification
- [ ] Private preview delivery

## Milestone 4 — Live Connect
- [ ] Nikon Z5II FTP prototype
- [ ] Android companion / native upload service
- [ ] Durable queue and retry
- [ ] USB/OTG import
- [ ] Z50, LUMIX S5 and D7200 adapters
- [ ] Real-device compatibility test matrix

## Milestone 5 — CatEye AI
- [ ] Face detection pipeline
- [ ] Recognition embedding model evaluation
- [ ] Event-scoped vector search
- [ ] Guest opt-in and selfie lifecycle
- [ ] Accuracy threshold evaluation and manual fallback
- [ ] Deletion/retention controls

## Milestone 6 — Gallery and client workflow
- [ ] Private QR/share links
- [ ] Gallery grid and full-screen viewer
- [ ] Favourites and selections
- [ ] Authorized download
- [ ] Video delivery
- [ ] WhatsApp share handoff

## Milestone 7 — Production readiness
- [ ] Security review
- [ ] Mobile browser and Android QA
- [ ] Camera event rehearsal
- [ ] Restore test
- [ ] Manual production deployment
