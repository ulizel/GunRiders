// Multiplayer screen (Phase 0: rooms + connectivity check). Imported on demand by the title
// menu, so nothing here loads, connects or runs during single-player.

import { Session } from './Session.js';
import { MAX_HUMANS, NET_PROTOCOL } from './config.js';
import * as GameModule from '../game/Game.js';
import * as MatchModule from '../game/Match.js';

/** True when this page mixes old cached game files with new multiplayer files. */
const staleModules = () => GameModule.NET_PROTOCOL !== NET_PROTOCOL || MatchModule.NET_PROTOCOL !== NET_PROTOCOL;

/** Re-download every file this page loaded (bypassing the cache), then reload once. */
async function refreshAndReload() {
  const urls = [location.href.split('#')[0], ...performance.getEntriesByType('resource').map((e) => e.name)]
    .filter((u) => u.startsWith(location.origin));
  await Promise.allSettled([...new Set(urls)].map((u) => fetch(u, { cache: 'reload' })));
  location.reload();
}

let session = null;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const savedName = () => { try { return localStorage.getItem('gunriders.name') || 'RIDER'; } catch { return 'RIDER'; } };

export function showNetMenu(menu, joinCode = '', notice = '') {
  leave();
  if (staleModules()) {
    let tried = false; try { tried = sessionStorage.getItem('gunriders.refreshed') === '1'; sessionStorage.setItem('gunriders.refreshed', '1'); } catch { /* storage off */ }
    menu.screen = 'net';
    menu.el.className = 'menu show pause';
    menu.el.innerHTML = `<div class="panel net"><h2 class="ptitle">MULTIPLAYER</h2><p class="tip nstatus">${tried
      ? 'This browser is still serving an older copy of the game. Please close the tab and open the link again.'
      : 'Updating game files…'}</p><button class="btn ghost" data-a="back">BACK</button></div>`;
    menu.wire({ back: () => menu.showTitle() });
    if (!tried) refreshAndReload(); // the #join link survives the reload, so guests land back here
    return;
  }
  try { sessionStorage.removeItem('gunriders.refreshed'); } catch { /* storage off */ }
  menu.screen = 'net';
  menu.el.className = 'menu show pause';
  menu.el.innerHTML = `
    <div class="panel net">
      <h2 class="ptitle">MULTIPLAYER</h2>
      <label class="row"><span>Your name</span><input class="nname" maxlength="14" value="${esc(savedName())}"></label>
      <button class="btn primary" data-a="create">CREATE ROOM</button>
      <div class="row"><input class="ncode" maxlength="5" placeholder="CODE" value="${esc(joinCode)}" autocapitalize="characters"><button class="btn" data-a="join">JOIN</button></div>
      <p class="tip nstatus">${notice ? esc(notice) : `Up to ${MAX_HUMANS} riders. Share the room code or link.`}</p>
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
      ${s.isHost ? `<p class="tip">Arena: ${esc(menu.game.arena.def.name)} (pick it on the title screen before creating the room)</p>
      <label class="row"><span>Bots fill empty slots</span><input type="checkbox" class="nbots" checked></label>
      <button class="btn primary" data-a="start" disabled>START MATCH</button>` : ''}
      <p class="tip nstatus">${s.isHost ? 'Waiting for riders to join…' : 'Connected. Waiting for the host to start…'}</p>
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
    const start = menu.el.querySelector('[data-a=start]');
    if (start) start.disabled = ![...s.peers.values()].some((p) => p.link?.state === 'open');
  };
  // Guests: the host's START arrives as a message
  s.on('message', (from, m) => {
    if (m.t !== 'start' || s.isHost || menu.screen !== 'net') return;
    import('./NetGame.js').then(({ startClient }) => { menu.hide(); startClient(menu.game, s, m); });
  });
  s.on('peers', render);
  s.on('status', (t) => { const el = menu.el.querySelector('.nstatus'); if (el) el.textContent = t; });
  s.on('closed', (why) => { if (menu.screen === 'net') { showNetMenu(menu); menu.el.querySelector('.nstatus').textContent = why; } });
  render();
  menu.wire({
    copy: () => navigator.clipboard?.writeText(link).then(() => (menu.el.querySelector('.nstatus').textContent = 'Invite link copied'), () => {}),
    leave: () => showNetMenu(menu),
    start: () => {
      const bots = menu.el.querySelector('.nbots')?.checked ?? true;
      import('./NetGame.js').then(({ startHost }) => { menu.hide(); startHost(menu.game, s, { bots }); });
    },
  });
}

/** Close the session and every connection (also used when leaving the screen). */
export function leave() { session?.close(); session = null; }

/** For tests and later phases. */
export const currentSession = () => session;
