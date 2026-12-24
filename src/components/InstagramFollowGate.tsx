import { useState } from 'react';
import { ArrowRight, ExternalLink, Instagram, ShieldCheck } from 'lucide-react';

const BRAND_LOGO = 'https://raw.githubusercontent.com/framvixstudio/Framvix/main/public/brand/framvix-logo-horizontal.png';
import './InstagramFollowGate.css';

type Props = {
  profileUrl: string;
  eventName: string;
  onContinue: () => void | Promise<void>;
};

function normalizeInstagramUrl(value: string) {
  try {
    const url = new URL(value);
    if (!['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(url.hostname.toLowerCase())) return '';
    return url.toString();
  } catch {
    return '';
  }
}

export default function InstagramFollowGate({ profileUrl, eventName, onContinue }: Props) {
  const [profileOpened, setProfileOpened] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [continueError, setContinueError] = useState('');
  const safeUrl = normalizeInstagramUrl(profileUrl);
  const continueToGallery = async () => {
    if (!profileOpened || !safeUrl || continuing) return;
    setContinuing(true);
    setContinueError('');
    try {
      await onContinue();
    } catch (error) {
      setContinueError(error instanceof Error ? error.message : 'Could not save your confirmation. Please try again.');
    } finally {
      setContinuing(false);
    }
  };

  return (
    <main className="instagram-follow-page">
      <section className="instagram-follow-card">
        <div className="instagram-follow-brand"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><span>PRIVATE GALLERY ACCESS</span></div>
        <div className="instagram-follow-gradient">FRAMVIX Studio<br /><span>Follow our Instagram page to continue</span></div>
        <div className="instagram-follow-content">
          <Instagram size={68} strokeWidth={1.8} />
          <div className="eyebrow">ONE QUICK STEP</div>
          <h1>Please follow us</h1>
          <p>To continue to <strong>{eventName}</strong>, open our Instagram profile. After following, return here and confirm to view your gallery.</p>
          {safeUrl ? (
            <a className="instagram-follow-open" href={safeUrl} target="_blank" rel="noopener noreferrer" onClick={() => setProfileOpened(true)}>
              <Instagram size={19} /> Open Instagram Profile <ExternalLink size={15} />
            </a>
          ) : (
            <div className="instagram-follow-warning">The studio has enabled this step but has not configured a valid Instagram profile URL. Please contact the studio.</div>
          )}
          {continueError && <div className="instagram-follow-warning" role="alert">{continueError}</div>}
          <button className="instagram-follow-continue" type="button" disabled={!profileOpened || !safeUrl || continuing} onClick={() => void continueToGallery()}>
            {continuing ? 'Saving confirmation…' : <>I've followed — continue <ArrowRight size={17} /></>}
          </button>
          <div className="instagram-follow-privacy"><ShieldCheck size={16} /><span>Instagram does not provide this gallery with a reliable follow-status check. Your confirmation is manual; this page will not pretend a follow was automatically verified.</span></div>
          <small className="instagram-follow-handle">FRAMVIX STUDIO · PRIVATE EVENT GALLERY</small>
        </div>
      </section>
    </main>
  );
}
