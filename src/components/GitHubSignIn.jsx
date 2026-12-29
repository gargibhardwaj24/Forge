import { Github } from 'lucide-react';
import { useEffect, useState } from 'react';
import { forgetSignIn, useCloud } from '../cloud';

export function GitHubSignIn() {
  const { signInWithGitHub } = useCloud();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // Pressing Back from GitHub restores this page exactly as it was left, busy button included.
  useEffect(() => {
    const back = (e) => {
      if (!e.persisted) return;
      forgetSignIn();
      setBusy(false);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  const go = async () => {
    setBusy(true);
    setProblem('');
    try {
      await signInWithGitHub(); // leaves the page
    } catch (e) {
      setProblem(e.message);
      setBusy(false);
    }
  };

  return (
    <>
      <div className="pills">
        <button type="button" className="pill solid" disabled={busy} onClick={go}>
          <Github size={14} /> {busy ? 'Opening GitHub…' : 'Sign in with GitHub'}
        </button>
      </div>
      {problem && <p className="error">{problem}</p>}
    </>
  );
}
