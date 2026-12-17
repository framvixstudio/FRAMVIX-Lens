import {
  generateGalleryToken,
  hashGalleryToken,
  isGalleryToken,
  isGalleryLinkKind,
  isUuid,
} from './helpers.ts';

Deno.test('gallery tokens are 256-bit URL-safe bearer values', () => {
  const token = generateGalleryToken();
  if (token.length !== 43 || !isGalleryToken(token)) {
    throw new Error('Generated gallery token is not a 43-character base64url value.');
  }
  if (token.includes('=') || token.includes('+') || token.includes('/')) {
    throw new Error('Generated gallery token contains a non-URL-safe character.');
  }
});

Deno.test('gallery token digests use lowercase SHA-256 hex', async () => {
  const digest = await hashGalleryToken('framvix-lens-test-token');
  const expected = '05508517b42d8a09c56dd8ff77fcde5f3c138261535c42891cdcfece4886547a';
  if (digest !== expected) throw new Error('SHA-256 token digest does not match the expected value.');
});

Deno.test('gallery token and UUID validation reject malformed input', () => {
  if (isGalleryToken('not-a-token')) throw new Error('Malformed token was accepted.');
  if (!isUuid('234c30bf-d0dc-4c15-a0af-d4916cc03577')) throw new Error('Valid UUID was rejected.');
  if (isUuid('not-a-uuid')) throw new Error('Malformed UUID was accepted.');
});


Deno.test('gallery links expose exactly four supported permission profiles', () => {
  for (const kind of ['guest', 'client', 'full-guest', 'vip']) {
    if (!isGalleryLinkKind(kind)) throw new Error('Supported gallery link type was rejected: ' + kind);
  }
  for (const kind of ['individual', 'admin', 'selected-folders', '', null, 42]) {
    if (isGalleryLinkKind(kind)) throw new Error('Unsupported gallery link type was accepted: ' + String(kind));
  }
});
