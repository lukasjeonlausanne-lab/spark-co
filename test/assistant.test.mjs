// The built-in assistant (no AI key) and the GitHub Models option, end to end through Nylas.
import test from 'node:test';
import assert from 'node:assert/strict';

const base = {
  SESSION_SECRET: 'assistant-test-'.padEnd(48, 'x'),
  BASE_URL: 'https://spark.example',
  NYLAS_API_KEY: 'nyk-key', NYLAS_CLIENT_ID: 'nylas-client',
};

const { createApp } = await import('../server.js');
const { localSummary, localAnswer } = await import('../lib/local.js');
const { aiConfig } = await import('../lib/ai.js');

const realFetch = globalThis.fetch;
const servers = [];
test.after(() => servers.forEach((s) => s.close()));
function start(env) {
  const server = createApp(env).listen(0);
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
const local = start(base);
const withGithub = start({ ...base, GITHUB_MODELS_TOKEN: 'ghp-test' });

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const fakeJwt = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const later = (h) => Math.floor(Date.now() / 1000) + h * 3600;
let githubMode = 'ok';
const githubCalls = [];

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, init);
  if (u.endsWith('/v3/connect/token')) return json({ grant_id: 'grant-1', email: 'jeon@contoso.com', id_token: fakeJwt({ name: 'Jeon Kim' }) });
  if (u.includes('/messages?')) {
    const now = Math.floor(Date.now() / 1000);
    return json({ data: [
      { subject: 'Weekly digest', from: [{ name: 'News', email: 'noreply@news.example' }], date: now - 100, snippet: 'Top stories', unread: true, folders: ['INBOX'] },
      { subject: 'Supplier contract', from: [{ name: 'Mina Park', email: 'mina@contoso.com' }], date: now - 600, snippet: 'Please sign by 5 PM today.', unread: true, starred: true, folders: ['INBOX'] },
      { subject: 'Lunch?', from: [{ name: 'Daniel Choi', email: 'daniel@contoso.com' }], date: now - 900, snippet: 'Free on Thursday?', unread: true, folders: ['INBOX'] },
    ] });
  }
  if (u.includes('/events?')) {
    return json({ data: [{ title: 'Budget review', status: 'confirmed', when: { object: 'timespan', start_time: later(1), end_time: later(2) }, location: 'Room 4B' }] });
  }
  if (u === 'https://models.github.ai/inference/chat/completions') {
    githubCalls.push(init);
    if (githubMode === 'busy') return json({ error: { message: 'Rate limit' } }, 429);
    const req = JSON.parse(init.body);
    if (req.response_format) {
      return json({ choices: [{ message: { content: JSON.stringify({ headline: 'Sign Mina’s contract by five.', spoken: 'Mina needs you.', stats: { mail: 2, meetings: 1, chat: 0 }, priorities: [], schedule: [], mail: [], chat: [], notes: [] }) } }] });
    }
    return json({ choices: [{ message: { content: 'Mina wants the contract signed by 5 PM.' } }] });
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
async function connected(host) {
  const jar = {};
  await sparkAccount(host, jar, base.BASE_URL);
  const s = await realFetch(`${host}/auth/microsoft`, { redirect: 'manual' });
  cookiesFrom(s, jar);
  const state = new URL(s.headers.get('location')).searchParams.get('state');
  cookiesFrom(await realFetch(`${host}/auth/microsoft/callback?code=c&state=${state}`, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } }), jar);
  return jar;
}
const post = (host, path, body, jar) => realFetch(host + path, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie: cookieHeader(jar), origin: base.BASE_URL }, body: JSON.stringify(body),
});

test('without any AI key the site still reports the assistant as ready', async () => {
  const me = await (await realFetch(`${local}/api/me`)).json();
  assert.equal(me.ai, true);
  assert.equal(me.ai_service, '');
});

test('built-in summary puts the starred email first and skips automated mail', async () => {
  const jar = await connected(local);
  const r = await post(local, '/api/brief', { tz: 'Asia/Seoul' }, jar);
  assert.equal(r.status, 200);
  const { brief } = await r.json();
  assert.equal(brief.headline, 'Reply to Mina Park');
  assert.equal(brief.stats.mail, 2);
  assert.equal(brief.stats.meetings, 1);
  assert.equal(brief.priorities[0].level, 'high');
  assert.ok(brief.schedule.some((e) => e.title === 'Budget review'));
  assert.ok(!brief.mail.some((m) => m.from === 'News'));
  assert.match(brief.spoken, /1 event today/);
});

test('built-in answers find people, meetings and mail', async () => {
  const jar = await connected(local);
  const ask = async (question) => (await (await post(local, '/api/ask', { tz: 'UTC', question }, jar)).json()).answer;
  assert.match(await ask('What did Mina send?'), /Supplier contract/);
  assert.match(await ask('Any meetings this week?'), /Budget review/);
  assert.match(await ask('Show my unread mail'), /Daniel Choi/);
  assert.match(await ask('Draft a reply to Mina'), /AI service/);
  assert.match(await ask('What about the zebra project?'), /don't see/);
});

test('Korean summaries from the built-in assistant', () => {
  const s = localSummary({ mail: [], events: [], chats: [], notes: [] }, { tz: 'UTC', lang: 'ko' });
  assert.equal(s.headline, '아직 조용한 하루입니다.');
  assert.match(localAnswer({ mail: [], events: [], chats: [] }, { lang: 'ko' }, '회의 있어?'), /일정이 없습니다/);
});

test('GitHub Models is used when its token is set', async () => {
  const cfg = aiConfig({ GITHUB_MODELS_TOKEN: 'ghp-test' });
  assert.equal(cfg.kind, 'github');
  assert.equal(cfg.model, 'openai/gpt-4.1-mini');
  const me = await (await realFetch(`${withGithub}/api/me`)).json();
  assert.equal(me.ai_service, 'GitHub Models');
  const jar = await connected(withGithub);
  githubMode = 'ok';
  githubCalls.length = 0;
  const { brief } = await (await post(withGithub, '/api/brief', { tz: 'UTC' }, jar)).json();
  assert.equal(brief.headline, 'Sign Mina’s contract by five.');
  assert.equal(githubCalls[0].headers.authorization, 'Bearer ghp-test');
  const body = JSON.parse(githubCalls[0].body);
  assert.equal(body.model, 'openai/gpt-4.1-mini');
  assert.ok(body.max_tokens > 0 && !('max_completion_tokens' in body));
});

test('if the AI service is busy, the built-in assistant answers instead', async () => {
  const jar = await connected(withGithub);
  githubMode = 'busy';
  const r = await post(withGithub, '/api/brief', { tz: 'UTC' }, jar);
  githubMode = 'ok';
  assert.equal(r.status, 200);
  assert.equal((await r.json()).brief.headline, 'Reply to Mina Park');
});

test('privacy page describes the AI actually in use', async () => {
  assert.match(await (await realFetch(`${local}/privacy`)).text(), /Nothing is sent to an AI service/);
  assert.match(await (await realFetch(`${withGithub}/privacy`)).text(), /GitHub Models/);
});

// Cloudflare Workers AI through a stand-in for the AI binding.
let workersMode = 'ok';
const workersCalls = [];
const fakeAI = {
  async run(model, input) {
    workersCalls.push({ model, input });
    if (workersMode === 'quota') throw new Error('4006: you have used up your daily free allocation of 10,000 neurons');
    if (workersMode === 'retired' && model === '@cf/google/gemma-4-26b-a4b-it') throw new Error('5007: No such model @cf/google/gemma-4-26b-a4b-it');
    if (input.messages[0].content === 'Reply with the single word OK.') return workersMode === 'down' ? { choices: [{ message: { content: '' } }] } : { response: 'OK' };
    if (workersMode === 'empty') return { choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: 'thinking…' } }] };
    const isBrief = /Reply with ONLY one JSON object/.test(input.messages[0].content);
    if (isBrief) {
      const text = `<think>Let me look at the mail.</think>Here you go:\n${JSON.stringify({ headline: '미나의 계약서에 서명하세요', spoken: '오늘 미나가 기다립니다.', stats: { mail: 2, meetings: 1, chat: 0 }, priorities: [{ title: '계약서 서명', why: '오후 5시까지', when: '17:00', level: 'high' }], schedule: [], mail: [], chat: [], notes: [] })}`;
      return { choices: [{ message: { role: 'assistant', content: text } }] };
    }
    return { response: '<think>hmm</think>미나는 오후 5시까지 서명을 원합니다.' };
  },
};
const withWorkers = start({ ...base, AI: fakeAI });

test('Cloudflare Workers AI is used when the binding is there, without any key', async () => {
  assert.equal(aiConfig({ AI: fakeAI }).kind, 'workers');
  assert.equal(aiConfig({ AI: fakeAI, GITHUB_MODELS_TOKEN: 'ghp-test' }).kind, 'github');
  assert.equal(aiConfig({ AI: fakeAI, WORKERS_AI: 'off' }).kind, 'none');
  const me = await (await realFetch(`${withWorkers}/api/me`)).json();
  assert.equal(me.ai_service, 'Cloudflare Workers AI');
  const jar = await connected(withWorkers);
  workersMode = 'ok';
  workersCalls.length = 0;
  const { brief, by } = await (await post(withWorkers, '/api/brief', { tz: 'Asia/Seoul', lang: 'ko' }, jar)).json();
  assert.equal(brief.headline, '미나의 계약서에 서명하세요');
  assert.equal(by, 'Cloudflare Workers AI');
  assert.equal(brief.priorities[0].level, 'high');
  assert.equal(workersCalls[0].model, '@cf/google/gemma-4-26b-a4b-it');
  assert.ok(workersCalls[0].input.max_completion_tokens > 0);
  assert.deepEqual(workersCalls[0].input.chat_template_kwargs, { enable_thinking: false });
  assert.match(workersCalls[0].input.messages[1].content, /Write every text value in Korean/);
  const { answer } = await (await post(withWorkers, '/api/ask', { tz: 'UTC', lang: 'ko', question: '미나가 뭐 보냈어?' }, jar)).json();
  assert.equal(answer, '미나는 오후 5시까지 서명을 원합니다.');
});

test('when the free Workers AI allowance runs out, the built-in assistant answers', async () => {
  const jar = await connected(withWorkers);
  workersMode = 'quota';
  const r = await post(withWorkers, '/api/brief', { tz: 'UTC' }, jar);
  workersMode = 'ok';
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.brief.headline, 'Reply to Mina Park');
  assert.equal(j.by, '');
});

test('an empty AI answer (all thinking, no text) falls back to the built-in assistant', async () => {
  const jar = await connected(withWorkers);
  workersMode = 'empty';
  const j = await (await post(withWorkers, '/api/brief', { tz: 'UTC' }, jar)).json();
  workersMode = 'ok';
  assert.equal(j.by, '');
  assert.equal(j.brief.headline, 'Reply to Mina Park');
});

test('the privacy page names Cloudflare Workers AI when it is in use', async () => {
  const html = await (await realFetch(`${withWorkers}/privacy`)).text();
  assert.match(html, /Cloudflare Workers AI/);
  assert.match(html, /not used to train AI models/);
});

test('if Cloudflare retires the main model, the backup model writes the summary', async () => {
  const jar = await connected(withWorkers);
  workersMode = 'retired';
  workersCalls.length = 0;
  const j = await (await post(withWorkers, '/api/brief', { tz: 'UTC', lang: 'ko' }, jar)).json();
  workersMode = 'ok';
  assert.equal(j.by, 'Cloudflare Workers AI');
  assert.deepEqual(workersCalls.map((c) => c.model), ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
  assert.ok(workersCalls[1].input.max_tokens > 0 && !('chat_template_kwargs' in workersCalls[1].input));
});

test('the backup model is not tried when the daily allowance is used up', async () => {
  const jar = await connected(withWorkers);
  workersMode = 'quota';
  workersCalls.length = 0;
  await (await post(withWorkers, '/api/brief', { tz: 'UTC' }, jar)).json();
  workersMode = 'ok';
  assert.equal(workersCalls.length, 1);
});

test('the deep health check asks the AI and reports a failure as 503', async () => {
  const ok = await realFetch(`${withWorkers}/healthz?deep=1`);
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.equal(j.ok, true);
  assert.equal(j.ai.service, 'Cloudflare Workers AI');
  assert.equal(j.ai.main.ok, true);
  assert.equal(j.ai.backup.ok, true);
  const quick = await (await realFetch(`${withWorkers}/healthz`)).json();
  assert.deepEqual(quick, { ok: true, maintenance: false });
  workersMode = 'down';
  const fresh = start({ ...base, AI: fakeAI });
  const bad = await realFetch(`${fresh}/healthz?deep=1`);
  workersMode = 'ok';
  assert.equal(bad.status, 503);
});
