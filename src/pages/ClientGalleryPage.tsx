import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Aperture,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Image as ImageIcon,
  Images,
  LockKeyhole,
  Play,
  ShieldCheck,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { LensEvent, MediaAsset } from '../lib/types';
import { formatBytes, formatDate } from '../lib/types';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';

type Props = {
  events: LensEvent[];
  media: MediaAsset[];
  onFavorite: (asset: MediaAsset) => Promise<void>;
  onSelect: (asset: MediaAsset) => Promise<void>;
};

function GalleryMedia({ asset, onClick }: { asset: MediaAsset; onClick: () => void }) {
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
      <span className="client-photo-overlay"><span>View moment <ArrowRight size={13} /></span></span>
    </button>
  );
}


function ViewerMedia({ asset }: { asset: MediaAsset }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob]);
  return asset.mimeType.startsWith('video/')
    ? <video src={url} controls autoPlay playsInline />
    : <img src={url} alt={asset.name} />;
}

export default function ClientGalleryPage({ events, media, onFavorite, onSelect }: Props) {
  const { token = '' } = useParams();
  const [filter, setFilter] = useState<'all' | 'photos' | 'films' | 'selected'>('all');
  const [activePhoto, setActivePhoto] = useState<MediaAsset | null>(null);
  const event = events.find((item) => item.clientShareToken === token && item.clientShareEnabled);
  const assets = event ? media.filter((asset) => asset.eventId === event.id) : [];
  const images = assets.filter((asset) => asset.mimeType.startsWith('image/'));
  const films = assets.filter((asset) => asset.mimeType.startsWith('video/'));
  const selected = assets.filter((asset) => asset.clientSelected);
  const cover = assets.find((asset) => asset.id === event?.coverMediaId && asset.mimeType.startsWith('image/')) ?? images[0];
  const activeAsset = activePhoto ? assets.find((asset) => asset.id === activePhoto.id) ?? activePhoto : null;
  const visible = useMemo(() => assets.filter((asset) => {
    if (filter === 'photos') return asset.mimeType.startsWith('image/');
    if (filter === 'films') return asset.mimeType.startsWith('video/');
    if (filter === 'selected') return Boolean(asset.clientSelected);
    return true;
  }), [assets, filter]);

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

  if (!event) {
    return (
      <div className="client-gallery-shell client-link-unavailable">
        <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header>
        <div className="client-unavailable-card"><span><LockKeyhole size={25} /></span><div className="eyebrow">PRIVATE GALLERY</div><h1>This gallery is unavailable.</h1><p>The link may have been paused, regenerated or opened in a browser that does not contain the local preview data.</p><small>FRAMVIX STUDIO · PRIVATE EVENT DELIVERY</small></div>
      </div>
    );
  }

  const downloadAsset = (asset: MediaAsset) => {
    const url = URL.createObjectURL(asset.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = asset.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1800);
  };

  return (
    <div className="client-gallery-shell">
      <header className="client-gallery-header">
        <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
        <div className="client-header-right"><span><ShieldCheck size={13} /> PRIVATE CLIENT GALLERY</span><span className="client-avatar">{(event.clientName || event.name).slice(0, 1).toUpperCase()}</span></div>
      </header>

      <main className="client-gallery-main">
        <section className="client-cover">
          {cover ? (
            <div className="client-cover-image"><GalleryMedia asset={cover} onClick={() => setActivePhoto(cover)} /></div>
          ) : <div className="client-cover-empty"><Aperture size={57} /><span>FRAMVIX / YOUR STORY</span></div>}
          <div className="client-cover-shade" />
          <div className="client-cover-content">
            <div className="client-cover-kicker"><span /> A STORY CAPTURED BY FRAMVIX STUDIO</div>
            <h1>{event.clientName || event.name}</h1>
            <p>{event.galleryWelcome || 'The beautiful moments, thoughtfully captured and gathered in one place.'}</p>
            <div className="client-cover-meta"><span><CalendarDays size={14} /> {formatDate(event.date)}</span>{event.venue && <span>{event.venue}</span>}</div>
            {event.guestShareEnabled && event.guestShareToken && <a className="client-ai-button" href={'/guest/' + event.guestShareToken}><Sparkles size={15} /> Find my photos with CatEye AI <ArrowRight size={14} /></a>}
          </div>
          <div className="client-cover-index">FRAMVIX LENS <b>01 / MOMENTS</b></div>
        </section>

        <section className="client-gallery-intro">
          <div><div className="eyebrow">THE COLLECTION</div><h2>Every moment, <em>remembered.</em></h2><p>Relive the celebration, choose your favourites and keep your favourite memories close.</p></div>
          <div className="client-gallery-counts"><div><strong>{images.length}</strong><span>PHOTOGRAPHS</span></div><div><strong>{films.length}</strong><span>FILMS</span></div><div><strong>{selected.length}</strong><span>YOUR SELECTION</span></div></div>
        </section>

        <section className="client-collection">
          <div className="client-collection-toolbar">
            <div className="client-filter-tabs">
              {(['all', 'photos', 'films', 'selected'] as const).map((item) => <button key={item} className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)}>{item === 'all' ? 'All moments' : item === 'photos' ? 'Photographs' : item === 'films' ? 'Films' : 'My selection'}{item === 'selected' && selected.length > 0 && <i>{selected.length}</i>}</button>)}
            </div>
            <span className="client-results-count">{visible.length} MOMENTS</span>
          </div>
          {visible.length === 0 ? (
            <div className="client-gallery-empty"><Images size={27} /><strong>{assets.length ? 'Nothing in this selection yet.' : 'Your collection is being prepared.'}</strong><span>{assets.length ? 'Choose photographs to build your favourites.' : 'The studio will add your photographs here soon.'}</span></div>
          ) : (
            <div className="client-photo-grid">{visible.map((asset) => <GalleryMedia key={asset.id} asset={asset} onClick={() => setActivePhoto(asset)} />)}</div>
          )}
        </section>

        <section className="client-selection-callout">
          <div className="client-selection-icon"><Heart size={20} /></div>
          <div><strong>Your favourites, your story.</strong><span>Open any photograph and add it to your selection. The studio can use your choices for final delivery.</span></div>
          <span className="selection-total">{selected.length} selected</span>
        </section>
      </main>

      <footer className="client-gallery-footer"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>CAPTURED WITH CARE · DELIVERED WITH LOVE</span><small>© {new Date().getFullYear()} FRAMVIX STUDIO</small></footer>

      {activePhoto && (
        <div className="client-viewer-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setActivePhoto(null); }}>
          <section className="client-viewer" role="dialog" aria-modal="true" aria-label="Photo preview">
            <div className="client-viewer-top"><div><span>FRAMVIX / MOMENT</span><strong>{activePhoto.name}</strong></div><button onClick={() => setActivePhoto(null)} aria-label="Close viewer"><X size={19} /></button></div>
            <div className="client-viewer-media">{activeAsset && <ViewerMedia asset={activeAsset} />}</div>
            <div className="client-viewer-actions">
              <button onClick={() => onFavorite(activeAsset ?? activePhoto)} className={activeAsset?.clientFavourited ? 'is-selected' : ''}><Heart size={15} fill={activeAsset?.clientFavourited ? 'currentColor' : 'none'} /> {activeAsset?.clientFavourited ? 'Favourited' : 'Favourite'}</button>
              <button onClick={() => onSelect(activeAsset ?? activePhoto)} className={activeAsset?.clientSelected ? 'is-selected' : ''}><Check size={15} /> {activeAsset?.clientSelected ? 'Selected' : 'Select for delivery'}</button>
              {event.clientDownloadsEnabled !== false && <button onClick={() => downloadAsset(activeAsset ?? activePhoto)}><Download size={15} /> Download</button>}
            </div>
            <div className="client-viewer-foot"><span>{formatBytes(activePhoto.size)}</span><span>Selection is saved in this browser preview</span></div>
          </section>
        </div>
      )}
    </div>
  );
}
