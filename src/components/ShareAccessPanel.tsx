import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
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
  const [error, setError] = useState('');
  const cloudShareAvailable = Boolean(supabase && isDatabaseUuid(event.id));
  const clientTokenIsSecure = isSecureGalleryToken(event.clientShareToken);
  const clientUrl = useMemo(
    () => event.clientShareToken ? window.location.origin + '/g/' + slugify(event.clientName || event.name) + '/' + event.clientShareToken : '',
    [event.clientShareToken, event.clientName, event.name],
  );
  const guestUrl = useMemo(
    () => event.guestShareToken ? window.location.origin + '/guest/' + slugify(event.clientName || event.name) + '/' + event.guestShareToken : '',
    [event.guestShareToken, event.clientName, event.name],
  );
  const imageCount = media.filter((asset) => asset.mimeType.startsWith('image/')).length;

  const invokeGalleryAccess = async (action: 'create' | 'revoke', kind: AccessKind) => {
    if (!supabase) throw new Error('Connect the FRAMVIX Lens Supabase project before creating a secure link.');
    const { data, error: invokeError } = await supabase.functions.invoke('gallery-access', {
      body: {
        action,
        event_id: event.id,
        access_type: kind,
        label: kind === 'client' ? 'Client gallery' : 'Guest photo discovery',
      },
    });
    if (invokeError) throw new Error(invokeError.message || 'The secure gallery service could not be reached.');
    if (data?.error) throw new Error(String(data.error));
    return data as { token?: string; revoked_count?: number } | null;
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

      if (cloudShareAvailable && kind === 'guest') {
        throw new Error('Guest registration and CatEye search APIs are not deployed yet. Guest links stay disabled until that secure flow is complete.');
      }

      if (cloudShareAvailable && kind === 'client') {
        const enabled = Boolean(event.clientShareEnabled);
        const shouldCreate = mode === 'create' || mode === 'rotate' || (mode === 'toggle' && !enabled) || !clientTokenIsSecure;

        if (shouldCreate) {
          if (!event.settings?.published) {
            throw new Error('Publish this event in Basic Settings before creating a live client gallery link.');
          }
          // The create RPC checks this database flag before issuing a token.
          await onSave({ ...event, clientShareEnabled: true });
          try {
            const result = await invokeGalleryAccess('create', 'client');
            if (!result?.token || !isSecureGalleryToken(result.token)) {
              throw new Error('The server did not return a valid secure gallery token.');
            }
            // Keep the raw token in this studio browser only. The database stores its SHA-256 digest.
            await onSave({ ...event, clientShareEnabled: true, clientShareToken: result.token });
          } catch (createError) {
            await onSave({ ...event, clientShareEnabled: enabled });
            throw createError;
          }
          return;
        }

        // Pause first: the event-level gate blocks new resolves immediately, then revoke tokens.
        await onSave({ ...event, clientShareEnabled: false });
        await invokeGalleryAccess('revoke', 'client');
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

  const renderAccess = (kind: AccessKind) => {
    const isClient = kind === 'client';
    const token = isClient ? event.clientShareToken : event.guestShareToken;
    const enabled = isClient ? Boolean(event.clientShareEnabled) : Boolean(event.guestShareEnabled);
    const url = isClient ? clientUrl : guestUrl;
    const secureToken = isClient ? clientTokenIsSecure : isSecureGalleryToken(token);
    const showToken = Boolean(token) && (!cloudShareAvailable || (isClient && secureToken && enabled));
    const label = isClient ? 'Client gallery' : 'Guest photo discovery';
    const Icon = isClient ? Link2 : Users;

    return (
      <div className="share-access-card">
        <div className="share-access-head">
          <span className={'share-access-icon ' + (isClient ? 'share-client-icon' : 'share-guest-icon')}><Icon size={18} /></span>
          <div className="share-access-copy">
            <strong>{label}</strong>
            <small>{isClient ? 'Private gallery with event photos and signed preview delivery.' : 'Event-only selfie search after guest registration and consent.'}</small>
          </div>
          {showToken && <span className={'share-state ' + (enabled ? 'share-state-on' : 'share-state-off')}><i />{enabled ? 'Enabled' : 'Paused'}</span>}
          {cloudShareAvailable && !isClient && <span className="share-state share-state-off"><i />Not ready</span>}
        </div>

        {cloudShareAvailable && !isClient ? (
          <div className="share-create-row">
            <span>Guest registration, consent, per-guest permissions and CatEye search are the next backend milestone.</span>
            <button className="btn-outline" disabled><ShieldCheck size={13} /> Coming next</button>
          </div>
        ) : showToken ? (
          <>
            <div className="share-url-row"><span>{url}</span><button onClick={() => copyLink(kind)} title="Copy link">{copied === kind ? <Check size={15} /> : <Copy size={15} />}</button></div>
            <div className="share-access-actions">
              <button className="btn-outline" onClick={() => copyLink(kind)}><Copy size={13} /> {copied === kind ? 'Copied' : 'Copy link'}</button>
              <button className="btn-outline" onClick={() => setQrTarget(kind)}><QrCode size={13} /> QR code</button>
              <button className="btn-outline" disabled title="WhatsApp delivery will be enabled after the public gallery rollout"><Smartphone size={13} /> WhatsApp later</button>
              <button className="btn-outline" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}><ExternalLink size={13} /> Preview</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'downloads')}>Downloads {(isClient ? event.clientDownloadsEnabled !== false : Boolean(event.guestDownloadsEnabled)) ? 'On' : 'Off'}</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'toggle')}>{enabled ? 'Pause' : (cloudShareAvailable ? 'Re-enable' : 'Enable')}</button>
              <button className="btn-outline btn-danger-outline" disabled={busy === kind} onClick={() => update(kind, 'rotate')}><RefreshCw size={13} /> Regenerate</button>
            </div>
            {cloudShareAvailable && isClient && <div className="share-security-note"><ShieldCheck size={14} /><span>Secure token · stored in this studio browser only. Reopen this browser profile to copy it; the database stores only a SHA-256 digest. Preview URLs expire after 5 minutes.</span></div>}
          </>
        ) : (
          <div className="share-create-row">
            <span>{cloudShareAvailable && isClient && token && secureToken && !enabled
              ? 'This secure link is paused and revoked. Generate a fresh token to enable access again.'
              : cloudShareAvailable && isClient && token
                ? 'This is an older local preview link. Replace it with a secure, revocable link before sharing.'
                : (isClient ? 'Create a private URL for the couple/client.' : 'Create a separate preview URL for guests.')}</span>
            <button className="btn-primary" disabled={busy === kind || (cloudShareAvailable && !isClient)} onClick={() => update(kind, 'create')}>
              {busy === kind ? 'Creating…' : (cloudShareAvailable && isClient && token && secureToken ? 'Generate new secure link' : cloudShareAvailable && isClient && token ? 'Replace preview link' : 'Generate link')} <ExternalLink size={13} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="panel share-access-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">PRIVATE EVENT SHARING</div><h2>Client Access & Links</h2></div>
        <span className="share-panel-icon"><ShieldCheck size={17} /></span>
      </div>
      <div className="share-panel-body">
        {cloudShareAvailable ? (
          <div className="share-local-preview-note"><ShieldCheck size={14} /><span>SECURE CLIENT LINK · Token verification and private preview delivery are handled by the Lens backend. Guest CatEye sharing is not active yet.</span></div>
        ) : (
          <div className="share-local-preview-note"><ShieldCheck size={14} /><span>LOCAL PREVIEW ONLY · These links open only in this browser profile. Do not send to clients yet.</span></div>
        )}
        <div className="share-panel-intro">
          <div><strong>One event. Two experiences.</strong><span>{cloudShareAvailable ? 'Client access is connected to the secure Lens backend. Guest discovery is being built separately.' : 'Preview the client and guest experience locally.'}</span></div>
          <div className="share-asset-count">{imageCount} photos ready</div>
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
