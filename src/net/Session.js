// A multiplayer room session: signaling WebSocket + one WebRTC link per remote peer.
// Star topology: the host links to every guest; guests only link to the host.
//
// Each link has two data channels:
//   'rel'   ordered + reliable    -> discrete actions (fire, hit, wreck, pickup, lobby, match state)
//   'fast'  unordered, no resends -> continuous state (inputs, snapshots) where only the newest matters
//
// Lives only while the Multiplayer screen or a network match is active; close() releases everything.

import { signalUrl, CONNECT_TIMEOUT } from './config.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const newRoomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ALPHABET[b % ALPHABET.length]).join('');

const REFUSALS = { 4009: 'That room code is taken', 4004: 'Room not found', 4003: 'Room is full (4 riders max)' };

export class Session {
  constructor({ name = 'RIDER' } = {}) {
    this.name = name;
    this.peers = new Map();   // id -> { id, name, role, link? }
    this.listeners = {};
    this.closed = false;
    this.ice = null;
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); return this; }
  emit(ev, ...a) { for (const fn of this.listeners[ev] || []) fn(...a); }

  get isHost() { return this.role === 'host'; }

  /** Host a new room; resolves with the room code. */
  async create() {
    for (let i = 0; i < 4; i++) {
      try { await this.connect(newRoomCode(), 'host'); return this.code; } catch (e) { if (e.code !== 4009) throw e; }
    }
    throw new Error('Could not reserve a room code');
  }

  /** Join an existing room by code. */
  join(code) { return this.connect(code.trim().toUpperCase(), 'guest'); }

  async connect(code, role) {
    const base = signalUrl();
    if (!base) throw new Error('Multiplayer server not configured');
    if (!this.ice) {
      const r = await fetch(`${base}/ice`).catch(() => null);
      this.ice = r?.ok ? (await r.json()).iceServers : [{ urls: 'stun:stun.cloudflare.com:3478' }];
    }
    this.code = code; this.role = role;
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/room/${code}?role=${role}&name=${encodeURIComponent(this.name)}`);
    this.ws = ws;
    await new Promise((resolve, reject) => {
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === 'welcome') { this.onWelcome(m); resolve(); } else this.onSignal(m);
      };
      ws.onclose = (e) => {
        const err = Object.assign(new Error(REFUSALS[e.code] || 'Disconnected from room server'), { code: e.code });
        reject(err);
        if (!this.closed && this.id) { this.emit('closed', err.message); this.close(); }
      };
      ws.onerror = () => {};
    });
  }

  onWelcome(m) {
    this.id = m.id; this.hostId = m.host;
    for (const p of m.peers) this.peers.set(p.id, { ...p });
    this.emit('peers');
  }

  onSignal(m) {
    if (m.t === 'join') {
      this.peers.set(m.peer.id, { ...m.peer });
      if (this.isHost) this.link(m.peer.id, true); // host always makes the offer
      this.emit('peers');
    } else if (m.t === 'leave') {
      this.peers.get(m.id)?.link?.close();
      this.peers.delete(m.id);
      this.emit('peers');
    } else if (m.t === 'closed') {
      this.emit('closed', m.reason === 'host left' ? 'The host closed the room' : m.reason);
      this.close();
    } else if (m.t === 'signal') {
      const p = this.peers.get(m.from);
      if (!p) return;
      if (!p.link) this.link(m.from, false);
      p.link.onSignal(m.data);
    }
  }

  link(id, offerer) {
    const p = this.peers.get(id);
    p.link = new Link(this, id, offerer);
    return p.link;
  }

  signal(to, data) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'signal', to, data })); }

  /** Send to one peer (or every linked peer when `to` is null). */
  send(to, msg, channel = 'rel') {
    for (const p of this.peers.values()) if ((to === null || p.id === to) && p.link) p.link.send(msg, channel);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.peers.values()) p.link?.close();
    this.peers.clear();
    try { this.ws?.close(1000); } catch { /* already closed */ }
    this.emit('peers');
    this.listeners = {};
  }
}

/** One WebRTC connection with the 'rel' and 'fast' channels, plus a 1 Hz ping on each. */
class Link {
  constructor(session, peerId, offerer) {
    this.s = session; this.peerId = peerId;
    this.state = 'connecting';
    this.rtt = { rel: null, fast: null };
    this.pending = [];
    const pc = (this.pc = new RTCPeerConnection({ iceServers: session.ice }));
    pc.onicecandidate = (e) => e.candidate && session.signal(peerId, { ice: e.candidate });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.fail('Could not connect (network blocks direct links; TURN may be needed)');
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') this.setState('lost');
    };
    this.ch = {};
    if (offerer) {
      this.wire(pc.createDataChannel('rel', { ordered: true }));
      this.wire(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => session.signal(peerId, { sdp: pc.localDescription }));
    } else {
      pc.ondatachannel = (e) => this.wire(e.channel);
    }
    this.timeout = setTimeout(() => this.state !== 'open' && this.fail('Connection timed out'), CONNECT_TIMEOUT);
  }

  async onSignal(d) {
    const pc = this.pc;
    try {
      if (d.sdp) {
        await pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); this.s.signal(this.peerId, { sdp: pc.localDescription }); }
        for (const c of this.pending.splice(0)) await pc.addIceCandidate(c);
      } else if (d.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(d.ice); else this.pending.push(d.ice);
      }
    } catch (e) { console.warn('[net] signal', e); }
  }

  wire(ch) {
    this.ch[ch.label] = ch;
    ch.onopen = () => {
      if (this.ch.rel?.readyState === 'open' && this.ch.fast?.readyState === 'open') {
        clearTimeout(this.timeout);
        this.setState('open');
        this.pinger = setInterval(() => this.ping(), 1000);
        this.ping();
      }
    };
    ch.onmessage = (e) => this.onMessage(ch.label, e.data);
    ch.onclose = () => this.setState('lost');
  }

  ping() { const t = performance.now(); this.send({ t: 'ping', at: t }, 'rel'); this.send({ t: 'ping', at: t }, 'fast'); }

  onMessage(channel, raw) {
    const m = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (m.t === 'ping') return this.send({ t: 'pong', at: m.at }, channel);
    if (m.t === 'pong') { this.rtt[channel] = performance.now() - m.at; return this.s.emit('peers'); }
    this.s.emit('message', this.peerId, m, channel);
  }

  send(msg, channel = 'rel') {
    const ch = this.ch[channel];
    if (ch?.readyState === 'open') ch.send(typeof msg === 'string' || msg instanceof ArrayBuffer ? msg : JSON.stringify(msg));
  }

  setState(s) { if (this.state === s || this.state === 'closed') return; this.state = s; this.s.emit('peers'); }
  fail(reason) { this.error = reason; this.setState('failed'); }

  close() {
    clearTimeout(this.timeout); clearInterval(this.pinger);
    this.state = 'closed';
    try { this.pc.close(); } catch { /* already closed */ }
  }
}
