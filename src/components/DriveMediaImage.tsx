import { useEffect, useRef, useState } from 'react';
import { ImageOff, LoaderCircle } from 'lucide-react';
import { fetchDriveMediaBlob, type DriveMediaVariant } from '../lib/drive-delivery';
import './DriveMediaImage.css';

type Props = {
  token: string;
  mediaAssetId?: string;
  alt: string;
  variant?: DriveMediaVariant;
  sessionId?: string;
  noticeVersion?: string;
  passwordSession?: string;
  studioOwnerId?: string;
  eventId?: string;
  className?: string;
  loading?: 'eager' | 'lazy';
};

export default function DriveMediaImage({
  token,
  mediaAssetId,
  alt,
  variant = 'thumbnail',
  sessionId,
  noticeVersion,
  passwordSession,
  studioOwnerId,
  eventId,
  className,
  loading = 'lazy',
}: Props) {
  const placeholderRef = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const isOverlay = Boolean(className?.split(/\\s+/).includes('client-watermark-logo'));

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    let observer: IntersectionObserver | null = null;
    setUrl('');
    setFailed(false);
    setErrorMessage('');

    const load = async () => {
      try {
        const blob = await fetchDriveMediaBlob(token, mediaAssetId, variant, {
          sessionId,
          noticeVersion,
          passwordSession,
          ...(studioOwnerId && eventId ? { studio: { ownerId: studioOwnerId, eventId } } : {}),
        });
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch (error) {
        if (active) {
          setFailed(true);
          setErrorMessage(error instanceof Error ? error.message : 'The private Drive preview could not be loaded.');
        }
      }
    };

    if (loading === 'eager' || typeof IntersectionObserver === 'undefined') {
      void load();
    } else if (placeholderRef.current) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect();
          observer = null;
          void load();
        }
      }, { rootMargin: '320px' });
      observer.observe(placeholderRef.current);
    } else {
      void load();
    }

    return () => {
      active = false;
      observer?.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [token, mediaAssetId, variant, sessionId, noticeVersion, passwordSession, studioOwnerId, eventId, loading]);

  if (url) return <img className={className} src={url} alt={alt} loading={loading} />;

  const detail = studioOwnerId ? errorMessage : 'Refresh the gallery or contact the studio.';
  return (
    <span
      ref={placeholderRef}
      className={[
        className,
        'drive-media-placeholder',
        failed ? 'is-failed' : 'is-loading',
        isOverlay ? 'is-overlay' : '',
      ].filter(Boolean).join(' ')}
      role={failed ? 'img' : undefined}
      aria-label={failed ? alt + ' unavailable: ' + errorMessage : undefined}
      aria-hidden={failed ? undefined : 'true'}
      title={failed ? errorMessage : 'Loading private photo preview'}
    >
      {failed ? (
        isOverlay ? <ImageOff size={15} aria-hidden="true" /> : (
          <span className="drive-media-placeholder-message">
            <ImageOff size={18} aria-hidden="true" />
            <strong>Preview unavailable</strong>
            {detail && <small>{detail}</small>}
          </span>
        )
      ) : (
        <span className="drive-media-placeholder-loading">
          <LoaderCircle size={17} className="drive-media-placeholder-spinner" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}
