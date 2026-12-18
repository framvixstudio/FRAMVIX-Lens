import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('FRAMVIX Lens root element was not found.');
}

const root = createRoot(rootElement);

async function mountApplication() {
  const guestRoute = /^\/(?:guest|gallery)\//.test(window.location.pathname);
  document.title = guestRoute ? 'FRAMVIX Gallery — Your event, beautifully kept' : 'FRAMVIX Lens — Studio Workspace';

  if (guestRoute) {
    await import('./guest.css');
    const { default: GuestApp } = await import('./guest-main');
    root.render(
      <StrictMode>
        <GuestApp />
      </StrictMode>,
    );
    return;
  }

  await import('./index.css');
  const { default: App } = await import('./App');
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void mountApplication().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'The application could not be opened.';
  rootElement.innerHTML = '<main style="min-height:100vh;display:grid;place-items:center;padding:24px;font:16px system-ui;color:#342a20;background:#f4eade"><p>' + message.replace(/[<>&]/g, '') + '</p></main>';
});
