export type EventStatus = 'upcoming' | 'live' | 'processing' | 'delivered' | 'archived';
export type DownloadMode = 'disabled' | 'free' | 'client-only' | 'paid';
export type GuestAccessMode = 'selfie-only' | 'all-photos' | 'selected-folders';
export type GalleryTemplate = 'editorial' | 'luxury' | 'modern' | 'minimal' | 'floral';
export type SelectionPhase = 'shortlist' | 'final' | 'locked';
export type WatermarkPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'center';

export interface WatermarkSettings {
  enabled: boolean;
  /** Google Drive file ID for a transparent PNG/WebP logo; never stored in Supabase Storage. */
  logoDriveFileId?: string;
  logoFileName?: string;
  position: WatermarkPosition;
  opacity: number;
  /** Logo width as a percentage of the output photo width. */
  sizePercent: number;
  downloadQuality: 'original' | 'compressed';
  compressedMaxDimension: number;
  compressedQuality: number;
}

export interface DriveImportedFile {
  driveFileId: string;
  mediaId: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  syncedAt: string;
  availableInDrive: boolean;
}

export interface DriveFolderConnection {
  folderId: string;
  folderUrl: string;
  folderName: string;
  connectedAt: string;
  lastSyncedAt?: string;
  importedFileIds: string[];
  importedFiles?: DriveImportedFile[];
}

export interface DriveDestination {
  folderId: string;
  folderUrl: string;
  folderName: string;
  connectedAt: string;
}

export interface EventSettings {
  published: boolean;
  showInLiveApp: boolean;
  maxPhotoSelection: number;
  selectionDeadline: string;
  autoArchiveDays: number;
  downloadMode: DownloadMode;
  downloadPasswordEnabled: boolean;
  downloadPassword?: string;
  screenshotWatermark: boolean;
  instagramFollowRequired: boolean;
  guestRegistrationRequired: boolean;
  guestRequireName: boolean;
  guestRequirePhone: boolean;
  guestRequireEmail: boolean;
  selectionPhase: SelectionPhase;
  selectionLockedAt?: string;
}

export interface EventFolder {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  createdAt: string;
}

export interface EventGuest {
  id: string;
  name: string;
  mobile: string;
  email: string;
  role: 'guest' | 'admin';
  adminAccess: boolean;
  screenshotAllowed: boolean;
  downloadAllowed: boolean;
  allPhotosAllowed: boolean;
  blocked: boolean;
  accessMode: GuestAccessMode;
  registeredAt: string;
  deviceLabel?: string;
}

export interface GalleryDesign {
  template: GalleryTemplate;
  coverTitle: string;
  subtitle: string;
  welcomeMessage: string;
  accentColor: string;
  backgroundColor: string;
  showLogo: boolean;
  showDate: boolean;
  showVenue: boolean;
  coverOverlay: number;
  photoShape: 'editorial' | 'rounded' | 'square';
  buttonLabel: string;
}

export interface LensActivity {
  id: string;
  action: string;
  actor: string;
  details?: string;
  createdAt: string;
}

export interface LensEvent {
  id: string;
  name: string;
  type: string;
  date: string;
  venue: string;
  clientName: string;
  clientPhone: string;
  notes: string;
  status: EventStatus;
  galleryEnabled: boolean;
  clientShareToken?: string;
  guestShareToken?: string;
  clientShareEnabled?: boolean;
  guestShareEnabled?: boolean;
  clientDownloadsEnabled?: boolean;
  guestDownloadsEnabled?: boolean;
  coverMediaId?: string;
  galleryWelcome?: string;
  settings?: Partial<EventSettings>;
  folders?: EventFolder[];
  guests?: EventGuest[];
  galleryDesign?: Partial<GalleryDesign>;
  activityLog?: LensActivity[];
  watermark?: Partial<WatermarkSettings>;
  driveFolder?: DriveFolderConnection;
  driveDestination?: DriveDestination;
  galleryViews?: number;
  guestSearches?: number;
  downloadCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  eventId: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
  favorite: boolean;
  clientSelected?: boolean;
  clientFavourited?: boolean;
  guestFavourited?: boolean;
  folderId?: string;
  isHidden?: boolean;
  faceDescriptors: number[][];
  faceIndexedAt?: string;
  faceIndexCloudSyncedAt?: string;
  driveFileId?: string;
  driveOriginalPath?: string;
  driveModifiedTime?: string;
  /** Runtime-only owner ID used by the authenticated Drive media proxy; never persisted as a source URL. */
  driveOwnerId?: string;
  width?: number;
  height?: number;
  /** Present only for local/recovery files. Drive media is fetched on demand and is not stored in IndexedDB. */
  blob?: Blob;
}

export interface WorkspaceSnapshot {
  events: LensEvent[];
  media: MediaAsset[];
}

export const EVENT_TYPES = [
  'Wedding',
  'Engagement',
  'Reception',
  'Mehendi',
  'Haldi',
  'Pre-wedding',
  'Birthday',
  'Corporate',
  'Other',
] as const;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

export const DEFAULT_EVENT_SETTINGS: EventSettings = {
  published: false,
  showInLiveApp: false,
  maxPhotoSelection: 0,
  selectionDeadline: '',
  autoArchiveDays: 365,
  downloadMode: 'free',
  downloadPasswordEnabled: false,
  screenshotWatermark: true,
  instagramFollowRequired: false,
  guestRegistrationRequired: false,
  guestRequireName: true,
  guestRequirePhone: false,
  guestRequireEmail: false,
  selectionPhase: 'shortlist',
};

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: false,
  position: 'bottom-right',
  opacity: 62,
  sizePercent: 18,
  downloadQuality: 'original',
  compressedMaxDimension: 2400,
  compressedQuality: 82,
};

export const DEFAULT_GALLERY_DESIGN: GalleryDesign = {
  template: 'editorial',
  coverTitle: '',
  subtitle: 'A story captured with care',
  welcomeMessage: 'The beautiful moments, thoughtfully captured and gathered in one place.',
  accentColor: '#c58a55',
  backgroundColor: '#f5f1e9',
  showLogo: true,
  showDate: true,
  showVenue: true,
  coverOverlay: 45,
  photoShape: 'editorial',
  buttonLabel: 'Explore gallery',
};

export function createId(prefix: string) {
  void prefix; // Keep the legacy call signature while producing database-compatible UUIDs.
  return crypto.randomUUID();
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return value.toFixed(index === 0 ? 0 : 1) + ' ' + units[index];
}

export function formatDate(value: string) {
  if (!value) return 'Date not set';
  const date = new Date(value + 'T12:00:00');
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
