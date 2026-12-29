import { Github } from 'lucide-react';
import { useState } from 'react';
import { useCloud } from '../cloud';

export function GitHubSignIn() {
  const { signInWithGitHub } = useCloud();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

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
