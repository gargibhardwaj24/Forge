import { Menu, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import CommandPalette from './components/CommandPalette';
import Logo from './components/Logo';
import Sidebar from './components/Sidebar';
import { Empty } from './components/ui';
import { useCloud } from './cloud';
import { useRoute } from './lib/router';
import AccountPage from './pages/AccountPage';
import GitHubPage from './pages/GitHubPage';
import Home from './pages/Home';
import Landing from './pages/Landing';
import { ArchivePage, Built, Ideas, Ongoing, Review } from './pages/Lists';
import ProjectPage from './pages/ProjectPage';
import { useStore } from './store';

export default function App() {
  const { path, query } = useRoute();
  const cloud = useCloud();
  const { state } = useStore();
  const [palette, setPalette] = useState(false);
  const [nav, setNav] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    setNav(false);
  }, [path]);

  // With accounts on, nothing of the app shows until you're signed in and your own projects have loaded.
  if (cloud.configured && cloud.ready && !cloud.user) return <Landing />;
  if (cloud.configured && (!cloud.ready || state.base?.userId !== cloud.user.id))
    return (
      <div className="opening" role="status">
        {cloud.user && cloud.error && !cloud.syncing ? (
          <>
            <p>Couldn’t open your projects: {cloud.error}</p>
            <div className="pills">
              <button className="pill" onClick={cloud.sync}>
                Try again
              </button>
              <button className="pill ghost" onClick={cloud.signOut}>
                Sign out
              </button>
            </div>
          </>
        ) : (
          <p className="muted opening-wait">Opening Forge…</p>
        )}
      </div>
    );

  let page;
  if (path === '/') page = <Home />;
  else if (path === '/ideas') page = <Ideas />;
  else if (path === '/ongoing') page = <Ongoing />;
  else if (path === '/built') page = <Built />;
  else if (path === '/archive') page = <ArchivePage />;
  else if (path === '/review') page = <Review />;
  else if (path === '/github') page = <GitHubPage />;
  else if (path === '/account') page = <AccountPage />;
  else if (path.startsWith('/p/')) page = <ProjectPage key={path} id={path.slice(3)} query={query} />;
  else
    page = (
      <div className="page">
        <Empty title="Nothing here">
          <a href="#/">Back home</a>
        </Empty>
      </div>
    );

  return (
    <div className="app">
      <Sidebar path={path} open={nav} onClose={() => setNav(false)} onSearch={() => setPalette(true)} />
      <main className="main">
        <div className="mobile-bar">
          <button className="icon-btn" onClick={() => setNav(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <Logo size={22} />
          <button className="icon-btn" onClick={() => setPalette(true)} aria-label="Search">
            <Search size={18} />
          </button>
        </div>
        {page}
      </main>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
