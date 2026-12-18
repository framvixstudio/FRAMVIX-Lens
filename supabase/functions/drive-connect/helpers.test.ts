import { createGoogleRedirectUri } from './helpers.ts';

Deno.test('Google OAuth returns to the Cloudflare production app, not localhost', () => {
  const uri = createGoogleRedirectUri(
    'https://lens.framvix.in',
    'https://lens.framvix.in,http://localhost:5173',
  );
  if (uri !== 'https://lens.framvix.in/drive/callback') {
    throw new Error('Production OAuth callback did not use the Cloudflare app origin.');
  }
});

Deno.test('Google OAuth keeps localhost available for local development', () => {
  const uri = createGoogleRedirectUri(
    'http://localhost:5173',
    'https://lens.framvix.in,http://localhost:5173',
  );
  if (uri !== 'http://localhost:5173/drive/callback') {
    throw new Error('Local OAuth callback did not use the local Vite origin.');
  }
});

Deno.test('Google OAuth supports an explicitly configured Cloudflare Pages preview origin', () => {
  const uri = createGoogleRedirectUri(
    'https://framvix-lens-preview.pages.dev',
    'https://lens.framvix.in,https://framvix-lens-preview.pages.dev',
  );
  if (uri !== 'https://framvix-lens-preview.pages.dev/drive/callback') {
    throw new Error('Configured Cloudflare preview origin was not retained.');
  }
});

Deno.test('Google OAuth rejects missing, unknown and insecure origins', () => {
  const cases: Array<[string | null, string | null]> = [
    [null, 'https://lens.framvix.in,http://localhost:5173'],
    ['https://attacker.example', 'https://lens.framvix.in,http://localhost:5173'],
    ['http://lens.framvix.in', 'https://lens.framvix.in,http://localhost:5173'],
    ['https://lens.framvix.in/untrusted', 'https://lens.framvix.in,http://localhost:5173'],
  ];

  for (const [origin, allowlist] of cases) {
    let rejected = false;
    try {
      createGoogleRedirectUri(origin, allowlist);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error('An untrusted Google OAuth origin was accepted: ' + String(origin));
  }
});


Deno.test('production Lens origin remains approved when legacy secrets only list localhost', () => {
  const callback = createGoogleRedirectUri('https://lens.framvix.in', 'http://localhost:5173');
  if (callback !== 'https://lens.framvix.in/drive/callback') {
    throw new Error('Production Google OAuth must return to the production Lens host.');
  }
});

Deno.test('local development redirects remain available when production is configured', () => {
  const callback = createGoogleRedirectUri('http://localhost:5173', 'https://lens.framvix.in');
  if (callback !== 'http://localhost:5173/drive/callback') {
    throw new Error('Local development callback should remain supported.');
  }
});


Deno.test('Pages production and custom Lens domain remain approved when secrets only list localhost', () => {
  const pages = createGoogleRedirectUri('https://framvix-lens.pages.dev', 'http://localhost:5173');
  const custom = createGoogleRedirectUri('https://lens.framvix.in', 'http://localhost:5173');
  if (pages !== 'https://framvix-lens.pages.dev/drive/callback') {
    throw new Error('Pages production OAuth must return to the Pages production host.');
  }
  if (custom !== 'https://lens.framvix.in/drive/callback') {
    throw new Error('Custom-domain OAuth must return to lens.framvix.in.');
  }
});
