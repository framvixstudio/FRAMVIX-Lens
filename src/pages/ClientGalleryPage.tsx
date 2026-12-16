import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowRight,
  Aperture,
  CalendarDays,
  Check,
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
import type { LensEvent, MediaAsset } from '../lib/types';
import { DEFAULT_EVENT_SETTINGS, DEFAULT_GALLERY_DESIGN, DEFAULT_WATERMARK_SETTINGS, formatBytes, formatDate } from '../lib/types';
import { downloadWatermarkedAsset } from '../lib/watermark';
import { supabase } from '../lib/supabase';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';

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

function GalleryMedia({ asset, onClick, watermark }: { asset: MediaAsset; onClick: () => void; watermark: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob]);
  const isVideo = asset.mimeType.startsWith('video/');
  return (
    <button className="client-photo-card" onClick={onClick} title={asset.name}>
      {url && (isVideo ? <video src={url} preload="metadata" muted /> : <img src={url} alt={asset.name} loading="lazy" />)}
      {isVideo && <span className="client-video-tag"><Play size={12} fill="currentColor" /> FILM</span>}
      {watermark && <span className="client-photo-watermark">FRAMVIX</span>}
      <span className="client-photo-overlay"><span>View moment <ArrowRight size={13} /></span></span>
    </button>
  );
}

function ViewerMedia({ asset, watermark }: { asset: MediaAsset; watermark: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob]);
  return (
    <div className="client-viewer-media-inner">
      {asset.mimeType.startsWith('video/') ? <video src={url} controls autoPlay playsInline /> : <img src={url} alt={asset.name} />}
      {watermark && <span className="client-viewer-watermark">FRAMVIX STUDIO</span>}
    </div>
  );
}


type CloudGalleryResponse = {
  event: {
    id: string;
    slug: string;
    title: string;
    event_type?: string | null;
    event_date?: string | null;
    venue?: string | null;
    client_name?: string | null;
    welcome_message?: string | null;
    screenshot_watermark?: boolean;
    client_downloads_enabled?: boolean;
    download_mode?: string;
    max_photo_selection?: number;
    selection_deadline?: string | null;
    selection_phase?: string;
    gallery_design?: Record<string, unknown> | null;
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
    preview_url: string;
    thumbnail_url: string;
    client_selected?: boolean;
    client_favorited?: boolean;
  }>;
  signed_url_ttl_seconds?: number;
  drive_only_media_count?: number;
  truncated?: boolean;
};

function CloudClientGallery({
  gallery,
  token,
  onRefresh,
}: {
  gallery: CloudGalleryResponse;
  token: string;
  onRefresh: () => void;
}) {
  const [folderFilter, setFolderFilter] = useState('all');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'selected'>('all');
  const [mediaItems, setMediaItems] = useState(gallery.media);
  const [activePhoto, setActivePhoto] = useState<CloudGalleryResponse['media'][number] | null>(null);
  const [busyPhoto, setBusyPhoto] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [actionError, setActionError] = useState('');
  const design = gallery.event.gallery_design ?? {};
  const cover = mediaItems.find((asset) => asset.media_type === 'photo');
  const photos = mediaItems.filter((asset) => asset.media_type === 'photo');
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
  const watermark = Boolean(gallery.permissions?.screenshot_watermark ?? gallery.event.screenshot_watermark);
  useEffect(() => {
    if (!supabase) return;
    void supabase.functions.invoke('gallery-access', {
      body: { action: 'record-client-activity', token, activity: 'gallery_view' },
    });
  }, [token]);

  const coverTitle = String(design.coverTitle ?? gallery.event.client_name ?? gallery.event.title);
  const welcome = String(design.welcomeMessage ?? gallery.event.welcome_message ?? 'The beautiful moments, thoughtfully captured and gathered in one place.');
  const selectionPhase = gallery.event.selection_phase ?? 'shortlist';
  const selectionDeadline = gallery.event.selection_deadline ? new Date(gallery.event.selection_deadline).getTime() : null;
  const selectionExpired = Boolean(selectionDeadline && selectionDeadline < Date.now());
  const selectionOpen = selectionPhase === 'final' && !selectionExpired;
  const maxSelections = Number(gallery.event.max_photo_selection ?? 0);
  const canDownload = Boolean(gallery.permissions?.download_allowed ?? gallery.event.client_downloads_enabled);

  const updatePhotoAction = async (asset: CloudGalleryResponse['media'][number], action: 'favorite' | 'selection', value: boolean) => {
    if (!supabase) return;
    setBusyPhoto(asset.id);
    setActionError('');
    try {
      const body = action === 'favorite'
        ? { action: 'client-favorite', token, media_asset_id: asset.id, favorited: value }
        : { action: 'client-selection', token, media_asset_id: asset.id, selected: value };
      const { data, error } = await supabase.functions.invoke('gallery-access', { body });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Could not save this gallery choice.');
      const next = mediaItems.map((item) => item.id !== asset.id ? item : action === 'favorite'
        ? { ...item, client_favorited: value }
        : { ...item, client_selected: value });
      setMediaItems(next);
      setActivePhoto((current) => current?.id === asset.id
        ? (next.find((item) => item.id === asset.id) ?? current)
        : current);
    } catch (updateError) {
      setActionError(updateError instanceof Error ? updateError.message : 'Could not save this gallery choice.');
    } finally {
      setBusyPhoto(null);
    }
  };

  const downloadPhoto = async (asset: CloudGalleryResponse['media'][number]) => {
    if (!canDownload) return;
    setBusyPhoto(asset.id);
    setActionError('');
    try {
      const response = await fetch(asset.preview_url, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) throw new Error('This preview has expired. Refresh the gallery and try again.');
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot prepare the download.');
      context.drawImage(bitmap, 0, 0);
      if (watermark) {
        const fontSize = Math.max(16, Math.round(canvas.width * 0.025));
        context.font = '600 ' + fontSize + 'px Arial, sans-serif';
        context.textAlign = 'right';
        context.textBaseline = 'bottom';
        context.fillStyle = 'rgba(255,255,255,0.72)';
        context.shadowColor = 'rgba(0,0,0,0.35)';
        context.shadowBlur = Math.max(2, fontSize * 0.15);
        context.fillText('FRAMVIX STUDIO', canvas.width - fontSize, canvas.height - fontSize);
      }
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not create the download file.')), 'image/jpeg', 0.92);
      });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = (asset.name.replace(/\.[^.]+$/, '') || 'framvix-photo') + '-watermarked.jpg';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      const { error: activityError } = await supabase!.functions.invoke('gallery-access', {
        body: { action: 'record-client-activity', token, activity: 'photo_download', media_asset_id: asset.id },
      });
      if (activityError) setActionError('The photo was downloaded, but the studio activity counter could not be updated.');
    } catch (downloadError) {
      setActionError(downloadError instanceof Error ? downloadError.message : 'Could not prepare this download.');
    } finally {
      setBusyPhoto(null);
    }
  };

  return (
    <div className="client-gallery-shell client-theme-editorial client-shape-rounded">
      <header className="client-gallery-header">
        <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
        <div className="client-header-right"><span><ShieldCheck size={13} /> SECURE CLIENT GALLERY</span><span className="client-avatar">{(gallery.event.client_name || gallery.event.title).slice(0, 1).toUpperCase()}</span></div>
      </header>
      <main className="client-gallery-main">
        <section className="client-cover">
          {cover ? (
            <div className="client-cover-image">
              <img src={cover.preview_url} alt={cover.name} onError={() => setPreviewFailed(true)} />
              {watermark && <span className="client-photo-watermark">FRAMVIX STUDIO</span>}
            </div>
          ) : <div className="client-cover-empty"><Aperture size={57} /><span>FRAMVIX / YOUR STORY</span></div>}
          <div className="client-cover-shade" style={{ opacity: Number(design.coverOverlay ?? 45) / 100 }} />
          <div className="client-cover-content">
            <div className="client-cover-kicker"><span /> A STORY CAPTURED BY FRAMVIX STUDIO</div>
            <h1>{coverTitle}</h1>
            <p>{welcome}</p>
            <div className="client-cover-meta">
              {gallery.event.event_date && <span><CalendarDays size={14} /> {formatDate(gallery.event.event_date)}</span>}
              {gallery.event.venue && <span>{gallery.event.venue}</span>}
            </div>
          </div>
          <div className="client-cover-index">FRAMVIX LENS <b>01 / MOMENTS</b></div>
        </section>

        <section className="client-gallery-intro">
          <div><div className="eyebrow">THE COLLECTION</div><h2>Every moment, <em>remembered.</em></h2><p>Secure previews, delivered privately by FRAMVIX Studio.</p></div>
          <div className="client-gallery-counts"><div><strong>{photos.length}</strong><span>PHOTOGRAPHS</span></div><div><strong>{favorites.length}</strong><span>FAVOURITES</span></div><div><strong>{selected.length}</strong><span>SELECTED</span></div></div>
        </section>

        {gallery.folders.length > 0 && (
          <div className="client-event-folders">
            <button className={folderFilter === 'all' ? 'is-active' : ''} onClick={() => setFolderFilter('all')}><Images size={13} /> All collections</button>
            {gallery.folders.map((folder) => <button key={folder.id} className={folderFilter === folder.id ? 'is-active' : ''} onClick={() => setFolderFilter(folder.id)}><Folder size={13} /> {folder.name}</button>)}
          </div>
        )}

        <section className="client-collection">
          <div className="client-collection-toolbar">
            <div className="client-filter-tabs">
              <button className={filter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')}>All photographs</button>
              <button className={filter === 'favorites' ? 'is-active' : ''} onClick={() => setFilter('favorites')}>My favourites {favorites.length > 0 && <i>{favorites.length}</i>}</button>
              <button className={filter === 'selected' ? 'is-active' : ''} onClick={() => setFilter('selected')}>My selection {selected.length > 0 && <i>{selected.length}</i>}</button>
            </div>
            <span className="client-results-count">{visible.length} MOMENTS</span>
          </div>
          {visible.length === 0 ? (
            <div className="client-gallery-empty"><Images size={27} /><strong>{photos.length ? 'Nothing in this collection yet.' : 'Your collection is being prepared.'}</strong><span>{photos.length ? 'Choose another filter or collection.' : 'Only synced private photo previews can be shown here.'}</span></div>
          ) : (
            <div className="client-photo-grid">
              {visible.map((asset) => (
                <button className="client-photo-card" key={asset.id} onClick={() => setActivePhoto(asset)} title={asset.name}>
                  <img src={asset.thumbnail_url || asset.preview_url} alt={asset.name} loading="lazy" onError={() => setPreviewFailed(true)} />
                  {watermark && <span className="client-photo-watermark">FRAMVIX</span>}
                  {(asset.client_selected || asset.client_favorited) && <span className="client-photo-overlay"><span>{asset.client_selected ? 'Selected' : 'Favourite'} <Heart size={13} fill={asset.client_favorited ? 'currentColor' : 'none'} /></span></span>}
                  {!asset.client_selected && !asset.client_favorited && <span className="client-photo-overlay"><span>View moment <ArrowRight size={13} /></span></span>}
                </button>
              ))}
            </div>
          )}
        </section>

        {Boolean(gallery.drive_only_media_count) && (
          <div className="share-warning">
            {gallery.drive_only_media_count} original photo/video file(s) are stored in the studio Google Drive folder but do not have a shareable private preview yet. Their Drive URLs are not exposed to guests.
          </div>
        )}

        <section className="client-selection-callout">
          <div className="client-selection-icon"><Check size={20} /></div>
          <div><strong>{selectionPhase === 'locked' ? 'Photo selection is locked.' : selectionExpired ? 'Selection deadline passed.' : 'Your favourites, your story.'}</strong><span>{selectionPhase === 'locked' ? 'The studio has locked final photo selection.' : selectionExpired ? 'The selection deadline has passed.' : 'Choose photographs for your final delivery. The studio can view your selections.'}</span></div>
          <span className="selection-total">{selected.length}{maxSelections > 0 ? ' / ' + maxSelections : ''} selected</span>
        </section>
        {actionError && <div className="share-warning" role="alert">{actionError}</div>}
        {(previewFailed || gallery.truncated) && (
          <div className="share-warning">
            {previewFailed ? 'Some private preview URLs may have expired.' : 'This gallery contains more photos than the current preview limit.'}
            <button className="btn-outline" onClick={() => { setPreviewFailed(false); onRefresh(); }}>Refresh gallery</button>
          </div>
        )}
      </main>

      <footer className="client-gallery-footer"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>CAPTURED WITH CARE · DELIVERED WITH LOVE</span><small>© {new Date().getFullYear()} FRAMVIX STUDIO</small></footer>

      {activePhoto && (
        <div className="client-viewer-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setActivePhoto(null); }}>
          <section className="client-viewer" role="dialog" aria-modal="true" aria-label="Photo preview">
            <div className="client-viewer-top"><div><span>FRAMVIX / MOMENT</span><strong>{activePhoto.name}</strong></div><button onClick={() => setActivePhoto(null)} aria-label="Close photo"><X size={19} /></button></div>
            <div className="client-viewer-media"><div className="client-viewer-media-inner"><img src={activePhoto.preview_url} alt={activePhoto.name} onError={() => setPreviewFailed(true)} />{watermark && <span className="client-viewer-watermark">FRAMVIX STUDIO</span>}</div></div>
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
  const [cloudState, setCloudState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [cloudRefresh, setCloudRefresh] = useState(0);
  const secureTokenFormat = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [filter, setFilter] = useState<'all' | 'photos' | 'films' | 'favourites' | 'selected'>('all');
  const [folderFilter, setFolderFilter] = useState('all');
  const [activePhoto, setActivePhoto] = useState<MediaAsset | null>(null);
  const viewedEventRef = useRef('');
  const event = events.find((item) => item.clientShareToken === token && item.clientShareEnabled && item.settings?.published);
  const eventId = event?.id ?? '';
  const settings = { ...DEFAULT_EVENT_SETTINGS, ...event?.settings };
  const design = { ...DEFAULT_GALLERY_DESIGN, ...event?.galleryDesign, coverTitle: event?.galleryDesign?.coverTitle || event?.clientName || event?.name || '' };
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
    supabase.functions.invoke('gallery-access', { body: { action: 'resolve', token } })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data?.event || data.access_type !== 'client' || !Array.isArray(data.media)) {
          setCloudState('unavailable');
          return;
        }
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
    return <CloudClientGallery gallery={cloudGallery} token={token} onRefresh={() => setCloudRefresh((value) => value + 1)} />;
  }

  if (supabase && secureTokenFormat && cloudState === 'loading') {
    return <div className="client-gallery-shell client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><ShieldCheck size={25} /></span><div className="eyebrow">SECURE GALLERY</div><h1>Opening your private gallery…</h1><p>Verifying your access and preparing private photo previews.</p></div></div>;
  }

  if (!event || (supabase && secureTokenFormat && cloudState === 'unavailable')) {
    return (
      <div className="client-gallery-shell client-link-unavailable">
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
    void downloadWatermarkedAsset(asset, { ...DEFAULT_WATERMARK_SETTINGS, ...event.watermark })
      .then(() => onDownload(event.id))
      .catch((error: unknown) => window.alert(error instanceof Error ? error.message : 'Could not prepare this download.'));
  };

  return (
    <div className={'client-gallery-shell client-theme-' + design.template + ' client-shape-' + design.photoShape} style={{ backgroundColor: design.backgroundColor }}>
      <header className="client-gallery-header">
        {design.showLogo && <img src={BRAND_LOGO} alt="FRAMVIX Studio" />}
        <div className="client-header-right"><span><ShieldCheck size={13} /> PRIVATE CLIENT GALLERY</span><span className="client-avatar">{(event.clientName || event.name).slice(0, 1).toUpperCase()}</span></div>
      </header>

      <main className="client-gallery-main">
        <section className="client-cover">
          {cover ? (
            <div className="client-cover-image"><GalleryMedia asset={cover} onClick={() => setActivePhoto(cover)} watermark={settings.screenshotWatermark} /></div>
          ) : <div className="client-cover-empty"><Aperture size={57} /><span>FRAMVIX / YOUR STORY</span></div>}
          <div className="client-cover-shade" style={{ opacity: design.coverOverlay / 100 }} />
          <div className="client-cover-content">
            {design.showLogo && <div className="client-cover-kicker"><span /> A STORY CAPTURED BY FRAMVIX STUDIO</div>}
            <h1>{design.coverTitle || event.clientName || event.name}</h1>
            <p>{design.welcomeMessage || event.galleryWelcome || 'The beautiful moments, thoughtfully captured and gathered in one place.'}</p>
            <div className="client-cover-meta">{design.showDate && <span><CalendarDays size={14} /> {formatDate(event.date)}</span>}{design.showVenue && event.venue && <span>{event.venue}</span>}</div>
            {event.guestShareEnabled && event.guestShareToken && <a className="client-ai-button" href={'/guest/' + slug + '/' + event.guestShareToken}><Sparkles size={15} /> Find my photos with CatEye AI <ArrowRight size={14} /></a>}
          </div>
          <div className="client-cover-index">FRAMVIX LENS <b>01 / MOMENTS</b></div>
        </section>

        <section className="client-gallery-intro">
          <div><div className="eyebrow">THE COLLECTION</div><h2>Every moment, <em>remembered.</em></h2><p>Relive the celebration, choose your favourites and keep your favourite memories close.</p></div>
          <div className="client-gallery-counts"><div><strong>{images.length}</strong><span>PHOTOGRAPHS</span></div><div><strong>{films.length}</strong><span>FILMS</span></div><div><strong>{selected.length}</strong><span>FINAL SELECTION</span></div></div>
        </section>

        {folders.length > 0 && (
          <div className="client-event-folders">
            <button className={folderFilter === 'all' ? 'is-active' : ''} onClick={() => setFolderFilter('all')}><Images size={13} /> All collections</button>
            {folders.map((folder) => <button key={folder.id} className={folderFilter === folder.id ? 'is-active' : ''} onClick={() => setFolderFilter(folder.id)}><Folder size={13} /> {folder.name}</button>)}
          </div>
        )}

        <section className="client-collection">
          <div className="client-collection-toolbar">
            <div className="client-filter-tabs">
              {(['all', 'photos', 'films', 'favourites', 'selected'] as const).map((item) => <button key={item} className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)}>{item === 'all' ? 'All moments' : item === 'photos' ? 'Photographs' : item === 'films' ? 'Films' : item === 'favourites' ? 'My favourites' : 'Final selection'}{item === 'selected' && selected.length > 0 && <i>{selected.length}</i>}{item === 'favourites' && favourites.length > 0 && <i>{favourites.length}</i>}</button>)}
            </div>
            <span className="client-results-count">{visible.length} MOMENTS</span>
          </div>
          {visible.length === 0 ? (
            <div className="client-gallery-empty"><Images size={27} /><strong>{assets.length ? 'Nothing in this selection yet.' : 'Your collection is being prepared.'}</strong><span>{assets.length ? 'Choose another filter or collection.' : 'The studio will add your photographs here soon.'}</span></div>
          ) : (
            <div className="client-photo-grid">{visible.map((asset) => <GalleryMedia key={asset.id} asset={asset} onClick={() => setActivePhoto(asset)} watermark={settings.screenshotWatermark} />)}</div>
          )}
        </section>

        <section className="client-selection-callout">
          <div className="client-selection-icon"><Heart size={20} /></div>
          <div><strong>Your favourites, your story.</strong><span>{canFinalize ? 'Choose your final photographs. ' + (settings.maxPhotoSelection ? settings.maxPhotoSelection + ' photo limit.' : 'No selection limit.') : settings.selectionPhase === 'locked' ? 'Final selections have been locked by the studio.' : selectionExpired ? 'The selection deadline has passed.' : 'Add favourites now. Final selection opens when the studio enables it.'}</span></div>
          <span className="selection-total">{selected.length}{settings.maxPhotoSelection ? ' / ' + settings.maxPhotoSelection : ''} selected</span>
        </section>
      </main>

      <footer className="client-gallery-footer">{design.showLogo && <img src={BRAND_LOGO} alt="FRAMVIX Studio" />}<span>CAPTURED WITH CARE · DELIVERED WITH LOVE</span><small>© {new Date().getFullYear()} FRAMVIX STUDIO</small></footer>

      {activeAsset && (
        <div className="client-viewer-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setActivePhoto(null); }}>
          <section className="client-viewer" role="dialog" aria-modal="true" aria-label="Photo preview">
            <div className="client-viewer-top"><div><span>FRAMVIX / MOMENT</span><strong>{activeAsset.name}</strong></div><button onClick={() => setActivePhoto(null)} aria-label="Close viewer"><X size={19} /></button></div>
            <div className="client-viewer-media"><ViewerMedia asset={activeAsset} watermark={settings.screenshotWatermark} /></div>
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
