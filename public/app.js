/* Spark & Co front end. Talks only to this site's own server. */
// The browser's offer to install Spark as an app can come before the page is ready, so keep it.
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__sparkInstall = e; window.dispatchEvent(new Event('spark-installable')); });
(window.SparkI18n ? window.SparkI18n.ready : Promise.resolve()).then(() => {
'use strict';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
const I18N = window.SparkI18n || { lang: 'en', t: (x) => x, tp: (id) => id, locale: 'en-US', setLang: () => {}, pieces: (x) => String(x).split(/(\s+)/), spaced: true };
const T = I18N.t, TP = I18N.tp;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('spark.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('spark.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
const prefs = {
  name: store.get('name', ''), lang: I18N.lang, voice: store.get('voice', ''),
  rate: Number(store.get('rate', 1)) || 1, auto: store.get('auto', true), autoBrief: store.get('autoBrief', true),
};
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();

const SOURCES = [
  { id: 'microsoft', name: 'Microsoft 365', short: 'Microsoft', covers: 'Outlook · Calendar · Teams' },
  { id: 'google', name: 'Google', short: 'Google', covers: 'Gmail · Calendar' },
];
const S = {};
const incl = store.get('include', {});
for (const s of SOURCES) S[s.id] = { state: 'checking', include: incl[s.id] !== false, name: '', email: '' };

const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
let brief = null, busy = false, ctl = null, chat = [], menuOpen = false, aboutOpen = false, aiReady = true;

/* ---------- server calls ---------- */
async function api(path, body, signal) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal,
  });
  let json = {};
  try { json = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(json.message || `HTTP ${res.status}`);
    err.status = res.status; err.code = json.error;
    throw err;
  }
  return json;
}

/* ---------- smooth scroll ---------- */
let lenis = null;
if (window.Lenis && !reduce) {
  try {
    lenis = new window.Lenis({ duration: 1.3, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  } catch { lenis = null; }
}
function go(sel) {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { offset: el.id === 'top' ? 0 : -90 });
  else el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
}
function syncHold() {
  const hold = menuOpen || aboutOpen || !$('#sheet').hidden;
  if (lenis) hold ? lenis.stop() : lenis.start();
  else document.documentElement.style.overflow = hold ? 'hidden' : '';
}

/* ---------- reveals ---------- */
function split(el) {
  let i = 0, html = '';
  for (const n of [...el.childNodes]) {
    const isEm = n.nodeType === 1;
    for (const part of I18N.pieces(n.textContent || '')) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { html += ' '; continue; }
      const w = esc(part);
      html += `<span class="w"><span style="--i:${i++}">${isEm ? `<em>${w}</em>` : w}</span></span>`;
    }
  }
  el.innerHTML = html;
  el.classList.add('mask');
}
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { rootMargin: '0px 0px -8% 0px' });
function watch(root) {
  for (const el of (root || document).querySelectorAll('.rv,.mask:not(#headline),.hair,.pri li,.feed li')) if (!el.classList.contains('in')) io.observe(el);
}
for (const h of document.querySelectorAll('[data-split]')) split(h);

/* ---------- small helpers ---------- */
function setState(text, mode) { $('#state').textContent = text || ''; document.body.classList.toggle('thinking', mode === 'thinking'); }
function help(text) { const h = $('#help'); if (!text) { h.hidden = true; return; } h.textContent = text; h.hidden = false; }
function dateLine() {
  $('#dateL').textContent = new Date().toLocaleDateString(I18N.locale, { weekday: 'long', day: 'numeric', month: 'long' }) + ' — ' + T('Your personal assistant');
}
dateLine(); setInterval(dateLine, 60000);
const linked = () => SOURCES.filter((s) => S[s.id].state === 'linked');
const active = () => linked().filter((s) => S[s.id].include);

/* ---------- phone messages (Spark for Android) ---------- */
// Only the Spark Android app adds window.SparkPhone, and only for Spark's own address.
// It keeps message notifications on the phone; they are sent only with a summary or question.
const PHONE = window.SparkPhone || null;
const phone = { access: false, on: store.get('phoneOn', true), apps: [], count: 0 };
let phoneSeq = 0;
const phoneWait = {};
function phoneCall(cmd, args = {}) {
  if (!PHONE) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = ++phoneSeq;
    phoneWait[id] = resolve;
    PHONE.postMessage(JSON.stringify({ id, cmd, args }));
    setTimeout(() => { if (phoneWait[id]) { delete phoneWait[id]; resolve(null); } }, 5000);
  });
}
if (PHONE) {
  PHONE.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && phoneWait[m.id]) { phoneWait[m.id](m.result); delete phoneWait[m.id]; }
    else if (m.event === 'refresh') phoneRefresh();
  };
}
async function phoneRefresh() {
  const st = await phoneCall('status');
  phone.on = store.get('phoneOn', true); // the Messaging apps page can change it
  if (st) Object.assign(phone, { access: Boolean(st.access), apps: Array.isArray(st.apps) ? st.apps : [], count: Number(st.count) || 0 });
  renderSources();
}
const phoneActive = () => Boolean(PHONE && phone.access && phone.on);
async function phoneMessages() {
  if (!phoneActive()) return undefined;
  const list = await phoneCall('messages');
  return Array.isArray(list) ? list : undefined;
}
const greetWord = () => { const h = new Date().getHours(); return h < 5 || h >= 18 ? 'evening.' : h < 12 ? 'morning.' : 'afternoon.'; };
const GREET_ID = { 'morning.': 'g_m', 'afternoon.': 'g_a', 'evening.': 'g_e' };
// Nothing linked yet (and the accounts have loaded): show "Connect mail" buttons that lead to Connected accounts.
const needsConnect = () => !linked().length && !phoneActive() && SOURCES.some((s) => S[s.id].state === 'ready');
const connBtn = () => `<a class="btn solid conn" href="#sources" data-go="#sources"><span>${esc(T('Connect mail'))}</span><svg class="ar" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 4v15M6 13l6 6 6-6"/></svg></a>`;
const emptyPri = () => `<li><span class="n">—</span><b class="empty"><em>${T('Nothing yet.')}</em></b><span class="ml"></span><small>${T('Your priorities appear once your assistant has read your day.')}</small>${needsConnect() ? `<div>${connBtn()}</div>` : ''}</li>`;
function syncConnect() {
  $('#connB').hidden = Boolean(brief) || !needsConnect();
  if (brief) return;
  renderFeed(null);
  $('#pri').innerHTML = emptyPri();
  watch($('#pri'));
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-go]');
  if (!a) return;
  e.preventDefault();
  go(a.dataset.go);
});
const idleLine = () => T(linked().length || phoneActive() ? 'Press the blue button. Spark checks your mail, calendar and messages.' : 'Connect your mail below, then press the blue button.');

/* ---------- accounts ---------- */
function applyAccounts(acc) {
  for (const s of SOURCES) {
    const a = acc?.[s.id];
    if (!a) continue;
    S[s.id].state = !a.available ? 'unavailable' : a.connected ? 'linked' : 'ready';
    S[s.id].name = a.name || '';
    S[s.id].email = a.email || '';
    if (a.covers) s.covers = a.covers;
  }
  renderSources();
}
function renderSources() {
  $('#srcs').innerHTML = SOURCES.map((s) => {
    const st = S[s.id];
    const on = st.state === 'linked';
    const label = T(st.state === 'checking' ? 'Checking' : st.state === 'unavailable' ? 'Not set up yet' : on ? (st.include ? 'In use' : 'Paused') : 'Connect');
    const cls = ['src', on ? 'on' : '', on && !st.include ? 'off' : '', st.state === 'checking' ? 'busy' : ''].filter(Boolean).join(' ');
    const cursor = T(on ? (st.include ? 'PAUSE' : 'RESUME') : st.state === 'ready' ? 'CONNECT' : '');
    const card = `<button class="${cls}" data-c="${s.id}" ${cursor ? `data-cursor="${cursor}"` : ''} aria-label="${esc(s.name)}: ${esc(label)}" ${st.state === 'unavailable' ? 'disabled' : ''}><b>${esc(s.name)}</b><span class="ml st"><i></i>${esc(on && st.email ? st.email : label)}</span></button>`;
    // Connected accounts get their own Disconnect button, which asks for a second tap first.
    const dc = on ? `<button type="button" class="lnk danger dc" data-dc="${s.id}" aria-label="${esc(s.name)}: ${esc(T('Disconnect'))}">${T('Disconnect')}</button>` : '';
    return `<div class="srcbox">${card}${dc}</div>`;
  }).join('') + appsCard();
  const off = SOURCES.filter((s) => S[s.id].state === 'unavailable');
  $('#warn').textContent = off.length === SOURCES.length ? T('Sign-in is not set up on this server yet') : '';
  $('#warn').hidden = !$('#warn').textContent;
  $('#pips').innerHTML = SOURCES.map((s) => `<i class="${S[s.id].state === 'linked' ? 'on' : ''}"></i>`).join('');
  if (!brief) $('#spoken').textContent = idleLine();
  syncConnect();
  renderAccList();
}
// Chat apps on the phone have their own page, /apps. Inside Spark for Android the card shows
// how many messages there are; elsewhere it leads to the Android app.
function appsCard() {
  const label = !PHONE ? T('Android app') : !phone.access ? T('Allow notification access') : phone.on ? TP('p_phone_n', { n: phone.count }) : T('Paused');
  const cls = ['src', PHONE && phone.access ? 'on' : '', PHONE && phone.access && !phone.on ? 'off' : ''].filter(Boolean).join(' ');
  return `<div class="srcbox"><a class="${cls}" href="/apps" data-cursor="${esc(T('OPEN'))}" aria-label="${esc(T('Messaging apps'))}: ${esc(label)}"><b>${esc(T('Messaging apps'))}</b><span class="ml st"><i></i>${esc(label)}</span></a></div>`;
}
function renderAccList() {
  const box = $('#accList');
  if (!box) return;
  box.innerHTML = SOURCES.map((s) => {
    const st = S[s.id];
    const right = st.state === 'linked'
      ? `<button type="button" class="lnk danger" data-dc="${s.id}">${T('Disconnect')}</button>`
      : st.state === 'unavailable' ? `<span class="ml">${T('Not set up')}</span>`
        : `<a class="lnk" href="/auth/${s.id}">${T('Connect')} <span aria-hidden="true">→</span></a>`;
    const sub = st.state === 'linked' ? (st.email || st.name || T('Connected')) : T(s.covers);
    return `<div class="it"><span>${esc(s.name)}<small>${esc(sub)}</small></span>${right}</div>`;
  }).join('') + appsSetting();
}
function appsSetting() {
  return `<div class="it"><span>${esc(T('Messaging apps'))}<small>${esc(T('KakaoTalk, WhatsApp, LINE and more'))}</small></span><a class="lnk" href="/apps">${esc(T('Manage'))} <span class="ar" aria-hidden="true">→</span></a></div>`;
}
// Who wrote the latest summary or answer: an AI service, or the built-in assistant.
function showBy(name) {
  const by = $('#aiBy');
  if (by) by.textContent = name ? TP('p_ai_by', { name }) : T('Built-in assistant');
}
if (PHONE) { phoneRefresh(); document.addEventListener('visibilitychange', () => { if (!document.hidden) phoneRefresh(); }); }
async function loadMe() {
  try {
    const j = await api('/api/me');
    // Spark needs a Spark account. (If the account store can't be reached, carry on with this
    // device's own sign-ins rather than sending people away.)
    if (!j.user && !j.accountsDown) { location.replace('/login'); return; }
    if (j.user) adoptAccount(j.user);
    aiReady = j.ai !== false;
    showBy(j.ai_service);
    applyAccounts(j.accounts);
    maybeAuto();
  } catch {
    for (const s of SOURCES) S[s.id].state = 'unavailable';
    renderSources();
    help(T('Could not reach the Spark server.'));
  }
}
function tapSource(id) {
  const st = S[id];
  if (!st || st.state === 'checking' || st.state === 'unavailable') return;
  if (st.state === 'linked') {
    st.include = !st.include;
    const o = {}; for (const s of SOURCES) o[s.id] = S[s.id].include;
    store.set('include', o);
    renderSources();
    return;
  }
  if (framed) { window.open(`${location.origin}/auth/${id}`, '_blank', 'noopener'); return; }
  st.state = 'checking'; renderSources();
  location.href = `/auth/${id}`;
}
async function disconnect(id) {
  try {
    const j = await api(`/auth/${id}/disconnect`, {});
    applyAccounts(j.accounts);
    const s = SOURCES.find((x) => x.id === id);
    help(TP('p_disconnected', { name: s ? s.name : id }));
  } catch { help(T('Could not disconnect. Try again.')); }
}
// First tap arms the button ("Tap again to disconnect"); a second tap within 4 seconds disconnects.
function armDisconnect(btn) {
  if (btn.dataset.armed) { btn.disabled = true; disconnect(btn.dataset.dc); return; }
  const before = btn.textContent;
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  btn.textContent = T('Tap again to disconnect');
  setTimeout(() => {
    if (!btn.isConnected || btn.disabled) return;
    delete btn.dataset.armed;
    btn.classList.remove('armed');
    btn.textContent = before;
  }, 4000);
}

/* ---------- render ---------- */
function setHeadline(text) {
  const h = $('#headline');
  const words = I18N.pieces(String(text || T('You’re all set.')).trim()).filter((w) => w && !/^\s+$/.test(w));
  const lastEm = I18N.spaced && words.length > 1;
  h.innerHTML = words.map((w, i) => { const x = esc(w); return `<span class="w"><span style="--i:${i}">${lastEm && i === words.length - 1 ? `<em>${x}</em>` : x}</span></span>`; }).join(I18N.spaced ? ' ' : '');
  h.classList.add('mask'); h.classList.remove('in'); void h.offsetWidth;
  if (!document.getElementById('pre')) requestAnimationFrame(() => h.classList.add('in'));
}
/* ---------- what came in ---------- */
// Every email and message from the last 24 hours, newest first: where it came from, who sent
// it and when. The summary above picks from these; this list shows all of them.
let feed = null, feedFilter = 'all', feedAll = false;
const APP_COLORS = {
  gmail: '#ea4335', outlook: '#2f7ae5', kakaotalk: '#f7d600', whatsapp: '#25d366', 'whatsapp business': '#25d366',
  line: '#06c755', instagram: '#e1306c', messenger: '#0a7cff', telegram: '#2aabee', wechat: '#07c160', viber: '#7360f2',
  messages: '#1a73e8', 'google messages': '#1a73e8', 'samsung messages': '#3e91ff', 'text messages': '#8e8e93',
  teams: '#6264a7', 'microsoft teams': '#6264a7', discord: '#5865f2', slack: '#e01e5a',
};
const appName = (a) => ({ messages: 'Google Messages', 'text messages': T('Text messages') }[String(a).toLowerCase()] || a);
function ago(at) {
  if (!at) return '';
  const diff = Date.now() - at, min = Math.round(diff / 60000);
  try {
    const rtf = new Intl.RelativeTimeFormat(I18N.locale, { numeric: 'always', style: 'short' });
    if (min < 60) return rtf.format(-Math.max(1, min), 'minute');
    if (min < 12 * 60) return rtf.format(-Math.round(min / 60), 'hour');
  } catch { /* older browser: show the time */ }
  const d = new Date(at), same = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(I18N.locale, { hour: 'numeric', minute: '2-digit' });
  return same ? time : `${d.toLocaleDateString(I18N.locale, { weekday: 'short' })} ${time}`;
}
function renderFeed(list) {
  const el = $('#feed');
  if (!el) return;
  const items = Array.isArray(list) ? list : [];
  const mail = items.filter((x) => x.kind === 'mail').length;
  $('#cAll').textContent = list ? items.length : '–';
  $('#cMail').textContent = list ? mail : '–';
  $('#cChat').textContent = list ? items.length - mail : '–';
  for (const b of document.querySelectorAll('#chips button')) b.setAttribute('aria-pressed', String(b.dataset.f === feedFilter));
  if (!list) {
    el.innerHTML = needsConnect()
      ? `<li class="nf-empty">${esc(T('Connect your mail first. Then every email and message that came in shows up here.'))}<div>${connBtn()}</div></li>`
      : `<li class="nf-empty">${esc(T('Press the blue button, and every email and message that came in shows up here.'))}</li>`;
    $('#moreB').hidden = true;
    return;
  }
  const shown = items.filter((x) => feedFilter === 'all' || x.kind === feedFilter);
  const max = feedAll ? shown.length : 8;
  el.innerHTML = shown.slice(0, max).map((x, i) => {
    const name = appName(x.app || (x.kind === 'mail' ? 'Email' : 'Messages'));
    const c = APP_COLORS[String(x.app).toLowerCase()] || '';
    return `<li class="ni" style="--d:${Math.min(i, 10) * 0.04}s">`
      + `<span class="app"${c ? ` style="--c:${c}"` : ''}><i aria-hidden="true"></i>${esc(name)}</span>`
      + `<time${x.at ? ` datetime="${new Date(x.at).toISOString()}"` : ''}>${esc(ago(x.at))}</time>`
      + `<div class="bd"><span class="who">${esc(x.from || T('Someone'))}</span>${x.title ? `<span class="tt">${esc(x.title)}</span>` : ''}`
      + `${x.unread ? `<span class="nw" title="${esc(T('Unread'))}"><span class="sr">${esc(T('Unread'))}</span></span>` : ''}`
      + `${x.important ? `<span class="imp">${esc(T('Important'))}</span>` : ''}`
      + `${x.text ? `<small>${esc(x.text)}</small>` : ''}</div></li>`;
  }).join('') || `<li class="nf-empty">${esc(T('Nothing new came in.'))}</li>`;
  const more = shown.length - max;
  $('#moreB').hidden = more <= 0;
  $('#moreB').textContent = more > 0 ? TP('p_show_more', { n: more }) : '';
}
$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  feedFilter = b.dataset.f; feedAll = false;
  renderFeed(feed);
});
$('#moreB').addEventListener('click', () => { feedAll = true; renderFeed(feed); });

function render(b) {
  brief = b;
  const none = (t) => `<li><b class="empty"><em>${esc(t)}</em></b></li>`;
  if (!b) {
    const g = greetWord();
    setHeadline(prefs.name ? TP(GREET_ID[g] + '_n', { name: prefs.name }) : TP(GREET_ID[g]));
    $('#spoken').textContent = idleLine();
    $('#spkB').hidden = true;
    renderFeed(null);
    $('#pri').innerHTML = emptyPri();
    $('#connB').hidden = !needsConnect();
    $('#sch').innerHTML = `<article class="ev"><span class="ml">${T('Today')}</span><span class="tm"><em>—</em></span><div><b>${T('Your day appears here.')}</b></div></article>`;
    $('#mailL').innerHTML = none(T('Nothing yet.')); $('#chat').innerHTML = none(T('Nothing yet.'));
    watch($('main'));
    return;
  }
  setHeadline(b.headline);
  $('#connB').hidden = true;
  $('#spoken').textContent = b.spoken || '';
  $('#spkB').hidden = !canSpeak || !b.spoken;
  renderFeed(feed);
  $('#pri').innerHTML = (b.priorities || []).slice(0, 6).map((p, i) => {
    const l = ['high', 'medium'].includes(p.level) ? p.level : '';
    return `<li class="${l}" style="--d:${i * 0.08}s"><span class="n">${i + 1}</span><b>${esc(p.title)}</b><span class="ml">${esc(p.when || '')}</span>${p.why ? `<small>${esc(p.why)}</small>` : ''}</li>`;
  }).join('') || `<li><span class="n">—</span><b class="empty"><em>${T('All clear.')}</em></b></li>`;
  const nm = new Date().getHours() * 60 + new Date().getMinutes();
  const mins = (t) => { const m = /(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const sch = (b.schedule || []).slice().sort((x, y) => (mins(x.time) ?? -1) - (mins(y.time) ?? -1));
  const endOf = (e) => mins(e.end) ?? (mins(e.time) ?? 0) + 30;
  const nextI = sch.findIndex((e) => mins(e.time) != null && endOf(e) > nm);
  $('#sch').innerHTML = sch.map((e, i) => `<article class="ev${i === nextI ? ' next' : ''}${mins(e.time) != null && endOf(e) <= nm ? ' past' : ''}"><span class="ml">${esc(e.where || '')}</span><span class="tm">${esc(e.time)}</span><div><span class="ml nx"><i></i>${T('Next')}</span><b>${esc(e.title)}</b>${e.end ? `<span class="ml until">${esc(TP('p_until', { t: e.end }))}</span>` : ''}</div></article>`).join('')
    || `<article class="ev"><span class="ml">${T('Today')}</span><span class="tm"><em>${T('Free.')}</em></span><div><b>${T('No engagements.')}</b></div></article>`;
  const nx = $('#sch .next'), rl = $('#sch');
  if (nx) rl.scrollLeft = Math.max(0, nx.offsetLeft - rl.offsetLeft - (parseFloat(getComputedStyle(rl).paddingLeft) || 0));
  $('#mailL').innerHTML = (b.mail || []).map((m, i) => `<li style="--d:${i * 0.08}s"><b>${esc(m.from)}</b><small>${esc(m.gist)}</small></li>`).join('') || none(T('Nothing pressing.'));
  $('#chat').innerHTML = (b.chat || []).map((m, i) => `<li style="--d:${i * 0.08}s"><b>${esc(m.from)}</b><small>${esc(m.gist)}</small></li>`).join('') || none(T('Nothing waiting.'));
  watch($('main'));
}

/* ---------- start my day ---------- */
async function runBrief() {
  if (busy) { if (ctl) ctl.abort(); return; }
  help(null);
  const src = active();
  if (!src.length && !phoneActive()) { help(T(linked().length ? 'Turn on at least one account below.' : 'Connect an account first.')); go('#sources'); return; }
  if (!aiReady) { help(T('The AI service is not set up on this server yet.')); return; }
  busy = true; setState(T('Reading your day'), 'thinking'); $('#goB').setAttribute('aria-label', T('Stop'));
  ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 120000);
  try {
    const j = await api('/api/brief', { tz, lang: prefs.lang, name: prefs.name, sources: src.map((s) => s.id), phone: await phoneMessages() }, ctl.signal);
    if (j.accounts) applyAccounts(j.accounts);
    feed = Array.isArray(j.feed) ? j.feed : null; feedAll = false;
    render(j.brief);
    if ('by' in j) showBy(j.by);
    const notes = (j.brief.notes || []).join(' ');
    setState(TP('p_updated', { t: new Date().toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' }) }));
    if (notes) help(notes);
    if (prefs.auto) speak(j.brief.spoken);
  } catch (e) {
    if (e.name === 'AbortError') setState('');
    else if (e.code === 'signed_out') location.replace('/login');
    else if (e.code === 'no_accounts') { help(T('Connect an account first.')); loadMe(); }
    else setState(T(e.message || 'Try again'));
  } finally {
    clearTimeout(timer); busy = false; document.body.classList.remove('thinking'); $('#goB').setAttribute('aria-label', T('Start my day'));
  }
}

/* ---------- ask ---------- */
function addMsg(cls, text) { const p = document.createElement('p'); p.className = cls; p.textContent = text; $('#thread').appendChild(p); return p; }
async function ask(q) {
  q = q.trim();
  if (!q) return;
  $('#q').value = '';
  addMsg('you', q);
  const el = addMsg('ai', '…');
  const src = active();
  if (!src.length && !phoneActive()) { el.textContent = T('Connect an account below and I can read your day for you.'); return; }
  chat.push({ role: 'user', content: q });
  try {
    const j = await api('/api/ask', { question: q, history: chat.slice(-9, -1), brief, tz, lang: prefs.lang, name: prefs.name, sources: src.map((s) => s.id), phone: await phoneMessages() });
    if (j.accounts) applyAccounts(j.accounts);
    el.textContent = j.answer || '…';
    if ('by' in j) showBy(j.by);
    chat.push({ role: 'assistant', content: j.answer || '' });
    if (prefs.auto) speak(j.answer);
  } catch (e) {
    chat.pop();
    if (e.code === 'signed_out') { location.replace('/login'); return; }
    el.textContent = T(e.message || 'Please try again.');
  }
}

/* ---------- voice (device speech) ---------- */
const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
const langPrefixes = () => { const loc = I18N.locale.toLowerCase(); if (loc.startsWith('zh')) return loc === 'zh-tw' ? ['zh-tw', 'zh-hk'] : ['zh-cn', 'zh']; const b = loc.split('-')[0]; return b === 'nb' ? ['nb', 'no'] : [b]; };
function voices() { const ps = langPrefixes(); return canSpeak ? speechSynthesis.getVoices().filter((v) => { const l = v.lang.toLowerCase().replace('_', '-'); return ps.some((p) => l.startsWith(p)); }) : []; }
function pickVoice() { const list = voices(); return list.find((v) => v.voiceURI === prefs.voice) || list.find((v) => v.default) || list[0] || null; }
function setSpeaking(on) { document.body.classList.toggle('speaking', on); $('#spkL').textContent = T(on ? 'Stop' : 'Listen'); }
// In the Android app the phone's own voice reads aloud (the in-app browser has none).
let nativeTalk = 0;
function speak(text) {
  if (!text) return;
  if (PHONE) {
    phoneCall('speak', { text: String(text).slice(0, 2000), lang: I18N.locale, rate: prefs.rate });
    setSpeaking(true);
    clearTimeout(nativeTalk);
    nativeTalk = setTimeout(() => setSpeaking(false), Math.min(60000, 1500 + String(text).length * 70 / (prefs.rate || 1)));
    return;
  }
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text).slice(0, 2000));
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = I18N.locale;
  u.rate = prefs.rate;
  u.onstart = () => setSpeaking(true);
  u.onend = u.onerror = () => setSpeaking(false);
  speechSynthesis.speak(u);
}
function fillVoices() {
  const sel = $('#voiceSel');
  if (!sel) return;
  sel.innerHTML = `<option value="">${T('Automatic')}</option>` + voices().map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)}</option>`).join('');
  sel.value = voices().some((v) => v.voiceURI === prefs.voice) ? prefs.voice : '';
}
if (canSpeak) speechSynthesis.addEventListener?.('voiceschanged', fillVoices);
function hush() { if (PHONE) { phoneCall('stopSpeaking'); clearTimeout(nativeTalk); } else if (canSpeak) speechSynthesis.cancel(); setSpeaking(false); }
$('#spkB').addEventListener('click', () => { if (document.body.classList.contains('speaking')) { hush(); return; } if (brief) speak(brief.spoken); });

/* ---------- dictation (device speech recognition) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const mic = $('#mic');
let rec = null, listening = false, base = '';
if (SR) mic.hidden = false;
mic.addEventListener('click', () => {
  if (!SR) return;
  if (listening && rec) { rec.stop(); return; }
  rec = new SR();
  rec.lang = I18N.locale;
  rec.interimResults = true;
  base = $('#q').value ? $('#q').value + ' ' : '';
  rec.onresult = (e) => { let t = ''; for (const r of e.results) t += r[0].transcript; $('#q').value = base + t; };
  rec.onend = () => { listening = false; mic.classList.remove('on'); };
  rec.onerror = () => { listening = false; mic.classList.remove('on'); };
  try { rec.start(); listening = true; mic.classList.add('on'); } catch { /* already started */ }
});

/* ---------- events ---------- */
$('#goB').addEventListener('click', runBrief);
// One soft ring each time the blue button is pressed.
$('#goB').addEventListener('pointerdown', (e) => {
  const b = e.currentTarget;
  b.classList.remove('tap'); void b.offsetWidth; b.classList.add('tap');
  setTimeout(() => b.classList.remove('tap'), 800);
});
$('#srcs').addEventListener('click', (e) => {
  const d = e.target.closest('button[data-dc]');
  if (d) { armDisconnect(d); return; }
  const b = e.target.closest('button[data-c]');
  if (b) tapSource(b.dataset.c);
});
$('#askF').addEventListener('submit', (e) => { e.preventDefault(); ask($('#q').value); });
const rail = $('#sch');
const stepRail = (d) => { const c = rail.querySelector('.ev'); const w = c ? c.getBoundingClientRect().width + 18 : 300; rail.scrollBy({ left: d * w, behavior: reduce ? 'auto' : 'smooth' }); };
$('#prevB').addEventListener('click', () => stepRail(-1));
$('#nextB').addEventListener('click', () => stepRail(1));
rail.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); stepRail(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); stepRail(1); } });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const h = a.getAttribute('href');
  if (h.length < 2) return;
  e.preventDefault();
  if (menuOpen) setMenu(false);
  if (aboutOpen) setAbout(false);
  go(h);
});

/* menu */
function setMenu(on) {
  menuOpen = on; $('#menu').classList.toggle('open', on); $('#menuB').setAttribute('aria-expanded', String(on));
  for (const el of [$('main'), $('footer')]) el.inert = on || aboutOpen;
  syncHold();
  if (on) setTimeout(() => $('#menuX').focus(), 300); else $('#menuB').focus();
}
$('#menuB').addEventListener('click', () => setMenu(true));
$('#menuX').addEventListener('click', () => setMenu(false));
$('#menuSet').addEventListener('click', () => { setMenu(false); openSheet(); });

/* about */
function setAbout(on) {
  aboutOpen = on; $('#about').classList.toggle('open', on); $('#logoB').setAttribute('aria-expanded', String(on));
  for (const el of [$('main'), $('footer')]) el.inert = on || menuOpen;
  syncHold();
  if (on) setTimeout(() => $('#aboutX').focus(), 350); else $('#logoB').focus();
}
$('#logoB').addEventListener('click', () => setAbout(true));
$('#aboutX').addEventListener('click', () => setAbout(false));
$('#menuAbout').addEventListener('click', () => { setMenu(false); setAbout(true); });
$('#footAbout').addEventListener('click', () => setAbout(true));

/* settings */
const sheet = $('#sheet');
let savedT = 0, nameT = 0;
function saved() { const l = $('#savedL'); l.textContent = T('Saved'); l.classList.add('on'); clearTimeout(savedT); savedT = setTimeout(() => { l.textContent = T('Changes save automatically'); l.classList.remove('on'); }, 1400); }
function setPref(k, v) { prefs[k] = v; store.set(k, v); saved(); }
function paintSeg(id, attr, val) { for (const b of document.querySelectorAll(`#${id} button`)) b.setAttribute('aria-pressed', String(String(b.dataset[attr]) === String(val))); }
function paintSettings() {
  $('#nameI').value = prefs.name; $('#autoC').checked = Boolean(prefs.auto); $('#autoB').checked = Boolean(prefs.autoBrief);
  paintSeg('rateSeg', 'r', prefs.rate);
  paintSeg('themeSeg', 't', window.SparkTheme ? SparkTheme.get() : 'dark');
  renderAccount();
  $('#gVoice').hidden = !canSpeak;
  fillVoices(); renderAccList();
}
function openSheet() { paintSettings(); sheet.hidden = false; syncHold(); setTimeout(() => $('#closeS').focus(), 50); }
function closeSheet() { sheet.hidden = true; syncHold(); $('#setB').focus(); }
$('#setB').addEventListener('click', openSheet);
$('#footSet').addEventListener('click', openSheet);
$('#closeS').addEventListener('click', closeSheet);
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) closeSheet();
  const d = e.target.closest('button[data-dc]');
  if (d) armDisconnect(d);
});
$('#nameI').addEventListener('input', () => { clearTimeout(nameT); nameT = setTimeout(() => { setPref('name', $('#nameI').value.trim()); saveProfile({ name: prefs.name }); if (!brief) render(null); }, 350); });
$('#autoC').addEventListener('change', (e) => setPref('auto', e.target.checked));
$('#autoB').addEventListener('change', (e) => setPref('autoBrief', e.target.checked));

/* ---------- Spark account ---------- */
let me = null;
// Keep the account in step: name, theme and language follow the person to other devices.
function saveProfile(body, keepalive = false) {
  if (!me) return;
  fetch('/api/account/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', keepalive }).catch(() => { /* saved next time */ });
}
const hasLocal = (k) => { try { return localStorage.getItem('spark.' + k) !== null; } catch { return true; } };
function adoptAccount(user) {
  me = user;
  const s = user.settings || {};
  // A device that hasn't chosen yet takes the account's choices.
  if (s.theme && !hasLocal('theme') && window.SparkTheme) SparkTheme.set(s.theme, { quiet: true, animate: false });
  if (user.name && !prefs.name) { prefs.name = user.name; store.set('name', user.name); if (!brief) render(null); }
  renderAccount();
}
function renderAccount() {
  if (!me) { $('#gAcct').hidden = true; return; }
  $('#gAcct').hidden = false;
  $('#acctName').firstChild.textContent = me.name || me.email;
  $('#acctEmail').textContent = me.name ? me.email : '';
  for (const i of document.querySelectorAll('#gAcct input[name=user]')) i.value = me.email;
}
document.addEventListener('sparkthemechoice', (e) => saveProfile({ settings: { theme: e.detail.mode } }));
document.addEventListener('sparktheme', () => paintSeg('themeSeg', 't', window.SparkTheme ? SparkTheme.get() : 'dark'));
$('#themeSeg').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b && window.SparkTheme) { SparkTheme.set(b.dataset.t); saved(); } });
// Changing the language reloads the page, so this is sent with keepalive.
document.addEventListener('change', (e) => { if (e.target.matches('select[data-lang-select]')) saveProfile({ settings: { lang: e.target.value } }, true); }, true);

function forgetDevice() {
  // The next person on this device starts clean.
  for (const k of ['name', 'include', 'lastAuto']) { try { localStorage.removeItem('spark.' + k); } catch { /* none */ } }
}
$('#logoutB').addEventListener('click', async () => {
  $('#logoutB').disabled = true;
  try { await api('/api/account/logout', {}); } catch { /* signed out here anyway */ }
  forgetDevice();
  location.replace('/login');
});
function toggleSub(btn, form) {
  const open = form.hidden;
  form.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  form.querySelector('.msg').textContent = '';
  if (open) form.querySelector('input.t').focus();
}
$('#pwB').addEventListener('click', () => toggleSub($('#pwB'), $('#pwForm')));
$('#delB').addEventListener('click', () => toggleSub($('#delB'), $('#delForm')));
const ACCOUNT_ERRORS = { wrong: 'Wrong password.', locked: 'Too many tries. Try again in 15 minutes.', bad_key: 'Use at least 8 characters.', rate_limited: 'Too many requests. Try again later.' };
const accountError = (e) => T(ACCOUNT_ERRORS[e.code] || (e.code === 'accounts_down' ? 'Could not reach your Spark account. Try again.' : 'Something went wrong. Try again.'));
function formBusy(form, on) { form.querySelector('.sb').disabled = on; form.querySelectorAll('input').forEach((i) => { i.readOnly = on; }); }
$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = f.querySelector('.msg');
  msg.classList.remove('ok');
  if (!f.cur.value) { f.cur.focus(); return; }
  if (f.pw.value.length < SparkKey.MIN) { msg.textContent = T('Use at least 8 characters.'); f.pw.focus(); return; }
  if (f.pw2.value !== f.pw.value) { msg.textContent = T('The passwords don’t match.'); f.pw2.focus(); return; }
  formBusy(f, true); msg.textContent = '';
  try {
    const [key, newKey] = await Promise.all([SparkKey.derive(me.email, f.cur.value), SparkKey.derive(me.email, f.pw.value)]);
    await api('/api/account/password', { key, newKey });
    f.reset(); renderAccount();
    msg.classList.add('ok'); msg.textContent = T('Password changed. Other devices were signed out.');
  } catch (err) {
    if (err.code === 'signed_out') { location.replace('/login'); return; }
    msg.textContent = accountError(err);
  } finally { formBusy(f, false); }
});
// Deleting asks for the password and then a second tap.
let delArmed = 0;
$('#delForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = f.querySelector('.msg'), label = f.querySelector('.sb span:last-child');
  if (!f.cur.value) { f.cur.focus(); return; }
  if (Date.now() - delArmed > 4000) {
    delArmed = Date.now(); label.textContent = T('Tap again to delete');
    setTimeout(() => { if (Date.now() - delArmed >= 4000) label.textContent = T('Delete account'); }, 4100);
    return;
  }
  delArmed = 0; label.textContent = T('Delete account');
  formBusy(f, true); msg.textContent = '';
  try {
    const key = await SparkKey.derive(me.email, f.cur.value);
    await api('/api/account/delete', { key });
    forgetDevice();
    location.replace('/login');
  } catch (err) {
    msg.textContent = accountError(err);
    formBusy(f, false);
  }
});

/* ---------- install as an app ---------- */
// Chrome, Edge and Android offer an install button; on iPhone and iPad, Safari's Share menu does it.
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const appleTouch = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function showInstall() {
  const row = $('#installRow');
  if (!row || installed) return;
  if (window.__sparkInstall) {
    row.hidden = false; $('#installB').hidden = false;
    $('#installDesc').textContent = T('Opens like an app, from your Home Screen');
  } else if (appleTouch) {
    row.hidden = false; $('#installB').hidden = true;
    $('#installDesc').textContent = T('Tap Share, then Add to Home Screen');
  }
}
window.addEventListener('spark-installable', showInstall);
window.addEventListener('appinstalled', () => { window.__sparkInstall = null; const row = $('#installRow'); if (row) row.hidden = true; });
$('#installB').addEventListener('click', async () => {
  const offer = window.__sparkInstall;
  if (!offer) return;
  offer.prompt();
  try { await offer.userChoice; } catch { /* closed */ }
  window.__sparkInstall = null;
  showInstall();
  if (!window.__sparkInstall && !appleTouch) $('#installRow').hidden = true;
});
showInstall();
$('#voiceSel').addEventListener('change', (e) => { setPref('voice', e.target.value); preview(); });
const preview = () => speak(`${TP('g_m')} Spark — ${T('Your personal assistant')}.`);
$('#rateSeg').addEventListener('click', (e) => { const b = e.target.closest('button[data-r]'); if (!b) return; setPref('rate', Number(b.dataset.r)); paintSeg('rateSeg', 'r', prefs.rate); preview(); });
$('#testV').addEventListener('click', preview);
$('#clearC').addEventListener('click', () => { chat = []; $('#thread').innerHTML = ''; saved(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!sheet.hidden) closeSheet(); else if (aboutOpen) setAbout(false); else if (menuOpen) setMenu(false);
});

/* ---------- parallax ---------- */
const stage = $('#stage'), sw = $('#sparkwrap'), hc = $('#hc');
let ticking = false;
function onScroll() {
  if (ticking || reduce) return;
  ticking = true;
  requestAnimationFrame(() => {
    const y = window.scrollY, vh = innerHeight;
    if (y < vh * 1.2) {
      stage.style.transform = `translate3d(0,${y * 0.35}px,0)`;
      sw.style.transform = `translate(-50%,calc(-50% + ${y * 0.22}px))`;
      hc.style.transform = `translate3d(0,${y * 0.12}px,0)`;
      hc.style.opacity = String(Math.max(0, 1 - y / (vh * 0.75)));
    }
    ticking = false;
  });
}
if (lenis) lenis.on('scroll', onScroll); else addEventListener('scroll', onScroll, { passive: true });

/* ---------- cursor + magnetic ---------- */
if (!reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) {
  document.body.classList.add('cur');
  const c = $('#cursor'), lab = $('#curL');
  let x = -100, y = -100, tx = -100, ty = -100;
  addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; }, { passive: true });
  (function loop() { x += (tx - x) * 0.2; y += (ty - y) * 0.2; c.style.transform = `translate3d(${x}px,${y}px,0)`; requestAnimationFrame(loop); })();
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-cursor]');
    const h = !t && e.target.closest('a,button,input,select,label');
    c.classList.toggle('big', Boolean(t)); c.classList.toggle('hov', Boolean(h));
    lab.textContent = t ? t.dataset.cursor : '';
  });
  document.addEventListener('pointerleave', () => { tx = ty = -100; });
  // A gentle pull toward the pointer. It uses the CSS translate property, so hover and press scaling still work.
  for (const m of document.querySelectorAll('.mag')) {
    const k = m.id === 'goB' ? 0.1 : 0.14;
    m.addEventListener('pointermove', (e) => { const r = m.getBoundingClientRect(); m.style.translate = `${(e.clientX - (r.left + r.width / 2)) * k}px ${(e.clientY - (r.top + r.height / 2)) * k}px`; });
    m.addEventListener('pointerleave', () => { m.style.translate = ''; });
  }
}

/* ---------- start on open ---------- */
function maybeAuto() {
  if (!prefs.autoBrief || busy || !aiReady || (!active().length && !phoneActive())) return;
  const last = Number(store.get('lastAuto', 0)) || 0;
  if (Date.now() - last < 30 * 60 * 1000) return;
  store.set('lastAuto', Date.now());
  runBrief();
}

/* ---------- keys ---------- */
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || menuOpen || aboutOpen || !sheet.hidden) return;
  if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 's' || e.key === 'S') { e.preventDefault(); runBrief(); }
  else if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
});

/* ---------- return from sign-in ---------- */
(function readReturn() {
  const p = new URLSearchParams(location.search);
  const ok = p.get('connected'), bad = p.get('auth_error');
  const name = (id) => SOURCES.find((s) => s.id === id)?.name || 'Account';
  if (ok) { setState(TP('p_connected', { name: name(ok) })); store.set('lastAuto', 0); }
  if (bad) help(TP('p_signin_fail', { name: name(bad) }));
  if (ok || bad) history.replaceState(null, '', location.pathname + location.hash);
  if (framed) help(T('For sign-in, open Spark in its own tab: ') + location.origin);
})();

/* ---------- boot ---------- */
if (framed) {
  document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="/auth/"]'); if (a) { e.preventDefault(); window.open(location.origin + a.getAttribute('href'), '_blank', 'noopener'); } });
}
render(null);
renderSources();
watch();
loadMe();

/* ---------- preloader ---------- */
const pre = $('#pre');
let seen = false;
try { seen = sessionStorage.getItem('spark.pre') === '1'; sessionStorage.setItem('spark.pre', '1'); } catch { /* storage unavailable */ }
function done() { if (pre && pre.parentNode) pre.remove(); $('#headline').classList.add('in'); }
if (reduce || seen) done();
else { setTimeout(() => pre.classList.add('open'), 850); setTimeout(() => $('#headline').classList.add('in'), 1150); setTimeout(done, 2100); }
});
