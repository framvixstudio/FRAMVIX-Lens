import { supabase } from './supabase';
import type { WatermarkSettings } from './types';

export type DriveMediaVariant = 'thumbnail' | 'preview' | 'download';

export async function fetchDriveMediaBlob(
  token: string,
  mediaAssetId: string | undefined,
  variant: DriveMediaVariant = 'preview',
  options: { sessionId?: string; noticeVersion?: string } = {},
): Promise<Blob> {
  if (!supabase) throw new Error('Gallery services are not configured.');
  const body: Record<string, unknown> = {
    action: 'media',
    token,
    variant,
    ...(mediaAssetId ? { media_asset_id: mediaAssetId } : {}),
    ...(options.sessionId ? { session_id: options.sessionId } : {}),
    ...(options.noticeVersion ? { notice_version: options.noticeVersion } : {}),
  };
  const { data, error } = await supabase.functions.invoke('drive-media', { body });
  if (error) {
    const message = data && typeof data === 'object' && 'error' in data
      ? String((data as { error: unknown }).error)
      : error.message;
    throw new Error(message || 'Google Drive could not return this photo.');
  }
  if (!(data instanceof Blob)) {
    const message = data && typeof data === 'object' && 'error' in data
      ? String((data as { error: unknown }).error)
      : 'The Drive media response was not a file.';
    throw new Error(message);
  }
  return data;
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
  const shouldWatermark = configuration.enabled;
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
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('This browser cannot prepare the delivery file.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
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
        'image/jpeg',
        quality,
      );
    });
    return { blob, extension: 'jpg' };
  } finally {
    bitmap?.close();
    logoBitmap?.close();
  }
}

function extensionForMime(mimeType: string) {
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
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 3000);
}
