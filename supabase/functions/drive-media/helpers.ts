export type DriveMediaVariant = 'thumbnail' | 'preview' | 'original' | 'download' | 'watermark';

export function parseDriveMediaVariant(value: unknown): DriveMediaVariant {
  if (value === 'thumbnail' || value === 'original' || value === 'download' || value === 'watermark') {
    return value;
  }
  return 'preview';
}

/** Direct `original` variant requests remain studio-only. The handler may resolve an authorized gallery `preview` to the original when the Studio's quality setting allows it. */
export function canServeDriveOriginal(variant: DriveMediaVariant, studioRequest: boolean): boolean {
  return variant !== 'original' || studioRequest;
}


/** Public gallery thumbnails never fall back to the unmodified Drive original,
 * including the event cover. If Google has no safe thumbnail rendition, fail closed.
 */
export function canFallbackToOriginalForGalleryCover(
  _variant: string,
  _accessType: string | undefined,
  _mediaAssetId: unknown,
  _coverMediaId: unknown,
  _allPhotosAllowed: boolean,
): boolean {
  void _variant;
  void _accessType;
  void _mediaAssetId;
  void _coverMediaId;
  void _allPhotosAllowed;
  return false;
}


/** Root guest tokens may only load the selected cover thumbnail before registration. */
export function canAccessGalleryMediaType(accessType: string | undefined, isGuestLandingCover: boolean): boolean {
  return accessType === 'client' ||
    accessType === 'individual' ||
    (accessType === 'guest' && isGuestLandingCover);
}


/**
 * Public client/guest preview requests must never resolve to a Drive original.
 * Studio requests are handled separately by the authenticated media handler.
 */
export function shouldUseOriginalGalleryPreview(
  _variant: string,
  _accessType: string | undefined,
  _downloadQuality: unknown,
): boolean {
  void _variant;
  void _accessType;
  void _downloadQuality;
  return false;
}

/**
 * Use a bounded Google Drive thumbnail rendition for every public preview,
 * including the Studio's "Original" delivery setting. The setting controls
 * permitted downloads, not whether a public preview can fetch an unwatermarked original.
 */
export function getCompressedPreviewMaxDimension(
  variant: string,
  _downloadQuality: unknown,
  configuredMaxDimension: unknown,
): number | undefined {
  if (variant !== 'preview') return undefined;
  const parsed = typeof configuredMaxDimension === 'number'
    ? configuredMaxDimension
    : Number(configuredMaxDimension);
  const value = Number.isFinite(parsed) && parsed > 0 ? parsed : 2400;
  // Public previews are deliberately capped at 2400 px even if the Studio's
  // compressed-download setting is configured above that size.
  return Math.max(1200, Math.min(2400, Math.round(value)));
}

/** Watermarked public downloads must use a preview rendition, never the Drive original. */
export function shouldUsePreviewForWatermarkedPublicDownload(
  variant: string,
  hasGalleryAccessToken: boolean,
  watermarkEnabled: boolean,
): boolean {
  return variant === 'download' && hasGalleryAccessToken && watermarkEnabled;
}


/** Increase Google's default thumbnail rendition to the Studio's compressed preview size. */
export function resizeGoogleThumbnailUrl(url: URL, maxDimension: number): string {
  const suffix = /=(?:s\d+|w\d+-h\d+)(?:-[a-z0-9-]+)?$/i;
  const replacement = '=s' + String(Math.max(1200, Math.min(6000, Math.round(maxDimension))));
  url.pathname = suffix.test(url.pathname)
    ? url.pathname.replace(suffix, replacement)
    : url.pathname + replacement;
  return url.toString();
}
