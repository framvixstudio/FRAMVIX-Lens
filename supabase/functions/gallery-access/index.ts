import { withSupabase } from '@supabase/server';
import {
  generateGalleryToken,
  hashGalleryToken,
  isGalleryToken,
  isUuid,
} from './helpers.ts';

const SIGNED_URL_TTL_SECONDS = 300;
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
  token?: unknown;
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
type GalleryQuery<T> = PromiseLike<SupabaseResult<T[]>> & {
  select(columns: string): GalleryQuery<T>;
  eq(column: string, value: unknown): GalleryQuery<T>;
  not(column: string, operator: string, value: unknown): GalleryQuery<T>;
  is(column: string, value: null): GalleryQuery<T>;
  order(column: string, options: { ascending: boolean }): GalleryQuery<T>;
  limit(count: number): PromiseLike<SupabaseResult<T[]>>;
};
type SupabaseAdminClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<SupabaseResult<unknown>>;
  from(table: 'media_assets'): GalleryQuery<GalleryMediaRow>;
  from(table: 'event_folders'): GalleryQuery<GalleryFolderRow>;
  from(table: 'client_selections'): GalleryQuery<ClientStateRow>;
  from(table: 'client_favorites'): GalleryQuery<ClientStateRow>;
  storage: {
    from(bucket: string): {
      createSignedUrls(paths: string[], expiresIn: number): PromiseLike<SupabaseResult<Array<{
        path?: string | null;
        signedUrl?: string | null;
      }>>>;
    };
  };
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
  preview_bucket: string | null;
  preview_path: string | null;
  thumbnail_bucket: string | null;
  thumbnail_path: string | null;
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
  preview_bucket: string;
  preview_path: string;
  thumbnail_bucket: string | null;
  thumbnail_path: string | null;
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

function isSafePreviewPath(ownerId: string, path: unknown): path is string {
  if (typeof path !== 'string' || !path.startsWith(ownerId + '/')) return false;
  const parts = path.split('/');
  return parts.length >= 3 && parts.every((part) => part.length > 0 && part !== '.' && part !== '..');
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

async function signPreviewRows(
  admin: SupabaseAdminClient,
  ownerId: string,
  rows: PreviewRow[],
): Promise<Array<Record<string, unknown>>> {
  const validRows = rows.filter((row) =>
    row.preview_bucket === 'lens-previews' &&
    isSafePreviewPath(ownerId, row.preview_path) &&
    (row.thumbnail_bucket === null || row.thumbnail_bucket === 'lens-previews') &&
    (row.thumbnail_path === null || isSafePreviewPath(ownerId, row.thumbnail_path))
  );

  const paths = [...new Set(validRows.flatMap((row) => [
    row.preview_path,
    ...(row.thumbnail_bucket === 'lens-previews' && row.thumbnail_path ? [row.thumbnail_path] : []),
  ]))];

  const signedUrlByPath = new Map<string, string>();
  for (let offset = 0; offset < paths.length; offset += 100) {
    const batch = paths.slice(offset, offset + 100);
    const { data, error } = await admin.storage.from('lens-previews').createSignedUrls(batch, SIGNED_URL_TTL_SECONDS);
    if (error) throw new Error('Private photo previews could not be prepared.');
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) signedUrlByPath.set(item.path, item.signedUrl);
    }
  }

  return validRows.flatMap((row) => {
    const previewUrl = signedUrlByPath.get(row.preview_path);
    if (!previewUrl) return [];
    const thumbnailUrl = row.thumbnail_path
      ? signedUrlByPath.get(row.thumbnail_path) ?? previewUrl
      : previewUrl;
    return [{
      id: row.media_asset_id,
      name: row.name,
      mime_type: row.mime_type,
      width: row.width,
      height: row.height,
      distance: row.distance,
      preview_url: previewUrl,
      thumbnail_url: thumbnailUrl,
      download_allowed: row.download_allowed,
      screenshot_watermark: row.screenshot_watermark,
      favorited: Boolean(row.favorited),
    }];
  });
}

async function handleCreate(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to create gallery links.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  if (!isUuid(body.event_id) || !isAccessType(body.access_type)) {
    return jsonResponse({ error: 'Provide a valid event_id and access_type.' }, 400);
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

  const token = generateGalleryToken();
  const tokenHash = await hashGalleryToken(token);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_create_gallery_access_token', {
    p_event_id: body.event_id,
    p_access_type: body.access_type,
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

  return jsonResponse({
    token,
    token_id: data,
    access_type: body.access_type,
    expires_at: expiresAt,
    rotated: true,
  }, 201);
}

async function handleRevoke(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user') return jsonResponse({ error: 'Sign in to revoke gallery links.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return jsonResponse({ error: 'The signed-in user could not be verified.' }, 401);
  if (!isUuid(body.event_id) || !isAccessType(body.access_type)) {
    return jsonResponse({ error: 'Provide a valid event_id and access_type.' }, 400);
  }

  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_revoke_gallery_access_tokens', {
    p_event_id: body.event_id,
    p_access_type: body.access_type,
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
    event?: Record<string, unknown>;
    permissions?: Record<string, unknown>;
  };
  if (!isUuid(access.owner_id) || !isUuid(access.event_id) || !isUuid(access.token_id) ||
      !access.event || typeof access.event !== 'object') {
    return jsonResponse({ error: 'This gallery link is unavailable.' }, 404);
  }

  let folders: Array<{ id: string; name: string; color: string; sort_order: number }> = [];
  let media: Array<Record<string, unknown>> = [];
  let driveOnlyMediaCount = 0;
  const permissions = access.permissions ?? {};
  const shouldListPhotos = access.access_type === 'client' ||
    (access.access_type === 'individual' &&
      permissions.all_photos_allowed === true &&
      permissions.access_mode === 'all-photos');

  // Event-level guest links resolve to event settings only. Individual guest tokens
  // receive photos only when their explicit event permission allows it.
  if (shouldListPhotos) {
    const { data: rows, error: mediaError } = await admin
      .from('media_assets')
      .select('id,file_name,mime_type,media_type,folder_id,preview_bucket,preview_path,thumbnail_bucket,thumbnail_path,width,height,sort_order,uploaded_at')
      .eq('owner_id', access.owner_id)
      .eq('event_id', access.event_id)
      .eq('media_type', 'photo')
      .eq('is_hidden', false)
      .not('preview_path', 'is', null)
      .order('sort_order', { ascending: true })
      .order('uploaded_at', { ascending: true })
      .limit(MAX_GALLERY_ITEMS);

    if (mediaError) {
      console.error('gallery-access media lookup failed:', mediaError.code ?? 'unknown');
      return jsonResponse({ error: 'The gallery photos could not be loaded right now.' }, 500);
    }

    const validRows = (rows ?? []).filter((row: GalleryMediaRow) =>
      row.preview_bucket === 'lens-previews' &&
      isSafePreviewPath(access.owner_id!, row.preview_path)
    ) as GalleryMediaRow[];

    const signedUrlByPath = new Map<string, string>();
    const allPaths = [...new Set(validRows.flatMap((row) => [
      row.preview_path!,
      ...(row.thumbnail_bucket === 'lens-previews' && row.thumbnail_path && isSafePreviewPath(access.owner_id!, row.thumbnail_path)
        ? [row.thumbnail_path]
        : []),
    ]))];

    for (let offset = 0; offset < allPaths.length; offset += 100) {
      const batch = allPaths.slice(offset, offset + 100);
      const { data: signed, error: signedError } = await admin.storage
        .from('lens-previews')
        .createSignedUrls(batch, SIGNED_URL_TTL_SECONDS);
      if (signedError) {
        console.error('gallery-access signing failed:', signedError.name ?? 'unknown');
        return jsonResponse({ error: 'The gallery photos could not be prepared right now.' }, 500);
      }
      for (const item of signed ?? []) {
        if (item.path && item.signedUrl) signedUrlByPath.set(item.path, item.signedUrl);
      }
    }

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

    media = validRows.flatMap((row) => {
      const previewUrl = signedUrlByPath.get(row.preview_path!);
      if (!previewUrl) return [];
      const thumbnailUrl = row.thumbnail_bucket === 'lens-previews' && row.thumbnail_path
        ? signedUrlByPath.get(row.thumbnail_path) ?? previewUrl
        : previewUrl;
      return [{
        id: row.id,
        name: row.file_name,
        mime_type: row.mime_type,
        media_type: row.media_type,
        folder_id: row.folder_id,
        width: row.width,
        height: row.height,
        sort_order: row.sort_order,
        uploaded_at: row.uploaded_at,
        preview_url: previewUrl,
        thumbnail_url: thumbnailUrl,
        client_selected: selectedIds.has(row.id),
        client_favorited: favoriteIds.has(row.id),
      }];
    });

    if (access.access_type === 'client') {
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

      // Drive originals are intentionally not proxied through an unconfigured public endpoint.
      // Report their count rather than exposing a Drive URL or silently pretending the gallery is complete.
    }

    // Count only Drive-backed media which still lacks a shareable private preview.
    const { data: driveOnlyRows, error: driveOnlyError } = await admin
      .from('media_assets')
      .select('id')
      .eq('owner_id', access.owner_id)
      .eq('event_id', access.event_id)
      .eq('storage_provider', 'google_drive')
      .not('drive_file_id', 'is', null)
      .is('preview_path', null)
      .limit(MAX_GALLERY_ITEMS);
    if (driveOnlyError) {
      console.error('gallery-access Drive count failed:', driveOnlyError.code ?? 'unknown');
      return jsonResponse({ error: 'The gallery media status could not be loaded.' }, 500);
    }
    driveOnlyMediaCount = driveOnlyRows?.length ?? 0;
  }

  return jsonResponse({
    event: access.event,
    access_type: access.access_type,
    guest_access_id: access.guest_access_id ?? null,
    permissions,
    folders,
    media,
    drive_only_media_count: driveOnlyMediaCount,
    signed_url_ttl_seconds: SIGNED_URL_TTL_SECONDS,
    truncated: media.length >= MAX_GALLERY_ITEMS,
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
  return jsonResponse({ ...(data as Record<string, unknown>), token: individualToken }, 201);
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
  const { data, error } = await admin.rpc('lens_search_guest_faces', {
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

  const matches = await signPreviewRows(admin, access.owner_id, rawRows);
  return jsonResponse({
    matches,
    match_count: matches.length,
    permissions: access.permissions ?? {},
    signed_url_ttl_seconds: SIGNED_URL_TTL_SECONDS,
    notice_version: noticeVersion,
    selfie_received: false,
    selfie_stored: false,
  });
}


async function handleGuestDownload(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) || !isShortString(body.session_id, 128) ||
      !isUuid(body.media_asset_id)) {
    return jsonResponse({ error: 'Provide a valid guest link, session ID and photo ID.' }, 400);
  }
  const noticeVersion = typeof body.notice_version === 'string'
    ? body.notice_version.trim()
    : GUEST_CONSENT_NOTICE_VERSION;
  const [tokenHash, sessionHash] = await Promise.all([
    hashGalleryToken(body.token),
    hashGalleryToken(body.session_id),
  ]);
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const { data, error } = await admin.rpc('lens_record_guest_download', {
    p_token_hash: tokenHash,
    p_session_hash: sessionHash,
    p_notice_version: noticeVersion,
    p_media_asset_id: body.media_asset_id,
  });
  if (error) {
    const mapped = mapRpcError(error);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }
  return jsonResponse(data);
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

async function handleRecordClientActivity(body: RequestBody, ctx: EdgeContext) {
  if (ctx.authMode !== 'user' && ctx.authMode !== 'publishable') {
    return jsonResponse({ error: 'A valid FRAMVIX Lens app key is required.' }, 401);
  }
  if (!isGalleryToken(body.token) ||
      (body.activity !== 'gallery_view' && body.activity !== 'photo_download')) {
    return jsonResponse({ error: 'Provide a valid gallery token and activity type.' }, 400);
  }
  if (body.activity === 'photo_download' && !isUuid(body.media_asset_id)) {
    return jsonResponse({ error: 'A valid photo ID is required for downloads.' }, 400);
  }
  if (body.activity === 'gallery_view' && body.media_asset_id !== undefined) {
    return jsonResponse({ error: 'Gallery views do not accept a photo ID.' }, 400);
  }
  const admin = ctx.supabaseAdmin as SupabaseAdminClient;
  const tokenHash = await hashGalleryToken(body.token);
  const { data, error } = await admin.rpc('lens_record_client_gallery_activity', {
    p_token_hash: tokenHash,
    p_action: body.activity,
    p_media_asset_id: body.activity === 'photo_download' ? body.media_asset_id : null,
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

    switch (body.action) {
      case 'create':
        return await handleCreate(body, ctx);
      case 'revoke':
        return await handleRevoke(body, ctx);
      case 'resolve':
        return await handleResolve(body, ctx);
      case 'register-guest':
        return await handleRegisterGuest(body, ctx);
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
      case 'guest-download':
        return await handleGuestDownload(body, ctx);
      case 'record-client-activity':
        return await handleRecordClientActivity(body, ctx);
      case 'studio-gallery-actions':
        return await handleStudioGalleryActions(ctx);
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
