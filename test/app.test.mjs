// End-to-end tests with simulated Microsoft, Google and Azure OpenAI services.
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';

const env = {
  SESSION_SECRET: 'test-secret-'.padEnd(48, 'x'),
  BASE_URL: 'http://localhost:3999',
  MS_CLIENT_ID: 'ms-client', MS_CLIENT_SECRET: 'ms-secret', MS_TEAMS: 'on', MS_TENANT: 'organizations',
  GOOGLE_CLIENT_ID: 'g-client', GOOGLE_CLIENT_SECRET: 'g-secret',
  AZURE_OPENAI_ENDPOINT: 'https://spark-test.openai.azure.com/',
  AZURE_OPENAI_API_KEY: 'azure-key', AZURE_OPENAI_DEPLOYMENT: 'spark-model',
  COMPANY_NAME: 'Spark & Co', CONTACT_EMAIL: 'hello@example.com',
};

const { createApp } = await import('../server.js');
const { seal, open, initKey } = await import('../lib/crypto.js');
const { dayRange } = await import('../lib/time.js');
const { normalize } = await import('../lib/ai.js');

const app = createApp(env);
const server = app.listen(0);
const port = server.address().port;
const local = `http://127.0.0.1:${port}`;
test.after(() => server.close());

// ---- simulated outside services ----
const realFetch = globalThis.fetch;
const calls = [];
const fakeJwt = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
let msRefreshMode = 'ok';
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith(local)) return realFetch(url, init);
  calls.push({ url: u, init });
  const body = String(init.body || '');
  if (u.includes('login.microsoftonline.com') && u.endsWith('/token')) {
    if (body.includes('grant_type=authorization_code')) return json({ refresh_token: 'ms-rt-1', access_token: 'ms-at', id_token: fakeJwt({ name: 'Jeon Kim', preferred_username: 'jeon@contoso.com' }) });
    if (msRefreshMode === 'expired') return json({ error: 'invalid_grant', error_description: 'expired' }, 400);
    return json({ access_token: 'ms-at-2', refresh_token: 'ms-rt-2' });
  }
  if (u === 'https://oauth2.googleapis.com/token') {
    if (body.includes('grant_type=authorization_code')) return json({ refresh_token: 'g-rt-1', access_token: 'g-at', id_token: fakeJwt({ name: 'Jeon Kim', email: 'jeon@gmail.com' }) });
    return json({ access_token: 'g-at-2' });
  }
  if (u.startsWith('https://oauth2.googleapis.com/revoke')) return new Response('', { status: 200 });
  if (u.startsWith('https://graph.microsoft.com/v1.0/me/messages')) {
    return json({ value: [{ subject: 'Supplier contract', from: { emailAddress: { name: 'Mina Park', address: 'mina@contoso.com' } }, receivedDateTime: new Date().toISOString(), bodyPreview: 'Please sign by 5 PM today.', isRead: false, flag: { flagStatus: 'flagged' }, importance: 'high', inferenceClassification: 'focused' }] });
  }
  if (u.startsWith('https://graph.microsoft.com/v1.0/me/calendarView')) {
    const s = new Date(Date.now() + 3600e3).toISOString().replace('Z', '');
    const e = new Date(Date.now() + 7200e3).toISOString().replace('Z', '');
    return json({ value: [{ subject: 'Budget review', start: { dateTime: s, timeZone: 'UTC' }, end: { dateTime: e, timeZone: 'UTC' }, location: { displayName: 'Room 4B' }, isAllDay: false, isCancelled: false }] });
  }
  if (u.startsWith('https://graph.microsoft.com/v1.0/me/chats')) {
    return json({ value: [{ topic: null, chatType: 'oneOnOne', lastMessagePreview: { createdDateTime: new Date().toISOString(), isDeleted: false, from: { user: { displayName: 'Daniel Choi' } }, body: { content: '<p>Site visit moved to <b>Friday</b>?</p>' } } }] });
  }
  if (u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?')) return json({ messages: [{ id: 'm1' }] });
  if (u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages/m1')) {
    return json({ id: 'm1', snippet: 'Your Jeju room is held until Wednesday.', internalDate: String(Date.now()), labelIds: ['UNREAD', 'INBOX'], payload: { headers: [{ name: 'From', value: '"Harbourview Hotel" <stay@hotel.example>' }, { name: 'Subject', value: 'Reservation on hold' }] } });
  }
  if (u.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
    return json({ items: [{ summary: 'Dinner with the Kims', start: { dateTime: new Date(Date.now() + 5 * 3600e3).toISOString() }, end: { dateTime: new Date(Date.now() + 7 * 3600e3).toISOString() }, location: 'Hannam-dong' }] });
  }
  if (u === 'https://spark-test.openai.azure.com/openai/v1/chat/completions') {
    const req = JSON.parse(body);
    if (req.response_format?.type === 'json_object') {
      return json({ choices: [{ message: { content: JSON.stringify({
        headline: 'Sign the supplier contract before five.',
        spoken: 'Mina needs your signature by 5 PM.',
        stats: { mail: 1, meetings: 1, chat: 1 },
        priorities: [{ title: 'Sign the contract', why: 'Mina asked; due 5 PM', when: 'Today', level: 'high' }],
        schedule: [{ time: '10:30', end: '11:30', title: 'Budget review', where: 'Room 4B' }],
        mail: [{ from: 'Mina Park', gist: 'Signature needed by 5 PM' }],
        chat: [{ from: 'Daniel Choi', gist: 'Confirm Friday site visit' }],
        notes: [],
      }) } }] });
    }
    return json({ choices: [{ message: { content: 'Mina Park is waiting on your signature.' } }] });
  }
  return json({ error: 'unexpected ' + u }, 500);
};

// ---- helpers ----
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
const post = (path, body, jar, origin = env.BASE_URL) => realFetch(local + path, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/json', cookie: cookieHeader(jar), origin },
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
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  cookiesFrom(start, jar);
  const cb = await realFetch(`${local}/auth/${provider}/callback?code=abc&state=${loc.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  cookiesFrom(cb, jar);
  return { start, loc, cb };
}

// ---- tests ----
test('encryption round-trips and rejects tampering', () => {
  initKey(env.SESSION_SECRET);
  const sealed = seal({ rt: 'abc' });
  assert.deepEqual(open(sealed), { rt: 'abc' });
  assert.equal(open(sealed.slice(0, -2) + 'AA'), null);
  assert.equal(open(seal({ exp: Date.now() - 1 })), null);
});

test('day range follows the user time zone', () => {
  const r = dayRange('Asia/Seoul', new Date('2026-12-14T03:00:00Z'));
  assert.equal(r.start.toISOString(), '2026-12-13T15:00:00.000Z');
  assert.equal(r.end.toISOString(), '2026-12-14T15:00:00.000Z');
});

test('AI output is cleaned and clamped', () => {
  const n = normalize({ headline: 'x'.repeat(500), priorities: [{ title: 'A', level: 'weird' }, { title: '' }], stats: { mail: -3 } });
  assert.equal(n.headline.length, 140);
  assert.equal(n.priorities.length, 1);
  assert.equal(n.priorities[0].level, 'low');
  assert.equal(n.stats.mail, null);
});

test('home page and account status load', async () => {
  const home = await realFetch(local + '/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Spark/);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(html, /landing\.js/);
  // Spark itself needs a Spark account.
  const out = await realFetch(local + '/app', { redirect: 'manual' });
  assert.equal(out.status, 302);
  assert.equal(out.headers.get('location'), '/login');
  const jar = await sparkAccount(local, {}, env.BASE_URL);
  const appPage = await realFetch(local + '/app', { headers: { cookie: cookieHeader(jar) } });
  assert.equal(appPage.status, 200);
  assert.match(await appPage.text(), /src="\/app\.js"/);
  const me = await (await realFetch(local + '/api/me')).json();
  assert.equal(me.accounts.microsoft.available, true);
  assert.equal(me.accounts.microsoft.connected, false);
  assert.equal(me.ai, true);
});

test('summary needs a Spark account and a connected account', async () => {
  const r = await post('/api/brief', { tz: 'Asia/Seoul' }, {});
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, 'signed_out');
  const jar = await sparkAccount(local, {}, env.BASE_URL);
  const r2 = await post('/api/brief', { tz: 'Asia/Seoul' }, jar);
  assert.equal(r2.status, 401);
  assert.equal((await r2.json()).error, 'no_accounts');
});

test('Microsoft sign-in uses PKCE and read-only scopes', async () => {
  const jar = {};
  const { loc, cb } = await signIn('microsoft', jar);
  assert.equal(loc.host, 'login.microsoftonline.com');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.match(loc.searchParams.get('scope'), /Mail\.Read Calendars\.Read Chat\.Read/);
  assert.doesNotMatch(loc.searchParams.get('scope'), /Write|Send/);
  assert.equal(cb.headers.get('location'), '/app?connected=microsoft#sources');
  assert.ok(jar['spark_microsoft.0']);
  const me = await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(jar) } })).json();
  assert.equal(me.accounts.microsoft.connected, true);
  assert.equal(me.accounts.microsoft.email, 'jeon@contoso.com');
});

test('callback with a wrong state is refused', async () => {
  const jar = {};
  const start = await realFetch(`${local}/auth/microsoft`, { redirect: 'manual' });
  cookiesFrom(start, jar);
  const cb = await realFetch(`${local}/auth/microsoft/callback?code=abc&state=wrong`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
  assert.equal(cb.headers.get('location'), '/app?auth_error=microsoft#sources');
});

test('Start my day reads Microsoft and Google and returns a summary', async () => {
  const jar = {};
  await signIn('microsoft', jar);
  await signIn('google', jar);
  calls.length = 0;
  const r = await post('/api/brief', { tz: 'Asia/Seoul', lang: 'en', name: 'Jeon', sources: ['microsoft', 'google'] }, jar);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.brief.headline, 'Sign the supplier contract before five.');
  assert.equal(j.brief.priorities[0].level, 'high');
  const ai = calls.find((c) => c.url.includes('/openai/v1/chat/completions'));
  assert.equal(ai.init.headers['api-key'], 'azure-key');
  const sent = JSON.parse(ai.init.body);
  assert.equal(sent.model, 'spark-model');
  const prompt = sent.messages.map((m) => m.content).join('\n');
  for (const s of ['Mina Park', 'Budget review', 'Daniel Choi', 'Harbourview Hotel', 'Dinner with the Kims']) assert.match(prompt, new RegExp(s));
  assert.doesNotMatch(prompt, /<p>|<b>/, 'chat HTML is stripped');
  assert.ok(calls.some((c) => c.url.includes('gmail.googleapis.com')));
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('spark_microsoft.0=v1.')), 'rotated Microsoft token is saved');
});

test('requests from another site are blocked', async () => {
  const jar = {};
  await signIn('microsoft', jar);
  const r = await post('/api/brief', { tz: 'UTC' }, jar, 'https://evil.example');
  assert.equal(r.status, 403);
});

test('an expired Microsoft sign-in is cleared', async () => {
  const jar = {};
  await signIn('microsoft', jar);
  msRefreshMode = 'expired';
  const r = await post('/api/brief', { tz: 'UTC', sources: ['microsoft'] }, jar);
  msRefreshMode = 'ok';
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.accounts.microsoft.connected, false);
  assert.ok(j.brief.notes.some((n) => /sign in again/.test(n)));
});

test('Ask returns a short answer', async () => {
  const jar = {};
  await signIn('microsoft', jar);
  const r = await post('/api/ask', { question: 'Who needs a reply?', history: [], brief: { headline: 'x' }, tz: 'UTC', sources: ['microsoft'] }, jar);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).answer, 'Mina Park is waiting on your signature.');
});

test('disconnecting Google revokes access and clears the cookie', async () => {
  const jar = {};
  await signIn('google', jar);
  calls.length = 0;
  const r = await post('/auth/google/disconnect', {}, jar);
  assert.equal(r.status, 200);
  assert.ok(calls.some((c) => c.url.startsWith('https://oauth2.googleapis.com/revoke')));
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('spark_google.0=;')));
  assert.equal((await r.json()).accounts.google.connected, false);
});

test('privacy and terms pages are filled in', async () => {
  for (const p of ['/privacy', '/terms']) {
    const html = await (await realFetch(local + p)).text();
    assert.doesNotMatch(html, /\{\{/);
    assert.match(html, /hello@example\.com/);
  }
  const raw = await realFetch(local + '/privacy.html', { redirect: 'manual' });
  assert.equal(raw.status, 301);
});

test('the IT page lists the read-only permissions in English and Korean', async () => {
  const server = createApp({ SESSION_SECRET: 'it-page-test-'.padEnd(48, 'x'), BASE_URL: 'https://spark.example', COMPANY_NAME: 'Spark & Co', CONTACT_EMAIL: 'hello@spark.example' }).listen(0);
  try {
    const res = await realFetch(`http://127.0.0.1:${server.address().port}/it`);
    const html = await res.text();
    assert.equal(res.status, 200, html.slice(0, 300));
    for (const s of ['Mail.Read', 'Calendars.Read', 'gmail.readonly', 'calendar.events.readonly', 'IT 담당자용 안내', 'mailto:hello@spark.example']) assert.ok(html.includes(s), s);
    assert.ok(!/\{\{\w+\}\}/.test(html), 'no placeholders left');
    assert.ok(!/Mail\.ReadWrite|gmail\.modify|Mail\.Send/.test(html));
  } finally { server.close(); }
});

test('the Messaging apps page serves, links the Android app, and every string it uses is translated', async () => {
  const server = createApp({ SESSION_SECRET: 'apps-page-test-'.padEnd(48, 'x'), BASE_URL: 'https://spark.example' }).listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await realFetch(`${base}/apps`);
    const html = await res.text();
    assert.equal(res.status, 200, html.slice(0, 300));
    for (const s of ['id="inApp"', 'id="onAndroid"', 'id="onComputer"', '/download/spark-android.apk', 'package=co.sparkand.spark', 'scheme=sparkco', '/apps.js', '<svg class="qr"']) assert.ok(html.includes(s), s);
    const js = await (await realFetch(`${base}/apps.js`)).text();
    for (const cmd of ["'status'", "'setApp'", "'openAccess'", "'openApp'", "'clear'"]) assert.ok(js.includes(cmd), cmd);
    // Every English text the page and its script use has an id, and every language has it.
    const i18n = await (await realFetch(`${base}/i18n.js`)).text();
    const ids = JSON.parse(i18n.match(/const IDS = (\{.*?\});/)[1]);
    const used = [...js.matchAll(/\bT\('([^']+)'\)/g)].map((m) => m[1]);
    for (const en of used) assert.ok(ids[en], `no id for "${en}"`);
    const ko = await (await realFetch(`${base}/lang/ko.json`)).json();
    for (const en of used) assert.ok(ko[ids[en]], `no Korean for "${en}"`);
    for (const id of ['p_today', 'p_last']) assert.ok(ko[id], id);
  } finally { server.close(); }
});

// ---- Spark accounts ----
const { AccountBook, memoryStorage } = await import('../lib/accounts.js');
const K1 = 'a'.repeat(43), K2 = 'b'.repeat(43);

test('accounts: sign up, sign in, wrong password, pause after many tries', async () => {
  const book = new AccountBook(memoryStorage());
  const up = await book.signup({ email: '  Mom@Example.COM ', name: 'Mom', key: K1 });
  assert.equal(up.user.email, 'mom@example.com');
  assert.match(up.code, /^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
  assert.equal((await book.signup({ email: 'mom@example.com', key: K2 })).error, 'email_taken');
  assert.equal((await book.signup({ email: 'not-an-email', key: K1 })).error, 'bad_email');
  assert.equal((await book.signup({ email: 'x@example.com', key: 'short' })).error, 'bad_key');
  assert.equal((await book.login({ email: 'MOM@example.com', key: K1 })).user.name, 'Mom');
  assert.equal((await book.login({ email: 'nobody@example.com', key: K1 })).error, 'wrong');
  // What leaves the store never includes the password or recovery checks.
  assert.deepEqual(Object.keys(up.user).sort(), ['created', 'email', 'grants', 'id', 'name', 'settings', 'sv']);
  for (let i = 0; i < 7; i++) assert.equal((await book.login({ email: 'mom@example.com', key: K2 })).error, 'wrong');
  assert.equal((await book.login({ email: 'mom@example.com', key: K2 })).error, 'locked');
  assert.equal((await book.login({ email: 'mom@example.com', key: K1 })).error, 'locked', 'even the right password waits');
});

test('accounts: the recovery code resets the password once and signs out other sessions', async () => {
  const book = new AccountBook(memoryStorage());
  const { user, code } = await book.signup({ email: 'dad@example.com', key: K1 });
  assert.equal((await book.recover({ email: 'dad@example.com', code: 'AAAA-BBBB-CCCC-DDDD', key: K2 })).error, 'wrong');
  // Typed in lower case with spaces, O for 0 and I or L for 1, it still works.
  const typed = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
  const r = await book.recover({ email: 'dad@example.com', code: typed, key: K2 });
  assert.ok(r.user && r.code && r.code !== code);
  assert.equal((await book.recover({ email: 'dad@example.com', code, key: K1 })).error, 'wrong', 'the old code is used up');
  assert.equal((await book.login({ email: 'dad@example.com', key: K1 })).error, 'wrong');
  assert.ok((await book.login({ email: 'dad@example.com', key: K2 })).user);
  assert.equal((await book.user({ id: user.id, sv: user.sv })).error, 'signed_out');
  assert.equal((await book.user({ id: user.id, sv: r.user.sv })).user.email, 'dad@example.com');
});

test('accounts: settings are checked, and deleting needs the password', async () => {
  const book = new AccountBook(memoryStorage());
  const { user } = await book.signup({ email: 'a@example.com', key: K1 });
  const p = await book.setProfile({ id: user.id, name: '  Jeon\u0000 ', settings: { theme: 'light', lang: 'ko', evil: '<script>', } });
  assert.equal(p.user.name, 'Jeon');
  assert.deepEqual(p.user.settings, { theme: 'light', lang: 'ko' });
  assert.deepEqual((await book.setProfile({ id: user.id, settings: { theme: 'neon' } })).user.settings, { theme: 'light', lang: 'ko' });
  assert.equal((await book.remove({ id: user.id, key: K2 })).error, 'wrong');
  assert.ok((await book.remove({ id: user.id, key: K1 })).ok);
  assert.equal((await book.login({ email: 'a@example.com', key: K1 })).error, 'wrong');
  assert.ok((await book.signup({ email: 'a@example.com', key: K1 })).user, 'the email is free again');
});

test('accounts: connected mail accounts follow the Spark account to another device, and logging out clears them', async () => {
  const phone = {};
  await signIn('google', phone); // makes a Spark account, then connects Google
  const me1 = await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(phone) } })).json();
  assert.equal(me1.accounts.google.connected, true);
  const email = me1.user.email;
  // A second device signs in to the same Spark account and gets Google without connecting it.
  const laptop = {};
  const li = await post('/api/account/login', { email, key: 'k'.repeat(43) }, laptop);
  assert.equal(li.status, 200);
  cookiesFrom(li, laptop);
  assert.equal((await li.json()).accounts.google.connected, true);
  assert.ok(laptop['spark_google.0'], 'the laptop now has the Google sign-in');
  // Disconnecting on the laptop removes it from the account, so the phone loses it too.
  cookiesFrom(await post('/auth/google/disconnect', {}, laptop), laptop);
  const me2r = await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(phone) } });
  assert.equal((await me2r.json()).accounts.google.connected, false);
  assert.ok(me2r.headers.getSetCookie().some((c) => c.startsWith('spark_google.0=;')));
  // Logging out removes the Spark session and every connected-account cookie.
  const out = await post('/api/account/logout', {}, phone);
  const set = out.headers.getSetCookie();
  assert.ok(set.some((c) => c.startsWith('spark_user.0=;')));
  assert.ok(set.some((c) => c.startsWith('spark_microsoft.0=;')));
  const me3 = await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(cookiesFrom(out, phone)) } })).json();
  assert.equal(me3.user, null);
});

test('accounts: a password change keeps this device signed in and signs out the others', async () => {
  const a = {}, b = {};
  const up = await post('/api/account/signup', { email: 'pw@example.com', key: K1, keep: false }, a);
  assert.equal(up.status, 201);
  // "Keep me signed in" off: the session ends with the browser (no Max-Age).
  assert.ok(up.headers.getSetCookie().find((c) => c.startsWith('spark_user.0=') && !/Max-Age/.test(c)));
  cookiesFrom(up, a);
  cookiesFrom(await post('/api/account/login', { email: 'pw@example.com', key: K1 }, b), b);
  assert.equal((await post('/api/account/password', { key: K2, newKey: K2 }, a)).status, 401);
  const ch = await post('/api/account/password', { key: K1, newKey: K2 }, a);
  assert.equal(ch.status, 200);
  cookiesFrom(ch, a);
  assert.ok((await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(a) } })).json()).user);
  assert.equal((await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(b) } })).json()).user, null);
  // Account requests from other sites are refused.
  assert.equal((await post('/api/account/login', { email: 'pw@example.com', key: K2 }, {}, 'https://evil.example')).status, 403);
});

test('accounts: deleting the account removes Spark’s access to the connected mail', async () => {
  const jar = {};
  await signIn('google', jar);
  const me = await (await realFetch(local + '/api/me', { headers: { cookie: cookieHeader(jar) } })).json();
  calls.length = 0;
  assert.equal((await post('/api/account/delete', { key: K2 }, jar)).status, 401);
  const del = await post('/api/account/delete', { key: 'k'.repeat(43) }, jar);
  assert.equal(del.status, 200);
  assert.ok(calls.some((c) => /oauth2\.googleapis\.com\/revoke/.test(c.url || c)), 'Google access was revoked');
  assert.equal((await post('/api/account/login', { email: me.user.email, key: 'k'.repeat(43) }, {})).status, 401);
});

test('the sign-in page and theme files are served', async () => {
  for (const [path, text] of [['/login', 'login.js'], ['/theme.js', 'SparkTheme'], ['/theme.css', 'data-theme=light'], ['/account.js', '600000'], ['/logo-light.webp', '']]) {
    const r = await realFetch(local + path);
    assert.equal(r.status, 200, path);
    if (text) assert.ok((await r.text()).includes(text), path);
  }
  for (const page of ['/', '/login', '/privacy', '/terms', '/it', '/apps', '/android']) {
    assert.ok((await (await realFetch(local + page)).text()).includes('/theme.js'), `${page} has the light/dark switch`);
  }
});

test('direct sign-in: personal Outlook accounts allowed, Teams off unless asked for, Nylas off with SIGN_IN=direct', async () => {
  const { providers } = await import('../lib/providers.js');
  const { nylasConfig } = await import('../lib/nylas.js');
  const p = providers({ MS_CLIENT_ID: 'a', MS_CLIENT_SECRET: 'b', GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 'd' });
  assert.match(p.microsoft.authUrl, /login\.microsoftonline\.com\/common\//);
  assert.doesNotMatch(p.microsoft.scope, /Chat\.Read/);
  assert.match(p.microsoft.scope, /Mail\.Read Calendars\.Read/);
  assert.doesNotMatch(p.microsoft.scope + p.google.scope, /ReadWrite|Send|gmail\.modify|auth\/calendar(?!\.events\.readonly)/);
  assert.equal(nylasConfig({ NYLAS_API_KEY: 'k', NYLAS_CLIENT_ID: 'c' }).enabled, true);
  assert.equal(nylasConfig({ NYLAS_API_KEY: 'k', NYLAS_CLIENT_ID: 'c', SIGN_IN: 'direct' }).enabled, false);
});

test('without SESSION_SECRET the cookie key comes from the Google secret, so every server agrees', async () => {
  const mk = () => createApp({ BASE_URL: 'https://spark.example', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'google-secret-value' }).listen(0);
  const a = mk();
  const ra = await realFetch(`http://127.0.0.1:${a.address().port}/api/account/signup`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://spark.example' }, body: JSON.stringify({ email: 'k@example.com', key: 'k'.repeat(43) }) });
  const cookie = ra.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
  a.close();
  // A second server (another Cloudflare instance) can read the same session cookie.
  const b = mk();
  const rb = await realFetch(`http://127.0.0.1:${b.address().port}/api/brief`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://spark.example', cookie }, body: '{}' });
  b.close();
  assert.equal((await rb.json()).error, 'no_accounts', 'signed in, just nothing connected');
  initKey(env.SESSION_SECRET); // put the shared test key back for the other tests
});

test('pages carry the security headers a security review looks for', async () => {
  const s = createApp(env).listen(0);
  const r = await realFetch(`http://127.0.0.1:${s.address().port}/`);
  s.close();
  const h = (n) => r.headers.get(n) || '';
  assert.match(h('content-security-policy'), /default-src 'self'/);
  assert.match(h('content-security-policy'), /frame-ancestors 'none'|frame-ancestors/);
  assert.match(h('content-security-policy'), /object-src 'none'/);
  assert.equal(h('x-content-type-options'), 'nosniff');
  assert.equal(h('referrer-policy'), 'no-referrer');
  assert.equal(h('cross-origin-opener-policy'), 'same-origin');
  assert.match(h('permissions-policy'), /camera=\(\).*microphone=\(self\)/);
  assert.equal(h('x-powered-by'), '');
});
