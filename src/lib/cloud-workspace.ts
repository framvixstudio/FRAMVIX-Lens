import type { Json, Tables, TablesInsert } from './database.types';
import { supabase } from './supabase';
import {
  DEFAULT_EVENT_SETTINGS,
  type EventGuest,
  type EventGuestHistory,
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
      instagramProfileUrl: settings.instagramProfileUrl ?? 'https://www.instagram.com/framvix_studio/',
      guestDiscoveryLinkEnabled: Boolean(event.guestDiscoveryLinkEnabled),
      fullGuestShareEnabled: Boolean(event.fullGuestShareEnabled),
      vipShareEnabled: Boolean(event.vipShareEnabled),
    },
    cover_media_id: event.coverMediaId && isDatabaseUuid(event.coverMediaId) ? event.coverMediaId : null,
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

export async function saveCloudGuestAccess(ownerId: string, eventId: string, guest: EventGuest) {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!isDatabaseUuid(ownerId) || !isDatabaseUuid(eventId)) {
    return { synced: false, reason: 'Guest access can only be saved for a cloud event.' };
  }
  const row = mapGuestToRow(ownerId, eventId, guest);
  if (!row) throw new Error('Guest record ID is not a valid database UUID.');
  const { error } = await supabase.from('event_guest_access').upsert(row, { onConflict: 'id' });
  if (error) throw error;
  return { synced: true };
}

export async function deleteCloudGuestAccess(ownerId: string, eventId: string, guestId: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (!isDatabaseUuid(ownerId) || !isDatabaseUuid(eventId) || !isDatabaseUuid(guestId)) {
    return { synced: false, reason: 'Guest access can only be removed from a cloud event.' };
  }
  const { error } = await supabase.from('event_guest_access')
    .delete()
    .eq('owner_id', ownerId)
    .eq('event_id', eventId)
    .eq('id', guestId);
  if (error) throw error;
  // The database cascades this guest's individual gallery tokens with the row.
  return { synced: true };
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

  // Guest registrations are independent, concurrent database records. Do not
  // treat an event snapshot as a full guest-table replacement: a snapshot may
  // be older than a registration made from another browser/device. Guest rows
  // are persisted through the explicit saveCloudGuestAccess/deleteCloudGuestAccess
  // helpers below, so ordinary event saves can never erase new registrations.
  const { data: existingFolders, error: existingFoldersError } = await supabase
    .from('event_folders')
    .select('id')
    .eq('owner_id', ownerId)
    .eq('event_id', event.id);
  if (existingFoldersError) throw existingFoldersError;

  const currentFolderIds = new Set(folders.map((folder) => folder.id));
  const staleFolderIds = (existingFolders ?? [])
    .map((folder) => folder.id)
    .filter((folderId) => !currentFolderIds.has(folderId));
  if (staleFolderIds.length) {
    const { error } = await supabase
      .from('event_folders')
      .delete()
      .eq('owner_id', ownerId)
      .eq('event_id', event.id)
      .in('id', staleFolderIds);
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
  guestHistory: EventGuestHistory[],
): LensEvent {
  const customSettings = row.custom_settings as unknown as {
    watermark?: Partial<WatermarkSettings>;
    driveFolder?: DriveFolderConnection;
    driveDestination?: DriveDestination;
    instagramProfileUrl?: string;
    guestDiscoveryLinkEnabled?: boolean;
    fullGuestShareEnabled?: boolean;
    vipShareEnabled?: boolean;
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
    instagramProfileUrl: customSettings.instagramProfileUrl ?? 'https://www.instagram.com/framvix_studio/',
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
    clientShareEnabled: row.client_gallery_enabled,
    guestShareEnabled: row.guest_discovery_enabled,
    guestDiscoveryLinkEnabled: Boolean(customSettings?.guestDiscoveryLinkEnabled),
    fullGuestShareEnabled: Boolean(customSettings?.fullGuestShareEnabled),
    vipShareEnabled: Boolean(customSettings?.vipShareEnabled),
    notes: row.studio_notes ?? '',
    status: row.status as LensEvent['status'],
    galleryEnabled: row.published,
    clientDownloadsEnabled: row.client_downloads_enabled,
    guestDownloadsEnabled: row.guest_downloads_enabled,
    settings,
    folders,
    guests,
    guestHistory,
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

function mapMissingGuestHistory(activities: ActivityRow[], guests: EventGuest[]): EventGuestHistory[] {
  const activeIds = new Set(guests.map((guest) => guest.id));
  const seen = new Set<string>();
  const history: EventGuestHistory[] = [];
  for (const activity of activities) {
    if (activity.action !== 'guest_registered' && activity.action !== 'guest_returned') continue;
    const metadata = activity.metadata && typeof activity.metadata === 'object' && !Array.isArray(activity.metadata)
      ? activity.metadata as Record<string, unknown>
      : {};
    const guestId = typeof metadata.guest_access_id === 'string' ? metadata.guest_access_id : '';
    if (!guestId || activeIds.has(guestId) || seen.has(guestId)) continue;
    seen.add(guestId);
    history.push({
      id: guestId,
      name: activity.actor_label?.trim() || 'Previous guest',
      registeredAt: activity.created_at,
      action: activity.action,
    });
  }
  return history;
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

  return (eventsResult.data ?? []).map((row) => {
    const eventGuests = (guestsResult.data ?? []).filter((guest) => guest.event_id === row.id).map(mapGuestFromRow);
    const eventActivities = (activityResult.data ?? []).filter((activity) => activity.event_id === row.id);
    return mapEventFromRow(
      row,
      (foldersResult.data ?? []).filter((folder) => folder.event_id === row.id).map(mapFolderFromRow),
      eventGuests,
      eventActivities.map(mapActivityFromRow),
      mapMissingGuestHistory(eventActivities, eventGuests),
    );
  });
}



/**
 * Supabase is metadata-only. Return Drive-backed descriptors without downloading
 * originals into IndexedDB; thumbnail/preview bytes are fetched on demand by DriveMediaImage.
 */
export async function loadCloudMedia(ownerId: string): Promise<MediaAsset[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('media_assets')
    .select('id,event_id,file_name,mime_type,media_type,file_size_bytes,folder_id,drive_file_id,drive_original_path,width,height,is_hidden,uploaded_at')
    .eq('owner_id', ownerId)
    .eq('storage_provider', 'google_drive')
    .not('drive_file_id', 'is', null)
    .order('sort_order', { ascending: true })
    .order('uploaded_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).flatMap((row) => {
    if (!row.drive_file_id || !row.id || !row.event_id) return [];
    return [{
      id: row.id,
      eventId: row.event_id,
      name: row.file_name,
      mimeType: row.mime_type,
      size: Number(row.file_size_bytes ?? 0),
      createdAt: row.uploaded_at,
      favorite: false,
      clientSelected: false,
      clientFavourited: false,
      guestFavourited: false,
      folderId: row.folder_id ?? undefined,
      isHidden: Boolean(row.is_hidden),
      faceDescriptors: [],
      driveFileId: row.drive_file_id,
      driveOriginalPath: row.drive_original_path ?? undefined,
      driveOwnerId: ownerId,
      width: row.width ?? undefined,
      height: row.height ?? undefined,
    } satisfies MediaAsset];
  });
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
    width: asset.width ?? null,
    height: asset.height ?? null,
    storage_provider: 'google_drive',
    drive_file_id: asset.driveFileId,
    drive_original_path: asset.driveOriginalPath ?? ('https://drive.google.com/file/d/' + asset.driveFileId + '/view'),
    preview_bucket: null,
    preview_path: null,
    thumbnail_bucket: null,
    thumbnail_path: null,
    processing_status: 'uploaded',
    processing_error: null,
    uploaded_by: ownerId,
    uploaded_at: asset.createdAt,
    created_at: asset.createdAt,
    updated_at: now,
  };
  const { error } = await supabase.from('media_assets').upsert(row, { onConflict: 'id' });
  if (error) throw error;
}


export async function deleteMediaFromCloud(ownerId: string, mediaId: string) {
  if (!supabase || !isDatabaseUuid(mediaId)) return;
  const { error } = await supabase
    .from('media_assets')
    .delete()
    .eq('owner_id', ownerId)
    .eq('id', mediaId);
  if (error) throw error;
}

export async function deleteEventFromCloud(ownerId: string, eventId: string) {
  if (!supabase || !isDatabaseUuid(eventId)) return;
  const { error } = await supabase
    .from('events')
    .delete()
    .eq('id', eventId)
    .eq('owner_id', ownerId);
  if (error) throw error;
}
