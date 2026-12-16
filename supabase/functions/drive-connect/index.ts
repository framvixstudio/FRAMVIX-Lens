import { withSupabase } from '@supabase/server';
import { createClient } from '@supabase/supabase-js';

type Context = {
  authMode: string;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
  supabaseAdmin: unknown;
};
type AdminClient = {
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message?: string } | null }>;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function env(name: string) { return Deno.env.get(name)?.trim() ?? ''; }
function getActorId(ctx: Context) {
  const value = ctx.userClaims?.id ?? ctx.jwtClaims?.sub;
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}
async function sha256(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function redirectUri() {
  return env('GOOGLE_REDIRECT_URI') || env('SUPABASE_URL').replace(/\/$/, '') + '/functions/v1/drive-connect';
}
function getAdminClient() {
  const raw = env('SUPABASE_SECRET_KEYS');
  let key = '';
  if (raw) {
    try { key = (JSON.parse(raw) as Record<string, string>).default ?? ''; } catch { /* legacy fallback */ }
  }
  key ||= env('SUPABASE_SERVICE_ROLE_KEY');
  if (!env('SUPABASE_URL') || !key) throw new Error('Supabase server credentials are unavailable.');
  return createClient(env('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}
function callbackPage(title: string, message: string, ok: boolean) {
  const appUrl = env('LENS_APP_URL');
  let link = '';
  if (appUrl) {
    try {
      const destination = new URL(appUrl);
      if (destination.protocol === 'https:' || destination.hostname === 'localhost') {
        link = '<p><a href="' + escapeHtml(destination.toString()) + '">Return to FRAMVIX Lens</a></p>';
      }
    } catch { /* do not render an invalid return URL */ }
  }
  const colour = ok ? '#247a4a' : '#b54747';
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escapeHtml(title) + '</title><body style="font-family:Inter,system-ui,sans-serif;background:#f6f4ef;color:#24221f;display:grid;min-height:100vh;place-items:center;margin:0"><main style="max-width:520px;margin:24px;padding:36px;border-radius:22px;background:white;box-shadow:0 18px 60px #0001"><div style="font-size:12px;letter-spacing:.18em;color:#9a764e;font-weight:700">FRAMVIX LENS</div><h1>' +
    escapeHtml(title) + '</h1><p style="line-height:1.7">' + escapeHtml(message) + '</p><strong style="color:' + colour + '">' +
    (ok ? 'DRIVE CONNECTION COMPLETE' : 'CONNECTION NEEDS ATTENTION') + '</strong>' + link + '</main></body></html>';
  return new Response(html, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function handleCallback(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  if (oauthError) return callbackPage('Google Drive was not connected', 'Google returned: ' + oauthError, false);
  if (!code || !state || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
    return callbackPage('Google Drive connection failed', 'The authorization response was incomplete. Return to Lens and try connecting again.', false);
  }
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    return callbackPage('Drive connection is not configured', 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to Supabase Edge Function secrets, then retry.', false);
  }
  const admin = getAdminClient();
  const { data: ownerId, error: stateError } = await admin.rpc('lens_consume_drive_oauth_state', { p_state_hash: await sha256(state) });
  if (stateError || typeof ownerId !== 'string' || !ownerId) {
    return callbackPage('This connection request has expired', 'For security, the one-time Google authorization request was not accepted. Start again from FRAMVIX Lens.', false);
  }
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
  });
  const tokenData = await tokenResponse.json() as { refresh_token?: string; access_token?: string; error?: string; error_description?: string };
  if (!tokenResponse.ok || !tokenData.access_token) {
    return callbackPage('Google authorization could not be completed', tokenData.error_description || tokenData.error || 'Google did not return an access token. Try connecting again.', false);
  }
  let refreshToken = tokenData.refresh_token ?? '';
  if (!refreshToken) {
    const existing = await admin.rpc('lens_get_drive_refresh_token', { p_owner_id: ownerId });
    if (!existing.error && typeof existing.data === 'string') refreshToken = existing.data;
  }
  if (!refreshToken) {
    return callbackPage('Google did not return a refresh token', 'Remove FRAMVIX Lens from your Google Account third-party connections, then connect again and approve offline Drive access.', false);
  }
  const { error: storeError } = await admin.rpc('lens_store_drive_refresh_token', { p_owner_id: ownerId, p_refresh_token: refreshToken });
  if (storeError) {
    console.error('Drive refresh token storage failed:', storeError.message ?? 'unknown');
    return callbackPage('Could not securely save Drive access', 'The connection succeeded, but Lens could not save the encrypted refresh token in Supabase Vault.', false);
  }
  return callbackPage('Google Drive connected', 'FRAMVIX Lens can now read your approved Drive photos and videos for private galleries. Originals remain in Google Drive.', true);
}

const startHandler = withSupabase({ auth: ['user'] }, async (req, ctx) => {
  if (req.method !== 'POST') return json({ error: 'Use POST to start the Drive connection.' }, 405);
  const actorId = getActorId(ctx as Context);
  if (!actorId) return json({ error: 'Sign in to FRAMVIX Lens before connecting Drive.' }, 401);
  const clientId = env('GOOGLE_CLIENT_ID');
  if (!clientId) return json({ error: 'GOOGLE_CLIENT_ID is not configured in Supabase Edge Function secrets.' }, 503);
  let body: { action?: string };
  try { body = await req.json() as { action?: string }; } catch { return json({ error: 'Request body must be valid JSON.' }, 400); }
  if (body.action !== 'start') return json({ error: 'Unsupported Drive connection action.' }, 400);
  const admin = ctx.supabaseAdmin as AdminClient;
  const { data: ownerId, error: ownerError } = await admin.rpc('lens_resolve_studio_owner_id', {
    p_actor_id: actorId,
  });
  if (ownerError || typeof ownerId !== 'string' || !/^[0-9a-f-]{36}$/i.test(ownerId)) {
    return json({ error: 'Your account does not have an active owner/admin/editor studio membership.' }, 403);
  }

  const state = randomState();
  const { error } = await admin.rpc('lens_create_drive_oauth_state', {
    p_owner_id: ownerId, p_actor_id: actorId, p_state_hash: await sha256(state),
  });
  if (error) return json({ error: error.message || 'Could not create a secure Drive connection request.' }, 403);
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(), response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.readonly', access_type: 'offline',
    include_granted_scopes: 'true', prompt: 'consent select_account', state,
  }).toString();
  return json({ authorize_url: authUrl.toString(), redirect_uri: redirectUri() });
});

export default {
  fetch: async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    const url = new URL(req.url);
    if (req.method === 'GET' && (url.searchParams.has('code') || url.searchParams.has('error'))) {
      try { return await handleCallback(req); }
      catch (error) {
        console.error('Drive OAuth callback failed:', error);
        return callbackPage('Google Drive connection failed', 'The server could not complete this connection. Check the Edge Function logs and try again.', false);
      }
    }
    return await startHandler(req);
  },
};
