// Multiplayer screen (Phase 0: rooms + connectivity check). Imported on demand by the title
// menu, so nothing here loads, connects or runs during single-player.

import { Session } from './Session.js';
import { MAX_HUMANS } from './config.js';

let session = null;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const savedName = () => { try { return localStorage.getItem('gunriders.name') || 'RIDER'; } catch { return 'RIDER'; } };

export function showNetMenu(menu, joinCode = '') {
  leave();
  menu.screen = 'net';
  menu.el.className = 'menu show pause';
  menu.el.innerHTML = `
    <div class="panel net">
      <h2 class="ptitle">MULTIPLAYER</h2>
      <label class="row"><span>Your name</span><input class="nname" maxlength="14" value="${esc(savedName())}"></label>
      <button class="btn primary" data-a="create">CREATE ROOM</button>
      <div class="row"><input class="ncode" maxlength="5" placeholder="CODE" value="${esc(joinCode)}" autocapitalize="characters"><button class="btn" data-a="join">JOIN</button></div>
      <p class="tip nstatus">Up to ${MAX_HUMANS} riders. Share the room code or link.</p>
      <button class="btn ghost" data-a="back">BACK</button>
    </div>`;
  const $ = (s) => menu.el.querySelector(s);
  const status = (t) => { $('.nstatus').textContent = t; };
  const name = () => { const n = $('.nname').value.trim().slice(0, 14) || 'RIDER'; try { localStorage.setItem('gunriders.name', n); } catch { /* private mode */ } return n; };
  const go = async (fn) => {
    status('Connecting…');
    session = new Session({ name: name() });
    try { await fn(session); showRoom(menu); } catch (e) { status(e.message); leave(); }
  };
  menu.wire({
    create: () => go((s) => s.create()),
    join: () => { const c = $('.ncode').value.trim().toUpperCase(); if (c.length === 5) go((s) => s.join(c)); else status('Enter the 5-letter room code'); },
    back: () => { leave(); history.replaceState(null, '', location.pathname + location.search); menu.showTitle(); },
  });
}

function showRoom(menu) {
  const s = session;
  const link = `${location.origin}${location.pathname}#join=${s.code}`;
  menu.el.innerHTML = `
    <div class="panel net">
      <h2 class="ptitle">ROOM <span class="ncodebig">${s.code}</span></h2>
      <button class="btn" data-a="copy">COPY INVITE LINK</button>
      <table class="ctl nlist"></table>
      <p class="tip nstatus">${s.isHost ? 'Waiting for riders to join…' : 'Connected to the host.'}</p>
      <button class="btn ghost" data-a="leave">LEAVE</button>
    </div>`;
  const render = () => {
    if (menu.screen !== 'net') return;
    const rows = [{ id: s.id, name: s.name, role: s.role, me: true }, ...s.peers.values()];
    menu.el.querySelector('.nlist').innerHTML = '<tr><th>Rider</th><th></th><th>Link</th><th>Ping</th></tr>' + rows.map((p) => {
      const l = p.link, st = p.me ? 'you' : l ? (l.state === 'open' ? (l.route || 'linked') : l.state) : 'via host';
      const ping = l?.rtt.rel != null ? `${Math.round(l.rtt.rel)} / ${Math.round(l.rtt.fast ?? l.rtt.rel)} ms` : '';
      return `<tr><td>${esc(p.name)}</td><td>${p.role === 'host' ? 'HOST' : ''}</td><td>${esc(st)}${l?.error ? ` — ${esc(l.error)}` : ''}</td><td>${ping}</td></tr>`;
    }).join('');
  };
  s.on('peers', render);
  s.on('status', (t) => { const el = menu.el.querySelector('.nstatus'); if (el) el.textContent = t; });
  s.on('closed', (why) => { if (menu.screen === 'net') { showNetMenu(menu); menu.el.querySelector('.nstatus').textContent = why; } });
  render();
  menu.wire({
    copy: () => navigator.clipboard?.writeText(link).then(() => (menu.el.querySelector('.nstatus').textContent = 'Invite link copied'), () => {}),
    leave: () => showNetMenu(menu),
  });
}

/** Close the session and every connection (also used when leaving the screen). */
export function leave() { session?.close(); session = null; }

/** For tests and later phases. */
export const currentSession = () => session;
