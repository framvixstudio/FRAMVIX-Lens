import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CalendarDays, Camera, ChevronLeft, ChevronRight, CircleAlert,
  Download, ExternalLink, Folder, Heart, Images, LockKeyhole, Mail, ShieldCheck, CircleHelp,
  Smartphone, Sparkles, UserRound, X, XCircle, ZoomIn,
} from 'lucide-react';
import type { EventGuest, LensEvent, MediaAsset } from '../lib/types';
import { DEFAULT_WATERMARK_SETTINGS, formatDate, formatBytes, type WatermarkSettings } from '../lib/types';
import { extractFaceDescriptors, loadFaceModels } from '../lib/face-engine';
import { supabase } from '../lib/supabase';
import DriveMediaImage from '../components/DriveMediaImage';
import { getWatermarkOverlayStyle } from '../lib/watermark-style';
import InstagramFollowGate from '../components/InstagramFollowGate';
import { createDeliveryBlob, fetchDriveMediaBlob, triggerBlobDownload } from '../lib/drive-delivery';
import './GuestGalleryPage.css';

const BRAND_LOGO = 'https://raw.githubusercontent.com/framvixstudio/Framvix/main/public/brand/framvix-logo-horizontal.png';
const CONSENT_NOTICE_VERSION = 'cateye-event-selfie-v1';
const EMPTY_GUEST_MEDIA: GuestMedia[] = [];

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
  event_type?: string | null;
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
  instagram_follow_required?: boolean;
  instagram_profile_url?: string | null;
  download_mode?: string;
  watermark?: Partial<WatermarkSettings> | null;
};

type GuestFolder = { id: string; name: string; color?: string; sort_order?: number };
type GuestMedia = {
  id: string;
  name: string;
  mime_type: string;
  media_type?: 'photo' | 'video';
  folder_id?: string | null;
  width: number | null;
  height: number | null;
};
type GuestResponse = {
  event: GuestEvent;
  access_type: 'guest' | 'individual';
  guest_access_id?: string | null;
  instagram_follow_confirmed?: boolean;
  link_kind?: 'guest' | 'client' | 'full-guest' | 'vip';
  guest_name?: string | null;
  permissions?: {
    download_allowed?: boolean;
    screenshot_allowed?: boolean;
    all_photos_allowed?: boolean;
    access_mode?: 'selfie-only' | 'all-photos' | 'selected-folders';
    screenshot_watermark?: boolean;
  };
  media?: GuestMedia[];
  folders?: GuestFolder[];
  drive_only_media_count?: number;
  password_session?: string;
};
type GuestMatch = GuestMedia & {
  distance: number;
  download_allowed: boolean;
  screenshot_watermark: boolean;
  favorited?: boolean;
};
type GuestDownloadRecord = { name: string; downloadedAt: string };

async function getEdgeFunctionErrorMessage(error: unknown, fallback: string): Promise<string> {
  if (!error || typeof error !== 'object') return fallback;
  const context = (error as { context?: unknown }).context;
  if (typeof Response !== 'undefined' && context instanceof Response) {
    try {
      const payload = await context.clone().json() as Record<string, unknown>;
      for (const key of ['error', 'message', 'details']) {
        const value = payload[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
      }
    } catch {
      // Fall through to the SDK message when the Edge Function did not return JSON.
    }
  }
  const message = (error as { message?: unknown }).message;
  if (typeof message === 'string' && message.trim() && message !== 'Edge Function returned a non-2xx status code') {
    return message.trim();
  }
  return fallback;
}

function guestInstagramConfirmationKey(eventId: string, guestAccessId?: string | null, fallbackToken = '') {
  return 'framvix-lens:instagram-confirmed:guest:' + eventId + ':' + (guestAccessId || fallbackToken || 'guest');
}

function hasGuestInstagramConfirmation(eventId: string, guestAccessId?: string | null, fallbackToken = '') {
  const key = guestInstagramConfirmationKey(eventId, guestAccessId, fallbackToken);
  const legacyKey = 'framvix-lens:instagram-confirmed:guest:' + fallbackToken;
  try {
    if (localStorage.getItem(key) === '1') return true;
    if (fallbackToken && (localStorage.getItem(legacyKey) === '1' || sessionStorage.getItem(legacyKey) === '1')) {
      localStorage.setItem(key, '1');
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function saveGuestInstagramConfirmation(eventId: string, guestAccessId?: string | null, fallbackToken = '') {
  const key = guestInstagramConfirmationKey(eventId, guestAccessId, fallbackToken);
  try {
    localStorage.setItem(key, '1');
    if (fallbackToken) sessionStorage.setItem('framvix-lens:instagram-confirmed:guest:' + fallbackToken, '1');
  } catch {
    // Keep the in-memory confirmation state when storage is unavailable.
  }
}

function getSessionId(eventToken: string) {
  const key = 'framvix-lens:guest-session:' + eventToken;
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const next = crypto.randomUUID() + '-' + crypto.randomUUID();
  sessionStorage.setItem(key, next);
  return next;
}

function CameraCapture({
  active,
  selfie,
  onStart,
  onCapture,
  onClear,
  busy,
}: {
  active: boolean;
  selfie: File | null;
  onStart: () => void;
  onCapture: (blob: Blob) => void;
  onClear: () => void;
  busy: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const start = async () => {
      setCameraError('');
      setCameraReady(false);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera is not available in this browser. Open this gallery over HTTPS on a supported device.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            setCameraReady(true);
          }
        }
      } catch (error) {
        setCameraError(error instanceof Error && error.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow camera access in your browser settings and try again.'
          : 'Could not start the front camera. Check camera permission and close other camera apps.');
      }
    };
    void start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraReady(false);
    };
  }, [active]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        video.videoWidth < 160 || video.videoHeight < 160) {
      setCameraError('The front camera is still preparing a clear frame. Wait for CAMERA READY and try again.');
      setCameraReady(false);
      return;
    }

    try {
      // Match the visible 4:3 camera viewport. Capturing the entire landscape
      // sensor frame can make the face much smaller than it appears on screen.
      const sourceWidth = video.videoWidth;
      const sourceHeight = video.videoHeight;
      const targetAspect = 4 / 3;
      const sourceAspect = sourceWidth / sourceHeight;
      let sx = 0;
      let sy = 0;
      let sw = sourceWidth;
      let sh = sourceHeight;

      if (sourceAspect > targetAspect) {
        sw = sourceHeight * targetAspect;
        sx = (sourceWidth - sw) / 2;
      } else if (sourceAspect < targetAspect) {
        sh = sourceWidth / targetAspect;
        sy = (sourceHeight - sh) / 2;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sw));
      canvas.height = Math.max(1, Math.round(sh));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) {
        setCameraError('This browser could not prepare the selfie. Please try again.');
        return;
      }

      context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (value) => value ? resolve(value) : reject(new Error('Could not capture the selfie.')),
          'image/jpeg',
          0.94,
        );
      });
      if (blob.size < 8_000) {
        throw new Error('The captured frame looks blank or too small. Check camera permission and lighting, then retake.');
      }
      setCameraError('');
      onCapture(blob);
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : 'Could not capture the selfie. Please try again.');
    }
  };

  return (
    <section className="guest-camera-panel">
      <div className="guest-camera-heading">
        <span className="guest-camera-icon"><Camera size={20} /></span>
        <div><strong>Live selfie recognition</strong><small>Use your front camera or choose a clear selfie. Face analysis stays on this device.</small></div>
      </div>
      {active ? (
        <div className="guest-camera-preview">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Live front camera preview" onLoadedData={() => setCameraReady(true)} onPlaying={() => setCameraReady(true)} />
          <span className="guest-camera-guide" />
          <span className={'guest-camera-live' + (cameraReady ? '' : ' is-preparing')}><i /> {cameraReady ? 'CAMERA READY' : 'PREPARING CAMERA'}</span>
          <button type="button" className="guest-camera-capture" onClick={() => void capture()} disabled={busy || !cameraReady}><Camera size={17} /> Capture selfie</button>
          <label className="guest-camera-upload"><Images size={14} /> Use a selfie photo instead<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" capture="user" disabled={busy} onChange={(change) => { const file = change.target.files?.[0]; if (file) { if (!file.type.startsWith('image/')) setCameraError('Choose a JPG, PNG, WebP or AVIF selfie.'); else if (file.size > 12 * 1024 * 1024) setCameraError('Choose a selfie smaller than 12 MB.'); else { setCameraError(''); onCapture(file); } } change.target.value = ''; }} /></label>
        </div>
      ) : (
        <div className={'guest-camera-idle' + (selfie ? ' has-selfie' : '')}>
          <span className="guest-camera-user"><UserRound size={34} /></span>
          {selfie ? <><strong>Selfie captured</strong><small>{formatBytes(selfie.size)} · Stored only in this page's memory</small></> : <><strong>Ready for your selfie?</strong><small>Face the camera, keep your face in the frame and use good lighting.</small></>}
          <div className="guest-camera-actions">
            <button type="button" className="guest-search-button" onClick={onStart} disabled={busy}><Camera size={15} /> {selfie ? 'Retake selfie' : 'Open front camera'}</button>
            <label className="guest-camera-upload"><Images size={14} /> Choose a selfie photo<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" capture="user" disabled={busy} onChange={(change) => { const file = change.target.files?.[0]; if (file) { if (!file.type.startsWith('image/')) setCameraError('Choose a JPG, PNG, WebP or AVIF selfie.'); else if (file.size > 12 * 1024 * 1024) setCameraError('Choose a selfie smaller than 12 MB.'); else { setCameraError(''); onCapture(file); } } change.target.value = ''; }} /></label>
            {selfie && <button type="button" className="guest-camera-clear" onClick={onClear}>Remove selfie</button>}
          </div>
        </div>
      )}
      {cameraError && <div className="guest-error"><CircleAlert size={14} />{cameraError}</div>}
    </section>
  );
}

function GuestPhotoCard({
  asset,
  token,
  sessionId,
  passwordSession,
  watermarkEnabled,
  watermarkStyle,
  label,
  onOpen,
  onDownload,
  onFavorite,
  downloading,
}: {
  asset: GuestMatch;
  token: string;
  sessionId: string;
  passwordSession?: string;
  watermarkEnabled: boolean;
  watermarkStyle: CSSProperties;
  label?: string;
  onOpen: () => void;
  onDownload: () => void;
  onFavorite?: () => void;
  downloading: boolean;
}) {
  return (
    <article className="guest-photo-card">
      <button type="button" className="guest-photo-image" onClick={onOpen} aria-label={'View ' + asset.name}>
        <DriveMediaImage token={token} passwordSession={passwordSession} sessionId={sessionId} noticeVersion={CONSENT_NOTICE_VERSION} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
        {watermarkEnabled && <DriveMediaImage token={token} passwordSession={passwordSession} sessionId={sessionId} noticeVersion={CONSENT_NOTICE_VERSION} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={watermarkStyle} />}
        <span className="guest-photo-zoom"><ZoomIn size={17} /></span>
      </button>
      <div className="guest-photo-actions">
        {onFavorite && <button type="button" onClick={onFavorite} className={asset.favorited ? 'is-active' : ''} aria-label={asset.favorited ? 'Remove favourite' : 'Add favourite'}><Heart size={17} fill={asset.favorited ? 'currentColor' : 'none'} /></button>}
        <span title={label || asset.name}>{label || asset.name}</span>
        {asset.download_allowed && <button type="button" onClick={onDownload} disabled={downloading} aria-label="Download photo"><Download size={17} /></button>}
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
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [searching, setSearching] = useState(false);
  const [engineState, setEngineState] = useState('Your selfie is analysed privately on this device.');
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
  const passwordDraftRef = useRef('');
  const [passwordAttempt, setPasswordAttempt] = useState(0);
  const [passwordSession, setPasswordSession] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [instagramConfirmed, setInstagramConfirmed] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('all');
  const [activePhoto, setActivePhoto] = useState<GuestMatch | null>(null);
  const [viewerImageSize, setViewerImageSize] = useState<{ width: number; height: number } | null>(null);
  const [downloadingId, setDownloadingId] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpExpanded, setHelpExpanded] = useState(false);
  const [downloadHistory, setDownloadHistory] = useState<GuestDownloadRecord[]>([]);
  const downloadHistoryKey = 'framvix-lens:guest-downloads:' + token;
  const guestProfileKey = 'framvix-lens:guest-profile:' + token;
  const individualTokenKey = 'framvix-lens:individual-token:' + token;

  useEffect(() => {
    try {
      const legacyProfile = sessionStorage.getItem(guestProfileKey);
      const savedProfile = localStorage.getItem(guestProfileKey) ?? legacyProfile ?? '{}';
      if (legacyProfile && !localStorage.getItem(guestProfileKey)) localStorage.setItem(guestProfileKey, legacyProfile);
      const saved = JSON.parse(savedProfile) as Record<string, unknown>;
      if (typeof saved.name === 'string') setGuestName(saved.name);
      if (typeof saved.mobile === 'string') setGuestMobile(saved.mobile);
      if (typeof saved.email === 'string') setGuestEmail(saved.email);
    } catch {
      // Keep the guest form empty if this browser has no saved profile details.
    }
  }, [guestProfileKey]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(downloadHistoryKey) ?? '[]') as unknown;
      setDownloadHistory(Array.isArray(saved) ? saved.filter((item): item is GuestDownloadRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as GuestDownloadRecord).name === 'string' && typeof (item as GuestDownloadRecord).downloadedAt === 'string')
      ).slice(0, 30) : []);
    } catch {
      setDownloadHistory([]);
    }
  }, [downloadHistoryKey]);

  const event = guestAccess?.event ?? eventTokenResponse?.event;
  const permissions = guestAccess?.permissions ?? {};
  const registered = Boolean(individualToken && guestAccess?.access_type === 'individual');
  const linkKind = guestAccess?.link_kind ?? eventTokenResponse?.link_kind ?? 'guest';
  const allPhotos = permissions.all_photos_allowed && permissions.access_mode === 'all-photos'
    ? guestAccess?.media ?? EMPTY_GUEST_MEDIA
    : EMPTY_GUEST_MEDIA;
  const folders = guestAccess?.folders ?? [];
  const fullGuestDownloadsEnabled = linkKind === 'full-guest' &&
    permissions.access_mode === 'all-photos' && permissions.all_photos_allowed === true &&
    event?.guest_downloads_enabled === true && event?.download_mode === 'client-only';
  const allPhotoMatches: GuestMatch[] = useMemo(() => allPhotos.map((asset) => ({
    ...asset,
    distance: 0,
    download_allowed: Boolean((permissions.download_allowed || fullGuestDownloadsEnabled) && event?.download_mode !== 'paid' && event?.download_mode !== 'disabled'),
    screenshot_watermark: Boolean(permissions.screenshot_watermark),
  })), [allPhotos, permissions.download_allowed, permissions.screenshot_watermark, event?.download_mode, fullGuestDownloadsEnabled]);
  const visiblePhotos = useMemo(() => selectedFolder === 'all'
    ? allPhotoMatches
    : allPhotoMatches.filter((asset) => asset.folder_id === selectedFolder), [allPhotoMatches, selectedFolder]);
  const allPhotosMode = permissions.access_mode === 'all-photos' && permissions.all_photos_allowed;
  const viewerPhotos = useMemo(() => allPhotosMode ? visiblePhotos : matches, [allPhotosMode, visiblePhotos, matches]);
  const activePhotoIndex = activePhoto ? viewerPhotos.findIndex((asset) => asset.id === activePhoto.id) : -1;
  const viewerImageRatio = viewerImageSize
    ? viewerImageSize.width / viewerImageSize.height
    : (activePhoto?.width && activePhoto?.height ? activePhoto.width / activePhoto.height : 3 / 4);
  const viewerViewportWidth = typeof window === 'undefined' ? 390 : window.innerWidth;
  const viewerViewportHeight = typeof window === 'undefined' ? 844 : window.innerHeight;
  const viewerAvailableWidth = Math.max(180, Math.min(1000, viewerViewportWidth - 54));
  const viewerAvailableHeight = Math.max(220, viewerViewportHeight - 230);
  const viewerFrameWidth = Math.max(160, Math.min(viewerAvailableWidth, viewerAvailableHeight * viewerImageRatio));
  const viewerFrameHeight = viewerFrameWidth / viewerImageRatio;
  const viewerFrameStyle: CSSProperties = { width: viewerFrameWidth + 'px', height: viewerFrameHeight + 'px' };
  useEffect(() => {
    setViewerImageSize(null);
  }, [activePhoto?.id]);
  const navigateViewerPhoto = useCallback((direction: -1 | 1) => {
    if (activePhotoIndex < 0) return;
    const nextIndex = Math.min(viewerPhotos.length - 1, Math.max(0, activePhotoIndex + direction));
    if (nextIndex !== activePhotoIndex) setActivePhoto(viewerPhotos[nextIndex]);
  }, [activePhotoIndex, viewerPhotos]);
  useEffect(() => {
    if (!activePhoto) return;
    const handleViewerKeys = (keyboard: KeyboardEvent) => {
      if (keyboard.key === 'Escape') setActivePhoto(null);
      if (keyboard.key === 'ArrowLeft') { keyboard.preventDefault(); navigateViewerPhoto(-1); }
      if (keyboard.key === 'ArrowRight') { keyboard.preventDefault(); navigateViewerPhoto(1); }
    };
    window.addEventListener('keydown', handleViewerKeys);
    return () => window.removeEventListener('keydown', handleViewerKeys);
  }, [activePhoto, navigateViewerPhoto]);
  const coverFallbackMediaAssetIds = useMemo(() => allPhotos.filter((asset) => asset.id !== event?.cover_media_id).slice(0, 6).map((asset) => asset.id), [allPhotos, event?.cover_media_id]);
  const requiredFields = useMemo(() => ({
    name: Boolean(event?.guest_registration_required && event?.guest_require_name !== false),
    mobile: Boolean(event?.guest_registration_required && event?.guest_require_phone),
    email: Boolean(event?.guest_registration_required && event?.guest_require_email),
  }), [event?.guest_registration_required, event?.guest_require_name, event?.guest_require_phone, event?.guest_require_email]);
  const watermarkSettings: WatermarkSettings = { ...DEFAULT_WATERMARK_SETTINGS, ...event?.watermark };
  const watermarkEnabled = Boolean((watermarkSettings.enabled || event?.screenshot_watermark || permissions.screenshot_watermark) && watermarkSettings.logoDriveFileId);
  const watermarkStyle = getWatermarkOverlayStyle(watermarkSettings);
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
      setRegistrationOpen(false);
      setInstagramConfirmed(false);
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
            ...(passwordDraftRef.current ? { password: passwordDraftRef.current } : {}),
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
        if (resolveError || !data?.event || !['guest', 'individual'].includes(data.access_type)) {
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
        if (data.access_type === 'individual') {
          // Direct VIP links are already scoped to an all-photo guest record and need no registration step.
          setIndividualToken(token);
          setGuestAccess(data as GuestResponse);
          setSessionId(getSessionId(token));
          setGuestName(typeof data.guest_name === 'string' && data.guest_name.trim() ? data.guest_name : (data.link_kind === 'vip' ? 'VIP Guest' : 'Guest'));
          setInstagramConfirmed(data.instagram_follow_confirmed === true || hasGuestInstagramConfirmation(data.event.id, data.guest_access_id, token));
        }
        const legacySavedToken = sessionStorage.getItem(individualTokenKey) ?? '';
        const savedToken = localStorage.getItem(individualTokenKey) ?? legacySavedToken;
        if (legacySavedToken && !localStorage.getItem(individualTokenKey)) localStorage.setItem(individualTokenKey, legacySavedToken);
        if (data.access_type === 'guest' && savedToken && /^[A-Za-z0-9_-]{43}$/.test(savedToken)) {
          const { data: individualData, error: individualError } = await supabase.functions.invoke('gallery-access-drive', {
            body: { action: 'resolve', token: savedToken, ...(verifiedPasswordSession ? { password_session: verifiedPasswordSession } : {}) },
          });
          if (!individualError && individualData?.access_type === 'individual' && individualData?.event?.id === data.event.id) {
            if (!active) return;
            setIndividualToken(savedToken);
            setGuestAccess(individualData as GuestResponse);
            setGuestName(typeof individualData.guest_name === 'string' && individualData.guest_name.trim() ? individualData.guest_name : 'Guest');
            setSessionId(getSessionId(token));
            setInstagramConfirmed(individualData.instagram_follow_confirmed === true || hasGuestInstagramConfirmation(individualData.event.id, individualData.guest_access_id, savedToken));
          } else {
            localStorage.removeItem(individualTokenKey);
            sessionStorage.removeItem(individualTokenKey);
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
  }, [token, individualTokenKey, passwordAttempt]);

  const switchGuest = () => {
    try {
      localStorage.removeItem(individualTokenKey);
      localStorage.removeItem(guestProfileKey);
      sessionStorage.removeItem(individualTokenKey);
      sessionStorage.removeItem(guestProfileKey);
      sessionStorage.removeItem('framvix-lens:guest-session:' + token);
      if (individualToken) sessionStorage.removeItem('framvix-lens:instagram-confirmed:guest:' + individualToken);
    } catch {
      // Keep the gallery responsive even when browser storage is unavailable.
    }
    setProfileOpen(false);
    setIndividualToken('');
    setGuestAccess(null);
    setGuestName('');
    setGuestMobile('');
    setGuestEmail('');
    setSessionId('');
    setSelfie(null);
    setMatches([]);
    setConsent(false);
    setConsentSaved(false);
    setInstagramConfirmed(false);
    setCameraActive(false);
    setError('');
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
        const message = registerError
          ? await getEdgeFunctionErrorMessage(registerError, 'Could not register for this event. Please reopen the latest guest link and try again.')
          : (typeof data?.error === 'string' ? data.error : 'Could not register for this event.');
        throw new Error(message);
      }
      const { data: resolvedGuest, error: resolveGuestError } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'resolve',
          token: data.token,
          ...(passwordSession ? { password_session: passwordSession } : {}),
        },
      });
      if (resolveGuestError || resolvedGuest?.access_type !== 'individual' || resolvedGuest?.event?.id !== eventTokenResponse.event.id) {
        const message = resolveGuestError
          ? await getEdgeFunctionErrorMessage(resolveGuestError, 'Your guest registration succeeded, but the gallery could not be opened. Reopen the latest event link and try again.')
          : (typeof resolvedGuest?.error === 'string' ? resolvedGuest.error : 'Your guest registration succeeded, but the gallery could not be opened. Reopen the latest event link and try again.');
        throw new Error(message);
      }
      localStorage.setItem(individualTokenKey, data.token);
      localStorage.setItem(guestProfileKey, JSON.stringify({ name: guestName.trim(), mobile: guestMobile.trim(), email: guestEmail.trim() }));
      setIndividualToken(data.token);
      const registeredResponse: GuestResponse = {
        ...(resolvedGuest as GuestResponse),
        guest_name: guestName.trim() || (resolvedGuest.guest_name as string | undefined) || 'Guest',
        event: { ...eventTokenResponse.event, ...(resolvedGuest.event as GuestEvent) },
      };
      setGuestAccess(registeredResponse);
      setSessionId(getSessionId(token));
      setMatches([]);
      setConsent(false);
      setConsentSaved(false);
      setRegistrationOpen(false);
      setInstagramConfirmed(registeredResponse.instagram_follow_confirmed === true || hasGuestInstagramConfirmation(registeredResponse.event.id, registeredResponse.guest_access_id, data.token));
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : 'Could not register for this event.');
    } finally {
      setRegistering(false);
    }
  };

  const captureSelfie = (blob: Blob) => {
    const file = new File([blob], 'framvix-live-selfie.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    setSelfie(file);
    setMatches([]);
    setError('');
    setCameraActive(false);
  };

  const startCamera = () => {
    setSelfie(null);
    setError('');
    setCameraActive(true);
  };

  const search = async () => {
    if (!supabase || !individualToken || !sessionId || !selfie || !consent) return;
    setSearching(true);
    setError('');
    setMatches([]);
    setCameraActive(false);
    try {
      if (!engineReady) {
        setEngineState('Loading face detection and recognition models…');
        await loadFaceModels((message) => setEngineState(message));
        setEngineReady(true);
      }
      setEngineState('Preparing your selfie for fast on-device AI analysis…');
      const scan = await extractFaceDescriptors(selfie, {
        maxDimension: 1280,
        preferTinyDetector: true,
        onProgress: setEngineState,
      });
      if (scan.faceCount !== 1 || scan.descriptors.length !== 1) {
        throw new Error(scan.faceCount === 0
          ? 'No face found. Open the camera again and look straight into it.'
          : 'More than one face found. Please capture a selfie with only one person.');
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
          threshold: 0.6,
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
        ? data.match_count + ' possible match(es) found. Review the photos below.'
        : 'Your face was detected, but no close match was found in the photos currently indexed for this event. Ask the studio to finish indexing the remaining photos, or try a clearer front-facing selfie.');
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
      if (favoriteError || data?.error) throw new Error(data?.error || favoriteError?.message || 'Could not update your favourites.');
      setMatches((current) => current.map((item) => item.id === asset.id ? { ...item, favorited: !item.favorited } : item));
    } catch (favoriteError) {
      setError(favoriteError instanceof Error ? favoriteError.message : 'Could not update your favourites.');
    }
  };

  const download = async (asset: GuestMatch) => {
    if (!asset.download_allowed || !supabase || !individualToken || !sessionId) return;
    setDownloadingId(asset.id);
    setError('');
    try {
      const storedWatermark: WatermarkSettings = { ...DEFAULT_WATERMARK_SETTINGS, ...event?.watermark };
      const watermark: WatermarkSettings = {
        ...storedWatermark,
        enabled: Boolean(storedWatermark.enabled && storedWatermark.logoDriveFileId),
      };
      const source = await fetchDriveMediaBlob(individualToken, asset.id, 'download', {
        sessionId, noticeVersion: CONSENT_NOTICE_VERSION, passwordSession,
      });
      const logo = watermark.enabled
        ? await fetchDriveMediaBlob(individualToken, undefined, 'watermark', { sessionId, noticeVersion: CONSENT_NOTICE_VERSION, passwordSession })
        : null;
      const prepared = await createDeliveryBlob(source, logo, watermark);
      const baseName = asset.name.replace(/\.[^.]+$/, '') || 'framvix-photo';
      triggerBlobDownload(prepared.blob, baseName + (watermark.enabled ? '-watermarked.' : '.') + prepared.extension);
      const nextHistory = [{ name: asset.name, downloadedAt: new Date().toISOString() }, ...downloadHistory].slice(0, 30);
      setDownloadHistory(nextHistory);
      try { localStorage.setItem(downloadHistoryKey, JSON.stringify(nextHistory)); } catch { /* Device storage may be full; download itself has already succeeded. */ }
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not prepare this download.');
    } finally {
      setDownloadingId('');
    }
  };

  const closeViewer = () => setActivePhoto(null);
  const instagramPassed = !event?.instagram_follow_required || instagramConfirmed;

  if (loading) {
    return <div className="guest-portal-loading"><div className="guest-brand-mark"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></div><div className="guest-loading-spinner" /><strong>Opening your event gallery…</strong><span>Verifying your private access.</span></div>;
  }

  if (passwordRequired) {
    return (
      <div className="client-gallery-shell client-link-unavailable">
        <header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header>
        <form className="client-unavailable-card gallery-password-gate" onSubmit={(submit) => { submit.preventDefault(); setError(''); setLoading(true); setPasswordAttempt((value) => value + 1); }}>
          <span><LockKeyhole size={25} /></span><div className="eyebrow">PASSWORD-PROTECTED EVENT</div>
          <h1>Unlock your event gallery.</h1><p>Enter the password shared by FRAMVIX Studio.</p>
          <input type="password" autoComplete="current-password" minLength={8} maxLength={128} value={passwordDraft} onChange={(change) => { passwordDraftRef.current = change.target.value; setPasswordDraft(change.target.value); }} placeholder="Event gallery password" required />
          {error && <small role="alert">{error}</small>}
          <button className="btn-primary" type="submit" disabled={passwordDraft.length < 8}>Continue securely <ArrowRight size={14} /></button>
        </form>
      </div>
    );
  }

  if (!eventTokenResponse || !event) {
    return <div className="client-gallery-shell client-link-unavailable"><header className="client-gallery-header"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /></header><div className="client-unavailable-card"><span><LockKeyhole size={25} /></span><div className="eyebrow">GUEST GALLERY</div><h1>This event link is unavailable.</h1><p>{error || 'The event may be unpublished or the guest link may have been revoked.'}</p></div></div>;
  }

  if (registered && event.instagram_follow_required && !instagramPassed) {
    return <div className="guest-portal-shell"><InstagramFollowGate profileUrl={event.instagram_profile_url || ''} eventName={event.title} onContinue={async () => {
      if (!supabase || !individualToken) throw new Error('Your guest session is unavailable. Reopen the latest event link and register again.');
      const { data, error: confirmationError } = await supabase.functions.invoke('gallery-access-drive', {
        body: { action: 'confirm-instagram', token: individualToken, ...(passwordSession ? { password_session: passwordSession } : {}) },
      });
      if (confirmationError || data?.confirmed !== true) {
        throw new Error(data?.error || confirmationError?.message || 'Could not save your Instagram confirmation. Please try again.');
      }
      saveGuestInstagramConfirmation(event.id, guestAccess?.guest_access_id, individualToken);
      setInstagramConfirmed(true);
    }} /></div>;
  }

  if (!registered) {
    return (
      <div className="guest-portal-shell guest-landing-shell">
        <header className="guest-landing-header">
          <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
          <div className="guest-landing-header-right"><a className="guest-main-site-link" href="https://framvix.in" target="_blank" rel="noopener noreferrer">Main website <ExternalLink size={13} /></a><span><ShieldCheck size={13} /> SECURE EVENT GALLERY</span><span className="guest-landing-avatar">{(event.client_name || 'F').slice(0,1).toUpperCase()}</span></div>
        </header>
        <main className="guest-event-landing">
          {event.cover_media_id && <div className="guest-landing-photo"><DriveMediaImage token={token} mediaAssetId={event.cover_media_id} fallbackMediaAssetIds={coverFallbackMediaAssetIds} variant="thumbnail" alt={event.title + ' event cover'} loading="eager" /></div>}
          <div className="guest-landing-shade" />
          <div className="guest-landing-content">
            <div className="guest-landing-kicker"><span /> FRAMVIX STUDIO <i /> PRIVATE EVENT COLLECTION</div>
            <h1>{event.client_name || event.title}</h1>
            <p className="guest-landing-message">{event.welcome_message || 'The beautiful moments, thoughtfully captured and gathered in one place.'}</p>
            {(event.event_date || event.venue) && <div className="guest-landing-meta">{event.event_date && <span><CalendarDays size={13} /> {formatDate(event.event_date)}</span>}{event.venue && <span>{event.venue}</span>}</div>}
            <button type="button" className="guest-view-gallery-button" onClick={() => setRegistrationOpen(true)}>OPEN YOUR COLLECTION <ArrowRight size={17} /></button>
          </div>
          <div className="guest-landing-index"><span>CAPTURED WITH CARE</span><strong>01 / MOMENTS</strong></div>
        </main>
        <section className="guest-landing-intro">
          <div className="eyebrow">A PRIVATE COLLECTION, MADE FOR YOU</div>
          <h2>Every moment, remembered.</h2>
          <p>Explore the photographs from your event in a calm, private space — thoughtfully captured and shared by FRAMVIX Studio.</p>
          <div className="guest-landing-access-note"><ShieldCheck size={15} /><span>{linkKind === 'full-guest' ? 'Register once to browse every photograph in this event.' : 'Register to open your private event photo experience.'}</span></div>
        </section>
        <div className="guest-landing-app-dock">
          <span><ShieldCheck size={15} /> PRIVATE EVENT ACCESS</span>
          <button type="button" onClick={() => setRegistrationOpen(true)}>OPEN GALLERY <ArrowRight size={15} /></button>
        </div>
        {registrationOpen && (
          <div className="guest-sheet-backdrop" onMouseDown={(click) => { if (click.target === click.currentTarget) setRegistrationOpen(false); }}>
            <section className="guest-registration-sheet" role="dialog" aria-modal="true" aria-labelledby="guest-registration-title">
              <button type="button" className="guest-sheet-close" onClick={() => setRegistrationOpen(false)} aria-label="Close registration"><X size={20} /></button>
              <div className="guest-sheet-handle" />
              <div className="eyebrow">JOIN PHOTO GALLERY</div>
              <h2 id="guest-registration-title">{event.title}</h2>
              <p>Please register to see the event photos. Your access is private to this event.</p>
              <form className="guest-registration-form" onSubmit={register}>
                <label><span><UserRound size={15} /> Name{requiredFields.name ? ' *' : ' (optional)'}</span><input autoComplete="name" value={guestName} onChange={(change) => setGuestName(change.target.value)} placeholder="Your full name" required={requiredFields.name} maxLength={120} /></label>
                <label><span><Smartphone size={15} /> Mobile{requiredFields.mobile ? ' *' : ' (optional)'}</span><input type="tel" autoComplete="tel" value={guestMobile} onChange={(change) => setGuestMobile(change.target.value)} placeholder="+91  Enter your mobile number" required={requiredFields.mobile} maxLength={32} /></label>
                {requiredFields.email && <label><span><Mail size={15} /> Email address *</span><input type="email" autoComplete="email" value={guestEmail} onChange={(change) => setGuestEmail(change.target.value)} placeholder="you@example.com" required maxLength={254} /></label>}
                {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
                <button className="guest-search-button" type="submit" disabled={registering}>{registering ? 'Registering…' : <>Continue <ArrowRight size={16} /></>}</button>
              </form>
              <div className="guest-privacy-note"><ShieldCheck size={16} /><span>Your registration is linked to this event only. The studio can revoke your access.</span></div>
              <div className="guest-sheet-footer">FRAMVIX STUDIO · PRIVATE EVENT ACCESS</div>
            </section>
          </div>
        )}
      </div>
    );
  }

  const displayName = guestName.trim() || 'Guest';
  return (
    <div className="guest-portal-shell guest-dashboard-shell">
      <header className="guest-dashboard-header" id="guest-dashboard-top">
        <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
        <a className="guest-main-site-link guest-dashboard-main-site-link" href="https://framvix.in" target="_blank" rel="noopener noreferrer">Main website <ExternalLink size={13} /></a>
        <button type="button" className="guest-profile-button" title="Guest profile" aria-label="Open guest profile" onClick={() => setProfileOpen(true)}><span>{displayName.slice(0,1).toUpperCase()}</span><small>Profile</small></button>
      </header>
      <main className="guest-dashboard-main">
        <section className="guest-dashboard-hero">
          {event.cover_media_id && <DriveMediaImage token={token} mediaAssetId={event.cover_media_id} fallbackMediaAssetIds={coverFallbackMediaAssetIds} variant="thumbnail" alt={event.title + ' event cover'} loading="eager" />}
          <div className="guest-dashboard-hero-shade" />
          <div className="guest-dashboard-hero-copy">
            <div className="eyebrow">{linkKind === 'vip' ? 'VIP PRIVATE ACCESS' : linkKind === 'full-guest' ? 'FULL EVENT COLLECTION' : allPhotosMode ? 'GUEST GALLERY' : 'FRAMVIX CATEYE AI'}</div>
            <h1>{event.client_name || event.title}</h1>
            <p>{event.welcome_message || 'Every moment, thoughtfully captured.'}</p>
            {(event.event_date || event.venue) && <div>{event.event_date && <span><CalendarDays size={13} /> {formatDate(event.event_date)}</span>}{event.venue && <span>{event.venue}</span>}</div>}
          </div>
          <span className="guest-dashboard-hero-index">FRAMVIX STUDIO <strong>01 / MOMENTS</strong></span>
        </section>
        <section className="guest-dashboard-welcome">
          <div className="eyebrow">WELCOME,</div>
          <h1>{displayName}</h1>
          <div className="guest-event-name"><CalendarDays size={16} /> {event.title}</div>
        </section>
        <section className="guest-dashboard-stats">
          <div><strong>{allPhotosMode ? allPhotos.length.toLocaleString('en-IN') : matches.length.toLocaleString('en-IN')}</strong><span>{allPhotosMode ? 'Photographs' : 'Possible Matches'}</span></div>
          <div><strong>{allPhotosMode ? folders.length.toLocaleString('en-IN') : 'AI'}</strong><span>{allPhotosMode ? 'Collections' : 'Live Selfie'}</span></div>
          <div><strong>{linkKind === 'vip' ? 'VIP' : allPhotosMode ? 'FULL' : 'GUEST'}</strong><span>Access Type</span></div>
        </section>

        {allPhotosMode ? (
          <>
            <div className="guest-dashboard-section-heading" id="guest-collection"><div><div className="eyebrow">YOUR EVENT COLLECTION</div><h2>Browse your photos</h2></div><span>{allPhotos.length} PHOTOS</span></div>
            <div className="guest-folder-tabs" role="tablist" aria-label="Photo collections">
              <button type="button" role="tab" aria-selected={selectedFolder === 'all'} className={selectedFolder === 'all' ? 'is-active' : ''} onClick={() => setSelectedFolder('all')}><Folder size={15} /> All Photos</button>
              {folders.map((folder) => <button type="button" role="tab" aria-selected={selectedFolder === folder.id} className={selectedFolder === folder.id ? 'is-active' : ''} key={folder.id} onClick={() => setSelectedFolder(folder.id)}><Folder size={15} /> {folder.name}</button>)}
            </div>
            {visiblePhotos.length > 0 ? (
              <div className="guest-dashboard-photo-grid">
                {visiblePhotos.map((asset) => (
                  <GuestPhotoCard key={asset.id} asset={asset} token={individualToken} sessionId={sessionId} passwordSession={passwordSession} watermarkEnabled={watermarkEnabled} watermarkStyle={watermarkStyle} label={asset.name} onOpen={() => setActivePhoto(asset)} onDownload={() => void download(asset)} downloading={downloadingId === asset.id} />
                ))}
              </div>
            ) : (
              <div className="guest-dashboard-empty"><Images size={26} /><strong>{allPhotos.length ? 'No photos in this collection yet.' : 'Your gallery is being prepared.'}</strong><span>{allPhotos.length ? 'Choose another folder to continue browsing.' : 'The studio has not shared photos with this link yet.'}</span></div>
            )}
          </>
        ) : permissions.access_mode === 'selected-folders' ? (
          <section className="guest-search-panel guest-dashboard-notice" id="guest-collection"><Folder size={28} /><h2>Selected collections</h2><p>Folder-specific access has not been enabled for this guest yet. Please contact the studio.</p></section>
        ) : (
          <>
            <section className="guest-search-panel guest-live-search-panel" id="guest-discover">
              <div className="guest-search-title"><span className="eyebrow">FRAMVIX CATEYE AI</span><strong>Find your moments.</strong><span>Capture a live selfie and we'll look for possible matches in this event's photos.</span></div>
              <CameraCapture active={cameraActive} selfie={selfie} busy={searching} onStart={startCamera} onCapture={captureSelfie} onClear={() => { setSelfie(null); setMatches([]); }} />
              {error && <div className="guest-error"><CircleAlert size={14} />{error}</div>}
              <label className="guest-consent"><input type="checkbox" checked={consent} onChange={(change) => setConsent(change.target.checked)} /><span><strong>I agree to use this selfie for matching in this event.</strong><small>Your selfie is processed in this browser. Only a one-time face descriptor is sent for event-only matching; the selfie file is not uploaded or saved.</small></span></label>
              <div className="guest-engine-status"><span className={searching ? 'guest-dot is-working' : 'guest-dot'} /><span>{searching ? engineState : selfie ? 'Selfie captured. Ready to find your photos.' : engineState}</span></div>
              <button className="guest-search-button" type="button" onClick={() => void search()} disabled={!selfie || !consent || searching}>{searching ? 'Finding your moments…' : <><Sparkles size={15} /> Find my photos</>}</button>
              {consentSaved && <button className="btn-text-danger" onClick={() => void withdrawConsent()} disabled={withdrawing}><XCircle size={13} /> {withdrawing ? 'Withdrawing…' : 'Withdraw selfie-search consent'}</button>}
              <div className="guest-privacy-note"><ShieldCheck size={16} /><span>Matches are suggestions, not identity verification. You can withdraw selfie-search consent at any time.</span></div>
            </section>
            {matches.length > 0 && (
              <section className="guest-matches">
                <div className="guest-dashboard-section-heading"><div><div className="eyebrow">YOUR POSSIBLE MATCHES</div><h2>{matches.length} moment{matches.length === 1 ? '' : 's'} found</h2></div><span>AI DISCOVERY</span></div>
                <div className="guest-dashboard-photo-grid">
                  {matches.map((asset) => <GuestPhotoCard key={asset.id} asset={asset} token={individualToken} sessionId={sessionId} passwordSession={passwordSession} watermarkEnabled={watermarkEnabled} watermarkStyle={watermarkStyle} label={'Match · ' + asset.distance.toFixed(3)} onOpen={() => setActivePhoto(asset)} onDownload={() => void download(asset)} onFavorite={() => void updateGuestFavorite(asset)} downloading={downloadingId === asset.id} />)}
                </div>
              </section>
            )}
            {matches.length === 0 && consentSaved && !searching && <div className="guest-no-index"><Images size={14} /> No search results yet. Capture another live selfie to search again.</div>}
          </>
        )}
        {error && allPhotosMode && <div className="guest-error guest-dashboard-error"><CircleAlert size={14} />{error}</div>}
      </main>
      <nav className="guest-app-dock" aria-label="Guest gallery navigation">
        <a href="#guest-dashboard-top" className="is-home"><ShieldCheck size={18} /><span>Home</span></a>
        <a href={allPhotosMode || permissions.access_mode === 'selected-folders' ? '#guest-collection' : '#guest-discover'} className="is-gallery">
          {allPhotosMode || permissions.access_mode === 'selected-folders' ? <Images size={18} /> : <Camera size={18} />}
          <span>{allPhotosMode || permissions.access_mode === 'selected-folders' ? 'Collection' : 'Find my photos'}</span>
        </a>
        <button type="button" className="is-profile" onClick={() => setProfileOpen(true)} aria-label="Open profile"><UserRound size={18} /><span>Profile</span></button>
      </nav>
      <footer className="guest-dashboard-footer"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>EVERY FRAME. KEPT CLOSE.</span><a className="guest-footer-main-site-link" href="https://framvix.in" target="_blank" rel="noopener noreferrer">Visit FRAMVIX website <ExternalLink size={12} /></a><small>© {new Date().getFullYear()} FRAMVIX Studio</small></footer>

      {profileOpen && (
        <div className="guest-profile-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) setProfileOpen(false); }}>
          <section className="guest-profile-sheet" role="dialog" aria-modal="true" aria-labelledby="guest-profile-title">
            <header className="guest-profile-sheet-head">
              <button type="button" onClick={() => setProfileOpen(false)} aria-label="Back to gallery"><ArrowLeft size={20} /></button>
              <h2 id="guest-profile-title">Your profile</h2>
              <button type="button" onClick={() => setProfileOpen(false)} aria-label="Close profile"><X size={19} /></button>
            </header>
            <div className="guest-profile-identity">
              <span className="guest-profile-avatar">{displayName.slice(0, 1).toUpperCase()}</span>
              <div><strong>{displayName}</strong><small>{event?.title || 'Private event gallery'}</small></div>
              <span className="guest-profile-secure"><ShieldCheck size={14} /> Guest</span>
            </div>
            <button type="button" className="btn-text-danger" onClick={switchGuest}><XCircle size={13} /> Switch guest on this device</button>
            <section className="guest-profile-card">
              <div className="eyebrow">YOUR DETAILS</div>
              <div className="guest-profile-detail"><UserRound size={16} /><span>Name</span><strong>{displayName}</strong></div>
              <div className="guest-profile-detail"><Smartphone size={16} /><span>Mobile</span><strong>{guestMobile.trim() || 'Not added'}</strong></div>
              <div className="guest-profile-detail"><Mail size={16} /><span>Email</span><strong>{guestEmail.trim() || 'Not added'}</strong></div>
              <div className="guest-profile-detail"><CalendarDays size={16} /><span>Event</span><strong>{event?.title || 'Private collection'}</strong></div>
            </section>
            <section className="guest-profile-card">
              <div className="guest-profile-section-title"><div><div className="eyebrow">ON THIS DEVICE</div><h3>Downloaded photos</h3></div><span>{downloadHistory.length}</span></div>
              {downloadHistory.length ? (
                <div className="guest-download-history">
                  {downloadHistory.slice(0, 8).map((item, index) => (
                    <div className="guest-download-history-row" key={item.name + item.downloadedAt + index}>
                      <span><Download size={15} /></span>
                      <div><strong>{item.name}</strong><small>{new Date(item.downloadedAt).toLocaleString()}</small></div>
                    </div>
                  ))}
                </div>
              ) : <p className="guest-profile-muted">Photos you successfully download on this device will appear here. Your files remain in your phone's Downloads folder.</p>}
            </section>
            <section className="guest-profile-card guest-profile-help">
              <button type="button" onClick={() => setHelpExpanded((value) => !value)} aria-expanded={helpExpanded}>
                <span><CircleHelp size={18} /> Help & Questions</span><span>{helpExpanded ? '−' : '+'}</span>
              </button>
              {helpExpanded && (
                <div className="guest-profile-faq">
                  <strong>Why can I not see every photo?</strong>
                  <p>Guest Discovery only shows possible matches for your event. Full gallery access is available only when the studio has explicitly shared it with your link.</p>
                  <strong>Is my selfie uploaded?</strong>
                  <p>No. Face analysis runs in this browser. A one-time descriptor is sent for matching within this event; the selfie file is not uploaded or saved by FRAMVIX Lens.</p>
                  <strong>Why is download unavailable?</strong>
                  <p>The studio controls download access for each event. Contact the studio if you need an original file.</p>
                </div>
              )}
            </section>
            <div className="guest-profile-sheet-foot">CLICKS BY · FRAMVIX STUDIO</div>
          </section>
        </div>
      )}

      {activePhoto && (
        <div className="guest-photo-viewer-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) closeViewer(); }}>
          <section className="guest-photo-viewer" role="dialog" aria-modal="true" aria-label="Photo viewer">
            <header><button type="button" onClick={closeViewer} aria-label="Back to gallery"><ArrowLeft size={21} /></button><div><strong>{activePhoto.name}</strong><small>FRAMVIX / EVENT MOMENT</small></div>{viewerPhotos.length > 1 && <span className="guest-viewer-counter">{activePhotoIndex + 1} / {viewerPhotos.length}</span>}<button type="button" onClick={closeViewer} aria-label="Close photo viewer"><X size={21} /></button></header>
            <div className="guest-photo-viewer-media">
              {viewerPhotos.length > 1 && <button type="button" className="guest-viewer-nav is-previous" onClick={() => navigateViewerPhoto(-1)} disabled={activePhotoIndex <= 0} aria-label="Previous photo"><ChevronLeft size={22} /></button>}
              <div className="guest-photo-viewer-frame" style={viewerFrameStyle}>
                <DriveMediaImage token={individualToken} passwordSession={passwordSession} sessionId={sessionId} noticeVersion={CONSENT_NOTICE_VERSION} mediaAssetId={activePhoto.id} variant="preview" alt={activePhoto.name} loading="eager" onImageLoad={(width, height) => setViewerImageSize({ width, height })} />
                {watermarkEnabled && <DriveMediaImage token={individualToken} passwordSession={passwordSession} sessionId={sessionId} noticeVersion={CONSENT_NOTICE_VERSION} variant="watermark" alt="FRAMVIX watermark" className="client-watermark-logo" style={watermarkStyle} />}
              </div>
              {viewerPhotos.length > 1 && <button type="button" className="guest-viewer-nav is-next" onClick={() => navigateViewerPhoto(1)} disabled={activePhotoIndex >= viewerPhotos.length - 1} aria-label="Next photo"><ChevronRight size={22} /></button>}
            </div>
            <footer>
              {activePhoto.download_allowed && <button type="button" onClick={() => void download(activePhoto)} disabled={downloadingId === activePhoto.id}><Download size={16} /> {downloadingId === activePhoto.id ? 'Preparing…' : 'Download photo'}</button>}
              {activePhoto.favorited !== undefined && <span>{activePhoto.favorited ? 'Saved to favourites' : allPhotosMode ? 'Full event gallery' : 'Possible match'}</span>}
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
