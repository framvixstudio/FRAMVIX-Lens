import { useEffect, useRef, useState } from 'react';
import { fetchDriveMediaBlob, type DriveMediaVariant } from '../lib/drive-delivery';

type Props = {
  token: string;
  mediaAssetId?: string;
  alt: string;
  variant?: DriveMediaVariant;
  sessionId?: string;
  noticeVersion?: string;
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
  studioOwnerId,
  eventId,
  className,
  loading = 'lazy',
}: Props) {
  const placeholderRef = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    let observer: IntersectionObserver | null = null;
    setUrl('');
    setFailed(false);

    const load = async () => {
      try {
        const blob = await fetchDriveMediaBlob(token, mediaAssetId, variant, {
          sessionId,
          noticeVersion,
          ...(studioOwnerId && eventId ? { studio: { ownerId: studioOwnerId, eventId } } : {}),
        });
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch {
        if (active) setFailed(true);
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
  }, [token, mediaAssetId, variant, sessionId, noticeVersion, studioOwnerId, eventId, loading]);

  if (url) return <img className={className} src={url} alt={alt} loading={loading} />;
  return (
    <span
      ref={placeholderRef}
      className={className}
      role={failed ? 'img' : undefined}
      aria-label={failed ? alt + ' unavailable' : undefined}
      aria-hidden={failed ? undefined : 'true'}
    />
  );
}
