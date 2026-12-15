import { DEFAULT_WATERMARK_SETTINGS, type MediaAsset, type WatermarkSettings } from './types';

/**
 * Produces a delivery copy. The source Blob is never mutated or replaced.
 * Watermarks are rendered at the source image's full dimensions.
 */
export async function createWatermarkedBlob(source: Blob, settings?: Partial<WatermarkSettings>): Promise<Blob> {
  const watermark = { ...DEFAULT_WATERMARK_SETTINGS, ...settings };
  if (!watermark.enabled || !source.type.startsWith('image/')) return source;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(source);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot render the photo watermark.');

    context.drawImage(bitmap, 0, 0);
    const fontSize = Math.max(14, Math.round(bitmap.width * Math.min(8, Math.max(1, watermark.sizePercent)) / 100));
    const margin = Math.max(16, Math.round(bitmap.width * 0.035));
    const paddingX = Math.round(fontSize * 0.58);
    const paddingY = Math.round(fontSize * 0.38);
    const label = (watermark.text.trim() || 'FRAMVIX STUDIO').slice(0, 80);
    context.font = '600 ' + fontSize + 'px Arial, Helvetica, sans-serif';
    context.textBaseline = 'middle';
    const textWidth = context.measureText(label).width;
    const boxWidth = textWidth + paddingX * 2;
    const boxHeight = fontSize + paddingY * 2;

    let x = bitmap.width - margin - boxWidth;
    let y = bitmap.height - margin - boxHeight;
    if (watermark.position === 'bottom-left') x = margin;
    if (watermark.position === 'top-right') y = margin;
    if (watermark.position === 'top-left') { x = margin; y = margin; }
    if (watermark.position === 'center') { x = (bitmap.width - boxWidth) / 2; y = (bitmap.height - boxHeight) / 2; }

    context.save();
    context.globalAlpha = Math.max(0.08, Math.min(1, watermark.opacity / 100));
    context.fillStyle = watermark.color;
    context.shadowColor = 'rgba(0, 0, 0, 0.55)';
    context.shadowBlur = Math.max(2, fontSize * 0.22);
    context.shadowOffsetY = Math.max(1, fontSize * 0.06);
    context.fillText(label, x + paddingX, y + boxHeight / 2);
    context.restore();

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode the watermarked photo.')), 'image/jpeg', 0.94);
    });
  } finally {
    bitmap?.close();
  }
}

export async function createWatermarkedAssetBlob(asset: MediaAsset, settings?: Partial<WatermarkSettings>) {
  return createWatermarkedBlob(asset.blob, settings);
}

export async function downloadWatermarkedAsset(asset: MediaAsset, settings?: Partial<WatermarkSettings>) {
  const watermark = { ...DEFAULT_WATERMARK_SETTINGS, ...settings };
  const blob = await createWatermarkedAssetBlob(asset, watermark);
  const isWatermarkedImage = watermark.enabled && asset.mimeType.startsWith('image/');
  const filename = isWatermarkedImage
    ? asset.name.replace(/\.[^.]+$/, '') + '-watermarked.jpg'
    : asset.name;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'FRAMVIX-Lens-media';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
