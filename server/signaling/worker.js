// GUNRIDERS signaling: introduces browsers to each other, then gets out of the way.
// Game traffic never passes through here — it flows peer-to-peer over WebRTC.
//
//   GET  /ice                 -> { iceServers } (STUN, plus short-lived Cloudflare TURN creds if configured)
//   GET  /room/CODE?role=host|guest&name=…   (WebSocket) -> one Durable Object per room
//
// Room protocol (JSON text frames):
//   server -> client  {t:'welcome', id, host, peers:[{id,name,role}]}
//                     {t:'join', peer} · {t:'leave', id} · {t:'signal', from, data} · {t:'closed', reason}
//   client -> server  {t:'signal', to, data}
// Rooms hold at most MAX_PEERS sockets; closing the host's socket closes the room.
// Uses the WebSocket Hibernation API, so idle rooms cost no duration.

const MAX_PEERS = 4;
const MAX_FRAME = 16 * 1024;
const CODE = /^[A-Z2-9]{5}$/;

function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = !origin || !allowed.length || allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return { ok, headers: ok && origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {} };
}

async function iceServers(env) {
  const stun = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return stun;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 6 * 3600 }),
    });
    if (!r.ok) return stun;
    const j = await r.json();
    return j.iceServers ? [].concat(j.iceServers) : stun;
  } catch {
    return stun;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { ok, headers } = cors(req, env);
    if (!ok) return new Response('origin not allowed', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...headers, 'Access-Control-Allow-Methods': 'GET' } });
    if (url.pathname === '/ice') {
      return Response.json({ iceServers: await iceServers(env) }, { headers: { ...headers, 'Cache-Control': 'no-store' } });
    }
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9]+)$/);
    if (m) {
      const code = m[1].toUpperCase();
      if (!CODE.test(code)) return new Response('bad room code', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    return new Response('GUNRIDERS signaling', { headers });
  },
};

export class Room {
  constructor(ctx) { this.ctx = ctx; }

  peers() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, ...(ws.deserializeAttachment() || {}) })).filter((p) => p.id);
  }

  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch { /* socket already gone */ } }

  broadcast(msg, except) { for (const p of this.peers()) if (p.ws !== except) this.send(p.ws, msg); }

  async fetch(req) {
    const url = new URL(req.url);
    const role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';
    const name = (url.searchParams.get('name') || 'RIDER').replace(/[^\w \-]/g, '').slice(0, 14) || 'RIDER';
    const [client, server] = Object.values(new WebSocketPair());
    const peers = this.peers();
    const host = peers.find((p) => p.role === 'host');
    // Refusals are delivered as a close code the client can explain to the player
    let refuse = null;
    if (role === 'host' && host) refuse = [4009, 'room code taken'];
    else if (role === 'guest' && !host) refuse = [4004, 'room not found'];
    else if (peers.length >= MAX_PEERS) refuse = [4003, 'room full'];
    this.ctx.acceptWebSocket(server);
    if (refuse) { server.close(refuse[0], refuse[1]); return new Response(null, { status: 101, webSocket: client }); }

    const id = crypto.randomUUID().slice(0, 8);
    const me = { id, name, role };
    server.serializeAttachment(me);
    this.send(server, { t: 'welcome', id, host: role === 'host' ? id : host.id, peers: peers.map(({ id, name, role }) => ({ id, name, role })) });
    this.broadcast({ t: 'join', peer: me }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_FRAME) return;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment();
    if (!me || msg.t !== 'signal' || typeof msg.to !== 'string') return;
    const to = this.peers().find((p) => p.id === msg.to);
    if (to) this.send(to.ws, { t: 'signal', from: me.id, data: msg.data });
  }

  async webSocketClose(ws, code) { this.gone(ws); try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ } }
  async webSocketError(ws) { this.gone(ws); }

  gone(ws) {
    const me = ws.deserializeAttachment();
    if (!me) return;
    ws.serializeAttachment(null);
    if (me.role === 'host') {
      for (const p of this.peers()) { this.send(p.ws, { t: 'closed', reason: 'host left' }); try { p.ws.close(1000, 'host left'); } catch { /* gone */ } }
    } else {
      this.broadcast({ t: 'leave', id: me.id }, ws);
    }
  }
}
