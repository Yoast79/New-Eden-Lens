import { useEffect, useState } from 'react';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { ModulesPage } from './pages/ModulesPage';
import { GalleryPage } from './pages/GalleryPage';
import { ChangelogPage } from './pages/ChangelogPage';
import { FaqPage } from './pages/FaqPage';
import { HelpPage } from './pages/HelpPage';
import { AdminPage } from './pages/AdminPage';
import type { PageId } from './types/site';

function getPageFromHash(): PageId {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (['modules', 'gallery', 'changelog', 'faq', 'help', 'admin'].includes(hash)) {
    return hash as PageId;
  }
  return 'home';
}

export function App() {
  const [page, setPage] = useState<PageId>(getPageFromHash);
  const [selectedModuleId, setSelectedModuleId] = useState<string>('tactical-map');
  const [galleryLabel, setGalleryLabel] = useState<string | null>(null);
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    void fetch('/api/stats', { method: 'POST' }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onHash = () => setPage(getPageFromHash());
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const navigate = (next: PageId) => {
    window.location.hash = next === 'home' ? '' : `#/${next}`;
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#050816] text-slate-100">
      {/* Parallax Space Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          style={{
            backgroundImage: "url('/bg-space.jpg')",
            transform: `translate3d(0, ${Math.min(0, -scrollY * 0.14)}px, 0) scale(1.08)`
          }}
          className="h-[130vh] w-full bg-cover bg-center bg-no-repeat transition-transform duration-75 will-change-transform"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#050816]/40 via-[#050816]/35 to-[#050816]/75" />
      </div>

      <Navbar page={page} onNavigate={navigate} />

      <main className="relative z-10 mx-auto max-w-7xl px-4 pb-12 pt-28 sm:px-6 md:pt-24">
        {page === 'home' ? (
          <HomePage onNavigate={navigate} onSelectModule={setSelectedModuleId} />
        ) : page === 'modules' ? (
          <ModulesPage
            selectedModuleId={selectedModuleId}
            onSelectModule={setSelectedModuleId}
            onOpenGalleryForModule={(label) => {
              setGalleryLabel(label);
              navigate('gallery');
            }}
          />
        ) : page === 'gallery' ? (
          <GalleryPage initialLabel={galleryLabel} onClearInitialLabel={() => setGalleryLabel(null)} />
        ) : page === 'changelog' ? (
          <ChangelogPage />
        ) : page === 'faq' ? (
          <FaqPage />
        ) : page === 'help' ? (
          <HelpPage />
        ) : (
          <AdminPage />
        )}
      </main>

      <Footer onNavigate={navigate} />
    </div>
  );
}
export default App;
