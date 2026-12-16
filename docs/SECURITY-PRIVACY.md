# FRAMVIX Lens — Security and Privacy Baseline

## Media and secrets

- Google Drive is the source of truth for originals. Keep originals private in the studio's Drive.
- Never put a Google OAuth client secret, refresh token, Supabase secret/service-role key, database password or private signing key in a `VITE_*` variable or Git.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` belong in Supabase Edge Function secrets. The browser may use only its public OAuth client ID, restricted Picker API key, Supabase URL and publishable key.
- OAuth refresh tokens are encrypted by Supabase Vault; Postgres stores only the Vault secret ID.
- Share tokens are high-entropy random values. Store their SHA-256 digests, not raw bearer values.
- Client/guest gallery routes must never return a raw Drive URL. All public media is fetched through `drive-media`.

## Authorization

- Studio reads/writes are owner/team scoped and enforced with RLS.
- Private token, consent, rate-limit and face-match tables have RLS enabled and no direct anon/authenticated grants.
- Sensitive RPC execution is restricted to trusted Edge Functions using `service_role`.
- Drive media validates active link state, event ownership, gallery type, guest consent/recent match or signed-in studio membership before fetching a file.
- Public download authorization and activity logging happen server-side before streaming media. UI-triggered audit RPCs are not used as a security boundary.
- Public downloads are currently limited to photos. Guest video streaming and selected-folder guest access are not yet implemented.

## CatEye AI and biometric-related data

Face descriptors and search selfies can be sensitive biometric-related data. Engineering safeguards include:

- event-specific studio acknowledgement before indexing
- guest affirmative opt-in tied to a browser session and notice version
- guest selfie processing in the browser; the selfie file is not uploaded or retained by Lens
- transient descriptors and event-only matching
- recent match expiry and search-rate limiting
- a studio action to clear an event's face index
- clear UX wording that match results are candidates, not identity verification

These controls do not replace legal/privacy review. Before broad public use, finalize the notice text, lawful-basis assessment, age/guardian rules, retention schedule, guest deletion/withdrawal workflow and auditable privacy-request process. Test only with a consented dataset. Do not claim legal compliance without current legal review.

## Watermark limitations

When watermarking is enabled, public downloads are sourced from a private Drive thumbnail rendition rather than the full original, preventing the public download endpoint from directly returning the unwatermarked original. This may reduce output resolution. Watermarks and screenshot overlays are deterrents, not DRM; users can still photograph or capture their screen.

## Operational safeguards

- Keep the Git repository free of real client photos, guest selfies, face descriptors and production secrets. Consider making the repository private before collaborating with real client content.
- Maintain a separate synthetic/test dataset.
- Test revocation, expiry, downloads, guest consent withdrawal and event deletion.
- Verify mobile and second-browser behavior before relying on cross-device workflows.
- Maintain a recoverable backup/export process and test restore.
- Do not promise unlimited Drive/Supabase storage, bandwidth or background synchronization.
