# FRAMVIX Lens — Development Roadmap

## Milestone 0 — Repository foundation
- [x] Establish product identity and boundaries
- [x] Document architecture and camera targets
- [x] Establish security/privacy baseline
- [x] Bootstrap web application
- [x] Add lint, typecheck and production build checks

## Milestone 1 — Local-first studio workspace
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
- [x] Client favourites and final photo selection
- [x] Selection limit, deadline and locked state enforcement in local preview
- [x] Download and screenshot-watermark display settings
- [x] Event-specific client and guest link previews with QR
- [x] Local activity counts for gallery views, downloads and searches
- [ ] Validate all flows in a second browser after backend is connected

## Milestone 3 — Separate Lens backend
- [x] Draft initial schema migration with owner/team, events, folders, media, guests and permissions
- [x] Draft RLS policies and private preview bucket
- [x] Private token and consent tables
- [ ] Create the new FRAMVIX Lens Supabase project
- [ ] Apply migration and validate RLS/Storage policies
- [ ] Owner authentication and session handling
- [ ] Deploy create/resolve/revoke gallery link functions
- [ ] Deploy registration and guest permission functions
- [ ] Deploy client selection/favourite functions
- [ ] Cross-device synchronization

## Milestone 4 — Private media storage
- [ ] Google Drive OAuth and server-side credential vault
- [ ] Original event folder creation and upload
- [ ] Private preview/thumbnail generation in Supabase Storage
- [ ] Signed URL delivery and access expiry
- [ ] Checksum verification, retry and retention workflow

## Milestone 5 — CatEye AI production pathway
- [x] Local browser model preview
- [x] Event-scoped local indexing and selfie search
- [x] Guest opt-in gate in the local portal preview
- [ ] Select/validate final model, license and thresholds
- [ ] Server-side consent and deletion workflow
- [ ] Production event-scoped face search with rate limits
- [ ] Match-review and low-confidence workflow

## Milestone 6 — Future studio modules
- [ ] Team invitations and fine-grained role checks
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
- [ ] Mobile browser and Android QA
- [ ] Face-model accuracy review and threshold calibration
- [ ] Backup and restore rehearsal
- [ ] Event delivery rehearsal
- [ ] Manual production deployment
