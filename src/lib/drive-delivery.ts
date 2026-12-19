import { supabase } from './supabase';
import type { WatermarkSettings } from './types';

export type DriveMediaVariant = 'thumbnail' | 'preview' | 'original' | 'download' | 'watermark';

// Keep one event watermark logo blob per active bearer token in memory only.
const watermarkLogoRequests = new Map<string, Promise<Blob>>();

export async function fetchDriveMediaBlob(
  token: string,
  mediaAssetId: string | undefined,
  variant: DriveMediaVariant = 'preview',
  options: { sessionId?: string; noticeVersion?: string; passwordSession?: string; expectedMimeType?: string; timeoutMs?: number; studio?: { ownerId: string; eventId: string } } = {},
 ): Promise<Blob> {
  if (!supabase) throw new Error('Gallery services are not configured.');
  if (!mediaAssetId) {
    const cacheKey = options.studio ? 'studio:' + options.studio.ownerId + ':' + options.studio.eventId : token;
    const cached = watermarkLogoRequests.get(cacheKey);
    if (cached) return await cached;
    const request = fetchDriveMediaBlobUncached(token, mediaAssetId, variant, options);
    watermarkLogoRequests.set(cacheKey, request);
    try { return await request; }
    catch (error) { watermarkLogoRequests.delete(cacheKey); throw error; }
  }
  return await fetchDriveMediaBlobUncached(token, mediaAssetId, variant, options);
}

async function fetchDriveMediaBlobUncached(
  token: string,
  mediaAssetId: string | undefined,
  variant: DriveMediaVariant,
  options: { sessionId?: string; noticeVersion?: string; passwordSession?: string; expectedMimeType?: string; timeoutMs?: number; studio?: { ownerId: string; eventId: string } },
): Promise<Blob> {
  if (!supabase) throw new Error('Gallery services are not configured.');
  const body: Record<string, unknown> = options.studio
    ? {
        action: 'media',
        owner_id: options.studio.ownerId,
        event_id: options.studio.eventId,
        variant,
        ...(mediaAssetId ? { media_asset_id: mediaAssetId } : { logo: true }),
      }
    : {
        action: 'media',
        token,
        variant,
        ...(mediaAssetId ? { media_asset_id: mediaAssetId } : {}),
        ...(options.sessionId ? { session_id: options.sessionId } : {}),
        ...(options.noticeVersion ? { notice_version: options.noticeVersion } : {}),
        ...(options.passwordSession ? { password_session: options.passwordSession } : {}),
      };
  const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!projectUrl || !publishableKey) throw new Error('Gallery services are not configured.');
  const { data: sessionData } = await supabase.auth.getSession();
  const headers = new Headers({
    'apikey': publishableKey,
    'Content-Type': 'application/json',
  });
  if (sessionData.session?.access_token) {
    headers.set('Authorization', 'Bearer ' + sessionData.session.access_token);
  }
  const response = await fetch(projectUrl.replace(/\/$/, '') + '/functions/v1/drive-media', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    ...(options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
  });
  if (!response.ok) {
    let message = 'Google Drive could not return this photo (' + response.status + ').';
    try {
      const payload = await response.json() as { error?: string };
      if (payload.error) message = payload.error;
    } catch { /* retain HTTP fallback */ }
    throw new Error(message);
  }
  const contentType = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const expectedMimeType = options.expectedMimeType?.split(';')[0].trim().toLowerCase() ?? '';
  const resolvedMimeType = contentType.startsWith('image/') || contentType.startsWith('video/')
    ? contentType
    : (expectedMimeType.startsWith('image/') || expectedMimeType.startsWith('video/'))
      ? expectedMimeType
      : '';
  if (!resolvedMimeType) {
    throw new Error('The Drive media response was not an image or video file.');
  }
  const blob = await response.blob();
  // Drive can stream an otherwise-valid image as application/octet-stream. Restore the
  // already-known MIME type from the private media record so image previews/downloads work.
  return blob.type === resolvedMimeType ? blob : new Blob([blob], { type: resolvedMimeType });
}

export async function createDeliveryBlob(
  source: Blob,
  logo: Blob | null,
  settings?: Partial<WatermarkSettings>,
): Promise<{ blob: Blob; extension: string }> {
  const configuration = {
    enabled: false,
    position: 'bottom-right' as const,
    opacity: 62,
    sizePercent: 18,
    downloadQuality: 'original' as const,
    compressedMaxDimension: 2400,
    compressedQuality: 82,
    ...settings,
  };
  const shouldWatermark = configuration.enabled && source.type.startsWith('image/');
  if (source.type.startsWith('video/')) return { blob: source, extension: extensionForMime(source.type) };
  if (shouldWatermark && !logo) {
    throw new Error('Upload your transparent watermark logo in the studio before enabling watermarked downloads.');
  }
  const compressed = configuration.downloadQuality === 'compressed';
  if (!shouldWatermark && !compressed) {
    return { blob: source, extension: extensionForMime(source.type) };
  }

  let bitmap: ImageBitmap | null = null;
  let logoBitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(source);
    if (shouldWatermark && logo) logoBitmap = await createImageBitmap(logo);

    const maxDimension = compressed
      ? Math.max(640, Math.min(6000, Number(configuration.compressedMaxDimension) || 2400))
      : Math.max(bitmap.width, bitmap.height);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const sourceMime = source.type.toLowerCase();
    const preserveTransparency = sourceMime === 'image/png' || sourceMime === 'image/webp';
    const outputMime = preserveTransparency ? sourceMime : 'image/jpeg';
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: preserveTransparency });
    if (!context) throw new Error('This browser cannot prepare the delivery file.');
    if (!preserveTransparency) {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    if (logoBitmap) {
      const relativeWidth = Math.max(5, Math.min(35, Number(configuration.sizePercent) || 18)) / 100;
      const logoWidth = Math.min(width * relativeWidth, width * 0.45);
      const logoHeight = logoWidth * (logoBitmap.height / logoBitmap.width);
      const margin = Math.max(12, Math.round(Math.min(width, height) * 0.035));
      let x = width - margin - logoWidth;
      let y = height - margin - logoHeight;
      if (configuration.position === 'bottom-left') x = margin;
      if (configuration.position === 'top-right') y = margin;
      if (configuration.position === 'top-left') { x = margin; y = margin; }
      if (configuration.position === 'center') { x = (width - logoWidth) / 2; y = (height - logoHeight) / 2; }
      context.save();
      context.globalAlpha = Math.max(0.08, Math.min(1, Number(configuration.opacity) / 100));
      context.drawImage(logoBitmap, x, y, logoWidth, logoHeight);
      context.restore();
    }

    const quality = compressed
      ? Math.max(0.45, Math.min(0.98, Number(configuration.compressedQuality) / 100))
      : 0.98;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => value ? resolve(value) : reject(new Error('Could not encode the delivery photo.')),
        outputMime,
        outputMime === 'image/png' ? undefined : quality,
      );
    });
    // Some browsers fall back to PNG when WebP canvas encoding is unavailable.
    // Derive the extension from the browser's actual output MIME type.
    return { blob, extension: extensionForMime(blob.type || outputMime) };
  } finally {
    bitmap?.close();
    logoBitmap?.close();
  }
}

function extensionForMime(mimeType: string) {
  if (mimeType === 'video/mp4') return 'mp4';
  if (mimeType === 'video/quicktime') return 'mov';
  if (mimeType === 'video/webm') return 'webm';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/avif') return 'avif';
  return 'jpg';
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Large original photos can take longer than a few seconds to start downloading.
  // Keep the object URL alive long enough for the browser's download manager to consume it.
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
