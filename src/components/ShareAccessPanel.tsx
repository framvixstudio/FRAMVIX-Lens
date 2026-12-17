import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import type { LensEvent, MediaAsset } from '../lib/types';
import { supabase } from '../lib/supabase';
import { isDatabaseUuid } from '../lib/cloud-workspace';
import './ShareAccessPanel.css';

type Props = {
  event: LensEvent;
  media: MediaAsset[];
  onSave: (event: LensEvent) => Promise<void>;
};

type AccessKind = 'client' | 'guest';
type UpdateMode = 'create' | 'toggle' | 'rotate' | 'downloads';

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
}

function createLocalPreviewToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

function isSecureGalleryToken(value: string | undefined) {
  return Boolean(value && /^[A-Za-z0-9_-]{43}$/.test(value));
}

export default function ShareAccessPanel({ event, media, onSave }: Props) {
  const [busy, setBusy] = useState<AccessKind | null>(null);
  const [qrTarget, setQrTarget] = useState<AccessKind | null>(null);
  const [copied, setCopied] = useState<AccessKind | null>(null);
  const [passwordEnabled, setPasswordEnabled] = useState<Record<AccessKind, boolean>>({ client: false, guest: false });
  const [passwordDrafts, setPasswordDrafts] = useState<Record<AccessKind, string>>({ client: '', guest: '' });
  const [passwordApplied, setPasswordApplied] = useState<Record<AccessKind, boolean | null>>({ client: null, guest: null });
  const [error, setError] = useState('');
  const cloudShareAvailable = Boolean(supabase && isDatabaseUuid(event.id));
  const clientTokenIsSecure = isSecureGalleryToken(event.clientShareToken);
  const guestTokenIsSecure = isSecureGalleryToken(event.guestShareToken);
  const clientUrl = useMemo(
    () => event.clientShareToken ? window.location.origin + '/g/' + slugify(event.clientName || event.name) + '/' + event.clientShareToken : '',
    [event.clientShareToken, event.clientName, event.name],
  );
  const guestUrl = useMemo(
    () => event.guestShareToken ? window.location.origin + '/guest/' + slugify(event.clientName || event.name) + '/' + event.guestShareToken : '',
    [event.guestShareToken, event.clientName, event.name],
  );
  const imageCount = media.filter((asset) => asset.mimeType.startsWith('image/')).length;

  const invokeGalleryAccess = async (action: 'create' | 'revoke', kind: AccessKind, password?: string) => {
    if (!supabase) throw new Error('Connect the FRAMVIX Lens Supabase project before creating a secure link.');
    const { data, error: invokeError } = await supabase.functions.invoke('gallery-access-drive', {
      body: {
        action,
        event_id: event.id,
        access_type: kind,
        label: kind === 'client' ? 'Client gallery' : 'Guest photo discovery',
        ...(action === 'create' && password ? { password } : {}),
      },
    });
    if (invokeError) throw new Error(invokeError.message || 'The secure gallery service could not be reached.');
    if (data?.error) throw new Error(String(data.error));
    return data as { token?: string; revoked_count?: number; password_protected?: boolean } | null;
  };

  const update = async (kind: AccessKind, mode: UpdateMode) => {
    setBusy(kind);
    setError('');
    try {
      const next = { ...event };

      if (mode === 'downloads') {
        if (kind === 'client') next.clientDownloadsEnabled = next.clientDownloadsEnabled === false;
        else next.guestDownloadsEnabled = !next.guestDownloadsEnabled;
        await onSave(next);
        return;
      }

      if (cloudShareAvailable) {
        if (mode === 'create' || mode === 'rotate' || (mode === 'toggle' && !(kind === 'client' ? event.clientShareEnabled : event.guestShareEnabled))) {
          if (passwordEnabled[kind] && passwordDrafts[kind].length < 8) {
            throw new Error('Enter a password of at least 8 characters before generating this protected link.');
          }
        }
        const enabled = kind === 'client' ? Boolean(event.clientShareEnabled) : Boolean(event.guestShareEnabled);
        const tokenIsSecure = kind === 'client' ? clientTokenIsSecure : guestTokenIsSecure;
        const shouldCreate = mode === 'create' || mode === 'rotate' || (mode === 'toggle' && !enabled) || !tokenIsSecure;

        if (shouldCreate) {
          if (!event.settings?.published) {
            throw new Error('Publish this event in Basic Settings before creating a live sharing link.');
          }
          // Enable the cloud event gate first; the service-role RPC refuses disabled galleries.
          const enabledEvent = kind === 'client'
            ? { ...event, clientShareEnabled: true }
            : { ...event, guestShareEnabled: true };
          await onSave(enabledEvent);
          try {
            const result = await invokeGalleryAccess('create', kind, passwordEnabled[kind] ? passwordDrafts[kind] : undefined);
            if (!result?.token || !isSecureGalleryToken(result.token)) {
              throw new Error('The server did not return a valid secure gallery token.');
            }
            // Raw event token stays in this studio browser. Postgres stores only its SHA-256 digest.
            const nextEvent = kind === 'client'
              ? { ...event, clientShareEnabled: true, clientShareToken: result.token }
              : { ...event, guestShareEnabled: true, guestShareToken: result.token };
            await onSave(nextEvent);
            setPasswordApplied((current) => ({ ...current, [kind]: Boolean(result.password_protected) }));
            if (passwordEnabled[kind]) setPasswordDrafts((current) => ({ ...current, [kind]: '' }));
          } catch (createError) {
            const rollbackEvent = kind === 'client'
              ? { ...event, clientShareEnabled: enabled }
              : { ...event, guestShareEnabled: enabled };
            await onSave(rollbackEvent);
            throw createError;
          }
          return;
        }

        // Pause first: the event-level gate blocks new resolves immediately, then revoke tokens.
        const pausedEvent = kind === 'client'
          ? { ...event, clientShareEnabled: false }
          : { ...event, guestShareEnabled: false };
        await onSave(pausedEvent);
        await invokeGalleryAccess('revoke', kind);
        return;
      }

      // Older local-only events and projects without Supabase retain preview-only links.
      if (kind === 'client') {
        if (mode === 'create' || mode === 'rotate' || !next.clientShareToken) {
          next.clientShareToken = createLocalPreviewToken();
          next.clientShareEnabled = true;
        } else {
          next.clientShareEnabled = !next.clientShareEnabled;
        }
      } else {
        if (mode === 'create' || mode === 'rotate' || !next.guestShareToken) {
          next.guestShareToken = createLocalPreviewToken();
          next.guestShareEnabled = true;
        } else {
          next.guestShareEnabled = !next.guestShareEnabled;
        }
      }
      await onSave(next);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update gallery access.');
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async (kind: AccessKind) => {
    const url = kind === 'client' ? clientUrl : guestUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      window.prompt('Copy this gallery link:', url);
    }
  };

  const messageLink = (kind: AccessKind) => {
    const url = kind === 'client' ? clientUrl : guestUrl;
    if (!url) return;
    const message = kind === 'client'
      ? 'Hello! Your private FRAMVIX Studio photo-selection gallery is ready: ' + url
      : 'Hello! Open your FRAMVIX Studio event gallery here: ' + url;
    window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer');
  };

  const downloadQr = (kind: AccessKind) => {
    const svg = document.querySelector('.share-link-card-' + kind + ' .share-link-qr-code svg');
    if (!(svg instanceof SVGSVGElement)) {
      setError('The QR code is not ready yet. Try again in a moment.');
      return;
    }
    const svgText = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = 'FRAMVIX-' + kind + '-gallery-QR.svg';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  };

  const renderAccess = (kind: AccessKind) => {
    const isClient = kind === 'client';
    const token = isClient ? event.clientShareToken : event.guestShareToken;
    const enabled = isClient ? Boolean(event.clientShareEnabled) : Boolean(event.guestShareEnabled);
    const url = isClient ? clientUrl : guestUrl;
    const secureToken = isClient ? clientTokenIsSecure : guestTokenIsSecure;
    const showToken = Boolean(token) && (!cloudShareAvailable || (secureToken && enabled));
    const label = isClient ? 'Photo Selection' : 'All Photos / Guest Gallery';
    const Icon = isClient ? Link2 : Users;

    return (
      <div className={'share-access-card share-link-card share-link-card-' + kind}>
        <div className="share-link-main">
        <div className="share-access-head">
          <span className={'share-access-icon ' + (isClient ? 'share-client-icon' : 'share-guest-icon')}><Icon size={18} /></span>
          <div className="share-access-copy">
            <strong>{label}</strong>
            <small>{isClient ? 'Private gallery with event photos and signed preview delivery.' : 'Event-only selfie search after guest registration and consent.'}</small>
          </div>
          {showToken && <span className={'share-state ' + (enabled ? 'share-state-on' : 'share-state-off')}><i />{enabled ? 'Enabled' : 'Paused'}</span>}
        </div>

        {cloudShareAvailable && <div className="share-password-controls">
          <label>
            <input
              type="checkbox"
              checked={passwordEnabled[kind]}
              onChange={(change) => setPasswordEnabled((current) => ({ ...current, [kind]: change.target.checked }))}
            />
            <span><strong>Password-protect this link</strong><small>Only applies when you create or regenerate this secure link. Removing it also requires generating a fresh link.</small></span>
          </label>
          {passwordEnabled[kind] && (
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              value={passwordDrafts[kind]}
              onChange={(change) => setPasswordDrafts((current) => ({ ...current, [kind]: change.target.value }))}
              placeholder="Set gallery password · 8–128 characters"
              aria-label={label + ' password'}
            />
          )}
          {showToken && passwordApplied[kind] !== null && (
            <span className="share-password-status">{passwordApplied[kind] ? 'Password protection enabled on the last generated link.' : 'Last generated link has no password.'}</span>
          )}
        </div>}

        {showToken ? (
          <>
            <div className="share-url-row"><span>{url}</span><button onClick={() => copyLink(kind)} title="Copy link">{copied === kind ? <Check size={15} /> : <Copy size={15} />}</button></div>
            <div className="share-access-actions">
              <button className="btn-outline" onClick={() => copyLink(kind)}><Copy size={13} /> {copied === kind ? 'Copied' : 'Copy link'}</button>
              <button className="btn-outline" onClick={() => setQrTarget(kind)}><QrCode size={13} /> QR code</button>
              <button className="btn-outline" onClick={() => messageLink(kind)}><MessageCircle size={13} /> Message</button>
              <button className="btn-outline" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}><ExternalLink size={13} /> Preview</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'downloads')}>Downloads {(isClient ? event.clientDownloadsEnabled !== false : Boolean(event.guestDownloadsEnabled)) ? 'On' : 'Off'}</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'toggle')}>{enabled ? 'Pause' : (cloudShareAvailable ? 'Re-enable' : 'Enable')}</button>
              <button className="btn-outline btn-danger-outline" disabled={busy === kind} onClick={() => update(kind, 'rotate')}><RefreshCw size={13} /> Regenerate</button>
            </div>
            {cloudShareAvailable && <div className="share-security-note"><ShieldCheck size={14} /><span>Secure {isClient ? 'client' : 'guest'} event token · stored in this studio browser only. Passwords are stored as PBKDF2 hashes, never in the URL. Protected guest registration carries its short-lived verified session to the individual guest link; selfie search still requires explicit consent.</span></div>}
          </>
        ) : (
          <div className="share-create-row">
            <span>{cloudShareAvailable && token && secureToken && !enabled
              ? 'This secure link is paused and revoked. Generate a fresh token to enable access again.'
              : cloudShareAvailable && token
                ? 'This is an older local preview link. Replace it with a secure, revocable link before sharing.'
                : (isClient ? 'Create a private URL for the couple/client.' : 'Create a guest event link. Each guest receives a separate individual access token.')}</span>
            <button className="btn-primary" disabled={busy === kind} onClick={() => update(kind, 'create')}>
              {busy === kind ? 'Creating…' : (cloudShareAvailable && token && secureToken ? 'Generate new secure link' : cloudShareAvailable && token ? 'Replace preview link' : 'Generate link')} <ExternalLink size={13} />
            </button>
          </div>
        )}
        </div>
        {showToken ? (
          <aside className="share-link-qr">
            <div className="share-link-qr-code"><QRCodeSVG value={url} size={112} level="H" includeMargin /></div>
            <button className="share-link-qr-download" onClick={() => downloadQr(kind)}><Download size={13} /> Download QR</button>
          </aside>
        ) : (
          <aside className="share-link-qr share-link-qr-empty"><QrCode size={34} /><span>QR appears when link is created</span></aside>
        )}
      </div>
    );
  };

  return (
    <section className="panel share-access-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">PRIVATE EVENT SHARING</div><h2>Share Links & QR Code</h2></div>
        <span className="share-panel-icon"><ShieldCheck size={17} /></span>
      </div>
      <div className="share-panel-body">
        {cloudShareAvailable ? (
          <div className="share-local-preview-note"><ShieldCheck size={14} /><span>SECURE EVENT LINKS · Client and guest links use token verification, consent checks and private preview delivery through the Lens backend. Complete device QA before sending to guests.</span></div>
        ) : (
          <div className="share-local-preview-note"><ShieldCheck size={14} /><span>LOCAL PREVIEW ONLY · These links open only in this browser profile. Do not send to clients yet.</span></div>
        )}
        <div className="share-panel-intro">
          <div><strong>One event. Two ways to share.</strong><span>{cloudShareAvailable ? 'Copy a secure link, send it through WhatsApp, or download a QR code for your event desk and print materials.' : 'Preview the client and guest experience locally.'}</span></div>
          <div className="share-asset-count">{imageCount} photos in event</div>
        </div>
        {!imageCount && <div className="share-warning">Add photographs before sharing. {cloudShareAvailable ? 'Only cloud-synced private previews can be delivered to client browsers.' : 'These local preview links work only in the browser profile holding this event data.'}</div>}
        {error && <div className="share-warning" role="alert">{error}</div>}
        <div className="share-access-grid">
          {renderAccess('client')}
          {renderAccess('guest')}
        </div>
        <div className="share-cover-row"><label htmlFor="gallery-cover">Client gallery cover</label><select id="gallery-cover" value={event.coverMediaId ?? ''} onChange={(change) => onSave({ ...event, coverMediaId: change.target.value || undefined })}><option value="">Use first event photo</option>{media.filter((asset) => asset.mimeType.startsWith('image/')).map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></div>
        <div className="share-security-note"><ShieldCheck size={14} /><span>Creating a new secure client link revokes the previous link. Public gallery access requires a published event and only serves private preview assets—not Drive originals.</span></div>
      </div>

      {qrTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) setQrTarget(null); }}>
          <section className="qr-modal" role="dialog" aria-modal="true" aria-label="Gallery QR code">
            <div className="qr-modal-head"><div><div className="eyebrow">SCAN TO OPEN</div><h2>{qrTarget === 'client' ? 'Client gallery' : 'Guest discovery'}</h2></div><button className="icon-btn" onClick={() => setQrTarget(null)} aria-label="Close QR code"><X size={18} /></button></div>
            <div className="qr-code-surface"><QRCodeSVG value={qrTarget === 'client' ? clientUrl : guestUrl} size={190} level="H" includeMargin /></div>
            <p>Scan with a phone camera to open this event link.</p>
            <button className="btn-primary" onClick={() => copyLink(qrTarget)}><Copy size={14} /> Copy URL</button>
          </section>
        </div>
      )}
    </section>
  );
}
