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

/**
 * These helpers operate on an already-loaded Blob. Drive-backed assets are metadata-only;
 * callers must fetch their source with fetchDriveMediaBlob before using these helpers.
 */
function requireAssetBlob(asset: MediaAsset): Blob {
  if (!asset.blob) {
    throw new Error('This media file is not cached in this browser. Load it from Google Drive before preparing a watermarked delivery.');
  }
  return asset.blob;
}

export async function createWatermarkedAssetBlob(
  asset: MediaAsset,
  settings?: Partial<WatermarkSettings>,
  logo?: Blob | null,
) {
  return createWatermarkedBlob(requireAssetBlob(asset), settings, logo);
}

export async function downloadWatermarkedAsset(
  asset: MediaAsset,
  settings?: Partial<WatermarkSettings>,
  logo?: Blob | null,
) {
  const configuration = { ...DEFAULT_WATERMARK_SETTINGS, ...settings };
  const result = await createDeliveryBlob(requireAssetBlob(asset), logo ?? null, configuration);
  const baseName = asset.name.replace(/\\.[^.]+$/, '') || 'FRAMVIX-Lens-media';
  const suffix = configuration.enabled && asset.mimeType.startsWith('image/') ? '-watermarked.' : '.';
  triggerBlobDownload(result.blob, baseName + suffix + result.extension);
}
