# FRAMVIX Lens — Architecture

## Current local-first implementation

~~~text
FRAMVIX Lens Web App (React + Vite)
  |-- Dashboard / Events / Galleries / Settings
  |-- CatEye AI (browser-side model)
  v
IndexedDB (current browser profile)
  |-- Event records
  |-- Original uploaded media Blobs
  |-- Event-scoped face descriptors
  v
Local actions
  |-- Preview / favourite / download / delete
  |-- Event ZIP export
  |-- Full workspace backup / restore
~~~

This is the active development mode. It is not a hosted multi-user backend. No cloud data sync is active.

## Frontend

React + Vite + TypeScript + Tailwind CSS. Mobile-first responsive interface with the FRAMVIX black, ivory and orange/copper brand tokens.

## Local persistence

IndexedDB stores event records and the selected media files in the browser profile. Keep media Blobs in IndexedDB, not localStorage. Browser storage quotas vary by browser and device; provide workspace backup and show storage estimates. A browser profile is not a reliable permanent archive.

## CatEye AI

The current preview loads the face model into the browser, detects faces in event images, and stores descriptors alongside the corresponding local media record.

Pipeline:
1. Studio operator selects one event and confirms that guests have received notice and agreed to indexing.
2. Load the browser face model.
3. Detect faces in that event's images and generate descriptors.
4. For each guest search, require affirmative opt-in.
5. Process the selfie in memory and require exactly one detectable face.
6. Compare only with descriptors for the selected event.
7. Return candidate photographs for manual review.
8. Do not persist the selfie. Allow the event face index to be cleared.

The model and thresholds are experimental. Validate with a consented test set across lighting, angle, occlusion and group shots. Never describe this as identity verification or an access-control factor.

## Future backend

A separate Lens Supabase project is planned for owner authentication, events, media metadata and RLS. Do not reuse the existing FRAMVIX website's production database. Hosted galleries require server-side authorization; hiding UI controls is not a security boundary.

## Google Drive

Drive is a planned primary location for original media. OAuth tokens and refresh tokens must stay in server-side secret storage. Use the narrowest viable Drive OAuth scope and resumable upload. Do not route huge original files through a small edge-function request body.

## Camera ingestion

Live Connect is deferred. Treat every camera transport as a separate adapter. FTP receiver, Wi-Fi device import and USB/OTG must normalize into a common ingestion job interface. The browser app alone is not a reliable universal background camera receiver; validate device protocols and use Android-native support where needed.

## Privacy and security

- Guest notice/opt-in before selfie processing.
- Event-level isolation in every face-search query.
- No persistent selfie storage.
- Face-index deletion and workspace backup/restore.
- Never commit secrets, client images or biometric data.
- Add audit trails and formal retention policy before hosted production use.

## Free-tier operating model

The current local-first milestone requires no hosted backend. Later free-tier services still have quotas and availability limits. Do not promise unlimited Drive capacity, cloud processing or bandwidth.
