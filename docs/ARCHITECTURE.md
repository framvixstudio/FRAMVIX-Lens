# FRAMVIX Lens — Architecture

## System overview

```text
Supported cameras
  |-- Wi-Fi / FTP
  |-- USB / OTG
  |-- approved device import
  v
Live Connect receiver / Android companion
  v
Secure ingestion endpoint
  |-- file validation
  |-- checksum + duplicate detection
  |-- upload queue and retry state
  |-- preview generation
  |-- original-media sync
  v
Private event media index
  |-- Google Drive file IDs (originals)
  |-- optimized previews/cache (implementation decision pending)
  |-- Supabase metadata and permissions
  v
Private event gallery
  |-- guest QR/link access
  |-- client selection and delivery
  |-- CatEye AI selfie search
```

## Frontend

React + Vite + TypeScript + Tailwind CSS. Build mobile-first and use a reusable component system. The web application is the control plane for studio operations and guest galleries.

## Backend

Supabase Auth and PostgreSQL with Row Level Security. Every studio-owned entity must have explicit authorization. Do not rely on hiding UI controls as the security boundary.

## Google Drive

Drive is the primary original-media store. OAuth tokens and refresh tokens must remain server-side in secure secret storage. Use the narrowest viable Drive OAuth scope. Upload large files using resumable upload. Do not route huge original files through a small edge-function request body.

## Camera ingestion

Treat every camera transport as a separate adapter. FTP receiver, Wi-Fi device import and USB/OTG must normalize into a common ingestion job interface:
- source camera/device
- active event
- source file name
- size and media type
- checksum when available
- received time
- upload state
- Drive destination reference
- retry/error metadata

The browser app alone is not a reliable universal background camera receiver. Validate device protocols and build Android-native support where needed.

## CatEye AI

Pipeline:
1. Ingest an image.
2. Detect faces.
3. Generate face embeddings with a recognition model.
4. Store event-bound face vectors and source media references.
5. On guest search, receive a selfie only after an affirmative consent step.
6. Generate query embedding.
7. Search only the chosen event.
8. Apply a validated threshold and return possible matches.
9. Allow deletion of the guest selfie and matching index records.

Detection is not recognition. Model and thresholds must be tested on real event lighting, angles, occlusions and group photographs. Do not promise guaranteed identity.

## Privacy and security

- Guest-facing clear notice and opt-in before selfie processing.
- Event-level isolation in every face search query.
- Least-privilege roles, short-lived access tokens and rate limits.
- Opt-out and data deletion workflow.
- Restrict admin camera/Drive operations.
- Never commit secrets, client images or biometric data.
- Add audit trails for sensitive gallery and face-index operations.

## Free-tier operating model

Initial development should use local processing and available free tiers. Do not promise continuous cloud processing, unlimited Drive capacity or unlimited free bandwidth. Record quotas and graceful degradation for each provider.
