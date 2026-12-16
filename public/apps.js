/* Spark & Co: Messaging apps page (/apps).
   Inside Spark for Android the app adds window.SparkPhone on this address, and this page
   links each chat app. Everywhere else it explains how to get the Android app. */
(() => {
  'use strict';
  const I18N = window.SparkI18n;
  const T = I18N.t, TP = I18N.tp;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('spark.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('spark.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };

  const PHONE = window.SparkPhone || null;
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIphone = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);

  // Names people know, for apps whose own name is too general.
  const NAMES = { 'com.google.android.apps.messaging': 'Google Messages', 'com.android.mms': () => T('Text messages') };
  const nameOf = (a) => { const n = NAMES[a.id]; return typeof n === 'function' ? n() : n || a.name || a.id; };

  /* ---------- talking to Spark for Android ---------- */
  let seq = 0;
  const waiting = {};
  function call(cmd, args = {}) {
    if (!PHONE) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = ++seq;
      waiting[id] = resolve;
      PHONE.postMessage(JSON.stringify({ id, cmd, args }));
      setTimeout(() => { if (waiting[id]) { delete waiting[id]; resolve(null); } }, 5000);
    });
  }
  if (PHONE) {
    PHONE.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.id && waiting[m.id]) { waiting[m.id](m.result); delete waiting[m.id]; }
      else if (m.event === 'refresh') refresh();
    };
  }

  /* ---------- inside the app ---------- */
  const state = { access: false, apps: [], count: 0, detailed: false, loaded: false };

  function when(ms) {
    const d = new Date(ms), now = new Date();
    const time = d.toLocaleTimeString(I18N.locale, { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return time;
    return d.toLocaleDateString(I18N.locale, { weekday: 'short' }) + ' ' + time;
  }
  function statusOf(a) {
    if (!a.on) return T('Not linked');
    if (!state.access) return T('Waiting for access');
    if (!state.detailed) return T('Linked');
    const bits = [T('Linked')];
    if (a.count > 0) bits.push(TP('p_today', { n: a.count.toLocaleString(I18N.locale) }));
    if (a.last > 0) bits.push(TP('p_last', { time: when(a.last) }));
    else bits.push(T('No messages yet'));
    return bits.join(' · ');
  }
  function row(a) {
    const name = nameOf(a);
    const cls = ['row', a.on ? 'on' : '', a.on && !state.access ? 'wait' : ''].filter(Boolean).join(' ');
    const open = state.detailed ? `<button type="button" class="lnk blue" data-open="${esc(a.id)}" aria-label="${esc(T('Open'))}: ${esc(name)}">${esc(T('Open'))}</button>` : '';
    return `<div class="${cls}"><span class="nm"><b>${esc(name)}</b><small><i aria-hidden="true"></i><span>${esc(statusOf(a))}</span></small></span>`
      + `<span class="acts">${open}<input class="tg" type="checkbox" data-app="${esc(a.id)}" aria-label="${esc(name)}" ${a.on ? 'checked' : ''}></span></div>`;
  }
  function render() {
    $('#accessBtn').hidden = state.access;
    $('#accessOk').hidden = !state.access;
    $('#restricted').hidden = state.access;
    $('#access').classList.toggle('ok', state.access);
    const master = store.get('phoneOn', true);
    $('#master').checked = master;
    // Version 1.0 of the app lists only installed apps, without counts; 1.1 lists all of them.
    const here = state.apps.filter((a) => a.installed !== false);
    const away = state.apps.filter((a) => a.installed === false);
    $('#appList').innerHTML = here.map(row).join('');
    $('#appList').classList.toggle('dim', !master);
    $('#none').hidden = !state.loaded || here.length > 0;
    $('#update').hidden = !state.loaded || state.detailed;
    $('#others').hidden = away.length === 0;
    $('#otherList').innerHTML = away.map((a) => `<div class="row"><span class="nm"><b>${esc(nameOf(a))}</b></span></div>`).join('');
    $('#countLine').textContent = state.access ? TP('p_phone_n', { n: state.count }) : '';
    $('#clearBtn').hidden = !state.access;
  }
  async function refresh() {
    const st = await call('status');
    if (!st) return;
    const apps = Array.isArray(st.apps) ? st.apps : [];
    Object.assign(state, {
      access: Boolean(st.access), count: Number(st.count) || 0, loaded: true,
      detailed: apps.some((a) => 'installed' in a),
      apps: apps.map((a) => ({ id: String(a.id || ''), name: String(a.name || ''), on: Boolean(a.on), installed: 'installed' in a ? Boolean(a.installed) : undefined, count: Number(a.count) || 0, last: Number(a.last) || 0 })).filter((a) => a.id),
    });
    render();
  }
  let sayT;
  function say(text) { $('#say').textContent = text; clearTimeout(sayT); sayT = setTimeout(() => { $('#say').textContent = ''; }, 4000); }

  function startInApp() {
    $('#inApp').hidden = false;
    $('#accessBtn').addEventListener('click', () => call('openAccess'));
    $('#master').addEventListener('change', (e) => { store.set('phoneOn', e.target.checked); render(); });
    $('#appList').addEventListener('change', (e) => {
      const t = e.target.closest('input[data-app]');
      if (!t) return;
      const a = state.apps.find((x) => x.id === t.dataset.app);
      if (a) { a.on = t.checked; render(); }
      call('setApp', { id: t.dataset.app, on: t.checked }).then(refresh);
    });
    $('#appList').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-open]');
      if (b) call('openApp', { id: b.dataset.open });
    });
    // Clearing asks for a second tap first.
    let armed = 0;
    $('#clearBtn').addEventListener('click', () => {
      const b = $('#clearBtn');
      if (Date.now() - armed > 4000) {
        armed = Date.now();
        b.textContent = T('Tap again to clear');
        setTimeout(() => { if (Date.now() - armed >= 4000) b.textContent = T('Clear phone messages'); }, 4100);
        return;
      }
      armed = 0;
      b.textContent = T('Clear phone messages');
      call('clear').then(() => { say(T('Phone messages cleared')); refresh(); });
    });
    // Coming back from Android's settings screen.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    render();
    refresh();
  }

  /* ---------- everywhere else ---------- */
  function startOutside() {
    $('#outApp').hidden = false;
    if (isAndroid) $('#onAndroid').hidden = false;
    else if (isIphone) $('#onIphone').hidden = false;
    else { $('#onComputer').hidden = false; $('#iphoneToo').hidden = false; }
  }

  I18N.ready.then(() => {
    document.title = T('Messaging apps') + ' · Spark & Co';
    if (PHONE) startInApp(); else startOutside();
  });
})();
