import { withSupabase } from '@supabase/server';

type Context = {
  authMode: string;
  userClaims?: { id?: unknown } | null;
  jwtClaims?: { sub?: unknown } | null;
  supabaseAdmin: unknown;
};
type DbError = { message?: string; code?: string } | null;
type DbResult = { data: unknown; error: DbError };
type AdminQuery = PromiseLike<DbResult> & {
  select(columns: string): AdminQuery;
  eq(column: string, value: unknown): AdminQuery;
  in(column: string, values: unknown[]): AdminQuery;
  order(column: string, options?: { ascending?: boolean }): AdminQuery;
  maybeSingle(): Promise<DbResult>;
  single(): Promise<DbResult>;
  insert(values: Record<string, unknown>): AdminQuery;
  update(values: Record<string, unknown>): AdminQuery;
};
type AdminClient = {
  rpc(name: string, args: Record<string, unknown>): Promise<DbResult>;
  from(table: string): AdminQuery;
};
type DriveFile = {
  id: string;
  name?: string;
  mimeType?: string;
  webViewLink?: string;
  size?: string;
  appProperties?: Record<string, string>;
};
type SelectedMedia = {
  id: string;
  file_name: string;
  mime_type: string;
  media_type: string;
  drive_file_id: string | null;
  storage_provider: string;
  is_hidden: boolean;
};
type ManifestItem = {
  media_asset_id: string;
  source_drive_file_id: string;
  copied_drive_file_id: string;
  name: string;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin',
};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DESIGNER_EMAIL = (Deno.env.get('SELECTION_DESIGNER_EMAIL') || 'hackerkd4@gmail.com').trim().toLowerCase();
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function env(name: string) { return Deno.env.get(name)?.trim() ?? ''; }
function getActorId(ctx: Context) {
  const id = ctx.userClaims?.id ?? ctx.jwtClaims?.sub;
  return typeof id === 'string' && UUID_PATTERN.test(id) ? id : null;
}
function safeName(value: string) {
  return value.replace(/[\\/:*?"<>|\r\n]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 160) || 'FRAMVIX-Photo';
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
async function getDriveAccessToken(admin: AdminClient, ownerId: string) {
  const { data: refreshToken, error } = await admin.rpc('lens_get_drive_refresh_token', { p_owner_id: ownerId });
  if (error || typeof refreshToken !== 'string' || refreshToken.length < 20) {
    throw new Error('Connect Google Drive in the event Drive tab before creating a designer handoff.');
  }
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Google OAuth client credentials are not configured on Supabase.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const payload = await response.json() as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    console.error('Selection delivery Drive token refresh failed:', payload.error ?? response.status);
    throw new Error('Google Drive access needs reconnecting. Open Event → Drive → Connect / Reconnect studio Google Drive, then retry.');
  }
  return payload.access_token;
}
async function driveRequest<T>(accessToken: string, url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', 'Bearer ' + accessToken);
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json; charset=UTF-8');
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    let message = 'Google Drive request failed (' + response.status + ').';
    try {
      const payload = await response.json() as { error?: { message?: string; errors?: Array<{ reason?: string }> } };
      const reason = payload.error?.errors?.map((item) => item.reason || '').join(' ') || '';
      if (payload.error?.message) message = payload.error.message;
      if (/insufficientPermissions|insufficientFilePermissions|insufficient_scope/i.test(reason + ' ' + message)) {
        throw new Error('Drive sharing permission is not approved yet. Reconnect Google Drive from Event → Drive and approve the new file-management permission, then retry.');
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Drive sharing permission')) throw error;
    }
    throw new Error(message);
  }
  if (response.status === 204) return {} as T;
  return await response.json() as T;
}
async function createDeliveryFolder(accessToken: string, parentFolderId: string | null, eventId: string, deliveryId: string, selectionHash: string, eventTitle: string) {
  const metadata: Record<string, unknown> = {
    name: safeName(eventTitle + ' - Final Selection - ' + new Date().toISOString().slice(0, 10)),
    mimeType: FOLDER_MIME,
    appProperties: { framvixLens: 'true', framvixEventId: eventId, framvixDeliveryId: deliveryId, framvixSelectionHash: selectionHash },
  };
  if (parentFolderId) metadata.parents = [parentFolderId];
  return await driveRequest<DriveFile>(accessToken, DRIVE_API + '/files?supportsAllDrives=true&fields=id,name,mimeType,webViewLink', {
    method: 'POST', body: JSON.stringify(metadata),
  });
}
async function findExistingCopy(accessToken: string, folderId: string, mediaAssetId: string): Promise<DriveFile | null> {
  const q = "'" + folderId.replace(/'/g, "\\'") + "' in parents and appProperties has { key='framvixSourceMediaId' and value='" + mediaAssetId + "' } and trashed = false";
  const params = new URLSearchParams({ q, pageSize: '10', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: 'files(id,name,mimeType,webViewLink,appProperties)' });
  const result = await driveRequest<{ files?: DriveFile[] }>(accessToken, DRIVE_API + '/files?' + params.toString());
  return result.files?.[0] ?? null;
}
async function copyOriginal(accessToken: string, source: SelectedMedia, folderId: string, eventId: string, deliveryId: string, selectionHash: string): Promise<DriveFile> {
  if (!source.drive_file_id) throw new Error('The source Drive file is missing for ' + source.file_name + '.');
  const params = new URLSearchParams({ supportsAllDrives: 'true', fields: 'id,name,mimeType,size,webViewLink,appProperties' });
  const metadata = {
    name: safeName(source.file_name),
    parents: [folderId],
    appProperties: {
      framvixLens: 'true', framvixEventId: eventId, framvixDeliveryId: deliveryId,
      framvixSelectionHash: selectionHash, framvixSourceMediaId: source.id,
    },
  };
  return await driveRequest<DriveFile>(accessToken, DRIVE_API + '/files/' + encodeURIComponent(source.drive_file_id) + '/copy?' + params.toString(), {
    method: 'POST', body: JSON.stringify(metadata),
  });
}
async function shareFolder(accessToken: string, folderId: string, email: string, eventTitle: string): Promise<{ permissionId: string; notificationSent: boolean }> {
  const params = new URLSearchParams({ supportsAllDrives: 'true', fields: 'permissions(id,type,emailAddress,role)' });
  const permissions = await driveRequest<{ permissions?: Array<{ id: string; type: string; emailAddress?: string; role: string }> }>(
    accessToken,
    DRIVE_API + '/files/' + encodeURIComponent(folderId) + '/permissions?' + params.toString(),
  );
  const existing = (permissions.permissions ?? []).find((item) => item.type === 'user' && item.emailAddress?.toLowerCase() === email);
  if (existing && ['writer', 'owner', 'organizer', 'fileOrganizer'].includes(existing.role)) return { permissionId: existing.id, notificationSent: false };
  if (existing) {
    const update = new URLSearchParams({ supportsAllDrives: 'true', fields: 'id,role' });
    const changed = await driveRequest<{ id: string }>(accessToken, DRIVE_API + '/files/' + encodeURIComponent(folderId) + '/permissions/' + encodeURIComponent(existing.id) + '?' + update.toString(), {
      method: 'PATCH', body: JSON.stringify({ role: 'writer' }),
    });
    return { permissionId: changed.id, notificationSent: false };
  }
  const create = new URLSearchParams({ supportsAllDrives: 'true', sendNotificationEmail: 'true', emailMessage: 'The final photo selection for ' + eventTitle + ' is ready for album design. The folder contains original, unwatermarked files copied by FRAMVIX Lens.', fields: 'id,type,emailAddress,role' });
  const created = await driveRequest<{ id: string }>(accessToken, DRIVE_API + '/files/' + encodeURIComponent(folderId) + '/permissions?' + create.toString(), {
    method: 'POST', body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: email }),
  });
  return { permissionId: created.id, notificationSent: true };
}
async function handleCreate(body: { event_id?: unknown }, ctx: Context) {
  if (ctx.authMode !== 'user') return json({ error: 'Sign in to FRAMVIX Lens before creating a designer handoff.' }, 401);
  const actorId = getActorId(ctx);
  if (!actorId) return json({ error: 'The signed-in studio user could not be verified.' }, 401);
  if (typeof body.event_id !== 'string' || !UUID_PATTERN.test(body.event_id)) return json({ error: 'Provide a valid event ID.' }, 400);
  const admin = ctx.supabaseAdmin as AdminClient;
  const ownerResult = await admin.rpc('lens_resolve_studio_owner_id', { p_actor_id: actorId });
  const ownerId = ownerResult.data;
  if (ownerResult.error || typeof ownerId !== 'string' || !UUID_PATTERN.test(ownerId)) return json({ error: 'Your account does not have an active studio owner/admin/editor membership.' }, 403);
  const accessResult = await admin.rpc('lens_can_access_drive_media', { p_owner_id: ownerId, p_actor_id: actorId });
  if (accessResult.error || accessResult.data !== true) return json({ error: 'You are not allowed to create deliveries for this studio.' }, 403);

  const eventResult = await admin.from('events').select('id,owner_id,title,selection_phase,selection_locked_at,custom_settings').eq('id', body.event_id).eq('owner_id', ownerId).maybeSingle();
  if (eventResult.error || !eventResult.data) return json({ error: 'The event was not found in this studio.' }, 404);
  const event = eventResult.data as { id: string; owner_id: string; title: string; selection_phase: string; selection_locked_at: string | null; custom_settings: unknown };
  if (event.selection_phase !== 'locked' || !event.selection_locked_at) return json({ error: 'Lock the final photo selection in Studio before creating its Drive handoff.' }, 409);

  const selectionResult = await admin.from('client_selections').select('media_asset_id').eq('owner_id', ownerId).eq('event_id', event.id).eq('selection_phase', 'final');
  if (selectionResult.error) throw new Error('Could not read the locked final selection: ' + selectionResult.error.message);
  const selectedIds = Array.from(new Set(((selectionResult.data ?? []) as Array<{ media_asset_id: string }>).map((item) => item.media_asset_id)));
  if (!selectedIds.length) return json({ error: 'No final photos are selected for this locked event.' }, 409);

  const mediaResult = await admin.from('media_assets').select('id,file_name,mime_type,media_type,drive_file_id,storage_provider,is_hidden').eq('owner_id', ownerId).eq('event_id', event.id).in('id', selectedIds).order('sort_order', { ascending: true });
  if (mediaResult.error) throw new Error('Could not verify selected Drive originals: ' + mediaResult.error.message);
  const media = (mediaResult.data ?? []) as SelectedMedia[];
  if (media.length !== selectedIds.length || media.some((item) => item.media_type !== 'photo' || item.is_hidden || item.storage_provider !== 'google_drive' || !item.drive_file_id)) {
    return json({ error: 'One or more selected photos no longer have an available Google Drive original. Sync the event media and retry.' }, 409);
  }
  const selectionHash = await sha256(event.selection_locked_at + '|' + media.map((item) => item.id + ':' + item.drive_file_id).sort().join('|'));
  const designerEmail = DESIGNER_EMAIL;
  const existingResult = await admin.from('selection_deliveries').select('*').eq('owner_id', ownerId).eq('event_id', event.id).eq('selection_hash', selectionHash).maybeSingle();
  if (existingResult.error) throw new Error('Could not read the delivery record: ' + existingResult.error.message);
  let delivery = existingResult.data as Record<string, unknown> | null;
  if (!delivery) {
    const insertResult = await admin.from('selection_deliveries').insert({
      owner_id: ownerId, event_id: event.id, selection_hash: selectionHash, designer_email: designerEmail,
      status: 'pending', manifest: [], file_count: 0,
    }).select('*').single();
    if (insertResult.error) {
      if (insertResult.error.code === '23505') {
        const retryLookup = await admin.from('selection_deliveries').select('*').eq('owner_id', ownerId).eq('event_id', event.id).eq('selection_hash', selectionHash).maybeSingle();
        if (retryLookup.error || !retryLookup.data) throw new Error('A delivery was started concurrently. Refresh the Selections tab and retry.');
        delivery = retryLookup.data as Record<string, unknown>;
      } else throw new Error('Could not start the Drive delivery record: ' + insertResult.error.message);
    } else delivery = insertResult.data as Record<string, unknown>;
  }
  if (!delivery) throw new Error('Could not initialise the Drive delivery.');
  const deliveryId = String(delivery.id);
  const manifest = Array.isArray(delivery.manifest) ? delivery.manifest as ManifestItem[] : [];
  const manifestByMediaId = new Map(manifest.map((item) => [item.media_asset_id, item]));
  await admin.from('selection_deliveries').update({ status: 'processing', last_error: null, updated_at: new Date().toISOString() }).eq('id', deliveryId);

  try {
    const accessToken = await getDriveAccessToken(admin, ownerId);
    const customSettings = event.custom_settings && typeof event.custom_settings === 'object' && !Array.isArray(event.custom_settings)
      ? event.custom_settings as Record<string, unknown>
      : {};
    const destination = customSettings.driveDestination && typeof customSettings.driveDestination === 'object'
      ? customSettings.driveDestination as Record<string, unknown>
      : {};
    const parentFolderId = typeof destination.folderId === 'string' && destination.folderId.length >= 10 ? destination.folderId : null;
    let folderId = typeof delivery.drive_folder_id === 'string' ? delivery.drive_folder_id : '';
    let folderUrl = typeof delivery.drive_folder_url === 'string' ? delivery.drive_folder_url : '';
    if (!folderId) {
      const folder = await createDeliveryFolder(accessToken, parentFolderId, event.id, deliveryId, selectionHash, event.title);
      folderId = folder.id;
      folderUrl = folder.webViewLink || 'https://drive.google.com/drive/folders/' + folderId;
      const savedFolder = await admin.from('selection_deliveries').update({ drive_folder_id: folderId, drive_folder_url: folderUrl, updated_at: new Date().toISOString() }).eq('id', deliveryId);
      if (savedFolder.error) throw new Error('Drive folder was created, but its ID could not be saved. Retry to resume safely.');
    }

    let completedCount = manifestByMediaId.size;
    for (const asset of media) {
      if (manifestByMediaId.has(asset.id)) continue;
      let copied = await findExistingCopy(accessToken, folderId, asset.id);
      if (!copied) copied = await copyOriginal(accessToken, asset, folderId, event.id, deliveryId, selectionHash);
      if (!copied.id) throw new Error('Google Drive did not return the copied file ID for ' + asset.file_name + '.');
      const item: ManifestItem = {
        media_asset_id: asset.id, source_drive_file_id: asset.drive_file_id!, copied_drive_file_id: copied.id,
        name: copied.name || asset.file_name,
      };
      manifestByMediaId.set(asset.id, item);
      const nextManifest = Array.from(manifestByMediaId.values());
      const savedFile = await admin.from('selection_deliveries').update({ manifest: nextManifest, file_count: nextManifest.length, updated_at: new Date().toISOString() }).eq('id', deliveryId);
      if (savedFile.error) throw new Error('Copied ' + asset.file_name + ', but the delivery manifest could not be saved. Retry is safe.');
      completedCount = nextManifest.length;
    }

    const sharing = await shareFolder(accessToken, folderId, designerEmail, event.title);
    const finished = await admin.from('selection_deliveries').update({
      status: 'completed', designer_email: designerEmail, file_count: completedCount,
      share_permission_id: sharing.permissionId, shared_at: new Date().toISOString(), last_error: null,
      drive_folder_url: folderUrl, updated_at: new Date().toISOString(),
    }).eq('id', deliveryId);
    if (finished.error) throw new Error('The Drive folder was shared, but delivery status could not be saved. Retry to reconcile the status.');
    try {
      await admin.from('activity_events').insert({
        owner_id: ownerId, event_id: event.id, actor_user_id: actorId, actor_label: 'FRAMVIX Studio',
        action: 'selection_drive_handoff_completed',
        details: completedCount + ' original photos shared with ' + designerEmail,
        metadata: { delivery_id: deliveryId, folder_id: folderId, file_count: completedCount, designer_email: designerEmail },
      });
    } catch { /* Delivery success must not depend on optional activity logging. */ }
    return json({ status: 'completed', delivery_id: deliveryId, folder_id: folderId, folder_url: folderUrl, file_count: completedCount, designer_email: designerEmail, notification_sent: sharing.notificationSent });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google Drive handoff failed.';
    await admin.from('selection_deliveries').update({ status: 'failed', last_error: message.slice(0, 1000), updated_at: new Date().toISOString() }).eq('id', deliveryId);
    return json({ error: message, delivery_id: deliveryId, retryable: true }, 502);
  }
}

const handler = withSupabase({ auth: ['user'] }, async (req, ctx) => {
  if (req.method !== 'POST') return json({ error: 'Use POST to create a selection delivery.' }, 405);
  let body: { action?: unknown; event_id?: unknown };
  try { body = await req.json() as typeof body; } catch { return json({ error: 'Request body must be valid JSON.' }, 400); }
  if (body.action !== 'create') return json({ error: 'Unsupported selection-delivery action.' }, 400);
  try { return await handleCreate(body, ctx as Context); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Could not create the Drive handoff.' }, 502); }
});

export default {
  fetch: async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    return await handler(req);
  },
};
