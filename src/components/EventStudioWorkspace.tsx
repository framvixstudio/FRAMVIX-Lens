import { useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode, type CSSProperties } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Aperture,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Download,
  Eye,
  FileVideo,
  Folder,
  FolderPlus,
  Heart,
  HardDrive,
  Images,
  Info,
  Lock,
  Pencil,
  Plus,
  QrCode,
  ScanFace,
  Search,
  ShieldCheck,
  Sparkles,
  SlidersHorizontal,
  Stamp,
  Trash2,
  Upload,
  UserRound,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type {
  DownloadMode,
  EventFolder,
  EventGuest,
  EventSettings,
  GalleryDesign,
  GuestAccessMode,
  LensActivity,
  LensEvent,
  MediaAsset,
  SelectionPhase,
  WatermarkSettings,
  WatermarkPosition,
  DriveDestination,
} from '../lib/types';
import {
  DEFAULT_EVENT_SETTINGS,
  DEFAULT_GALLERY_DESIGN,
  DEFAULT_WATERMARK_SETTINGS,
  normalizeGalleryDesign,
  createId,
  formatBytes,
  formatDate,
} from '../lib/types';
import ShareAccessPanel from './ShareAccessPanel';
import DriveMediaImage from './DriveMediaImage';
import DriveFolderPanel from './DriveFolderPanel';
import './GalleryDesignEditor.css';
import './GalleryDesignEditorPolish.css';
import type { GoogleDriveFile, GoogleDriveImportItem } from '../lib/google-drive';

type GalleryDesignPanel = 'content' | 'brand' | 'colors' | 'typography' | 'layout' | 'components' | 'sections';

type EventTab =
  | 'settings'
  | 'photos'
  | 'access'
  | 'cover'
  | 'face'
  | 'videos'
  | 'selections'
  | 'sharing'
  | 'analytics'
  | 'watermark'
  | 'drive';

type Props = {
  event: LensEvent;
  studioOwnerId?: string;
  studioWatermark: WatermarkSettings;
  onSaveStudioWatermark: (settings: WatermarkSettings) => Promise<void>;
  media: MediaAsset[];
  uploading: boolean;
  onEdit: (event: LensEvent) => void;
  onUpdate: (event: LensEvent, action?: string) => Promise<void>;
  onUpload: (eventId: string, files: FileList | File[]) => void;
  onImportDriveFiles: (eventId: string, items: GoogleDriveImportItem[]) => Promise<MediaAsset[]>;
  onMarkDriveUploaded: (asset: MediaAsset, remoteFile: GoogleDriveFile) => Promise<void>;
  onDriveSyncComplete: (eventId: string) => Promise<void>;
  onUploadWatermarkLogo: (event: LensEvent, file: File) => Promise<{ logoDriveFileId: string; logoFileName: string }>;
  onConnectDrive: () => void;
  onOpenPhoto: (asset: MediaAsset) => void;
  onSaveMedia: (asset: MediaAsset) => Promise<void>;
  onFavorite: (asset: MediaAsset) => void;
  onDeleteMedia: (asset: MediaAsset) => void;
  onSaveGuestAccess: (eventId: string, guest: EventGuest) => Promise<void>;
  onRemoveGuestAccess: (eventId: string, guestId: string) => Promise<void>;
  onExport: (event: LensEvent) => void;
  onUpdateSelection: (eventId: string, mediaAssetId: string, selected: boolean) => Promise<void>;
  onExportSelected: (
    event: LensEvent,
    selectedMedia: MediaAsset[],
    onProgress: (completed: number, total: number, filename: string) => void,
  ) => Promise<void>;
  onCreateSelectionDelivery: (event: LensEvent) => Promise<{ folderUrl: string; folderId: string; fileCount: number; designerEmail: string; notificationSent: boolean }>;
  onDeleteEvent: (event: LensEvent) => void;
  onOpenCatEye: (eventId: string) => void;
};

const tabs: Array<{ id: EventTab; label: string; icon: LucideIcon }> = [
  { id: 'settings', label: 'Basic Settings', icon: SlidersHorizontal },
  { id: 'photos', label: 'Photos & Folders', icon: Images },
  { id: 'access', label: 'Access Details', icon: Users },
  { id: 'cover', label: 'Cover Page & Themes', icon: Aperture },
  { id: 'face', label: 'Face Search', icon: ScanFace },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'selections', label: 'Selections', icon: CheckCircle2 },
  { id: 'sharing', label: 'Share QR & Links', icon: QrCode },
  { id: 'analytics', label: 'Activity & Analytics', icon: Activity },
  { id: 'watermark', label: 'Watermark', icon: Stamp },
  { id: 'drive', label: 'Google Drive', icon: HardDrive },
];

function makeActivity(action: string, details: string): LensActivity {
  return { id: createId('activity'), action, actor: 'FRAMVIX Studio', details, createdAt: new Date().toISOString() };
}

function toggleValue(value: boolean) {
  return value ? 'On' : 'Off';
}

function EventToggle({
  icon: Icon,
  title,
  description,
  value,
  onChange,
  tone = 'orange',
  disabled = false,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  value: boolean;
  onChange: (value: boolean) => void;
  tone?: string;
  disabled?: boolean;
}) {
  return (
    <div className="event-toggle-row">
      <span className={'event-toggle-icon tone-' + tone}><Icon size={17} /></span>
      <span className="event-toggle-copy"><strong>{title}</strong><small>{description}</small></span>
      <button
        type="button"
        className={'lens-switch' + (value ? ' is-on' : '')}
        role="switch"
        aria-checked={value}
        aria-label={title + ' ' + toggleValue(value)}
        disabled={disabled}
        onClick={() => onChange(!value)}
      ><i /></button>
    </div>
  );
}

function EventField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  min,
  max,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  min?: number;
  max?: number;
}) {
  return (
    <label className="event-field">
      <span>{label}</span>
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} min={min} max={max} />
    </label>
  );
}

function EventSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="event-field">
      <span>{label}</span>
      <span className="event-select-wrap">
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <ChevronDown size={14} />
      </span>
    </label>
  );
}

function EventMetric({ icon: Icon, label, value, tone = 'orange' }: { icon: LucideIcon; label: string; value: string | number; tone?: string }) {
  return <div className="event-workspace-metric"><span className={'event-metric-icon tone-' + tone}><Icon size={17} /></span><div><small>{label}</small><strong>{value}</strong></div></div>;
}

function LocalMediaCard({
  asset,
  selected,
  onSelect,
  onOpen,
  onFavorite,
}: {
  asset: MediaAsset;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onOpen: () => void;
  onFavorite: () => void;
}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  const video = asset.mimeType.startsWith('video/');
  return (
    <article className={'event-media-tile' + (selected ? ' is-selected' : '')}>
      <button className="event-media-tile-preview" onClick={onOpen} title={asset.name}>
        {asset.driveFileId && asset.driveOwnerId
          ? <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId} eventId={asset.eventId} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
          : url && (video ? <video src={url} muted preload="metadata" /> : <img src={url} loading="lazy" alt={asset.name} />)}
        {video && <span className="event-media-video-tag"><PlayIcon /> VIDEO</span>}
        <span className="event-media-open"><Eye size={14} /> Preview</span>
      </button>
      <label className="event-media-check"><input type="checkbox" checked={selected} onChange={(change) => onSelect(change.target.checked)} /><span /></label>
      <div className="event-media-tile-meta">
        <span><strong title={asset.name}>{asset.name}</strong><small>{formatBytes(asset.size)} · {asset.folderId ? 'In folder' : 'Unsorted'}</small></span>
        <button className={'favorite-btn' + (asset.favorite ? ' is-favorite' : '')} onClick={onFavorite} title={asset.favorite ? 'Remove studio favourite' : 'Add studio favourite'}><Heart size={14} fill={asset.favorite ? 'currentColor' : 'none'} /></button>
      </div>
    </article>
  );
}

function PlayIcon() {
  return <FileVideo size={12} />;
}

function GalleryPreviewTile({ asset }: { asset: MediaAsset }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  return (
    <div className="gallery-builder-sample-card">
      {asset.driveFileId && asset.driveOwnerId
        ? <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId} eventId={asset.eventId} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
        : url
          ? <img src={url} alt={asset.name} loading="lazy" />
          : <span className="gallery-builder-sample-fallback" />}
      <small>{asset.name}</small>
    </div>
  );
}

function CoverPreview({ design, event, cover, photos, favouriteCount, selectedCount }: { design: GalleryDesign; event: LensEvent; cover?: MediaAsset; photos: MediaAsset[]; favouriteCount: number; selectedCount: number }) {
  const [url, setUrl] = useState('');
  const [previewMode, setPreviewMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  useEffect(() => {
    if (!cover?.blob || cover.driveFileId) {
      setUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(cover.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [cover]);

  const variables = {
    '--builder-bg': design.backgroundColor,
    '--builder-surface': design.surfaceColor,
    '--builder-text': design.textColor,
    '--builder-muted': design.mutedColor,
    '--builder-accent': design.accentColor,
    '--builder-button': design.buttonColor,
    '--builder-button-text': design.buttonTextColor,
    '--builder-header': design.headerBackgroundColor,
    '--builder-heading-font': ({
      cormorant: "'Cormorant Garamond', Georgia, serif",
      playfair: "'Playfair Display', Georgia, serif",
      lora: "'Lora', Georgia, serif",
      manrope: "'Manrope', Arial, sans-serif",
      'dm-sans': "'DM Sans', Arial, sans-serif",
      montserrat: "'Montserrat', Arial, sans-serif",
    } as Record<GalleryDesign['headingFont'], string>)[design.headingFont],
    '--builder-body-font': ({
      cormorant: "'Cormorant Garamond', Georgia, serif",
      playfair: "'Playfair Display', Georgia, serif",
      lora: "'Lora', Georgia, serif",
      manrope: "'Manrope', Arial, sans-serif",
      'dm-sans': "'DM Sans', Arial, sans-serif",
      montserrat: "'Montserrat', Arial, sans-serif",
    } as Record<GalleryDesign['bodyFont'], string>)[design.bodyFont],
    '--builder-columns': previewMode === 'mobile' ? Math.min(2, design.gridColumns) : previewMode === 'tablet' ? Math.min(3, design.gridColumns) : design.gridColumns,
  } as CSSProperties;

  return (
    <div className="gallery-builder-preview-wrap">
      <div className="gallery-builder-preview-toolbar">
        <span><Eye size={14} /> Live client experience</span>
        <div>
          {(['desktop', 'tablet', 'mobile'] as const).map((mode) => (
            <button type="button" key={mode} className={previewMode === mode ? 'is-active' : ''} onClick={() => setPreviewMode(mode)}>{mode}</button>
          ))}
        </div>
      </div>
      <div className={'gallery-builder-preview-frame preview-' + previewMode}>
        <div
          className={[
            'gallery-builder-preview',
            'builder-template-' + design.template,
            'builder-background-' + design.backgroundStyle,
            'builder-hero-' + design.heroLayout,
            'builder-button-' + design.buttonStyle,
            'builder-button-shape-' + design.buttonShape,
            'builder-shadow-' + design.shadowStyle,
            'builder-font-' + design.fontScale,
            'builder-spacing-' + design.sectionSpacing,
            'builder-photo-' + design.photoShape,
          ].join(' ')}
          style={variables}
        >
          {design.showHeader && (
            <header className="gallery-builder-header">
              {design.showLogo && (event.watermark?.logoDriveFileId && (cover?.driveOwnerId || photos.find((photo) => photo.driveOwnerId)?.driveOwnerId) ? <DriveMediaImage token="" studioOwnerId={cover?.driveOwnerId || photos.find((photo) => photo.driveOwnerId)?.driveOwnerId} eventId={event.id} variant="watermark" alt={design.brandName + ' logo'} className="gallery-builder-logo" loading="eager" /> : <strong>{design.brandName || 'FRAMVIX Studio'}</strong>)}
              <span>PRIVATE CLIENT GALLERY</span>
            </header>
          )}
          <section className="gallery-builder-hero">
            {cover?.driveFileId && cover.driveOwnerId
              ? <DriveMediaImage token="" studioOwnerId={cover.driveOwnerId} eventId={cover.eventId} mediaAssetId={cover.id} variant="thumbnail" alt="Selected event cover" className="gallery-builder-cover-image" loading="eager" />
              : url && <img className="gallery-builder-cover-image" src={url} alt="Selected event cover" />}
            <div className="gallery-builder-cover-overlay" style={{ opacity: design.coverOverlay / 100 }} />
            <div className="gallery-builder-hero-copy">
              {design.showLogo && design.brandTagline && <span className="gallery-builder-brandline">{design.brandTagline}</span>}
              {design.subtitle && <span className="gallery-builder-eyebrow">{design.subtitle}</span>}
              <h1>{design.coverTitle || event.clientName || event.name}</h1>
              {design.welcomeMessage && <p>{design.welcomeMessage}</p>}
              {(design.showDate || design.showVenue) && (
                <small>{design.showDate && formatDate(event.date)}{design.showDate && design.showVenue && event.venue ? ' · ' : ''}{design.showVenue ? event.venue : ''}</small>
              )}
              {design.showCoverButton && <span className="gallery-builder-button">{design.buttonLabel}</span>}
            </div>
          </section>
          {(design.showCollectionIntro || design.showStats) && (
            <section className="gallery-builder-intro">
              {design.showCollectionIntro && <div><small>{design.collectionEyebrow}</small><h2>{design.collectionTitle}</h2><p>{design.collectionDescription}</p></div>}
              {design.showStats && <div className="gallery-builder-stats"><b>{photos.length} <small>PHOTOS</small></b><b>{favouriteCount} <small>FAVOURITES</small></b><b>{selectedCount} <small>SELECTED</small></b></div>}
            </section>
          )}
          {design.showFilters && <div className="gallery-builder-filters"><span>All photographs</span><span>My favourites</span><span>Final selection</span></div>}
          <div className="gallery-builder-sample-grid">
            {photos.slice(0, 8).map((asset) => <GalleryPreviewTile key={asset.id} asset={asset} />)}
            {photos.length === 0 && <div className="gallery-builder-empty"><Images size={22} /><span>Event photographs will appear here</span></div>}
          </div>
          {design.showSelectionPanel && <div className="gallery-builder-selection"><strong>Your favourites, your story.</strong><span>Choose photographs for your final delivery.</span></div>}
          {design.showFooter && <footer className="gallery-builder-footer">{design.footerText}</footer>}
        </div>
      </div>
    </div>
  );
}

export default function EventStudioWorkspace({
  event,
  studioOwnerId,
  studioWatermark,
  onSaveStudioWatermark,
  media,
  uploading,
  onEdit,
  onUpdate,
  onUpload,
  onImportDriveFiles,
  onMarkDriveUploaded,
  onDriveSyncComplete,
  onUploadWatermarkLogo,
  onConnectDrive,
  onOpenPhoto,
  onSaveMedia,
  onFavorite,
  onDeleteMedia,
  onSaveGuestAccess,
  onRemoveGuestAccess,
  onExport,
  onUpdateSelection,
  onExportSelected,
  onCreateSelectionDelivery,
  onDeleteEvent,
  onOpenCatEye,
}: Props) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<EventTab>(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    return tabs.some((item) => item.id === requested) ? requested as EventTab : 'settings';
  });
  const [query, setQuery] = useState('');
  const [designPanel, setDesignPanel] = useState<GalleryDesignPanel>('content');
  const [folderFilter, setFolderFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [guestQuery, setGuestQuery] = useState('');
  const [guestFilter, setGuestFilter] = useState<'all' | 'selection' | 'guest' | 'admin'>('all');
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestRole, setGuestRole] = useState<'guest' | 'admin'>('guest');
  const [designDraft, setDesignDraft] = useState<GalleryDesign>(() => normalizeGalleryDesign({ ...DEFAULT_GALLERY_DESIGN, ...event.galleryDesign, coverTitle: event.galleryDesign?.coverTitle || event.clientName || event.name, welcomeMessage: event.galleryDesign?.welcomeMessage || event.galleryWelcome || DEFAULT_GALLERY_DESIGN.welcomeMessage }));
  const [designSaved, setDesignSaved] = useState(true);
  const [watermarkDraft, setWatermarkDraft] = useState<WatermarkSettings>(() => ({
    ...DEFAULT_WATERMARK_SETTINGS,
    ...studioWatermark,
    enabled: Boolean(studioWatermark.enabled && (studioWatermark.logoStoragePath || studioWatermark.logoDriveFileId)),
  }));
  const [watermarkSaved, setWatermarkSaved] = useState(true);
  const [watermarkUploading, setWatermarkUploading] = useState(false);
  const [watermarkUploadError, setWatermarkUploadError] = useState('');
  const [watermarkLogoPreview, setWatermarkLogoPreview] = useState('');
  const [selectionView, setSelectionView] = useState<'shortlist' | 'final'>('shortlist');
  const [selectionExporting, setSelectionExporting] = useState(false);
  const [selectionExportProgress, setSelectionExportProgress] = useState({ completed: 0, total: 0, filename: '' });
  const [selectionDeliveryBusy, setSelectionDeliveryBusy] = useState(false);
  const [selectionDeliveryError, setSelectionDeliveryError] = useState('');
  const [selectionDelivery, setSelectionDelivery] = useState<{ folderUrl: string; folderId: string; fileCount: number; designerEmail: string; notificationSent: boolean } | null>(null);

  useEffect(() => {
    const next = { ...DEFAULT_WATERMARK_SETTINGS, ...studioWatermark };
    setWatermarkDraft({
      ...next,
      enabled: Boolean(next.enabled && (next.logoStoragePath || next.logoDriveFileId)),
    });
    setWatermarkSaved(true);
    setWatermarkUploadError('');
    setWatermarkLogoPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return '';
    });
  }, [studioWatermark]);

  const watermarkPreviewStyle: CSSProperties = {
    width: Math.max(5, Math.min(35, watermarkDraft.sizePercent)) + '%',
    opacity: Math.max(8, Math.min(100, watermarkDraft.opacity)) / 100,
    justifySelf: watermarkDraft.position.includes('left') ? 'start' : watermarkDraft.position.includes('right') ? 'end' : 'center',
    alignSelf: watermarkDraft.position.includes('top') ? 'start' : watermarkDraft.position.includes('bottom') ? 'end' : 'center',
  };
  const settings: EventSettings = { ...DEFAULT_EVENT_SETTINGS, ...event.settings };
  const folders = event.folders ?? [];
  const guests = event.guests ?? [];
  const assets = media.filter((asset) => asset.eventId === event.id && !asset.isHidden);
  const photos = assets.filter((asset) => asset.mimeType.startsWith('image/'));
  const videos = assets.filter((asset) => asset.mimeType.startsWith('video/'));
  const shortlisted = assets.filter((asset) => asset.clientFavourited);
  const finalSelection = assets.filter((asset) => asset.clientSelected);
  const guestFavourites = assets.filter((asset) => asset.guestFavourited);
  const indexedPhotos = photos.filter((asset) => Boolean(asset.faceIndexedAt && asset.faceIndexCloudSyncedAt));
  const faceSearchLinkReady = Boolean(event.guestDiscoveryLinkEnabled && event.guestShareToken);
  const sortedFolders = [...folders].sort((a, b) => a.sortOrder - b.sortOrder);
  const selectionCount = finalSelection.length;
  const filteredAssets = useMemo(() => assets.filter((asset) => {
    const matchesQuery = asset.name.toLowerCase().includes(query.toLowerCase().trim());
    const matchesFolder = folderFilter === 'all' || (folderFilter === 'unsorted' ? !asset.folderId : asset.folderId === folderFilter);
    return matchesQuery && matchesFolder;
  }), [assets, folderFilter, query]);
  const filteredGuests = guests.filter((guest) => {
    const search = guestQuery.toLowerCase().trim();
    const matchesQuery = !search || [guest.name, guest.mobile, guest.email].some((value) => value.toLowerCase().includes(search));
    const matchesFilter = guestFilter === 'all'
      || (guestFilter === 'selection' && guest.accessMode === 'selected-folders')
      || (guestFilter === 'guest' && guest.role === 'guest')
      || (guestFilter === 'admin' && guest.role === 'admin');
    return matchesQuery && matchesFilter;
  });
  const cover = media.find((asset) => asset.id === event.coverMediaId && asset.mimeType.startsWith('image/')) ?? photos[0];

  useEffect(() => {
    setSelectedIds([]);
    const requested = new URLSearchParams(window.location.search).get('tab');
    setTab(tabs.some((item) => item.id === requested) ? requested as EventTab : 'settings');
  }, [event.id]);

  useEffect(() => {
    setWatermarkDraft({ ...DEFAULT_WATERMARK_SETTINGS, ...event.watermark });
    setWatermarkSaved(true);
  }, [event.id, event.watermark]);

  useEffect(() => {
    setDesignDraft({
      ...DEFAULT_GALLERY_DESIGN,
      ...event.galleryDesign,
      coverTitle: event.galleryDesign?.coverTitle || event.clientName || event.name,
      welcomeMessage: event.galleryDesign?.welcomeMessage || event.galleryWelcome || DEFAULT_GALLERY_DESIGN.welcomeMessage,
    });
    setDesignSaved(true);
  }, [event.id, event.clientName, event.name, event.galleryDesign, event.galleryWelcome]);

  const save = async (patch: Partial<LensEvent>, action: string, details: string) => {
    const activityLog = [makeActivity(action, details), ...(event.activityLog ?? [])].slice(0, 100);
    await onUpdate({ ...event, ...patch, activityLog, updatedAt: new Date().toISOString() }, action);
  };

  const updateSettings = (patch: Partial<EventSettings>, action = 'Event settings updated') => {
    void save({ settings: { ...settings, ...patch } }, action, Object.entries(patch).map(([key, value]) => key + ': ' + String(value)).join(', '));
  };

  const updateGuest = async (guestId: string, patch: Partial<EventGuest>) => {
    const currentGuest = guests.find((guest) => guest.id === guestId);
    if (!currentGuest) return;
    const updatedGuest = { ...currentGuest, ...patch };
    const nextGuests = guests.map((guest) => guest.id === guestId ? updatedGuest : guest);
    try {
      await onSaveGuestAccess(event.id, updatedGuest);
      await save({ guests: nextGuests }, 'Guest access updated', 'Updated permissions for ' + currentGuest.name);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not update this guest access record.');
    }
  };

  const addGuest = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (!guestName.trim()) return;
    const guest: EventGuest = {
      id: createId('guest'),
      name: guestName.trim(),
      mobile: guestMobile.trim(),
      email: guestEmail.trim(),
      role: guestRole,
      adminAccess: guestRole === 'admin',
      screenshotAllowed: false,
      downloadAllowed: guestRole === 'admin',
      allPhotosAllowed: false,
      blocked: false,
      accessMode: 'selfie-only',
      registeredAt: new Date().toISOString(),
    };
    try {
      await onSaveGuestAccess(event.id, guest);
      await save({ guests: [...guests, guest] }, 'Guest registered', guest.name + ' added to event access list');
      setGuestName('');
      setGuestMobile('');
      setGuestEmail('');
      setGuestRole('guest');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not add this guest to the registry.');
    }
  };

  const removeGuest = async (guest: EventGuest) => {
    if (!window.confirm('Remove ' + guest.name + ' from this event access list? Their individual gallery access will also be revoked.')) return;
    try {
      await onRemoveGuestAccess(event.id, guest.id);
      await save({ guests: guests.filter((item) => item.id !== guest.id) }, 'Guest removed', guest.name + ' access record and gallery link revoked');
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not remove this guest access record.');
    }
  };

  const addFolder = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    if (folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
      window.alert('A folder with this name already exists.');
      return;
    }
    const folder: EventFolder = { id: createId('folder'), name, color: '#e78a43', sortOrder: folders.length, createdAt: new Date().toISOString() };
    void save({ folders: [...folders, folder] }, 'Folder created', name + ' folder added');
    setNewFolderName('');
  };

  const toggleSelected = (assetId: string, checked: boolean) => {
    setSelectedIds((current) => checked ? Array.from(new Set([...current, assetId])) : current.filter((id) => id !== assetId));
  };

  const bulkMove = async (folderId: string) => {
    const selected = assets.filter((asset) => selectedIds.includes(asset.id));
    for (const asset of selected) await onSaveMedia({ ...asset, folderId: folderId || undefined });
    setSelectedIds([]);
  };

  const bulkFavorite = async () => {
    const selected = assets.filter((asset) => selectedIds.includes(asset.id));
    for (const asset of selected) await onSaveMedia({ ...asset, favorite: true });
    setSelectedIds([]);
  };

  const exportGuests = () => {
    const rows = [['Name', 'Mobile', 'Email', 'Role', 'Access Mode', 'Blocked', 'Registered At'], ...guests.map((guest) => [guest.name, guest.mobile, guest.email, guest.role, guest.accessMode, String(guest.blocked), guest.registeredAt])];
    const csv = rows.map((row) => row.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = event.name.replace(/[^a-z0-9-_]+/gi, '-') + '-guests.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const saveDesign = async () => {
    await save({ galleryDesign: designDraft, galleryWelcome: designDraft.welcomeMessage }, 'Gallery design saved', designDraft.template + ' theme saved');
    setDesignSaved(true);
  };

  const updateDesign = (patch: Partial<GalleryDesign>) => {
    setDesignDraft((current) => ({ ...current, ...patch }));
    setDesignSaved(false);
  };

  const handleUpload = (change: ChangeEvent<HTMLInputElement>) => {
    if (change.target.files) onUpload(event.id, change.target.files);
    change.target.value = '';
  };

  const setCover = (assetId: string) => {
    void save({ coverMediaId: assetId || undefined }, 'Cover photo changed', assetId ? 'Selected cover photo updated' : 'Cover photo reset');
  };

  const runSelectionDelivery = async (afterLockSave = false) => {
    if ((!afterLockSave && settings.selectionPhase !== 'locked') || finalSelection.length === 0 || selectionDeliveryBusy) return;
    setSelectionDeliveryBusy(true);
    setSelectionDeliveryError('');
    try {
      const result = await onCreateSelectionDelivery(event);
      setSelectionDelivery(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create the Drive handoff.';
      setSelectionDeliveryError(message);
    } finally {
      setSelectionDeliveryBusy(false);
    }
  };

  const updateSelectionPhase = async (phase: SelectionPhase) => {
    await save({
      settings: {
        ...settings,
        selectionPhase: phase,
        selectionLockedAt: phase === 'locked' ? new Date().toISOString() : undefined,
      },
    }, phase === 'locked' ? 'Client selection locked' : 'Client selection phase changed', 'Selection workflow changed to ' + phase);
    if (phase === 'locked') {
      await runSelectionDelivery(true);
    } else {
      setSelectionDelivery(null);
      setSelectionDeliveryError('');
    }
  };

  const handleMediaOpen = (asset: MediaAsset) => onOpenPhoto(asset);

  const renderSettings = () => (
    <div className="event-tab-layout">
      <section className="event-tab-main">
        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Event Details</strong><small>Update basic information and publishing controls.</small></div><button className="btn-outline" onClick={() => onEdit(event)}><Pencil size={13} /> Edit details</button></div>
          <div className="event-config-body">
            <div className="event-config-summary"><div><span>EVENT / COUPLE NAME</span><strong>{event.name}</strong></div><div><span>EVENT DATE</span><strong>{formatDate(event.date)}</strong></div><div><span>CLIENT</span><strong>{event.clientName || 'Not added'}</strong></div><div><span>EVENT ID</span><strong>{event.id.slice(-8).toUpperCase()}</strong></div></div>
            <div className="event-toggle-grid">
              <EventToggle icon={Upload} title="Publish event" description="Allow the client and guests to open this event's gallery links." value={settings.published} onChange={(value) => updateSettings({ published: value }, value ? 'Event published' : 'Event unpublished')} tone="blue" />
              <EventToggle icon={Eye} title="Show in Live Connect" description="Expose this event to the future camera upload receiver." value={settings.showInLiveApp} onChange={(value) => updateSettings({ showInLiveApp: value })} tone="green" />
            </div>
          </div>
        </div>

        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Photo Selection Settings</strong><small>Control how clients shortlist and approve final photographs.</small></div></div>
          <div className="event-config-body">
            <div className="event-config-grid three">
              <EventField label="Maximum final photo selection (0 = unlimited)" type="number" min={0} max={10000} value={settings.maxPhotoSelection} onChange={(value) => updateSettings({ maxPhotoSelection: Math.max(0, Number(value) || 0) }, 'Selection limit updated')} />
              <EventField label="Selection deadline" type="date" value={settings.selectionDeadline} onChange={(value) => updateSettings({ selectionDeadline: value }, 'Selection deadline updated')} />
              <EventField label="Auto archive after (days)" type="number" min={0} max={3650} value={settings.autoArchiveDays} onChange={(value) => updateSettings({ autoArchiveDays: Math.max(0, Number(value) || 0) }, 'Archive retention updated')} />
            </div>
            <div className="event-toggle-grid">
              <EventToggle
                icon={CheckCircle2}
                title="Lock final selections"
                description={settings.selectionPhase === 'shortlist'
                  ? 'Open the final-selection stage from the Selections tab before locking client picks.'
                  : 'Prevent further client changes until the studio reopens selections.'}
                value={settings.selectionPhase === 'locked'}
                onChange={(value) => updateSelectionPhase(value ? 'locked' : 'final')}
                tone="violet"
                disabled={settings.selectionPhase === 'shortlist'}
              />
              <EventToggle icon={CalendarDays} title="Instagram follow step" description="Ask guests to open the studio Instagram profile before entering this gallery." value={settings.instagramFollowRequired} onChange={(value) => updateSettings({ instagramFollowRequired: value })} tone="blue" />
              <EventField label="Instagram profile URL" type="url" value={settings.instagramProfileUrl ?? "https://www.instagram.com/framvix_studio/"} onChange={(value) => updateSettings({ instagramProfileUrl: value.trim() }, "Instagram profile URL updated")} placeholder="https://www.instagram.com/your-account/" />
              <div className="event-inline-note"><Info size={14} /> Instagram does not provide this gallery with a reliable follow-status check. Guests confirm after opening the profile; the app will not show a fake verification result.</div>
            </div>
            <div className="event-inline-note"><CircleAlert size={14} /> Auto archive moves an event out of active galleries; it never permanently deletes originals.</div>
          </div>
        </div>

        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Photo Download Permission</strong><small>Choose what clients and guests can download from this event.</small></div></div>
          <div className="event-config-body">
            <div className="event-download-options">
              {([
                ['disabled', 'Off / Disabled', 'Guests can only view photos'],
                ['free', 'Free', 'Permitted guests can download'],
                ['client-only', 'Client only', 'Only the main client can download'],
                ['paid', 'Paid', 'Paid downloads require a payment provider'],
              ] as Array<[DownloadMode, string, string]>).map(([value, label, description]) => (
                <button key={value} className={'event-download-option' + (settings.downloadMode === value ? ' is-selected' : '')} onClick={() => updateSettings({ downloadMode: value }, 'Download permissions changed')}>
                  <span className="event-download-option-icon">{value === 'paid' ? '₹' : value === 'disabled' ? '⊘' : <Download size={17} />}</span>
                  <span><strong>{label}</strong><small>{description}</small></span>
                  {settings.downloadMode === value && <CheckCircle2 size={15} />}
                </button>
              ))}
            </div>
            {settings.downloadMode === 'paid' && <div className="event-inline-note"><Info size={14} /> Paid mode is a configuration placeholder. No payments are collected until a payment gateway is connected.</div>}
            <div className="event-toggle-grid">
              <EventToggle icon={ShieldCheck} title="Screenshot deterrence" description="Adds branded overlays to supported previews; browser screenshots cannot be fully blocked." value={settings.screenshotWatermark} onChange={(value) => updateSettings({ screenshotWatermark: value })} tone="green" />
            </div>
            <div className="event-inline-note"><Lock size={14} /> Protect client or guest share links with a real password from Client Access & Links. Regenerating the link is required to change or remove its password.</div>
          </div>
        </div>

        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Guest Registration Permission</strong><small>Choose what details are requested when a guest opens the event.</small></div></div>
          <div className="event-config-body">
            <EventToggle icon={Users} title="Require guest registration" description="Ask guests to register before opening the guest discovery experience." value={settings.guestRegistrationRequired} onChange={(value) => updateSettings({ guestRegistrationRequired: value })} tone="blue" />
            <div className="event-registration-fields">
              <label><input type="checkbox" checked={settings.guestRequireName} onChange={(change) => updateSettings({ guestRequireName: change.target.checked })} /> Guest name</label>
              <label><input type="checkbox" checked={settings.guestRequirePhone} onChange={(change) => updateSettings({ guestRequirePhone: change.target.checked })} /> Mobile number</label>
              <label><input type="checkbox" checked={settings.guestRequireEmail} onChange={(change) => updateSettings({ guestRequireEmail: change.target.checked })} /> Email address</label>
            </div>
          </div>
        </div>
      </section>

      <aside className="event-tab-side">
        <div className="event-side-card">
          <div className="eyebrow">EVENT HEALTH</div>
          <h3>Delivery snapshot</h3>
          <div className="event-side-stat"><span>Media uploaded</span><strong>{assets.length}</strong></div>
          <div className="event-side-stat"><span>Guest registrations</span><strong>{guests.length}</strong></div>
          <div className="event-side-stat"><span>Final selections</span><strong>{selectionCount}</strong></div>
          <div className="event-side-stat"><span>AI indexed</span><strong>{indexedPhotos.length}/{photos.length}</strong></div>
          <div className="event-side-divider" />
          <span className="event-side-helper">Current status</span>
          <span className="event-status-label">{event.status.toUpperCase()}</span>
        </div>
        <div className="event-side-card">
          <div className="eyebrow">QUICK ACTIONS</div>
          <button className="event-side-action" onClick={() => setTab('photos')}><Images size={15} /> Manage photographs <ArrowRight size={13} /></button>
          <button className="event-side-action" onClick={() => setTab('access')}><Users size={15} /> Manage guest access <ArrowRight size={13} /></button>
          <button className="event-side-action" onClick={() => setTab('cover')}><Aperture size={15} /> Design gallery cover <ArrowRight size={13} /></button>
          <button className="event-side-action" onClick={() => setTab('sharing')}><QrCode size={15} /> Share event gallery <ArrowRight size={13} /></button>
        </div>
      </aside>
    </div>
  );

  const renderPhotos = () => (
    <div className="event-tab-stack">
      <div className="event-media-toolbar">
        <label className="event-search"><Search size={15} /><input value={query} onChange={(change) => setQuery(change.target.value)} placeholder="Search photos by file name…" /></label>
        <EventSelect label="Folder" value={folderFilter} onChange={setFolderFilter} options={[{ value: 'all', label: 'All photos' }, { value: 'unsorted', label: 'Unsorted' }, ...sortedFolders.map((folder) => ({ value: folder.id, label: folder.name }))]} />
        <div className="event-media-counts"><span><small>TOTAL</small><strong>{photos.length}</strong></span><span><small>SEL</small><strong>{finalSelection.length}</strong></span><span><small>FAV</small><strong>{assets.filter((asset) => asset.favorite).length}</strong></span><span><small>AI</small><strong>{indexedPhotos.length}</strong></span></div>
        <label className="btn-primary event-upload-button" htmlFor="event-workspace-upload"><Upload size={14} />{uploading ? 'Uploading…' : 'Upload Photos'}<input id="event-workspace-upload" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime" disabled={uploading} onChange={handleUpload} /></label>
      </div>
      <div className="event-folder-tabs">
        <button className={folderFilter === 'all' ? 'is-active' : ''} onClick={() => setFolderFilter('all')}><Images size={15} /> All Photos <b>{assets.length}</b></button>
        <button className={folderFilter === 'unsorted' ? 'is-active' : ''} onClick={() => setFolderFilter('unsorted')}><Folder size={15} /> Unsorted <b>{assets.filter((asset) => !asset.folderId).length}</b></button>
        {sortedFolders.map((folder) => <button key={folder.id} className={folderFilter === folder.id ? 'is-active' : ''} onClick={() => setFolderFilter(folder.id)}><Folder size={15} /> {folder.name} <b>{assets.filter((asset) => asset.folderId === folder.id).length}</b></button>)}
        <form className="event-add-folder" onSubmit={addFolder}><input value={newFolderName} onChange={(change) => setNewFolderName(change.target.value)} placeholder="New folder name" aria-label="New folder name" /><button type="submit" title="Create folder"><FolderPlus size={16} /></button></form>
      </div>
      {selectedIds.length > 0 && (
        <div className="event-bulk-toolbar">
          <strong>{selectedIds.length} selected</strong>
          <EventSelect label="Move to folder" value="" onChange={(folderId) => { void bulkMove(folderId); }} options={[{ value: '', label: 'Choose folder…' }, ...sortedFolders.map((folder) => ({ value: folder.id, label: folder.name }))]} />
          <button className="btn-outline" onClick={() => void bulkFavorite()}><Heart size={13} /> Favourite selected</button>
          <button className="btn-outline" onClick={() => setSelectedIds([])}>Clear</button>
        </div>
      )}
      {filteredAssets.length === 0 ? (
        <div className="event-module-empty"><span><Images size={25} /></span><strong>{assets.length ? 'No files match this view.' : 'Your event collection starts here.'}</strong><small>{assets.length ? 'Try another folder or filename search.' : 'Upload event photos and videos. Create folders for Mehendi, Haldi, Ceremony and Reception.'}</small></div>
      ) : (
        <div className="event-media-grid">{filteredAssets.map((asset) => <LocalMediaCard key={asset.id} asset={asset} selected={selectedIds.includes(asset.id)} onSelect={(checked) => toggleSelected(asset.id, checked)} onOpen={() => handleMediaOpen(asset)} onFavorite={() => onFavorite(asset)} />)}</div>
      )}
      <div className="event-module-foot"><ShieldCheck size={14} /> Original photos and gallery previews are read directly from your Google Drive. FRAMVIX Lens stores only file IDs and event metadata in Supabase; no photo or video bytes are stored there.</div>
    </div>
  );

  const renderWatermark = () => (
    <div className="event-tab-layout">
      <section className="event-tab-main">
        <div className="event-config-card">
          <div className="event-config-heading">
            <div>
              <strong>Studio-wide watermark</strong>
              <small>Upload once. The same logo and delivery settings apply to every event, client gallery and guest gallery.</small>
            </div>
            <Stamp size={20} />
          </div>
          <div className="event-config-body">
            <div className="event-watermark-logo-upload">
              <div className="event-watermark-logo-preview">
                {watermarkLogoPreview
                  ? <img src={watermarkLogoPreview} alt="Selected transparent watermark logo" />
                  : (watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId) && studioOwnerId
                    ? <DriveMediaImage token="" studioOwnerId={studioOwnerId} eventId={event.id} variant="watermark" alt="Saved transparent watermark logo" loading="eager" />
                    : <span>{watermarkDraft.logoFileName ? 'LOGO SAVED IN GOOGLE DRIVE' : 'NO LOGO UPLOADED'}</span>}
              </div>
              <div className="event-watermark-logo-copy">
                <strong>{watermarkDraft.logoFileName || 'Upload a transparent logo'}</strong>
                <small>Transparent PNG or WebP · Max 5 MB · Saved once in private Studio Storage and reused everywhere.</small>
                <label className={'btn-outline' + (!studioOwnerId ? ' is-disabled' : '')}>
                  <Upload size={14} /> {watermarkUploading ? 'Uploading logo…' : 'Upload watermark logo'}
                  <input
                    type="file"
                    accept="image/png,image/webp"
                    disabled={watermarkUploading || uploading || !studioOwnerId}
                    onChange={(change) => {
                      const file = change.target.files?.[0];
                      change.target.value = '';
                      if (!file) return;
                      if (!['image/png', 'image/webp'].includes(file.type)) {
                        setWatermarkUploadError('Use a transparent PNG or WebP file.');
                        return;
                      }
                      if (file.size > 5 * 1024 * 1024) {
                        setWatermarkUploadError('The watermark logo must be 5 MB or smaller.');
                        return;
                      }
                      setWatermarkUploading(true);
                      setWatermarkUploadError('');
                      const url = URL.createObjectURL(file);
                      setWatermarkLogoPreview((current) => {
                        if (current) URL.revokeObjectURL(current);
                        return url;
                      });
                      void onUploadWatermarkLogo(event, file)
                        .then((logo) => {
                          setWatermarkDraft((current) => ({
                            ...current,
                            logoDriveFileId: logo.logoDriveFileId,
                            logoFileName: logo.logoFileName,
                          }));
                          setWatermarkSaved(true);
                        })
                        .catch((error: unknown) => {
                          URL.revokeObjectURL(url);
                          setWatermarkLogoPreview('');
                          setWatermarkUploadError(error instanceof Error ? error.message : 'Could not upload the watermark logo.');
                        })
                        .finally(() => setWatermarkUploading(false));
                    }}
                  />
                </label>
                {watermarkUploadError && <small className="guest-error" role="alert">{watermarkUploadError}</small>}
              </div>
            </div>

            <div className="event-inline-note event-watermark-destination-ready">
              <CheckCircle2 size={14} /> Watermark storage is private to this Studio account. Google Drive is used only for original photos and videos.
            </div>

            <EventToggle
              icon={Stamp}
              title="Enable logo watermark on downloads"
              description={(watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId)
                ? "Apply the studio's single watermark logo to previews and photo downloads across every event. Drive originals stay untouched."
                : "Upload your studio logo once to enable watermark previews and downloads."}
              value={watermarkDraft.enabled}
              onChange={(value) => { setWatermarkDraft((current) => ({ ...current, enabled: Boolean(value && (current.logoStoragePath || current.logoDriveFileId)) })); setWatermarkSaved(false); }}
              tone="green"
              disabled={!(watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId)}
            />

            <div className="event-config-grid">
              <EventSelect
                label="Logo position"
                value={watermarkDraft.position}
                onChange={(value) => { setWatermarkDraft((current) => ({ ...current, position: value as WatermarkPosition })); setWatermarkSaved(false); }}
                options={[
                  { value: 'bottom-right', label: 'Bottom right' },
                  { value: 'bottom-left', label: 'Bottom left' },
                  { value: 'top-right', label: 'Top right' },
                  { value: 'top-left', label: 'Top left' },
                  { value: 'center', label: 'Centre' },
                ]}
              />
              <EventField label={'Logo width · ' + watermarkDraft.sizePercent + '% of photo'} type="range" min={5} max={35} value={watermarkDraft.sizePercent} onChange={(value) => { setWatermarkDraft((current) => ({ ...current, sizePercent: Math.max(5, Math.min(35, Number(value) || 18)) })); setWatermarkSaved(false); }} />
              <EventField label={'Logo opacity · ' + watermarkDraft.opacity + '%'} type="range" min={8} max={100} value={watermarkDraft.opacity} onChange={(value) => { setWatermarkDraft((current) => ({ ...current, opacity: Math.max(8, Math.min(100, Number(value) || 8)) })); setWatermarkSaved(false); }} />
              <EventSelect
                label="Download quality"
                value={watermarkDraft.downloadQuality}
                onChange={(value) => { setWatermarkDraft((current) => ({ ...current, downloadQuality: value as WatermarkSettings['downloadQuality'] })); setWatermarkSaved(false); }}
                options={[
                  { value: 'original', label: 'Original quality' },
                  { value: 'compressed', label: 'Compressed delivery' },
                ]}
              />
              {watermarkDraft.downloadQuality === 'compressed' && (
                <>
                  <EventField label={'Maximum dimension · ' + watermarkDraft.compressedMaxDimension + ' px'} type="range" min={1200} max={6000} value={watermarkDraft.compressedMaxDimension} onChange={(value) => { setWatermarkDraft((current) => ({ ...current, compressedMaxDimension: Math.max(1200, Math.min(6000, Number(value) || 2400)) })); setWatermarkSaved(false); }} />
                  <EventField label={'JPEG quality · ' + watermarkDraft.compressedQuality + '%'} type="range" min={45} max={98} value={watermarkDraft.compressedQuality} onChange={(value) => { setWatermarkDraft((current) => ({ ...current, compressedQuality: Math.max(45, Math.min(98, Number(value) || 82)) })); setWatermarkSaved(false); }} />
                </>
              )}
            </div>
            <div className="event-watermark-preview">
              <span>DOWNLOAD SETTINGS PREVIEW</span>
              {watermarkLogoPreview ? (
                <div className="event-watermark-preview-logo" style={watermarkPreviewStyle}>
                  <img src={watermarkLogoPreview} alt="Watermark logo" />
                </div>
              ) : (watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId) && studioOwnerId ? (
                <div className="event-watermark-preview-logo" style={watermarkPreviewStyle}>
                  <DriveMediaImage token="" studioOwnerId={studioOwnerId} eventId={event.id} variant="watermark" alt="Saved watermark logo preview" loading="eager" />
                </div>
              ) : <strong>{watermarkDraft.logoFileName || 'Upload a logo to preview it here'}</strong>}
            </div>
            <div className="event-watermark-actions">
              <span>{watermarkSaved ? <><CheckCircle2 size={13} /> Saved for the whole studio</> : 'Changes not saved yet'}</span>
              <button className="btn-primary" onClick={() => {
                const safeWatermark = {
                  ...watermarkDraft,
                  enabled: Boolean(watermarkDraft.enabled && (watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId)),
                };
                void onSaveStudioWatermark(safeWatermark).then(() => {
                  setWatermarkDraft(safeWatermark);
                  setWatermarkSaved(true);
                  setWatermarkUploadError('');
                }).catch((error: unknown) => {
                  setWatermarkUploadError(error instanceof Error ? error.message : 'Could not save studio watermark settings.');
                });
              }} disabled={watermarkSaved || watermarkUploading || (watermarkDraft.enabled && !(watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId))}><Check size={14} /> Save studio watermark settings</button>
            </div>
            <div className="event-inline-note"><ShieldCheck size={14} /> {watermarkDraft.downloadQuality === 'original' ? 'Unwatermarked permitted downloads retain the original source. Watermarked public downloads use a preview rendition capped at 2400 px; applying the watermark re-encodes the image.' : 'Compressed downloads use the maximum dimension and JPEG quality selected above.'} Logo watermarking applies only to generated photo copies; Drive originals and video files are not changed.</div>
          </div>
        </div>
      </section>
      <aside className="event-tab-side">
        <div className="event-side-card">
          <div className="eyebrow">DELIVERY SETTINGS</div>
          <h3>Brand every handover.</h3>
          <div className="event-side-stat"><span>Watermark</span><strong>{watermarkDraft.enabled ? 'On' : 'Off'}</strong></div>
          <div className="event-side-stat"><span>Logo</span><strong>{watermarkDraft.logoStoragePath || watermarkDraft.logoDriveFileId ? 'Uploaded' : 'Not set'}</strong></div>
          <div className="event-side-stat"><span>Download quality</span><strong>{watermarkDraft.downloadQuality === 'original' ? 'Original' : 'Compressed'}</strong></div>
        </div>
        <div className="event-side-card"><div className="eyebrow">GOOGLE DRIVE</div><p>Secure, long-term Drive access powers client and guest previews.</p><button className="event-side-action" onClick={onConnectDrive}><HardDrive size={15} /> Connect Google Drive <ArrowRight size={13} /></button></div>
        <div className="event-side-card"><div className="eyebrow">QUICK ACTIONS</div><button className="event-side-action" onClick={() => setTab('photos')}><Images size={15} /> Review photos <ArrowRight size={13} /></button><button className="event-side-action" onClick={() => onExport(event)} disabled={!assets.length}><Download size={15} /> Export delivery ZIP <ArrowRight size={13} /></button></div>
      </aside>
    </div>
  );

  const renderDrive = () => (
    <div className="event-tab-stack">
      <section className="event-config-card">
        <div className="event-config-heading">
          <div><strong>Secure FRAMVIX Studio Drive connection</strong><small>Connect the studio Google account once. Lens uses its encrypted refresh token to load private gallery previews without storing photo files in Supabase Storage.</small></div>
          <span className="event-drive-mark"><HardDrive size={18} /></span>
        </div>
        <div className="event-config-body">
          <div className="event-inline-note"><ShieldCheck size={14} /> This is the studio-wide read connection used by gallery previews and delivery. The source and destination folder controls below are configured separately for this event.</div>
          <button className="btn-primary" onClick={onConnectDrive}><HardDrive size={14} /> Connect / Reconnect studio Google Drive <ArrowRight size={14} /></button>
        </div>
      </section>
      <DriveFolderPanel
        event={event}
        media={assets}
        onSaveSource={(source) => save({ driveFolder: source }, source ? 'Google Drive source connected' : 'Google Drive source disconnected', source ? source.folderName : 'Removed the read-only source folder')}
        onSaveDestination={(destination: DriveDestination | undefined) => save({ driveDestination: destination }, destination ? 'Google Drive destination connected' : 'Google Drive destination disconnected', destination ? destination.folderName : 'Removed the original upload destination')}
        onImportFiles={(items) => onImportDriveFiles(event.id, items)}
        onMarkUploaded={onMarkDriveUploaded}
        onSyncComplete={() => onDriveSyncComplete(event.id)}
      />
    </div>
  );

  const renderAccess = () => (
    <div className="event-tab-stack">
      <div className="event-workspace-metrics">
        <EventMetric icon={Users} label="Registered guests" value={guests.length} tone="blue" />
        <EventMetric icon={CheckCircle2} label="Selection access" value={guests.filter((guest) => guest.accessMode === 'selected-folders').length} tone="green" />
        <EventMetric icon={Lock} label="Blocked" value={guests.filter((guest) => guest.blocked).length} tone="red" />
      </div>
      <section className="event-config-card">
        <div className="event-config-heading"><div><strong>Add a guest or team member</strong><small>Register people and configure their access separately for this event.</small></div></div>
        <form className="event-guest-form" onSubmit={addGuest}>
          <EventField label="Guest / member name" value={guestName} onChange={setGuestName} placeholder="Full name" />
          <EventField label="Mobile number" value={guestMobile} onChange={setGuestMobile} placeholder="+91…" />
          <EventField label="Email address" value={guestEmail} onChange={setGuestEmail} placeholder="name@example.com" />
          <EventSelect label="Role" value={guestRole} onChange={(value) => setGuestRole(value as 'guest' | 'admin')} options={[{ value: 'guest', label: 'Guest' }, { value: 'admin', label: 'Admin / Team' }]} />
          <button className="btn-primary" type="submit" disabled={!guestName.trim()}><Plus size={14} /> Add to event</button>
        </form>
      </section>
      <section className="event-config-card">
        <div className="event-config-heading"><div><strong>Guest Access Registry</strong><small>Manage each registered guest independently. Turn on Full gallery access to let that person view the complete published photo gallery and cover without a selfie search; switch it off to return them to CatEye selfie discovery. Blocking a guest immediately denies future requests.</small></div><button className="btn-outline" onClick={exportGuests} disabled={!guests.length}><Download size={13} /> Export CSV</button></div>
        <div className="event-guest-toolbar">
          <label className="event-search"><Search size={14} /><input value={guestQuery} onChange={(change) => setGuestQuery(change.target.value)} placeholder="Search name, mobile or email…" /></label>
          <div className="event-mini-tabs">{(['all', 'selection', 'guest', 'admin'] as const).map((filter) => <button key={filter} className={guestFilter === filter ? 'is-active' : ''} onClick={() => setGuestFilter(filter)}>{filter === 'all' ? 'All' : filter === 'selection' ? 'Selection access' : filter === 'guest' ? 'Guest' : 'Admin'}</button>)}</div>
        </div>
        {filteredGuests.length === 0 ? <div className="event-module-empty compact"><span><Users size={22} /></span><strong>{guests.length ? 'No guests match.' : 'No guests registered yet.'}</strong><small>Add guests above or enable guest registration in Basic Settings.</small></div> : (
          <div className="event-guest-list">
            <div className="event-guest-table-head"><span>GUEST</span><span>ROLE</span><span>ADMIN</span><span>SCREENSHOT</span><span>DOWNLOAD</span><span>FULL GALLERY</span><span>BLOCKED</span><span>ACTION</span></div>
            {filteredGuests.map((guest) => (
              <div className={'event-guest-row' + (guest.blocked ? ' guest-blocked' : '')} key={guest.id}>
                <div className="event-guest-identity"><span className="event-guest-avatar">{guest.name.slice(0,1).toUpperCase()}</span><span><strong>{guest.name}</strong><small>{guest.mobile || guest.email || 'No contact added'}</small></span></div>
                <span className={'event-guest-role role-' + guest.role}>{guest.role.toUpperCase()}</span>
                <button className={'lens-switch small' + (guest.adminAccess ? ' is-on' : '')} role="switch" aria-checked={guest.adminAccess} aria-label="Admin access" onClick={() => updateGuest(guest.id, { adminAccess: !guest.adminAccess, role: !guest.adminAccess ? 'admin' : 'guest' })}><i /></button>
                <button className={'lens-switch small' + (guest.screenshotAllowed ? ' is-on' : '')} role="switch" aria-checked={guest.screenshotAllowed} aria-label="Screenshot permission" onClick={() => updateGuest(guest.id, { screenshotAllowed: !guest.screenshotAllowed })}><i /></button>
                <button className={'lens-switch small' + (guest.downloadAllowed ? ' is-on' : '')} role="switch" aria-checked={guest.downloadAllowed} aria-label="Download permission" onClick={() => updateGuest(guest.id, { downloadAllowed: !guest.downloadAllowed })}><i /></button>
                <button className={'lens-switch small' + (guest.allPhotosAllowed ? ' is-on' : '')} role="switch" aria-checked={guest.allPhotosAllowed} aria-label="Full gallery access" onClick={() => updateGuest(guest.id, { allPhotosAllowed: !guest.allPhotosAllowed, accessMode: !guest.allPhotosAllowed ? 'all-photos' : 'selfie-only' })}><i /></button>
                <button className={'lens-switch small danger' + (guest.blocked ? ' is-on' : '')} role="switch" aria-checked={guest.blocked} aria-label="Block guest" onClick={() => updateGuest(guest.id, { blocked: !guest.blocked })}><i /></button>
                <div className="event-guest-actions"><select value={guest.accessMode} onChange={(change) => updateGuest(guest.id, { accessMode: change.target.value as GuestAccessMode })}><option value="selfie-only">Selfie only</option><option value="all-photos">All photos</option><option value="selected-folders" disabled>Selected folders (not enabled yet)</option></select><button className="mini-icon-btn mini-danger" onClick={() => removeGuest(guest)} title="Remove guest"><Trash2 size={13} /></button></div>
              </div>
            ))}
          </div>
        )}
      </section>
      {(event.guestHistory ?? []).length > 0 && (
        <section className="event-config-card">
          <div className="event-config-heading">
            <div><strong>Previous registrations · access needs renewal</strong><small>These people registered earlier, but their active guest records are no longer present. Their old gallery access is not active.</small></div>
            <span className="event-inline-note">{event.guestHistory?.length ?? 0} historical</span>
          </div>
          <div className="event-guest-list">
            {(event.guestHistory ?? []).map((guest) => (
              <div className="event-guest-row" key={guest.id}>
                <div className="event-guest-identity"><span className="event-guest-avatar">{guest.name.slice(0,1).toUpperCase()}</span><span><strong>{guest.name}</strong><small>{new Date(guest.registeredAt).toLocaleString('en-IN')} · {guest.action === 'guest_returned' ? 'Returning guest' : 'Registered'}</small></span></div>
                <span className="event-guest-role">NEEDS RE-REGISTRATION</span>
                <span className="event-module-foot">No active contact or gallery token is stored for this historical record. Ask the guest to register again using the current event link.</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="event-module-foot"><ShieldCheck size={14} /> A gallery link is not a per-person identity. Public guest access is validated against each individual's server-issued token; blocking or revoking a guest denies future requests.</div>
    </div>
  );

  const renderCover = () => {
    const panels: Array<{ id: GalleryDesignPanel; label: string; icon: LucideIcon; eyebrow: string; title: string; hint: string }> = [
      { id: 'content', label: 'Content', icon: Aperture, eyebrow: '01 / STORY', title: 'Shape the first impression', hint: 'Choose the cover image, headline, welcome copy and visual direction.' },
      { id: 'brand', label: 'Brand', icon: Stamp, eyebrow: '02 / IDENTITY', title: 'Make this gallery yours', hint: 'Control studio identity, collection copy and footer details.' },
      { id: 'colors', label: 'Colours', icon: Aperture, eyebrow: '03 / ART DIRECTION', title: 'Set the colour system', hint: 'Fine-tune the page canvas, text, surfaces and call-to-action palette.' },
      { id: 'typography', label: 'Type', icon: Pencil, eyebrow: '04 / TYPOGRAPHY', title: 'Give every word a voice', hint: 'Mix curated display and reading fonts, plus a comfortable type scale.' },
      { id: 'layout', label: 'Layout', icon: Images, eyebrow: '05 / COMPOSITION', title: 'Arrange the experience', hint: 'Choose the hero treatment, gallery grid and spacing rhythm.' },
      { id: 'components', label: 'Details', icon: SlidersHorizontal, eyebrow: '06 / COMPONENTS', title: 'Polish the small details', hint: 'Style buttons, corners and shadows across the client experience.' },
      { id: 'sections', label: 'Sections', icon: Eye, eyebrow: '07 / PAGE BUILDER', title: 'Choose what clients see', hint: 'Switch gallery sections on or off without changing event permissions.' },
    ];
    const activePanel = panels.find((panel) => panel.id === designPanel) ?? panels[0];

    return (
      <div className="event-cover-editor gallery-designer-layout">
        <section className="event-cover-editor-sidebar gallery-designer-controls">
          <div className="gallery-designer-topbar">
            <div className="gallery-designer-save-copy">
              <span className={'gallery-designer-status' + (designSaved ? ' is-saved' : '')}><i />{designSaved ? 'Saved design' : 'Unsaved changes'}</span>
              <strong>Client gallery designer</strong>
              <small>Customise this event's private client experience.</small>
            </div>
            <button className="btn-primary gallery-designer-save" onClick={() => void saveDesign()} disabled={designSaved}><Check size={14} /> Save</button>
          </div>

          <nav className="gallery-designer-nav" aria-label="Gallery design sections">
            {panels.map((panel) => {
              const Icon = panel.icon;
              return (
                <button type="button" key={panel.id} className={designPanel === panel.id ? 'is-active' : ''} onClick={() => setDesignPanel(panel.id)}>
                  <Icon size={15} /><span>{panel.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="gallery-designer-panel-head">
            <span>{activePanel.eyebrow}</span>
            <strong>{activePanel.title}</strong>
            <p>{activePanel.hint}</p>
          </div>

          <div className="gallery-designer-panel-body">
            {designPanel === 'content' && (
              <>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Cover photograph</strong><small>{photos.length} event photos available</small></div>
                  <EventSelect label="Choose cover image" value={event.coverMediaId ?? ''} onChange={setCover} options={[{ value: '', label: 'Use first event photo' }, ...photos.map((asset) => ({ value: asset.id, label: asset.name }))]} />
                  <small className="event-editor-hint">{photos.length ? "This photograph introduces the client gallery." : 'Upload event photographs before choosing a cover.'}</small>
                </div>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Starting style</strong><small>Pick a direction, then customise it</small></div>
                  <div className="event-theme-grid">
                    {([
                      ['editorial', 'Editorial', 'Quiet, timeless typography'],
                      ['luxury', 'Luxury', 'Deep cinematic contrast'],
                      ['modern', 'Modern', 'Clean and contemporary'],
                      ['minimal', 'Minimal', 'Calm and understated'],
                      ['floral', 'Romantic', 'Soft celebration'],
                    ] as Array<[GalleryDesign['template'], string, string]>).map(([template, label, detail]) => (
                      <button type="button" key={template} className={'event-theme-choice theme-' + template + (designDraft.template === template ? ' is-selected' : '')} onClick={() => updateDesign({ template })}>
                        <span className="event-theme-swatch" /><strong>{label}</strong><small>{detail}</small>{designDraft.template === template && <CheckCircle2 size={14} />}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Cover story</strong><small>Written for this celebration</small></div>
                  <EventField label="Main title" value={designDraft.coverTitle} onChange={(value) => updateDesign({ coverTitle: value })} />
                  <EventField label="Subtitle / eyebrow" value={designDraft.subtitle} onChange={(value) => updateDesign({ subtitle: value })} />
                  <label className="event-field"><span>Welcome message</span><textarea rows={3} value={designDraft.welcomeMessage} onChange={(change) => updateDesign({ welcomeMessage: change.target.value })} /></label>
                  <EventField label="Explore button text" value={designDraft.buttonLabel} onChange={(value) => updateDesign({ buttonLabel: value })} />
                  <label className="event-field gallery-overlay-slider"><span>Image overlay <strong>{designDraft.coverOverlay}%</strong></span><input type="range" min={0} max={85} step={5} value={designDraft.coverOverlay} onChange={(change) => updateDesign({ coverOverlay: Number(change.target.value) })} /></label>
                </div>
              </>
            )}

            {designPanel === 'brand' && (
              <>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Studio identity</strong><small>Brand this delivery with your studio</small></div>
                  <EventToggle icon={Aperture} title="Show studio logo" description="Display the logo uploaded in the Watermark tab." value={designDraft.showLogo} onChange={(value) => updateDesign({ showLogo: value })} />
                  <EventField label="Brand / studio name" value={designDraft.brandName} onChange={(value) => updateDesign({ brandName: value })} />
                  <EventField label="Brand tagline" value={designDraft.brandTagline} onChange={(value) => updateDesign({ brandTagline: value })} />
                  <div className="event-inline-note"><ShieldCheck size={14} /> Upload your transparent PNG/WebP logo in the Watermark tab. The client gallery reuses that Drive-hosted logo.</div>
                </div>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Collection copy</strong><small>The introduction below the cover</small></div>
                  <EventField label="Small eyebrow" value={designDraft.collectionEyebrow} onChange={(value) => updateDesign({ collectionEyebrow: value })} />
                  <EventField label="Section title" value={designDraft.collectionTitle} onChange={(value) => updateDesign({ collectionTitle: value })} />
                  <label className="event-field"><span>Description</span><textarea rows={3} value={designDraft.collectionDescription} onChange={(change) => updateDesign({ collectionDescription: change.target.value })} /></label>
                </div>
                <div className="event-editor-block">
                  <div className="gallery-designer-field-heading"><strong>Footer signature</strong><small>Close the experience with your message</small></div>
                  <EventField label="Footer text" value={designDraft.footerText} onChange={(value) => updateDesign({ footerText: value })} />
                </div>
              </>
            )}

            {designPanel === 'colors' && (
              <div className="event-editor-block">
                <div className="gallery-design-color-grid">
                  {([
                    ['Page background', 'backgroundColor'],
                    ['Card / surface', 'surfaceColor'],
                    ['Main text', 'textColor'],
                    ['Muted text', 'mutedColor'],
                    ['Accent', 'accentColor'],
                    ['Header background', 'headerBackgroundColor'],
                    ['Button background', 'buttonColor'],
                    ['Button text', 'buttonTextColor'],
                  ] as Array<[string, keyof GalleryDesign]>).map(([label, field]) => (
                    <label key={field}><span>{label}</span><input type="color" value={designDraft[field] as string} onChange={(change) => updateDesign({ [field]: change.target.value } as Partial<GalleryDesign>)} /><code>{designDraft[field] as string}</code></label>
                  ))}
                </div>
                <EventSelect label="Background treatment" value={designDraft.backgroundStyle} onChange={(value) => updateDesign({ backgroundStyle: value as GalleryDesign['backgroundStyle'] })} options={[{ value: 'solid', label: 'Solid colour' }, { value: 'paper', label: 'Soft paper texture' }, { value: 'gradient', label: 'Subtle gradient' }]} />
              </div>
            )}

            {designPanel === 'typography' && (
              <div className="event-editor-block">
                <div className="gallery-design-control-grid">
                  <EventSelect label="Heading font" value={designDraft.headingFont} onChange={(value) => updateDesign({ headingFont: value as GalleryDesign['headingFont'] })} options={[{ value: 'cormorant', label: 'Cormorant · Elegant editorial' }, { value: 'playfair', label: 'Playfair · Luxury' }, { value: 'lora', label: 'Lora · Classic' }, { value: 'manrope', label: 'Manrope · Modern' }, { value: 'dm-sans', label: 'DM Sans · Minimal' }, { value: 'montserrat', label: 'Montserrat · Bold' }]} />
                  <EventSelect label="Body font" value={designDraft.bodyFont} onChange={(value) => updateDesign({ bodyFont: value as GalleryDesign['bodyFont'] })} options={[{ value: 'manrope', label: 'Manrope · Balanced' }, { value: 'dm-sans', label: 'DM Sans · Clean' }, { value: 'montserrat', label: 'Montserrat · Structured' }, { value: 'lora', label: 'Lora · Editorial' }, { value: 'cormorant', label: 'Cormorant · Classic' }, { value: 'playfair', label: 'Playfair · Luxury' }]} />
                  <EventSelect label="Typography scale" value={designDraft.fontScale} onChange={(value) => updateDesign({ fontScale: value as GalleryDesign['fontScale'] })} options={[{ value: 'compact', label: 'Compact' }, { value: 'normal', label: 'Balanced' }, { value: 'large', label: 'Expressive' }]} />
                </div>
                <div className="gallery-designer-type-specimen" style={{ fontFamily: designDraft.headingFont === 'cormorant' ? "'Cormorant Garamond', Georgia, serif" : designDraft.headingFont === 'playfair' ? "'Playfair Display', Georgia, serif" : designDraft.headingFont === 'lora' ? "'Lora', Georgia, serif" : designDraft.headingFont === 'dm-sans' ? "'DM Sans', sans-serif" : designDraft.headingFont === 'montserrat' ? "'Montserrat', sans-serif" : "'Manrope', sans-serif" }}>
                  <span>LIVE TYPOGRAPHY SAMPLE</span><strong>{designDraft.coverTitle || event.name}</strong><small>{designDraft.welcomeMessage}</small>
                </div>
              </div>
            )}

            {designPanel === 'layout' && (
              <div className="event-editor-block">
                <div className="gallery-design-control-grid">
                  <EventSelect label="Hero composition" value={designDraft.heroLayout} onChange={(value) => updateDesign({ heroLayout: value as GalleryDesign['heroLayout'] })} options={[{ value: 'cinematic', label: 'Cinematic' }, { value: 'centered', label: 'Centered' }, { value: 'left', label: 'Left aligned' }]} />
                  <EventSelect label="Photo grid columns" value={String(designDraft.gridColumns)} onChange={(value) => updateDesign({ gridColumns: Number(value) as GalleryDesign['gridColumns'] })} options={[{ value: '2', label: '2 columns' }, { value: '3', label: '3 columns' }, { value: '4', label: '4 columns' }]} />
                  <EventSelect label="Photo corners" value={designDraft.photoShape} onChange={(value) => updateDesign({ photoShape: value as GalleryDesign['photoShape'] })} options={[{ value: 'editorial', label: 'Editorial' }, { value: 'rounded', label: 'Rounded' }, { value: 'square', label: 'Square' }]} />
                  <EventSelect label="Section spacing" value={designDraft.sectionSpacing} onChange={(value) => updateDesign({ sectionSpacing: value as GalleryDesign['sectionSpacing'] })} options={[{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }, { value: 'spacious', label: 'Spacious' }]} />
                </div>
              </div>
            )}

            {designPanel === 'components' && (
              <div className="event-editor-block">
                <div className="gallery-design-control-grid">
                  <EventSelect label="Button treatment" value={designDraft.buttonStyle} onChange={(value) => updateDesign({ buttonStyle: value as GalleryDesign['buttonStyle'] })} options={[{ value: 'solid', label: 'Solid' }, { value: 'outline', label: 'Outline' }, { value: 'soft', label: 'Soft fill' }]} />
                  <EventSelect label="Button corners" value={designDraft.buttonShape} onChange={(value) => updateDesign({ buttonShape: value as GalleryDesign['buttonShape'] })} options={[{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'pill', label: 'Pill' }]} />
                  <EventSelect label="Card shadow" value={designDraft.shadowStyle} onChange={(value) => updateDesign({ shadowStyle: value as GalleryDesign['shadowStyle'] })} options={[{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'deep', label: 'Deep' }]} />
                </div>
                <div className="gallery-design-component-sample">
                  <span>BUTTON PREVIEW</span><b>{designDraft.buttonLabel}</b><small>Card shadow · {designDraft.shadowStyle} / Corners · {designDraft.buttonShape}</small>
                </div>
              </div>
            )}

            {designPanel === 'sections' && (
              <div className="event-editor-block gallery-design-section-toggles">
                <EventToggle icon={Aperture} title="Header & brand" description="Show the gallery header and studio identity." value={designDraft.showHeader} onChange={(value) => updateDesign({ showHeader: value })} />
                <EventToggle icon={Images} title="Collection introduction" description="Show the section heading and descriptive copy." value={designDraft.showCollectionIntro} onChange={(value) => updateDesign({ showCollectionIntro: value })} />
                <EventToggle icon={Eye} title="Photo statistics" description="Show photo, favourites and selection counts." value={designDraft.showStats} onChange={(value) => updateDesign({ showStats: value })} />
                <EventToggle icon={SlidersHorizontal} title="Collection filters" description="Show folders, favourites and selection filters." value={designDraft.showFilters} onChange={(value) => updateDesign({ showFilters: value })} />
                <EventToggle icon={CheckCircle2} title="Selection summary" description="Show the client selection callout below the gallery." value={designDraft.showSelectionPanel} onChange={(value) => updateDesign({ showSelectionPanel: value })} />
                <EventToggle icon={ArrowRight} title="Hero explore button" description="Show a call to action that scrolls to the photographs." value={designDraft.showCoverButton} onChange={(value) => updateDesign({ showCoverButton: value })} />
                <EventToggle icon={CalendarDays} title="Event date" description="Display the date on the cover." value={designDraft.showDate} onChange={(value) => updateDesign({ showDate: value })} />
                <EventToggle icon={Users} title="Venue" description="Display the venue on the cover." value={designDraft.showVenue} onChange={(value) => updateDesign({ showVenue: value })} />
                <EventToggle icon={ShieldCheck} title="Footer" description="Show your closing brand message." value={designDraft.showFooter} onChange={(value) => updateDesign({ showFooter: value })} />
                <EventToggle icon={Sparkles} title="CatEye discovery link" description="Show the guest selfie-search link when it is enabled." value={designDraft.showCatEyeLink} onChange={(value) => updateDesign({ showCatEyeLink: value })} />
              </div>
            )}
          </div>
        </section>

        <div className="event-cover-editor-preview">
          <CoverPreview design={designDraft} event={event} cover={cover} photos={photos} favouriteCount={shortlisted.length} selectedCount={finalSelection.length} />
          <div className="event-cover-preview-caption">Real event media is shown in this preview. Changes update instantly; Save publishes the design to this event's client link.</div>
        </div>
      </div>
    );
  };

  const renderFace = () => (
    <div className="event-tab-layout">
      <section className="event-tab-main">
        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>CatEye AI — Event Face Search</strong><small>Build a searchable face index for this event only.</small></div><span className="event-tab-status"><ScanFace size={14} /> Private cloud index</span></div>
          <div className="event-config-body">
            <div className="event-workspace-metrics">
              <EventMetric icon={Images} label="Event photos" value={photos.length} />
              <EventMetric icon={ScanFace} label="Indexed photos" value={indexedPhotos.length} tone="violet" />
              <EventMetric icon={UserRound} label="Detected faces" value={indexedPhotos.reduce((total, asset) => total + asset.faceDescriptors.length, 0)} tone="blue" />
            </div>
            <div className="event-inline-note"><ShieldCheck size={14} /> CatEye AI is event-scoped. Guest notice and consent must be confirmed before indexing, and guests must opt in before selfie search.</div>
            <button className="btn-primary" onClick={() => onOpenCatEye(event.id)}><ScanFace size={15} /> Open CatEye AI for this event <ArrowRight size={14} /></button>
          </div>
        </div>
        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Guest Face Search Link</strong><small>Guests can only use CatEye when a secure Guest Discovery link is active.</small></div><span className={'event-tab-status ' + (faceSearchLinkReady ? 'is-ready' : 'is-pending')}>{faceSearchLinkReady ? 'Enabled' : 'Not enabled'}</span></div>
          <div className="event-config-body">
            <div className="event-inline-note">
              <ShieldCheck size={14} />
              {faceSearchLinkReady
                ? 'The Guest Discovery link is active. Guests still need to register and explicitly accept the selfie-search notice.'
                : 'Face Search is not available on the guest link yet. Create or re-enable the Guest Discovery link before guests can use selfie search.'}
            </div>
            <button className="btn-primary" onClick={() => setTab('sharing')}>
              <QrCode size={15} /> {faceSearchLinkReady ? 'Manage Guest Discovery link' : 'Create / enable Guest Discovery link'} <ArrowRight size={14} />
            </button>
          </div>
        </div>
        <div className="event-config-card">
          <div className="event-config-heading"><div><strong>Face Index Checklist</strong><small>Only cloud-synced event photos are counted as ready for Guest Search.</small></div></div>
          <div className="event-checklist">
            <div><CheckCircle2 size={16} className={photos.length ? 'check-good' : ''} /><span>Event photos uploaded</span><b>{photos.length ? photos.length + ' photos' : 'Missing'}</b></div>
            <div><CheckCircle2 size={16} className={settings.published ? 'check-good' : ''} /><span>Event published</span><b>{settings.published ? 'Ready' : 'Draft'}</b></div>
            <div><CheckCircle2 size={16} className={faceSearchLinkReady ? 'check-good' : ''} /><span>Guest Discovery link</span><b>{faceSearchLinkReady ? 'Active' : 'Create link'}</b></div>
            <div><CheckCircle2 size={16} className={indexedPhotos.length === photos.length && photos.length ? 'check-good' : ''} /><span>Photos synced to face index</span><b>{photos.length ? indexedPhotos.length + '/' + photos.length : 'No photos'}</b></div>
            <div><CheckCircle2 size={16} className={indexedPhotos.reduce((total, asset) => total + asset.faceDescriptors.length, 0) > 0 ? 'check-good' : ''} /><span>Face descriptors available</span><b>{indexedPhotos.reduce((total, asset) => total + asset.faceDescriptors.length, 0)}</b></div>
          </div>
          <div className="event-inline-note"><Info size={14} /> Photos without detectable faces can still be successfully scanned; only photos with detected faces add searchable descriptors.</div>
        </div>
      </section>
      <aside className="event-tab-side">
        <div className="event-side-card"><div className="eyebrow">PRIVACY</div><h3>Consent first</h3><p>Use face search only when guests have received notice and agreed. Guest selfie files stay in the browser; only a transient descriptor is used for event-scoped matching. Results are candidates and need human review.</p><button className="event-side-action" onClick={() => onOpenCatEye(event.id)}>Review index <ArrowRight size={13} /></button></div>
      </aside>
    </div>
  );

  const renderVideos = () => (
    <div className="event-tab-stack">
      <div className="event-workspace-metrics">
        <EventMetric icon={Video} label="Total videos" value={videos.length} tone="violet" />
        <EventMetric icon={HardDrive} label="Video storage" value={formatBytes(videos.reduce((sum, asset) => sum + asset.size, 0))} tone="blue" />
      </div>
      <div className="event-module-header">
        <div><strong>Event Films & Highlights</strong><small>Upload trailers, reels, teaser films and final edits.</small></div>
        <label className="btn-primary event-upload-button" htmlFor="event-video-upload"><Upload size={14} /> Add videos<input id="event-video-upload" type="file" multiple accept="video/mp4,video/webm,video/quicktime" onChange={handleUpload} /></label>
      </div>
      {videos.length ? <div className="event-video-list">{videos.map((asset) => <div className="event-video-row" key={asset.id}><span className="event-video-icon"><FileVideo size={19} /></span><div><strong>{asset.name}</strong><small>{formatBytes(asset.size)} · Added {formatDate(asset.createdAt.slice(0,10))}</small></div><button className="btn-outline" onClick={() => onOpenPhoto(asset)}><Eye size={13} /> Preview</button><button className="mini-icon-btn mini-danger" onClick={() => onDeleteMedia(asset)}><Trash2 size={13} /></button></div>)}</div> : <div className="event-module-empty"><span><Video size={25} /></span><strong>No videos in this event yet.</strong><small>Add your cinematic trailer, reels or final event film.</small></div>}
      <div className="event-module-foot"><Info size={14} /> Original videos remain in Google Drive. Still-frame thumbnails are requested directly through the private Drive proxy; playable video streaming is not enabled yet.</div>
    </div>
  );

  const renderSelections = () => (
    <div className="event-tab-stack">
      <div className="event-workspace-metrics">
        <EventMetric icon={Heart} label="Client shortlist" value={shortlisted.length} tone="violet" />
        <EventMetric icon={CheckCircle2} label="Final selections" value={finalSelection.length} tone="green" />
        <EventMetric icon={Users} label="Guest favourites" value={guestFavourites.length} tone="orange" />
        <EventMetric icon={SlidersHorizontal} label="Selection limit" value={settings.maxPhotoSelection || 'Unlimited'} tone="blue" />
      </div>

      <section className="event-config-card event-final-delivery-card">
        <div className="event-config-heading">
          <div>
            <strong>Final album delivery</strong>
            <small>Shortlist → final selection → lock → download exact original files for album design.</small>
          </div>
          <span className={'event-tab-status ' + (settings.selectionPhase === 'locked' ? 'is-ready' : 'is-pending')}>
            {settings.selectionPhase === 'locked' ? 'LOCKED' : settings.selectionPhase === 'final' ? 'FINAL OPEN' : 'SHORTLIST'}
          </span>
        </div>
        <div className="event-config-body">
          <div className="event-selection-stage-track" aria-label="Selection workflow progress">
            <span className={settings.selectionPhase !== 'shortlist' ? 'is-complete' : 'is-current'}><b>01</b> Shortlist</span>
            <i />
            <span className={settings.selectionPhase === 'final' ? 'is-current' : settings.selectionPhase === 'locked' ? 'is-complete' : ''}><b>02</b> Final picks</span>
            <i />
            <span className={settings.selectionPhase === 'locked' ? 'is-complete is-current' : ''}><b>03</b> Locked</span>
          </div>
          <div className="event-selection-export-summary">
            <div><strong>{finalSelection.length}</strong><span>APPROVED ORIGINALS</span></div>
            <p>
              {settings.selectionPhase === 'shortlist'
                ? 'Review client favourites, then open the final-selection stage.'
                : settings.selectionPhase === 'final'
                  ? 'The client can still add or remove final picks. Lock the selection when approval is complete.'
                  : selectionDelivery
                    ? 'The original photos are copied to a separate Drive folder and shared with ' + selectionDelivery.designerEmail + '.'
                    : 'These picks are locked. FRAMVIX will create a clean Drive delivery folder and share it with your album designer.'}
            </p>
          </div>
          <div className="event-selection-export-actions">
            {settings.selectionPhase === 'shortlist' ? (
              <button className="btn-primary" onClick={() => updateSelectionPhase('final')}>
                <CheckCircle2 size={14} /> Open final selection
              </button>
            ) : settings.selectionPhase === 'final' ? (
              <button className="btn-primary" onClick={() => {
                if (finalSelection.length === 0) {
                  window.alert('There are no final photos yet. Wait for the client to select photos or promote shortlist picks first.');
                  return;
                }
                if (window.confirm('Lock ' + finalSelection.length + ' final photo(s)? The client will no longer be able to change their picks.')) {
                  updateSelectionPhase('locked');
                }
              }} disabled={finalSelection.length === 0}>
                <Lock size={14} /> Lock {finalSelection.length} final photo(s)
              </button>
            ) : (
              <button className="btn-outline" onClick={() => {
                if (window.confirm('Reopen final selection? The client will be able to change their picks again.')) updateSelectionPhase('final');
              }}>
                <CheckCircle2 size={14} /> Reopen for changes
              </button>
            )}
            <button
              className="btn-primary event-selection-drive-handoff"
              disabled={settings.selectionPhase !== 'locked' || finalSelection.length === 0 || selectionDeliveryBusy}
              onClick={() => {
                if (selectionDelivery?.folderUrl) window.open(selectionDelivery.folderUrl, '_blank', 'noopener,noreferrer');
                else void runSelectionDelivery();
              }}
            >
              <HardDrive size={14} />
              {selectionDeliveryBusy
                ? 'Creating Drive folder…'
                : selectionDelivery?.folderUrl
                  ? 'Open Drive handoff folder'
                  : 'Create / retry Drive handoff'}
            </button>
            <button
              className="btn-outline event-selection-original-export"
              disabled={settings.selectionPhase !== 'locked' || finalSelection.length === 0 || selectionExporting}
              onClick={async () => {
                setSelectionExporting(true);
                setSelectionExportProgress({ completed: 0, total: finalSelection.length, filename: '' });
                try {
                  await onExportSelected(event, finalSelection, (completed, total, filename) => {
                    setSelectionExportProgress({ completed, total, filename });
                  });
                } finally {
                  setSelectionExporting(false);
                }
              }}
            >
              <Download size={14} />
              {selectionExporting
                ? 'Preparing ' + selectionExportProgress.completed + '/' + selectionExportProgress.total
                : 'Download ZIP (' + finalSelection.length + ')'}
            </button>
          </div>
          {selectionDeliveryBusy && <div className="event-selection-export-progress" role="status"><div><span style={{ width: '100%' }} /></div><small>Copying original Drive files, sharing the folder and sending the Google Drive notification…</small></div>}
          {selectionDelivery && <div className="event-inline-note event-selection-delivery-ready"><ShieldCheck size={14} /> {selectionDelivery.fileCount} original photo(s) shared with {selectionDelivery.designerEmail}. {selectionDelivery.notificationSent ? 'Google Drive sent a sharing notification.' : 'The designer already had access to the folder.'} <a href={selectionDelivery.folderUrl} target="_blank" rel="noreferrer">Open delivery folder</a></div>}
          {selectionDeliveryError && <div className="event-inline-note event-selection-delivery-error" role="alert"><CircleAlert size={14} /> {selectionDeliveryError} Use “Create / retry Drive handoff” after fixing the issue.</div>}
          {selectionExporting && (
            <div className="event-selection-export-progress" role="status">
              <div><span style={{ width: (selectionExportProgress.total ? selectionExportProgress.completed / selectionExportProgress.total * 100 : 0) + '%' }} /></div>
              <small>{selectionExportProgress.filename ? 'Fetched original: ' + selectionExportProgress.filename : 'Preparing original files…'}</small>
            </div>
          )}
          <div className="event-inline-note"><ShieldCheck size={14} /> The album ZIP contains original Google Drive files. It does not apply watermarks, resize or recompress photographs; the source files in Drive remain untouched.</div>
        </div>
      </section>

      <div className="event-selection-header">
        <div><div className="eyebrow">CLIENT PROOFING</div><strong>Shortlist and approved photographs</strong><small>Client favourites and final picks are read from the secure cloud selection records, not local browser metadata.</small></div>
        <EventSelect
          label="Selection workflow"
          value={settings.selectionPhase}
          onChange={(value) => {
            const phase = value as SelectionPhase;
            if (phase === 'locked' && settings.selectionPhase === 'shortlist') {
              updateSelectionPhase('final');
              return;
            }
            updateSelectionPhase(phase);
          }}
          options={[
            { value: 'shortlist', label: 'Shortlisting' },
            { value: 'final', label: 'Final selection open' },
            { value: 'locked', label: 'Locked / submitted' },
          ]}
        />
      </div>
      <div className="event-mini-tabs">
        <button className={selectionView === 'shortlist' ? 'is-active' : ''} onClick={() => setSelectionView('shortlist')}>Shortlist ({shortlisted.length})</button>
        <button className={selectionView === 'final' ? 'is-active' : ''} onClick={() => setSelectionView('final')}>Final selection ({finalSelection.length})</button>
      </div>
      {selectionView === 'shortlist' ? (
        shortlisted.length ? (
          <div className="event-selection-list">
            {shortlisted.map((asset) => (
              <SelectionRow
                key={asset.id}
                asset={asset}
                label="Shortlisted"
                onOpen={() => onOpenPhoto(asset)}
                onAction={() => onUpdateSelection(event.id, asset.id, !asset.clientSelected)}
                actionLabel={asset.clientSelected ? 'Remove final' : 'Move to final'}
                disabled={settings.selectionPhase !== 'final'}
              />
            ))}
          </div>
        ) : (
          <div className="event-module-empty"><span><Heart size={25} /></span><strong>No client favourites yet.</strong><small>Client favourites will appear here when a client uses the secure gallery link.</small></div>
        )
      ) : (
        finalSelection.length ? (
          <div className="event-selection-list">
            {finalSelection.map((asset) => (
              <SelectionRow
                key={asset.id}
                asset={asset}
                label="Final choice"
                onOpen={() => onOpenPhoto(asset)}
                onAction={() => onUpdateSelection(event.id, asset.id, false)}
                actionLabel="Remove from final"
                disabled={settings.selectionPhase === 'locked'}
              />
            ))}
          </div>
        ) : (
          <div className="event-module-empty"><span><CheckCircle2 size={25} /></span><strong>No final photos selected yet.</strong><small>Client-approved choices will appear here. Promote shortlist picks when the final stage is open.</small></div>
        )
      )}
      <section className="event-config-card">
        <div className="event-config-heading"><div><strong>Guest CatEye favourites</strong><small>Photos guests favourited from their recent event-specific selfie matches.</small></div><span className="share-asset-count">{guestFavourites.length} photos</span></div>
        {guestFavourites.length ? (
          <div className="event-selection-list">
            {guestFavourites.map((asset) => <SelectionRow key={asset.id} asset={asset} label="Guest favourite" onOpen={() => onOpenPhoto(asset)} onAction={() => onOpenPhoto(asset)} actionLabel="View photo" />)}
          </div>
        ) : (
          <div className="event-module-empty compact"><span><Heart size={22} /></span><strong>No guest favourites yet.</strong><small>Guest favourites will appear here when attendees save their CatEye matches.</small></div>
        )}
      </section>
      <div className="event-selection-footer">
        <span><ShieldCheck size={14} />{settings.selectionPhase === 'locked' ? 'Client selections are locked.' : settings.selectionPhase === 'final' ? 'Final selections remain editable until locked.' : 'Open final selection before you lock client picks.'}</span>
        {settings.selectionPhase === 'final' && (
          <button className="btn-primary" disabled={finalSelection.length === 0} onClick={() => {
            if (window.confirm('Lock ' + finalSelection.length + ' final photo(s)?')) updateSelectionPhase('locked');
          }}><Lock size={14} /> Lock final selection</button>
        )}
      </div>
    </div>
  );

  const renderAnalytics = () => {
    const activity = event.activityLog ?? [];
    const downloads = event.downloadCount ?? 0;
    const views = event.galleryViews ?? 0;
    const searches = event.guestSearches ?? 0;
    return (
      <div className="event-tab-stack">
        <div className="event-workspace-metrics analytics-grid">
          <EventMetric icon={Eye} label="Gallery views" value={views} tone="blue" />
          <EventMetric icon={Users} label="Registered guests" value={guests.length} tone="green" />
          <EventMetric icon={Download} label="Downloads" value={downloads} tone="violet" />
          <EventMetric icon={ScanFace} label="AI searches" value={searches} />
        </div>
        <div className="event-analytics-columns">
          <section className="event-config-card">
            <div className="event-config-heading"><div><strong>Event performance</strong><small>Metrics recorded by the secure gallery backend.</small></div></div>
            <div className="event-config-body">
              <div className="event-side-stat"><span>Total media</span><strong>{assets.length}</strong></div>
              <div className="event-side-stat"><span>Client shortlist</span><strong>{shortlisted.length}</strong></div>
              <div className="event-side-stat"><span>Final selections</span><strong>{finalSelection.length}</strong></div>
              <div className="event-side-stat"><span>Indexed photos</span><strong>{indexedPhotos.length}/{photos.length}</strong></div>
              <div className="event-side-stat"><span>Storage used</span><strong>{formatBytes(assets.reduce((sum, asset) => sum + asset.size, 0))}</strong></div>
            </div>
          </section>
          <section className="event-config-card">
            <div className="event-config-heading"><div><strong>Recent activity</strong><small>Latest studio-side event changes.</small></div></div>
            {activity.length ? <div className="event-activity-list">{activity.slice(0, 15).map((item) => <div key={item.id}><span className="event-activity-dot" /><div><strong>{item.action}</strong><small>{item.details}</small><em>{new Date(item.createdAt).toLocaleString('en-IN')}</em></div></div>)}</div> : <div className="event-module-empty compact"><span><Activity size={22} /></span><strong>No activity recorded yet.</strong><small>Changes to event settings, guests and folders will appear here.</small></div>}
          </section>
        </div>
        <div className="event-module-foot"><Info size={14} /> Client/guest gallery opens and permitted downloads are recorded by the Lens backend. Face-search matches and selections remain event-scoped.</div>
      </div>
    );
  };

  const tabContent: Record<EventTab, () => ReactNode> = {
    settings: renderSettings,
    photos: renderPhotos,
    access: renderAccess,
    cover: renderCover,
    face: renderFace,
    videos: renderVideos,
    selections: renderSelections,
    sharing: () => <ShareAccessPanel event={event} media={assets} onSave={onUpdate} />,
    analytics: renderAnalytics,
    watermark: renderWatermark,
    drive: renderDrive,
  };

  return (
    <div className="event-studio-workspace">
      <button className="back-link" onClick={() => navigate('/events')}><ArrowLeft size={14} /> Back to events</button>
      <header className="event-studio-header">
        <div className="event-studio-avatar">{(event.clientName || event.name).slice(0,2).toUpperCase()}</div>
        <div className="event-studio-title">
          <div><h1>{event.name}</h1><span className={'event-studio-status status-' + event.status}>{event.status.toUpperCase()}</span></div>
          <p>Event ID: {event.id.slice(-6).toUpperCase()} <i /> Shoot date: {formatDate(event.date)}</p>
        </div>
        <div className="event-studio-header-actions">
          <button className="btn-primary" onClick={() => setTab('sharing')}><QrCode size={14} /> Share QR & Links</button>
          <button className="btn-outline" onClick={() => setTab('selections')}><CheckCircle2 size={14} /> Get Selection</button>
          <button className="btn-outline" disabled={!assets.length} onClick={() => onExport(event)}><Download size={13} /> Export ZIP</button>
          <button className="icon-btn" onClick={() => onEdit(event)} aria-label="Edit event"><Pencil size={15} /></button>
          <button className="icon-btn event-delete-top" onClick={() => onDeleteEvent(event)} aria-label="Delete event"><Trash2 size={15} /></button>
        </div>
      </header>
      <nav className="event-studio-tabs" aria-label="Event workspace sections">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}><Icon size={15} />{label}{id === 'selections' && finalSelection.length > 0 && <b>{finalSelection.length}</b>}</button>)}
      </nav>
      <div className="event-studio-content">
        {tabContent[tab]()}
      </div>
    </div>
  );
}

function SelectionRow({ asset, label, onOpen, onAction, actionLabel, disabled = false }: { asset: MediaAsset; label: string; onOpen: () => void; onAction: () => void | Promise<void>; actionLabel: string; disabled?: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  return (
    <div className="event-selection-row">
      <button className="event-selection-thumb" onClick={onOpen}>
        {asset.driveFileId && asset.driveOwnerId
          ? <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId} eventId={asset.eventId} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
          : url && <img src={url} alt={asset.name} />}
      </button>
      <div><strong>{asset.name}</strong><small>{label} · {formatBytes(asset.size)}</small></div>
      <button
        className="btn-outline"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          try { await onAction(); } catch { /* The parent action reports a user-facing error. */ } finally { setBusy(false); }
        }}
      >{busy ? 'Saving…' : actionLabel}</button>
    </div>
  );
}
