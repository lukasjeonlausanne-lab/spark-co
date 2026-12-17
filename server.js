// Spark & Co web server.
// Serves the site and Spark accounts (email and password, see lib/accounts.js), handles Microsoft
// and Google sign-in (directly, or through Nylas when NYLAS_API_KEY is set), reads each person's
// mail and calendar on request and asks an AI for a summary. Mail, calendars and summaries are
// never stored: an account keeps only the person's name, email, password check, sealed links to
// their connected accounts and a few settings.
import express from 'express';
import helmet from 'helmet';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import crypto from 'node:crypto';
import { initKey, randomToken, pkceChallenge, seal, open } from './lib/crypto.js';
import { phoneChats } from './lib/phone.js';
import { getSecure, setSecure, clearSecure } from './lib/cookies.js';
import { providers, authorizeUrl, exchangeCode, refreshToken, idClaims, revoke } from './lib/providers.js';
import { readMicrosoft } from './lib/microsoft.js';
import { readGoogle } from './lib/google.js';
import { nylasConfig, nylasAuthUrl, nylasExchange, nylasDelete, readNylas } from './lib/nylas.js';
import { aiConfig, writeSummary, answerQuestion, aiHealth } from './lib/ai.js';
import { localSummary, localAnswer } from './lib/local.js';
import { validTz, dayRange } from './lib/time.js';
import { pickLang } from './lib/langs.js';
import { allow } from './lib/limits.js';
import { AccountBook, memoryStorage, durableBook, normEmail } from './lib/accounts.js';

// On Cloudflare Workers there are no project files on disk: the worker passes
// the page templates in, and Cloudflare serves public/ itself.
let DIR = '.';
try { DIR = path.dirname(fileURLToPath(import.meta.url)); } catch { /* not on disk */ }
const ACCOUNT_MAX_AGE = 60 * 60 * 24 * 90; // 90 days
const cookieName = (id) => `spark_${id}`;
const USER_COOKIE = 'spark_user'; // the Spark account this browser is signed in to
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // "Keep me signed in" off: until the browser closes, at most a day

export function createApp(env = process.env, opts = {}) {
  let secret = env.SESSION_SECRET;
  // No SESSION_SECRET set? Derive the cookie key from a sign-in secret the server already has
  // (Google's, Microsoft's, or Nylas's), so sign-ins survive restarts and every server agrees.
  const base = env.GOOGLE_CLIENT_SECRET || env.MS_CLIENT_SECRET || env.NYLAS_API_KEY;
  if ((!secret || secret.length < 32) && base) {
    secret = Buffer.from(crypto.hkdfSync('sha256', base, 'spark-co', 'session-cookies', 48)).toString('base64url');
  }
  if (!secret || secret.length < 32) {
    console.warn('[spark] SESSION_SECRET is missing or short; using a temporary one. People will be signed out when the server restarts.');
    secret = randomToken(48);
  }
  initKey(secret);
  const port = Number(env.PORT) || 3000;
  // BASE_URL is the site's address. On Cloudflare, worker.js fills it in from the request;
  // RENDER_EXTERNAL_URL is kept for hosts that set it automatically.
  const BASE = String(env.BASE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const ORIGIN = new URL(BASE).origin;
  const SECURE = BASE.startsWith('https://');
  const PROV = providers(env);
  // With Nylas set up, both sign-ins go through Nylas instead of Spark's own registrations.
  const NYL = nylasConfig(env);
  for (const p of Object.values(PROV)) {
    p.via = NYL.enabled ? 'nylas' : 'direct';
    if (NYL.enabled) p.enabled = true;
  }
  const COVERS = {
    microsoft: !NYL.enabled && PROV.microsoft.teams ? 'Outlook · Calendar · Teams' : 'Outlook · Calendar',
    google: 'Gmail · Calendar',
  };
  const AI = aiConfig(env);
  // Spark accounts: in the Cloudflare Durable Object when the binding is there, otherwise in memory.
  const BOOK = opts.book || (env.ACCOUNTS ? durableBook(env.ACCOUNTS) : new AccountBook(memoryStorage()));
  const COMPANY = env.COMPANY_NAME || 'Spark & Co';
  const CONTACT = env.CONTACT_EMAIL || '';
  // On Hugging Face Spaces the site is also shown inside huggingface.co, so allow that frame.
  const FRAMERS = env.SPACE_ID ? ["'self'", 'https://huggingface.co'] : ["'none'"];

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        formAction: ["'self'", 'https://login.microsoftonline.com', 'https://accounts.google.com', ...(NYL.enabled ? [new URL(NYL.api).origin] : [])],
        frameAncestors: FRAMERS,
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: SECURE ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    frameguard: env.SPACE_ID ? false : { action: 'deny' },
  }));
  // Only the microphone (for speaking a question) may be used, and only by Spark itself.
  app.use((req, res, next) => { res.set('permissions-policy', 'camera=(), geolocation=(), microphone=(self), payment=(), usb=(), browsing-topics=()'); next(); });
  app.use(express.json({ limit: '200kb' }));

  const sameOrigin = (req, res, next) => {
    const origin = req.get('origin');
    if (origin && origin !== ORIGIN) return res.status(403).json({ error: 'bad_origin', message: 'Request blocked.' });
    next();
  };
  const limited = (name, max) => (req, res, next) => {
    const who = req.get('cf-connecting-ip') || req.ip;
    if (!allow(`${name}:${who}`, max, 60 * 60 * 1000)) {
      return res.status(429).json({ error: 'rate_limited', message: 'Too many requests. Try again later.' });
    }
    next();
  };
  const fail = (res, status, error, message) => res.status(status).json({ error, message });

  // A saved sign-in only counts if it matches how sign-in works right now. grants, when given,
  // are the connected accounts kept with the Spark account instead of this browser's cookies.
  function savedAccount(req, p, grants) {
    if (!p.enabled) return null;
    const c = grants ? grants[p.id] : getSecure(req, cookieName(p.id));
    if (!c) return null;
    return (p.via === 'nylas' ? c.g : c.rt) ? c : null;
  }

  function accountsFor(req, grants) {
    const out = {};
    for (const p of Object.values(PROV)) {
      const c = savedAccount(req, p, grants);
      out[p.id] = { available: p.enabled, connected: Boolean(c), name: c?.name || '', email: c?.email || '', covers: COVERS[p.id] };
    }
    return out;
  }
  // ----- Spark accounts -----
  // The session cookie holds the account id and its session version; a password change raises the
  // version, which signs out other devices the next time they load Spark.
  function session(req) {
    const s = getSecure(req, USER_COOKIE);
    return s && typeof s.u === 'string' && Number.isInteger(s.sv) ? s : null;
  }
  const cookieAge = (keep) => (keep ? ACCOUNT_MAX_AGE : null);
  function startSession(res, user, keep) {
    const exp = Date.now() + (keep ? ACCOUNT_MAX_AGE * 1000 : SHORT_SESSION_MS);
    setSecure(res, USER_COOKIE, { u: user.id, sv: user.sv, k: keep ? 1 : 0, exp }, { maxAgeSec: cookieAge(keep), secure: SECURE });
  }
  // Signing out also removes this browser's connected-account cookies, so the next person to use
  // it can't read the mail.
  function endSession(res) {
    clearSecure(res, USER_COOKIE, { secure: SECURE });
    for (const id of Object.keys(PROV)) clearSecure(res, cookieName(id), { secure: SECURE });
  }
  const grantsOf = (user) => (user?.grants && open(user.grants)) || {};
  // Make this browser's connected-account cookies match the account's.
  function syncCookies(req, res, grants, keep) {
    for (const p of Object.values(PROV)) {
      const want = grants[p.id];
      const have = getSecure(req, cookieName(p.id));
      if (want) {
        if (!have || JSON.stringify(have) !== JSON.stringify(want)) setSecure(res, cookieName(p.id), want, { maxAgeSec: cookieAge(keep), secure: SECURE });
      } else if (have) clearSecure(res, cookieName(p.id), { secure: SECURE });
    }
  }
  // Change the connected accounts kept with the signed-in Spark account, if there is one.
  async function updateGrants(req, change) {
    const s = session(req);
    if (!s) return;
    try {
      const r = await BOOK.user({ id: s.u, sv: s.sv });
      if (!r.user) return;
      const g = grantsOf(r.user);
      change(g);
      await BOOK.setGrants({ id: s.u, grants: Object.keys(g).length ? seal(g) : '' });
    } catch (e) {
      console.error('[accounts] could not update connected accounts:', e.message);
    }
  }
  const userView = (u) => ({ name: u.name, email: u.email, settings: u.settings || {}, created: u.created });
  const ACCOUNT_ERRORS = {
    bad_email: [400, 'Enter a valid email address.'],
    bad_key: [400, 'Use at least 8 characters.'],
    email_taken: [409, 'An account with this email already exists.'],
    wrong: [401, 'Email or password is wrong.'],
    locked: [429, 'Too many tries. Try again in 15 minutes.'],
    gone: [401, 'Sign in to Spark again.'],
    signed_out: [401, 'Sign in to Spark again.'],
  };
  const accountFail = (res, code) => {
    const [status, message] = ACCOUNT_ERRORS[code] || [400, 'Something went wrong. Try again.'];
    return fail(res, status, code, message);
  };
  // Calls to the account store, with an outage reported as such rather than as a wrong password.
  const account = (fn) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await fn(req, res); } catch (e) {
      console.error('[accounts]', e.message);
      if (!res.headersSent) fail(res, 503, 'accounts_down', 'Could not reach your Spark account. Try again.');
    }
  };
  const field = (v, max) => String(v ?? '').slice(0, max);
  const needUser = (req, res, next) => (session(req) ? next() : fail(res, 401, 'signed_out', 'Sign in to Spark first.'));

  app.post('/api/account/signup', sameOrigin, limited('account', 40), account(async (req, res) => {
    const b = req.body || {};
    const r = await BOOK.signup({ email: field(b.email, 254), name: field(b.name, 40), key: field(b.key, 64) });
    if (r.error) return accountFail(res, r.error);
    // Mail accounts connected in this browser before accounts existed come along.
    const here = {};
    for (const p of Object.values(PROV)) { const c = savedAccount(req, p); if (c) here[p.id] = c; }
    if (Object.keys(here).length) await BOOK.setGrants({ id: r.user.id, grants: seal(here) });
    const keep = b.keep !== false;
    startSession(res, r.user, keep);
    syncCookies(req, res, here, keep);
    res.status(201).json({ user: userView(r.user), code: r.code, accounts: accountsFor(req, here) });
  }));

  app.post('/api/account/login', sameOrigin, limited('account', 40), account(async (req, res) => {
    const b = req.body || {};
    const r = await BOOK.login({ email: field(b.email, 254), key: field(b.key, 64) });
    if (r.error) return accountFail(res, r.error);
    const keep = b.keep !== false;
    const g = grantsOf(r.user);
    startSession(res, r.user, keep);
    syncCookies(req, res, g, keep);
    res.json({ user: userView(r.user), accounts: accountsFor(req, g) });
  }));

  app.post('/api/account/recover', sameOrigin, limited('account', 40), account(async (req, res) => {
    const b = req.body || {};
    const r = await BOOK.recover({ email: field(b.email, 254), code: field(b.code, 40), key: field(b.key, 64) });
    if (r.error) return accountFail(res, r.error);
    const keep = b.keep !== false;
    const g = grantsOf(r.user);
    startSession(res, r.user, keep);
    syncCookies(req, res, g, keep);
    res.json({ user: userView(r.user), code: r.code, accounts: accountsFor(req, g) });
  }));

  app.post('/api/account/logout', sameOrigin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    endSession(res);
    res.json({ ok: true });
  });

  app.post('/api/account/profile', sameOrigin, needUser, limited('profile', 120), account(async (req, res) => {
    const s = session(req);
    const b = req.body || {};
    const r = await BOOK.setProfile({ id: s.u, name: b.name === undefined ? undefined : field(b.name, 40), settings: b.settings });
    if (r.error) { endSession(res); return accountFail(res, r.error); }
    res.json({ user: userView(r.user) });
  }));

  app.post('/api/account/password', sameOrigin, needUser, limited('account', 40), account(async (req, res) => {
    const s = session(req);
    const r = await BOOK.password({ id: s.u, key: field(req.body?.key, 64), newKey: field(req.body?.newKey, 64) });
    if (r.error) return accountFail(res, r.error);
    startSession(res, r.user, Boolean(s.k)); // this device stays signed in; others are signed out
    res.json({ ok: true, user: userView(r.user) });
  }));

  app.post('/api/account/delete', sameOrigin, needUser, limited('account', 40), account(async (req, res) => {
    const s = session(req);
    const r = await BOOK.remove({ id: s.u, key: field(req.body?.key, 64) });
    if (r.error) return accountFail(res, r.error);
    // Also end Spark's access to the mail accounts that were connected.
    const g = open(r.grants) || {};
    await Promise.all(Object.entries(g).map(async ([id, c]) => {
      try {
        if (c?.g && NYL.enabled) await nylasDelete(NYL, c.g);
        else if (c?.rt && PROV[id]) await revoke(PROV[id], c.rt);
      } catch (e) { console.error('[accounts] could not remove access on delete:', e.message); }
    }));
    endSession(res);
    res.json({ ok: true });
  }));

  // The Android app's own link scheme, which Chrome hands sign-in tickets back to.
  const APP_SCHEME = 'sparkco';
  const signedOut = (p) => ({ available: p.enabled, connected: false, name: '', email: '', covers: COVERS[p.id] });

  // ----- sign-in -----
  app.get('/auth/:provider', (req, res) => {
    const p = PROV[req.params.provider];
    if (!p || !p.enabled) return res.status(404).send('This sign-in is not set up.');
    const state = randomToken(24);
    const verifier = randomToken(48);
    const redirectUri = `${BASE}/auth/${p.id}/callback`;
    // Sign-in started by the Android app: Google refuses sign-in inside apps' built-in browsers,
    // so the app opens Chrome with a one-time challenge and later proves it holds the matching key.
    const appChallenge = /^[A-Za-z0-9_-]{43}$/.test(String(req.query.app || '')) ? String(req.query.app) : '';
    setSecure(res, 'spark_oauth', { p: p.id, state, verifier, app: appChallenge, exp: Date.now() + 10 * 60 * 1000 }, { maxAgeSec: 600, secure: SECURE });
    res.redirect(p.via === 'nylas'
      ? nylasAuthUrl(NYL, { provider: p.id, redirectUri, state })
      : authorizeUrl(p, { redirectUri, state, challenge: pkceChallenge(verifier) }));
  });

  app.get('/auth/:provider/callback', async (req, res) => {
    const p = PROV[req.params.provider];
    const pending = getSecure(req, 'spark_oauth');
    clearSecure(res, 'spark_oauth', { secure: SECURE });
    if (!p || !p.enabled) return res.redirect('/app');
    const toApp = pending?.app || '';
    const back = (q) => (toApp
      ? res.redirect(`${APP_SCHEME}://signed-in?p=${p.id}&${q === 'connected' ? '' : 'error=1&'}`.replace(/&$/, ''))
      : res.redirect(`/app?${q}=${p.id}#sources`));
    // Save the account: in this browser, or, for the Android app, as a sealed one-time ticket
    // that only the app (which holds the key for its challenge) can turn into a sign-in.
    const keep = async (account) => {
      if (!toApp) {
        setSecure(res, cookieName(p.id), account, { maxAgeSec: cookieAge(session(req)?.k !== 0), secure: SECURE });
        await updateGrants(req, (g) => { g[p.id] = account; });
        return back('connected');
      }
      const ticket = seal({ t: 'handoff', p: p.id, a: account, ch: toApp, exp: Date.now() + 3 * 60 * 1000 });
      return res.redirect(`${APP_SCHEME}://signed-in?p=${p.id}&ticket=${encodeURIComponent(ticket)}`);
    };
    if (req.query.error || !req.query.code) return back('auth_error');
    if (!pending || pending.p !== p.id || pending.state !== req.query.state || pending.exp < Date.now()) return back('auth_error');
    try {
      if (p.via === 'nylas') {
        const g = await nylasExchange(NYL, { code: String(req.query.code), redirectUri: `${BASE}/auth/${p.id}/callback` });
        if (!g.grantId) return back('auth_error');
        return keep({ g: g.grantId, name: g.name, email: g.email });
      }
      const tokens = await exchangeCode(p, { code: String(req.query.code), redirectUri: `${BASE}/auth/${p.id}/callback`, verifier: pending.verifier });
      if (!tokens.refresh_token) return back('auth_error');
      const claims = idClaims(tokens.id_token);
      return keep({
        rt: tokens.refresh_token,
        name: claims.name || '',
        email: claims.email || claims.preferred_username || '',
      });
    } catch (e) {
      console.error(`[auth] ${p.id} sign-in failed:`, e.code || e.message);
      back('auth_error');
    }
  });

  // The Android app turns a sign-in ticket into a sign-in inside its own view of Spark.
  app.post('/auth/app/redeem', sameOrigin, limited('redeem', 20), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const t = open(String(req.body?.ticket || ''));
    const verifier = String(req.body?.verifier || '');
    const p = t && PROV[t.p];
    if (!t || t.t !== 'handoff' || !p || !p.enabled || !t.a || !verifier || pkceChallenge(verifier) !== t.ch) {
      return fail(res, 400, 'bad_ticket', 'Sign-in could not be finished. Try again.');
    }
    setSecure(res, cookieName(p.id), t.a, { maxAgeSec: ACCOUNT_MAX_AGE, secure: SECURE });
    await updateGrants(req, (g) => { g[p.id] = t.a; });
    res.json({ ok: true, accounts: { ...accountsFor(req), [p.id]: { available: true, connected: true, name: t.a.name || '', email: t.a.email || '', covers: COVERS[p.id] } } });
  });

  app.post('/auth/:provider/disconnect', sameOrigin, async (req, res) => {
    const p = PROV[req.params.provider];
    if (!p) return fail(res, 404, 'unknown_provider', 'Unknown account type.');
    const c = getSecure(req, cookieName(p.id));
    clearSecure(res, cookieName(p.id), { secure: SECURE });
    await updateGrants(req, (g) => { delete g[p.id]; });
    if (c?.g && NYL.enabled) await nylasDelete(NYL, c.g);
    else if (c?.rt) await revoke(p, c.rt);
    res.json({ ok: true, accounts: { ...accountsFor(req), [p.id]: signedOut(p) } });
  });

  // ----- API -----
  app.get('/api/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    // The built-in assistant always works; ai_service says whether a real AI writes the answers.
    const base = { ai: true, ai_service: AI.enabled ? AI.name : '' };
    const s = session(req);
    if (!s) return res.json({ ...base, user: null, accounts: accountsFor(req) });
    let r;
    try { r = await BOOK.user({ id: s.u, sv: s.sv }); } catch (e) {
      // The account store is unreachable: carry on with this browser's own sign-ins.
      console.error('[accounts]', e.message);
      return res.json({ ...base, user: null, accountsDown: true, accounts: accountsFor(req) });
    }
    if (!r.user) {
      endSession(res);
      return res.json({ ...base, user: null, accounts: accountsFor(req, {}) });
    }
    // The account is the source of truth: this browser picks up accounts connected or
    // disconnected on other devices.
    const g = grantsOf(r.user);
    syncCookies(req, res, g, Boolean(s.k));
    res.json({ ...base, user: userView(r.user), accounts: accountsFor(req, g) });
  });

  // Swap the stored refresh token for a short-lived access token.
  async function accessToken(req, res, id) {
    const p = PROV[id];
    const c = savedAccount(req, p);
    if (!c) return { missing: true };
    if (p.via === 'nylas') return { grant: c.g, account: c };
    try {
      const t = await refreshToken(p, c.rt);
      if (t.refresh_token && t.refresh_token !== c.rt) {
        setSecure(res, cookieName(id), { ...c, rt: t.refresh_token }, { maxAgeSec: ACCOUNT_MAX_AGE, secure: SECURE });
        await updateGrants(req, (g) => { g[id] = { ...c, rt: t.refresh_token }; });
      }
      return { token: t.access_token, account: c };
    } catch (e) {
      if (e.status === 400 || e.status === 401) {
        clearSecure(res, cookieName(id), { secure: SECURE });
        await updateGrants(req, (g) => { delete g[id]; });
        return { expired: true };
      }
      throw e;
    }
  }

  async function gather(req, res, { sources, tz, wide }) {
    const now = new Date();
    const today = dayRange(tz, now);
    const calRange = wide ? dayRange(tz, now, 0, 7) : today;
    const since = new Date(now.getTime() - (wide ? 3 : 1) * 24 * 60 * 60 * 1000);
    const data = { mail: [], events: [], chats: [], notes: [] };
    const expired = [];
    await Promise.all(sources.map(async (id) => {
      const a = await accessToken(req, res, id);
      if (a.missing) return;
      if (a.expired) { expired.push(id); data.notes.push(`${PROV[id].name} needs you to sign in again.`); return; }
      let part;
      if (a.grant) {
        try {
          part = await readNylas(NYL, a.grant, { provider: id, tz, mailSince: since, calStart: calRange.start, calEnd: calRange.end, myEmail: a.account.email });
        } catch (e) {
          if (!e.grantGone) throw e;
          clearSecure(res, cookieName(id), { secure: SECURE });
          await updateGrants(req, (g) => { delete g[id]; });
          expired.push(id);
          data.notes.push(`${PROV[id].name} needs you to sign in again.`);
          return;
        }
      } else part = id === 'microsoft'
        ? await readMicrosoft(a.token, { tz, mailSince: since, calStart: calRange.start, calEnd: calRange.end, chatSince: since, myName: a.account.name, teams: PROV.microsoft.teams })
        : await readGoogle(a.token, { tz, mailDays: wide ? 3 : 1, calStart: calRange.start, calEnd: calRange.end });
      data.mail.push(...part.mail);
      data.events.push(...part.events);
      data.chats.push(...(part.chats || []));
      data.notes.push(...part.notes);
    }));
    return { data, expired };
  }

  // Everything that came in, newest first, so people can see exactly what arrived: each email
  // and message with where it came from, who sent it and when. (The AI summary picks from these.)
  function feedOf(data) {
    const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const items = [
      ...data.mail.map((m) => ({
        kind: 'mail', app: cut(m.source, 30), from: cut(m.from, 80), title: cut(m.subject, 140), text: cut(m.preview, 160),
        at: Number(m.at) || 0, unread: Boolean(m.unread), important: Boolean(m.important || m.starred || m.flagged),
      })),
      ...data.chats.map((c) => ({
        kind: 'chat', app: cut(c.source, 30), from: cut(c.from, 80), title: c.chat && c.chat !== c.from ? cut(c.chat, 60) : '',
        text: cut(c.preview, 160), at: Number(c.at) || 0, unread: false, important: false,
      })),
    ];
    return items.sort((a, b) => b.at - a.at).slice(0, 80);
  }

  function readRequest(req) {
    const b = req.body || {};
    const accounts = accountsFor(req);
    const wanted = Array.isArray(b.sources) ? b.sources : Object.keys(PROV);
    const tz = validTz(String(b.tz || 'UTC'));
    return {
      sources: wanted.filter((id) => accounts[id]?.connected),
      phone: b.phone,
      tz,
      lang: pickLang(b.lang),
      name: String(b.name || '').slice(0, 40),
    };
  }

  app.post('/api/brief', sameOrigin, needUser, limited('brief', 30), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const r = readRequest(req);
    const phone = phoneChats(r.phone, { tz: r.tz, sinceMs: Date.now() - 24 * 3600 * 1000 });
    if (!r.sources.length && !phone.length) return fail(res, 401, 'no_accounts', 'Connect an account first.');
    let data;
    try {
      ({ data } = await gather(req, res, { ...r, wide: false }));
      data.chats.push(...phone);
    } catch (e) {
      console.error('[read]', e.status || '', e.message);
      return fail(res, 502, 'read_error', 'Could not read your accounts. Try again.');
    }
    let summary;
    if (AI.enabled) {
      try {
        summary = await writeSummary(AI, data, { ...r, signal: AbortSignal.timeout(90000) });
      } catch (e) {
        // If the AI service fails, still give the person their day.
        console.error('[ai]', e.status || '', e.code || '', e.message);
      }
    }
    // "by" names the AI that wrote this summary, or is empty when the built-in assistant did.
    res.json({ brief: summary || localSummary(data, r), by: summary ? AI.name : '', feed: feedOf(data), events: data.events.length, accounts: accountsAfter(req, res) });
  });

  app.post('/api/ask', sameOrigin, needUser, limited('ask', 120), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const r = readRequest(req);
    const question = String(req.body?.question || '').trim();
    if (!question) return fail(res, 400, 'empty', 'Ask a question.');
    const phone = phoneChats(r.phone, { tz: r.tz, sinceMs: Date.now() - 3 * 24 * 3600 * 1000 });
    if (!r.sources.length && !phone.length) return fail(res, 401, 'no_accounts', 'Connect an account first.');
    let data;
    try {
      ({ data } = await gather(req, res, { ...r, wide: true }));
      data.chats.push(...phone);
    } catch (e) {
      console.error('[read]', e.status || '', e.message);
      return fail(res, 502, 'read_error', 'Could not read your accounts. Try again.');
    }
    let answer = '';
    if (AI.enabled) {
      try {
        answer = await answerQuestion(AI, data, { ...r, signal: AbortSignal.timeout(60000) }, {
          question,
          history: Array.isArray(req.body?.history) ? req.body.history : [],
          summary: req.body?.brief,
        });
      } catch (e) {
        console.error('[ai]', e.status || '', e.code || '', e.message);
      }
    }
    res.json({ answer: answer || localAnswer(data, r, question), by: answer ? AI.name : '', accounts: accountsAfter(req, res) });
  });

  // Account status after this request (cookies cleared during it count as gone).
  function accountsAfter(req, res) {
    const a = accountsFor(req);
    const set = [].concat(res.getHeader('Set-Cookie') || []);
    for (const id of Object.keys(a)) {
      if (set.some((c) => c.startsWith(`${cookieName(id)}.0=;`))) a[id] = signedOut(PROV[id]);
    }
    return a;
  }

  // ----- pages -----
  const AI_TEXT = {
    azure: {
      use: `It sends a shortened version to Microsoft Azure OpenAI, in ${escapeHtml(COMPANY)}’s own Azure account, to write your summary or answer, and shows the result in your browser.`,
      section: '<h2>Azure OpenAI</h2>\n<p>Under Microsoft’s terms, prompts and responses sent to Azure OpenAI are not available to OpenAI and are not used to improve OpenAI models. Microsoft runs content filtering and abuse monitoring on the service. Microsoft explains the details in <a href="https://learn.microsoft.com/legal/cognitive-services/openai/data-privacy" rel="noopener">Data, privacy and security for Azure OpenAI</a>.</p>',
    },
    github: {
      use: 'It sends a shortened version to GitHub Models, an AI service run by GitHub (a Microsoft company), to write your summary or answer, and shows the result in your browser.',
      section: '<h2>GitHub Models</h2>\n<p>GitHub explains how it handles prompts and responses in its <a href="https://docs.github.com/github-models" rel="noopener">GitHub Models documentation</a> and the <a href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement" rel="noopener">GitHub Privacy Statement</a>.</p>',
    },
    workers: {
      use: 'It sends a shortened version to Cloudflare Workers AI, which runs in the same Cloudflare account that hosts this website, to write your summary or answer, and shows the result in your browser.',
      section: '<h2>Cloudflare Workers AI</h2>\n<p>Cloudflare states that content processed by Workers AI is not used to train AI models, and that inputs and outputs are not kept once the request is answered. Cloudflare explains the details in <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" rel="noopener">Workers AI data usage</a>. If the AI is unavailable, Spark’s built-in assistant answers instead, without any AI service.</p>',
    },
    none: {
      use: 'Spark’s built-in assistant sorts them on Spark’s server to write your summary or answer, and shows the result in your browser. Nothing is sent to an AI service.',
      section: '',
    },
  };
  const page = (file) => async (req, res) => {
    const html = (opts.pages?.[file] ?? await readFile(path.join(DIR, 'public', file), 'utf8'))
      .replaceAll('{{COMPANY}}', escapeHtml(COMPANY))
      .replaceAll('{{CONTACT}}', CONTACT ? `<a href="mailto:${escapeHtml(CONTACT)}">${escapeHtml(CONTACT)}</a>` : 'the contact address on our website')
      .replaceAll('{{BASE}}', escapeHtml(BASE))
      .replaceAll('{{AI_USE}}', AI_TEXT[AI.kind].use)
      .replaceAll('{{AI_SECTION}}', AI_TEXT[AI.kind].section)
      .replaceAll('{{MS_TEAMS}}', !NYL.enabled && PROV.microsoft.teams ? ' and Microsoft Teams chats' : '')
      .replaceAll('{{VIA}}', NYL.enabled
        ? '<p>Signing in and reading are handled by <a href="https://www.nylas.com/privacy-policy/" rel="noopener">Nylas, Inc.</a>, a service that connects to Microsoft and Google for Spark. Your email and calendar pass through Nylas on their way to Spark.</p>'
        : '')
      .replaceAll('{{DISCONNECT}}', NYL.enabled
        ? 'This deletes the sign-in cookie and removes Spark’s access through Nylas.'
        : 'This deletes the sign-in cookie, and for Google also revokes Spark’s access.');
    res.type('html').send(html);
  };
  app.get(['/privacy.html', '/terms.html'], (req, res) => res.redirect(301, req.path.replace('.html', '')));
  app.get('/privacy', page('privacy.html'));
  app.get('/terms', page('terms.html'));
  app.get('/it', page('it.html'));
  app.get('/it.html', (req, res) => res.redirect(301, '/it'));
  // /healthz is a quick check. /healthz?deep=1 also asks the AI one tiny question (for the
  // scheduled check on GitHub), remembered for 10 minutes so it can't be used to run up usage.
  let deep = { at: 0, result: null };
  app.get('/healthz', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const maintenance = String(env.MAINTENANCE || '').toLowerCase() === 'on';
    if (req.query.deep !== '1') return res.json({ ok: true, maintenance });
    if (!deep.result || Date.now() - deep.at > 10 * 60 * 1000) deep = { at: Date.now(), result: await aiHealth(AI) };
    res.status(deep.result.ok ? 200 : 503).json({ ok: deep.result.ok, maintenance, signIn: NYL.enabled || Object.values(PROV).some((p) => p.enabled), ai: deep.result, checked: new Date(deep.at).toISOString() });
  });

  // Spark itself needs a Spark account. (The sign-in page checks /api/me and moves signed-in
  // people on, so an outdated cookie can't send anyone back and forth.)
  app.get(['/app', '/app.html'], (req, res, next) => (session(req) ? next() : res.redirect(302, '/login')));

  if (opts.staticFiles !== false) {
    app.use(express.static(path.join(DIR, 'public'), {
      index: 'index.html',
      extensions: ['html'],
      setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); },
    }));
  }
  app.use((req, res) => {
    if (opts.staticFiles === false || req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found', message: 'Not found.' });
    res.status(404).sendFile(path.join(DIR, 'public', 'index.html'));
  });

  app.locals.config = { BASE, SECURE, nylas: NYL.enabled, providers: Object.fromEntries(Object.values(PROV).map((p) => [p.id, p.enabled])), ai: AI.enabled, aiName: AI.enabled ? AI.name : '' };
  return app;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let isMain = false;
try { isMain = Boolean(process.argv?.[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } catch { /* not run directly */ }
if (isMain) {
  (await import('dotenv')).config();
  const app = createApp(process.env);
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => {
    const c = app.locals.config;
    console.log(`Spark & Co is running at ${c.BASE}`);
    if (c.nylas) console.log('  Sign-in:           through Nylas');
    console.log(`  Microsoft sign-in: ${c.providers.microsoft ? 'ready' : 'not set up'}`);
    console.log(`  Google sign-in:    ${c.providers.google ? 'ready' : 'not set up'}`);
    console.log(`  AI:                ${c.aiName || 'built-in assistant (no AI key set)'}`);
  });
}
