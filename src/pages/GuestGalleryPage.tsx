import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, CircleAlert, LockKeyhole, ScanFace, ShieldCheck, Sparkles, UserRound, Mail, Smartphone } from 'lucide-react';
import type { EventGuest, LensEvent, MediaAsset } from '../lib/types';
import { DEFAULT_EVENT_SETTINGS, DEFAULT_WATERMARK_SETTINGS, formatDate, formatBytes } from '../lib/types';
import { downloadWatermarkedAsset } from '../lib/watermark';
import { findFaceMatches, loadFaceModels } from '../lib/face-engine';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';

type Props = {
  events: LensEvent[];
  media: MediaAsset[];
  onRegister: (eventId: string, guest: EventGuest) => Promise<void>;
  onSearch: (eventId: string) => Promise<void>;
  onDownload: (eventId: string) => Promise<void>;
};

function eventSlug(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
}

function GuestResultCard({ asset, distance, onDownload, downloadsEnabled }: { asset: MediaAsset; distance: number; onDownload: () => void; downloadsEnabled: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob]);
  return (
    <article className="guest-result-card">
      {url && <img src={url} alt={asset.name} />}
      <div>
        <strong>{asset.name}</strong>
        <span>Possible match · {distance.toFixed(3)}</span>
        {downloadsEnabled && <button onClick={onDownload}><CheckCircle2 size={13} /> Download photo</button>}
      </div>
    </article>
  );
}

export default function GuestGalleryPage({ events, media, onRegister, onSearch, onDownload }: Props) {
  const { token = '' } = useParams();
  const event = events.find((item) => item.guestShareToken === token && item.guestShareEnabled && item.settings?.published);
  const eventId = event?.id ?? '';
  const settings = { ...DEFAULT_EVENT_SETTINGS, ...event?.settings };
  const assets = useMemo(() => eventId ? media.filter((item) => item.eventId === eventId && !item.isHidden) : [], [eventId, media]);
  const indexed = assets.filter((item) => item.faceIndexedAt && item.faceDescriptors.length);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [searching, setSearching] = useState(false);
  const [engineState, setEngineState] = useState('Models load on this device when you start a search.');
  const [error, setError] = useState('');
  const [results, setResults] = useState<Array<{ asset: MediaAsset; distance: number }>>([]);
  const [registered, setRegistered] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [guestEmail, setGuestEmail] = useState('');

  useEffect(() => {
    setResults([]);
    setSelfie(null);
    setConsent(false);
    setError('');
    setRegistered(false);
  }, [token]);

  if (!event) {
    return <div className="client-gallery-shell client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><LockKeyhole size={25} /></span><div className="eyebrow">GUEST DISCOVERY</div><h1>This event link is unavailable.</h1><p>The event may be unpublished, the link may have expired or this local preview is being opened in another browser.</p></div></div>;
  }

  const canDownload = Boolean(event.guestDownloadsEnabled) && settings.downloadMode === 'free';
  const needsRegistration = settings.guestRegistrationRequired && !registered;

  const handleSelfie = (change: ChangeEvent<HTMLInputElement>) => {
    setSelfie(change.target.files?.[0] ?? null);
    setResults([]);
    setError('');
    change.target.value = '';
  };

  const register = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (settings.guestRequireName && !guestName.trim()) return;
    if (settings.guestRequirePhone && !guestMobile.trim()) return;
    if (settings.guestRequireEmail && !guestEmail.trim()) return;
    setRegistering(true);
    setError('');
    try {
      const guest: EventGuest = {
        id: crypto.randomUUID(),
        name: guestName.trim() || 'Guest',
        mobile: guestMobile.trim(),
        email: guestEmail.trim(),
        role: 'guest',
        adminAccess: false,
        screenshotAllowed: false,
        downloadAllowed: canDownload,
        allPhotosAllowed: false,
        blocked: false,
        accessMode: 'selfie-only',
        registeredAt: new Date().toISOString(),
        deviceLabel: navigator.userAgent.slice(0, 100),
      };
      await onRegister(event.id, guest);
      setRegistered(true);
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : 'Could not register for this event.');
    } finally {
      setRegistering(false);
    }
  };

  const search = async () => {
    if (!selfie || !consent || !indexed.length) return;
    setSearching(true);
    setError('');
    try {
      setEngineState('Loading the face recognition models…');
      await loadFaceModels((message) => setEngineState(message));
      setEngineState('Comparing your selfie with this event only…');
      const matches = await findFaceMatches(selfie, indexed.map((asset) => ({ mediaId: asset.id, descriptors: asset.faceDescriptors })), 0.55);
      const map = new Map(indexed.map((asset) => [asset.id, asset]));
      setResults(matches.flatMap((match) => {
        const asset = map.get(match.mediaId);
        return asset ? [{ asset, distance: match.distance }] : [];
      }));
      await onSearch(event.id);
      setSelfie(null);
      setConsent(false);
      setEngineState('Search complete. Results are possible matches, not identity verification.');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'The selfie search could not be completed.');
    } finally {
      setSearching(false);
    }
  };

  const download = (asset: MediaAsset) => {
    if (!canDownload) return;
    void downloadWatermarkedAsset(asset, { ...DEFAULT_WATERMARK_SETTINGS, ...event.watermark })
      .then(() => onDownload(event.id))
      .catch((downloadError: unknown) => window.alert(downloadError instanceof Error ? downloadError.message : 'Could not prepare this download.'));
  };

  return (
    <div className="guest-discovery-shell">
      <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span><ShieldCheck size={13} /> PRIVATE EVENT DISCOVERY</span></header>
      <main className="guest-discovery-main">
        {event.clientShareToken && <a className="guest-back-link" href={'/g/' + eventSlug(event.clientName || event.name) + '/' + event.clientShareToken}><ArrowLeft size={14} /> Event gallery</a>}
        <section className="guest-discovery-hero">
          <div className="guest-hero-icon"><ScanFace size={31} /></div>
          <div className="eyebrow">CAT EYE AI / GUEST DISCOVERY</div>
          <h1>Find your <em>moments.</em></h1>
          <p>Discover photographs from {event.clientName || event.name}. Your selfie is processed in this browser and is not saved.</p>
          <div className="guest-event-meta"><span><CalendarDays size={13} /> {formatDate(event.date)}</span><span>{event.name}</span></div>
        </section>

        {needsRegistration ? (
          <section className="guest-search-panel">
            <div className="guest-search-title"><strong>Before we find your photos…</strong><span>The studio requires guest registration for this event.</span></div>
            <form className="guest-registration-form" onSubmit={register}>
              {settings.guestRequireName && <label><span><UserRound size={14} /> Your name *</span><input value={guestName} onChange={(change) => setGuestName(change.target.value)} placeholder="Full name" required /></label>}
              {settings.guestRequirePhone && <label><span><Smartphone size={14} /> Mobile number *</span><input type="tel" value={guestMobile} onChange={(change) => setGuestMobile(change.target.value)} placeholder="+91…" required /></label>}
              {settings.guestRequireEmail && <label><span><Mail size={14} /> Email address *</span><input type="email" value={guestEmail} onChange={(change) => setGuestEmail(change.target.value)} placeholder="you@example.com" required /></label>}
              {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
              <button className="guest-search-button" type="submit" disabled={registering}>{registering ? 'Registering…' : <><CheckCircle2 size={15} /> Continue to photo discovery</>}</button>
            </form>
            <div className="guest-privacy-note"><ShieldCheck size={17} /><div><strong>Your details are used for this event only.</strong><span>This local preview stores your registration on the current browser workspace. Production will use event-specific access and privacy controls.</span></div></div>
          </section>
        ) : (
          <section className="guest-search-panel">
            <div className="guest-search-title"><strong>Let’s find your photos.</strong><span>One person per selfie · Front-facing photo works best</span></div>
            <label className="guest-selfie-drop" htmlFor="guest-portal-selfie">
              <input id="guest-portal-selfie" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={handleSelfie} />
              <span><UserRound size={25} /></span>
              <strong>{selfie ? selfie.name : 'Choose your selfie'}</strong>
              <small>{selfie ? formatBytes(selfie.size) + ' · Ready to search' : 'JPG, PNG or WebP · Clear, front-facing photo'}</small>
              <b>{selfie ? 'Choose another' : 'Browse photo'} <ArrowRight size={13} /></b>
            </label>
            <label className="guest-consent"><input type="checkbox" checked={consent} onChange={(change) => setConsent(change.target.checked)} /><span><strong>I agree to use this selfie for photo matching in this event.</strong><small>The selfie will be processed in memory only. It will not be saved to the gallery.</small></span></label>
            <div className="guest-engine-status"><span className={searching ? 'guest-dot is-working' : 'guest-dot'} /><span>{engineState}</span></div>
            {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
            <button className="guest-search-button" onClick={search} disabled={!selfie || !consent || !indexed.length || searching}>{searching ? 'Finding your moments…' : <><Sparkles size={15} /> Find my photos</>}</button>
            {!indexed.length && <p className="guest-no-index"><CircleAlert size={14} /> This event has no indexed photographs yet. Please contact the studio.</p>}
          </section>
        )}

        {results.length > 0 && (
          <section className="guest-matches">
            <div><div className="eyebrow">YOUR POSSIBLE MATCHES</div><h2>{results.length} moment{results.length === 1 ? '' : 's'} found.</h2><p>Please review the photos. Face matching may include incorrect or missed results.</p></div>
            <div className="guest-result-grid">{results.map(({ asset, distance }) => (
              <GuestResultCard key={asset.id} asset={asset} distance={distance} onDownload={() => download(asset)} downloadsEnabled={canDownload} />
            ))}</div>
          </section>
        )}
        <div className="guest-privacy-note"><ShieldCheck size={17} /><div><strong>Your privacy matters.</strong><span>This search is restricted to one event. Your selfie is not retained. Matches are suggestions, not identity verification.</span></div></div>
      </main>
      <footer className="client-gallery-footer"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>EVERY FRAME. FOUND IN SECONDS.</span></footer>
    </div>
  );
}
