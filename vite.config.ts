import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Google Identity Services uses a popup for browser-only Drive Picker tokens.
// Allow that popup to retain its opener relationship in local development.
// Do not enable crossOriginIsolated / COEP here; Google Picker needs third-party
// resources and the studio's local browser workflow does not require SAB.
const googlePopupHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
};

export default defineConfig({
  plugins: [react()],
  server: {
    headers: googlePopupHeaders,
  },
  preview: {
    headers: googlePopupHeaders,
  },
});
