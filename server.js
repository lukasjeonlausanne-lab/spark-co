// Spark & Co web server.
// Serves the site, handles Microsoft and Google sign-in (directly, or through
// Nylas when NYLAS_API_KEY is set), reads each person's data on request and asks Azure OpenAI for a summary. There is no database:
// sign-in lives in an encrypted cookie in the person's own browser.
import express from 'express';
import helmet from 'helmet';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import crypto from 'node:crypto';
import { initKey, randomToken, pkceChallenge } from './lib/crypto.js';
import { getSecure, setSecure, clearSecure } from './lib/cookies.js';
import { providers, authorizeUrl, exchangeCode, refreshToken, idClaims, revoke } from './lib/providers.js';
import { readMicrosoft } from './lib/microsoft.js';
import { readGoogle } from './lib/google.js';
import { nylasConfig, nylasAuthUrl, nylasExchange, nylasDelete, readNylas } from './lib/nylas.js';
import { aiConfig, writeSummary, answerQuestion, lastRaw } from './lib/ai.js';
import { localSummary, localAnswer } from './lib/local.js';
import { validTz, dayRange } from './lib/time.js';
import { pickLang } from './lib/langs.js';
import { allow } from './lib/limits.js';

// On Cloudflare Workers there are no project files on disk: the worker passes
// the page templates in, and Cloudflare serves public/ itself.
let DIR = '.';
try { DIR = path.dirname(fileURLToPath(import.meta.url)); } catch { /* not on disk */ }
const ACCOUNT_MAX_AGE = 60 * 60 * 24 * 90; // 90 days
const cookieName = (id) => `spark_${id}`;

export function createApp(env = process.env, opts = {}) {
  let secret = env.SESSION_SECRET;
  // No SESSION_SECRET set? Derive the cookie key from the Nylas API key, which is
  // already a server-side secret, so sign-ins survive restarts.
  if ((!secret || secret.length < 32) && env.NYLAS_API_KEY) {
    secret = Buffer.from(crypto.hkdfSync('sha256', env.NYLAS_API_KEY, 'spark-co', 'session-cookies', 48)).toString('base64url');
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
    microsoft: NYL.enabled ? 'Outlook · Calendar' : 'Outlook · Calendar · Teams',
    google: 'Gmail · Calendar',
  };
  const AI = aiConfig(env);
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

  // A saved sign-in only counts if it matches how sign-in works right now.
  function savedAccount(req, p) {
    if (!p.enabled) return null;
    const c = getSecure(req, cookieName(p.id));
    if (!c) return null;
    return (p.via === 'nylas' ? c.g : c.rt) ? c : null;
  }

  function accountsFor(req) {
    const out = {};
    for (const p of Object.values(PROV)) {
      const c = savedAccount(req, p);
      out[p.id] = { available: p.enabled, connected: Boolean(c), name: c?.name || '', email: c?.email || '', covers: COVERS[p.id] };
    }
    return out;
  }
  const signedOut = (p) => ({ available: p.enabled, connected: false, name: '', email: '', covers: COVERS[p.id] });

  // ----- sign-in -----
  app.get('/auth/:provider', (req, res) => {
    const p = PROV[req.params.provider];
    if (!p || !p.enabled) return res.status(404).send('This sign-in is not set up.');
    const state = randomToken(24);
    const verifier = randomToken(48);
    const redirectUri = `${BASE}/auth/${p.id}/callback`;
    setSecure(res, 'spark_oauth', { p: p.id, state, verifier, exp: Date.now() + 10 * 60 * 1000 }, { maxAgeSec: 600, secure: SECURE });
    res.redirect(p.via === 'nylas'
      ? nylasAuthUrl(NYL, { provider: p.id, redirectUri, state })
      : authorizeUrl(p, { redirectUri, state, challenge: pkceChallenge(verifier) }));
  });

  app.get('/auth/:provider/callback', async (req, res) => {
    const p = PROV[req.params.provider];
    const pending = getSecure(req, 'spark_oauth');
    clearSecure(res, 'spark_oauth', { secure: SECURE });
    if (!p || !p.enabled) return res.redirect('/app');
    const back = (q) => res.redirect(`/app?${q}=${p.id}#sources`);
    if (req.query.error || !req.query.code) return back('auth_error');
    if (!pending || pending.p !== p.id || pending.state !== req.query.state || pending.exp < Date.now()) return back('auth_error');
    try {
      if (p.via === 'nylas') {
        const g = await nylasExchange(NYL, { code: String(req.query.code), redirectUri: `${BASE}/auth/${p.id}/callback` });
        if (!g.grantId) return back('auth_error');
        setSecure(res, cookieName(p.id), { g: g.grantId, name: g.name, email: g.email }, { maxAgeSec: ACCOUNT_MAX_AGE, secure: SECURE });
        return back('connected');
      }
      const tokens = await exchangeCode(p, { code: String(req.query.code), redirectUri: `${BASE}/auth/${p.id}/callback`, verifier: pending.verifier });
      if (!tokens.refresh_token) return back('auth_error');
      const claims = idClaims(tokens.id_token);
      setSecure(res, cookieName(p.id), {
        rt: tokens.refresh_token,
        name: claims.name || '',
        email: claims.email || claims.preferred_username || '',
      }, { maxAgeSec: ACCOUNT_MAX_AGE, secure: SECURE });
      back('connected');
    } catch (e) {
      console.error(`[auth] ${p.id} sign-in failed:`, e.code || e.message);
      back('auth_error');
    }
  });

  app.post('/auth/:provider/disconnect', sameOrigin, async (req, res) => {
    const p = PROV[req.params.provider];
    if (!p) return fail(res, 404, 'unknown_provider', 'Unknown account type.');
    const c = getSecure(req, cookieName(p.id));
    clearSecure(res, cookieName(p.id), { secure: SECURE });
    if (c?.g && NYL.enabled) await nylasDelete(NYL, c.g);
    else if (c?.rt) await revoke(p, c.rt);
    res.json({ ok: true, accounts: { ...accountsFor(req), [p.id]: signedOut(p) } });
  });

  // ----- API -----
  app.get('/api/me', (req, res) => {
    res.set('Cache-Control', 'no-store');
    // The built-in assistant always works; ai_service says whether a real AI writes the answers.
    res.json({ accounts: accountsFor(req), ai: true, ai_service: AI.enabled ? AI.name : '' });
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
      }
      return { token: t.access_token, account: c };
    } catch (e) {
      if (e.status === 400 || e.status === 401) {
        clearSecure(res, cookieName(id), { secure: SECURE });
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
          expired.push(id);
          data.notes.push(`${PROV[id].name} needs you to sign in again.`);
          return;
        }
      } else part = id === 'microsoft'
        ? await readMicrosoft(a.token, { tz, mailSince: since, calStart: calRange.start, calEnd: calRange.end, chatSince: since, myName: a.account.name })
        : await readGoogle(a.token, { tz, mailDays: wide ? 3 : 1, calStart: calRange.start, calEnd: calRange.end });
      data.mail.push(...part.mail);
      data.events.push(...part.events);
      data.chats.push(...(part.chats || []));
      data.notes.push(...part.notes);
    }));
    return { data, expired };
  }

  function readRequest(req) {
    const b = req.body || {};
    const accounts = accountsFor(req);
    const wanted = Array.isArray(b.sources) ? b.sources : Object.keys(PROV);
    return {
      sources: wanted.filter((id) => accounts[id]?.connected),
      tz: validTz(String(b.tz || 'UTC')),
      lang: pickLang(b.lang),
      name: String(b.name || '').slice(0, 40),
    };
  }

  app.post('/api/brief', sameOrigin, limited('brief', 30), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const r = readRequest(req);
    if (!r.sources.length) return fail(res, 401, 'no_accounts', 'Connect an account first.');
    let data;
    try {
      ({ data } = await gather(req, res, { ...r, wide: false }));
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
    res.json({ brief: summary || localSummary(data, r), by: summary ? AI.name : '', accounts: accountsAfter(req, res) });
  });

  app.post('/api/ask', sameOrigin, limited('ask', 120), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const r = readRequest(req);
    const question = String(req.body?.question || '').trim();
    if (!question) return fail(res, 400, 'empty', 'Ask a question.');
    if (!r.sources.length) return fail(res, 401, 'no_accounts', 'Connect an account first.');
    let data;
    try {
      ({ data } = await gather(req, res, { ...r, wide: true }));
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
      .replaceAll('{{MS_TEAMS}}', NYL.enabled ? '' : ' and Microsoft Teams chats')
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
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // Temporary self-test of the AI on made-up sample data (no user data), at most a few times an hour.
  let selfTests = [];
  app.get('/api/ai-selftest', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    selfTests = selfTests.filter((t) => Date.now() - t < 3600e3);
    if (selfTests.length >= 6) return res.status(429).json({ error: 'later' });
    selfTests.push(Date.now());
    if (!AI.enabled) return res.json({ ai: false });
    const now = Math.floor(Date.now() / 1000);
    const sample = {
      mail: [
        { from: 'Mina Park', subject: 'Supplier contract', preview: 'Please sign the supplier contract by 5 PM today.', unread: true, starred: true, received: '09:10' },
        { from: 'Daniel Choi', subject: 'Lunch?', preview: 'Are you free on Thursday for lunch?', unread: true, received: '08:40' },
        { from: 'News', subject: 'Weekly digest', preview: 'Top stories this week', unread: true, received: '07:00' },
      ],
      events: [{ day: 'Today', start: '10:30', end: '11:30', title: 'Budget review', where: 'Room 4B', organizer: 'Mina Park' }],
      chats: [], notes: [],
    };
    const cfg = { ...AI, extra: req.query.mode === 'nothink' ? { chat_template_kwargs: { enable_thinking: false } } : req.query.mode === 'json' ? { response_format: { type: 'json_object' } } : undefined };
    if (req.query.model) cfg.model = String(req.query.model).slice(0, 80);
    if (req.query.max) cfg.maxTokensOverride = Number(req.query.max);
    const t0 = Date.now();
    try {
      const brief = await writeSummary(cfg, sample, { tz: 'Asia/Seoul', lang: String(req.query.lang || 'ko'), name: 'Jeon', signal: AbortSignal.timeout(60000) });
      res.json({ ok: true, ms: Date.now() - t0, model: cfg.model, mode: req.query.mode || '', raw: lastRaw.shape, brief });
    } catch (e) {
      res.json({ ok: false, ms: Date.now() - t0, model: cfg.model, mode: req.query.mode || '', code: e.code, message: String(e.message).slice(0, 300), raw: lastRaw.shape });
    }
    void now;
  });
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
