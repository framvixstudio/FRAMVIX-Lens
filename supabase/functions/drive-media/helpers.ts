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
