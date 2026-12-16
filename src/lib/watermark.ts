import { DEFAULT_WATERMARK_SETTINGS, type MediaAsset, type WatermarkSettings } from './types';
import { createDeliveryBlob, triggerBlobDownload } from './drive-delivery';

/** Creates a client-side delivery copy. The Google Drive original is never modified. */
export async function createWatermarkedBlob(
  source: Blob,
  settings?: Partial<WatermarkSettings>,
  logo?: Blob | null,
): Promise<Blob> {
  const result = await createDeliveryBlob(source, logo ?? null, {
    ...DEFAULT_WATERMARK_SETTINGS,
    ...settings,
  });
  return result.blob;
}

export async function createWatermarkedAssetBlob(
  asset: MediaAsset,
  settings?: Partial<WatermarkSettings>,
  logo?: Blob | null,
) {
  return createWatermarkedBlob(asset.blob, settings, logo);
}

export async function downloadWatermarkedAsset(
  asset: MediaAsset,
  settings?: Partial<WatermarkSettings>,
  logo?: Blob | null,
) {
  const configuration = { ...DEFAULT_WATERMARK_SETTINGS, ...settings };
  const result = await createDeliveryBlob(asset.blob, logo ?? null, configuration);
  const baseName = asset.name.replace(/\.[^.]+$/, '') || 'FRAMVIX-Lens-media';
  const suffix = configuration.enabled && asset.mimeType.startsWith('image/') ? '-watermarked.' : '.';
  triggerBlobDownload(result.blob, baseName + suffix + result.extension);
}
