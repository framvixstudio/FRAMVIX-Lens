export type DriveMediaVariant = 'thumbnail' | 'preview' | 'original' | 'download' | 'watermark';

export function parseDriveMediaVariant(value: unknown): DriveMediaVariant {
  if (value === 'thumbnail' || value === 'original' || value === 'download' || value === 'watermark') {
    return value;
  }
  return 'preview';
}

/** Full-size originals must never be available through a public gallery bearer token. */
export function canServeDriveOriginal(variant: DriveMediaVariant, studioRequest: boolean): boolean {
  return variant !== 'original' || studioRequest;
}


/** A selected event cover may use the Drive original as a last-resort hero image.
 * This does not grant original-file fallback for other guest/client gallery photos.
 */
export function canFallbackToOriginalForGalleryCover(
  variant: string,
  accessType: string | undefined,
  mediaAssetId: unknown,
  coverMediaId: unknown,
  allPhotosAllowed: boolean,
): boolean {
  if (variant !== 'thumbnail' || typeof mediaAssetId !== 'string' ||
      typeof coverMediaId !== 'string' || !mediaAssetId || mediaAssetId !== coverMediaId) {
    return false;
  }
  return accessType === 'client' || accessType === 'guest' ||
    (accessType === 'individual' && allPhotosAllowed);
}


/** Root guest tokens may only load the selected cover thumbnail before registration. */
export function canAccessGalleryMediaType(accessType: string | undefined, isGuestLandingCover: boolean): boolean {
  return accessType === 'client' ||
    accessType === 'individual' ||
    (accessType === 'guest' && isGuestLandingCover);
}


/**
 * Client and registered guest viewers may receive a full-resolution preview
 * only when the Studio's shared delivery setting is Original. A compressed
 * Studio setting keeps previews on Google's resized thumbnail rendition.
 * Root guest links never receive full-resolution media before registration.
 */
export function shouldUseOriginalGalleryPreview(
  variant: string,
  accessType: string | undefined,
  downloadQuality: unknown,
): boolean {
  return variant === 'preview' &&
    (accessType === 'client' || accessType === 'individual') &&
    downloadQuality !== 'compressed';
}

/** Return the configured compressed preview size, clamped to the Studio UI limits. */
export function getCompressedPreviewMaxDimension(
  variant: string,
  downloadQuality: unknown,
  configuredMaxDimension: unknown,
): number | undefined {
  if (variant !== 'preview' || downloadQuality !== 'compressed') return undefined;
  const parsed = typeof configuredMaxDimension === 'number'
    ? configuredMaxDimension
    : Number(configuredMaxDimension);
  const value = Number.isFinite(parsed) && parsed > 0 ? parsed : 2400;
  return Math.max(1200, Math.min(6000, Math.round(value)));
}
