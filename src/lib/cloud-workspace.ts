import type { Json, Tables, TablesInsert } from './database.types';
import { supabase } from './supabase';
import {
  DEFAULT_EVENT_SETTINGS,
  type EventGuest,
  type EventFolder,
  type GalleryDesign,
  type LensActivity,
  type DriveFolderConnection,
  type DriveDestination,
  type WatermarkSettings,
  type LensEvent,
  type MediaAsset,
} from './types';

type EventRow = Tables<'events'>;
type EventInsert = TablesInsert<'events'>;
type FolderRow = Tables<'event_folders'>;
type FolderInsert = TablesInsert<'event_folders'>;
type GuestRow = Tables<'event_guest_access'>;
type GuestInsert = TablesInsert<'event_guest_access'>;
type ActivityRow = Tables<'activity_events'>;
type ActivityInsert = TablesInsert<'activity_events'>;
type MediaRow = Tables<'media_assets'>;
type MediaInsert = TablesInsert<'media_assets'>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isDatabaseUuid(value: string) {
  return UUID_PATTERN.test(value);
}

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function mapEventToRow(ownerId: string, event: LensEvent): EventInsert {
  const settings = { ...DEFAULT_EVENT_SETTINGS, ...event.settings };
  const suffix = event.id.slice(0, 8);
  return {
    id: event.id,
    owner_id: ownerId,
    slug: (slugify(event.clientName || event.name) || 'event') + '-' + suffix,
    event_code: event.id.slice(-8).toUpperCase(),
    title: event.name,
    event_type: event.type,
    event_date: event.date || null,
    venue: event.venue || null,
    client_name: event.clientName || null,
    client_phone: event.clientPhone || null,
    description: null,
    studio_notes: event.notes || null,
    welcome_message: event.galleryWelcome || null,
    status: event.status,
    published: settings.published,
    show_in_live_app: settings.showInLiveApp,
    client_gallery_enabled: Boolean(event.clientShareEnabled),
    guest_discovery_enabled: Boolean(event.guestShareEnabled),
    client_downloads_enabled: event.clientDownloadsEnabled !== false,
    guest_downloads_enabled: Boolean(event.guestDownloadsEnabled),
    download_mode: settings.downloadMode,
    download_password_enabled: settings.downloadPasswordEnabled,
    screenshot_watermark: settings.screenshotWatermark,
    instagram_follow_required: settings.instagramFollowRequired,
    guest_registration_required: settings.guestRegistrationRequired,
    guest_require_name: settings.guestRequireName,
    guest_require_phone: settings.guestRequirePhone,
    guest_require_email: settings.guestRequireEmail,
    max_photo_selection: settings.maxPhotoSelection,
    selection_deadline: settings.selectionDeadline
      ? new Date(settings.selectionDeadline + 'T23:59:59+05:30').toISOString()
      : null,
    selection_phase: settings.selectionPhase,
    selection_locked_at: settings.selectionLockedAt ?? null,
    auto_archive_days: settings.autoArchiveDays,
    gallery_design: (event.galleryDesign ?? {}) as EventRow['gallery_design'],
    custom_settings: {
      watermark: event.watermark ? event.watermark as unknown as Json : null,
      driveFolder: event.driveFolder ? event.driveFolder as unknown as Json : null,
      driveDestination: event.driveDestination ? event.driveDestination as unknown as Json : null,
    },
    cover_media_id: null, // Media IDs remain local until the private preview upload pipeline is connected.
    gallery_views: event.galleryViews ?? 0,
    guest_searches: event.guestSearches ?? 0,
    download_count: event.downloadCount ?? 0,
    created_at: event.createdAt,
    updated_at: event.updatedAt,
  };
}

function mapFolderToRow(ownerId: string, eventId: string, folder: EventFolder): FolderInsert | null {
  if (!isDatabaseUuid(folder.id)) return null;
  return {
    id: folder.id,
    owner_id: ownerId,
    event_id: eventId,
    name: folder.name,
    color: folder.color,
    sort_order: folder.sortOrder,
    created_at: folder.createdAt,
    updated_at: new Date().toISOString(),
  };
}

function mapGuestToRow(ownerId: string, eventId: string, guest: EventGuest): GuestInsert | null {
  if (!isDatabaseUuid(guest.id)) return null;
  return {
    id: guest.id,
    owner_id: ownerId,
    event_id: eventId,
    guest_name: guest.name,
    mobile: guest.mobile || null,
    email: guest.email || null,
    role: guest.role,
    admin_access: guest.adminAccess,
    screenshot_allowed: guest.screenshotAllowed,
    download_allowed: guest.downloadAllowed,
    all_photos_allowed: guest.allPhotosAllowed,
    blocked: guest.blocked,
    access_mode: guest.accessMode,
    registered_at: guest.registeredAt,
    device_label: guest.deviceLabel ?? null,
  };
}

export async function ensureStudioProfile(userId: string, email?: string | null) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('studio_profiles').upsert({
    owner_id: userId,
    studio_name: 'FRAMVIX Studio',
    contact_email: email ?? null,
    timezone: 'Asia/Kolkata',
  }, { onConflict: 'owner_id' });
  if (error) throw error;
}

export async function saveEventToCloud(ownerId: string, event: LensEvent) {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!isDatabaseUuid(event.id)) {
    return { synced: false, reason: 'This event was created by an older local preview and has a non-UUID ID. Create a new event to save it to the cloud.' };
  }

  const { error: eventError } = await supabase
    .from('events')
    .upsert(mapEventToRow(ownerId, event), { onConflict: 'id' });
  if (eventError) throw eventError;

  const folders = (event.folders ?? [])
    .map((folder) => mapFolderToRow(ownerId, event.id, folder))
    .filter((folder): folder is FolderInsert => Boolean(folder));
  if (folders.length) {
    const { error } = await supabase.from('event_folders').upsert(folders, { onConflict: 'id' });
    if (error) throw error;
  }

  const guests = (event.guests ?? [])
    .map((guest) => mapGuestToRow(ownerId, event.id, guest))
    .filter((guest): guest is GuestInsert => Boolean(guest));
  if (guests.length) {
    const { error } = await supabase.from('event_guest_access').upsert(guests, { onConflict: 'id' });
    if (error) throw error;
  }

  const activities = (event.activityLog ?? [])
    .filter((item) => isDatabaseUuid(item.id))
    .map((item): ActivityInsert => ({
      id: item.id,
      owner_id: ownerId,
      event_id: event.id,
      actor_label: item.actor || 'FRAMVIX Studio',
      action: item.action,
      details: item.details ?? null,
      created_at: item.createdAt,
    }));
  if (activities.length) {
    const { error } = await supabase.from('activity_events').upsert(activities, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }
  return { synced: true };
}

function mapFolderFromRow(row: FolderRow): EventFolder {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function mapGuestFromRow(row: GuestRow): EventGuest {
  return {
    id: row.id,
    name: row.guest_name,
    mobile: row.mobile ?? '',
    email: row.email ?? '',
    role: row.role === 'admin' ? 'admin' : 'guest',
    adminAccess: row.admin_access,
    screenshotAllowed: row.screenshot_allowed,
    downloadAllowed: row.download_allowed,
    allPhotosAllowed: row.all_photos_allowed,
    blocked: row.blocked,
    accessMode: row.access_mode as EventGuest['accessMode'],
    registeredAt: row.registered_at,
    deviceLabel: row.device_label ?? undefined,
  };
}

function mapActivityFromRow(row: ActivityRow): LensActivity {
  return {
    id: row.id,
    action: row.action,
    actor: row.actor_label,
    details: row.details ?? undefined,
    createdAt: row.created_at,
  };
}

function mapEventFromRow(
  row: EventRow,
  folders: EventFolder[],
  guests: EventGuest[],
  activityLog: LensActivity[],
): LensEvent {
  const customSettings = row.custom_settings as unknown as {
    watermark?: Partial<WatermarkSettings>;
    driveFolder?: DriveFolderConnection;
    driveDestination?: DriveDestination;
  };
  const settings: LensEvent['settings'] = {
    published: row.published,
    showInLiveApp: row.show_in_live_app,
    maxPhotoSelection: row.max_photo_selection,
    selectionDeadline: row.selection_deadline?.slice(0, 10) ?? '',
    autoArchiveDays: row.auto_archive_days,
    downloadMode: row.download_mode as NonNullable<LensEvent['settings']>['downloadMode'],
    downloadPasswordEnabled: row.download_password_enabled,
    screenshotWatermark: row.screenshot_watermark,
    instagramFollowRequired: row.instagram_follow_required,
    guestRegistrationRequired: row.guest_registration_required,
    guestRequireName: row.guest_require_name,
    guestRequirePhone: row.guest_require_phone,
    guestRequireEmail: row.guest_require_email,
    selectionPhase: row.selection_phase as NonNullable<LensEvent['settings']>['selectionPhase'],
    selectionLockedAt: row.selection_locked_at ?? undefined,
  };
  return {
    id: row.id,
    name: row.title,
    type: row.event_type,
    date: row.event_date ?? '',
    venue: row.venue ?? '',
    clientName: row.client_name ?? '',
    clientPhone: row.client_phone ?? '',
    notes: row.studio_notes ?? '',
    status: row.status as LensEvent['status'],
    galleryEnabled: row.published,
    clientDownloadsEnabled: row.client_downloads_enabled,
    guestDownloadsEnabled: row.guest_downloads_enabled,
    settings,
    folders,
    guests,
    galleryDesign: (row.gallery_design ?? {}) as Partial<GalleryDesign>,
    galleryWelcome: row.welcome_message ?? undefined,
    coverMediaId: row.cover_media_id ?? undefined,
    activityLog,
    watermark: customSettings?.watermark,
    driveFolder: customSettings?.driveFolder,
    driveDestination: customSettings?.driveDestination,
    galleryViews: row.gallery_views,
    guestSearches: row.guest_searches,
    downloadCount: row.download_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function loadCloudEvents(ownerId: string): Promise<LensEvent[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const [eventsResult, foldersResult, guestsResult, activityResult] = await Promise.all([
    supabase.from('events').select('*').eq('owner_id', ownerId).order('event_date', { ascending: false }),
    supabase.from('event_folders').select('*').eq('owner_id', ownerId).order('sort_order'),
    supabase.from('event_guest_access').select('*').eq('owner_id', ownerId).order('registered_at', { ascending: false }),
    supabase.from('activity_events').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(500),
  ]);
  if (eventsResult.error) throw eventsResult.error;
  if (foldersResult.error) throw foldersResult.error;
  if (guestsResult.error) throw guestsResult.error;
  if (activityResult.error) throw activityResult.error;

  return (eventsResult.data ?? []).map((row) => mapEventFromRow(
    row,
    (foldersResult.data ?? []).filter((folder) => folder.event_id === row.id).map(mapFolderFromRow),
    (guestsResult.data ?? []).filter((guest) => guest.event_id === row.id).map(mapGuestFromRow),
    (activityResult.data ?? []).filter((activity) => activity.event_id === row.id).map(mapActivityFromRow),
  ));
}



async function encodeJpeg(bitmap: ImageBitmap, maxEdge: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This browser cannot prepare a private photo preview.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('The browser could not encode this photo preview.'));
    }, 'image/jpeg', quality);
  });
  return blob;
}

async function sha256Hex(blob: Blob): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Uploads only a downscaled JPEG preview and thumbnail. The original file
 * remains in the local workspace until the Google Drive original pipeline
 * is connected. Storage is private and path-scoped by owner/event/media UUID.
 */
export async function uploadPhotoPreviewToCloud(
  ownerId: string,
  eventId: string,
  asset: MediaAsset,
): Promise<{ previewBytes: number; thumbnailBytes: number }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!isDatabaseUuid(ownerId) || !isDatabaseUuid(eventId) || !isDatabaseUuid(asset.id)) {
    throw new Error('Cloud photo upload requires UUID owner, event and media IDs.');
  }
  if (!asset.mimeType.startsWith('image/')) {
    throw new Error('Only photo previews can be uploaded to the private preview bucket.');
  }

  let bitmap: ImageBitmap | null = null;
  let previewPath = '';
  let thumbnailPath = '';
  try {
    bitmap = await createImageBitmap(asset.blob);
    const preview = await encodeJpeg(bitmap, 1920, 0.84);
    const thumbnail = await encodeJpeg(bitmap, 520, 0.76);
    const basePath = ownerId + '/' + eventId + '/' + asset.id;
    previewPath = basePath + '/preview.jpg';
    thumbnailPath = basePath + '/thumbnail.jpg';

    const storage = supabase.storage.from('lens-previews');
    const previewUpload = await storage.upload(previewPath, preview, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: true,
    });
    if (previewUpload.error) throw previewUpload.error;

    const thumbnailUpload = await storage.upload(thumbnailPath, thumbnail, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: true,
    });
    if (thumbnailUpload.error) throw thumbnailUpload.error;

    const row: MediaInsert = {
      id: asset.id,
      owner_id: ownerId,
      event_id: eventId,
      folder_id: asset.folderId && isDatabaseUuid(asset.folderId) ? asset.folderId : null,
      file_name: asset.name,
      mime_type: asset.mimeType,
      media_type: 'photo',
      file_size_bytes: asset.size,
      width: bitmap.width,
      height: bitmap.height,
      checksum_sha256: await sha256Hex(asset.blob),
      storage_provider: 'supabase',
      drive_file_id: asset.driveFileId ?? null,
      drive_original_path: asset.driveOriginalPath ?? null,
      preview_bucket: 'lens-previews',
      preview_path: previewPath,
      thumbnail_bucket: 'lens-previews',
      thumbnail_path: thumbnailPath,
      processing_status: 'ready',
      uploaded_by: ownerId,
      uploaded_at: asset.createdAt,
      created_at: asset.createdAt,
      updated_at: new Date().toISOString(),
    };
    const { error: rowError } = await supabase.from('media_assets').upsert(row, { onConflict: 'id' });
    if (rowError) throw rowError;
    return { previewBytes: preview.size, thumbnailBytes: thumbnail.size };
  } catch (error) {
    const paths = [previewPath, thumbnailPath].filter(Boolean);
    if (paths.length) {
      await supabase.storage.from('lens-previews').remove(paths);
    }
    throw error;
  } finally {
    bitmap?.close();
  }
}

/** Fetch cloud previews that are not already present in the current browser. */
export async function loadCloudMedia(ownerId: string, existingIds: Set<string>): Promise<MediaAsset[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('media_assets')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('storage_provider', 'supabase')
    .not('preview_path', 'is', null)
    .order('uploaded_at', { ascending: false })
    .limit(200);
  if (error) throw error;

  const pending = (data ?? []).filter((row) => !existingIds.has(row.id) && row.preview_bucket && row.preview_path);
  const loaded = await Promise.all(pending.map(async (row): Promise<MediaAsset | null> => {
    const { data: blob, error: downloadError } = await supabase!
      .storage.from(row.preview_bucket!)
      .download(row.preview_path!);
    if (downloadError || !blob) return null;
    return {
      id: row.id,
      eventId: row.event_id,
      name: row.file_name,
      mimeType: row.mime_type,
      size: Number(row.file_size_bytes),
      createdAt: row.created_at,
      favorite: false,
      folderId: row.folder_id ?? undefined,
      isHidden: row.is_hidden,
      faceDescriptors: [],
      driveFileId: row.drive_file_id ?? undefined,
      driveOriginalPath: row.drive_original_path ?? undefined,
      blob,
    };
  }));
  return loaded.filter((asset): asset is MediaAsset => asset !== null);
}

export async function updateCloudMediaMetadata(ownerId: string, asset: MediaAsset) {
  if (!supabase || !isDatabaseUuid(asset.id)) return;
  const { error } = await supabase
    .from('media_assets')
    .update({
      folder_id: asset.folderId && isDatabaseUuid(asset.folderId) ? asset.folderId : null,
      is_hidden: Boolean(asset.isHidden),
      drive_file_id: asset.driveFileId ?? null,
      drive_original_path: asset.driveOriginalPath ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('owner_id', ownerId)
    .eq('event_id', asset.eventId)
    .eq('id', asset.id);
  if (error) throw error;
}

/** Persist a Drive-backed media record without storing the media bytes in Supabase Storage. */
export async function saveDriveOriginalReference(ownerId: string, asset: MediaAsset) {
  if (!supabase || !asset.driveFileId || !isDatabaseUuid(ownerId) || !isDatabaseUuid(asset.eventId) || !isDatabaseUuid(asset.id)) return;

  const existing = await supabase
    .from('media_assets')
    .select('preview_bucket,preview_path,thumbnail_bucket,thumbnail_path')
    .eq('owner_id', ownerId)
    .eq('event_id', asset.eventId)
    .eq('id', asset.id)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) await removeCloudMediaObjects([existing.data]);

  const now = new Date().toISOString();
  const row: MediaInsert = {
    id: asset.id,
    owner_id: ownerId,
    event_id: asset.eventId,
    folder_id: asset.folderId && isDatabaseUuid(asset.folderId) ? asset.folderId : null,
    file_name: asset.name,
    mime_type: asset.mimeType,
    media_type: asset.mimeType.startsWith('video/') ? 'video' : 'photo',
    file_size_bytes: asset.size,
    storage_provider: 'google_drive',
    drive_file_id: asset.driveFileId,
    drive_original_path: asset.driveOriginalPath ?? ('https://drive.google.com/file/d/' + asset.driveFileId + '/view'),
    preview_bucket: null,
    preview_path: null,
    thumbnail_bucket: null,
    thumbnail_path: null,
    processing_status: 'uploaded',
    uploaded_by: ownerId,
    uploaded_at: asset.createdAt,
    created_at: asset.createdAt,
    updated_at: now,
  };
  const { error } = await supabase.from('media_assets').upsert(row, { onConflict: 'id' });
  if (error) throw error;
}

/** Remove previously-created Supabase previews for Drive-backed media in one event. */
export async function cleanupDriveBackedPreviewsForEvent(ownerId: string, eventId: string) {
  if (!supabase || !isDatabaseUuid(ownerId) || !isDatabaseUuid(eventId)) return;
  const { data, error } = await supabase
    .from('media_assets')
    .select('id,preview_bucket,preview_path,thumbnail_bucket,thumbnail_path')
    .eq('owner_id', ownerId)
    .eq('event_id', eventId)
    .not('drive_file_id', 'is', null);
  if (error) throw error;
  if (!data?.length) return;

  await removeCloudMediaObjects(data);
  const ids = data.map((row) => row.id);
  const { error: updateError } = await supabase
    .from('media_assets')
    .update({
      storage_provider: 'google_drive',
      preview_bucket: null,
      preview_path: null,
      thumbnail_bucket: null,
      thumbnail_path: null,
      processing_status: 'uploaded',
      updated_at: new Date().toISOString(),
    })
    .eq('owner_id', ownerId)
    .eq('event_id', eventId)
    .in('id', ids);
  if (updateError) throw updateError;
}

async function removeCloudMediaObjects(rows: Array<Pick<MediaRow, 'preview_bucket' | 'preview_path' | 'thumbnail_bucket' | 'thumbnail_path'>>) {
  if (!supabase) return;
  const byBucket = new Map<string, string[]>();
  rows.forEach((row) => {
    if (row.preview_bucket && row.preview_path) {
      byBucket.set(row.preview_bucket, [...(byBucket.get(row.preview_bucket) ?? []), row.preview_path]);
    }
    if (row.thumbnail_bucket && row.thumbnail_path) {
      byBucket.set(row.thumbnail_bucket, [...(byBucket.get(row.thumbnail_bucket) ?? []), row.thumbnail_path]);
    }
  });
  for (const [bucket, paths] of byBucket) {
    const uniquePaths = [...new Set(paths)];
    if (uniquePaths.length) {
      const { error } = await supabase.storage.from(bucket).remove(uniquePaths);
      if (error) throw error;
    }
  }
}

export async function deleteMediaFromCloud(ownerId: string, mediaId: string) {
  if (!supabase || !isDatabaseUuid(mediaId)) return;
  const { data, error } = await supabase
    .from('media_assets')
    .select('preview_bucket,preview_path,thumbnail_bucket,thumbnail_path')
    .eq('owner_id', ownerId)
    .eq('id', mediaId)
    .maybeSingle();
  if (error) throw error;
  if (data) await removeCloudMediaObjects([data]);
  const { error: deleteError } = await supabase
    .from('media_assets')
    .delete()
    .eq('owner_id', ownerId)
    .eq('id', mediaId);
  if (deleteError) throw deleteError;
}

export async function deleteEventFromCloud(ownerId: string, eventId: string) {
  if (!supabase || !isDatabaseUuid(eventId)) return;
  const { data: assets, error: listError } = await supabase
    .from('media_assets')
    .select('preview_bucket,preview_path,thumbnail_bucket,thumbnail_path')
    .eq('owner_id', ownerId)
    .eq('event_id', eventId);
  if (listError) throw listError;
  await removeCloudMediaObjects(assets ?? []);
  const { error } = await supabase.from('events').delete().eq('id', eventId).eq('owner_id', ownerId);
  if (error) throw error;
}
