import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowRight,
  Aperture,
  ExternalLink,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Images,
  LockKeyhole,
  Play,
  ShieldCheck,
  Sparkles,
  X,
  Folder,
} from 'lucide-react';
import type { GalleryDesign, LensEvent, MediaAsset, WatermarkSettings } from '../lib/types';
import { DEFAULT_EVENT_SETTINGS, DEFAULT_GALLERY_DESIGN, DEFAULT_WATERMARK_SETTINGS, normalizeGalleryDesign, formatBytes, formatDate } from '../lib/types';
import DriveMediaImage from '../components/DriveMediaImage';
import { getWatermarkOverlayStyle } from '../lib/watermark-style';
import InstagramFollowGate from '../components/InstagramFollowGate';
import { createDeliveryBlob, fetchDriveMediaBlob, triggerBlobDownload } from '../lib/drive-delivery';
import './ClientGalleryPage.css';
import './ClientGalleryCustomization.css';
import { supabase } from '../lib/supabase';

const BRAND_LOGO = 'https://raw.githubusercontent.com/framvixstudio/Framvix/main/public/brand/framvix-logo-horizontal.png';

type Props = {
  events: LensEvent[];
  media: MediaAsset[];
  onFavorite: (asset: MediaAsset) => Promise<void>;
  onSelect: (asset: MediaAsset) => Promise<void>;
  onView: (eventId: string) => Promise<void>;
  onDownload: (eventId: string) => Promise<void>;
};

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
}

function galleryDesignStyle(design: GalleryDesign): CSSProperties {
  return {
    '--gallery-bg': '#0b0d10',
    '--gallery-surface': '#15181d',
    '--gallery-text': '#f3eee6',
    '--gallery-muted': '#a29a90',
    '--gallery-accent': '#d3a66e',
    '--gallery-header-bg': '#101317',
    '--gallery-button-bg': '#d3a66e',
    '--gallery-button-text': '#17130f',
    '--gallery-heading-font': ({
      cormorant: "'Cormorant Garamond', Georgia, serif",
      playfair: "'Playfair Display', Georgia, serif",
      lora: "'Lora', Georgia, serif",
      manrope: "'Manrope', Arial, sans-serif",
      'dm-sans': "'DM Sans', Arial, sans-serif",
      montserrat: "'Montserrat', Arial, sans-serif",
    } as Record<GalleryDesign['headingFont'], string>)[design.headingFont],
    '--gallery-body-font': ({
      cormorant: "'Cormorant Garamond', Georgia, serif",
      playfair: "'Playfair Display', Georgia, serif",
      lora: "'Lora', Georgia, serif",
      manrope: "'Manrope', Arial, sans-serif",
      'dm-sans': "'DM Sans', Arial, sans-serif",
      montserrat: "'Montserrat', Arial, sans-serif",
    } as Record<GalleryDesign['bodyFont'], string>)[design.bodyFont],
    '--gallery-grid-columns': design.gridColumns,
    '--gallery-mobile-columns': design.gridColumns > 2 ? 2 : design.gridColumns,
    '--gallery-section-gap': design.sectionSpacing === 'compact' ? '18px' : design.sectionSpacing === 'spacious' ? '48px' : '32px',
  } as CSSProperties;
}

function galleryDesignClasses(design: GalleryDesign) {
  return [
    'client-gallery-shell',
    'client-portal-dark',
    'client-theme-' + design.template,
    'client-shape-' + design.photoShape,
    'client-background-' + design.backgroundStyle,
    'client-shadow-' + design.shadowStyle,
    'client-button-' + design.buttonStyle,
    'client-button-shape-' + design.buttonShape,
    'client-font-' + design.fontScale,
    'client-hero-' + design.heroLayout,
    'client-spacing-' + design.sectionSpacing,
  ].join(' ');
}

function GalleryMedia({ asset, onClick, token }: { asset: MediaAsset; onClick: () => void; token: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  const isVideo = asset.mimeType.startsWith('video/');
  return (
    <button className="client-photo-card" onClick={onClick} title={asset.name}>
      {asset.driveFileId
        ? <DriveMediaImage token={token} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
        : url && (isVideo ? <video src={url} preload="metadata" muted /> : <img src={url} alt={asset.name} loading="lazy" />)}
      {isVideo && <span className="client-video-tag"><Play size={12} fill="currentColor" /> FILM</span>}
      <span className="client-photo-overlay"><span>View moment <ArrowRight size={13} /></span></span>
    </button>
  );
}

function ViewerMedia({ asset, token }: { asset: MediaAsset; token: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  return (
    <div className="client-viewer-media-inner">
      {asset.driveFileId
        ? <DriveMediaImage token={token} mediaAssetId={asset.id} variant="preview" alt={asset.name} loading="eager" />
        : asset.mimeType.startsWith('video/') ? <video src={url} controls autoPlay playsInline /> : url && <img src={url} alt={asset.name} />}
    </div>
  );
}


type CloudGalleryResponse = {
  event: {
    id: string;
    slug: string;
    title: string;
    cover_media_id?: string | null;
    event_type?: string | null;
    event_date?: string | null;
    venue?: string | null;
    client_name?: string | null;
    welcome_message?: string | null;
    instagram_follow_required?: boolean;
    instagram_profile_url?: string | null;
    screenshot_watermark?: boolean;
    client_downloads_enabled?: boolean;
    download_mode?: string;
    max_photo_selection?: number;
    selection_deadline?: string | null;
    selection_phase?: string;
    gallery_design?: Record<string, unknown> | null;
    watermark?: Partial<WatermarkSettings> | null;
  };
  access_type: 'client';
  permissions?: { download_allowed?: boolean; screenshot_watermark?: boolean };
  folders: Array<{ id: string; name: string; color: string; sort_order: number }>;
  media: Array<{
    id: string;
    name: string;
    mime_type: string;
    media_type: 'photo' | 'video';
    folder_id: string | null;
    width: number | null;
    height: number | null;
    sort_order: number;
    uploaded_at: string;
    client_selected?: boolean;
    client_favorited?: boolean;
  }>;
  drive_only_media_count?: number;
  truncated?: boolean;
};

function CloudClientGallery({
  gallery,
  token,
  passwordSession,
  onRefresh,
}: {
  gallery: CloudGalleryResponse;
  token: string;
  passwordSession?: string;
  onRefresh: () => void;
}) {
  const [folderFilter, setFolderFilter] = useState('all');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'selected'>('all');
  const [mediaItems, setMediaItems] = useState(gallery.media);
  const [activePhoto, setActivePhoto] = useState<CloudGalleryResponse['media'][number] | null>(null);
  const [busyPhoto, setBusyPhoto] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectionDeckIndex, setSelectionDeckIndex] = useState(0);
  const [selectionDragX, setSelectionDragX] = useState(0);
  const [selectionViewerPhoto, setSelectionViewerPhoto] = useState<CloudGalleryResponse['media'][number] | null>(null);
  const selectionPointerRef = useRef<{ pointerId: number; startX: number } | null>(null);
  const suppressNextDeckClickRef = useRef(false);
  const clientInstagramStorageKey = 'framvix-lens:instagram-confirmed:client:' + token;
  const [instagramConfirmed, setInstagramConfirmed] = useState(() => {
    try {
      return localStorage.getItem(clientInstagramStorageKey) === '1' || sessionStorage.getItem(clientInstagramStorageKey) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      if (localStorage.getItem(clientInstagramStorageKey) === '1' || sessionStorage.getItem(clientInstagramStorageKey) === '1') {
        setInstagramConfirmed(true);
      }
    } catch {
      // Keep the in-memory confirmation state when browser storage is unavailable.
    }
  }, [clientInstagramStorageKey]);
  const savedDesign = gallery.event.gallery_design ?? {};
  const design = normalizeGalleryDesign({
    ...savedDesign,
    coverTitle: typeof savedDesign.coverTitle === 'string' && savedDesign.coverTitle ? savedDesign.coverTitle : (gallery.event.client_name || gallery.event.title),
    welcomeMessage: typeof savedDesign.welcomeMessage === 'string' && savedDesign.welcomeMessage ? savedDesign.welcomeMessage : (gallery.event.welcome_message || DEFAULT_GALLERY_DESIGN.welcomeMessage),
  });
  const cover = (gallery.event.cover_media_id && mediaItems.find((asset) => asset.id === gallery.event.cover_media_id)) || mediaItems.find((asset) => asset.media_type === 'photo');
  const photos = useMemo(() => mediaItems.filter((asset) => asset.media_type === 'photo'), [mediaItems]);
  const coverFallbackMediaAssetIds = useMemo(() => photos.filter((asset) => asset.id !== cover?.id).slice(0, 6).map((asset) => asset.id), [photos, cover?.id]);
  const favorites = photos.filter((asset) => Boolean(asset.client_favorited));
  const selected = photos.filter((asset) => Boolean(asset.client_selected));
  const filtered = filter === 'favorites'
    ? favorites
    : filter === 'selected'
      ? selected
      : photos;
  const visible = folderFilter === 'all'
    ? filtered
    : filtered.filter((asset) => asset.folder_id === folderFilter);
  const storedWatermarkSettings: WatermarkSettings = { ...DEFAULT_WATERMARK_SETTINGS, ...gallery.event.watermark };
  const watermarkSettings: WatermarkSettings = {
    ...storedWatermarkSettings,
    enabled: Boolean(storedWatermarkSettings.enabled && storedWatermarkSettings.logoDriveFileId),
  };
  const showWatermark = Boolean((watermarkSettings.enabled || gallery.event.screenshot_watermark || gallery.permissions?.screenshot_watermark) && watermarkSettings.logoDriveFileId);
  const designStyle = galleryDesignStyle(design);
  useEffect(() => {
    if (!supabase) return;
    void supabase.functions.invoke('gallery-access-drive', {
      body: { action: 'record-client-activity', token, activity: 'gallery_view', ...(passwordSession ? { password_session: passwordSession } : {}) },
    });
  }, [token, passwordSession]);

  const coverTitle = design.coverTitle;
  const welcome = design.welcomeMessage;
  const selectionPhase = gallery.event.selection_phase ?? 'shortlist';
  const selectionDeadline = gallery.event.selection_deadline ? new Date(gallery.event.selection_deadline).getTime() : null;
  const selectionExpired = Boolean(selectionDeadline && selectionDeadline < Date.now());
  const selectionOpen = selectionPhase === 'final' && !selectionExpired;
  const swipeModeOpen = selectionPhase !== 'locked' && !(selectionPhase === 'final' && selectionExpired);
  const swipeAction: 'favorite' | 'selection' = selectionPhase === 'final' ? 'selection' : 'favorite';
  const swipeCount = swipeAction === 'selection' ? selected.length : favorites.length;
  const maxSelections = Number(gallery.event.max_photo_selection ?? 0);
  const canDownload = Boolean((gallery.permissions?.download_allowed ?? gallery.event.client_downloads_enabled) && gallery.event.download_mode !== 'disabled' && gallery.event.download_mode !== 'paid');
  const activePhotoIndex = activePhoto ? photos.findIndex((asset) => asset.id === activePhoto.id) : -1;
  const canMoveViewer = photos.length > 1;
  const navigateActivePhoto = useCallback((direction: -1 | 1) => {
    if (activePhotoIndex < 0) return;
    const nextIndex = Math.min(photos.length - 1, Math.max(0, activePhotoIndex + direction));
    if (nextIndex !== activePhotoIndex) setActivePhoto(photos[nextIndex]);
  }, [activePhotoIndex, photos]);
  const selectionDeckPhoto = photos[Math.min(selectionDeckIndex, Math.max(0, photos.length - 1))] ?? null;
  const decideSelectionDeck = async (select: boolean) => {
    if (!selectionDeckPhoto || busyPhoto) return;
    const alreadyChosen = swipeAction === 'selection'
      ? Boolean(selectionDeckPhoto.client_selected)
      : Boolean(selectionDeckPhoto.client_favorited);
    if (select && !alreadyChosen) {
      if (!swipeModeOpen) {
        setActionError(selectionPhase === 'locked'
          ? 'The studio has locked client photo selections.'
          : 'The final selection deadline has passed.');
        return;
      }
      if (swipeAction === 'selection' && maxSelections > 0 && selected.length >= maxSelections) {
        setActionError('You have reached the maximum of ' + maxSelections + ' final selections.');
        return;
      }
      const saved = await updatePhotoAction(selectionDeckPhoto, swipeAction, true);
      if (!saved) return;
    }
    setSelectionDeckIndex((index) => Math.min(index + 1, photos.length));
    setSelectionDragX(0);
  };
  const handleDeckPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Shortlist is the default phase; allow the swipe deck in both shortlist and final phases.
    // The previous selectionOpen-only guard accidentally disabled Tinder gestures during shortlist.
    if (!swipeModeOpen || !selectionDeckPhoto || busyPhoto) return;
    selectionPointerRef.current = { pointerId: event.pointerId, startX: event.clientX };
    suppressNextDeckClickRef.current = false;
    setSelectionDragX(0);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handleDeckPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = selectionPointerRef.current;
    if (pointer?.pointerId === event.pointerId) {
      setSelectionDragX(Math.max(-150, Math.min(150, event.clientX - pointer.startX)));
    }
  };
  const handleDeckPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = selectionPointerRef.current;
    if (pointer?.pointerId !== event.pointerId) return;
    const delta = event.clientX - pointer.startX;
    selectionPointerRef.current = null;
    if (Math.abs(delta) > 14) {
      suppressNextDeckClickRef.current = true;
      window.setTimeout(() => { suppressNextDeckClickRef.current = false; }, 0);
    }
    if (delta > 85) void decideSelectionDeck(true);
    else if (delta < -85) void decideSelectionDeck(false);
    else setSelectionDragX(0);
  };
  useEffect(() => {
    if (!activePhoto && !selectionViewerPhoto) return;
    const handleViewerKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setActivePhoto(null); setSelectionViewerPhoto(null); }
      if (activePhoto && event.key === 'ArrowLeft') { event.preventDefault(); navigateActivePhoto(-1); }
      if (activePhoto && event.key === 'ArrowRight') { event.preventDefault(); navigateActivePhoto(1); }
    };
    window.addEventListener('keydown', handleViewerKeys);
    return () => window.removeEventListener('keydown', handleViewerKeys);
  }, [activePhoto, selectionViewerPhoto, navigateActivePhoto]);
  if (gallery.event.instagram_follow_required && !instagramConfirmed) {
    return <InstagramFollowGate
      profileUrl={gallery.event.instagram_profile_url ?? ''}
      eventName={gallery.event.title}
      onContinue={() => {
        try {
          localStorage.setItem(clientInstagramStorageKey, '1');
          sessionStorage.setItem(clientInstagramStorageKey, '1');
        } catch {
          // Keep the current page usable when browser storage is disabled.
        }
        setInstagramConfirmed(true);
      }}
    />;
  }

  const updatePhotoAction = async (asset: CloudGalleryResponse['media'][number], action: 'favorite' | 'selection', value: boolean) => {
    if (!supabase) return;
    setBusyPhoto(asset.id);
    setActionError('');
    try {
      const body = action === 'favorite'
        ? { action: 'client-favorite', token, media_asset_id: asset.id, favorited: value, ...(passwordSession ? { password_session: passwordSession } : {}) }
        : { action: 'client-selection', token, media_asset_id: asset.id, selected: value, ...(passwordSession ? { password_session: passwordSession } : {}) };
      const { data, error } = await supabase.functions.invoke('gallery-access-drive', { body });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Could not save this gallery choice.');
      const next = mediaItems.map((item) => item.id !== asset.id ? item : action === 'favorite'
        ? { ...item, client_favorited: value }
        : { ...item, client_selected: value });
      setMediaItems(next);
      setActivePhoto((current) => current?.id === asset.id
        ? (next.find((item) => item.id === asset.id) ?? current)
        : current);
      return true;
    } catch (updateError) {
      setActionError(updateError instanceof Error ? updateError.message : 'Could not save this gallery choice.');
      return false;
    } finally {
      setBusyPhoto(null);
    }
  };

  const downloadPhoto = async (asset: CloudGalleryResponse['media'][number]) => {
    if (!canDownload) return;
    setBusyPhoto(asset.id);
    setActionError('');
    try {
      const source = await fetchDriveMediaBlob(token, asset.id, 'download', { passwordSession });
      const logo = watermarkSettings.enabled ? await fetchDriveMediaBlob(token, undefined, 'watermark', { passwordSession }) : null;
      const prepared = await createDeliveryBlob(source, logo, watermarkSettings);
      const baseName = asset.name.replace(/\.[^.]+$/, '') || 'framvix-photo';
      triggerBlobDownload(prepared.blob, baseName + (watermarkSettings.enabled ? '-watermarked.' : '.') + prepared.extension);
    } catch (downloadError) {
      setActionError(downloadError instanceof Error ? downloadError.message : 'Could not prepare this download.');
    } finally {
      setBusyPhoto(null);
    }
  };

  return (
    <div className={galleryDesignClasses(design)} style={designStyle}>
      <header className="client-gallery-header">
        <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
        <div className="client-header-right"><a className="client-main-site-link" href="https://framvix.in" target="_blank" rel="noopener noreferrer">Main website <ExternalLink size={13} /></a><span><ShieldCheck size={13} /> PRIVATE CLIENT COLLECTION</span><span className="client-avatar">{(gallery.event.client_name || gallery.event.title).slice(0, 1).toUpperCase()}</span></div>
      </header>
      <main className="client-gallery-main">
        <section className={'client-cover client-cover-layout-' + design.heroLayout} id="client-gallery-top">
          {cover ? (
            <div className="client-cover-image">
              <DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={cover.id} fallbackMediaAssetIds={coverFallbackMediaAssetIds} variant="thumbnail" alt={cover.name} className="client-cover-drive-image" loading="eager" />
              {showWatermark && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={getWatermarkOverlayStyle(watermarkSettings)} />}
            </div>
          ) : <div className="client-cover-empty"><Aperture size={57} /><span>FRAMVIX / YOUR STORY</span></div>}
          <div className="client-cover-shade" style={{ opacity: Number(design.coverOverlay ?? 45) / 100 }} />
          <div className="client-cover-content">
            <div className="client-cover-kicker"><span /> FRAMVIX STUDIO <i /> PRIVATE CLIENT COLLECTION</div>
            <h1>{coverTitle}</h1>
            {design.welcomeMessage && <p>{welcome}</p>}
            {(gallery.event.event_date || gallery.event.venue) && (
              <div className="client-cover-meta">
                {gallery.event.event_date && <span><CalendarDays size={14} /> {formatDate(gallery.event.event_date)}</span>}
                {gallery.event.venue && <span>{gallery.event.venue}</span>}
              </div>
            )}
            <a className="client-cover-cta" href="#client-collection">VIEW YOUR COLLECTION <ArrowRight size={14} /></a>
          </div>
          <div className="client-cover-index">FRAMVIX STUDIO <b>01 / MOMENTS</b></div>
        </section>

        <section className="client-gallery-intro">
          <div>
            <div className="eyebrow">{design.collectionEyebrow || 'THE COLLECTION'}</div>
            <h2>{design.collectionTitle || 'Your story, beautifully remembered.'}</h2>
            <p>{design.collectionDescription || 'A private collection of moments, carefully captured and brought together for you.'}</p>
          </div>
          <div className="client-gallery-counts">
            <div><strong>{photos.length}</strong><span>PHOTOGRAPHS</span></div>
            <div><strong>{favorites.length}</strong><span>FAVOURITES</span></div>
            <div><strong>{selected.length}</strong><span>SELECTED</span></div>
          </div>
        </section>

        {design.showFilters && gallery.folders.length > 0 && (
          <div className="client-event-folders">
            <button className={folderFilter === 'all' ? 'is-active' : ''} onClick={() => setFolderFilter('all')}><Images size={13} /> All collections</button>
            {gallery.folders.map((folder) => <button key={folder.id} className={folderFilter === folder.id ? 'is-active' : ''} onClick={() => setFolderFilter(folder.id)}><Folder size={13} /> {folder.name}</button>)}
          </div>
        )}

        <section className="client-collection" id="client-collection">
          {design.showFilters && <div className="client-collection-toolbar">
            <div className="client-filter-tabs">
              <button className={filter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')}>All photographs</button>
              <button className={filter === 'favorites' ? 'is-active' : ''} onClick={() => setFilter('favorites')}>My favourites {favorites.length > 0 && <i>{favorites.length}</i>}</button>
              <button className={filter === 'selected' ? 'is-active' : ''} onClick={() => { setFilter('selected'); setSelectionMode(false); }}>My selection {selected.length > 0 && <i>{selected.length}</i>}</button>
            </div>
            <div className="client-toolbar-tools">
              <span className="client-results-count">{selectionMode ? Math.min(selectionDeckIndex, photos.length) + ' / ' + photos.length + ' REVIEWED' : visible.length + ' MOMENTS'}</span>
              <button type="button" className={'client-swipe-mode-toggle' + (selectionMode ? ' is-active' : '')} disabled={!swipeModeOpen && !selectionMode} onClick={() => { setSelectionMode((current) => !current); setSelectionDeckIndex(0); setSelectionDragX(0); }}>
                <Sparkles size={14} /> {selectionMode ? 'Exit swipe mode' : selectionPhase === 'final' ? 'Swipe final selection' : selectionPhase === 'locked' ? 'Selection locked' : 'Swipe to shortlist'}
              </button>
            </div>
          </div>}
          {selectionMode ? (
            <section className="client-swipe-selection">
              <div className="client-swipe-heading">
                <div><span className="eyebrow">QUICK {swipeAction === 'selection' ? 'FINAL SELECTION' : 'SHORTLIST'} · ONE PHOTO AT A TIME</span><h3>{swipeAction === 'selection' ? 'Choose your final photographs.' : 'Keep the moments that matter.'}</h3><p>Swipe right to {swipeAction === 'selection' ? 'select for delivery' : 'add to your shortlist'}, swipe left to skip. You can still change choices later.</p></div>
                <div className="client-swipe-counter"><strong>{swipeCount}{swipeAction === 'selection' && maxSelections > 0 ? ' / ' + maxSelections : ''}</strong><span>{swipeAction === 'selection' ? 'FINAL PICKS' : 'SHORTLISTED'}</span></div>
              </div>
              {!swipeModeOpen && <div className="client-selection-hint">{selectionPhase === 'locked' ? 'The studio has locked this selection.' : 'The final selection deadline has passed.'}</div>}
              {selectionDeckPhoto && selectionDeckIndex < photos.length ? (
                <div className="client-swipe-deck">
                  <div
                    className="client-swipe-card"
                    style={{ transform: 'translateX(' + selectionDragX + 'px) rotate(' + (selectionDragX / 24) + 'deg)' }}
                    onPointerDown={handleDeckPointerDown}
                    onPointerMove={handleDeckPointerMove}
                    onPointerUp={handleDeckPointerUp}
                    onPointerCancel={() => { selectionPointerRef.current = null; setSelectionDragX(0); }}
                    onClick={() => {
                      if (suppressNextDeckClickRef.current) { suppressNextDeckClickRef.current = false; return; }
                      setSelectionViewerPhoto(selectionDeckPhoto);
                    }}
                    aria-label="Swipe right to select or left to skip. Tap to view the photo."
                  >
                    <DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={selectionDeckPhoto.id} variant="preview" alt={selectionDeckPhoto.name} loading="eager" />
                    {showWatermark && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={getWatermarkOverlayStyle(watermarkSettings)} />}
                    <div className="client-swipe-photo-shade" />
                    <span className={'client-swipe-stamp' + (selectionDragX > 24 ? ' is-select' : selectionDragX < -24 ? ' is-skip' : '')}>{selectionDragX > 24 ? 'SELECT' : selectionDragX < -24 ? 'SKIP' : 'YOUR PICK'}</span>
                    <div className="client-swipe-photo-meta"><span>PHOTO {selectionDeckIndex + 1} / {photos.length}</span><strong>{selectionDeckPhoto.name}</strong><small>{(swipeAction === 'selection' ? selectionDeckPhoto.client_selected : selectionDeckPhoto.client_favorited) ? (swipeAction === 'selection' ? 'Already selected for delivery' : 'Already on your shortlist') : 'A moment from your event'}</small></div>
                  </div>
                  <div className="client-swipe-actions">
                    <button type="button" className="client-swipe-skip" onClick={() => void decideSelectionDeck(false)} disabled={Boolean(busyPhoto)}><X size={19} /> Skip</button>
                    <button type="button" className="client-swipe-select" onClick={() => void decideSelectionDeck(true)} disabled={Boolean(busyPhoto) || !swipeModeOpen || (swipeAction === 'selection' && !selectionDeckPhoto.client_selected && maxSelections > 0 && selected.length >= maxSelections)}><Check size={19} /> {swipeAction === 'selection' ? (selectionDeckPhoto.client_selected ? 'Already selected' : 'Select for delivery') : (selectionDeckPhoto.client_favorited ? 'Already shortlisted' : 'Add to shortlist')}</button>
                  </div>
                  {selectionDeckIndex > 0 && <button type="button" className="client-swipe-back" onClick={() => { setSelectionDeckIndex((index) => Math.max(0, index - 1)); setSelectionDragX(0); }}>Review previous photo</button>}
                </div>
              ) : (
                <div className="client-swipe-complete"><Check size={30} /><strong>You've reviewed every photograph.</strong><span>Your selections are saved as you go. You can revisit the full collection or your selected photos anytime.</span><button type="button" onClick={() => { setSelectionMode(false); setFilter('selected'); }}>Review selected photos</button></div>
              )}
              <div className="client-swipe-instructions"><span><ChevronLeft size={14} /> Swipe left to skip</span><span>Swipe right to {swipeAction === 'selection' ? 'select' : 'shortlist'} <ChevronRight size={14} /></span></div>
            </section>
          ) : visible.length === 0 ? (
            <div className="client-gallery-empty"><Images size={27} /><strong>{photos.length ? 'Nothing in this collection yet.' : 'Your collection is being prepared.'}</strong><span>{photos.length ? 'Choose another filter or collection.' : 'Only synced private photo previews can be shown here.'}</span></div>
          ) : (
            <div className="client-photo-grid" style={{ "--gallery-grid-columns": design.gridColumns } as CSSProperties}>
              {visible.map((asset) => (
                <button className="client-photo-card" key={asset.id} onClick={() => setActivePhoto(asset)} title={asset.name}>
                  <DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
                  {showWatermark && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={getWatermarkOverlayStyle(watermarkSettings)} />}
                  {(asset.client_selected || asset.client_favorited) && <span className="client-photo-overlay"><span>{asset.client_selected ? 'Selected' : 'Favourite'} <Heart size={13} fill={asset.client_favorited ? 'currentColor' : 'none'} /></span></span>}
                  {!asset.client_selected && !asset.client_favorited && <span className="client-photo-overlay"><span>View moment <ArrowRight size={13} /></span></span>}
                </button>
              ))}
            </div>
          )}
        </section>



        {design.showSelectionPanel && <section className="client-selection-callout">
          <div className="client-selection-icon"><Check size={20} /></div>
          <div><strong>{selectionPhase === 'locked' ? 'Photo selection is locked.' : selectionExpired ? 'Selection deadline passed.' : 'Your favourites, your story.'}</strong><span>{selectionPhase === 'locked' ? 'The studio has locked final photo selection.' : selectionExpired ? 'The selection deadline has passed.' : 'Choose photographs for your final delivery. The studio can view your selections.'}</span></div>
          <span className="selection-total">{selected.length}{maxSelections > 0 ? ' / ' + maxSelections : ''} selected</span>
        </section>}
        {actionError && <div className="share-warning" role="alert">{actionError}</div>}
        {gallery.truncated && (
          <div className="share-warning">
            This gallery contains more photographs than the current page limit.
            <button className="btn-outline" onClick={onRefresh}>Refresh gallery</button>
          </div>
        )}
      </main>

      <nav className="client-app-dock" aria-label="Client gallery navigation">
        <button type="button" className={filter === 'all' && !selectionMode ? 'is-active' : ''} aria-pressed={filter === 'all' && !selectionMode} onClick={() => { setSelectionMode(false); setFilter('all'); document.getElementById('client-collection')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <Images size={18} /><span>Gallery</span>
        </button>
        <button type="button" className={filter === 'favorites' && !selectionMode ? 'is-active' : ''} aria-pressed={filter === 'favorites' && !selectionMode} onClick={() => { setSelectionMode(false); setFilter('favorites'); document.getElementById('client-collection')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <Heart size={18} /><span>Favourites{favorites.length ? ' · ' + favorites.length : ''}</span>
        </button>
        <button type="button" className={filter === 'selected' && !selectionMode ? 'is-active' : ''} aria-pressed={filter === 'selected' && !selectionMode} onClick={() => { setSelectionMode(false); setFilter('selected'); document.getElementById('client-collection')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <Check size={18} /><span>Selected{selected.length ? ' · ' + selected.length : ''}</span>
        </button>
        <button type="button" className={selectionMode ? 'is-active' : ''} aria-pressed={selectionMode} disabled={!swipeModeOpen && !selectionMode} onClick={() => { setFilter('all'); setSelectionMode((current) => !current); setSelectionDeckIndex(0); setSelectionDragX(0); document.getElementById('client-collection')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <Sparkles size={18} /><span>Swipe select</span>
        </button>
      </nav>

      <footer className="client-gallery-footer">
        <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
        <span>EVERY FRAME. KEPT CLOSE.</span>
        <small>© {new Date().getFullYear()} FRAMVIX Studio</small>
      </footer>

      {selectionViewerPhoto && (
        <div className="client-selection-preview-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) setSelectionViewerPhoto(null); }}>
          <section className="client-selection-preview" role="dialog" aria-modal="true" aria-label="Watermarked photo preview">
            <button type="button" className="client-selection-preview-close" onClick={() => setSelectionViewerPhoto(null)} aria-label="Close photo preview"><X size={20} /></button>
            <div className="client-selection-preview-media">
              <DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={selectionViewerPhoto.id} variant="preview" alt={selectionViewerPhoto.name} loading="eager" className="client-selection-preview-image" />
              {showWatermark && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={getWatermarkOverlayStyle(watermarkSettings)} />}
            </div>
          </section>
        </div>
      )}

      {activePhoto && (
        <div className="client-viewer-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setActivePhoto(null); }}>
          <section className="client-viewer" role="dialog" aria-modal="true" aria-label="Photo preview">
            <div className="client-viewer-top"><div><span>FRAMVIX / MOMENT</span><strong>{activePhoto.name}</strong></div>{canMoveViewer && <span className="client-viewer-count">{activePhotoIndex + 1} / {photos.length}</span>}<button onClick={() => setActivePhoto(null)} aria-label="Close photo"><X size={19} /></button></div>
            <div className="client-viewer-media">
              {canMoveViewer && <button type="button" className="client-viewer-nav is-previous" onClick={() => navigateActivePhoto(-1)} disabled={activePhotoIndex <= 0} aria-label="Previous photo"><ChevronLeft size={21} /></button>}
              <div className="client-viewer-media-inner"><DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={activePhoto.id} variant="preview" alt={activePhoto.name} loading="eager" />{showWatermark && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={getWatermarkOverlayStyle(watermarkSettings)} />}</div>
              {canMoveViewer && <button type="button" className="client-viewer-nav is-next" onClick={() => navigateActivePhoto(1)} disabled={activePhotoIndex >= photos.length - 1} aria-label="Next photo"><ChevronRight size={21} /></button>}
            </div>
            <div className="client-viewer-actions">
              <button onClick={() => void updatePhotoAction(activePhoto, 'favorite', !activePhoto.client_favorited)} disabled={busyPhoto === activePhoto.id}>
                <Heart size={15} fill={activePhoto.client_favorited ? 'currentColor' : 'none'} /> {activePhoto.client_favorited ? 'Favourited' : 'Add favourite'}
              </button>
              <button onClick={() => void updatePhotoAction(activePhoto, 'selection', !activePhoto.client_selected)} disabled={!selectionOpen || busyPhoto === activePhoto.id}>
                <Check size={15} /> {activePhoto.client_selected ? 'Remove selection' : 'Select for delivery'}
              </button>
              {canDownload && <button onClick={() => void downloadPhoto(activePhoto)} disabled={busyPhoto === activePhoto.id}><Download size={15} /> Download</button>}
            </div>
            {!selectionOpen && <div className="client-selection-hint">{selectionPhase === 'locked' ? 'Final selection has been locked by the studio.' : selectionExpired ? 'The selection deadline has passed.' : 'The studio has not opened final selection yet.'}</div>}
            {maxSelections > 0 && selected.length >= maxSelections && !activePhoto.client_selected && <div className="client-selection-hint">The maximum of {maxSelections} selected photos has been reached.</div>}
            <div className="client-viewer-foot"><span>{activePhoto.width && activePhoto.height ? activePhoto.width + ' × ' + activePhoto.height : 'Private photo preview'}</span><span>Selections and favourites sync securely with the studio.</span></div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function ClientGalleryPage({ events, media, onFavorite, onSelect, onView, onDownload }: Props) {
  const { token = '' } = useParams();
  const [cloudGallery, setCloudGallery] = useState<CloudGalleryResponse | null>(null);
  const [cloudState, setCloudState] = useState<'loading' | 'password' | 'ready' | 'unavailable'>('loading');
  const [cloudRefresh, setCloudRefresh] = useState(0);
  const [passwordDraft, setPasswordDraft] = useState('');
  const passwordDraftRef = useRef('');
  const [passwordSession, setPasswordSession] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const secureTokenFormat = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [filter, setFilter] = useState<'all' | 'photos' | 'films' | 'favourites' | 'selected'>('all');
  const [folderFilter, setFolderFilter] = useState('all');
  const [activePhoto, setActivePhoto] = useState<MediaAsset | null>(null);
  const viewedEventRef = useRef('');
  const event = events.find((item) => item.clientShareToken === token && item.clientShareEnabled && item.settings?.published);
  const eventId = event?.id ?? '';
  const settings = { ...DEFAULT_EVENT_SETTINGS, ...event?.settings };
  const design = normalizeGalleryDesign({ ...event?.galleryDesign, coverTitle: event?.galleryDesign?.coverTitle || event?.clientName || event?.name || '', welcomeMessage: event?.galleryDesign?.welcomeMessage || event?.galleryWelcome || DEFAULT_GALLERY_DESIGN.welcomeMessage });
  const assets = useMemo(() => eventId ? media.filter((asset) => asset.eventId === eventId && !asset.isHidden) : [], [eventId, media]);
  const images = assets.filter((asset) => asset.mimeType.startsWith('image/'));
  const films = assets.filter((asset) => asset.mimeType.startsWith('video/'));
  const selected = assets.filter((asset) => asset.clientSelected);
  const favourites = assets.filter((asset) => asset.clientFavourited);
  const cover = assets.find((asset) => asset.id === event?.coverMediaId && asset.mimeType.startsWith('image/')) ?? images[0];
  const folders = [...(event?.folders ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const activeAsset = activePhoto ? assets.find((asset) => asset.id === activePhoto.id) ?? activePhoto : null;
  const visible = useMemo(() => assets.filter((asset) => {
    if (folderFilter !== 'all' && asset.folderId !== folderFilter) return false;
    if (filter === 'photos') return asset.mimeType.startsWith('image/');
    if (filter === 'films') return asset.mimeType.startsWith('video/');
    if (filter === 'favourites') return Boolean(asset.clientFavourited);
    if (filter === 'selected') return Boolean(asset.clientSelected);
    return true;
  }), [assets, filter, folderFilter]);

  useEffect(() => {
    let alive = true;
    if (!supabase || !token) {
      setCloudState('unavailable');
      setCloudGallery(null);
      return () => { alive = false; };
    }
    setCloudState('loading');
    setCloudGallery(null);
    setPasswordError('');
    supabase.functions.invoke('gallery-access-drive', {
      body: {
        action: 'resolve',
        token,
        ...(passwordDraftRef.current ? { password: passwordDraftRef.current } : {}),
      },
    })
      .then(({ data, error }) => {
        if (!alive) return;
        if (data?.requires_password) {
          setPasswordError(String(data.error || 'Enter the gallery password to continue.'));
          setCloudState('password');
          return;
        }
        if (error || !data?.event || data.access_type !== 'client' || !Array.isArray(data.media)) {
          setCloudState('unavailable');
          return;
        }
        if (typeof data.password_session === 'string') setPasswordSession(data.password_session);
        setCloudGallery(data as CloudGalleryResponse);
        setCloudState('ready');
      })
      .catch(() => {
        if (alive) setCloudState('unavailable');
      });
    return () => { alive = false; };
  }, [token, cloudRefresh]);

  useEffect(() => {
    if (supabase && secureTokenFormat) return;
    if (eventId && viewedEventRef.current !== eventId) {
      viewedEventRef.current = eventId;
      void onView(eventId);
    }
  }, [eventId, onView, secureTokenFormat]);

  useEffect(() => {
    const onKey = (eventKey: KeyboardEvent) => {
      if (eventKey.key === 'Escape') setActivePhoto(null);
      if (eventKey.key === 'ArrowRight' && activePhoto) {
        const index = visible.findIndex((asset) => asset.id === activePhoto.id);
        if (index < visible.length - 1) setActivePhoto(visible[index + 1]);
      }
      if (eventKey.key === 'ArrowLeft' && activePhoto) {
        const index = visible.findIndex((asset) => asset.id === activePhoto.id);
        if (index > 0) setActivePhoto(visible[index - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePhoto, visible]);

  if (cloudGallery) {
    return <CloudClientGallery gallery={cloudGallery} token={token} passwordSession={passwordSession} onRefresh={() => setCloudRefresh((value) => value + 1)} />;
  }

  if (supabase && secureTokenFormat && cloudState === 'password') {
    return (
      <div className="client-gallery-shell client-portal-dark client-link-unavailable">
        <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header>
        <form className="client-unavailable-card gallery-password-gate" onSubmit={(submit) => { submit.preventDefault(); setPasswordError(''); setCloudRefresh((value) => value + 1); }}>
          <span><LockKeyhole size={25} /></span>
          <div className="eyebrow">PASSWORD-PROTECTED GALLERY</div>
          <h1>This collection is private.</h1>
          <p>Enter the password shared by FRAMVIX Studio to view this gallery.</p>
          <input type="password" autoComplete="current-password" minLength={8} maxLength={128} value={passwordDraft} onChange={(change) => { passwordDraftRef.current = change.target.value; setPasswordDraft(change.target.value); }} placeholder="Gallery password" required />
          {passwordError && <small role="alert">{passwordError}</small>}
          <button className="btn-primary" type="submit" disabled={passwordDraft.length < 8}>Unlock gallery <ArrowRight size={14} /></button>
        </form>
      </div>
    );
  }

  if (supabase && secureTokenFormat && cloudState === 'loading') {
    return <div className="client-gallery-shell client-portal-dark client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><ShieldCheck size={25} /></span><div className="eyebrow">SECURE GALLERY</div><h1>Opening your private gallery…</h1><p>Verifying your access and connecting to the studio's Google Drive gallery.</p></div></div>;
  }

  if (!event || (supabase && secureTokenFormat && cloudState === 'unavailable')) {
    return (
      <div className="client-gallery-shell client-portal-dark client-link-unavailable">
        <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header>
        <div className="client-unavailable-card"><span><LockKeyhole size={25} /></span><div className="eyebrow">PRIVATE GALLERY</div><h1>This gallery is unavailable.</h1><p>The event may not be published, the link may have been paused or regenerated, or this local preview is being opened in another browser.</p><small>FRAMVIX STUDIO · PRIVATE EVENT DELIVERY</small></div>
      </div>
    );
  }

  const canDownload = event.clientDownloadsEnabled !== false && settings.downloadMode !== 'disabled' && settings.downloadMode !== 'paid';
  const selectionExpired = Boolean(settings.selectionDeadline && new Date(settings.selectionDeadline + 'T23:59:59').getTime() < Date.now());
  const canFinalize = settings.selectionPhase === 'final' && !selectionExpired;
  const slug = slugify(event.clientName || event.name);

  const downloadAsset = (asset: MediaAsset) => {
    if (!canDownload || !event) return;
    const settings = { ...DEFAULT_WATERMARK_SETTINGS, ...event.watermark };
    void (async () => {
      const source = asset.driveFileId
        ? await fetchDriveMediaBlob(token, asset.id, 'download')
        : asset.blob;
      if (!source) throw new Error('This photo is not available. Refresh the gallery and try again.');
      const logo = settings.enabled
        ? await fetchDriveMediaBlob(token, undefined, 'watermark')
        : null;
      const prepared = await createDeliveryBlob(source, logo, settings);
      const baseName = asset.name.replace(/\.[^.]+$/, '') || 'framvix-photo';
      triggerBlobDownload(prepared.blob, baseName + (settings.enabled ? '-watermarked.' : '.') + prepared.extension);
      await onDownload(event.id);
    })().catch((error: unknown) => window.alert(error instanceof Error ? error.message : 'Could not prepare this download.'));
  };

  return (
    <div className={galleryDesignClasses(design)} style={galleryDesignStyle(design)}>
      {design.showHeader && <header className="client-gallery-header">
        {design.showLogo && <img src={BRAND_LOGO} alt={design.brandName || 'FRAMVIX Studio'} />}
        {design.showLogo && <span className="client-brand-name">{design.brandName}</span>}
        <div className="client-header-right"><span><ShieldCheck size={13} /> PRIVATE CLIENT GALLERY</span><span className="client-avatar">{(event.clientName || event.name).slice(0, 1).toUpperCase()}</span></div>
      </header>}

      <main className="client-gallery-main">
        <section className={'client-cover client-cover-layout-' + design.heroLayout} id="client-gallery-top">
          {cover ? (
            <div className="client-cover-image"><GalleryMedia asset={cover} token={token} onClick={() => setActivePhoto(cover)} /></div>
          ) : <div className="client-cover-empty"><Aperture size={57} /><span>FRAMVIX / YOUR STORY</span></div>}
          <div className="client-cover-shade" style={{ opacity: design.coverOverlay / 100 }} />
          <div className="client-cover-content">
            {design.showLogo && <div className="client-cover-kicker"><span /> {design.brandTagline}</div>}
            <h1>{design.coverTitle || event.clientName || event.name}</h1>
            {design.welcomeMessage && <p>{design.welcomeMessage}</p>}
            {(design.showDate || design.showVenue) && <div className="client-cover-meta">{design.showDate && <span><CalendarDays size={14} /> {formatDate(event.date)}</span>}{design.showVenue && event.venue && <span>{event.venue}</span>}</div>}
            {design.showCoverButton && <a className="client-cover-cta" href="#client-collection">{design.buttonLabel} <ArrowRight size={14} /></a>}
            {design.showCatEyeLink && event.guestShareEnabled && event.guestShareToken && <a className="client-ai-button" href={'/guest/' + slug + '/' + event.guestShareToken}><Sparkles size={15} /> Find my photos with CatEye AI <ArrowRight size={14} /></a>}
          </div>
          <div className="client-cover-index">{design.brandName} <b>01 / MOMENTS</b></div>
        </section>

        {(design.showCollectionIntro || design.showStats) && <section className="client-gallery-intro">
          {design.showCollectionIntro && <div><div className="eyebrow">{design.collectionEyebrow}</div><h2>{design.collectionTitle}</h2><p>{design.collectionDescription}</p></div>}
          {design.showStats && <div className="client-gallery-counts"><div><strong>{images.length}</strong><span>PHOTOGRAPHS</span></div><div><strong>{films.length}</strong><span>FILMS</span></div><div><strong>{selected.length}</strong><span>FINAL SELECTION</span></div></div>}
        </section>}

        {design.showFilters && folders.length > 0 && (
          <div className="client-event-folders">
            <button className={folderFilter === 'all' ? 'is-active' : ''} onClick={() => setFolderFilter('all')}><Images size={13} /> All collections</button>
            {folders.map((folder) => <button key={folder.id} className={folderFilter === folder.id ? 'is-active' : ''} onClick={() => setFolderFilter(folder.id)}><Folder size={13} /> {folder.name}</button>)}
          </div>
        )}

        <section className="client-collection" id="client-collection">
          {design.showFilters && <div className="client-collection-toolbar">
            <div className="client-filter-tabs">
              {(['all', 'photos', 'films', 'favourites', 'selected'] as const).map((item) => <button key={item} className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)}>{item === 'all' ? 'All moments' : item === 'photos' ? 'Photographs' : item === 'films' ? 'Films' : item === 'favourites' ? 'My favourites' : 'Final selection'}{item === 'selected' && selected.length > 0 && <i>{selected.length}</i>}{item === 'favourites' && favourites.length > 0 && <i>{favourites.length}</i>}</button>)}
            </div>
            <span className="client-results-count">{visible.length} MOMENTS</span>
          </div>}
          {visible.length === 0 ? (
            <div className="client-gallery-empty"><Images size={27} /><strong>{assets.length ? 'Nothing in this selection yet.' : 'Your collection is being prepared.'}</strong><span>{assets.length ? 'Choose another filter or collection.' : 'The studio will add your photographs here soon.'}</span></div>
          ) : (
            <div className="client-photo-grid" style={{ "--gallery-grid-columns": design.gridColumns } as CSSProperties}>{visible.map((asset) => <GalleryMedia key={asset.id} asset={asset} token={token} onClick={() => setActivePhoto(asset)} />)}</div>
          )}
        </section>

        {design.showSelectionPanel && <section className="client-selection-callout">
          <div className="client-selection-icon"><Heart size={20} /></div>
          <div><strong>Your favourites, your story.</strong><span>{canFinalize ? 'Choose your final photographs. ' + (settings.maxPhotoSelection ? settings.maxPhotoSelection + ' photo limit.' : 'No selection limit.') : settings.selectionPhase === 'locked' ? 'Final selections have been locked by the studio.' : selectionExpired ? 'The selection deadline has passed.' : 'Add favourites now. Final selection opens when the studio enables it.'}</span></div>
          <span className="selection-total">{selected.length}{settings.maxPhotoSelection ? ' / ' + settings.maxPhotoSelection : ''} selected</span>
        </section>}
      </main>

      {design.showFooter && <footer className="client-gallery-footer">{design.showLogo && <img src={BRAND_LOGO} alt={design.brandName || 'FRAMVIX Studio'} />}<span>{design.footerText}</span><small>© {new Date().getFullYear()} {design.brandName}</small></footer>}

      {activeAsset && (
        <div className="client-viewer-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setActivePhoto(null); }}>
          <section className="client-viewer" role="dialog" aria-modal="true" aria-label="Photo preview">
            <div className="client-viewer-top"><div><span>FRAMVIX / MOMENT</span><strong>{activeAsset.name}</strong></div><button onClick={() => setActivePhoto(null)} aria-label="Close viewer"><X size={19} /></button></div>
            <div className="client-viewer-media"><ViewerMedia asset={activeAsset} token={token} /></div>
            <div className="client-viewer-actions">
              <button onClick={() => void onFavorite(activeAsset)} className={activeAsset.clientFavourited ? 'is-selected' : ''}><Heart size={15} fill={activeAsset.clientFavourited ? 'currentColor' : 'none'} /> {activeAsset.clientFavourited ? 'Favourited' : 'Favourite'}</button>
              <button disabled={!canFinalize || settings.selectionPhase === 'locked' || selectionExpired} onClick={() => void onSelect(activeAsset)} className={activeAsset.clientSelected ? 'is-selected' : ''}><Check size={15} /> {activeAsset.clientSelected ? 'Remove selection' : 'Select for delivery'}</button>
              {canDownload && <button onClick={() => downloadAsset(activeAsset)}><Download size={15} /> Download</button>}
            </div>
            {!canFinalize && <div className="client-selection-hint">{settings.selectionPhase === 'locked' ? 'Final selection is locked by the studio.' : selectionExpired ? 'The photo selection deadline has passed.' : 'The studio has not opened final photo selection yet.'}</div>}
            {settings.downloadMode === 'paid' && <div className="client-selection-hint">Paid downloads are not active yet. Contact the studio for access.</div>}
            <div className="client-viewer-foot"><span>{formatBytes(activeAsset.size)}</span><span>Selection and favourites are local preview data until cloud sync is connected.</span></div>
          </section>
        </div>
      )}
    </div>
  );
}
