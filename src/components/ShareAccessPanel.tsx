import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check, Copy, Crown, Download, ExternalLink, Link2, MessageCircle,
  QrCode, RefreshCw, ShieldCheck, Sparkles, Users, X,
} from 'lucide-react';
import type { LensEvent, MediaAsset } from '../lib/types';
import { supabase } from '../lib/supabase';
import { isDatabaseUuid } from '../lib/cloud-workspace';
import './ShareAccessPanel.css';

type Props = {
  event: LensEvent;
  media: MediaAsset[];
  onSave: (event: LensEvent, action?: string) => Promise<void>;
};

type AccessKind = 'guest' | 'client' | 'full-guest' | 'vip';
type UpdateMode = 'create' | 'toggle' | 'rotate' | 'downloads';

const accessCards: Array<{
  kind: AccessKind;
  title: string;
  eyebrow: string;
  description: string;
  detail: string;
  icon: typeof Users;
  accent: string;
  route: 'guest' | 'client';
}> = [
  {
    kind: 'guest',
    title: 'Guest Discovery',
    eyebrow: '01 · SELFIE ACCESS',
    description: 'Guests register with their details and use a live selfie to find their own event moments.',
    detail: 'No full-event browsing. Selfie matching requires explicit consent.',
    icon: Users,
    accent: 'guest',
    route: 'guest',
  },
  {
    kind: 'client',
    title: 'Client Photo Selection',
    eyebrow: '02 · CLIENT ACCESS',
    description: 'A private couple/client gallery with all shared photographs, favourites and final selections.',
    detail: 'The client can shortlist photographs for final delivery.',
    icon: Link2,
    accent: 'client',
    route: 'client',
  },
  {
    kind: 'full-guest',
    title: 'Full Gallery Guest',
    eyebrow: '03 · ALL PHOTOS',
    description: 'Guests register once, then can browse every photo in the event without selfie search.',
    detail: 'All photographs are visible. Downloads still follow event download settings.',
    icon: Sparkles,
    accent: 'full',
    route: 'guest',
  },
  {
    kind: 'vip',
    title: 'VIP Gallery Link',
    eyebrow: '04 · PRIVILEGED ACCESS',
    description: 'A direct VIP link that opens the complete event collection without guest registration.',
    detail: 'Password protection and expiry can be applied before sharing.',
    icon: Crown,
    accent: 'vip',
    route: 'guest',
  },
];

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
}

function isSecureGalleryToken(value: string | undefined) {
  return Boolean(value && /^[A-Za-z0-9_-]{43}$/.test(value));
}

function getToken(event: LensEvent, kind: AccessKind) {
  if (kind === 'client') return event.clientShareToken ?? '';
  if (kind === 'guest') return event.guestShareToken ?? '';
  if (kind === 'full-guest') return event.fullGuestShareToken ?? '';
  return event.vipShareToken ?? '';
}

function isEnabled(event: LensEvent, kind: AccessKind) {
  if (kind === 'client') return Boolean(event.clientShareEnabled);
  if (kind === 'guest') return Boolean((event.guestDiscoveryLinkEnabled ?? event.guestShareEnabled) && event.guestShareToken);
  if (kind === 'full-guest') return Boolean(event.fullGuestShareEnabled);
  return Boolean(event.vipShareEnabled);
}

function withToken(event: LensEvent, kind: AccessKind, token: string, enabled: boolean): LensEvent {
  if (kind === 'client') return { ...event, clientShareToken: token, clientShareEnabled: enabled };
  if (kind === 'guest') return { ...event, guestShareToken: token, guestShareEnabled: true, guestDiscoveryLinkEnabled: enabled };
  if (kind === 'full-guest') return { ...event, fullGuestShareToken: token, fullGuestShareEnabled: enabled, guestShareEnabled: true };
  return { ...event, vipShareToken: token, vipShareEnabled: enabled, guestShareEnabled: true };
}

export default function ShareAccessPanel({ event, media, onSave }: Props) {
  const [busy, setBusy] = useState<AccessKind | null>(null);
  const [qrTarget, setQrTarget] = useState<AccessKind | null>(null);
  const [copied, setCopied] = useState<AccessKind | null>(null);
  const [passwordEnabled, setPasswordEnabled] = useState<Record<AccessKind, boolean>>({
    guest: false, client: false, 'full-guest': false, vip: false,
  });
  const [passwordDrafts, setPasswordDrafts] = useState<Record<AccessKind, string>>({
    guest: '', client: '', 'full-guest': '', vip: '',
  });
  const [passwordApplied, setPasswordApplied] = useState<Record<AccessKind, boolean | null>>({
    guest: null, client: null, 'full-guest': null, vip: null,
  });
  const [expiryEnabled, setExpiryEnabled] = useState<Record<AccessKind, boolean>>({
    guest: false, client: false, 'full-guest': false, vip: false,
  });
  const [expiryDrafts, setExpiryDrafts] = useState<Record<AccessKind, string>>({
    guest: '', client: '', 'full-guest': '', vip: '',
  });
  const [error, setError] = useState('');
  const cloudShareAvailable = Boolean(supabase && isDatabaseUuid(event.id));
  const imageCount = media.filter((asset) => asset.mimeType.startsWith('image/')).length;
  const eventSlug = slugify(event.clientName || event.name);

  const urls = useMemo(() => ({
    guest: event.guestShareToken ? window.location.origin + '/guest/' + eventSlug + '/' + event.guestShareToken : '',
    client: event.clientShareToken ? window.location.origin + '/g/' + eventSlug + '/' + event.clientShareToken : '',
    'full-guest': event.fullGuestShareToken ? window.location.origin + '/guest/' + eventSlug + '/' + event.fullGuestShareToken : '',
    vip: event.vipShareToken ? window.location.origin + '/guest/' + eventSlug + '/' + event.vipShareToken : '',
  }), [eventSlug, event.guestShareToken, event.clientShareToken, event.fullGuestShareToken, event.vipShareToken]);

  const invokeGalleryAccess = async (action: 'create' | 'revoke', kind: AccessKind, password?: string) => {
    if (!supabase) throw new Error('Connect the FRAMVIX Lens Supabase project before creating secure links.');
    const { data, error: invokeError } = await supabase.functions.invoke('gallery-access-drive', {
      body: {
        action,
        event_id: event.id,
        link_kind: kind,
        label: accessCards.find((card) => card.kind === kind)?.title ?? 'Event gallery',
        ...(action === 'create' && password ? { password } : {}),
        ...(action === 'create' && expiryEnabled[kind] && expiryDrafts[kind]
          ? { expires_at: new Date(expiryDrafts[kind]).toISOString() }
          : {}),
      },
    });
    if (invokeError) {
      const context = (invokeError as { context?: Response }).context;
      let status = 0;
      let serverMessage = '';
      if (context && typeof context.clone === 'function') {
        status = context.status;
        try {
          const payload = await context.clone().json() as { error?: unknown };
          if (typeof payload.error === 'string') serverMessage = payload.error;
        } catch {
          // Keep the SDK's message when the edge response is not JSON.
        }
      }
      if (status === 400 && (serverMessage.toLowerCase().includes('access_type') || !serverMessage)) {
        throw new Error('The live gallery backend is outdated. Apply the two gallery migrations and deploy the latest gallery-access-drive Edge Function before generating links. Your sharing settings were saved, but no link was created.');
      }
      throw new Error(serverMessage || invokeError.message || 'The secure gallery service could not be reached.');
    }
    if (data?.error) throw new Error(String(data.error));
    return data as { token?: string; password_protected?: boolean; revoked_count?: number } | null;
  };

  const update = async (kind: AccessKind, mode: UpdateMode) => {
    setBusy(kind);
    setError('');
    try {
      if (mode === 'downloads') {
        const next = kind === 'client'
          ? { ...event, clientDownloadsEnabled: event.clientDownloadsEnabled === false }
          : { ...event, guestDownloadsEnabled: !event.guestDownloadsEnabled };
        await onSave(next);
        return;
      }

      if (!cloudShareAvailable) {
        throw new Error('Sync this event with the FRAMVIX Lens cloud workspace before creating a shareable link.');
      }

      const currentlyEnabled = isEnabled(event, kind);
      const token = getToken(event, kind);
      const secure = isSecureGalleryToken(token);
      const shouldCreate = mode === 'create' || mode === 'rotate' || (mode === 'toggle' && !currentlyEnabled) || !secure;

      if (shouldCreate) {
        if (!event.settings?.published) {
          throw new Error('Publish this event in Basic Settings before creating a live sharing link.');
        }
        if (passwordEnabled[kind] && passwordDrafts[kind].length < 8) {
          throw new Error('Enter a password of at least 8 characters before generating this protected link.');
        }
        if (expiryEnabled[kind] && !expiryDrafts[kind]) {
          throw new Error('Choose an expiry date and time for this link.');
        }

        // Enable the server-side event gate before asking the Edge Function to create the link.
        // Save silently here: this is a prerequisite, not a successful link creation.
        const gateEvent = kind === 'client'
          ? { ...event, clientShareEnabled: true, updatedAt: new Date().toISOString() }
          : { ...event, guestShareEnabled: true, updatedAt: new Date().toISOString() };
        await onSave(gateEvent, '');

        const result = await invokeGalleryAccess('create', kind, passwordEnabled[kind] ? passwordDrafts[kind] : undefined);
        if (!result?.token || !isSecureGalleryToken(result.token)) {
          throw new Error('The server did not return a valid secure gallery token.');
        }
        const savedEvent = withToken(gateEvent, kind, result.token, true);
        savedEvent.updatedAt = new Date().toISOString();
        await onSave(savedEvent, accessCards.find((card) => card.kind === kind)!.title + ' link created');
        setPasswordApplied((current) => ({ ...current, [kind]: Boolean(result.password_protected) }));
        if (passwordEnabled[kind]) setPasswordDrafts((current) => ({ ...current, [kind]: '' }));
        return;
      }

      const result = await invokeGalleryAccess('revoke', kind);
      await onSave(withToken(event, kind, token, false), accessCards.find((card) => card.kind === kind)!.title + ' link paused');
      if (!result || result.revoked_count === 0) setError('The link was already revoked. Generate a fresh link before sharing again.');
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update gallery access.');
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async (kind: AccessKind) => {
    const url = urls[kind];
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
    const url = urls[kind];
    if (!url) return;
    const card = accessCards.find((item) => item.kind === kind);
    const message = 'Hello! Your ' + (card?.title ?? 'FRAMVIX Studio') + ' for ' + event.name + ' is ready: ' + url;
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
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  };

  const renderAccessCard = (kind: AccessKind) => {
    const card = accessCards.find((item) => item.kind === kind)!;
    const Icon = card.icon;
    const token = getToken(event, kind);
    const url = urls[kind];
    const enabled = isEnabled(event, kind);
    const secure = isSecureGalleryToken(token);
    const showToken = Boolean(token) && (!cloudShareAvailable || secure && enabled);
    const isBusy = busy === kind;

    return (
      <article className={'share-access-card share-link-card share-link-card-' + kind + ' share-link-card-' + card.accent} key={kind}>
        <div className="share-link-main">
          <div className="share-access-head">
            <span className={'share-access-icon share-' + card.accent + '-icon'}><Icon size={19} /></span>
            <div className="share-access-copy">
              <strong>{card.title}</strong>
              <small>{card.description}</small>
              <small className="share-access-detail">{card.detail}</small>
            </div>
            {showToken && <span className={'share-state ' + (enabled ? 'share-state-on' : 'share-state-off')}><i />{enabled ? 'Enabled' : 'Paused'}</span>}
          </div>

          {showToken ? (
            <div className="share-url-row"><span>{url}</span><button onClick={() => copyLink(kind)} title="Copy link">{copied === kind ? <Check size={15} /> : <Copy size={15} />}</button></div>
          ) : (
            <div className="share-create-row"><span>{token && secure && !enabled ? 'This link is paused/revoked. Regenerate it to create a fresh secure link.' : card.eyebrow + ' · Generate a private event link.'}</span></div>
          )}

          {cloudShareAvailable && (
            <div className="share-password-controls">
              <label>
                <input type="checkbox" checked={passwordEnabled[kind]} onChange={(change) => setPasswordEnabled((current) => ({ ...current, [kind]: change.target.checked }))} />
                <span><strong>Password-protect this link</strong><small>Set a password when you generate or regenerate this link. The password is never placed in the URL.</small></span>
              </label>
              {passwordEnabled[kind] && <input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={passwordDrafts[kind]} onChange={(change) => setPasswordDrafts((current) => ({ ...current, [kind]: change.target.value }))} placeholder="Set gallery password · 8–128 characters" aria-label={card.title + ' password'} />}
              <label className="share-expiry-toggle">
                <input type="checkbox" checked={expiryEnabled[kind]} onChange={(change) => setExpiryEnabled((current) => ({ ...current, [kind]: change.target.checked }))} />
                <span><strong>Set link expiry</strong><small>Automatically stop access after this date and time.</small></span>
              </label>
              {expiryEnabled[kind] && <input type="datetime-local" value={expiryDrafts[kind]} onChange={(change) => setExpiryDrafts((current) => ({ ...current, [kind]: change.target.value }))} aria-label={card.title + ' expiry date'} />}
              {passwordApplied[kind] !== null && showToken && <span className="share-password-status">{passwordApplied[kind] ? 'Password protection enabled on the last generated link.' : 'Last generated link has no password.'}</span>}
            </div>
          )}

          <div className="share-access-actions">
            {showToken && (
              <>
                <button className="btn-outline" onClick={() => copyLink(kind)}><Copy size={13} />{copied === kind ? 'Copied' : 'Copy link'}</button>
                <button className="btn-outline" onClick={() => setQrTarget(kind)}><QrCode size={13} /> QR</button>
                <button className="btn-outline" onClick={() => messageLink(kind)}><MessageCircle size={13} /> WhatsApp</button>
                <button className="btn-outline" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}><ExternalLink size={13} /> Preview</button>
                <button className="btn-outline" disabled={isBusy} onClick={() => update(kind, 'downloads')}>Downloads {(kind === 'client' ? event.clientDownloadsEnabled !== false : Boolean(event.guestDownloadsEnabled)) ? 'On' : 'Off'}</button>
                <button className="btn-outline" disabled={isBusy} onClick={() => update(kind, 'toggle')}>{enabled ? 'Pause link' : 'Re-enable'}</button>
                <button className="btn-outline btn-danger-outline" disabled={isBusy} onClick={() => update(kind, 'rotate')}><RefreshCw size={13} /> Regenerate</button>
              </>
            )}
            {!showToken && <button className="btn-primary" disabled={isBusy || !cloudShareAvailable} onClick={() => update(kind, 'create')}>
              {isBusy ? 'Creating…' : !cloudShareAvailable ? 'Cloud sync required' : token && secure ? 'Generate fresh link' : 'Create secure link'} <ExternalLink size={13} />
            </button>}
          </div>
          <div className="share-security-note"><ShieldCheck size={14} /><span>Private, revocable link · access permissions enforced by the Lens backend.</span></div>
        </div>
        {showToken && <aside className="share-link-qr">
          <div className="share-link-qr-code"><QRCodeSVG value={url} size={112} level="H" includeMargin /></div>
          <button className="share-link-qr-download" onClick={() => downloadQr(kind)}><Download size={13} /> Download QR</button>
        </aside>}
      </article>
    );
  };

  return (
    <section className="panel share-access-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">PRIVATE EVENT SHARING</div><h2>Four ways to share this event</h2></div>
        <span className="share-panel-icon"><ShieldCheck size={17} /></span>
      </div>
      <div className="share-panel-body">
        <div className="share-local-preview-note"><ShieldCheck size={14} /><span>Each link has a separate access profile. Regenerating or pausing one type does not revoke the other three.</span></div>
        <div className="share-panel-intro">
          <div><strong>One event. Four access experiences.</strong><span>Choose the right level for the couple, guests or VIPs. Copy, message or print a QR code for every link.</span></div>
          <div className="share-asset-count">{imageCount} photos in event</div>
        </div>
        {!imageCount && <div className="share-warning">Add and sync photographs before sharing. Guest and client previews use private Google Drive delivery.</div>}
        {error && <div className="share-warning" role="alert">{error}</div>}
        <div className="share-access-grid share-access-grid-four">
          {accessCards.map((card) => renderAccessCard(card.kind))}
        </div>
        <div className="share-cover-row"><label htmlFor="gallery-cover">Client gallery cover</label><select id="gallery-cover" value={event.coverMediaId ?? ''} onChange={(change) => onSave({ ...event, coverMediaId: change.target.value || undefined })}><option value="">Use first event photo</option>{media.filter((asset) => asset.mimeType.startsWith('image/')).map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></div>
        <div className="share-security-note"><ShieldCheck size={14} /><span>Client links support photo selection. Guest discovery never exposes the full gallery. Full Guest and VIP access are separate server-enforced all-photo profiles. Raw bearer tokens remain in this studio browser; only token digests are stored on the server.</span></div>
      </div>
      {qrTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) setQrTarget(null); }}>
          <section className="qr-modal" role="dialog" aria-modal="true" aria-label="Gallery QR code">
            <div className="qr-modal-head"><div><div className="eyebrow">SCAN TO OPEN</div><h2>{accessCards.find((card) => card.kind === qrTarget)?.title}</h2></div><button className="icon-btn" onClick={() => setQrTarget(null)} aria-label="Close QR code"><X size={18} /></button></div>
            <div className="qr-code-surface"><QRCodeSVG value={urls[qrTarget]} size={190} level="H" includeMargin /></div>
            <p>Scan with a phone camera to open this event link.</p>
            <button className="btn-primary" onClick={() => copyLink(qrTarget)}><Copy size={14} /> Copy URL</button>
          </section>
        </div>
      )}
    </section>
  );
}
