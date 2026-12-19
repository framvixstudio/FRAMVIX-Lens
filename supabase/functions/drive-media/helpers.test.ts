import { canServeDriveOriginal, canFallbackToOriginalForGalleryCover, canAccessGalleryMediaType, parseDriveMediaVariant, shouldUseOriginalGalleryPreview, getCompressedPreviewMaxDimension, shouldUsePreviewForWatermarkedPublicDownload, resizeGoogleThumbnailUrl } from './helpers.ts';

Deno.test('Drive media variant parser recognises the studio original variant', () => {
  if (parseDriveMediaVariant('original') !== 'original') {
    throw new Error('The original media variant was not recognised.');
  }
  if (parseDriveMediaVariant('unknown') !== 'preview') {
    throw new Error('Unknown variants must safely fall back to preview.');
  }
});

Deno.test('direct original variant requests are restricted to authenticated studio requests', () => {
  if (!canServeDriveOriginal('original', true)) {
    throw new Error('A signed-in studio request should be allowed to view the original.');
  }
  if (canServeDriveOriginal('original', false)) {
    throw new Error('A public gallery request must not receive the original file.');
  }
  if (!canServeDriveOriginal('preview', false)) {
    throw new Error('Public preview delivery must remain available.');
  }
});


Deno.test('only the configured event cover may fall back to a Drive original for hero rendering', () => {
  const coverId = '8e18f05e-1a2c-41f0-85f1-3c5b6f3d2977';
  if (!canFallbackToOriginalForGalleryCover('thumbnail', 'guest', coverId, coverId, false)) {
    throw new Error('A guest event-cover thumbnail should allow safe hero fallback.');
  }
  if (!canFallbackToOriginalForGalleryCover('thumbnail', 'client', coverId, coverId, false)) {
    throw new Error('A client event-cover thumbnail should allow safe hero fallback.');
  }
  if (!canFallbackToOriginalForGalleryCover('thumbnail', 'individual', coverId, coverId, true)) {
    throw new Error('A full-gallery VIP/guest cover should allow safe hero fallback.');
  }
  const denied = [
    canFallbackToOriginalForGalleryCover('thumbnail', 'individual', coverId, coverId, false),
    canFallbackToOriginalForGalleryCover('thumbnail', 'guest', 'other-photo', coverId, false),
    canFallbackToOriginalForGalleryCover('preview', 'client', coverId, coverId, false),
    canFallbackToOriginalForGalleryCover('download', 'client', coverId, coverId, false),
  ];
  if (denied.some(Boolean)) throw new Error('A non-cover or selfie-only photo was allowed to fall back to original.');
});


Deno.test('root guest tokens can access only the selected landing cover', () => {
  if (!canAccessGalleryMediaType('guest', true)) {
    throw new Error('The selected event cover should be allowed for the guest landing page.');
  }
  if (canAccessGalleryMediaType('guest', false)) {
    throw new Error('A guest discovery token must not browse arbitrary photos before registration.');
  }
  if (!canAccessGalleryMediaType('client', false) || !canAccessGalleryMediaType('individual', false)) {
    throw new Error('Registered/client gallery access should remain available.');
  }
  if (canAccessGalleryMediaType('unknown', true)) {
    throw new Error('Unknown access types must remain denied.');
  }
});


Deno.test('public client and guest preview requests never receive a Drive original', () => {
  const denied = [
    shouldUseOriginalGalleryPreview('preview', 'client', 'original'),
    shouldUseOriginalGalleryPreview('preview', 'individual', 'original'),
    shouldUseOriginalGalleryPreview('preview', 'client', 'compressed'),
    shouldUseOriginalGalleryPreview('preview', 'guest', 'original'),
    shouldUseOriginalGalleryPreview('thumbnail', 'client', 'original'),
  ];
  if (denied.some(Boolean)) {
    throw new Error('A public gallery preview must never resolve to the unmodified Drive original.');
  }
});

Deno.test('watermarked public downloads use a bounded preview instead of the Drive original', () => {
  if (!shouldUsePreviewForWatermarkedPublicDownload('download', true, true)) {
    throw new Error('A watermarked public download must be sourced from a protected preview rendition.');
  }
  if (shouldUsePreviewForWatermarkedPublicDownload('download', true, false)) {
    throw new Error('An unwatermarked download with explicit permission may use the original.');
  }
  if (shouldUsePreviewForWatermarkedPublicDownload('download', false, true)) {
    throw new Error('A studio request is not subject to public-download preview substitution.');
  }
  if (shouldUsePreviewForWatermarkedPublicDownload('preview', true, true)) {
    throw new Error('Ordinary previews should follow the normal bounded preview path.');
  }
});

Deno.test('all public gallery previews use a configured bounded max dimension', () => {
  if (getCompressedPreviewMaxDimension('preview', 'original', 2400) !== 2400) {
    throw new Error('Original delivery setting must not bypass the bounded public preview.');
  }
  if (getCompressedPreviewMaxDimension('preview', 'compressed', 3600) !== 3600) {
    throw new Error('The configured compressed preview dimension was not preserved.');
  }
  if (getCompressedPreviewMaxDimension('preview', 'original', 99999) !== 6000) {
    throw new Error('Public preview dimensions must be clamped to the maximum.');
  }
  if (getCompressedPreviewMaxDimension('preview', 'original', 20) !== 1200) {
    throw new Error('Public preview dimensions must be clamped to the minimum.');
  }
  if (getCompressedPreviewMaxDimension('thumbnail', 'compressed', 2400) !== undefined) {
    throw new Error('Grid thumbnail requests must not be enlarged.');
  }
});


Deno.test('Google compressed preview URL replaces the default thumbnail size', () => {
  const url = new URL('https://lh3.googleusercontent.com/private-image=s220');
  const resized = resizeGoogleThumbnailUrl(url, 2400);
  if (!resized.endsWith('=s2400')) {
    throw new Error('The default Google thumbnail size was not upgraded to the configured preview size.');
  }
});

Deno.test('Google compressed preview URL safely adds a size when one is absent', () => {
  const url = new URL('https://lh3.googleusercontent.com/private-image');
  const resized = resizeGoogleThumbnailUrl(url, 4000);
  if (!resized.endsWith('=s4000')) {
    throw new Error('A configured compressed preview size was not added to the Google thumbnail URL.');
  }
});
