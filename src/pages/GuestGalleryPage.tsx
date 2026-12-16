import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Download,
  Images,
  Heart,
  LockKeyhole,
  ScanFace,
  ShieldCheck,
  Sparkles,
  UserRound,
  Mail,
  Smartphone,
  XCircle,
} from 'lucide-react';
import type { EventGuest, LensEvent, MediaAsset } from '../lib/types';
import { DEFAULT_WATERMARK_SETTINGS, formatDate, formatBytes, type WatermarkSettings } from '../lib/types';
import { extractFaceDescriptors, loadFaceModels } from '../lib/face-engine';
import { supabase } from '../lib/supabase';
import DriveMediaImage from '../components/DriveMediaImage';
import { createDeliveryBlob, fetchDriveMediaBlob, triggerBlobDownload } from '../lib/drive-delivery';
import './GuestGalleryPage.css';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';
const CONSENT_NOTICE_VERSION = 'cateye-event-selfie-v1';

type Props = {
  events?: LensEvent[];
  media?: MediaAsset[];
  onRegister?: (eventId: string, guest: EventGuest) => Promise<void>;
  onSearch?: (eventId: string) => Promise<void>;
  onDownload?: (eventId: string) => Promise<void>;
};

type GuestEvent = {
  id: string;
  slug: string;
  title: string;
  cover_media_id?: string | null;
  event_date?: string | null;
  venue?: string | null;
  client_name?: string | null;
  welcome_message?: string | null;
  screenshot_watermark?: boolean;
  guest_downloads_enabled?: boolean;
  guest_registration_required?: boolean;
  guest_require_name?: boolean;
  guest_require_phone?: boolean;
  guest_require_email?: boolean;
  download_mode?: string;
  watermark?: Partial<WatermarkSettings> | null;
};

type GuestMedia = {
  id: string;
  name: string;
  mime_type: string;
  width: number | null;
  height: number | null;
};

type GuestResponse = {
  event: GuestEvent;
  access_type: 'guest' | 'individual';
  permissions?: {
    download_allowed?: boolean;
    screenshot_allowed?: boolean;
    all_photos_allowed?: boolean;
    access_mode?: 'selfie-only' | 'all-photos' | 'selected-folders';
    screenshot_watermark?: boolean;
  };
  media?: GuestMedia[];
  drive_only_media_count?: number;
  password_session?: string;
};

type GuestMatch = GuestMedia & {
  distance: number;
  download_allowed: boolean;
  screenshot_watermark: boolean;
  favorited?: boolean;
};

function sessionKey(eventToken: string) {
  return 'framvix-lens:guest-session:' + eventToken;
}

function getSessionId(eventToken: string) {
  const key = sessionKey(eventToken);
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const next = crypto.randomUUID() + '-' + crypto.randomUUID();
  sessionStorage.setItem(key, next);
  return next;
}


function GuestResultCard({
  asset,
  onDownload,
  onFavorite,
  showFavorite = true,
  label,
  token,
  sessionId,
  watermarkEnabled,
  passwordSession,
}: {
  asset: GuestMatch;
  onDownload: () => void;
  onFavorite?: () => void;
  showFavorite?: boolean;
  label?: string;
  token: string;
  sessionId: string;
  watermarkEnabled: boolean;
  passwordSession?: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  const download = async () => {
    setDownloading(true);
    setError('');
    try {
      await onDownload();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not prepare this download.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article className="guest-result-card">
      <div className="guest-result-image">
        <DriveMediaImage token={token} passwordSession={passwordSession} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
        {(watermarkEnabled) && <DriveMediaImage token={token} passwordSession={passwordSession} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" sessionId={sessionId} noticeVersion={CONSENT_NOTICE_VERSION} />}
      </div>
      <div>
        <strong>{asset.name}</strong>
        <span>{label ?? ('Possible match · ' + asset.distance.toFixed(3))}</span>
        {showFavorite && onFavorite && <button onClick={onFavorite} className={asset.favorited ? 'is-selected' : ''}><Heart size={13} fill={asset.favorited ? 'currentColor' : 'none'} /> {asset.favorited ? 'Favourited' : 'Add favourite'}</button>}
        {asset.download_allowed && <button onClick={() => void download()} disabled={downloading}><Download size={13} /> {downloading ? 'Preparing…' : 'Download photo'}</button>}
        {error && <small className="guest-error">{error}</small>}
      </div>
    </article>
  );
}

export default function GuestGalleryPage(props: Props) {
  void props;
  const { token = '' } = useParams();
  const [eventTokenResponse, setEventTokenResponse] = useState<GuestResponse | null>(null);
  const [guestAccess, setGuestAccess] = useState<GuestResponse | null>(null);
  const [individualToken, setIndividualToken] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [searching, setSearching] = useState(false);
  const [engineState, setEngineState] = useState('Your selfie is analysed on this device.');
  const [engineReady, setEngineReady] = useState(false);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [consentSaved, setConsentSaved] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [matches, setMatches] = useState<GuestMatch[]>([]);
  const [error, setError] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [passwordAttempt, setPasswordAttempt] = useState(0);
  const [passwordSession, setPasswordSession] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);

  const event = guestAccess?.event ?? eventTokenResponse?.event;
  const permissions = guestAccess?.permissions ?? {};
  const needsRegistration = !individualToken || !guestAccess || guestAccess.access_type !== 'individual';
  const coverPhoto = allPhotosPlaceholder;
  const allPhotos = guestAccess?.permissions?.all_photos_allowed && guestAccess.permissions.access_mode === 'all-photos'
    ? guestAccess.media ?? []
    : [];
  const coverPhoto = allPhotos.find((asset) => asset.id === event?.cover_media_id);
  const allPhotoMatches: GuestMatch[] = allPhotos.map((asset) => ({
    ...asset,
    distance: 0,
    download_allowed: Boolean(permissions.download_allowed && guestAccess?.event.download_mode !== 'paid' && guestAccess?.event.download_mode !== 'disabled'),
    screenshot_watermark: Boolean(permissions.screenshot_watermark),
    favorited: false,
  }));
  const requiredFields = useMemo(() => ({
    name: Boolean(event?.guest_registration_required && event?.guest_require_name !== false),
    mobile: Boolean(event?.guest_registration_required && event?.guest_require_phone),
    email: Boolean(event?.guest_registration_required && event?.guest_require_email),
  }), [event?.guest_registration_required, event?.guest_require_name, event?.guest_require_phone, event?.guest_require_email]);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      setLoading(true);
      setError('');
      setEventTokenResponse(null);
      setGuestAccess(null);
      setIndividualToken('');
      setMatches([]);
      setConsent(false);
      setConsentSaved(false);
      setPasswordRequired(false);
      if (!supabase || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        setLoading(false);
        return;
      }
      try {
        const savedPasswordSession = sessionStorage.getItem('framvix-lens:password-session:' + token) ?? '';
        const { data, error: resolveError } = await supabase.functions.invoke('gallery-access-drive', {
          body: {
            action: 'resolve',
            token,
            ...(passwordDraft ? { password: passwordDraft } : {}),
            ...(savedPasswordSession ? { password_session: savedPasswordSession } : {}),
          },
        });
        if (data?.requires_password) {
          if (!active) return;
          sessionStorage.removeItem('framvix-lens:password-session:' + token);
          setPasswordSession('');
          setPasswordRequired(true);
          setError(String(data.error || 'Enter the password shared by the studio.'));
          return;
        }
        if (resolveError || !data?.event || data.access_type !== 'guest') {
          throw new Error(data?.error || 'This event guest link is unavailable.');
        }
        if (!active) return;
        const verifiedPasswordSession = typeof data.password_session === 'string' ? data.password_session : savedPasswordSession;
        if (verifiedPasswordSession) {
          sessionStorage.setItem('framvix-lens:password-session:' + token, verifiedPasswordSession);
          setPasswordSession(verifiedPasswordSession);
        }
        setPasswordRequired(false);
        setError('');
        setEventTokenResponse(data as GuestResponse);

        const savedToken = sessionStorage.getItem('framvix-lens:individual-token:' + token) ?? '';
        if (savedToken && /^[A-Za-z0-9_-]{43}$/.test(savedToken)) {
          const { data: individualData, error: individualError } = await supabase.functions.invoke('gallery-access-drive', {
            body: { action: 'resolve', token: savedToken, ...(verifiedPasswordSession ? { password_session: verifiedPasswordSession } : {}) },
          });
          if (!individualError && individualData?.access_type === 'individual' && individualData?.event?.id === data.event.id) {
            if (!active) return;
            setIndividualToken(savedToken);
            setGuestAccess(individualData as GuestResponse);
            setSessionId(getSessionId(token));
          } else {
            sessionStorage.removeItem('framvix-lens:individual-token:' + token);
          }
        }
      } catch (bootError) {
        if (active) setError(bootError instanceof Error ? bootError.message : 'Could not open this guest gallery.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void boot();
    return () => { active = false; };
  }, [token, passwordAttempt]);

  const handleSelfieChange = (change: ChangeEvent<HTMLInputElement>) => {
    setSelfie(change.target.files?.[0] ?? null);
    setMatches([]);
    setError('');
    change.target.value = '';
  };

  const register = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (!supabase || !eventTokenResponse) return;
    if (requiredFields.name && !guestName.trim()) return;
    if (requiredFields.mobile && !guestMobile.trim()) return;
    if (requiredFields.email && !guestEmail.trim()) return;
    setRegistering(true);
    setError('');
    try {
      const { data, error: registerError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'register-guest',
          token,
          guest_name: guestName.trim(),
          mobile: guestMobile.trim(),
          email: guestEmail.trim(),
          device_label: navigator.userAgent.slice(0, 120),
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (registerError || !data?.token || !data?.event) {
        throw new Error(data?.error || registerError?.message || 'Could not register for this event.');
      }
      sessionStorage.setItem('framvix-lens:individual-token:' + token, data.token);
      setIndividualToken(data.token);
      setGuestAccess(data as GuestResponse);
      setSessionId(getSessionId(token));
      setMatches([]);
      setConsent(false);
      setConsentSaved(false);
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : 'Could not register for this event.');
    } finally {
      setRegistering(false);
    }
  };

  const search = async () => {
    if (!supabase || !individualToken || !sessionId || !selfie || !consent) return;
    setSearching(true);
    setError('');
    setMatches([]);
    try {
      if (!engineReady) {
        setEngineState('Loading the face detection and recognition models…');
        await loadFaceModels((message) => setEngineState(message));
        setEngineReady(true);
      }
      setEngineState('Analysing your selfie in this browser…');
      const scan = await extractFaceDescriptors(selfie);
      if (scan.faceCount !== 1 || scan.descriptors.length !== 1) {
        throw new Error(scan.faceCount === 0
          ? 'No face found. Try a clear, front-facing selfie.'
          : 'More than one face found. Please choose a selfie with only one person.');
      }

      const { error: consentError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'set-consent',
          token: individualToken,
          session_id: sessionId,
          notice_version: CONSENT_NOTICE_VERSION,
          accepted: true,
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (consentError) throw new Error(consentError.message || 'Could not record your consent.');

      setConsentSaved(true);
      setEngineState('Matching your one-time face descriptor against this event only…');
      const { data, error: searchError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'search-guest',
          token: individualToken,
          session_id: sessionId,
          notice_version: CONSENT_NOTICE_VERSION,
          descriptor: scan.descriptors[0],
          threshold: 0.55,
          limit: 50,
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (searchError || !Array.isArray(data?.matches)) {
        throw new Error(data?.error || searchError?.message || 'The event photo search could not be completed.');
      }
      setMatches(data.matches as GuestMatch[]);
      setSelfie(null);
      setConsent(false);
      setEngineState(data.match_count
        ? data.match_count + ' possible match(es) found. Please review each photo.'
        : 'No close matches were found. Try another clear selfie.');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'The selfie search could not be completed.');
    } finally {
      setSearching(false);
    }
  };

  const withdrawConsent = async () => {
    if (!supabase || !individualToken || !sessionId) return;
    setWithdrawing(true);
    setError('');
    try {
      const { error: consentError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'set-consent',
          token: individualToken,
          session_id: sessionId,
          notice_version: CONSENT_NOTICE_VERSION,
          accepted: false,
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (consentError) throw new Error(consentError.message || 'Could not withdraw consent.');
      setConsentSaved(false);
      setMatches([]);
      setConsent(false);
      setEngineState('Selfie-search consent withdrawn for this browser session.');
    } catch (withdrawError) {
      setError(withdrawError instanceof Error ? withdrawError.message : 'Could not withdraw consent.');
    } finally {
      setWithdrawing(false);
    }
  };

  const updateGuestFavorite = async (asset: GuestMatch) => {
    if (!supabase || !individualToken || !sessionId) return;
    setError('');
    try {
      const { data, error: favoriteError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'guest-favorite',
          token: individualToken,
          session_id: sessionId,
          notice_version: CONSENT_NOTICE_VERSION,
          media_asset_id: asset.id,
          favorited: !asset.favorited,
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (favoriteError || data?.error) {
        throw new Error(data?.error || favoriteError?.message || 'Could not update your favourites.');
      }
      setMatches((current) => current.map((item) => item.id === asset.id
        ? { ...item, favorited: !item.favorited }
        : item));
    } catch (favoriteError) {
      setError(favoriteError instanceof Error ? favoriteError.message : 'Could not update your favourites.');
    }
  };

  const download = async (asset: GuestMatch) => {
    if (!asset.download_allowed || !supabase || !individualToken || !sessionId) return;
    const watermark = { ...DEFAULT_WATERMARK_SETTINGS, ...event?.watermark };
    const source = await fetchDriveMediaBlob(individualToken, asset.id, 'download', {
      sessionId,
      noticeVersion: CONSENT_NOTICE_VERSION,
      passwordSession,
    });
    const logo = watermark.enabled
      ? await fetchDriveMediaBlob(individualToken, undefined, 'watermark', { sessionId, noticeVersion: CONSENT_NOTICE_VERSION, passwordSession })
      : null;
    const prepared = await createDeliveryBlob(source, logo, watermark);
    const baseName = asset.name.replace(/\.[^.]+$/, '') || 'framvix-photo';
    triggerBlobDownload(prepared.blob, baseName + (watermark.enabled ? '-watermarked.' : '.') + prepared.extension);
  };

  if (loading) {
    return <div className="client-gallery-shell client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><ShieldCheck size={25} /></span><div className="eyebrow">PRIVATE EVENT DISCOVERY</div><h1>Opening your event link…</h1><p>Verifying the event and your access before showing anything.</p></div></div>;
  }

  if (passwordRequired) {
    return (
      <div className="client-gallery-shell client-link-unavailable">
        <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header>
        <form className="client-unavailable-card gallery-password-gate" onSubmit={(submit) => { submit.preventDefault(); setError(''); setLoading(true); setPasswordAttempt((value) => value + 1); }}>
          <span><LockKeyhole size={25} /></span>
          <div className="eyebrow">PASSWORD-PROTECTED EVENT</div>
          <h1>Unlock your event gallery.</h1>
          <p>Enter the password shared by FRAMVIX Studio. You can still use CatEye only after your guest access is verified.</p>
          <input type="password" autoComplete="current-password" minLength={8} maxLength={128} value={passwordDraft} onChange={(change) => setPasswordDraft(change.target.value)} placeholder="Event gallery password" required />
          {error && <small role="alert">{error}</small>}
          <button className="btn-primary" type="submit" disabled={passwordDraft.length < 8}>Continue securely <ArrowRight size={14} /></button>
        </form>
      </div>
    );
  }

  if (!eventTokenResponse || !event) {
    return <div className="client-gallery-shell client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><LockKeyhole size={25} /></span><div className="eyebrow">GUEST DISCOVERY</div><h1>This event link is unavailable.</h1><p>{error || 'The event may be unpublished, the link may have been revoked or the guest discovery feature may be paused.'}</p></div></div>;
  }

  return (
    <div className="guest-discovery-shell">
      <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span><ShieldCheck size={13} /> PRIVATE EVENT DISCOVERY</span></header>
      <main className="guest-discovery-main">
        <section className="guest-discovery-hero">
          <div className="guest-hero-icon"><ScanFace size={31} /></div>
          <div className="eyebrow">CAT EYE AI / GUEST DISCOVERY</div>
          <h1>Find your <em>moments.</em></h1>
          <p>{event.welcome_message || 'Discover your photographs from ' + (event.client_name || event.title) + '. Your selfie is processed in this browser and is never uploaded.'}</p>
          <div className="guest-event-meta">{event.event_date && <span><CalendarDays size={13} /> {formatDate(event.event_date)}</span>}{event.venue && <span>{event.venue}</span>}</div>
        </section>

        {needsRegistration ? (
          <section className="guest-search-panel">
            <div className="guest-search-title"><strong>Welcome to the event gallery.</strong><span>Register this browser for private, event-scoped photo discovery.</span></div>
            <form className="guest-registration-form" onSubmit={register}>
              <label><span><UserRound size={14} /> Your name {requiredFields.name ? '*' : '(optional)'}</span><input value={guestName} onChange={(change) => setGuestName(change.target.value)} placeholder="Full name" required={requiredFields.name} maxLength={120} /></label>
              <label><span><Smartphone size={14} /> Mobile number {requiredFields.mobile ? '*' : '(optional)'}</span><input type="tel" value={guestMobile} onChange={(change) => setGuestMobile(change.target.value)} placeholder="+91…" required={requiredFields.mobile} maxLength={32} /></label>
              <label><span><Mail size={14} /> Email address {requiredFields.email ? '*' : '(optional)'}</span><input type="email" value={guestEmail} onChange={(change) => setGuestEmail(change.target.value)} placeholder="you@example.com" required={requiredFields.email} maxLength={254} /></label>
              {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
              <button className="guest-search-button" type="submit" disabled={registering}>{registering ? 'Registering…' : <><CheckCircle2 size={15} /> Continue to photo discovery</>}</button>
            </form>
            <div className="guest-privacy-note"><ShieldCheck size={17} /><div><strong>Your registration is event-specific.</strong><span>The studio can revoke your access. Your details are not used to identify you in photographs.</span></div></div>
          </section>
        ) : (
          <>
            {allPhotos.length > 0 && (
              <>
                <section className="guest-full-gallery-cover">
                  {coverPhoto && <DriveMediaImage token={individualToken} passwordSession={passwordSession} mediaAssetId={coverPhoto.id} variant="thumbnail" alt={coverPhoto.name} className="guest-full-cover-image" loading="eager" />}
                  <div className="guest-full-cover-shade" />
                  <div className="guest-full-cover-content">
                    <span>PRIVATE EVENT COLLECTION · FRAMVIX LENS</span>
                    <h2>{event.title}</h2>
                    <p>{event.welcome_message || 'The studio has shared the full event gallery with you. Explore the moments, all in one place.'}</p>
                    <div>{event.event_date && <span><CalendarDays size={13} /> {formatDate(event.event_date)}</span>}{event.venue && <span>{event.venue}</span>}</div>
                    <b>{allPhotos.length} PHOTOGRAPHS SHARED WITH YOU</b>
                  </div>
                </section>
                <section className="guest-matches guest-full-gallery-collection">
                  <div><div className="eyebrow">YOUR EVENT GALLERY</div><h2>Every moment, <em>remembered.</em></h2><p>Full gallery access has been enabled by the studio. No selfie search is needed.</p></div>
                  <div className="guest-result-grid">{allPhotoMatches.map((asset) => <GuestResultCard key={asset.id} asset={asset} token={individualToken} sessionId={sessionId} watermarkEnabled={Boolean((event?.watermark?.enabled || event?.screenshot_watermark) && event?.watermark?.logoDriveFileId)} label="Shared by FRAMVIX Studio" showFavorite={false} passwordSession={passwordSession} onDownload={() => download(asset)} />)}</div>
                </section>
              </>
            )}
            {permissions.access_mode === 'selected-folders' ? (
              <section className="guest-search-panel">
                <div className="guest-search-title"><strong>Your selected photo collections.</strong><span>Folder-specific access has not been configured for this guest yet.</span></div>
                <div className="guest-privacy-note"><ShieldCheck size={17} /><div><strong>Access remains protected.</strong><span>Contact the studio to enable selected-folder sharing. No unapproved event photos are returned.</span></div></div>
              </section>
            ) : permissions.access_mode === 'all-photos' && permissions.all_photos_allowed ? (
              <section className="guest-search-panel">
                <div className="guest-search-title"><strong>Your event photos are ready.</strong><span>The studio has granted full event-gallery access. You do not need a selfie.</span></div>
              </section>
            ) : (
              <section className="guest-search-panel">
                <div className="guest-search-title"><strong>Let’s find your photographs.</strong><span>One person per selfie · Clear, front-facing photo works best</span></div>
                <label className="guest-selfie-drop" htmlFor="guest-portal-selfie">
                  <input id="guest-portal-selfie" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={handleSelfieChange} />
                  <span><UserRound size={25} /></span>
                  <strong>{selfie ? selfie.name : 'Choose your selfie'}</strong>
                  <small>{selfie ? formatBytes(selfie.size) + ' · Ready to search' : 'JPG, PNG or WebP · One face only'}</small>
                  <b>{selfie ? 'Choose another' : 'Browse photo'} <ArrowRight size={13} /></b>
                </label>
                <label className="guest-consent"><input type="checkbox" checked={consent} onChange={(change) => setConsent(change.target.checked)} /><span><strong>I agree to use this selfie for matching in this event.</strong><small>Your selfie is processed in your browser. A one-time numeric descriptor is sent to compare with this event’s private index and is not stored. Search results are possible matches, not identity verification.</small></span></label>
                <div className="guest-engine-status"><span className={searching ? 'guest-dot is-working' : 'guest-dot'} /><span>{engineState}</span></div>
                {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
                <button className="guest-search-button" onClick={() => void search()} disabled={!selfie || !consent || searching}>{searching ? 'Finding your moments…' : <><Sparkles size={15} /> Find my photos</>}</button>
                {consentSaved && <button className="btn-text-danger" onClick={() => void withdrawConsent()} disabled={withdrawing}><XCircle size={13} /> {withdrawing ? 'Withdrawing…' : 'Withdraw selfie-search consent'}</button>}
                <div className="guest-privacy-note"><ShieldCheck size={17} /><div><strong>Your privacy matters.</strong><span>The studio stores event-photo descriptors in a private search index. Your selfie file is never sent or retained. You can withdraw selfie-search consent at any time.</span></div></div>
              </section>
            )}
            {matches.length > 0 && (
              <section className="guest-matches">
                <div><div className="eyebrow">YOUR POSSIBLE MATCHES</div><h2>{matches.length} moment{matches.length === 1 ? '' : 's'} found.</h2><p>These are suggestions, not identity verification. Please review each photograph.</p></div>
                <div className="guest-result-grid">{matches.map((asset) => <GuestResultCard key={asset.id} asset={asset} token={individualToken} sessionId={sessionId} watermarkEnabled={Boolean(event?.watermark?.enabled)} passwordSession={passwordSession} onDownload={() => download(asset)} onFavorite={() => void updateGuestFavorite(asset)} />)}</div>
              </section>
            )}
            {matches.length === 0 && consentSaved && !searching && <div className="guest-no-index"><Images size={14} /> No search results yet. Choose a selfie and start a new search.</div>}
          </>
        )}
      </main>
      <footer className="client-gallery-footer"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>EVERY FRAME. FOUND IN SECONDS.</span></footer>
    </div>
  );
}
