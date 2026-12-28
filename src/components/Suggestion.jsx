import { useStore, useToast } from '../store';

/** "v1.0 was released on GitHub. Mark Spyder as shipped?" — GitHub suggests, you decide. */
export default function Suggestion({ p, showName }) {
  const { setStatus, dismissSuggestion } = useStore();
  const toast = useToast();
  const s = p.github?.suggestion;
  if (!s) return null;
  const to = s.kind;

  return (
    <div className="suggest">
      <span className={`suggest-mark ${to}`} />
      <p>
        {showName && (
          <>
            <a href={`#/p/${p.id}`} className="hl">
              {p.name}
            </a>
            :{' '}
          </>
        )}
        {s.url ? (
          <a href={s.url} target="_blank" rel="noreferrer" className="u">
            {s.text}
          </a>
        ) : (
          s.text
        )}
        . {to === 'shipped' ? 'Mark it as shipped?' : 'Archive it here too?'}
      </p>
      <div className="pills">
        <button
          className="pill sm solid"
          onClick={() => {
            setStatus(p.id, to, `From GitHub: ${s.text}`);
            dismissSuggestion(p.id);
            toast(to === 'shipped' ? `${p.name} shipped.` : `${p.name} archived`);
          }}
        >
          {to === 'shipped' ? 'Mark shipped' : 'Archive'}
        </button>
        <button className="pill sm ghost" onClick={() => dismissSuggestion(p.id)}>
          Not yet
        </button>
      </div>
    </div>
  );
}
