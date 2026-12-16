import { useEffect, useState } from 'react';
import { fetchDriveMediaBlob, type DriveMediaVariant } from '../lib/drive-delivery';

type Props = {
  token: string;
  mediaAssetId?: string;
  alt: string;
  variant?: DriveMediaVariant;
  sessionId?: string;
  noticeVersion?: string;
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
  className,
  loading = 'lazy',
}: Props) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setUrl('');
    setFailed(false);
    void fetchDriveMediaBlob(token, mediaAssetId, variant, { sessionId, noticeVersion })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [token, mediaAssetId, variant, sessionId, noticeVersion]);

  if (failed) return <span className={className} role="img" aria-label={alt + ' unavailable'} />;
  if (!url) return <span className={className} aria-hidden="true" />;
  return <img className={className} src={url} alt={alt} loading={loading} />;
}
