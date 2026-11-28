// A multiplayer room session over the public PeerJS cloud. Star topology: the host's peer id is
// derived from the room code; guests connect to it, the host relays the roster.
//
// Each link has two data channels:
//   'rel'   ordered + reliable    -> discrete actions (fire, hit, wreck, pickup, lobby, match state)
//   'fast'  unordered, no resends -> continuous state (inputs, snapshots) where only the newest matters
// PeerJS's own "unreliable" mode still retransmits, so 'fast' is a raw pre-negotiated channel
// (same id on both sides, no extra signaling) on the PeerJS RTCPeerConnection.
//
// Lives only while the Multiplayer screen or a network match is active; close() releases
// everything (data channels, peer connections, the signaling socket, timers).

import { ID_PREFIX, CONNECT_TIMEOUT, MAX_HUMANS, NET_PROTOCOL, peerOptions, forceRelay } from './config.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const newRoomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ALPHABET[b % ALPHABET.length]).join('');

const FAST_ID = 100;

const SERVER_ERRORS = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected']);
function explain(err) {
  const t = err?.type;
  if (t === 'browser-incompatible') return 'This browser does not support WebRTC multiplayer';
  if (t === 'peer-unavailable') return 'Room not found. Check the code (rooms close when the host leaves)';
  if (SERVER_ERRORS.has(t)) return 'Cannot reach the public matchmaking server (PeerJS). Check your connection or try again shortly';
  if (t === 'webrtc') return 'Connection failed while linking to the other rider';
  return err?.message || 'Connection failed';
}

let lib = null;
const loadPeerJS = async () => (lib ||= await import('../../vendor/peerjs/peerjs.min.js'));

export class Session {
  constructor({ name = 'RIDER' } = {}) {
    this.name = name;
    this.peers = new Map();   // id -> { id, name, role, link? }
    this.listeners = {};
    this.closed = false;
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); return this; }
  emit(ev, ...a) { for (const fn of this.listeners[ev] || []) fn(...a); }

  get isHost() { return this.role === 'host'; }

  /** Open our endpoint on the signaling server (id null = let the server pick one). */
  async openPeer(id) {
    const { Peer, util } = await loadPeerJS();
    const opts = peerOptions();
    // Test mode: PeerJS's default STUN + free TURN list, but only relayed routes allowed
    if (forceRelay()) opts.config = { ...util.defaultConfig, iceTransportPolicy: 'relay' };
    const peer = new Peer(id || undefined, opts);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Object.assign(new Error(), { type: 'network' })), CONNECT_TIMEOUT);
      peer.once('open', () => { clearTimeout(t); resolve(); });
      peer.once('error', (e) => { clearTimeout(t); reject(e); });
    }).catch((e) => { peer.destroy(); throw e; });
    this.peer = peer;
    this.id = peer.id;
    // Losing the signaling socket doesn't break existing links; try to get it back for new joins
    peer.on('disconnected', () => { if (!this.closed && !peer.destroyed) setTimeout(() => !this.closed && peer.reconnect(), 1500); });
    peer.on('error', (e) => { if (!this.closed && this.isHost && SERVER_ERRORS.has(e.type)) this.emit('status', explain(e)); });
    return peer;
  }

  /** Host a new room; resolves with the room code. */
  async create() {
    for (let i = 0; i < 4; i++) {
      const code = newRoomCode();
      try {
        await this.openPeer(ID_PREFIX + code);
        this.code = code; this.role = 'host'; this.hostId = this.id;
        this.peer.on('connection', (conn) => this.accept(conn));
        this.emit('peers');
        return code;
      } catch (e) {
        if (e.type !== 'unavailable-id') throw new Error(explain(e));
      }
    }
    throw new Error('Could not reserve a room code, please try again');
  }

  /** Join an existing room by code. */
  async join(code) {
    code = code.trim().toUpperCase();
    try { await this.openPeer(null); } catch (e) { throw new Error(explain(e)); }
    this.code = code; this.role = 'guest'; this.hostId = ID_PREFIX + code;
    const conn = this.peer.connect(this.hostId, { label: 'rel', reliable: true, serialization: 'raw', metadata: { name: this.name, proto: NET_PROTOCOL } });
    const host = { id: this.hostId, name: 'HOST', role: 'host' };
    this.peers.set(host.id, host);
    host.link = new Link(this, host.id, conn);
    await new Promise((resolve, reject) => {
      this.joinWait = { resolve, reject };
      this.peer.once('error', (e) => this.joinFailed(explain(e)));
    });
  }

  joinFailed(msg) {
    if (!this.joinWait) return;
    const w = this.joinWait; this.joinWait = null;
    this.close();
    w.reject(new Error(msg));
  }

  /** Host side: a guest is knocking. */
  accept(conn) {
    if (this.closed) return conn.close();
    const name = String(conn.metadata?.name || 'RIDER').slice(0, 14);
    const version = conn.metadata?.proto !== NET_PROTOCOL;
    const full = version || this.locked || this.peers.size >= MAX_HUMANS - 1;
    const p = { id: conn.peer, name, role: 'guest' };
    if (!full) this.peers.set(p.id, p);
    const link = new Link(this, p.id, conn);
    if (full) { link.onOpen = () => { link.send({ t: 'refuse', reason: version ? 'version' : this.locked ? 'started' : 'full' }); setTimeout(() => link.close(), 500); }; return; }
    p.link = link;
    link.onOpen = () => { link.send({ t: 'welcome', id: p.id }); this.sendRoster(); };
    this.emit('peers');
  }

  sendRoster() {
    if (!this.isHost) return;
    const roster = [{ id: this.id, name: this.name, role: 'host' }, ...[...this.peers.values()].filter((p) => p.link?.state === 'open').map(({ id, name, role }) => ({ id, name, role }))];
    this.send(null, { t: 'roster', roster });
  }

  /** Control messages handled by the session itself; everything else goes to listeners. */
  onControl(from, m) {
    if (m.t === 'welcome' && this.joinWait) { const w = this.joinWait; this.joinWait = null; w.resolve(); return true; }
    if (m.t === 'refuse') { this.joinFailed({ started: 'That match has already started', version: 'The host is running a different game version. Both players: reload the page' }[m.reason] || 'Room is full (4 riders max)'); return true; }
    if (m.t === 'roster' && !this.isHost) {
      const host = this.peers.get(this.hostId);
      for (const id of [...this.peers.keys()]) if (id !== this.hostId) this.peers.delete(id);
      for (const r of m.roster) {
        if (r.id === this.id) continue;
        if (r.id === this.hostId) host.name = r.name; else this.peers.set(r.id, { ...r });
      }
      this.emit('peers');
      return true;
    }
    if (m.t === 'bye') {
      if (from === this.hostId && !this.isHost) { this.emit('closed', 'The host closed the room'); this.close(); }
      else this.dropPeer(from);
      return true;
    }
    return false;
  }

  /** A link died (closed, failed or timed out). */
  linkLost(id, reason) {
    if (this.closed) return;
    if (!this.isHost && id === this.hostId) {
      if (this.joinWait) return this.joinFailed(reason);
      this.emit('closed', reason === 'closed' ? 'Connection to the host was lost' : reason);
      return this.close();
    }
    this.dropPeer(id);
  }

  dropPeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    p.link?.close();
    this.peers.delete(id);
    this.sendRoster();
    this.emit('peers');
  }

  /** Send to one peer (or every linked peer when `to` is null). */
  send(to, msg, channel = 'rel') {
    for (const p of this.peers.values()) if ((to === null || p.id === to) && p.link) p.link.send(msg, channel);
  }

  close() {
    if (this.closed) return;
    this.send(null, { t: 'bye' });
    this.closed = true;
    const links = [...this.peers.values()].map((p) => p.link).filter(Boolean);
    this.peers.clear();
    // give the goodbye a moment to leave, then tear everything down
    setTimeout(() => { for (const l of links) l.close(); this.peer?.destroy(); }, 150);
    this.emit('peers');
    this.listeners = {};
  }
}

/** One peer link: PeerJS 'rel' DataConnection + raw unreliable 'fast' channel, with 1 Hz pings. */
class Link {
  constructor(session, peerId, conn) {
    this.s = session; this.peerId = peerId; this.conn = conn;
    this.state = 'connecting';
    this.rtt = { rel: null, fast: null };
    this.route = '';
    this.onOpen = null;
    const pc = conn.peerConnection;
    this.fast = pc.createDataChannel('fast', { negotiated: true, id: FAST_ID, ordered: false, maxRetransmits: 0 });
    this.fast.onmessage = (e) => this.onMessage('fast', e.data);
    this.fast.onopen = () => this.checkOpen();
    conn.on('open', () => this.checkOpen());
    conn.on('data', (d) => this.onMessage('rel', d));
    conn.on('close', () => this.lost('closed'));
    conn.on('error', () => this.lost('closed'));
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed') this.lost('Could not connect to this rider, directly or via the relay. Try another network');
    });
    this.timeout = setTimeout(() => this.state !== 'open' && this.lost('Timed out linking to the other rider. Their network may block peer connections'), CONNECT_TIMEOUT);
  }

  checkOpen() {
    if (this.state !== 'connecting' || !this.conn.open || this.fast.readyState !== 'open') return;
    clearTimeout(this.timeout);
    this.state = 'open';
    this.pinger = setInterval(() => this.ping(), 1000);
    this.ping();
    this.detectRoute();
    this.onOpen?.();
    this.s.emit('peers');
  }

  /** Direct or relayed? Shown in the room list so TURN use is visible when testing. */
  async detectRoute() {
    try {
      const stats = await this.conn.peerConnection.getStats();
      let pair = null;
      stats.forEach((r) => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || !pair)) pair = r; });
      const local = pair && stats.get(pair.localCandidateId), remote = pair && stats.get(pair.remoteCandidateId);
      const types = [local?.candidateType, remote?.candidateType];
      this.route = types.includes('relay') ? 'relay' : types.includes('srflx') || types.includes('prflx') ? 'direct' : 'local';
      this.s.emit('peers');
    } catch { /* stats unsupported: leave blank */ }
  }

  ping() { const t = performance.now(); this.send({ t: 'ping', at: t }, 'rel'); this.send({ t: 'ping', at: t }, 'fast'); }

  onMessage(channel, raw) {
    let m;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
    if (m.t === 'ping') return this.send({ t: 'pong', at: m.at }, channel);
    if (m.t === 'pong') { this.rtt[channel] = performance.now() - m.at; return this.s.emit('peers'); }
    if (this.s.onControl(this.peerId, m)) return;
    this.s.emit('message', this.peerId, m, channel);
  }

  send(msg, channel = 'rel') {
    const data = typeof msg === 'string' || msg instanceof ArrayBuffer ? msg : JSON.stringify(msg);
    try {
      if (channel === 'fast') { if (this.fast.readyState === 'open') this.fast.send(data); }
      else if (this.conn.open) this.conn.send(data);
    } catch { /* channel closing */ }
  }

  lost(reason) {
    if (this.state === 'closed' || this.state === 'lost') return;
    this.error = reason === 'closed' ? '' : reason;
    this.state = 'lost';
    clearTimeout(this.timeout); clearInterval(this.pinger);
    this.s.linkLost(this.peerId, reason);
  }

  close() {
    clearTimeout(this.timeout); clearInterval(this.pinger);
    this.state = 'closed';
    try { this.fast.close(); } catch { /* already closed */ }
    try { this.conn.close(); } catch { /* already closed */ }
  }
}
