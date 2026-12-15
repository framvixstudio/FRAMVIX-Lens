# FRAMVIX Lens — Security and Privacy Baseline

## Media protection

- Original photos, RAW files and videos remain private in the connected FRAMVIX Google Drive account.
- Do not expose Drive folder IDs, refresh tokens or permanent public media links to guests.
- Resolve media through an authorization layer and short-lived access method.
- Keep previews and originals as separate media renditions.
- Preserve originals; no automatic deletion or overwrite.

## Face recognition

Face embeddings and guest selfies can be sensitive biometric-related data. Design for:
- clear, event-specific notice before collection
- affirmative guest consent before selfie processing
- optional photo discovery; a non-biometric gallery route remains available
- event-only matching
- no cross-event identity search
- deletion of search selfies and face-index data
- documented retention periods and auditability
- rate limiting and abuse prevention
- safe handling of minors and guardian approval where applicable

## Secrets

Never commit:
- Google OAuth client secret or refresh token
- Supabase service-role/secret key
- private signing keys
- production environment files
- guest selfies, face embeddings or original event images

Only browser-safe public identifiers may be exposed in frontend configuration, and only when backend authorization is correctly enforced.

## Access control

- Server-side authorization and database RLS are mandatory.
- Guest links should be scoped to a single event/gallery and revocable.
- Camera ingest credentials should be event-bound, rotatable and limited.
- Audit privileged actions including gallery access, export, deletion and privacy requests.

## Operational safeguards

- Keep a separate synthetic/test dataset.
- Have a recoverable database backup/export process.
- Document free-tier pause, quota and rate-limit behaviour.
- Do not claim legal compliance without a current legal review.
