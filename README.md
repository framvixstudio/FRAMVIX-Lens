# FRAMVIX Lens

**Every frame. Found in seconds.**

FRAMVIX Lens is a private, mobile-first photography workflow product for FRAMVIX Studio. It is maintained separately from the FRAMVIX public portfolio website.

## Product scope

- **CatEye AI** — consent-aware selfie-based face recognition and event photo discovery.
- **Live Connect** — camera-to-gallery ingestion over validated Wi-Fi/FTP and USB/OTG workflows.
- **Smart Galleries** — private event galleries, optimized previews, guest access and client photo selection.
- **Google Drive storage** — the FRAMVIX-owned Drive account as the primary location for original media.
- **Studio workspace** — event setup, upload monitoring, gallery operations and delivery status.

This is a single-studio product for FRAMVIX Studio, not a multi-tenant SaaS platform.

## Build principles

1. Mobile-first UX; desktop is a companion workspace.
2. Keep original media in the studio's Google Drive account. Store file references and metadata in the application database.
3. Never expose Google Drive refresh tokens, service credentials or database service-role keys in browser code.
4. Keep galleries and source media private. Use the application as the authorization boundary.
5. Face matching is scoped to the active event and requires guest notice, consent, opt-out and deletion controls.
6. Treat face matches as possible matches, not guaranteed identity.
7. Keep camera adapters explicit and validate compatibility against real camera bodies before claiming support.
8. No paid API or paid infrastructure dependency in the initial build. Free-tier limits and local-computer availability must be documented.
9. No automatic production deployment on every Git push.

## Camera compatibility targets

- Nikon Z5II
- Nikon Z50
- Panasonic LUMIX S5
- Nikon D7200

Preferred connections: Wi-Fi/FTP and USB/OTG. Each body may have a different capability profile; do not assume one universal protocol.

## Planned architecture

- Web workspace: React, Vite, TypeScript, Tailwind CSS.
- Mobile camera companion: Android / Kotlin.
- Backend: Supabase Auth + PostgreSQL + RLS.
- Media originals: Google Drive API.
- Face worker: local Python worker for detection, embeddings and event-scoped similarity search.
- Face vector storage: PostgreSQL with pgvector, subject to availability and validation.
- Hosting: evaluate free-tier static hosting and lightweight server functions before launch.

## Repository structure

```text
apps/
  studio-web/       # Mobile-first FRAMVIX Lens web workspace
  live-connect/     # Android companion app (later milestone)
services/
  face-worker/      # Local CatEye AI worker
  drive-sync/       # Secure Drive integration contracts and worker
supabase/
  migrations/       # Versioned database schema and RLS
docs/
  PRODUCT.md
  ARCHITECTURE.md
  CAMERA-COMPATIBILITY.md
  SECURITY-PRIVACY.md
  ROADMAP.md
```

## Development status

Repository initialized with product and technical planning documents. The first implementation milestone is the mobile-first web shell. Google Drive, CatEye AI and camera integrations will be implemented in deliberate, testable milestones.

## Local development

The web app will be run from `apps/studio-web`. Setup instructions will be added once the app scaffold is committed.

## Security

Do not commit production environment files, private keys, Google OAuth client secrets, refresh tokens, Supabase service-role keys, guest selfies, face embeddings or original client photographs.
