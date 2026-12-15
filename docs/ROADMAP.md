# FRAMVIX Lens — Development Roadmap

## Milestone 0 — Repository foundation
- [x] Establish product identity and boundaries
- [x] Document architecture and camera targets
- [x] Establish security/privacy baseline
- [x] Bootstrap web application
- [x] Add lint, typecheck and production build checks

## Milestone 1 — Local-first studio workspace
- [x] FRAMVIX black, ivory and orange/copper admin visual system
- [x] Gallero-inspired light admin layout and responsive navigation
- [x] Dashboard with event/media counts and activity widgets
- [x] Event create, edit, search, status filter, sort and delete
- [x] Event workspace with client details and studio notes
- [x] Local image/video upload and persistent IndexedDB media records
- [x] Gallery grid, preview, studio favourites, download and delete
- [x] Event ZIP export and full workspace backup/restore
- [x] Local storage usage information and destructive clear flow
- [x] Park Live Connect controls for a later milestone

## Milestone 2 — Client and guest portal preview
- [x] Event-specific client and guest bearer-token links (local preview only)
- [x] Client wedding gallery route with cover, collection, films and photo viewer
- [x] Client favourites and final delivery selections
- [x] Guest selfie-discovery route with affirmative opt-in
- [x] Link copy, WhatsApp handoff and SVG QR generation
- [x] Pause and regenerate links in local preview
- [x] Per-event download permission toggles and cover selection
- [x] Draft separate Supabase schema, RLS and storage policies
- [ ] Validate second-browser/second-device behaviour after backend is connected

## Milestone 3 — Separate Lens backend
- [ ] Create a new Supabase project for Lens (do not reuse website project)
- [ ] Owner authentication and session handling
- [ ] Apply reviewed SQL schema as a CLI-generated migration
- [ ] Validate RLS and Storage policies with test users
- [ ] Deploy create/resolve/revoke gallery-link Edge Functions
- [ ] Deploy client selection/favourites Edge Function
- [ ] Cross-device synchronization
- [ ] Migrate local workspace data safely

## Milestone 4 — Private media storage
- [ ] Least-privilege Google OAuth flow or private Supabase media storage
- [ ] Server-side credential vault
- [ ] Private event folder/object creation
- [ ] Resumable original upload and checksum verification
- [ ] Authorized preview delivery with short-lived signed URLs
- [ ] Retention and deletion workflow

## Milestone 5 — CatEye AI production pathway
- [x] Local browser model preview
- [x] Event-scoped local indexing and guest selfie match preview
- [ ] Select final model and validate licensing/accuracy with consented test data
- [ ] Build server-side event-scoped face search
- [ ] Add consent audit, opt-out and deletion workflows
- [ ] Review rate limits, retention and match-review workflow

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
