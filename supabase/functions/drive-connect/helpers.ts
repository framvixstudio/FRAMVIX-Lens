const DEFAULT_ALLOWED_ORIGINS = [
  'https://framvix-lens.pages.dev',
  'https://lens.framvix.in',
  'http://localhost:5173',
] as const;

function normalizeAppOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Google Drive redirect origins must be complete app origins, such as https://lens.framvix.in.');
  }

  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
  const isSecure = url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback);
  if (!isSecure || url.origin !== value || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('Google Drive redirect origins must be HTTPS app origins. Only localhost may use HTTP.');
  }
  return url.origin;
}

/**
 * Build the callback from the browser origin that initiated OAuth.
 * The exact origin must be in GOOGLE_ALLOWED_REDIRECT_ORIGINS; never trust
 * arbitrary Origin/Referer values as redirect destinations.
 */
export function createGoogleRedirectUri(
  requestOrigin: string | null,
  configuredOrigins: string | null | undefined,
): string {
  if (!requestOrigin) {
    throw new Error('The app origin was not provided. Open Google Drive connection from the FRAMVIX Lens website.');
  }

  // Always retain the production Lens origin and local development origin.
  // Optional configured origins may add trusted environments, but cannot accidentally
  // remove production when a legacy secret contains only localhost.
  const configured = configuredOrigins?.trim()
    ? configuredOrigins.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
  const allowedOrigins = new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured].map(normalizeAppOrigin));
  const appOrigin = normalizeAppOrigin(requestOrigin);

  if (!allowedOrigins.has(appOrigin)) {
    throw new Error(
      'This app address is not approved for Google Drive sign-in. Add ' +
      appOrigin +
      ' to the GOOGLE_ALLOWED_REDIRECT_ORIGINS Supabase secret.',
    );
  }

  return appOrigin + '/drive/callback';
}
