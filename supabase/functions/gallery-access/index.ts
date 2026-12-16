import { withSupabase } from '@supabase/server';
import {
  generateGalleryToken,
  hashGalleryToken,
  isGalleryToken,
  isUuid,
} from './helpers.ts';

const SIGNED_URL_TTL_SECONDS = 300;
const MAX_GALLERY_ITEMS = 500;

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
};

type SupabaseError = { code?: string; name?: string } | null;
type SupabaseResult<T> = { data: T | null; error: SupabaseError };
type GalleryFolderRow = { id: string; name: string; color: string; sort_order: number };
type GalleryQuery<T> = PromiseLike<SupabaseResult<T[]>> & {
  select(columns: string): GalleryQuery<T>;
  eq(column: string, value: unknown): GalleryQuery<T>;
  not(column: string, operator: string, value: unknown): GalleryQuery<T>;
  order(column: string, options: { ascending: boolean }): GalleryQuery<T>;
  limit(count: number): PromiseLike<SupabaseResult<T[]>>;
};
type SupabaseAdminClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<SupabaseResult<unknown>>;
  from(table: 'media_assets'): GalleryQuery<GalleryMediaRow>;
  from(table: 'event_folders'): GalleryQuery<GalleryFolderRow>;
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

function mapRpcError(error: SupabaseError): { status: number; message: string } {
  if (error?.code === '42501') return { status: 403, message: 'You are not allowed to manage links for this event.' };
  if (error?.code === 'P0002') return { status: 404, message: 'The requested event or gallery link was not found.' };
  if (error?.code === '22023') return { status: 400, message: 'The gallery link request is invalid or the gallery is not enabled.' };
  return { status: 500, message: 'The gallery access service could not complete the request.' };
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
    owner_id?: string;
    event_id?: string;
    access_type?: string;
    event?: Record<string, unknown>;
    permissions?: Record<string, unknown>;
  };
  if (!isUuid(access.owner_id) || !isUuid(access.event_id) || !access.event || typeof access.event !== 'object') {
    return jsonResponse({ error: 'This gallery link is unavailable.' }, 404);
  }

  let folders: Array<{ id: string; name: string; color: string; sort_order: number }> = [];
  let media: Array<Record<string, unknown>> = [];

  // Guest discovery never receives the full event gallery. Its search flow is handled
  // separately after guest registration and explicit CatEye consent.
  if (access.access_type === 'client') {
    const { data: rows, error: mediaError } = await admin
      .from('media_assets')
      .select('id,file_name,mime_type,media_type,folder_id,preview_bucket,preview_path,thumbnail_bucket,thumbnail_path,width,height,sort_order,uploaded_at')
      .eq('owner_id', access.owner_id)
      .eq('event_id', access.event_id)
      .eq('storage_provider', 'supabase')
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
      typeof row.preview_path === 'string' &&
      row.preview_path.length > 0
    ) as GalleryMediaRow[];

    const allPaths = [...new Set(validRows.flatMap((row) => [
      row.preview_path!,
      ...(row.thumbnail_bucket === 'lens-previews' && row.thumbnail_path ? [row.thumbnail_path] : []),
    ]))];

    const signedUrlByPath = new Map<string, string>();
    for (let offset = 0; offset < allPaths.length; offset += 100) {
      const batch = allPaths.slice(offset, offset + 100);
      const { data: signed, error: signedError } = await admin
        .storage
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
      }];
    });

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

  return jsonResponse({
    event: access.event,
    access_type: access.access_type,
    permissions: access.permissions ?? {},
    folders,
    media,
    signed_url_ttl_seconds: SIGNED_URL_TTL_SECONDS,
    truncated: media.length >= MAX_GALLERY_ITEMS,
  });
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
