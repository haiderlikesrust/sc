import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import './styles.css';
import { loadConfig, refreshMe, refreshTreasury } from './lib/api';
import { applyTheme, app } from './lib/store';
import { Landing } from './components/Landing';
import { Studio } from './components/Studio';
import { Toasts } from './components/ui';

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  useEffect(() => {
    applyTheme(app.get().settings.theme);
    loadConfig()
      .then((c) => (document.title = `${c.brand.name} — the AI code studio in your browser`))
      .catch(() => {});
    refreshMe();
    refreshTreasury();
    const t = setInterval(refreshTreasury, 60_000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      {path.startsWith('/studio') ? <Studio /> : <Landing />}
      <Toasts />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
