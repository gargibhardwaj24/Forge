import { ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cls } from '../lib/util';
import { StatusTag } from './ui';

const COMMITS = ['cache map tiles for offline use', 'fix marker flicker on zoom', 'wip: queue edits while offline'];

/** Adds `in` once the element scrolls into view. */
function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.35 });
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, seen];
}

/** Commits flowing into a project's stage, progress and next step. */
export default function Readout() {
  const [ref, seen] = useSeen();
  return (
    <div ref={ref} className={cls('land-read', seen && 'in')}>
      <ul className="mono" aria-label="Your commits">
        {COMMITS.map((c, i) => (
          <li key={c} style={{ '--i': i }}>
            {c}
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[16, 50, 84].map((y, i) => (
          <g key={y} style={{ '--i': i }}>
            <path d={`M0 ${y} C 55 ${y}, 45 50, 100 50`} />
            <path className="spark" pathLength="100" d={`M0 ${y} C 55 ${y}, 45 50, 100 50`} />
          </g>
        ))}
      </svg>
      <div className="land-card" aria-label="What Forge shows">
        <div className="land-card-top">
          <span>Tidepool</span>
          <StatusTag status="building" />
        </div>
        <p className="land-pct">60%</p>
        <div className="land-bar">
          <i />
        </div>
        <p className="land-next">
          <ArrowRight size={16} /> Next: finish the sync queue
        </p>
      </div>
    </div>
  );
}
