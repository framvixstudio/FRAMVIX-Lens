export type EventStatus = 'upcoming' | 'live' | 'processing' | 'delivered' | 'archived';
export type DownloadMode = 'disabled' | 'free' | 'client-only' | 'paid';
export type GuestAccessMode = 'selfie-only' | 'all-photos' | 'selected-folders';
export type GalleryTemplate = 'editorial' | 'luxury' | 'modern' | 'minimal' | 'floral';
export type SelectionPhase = 'shortlist' | 'final' | 'locked';
export type WatermarkPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'center';

export interface WatermarkSettings {
  enabled: boolean;
  /** Legacy Google Drive file ID retained only for backward compatibility. */
  logoDriveFileId?: string;
  /** Studio-wide private Supabase Storage path for the transparent PNG/WebP logo. */
  logoStoragePath?: string;
  logoMimeType?: string;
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
  instagramProfileUrl?: string;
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

export type GalleryHeroLayout = 'cinematic' | 'centered' | 'left';
export type GalleryFontChoice = 'cormorant' | 'playfair' | 'lora' | 'manrope' | 'dm-sans' | 'montserrat';
export type GalleryFontScale = 'compact' | 'normal' | 'large';
export type GalleryBackgroundStyle = 'solid' | 'paper' | 'gradient';
export type GalleryButtonStyle = 'solid' | 'outline' | 'soft';
export type GalleryButtonShape = 'square' | 'rounded' | 'pill';
export type GalleryShadowStyle = 'none' | 'soft' | 'deep';
export type GalleryGridColumns = 2 | 3 | 4;
export type GallerySectionSpacing = 'compact' | 'comfortable' | 'spacious';

export interface GalleryDesign {
  template: GalleryTemplate;
  coverTitle: string;
  subtitle: string;
  welcomeMessage: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedColor: string;
  headerBackgroundColor: string;
  buttonColor: string;
  buttonTextColor: string;
  showLogo: boolean;
  showDate: boolean;
  showVenue: boolean;
  showHeader: boolean;
  showCollectionIntro: boolean;
  showStats: boolean;
  showFilters: boolean;
  showSelectionPanel: boolean;
  showFooter: boolean;
  showCatEyeLink: boolean;
  showCoverButton: boolean;
  coverOverlay: number;
  photoShape: 'editorial' | 'rounded' | 'square';
  buttonLabel: string;
  brandName: string;
  brandTagline: string;
  collectionEyebrow: string;
  collectionTitle: string;
  collectionDescription: string;
  footerText: string;
  headingFont: GalleryFontChoice;
  bodyFont: GalleryFontChoice;
  fontScale: GalleryFontScale;
  backgroundStyle: GalleryBackgroundStyle;
  buttonStyle: GalleryButtonStyle;
  buttonShape: GalleryButtonShape;
  shadowStyle: GalleryShadowStyle;
  heroLayout: GalleryHeroLayout;
  gridColumns: GalleryGridColumns;
  sectionSpacing: GallerySectionSpacing;
}

export interface LensActivity {
  id: string;
  action: string;
  actor: string;
  details?: string;
  createdAt: string;
}

export interface EventGuestHistory {
  id: string;
  name: string;
  registeredAt: string;
  action: 'guest_registered' | 'guest_returned';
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
  fullGuestShareToken?: string;
  vipShareToken?: string;
  clientShareEnabled?: boolean;
  guestShareEnabled?: boolean;
  guestDiscoveryLinkEnabled?: boolean;
  fullGuestShareEnabled?: boolean;
  vipShareEnabled?: boolean;
  clientDownloadsEnabled?: boolean;
  guestDownloadsEnabled?: boolean;
  coverMediaId?: string;
  galleryWelcome?: string;
  settings?: Partial<EventSettings>;
  folders?: EventFolder[];
  guests?: EventGuest[];
  /** Registration audit records whose active guest-access row has since been removed. */
  guestHistory?: EventGuestHistory[];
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
  instagramProfileUrl: 'https://www.instagram.com/framvix_studio/',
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
  surfaceColor: '#ffffff',
  textColor: '#2b2823',
  mutedColor: '#83776a',
  headerBackgroundColor: '#faf7f1',
  buttonColor: '#b98552',
  buttonTextColor: '#fffaf3',
  showLogo: true,
  showDate: true,
  showVenue: true,
  showHeader: true,
  showCollectionIntro: true,
  showStats: true,
  showFilters: true,
  showSelectionPanel: true,
  showFooter: true,
  showCatEyeLink: true,
  showCoverButton: true,
  coverOverlay: 45,
  photoShape: 'editorial',
  buttonLabel: 'Explore gallery',
  brandName: 'FRAMVIX Studio',
  brandTagline: 'FRAMVIX STUDIO',
  collectionEyebrow: 'THE COLLECTION',
  collectionTitle: 'Every moment, remembered.',
  collectionDescription: 'Secure previews, delivered privately by FRAMVIX Studio.',
  footerText: 'CAPTURED WITH CARE · DELIVERED WITH LOVE',
  headingFont: 'cormorant',
  bodyFont: 'manrope',
  fontScale: 'normal',
  backgroundStyle: 'paper',
  buttonStyle: 'solid',
  buttonShape: 'pill',
  shadowStyle: 'soft',
  heroLayout: 'cinematic',
  gridColumns: 4,
  sectionSpacing: 'comfortable',
};

const GALLERY_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export function normalizeGalleryDesign(value?: Partial<GalleryDesign> | Record<string, unknown> | null): GalleryDesign {
  const input = (value ?? {}) as Partial<GalleryDesign>;
  const safeColor = (candidate: unknown, fallback: string) =>
    typeof candidate === 'string' && GALLERY_COLOR_PATTERN.test(candidate) ? candidate : fallback;
  const safeChoice = <T extends string>(candidate: unknown, choices: readonly T[], fallback: T): T =>
    typeof candidate === 'string' && choices.includes(candidate as T) ? candidate as T : fallback;
  const safeText = (candidate: unknown, fallback: string, maxLength = 500) =>
    typeof candidate === 'string' ? candidate.slice(0, maxLength) : fallback;
  const safeBoolean = (candidate: unknown, fallback: boolean) =>
    typeof candidate === 'boolean' ? candidate : fallback;
  const gridValue = Number(input.gridColumns);
  const overlayValue = Number(input.coverOverlay);

  return {
    ...DEFAULT_GALLERY_DESIGN,
    ...input,
    coverTitle: safeText(input.coverTitle, DEFAULT_GALLERY_DESIGN.coverTitle, 160),
    subtitle: safeText(input.subtitle, DEFAULT_GALLERY_DESIGN.subtitle, 180),
    welcomeMessage: safeText(input.welcomeMessage, DEFAULT_GALLERY_DESIGN.welcomeMessage, 800),
    brandName: safeText(input.brandName, DEFAULT_GALLERY_DESIGN.brandName, 80),
    brandTagline: safeText(input.brandTagline, DEFAULT_GALLERY_DESIGN.brandTagline, 160),
    collectionEyebrow: safeText(input.collectionEyebrow, DEFAULT_GALLERY_DESIGN.collectionEyebrow, 80),
    collectionTitle: safeText(input.collectionTitle, DEFAULT_GALLERY_DESIGN.collectionTitle, 160),
    collectionDescription: safeText(input.collectionDescription, DEFAULT_GALLERY_DESIGN.collectionDescription, 320),
    footerText: safeText(input.footerText, DEFAULT_GALLERY_DESIGN.footerText, 160),
    buttonLabel: safeText(input.buttonLabel, DEFAULT_GALLERY_DESIGN.buttonLabel, 60),
    showLogo: safeBoolean(input.showLogo, DEFAULT_GALLERY_DESIGN.showLogo),
    showDate: safeBoolean(input.showDate, DEFAULT_GALLERY_DESIGN.showDate),
    showVenue: safeBoolean(input.showVenue, DEFAULT_GALLERY_DESIGN.showVenue),
    showHeader: safeBoolean(input.showHeader, DEFAULT_GALLERY_DESIGN.showHeader),
    showCollectionIntro: safeBoolean(input.showCollectionIntro, DEFAULT_GALLERY_DESIGN.showCollectionIntro),
    showStats: safeBoolean(input.showStats, DEFAULT_GALLERY_DESIGN.showStats),
    showFilters: safeBoolean(input.showFilters, DEFAULT_GALLERY_DESIGN.showFilters),
    showSelectionPanel: safeBoolean(input.showSelectionPanel, DEFAULT_GALLERY_DESIGN.showSelectionPanel),
    showFooter: safeBoolean(input.showFooter, DEFAULT_GALLERY_DESIGN.showFooter),
    showCatEyeLink: safeBoolean(input.showCatEyeLink, DEFAULT_GALLERY_DESIGN.showCatEyeLink),
    showCoverButton: safeBoolean(input.showCoverButton, DEFAULT_GALLERY_DESIGN.showCoverButton),
    accentColor: safeColor(input.accentColor, DEFAULT_GALLERY_DESIGN.accentColor),
    backgroundColor: safeColor(input.backgroundColor, DEFAULT_GALLERY_DESIGN.backgroundColor),
    surfaceColor: safeColor(input.surfaceColor, DEFAULT_GALLERY_DESIGN.surfaceColor),
    textColor: safeColor(input.textColor, DEFAULT_GALLERY_DESIGN.textColor),
    mutedColor: safeColor(input.mutedColor, DEFAULT_GALLERY_DESIGN.mutedColor),
    headerBackgroundColor: safeColor(input.headerBackgroundColor, DEFAULT_GALLERY_DESIGN.headerBackgroundColor),
    buttonColor: safeColor(input.buttonColor, DEFAULT_GALLERY_DESIGN.buttonColor),
    buttonTextColor: safeColor(input.buttonTextColor, DEFAULT_GALLERY_DESIGN.buttonTextColor),
    template: safeChoice(input.template, ['editorial', 'luxury', 'modern', 'minimal', 'floral'] as const, DEFAULT_GALLERY_DESIGN.template),
    photoShape: safeChoice(input.photoShape, ['editorial', 'rounded', 'square'] as const, DEFAULT_GALLERY_DESIGN.photoShape),
    headingFont: safeChoice(input.headingFont, ['cormorant', 'playfair', 'lora', 'manrope', 'dm-sans', 'montserrat'] as const, DEFAULT_GALLERY_DESIGN.headingFont),
    bodyFont: safeChoice(input.bodyFont, ['cormorant', 'playfair', 'lora', 'manrope', 'dm-sans', 'montserrat'] as const, DEFAULT_GALLERY_DESIGN.bodyFont),
    fontScale: safeChoice(input.fontScale, ['compact', 'normal', 'large'] as const, DEFAULT_GALLERY_DESIGN.fontScale),
    backgroundStyle: safeChoice(input.backgroundStyle, ['solid', 'paper', 'gradient'] as const, DEFAULT_GALLERY_DESIGN.backgroundStyle),
    buttonStyle: safeChoice(input.buttonStyle, ['solid', 'outline', 'soft'] as const, DEFAULT_GALLERY_DESIGN.buttonStyle),
    buttonShape: safeChoice(input.buttonShape, ['square', 'rounded', 'pill'] as const, DEFAULT_GALLERY_DESIGN.buttonShape),
    shadowStyle: safeChoice(input.shadowStyle, ['none', 'soft', 'deep'] as const, DEFAULT_GALLERY_DESIGN.shadowStyle),
    heroLayout: safeChoice(input.heroLayout, ['cinematic', 'centered', 'left'] as const, DEFAULT_GALLERY_DESIGN.heroLayout),
    gridColumns: (gridValue === 2 || gridValue === 3 || gridValue === 4 ? gridValue : DEFAULT_GALLERY_DESIGN.gridColumns) as GalleryGridColumns,
    sectionSpacing: safeChoice(input.sectionSpacing, ['compact', 'comfortable', 'spacious'] as const, DEFAULT_GALLERY_DESIGN.sectionSpacing),
    coverOverlay: Number.isFinite(overlayValue) ? Math.max(0, Math.min(85, overlayValue)) : DEFAULT_GALLERY_DESIGN.coverOverlay,
  };
}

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
