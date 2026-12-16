// Sign-in and reading through Nylas, with simulated Nylas and Azure OpenAI services.
import test from 'node:test';
import assert from 'node:assert/strict';

const env = {
  SESSION_SECRET: 'nylas-test-'.padEnd(48, 'x'),
  BASE_URL: 'https://spark.example',
  NYLAS_API_KEY: 'nyk-key', NYLAS_CLIENT_ID: 'nylas-client',
  AZURE_OPENAI_ENDPOINT: 'https://spark-test.openai.azure.com/',
  AZURE_OPENAI_API_KEY: 'azure-key', AZURE_OPENAI_DEPLOYMENT: 'spark-model',
};

const { createApp } = await import('../server.js');
const app = createApp(env);
const server = app.listen(0);
const local = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const realFetch = globalThis.fetch;
const calls = [];
const nylasUrls = [];
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const fakeJwt = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
let grantMode = 'ok';
let lastPrompt = '';

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith(local)) return realFetch(url, init);
  calls.push({ url: u, init });
  const body = String(init.body || '');
  if (u === 'https://api.us.nylas.com/v3/connect/token') {
    const b = JSON.parse(body);
    assert.equal(b.client_secret, 'nyk-key');
    assert.equal(b.grant_type, 'authorization_code');
    const google = b.redirect_uri.includes('/google/');
    return json({ grant_id: google ? 'grant-g' : 'grant-ms', email: google ? 'jeon@gmail.com' : 'jeon@contoso.com', id_token: fakeJwt({ name: 'Jeon Kim' }) });
  }
  if (u.startsWith('https://api.us.nylas.com/v3/grants/')) {
    assert.equal(init.headers.authorization, 'Bearer nyk-key');
    if (grantMode === 'gone') return json({ error: { type: 'grant.not_found', message: 'gone' } }, 404);
    nylasUrls.push(u);
    if (grantMode === 'noselect' && u.includes('select=')) return json({ error: { type: 'invalid_request', message: 'unknown field' } }, 400);
    if (init.method === 'DELETE') return json({ request_id: 'r' });
    const now = Math.floor(Date.now() / 1000);
    if (u.includes('/messages?')) {
      return json({ data: [
        { subject: 'Supplier contract', from: [{ name: 'Mina Park', email: 'mina@contoso.com' }], date: now - 600, snippet: 'Please sign by 5 PM today.', unread: true, folders: ['INBOX'] },
        { subject: '50% off', from: [{ name: 'Shop', email: 'deals@shop.example' }], date: now - 900, snippet: 'Sale', unread: true, folders: ['CATEGORY_PROMOTIONS'] },
        { subject: 'Re: plan', from: [{ name: 'Jeon Kim', email: 'jeon@contoso.com' }], date: now - 300, snippet: 'My own reply', folders: ['SENT'] },
      ] });
    }
    if (u.includes('/events?')) {
      return json({ data: [
        { title: 'Budget review', status: 'confirmed', when: { object: 'timespan', start_time: now + 3600, end_time: now + 7200 }, conferencing: { provider: 'Microsoft Teams' }, organizer: { name: 'Mina Park' } },
        { title: 'Holiday', status: 'confirmed', when: { object: 'date', date: '2026-12-25' } },
        { title: 'Cancelled thing', status: 'cancelled', when: { object: 'timespan', start_time: now, end_time: now + 60 } },
      ] });
    }
  }
  if (u === 'https://spark-test.openai.azure.com/openai/v1/chat/completions') {
    const req = JSON.parse(body);
    lastPrompt = JSON.stringify(req.messages);
    return json({ choices: [{ message: { content: JSON.stringify({
      headline: 'Sign the supplier contract before five.', spoken: 'Mina needs your signature.',
      stats: { mail: 1, meetings: 2, chat: 0 }, priorities: [], schedule: [], mail: [], chat: [], notes: [],
    }) } }] });
  }
  return json({ error: 'unexpected ' + u }, 500);
};

function cookiesFrom(res, jar = {}) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    const k = pair.slice(0, i), v = pair.slice(i + 1);
    if (v) jar[k] = v; else delete jar[k];
  }
  return jar;
}
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
const post = (path, body, jar) => realFetch(local + path, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/json', cookie: cookieHeader(jar), origin: env.BASE_URL },
  body: JSON.stringify(body),
});
// Spark needs a Spark account: make one (once per cookie jar) before connecting mail accounts.
let accountN = 0;
async function sparkAccount(host, jar, origin) {
  if (jar['spark_user.0']) return jar;
  const r = await realFetch(host + '/api/account/signup', {
    method: 'POST', headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: `tester${++accountN}@example.com`, key: 'k'.repeat(43) }),
  });
  assert.equal(r.status, 201);
  return cookiesFrom(r, jar);
}
async function signIn(provider, jar) {
  await sparkAccount(local, jar, env.BASE_URL);
  const start = await realFetch(`${local}/auth/${provider}`, { redirect: 'manual' });
  const loc = new URL(start.headers.get('location'));
  cookiesFrom(start, jar);
  const cb = await realFetch(`${local}/auth/${provider}/callback?code=abc&state=${loc.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  cookiesFrom(cb, jar);
  return { start, loc, cb };
}

test('both sign-ins are available through Nylas without Microsoft or Google keys', async () => {
  const me = await (await realFetch(`${local}/api/me`)).json();
  assert.equal(me.accounts.microsoft.available, true);
  assert.equal(me.accounts.google.available, true);
  assert.equal(me.accounts.microsoft.covers, 'Outlook · Calendar');
});

test('sign-in goes to Nylas hosted auth with the right provider and callback', async () => {
  const { loc, cb } = await signIn('microsoft', {});
  assert.equal(loc.origin + loc.pathname, 'https://api.us.nylas.com/v3/connect/auth');
  assert.equal(loc.searchParams.get('client_id'), 'nylas-client');
  assert.equal(loc.searchParams.get('provider'), 'microsoft');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://spark.example/auth/microsoft/callback');
  assert.equal(loc.searchParams.get('response_type'), 'code');
  assert.equal(loc.searchParams.get('scope'), 'Mail.Read Calendars.Read User.Read offline_access');
  assert.equal(cb.status, 302);
  assert.match(cb.headers.get('location'), /connected=microsoft/);
});

test('Google sign-in asks only for read-only mail and calendar', async () => {
  const { loc } = await signIn('google', {});
  const scope = loc.searchParams.get('scope').split(' ');
  assert.deepEqual(scope, ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.readonly']);
  assert.ok(!scope.some((x) => /modify|compose|send|contacts|\/calendar$/.test(x)));
});

test('a wrong state is refused', async () => {
  const jar = {};
  const start = await realFetch(`${local}/auth/google`, { redirect: 'manual' });
  cookiesFrom(start, jar);
  const cb = await realFetch(`${local}/auth/google/callback?code=abc&state=wrong`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  assert.match(cb.headers.get('location'), /auth_error=google/);
});

test('connected accounts show their email and the summary reads mail and calendar', async () => {
  grantMode = 'ok';
  const jar = {};
  await signIn('microsoft', jar);
  await signIn('google', jar);
  const me = await (await realFetch(`${local}/api/me`, { headers: { cookie: cookieHeader(jar) } })).json();
  assert.equal(me.accounts.microsoft.email, 'jeon@contoso.com');
  assert.equal(me.accounts.google.email, 'jeon@gmail.com');
  const r = await post('/api/brief', { tz: 'Asia/Seoul' }, jar);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.match(j.brief.headline, /supplier contract/);
  assert.match(lastPrompt, /Supplier contract/);
  assert.match(lastPrompt, /Budget review/);
  assert.match(lastPrompt, /Teams/);
  assert.doesNotMatch(lastPrompt, /50% off/);
  assert.doesNotMatch(lastPrompt, /My own reply/);
  assert.doesNotMatch(lastPrompt, /Cancelled thing/);
});

test('Spark asks Nylas only for the fields it uses, and falls back if Nylas refuses', async () => {
  const jar = {};
  await signIn('google', jar);
  nylasUrls.length = 0;
  await (await post('/api/brief', { tz: 'UTC' }, jar)).json();
  const mail = nylasUrls.find((u) => u.includes('/messages?'));
  const events = nylasUrls.find((u) => u.includes('/events?'));
  assert.match(mail, /select=id,subject,from,date,snippet,unread,starred,folders/);
  assert.match(events, /select=id,title,when,location,organizer,status,conferencing/);
  grantMode = 'noselect';
  nylasUrls.length = 0;
  const r = await post('/api/brief', { tz: 'UTC' }, jar);
  grantMode = 'ok';
  const j = await r.json();
  assert.match(lastPrompt, /Supplier contract/);
  assert.ok(nylasUrls.some((u) => u.includes('/messages?') && !u.includes('select=')));
  assert.ok(!(j.brief.notes || []).some((n) => /could not be read/.test(n)));
});

test('a deleted grant signs that account out instead of failing', async () => {
  const jar = {};
  await signIn('google', jar);
  grantMode = 'gone';
  const r = await post('/api/brief', { tz: 'UTC' }, jar);
  grantMode = 'ok';
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.accounts.google.connected, false);
});

test('disconnect deletes the grant at Nylas', async () => {
  const jar = {};
  await signIn('microsoft', jar);
  calls.length = 0;
  const r = await post('/auth/microsoft/disconnect', {}, jar);
  assert.equal(r.status, 200);
  assert.ok(calls.some((c) => c.init.method === 'DELETE' && c.url.endsWith('/v3/grants/grant-ms')));
  assert.equal((await r.json()).accounts.microsoft.connected, false);
});

test('privacy page names Nylas and drops Teams', async () => {
  const html = await (await realFetch(`${local}/privacy`)).text();
  assert.match(html, /Nylas, Inc\./);
  assert.doesNotMatch(html, /Teams chats/);
});

// ----- Android app -----
import { createHash, randomBytes } from 'node:crypto';
const challengeOf = (v) => createHash('sha256').update(v).digest('base64url');

test('the Android app signs in through Chrome and only the app can finish it', async () => {
  const verifier = randomBytes(32).toString('base64url');
  const chrome = {};
  const start = await realFetch(`${local}/auth/google?app=${challengeOf(verifier)}`, { redirect: 'manual' });
  cookiesFrom(start, chrome);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${local}/auth/google/callback?code=abc&state=${state}`, { redirect: 'manual', headers: { cookie: cookieHeader(chrome) } });
  cookiesFrom(cb, chrome);
  const back = cb.headers.get('location');
  assert.match(back, /^sparkco:\/\/signed-in\?p=google&ticket=/);
  // Chrome itself stays signed out.
  const meChrome = await (await realFetch(`${local}/api/me`, { headers: { cookie: cookieHeader(chrome) } })).json();
  assert.equal(meChrome.accounts.google.connected, false);
  const ticket = new URL(back).searchParams.get('ticket');
  const app = {};
  // A stolen ticket without the app's key is useless.
  const bad = await post('/auth/app/redeem', { ticket, verifier: randomBytes(32).toString('base64url') }, app);
  assert.equal(bad.status, 400);
  const ok = await post('/auth/app/redeem', { ticket, verifier }, app);
  assert.equal(ok.status, 200);
  cookiesFrom(ok, app);
  const me = await (await realFetch(`${local}/api/me`, { headers: { cookie: cookieHeader(app) } })).json();
  assert.equal(me.accounts.google.connected, true);
  assert.equal(me.accounts.google.email, 'jeon@gmail.com');
});

test('a sign-in started without a valid app challenge stays in the browser', async () => {
  const jar = {};
  const start = await realFetch(`${local}/auth/google?app=not-a-challenge`, { redirect: 'manual' });
  cookiesFrom(start, jar);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cb = await realFetch(`${local}/auth/google/callback?code=abc&state=${state}`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  assert.match(cb.headers.get('location'), /^\/app\?connected=google/);
});

test('an app sign-in that fails goes back to the app with an error', async () => {
  const verifier = randomBytes(32).toString('base64url');
  const jar = {};
  const start = await realFetch(`${local}/auth/google?app=${challengeOf(verifier)}`, { redirect: 'manual' });
  cookiesFrom(start, jar);
  const cb = await realFetch(`${local}/auth/google/callback?error=access_denied`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  assert.equal(cb.headers.get('location'), 'sparkco://signed-in?p=google&error=1');
});

test('phone messages alone are enough for a summary, and old or empty ones are dropped', async () => {
  const now = Date.now();
  const phone = [
    { app: 'KakaoTalk', from: '엄마', conv: '가족', text: '저녁 7시에 집에서 먹자', at: now - 60_000 },
    { app: 'WhatsApp', from: 'Mina Park', text: 'Can you call me back?', at: now - 3_600_000 },
    { app: 'LINE', from: 'Old friend', text: 'From three days ago', at: now - 3 * 24 * 3_600_000 },
    { app: 'SMS', from: 'Bank', text: '   ', at: now - 1000 },
    'junk', null, { text: 'no time' },
  ];
  const jar = await sparkAccount(local, {}, env.BASE_URL);
  const r = await post('/api/brief', { tz: 'Asia/Seoul', phone }, jar);
  assert.equal(r.status, 200);
  assert.match(lastPrompt, /저녁 7시에 집에서 먹자/);
  assert.match(lastPrompt, /KakaoTalk/);
  assert.match(lastPrompt, /Can you call me back/);
  assert.doesNotMatch(lastPrompt, /From three days ago/);
  const none = await post('/api/brief', { tz: 'UTC', phone: [] }, {});
  assert.equal(none.status, 401);
});
