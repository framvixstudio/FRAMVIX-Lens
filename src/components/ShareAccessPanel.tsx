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

type Props = {
  event: LensEvent;
  media: MediaAsset[];
  onSave: (event: LensEvent) => Promise<void>;
};

function createShareToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

export default function ShareAccessPanel({ event, media, onSave }: Props) {
  const [busy, setBusy] = useState<'client' | 'guest' | null>(null);
  const [qrTarget, setQrTarget] = useState<'client' | 'guest' | null>(null);
  const [copied, setCopied] = useState<'client' | 'guest' | null>(null);
  const clientUrl = useMemo(
    () => event.clientShareToken ? window.location.origin + '/g/' + event.clientShareToken : '',
    [event.clientShareToken],
  );
  const guestUrl = useMemo(
    () => event.guestShareToken ? window.location.origin + '/guest/' + event.guestShareToken : '',
    [event.guestShareToken],
  );
  const imageCount = media.filter((asset) => asset.mimeType.startsWith('image/')).length;

  const update = async (kind: 'client' | 'guest', mode: 'create' | 'toggle' | 'rotate' | 'downloads') => {
    setBusy(kind);
    try {
      const next = { ...event };
      if (kind === 'client' && mode === 'downloads') {
        next.clientDownloadsEnabled = next.clientDownloadsEnabled === false;
      } else if (kind === 'guest' && mode === 'downloads') {
        next.guestDownloadsEnabled = !next.guestDownloadsEnabled;
      } else if (kind === 'client') {
        if (mode === 'create' || mode === 'rotate' || !next.clientShareToken) {
          next.clientShareToken = createShareToken();
          next.clientShareEnabled = true;
        } else {
          next.clientShareEnabled = !next.clientShareEnabled;
        }
      } else {
        if (mode === 'create' || mode === 'rotate' || !next.guestShareToken) {
          next.guestShareToken = createShareToken();
          next.guestShareEnabled = true;
        } else {
          next.guestShareEnabled = !next.guestShareEnabled;
        }
      }
      await onSave(next);
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async (kind: 'client' | 'guest') => {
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

  const whatsappLink = (kind: 'client' | 'guest') => {
    const url = kind === 'client' ? clientUrl : guestUrl;
    const message = kind === 'client'
      ? 'Your FRAMVIX Studio event gallery is ready. View your photographs here: ' + url
      : 'Find your event photographs with FRAMVIX Lens: ' + url;
    window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer');
  };

  const renderAccess = (kind: 'client' | 'guest') => {
    const isClient = kind === 'client';
    const token = isClient ? event.clientShareToken : event.guestShareToken;
    const enabled = isClient ? Boolean(event.clientShareEnabled) : Boolean(event.guestShareEnabled);
    const url = isClient ? clientUrl : guestUrl;
    const label = isClient ? 'Client gallery' : 'Guest photo discovery';
    const Icon = isClient ? Link2 : Users;

    return (
      <div className="share-access-card">
        <div className="share-access-head">
          <span className={'share-access-icon ' + (isClient ? 'share-client-icon' : 'share-guest-icon')}><Icon size={18} /></span>
          <div className="share-access-copy">
            <strong>{label}</strong>
            <small>{isClient ? 'Full gallery, favourites and final photo selections.' : 'Event-only selfie search for invited guests.'}</small>
          </div>
          {token && <span className={'share-state ' + (enabled ? 'share-state-on' : 'share-state-off')}><i />{enabled ? 'Enabled' : 'Paused'}</span>}
        </div>

        {token ? (
          <>
            <div className="share-url-row"><span>{url}</span><button onClick={() => copyLink(kind)} title="Copy link">{copied === kind ? <Check size={15} /> : <Copy size={15} />}</button></div>
            <div className="share-access-actions">
              <button className="btn-outline" onClick={() => copyLink(kind)}><Copy size={13} /> {copied === kind ? 'Copied' : 'Copy link'}</button>
              <button className="btn-outline" onClick={() => setQrTarget(kind)}><QrCode size={13} /> QR code</button>
              <button className="btn-outline" disabled title="Enabled after cloud hosting is connected"><Smartphone size={13} /> WhatsApp later</button>
              <button className="btn-outline" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}><ExternalLink size={13} /> Preview</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'downloads')}>Downloads {(isClient ? event.clientDownloadsEnabled !== false : Boolean(event.guestDownloadsEnabled)) ? 'On' : 'Off'}</button>
              <button className="btn-outline" disabled={busy === kind} onClick={() => update(kind, 'toggle')}>{enabled ? 'Pause' : 'Enable'}</button>
              <button className="btn-outline btn-danger-outline" disabled={busy === kind} onClick={() => update(kind, 'rotate')}><RefreshCw size={13} /> Regenerate</button>
            </div>
          </>
        ) : (
          <div className="share-create-row">
            <span>{isClient ? 'Create a private URL for the couple/client.' : 'Create a separate URL for guests and AI discovery.'}</span>
            <button className="btn-primary" disabled={busy === kind} onClick={() => update(kind, 'create')}>{busy === kind ? 'Creating…' : 'Generate link'} <ExternalLink size={13} /></button>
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
        <div className="share-local-preview-note"><ShieldCheck size={14} /><span>LOCAL PREVIEW ONLY · These links open only in this browser profile. Do not send to clients yet.</span></div>
        <div className="share-panel-intro">
          <div><strong>One event. Two experiences.</strong><span>Preview the client and guest experience. Cloud sharing activates after the Lens backend is connected.</span></div>
          <div className="share-asset-count">{imageCount} photos ready</div>
        </div>
        {!imageCount && <div className="share-warning">Add photographs before sharing. These local preview links work only in the browser profile holding this event data.</div>}
        <div className="share-access-grid">
          {renderAccess('client')}
          {renderAccess('guest')}
        </div>
        <div className="share-cover-row"><label htmlFor="gallery-cover">Client gallery cover</label><select id="gallery-cover" value={event.coverMediaId ?? ''} onChange={(change) => onSave({ ...event, coverMediaId: change.target.value || undefined })}><option value="">Use first event photo</option>{media.filter((asset) => asset.mimeType.startsWith('image/')).map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></div>
        <div className="share-security-note"><ShieldCheck size={14} /><span>Regenerating a link invalidates the previous local token. In production, links will be hashed server-side, revocable and backed by private media storage.</span></div>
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
