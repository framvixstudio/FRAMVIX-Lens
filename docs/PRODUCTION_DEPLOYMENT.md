# FRAMVIX Lens production deployment

## Cloudflare Pages

- Project: `framvix-lens`
- Production branch: `main`
- Build command: `npm run build`
- Output directory: `dist`
- Production deployments must remain enabled for pushes to `main`.

## Supabase release

Before deploying the frontend, apply pending migrations and deploy the functions changed by the release:

```powershell
supabase link --project-ref phxlwsiapmyyotvgnvrb
supabase migration list --remote
supabase db push --dry-run --remote
supabase db push --remote
supabase functions deploy drive-connect --no-verify-jwt
supabase functions deploy selection-delivery --no-verify-jwt
```

After changing Google Drive OAuth scopes, reconnect the studio Google Drive account and approve the requested permissions.

## Client selection delivery

When a final selection is locked, FRAMVIX Lens copies the selected original Drive photos to a separate delivery folder and shares that folder with the configured designer account. The source originals are not moved or modified. A saved delivery manifest supports safe retries.
