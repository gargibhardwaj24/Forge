import { STATUS } from '../lib/constants';
import { fmtDate, relTime } from '../lib/util';

export function describe(e) {
  switch (e.type) {
    case 'created':
      return { text: e.text || 'Idea captured', mark: 'seed' };
    case 'status': {
      const to = STATUS[e.meta?.to]?.label;
      const verb =
        e.meta?.to === 'shipped'
          ? 'Shipped it'
          : e.meta?.to === 'archived'
            ? 'Archived'
            : e.meta?.to === 'paused'
              ? 'Paused'
              : e.meta?.from === 'paused' && e.meta?.to === 'building'
                ? 'Picked it back up'
                : `Moved to ${to}`;
      return { text: verb, sub: e.text, mark: e.meta?.to };
    }
    case 'log':
      return { text: e.text, mark: 'log' };
    case 'focus':
      return { text: <>Started on <em>{e.text}</em></>, mark: 'focus' };
    case 'done':
      return { text: <>Done: {e.text}</>, mark: 'done' };
    case 'milestone':
      return { text: <>Milestone reached: <em>{e.text}</em></>, mark: 'milestone' };
    case 'progress':
      return { text: <>Progress {e.meta.from}% → {e.meta.to}%</>, mark: 'progress' };
    case 'commits': {
      const n = e.meta.count;
      return {
        text: (
          <>
            {n} {n === 1 ? 'commit' : 'commits'} <span className="faint">to {e.meta.repo.split('/')[1]}</span>
          </>
        ),
        mark: 'commit',
        commits: e.meta.commits,
        more: n - e.meta.commits.length,
      };
    }
    case 'review':
      return { text: e.text, mark: 'review' };
    default:
      return { text: e.text, mark: 'log' };
  }
}

export default function Timeline({ events, showProject }) {
  return (
    <ol className="timeline">
      {events.map((e) => {
        const d = describe(e);
        return (
          <li key={e.id} className={`tl tl-${d.mark}`}>
            <span className="tl-dot" />
            <div className="tl-body">
              {showProject && (
                <a className="tl-project" href={`#/p/${e.project.id}`}>
                  {e.project.name}
                </a>
              )}
              <p className="tl-text">{d.text}</p>
              {d.sub && <p className="tl-sub">“{d.sub}”</p>}
              {d.commits && (
                <ul className="tl-commits">
                  {d.commits.slice(0, showProject ? 2 : 4).map((c) => (
                    <li key={c.sha}>
                      <a href={c.url} target="_blank" rel="noreferrer">
                        <span className="mono faint">{c.sha.slice(0, 7)}</span> {c.message}
                      </a>
                    </li>
                  ))}
                  {d.commits.length + d.more > (showProject ? 2 : 4) && (
                    <li className="faint small">+{d.commits.length + d.more - (showProject ? 2 : 4)} more</li>
                  )}
                </ul>
              )}
            </div>
            <time className="tl-time mono" title={new Date(e.at).toLocaleString()}>
              {showProject ? relTime(e.at) : fmtDate(e.at)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
