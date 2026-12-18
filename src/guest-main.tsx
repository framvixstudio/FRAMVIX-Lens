import { BrowserRouter, Route, Routes } from 'react-router-dom';
import GuestGalleryPage from './pages/GuestGalleryPage';

function GuestNotFound() {
  return (
    <main className="guest-portal-shell guest-standalone-not-found">
      <section>
        <div className="eyebrow">FRAMVIX STUDIO · PRIVATE GALLERY</div>
        <h1>This gallery link could not be opened.</h1>
        <p>Check the link shared by the studio or ask them to generate a fresh Guest Discovery link.</p>
      </section>
    </main>
  );
}

export default function GuestApp() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/guest/:slug/:token" element={<GuestGalleryPage />} />
        <Route path="/gallery/:slug/:token" element={<GuestGalleryPage />} />
        <Route path="*" element={<GuestNotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
