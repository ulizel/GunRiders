// Multiplayer connection settings. Uses the free public PeerJS cloud (signaling at 0.peerjs.com,
// relay at *.turn.peerjs.com): no accounts, keys or servers to run.
//
// Test hooks (URL parameters, never needed by players):
//   ?peer=localhost:9000   use a local PeerServer (`npx peer --port 9000`) instead of the cloud
//   ?relay=1               force every connection through the TURN relay (to verify it works)

// Bump together with NET_PROTOCOL in src/game/Game.js and src/game/Match.js whenever online play
// changes. Browsers may keep old copies of some files for a while after a deploy; a mismatch means
// this page mixes versions (fixed by refreshing them), or host and guest run different versions.
export const NET_PROTOCOL = 2;

export const MAX_HUMANS = 4;
export const CONNECT_TIMEOUT = 15000; // ms for a peer link to open before we call it failed
export const ID_PREFIX = 'gunriders-v1-'; // room code -> host peer id on the public server

export function peerOptions() {
  const q = new URLSearchParams(location.search);
  const opts = { debug: 0 };
  const local = q.get('peer');
  if (local) {
    const [host, port] = local.split(':');
    Object.assign(opts, { host, port: +port || 9000, path: '/', secure: false });
  }
  return opts;
}

export const forceRelay = () => new URLSearchParams(location.search).get('relay') === '1';
