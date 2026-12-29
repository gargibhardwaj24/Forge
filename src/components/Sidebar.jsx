import { Archive, Cloud, Download, Github, Hammer, House, Lightbulb, Rocket, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { GROUPS } from '../lib/constants';
import { byLastWorked, getNeglected } from '../lib/insights';
import { useStore, useToast } from '../store';
import { useCloud } from '../cloud';
import { useGitHub } from '../github';
import { cls, relTime } from '../lib/util';
import { heatOf, metal } from '../lib/heat';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';

const NAV = [
  { to: '/', label: 'Home', icon: House },
  { to: '/ideas', label: 'Ideas', icon: Lightbulb, group: 'ideas' },
  { to: '/ongoing', label: 'Ongoing', icon: Hammer, group: 'ongoing' },
  { to: '/built', label: 'Built', icon: Rocket, group: 'built' },
  { to: '/archive', label: 'Archive', icon: Archive, group: 'archive' },
  { to: '/github', label: 'GitHub', icon: Github },
];

function NavIcon(props) {
  const Icon = props.icon;
  return <Icon size={17} strokeWidth={1.75} />;
}

export default function Sidebar({ path, open, onClose, onSearch }) {
  const { projects, replace, resetSample } = useStore();
  const toast = useToast();
  const gh = useGitHub();
  const cloud = useCloud();
  const everywhere = cloud.user ? ' This applies to your account on every device.' : '';
  const [menu, setMenu] = useState(false);
  const fileRef = useRef(null);

  const count = (g) => projects.filter((p) => GROUPS[g].statuses.includes(p.status)).length;
  const neglected = getNeglected(projects).length;
  const building = projects.filter((p) => p.status === 'building').sort(byLastWorked).slice(0, 6);

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ projects }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `forge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMenu(false);
  };

  const importData = async (file) => {
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.projects)) throw new Error();
      if (cloud.user && !confirm(`Replace your projects with this backup?${everywhere}`)) return;
      replace(data);
      toast(`Imported ${data.projects.length} projects`);
    } catch {
      toast('That file doesn’t look like a Forge backup');
    }
    setMenu(false);
  };

  return (
    <>
      <div className={cls('scrim', open && 'show')} onClick={onClose} />
      <aside className={cls('sidebar', open && 'open')}>
        <div className="brand">
          <Logo size={26} />
          <button className="icon-btn only-mobile" onClick={onClose} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>

        <button className="search-btn" onClick={onSearch}>
          <Search size={15} />
          <span>Search or capture</span>
          <kbd className="mono">⌘K</kbd>
        </button>

        <nav className="nav">
          {NAV.map(({ to, label, icon, group }) => (
            <a key={to} href={`#${to}`} className={cls('nav-item', path === to && 'active')}>
              <NavIcon icon={icon} />
              <span>{label}</span>
              {group && <span className="nav-count mono">{count(group)}</span>}
              {to === '/github' && (
                <span
                  className={cls('gh-dot', gh.connected && 'on', gh.syncing && 'busy', gh.error && 'err')}
                  title={gh.error || (gh.connected ? `Synced ${gh.lastSyncAt ? relTime(gh.lastSyncAt) : '—'}` : 'Not connected')}
                />
              )}
            </a>
          ))}
        </nav>

        {neglected > 0 && (
          <a href="#/review" className={cls('nav-review', path === '/review' && 'active')}>
            <span className="pulse" />
            {neglected} need a decision
          </a>
        )}

        {building.length > 0 && (
          <div className="side-section">
            <p className="side-label">On the anvil</p>
            {building.map((p) => (
              <a
                key={p.id}
                href={`#/p/${p.id}`}
                className={cls('side-project', path === `/p/${p.id}` && 'active')}
              >
                <span className="side-metal" style={{ '--lo': metal(heatOf(p)).lo, '--hi': metal(heatOf(p)).hi, '--h': heatOf(p) }} />
                <span className="truncate">{p.name}</span>
              </a>
            ))}
          </div>
        )}

        <div className="side-foot">
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <a href="#/account" onClick={() => setMenu(false)}>
                <Cloud size={14} /> Account & reminders
              </a>
              <button onClick={exportData}>
                <Download size={14} /> Export backup
              </button>
              <button onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> Import backup
              </button>
              {!cloud.user && (
                <button
                  onClick={() => {
                    if (confirm('Replace everything with the sample projects?')) resetSample();
                    setMenu(false);
                  }}
                >
                  <RotateCcw size={14} /> Load sample data
                </button>
              )}
              <button
                className="danger"
                onClick={() => {
                  if (confirm(`Delete every project?${everywhere} Export a backup first if you want to keep them.`))
                    replace({ projects: [] });
                  setMenu(false);
                }}
              >
                <Trash2 size={14} /> Start fresh
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => e.target.files[0] && importData(e.target.files[0])}
          />
          <ThemeToggle />
          <button className="foot-btn" onClick={() => setMenu((m) => !m)}>
            {!cloud.user
              ? 'Saved in this browser only'
              : cloud.error
                ? 'Not saved to your account yet'
                : cloud.syncing
                  ? 'Saving…'
                  : 'Saved to your account'}
            <span className="muted"> · manage</span>
          </button>
        </div>
      </aside>
    </>
  );
}
