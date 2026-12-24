import { withSupabase } from '@supabase/server';
import {
  generateGalleryToken,
  hashGalleryToken,
  isGalleryToken,
  isGalleryLinkKind,
  isUuid,
} from './helpers.ts';

const MAX_GALLERY_ITEMS = 500;
const FACE_MODEL_NAME = 'vladmandic-face-api';
const FACE_MODEL_VERSION = '1.7.15';
const GUEST_CONSENT_NOTICE_VERSION = 'cateye-event-selfie-v1';
const STUDIO_FACE_INDEX_NOTICE_VERSION = 'cateye-studio-event-index-v1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};

type AccessType = 'client' | 'guest';

type RequestBody = {
  action?: unknown;
  event_id?: unknown;
  access_type?: unknown;
  link_kind?: unknown;
  token?: unknown;
  password?: unknown;
  password_session?: unknown;
  label?: unknown;
  expires_at?: unknown;
  guest_name?: unknown;
  mobile?: unknown;
  email?: unknown;
  device_label?: unknown;
  session_id?: unknown;
  notice_version?: unknown;
  accepted?: unknown;
  descriptor?: unknown;
  threshold?: unknown;
  limit?: unknown;
  media_asset_id?: unknown;
  selected?: unknown;
  favorited?: unknown;
  activity?: unknown;
  note?: unknown;
  descriptors?: unknown;
};

type SupabaseError = { code?: string; name?: string; message?: string } | null;
type SupabaseResult<T> = { data: T | null; error: SupabaseError };
type GalleryFolderRow = { id: string; name: string; color: string; sort_order: number };
type ClientStateRow = { media_asset_id: string };
type StudioProfileRow = { brand_settings: unknown };
type GuestRegistryRow = { instagram_confirmed_at: string | null };
type StudioProfileQuery<T> = PromiseLike<SupabaseResult<T>> & {
  select(columns: string): StudioProfileQuery<T>;
  eq(column: string, value: unknown): StudioProfileQuery<T>;
  maybeSingle(): Promise<SupabaseResult<T>>;
};
type GalleryQuery<T> = PromiseLike<SupabaseResult<T[]>> & {
  select(columns: string): GalleryQuery<T>;
  eq(column: string, value: unknown): GalleryQuery<T>;
  not(column: string, operator: string, value: unknown): GalleryQuery<T>;
  is(column: string, value: null): GalleryQuery<T>;
  order(column: string, options: { ascending: boolean }): GalleryQuery<T>;
  limit(count: number): PromiseLike<SupabaseResult<T[]>>;
  maybeSingle(): PromiseLike<SupabaseResult<T>>;
};
type SupabaseAdminClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<SupabaseResult<unknown>>;
  from(table: 'media_assets'): GalleryQuery<GalleryMediaRow>;
  from(table: 'event_guest_access'): GalleryQuery<GuestRegistryRow>;
  from(table: 'event_folders'): GalleryQuery<GalleryFolderRow>;
  from(table: 'client_selections'): GalleryQuery<ClientStateRow>;
  from(table: 'client_favorites'): GalleryQuery<ClientStateRow>;
  from(table: 'studio_profiles'): StudioProfileQuery<StudioProfileRow>;
};
type EdgeContext = {
  authMode: string;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
  supabaseAdmin: unknown;
};

type GalleryMediaRow = {
  id: string;
  file_name: string;
  mime_type: string;
  media_type: 'photo' | 'video';
  folder_id: string | null;
  drive_file_id: string | null;
  width: number | null;
  height: number | null;
  sort_order: number;
  uploaded_at: string;
};

type PreviewRow = {
  media_asset_id: string;
  name: string;
  mime_type: string;
  width: number | null;
  height: number | null;
  distance: number;
  drive_file_id: string;
  download_allowed: boolean;
  screenshot_watermark: boolean;
  favorited?: boolean;
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'Pragma': 'no-cache',
    },
  });
}

function isAccessType(value: unknown): value is AccessType {
  return value === 'client' || value === 'guest';
}

function getActorId(ctx: Pick<EdgeContext, 'userClaims' | 'jwtClaims'>): string | null {
  const id = ctx.userClaims?.id ?? ctx.jwtClaims?.sub;
  return typeof id === 'string' && isUuid(id) ? id : null;
}

function isShortString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

const GALLERY_PASSWORD_ITERATIONS = 210000;

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(value: string) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new Error('Invalid password salt.');
  return new Uint8Array(value.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
}

async function deriveGalleryPasswordHash(password: string, saltHex: string, iterations: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt: hexToBytes(saltHex),
    iterations,
    hash: 'SHA-256',
  }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

function constantTimeStringEqual(left: string, right: string) {
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

async function enforceGalleryPassword(body: RequestBody, ctx: EdgeContext, req: Request): Promise<Response | null> {
  if (!isGalleryToken(body.token)) return null;

  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const tokenHash = await hashGalleryToken(body.token);
  const { data: proofValue, error: proofError } = await admin.rpc('lens_get_gallery_access_password', {
    p_token_hash: tokenHash,
  });
  if (proofError) {
    console.error('gallery password proof lookup failed:', proofError.code ?? 'unknown');
    return jsonResponse({ error: 'Gallery password verification is temporarily unavailable.' }, 503);
  }
  if (!proofValue || typeof proofValue !== 'object' || Array.isArray(proofValue)) return null;
  const proof = proofValue as { protected?: boolean; salt?: string | null; hash?: string | null; iterations?: number | null };
  if (proof.protected !== true) return null;

  if (isGalleryToken(body.password_session)) {
    const { data: validSession, error: sessionError } = await admin.rpc('lens_validate_gallery_access_password_session', {
      p_token_hash: tokenHash,
      p_session_hash: await hashGalleryToken(body.password_session),
    });
    if (!sessionError && validSession === true) return null;
  }

  if (body.action !== 'resolve' || typeof body.password !== 'string') {
    return jsonResponse({ requires_password: true, error: 'This gallery is password-protected. Enter the password to continue.' });
  }

  const forwardedIp = req.headers.get('cf-connecting-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const clientHash = await hashGalleryToken(tokenHash + '|' + forwardedIp);
  const { data: attemptAllowed, error: rateLimitError } = await admin.rpc('lens_consume_gallery_password_attempt', {
    p_token_hash: tokenHash,
    p_client_hash: clientHash,
    p_max_attempts: 10,
    p_window_seconds: 900,
  });
  if (rateLimitError) {
    console.error('gallery password rate limit failed:', rateLimitError.code ?? 'unknown');
    return jsonResponse({ error: 'Gallery password verification is temporarily unavailable.' }, 503);
  }
  if (attemptAllowed !== true) {
    return jsonResponse({ requires_password: true, error: 'Too many password attempts. Please wait 15 minutes before trying again.' });
  }
  if (body.password.length < 8 || body.password.length > 128 || !body.password.trim()) {
    return jsonResponse({ requires_password: true, error: 'Enter the gallery password (8–128 characters).' });
  }
  const proofIterations = proof.iterations;
  if (typeof proof.salt !== 'string' || typeof proof.hash !== 'string' ||
      typeof proofIterations !== 'number' || !Number.isInteger(proofIterations) ||
      proofIterations < 100000 || proofIterations > 300000) {
    return jsonResponse({ error: 'The gallery password configuration is invalid. Contact the studio.' }, 503);
  }

  const candidate = await deriveGalleryPasswordHash(body.password, proof.salt, proofIterations);
  if (!constantTimeStringEqual(candidate, proof.hash)) {
    return jsonResponse({ requires_password: true, error: 'That password did not match. Please try again.' });
  }

  const passwordSession = generateGalleryToken();
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const { data: issued, error: issueError } = await admin.rpc('lens_issue_gallery_access_password_session', {
    p_token_hash: tokenHash,
    p_session_hash: await hashGalleryToken(passwordSession),
    p_expires_at: expiresAt,
  });
  if (issueError || issued !== true) {
    console.error('gallery password session creation failed:', issueError?.code ?? 'unknown');
    return jsonResponse({ error: 'Could not open the protected gallery. Please try again.' }, 503);
  }

  body.password_session = passwordSession;
  return null;
}


function mapRpcError(error: SupabaseError): { status: number; message: string } {
  if (error?.code === '42501') {
    const message = error.message ?? '';
    if (message.toLowerCase().includes('consent')) {
      return { status: 403, message: 'Please review and accept the selfie-search notice before searching.' };
    }
    return { status: 403, message: 'You are not allowed to perform this gallery action.' };
  }
  if (error?.code === 'P0002') return { status: 404, message: 'The requested event, photo or gallery link was not found.' };
  if (error?.code === 'P0001') return { status: 429, message: error.message || 'Too many selfie searches. Please wait before trying again.' };
  if (error?.code === '22023') return { status: 400, message: error.message || 'The gallery request is invalid.' };
  return { status: 500, message: 'The gallery access service could not complete the request.' };
}


async function handleCreate(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to create gallery links.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  const linkKind = isGalleryLinkKind(body.link_kind) ? body.link_kind : null;
  const legacyAccessType = isAccessType(body.access_type) ? body.access_type : null;
  if (!isUuid(body.event_id) || (!linkKind && !legacyAccessType)) {
    return jsonResponse({ error: 'Provide a valid event_id and gallery link type.' }, 400);
  }

  let expiresAt: string | null = null;
  if (body.expires_at !== undefined && body.expires_at !== null && body.expires_at !== '') {
    if (typeof body.expires_at !== 'string' || !Number.isFinite(Date.parse(body.expires_at))) {
      return jsonResponse({ error: 'expires_at must be a valid ISO date.' }, 400);
    }
    expiresAt = new Date(body.expires_at).toISOString();
    if (Date.parse(expiresAt) <= Date.now()) {
      return jsonResponse({ error: 'expires_at must be in the future.' }, 400);
    }
  }

  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (label.length > 120) return jsonResponse({ error: 'Link labels must be 120 characters or fewer.' }, 400);
  if (body.password !== undefined && body.password !== null &&
      (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128 || !body.password.trim())) {
    return jsonResponse({ error: 'A gallery password must be 8–128 characters.' }, 400);
  }

  const token = generateGalleryToken();
  const tokenHash = await hashGalleryToken(token);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = linkKind
    ? await admin.rpc('lens_create_gallery_access_link', {
        p_event_id: body.event_id,
        p_link_kind: linkKind,
        p_token_hash: tokenHash,
        p_actor_id: actorId,
        p_label: label || null,
        p_expires_at: expiresAt,
      })
    : await admin.rpc('lens_create_gallery_access_token', {
        p_event_id: body.event_id,
        p_access_type: legacyAccessType,
        p_token_hash: tokenHash,
        p_actor_id: actorId,
        p_label: label || null,
        p_expires_at: expiresAt,
      });

  if (error) {
    const mapped = mapRpcError(error);
    console.error('gallery-access create failed:', error.code ?? 'unknown');
    return jsonResponse({ error: mapped.message }, mapped.status);
  }

  const passwordProtected = typeof body.password === 'string' && body.password.length > 0;
  if (passwordProtected) {
    if (!isUuid(data)) {
      if (linkKind) {
        await admin.rpc('lens_revoke_gallery_access_link', {
          p_event_id: body.event_id,
          p_link_kind: linkKind,
          p_actor_id: actorId,
        });
      } else {
        await admin.rpc('lens_revoke_gallery_access_tokens', {
          p_event_id: body.event_id,
          p_access_type: legacyAccessType,
          p_actor_id: actorId,
        });
      }
      return jsonResponse({ error: 'The secure gallery token could not be prepared.' }, 500);
    }
    const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const passwordHash = await deriveGalleryPasswordHash(body.password as string, salt, GALLERY_PASSWORD_ITERATIONS);
    const { error: passwordError } = await admin.rpc('lens_set_gallery_access_password', {
      p_token_id: data,
      p_actor_id: actorId,
      p_password_salt: salt,
      p_password_hash: passwordHash,
      p_password_iterations: GALLERY_PASSWORD_ITERATIONS,
    });
    if (passwordError) {
      if (linkKind) {
        await admin.rpc('lens_revoke_gallery_access_link', {
          p_event_id: body.event_id,
          p_link_kind: linkKind,
          p_actor_id: actorId,
        });
      } else {
        await admin.rpc('lens_revoke_gallery_access_tokens', {
          p_event_id: body.event_id,
          p_access_type: legacyAccessType,
          p_actor_id: actorId,
        });
      }
      console.error('gallery password setup failed:', passwordError.code ?? 'unknown');
      return jsonResponse({ error: 'Could not protect this gallery link. No new link was returned.' }, 500);
    }
  }

  return jsonResponse({
    token,
    token_id: data,
    access_type: linkKind === 'client' ? 'client' : linkKind === 'vip' ? 'individual' : 'guest',
    link_kind: linkKind ?? legacyAccessType,
    expires_at: expiresAt,
    password_protected: passwordProtected,
    rotated: true,
  }, 201);
}

async function handleRevoke(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to revoke gallery links.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  const linkKind = isGalleryLinkKind(body.link_kind) ? body.link_kind : null;
  const legacyAccessType = isAccessType(body.access_type) ? body.access_type : null;
  if (!isUuid(body.event_id) || (!linkKind && !legacyAccessType)) {
    return jsonResponse({ error: 'Provide a valid event_id and gallery link type.' }, 400);
  }

  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  if (linkKind) {
    const { data, error } = await admin.rpc('lens_revoke_gallery_access_link', {
      p_event_id: body.event_id,
      p_link_kind: linkKind,
      p_actor_id: actorId,
    });
    if (error) {
      const mapped = mapRpcError(error);
      console.error('gallery access link revoke failed:', error.code ?? 'unknown');
      return jsonResponse({ error: mapped.message }, mapped.status);
    }
    return jsonResponse({ revoked_count: Number(data ?? 0), link_kind: linkKind });
  }
  if (!legacyAccessType) return jsonResponse({ error: 'Provide a valid gallery link type.' }, 400);
  const { data, error } = await admin.rpc('lens_revoke_gallery_access_tokens', {
    p_event_id: body.event_id,
    p_access_type: legacyAccessType,
    p_actor_id: actorId,
  });
  if (error) {
    const mapped = mapRpcError(error);
    console.error('gallery-access revoke failed:', error.code ?? 'unknown');
    return jsonResponse({ error: mapped.message }, mapped.status);
  }

  return jsonResponse({ revoked_count: Number(data ?? 0), access_type: body.access_type });
}

async function handleResolve(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token)) return jsonResponse({ error: 'This gallery link is unavailable.' }, 404);

  const tokenHash = await hashGalleryToken(body.token);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data: resolved, error: resolveError } = await admin.rpc('lens_resolve_gallery_access_token', {
    p_token_hash: tokenHash,
  });
  if (resolveError) {
    console.error('gallery-access resolve failed:', resolveError.code ?? 'unknown');
    return jsonResponse({ error: 'The gallery could not be loaded right now.' }, 500);
  }
  if (!resolved || typeof resolved !== 'object' || Array.isArray(resolved)) {
    return jsonResponse({ error: 'This gallery link is unavailable.' }, 404);
  }

  const access = resolved as {
    token_id?: string;
    owner_id?: string;
    event_id?: string;
    access_type?: string;
    guest_access_id?: string | null;
    link_kind?: string;
    event?: Record<string, unknown>;
    permissions?: Record<string, unknown>;
  };
  if (!isUuid(access.owner_id) || !isUuid(access.event_id) || !isUuid(access.token_id) ||
      !access.event || typeof access.event !== 'object') {
    return jsonResponse({ error: 'This gallery link is unavailable.' }, 404);
  }

  let instagramFollowConfirmed = false;
  if (isUuid(access.guest_access_id)) {
    const { data: guestRecord, error: guestRecordError } = await admin.from('event_guest_access')
      .select('instagram_confirmed_at')
      .eq('id', access.guest_access_id)
      .eq('owner_id', access.owner_id)
      .eq('event_id', access.event_id)
      .maybeSingle();
    if (guestRecordError) {
      console.error('guest Instagram confirmation lookup failed:', guestRecordError.code ?? 'unknown');
    } else {
      instagramFollowConfirmed = Boolean(guestRecord?.instagram_confirmed_at);
    }
  }

  // The studio watermark is configured once in its private profile, then exposed
  // only as a token-authorized media-proxy descriptor to this gallery.
  const { data: studioProfile, error: studioProfileError } = await admin.from('studio_profiles')
    .select('brand_settings')
    .eq('owner_id', access.owner_id)
    .maybeSingle();
  if (studioProfileError) {
    console.error('studio watermark profile lookup failed:', studioProfileError.code ?? 'unknown');
    return jsonResponse({ error: 'The studio gallery branding could not be loaded.' }, 503);
  }
  const brandSettings = studioProfile?.brand_settings;
  const rawStudioWatermark = brandSettings && typeof brandSettings === 'object' && !Array.isArray(brandSettings)
    ? (brandSettings as Record<string, unknown>).watermark
    : null;
  if (rawStudioWatermark && typeof rawStudioWatermark === 'object' && !Array.isArray(rawStudioWatermark)) {
    const studioWatermark = rawStudioWatermark as Record<string, unknown>;
    const logoPath = studioWatermark.logoStoragePath;
    if (typeof logoPath === 'string' &&
        logoPath.startsWith(access.owner_id + '/watermark/') &&
        !logoPath.split('/').some((part) => part === '..')) {
      access.event.watermark = {
        ...studioWatermark,
        logoDriveFileId: 'studio-storage',
      };
    } else if (typeof studioWatermark.logoDriveFileId === 'string' && studioWatermark.logoDriveFileId) {
      // Backward-compatible display for watermark logos stored in Drive before this release.
      access.event.watermark = studioWatermark;
    }
  }

  let folders: Array<{ id: string; name: string; color: string; sort_order: number }> = [];
  let media: Array<Record<string, unknown>> = [];
  const permissions = { ...(access.permissions ?? {}) };
  const fullGuestAllPhotos = access.access_type === 'individual' &&
    access.link_kind === 'full-guest' &&
    permissions.access_mode === 'all-photos' && permissions.all_photos_allowed === true;
  const fullGuestDownloadsEnabled = fullGuestAllPhotos &&
    access.event.guest_downloads_enabled === true &&
    ['free', 'client-only'].includes(String(access.event.download_mode ?? 'free'));
  if (fullGuestDownloadsEnabled) permissions.download_allowed = true;
  const shouldListPhotos = access.access_type === 'client' ||
    (access.access_type === 'individual' &&
      permissions.all_photos_allowed === true &&
      permissions.access_mode === 'all-photos');

  // Event-level guest links only resolve event settings. Registered individual guests
  // receive media only if all-photo access is explicitly granted.
  if (shouldListPhotos) {
    const { data: rows, error: mediaError } = await admin
      .from('media_assets')
      .select('id,file_name,mime_type,media_type,folder_id,drive_file_id,width,height,sort_order,uploaded_at')
      .eq('owner_id', access.owner_id)
      .eq('event_id', access.event_id)
      .eq('media_type', 'photo')
      .eq('storage_provider', 'google_drive')
      .eq('is_hidden', false)
      .not('drive_file_id', 'is', null)
      .order('sort_order', { ascending: true })
      .order('uploaded_at', { ascending: true })
      .limit(MAX_GALLERY_ITEMS);

    if (mediaError) {
      console.error('gallery-access Drive media lookup failed:', mediaError.code ?? 'unknown');
      return jsonResponse({ error: 'The gallery photos could not be loaded right now.' }, 500);
    }

    const validRows = (rows ?? []).filter((row: GalleryMediaRow) =>
      typeof row.drive_file_id === 'string' && row.drive_file_id.length >= 10
    ) as GalleryMediaRow[];

    let selectedIds = new Set<string>();
    let favoriteIds = new Set<string>();
    if (access.access_type === 'client') {
      const [selectionResult, favoriteResult] = await Promise.all([
        admin.from('client_selections').select('media_asset_id').eq('access_token_id', access.token_id),
        admin.from('client_favorites').select('media_asset_id').eq('access_token_id', access.token_id),
      ]);
      if (selectionResult.error || favoriteResult.error) {
        return jsonResponse({ error: 'Client gallery preferences could not be loaded.' }, 500);
      }
      selectedIds = new Set((selectionResult.data ?? []).map((item) => item.media_asset_id));
      favoriteIds = new Set((favoriteResult.data ?? []).map((item) => item.media_asset_id));
    }

    media = validRows.map((row) => ({
      id: row.id,
      name: row.file_name,
      mime_type: row.mime_type,
      media_type: row.media_type,
      folder_id: row.folder_id,
      width: row.width,
      height: row.height,
      sort_order: row.sort_order,
      uploaded_at: row.uploaded_at,
      client_selected: selectedIds.has(row.id),
      client_favorited: favoriteIds.has(row.id),
    }));

    if (access.access_type === 'client' || (access.access_type === 'individual' && permissions.all_photos_allowed === true && permissions.access_mode === 'all-photos')) {
      const { data: folderRows, error: folderError } = await admin
        .from('event_folders')
        .select('id,name,color,sort_order')
        .eq('owner_id', access.owner_id)
        .eq('event_id', access.event_id)
        .order('sort_order', { ascending: true });
      if (folderError) {
        console.error('gallery-access folder lookup failed:', folderError.code ?? 'unknown');
        return jsonResponse({ error: 'The gallery folders could not be loaded right now.' }, 500);
      }
      folders = folderRows ?? [];
    }
  }

  return jsonResponse({
    event: access.event,
    instagram_follow_confirmed: instagramFollowConfirmed,
    access_type: access.access_type,
    link_kind: access.link_kind,
    guest_access_id: access.guest_access_id ?? null,
    permissions,
    folders,
    media,
    drive_only_media_count: 0,
    truncated: media.length >= MAX_GALLERY_ITEMS,
    media_source: 'google_drive',
    password_session: isGalleryToken(body.password_session) ? body.password_session : undefined,
  });
}

async function handleRegisterGuest(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token)) return jsonResponse({ error: 'This event guest link is unavailable.' }, 404);

  const individualToken = generateGalleryToken();
  const [eventTokenHash, individualTokenHash] = await Promise.all([
    hashGalleryToken(body.token),
    hashGalleryToken(individualToken),
  ]);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_register_guest_access', {
    p_event_token_hash: eventTokenHash,
    p_guest_name: typeof body.guest_name === 'string' ? body.guest_name.trim() : '',
    p_mobile: typeof body.mobile === 'string' ? body.mobile.trim() : '',
    p_email: typeof body.email === 'string' ? body.email.trim() : '',
    p_device_label: typeof body.device_label === 'string' ? body.device_label.slice(0, 120) : '',
    p_individual_token_hash: individualTokenHash,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  if (isGalleryToken(body.password_session)) {
    const { data: copiedPassword, error: copyPasswordError } = await admin.rpc('lens_copy_gallery_access_password', {
      p_source_token_hash: eventTokenHash,
      p_target_token_hash: individualTokenHash,
    });
    const { data: copiedSession, error: copySessionError } = await admin.rpc('lens_copy_gallery_access_password_session', {
      p_source_token_hash: eventTokenHash,
      p_target_token_hash: individualTokenHash,
      p_session_hash: await hashGalleryToken(body.password_session),
    });
    if (copyPasswordError || copiedPassword !== true || copySessionError || copiedSession !== true) {
      console.error('guest password session propagation failed:', copyPasswordError?.code ?? copySessionError?.code ?? 'unknown');
      return jsonResponse({ error: 'Your registration was saved, but the protected guest session could not be opened. Please reopen the event link and try again.' }, 503);
    }
  }

  return jsonResponse({
    ...(data as Record<string, unknown>),
    token: individualToken,
    password_session: isGalleryToken(body.password_session) ? body.password_session : undefined,
  }, 201);
}

async function handleConfirmGuestInstagram(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token)) return jsonResponse({ error: 'This registered guest link is unavailable.' }, 404);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_confirm_guest_instagram', {
    p_token_hash: await hashGalleryToken(body.token),
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  const result = data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown>
    : {};
  return jsonResponse({ confirmed: result.confirmed === true, confirmed_at: result.confirmed_at ?? null });
}

async function handleConsent(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || !isShortString(body.session_id, 128) ||
      typeof body.accepted !== 'boolean') {
    return jsonResponse({ error: 'Provide a valid guest token, session ID and consent choice.' }, 400);
  }
  const noticeVersion = typeof body.notice_version === 'string' ? body.notice_version.trim() : GUEST_CONSENT_NOTICE_VERSION;
  const [tokenHash, sessionHash] = await Promise.all([
    hashGalleryToken(body.token),
    hashGalleryToken(body.session_id),
  ]);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_set_guest_search_consent', {
    p_token_hash: tokenHash,
    p_session_hash: sessionHash,
    p_notice_version: noticeVersion,
    p_accepted: body.accepted,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}

async function handleGuestSearch(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || !isShortString(body.session_id, 128) ||
      !Array.isArray(body.descriptor) || body.descriptor.length !== 128) {
    return jsonResponse({ error: 'Choose a clear selfie and provide a valid guest session.' }, 400);
  }
  const descriptor = body.descriptor as unknown[];
  if (descriptor.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < -2 || value > 2)) {
    return jsonResponse({ error: 'The selfie descriptor is invalid. Please choose another photo.' }, 400);
  }
  const threshold = typeof body.threshold === 'number' && Number.isFinite(body.threshold)
    ? Math.max(0.4, Math.min(0.7, body.threshold))
    : 0.55;
  const limit = typeof body.limit === 'number' && Number.isInteger(body.limit)
    ? Math.max(1, Math.min(50, body.limit))
    : 50;
  const noticeVersion = typeof body.notice_version === 'string' ? body.notice_version.trim() : GUEST_CONSENT_NOTICE_VERSION;
  const [tokenHash, sessionHash] = await Promise.all([
    hashGalleryToken(body.token),
    hashGalleryToken(body.session_id),
  ]);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_search_guest_faces_drive_native', {
    p_token_hash: tokenHash,
    p_session_hash: sessionHash,
    p_notice_version: noticeVersion,
    p_descriptor: descriptor,
    p_threshold: threshold,
    p_limit: limit,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  const rawRows = Array.isArray(data) ? data as PreviewRow[] : [];
  const { data: resolved, error: resolveError } = await admin.rpc('lens_resolve_gallery_access_token', {
    p_token_hash: tokenHash,
  });
  if (resolveError || !resolved || typeof resolved !== 'object' || Array.isArray(resolved)) {
    return jsonResponse({ error: 'The guest gallery could not be refreshed.' }, 500);
  }
  const access = resolved as { owner_id?: string; event_id?: string; permissions?: Record<string, unknown> };
  if (!isUuid(access.owner_id) || !isUuid(access.event_id)) {
    return jsonResponse({ error: 'This guest link is unavailable.' }, 404);
  }

  const matches = rawRows
    .filter((row) => typeof row.drive_file_id === 'string' && row.drive_file_id.length >= 10)
    .map((row) => ({
      id: row.media_asset_id,
      name: row.name,
      mime_type: row.mime_type,
      width: row.width,
      height: row.height,
      distance: row.distance,
      download_allowed: row.download_allowed,
      screenshot_watermark: row.screenshot_watermark,
      favorited: Boolean(row.favorited),
    }));
  return jsonResponse({
    matches,
    match_count: matches.length,
    permissions: access.permissions ?? {},
    notice_version: noticeVersion,
    selfie_received: false,
    selfie_stored: false,
  });
}


async function handleGuestFavorite(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || !isShortString(body.session_id, 128) ||
      !isUuid(body.media_asset_id) || typeof body.favorited !== 'boolean') {
    return jsonResponse({ error: 'Provide a valid guest token, session, matched photo and favourite state.' }, 400);
  }
  const noticeVersion = typeof body.notice_version === 'string' ? body.notice_version.trim() : GUEST_CONSENT_NOTICE_VERSION;
  const [tokenHash, sessionHash] = await Promise.all([
    hashGalleryToken(body.token),
    hashGalleryToken(body.session_id),
  ]);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_update_guest_favorite', {
    p_token_hash: tokenHash,
    p_session_hash: sessionHash,
    p_notice_version: noticeVersion,
    p_media_asset_id: body.media_asset_id,
    p_favorited: body.favorited,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}

async function handleClientAction(body: RequestBody, ctx: EdgeContext, action: 'selection' | 'favorite') {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || !isUuid(body.media_asset_id)) {
    return jsonResponse({ error: 'Provide a valid client link and photo ID.' }, 400);
  }
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const tokenHash = await hashGalleryToken(body.token);
  const rpcName = action === 'selection' ? 'lens_update_client_selection' : 'lens_update_client_favorite';
  const rpcArgs = action === 'selection'
    ? {
        p_token_hash: tokenHash,
        p_media_asset_id: body.media_asset_id,
        p_selected: body.selected === true,
        p_note: typeof body.note === 'string' ? body.note.slice(0, 500) : null,
      }
    : {
        p_token_hash: tokenHash,
        p_media_asset_id: body.media_asset_id,
        p_favorited: body.favorited === true,
      };
  if (action === 'selection' && typeof body.selected !== 'boolean') {
    return jsonResponse({ error: 'A selection state is required.' }, 400);
  }
  if (action === 'favorite' && typeof body.favorited !== 'boolean') {
    return jsonResponse({ error: 'A favourite state is required.' }, 400);
  }
  const { data, error } = await admin.rpc(rpcName, rpcArgs);
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}


async function handleStudioGalleryActions(ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to view studio gallery actions.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_get_studio_gallery_actions', {
    p_actor_id: actorId,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data ?? { selections: [], favorites: [] });
}

async function handleStudioSelection(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to manage studio final selections.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in studio user could not be verified.' }, 401);
  if (!isUuid(body.event_id) || !isUuid(body.media_asset_id) || typeof body.selected !== 'boolean') {
    return jsonResponse({ error: 'Provide a valid event, photo and final-selection state.' }, 400);
  }
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_studio_update_client_selection', {
    p_event_id: body.event_id,
    p_media_asset_id: body.media_asset_id,
    p_actor_id: actorId,
    p_selected: body.selected,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}

async function handleRecordClientActivity(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || body.activity !== 'gallery_view' || body.media_asset_id !== undefined) {
    return jsonResponse({ error: 'Provide a valid gallery token for a gallery-view activity.' }, 400);
  }
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const tokenHash = await hashGalleryToken(body.token);
  const { data, error } = await admin.rpc('lens_record_client_gallery_activity', {
    p_token_hash: tokenHash,
    p_action: 'gallery_view',
    p_media_asset_id: null,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}


async function handleSetFaceIndexConsent(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to manage event face-index consent.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  if (!isUuid(body.event_id) || typeof body.accepted !== 'boolean') {
    return jsonResponse({ error: 'Provide a valid event ID and consent choice.' }, 400);
  }
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_set_event_face_index_consent', {
    p_event_id: body.event_id,
    p_actor_id: actorId,
    p_notice_version: STUDIO_FACE_INDEX_NOTICE_VERSION,
    p_accepted: body.accepted,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
}

async function handleIndexFaces(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to sync the event face index.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  if (!isUuid(body.event_id) || !isUuid(body.media_asset_id) ||
      !Array.isArray(body.descriptors) || body.descriptors.length > 100) {
    return jsonResponse({ error: 'Provide a valid event, photo and face descriptor list.' }, 400);
  }
  const descriptors = body.descriptors as unknown[];
  for (const face of descriptors) {
    if (!Array.isArray(face) || face.length !== 128 ||
        face.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < -2 || value > 2)) {
      return jsonResponse({ error: 'Each face descriptor must contain 128 finite numeric values.' }, 400);
    }
  }

  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_upsert_event_face_embeddings', {
    p_event_id: body.event_id,
    p_media_asset_id: body.media_asset_id,
    p_actor_id: actorId,
    p_model_name: FACE_MODEL_NAME,
    p_model_version: FACE_MODEL_VERSION,
    p_embeddings: descriptors,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse({
    indexed_faces: Number(data ?? 0),
    model_name: FACE_MODEL_NAME,
    model_version: FACE_MODEL_VERSION,
    selfie_uploaded: false,
  });
}

async function handleClearFaceIndex(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to clear the event face index.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  if (!isUuid(body.event_id)) return jsonResponse({ error: 'Provide a valid event ID.' }, 400);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_clear_event_face_index', {
    p_event_id: body.event_id,
    p_actor_id: actorId,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse({ deleted_descriptors: Number(data ?? 0) });
}

const handler = withSupabase(
  { auth: ['user', 'publishable'] },
  async (req, ctx) => {
    if (req.method !== 'POST') return jsonResponse({ error: 'Use POST for gallery access requests.' }, 405);

    let body: RequestBody;
    try {
      body = await req.json() as RequestBody;
    } catch {
      return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Request body must be a JSON object.' }, 400);
    }

    const passwordGatedActions = new Set([
      'resolve',
      'register-guest',
      'confirm-instagram',
      'set-consent',
      'search-guest',
      'client-selection',
      'client-favorite',
      'guest-favorite',
      'record-client-activity',
    ]);
    if (typeof body.action === 'string' && passwordGatedActions.has(body.action) && isGalleryToken(body.token)) {
      const passwordResponse = await enforceGalleryPassword(body, ctx, req);
      if (passwordResponse) return passwordResponse;
    }

    switch (body.action) {
      case 'create':
        return await handleCreate(body, ctx);
      case 'revoke':
        return await handleRevoke(body, ctx);
      case 'resolve':
        return await handleResolve(body, ctx);
      case 'register-guest':
        return await handleRegisterGuest(body, ctx);
      case 'confirm-instagram':
        return await handleConfirmGuestInstagram(body, ctx);
      case 'set-consent':
        return await handleConsent(body, ctx);
      case 'search-guest':
        return await handleGuestSearch(body, ctx);
      case 'client-selection':
        return await handleClientAction(body, ctx, 'selection');
      case 'client-favorite':
        return await handleClientAction(body, ctx, 'favorite');
      case 'guest-favorite':
        return await handleGuestFavorite(body, ctx);
      case 'record-client-activity':
        return await handleRecordClientActivity(body, ctx);
      case 'studio-gallery-actions':
        return await handleStudioGalleryActions(ctx);
      case 'studio-selection':
        return await handleStudioSelection(body, ctx);
      case 'index-faces':
        return await handleIndexFaces(body, ctx);
      case 'set-face-index-consent':
        return await handleSetFaceIndexConsent(body, ctx);
      case 'clear-face-index':
        return await handleClearFaceIndex(body, ctx);
      default:
        return jsonResponse({ error: 'Unsupported gallery access action.' }, 400);
    }
  },
);

export default {
  fetch: async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    return await handler(req);
  },
};
