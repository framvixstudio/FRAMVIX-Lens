import { canServeDriveOriginal, canFallbackToOriginalForGalleryCover, parseDriveMediaVariant } from './helpers.ts';

Deno.test('Drive media variant parser recognises the studio original variant', () => {
  if (parseDriveMediaVariant('original') !== 'original') {
    throw new Error('The original media variant was not recognised.');
  }
  if (parseDriveMediaVariant('unknown') !== 'preview') {
    throw new Error('Unknown variants must safely fall back to preview.');
  }
});

Deno.test('full-resolution originals are restricted to authenticated studio requests', () => {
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
