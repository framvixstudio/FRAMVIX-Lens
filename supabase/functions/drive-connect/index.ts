import { withSupabase } from '@supabase/server';

type Context = {
  authMode: string;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
  supabaseAdmin: unknown;
};
type SupabaseError = { message?: string } | null;
type SupabaseResult<T> = { data: T | null; error: SupabaseError };
type AdminClient = {
  rpc(name: string, args: Record<string, unknown>): Promise<SupabaseResult<unknown>>;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function env(name: string) { return Deno.env.get(name)?.trim() ?? ''; }
function getActorId(ctx: Context) {
  const value = ctx.userClaims?.id ?? ctx.jwtClaims?.sub;
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : null;
}
async function sha256(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function redirectUri(requested?: unknown) {
  const configured = env('GOOGLE_REDIRECT_URI');
  const allowed = env('GOOGLE_REDIRECT_URIS')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (configured && !allowed.includes(configured)) allowed.unshift(configured);

  const candidate = typeof requested === 'string' && requested.trim()
    ? requested.trim()
    : configured;
  if (!candidate) {
    throw new Error('Set GOOGLE_REDIRECT_URI or GOOGLE_REDIRECT_URIS to the Lens /drive/callback URL.');
  }
  if (!allowed.includes(candidate)) {
    throw new Error('This Lens domain is not in GOOGLE_REDIRECT_URIS. Add its exact HTTPS /drive/callback URL to the Supabase Edge Function secrets.');
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error('The Google OAuth callback URL is invalid.');
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
  if (!secure || url.pathname !== '/drive/callback' || url.search || url.hash) {
    throw new Error('Google OAuth callbacks must use HTTPS and end exactly in /drive/callback (localhost is allowed only for development).');
  }
  return url.toString();
}
function getGoogleCredentials() {
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Google OAuth client ID and secret are not configured on the server.');
  return { clientId, clientSecret };
}

const handler = withSupabase({ auth: ['user'] }, async (req, ctx) => {
  if (req.method !== 'POST') return json({ error: 'Use POST to connect Google Drive.' }, 405);
  const actorId = getActorId(ctx as Context);
  if (!actorId) return json({ error: 'Sign in to FRAMVIX Lens before connecting Drive.' }, 401);

  let body: { action?: unknown; code?: unknown; state?: unknown; redirect_uri?: unknown };
  try {
    body = await req.json() as typeof body;
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400);
  }
  const admin = (ctx as Context).supabaseAdmin as AdminClient;

  if (body.action === 'start') {
    let callback: string;
    let credentials: ReturnType<typeof getGoogleCredentials>;
    try {
      callback = redirectUri(body.redirect_uri);
      credentials = getGoogleCredentials();
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Google OAuth is not configured.' }, 503);
    }

    const { data: ownerId, error: ownerError } = await admin.rpc('lens_resolve_studio_owner_id', {
      p_actor_id: actorId,
    });
    if (ownerError || typeof ownerId !== 'string' || !UUID_PATTERN.test(ownerId)) {
      return json({ error: 'Your account does not have an active owner/admin/editor studio membership.' }, 403);
    }

    const state = randomState();
    const { error: stateError } = await admin.rpc('lens_create_drive_oauth_state', {
      p_owner_id: ownerId,
      p_actor_id: actorId,
      p_state_hash: await sha256(state),
    });
    if (stateError) {
      console.error('Drive OAuth state creation failed:', stateError.message ?? 'unknown');
      return json({ error: 'Could not create a secure Google Drive connection request.' }, 403);
    }

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.search = new URLSearchParams({
      client_id: credentials.clientId,
      redirect_uri: callback,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      access_type: 'offline',
      include_granted_scopes: 'true',
      prompt: 'consent select_account',
      state,
    }).toString();
    return json({ authorize_url: authUrl.toString() });
  }

  if (body.action === 'exchange') {
    if (typeof body.code !== 'string' || body.code.length < 20 || body.code.length > 4096 ||
        typeof body.state !== 'string' || !STATE_PATTERN.test(body.state)) {
      return json({ error: 'Google returned an invalid authorization code or state.' }, 400);
    }

    let callback: string;
    let credentials: ReturnType<typeof getGoogleCredentials>;
    try {
      callback = redirectUri(body.redirect_uri);
      credentials = getGoogleCredentials();
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Google OAuth is not configured.' }, 503);
    }

    // The same authenticated Lens user who started OAuth must complete it.
    const { data: ownerId, error: stateError } = await admin.rpc('lens_consume_drive_oauth_state', {
      p_state_hash: await sha256(body.state),
      p_actor_id: actorId,
    });
    if (stateError || typeof ownerId !== 'string' || !UUID_PATTERN.test(ownerId)) {
      return json({ error: 'This Google connection request expired or was started by another signed-in user. Start again from Lens.' }, 403);
    }

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: body.code,
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        redirect_uri: callback,
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenResponse.json() as {
      refresh_token?: string;
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error('Google OAuth code exchange failed:', tokenData.error ?? tokenResponse.status);
      return json({ error: tokenData.error_description || 'Google could not complete the Drive connection. Start again from Lens.' }, 502);
    }

    let refreshToken = tokenData.refresh_token ?? '';
    if (!refreshToken) {
      const existing = await admin.rpc('lens_get_drive_refresh_token', { p_owner_id: ownerId });
      if (!existing.error && typeof existing.data === 'string') refreshToken = existing.data;
    }
    if (!refreshToken) {
      return json({ error: 'Google did not return a refresh token. Remove FRAMVIX Lens from your Google Account connections, then connect again and approve offline access.' }, 409);
    }

    const { error: storeError } = await admin.rpc('lens_store_drive_refresh_token', {
      p_owner_id: ownerId,
      p_refresh_token: refreshToken,
    });
    if (storeError) {
      console.error('Drive refresh token storage failed:', storeError.message ?? 'unknown');
      return json({ error: 'Google connected, but Lens could not securely save the refresh token in Supabase Vault.' }, 500);
    }

    return json({ connected: true, message: 'Google Drive is now connected to this FRAMVIX Studio account.' });
  }

  return json({ error: 'Unsupported Google Drive connection action.' }, 400);
});

export default {
  fetch: async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    return await handler(req);
  },
};
