// Where the signaling Worker lives (server/signaling). Set once after the first deploy.
// Override for testing with ?signal=<url> (remembered in localStorage) — handy for `wrangler dev`.
export const DEFAULT_SIGNAL_URL = '';

export function signalUrl() {
  try {
    const q = new URLSearchParams(location.search).get('signal');
    if (q) localStorage.setItem('gunriders.signal', q);
    return (q || localStorage.getItem('gunriders.signal') || DEFAULT_SIGNAL_URL).replace(/\/$/, '');
  } catch {
    return DEFAULT_SIGNAL_URL;
  }
}

export const MAX_HUMANS = 4;
export const CONNECT_TIMEOUT = 15000; // ms for a peer link to open before we call it failed
