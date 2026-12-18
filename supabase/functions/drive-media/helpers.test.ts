import { canServeDriveOriginal, canFallbackToOriginalForGalleryCover, canAccessGalleryMediaType, parseDriveMediaVariant, shouldUseOriginalGalleryPreview, getCompressedPreviewMaxDimension, resizeGoogleThumbnailUrl } from './helpers.ts';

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


Deno.test('client and registered guest photo viewers follow the Studio preview quality', () => {
  if (!shouldUseOriginalGalleryPreview('preview', 'client', 'original')) {
    throw new Error('Client viewers should receive original previews when the Studio selects Original quality.');
  }
  if (!shouldUseOriginalGalleryPreview('preview', 'individual', 'original')) {
    throw new Error('Registered guest viewers should receive original previews when the Studio selects Original quality.');
  }
  if (shouldUseOriginalGalleryPreview('preview', 'client', 'compressed')) {
    throw new Error('Compressed Studio settings must not send original previews.');
  }
  if (shouldUseOriginalGalleryPreview('preview', 'guest', 'original')) {
    throw new Error('A root guest token must not receive an original preview before registration.');
  }
  if (shouldUseOriginalGalleryPreview('thumbnail', 'client', 'original')) {
    throw new Error('Grid thumbnails must remain thumbnails even when Original quality is selected.');
  }
});

Deno.test('compressed gallery previews use the configured bounded max dimension', () => {
  if (getCompressedPreviewMaxDimension('preview', 'compressed', 3600) !== 3600) {
    throw new Error('The configured compressed preview dimension was not preserved.');
  }
  if (getCompressedPreviewMaxDimension('preview', 'compressed', 99999) !== 6000) {
    throw new Error('Compressed preview dimensions must be clamped to the maximum.');
  }
  if (getCompressedPreviewMaxDimension('preview', 'compressed', 20) !== 1200) {
    throw new Error('Compressed preview dimensions must be clamped to the minimum.');
  }
  if (getCompressedPreviewMaxDimension('thumbnail', 'compressed', 2400) !== undefined) {
    throw new Error('Thumbnail grid requests must not be enlarged.');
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
