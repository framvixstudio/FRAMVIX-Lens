import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ImageOff, LoaderCircle } from 'lucide-react';
import { fetchDriveMediaBlob, type DriveMediaVariant } from '../lib/drive-delivery';
import './DriveMediaImage.css';

const EMPTY_FALLBACK_MEDIA_ASSET_IDS: string[] = [];

type Props = {
  token: string;
  mediaAssetId?: string;
  fallbackMediaAssetIds?: string[];
  alt: string;
  variant?: DriveMediaVariant;
  sessionId?: string;
  noticeVersion?: string;
  passwordSession?: string;
  studioOwnerId?: string;
  eventId?: string;
  className?: string;
  style?: CSSProperties;
  loading?: 'eager' | 'lazy';
  mimeType?: string;
  onImageLoad?: (width: number, height: number) => void;
};

export default function DriveMediaImage({
  token,
  mediaAssetId,
  fallbackMediaAssetIds = EMPTY_FALLBACK_MEDIA_ASSET_IDS,
  alt,
  variant = 'thumbnail',
  sessionId,
  noticeVersion,
  passwordSession,
  studioOwnerId,
  eventId,
  className,
  style,
  loading = 'lazy',
  mimeType,
  onImageLoad,
}: Props) {
  const placeholderRef = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const isOverlay = Boolean(className?.split(/\s+/).includes('client-watermark-logo'));
  // Depend on the fallback IDs' contents, not the array identity. Inline arrays from callers
  // must not tear down/revoke a live object URL and restart every thumbnail request on render.
  const fallbackMediaAssetIdsKey = fallbackMediaAssetIds.join('|');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    let observer: IntersectionObserver | null = null;
    setUrl('');
    setFailed(false);
    setErrorMessage('');

    const load = async () => {
      const fallbackIds = fallbackMediaAssetIdsKey ? fallbackMediaAssetIdsKey.split('|') : [];
      const candidates: Array<string | undefined> = mediaAssetId
        ? [mediaAssetId, ...fallbackIds].filter((value, index, all): value is string =>
            Boolean(value) && all.indexOf(value) === index
          )
        : variant === 'watermark' ? [undefined] : [];
      let lastError: unknown = null;
      for (const candidate of candidates) {
        try {
          const blob = await fetchDriveMediaBlob(token, candidate, variant, {
            sessionId,
            noticeVersion,
            passwordSession,
            ...(mimeType ? { expectedMimeType: mimeType } : {}),
            timeoutMs: variant === 'thumbnail' ? 20_000 : variant === 'watermark' ? 15_000 : variant === 'preview' ? 45_000 : undefined,
            ...(studioOwnerId && eventId ? { studio: { ownerId: studioOwnerId, eventId } } : {}),
          });
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
          return;
        } catch (error) {
          lastError = error instanceof DOMException && error.name === 'TimeoutError'
            ? new Error('Photo preview timed out. Check your connection and refresh the gallery.')
            : error;
        }
      }
      if (active) {
        setFailed(true);
        setErrorMessage(lastError instanceof Error ? lastError.message : 'The private Drive preview could not be loaded.');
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
  }, [token, mediaAssetId, fallbackMediaAssetIdsKey, variant, sessionId, noticeVersion, passwordSession, studioOwnerId, eventId, loading, mimeType]);

  if (url) return (
    <img
      className={className}
      style={style}
      src={url}
      alt={alt}
      loading={loading}
      onLoad={(event) => onImageLoad?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
    />
  );

  const detail = studioOwnerId ? errorMessage : 'Refresh the gallery or contact the studio.';
  return (
    <span
      ref={placeholderRef}
      style={style}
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
