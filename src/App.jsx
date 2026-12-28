import { Menu, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import CommandPalette from './components/CommandPalette';
import Sidebar from './components/Sidebar';
import { Empty } from './components/ui';
import { useRoute } from './lib/router';
import AccountPage from './pages/AccountPage';
import GitHubPage from './pages/GitHubPage';
import Home from './pages/Home';
import { ArchivePage, Built, Ideas, Ongoing, Review } from './pages/Lists';
import ProjectPage from './pages/ProjectPage';

export default function App() {
  const { path, query } = useRoute();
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
          <span className="brand-name">Forge</span>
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
