# FRAMVIX Lens — Security and Privacy Baseline

## Current local-first boundary

The current application stores event records, original uploaded media Blobs and face descriptors in IndexedDB in the browser profile where Lens is running. It does not currently upload those files to a hosted backend or Google Drive. Browser-profile data is not a backup; clearing site data or losing the device can remove access.

Do not use this local preview as a production client portal or shared gallery.

## Media protection

- Do not commit client photos, RAW files, videos, guest selfies or face descriptors to Git.
- Local event ZIP exports contain event metadata and original media.
- Full workspace backup deliberately excludes biometric face descriptors. Re-index after restore if permitted.
- Preserve originals; no automatic overwrite or delete.
- Planned cloud storage must keep originals private and expose only authorized, short-lived access.

## Face recognition

Face descriptors and guest selfies can be sensitive biometric-related data. The current CatEye preview is designed for:
- clear, event-specific notice and studio consent confirmation before indexing
- affirmative guest opt-in before selfie processing
- optional photo discovery; a non-biometric route remains available
- event-only matching; never search across events
- selfie processing in memory only; do not persist the search selfie
- clearing face descriptors for a selected event
- backup export that omits face descriptors
- clear labels that matches are possible candidates, not identity proof

The event-index consent checkbox is an operator confirmation, not a legal consent-management system. Before production use, add a documented consent/notice record, lawful-basis review, age/guardian policy, retention policy, deletion workflow and auditable opt-out. Test only with a consented dataset.

## Secrets

Never commit:
- Google OAuth client secret or refresh token
- Supabase service-role/secret key
- private signing keys
- production environment files
- client media, guest selfies or face descriptors

Only browser-safe public identifiers may be exposed in frontend configuration, and only when backend authorization is correctly enforced.

## Future hosted access control

Before hosted galleries or cross-device storage:
- use server-side authorization and database RLS
- scope guest links to a single event/gallery and make them revocable
- protect ingest credentials and rotate them
- audit privileged access, export, deletion and privacy requests
- avoid permanent public Drive links

## Operational safeguards

- Keep a separate synthetic/test dataset.
- Maintain a recoverable backup/export process and test restore.
- Document browser storage quotas and service rate limits.
- Do not claim legal compliance without a current legal review.
- Keep the repository private before adding real guest media, secrets or biometric production systems.
