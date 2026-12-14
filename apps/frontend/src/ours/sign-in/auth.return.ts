// OURS (2026-12-14): keep the full consent request in this tab only. The
// trial and sign-in links carry an opaque reference, never a nested OAuth URL.
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

const key = 'kanosena.authReturn';
const lifetime = 30 * 60_000;

function destination(value: string | null) {
  if (typeof value !== 'string' || !value) return null;
  try {
    // The proxy knows the route, but the browser knows the public origin.
    const url = value === '/connect-claude'
      ? new URL(value, window.location.origin)
      : new URL(value);
    return url.origin === window.location.origin &&
      url.protocol === window.location.protocol &&
      !url.username && !url.password && !url.pathname.startsWith('//')
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function savedReturn(url: URL) {
  const ids = url.searchParams.getAll('resume');
  if (ids.length !== 1 || !ids[0] || url.searchParams.has('returnUrl')) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    return saved?.id === ids[0] && Number.isFinite(saved.expires) && saved.expires > Date.now()
      ? destination(saved.target)
      : null;
  } catch {
    return null;
  }
}

function clearLegacyReturn() {
  try {
    localStorage.removeItem('returnUrl');
  } catch {
    // Storage may be blocked.
  }
}

// Called by the login and trial forms, including on a fresh, unrelated visit.
function prepareReturn() {
  clearLegacyReturn();
  const url = new URL(window.location.href);
  const params = url.searchParams;
  const targets = params.getAll('returnUrl');
  const directTrial = url.pathname === '/auth/trial';
  const target = !directTrial && targets.length === 1 && destination(targets[0]);
  let id: string | null = null;
  try {
    if (target) {
      const nonce = crypto.randomUUID();
      sessionStorage.setItem(key, JSON.stringify({
        id: nonce, target, expires: Date.now() + lifetime,
      }));
      id = nonce;
    } else if (!directTrial && savedReturn(url)) {
      id = params.get('resume');
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Keep sign-in usable if the browser disallows session storage.
  }

  // Direct trials start clean. Both trial entry points discard ad parameters.
  const before = url.href;
  if (directTrial || url.pathname === '/auth') url.search = '';
  if (params.has('returnUrl')) params.delete('returnUrl');
  if (id) params.set('resume', id);
  else if (params.has('resume')) params.delete('resume');
  if (before !== url.href) {
    try {
      window.history.replaceState(window.history.state, '', url.href);
    } catch {
      // Some embedded browsers restrict history changes.
    }
  }
  return id;
}

export function useAuthReturnLink(path: '/auth' | '/auth/login') {
  const query = useSearchParams().toString();
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    setId(prepareReturn());
  }, [query]);
  return id ? path + '?resume=' + encodeURIComponent(id) : path;
}

export function takeLoginReturn() {
  clearLegacyReturn();
  try {
    const target = savedReturn(new URL(window.location.href));
    sessionStorage.removeItem(key);
    return target;
  } catch {
    return null;
  }
}
