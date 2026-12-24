import { withSupabase } from '@supabase/server';
import { canFallbackToOriginalForGalleryCover, canServeDriveOriginal, canAccessGalleryMediaType, parseDriveMediaVariant, shouldUseOriginalGalleryPreview, getCompressedPreviewMaxDimension, shouldUsePreviewForWatermarkedPublicDownload, resizeGoogleThumbnailUrl } from './helpers.ts';

type Context = {
  authMode: string;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
  supabaseAdmin: unknown;
};
type SupabaseError = { message?: string; code?: string } | null;
type SupabaseResult<T> = { data: T | null; error: SupabaseError };
type Query<T> = PromiseLike<SupabaseResult<T>> & {
  select(columns: string): Query<T>;
  eq(column: string, value: unknown): Query<T>;
  maybeSingle(): Promise<SupabaseResult<T>>;
};
type EventRow = { custom_settings: unknown };
type StudioProfileRow = { brand_settings: unknown };
type MediaRow = {
  id: string;
  owner_id: string;
  event_id: string;
  file_name: string;
  mime_type: string;
  media_type: 'photo' | 'video';
  file_size_bytes: number;
  drive_file_id: string | null;
  storage_provider: string;
  is_hidden: boolean;
};
type AdminClient = {
  rpc(name: string, args: Record<string, unknown>): Promise<SupabaseResult<unknown>>;
  from(table: 'media_assets'): Query<MediaRow>;
  from(table: 'events'): Query<EventRow>;
  from(table: 'studio_profiles'): Query<StudioProfileRow>;
  storage: { from(bucket: 'studio-brand-assets'): { download(path: string): Promise<SupabaseResult<Blob>> } };
};
type Access = {
  owner_id?: string;
  event_id?: string;
  access_type?: string;
  guest_access_id?: string | null;
  link_kind?: string;
  event?: Record<string, unknown>;
  permissions?: Record<string, unknown>;
};
type RequestBody = {
  action?: unknown;
  token?: unknown;
  owner_id?: unknown;
  event_id?: unknown;
  media_asset_id?: unknown;
  logo?: unknown;
  variant?: unknown;
  session_id?: unknown;
  notice_version?: unknown;
  password_session?: unknown;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_MEDIA_BYTES = 1024 * 1024 * 1024;

const driveAccessTokenCache = new Map<string, { token: string; expiresAt: number }>();

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function isUuid(value: unknown): value is string { return typeof value === 'string' && UUID_PATTERN.test(value); }
function env(name: string) { return Deno.env.get(name)?.trim() ?? ''; }
function getActorId(ctx: Context) {
  const id = ctx.userClaims?.id ?? ctx.jwtClaims?.sub;
  return typeof id === 'string' && isUuid(id) ? id : null;
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
async function accessForToken(admin: AdminClient, token: string): Promise<Access | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await admin.rpc('lens_resolve_gallery_access_token', { p_token_hash: await sha256(token) });
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  return data as Access;
}
async function getDriveAccessToken(admin: AdminClient, ownerId: string) {
  const cached = driveAccessTokenCache.get(ownerId);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const { data: refreshToken, error } = await admin.rpc('lens_get_drive_refresh_token', { p_owner_id: ownerId });
  if (error || typeof refreshToken !== 'string' || refreshToken.length < 20) {
    throw new Error('This studio has not connected its Google Drive account yet.');
  }
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Google Drive server credentials are not configured.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const payload = await response.json() as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    console.error('Google Drive token refresh failed:', payload.error ?? response.status);
    throw new Error('Google Drive access needs reconnecting from Studio Settings.');
  }
  const expiresIn = Math.max(120, Math.min(3600, Number(payload.expires_in) || 3600));
  driveAccessTokenCache.set(ownerId, {
    token: payload.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  });
  return payload.access_token;
}

function safeFilename(value: string) {
  return value.replace(/[\r\n"]/g, '_').slice(0, 180) || 'FRAMVIX-Lens-media';
}

async function driveFetch(fileId: string, accessToken: string, variant: string, isVideo: boolean, signal: AbortSignal, allowOriginalFallback: boolean, thumbnailMaxDimension?: number) {
  if (variant === 'thumbnail' || variant === 'preview') {
    const metadataUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
      '?supportsAllDrives=true&fields=id,mimeType,thumbnailLink,capabilities(canDownload)';
    const metadataResponse = await fetch(metadataUrl, { headers: { Authorization: 'Bearer ' + accessToken }, signal });
    if (metadataResponse.ok) {
      const metadata = await metadataResponse.json() as { thumbnailLink?: string; capabilities?: { canDownload?: boolean } };
      if (metadata.thumbnailLink) {
        // Google returns thumbnail URLs as trusted googleusercontent assets. Never forward
        // the owner's Drive bearer token to an arbitrary URL returned in media metadata.
        let thumbnailUrl: URL | null = null;
        try {
          const parsed = new URL(metadata.thumbnailLink);
          if (parsed.protocol === 'https:' &&
              (parsed.hostname === 'googleusercontent.com' || parsed.hostname.endsWith('.googleusercontent.com'))) {
            thumbnailUrl = parsed;
          }
        } catch {
          thumbnailUrl = null;
        }
        if (thumbnailUrl) {
          const thumbnailRequestUrl = variant === 'preview' && thumbnailMaxDimension
            ? resizeGoogleThumbnailUrl(thumbnailUrl, thumbnailMaxDimension)
            : thumbnailUrl.toString();
          const thumb = await fetch(thumbnailRequestUrl, { headers: { Authorization: 'Bearer ' + accessToken }, signal });
          if (thumb.ok) return thumb;
        }
      }
    }
    // Never expose a Drive original through a public preview route when the thumbnail is missing.
    if (!allowOriginalFallback) return new Response(null, { status: 404 });
  }

  const contentUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
    '?alt=media&supportsAllDrives=true';
  const headers = new Headers({ Authorization: 'Bearer ' + accessToken });
  return await fetch(contentUrl, { headers, signal });
}

async function mediaHandler(req: Request, ctx: Context) {
  if (req.method !== 'POST') return json({ error: 'Use POST for private Drive media requests.' }, 405);
  let body: RequestBody;
  try { body = await req.json() as RequestBody; } catch { return json({ error: 'Request body must be valid JSON.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.action !== 'media') {
    return json({ error: 'Unsupported Drive media action.' }, 400);
  }

  const variant = parseDriveMediaVariant(body.variant);
  const admin = ctx.supabaseAdmin as AdminClient;
  let ownerId = '';
  let eventId = '';
  let access: Access | null = null;
  let studioRequest = false;
  const token = typeof body.token === 'string' ? body.token : '';
  const logoRequested = body.logo === true || body.media_asset_id === undefined;

  if (token) {
    const tokenHash = await sha256(token);
    const { data: passwordProof, error: passwordProofError } = await admin.rpc('lens_get_gallery_access_password', {
      p_token_hash: tokenHash,
    });
    if (passwordProofError) {
      return json({ error: 'Gallery password verification is temporarily unavailable.' }, 503);
    }
    if (passwordProof && typeof passwordProof === 'object' &&
        !Array.isArray(passwordProof) &&
        (passwordProof as { protected?: boolean }).protected === true) {
      if (typeof body.password_session !== 'string' || !TOKEN_PATTERN.test(body.password_session)) {
        return json({ error: 'Enter the gallery password before viewing this photo.' }, 403);
      }
      const { data: validPasswordSession, error: passwordSessionError } = await admin.rpc(
        'lens_validate_gallery_access_password_session',
        { p_token_hash: tokenHash, p_session_hash: await sha256(body.password_session) },
      );
      if (passwordSessionError || validPasswordSession !== true) {
        return json({ error: 'Your gallery password session has expired. Reopen the gallery and enter the password again.' }, 403);
      }
    }

    access = await accessForToken(admin, token);
    if (!access?.owner_id || !access.event_id || !access.access_type) {
      return json({ error: 'This gallery link is unavailable.' }, 404);
    }
    ownerId = access.owner_id;
    eventId = access.event_id;
    const permissions = access.permissions ?? {};
    let isGuestLandingCover = false;
    if (access.access_type === 'guest') {
      // Before registration, the root guest token can fetch only the selected cover thumbnail.
      const coverId = typeof access.event?.cover_media_id === 'string' ? access.event.cover_media_id : '';
      isGuestLandingCover = variant === 'thumbnail' &&
        isUuid(body.media_asset_id) &&
        coverId.length > 0 &&
        body.media_asset_id === coverId;
      if (!isGuestLandingCover) {
        return json({ error: 'Complete guest registration before opening shared photos.' }, 403);
      }
    }
    if (access.access_type === 'individual') {
      if (permissions.access_mode === 'selected-folders') {
        return json({ error: 'This guest link has not been granted folder access.' }, 403);
      }
      if (!logoRequested && (permissions.access_mode !== 'all-photos' || permissions.all_photos_allowed !== true)) {
        if (!isUuid(body.media_asset_id) || typeof body.session_id !== 'string' || body.session_id.length > 128) {
          return json({ error: 'A valid recent selfie match and guest session are required.' }, 403);
        }
        const { data: matched, error: matchError } = await admin.rpc('lens_validate_guest_match_preview', {
          p_token_hash: await sha256(token),
          p_session_hash: await sha256(body.session_id),
          p_notice_version: typeof body.notice_version === 'string' ? body.notice_version : 'cateye-event-selfie-v1',
          p_media_asset_id: body.media_asset_id,
        });
        if (matchError || matched !== true) return json({ error: 'This photo is not available in your recent, consented guest matches.' }, 403);
      }
    } else if (!canAccessGalleryMediaType(access.access_type, isGuestLandingCover)) {
      return json({ error: 'This gallery access type cannot open media.' }, 403);
    }
    const downloadMode = String(access.event?.download_mode ?? 'free');
    const fullGuestAllPhotos = access.access_type === 'individual' &&
      access.link_kind === 'full-guest' &&
      permissions.access_mode === 'all-photos' && permissions.all_photos_allowed === true;
    const fullGuestDownloadsEnabled = fullGuestAllPhotos && access.event?.guest_downloads_enabled === true &&
      (downloadMode === 'free' || downloadMode === 'client-only');
    if (variant === 'download') {
      if (permissions.download_allowed !== true && !fullGuestDownloadsEnabled) {
        return json({ error: 'Downloads are disabled for this gallery.' }, 403);
      }
      const isGuestGallery = access.access_type === 'individual';
      if (isGuestGallery) {
        if (access.event?.guest_downloads_enabled !== true ||
            downloadMode === 'disabled' || downloadMode === 'paid' || (downloadMode === 'client-only' && !fullGuestDownloadsEnabled)) {
          return json({ error: 'Guest downloads are disabled by the studio.' }, 403);
        }
      } else if (access.access_type === 'client') {
        if (access.event?.client_downloads_enabled !== true ||
            downloadMode === 'disabled' || downloadMode === 'paid') {
          return json({ error: 'Client downloads are disabled by the studio.' }, 403);
        }
      }
    }
  } else {
    const actorId = getActorId(ctx);
    if (ctx.authMode !== 'user' || !actorId || !isUuid(body.owner_id) || !isUuid(body.event_id)) {
      return json({ error: 'Sign in to FRAMVIX Lens to preview studio Drive media.' }, 401);
    }
    const { data: allowed, error: permissionError } = await admin.rpc('lens_can_access_drive_media', {
      p_owner_id: body.owner_id,
      p_actor_id: actorId,
    });
    if (permissionError || allowed !== true) return json({ error: 'You cannot access this studio Drive media.' }, 403);
    ownerId = body.owner_id;
    eventId = body.event_id;
    studioRequest = true;
  }

  if (!canServeDriveOriginal(variant, studioRequest)) {
    return json({ error: 'Full-resolution originals are available only inside the signed-in studio workspace.' }, 403);
  }

  const isLogo = logoRequested;
  let fileId = '';
  let fileName = '';
  let mimeType = '';
  let isVideo = false;
  let studioWatermark: Record<string, unknown> | null = null;

  if (isLogo || (access && (variant === 'preview' || variant === 'download'))) {
    const { data: profile, error: profileError } = await admin.from('studio_profiles')
      .select('brand_settings')
      .eq('owner_id', ownerId)
      .maybeSingle();
    if (profileError) return json({ error: 'Studio watermark settings could not be loaded.' }, 503);
    const brandSettings = profile?.brand_settings;
    const candidate = brandSettings && typeof brandSettings === 'object' && !Array.isArray(brandSettings)
      ? (brandSettings as Record<string, unknown>).watermark
      : null;
    studioWatermark = candidate && typeof candidate === 'object' && !Array.isArray(candidate)
      ? candidate as Record<string, unknown>
      : null;
  }

  if (isLogo) {
    const logoPath = studioWatermark?.logoStoragePath;
    if (typeof logoPath === 'string' &&
        logoPath.startsWith(ownerId + '/watermark/') &&
        !logoPath.split('/').some((part) => part === '..')) {
      const { data: logoBlob, error: logoError } = await admin.storage
        .from('studio-brand-assets')
        .download(logoPath);
      if (logoError || !logoBlob) {
        console.error('Studio watermark storage read failed:', logoError?.code ?? 'unknown');
        return json({ error: 'The studio watermark logo could not be loaded. Re-upload it in Studio Watermark settings.' }, 404);
      }
      const savedMime = studioWatermark?.logoMimeType;
      const logoMime = savedMime === 'image/webp' ? 'image/webp' : 'image/png';
      return new Response(logoBlob, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': logoMime,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline; filename="framvix-studio-watermark.' + (logoMime === 'image/webp' ? 'webp' : 'png') + '"',
        },
      });
    }

    let watermark: unknown = access?.event?.watermark;
    if (!watermark && studioRequest) {
      const { data: eventRow, error: eventError } = await admin.from('events')
        .select('custom_settings')
        .eq('id', eventId)
        .eq('owner_id', ownerId)
        .maybeSingle();
      if (eventError || !eventRow) return json({ error: 'This event is not available to your studio account.' }, 404);
      const customSettings = eventRow.custom_settings;
      watermark = customSettings && typeof customSettings === 'object' && !Array.isArray(customSettings)
        ? (customSettings as Record<string, unknown>).watermark
        : null;
    }
    if (!watermark || typeof watermark !== 'object' || Array.isArray(watermark)) {
      return json({ error: 'This studio does not have a watermark logo configured.' }, 404);
    }
    const logoId = (watermark as Record<string, unknown>).logoDriveFileId;
    if (typeof logoId !== 'string' || !logoId || logoId.length > 200 || logoId === 'studio-storage') {
      return json({ error: 'This studio does not have an uploaded watermark logo.' }, 404);
    }
    fileId = logoId;
    fileName = 'framvix-watermark.png';
    mimeType = 'image/png';
  } else {
    if (!isUuid(body.media_asset_id)) return json({ error: 'A valid media ID is required.' }, 400);
    const { data: asset, error: mediaError } = await admin.from('media_assets')
      .select('id,owner_id,event_id,file_name,mime_type,media_type,file_size_bytes,drive_file_id,storage_provider,is_hidden')
      .eq('id', body.media_asset_id)
      .eq('owner_id', ownerId)
      .eq('event_id', eventId)
      .maybeSingle();
    if (mediaError || !asset || asset.is_hidden || asset.storage_provider !== 'google_drive' ||
        !asset.drive_file_id || !['photo', 'video'].includes(asset.media_type)) {
      return json({ error: 'This Drive photo or video is not available.' }, 404);
    }
    if (asset.file_size_bytes > MAX_MEDIA_BYTES) return json({ error: 'This file is too large for browser delivery. Contact the studio for a direct handover.' }, 413);
    if (variant === 'download' && access && asset.media_type !== 'photo') {
      return json({ error: 'Public gallery downloads are currently available for photos only.' }, 403);
    }
    fileId = asset.drive_file_id;
    fileName = asset.file_name;
    mimeType = asset.mime_type;
    isVideo = asset.media_type === 'video';
  }

  let accessToken: string;
  try {
    accessToken = await getDriveAccessToken(admin, ownerId);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Google Drive could not be reached.' }, 503);
  }

  try {
    const watermarkSettings = studioWatermark ?? access?.event?.watermark;
    const quality = watermarkSettings && typeof watermarkSettings === 'object' && !Array.isArray(watermarkSettings)
      ? (watermarkSettings as Record<string, unknown>).downloadQuality
      : undefined;
    const configuredMaxDimension = watermarkSettings && typeof watermarkSettings === 'object' && !Array.isArray(watermarkSettings)
      ? (watermarkSettings as Record<string, unknown>).compressedMaxDimension
      : undefined;
    const configuredWatermark = watermarkSettings && typeof watermarkSettings === 'object' && !Array.isArray(watermarkSettings)
      ? watermarkSettings as Record<string, unknown>
      : null;
    const watermarkEnabled = Boolean(
      configuredWatermark?.enabled === true &&
      ((typeof configuredWatermark.logoStoragePath === 'string' && configuredWatermark.logoStoragePath) ||
       (typeof configuredWatermark.logoDriveFileId === 'string' && configuredWatermark.logoDriveFileId)),
    );
    const originalQualityPreview = shouldUseOriginalGalleryPreview(variant, access?.access_type, quality);
    const protectedWatermarkedDownload = shouldUsePreviewForWatermarkedPublicDownload(
      variant,
      Boolean(access),
      watermarkEnabled,
    );
    const upstreamVariant = variant === 'preview' && (studioRequest || originalQualityPreview)
      ? 'original'
      : protectedWatermarkedDownload ? 'preview' : variant;
    // Public previews, and public downloads with watermarking enabled, always use
    // a bounded Google thumbnail rendition. Only explicitly permitted unwatermarked
    // public downloads may stream the Drive original.
    const compressedPreviewMaxDimension = getCompressedPreviewMaxDimension(
      upstreamVariant,
      quality,
      configuredMaxDimension,
    );
    const authorizedHeroCoverFallback = canFallbackToOriginalForGalleryCover(
      variant,
      access?.access_type,
      body.media_asset_id,
      access?.event?.cover_media_id,
      access?.permissions?.all_photos_allowed === true,
    );
    const allowOriginalFallback = studioRequest || authorizedHeroCoverFallback ||
      (variant === 'download' && !protectedWatermarkedDownload) || variant === 'watermark';
    const upstream = await driveFetch(
      fileId,
      accessToken,
      upstreamVariant,
      isVideo,
      req.signal,
      allowOriginalFallback,
      compressedPreviewMaxDimension,
    );
    if (!upstream.ok || !upstream.body) {
      const status = upstream.status;
      console.error('Drive content fetch failed:', status, upstream.statusText);
      return json({ error: status === 404
        ? (upstreamVariant === 'preview'
          ? 'A compressed Drive preview is not available for this photo yet.'
          : 'The original file is missing from Google Drive.')
        : 'Google Drive could not return this media file.' }, status === 404 ? 404 : 502);
    }

    // Record public downloads server-side so clients cannot bypass activity counters by skipping a follow-up RPC.
    if (variant === 'download' && access?.access_type === 'individual') {
      if (typeof body.session_id !== 'string' || body.session_id.length < 16 || body.session_id.length > 128) {
        return json({ error: 'A valid guest session is required for this download.' }, 403);
      }
      const noticeVersion = typeof body.notice_version === 'string' && body.notice_version.trim()
        ? body.notice_version.trim()
        : 'cateye-event-selfie-v1';
      const { error: auditError } = await admin.rpc('lens_record_guest_download_drive_native', {
        p_token_hash: await sha256(token),
        p_session_hash: await sha256(body.session_id),
        p_notice_version: noticeVersion,
        p_media_asset_id: body.media_asset_id,
      });
      if (auditError) {
        console.error('Guest Drive download authorization/audit failed:', auditError.code ?? 'unknown');
        return json({ error: 'This photo is no longer available for download. Refresh your gallery and try again.' }, 403);
      }
    } else if (variant === 'download' && access?.access_type === 'client') {
      const { error: auditError } = await admin.rpc('lens_record_client_gallery_activity', {
        p_token_hash: await sha256(token),
        p_action: 'photo_download',
        p_media_asset_id: body.media_asset_id,
      });
      if (auditError) {
        console.error('Client Drive download authorization/audit failed:', auditError.code ?? 'unknown');
        return json({ error: 'This photo is no longer available for download. Refresh your gallery and try again.' }, 403);
      }
    }

    const contentType = upstream.headers.get('Content-Type') || mimeType || 'application/octet-stream';
    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', contentType);
    headers.set('Cache-Control', 'private, no-store, max-age=0');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Disposition', variant === 'download'
      ? "attachment; filename*=UTF-8''" + encodeURIComponent(safeFilename(fileName))
      : "inline; filename*=UTF-8''" + encodeURIComponent(safeFilename(fileName)));
    const contentLength = upstream.headers.get('Content-Length');
    if (contentLength) headers.set('Content-Length', contentLength);
    if (isVideo && upstream.headers.has('Accept-Ranges')) headers.set('Accept-Ranges', upstream.headers.get('Accept-Ranges')!);

    // Drive thumbnail/preview bodies are small. Buffer them before returning from the
    // Edge Function instead of handing Deno an upstream stream that may already be
    // closed by the Google fetch lifecycle (seen as BadResource in respondWith).
    // Keep original/download responses streamed to avoid buffering large wedding files.
    if (['thumbnail', 'preview', 'watermark'].includes(upstreamVariant)) {
      const previewBytes = await upstream.arrayBuffer();
      headers.set('Content-Length', String(previewBytes.byteLength));
      return new Response(previewBytes, { status: 200, headers });
    }

    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error('Drive media proxy failed:', error);
    return json({ error: error instanceof Error ? error.message : 'Could not prepare the Drive media response.' }, 502);
  }
}

const handler = withSupabase({ auth: ['user', 'publishable'] }, async (req, ctx) => await mediaHandler(req, ctx as Context));
export default {
  fetch: async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    return await handler(req);
  },
};
