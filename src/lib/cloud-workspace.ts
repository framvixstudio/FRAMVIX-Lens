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


const PREVIEW_BUCKET = 'lens-previews';
const PREVIEW_MAX_DIMENSION = 1920;
const THUMBNAIL_MAX_DIMENSION = 520;

type RenderedJpeg = {
  blob: Blob;
  width: number;
  height: number;
};

function canvasToJpeg(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
  quality: number,
): Promise<RenderedJpeg> {
  if (!sourceWidth || !sourceHeight) {
    return Promise.reject(new Error('The selected media has no readable image dimensions.'));
  }
  const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return Promise.reject(new Error('This browser cannot prepare private gallery previews.'));
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The browser could not encode the private JPEG preview.'));
        return;
      }
      resolve({ blob, width, height });
    }, 'image/jpeg', quality);
  });
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  eventName: 'loadedmetadata' | 'loadeddata' | 'seeked',
  timeoutMs = 15000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('The video poster could not be prepared before the browser timeout.'));
    }, timeoutMs);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener(eventName, onReady);
      video.removeEventListener('error', onError);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('This video could not be decoded for its gallery poster.'));
    };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

async function renderVideoPoster(blob: Blob): Promise<RenderedJpeg> {
  const video = document.createElement('video');
  const objectUrl = URL.createObjectURL(blob);
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;
  try {
    video.load();
    await waitForVideoEvent(video, 'loadedmetadata');
    const seekTo = Number.isFinite(video.duration) && video.duration > 0.5
      ? Math.min(1.5, video.duration / 2)
      : 0;
    if (seekTo > 0) {
      const seeked = waitForVideoEvent(video, 'seeked');
      video.currentTime = seekTo;
      await seeked;
    } else {
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        await waitForVideoEvent(video, 'loadeddata');
      }
    }
    return await canvasToJpeg(
      video,
      video.videoWidth,
      video.videoHeight,
      THUMBNAIL_MAX_DIMENSION,
      0.78,
    );
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

/**
 * Build and upload private delivery derivatives for a Drive-backed item.
 * Originals never leave Google Drive. Photos get a 1920px JPEG preview and
 * a 520px thumbnail; videos get a lightweight JPEG poster only.
 */
export async function uploadDrivePreviewDerivatives(
  ownerId: string,
  asset: MediaAsset,
  options: { force?: boolean } = {},
): Promise<{ previewReady: boolean; posterReady: boolean; width: number; height: number }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!asset.driveFileId || !isDatabaseUuid(ownerId) ||
      !isDatabaseUuid(asset.eventId) || !isDatabaseUuid(asset.id)) {
    throw new Error('A valid Drive-backed event media item is required to create a private preview.');
  }

  const isPhoto = asset.mimeType.startsWith('image/');
  if (!isPhoto && !asset.mimeType.startsWith('video/')) {
    throw new Error('Only supported image and video files can be prepared for gallery delivery.');
  }

  const { data: previous, error: previousError } = await supabase
    .from('media_assets')
    .select('preview_bucket,preview_path,thumbnail_bucket,thumbnail_path,width,height')
    .eq('owner_id', ownerId)
    .eq('event_id', asset.eventId)
    .eq('id', asset.id)
    .maybeSingle();
  if (previousError) throw previousError;

  const hasPoster = previous?.thumbnail_bucket === PREVIEW_BUCKET && Boolean(previous.thumbnail_path);
  const hasPhotoPreview = previous?.preview_bucket === PREVIEW_BUCKET && Boolean(previous.preview_path);
  if (!options.force && hasPoster && (!isPhoto || hasPhotoPreview)) {
    return {
      previewReady: isPhoto && hasPhotoPreview,
      posterReady: true,
      width: previous.width ?? 0,
      height: previous.height ?? 0,
    };
  }

  let preview: RenderedJpeg | null = null;
  let thumbnail: RenderedJpeg;
  if (isPhoto) {
    const bitmap = await createImageBitmap(asset.blob);
    try {
      preview = await canvasToJpeg(
        bitmap,
        bitmap.width,
        bitmap.height,
        PREVIEW_MAX_DIMENSION,
        0.84,
      );
      thumbnail = await canvasToJpeg(
        bitmap,
        bitmap.width,
        bitmap.height,
        THUMBNAIL_MAX_DIMENSION,
        0.76,
      );
    } finally {
      bitmap.close();
    }
  } else {
    thumbnail = await renderVideoPoster(asset.blob);
  }

  const revision = await sha256Hex(preview?.blob ?? thumbnail.blob);
  const folder = ownerId + '/' + asset.eventId + '/' + asset.id;
  const nextPreviewPath = preview ? folder + '/preview-' + revision.slice(0, 20) + '.jpg' : null;
  const nextThumbnailPath = folder + '/thumbnail-' + revision.slice(0, 20) + '.jpg';

  const uploadedPaths: string[] = [];
  try {
    if (preview && nextPreviewPath) {
      const { error } = await supabase.storage.from(PREVIEW_BUCKET).upload(nextPreviewPath, preview.blob, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
        upsert: true,
      });
      if (error) throw new Error('Private photo preview upload failed: ' + error.message);
      uploadedPaths.push(nextPreviewPath);
    }

    const { error: thumbnailError } = await supabase.storage.from(PREVIEW_BUCKET).upload(nextThumbnailPath, thumbnail.blob, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: true,
    });
    if (thumbnailError) throw new Error('Private thumbnail upload failed: ' + thumbnailError.message);
    uploadedPaths.push(nextThumbnailPath);

    const { error: updateError } = await supabase
      .from('media_assets')
      .update({
        storage_provider: 'google_drive',
        drive_file_id: asset.driveFileId,
        drive_original_path: asset.driveOriginalPath ?? null,
        preview_bucket: nextPreviewPath ? PREVIEW_BUCKET : null,
        preview_path: nextPreviewPath,
        thumbnail_bucket: PREVIEW_BUCKET,
        thumbnail_path: nextThumbnailPath,
        width: preview?.width ?? thumbnail.width,
        height: preview?.height ?? thumbnail.height,
        processing_status: preview ? 'ready' : 'uploaded',
        processing_error: preview ? null : 'Video playback preview is not generated yet; a private JPEG poster is available.',
        updated_at: new Date().toISOString(),
      })
      .eq('owner_id', ownerId)
      .eq('event_id', asset.eventId)
      .eq('id', asset.id);
    if (updateError) throw updateError;
  } catch (error) {
    const oldPaths = new Set([
      previous?.preview_path,
      previous?.thumbnail_path,
    ].filter((value): value is string => Boolean(value)));
    const cleanup = uploadedPaths.filter((value) => !oldPaths.has(value));
    if (cleanup.length) {
      try {
        await supabase.storage.from(PREVIEW_BUCKET).remove(cleanup);
      } catch {
        // An unreferenced object can be removed by a later storage cleanup.
      }
    }
    throw error;
  }

  const obsoletePaths = [
    previous?.preview_path,
    previous?.thumbnail_path,
  ].filter((value): value is string => Boolean(value) && value !== nextPreviewPath && value !== nextThumbnailPath);
  if (obsoletePaths.length) {
    try {
      await supabase.storage.from(PREVIEW_BUCKET).remove([...new Set(obsoletePaths)]);
    } catch (error) {
      console.warn('Old private preview cleanup can be retried later:', error);
    }
  }

  return {
    previewReady: Boolean(nextPreviewPath),
    posterReady: true,
    width: preview?.width ?? thumbnail.width,
    height: preview?.height ?? thumbnail.height,
  };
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



/** Fetch cloud previews that are not already present in the current browser. */
export async function loadCloudMedia(ownerId: string, existingIds: Set<string>): Promise<MediaAsset[]> {
  if (!supabase) return [];

  // Page metadata so events with more than 200 private previews hydrate fully.
  const rows: MediaRow[] = [];
  const pageSize = 200;
  const maxRows = 2000;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await supabase
      .from('media_assets')
      .select('*')
      .eq('owner_id', ownerId)
      .not('preview_path', 'is', null)
      .order('uploaded_at', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const pending = rows.filter((row) =>
    !existingIds.has(row.id) &&
    row.preview_bucket === PREVIEW_BUCKET &&
    Boolean(row.preview_path)
  );
  const loaded: MediaAsset[] = [];

  // Keep concurrent downloads bounded; large wedding galleries can contain hundreds of previews.
  const concurrency = 8;
  for (let offset = 0; offset < pending.length; offset += concurrency) {
    const batch = pending.slice(offset, offset + concurrency);
    const results = await Promise.all(batch.map(async (row): Promise<MediaAsset | null> => {
      const { data: blob, error: downloadError } = await supabase!
        .storage.from(row.preview_bucket!)
        .download(row.preview_path!);
      if (downloadError || !blob) {
        console.warn('Could not hydrate private preview for ' + row.file_name, downloadError);
        return null;
      }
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
    loaded.push(...results.filter((asset): asset is MediaAsset => asset !== null));
  }

  return loaded;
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

/** Persist Drive originals while preserving existing private preview derivatives. */
export async function saveDriveOriginalReference(ownerId: string, asset: MediaAsset) {
  if (!supabase || !asset.driveFileId || !isDatabaseUuid(ownerId) || !isDatabaseUuid(asset.eventId) || !isDatabaseUuid(asset.id)) return;

  const existing = await supabase
    .from('media_assets')
    .select('preview_bucket,preview_path,thumbnail_bucket,thumbnail_path,processing_status,processing_error')
    .eq('owner_id', ownerId)
    .eq('event_id', asset.eventId)
    .eq('id', asset.id)
    .maybeSingle();
  if (existing.error) throw existing.error;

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
    preview_bucket: existing.data?.preview_bucket ?? null,
    preview_path: existing.data?.preview_path ?? null,
    thumbnail_bucket: existing.data?.thumbnail_bucket ?? null,
    thumbnail_path: existing.data?.thumbnail_path ?? null,
    processing_status: existing.data?.processing_status ?? 'uploaded',
    processing_error: existing.data?.processing_error ?? null,
    uploaded_by: ownerId,
    uploaded_at: asset.createdAt,
    created_at: asset.createdAt,
    updated_at: now,
  };
  const { error } = await supabase.from('media_assets').upsert(row, { onConflict: 'id' });
  if (error) throw error;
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
