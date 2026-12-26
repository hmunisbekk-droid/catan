import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HighNoon } from './noon/HighNoon';
import { Home } from './components/Home';
import { MafiaSite } from './mafia/Mafia';
import { StoSite } from './sto/Sto';
import { BazaarSite } from './bazaar/Bazaar';
import { Portal } from './components/Portal';
import { HEX_PATH } from './site';
import { RoomPage } from './components/RoomPage';
import { Rules } from './components/Rules';
import { ConfirmModal, Toasts } from './components/Toasts';
import './styles.css';
import './catalog.css';
import './table.css';
import './play.css';

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const route = path.replace(/^\/hex-settlers(?=\/|$)/, HEX_PATH);
  const room = path.match(/^\/room\/([A-Za-z0-9]{6})/);
  const page = /^\/mafia(?:\/|$)/.test(path) ? (
    <MafiaSite path={path} />
  ) : /^\/101(?:\/|$)/.test(path) ? (
    <StoSite path={path} />
  ) : /^\/bazaar(?:\/|$)/.test(path) ? (
    <BazaarSite path={path} />
  ) : /^\/high-noon(?:\/|$)/.test(path) ? (
    <HighNoon path={path} />
  ) : room ? (
    <RoomPage code={room[1].toUpperCase()} spectate={location.search.includes('spectate')} />
  ) : route === `${HEX_PATH}/rules` || route === '/rules' ? (
    <Rules />
  ) : route === HEX_PATH || route === `${HEX_PATH}/` ? (
    <Home />
  ) : (
    <Portal />
  );
  return (
    <>
      {page}
      <Toasts />
      <ConfirmModal />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Installable app: register the service worker in production builds only, so it never
// gets in the way of the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
