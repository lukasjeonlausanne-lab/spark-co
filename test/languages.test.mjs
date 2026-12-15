// The 32 languages: files stay in step, and the server speaks each one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../public/lang/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const load = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

const { LANG_CODES, pickLang, langName } = await import('../lib/langs.js');
const { default: STRINGS } = await import('../lib/strings.js');
const { localSummary, localAnswer } = await import('../lib/local.js');

test('every language except English has a file, and every file has the same keys and placeholders', () => {
  assert.equal(LANG_CODES.length, 32);
  assert.deepEqual(files.map((f) => f.slice(0, -5)).sort(), LANG_CODES.filter((c) => c !== 'en').sort());
  const ref = load('ko.json');
  for (const f of files) {
    const d = load(f);
    assert.deepEqual(Object.keys(d).sort(), Object.keys(ref).sort(), f);
    for (const k of Object.keys(ref)) assert.equal(holes(d[k]), holes(ref[k]), `${f} ${k}`);
  }
});

test('the browser script lists the same 32 languages', () => {
  const js = readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8');
  for (const c of LANG_CODES) assert.match(js, new RegExp(`['"]?${c}['"]?: \\[`), c);
});

test('lib/strings.js matches the language files (run npm run strings after editing one)', () => {
  for (const f of files) {
    const want = Object.fromEntries(Object.entries(load(f)).filter(([k]) => k.startsWith('s_')));
    assert.deepEqual(STRINGS[f.slice(0, -5)], want, f);
  }
});

test('browser language values map to our codes', () => {
  assert.equal(pickLang('de'), 'de');
  assert.equal(pickLang('pt-BR'), 'pt');
  assert.equal(pickLang('zh-HK'), 'zh-TW');
  assert.equal(pickLang('zh'), 'zh-CN');
  assert.equal(pickLang('no'), 'nb');
  assert.equal(pickLang('xx'), 'en');
  assert.equal(pickLang('<script>'), 'en');
  assert.equal(langName('ja'), 'Japanese');
  assert.equal(langName('he'), 'Hebrew');
});

const data = () => ({
  mail: [
    { from: 'Mina Park', subject: 'Supplier contract', preview: 'Please sign by 5 PM today.', unread: true, starred: true, received: '09:10' },
    { from: 'Daniel Choi', subject: 'Lunch?', preview: 'Free on Thursday?', unread: true, received: '08:40' },
  ],
  events: [{ day: 'Mon', start: '23:58', end: '23:59', title: 'Budget review', where: 'Room 4B', organizer: 'Mina Park' }],
  chats: [], notes: [],
});

test('built-in summaries come out in every language with no leftover placeholders', () => {
  for (const code of LANG_CODES) {
    const s = localSummary(data(), { tz: 'UTC', lang: code });
    for (const v of [s.headline, s.spoken, ...s.priorities.flatMap((p) => [p.title, p.why, p.when])]) {
      assert.doesNotMatch(String(v), /\{\w+\}/, `${code}: ${v}`);
    }
    if (code !== 'en') assert.ok(s.spoken.includes('2') && s.spoken.includes('1'), `${code}: ${s.spoken}`);
  }
  assert.equal(localSummary(data(), { tz: 'UTC', lang: 'de' }).headline, load('de.json').s_reply.replace('{who}', 'Mina Park'));
  assert.equal(localSummary({ mail: [], events: [], chats: [] }, { tz: 'UTC', lang: 'ja' }).headline, load('ja.json').s_quiet);
});

test('built-in answers understand questions in other languages', () => {
  const de = load('de.json'), ja = load('ja.json'), fr = load('fr.json');
  assert.match(localAnswer(data(), { lang: 'de' }, 'Was hat Mina geschickt?'), /Supplier contract/);
  assert.ok(localAnswer(data(), { lang: 'de' }, 'Welche Termine habe ich?').startsWith(de.s_events));
  assert.ok(localAnswer(data(), { lang: 'ja' }, 'Minaから何が来た？').includes('Supplier contract'));
  assert.ok(localAnswer(data(), { lang: 'ja' }, '今日の会議は？').startsWith(ja.s_events));
  assert.equal(localAnswer(data(), { lang: 'fr' }, 'Rédige une réponse à Mina'), fr.s_draft);
  assert.equal(localAnswer(data(), { lang: 'fr' }, 'Et le projet zèbre ?'), fr.s_none);
});
