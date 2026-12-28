import { useEffect, useState } from 'react';

// Email sign-in links return with "#access_token=…", which isn't a page.
const read = () => (window.location.hash.startsWith('#/') ? window.location.hash.slice(1) : '/');

export function useRoute() {
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const f = () => setHash(read());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const [path, qs] = hash.split('?');
  return { path, query: new URLSearchParams(qs || '') };
}

export const navigate = (to) => {
  window.location.hash = to;
};
