import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink, Image, LockKeyhole, ShieldCheck } from 'lucide-react';

const ALLOWED_HOSTS = new Set([
  'lens.framvix.in',
  'framvix-lens.pages.dev',
  'localhost',
  '127.0.0.1',
]);

function resolveGalleryPath(input: string): string | null {
  const value = input.trim();
  if (!value) return null;

  try {
    const url = /^https?:\/\//i.test(value)
      ? new URL(value)
      : new URL(value.startsWith('/') ? value : '/' + value, window.location.origin);

    if (url.origin !== window.location.origin && !ALLOWED_HOSTS.has(url.hostname)) return null;
    const match = url.pathname.match(/^\/g\/([a-z0-9-]{2,80})\/([A-Za-z0-9_-]{43})\/?$/i);
    if (!match) return null;
    return `/g/${match[1]}/${match[2]}`;
  } catch {
    return null;
  }
}

export default function ClientAccessPage() {
  const navigate = useNavigate();
  const [galleryLink, setGalleryLink] = useState('');
  const [error, setError] = useState('');

  const openGallery = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const path = resolveGalleryPath(galleryLink);
    if (!path) {
      setError('This link does not look like a valid FRAMVIX Lens client gallery. Paste the complete private link shared by the studio.');
      return;
    }
    navigate(path);
  };

  return (
    <main className="lens-client-access">
      <div className="lens-client-access-glow lens-client-access-glow-one" />
      <div className="lens-client-access-glow lens-client-access-glow-two" />
      <section className="lens-client-access-card">
        <a href="https://framvix.in" className="lens-client-access-brand" aria-label="FRAMVIX Studio home">
          <img src="https://raw.githubusercontent.com/framvixstudio/Framvix/main/public/brand/framvix-logo-horizontal.png" alt="FRAMVIX Studio" />
          <span>PRIVATE CLIENT ACCESS</span>
        </a>

        <div className="lens-client-access-icon"><Image size={25} /></div>
        <div className="eyebrow">FRAMVIX LENS / YOUR GALLERY</div>
        <h1>Your moments.<br /><em>All in one place.</em></h1>
        <p className="lens-client-access-copy">Open the private gallery link shared with you by FRAMVIX Studio. Your photos, favourites and final selections stay inside your event gallery.</p>

        <form className="lens-client-access-form" onSubmit={openGallery}>
          <label htmlFor="client-gallery-link">Private gallery link</label>
          <input
            id="client-gallery-link"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={galleryLink}
            onChange={(change) => setGalleryLink(change.target.value)}
            placeholder="Paste your FRAMVIX gallery link"
            required
          />
          {error && <p className="lens-client-access-error" role="alert">{error}</p>}
          <button type="submit" disabled={!galleryLink.trim()}>
            Open my gallery <ArrowRight size={16} />
          </button>
        </form>

        <div className="lens-client-access-security"><ShieldCheck size={15} /> Private, event-specific access · Secure gallery link</div>
        <div className="lens-client-access-help">Don't have a gallery link? <a href="https://framvix.in/contact" target="_blank" rel="noopener noreferrer">Contact the studio <ExternalLink size={12} /></a></div>
      </section>
      <footer className="lens-client-access-footer"><LockKeyhole size={12} /> FRAMVIX LENS · PRIVATE GALLERY EXPERIENCE</footer>
    </main>
  );
}
